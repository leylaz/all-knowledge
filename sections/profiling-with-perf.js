/* Section: Profiling with perf
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "prof").
   Bodies and practice use String.raw, so TeX takes single backslashes. */

section({
  id: "prof",
  name: "Profiling with Perf",
  cap: "Linux perf from first run to precise sampling: counting, sampling, call graphs, memory profiling",
  sections: [
    { id: "what", label: "What Perf Is For" },
    { id: "pages-fit-together", label: "How the Pages Fit Together" },
    { id: "cheat", label: "Command Cheat Sheet" }
  ],
  body: String.raw`
<p>This region is a hands-on tutorial for Linux <code>perf</code>, the profiler that ships with the kernel. It reads the same hardware counters that <a href="#/r/stall">Stalls and Bottlenecks</a> reasons about, so it is how a performance model gets checked against silicon, and how a slow simulator gets fast.</p>
<h3 id="sec-what">What Perf Is For</h3>
<p>Perf answers three questions, and each has its own subcommand:</p>
<ul>
<li><strong>How much?</strong> <code>perf stat</code> counts events (cycles, instructions, cache misses, branch mispredicts) over a whole run. Cheap, exact up to multiplexing, and the first thing to run.</li>
<li><strong>Where?</strong> <code>perf record</code> samples the program counter (and optionally the call stack) every N events, and <code>perf report</code> and <code>perf annotate</code> show which functions and instructions the samples landed on.</li>
<li><strong>Why?</strong> Precise sampling (<code>:pp</code>, <code>perf mem</code>, <code>perf c2c</code>) tags each sample with the exact instruction, its load latency, and where its data came from.</li>
</ul>
<p>The order matters. Counting first tells you which kind of problem you have (top-down level 1), and only then is it worth asking where in the code it lives.</p>
<h3 id="sec-pages-fit-together">How the Pages Fit Together</h3>
<ul>
<li><a href="#/prof-how">How perf works</a>: the kernel interface, kinds of events, counting vs. sampling and why sampling takes every Nth event, and why counters are scarce and get multiplexed.</li>
<li><a href="#/prof-stat">Counting with perf stat</a>: reading the output, choosing and grouping events, scope, repeats, and top-down level 1.</li>
<li><a href="#/prof-record">Sampling with perf record</a>: sampling periods, what each sample records, <code>perf report</code> and <code>perf annotate</code>, a worked pointer-chase example, call graphs, symbols, flame graphs, and how many samples are enough.</li>
<li><a href="#/prof-precise">Precise sampling and memory profiling</a>: skid and how to read around it, PEBS, IBS, and SPE, load latency with <code>perf mem</code>, and false sharing with <code>perf c2c</code>.</li>
<li><a href="#/prof-workflow">Profiling workflow and pitfalls</a>: setting up a quiet machine, comparing two builds, and the traps that make profiles lie.</li>
</ul>
<p>Each page keeps what you need to use perf in the main text. Mechanism-level detail, such as how a counter overflows or how an interrupt becomes a sample's IP, sits in collapsed "Under the hood" boxes you can skip on a first read.</p>
<h3 id="sec-cheat">Command Cheat Sheet</h3>
<table>
<tr><th>Goal</th><th>Command</th></tr>
<tr><td>Basic counts for one run</td><td><code>perf stat ./sim trace.gz</code></td></tr>
<tr><td>Chosen events, five repeats</td><td><code>perf stat -r 5 -e cycles,instructions,branch-misses ./sim</code></td></tr>
<tr><td>Top-down level 1</td><td><code>perf stat -M TopdownL1 ./sim</code></td></tr>
<tr><td>Hot functions with call stacks</td><td><code>perf record -g ./sim</code>, then <code>perf report</code></td></tr>
<tr><td>Flat profile, Self only</td><td><code>perf report --no-children</code></td></tr>
<tr><td>Hot instructions in one function</td><td><code>perf annotate tick</code></td></tr>
<tr><td>Attach to a running process for 10 s</td><td><code>perf record -g -p &lt;pid&gt; -- sleep 10</code></td></tr>
<tr><td>Load latency and data source</td><td><code>perf mem record ./sim</code>, then <code>perf mem report</code></td></tr>
<tr><td>False sharing</td><td><code>perf c2c record ./sim</code>, then <code>perf c2c report</code></td></tr>
<tr><td>List the events this CPU has</td><td><code>perf list</code></td></tr>
<tr><td>See which fields a recording holds</td><td><code>perf evlist -v</code> (the <code>sample_type</code> line)</td></tr>
</table>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>For each question about a cycle-level simulator, which perf subcommand do you reach for first, and why?</p><p>Given:</p><ul><li>Question 1: is the new build faster, and is its IPC higher or lower?</li><li>Question 2: which function takes the most time?</li><li>Question 3: which load instruction in that function misses the last-level cache most often?</li><li>Question 4: two worker threads each update their own counter, and scaling from 1 to 2 threads gives almost no speedup</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Question 1.</strong> This is a "how much" question over the whole run, so count: <code>perf stat -r 5 -e cycles,instructions</code> on each build. Comparing cycles (not only time) removes frequency changes, and IPC is instructions over cycles.</li><li><strong>Question 2.</strong> A "where" question: sample with <code>perf record -g</code> and read the Self column of <code>perf report</code>. Counting can't attribute anything to a function.</li><li><strong>Question 3.</strong> Ordinary sampling skids past the load, so use a precise event such as <code>perf record -e mem_load_retired.l3_miss:pp</code> on Intel, or <code>perf mem record</code>, which also reports the data source.</li><li><strong>Question 4.</strong> Poor scaling with per-thread counters that share a cache line is the classic false-sharing signature, and <code>perf c2c</code> finds cache lines bounced between cores by writes, with the offsets each thread touches.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>After a merge, your simulator runs 15% slower on the regression trace. Walk through how you'd use perf to find out why.</p><p>Given:</p><ul><li>Both builds (before and after the merge) are available and built with the same compiler flags</li><li>The machine is a quiet x86 server you can pin threads on</li><li>The simulator is single-threaded</li></ul>`,
        a: String.raw`<ol><li><strong>Confirm and size it.</strong> Pin to one core and run <code>perf stat -r 5 -e cycles,instructions</code> on both builds. If cycles rose 15%, it's real work, not frequency. Then split it: did instructions rise (more work) or IPC fall (same work, executed worse)?</li><li><strong>If instructions rose,</strong> <code>perf record</code> both builds and run <code>perf diff</code>. The functions whose share grew, or that are new, are where the extra work lives. Read the merge's changes to those functions.</li><li><strong>If IPC fell,</strong> run top-down level 1 on both. A jump in back-end bound points at memory, so compare cache and TLB miss counts per kilo-instruction. A jump in front-end bound points at code layout or size (instruction cache, iTLB). A jump in bad speculation points at a new hard-to-predict branch.</li><li><strong>Find the instruction.</strong> Use a precise event for the category that grew (for example L3 misses with <code>:pp</code>), then <code>perf annotate</code> the hot function in both builds.</li><li><strong>Prove it</strong> by reverting just that piece, or by writing a microbenchmark of it, and checking that the counters and time move back.</li></ol>`
      }
    ]
  }
}, [
{
  id: "prof-how",
  region: "prof",
  title: "How Perf Works",
  sections: [
    { id: "interface", label: "The Kernel Interface" },
    { id: "events", label: "Kinds of Events" },
    { id: "count-sample", label: "Counting and Sampling" },
    { id: "counters", label: "Hardware Counters Are Scarce" },
    { id: "multiplex", label: "Multiplexing and Scaling" },
    { id: "access", label: "Permissions and Where It Works" }
  ],
  body: String.raw`
<p>Before running perf it helps to know what it is: a thin user-space tool over a kernel subsystem that programs the CPU's performance monitoring unit (PMU). Most surprises in perf output, such as numbers in parentheses, <code>&lt;not counted&gt;</code>, or nothing at all inside a VM, come from the layer underneath.</p>

<h3 id="sec-interface">The Kernel Interface</h3>
<p>The <code>perf</code> tool lives in the kernel source tree (<code>tools/perf</code>), and everything it does goes through one system call, <code>perf_event_open(2)</code>. The call takes a description of an event (type, config, whether to count or sample, which process and which CPU) and returns a file descriptor:</p>
<ul>
<li><strong>Counting:</strong> <code>read()</code> on the descriptor returns the count, plus how long the event was enabled and how long it actually ran on a counter.</li>
<li><strong>Sampling:</strong> the kernel writes a record into a ring buffer that the tool maps with <code>mmap()</code>, each time the counter overflows.</li>
</ul>
<p>The kernel saves and restores counters on every context switch, so a per-process event counts only that process, wherever it runs. A per-CPU event (<code>-a</code> or <code>-C</code>) counts everything on that CPU instead.</p>

<h3 id="sec-events">Kinds of Events</h3>
<ul>
<li><strong>Hardware events,</strong> counted by the PMU: generic names (<code>cycles</code>, <code>instructions</code>, <code>branch-misses</code>, <code>cache-misses</code>) that the kernel maps to each CPU's own event, plus every model-specific event in the vendor's list (Intel <code>mem_load_retired.l3_miss</code>, AMD <code>ls_dmnd_fills_from_sys.dram_io_far</code>, Arm <code>l2d_cache_refill</code>). <code>perf list</code> prints what this CPU supports.</li>
<li><strong>Raw events,</strong> for anything not in the list: <code>-e r01c4</code> (on Intel, umask 0x01 and event 0xc4), or the explicit form <code>-e cpu/event=0xc4,umask=0x01/</code>.</li>
<li><strong>Software events,</strong> counted by the kernel, so they work everywhere, VMs included: <code>task-clock</code>, <code>context-switches</code>, <code>cpu-migrations</code>, <code>page-faults</code>.</li>
<li><strong>Tracepoints and probes:</strong> fixed kernel trace points (<code>sched:sched_switch</code>, <code>syscalls:sys_enter_read</code>) and dynamic probes on any kernel or user function (<code>perf probe</code>).</li>
<li><strong>Uncore events:</strong> counters outside the core, such as memory-controller reads (Intel <code>uncore_imc</code>), which count for the whole socket and need <code>-a</code>.</li>
</ul>
<p>Generic names are a convenience, not a definition. On one CPU <code>cache-misses</code> means last-level cache misses, and on another it may mean something else, so for anything you'll put in a report, name the model-specific event.</p>

<h3 id="sec-count-sample">Counting and Sampling</h3>
<p>The same counter is used in two ways:</p>
<ul>
<li><strong>Counting</strong> (<code>perf stat</code>): start at 0, read at the end. Overhead is close to zero, since the hardware does the counting and the kernel only saves the counter on context switches.</li>
<li><strong>Sampling</strong> (<code>perf record</code>): preload the counter so it overflows after N events (the <em>sample period</em>). The overflow raises an interrupt (an NMI on x86), and the handler records the PC, the thread, and optionally the call stack, then reloads the counter. Overhead grows with the sample rate.</li>
</ul>
<p>With <code>-F</code> (frequency mode, the default at 4000 samples per second), the kernel keeps adjusting the period to hit that rate. With <code>-c</code> it uses a fixed period. A fixed period on an event like L3 misses makes each sample stand for the same number of misses, so sample counts compare directly across functions.</p>
<p>Why sample only every N events rather than on every one:</p>
<ul>
<li><strong>Overhead.</strong> Each sample is an interrupt, a kernel handler, and a record written to a buffer, a few thousand cycles or more (more with call stacks). Sampling every cache miss or every cycle would slow the program many times over and produce enormous files.</li>
<li><strong>Perturbation.</strong> The handler's own code and data go through the same caches, TLBs, and branch predictors as the program. Sample too often and the profile mostly measures perf.</li>
<li><strong>It's enough.</strong> Taking every Nth event samples the events evenly, so a function that causes 30% of the events gets about 30% of the samples, and samples × N ≈ total events. If you need only totals, <code>perf stat</code> counts them exactly with almost no overhead.</li>
</ul>
<p>The period is a trade-off. A smaller N gives finer resolution and more samples per function, at more overhead and perturbation. A larger N is cheaper and noisier (see <a href="#/prof-record/enough">how many samples are enough</a>).</p>
<details class="deep"><summary>Under the hood: how a counter counts and overflows</summary>
<p><strong>Counting is pure hardware.</strong> No instructions run and no software is involved. Units across the core (cache controllers, the branch unit, retirement, the TLBs) drive event signals, and each programmable counter has an event-select register that chooses one. On Intel that is <code>IA32_PERFEVTSELx</code>:</p>
<ul>
<li>The event code and unit mask pick the signal through a multiplexer. These are the two numbers in a raw event like <code>r01c4</code>.</li>
<li>User-mode and kernel-mode enable bits (what <code>:u</code> and <code>:k</code> set).</li>
<li>Edge detect, invert, and a counter-mask threshold, which turn "count per cycle" into "count cycles where at least k happened" or "count transitions".</li>
<li>An enable bit, and an interrupt-on-overflow bit, which perf sets for sampling.</li>
</ul>
<p>The counter adds the selected signal's value every cycle, and that can be more than 1: instructions retired goes up by as many as the core retired that cycle. Where in the pipeline an event is counted depends on the event. Retirement events (<code>instructions</code>, <code>mem_load_retired.*</code>) count at retire, so they see only the correct path. Cache-miss events like <code>LONGEST_LAT_CACHE.MISS</code> count where the cache sees the request, which can include wrong-path speculative loads and hardware prefetches.</p>
<p><strong>Overflow is the only trigger.</strong> A counter can't be told "interrupt after N events". It can only interrupt when it overflows, on the carry out of its top bit. So to sample every N events, the kernel preloads it with −N, which is 2<sup>64</sup> − N in perf's 64-bit view and 2<sup>48</sup> − N in a 48-bit counter, and it overflows after exactly N events.</p>
<p><strong>Narrow counters, 64-bit view.</strong> Hardware counters are narrower than 64 bits (48 on current Intel and AMD cores, CPUID reports the width). perf presents a 64-bit count by reading the counter, taking the difference from the last read modulo the counter width, and adding it to a 64-bit total in software. For totals, the width doesn't matter. For sampling, the preload has to be writable. Intel cores without full-width counter writes (or virtual PMUs that don't advertise them) take only 32 bits, sign-extended, so one reload covers at most 2<sup>31</sup> − 1 events. With full-width writes the limit is 2<sup>47</sup> − 1. The x86 kernel handles a longer period by clamping each reload to the limit while it keeps the remaining part of the period in software. A hardware overflow before the period is used up just reloads the counter and records nothing, and only the overflow that finishes the period writes a sample. So a huge <code>-c</code> still gives the sample count you asked for, at the cost of a few silent interrupts per sample (see the guided practice).</p>
</details>

<h3 id="sec-counters">Hardware Counters Are Scarce</h3>
<p>A core has only a handful of programmable counters, and each one counts one event at a time:</p>
<table>
<tr><th>Core</th><th>General-purpose counters per thread</th><th>Fixed counters</th></tr>
<tr><td>Intel Skylake</td><td>4 with Hyper-Threading on, 8 with it off</td><td>Instructions, core cycles, reference cycles</td></tr>
<tr><td>Intel Ice Lake and later (Golden Cove, Redwood Cove)</td><td>8</td><td>The same three, plus top-down slots</td></tr>
<tr><td>AMD Zen 2 through Zen 5</td><td>6</td><td>None</td></tr>
<tr><td>Arm Neoverse N1, V1, V2</td><td>6</td><td>Cycles</td></tr>
</table>
<p>Some events can only use certain counters (several Intel memory events are restricted to counters 0 to 3), and the Linux NMI watchdog holds a cycles counter of its own while it's enabled. The practical limit is often lower than the table.</p>

<h3 id="sec-multiplex">Multiplexing and Scaling</h3>
<p>Ask for more events than there are counters and the kernel <em>multiplexes</em>: it rotates the events onto the counters, by default every timer tick (tunable in <code>/sys/bus/event_source/devices/cpu/perf_event_mux_interval_ms</code>). Each event then counts only part of the run, and perf scales it up:</p>
<div class="math chain"><span>\(\displaystyle \hat{N} = N_{\text{raw}} \times \frac{t_{\text{enabled}}}{t_{\text{running}}} \)</span></div>
<p>perf stat prints \(t_{\text{running}} / t_{\text{enabled}}\) in parentheses after a scaled count, for example <code>(62.50%)</code>. No percentage means the event ran the whole time. The scaled count is an estimate, and it's only unbiased if the event's rate during its slices matches the run as a whole. Two consequences:</p>
<ul>
<li><strong>Ratios between multiplexed events can be wrong</strong> even if each estimate is good, because the numerator and denominator were counted at different times. Put events whose ratio you want in a <em>group</em> (<code>-e '{cycles,instructions}'</code>), which the kernel schedules all at once or not at all.</li>
<li><strong>A group bigger than the counters never runs.</strong> perf stat prints <code>&lt;not counted&gt;</code> for it, and <code>&lt;not supported&gt;</code> for an event the PMU doesn't have.</li>
</ul>

<h3 id="sec-access">Permissions and Where It Works</h3>
<ul>
<li><strong><code>/proc/sys/kernel/perf_event_paranoid</code></strong> controls unprivileged use. Upstream's default, 2, lets a user profile their own processes in user space only (no kernel samples, no system-wide counting). 1 adds kernel profiling, 0 adds CPU-wide events, and −1 removes the limits. Debian and Ubuntu kernels add stricter levels above 2 that block unprivileged use entirely. The <code>CAP_PERFMON</code> capability (Linux 5.8 and later) grants access without full root.</li>
<li><strong><code>/proc/sys/kernel/kptr_restrict</code></strong> hides kernel symbol addresses, so kernel samples show as raw addresses until it's 0 or you're root.</li>
<li><strong>Virtual machines</strong> may expose no PMU at all, or a subset. Software events still work, and <code>perf record</code> falls back to timer-based <code>cpu-clock</code> sampling. A one-line check is <code>perf stat -e cycles true</code>: <code>&lt;not supported&gt;</code> means there are no hardware counters here.</li>
</ul>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>You ask perf stat for 9 events on an AMD Zen 4 core, without groups, so the kernel multiplexes them. What do the two events below really count, and what is the L2 miss rate per kilo-instruction?</p><p>Given:</p><ul><li>Counters: 6 general-purpose per thread, no fixed counters</li><li>Run length (time enabled for every event): 12.0 s</li><li>L2 demand misses: raw count 1.8 × 10<sup>8</sup> misses, time running 4.5 s</li><li>Instructions: raw count 2.6 × 10<sup>10</sup> instructions, time running 8.0 s</li><li>Assume each event's rate in its running slices matches the run as a whole</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>What perf prints.</strong> The percentage after each count is the share of the run that event was on a counter.<div class="math chain"><span>\(\displaystyle s_{\text{miss}} = \frac{4.5\ \text{s}}{12.0\ \text{s}} \)</span><span>\(\displaystyle = 37.5\% \)</span></div><div class="math chain"><span>\(\displaystyle s_{\text{ins}} = \frac{8.0\ \text{s}}{12.0\ \text{s}} \)</span><span>\(\displaystyle \approx 66.67\% \)</span></div></li><li><strong>Scaled misses.</strong> The event counted only during its slices, so scale the raw count up by enabled time over running time.<div class="math chain"><span>\(\displaystyle \hat{N}_{\text{miss}} = 1.8 \times 10^{8}\ \text{misses} \times \frac{12.0\ \text{s}}{4.5\ \text{s}} \)</span><span>\(\displaystyle = 4.8 \times 10^{8}\ \text{misses} \)</span></div></li><li><strong>Scaled instructions.</strong> Zen 4 has no fixed instruction counter, so instructions were multiplexed too.<div class="math chain"><span>\(\displaystyle \hat{N}_{\text{ins}} = 2.6 \times 10^{10}\ \text{instructions} \times \frac{12.0\ \text{s}}{8.0\ \text{s}} \)</span><span>\(\displaystyle = 3.9 \times 10^{10}\ \text{instructions} \)</span></div></li><li><strong>Misses per kilo-instruction.</strong> Divide the two estimates and scale to 1000 instructions.<div class="math chain"><span>\(\displaystyle \text{MPKI} = \frac{4.8 \times 10^{8}\ \text{misses}}{3.9 \times 10^{10}\ \text{instructions}} \times 1000 \)</span><span>\(\displaystyle \approx \frac{\mathbf{12.3}\ \textbf{misses}}{\mathbf{1000}\ \textbf{instructions}} \)</span></div>The two counts came from different slices of the run, so this ratio is only as good as the assumption that both rates were steady. Counting <code>{instructions,l2_misses}</code> as a group would make it exact.</li></ol>`
      },
      {
        q: String.raw`<p>You profile a long simulator run with a very long fixed period, inside a virtual machine whose PMU doesn't offer full-width counter writes. How many samples does the run write, how many overflow interrupts does the kernel take to produce them, and how far off is a colleague who expects one sample per maximum reload?</p><p>Given:</p><ul><li>Command: <code>perf record -e cycles -c 5000000000 ./sim</code></li><li>Core clock: 3.4 GHz, steady, with one thread busy for the whole run</li><li>Run length: 90 s</li><li>Largest reload the counter accepts: 2<sup>31</sup> − 1 = 2,147,483,647 cycles</li><li>Each time, the kernel loads the smaller of the remaining period and the largest reload, and it writes a sample only on the overflow that finishes the period</li><li>Ignore skid and the cycles spent in the interrupt handler</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Cycles in the run.</strong> The counter sees every cycle of the busy thread.<div class="math chain"><span>\(\displaystyle C = \frac{3.4 \times 10^{9}\ \text{cycles}}{1\ \text{s}} \times 90\ \text{s} \)</span><span>\(\displaystyle = 3.06 \times 10^{11}\ \text{cycles} \)</span></div></li><li><strong>Samples.</strong> The kernel tracks the remaining period in software, so a sample still comes once per full period.<div class="math chain"><span>\(\displaystyle n = \frac{3.4 \times 10^{9}\ \text{cycles}}{1\ \text{s}} \times 90\ \text{s} \times \frac{1\ \text{sample}}{5{,}000{,}000{,}000\ \text{cycles}} \)</span><span>\(\displaystyle = 61.2\ \text{samples} \)</span></div>So <strong>61 samples</strong>, and the run ends 0.2 of the way into a 62nd period.</li><li><strong>Overflows per sample.</strong> Each period is split into reloads of at most 2,147,483,647 cycles.<div class="math chain"><span>\(\displaystyle k = \left\lceil \frac{5{,}000{,}000{,}000\ \text{cycles}}{2{,}147{,}483{,}647\ \text{cycles}} \right\rceil \)</span><span>\(\displaystyle = \lceil 2.33 \rceil \)</span><span>\(\displaystyle = 3\ \text{overflows} \)</span></div>Two full reloads and a last one of the remainder.<div class="math chain"><span>\(\displaystyle r = 5{,}000{,}000{,}000\ \text{cycles} - 2 \times 2{,}147{,}483{,}647\ \text{cycles} \)</span><span>\(\displaystyle = 705{,}032{,}706\ \text{cycles} \)</span></div></li><li><strong>Interrupts.</strong> The 61 complete periods take 3 overflows each. The unfinished last period has run 0.2 × 5,000,000,000 cycles = 1,000,000,000 cycles, less than one full reload, so it adds none.<div class="math chain"><span>\(\displaystyle I = 61\ \text{samples} \times \frac{3\ \text{interrupts}}{1\ \text{sample}} \)</span><span>\(\displaystyle = \mathbf{183}\ \textbf{interrupts} \)</span></div>That is about 2 interrupts per second, and two of every three record nothing. The overhead is negligible.</li><li><strong>The colleague's estimate.</strong> One sample per largest reload would give<div class="math chain"><span>\(\displaystyle n' = \frac{3.4 \times 10^{9}\ \text{cycles}}{1\ \text{s}} \times 90\ \text{s} \times \frac{1\ \text{sample}}{2{,}147{,}483{,}647\ \text{cycles}} \)</span><span>\(\displaystyle \approx 142.5\ \text{samples} \)</span></div><div class="math chain"><span>\(\displaystyle \frac{n'}{n} = \frac{5{,}000{,}000{,}000\ \text{cycles}}{2{,}147{,}483{,}647\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{2.33} \)</span></div>So the colleague expects 2.33 times too many samples. On x86 the clamp applies to each hardware reload, not to the period, and samples × period still gives the cycle count: 61.2 samples × 5,000,000,000 cycles = 3.06 × 10<sup>11</sup> cycles.</li><li><strong>The real problem.</strong> 61 samples is far too few for a profile. A function with 30% of the time would be measured to within about ±6 percentage points (one standard error, see <a href="#/prof-record/enough">how many samples are enough</a>). A period near 3,400,003 cycles gives about 1000 samples/s at this clock.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A colleague multiplexes many events over a simulator run and reports an L3 miss count you don't believe. Work out what perf reported, how far off it is, and why. When does this happen on real runs, and how do you avoid it?</p><p>Given:</p><ul><li>Time enabled: 12 s</li><li>Phase A lasts 4 s, with 2.0 × 10<sup>8</sup> L3 misses/s</li><li>Phase B lasts 8 s, with 0.25 × 10<sup>8</sup> L3 misses/s</li><li>The rotation happened to line up with the phases, so the miss event was on a counter for 3 s of phase A and 1 s of phase B</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>True count.</strong> Add the misses of the two phases.<div class="math chain"><span>\(\displaystyle N = 4\ \text{s} \times \frac{2.0 \times 10^{8}\ \text{misses}}{1\ \text{s}} + 8\ \text{s} \times \frac{0.25 \times 10^{8}\ \text{misses}}{1\ \text{s}} \)</span><span>\(\displaystyle = 1.0 \times 10^{9}\ \text{misses} \)</span></div></li><li><strong>Raw count.</strong> The counter saw only its slices.<div class="math chain"><span>\(\displaystyle N_{\text{raw}} = 3\ \text{s} \times \frac{2.0 \times 10^{8}\ \text{misses}}{1\ \text{s}} + 1\ \text{s} \times \frac{0.25 \times 10^{8}\ \text{misses}}{1\ \text{s}} \)</span><span>\(\displaystyle = 6.25 \times 10^{8}\ \text{misses} \)</span></div></li><li><strong>What perf reports.</strong> It ran for 3 s + 1 s = 4 s of the 12 s, so perf scales by 12 s / 4 s and prints <code>(33.33%)</code>.<div class="math chain"><span>\(\displaystyle \hat{N} = 6.25 \times 10^{8}\ \text{misses} \times \frac{12\ \text{s}}{3\ \text{s} + 1\ \text{s}} \)</span><span>\(\displaystyle = 1.875 \times 10^{9}\ \text{misses} \)</span></div><div class="math chain"><span>\(\displaystyle \text{error} = \frac{1.875 \times 10^{9}\ \text{misses}}{1.0 \times 10^{9}\ \text{misses}} - 1 \)</span><span>\(\displaystyle = \mathbf{+87.5\%} \)</span></div></li><li><strong>Why.</strong> Scaling assumes the event's slices are a fair sample of the run. Here it spent 75% of its time in the miss-heavy phase, which is only a third of the run.</li><li><strong>When it happens.</strong> Rotation is every few milliseconds, so seconds-long phases normally average out. It bites on short runs (a few rotations in total), on work that is periodic near the rotation interval, and on per-interval output (<code>-I 100</code>), where each interval holds only a few slices.</li><li><strong>How to avoid it.</strong> Ask for no more events than counters, split the list across repeated runs, and group events whose ratio matters. If you must multiplex, check that the percentages are high and that <code>-r</code> repeats agree.</li></ol>`
      },
      {
        q: String.raw`<p>On a Sapphire Rapids server (Golden Cove cores, Hyper-Threading on), <code>perf stat -e '{e1,...,e10}'</code> with 10 general-purpose memory events in one group prints <code>&lt;not counted&gt;</code> for all of them. Splitting them into two groups of 5 works, but some show percentages below 100%. Explain both results.</p><p>Given:</p><ul><li>Golden Cove: 8 general-purpose counters per logical thread, plus fixed counters for instructions, cycles, reference cycles, and top-down slots</li><li>None of the 10 events can use a fixed counter</li><li>The NMI watchdog is enabled</li></ul>`,
        a: String.raw`<p>The kernel schedules a group all at once or not at all. Ten events that each need a general-purpose counter can never fit on 8 counters, so the group never runs and every member reads <code>&lt;not counted&gt;</code>. Two groups of 5 each fit, but not at the same time (10 events, 8 counters), so the kernel rotates the groups and each one runs for only part of the run. Counts are scaled up, and the printed percentage is that group's share of the time. Inside a group the ratios are still exact, because all members ran together. The NMI watchdog makes things tighter, not looser, because it keeps a cycles event of its own permanently scheduled, so perf prints a hint to disable it (<code>sysctl kernel.nmi_watchdog=0</code>) when counters run short. Some Intel memory events are also restricted to a subset of the counters, which can force rotation even when the total count fits. The fix is two runs with one group each, or groups small enough that both fit at once (4 each, or fewer if the watchdog's cycles event sits on a general-purpose counter).</p>`
      }
    ]
  }
},

