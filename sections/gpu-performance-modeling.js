/* Section: GPU Performance Modeling
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "gperf"). */

section({
  id: "gperf",
  name: "GPU Performance Modeling",
  cap: "What a GPU model must capture, analytical models, and simulators",
  sections: [
    { id: "capture", label: "What a GPU Model Must Capture" },
    { id: "metrics", label: "Metrics" },
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: `
<p>Modeling a GPU uses the same tools as modeling a CPU (bounds, analytical models, cycle-level simulators, validation against counters), but the first-order effects are different. A CPU model has to get one thread's critical path right: branch prediction, the out-of-order window, and cache misses on that path. A GPU has no single critical path. Its model has to get two things right instead: how much parallelism is resident, and how well the memory system and the SM's shared resources turn it into throughput. The tiled matrix multiply from <a href="#/gpu-tiling">Tiling Through Shared Memory</a> showed every one of the effects below.</p>
<h3 id="sec-capture">What a GPU Model Must Capture</h3>
<ul>
<li><strong>Occupancy:</strong> how many warps and blocks fit per SM, from registers, shared memory, and thread limits. For the tiled kernel it's tiles in flight (<a href="#/gpu-occupancy/tiles-in-flight">Occupancy as Tiles in Flight</a>).</li>
<li><strong>Latency hiding:</strong> whether the resident work covers each wait. A barrier makes the unit a block rather than a warp (<a href="#/warp-sched/tiled-model">Latency Hiding in the Tiled Kernel</a>).</li>
<li><strong>Shared resources inside the SM:</strong> issue slots, shared-memory wavefronts, and the special-function units can each cap throughput far below the FP32 lanes (<a href="#/cuda-cores/tiled-issue">The Tiled Loop on One SM</a>).</li>
<li><strong>Memory efficiency:</strong> sectors per request from coalescing, bank conflicts in shared memory, and L2 hit rate (<a href="#/gpu-coalescing/tiled-loads">Loads in the Tiled Kernel</a>, <a href="#/gpu-smem/tiled-banks">Bank Conflicts in the Tiled Kernel</a>).</li>
<li><strong>Control efficiency:</strong> active lanes per warp instruction after divergence (<a href="#/warp-divergence/tiled-divergence">Divergence in the Tiled Kernel</a>).</li>
<li><strong>Bandwidth contention:</strong> queueing in the interconnect, L2 slices, and DRAM channels, which raises latency as load rises.</li>
<li><strong>Whole-kernel effects:</strong> waves and the tail of the last one, and launch gaps between kernels.</li>
</ul>
<h3 id="sec-metrics">Metrics</h3>
<ul>
<li><strong>IPC</strong> is counted in warp instructions per cycle per SM, with a ceiling of 4 on Volta and later (one per sub-partition). Thread-level IPC multiplies by active lanes per instruction.</li>
<li><strong>Speed of light:</strong> Nsight Compute reports each unit's throughput as a percentage of its peak (SM, L1, L2, DRAM). The highest one is usually the bottleneck.</li>
<li><strong>Achieved occupancy</strong> versus theoretical occupancy shows whether blocks actually fill the SMs (tail effects and imbalance lower the achieved number).</li>
</ul>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/gpu-models">Analytical Models and Simulators</a>: the roofline at each memory level, the MWP-CWP model, interval models for warps, cycle-level simulators such as GPGPU-Sim and Accel-Sim, and every model applied to the tiled kernel against a measurement.</li>
</ul>
<p>For CPU-side counterparts, see <a href="#/perf-analytical">Analytical Performance Models</a> and <a href="#/perf-validation">Validating a Performance Model</a>.</p>`,
  practice: {
    guided: [
      {
        q: `<p>What fraction of an L40 SM's issue slots and of its thread-instruction capacity does this kernel use?</p><p>Given:</p><ul><li>Nsight Compute reports 2.6 warp instructions issued per cycle per SM</li><li>Average active threads per warp instruction: 28</li><li>The SM has 4 schedulers, each issuing at most 1 warp instruction (32 threads) per cycle</li></ul>`,
        a: `<ol class="steps"><li><strong>Issue slots.</strong> The SM can issue 4 warp instructions per cycle.<div class="math chain"><span>\\(\\displaystyle u_{\\text{issue}} = \\frac{2.6\\ \\text{warp instr./cycle}}{4\\ \\text{warp instr./cycle}} \\)</span><span>\\(\\displaystyle = \\mathbf{65\\%} \\)</span></div></li><li><strong>Thread instructions per cycle.</strong><div class="math chain"><span>\\(\\displaystyle n = 2.6\\ \\frac{\\text{warp instr.}}{\\text{cycle}} \\times 28\\ \\frac{\\text{threads}}{\\text{warp instr.}} \\)</span><span>\\(\\displaystyle = 72.8\\ \\text{thread instr./cycle} \\)</span></div></li><li><strong>Share of thread-instruction capacity.</strong> The capacity is 4 × 32 = 128 per cycle.<div class="math chain"><span>\\(\\displaystyle u_{\\text{thread}} = \\frac{72.8\\ \\text{thread instr./cycle}}{4 \\times 32\\ \\text{thread instr./cycle}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{56.9\\%} \\)</span></div>Divergence and partial warps cost the gap between the two: only 28 of 32 lanes, 87.5%, do work in each issued instruction.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>On a CPU you can build a CPI stack by charging each cycle to the oldest instruction's reason for not retiring. Why doesn't that carry over to a GPU directly, and how would you build an equivalent stall breakdown for an SM?</p>`,
        a: `<p>A CPU core's stall stack works because one thread's commit point defines whether a cycle did useful work. An SM sub-partition has up to 16 warps, and a cycle is lost only when <em>none</em> of them is eligible. Charging the cycle to one warp is arbitrary, and warps stalled while another issues cost nothing.</p><p>Two workable alternatives:</p><ul><li><strong>Issue-slot accounting:</strong> per scheduler per cycle, either a warp issued (useful) or the slot was lost. Charge each lost slot to the reason of the warp that would have issued next (for example the oldest under a GTO policy), or split it fractionally across all stalled warps' reasons. This gives a stack that sums to total cycles.</li><li><strong>Warp-state sampling</strong> (what Nsight Compute does): sample every warp's state periodically and report the distribution of reasons. It shows where warps spend time, not which stalls cost throughput, so a large Long Scoreboard share only matters when issue slots are also being lost.</li></ul>`
      }
    ]
  }
}, [
{
  id: "gpu-models",
  region: "gperf",
  title: "Analytical Models and Simulators",
  sections: [
    { id: "roofline", label: "Rooflines at Every Level" },
    { id: "mwp-cwp", label: "The MWP-CWP Model" },
    { id: "interval", label: "Interval Models for Warps" },
    { id: "simulators", label: "Cycle-Level Simulators" },
    { id: "tiled-model", label: "Predicting the Tiled Kernel" },
    { id: "validation", label: "Validating a GPU Model" }
  ],
  body: `
<p>GPU models range from a one-line roofline to cycle-level simulation of every warp. The cheap ones answer "what bounds this kernel," the expensive ones answer "what happens if we change the hardware." Both kinds matter because they fail differently: a bound is fast and always right about what it covers, but it covers only one resource at a time.</p>
<h3 id="sec-roofline">Rooflines at Every Level</h3>
<p>The basic <a href="#/gen-gpus/roofline">roofline</a> uses HBM bandwidth. A <strong>hierarchical roofline</strong> adds a ceiling for each level the kernel's data passes through, each with its own arithmetic intensity (FLOPs per byte moved at that level):</p>
<div class="math">\\[ P \\le \\min\\left(P_{\\text{peak}},\\ \\text{AI}_{\\text{L1}} \\cdot B_{\\text{L1}},\\ \\text{AI}_{\\text{L2}} \\cdot B_{\\text{L2}},\\ \\text{AI}_{\\text{HBM}} \\cdot B_{\\text{HBM}}\\right) \\]</div>
<p>A kernel with good HBM intensity can still be bound by L2 if its blocks reread the same data from L2 many times. Nsight Compute can plot this per kernel. The roofline says nothing about latency: a kernel with too few warps sits below every ceiling.</p>
<h3 id="sec-mwp-cwp">The MWP-CWP Model</h3>
<p>Hong and Kim's model (ISCA 2009) asks whether memory or computation limits an SM's warps by comparing two degrees of parallelism:</p>
<ul>
<li><strong>Memory warp parallelism (MWP):</strong> how many warps can have memory requests in flight at once. It's the smallest of latency over the departure delay between successive warps' requests, the bandwidth limit, and the number of warps N.</li>
<li><strong>Computation warp parallelism (CWP):</strong> how many warps can compute while one waits on memory, (memory cycles + compute cycles) / compute cycles per warp, capped at N.</li>
</ul>
<p>In a simplified form, for one scheduler with N warps, each doing C compute cycles and M memory periods of latency L:</p>
<ul>
<li><strong>CWP ≤ MWP (compute-bound):</strong> memory is fully overlapped, T ≈ N · C + L.</li>
<li><strong>CWP &gt; MWP (memory-bound):</strong> memory periods go MWP at a time, T ≈ M · L · N / MWP + C.</li>
</ul>
<p>Example: N = 8 warps, M = 10, L = 500, and bandwidth allows MWP = 4. With C = 2,000, CWP = (5,000 + 2,000) / 2,000 = 3.5, which is ≤ 4, so T ≈ 8 × 2,000 + 500 = 16,500 cycles. With C = 200, CWP = 26, capped at 8, which exceeds 4: T ≈ 10 × 500 × 8 / 4 + 200 = 10,200 cycles, and adding compute up to the crossover point would be free. The original model also handles synchronization and uncoalesced accesses, which change the departure delay.</p>
<h3 id="sec-interval">Interval Models for Warps</h3>
<p>GPUMech (Huang et al., MICRO 2014) carries <a href="#/perf-analytical">interval analysis</a> over from CPUs. It profiles one representative warp's instruction trace into intervals of issue separated by stall events, then models how the scheduler interleaves many such warps under a given policy (round-robin or GTO), and adds a queueing model for memory contention. That captures effects MWP-CWP averages away, such as warps that all stall together under round-robin.</p>
<h3 id="sec-simulators">Cycle-Level Simulators</h3>
<ul>
<li><strong>GPGPU-Sim</strong> (Bakhoda et al., ISPASS 2009): execution-driven simulation of PTX (and later SASS) with configurable SMs, schedulers, caches, interconnect, and DRAM. The standard research platform for over a decade.</li>
<li><strong>Accel-Sim</strong> (Khairy et al., ISCA 2020): trace-driven simulation of SASS collected on real hardware with NVBit, on top of a reworked GPGPU-Sim performance model, with a microbenchmark-driven tuner that fits the configuration to a specific GPU. Simulating the real machine code instead of PTX removes the compiler mismatch that dominated older error.</li>
<li><strong>Sampling:</strong> full kernels are too long to simulate end to end at large scale, so studies simulate representative kernels or thread-block subsets, the GPU analog of <a href="#/spec-cpu">SimPoint</a>-style sampling on CPUs.</li>
</ul>
<h3 id="sec-tiled-model">Predicting the Tiled Kernel</h3>
<p>Simon Boehm measured the 32 × 32 shared-memory kernel at 2,980 GFLOP/s on an RTX A6000, multiplying 4,092 × 4,092 FP32 matrices (see <a href="#/gpu-tiling/speed">How Much Faster Tiling Is</a>). Here is what each model on this page predicts for it, using the A6000's specifications (84 SMs, 128 FP32 lanes per SM, 1.80 GHz, 38.7 TFLOP/s, 768 GB/s) and NVIDIA's per-SM limits for compute capability 8.6:</p>
<div class="tbl"><table>
<tr><th>Model</th><th>What it counts</th><th>Prediction</th></tr>
<tr><td>Compute roofline</td><td>FP32 lanes only</td><td>38.7 TFLOP/s</td></tr>
<tr><td>HBM roofline</td><td>\\(T/4 = 8\\) FLOP/B if every tile load went to DRAM, × 768 GB/s</td><td>6.1 TFLOP/s</td></tr>
<tr><td>Shared-memory ceiling</td><td>2 wavefronts per warp FMA, 1 per cycle (<a href="#/cuda-cores/tiled-issue">The Tiled Loop on One SM</a>)</td><td>38.7 / 8 ≈ 4.8 TFLOP/s</td></tr>
<tr><td>Issue-slot ceiling</td><td>3 instructions per warp FMA, 4 per cycle</td><td>38.7 / 3 ≈ 12.9 TFLOP/s</td></tr>
<tr><td>Block-level latency model</td><td>The shared-memory ceiling times the busy fraction \\(C / (C + L)\\) for 1 block per SM</td><td>About 3.9 to 4.3 TFLOP/s</td></tr>
<tr><td>Measured (Boehm)</td><td></td><td>2.98 TFLOP/s</td></tr>
</table></div>
<ul>
<li><strong>The HBM roofline doesn't apply as stated.</strong> It assumes every tile load misses in L2, but the matrices are 67 MB each and the blocks running at once share most of their rows and columns, so most tile loads hit in L2. Its 6.1 TFLOP/s is a worst case, and the kernel runs well below it anyway.</li>
<li><strong>The shared-memory ceiling binds among the throughput bounds,</strong> at 4.8 TFLOP/s, and the measurement is 62% of it. That's the right order of magnitude from one line of arithmetic, which is what a bound is for.</li>
<li><strong>Latency explains part of the gap.</strong> A 1,024-thread block leaves room for only one block per SM (the limit is 1,536 threads), so every phase's wait for its tile loads is exposed. One phase is 32 warps × 32 warp FMAs × 2 wavefronts = 2,048 cycles of shared-memory work. Taking Ampere's measured L2 and global latencies (261.5 and 466.3 cycles on the A100, from Luo et al.) as the wait, the busy fraction is 2,048 / 2,309.5 ≈ 89% to 2,048 / 2,514.3 ≈ 81%, which brings the prediction to 3.9 to 4.3 TFLOP/s.</li>
<li><strong>The remaining 24 to 31% is what the models leave out:</strong> the load phase's own instructions and shared-memory stores, address arithmetic and loop overhead in the inner loop, warps reaching the barrier at different times, and any shared-memory pipe limit tighter than one wavefront per cycle. No model on this page separates those, and that's the point where you stop modeling and measure: Nsight Compute's stall reasons and pipe utilization show which one it is.</li>
</ul>
<p>The exercise shows the usual division of labor. Bounds find the binding resource and the order of magnitude quickly. A model with one level of mechanism (here, exposed latency) closes part of the gap. The last 25 to 30% needs either a cycle-level simulator or a profiler, and it's where most of the interesting performance work happens.</p>
<h3 id="sec-validation">Validating a GPU Model</h3>
<ul>
<li><strong>Microbenchmarks first:</strong> pointer chases for latency at each level, streaming kernels for bandwidth, and dependent-instruction chains for pipeline latencies (the method of Jia et al.). These pin down parameters before any workload runs.</li>
<li><strong>Correlate cycles and counters:</strong> compare not just kernel time but L1 and L2 hit rates, DRAM bytes, and instructions issued against Nsight Compute. Right cycles from wrong counters means the errors cancel.</li>
<li><strong>Cover both regimes:</strong> compute-bound and memory-bound kernels stress different parts of the model, and a model tuned only on GEMMs will be wrong on stencils.</li>
</ul>
<p class="refs">References: Hong and Kim, "An Analytical Model for a GPU Architecture with Memory-Level and Thread-Level Parallelism Awareness," ISCA 2009 · Huang, Lee, Kim, and Lee, "GPUMech: GPU Performance Modeling Technique Based on Interval Analysis," MICRO 2014 · Bakhoda, Yuan, Fung, Wong, and Aamodt, "Analyzing CUDA Workloads Using a Detailed GPU Simulator," ISPASS 2009 · Khairy, Shen, Aamodt, and Rogers, "Accel-Sim: An Extensible Simulation Framework for Validated GPU Modeling," ISCA 2020 · Williams, Waterman, and Patterson, "Roofline," CACM 2009 · Simon Boehm, CUDA matrix multiply worklog (siboehm.com, 2022), kernel 3 · NVIDIA, <em>Ampere GA102</em> architecture whitepaper (RTX A6000 specifications) · Luo et al., "Benchmarking and Dissecting the Nvidia Hopper GPU Architecture," IPDPS 2024 (A100 latencies) · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4</p>`,
  practice: {
    guided: [
      {
        q: `<p>Using the simplified MWP-CWP model, is this kernel compute- or memory-bound, and how long does one scheduler take? Repeat with half the compute.</p><p>Given:</p><ul><li>N = 12 warps on one scheduler</li><li>Each warp: M = 6 memory periods of L = 400 cycles each, and C = 600 compute cycles in total (then C = 300 for the repeat)</li><li>Departure delay between successive warps' requests: 25 cycles</li><li>Bandwidth limits MWP to 6</li><li>MWP = min(L / departure delay, bandwidth limit, N), and CWP = min((M · L + C) / C, N)</li><li>If CWP ≤ MWP, T ≈ N · C + L. Otherwise T ≈ M · L · N / MWP + C</li></ul>`,
        a: `<ol class="steps"><li><strong>MWP.</strong><div class="math chain"><span>\\(\\displaystyle \\text{MWP} = \\min\\left(\\frac{400\\ \\text{cycles}}{25\\ \\text{cycles}},\\ 6,\\ 12\\right) \\)</span><span>\\(\\displaystyle = \\min(16,\\ 6,\\ 12) = 6 \\)</span></div></li><li><strong>CWP with C = 600.</strong><div class="math chain"><span>\\(\\displaystyle \\text{CWP} = \\frac{6 \\times 400\\ \\text{cycles} + 600\\ \\text{cycles}}{600\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = 5 \\)</span></div>5 ≤ 6, so the kernel is <strong>compute-bound</strong>.<div class="math chain"><span>\\(\\displaystyle T = 12 \\times 600\\ \\text{cycles} + 400\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = \\mathbf{7{,}600}\\ \\textbf{cycles} \\)</span></div></li><li><strong>CWP with C = 300.</strong><div class="math chain"><span>\\(\\displaystyle \\text{CWP} = \\frac{6 \\times 400\\ \\text{cycles} + 300\\ \\text{cycles}}{300\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = 9 \\)</span></div>9 is under the cap of 12 and above MWP = 6, so the kernel is <strong>memory-bound</strong>.<div class="math chain"><span>\\(\\displaystyle T = \\frac{6 \\times 400\\ \\text{cycles} \\times 12}{6} + 300\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = \\mathbf{5{,}100}\\ \\textbf{cycles} \\)</span></div></li><li><strong>Check.</strong> The compute-bound formula would give 12 × 300 cycles + 400 cycles = 4,000 cycles, less than 5,100, so memory really is the binding term. Halving the compute saved only 33% of the time.</li></ol>`
      },
      {
        q: `<p>Predict the 32 × 32 tiled matrix multiply's throughput on an RTX 4090 with the bounds from this page. Which one binds if every tile load goes to DRAM, and which if the tile loads hit in L2?</p><p>Given:</p><ul><li>RTX 4090: 128 SMs, 128 FP32 lanes per SM, 2.52 GHz, 82.6 TFLOP/s FP32, 1,008 GB/s</li><li>Each SM holds at most 1,536 threads, so one 1,024-thread block fits</li><li>Inner loop: 2 shared-memory wavefronts per warp FMA, at 1 wavefront per cycle per SM, against 4 warp FMAs per cycle on the lanes</li><li>Intensity against DRAM if every tile load misses: 8 FLOP/B</li><li>One phase per block is 2,048 cycles of shared-memory work, followed by a wait for the next tiles</li><li>Wait per phase: 541.5 cycles from DRAM, 273.0 cycles from L2 (measured)</li><li>Busy fraction with 1 block per SM: \\(C / (C + L)\\)</li></ul>`,
        a: `<ol class="steps"><li><strong>Shared-memory ceiling.</strong> Half a warp FMA per cycle against 4.<div class="math chain"><span>\\(\\displaystyle P_{\\text{smem}} = 82.6\\ \\text{TFLOP/s} \\times \\frac{1/2\\ \\text{warp FMA}}{4\\ \\text{warp FMAs}} \\)</span><span>\\(\\displaystyle \\approx 10.3\\ \\text{TFLOP/s} \\)</span></div></li><li><strong>DRAM roofline, all misses.</strong><div class="math chain"><span>\\(\\displaystyle P_{\\text{DRAM}} = 8\\ \\frac{\\text{FLOP}}{\\text{B}} \\times 1{,}008\\ \\frac{\\text{GB}}{\\text{s}} \\)</span><span>\\(\\displaystyle \\approx 8.06\\ \\text{TFLOP/s} \\)</span></div></li><li><strong>Latency, all misses.</strong> One block per SM, so the wait is exposed.<div class="math chain"><span>\\(\\displaystyle P_{\\text{lat}} = \\frac{82.6\\ \\text{TFLOP/s}}{8} \\times \\frac{2{,}048\\ \\text{cycles}}{2{,}048\\ \\text{cycles} + 541.5\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx 8.16\\ \\text{TFLOP/s} \\)</span></div>With every load going to DRAM, the DRAM roofline binds, just below the latency estimate: about <strong>8.1 TFLOP/s</strong>. The two bounds are really the same limit seen twice. Each block moves two 32 × 32 float tiles, 8,192 B, per 2,589.5-cycle phase, about 3.16 B per cycle per SM. That's slightly more than the 1,008 GB/s / (128 SMs × 2.52 GHz) = 3.125 B per cycle each SM gets, so the wait stretches past 541.5 cycles until bandwidth sets the pace.</li><li><strong>Latency, L2 hits.</strong> DRAM then only sees the compulsory traffic, and the roofline stops binding.<div class="math chain"><span>\\(\\displaystyle P_{\\text{lat}} = \\frac{82.6\\ \\text{TFLOP/s}}{8} \\times \\frac{2{,}048\\ \\text{cycles}}{2{,}048\\ \\text{cycles} + 273.0\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{9.1}\\ \\textbf{TFLOP/s} \\)</span></div></li></ol><p>Either way the prediction is about 10 to 11% of peak, and on the A6000 the measured kernel reached only 70 to 76% of the same models' prediction, so expect the real kernel lower. Two ways out show up directly in the bounds: smaller blocks (several per SM) hide the wait, and register blocking raises FMAs per wavefront, which lifts the shared-memory ceiling itself.</p>`
      }
    ],
    interview: [
      {
        q: `<p>A kernel on an L40 does 6 FP32 FLOPs per byte read from DRAM and 1 FLOP per byte read from L2. Using a hierarchical roofline, which level bounds it and at what rate? What would you change in the kernel?</p><p>Given:</p><ul><li>FP32 peak on the CUDA cores: 90.5 TFLOP/s</li><li>DRAM bandwidth: 864 GB/s</li><li>Assume an effective L2 bandwidth of 4 TB/s</li><li>The kernel doesn't use Tensor Cores, and L1 isn't a limit</li></ul>`,
        a: `<ol class="steps"><li><strong>DRAM ceiling.</strong><div class="math chain"><span>\\(\\displaystyle P_{\\text{DRAM}} = 6\\ \\frac{\\text{FLOP}}{\\text{B}} \\times 864\\ \\frac{\\text{GB}}{\\text{s}} \\)</span><span>\\(\\displaystyle \\approx 5.18\\ \\text{TFLOP/s} \\)</span></div></li><li><strong>L2 ceiling.</strong><div class="math chain"><span>\\(\\displaystyle P_{\\text{L2}} = 1\\ \\frac{\\text{FLOP}}{\\text{B}} \\times 4\\ \\frac{\\text{TB}}{\\text{s}} \\)</span><span>\\(\\displaystyle = 4.0\\ \\text{TFLOP/s} \\)</span></div></li><li><strong>The bound.</strong> The compute ceiling is 90.5 TFLOP/s, so the minimum is the L2 ceiling: <strong>4.0 TFLOP/s</strong>, about 4.4% of peak, even though DRAM traffic alone would allow about 30% more.</li></ol><p>The L2 intensity is 6× below the DRAM intensity, so each byte from DRAM is read from L2 about 6 times: blocks are rereading data that a larger on-chip tile would keep. Fixes: larger shared-memory tiles or register blocking so each block reuses more per L2 read, thread block clusters sharing tiles through distributed shared memory on Hopper, and rasterizing the block order so blocks that share data run together.</p>`
      },
      {
        q: `<p>Your GPU simulator matches hardware within 5% on GEMMs but runs memory-bound kernels 30% faster than the real GPU. List the likely causes in the order you'd check them, with the measurement that tests each.</p>`,
        a: `<ol><li><strong>DRAM timing and scheduling:</strong> compare a streaming kernel's achieved bandwidth, simulated against measured. If simulated bandwidth is too high, fix bank, refresh, and read-write turnaround timing or the controller's scheduling policy.</li><li><strong>Unloaded and loaded latency:</strong> pointer-chase latency at idle and under background load. Too-low loaded latency means missing queueing in the interconnect or L2 (<a href="#/math-util/loaded">Loaded-Latency Curves</a>).</li><li><strong>Coalescer and sector accounting:</strong> compare sectors per request and DRAM bytes against Nsight Compute. A simulator merging at line rather than sector granularity, or the reverse, changes traffic.</li><li><strong>Address mapping:</strong> check per-channel and per-L2-slice traffic balance for strided kernels. An idealized hash spreads traffic that the real GPU concentrates on a few channels (partition camping).</li><li><strong>Outstanding-request limits:</strong> MSHRs per L1 and per L2 slice, and memory-instruction queue depth. Too many allowed in flight inflates memory-level parallelism.</li></ol><p>GEMMs matching says the core pipeline and tensor cores are fine. The error is downstream of the SM.</p>`
      }
    ]
  }
}
]);
