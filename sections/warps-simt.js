/* Section: Warps and SIMT
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "gwarp"). */

section({
  id: "gwarp",
  name: "Warps and SIMT",
  cap: "Warp scheduling, latency hiding, divergence, and shuffles",
  sections: [
    { id: "why-warps", label: "Why Warps Exist" },
    { id: "what-warp", label: "What a Warp Is" },
    { id: "simt-simd", label: "SIMT Compared with SIMD and SMT" },
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: `
<p>A <strong>warp</strong> is the GPU's real unit of execution: 32 threads that share one program counter (logically, see <a href="#/warp-divergence/its">Independent Thread Scheduling</a>) and issue one instruction together. Threads are what the programmer writes, warps are what the hardware schedules.</p>
<h3 id="sec-why-warps">Why Warps Exist</h3>
<p>Warps solve two problems that a chip made of thousands of simple lanes would otherwise have.</p>
<ul>
<li><strong>Control costs too much per lane.</strong> In a CPU core, fetch, decode, renaming, and scheduling take far more area and energy than the arithmetic. GPU threads mostly run the same instructions on different data, so the SM fetches, decodes, and schedules one instruction for 32 threads at once and sends it to 32 lanes. The control cost per thread drops by 32×, which is what lets a lane be a bare arithmetic unit (see <a href="#/cuda-cores/lane">A Lane, Not a Core</a>).</li>
<li><strong>Memory latency has to be hidden without out-of-order execution.</strong> A load that goes to HBM takes about 479 cycles on Hopper. A CPU hides that by running later independent instructions from a reorder buffer of hundreds of entries. An SM instead keeps many warps resident, each with its registers already in the register file, so switching to another warp costs nothing. When one warp waits, the scheduler issues from another the next cycle (see <a href="#/warp-sched">Warp Scheduling and Latency Hiding</a>).</li>
</ul>
<p>The tiled kernel from <a href="#/gpu-tiling">Tiling Through Shared Memory</a> shows how the two interact. Its 16 × 16 block is 8 warps. In each phase, every warp issues its two global loads and then waits at <code>__syncthreads()</code> until all 8 warps' loads have landed, so the block's own warps can't cover each other's load latency: they all wait together. The SM's lanes stay busy only if <em>other blocks</em> resident on the same SM are computing while this one waits. That's why the tiled kernel wants several blocks per SM (see <a href="#/warp-sched/tiled-model">Latency Hiding in the Tiled Kernel</a> and <a href="#/gpu-occupancy/tiles-in-flight">Occupancy as Tiles in Flight</a>).</p>
<h3 id="sec-what-warp">What a Warp Is</h3>
<ul>
<li><strong>Formed from consecutive thread ids:</strong> threads 0 to 31 of a block are warp 0, 32 to 63 warp 1, and so on, counting x fastest (see <a href="#/gpu-launch/hierarchy">The Thread Hierarchy</a>). In the 16 × 16 tiled kernel each warp is two rows of the block, \\(t_y\\) and \\(t_y + 1\\). A block whose size isn't a multiple of 32 leaves lanes idle in its last warp.</li>
<li><strong>Fixed to one sub-partition:</strong> a warp's registers live in one SMSP's register file slice, and that sub-partition's scheduler is the only one that issues it.</li>
<li><strong>Active mask:</strong> each warp instruction carries a 32-bit mask of the threads it applies to. Bounds checks and branches turn lanes off without changing what the warp issues.</li>
</ul>
<h3 id="sec-simt-simd">SIMT Compared with SIMD and SMT</h3>
<ul>
<li><strong>Against SIMD:</strong> hardware-wise a warp is a 32-wide SIMD instruction stream with masking. The difference is the programming model. In SIMT each thread has its own registers and its own addresses (so every load is a gather and every store a scatter), and the hardware manages the masks for branches. With AVX-512 the compiler or programmer manages masks and lanes. Hennessy &amp; Patterson describe the GPU as a multithreaded SIMD processor for exactly this reason.</li>
<li><strong>Against SMT:</strong> a CPU core with <a href="#/smt">simultaneous multithreading</a> holds 2 threads and fills issue slots from both in one cycle. An SM sub-partition holds up to 16 warps and issues from one of them per cycle: fine-grained multithreading, with far more contexts so that each can stall for hundreds of cycles.</li>
</ul>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/warp-sched">Warp Scheduling and Latency Hiding</a>: how a scheduler picks a warp, how many warps (or blocks) it takes to cover memory latency, and what the profiler's stall reasons mean.</li>
<li><a href="#/warp-divergence">Divergence and Warp-Level Primitives</a>: what happens when threads of one warp branch differently, where the tiled kernel's bounds checks do and don't diverge, and how warps exchange data without shared memory.</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4 · Luo et al., "Benchmarking and Dissecting the Nvidia Hopper GPU Architecture," IPDPS 2024 (memory latencies) · NVIDIA, <em>Ada</em> architecture whitepaper (64 KB register file per SM partition)</p>`,
  practice: {
    guided: [
      {
        q: `<p>A kernel is launched with 200-thread blocks. How many warps does each block have, how many lanes are active in the last one, and what fraction of the block's lanes do useful work?</p><p>Given:</p><ul><li>Warp size: 32 threads, formed from consecutive thread ids</li><li>Every thread in the block does useful work</li></ul>`,
        a: `<ol class="steps"><li><strong>Warps per block.</strong> A partial warp still takes a whole warp.<div class="math chain"><span>\\(\\displaystyle W = \\left\\lceil \\frac{200\\ \\text{threads}}{32\\ \\text{threads/warp}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\mathbf{7}\\ \\textbf{warps} \\)</span></div></li><li><strong>Lanes in the last warp.</strong> The first 6 warps take 6 × 32 = 192 threads.<div class="math chain"><span>\\(\\displaystyle n_{\\text{last}} = 200\\ \\text{threads} - 6\\ \\text{warps} \\times 32\\ \\text{threads/warp} \\)</span><span>\\(\\displaystyle = \\mathbf{8}\\ \\textbf{lanes} \\)</span></div></li><li><strong>Lane utilization.</strong> Useful threads over the lanes the 7 warps occupy.<div class="math chain"><span>\\(\\displaystyle u = \\frac{200\\ \\text{threads}}{7\\ \\text{warps} \\times 32\\ \\text{lanes/warp}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{89.3\\%} \\)</span></div>Every instruction the last warp issues costs a full issue slot for 8 threads of work, and that warp still takes a scheduler slot and a full warp's registers.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Why is a warp 32 threads? Argue what would get better and worse with 8-thread or 128-thread warps.</p><p>Given:</p><ul><li>Threads load 4-byte values</li><li>The memory system moves 32-byte sectors, and a cache line is 128 bytes</li><li>Fetching, decoding, and scheduling one warp instruction costs about the same whatever the warp width</li></ul>`,
        a: `<ul><li><strong>Narrower (8):</strong> divergence costs less, since fewer threads share a path, and irregular code wastes fewer lanes. But each issued instruction does 4× less work, so fetch, decode, scheduling, and dependency tracking cost 4× more per thread. Memory coalescing gets weaker too: 8 threads × 4 B = 32 B per request, one sector, so the memory system sees 4× more requests.</li><li><strong>Wider (128):</strong> control overhead per thread drops, and one load of 4-byte values covers 512 B. But divergence and partially full warps waste more lanes, the register file must deliver 128 operands per port per cycle, and the scheduler has fewer, fatter warps to choose from for the same thread count.</li></ul><p>32 is a balance point: one warp's 4-byte loads fill one 128-byte cache line, which ties the warp width to the memory system's line size. AMD chose 64 (GCN) and later supports both 32 and 64 (RDNA), which shows the trade-off is real rather than fundamental.</p>`
      },
      {
        q: `<p>Why doesn't a GPU hide memory latency with out-of-order execution, the way a CPU core does? Size the window one SM sub-partition would need.</p><p>Given:</p><ul><li>Global-memory load latency on Hopper: about 479 cycles (measured)</li><li>A sub-partition issues 1 warp instruction per cycle, and each warp instruction produces a result of 32 lanes × 4 B</li><li>A sub-partition's register file holds 64 KB</li><li>Assume the window must hold every instruction issued while one load is outstanding, each with its full result</li></ul>`,
        a: `<ol class="steps"><li><strong>Window size.</strong> To keep issuing during one load's latency, the window has to hold every instruction issued in that time.<div class="math chain"><span>\\(\\displaystyle N = 479\\ \\text{cycles} \\times \\frac{1\\ \\text{instruction}}{1\\ \\text{cycle}} \\)</span><span>\\(\\displaystyle = 479\\ \\text{instructions} \\)</span></div></li><li><strong>Storage for their results.</strong> Each in-flight warp instruction carries a 32-lane result that must be buffered until it commits.<div class="math chain"><span>\\(\\displaystyle S = 479\\ \\text{instructions} \\times \\frac{32 \\times 4\\ \\text{B}}{1\\ \\text{instruction}} \\)</span><span>\\(\\displaystyle = 61{,}312\\ \\text{B} \\)</span></div></li><li><strong>Compare with the register file.</strong><div class="math chain"><span>\\(\\displaystyle \\frac{S}{\\text{RF}} = \\frac{61{,}312\\ \\text{B}}{64 \\times 1{,}024\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{94\\%} \\)</span></div></li></ol><p>The window's result buffers alone would be almost as large as the whole register file, and they would come with 32-wide renaming, wakeup, and select logic for every one of 479 entries, on each of the SM's 4 sub-partitions. A CPU pays that cost for one or two threads because single-thread speed is its product. A GPU spends the same area on registers for many warps instead: 16 resident warps already have their state in the register file, and switching between them costs nothing. The trade only works because GPU programs supply thousands of independent threads.</p>`
      }
    ]
  }
}, [
{
  id: "warp-sched",
  region: "gwarp",
  title: "Warp Scheduling and Latency Hiding",
  sections: [
    { id: "issue", label: "One Warp Instruction per Cycle" },
    { id: "dependencies", label: "Tracking Dependencies" },
    { id: "model", label: "A First-Order Model" },
    { id: "tiled-model", label: "Latency Hiding in the Tiled Kernel" },
    { id: "policies", label: "Scheduling Policies" },
    { id: "stall-reasons", label: "Reading Stall Reasons" }
  ],
  body: `
<p>An in-order pipeline that meets a 479-cycle load has two choices: wait, or find something else to do. A CPU core finds independent instructions from the same thread in its out-of-order window. An SM has no such window. It finds a different warp whose next instruction is ready, and it can only do that if enough warps are resident. This page is about how many that takes and how the scheduler chooses among them.</p>
<h3 id="sec-issue">One Warp Instruction per Cycle</h3>
<p>Each of an SM's four sub-partition schedulers issues at most one warp instruction per cycle, in program order for that warp. A warp is <em>eligible</em> if its next instruction is fetched and decoded, its operands are ready, and the unit it needs is free. Each cycle the scheduler picks one eligible warp. If none is eligible, the slot is lost: that's the GPU's version of a stall cycle.</p>
<h3 id="sec-dependencies">Tracking Dependencies</h3>
<ul>
<li><strong>Fixed-latency instructions</strong> (FP32, INT32, most ALU work, about 4 to 6 cycles on recent GPUs): since Kepler, the compiler encodes how many cycles the scheduler must wait before the warp's next instruction in control bits next to each instruction. No hardware scoreboard is needed.</li>
<li><strong>Variable-latency instructions</strong> (global and shared memory, SFU, texture): the instruction sets one of a small number of per-warp dependency barriers (6 on Volta, per Jia et al.'s microbenchmarks), and a later instruction that needs the result waits on that barrier. This is the "scoreboard" the profiler refers to.</li>
</ul>
<p>So one warp can have several independent loads outstanding, and it stalls only at the first instruction that uses one of them.</p>
<h3 id="sec-model">A First-Order Model</h3>
<p>Suppose every warp alternates between C cycles of issuing instructions and L cycles waiting for a load. With W warps per scheduler, the fraction of issue slots used is:</p>
<div class="math">\\[ U = \\min\\left(1, \\frac{W \\cdot C}{C + L}\\right), \\qquad W_{\\text{needed}} = \\frac{C + L}{C} \\]</div>
<p>This is <a href="#/perf-bounds/bounds">Little's law</a> applied to warps: L / C stalled warps are in flight for every one issuing. With C = 20 and L = 480, a scheduler needs 25 warps, but an H100 sub-partition holds at most 64 / 4 = 16. At full occupancy U = 16 × 20 / 500 = 64%, so the kernel is latency-bound even at 100% occupancy. The ways out:</p>
<ul>
<li><strong>More independent work per warp:</strong> issue several loads before using any of them (unrolling), which raises C per wait.</li>
<li><strong>Fewer long waits:</strong> stage data through shared memory with asynchronous copies (<code>cp.async</code>, TMA) so the wait overlaps compute on the previous tile.</li>
<li><strong>Shorter L:</strong> better locality, so loads hit in L1 or L2.</li>
</ul>
<p>The model ignores bandwidth. If W·C/(C+L) is high but the loads together exceed what HBM can deliver, L itself grows with queueing until the kernel sits on the memory roofline.</p>
<h3 id="sec-tiled-model">Latency Hiding in the Tiled Kernel</h3>
<p>The barrier changes the unit of the model. In the tiled kernel, all 8 warps of a block issue their global loads, wait at <code>__syncthreads()</code> for the slowest one, compute, and repeat. So a whole block alternates between waiting and computing, and the model applies with blocks per SM in place of warps per scheduler:</p>
<ul>
<li><strong>C, compute per phase:</strong> the compute step is limited by shared memory, two wavefronts per warp FMA at one wavefront per cycle (see <a href="#/cuda-cores/tiled-issue">The Tiled Loop on One SM</a>). A 16 × 16 block does 8 warps × 16 warp FMAs × 2 wavefronts = 256 cycles of the SM's shared memory per phase.</li>
<li><strong>L, wait per phase:</strong> Luo et al. measure about 263 cycles for an L2 hit and 479 cycles for global memory on a Hopper GPU (H800 PCIe).</li>
<li><strong>Blocks needed:</strong> \\((C + L) / C\\) = (256 + 263) / 256 ≈ 2.0 blocks if the loads hit in L2, and (256 + 479) / 256 ≈ 2.9 if they all go to HBM.</li>
</ul>
<p>The H100 holds 8 of these blocks per SM (see <a href="#/gpu-occupancy/tiles-in-flight">Occupancy as Tiles in Flight</a>), well over 3, so the waits are fully covered. The tiled kernel is therefore not latency-bound at all: it's bound by shared-memory bandwidth, at about 1/8 of FP32 peak. More occupancy wouldn't help it, and fewer blocks per SM (for example with 32 × 32 blocks on a GPU that fits only one) would start to expose the wait. Real GEMMs also remove the barrier's wait by double-buffering: they load the next tile while computing the current one (see <a href="#/gpu-smem/async">Asynchronous Copies</a>).</p>
<h3 id="sec-policies">Scheduling Policies</h3>
<ul>
<li><strong>Loose round-robin (LRR):</strong> rotate through eligible warps. Fair, but all warps reach their long-latency loads at about the same time, so they all stall together.</li>
<li><strong>Greedy-then-oldest (GTO):</strong> keep issuing the same warp until it stalls, then switch to the oldest eligible one. Warps drift apart, which spreads loads out, and the running warp keeps its working set in L1. Rogers, O'Connor, and Aamodt showed GTO beats LRR on cache-sensitive workloads, and that throttling the number of warps that can issue (cache-conscious wavefront scheduling) helps further when warps thrash L1.</li>
<li><strong>Two-level scheduling</strong> (Narasiman et al.): split warps into fetch groups and run one group until it stalls, so groups hit their loads at different times.</li>
</ul>
<p>NVIDIA doesn't document its production policy, so simulators such as GPGPU-Sim and Accel-Sim default to GTO-like policies that correlate well with measured hardware.</p>
<h3 id="sec-stall-reasons">Reading Stall Reasons</h3>
<p>Nsight Compute samples each warp's state and reports why it wasn't issued. The main reasons map directly onto the mechanisms above:</p>
<div class="tbl"><table>
<tr><th>Stall reason</th><th>Waiting for</th><th>Usual fix</th></tr>
<tr><td>Long Scoreboard</td><td>A global, local, or texture load (L1TEX)</td><td>More warps or ILP, better locality, async copies</td></tr>
<tr><td>Short Scoreboard</td><td>Shared memory or an SFU result (MIO)</td><td>Fix bank conflicts, fewer transcendental ops</td></tr>
<tr><td>Wait</td><td>A fixed-latency dependency</td><td>More independent instructions between dependent ones</td></tr>
<tr><td>Barrier</td><td>Other warps at <code>__syncthreads</code></td><td>Balance work across warps, fewer barriers</td></tr>
<tr><td>Math Pipe Throttle</td><td>A busy execution pipe</td><td>Usually good news: the kernel is compute-bound</td></tr>
<tr><td>LG Throttle and MIO Throttle</td><td>A full memory-instruction queue</td><td>Fewer, wider memory instructions</td></tr>
<tr><td>Not Selected</td><td>Nothing: eligible but another warp was picked</td><td>None needed: there's spare parallelism</td></tr>
</table></div>
<p>The tiled kernel's profile follows from the analysis above. Its warps show mostly MIO Throttle and Short Scoreboard, waiting on the shared-memory pipe, plus Barrier stalls at the two <code>__syncthreads()</code>. Long Scoreboard stays small because other blocks cover the global loads.</p>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4 (multithreaded SIMD instruction scheduling) · Jia, Maggioni, Staiger, and Scarpazza, "Dissecting the NVIDIA Volta GPU Architecture via Microbenchmarking," 2018 · Luo et al., "Benchmarking and Dissecting the Nvidia Hopper GPU Architecture," IPDPS 2024 · Rogers, O'Connor, and Aamodt, "Cache-Conscious Wavefront Scheduling," MICRO 2012 · Narasiman et al., "Improving GPU Performance via Large Warps and Two-Level Warp Scheduling," MICRO 2011 · NVIDIA, <em>Nsight Compute Kernel Profiling Guide</em> (warp stall reasons)</p>`,
  practice: {
    guided: [
      {
        q: `<p>What fraction of issue slots does this A100 kernel use, before and after unrolling, and how many warps per scheduler would be enough after?</p><p>Given:</p><ul><li>Full occupancy in both versions: 64 warps per SM, 16 per scheduler</li><li>Before: each warp issues 12 cycles of instructions, then waits 600 cycles on one global load</li><li>After unrolling 4 times: each warp issues 4 independent loads and 48 cycles of instructions before one 600-cycle wait</li><li>Model: with \\(W\\) warps per scheduler, \\(U = \\min(1,\\ W C / (C + L))\\)</li></ul>`,
        a: `<ol class="steps"><li><strong>Before.</strong> Put \\(C = 12\\) and \\(L = 600\\) into the model.<div class="math chain"><span>\\(\\displaystyle U = \\min\\left(1,\\ \\frac{16\\ \\text{warps} \\times 12\\ \\text{cycles}}{12\\ \\text{cycles} + 600\\ \\text{cycles}}\\right) \\)</span><span>\\(\\displaystyle \\approx \\mathbf{31.4\\%} \\)</span></div>Full use would take far more warps than a scheduler holds:<div class="math chain"><span>\\(\\displaystyle W_{\\text{needed}} = \\frac{12\\ \\text{cycles} + 600\\ \\text{cycles}}{12\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = 51\\ \\text{warps} \\)</span></div></li><li><strong>After.</strong> Now \\(C = 48\\) for the same wait.<div class="math chain"><span>\\(\\displaystyle U = \\min\\left(1,\\ \\frac{16\\ \\text{warps} \\times 48\\ \\text{cycles}}{48\\ \\text{cycles} + 600\\ \\text{cycles}}\\right) \\)</span><span>\\(\\displaystyle = \\min(1,\\ 1.19) = \\mathbf{100\\%} \\)</span></div></li><li><strong>Warps that would be enough.</strong><div class="math chain"><span>\\(\\displaystyle W_{\\text{needed}} = \\frac{48\\ \\text{cycles} + 600\\ \\text{cycles}}{48\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = 13.5 \\to \\mathbf{14}\\ \\textbf{warps per scheduler} \\)</span></div>That's 56 per SM, so the unrolled kernel could give up some occupancy (for more registers per thread) without losing throughput.</li></ol>`
      },
      {
        q: `<p>Does an RTX 4090 hide the global-load latency of the tiled matrix multiply with 32 × 32 blocks? Compare 16 × 16 blocks.</p><p>Given:</p><ul><li>RTX 4090 SM: at most 1,536 threads, and registers and shared memory never limit these kernels</li><li>Shared memory serves 1 wavefront per cycle per SM, and the inner loop needs 2 wavefronts per warp FMA</li><li>Each thread does \\(T\\) FMAs per phase, where \\(T\\) is the tile width (32 or 16)</li><li>Each phase's loads take the measured global-memory latency, 541.5 cycles, and the block computes nothing until they land (the barrier)</li><li>Treat each block as alternating between \\(C\\) cycles of shared-memory work and an \\(L\\)-cycle wait, so with \\(B\\) blocks per SM the shared memory is busy a fraction \\(U = \\min(1,\\ B C / (C + L))\\) of the time</li></ul>`,
        a: `<ol class="steps"><li><strong>Compute per phase, 32 × 32.</strong> A block of 1,024 threads is 32 warps, and each warp does 32 warp FMAs per phase.<div class="math chain"><span>\\(\\displaystyle C_{32} = 32\\ \\text{warps} \\times 32\\ \\frac{\\text{warp FMAs}}{\\text{warp}} \\times \\frac{2\\ \\text{cycles}}{1\\ \\text{warp FMA}} \\)</span><span>\\(\\displaystyle = 2{,}048\\ \\text{cycles} \\)</span></div></li><li><strong>Blocks per SM, 32 × 32.</strong><div class="math chain"><span>\\(\\displaystyle B_{32} = \\left\\lfloor \\frac{1{,}536\\ \\text{threads}}{1{,}024\\ \\text{threads/block}} \\right\\rfloor \\)</span><span>\\(\\displaystyle = 1\\ \\text{block} \\)</span></div></li><li><strong>Utilization, 32 × 32.</strong> With one block, nothing covers its wait.<div class="math chain"><span>\\(\\displaystyle U_{32} = \\min\\left(1,\\ \\frac{1 \\times 2{,}048\\ \\text{cycles}}{2{,}048\\ \\text{cycles} + 541.5\\ \\text{cycles}}\\right) \\)</span><span>\\(\\displaystyle \\approx \\mathbf{79.1\\%} \\)</span></div></li><li><strong>Compute and blocks, 16 × 16.</strong> A block is 8 warps doing 16 warp FMAs each, and 6 blocks fit.<div class="math chain"><span>\\(\\displaystyle C_{16} = 8\\ \\text{warps} \\times 16\\ \\frac{\\text{warp FMAs}}{\\text{warp}} \\times \\frac{2\\ \\text{cycles}}{1\\ \\text{warp FMA}} \\)</span><span>\\(\\displaystyle = 256\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle B_{16} = \\frac{1{,}536\\ \\text{threads}}{256\\ \\text{threads/block}} \\)</span><span>\\(\\displaystyle = 6\\ \\text{blocks} \\)</span></div></li><li><strong>Utilization, 16 × 16.</strong><div class="math chain"><span>\\(\\displaystyle U_{16} = \\min\\left(1,\\ \\frac{6 \\times 256\\ \\text{cycles}}{256\\ \\text{cycles} + 541.5\\ \\text{cycles}}\\right) \\)</span><span>\\(\\displaystyle = \\min(1,\\ 1.93) = \\mathbf{100\\%} \\)</span></div></li></ol><p>No, the 32 × 32 version doesn't hide it: with only one block per SM, about 21% of the time the shared memory sits idle waiting for global loads. The 16 × 16 version has 6 blocks to rotate through and hides the wait fully, even though its tiles reuse each global load only half as much. Double-buffering the 32 × 32 version (loading the next tile during the current phase) would remove the exposed wait without giving up its larger tiles.</p>`
      }
    ],
    interview: [
      {
        q: `<p>An A100 40 GB streams a large array from HBM with one 4-byte load per thread per loop iteration. How many warp-level loads must each SM keep in flight to reach full bandwidth, and can 64 warps per SM get there with one outstanding load each? What changes with 16-byte (<code>float4</code>) loads?</p><p>Given:</p><ul><li>HBM bandwidth: 1,555 GB/s</li><li>SMs: 108, each holding at most 64 warps</li><li>Loaded memory latency: 600 ns</li><li>Every load is fully coalesced, so a warp load moves 32 × the per-thread size</li></ul>`,
        a: `<ol class="steps"><li><strong>Bytes in flight across the GPU.</strong> By <a href="#/math-little">Little's law</a>, bandwidth times latency.<div class="math chain"><span>\\(\\displaystyle Q = \\frac{1{,}555 \\times 10^{9}\\ \\text{B}}{1\\ \\text{s}} \\times 600 \\times 10^{-9}\\ \\text{s} \\)</span><span>\\(\\displaystyle = 933{,}000\\ \\text{B} \\)</span></div></li><li><strong>Per SM.</strong><div class="math chain"><span>\\(\\displaystyle Q_{\\text{SM}} = \\frac{933{,}000\\ \\text{B}}{108\\ \\text{SMs}} \\)</span><span>\\(\\displaystyle \\approx 8{,}639\\ \\text{B} \\)</span></div></li><li><strong>Warp loads in flight, 4-byte values.</strong> Each warp load moves 32 × 4 B = 128 B.<div class="math chain"><span>\\(\\displaystyle n_{4} = \\frac{933{,}000\\ \\text{B}}{108\\ \\text{SMs} \\times 128\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx 67.5 \\to \\mathbf{68}\\ \\textbf{loads per SM} \\)</span></div>With 64 warps and one load each, the SM falls just short, and any time warps spend issuing instead of waiting lowers it further.</li><li><strong>Warp loads in flight, <code>float4</code>.</strong> Each warp load now moves 32 × 16 B = 512 B.<div class="math chain"><span>\\(\\displaystyle n_{16} = \\frac{933{,}000\\ \\text{B}}{108\\ \\text{SMs} \\times 512\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx 16.9 \\to \\mathbf{17}\\ \\textbf{loads per SM} \\)</span></div>Now 17 warps with one outstanding load each would do, or fewer warps with unrolling.</li></ol><p>That's why bandwidth-bound kernels use vector loads and unrolling: they reach the memory roofline at modest occupancy instead of needing more warps than the SM can hold.</p>`
      },
      {
        q: `<p>A kernel's warps each read a private 4 KB region of memory repeatedly. Round-robin scheduling over 48 warps gets a low L1 hit rate, and limiting issue to 16 warps raises the hit rate and speeds the kernel up. Why can fewer active warps be faster, and what's the risk?</p><p>Given:</p><ul><li>L1 capacity: 128 KB</li><li>L1 hit rate: 20% with 48 warps issuing, 85% with issue limited to 16 warps</li></ul>`,
        a: `<p>48 warps × 4 KB = 192 KB of working set doesn't fit in the 128 KB L1, and round-robin touches all of it in a short window, so lines are evicted before their warp returns to them. Restricting issue to 16 warps (64 KB) lets each active warp's data survive in L1 until it's reused. Hits replace hundreds of cycles of L2 or HBM latency, so 16 warps with mostly hits hide latency better than 48 warps with mostly misses. This is the result behind cache-conscious wavefront scheduling.</p><p>The risk is that fewer warps leave less parallelism for the latency that remains: if the working set already fits, throttling only removes latency hiding. A good policy throttles adaptively, based on detected lost locality, rather than to a fixed count.</p>`
      }
    ]
  }
},

{
  id: "warp-divergence",
  region: "gwarp",
  title: "Divergence and Warp-Level Primitives",
  sections: [
    { id: "divergence", label: "What Divergence Costs" },
    { id: "stack", label: "The Reconvergence Stack" },
    { id: "its", label: "Independent Thread Scheduling" },
    { id: "efficiency", label: "Measuring SIMD Efficiency" },
    { id: "tiled-divergence", label: "Divergence in the Tiled Kernel" },
    { id: "primitives", label: "Shuffles and Votes" }
  ],
  body: `
<p>SIMT lets each thread look like it has its own control flow, while the hardware still issues one instruction for 32 threads. The illusion has a price, and this page is about what it is and how to avoid paying it. When the threads of a warp disagree about a branch, the warp runs each path with the threads that didn't take it switched off.</p>
<h3 id="sec-divergence">What Divergence Costs</h3>
<pre><code>if (x[i] &gt; 0) { <span class="cm">/* path A: 40 instructions */</span> }
else          { <span class="cm">/* path B: 60 instructions */</span> }</code></pre>
<p>If all 32 threads agree, the warp issues 40 or 60 instructions. If even one disagrees, it issues 100: path A with some lanes masked, then path B with the rest. Divergence only happens <em>within</em> a warp. Two warps taking different paths cost nothing extra, which is why branching on <code>warp_id</code> or <code>blockIdx</code> is free and branching on <code>threadIdx.x % 2</code> is the worst case.</p>
<h3 id="sec-stack">The Reconvergence Stack</h3>
<p>Pre-Volta NVIDIA GPUs track divergence with a per-warp stack. At a divergent branch the hardware pushes an entry for each path, recording its active mask, its starting PC, and the <em>reconvergence point</em>, the branch's immediate post-dominator (the first instruction every path must reach). The warp runs the top entry until it reaches the reconvergence PC, pops it, runs the next path, and finally continues with the full mask. Hennessy &amp; Patterson describe the same mechanism as a branch synchronization stack, and Fung et al. analyzed it in their work on dynamic warp formation.</p>
<p>The stack has a known weakness: the paths of a divergent warp run one after the other, never interleaved. If thread 0 spins waiting for a lock that thread 1 holds, and the hardware chose to run thread 0's path first, thread 1 never runs and the warp deadlocks.</p>
<h3 id="sec-its">Independent Thread Scheduling</h3>
<p>Volta gave every thread its own program counter and call stack. The scheduler still issues one instruction for a group of threads at a time, but it can switch between divergent paths before they reconverge, so the spin-lock above now makes progress. A convergence optimizer regroups threads that are at the same PC. Two consequences for code:</p>
<ul>
<li><strong>Don't assume lockstep:</strong> threads of a warp are no longer guaranteed to be converged at any point, so warp-synchronous code that exchanged data through shared memory without a barrier must add <code>__syncwarp()</code>.</li>
<li><strong>Name the participants:</strong> the warp intrinsics take an explicit mask (<code>__shfl_sync</code>, <code>__ballot_sync</code>), and every named thread must execute the call.</li>
</ul>
<h3 id="sec-efficiency">Measuring SIMD Efficiency</h3>
<p>SIMD efficiency is the fraction of lanes doing useful work, averaged over issued instructions:</p>
<div class="math">\\[ E = \\frac{\\sum_{\\text{instr}} \\text{active lanes}}{32 \\times \\text{warp instructions issued}} \\]</div>
<p>In the example above, if 12 threads take path A and 20 take path B: useful lane-instructions = 12 × 40 + 20 × 60 = 1,680, issued = 100 warp instructions, so E = 1,680 / 3,200 = 52.5%. Nsight Compute reports this as average active threads per warp instruction.</p>
<h3 id="sec-tiled-divergence">Divergence in the Tiled Kernel</h3>
<p>The tiled kernel in <a href="#/gpu-tiling/bounds">Bounds Checks and the Barrier Rule</a> has three conditions, and they behave differently:</p>
<ul>
<li><strong>The tile loads don't diverge.</strong> <code>(row &lt; M &amp;&amp; a_col &lt; K) ? A[...] : 0.0f</code> is short enough that the compiler can predicate it: every thread issues the same load, and threads whose predicate is false neither read memory nor write a result. With predication there is no branch, so no warp can diverge.</li>
<li><strong>The final store can diverge, but only on edges that cut through a warp.</strong> A warp in a 16 × 16 block is two full rows, \\(t_y\\) and \\(t_y + 1\\). On the bottom edge, the cut between valid and invalid rows falls between warps whenever the valid row count is even, so each warp is all in or all out. On the right edge, the cut runs down the middle of every row, so every warp in the block has some lanes in and some out.</li>
<li><strong>The barrier can't be inside a divergent branch.</strong> CUDA permits <code>__syncthreads()</code> in conditional code only if the condition is the same for the whole block. Independent thread scheduling lets <em>threads of a warp</em> wait for each other, but it doesn't relax this rule for the block, which is why the out-of-range threads stay in the loop.</li>
</ul>
<p>The cost is small. For \\(M = N = 1{,}000\\), only the last row and last column of blocks have threads outside \\(C\\): 125 of 3,969 blocks, about 3%. Even there, divergence touches one store per thread at the end of a loop of thousands of instructions.</p>
<h3 id="sec-primitives">Shuffles and Votes</h3>
<p>Threads in a warp can read each other's registers directly, without shared memory or a barrier:</p>
<pre><code><span class="cm">// sum v across the warp: 5 steps for 32 lanes</span>
for (int off = 16; off &gt; 0; off /= 2)
  v += __shfl_down_sync(0xffffffff, v, off);
<span class="cm">// lane 0 now holds the warp's total</span></code></pre>
<ul>
<li><strong>Shuffles</strong> (<code>__shfl_sync</code>, <code>_up</code>, <code>_down</code>, <code>_xor</code>): each lane reads a register from another lane. Reductions and scans take log<sub>2</sub>(32) = 5 steps.</li>
<li><strong>Votes</strong> (<code>__ballot_sync</code>, <code>__any_sync</code>, <code>__all_sync</code>): combine one predicate per lane into a 32-bit mask or a single bit. <code>__popc(__ballot_sync(mask, pred))</code> counts how many lanes passed a filter, the core of stream compaction.</li>
<li><strong>Match and reduce</strong> (Volta and Ampere): <code>__match_any_sync</code> groups lanes holding equal values, and <code>__reduce_add_sync</code> does an integer warp reduction in hardware.</li>
</ul>
<p>This is how real kernels run the tree from <a href="#/gpu-compute/reduction">Reductions</a>. The levels that stay within a warp (the last 5 of a 256-value tree) become shuffles, which need no shared memory and no barrier, and only the levels that combine warps go through shared memory with a <code>__syncthreads()</code>.</p>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4 (conditional branching in GPUs) · Fung, Sham, Yuan, and Aamodt, "Dynamic Warp Formation and Scheduling for Efficient GPU Control Flow," MICRO 2007 · NVIDIA, <em>Volta</em> architecture whitepaper (independent thread scheduling) · NVIDIA, <em>CUDA Programming Guide</em> (independent thread scheduling, <code>__syncthreads()</code> in conditional code, warp shuffle, vote, and match functions) · NVIDIA, <em>CUDA C++ Best Practices Guide</em> (branch predication)</p>`,
  practice: {
    guided: [
      {
        q: `<p>A sparse matrix-vector kernel assigns one thread per row of a CSR matrix. What is one warp's SIMD efficiency over the loop?</p><p>Given:</p><ul><li>The warp's 32 threads handle 32 rows: 31 rows have 4 nonzeros each, and 1 row has 100</li><li>Each nonzero takes one loop iteration</li><li>A thread whose row is done stays masked off until the whole warp leaves the loop</li></ul>`,
        a: `<ol class="steps"><li><strong>Iterations the warp runs.</strong> The warp keeps looping until its longest row is done, so it runs 100 iterations.</li><li><strong>Useful lane-iterations.</strong> Each row contributes one active lane per nonzero.<div class="math chain"><span>\\(\\displaystyle n_{\\text{useful}} = 31\\ \\text{rows} \\times 4\\ \\frac{\\text{iterations}}{\\text{row}} + 1\\ \\text{row} \\times 100\\ \\frac{\\text{iterations}}{\\text{row}} \\)</span><span>\\(\\displaystyle = 224\\ \\text{lane-iterations} \\)</span></div></li><li><strong>Efficiency.</strong> Divide by all 32 lanes over all 100 iterations.<div class="math chain"><span>\\(\\displaystyle E = \\frac{224\\ \\text{lane-iterations}}{32\\ \\text{lanes} \\times 100\\ \\text{iterations}} \\)</span><span>\\(\\displaystyle = \\mathbf{7\\%} \\)</span></div>For 96 of the 100 iterations only one lane is active.</li></ol>`
      },
      {
        q: `<p>A block of 512 threads sums one float per thread. Count the steps and barriers for a warp-shuffle reduction compared with a classic shared-memory tree reduction.</p><p>Given:</p><ul><li>Warp size: 32</li><li>Each thread starts with its float in a register</li><li>Shuffle version: each warp reduces its 32 values with shuffles, writes one partial sum to shared memory, and after one barrier, 16 lanes of warp 0 reduce the 16 partials with shuffles</li><li>Count a step as one level of the reduction tree</li><li>Tree version: each step halves the number of active threads, reading and writing shared memory, with a <code>__syncthreads()</code> after every step (ignore the barrier after the initial store of the 512 values)</li></ul>`,
        a: `<ol class="steps"><li><strong>Shuffle version, within warps.</strong> The block has 512 / 32 = 16 warps, and each reduces 32 values in log<sub>2</sub>(32) = 5 shuffle steps.</li><li><strong>Shuffle version, across warps.</strong> Lane 0 of each warp writes its partial, one <code>__syncthreads()</code> makes the 16 partials visible, and warp 0 reduces them in log<sub>2</sub>(16) = 4 shuffle steps.<div class="math chain"><span>\\(\\displaystyle S_{\\text{shfl}} = 5\\ \\text{steps} + 4\\ \\text{steps} \\)</span><span>\\(\\displaystyle = \\mathbf{9}\\ \\textbf{steps},\\ \\mathbf{1}\\ \\textbf{barrier} \\)</span></div></li><li><strong>Tree version.</strong> Halving 512 values down to 1 takes log<sub>2</sub>(512) = 9 steps, each followed by a barrier.<div class="math chain"><span>\\(\\displaystyle S_{\\text{tree}} = \\log_{2} 512\\ \\text{steps} \\)</span><span>\\(\\displaystyle = \\mathbf{9}\\ \\textbf{steps},\\ \\mathbf{9}\\ \\textbf{barriers} \\)</span></div>The last 5 steps use 16 or fewer threads, so most of the block sits idle at each of those barriers.</li></ol>`
      },
      {
        q: `<p>The 16 × 16 tiled matrix multiply runs with \\(M = N = K = 1{,}000\\). What fraction of its blocks contain threads outside \\(C\\), and how many warps diverge at the final store in a right-edge block, a bottom-edge block, and the corner block?</p><p>Given:</p><ul><li>Blocks are 16 × 16 threads, and warps are formed from consecutive thread ids with \\(t_x\\) fastest, so each warp is two full rows of the block</li><li>The tile loads compile to predicated selects (no branch)</li><li>The final <code>if (row &lt; M &amp;&amp; col &lt; N)</code> before the store is a branch</li><li>A warp diverges at the store if some but not all of its threads pass the check</li></ul>`,
        a: `<ol class="steps"><li><strong>Blocks in the grid.</strong> Each dimension needs enough 16-wide blocks to cover 1,000.<div class="math chain"><span>\\(\\displaystyle n_{\\text{side}} = \\left\\lceil \\frac{1{,}000}{16} \\right\\rceil \\)</span><span>\\(\\displaystyle = 63\\ \\text{blocks} \\)</span></div><div class="math chain"><span>\\(\\displaystyle n_{\\text{grid}} = 63 \\times 63\\ \\text{blocks} \\)</span><span>\\(\\displaystyle = 3{,}969\\ \\text{blocks} \\)</span></div></li><li><strong>Edge blocks.</strong> The last column and last row of blocks overhang \\(C\\), and they share the corner block.<div class="math chain"><span>\\(\\displaystyle f = \\frac{63 + 63 - 1\\ \\text{blocks}}{3{,}969\\ \\text{blocks}} \\)</span><span>\\(\\displaystyle = \\frac{125}{3{,}969} \\approx \\mathbf{3.1\\%} \\)</span></div></li><li><strong>Valid rows and columns at the edge.</strong> The last block starts at index 62 × 16 = 992, so it covers 992 to 1,007, and only 992 to 999 are inside the matrix.<div class="math chain"><span>\\(\\displaystyle v = 1{,}000 - 62 \\times 16 \\)</span><span>\\(\\displaystyle = 8\\ \\text{valid rows or columns} \\)</span></div></li><li><strong>Right-edge block.</strong> Every row has \\(t_x = 0\\) to 7 valid and 8 to 15 invalid, and every warp holds two such rows. So all <strong>8 of 8 warps</strong> diverge, with 16 of 32 lanes storing.</li><li><strong>Bottom-edge block.</strong> Rows \\(t_y = 0\\) to 7 are valid and 8 to 15 are not. Warps 0 to 3 hold rows 0 to 7, all valid, and warps 4 to 7 hold rows 8 to 15, all invalid. So <strong>0 warps</strong> diverge: each warp stores fully or skips fully.</li><li><strong>Corner block.</strong> Warps 0 to 3 have valid rows with half their columns valid, so they diverge. Warps 4 to 7 have no valid rows and all skip. So <strong>4 of 8 warps</strong> diverge.</li></ol><p>The edge's direction decides the cost: a cut between rows lines up with warp boundaries, and a cut between columns runs through every warp. Either way, only about 3% of blocks are affected, and only at one store per thread.</p>`
      }
    ],
    interview: [
      {
        q: `<p>This code works on an A100 but hangs on a Pascal GPU. Explain why, and say what the A100 does differently.</p><pre><code>__device__ int lock = 0;
__global__ void k(int *counter) {
  while (atomicCAS(&amp;lock, 0, 1) != 0) ;   // spin
  (*counter)++;
  atomicExch(&amp;lock, 0);
}</code></pre>`,
        a: `<p>All 32 threads of a warp hit the <code>atomicCAS</code>. One wins and leaves the loop, and 31 lose and stay in it. That's a divergent branch inside a warp. On Pascal, the reconvergence stack runs one path at a time and only switches at the reconvergence point. If the hardware keeps running the 31 spinning threads first, the winner never reaches the code that releases the lock, and the loop never ends because only the winner can end it.</p><p>From Volta onward, independent thread scheduling lets the scheduler interleave the two paths, so the winner eventually runs its increment and release, and the next thread acquires the lock. The A100 makes it correct, not fast: the critical section still serializes 32 threads per warp. A warp-aggregated version (elect one leader with <code>__ballot_sync</code>, add 32 at once) is the real fix.</p>`
      },
      {
        q: `<p>A ray tracer's warps have 30% SIMD efficiency because rays in a warp hit different materials, each with its own shading code. Propose hardware or software techniques that raise efficiency, and give each one's cost.</p>`,
        a: `<ul><li><strong>Sort or bin rays by material between passes</strong> (software): write ray records to per-material queues and launch shading per queue, so each warp shades one material. Cost: extra memory traffic for the queues and an extra kernel phase.</li><li><strong>Shader execution reordering</strong> (hardware, NVIDIA Ada and later): the program calls a reorder point, and the hardware regroups threads across warps by a coherence key such as material id. Cost: the reorder itself takes time and moves thread state, and it only pays off when shading is long enough.</li><li><strong>Dynamic warp formation</strong> (research, Fung et al.): at a divergent branch, merge threads from different warps that took the same path into new warps. Cost: threads must be able to move between register file lanes, which constrains register file design, and memory coalescing can get worse because merged threads are no longer neighbors.</li></ul>`
      }
    ]
  }
}
]);
