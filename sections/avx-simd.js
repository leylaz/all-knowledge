/* Section: AVX and SIMD
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "avx"). */

section({
  id: "avx",
  name: "AVX and SIMD",
  cap: "x86 vector instructions compared with scalar ones, and SIMD inside a performance model",
  sections: [{ id: "pages", label: "How the Pages Fit Together" }],
  body: `
<p>AVX is the family of x86 extensions that operate on 256-bit and 512-bit registers: one instruction adds 8 floats, compares 16 tags, or does 16 multiply-adds. These pages look at AVX from the programmer's side, in C with intrinsics. The hardware side (vector datapaths, register width versus execution width, frequency) is on <a href="#/simd">SIMD and Vector Execution</a>.</p>
<p>A CPU performance modeler meets AVX twice. The workloads being modeled use it, so the model has to time vector instructions correctly. And the model itself is a program full of searches over small arrays (tags, source operands, store addresses), which are exactly the operations SIMD makes cheap.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/avx-vs-scalar">AVX Versus Scalar Instructions</a>: the extensions, one loop written scalar and with intrinsics, a side-by-side comparison, how to write intrinsics, and when vectors don't pay.</li>
<li><a href="#/avx-in-models">AVX in a CPU Performance Model</a>: using SIMD to speed up tag lookup, wakeup, store-to-load forwarding search, and branch predictors, and what a model must capture when the simulated program runs AVX code.</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>A Sapphire Rapids core has 16 general-purpose registers of 64 bits and 32 AVX-512 registers of 512 bits. How many bytes does each register file hold architecturally, and how many FP64 values fit in the vector registers at once?</p><div class="given"><p>Given:</p><ul><li>16 architectural general-purpose registers, 64 bits each</li><li>32 architectural AVX-512 registers (<code>zmm0</code> to <code>zmm31</code>), 512 bits each</li><li>An FP64 value is 64 bits</li><li>Count architectural registers only, not the physical registers used for renaming</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>General-purpose file.</strong> Multiply the register count by the width, then convert bits to bytes.<div class="math chain"><span>\\(\\displaystyle B_{\\text{GPR}} = 16\\ \\text{registers} \\times \\frac{64\\ \\text{bits}}{1\\ \\text{register}} \\times \\frac{1\\ \\text{B}}{8\\ \\text{bits}} \\)</span><span>\\(\\displaystyle = \\mathbf{128}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Vector file.</strong> The same calculation with 32 registers of 512 bits.<div class="math chain"><span>\\(\\displaystyle B_{\\text{zmm}} = 32\\ \\text{registers} \\times \\frac{512\\ \\text{bits}}{1\\ \\text{register}} \\times \\frac{1\\ \\text{B}}{8\\ \\text{bits}} \\)</span><span>\\(\\displaystyle = \\mathbf{2048}\\ \\textbf{B} \\)</span></div>That is 16 times the general-purpose file: twice as many registers, each eight times as wide.</li>
<li><strong>FP64 values in the vector file.</strong> Each 512-bit register holds 512 bits / 64 bits = 8 doubles.<div class="math chain"><span>\\(\\displaystyle N = 32\\ \\text{registers} \\times \\frac{512\\ \\text{bits}}{1\\ \\text{register}} \\times \\frac{1\\ \\text{value}}{64\\ \\text{bits}} \\)</span><span>\\(\\displaystyle = \\mathbf{256}\\ \\textbf{values} \\)</span></div></li>
<li><strong>Why it matters.</strong> That capacity is why AVX-512 matrix kernels can keep a large block of accumulators in registers and reuse each loaded value many times. It is also why the physical vector register file, which holds far more than 32 entries for renaming, each 512 bits wide, is one of the larger structures in the core.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your manager asks whether the team's cache and core model, written in C, should be rewritten with AVX-512 intrinsics to run faster. What do you check before saying yes?</p>`,
        a: `<ul>
<li><strong>Where the time goes:</strong> profile on real traces. SIMD only helps the searches and scans in the hot functions, and Amdahl's law caps the total gain by their share of run time.</li>
<li><strong>Data layout:</strong> vectors need the searched fields contiguous (struct of arrays). If the structures are arrays of structs, the layout change is the real work, and it often helps even without intrinsics.</li>
<li><strong>Which hosts run the model:</strong> Intel client cores from Alder Lake on have no AVX-512, and AMD has it only from Zen 4. Code must check at run time (<code>__builtin_cpu_supports</code>) and keep an AVX2 or scalar path.</li>
<li><strong>Whether the compiler already vectorizes it:</strong> check <code>-fopt-info-vec</code>. A <code>restrict</code> or a layout change may get the same code without intrinsics.</li>
<li><strong>Correctness and determinism:</strong> the model's results must not change. Integer compares are exact, but reordered floating-point sums in statistics can change the last digits, which breaks regression tests that compare output text.</li>
<li><strong>Maintenance cost:</strong> intrinsics are harder to read and modify. Keep them in a few small functions with a scalar reference version and a test that compares the two.</li>
</ul>`
      }
    ]
  }
}, [
{
  id: "avx-vs-scalar",
  region: "avx",
  title: "AVX Versus Scalar Instructions",
  sections: [
    { id: "ext", label: "The Extensions" },
    { id: "loop", label: "One Loop Three Ways" },
    { id: "compare", label: "Scalar and Vector Side by Side" },
    { id: "intrin", label: "Writing Intrinsics" },
    { id: "masks", label: "Conditions Become Masks" },
    { id: "nopay", label: "When Vectors Don't Pay" },
    { id: "auto", label: "Auto-Vectorization" }
  ],
  body: `
<p>A scalar instruction such as <code>add</code> or <code>addss</code> operates on one value. A vector instruction applies the same operation to every <em>lane</em> of a register: 8 FP32 lanes in a 256-bit <code>ymm</code> register, 16 in a 512-bit <code>zmm</code>. The fetch, decode, rename, scheduling, and retire work is paid once per instruction, so it is shared by all the lanes. That sharing is where SIMD's speed and energy advantage comes from.</p>

<h3 id="sec-ext">The Extensions</h3>
<p>x86 grew its vector support in steps, each one widening the registers or fixing a limitation of the previous encoding, and every step had to stay compatible with all the code before it. That history explains why there are three encodings of the same add (<code>addps</code>, VEX <code>vaddps</code>, EVEX <code>vaddps</code>) and why software has to check at run time which ones the host supports.</p>
<div class="tbl"><table>
<tr><th>Extension</th><th>First CPUs to ship it (year)</th><th>Vector registers in 64-bit mode</th><th>What it added</th></tr>
<tr><td>SSE, SSE2</td><td>Pentium III (1999), Pentium 4 (2000)</td><td>16 <code>xmm</code> of 128 bits in 64-bit mode</td><td>FP32, then FP64 and integer lanes. SSE2 is part of baseline x86-64, so every 64-bit x86 CPU has it.</td></tr>
<tr><td>SSE3 to SSE4.2</td><td>2004 to 2008</td><td>Same</td><td>Horizontal adds, byte shuffles (<code>pshufb</code>), blends, dot products, string compares</td></tr>
<tr><td>AVX</td><td>Sandy Bridge (2011), AMD Bulldozer (2011)</td><td>16 <code>ymm</code> of 256 bits</td><td>256-bit FP, and the VEX encoding with non-destructive three-operand forms</td></tr>
<tr><td>AVX2, FMA3</td><td>Haswell (2013) for both, AMD Piledriver (2012) for FMA3, AMD Excavator (2015) for AVX2</td><td>Same</td><td>256-bit integer lanes, gathers, lane-crossing permutes (<code>vpermd</code>), and fused multiply-add</td></tr>
<tr><td>AVX-512</td><td>Knights Landing (2016), Skylake-SP (2017), AMD Zen 4 (2022)</td><td>32 <code>zmm</code> of 512 bits, plus 8 mask registers <code>k0</code> to <code>k7</code></td><td>The EVEX encoding, per-lane masking, scatters, compress and expand, embedded broadcast, and later subsets (VNNI, BF16, FP16)</td></tr>
<tr><td>AVX10</td><td>Granite Rapids (2024)</td><td>Same as AVX-512</td><td>AVX-512's subsets versioned as one numbered level, so software checks one version instead of a dozen feature flags</td></tr>
</table></div>
<p>Each new encoding fixed a cost of the old one. Legacy SSE instructions are destructive (<code>addps xmm0, xmm1</code> overwrites <code>xmm0</code>), so keeping both inputs alive needs an extra register copy. VEX added a third operand, so <code>vaddps xmm2, xmm0, xmm1</code> leaves both inputs intact, and it defines the upper bits of the destination as zeroed, which matters for the SSE and AVX mixing penalty below. EVEX added the bits needed to name 32 registers and a mask register, so any instruction can be predicated per lane.</p>
<p>Intel's hybrid client chips from Alder Lake on disable AVX-512 even on their P-cores. The reason is the scheduler: the operating system can move a thread from a P-core to an E-core at any moment without asking it, and the E-cores have no AVX-512 hardware, so a thread that had checked for AVX-512 and used it would fault after a migration. The chip therefore reports only the instructions both core types have. It offers AVX-VNNI, a 256-bit VEX encoding of the dot-product instructions, as a partial replacement. AVX10 is Intel's way out: one version number that both core types can implement, and Intel's 2025 revision of the specification requires 512-bit registers in every AVX10.2 implementation.</p>

<h3 id="sec-loop">One Loop Three Ways</h3>
<p>Adding two FP32 arrays, first as plain C:</p>
<pre><code>void add(float *restrict c, const float *restrict a,
         const float *restrict b, int n) {
    for (int i = 0; i &lt; n; i++) c[i] = a[i] + b[i];
}</code></pre>
<p>Compiled by GCC 15.2 for baseline x86-64 with vectorization turned off (<code>-O2 -fno-tree-vectorize</code>), each element costs a load, an add with a memory operand, a store, and the loop overhead. <code>rax</code> is the byte offset, so it steps by 4 B, one float:</p>
<pre><code>.L3: movss  xmm0, DWORD PTR [rsi+rax]       <span class="cm">; load a[i]</span>
     addss  xmm0, DWORD PTR [rdx+rax]       <span class="cm">; + b[i]</span>
     movss  DWORD PTR [rdi+rax], xmm0       <span class="cm">; store c[i]</span>
     add    rax, 4
     cmp    rcx, rax
     jne    .L3                             <span class="cm">; 6 instructions per element</span></code></pre>
<p>With AVX2 intrinsics (<code>#include &lt;immintrin.h&gt;</code>, compiled with <code>-mavx2</code>), each iteration handles 8 elements, and a scalar loop finishes the remainder:</p>
<pre><code>int i = 0;
for (; i + 8 &lt;= n; i += 8) {
    __m256 va = _mm256_loadu_ps(a + i);
    __m256 vb = _mm256_loadu_ps(b + i);
    _mm256_storeu_ps(c + i, _mm256_add_ps(va, vb));
}
for (; i &lt; n; i++) c[i] = a[i] + b[i];     // tail: at most 7 elements</code></pre>
<pre><code>.L16: vmovups ymm0, YMMWORD PTR [r8+rax]    <span class="cm">; load b[i..i+7] (b was moved to r8)</span>
      vaddps  ymm0, ymm0, YMMWORD PTR [rsi+rax]  <span class="cm">; + a[i..i+7]</span>
      vmovups YMMWORD PTR [rdi+rax], ymm0   <span class="cm">; store c[i..i+7]</span>
      add     rax, 32
      cmp     rax, rcx
      jne     .L16                          <span class="cm">; 6 instructions per 8 elements</span></code></pre>
<p>GCC 15 would have produced the same main loop from the plain C version at <code>-O2 -mavx2</code>, because the <code>restrict</code> qualifiers prove the arrays don't overlap (see <a href="#/avx-vs-scalar/auto">Auto-Vectorization</a>). The instruction count per element drops by 8 times. Whether the time drops by 8 times depends on what limits the loop. With all three arrays in L1, both loops are limited per iteration by the same thing, the core's load and store ports (on Skylake, 2 loads and 1 store per cycle), and each port does the same work whether it moves 4 B or 32 B, so the vector loop really is close to 8 times faster. Once the arrays outgrow the caches, the limit becomes bytes per second from L2, L3 or DRAM, which is the same for both versions, and the gap shrinks toward nothing.</p>
<p>Wider accesses bring one cost the scalar loop never pays: a <em>split load</em>. The L1D reads one line per access on each load port, so a load whose bytes straddle a 64 B line boundary needs two tag lookups and two data reads, which the core then merges. On Intel cores it occupies the load port twice, halving load throughput for those accesses, and if the two lines are on different 4 KiB pages it also needs two TLB translations, which costs more still. A 4 B float load never crosses a line when the array is 4 B aligned, but a 32 B load does whenever its address isn't a multiple of 32 B and sits in the upper half of a line. Aligning the arrays to 32 B (or 64 B for AVX-512) removes every split. The instruction choice doesn't matter: since Nehalem, <code>movups</code> (and later <code>vmovups</code>) on an aligned address runs exactly as fast as the aligned-only <code>movaps</code>/<code>vmovaps</code>, so only the address matters.</p>

<h3 id="sec-compare">Scalar and Vector Side by Side</h3>
<p>The table compares one FP32 add in its three forms. Where a row depends on the core, it names the core, because the answer differs between generations:</p>
<div class="tbl"><table>
<tr><th>Property</th><th>Scalar FP32 (<code>addss xmm</code>)</th><th>AVX2 (<code>vaddps ymm</code>)</th><th>AVX-512 (<code>vaddps zmm</code>)</th></tr>
<tr><td>FP32 elements per instruction</td><td>1</td><td>8</td><td>16</td></tr>
<tr><td>Latency on Skylake (cycles)</td><td>4</td><td>4</td><td>4</td></tr>
<tr><td>Throughput on Skylake-SP with two 512-bit FMA units (instructions per cycle)</td><td>2</td><td>2</td><td>2 (1 on parts with one 512-bit FMA unit)</td></tr>
<tr><td>Encoding length, register-to-register form (bytes, as GNU as assembles it)</td><td>4 B: <code>F3 0F 58 C1</code></td><td>4 B: <code>C5 FC 58 C1</code> (2-byte VEX prefix)</td><td>6 B: <code>62 F1 7C 48 58 C1</code> (4-byte EVEX prefix)</td></tr>
<tr><td>Architectural registers it can name</td><td>16 <code>xmm</code> (and 16 general-purpose for integer code)</td><td>16 <code>ymm</code></td><td>32 <code>zmm</code></td></tr>
<tr><td>Bytes per load, and how often a load at an element-aligned address splits across two 64 B lines</td><td>4 B, never</td><td>32 B, half of the addresses that aren't 32 B aligned</td><td>64 B, every address that isn't 64 B aligned</td></tr>
<tr><td>How a per-element condition is handled</td><td>Branch</td><td>Compare into an all-ones or all-zeros lane mask in a <code>ymm</code>, then blend or AND</td><td>Compare into a <code>k</code> mask register that any instruction can apply</td></tr>
<tr><td>How the last n mod width elements are handled</td><td>No tail needed</td><td>Scalar remainder loop</td><td>One masked iteration</td></tr>
<tr><td>Clock reduction under sustained heavy use</td><td>None</td><td>Lower turbo under heavy FP and FMA load on Skylake-era Intel</td><td>Larger drop on Skylake-SP and Cascade Lake, small on Ice Lake-SP and later, none tied to the instruction set on AMD Zen 4</td></tr>
<tr><td>How data-dependent addresses are loaded</td><td>One ordinary load per element</td><td>Gather: one load per element inside one instruction, slower than it looks</td><td>Gather and scatter: one access per element</td></tr>
</table></div>
<p>Latency and throughput per instruction are the same at every width because the hardware is the same: each 256-bit or 512-bit unit is just more copies of the 32-bit lane datapath side by side, and the lanes don't talk to each other, so a wider add takes no longer than a narrow one. The speedup therefore comes entirely from doing more work per instruction. The same fact means a vector dependency chain is exactly as slow as a scalar one: a sum into one <code>ymm</code> accumulator still waits the full 4-cycle add latency between iterations, and it needs several independent accumulators to reach the throughput limit.</p>
<p>The split-load row follows from the arithmetic of offsets. A 32 B load at a 4 B-aligned address can start at any of the 16 offsets 0, 4, …, 60 within a line, and it crosses into the next line when it starts beyond offset 32, at 36 through 60. Those are 7 of the 14 offsets that aren't multiples of 32. A 64 B load fills a whole line, so it fits only when it starts at offset 0.</p>
<p>The clock row has a physical cause. Dynamic power is roughly C V² f, and a 512-bit FMA switches 16 lanes of multiplier at once, so a core running FMAs back to back draws far more current than one running scalar code. On Skylake-SP and Cascade Lake, Intel guarantees the current limit with <em>license levels</em>: when the core sees a sustained stream of heavy instructions (FP and FMA at 512 bits, or at 256 bits for the middle level), its power control unit moves it to a lower-frequency license, and it returns to the faster license only after some time without such instructions. (Light 512-bit instructions such as integer adds and shuffles, and heavy 256-bit ones, get the middle level, and heavy 512-bit ones the lowest.) Ice Lake-SP and Sapphire Rapids keep the license mechanism with much smaller drops. AMD's Zen 4 has no per-instruction-set license at all, partly because it executes 512-bit operations as two 256-bit halves, so the peak current per cycle is no higher than with AVX2. Its clock still falls when the whole chip hits its power limit, but that depends on measured power, not on which instructions ran.</p>

<h3 id="sec-intrin">Writing Intrinsics</h3>
<p>Intrinsics sit between plain C and assembly. Each is an inline function in GCC's headers (<code>avxintrin.h</code>, <code>avx2intrin.h</code> and so on, pulled in by <code>immintrin.h</code>) that wraps a compiler builtin, and the builtin usually becomes one instruction. The compiler still does register allocation, instruction selection and scheduling, so you choose the operations and it chooses the registers. It may even pick a different instruction with the same effect: <code>_mm256_fmadd_ps</code> comes out as <code>vfmadd132ps</code> or <code>vfmadd231ps</code> depending on which input register it can overwrite. Their names follow a pattern, <code>_mm&lt;width&gt;_&lt;operation&gt;_&lt;element type&gt;</code>:</p>
<ul>
<li><strong>Width:</strong> <code>_mm_</code> is 128 bits, <code>_mm256_</code> 256 bits, <code>_mm512_</code> 512 bits.</li>
<li><strong>Element type:</strong> <code>ps</code> is packed single (FP32), <code>pd</code> packed double, <code>epi8</code> to <code>epi64</code> signed integers of that width, <code>epu</code> unsigned, and <code>si256</code> the whole register as bits.</li>
<li><strong>Types:</strong> <code>__m256</code> (8 floats), <code>__m256d</code> (4 doubles), <code>__m256i</code> (any integers), and <code>__mmask16</code> (an AVX-512 mask).</li>
</ul>
<div class="tbl"><table>
<tr><th>Intrinsic</th><th>Instruction GCC 15 emits</th><th>What it computes</th></tr>
<tr><td><code>_mm256_loadu_ps(p)</code></td><td><code>vmovups</code></td><td>Load 8 floats from any address (<code>_mm256_load_ps</code> requires 32 B alignment and faults otherwise)</td></tr>
<tr><td><code>_mm256_set1_epi32(x)</code></td><td><code>vmovd</code> then <code>vpbroadcastd</code></td><td>Copy <code>x</code> into all 8 lanes (the <code>vmovd</code> moves it from a general register into a vector register first)</td></tr>
<tr><td><code>_mm256_fmadd_ps(a, b, c)</code></td><td><code>vfmadd132ps</code>, <code>vfmadd213ps</code> or <code>vfmadd231ps</code></td><td>a × b + c in each lane, rounded once</td></tr>
<tr><td><code>_mm256_cmpeq_epi32(a, b)</code></td><td><code>vpcmpeqd</code></td><td>All ones in each lane where a equals b, zeros elsewhere</td></tr>
<tr><td><code>_mm256_movemask_ps(v)</code></td><td><code>vmovmskps</code></td><td>The top bit of each of the 8 lanes, packed into the low 8 bits of a general register</td></tr>
<tr><td><code>_mm512_cmpeq_epi32_mask(a, b)</code></td><td><code>vpcmpd k0, zmm0, zmm1, 0</code> (or <code>vpcmpeqd k</code> with a memory operand)</td><td>Compare 16 lanes straight into a mask register, one bit per lane</td></tr>
<tr><td><code>_mm512_mask_add_ps(src, k, a, b)</code></td><td><code>vaddps zmm0{k1}, zmm1, zmm2</code></td><td>Add only in lanes where <code>k</code> is set, keep <code>src</code> elsewhere</td></tr>
</table></div>
<p>Three practical rules follow from how the compiler treats these functions:</p>
<ul>
<li><strong>Enable the instructions explicitly,</strong> because GCC won't emit an instruction the target doesn't guarantee. Using <code>_mm256_add_ps</code> in a file compiled without <code>-mavx</code> fails with "inlining failed in call to 'always_inline' '_mm256_add_ps': target specific option mismatch". Compile with <code>-mavx2 -mfma</code> (or <code>-march=haswell</code>), or mark single functions with <code>__attribute__((target("avx2,fma")))</code> so the rest of the binary stays baseline. Avoid <code>-march=native</code> for binaries that run elsewhere, because it enables everything the build machine has.</li>
<li><strong>Dispatch at run time</strong> when one binary must run on hosts with and without AVX-512, because executing an unsupported instruction raises an invalid-opcode fault. Check <code>__builtin_cpu_supports("avx512f")</code> once at startup and pick a function pointer, so the check costs nothing per call beyond an indirect call.</li>
<li><strong>Keep horizontal work out of the loop,</strong> because lanes are separate datapaths: adding the 8 lanes of one register needs data to move between lanes, which only the shuffle unit can do. GCC 15's reduction at the end of a vectorized sum takes six dependent instructions, halving the width three times: <code>vextractf128</code> and <code>vaddps</code> (8 lanes to 4), <code>vmovhlps</code> and <code>vaddps</code> (4 to 2), <code>vshufps</code> and <code>vaddps</code> (2 to 1). Done once after the loop, that's negligible. Done every iteration, it costs more than the vertical work it finishes.</li>
</ul>

<h3 id="sec-masks">Conditions Become Masks</h3>
<p>One instruction steers one instruction pointer, so vector code can't branch differently in different lanes. An <code>if</code> therefore becomes data: a compare produces a mask, and the mask selects results. Both sides of the condition are computed for every lane, which is cheap when the sides are short and wasteful when one side is long and rarely taken.</p>
<pre><code>// scalar: for (i) y[i] = (x[i] &gt; 0) ? x[i] : 0;
__m256 v = _mm256_loadu_ps(x + i);
__m256 m = _mm256_cmp_ps(v, _mm256_setzero_ps(), _CMP_GT_OQ);   // lanes where x &gt; 0
_mm256_storeu_ps(y + i, _mm256_and_ps(v, m));                   // keep those, zero the rest

// AVX-512: compare into k, and the store itself is masked
__mmask16 k = _mm512_cmp_ps_mask(v16, _mm512_setzero_ps(), _CMP_GT_OQ);
_mm512_mask_storeu_ps(y + i, k, v16);   // lanes with k = 0 are not written</code></pre>
<p>The AVX2 version works because <code>vcmpps</code> writes all 32 bits of a lane as ones where the condition holds and as zeros where it doesn't. ANDing that with the data keeps the true lanes bit for bit and turns the false ones into the bit pattern 0x00000000, which is +0.0f. GCC 15 compiles the three intrinsics to exactly <code>vmovups</code>, <code>vcmpps ymm1, ymm0, ymm1, 30</code> (predicate 30 is <code>_CMP_GT_OQ</code>), <code>vandps</code> and <code>vmovups</code>, with <code>vxorps</code> making the zero. The AVX-512 version needs no AND, because the mask lives in its own register file (<code>k1</code>) and the store applies it: <code>vmovups ZMMWORD PTR [rdi+rdx*4]{k1}, zmm0</code>.</p>
<p>A mask can also come back to scalar code as an integer (<code>vmovmskps</code> or <code>vpmovmskb</code> in AVX2, <code>kmovw</code> from a <code>k</code> register in AVX-512), where <code>tzcnt</code> finds the first set lane and <code>popcnt</code> counts them. That combination, compare many lanes and then bit-scan the mask, is the core of most search code and of the simulator uses on <a href="#/avx-in-models">AVX in a CPU Performance Model</a>, because it replaces a loop with a data-dependent exit by straight-line code. A masked AVX-512 load or store also suppresses faults in masked-off lanes: the architecture checks each element's permission only if its mask bit is set. So a loop's tail can run as one masked iteration that never touches the bytes past the end of the array, even when they lie on an unmapped page, where an unmasked 64 B load would fault.</p>

<h3 id="sec-nopay">When Vectors Don't Pay</h3>
<p>SIMD speeds up only the part of the work that is arithmetic on independent lanes, and it adds costs of its own. Each case below follows from one of those two facts:</p>
<ul>
<li><strong>The loop is memory-bound.</strong> Once bytes from DRAM set the speed, the core already waits for data with its arithmetic units idle, so wider arithmetic just waits faster (see <a href="#/perf-roofline">The Roofline Model</a>).</li>
<li><strong>Data-dependent addresses.</strong> A gather still issues one load per element, because the elements can be on 8 or 16 different lines and the load ports serve one address each per cycle, so it saves instructions but not load-port work. Intel's 2023 microcode fix for the Gather Data Sampling vulnerability made gathers slower still on affected cores, because the fix keeps a gather from using data before it is known to belong to that gather, which removes some of the overlap between its loads. AMD's gathers through Zen 4 are microcoded and often no faster than the scalar loads they replace.</li>
<li><strong>Short or odd trip counts.</strong> The setup (broadcasts, loading constants) and the tail are paid once per loop, not per element, so they dominate a short loop: a 5-element loop on 16-lane AVX-512 uses 5 of the 16 lanes once and still pays the setup and mask code.</li>
<li><strong>Horizontal or serial work.</strong> Prefix sums, linked-list walks and recurrences make each element depend on the one before, so there are no independent lanes to fill, and vector code only adds shuffles.</li>
<li><strong>Frequency and power.</strong> On Skylake-SP, heavy AVX-512 code moves the core to a lower license (see <a href="#/avx-vs-scalar/compare">Scalar and Vector Side by Side</a>). Intel specifies a Xeon Platinum 8180's base clock as 2.5 GHz, 2.1 GHz under heavy AVX2, and 1.7 GHz under heavy AVX-512. The lower clock lingers after the vector code ends, so a few AVX-512 instructions in a mostly scalar service slow the scalar code around them, and the service can come out slower overall.</li>
<li><strong>Upper-lane warm-up.</strong> Skylake powers down the upper 128 bits of its vector units after a period without 256-bit instructions, to save leakage power. The next 256-bit instructions run at reduced throughput, on the lower 128-bit half twice, while the upper half powers back up. Agner Fog measured that warm-up at about 56,000 cycles, so short bursts of AVX code in otherwise scalar programs may never reach full speed.</li>
<li><strong>Mixing SSE and AVX.</strong> A legacy SSE instruction must leave bits 255 to 128 of its register unchanged, because SSE predates them, while VEX instructions zero those bits. After AVX code leaves the upper halves dirty, the core has to preserve them for every SSE instruction: Haswell saves and restores them in a state transition of about 70 cycles, and Skylake instead makes each SSE instruction merge with the old register, which adds a false dependency and an extra blend µop. Compilers emit <code>vzeroupper</code> at the end of every function that used <code>ymm</code> registers (GCC 15 put one before the <code>ret</code> of every <code>ymm</code> function compiled for this page), which marks the upper halves clean so that no merge or transition is needed.</li>
<li><strong>Store forwarding across widths.</strong> The store buffer can forward a load's data from one buffered store, but it can't assemble a load from pieces of several. A 32 B load that reads data written by several recent 4 B stores therefore waits until those stores have written the L1, which costs about a dozen cycles or more.</li>
</ul>

<h3 id="sec-auto">Auto-Vectorization</h3>
<p>GCC (at <code>-O3</code>, or at <code>-O2</code> since GCC 12 with a "very cheap" cost model) and Clang (at <code>-O2</code>) vectorize loops on their own when they can prove the vector loop gives the same result as the scalar one. Intrinsics are the fallback when they can't. The difference between the GCC levels shows on the add loop from the top of this page. At <code>-O2 -mavx2</code>, GCC 15 vectorizes the <code>restrict</code> version, and without <code>restrict</code> it reports "couldn't vectorize loop", because proving the arrays don't overlap would take a run-time check, which the very cheap model refuses. At <code>-O3</code> it vectorizes both, the second one "versioned for vectorization because of possible aliasing": a run-time overlap test picks the vector or the scalar loop. Each common blocker is a fact the compiler can't prove:</p>
<ul>
<li><strong>Possible aliasing</strong> between output and input pointers, because if <code>c</code> overlaps <code>a</code>, a vector store could overwrite inputs that the scalar loop would have read first. Fix it with <code>restrict</code> (see <a href="#/c-fast/alias">Aliasing and restrict</a>).</li>
<li><strong>Floating-point reductions</strong>, because a vector sum adds the elements in a different order, and FP addition isn't associative, so the result can change in the last bits. They need <code>-ffast-math</code> or <code>-fassociative-math</code>. Even then GCC 15 keeps one vector accumulator: at <code>-O2 -mavx2 -ffast-math</code> the sum of a float array becomes one <code>vaddps ymm0, ymm0, [rdi]</code> chain, and <code>-funroll-loops</code> unrolls that chain without splitting it. Several accumulators still have to be written by hand.</li>
<li><strong>Calls</strong> to functions that aren't inlined, because the compiler can't run an opaque function on 8 lanes at once. <strong>Early exits</strong> (<code>break</code>, <code>return</code>) block it too, because the vector loop would already have done work, or loaded memory, past the exit point.</li>
<li><strong>Non-unit strides and AoS layouts</strong>, because the elements of one lane aren't adjacent in memory, so filling a vector takes shuffles or gathers that often cost more than they save.</li>
<li><strong>Unknown trip counts</strong> from 32-bit unsigned counters, because <code>unsigned</code> arithmetic is defined to wrap, so the compiler must allow for an index that goes from 4,294,967,295 back to 0, which breaks the simple stride it needs (see <a href="#/c-hood">C Under the Hood</a>).</li>
</ul>
<p>Check the result with <code>-fopt-info-vec-optimized</code> (GCC, or <code>-fopt-info-vec-all</code> to see why a loop was refused) or <code>-Rpass=loop-vectorize</code> (Clang), and in the assembly look for <code>ymm</code> or <code>zmm</code> registers in the hot loop.</p>
<p class="refs">References: Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Vol. 1, chapters 14 and 15, and the <em>Intel Intrinsics Guide</em> · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em> · Intel, <em>Xeon Platinum 8180 Processor</em> specification (ark.intel.com) · Agner Fog, <em>The Microarchitecture of Intel, AMD and VIA CPUs</em> and <em>Instruction Tables</em> · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., chapter 4 (SIMD instruction set extensions) · Intel, <em>Intel AVX10 Architecture Specification</em> · Code compiled with GCC 15.2 and GNU as 2.46 at <code>-std=c2x -O2 -Wall -Wextra</code> with <code>-mavx2 -mfma</code> or <code>-mavx512f</code>, AVX2 code run under AddressSanitizer and UndefinedBehaviorSanitizer on a Core i7-8565U (AVX-512 code checked with <code>-S</code> only, since that host lacks AVX-512)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>An Ice Lake-SP Xeon Platinum 8380 has 40 cores, each with two 512-bit FMA units. Assume all cores hold a 2.3 GHz clock for every instruction mix. What is the peak FP32 rate per core per cycle with scalar FMAs, SSE, AVX2, and AVX-512, and what is the chip's peak with scalar code and with AVX-512?</p><div class="given"><p>Given:</p><ul><li>40 cores, each with two 512-bit FMA units</li><li>Each FMA unit accepts one FMA instruction per cycle at any width (scalar, 128, 256 or 512 bits)</li><li>An FMA does one multiply and one add per lane, which counts as 2 FLOPs per lane</li><li>FP32 lanes are 32 bits wide</li><li>Every core runs at 2.3 GHz for every instruction mix</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Per-core rate at each width.</strong> The two FMA units issue 2 FMAs per cycle whatever the width, so the rate scales only with the lane count: 1 lane for scalar, and 128, 256 or 512 bits divided by 32 bits per lane for the vector widths.<div class="math chain"><span>\\(\\displaystyle F_{\\text{scalar}} = \\frac{2\\ \\text{FMAs}}{1\\ \\text{cycle}} \\times \\frac{1\\ \\text{lane}}{1\\ \\text{FMA}} \\times \\frac{2\\ \\text{FLOPs}}{1\\ \\text{lane}} \\)</span><span>\\(\\displaystyle = \\mathbf{4}\\ \\textbf{FLOPs/cycle} \\)</span></div><div class="math chain"><span>\\(\\displaystyle F_{\\text{SSE}} = \\frac{2\\ \\text{FMAs}}{1\\ \\text{cycle}} \\times \\frac{128\\ \\text{bits}}{1\\ \\text{FMA}} \\times \\frac{1\\ \\text{lane}}{32\\ \\text{bits}} \\times \\frac{2\\ \\text{FLOPs}}{1\\ \\text{lane}} \\)</span><span>\\(\\displaystyle = \\mathbf{16}\\ \\textbf{FLOPs/cycle} \\)</span></div><div class="math chain"><span>\\(\\displaystyle F_{\\text{AVX2}} = \\frac{2\\ \\text{FMAs}}{1\\ \\text{cycle}} \\times \\frac{256\\ \\text{bits}}{1\\ \\text{FMA}} \\times \\frac{1\\ \\text{lane}}{32\\ \\text{bits}} \\times \\frac{2\\ \\text{FLOPs}}{1\\ \\text{lane}} \\)</span><span>\\(\\displaystyle = \\mathbf{32}\\ \\textbf{FLOPs/cycle} \\)</span></div><div class="math chain"><span>\\(\\displaystyle F_{\\text{AVX-512}} = \\frac{2\\ \\text{FMAs}}{1\\ \\text{cycle}} \\times \\frac{512\\ \\text{bits}}{1\\ \\text{FMA}} \\times \\frac{1\\ \\text{lane}}{32\\ \\text{bits}} \\times \\frac{2\\ \\text{FLOPs}}{1\\ \\text{lane}} \\)</span><span>\\(\\displaystyle = \\mathbf{64}\\ \\textbf{FLOPs/cycle} \\)</span></div></li>
<li><strong>Chip peak with scalar code.</strong> Multiply the per-core rate by the cores and the clock.<div class="math chain"><span>\\(\\displaystyle P_{\\text{scalar}} = \\frac{4\\ \\text{FLOPs}}{1\\ \\text{cycle} \\cdot \\text{core}} \\times 40\\ \\text{cores} \\times \\frac{2.3 \\times 10^{9}\\ \\text{cycles}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\mathbf{368}\\ \\textbf{GFLOP/s} \\)</span></div></li>
<li><strong>Chip peak with AVX-512.</strong> The same with 64 FLOPs per cycle.<div class="math chain"><span>\\(\\displaystyle P_{\\text{AVX-512}} = \\frac{64\\ \\text{FLOPs}}{1\\ \\text{cycle} \\cdot \\text{core}} \\times 40\\ \\text{cores} \\times \\frac{2.3 \\times 10^{9}\\ \\text{cycles}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\mathbf{5888}\\ \\textbf{GFLOP/s} \\)</span></div>That is 16 times the scalar peak, exactly the lane count, because nothing else changed. In practice the clock under full AVX-512 load is lower than 2.3 GHz on this chip, because of the license levels, which is why the question had to state the assumption.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>On Zen 4, FP adds have a 3-cycle latency and two FP add pipes, and the core can do two 32 B vector loads per cycle. A function sums 4,096 FP32 values that are already in L1. Estimate the cycles for: (1) scalar code with one accumulator, (2) AVX2 with one accumulator, and (3) AVX2 with enough accumulators. Why is the best speedup far more than 8 times, and why won't the compiler produce version 3 from the plain C loop by default?</p><div class="given"><p>Given:</p><ul><li>FP add latency: 3 cycles, at any width</li><li>Two FP add pipes, each accepting one add per cycle at any width up to 256 bits</li><li>Two loads per cycle, each up to 32 B, and every value is in L1</li><li>4,096 FP32 values, 4 B each, so a 256-bit vector holds 256 bits / 32 bits = 8 values</li><li>Scalar code can also issue two loads per cycle, one value each</li><li>Ignore loop overhead and the final reduction of the accumulators</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Scalar, one accumulator.</strong> Each add needs the previous sum, so the adds form one chain and each waits the full latency.<div class="math chain"><span>\\(\\displaystyle T_1 = 4096\\ \\text{adds} \\times \\frac{3\\ \\text{cycles}}{1\\ \\text{add}} \\)</span><span>\\(\\displaystyle = \\mathbf{12288}\\ \\textbf{cycles} \\)</span></div></li>
<li><strong>AVX2, one accumulator.</strong> Each vector add covers 8 values, so there are 8 times fewer adds, but they are still one chain.<div class="math chain"><span>\\(\\displaystyle n_v = 4096\\ \\text{values} \\times \\frac{1\\ \\text{add}}{8\\ \\text{values}} \\)</span><span>\\(\\displaystyle = 512\\ \\text{adds} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_2 = 512\\ \\text{adds} \\times \\frac{3\\ \\text{cycles}}{1\\ \\text{add}} \\)</span><span>\\(\\displaystyle = \\mathbf{1536}\\ \\textbf{cycles} \\)</span></div></li>
<li><strong>How many accumulators fill the pipes.</strong> To start 2 adds every cycle while each takes 3 cycles, the number of adds in flight must be latency times issue rate (Little's Law), and each one needs its own independent chain.<div class="math chain"><span>\\(\\displaystyle k = 3\\ \\text{cycles} \\times \\frac{2\\ \\text{adds}}{1\\ \\text{cycle}} \\)</span><span>\\(\\displaystyle = 6\\ \\text{adds in flight, so 6 accumulators} \\)</span></div></li>
<li><strong>AVX2, 6 accumulators.</strong> Now throughput limits the loop. The 512 adds run 2 per cycle, and the 512 loads also run 2 per cycle, so the two limits are equal.<div class="math chain"><span>\\(\\displaystyle T_{\\text{add}} = 512\\ \\text{adds} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{adds}} \\)</span><span>\\(\\displaystyle = 256\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{load}} = 512\\ \\text{loads} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = 256\\ \\text{cycles} \\)</span></div>So version 3 takes about <strong>256 cycles</strong>.</li>
<li><strong>Why more than 8 times.</strong> The two gains multiply: the lanes divide the number of adds by 8, and the accumulators turn a latency-bound chain into a throughput-bound stream, which is another factor of 6 (3 cycles per add down to half a cycle per add).<div class="math chain"><span>\\(\\displaystyle S = \\frac{12288\\ \\text{cycles}}{256\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{48\\times} \\)</span></div>Scalar code with 6 accumulators would get the factor of 6 alone: 4,096 adds at 2 adds per cycle, the same limit the 4,096 scalar loads give.<div class="math chain"><span>\\(\\displaystyle T_{\\text{scalar},6} = 4096\\ \\text{adds} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{adds}} \\)</span><span>\\(\\displaystyle = 2048\\ \\text{cycles} \\)</span></div></li>
<li><strong>Why the compiler won't do it.</strong> Both the lanes and the extra accumulators add the values in a different order, and floating-point addition isn't associative, so the result can change in the last bits. C requires the source order, so by default GCC keeps version 1's single scalar chain (with <code>-mavx2</code> it still uses <code>vaddss</code>, one value per add). With <code>-ffast-math</code> or <code>-fassociative-math</code> it may reorder, but GCC 15 then produces version 2, one <code>ymm</code> accumulator, even with <code>-funroll-loops</code>. Version 3 has to be written by hand, with 6 (or 8) accumulators in the source.</li>
</ol>`
      },
      {
        q: `<p>Give four situations in which replacing a working scalar loop with AVX2 or AVX-512 code makes a program slower overall, and say what you'd measure to confirm each.</p>`,
        a: `<ul>
<li><strong>Frequency license on Skylake-SP:</strong> occasional AVX-512 instructions in a mostly scalar service lower the clock for everything that runs on the core for some time after. Measure core frequency (<code>perf stat -e cycles</code> against time, or the <code>CORE_POWER.LVL*_TURBO_LICENSE</code> events).</li>
<li><strong>Gathers replacing cache-friendly scalar loads:</strong> on Zen 4 or on Intel with the Gather Data Sampling microcode, a gather can cost more than the scalar loads it replaces. Measure µops issued and cycles per element in the loop.</li>
<li><strong>SSE and AVX mixing:</strong> calling an old SSE-compiled library from AVX code without <code>vzeroupper</code> adds transitions or blend µops. Look for the <code>ASSISTS.SSE_AVX_MIX</code> event or extra µops.</li>
<li><strong>Short loops dominated by setup and tails:</strong> trip counts of 3 to 10 elements spend more time broadcasting, masking, and reducing than computing. Compare instructions retired per element.</li>
<li><strong>Store-forwarding failures:</strong> a vector load that reads bytes written by several recent narrow stores stalls until they commit. Look for the loads-blocked-by-store-forwarding event.</li>
</ul>`
      }
    ]
  }
},

