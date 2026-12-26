/* Page of the region C++ Dispatch, Runtime and Cost (cppr), registered with addPages().
   What Each Feature Costs: a cost model of C++ features on real cores, in
   the spirit of Agner Fog's C++ optimization manual. Each section measures
   one cost and links to the page that explains the mechanism.
   Measurements: Intel Core i7-8565U (Skylake-family core) under WSL2,
   g++ 15.2.0 -std=c++20 -O2, libstdc++ 15, glibc 2.43. Writing rules:
   tools/STYLE.md. */

addPages("cppr", [
{
  id: "cpp-cost",
  region: "cppr",
  title: "What Each Feature Costs",
  sections: [{ id: "method", label: "How the Numbers Were Measured" }, { id: "stack-heap", label: "Stack Versus Heap" }, { id: "dispatch", label: "Virtual Versus Template Dispatch" }, { id: "inline", label: "Inlining and What Blocks It" }, { id: "eh", label: "The Cost of Exceptions" }, { id: "containers", label: "Containers Compared" }, { id: "false-sharing", label: "False Sharing" }, { id: "branches", label: "Branch Mispredictions in Dispatch" }, { id: "summary", label: "The Cost Model on One Page" }],
  body: `
<p>The other pages of this region explain what each C++ feature turns into. This one puts a price on it. Each section measures one feature on a real machine, compares it with the cycle counts in Agner Fog's instruction tables and microarchitecture guide, and links to the page that explains the mechanism, so the explanation isn't repeated here. The question every section answers is the one a latency-sensitive code review asks: how many cycles does this line cost on the hot path, and what would it cost written the other way?</p>

<h3 id="sec-method">How the Numbers Were Measured</h3>
<p>A cost is only useful with the machine attached, because the same C++ costs a different number of cycles on a different core. All measurements on this page come from one setup:</p>
<div class="tbl"><table>
<thead><tr><th>Item</th><th>Value</th></tr></thead>
<tbody>
<tr><td>CPU (from <code>/proc/cpuinfo</code>)</td><td>Intel Core i7-8565U @ 1.80 GHz (Whiskey Lake, a Skylake-family core, so Agner Fog's Skylake tables apply), 4 cores, 8 threads, turbo up to 4.6 GHz</td></tr>
<tr><td>Caches</td><td>32 KiB L1D and 256 KiB L2 per core, 8 MiB shared L3, 64 B lines</td></tr>
<tr><td>OS</td><td>Linux 6.18 under WSL2 (a Hyper-V virtual machine on Windows 11)</td></tr>
<tr><td>Compiler and libraries</td><td>g++ 15.2.0, libstdc++ 15, glibc 2.43</td></tr>
<tr><td>Flags</td><td><code>-std=c++20 -O2</code>, sanitizers off, no <code>-march</code> (baseline x86-64)</td></tr>
<tr><td>Method</td><td>Best of 5 to 7 runs. Core cycles, instructions, branch misses and retired demand-load misses (<code>MEM_LOAD_RETIRED.L1_MISS</code> and <code>.L3_MISS</code>) are counted in user space with <code>perf_event_open</code> around the measured loop only.</td></tr>
</tbody>
</table></div>
<p>The laptop was shared with other work, so its clock moved between about 1.5 GHz and 3.7 GHz from run to run. That is why the tables give core cycles for loops limited by the core (cycles don't change with the clock) and nanoseconds for loops limited by DRAM (DRAM latency doesn't shrink when the core speeds up). Wall-clock results varied by up to 2 times between runs for the DRAM-bound rows. The counter ratios (instructions, misses and mispredicts per element) were stable to within a few percent, so read the ratios as exact and the times as ranges. Page faults are timed by wall clock, because the kernel's share of the work isn't in a user-space cycle count. To repeat any of this with the <code>perf</code> tool rather than in-process counters, see <a href="#/prof-stat/repeats">Repeats and Noise</a> and the <a href="#/r/prof">Profiling with Perf</a> region.</p>

<h3 id="sec-stack-heap">Stack Versus Heap</h3>
<p>A local array costs nothing to allocate. The compiler adds its size to the frame and the prologue's single <code>sub rsp</code> reserves it together with every other local, so there is no per-object work at all (see <a href="#/c-stack">The Call Stack and Stack Frames</a>). A heap object costs a trip through <code>operator new</code> into <code>malloc</code> and back through <code>free</code>, and each of those has to find a chunk of the right size, update the free lists, and check the chunk headers (the full path is on <a href="#/cpp-malloc/malloc-path">What malloc Searches</a> and <a href="#/cpp-malloc/free-path">What free Does</a>). The measurement isolates that difference: the same function fills and reads a 64 B buffer, once on the stack and once on the heap.</p>
<pre><code>__attribute__((noinline)) int on_stack(int seed) {
    char buf[64];                      <span class="cm">// part of the frame: no allocation work</span>
    std::memset(buf, seed, sizeof buf);
    keep(buf[0]);                      <span class="cm">// empty asm: stops the compiler deleting the buffer</span>
    return buf[seed &amp; 63];
}
__attribute__((noinline)) int on_heap(int seed) {
    char* buf = new char[64];          <span class="cm">// operator new[] -&gt; malloc(64): a tcache hit</span>
    std::memset(buf, seed, 64);
    keep(buf);
    int r = buf[seed &amp; 63];
    delete[] buf;                      <span class="cm">// operator delete[] -&gt; free: back into tcache</span>
    return r;
}</code></pre>
<div class="tbl"><table>
<thead><tr><th>Per call (64 B buffer)</th><th>Core cycles per call</th><th>What the cycles pay for</th></tr></thead>
<tbody>
<tr><td>Buffer on the stack</td><td>8 to 9</td><td>The call, the 64 B <code>memset</code> and the return</td></tr>
<tr><td><code>new char[64]</code> and <code>delete[]</code></td><td>41 to 47</td><td>The same, plus a tcache pop in <code>malloc</code> and a tcache push in <code>free</code>, through two levels of calls each</td></tr>
<tr><td><code>std::vector&lt;char&gt;(64)</code></td><td>40 to 45</td><td>The same allocation, plus zero-filling the 64 B the vector value-initializes</td></tr>
</tbody>
</table></div>
<p>So the cheapest possible heap allocation, a hit in the thread's tcache with the chunk already in L1, adds about 33 cycles per allocate-and-free pair over the stack. That is the floor. A miss in tcache falls through to the fastbins, the small bins and the unsorted bin, and an allocation from the top chunk can call <code>brk</code>, so the tail is hundreds of cycles to microseconds. The cost also isn't only the call: the heap block sits wherever <code>malloc</code> found a free chunk, while the stack buffer sits in the lines the function's frame already uses, which are almost always in L1.</p>
<p>The largest heap cost isn't <code>malloc</code> at all. Memory the kernel hands out with <code>brk</code> or <code>mmap</code> has no physical page behind it until the first write, and that write takes a page fault in which the kernel allocates a page, zeroes it, and maps it (<a href="#/demand-paging">Demand Paging and Copy-on-Write</a>). Timing one write per 4 KiB page over a fresh 512 MiB anonymous mapping:</p>
<div class="tbl"><table>
<thead><tr><th>One write per 4 KiB of a fresh 512 MiB mapping</th><th>Wall time per 4 KiB</th></tr></thead>
<tbody>
<tr><td>First touch, 4 KiB pages (<code>MADV_NOHUGEPAGE</code>)</td><td>1.9 µs (3.0 to 3.5 µs when the machine was busy)</td></tr>
<tr><td>First touch, transparent huge pages (<code>MADV_HUGEPAGE</code>)</td><td>0.51 µs, so about 262 µs for each 2 MiB fault</td></tr>
<tr><td>Second touch of the same pages (no fault)</td><td>17.5 ns</td></tr>
</tbody>
</table></div>
<p>A first touch costs about 100 times a second touch. The second touch isn't free either: at a 4 KiB stride every write misses the TLB and the cache, which is the 17.5 ns. A 2 MiB huge page takes one fault instead of 512, but that one fault zeroes 2 MiB, so the per-byte cost drops by about 4 times rather than 512 times, and the remaining cost is mostly the zeroing (<a href="#/tlb/huge-pages">Huge Pages</a>). The WSL2 virtual machine adds a hypervisor layer to every fault, so expect lower fault costs on bare-metal Linux, but the shape is the same everywhere: the first write to new memory is the most expensive memory access a program makes.</p>
<p>Three rules follow, and each is a way to move a cost from the hot path to startup. Size containers with <code>reserve</code> before the loop, so growth never reallocates on the hot path. Take allocations from a pool or arena carved out at startup (<a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a>). And touch every page of that memory once at startup, with a <code>memset</code>, <code>MAP_POPULATE</code>, or <code>mlock</code>, so no page fault lands in the middle of a trading decision.</p>

<h3 id="sec-dispatch">Virtual Versus Template Dispatch</h3>
<p>A virtual call is the only way to pick the function at run time from the object, and a template is the way to pick it at compile time from the type. <a href="#/cpp-dispatch/vtable">Vtables</a> and <a href="#/cpp-templates/templates">templates</a> explain each mechanism. Here is what they cost. The test calls <code>f</code> on 65,536 objects that are all the same type, so the virtual call is perfectly predicted and the comparison measures the call itself, not mispredicts. The test file also defines <code>D0</code>, <code>D2</code> and <code>D3</code>, the other three types of the dispatch test in <a href="#/cpp-cost/branches">Branch Mispredictions in Dispatch</a>. That matters: with <code>D1</code> as the only derived class, GCC 15 speculatively devirtualizes the loop instead, comparing the loaded slot with <code>&amp;D1::f</code> and running an inlined <code>lea</code> on a match, so the measurement would never execute the call.</p>
<pre><code>struct Base { virtual ~Base() = default; virtual unsigned f(unsigned x) const = 0; };
struct D0 : Base { unsigned f(unsigned x) const override { return x + 1; } };
struct D1 : Base { unsigned f(unsigned x) const override { return x * 3; } };
struct D2 : Base { unsigned f(unsigned x) const override { return x ^ 5; } };
struct D3 : Base { unsigned f(unsigned x) const override { return x - 7; } };
struct S1 { unsigned f(unsigned x) const { return x * 3; } };   <span class="cm">// same body, not virtual</span>

unsigned sum_virtual(Base* const* v, size_t n, unsigned s) {
    for (size_t i = 0; i &lt; n; ++i) s = v[i]-&gt;f(s);
    return s;
}
template &lt;class T&gt;
unsigned sum_template(const T* v, size_t n, unsigned s) {
    for (size_t i = 0; i &lt; n; ++i) s = v[i].f(s);
    return s;
}

<span class="cm">// sum_virtual loop, GCC 15 -O2: two dependent loads, then an indirect call</span>
.L171:
    mov  rdi, QWORD PTR [r12+rbx*8]     <span class="cm">// load the object pointer</span>
    add  rbx, 1
    mov  rax, QWORD PTR [rdi]           <span class="cm">// load the vptr</span>
    call [QWORD PTR 16[rax]]            <span class="cm">// slot 2 (after the two destructor slots)</span>
    mov  esi, eax
    cmp  rbp, rbx
    jne  .L171
<span class="cm">// sum_template&lt;S1&gt; loop: f is inlined, x * 3 becomes one lea</span>
    lea  eax, [rax+rax*2]</code></pre>
<div class="tbl"><table>
<thead><tr><th>65,536 calls, one type, 300 passes</th><th>Virtual call: cycles per element</th><th>Template (inlined): cycles per element</th></tr></thead>
<tbody>
<tr><td>Dependent: <code>s = f(s)</code></td><td>5.2</td><td>1.2</td></tr>
<tr><td>Independent: <code>out[i] = f(out[i])</code></td><td>5.2 (11 instructions per element)</td><td>1.4 (6 instructions per element)</td></tr>
</tbody>
</table></div>
<p>The virtual call executes a <code>call</code> through memory and a <code>ret</code> per element. Agner Fog's Skylake table lists <code>CALL m</code> as 3 fused µops with a reciprocal throughput of 3 cycles, and his microarchitecture guide measures Skylake at one taken branch per 1 to 2 cycles, and each element takes three taken branches here (the call, the return, and the loop branch). So about 5 cycles per element is the front end's branch throughput, not the loads. On Zen 4 the same table gives <code>CALL m</code> a reciprocal throughput of 2 cycles, so the gap there is smaller but still there.</p>
<p>The bigger cost is what the call hides. In the template version the compiler sees the body, so <code>x * 3</code> becomes one 1-cycle <code>lea</code> and the dependent loop runs at the <code>lea</code>'s latency (Agner lists a 2-component <code>lea</code> at 1 cycle on Skylake). In the virtual version the compiler can't see the body, so it must assume the callee clobbers every caller-saved register and reads and writes any memory. That is why the loop keeps its variables in callee-saved registers it has to push and pop, why it can't keep <code>out[i]</code> in a register across the call, and why it can never vectorize or fold the loop. When the body is a few instructions, the lost optimizations cost more than the call.</p>
<p>The compiler removes the virtual call when it can prove the dynamic type. Marking the class or the function <code>final</code> lets it call (and inline) the function directly through a <code>D1&amp;</code>. Without <code>final</code>, GCC often speculatively devirtualizes: it compares the vptr against the one vtable it expects and inlines that body behind the compare, keeping the indirect call as the fallback. A template has its own price: every type it is instantiated for gets its own copy of the code, so ten instantiations of a large function cost ten times the instruction-cache footprint (<a href="#/cpp-templates/templates">Templates</a>). On the hot path that trade is almost always worth it, and off the hot path a virtual call costs a few cycles nobody will measure.</p>

<h3 id="sec-inline">Inlining and What Blocks It</h3>
<p>The previous section showed that the call instruction is the smaller cost. Inlining matters because it is the optimization that enables the others: once the callee's body is in the caller, constant propagation, register allocation across the old call boundary, vectorization and dead-code elimination all apply to the combined code. So the useful question about a small hot function isn't "is it marked <code>inline</code>?" (that keyword only allows multiple definitions, see <a href="#/cpp-objects/mangle">Names: Mangling and Overloading</a>) but "did the compiler inline it, and if not, what stopped it?" One test file calls one function of each kind from <code>use()</code>, and <code>-fopt-info-inline-missed</code> prints GCC's reason for every call it didn't inline:</p>
<pre><code>int other_tu(int x);                                    <span class="cm">// defined in another .cpp</span>
static int small(int x) { return x * 3 + 1; }
__attribute__((noinline)) int pinned(int x) { return x * 3 + 1; }
int fact(int n) { return n &lt;= 1 ? 1 : n * fact(n - 1); }
int vsum(int n, ...);                                   <span class="cm">// uses va_start</span>
int catches(int x);                                     <span class="cm">// try { may_throw(x) } catch (...)</span>
int (*volatile fp)(int) = small;

$ g++ -std=c++20 -O2 -c -fopt-info-inline-missed inl.cpp
<span class="cm">// trimmed: locations, signatures and node ids removed</span>
missed: not inlinable: use -&gt; other_tu, function body not available
missed: not inlinable: use -&gt; pinned, function not inlinable
missed: not inlinable: use -&gt; vsum, function not inlinable
missed: Not inlining: recursive call.</code></pre>
<div class="tbl"><table>
<thead><tr><th>What the call looks like</th><th>Inlined at <code>-O2</code>?</th><th>Why, and the fix</th></tr></thead>
<tbody>
<tr><td>Small function in the same translation unit</td><td>Yes</td><td>The body is visible and below the size limits. With <code>-fno-inline</code> even this one becomes a <code>call</code>, which is how a debug-style build can be several times slower.</td></tr>
<tr><td>Function defined in another <code>.cpp</code></td><td>No without LTO, yes with <code>-flto</code></td><td>The compiler only sees a declaration, so there is nothing to inline. With <code>-flto</code> the linker rereads the compiler's IR and inlines across files: a test <code>main</code> that returns <code>other_tu(argc)</code> becomes one <code>lea eax,[rdi+rdi*4-0x2]</code> in <code>objdump -d</code> (<a href="#/comp-link/lto">Link-Time Optimization</a>). The other fix is to define the function in a header.</td></tr>
<tr><td>Exported function in code built with <code>-fPIC</code></td><td>No</td><td>A function exported from a shared library can be replaced at load time by another library's definition (symbol interposition), so GCC calls it through the PLT. <code>static</code>, hidden visibility or <code>-fno-semantic-interposition</code> removes the doubt, and the call then inlines to one <code>lea</code>.</td></tr>
<tr><td><code>__attribute__((noinline))</code></td><td>No</td><td>Asked for. Useful for keeping a cold path (logging, error handling) out of the hot function's instruction-cache footprint.</td></tr>
<tr><td>Call through a function pointer or a virtual function</td><td>No, unless the target is provable</td><td>The target is a run-time value. Constant propagation or devirtualization can turn it into a direct call first, which then inlines.</td></tr>
<tr><td>Recursion</td><td>Only the outer call</td><td>Inlining a recursive call would never end. GCC inlined <code>fact</code> into <code>use</code> once and turned the remaining recursion into a loop.</td></tr>
<tr><td>Variadic function using <code>va_start</code></td><td>No</td><td>GCC never inlines a function that calls <code>va_start</code>, because the argument save area belongs to a real frame. A variadic template expands at compile time and has no such problem.</td></tr>
<tr><td>Too large for the heuristics</td><td>No</td><td>GCC 15's limits at <code>-O2</code>: <code>early-inlining-insns</code> 6, <code>max-inline-insns-auto</code> 15 (functions not declared <code>inline</code>), <code>max-inline-insns-single</code> 70 (declared <code>inline</code>), and <code>inline-unit-growth</code> 40% for the whole file. Print them with <code>g++ -O2 -Q --help=params</code>. Moving the cold part into a <code>noinline</code> helper shrinks the function below the limit.</td></tr>
<tr><td>Function that throws or catches</td><td>Yes</td><td>Exceptions don't block inlining in GCC 15: <code>catches</code> and the <code>may_throw</code> it calls were both inlined into <code>use</code>, with the <code>throw</code> code moved to <code>.text.unlikely</code>. The unwind tables simply describe the merged function.</td></tr>
</tbody>
</table></div>
<p>To check a real hot function, compile its file with <code>-fopt-info-inline-missed</code> (or <code>-Rpass-missed=inline</code> with Clang) and look for the call in <code>g++ -O2 -S</code> output. Where inlining fits among the other optimizations, and what else limits the optimizer, is on <a href="#/comp-opt/limits">What Limits the Optimizer</a>.</p>

<h3 id="sec-eh">The Cost of Exceptions</h3>
<p>The Itanium ABI's "zero-cost" exceptions put the cost on the throw rather than on the normal path. The compiler emits no instructions to register a handler. Instead it writes tables (<code>.eh_frame</code> for how to unwind each function, <code>.gcc_except_table</code> for which code ranges have cleanups and handlers) that the unwinder reads only when something is thrown (<a href="#/cpp-exceptions/eh">Exceptions and Unwinding</a>, and <a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a> for the cleanups). The function that throws shows the split:</p>
<pre><code>int parse_throw(int x) {
    if (x &lt; 0) throw std::invalid_argument("negative");
    return x * 2;
}
<span class="cm">// GCC 15 -O2: the hot path is four instructions</span>
_Z11parse_throwi:
    endbr64
    test edi, edi
    js   .L10                  <span class="cm">// to parse_throw.cold in .text.unlikely</span>
    lea  eax, [rdi+rdi]
    ret
<span class="cm">// parse_throw.cold: __cxa_allocate_exception, the constructor, __cxa_throw</span></code></pre>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>Core cycles per call</th></tr></thead>
<tbody>
<tr><td>No-throw path, error reported by exception</td><td>4.4</td></tr>
<tr><td>No-throw path, error reported by a <code>bool</code> return and an <code>int*</code> out-parameter</td><td>8.5</td></tr>
<tr><td>Error path, error code</td><td>6.3</td></tr>
<tr><td>Throw and catch, thrower called directly inside the <code>try</code> (2 frames)</td><td>about 9,200 to 9,500</td></tr>
<tr><td>Throw and catch through 10 more frames, each with a local that has a destructor</td><td>about 37,000 to 38,600</td></tr>
<tr><td>Throw and catch through 100 more such frames</td><td>about 335,000 to 422,000</td></tr>
</tbody>
</table></div>
<p>On the normal path the exception version was faster here, because it returns the value in <code>eax</code> while the error-code version stores it through the out-parameter and the caller reloads it and tests a flag. A code that returns the value and the error together in registers (a small struct, or <code>std::expected</code>) would close that gap, so the fair summary is that the no-throw path costs nothing measurable either way. The tables and cold code do cost binary size: in this test's object file <code>.eh_frame</code> and <code>.gcc_except_table</code> came to 436 B for 2,302 B of code, about 19% on top.</p>
<p>The throw path is where the price is, and it follows from what the unwinder does. <code>__cxa_allocate_exception</code> calls <code>malloc</code> for the exception object. <code>_Unwind_RaiseException</code> then walks the stack twice. In the search phase it finds each return address's unwind entry (through <code>.eh_frame_hdr</code>'s sorted table), interprets that entry's CFI program to recover the caller's registers, and calls the personality routine, which decodes the call-site table to see whether this frame catches the type. When a handler is found, the cleanup phase walks the same frames again and jumps into each landing pad to run destructors, and each landing pad ends in <code>_Unwind_Resume</code>, which rebuilds the unwind context from its own frame and continues the cleanup phase from there. That is why each frame with a destructor added about 2,800 to 4,100 cycles here, and why a throw costs microseconds, not nanoseconds.</p>
<p>The rule follows from the numbers: an exception is the right tool only for errors much rarer than the throw cost divided by what the error check would cost per call. If a check costs 2 cycles per call and a throw costs 10,000 cycles, exceptions win when fewer than 1 call in 5,000 fails. For an order rejected 1 time in 20 they lose by about 250 times. That is why low-latency code reports expected failures (a rejected order, a full queue) in return values, keeps exceptions for broken invariants and startup failures, and why some codebases build with <code>-fno-exceptions</code>, which turns every <code>throw</code> into a compile error.</p>

<h3 id="sec-containers">Containers Compared</h3>
<p>The containers differ in what one element costs in memory and, more importantly, in how many cache lines and dependent loads it takes to reach the next one (<a href="#/cpp-containers/sizes">The Handle and the Heap</a>, <a href="#/cpp-nodes/nodes">List, Map and Set Nodes</a>, <a href="#/cpp-nodes/hash">unordered_map: Buckets and One List</a>). The benchmark holds 1,048,576 <code>int</code> keys, inserted in shuffled order, and either sums every element or looks up every key in shuffled order. The node sizes come from <code>static_assert</code>s on the libstdc++ node types and <code>malloc_usable_size</code>:</p>
<div class="tbl"><table>
<thead><tr><th>Container of 1,048,576 <code>int</code></th><th>Node size</th><th>Heap chunk per element</th><th>Total heap</th></tr></thead>
<tbody>
<tr><td><code>vector&lt;int&gt;</code></td><td>no nodes</td><td>4 B</td><td>4 MiB, fits in the 8 MiB L3</td></tr>
<tr><td><code>list&lt;int&gt;</code></td><td>24 B (two pointers, the <code>int</code>, padding)</td><td>32 B</td><td>32 MiB</td></tr>
<tr><td><code>map&lt;int,int&gt;</code></td><td>40 B (32 B tree header, 8 B pair)</td><td>48 B</td><td>48 MiB</td></tr>
<tr><td><code>unordered_map&lt;int,int&gt;</code></td><td>16 B (next pointer, 8 B pair, no stored hash)</td><td>32 B (the minimum chunk) plus 8 B per bucket</td><td>32 MiB of nodes plus 1,447,153 buckets × 8 B = about 11 MiB</td></tr>
</tbody>
</table></div>
<div class="tbl"><table>
<thead><tr><th>Sum every element</th><th>Time per element (ns)</th><th>Instructions per element</th><th>Branch mispredicts per element</th><th>L1 demand misses per element</th><th>L3 demand misses per element</th></tr></thead>
<tbody>
<tr><td><code>vector&lt;int&gt;</code></td><td>0.8 to 1.1</td><td>5</td><td>0</td><td>0.001</td><td>0.001</td></tr>
<tr><td><code>list&lt;int&gt;</code>, nodes in allocation order</td><td>4 to 7</td><td>5</td><td>0</td><td>0.01</td><td>0.006</td></tr>
<tr><td><code>list&lt;int&gt;</code>, nodes in shuffled order</td><td>140 to 210</td><td>5</td><td>0</td><td>0.61</td><td>0.61</td></tr>
<tr><td><code>map&lt;int,int&gt;</code></td><td>160 to 220</td><td>22.75</td><td>1.2</td><td>1.05</td><td>0.93</td></tr>
<tr><td><code>unordered_map&lt;int,int&gt;</code></td><td>52 to 60</td><td>5</td><td>0</td><td>0.31</td><td>0.21</td></tr>
</tbody>
</table></div>
<div class="tbl"><table>
<thead><tr><th>Look up every key, shuffled order</th><th>Time per lookup (ns)</th><th>Instructions per lookup</th><th>Branch mispredicts per lookup</th><th>L1 demand misses per lookup</th><th>L3 demand misses per lookup</th></tr></thead>
<tbody>
<tr><td>Binary search in a sorted <code>vector&lt;int&gt;</code></td><td>245 to 610</td><td>170</td><td>11.0</td><td>13 to 15</td><td>0.3 to 1.7</td></tr>
<tr><td><code>map::find</code></td><td>1,270 to 1,850</td><td>166</td><td>11.2</td><td>14 to 15</td><td>7.8 to 8.5</td></tr>
<tr><td><code>unordered_map::find</code></td><td>146 to 163</td><td>19</td><td>0</td><td>1.9 to 2.3</td><td>1.8 to 2.2</td></tr>
</tbody>
</table></div>
<p>Every traversal executes about the same 5 instructions per element (the <code>map</code> 23), so the 200-times spread is entirely memory. The vector streams: the hardware prefetcher sees the sequential addresses and has the lines in L1 before the loads ask, so there is almost no demand miss. A list whose nodes were allocated in order is a pointer chase, so each load must wait for the previous one, but the nodes happen to sit 32 B apart, so the prefetcher still covers them and each step costs a few nanoseconds of load latency. Shuffle the links and the same 5 instructions take 140 to 210 ns: each node is a fresh line at a random address, the next address is inside that line, and so the misses can't overlap. With 32 MiB of nodes spread over 8,192 pages, far more than the 1,536 entries of Skylake's second-level TLB, most steps also pay a page walk (<a href="#/tlb/reach">TLB Reach</a>). The list was built in order and then sorted by value, and sorting is all it takes to turn a 5 ns list into a 200 ns one, which is the real argument against node containers: their speed depends on allocation history you don't control.</p>
<p>The <code>map</code> traversal adds about one mispredicted branch per element, because finding the in-order successor goes up or down the tree depending on the shape, which is data. The <code>unordered_map</code> walks its single node list. libstdc++ puts a node that starts a new bucket at the front of that list (<code>_M_insert_bucket_begin</code> in <code>bits/hashtable.h</code>), so the list order is roughly reverse insertion order, and with nodes allocated in insertion order the walk is roughly sequential in memory, hence only 0.21 L3 misses per element.</p>
<p>Lookups separate the containers further. A binary search over 1,048,576 keys takes 20 comparisons, and about half of them mispredict (11 per lookup at 15 to 20 cycles each on Skylake), while the 4 MiB array mostly stays in L3. A <code>map::find</code> has the same 11 mispredicts plus about 8 dependent DRAM misses, one per tree level below what fits in the caches, which is why it is the slowest by far. An <code>unordered_map::find</code> loads the bucket slot, which in libstdc++ points at the node <em>before</em> the bucket's first node (<code>_M_find_before_node</code> in <code>bits/hashtable.h</code>), then that node's next pointer, then the node: three dependent loads. Here the previous node was usually allocated right next to the target, so in practice it cost about two misses, with no mispredicts, and because one lookup doesn't depend on the previous one, the out-of-order core overlaps the misses of several lookups. For a container that is read far more often than it is changed, a sorted vector or an open-addressing hash table with the keys inline beats every node-based container.</p>

<h3 id="sec-false-sharing">False Sharing</h3>
<p>Coherence works on whole cache lines, 64 B on every current x86 and most Arm server cores. Two threads that write different variables in the same line are, as far as the hardware is concerned, writing the same thing: each write needs the line in Modified state in the writer's cache, so the line moves between the two cores on every write (<a href="#/mesi">Cache Coherence and MESI</a>, <a href="#/false-sharing">False Sharing and Cache-Line Isolation</a>). C++17 names the line size as <code>std::hardware_destructive_interference_size</code>, and GCC 15 sets it to 64 B on x86-64:</p>
<pre><code>struct Packed { std::atomic&lt;long&gt; a{0}; std::atomic&lt;long&gt; b{0}; };              <span class="cm">// 16 B: one line</span>
struct Padded { alignas(64) std::atomic&lt;long&gt; a{0}; alignas(64) std::atomic&lt;long&gt; b{0}; };
static_assert(sizeof(Packed) == 16 &amp;&amp; sizeof(Padded) == 128);
static_assert(offsetof(Padded, b) == 64);   <span class="cm">// b starts its own line</span>
static_assert(std::hardware_destructive_interference_size == 64);
<span class="cm">// thread 1: s.a.fetch_add(1, relaxed)    thread 2: s.b.fetch_add(1, relaxed)</span></code></pre>
<p>GCC warns (<code>-Winterference-size</code>) when that constant is used in a header, because its value can change with <code>-mtune</code>, and a struct layout that changes with a tuning flag breaks the ABI between files built differently. Code that crosses a library boundary should define its own <code>constexpr</code> 64. Some libraries pad to 128 B instead, because Intel's L2 spatial prefetcher fetches lines in aligned pairs, so a write to the neighbouring line of a pair can still pull the line away.</p>
<div class="tbl"><table>
<thead><tr><th>50,000,000 increments per thread, threads on two physical cores</th><th>Wall time per increment (ns)</th></tr></thead>
<tbody>
<tr><td>One thread, <code>lock add</code> (<code>fetch_add</code>, relaxed)</td><td>5.8 to 7.8</td></tr>
<tr><td>Two threads, both counters in one line, <code>lock add</code></td><td>24 to 27</td></tr>
<tr><td>Two threads, counters 64 B apart, <code>lock add</code></td><td>7.1 to 8.1</td></tr>
<tr><td>Two threads, one line, plain <code>volatile</code> load and store</td><td>2.6</td></tr>
<tr><td>Two threads, 64 B apart, plain <code>volatile</code> load and store</td><td>1.8 to 2.2</td></tr>
</tbody>
</table></div>
<p>The single-thread <code>lock add</code> matches Agner Fog's Skylake table, which lists <code>LOCK ADD m,r</code> at a reciprocal throughput of 18 cycles (his Zen 4 table gives a latency of about 8 cycles and no throughput figure): a locked read-modify-write drains the store buffer and holds the line for its whole duration. Padding restores that speed for two threads. Sharing the line makes each increment about 3.5 times slower, because a locked instruction must own the line when it executes, so every increment waits for the line to come back from the other core.</p>
<p>The plain stores suffer much less, only 1.2 to 1.5 times, and the reason is the store buffer. A plain store retires into the store buffer without owning the line, the thread's own next load reads the value back from the store buffer, and only the commit to L1 needs ownership. While a core owns the line it commits a run of buffered stores at once, so one transfer of the line serves many increments. Atomics and loads that must see the other core's data have no such buffer to hide in, which is why real false sharing shows up worst on shared atomic counters, locks and queue indexes. The fix is the one in the code: give each thread's hot data its own line, with <code>alignas(64)</code> on the member or on a per-thread struct.</p>

<h3 id="sec-branches">Branch Mispredictions in Dispatch</h3>
<p>A virtual call is an indirect branch, and the predictor guesses its target from the branch's address and the recent path (<a href="#/fe-indirect/indirect">Indirect Branches</a>). If the objects come in random type order, no history predicts the next type, and every wrong guess flushes the pipeline (<a href="#/fe-mispredict/anatomy">Where the Penalty Comes From</a>). A <code>switch</code> on a type tag doesn't escape this: it becomes either a jump table, which is one indirect branch just like the virtual call, or a chain of conditional branches. For four cases GCC 15 chose the chain, with a <code>cmov</code> merging two of them:</p>
<pre><code>struct Tagged { int tag; };
unsigned sum_switch(const Tagged* v, size_t n, unsigned s) {
    for (size_t i = 0; i &lt; n; ++i) {
        switch (v[i].tag) {
            case 0: s = s + 1; break;
            case 1: s = s * 3; break;
            case 2: s = s ^ 5; break;
            default: s = s - 7; break;
        }
    }
    return s;
}
<span class="cm">// GCC 15 -O2, the dispatch part of the loop</span>
.L164:
    mov   edx, DWORD PTR [rdi]
    cmp   edx, 1
    je    .L160               <span class="cm">// case 1</span>
    cmp   edx, 2
    jne   .L168               <span class="cm">// cases 0 and 3 go to .L168</span>
    ...                       <span class="cm">// case 2: xor eax, 5</span>
.L168:
    lea   esi, 1[rax]         <span class="cm">// case 0 result</span>
    sub   eax, 7              <span class="cm">// case 3 result</span>
    test  edx, edx
    cmove eax, esi            <span class="cm">// pick one without a branch</span></code></pre>
<p>The test runs both forms over the same 65,536 objects of 4 types, stored contiguously so the memory behaves identically, once in random type order and once sorted by type:</p>
<div class="tbl"><table>
<thead><tr><th>65,536 objects, 4 types</th><th>Virtual call: cycles per element</th><th>Virtual call: mispredicts per element</th><th><code>switch</code>: cycles per element</th><th><code>switch</code>: mispredicts per element</th></tr></thead>
<tbody>
<tr><td>Random type order</td><td>25.8</td><td>0.77</td><td>19.3</td><td>0.59</td></tr>
<tr><td>Sorted by type</td><td>5.2</td><td>0.005</td><td>4.2</td><td>0</td></tr>
</tbody>
</table></div>
<p>The mispredict counts follow from the probabilities. The virtual call is one indirect branch with four equally likely targets, so the best any predictor can do on random data is to be right 1 time in 4, which leaves 0.75 mispredicts per call, and 0.77 were measured. The <code>switch</code> splits the choice into two conditional branches with skewed odds, and the <code>cmov</code> takes one decision off the branch predictor entirely, which is why it mispredicts less. Dividing the extra cycles by the extra mispredicts gives the effective cost of one mispredict here:</p>
<div class="math chain"><span>\\(\\displaystyle \\frac{25.8\\ \\text{cycles} - 5.2\\ \\text{cycles}}{0.77\\ \\text{mispredicts}} \\)</span><span>\\(\\displaystyle \\approx 27\\ \\text{cycles per mispredict} \\)</span></div>
<p>That is above the 15 to 20 cycles Agner Fog measured for the Skylake pipeline refill, because the effective cost also includes the work that was in flight behind the branch and has to be redone. Zen 4's refill is 15 to 18 cycles by the same guide, so the picture is the same there. Sorting the objects by type makes both forms almost free, since the predictor then sees long runs of one target, and that is the practical fix: keep objects of each type in their own array (or sort a batch by type) and call each type's function in a loop, which also lets the compiler inline it. If the order really is random, <code>std::variant</code> with <code>std::visit</code> (<a href="#/cpp-templates/variant">std::variant</a>) costs the same as the <code>switch</code>, not less, because it compiles to the same kind of jump table or branch chain.</p>

<h3 id="sec-summary">The Cost Model on One Page</h3>
<div class="tbl"><table>
<thead><tr><th>Feature</th><th>Cost on the hot path (Skylake-family core, this page's measurements)</th><th>When it matters, and the fix</th></tr></thead>
<tbody>
<tr><td>Stack object</td><td>0 cycles to allocate</td><td>Never. Prefer it for anything bounded and short-lived.</td></tr>
<tr><td><code>new</code> and <code>delete</code> (tcache hit)</td><td>about 33 cycles per pair, more on a miss</td><td>Per message or per order. Use pools, arenas and <code>reserve</code>.</td></tr>
<tr><td>First touch of new memory</td><td>about 2 µs per 4 KiB page under WSL2</td><td>Any fresh buffer. Pre-touch at startup.</td></tr>
<tr><td>Predicted virtual call</td><td>about 4 cycles more than inlined code, plus the optimizations it blocks</td><td>Small bodies in tight loops. Use templates or <code>final</code>.</td></tr>
<tr><td>Mispredicted dispatch</td><td>about 27 cycles each, 0.75 per call for 4 random types</td><td>Random type order. Sort or split by type.</td></tr>
<tr><td>Exceptions</td><td>0 on the normal path, about 9,000 cycles per throw plus about 2,800 to 4,100 per frame with a destructor</td><td>Errors that aren't rare. Return a code instead.</td></tr>
<tr><td>Node containers</td><td>up to 1 DRAM miss per element, 8 per <code>map</code> lookup at 1,048,576 keys</td><td>Large or shuffled data. Use vectors and flat hash tables.</td></tr>
<tr><td>False sharing on atomics</td><td>about 3.5 times slower per atomic increment</td><td>Per-thread counters and queue indexes. Use <code>alignas(64)</code>.</td></tr>
</tbody>
</table></div>
<p class="refs">References: Agner Fog, Optimizing Software in C++ (sections on virtual member functions, exception handling, dynamic memory allocation and container classes) · Agner Fog, Instruction Tables (Intel Skylake and AMD Zen 4 tables, 2025-09-20 edition) · Agner Fog, The Microarchitecture of Intel, AMD and VIA CPUs (sections 3.8 and 3.13 on branch prediction) · Itanium C++ ABI, exception handling and the base ABI for unwinding · libstdc++ 15 sources (<code>bits/hashtable.h</code>, <code>bits/stl_list.h</code>, <code>bits/stl_tree.h</code>) · glibc 2.43 <code>malloc/malloc.c</code> · Intel 64 and IA-32 Architectures Optimization Reference Manual (L2 spatial prefetcher) · Measurements: Intel Core i7-8565U under WSL2 (Linux 6.18), g++ 15.2.0 <code>-std=c++20 -O2</code>, libstdc++ 15, glibc 2.43, counters read with <code>perf_event_open</code> · GCC 15.2 sources <code>libgcc/unwind.inc</code> (<code>_Unwind_RaiseException</code>, <code>_Unwind_Resume</code>) and <code>libstdc++-v3/libsupc++/eh_alloc.cc</code> (<code>__cxa_allocate_exception</code>)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A market-data handler allocates every decoded message with <code>new</code> and frees it after publishing. How much of one core does the allocator take, and how much does a pool save?</p><p>Given:</p><ul><li>Core: AMD Zen 4 at 5.0 GHz, one handler thread pinned to it.</li><li>Message rate at the market open: 4,000,000 messages/s.</li><li>A <code>new</code> and <code>delete</code> pair that hits tcache costs 60 cycles.</li><li>1 message in 500 misses tcache, and that pair costs 2,500 cycles instead of 60 cycles.</li><li>A preallocated free-list pool costs 6 cycles per allocate and free pair and never misses.</li></ul>`,
        a: `<ol class="steps"><li><strong>Average cycles per pair with malloc.</strong> Weight the two costs by how often each happens: 499 of every 500 pairs hit tcache, 1 of every 500 misses.<div class="math chain"><span>\\(\\displaystyle c = \\frac{499}{500} \\times 60\\ \\text{cycles} + \\frac{1}{500} \\times 2500\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 59.88\\ \\text{cycles} + 5\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 64.88\\ \\text{cycles} \\)</span></div></li><li><strong>Share of the core.</strong> Multiply by the message rate to get cycles per second, then divide by the clock.<div class="math chain"><span>\\(\\displaystyle u_{\\text{malloc}} = \\frac{4\\times 10^{6}\\ \\text{msg/s} \\times 64.88\\ \\text{cycles/msg}}{5.0\\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle = \\frac{2.5952\\times 10^{8}\\ \\text{cycles/s}}{5.0\\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{5.2\\%} \\)</span></div></li><li><strong>With the pool.</strong> Same rate, 6 cycles per pair.<div class="math chain"><span>\\(\\displaystyle u_{\\text{pool}} = \\frac{4\\times 10^{6}\\ \\text{msg/s} \\times 6\\ \\text{cycles/msg}}{5.0\\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.48\\%} \\)</span></div></li><li><strong>What the average hides.</strong> The pool saves about 4.7% of the core on average, but the bigger win is the tail. Convert one slow pair to time, and count how many messages per second hit it.<div class="math chain"><span>\\(\\displaystyle t_{\\text{slow}} = \\frac{2500\\ \\text{cycles}}{5.0\\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle = \\mathbf{500}\\ \\textbf{ns} \\)</span></div><div class="math chain"><span>\\(\\displaystyle r_{\\text{slow}} = \\frac{4\\times 10^{6}\\ \\text{msg/s}}{500\\ \\text{msg/slow pair}} \\)</span><span>\\(\\displaystyle = \\mathbf{8000}\\ \\textbf{slow pairs/s} \\)</span></div>So 8,000 messages every second each wait an extra 500 ns. The pool removes that tail entirely, because it never falls back to the allocator's slow path.</li></ol>`
      },
      {
        q: `<p>An order router calls a virtual <code>handle()</code> on each incoming order, and the order types arrive in random order. How many cycles per order do mispredicts add, and what does batching by type save?</p><p>Given:</p><ul><li>Core: Intel Golden Cove (Sapphire Rapids) at 3.8 GHz.</li><li>5 order types, equally likely, arriving in random order with no pattern.</li><li>The indirect predictor can do no better than always guessing one target per call site.</li><li>Effective cost per mispredict, including lost work: 22 cycles.</li><li>Rate: 15,000,000 orders/s on one core.</li><li>Batching orders by type before dispatch leaves 0.01 mispredicts per order.</li></ul>`,
        a: `<ol class="steps"><li><strong>Mispredict rate.</strong> With 5 equally likely types and no pattern, the best guess is right 1 time in 5, so the call mispredicts the other 4 times in 5.<div class="math chain"><span>\\(\\displaystyle m = 1 - \\frac{1}{5} \\)</span><span>\\(\\displaystyle = 0.8\\ \\text{mispredicts per order} \\)</span></div></li><li><strong>Cycles per order.</strong> Multiply by the cost of one mispredict.<div class="math chain"><span>\\(\\displaystyle c = \\frac{0.8\\ \\text{mispredicts}}{1\\ \\text{order}} \\times \\frac{22\\ \\text{cycles}}{1\\ \\text{mispredict}} \\)</span><span>\\(\\displaystyle = \\mathbf{17.6}\\ \\textbf{cycles per order} \\)</span></div></li><li><strong>Share of the core.</strong> Multiply by the order rate and divide by the clock.<div class="math chain"><span>\\(\\displaystyle u = \\frac{15{,}000{,}000\\ \\text{orders/s} \\times 17.6\\ \\text{cycles/order}}{3.8\\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{6.9\\%} \\)</span></div></li><li><strong>After batching.</strong> The same chain with 0.01 mispredicts per order.<div class="math chain"><span>\\(\\displaystyle c_{\\text{batched}} = \\frac{0.01\\ \\text{mispredicts}}{1\\ \\text{order}} \\times \\frac{22\\ \\text{cycles}}{1\\ \\text{mispredict}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.22}\\ \\textbf{cycles per order} \\)</span></div>Batching saves about 17.4 cycles per order. The price is latency: an order waits until its batch is dispatched, so batching only helps where that wait is acceptable, such as risk checks on a drop copy, not the order's own path to the exchange.</li></ol>`
      },
      {
        q: `<p>A pricing library reports a bad input by throwing. At what failure rate does that cost more than checking a return code?</p><p>Given:</p><ul><li>Core: AMD Zen 4.</li><li>One throw and catch across 4 frames, including the destructors run on the way: 14,000 cycles.</li><li>Checking a returned error code costs 1.5 cycles per call on the success path and nothing extra on the failure path.</li><li>The exception version costs 0 extra cycles per call on the success path.</li><li>Failure rate of inputs from one venue: 1 call in 2,000.</li></ul>`,
        a: `<ol class="steps"><li><strong>Cost per call with exceptions.</strong> Only failing calls pay, so the average is the failure rate times the throw cost.<div class="math chain"><span>\\(\\displaystyle c_{\\text{exc}} = \\frac{1}{2000} \\times 14{,}000\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 7\\ \\text{cycles per call} \\)</span></div></li><li><strong>Cost per call with error codes.</strong> Every successful call pays the check. The successful share is 1999 / 2000.<div class="math chain"><span>\\(\\displaystyle c_{\\text{code}} = \\frac{1999}{2000} \\times 1.5\\ \\text{cycles} \\)</span><span>\\(\\displaystyle \\approx 1.5\\ \\text{cycles per call} \\)</span></div>At this venue's failure rate, exceptions cost about 4.7 times more.</li><li><strong>Break-even rate.</strong> Set the two costs equal, with failure rate p, and solve for p exactly.<div class="math chain"><span>\\(\\displaystyle p \\times 14{,}000\\ \\text{cycles} = (1 - p) \\times 1.5\\ \\text{cycles} \\)</span><span>\\(\\displaystyle p = \\frac{1.5\\ \\text{cycles}}{14{,}001.5\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1\\ \\textbf{in}\\ 9{,}334} \\)</span></div></li><li><strong>Conclusion.</strong> Exceptions win only when fewer than about 1 call in 9,334 fails. Bad input from a venue is an expected event at 1 in 2,000, so it belongs in a return value, and exceptions stay for failures that should never happen in normal operation. The averages also hide the tail: each throw is a 14,000-cycle stall on the call that hit it.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague replaces a <code>std::map&lt;uint64_t, Order*&gt;</code> order book index with a <code>std::unordered_map</code> and lookups get 8 times faster. Explain the difference in terms of cache misses and branch mispredictions, and say when a sorted <code>std::vector</code> would beat both.</p><p>Given:</p><ul><li>4,000,000 live orders, looked up by order id in effectively random order.</li><li>Cores: Intel Sapphire Rapids (Golden Cove), 2 MiB L2 per core and 1.875 MiB of shared L3 per core.</li><li>Assume libstdc++ containers and the default allocator.</li></ul>`,
        a: `<p>A <code>map</code> is a red-black tree of separately allocated nodes. A lookup in 4,000,000 keys walks about log2 of 4,000,000, about 22 levels, and each level is a load whose address comes from the previous load, so the misses can't overlap. The top levels stay cached because every lookup touches them, but the lower levels are spread over about 256 MB of nodes (a 48 B node in a 64 B heap chunk each), so only the top levels stay in cache. Assume the core can use its 2 MiB of L2 plus its 1.875 MiB share of L3, 3.875 MiB in all. That holds 3.875 MiB / 64 B ≈ 63,000 node chunks, and a full tree's top 15 levels hold 2<sup>15</sup> − 1 = 32,767 nodes while 16 levels would need 65,535, so about 15 levels stay cached and the remaining 22 − 15 = 7 levels are each a dependent DRAM miss. Each level also has a compare-and-branch on the key whose direction is effectively random, so about half of the roughly 22 branches mispredict.</p><p>An <code>unordered_map</code> hashes the key, loads the bucket slot (one likely miss), then the previous node in the list that the slot points to (libstdc++ buckets point at the node before the bucket's first node, a second likely miss), then the node itself (a third). That is two or three dependent misses, no data-dependent branches to mispredict when the bucket holds one node, and, because one lookup's address doesn't depend on the previous lookup, the out-of-order core overlaps the misses of several lookups. Two or three overlapped misses against about seven serialized misses plus a dozen mispredicts explains the 8 times.</p><p>A sorted <code>vector</code> of (id, pointer) pairs is 16 B × 4,000,000 = 64 MB, still larger than the caches, so a binary search still takes about 22 dependent steps with half of them mispredicted. It would beat both only when the data fits in cache, when lookups are made in sorted order (so successive searches touch the same lines), or when the work is scans rather than point lookups. For random point lookups at this size the better improvement is an open-addressing hash table that stores the key and the pointer in the slot itself, so a lookup is one miss instead of two or three.</p>`
      },
      {
        q: `<p>A hot function in <code>book.cpp</code> calls a 3-line accessor defined in <code>order.cpp</code>, and <code>perf</code> shows the call in the profile. List what can stop the compiler from inlining a call like this, and how you would confirm which one applies.</p><p>Given:</p><ul><li>Built with GCC at <code>-O2</code> into a shared library with <code>-fPIC</code>, no LTO.</li><li>The accessor is an ordinary non-<code>static</code>, non-<code>inline</code> function with default visibility.</li></ul>`,
        a: `<p>Two blockers apply here, and others could.</p><ul><li><strong>The body isn't visible.</strong> <code>book.cpp</code> sees only the declaration, and without LTO each file is compiled on its own, so there is nothing to inline. Moving the definition into the header (as an <code>inline</code> function) or building with <code>-flto</code> fixes it, because LTO keeps the compiler's IR in the object files and runs the inliner at link time.</li><li><strong>Symbol interposition.</strong> Even with the body visible, an exported function in a <code>-fPIC</code> library can be replaced at load time by another definition of the same symbol (for example through <code>LD_PRELOAD</code>), so GCC must call it through the PLT rather than inline it. <code>-fno-semantic-interposition</code>, hidden visibility, or making it <code>inline</code> removes the doubt.</li><li><strong>Other blockers to rule out:</strong> an indirect call (through a function pointer or a virtual function the compiler can't devirtualize), a <code>noinline</code> attribute, recursion, a variadic function using <code>va_start</code>, a function too large for the <code>max-inline-insns</code> limits, or <code>-fno-inline</code> in the build flags.</li></ul><p>To confirm, compile <code>book.cpp</code> with <code>-fopt-info-inline-missed</code>, which prints the reason for each call it didn't inline ("function body not available", "function not inlinable", a size limit). Then check the result in <code>objdump -d</code> or <code>g++ -O2 -S</code>: the call should be gone, and its 3 lines should appear in the caller.</p>`
      },
      {
        q: `<p>A 16-thread matching engine keeps per-thread statistics in <code>std::atomic&lt;uint64_t&gt; counts[16]</code>, with thread <code>i</code> incrementing <code>counts[i]</code> with <code>fetch_add</code>. Throughput stops scaling past 2 threads. What is happening, and what layout fixes it?</p><p>Given:</p><ul><li>Cores: Intel Ice Lake server, 64 B cache lines, L2 spatial prefetcher that fetches 128 B aligned line pairs.</li><li><code>counts</code> is 64 B aligned.</li><li>Each thread increments its counter once per order.</li></ul>`,
        a: `<p>The 16 counters are 16 × 8 B = 128 B, so they fill exactly two 64 B lines, with 8 threads' counters in each line. A <code>fetch_add</code> is a <code>lock</code>-prefixed read-modify-write, and it can only execute while its core holds the line in Modified state. With 8 threads writing the same line, every increment must first pull the line away from whichever core wrote it last, so the increments of those 8 threads are serialized through cache-to-cache transfers that each cost tens of nanoseconds. The threads share no data logically, but the hardware sees one shared line, which is false sharing. Threads 0 to 7 share line 0, so the second thread already contends with the first. From then on each line can be owned by one core at a time, so the total increment rate is capped by how fast the line moves between cores, not by the thread count. Only threads 8 to 15 open the second line, which adds at most one more line's worth of throughput.</p><p>The fix is to give each thread its own line: <code>struct alignas(64) PerThread { std::atomic&lt;uint64_t&gt; count; };</code> and an array of 16 of them, which is 16 × 64 B = 1 KiB. Because the spatial prefetcher pulls lines in 128 B pairs, a write to the neighbouring line of a pair can still cause traffic, so the safer choice on Intel is <code>alignas(128)</code>, 2 KiB in total. Since each counter now has a single writer, the <code>lock</code> prefix isn't needed either: a relaxed load and store (or a plain counter read with an atomic load by the stats reader) does the job without draining the store buffer.</p>`
      },
      {
        q: `<p>Estimate the time of one <code>std::map::find</code> and one <code>std::unordered_map::find</code> on a large table, and say which effect dominates each.</p><p>Given:</p><ul><li>16,777,216 keys, looked up in random order.</li><li>Tree depth to reach a key: 24 levels, of which the top 14 stay in cache at 4 ns per level, and the remaining 10 each miss to DRAM at 90 ns per level, one after another.</li><li>Half of the 24 key-compare branches mispredict, at 5 ns per mispredict.</li><li><code>unordered_map</code>: two dependent DRAM misses (bucket slot, then node) at 90 ns per miss, no mispredicts.</li><li>Assume no overlap between consecutive lookups for the <code>map</code>, and that 4 <code>unordered_map</code> lookups overlap fully in the out-of-order window.</li></ul>`,
        a: `<ol class="steps"><li><strong>Map memory time.</strong> The cached levels and the DRAM levels add, because each level's address comes from the previous load.<div class="math chain"><span>\\(\\displaystyle t_{\\text{cache}} = 14\\ \\text{levels} \\times \\frac{4\\ \\text{ns}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = 56\\ \\text{ns} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t_{\\text{DRAM}} = 10\\ \\text{levels} \\times \\frac{90\\ \\text{ns}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = 900\\ \\text{ns} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t_{\\text{mem}} = 56\\ \\text{ns} + 900\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 956\\ \\text{ns} \\)</span></div></li><li><strong>Map mispredict time.</strong> Half of 24 branches mispredict.<div class="math chain"><span>\\(\\displaystyle m = 24\\ \\text{branches} \\times \\frac{1\\ \\text{mispredict}}{2\\ \\text{branches}} \\)</span><span>\\(\\displaystyle = 12\\ \\text{mispredicts} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t_{\\text{br}} = 12\\ \\text{mispredicts} \\times \\frac{5\\ \\text{ns}}{1\\ \\text{mispredict}} \\)</span><span>\\(\\displaystyle = 60\\ \\text{ns} \\)</span></div></li><li><strong>Map total.</strong><div class="math chain"><span>\\(\\displaystyle t_{\\text{map}} = 956\\ \\text{ns} + 60\\ \\text{ns} \\)</span><span>\\(\\displaystyle = \\mathbf{1016}\\ \\textbf{ns} \\)</span></div>The serialized DRAM misses dominate: 900 ns of the 1016 ns.</li><li><strong>Hash lookup latency.</strong> Two dependent misses.<div class="math chain"><span>\\(\\displaystyle t_{\\text{hash}} = 2\\ \\text{misses} \\times \\frac{90\\ \\text{ns}}{1\\ \\text{miss}} \\)</span><span>\\(\\displaystyle = \\mathbf{180}\\ \\textbf{ns} \\)</span></div></li><li><strong>Hash throughput.</strong> With 4 lookups overlapping, the average time per lookup in a stream is the latency divided by 4.<div class="math chain"><span>\\(\\displaystyle \\bar{t}_{\\text{hash}} = \\frac{180\\ \\text{ns}}{4\\ \\text{lookups}} \\)</span><span>\\(\\displaystyle = \\mathbf{45}\\ \\textbf{ns per lookup} \\)</span></div>For the hash table, memory-level parallelism dominates: one lookup still takes 180 ns, but a stream of independent lookups averages 45 ns.</li><li><strong>Speedup of a stream.</strong> Divide the two per-lookup times.<div class="math chain"><span>\\(\\displaystyle \\frac{t_{\\text{map}}}{\\bar{t}_{\\text{hash}}} = \\frac{1016\\ \\text{ns}}{45\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{22.6} \\)</span></div>A <code>map</code> gains little from the same overlap, because its 10 misses per lookup must happen one after another.</li></ol>`
      }
    ]
  }
}
]);
