/* Section: AI accelerators
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "accel"). */

section({
  id: "accel",
  name: "AI Accelerators",
  cap: "Chips built only for neural networks, and why they look nothing like a CPU",
  sections: [
    { id: "what", label: "What an AI Accelerator Is" },
    { id: "uses", label: "What They Are Used For" },
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: `
<p>A GPU became the default AI chip by accident: it was built for graphics, and matrix math happened to fit it. An AI accelerator is built for that math on purpose. It drops nearly everything a CPU or GPU spends transistors on to run arbitrary code, and spends them on matrix units and on-chip memory instead. This region explains why that trade pays off, how the hardware works, and what it costs.</p>
<h3 id="sec-what">What an AI Accelerator Is</h3>
<p>Hennessy and Patterson call it a <strong>domain-specific architecture</strong> (DSA): a processor tailored to one class of programs instead of all of them. For neural networks, the class is narrow enough to design around:</p>
<ul>
<li>Most of the arithmetic is matrix multiplication, with a few elementwise and reduction operations (activations, softmax, normalization) between them.</li>
<li>The access pattern of every tensor is known before the program runs, so hardware doesn't need to guess (no caches, branch predictors, or out-of-order windows).</li>
<li>Low precision is enough: 16-bit or 8-bit numbers instead of 32- or 64-bit ones.</li>
</ul>
<p>The result is a chip whose die is mostly multiply-accumulate units and SRAM, controlled by a compiler rather than by hardware that discovers parallelism at run time.</p>
<h3 id="sec-uses">What They Are Used For</h3>
<div class="tbl"><table>
<tr><th>Use</th><th>What matters most</th><th>Examples</th></tr>
<tr><td>Training large models</td><td><ul><li>Peak matrix throughput</li><li>HBM capacity and bandwidth</li><li>Fast links between thousands of chips</li></ul></td><td>Google TPU pods, AWS Trainium, Intel Gaudi</td></tr>
<tr><td>Inference serving in data centers</td><td><ul><li>Cost and energy per token or per query</li><li>Memory bandwidth (decode reads every weight per step)</li><li>Tail latency</li></ul></td><td>Google's first TPU and Ironwood, Meta MTIA, Groq, Cerebras inference</td></tr>
<tr><td>Recommendation and ranking</td><td><ul><li>Embedding lookups (sparse, memory-bound)</li><li>Large memory capacity</li></ul></td><td>TPU SparseCores, Meta MTIA</td></tr>
<tr><td>Phones, laptops, cars</td><td><ul><li>Energy per inference within a few watts</li><li>INT8 and lower precision</li></ul></td><td>The NPUs inside phone and laptop SoCs</td></tr>
</table></div>
<p>They matter because AI demand grows faster than general-purpose chips improve. Google built its first TPU after a 2013 projection that speech recognition alone would make it double its data centers if it ran on CPUs. Every large AI company now either designs its own accelerator or buys one, and the GPUs they compete with have themselves become partly accelerators, with matrix units (Tensor Cores) taking a growing share of the die.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<div class="tbl"><table>
<tr><th>Question</th><th>Page</th></tr>
<tr><td>Why build special hardware at all, and what did the first TPU prove?</td><td><a href="#/accel-why">Why Build an AI Accelerator</a></td></tr>
<tr><td>How does the matrix unit work, cycle by cycle?</td><td><a href="#/accel-systolic">Systolic Arrays</a></td></tr>
<tr><td>Why no caches, and who decides what sits in SRAM?</td><td><a href="#/accel-memory">Scratchpads, HBM, and the Compiler</a></td></tr>
<tr><td>What do real chips look like today?</td><td><a href="#/accel-chips">Today's AI Accelerators</a></td></tr>
<tr><td>How do thousands of chips work as one?</td><td><a href="#/accel-scale">Scaling Out: Pods and Interconnects</a></td></tr>
<tr><td>When is a GPU the better choice, and how do you model either one?</td><td><a href="#/accel-vs-gpu">GPU or Accelerator?</a></td></tr>
</table></div>
<p>The GPU side of the story, including how a GEMM maps onto Tensor Cores, is in <a href="#/r/gai">GPUs for AI Workloads</a>. The number formats these chips use are on <a href="#/fp-ml-formats">Low-Precision ML Formats</a>.</p>`,
  practice: {
    guided: [
      {
        q: `<p>Meta's second-generation MTIA spreads its compute over a grid of processing elements (PEs). How many FP16 multiply-accumulates (FMAs) does each PE do per cycle, and how does that compare with one CPU core's vector units?</p><p>Given:</p><ul><li>PE grid: 8 × 8 = 64 PEs</li><li>Clock: 1.35 GHz</li><li>Peak dense FP16 throughput: 177 TFLOP/s</li><li>One FMA counts as 2 FLOP</li><li>A Sapphire Rapids core with AVX-512 FP16: 64 FP16 FMAs/cycle (2 FMA units × 32 lanes)</li><li>Assume the peak is spread evenly over the PEs</li></ul>`,
        a: `<ol class="steps"><li><strong>FMAs per PE per cycle.</strong> Divide the chip's peak by the clock, the number of PEs, and the 2 FLOP in each FMA.<div class="math chain"><span>\\(\\displaystyle f_{\\text{PE}} = \\frac{177\\times 10^{12}\\ \\text{FLOP/s}}{1.35\\times 10^{9}\\ \\text{cycles/s} \\times 64\\ \\text{PEs} \\times 2\\ \\text{FLOP/FMA}} \\)</span><span>\\(\\displaystyle = \\frac{177\\times 10^{12}\\ \\text{FMA}}{1.728\\times 10^{11}\\ \\text{PE-cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1024}\\ \\textbf{FMAs/PE-cycle} \\)</span></div>That is the size of a 32 × 32 array of multipliers in every PE.</li><li><strong>Compared with a CPU core.</strong> Divide by the core's vector FMA rate.<div class="math chain"><span>\\(\\displaystyle \\frac{1024.3\\ \\text{FMAs/cycle}}{64\\ \\text{FMAs/cycle}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{16} \\)</span></div>Each PE does about 16 times the FP16 math per cycle of a whole server core's vector units, and the chip holds 64 of them in a 90 W part. That is where the area goes when there's no out-of-order machinery to pay for.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A team running a large recommendation-ranking service asks whether to design its own inference accelerator instead of buying GPUs. What questions decide it, and what would make you say no?</p><p class="given">Assume the team would design the chip itself, with a first chip about 2 to 3 years after the decision.</p>`,
        a: `<p>A custom chip pays off only when a large, stable workload makes up for a fixed cost and a long delay. The questions:</p><ul><li><strong>Scale:</strong> is the fleet big enough? Design, masks, and software cost tens to hundreds of millions of dollars, so the chip has to replace thousands of GPUs to amortize that.</li><li><strong>Stability:</strong> will the model look the same in 3 years? A chip tuned for today's ranking model may miss tomorrow's (new attention variants, much larger embeddings). The more programmable the vector side, the safer.</li><li><strong>The real bottleneck:</strong> ranking is often bound by embedding lookups and memory capacity, not FLOPs. If so, a chip with modest compute, large SRAM, and cheap high-capacity DRAM can beat a GPU on cost. If the workload is dense GEMMs, GPUs already do that well.</li><li><strong>Target gain:</strong> Google's first TPU set out to beat GPUs on cost-performance by 10×. A gain under about 2× usually disappears when the next GPU generation ships during the design.</li><li><strong>Software:</strong> who writes the compiler, kernels, and framework integration, and keeps them current?</li><li><strong>Supply and control:</strong> owning the design avoids GPU allocation limits and vendor margins.</li></ul><p>Say no if the fleet is small, the models change quickly, or the workload is dense GEMMs where the GPU's next generation will close any gap before the chip ships.</p>`
      }
    ]
  }
}, [
{
  id: "accel-why",
  region: "accel",
  title: "Why Build an AI Accelerator",
  book: `Textbook: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em> (6th ed.), Chapter 7, Domain-Specific Architectures.`,
  sections: [
    { id: "end", label: "The End of Free Scaling" },
    { id: "energy", label: "Where the Energy Goes" },
    { id: "guidelines", label: "Five Guidelines for a Domain-Specific Chip" },
    { id: "tpu1", label: "The First TPU" },
    { id: "costs", label: "What You Give Up" }
  ],
  body: `
<p>A CPU can run a neural network, and so can a GPU. The reason to build a third kind of chip is energy and cost: for the narrow job of dense tensor math, a chip that does nothing else can be 10 to 80 times more efficient. This page explains where that factor comes from.</p>
<h3 id="sec-end">The End of Free Scaling</h3>
<p>For decades, each process generation made transistors smaller, faster, and lower in power at the same time (Dennard scaling), so general-purpose chips got faster for free. Dennard scaling ended around 2005, when supply voltage stopped dropping. Moore's law has also slowed. Since then, a general-purpose core gains only a few percent per year in single-thread performance, and its performance per watt improves slowly too.</p>
<p>Hennessy and Patterson's conclusion in Chapter 7 is that the remaining path to large gains in performance per watt is to specialize: give up generality for one domain. Neural networks are the ideal domain for it, because their demand has grown much faster than general-purpose chips could keep up with.</p>
<h3 id="sec-energy">Where the Energy Goes</h3>
<p>Horowitz's ISSCC 2014 survey, at 45 nm, gives the energy of basic operations (see also <a href="#/gen-gpus/energy-question">The Energy Question</a>):</p>
<div class="tbl"><table>
<tr><th>Operation</th><th>Energy</th></tr>
<tr><td>8-bit integer add</td><td>0.03 pJ</td></tr>
<tr><td>8-bit integer multiply</td><td>0.2 pJ</td></tr>
<tr><td>32-bit float add</td><td>0.9 pJ</td></tr>
<tr><td>32-bit float multiply</td><td>3.7 pJ</td></tr>
<tr><td>64-bit read from an 8 KB SRAM</td><td>10 pJ</td></tr>
<tr><td>64-bit read from DRAM</td><td>1,300 to 2,600 pJ</td></tr>
</table></div>
<p>Two lessons fall out:</p>
<ul>
<li><strong>Smaller numbers are much cheaper.</strong> An 8-bit multiply costs about 1/18 of a 32-bit float multiply. Neural networks tolerate low precision, so an accelerator gets that factor almost for free.</li>
<li><strong>Arithmetic is cheap and everything around it is expensive.</strong> On a CPU, the add itself is a tiny share of an instruction's energy. Most of it goes to fetching and decoding the instruction, renaming registers, scheduling, and reading the register file and caches. An accelerator removes that overhead by doing thousands of multiply-accumulates per instruction and by reusing each operand many times once it is on chip.</li>
</ul>
<h3 id="sec-guidelines">Five Guidelines for a Domain-Specific Chip</h3>
<p>Hennessy and Patterson distill DSA design into five guidelines. Every accelerator in this region follows them:</p>
<ol>
<li><strong>Use dedicated memories to minimize the distance data moves.</strong> Software-managed SRAM buffers next to the compute units, instead of caches (see <a href="#/accel-memory">Scratchpads, HBM, and the Compiler</a>).</li>
<li><strong>Spend the resources saved from dropping advanced microarchitecture on more arithmetic units or bigger memories.</strong> No branch prediction, out-of-order execution, or speculation.</li>
<li><strong>Use the easiest form of parallelism that matches the domain.</strong> Matrix math is data-parallel, so one instruction drives a whole array of multipliers (see <a href="#/accel-systolic">Systolic Arrays</a>).</li>
<li><strong>Reduce data size and type to the simplest the domain needs.</strong> INT8 for inference, BF16 and FP8 for training (see <a href="#/fp-ml-formats">Low-Precision ML Formats</a>).</li>
<li><strong>Use a domain-specific programming language.</strong> Programs come from TensorFlow, JAX, or PyTorch through a compiler such as XLA, not from hand-written C.</li>
</ol>
<h3 id="sec-tpu1">The First TPU</h3>
<p>Google's TPU paper (Jouppi et al., ISCA 2017) is the case study H&amp;P use. In 2013, Google projected that if users spoke to voice search for 3 minutes a day, running the speech networks on CPUs would require doubling its data centers. It started a crash project to build an inference chip with 10 times the cost-performance of GPUs, and had it designed, built, and deployed in 15 months.</p>
<ul>
<li><strong>Coprocessor:</strong> a PCIe Gen3 x16 card. The host sends it instructions, so the TPU fetches nothing itself, closer in spirit to a floating-point coprocessor than to a GPU.</li>
<li><strong>Matrix unit:</strong> 256 × 256 = 65,536 8-bit multiply-accumulate units running at 700 MHz, for a peak of 65,536 MACs × 2 operations × 700 MHz ≈ 92 TOPS.</li>
<li><strong>Memory:</strong> a 24 MiB Unified Buffer for activations and 4 MiB of 32-bit accumulators on chip, and 8 GiB of DDR3 for weights at 34 GB/s.</li>
<li><strong>ISA:</strong> about a dozen CISC instructions, such as Read_Weights, MatrixMultiply, and Activate, each running for thousands of cycles. Control logic is just 2% of the die.</li>
<li><strong>Chip:</strong> 28 nm, 700 MHz, 75 W TDP, about 40 W measured when busy.</li>
</ul>
<p>The results came from production workloads: MLPs (61% of the load), LSTMs (29%), and CNNs (5%). The TPU was 15 to 30 times faster than the contemporary Haswell CPU and K80 GPU, with 30 to 80 times the performance per watt. A large part of the speed came from latency: the application required a 99th-percentile response time of 7 ms. Under that limit, the K80 could run MLP0 only at batch 16, for 13,461 inferences per second. The TPU's simple, deterministic pipeline ran it at batch 200 for 225,000 inferences per second. Hardware that doesn't speculate has a short and predictable tail.</p>
<p>The paper's own critique is just as instructive: most of the applications were limited by the 34 GB/s weight memory, not by the matrix unit. The authors estimated that GDDR5 memory like the GPU's would have tripled achieved performance. Every later TPU uses HBM.</p>
<h3 id="sec-costs">What You Give Up</h3>
<ul>
<li><strong>Flexibility:</strong> an operation the chip wasn't designed for runs slowly or falls back to the host. A chip tuned for one model family can be stranded when the field moves on, as CNN-focused designs were when transformers arrived.</li>
<li><strong>Software:</strong> a new chip needs a compiler, kernels, and framework support. NVIDIA's CUDA ecosystem is the hardest thing for competitors to match.</li>
<li><strong>Fixed cost and time:</strong> design and masks cost tens to hundreds of millions of dollars and take years, so the chip has to be built at large scale and still be competitive when it ships.</li>
</ul>
<p>This is why the companies that build their own accelerators are mostly the ones with enough internal AI demand to fill them: Google, Amazon, Meta, and Microsoft.</p>
<p class="refs">Further reading:</p><ul class="refs"><li>Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em> (6th ed.), Chapter 7</li><li>Jouppi et al., “In-Datacenter Performance Analysis of a Tensor Processing Unit” (ISCA 2017)</li><li>Horowitz, “Computing's Energy Problem (and What We Can Do About It)” (ISSCC 2014)</li></ul>`,
  practice: {
    guided: [
      {
        q: `<p>Google's TPU v3 has the same number of multiply-accumulate units as the first TPU, but in a different arrangement. What peak BF16 throughput do its matrix units give, does it match the published 123 TFLOP/s, and how much is that per watt?</p><p>Given:</p><ul><li>TensorCores per chip: 2</li><li>Matrix units (MXUs) per TensorCore: 2</li><li>Each MXU: 128 × 128 multiply-accumulate units, each doing one BF16 multiply-add (2 FLOP) per cycle</li><li>Clock: 940 MHz</li><li>Mean measured power of the chip and its HBM on production work: 220 W</li><li>Count only the MXUs, not the vector units</li></ul>`,
        a: `<ol class="steps"><li><strong>Count the MACs.</strong> Multiply the units per chip down to single multiply-accumulators.<div class="math chain"><span>\\(\\displaystyle M = 2\\ \\text{TensorCores} \\times \\frac{2\\ \\text{MXUs}}{1\\ \\text{TensorCore}} \\times \\frac{128 \\times 128\\ \\text{MACs}}{1\\ \\text{MXU}} \\)</span><span>\\(\\displaystyle = 65{,}536\\ \\text{MACs} \\)</span></div></li><li><strong>Peak throughput.</strong> Every MAC does 2 FLOP per cycle.<div class="math chain"><span>\\(\\displaystyle P = 65{,}536\\ \\text{MACs} \\times \\frac{2\\ \\text{FLOP}}{1\\ \\text{MAC-cycle}} \\times 940\\times 10^{6}\\ \\text{cycles/s} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{123.2}\\ \\textbf{TFLOP/s} \\)</span></div>That matches the published 123 TFLOP/s, so the peak is entirely the MXUs.</li><li><strong>Per watt.</strong> Divide the peak by the mean power.<div class="math chain"><span>\\(\\displaystyle \\frac{P}{W} = \\frac{123.2\\times 10^{12}\\ \\text{FLOP/s}}{220\\ \\text{W}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.56}\\ \\textbf{TFLOP/s per W} \\)</span></div>This is peak divided by measured power, so it is an upper bound: the achieved rate on the same work is lower.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A startup built an inference accelerator in 2017 that was tuned for convolutional networks, and by 2020 its customers wanted to run transformers. Using the five domain-specific architecture guidelines, which choices most likely made the chip fragile, and how would you hedge against the same thing in a new design?</p><p class="given">Assume the chip followed the guidelines closely for CNNs: convolution-specific dataflow, on-chip memory sized for CNN activations, INT8 only, and a compiler that understood convolution graphs.</p>`,
        a: `<p>The guidelines trade generality for efficiency, so following them closely for one model family is exactly what strands a chip when the family changes.</p><ul><li><strong>Parallelism (guideline 3):</strong> a dataflow built around sliding small filters over images reuses each weight many times. Transformer layers are plain matrix multiplies, and attention multiplies two activation matrices, with no weights at all. A convolution engine maps these poorly.</li><li><strong>Memory (guideline 1):</strong> CNNs have small weights and large activations. Transformers have large weights, and decode reads all of them for every token, so they need memory bandwidth and capacity that a CNN chip sized its SRAM and DRAM for differently. Decode also needs room for the KV cache.</li><li><strong>Data types (guideline 4):</strong> INT8 alone was fine for CNN inference, but softmax and layer normalization need wider formats, and customers who fine-tune need BF16.</li><li><strong>Software (guideline 5):</strong> a compiler that knows convolutions has no lowering for attention, rotary embeddings, or new activation functions, so they fall back to the host.</li></ul><p>Hedges for a new design:</p><ul><li>Build the matrix unit for general GEMMs rather than one layer type.</li><li>Pair it with a programmable vector unit for whatever nonlinear operations come next.</li><li>Balance compute with HBM bandwidth.</li><li>Support several formats (BF16, FP8, INT8).</li><li>Invest in a compiler that can lower new operations, with a reasonable fallback.</li></ul><p>Each hedge costs some efficiency, which is the price of surviving the next model change.</p>`
      }
    ]
  }
},
{
  id: "accel-systolic",
  region: "accel",
  title: "Systolic Arrays",
  sections: [
    { id: "why", label: "Why Not Just Many Multipliers" },
    { id: "ws", label: "How a Weight-Stationary Array Works" },
    { id: "cycles", label: "Cycle by Cycle" },
    { id: "batch", label: "Why the Array Needs a Batch" },
    { id: "size", label: "Bigger Is Not Always Better" },
    { id: "dataflow", label: "Dataflows: What Stays Put" }
  ],
  body: `
<p>The heart of most AI accelerators is a matrix unit built as a <strong>systolic array</strong>: a grid of multiply-accumulate cells that pass data to their neighbors every cycle, so each value read from memory is used many times before it leaves. H. T. Kung proposed the idea in 1982, and the first TPU revived it for neural networks.</p>
<h3 id="sec-why">Why Not Just Many Multipliers</h3>
<p>An N × N grid of multipliers does N² multiply-accumulates per cycle. Feeding each one its own operands from a register file or SRAM would mean about 2N² reads per cycle. At N = 256 that is over 130,000 reads per cycle, and as <a href="#/accel-why/energy">Where the Energy Goes</a> shows, each SRAM read costs far more energy than the multiply it feeds.</p>
<p>A systolic array feeds only its edges. Values enter at one side and move one cell per cycle, and every cell they pass uses them. So the array reads about N new values per cycle and does N² operations with them, N operations for every value read. This is the same reuse that tiling buys a GPU kernel (see <a href="#/gpu-tiling">Tiling Through Shared Memory</a>), built into the wiring instead of managed by software.</p>
<h3 id="sec-ws">How a Weight-Stationary Array Works</h3>
<p>The TPU's array is <strong>weight-stationary</strong>. To compute Y = XW, where X has one row per token and W is a weight matrix:</p>
<ol>
<li>A K × N tile of W is preloaded, one weight per cell: cell (i, j) holds W[i][j]. It stays there while many rows of X stream past.</li>
<li>Each row of X enters from the left, one element per array row: x[i] enters row i. Each row of the array starts one cycle after the row above it, so the inputs form a diagonal wavefront.</li>
<li>A partial sum flows down each column. Cell (i, j) adds x[i] × W[i][j] to the partial sum arriving from above and passes it down, while passing x[i] to the right.</li>
<li>The bottom of column j produces y[j], the sum over i of x[i] × W[i][j]: one finished element of the output row.</li>
</ol>
<div class="tbl"><svg viewBox="0 0 330 330" role="img" aria-label="A 3 by 3 weight-stationary systolic array. Each cell holds one weight, W00 through W22. Inputs x0, x1, x2 enter from the left, one per row, each row starting one cycle later than the row above. Inputs move right one cell per cycle. Partial sums move down each column, and the bottom of each column produces y0, y1, y2." style="width:100%;max-width:330px;display:block;font-family:var(--sans)">
<text x="190" y="18" text-anchor="middle" font-size="12" fill="var(--muted)">weights preloaded, then held</text>
<g stroke="var(--ink)" fill="var(--surface)" stroke-width="1.2">
<rect x="95" y="40" width="52" height="52" rx="4"/><rect x="164" y="40" width="52" height="52" rx="4"/><rect x="233" y="40" width="52" height="52" rx="4"/>
<rect x="95" y="109" width="52" height="52" rx="4"/><rect x="164" y="109" width="52" height="52" rx="4"/><rect x="233" y="109" width="52" height="52" rx="4"/>
<rect x="95" y="178" width="52" height="52" rx="4"/><rect x="164" y="178" width="52" height="52" rx="4"/><rect x="233" y="178" width="52" height="52" rx="4"/>
</g>
<g font-size="13" fill="var(--ink)" text-anchor="middle" font-family="var(--mono)">
<text x="121" y="71">W00</text><text x="190" y="71">W01</text><text x="259" y="71">W02</text>
<text x="121" y="140">W10</text><text x="190" y="140">W11</text><text x="259" y="140">W12</text>
<text x="121" y="209">W20</text><text x="190" y="209">W21</text><text x="259" y="209">W22</text>
</g>
<g stroke="var(--trace)" stroke-width="1.6" fill="none">
<path d="M58 66 H91 M86 61 L91 66 L86 71"/><path d="M147 66 H160 M155 61 L160 66 L155 71"/><path d="M216 66 H229 M224 61 L229 66 L224 71"/>
<path d="M58 135 H91 M86 130 L91 135 L86 140"/><path d="M147 135 H160 M155 130 L160 135 L155 140"/><path d="M216 135 H229 M224 130 L229 135 L224 140"/>
<path d="M58 204 H91 M86 199 L91 204 L86 209"/><path d="M147 204 H160 M155 199 L160 204 L155 209"/><path d="M216 204 H229 M224 199 L229 204 L224 209"/>
</g>
<g font-size="13" fill="var(--trace)" text-anchor="end" font-family="var(--mono)">
<text x="54" y="70">x0</text><text x="54" y="139">x1</text><text x="54" y="208">x2</text>
</g>
<g font-size="10" fill="var(--muted)" text-anchor="start">
<text x="4" y="84">cycle 0</text><text x="4" y="153">cycle 1</text><text x="4" y="222">cycle 2</text>
</g>
<g stroke="var(--accent-green)" stroke-width="1.6" fill="none">
<path d="M121 92 V105 M116 100 L121 105 L126 100"/><path d="M190 92 V105 M185 100 L190 105 L195 100"/><path d="M259 92 V105 M254 100 L259 105 L264 100"/>
<path d="M121 161 V174 M116 169 L121 174 L126 169"/><path d="M190 161 V174 M185 169 L190 174 L195 169"/><path d="M259 161 V174 M254 169 L259 174 L264 169"/>
<path d="M121 230 V252 M116 247 L121 252 L126 247"/><path d="M190 230 V252 M185 247 L190 252 L195 247"/><path d="M259 230 V252 M254 247 L259 252 L264 247"/>
</g>
<g font-size="13" fill="var(--accent-green)" text-anchor="middle" font-family="var(--mono)">
<text x="121" y="270">y0</text><text x="190" y="270">y1</text><text x="259" y="270">y2</text>
</g>
<g font-size="11" fill="var(--muted)">
<text x="4" y="298"><tspan fill="var(--trace)">→</tspan> inputs move right, one cell per cycle</text>
<text x="4" y="316"><tspan fill="var(--accent-green)">↓</tspan> partial sums move down, one cell per cycle</text>
</g>
</svg></div>
<p>No cell ever reads memory. Each input is read once at the left edge and used by all N cells in its row. Each weight is read once when the tile loads and used for every row of X that passes through.</p>
<h3 id="sec-cycles">Cycle by Cycle</h3>
<p>Number the cycles from 0 and the input rows b = 0, 1, 2, .... Input row b reaches cell (i, j) at cycle b + i + j: it enters row i at cycle b + i and takes j more cycles to move right. Its partial sum for column j then reaches cell (i + 1, j) at cycle b + i + 1 + j, exactly when x[i + 1] of the same row b gets there, which is why the inputs are skewed. Here is a 2 × 2 array processing B = 2 input rows:</p>
<div class="tbl"><table>
<tr><th>Cycle</th><th>Cell (0, 0)</th><th>Cell (0, 1)</th><th>Cell (1, 0)</th><th>Cell (1, 1)</th></tr>
<tr><td>0</td><td>row 0</td><td>idle</td><td>idle</td><td>idle</td></tr>
<tr><td>1</td><td>row 1</td><td>row 0</td><td>row 0, y[0] of row 0 out</td><td>idle</td></tr>
<tr><td>2</td><td>idle</td><td>row 1</td><td>row 1, y[0] of row 1 out</td><td>row 0, y[1] of row 0 out</td></tr>
<tr><td>3</td><td>idle</td><td>idle</td><td>idle</td><td>row 1, y[1] of row 1 out</td></tr>
</table></div>
<p>The last input row reaches the bottom-right cell at cycle (B − 1) + (N − 1) + (N − 1), so a pass through a fresh array takes B + 2N − 2 cycles. Of the N² × (B + 2N − 2) cell-cycles, only B × N² do work:</p>
<p class="eq">Utilization of one isolated pass = B / (B + 2N − 2)</p>
<p>For the 2 × 2 example that is 2 / 4 = 50%. The idle cells in the corners are the cost of filling and draining the wavefront. In practice, back-to-back passes overlap, so the next pass fills the array while the last one drains, and that overhead is paid only when a dependency forces the array to wait, such as one layer finishing before the next can start.</p>
<h3 id="sec-batch">Why the Array Needs a Batch</h3>
<p>Weights have to be shifted into the array before a tile can be used. In the first TPU, loading a 256 × 256 tile took 256 cycles, and the array held two tiles so the next one could load while the current one computed (double buffering). That hides the load only if the current tile stays busy at least as long as the load takes, which means at least N rows of X per weight tile. With B rows per tile:</p>
<p class="eq">Steady-state utilization ≈ B / max(B, N)</p>
<p>This is the hardware reason the first TPU ran at batch 200 rather than 16: with a 256-row array, small batches leave the multipliers waiting for weights. It is the same story as <a href="#/llm-phases/decode">decode</a> being memory-bound on a GPU, seen from inside the matrix unit.</p>
<h3 id="sec-size">Bigger Is Not Always Better</h3>
<p>A larger array reuses each input across more cells, so it needs fewer SRAM reads per operation. But matrices are cut into tiles the size of the array, and a dimension that isn't a multiple of N is padded. A 320 × 320 weight matrix shows the effect:</p>
<ul>
<li><strong>On a 256 × 256 array:</strong> it needs 2 × 2 = 4 tiles holding 4 × 65,536 = 262,144 cells, of which 320 × 320 = 102,400 do work, a 39% utilization.</li>
<li><strong>On a 128 × 128 array:</strong> it needs 3 × 3 = 9 tiles holding 9 × 16,384 = 147,456 cells, a 69% utilization.</li>
</ul>
<p>Google weighed exactly this trade. TPU v2 through v5 used several 128 × 128 MXUs per core, because many small arrays waste less on odd shapes and small batches. Trillium (v6e) and Ironwood moved to 256 × 256 MXUs once models had grown large enough to fill them.</p>
<h3 id="sec-dataflow">Dataflows: What Stays Put</h3>
<p>Weight-stationary is one choice of which operand stays in each cell. Chen, Emer, and Sze's Eyeriss work (ISCA 2016) classified the alternatives by what they keep still to save data movement:</p>
<div class="tbl"><table>
<tr><th>Dataflow</th><th>What stays in each cell</th><th>What it saves</th><th>Where it's used</th></tr>
<tr><td>Weight-stationary</td><td>One weight</td><td>Weight reads, so it suits many inputs per weight (large batches)</td><td>TPU MXUs</td></tr>
<tr><td>Output-stationary</td><td>One output's running sum</td><td>Partial-sum reads and writes, since each sum is finished in place</td><td>Many mobile NPUs, GPU Tensor Core accumulators</td></tr>
<tr><td>Input-stationary</td><td>One input activation</td><td>Activation reads, so it suits large activations with few weights</td><td>Some convolution engines</td></tr>
<tr><td>Row-stationary</td><td>A row of a filter and a row of inputs</td><td>Balances all three for convolutions</td><td>Eyeriss</td></tr>
</table></div>
<p>The best dataflow depends on which operand is reused most in the target workload, which is a question the <a href="#/r/gperf">performance modeling</a> mindset answers directly: count the reads each choice removes.</p>
<p class="refs">Further reading:</p><ul class="refs"><li>Kung, “Why Systolic Architectures?” (IEEE Computer, 1982)</li><li>Jouppi et al., “In-Datacenter Performance Analysis of a Tensor Processing Unit” (ISCA 2017), Sections 2 and 3</li><li>Chen, Emer, and Sze, “Eyeriss: A Spatial Architecture for Energy-Efficient Dataflow for Convolutional Neural Networks” (ISCA 2016)</li><li>Google Cloud, “TPU System Architecture” documentation (MXU sizes by generation)</li></ul>`,
  practice: {
    guided: [
      {
        q: `<p>A server decodes 48 sequences at once on a Trillium (TPU v6e) chip, so each weight tile sees 48 rows of activations per step. How busy are the matrix units, how many rows would keep them full, and how would a 128 × 128 array do at the same batch?</p><p>Given:</p><ul><li>Trillium MXU: 256 × 256, weight-stationary</li><li>Older-generation MXU for comparison: 128 × 128</li><li>Rows of activations per weight tile: 48</li><li>Loading a weight tile into an N × N array takes N cycles</li><li>Each array holds two tiles, so the next tile loads while the current one computes</li><li>Computing takes one cycle per input row, and back-to-back tiles overlap their fill and drain</li></ul>`,
        a: `<ol class="steps"><li><strong>Time per tile.</strong> With double buffering, a tile is done when both its compute and the next tile's load are done, so each tile takes the longer of the two: max(48 cycles, 256 cycles).<div class="math chain"><span>\\(\\displaystyle U_{256} = \\frac{48\\ \\text{busy cycles}}{\\max(48, 256)\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\frac{48}{256} \\)</span><span>\\(\\displaystyle = \\mathbf{18.75\\%} \\)</span></div></li><li><strong>Rows needed to stay full.</strong> The load is hidden once compute takes at least as long as the load, so the batch must reach the array size: <strong>256 rows</strong> per weight tile.</li><li><strong>The 128 × 128 array.</strong> The load now takes only 128 cycles.<div class="math chain"><span>\\(\\displaystyle U_{128} = \\frac{48\\ \\text{busy cycles}}{\\max(48, 128)\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\frac{48}{128} \\)</span><span>\\(\\displaystyle = \\mathbf{37.5\\%} \\)</span></div>The smaller array is twice as busy at this batch. The larger one does 4 times the work per tile when it's full, but small-batch decode can't fill it. In practice decode is usually limited by HBM bandwidth before this, so both numbers are upper bounds.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Google kept 128 × 128 MXUs through TPU v5p and moved to 256 × 256 in Trillium. For Llama 3.1 8B, how well does each size fit the FFN projection and the attention-score product, and what does the larger array buy in return?</p><p>Given:</p><ul><li>Llama 3.1 8B: hidden size 4,096, FFN intermediate size 14,336, attention head dimension 128</li><li>The FFN up-projection multiplies activations (width 4,096) by a 4,096 × 14,336 weight matrix</li><li>The attention-score product for one head multiplies queries by keys, summing over the head dimension of 128, with the number of keys (the context length) as the output dimension</li><li>The summed (contraction) dimension maps to the array's rows and the output dimension to its columns, and each dimension is padded up to a multiple of the array size</li><li>Assume the context is long enough that the key count fills the columns</li><li>Weight tiles are double-buffered, and loading an N × N tile takes N cycles</li></ul>`,
        a: `<ol class="steps"><li><strong>FFN projection.</strong> Both dimensions divide evenly by both array sizes (4,096 / 256 = 16 and 14,336 / 256 = 56, and twice those counts for 128), so no row or column is padded. Row and column utilization is <strong>100%</strong> on both sizes.</li><li><strong>Attention scores.</strong> Only 128 rows of the array have data, because the contraction is over the 128-wide head.<div class="math chain"><span>\\(\\displaystyle U_{256} = \\frac{128\\ \\text{rows used}}{256\\ \\text{rows}} \\)</span><span>\\(\\displaystyle = \\mathbf{50\\%} \\)</span></div><div class="math chain"><span>\\(\\displaystyle U_{128} = \\frac{128\\ \\text{rows used}}{128\\ \\text{rows}} \\)</span><span>\\(\\displaystyle = \\mathbf{100\\%} \\)</span></div>How much the 50% matters depends on the share of attention in the step, which grows with context length.</li><li><strong>What 256 × 256 buys.</strong> Each activation entering a row is used by 256 cells instead of 128, so the array reads half as many operands from SRAM per multiply-accumulate, which saves energy and SRAM bandwidth. One large array also needs less control and wiring per MAC than four small ones.</li><li><strong>What it costs.</strong> Besides padding on narrow shapes like the head dimension, the batch needed to hide weight loads doubles, from 128 to 256 rows per tile. So the switch made sense once large models and large serving batches made the big GEMMs dominant.</li></ol>`
      }
    ]
  }
},
{
  id: "accel-memory",
  region: "accel",
  title: "Scratchpads, HBM, and the Compiler",
  sections: [
    { id: "why", label: "Why No Caches" },
    { id: "tpu1-mem", label: "The First TPU's Memory System" },
    { id: "hbm", label: "HBM and the Ridge Point" },
    { id: "sram", label: "How Much SRAM, and Where" },
    { id: "double", label: "Double Buffering" },
    { id: "compiler", label: "The Compiler Does the Scheduling" }
  ],
  body: `
<p>A matrix unit can only go as fast as memory feeds it. Accelerators feed theirs differently from CPUs and GPUs: on-chip memory is a software-managed scratchpad, and a compiler decides ahead of time what moves where and when.</p>
<h3 id="sec-why">Why No Caches</h3>
<p>A cache guesses what the program will need from what it has used. It pays for the guess with tag arrays, comparators, miss handling, and coherence, and it sometimes guesses wrong, which makes latency unpredictable (see <a href="#/r/mem">Memory Hierarchy</a>). A neural network doesn't need guessing: the shape and order of every tensor access is known when the program is compiled. So accelerators use <strong>scratchpads</strong>, plain SRAM addressed directly by software:</p>
<ul>
<li>No tags or miss logic, so more of the area and energy goes to capacity.</li>
<li>Latency is fixed, so the compiler can schedule every transfer to arrive just in time, and tail latency is predictable.</li>
<li>Nothing is evicted by surprise. The cost is that if the compiler gets the schedule wrong, nothing rescues it.</li>
</ul>
<h3 id="sec-tpu1-mem">The First TPU's Memory System</h3>
<ul>
<li><strong>Unified Buffer:</strong> 24 MiB of SRAM for activations, almost a third of the die. Its size was chosen partly to match the matrix unit's pitch on the floorplan.</li>
<li><strong>Accumulators:</strong> 4 MiB of 32-bit accumulators below the matrix unit, holding 4,096 vectors of 256 sums.</li>
<li><strong>Weight FIFO:</strong> four 64 KiB weight tiles deep, filled from off-chip weight memory.</li>
<li><strong>Weight memory:</strong> 8 GiB of DDR3 at 34 GB/s.</li>
</ul>
<p>The roofline's ridge point is where compute and memory time balance. Counting multiply-accumulates, the matrix unit does 65,536 MACs × 700 MHz ≈ 45.9 trillion MACs/s, so:</p>
<p class="eq">Ridge = 45.9 × 10<sup>12</sup> MACs/s / 34 × 10<sup>9</sup> bytes/s ≈ 1,350 MACs per weight byte</p>
<p>A layer below that is memory-bound. The 4,096 accumulators came from this number: Google rounded about 1,350 up to 2,048 and doubled it so the compiler could double-buffer. Most production MLPs and LSTMs sat far to the left of the ridge, which is why weight bandwidth, not the matrix unit, limited the first TPU.</p>
<h3 id="sec-hbm">HBM and the Ridge Point</h3>
<p>Every TPU since v2 uses HBM, as do Trainium, Gaudi, and data-center GPUs. HBM moved the ridge point left by an order of magnitude:</p>
<div class="tbl"><table>
<tr><th>Chip</th><th>Peak dense (TFLOP/s)</th><th>HBM bandwidth</th><th>Ridge point</th></tr>
<tr><td>TPU v4</td><td>275 (BF16)</td><td>1,200 GB/s</td><td>229 FLOP/byte</td></tr>
<tr><td>NVIDIA H100 SXM</td><td>989 (BF16)</td><td>3,350 GB/s</td><td>295 FLOP/byte</td></tr>
<tr><td>TPU Ironwood</td><td>4,614 (FP8)</td><td>7,380 GB/s</td><td>625 FLOP/byte</td></tr>
</table></div>
<p>Even so, LLM decode at small batch does about 2 FLOP per 2-byte weight, or about 1 FLOP/byte per sequence in the batch, far below any of these ridges. Compute keeps growing faster than bandwidth, so the ridge keeps moving right and decode stays memory-bound on every chip (see <a href="#/gen-gpus/roofline">Where AI Kernels Sit on the Roofline</a>).</p>
<h3 id="sec-sram">How Much SRAM, and Where</h3>
<p>Designs differ most in how much SRAM they carry and how close it sits to the compute:</p>
<div class="tbl"><table>
<tr><th>Chip</th><th>On-chip SRAM</th><th>Organization</th></tr>
<tr><td>TPU v4</td><td>128 MiB CMEM + 16 MiB VMEM per core</td><td>A shared common memory plus a vector memory next to each TensorCore</td></tr>
<tr><td>Intel Gaudi 3</td><td>96 MB</td><td>Shared by the matrix engines and the programmable cores</td></tr>
<tr><td>Cerebras WSE-3</td><td>44 GB</td><td>Spread across 900,000 cores on a whole wafer, with no HBM at all</td></tr>
</table></div>
<p>At one extreme, a few hundred megabytes of SRAM act as a staging buffer for HBM. At the other, Cerebras and Groq keep the whole model in SRAM across one wafer or many chips. That gives enormous bandwidth, since every byte is on chip, at the cost of needing a lot of silicon per model. TPU v4's paper reports that its 128 MiB CMEM alone gave a 1.2× average speedup and 2× on one RNN.</p>
<h3 id="sec-double">Double Buffering</h3>
<p>Software-managed memory makes overlap explicit. The compiler splits each tensor into tiles and keeps two buffers per operand: while the matrix unit computes on tile k in buffer A, a DMA engine loads tile k + 1 into buffer B. Then they swap. The transfer is hidden when:</p>
<p class="eq">Compute time per tile ≥ transfer time per tile</p>
<p>which is the roofline condition again, applied tile by tile: the tile must do enough operations per byte loaded. The first TPU's Read_Weights instruction worked this way. It completed as soon as it had issued its address, in the decoupled access/execute style, so the weight fetch overlapped the next matrix multiply.</p>
<h3 id="sec-compiler">The Compiler Does the Scheduling</h3>
<p>Since the hardware doesn't discover parallelism or manage memory, the compiler has to. XLA (for TPUs), the Neuron compiler (for Trainium), and similar tools take a whole model graph and decide:</p>
<ul>
<li>How to tile each matrix multiply to fit the scratchpads and the array size.</li>
<li>Which operations to fuse, so intermediate results never leave the chip.</li>
<li>When each DMA starts, so data arrives just before it's needed.</li>
<li>How to split the model across chips, and where the communication goes.</li>
</ul>
<p>Groq takes this furthest: its chip has no caches and no hardware arbitration, and the compiler schedules every operation and data movement to the cycle, so execution is fully deterministic. The cost of static scheduling is flexibility. Shapes that change at run time (variable sequence lengths, dynamic batching, mixture-of-experts routing) have to be padded to fixed sizes or compiled in several versions, and a new operation needs compiler work before it runs fast. A GPU handles the same irregularity in hardware with thousands of threads and caches.</p>
<p class="refs">Further reading:</p><ul class="refs"><li>Jouppi et al., “In-Datacenter Performance Analysis of a Tensor Processing Unit” (ISCA 2017)</li><li>Jouppi et al., “TPU v4: An Optically Reconfigurable Supercomputer for Machine Learning with Hardware Support for Embeddings” (ISCA 2023)</li><li>Intel Gaudi 3 AI Accelerator white paper</li><li>Cerebras, WSE-3 announcement (2024)</li><li>Abts et al., “Think Fast: A Tensor Streaming Processor (TSP) for Accelerating Deep Learning Workloads” (ISCA 2020), on Groq's statically scheduled design</li></ul>`,
  practice: {
    guided: [
      {
        q: `<p>One AWS Trainium2 chip serves Llama 3.1 8B at batch 1. What bounds the time per token, and at what batch size would the chip become compute-bound?</p><p>Given:</p><ul><li>Llama 3.1 8B: 8.03 billion parameters, stored in BF16 (2 bytes/parameter)</li><li>Trainium2 peak dense BF16: 667 TFLOP/s</li><li>Trainium2 HBM bandwidth: 2.9 TB/s</li><li>Each decode step reads every weight once and does 2 FLOP per parameter per sequence in the batch</li><li>Ignore the KV cache, activations, and any overlap inefficiency</li></ul>`,
        a: `<ol class="steps"><li><strong>Time to read the weights.</strong> Every step streams all the weights from HBM once.<div class="math chain"><span>\\(\\displaystyle t_{\\text{mem}} = \\frac{8.03\\times 10^{9}\\ \\text{params} \\times 2\\ \\text{bytes/param}}{2.9\\times 10^{12}\\ \\text{bytes/s}} \\)</span><span>\\(\\displaystyle \\approx 5.54\\ \\text{ms} \\)</span></div></li><li><strong>Time to compute one token.</strong> At batch 1, the step does 2 FLOP per parameter.<div class="math chain"><span>\\(\\displaystyle t_{\\text{comp}} = \\frac{2\\ \\text{FLOP/param} \\times 8.03\\times 10^{9}\\ \\text{params}}{667\\times 10^{12}\\ \\text{FLOP/s}} \\)</span><span>\\(\\displaystyle \\approx 24.1\\ \\mu\\text{s} \\)</span></div>Memory takes about 230 times longer, so the token time is about <strong>5.54 ms</strong>, set by HBM bandwidth.</li><li><strong>Batch where compute catches up.</strong> Compute grows with batch size B while the weight reads stay the same, so set B × t<sub>comp</sub> equal to t<sub>mem</sub>.<div class="math chain"><span>\\(\\displaystyle B = \\frac{8.03\\times 10^{9}\\ \\text{params} \\times 2\\ \\text{bytes/param} / (2.9\\times 10^{12}\\ \\text{bytes/s})}{2\\ \\text{FLOP/param} \\times 8.03\\times 10^{9}\\ \\text{params} / (667\\times 10^{12}\\ \\text{FLOP/s})} \\)</span><span>\\(\\displaystyle = \\frac{667\\times 10^{12}\\ \\text{FLOP/s}}{2.9\\times 10^{12}\\ \\text{bytes/s}} \\times \\frac{2\\ \\text{bytes}}{2\\ \\text{FLOP}} \\)</span><span>\\(\\displaystyle = \\mathbf{230}\\ \\textbf{sequences} \\)</span></div>Because one parameter is both 2 bytes and 2 FLOP per sequence, the batch equals the chip's ridge point in FLOP/byte. In practice the KV cache grows with batch and adds its own reads, so the real crossover is higher.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Meta's second-generation MTIA pairs a large on-chip SRAM with slow LPDDR5 instead of HBM. For a ranking model, how long does one batch take with the dense weights held in SRAM versus read from LPDDR5 every batch, and why does the design make sense?</p><p>Given:</p><ul><li>MTIA peak dense FP16: 177 TFLOP/s</li><li>On-chip SRAM: 256 MB at 2.7 TB/s</li><li>LPDDR5: 128 GB at 204.8 GB/s</li><li>Dense part of the model: 75 million parameters in FP16 (2 bytes/parameter), 2 FLOP per parameter per sample</li><li>Batch: 512 samples</li><li>Embedding lookups: 800 rows of 128 bytes per sample, always read from LPDDR5</li><li>Compute, SRAM traffic, and LPDDR5 traffic overlap perfectly, so a batch takes as long as the slowest of the three</li><li>Weights are read once per batch, and the compute units run at peak</li></ul>`,
        a: `<ol class="steps"><li><strong>Compute time.</strong> Every sample does 2 FLOP per dense parameter.<div class="math chain"><span>\\(\\displaystyle t_{\\text{comp}} = \\frac{512\\ \\text{samples} \\times 2\\ \\text{FLOP/param} \\times 75\\times 10^{6}\\ \\text{params}}{177\\times 10^{12}\\ \\text{FLOP/s}} \\)</span><span>\\(\\displaystyle \\approx 0.434\\ \\text{ms} \\)</span></div></li><li><strong>Embedding traffic.</strong> The lookups always come from LPDDR5.<div class="math chain"><span>\\(\\displaystyle t_{\\text{emb}} = \\frac{512\\ \\text{samples} \\times 800\\ \\text{rows/sample} \\times 128\\ \\text{bytes/row}}{204.8\\times 10^{9}\\ \\text{bytes/s}} \\)</span><span>\\(\\displaystyle = 0.256\\ \\text{ms} \\)</span></div></li><li><strong>Weights in SRAM.</strong> The 75 million × 2 bytes = 150 MB of weights fit in the 256 MB SRAM, and reading them takes very little time.<div class="math chain"><span>\\(\\displaystyle t_{\\text{SRAM}} = \\frac{75\\times 10^{6}\\ \\text{params} \\times 2\\ \\text{bytes/param}}{2.7\\times 10^{12}\\ \\text{bytes/s}} \\)</span><span>\\(\\displaystyle \\approx 0.056\\ \\text{ms} \\)</span></div>LPDDR5 carries only the embeddings, so the batch takes max(0.434 ms, 0.056 ms, 0.256 ms) ≈ <strong>0.434 ms</strong>, compute-bound.</li><li><strong>Weights in LPDDR5.</strong> Now LPDDR5 carries the weights and the embeddings.<div class="math chain"><span>\\(\\displaystyle t_{\\text{LP}} = \\frac{75\\times 10^{6}\\ \\text{params} \\times 2\\ \\text{bytes/param}}{204.8\\times 10^{9}\\ \\text{bytes/s}} + 0.256\\ \\text{ms} \\)</span><span>\\(\\displaystyle \\approx 0.732\\ \\text{ms} + 0.256\\ \\text{ms} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.988}\\ \\textbf{ms} \\)</span></div>That is about 2.3 times slower, and memory-bound.</li><li><strong>Why the design makes sense.</strong> Ranking models have small dense parts and huge embedding tables. SRAM holds the part that is reused every sample, and LPDDR5 holds the large tables cheaply. Each lookup touches only a few hundred bytes, so capacity per dollar matters more than bandwidth. HBM would cost far more per gigabyte and would mostly sit unused. The design fails if the dense model outgrows the SRAM, which is the risk Meta accepted.</li></ol>`
      }
    ]
  }
},
{
  id: "accel-chips",
  region: "accel",
  title: "Today's AI Accelerators",
  sections: [
    { id: "who", label: "Who Builds Them" },
    { id: "table", label: "Side by Side" },
    { id: "tpu", label: "Google TPUs" },
    { id: "others", label: "Trainium, Gaudi, and MTIA" },
    { id: "sram-designs", label: "Wafer-Scale and All-SRAM Designs" },
    { id: "edge", label: "NPUs at the Edge" },
    { id: "specs", label: "Reading a Spec Sheet" }
  ],
  body: `
<p>The previous pages built up the ideas. This one shows how real chips combine them, and how to compare them without being misled by the headline numbers.</p>
<h3 id="sec-who">Who Builds Them</h3>
<ul>
<li><strong>Cloud providers, for their own use:</strong> Google (TPU), Amazon (Trainium and Inferentia), Meta (MTIA), and Microsoft (Maia). They sell access through their clouds, not the chips.</li>
<li><strong>Chip vendors, for sale:</strong> Intel (Gaudi), and NVIDIA and AMD, whose data-center GPUs now spend much of their die on matrix units.</li>
<li><strong>Startups with unusual architectures:</strong> Cerebras (wafer-scale), Groq (statically scheduled, all-SRAM), and others that sell systems or cloud capacity.</li>
</ul>
<h3 id="sec-table">Side by Side</h3>
<div class="tbl"><table>
<tr><th>Chip</th><th>Matrix units</th><th>Peak dense</th><th>HBM</th><th>On-chip SRAM</th><th>Scale-up</th></tr>
<tr><td>Google TPU v4 (2020)</td><td>2 TensorCores × 4 MXUs of 128 × 128</td><td>275 TFLOP/s BF16</td><td>32 GiB, 1,200 GB/s</td><td>128 MiB CMEM + 2 × 16 MiB VMEM</td><td>4,096 chips, 3D torus</td></tr>
<tr><td>Google TPU v5p</td><td>2 TensorCores × 4 MXUs of 128 × 128</td><td>459 TFLOP/s BF16</td><td>95 GiB, 2,765 GB/s</td><td>Not published</td><td>8,960 chips, 3D torus</td></tr>
<tr><td>Google Trillium (v6e)</td><td>1 TensorCore × 2 MXUs of 256 × 256</td><td>918 TFLOP/s BF16</td><td>32 GB, 1,638 GB/s</td><td>Not published</td><td>256 chips, 2D torus</td></tr>
<tr><td>Google Ironwood (TPU7x)</td><td>2 TensorCores of 256 × 256 MXUs</td><td>2,307 TFLOP/s BF16, 4,614 FP8</td><td>192 GiB, 7,380 GB/s</td><td>Not published</td><td>9,216 chips, 3D torus</td></tr>
<tr><td>AWS Trainium2</td><td>8 NeuronCores, each with a systolic tensor engine</td><td>667 TFLOP/s BF16, 1,299 FP8</td><td>96 GiB, 2.9 TB/s</td><td>224 MiB (28 MB per core)</td><td>NeuronLink-v3, 1.28 TB/s per chip</td></tr>
<tr><td>Intel Gaudi 3</td><td>8 MMEs of 64K MACs (256 × 256) + 64 programmable cores</td><td>1,678 TFLOP/s BF16 or FP8</td><td>128 GB, 3.7 TB/s</td><td>96 MB</td><td>24 × 200 Gb Ethernet on chip</td></tr>
<tr><td>Meta MTIA (2nd gen)</td><td>8 × 8 grid of processing elements</td><td>177 TFLOP/s FP16, 354 TOPS INT8</td><td>None (128 GB LPDDR5, 204.8 GB/s)</td><td>256 MB + 384 KB per PE</td><td>PCIe host attach</td></tr>
<tr><td>NVIDIA H100 SXM (for reference)</td><td>528 Tensor Cores</td><td>989 TFLOP/s BF16, 1,979 FP8</td><td>80 GB, 3,350 GB/s</td><td>50 MB L2 + 256 KB per SM</td><td>NVLink, 900 GB/s</td></tr>
</table></div>
<p>Sources are the vendors' own documents: Google Cloud TPU documentation and the TPU v4 paper, AWS Neuron documentation, Intel's Gaudi 3 white paper, and Meta's MTIA announcement. TPU HBM is listed in GiB or GB as Google gives it.</p>
<h3 id="sec-tpu">Google TPUs</h3>
<p>The TPU line shows the field's history in one family:</p>
<ul>
<li><strong>v1 (2015):</strong> inference only, INT8, DDR3, PCIe card (see <a href="#/accel-why/tpu1">The First TPU</a>).</li>
<li><strong>v2 and v3 (2017, 2018):</strong> training, which needed floating point. Google invented <a href="#/fp-ml-formats/bf16">BF16</a> for them, added HBM and chip-to-chip links, and built pods.</li>
<li><strong>v4 (2020):</strong> 4,096-chip pods joined by optical switches (see <a href="#/accel-scale">Scaling Out</a>), and SparseCores for embeddings, which speed embedding-heavy models 5 to 7 times using 5% of the die.</li>
<li><strong>v5e and v5p (2023):</strong> one chip tuned for cost (v5e) and one for scale (v5p).</li>
<li><strong>Trillium (v6e, 2024) and Ironwood (2025):</strong> 256 × 256 MXUs. Google bills Ironwood as its first TPU designed mainly for inference, with 192 GiB of HBM per chip to hold large models and their KV caches.</li>
</ul>
<h3 id="sec-others">Trainium, Gaudi, and MTIA</h3>
<ul>
<li><strong>AWS Trainium2:</strong> each NeuronCore pairs a systolic tensor engine with vector, scalar, and general-purpose SIMD engines, all sharing a software-managed buffer. Anthropic and others train on large Trainium2 clusters.</li>
<li><strong>Intel Gaudi 3:</strong> two dies with 8 matrix engines and 64 programmable tensor processor cores (TPCs) for everything else. Its distinguishing choice is networking: 24 × 200 Gb Ethernet ports with RDMA are on the chip, so scale-out uses standard Ethernet switches instead of a proprietary fabric.</li>
<li><strong>Meta MTIA:</strong> built for Meta's own ranking and recommendation models at 90 W. It trades HBM for a large SRAM and cheap LPDDR5, because those models are dominated by huge embedding tables (see <a href="#/accel-memory/sram">How Much SRAM, and Where</a>).</li>
</ul>
<h3 id="sec-sram-designs">Wafer-Scale and All-SRAM Designs</h3>
<ul>
<li><strong>Cerebras WSE-3:</strong> one chip cut from a whole 300 mm wafer, about 46,000 mm², with 4 trillion transistors, 900,000 cores, and 44 GB of SRAM, on TSMC 5 nm, rated at 125 PFLOP/s of peak AI compute. Keeping everything on one wafer removes chip-to-chip links for anything that fits. Defects are handled with spare cores and routing around bad ones.</li>
<li><strong>Groq LPU:</strong> a statically scheduled chip with no HBM. Each chip has a few hundred megabytes of SRAM, so a large model is spread across many chips, and the compiler schedules every transfer between them. The payoff is very high tokens per second per user at batch 1, which is where HBM-based chips are most memory-bound.</li>
</ul>
<p>Both approaches buy bandwidth with silicon: SRAM is far faster than HBM but holds far less per square millimeter, so a 70-billion-parameter model needs a lot of chips or a whole wafer.</p>
<h3 id="sec-edge">NPUs at the Edge</h3>
<p>Phones, laptops, and cars carry their own neural processing units (NPUs) inside the main SoC, such as Apple's Neural Engine and Qualcomm's Hexagon NPU. Their constraints are different:</p>
<ul>
<li>A power budget of a few watts, so INT8 and INT4 dominate.</li>
<li>Shared LPDDR memory with the CPU and GPU, so bandwidth is scarce and models are small or heavily quantized (see <a href="#/fixed-point/quant">Integer Quantization for ML</a>).</li>
<li>Latency for one user (camera effects, speech, on-device assistants) rather than throughput for many.</li>
</ul>
<h3 id="sec-specs">Reading a Spec Sheet</h3>
<p>Headline numbers are rarely comparable as printed:</p>
<ul>
<li><strong>Dense or sparse:</strong> many sheets quote 2:4 structured sparsity, which doubles the number. Trainium2's 2,563 TFLOP/s sparse figure is about 2 times its 1,299 dense FP8. Use dense unless the model really is pruned that way.</li>
<li><strong>Which format:</strong> FP8 peaks are usually twice BF16. Compare like with like (see <a href="#/fp-ml-formats/fp8">FP8, FP6, FP4 and Block Scaling</a>).</li>
<li><strong>Chip, package, or system:</strong> Ironwood's 42.5 exaflops is for a 9,216-chip pod, and Cerebras's numbers are for a wafer.</li>
<li><strong>Peak or achieved:</strong> large training runs typically reach 35% to 55% of peak (see <a href="#/accel-vs-gpu/util">Peak Isn't Delivered</a>).</li>
<li><strong>GB or GiB:</strong> 192 GiB is about 206 GB, a 7% difference.</li>
<li><strong>Bandwidth direction:</strong> link bandwidth is often quoted bidirectional, twice the rate in each direction.</li>
</ul>
<p class="refs">Further reading:</p><ul class="refs"><li>Google Cloud TPU documentation (v5p, v6e, TPU7x, and system architecture pages)</li><li>Google, “Ironwood: The first Google TPU for the age of inference” (2025)</li><li>AWS Neuron documentation, Trainium2 and NeuronCore-v3 architecture pages</li><li>Intel Gaudi 3 AI Accelerator white paper</li><li>Meta, “Our next generation Meta Training and Inference Accelerator” (2024)</li><li>Cerebras, WSE-3 announcement (2024)</li></ul>`,
  practice: {
    guided: [
      {
        q: `<p>You need to serve Llama 3.1 70B in BF16 at batch 1. Compare a slice of Google TPU v5e chips with a single AMD MI300X: how many v5e chips do the weights need, and which option gives the shorter time per token?</p><p>Given:</p><ul><li>Llama 3.1 70B: 70.6 billion parameters, BF16 (2 bytes/parameter)</li><li>TPU v5e: 16 GiB of HBM (16 × 2<sup>30</sup> bytes) at 819 GB/s per chip</li><li>v5e slices come in 1, 4, 8, 16, 32, and more chips (powers of two)</li><li>AMD MI300X: 192 GB of HBM at 5.3 TB/s</li><li>The weights are split evenly across chips, and every chip reads its share once per token in parallel</li><li>Ignore the KV cache, activations, and the time spent on communication between chips</li></ul>`,
        a: `<ol class="steps"><li><strong>Weight size.</strong><div class="math chain"><span>\\(\\displaystyle S = 70.6\\times 10^{9}\\ \\text{params} \\times 2\\ \\text{bytes/param} \\)</span><span>\\(\\displaystyle = 141.2\\times 10^{9}\\ \\text{bytes} \\)</span></div>That fits in one MI300X (192 GB).</li><li><strong>v5e chips needed.</strong> Divide by one chip's capacity and round up.<div class="math chain"><span>\\(\\displaystyle n = \\frac{141.2\\times 10^{9}\\ \\text{bytes}}{16 \\times 2^{30}\\ \\text{bytes/chip}} \\)</span><span>\\(\\displaystyle \\approx 8.22\\ \\text{chips} \\)</span></div>At least 9 chips, and since slices come in powers of two, the smallest usable slice is <strong>16 chips</strong>.</li><li><strong>Time per token on 16 v5e chips.</strong> Each chip reads one sixteenth of the weights at the same time.<div class="math chain"><span>\\(\\displaystyle t_{\\text{v5e}} = \\frac{141.2\\times 10^{9}\\ \\text{bytes} / 16\\ \\text{chips}}{819\\times 10^{9}\\ \\text{bytes/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{10.8}\\ \\textbf{ms} \\)</span></div></li><li><strong>Time per token on one MI300X.</strong><div class="math chain"><span>\\(\\displaystyle t_{\\text{MI300X}} = \\frac{141.2\\times 10^{9}\\ \\text{bytes}}{5.3\\times 10^{12}\\ \\text{bytes/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{26.6}\\ \\textbf{ms} \\)</span></div></li><li><strong>Why the small chips win here.</strong> Sixteen v5e chips together have 16 × 819 GB/s = 13,104 GB/s of HBM bandwidth, about 2.5 times one MI300X. At batch 1, decode is bound by bandwidth, so aggregate bandwidth decides. The comparison ignores the per-layer communication between the 16 chips, which matters most at batch 1, and cost: 16 chips against 1.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>NVIDIA's GPUs lead the market in performance and software, yet Google, Amazon, Meta, and Microsoft all design their own AI accelerators. Give three reasons it can make sense for them, and three risks they take on.</p><p class="given">Assume each company uses most of its chips for its own models and cloud customers, not for sale.</p>`,
        a: `<p><strong>Reasons:</strong></p><ul><li><strong>Cost at scale:</strong> buying GPUs pays NVIDIA's margins. A company running hundreds of thousands of chips can amortize a design team and still pay much less per chip, and it tunes the chip for performance per dollar and per watt, not for peak benchmarks.</li><li><strong>Fit to its own workload:</strong> it knows its models, so it can size memory, interconnect, and number formats for them. Examples are Google's SparseCores for embeddings, MTIA's SRAM-plus-LPDDR design for ranking, and Ironwood's large HBM for serving.</li><li><strong>Supply and control:</strong> its own design avoids GPU allocation limits and lets it co-design the chip with its data centers (power, cooling, network) and its compiler.</li></ul><p><strong>Risks:</strong></p><ul><li><strong>Software:</strong> every new model, operation, and framework version needs compiler and kernel support, and external customers expect CUDA-level tooling. This is usually the largest ongoing cost.</li><li><strong>Model drift:</strong> a chip designed 3 years before deployment may target the wrong workload when it ships (see <a href="#/accel-why/costs">What You Give Up</a>).</li><li><strong>Falling behind:</strong> NVIDIA ships a new generation every year or two. A custom chip that is only slightly better when designed can be worse when it arrives, leaving a stranded investment.</li></ul>`
      }
    ]
  }
},
{
  id: "accel-scale",
  region: "accel",
  title: "Scaling Out: Pods and Interconnects",
  sections: [
    { id: "why", label: "Why One Chip Is Not Enough" },
    { id: "torus", label: "Direct Torus Networks" },
    { id: "ocs", label: "Optical Circuit Switches" },
    { id: "others", label: "Other Approaches" },
    { id: "allreduce", label: "What an All-Reduce Costs" }
  ],
  body: `
<p>Frontier models are trained on thousands of chips at once, and large ones are served on dozens. The network between the chips is as much a part of the accelerator's design as the matrix unit.</p>
<h3 id="sec-why">Why One Chip Is Not Enough</h3>
<ul>
<li><strong>Capacity:</strong> a 400-billion-parameter model needs about 800 GB just for BF16 weights, and training adds gradients and optimizer state several times that size.</li>
<li><strong>Time:</strong> training a frontier model takes on the order of 10<sup>25</sup> FLOP. At a few hundred TFLOP/s achieved per chip, that is on the order of a thousand chip-years, so it has to be spread over thousands of chips to finish in months.</li>
</ul>
<p>Splitting the work brings communication. Data parallelism averages gradients across chips every step (an all-reduce). Tensor parallelism splits each layer and exchanges activations inside every layer. Pipeline parallelism passes activations between stages. Each pattern puts a different load on the network (see <a href="#/gen-gpus/scaling-past-gpu">Scaling Past One GPU</a>).</p>
<h3 id="sec-torus">Direct Torus Networks</h3>
<p>GPU clusters usually connect chips through switches. TPUs connect chips directly to each other with their own inter-chip interconnect (ICI) links, with no switch in between. TPU v4 has 6 ICI links per chip at 50 GB/s each, wired as a 3D torus: each chip links to its neighbors in x, y, and z, and each row wraps around at the ends.</p>
<p>For a torus of k × k × k chips:</p>
<ul>
<li><strong>Diameter:</strong> the farthest chip is k/2 hops away in each dimension (rounded down), so 3 × ⌊k/2⌋ hops in total.</li>
<li><strong>Bisection:</strong> cutting the machine in half across one dimension cuts 2 links in each of the k × k rings, so 2k² links. The factor of 2 comes from the wraparound.</li>
<li><strong>Cost:</strong> no switches, and links scale linearly with chips.</li>
</ul>
<p>A torus suits the neighbor-to-neighbor traffic of all-reduces and pipelines. It is weaker for all-to-all traffic, such as mixture-of-experts routing or embedding lookups, which crosses the bisection.</p>
<h3 id="sec-ocs">Optical Circuit Switches</h3>
<p>TPU v4 builds its 4,096-chip machine from 64 blocks of 4 × 4 × 4 = 64 chips. Inside a block, which fits in one rack, the links are electrical. The links leaving each block's 6 faces (16 per face, 96 per block) go through 48 optical circuit switches (OCSes), each with 136 ports. An OCS uses tiny mirrors to connect a fiber on one port to a fiber on another. It doesn't read packets, it just sets up a light path.</p>
<p>Google reports the OCSes cost under 5% of the system and draw under 3% of its power, and they buy a lot:</p>
<ul>
<li><strong>Availability:</strong> a job can be assembled from any healthy blocks, so a failed block doesn't take out a whole contiguous region of the machine.</li>
<li><strong>Scheduling:</strong> slices of 64, 128, 256 chips or more are built from blocks anywhere in the building.</li>
<li><strong>Topology per job:</strong> the switches can wire a slice as a regular or a twisted torus, or change its shape to fit the job's parallelism. Google reports a 2.3× speedup on one LLM training job from changing the slice shape and its partitioning together.</li>
</ul>
<p>The trade: reconfiguring a circuit switch is slow, so the topology is fixed for the life of a job, and chips forward traffic for one another across multiple hops. Ironwood keeps the same structure at larger scale, with 4 × 4 × 4 cubes joined by optical switches into a 9,216-chip pod.</p>
<h3 id="sec-others">Other Approaches</h3>
<div class="tbl"><table>
<tr><th>System</th><th>Scale-up network</th><th>Scale-out network</th></tr>
<tr><td>Google TPU</td><td>ICI links in a torus, joined by optical switches</td><td>Data-center network between pods</td></tr>
<tr><td>AWS Trainium2</td><td>NeuronLink-v3, 1.28 TB/s per chip, chips wired directly within a server and between servers</td><td>Elastic Fabric Adapter (AWS's RDMA network)</td></tr>
<tr><td>Intel Gaudi 3</td><td>21 of its 24 × 200 Gb Ethernet ports connect the 8 chips in a server all-to-all, 3 to each of the other 7</td><td>The other 3 ports per chip go to standard Ethernet switches</td></tr>
<tr><td>NVIDIA GPUs</td><td>NVLink through NVLink switches (up to 72 GPUs in one NVLink domain on GB200 NVL72)</td><td>InfiniBand or Ethernet</td></tr>
</table></div>
<p>The common pattern is a small, very fast domain (a server, a rack, or a torus cube) inside a larger, slower network, with the model's parallelism mapped to match: tensor parallelism inside the fast domain, data and pipeline parallelism across the slow one.</p>
<h3 id="sec-allreduce">What an All-Reduce Costs</h3>
<p>The standard ring all-reduce passes chunks around a ring of p chips in two phases (reduce-scatter, then all-gather). Each chip sends and receives 2(p − 1)/p times the data size S, so with link bandwidth b in each direction:</p>
<p class="eq">t ≈ 2 × (p − 1) / p × S / b</p>
<p>The time barely depends on p once p is large, which is why rings scale. On a torus, the all-reduce runs as rings along each dimension in turn, and bidirectional rings use both directions of every link to halve the time. What it can't avoid is S / b: the gradient size divided by link bandwidth, which is why link bandwidth per chip keeps growing with each generation.</p>
<p class="refs">Further reading:</p><ul class="refs"><li>Jouppi et al., “TPU v4: An Optically Reconfigurable Supercomputer for Machine Learning with Hardware Support for Embeddings” (ISCA 2023)</li><li>Google Cloud TPU documentation, TPU7x (Ironwood) and v5p pages</li><li>AWS Neuron documentation, Trainium2 architecture page</li><li>Intel Gaudi 3 AI Accelerator white paper (networking section)</li><li>Patarasuk and Yuan, “Bandwidth Optimal All-Reduce Algorithms for Clusters of Workstations” (JPDC 2009)</li></ul>`,
  practice: {
    guided: [
      {
        q: `<p>A TPU v5p job runs on a 16 × 16 × 24 torus slice. What is its diameter, how many links cross the bisection across the longest dimension, and how long does a ring all-reduce of a gradient shard take along that dimension?</p><p>Given:</p><ul><li>Slice: 16 × 16 × 24 = 6,144 chips, wired as a 3D torus with wraparound in every dimension</li><li>ICI bandwidth: 1,200 GB/s per chip, bidirectional</li><li>Assume 6 links per chip share that bandwidth evenly, and each link carries half its bandwidth in each direction</li><li>Gradient shard to all-reduce: 2.0 GB, across the 24 chips of one ring along the longest dimension</li><li>Ring all-reduce time: 2 × (p − 1) / p × S / b, for p chips, data size S, and per-direction link bandwidth b</li><li>Count each bidirectional link once when counting links across the bisection</li><li>Ignore latency per hop and any computation in the reduction</li></ul>`,
        a: `<ol class="steps"><li><strong>Diameter.</strong> With wraparound, the farthest chip in a ring of k is ⌊k/2⌋ hops away, and the dimensions add.<div class="math chain"><span>\\(\\displaystyle D = \\left\\lfloor \\frac{16}{2} \\right\\rfloor + \\left\\lfloor \\frac{16}{2} \\right\\rfloor + \\left\\lfloor \\frac{24}{2} \\right\\rfloor\\ \\text{hops} \\)</span><span>\\(\\displaystyle = \\mathbf{28}\\ \\textbf{hops} \\)</span></div></li><li><strong>Bisection links.</strong> Cutting the 24-long dimension in half cuts each ring along it twice (once in the middle, once at the wraparound), and there are 16 × 16 such rings.<div class="math chain"><span>\\(\\displaystyle L = 2\\ \\frac{\\text{links}}{\\text{ring}} \\times (16 \\times 16)\\ \\text{rings} \\)</span><span>\\(\\displaystyle = \\mathbf{512}\\ \\textbf{links} \\)</span></div></li><li><strong>Per-direction link bandwidth.</strong><div class="math chain"><span>\\(\\displaystyle b = \\frac{1200\\ \\text{GB/s}}{6\\ \\text{links}} \\times \\frac{1}{2} \\)</span><span>\\(\\displaystyle = 100\\ \\text{GB/s per link per direction} \\)</span></div></li><li><strong>All-reduce time.</strong> Apply the ring formula with p = 24.<div class="math chain"><span>\\(\\displaystyle t = 2 \\times \\frac{24 - 1}{24} \\times \\frac{2.0\\ \\text{GB}}{100\\ \\text{GB/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{38.3}\\ \\textbf{ms} \\)</span></div>A bidirectional ring sends half the data each way around, halving this to about 19.2 ms. Real all-reduces over all 6,144 chips run such rings in every dimension and overlap them with the backward pass.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Google connects TPU cubes with optical circuit switches rather than electrical packet switches. Why, and which workloads does the resulting direct torus serve poorly?</p><p class="given">Assume the comparison is against a fat-tree of electrical packet switches with the same per-chip bandwidth.</p>`,
        a: `<p><strong>Why optical circuit switches:</strong></p><ul><li><strong>Cost and power:</strong> an OCS just steers light, with no packet buffers, routing tables, or optical-electrical conversion per hop. Google reports under 5% of system cost and under 3% of power. A fat-tree with the same bisection needs several tiers of switches and many more optics.</li><li><strong>Bandwidth independence:</strong> mirrors don't care about the data rate, so the same switches carry the next generation's faster links.</li><li><strong>Availability and scheduling:</strong> jobs are assembled from any healthy cubes, and the topology can be shaped per job (regular or twisted torus, different aspect ratios).</li></ul><p><strong>What it gives up:</strong></p><ul><li>A circuit switch sets up fixed paths and takes far longer to reconfigure than a packet switch takes to route, so the topology is fixed for a job, and traffic between non-neighbors crosses many chips hop by hop.</li><li>A torus's bisection grows as the square of its side while the chip count grows as the cube, so its bisection per chip shrinks as it grows, unlike a full-bisection fat-tree.</li></ul><p><strong>Workloads it serves poorly</strong> are all-to-all patterns that cross the bisection: mixture-of-experts token routing (expert parallelism), large embedding lookups spread over many chips (which is why TPU v4 added SparseCores and why the paper stresses bisection bandwidth), and irregular traffic from many independent small jobs. All-reduces, pipelines, and tensor parallelism within a dimension, which talk mostly to neighbors, fit it well.</p>`
      }
    ]
  }
},
{
  id: "accel-vs-gpu",
  region: "accel",
  title: "GPU or Accelerator?",
  sections: [
    { id: "converge", label: "The Two Are Converging" },
    { id: "compare", label: "Where They Still Differ" },
    { id: "util", label: "Peak Isn't Delivered" },
    { id: "model", label: "Modeling an Accelerator" },
    { id: "choose", label: "Choosing for a Workload" }
  ],
  body: `
<p>The line between a GPU and an AI accelerator has blurred. This page compares them on the things that still differ, and shows how to model either one with the same tools.</p>
<h3 id="sec-converge">The Two Are Converging</h3>
<ul>
<li><strong>GPUs became more like accelerators.</strong> Volta added Tensor Cores in 2017, and each generation since has given matrix units a larger share of throughput, with BF16, FP8, and smaller formats. Hopper's Tensor Memory Accelerator copies whole tiles into shared memory asynchronously, which is a software-managed scratchpad with DMA. NVLink switch domains now span racks.</li>
<li><strong>Accelerators became more like GPUs.</strong> They added programmable vector units (TPU VPUs, Gaudi's TPCs, Trainium's general-purpose SIMD engines), support for training, and many more operations, because models kept changing.</li>
</ul>
<p>So the question is no longer “fixed-function or programmable” but how much of the die each spends on flexibility, and who manages the memory.</p>
<h3 id="sec-compare">Where They Still Differ</h3>
<div class="tbl"><table>
<tr><th></th><th>GPU</th><th>Accelerator</th></tr>
<tr><td>Hiding latency</td><td>Thousands of threads, swapped by hardware (see <a href="#/r/gwarp">Warps</a>)</td><td>A compiler-built schedule with double buffering</td></tr>
<tr><td>On-chip memory</td><td>Caches plus shared memory, partly hardware-managed</td><td>Scratchpads, fully software-managed</td></tr>
<tr><td>Irregular or new operations</td><td>Usually run well enough from day one</td><td>Need compiler work, or fall back to slower units</td></tr>
<tr><td>Dynamic shapes</td><td>Handled at run time</td><td>Padded or compiled in several versions</td></tr>
<tr><td>Software</td><td>CUDA, cuDNN, and the ecosystem built on them</td><td>Vendor compiler (XLA, Neuron) behind PyTorch or JAX</td></tr>
<tr><td>Where you get one</td><td>Buy it, or rent from any cloud</td><td>Mostly rented from the one cloud that designs it</td></tr>
<tr><td>Scale-up network</td><td>NVLink switches, up to a rack</td><td>Often direct links in a torus, up to thousands of chips</td></tr>
</table></div>
<h3 id="sec-util">Peak Isn't Delivered</h3>
<p>The number that matters is <strong>model FLOPs utilization</strong> (MFU): the FLOPs the model needs per second, divided by the hardware's peak. For transformer training, the model needs about 6 FLOP per parameter per token (2 forward, 4 backward), so:</p>
<p class="eq">MFU = 6 × parameters × tokens per second / (chips × peak FLOP/s per chip)</p>
<p>Published large runs show what is realistic. Google's PaLM reached 46.2% MFU on 6,144 TPU v4 chips. Meta reported 38% to 43% BF16 MFU training Llama 3 405B on up to 16,384 H100 GPUs. The rest goes to communication that isn't overlapped, pipeline bubbles, memory-bound operations (normalization, attention softmax), padding, and stalls. Inference decode typically sits far lower, because it's memory-bound (see <a href="#/accel-memory/hbm">HBM and the Ridge Point</a>).</p>
<h3 id="sec-model">Modeling an Accelerator</h3>
<p>The same performance modeling that works for CPUs and GPUs (see <a href="#/r/gperf">GPU Performance Modeling</a>) works here, with ceilings specific to accelerators:</p>
<ol>
<li><strong>Roofline per engine.</strong> Matrix unit peak, vector unit peak, HBM bandwidth, and ICI bandwidth each form a ceiling. An operation's time is its work divided by the ceiling of the engine it runs on.</li>
<li><strong>Matrix-unit efficiency.</strong> Multiply the peak by the padding utilization of each GEMM's shape and by the batch utilization B / max(B, N) from <a href="#/accel-systolic/batch">Why the Array Needs a Batch</a>.</li>
<li><strong>Overlap.</strong> Because the schedule is static, the compiler's output tells you exactly which transfers overlap compute. Time per step is the critical path through compute, DMA, and collectives.</li>
<li><strong>Communication.</strong> Collectives cost about S / b each (see <a href="#/accel-scale/allreduce">What an All-Reduce Costs</a>), and only the part not hidden behind compute adds to the step.</li>
</ol>
<p>A static schedule makes accelerators easier to model than GPUs: there is no warp scheduler or cache to approximate, and a cycle-level simulator of the compiled program can be very accurate.</p>
<h3 id="sec-choose">Choosing for a Workload</h3>
<ul>
<li><strong>Research and fast-changing models:</strong> GPU. New operations run on day one, and every library supports CUDA first.</li>
<li><strong>Large, stable training and serving at scale:</strong> an accelerator, if you're on its cloud. TPUs and Trainium are competitive on cost per token for mainstream transformer models.</li>
<li><strong>Recommendation with huge embeddings:</strong> accelerators with embedding hardware or large memory (TPU SparseCores, MTIA).</li>
<li><strong>Lowest latency per user at batch 1:</strong> all-SRAM designs (Groq, Cerebras), or GPUs with aggressive quantization and speculative decoding (see <a href="#/llm-faster">Making Inference Faster</a>).</li>
<li><strong>On a device:</strong> the SoC's NPU.</li>
</ul>
<p class="refs">Further reading:</p><ul class="refs"><li>Chowdhery et al., “PaLM: Scaling Language Modeling with Pathways” (2022), on MFU</li><li>Llama Team, Meta, “The Llama 3 Herd of Models” (2024), Section 3.3</li><li>Jouppi et al., “TPU v4” (ISCA 2023), Section 7 (comparison with the A100)</li><li>Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em> (6th ed.), Chapter 7</li></ul>`,
  practice: {
    guided: [
      {
        q: `<p>A team trains Llama 2 7B on 256 TPU v5e chips and measures 620,000 tokens/s. What is its model FLOPs utilization, and what throughput would 60% MFU give?</p><p>Given:</p><ul><li>Llama 2 7B: 6.74 billion parameters</li><li>Training cost: 6 FLOP per parameter per token (ignore attention FLOPs)</li><li>TPU v5e peak dense BF16: 197 TFLOP/s per chip</li><li>Chips: 256</li><li>Measured throughput: 620,000 tokens/s</li></ul>`,
        a: `<ol class="steps"><li><strong>FLOPs the model needs per second.</strong><div class="math chain"><span>\\(\\displaystyle F = 6\\ \\frac{\\text{FLOP}}{\\text{param-token}} \\times 6.74\\times 10^{9}\\ \\text{params} \\times 620{,}000\\ \\frac{\\text{tokens}}{\\text{s}} \\)</span><span>\\(\\displaystyle \\approx 2.507\\times 10^{16}\\ \\text{FLOP/s} \\)</span></div></li><li><strong>Peak of the slice.</strong><div class="math chain"><span>\\(\\displaystyle P = 256\\ \\text{chips} \\times 197\\times 10^{12}\\ \\frac{\\text{FLOP/s}}{\\text{chip}} \\)</span><span>\\(\\displaystyle = 5.0432\\times 10^{16}\\ \\text{FLOP/s} \\)</span></div></li><li><strong>MFU.</strong><div class="math chain"><span>\\(\\displaystyle \\text{MFU} = \\frac{6 \\times 6.74\\times 10^{9} \\times 620{,}000\\ \\text{FLOP/s}}{256 \\times 197\\times 10^{12}\\ \\text{FLOP/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{49.7\\%} \\)</span></div></li><li><strong>Throughput at 60% MFU.</strong> Solve the same formula for tokens per second.<div class="math chain"><span>\\(\\displaystyle T = \\frac{0.6 \\times 256\\ \\text{chips} \\times 197\\times 10^{12}\\ \\text{FLOP/s per chip}}{6\\ \\text{FLOP/(param-token)} \\times 6.74\\times 10^{9}\\ \\text{params}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{748{,}000}\\ \\textbf{tokens/s} \\)</span></div>That is about a 21% gain, the kind of improvement that usually comes from better overlap of communication or better layouts rather than new hardware.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A training job for Llama 3.1 70B runs on 1,024 Intel Gaudi 3 chips. What are its step time and MFU, and which helps more: matrix engines that run 10% more efficiently, or hiding all of the exposed communication?</p><p>Given:</p><ul><li>Model: 70.6 billion parameters, 6 FLOP per parameter per token (ignore attention FLOPs)</li><li>Global batch: 4,194,304 tokens per step, split evenly over 1,024 chips</li><li>Gaudi 3 peak dense BF16: 1,678 TFLOP/s per chip</li><li>The matrix engines achieve 60% of peak on this model's GEMMs, and all FLOPs run on them</li><li>Communication that isn't overlapped with compute: 0.25 s per step</li><li>Step time = compute time + exposed communication, with nothing else</li><li>Option A: matrix efficiency rises from 60% to 66%</li><li>Option B: all communication is hidden behind compute</li></ul>`,
        a: `<ol class="steps"><li><strong>FLOPs per chip per step.</strong> Each chip processes 4,194,304 / 1,024 = 4,096 tokens.<div class="math chain"><span>\\(\\displaystyle F = 6\\ \\frac{\\text{FLOP}}{\\text{param-token}} \\times 70.6\\times 10^{9}\\ \\text{params} \\times \\frac{4{,}194{,}304\\ \\text{tokens}}{1{,}024\\ \\text{chips}} \\)</span><span>\\(\\displaystyle \\approx 1.7351\\times 10^{15}\\ \\text{FLOP/chip} \\)</span></div></li><li><strong>Compute time and step time.</strong><div class="math chain"><span>\\(\\displaystyle t_{c} = \\frac{1.7351\\times 10^{15}\\ \\text{FLOP}}{0.6 \\times 1678\\times 10^{12}\\ \\text{FLOP/s}} \\)</span><span>\\(\\displaystyle \\approx 1.7234\\ \\text{s} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t_{\\text{step}} = 1.7234\\ \\text{s} + 0.25\\ \\text{s} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1.973}\\ \\textbf{s} \\)</span></div></li><li><strong>MFU.</strong> The model's FLOPs divided by what the chip could have done at peak in the step time.<div class="math chain"><span>\\(\\displaystyle \\text{MFU} = \\frac{1.7351\\times 10^{15}\\ \\text{FLOP}}{1.973\\ \\text{s} \\times 1678\\times 10^{12}\\ \\text{FLOP/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{52.4\\%} \\)</span></div></li><li><strong>Option A.</strong> Compute shrinks, and the communication stays.<div class="math chain"><span>\\(\\displaystyle t_{A} = \\frac{1.7351\\times 10^{15}\\ \\text{FLOP}}{0.66 \\times 1678\\times 10^{12}\\ \\text{FLOP/s}} + 0.25\\ \\text{s} \\)</span><span>\\(\\displaystyle \\approx 1.5667\\ \\text{s} + 0.25\\ \\text{s} \\)</span><span>\\(\\displaystyle \\approx 1.817\\ \\text{s} \\)</span></div>That gives an MFU of about 56.9%.</li><li><strong>Option B.</strong> The step is just the compute time, 1.723 s, so MFU equals the matrix efficiency, <strong>60.0%</strong>.</li><li><strong>Verdict.</strong> Option B wins: 1.723 s against 1.817 s. The exposed communication (0.25 s) is larger than what a 10% compute improvement saves (1.7234 s − 1.5667 s ≈ 0.157 s). In practice that means overlapping gradient all-reduces with the backward pass, or reshaping the parallelism so less traffic crosses slow links.</li></ol>`
      }
    ]
  }
}
]);