{
  id: "avx-in-models",
  region: "avx",
  title: "AVX in a CPU Performance Model",
  sections: [
    { id: "why", label: "Why a Simulator Benefits" },
    { id: "tags", label: "Use Case: Set-Associative Tag Lookup" },
    { id: "wakeup", label: "Use Case: Issue-Queue Wakeup" },
    { id: "lsq", label: "Use Case: Store-to-Load Forwarding Search" },
    { id: "bp", label: "Use Case: Branch Predictor Arithmetic" },
    { id: "modeling", label: "Modeling AVX Code in the Simulated Core" },
    { id: "gain", label: "Measuring the Gain" }
  ],
  body: `
<p>Hardware searches many entries at once: a cache compares the tags of every way in one cycle, an issue queue's CAM compares a broadcast tag against every source operand, and a load searches all older stores in parallel. A cycle-level model written in plain C does those searches one entry at a time, in loops whose early exits mispredict. SIMD lets the model do what the hardware does: compare 8 to 32 entries in one instruction and turn the result into a bit mask.</p>

<h3 id="sec-why">Why a Simulator Benefits</h3>
<p>Three properties of a cycle-level model make its hot loops unusually good SIMD targets. First, the loops are searches over small arrays of fixed size, 8 to 32 ways in a set or 64 to 200 entries in a queue, which is a handful of vectors, so the whole search fits in a few instructions. The compares are on integers (tags, register numbers, addresses), and integer compares are exact, so a vectorized search returns exactly what the scalar loop returned and the simulation's results can't change.</p>
<p>Second, the scalar versions mispredict. Which way hits, or which entry wakes up, depends on the data, so a loop that stops at the first match exits at a different iteration each time, and the branch predictor can't learn the exit. Each mispredicted exit costs the host core 15 to 20 cycles, often more than the compares themselves. A vector compare followed by <code>tzcnt</code> on the mask has no data-dependent branch at all: the only branch left asks whether anything matched, and that follows the simulated hit rate, which is usually predictable.</p>
<p>Third, vector code forces a good layout. The searched field has to be contiguous, one array of tags rather than an array of structs that each contain a tag (struct of arrays, see <a href="#/c-fast/layout">Data Layout for the Cache</a>). That change alone cuts the host cache lines a search touches, from up to one line per entry to one line per 16 four-byte tags, and it helps even before any intrinsic is written.</p>

<h3 id="sec-tags">Use Case: Set-Associative Tag Lookup</h3>
<p>Store each set's tags contiguously and its valid bits as a mask. With AVX2, one compare covers 8 ways of 32-bit tags:</p>
<pre><code>// returns the hit way, or -1 on a miss
static inline int lookup8(const uint32_t tags[8], uint32_t valid, uint32_t tag) {
    __m256i t  = _mm256_loadu_si256((const __m256i *)tags);
    __m256i eq = _mm256_cmpeq_epi32(t, _mm256_set1_epi32((int)tag));
    uint32_t hit = (uint32_t)_mm256_movemask_ps(_mm256_castsi256_ps(eq)) &amp; valid;
    return hit ? (int)_tzcnt_u32(hit) : -1;
}</code></pre>
<p>AVX-512 covers 16 ways and applies the valid bits as the compare's mask:</p>
<pre><code>static inline int lookup16(const uint32_t tags[16], uint32_t valid, uint32_t tag) {
    __m512i t = _mm512_loadu_si512(tags);
    uint32_t hit = _mm512_mask_cmpeq_epi32_mask((__mmask16)valid, t,
                                                _mm512_set1_epi32((int)tag));
    return hit ? (int)_tzcnt_u32(hit) : -1;
}</code></pre>
<p>GCC 15 compiles <code>lookup8</code> to six instructions and one branch: <code>vmovd</code> and <code>vpbroadcastd</code> copy the tag into all 8 lanes, <code>vpcmpeqd</code> compares with the load folded into it, <code>vmovmskps</code> packs the 8 lane results into a general register, <code>and</code> applies the valid bits, and <code>tzcnt</code> turns the lowest set bit into the way number. <code>lookup16</code> is the same length for twice the ways: <code>vpbroadcastd zmm0, edx</code> broadcasts straight from the general register, <code>kmovw k1, esi</code> puts the valid bits in a mask register, <code>vpcmpeqd k0{k1}, zmm0, [rdi]</code> compares only the valid ways, and <code>kmovw</code> and <code>tzcnt</code> finish. The cost is the same whichever way hits, and the only branch is hit or miss, which follows the simulated cache's hit rate rather than the position of the matching way.</p>
<p>The same pattern stretches to the neighboring problems, since each is a compare of many entries followed by a bit scan:</p>
<ul>
<li>Tags wider than 32 bits use <code>epi64</code> compares, 4 per <code>ymm</code> or 8 per <code>zmm</code>, which halves the ways per instruction. The alternative keeps 32-bit compares by storing only the low 32 bits of each tag in the searched array and checking the full tag on a hit, because a false match on the low bits is rare and costs only that one extra check.</li>
<li>Finding an invalid way to fill needs no tag compare at all, because the invalid ways are just the zero bits of the valid mask: <code>tzcnt(~valid)</code> gives the first one.</li>
<li>Finding the LRU way works the same way if the ages are 8-bit or 16-bit counters in one vector: <code>_mm256_max_epu8</code> and a few shuffles find the largest age, and comparing every lane against it gives a mask whose first set bit is the victim.</li>
</ul>

<h3 id="sec-wakeup">Use Case: Issue-Queue Wakeup</h3>
<p>When an instruction produces physical register <em>p</em>, every waiting entry with a source equal to <em>p</em> becomes ready (see <a href="#/wakeup">Wakeup and Bypass Timing</a>). With 16-bit physical register tags in two source arrays, one AVX2 compare covers 16 entries:</p>
<pre><code>// bit i of the result is set if entry i has src1 or src2 == dst
static inline uint32_t wakeup16(const uint16_t *src1, const uint16_t *src2, uint16_t dst) {
    __m256i d  = _mm256_set1_epi16((short)dst);
    __m256i m1 = _mm256_cmpeq_epi16(_mm256_loadu_si256((const __m256i *)src1), d);
    __m256i m2 = _mm256_cmpeq_epi16(_mm256_loadu_si256((const __m256i *)src2), d);
    uint32_t bytes = (uint32_t)_mm256_movemask_epi8(_mm256_or_si256(m1, m2));
    return _pext_u32(bytes, 0x55555555u);   // one bit per 16-bit lane
}</code></pre>
<p>The <code>pext</code> at the end exists because AVX2 has no 16-bit movemask. <code>vpmovmskb</code> gives one bit per <em>byte</em>, so each 16-bit lane that matched sets two adjacent bits, and <code>pext</code> with the mask 0x55555555 keeps every other bit, one per entry. GCC 15 emits <code>vpcmpeqw</code> twice with the loads folded in, then <code>vpor</code>, <code>vpmovmskb</code> and <code>pext</code>. A quick test with entry 3 and entry 15 matching in <code>src1</code> and entry 9 in <code>src2</code> returns 0x8208, bits 3, 9 and 15.</p>
<p>The result then feeds the rest of the scheduler model as plain bit arithmetic, because a mask with one bit per entry is the same representation the hardware uses:</p>
<ul>
<li>The wakeup mask ORs into a ready-bit mask, and <strong>select</strong> ANDs that with the "both sources ready" mask and picks an entry with <code>tzcnt</code>. That gives oldest-first selection only when entries are kept in age order, because <code>tzcnt</code> finds the lowest index. A queue that fills holes needs an age matrix instead.</li>
<li>With AVX-512BW, <code>_mm512_cmpeq_epi16_mask</code> covers 32 entries and returns one bit per 16-bit lane directly, so the <code>pext</code> step disappears. That matters on AMD before Zen 3, where <code>pext</code> is microcoded and takes many cycles, while on Intel since Haswell and on Zen 3 and later it is a single fast µop.</li>
<li>A core that produces several results per cycle (one per execution port) broadcasts several tags, and each broadcast is just another compare against the same loaded source vectors, so the loads are shared and each extra tag costs about three instructions.</li>
</ul>

<h3 id="sec-lsq">Use Case: Store-to-Load Forwarding Search</h3>
<p>A load must find the youngest older store to the same address. With store addresses in an array in age order and a mask of stores that are older than the load and have known addresses, AVX-512 compares 8 64-bit addresses at once:</p>
<pre><code>// stores 0..7 oldest first, older = stores older than the load with known addresses
static inline int forward8(const uint64_t addr[8], uint32_t older, uint64_t a) {
    uint32_t m = _mm512_mask_cmpeq_epi64_mask((__mmask8)older,
                     _mm512_loadu_si512(addr), _mm512_set1_epi64((long long)a));
    return m ? 31 - (int)_lzcnt_u32(m) : -1;    // highest set bit = youngest match
}</code></pre>
<p>The search runs youngest-first because forwarding must take the most recent older store to the address, so the code scans from the top: <code>lzcnt</code> counts the zero bits above the highest set bit, and 31 minus that count is the index of the youngest match. GCC 15 emits <code>vpbroadcastq</code>, <code>kmovw</code> for the age mask, one <code>vpcmpeqq</code> into <code>k0</code> under that mask, and <code>kmovw</code> (plus a <code>movzx</code> that keeps the 8 mask bits), <code>lzcnt</code> and a subtraction. A real store queue is a ring buffer, so the model rotates the mask so that the oldest entry is bit 0 before the bit scan, and compares the address range (base and size) rather than equality when partial overlaps matter. The structure of the code stays the same: compare everything, mask by age, scan once.</p>

<h3 id="sec-bp">Use Case: Branch Predictor Arithmetic</h3>
<p>Predictors are a different kind of target: not searches but the same arithmetic repeated across many weights or tables, which is the case SIMD was designed for. Three parts of a predictor model fit:</p>
<ul>
<li><strong>Perceptron predictors</strong> compute a dot product of a weight vector with the global history, each history bit taken as +1 or −1. With 16-bit weights and the history expanded to 16-bit ±1 values, <code>_mm256_madd_epi16</code> multiplies 16 pairs and adds neighboring products into 8 32-bit sums. A 64-bit history is 64 weights, which is 4 <code>ymm</code> registers, so 4 <code>vpmaddwd</code> instructions, 3 vector adds and one horizontal reduction cover it, where the scalar loop needs 64 multiply-adds.</li>
<li><strong>TAGE-style predictors</strong> compute an index and a tag hash for each tagged table from the folded history, and every table runs the same shifts, XORs and masks with different history lengths. With 8 or 16 tables and 32-bit hashes, the tables become the lanes, so one vector sequence computes all the indices at once. The entries then come from 8 or 16 different tables, so fetching them takes one gather or 8 scalar loads, which is where the speedup stops.</li>
<li><strong>Bulk statistics</strong>, such as decaying every confidence counter in a table or summing per-PC counters at the end of a run, are plain array arithmetic with no dependence between elements, so the compiler vectorizes them itself once the layout is a struct of arrays. Histograms (of reuse distance, for example) are the exception, because two elements can land in the same bin, so the increments conflict and the loop stays scalar unless each lane keeps its own copy of the histogram.</li>
</ul>

<h3 id="sec-modeling">Modeling AVX Code in the Simulated Core</h3>
<p>The other direction: when the simulated workload uses AVX, the model's timing must reflect how the target core executes it. Counting each vector instruction as one generic µop gets most of these wrong, because the architectural width of a register says nothing about how wide the hardware behind it is, and each row below is a place where the two differ:</p>
<div class="tbl"><table>
<tr><th>Effect</th><th>What the model must track</th><th>Example on a real core</th></tr>
<tr><td>Execution width versus register width</td><td>Whether a 512-bit op occupies a 256-bit pipe for 2 cycles or splits into 2 µops</td><td>Zen 4 double-pumps AVX-512 through 256-bit pipes, Zen 5 desktop and server parts execute it at full width, and Zen 1 split each 256-bit op into two 128-bit µops</td></tr>
<tr><td>Port binding</td><td>Which ports accept which widths</td><td>Skylake-SP fuses ports 0 and 1 for one 512-bit op, and Platinum, Gold 6100 and the Gold 5122 add a second 512-bit FMA on port 5 (other Gold 5100, Silver and Bronze parts have only the fused one)</td></tr>
<tr><td>Physical register file</td><td>Separate vector register file capacity, with entries of the full vector width</td><td>Running out of vector registers stalls rename, independently of the integer file</td></tr>
<tr><td>Loads and stores</td><td>Bytes per cycle, cache-line splits, and narrow-store to wide-load forwarding failures</td><td>A misaligned 64 B load always spans two lines, so it uses two cache accesses</td></tr>
<tr><td>Gathers and scatters</td><td>One memory access per active element, plus the µops to assemble them</td><td>A 16-element gather is 16 loads, not 1</td></tr>
<tr><td>Masked operations</td><td>Masked-off lanes don't fault and, for stores, don't write</td><td>A masked tail store near a page boundary must not trigger a page fault in the model either</td></tr>
<tr><td>Frequency</td><td>Clock as a function of the recent instruction mix</td><td>Skylake-SP license levels, transition delay, and hold time</td></tr>
<tr><td>State transitions</td><td>Upper-lane power-up and SSE/AVX mixing penalties</td><td>Skylake's reduced-throughput warm-up period, and <code>vzeroupper</code></td></tr>
</table></div>
<p>The hardware side of these effects is on <a href="#/simd">SIMD and Vector Execution</a> and <a href="#/exec-units">Execution Units</a>.</p>

<h3 id="sec-gain">Measuring the Gain</h3>
<p>Intrinsics cost readability and portability, so they belong only where they pay, and the way to find those places is a checklist applied in order:</p>
<ol>
<li><strong>Profile first,</strong> because a model spends its time in a few functions and intuition about which ones is often wrong. <code>perf record</code> on a few representative traces shows which searches matter, and only those are worth intrinsics.</li>
<li><strong>Bound the gain with Amdahl's Law,</strong> because the untouched code keeps its full time. The speedup is 1 / ((1 − f) + f / s), where f is the share of run time in the vectorized code and s its local speedup, so even an infinite s gives at most 1 / (1 − f).</li>
<li><strong>Keep a scalar reference,</strong> because SIMD code is easy to get subtly wrong (lane order, mask bits, tails). Build each SIMD function next to a plain C version and test the two against each other on random inputs. Because the compares are exact, the simulator's output must be bit-identical with either version, which makes the regression test trivial.</li>
<li><strong>Dispatch by host,</strong> because the machines that run the model differ: choose AVX-512, AVX2 or scalar at startup with <code>__builtin_cpu_supports</code>, so the same binary runs on a laptop without AVX-512 and on the simulation farm.</li>
</ol>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., chapter 3 (dynamic scheduling, the ROB, and load-store ordering) and chapter 4 (SIMD extensions) · Jiménez and Lin, "Dynamic Branch Prediction with Perceptrons," HPCA 2001 · Seznec and Michaud, "A Case for (Partially) TAgged GEometric History Length Branch Prediction," JILP 2006 · Intel, <em>Intel Intrinsics Guide</em> · AMD, <em>Software Optimization Guide for the AMD Zen 4 Microarchitecture</em> · Agner Fog, <em>The Microarchitecture of Intel, AMD and VIA CPUs</em> · Code compiled with GCC 15.2 at <code>-std=c2x -O2 -Wall -Wextra</code> (<code>-mavx2 -mbmi -mbmi2</code> for the AVX2 functions, run and checked against expected masks, and <code>-mavx512f -mbmi -mlzcnt</code> for the AVX-512 ones, checked with <code>-S</code>)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Zen 4's L3 (16-way per set) looks up tags with a scalar loop that compares ways in order and stops at the first match. The hit rate is 70%, and a hit is equally likely to be in any way. How many tag compares does an average lookup do, and how does that compare with an AVX-512 lookup?</p><div class="given"><p>Given:</p><ul><li>16 ways per set, with 32-bit tags stored contiguously per set</li><li>Hit rate 0.7, and a hit is equally likely to be in each of the 16 ways</li><li>The scalar loop compares way 0, way 1, and so on, and stops at the first match, so a miss compares all 16 ways</li><li>Assume all ways are valid, so the scalar loop doesn't skip any</li><li>The AVX-512 version is <code>lookup16</code> from this page</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Compares on a hit.</strong> A hit in way w (w = 0 to 15) stops after w + 1 compares. With all 16 ways equally likely, the average is the mean of 1 to 16, the first and last values averaged.<div class="math chain"><span>\\(\\displaystyle c_{\\text{hit}} = \\frac{1\\ \\text{compare} + 16\\ \\text{compares}}{2} \\)</span><span>\\(\\displaystyle = 8.5\\ \\text{compares} \\)</span></div></li>
<li><strong>Compares on a miss.</strong> Nothing matches, so the loop compares every way: 16 compares.</li>
<li><strong>Average per lookup.</strong> Weight each case by its probability.<div class="math chain"><span>\\(\\displaystyle c = 0.7 \\times 8.5\\ \\text{compares} + 0.3 \\times 16\\ \\text{compares} \\)</span><span>\\(\\displaystyle = 5.95\\ \\text{compares} + 4.8\\ \\text{compares} \\)</span><span>\\(\\displaystyle = \\mathbf{10.75}\\ \\textbf{compares per lookup} \\)</span></div>Each compare comes with a loop branch, and the iteration at which the loop exits is spread evenly over 16 positions on hits, so the host predictor can't learn it and the exit mispredicts on most lookups.</li>
<li><strong>AVX-512.</strong> <code>lookup16</code> compiles to a broadcast of the tag, a <code>kmovw</code> of the valid bits, <strong>one</strong> <code>vpcmpeqd</code> that compares all 16 ways with the load folded in, a <code>kmovw</code> of the result and a <code>tzcnt</code>: about 5 instructions whatever the hit way. One branch is left, hit or miss, and the scalar loop had that same uncertainty too. What disappears is the data-dependent exit position, which caused most of the scalar loop's mispredictions.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your Zen 4 model times an AVX-512 kernel whose loop body is 8 independent <code>vfmadd231ps zmm</code> instructions, 2 vector loads, and 3 loop-overhead instructions (13 instructions). The model treats a <code>zmm</code> FMA like a <code>ymm</code> one, so it lets 2 issue per cycle. On Zen 4, 256-bit FMAs issue 2 per cycle, but a 512-bit FMA occupies both 256-bit FMA pipes and issues 1 per cycle. FMA latency is 4 cycles at both widths, and the core dispatches up to 6 instructions per cycle. What IPC does the model report, what does the hardware get, and what else should the model check for 512-bit ops on this core?</p><div class="given"><p>Given:</p><ul><li>Loop body: 8 independent <code>vfmadd231ps zmm</code> (each with its own accumulator), 2 <code>zmm</code> loads and 3 loop-overhead instructions, 13 instructions per iteration</li><li>Model: 2 <code>zmm</code> FMAs issue per cycle</li><li>Zen 4 hardware: 1 <code>zmm</code> FMA issues per cycle (2 <code>ymm</code> FMAs per cycle)</li><li>FMA latency 4 cycles at both widths</li><li>Dispatch width 6 instructions per cycle</li><li>The core can load 64 B per cycle in total, so 1 <code>zmm</code> load per cycle</li><li>Assume the loop runs long enough that start-up is negligible and all data is in L1</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Check the other limits first.</strong> The FMA pipes can only be the bound if nothing else is slower. The 8 accumulators hide the latency at either issue rate, because the chains needed are latency times issue rate, and even the faster rate needs no more than 8.<div class="math chain"><span>\\(\\displaystyle k = 4\\ \\text{cycles} \\times \\frac{2\\ \\text{FMAs}}{1\\ \\text{cycle}} \\)</span><span>\\(\\displaystyle = 8\\ \\text{chains} \\)</span></div>The 2 loads take 2 cycles at 1 per cycle, and dispatch takes about 2.17 cycles, both less than either FMA time below.<div class="math chain"><span>\\(\\displaystyle T_{\\text{dispatch}} = 13\\ \\text{instructions} \\times \\frac{1\\ \\text{cycle}}{6\\ \\text{instructions}} \\)</span><span>\\(\\displaystyle \\approx 2.17\\ \\text{cycles/iteration} \\)</span></div></li>
<li><strong>What the model reports.</strong> At 2 FMAs per cycle the 8 FMAs take 4 cycles.<div class="math chain"><span>\\(\\displaystyle T_{\\text{model}} = 8\\ \\text{FMAs} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{FMAs}} \\)</span><span>\\(\\displaystyle = 4\\ \\text{cycles/iteration} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{IPC}_{\\text{model}} = \\frac{13\\ \\text{instructions}}{4\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{3.25} \\)</span></div></li>
<li><strong>What the hardware gets.</strong> Each <code>zmm</code> FMA takes both 256-bit pipes, so only 1 issues per cycle.<div class="math chain"><span>\\(\\displaystyle T_{\\text{hw}} = 8\\ \\text{FMAs} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{FMA}} \\)</span><span>\\(\\displaystyle = 8\\ \\text{cycles/iteration} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{IPC}_{\\text{hw}} = \\frac{13\\ \\text{instructions}}{8\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{1.625} \\)</span></div>The model is 2 times optimistic, because it modeled the register width instead of the datapath width.</li>
</ol>
<p>Other 512-bit effects the model should check on this core, each for the same reason that a 512-bit operation is built from 256-bit hardware:</p>
<ul>
<li><strong>Loads:</strong> a 64 B load uses the whole per-cycle load bandwidth, so <code>zmm</code> loads go at 1 per cycle where <code>ymm</code> loads go at 2, and a 64 B load at an address that isn't 64 B aligned always splits across two lines.</li>
<li><strong>Register file:</strong> each <code>zmm</code> result needs a full 512-bit physical register, so the same number of in-flight results takes twice the register file storage of <code>ymm</code> code.</li>
<li><strong>Everything else that is double-pumped:</strong> adds, multiplies and most shuffles on <code>zmm</code> registers also take two passes through 256-bit pipes, so their throughput halves the same way.</li>
<li><strong>Frequency:</strong> Zen 4 has no AVX-512 clock license, partly because double-pumping keeps the current per cycle at AVX2 levels, so the model shouldn't apply Intel-style license drops.</li>
</ul>`
      },
      {
        q: `<p>A profile of your trace-driven core model shows 35% of run time in issue-queue wakeup and select, and 15% in cache tag lookup. Rewriting wakeup with AVX2 makes that code 6 times faster, and the tag lookup gets 3 times faster. What is the overall speedup, and what is the most the model could gain from speeding up these two parts alone?</p><div class="given"><p>Given:</p><ul><li>Original run time T, of which 0.35 T is wakeup and select and 0.15 T is tag lookup</li><li>Wakeup and select becomes 6 times faster, tag lookup 3 times faster</li><li>The rest of the run time is unchanged, and the two parts don't overlap in time</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Unchanged part.</strong> Whatever wasn't rewritten keeps its time.<div class="math chain"><span>\\(\\displaystyle T_{\\text{rest}} = T - 0.35\\,T - 0.15\\,T \\)</span><span>\\(\\displaystyle = 0.5\\,T \\)</span></div></li>
<li><strong>New run time.</strong> Each rewritten part shrinks by its own factor, and the parts add because they run one after another.<div class="math chain"><span>\\(\\displaystyle T' = 0.5\\,T + \\frac{0.35\\,T}{6} + \\frac{0.15\\,T}{3} \\)</span><span>\\(\\displaystyle = \\left(\\frac{60}{120} + \\frac{7}{120} + \\frac{6}{120}\\right) T \\)</span><span>\\(\\displaystyle = \\frac{73}{120}\\,T \\)</span></div></li>
<li><strong>Speedup.</strong> Old time over new time.<div class="math chain"><span>\\(\\displaystyle S = \\frac{T}{\\frac{73}{120}\\,T} \\)</span><span>\\(\\displaystyle = \\frac{120}{73} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1.64\\times} \\)</span></div></li>
<li><strong>Upper bound.</strong> Even if the two parts took no time at all, the unchanged 0.5 T would remain.<div class="math chain"><span>\\(\\displaystyle S_{\\max} = \\frac{T}{0.5\\,T} \\)</span><span>\\(\\displaystyle = \\mathbf{2\\times} \\)</span></div>The rewrite already captured most of what these two parts can give: going from 1.64 times to 2 times would need infinitely fast code. Further gains have to come from the other half of the run time, so profile again after the change, because the new profile will rank the functions differently.</li>
</ol>`
      }
    ]
  }
}
]);