{
  id: "prof-stat",
  region: "prof",
  title: "Counting with Perf Stat",
  sections: [
    { id: "first-run", label: "A First Run" },
    { id: "reading", label: "Reading the Output" },
    { id: "choosing", label: "Choosing Events" },
    { id: "scope", label: "What and Where to Count" },
    { id: "repeats", label: "Repeats and Noise" },
    { id: "topdown", label: "Top-Down Level 1" }
  ],
  body: String.raw`
<p><code>perf stat</code> runs a command and prints event counts when it exits. It's the cheapest measurement perf makes and the right first step: it tells you how much work was done, how fast, and roughly what kind of bottleneck you have, before you look at any code.</p>

<h3 id="sec-first-run">A First Run</h3>
<p>A run of a cycle-level simulator on one trace, with five events chosen by hand:</p>
<pre><code>$ perf stat -e task-clock,cycles,instructions,branches,branch-misses ./sim trace.gz

 Performance counter stats for './sim trace.gz':

          8,412.53 msec task-clock                #    0.999 CPUs utilized
    41,221,397,812      cycles                    #    4.900 GHz
    92,318,205,664      instructions              #    2.24  insn per cycle
    17,804,662,019      branches                  #    2.116 G/sec
       356,093,240      branch-misses             #    2.00% of all branches

       8.420817431 seconds time elapsed

       8.301264000 seconds user
       0.111083000 seconds sys</code></pre>
<p>Without <code>-e</code>, perf stat picks a default set (task-clock, context switches, migrations, page faults, cycles, instructions, branches, branch misses, and on newer Intel cores top-down level 1).</p>

<h3 id="sec-reading">Reading the Output</h3>
<p>The left column is the count, and everything after <code>#</code> is a derived metric perf computes from it:</p>
<ul>
<li><strong>task-clock</strong> is CPU time the command used (here 8.41 s). "CPUs utilized" is task-clock over elapsed time, so 0.999 means one busy thread.</li>
<li><strong>GHz</strong> is cycles over task-clock, the average frequency while running: 41.22 × 10<sup>9</sup> cycles / 8.41 s = 4.9 GHz. When turbo or thermal limits move the clock, compare cycles, not seconds.</li>
<li><strong>insn per cycle</strong> is IPC, 2.24 here. Instruction counts are deterministic for a deterministic program, so two builds that differ in instructions did different work.</li>
<li><strong>Per-second rates and percentages</strong> such as 2.00% of branches mispredicted. For a model it's more useful to turn these into per-kilo-instruction rates: 356 × 10<sup>6</sup> / 92.3 × 10<sup>9</sup> × 1000 ≈ 3.9 mispredicts per kilo-instruction.</li>
<li><strong>user and sys</strong> split CPU time between the program and the kernel. A large sys share means system calls, page faults, or I/O are part of the story.</li>
</ul>

<h3 id="sec-choosing">Choosing Events</h3>
<ul>
<li><code>perf list</code> shows every event, grouped by PMU, and <code>perf list -v l3</code> searches descriptions.</li>
<li>Use the vendor's names for anything specific: <code>mem_load_retired.l3_miss</code> on Intel, <code>ls_any_fills_from_sys.dram_io_all</code> on Zen 4, <code>l2d_cache_refill</code> on Arm. Generic names like <code>cache-misses</code> map to different things on different CPUs.</li>
<li>Modifiers narrow an event: <code>:u</code> counts only user space, <code>:k</code> only the kernel, so <code>cycles:u</code> leaves out time spent in system calls.</li>
<li>Braces make a group: <code>-e '{cycles,instructions,mem_load_retired.l3_miss}'</code>. Members run together, so their ratios are exact even if the group gets multiplexed (see <a href="#/prof-how/multiplex">multiplexing</a>).</li>
<li><code>-M</code> picks a named metric group from perf's built-in tables, which brings its own events and formulas: <code>perf stat -M TopdownL1</code>, or <code>perf list metricgroups</code> to see them.</li>
</ul>

<h3 id="sec-scope">What and Where to Count</h3>
<table>
<tr><th>Option</th><th>Counts</th></tr>
<tr><td><code>perf stat ./cmd</code></td><td>The command and its children, on any CPU</td></tr>
<tr><td><code>-p &lt;pid&gt;</code>, <code>-t &lt;tid&gt;</code></td><td>An already running process or thread, until Ctrl-C</td></tr>
<tr><td><code>-a</code></td><td>Every CPU, every process (needs privileges)</td></tr>
<tr><td><code>-C 2,3</code></td><td>Only CPUs 2 and 3, every process on them</td></tr>
<tr><td><code>-A</code>, <code>--per-core</code>, <code>--per-socket</code></td><td>System-wide counts split per CPU, core, or socket instead of summed</td></tr>
<tr><td><code>-I 500</code></td><td>Print counts every 500 ms, to see phases</td></tr>
<tr><td><code>-x,</code></td><td>Comma-separated output for scripts</td></tr>
</table>
<p>For a multi-threaded simulator, the default counts all threads together, and <code>--per-thread</code> with <code>-p</code> splits them.</p>

<h3 id="sec-repeats">Repeats and Noise</h3>
<p><code>-r 10</code> runs the command 10 times and prints the mean of each count with <code>( +- x% )</code>. That figure is the standard error of the mean (the sample standard deviation divided by \(\sqrt{n}\)), as a share of the mean, not the spread of single runs. It tells you how well the mean is pinned down, which is what you need to decide whether two builds differ (see <a href="#/math-ci">confidence intervals</a> and <a href="#/prof-workflow/compare">comparing two builds</a>).</p>

<h3 id="sec-topdown">Top-Down Level 1</h3>
<p>Top-down analysis (see <a href="#/perf-bottlenecks">bottleneck types</a>) splits the core's issue <em>slots</em>, width × cycles, into four shares: front-end bound, bad speculation, retiring, and back-end bound. On Intel Ice Lake and later, a fixed counter counts slots and the <code>PERF_METRICS</code> register reports the four shares directly, so it costs no general-purpose counters:</p>
<pre><code>$ perf stat -M TopdownL1 ./sim trace.gz        # or: perf stat --topdown
$ perf stat -M TopdownL2 ./sim trace.gz        # next level, where supported</code></pre>
<p>On older Intel cores perf computes the same shares from four ordinary events (the formulas are in the practice below), and AMD Zen 4 publishes its own pipeline-utilization metric groups (<code>perf stat -M PipelineL1</code>). Arm Neoverse cores provide <code>STALL_FRONTEND</code> and <code>STALL_BACKEND</code>, which count stalled <em>cycles</em> rather than slots, as in the <a href="#/perf-find-cause/silicon">Graviton example</a>. Pmu-tools' <code>toplev</code> drives perf through all the levels and picks the events per CPU.</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>On a Cascade Lake server (Skylake-SP cores, 4-wide allocation), you count the top-down level 1 events by hand because the metric tables are missing. What are the four level 1 shares, and which category do you drill into?</p><p>Given:</p><ul><li><code>CPU_CLK_UNHALTED.THREAD</code>: 2.0 × 10<sup>10</sup> cycles</li><li><code>IDQ_UOPS_NOT_DELIVERED.CORE</code>: 1.2 × 10<sup>10</sup> slots</li><li><code>UOPS_ISSUED.ANY</code>: 3.4 × 10<sup>10</sup> micro-ops</li><li><code>UOPS_RETIRED.RETIRE_SLOTS</code>: 3.0 × 10<sup>10</sup> slots</li><li><code>INT_MISC.RECOVERY_CYCLES</code>: 0.5 × 10<sup>9</sup> cycles</li><li>Level 1 formulas, with slots = 4 slots/cycle × cycles:<ul><li>front-end bound = not-delivered slots / slots</li><li>bad speculation = (issued − retired slots + 4 slots/cycle × recovery cycles) / slots</li><li>retiring = retired slots / slots</li><li>back-end bound = 1 − the other three</li></ul></li><li>The thread had the core to itself (no Hyper-Threading sibling running)</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Total slots.</strong> Each cycle offers 4 allocation slots.<div class="math chain"><span>\(\displaystyle S = \frac{4\ \text{slots}}{1\ \text{cycle}} \times 2.0 \times 10^{10}\ \text{cycles} \)</span><span>\(\displaystyle = 8.0 \times 10^{10}\ \text{slots} \)</span></div></li><li><strong>Front-end bound.</strong> Slots the front end left empty while the back end could take micro-ops.<div class="math chain"><span>\(\displaystyle FE = \frac{1.2 \times 10^{10}\ \text{slots}}{8.0 \times 10^{10}\ \text{slots}} \)</span><span>\(\displaystyle = \mathbf{15\%} \)</span></div></li><li><strong>Bad speculation.</strong> Micro-ops issued but never retired were wasted, and so were the slots during recovery after each flush.<div class="math chain"><span>\(\displaystyle BS = \frac{3.4 \times 10^{10}\ \text{slots} - 3.0 \times 10^{10}\ \text{slots} + \frac{4\ \text{slots}}{1\ \text{cycle}} \times 0.5 \times 10^{9}\ \text{cycles}}{8.0 \times 10^{10}\ \text{slots}} \)</span><span>\(\displaystyle = \mathbf{7.5\%} \)</span></div></li><li><strong>Retiring.</strong> Slots that did useful work.<div class="math chain"><span>\(\displaystyle RET = \frac{3.0 \times 10^{10}\ \text{slots}}{8.0 \times 10^{10}\ \text{slots}} \)</span><span>\(\displaystyle = \mathbf{37.5\%} \)</span></div></li><li><strong>Back-end bound.</strong> Whatever is left: slots where micro-ops were ready to allocate but the back end had no room.<div class="math chain"><span>\(\displaystyle BE = 1 - 0.15 - 0.075 - 0.375 \)</span><span>\(\displaystyle = \mathbf{40\%} \)</span></div></li><li><strong>Where to drill.</strong> Back-end bound is the largest share, so the next round of counters splits it into memory-bound and core-bound (level 2), for example with <code>CYCLE_ACTIVITY.STALLS_MEM_ANY</code>.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>You optimize a simulator, and its run time drops about 6%, but cycles drop only about 1%. What happened, and how much of the gain is your change?</p><p>Given:</p><ul><li>Machine: TSC (reference clock) at 2.6 GHz</li><li>Before: task-clock 10.40 s, cycles 4.68 × 10<sup>10</sup> cycles</li><li>After: task-clock 9.80 s, cycles 4.63 × 10<sup>10</sup> cycles</li><li>Instruction counts are unchanged</li><li>Single-threaded, no time spent halted</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Time saved.</strong><div class="math chain"><span>\(\displaystyle \Delta t = 1 - \frac{9.80\ \text{s}}{10.40\ \text{s}} \)</span><span>\(\displaystyle \approx 5.8\% \)</span></div></li><li><strong>Cycles saved.</strong> Cycles don't depend on the clock rate, so this is the part due to the code (or to effects of the change on the microarchitecture).<div class="math chain"><span>\(\displaystyle \Delta c = 1 - \frac{4.63 \times 10^{10}\ \text{cycles}}{4.68 \times 10^{10}\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{1.1\%} \)</span></div></li><li><strong>Average frequency.</strong> Cycles over task-clock, which perf prints as GHz.<div class="math chain"><span>\(\displaystyle f_{\text{before}} = \frac{4.68 \times 10^{10}\ \text{cycles}}{10.40\ \text{s}} \)</span><span>\(\displaystyle = 4.50\ \text{GHz} \)</span></div><div class="math chain"><span>\(\displaystyle f_{\text{after}} = \frac{4.63 \times 10^{10}\ \text{cycles}}{9.80\ \text{s}} \)</span><span>\(\displaystyle \approx 4.72\ \text{GHz} \)</span></div>The same follows from <code>ref-cycles</code>, which ticks at the 2.6 GHz reference rate while the core is unhalted: the before run would read 2.6 GHz × 10.40 s = 2.704 × 10<sup>10</sup> reference cycles, and frequency = 2.6 GHz × cycles / ref-cycles.</li><li><strong>Verdict.</strong> About 1.1% is the change, and the rest is the clock running about 5% faster in the second run, from turbo headroom, temperature, or other load on the socket. Same instructions, fewer cycles means IPC rose slightly. Report cycles (or fix the frequency, see <a href="#/prof-workflow/setup">setting up the machine</a>), and repeat with <code>-r</code> to see whether 1.1% is beyond the noise.</li></ol>`
      },
      {
        q: String.raw`<p>Why is <code>perf stat -e cycles,instructions</code> on a heavily multiplexed run less trustworthy for IPC than <code>perf stat -e '{cycles,instructions}'</code>, and on which CPUs does it not matter?</p><p>Given:</p><ul><li>The run asks for more events than the core has counters</li><li>Compare Intel Golden Cove with AMD Zen 4</li></ul>`,
        a: String.raw`<p>IPC is a ratio, and the numerator and denominator must come from the same stretch of execution. Ungrouped, the two events can land in different rotation slices, each scaled up on its own, so a phase with high IPC can inflate instructions while cycles were sampled in a slow phase. In a group they are scheduled together, so the ratio is exact over the slices they ran, even if the group was on the counters only part of the time. On Intel cores, cycles and instructions have fixed counters that never rotate, so both count 100% of the run and the problem doesn't arise for this pair (it still does for general-purpose events). AMD Zen 4 has no fixed counters, so cycles and instructions take general-purpose counters and rotate with everything else, and grouping matters there.</p>`
      }
    ]
  }
},

