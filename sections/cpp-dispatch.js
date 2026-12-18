/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Dispatch and Generics: vtables, inheritance layout, templates, lambdas, std::function, std::variant.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-dispatch",
  region: "cpph",
  title: "Dispatch and Generics",
  sections: [{ id: "vtable", label: "Virtual Functions: The vptr and the Vtable" }, { id: "templates", label: "Templates: One Copy per Type" }, { id: "lambdas", label: "Lambdas Are Structs" }, { id: "function", label: "std::function: Type Erasure" }, { id: "variant", label: "std::variant: A Tagged Union" }],
  body: `
<h3 id="sec-vtable">Virtual Functions: The vptr and the Vtable</h3>
<pre><code>struct Component {
    virtual ~Component();
    virtual void tick() = 0;
    uint64_t cycles;
};
struct Core : Component { void tick() override; };

<span class="cm">// Written as C</span>
struct Component_vtbl {
    void (*dtor_complete)(void* self);   <span class="cm">// destroy only</span>
    void (*dtor_deleting)(void* self);   <span class="cm">// destroy, then operator delete</span>
    void (*tick)(void* self);
};
struct Component { const struct Component_vtbl* vptr; uint64_t cycles; };
p-&gt;vptr-&gt;tick(p);

<span class="cm">// p-&gt;tick() at -O2, p in rdi</span>
mov rax, QWORD PTR [rdi]         <span class="cm">// load the vptr</span>
call QWORD PTR [rax+16]          <span class="cm">// load slot 2 and call through it</span></code></pre>
<div class="tbl"><svg viewBox="0 0 520 215" role="img" aria-label="A Core object of 16 bytes holds a vptr at offset 0 and cycles at offset 8. The vptr points into Core's vtable in read-only data, past two header entries, offset-to-top and the typeinfo pointer. From there the slots are the complete destructor at rax, the deleting destructor at rax plus 8, and Core::tick at rax plus 16." style="max-width:520px">
<defs><marker id="vtarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5">
<rect x="20" y="90" width="120" height="30"/><rect x="20" y="120" width="120" height="30"/>
</g>
<g style="fill:var(--paper);stroke:var(--muted);stroke-width:1.2">
<rect x="230" y="30" width="190" height="30" style="stroke-dasharray:4 3"/><rect x="230" y="60" width="190" height="30" style="stroke-dasharray:4 3"/>
<rect x="230" y="90" width="190" height="30"/><rect x="230" y="120" width="190" height="30"/><rect x="230" y="150" width="190" height="30"/>
</g>
<line x1="140" y1="105" x2="228" y2="105" style="stroke:var(--muted);stroke-width:1.5" marker-end="url(#vtarrow)"/>
<g style="fill:var(--ink);font-size:12px;text-anchor:middle">
<text x="80" y="80" style="font-weight:600">Core object, 16 B</text>
<text x="80" y="110">vptr</text><text x="80" y="140">cycles</text>
<text x="325" y="20" style="font-weight:600">Core's vtable (.rodata)</text>
<text x="325" y="50">offset-to-top = 0</text><text x="325" y="80">&amp;typeinfo for Core</text>
<text x="325" y="110">&amp;Core::~Core (complete)</text><text x="325" y="140">&amp;Core::~Core (deleting)</text><text x="325" y="170">&amp;Core::tick</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<text x="428" y="110">[rax]</text><text x="428" y="140">[rax+8]</text><text x="428" y="170">[rax+16]</text>
<text x="20" y="205">One vtable per class, shared by all its objects. One vptr per object.</text>
</g>
</svg></div>
<ul>
<li><strong>One vtable per class</strong>, in read-only data, with one slot per virtual function in declaration order. Each object pays one 8 B vptr at offset 0. The two entries before the address point serve <code>dynamic_cast</code> and <code>typeid</code> (on <a href="#/cpp-runtime/rtti">Runtime Machinery</a>).</li>
<li><strong>The constructor writes the vptr.</strong> While <code>Component</code>'s constructor runs, the vptr points to <code>Component</code>'s vtable, and <code>Core</code>'s constructor then overwrites it. That's why a virtual call inside a base constructor runs the base version.</li>
<li><strong>The cost</strong> is two dependent loads and an indirect branch. If the branch target predictor gets it right, that's a few cycles. The larger cost is that the compiler can't inline through the call, so constant propagation, vectorization and dead-code removal stop at it.</li>
<li><strong>Devirtualization</strong> recovers the direct call when the compiler knows the dynamic type: a local object, a class or function marked <code>final</code>, or, with <code>-flto</code>, a class nobody derives from. GCC at <code>-O2</code> also devirtualizes speculatively: it compares the loaded slot with the likely target and calls that target directly, inlined, when they match.</li>
<li><strong>Multiple inheritance</strong> gives an object one vptr per base with virtual functions, and calls through the second base go through a small <em>thunk</em> that adjusts <code>this</code> before jumping to the real function.</li>
</ul>
<h3 id="sec-templates">Templates: One Copy per Type</h3>
<p>A template is not code. The compiler generates code from it for each distinct set of template arguments that is used, a process called instantiation:</p>
<pre><code>template &lt;typename T&gt;
T max_of(const T* v, size_t n) { T m = v[0]; for (size_t i = 1; i &lt; n; ++i) m = v[i] &gt; m ? v[i] : m; return m; }

max_of&lt;uint32_t&gt;(ages, 16);     <span class="cm">// generates one function</span>
max_of&lt;uint64_t&gt;(tags, 16);     <span class="cm">// generates a second, separate function</span>
RingBuffer&lt;Inst, 224&gt; rob_skl;  <span class="cm">// and these are two unrelated classes,</span>
RingBuffer&lt;Inst, 352&gt; rob_icl;  <span class="cm">// each with its own copy of every member function used</span></code></pre>
<ul>
<li><strong>Like a macro, but typed.</strong> Each instantiation is compiled with its types and constants known, so it optimizes as well as hand-written code. The price is code size and compile time.</li>
<li><strong>Why templates live in headers:</strong> to instantiate <code>max_of&lt;uint32_t&gt;</code>, the compiler needs the body in that translation unit (.cpp file plus its headers).</li>
<li><strong>Duplicate copies are merged at link time.</strong> Every .cpp file that uses <code>max_of&lt;uint32_t&gt;</code> emits its own copy as a <em>weak</em> symbol in a COMDAT section, and the linker keeps one and discards the rest.</li>
<li><strong><code>inline</code> means the same thing for ordinary functions:</strong> "this definition may appear in several translation units, keep one". Whether a call actually gets inlined is a separate decision the optimizer makes.</li>
<li><strong>The One Definition Rule (ODR)</strong> requires all those copies to be identical. If two .cpp files see different bodies (different <code>-D</code> flags, different header versions), the linker silently keeps one, with no error.</li>
<li><strong>Only what's used is generated.</strong> A member function of a class template that is never called is never compiled, so errors in it don't show until something calls it. <code>extern template class RingBuffer&lt;Inst, 224&gt;;</code> in a header, plus one explicit instantiation in one .cpp file, stops every file from instantiating it again.</li>
</ul>
<h3 id="sec-lambdas">Lambdas Are Structs</h3>
<pre><code>uint64_t limit = 400;
auto late = [limit, &amp;stats](const Req&amp; r) { stats.n++; return r.lat &gt; limit; };

<span class="cm">// What the compiler generates</span>
struct __lambda_7 {
    uint64_t limit;                 <span class="cm">// captured by value: copied in</span>
    Stats&amp;   stats;                 <span class="cm">// captured by reference: stored as a pointer</span>
    bool operator()(const Req&amp; r) const { stats.n++; return r.lat &gt; limit; }
};
auto late = __lambda_7{limit, stats};</code></pre>
<ul>
<li><code>sizeof(late)</code> is 16 B: one 8 B copy and one 8 B pointer. A lambda that captures nothing is an empty struct, and it converts to a plain function pointer, which is how you pass one to a C API such as <code>qsort</code>.</li>
<li><strong>Every lambda expression has its own type.</strong> Passed to a template such as <code>std::sort</code>, it causes an instantiation for that type with the call to <code>operator()</code> known at compile time, so the comparison inlines. <code>qsort</code> calls through a function pointer on every comparison.</li>
<li><code>operator()</code> is <code>const</code> by default, which is why changing a by-value capture needs <code>mutable</code>.</li>
<li>Inside a member function, <code>[&amp;]</code> and <code>[=]</code> both capture <code>this</code> as a pointer. A lambda stored as a callback that outlives its object dangles either way.</li>
</ul>
<h3 id="sec-function">std::function: Type Erasure</h3>
<p><code>std::function&lt;R(Args...)&gt;</code> holds any callable with a matching signature, so its type can't depend on the callable's type. In libstdc++ it is 32 B, and it is the C pattern of a function pointer plus a <code>void*</code> context, automated:</p>
<pre><code><span class="cm">// std::function&lt;bool(const Req&amp;)&gt; in libstdc++, written as C</span>
struct function {
    union { void* heap_obj; char local[16]; } storage;            <span class="cm">// the callable, or a pointer to it</span>
    void (*manager)(void* dst, const void* src, int op);          <span class="cm">// copy, move, destroy</span>
    bool (*invoker)(const void* storage, const struct Req* r);    <span class="cm">// calls the callable</span>
};</code></pre>
<ul>
<li><strong>Storage:</strong> a callable that is trivially copyable and fits in 16 B lives inside the object. Anything else (a lambda that captures three pointers, or one that captures a <code>std::string</code>) is heap-allocated with <code>new</code>, and copying the <code>std::function</code> copies that allocation too.</li>
<li><strong>Calling</strong> is an indirect call to the invoker, which then runs the callable. The call site can't inline it, because the target isn't known until run time.</li>
<li>In hot code, take the callable as a template parameter instead (<code>template &lt;typename F&gt; void for_each_ready(F f)</code>). Keep <code>std::function</code> for callbacks registered once and called rarely.</li>
</ul>
<h3 id="sec-variant">std::variant: A Tagged Union</h3>
<pre><code>std::variant&lt;AluOp, LoadOp, BranchOp&gt; op;

<span class="cm">// Written as C</span>
struct Op {
    union { struct AluOp alu; struct LoadOp load; struct BranchOp br; } u;
    uint8_t index;                  <span class="cm">// which member is alive: 0, 1 or 2</span>
};</code></pre>
<ul>
<li><code>sizeof</code> is the largest alternative plus the index, rounded up to the strictest alignment. No heap, no vptr per object, and a <code>vector</code> of variants is one contiguous array.</li>
<li><code>std::visit</code> dispatches on the index, through a switch or a table of function pointers depending on the library and the number of alternatives. When it becomes a switch, the handlers can inline.</li>
<li>Compared with virtual functions, a variant fixes the set of types at compile time but stores objects inline. Virtual dispatch over a <code>vector&lt;unique_ptr&lt;Base&gt;&gt;</code> needs one heap allocation per object and a pointer chase per element.</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Zen 4's 320-entry ROB holds in-flight instructions in one of two ways. In both, the data members are 8 B aligned: <code>AluInst</code> has 24 B of data, <code>LoadInst</code> 48 B, and <code>BranchInst</code> 32 B. The ROB currently holds 160 ALU, 96 load, and 64 branch instructions.</p><ul><li><strong>Polymorphic:</strong> each class derives from <code>Inst</code>, which has virtual functions, and the ROB is <code>std::vector&lt;std::unique_ptr&lt;Inst&gt;&gt;</code> (8 B per pointer). Each object is a separate <code>new</code>. glibc's <code>malloc</code> adds an 8 B header to each request and rounds the total up to a multiple of 16 B.</li><li><strong>Variant:</strong> <code>std::vector&lt;std::variant&lt;AluInst, LoadInst, BranchInst&gt;&gt;</code> with a 1 B index.</li></ul><p>Find the bytes and heap allocations for each.</p>`,
        a: `<ol>
<li>Polymorphic object sizes, with an 8 B vptr in front of the data: ALU 8 B + 24 B = 32 B, load 8 B + 48 B = 56 B, branch 8 B + 32 B = 40 B.</li>
<li>Heap chunks: ALU 32 B + 8 B = 40 B, rounded up to 48 B. Load 56 B + 8 B = 64 B, already a multiple of 16 B. Branch 40 B + 8 B = 48 B.</li>
<li>Objects: 160 instructions × 48 B + 96 instructions × 64 B + 64 instructions × 48 B = 7,680 B + 6,144 B + 3,072 B = 16,896 B.</li>
<li>Pointer array: 320 entries × 8 B/entry = 2,560 B. Polymorphic total: 16,896 B + 2,560 B = 19,456 B in 320 + 1 = 321 allocations.</li>
<li>Variant entry: largest alternative 48 B + 1 B index = 49 B, rounded up to the 8 B alignment = 56 B. Total: 320 entries × 56 B/entry = 17,920 B in 1 allocation.</li>
<li>The variant ROB is about 8% smaller (17,920 B vs 19,456 B), but the bigger win is layout: a walk over it reads one contiguous array, while the polymorphic walk follows 320 pointers to objects scattered over the heap and makes an indirect call for each.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Two files in a simulator include <code>config.h</code>, which defines <code>inline int rob_size() { return ROB_SIZE; }</code>. The build compiles <code>core.cpp</code> with <code>-DROB_SIZE=512</code> (Golden Cove) and, by mistake, <code>stats.cpp</code> with <code>-DROB_SIZE=256</code> (Zen 3). The program links with no errors or warnings. What value does each file see from <code>rob_size()</code>, why does the linker not complain, and how would you prevent this class of bug?</p>`,
        a: `<ul>
<li><strong>Why it links:</strong> an <code>inline</code> function may be defined in every translation unit that uses it. Each object file carries its own copy as a weak COMDAT symbol, and the linker keeps one without comparing them. Two different bodies violate the One Definition Rule, which is undefined behavior with no diagnostic required.</li>
<li><strong>What each file sees depends on inlining.</strong> At <code>-O2</code> the call is almost certainly inlined, so <code>core.cpp</code> uses 512 entries and <code>stats.cpp</code> uses 256 entries, each from its own copy. Any call that isn't inlined (at <code>-O0</code>, or where the function's address is taken) goes to the one copy the linker kept, usually the one from the first object file on the link line. The answer can change with the optimization level or the link order.</li>
<li><strong>Symptoms:</strong> the stats code reports occupancy against a 256-entry ROB while the core fills 512 entries, so utilization looks like 200%, or a stats array indexed by ROB ID overflows.</li>
<li><strong>Prevention:</strong> don't let macros change a header's meaning per file. Put the size in one place: a <code>constexpr</code> in a single config header that every file sees identically, or a runtime value in a config object passed to both. Build with <code>-flto -Wodr</code>, which catches some ODR violations, such as mismatched type definitions, and keep per-file <code>-D</code> flags out of the build system.</li>
</ul>`
      }
    ]
  }
}
]);
