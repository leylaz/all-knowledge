/* Section: Concurrency in C and C++
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "conc"). */

section({
  id: "conc",
  name: "Concurrency in C and C++",
  cap: "Memory ordering, barriers, cache-line layout, atomics on x86, and condition variables",
  sections: [
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: `
<p>Threads on different cores share nothing but memory, so every exchange between them is a store on one core and a load on another. Two things stand between that store and that load. The first is ordering: the compiler and the core both reorder memory accesses freely as long as a single thread can't tell, and another thread can. The second is distance: the line holding the data has to move from one core's cache to the other's through the coherence protocol, which costs tens of nanoseconds per transfer. Multithreaded performance therefore depends on how often threads must synchronize, how many cache lines actually travel between cores, and how much of the work runs in parallel at all.</p>
<p>The last of those sets the ceiling. A program's serial fraction caps its speedup no matter how many cores run the rest (<a href="#/r/perf/amdahl">Amdahl's Law</a>). These pages are about the costs that keep real programs below that ceiling, and about the C11 rules that make shared-memory code correct in the first place. The hardware side of ordering is on <a href="#/consistency">Memory Consistency Models in Hardware</a>.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<p>The pages build on each other in this order:</p>
<ol>
<li><a href="#/c11-ordering">C11 Memory Ordering</a> comes first, because every other page relies on it: it explains what acquire and release guarantee, why x86 gives most of that for free, and when a store becomes visible to another thread.</li>
<li><a href="#/cpp-orders">Choosing Memory Orders: Data and Flags</a> turns those guarantees into a method for picking the order of each access, and works it through on a single-producer, single-consumer ring buffer, because knowing what acquire means doesn't yet tell you where to put it.</li>
<li><a href="#/barrier">Sense-Reversing Barriers</a> uses those orderings to build a reusable thread barrier, and shows why each atomic in it needs exactly the order it has.</li>
<li><a href="#/false-sharing">False Sharing and Cache-Line Isolation</a> turns to the cost side: because coherence tracks whole lines, data layout alone can turn independent writes into line transfers.</li>
<li><a href="#/cpp-atomics">What Atomics Compile To</a> shows the instructions GCC emits for <code>std::atomic</code> and what each one costs, which is where the ordering rules and the coherence traffic meet.</li>
<li><a href="#/condition-variables">Condition Variables and the Bounded Queue</a> covers the threads that have nothing to do yet: when a wait is too long to spin, a thread has to sleep without missing its wakeup, and the page derives the rules for that and builds the queue behind a thread pool from them.</li>
</ol>`,
  practice: {
    guided: [
      {
        q: `<p>A program is 90% parallel. What's the speedup on 8 cores, and what's the ceiling with infinite cores?</p><div class="given"><p>Given:</p><ul><li>On one core the program takes time T<sub>1</sub>, of which a share 0.9 is parallel work and 0.1 is serial work</li><li>The parallel work splits evenly over the 8 cores with no synchronization or communication overhead</li><li>The serial work runs on one core while the others wait</li></ul></div>`,
        a: `<ol class="steps"><li><strong>Run time on 8 cores.</strong> The serial part keeps its full length, and only the parallel part is divided by the core count.<div class="math chain"><span>\\(\\displaystyle T_8 = 0.1\\,T_1 + \\frac{0.9\\,T_1}{8} \\)</span><span>\\(\\displaystyle = 0.1\\,T_1 + 0.1125\\,T_1 \\)</span><span>\\(\\displaystyle = 0.2125\\,T_1 \\)</span></div></li><li><strong>Speedup on 8 cores.</strong> Speedup is the old time over the new one, so T<sub>1</sub> cancels.<div class="math chain"><span>\\(\\displaystyle S_8 = \\frac{T_1}{0.2125\\,T_1} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{4.71\\times} \\)</span></div>Eight cores give less than five times, because the serial 0.1 T<sub>1</sub> is already almost half of the 8-core run time.</li><li><strong>Ceiling.</strong> With infinitely many cores the parallel term goes to zero and only the serial part is left.<div class="math chain"><span>\\(\\displaystyle S_\\infty = \\frac{T_1}{0.1\\,T_1} \\)</span><span>\\(\\displaystyle = \\mathbf{10\\times} \\)</span></div></li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your multithreaded work scheduler scales well to 4 threads, then flattens. List hypotheses and how you'd test each.</p>`,
        a: `<p>Flat scaling means some resource stopped growing with the thread count, so each hypothesis names a shared resource and a measurement that shows whether it saturated:</p><ul><li><strong>Serialization in critical sections:</strong> once a lock is held for a large share of the time, extra threads just queue for it, so the lock behaves like serial code in Amdahl's Law. Measure the time each thread spends waiting for locks, and see whether it grows with the thread count.</li><li><strong>Barrier cost:</strong> a centralized barrier makes every arrival an atomic on one line, and the arrivals serialize as that line moves from core to core, so its cost grows linearly with threads. Measure the time from the first arrival to the last and from the last arrival to the last departure.</li><li><strong>False or true sharing:</strong> every write to a line another core holds forces a transfer, so a heavily written shared line caps throughput regardless of core count. <code>perf c2c</code> lists the lines with the most loads that hit a modified copy in another core's cache.</li><li><strong>Load imbalance:</strong> if work is divided unevenly, everyone waits for the slowest thread at each synchronization point. Compare per-thread busy time per round of work.</li><li><strong>Memory bandwidth:</strong> DRAM bandwidth is a socket-wide resource, so a bandwidth-bound loop stops scaling once a few cores saturate it. Compare the measured bandwidth with the platform's peak.</li><li><strong>Topology:</strong> threads 5 and up may land on SMT siblings that share a core's execution units, or on another cluster or chiplet whose shared data crosses a slower interconnect. Pin the threads explicitly and see whether the curve changes.</li></ul>`
      }
    ]
  }
}, [
{
  id: "c11-ordering",
  region: "conc",
  title: "C11 Memory Ordering",
  sections: [
    { id: "orders", label: "The Five Orders" },
    { id: "synchronizes", label: "Synchronizes-with" },
    { id: "program-order-visibility", label: "Program Order vs. Visibility" },
    { id: "codegen", label: "What Each Order Compiles To" }
  ],
  body: `
<p>A single thread never notices that its loads and stores run out of order, because the compiler and the core only reorder accesses when the thread's own results stay the same. The compiler keeps a variable in a register, merges stores, and moves a load out of a loop. The core retires a store into its store buffer and lets later loads go ahead of it. Another thread watching memory sees all of that. C11 resolves the conflict with two rules. A data race (two threads touching one non-atomic object, at least one writing, with nothing ordering them) is undefined behavior, which is what licenses the compiler to optimize plain variables as if no other thread existed. And an <code>_Atomic</code> access carries a memory order that tells both the compiler and the hardware which reorderings around it are forbidden.</p>

<h3 id="sec-orders">The Five Orders</h3>
<p>Every atomic access is atomic: no thread sees half of it, and all threads agree on one order of writes to that one variable (its modification order). The orders differ only in what they say about the <em>other</em> memory accesses around them. Each exists because some synchronization pattern needs exactly that much and no more:</p>
<ul>
<li><code>memory_order_relaxed</code> forbids nothing around it, because a counter or a statistic only needs its own value to be right, and every extra constraint would cost ordering that nobody reads.</li>
<li><code>memory_order_acquire</code> (loads) stops later loads and stores from moving before the load, because the code after it reads data that the load just learned is ready. If those reads could run first, they would see the data from before it was published.</li>
<li><code>memory_order_release</code> (stores) stops earlier loads and stores from moving after the store, because the store announces "everything I wrote is done". If an earlier write could slip past it, the announcement would be a lie.</li>
<li><code>memory_order_acq_rel</code> (read-modify-write) is both at once, because an operation such as a barrier's counter decrement both receives the other threads' work and hands its own on.</li>
<li><code>memory_order_seq_cst</code> adds one total order over all seq_cst operations that every thread agrees on, because some algorithms (Dekker-style flags, the store-buffer test below) depend on a store being ordered before a later load of a <em>different</em> variable, and acquire and release never order a store before a later load.</li>
</ul>
<p>The default for <code>atomic_load</code>, <code>atomic_store</code> and plain <code>=</code> on an <code>_Atomic</code> variable is seq_cst, the safest and on most machines the most expensive. Every function and its legal orders are listed on <a href="#/c11-atomics">The C11 Atomics API</a>.</p>

<h3 id="sec-synchronizes">Synchronizes-with</h3>
<p>The orders matter in pairs. When an acquire load reads the value written by a release store, the store <em>synchronizes with</em> the load, and everything sequenced before the store in its thread happens before everything sequenced after the load in the other thread. That is the whole mechanism behind publishing data through a flag:</p>
<pre><code>// producer
data = 42;
atomic_store_explicit(&amp;ready, 1, memory_order_release);

// consumer
while (!atomic_load_explicit(&amp;ready, memory_order_acquire)) ;
assert(data == 42);  // guaranteed</code></pre>
<p>The chain of reasoning is short. The write <code>data = 42</code> is sequenced before the release store, so it can't move after it. The consumer's read of <code>data</code> is sequenced after the acquire load, so it can't move before it. Once the load sees 1, the release happened before the read, and so did the write. <code>data</code> can stay a plain <code>int</code>, because the happens-before edge means the two accesses no longer race. Remove either half and the guarantee is gone: with a relaxed store, the compiler may sink <code>data = 42</code> below the flag store, and with a relaxed load, the consumer may read <code>data</code> before it sees the flag.</p>
<p>Note what the pair does not do. It doesn't make the store visible any sooner, and it doesn't order anything for a thread that never reads <code>ready</code>. It only constrains the order in which the consumer can observe the producer's writes.</p>

<h3 id="sec-program-order-visibility">Program Order vs. Visibility</h3>
<p>Each core has a store buffer. A store retires into it and is written into the L1 only later, once the core owns the line in the Modified state (see <a href="#/mesi">Cache Coherence and MESI</a>), so a store miss doesn't stall the pipeline. Loads don't wait for the buffer to drain: they read the cache, or forward from the core's own buffered store to the same address. So a load that comes after a store in program order can complete, and read memory, before the store is visible to any other core. That is the one reordering x86's model (total store order, TSO) allows. Stores leave the buffer in order, and loads appear to execute in order, because the core snoops its load queue and squashes any load that ran early and saw a line that changed before it retired (see <a href="#/consistency/tso">TSO and the Store Buffer</a>).</p>
<p>Arm and POWER allow much more. A core's stores can drain out of order (to different cache banks, or when one misses and a later one hits), and loads can be satisfied out of order without the core rechecking them, so all four combinations of load and store can be reordered. POWER goes further and isn't multi-copy atomic: two reader cores can see two independent stores in opposite orders. That freedom is why the orders in C11 have to map to real instructions on those machines, while on x86 most of them cost nothing.</p>
<p>The store buffer is easy to see directly. In the store-buffer test, thread 1 stores <code>x = 1</code> and loads <code>y</code>, and thread 2 stores <code>y = 1</code> and loads <code>x</code>. On a Core i7-8565U (GCC 15.2, <code>-O2</code>, 1,000,000 trials with both variables reset to 0 each time), both loads returned 0 in about 70% of trials with release stores and acquire loads (707,973 in one run), and in 0 trials with seq_cst. Both stores were still in their store buffers when the loads ran, which acquire and release permit and seq_cst forbids.</p>

<h3 id="sec-codegen">What Each Order Compiles To</h3>
<p>The cost of an order is whatever extra instruction the target needs to forbid a reordering its hardware would otherwise do. On x86 that cost follows directly from TSO. An acquire load must not let later loads or stores move ahead of it, which is load-to-load and load-to-store reordering, and TSO never does either. A release store must not let earlier loads or stores move after it, which is load-to-store and store-to-store reordering, and TSO never does those either, since the store buffer drains in order. So acquire and release both compile to a plain <code>mov</code>, and their only effect is on the compiler, which must not move accesses across them. A seq_cst store is different: it must not let a later seq_cst load overtake it, and store-to-load is exactly the reordering the store buffer performs. The store therefore has to drain the buffer before any later load runs. GCC 15 emits <code>xchg</code> with a memory operand, which is implicitly <code>lock</code>ed: a locked instruction waits for the store buffer to empty and holds the line in Modified state until it completes, so it is a full barrier and the store in one instruction. Older compilers emitted <code>mov</code> plus <code>mfence</code>, which does the same job with two instructions, and on most Intel cores <code>mfence</code> alone takes longer than a whole locked instruction (compare the two in Agner Fog's instruction tables). For a standalone seq_cst fence GCC 15 emits <code>lock or QWORD PTR [rsp], 0</code>, a do-nothing locked operation on the top of the stack, whose line is almost certainly already in L1 and owned, for the same reason.</p>
<p>Read-modify-writes have no cheap form on x86: <code>lock xadd</code>, <code>lock cmpxchg</code> and the rest are already full barriers. So a relaxed <code>fetch_add</code> costs the same as a seq_cst one there, and what costs time is the line transfer when another core last wrote it. On AArch64 the hardware gives fewer guarantees, so the orders become different instructions: <code>ldar</code> (load-acquire) and <code>stlr</code> (store-release). They also serve for seq_cst, because the architecture forbids an <code>ldar</code> from overtaking an earlier <code>stlr</code>, which is precisely the extra guarantee seq_cst needs. Output from GCC 15.2 at <code>-O2</code> (the AArch64 column from GCC 15.2's <code>aarch64-linux-gnu</code> cross compiler with its default <code>-march=armv8-a</code>):</p>
<div class="tbl"><table>
<thead><tr><th>C11 operation</th><th>x86-64 instruction</th><th>AArch64 instruction</th><th>Why x86 needs that much</th></tr></thead>
<tbody>
<tr><td>Load, relaxed</td><td><code>mov</code></td><td><code>ldr</code></td><td>An aligned load of up to 8 B is atomic by itself</td></tr>
<tr><td>Load, acquire or seq_cst</td><td><code>mov</code></td><td><code>ldar</code> for both. With <code>-march=armv8.3-a</code>: <code>ldapr</code> (acquire), <code>ldar</code> (seq_cst)</td><td>TSO never moves later accesses ahead of a load, and the seq_cst cost is paid on the store side</td></tr>
<tr><td>Store, relaxed or release</td><td><code>mov</code></td><td><code>str</code> (relaxed), <code>stlr</code> (release)</td><td>The store buffer drains in program order, so earlier accesses are visible first</td></tr>
<tr><td>Store, seq_cst</td><td><code>xchg</code></td><td><code>stlr</code></td><td>A later load would otherwise read memory while the store waits in the buffer</td></tr>
<tr><td><code>fetch_add</code>, any order</td><td><code>lock xadd</code></td><td>Call to <code>__aarch64_ldadd8_relax</code> (and siblings per order), which uses <code>ldadd</code> when the CPU has LSE and an <code>ldxr</code>/<code>stxr</code> loop otherwise. With <code>-march=armv8.1-a</code>: <code>ldadd</code> inline</td><td>Atomicity needs the <code>lock</code> prefix, and a locked instruction is always a full barrier</td></tr>
<tr><td><code>atomic_thread_fence</code>, seq_cst</td><td><code>lock or QWORD PTR [rsp], 0</code></td><td><code>dmb ish</code></td><td>Orders the buffered stores before later loads</td></tr>
<tr><td><code>atomic_thread_fence</code>, acq_rel</td><td>Nothing (compiler barrier only)</td><td><code>dmb ish</code></td><td>TSO already gives every ordering except store-to-load</td></tr>
</tbody>
</table></div>
<p>The load row splits on newer Arm targets because <code>ldar</code> does more than acquire asks for. An <code>ldar</code> can't pass an earlier <code>stlr</code>, even one to a different address, so it may have to wait until that store is visible. A seq_cst load needs exactly that, since it keeps a store ahead of a later load. An acquire load doesn't: it only holds back the accesses after it and says nothing about the stores before it. Armv8.3-A therefore includes <code>ldapr</code>, a load-acquire with the weaker RCpc rule (release consistency, processor consistent), which can pass an earlier <code>stlr</code> to a different address and so waits less. The case is common in message passing, where a thread publishes with a release store and then checks another thread's flag with an acquire load. GCC 15.2 emits <code>ldapr</code> for acquire loads and keeps <code>ldar</code> for seq_cst loads when given <code>-march=armv8.3-a</code>, and Clang 21 does the same.</p>
<p>The consequence for portable code: code that uses relaxed or plain accesses where it needs acquire and release often works on x86 by accident, because the hardware supplies the ordering anyway and only the compiler could break it. Ported to Arm, the same code fails intermittently. To check any of this, compile a one-line function with <code>gcc -std=c2x -O2 -S</code> (add <code>-masm=intel</code> for this syntax), or paste it into Compiler Explorer with an x86-64 and an AArch64 GCC side by side. The <code>std::atomic</code> versions compile identically, as shown on <a href="#/cpp-atomics/atomic">Atomics</a>, and the instructions themselves (<code>xchg</code>, <code>cmpxchg</code>, what <code>lock</code> does inside the core) are on <a href="#/sync">Locks and Atomic Instructions</a>.</p>
<p class="refs">References: ISO/IEC 9899:2018 (C17), section 5.1.2.4 (multi-threaded executions and data races) and section 7.17 (atomics) · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Vol. 3A, the "Memory Ordering" section of the multiple-processor management chapter · Arm, <em>Arm Architecture Reference Manual for A-profile</em>, chapter B2 (the AArch64 memory model) · Sewell, Sarkar, Owens, Zappa Nardelli and Myreen, "x86-TSO: A Rigorous and Usable Programmer's Model for x86 Multiprocessors," CACM 2010 · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., section 5.6 (models of memory consistency) · Agner Fog, <em>Instruction Tables</em> · Code checked with GCC 15.2 (x86-64 and the <code>aarch64-linux-gnu</code> cross compiler) at <code>-std=c2x -O2 -Wall -Wextra</code>, <code>ldapr</code> also with Clang 21.1.8, litmus test run on a Core i7-8565U</p>`,
  practice: {
    guided: [
      {
        q: `<p>The producer writes <code>data = 42</code> and then sets <code>ready = 1</code> with relaxed ordering. The consumer spins until <code>ready</code> is 1 (relaxed), then reads <code>data</code>. What can go wrong, and how do you fix it?</p>`,
        a: `<ol class="steps"><li><strong>What relaxed promises.</strong> A relaxed access is atomic, so <code>ready</code> is never torn, but it orders nothing around it. No synchronizes-with edge forms between the two threads, so the write to <code>data</code> and the read of it race, which is undefined behavior in C11.</li><li><strong>How it fails in practice.</strong> The compiler may sink <code>data = 42</code> below the flag store, or hoist the consumer's read of <code>data</code> above the spin loop, since neither move changes single-threaded behavior. On Arm, even if the compiler keeps the order, the two stores can drain to memory out of order and the consumer's loads can be satisfied out of order. Either way the consumer can see <code>ready == 1</code> and <code>data == 0</code>.</li><li><strong>Why x86 hides it.</strong> TSO never reorders store-to-store or load-to-load, so on x86 only the compiler can break this code, and at <code>-O2</code> it often doesn't. The bug then appears only on another compiler version or on Arm.</li><li><strong>The fix.</strong> Make the flag store <code>release</code> and the spin load <code>acquire</code>. When the acquire load reads the released 1, the store synchronizes with it, so <code>data = 42</code> happens before the read, and the read is guaranteed to return 42. On x86 both still compile to a plain <code>mov</code>, so the fix is free there, and on Arm it becomes <code>stlr</code> and <code>ldar</code>.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<pre><code>// x = y = 0
T1: x = 1; r1 = y;
T2: y = 1; r2 = x;</code></pre><p>Can r1 = r2 = 0 with release stores and acquire loads? With seq_cst? What happens on x86?</p>`,
        a: `<p><strong>With release and acquire: yes.</strong> Release orders a store after the accesses before it, and acquire orders a load before the accesses after it. Neither says anything about a store followed by a later load, so each thread's load may complete before its own store is visible. Both threads then read the old 0.</p><p><strong>With seq_cst: no.</strong> All four accesses fall into one total order that agrees with each thread's program order. Whichever store comes first in that order precedes the other thread's load, so that load reads 1, and at least one of r1 and r2 is 1.</p><p><strong>On x86:</strong> acquire and release compile to plain <code>mov</code>s, and the outcome really happens, because each store waits in its core's store buffer while the following load reads the cache. To forbid it, the compiler makes each seq_cst store an <code>xchg</code> (older compilers: <code>mov</code> plus <code>mfence</code>). The implicitly locked <code>xchg</code> drains the store buffer before the load can run, which is precisely the one reordering TSO would otherwise allow.</p>`
      },
      {
        q: `<p>Is a relaxed <code>fetch_add</code> fine for a statistics counter that the main thread reads after joining the workers?</p>`,
        a: `<p>Yes, for two separate reasons. First, atomicity is all the increments need from each other: every <code>fetch_add</code> is one indivisible read-modify-write on the counter's single modification order, so no increment is lost, whatever order they happen in. Second, the final read needs to see all of them, and the join provides that: everything a thread did happens before the return of the <code>pthread_join</code> (or <code>thrd_join</code>) that waits for it. So the main thread's plain read after the joins sees the final count without any ordering on the increments themselves.</p><p>What relaxed would not support is reading the counter <em>while</em> the workers run and drawing conclusions about other data from it, since a relaxed value publishes nothing. On x86 the choice doesn't change the code (it is <code>lock xadd</code> at every order), but on Arm the relaxed version avoids acquire and release semantics, and it documents that the counter guards nothing.</p>`
      },
      {
        q: `<p>A colleague replaces every <code>memory_order_seq_cst</code> in a lock-free queue with <code>memory_order_relaxed</code> on the <code>fetch_add</code> that claims a slot, and benchmarks on a Sapphire Rapids server. The queue gets no faster. Why not, and on what machine would the change matter?</p><div class="given"><p>Given:</p><ul><li>The queue claims a slot with <code>atomic_fetch_add_explicit</code> on one shared 8 B index, called by 16 producer threads on 16 cores</li><li>The benchmark is compiled with GCC 15 at <code>-O2</code></li><li>The rest of the queue's synchronization is unchanged</li></ul></div>`,
        a: `<ol class="steps"><li><strong>Same instruction.</strong> On x86 a <code>fetch_add</code> must be atomic, which requires the <code>lock</code> prefix, and every locked instruction is a full barrier. So GCC emits <code>lock xadd</code> for relaxed and seq_cst alike, and the benchmark runs identical machine code for the claim.</li><li><strong>The real cost is the line.</strong> With 16 producers hammering one index, each <code>lock xadd</code> first has to bring the index's line into its core in Modified state, which means taking it away from whichever core did the last increment. That transfer, not the barrier, is most of the cost, and the memory order doesn't change it.</li><li><strong>Where it matters.</strong> On AArch64 the orders become different instructions: relaxed can use plain <code>ldadd</code>, while seq_cst needs <code>ldaddal</code> (acquire and release semantics), and an <code>ldxr</code>/<code>stxr</code> fallback needs <code>ldaxr</code>/<code>stlxr</code>. Those constrain how the surrounding accesses may overlap, so a relaxed claim can be cheaper there. Even then the shared line usually dominates, so the bigger win on any machine is to reduce contention, for example by having each producer claim a batch of slots per <code>fetch_add</code>.</li></ol>`
      }
    ]
  }
},

{
  id: "barrier",
  region: "conc",
  title: "Sense-Reversing Barriers",
  sections: [
    { id: "sense-flips", label: "Why the Sense Flips" },
    { id: "ordering-pieces", label: "Ordering, Piece by Piece" }
  ],
  body: `
<p>Many parallel programs run in phases: every thread must finish step k before any thread starts step k + 1, because step k + 1 reads what all of step k wrote. A parallel simulator advancing all cores by one cycle is a typical case. A thread barrier enforces that. The simplest version is centralized: one shared counter that each arriving thread decrements, and one shared flag that the last arriver flips to let everyone go. It needs one atomic read-modify-write per thread per episode and nothing else, which makes it the right choice for a handful of threads.</p>
<p>The version here adds a <em>sense</em>, a value that alternates between 0 and 1 from one episode to the next. Each episode runs these steps in order:</p>
<ol>
<li>Each thread flips its private sense, because that flipped value is what this episode's release will look like.</li>
<li>Each thread decrements the shared counter, because the decrement both announces its arrival and tells it whether it was the last one (the old value was 1).</li>
<li>The last arriver resets the counter to n and then sets the shared sense to its new private sense, because the counter must be ready for the next episode before anyone can leave and use it.</li>
<li>Every other thread spins until the shared sense equals its private sense, because that equality is exactly the event "the last arriver has come and gone".</li>
</ol>
<h3 id="sec-sense-flips">Why the Sense Flips</h3>
<p>The problem the sense solves is reuse. A barrier called in a loop is entered again immediately, and threads leave it at different times. If the release were "set <code>flag = 1</code>" with each thread clearing the flag on entry, a fast thread could leave, enter the next episode, and clear the flag before a slow thread had even seen it set. The slow thread would then wait forever for an episode that already ended. With a sense, the value that releases episode k is the opposite of the value that will release episode k + 1. A fast thread that races into episode k + 1 waits for the new value and changes nothing the slow thread is watching, since the shared sense changes only when the last arriver of k + 1 arrives, which can't happen until the slow thread has arrived too. No reinitialization is ever needed.</p>
<pre><code>typedef struct { atomic_int count; atomic_int sense; int n; } barrier_t;

void barrier_wait(barrier_t *b, int *local_sense) {
  int s = !*local_sense;
  *local_sense = s;
  if (atomic_fetch_sub_explicit(&amp;b-&gt;count, 1,
        memory_order_acq_rel) == 1) {
    atomic_store_explicit(&amp;b-&gt;count, b-&gt;n, memory_order_relaxed);
    atomic_store_explicit(&amp;b-&gt;sense, s, memory_order_release);
  } else {
    while (atomic_load_explicit(&amp;b-&gt;sense,
             memory_order_acquire) != s) ;
  }
}</code></pre>
<p>GCC 15.2 at <code>-O2</code> compiles it to very little. The decrement becomes <code>lock sub DWORD PTR [rdi], 1</code> followed by <code>je</code>, because the code only tests whether the old value was 1, so the compiler drops the returned value and branches on the zero flag of the new one. The spin is a plain <code>mov</code> and <code>cmp</code> loop on the sense at offset 4, and the reset and the release store are two plain <code>mov</code>s, for the TSO reasons on <a href="#/c11-ordering/codegen">What Each Order Compiles To</a>:</p>
<pre><code>barrier_wait:
        mov     eax, DWORD PTR [rsi]          <span class="cm">; s = !*local_sense</span>
        xor     edx, edx
        test    eax, eax
        sete    dl
        mov     DWORD PTR [rsi], edx
        lock sub DWORD PTR [rdi], 1           <span class="cm">; fetch_sub(count), acq_rel</span>
        je      .L9                           <span class="cm">; old value was 1: last arriver</span>
.L2:    mov     eax, DWORD PTR 4[rdi]         <span class="cm">; spin: acquire load of sense</span>
        cmp     eax, edx
        jne     .L2
        ret
.L9:    mov     eax, DWORD PTR 8[rdi]         <span class="cm">; b-&gt;n</span>
        mov     DWORD PTR [rdi], eax          <span class="cm">; count = n, relaxed</span>
        mov     DWORD PTR 4[rdi], edx         <span class="cm">; sense = s, release</span>
        ret</code></pre>
<p>A production spin loop also puts <code>_mm_pause()</code> (the <code>pause</code> instruction) in its body. Without it, the core speculatively issues many copies of the load, and when the sense finally changes it has to flush them all as a memory-ordering violation. <code>pause</code> also leaves execution resources to the SMT sibling while the thread waits.</p>

<h3 id="sec-ordering-pieces">Ordering, Piece by Piece</h3>
<p>Each atomic carries the weakest order that still makes the barrier correct, and each choice follows from what that access has to publish or receive:</p>
<ul>
<li>The <code>fetch_sub</code> is <code>acq_rel</code> because it plays both roles. Its release half publishes the arriving thread's pre-barrier writes. Its acquire half matters for the last arriver: the decrements form one chain of read-modify-writes on <code>count</code> (a release sequence), so when the last arriver's acquire reads the value left by that chain, it synchronizes with every earlier arriver's release, and it now sees everyone's writes.</li>
<li>The sense store is <code>release</code> and the spinning loads are <code>acquire</code> because the last arriver has to hand everything it now sees to each waiter. When a waiter's acquire load reads the new sense, the store synchronizes with it, and by transitivity every thread's pre-barrier writes happen before the waiter's post-barrier code.</li>
<li>The counter reset can be <code>relaxed</code> because nobody reads <code>count</code> to learn anything until they have passed the barrier. The reset is sequenced before the release store of the sense, so any thread that acquires the new sense sees the reset too, and only then does it decrement <code>count</code> in the next episode.</li>
</ul>
<p>The same orders explain the cost. Every arrival is a locked operation on one line, so n arrivals take n line transfers in sequence, and the release store then invalidates the copy of the sense line in every spinning core, so n − 1 cores miss on it at once. That is fine for 4 or 8 threads and poor for 64, which is where tree and dissemination barriers come in (see the second interview question). To check that the barrier works, a test can have each of several threads write its own slot before the barrier and check every other slot after it: run under <code>-fsanitize=thread</code>, it reports no race and no stale value.</p>
<p class="refs">References: Mellor-Crummey and Scott, "Algorithms for Scalable Synchronization on Shared-Memory Multiprocessors," ACM TOCS 1991 · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., section 5.5 (synchronization) · ISO/IEC 9899:2018 (C17), section 5.1.2.4 (release sequences) · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em> (the <code>pause</code> instruction in spin-wait loops) · Code checked with GCC 15.2 at <code>-std=c2x -O2 -Wall -Wextra</code>, run with 4 threads for 20,000 episodes under AddressSanitizer, UndefinedBehaviorSanitizer and ThreadSanitizer</p>`,
  practice: {
    guided: [
      {
        q: `<p>Trace two episodes of the <code>barrier_wait</code> code on this page with n = 2, count = 2, sense = 0, and both local senses 0. T0 arrives first each time.</p>`,
        a: `<ol class="steps"><li><strong>Episode 1, T0 arrives.</strong> T0 flips its local sense from 0 to 1. Its <code>fetch_sub</code> returns the old count 2 and leaves 1. Since 2 isn't 1, T0 isn't last, so it spins until the shared sense equals its local 1.</li><li><strong>Episode 1, T1 arrives.</strong> T1 also flips its local sense to 1. Its <code>fetch_sub</code> returns 1 and leaves 0, so T1 is last. It resets count to n = 2, then stores sense = 1. T0's next load sees 1, which matches its local sense, and it leaves. T1 never spins.</li><li><strong>Episode 2, T0 arrives.</strong> Both local senses flip back to 0. T0's <code>fetch_sub</code> returns 2 again, because T1 reset the counter before releasing anyone, and T0 could only leave after seeing that release. T0 spins until the shared sense is 0.</li><li><strong>Episode 2, T1 arrives.</strong> T1's <code>fetch_sub</code> returns 1, so it resets count to 2 and stores sense = 0, and T0 leaves. The state is back to count = 2 and sense = 0, the initial state, with no reinitialization by anyone: the counter was reset by each last arriver, and the sense simply alternated.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A naive barrier:</p><ul><li>The last thread sets <code>flag = 1</code></li><li>Waiters spin on <code>flag == 1</code></li><li>On entry, each thread sets <code>flag = 0</code></li></ul><p>What breaks?</p>`,
        a: `<p>It deadlocks when one thread runs ahead. The flag has only one "go" value, and the same variable is cleared at the start of every episode, so a release can be undone before everyone has seen it:</p><ol class="steps"><li><strong>Release.</strong> The last thread of episode k sets <code>flag = 1</code>. A fast waiter sees it at once and leaves.</li><li><strong>Early re-entry.</strong> The fast thread enters episode k + 1 and sets <code>flag = 0</code> on entry, while a slow thread from episode k is still between two loads of the flag (descheduled, or just slow).</li><li><strong>Lost wakeup.</strong> The slow thread's next load reads 0, so it keeps spinning for episode k. Episode k + 1 can't complete either, since it needs the slow thread to arrive, so everyone waits forever.</li></ol><p>Sense reversal fixes it because consecutive episodes wait for opposite values and nobody clears the shared flag. The only write to the shared sense in episode k + 1 is made by its last arriver, which can't exist until the slow thread has left episode k and arrived.</p>`
      },
      {
        q: `<p>How does this barrier scale to 64 threads, and what would you use instead?</p>`,
        a: `<p>Badly, and the reason is the two shared lines. Each arrival is a locked <code>fetch_sub</code> on the counter line, and the core doing it must own the line, so the 64 arrivals pass the line from core to core one at a time: the arrival phase costs 64 line transfers in sequence, growing linearly with n. The release is a store to the sense line that 63 cores are spinning on, so it invalidates 63 copies, and all 63 cores miss on the line at once and queue at its home for a fresh copy.</p><p>The alternatives remove the single hot line:</p><ul><li><strong>Combining-tree barrier:</strong> threads arrive in groups of a few at small counters on separate lines, and only the last of each group moves up the tree, so each counter sees a few transfers and the arrival phase takes about log n steps.</li><li><strong>Dissemination or tournament barrier:</strong> in each of about log<sub>2</sub> n rounds, each thread signals a partner's flag and waits on its own, so every thread spins on a line only one other thread writes, and no line is shared by many cores.</li><li><strong>Padding:</strong> whichever design you use, each per-thread flag goes on its own line, otherwise false sharing brings the hot line back (see <a href="#/false-sharing">False Sharing and Cache-Line Isolation</a>).</li></ul>`
      }
    ]
  }
},

{
  id: "false-sharing",
  region: "conc",
  title: "False Sharing and Cache-Line Isolation",
  sections: [
    { id: "fixing-it", label: "Fixing It" },
    { id: "choosing-size", label: "Choosing the Size" },
    { id: "finding-it", label: "Finding It" }
  ],
  body: `
<p>Caches track ownership per line, not per byte, because one tag and one coherence state per 64 B line is what makes the tag arrays affordable. The price is that the protocol can't tell two variables in the same line apart. To write, a core needs the line in Modified state, which invalidates every other copy (see <a href="#/mesi">Cache Coherence and MESI</a>). If two threads on two cores write two different variables that happen to share a line, each write takes the line away from the other core, and the next write on that core has to fetch it back: a read-for-ownership miss that costs a cross-core transfer of tens of nanoseconds, where the same store to an owned line would take a cycle. Nothing is logically shared, yet the line moves on nearly every write. That is false sharing. When the threads really write the same variable it is true sharing, and only changing the algorithm helps. When they write different variables, changing the layout fixes it completely.</p>
<h3 id="sec-fixing-it">Fixing It</h3>
<p>The fix is to give each thread's hot data a line of its own, which takes alignment and size together. Alignment puts the start of the data at a line boundary, and the size makes the next object start at the next boundary:</p>
<pre><code>#define LINE 64
typedef struct {
  _Alignas(LINE) long counter;
  char pad[LINE - sizeof(long)];
} per_thread_t;

_Static_assert(sizeof(per_thread_t) % LINE == 0, "not line-sized");
_Static_assert(_Alignof(per_thread_t) == LINE, "not line-aligned");</code></pre>
<p><code>_Alignas(LINE)</code> on the first member raises the alignment of the whole struct to 64 B, since a struct is as aligned as its most aligned member. The size then follows from a rule C already has: <code>sizeof</code> of a struct is always a multiple of its alignment, so that every element of an array of it is aligned. The struct would be 64 B even without <code>pad</code>, and GCC 15 reports <code>sizeof(per_thread_t)</code> = 64 B either way. The explicit pad documents the intent and keeps the size right if someone later removes the <code>_Alignas</code>. The two static asserts turn a layout mistake into a compile error instead of a slow program. In C23, <code>alignas</code> is a keyword with the same meaning.</p>
<p>Alignment requests only hold where the compiler or allocator honors them. Static and automatic objects are placed correctly, but <code>malloc</code> guarantees only 16 B alignment on x86-64 glibc, so an array of these structs on the heap needs <code>aligned_alloc(64, n * sizeof(per_thread_t))</code>, otherwise two elements can straddle one line again. The C++ equivalent is <code>alignas</code> plus <code>std::hardware_destructive_interference_size</code>, covered on <a href="#/cpp-cost/false-sharing">False Sharing</a>.</p>
<h3 id="sec-choosing-size">Choosing the Size</h3>
<p>64 B is the line size on every current x86 core, and it is what GCC 15 reports for x86-64 in its <code>__GCC_DESTRUCTIVE_SIZE</code> macro (the value behind C++'s <code>hardware_destructive_interference_size</code>). Two things argue for padding to 128 B instead. First, some cores use larger lines: IBM POWER uses 128 B lines, and Apple's M-series cores report a 128 B line size. Second, Intel's L2 spatial prefetcher treats lines in 128 B-aligned pairs and fetches the partner of a line that misses, so two cores writing adjacent 64 B lines keep pulling each other's line along with their own, a weaker form of the same ping-pong. Padding hot per-thread structures to 128 B is therefore a cheap hedge. It costs 64 B per thread, which is nothing for a few dozen counters, but the hedge isn't free for large arrays of small objects, where doubling the footprint costs cache capacity instead.</p>
<h3 id="sec-finding-it">Finding It</h3>
<p>False sharing doesn't show up in the source, since every variable is private to one thread. It shows up as loads and stores that are slow for no visible reason, so the tools look for the coherence events directly. <code>perf c2c</code> samples memory accesses with their data addresses (PEBS on Intel, IBS on AMD), and counts loads that hit a line held in Modified state in another core's cache (HITM). It groups the samples by cache line and shows which offsets in the line each thread touches. Different threads at different offsets of one line is false sharing. All threads at the same offset is true sharing. Because it relies on PEBS or IBS, it doesn't work inside most virtual machines, WSL included. A cruder check works anywhere: time the threads with the data packed and with each item padded to its own line, and see whether the gap grows with the thread count.</p>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., section 5.3 (coherence misses, including false sharing) · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em> (the L2 spatial prefetcher and false sharing) · ISO/IEC 9899:2018 (C17), section 6.7.5 (alignment specifier) · The <code>perf-c2c</code> man page · Code checked with GCC 15.2 at <code>-std=c2x -O2 -Wall -Wextra</code> on glibc 2.43</p>`,
  practice: {
    guided: [
      {
        q: `<p>Eight threads each update their own 8-byte counter in <code>long counters[8]</code>. What's wrong, and how big is the fixed array with 64-byte lines?</p>`,
        a: `<ol class="steps"><li><strong>What's wrong.</strong> The array is 8 counters × 8 B = 64 B, and a global <code>long</code> array is only guaranteed 8 B alignment, so all eight counters sit in one or two lines. Every increment needs that line in Modified state, so each write invalidates the other cores' copies, and the line moves between cores on nearly every update although no counter is shared.<div class="math chain"><span>\\(\\displaystyle S_{\\text{packed}} = 8\\ \\text{counters} \\times \\frac{8\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = 64\\ \\text{B} \\)</span></div></li><li><strong>The fix.</strong> Wrap each counter in a struct aligned to the line size, so the struct's size rounds up to a whole line and each array element starts on its own line. Each core then keeps its own line in Modified state and its increments hit in L1.</li><li><strong>Size with 64 B lines.</strong> Each element now occupies a whole line.<div class="math chain"><span>\\(\\displaystyle S_{64} = 8\\ \\text{counters} \\times \\frac{64\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = \\mathbf{512}\\ \\textbf{B} \\)</span></div></li><li><strong>Size with the 128 B hedge.</strong> Padding to 128 B, against the adjacent-line prefetcher or a 128 B line, doubles it.<div class="math chain"><span>\\(\\displaystyle S_{128} = 8\\ \\text{counters} \\times \\frac{128\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = \\mathbf{1024}\\ \\textbf{B} \\)</span></div>Either way the cost is a few hundred bytes of mostly empty lines, which is negligible next to removing a cross-core transfer from every increment.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p><code>perf c2c</code> shows heavy modified-line hits on a line holding a lock and the data it protects. Is that false sharing?</p>`,
        a: `<p>Partly, and the answer depends on who touches which bytes. The lock word and the data it protects are true sharing: whoever takes the lock writes the lock word and then reads and writes the data, so the line has to move to that core anyway, and putting them in one line actually helps, because one transfer brings both.</p><p>The false part comes from anything else in the line. If read-mostly fields (a configuration value, a pointer to a table) share the line with the lock word, every acquire writes the line and invalidates the copies held by threads that only wanted to read those fields, and each of their next reads misses. <code>perf c2c</code> shows this as HITM loads at offsets other than the lock's. The fixes follow from that split:</p><ul><li>Move read-mostly fields to their own line, because a line that is never written can stay Shared in every core's cache.</li><li>Keep the lock and the data it protects together, because they move together anyway.</li><li>Reduce the contention itself with finer-grained locks or per-thread batching, because even perfect layout can't remove the true sharing of a hot lock.</li></ul>`
      },
      {
        q: `<p>A market-data handler runs 4 threads on one Sapphire Rapids socket, and each thread increments its own message counter once per message. The counters were declared as <code>uint64_t counts[4]</code>. Estimate the time per increment before and after padding each counter to its own line, and the throughput each layout caps the handler at.</p><div class="given"><p>Given:</p><ul><li>Each thread processes messages back to back, so its increments arrive continuously</li><li>Increments from different threads interleave, so every increment finds the line last written by another core</li><li>Cache lines are 64 B, and the padded version gives each counter one whole line</li><li>A core-to-core transfer of a modified line takes 60 ns on this socket</li><li>An increment that hits an owned line in L1 takes 1 ns, including the dependent load and store</li><li>Ignore everything else the handler does per message</li></ul></div>`,
        a: `<ol class="steps"><li><strong>Where the counters sit.</strong> The array is 4 counters × 8 B = 32 B, so all four share one line (or two at most, which the estimate ignores). With interleaved increments, each increment must first take the line from another core.<div class="math chain"><span>\\(\\displaystyle S = 4\\ \\text{counters} \\times \\frac{8\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div></li><li><strong>Packed: time per increment.</strong> Each increment waits for the transfer and then does its L1 update.<div class="math chain"><span>\\(\\displaystyle t_{\\text{packed}} = 60\\ \\text{ns} + 1\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 61\\ \\text{ns} \\)</span></div></li><li><strong>Packed: throughput cap.</strong> Only one core can own the line at a time, so the increments of all four threads serialize on it, and adding threads adds no throughput.<div class="math chain"><span>\\(\\displaystyle R_{\\text{packed}} = \\frac{1\\ \\text{increment}}{61\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{16.4}\\ \\textbf{million increments/s in total} \\)</span></div></li><li><strong>Padded.</strong> Each counter has its own line, which stays Modified in its own core, so every increment is the 1 ns L1 case and the four threads run in parallel.<div class="math chain"><span>\\(\\displaystyle R_{\\text{padded}} = 4\\ \\text{threads} \\times \\frac{1\\ \\text{increment}}{1\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = \\mathbf{4000}\\ \\textbf{million increments/s in total} \\)</span></div></li><li><strong>Conclusion.</strong> The packed layout makes a bookkeeping counter cost 61 ns per increment instead of 1 ns, and it caps the whole handler at the rate one line can move between cores. The padding costs little memory.<div class="math chain"><span>\\(\\displaystyle M_{\\text{padded}} = 4\\ \\text{counters} \\times \\frac{64\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = \\mathbf{256}\\ \\textbf{B} \\)</span></div></li></ol>`
      }
    ]
  }
}
]);