{
  id: "prof-record",
  region: "prof",
  title: "Sampling with Perf Record",
  sections: [
    { id: "sampling", label: "How Sampling Works" },
    { id: "contents", label: "What a Sample Contains" },
    { id: "report", label: "Reading Perf Report" },
    { id: "annotate", label: "Down to the Instruction" },
    { id: "annotate-example", label: "Worked Example: A Pointer Chase" },
    { id: "annotate-two-loads", label: "Worked Example: Two Loads, One Missing Line" },
    { id: "annotate-overlap", label: "Worked Example: Overlapping Misses in a Table Lookup" },
    { id: "callgraph", label: "Call Graphs" },
    { id: "symbols", label: "Symbols, Inlining, and Missing Frames" },
    { id: "flame", label: "Perf Script and Flame Graphs" },
    { id: "enough", label: "How Many Samples Are Enough" }
  ],
  body: String.raw`
<p><code>perf record</code> answers "where": it interrupts the program every so often, notes where it was, and writes the samples to <code>perf.data</code>. <code>perf report</code> then counts how many samples landed in each function, and <code>perf annotate</code> in each instruction.</p>

<h3 id="sec-sampling">How Sampling Works</h3>
<pre><code>$ perf record -g ./sim trace.gz          # cycles, 4000 samples/s, with call stacks
$ perf record -F 999 -g ./sim trace.gz   # 999 samples/s
$ perf record -e cycles -c 1000003 ./sim # one sample per 1,000,003 cycles</code></pre>
<ul>
<li>The default event is <code>cycles</code> (or <code>cpu-clock</code>, a timer, where no PMU is available), so sample counts measure where time goes.</li>
<li><code>-F</code> sets a target rate and lets the kernel adjust the period. <code>-c</code> fixes the period. Odd values like 999 Hz or 1,000,003 cycles avoid sampling in lockstep with something periodic in the program, which would always land on the same code.</li>
<li>The kernel caps the rate (<code>/proc/sys/kernel/perf_event_max_sample_rate</code>) and throttles if the interrupt handler takes too long, which perf reports as "throttled" samples.</li>
<li>Any event can drive sampling: <code>-e branch-misses</code> shows where mispredicts happen, and <code>-e mem_load_retired.l3_miss</code> shows where L3 misses happen, though ordinary sampling lands a few instructions late (see <a href="#/prof-precise/skid">skid</a>).</li>
</ul>

<h3 id="sec-contents">What a Sample Contains</h3>
<p>Each sample is one <code>PERF_RECORD_SAMPLE</code> in <code>perf.data</code>. For a plain command such as <code>perf record -e cache-misses -c 10000 ./prog</code>, it holds by default:</p>
<ul>
<li>The instruction pointer (IP), where the core was when the interrupt was taken, which is not necessarily the instruction that caused the event (see <a href="#/prof-precise/skid">skid</a>).</li>
<li>The process and thread IDs.</li>
<li>A timestamp.</li>
<li>Usually the CPU number.</li>
<li>A bit in the record header saying whether the IP was in user or kernel mode.</li>
</ul>
<p>With <code>-c</code> the period is fixed, so it's stored once with the event's description in the file header, not in every sample. In <code>-F</code> mode the kernel keeps changing the period, so each sample carries its own (<code>-P</code> forces it on with <code>-c</code> too). Everything else is opt-in:</p>
<table>
<tr><th>Option</th><th>Adds to each sample</th></tr>
<tr><td><code>-g</code>, <code>--call-graph</code></td><td>The call chain (or a copy of the user stack, for <code>dwarf</code>, see <a href="#/prof-record/callgraph">call graphs</a>)</td></tr>
<tr><td><code>-d</code></td><td>The data address. Meaningful mainly with a precise memory event, since otherwise there's no exact instruction to take it from</td></tr>
<tr><td><code>--intr-regs</code>, <code>--user-regs</code></td><td>Register values at the interrupt, or the user-space registers</td></tr>
<tr><td><code>-b</code>, <code>-j</code> / <code>--branch-filter</code></td><td>The last-branch-record stack (recent taken branches with their sources and targets)</td></tr>
<tr><td><code>-W</code></td><td>A weight, such as load latency with Intel's PEBS load-latency events</td></tr>
<tr><td><code>--sample-cpu</code>, <code>-T</code></td><td>Force the CPU number or timestamp on</td></tr>
</table>
<p>The defaults have changed between perf versions, so check what a file actually holds. <code>perf evlist -v</code> prints each event's attributes, and its <code>sample_type</code> line lists the fields (for example <code>IP|TID|TIME|CPU|PERIOD</code>). <code>perf report -D</code> dumps every raw record.</p>
<p>What a sample means depends on the event. <code>cache-misses</code> is a generic alias the kernel maps to a model-specific event, on Intel cores last-level cache misses (<code>LONGEST_LAT_CACHE.MISS</code>). Each sample then says: "the Nth LLC miss since the previous sample happened at or shortly before this IP, in this thread, at this time". It doesn't say which load missed or what address it went to, and the event also counts misses from hardware prefetches. For the load and the address, use a precise memory event with <code>-d</code> (<code>perf record -e mem_load_retired.l3_miss:pp -d</code>) or <a href="#/prof-precise/mem"><code>perf mem</code></a>.</p>
<details class="deep"><summary>Under the hood: records that aren't samples</summary>
<p><code>perf.data</code> also holds records the kernel writes when something happens, not when a counter overflows:</p>
<ul>
<li><strong><code>MMAP</code></strong> (<code>MMAP2</code> in current kernels): a file was mapped, with its path, address range, file offset, and a build ID. This is how a raw IP like <code>0x7f3a1c42d1e0</code> becomes "<code>memcpy</code> in <code>libc.so.6</code>".</li>
<li><strong><code>COMM</code></strong>: a thread's name, set at <code>exec</code> or by <code>prctl</code>, which <code>--comm</code> filters on.</li>
<li><strong><code>FORK</code></strong> and <strong><code>EXIT</code></strong>: thread lifetimes, so samples can be matched to the right process's mappings.</li>
<li>Bookkeeping such as <code>LOST</code> (samples dropped because the ring buffer was full) and <code>THROTTLE</code> (the kernel lowered the sample rate).</li>
</ul>
<p>When perf attaches to a process that's already running, the tool first reads <code>/proc/&lt;pid&gt;/maps</code> and writes synthesized <code>MMAP</code> and <code>COMM</code> records for what was already there. <code>perf report</code> replays all of these in time order to know what was mapped where when each sample was taken. That's why copying only the <code>perf.data</code> to another machine shows hex addresses unless the binaries come along (<code>perf archive</code> packs them).</p>
</details>

<h3 id="sec-report">Reading Perf Report</h3>
<p><code>perf report</code> opens an interactive list sorted by Overhead, each function's share of the total sample period. A sample stands for one period of the event (that many cycles, or that many misses), so perf weights it by its period instead of counting it once. With <code>-c</code> every period is the same, and the share of period equals the share of samples. In <code>-F</code> mode the kernel keeps changing the period (see <a href="#/prof-record/contents">what a sample contains</a>), so the two shares differ: a sample taken while the period was long counts for more.</p>
<p>With call chains (<code>-g</code>), Overhead comes in two columns. Without them there are no stacks to charge, so there's only one column, which is Self.</p>
<ul>
<li><strong>Self</strong>: the sum of the periods of the samples whose leaf is the function (the IP was in its own code), divided by the total period. This is where the CPU actually spent its time. Every sample has exactly one leaf, so Self over all entries sums to 100%.</li>
<li><strong>Children</strong>: a sample's period is charged to every function on its call stack, so this column is inclusive: the function's own time plus everything called beneath it. The name is misleading, since it isn't "callees only". One sample counts once for each function on its stack, so the column sums to well over 100%, and <code>main</code> sits near 100%. This tells you which subtree to look at, not which code to change.</li>
</ul>
<p>A recursive function can appear on one stack several times, but perf charges it at most once per sample, so no entry exceeds 100%.</p>
<p>A worked example: <code>main</code> calls <code>bar</code>, and <code>bar</code> calls <code>foo</code>. One sample taken while the IP is in <code>foo</code> has this stack, drawn leaf on top:</p>
<pre><code>foo                  &lt;- leaf: charged to Self and Children
bar                  &lt;- Children only
main                 &lt;- Children only
__libc_start_main    &lt;- Children only</code></pre>
<p>With a fixed period, 60% of the samples land in <code>foo</code> and 40% in <code>bar</code>'s own code:</p>
<table>
<tr><th>Function</th><th>Self</th><th>Children</th><th>Why</th></tr>
<tr><td><code>foo</code></td><td>60%</td><td>60%</td><td>A leaf with no callees, so inclusive equals self</td></tr>
<tr><td><code>bar</code></td><td>40%</td><td>100%</td><td>Its own 40% plus <code>foo</code>'s 60%</td></tr>
<tr><td><code>main</code></td><td>0%</td><td>100%</td><td>Never the leaf, but on every stack</td></tr>
<tr><td><code>__libc_start_main</code></td><td>0%</td><td>100%</td><td>Same as <code>main</code></td></tr>
</table>
<p>Self sums to 100%. Children sums to 360%: the samples in <code>foo</code> have four functions on the stack and count four times, the ones in <code>bar</code> count three times, and 0.6 × 4 + 0.4 × 3 = 3.6.</p>
<p>How to use the two columns:</p>
<ul>
<li><strong>High Self</strong> means the function's own code is hot. Annotate it.</li>
<li><strong>High Children with low Self</strong> means a driver or dispatcher. Expand it and follow the biggest child.</li>
<li><strong>Sorting by Children</strong> is a top-down walk from the entry point.</li>
<li><strong>Sorting by Self</strong> (<code>--no-children</code>) is the classic flat profile of where to change code.</li>
</ul>
<p>Since perf 3.16, when the file has call chains, <code>perf report</code> and <code>perf top</code> show both columns and sort by Children. That's why <code>main</code> and <code>__libc_start_main</code> sit at the top of a default report.</p>
<details class="deep"><summary>Under the hood: how one sample is charged to its stack</summary>
<p><code>perf report</code> walks each sample's call chain from the leaf up (the cumulative-entry iterator in <code>tools/perf/util/hist.c</code>). The leaf gets a Self entry and a Children entry, and each caller above it gets a Children entry, all weighted by the sample's period. The iterator keeps a small cache of the entries it has already charged for the current sample. Before charging a caller, it compares it against that cache, and if the same function is already there (the source comment names recursion and cycles in the chain), it skips it. So a function that appears three times on one stack gets that sample's period once, and its Children share stays at or below 100%.</p>
</details>
<p>Useful options:</p>
<ul>
<li><code>--no-children</code> drops the Children column and sorts by Self, for one run. To make that the default, set <code>report.children = false</code> and <code>top.children = false</code> in <code>~/.perfconfig</code>, or run <code>perf config report.children=false</code>.</li>
<li><code>--sort dso,sym</code> groups by library first, which quickly shows time in libc, libm, or the kernel.</li>
<li><code>--stdio</code> prints text instead of the interactive interface, for logs and diffs.</li>
<li><code>--comm sim</code> and <code>--tid</code> filter by process name or thread.</li>
<li>In the interactive view, <kbd>Enter</kbd> on a function expands its callers or callees, and <kbd>a</kbd> annotates it.</li>
</ul>

<h3 id="sec-annotate">Down to the Instruction</h3>
<p><code>perf annotate</code> disassembles a function and puts the share of its samples next to each instruction.</p>
<pre><code>$ perf annotate --stdio -M intel Core::tick        # one function, as text
$ perf annotate --stdio -d sim -M intel --asm-raw  # every sampled function in sim, with raw bytes</code></pre>
<ul>
<li><code>perf annotate &lt;symbol&gt;</code> annotates that one function. With no symbol it annotates every function that has samples.</li>
<li><code>-d</code> / <code>--dsos sim,libc.so.6</code> limits the output to the named binaries (DSOs). Despite the letter, it has nothing to do with debug info.</li>
<li><code>--stdio</code> prints text instead of the interactive view, the same one <kbd>a</kbd> opens from <code>perf report</code>.</li>
<li><code>-M intel</code> switches from AT&amp;T to Intel syntax, and <code>--asm-raw</code> adds each instruction's bytes.</li>
</ul>
<p><strong>Reading the output.</strong> Here is <code>while (count &lt; 1000000000u) count++;</code> as an unoptimized build spells it out, with <code>count</code> in a stack slot. It was sampled on an Intel Core i7-8565U (a Skylake core) under WSL2, with <code>perf record -e cycles:u -c 1000003</code> (perf 7.0), and shown with <code>perf annotate --stdio --asm-raw main</code>, in perf's default AT&amp;T syntax (source operand first, destination last):</p>
<pre class="listing"><code> Percent | Source code &amp; Disassembly of loop for cycles:u (5200 samples, percent: local period)
 19.52 : 1144: 8b 45 fc        mov  -0x4(%rbp),%eax
  0.06 : 1147: 83 c0 01        add  $0x1,%eax
  0.10 : 114a: 89 45 fc        mov  %eax,-0x4(%rbp)
 38.88 : 114d: 8b 45 fc        mov  -0x4(%rbp),%eax
 41.44 : 1150: 3d 00 ca 9a 3b  cmp  $0x3b9aca00,%eax
  0.00 : 1155: 72 ed           jb   1144 &lt;main+0x1b&gt;</code></pre>
<ul>
<li>Each row shows the percent, the address, the raw bytes (with <code>--asm-raw</code>), and the instruction.</li>
<li>The percent is the instruction's share of <em>that function's</em> samples, not of the whole run (the header says <code>percent: local period</code>). To get a share of the run, multiply by the function's Self from <code>perf report</code>. For example, a row at 41.44% in a function with 40% Self is 0.4144 × 40% ≈ 16.6% of the run. <code>--percent-type global-period</code> prints that directly.</li>
</ul>
<p><strong>Debug info.</strong> Build with <code>-g</code> (or <code>-ggdb</code>) and <code>perf annotate</code> prints each source line above the instructions generated for it. Debug info only adds DWARF sections to the binary and doesn't change the generated code, so it is safe to keep in the build you profile. At <code>-O2</code> the compiler schedules, hoists, and interleaves, so one source line's instructions can be scattered across the loop and its text appears above several separate fragments. Read the hot instruction first and the source line second.</p>
<p><strong>Kernel functions.</strong> <code>perf annotate -k &lt;vmlinux&gt; &lt;symbol&gt;</code> needs an uncompressed <code>vmlinux</code> with debug symbols. perf can't read the compressed <code>/boot/vmlinuz</code> the machine boots from. <code>vmlinux</code> usually comes from the distribution's kernel debug-info package, such as <code>linux-image-$(uname -r)-dbgsym</code> on Ubuntu (installed as <code>/usr/lib/debug/boot/vmlinux-$(uname -r)</code>) or <code>kernel-debuginfo</code> on Fedora. perf looks in those install paths by itself, so <code>-k</code> is needed only for a <code>vmlinux</code> kept elsewhere, such as one from a kernel you built. Kernel symbols also need the <a href="#/prof-record/symbols">permissions</a> below.</p>
<p>Two things to remember when reading it:</p>
<ul>
<li>With ordinary sampling, the sample's IP is the next instruction to retire when the interrupt is taken, so the hot instruction is often the one <em>after</em> the expensive one: a load that missed DRAM shows little, and the instruction after it shows a lot (worked through in <a href="#/prof-record/annotate-example">the pointer-chase example</a>, and for two loads that share a missing line in <a href="#/prof-record/annotate-two-loads">the two-loads example</a>). After a short stall the stalled instruction can keep the sample itself, as the loads in the listing above do (the box below explains it). Use a precise event to pin it down (see <a href="#/prof-precise/precise">precise modifiers</a>).</li>
<li>Look for the signatures the <a href="#/r/stall">stall pages</a> describe: spills and reloads to the stack in a hot loop, a divide on the critical path, a chain of pointer loads.</li>
</ul>
<details class="deep"><summary>Under the hood: why the compare is the hot instruction</summary>
<p><strong>The loop.</strong> Each iteration loads <code>count</code>, adds 1, stores it back, reloads it for the test, compares, and branches. (GCC at <code>-O0</code> folds the add and the compare into memory operands, <code>addl $0x1,-0x4(%rbp)</code> and <code>cmpl $0x3b9ac9ff,-0x4(%rbp)</code> with a <code>jbe</code>, which hides the same chain inside fewer rows. The measured loop was written in inline assembly so that each step is its own row.)</p>
<p><strong>A dependency chain through memory.</strong> The reload asks for an address the store has just written. The store's data is still in the store buffer, not yet in L1, so the reload gets it by store-to-load forwarding, which takes about 4 to 5 cycles on Skylake. The next iteration's first load forwards from the same store, its add feeds the next store, and the reload after that waits on that store again. So the loop carries a chain store → load → add → store, and each iteration costs about one forwarding latency plus the add. The profile's 5200 samples × 1,000,003 cycles each ≈ 5.2 × 10<sup>9</sup> cycles, and <code>perf stat -e cycles:u</code> on another run counted 5,117,578,384 cycles, so about 5.1 to 5.2 cycles for each of the 10<sup>9</sup> iterations, where a 4-wide core could retire the 6 instructions in 1.5.</p>
<p><strong>Where the samples land.</strong> The sample's IP is the next instruction to retire when the interrupt is taken (see <a href="#/prof-precise/skid">skid</a>). The stalled instructions are the two loads, each waiting about 5 cycles for forwarded data. That stall is short, so the interrupt often arrives while a load still sits at the head of the ROB, and the load keeps the sample itself: 19.52% on the first load and 38.88% on the reload. The cmp is the reload's victim and gets the largest share, 41.44%. It waits for the reload's value, and an interrupt recognized just after the reload retires lands on it, the skid case. The add, the store, and the jb finish right behind their producers and retire in the same burst, so they almost never get a sample. The exact split depends on the microarchitecture and, here, on Hyper-V, which delivers the interrupt to the WSL2 guest.</p>
<p><strong>Takeaway.</strong> Nothing about the compare is slow. The hot instruction is often a victim, so look upstream for its producer: the cmp needs the reload, the reload needs the store, the store needs the add and the previous load. Here the fix is to keep <code>count</code> in a register, which any optimization level does (and <code>-O2</code> deletes this loop outright, since its result is never used). In real code, a <a href="#/prof-precise/precise">precise event</a> confirms which instruction caused the event.</p>
</details>

<h3 id="sec-annotate-example">Worked Example: A Pointer Chase</h3>
<p>Here is the "look upstream" rule on a loop where it decides everything: a function that walks a linked list far larger than the caches, profiled with plain <code>cycles</code>.</p>
<ul>
<li><strong>Machine:</strong> a Skylake-SP server with a 38.5 MB shared L3, 64 B cache lines, and 4 KiB pages.</li>
<li><strong>Data:</strong> a simulator's free list of 2<sup>26</sup> nodes, 16 B each, linked in random order (1 GiB in all).</li>
<li><strong>Recording:</strong> <code>perf record -e cycles ./sim</code> (default <code>-F 4000</code>), then <code>perf annotate count_free</code>.</li>
<li><strong>Source:</strong></li>
</ul>
<pre><code>struct node {
    struct node *next;   /* offset 0 */
    long data;           /* offset 8 */
};                       /* 16 bytes */

int count_free(struct node *n) {
    int count = 0;
    for (; n; n = n-&gt;next)
        count++;
    return count;
}</code></pre>
<p>Built with <code>-O2 -g</code>, so perf prints each source line above its instructions. The <code>#</code> comments are added here:</p>
<pre class="listing"><code> Percent |      Source code &amp; Disassembly of sim for cycles
         :      int count_free(struct node *n) {
         :          int count = 0;
    0.02 :  401110:   xor    %eax,%eax          # count = 0
         :          for (; n; n = n-&gt;next)
    0.01 :  401112:   test   %rdi,%rdi          # ZF=1 if n == NULL
    0.00 :  401115:   je     40112b             # empty list: skip to return
    0.00 :  401117:   nopw   0x0(%rax,%rax,1)   # padding: the loop starts on a 16 B boundary
    1.87 :  401120:   mov    (%rdi),%rdi        # n = n-&gt;next: load 8 B from n + 0
         :              count++;
   93.41 :  401123:   add    $0x1,%eax          # count++
    4.69 :  401126:   test   %rdi,%rdi          # ZF=1 if the new n is NULL
    0.00 :  401129:   jne    401120             # loop while n != NULL
         :          return count;
    0.00 :  40112b:   retq                      # result in %eax</code></pre>
<details class="deep"><summary>Reading the instructions in this listing</summary>
<ol>
<li><strong>AT&amp;T syntax.</strong> The source comes first and the destination last. Registers take <code>%</code>, immediates take <code>$</code>, and <code>disp(base)</code> is the memory at base + disp. <code>perf annotate -M intel</code> prints Intel syntax instead (see <a href="#/isa-x86/syntax">reading the syntax</a>).</li>
<li><strong>Registers.</strong> rax, eax, ax, and al are one register at 64, 32, 16, and 8 bits, and writing eax zeroes the upper 32 bits of rax. Under the System V ABI, rdi holds the first argument (<code>n</code>) and eax the <code>int</code> return value (<code>count</code>), so the compiler keeps <code>count</code> in eax for the whole loop (see <a href="#/isa-x86/regs">registers and operand sizes</a> and <a href="#/c-hood/abi">the x86-64 ABI</a>).</li>
<li><strong>How we know <code>int</code> is 32 bits.</strong> x86-64 Linux is LP64: <code>int</code> is 32 bits, and <code>long</code> and pointers are 64. That's why <code>count</code> is in %eax while <code>n</code> is in %rdi (see <a href="#/c-widths/models">data models</a>).</li>
<li><strong><code>xor %eax,%eax</code></strong> sets <code>count = 0</code>. It's 2 bytes against 5 for <code>mov $0,%eax</code>, and it's a zeroing idiom: rename sees that the result doesn't depend on eax's old value, so it breaks the dependency and needs no execution unit (see <a href="#/isa-x86/idioms">idioms the core recognizes</a>).</li>
<li><strong><code>test a,b</code></strong> computes a AND b, sets the flags, and discards the result, the AND counterpart of <code>cmp</code>. <code>test %rdi,%rdi</code> sets ZF=1 exactly when <code>n == NULL</code>. A <code>test</code> followed by a conditional jump macro-fuses into one µop (see <a href="#/isa-x86/alu">arithmetic, logic, and flags</a>).</li>
<li><strong><code>je</code> and <code>jne</code></strong> jump if ZF=1 and if ZF=0 (they are the same instructions as <code>jz</code> and <code>jnz</code>). The <code>for</code> loop became a guarded do-while: one <code>test</code>/<code>je</code> before the loop skips it for an empty list, and a <code>test</code>/<code>jne</code> at the bottom of each iteration loops back (see <a href="#/isa-x86/ctrl">branches, calls, and returns</a>).</li>
<li><strong><code>mov (%rdi),%rdi</code> is <code>n = n-&gt;next</code>.</strong> A struct's address is the address of its first member, and <code>next</code> is at offset 0, so <code>(%rdi)</code>, the same as <code>0(%rdi)</code>, loads it, and the result overwrites <code>n</code>. If <code>next</code> were at offset 8, the operand would be <code>0x8(%rdi)</code> (see <a href="#/c-hood/structs">struct layout</a>).</li>
</ol>
</details>
<p>The question: the <code>add</code> touches no memory, yet it holds 93.41% of the samples. Which instruction is the CPU really waiting on, and why do the samples land on the <code>add</code>?</p>
<ol class="steps">
<li><strong>Read the numbers.</strong> The percentages are local and period-weighted (see <a href="#/prof-record/annotate">reading the output</a> above). So the 93.41% says that 93.41% of the cycles sampled in <code>count_free</code> had their IP at 401123. That's where the IP was when the interrupt was taken, which isn't necessarily where the cost is.</li>
<li><strong>Rule out the hot instruction.</strong> <code>add $0x1,%eax</code> is a 1-cycle register operation that touches no memory. It can't cost 93% of the loop's time by itself, so it's a victim. Look upstream.</li>
<li><strong>Find the expensive instruction.</strong> The only instruction in the loop that touches memory is <code>mov (%rdi),%rdi</code>, the <code>n-&gt;next</code> load, right above the <code>add</code>.</li>
<li><strong>Why it's slow every time.</strong> The list is about 27 times the size of the L3 (Intel's MB here is binary, so 1 GiB is 1024 MB), and its order is random. Nearly every load misses all the caches and goes to DRAM, about 80 to 100 ns, or a few hundred cycles, and the prefetchers find no pattern to follow.
<div class="math chain"><span>\(\displaystyle \frac{\text{list}}{\text{L3}} = \frac{2^{26}\ \text{nodes} \times \frac{16\ \text{B}}{1\ \text{node}}}{38.5\ \text{MB}} \)</span><span>\(\displaystyle = \frac{1024\ \text{MB}}{38.5\ \text{MB}} \)</span><span>\(\displaystyle \approx \mathbf{26.6} \)</span></div>
The load also misses the TLB. The list spans 262,144 pages, and Skylake's 1,536-entry second-level TLB (STLB) covers only 6 MiB of them:
<div class="math chain"><span>\(\displaystyle \text{pages} = \frac{2^{30}\ \text{B}}{\frac{2^{12}\ \text{B}}{1\ \text{page}}} \)</span><span>\(\displaystyle = 2^{18}\ \text{pages} \)</span><span>\(\displaystyle = \mathbf{262{,}144}\ \textbf{pages} \)</span></div>
<div class="math chain"><span>\(\displaystyle \text{STLB reach} = 1536\ \text{entries} \times \frac{4\ \text{KiB}}{1\ \text{entry}} \)</span><span>\(\displaystyle = 6144\ \text{KiB} \)</span><span>\(\displaystyle = \mathbf{6}\ \textbf{MiB} \)</span></div>
<div class="math chain"><span>\(\displaystyle P(\text{STLB miss}) = 1 - \frac{1536\ \text{pages}}{262{,}144\ \text{pages}} \)</span><span>\(\displaystyle \approx \mathbf{0.994} \)</span></div>
So almost every load needs a page walk too. The walk reads page-table entries (8 B per page, 2 MiB for the whole list), which usually hit in the caches, so it adds tens of cycles rather than a second trip to DRAM.</li>
<li><strong>Why the misses don't overlap.</strong> Each load's address is the previous load's result: <code>mov (%rdi),%rdi</code> reads %rdi and writes %rdi. The next load can't issue until this one's data arrives, so only one miss is ever in flight, however large the ROB is and however many fill buffers there are. There's no memory-level parallelism, and each node costs about one full memory latency. At 90 ns per node, one call takes:
<div class="math chain"><span>\(\displaystyle T = 2^{26}\ \text{nodes} \times \frac{90\ \text{ns}}{1\ \text{node}} \)</span><span>\(\displaystyle \approx \mathbf{6.0}\ \textbf{s} \)</span></div>
The loop moves one 64 B line per node. Six channels of DDR4-2666 could supply about 128 GB/s, but the loop uses well under 1% of it:
<div class="math chain"><span>\(\displaystyle \text{bandwidth used} = \frac{64\ \text{B}}{90\ \text{ns}} \)</span><span>\(\displaystyle \approx \mathbf{0.71}\ \textbf{GB/s} \)</span></div>
It's latency-bound, not bandwidth-bound.</li>
<li><strong>Why the samples land on the <code>add</code>.</strong> Four things happen in order:
<ul>
<li><strong>The overflow falls on a random cycle.</strong> In <code>-F</code> mode the kernel keeps adjusting the period (see <a href="#/prof-record/contents">what a sample contains</a>), so the overflow lands on an essentially random cycle. The chance it falls during a stall is the fraction of cycles spent stalled, about 93%.
<div class="math chain"><span>\(\displaystyle \text{period} \approx \frac{3 \times 10^{9}\ \text{cycles}}{1\ \text{s}} \times \frac{1\ \text{s}}{4000\ \text{samples}} \)</span><span>\(\displaystyle = \mathbf{750{,}000}\ \frac{\textbf{cycles}}{\textbf{sample}} \)</span></div></li>
<li><strong>The load holds the head of the ROB.</strong> During the stall the load sits at the ROB head. The <code>add</code> behind it has already executed, since it needs only the previous <code>count</code>, but it can't retire, because retirement is in order. The <code>test</code> and <code>jne</code> need the new <code>n</code>, so they wait for the load's data too.</li>
<li><strong>The interrupt waits for a retirement boundary.</strong> The overflow is signaled to the local APIC, which raises the interrupt. The core takes an interrupt only at a boundary between retired instructions, and it saves the next instruction to retire as the IP. Nothing retires during the stall, so the interrupt waits.</li>
<li><strong>The next boundary is before the <code>add</code>.</strong> When the data arrives, the load retires, and the next boundary is right before the <code>add</code>, so the <code>add</code>'s address is saved. The <code>add</code> doesn't use the load's result. It's just next in program order.</li>
</ul>
This is <a href="#/prof-precise/skid">skid</a> at its smallest, one instruction.</li>
<li><strong>The small numbers.</strong> The fused <code>test</code>/<code>jne</code> needs the loaded <code>n</code>, so it executes a cycle or so after the data arrives. An interrupt recognized in that window, after the <code>add</code> has retired, lands on the fused pair, which retires as one µop and so is reported at the <code>test</code>'s address: 4.69% on the <code>test</code> and nothing on the <code>jne</code>. The <code>mov</code>'s 1.87% comes from overflows in the few cycles of each iteration that aren't stalled, when the load is next to retire.</li>
<li><strong>Conclusion.</strong> The cost is the pointer-chasing load at 401120: one serialized DRAM miss per node, usually with a TLB miss on top. The <code>add</code> at 401123 is its victim, and making the <code>add</code> faster would change nothing.</li>
<li><strong>Confirm it.</strong> Count first, then move the samples onto the load with a precise event (see <a href="#/prof-precise/precise">precise modifiers</a>), then measure the latency and where the data came from (see <a href="#/prof-precise/mem">perf mem</a>):
<pre><code>$ perf stat -e cycles,instructions,LLC-load-misses,dTLB-load-misses ./sim
$ perf record -e mem_load_retired.l3_miss:pp ./sim
$ perf annotate count_free
$ perf mem record ./sim
$ perf mem report</code></pre>
<ul>
<li><code>perf stat</code> should show about one LLC miss and close to one dTLB miss per node, and an IPC on the order of 0.01 to 0.02. The loop runs 4 instructions per node, so at 90 ns and 3 GHz:
<div class="math chain"><span>\(\displaystyle \text{IPC} \approx \frac{4\ \text{instructions}}{90\ \text{ns} \times \frac{3\ \text{cycles}}{1\ \text{ns}}} \)</span><span>\(\displaystyle = \frac{4\ \text{instructions}}{270\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{0.015}\ \frac{\textbf{instructions}}{\textbf{cycle}} \)</span></div></li>
<li>With the precise event, <code>perf annotate</code> moves the samples from the <code>add</code> onto the <code>mov</code>.</li>
<li><code>perf mem report</code> shows the load with a latency of hundreds of cycles and a DRAM data source.</li>
</ul></li>
<li><strong>Fix it.</strong> Attack the chain, then the layout, then the TLB:
<ul>
<li><strong>Avoid the chain.</strong> Keep a <code>free_count</code> that insert and remove update, so counting is O(1) and never walks the list.</li>
<li><strong>Make the layout friendlier.</strong> Keep free nodes in an array or stack of indices, or allocate them from a contiguous pool so list order roughly follows address order. Then the prefetchers can follow the stream and several misses can be outstanding at once.</li>
<li><strong>Remove the TLB misses</strong> with 2 MiB huge pages. The list then fits in 512 pages, well inside the STLB's 1,536 entries:
<div class="math chain"><span>\(\displaystyle \text{pages} = \frac{2^{30}\ \text{B}}{\frac{2^{21}\ \text{B}}{1\ \text{page}}} \)</span><span>\(\displaystyle = \mathbf{512}\ \textbf{pages} \)</span></div></li>
</ul></li>
</ol>

<h3 id="sec-annotate-two-loads">Worked Example: Two Loads, One Missing Line</h3>
<p>The same rule with a harder trap: here the hot instruction is itself a load from the missing line, so it looks guilty. The <a href="#/prof-record/annotate-example">pointer-chase example</a> above already covers period weighting, why a random list misses on every node, why a chained walk can't overlap its misses, and why the sample lands one instruction late. The steps below refer back to it and spend their time on what's new: two loads that share one cache line.</p>
<ul>
<li><strong>Machine:</strong> an Intel Xeon Platinum 8380 (Ice Lake-SP) with a 60 MB shared L3, a 48 KB L1D and a 1.25 MB L2 per core, and 64 B cache lines.</li>
<li><strong>Data:</strong> a simulator's list of 2<sup>25</sup> pending requests, 32 B nodes aligned to 32 B (so a node never crosses a line), linked in random order (1 GiB in all).</li>
<li><strong>Recording:</strong> <code>perf record -e cycles ./sim</code> (default <code>-F 4000</code>, non-precise), then <code>perf annotate --stdio sum_vals</code> (the box at the end explains the options).</li>
<li><strong>Source:</strong></li>
</ul>
<pre><code>struct req {
    struct req *next;   /* offset 0 */
    long val;           /* offset 8 */
    long addr;          /* offset 16 */
    long tag;           /* offset 24 */
};                      /* 32 bytes */

long sum_vals(struct req *n) {
    long sum = 0;
    while (n) {
        sum += n-&gt;val;
        n = n-&gt;next;
    }
    return sum;
}</code></pre>
<p>Built with <code>-O2 -g</code>, so perf prints each source line above its instructions. The <code>#</code> comments are added here:</p>
<pre class="listing"><code> Percent |      Source code &amp; Disassembly of sim for cycles
         :      long sum_vals(struct req *n) {
         :          long sum = 0;
    0.01 :  401140:   xor    %eax,%eax          # sum = 0
         :          while (n) {
    0.00 :  401142:   test   %rdi,%rdi          # ZF=1 if n == NULL
    0.00 :  401145:   je     40115c             # empty list: skip to return
    0.00 :  401147:   nopw   0x0(%rax,%rax,1)   # 9 B pad: the loop starts on a 16 B boundary
         :              sum += n-&gt;val;
    4.11 :  401150:   add    0x8(%rdi),%rax     # load 8 B from n + 8 (n-&gt;val), add into sum
         :              n = n-&gt;next;
   88.67 :  401154:   mov    (%rdi),%rdi        # n = n-&gt;next: load 8 B from n + 0
         :          while (n) {
    4.35 :  401157:   test   %rdi,%rdi          # ZF=1 if the new n is NULL
    2.86 :  40115a:   jne    401150             # loop while n != NULL
         :          return sum;
    0.00 :  40115c:   retq                      # result in %rax</code></pre>
<p>The syntax is explained in the <a href="#/prof-record/annotate-example">pointer-chase example</a>'s instruction box. The one new form is <code>add 0x8(%rdi),%rax</code>, a load and an add in one instruction: it reads 8 B at <code>n + 8</code> and adds them into <code>sum</code>, which lives in %rax because it's a <code>long</code>.</p>
<p>The question: the <code>n-&gt;next</code> load holds 88.67% of the samples, and the <code>n-&gt;val</code> load only 4.11%. Is the <code>next</code> load really the slow one?</p>
<ol class="steps">
<li><strong>Read the numbers.</strong> As in the pointer chase, the percentages are local and period-weighted (see <a href="#/prof-record/annotate">reading the output</a>). So 88.67% of the cycles sampled in <code>sum_vals</code> had their IP at 401154, the <code>mov</code>. That's where the IP was when the interrupt was taken, not necessarily where the cost is.</li>
<li><strong>Why every node misses.</strong> The list is about 17 times the L3 (Intel's MB is binary here, so 1 GiB is 1024 MB), and its order is random, so as in the <a href="#/prof-record/annotate-example">pointer chase</a> nearly every node is a DRAM miss, about 100 ns on this machine. Two nodes share each line, but in random order the neighbor is rarely visited while the line is still cached.
<div class="math chain"><span>\(\displaystyle \frac{\text{list}}{\text{L3}} = \frac{2^{25}\ \text{nodes} \times \frac{32\ \text{B}}{1\ \text{node}}}{60\ \text{MB}} \)</span><span>\(\displaystyle = \frac{1024\ \text{MB}}{60\ \text{MB}} \)</span><span>\(\displaystyle \approx \mathbf{17.1} \)</span></div>
With 4 KB pages each node also needs a page walk. The list spans 262,144 pages, and Ice Lake's second-level TLB (STLB) holds 2048 entries:
<div class="math chain"><span>\(\displaystyle \text{pages} = \frac{2^{30}\ \text{B}}{\frac{2^{12}\ \text{B}}{1\ \text{page}}} \)</span><span>\(\displaystyle = \mathbf{262{,}144}\ \textbf{pages} \)</span></div>
<div class="math chain"><span>\(\displaystyle P(\text{STLB miss}) = 1 - \frac{2048\ \text{pages}}{262{,}144\ \text{pages}} \)</span><span>\(\displaystyle \approx \mathbf{0.992} \)</span></div>
With 2 MB pages the list fits in 512 pages, well inside the STLB.</li>
<li><strong>Two loads, one line.</strong> Both loads take their address from the same %rdi: the <code>add</code> reads <code>n + 8</code> and the <code>mov</code> reads <code>n + 0</code>. A node is 32 B aligned, so both bytes sit in the same 64 B line. Neither load depends on the other, and both become ready the moment %rdi arrives. The scheduler usually picks the older one first, so the <code>add</code>'s load issues, misses the L1D, and allocates an L1D fill buffer for the line. The <code>mov</code>'s load comes a cycle or so later, finds that line already pending, and merges into the same fill buffer instead of sending a second request. One fill from DRAM serves both loads.</li>
<li><strong>Why the misses don't overlap.</strong> As in the <a href="#/prof-record/annotate-example">pointer chase</a>, node k+1's address is node k's data: the <code>mov</code> writes %rdi, and both loads of the next iteration read it. So only one miss is in flight, and each node costs one full DRAM latency. At 100 ns per node, one call takes:
<div class="math chain"><span>\(\displaystyle T = 2^{25}\ \text{nodes} \times \frac{100\ \text{ns}}{1\ \text{node}} \)</span><span>\(\displaystyle \approx \mathbf{3.4}\ \textbf{s} \)</span></div>
It's latency-bound. The second load on the line adds nothing to that, since it rides on the first one's fill.</li>
<li><strong>Who holds the head of the ROB.</strong> Retirement is in order. The <code>add</code> is the oldest instruction of the iteration and its load is the one that missed, so it sits at the ROB head for the whole miss. The <code>mov</code>'s load waits on the same fill buffer, and the <code>test</code> and <code>jne</code> wait on the <code>mov</code>'s new %rdi.</li>
<li><strong>Why the samples land on the <code>mov</code>.</strong> This is the same mechanism as in the <a href="#/prof-record/annotate-example">pointer chase</a>: with non-precise sampling the interrupt is taken at a retirement boundary, and the saved IP is the next instruction to retire. When the fill arrives the <code>add</code> retires, and the next instruction to retire is the <code>mov</code>, so 401154 is saved. The 88.67% on the <code>mov</code> is the <code>add</code>'s stall. The <code>mov</code> itself gets its data from the same fill and retires about a cycle later.
<p>The difference from the pointer chase is how convincing the victim looks. There it was a register <code>add</code> that plainly couldn't be slow. Here it's a load of the next pointer in a random list, exactly what a DRAM miss is expected to look like. Reading the listing as "the <code>next</code> load misses and the <code>val</code> load hits" gets the line right and the instruction wrong.</p></li>
<li><strong>The other 11%.</strong> The <code>add</code>, <code>test</code>, and <code>jne</code> share 4.11% + 4.35% + 2.86% = 11.32%. Most of it is skid spread: interrupt delivery takes a variable number of cycles (see <a href="#/prof-precise/skid">skid</a>), and the instructions behind the <code>add</code> retire in a quick burst once the data arrives, so some samples land 2 to 4 instructions past the stalled one, on the <code>test</code>, the <code>jne</code>, or the next iteration's <code>add</code>. A small part is the few unstalled cycles in each iteration. It's not a second bottleneck: nothing in those instructions can cost cycles while the line is in flight.</li>
<li><strong>Confirm it.</strong> Count first, then sample on precise events for the miss and for the merge:
<pre><code>$ perf stat -e cycles,instructions,LLC-load-misses,dTLB-load-misses ./sim
$ perf record -e mem_load_retired.l3_miss:pp ./sim
$ perf annotate --stdio sum_vals
$ perf record -e mem_load_retired.fb_hit:pp ./sim
$ perf annotate --stdio sum_vals</code></pre>
<ul>
<li><code>perf stat</code> should show an IPC far below 1, about one LLC miss per node, and with 4 KB pages about one dTLB miss per node. The loop runs 4 instructions per node, so at 100 ns and the 8380's 3.0 GHz all-core turbo:
<div class="math chain"><span>\(\displaystyle \text{IPC} \approx \frac{4\ \text{instructions}}{100\ \text{ns} \times \frac{3.0\ \text{cycles}}{1\ \text{ns}}} \)</span><span>\(\displaystyle = \frac{4\ \text{instructions}}{300\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{0.013}\ \frac{\textbf{instructions}}{\textbf{cycle}} \)</span></div>
Counted per load, the merged second load halves the miss rate:
<div class="math chain"><span>\(\displaystyle \frac{\text{LLC misses}}{\text{load}} \approx \frac{1\ \text{miss}}{1\ \text{node}} \times \frac{1\ \text{node}}{2\ \text{loads}} \)</span><span>\(\displaystyle = \mathbf{0.5}\ \frac{\textbf{misses}}{\textbf{load}} \)</span></div></li>
<li><code>mem_load_retired.l3_miss:pp</code> puts its samples on the <code>add</code> at 401150. PEBS records the IP of the load that missed, not the next instruction to retire.</li>
<li><code>mem_load_retired.fb_hit:pp</code> puts its samples on the <code>mov</code> at 401154, the load that merged into the pending fill.</li>
</ul></li>
<li><strong>Fix it.</strong> The <a href="#/prof-record/annotate-example">pointer chase</a>'s fixes apply, adjusted for a sum:
<ul>
<li><strong>Avoid the walk.</strong> Keep a running sum that insert and remove update, so reading it is O(1).</li>
<li><strong>Walk in address order.</strong> A sum doesn't depend on list order. Allocate the nodes from a contiguous pool and sum the pool in address order, and the prefetchers stream it.</li>
<li><strong>Huge pages</strong> remove the page walks but not the chain of DRAM latencies.</li>
<li><strong>Several independent lists</strong> walked interleaved, k of them, give up to k misses in flight.</li>
</ul></li>
</ol>
<p><strong>Takeaway.</strong> When two loads hit the same missing line, the older one owns the stall, and with non-precise sampling the hot line in annotate is the instruction after it.</p>
<details class="deep"><summary>Reading the perf options in this example</summary>
<ul>
<li><strong><code>-e</code></strong> selects the event perf samples on. <code>-e cycles</code> takes a sample every N core cycles, with N set by the default <code>-F 4000</code>. With no <code>:p</code> or <code>:P</code> modifier the sampling is non-precise and has <a href="#/prof-precise/skid">skid</a>. Plain <code>perf record</code> with no <code>-e</code> defaults to <code>cycles:P</code>, which is precise (see <a href="#/prof-precise/precise">precise modifiers</a>).</li>
<li><strong><code>--stdio</code></strong> prints the annotate output as plain text instead of the interactive interface. The trailing argument, <code>sum_vals</code>, is the symbol to annotate, which is why the percentages are local to that function.</li>
</ul>
</details>

<h3 id="sec-annotate-overlap">Worked Example: Overlapping Misses in a Table Lookup</h3>
<p>The two examples above each had one chain of misses, so only one miss was ever in flight. Here every lookup is still two dependent misses, but the lookups are independent of each other, so the core can overlap many of them. The <a href="#/prof-record/annotate-example">pointer chase</a> covers period weighting and why a sample lands one instruction late, and the <a href="#/prof-record/annotate-two-loads">two-loads example</a> covers loads merging into one fill buffer. The steps below refer back to them and spend their time on what's new: how many misses overlap, what caps that number, and how the stall splits between two loads.</p>
<ul>
<li><strong>Machine:</strong> an Intel Xeon Platinum 8380 (Ice Lake-SP) with a 352-entry ROB, a 60 MB shared L3, a 48 KB L1D and a 1.25 MB L2 per core, and 64 B cache lines. One core is active, so it runs at its 3.4 GHz single-core turbo.</li>
<li><strong>Data:</strong>
<ul>
<li><code>tab</code>: 2<sup>24</sup> pointers (128 MiB), each to a separately allocated 16 B <code>struct entry</code>, allocated in shuffled order (256 MiB of entries).</li>
<li><code>idx</code>: 2<sup>26</sup> <code>unsigned</code> indices, uniformly random in [0, 2<sup>24</sup>) (256 MiB).</li>
</ul></li>
<li><strong>Recording:</strong> <code>perf record -e cycles ./sim</code> (default <code>-F 4000</code>, non-precise), then <code>perf annotate --stdio sum_lookup</code>. <code>perf stat</code> on the same run reports 1.10 s for the 2<sup>26</sup> lookups.</li>
<li><strong>Source:</strong></li>
</ul>
<pre><code>struct entry {
    long key;   /* offset 0 */
    long val;   /* offset 8 */
};              /* 16 bytes */

long sum_lookup(struct entry **tab, const unsigned *idx, long n) {
    long sum = 0;
    for (long i = 0; i &lt; n; i++)
        sum += tab[idx[i]]-&gt;val;
    return sum;
}</code></pre>
<p>Built with <code>-O2 -g</code>, so perf prints each source line above its instructions. The <code>#</code> comments are added here, and the box after the steps explains the registers, the addressing, and the instructions before the loop:</p>
<pre class="listing"><code> Percent |      Source code &amp; Disassembly of sim for cycles
         :      long sum_lookup(struct entry **tab, const unsigned *idx, long n) {
         :          long sum = 0;
    0.00 :  401160:   xor    %eax,%eax            # sum = 0
         :          for (long i = 0; i &lt; n; i++)
    0.00 :  401162:   test   %rdx,%rdx            # entry guard: n &lt;= 0 ...
    0.00 :  401165:   jle    401185               # ... skips the loop
    0.00 :  401167:   xor    %ecx,%ecx            # i = 0
    0.00 :  401169:   nopl   0x0(%rax)            # 7 B pad: the loop starts on a 16 B boundary
         :              sum += tab[idx[i]]-&gt;val;
    0.92 :  401170:   mov    (%rsi,%rcx,4),%r8d   # load idx[i], zero-extended into %r8
    3.47 :  401174:   mov    (%rdi,%r8,8),%r8     # p = tab[idx[i]]
   22.85 :  401178:   add    0x8(%r8),%rax        # sum += p-&gt;val
         :          for (long i = 0; i &lt; n; i++)
   66.41 :  40117c:   add    $0x1,%rcx            # i++
    3.78 :  401180:   cmp    %rcx,%rdx            # flags from n - i
    2.57 :  401183:   jne    401170               # loop while i != n
         :          return sum;
    0.00 :  401185:   retq                        # result in %rax</code></pre>
<p>The question: the hottest instruction is <code>i++</code>, and the two loads of the lookup hold only 3.47% and 22.85%. Which load is the CPU waiting on, how many misses overlap, and what stops more of them from overlapping?</p>
<ol class="steps">
<li><strong>Read the numbers.</strong> As in the <a href="#/prof-record/annotate-example">pointer chase</a>, the percentages are local and period-weighted (see <a href="#/prof-record/annotate">reading the output</a>). Two lines hold 89% of the samples: 66.41% at 40117c and 22.85% at 401178. The run is short, 1.10 s × 4000 samples/s ≈ 4400 samples, which is plenty for those two lines but too few to read much into the differences between the small ones (see <a href="#/prof-record/enough">how many samples are enough</a>).</li>
<li><strong>Three loads per iteration.</strong> Each has a different access pattern:
<ul>
<li><strong><code>idx[i]</code></strong> (401170) walks <code>idx</code> in order, 16 indices per line. The prefetchers stream it, so it's cheap.</li>
<li><strong><code>tab[idx[i]]</code></strong> (401174) is a random 8 B read in a 128 MiB array.</li>
<li><strong><code>p-&gt;val</code></strong> (the load half of the <code>add</code> at 401178) is a random read among the separately allocated entries. glibc's <code>malloc</code> rounds each 16 B request up to a 32 B chunk (see <a href="#/c-hood/malloc">what malloc does</a>), so the entries actually spread over 512 MiB of heap.</li>
</ul>
Both random loads read far more data than the 60 MB L3 holds, so most of them are DRAM misses, about 100 ns, or 340 cycles at 3.4 GHz. With 4 KB pages they usually need a page walk too, since their pages far outnumber Ice Lake's 2048-entry STLB:
<div class="math chain"><span>\(\displaystyle \text{pages}_{\text{tab}} = \frac{2^{27}\ \text{B}}{\frac{2^{12}\ \text{B}}{1\ \text{page}}} \)</span><span>\(\displaystyle = \mathbf{32{,}768}\ \textbf{pages} \)</span></div>
<div class="math chain"><span>\(\displaystyle \text{pages}_{\text{entries}} = \frac{2^{24}\ \text{entries} \times \frac{32\ \text{B}}{1\ \text{entry}}}{\frac{2^{12}\ \text{B}}{1\ \text{page}}} \)</span><span>\(\displaystyle = \mathbf{131{,}072}\ \textbf{pages} \)</span></div></li>
<li><strong>What can overlap.</strong> Within one iteration the three loads are serial: <code>idx[i]</code> gives the index, the index gives the address of <code>tab[idx[i]]</code>, and that pointer gives the address of <code>p-&gt;val</code>. Across iterations they're independent. Every iteration writes %r8, but renaming gives each write a new physical register, so iteration k+1's loads don't wait for iteration k's. Only two registers carry from one iteration to the next:
<ul>
<li><strong>%rcx</strong> (<code>i</code>), a 1-cycle <code>add</code> that never waits on memory.</li>
<li><strong>%rax</strong> (<code>sum</code>). The <code>add 0x8(%r8),%rax</code> is split into a load µop that needs only %r8 and an ALU add that needs the loaded value and the old %rax. The ALU adds form a chain, but the loads don't wait for it, so the chain doesn't serialize the misses.</li>
</ul>
So unlike the two examples above, the core can run ahead and start the misses of many later lookups while the oldest one is still waiting.</li>
<li><strong>What limits the overlap.</strong> Four things:
<ul>
<li><strong>The window.</strong> An iteration is 5 fused µops: the two <code>mov</code> loads, the micro-fused load-and-add, the <code>i++</code>, and the macro-fused <code>cmp</code>/<code>jne</code>. Both the ROB and the 128-entry load buffer bound how many iterations are in flight, and the load buffer is the tighter bound:
<div class="math chain"><span>\(\displaystyle \text{iterations}_{\text{ROB}} = \frac{352\ \text{entries}}{\frac{5\ \text{entries}}{1\ \text{iteration}}} \)</span><span>\(\displaystyle \approx \mathbf{70}\ \textbf{iterations} \)</span></div>
<div class="math chain"><span>\(\displaystyle \text{iterations}_{\text{LB}} = \frac{128\ \text{entries}}{\frac{3\ \text{entries}}{1\ \text{iteration}}} \)</span><span>\(\displaystyle \approx \mathbf{42}\ \textbf{iterations} \)</span></div></li>
<li><strong>The L1D fill buffers</strong>, about a dozen on this core. Each outstanding L1D miss holds one, and a miss that finds them all busy waits for one to free.</li>
<li><strong>The page-miss handlers.</strong> The STLB misses need walks, and only a few walks can run at once (see <a href="#/page-walk/walkers">multiple walkers</a>).</li>
<li><strong>Two latencies per lookup.</strong> A lookup's second miss can't start until its first returns, so each lookup takes at least two DRAM latencies from start to finish, however much overlap there is between lookups.</li>
</ul></li>
<li><strong>Little's law on the runtime.</strong> The run gives the cycles per lookup:
<div class="math chain"><span>\(\displaystyle \frac{\text{cycles}}{\text{lookup}} = \frac{1.10\ \text{s} \times \frac{3.4 \times 10^{9}\ \text{cycles}}{1\ \text{s}}}{2^{26}\ \text{lookups}} \)</span><span>\(\displaystyle = \frac{3.74 \times 10^{9}\ \text{cycles}}{67{,}108{,}864\ \text{lookups}} \)</span><span>\(\displaystyle \approx \frac{\mathbf{55.7}\ \textbf{cycles}}{\mathbf{1}\ \textbf{lookup}} \)</span></div>
Each lookup has two DRAM misses of 340 cycles each, so by <a href="#/math-little">Little's law</a> the average number of misses in flight is the miss rate times the time each one is outstanding:
<div class="math chain"><span>\(\displaystyle N = \frac{2\ \text{misses}}{1\ \text{lookup}} \times \frac{2^{26}\ \text{lookups}}{3.74 \times 10^{9}\ \text{cycles}} \times 340\ \text{cycles} \)</span><span>\(\displaystyle \approx \mathbf{12.2}\ \textbf{misses} \)</span></div>
Done one at a time, a lookup would cost both latencies back to back, so the overlap buys about 12x:
<div class="math chain"><span>\(\displaystyle \text{speedup} = \frac{\frac{2\ \text{misses}}{1\ \text{lookup}} \times \frac{340\ \text{cycles}}{1\ \text{miss}}}{\frac{3.74 \times 10^{9}\ \text{cycles}}{2^{26}\ \text{lookups}}} \)</span><span>\(\displaystyle \approx \frac{680\ \text{cycles}}{55.7\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{12.2} \)</span></div>
About 12 misses in flight is the fill-buffer count. The window could hold far more, up to 2 misses in each of the 42 iterations the load buffer allows:
<div class="math chain"><span>\(\displaystyle N_{\text{window}} = \frac{128\ \text{entries}}{\frac{3\ \text{entries}}{1\ \text{iteration}}} \times \frac{2\ \text{misses}}{1\ \text{iteration}} \)</span><span>\(\displaystyle \approx \mathbf{85}\ \textbf{misses} \)</span></div>
So the loop is MSHR-bound, not window-bound and not latency-bound. Page walks add to each miss's time, so the true number in flight is a little higher than 12.2, which still fits the same cap. (See <a href="#/latency-tolerance/mlp">memory-level parallelism</a> for the general picture.)</li>
<li><strong>Who holds the head of the ROB.</strong> Map each hot line back one instruction, the <a href="#/prof-record/annotate-example">pointer chase</a>'s rule:
<ul>
<li><strong>66.41% at 40117c</strong> (<code>i++</code>): the instruction before it, the <code>add</code> at 401178, was at the head. Its <code>p-&gt;val</code> load was the one still waiting.</li>
<li><strong>22.85% at 401178</strong> (the <code>add</code>): the <code>mov</code> at 401174 was at the head, waiting on <code>tab[idx[i]]</code>.</li>
</ul>
So the second miss of each lookup holds the head about three times as long as the first.</li>
<li><strong>Why about 3:1.</strong> The two misses of one lookup don't start at the same point in its life:
<ul>
<li>An iteration's <code>tab</code> miss starts soon after the iteration enters the window, long before it reaches the head. By the time it's the oldest, that miss has usually been outstanding for most of its latency.</li>
<li>Its <code>p-&gt;val</code> miss can start only after the <code>tab</code> data returns, possibly after waiting for a free fill buffer too, and then lasts another full latency. So when the iteration reaches the head, the second miss is usually still outstanding, often with most of its latency left.</li>
</ul>
Fill-buffer contention delays both loads alike, so it doesn't explain the asymmetry. The dependence does: the second miss always starts a full latency later.</li>
<li><strong>The other 11%.</strong> 100% − 66.41% − 22.85% = 10.74% is left:
<ul>
<li><strong>3.47% at 401174</strong> means the <code>idx[i]</code> load at 401170 was at the head. The L2 streamer doesn't prefetch across a 4 KB page boundary, so at the start of each new page of <code>idx</code>, every 1024 indices, the stream stalls on a few misses before it picks up again.</li>
<li><strong>The rest</strong> (0.92%, 3.78%, 2.57%) is skid spread after the big stalls (see <a href="#/prof-precise/skid">skid</a>), as in the <a href="#/prof-record/annotate-two-loads">two-loads example</a>.</li>
</ul></li>
<li><strong>Confirm it.</strong> Count the misses, measure the occupancy, then sample on a precise event:
<pre><code>$ perf stat -e cycles,mem_load_retired.l3_miss,l1d_pend_miss.pending,l1d_pend_miss.pending_cycles,l1d_pend_miss.fb_full,dtlb_load_misses.walk_active ./sim
$ perf record -e mem_load_retired.l3_miss:pp ./sim
$ perf annotate --stdio sum_lookup</code></pre>
<ul>
<li><code>mem_load_retired.l3_miss</code> should be close to 2 per lookup, a little less for the lines that hit in the L3.</li>
<li><code>l1d_pend_miss.pending</code> adds up the outstanding L1D misses every cycle, and <code>l1d_pend_miss.pending_cycles</code> counts the cycles with at least one. Their ratio is the average number outstanding (see <a href="#/cache-stats/occupancy">occupancy, MLP, and latency</a>), and it should come out near 12.</li>
<li><code>l1d_pend_miss.fb_full</code> counts the cycles a miss found all the fill buffers busy. A large count here is the direct sign of the MSHR cap.</li>
<li><code>dtlb_load_misses.walk_active</code> counts the cycles at least one page walk was running, the time the walks add.</li>
<li>With <code>mem_load_retired.l3_miss:pp</code> the samples land on the two missing loads themselves, 401174 and 401178, not on the instructions after them.</li>
</ul></li>
<li><strong>Fix it.</strong> Each fix gets more out of each fill buffer:
<ul>
<li><strong>Store the entries by value</strong> in <code>tab</code> (an array of <code>struct entry</code>, not of pointers). That's one miss per lookup instead of two, so about 2x at the same MSHR cap.</li>
<li><strong>Huge pages</strong> remove most of the page walks.</li>
<li><strong>Two-stage software prefetch</strong> D iterations ahead: prefetch <code>&amp;tab[idx[i+D]]</code>, and D/2 iterations later, once that line has arrived, prefetch <code>&amp;tab[idx[i+D/2]]-&gt;val</code>. The demand loads then hit, and both misses of a lookup are in flight before it reaches the head.</li>
<li><strong>Sort or batch <code>idx</code></strong> when the order of the lookups doesn't matter, as it doesn't for a sum. Nearby indices then share lines and pages.</li>
</ul>
None of these raises the fill-buffer cap of about 12 misses in flight. They only make each of those misses do more useful work.</li>
</ol>
<p><strong>Takeaway.</strong> In annotate, map each hot line back one instruction, and use Little's law on the runtime to see whether the loop is latency-bound, window-bound, or MSHR-bound.</p>
<details class="deep"><summary>Reading the registers and addressing in this listing</summary>
<p>The <a href="#/prof-record/annotate-example">pointer chase</a>'s box covers AT&amp;T syntax, <code>xor</code> zeroing, <code>test</code>, and <code>je</code>/<code>jne</code>. This one adds what's new here.</p>
<ul>
<li><strong>Argument registers.</strong> Under the System V AMD64 ABI, the first six integer or pointer arguments go in rdi, rsi, rdx, rcx, r8, and r9, and the rest on the stack. The return value goes in rax. rax, rcx, rdx, rsi, rdi, and r8 to r11 are caller-saved, so a function may overwrite them freely. rbx, rbp, and r12 to r15 are callee-saved. Here <code>tab</code> is in rdi, <code>idx</code> in rsi, and <code>n</code> in rdx, and the loop uses rcx and r8 as scratch. It touches no callee-saved register, so this leaf function needs no <code>push</code> or <code>pop</code> (see <a href="#/c-hood/abi">the x86-64 ABI</a>).</li>
<li><strong>Scaled-index addressing.</strong> In AT&amp;T syntax <code>disp(base,index,scale)</code> is the address disp + base + index × scale, with scale 1, 2, 4, or 8:
<ul>
<li><code>(%rsi,%rcx,4)</code> is <code>idx</code> + 4i, the address of <code>idx[i]</code>, since an <code>unsigned</code> is 4 B.</li>
<li><code>(%rdi,%r8,8)</code> is <code>tab</code> + 8 × <code>idx[i]</code>, the address of <code>tab[idx[i]]</code>, since a pointer is 8 B.</li>
</ul>
(See <a href="#/isa-x86/syntax">reading the syntax</a>.)</li>
<li><strong>r8d.</strong> r8, r8d, r8w, and r8b are one register at 64, 32, 16, and 8 bits. As with eax in the pointer chase, writing the 32-bit r8d zero-extends into all of r8, so the 4 B <code>unsigned</code> index becomes a 64-bit index with no extra instruction. Writes to the 8- and 16-bit names don't do that, they leave the upper bits as they were (see <a href="#/isa-x86/regs">registers and operand sizes</a>).</li>
<li><strong>The entry guard.</strong> The compiler rotated the <code>for</code> loop into a do-while with a guard in front. With <code>i = 0</code>, the first test <code>i &lt; n</code> is just <code>n &gt; 0</code>. <code>test %rdx,%rdx</code> ANDs <code>n</code> with itself, which sets ZF and SF from <code>n</code> and clears OF, and <code>jle</code> jumps when ZF=1 or SF≠OF, so it skips the loop exactly when <code>n</code> ≤ 0 as a signed number. The per-iteration check is the <code>cmp %rcx,%rdx</code> / <code>jne</code> at the bottom (see <a href="#/isa-x86/ctrl">branches, calls, and returns</a>).</li>
<li><strong>The 7 B <code>nopl</code>.</strong> At <code>-O2</code>, GCC aligns loop heads to 16 B (<code>-falign-loops</code>), so the body spans fewer fetch blocks and µop-cache lines. The padding runs once, on the way in, and the <code>jne</code> jumps to 401170, past it.</li>
</ul>
</details>

<h3 id="sec-callgraph">Call Graphs</h3>
<p><code>-g</code> (same as <code>--call-graph fp</code>) records the call stack with each sample. There are three ways to collect it:</p>
<table>
<tr><th>Method</th><th>How</th><th>Cost and limits</th></tr>
<tr><td><code>fp</code></td><td>Walks the chain of saved frame pointers in the kernel at sample time</td><td>Cheap and small (a few hundred bytes per sample). Breaks wherever code was built without frame pointers, which GCC and Clang omit at <code>-O2</code> on x86-64 unless told <code>-fno-omit-frame-pointer</code></td></tr>
<tr><td><code>dwarf</code></td><td>Copies the top of the user stack (8 KB by default) and the registers into each sample, and unwinds later with the DWARF unwind tables</td><td>Works without frame pointers. Large files and slow reports, and stacks deeper than the copied bytes get cut off. <code>--call-graph dwarf,16384</code> changes the size</td></tr>
<tr><td><code>lbr</code></td><td>Uses Intel's Last Branch Record in call-stack mode (Haswell and later) to read the most recent calls from hardware</td><td>Very cheap and needs no frame pointers, but user space only and limited to the LBR depth (16 entries on Haswell, 32 on Skylake and later)</td></tr>
</table>
<p>For your own C or C++ code, building with <code>-fno-omit-frame-pointer</code> and using <code>fp</code> is the simplest choice. The cost of keeping the frame pointer is usually around 1% or less. Several distributions (Fedora 38 and Ubuntu 24.04 among them) now build their packages that way for this reason.</p>

<h3 id="sec-symbols">Symbols, Inlining, and Missing Frames</h3>
<ul>
<li><strong>Hex addresses instead of names:</strong> the binary was stripped, or perf can't find it. Keep a symbol table (don't strip) and debug info (<code>-g</code>, see <a href="#/prof-record/annotate">Down to the Instruction</a>). perf keeps copies of the binaries it saw in <code>~/.debug</code>, keyed by build ID, so rebuilding later doesn't mix up symbols.</li>
<li><strong>A function you expected is missing:</strong> it was inlined, so its samples belong to the caller. <code>perf report --inline</code> or <code>-s srcline</code> uses debug info to recover the inlined frames, and <code>__attribute__((noinline))</code> on it during profiling separates it at the cost of slightly changing the code.</li>
<li><strong><code>[unknown]</code> frames</strong> are almost always frame-pointer unwinding through code without frame pointers, such as a library built the default way. Switch to <code>dwarf</code> or <code>lbr</code> for that run.</li>
<li><strong>JIT-compiled code</strong> (Java, Node, LuaJIT) needs the runtime to write <code>/tmp/perf-&lt;pid&gt;.map</code>, which perf reads to name the generated functions.</li>
<li><strong>Kernel symbols</strong> need <code>kptr_restrict</code> 0 or root (see <a href="#/prof-how/access">permissions</a>).</li>
</ul>

<h3 id="sec-flame">Perf Script and Flame Graphs</h3>
<p><code>perf script</code> dumps every sample as text: thread, time, event, and the stack. That makes perf data scriptable, and it's how flame graphs are made:</p>
<pre><code>$ perf record -F 999 -g ./sim trace.gz
$ perf script | stackcollapse-perf.pl | flamegraph.pl &gt; sim.svg</code></pre>
<p>A flame graph draws each stack as a column of boxes, callers below callees, and merges identical stacks. Box width is the share of samples, and the left-to-right order is alphabetical, not time. Wide boxes near the top are hot code, and a wide box with nothing on top is Self time. <code>perf report -g caller</code> gives the same information as text.</p>

<h3 id="sec-enough">How Many Samples Are Enough</h3>
<p>Each sample lands in a given function with probability \(p\), its true share of time, so the measured share over \(n\) samples has a standard error of</p>
<div class="math chain"><span>\(\displaystyle SE = \sqrt{\frac{p\,(1 - p)}{n}} \)</span></div>
<p>(the binomial case of the <a href="#/math-clt/se">standard error</a>). A function at a few percent needs tens of thousands of samples before its share is known to a tenth of a percentage point. Short runs at the default rate are fine for finding the top few functions and not for ranking ones with similar shares.</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>You sample a single-threaded simulator and a function shows a share you want to trust. How precise is that share, and how long would the run need to be for a 1% relative standard error?</p><p>Given:</p><ul><li>Sampling: <code>perf record -F 1999</code>, 1999 samples/s, cycles event, one thread busy the whole time</li><li>Run length: 30 s</li><li>The function's measured share of samples: 4.2%</li><li>Treat samples as independent draws, and use the measured share as \(p\)</li><li>Use 1.96 standard errors for a 95% interval</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Number of samples.</strong> Rate times run length.<div class="math chain"><span>\(\displaystyle n = \frac{1999\ \text{samples}}{1\ \text{s}} \times 30\ \text{s} \)</span><span>\(\displaystyle = 59{,}970\ \text{samples} \)</span></div></li><li><strong>Standard error of the share.</strong> Each sample is in the function or not, so the share is a binomial proportion.<div class="math chain"><span>\(\displaystyle SE = \sqrt{\frac{0.042 \times (1 - 0.042)}{59{,}970}} \)</span><span>\(\displaystyle \approx 0.00082 \)</span></div></li><li><strong>95% interval.</strong><div class="math chain"><span>\(\displaystyle 1.96 \times SE = 1.96 \times \sqrt{\frac{0.042 \times (1 - 0.042)}{59{,}970}} \)</span><span>\(\displaystyle \approx 0.0016 \)</span></div>So the share is \(\mathbf{4.2\% \pm 0.16}\) <strong>percentage points</strong>, good enough to rank it against a function at 3.5% and not against one at 4.0%.</li><li><strong>Samples for 1% relative error.</strong> Set \(SE = 0.01 \times p\) and solve for \(n\).<div class="math chain"><span>\(\displaystyle \sqrt{\frac{p\,(1 - p)}{n}} = 0.01\,p \)</span><span>\(\displaystyle n = \frac{1 - p}{0.01^{2}\,p} \)</span><span>\(\displaystyle = \frac{1 - 0.042}{0.01^{2} \times 0.042} \)</span><span>\(\displaystyle \approx 228{,}095\ \text{samples} \)</span></div></li><li><strong>Run length.</strong><div class="math chain"><span>\(\displaystyle t = 228{,}095\ \text{samples} \times \frac{1\ \text{s}}{1999\ \text{samples}} \)</span><span>\(\displaystyle \approx \mathbf{114}\ \textbf{s} \)</span></div>About 3.8 times the 30 s run. Raising the rate instead (say <code>-F 7999</code>) gets there in under 30 s, at the cost of more overhead.</li></ol>`
      },
      {
        q: String.raw`<p>You record a multi-threaded simulator with DWARF call graphs. How much data does it write, and what would you change?</p><p>Given:</p><ul><li>Command: <code>perf record --call-graph dwarf ./sim -j 16</code> at the default 4000 samples/s per thread</li><li>16 threads, all busy</li><li>Run length: 60 s</li><li>Each sample stores 8192 B of user stack (the default dump size), and ignore the smaller fields of each sample</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Data rate.</strong> Every sample from every thread carries the 8192 B stack copy.<div class="math chain"><span>\(\displaystyle R = \frac{8192\ \text{B}}{1\ \text{sample}} \times \frac{4000\ \text{samples}}{1\ \text{s} \cdot \text{thread}} \times 16\ \text{threads} \)</span><span>\(\displaystyle \approx 524\ \text{MB/s} \)</span></div></li><li><strong>Total over the run.</strong><div class="math chain"><span>\(\displaystyle D = \frac{8192\ \text{B}}{1\ \text{sample}} \times \frac{4000\ \text{samples}}{1\ \text{s} \cdot \text{thread}} \times 16\ \text{threads} \times 60\ \text{s} \)</span><span>\(\displaystyle = 31{,}457{,}280{,}000\ \text{B} \)</span><span>\(\displaystyle \approx \mathbf{29.3}\ \textbf{GiB} \)</span></div></li><li><strong>What goes wrong.</strong> Writing at that rate competes with the simulator for disk and memory bandwidth, perf may drop samples (it reports "lost" events) when the ring buffer fills, and <code>perf report</code> then has to unwind every sample offline, which can take longer than the run.</li><li><strong>What to change.</strong><ul><li>Rebuild with <code>-fno-omit-frame-pointer</code> and use <code>-g</code>, which stores a few hundred bytes per sample instead of 8 KB.</li><li>Or use <code>--call-graph lbr</code> on Intel if 32 frames of user-space stack are enough.</li><li>If DWARF is needed (third-party libraries without frame pointers), lower the rate (<code>-F 499</code>), profile one thread or a shorter window (<code>-p</code> with <code>sleep 10</code>), and shrink the dump if the stacks are shallow (<code>--call-graph dwarf,4096</code>).</li></ul></li></ol>`
      },
      {
        q: String.raw`<p>You sample last-level cache misses in 505.mcf_r with a fixed period. How many samples land in the function that causes most of the misses, how many misses do they stand for, and how precisely does the profile pin down that function's share?</p><p>Given:</p><ul><li>Machine: Intel Cascade Lake server, where <code>cache-misses</code> maps to <code>LONGEST_LAT_CACHE.MISS</code></li><li>Command: <code>perf record -e cache-misses -c 100003 ./mcf_r inp.in</code></li><li>From <code>perf stat</code> on the same run: 3.1 × 10<sup>7</sup> LLC misses/s on average</li><li>Run length: 280 s, single-threaded</li><li><code>primal_bea_mpp()</code> causes 38% of the misses</li><li>Assume skid never moves a sample out of the function, and treat samples as independent draws</li><li>Use 1.96 standard errors for a 95% interval</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Total misses.</strong> Rate times run length.<div class="math chain"><span>\(\displaystyle M = \frac{3.1 \times 10^{7}\ \text{misses}}{1\ \text{s}} \times 280\ \text{s} \)</span><span>\(\displaystyle = 8.68 \times 10^{9}\ \text{misses} \)</span></div></li><li><strong>Total samples.</strong> One sample per 100,003 misses.<div class="math chain"><span>\(\displaystyle n = \frac{3.1 \times 10^{7}\ \text{misses}}{1\ \text{s}} \times 280\ \text{s} \times \frac{1\ \text{sample}}{100{,}003\ \text{misses}} \)</span><span>\(\displaystyle \approx 86{,}797\ \text{samples} \)</span></div></li><li><strong>Samples in the function.</strong> Every Nth miss is sampled, so the function gets its share of the samples on average.<div class="math chain"><span>\(\displaystyle n_f = 0.38 \times \frac{3.1 \times 10^{7}\ \text{misses}}{1\ \text{s}} \times 280\ \text{s} \times \frac{1\ \text{sample}}{100{,}003\ \text{misses}} \)</span><span>\(\displaystyle \approx \mathbf{32{,}983}\ \textbf{samples} \)</span></div></li><li><strong>Misses they stand for.</strong> Each sample stands for one period of misses.<div class="math chain"><span>\(\displaystyle M_f = 0.38 \times \frac{3.1 \times 10^{7}\ \text{misses}}{1\ \text{s}} \times 280\ \text{s} \times \frac{1\ \text{sample}}{100{,}003\ \text{misses}} \times \frac{100{,}003\ \text{misses}}{1\ \text{sample}} \)</span><span>\(\displaystyle \approx \mathbf{3.30 \times 10^{9}}\ \textbf{misses} \)</span></div>The period cancels: samples × period recovers the count, 38% of 8.68 × 10<sup>9</sup> misses.</li><li><strong>Precision of the share.</strong> Each sample is in the function or not, a binomial proportion.<div class="math chain"><span>\(\displaystyle 1.96 \times SE = 1.96 \times \sqrt{\frac{0.38 \times (1 - 0.38)}{86{,}797}} \)</span><span>\(\displaystyle \approx 0.0032 \)</span></div>So the share is pinned to <strong>38% ± 0.32 percentage points</strong>. With almost 87,000 samples, the period could be 10 times longer and still rank the top functions.</li><li><strong>What the samples don't say.</strong> <code>LONGEST_LAT_CACHE.MISS</code> also counts L1 and L2 prefetches that miss the L3, and a sample's IP is wherever the interrupt landed, so this tells you which function, not which load. For the load, use <code>mem_load_retired.l3_miss:pp</code>.</li></ol>`
      },
      {
        q: String.raw`<p>From six raw samples of a cycle-level simulator, work out each function's Self and Children by hand, explain why Children sums past 100%, and say which function to optimize first.</p><p>Given:</p><ul><li>Command: <code>perf record -F 3999 -g ./sim trace.gz</code> on a core running near 3 GHz, so the kernel keeps the period near 750,000 cycles and adjusts it from sample to sample</li><li>Treat these six samples as the whole recording. Each stack is listed leaf first and stops at <code>main</code>:<ul><li>Sample 1: <code>Cache::lookup</code> ← <code>Core::tick</code> ← <code>Sim::run</code> ← <code>main</code>, period 1,062,000 cycles</li><li>Sample 2: <code>Dram::schedule</code> ← <code>Cache::lookup</code> ← <code>Core::tick</code> ← <code>Sim::run</code> ← <code>main</code>, period 418,000 cycles</li><li>Sample 3: <code>Cache::lookup</code> ← <code>Tlb::walk</code> ← <code>Tlb::walk</code> ← <code>Core::tick</code> ← <code>Sim::run</code> ← <code>main</code>, period 987,000 cycles</li><li>Sample 4: <code>Core::tick</code> ← <code>Sim::run</code> ← <code>main</code>, period 1,134,000 cycles</li><li>Sample 5: <code>Tlb::walk</code> ← <code>Tlb::walk</code> ← <code>Core::tick</code> ← <code>Sim::run</code> ← <code>main</code>, period 377,000 cycles</li><li>Sample 6: <code>Dram::schedule</code> ← <code>Sim::run</code> ← <code>main</code>, period 522,000 cycles</li></ul></li><li><code>Tlb::walk</code> handles one page-table level per call and calls itself for the next level, reading each entry through <code>Cache::lookup</code></li><li>Self and Children are shares of total period, as <code>perf report</code> computes them</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Total period.</strong> Every share is over the sum of all six periods, added here in two halves.<div class="math chain"><span>\(\displaystyle P_{1\text{–}3} = 1{,}062{,}000\ \text{cycles} + 418{,}000\ \text{cycles} + 987{,}000\ \text{cycles} \)</span><span>\(\displaystyle = 2{,}467{,}000\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle P_{4\text{–}6} = 1{,}134{,}000\ \text{cycles} + 377{,}000\ \text{cycles} + 522{,}000\ \text{cycles} \)</span><span>\(\displaystyle = 2{,}033{,}000\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle P = 2{,}467{,}000\ \text{cycles} + 2{,}033{,}000\ \text{cycles} \)</span><span>\(\displaystyle = 4{,}500{,}000\ \text{cycles} \)</span></div></li><li><strong>Self of <code>Cache::lookup</code>.</strong> It is the leaf of samples 1 and 3.<div class="math chain"><span>\(\displaystyle \text{Self}_{\text{lookup}} = \frac{1{,}062{,}000\ \text{cycles} + 987{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle = \frac{2{,}049{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{45.5\%} \)</span></div></li><li><strong>Self of <code>Dram::schedule</code>.</strong> It is the leaf of samples 2 and 6.<div class="math chain"><span>\(\displaystyle \text{Self}_{\text{dram}} = \frac{418{,}000\ \text{cycles} + 522{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle = \frac{940{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{20.9\%} \)</span></div></li><li><strong>Self of <code>Core::tick</code> and <code>Tlb::walk</code>.</strong> Each is the leaf of one sample, 4 and 5. <code>Sim::run</code> and <code>main</code> are never the leaf, so their Self is 0%.<div class="math chain"><span>\(\displaystyle \text{Self}_{\text{tick}} = \frac{1{,}134{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{25.2\%} \)</span></div><div class="math chain"><span>\(\displaystyle \text{Self}_{\text{walk}} = \frac{377{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{8.4\%} \)</span></div>The four nonzero values add up to 100%, as they must, since every sample has exactly one leaf.</li><li><strong>Children of <code>Core::tick</code>.</strong> It is on every stack except sample 6.<div class="math chain"><span>\(\displaystyle \text{Children}_{\text{tick}} = \frac{4{,}500{,}000\ \text{cycles} - 522{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle = \frac{3{,}978{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{88.4\%} \)</span></div></li><li><strong>Children of <code>Cache::lookup</code>.</strong> It is on the stacks of samples 1, 2, and 3, whose periods add up to \(P_{1\text{–}3}\) from step 1.<div class="math chain"><span>\(\displaystyle \text{Children}_{\text{lookup}} = \frac{2{,}467{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{54.8\%} \)</span></div></li><li><strong>Children of <code>Tlb::walk</code>.</strong> It appears twice on samples 3 and 5, but perf charges a function at most once per sample.<div class="math chain"><span>\(\displaystyle \text{Children}_{\text{walk}} = \frac{987{,}000\ \text{cycles} + 377{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle = \frac{1{,}364{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{30.3\%} \)</span></div>Charging each appearance would give twice that, 60.6%, and a walk recursing four levels deep would push one function past 100% of the run.</li><li><strong>The rest of Children.</strong> <code>Dram::schedule</code> has no callees, so its Children equals its Self, 20.9%. <code>Sim::run</code> and <code>main</code> are on all six stacks, so each is 100%.<table><tr><th>Function</th><th>Leaf of</th><th>Self</th><th>Children</th></tr><tr><td><code>main</code></td><td>0 of 6 samples</td><td>0%</td><td>100%</td></tr><tr><td><code>Sim::run</code></td><td>0 of 6 samples</td><td>0%</td><td>100%</td></tr><tr><td><code>Core::tick</code></td><td>1 of 6 samples</td><td>25.2%</td><td>88.4%</td></tr><tr><td><code>Cache::lookup</code></td><td>2 of 6 samples</td><td>45.5%</td><td>54.8%</td></tr><tr><td><code>Tlb::walk</code></td><td>1 of 6 samples</td><td>8.4%</td><td>30.3%</td></tr><tr><td><code>Dram::schedule</code></td><td>2 of 6 samples</td><td>20.9%</td><td>20.9%</td></tr></table></li><li><strong>Why Children sums past 100%.</strong> Each sample's period is charged once to every distinct function on its stack, so the column total is the period-weighted number of distinct functions per stack (4, 5, 5, 3, 4, and 3 for samples 1 to 6).<div class="math chain"><span>\(\displaystyle W_{1\text{–}3} = 4 \times 1{,}062{,}000\ \text{cycles} + 5 \times 418{,}000\ \text{cycles} + 5 \times 987{,}000\ \text{cycles} \)</span><span>\(\displaystyle = 11{,}273{,}000\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle W_{4\text{–}6} = 3 \times 1{,}134{,}000\ \text{cycles} + 4 \times 377{,}000\ \text{cycles} + 3 \times 522{,}000\ \text{cycles} \)</span><span>\(\displaystyle = 6{,}476{,}000\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle \sum \text{Children} = \frac{11{,}273{,}000\ \text{cycles} + 6{,}476{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle = \frac{17{,}749{,}000\ \text{cycles}}{4{,}500{,}000\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{394.4\%} \)</span></div>This matches 100% + 100% + 88.4% + 54.8% + 30.3% + 20.9% from the table.</li><li><strong>Samples versus period.</strong> <code>Cache::lookup</code> and <code>Dram::schedule</code> are each the leaf of 2 of the 6 samples, so a count of samples ranks them equal at 33.3%. Weighted by period, <code>Cache::lookup</code> has 45.5% and <code>Dram::schedule</code> 20.9%, because its two samples were taken while the period was short. In <code>-F</code> mode, only the period-weighted share is a share of cycles.</li><li><strong>What to optimize first.</strong> <code>Cache::lookup</code>: it has the highest Self, 45.5%, so its own code is where the most cycles go, and it is reached both from the core and from the page walk (987,000 of <code>Tlb::walk</code>'s 1,364,000 cycles are lookups). <code>Core::tick</code> has the highest Children after the roots, but most of that is in its callees, and its own 25.2% is second in line. <code>Tlb::walk</code>'s own code is only 8.4%, so speeding up the walk mostly means speeding up the lookups it makes. With a real recording, check that the top two are separated by more than their <a href="#/prof-record/enough">standard errors</a>, which six samples could never do.</li></ol>`
      },
      {
        q: String.raw`<p>Your cache simulator spends much of its time in <code>LruList::find()</code>. From its annotated listing, which instruction is really the cost, what share of the run does the hot row stand for, and what do you run next?</p><p>Given:</p><ul><li>Machine: Intel Core i7-6700K (Skylake), turbo off, fixed at 4.0 GHz</li><li>Load-to-use latencies on this core:<ul><li>L1D hit: 4 to 5 cycles</li><li>L2 hit: 12 cycles</li><li>L3 hit: 42 cycles</li><li>DRAM: 42 cycles + 51 ns</li></ul></li><li>Command: <code>perf record -e cycles -c 1000003 ./sim trace.gz</code>, single-threaded, 150 s run</li><li><code>perf report</code> shows <code>LruList::find()</code> at 41.2% Self</li><li>The simulator's own statistics: <code>LruList::find()</code> visited 5.82 × 10<sup>9</sup> list nodes in the run</li><li>Each node is a 32 B struct allocated with <code>new</code> and scattered over the heap, with <code>next</code> at offset 0x0 and <code>tag</code> at offset 0x10. The function walks from the head until it finds the tag or reaches the end of the list</li><li>Output of <code>perf annotate --stdio -M intel LruList::find</code>:<pre class="listing"><code> Percent | Source code &amp; Disassembly of sim for cycles (247199 samples, percent: local period)
  0.42 : 4a1b30:  mov   rax,QWORD PTR [rdi]
  0.17 : 4a1b33:  test  rax,rax
  0.03 : 4a1b36:  je    4a1b46
  6.91 : 4a1b38:  cmp   QWORD PTR [rax+0x10],rsi
  1.26 : 4a1b3c:  je    4a1b46
  9.84 : 4a1b3e:  mov   rax,QWORD PTR [rax]
 74.12 : 4a1b41:  test  rax,rax
  6.73 : 4a1b44:  jne   4a1b38
  0.52 : 4a1b46:  ret</code></pre></li><li>Assume the time in the function is set by the chain of <code>next</code> loads (each one's address comes from the previous one), and that everything else in the loop overlaps under it</li><li>Ordinary (non-precise) sampling, so samples are subject to skid</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Read the hot row.</strong> The row at 4a1b41 holds 74.12% of the function's samples, and it is <code>test rax,rax</code>, a 1-cycle register test. Its input is the <code>rax</code> that <code>mov rax,QWORD PTR [rax]</code> at 4a1b3e loads just above it, the next pointer. The test can't execute until that load returns, and when the load finally retires the test is the next instruction in line, so the cycles spent waiting on the load are charged to the test. The load row itself shows only 9.84%. Together the producer and its victim hold<div class="math chain"><span>\(\displaystyle S_{\text{pair}} = 9.84\% + 74.12\% \)</span><span>\(\displaystyle = 83.96\%\ \text{of the function} \)</span></div></li><li><strong>Share of the whole run.</strong> The listing's percents are local (the header says <code>percent: local period</code>), so multiply by the function's Self.<div class="math chain"><span>\(\displaystyle S_{\text{test}} = 0.7412 \times 0.412 \)</span><span>\(\displaystyle \approx \mathbf{30.5\%}\ \textbf{of the run} \)</span></div><div class="math chain"><span>\(\displaystyle S_{\text{pair, run}} = (0.0984 + 0.7412) \times 0.412 \)</span><span>\(\displaystyle \approx \mathbf{34.6\%}\ \textbf{of the run} \)</span></div></li><li><strong>Cycles per node.</strong> With a fixed period, the function's share of samples is its share of cycles.<div class="math chain"><span>\(\displaystyle c = \frac{0.412 \times 150\ \text{s} \times \frac{4.0 \times 10^{9}\ \text{cycles}}{1\ \text{s}}}{5.82 \times 10^{9}\ \text{nodes}} \)</span><span>\(\displaystyle = \frac{2.472 \times 10^{11}\ \text{cycles}}{5.82 \times 10^{9}\ \text{nodes}} \)</span><span>\(\displaystyle \approx \mathbf{42.5}\ \frac{\textbf{cycles}}{\textbf{node}} \)</span></div></li><li><strong>DRAM latency in cycles.</strong> Convert the 51 ns at the fixed clock.<div class="math chain"><span>\(\displaystyle t_{\text{DRAM}} = 42\ \text{cycles} + 51\ \text{ns} \times \frac{4.0\ \text{cycles}}{1\ \text{ns}} \)</span><span>\(\displaystyle = 246\ \text{cycles} \)</span></div></li><li><strong>Which level the nodes come from.</strong> Each <code>next</code> load can't start until the previous one returns, so the time per node is the average latency of that load. 42.5 cycles/node is far above an L1D hit (4 to 5 cycles) or an L2 hit (12 cycles), far below DRAM (246 cycles), and matches an L3 hit (42 cycles). The likely reading is that most nodes miss L1D and L2 and hit L3. An average can hide a mix, though: 87% of nodes at 12 cycles and 13% at 246 cycles also give<div class="math chain"><span>\(\displaystyle c' = 0.87 \times 12\ \text{cycles} + 0.13 \times 246\ \text{cycles} \)</span><span>\(\displaystyle = 42.42\ \text{cycles} \)</span></div>So the level has to be measured, not inferred.</li><li><strong>The real cost.</strong> The cost is the pointer-chasing load <code>mov rax,QWORD PTR [rax]</code> at 4a1b3e, a serial chain of cache misses, one per node. The <code>test</code> is its victim, and speeding up the test would change nothing. The <code>cmp</code> at 4a1b38 reads <code>tag</code> from the same node (offset 0x10, the same 64 B line), so it misses together with the next load. Its result only feeds a predicted branch, so it is off the chain.</li><li><strong>What to run next.</strong> Confirm the load and the level with precise sampling, which records the instruction that caused the event instead of the next one to retire:<ul><li><code>perf record -e mem_load_retired.l2_miss:pp -c 100003 ./sim trace.gz</code>, then <code>perf annotate --stdio -M intel LruList::find</code>. The samples should move off the <code>test</code> onto the two loads that read the node, 4a1b38 and 4a1b3e. Whichever of the two reaches the cache first records the miss, and the other merges into its fill buffer (<code>mem_load_retired.fb_hit</code>).</li><li><code>perf mem record ./sim trace.gz</code>, then <code>perf mem report --sort=sym,mem</code>, to see each sampled load's latency and where it was served (L3 or DRAM) for this function, which settles the mix in step 5.</li></ul></li><li><strong>The fix the data points to.</strong> Make each visit cheaper or remove the chain, not the test. For example, keep each set's tags in a contiguous array (16 ways × 8 B tags is two 64 B lines) with LRU order in small age fields. The search then touches two lines whose addresses are known up front, so their misses overlap instead of following one another.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>In your simulator's profile, how do you read the rows below, and which function do you optimize first?</p><p>Given (from <code>perf report</code> with call graphs, cycles event):</p><ul><li><code>Core::tick()</code>: Children 72%, Self 3%</li><li><code>Cache::lookup()</code>: Children 41%, Self 29%</li><li><code>std::unordered_map::find()</code>: Children 12%, Self 12%, and nearly all its callers are <code>Cache::lookup()</code></li><li><code>Rob::retire()</code>: Children 9%, Self 8%</li></ul>`,
        a: String.raw`<p>Self is where the CPU actually was, and Children includes everything called beneath. <code>Core::tick()</code> at 72% Children and 3% Self is a driver: almost all of its time is in callees, so there's nothing to change in its own code. <code>Cache::lookup()</code> is the target: 41% of time is inside its subtree, 29% in its own code and 12% in the hash-map <code>find()</code> it calls. That suggests two things to check with <code>perf annotate</code>: what in its own body costs 29% (a loop over ways, a miss on the tag array, a modulo by a non-power-of-two set count), and whether a hash map is the right structure for a set-indexed cache at all, since indexing an array by set would remove the 12% entirely. <code>Rob::retire()</code>, at 8% Self, is worth a look only after that. The shares add up to more than 100% because Children counts each sample in every function on its stack.</p>`
      },
      {
        q: String.raw`<p>Your simulator, built with <code>-O2</code>, profiles with <code>perf record -g</code> and the call graphs are full of <code>[unknown]</code> frames, callers look wrong, and <code>Cache::access()</code>, which you know is hot, doesn't appear at all. Explain each symptom and how you'd fix it.</p><p>Given:</p><ul><li>x86-64 Linux, GCC, default flags apart from <code>-O2</code></li><li><code>Cache::access()</code> is a small function defined in a header</li><li>Some time is spent in libstdc++ and libc</li></ul>`,
        a: String.raw`<p><code>-g</code> means frame-pointer unwinding, and GCC at <code>-O2</code> on x86-64 omits the frame pointer, using RBP as a general register. The kernel walks whatever is in RBP as if it were a chain of frames, so it either stops (<code>[unknown]</code>) or follows garbage and attributes samples to wrong callers. Fix: rebuild with <code>-fno-omit-frame-pointer</code> (and <code>-mno-omit-leaf-frame-pointer</code> for leaf functions). The system libraries were also built without frame pointers on many distributions, so frames inside libc or libstdc++ still break, and for those use <code>--call-graph dwarf</code> or, on Intel, <code>--call-graph lbr</code>. <code>Cache::access()</code> is missing because it was inlined into its callers, so its samples count as theirs. Build with debug info (<code>-g</code> at compile time, which doesn't change the code) and use <code>perf report --inline</code> or <code>-s sym,srcline</code> to see it, or mark it <code>noinline</code> for a profiling build, knowing that this changes the code being measured slightly.</p>`
      }
    ]
  }
},

