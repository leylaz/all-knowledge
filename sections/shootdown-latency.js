/* Page of the region Virtual Memory (vm), registered with addPages() and placed
   after shootdown-triggers. Shootdowns in Low-Latency Systems: cost to a hot
   thread, hidden sources, threads or processes, prevention, and diagnosis. */

addPages("vm", [
{
  id: "shootdown-latency",
  region: "vm",
  title: "Shootdowns in Low-Latency Systems",
  sections: [
    { id: "tail", label: "Why a Trading System Cares" },
    { id: "sources", label: "Hidden Sources in Your Own Process" },
    { id: "split", label: "Threads or Processes" },
    { id: "myths", label: "What Doesn't Protect You" },
    { id: "prevent", label: "Preventing Them" },
    { id: "find", label: "Finding the Culprit" },
    { id: "spike", label: "Worked Example: A Spike Twice a Second" }
  ],
  body: String.raw`
<p>A trading system's hot thread typically owns a core, spins on a network queue in user space, and makes no system calls. Everything it can control has been removed from its path. A TLB shootdown gets through anyway, because another thread causes it. This page is about what that costs, where it comes from, and how to get rid of it. The mechanism is in <a href="#/tlb-shootdowns">TLB Shootdowns</a>, and each trigger is explained in <a href="#/shootdown-triggers">What Triggers a Shootdown</a>.</p>

<h3 id="sec-tail">Why a Trading System Cares</h3>
<p>What matters is <strong>tick-to-trade</strong>: the time from a market data packet arriving to the order leaving. Software systems aim for a few microseconds or less, and the slow cases count most, since bursts of market data are when both the opportunity and the risk of a stale quote are greatest. A shootdown is a poor fit for that in three ways.</p>
<ul>
<li><strong>It is as long as the whole job.</strong> An interruption of one to several microseconds can double the time of a message that takes one or two.</li>
<li><strong>It hides from averages.</strong> A few hundred interruptions per second add nanoseconds to the mean and microseconds to the p99.9.</li>
<li><strong>It correlates with load.</strong> Bursts of messages make helper threads log more, allocate more, and free more, so the interruptions cluster when they hurt most.</li>
</ul>
<p>The interrupt is also only part of the bill. The thread returns with entries missing from its TLB and with handler code and data in its caches:</p>
<details class="ex"><summary>Worked example: what one shootdown costs a hot thread</summary>
<p><strong>Question.</strong> A strategy thread runs at 3.0 GHz and needs 800 ns per message. A logging thread in the same process unmaps memory. Assume:</p>
<ul>
<li>Interrupt entry, handler overhead, and exit take 1.0 µs, not counting the invalidations.</li>
<li>Each page-by-page invalidation takes 200 cycles, and a full flush takes 300 cycles.</li>
<li>Each TLB miss after the return stalls the thread for 35 cycles, and none of that overlaps with other work.</li>
<li>After page-by-page invalidation, the thread takes 60 extra misses, because the handler displaced some entries and the page-walk caches were dropped. After a full flush, it takes 400.</li>
<li>Linux flushes page by page up to 33 pages.</li>
<li>The shootdown begins while a message is being processed, and all the extra misses fall within that message.</li>
</ul>
<p>How long is a message delayed if the logger unmaps 8 pages, and if it unmaps 64?</p>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>8 pages, page by page.</strong> Handler 1.0 µs, invalidations 8 pages &times; 200 cycles / 3.0 GHz &asymp; 0.53 µs, refill 60 misses &times; 35 cycles / 3.0 GHz = 0.70 µs. In total about <strong>2.23 µs</strong>, so an 800 ns message takes about 3.03 µs.</li>
<li><strong>64 pages, full flush.</strong> Handler 1.0 µs, flush 300 cycles / 3.0 GHz = 0.10 µs, refill 400 misses &times; 35 cycles / 3.0 GHz &asymp; 4.67 µs. In total about <strong>5.77 µs</strong>, and the message takes about 6.57 µs.</li>
</ol>
<p>In the second case, 81% of the damage comes <em>after</em> the handler has returned. A tool that reports only time spent in interrupts would show 1.1 µs and miss the rest.</p>
</details>

<h3 id="sec-sources">Hidden Sources in Your Own Process</h3>
<p>Few programs call <code>munmap</code> on purpose. These are the usual ways that a helper thread reaches it, or something equivalent, while the hot thread runs:</p>
<div class="tbl"><table>
<tr><th>What the code does</th><th>What the kernel sees</th><th>Why it is easy to miss</th></tr>
<tr><td>Frees a large block: a log buffer, a big <code>std::vector</code>, a snapshot</td><td><code>munmap</code></td><td>glibc maps large blocks separately. The threshold starts at 128 KiB and adapts up to 32 MiB, so anything larger is always mapped and unmapped</td></tr>
<tr><td>Frees many small blocks</td><td><code>brk</code> that shrinks the heap, or <code>madvise</code> or <code>munmap</code> on a thread's arena</td><td>It depends on what happens to sit at the top of the heap, so it comes and goes</td></tr>
<tr><td>Uses jemalloc or tcmalloc</td><td><code>madvise</code>, on a timer</td><td>Idle memory is returned some time after the <code>free</code>, possibly by a different thread</td></tr>
<tr><td>Ends a thread</td><td><code>madvise</code> or <code>munmap</code> on its stack</td><td>Thread pools that shrink when idle do it on their own</td></tr>
<tr><td>Calls <code>system</code>, <code>popen</code>, or <code>fork</code></td><td>With a real <code>fork</code>, a full flush, then copy-on-write faults</td><td>Often buried in a monitoring or alerting library. glibc's <code>system</code> and <code>popen</code> use <code>posix_spawn</code>, which copies no page table, but a direct <code>fork</code> does</td></tr>
<tr><td>Closes a plug-in or a memory-mapped file</td><td><code>dlclose</code> or <code>munmap</code></td><td>File readers often map files internally</td></tr>
<tr><td>Loads a plug-in, or resolves a library</td><td><code>mprotect</code> after relocation</td><td>Lazy loading puts this in the middle of the trading day</td></tr>
<tr><td>Runs a managed runtime or JIT in the process</td><td><code>mprotect</code>, <code>madvise</code>, and expedited <code>membarrier</code></td><td>Runtimes change page permissions to install code or to stop threads</td></tr>
</table></div>
<p>All of these are triggered by one thread and paid for by every running thread of the process.</p>

<h3 id="sec-split">Threads or Processes</h3>
<p>Because a process's own mapping changes interrupt only its own cores, moving the messy work into <strong>another process</strong> removes the whole table above from the hot thread's life. The logger, the risk reporter, and the admin console run as separate processes and talk to the hot process through ring buffers in shared memory. Their <code>free</code>, <code>munmap</code>, and <code>fork</code> calls stay on their own cores. The measurement in <a href="#/shootdown-triggers/measured">Same Process or Another</a> shows exactly that, for shared memory too.</p>
<p>The hot path loses nothing by it. A cache line moves between cores the same way whether the two sides are threads or processes, since caches work on physical addresses. The costs are in engineering: shared structures can't contain ordinary pointers, because each process may map the segment at a different address, and startup, shutdown, and crash recovery need a protocol.</p>
<p>The split has limits, and they are the operations that act on frames or on the kernel:</p>
<ul>
<li><strong>Eviction, migration, and huge page collapse</strong> of the shared segment interrupt every process that maps it.</li>
<li><strong>Shrinking or hole-punching the shared file</strong> does too, so the segment should get its final size at startup and keep it.</li>
<li><strong>Kernel mapping purges</strong> reach every core, whoever caused them.</li>
</ul>
<div class="tbl"><table>
<tr><th>Event while the hot thread runs</th><th>Helper is a thread of the hot process</th><th>Helper is a separate process</th></tr>
<tr><td>Helper frees a large buffer</td><td>Hot core interrupted</td><td>No effect</td></tr>
<tr><td>Helper forks</td><td>Hot core fully flushed, then copy-on-write faults</td><td>No effect</td></tr>
<tr><td>Helper crashes</td><td>The whole process dies with it</td><td>Hot process keeps running</td></tr>
<tr><td>Kernel migrates or evicts a shared page</td><td>Hot core interrupted</td><td>Hot core interrupted</td></tr>
<tr><td>Kernel purges <code>vmalloc</code> ranges</td><td>Hot core interrupted</td><td>Hot core interrupted</td></tr>
</table></div>
<p>If everything must stay in one process, the alternative is a rule: after startup, no thread changes a mapping.</p>

<h3 id="sec-myths">What Doesn't Protect You</h3>
<p>Several common tuning steps are useful but don't do this job.</p>
<ul>
<li><strong><code>isolcpus</code></strong> keeps the scheduler from placing other tasks on the core. A shootdown isn't a task. It targets any core that runs the process.</li>
<li><strong><code>nohz_full</code></strong> stops the periodic timer tick while one task runs. It doesn't defer flushes. Patches that let isolated cores skip or postpone kernel-mapping flushes until they next enter the kernel have been posted for years, and the mainline source checked for this page still interrupts every core.</li>
<li><strong>Interrupt affinity</strong> (<code>irqbalance</code>, <code>smp_affinity</code>) steers device interrupts. IPIs from other cores aren't covered.</li>
<li><strong>Real-time priority</strong> orders tasks against each other. An interrupt comes before all of them.</li>
<li><strong><code>mlockall</code></strong> prevents swapping. It doesn't prevent migration, writeback protection of mapped files, or the process's own <code>munmap</code>.</li>
<li><strong>Not using the page in the hot thread.</strong> Targets are chosen by address space, not by who touched what.</li>
<li><strong>Broadcast invalidation</strong> (AMD <code>INVLPGB</code>, Arm <code>TLBI</code>) removes the interrupt. The lost entries still have to be refilled, and on AMD, Linux broadcasts for a process only once it is active on more than 3 cores.</li>
</ul>

<h3 id="sec-prevent">Preventing Them</h3>
<p>The strategy is to make every mapping change before trading starts, and then to remove the reasons for later ones. Roughly in order of value:</p>
<ol>
<li><strong>Allocate once.</strong> Size pools, rings, and containers for the day at startup. Reuse memory and never return it.</li>
<li><strong>Touch every page at startup,</strong> by writing to it. <code>MAP_POPULATE</code> or <code>mlockall(MCL_CURRENT | MCL_FUTURE)</code> also fault pages in. A first touch needs no shootdown, but it is a page fault in the hot path.</li>
<li><strong>Use reserved huge pages</strong> (<code>MAP_HUGETLB</code>, or a file on <code>hugetlbfs</code>) for hot data. The kernel doesn't swap, split, or collapse them, NUMA balancing skips them, and a refill after any flush takes far fewer misses.</li>
<li><strong>Stop the allocator from giving memory back.</strong> For glibc, call <code>mallopt(M_MMAP_MAX, 0)</code> and <code>mallopt(M_TRIM_THRESHOLD, -1)</code> before the first allocation. These cover the main heap only. Other threads use arenas that shrink on their own, so also set <code>M_ARENA_MAX</code> to 1, and accept that helpers then share one lock, or give them pools. For jemalloc, set <code>dirty_decay_ms</code> and <code>muzzy_decay_ms</code> to -1.</li>
<li><strong>Move helpers into other processes,</strong> as above. If they must be threads, create them all at startup and never let them exit.</li>
<li><strong>Turn off the kernel's page movers:</strong><ul>
<li><code>kernel.numa_balancing=0</code>, with memory bound to the right node explicitly.</li>
<li>Transparent huge pages set to <code>never</code>, or to <code>madvise</code> with nothing in the process asking for them.</li>
<li><code>vm.compact_unevictable_allowed=0</code> together with <code>mlockall</code>, and <code>vm.compaction_proactiveness=0</code>.</li>
<li>Same-page merging (KSM) off.</li>
<li>No swap, and enough free memory that reclaim never runs.</li></ul></li>
<li><strong>Keep memory-mapped files off disk file systems</strong> in the hot process. Put shared rings on <code>/dev/shm</code> or huge pages, and let a separate process write the files.</li>
<li><strong>Freeze the machine.</strong> No module or BPF loading, no tracing, and no deployments during trading hours, since these cause interrupts on every core.</li>
</ol>
<p>Then enforce it. A test that runs the system under replayed market data, and fails if the hot core's shootdown count rises after warm-up, catches the library update that quietly starts calling <code>munmap</code>.</p>

<h3 id="sec-find">Finding the Culprit</h3>
<p>Work from the victim to the sender.</p>
<p><strong>1. Is the hot core being hit?</strong> The <code>TLB</code> row of <code>/proc/interrupts</code> counts the shootdown requests that each core has handled. Compare two readings on the hot core:</p>
<pre><code>$ grep -E 'CPU|TLB|CAL|LOC|RES' /proc/interrupts; sleep 10; grep -E 'TLB|CAL|LOC|RES' /proc/interrupts</code></pre>
<p>If <code>TLB</code> is flat but <code>CAL</code> (function calls) rises, some other cross-core request is responsible, such as <code>membarrier</code> or kernel code patching. <code>LOC</code> is the timer and <code>RES</code> is a scheduler wake-up. The counter has two blind spots. It misses flushes that a hypervisor carries out, and hardware broadcasts, because neither runs the handler on the target.</p>
<p><strong>2. Who sends them?</strong> The <code>tlb:tlb_flush</code> tracepoint fires on the caller with reason 4 (remote send) and on the target with reason 1 (remote shootdown). The target's stack shows only whatever it was running. The sender's stack shows the cause:</p>
<pre><code><span class="cm"># Every sender on the machine, with stacks, for 10 seconds</span>
$ perf record -a -g -e tlb:tlb_flush --filter 'reason == 4' -- sleep 10
$ perf report --sort comm,sym

<span class="cm"># Or count by program and user stack</span>
$ bpftrace -e 'tracepoint:tlb:tlb_flush /args.reason == 4/ { @[comm, pid, ustack] = count(); }'</code></pre>
<p>Attaching a tracepoint may itself patch kernel code and interrupt every core, so do this on a test system or before the open.</p>
<p><strong>3. Which call was it?</strong> For a sender in your own process, trace the system calls that change mappings:</p>
<pre><code>$ perf trace -p $(pidof strategy) -e munmap,mprotect,madvise,mremap,brk</code></pre>
<p>If the sender is a kernel thread, its name points at the cause: <code>kswapd</code> for reclaim, <code>kcompactd</code> for compaction, <code>khugepaged</code> for huge pages, and a <code>kworker</code> often for writeback or a <code>vmalloc</code> purge. The counters in <code>/proc/vmstat</code> confirm it: <code>pgmigrate_success</code>, <code>numa_pte_updates</code>, <code>thp_collapse_alloc</code>, and <code>pswpout</code>.</p>
<p><strong>4. Did it matter?</strong> Log gaps in the hot loop with <code>rdtsc</code>, as in <a href="#/shootdown-triggers/measured">the measurement</a>, and line up their timestamps with the trace. That separates shootdowns from other sources with a similar size, such as system management interrupts, which no kernel counter shows.</p>

<h3 id="sec-spike">Worked Example: A Spike Twice a Second</h3>
<div class="example"><div class="ex-label">Example · Following a Spike to Its Sender</div>
<p>The numbers in this example are made up to show the reasoning. A strategy process has a hot thread on isolated core 6 and a statistics thread on core 1. The hot loop's gap log shows a gap of 5 to 9 µs about every 500 ms. Nothing in the hot thread's code runs at that interval.</p>
<p><strong>The victim.</strong> Two readings of <code>/proc/interrupts</code>, 60 seconds apart, for core 6:</p>
<div class="tbl"><table>
<tr><th>Row</th><th>First reading</th><th>Second reading</th><th>Change in 60 s</th></tr>
<tr><td><code>TLB</code> (shootdowns)</td><td>4,310</td><td>4,430</td><td>120</td></tr>
<tr><td><code>CAL</code> (function calls)</td><td>4,522</td><td>4,642</td><td>120</td></tr>
<tr><td><code>LOC</code> (timer)</td><td>9,871</td><td>9,871</td><td>0</td></tr>
<tr><td><code>RES</code> (reschedule)</td><td>14</td><td>14</td><td>0</td></tr>
</table></div>
<p>120 shootdowns in 60 s is 2 per second, which matches the gaps. On this kernel, a shootdown is delivered as a function call, so <code>CAL</code> rises with <code>TLB</code>. The equal change means that there were no other function calls. The timer and scheduler are ruled out.</p>
<p><strong>The sender.</strong> The tracepoint, filtered to reason 4, shows one thread and one stack:</p>
<pre><code>comm: stats
  munmap
  free
  std::vector&lt;Sample&gt;::~vector()
  build_report()</code></pre>
<p><strong>The cause.</strong> Twice a second, <code>build_report</code> creates a vector of 1.5 million samples of 24 bytes, 36 MB, and destroys it. That is above the 32 MiB cap on glibc's adaptive threshold, so <code>malloc</code> maps it every time and <code>free</code> unmaps it every time. A 20 MB vector would have caused one shootdown on its first <code>free</code>, after which glibc raises its threshold and serves the block from the heap. The problem would have appeared the day the sample count grew.</p>
<p><strong>The fix.</strong> Keep one vector for the life of the process and call <code>clear</code>, which keeps its capacity. Then move the statistics thread into its own process, so the next mistake of this kind can't reach the hot core. The test that proves it is the first one: core 6's <code>TLB</code> count stays flat for an hour of replayed data.</p>
</div>
<p class="refs">References: Linux kernel source, mainline 7.4: <code>arch/x86/mm/tlb.c</code>, <code>kernel/smp.c</code>, <code>mm/vmalloc.c</code>, <code>kernel/sched/fair.c</code> · Linux documentation: <code>admin-guide/kernel-parameters.txt</code> (<code>isolcpus</code>, <code>nohz_full</code>), <code>admin-guide/sysctl/vm.rst</code> · Linux man pages: <code>mallopt(3)</code>, <code>mlock(2)</code>, <code>membarrier(2)</code> · jemalloc manual (<code>opt.dirty_decay_ms</code>) · Schneider, "Defer some IPIs until a user-&gt;kernel transition," Linux kernel mailing list, 2023 to 2026 · Amit, Tai, and Wei, "Don't Shoot Down TLB Shootdowns!", EuroSys 2020</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A logging thread causes TLB shootdowns in a market-making process. What do they do to the mean and to the tail of its tick-to-trade time, and how rare must they be?</p><p>Given:</p><ul><li>The hot thread needs 2.1 µs of uninterrupted work per message</li><li>Shootdowns hit its core 250 times per second, at times that are independent of the messages</li><li>Each takes 3.5 µs from the hot thread, TLB refill included</li><li>A message is delayed if a shootdown begins while it is being processed, or if it arrives during a shootdown</li><li>A shootdown that begins during processing delays the message by the full 3.5 µs. A message that arrives during one waits for what is left of it, on average half</li><li>Messages are far enough apart that they never queue behind each other, and no message meets two shootdowns</li></ul><ol><li>What fraction of messages is delayed?</li><li>By how much does the mean rise?</li><li>Is the p99.9 affected?</li><li>What shootdown rate keeps the delayed fraction below 0.01%?</li></ol>`,
        a: String.raw`<ol class="steps"><li><strong>The window in which a shootdown can hurt.</strong> For a given message, a shootdown matters if it begins at most 3.5 µs before the message arrives, or during its 2.1 µs of processing.<div class="math chain"><span>\(\displaystyle w = \frac{3.5\ \text{µs} + 2.1\ \text{µs}}{1\ \text{message}} \)</span><span>\(\displaystyle = \frac{5.6\ \text{µs}}{1\ \text{message}} \)</span></div></li><li><strong>Fraction delayed.</strong> Shootdowns are independent of the messages, so the expected number in the window is the rate times its length. It is far below 1, so it is also the probability.<div class="math chain"><span>\(\displaystyle f = \frac{250\ \text{shootdowns}}{1\ \text{s}} \times \frac{5.6 \times 10^{-6}\ \text{s}}{1\ \text{message}} \)</span><span>\(\displaystyle = 0.0014 \)</span><span>\(\displaystyle = \mathbf{0.14\%} \)</span></div></li><li><strong>Mean.</strong> Weight each case by its delay: 3.5 µs for the ones that begin during processing, and half of that for messages that arrive during one.<div class="math chain"><span>\(\displaystyle \Delta = \frac{250}{1\ \text{s}} \times \left( 2.1\ \text{µs} \times 3.5\ \text{µs} + 3.5\ \text{µs} \times \frac{3.5\ \text{µs}}{2} \right) \)</span><span>\(\displaystyle = \frac{250}{10^{6}\ \text{µs}} \times 13.475\ \text{µs}^2 \)</span><span>\(\displaystyle \approx \mathbf{3.4}\ \textbf{ns} \)</span></div>That is 0.16% of 2.1 µs, which no dashboard of averages would show.</li><li><strong>The p99.9.</strong> It is the time that the slowest 0.1% of messages exceed. Since 0.14% of messages are delayed, the delayed ones fill that 0.1%, so <strong>yes, the p99.9 is affected</strong>. The p99 isn't, because 0.14% is well below 1%.</li><li><strong>The rate for 0.01%.</strong> Solve the same product for the rate.<div class="math chain"><span>\(\displaystyle r = 0.0001 \times \frac{1\ \text{message}}{5.6 \times 10^{-6}\ \text{s}} \)</span><span>\(\displaystyle \approx \frac{\mathbf{17.9}\ \textbf{shootdowns}}{\mathbf{1}\ \textbf{s}} \)</span></div>Reaching that takes 14 times fewer shootdowns. Removing them altogether is usually easier than rationing them.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A trading process runs a hot strategy thread, a logger thread, and a risk-report thread. A colleague proposes splitting it into three processes that communicate over shared memory, and says: "Then TLB shootdowns can't touch the strategy anymore, and we can drop the rest of the tuning." What is right, what is wrong, and what would you still do?</p><p>Given:</p><ul><li>A two-socket Intel server running Linux 6.12 on bare metal, with the strategy pinned to an isolated core on socket 0</li><li>The logger and risk reporter allocate and free large buffers all day, and the risk reporter forks a child every minute</li><li>The shared segment is a file in <code>/dev/shm</code> on 4 KB pages, mapped by all three processes. The logger grows and shrinks it with demand</li><li>After the split, the strategy process has only the one thread</li><li>NUMA balancing, transparent huge pages, and compaction have their default settings, which for this machine means that NUMA balancing is on</li></ul>`,
        a: String.raw`<p><strong>What is right.</strong> Shootdowns caused by a process changing its own address space reach only the cores running that process. After the split, the helpers' <code>munmap</code> and <code>madvise</code> calls no longer interrupt the strategy. The <code>fork</code> improves even more: today it write-protects the strategy's own private memory, flushes its whole TLB, and leaves a copy-on-write fault on each page it writes next. As a separate process, the risk reporter pays all of that alone. Communication costs the same, because coherence works on physical lines, and a ring in shared memory is as fast between processes as between threads.</p><p><strong>What is wrong.</strong> Shootdowns also come from operations on frames and on kernel mappings, and the split doesn't affect those:</p><ul><li><strong>The logger shrinks the segment.</strong> Truncating a shared file removes its pages from every process that maps them, so this interrupts the strategy just as before. If the strategy touches a removed page, it also gets a <code>SIGBUS</code>. The proposal keeps this problem.</li><li><strong>NUMA balancing</strong> also acts on the shared segment. The helpers' accesses can get a shared page moved, for example to socket 1 if they run there. The strategy's mapping of it is then flushed, and a strategy access during the move waits in the kernel. In its own scans, a single-threaded strategy takes a local flush and hint faults rather than interrupts.</li><li><strong>Compaction and huge page collapse</strong> move the strategy's pages in the same way.</li><li><strong>Kernel mapping purges</strong> interrupt every core of the machine, including isolated ones.</li></ul><p><strong>What I would still do:</strong></p><ol><li><strong>Fix the segment's size</strong> at startup, back it with reserved huge pages, and let every process touch all of it before trading. Nobody resizes it afterward.</li><li><strong>Turn off NUMA balancing</strong> and bind the strategy's memory to socket 0.</li><li><strong>Set transparent huge pages</strong> to <code>never</code>, set <code>vm.compact_unevictable_allowed</code> to 0, and call <code>mlockall</code> in the strategy.</li><li><strong>Preallocate inside the strategy too.</strong> It is now single-threaded, so its own <code>munmap</code> interrupts nobody, but it still costs a system call and a local flush.</li><li><strong>Verify it.</strong> Under replayed load, the <code>TLB</code> count of the strategy's core in <code>/proc/interrupts</code> should stay flat after warm-up. If it moves, record <code>tlb:tlb_flush</code> with reason 4 to find the sender.</li></ol><p><strong>In short,</strong> the split is worth doing, because it removes the most frequent sources and contains future mistakes. It replaces rules about what helper threads may do. It doesn't replace control over what the kernel does to the pages.</p>`
      }
    ]
  }
}
], "shootdown-triggers");
