/* Page of the region C++ Dispatch, Runtime and Cost (cppr), registered with addPages().
   Statics, Thread-Local Storage and RTTI: function-local statics, global initialization order, thread_local, RTTI and dynamic_cast.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppr", [
{
  id: "cpp-runtime",
  region: "cppr",
  title: "Statics, Thread-Local Storage and RTTI",
  sections: [
    { id: "static", label: "Function-Local Statics and Guard Variables" },
    { id: "init-order", label: "Global Initialization Order Across Files" },
    { id: "tls", label: "Thread-Local Storage" },
    { id: "rtti", label: "RTTI and dynamic_cast" }
  ],
  body: `
<p>Some C++ features need code the compiler doesn't write inline at the point of use. A static or thread-local object has to be constructed once, before anyone reads it, and a <code>dynamic_cast</code> has to work out an object's real type at run time. This page covers the guards, start-up functions and type tables behind them, each down to the instructions and library calls. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed), and all timings are from an Intel Core i7-8565U (Whiskey Lake, a Skylake-family core) under WSL 2.</p>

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
<p>This is double-checked locking done correctly. The fast path is one byte load and a branch, and it can be a plain <code>mov</code> because loads on x86 already have acquire ordering (see <a href="#/cpp-atomics/atomic">What Atomics Compile To</a>): a thread that sees the byte set is guaranteed to also see the constructed <code>Stats</code>, which <code>__cxa_guard_release</code> wrote before setting the byte. On Arm the same load would need <code>ldar</code>. <code>__cxa_guard_acquire</code> takes a lock (a futex on Linux), checks the guard again, and either returns 1 (go construct) or waits and returns 0. The object's destructor is registered with <code>__cxa_atexit</code> after construction, so it runs at exit in reverse order of construction.</p>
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

<p class="refs">References: Itanium C++ ABI, sections on guard variables, TLS wrapper and init functions, and RTTI layout · libsupc++ (<code>guard.cc</code>, <code>tinfo.cc</code>, <code>dyncast.cc</code>) as shipped with GCC 15 · libstdc++ 15 <code>&lt;typeinfo&gt;</code> · Bryant and O'Hallaron, CS:APP, linking and <code>.init_array</code> · Stanley Lippman, Inside the C++ Object Model (RTTI) · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, glibc 2.43, timings on an Intel Core i7-8565U under WSL 2</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace-driven simulator finds out what kind of instruction it is retiring with a chain of <code>dynamic_cast</code>s. How much host time do the casts take over one run, and how much would a kind field take instead?</p><pre><code>void retire(Inst* p) {
    if (auto* ld = dynamic_cast&lt;LoadInst*&gt;(p))       retire_load(ld);
    else if (auto* st = dynamic_cast&lt;StoreInst*&gt;(p)) retire_store(st);
    else                                             retire_other(p);
}</code></pre><p>Given:</p><ul><li>Instructions retired in the run: 500,000,000</li><li>Mix: 26% loads, 11% stores, 63% other</li><li>A <code>dynamic_cast</code> whose target is the object's exact class: 6.2 ns on the host</li><li>A <code>dynamic_cast</code> that fails: 28 ns on the host</li><li>With a kind field, one <code>switch</code> on <code>p-&gt;kind</code> replaces the chain and costs 0.5 ns per instruction</li><li>No class derives from <code>LoadInst</code> or <code>StoreInst</code></li><li>Count only the type checks, not the <code>retire_*</code> calls</li></ul>`,
        a: `<ol class="steps">
<li><strong>Casts per kind.</strong> The chain tries loads first, so each kind pays for the failures in front of it.
<ul><li>A load: 1 successful cast.</li><li>A store: 1 failed cast (to <code>LoadInst</code>), then 1 successful cast.</li><li>Anything else: 2 failed casts.</li></ul></li>
<li><strong>Average per instruction.</strong> Weight each kind by its share:
<div class="math chain"><span>\\(\\displaystyle t_{\\text{load}} = 0.26 \\times 6.2\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 1.612\\ \\text{ns} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle t_{\\text{store}} = 0.11 \\times (28\\ \\text{ns} + 6.2\\ \\text{ns}) \\)</span><span>\\(\\displaystyle = 3.762\\ \\text{ns} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle t_{\\text{other}} = 0.63 \\times 2 \\times 28\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 35.28\\ \\text{ns} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle t = 1.612\\ \\text{ns} + 3.762\\ \\text{ns} + 35.28\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 40.654\\ \\text{ns} \\)</span></div></li>
<li><strong>Time for the run.</strong>
<div class="math chain"><span>\\(\\displaystyle T_{\\text{cast}} = 500{,}000{,}000 \\times 40.654 \\times 10^{-9}\\ \\text{s} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{20.3}\\ \\textbf{s} \\)</span></div></li>
<li><strong>With a kind field.</strong>
<div class="math chain"><span>\\(\\displaystyle T_{\\text{kind}} = 500{,}000{,}000 \\times 0.5 \\times 10^{-9}\\ \\text{s} \\)</span><span>\\(\\displaystyle = \\mathbf{0.25}\\ \\textbf{s} \\)</span></div></li>
<li><strong>Where the time goes.</strong> The "other" instructions account for 35.28 ns of the 40.654 ns average, about 87%, and all of it is failed casts. A cast to the exact class is settled by one comparison, while a failed one has to search the object's whole class hierarchy before it can say no. So reordering the chain doesn't help much: the instructions that match neither class always pay for both failures.</li>
<li><strong>The replacement.</strong> Set a <code>kind</code> field once at decode and switch on it, then use <code>static_cast</code> to the derived type, which compiles to nothing here. A virtual <code>retire()</code> is the other natural design, and it stays correct when someone adds a kind and forgets the switch.</li>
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
        q: `<p>A profile of a pricing engine shows 4% of cycles in a symbol called "TLS init function for g_scratch", called from a hot loop that reads a field of <code>g_scratch</code>. The variable is declared <code>extern thread_local Scratch g_scratch;</code> in a header and defined as <code>thread_local Scratch g_scratch;</code> in one .cpp file, where <code>Scratch</code> has a user-written constructor that zeroes some buffers. Explain where the call comes from and why the compiler can't remove it, and give two fixes.</p>`,
        a: `<p><strong>Where it comes from.</strong> A <code>thread_local</code> object with a dynamic initializer (a constructor that isn't <code>constexpr</code>) must be constructed in each thread the first time that thread uses it, so it's lazily initialized like a function-local static, but per thread. Code in other files sees only the <code>extern</code> declaration and can't know whether the defining file needs that initialization. The Itanium ABI therefore routes every access from another file through a TLS wrapper function (<code>_ZTW</code> plus the mangled name), which calls the defining file's TLS init function (<code>_ZTH</code>) if it exists. The init function checks a per-thread guard and runs the constructor once. At <code>-O2</code> the wrapper inlines, but the call to the init function remains at every access, followed by the <code>fs:</code>-relative load.</p>
<p><strong>Why it stays.</strong> The guard check lives in another translation unit, so the compiler can't see that it becomes a no-op after the first call, and it can't hoist the call out of the loop either, because it's an opaque function call that might, as far as the compiler knows, change memory.</p>
<p><strong>Fixes:</strong></p>
<ul>
<li>Make the initialization static: give <code>Scratch</code> a <code>constexpr</code> constructor (or rely on zero-initialization, since thread-local storage starts zeroed) and declare <code>constinit thread_local Scratch g_scratch;</code> in the header's <code>extern</code> declaration too. The compiler then knows there is no dynamic initialization, and the access becomes a load of the offset from the GOT plus one <code>fs:</code>-relative <code>mov</code>, with no call.</li>
<li>Take the address once: <code>Scratch&amp; s = g_scratch;</code> before the hot loop and use <code>s</code> inside. The init call runs once per loop instead of once per access. This is the quick fix when the type can't be made constexpr.</li>
</ul>
<p>Measure again after the fix, because the remaining access cost differs between an executable (a link-time offset from <code>fs</code>) and a shared library loaded with <code>dlopen</code> (a call to <code>__tls_get_addr</code> under the general-dynamic model).</p>`
      }
    ]
  }
}
]);