{
  id: "prof-precise",
  region: "prof",
  title: "Precise Sampling and Memory Profiling",
  sections: [
    { id: "skid", label: "Skid" },
    { id: "precise", label: "Precise Modifiers" },
    { id: "hw", label: "PEBS, IBS, and SPE" },
    { id: "mem", label: "Load Latency with Perf Mem" },
    { id: "c2c", label: "False Sharing with Perf C2C" }
  ],
  body: String.raw`
<p>Ordinary sampling tells you which function is hot, but often blames the wrong instruction inside it. Precise sampling fixes that, and on the way it records extra facts about the sampled instruction, like a load's latency and where its data came from, that no counter can give.</p>

<h3 id="sec-skid">Skid</h3>
<p>An ordinary sample is taken in the overflow interrupt, and the PC it records is wherever the core has gotten to by the time the interrupt is taken. On an out-of-order core that is some instructions after the one that caused the event, and it tends to be the instruction right after a long stall, because that's where retirement resumes. This is <em>skid</em>. A profile of L3 misses with skid piles up on the <code>add</code> after a missing load, and a cycles profile charges a cache miss to the instruction that follows the load.</p>
<p>A sketch of how far it can go, sampling L3 misses with an ordinary (not precise) event:</p>
<pre><code>  lookup:
    mov   rdx, [rdi+8]     # load misses L3: the Nth miss, the counter overflows here
    add   r9, 1            # independent of the load, already executed
    lea   r10, [r10+16]    # independent, already executed
    cmp   r10, r11
    jne   .probe           # taken, already resolved
  .probe:
    mov   rax, [r12]       # the interrupt is taken here: this is the sample's IP
    ...</code></pre>
<p>Retirement is in order, so nothing after the load retires while it waits on DRAM. Meanwhile the instructions behind it have already executed. When the data arrives, the load and those finished instructions retire in a burst, several per cycle, and the interrupt is recognized at the first instruction boundary after the signal arrives. By then retirement has run past the taken branch, so the sample's IP is several instructions later, in another basic block, and it could be in another function.</p>
<p>So read instruction-level output with skid as "the event happened at or somewhat before here":</p>
<ul>
<li><strong>Function-level profiles are usually fine.</strong> Skid moves samples by a few instructions, which rarely crosses a function boundary.</li>
<li><strong>Instruction and source-line attribution is where skid misleads.</strong> Look upward from a hot instruction for the load, divide, or branch that could have caused it.</li>
<li><strong>Taken branches move the blame into another block.</strong> Skid is counted in retired instructions, and a burst of retirement can follow a taken branch, so it can reach several dozen instructions or more, landing on a branch target that did nothing expensive.</li>
</ul>
<p>The fix is a precise event (see <a href="#/prof-precise/precise">precise modifiers</a>), which records the instruction that caused the event.</p>
<details class="deep"><summary>Under the hood: from overflow to interrupt</summary>
<p><strong>Overflow to interrupt.</strong> When a counter overflows, it sets its bit in a global overflow status register (Intel <code>IA32_PERF_GLOBAL_STATUS</code>). If that counter's interrupt-enable bit is set, the PMU signals the core's local APIC, whose performance-counter entry in the local vector table (programmed by the kernel) decides how to deliver it. Linux on x86 programs it as an NMI, so perf can sample code that runs with interrupts disabled, such as parts of the kernel.</p>
<p><strong>Taking the interrupt.</strong> The core handles a performance monitoring interrupt (PMI) like any external interrupt. At the next clean point between instructions, it saves the address of the next instruction to retire and enters the handler. The handler reads that address from the interrupt frame, writes the sample into perf's ring buffer, reloads the counter with −N, clears the overflow bit, and returns.</p>
<p><strong>Contrast with a page fault.</strong> A page fault is a synchronous exception. It's attached to the faulting µop's ROB entry and raised when that µop reaches retirement, so the saved address is exactly the faulting instruction, and after the kernel maps the page that instruction runs again. A PMI is asynchronous: nothing marks the instruction that caused the Nth event, and retirement keeps going while the signal travels to the APIC and back into the core. That gap is the skid.</p>
<p><strong>Where exactly it lands varies.</strong> The landing point differs by microarchitecture and vendor, and under a hypervisor. After a short stall the stalled instruction can sometimes keep the sample, as the store-forwarded loads in the <a href="#/prof-record/annotate">annotate listing</a> do. Only precise sampling (PEBS, IBS, or SPE) reliably gives the instruction that caused the event.</p>
<p><strong>PEBS works more like the page fault.</strong> On overflow the counter becomes armed instead of interrupting. The next µop that triggers the event is tagged in the pipeline, and when it retires, the hardware itself writes a record with its exact address and register values into a memory buffer, interrupting only when the buffer fills (see the <a href="#/prof-precise/hw">PEBS, IBS, and SPE table</a>). Classic PEBS records the next event <em>after</em> the one that overflowed the counter, once arming completes. Events that come right after another one of the same kind fall in its shadow and are sampled less than their share, and events after a gap are sampled more. Precise-distribution counters (<code>:ppp</code> where supported) record the overflowing event itself and remove that bias.</p>
</details>

<h3 id="sec-precise">Precise Modifiers</h3>
<p>Appending <code>:p</code> to an event asks for less skid, and each extra <code>p</code> asks for more precision:</p>
<ul>
<li><code>:p</code> allows a constant skid.</li>
<li><code>:pp</code> asks for zero skid, the usual choice.</li>
<li><code>:ppp</code> asks for zero skid and no sampling bias, where the hardware supports it.</li>
<li><code>:P</code> asks for the most precision this CPU offers.</li>
</ul>
<pre><code>$ perf record -e mem_load_retired.l3_miss:pp ./sim      # Intel, via PEBS
$ perf record -e cycles:pp ./sim                         # precise cycles sampling</code></pre>
<p>Only some events support precise sampling, and on each vendor it comes from a different mechanism.</p>

<h3 id="sec-hw">PEBS, IBS, and SPE</h3>
<table>
<tr><th>Mechanism</th><th>How it works</th><th>What a sample carries</th></tr>
<tr><td>Intel PEBS (Precise Event-Based Sampling)</td><td>When the counter overflows, hardware captures the state at the next instruction of that event type to retire and writes a record to memory, without an interrupt per sample</td><td>Exact instruction address, registers, and for loads the data address, latency, and data source</td></tr>
<tr><td>AMD IBS (Instruction-Based Sampling)</td><td>Tags one operation every N fetched or dispatched operations and follows it down the pipeline</td><td>Exact address, whether it hit in each cache and TLB level, latencies, and data source. Exposed as the <code>ibs_op</code> and <code>ibs_fetch</code> PMUs</td></tr>
<tr><td>Arm SPE (Statistical Profiling Extension)</td><td>Tags one operation every N operations and writes a record to a buffer when it completes</td><td>Address, latency, data source, and events such as TLB walk and mispredict. Exposed as <code>arm_spe_0</code>, with the interval set by <code>-c</code></td></tr>
</table>
<p>IBS and SPE sample <em>operations</em> rather than events: they pick ops at random and report what happened to them, so they show both the common case and the rare expensive one. PEBS samples a particular event, so it's the right tool when you already know which event matters. The <a href="#/perf-find-cause/silicon">Graviton example</a> uses SPE to find the load that walks the page table.</p>

<h3 id="sec-mem">Load Latency with Perf Mem</h3>
<p><code>perf mem</code> wraps the right precise mechanism for this CPU and reports loads and stores by data source:</p>
<pre><code>$ perf mem record ./sim trace.gz
$ perf mem report --sort=mem,sym,dso</code></pre>
<ul>
<li>Each sample has a <strong>data source</strong> (L1, line fill buffer, L2, L3, local or remote DRAM, another core's cache with a modified line), a <strong>latency</strong> (the weight, in cycles), the data address, and the instruction.</li>
<li>On Intel, the load-latency PEBS event only samples loads slower than a threshold, 30 cycles by default (<code>--ldlat</code> changes it). Fast L1 and L2 hits are mostly missing from the profile by design.</li>
<li>Sort by total weight (samples × latency) to see which loads cost the most latency in aggregate. Remember that latency isn't stall time: overlapping misses (high <a href="#/perf-find-cause/mem-concurrency">memory-level parallelism</a>) cost less than their latencies add up to.</li>
</ul>

<h3 id="sec-c2c">False Sharing with Perf C2C</h3>
<p>When two cores write different variables on the same cache line, the line bounces between their caches in Modified state (see <a href="#/r/coh">cache coherence</a>), and every access after the other core's write is a coherence miss. <code>perf c2c</code> (cache to cache) finds this:</p>
<pre><code>$ perf c2c record ./sim -j 8
$ perf c2c report --stdio</code></pre>
<ul>
<li>It samples loads and stores with their data addresses and groups them by cache line.</li>
<li>Lines are ranked by <strong>HITM</strong> loads: loads that hit a line Modified in another core's cache. Many HITMs on one line means it's being bounced.</li>
<li>For each hot line it lists the offsets within the line, the code that touched each one, and which CPUs did. Different offsets written by different threads is false sharing. One offset written by all is true sharing.</li>
</ul>
<p>The fix for false sharing is to give each thread's data its own line, with <code>alignas(64)</code> or padding. On Intel cores the L2's adjacent-line prefetcher fetches lines in 128 B pairs, so 128 B separation is the safer choice there.</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>You run <code>perf mem</code> on a simulator and summarize the load samples by data source. Which source costs the most load latency in total, and what does that number not tell you?</p><p>Given (Intel Golden Cove, default 30-cycle latency threshold):</p><ul><li>L3 hit: 6,200 samples, average latency 78 cycles</li><li>Line fill buffer hit: 2,900 samples, average latency 52 cycles</li><li>Local DRAM: 1,800 samples, average latency 410 cycles</li><li>Another core's cache, line Modified (HITM): 300 samples, average latency 190 cycles</li><li>Every sample stands for the same number of loads</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Weight per source.</strong> Samples times average latency gives each source's total sampled latency.<div class="math chain"><span>\(\displaystyle W_{\text{L3}} = 6{,}200\ \text{samples} \times \frac{78\ \text{cycles}}{1\ \text{sample}} \)</span><span>\(\displaystyle = 483{,}600\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle W_{\text{LFB}} = 2{,}900\ \text{samples} \times \frac{52\ \text{cycles}}{1\ \text{sample}} \)</span><span>\(\displaystyle = 150{,}800\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle W_{\text{DRAM}} = 1{,}800\ \text{samples} \times \frac{410\ \text{cycles}}{1\ \text{sample}} \)</span><span>\(\displaystyle = 738{,}000\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle W_{\text{HITM}} = 300\ \text{samples} \times \frac{190\ \text{cycles}}{1\ \text{sample}} \)</span><span>\(\displaystyle = 57{,}000\ \text{cycles} \)</span></div></li><li><strong>Total.</strong><div class="math chain"><span>\(\displaystyle W = 483{,}600\ \text{cycles} + 150{,}800\ \text{cycles} + 738{,}000\ \text{cycles} + 57{,}000\ \text{cycles} \)</span><span>\(\displaystyle = 1{,}429{,}400\ \text{cycles} \)</span></div></li><li><strong>Shares.</strong><div class="math chain"><span>\(\displaystyle \frac{W_{\text{DRAM}}}{W} = \frac{738{,}000\ \text{cycles}}{1{,}429{,}400\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{51.6\%} \)</span></div><div class="math chain"><span>\(\displaystyle \frac{W_{\text{L3}}}{W} = \frac{483{,}600\ \text{cycles}}{1{,}429{,}400\ \text{cycles}} \)</span><span>\(\displaystyle \approx 33.8\% \)</span></div>LFB hits are about 10.5% and HITM about 4.0%. DRAM has the fewest samples apart from HITM but the most total latency.</li><li><strong>What it doesn't tell you.</strong> Latency isn't stall time. If the DRAM misses overlap each other, the core waits far less than their summed latency, and if they're a dependent chain, it waits for all of it. Loads under 30 cycles, the L1 and most L2 hits, aren't in the profile at all. Line fill buffer hits are loads to a line already being fetched, so they're part of the same misses. Next, look at which instructions the DRAM samples land on (<code>--sort=sym,mem</code>) and check memory-level parallelism with counters before deciding between prefetching and changing the data layout.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>You want to profile loads with Arm SPE on a Graviton3 core without flooding the disk. What sampling interval do you choose, and why add jitter?</p><p>Given:</p><ul><li>Core: Neoverse V1 at 2.6 GHz, running at an IPC of 1.8 instructions/cycle</li><li>Treat one SPE operation as one instruction</li><li>Each SPE record: 64 B</li><li>Budget: 20 MB/s of SPE data per core</li><li>A first try with an interval of 1024 operations</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Operation rate.</strong><div class="math chain"><span>\(\displaystyle r = \frac{1.8\ \text{ops}}{1\ \text{cycle}} \times \frac{2.6 \times 10^{9}\ \text{cycles}}{1\ \text{s}} \)</span><span>\(\displaystyle = 4.68 \times 10^{9}\ \text{ops/s} \)</span></div></li><li><strong>Data rate at an interval of 1024.</strong> One record per 1024 operations.<div class="math chain"><span>\(\displaystyle R_{1024} = \frac{4.68 \times 10^{9}\ \text{ops}}{1\ \text{s}} \times \frac{1\ \text{record}}{1024\ \text{ops}} \times \frac{64\ \text{B}}{1\ \text{record}} \)</span><span>\(\displaystyle \approx 292.5\ \text{MB/s} \)</span></div>About 15 times the budget.</li><li><strong>Interval that fits the budget.</strong> Solve the same product for the interval.<div class="math chain"><span>\(\displaystyle N = \frac{4.68 \times 10^{9}\ \text{ops}}{1\ \text{s}} \times \frac{64\ \text{B}}{1\ \text{record}} \times \frac{1\ \text{s}}{20 \times 10^{6}\ \text{B}} \)</span><span>\(\displaystyle = 14{,}976\ \frac{\text{ops}}{\text{record}} \)</span></div>Round up to a convenient value, such as <strong>16,384</strong> (<code>-c 16384</code>), which gives about 18.3 MB/s.</li><li><strong>Jitter.</strong> A fixed interval can fall into step with a loop whose length divides it, sampling the same few instructions forever. <code>arm_spe_0/jitter=1/</code> randomizes the low bits of each interval so every operation has a fair chance. <code>load_filter=1</code> can also keep only loads, which cuts the data further if loads are all you need.</li></ol>`
      },
      {
        q: String.raw`<p><code>perf c2c report</code> on your multi-threaded simulator shows one cache line with the most HITM loads by far. What do you look for in its details, and how do you fix it?</p><p>Given:</p><ul><li>The line holds an array <code>uint64_t retired[8]</code>, one counter per worker thread, each incremented every simulated cycle</li><li>8 worker threads, each pinned to its own core of one Intel socket</li><li>Throughput barely improves from 4 to 8 threads</li></ul>`,
        a: String.raw`<p>In the line's details, check the offsets: each of 0x00, 0x08, through 0x38 should be written by a different thread, from the same increment instruction, with HITM loads on all of them. Different offsets per thread means false sharing: no data is actually shared, but each increment needs the line in Modified state, so the line moves between 8 cores on almost every simulated cycle and each increment pays a cross-core transfer instead of an L1 hit. That's why adding threads stops helping. The fix is to give each counter its own line, padding each thread's counter to 128 B on Intel (the adjacent-line prefetcher pairs 64 B lines), or better, keep a thread-local counter and add it to the shared total only at the end. Rerun <code>perf c2c</code> to confirm the HITMs on that line are gone, and check that throughput now scales.</p>`
      },
      {
        q: String.raw`<p>You sample L3 misses in your simulator's cache-tag lookup, and <code>perf annotate</code> shows the listing below. Which instruction is really responsible for the misses, why do the samples sit where they do, and what command fixes the attribution?</p><pre><code> Percent │ lookup():
    0.3  │ 10:  mov    rdx,QWORD PTR [rdi+0x8]     # e->tag
   47.9  │      add    r8,0x1                      # probe counter
    1.1  │      cmp    rdx,rsi
    0.4  │      je     40                          # taken on a tag match
    2.2  │      add    rdi,0x20                    # next entry
    0.7  │      cmp    rdi,r9
    0.2  │      jne    10
         │      ...
   44.6  │ 40:  mov    eax,DWORD PTR [rdi+0x10]    # e->value
    2.6  │      ret</code></pre><p>Given:</p><ul><li>Machine: Intel Ice Lake server</li><li>Command: <code>perf record -e mem_load_retired.l3_miss -c 20011 ./sim</code>, with no precise modifier</li><li>Entries are 32 B, aligned to 32 B, with the tag at offset 0x8 and the value at offset 0x10</li><li>Most lookups hit on the first entry probed</li><li><code>mem_load_retired.l3_miss</code> counts retired loads whose data came from beyond the L3, and a load that finds its line already being fetched counts as a fill-buffer hit instead</li></ul>`,
        a: String.raw`<p>The tag load <code>mov rdx,[rdi+0x8]</code> is responsible for nearly all of it, even though it shows 0.3%. The <code>add r8,0x1</code> touches no memory, so its 47.9% is skid. This event counts when the missing load retires. The load spent hundreds of cycles at the head of the ROB waiting on DRAM while the instructions behind it executed, so when it retires, the <code>add</code> and the ones after it retire in the same burst, and by the time the overflow interrupt is taken, retirement has moved past the load. When the tag matches, the burst also carries through <code>cmp</code> and the taken <code>je</code>, and the interrupt lands at the branch target, the <code>mov eax,[rdi+0x10]</code> at 40. That instruction is a load, so it looks guilty, but its value is in the same 32 B entry, and so the same 64 B line, as the tag that was just fetched. It can't miss the L3 itself (it hits L1 or the fill buffer), so its 44.6% is skid across a taken branch too. The two piles add up to about 92% for one load. To prove it, record with PEBS so each sample carries the exact instruction: <code>perf record -e mem_load_retired.l3_miss:pp -c 20011 ./sim</code> (or <code>perf mem record</code>, which also gives the data address and latency), then <code>perf annotate lookup</code>. The misses should move onto the tag load. The fix in the simulator is then about the tag array's locality, for example a separate dense tag array, rather than about the value read.</p>`
      }
    ]
  }
},

