/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Runtime Machinery: exceptions, static and thread-local initialization, RTTI, atomics.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-runtime",
  region: "cpph",
  title: "Runtime Machinery",
  sections: [{ id: "new", label: "new and delete" }, { id: "eh", label: "Exceptions and Unwinding" }, { id: "static", label: "Static Initialization" }, { id: "rtti", label: "RTTI and dynamic_cast" }, { id: "vs-c", label: "Rules That Differ from C" }, { id: "atomic", label: "Atomics" }],
  body: `
<h3 id="sec-new">new and delete</h3>
<pre><code>Cache* c = new Cache(1024, 8);
<span class="cm">// void* mem = operator new(sizeof(Cache));   calls malloc, throws std::bad_alloc on NULL</span>
<span class="cm">// Cache::Cache((Cache*)mem, 1024, 8);         if this throws, operator delete(mem) runs</span>

delete c;
<span class="cm">// Cache::~Cache(c);</span>
<span class="cm">// operator delete(c, sizeof(Cache));          calls free</span></code></pre>
<ul>
<li><code>new</code> is allocation plus construction, and the two halves can be used separately. <em>Placement new</em>, <code>new (buf) T(args)</code>, constructs in memory you already have, with no allocation. That's how <code>vector</code> builds elements in its spare capacity and how a pool allocator works.</li>
<li><code>new T[n]</code> for a type with a non-trivial destructor stores n in a <em>cookie</em> (8 B on x86-64) just before the array, so <code>delete[]</code> knows how many destructors to run. Mixing <code>delete</code> and <code>delete[]</code> reads the wrong address, which is undefined behavior.</li>
<li><code>vector</code>, <code>make_unique</code>, <code>string</code> and every node container end in <code>operator new</code>. Replacing the global <code>operator new</code> with one that counts calls is a quick way to find the allocations in a simulator's per-cycle loop.</li>
</ul>
<h3 id="sec-eh">Exceptions and Unwinding</h3>
<p>GCC and Clang use the "zero-cost" table-based model: the path that doesn't throw runs no extra instructions. The work moves into tables and into the throw itself.</p>
<ul>
<li><strong>Tables:</strong> <code>.eh_frame</code> describes how to restore each function's caller frame from any instruction. <code>.gcc_except_table</code> lists, for each call site, the <em>landing pad</em> to jump to if that call throws: code that runs destructors for the live locals, or a <code>catch</code> block.</li>
<li><strong>A throw</strong> calls <code>__cxa_allocate_exception</code> (a heap allocation) and <code>__cxa_throw</code>. The unwinder then walks the stack twice: phase 1 searches up the frames for a matching <code>catch</code> without changing anything, and phase 2 walks back down, running each frame's landing pad. The cost is thousands of cycles or more, growing with stack depth.</li>
<li><strong>What the normal path still pays:</strong> landing pads make the binary bigger (GCC moves them to a cold section). The compiler also has to assume any call not marked <code>noexcept</code> might throw and keep the state each landing pad needs, which limits some optimizations.</li>
<li><strong><code>noexcept</code></strong> lets the compiler drop the cleanup around calls to that function. If a <code>noexcept</code> function throws anyway, <code>std::terminate</code> runs.</li>
<li><strong>Where to use them:</strong> configuration errors and bad trace files at startup, not per-cycle control flow. Many simulators and game engines build with <code>-fno-exceptions</code>, where a failed <code>new</code> aborts.</li>
</ul>
<h3 id="sec-static">Static Initialization</h3>
<p>A function-local <code>static</code> is constructed the first time control reaches it, and C++11 guarantees that's thread-safe. GCC implements it with a guard variable:</p>
<pre><code>Stats&amp; stats() {
    static Stats s;            <span class="cm">// constructed on the first call</span>
    return s;
}

<span class="cm">// What GCC generates, written as C</span>
static uint64_t guard;         <span class="cm">// first byte: 1 once s is constructed</span>
if (!__atomic_load_n((char*)&amp;guard, __ATOMIC_ACQUIRE)) {   <span class="cm">// fast path: a load and a branch</span>
    if (__cxa_guard_acquire(&amp;guard)) {                     <span class="cm">// takes a lock, checks again</span>
        Stats_ctor(&amp;s);
        __cxa_guard_release(&amp;guard);
        __cxa_atexit(Stats_dtor, &amp;s, &amp;__dso_handle);       <span class="cm">// destructor runs at exit</span>
    }
}
return s;</code></pre>
<ul>
<li><strong>Globals</strong> with a constructor or a non-constant initializer run before <code>main</code>, from the <code>.init_array</code> section. Within one .cpp file they run in definition order. Across files the order is unspecified, so a global that reads another file's global during its construction may see it still zero. That's the <em>static initialization order fiasco</em>.</li>
<li>Two fixes: a function-local static, as above, which is constructed on first use, or <code>constinit</code> / <code>constexpr</code> (C++20), which forces initialization at compile time into <code>.data</code> with no code at all.</li>
<li>Static destructors run after <code>main</code> returns, in reverse order of construction.</li>
</ul>
<h3 id="sec-rtti">RTTI and dynamic_cast</h3>
<ul>
<li><code>typeid(*p)</code> reads the <code>type_info</code> pointer stored in the vtable just before the first function slot, so it works only on classes with virtual functions.</li>
<li><code>dynamic_cast&lt;Core*&gt;(p)</code> calls the runtime function <code>__dynamic_cast</code>, which walks the class-hierarchy description that <code>type_info</code> points to. That's a function call plus a search, far more than a pointer compare.</li>
<li>In hot code, store a kind enum in the base class or call a virtual function instead. <code>-fno-rtti</code> removes the type information and forbids <code>dynamic_cast</code> and <code>typeid</code>.</li>
</ul>
<h3 id="sec-vs-c">Rules That Differ from C</h3>
<div class="tbl"><table>
<thead><tr><th>Code</th><th>C</th><th>C++</th></tr></thead>
<tbody>
<tr><td>Read a <code>union</code> member other than the one last written</td><td>allowed: reinterprets the bytes</td><td>undefined behavior. Use <code>std::bit_cast</code> (C++20) or <code>memcpy</code>, which compile to the same single move</td></tr>
<tr><td><code>int* p = malloc(n);</code></td><td>compiles</td><td>error: <code>void*</code> doesn't convert implicitly</td></tr>
<tr><td><code>sizeof('a')</code></td><td>4 B: the literal is an <code>int</code></td><td>1 B: the literal is a <code>char</code></td></tr>
<tr><td><code>const int kWays = 8;</code> at file scope</td><td>external linkage</td><td>internal linkage: each .cpp file gets its own copy, so it's safe in a header</td></tr>
<tr><td><code>void f();</code></td><td>unspecified parameters (before C23)</td><td>no parameters</td></tr>
<tr><td><code>restrict</code>, variable-length arrays</td><td>standard</td><td>not standard. Use <code>__restrict</code> and <code>std::vector</code></td></tr>
<tr><td>Designated initializers</td><td>any order, nested, arrays</td><td>C++20, in declaration order only, no array designators</td></tr>
</tbody>
</table></div>
<h3 id="sec-atomic">Atomics</h3>
<p><code>std::atomic&lt;T&gt;</code> and the memory orders are the same model as C11's <code>_Atomic</code> (on <a href="#/c11-ordering">C11 Memory Ordering</a>). What they compile to:</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>x86-64</th><th>AArch64</th></tr></thead>
<tbody>
<tr><td><code>load(relaxed)</code>, <code>load(acquire)</code></td><td><code>mov</code></td><td><code>ldr</code>, <code>ldar</code></td></tr>
<tr><td><code>load(seq_cst)</code></td><td><code>mov</code></td><td><code>ldar</code></td></tr>
<tr><td><code>store(relaxed)</code>, <code>store(release)</code></td><td><code>mov</code></td><td><code>str</code>, <code>stlr</code></td></tr>
<tr><td><code>store(seq_cst)</code></td><td><code>xchg</code>, or <code>mov</code> + <code>mfence</code>, depending on the compiler</td><td><code>stlr</code></td></tr>
<tr><td><code>fetch_add</code></td><td><code>lock xadd</code></td><td><code>ldadd</code> family (Armv8.1 LSE), or an <code>ldxr</code> / <code>stxr</code> retry loop</td></tr>
</tbody>
</table></div>
<p>x86's ordering is strong enough that only the <code>seq_cst</code> store needs a different instruction. On Arm the order you pick changes the instructions, so code that is correct on x86 by accident can break there.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A memory-system model does <code>Req* r = new Req{...};</code> for every L1D access and <code>delete r;</code> when it completes. <code>sizeof(Req)</code> is 56 B. A run simulates 2,000,000,000 accesses, and on the host one <code>malloc</code> plus <code>free</code> pair costs 20 ns. glibc adds an 8 B header to each request and rounds the total up to a multiple of 16 B. At most 64 requests are in flight at once, the L1D's MSHR count. Find the time spent in the allocator and the heap chunk per request, then replace the allocations.</p>`,
        a: `<ol>
<li><code>new</code> calls <code>operator new</code>, which calls <code>malloc</code>, and <code>delete</code> ends in <code>free</code>, so each access costs one pair: 2,000,000,000 accesses × 20 ns/access = 40,000,000,000 ns = 40 s of allocator time.</li>
<li>Chunk per request: 56 B + 8 B = 64 B, already a multiple of 16 B, so 64 B.</li>
<li>Replace it with a fixed pool: <code>std::array&lt;Req, 64&gt; pool;</code> plus a free list of slot indices (a 64-bit mask with <code>countr_zero</code> works). Allocating is taking a free index, and freeing is setting its bit.</li>
<li>The pool is 64 requests × 56 B/request = 3,584 B, allocated once, with 0 allocator calls per access. It also models the hardware: when the free mask is empty, the L1D is out of MSHRs and must stall.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A simulator has <code>Config g_config = load_defaults();</code> in <code>config.cpp</code>, where <code>load_defaults()</code> returns a config with <code>rob_entries</code> = 576 (Lion Cove). <code>core.cpp</code> has <code>Core g_core(g_config.rob_entries);</code> at file scope. On one machine the model runs correctly, and on a colleague's machine, built from the same source with a different build system, it runs with a 0-entry ROB. Explain, and fix it.</p>`,
        a: `<ul>
<li><strong>Both globals need code to initialize them,</strong> because each calls a function at run time. That code runs before <code>main</code>, and the order between different .cpp files is unspecified.</li>
<li><strong>Before any of it runs,</strong> all static storage is zero-initialized. If <code>core.cpp</code>'s initializer runs first, it reads <code>g_config.rob_entries</code> while it is still 0 and builds a 0-entry ROB. In practice the order follows the order of object files on the link line, which is what differs between the two build systems.</li>
<li><strong>Fix 1:</strong> replace the global with a function-local static, <code>Config&amp; config() { static Config c = load_defaults(); return c; }</code>, so the config is built the first time anyone asks for it.</li>
<li><strong>Fix 2:</strong> if the defaults are compile-time constants, make <code>load_defaults</code> <code>constexpr</code> and declare <code>constinit Config g_config = load_defaults();</code>. It's then initialized at compile time and can't be seen uninitialized.</li>
<li><strong>Best for a simulator:</strong> no globals at all. <code>main</code> parses the config and constructs the <code>Core</code> from it, so the order is visible in the code.</li>
</ul>`
      }
    ]
  }
}
]);
