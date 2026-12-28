/* Page of the region Concurrency in C and C++ (conc), registered with addPages().
   What Atomics Compile To: what std::atomic compiles to and what it costs.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("conc", [
{
  id: "cpp-atomics",
  region: "conc",
  title: "What Atomics Compile To",
  sections: [
    { id: "atomic", label: "Atomics Down to x86 Instructions" }
  ],
  body: `
<p>The memory orders say what an atomic operation guarantees (<a href="#/c11-ordering">C11 Memory Ordering</a>). This page shows what GCC emits for each one on x86, why most of them need no extra instruction there, and what the ones that do cost. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed), and all timings are from an Intel Core i7-8565U (Whiskey Lake, a Skylake-family core) under WSL 2.</p>

<h3 id="sec-atomic">Atomics Down to x86 Instructions</h3>
<p><code>std::atomic&lt;T&gt;</code> and the memory orders are the same model as C11's <code>_Atomic</code>, covered on <a href="#/c11-ordering">C11 Memory Ordering</a>, whose <a href="#/c11-ordering/codegen">code generation section</a> has the full mapping table. This section explains why x86 needs so little, and what that costs. Each order says which other memory accesses may be reordered around the atomic one. The compiler's job is to stop both itself and the CPU from doing any reordering the order forbids, and the instructions it needs depend on what the hardware already guarantees.</p>
<p>x86 implements <em>total store order</em> (TSO, see <a href="#/consistency/tso">TSO and the Store Buffer</a>). Loads are not reordered with older loads, stores are not reordered with older loads or older stores, and stores become visible in program order. The one reordering it allows is a younger load completing before an older store to a different address, because the store waits in the store buffer while the load reads the cache. Compare that with what the orders ask for:</p>
<ul>
<li><strong>An acquire load</strong> must not be passed by later loads or stores. TSO already guarantees that for every load, so it's a plain <code>mov</code>.</li>
<li><strong>A release store</strong> must not be passed by earlier loads or stores. TSO already guarantees that for every store, so it's a plain <code>mov</code> too.</li>
<li><strong>Relaxed</strong> asks for atomicity only, which an aligned 8 B <code>mov</code> already has. So on x86, relaxed loads and stores compile to exactly the same instructions as acquire and release. Relaxed still matters: it lets the <em>compiler</em> reorder and combine accesses, and on Arm it changes the instructions.</li>
<li><strong>A seq_cst store</strong> must also not be passed by a later seq_cst load. That is the store-then-load reordering TSO allows, so the store buffer has to drain before any later load. GCC emits <code>xchg</code> with a memory operand, which has an implicit <code>lock</code> and is a full barrier. The alternative, <code>mov</code> then <code>mfence</code>, is two instructions, and <code>mfence</code> also waits for weakly ordered streaming stores the program doesn't need ordered.</li>
<li><strong>Read-modify-writes</strong> (<code>fetch_add</code>, <code>exchange</code>, <code>compare_exchange</code>) must be atomic, which takes a <code>lock</code> prefix, and every <code>lock</code>ed instruction is a full barrier on x86. So every memory order compiles to the same instruction for them.</li>
</ul>
<p>What GCC 15.2 emitted for <code>std::atomic&lt;uint64_t&gt;</code>, with the AArch64 code from GCC 15's cross compiler for comparison:</p>
<div class="tbl"><table>
<thead><tr><th>C++ operation</th><th>x86-64</th><th>AArch64, <code>-march=armv8.1-a</code></th></tr></thead>
<tbody>
<tr><td><code>load(relaxed)</code></td><td><code>mov rax, [seq]</code></td><td><code>ldr</code></td></tr>
<tr><td><code>load(acquire)</code>, <code>load(seq_cst)</code></td><td><code>mov rax, [seq]</code></td><td><code>ldar</code> (acquire becomes <code>ldapr</code> with <code>-march=armv8.3-a</code>, see <a href="#/c11-ordering/codegen">why</a>)</td></tr>
<tr><td><code>store(relaxed)</code></td><td><code>mov [seq], rdi</code></td><td><code>str</code></td></tr>
<tr><td><code>store(release)</code></td><td><code>mov [seq], rdi</code></td><td><code>stlr</code></td></tr>
<tr><td><code>store(seq_cst)</code></td><td><code>xchg rdi, [seq]</code></td><td><code>stlr</code></td></tr>
<tr><td><code>fetch_add</code>, result used</td><td><code>lock xadd [seq], rax</code></td><td><code>ldadd</code> (relaxed), <code>ldaddal</code> (seq_cst)</td></tr>
<tr><td><code>fetch_add</code>, result unused</td><td><code>lock add [seq], rdi</code></td><td>same as used</td></tr>
<tr><td><code>exchange</code></td><td><code>xchg rax, [seq]</code></td><td><code>swpal</code> (seq_cst)</td></tr>
<tr><td><code>compare_exchange_strong</code></td><td><code>lock cmpxchg [seq], rsi</code>, then <code>sete</code></td><td><code>casal</code></td></tr>
<tr><td><code>fetch_or</code>, result used</td><td>a <code>lock cmpxchg</code> retry loop (x86 has no fetch-or instruction)</td><td><code>ldsetal</code></td></tr>
<tr><td><code>atomic_thread_fence(seq_cst)</code></td><td><code>lock or QWORD PTR [rsp], 0</code></td><td><code>dmb ish</code></td></tr>
<tr><td><code>atomic_thread_fence(acq_rel)</code></td><td>nothing</td><td><code>dmb ish</code></td></tr>
</tbody>
</table></div>
<p>Two GCC choices stand out. The seq_cst fence is a dummy locked RMW on the top of the stack, not <code>mfence</code>, because any <code>lock</code>ed instruction is a full barrier and on recent Intel and AMD cores it's faster than <code>mfence</code>. And with the default <code>-march=armv8-a</code>, Ubuntu's GCC compiles Arm RMWs to calls to helpers such as <code>__aarch64_ldadd8_acq_rel</code> (outline atomics), which check at run time whether the CPU has the Armv8.1 LSE instructions and fall back to an <code>ldaxr</code>/<code>stlxr</code> retry loop if not.</p>
<p><strong>What it costs.</strong> A plain <code>mov</code> store retires into the store buffer and costs about a cycle of throughput. Anything that drains the store buffer or locks a cache line costs an order of magnitude more, even on a line no other core touches. Agner Fog's instruction tables, and a loop on this machine counting user-mode cycles with <code>perf stat</code> (100,000,000 iterations, one cache line, one thread):</p>
<div class="tbl"><table>
<thead><tr><th>Instruction</th><th>Skylake: Agner Fog (µops, cycles)</th><th>Zen 4: Agner Fog (ops, cycles)</th><th>i7-8565U measured (cycles per iteration)</th></tr></thead>
<tbody>
<tr><td><code>mov</code> store</td><td>1 µop, throughput 1 per cycle</td><td>1 op</td><td>1.0</td></tr>
<tr><td><code>xchg</code> reg, mem</td><td>8 µops, latency 23</td><td>2 ops, latency 7 to 8</td><td>19.2</td></tr>
<tr><td><code>lock add</code></td><td>8 µops, reciprocal throughput 18</td><td>2 ops, latency about 8</td><td>20.8</td></tr>
<tr><td><code>lock xadd</code></td><td>9 µops, reciprocal throughput 18</td><td>4 ops, latency 8</td><td></td></tr>
<tr><td><code>lock cmpxchg</code></td><td>10 µops, reciprocal throughput 18</td><td>5 ops, latency 9</td><td>36.2 (with the load before it)</td></tr>
<tr><td><code>mov</code> + <code>mfence</code></td><td><code>mfence</code>: 4 µops, reciprocal throughput 33</td><td><code>mfence</code>: 6 ops, reciprocal throughput about 60</td><td>75.5</td></tr>
<tr><td><code>mov</code> + <code>lock or [rsp], 0</code></td><td>as <code>lock</code> RMW</td><td>as <code>lock</code> RMW</td><td>21.0</td></tr>
</tbody>
</table></div>
<p>The measured <code>mfence</code> is much slower than Agner's figure. We found no primary source that explains the gap (Agner measured a different stepping and microcode), so treat it as this machine's number. Either way it confirms why GCC avoids <code>mfence</code>. These are uncontended numbers. When several cores write the same line, each locked operation also waits for the line to arrive from another core's cache, which takes from tens to over a hundred nanoseconds depending on the topology (see <a href="#/sync/locked-rmw">Inside a Locked Instruction</a> and <a href="#/false-sharing">False Sharing</a>).</p>
<p>The practical consequences:</p>
<ul>
<li>On x86, choosing <code>relaxed</code> for a <code>fetch_add</code> saves nothing, since every order is the same <code>lock add</code>. To make a hot counter cheap, take away the atomic RMW altogether: keep a per-thread plain counter and publish it now and then with a relaxed store, which is a <code>mov</code>.</li>
<li>A seq_cst store is about 20 times the cost of a release store, and for publishing data (fill a buffer, then set a flag) release is enough. Use seq_cst only when a store must be ordered before a later load from another location, as in Dekker-style handshakes.</li>
<li>Code that works on x86 can be wrong on Arm. A relaxed flag that "works" on x86 is really getting acquire and release from TSO for free. Compiled for Arm, it becomes plain <code>ldr</code> and <code>str</code>, which the core may reorder with the data accesses around them.</li>
</ul>

<p class="refs">References: Agner Fog, Instruction Tables (2025-09-20 edition: Skylake and Zen 4 tables) · Sewell et al., C/C++11 mappings to processors · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, glibc 2.43, AArch64 code from the aarch64-linux-gnu GCC 15 cross compiler, timings on an Intel Core i7-8565U under WSL 2 (perf stat for cycles)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A strategy thread increments a shared statistics counter with <code>counter.fetch_add(1)</code> for every order book update. A colleague proposes switching to <code>fetch_add(1, std::memory_order_relaxed)</code> to make it cheaper. Find the share of the thread spent on the increment before and after the change, and propose something that actually helps.</p><p>Given:</p><ul><li>Update rate: 10,000,000 updates/s on one thread.</li><li>Core: Skylake-SP at 3.0 GHz.</li><li>Agner Fog's Skylake table: <code>lock add</code> and <code>lock xadd</code> have a reciprocal throughput of 18 cycles, a plain <code>mov</code> store about 1 cycle.</li><li>The counter's cache line is written only by this thread, and read once per second by a monitoring thread.</li><li>Assume each locked instruction costs its reciprocal throughput in cycles and overlaps with nothing else.</li></ul>`,
        a: `<ol class="steps">
<li><strong>What the code compiles to.</strong> On x86 every read-modify-write needs a <code>lock</code> prefix to be atomic, and a locked instruction is always a full barrier. So <code>fetch_add</code> compiles to <code>lock add</code> (or <code>lock xadd</code> if the result is used) for every memory order, seq_cst and relaxed alike. The proposed change produces identical machine code.</li>
<li><strong>Cycles per second on the increment.</strong><div class="math chain"><span>\\(\\displaystyle C = \\frac{10{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{18\\ \\text{cycles}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{180{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Share of the thread.</strong><div class="math chain"><span>\\(\\displaystyle \\text{share} = \\frac{180{,}000{,}000\\ \\text{cycles}}{3{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{6\\%} \\)</span></div>Before and after the change, since the instruction is the same.</li>
<li><strong>A fix that helps.</strong> Only this thread writes the counter, so it needs no atomic RMW at all. Keep a plain <code>uint64_t</code> in the thread, increment it (an ordinary add), and publish it to a <code>std::atomic&lt;uint64_t&gt;</code> with <code>store(local, std::memory_order_relaxed)</code>, which is a plain <code>mov</code>. The monitor's relaxed load sees a recent value, which is all statistics need, and an aligned 8 B store can't tear.<div class="math chain"><span>\\(\\displaystyle C' = \\frac{10{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{10{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{share}' = \\frac{10{,}000{,}000\\ \\text{cycles}}{3{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.33\\%} \\)</span></div>Publishing every update is the simple version. Publishing only every few thousand updates removes even most of the store traffic to the line the monitor reads.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Two threads run this handshake, each on its own core of an x86 server: thread 0 does <code>a.store(1, release); r0 = b.load(acquire);</code> and thread 1 does <code>b.store(1, release); r1 = a.load(acquire);</code>, with <code>a</code> and <code>b</code> both <code>std::atomic&lt;int&gt;</code> starting at 0. A test sees r0 == 0 and r1 == 0 in the same run. Is the hardware broken? What instructions do these compile to, what single change fixes it, what does the fix compile to, and why that instruction rather than <code>mov</code> plus <code>mfence</code>?</p>`,
        a: `<p><strong>Not broken.</strong> Release and acquire compile to plain <code>mov</code>s on x86, because total store order already keeps loads in order with later accesses and stores in order with earlier ones. The one reordering TSO allows is exactly this one: each thread's store sits in its core's store buffer while its later load, to a different address, reads the cache. Both loads can read 0 before either store becomes visible. The C++ model allows the same outcome for release and acquire, since no release store is read by an acquire load here, so no synchronizes-with edge exists.</p>
<p><strong>The fix:</strong> make both stores and both loads <code>memory_order_seq_cst</code> (the default). Sequential consistency requires a single total order of all seq_cst operations that every thread agrees on, and in any such order one of the stores comes before the other thread's load, so at least one load sees 1.</p>
<p><strong>What it compiles to.</strong> The seq_cst loads stay <code>mov</code>. The seq_cst stores become <code>xchg</code> with a memory operand. <code>xchg</code> with memory is implicitly locked, and a locked instruction can't complete until the store buffer has drained and the store is globally visible, so the following load can't run ahead of it. Putting the barrier on the store side is the convention GCC and Clang share, so loads, which are more frequent, stay cheap.</p>
<p><strong>Why not <code>mov</code> + <code>mfence</code>?</strong> Both are correct, but one locked instruction is cheaper than two instructions, the second of which is a fence with extra duties: <code>mfence</code> also orders non-temporal stores and, on recent Intel cores after microcode updates, behaves even more like a serializing instruction. GCC uses the same reasoning for <code>atomic_thread_fence(seq_cst)</code>, which it compiles to <code>lock or QWORD PTR [rsp], 0</code>.</p>`
      }
    ]
  }
}
]);
