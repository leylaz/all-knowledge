/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Runtime Machinery: exceptions and unwinding, static and thread-local
   initialization, RTTI and dynamic_cast, rules that differ from C, atomics.
   Sizes, layouts and assembly are for GCC 15.2, libstdc++ 15 and glibc 2.43 on
   x86-64 Linux (Itanium C++ ABI), checked in WSL Ubuntu. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-runtime",
  region: "cpph",
  title: "Runtime Machinery",
  sections: [
    { id: "eh", label: "How Exceptions Unwind the Stack" },
    { id: "eh-cost", label: "What a Throw Costs and What noexcept Removes" },
    { id: "static", label: "Function-Local Statics and Guard Variables" },
    { id: "init-order", label: "Global Initialization Order Across Files" },
    { id: "tls", label: "Thread-Local Storage" },
    { id: "rtti", label: "RTTI and dynamic_cast" },
    { id: "vs-c", label: "Rules That Differ from C" },
    { id: "atomic", label: "Atomics Down to x86 Instructions" }
  ],
  body: `
<p>Some C++ features need code that the compiler doesn't write inline at the point of use: support routines in <code>libstdc++</code> and <code>libgcc</code>, tables in the binary, and per-thread data. This page covers exceptions, the initialization of statics and thread-locals, run-time type information, and atomics, each down to the instructions and library calls. Allocation with <code>new</code> and <code>delete</code>, down to glibc's <code>malloc</code>, has its own page, <a href="#/cpp-heap">Heap Allocation from new to the Kernel</a>. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed), and all timings are from an Intel Core i7-8565U (Whiskey Lake, a Skylake-family core) under WSL 2.</p>

<h3 id="sec-eh">How Exceptions Unwind the Stack</h3>
<p>An error detected deep in a call chain often can only be handled many frames up, and every frame in between may own resources whose destructors must run. In C you thread an error code back through every return and write the cleanup by hand at each level, which costs a compare and branch on every call even when nothing fails. GCC's exceptions are designed so the path that doesn't throw runs no extra instructions at all. Everything needed to unwind is moved into read-only tables, and the work is paid only when something is thrown. This is the "zero-cost" (more precisely, table-based) model of the Itanium C++ ABI.</p>
<p><strong>The throw.</strong> <code>throw code;</code> allocates the exception object, fills it, and hands it to the runtime:</p>
<pre><code>void fail(int code) { throw code; }
    mov  ebx, edi
    mov  edi, 4                          <span class="cm">// sizeof(int)</span>
    call __cxa_allocate_exception@PLT    <span class="cm">// heap memory for the exception object</span>
    xor  edx, edx                        <span class="cm">// destructor: none for int</span>
    lea  rsi, _ZTIi[rip]                 <span class="cm">// type_info for int, for matching catch clauses</span>
    mov  DWORD PTR [rax], ebx            <span class="cm">// copy the value in</span>
    mov  rdi, rax
    call __cxa_throw@PLT                 <span class="cm">// never returns</span></code></pre>
<p><code>__cxa_allocate_exception</code> allocates the object plus a header the runtime uses for bookkeeping with <code>malloc</code>, and falls back to a small emergency pool when <code>malloc</code> fails, so that <code>std::bad_alloc</code> itself can still be thrown. The object can't live on the stack, because the stack frames are about to be torn down while it's still in flight.</p>
<p><strong>The tables.</strong> Two sections describe how to unwind every function:</p>
<ul>
<li><code>.eh_frame</code> holds the call frame information that GCC writes from its <code>.cfi_*</code> directives: for every instruction address, where the return address is and how to restore the caller's stack pointer and saved registers. Debuggers and profilers use the same data to walk stacks. <code>.eh_frame_hdr</code> adds a sorted table so the unwinder can binary-search for the entry that covers a given address.</li>
<li><code>.gcc_except_table</code> holds each function's <em>language-specific data area</em> (LSDA): a call-site table that maps ranges of instruction addresses to a <em>landing pad</em> (the code to jump to if a call in that range throws) and an action (which <code>catch</code> clauses apply).</li>
</ul>
<p>Each function that needs either names its <em>personality routine</em>, the language-specific function the generic unwinder calls to read the LSDA: <code>__gxx_personality_v0</code> for C++. Here is a function with a local whose destructor must run if <code>parse</code> throws:</p>
<pre><code>int with_cleanup(int x) {
    Buf b;                 <span class="cm">// ~Buf must run if parse throws</span>
    parse(x);
    return x;
}

_Z12with_cleanupi:
    .cfi_personality 0x9b,DW.ref.__gxx_personality_v0
    .cfi_lsda 0x1b,.LLSDA1838
    ...
    mov  rdi, rsp
.LEHB0:
    call _ZN3BufC1Ev@PLT           <span class="cm">// Buf::Buf()</span>
.LEHE0:
    mov  edi, ebp
.LEHB1:
    call _Z5parsei@PLT             <span class="cm">// parse(x)</span>
.LEHE1:
    mov  rdi, rsp
    call _ZN3BufD1Ev@PLT           <span class="cm">// normal path: ~Buf, then return</span>
    ...
.L7:                               <span class="cm">// landing pad, reached only by the unwinder</span>
    mov  rbp, rax                  <span class="cm">// rax = the in-flight exception</span>
    jmp  .L4                       <span class="cm">// to the cold section</span>

    .section .gcc_except_table     <span class="cm">// call-site table</span>
    .uleb128 .LEHB0-.LFB1838       <span class="cm">// Buf() call: start</span>
    .uleb128 .LEHE0-.LEHB0         <span class="cm">//   length</span>
    .uleb128 0                     <span class="cm">//   no landing pad: nothing to clean up yet</span>
    .uleb128 0
    .uleb128 .LEHB1-.LFB1838       <span class="cm">// parse() call: start</span>
    .uleb128 .LEHE1-.LEHB1         <span class="cm">//   length</span>
    .uleb128 .L7-.LFB1838          <span class="cm">//   landing pad .L7</span>
    .uleb128 0                     <span class="cm">//   action 0: cleanup only, no catch</span>

_Z12with_cleanupi.cold:            <span class="cm">// in .text.unlikely, away from the hot code</span>
.L4:
    mov  rdi, rsp
    call _ZN3BufD1Ev@PLT           <span class="cm">// run ~Buf</span>
    mov  rdi, rbp
    call _Unwind_Resume@PLT        <span class="cm">// continue unwinding to the next frame</span></code></pre>
<p>The normal path is the same code you'd get with no exceptions at all. The landing pad sits in <code>.text.unlikely</code>, so it doesn't even take up instruction cache next to the hot code. The table entry for the constructor call has no landing pad, because if <code>Buf</code>'s constructor throws, <code>b</code> was never built and there is nothing to destroy. This is how the language rule "destructors run for fully constructed objects only" (see <a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a>) turns into data.</p>
<p><strong>Two-phase unwinding.</strong> <code>__cxa_throw</code> calls <code>_Unwind_RaiseException</code> in libgcc's unwinder, which walks the stack twice:</p>
<ol>
<li><strong>Search phase.</strong> Starting at the thrower, the unwinder finds each frame's <code>.eh_frame</code> entry from its return address, computes the caller's registers from it, and calls that frame's personality routine with <code>_UA_SEARCH_PHASE</code>. The personality routine looks the call site up in the LSDA and compares the exception's <code>type_info</code> with each <code>catch</code> clause. Nothing is modified in this phase: no destructors run and the stack stays intact.</li>
<li><strong>Cleanup phase.</strong> Once a handler is found, the unwinder walks the same frames again with <code>_UA_CLEANUP_PHASE</code>. For each frame with a landing pad, it restores that frame's registers, sets <code>rax</code> to the exception, and jumps to the pad. The pad runs destructors and calls <code>_Unwind_Resume</code> to continue. In the frame with the handler, the pad is the <code>catch</code> block, which calls <code>__cxa_begin_catch</code> and <code>__cxa_end_catch</code> around the handler body (the second one frees the exception object).</li>
</ol>
<p>Why search first? If no frame has a matching handler, the unwinder reports that before changing anything, and <code>__cxa_throw</code> calls <code>std::terminate</code> with the whole stack still in place, so the core dump shows exactly where the throw happened. The standard leaves it to the implementation whether the stack is unwound in that case, and this design chooses not to.</p>
<p>A <code>catch</code> shows the action side of the table: the landing pad receives a <em>selector</em> in <code>rdx</code> that says which clause matched.</p>
<pre><code>int catcher(int x) { try { parse(x); } catch (int e) { return e; } return 0; }

_Z7catcheri.cold:
    sub  rdx, 1                    <span class="cm">// selector 1 = catch (int)?</span>
    jne  .L23                      <span class="cm">// no: not ours, keep unwinding</span>
    call __cxa_begin_catch@PLT     <span class="cm">// returns a pointer to the exception object</span>
    mov  eax, DWORD PTR [rax]      <span class="cm">// e</span>
    mov  DWORD PTR 12[rsp], eax
    call __cxa_end_catch@PLT       <span class="cm">// done with it: free</span>
    mov  eax, DWORD PTR 12[rsp]
    jmp  .L17                      <span class="cm">// back to the normal return</span>
.L23:
    call _Unwind_Resume@PLT</code></pre>
<p>To check: <code>readelf -SW file.o</code> lists <code>.eh_frame</code> and <code>.gcc_except_table</code> (a few hundred bytes of <code>.eh_frame</code> and tens of bytes of <code>.gcc_except_table</code> for the functions above), and <code>g++ -O2 -S</code> shows the <code>.LEHB</code>/<code>.LEHE</code> labels and the call-site table.</p>

<h3 id="sec-eh-cost">What a Throw Costs and What noexcept Removes</h3>
<p>Everything the normal path saves, the throw pays for: an allocation, two walks of the stack, a table lookup and a binary search per frame, a call to the personality routine per frame and phase, and a jump into every landing pad. A benchmark that throws a <code>std::runtime_error</code> through a chain of frames, each holding one object with a destructor, and compares it with returning an error code through the same chain measured:</p>
<div class="tbl"><table>
<thead><tr><th>Frames between throw and catch</th><th>Return an error code (ns per call)</th><th>Throw and catch (ns per throw)</th></tr></thead>
<tbody>
<tr><td>1</td><td>2.6 to 3.5</td><td>2,300 to 3,400</td></tr>
<tr><td>11</td><td>17 to 22</td><td>11,700 to 12,900</td></tr>
<tr><td>51</td><td>100 to 116</td><td>45,900 to 51,600</td></tr>
</tbody>
</table></div>
<p>So a throw costs a few microseconds plus roughly 1 µs per frame with a destructor to run, about 400 to 1,300 times the error-code path, and the absolute cost grows with stack depth. The ranges are three runs of 200,000 throws each. The very first throw in a process is worse still: a separate test measured 36 µs for the first, 3 µs for the second and 1.6 µs for the third, because the first one has to locate the unwind tables of every loaded object and faults their pages in. That's why exceptions suit errors that end an operation (a bad configuration, a corrupt trace file, a lost connection) and not control flow that happens per message. Many low-latency and game codebases go further and build with <code>-fno-exceptions</code>, where <code>throw</code> is a compile error, and a failed <code>new</code> aborts.</p>
<p><strong>What the normal path still pays.</strong> The instructions are free, but optimization isn't quite: a call to a function that might throw is a point where control can leave, so the compiler has to keep any state its landing pad needs, and it can't move side effects across the call as freely. The tables also make the binary bigger.</p>
<p><strong>noexcept.</strong> Marking a function <code>noexcept</code> promises that no exception leaves it. For its callers, that means the call can't throw, so no landing pad is needed around it. The same function as above, calling a <code>noexcept</code> <code>parse_nx</code> instead:</p>
<pre><code>int with_cleanup_nx(int x) { Buf b; parse_nx(x); return x; }

_Z15with_cleanup_nxi:          <span class="cm">// no .cfi_personality, no .cfi_lsda, no cold section</span>
    ...
    call _ZN3BufC1Ev@PLT
    mov  edi, ebp
    call _Z8parse_nxi@PLT
    mov  rdi, rsp
    call _ZN3BufD1Ev@PLT
    ...</code></pre>
<p>Inside a <code>noexcept</code> function the promise has to be enforced. GCC emits an LSDA with an <em>empty</em> call-site table. When something throws through it, the personality routine finds no entry for the call site during the search phase, treats the frame as a handler that terminates, and the cleanup phase stops there with <code>std::terminate</code>. Frames below the <code>noexcept</code> function are unwound normally on the way, so their destructors run, but the <code>noexcept</code> function's own locals and everything above it are never destroyed. A test with a local in a callee and another in the <code>noexcept</code> function printed the callee's destructor, then "terminate called after throwing an instance of 'int'", and the <code>noexcept</code> function's local was never destroyed.</p>
<p>The biggest payoff of <code>noexcept</code> is in library code that asks about it at compile time. <code>std::vector</code> promises that if growing fails, the old contents are untouched (the strong guarantee). Moving elements into the new buffer destroys the old ones as it goes, so if a move constructor threw halfway, neither buffer would be whole. So <code>vector</code> moves only when the move constructor is <code>noexcept</code> (through <code>std::move_if_noexcept</code>), and copies otherwise. A test that grew a vector of 1,000 elements by one counted 1,000 copies and 0 moves for a type whose move constructor wasn't marked, and 0 copies and 1,000 moves once it was <code>noexcept</code>. For elements that own heap memory, that's 1,000 allocations and copies saved per growth. The move-constructor side of this is on <a href="#/cpp-lifetime/move">Move Operations and noexcept</a>.</p>

<h3 id="sec-static">Function-Local Statics and Guard Variables</h3>
<p>A <code>static</code> local is constructed the first time control passes through its declaration, not before <code>main</code>. That lets you build an object lazily, only if it's used, and it sidesteps the ordering problem of globals described in the next section. Since C++11 the language also guarantees that if several threads arrive at once, exactly one runs the constructor and the others wait. GCC implements this with a hidden 8 B <em>guard variable</em> next to the object, whose first byte says "constructed":</p>
<pre><code>Stats&amp; stats() {
    static Stats s;            <span class="cm">// constructed on the first call</span>
    return s;
}

_Z5statsv:
    movzx eax, BYTE PTR _ZGVZ5statsvE1s[rip]   <span class="cm">// guard byte: is s built?</span>
    test  al, al
    je    .L2                                  <span class="cm">// no: slow path</span>
    lea   rax, _ZZ5statsvE1s[rip]              <span class="cm">// yes: return &amp;s</span>
    ret
.L2:
    lea   rdi, _ZGVZ5statsvE1s[rip]
    call  __cxa_guard_acquire@PLT              <span class="cm">// lock, check again</span>
    test  eax, eax
    lea   rax, _ZZ5statsvE1s[rip]
    jne   .L15                                 <span class="cm">// we won: construct</span>
    ret                                        <span class="cm">// another thread built it while we waited</span>
.L15:
    call  _ZN5StatsC1Ev@PLT                    <span class="cm">// Stats::Stats()</span>
    lea   rdi, _ZGVZ5statsvE1s[rip]
    call  __cxa_guard_release@PLT              <span class="cm">// set the guard byte, wake waiters</span>
    ...
_Z5statsv.cold:                                <span class="cm">// if the constructor throws</span>
    call  __cxa_guard_abort@PLT                <span class="cm">// clear "in progress": the next call tries again</span>
    call  _Unwind_Resume@PLT</code></pre>
<p>This is double-checked locking done correctly. The fast path is one byte load and a branch, and it can be a plain <code>mov</code> because loads on x86 already have acquire ordering (see <a href="#/cpp-runtime/atomic">Atomics</a> below): a thread that sees the byte set is guaranteed to also see the constructed <code>Stats</code>, which <code>__cxa_guard_release</code> wrote before setting the byte. On Arm the same load would need <code>ldar</code>. <code>__cxa_guard_acquire</code> takes a lock (a futex on Linux), checks the guard again, and either returns 1 (go construct) or waits and returns 0. The object's destructor is registered with <code>__cxa_atexit</code> after construction, so it runs at exit in reverse order of construction.</p>
<p>So once the object exists, the cost per call is a load and a predictable branch, plus the fact that the function can't be fully inlined into a constant address. Two variations:</p>
<ul>
<li>A static with a constant initializer, such as <code>static int calls = 0;</code>, gets no guard at all, because it's initialized at compile time in <code>.data</code> or <code>.bss</code>. <code>++calls</code> compiled to a plain load, add and store.</li>
<li><code>-fno-threadsafe-statics</code> drops the lock: the fast path becomes <code>cmp BYTE PTR guard[rip], 0</code>, and the slow path constructs and then stores 1 to the guard byte directly. It saves the library calls on the first use only, and is unsafe if two threads can reach the first use together.</li>
</ul>

<h3 id="sec-init-order">Global Initialization Order Across Files</h3>
<p>A global whose initializer isn't a constant expression, such as <code>int g_rob = load_rob();</code>, has to be initialized by code that runs before <code>main</code>. GCC puts that code in a function in <code>.text.startup</code> (named <code>_GLOBAL__sub_I_</code> plus a symbol from the file) and stores a pointer to it in the <code>.init_array</code> section. The dynamic loader and the C runtime call every pointer in <code>.init_array</code> before <code>main</code>. Within one .cpp file the initializers run in definition order. Between files, the order is whatever order the linker concatenated the <code>.init_array</code> pieces in, which the standard leaves unspecified and which in practice follows the order of object files on the link line.</p>
<p>That produces the <em>static initialization order problem</em>: a global in one file whose initializer reads a global from another file may run first. Before any initializer runs, all static storage is zero, so it reads 0 instead of crashing. A two-file test shows it directly:</p>
<pre><code><span class="cm">// siof_a.cpp</span>
int load_rob();
int g_rob = load_rob();            <span class="cm">// dynamic init</span>
int load_rob() { std::puts("init g_rob"); return 576; }

<span class="cm">// siof_b.cpp</span>
extern int g_rob;
struct Core { int rob; Core(int n) : rob(n) { std::printf("Core built with %d ROB entries\n", rob); } };
Core g_core(g_rob);                <span class="cm">// reads another file's global</span>

$ g++ siof_a.cpp siof_b.cpp &amp;&amp; ./a.out
init g_rob
Core built with 576 ROB entries
$ g++ siof_b.cpp siof_a.cpp &amp;&amp; ./a.out
Core built with 0 ROB entries
init g_rob</code></pre>
<p>Same source, different link order, different program. The fixes follow from the mechanism:</p>
<ul>
<li><strong>Construct on first use:</strong> replace the global with a function returning a reference to a function-local static, as in the previous section. The object is built the first time anyone asks for it, whatever order the files' initializers run in.</li>
<li><strong><code>constinit</code></strong> (C++20) requires the initializer to be a constant expression and fails to compile otherwise, so the value is placed in <code>.data</code> by the compiler and no code runs at all. <code>constinit Config g_config = defaults();</code> with a <code>constexpr</code> <code>defaults()</code> compiled to <code>g_config: .long 512, .long 192</code> in <code>.data</code>, while a neighbour <code>Config g_dyn = load();</code> got a <code>_GLOBAL__sub_I_</code> function and an <code>.init_array</code> entry. <code>constinit</code> doesn't make the object <code>const</code>, it only guarantees when it's initialized.</li>
<li><strong>No globals:</strong> build the objects in <code>main</code> and pass them down, so the order is visible in the code.</li>
</ul>

<h3 id="sec-tls">Thread-Local Storage</h3>
<p>A <code>thread_local</code> variable has one instance per thread, which is how per-thread counters and allocator caches avoid both locks and false sharing. Each thread's copies live in a block that the C runtime sets up when the thread starts, and the <code>fs</code> segment register points at the thread's block. In an executable, the linker knows the variable's offset from that base, so access is a normal memory operand with a segment prefix:</p>
<pre><code>thread_local uint64_t tl_count;
uint64_t bump() { return ++tl_count; }
    mov  rax, QWORD PTR fs:tl_count@tpoff      <span class="cm">// fs base + a link-time constant</span>
    add  rax, 1
    mov  QWORD PTR fs:tl_count@tpoff, rax
    ret</code></pre>
<p>That's as cheap as a global. Two things make it more expensive. In a shared library loaded with <code>dlopen</code>, the offset isn't known until load time, so the general-dynamic model calls <code>__tls_get_addr</code> to find the variable. And a <code>thread_local</code> with a dynamic initializer must be constructed in each thread on that thread's first use, like a function-local static. Code in another file can't know whether the variable needs initializing, so the ABI routes every access through a <em>TLS wrapper function</em> (<code>_ZTW</code> plus the mangled name), which calls the file's <em>TLS init function</em> (<code>_ZTH</code>) to check a per-thread guard and construct on first use, then returns the address. At <code>-O2</code> the wrapper inlines, leaving the init call on every access:</p>
<pre><code>extern thread_local Stats tl_stats;          <span class="cm">// defined in another file, may need dynamic init</span>
uint64_t peek() { return tl_stats.n; }
    sub  rsp, 8
    call _ZTH8tl_stats@PLT                   <span class="cm">// TLS init: per-thread guard check</span>
    mov  rax, QWORD PTR tl_stats@gottpoff[rip] <span class="cm">// offset from the GOT (initial-exec model)</span>
    mov  rax, QWORD PTR fs:[rax]
    add  rsp, 8
    ret</code></pre>
<p>A call per access on a hot path is easy to miss in the source and obvious in a profile, where it shows as <code>TLS init function for tl_stats</code>. Declaring the variable <code>constinit thread_local</code> (or giving it a constant initializer visible at the use) tells the compiler no dynamic initialization exists, so the access is back to a GOT load of the offset and one <code>fs:</code>-relative load, with no call (a single <code>fs:tl@tpoff</code> access when the variable is defined in the same executable file).</p>

<h3 id="sec-rtti">RTTI and dynamic_cast</h3>
<p>Sometimes code holding a base pointer needs to know the real class: to downcast safely, to compare types, or to match an exception against a <code>catch</code> clause. C++ stores that information once per polymorphic class, as a <code>type_info</code> object pointed to by the second header entry of the vtable (see <a href="#/cpp-dispatch/vtable">the vtable layout</a>). For a class with single inheritance, its <code>type_info</code> (symbol <code>_ZTI</code> plus the class name) is a <code>__si_class_type_info</code>: a vptr of its own, a pointer to the mangled name string (<code>_ZTS</code>), and a pointer to the base class's <code>type_info</code>. Those base pointers form a graph of the hierarchy in read-only data, and that graph is what <code>dynamic_cast</code> walks.</p>
<p><code>typeid(*p)</code> is just two loads, because the vptr leads to the <code>type_info</code>:</p>
<pre><code>const std::type_info&amp; type_of(Inst* p) { return typeid(*p); }
    test rdi, rdi
    je   .L2                       <span class="cm">// typeid(*nullptr) throws std::bad_typeid</span>
    mov  rax, QWORD PTR [rdi]      <span class="cm">// vptr</span>
    mov  rax, QWORD PTR -8[rax]    <span class="cm">// vtable[-1] = &amp;type_info</span>
    ret</code></pre>
<p>Comparing two <code>type_info</code>s is less obvious than it looks. libstdc++'s <code>operator==</code> (in <code>&lt;typeinfo&gt;</code>) compares the name pointers first. If they differ, it falls back to <code>strcmp</code> of the mangled names, because a shared library loaded with <code>RTLD_LOCAL</code> can carry its own copy of a type's <code>type_info</code>, and pointer comparison alone would call the same type different. Names starting with <code>*</code> mark types local to one file, which never compare equal to another file's type:</p>
<pre><code>bool is_load_typeid(Inst* p) { return typeid(*p) == typeid(Load); }
    mov  rax, QWORD PTR [rdi]
    lea  rsi, _ZTS4Load[rip]       <span class="cm">// "4Load"</span>
    mov  rax, QWORD PTR -8[rax]    <span class="cm">// type_info of *p</span>
    mov  rdi, QWORD PTR 8[rax]     <span class="cm">// its name pointer</span>
    cmp  rdi, rsi
    je   .L13                      <span class="cm">// same pointer: equal</span>
    xor  eax, eax
    cmp  BYTE PTR [rdi], 42        <span class="cm">// name starts with '*': local type, not equal</span>
    je   .L10
    call strcmp@PLT                <span class="cm">// otherwise compare the strings</span></code></pre>
<p><code>dynamic_cast&lt;Load*&gt;(p)</code> is a call into the runtime, with the static source type, the target type, and a hint about where the target lies in the source (−1 if unknown, 0 here because <code>Inst</code> is a public non-virtual base at offset 0):</p>
<pre><code>Load* as_load(Inst* p) { return dynamic_cast&lt;Load*&gt;(p); }
    test rdi, rdi
    je   .L9                       <span class="cm">// null in, null out</span>
    xor  ecx, ecx                  <span class="cm">// hint: source is at offset 0 in the target</span>
    lea  rdx, _ZTI4Load[rip]       <span class="cm">// target type</span>
    lea  rsi, _ZTI4Inst[rip]       <span class="cm">// static source type</span>
    jmp  __dynamic_cast@PLT</code></pre>
<p><code>__dynamic_cast</code> (in libsupc++) finds the whole object through the offset-to-top, reads its <code>type_info</code>, and if that's exactly the target, it's done after one comparison. Otherwise it searches the hierarchy graph from the most derived type for the target and checks that the path is public and unambiguous, comparing <code>type_info</code>s (with the <code>strcmp</code> fallback) at each step. The measured cost, per call, in a loop where the pointer comes from a non-inlined function:</p>
<div class="tbl"><table>
<thead><tr><th>Check</th><th>What runs</th><th>ns per check</th></tr></thead>
<tbody>
<tr><td><code>p-&gt;kind == 1</code></td><td>one load and a compare</td><td>1.5</td></tr>
<tr><td><code>p-&gt;is_load()</code>, a virtual function</td><td>indirect call</td><td>3.4</td></tr>
<tr><td><code>typeid(*p) == typeid(Load)</code></td><td>two loads, pointer compare, <code>strcmp</code> on mismatch</td><td>4.0</td></tr>
<tr><td><code>dynamic_cast&lt;D5*&gt;</code>, object is exactly <code>D5</code></td><td><code>__dynamic_cast</code>, exact-type fast path</td><td>5.6</td></tr>
<tr><td><code>dynamic_cast&lt;Load*&gt;</code>, half <code>Load</code>, half <code>Store</code></td><td>fast path or a failed search</td><td>17</td></tr>
<tr><td><code>dynamic_cast&lt;Load*&gt;</code>, always a <code>Store</code></td><td>search that fails</td><td>35</td></tr>
<tr><td><code>dynamic_cast&lt;D1*&gt;</code> on a <code>D5</code>, 4 levels below <code>D1</code></td><td>search up the chain</td><td>54</td></tr>
<tr><td>cross-cast to a second base under multiple inheritance</td><td>search of a wider graph</td><td>54</td></tr>
</tbody>
</table></div>
<p>A second run on a busier machine took about twice as long across the board, with the same ordering. The lesson is that <code>dynamic_cast</code> is cheap only when the object's exact type is the target. Casting to an intermediate class, failing, or crossing between bases costs tens of nanoseconds, from string compares and a graph walk. In a hot path, put a <code>kind</code> field in the base or call a virtual function. <code>-fno-rtti</code> removes the <code>type_info</code> objects for your classes, and with it <code>typeid</code> and <code>dynamic_cast</code> become compile errors, except that exceptions still emit the <code>type_info</code> of the thrown types, since <code>catch</code> matching needs it.</p>

<h3 id="sec-vs-c">Rules That Differ from C</h3>
<p>Most C compiles as C++, but a few rules differ, and each difference follows from something C++ needs that C doesn't:</p>
<div class="tbl"><table>
<thead><tr><th>Code</th><th>Meaning in C</th><th>Meaning in C++</th><th>Why C++ differs</th></tr></thead>
<tbody>
<tr><td><code>int* p = malloc(4);</code></td><td>compiles: <code>void*</code> converts implicitly</td><td>error: "invalid conversion from void* to int*"</td><td>C++ overloads and templates are chosen by type, so silent conversions from <code>void*</code> would pick the wrong overload or hide a type error. Write <code>static_cast&lt;int*&gt;</code>, or use <code>new</code> or a container, which also construct.</td></tr>
<tr><td><code>sizeof('a')</code></td><td>4 B: a character literal is an <code>int</code></td><td>1 B: it's a <code>char</code></td><td>Overloading: <code>print('a')</code> must call <code>print(char)</code>, not <code>print(int)</code>.</td></tr>
<tr><td><code>const int kWays = 8;</code> at file scope</td><td>external linkage: one object shared program-wide</td><td>internal linkage: each .cpp file gets its own</td><td>C++ wants <code>const</code> globals in headers in place of <code>#define</code>. With external linkage, every file including the header would define the same symbol and the link would fail.</td></tr>
<tr><td>Reading a <code>union</code> member other than the last one written</td><td>defined: reinterprets the bytes</td><td>undefined behavior (GCC allows it as an extension)</td><td>Members of a C++ union can have constructors and destructors, so the language tracks which one is alive. Use <code>std::bit_cast</code> (C++20) or <code>memcpy</code>: both compiled to one <code>movd eax, xmm0</code> for a <code>float</code> to <code>uint32_t</code>.</td></tr>
<tr><td><code>void f();</code></td><td>unspecified parameters (before C23)</td><td>no parameters</td><td>Name mangling encodes parameter types in the symbol (see <a href="#/cpp-objects/mangle">Name Mangling</a>), so a declaration must state them.</td></tr>
<tr><td>Designated initializers, <code>{ .lq = 192, .rob = 512 }</code></td><td>any order, nested, arrays</td><td>C++20, only in declaration order, no array designators</td><td>Members are constructed in declaration order, and initializers are evaluated in the order written, so allowing another order would make the two disagree. Out of order, GCC says "designator order ... does not match declaration order".</td></tr>
<tr><td><code>restrict</code>, variable-length arrays</td><td>standard</td><td>not standard</td><td>VLAs would make <code>sizeof</code> a run-time value, which breaks templates and constant expressions. Use <code>__restrict</code> (a GCC extension) and <code>std::vector</code>.</td></tr>
</tbody>
</table></div>

<h3 id="sec-atomic">Atomics Down to x86 Instructions</h3>
<p><code>std::atomic&lt;T&gt;</code> and the memory orders are the same model as C11's <code>_Atomic</code>, covered on <a href="#/c11-ordering">C11 Memory Ordering</a>, whose <a href="#/c11-ordering/codegen">code generation section</a> has the full mapping table. This section explains why x86 needs so little, and what that costs. Each order says which other memory accesses may be reordered around the atomic one. The compiler's job is to stop both itself and the CPU from doing any reordering the order forbids, and the instructions it needs depend on what the hardware already guarantees.</p>
<p>x86 implements <em>total store order</em> (TSO, see <a href="#/consistency/tso">TSO and the Store Buffer</a>). Loads are not reordered with older loads, stores are not reordered with older loads or older stores, and stores become visible in program order. The one reordering it allows is a younger load completing before an older store to a different address, because the store waits in the store buffer while the load reads the cache. Compare that with what the orders ask for:</p>
<ul>
<li><strong>An acquire load</strong> must not be passed by later loads or stores. TSO already guarantees that for every load, so it's a plain <code>mov</code>.</li>
<li><strong>A release store</strong> must not be passed by earlier loads or stores. TSO already guarantees that for every store, so it's a plain <code>mov</code> too.</li>
<li><strong>Relaxed</strong> asks for atomicity only, which an aligned 8 B <code>mov</code> already has. So on x86, relaxed loads and stores compile to exactly the same instructions as acquire and release. Relaxed still matters: it lets the <em>compiler</em> reorder and combine accesses, and on Arm it changes the instructions.</li>
<li><strong>A seq_cst store</strong> must also not be passed by a later seq_cst load. That is the store-then-load reordering TSO allows, so the store buffer has to drain before any later load. GCC emits <code>xchg</code> with a memory operand, which has an implicit <code>lock</code> and is a full barrier. The alternative, <code>mov</code> then <code>mfence</code>, is two instructions, and <code>mfence</code> also waits for weakly ordered streaming stores the program doesn't need ordered.</li>
<li><strong>Read-modify-writes</strong> (<code>fetch_add</code>, <code>exchange</code>, <code>compare_exchange</code>) must be atomic, which takes a <code>lock</code> prefix, and every <code>lock</code>ed instruction is a full barrier on x86. So every memory order compiles to the same instruction for them.</li>
</ul>
<p>What GCC 15.2 emitted for <code>std::atomic&lt;uint64_t&gt;</code>, with the AArch64 code from GCC 15's cross compiler for comparison:</p>
<div class="tbl"><table>
<thead><tr><th>C++ operation</th><th>x86-64</th><th>AArch64, <code>-march=armv8.1-a</code></th></tr></thead>
<tbody>
<tr><td><code>load(relaxed)</code></td><td><code>mov rax, [seq]</code></td><td><code>ldr</code></td></tr>
<tr><td><code>load(acquire)</code>, <code>load(seq_cst)</code></td><td><code>mov rax, [seq]</code></td><td><code>ldar</code></td></tr>
<tr><td><code>store(relaxed)</code></td><td><code>mov [seq], rdi</code></td><td><code>str</code></td></tr>
<tr><td><code>store(release)</code></td><td><code>mov [seq], rdi</code></td><td><code>stlr</code></td></tr>
<tr><td><code>store(seq_cst)</code></td><td><code>xchg rdi, [seq]</code></td><td><code>stlr</code></td></tr>
<tr><td><code>fetch_add</code>, result used</td><td><code>lock xadd [seq], rax</code></td><td><code>ldadd</code> (relaxed), <code>ldaddal</code> (seq_cst)</td></tr>
<tr><td><code>fetch_add</code>, result unused</td><td><code>lock add [seq], rdi</code></td><td>same as used</td></tr>
<tr><td><code>exchange</code></td><td><code>xchg rax, [seq]</code></td><td><code>swpal</code> (seq_cst)</td></tr>
<tr><td><code>compare_exchange_strong</code></td><td><code>lock cmpxchg [seq], rsi</code>, then <code>sete</code></td><td><code>casal</code></td></tr>
<tr><td><code>fetch_or</code>, result used</td><td>a <code>lock cmpxchg</code> retry loop (x86 has no fetch-or instruction)</td><td><code>ldsetal</code></td></tr>
<tr><td><code>atomic_thread_fence(seq_cst)</code></td><td><code>lock or QWORD PTR [rsp], 0</code></td><td><code>dmb ish</code></td></tr>
<tr><td><code>atomic_thread_fence(acq_rel)</code></td><td>nothing</td><td><code>dmb ish</code></td></tr>
</tbody>
</table></div>
<p>Two GCC choices stand out. The seq_cst fence is a dummy locked RMW on the top of the stack, not <code>mfence</code>, because any <code>lock</code>ed instruction is a full barrier and on recent Intel and AMD cores it's faster than <code>mfence</code>. And with the default <code>-march=armv8-a</code>, Ubuntu's GCC compiles Arm RMWs to calls to helpers such as <code>__aarch64_ldadd8_acq_rel</code> (outline atomics), which check at run time whether the CPU has the Armv8.1 LSE instructions and fall back to an <code>ldaxr</code>/<code>stlxr</code> retry loop if not.</p>
<p><strong>What it costs.</strong> A plain <code>mov</code> store retires into the store buffer and costs about a cycle of throughput. Anything that drains the store buffer or locks a cache line costs an order of magnitude more, even on a line no other core touches. Agner Fog's instruction tables, and a loop on this machine counting user-mode cycles with <code>perf stat</code> (100,000,000 iterations, one cache line, one thread):</p>
<div class="tbl"><table>
<thead><tr><th>Instruction</th><th>Skylake: Agner Fog (µops, cycles)</th><th>Zen 4: Agner Fog (ops, cycles)</th><th>i7-8565U measured (cycles per iteration)</th></tr></thead>
<tbody>
<tr><td><code>mov</code> store</td><td>1 µop, throughput 1 per cycle</td><td>1 op</td><td>1.0</td></tr>
<tr><td><code>xchg</code> reg, mem</td><td>8 µops, latency 23</td><td>2 ops, latency 7 to 8</td><td>19.2</td></tr>
<tr><td><code>lock add</code></td><td>8 µops, reciprocal throughput 18</td><td>2 ops, latency about 8</td><td>20.8</td></tr>
<tr><td><code>lock xadd</code></td><td>9 µops, reciprocal throughput 18</td><td>4 ops, latency 8</td><td></td></tr>
<tr><td><code>lock cmpxchg</code></td><td>10 µops, reciprocal throughput 18</td><td>5 ops, latency 9</td><td>36.2 (with the load before it)</td></tr>
<tr><td><code>mov</code> + <code>mfence</code></td><td><code>mfence</code>: 4 µops, reciprocal throughput 33</td><td><code>mfence</code>: 6 ops, reciprocal throughput about 60</td><td>75.5</td></tr>
<tr><td><code>mov</code> + <code>lock or [rsp], 0</code></td><td>as <code>lock</code> RMW</td><td>as <code>lock</code> RMW</td><td>21.0</td></tr>
</tbody>
</table></div>
<p>The measured <code>mfence</code> is much slower than Agner's figure. We found no primary source that explains the gap (Agner measured a different stepping and microcode), so treat it as this machine's number. Either way it confirms why GCC avoids <code>mfence</code>. These are uncontended numbers. When several cores write the same line, each locked operation also waits for the line to arrive from another core's cache, which takes from tens to over a hundred nanoseconds depending on the topology (see <a href="#/sync/locked-rmw">Inside a Locked Instruction</a> and <a href="#/false-sharing">False Sharing</a>).</p>
<p>The practical consequences:</p>
<ul>
<li>On x86, choosing <code>relaxed</code> for a <code>fetch_add</code> saves nothing, since every order is the same <code>lock add</code>. To make a hot counter cheap, take away the atomic RMW altogether: keep a per-thread plain counter and publish it now and then with a relaxed store, which is a <code>mov</code>.</li>
<li>A seq_cst store is about 20 times the cost of a release store, and for publishing data (fill a buffer, then set a flag) release is enough. Use seq_cst only when a store must be ordered before a later load from another location, as in Dekker-style handshakes.</li>
<li>Code that works on x86 can be wrong on Arm. A relaxed flag that "works" on x86 is really getting acquire and release from TSO for free. Compiled for Arm, it becomes plain <code>ldr</code> and <code>str</code>, which the core may reorder with the data accesses around them.</li>
</ul>

<p class="refs">References: Itanium C++ ABI, sections on exception handling (base ABI, <code>__cxa_*</code> runtime, LSDA, personality routine), guard variables, TLS wrapper and init functions, and RTTI layout · libgcc unwinder (<code>unwind.inc</code>, <code>_Unwind_RaiseException</code>) and libsupc++ (<code>eh_alloc.cc</code>, <code>guard.cc</code>, <code>tinfo.cc</code>, <code>dyncast.cc</code>) as shipped with GCC 15 · libstdc++ 15 <code>&lt;typeinfo&gt;</code> · Agner Fog, Instruction Tables (2025-09-20 edition: Skylake and Zen 4 tables) · Bryant and O'Hallaron, CS:APP, linking and <code>.init_array</code> · Stanley Lippman, Inside the C++ Object Model (RTTI) · Sewell et al., C/C++11 mappings to processors · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, glibc 2.43, AArch64 code from the aarch64-linux-gnu GCC 15 cross compiler, timings on an Intel Core i7-8565U under WSL 2 (perf stat for cycles)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A feed handler parses exchange messages and throws an exception when a message fails a checksum. Find the share of one core spent throwing at normal rates and during a burst of corrupted packets, and decide whether the design survives the burst.</p><p>Given:</p><ul><li>Message rate: 5,000,000 messages/s, all on one core.</li><li>Normal corruption rate: 0.1% of messages.</li><li>Burst corruption rate (a flapping link): 20% of messages, for several seconds.</li><li>Measured cost of one throw and catch through the 6 frames between the checksum and the handler, on the production Zen 4 server: 1.8 µs.</li><li>The good-message path costs 150 ns per message.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Throws per second, normal.</strong><div class="math chain"><span>\\(\\displaystyle R_{n} = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times 0.001 \\)</span><span>\\(\\displaystyle = \\frac{5{,}000\\ \\text{throws}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Time throwing, normal.</strong> Each throw costs 1.8 µs of the core.<div class="math chain"><span>\\(\\displaystyle T_{n} = \\frac{5{,}000\\ \\text{throws}}{1\\ \\text{s}} \\times \\frac{1.8\\ \\mu\\text{s}}{1\\ \\text{throw}} \\)</span><span>\\(\\displaystyle = \\frac{9{,}000\\ \\mu\\text{s}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.9\\%}\\ \\textbf{of the core} \\)</span></div></li>
<li><strong>Throws during the burst.</strong><div class="math chain"><span>\\(\\displaystyle R_{b} = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times 0.2 \\)</span><span>\\(\\displaystyle = \\frac{1{,}000{,}000\\ \\text{throws}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Good messages during the burst.</strong> The rest of the messages still pass the checksum.<div class="math chain"><span>\\(\\displaystyle N_{g} = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times (1 - 0.2) \\)</span><span>\\(\\displaystyle = \\frac{4{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Work per second during the burst.</strong> Good messages cost 150 ns each, and each throw costs 1.8 µs, which is 1,800 ns. Add the two kinds of work done in one second.<div class="math chain"><span>\\(\\displaystyle W_{g} = \\frac{4{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times \\frac{150\\ \\text{ns}}{1\\ \\text{message}} \\)</span><span>\\(\\displaystyle = \\frac{600{,}000{,}000\\ \\text{ns}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle W_{e} = \\frac{1{,}000{,}000\\ \\text{throws}}{1\\ \\text{s}} \\times \\frac{1{,}800\\ \\text{ns}}{1\\ \\text{throw}} \\)</span><span>\\(\\displaystyle = \\frac{1{,}800{,}000{,}000\\ \\text{ns}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle W_{b} = \\frac{600{,}000{,}000\\ \\text{ns} + 1{,}800{,}000{,}000\\ \\text{ns}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{2.4}\\ \\textbf{s of work}}{\\mathbf{1}\\ \\textbf{s}} \\)</span></div></li>
<li><strong>Verdict.</strong> At normal rates exceptions cost under 1% and are acceptable. During the burst the core needs 2.4 s of work per second of traffic, so the queue grows without bound and every good message behind the bad ones arrives later and later, exactly when the market may be moving. The design fails because the error rate is not under the handler's control. Return a status from the checksum (an enum or <code>std::expected</code>), which costs nanoseconds, and keep exceptions for errors that stop the feed (lost connection, bad configuration).</li>
</ol>`
      },
      {
        q: `<p>A strategy thread increments a shared statistics counter with <code>counter.fetch_add(1)</code> for every order book update. A colleague proposes switching to <code>fetch_add(1, std::memory_order_relaxed)</code> to make it cheaper. Find the share of the thread spent on the increment before and after the change, and propose something that actually helps.</p><p>Given:</p><ul><li>Update rate: 10,000,000 updates/s on one thread.</li><li>Core: Skylake-SP at 3.0 GHz.</li><li>Agner Fog's Skylake table: <code>lock add</code> and <code>lock xadd</code> have a reciprocal throughput of 18 cycles, a plain <code>mov</code> store about 1 cycle.</li><li>The counter's cache line is written only by this thread, and read once per second by a monitoring thread.</li><li>Assume each locked instruction costs its reciprocal throughput in cycles and overlaps with nothing else.</li></ul>`,
        a: `<ol class="steps">
<li><strong>What the code compiles to.</strong> On x86 every read-modify-write needs a <code>lock</code> prefix to be atomic, and a locked instruction is always a full barrier. So <code>fetch_add</code> compiles to <code>lock add</code> (or <code>lock xadd</code> if the result is used) for every memory order, seq_cst and relaxed alike. The proposed change produces identical machine code.</li>
<li><strong>Cycles per second on the increment.</strong><div class="math chain"><span>\\(\\displaystyle C = \\frac{10{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{18\\ \\text{cycles}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{180{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Share of the thread.</strong><div class="math chain"><span>\\(\\displaystyle \\text{share} = \\frac{180{,}000{,}000\\ \\text{cycles}}{3{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{6\\%} \\)</span></div>Before and after the change, since the instruction is the same.</li>
<li><strong>A fix that helps.</strong> Only this thread writes the counter, so it needs no atomic RMW at all. Keep a plain <code>uint64_t</code> in the thread, increment it (an ordinary add), and publish it to a <code>std::atomic&lt;uint64_t&gt;</code> with <code>store(local, std::memory_order_relaxed)</code>, which is a plain <code>mov</code>. The monitor's relaxed load sees a recent value, which is all statistics need, and an aligned 8 B store can't tear.<div class="math chain"><span>\\(\\displaystyle C' = \\frac{10{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{10{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{share}' = \\frac{10{,}000{,}000\\ \\text{cycles}}{3{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.33\\%} \\)</span></div>Publishing every update is the simple version. Publishing only every few thousand updates removes even most of the store traffic to the line the monitor reads.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A simulator has <code>Config g_config = load_defaults();</code> in <code>config.cpp</code>, where <code>load_defaults()</code> returns a config with <code>rob_entries</code> = 576 (Lion Cove). <code>core.cpp</code> has <code>Core g_core(g_config.rob_entries);</code> at file scope. On one machine the model runs correctly, and on a colleague's machine, built from the same source with a different build system, it runs with a 0-entry ROB. Explain, and fix it.</p><div class="given"><p>Given:</p><ul><li>GCC 15, x86-64 Linux, ELF executable, no LTO</li><li><code>load_defaults()</code> is an ordinary (not <code>constexpr</code>) function defined in <code>config.cpp</code>, and <code>Core</code>'s constructor is not <code>constexpr</code></li><li>Lion Cove's ROB: 576 entries</li><li>The C++ standard leaves the order of dynamic initialization across translation units unspecified</li><li>Both build systems link the same two object files, in a different order</li></ul></div>`,
        a: `<p><strong>Both globals need code to initialize them,</strong> because each initializer calls a function at run time. GCC puts that code in a startup function per file and lists it in <code>.init_array</code>, which runs before <code>main</code>. Within a file the order is the order of definition, but across files it's the order in which the linker concatenated the <code>.init_array</code> pieces, which follows the order of object files on the link line. The two build systems list the files in different orders.</p>
<p><strong>Before any initializer runs,</strong> all static storage is zero. If <code>core.cpp</code>'s initializer runs first, it reads <code>g_config.rob_entries</code> while it is still 0 and builds a 0-entry ROB, with no crash and no error.</p>
<p><strong>Fix 1:</strong> replace the global with a function-local static, <code>Config&amp; config() { static Config c = load_defaults(); return c; }</code>. The guard variable makes it constructed on the first call, whoever makes it, so the order of files no longer matters. The cost is a byte load and a branch per call.</p>
<p><strong>Fix 2:</strong> if the defaults are compile-time constants, make <code>load_defaults</code> <code>constexpr</code> and declare <code>constinit Config g_config = load_defaults();</code>. The compiler then stores the value in <code>.data</code> and no initialization code runs, so no other initializer can see it unset. <code>constinit</code> fails to compile if the initializer isn't constant, which protects the fix from a later edit.</p>
<p><strong>Best for a simulator:</strong> no globals at all. <code>main</code> parses the configuration and constructs the <code>Core</code> from it, so the order is visible in the code.</p>`
      },
      {
        q: `<p>Two threads run this handshake, each on its own core of an x86 server: thread 0 does <code>a.store(1, release); r0 = b.load(acquire);</code> and thread 1 does <code>b.store(1, release); r1 = a.load(acquire);</code>, with <code>a</code> and <code>b</code> both <code>std::atomic&lt;int&gt;</code> starting at 0. A test sees r0 == 0 and r1 == 0 in the same run. Is the hardware broken? What instructions do these compile to, what single change fixes it, what does the fix compile to, and why that instruction rather than <code>mov</code> plus <code>mfence</code>?</p>`,
        a: `<p><strong>Not broken.</strong> Release and acquire compile to plain <code>mov</code>s on x86, because total store order already keeps loads in order with later accesses and stores in order with earlier ones. The one reordering TSO allows is exactly this one: each thread's store sits in its core's store buffer while its later load, to a different address, reads the cache. Both loads can read 0 before either store becomes visible. The C++ model allows the same outcome for release and acquire, since no release store is read by an acquire load here, so no synchronizes-with edge exists.</p>
<p><strong>The fix:</strong> make both stores and both loads <code>memory_order_seq_cst</code> (the default). Sequential consistency requires a single total order of all seq_cst operations that every thread agrees on, and in any such order one of the stores comes before the other thread's load, so at least one load sees 1.</p>
<p><strong>What it compiles to.</strong> The seq_cst loads stay <code>mov</code>. The seq_cst stores become <code>xchg</code> with a memory operand. <code>xchg</code> with memory is implicitly locked, and a locked instruction can't complete until the store buffer has drained and the store is globally visible, so the following load can't run ahead of it. Putting the barrier on the store side is the convention GCC and Clang share, so loads, which are more frequent, stay cheap.</p>
<p><strong>Why not <code>mov</code> + <code>mfence</code>?</strong> Both are correct, but one locked instruction is cheaper than two instructions, the second of which is a fence with extra duties: <code>mfence</code> also orders non-temporal stores and, on recent Intel cores after microcode updates, behaves even more like a serializing instruction. GCC uses the same reasoning for <code>atomic_thread_fence(seq_cst)</code>, which it compiles to <code>lock or QWORD PTR [rsp], 0</code>.</p>`
      },
      {
        q: `<p>A profile of a pricing engine shows 4% of cycles in a symbol called "TLS init function for g_scratch", called from a hot loop that reads a field of <code>g_scratch</code>. The variable is declared <code>extern thread_local Scratch g_scratch;</code> in a header and defined as <code>thread_local Scratch g_scratch;</code> in one .cpp file, where <code>Scratch</code> has a user-written constructor that zeroes some buffers. Explain where the call comes from and why the compiler can't remove it, and give two fixes.</p>`,
        a: `<p><strong>Where it comes from.</strong> A <code>thread_local</code> object with a dynamic initializer (a constructor that isn't <code>constexpr</code>) must be constructed in each thread the first time that thread uses it, so it's lazily initialized like a function-local static, but per thread. Code in other files sees only the <code>extern</code> declaration and can't know whether the defining file needs that initialization. The Itanium ABI therefore routes every access from another file through a TLS wrapper function (<code>_ZTW</code> plus the mangled name), which calls the defining file's TLS init function (<code>_ZTH</code>) if it exists. The init function checks a per-thread guard and runs the constructor once. At <code>-O2</code> the wrapper inlines, but the call to the init function remains at every access, followed by the <code>fs:</code>-relative load.</p>
<p><strong>Why it stays.</strong> The guard check lives in another translation unit, so the compiler can't see that it becomes a no-op after the first call, and it can't hoist the call out of the loop either, because it's an opaque function call that might, as far as the compiler knows, change memory.</p>
<p><strong>Fixes:</strong></p>
<ul>
<li>Make the initialization static: give <code>Scratch</code> a <code>constexpr</code> constructor (or rely on zero-initialization, since thread-local storage starts zeroed) and declare <code>constinit thread_local Scratch g_scratch;</code> in the header's <code>extern</code> declaration too. The compiler then knows there is no dynamic initialization, and the access becomes a load of the offset from the GOT plus one <code>fs:</code>-relative <code>mov</code>, with no call.</li>
<li>Take the address once: <code>Scratch&amp; s = g_scratch;</code> before the hot loop and use <code>s</code> inside. The init call runs once per loop instead of once per access. This is the quick fix when the type can't be made constexpr.</li>
</ul>
<p>Measure again after the fix, because the remaining access cost differs between an executable (a link-time offset from <code>fs</code>) and a shared library loaded with <code>dlopen</code> (a call to <code>__tls_get_addr</code> under the general-dynamic model).</p>`
      },
      {
        q: `<p>An order gateway stores <code>std::vector&lt;Order&gt;</code>, where <code>Order</code> holds a <code>std::string</code> client tag plus numeric fields, and declares its own move constructor without <code>noexcept</code>. During the open, the vector grows from 1,048,576 to 2,097,152 elements and the gateway stalls. Explain what the growth does element by element and why, what <code>noexcept</code> changes, and what else you would do.</p><p>Given:</p><ul><li>Client tags are 24 characters, too long for libstdc++'s 15-character small-string buffer, so each tag owns a heap buffer.</li><li>The vector grows by doubling.</li></ul>`,
        a: `<p><strong>What growth does.</strong> When the vector is full, it allocates a buffer twice as large, transfers all 1,048,576 elements into it, destroys the old ones, and frees the old buffer. <code>vector</code> promises the strong exception guarantee for <code>push_back</code>: if the operation throws, the vector is unchanged. A move leaves the source element gutted, so if the 500,000th move threw, the old buffer would be half destroyed and the new one half built, and neither could be restored. So <code>vector</code> transfers elements with <code>std::move_if_noexcept</code>: it moves only if the move constructor is <code>noexcept</code> (or the type can't be copied), and otherwise it copies, because a failed copy leaves the old buffer intact.</p>
<p><strong>The cost here.</strong> The move constructor isn't <code>noexcept</code>, so every element is copied, and each copy of a 24-character tag allocates a new heap buffer, copies the characters, and later frees the old one. That's 1,048,576 <code>malloc</code> calls and 1,048,576 <code>free</code> calls on top of copying every element, all inside one <code>push_back</code> call during the open.</p>
<p><strong>With <code>noexcept</code>.</strong> Marking the move constructor <code>noexcept</code> (it only steals the string's pointer and copies numbers, so it can't throw) makes the growth move each element: the string's heap pointer is copied and the source is reset, with no allocation per element. A defaulted move constructor gets <code>noexcept</code> automatically when every member's move is <code>noexcept</code>, which is true for <code>std::string</code>, so deleting the hand-written one is usually the best fix. <code>static_assert(std::is_nothrow_move_constructible_v&lt;Order&gt;)</code> keeps it from regressing.</p>
<p><strong>Also:</strong> even with moves, the growth is a 2,097,152-element allocation and a pass over 1,048,576 elements in one call. Call <code>reserve</code> with the expected peak at startup so the open never reallocates, and consider keeping tags in a fixed-size <code>char</code> array or an interned id so the elements own no heap memory at all.</p>`
      }
    ]
  }
}
]);
