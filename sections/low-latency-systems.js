/* Section: Low-Latency Systems
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "lowlat"). */

section({
  id: "lowlat",
  name: "Low-Latency Systems",
  cap: "Running a trading system's hot path on a quiet machine: stolen and slowed time, jitter loops, core layout, housekeeping cores, osnoise, system management interrupts",
  sections: [
    { id: "median-tail", label: "The Median and the Tail" },
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: String.raw`
<p>A trading system is judged on <strong>tick-to-trade</strong>, the time from a market data packet arriving to an order leaving. The other Operating System sections explain the mechanisms that get in its way: context switches, interrupts, page faults, and the kernel's I/O path. This section is about applying them. It asks what to do to a real machine so that its hot threads run fast, and how to prove that they do.</p>
<h3 id="sec-median-tail">The Median and the Tail</h3>
<p>Two different kinds of work go into a low-latency system, and it helps to know which one you are doing. The <strong>median</strong> is set by what every message has to go through: the network path, the cache misses, the instructions. Making it faster means removing steps. The <strong>tail</strong> is set by what only a few messages run into: a preemption, an interrupt, a cold cache. Making it better means removing events, and the code of the hot path may not change at all.</p>
<p>The two need different tools. A profiler samples where time usually goes, so it shows the median path and almost never catches an event that hits one message in 100,000. Finding those takes a recording of every slow case, which is where these pages start.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/core-jitter">Core Isolation and Jitter</a>: what takes time away from a thread that never blocks, how to measure it, how to lay out and set up the cores, and how to trace a spike to its source.</li>
</ul>
<p>Related pages elsewhere cover single mechanisms in depth: <a href="#/context-switch">Context Switching</a>, <a href="#/shootdown-latency">Shootdowns in Low-Latency Systems</a>, <a href="#/io-path/bypass">Kernel Bypass: DPDK and SPDK</a>, and the percentile math in <a href="#/math-mm1/tails">Percentiles and Why Tails Outrun Means</a>.</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A team can ship one of two changes to its order path this month. How much does each one change the median and the mean latency?</p><p>Given:</p><ul><li>Change A, kernel bypass:<ul><li>Receiving a packet drops from 4.2 µs to 0.9 µs</li><li>Sending an order drops from 3.1 µs to 0.8 µs</li><li>Every message goes through both</li></ul></li><li>Change B, core isolation:<ul><li>It removes preemptions of the hot thread</li><li>Today 0.2% of messages are delayed by one, by 1,500 µs on average</li></ul></li><li>Messages don't queue behind each other</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Change A, per message.</strong> Every message saves the same amount, so the median and the mean both drop by it.<div class="math chain"><span>\(\displaystyle \Delta_A = (4.2\ \text{µs} - 0.9\ \text{µs}) + (3.1\ \text{µs} - 0.8\ \text{µs})\)</span> <span>\(\displaystyle = \mathbf{5.6}\ \textbf{µs}\)</span></div></li><li><strong>Change B, the median.</strong> 99.8% of messages never meet a preemption. The median message is one of them, so its latency doesn't change.</li><li><strong>Change B, the mean.</strong> The average saving is the share of messages hit times the delay of each.<div class="math chain"><span>\(\displaystyle \Delta_B = 0.002 \times 1500\ \text{µs}\)</span> <span>\(\displaystyle = \mathbf{3.0}\ \textbf{µs}\)</span></div></li><li><strong>Compare.</strong> The means differ by less than a factor of two, but the changes do different jobs. A makes every order faster. B leaves a typical order alone and removes delays of 1,500 µs, which sit above the 99.8th percentile. A report that showed only the mean would hide that.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>If isolated cores make a hot thread's latency more predictable, why not isolate every core of a trading server except one?</p><p>Given:</p><ul><li>One socket with 32 cores and SMT off</li><li>Three hot threads that busy-poll</li><li>About 40 other threads for logging, monitoring, risk reports, and configuration</li></ul>`,
        a: String.raw`<ul><li><strong>The work doesn't disappear, it moves.</strong> Device interrupts, unbound kernel work, RCU callbacks, and the leftover once-per-second tick of the isolated cores all go to the cores that are left. With one such core, all of that and 40 threads share it. If it falls behind, its queues back up, and the hot threads can feel it: a log ring fills, or a freed buffer is not returned in time.</li><li><strong>Isolated cores are poor general-purpose cores.</strong> With <code>isolcpus</code> or an isolated cpuset partition, the scheduler doesn't balance load across them. Ordinary threads placed there stay where they were put, even when one core has five runnable threads and the next has none. With <code>nohz_full</code>, every system call and interrupt on those cores also costs more.</li><li><strong>There is nothing to gain.</strong> Only three threads busy-poll, so only three cores need the treatment, plus perhaps one or two spares for growth or for failover.</li><li><strong>A better split:</strong> isolate the cores for the hot threads and the spares, and leave the rest to the scheduler as housekeeping cores.</li></ul>`
      }
    ]
  }
}, [
{
  id: "core-jitter",
  region: "lowlat",
  title: "Core Isolation and Jitter",
  sections: [
    { id: "kinds", label: "Stolen Time and Slowed Time" },
    { id: "rate-length", label: "Rate and Length" },
    { id: "loop", label: "Measuring Stolen Time" },
    { id: "blind", label: "What the Loop Can't See" },
    { id: "layout", label: "Laying Out the Cores" },
    { id: "order", label: "Setting It Up, in Order" },
    { id: "source", label: "Naming the Source" },
    { id: "hunt", label: "Worked Example: Two Spikes, Two Sources" }
  ],
  body: String.raw`
<p>Take a hot thread that does everything right. It owns a core, polls a queue in user space, and never makes a system call. Run the same message through it a million times and the times still differ. That variation is <strong>jitter</strong>, and it comes from the machine rather than from the code. This page is about measuring it and tracing it to a cause. The kernel settings that keep other work off a core are explained in <a href="#/context-switch/dont-preempt">Don't Get Preempted</a>, so here they appear only as steps in a setup.</p>

<h3 id="sec-kinds">Stolen Time and Slowed Time</h3>
<p>Jitter comes in two kinds, and they need different tools.</p>
<p><strong>Stolen time</strong> is when the thread isn't running at all. Something else has the core: another thread, an interrupt handler, or the firmware. The thread's instructions stop, then continue later as if nothing happened. Each theft is a gap with a start and an end, so it can be recorded and counted.</p>
<p><strong>Slowed time</strong> is when the thread runs, but each instruction takes longer. The core's frequency dropped, a neighbor evicted its cache lines, or its hyperthread sibling is using the execution ports. No single moment shows it. The same work simply takes 3 µs instead of 2 µs.</p>
<p>Isolation settings act on stolen time. They decide who may run on a core. They do nothing about slowed time, because that comes from hardware shared with other cores, or with the other half of the same core. A machine can have a perfectly isolated core and still have a bad tail.</p>
<p>The sources of stolen time form a ladder, where each level can interrupt everything above it in this table:</p>
<div class="tbl"><table>
<tr><th>What takes the core</th><th>Typical length</th><th>Who can stop it</th></tr>
<tr><td>Another thread</td><td>Several µs to several ms</td><td>The scheduler's settings</td></tr>
<tr><td>A softirq, such as network receive work</td><td>Several µs to hundreds of µs</td><td>Move the interrupt that raises it</td></tr>
<tr><td>A device, timer, or inter-processor interrupt</td><td>About 1 to 10 µs</td><td>Interrupt affinity, <code>nohz_full</code>, and no shootdowns</td></tr>
<tr><td>A non-maskable interrupt (NMI), such as a profiler's sample</td><td>A few µs</td><td>Don't profile, and turn off the NMI watchdog</td></tr>
<tr><td>A system management interrupt (SMI)</td><td>Tens to hundreds of µs, on every core</td><td>The firmware only</td></tr>
</table></div>
<p>The last row is the odd one. An SMI puts the processor in <a href="#/privilege-levels">System Management Mode</a>, where firmware runs without the kernel knowing. No kernel setting blocks it and no kernel counter for interrupts records it. In a virtual machine there is one more level like it: the hypervisor can take the core from the whole guest.</p>

<h3 id="sec-rate-length">Rate and Length</h3>
<p>Two numbers describe a source of stolen time: how often it happens and how long each one lasts. It is tempting to multiply them and compare the results. That gives the share of the core's time that is lost, and for latency it is close to useless. A timer tick of 2 µs at 250 per second and one 500 µs SMI per second both take 0.05% of the core. The tick delays many messages by an amount few would notice. The SMI delays few messages by an amount that loses the trade.</p>
<p>What matters is how many messages are hit and how badly. Suppose gaps of length L arrive at rate &lambda;, and a message needs W of uninterrupted work. The message is delayed if a gap is already in progress when it arrives, or if one starts while it is being processed. So a gap hurts every message that arrives in a window of length L + W, which starts W before the gap does and ends when the gap does. When gaps are rare, the share of messages hit is:</p>
<div class="math chain"><span>\(\displaystyle P(\text{hit}) \approx \lambda\,(L + W)\)</span></div>
<p>This tells you where in the distribution to look. If P(hit) is 0.1%, the source sits just above the 99.9th percentile, and a report that stops at the 99th will never show it. The length then tells you how bad those messages are. A message that arrives at a random moment inside a gap waits for the rest of it, L/2 on average, and one caught during processing waits for all of L.</p>
<p>It also tells you which source to fix first. Start from the percentile you are held to, and look for sources whose P(hit) is large enough to reach it. Among those, take the longest.</p>
<p>The estimate leaves out queueing. When messages come in bursts, a gap also delays every message that piles up behind the first one, so a 200 µs gap during a burst at 1 message/µs holds up 200 messages. Bursts are when prices move, so the messages that matter most are hit more often than the formula says (see <a href="#/math-util/variability">Why Queues Form Below 100%</a>).</p>

<h3 id="sec-loop">Measuring Stolen Time</h3>
<p>The simplest measuring tool is a thread that does nothing but read the clock. On x86, <code>rdtsc</code> reads the timestamp counter in a few nanoseconds without entering the kernel. The counter runs at a constant rate on any recent processor, whatever the core's frequency is. Two readings in a row should be a few nanoseconds apart. If they are 20 µs apart, the thread was not running for those 20 µs.</p>
<pre><code>while ((now = __rdtsc()) &lt; end) {
    uint64_t d = now - prev;
    if (d &gt; limit) {                  <span class="cm">/* 1 µs, in TSC ticks */</span>
        lost += d;
        if (d &gt; max) max = d;
        if (n &lt; MAX_GAPS) { gaps[n].at = prev - start; gaps[n].len = d; n++; }
    }
    prev = now;
}</code></pre>
<p>The loop must not create jitter of its own. The array is written once before the loop starts, so that recording a gap doesn't cause a page fault, and nothing is printed until the end. The time of each gap is kept along with its length, because the spacing between gaps is often the best clue. Gaps exactly 4 ms apart point to a 250 Hz timer tick, and gaps exactly 1 s apart point to someone's once-per-second job.</p>
<p>Here is the loop on a machine that nobody tuned: a 10 s run on core 5 of a Linux 6.18 virtual machine (WSL 2, <code>CONFIG_HZ=250</code>) on an Intel Core i7-8565U laptop. In the second run, another process spins on the same core.</p>
<div class="tbl"><table>
<tr><th>Gap length</th><th>Gaps in 10 s, core otherwise idle</th><th>Gaps in 10 s, one competing thread</th></tr>
<tr><td>1 to 10 µs</td><td>10,302</td><td>4,531</td></tr>
<tr><td>10 to 100 µs</td><td>25,556</td><td>9,841</td></tr>
<tr><td>100 µs to 1 ms</td><td>164</td><td>151</td></tr>
<tr><td>1 ms and longer</td><td>5</td><td>1,227</td></tr>
<tr><td><strong>Longest gap</strong></td><td>7.1 ms</td><td>8.7 ms</td></tr>
<tr><td><strong>Share of time lost</strong></td><td>5.7%</td><td>53.3%</td></tr>
</table></div>
<p>The second column is what sharing a core looks like. The two threads take turns, so about half the time is gone, in slices of around 4 ms, one timer period. A message that arrives just after the hot thread lost the core waits for that whole slice.</p>
<p>The first column shows why a virtual machine on a laptop is no place to run a trading system, or to judge one. No other thread was put on that core, and it was still interrupted about 3,600 times per second. Much of that may come from the host underneath, which the guest can't see. On a tuned bare-metal server, the goal is an empty table: no gap above 1 µs for hours.</p>
<p>That makes the length of the run important. A source that fires every ten minutes doesn't show up in a ten-second test. If events come at random with rate &lambda;, the chance of seeing none in a run of length T is e<sup>&minus;&lambda;T</sup>. A run three times as long as the average spacing still misses the source 5% of the time. Run for hours, on the real machine, across the times when backups and cron jobs run.</p>

<h3 id="sec-blind">What the Loop Can't See</h3>
<p>The loop runs a few instructions out of the L1 instruction cache and touches almost no data. That makes it good at finding stolen time and blind to nearly all slowed time. If a neighbor flushes the L3, the loop doesn't notice, since it never uses the L3. If the core drops from 4 GHz to 3 GHz, each pass takes a few nanoseconds longer, far below the 1 µs limit.</p>
<p>So an empty table means that nobody takes the core. It doesn't mean the application will run at a steady speed. For that, time a fixed piece of real work, such as decoding the same recorded packet, and look at how its time spreads. There are four usual causes:</p>
<ul>
<li><strong>The hyperthread sibling.</strong> With SMT on, two hardware threads share one core's L1, L2, and execution ports. A busy sibling slows the hot thread for as long as it runs, and Linux still reports the hot thread as running all the time. Find the sibling in <code>/sys/devices/system/cpu/cpu&lt;n&gt;/topology/thread_siblings_list</code>. Keep it empty, or boot with <code>nosmt</code> (see <a href="#/smt/sharing">Shared, Partitioned, and Replicated</a>).</li>
<li><strong>Frequency changes.</strong> Turbo frequency depends on temperature, power, and how many cores are busy, so other cores' work changes your speed. Heavy AVX-512 use lowers it on some Intel server parts. Some changes also stop the core for a moment, and those the loop does see, as gaps that no kernel counter explains. A fixed frequency gives up some peak speed to get the same speed every time.</li>
<li><strong>Idle states.</strong> A core with nothing to run enters a sleep state, and waking up takes time. For Sapphire Rapids, Linux's idle driver lists worst-case exit latencies of 1 µs for C1, 2 µs for C1E, and 290 µs for C6. A polling thread never lets its core sleep. The surprise comes from a helper thread that does sleep, such as a gateway that waits for a wakeup. <a href="#/context-switch/soften">Make the Remaining Switches Cheaper</a> covers how to limit these states.</li>
<li><strong>Shared L3 and memory.</strong> A batch job that streams through gigabytes on another core evicts the hot thread's lines from a shared L3 and fills the memory controllers' queues. The hot thread's L3 hits turn into DRAM accesses, and those get slower too (see <a href="#/math-util/loaded">Loaded-Latency Curves</a>). Intel and AMD server parts can reserve L3 ways for a group of cores, which Linux exposes through <code>resctrl</code>. The simpler fix is to put the batch job on another L3, another socket, or another machine.</li>
</ul>

<h3 id="sec-layout">Laying Out the Cores</h3>
<p>Before changing any setting, decide which core does what. Isolation moves the kernel's background work, called <strong>housekeeping</strong>, off the hot cores, but that work still has to run somewhere. So every layout has at least two groups: <strong>housekeeping cores</strong> for the kernel, the interrupts, and all ordinary threads, and <strong>isolated cores</strong> with one hot thread each.</p>
<div class="example"><div class="ex-label">Example · A 16-Core Server With Two L3 Caches</div>
<p>The machine has one socket and SMT off. Cores 0 to 7 share one L3 and cores 8 to 15 share another, as on an AMD EPYC part with two core complexes. Three hot threads pass each message along: market data, strategy, and order gateway.</p>
<div class="tbl"><svg viewBox="0 0 330 236" width="330" height="236" role="img" aria-label="Sixteen cores in two groups of eight. Cores 0 to 7 share L3 0 and do housekeeping. Cores 8, 9 and 10 share L3 1 and run the hot threads. Cores 11 to 15 are isolated spares.">
<g font-size="13" text-anchor="middle" fill="var(--ink)">
<text x="8" y="16" text-anchor="start" font-size="12" fill="var(--muted)">L3 0</text>
<g fill="var(--grid-a)" stroke="var(--grid-a-line)"><rect x="8" y="24" width="34" height="34"/><rect x="48" y="24" width="34" height="34"/><rect x="88" y="24" width="34" height="34"/><rect x="128" y="24" width="34" height="34"/><rect x="168" y="24" width="34" height="34"/><rect x="208" y="24" width="34" height="34"/><rect x="248" y="24" width="34" height="34"/><rect x="288" y="24" width="34" height="34"/></g>
<text x="25" y="46">0</text><text x="65" y="46">1</text><text x="105" y="46">2</text><text x="145" y="46">3</text><text x="185" y="46">4</text><text x="225" y="46">5</text><text x="265" y="46">6</text><text x="305" y="46">7</text>
<text x="8" y="84" text-anchor="start" font-size="12" fill="var(--muted)">L3 1</text>
<g fill="var(--grid-b)" stroke="var(--grid-b-line)"><rect x="8" y="92" width="34" height="34"/><rect x="48" y="92" width="34" height="34"/><rect x="88" y="92" width="34" height="34"/></g>
<g fill="var(--surface)" stroke="var(--muted)" stroke-dasharray="3 3"><rect x="128" y="92" width="34" height="34"/><rect x="168" y="92" width="34" height="34"/><rect x="208" y="92" width="34" height="34"/><rect x="248" y="92" width="34" height="34"/><rect x="288" y="92" width="34" height="34"/></g>
<text x="25" y="114">8</text><text x="65" y="114">9</text><text x="105" y="114">10</text><text x="145" y="114">11</text><text x="185" y="114">12</text><text x="225" y="114">13</text><text x="265" y="114">14</text><text x="305" y="114">15</text>
</g>
<g font-size="12" fill="var(--ink)">
<rect x="8" y="150" width="14" height="14" fill="var(--grid-a)" stroke="var(--grid-a-line)"/><text x="30" y="161">Housekeeping: kernel, interrupts, other threads</text>
<rect x="8" y="176" width="14" height="14" fill="var(--grid-b)" stroke="var(--grid-b-line)"/><text x="30" y="187">Isolated: one hot thread each</text>
<rect x="8" y="202" width="14" height="14" fill="var(--surface)" stroke="var(--muted)" stroke-dasharray="3 3"/><text x="30" y="213">Isolated and empty: spares</text>
</g>
</svg></div>
<p>The hot threads share an L3, so a message passes between them without leaving it, and nothing else runs under that L3 to evict their data. The cost is five idle cores.</p>
</div>
<p>The reasons behind that picture carry over to other machines:</p>
<ul>
<li><strong>Core 0 is always housekeeping.</strong> The kernel starts on it and won't give it up: <code>nohz_full</code> forces the boot core out of its range, and core 0 can't be removed from the scheduler's domains with <code>isolcpus</code>.</li>
<li><strong>Threads that talk to each other share an L3.</strong> Passing a cache line between two cores costs far less within one L3 than across two, because the line doesn't have to cross the chip's fabric.</li>
<li><strong>Noisy threads get a different L3.</strong> This is the only item here that helps with slowed time, and on a chip with a single L3 it isn't available. There, reserve cache ways or move the noisy work off the machine.</li>
<li><strong>Everything hot is on the network card's socket.</strong> On a two-socket server, a packet that lands on the far socket crosses the link between them before anyone reads it. <code>/sys/class/net/&lt;name&gt;/device/numa_node</code> says which one the card is attached to.</li>
<li><strong>Housekeeping needs room.</strong> It gets the interrupts and callbacks of all the isolated cores as well as its own. If those cores are overloaded, the logger falls behind, its queue fills, and the hot thread has to wait or drop data.</li>
</ul>

<h3 id="sec-order">Setting It Up, in Order</h3>
<p>Work from the bottom up. A firmware problem looks like a mystery from inside the kernel, and a kernel problem looks like a mystery from inside the application, so each level should be quiet before you judge the one above it. Measure after every step with the jitter loop.</p>
<ol>
<li><strong>Firmware.</strong> Use the server vendor's low-latency settings. Turn off SMT if you can spare the threads, and turn off features that raise SMIs, such as firmware power management. Choose a fixed frequency if you want one.</li>
<li><strong>Boot parameters.</strong> Isolate the hot cores, stop their timer tick, and keep device interrupts away. For the example above:
<pre><code>isolcpus=managed_irq,domain,8-15 nohz_full=8-15 irqaffinity=0-7</code></pre>
An isolated cpuset partition can replace the <code>domain</code> part, and it can be changed without a reboot. <code>nohz_full</code> needs a kernel built with <code>CONFIG_NO_HZ_FULL</code>, so check <code>/sys/devices/system/cpu/nohz_full</code> after booting.</li>
<li><strong>Services.</strong> Stop <code>irqbalance</code> or tell it to leave the hot cores alone, since it can move interrupts back. Check that monitoring agents don't run a profiler across all cores, because every sample is an NMI. On a <code>nohz_full</code> core, the kernel already keeps its own lockup watchdog away by default.</li>
<li><strong>Application start.</strong> Allocate and touch all memory, call <code>mlockall</code>, create all threads, and only then pin each one to its core. The order matters: <strong>a new thread inherits the affinity of the thread that creates it.</strong> If <code>main</code> pins itself to core 8 first, then every thread it creates later also lands on core 8, and since the core is isolated, the scheduler won't move them away.</li>
<li><strong>Application running.</strong> The hot threads make no system calls, and no thread in the process unmaps memory (see <a href="#/shootdown-latency/prevent">Preventing Them</a>).</li>
</ol>

<h3 id="sec-source">Naming the Source</h3>
<p>The jitter loop says that 20 µs went missing, but not who took them. Linux has a tracer called <code>osnoise</code> that runs the same kind of loop inside the kernel, where it can also count what interrupted it. The <code>rtla</code> tool prints a summary for each core:</p>
<pre><code>rtla osnoise top -c 8-10 -d 10m</code></pre>
<p>Besides the total and the longest single noise, it has one counter each for NMIs, interrupts, softirqs, and threads. The most useful column is <code>HW</code>. It goes up when time went missing and none of the other counters moved. The kernel saw no interruption, so the cause is below the kernel: an SMI, a hardware stall, or, in a virtual machine, the hypervisor.</p>
<div class="tbl"><table>
<tr><th>What you see</th><th>Likely source</th><th>How to confirm it</th></tr>
<tr><td><code>Thread</code> count goes up</td><td>Another thread on the core</td><td><code>perf sched timehist -C 8</code> names it</td></tr>
<tr><td><code>IRQ</code> count goes up <code>CONFIG_HZ</code> times per second</td><td>The timer tick is still on</td><td>The <code>LOC</code> row of <code>/proc/interrupts</code>. The <code>timer:tick_stop</code> tracepoint says what keeps it on</td></tr>
<tr><td><code>IRQ</code> count goes up at another rate</td><td>A device or another core</td><td>The other rows of <code>/proc/interrupts</code>, read twice</td></tr>
<tr><td><code>HW</code> count goes up on all cores at once</td><td>SMI</td><td><code>MSR_SMI_COUNT</code> on Intel goes up too</td></tr>
<tr><td>Everything is flat, but the application is slow</td><td>Slowed time, or the application itself</td><td>Time a fixed piece of work, with the neighbors on and off</td></tr>
</table></div>
<p>There is one trap. <code>osnoise</code> runs its own thread on the core, so you use it while the application is stopped. It then measures the machine, not the machine with your application on it, and it can't see trouble that your own process causes, such as a TLB shootdown or a helper thread on the wrong core. For that, build the jitter loop into the hot thread as a test mode, and run it with every other thread of the process doing its normal work.</p>

<h3 id="sec-hunt">Worked Example: Two Spikes, Two Sources</h3>
<div class="example"><div class="ex-label">Example · Tracing Two Spikes</div>
<p>The numbers in this example are invented, but typical. A gateway's hot thread runs on core 9, which is isolated and has <code>nohz_full</code>. Its median is 1.9 µs. Most seconds contain one message that takes over 100 µs, and a few times an hour one takes about 250 µs.</p>
<p><strong>Step 1: the machine alone.</strong> With the application stopped, <code>osnoise</code> runs on cores 8 to 10 for an hour. The thread, interrupt, softirq, and NMI counters stay at zero. Each core shows the same 4 <code>HW</code> noises, about 240 µs each, at the same moments. That accounts for the rare spike, but there is no trace of the once-per-second one.</p>
<p><strong>Step 2: the rare spike.</strong> All cores stopped together and the kernel saw nothing, which suggests an SMI. <code>MSR_SMI_COUNT</code>, read before and after the hour, went up by 4. That settles it. The fix is in the firmware settings, and no kernel parameter would have helped.</p>
<p><strong>Step 3: the machine with the application.</strong> The once-per-second spike only appears when the application runs, so the application causes it. The jitter loop, built into the hot thread, finds gaps of about 120 µs, spaced 1.000 s apart. Regular spacing points to a timer in someone's code.</p>
<p><strong>Step 4: who runs on core 9?</strong> The hot thread's <code>nonvoluntary_ctxt_switches</code> goes up once per second, so it is losing the core to another thread. <code>perf sched timehist -C 9</code> shows a thread named <code>stats</code> from the same process.</p>
<p><strong>Step 5: why is it there?</strong> The hot thread pins itself to core 9 and then starts the statistics thread, which inherits that affinity. It wakes once per second, adds up its counters for 120 µs, and sleeps. Isolation didn't prevent it, because isolation only stops the scheduler from <em>choosing</em> core 9, and here the affinity mask left no other choice.</p>
<p><strong>The fix</strong> is to start the statistics thread before pinning, or to set its affinity to the housekeeping cores. To prove it, repeat step 3 for an hour, and expect only the SMI gaps, until the new firmware settings remove those too.</p>
</div>
<p>The order of the steps is what made this quick. Measuring the machine alone and then with the application split the problem in two, and each half had only one kind of cause left.</p>
<p class="refs">References: Linux kernel documentation (mainline, December 2026), "CPU Isolation," "The kernel's command-line parameters," "OSNOISE Tracer," "Hardware Latency Detector," "Softlockup detector and hardlockup detector," and "rtla-osnoise-top" · Linux source, <code>drivers/idle/intel_idle.c</code> (Sapphire Rapids exit latencies) and <code>kernel/trace/trace_osnoise.c</code> (how the <code>HW</code> counter works) · Linux man pages, <code>pthread_setaffinity_np(3)</code> and <code>sched_setaffinity(2)</code> (inherited affinity) · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 3 (simultaneous multithreading) · Travis Downs, "Gathering Intel on Intel AVX-512 Transitions," 2020 (halts during frequency changes) · Jitter table: GCC 15, <code>-O2</code>, one 10 s run per column</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A hot thread's core has two sources of stolen time left. What share of messages does each one hit, at which percentile does each one start to show, and how many messages per day does the rarer one delay?</p><p>Given:</p><ul><li>Each message needs 1.4 µs of uninterrupted work</li><li>Source A, a timer tick:<ul><li>1,000 per second</li><li>2.2 µs each</li></ul></li><li>Source B, an SMI:<ul><li>1 every 30 s</li><li>210 µs each</li></ul></li><li>40 million messages per day, arriving at times independent of both sources</li><li>Messages don't queue behind each other</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Find the window for each gap.</strong> A gap delays every message that arrives while it is in progress, and every message that was still being processed when it began. The window is the gap's length plus the message's work, and the share of messages hit is the rate of gaps times that window.</li><li><strong>Source A.</strong><div class="math chain"><span>\(\displaystyle P_A = \frac{1000\ \text{ticks}}{1\ \text{s}} \times (2.2\ \text{µs} + 1.4\ \text{µs}) \times \frac{1\ \text{s}}{10^{6}\ \text{µs}}\)</span> <span>\(\displaystyle = 0.0036\)</span> <span>\(\displaystyle = \mathbf{0.36\%}\)</span></div></li><li><strong>Source B.</strong><div class="math chain"><span>\(\displaystyle P_B = \frac{1\ \text{SMI}}{30\ \text{s}} \times (210\ \text{µs} + 1.4\ \text{µs}) \times \frac{1\ \text{s}}{10^{6}\ \text{µs}}\)</span> <span>\(\displaystyle \approx \mathbf{0.0007\%}\)</span></div></li><li><strong>Percentiles.</strong> Source A hits 0.36% of messages, so it shows from about the <strong>99.64th percentile</strong> up. The 99th percentile looks clean and the 99.9th doesn't. Source B shows only from about the <strong>99.9993rd percentile</strong> up, so in practice it is seen in the maximum.</li><li><strong>Messages per day for source B.</strong><div class="math chain"><span>\(\displaystyle N_B = \frac{40 \times 10^{6}\ \text{messages}}{1\ \text{day}} \times \frac{1\ \text{SMI}}{30\ \text{s}} \times (210\ \text{µs} + 1.4\ \text{µs}) \times \frac{1\ \text{s}}{10^{6}\ \text{µs}}\)</span> <span>\(\displaystyle \approx \frac{\mathbf{282}\ \textbf{messages}}{1\ \textbf{day}}\)</span></div></li><li><strong>What to fix first.</strong> It depends on the target. For the 99.9th percentile, only source A matters, and it adds at most 2.2 µs. For the worst case, source B matters, at up to 210 µs for 282 messages per day.</li></ol>`
      },
      {
        q: String.raw`<p>You need to show that a server has no rare source of long gaps. How long must the jitter loop run, and what can you claim if it finds nothing?</p><p>Given:</p><ul><li>The source you worry about fires at random, independently each time, once every 10 minutes on average</li><li>Part 1: you want a 99% chance of seeing it at least once</li><li>Part 2: a different server was tested for 30 minutes and showed no gaps. You want an upper bound on its event rate with 95% confidence</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Chance of seeing nothing.</strong> Events that are random and independent form a Poisson process. With rate λ, a run of length T sees none with this probability:<div class="math chain"><span>\(\displaystyle P(0) = e^{-\lambda T}\)</span></div></li><li><strong>Part 1: solve for T.</strong> A 99% chance of at least one event leaves a 1% chance of none.<div class="math chain"><span>\(\displaystyle T = \frac{-\ln(0.01)}{\lambda}\)</span> <span>\(\displaystyle = -\ln(0.01) \times \frac{10\ \text{minutes}}{1\ \text{event}} \times 1\ \text{event}\)</span> <span>\(\displaystyle \approx \mathbf{46}\ \textbf{minutes}\)</span></div></li><li><strong>Part 2: solve for the rate.</strong> The largest rate still believable at 95% confidence is the one that would produce an empty run 5% of the time.<div class="math chain"><span>\(\displaystyle \lambda_{\max} = \frac{-\ln(0.05)\ \text{events}}{30\ \text{minutes}} \times \frac{60\ \text{minutes}}{1\ \text{hour}}\)</span> <span>\(\displaystyle \approx \frac{\mathbf{6.0}\ \textbf{events}}{1\ \textbf{hour}}\)</span></div></li><li><strong>What it means.</strong> An empty 30-minute run doesn't prove that the machine is quiet. It is consistent with a gap about every 10 minutes. The bound shrinks in proportion to the run's length, so a claim about one event per day takes a run of about three days.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>The jitter loop runs on a hot core for an hour and finds no gap above 1 µs, but the application's latency on that core still gets worse at the market open. What is left as an explanation, and how would you tell the causes apart?</p><p>Given:</p><ul><li>The 99th percentile goes from 2.2 µs to 4.1 µs in the first minutes after the open</li><li>The loop ran overnight, with the application stopped</li><li>The machine has one socket and one L3 shared by all cores, with SMT on</li><li>A risk process on other cores recomputes its positions at the open</li></ul>`,
        a: String.raw`<p>The loop's result rules out less than it seems to. It covers stolen time only, and only for a quiet machine without the application. Four explanations are left:</p><ul><li><strong>Queueing in the application itself.</strong> Message rates jump at the open. If messages arrive faster than one per service time for even a moment, they wait behind each other, and latency rises with no fault in the machine. <strong>Test:</strong> record both the time waiting and the time in processing. If only the wait grew, this is the cause. Replaying the open's traffic on an idle machine should reproduce it.</li><li><strong>L3 and memory contention from the risk process.</strong> It shares the only L3 and the memory controllers. <strong>Test:</strong> processing time grows, and the hot thread's L3 misses per message go up. Replay the same traffic with and without the risk process. The fix is to reserve L3 ways for the hot cores or to move the risk process to another machine.</li><li><strong>The hyperthread sibling.</strong> SMT is on, so a risk thread may be running on the hot core's sibling. <strong>Test:</strong> look up the sibling and see what runs there with <code>perf sched timehist -C</code>. Processing time grows without extra L3 misses. The fix is to isolate the sibling too, or turn SMT off.</li><li><strong>Lower frequency.</strong> When the risk process wakes many cores, the turbo limit drops for all of them. <strong>Test:</strong> compare unhalted core cycles with reference cycles for the hot thread. If their ratio falls at the open, the clock slowed.</li></ul><p>There is also stolen time that the overnight run couldn't show, such as TLB shootdowns from the application's own threads. So first repeat the loop inside the running application during the open. If it stays empty, split latency into waiting and processing, since that one measurement separates the first cause from the other three.</p>`
      },
      {
        q: String.raw`<p>The <code>osnoise</code> tracer reports hundreds of <code>HW</code> noises per minute on an isolated core, and zero interrupts, softirqs, NMIs, and threads. A colleague says that the firmware must be raising SMIs. Do you agree?</p><p>Given:</p><ul><li>The machine is a cloud instance with 8 virtual CPUs</li><li>The noises are 5 to 60 µs long and come at irregular times</li><li>They hit different virtual CPUs at different times</li></ul>`,
        a: String.raw`<p>Probably not. <code>HW</code> means only that time went missing while the kernel's own counters stood still. It is what remains after the known causes are excluded, so it says that the cause is below this kernel, not that it is the firmware.</p><ul><li><strong>In a virtual machine, the hypervisor is below the kernel.</strong> It can run something else on the physical core, or handle an exit for this guest, and the guest sees only a jump in the clock. That fits lengths that vary and times that are irregular.</li><li><strong>The pattern doesn't fit SMIs.</strong> An SMI normally stops every core together. Here, the virtual CPUs are hit at different times. Hundreds per minute would also be far more than a healthy server raises.</li><li><strong>How to check:</strong> look at the steal time in <code>/proc/stat</code>, if the hypervisor reports it, and run the same test on a bare-metal instance of the same type. If the noise disappears, it was the hypervisor. The SMI counter is of little use here, since a guest usually can't read the physical one.</li></ul><p>No setting inside the guest fixes this. The options are an instance type with dedicated physical cores, or bare metal.</p>`
      },
      {
        q: String.raw`<p>Lay out the cores of a trading server. Which threads go on which cores, and which cores do you isolate?</p><p>Given:</p><ul><li>AMD EPYC 9274F: one socket, 24 cores, SMT turned off in the firmware</li><li>8 L3 caches of 32 MB, each shared by 3 cores. Assume cores 0 to 2 share L3 0, cores 3 to 5 share L3 1, and so on up to cores 21 to 23 on L3 7</li><li>Three polling threads that hand each message along: feed handler, strategy, order gateway</li><li>One logger thread that drains a ring filled by all three and writes to disk</li><li>One risk thread that scans a 200 MB table continuously</li><li>Monitoring agents and the operating system</li></ul>`,
        a: String.raw`<ul><li><strong>Hot threads: cores 3, 4, and 5, one each.</strong> They pass every message along, so they should share an L3. They fill it exactly, which means that no other core can evict their lines from it.</li><li><strong>Housekeeping: cores 0 to 2.</strong> Core 0 can't be isolated anyway. The operating system, the interrupts, and the monitoring agents go here, and the other two cores under L3 0 would be exposed to that noise in any case.</li><li><strong>Risk thread: an L3 of its own, for example on core 21.</strong> A 200 MB scan is far larger than 32 MB, so it keeps evicting everything in whichever L3 it uses. The separate L3s contain that damage. They don't contain its memory traffic, since all cores share the memory controllers, so measure the hot threads' DRAM latency with the scan running.</li><li><strong>Logger: not under L3 1.</strong> There is no core left there, and its disk writes would bring system calls and interrupts. An ordinary core such as 6 works. Reading the ring from another L3 makes each cache line transfer slower, but the logger pays most of that. The hot threads also feel it when they write to a line that the logger has just read, so the logger should read in batches and stay a few lines behind.</li><li><strong>Isolate cores 3 to 5.</strong> For example: <code>isolcpus=managed_irq,domain,3-5 nohz_full=3-5 irqaffinity=0-2</code>. The risk thread and the logger are pinned, but don't need isolation, because nobody is waiting for them. Isolating three more cores, such as 9 to 11, gives the hot threads a prepared place for a standby copy.</li><li><strong>What to check:</strong> the network card's interrupts and queues must not target cores 3 to 5, the threads must be created before they are pinned, and the jitter loop inside the hot threads should stay empty while the risk thread and the logger run.</li></ul>`
      }
    ]
  }
}
]);
