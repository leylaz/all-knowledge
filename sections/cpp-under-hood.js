/* Section: C++ Under the Hood
   The region and its landing page. Each page of the region lives in its own
   file (sections/cpp-*.js), loaded after this one in index.html.
   What the compiler and runtime turn C++ into, told for a C programmer:
   the C or assembly each feature becomes and what it costs. Usage rules
   live in the next region, Using C++ and the STL (sections/cpp-stl.js).
   Sizes and layouts are for GCC and libstdc++ on x86-64 Linux unless a
   page says otherwise. */

section({
  id: "cpph",
  name: "C++ Under the Hood",
  cap: "What the compiler and runtime turn C++ into, for a C programmer",
  sections: [{ id: "from-c", label: "Coming from C" }, { id: "pages", label: "How the Pages Fit Together" }],
  body: `
<p>Almost every C++ feature compiles to something you could have written in C: a struct, a function with an extra pointer argument, a table of function pointers, a call the compiler inserts for you. These pages show that translation for each feature, so the usage rules in <a href="#/r/stl">Using C++ and the STL</a> stop being rules to memorize. Sizes and layouts are for GCC and libstdc++ on x86-64 Linux, which follow the Itanium C++ ABI (Clang on Linux and macOS follows it too, MSVC does not).</p>
<p>The fastest way to check any of it is to compile a few lines with <code>g++ -O2 -S</code>, or paste them into Compiler Explorer (godbolt.org), and read the assembly.</p>
<h3 id="sec-from-c">Coming from C</h3>
<div class="tbl"><table>
<thead><tr><th>C habit</th><th>C++ replacement</th></tr></thead>
<tbody>
<tr><td><code>malloc</code> / <code>free</code></td><td><code>std::vector</code>, <code>std::make_unique</code></td></tr>
<tr><td><code>#define LINE 64</code></td><td><code>constexpr size_t kLine = 64;</code></td></tr>
<tr><td>function-like macros</td><td><code>constexpr</code> or <code>inline</code> functions, templates</td></tr>
<tr><td>function pointer + <code>void*</code> context</td><td>lambda, template parameter, <code>std::function</code></td></tr>
<tr><td><code>typedef struct { ... } X;</code></td><td><code>struct X { ... };</code> (the name is already a type)</td></tr>
<tr><td>out-parameters for extra results</td><td>return a <code>std::pair</code>, a struct or <code>std::optional</code></td></tr>
<tr><td><code>-1</code> as "not found"</td><td><code>std::optional</code></td></tr>
<tr><td><code>qsort</code></td><td><code>std::sort</code> (the comparator inlines)</td></tr>
<tr><td>pointer for "may modify"</td><td>reference <code>T&amp;</code> (never null, never re-bound)</td></tr>
<tr><td>variable-length arrays</td><td>not standard C++: use <code>std::vector</code></td></tr>
</tbody>
</table></div>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/cpp-objects">Objects and Calls</a>: member functions and <code>this</code>, name mangling, references, where constructors and destructors run, how objects are returned, and what a move really copies.</li>
<li><a href="#/cpp-dispatch">Dispatch and Generics</a>: vtables, template instantiation and the linker, lambdas as structs, <code>std::function</code>, and <code>std::variant</code>.</li>
<li><a href="#/cpp-runtime">Runtime Machinery</a>: <code>new</code> and <code>delete</code>, exceptions and unwinding, static initialization, RTTI, the rules that differ from C, and atomics.</li>
<li><a href="#/cpp-containers">Containers in Memory</a>: the size of each container's handle, where its elements live, vector growth, short strings, nodes, smart pointers, heaps, and deques.</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Arm Neoverse N1's 1,280-entry, 5-way L2 TLB uses this class on x86-64 Linux. <code>sizeof(std::vector&lt;uint64_t&gt;)</code> is 24 B with 8 B alignment, and a pointer is 8 B. Find <code>sizeof(Tlb)</code>, say which members and functions add nothing to it, and find the size of the heap block <code>tags_</code> points to after <code>tags_.resize(1280)</code>.</p><pre><code>class Tlb {
public:
    virtual ~Tlb();
    bool lookup(uint64_t va) const;
    static inline uint64_t created = 0;
private:
    uint32_t entries_;
    uint8_t  ways_;
    std::vector&lt;uint64_t&gt; tags_;
};</code></pre>`,
        a: `<ol>
<li>The virtual destructor gives every object a vptr: 8 B at offset 0 B.</li>
<li><code>entries_</code>: 4 B at offset 8 B. <code>ways_</code>: 1 B at offset 12 B. <code>tags_</code> needs 8 B alignment, so 3 B of padding follow and it sits at offset 16 B, ending at 16 B + 24 B = 40 B.</li>
<li>40 B is a multiple of the 8 B alignment, so <code>sizeof(Tlb)</code> = 40 B.</li>
<li><code>lookup</code> is an ordinary function with a hidden <code>this</code> argument, and <code>created</code> is one global shared by all objects. Neither adds a byte.</li>
<li>Heap block: 1,280 entries × 8 B/entry = 10,240 B, allocated separately from the 40 B object.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague ports a C cycle-level model to C++ and says "C++ abstractions are zero-cost, so the port can't be slower." For each feature the port uses in its per-cycle loop, say whether it costs instructions compared with the C version, and why:</p><ul><li>non-virtual member functions</li><li>references instead of pointers</li><li>templates instead of macros</li><li>destructors of local objects (RAII)</li><li>exceptions that are never thrown</li><li>a virtual <code>tick()</code> per component</li><li><code>std::function</code> callbacks</li><li>passing <code>std::shared_ptr</code> by value</li></ul>`,
        a: `<ul>
<li><strong>Free:</strong> member functions are functions with <code>this</code> as the first argument, references are pointers in the ABI, and templates generate the same code a macro would (with type checks). Destructors run exactly the cleanup the C version wrote by hand, and a type with a trivial destructor gets no call at all.</li>
<li><strong>Nearly free:</strong> never-thrown exceptions add no instructions on the normal path, only tables and cold landing pads. They can still block some optimizations around calls that might throw, and they make the binary bigger.</li>
<li><strong>Costs:</strong> a virtual call is two dependent loads plus an indirect branch, and it blocks inlining unless the compiler can devirtualize. <code>std::function</code> adds an indirect call through its invoker and may heap-allocate the callable. A <code>shared_ptr</code> passed by value does an atomic increment and decrement per call, and as a type with a non-trivial destructor it is passed in memory, not in a register.</li>
<li>So the claim holds only for the first group. "Zero-cost" means "no worse than the hand-written C equivalent", and the C equivalent of a vtable or a refcount has the same cost. Assume the C version used direct calls throughout: then the last three features are real additions, and they matter only when they sit on the per-cycle path.</li>
</ul>`
      }
    ]
  }
}, []);