{
  id: "prof-workflow",
  region: "prof",
  title: "Profiling Workflow and Pitfalls",
  sections: [
    { id: "setup", label: "Setting Up the Machine" },
    { id: "loop", label: "The Profiling Loop" },
    { id: "compare", label: "Comparing Two Builds" },
    { id: "traps", label: "Common Traps" },
    { id: "more", label: "Other Subcommands Worth Knowing" }
  ],
  body: String.raw`
<p>The commands on the earlier pages are the easy part. Most wrong conclusions from perf come from a noisy machine, a build that isn't the one you ship, or a difference smaller than the noise.</p>

<h3 id="sec-setup">Setting Up the Machine</h3>
<ul>
<li><strong>Check that counters exist:</strong> <code>perf stat -e cycles,instructions true</code>. In a VM or under WSL2, hardware events may show <code>&lt;not supported&gt;</code>, and only software events and timer sampling work.</li>
<li><strong>Pin the work:</strong> <code>taskset -c 4 ./sim</code> keeps the thread on one core, so it doesn't migrate and lose its caches, and its counters aren't shared with another process.</li>
<li><strong>Keep the sibling thread idle:</strong> with Hyper-Threading, another process on the same core's other thread shares the caches, the ROB, and the ports. Pin to a core whose sibling is idle, or turn SMT off for benchmarking.</li>
<li><strong>Control frequency:</strong> turbo depends on temperature and how many cores are busy, so run time varies from run to run. Either compare cycles, or fix the clock (<code>cpupower frequency-set -g performance</code>, and disable turbo for timing runs).</li>
<li><strong>Warm up:</strong> the first run reads the binary and the trace from disk. Do one untimed run first, or use <code>perf stat -r</code> and check that the first run isn't an outlier.</li>
<li><strong>Profile the build you ship:</strong> <code>-O2</code> or <code>-O3</code> with the same flags, plus <code>-g</code> for debug info and <code>-fno-omit-frame-pointer</code>. A <code>-O0</code> profile is mostly about code the optimizer would have removed.</li>
</ul>

<h3 id="sec-loop">The Profiling Loop</h3>
<ol>
<li><strong>Count:</strong> <code>perf stat -r 5</code> with cycles, instructions, and top-down level 1. Write down cycles and IPC.</li>
<li><strong>Locate:</strong> <code>perf record -g</code>, then <code>perf report --no-children</code> for the hottest functions and the Children view for the hottest subtrees.</li>
<li><strong>Explain:</strong> <code>perf annotate</code> on the top function, and precise events or <code>perf mem</code> for the bottleneck category that level 1 showed.</li>
<li><strong>Change one thing</strong> and go back to step 1. Compare against the numbers you wrote down, not against memory.</li>
</ol>

<h3 id="sec-compare">Comparing Two Builds</h3>
<ul>
<li><strong>Counts:</strong> <code>perf stat -r 10</code> on each build gives a mean and a standard error. A difference is real only if it is large compared to the two errors combined (see the guided problem below and <a href="#/math-ci/paired">paired comparisons</a>). Alternating the builds (A, B, A, B) instead of running all of A then all of B keeps slow drifts like temperature out of the comparison.</li>
<li><strong>Profiles:</strong> <code>perf diff perf.data.old perf.data</code> lines up the two profiles by symbol and shows each function's share before and after, and the change. Functions that got more expensive, or that appeared, are where to look.</li>
<li><strong>Instructions:</strong> for a deterministic program, instructions retired barely change from run to run, so a change in instruction count is a reliable sign of a change in the work done, even when time is noisy.</li>
</ul>

<h3 id="sec-traps">Common Traps</h3>
<ul>
<li><strong>Amdahl's law:</strong> making a function with 8% of the time 25% faster saves at most 8% × 25% = 2% of the total. Check the function's share before spending a day on it.</li>
<li><strong>Startup and teardown:</strong> a short run measures parsing the trace and freeing memory more than simulating. Profile a run long enough that the steady state dominates, or start recording at the right time (<code>perf record -D 2000</code> delays 2 s, and <code>--control</code> lets the program turn recording on and off).</li>
<li><strong>Multiplexing:</strong> a count with a percentage after it is an estimate, and ratios of ungrouped events can be wrong (see <a href="#/prof-how/multiplex">multiplexing</a>).</li>
<li><strong>Skid:</strong> the instruction after the expensive one gets the blame in ordinary sampling (see <a href="#/prof-precise/skid">skid</a>).</li>
<li><strong>Observer effect:</strong> high sample rates and DWARF call graphs slow the program and disturb its caches. Check that cycles under <code>perf record</code> are within a few percent of cycles under <code>perf stat</code>.</li>
<li><strong>Kernel and libraries:</strong> time in <code>memcpy</code>, <code>malloc</code>, or page faults is real time. Don't filter it out with <code>:u</code> without first checking how big it is.</li>
</ul>

<h3 id="sec-more">Other Subcommands Worth Knowing</h3>
<table>
<tr><th>Command</th><th>Use</th></tr>
<tr><td><code>perf top</code></td><td>A live, system-wide profile, like <code>top</code> for functions</td></tr>
<tr><td><code>perf trace</code></td><td>System calls with timing, like <code>strace</code> with much less overhead</td></tr>
<tr><td><code>perf sched record</code> / <code>perf sched latency</code></td><td>Scheduler delays: how long threads waited to run</td></tr>
<tr><td><code>perf lock</code></td><td>Kernel lock contention</td></tr>
<tr><td><code>perf probe</code></td><td>Add a dynamic trace point to any function, kernel or user (<code>perf probe -x ./sim Cache::flush</code>), then count or record it like any event</td></tr>
<tr><td><code>perf annotate --stdio</code> / <code>perf report --stdio</code></td><td>Text output to save next to results</td></tr>
</table>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A change to your simulator's event queue seems to make it faster. Is the cycle difference beyond the noise?</p><p>Given (each from <code>perf stat -r 10 -e cycles</code>, pinned, builds alternated):</p><ul><li>Build A (before): mean 3.112 × 10<sup>10</sup> cycles, <code>( +- 0.45% )</code></li><li>Build B (after): mean 3.071 × 10<sup>10</sup> cycles, <code>( +- 0.52% )</code></li><li>perf's ± is the standard error of the mean, as a share of that mean</li><li>The runs of the two builds are independent</li><li>Critical t value for 95% confidence with 18 degrees of freedom: 2.101</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>The difference.</strong><div class="math chain"><span>\(\displaystyle d = 3.112 \times 10^{10}\ \text{cycles} - 3.071 \times 10^{10}\ \text{cycles} \)</span><span>\(\displaystyle = 4.1 \times 10^{8}\ \text{cycles} \)</span></div>That's 4.1 × 10<sup>8</sup> / 3.112 × 10<sup>10</sup> ≈ 1.3% fewer cycles.</li><li><strong>Each standard error in cycles.</strong> Turn perf's percentages back into cycles.<div class="math chain"><span>\(\displaystyle SE_A = 0.0045 \times 3.112 \times 10^{10}\ \text{cycles} \)</span><span>\(\displaystyle = 1.4004 \times 10^{8}\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle SE_B = 0.0052 \times 3.071 \times 10^{10}\ \text{cycles} \)</span><span>\(\displaystyle \approx 1.5969 \times 10^{8}\ \text{cycles} \)</span></div></li><li><strong>Standard error of the difference.</strong> For independent means, variances add.<div class="math chain"><span>\(\displaystyle SE_d = \sqrt{(1.4004 \times 10^{8}\ \text{cycles})^{2} + (1.5969 \times 10^{8}\ \text{cycles})^{2}} \)</span><span>\(\displaystyle \approx 2.124 \times 10^{8}\ \text{cycles} \)</span></div></li><li><strong>Test statistic.</strong><div class="math chain"><span>\(\displaystyle t = \frac{4.1 \times 10^{8}\ \text{cycles}}{2.124 \times 10^{8}\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{1.93} \)</span></div></li><li><strong>Verdict.</strong> 1.93 is below 2.101, so at 95% confidence the 1.3% gain is <strong>not yet distinguishable from noise</strong>. It's likely real (the gap is almost two standard errors), so run more repeats, or reduce the noise first (fix the frequency, idle the sibling thread), and check that instructions retired didn't change, since equal work makes a cycle difference easier to trust.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A colleague rewrote the scheduler loop in your simulator, and a microbenchmark shows it 30% faster, but the full simulation barely speeds up. What speedup should they have expected, and what else could hide even that?</p><p>Given:</p><ul><li>Profile before the change: <code>schedule()</code> has 12% Self time, and almost nothing below it</li><li>Measured end-to-end gain: 0.5% fewer cycles</li><li>Assume the 30% applies to all of <code>schedule()</code>'s time in the full run</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Expected gain (Amdahl).</strong> Only 12% of the time gets 30% faster.<div class="math chain"><span>\(\displaystyle \text{saved} = 0.12 \times 0.30 \)</span><span>\(\displaystyle = 3.6\% \)</span></div><div class="math chain"><span>\(\displaystyle S = \frac{1}{1 - 0.12 \times 0.30} \)</span><span>\(\displaystyle \approx \mathbf{1.037} \)</span></div>So about 3.6% fewer cycles at best, not 30%.</li><li><strong>Why 0.5% instead of 3.6%.</strong><ul><li>The microbenchmark isn't the real workload: with a small queue the new code fits in L1, while in the full run its data competes with the cache model's arrays, so its 30% doesn't carry over (the stated assumption fails).</li><li>The cost moved instead of vanishing: for example, the new loop leaves more work, or more cache misses, for its callers or for the next function to touch the same data. <code>perf diff</code> of the two full-run profiles shows which functions grew.</li><li>The gain is within noise: 3.6% should be visible with <code>-r 10</code>, but 0.5% may not be, so check the standard errors.</li></ul></li><li><strong>Next.</strong> Profile the full run with both builds, compare <code>schedule()</code>'s cycles directly (its share times total cycles), and look at <code>perf diff</code> for where the rest went.</li></ol>`
      },
      {
        q: String.raw`<p>You try perf inside WSL2 on your laptop and <code>perf stat</code> prints <code>&lt;not supported&gt;</code> for cycles and instructions. What's going on, what can you still learn there, and where do you go for the rest?</p><p>Given:</p><ul><li>WSL2 runs Linux in a lightweight Hyper-V virtual machine</li><li>task-clock, page-faults, and context-switches print normal counts</li></ul>`,
        a: String.raw`<p>WSL2 is a virtual machine, and here its hypervisor doesn't expose the CPU's performance monitoring unit to the guest, so every hardware event is unsupported. Software events come from the kernel itself, so they work. You can still learn a lot: <code>task-clock</code> gives CPU time, page faults and context switches show memory and scheduling behaviour, and <code>perf record</code> falls back to <code>cpu-clock</code>, a timer-driven sample, which gives a good function-level profile of where time goes (though with no event other than time, and with more skid than cycle sampling). What you can't get is anything microarchitectural: IPC, cache and TLB misses, branch mispredicts, top-down, or precise sampling. For those, run on bare-metal Linux, or on a cloud instance that exposes the PMU (for example a full-socket or bare-metal instance), or use the vendor's tool on the Windows host (Intel VTune or AMD uProf), which read the counters directly when the host's virtualization-based security settings allow it.</p>`
      }
    ]
  }
}
]);
