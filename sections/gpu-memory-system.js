/* Section: GPU Memory System
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "gmem"). */

section({
  id: "gmem",
  name: "GPU Memory System",
  cap: "Address spaces, coalescing, and shared-memory banks",
  sections: [
    { id: "balance", label: "Bytes in Flight" },
    { id: "spaces", label: "Address Spaces" },
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: `
<p>A CPU's memory system is built to make one thread's loads fast: large caches, prefetchers, and an out-of-order core that overlaps a handful of misses. A GPU's has a different job. Thousands of warps each issue loads they can wait hundreds of cycles for, and the hardware has to turn that pile of requests into as much bandwidth as possible. So it's built for bandwidth, not latency, and most of its design (sectors, coalescing, banked shared memory) exists to make each byte in flight cheap.</p>
<h3 id="sec-balance">Bytes in Flight</h3>
<p>By <a href="#/math-little">Little's law</a>, a memory system that delivers bandwidth \\(B\\) at latency \\(L\\) holds \\(B \\times L\\) bytes in flight. Luo et al. measure a global-memory latency of 478.8 cycles on an H800 PCIe (a Hopper part with 114 SMs at 1,755 MHz and 2,039 GB/s of HBM2e):</p>
<ul>
<li><strong>Latency in time:</strong> 478.8 cycles / 1.755 GHz ≈ 273 ns, measured on an idle GPU. Under load it only grows.</li>
<li><strong>Bytes in flight:</strong> 2,039 GB/s × 273 ns ≈ 556 KB across the chip, about 4.9 KB per SM.</li>
<li><strong>Requests in flight:</strong> a fully coalesced warp load of 4-byte values moves 128 B, so each SM needs about 38 of them outstanding at all times.</li>
</ul>
<p>A CPU core tracks a few dozen outstanding misses. An SM needs dozens of <em>warp-wide</em> loads outstanding, each 128 B or more, which is why the memory system cares so much about requests being wide and regular. The tiled kernel from <a href="#/gpu-tiling">Tiling Through Shared Memory</a> is comfortable here: each block loads 2 KB of tiles per phase, so 8 resident blocks can have up to 16 KB in flight per SM, more than three times what the latency needs.</p>
<h3 id="sec-spaces">Address Spaces</h3>
<div class="tbl"><table>
<tr><th>Space</th><th>Scope</th><th>Where it lives</th><th>Use</th></tr>
<tr><td>Registers</td><td>Thread</td><td>SM register file</td><td>Everything the compiler can keep there</td></tr>
<tr><td>Local</td><td>Thread</td><td>Global memory, cached in L1 and L2</td><td>Register spills, arrays indexed at run time</td></tr>
<tr><td>Shared</td><td>Block (cluster on Hopper)</td><td>SM SRAM, shared with L1</td><td>Software-managed tiles</td></tr>
<tr><td>Global</td><td>Whole grid and host</td><td>HBM or GDDR, cached in L2 and optionally L1</td><td>Inputs, outputs, anything shared across blocks</td></tr>
<tr><td>Constant</td><td>Whole grid, read-only</td><td>Global memory with a per-SM constant cache</td><td>Values every thread of a warp reads at once</td></tr>
</table></div>
<p>The L1 is not coherent across SMs. A store by one block becomes visible to another block on a different SM only through L2, after a memory fence or at kernel end. See <a href="#/gpu-tiling/hierarchy">The Memory a Kernel Sees</a> for the sizes and latencies on an H100.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/gpu-coalescing">Memory Coalescing</a>: how a warp's 32 addresses become 32-byte sector requests, why 32 bytes is the DRAM's own access size, and how the tiled kernel's loads map onto sectors.</li>
<li><a href="#/gpu-smem">Shared Memory and Bank Conflicts</a>: the banked SRAM that kernels stage tiles in, how to access it without serializing, and why the tiled kernel's reads are conflict-free.</li>
</ul>
<p class="refs">References: Luo et al., "Benchmarking and Dissecting the Nvidia Hopper GPU Architecture," IPDPS 2024 (H800 PCIe properties and memory latencies) · NVIDIA, <em>CUDA Programming Guide</em> (memory spaces) · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4</p>`,
  practice: {
    guided: [
      {
        q: `<p>How many bytes of memory bandwidth does each L40 SM get per cycle, and how many FP32 FLOPs must a kernel do per 4-byte value loaded from memory to be compute-bound on the CUDA cores?</p><p>Given:</p><ul><li>Memory bandwidth: 864 GB/s (GDDR6)</li><li>SMs: 142, at 2.49 GHz</li><li>FP32 lanes per SM: 128, each doing 1 FMA (2 FLOPs) per cycle</li></ul>`,
        a: `<ol class="steps"><li><strong>Bandwidth per SM per cycle.</strong> Split the chip's bandwidth over the SMs and the clock.<div class="math chain"><span>\\(\\displaystyle b = \\frac{864 \\times 10^{9}\\ \\text{B/s}}{142\\ \\text{SMs} \\times 2.49 \\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle \\approx \\frac{\\mathbf{2.44}\\ \\textbf{B}}{\\mathbf{1}\\ \\textbf{SM-cycle}} \\)</span></div></li><li><strong>FLOPs per SM per cycle.</strong><div class="math chain"><span>\\(\\displaystyle p = 128\\ \\text{lanes} \\times \\frac{2\\ \\text{FLOP}}{1\\ \\text{lane-cycle}} \\)</span><span>\\(\\displaystyle = \\frac{256\\ \\text{FLOP}}{1\\ \\text{SM-cycle}} \\)</span></div></li><li><strong>Ridge point.</strong> FLOPs the SM can do per byte it receives, then per 4-byte value.<div class="math chain"><span>\\(\\displaystyle \\text{ridge} = \\frac{256\\ \\text{FLOP/SM-cycle} \\times 142\\ \\text{SMs} \\times 2.49\\ \\text{GHz}}{864\\ \\text{GB/s}} \\)</span><span>\\(\\displaystyle \\approx 104.8\\ \\text{FLOP/B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{per value} = 104.8\\ \\frac{\\text{FLOP}}{\\text{B}} \\times \\frac{4\\ \\text{B}}{1\\ \\text{value}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{419}\\ \\textbf{FLOPs per value} \\)</span></div>The L40 is a compute-heavy design: on its CUDA cores alone, almost nothing but large matrix multiplies clears that bar.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A kernel reads coefficients from a <code>__constant__</code> array. With <code>c[k]</code> (same <code>k</code> in every thread) it's fast. With <code>c[threadIdx.x % 32]</code> it's much slower, even though the array is tiny and always cached. Why, and what would you use instead?</p><p>Given:</p><ul><li>The constant cache serves one address per cycle and broadcasts it to every thread of the warp that asked for it</li><li>Shared memory has 32 banks of 4-byte words, with consecutive words in consecutive banks</li></ul>`,
        a: `<p>The constant cache is built to broadcast: it serves one address per cycle to every thread of a warp. When the 32 threads ask for 32 different addresses, the request is serialized into 32 accesses, so the load takes about 32× as long. The fix depends on the pattern:</p><ul><li>Per-lane coefficients: put them in shared memory (32 consecutive words hit 32 different banks, so one access serves the warp) or load them through the read-only data path with <code>__ldg</code> / <code>const __restrict__</code>.</li><li>Values that are uniform per warp but vary per warp: constant memory is still right.</li></ul>`
      },
      {
        q: `<p>How many 16 × 16 tiled-matmul blocks per A40 SM must be waiting on their tile loads at once to keep the memory busy?</p><p>Given:</p><ul><li>Memory bandwidth: 696 GB/s</li><li>SMs: 84</li><li>Loaded memory latency: 600 ns</li><li>Each block loads one 16 × 16 tile of A and one of B per phase, 4-byte floats, and then waits for both</li><li>Assume every tile load goes to DRAM (no cache hits), and the traffic is spread evenly over the SMs</li></ul>`,
        a: `<ol class="steps"><li><strong>Bytes in flight for the chip.</strong> Little's law: bandwidth times latency.<div class="math chain"><span>\\(\\displaystyle Q = 696 \\times 10^{9}\\ \\frac{\\text{B}}{\\text{s}} \\times 600 \\times 10^{-9}\\ \\text{s} \\)</span><span>\\(\\displaystyle = 417{,}600\\ \\text{B} \\)</span></div></li><li><strong>Per SM.</strong><div class="math chain"><span>\\(\\displaystyle Q_{\\text{SM}} = \\frac{417{,}600\\ \\text{B}}{84\\ \\text{SMs}} \\)</span><span>\\(\\displaystyle \\approx 4{,}971\\ \\text{B} \\)</span></div></li><li><strong>Bytes one block has in flight.</strong> Two tiles of 16 × 16 floats.<div class="math chain"><span>\\(\\displaystyle q = 2\\ \\text{tiles} \\times 16 \\times 16\\ \\text{floats} \\times 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 2{,}048\\ \\text{B} \\)</span></div></li><li><strong>Blocks waiting at once.</strong><div class="math chain"><span>\\(\\displaystyle n = \\frac{417{,}600\\ \\text{B}}{84\\ \\text{SMs} \\times 2{,}048\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx 2.43 \\to \\mathbf{3}\\ \\textbf{blocks per SM} \\)</span></div></li></ol><p>With 6 blocks per SM (the A40's 1,536 threads / 256), the kernel can afford to have half of them computing while the other half wait. In practice the tile loads mostly hit in L2, which lowers both the latency and the bytes that have to be in flight.</p>`
      }
    ]
  }
}, [
{
  id: "gpu-coalescing",
  region: "gmem",
  title: "Memory Coalescing",
  sections: [
    { id: "sectors", label: "Sectors and Lines" },
    { id: "dram-sectors", label: "Why 32 Bytes" },
    { id: "split", label: "How a Warp Request Is Split" },
    { id: "strides", label: "Strides and Offsets" },
    { id: "tiled-loads", label: "Loads in the Tiled Kernel" },
    { id: "aos-soa", label: "Arrays of Structures" }
  ],
  body: `
<p>A CPU thread reading an array touches one cache line over several consecutive loads, and the line fill serves them all. A warp issues all 32 of its loads in one instruction, so the hardware gets the chance to serve them together, if they land close enough. The load/store unit groups the warp's 32 addresses by memory segment and sends one request per segment touched. <strong>Coalescing</strong> is the condition where that's as few requests as the data size allows.</p>
<h3 id="sec-sectors">Sectors and Lines</h3>
<ul>
<li><strong>Sector:</strong> 32 bytes, the unit of transfer between L1, L2, and DRAM since Maxwell.</li>
<li><strong>Cache line:</strong> 128 bytes, four sectors sharing one tag. A miss fetches only the sectors that were asked for, not the whole line.</li>
</ul>
<p>So the cost of a warp access is the number of distinct 32-byte sectors its addresses touch, and the efficiency is useful bytes over bytes moved:</p>
<div class="math">\\[ \\text{efficiency} = \\frac{\\text{active threads} \\times \\text{bytes per thread}}{32 \\times \\text{sectors touched}} \\]</div>
<h3 id="sec-dram-sectors">Why 32 Bytes</h3>
<p>The sector size isn't arbitrary: it's the smallest piece of data the DRAM itself transfers. One HBM access moves the width of one pseudo-channel for a fixed number of beats (the burst length):</p>
<div class="tbl"><table>
<tr><th>Memory</th><th>Pseudo-channel width</th><th>Burst length</th><th>Bytes per access</th></tr>
<tr><td>HBM2E (A100, H800)</td><td>64 bits = 8 B</td><td>4 beats</td><td>8 B × 4 = 32 B</td></tr>
<tr><td>HBM3 (H100 SXM)</td><td>32 bits = 4 B</td><td>8 beats</td><td>4 B × 8 = 32 B</td></tr>
</table></div>
<p>HBM3 halved the pseudo-channel width to get twice as many channels from the same 1,024 data pins, and doubled the burst length to keep the access at 32 bytes. So a sector is exactly one DRAM burst. A warp that uses 4 bytes of a sector still pays for the whole burst, and an uncoalesced access wastes DRAM time, not just cache bandwidth. Writes are worse: HBM3 dropped the data-mask pins, so a write of less than 32 bytes needs a read-modify-write at the memory.</p>
<h3 id="sec-split">How a Warp Request Is Split</h3>
<p>For 32 threads loading consecutive, aligned 4-byte floats (<code>x[i]</code>, with i from the thread index), the warp covers exactly 128 bytes: one line, 4 sectors, 100% efficiency. Wider types work the same way: 8-byte doubles cover 256 bytes (8 sectors) and 16-byte <code>float4</code> loads cover 512 bytes (16 sectors), all at 100%. Which thread asks for which address within the range doesn't matter, as long as the set of sectors is the same.</p>
<h3 id="sec-strides">Strides and Offsets</h3>
<div class="tbl"><table>
<tr><th>Access (4-byte floats)</th><th>Bytes spanned</th><th>Sectors</th><th>Efficiency</th></tr>
<tr><td><code>x[i]</code></td><td>128</td><td>4</td><td>100%</td></tr>
<tr><td><code>x[i + 1]</code> (misaligned by one float)</td><td>128, crossing a sector boundary</td><td>5</td><td>80%</td></tr>
<tr><td><code>x[2 * i]</code></td><td>256</td><td>8</td><td>50%</td></tr>
<tr><td><code>x[8 * i]</code> or any larger stride</td><td>1,024 or more</td><td>32</td><td>12.5%</td></tr>
</table></div>
<p>Past a stride of 8 floats (32 bytes) every thread gets its own sector, and the efficiency bottoms out at 4 / 32. Column access to a row-major matrix is the usual way to hit that case.</p>
<h3 id="sec-tiled-loads">Loads in the Tiled Kernel</h3>
<p>In the 16 × 16 tiled kernel (see <a href="#/gpu-tiling/phases">Load, Synchronize, Compute</a>), thread \\((t_y, t_x)\\) loads <code>A[row * K + phase * 16 + t_x]</code>. A warp is two rows of the block, so each tile load is two runs of 16 consecutive floats, one per row:</p>
<ul>
<li><strong>Sectors per warp:</strong> each run is 64 bytes. If it starts on a 32-byte boundary, it covers exactly 2 sectors, so the warp touches 4 sectors for 128 useful bytes: 100% efficient.</li>
<li><strong>Lines per warp:</strong> the two runs are in different rows, so they fall in 2 different 128-byte lines. That costs an extra tag lookup but no extra bytes. With 32 × 32 tiles, a warp is one row and one line.</li>
<li><strong>When alignment holds:</strong> a run starts at byte \\(4(\\text{row} \\cdot K + 16 \\cdot \\text{phase})\\), which is a multiple of 32 for every row only if \\(K\\) is a multiple of 8. For \\(K = 1{,}024\\) it is. For \\(K = 1{,}002\\), most rows start mid-sector, most runs touch 3 sectors instead of 2, and the loads drop to about 73% efficient. Libraries pad the row length (the leading dimension) to a multiple of 8 or more for exactly this reason.</li>
</ul>
<p>The naive kernel's load of <code>B[k * N + col]</code> is one run of 32 floats per warp, 4 sectors in a single line. Tiling doesn't make the individual loads better coalesced. It makes them far fewer.</p>
<h3 id="sec-aos-soa">Arrays of Structures</h3>
<p>An array of 16-byte structs <code>{ float x, y, z, w; }</code> where a kernel reads only <code>x</code> is a stride-4 access: 512 bytes spanned, 16 sectors, 25% efficiency. The usual fix is a structure of arrays (separate <code>x[]</code>, <code>y[]</code>, ... arrays), which makes each field's access unit-stride. If a kernel does use every field, the array of structures is fine, and loading each struct as one <code>float4</code> is better still: one instruction instead of four.</p>
<p class="refs">References: NVIDIA, <em>CUDA C++ Best Practices Guide</em> (coalesced access to global memory, 32-byte transactions) · NVIDIA, <em>Nsight Compute Kernel Profiling Guide</em> (sectors per request) · Synopsys, "What Designers Need to Know About HBM3" (pseudo-channel widths, burst lengths, and the 32-byte access) · Kirk and Hwu, <em>Programming Massively Parallel Processors</em>, Chapter 6 · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4 (GPU memory structures)</p>`,
  practice: {
    guided: [
      {
        q: `<p>A warp reads one field of an array of particle structs. How many sectors does it touch, and what's the efficiency?</p><p>Given:</p><ul><li>Each struct is 24 bytes: <code>float px, py, pz, vx, vy, vz</code></li><li>The array starts at a 32-byte-aligned address</li><li>The warp's 32 threads each read <code>p[i].px</code> for consecutive i, from 0 to 31</li><li>Sectors are 32 bytes</li></ul>`,
        a: `<ol class="steps"><li><strong>Byte offsets.</strong> Thread i reads the 4 bytes at offset 24i, so the offsets run from 0 to 24 × 31 = 744.</li><li><strong>Sectors hit.</strong> Thread i's sector is ⌊24i / 32⌋ = ⌊0.75i⌋. Successive values step by at most 1, so every sector from 0 to the last one is hit.<div class="math chain"><span>\\(\\displaystyle s_{\\text{last}} = \\left\\lfloor \\frac{24\\ \\text{B} \\times 31}{32\\ \\text{B}} \\right\\rfloor \\)</span><span>\\(\\displaystyle = 23 \\)</span></div>That's sectors 0 to 23, <strong>24 sectors</strong>.</li><li><strong>Efficiency.</strong> Useful bytes over bytes moved.<div class="math chain"><span>\\(\\displaystyle \\eta = \\frac{32\\ \\text{threads} \\times 4\\ \\text{B}}{24\\ \\text{sectors} \\times 32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\frac{128\\ \\text{B}}{768\\ \\text{B}} \\approx \\mathbf{16.7\\%} \\)</span></div></li></ol>`
      },
      {
        q: `<p>A warp reads doubles at an offset of 3 elements. How many sectors does it touch, and what's the efficiency?</p><p>Given:</p><ul><li>The array <code>d</code> holds 8-byte doubles and starts at a 256-byte-aligned address</li><li>The warp's 32 threads read <code>d[i + 3]</code> for i from 0 to 31</li><li>Sectors are 32 bytes</li></ul>`,
        a: `<ol class="steps"><li><strong>Byte range.</strong> The first thread starts at 3 × 8 = 24, and the last ends at (31 + 3) × 8 + 7 = 279.</li><li><strong>Sectors.</strong><div class="math chain"><span>\\(\\displaystyle s_{\\text{first}} = \\left\\lfloor \\frac{24\\ \\text{B}}{32\\ \\text{B}} \\right\\rfloor = 0, \\quad s_{\\text{last}} = \\left\\lfloor \\frac{279\\ \\text{B}}{32\\ \\text{B}} \\right\\rfloor = 8 \\)</span></div>Sectors 0 to 8: <strong>9 sectors</strong>.</li><li><strong>Efficiency.</strong><div class="math chain"><span>\\(\\displaystyle \\eta = \\frac{32\\ \\text{threads} \\times 8\\ \\text{B}}{9\\ \\text{sectors} \\times 32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\frac{256\\ \\text{B}}{288\\ \\text{B}} \\approx \\mathbf{89\\%} \\)</span></div></li></ol>`
      },
      {
        q: `<p>The 16 × 16 tiled matrix multiply runs with \\(K = 1{,}002\\). How many sectors does one warp's load of its A tile touch on average, and how efficient are the loads? What would fix it?</p><p>Given:</p><ul><li>A is row-major FP32 with row length \\(K\\), starting at a 256-byte-aligned address</li><li>A warp is two consecutive rows of the block, an even row \\(r\\) and \\(r + 1\\), and each row's 16 threads load 16 consecutive floats starting at element \\(r \\cdot K + 16 \\cdot \\text{phase}\\)</li><li>Sectors are 32 bytes</li><li>Average over many warps</li></ul>`,
        a: `<ol class="steps"><li><strong>Where each run starts.</strong> A run of 16 floats is 64 bytes. It touches 2 sectors if it starts on a 32-byte boundary and 3 otherwise. Its start byte, modulo 32, depends only on the row, because 16 floats is 64 bytes.<div class="math chain"><span>\\(\\displaystyle o(r) = 4\\ \\text{B} \\times 1{,}002\\ r \\bmod 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = 4{,}008\\ r \\bmod 32 = 8r \\bmod 32\\ \\text{B} \\)</span></div></li><li><strong>Which rows are aligned.</strong> The offset is 0 only when \\(r\\) is a multiple of 4. So a warp whose even row is a multiple of 4 has one aligned run and one misaligned run, 2 + 3 = 5 sectors. A warp whose even row is 2 more than a multiple of 4 has two misaligned runs, 3 + 3 = 6 sectors. The two kinds alternate.<div class="math chain"><span>\\(\\displaystyle \\bar{s} = \\frac{5\\ \\text{sectors} + 6\\ \\text{sectors}}{2} \\)</span><span>\\(\\displaystyle = \\mathbf{5.5}\\ \\textbf{sectors per warp} \\)</span></div></li><li><strong>Efficiency.</strong> The warp needs 32 floats, 128 bytes.<div class="math chain"><span>\\(\\displaystyle \\eta = \\frac{32\\ \\text{threads} \\times 4\\ \\text{B}}{5.5\\ \\text{sectors} \\times 32\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{72.7\\%} \\)</span></div></li><li><strong>The fix.</strong> Store A with a padded row length (leading dimension) that is a multiple of 8 floats, here 1,008, and keep using \\(K = 1{,}002\\) for the loop bounds. Every row then starts on a 32-byte boundary, every run touches 2 sectors, and the loads are back to 100%, at the cost of 6 unused floats per row (0.6% of the matrix).</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A naive matrix transpose reads <code>in[row][col]</code> with consecutive threads on consecutive columns, and writes <code>out[col][row]</code>. On an H100 it reaches a fraction of HBM bandwidth. Quantify the write side's waste and describe the standard fix.</p><p>Given:</p><ul><li>Matrix: 8,192 × 8,192 floats (4 bytes each)</li><li>Each warp handles 32 consecutive columns of one row</li><li>Sectors are 32 bytes, and every partial-sector write is sent as a full 32-byte sector transfer</li><li>L2 can't merge the writes before they're evicted</li></ul>`,
        a: `<ol class="steps"><li><strong>Reads.</strong> 32 consecutive floats are 128 bytes, 4 sectors per warp: 100% efficient.</li><li><strong>Writes.</strong> The 32 threads write 32 different rows of <code>out</code>, each 8,192 × 4 B = 32 KB apart, so each 4-byte write lands in its own sector: 32 sectors for 128 useful bytes, 12.5% efficient.</li><li><strong>Traffic.</strong> The matrix is 8,192<sup>2</sup> × 4 B = 256 MiB. Reads move it once, and writes move 32 B for every 4 B written, 8 times as much.<div class="math chain"><span>\\(\\displaystyle T = 256\\ \\text{MiB} + 8 \\times 256\\ \\text{MiB} \\)</span><span>\\(\\displaystyle = 2{,}304\\ \\text{MiB} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\frac{T}{T_{\\text{ideal}}} = \\frac{2{,}304\\ \\text{MiB}}{2 \\times 256\\ \\text{MiB}} \\)</span><span>\\(\\displaystyle = \\mathbf{4.5\\times} \\)</span></div></li></ol><p>The fix is a shared-memory tile: each block reads a 32 × 32 tile with coalesced loads into shared memory, synchronizes, then each warp reads a column of the tile and writes it as a coalesced row of <code>out</code>. The column read from shared memory then needs padding to avoid bank conflicts (see <a href="#/gpu-smem/padding">Padding and Swizzling</a>). In practice, L2 does merge some partial writes, which is why measured naive transposes do better than this worst case but still far below the tiled version. On HBM3 each unmerged partial write is worse than a wasted transfer: without data-mask pins, the memory has to read the sector, merge, and write it back.</p>`
      }
    ]
  }
},

{
  id: "gpu-smem",
  region: "gmem",
  title: "Shared Memory and Bank Conflicts",
  sections: [
    { id: "banks", label: "32 Banks" },
    { id: "conflicts", label: "Conflict Degree" },
    { id: "broadcast", label: "Broadcasts" },
    { id: "tiled-banks", label: "Bank Conflicts in the Tiled Kernel" },
    { id: "padding", label: "Padding and Swizzling" },
    { id: "async", label: "Asynchronous Copies" }
  ],
  body: `
<p>A tile could in principle sit in the L1 cache, but a cache decides for itself what stays, needs a tag check on every access, and can evict the tile halfway through a phase. A kernel that knows exactly which data it will reuse is better served by a scratchpad it controls. Shared memory is that scratchpad: an SRAM in each SM that a block's threads read and write explicitly, with no tags and no misses, about 20 to 30 cycles of latency, and up to 128 bytes per cycle per SM, but only if the accesses spread across its banks.</p>
<h3 id="sec-banks">32 Banks</h3>
<p>Shared memory is split into 32 banks, each 4 bytes wide, with successive 4-byte words in successive banks:</p>
<div class="math">\\[ \\text{bank} = \\left\\lfloor \\frac{\\text{byte address}}{4} \\right\\rfloor \\bmod 32 \\]</div>
<p>Each bank serves one 4-byte word per cycle. A warp access whose 32 words fall in 32 different banks completes in one pass, called a <em>wavefront</em>.</p>
<h3 id="sec-conflicts">Conflict Degree</h3>
<p>If several threads hit <em>different words</em> in the same bank, the access is split into as many passes as the busiest bank needs: an n-way bank conflict. For threads reading 4-byte words with a stride of s words, thread t hits bank (s · t) mod 32, which touches 32 / gcd(s, 32) distinct banks:</p>
<div class="math">\\[ \\text{conflict degree} = \\gcd(s, 32) \\]</div>
<ul>
<li><strong>s = 1:</strong> conflict-free.</li>
<li><strong>s = 2:</strong> 2-way. Banks 0, 2, 4, ... each get two threads.</li>
<li><strong>Any odd s:</strong> conflict-free, since gcd(s, 32) = 1.</li>
<li><strong>s = 32</strong> (a column of a <code>float tile[32][32]</code>): 32-way. Every thread hits bank <code>col</code>, and the access takes 32 passes.</li>
</ul>
<p>Profilers report the extra passes as shared-memory wavefronts beyond the ideal, and the warp shows up as Short Scoreboard or MIO Throttle stalls (see <a href="#/warp-sched/stall-reasons">Reading Stall Reasons</a>).</p>
<h3 id="sec-broadcast">Broadcasts</h3>
<p>Threads that read the <em>same word</em> don't conflict: the bank reads it once and broadcasts it. So <code>tile[0][k]</code> read by every thread is one pass. That isn't true for atomics: 32 threads doing <code>atomicAdd</code> to one shared address are serialized, which is why histograms with a few hot bins are slow.</p>
<h3 id="sec-tiled-banks">Bank Conflicts in the Tiled Kernel</h3>
<p>The tiled kernel in <a href="#/gpu-tiling/phases">Load, Synchronize, Compute</a> declares <code>float a_tile[16][16]</code> and <code>float b_tile[16][16]</code>, so element \\((r, c)\\) is word \\(16r + c\\), in bank \\((16r + c) \\bmod 32\\). A warp is two rows of the block, \\(t_y\\) and \\(t_y + 1\\), each with \\(t_x\\) from 0 to 15. Every access in the kernel is one wavefront:</p>
<ul>
<li><strong>Stores in the load step:</strong> <code>a_tile[ty][tx]</code> for the warp's two rows is words \\(16 t_y\\) to \\(16 t_y + 31\\), 32 consecutive words in 32 different banks.</li>
<li><strong><code>a_tile[ty][i]</code> in the inner loop:</strong> the warp reads just two words, \\(16 t_y + i\\) and \\(16 t_y + 16 + i\\). They are 16 words apart, so they sit in different banks, and each is broadcast to its row's 16 threads.</li>
<li><strong><code>b_tile[i][tx]</code> in the inner loop:</strong> the warp reads 16 consecutive words \\(16i\\) to \\(16i + 15\\), in 16 different banks, and both rows of the warp read the same 16, which is a broadcast.</li>
</ul>
<p>So the inner loop costs exactly two wavefronts per FMA, the number behind the 1/8-of-peak ceiling in <a href="#/cuda-cores/tiled-issue">The Tiled Loop on One SM</a>. The layout is easy to break, though. A kernel that stores the B tile transposed, <code>bt[tx][i]</code>, to read it along a row would make the 32 threads of a 32 × 32 version read a column: 32 different words all in bank \\(i\\), a 32-way conflict that turns 1 wavefront into 32. The next section shows the two standard repairs.</p>
<h3 id="sec-padding">Padding and Swizzling</h3>
<ul>
<li><strong>Padding:</strong> declare <code>float tile[32][33]</code>. Element (r, c) is word 33r + c, so a column (fixed c, r from 0 to 31) hits banks (r + c) mod 32: all 32 different. The cost is one wasted word per row, 3% of the tile.</li>
<li><strong>Swizzling:</strong> store element (r, c) at column c ⊕ r (XOR) instead. Both rows and columns stay conflict-free without wasting space. Real layouts swizzle 16-byte chunks rather than single words, so vector loads stay intact. CUTLASS layouts and Hopper's TMA (with its 32-, 64-, and 128-byte swizzle modes) use this form because tensor-core operand loads need dense, aligned tiles.</li>
</ul>
<h3 id="sec-async">Asynchronous Copies</h3>
<p>Classically a kernel staged a tile by loading global memory into registers and storing the registers to shared memory, which costs registers and instruction slots. Ampere added <code>cp.async</code>, which copies global memory straight into shared memory without passing through registers, and Hopper added the Tensor Memory Accelerator (TMA), which copies a whole multi-dimensional tile from one instruction and signals an asynchronous barrier when it lands. Both let a kernel double-buffer: compute on tile k while tile k + 1 is in flight. See <a href="#/hopper/async">TMA and Asynchronous Barriers</a>.</p>
<p class="refs">References: NVIDIA, <em>CUDA Programming Guide</em> (shared memory banks, asynchronous copies, and TMA) · NVIDIA, <em>CUTLASS</em> documentation (swizzled shared-memory layouts) · Kirk and Hwu, <em>Programming Massively Parallel Processors</em>, Chapter 5 · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 4</p>`,
  practice: {
    guided: [
      {
        q: `<p>A warp reads 4-byte words from shared memory at a fixed stride. What's the conflict degree for each stride?</p><p>Given:</p><ul><li>Thread t reads <code>s[t * k]</code>, for t from 0 to 31</li><li>Strides: k = 3, 6, 12, and 16 words</li><li>32 banks of 4-byte words, with consecutive words in consecutive banks</li></ul>`,
        a: `<ol class="steps"><li><strong>Rule.</strong> Thread t hits bank (k · t) mod 32, which reaches 32 / gcd(k, 32) distinct banks, so each of those banks gets gcd(k, 32) different words.</li><li><strong>k = 3:</strong> gcd(3, 32) = 1, <strong>conflict-free</strong>.</li><li><strong>k = 6:</strong> gcd(6, 32) = 2, <strong>2-way</strong>.</li><li><strong>k = 12:</strong> gcd(12, 32) = 4, <strong>4-way</strong>.</li><li><strong>k = 16:</strong> gcd(16, 32) = 16, <strong>16-way</strong>. The threads reach only banks 0 and 16.</li></ol>`
      },
      {
        q: `<p>A warp reads a column of a 64 × 64 float tile in shared memory. What's the conflict degree, and does padding the rows by one word fix it?</p><p>Given:</p><ul><li>The tile is declared <code>float tile[64][64]</code>, row-major</li><li>The warp's 32 threads read rows r = 0 to 31 of one column c</li><li>The padded version is <code>float tile[64][65]</code></li><li>32 banks of 4-byte words</li></ul>`,
        a: `<ol class="steps"><li><strong>Unpadded bank.</strong> Element (r, c) is word 64r + c, and 64r is a multiple of 32.<div class="math chain"><span>\\(\\displaystyle \\text{bank}(r) = (64r + c) \\bmod 32 \\)</span><span>\\(\\displaystyle = c \\bmod 32 \\)</span></div>Every thread hits the same bank with a different word: <strong>32-way</strong>.</li><li><strong>Padded bank.</strong> Now element (r, c) is word 65r + c, and 65 mod 32 = 1.<div class="math chain"><span>\\(\\displaystyle \\text{bank}(r) = (65r + c) \\bmod 32 \\)</span><span>\\(\\displaystyle = (r + c) \\bmod 32 \\)</span></div></li><li><strong>Padded conflict degree.</strong> For 32 consecutive rows, r + c takes 32 consecutive values, so all 32 banks differ: <strong>conflict-free</strong>.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A histogram kernel counts 8-bit pixel values into 256 shared-memory bins with <code>atomicAdd</code>. It's fast on a natural photo and 10× slower on a mostly black image. Explain the slowdown, and design a fix whose cost you can state.</p><p>Given:</p><ul><li>Each bin is a 4-byte counter, and the block has 8 warps</li><li>Atomics to the same shared-memory address from one warp are serialized</li></ul>`,
        a: `<p>On a black image most threads of a warp increment the same bin. Same-address atomics are serialized, so a warp with 32 identical values takes about 32 passes instead of about 1. (This is not a bank conflict: reads of one word would broadcast, but read-modify-writes can't.)</p><ul><li><strong>Warp aggregation:</strong> use <code>__match_any_sync</code> to find lanes holding equal values, have one leader per group add the group's size with <code>__popc</code>. A uniform warp then does 1 atomic instead of 32. Cost: a few extra instructions per element, which slightly slows the natural-image case.</li><li><strong>Privatized sub-histograms:</strong> give each warp its own 256-bin copy (1 KB per warp, 8 KB for 8 warps) and merge at the end. Cost: shared memory, which may lower occupancy, plus a merge step.</li></ul>`
      },
      {
        q: `<p>Is shared-memory bandwidth or FP32 issue the limit for a register-blocked FP32 GEMM on an A100, with a 4 × 4 output tile per thread? What changes with an 8 × 8 tile?</p><p>Given:</p><ul><li>Shared memory delivers 128 B per cycle per SM, and the accesses are conflict-free</li><li>The SM can do 64 FP32 FMAs per cycle</li><li>Per k step, each thread reads its fragments from shared memory: 4 floats of A and 4 of B for a 4 × 4 tile, 8 and 8 for an 8 × 8 tile</li><li>Assume no reuse across threads (no broadcast)</li></ul>`,
        a: `<ol class="steps"><li><strong>4 × 4 tile, bytes per FMA.</strong> Per k step a thread does 16 FMAs and reads 8 floats.<div class="math chain"><span>\\(\\displaystyle r_{4} = \\frac{8\\ \\text{floats} \\times 4\\ \\text{B}}{16\\ \\text{FMAs}} \\)</span><span>\\(\\displaystyle = 2\\ \\text{B/FMA} \\)</span></div></li><li><strong>4 × 4 tile, bandwidth needed at full FMA rate.</strong><div class="math chain"><span>\\(\\displaystyle D_{4} = 64\\ \\frac{\\text{FMAs}}{\\text{cycle}} \\times 2\\ \\frac{\\text{B}}{\\text{FMA}} \\)</span><span>\\(\\displaystyle = 128\\ \\text{B/cycle} \\)</span></div>That's exactly the shared-memory bandwidth, so the two limits <strong>tie</strong>, and any conflict or extra load makes shared memory the bottleneck.</li><li><strong>8 × 8 tile.</strong> Per k step a thread does 64 FMAs and reads 16 floats.<div class="math chain"><span>\\(\\displaystyle r_{8} = \\frac{16\\ \\text{floats} \\times 4\\ \\text{B}}{64\\ \\text{FMAs}} \\)</span><span>\\(\\displaystyle = 1\\ \\text{B/FMA} \\)</span></div><div class="math chain"><span>\\(\\displaystyle D_{8} = 64\\ \\frac{\\text{FMAs}}{\\text{cycle}} \\times 1\\ \\frac{\\text{B}}{\\text{FMA}} \\)</span><span>\\(\\displaystyle = 64\\ \\text{B/cycle} \\)</span></div>Half the bandwidth, so <strong>FP32 issue</strong> becomes the limit.</li></ol><p>This is register blocking: bigger thread tiles raise FMAs per byte read from shared memory, at the cost of more registers per thread (64 accumulators alone) and lower occupancy. In real kernels, broadcast (threads sharing an A row) lowers the shared-memory load further.</p>`
      },
      {
        q: `<p>A 32 × 32 tiled matrix multiply on an L40 stores its B tile transposed and reads it as <code>bt[tx][i]</code>. What does that do to its ceiling, and how do you fix it?</p><p>Given:</p><ul><li>Tiles are <code>float a_tile[32][32]</code> and <code>float bt[32][32]</code>, so <code>bt[c][r]</code> holds B tile element (r, c)</li><li>A warp is one row of the block: \\(t_y\\) fixed, \\(t_x\\) from 0 to 31</li><li>Per inner-loop step, each thread reads <code>a_tile[ty][i]</code> and <code>bt[tx][i]</code> and does one FMA</li><li>32 banks of 4-byte words, 1 wavefront per cycle per SM, and the SM's FP32 lanes can do 4 warp FMAs per cycle</li><li>L40 FP32 peak: 90.5 TFLOP/s</li><li>Ignore issue slots and every other limit</li></ul>`,
        a: `<ol class="steps"><li><strong>The A read.</strong> All 32 threads read the same word <code>a_tile[ty][i]</code>, a broadcast: 1 wavefront.</li><li><strong>The B read.</strong> Thread \\(t_x\\) reads word \\(32 t_x + i\\), whose bank is \\(i\\) for every thread. That's 32 different words in one bank: a 32-way conflict, 32 wavefronts.</li><li><strong>Ceiling.</strong> 33 wavefronts per warp FMA, at 1 wavefront per cycle, against 4 warp FMAs per cycle.<div class="math chain"><span>\\(\\displaystyle f = \\frac{1\\ \\text{warp FMA} / 33\\ \\text{cycles}}{4\\ \\text{warp FMAs} / 1\\ \\text{cycle}} \\)</span><span>\\(\\displaystyle = \\frac{1}{132} \\)</span></div><div class="math chain"><span>\\(\\displaystyle P = \\frac{90.5\\ \\text{TFLOP/s}}{132} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.69}\\ \\textbf{TFLOP/s} \\)</span></div></li><li><strong>Fix with padding.</strong> Declare <code>float bt[32][33]</code>. Word \\(33 t_x + i\\) is in bank \\((t_x + i) \\bmod 32\\), which differs for every \\(t_x\\), so the B read is 1 wavefront. That's 2 wavefronts per warp FMA.<div class="math chain"><span>\\(\\displaystyle f' = \\frac{1\\ \\text{warp FMA} / 2\\ \\text{cycles}}{4\\ \\text{warp FMAs} / 1\\ \\text{cycle}} \\)</span><span>\\(\\displaystyle = \\frac{1}{8} \\)</span></div><div class="math chain"><span>\\(\\displaystyle P' = \\frac{90.5\\ \\text{TFLOP/s}}{8} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{11.3}\\ \\textbf{TFLOP/s} \\)</span></div></li></ol><p>Padding buys back a factor of 16.5. Simpler still is not to transpose: storing the tile as <code>b_tile[i][tx]</code> makes the warp read 32 consecutive words, conflict-free without any padding. A swizzled layout does the same while keeping 16-byte vector loads intact.</p>`
      }
    ]
  }
}
]);
