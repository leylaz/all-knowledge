/* Section: GPUs for AI Workloads
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "gai"). */

section({
  id: "gai",
  name: "GPUs for AI Workloads",
  cap: "Where GEMMs, attention, and decode land on a GPU",
  sections: [
    { id: "why-ai", label: "AI Is Mostly the Tiled Kernel" },
    { id: "map", label: "Workloads and Their Bounds" }
  ],
  body: `
<p>AI became the GPU's main workload because almost all of its arithmetic is one operation, the matrix multiply that <a href="#/gpu-tiling">Tiling Through Shared Memory</a> builds. Knowing how that kernel behaves tells you most of what you need about where an AI step is fast and where it isn't.</p>
<h3 id="sec-why-ai">AI Is Mostly the Tiled Kernel</h3>
<p>A linear layer computes \\(Y = XW\\): \\(X\\) holds one row per token (\\(M\\) tokens of width \\(K\\)), and \\(W\\) is the \\(K \\times N\\) weight matrix. That's exactly the tiled kernel's \\(C = AB\\), and what changes from one AI step to another is mostly \\(M\\):</p>
<ul>
<li><strong>Training and prefill:</strong> \\(M\\) is thousands of tokens, so every weight loaded into a tile is reused across thousands of rows. These are large, compute-bound GEMMs, and they run on Tensor Cores with production tile sizes (see <a href="#/gpu-kernels/gemm">How a GEMM Kernel Works</a>).</li>
<li><strong>Decode:</strong> each step adds one token per sequence, so \\(M\\) is the batch size, often 1 to a few dozen. An output tile 128 rows tall then has only a handful of real rows, and each weight is used \\(M\\) times per load instead of thousands. The GEMM collapses toward a matrix-vector product and becomes bound by reading the weights from memory.</li>
<li><strong>Attention:</strong> \\(\\text{softmax}(QK^T)V\\) is two matrix multiplies with a softmax between them. Written naively, the \\(N \\times N\\) score matrix goes to HBM and back. FlashAttention applies the tiling idea to the whole expression: tiles of \\(Q\\), \\(K\\), and \\(V\\) stay in shared memory, and the scores never leave the chip.</li>
<li><strong>Everything else</strong> (normalization, activations, residual adds) is elementwise work with almost no reuse, which is why it gets fused into a GEMM's epilogue rather than run as its own kernel (see <a href="#/gpu-kernels/epilogue">Epilogues and Fusion</a>).</li>
</ul>
<h3 id="sec-map">Workloads and Their Bounds</h3>
<div class="tbl"><table>
<tr><th>Work</th><th>Usual bound</th><th>What moves it</th></tr>
<tr><td>Large GEMMs (training, prefill)</td><td>Tensor-core throughput</td><td><ul><li>Lower precision</li><li>Tile shapes that fill every SM (<a href="#/gpu-launch/placement">waves</a>)</li></ul></td></tr>
<tr><td>Decode at small batch</td><td>HBM bandwidth (reading weights)</td><td><ul><li>Batching</li><li>Weight quantization</li></ul></td></tr>
<tr><td>Elementwise and normalization</td><td>HBM bandwidth</td><td>Fusion into a neighboring GEMM (<a href="#/gpu-kernels/epilogue">epilogues</a>)</td></tr>
<tr><td>Attention over long sequences</td><td>HBM traffic for the score matrix, unless tiled</td><td>Tiling in shared memory (FlashAttention)</td></tr>
<tr><td>Multi-GPU layers</td><td>NVLink or network bandwidth</td><td>Overlapping communication with compute</td></tr>
</table></div>
<p>The page below places each one on the roofline and works through the bounds: <a href="#/gen-gpus">GPUs for Generative AI</a>.</p>`,
  practice: {
    guided: [
      {
        q: `<p>What is the decode upper bound, in tokens per second, for Llama 3 8B in FP16 on an RTX 4090 at batch size 1?</p><p>Given:</p><ul><li>Parameters: about 8 × 10<sup>9</sup>, stored as 2-byte FP16 values</li><li>Memory bandwidth: 1,008 GB/s</li><li>Every weight is read once per generated token</li><li>Ignore the KV cache and activations</li></ul>`,
        a: `<ol class="steps"><li><strong>Bytes per token.</strong> Every weight is read once.<div class="math chain"><span>\\(\\displaystyle S = 8 \\times 10^{9}\\ \\text{params} \\times \\frac{2\\ \\text{B}}{1\\ \\text{param}} \\)</span><span>\\(\\displaystyle = 16\\ \\text{GB} \\)</span></div></li><li><strong>Time per token.</strong> The read can't finish faster than the bandwidth allows.<div class="math chain"><span>\\(\\displaystyle t \\ge \\frac{16\\ \\text{GB}}{1{,}008\\ \\text{GB/s}} \\)</span><span>\\(\\displaystyle \\approx 15.9\\ \\text{ms} \\)</span></div></li><li><strong>Tokens per second.</strong><div class="math chain"><span>\\(\\displaystyle r \\le \\frac{1{,}008\\ \\text{GB/s}}{16\\ \\text{GB/token}} \\)</span><span>\\(\\displaystyle = \\mathbf{63}\\ \\textbf{tokens/s} \\)</span></div>The card's 24 GB holds the weights with about 8 GB left for the KV cache and activations.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>At what batch size does FP16 decode stop being memory-bound on an A100 40 GB, and why do real servers see the crossover at a different point?</p><p>Given:</p><ul><li>Dense FP16 Tensor Core throughput: 312 TFLOP/s</li><li>HBM bandwidth: 1,555 GB/s</li><li>Each parameter costs 2 FLOPs per sequence per token and 2 bytes to read</li><li>Weights are read once per step for the whole batch</li></ul>`,
        a: `<ol class="steps"><li><strong>Ridge point.</strong><div class="math chain"><span>\\(\\displaystyle I^{*} = \\frac{312 \\times 10^{12}\\ \\text{FLOP/s}}{1{,}555 \\times 10^{9}\\ \\text{B/s}} \\)</span><span>\\(\\displaystyle \\approx 200.6\\ \\text{FLOP/B} \\)</span></div></li><li><strong>Intensity at batch \\(B\\).</strong> Each parameter is read once, 2 bytes, and does 2 FLOPs for each of the \\(B\\) sequences.<div class="math chain"><span>\\(\\displaystyle I(B) = \\frac{2B\\ \\text{FLOP}}{2\\ \\text{B}} \\)</span><span>\\(\\displaystyle = B\\ \\text{FLOP/B} \\)</span></div></li><li><strong>Crossover.</strong> Set the two equal: <strong>\\(B \\approx 201\\)</strong>.</li></ol><p>In practice the KV cache moves it. Each sequence reads its own KV cache every step, and that traffic grows with batch size and context length without any reuse across the batch, so attention stays memory-bound at any batch size. Long contexts can also run out of HBM capacity for the KV cache well before batch 201. Quantized weights (FP8 or 4-bit) lower the bytes per parameter, which lowers the crossover batch if compute stays at FP16 rates or raises the ridge if compute moves to FP8.</p>`
      },
      {
        q: `<p>One feed-forward up-projection of Llama 3 8B runs in decode at batch 8 on an A100 40 GB, using a GEMM kernel whose output tiles are 128 rows by 128 columns. What fraction of each tile's Tensor Core work is useful, and does that waste matter?</p><p>Given:</p><ul><li>Weight matrix: 4,096 × 14,336, FP16 (2 bytes per value)</li><li>Batch: 8 tokens, so the activation matrix is 8 × 4,096</li><li>Dense FP16 Tensor Core throughput: 312 TFLOP/s</li><li>HBM bandwidth: 1,555 GB/s</li><li>The weights are not in cache, and activations and outputs are negligible traffic</li></ul>`,
        a: `<ol class="steps"><li><strong>Useful share of a tile.</strong> The tile computes 128 output rows, but only 8 correspond to real tokens. The other 120 rows are padding.<div class="math chain"><span>\\(\\displaystyle u = \\frac{8\\ \\text{rows}}{128\\ \\text{rows}} \\)</span><span>\\(\\displaystyle = \\mathbf{6.25\\%} \\)</span></div></li><li><strong>Time to read the weights.</strong><div class="math chain"><span>\\(\\displaystyle t_{\\text{mem}} = \\frac{4{,}096 \\times 14{,}336 \\times 2\\ \\text{B}}{1{,}555 \\times 10^{9}\\ \\text{B/s}} \\)</span><span>\\(\\displaystyle \\approx 75.5\\ \\mu\\text{s} \\)</span></div></li><li><strong>Time for the useful math.</strong> 2 FLOPs per weight per token.<div class="math chain"><span>\\(\\displaystyle t_{\\text{math}} = \\frac{2 \\times 8 \\times 4{,}096 \\times 14{,}336\\ \\text{FLOP}}{312 \\times 10^{12}\\ \\text{FLOP/s}} \\)</span><span>\\(\\displaystyle \\approx 3.01\\ \\mu\\text{s} \\)</span></div></li><li><strong>Time for the padded math.</strong> The tiles do 128 / 8 = 16 times the useful work.<div class="math chain"><span>\\(\\displaystyle t_{\\text{tile}} = 16 \\times 3.01\\ \\mu\\text{s} \\)</span><span>\\(\\displaystyle \\approx 48.2\\ \\mu\\text{s} \\)</span></div></li></ol><p>The waste doesn't decide the run time, but it comes close: even the padded math (about 48 µs) finishes before the weights arrive (about 76 µs), so the step stays memory-bound at about 76 µs. The padded math costs the same 48 µs at any batch up to 128, though. With FP8 weights the read halves to about 38 µs, and then the wasted rows, not memory, set the time. That's why decode libraries ship kernels with short, wide tiles (or split K across blocks) rather than reusing the training GEMM's square tiles.</p>`
      }
    ]
  }
}, [
{
  id: "gen-gpus",
  region: "gai",
  title: "GPUs for Generative AI",
  sections: [
    { id: "gpu-arch", label: "GPU Architecture" },
    { id: "roofline", label: "Roofline" },
    { id: "llm-bound", label: "LLM Inference" },
    { id: "diff-gpu", label: "Diffusion on GPUs" },
    { id: "scaling-past-gpu", label: "Scaling Past One GPU" },
    { id: "energy-question", label: "The Energy Question" },
    { id: "perf-modeling", label: "Connecting to Performance Modeling" }
  ],
  body: `
<p>Generative models are huge piles of matrix math repeated many times. GPUs became the standard platform because they deliver enormous parallel arithmetic and memory bandwidth, and their software stack makes that usable. This page places the main steps of training and inference on a GPU's roofline and works out what bounds each one.</p>
<h3 id="sec-gpu-arch">GPU Architecture in Brief</h3>
<p>Each step below maps onto the tiled matrix multiply and the hardware behind it:</p>
<ul>
<li><strong>Tensor Cores</strong> do the GEMMs, at low precision (FP16, BF16, FP8). See <a href="#/gpu-kernels/tensor-cores">Tensor Cores</a>.</li>
<li><strong>Latency hiding by resident warps and blocks</strong> keeps them fed. See <a href="#/warp-sched/tiled-model">Latency Hiding in the Tiled Kernel</a>.</li>
<li><strong>HBM plus on-chip reuse</strong> decides whether a step is compute- or memory-bound. See <a href="#/r/gmem">GPU Memory System</a>.</li>
</ul>
<h3 id="sec-roofline">Where AI Kernels Sit on the Roofline</h3>
<p>The roofline (introduced in <a href="#/gpu-compute/intensity">FLOPs per Byte</a>) bounds a kernel's rate by \\(\\min(\\text{peak},\\ \\text{AI} \\times \\text{bandwidth})\\), where AI is its arithmetic intensity, FLOPs per byte of memory traffic. Kernels left of the <strong>ridge point</strong> (peak ÷ bandwidth) are memory-bound, and kernels right of it can be compute-bound. On an H100 SXM with BF16 Tensor Cores (989 TFLOP/s dense, 3.35 TB/s of HBM3), the ridge sits at about 295 FLOP/B, and the steps of an LLM spread across four orders of magnitude:</p>
<div class="tbl"><svg viewBox="0 0 680 340" role="img" aria-label="Roofline for an H100 SXM in BF16, log-log. The horizontal axis is arithmetic intensity from 0.1 to 10,000 FLOP per byte, the vertical axis attainable throughput from 0.1 to 1,000 TFLOP per second. The memory roof rises at 3.35 TB per second until the ridge at about 295 FLOP per byte, where it meets the flat compute roof at 989 TFLOP per second. Five kernels are marked: a BF16 ReLU at 0.25 FLOP per byte and 0.84 TFLOP per second, decode at batch 1 at 1 FLOP per byte and 3.35 TFLOP per second, decode attention with grouped-query heads at about 4 FLOP per byte and 13.4 TFLOP per second, decode at batch 64 at 64 FLOP per byte and 214 TFLOP per second, and a 4,096 cubed GEMM at 1,365 FLOP per byte, on the compute roof at 989 TFLOP per second." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<g style="stroke:var(--rule);stroke-width:1"><path d="M70,290H650M70,225H650M70,160H650M70,95H650M70,30H650"/><path d="M70,30V290M186,30V290M302,30V290M418,30V290M534,30V290M650,30V290"/></g>
<g style="font-size:11px;fill:var(--muted)" text-anchor="middle"><text x="70" y="306">0.1</text><text x="186" y="306">1</text><text x="302" y="306">10</text><text x="418" y="306">100</text><text x="534" y="306">1,000</text><text x="650" y="306">10,000</text><text x="360" y="326">Arithmetic intensity (FLOP/B)</text></g>
<g style="font-size:11px;fill:var(--muted)" text-anchor="end"><text x="64" y="294">0.1</text><text x="64" y="229">1</text><text x="64" y="164">10</text><text x="64" y="99">100</text><text x="64" y="34">1,000</text></g>
<text x="16" y="160" transform="rotate(-90 16 160)" text-anchor="middle" style="font-size:11px;fill:var(--muted)">TFLOP/s</text>
<path d="M70,255.9L472.5,30.3H650" style="fill:none;stroke:var(--trace);stroke-width:2.5"/>
<g style="font-size:11px;fill:var(--trace)"><text x="520" y="22">989 TFLOP/s compute roof</text><text x="306" y="162" transform="rotate(-29.3 306 162)">3.35 TB/s memory roof</text></g>
<line x1="472.5" y1="30.3" x2="472.5" y2="290" style="stroke:var(--muted);stroke-width:1;stroke-dasharray:4 3"/>
<text x="478" y="282" style="font-size:11px;fill:var(--muted)">ridge ≈ 295</text>
<g style="fill:var(--pad);stroke:var(--surface);stroke-width:1.5"><circle cx="116.2" cy="230" r="5"/><circle cx="186" cy="190.9" r="5"/><circle cx="255.8" cy="151.7" r="5"/><circle cx="395.5" cy="73.5" r="5"/><circle cx="549.7" cy="30.3" r="5"/></g>
<g style="font-size:11px;fill:var(--ink)"><text x="124" y="248">ReLU (BF16)</text><text x="556" y="50">GEMM 4,096³</text></g>
<g style="font-size:11px;fill:var(--ink)" text-anchor="end"><text x="178" y="184">Decode, batch 1</text><text x="248" y="144">Decode attention</text><text x="388" y="64">Decode, batch 64</text></g>
</svg></div>
<ul>
<li><strong>Elementwise work</strong> such as a BF16 ReLU does 1 FLOP per 2 bytes read and 2 written, 0.25 FLOP/B: under 0.1% of peak. Fusion is the only fix.</li>
<li><strong>Decode at batch 1</strong> does 2 FLOPs per 2-byte weight, 1 FLOP/B, so about 3.35 TFLOP/s of Tensor Core work. Batching multiplies the intensity: at batch 64 it's 64 FLOP/B and about 214 TFLOP/s, still left of the ridge.</li>
<li><strong>Decode attention</strong> reads each sequence's own KV cache, which no other sequence shares, so batching doesn't raise its intensity. With grouped-query attention (Llama 3 shares each key and value head among 4 query heads), each cached value feeds 4 heads, about 4 FLOP/B.</li>
<li><strong>Large GEMMs</strong> in training and prefill reach \\(N/3\\) FLOP/B at minimum traffic for 2-byte values, about 1,365 FLOP/B for \\(N = 4{,}096\\), past the ridge. Whether a real kernel gets there depends on its tiles capturing that reuse, the whole subject of <a href="#/gpu-tiling">Tiling Through Shared Memory</a> and <a href="#/gpu-kernels">Beyond Tiling</a>.</li>
</ul>
<h3 id="sec-llm-bound">LLM Inference: Prefill vs. Decode</h3>
<p>Prefill runs every prompt token through the network at once, so its matrix multiplies are large and compute-bound. Decode generates one token at a time and reads every weight for each one, at about 1 FLOP per byte in FP16, so it's memory-bound:</p>
<p class="eq">Tokens/s per sequence ≤ <span class="frac"><span>memory bandwidth</span><span>model size in bytes</span></span></p>
<p>Batching, the KV cache, and quantization all move this bound. They're covered in <a href="#/llm-phases">Prefill and Decode</a>, <a href="#/llm-kvcache">The KV Cache</a>, and <a href="#/llm-faster">Making Inference Faster</a>.</p>
<h3 id="sec-diff-gpu">Diffusion on GPUs</h3>
<p>Each denoising step runs a convolution- or attention-heavy network over the entire latent at once: large, regular, parallel work that keeps Tensor Cores busy (compute-bound). The cost is the sequential chain of steps, so latency = steps × time per step. Random noise for each step comes from fast parallel generators, a small cost next to the network itself.</p>
<h3 id="sec-scaling-past-gpu">Scaling Past One GPU</h3>
<p>Big models are split across GPUs with tensor parallelism (each layer's matrices divided among GPUs) and pipeline parallelism (different layers on different GPUs), connected by high-bandwidth links. Communication between GPUs then becomes another bottleneck to model.</p>
<h3 id="sec-energy-question">The Energy Question</h3>
<p>Moving data costs far more energy than computing on it. Horowitz's ISSCC 2014 survey, at 45 nm, puts a DRAM access at 1 to 2 nJ, a couple of orders of magnitude more than an on-chip cache access or an arithmetic operation (about 10 pJ), and much of that DRAM cost is the off-chip I/O. Newer processes shrink the arithmetic more than the wires, so the gap hasn't closed. That makes reuse an energy question as well as a speed one:</p>
<ul>
<li><strong>Tiling saves energy in proportion to the loads it removes.</strong> The 16 × 16 tiled kernel requests 16 times fewer elements from global memory than the naive one, and every request it avoids is an access that never pays the off-chip price.</li>
<li><strong>Memory-bound steps are energy-bound too.</strong> Decode at small batch spends most of its energy streaming weights, which is why lower-precision weights (fewer bytes per parameter) save energy as well as time.</li>
<li><strong>Alternative hardware targets the same gap:</strong> more on-chip SRAM per FLOP, near-memory compute, and lower-precision formats all aim to cut the bytes moved per useful operation.</li>
</ul>
<h3 id="sec-perf-modeling">Connecting to Performance Modeling</h3>
<p>The same questions from CPU work apply: what's the bottleneck (compute, memory bandwidth, latency, communication), what's the arithmetic intensity, how well are the units utilized (occupancy, warp divergence, memory coalescing), and how does a design change move the workload on the roofline? <a href="#/r/gperf">GPU Performance Modeling</a> covers the models that answer them.</p>
<p class="refs">References: Williams, Waterman, and Patterson, "Roofline: An Insightful Visual Performance Model for Multicore Architectures," CACM 2009 · Horowitz, "Computing's Energy Problem (and What We Can Do About It)," ISSCC 2014 · Dao et al., "FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness," NeurIPS 2022 · Meta, Llama 3 model card (grouped-query attention)</p>`,
  practice: {
    guided: [
      {
        q: `<p>What is the decode upper bound for Llama 3 70B in FP8 on one H100 PCIe, at batch 1 and at batch 32?</p><p>Given:</p><ul><li>Parameters: 70.6 × 10<sup>9</sup>, stored as 1-byte FP8 values</li><li>Memory: 80 GB of HBM2e at 2,000 GB/s</li><li>Every weight is read once per decode step, for the whole batch</li><li>Ignore the KV cache, and assume the step stays memory-bound at batch 32</li></ul>`,
        a: `<ol class="steps"><li><strong>Bytes per step.</strong> The weights fit in the 80 GB, and every step reads all of them.<div class="math chain"><span>\\(\\displaystyle S = 70.6 \\times 10^{9}\\ \\text{params} \\times \\frac{1\\ \\text{B}}{1\\ \\text{param}} \\)</span><span>\\(\\displaystyle = 70.6\\ \\text{GB} \\)</span></div></li><li><strong>Time per step.</strong><div class="math chain"><span>\\(\\displaystyle t \\ge \\frac{70.6\\ \\text{GB}}{2{,}000\\ \\text{GB/s}} \\)</span><span>\\(\\displaystyle = 35.3\\ \\text{ms} \\)</span></div></li><li><strong>Batch 1.</strong> One token per step.<div class="math chain"><span>\\(\\displaystyle r_{1} \\le \\frac{1\\ \\text{token}}{35.3\\ \\text{ms}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{28.3}\\ \\textbf{tokens/s} \\)</span></div></li><li><strong>Batch 32.</strong> The same weight read serves 32 sequences, so each step produces 32 tokens in the same time.<div class="math chain"><span>\\(\\displaystyle r_{32} \\le \\frac{32\\ \\text{tokens}}{35.3\\ \\text{ms}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{906}\\ \\textbf{tokens/s} \\)</span></div>Real numbers are lower: the KV cache adds traffic that grows with batch and context, and kernels don't reach full bandwidth.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Is a 4,096 × 4,096 × 4,096 FP16 matrix multiply compute-bound or memory-bound on an A40? What about LLM decode at batch 1?</p><p>Given:</p><ul><li>Dense FP16 Tensor Core throughput with FP32 accumulate: 149.7 TFLOP/s</li><li>Memory bandwidth: 696 GB/s</li><li>GEMM: 2N<sup>3</sup> FLOPs, and at minimum traffic it reads A and B and writes C once each, three N × N matrices of 2-byte values in all</li><li>Decode: 2 FLOPs and 2 bytes per parameter per token</li></ul>`,
        a: `<ol class="steps"><li><strong>Ridge point.</strong><div class="math chain"><span>\\(\\displaystyle I^{*} = \\frac{149.7 \\times 10^{12}\\ \\text{FLOP/s}}{696 \\times 10^{9}\\ \\text{B/s}} \\)</span><span>\\(\\displaystyle \\approx 215\\ \\text{FLOP/B} \\)</span></div></li><li><strong>GEMM intensity.</strong><div class="math chain"><span>\\(\\displaystyle I_{\\text{GEMM}} = \\frac{2N^{3}\\ \\text{FLOP}}{3N^{2} \\times 2\\ \\text{B}} = \\frac{N}{3} \\)</span><span>\\(\\displaystyle = \\frac{4{,}096}{3} \\approx 1{,}365\\ \\text{FLOP/B} \\)</span></div>That's well past the ridge, so the GEMM is <strong>compute-bound</strong>.</li><li><strong>Decode intensity.</strong><div class="math chain"><span>\\(\\displaystyle I_{\\text{dec}} = \\frac{2\\ \\text{FLOP}}{2\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 1\\ \\text{FLOP/B} \\)</span></div>That's far below the ridge, so decode is <strong>memory-bound</strong>, using under 1% of the Tensor Core peak (1 / 215 ≈ 0.47%).</li></ol>`
      },
      {
        q: `<p>Why does FlashAttention speed up attention without changing the math?</p>`,
        a: `<p>Standard attention writes the full N × N score matrix to GPU memory (HBM), reads it back for softmax, and reads it again to multiply by V: huge memory traffic for long sequences. FlashAttention splits Q, K, and V into tiles that fit in on-chip shared memory, computes softmax incrementally (tracking running maximums and sums), and never writes the full N × N matrix to HBM. Same results, far fewer bytes moved, so higher arithmetic intensity. It's a memory-hierarchy optimization, the same idea as cache blocking in CPU code.</p>`
      }
    ]
  }
}
]);
