/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Dispatch and Generics: vtables, constructors and the vptr, multiple and virtual
   inheritance, devirtualization, templates, CRTP, lambdas, std::function, std::variant.
   Sizes, layouts and assembly are for GCC 15.2 and libstdc++ 15 on x86-64 Linux
   (Itanium C++ ABI), checked in WSL Ubuntu. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-dispatch",
  region: "cpph",
  title: "Dispatch and Generics",
  sections: [
    { id: "vtable", label: "Virtual Calls Through the vptr and Vtable" },
    { id: "ctor-vptr", label: "Constructors and Destructors Rewrite the vptr" },
    { id: "multiple", label: "Multiple Inheritance, this Adjustment and Thunks" },
    { id: "vbase", label: "Virtual Inheritance: Offsets Read at Run Time" },
    { id: "devirt", label: "Devirtualization: Getting the Direct Call Back" },
    { id: "templates", label: "Templates: One Copy per Type" },
    { id: "crtp", label: "CRTP: Static Polymorphism" },
    { id: "lambdas", label: "Lambdas Are Structs" },
    { id: "function", label: "std::function: Type Erasure" },
    { id: "variant", label: "std::variant: A Tagged Union" }
  ],
  body: `
<p>C++ gives you two ways to write one piece of code that works on many types. Virtual functions pick the code at run time, through a table of function pointers that every object points to. Templates pick it at compile time, by stamping out a separate copy of the code for each type. Lambdas, <code>std::function</code> and <code>std::variant</code> are built from these two mechanisms. This page shows what each one compiles to, so you can see where the cost goes. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed).</p>

<h3 id="sec-vtable">Virtual Calls Through the vptr and Vtable</h3>
<p>A call through a base-class pointer has to run the function of the object's real class, and that class is only known at run time: the same <code>Component*</code> may point to a <code>Core</code> in one call and a <code>Cache</code> in the next. In C you would solve this with a function pointer stored in the struct. C++ does the same thing, with one change that saves memory: instead of one function pointer per virtual function in every object, each object holds a single pointer, the <em>vptr</em>, to a table of function pointers shared by all objects of its class, the <em>vtable</em>.</p>
<pre><code>struct Component {
    virtual ~Component();
    virtual void tick() = 0;
    uint64_t cycles = 0;
};
struct Core : Component { void tick() override; };

<span class="cm">// The same thing written in C</span>
struct Component_vtbl {
    void (*dtor_complete)(void* self);   <span class="cm">// D1: destroy the object</span>
    void (*dtor_deleting)(void* self);   <span class="cm">// D0: destroy, then operator delete</span>
    void (*tick)(void* self);
};
struct Component { const struct Component_vtbl* vptr; uint64_t cycles; };
p-&gt;vptr-&gt;tick(p);</code></pre>
<p>The Itanium C++ ABI, which GCC and Clang follow on Linux, fixes the layout. The vptr sits at offset 0 of the object, so <code>sizeof(Core)</code> is 16 B: 8 B of vptr and 8 B of <code>cycles</code>. The vtable starts with two header entries: the <em>offset-to-top</em> (how far this vptr is from the start of the whole object, 0 here, and used with multiple inheritance below) and a pointer to the class's <code>type_info</code> object (used by <code>typeid</code> and <code>dynamic_cast</code>, on <a href="#/cpp-runtime/rtti">Runtime Machinery</a>). The vptr doesn't point at the start of the table. It points past those two entries, at the first function slot, so a call indexes forward from it and the header sits at negative offsets.</p>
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
<text x="325" y="20" style="font-weight:600">Core's vtable (.data.rel.ro)</text>
<text x="325" y="50">offset-to-top = 0</text><text x="325" y="80">&amp;typeinfo for Core</text>
<text x="325" y="110">&amp;Core::~Core (complete)</text><text x="325" y="140">&amp;Core::~Core (deleting)</text><text x="325" y="170">&amp;Core::tick</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<text x="428" y="110">[rax]</text><text x="428" y="140">[rax+8]</text><text x="428" y="170">[rax+16]</text>
<text x="20" y="205">One vtable per class, shared by all its objects. One vptr per object.</text>
</g>
</svg></div>
<p>The table GCC emitted for <code>Core</code> matches the picture, and the constructor's store shows the vptr pointing 16 B into it:</p>
<pre><code>_ZTV4Core:                         <span class="cm">// vtable for Core</span>
    .quad 0                        <span class="cm">// offset-to-top</span>
    .quad _ZTI4Core                <span class="cm">// typeinfo for Core</span>
    .quad _ZN4CoreD1Ev             <span class="cm">// Core::~Core(), complete object (D1)</span>
    .quad _ZN4CoreD0Ev             <span class="cm">// Core::~Core(), deleting (D0)</span>
    .quad _ZN4Core4tickEv          <span class="cm">// Core::tick()</span>

<span class="cm">// inside new Core: store the vptr</span>
    lea  rdx, _ZTV4Core[rip+16]    <span class="cm">// address point = vtable + 16 B</span>
    mov  QWORD PTR [rax], rdx</code></pre>
<p>Because the table holds absolute addresses, a PIE build (Ubuntu's default) puts it in <code>.data.rel.ro</code>, which the loader fills in at startup and then makes read-only. With <code>-fno-pie</code> it goes to <code>.rodata</code>.</p>
<p>Why two destructors? <code>delete p</code> on a <code>Component*</code> has to run <code>~Core</code> and then free 16 B, but the call site only knows it has a <code>Component</code>, so it can't know the size or which <code>operator delete</code> the class uses. The ABI puts that knowledge in the class: the <em>deleting</em> destructor D0 runs the destructor and then calls the right <code>operator delete</code> with the right size, and <code>delete p</code> compiles to a call through slot 1. The <em>complete-object</em> destructor D1 only destroys, for objects that aren't on the heap (a local, a member, an element of a vector). A third variant, D2 (base-object destructor), destroys a base subobject without its virtual bases. For classes with no virtual bases GCC makes D1 an alias of D2.</p>
<p>Here is a virtual call where the compiler can't guess the target, because this translation unit sees only the base class:</p>
<pre><code>uint64_t run(Component* p, int n) {
    for (int i = 0; i &lt; n; ++i) p-&gt;tick();
    return p-&gt;cycles;
}

.L3:
    mov  rax, QWORD PTR 0[rbp]     <span class="cm">// load the vptr from offset 0 of *p</span>
    add  ebx, 1
    mov  rdi, rbp                  <span class="cm">// this = p, the hidden first argument</span>
    call [QWORD PTR 16[rax]]       <span class="cm">// load slot 2 (tick) and call through it</span>
    cmp  r12d, ebx
    jne  .L3</code></pre>
<p>The cost is two dependent loads (the vptr, then the slot) and an indirect call. Both loads usually hit in L1, and the branch target buffer predicts the indirect call's target from its history (see <a href="#/fe-indirect">Indirect Branch Prediction</a>), so when the target is predictable the call costs about the same as a direct one. When objects of different classes alternate unpredictably, each wrong guess costs a full pipeline flush, about 15 to 20 cycles on Skylake by Agner Fog's microarchitecture manual. The larger cost is usually invisible in the loop itself: the compiler can't inline through the call, so it also can't keep <code>p-&gt;cycles</code> in a register, hoist work out of the loop, or vectorize it. Each iteration does a real call that may modify anything.</p>
<p>Where the vtable lives: the compiler emits it in the translation unit that defines the class's <em>key function</em>, the first virtual function that is neither inline nor pure. If the class has none (every virtual defined in the class body), every .cpp file that uses the class emits a copy as a COMDAT group and the linker keeps one, the same mechanism templates use (<a href="#/cpp-dispatch/templates">below</a>). A missing key function definition is why the linker error "undefined reference to vtable for X" names the vtable rather than the function you forgot.</p>
<p>To check: <code>g++ -O2 -S -masm=intel</code> shows the vtable as <code>_ZTV</code> plus the mangled class name, and <code>g++ -fdump-lang-class</code> writes every vtable with its slots to a <code>.class</code> file.</p>

<h3 id="sec-ctor-vptr">Constructors and Destructors Rewrite the vptr</h3>
<p>While a <code>Derived</code> object is being built, its <code>Base</code> part is constructed first, and at that moment <code>Derived</code>'s members don't exist yet. If a virtual call from <code>Base</code>'s constructor reached <code>Derived::hello</code>, that function would read members that hold garbage. C++ prevents this by making the object's dynamic type change as construction proceeds: during <code>Base</code>'s constructor the object <em>is</em> a <code>Base</code>. The mechanism is just the vptr. Each constructor stores its own class's vtable address into the vptr before running the constructor body, and each destructor stores it again before its body, on the way down.</p>
<pre><code>struct Base {
    Base();  virtual ~Base();  virtual void hello();
};
struct Derived : Base {
    Derived();  ~Derived() override;  void hello() override;
};
Base::Base() { hello(); }           <span class="cm">// runs Base::hello, never Derived::hello</span>
Base::~Base() { log("~Base"); }
void Base::hello() { log("Base"); }
Derived::Derived() { log("Derived ctor"); }
Derived::~Derived() { log("~Derived"); }

_ZN7DerivedC2Ev:                   <span class="cm">// Derived::Derived(), rdi = this</span>
    lea  rax, _ZTV4Base[rip+16]
    mov  rbx, rdi                  <span class="cm">// keep this in rbx across the calls</span>
    mov  QWORD PTR [rdi], rax      <span class="cm">// Base's constructor, inlined: vptr = Base's vtable</span>
    lea  rdi, .LC1[rip]            <span class="cm">// "Base": hello() became a direct, inlined call</span>
    call _Z3logPKc@PLT
    lea  rax, _ZTV7Derived[rip+16]
    lea  rdi, .LC4[rip]            <span class="cm">// "Derived ctor"</span>
    mov  QWORD PTR [rbx], rax      <span class="cm">// now vptr = Derived's vtable</span>
    call _Z3logPKc@PLT

_ZN7DerivedD2Ev:                   <span class="cm">// Derived::~Derived()</span>
    lea  rax, _ZTV7Derived[rip+16]
    mov  rbx, rdi
    mov  QWORD PTR [rdi], rax      <span class="cm">// vptr = Derived's vtable for the body</span>
    lea  rdi, .LC2[rip]            <span class="cm">// "~Derived"</span>
    call _Z3logPKc@PLT
    lea  rax, _ZTV4Base[rip+16]
    lea  rdi, .LC0[rip]            <span class="cm">// "~Base": Base's destructor, inlined</span>
    mov  QWORD PTR [rbx], rax      <span class="cm">// back to Base's vtable before ~Base's body</span>
    call _Z3logPKc@PLT</code></pre>
<p>Three consequences follow from these stores:</p>
<ul>
<li>A virtual call in a constructor or destructor runs the version of the class whose constructor or destructor is running, because that is the vtable the vptr holds at that instant. The compiler knows this, so it turns such calls into direct calls, as <code>hello()</code> shows above.</li>
<li>Calling a <em>pure</em> virtual function from a base constructor, indirectly through a helper so the compiler can't see it, lands on the base vtable's slot, which holds <code>__cxa_pure_virtual</code>. That prints "pure virtual method called" and calls <code>std::terminate</code>.</li>
<li>Each level of a deep hierarchy stores the vptr once on construction and once on destruction. When everything inlines, GCC deletes the dead stores (an object that never escapes needs none), so the cost is small, but each store is real when the constructors live in different .cpp files.</li>
</ul>
<p>A run of a test program with a <code>Derived</code> local prints <code>Base::hello</code>, <code>Derived::hello</code>, <code>Derived::bye</code>, <code>Base::bye</code> when each constructor calls the virtual <code>hello()</code> and each destructor calls the virtual <code>bye()</code>: each level sees its own override.</p>

<h3 id="sec-multiple">Multiple Inheritance, this Adjustment and Thunks</h3>
<p>With two polymorphic bases, the object contains both base subobjects one after the other, and each one needs its own vptr at its own offset 0, because code that holds a <code>Traced*</code> was compiled to find the vptr at <code>[rdi]</code> and the <code>events</code> field at <code>[rdi+8]</code>, whatever the full object is.</p>
<pre><code>struct Clocked { virtual void tick(); uint64_t cycles; };
struct Traced  { virtual void dump(); uint64_t events; };
struct Cache : Clocked, Traced {
    void tick() override;
    void dump() override;
    uint64_t hits;
};
static_assert(sizeof(Cache) == 40);
<span class="cm">// offset  0: vptr (Clocked part, also Cache's own)</span>
<span class="cm">// offset  8: cycles</span>
<span class="cm">// offset 16: vptr (Traced part)</span>
<span class="cm">// offset 24: events</span>
<span class="cm">// offset 32: hits</span></code></pre>
<p>Converting a <code>Cache*</code> to a <code>Traced*</code> therefore changes the pointer's value: it adds 16 B. A null pointer must stay null, though (a null <code>Cache*</code> must not turn into address 16), so a pointer conversion needs a test. A reference can't be null, so its conversion is a plain add:</p>
<pre><code>Traced* as_traced(Cache* c) { return c; }
    xor   edx, edx
    lea   rax, 16[rdi]             <span class="cm">// c + 16</span>
    test  rdi, rdi
    cmove rax, rdx                 <span class="cm">// but null stays null</span>
    ret

Traced&amp; as_traced_ref(Cache&amp; c) { return c; }
    lea   rax, 16[rdi]
    ret</code></pre>
<p>Now a virtual call through the <code>Traced*</code>. The caller passes <code>this</code> = the <code>Traced</code> subobject, but the final overrider <code>Cache::dump</code> was compiled to receive a <code>Cache*</code> and read <code>hits</code> at <code>[rdi+32]</code>. Something has to move <code>this</code> back by 16 B. The caller can't do it, because it doesn't know the object is a <code>Cache</code>. So the <code>Traced</code>-in-<code>Cache</code> vtable doesn't point at <code>Cache::dump</code> directly. It points at a <em>thunk</em>, a few instructions that fix <code>this</code> and jump:</p>
<pre><code>_ZTV5Cache:                          <span class="cm">// one symbol, two vtables back to back</span>
    .quad 0                          <span class="cm">// primary: offset-to-top 0</span>
    .quad _ZTI5Cache
    .quad _ZN5Cache4tickEv
    .quad _ZN5Cache4dumpEv
    .quad -16                        <span class="cm">// secondary (Traced in Cache): offset-to-top -16</span>
    .quad _ZTI5Cache
    .quad _ZThn16_N5Cache4dumpEv     <span class="cm">// thunk, not Cache::dump</span>

_ZThn16_N5Cache4dumpEv:              <span class="cm">// "non-virtual thunk, this - 16"</span>
    sub  rdi, 16                     <span class="cm">// Traced* back to Cache*</span>
    jmp  .LTHUNK0                    <span class="cm">// local alias of Cache::dump</span>

void dump_it(Traced* t) { t-&gt;dump(); }
    mov  rax, QWORD PTR [rdi]        <span class="cm">// Traced's vptr</span>
    jmp  [QWORD PTR [rax]]           <span class="cm">// slot 0 = dump (a tail call)</span></code></pre>
<p>The mangled name says what the thunk does: <code>Th</code> is a non-virtual thunk and <code>n16</code> means "subtract 16". The secondary vtable's offset-to-top of −16 is what <code>dynamic_cast&lt;void*&gt;</code> adds to get back from any subobject to the start of the whole object. The costs: every object pays an extra 8 B vptr per polymorphic base beyond the first, constructors store every vptr, pointer conversions carry a null test, and calls through the second base pay an extra jump. A practical trap follows too: <code>(void*)t == (void*)&amp;c</code> is false even though <code>t == &amp;c</code> is true, because the second comparison converts <code>&amp;c</code> to <code>Traced*</code> first. Code that uses addresses as identity (a hash set of <code>void*</code>) must normalize them first.</p>

<h3 id="sec-vbase">Virtual Inheritance: Offsets Read at Run Time</h3>
<p>Virtual inheritance solves the diamond: <code>Reader</code> and <code>Writer</code> both derive from <code>Port</code>, and <code>RwPort</code> derives from both, but should contain one <code>Port</code>, not two. The catch is that the shared <code>Port</code> can't sit at a fixed offset from <code>Reader</code>. In a standalone <code>Reader</code> it sits right after <code>Reader</code>'s own fields, but inside an <code>RwPort</code> it comes after <code>Writer</code> as well. Code compiled for <code>Reader*</code> must work for both.</p>
<pre><code>struct Port { virtual ~Port() {} uint64_t id = 1; };
struct Reader : virtual Port { uint64_t rd = 2; };
struct Writer : virtual Port { uint64_t wr = 3; };
struct RwPort : Reader, Writer { uint64_t both = 4; };
static_assert(sizeof(Reader) == 32);   <span class="cm">// vptr, rd, then Port at 16: vptr, id</span>
static_assert(sizeof(RwPort) == 56);   <span class="cm">// Reader 0..15, Writer 16..31, both 32, Port at 40</span>

uint64_t get_id(Reader* r) { return r-&gt;id; }
    mov  rax, QWORD PTR [rdi]          <span class="cm">// Reader's vptr</span>
    mov  rax, QWORD PTR -24[rax]       <span class="cm">// virtual-base offset of Port, stored in the vtable</span>
    mov  rax, QWORD PTR 8[rdi+rax]     <span class="cm">// Port::id at Port + 8</span>
    ret</code></pre>
<p>The offset of the virtual base is stored in the vtable, at a negative index before offset-to-top (here at −24 from the address point). It reads 16 B for a <code>Reader</code> object and 40 B for the <code>Reader</code> inside an <code>RwPort</code>, which a test program confirms. So every access to a member of a virtual base costs a load of the vptr and a load of the offset before the real load, where a normal base costs nothing.</p>
<p>Construction gets harder too. When <code>RwPort</code>'s constructor runs <code>Reader</code>'s constructor, <code>Reader</code>'s vptr must already show the virtual-base offset for <em>RwPort</em>'s layout (40 B), not the standalone one (16 B), or <code>Reader</code>'s constructor body would find <code>Port</code> in the wrong place. GCC emits special <em>construction vtables</em> for "<code>Reader</code> inside <code>RwPort</code>" and a <em>VTT</em> (virtual table table), a table of the vtable pointers each base constructor must install. The base-object constructor of a class with virtual bases receives the VTT as a hidden second argument, in <code>rsi</code>:</p>
<pre><code>_ZN6ReaderC2Ev:                       <span class="cm">// Reader::Reader(), base-object version</span>
    mov  rax, QWORD PTR [rsi]         <span class="cm">// vptr for Reader, taken from the VTT</span>
    mov  rdx, QWORD PTR 8[rsi]        <span class="cm">// vptr for its Port</span>
    mov  QWORD PTR [rdi], rax
    mov  rax, QWORD PTR -24[rax]      <span class="cm">// where is Port in this layout?</span>
    mov  QWORD PTR [rdi+rax], rdx
    mov  QWORD PTR 8[rdi], 2          <span class="cm">// rd = 2</span>
    ret</code></pre>
<p>Its sibling <code>_ZN6ReaderC1Ev</code>, the complete-object constructor, also builds the <code>Port</code> and uses fixed offsets. <code>-fdump-lang-class</code> shows the VTT for <code>RwPort</code> with 7 entries and a 15-entry vtable. In short, virtual inheritance costs a load chain on every virtual-base access, two constructor and destructor variants, extra tables, and extra vptrs. Use it for interface-like diamonds, not in data structures on a hot path.</p>

<h3 id="sec-devirt">Devirtualization: Getting the Direct Call Back</h3>
<p>The indirect call isn't the expensive part, the lost inlining is. So GCC works hard to prove, or bet, which function a virtual call reaches. It has three ways:</p>
<ol>
<li><strong>The dynamic type is known.</strong> A local object, an object just created with <code>new</code>, or a class or function marked <code>final</code> leaves only one possible target. With <code>struct Core final : Component</code>, a call through <code>Core*</code> becomes <code>call _ZN4Core4tickEv</code>, a direct call that can be inlined if the body is visible, because no class can derive from <code>Core</code> and override <code>tick</code>.</li>
<li><strong>Speculation.</strong> If the compiler sees only one class that overrides the function, it bets on it. It loads the slot as usual, compares it with the address it expects, and runs an inlined copy of that function when they match (<code>-fdevirtualize-speculatively</code>, on at <code>-O2</code>):
<pre><code>void step(Component* p) { p-&gt;tick(); }    <span class="cm">// Core is the only override this TU sees</span>
    mov  rax, QWORD PTR [rdi]              <span class="cm">// vptr</span>
    lea  rdx, _ZN4Core4tickEv[rip]         <span class="cm">// the guess</span>
    mov  rax, QWORD PTR 16[rax]            <span class="cm">// the real slot</span>
    cmp  rax, rdx
    jne  .L4
    add  QWORD PTR 8[rdi], 1               <span class="cm">// Core::tick inlined: cycles += 1</span>
    ret
.L4:
    jmp  rax                               <span class="cm">// guess wrong: ordinary indirect call</span></code></pre>
With <code>-fno-devirtualize-speculatively</code> the same function is two instructions, <code>mov rax, [rdi]</code> and <code>jmp [QWORD PTR 16[rax]]</code>. The guard costs a compare and a predictable branch, and in exchange the body is inlined.</li>
<li><strong>Whole-program knowledge.</strong> With <code>-flto</code>, the optimizer sees every translation unit at link time. In a test where <code>Core</code> was defined in one .cpp file, the loop calling <code>tick</code> in a second, and <code>main</code> in a third, the separate build kept <code>call [QWORD PTR [rax+0x10]]</code>, while the LTO build inlined the loop into <code>main</code> and guarded <code>cycles += 3</code> with the same compare against <code>Core::tick</code>.</li>
</ol>
<p><code>-fdevirtualize</code> (the non-speculative form, also on at <code>-O2</code>) is what does the first kind. The practical rules: mark leaf classes <code>final</code> when nothing should derive from them, keep hot hierarchies in one translation unit or build with LTO, and check the result in the assembly by looking for <code>call [QWORD PTR ...]</code>.</p>

<h3 id="sec-templates">Templates: One Copy per Type</h3>
<p>A template is a recipe, not code. Nothing is compiled until something uses it with concrete arguments. Then the compiler <em>instantiates</em> it: it substitutes the types and compiles the result like hand-written code, with every type and constant known, so it inlines and optimizes fully. That's the reason templates beat virtual dispatch on speed, and also the source of their costs.</p>
<pre><code>template &lt;typename T&gt;
T max_of(const T* v, std::size_t n) {
    T m = v[0];
    for (std::size_t i = 1; i &lt; n; ++i) m = v[i] &gt; m ? v[i] : m;
    return m;
}
max_of&lt;uint32_t&gt;(ages, 16);    <span class="cm">// instantiates one function</span>
max_of&lt;uint64_t&gt;(tags, 16);    <span class="cm">// and a second, separate one</span></code></pre>
<p><strong>Instantiation happens per translation unit.</strong> To instantiate <code>max_of&lt;uint32_t&gt;</code> the compiler needs the body, which is why templates live in headers. So every .cpp file that uses <code>max_of&lt;uint32_t&gt;</code> compiles its own copy. Linking several copies of a normal function would fail with "multiple definition", so GCC marks each instantiation as a <em>weak</em> symbol and puts it in its own <em>COMDAT group</em>, a section the linker keeps once per name and discards for every other object file:</p>
<pre><code>$ g++ -O2 -S a.cpp        <span class="cm"># the section directive for the instantiation</span>
    .section .text._Z6max_ofIjET_PKS0_m,"axG",@progbits,_Z6max_ofIjET_PKS0_m,comdat
    .weak    _Z6max_ofIjET_PKS0_m

$ nm -C a.o b.o            <span class="cm"># both files compiled max_of&lt;unsigned int&gt;</span>
a.o:  W unsigned int max_of&lt;unsigned int&gt;(unsigned int const*, unsigned long)
b.o:  W unsigned int max_of&lt;unsigned int&gt;(unsigned int const*, unsigned long)
b.o:  W unsigned long max_of&lt;unsigned long&gt;(unsigned long const*, unsigned long)

$ nm -C ab | grep max_of   <span class="cm"># linked: one copy of each</span>
0000000000001260 W unsigned int max_of&lt;unsigned int&gt;(unsigned int const*, unsigned long)
00000000000012c0 W unsigned long max_of&lt;unsigned long&gt;(unsigned long const*, unsigned long)</code></pre>
<p>In that test, function pointers to <code>max_of&lt;uint32_t&gt;</code> taken in <code>a.cpp</code> and <code>b.cpp</code> compared equal at run time, because only one copy survived. The linker keeps whichever copy it sees first and never compares them. If two files compiled different bodies (different <code>-D</code> flags, different header versions), it silently keeps one. That breaks the <em>One Definition Rule</em>, and nothing reports it. Inline functions work the same way, which is what <code>inline</code> means to the linker: "this definition may appear in several object files, keep one."</p>
<p><strong>One copy per type is real code.</strong> <code>vector&lt;int&gt;</code> and <code>vector&lt;long&gt;</code> share no machine code, even when the instructions come out identical. A test program with <code>std::map&lt;uint64_t, string&gt;</code>, <code>std::map&lt;uint32_t, string&gt;</code> and <code>std::map&lt;string, uint64_t&gt;</code> contains three copies of the tree's <code>_M_erase</code>, each 0x2ee = 750 B, plus three copies of the insert path. To find what bloats a binary, sort its symbols by size:</p>
<pre><code>$ nm -C --size-sort -S bloat | tail -3    <span class="cm"># size is the second column, names trimmed</span>
0000000000001a50 00000000000002ee t std::_Rb_tree&lt;std::string, ...&gt;::_M_erase(...)
0000000000001da0 00000000000002ee t std::_Rb_tree&lt;unsigned int, ...&gt;::_M_erase(...)
00000000000020f0 00000000000002ee t std::_Rb_tree&lt;unsigned long, ...&gt;::_M_erase(...)</code></pre>
<p>Bloat costs instruction cache and iTLB space, and compile time grows with every instantiation in every file. The fixes, from cheapest:</p>
<ul>
<li><strong><code>extern template</code></strong> in the header, plus one <em>explicit instantiation</em> in one .cpp file, stops every other file from compiling its own copy, which saves compile time. With <code>extern template uint32_t max_of&lt;uint32_t&gt;(const uint32_t*, std::size_t);</code>, <code>nm</code> shows the symbol as <code>U</code> (undefined, to be found at link time), and the link fails with "undefined reference" until a file says <code>template uint32_t max_of&lt;uint32_t&gt;(const uint32_t*, std::size_t);</code>. The cost is inlining. For a function template that isn't <code>inline</code>, the declaration stops the compiler from instantiating the body in this file at all, so every call becomes a real call (<code>jmp _Z6max_ofIjET_PKS0_m@PLT</code> at <code>-O2</code>). Templates marked <code>inline</code>, and member functions defined inside a class template, are still instantiated for inlining, so keep small hot templates <code>inline</code> or out of the <code>extern template</code> list.</li>
<li><strong>Hoisting</strong> the code that doesn't depend on <code>T</code> into a non-template base or helper, so it's compiled once. libstdc++'s red-black tree does this: rebalancing lives in the non-template <code>_Rb_tree_insert_and_rebalance</code> in the shared library.</li>
<li><strong>Type erasure</strong> for the cold parts (a virtual interface, a function pointer), so only the hot inner loop is a template.</li>
</ul>
<p>Only what's used is instantiated: a member function of a class template that nobody calls is never compiled, so an error in its body stays hidden until something calls it.</p>

<h3 id="sec-crtp">CRTP: Static Polymorphism</h3>
<p>Sometimes you want the structure of a base class with virtual hooks, but every call site knows the concrete type, so paying for run-time dispatch is waste. The <em>curiously recurring template pattern</em> passes the derived class to its base as a template argument. The base then calls the derived implementation through a <code>static_cast</code>, which the compiler resolves at compile time: there is no vptr, no table and no indirect call.</p>
<pre><code><span class="cm">// Dynamic: one function works for any Pred, chosen at run time</span>
struct Pred { virtual ~Pred() {} virtual bool predict(uint64_t pc) = 0; };
struct Bimodal : Pred {
    uint8_t ctr[4096];
    bool predict(uint64_t pc) override { return ctr[pc % 4096] &gt;= 2; }
};
int count_taken_v(Pred&amp; p, const uint64_t* pcs, int n) {
    int t = 0;
    for (int i = 0; i &lt; n; ++i) t += p.predict(pcs[i]);
    return t;
}

<span class="cm">// Static: the base knows the derived type at compile time</span>
template &lt;typename D&gt; struct PredBase {
    bool predict(uint64_t pc) { return static_cast&lt;D*&gt;(this)-&gt;predict_impl(pc); }
};
struct BimodalS : PredBase&lt;BimodalS&gt; {
    uint8_t ctr[4096];
    bool predict_impl(uint64_t pc) { return ctr[pc % 4096] &gt;= 2; }
};
template &lt;typename D&gt;
int count_taken_s(PredBase&lt;D&gt;&amp; p, const uint64_t* pcs, int n) { <span class="cm">/* same loop */</span> }</code></pre>
<p>The two loops, side by side. GCC saw that <code>Bimodal</code> is the only override in the file, so it speculated on the virtual version, which leaves a vptr load, a slot load and a compare in every iteration. The CRTP version is just the work:</p>
<div class="tbl"><table>
<thead><tr><th>Virtual loop (speculatively devirtualized)</th><th>CRTP loop</th></tr></thead>
<tbody><tr><td><pre><code>.L7:
  mov  rax, QWORD PTR 0[rbp]   <span class="cm">// vptr</span>
  mov  rsi, QWORD PTR [rbx]    <span class="cm">// pcs[i]</span>
  mov  rax, QWORD PTR 16[rax]  <span class="cm">// slot</span>
  cmp  rax, r13                <span class="cm">// == Bimodal::predict?</span>
  je   .L11
  mov  rdi, rbp
  add  rbx, 8
  call rax                     <span class="cm">// other class</span>
  ...
.L11:
  and  esi, 4095
  cmp  BYTE PTR 8[rbp+rsi], 1  <span class="cm">// ctr at +8, after the vptr</span>
  seta al
  add  rbx, 8
  movzx eax, al
  add  r12d, eax
  cmp  r14, rbx
  je   .L3</code></pre></td><td><pre><code>.L14:
  mov  rax, QWORD PTR [rsi]    <span class="cm">// pcs[i]</span>
  and  eax, 4095
  cmp  BYTE PTR [rdi+rax], 1   <span class="cm">// ctr at +0, no vptr</span>
  seta al
  add  rsi, 8
  movzx eax, al
  add  edx, eax
  cmp  rsi, rcx
  jne  .L14</code></pre></td></tr></tbody>
</table></div>
<p>The CRTP object is also 8 B smaller, with no vptr. The price is that <code>PredBase&lt;BimodalS&gt;</code> and <code>PredBase&lt;GShare&gt;</code> are unrelated types, so you can't put both in one container or choose between them from a config file at run time without a template parameter all the way up, or a <code>std::variant</code> (<a href="#/cpp-dispatch/variant">below</a>). C++23's "deducing this" (<code>template &lt;class Self&gt; bool predict(this Self&amp; self, uint64_t pc)</code>) gives the same code with less ceremony.</p>

<h3 id="sec-lambdas">Lambdas Are Structs</h3>
<p>C callbacks pass a function pointer plus a <code>void*</code> context, and the callee can't inline either. A lambda bundles the code and the context into one object whose type the compiler knows. The compiler turns each lambda expression into an unnamed struct: each capture becomes a member, and the body becomes <code>operator()</code>.</p>
<pre><code>uint64_t limit = 400;
Stats stats;
auto late = [limit, &amp;stats](const Req&amp; r) { stats.n++; return r.lat &gt; limit; };

<span class="cm">// What the compiler generates, roughly</span>
struct __lambda_7 {
    uint64_t limit;                     <span class="cm">// captured by value: a copy</span>
    Stats&amp;   stats;                     <span class="cm">// captured by reference: stored as a pointer</span>
    bool operator()(const Req&amp; r) const { stats.n++; return r.lat &gt; limit; }
};
auto late = __lambda_7{limit, stats};
static_assert(sizeof(late) == 16);      <span class="cm">// 8 B copy + 8 B pointer</span></code></pre>
<p>Several rules fall out of the struct:</p>
<ul>
<li><code>operator()</code> is <code>const</code> by default, so the body can't modify a by-value capture. <code>mutable</code> removes the <code>const</code>. Writing <code>stats.n++</code> works anyway, because the member is a reference and the <code>const</code> applies to the reference, not to the <code>Stats</code> it refers to.</li>
<li>A lambda that captures nothing is an empty struct, and <code>sizeof</code> is 1 B, as for any empty class. Since its <code>operator()</code> doesn't use <code>this</code>, the compiler also gives it a conversion to a plain function pointer, which is how you hand one to a C API such as <code>qsort</code> or <code>pthread_create</code>.</li>
<li>Inside a member function, <code>[=]</code> and <code>[&amp;]</code> both capture <code>this</code> as a pointer member, not a copy of the object. A lambda stored as a callback that outlives its object dangles either way. <code>[*this]</code> (C++17) copies the object. C++20 deprecates the implicit <code>this</code> capture through <code>[=]</code> (GCC warns), because it looks like a copy and isn't. Write <code>[=, this]</code> to say you mean the pointer.</li>
<li>Every lambda expression has its own type, even two with identical text. Passing one to a template therefore creates an instantiation for that exact type.</li>
</ul>
<p>That last rule is why <code>std::sort</code> with a lambda beats <code>qsort</code>. <code>std::sort</code> is a template, and its instantiation for the lambda's type calls <code>operator()</code> on a known type, so the comparison inlines into the sorting loop. <code>qsort</code> is compiled once inside glibc and receives the comparator as a function pointer, so it makes an indirect call for every comparison, about n log<sub>2</sub> n calls. In the assembly for the two versions, the only calls in <code>std::sort</code>'s code are to its own recursive helper <code>__introsort_loop&lt;..., sort_cpp(...)::{lambda...}&gt;</code> and to <code>memmove</code>, while the C version is:</p>
<pre><code>void sort_c(Order* o, std::size_t n) { std::qsort(o, n, sizeof(Order), cmp); }
    lea  rcx, _ZL3cmpPKvS0_[rip]       <span class="cm">// address of cmp, called back for each comparison</span>
    mov  edx, 16
    jmp  qsort@PLT</code></pre>

<h3 id="sec-function">std::function: Type Erasure</h3>
<p>Every lambda has a different type, so you can't store two of them in one <code>vector</code>, or keep one as a class member without making the whole class a template. <code>std::function&lt;R(Args...)&gt;</code> has one fixed type that can hold any callable with a matching signature. That's <em>type erasure</em>: the concrete type disappears from the interface, and the object keeps function pointers that know how to call, copy and destroy it. In libstdc++ (<code>bits/std_function.h</code>) the object is 32 B:</p>
<pre><code><span class="cm">// libstdc++ 15, trimmed</span>
union _Nocopy_types { void* _M_object; const void* _M_const_object;
                      void (*_M_function_pointer)(); void (_Undefined_class::*_M_member_pointer)(); };
union _Any_data { _Nocopy_types _M_unused; char _M_pod_data[sizeof(_Nocopy_types)]; };  <span class="cm">// 16 B</span>

class _Function_base {
    static const size_t _M_max_size  = sizeof(_Nocopy_types);      <span class="cm">// 16 B: a member pointer is 2 words</span>
    static const size_t _M_max_align = __alignof__(_Nocopy_types); <span class="cm">// 8 B</span>
    _Any_data     _M_functor;        <span class="cm">// offset 0:  the callable itself, or a pointer to it on the heap</span>
    _Manager_type _M_manager;        <span class="cm">// offset 16: clone, destroy, get type_info, get pointer</span>
};
class function&lt;R(Args...)&gt; : _Function_base {
    _Invoker_type _M_invoker;        <span class="cm">// offset 24: calls the callable</span>
};</code></pre>
<p>The callable is stored inside <code>_M_functor</code> only when <code>__stored_locally</code> is true:</p>
<pre><code>static const bool __stored_locally =
    (__is_location_invariant&lt;_Functor&gt;::value        <span class="cm">// is_trivially_copyable</span>
     &amp;&amp; sizeof(_Functor) &lt;= _M_max_size              <span class="cm">// at most 16 B</span>
     &amp;&amp; __alignof__(_Functor) &lt;= _M_max_align        <span class="cm">// alignment at most 8 B</span>
     &amp;&amp; (_M_max_align % __alignof__(_Functor) == 0));</code></pre>
<p>So a lambda that captures two pointers or two integers fits, and one that captures three, or a <code>std::string</code> (not trivially copyable), is allocated on the heap with <code>new</code>. The trivially-copyable requirement exists because libstdc++ moves and swaps a <code>std::function</code> by copying the 16 B of <code>_M_functor</code> as raw bytes. That's only safe for objects whose bytes can be copied without running any code. Counting calls to <code>operator new</code> confirms it:</p>
<pre><code>uint64_t a = 1, b = 2, c = 3;
std::string s = "SPY";                                                                   <span class="cm">// short: in the SSO buffer</span>
std::function&lt;bool(const Req&amp;)&gt; f1 = [a, b](const Req&amp; r) { return r.lat &gt; a + b; };     <span class="cm">// 16 B: 0 allocations</span>
std::function&lt;bool(const Req&amp;)&gt; f2 = [a, b, c](const Req&amp; r) { return r.lat &gt; a + b + c; }; <span class="cm">// 24 B: 1 allocation</span>
std::function&lt;bool(const Req&amp;)&gt; f3 = [s](const Req&amp; r) { return r.lat &gt; s.size(); };     <span class="cm">// closure on the heap: 1 (a tag over 15 chars adds 1 for its copy)</span>
auto f4 = f2;                                                                           <span class="cm">// copy: 1 more, a deep copy</span></code></pre>
<p>(GCC 15 assumes by default that a replaced <code>operator new</code> has no side effects, so a counting test needs <code>-fno-assume-sane-operators-new-delete</code>, or ASan, to see every call.) Calling one is an indirect call through <code>_M_invoker</code>, after a check for an empty function:</p>
<pre><code>bool call_it(const std::function&lt;bool(const Req&amp;)&gt;&amp; f, const Req&amp; r) { return f(r); }
    cmp  QWORD PTR 16[rdi], 0          <span class="cm">// _M_manager == nullptr means empty</span>
    je   .L3                           <span class="cm">// throw std::bad_function_call</span>
    jmp  [QWORD PTR 24[rdi]]           <span class="cm">// _M_invoker(_M_functor, r)</span></code></pre>
<p>The invoker then calls the lambda, through the heap pointer if it didn't fit. Nothing can inline across that indirect call. Use <code>std::function</code> for callbacks registered once and called rarely, and take the callable as a template parameter (<code>template &lt;typename F&gt; void on_fill(F&amp;&amp; f)</code>) on hot paths. C++23's <code>std::move_only_function</code> and C++26's <code>std::function_ref</code> drop the copy requirement or the ownership, which allows cheaper storage.</p>

<h3 id="sec-variant">std::variant: A Tagged Union</h3>
<p>Virtual dispatch needs every object behind a pointer, because a <code>vector&lt;Base&gt;</code> can't hold derived objects of different sizes. That means one heap allocation per object and a pointer chase per element. When the set of types is closed and known at compile time, <code>std::variant</code> stores whichever one is alive inline, as a C tagged union does, and keeps the tag for you so you can't read the wrong member.</p>
<pre><code>struct AluOp { uint8_t dst, src1, src2; };      <span class="cm">// 3 B</span>
struct LoadOp { uint64_t addr; uint8_t dst; };  <span class="cm">// 16 B</span>
struct BranchOp { uint64_t target; bool taken; };<span class="cm">// 16 B</span>
using Op = std::variant&lt;AluOp, LoadOp, BranchOp&gt;;

<span class="cm">// Layout, written as C</span>
struct Op {
    union { struct AluOp alu; struct LoadOp load; struct BranchOp br; } u;  <span class="cm">// offset 0, 16 B</span>
    unsigned char index;                         <span class="cm">// offset 16: which member is alive</span>
};                                               <span class="cm">// padded to 24 B for 8 B alignment</span></code></pre>
<p>The size is the largest alternative plus the index, rounded up to the strictest alignment. libstdc++ (<code>__select_index</code>) stores the index as an <code>unsigned char</code>, 1 B, and switches to <code>unsigned short</code> only when there are too many alternatives for one byte, with the all-ones value reserved for the "valueless by exception" state. Checked with <code>static_assert</code>:</p>
<div class="tbl"><table>
<thead><tr><th>Type</th><th>Largest alternative (B)</th><th>Index (B)</th><th>sizeof (B)</th></tr></thead>
<tbody>
<tr><td><code>variant&lt;uint8_t, uint16_t&gt;</code></td><td>2</td><td>1</td><td>4</td></tr>
<tr><td><code>variant&lt;uint64_t, double&gt;</code></td><td>8</td><td>1</td><td>16</td></tr>
<tr><td><code>variant&lt;AluOp, LoadOp, BranchOp&gt;</code></td><td>16</td><td>1</td><td>24</td></tr>
<tr><td><code>variant&lt;std::string, uint64_t&gt;</code></td><td>32</td><td>1</td><td>40</td></tr>
</tbody>
</table></div>
<p><code>std::visit</code> calls the visitor's overload for the alternative that is alive, which means a branch on the index. libstdc++ 15 has two strategies, chosen in <code>&lt;variant&gt;</code>: for a single variant with at most 11 alternatives (<code>__max = 11</code>, with the comment "These go to eleven") it generates a <code>switch</code> on <code>index()</code>, and otherwise it indexes a table of function pointers (<code>_S_vtable</code>). The switch lets the compiler inline the handlers and pick its own code for the branch. Three alternatives with inlined handlers became a compare chain, eight became a jump table, and twelve became an indirect call through the library's table:</p>
<pre><code>int latency(const Op&amp; op) { return std::visit(Lat{}, op); }   <span class="cm">// 3 alternatives, handlers inline</span>
    movzx edx, BYTE PTR 16[rdi]       <span class="cm">// the index</span>
    mov   eax, 5                      <span class="cm">// LoadOp: 5</span>
    cmp   dl, 1
    je    .L14
    mov   eax, 1                      <span class="cm">// AluOp: 1</span>
    cmp   dl, 2
    jne   .L14
    movzx eax, BYTE PTR 8[rdi]        <span class="cm">// BranchOp: taken ? 2 : 1</span>
    add   eax, 1
.L14:
    ret

long f(const V&amp; v) { return std::visit(F{}, v); }              <span class="cm">// 8 alternatives</span>
    movzx  eax, BYTE PTR 8[rdi]
    lea    rdx, .L4[rip]
    movsxd rax, DWORD PTR [rdx+rax*4] <span class="cm">// jump table of 4 B offsets</span>
    add    rax, rdx
    jmp    rax

int big(const Big&amp; b) { return std::visit(Ext{}, b); }         <span class="cm">// 12 alternatives</span>
    movzx edx, BYTE PTR 8[rsi]
    call  [QWORD PTR [rax+rdx*8]]     <span class="cm">// rax = _S_vtable: no inlining</span></code></pre>
<p>Compared with a class hierarchy, a variant fixes the set of types when you compile, but stores objects inline with no vptr and no allocation, so a <code>vector&lt;Op&gt;</code> is one contiguous array that the prefetcher streams through. The branch on the index can still mispredict when the types arrive in random order, just like an indirect call. What the variant saves is the allocation, the pointer chase and, for small alternative counts, the lost inlining. The cost side of this trade is on <a href="#/cpp-cost/dispatch">What Each Feature Costs</a>.</p>

<p class="refs">References: Itanium C++ ABI (vtable layout, virtual-base offsets, VTT, thunk and constructor/destructor variants) · Stanley Lippman, Inside the C++ Object Model (vptr placement, constructors and the vptr, multiple and virtual inheritance) · Vandevoorde, Josuttis and Gregor, C++ Templates, 2nd ed. (instantiation, explicit instantiation, CRTP) · libstdc++ 15 sources: bits/std_function.h, variant · Agner Fog, The Microarchitecture of Intel, AMD and VIA CPUs (branch misprediction penalties) · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, libstdc++ 15, binutils nm and readelf, x86-64 Linux</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Zen 4's 320-entry ROB holds in-flight instructions in one of two ways. In both, the data members are 8 B aligned: <code>AluInst</code> has 24 B of data, <code>LoadInst</code> 48 B, and <code>BranchInst</code> 32 B. The ROB currently holds 160 ALU, 96 load, and 64 branch instructions.</p><ul><li><strong>Polymorphic:</strong> each class derives from <code>Inst</code>, which has virtual functions, and the ROB is <code>std::vector&lt;std::unique_ptr&lt;Inst&gt;&gt;</code> (8 B per pointer). Each object is a separate <code>new</code>. glibc's <code>malloc</code> adds an 8 B header to each request and rounds the total up to a multiple of 16 B.</li><li><strong>Variant:</strong> <code>std::vector&lt;std::variant&lt;AluInst, LoadInst, BranchInst&gt;&gt;</code> with a 1 B index.</li></ul><p>Find the bytes and heap allocations for each.</p><p>Given:</p><ul><li>ROB contents: 160 ALU, 96 load and 64 branch instructions, 320 entries in all.</li><li>Data per class: <code>AluInst</code> 24 B, <code>LoadInst</code> 48 B, <code>BranchInst</code> 32 B, all 8 B aligned.</li><li>Polymorphic classes carry one 8 B vptr, as in the Itanium ABI, and no other hidden fields.</li><li><code>std::unique_ptr</code> with the default deleter is 8 B.</li><li>glibc chunk size: request + 8 B header, rounded up to a multiple of 16 B.</li><li>Variant index: 1 B.</li><li>Count each vector's element buffer at its exact size, as one allocation, without its malloc header.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Polymorphic object sizes.</strong> The vptr comes first, at offset 0, then the 8 B aligned data, so each object is 8 B plus its data.<div class="math chain"><span>\\(\\displaystyle S_{\\text{alu}} = 8\\ \\text{B} + 24\\ \\text{B} = 32\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle S_{\\text{load}} = 8\\ \\text{B} + 48\\ \\text{B} = 56\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle S_{\\text{br}} = 8\\ \\text{B} + 32\\ \\text{B} = 40\\ \\text{B} \\)</span></div></li>
<li><strong>Heap chunk per object.</strong> Add the 8 B header and round up to a multiple of 16 B.<div class="math chain"><span>\\(\\displaystyle C_{\\text{alu}} = 32\\ \\text{B} + 8\\ \\text{B} = 40\\ \\text{B} \\)</span><span>\\(\\displaystyle \\rightarrow 48\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle C_{\\text{load}} = 56\\ \\text{B} + 8\\ \\text{B} = 64\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle C_{\\text{br}} = 40\\ \\text{B} + 8\\ \\text{B} = 48\\ \\text{B} \\)</span></div></li>
<li><strong>All objects.</strong> Multiply each chunk by its count.<div class="math chain"><span>\\(\\displaystyle H = 160 \\times 48\\ \\text{B} + 96 \\times 64\\ \\text{B} + 64 \\times 48\\ \\text{B} \\)</span><span>\\(\\displaystyle = 7{,}680\\ \\text{B} + 6{,}144\\ \\text{B} + 3{,}072\\ \\text{B} \\)</span><span>\\(\\displaystyle = 16{,}896\\ \\text{B} \\)</span></div></li>
<li><strong>Polymorphic total.</strong> Add the vector's buffer of 320 pointers. There is one allocation per object plus one for the buffer, 320 + 1 = 321 allocations.<div class="math chain"><span>\\(\\displaystyle T_{\\text{poly}} = 16{,}896\\ \\text{B} + 320 \\times 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 16{,}896\\ \\text{B} + 2{,}560\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{19{,}456}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Variant element.</strong> The union is as big as the largest alternative, then the index follows, and the total rounds up to the 8 B alignment so the next element in the array is aligned.<div class="math chain"><span>\\(\\displaystyle S_{\\text{var}} = 48\\ \\text{B} + 1\\ \\text{B} = 49\\ \\text{B} \\)</span><span>\\(\\displaystyle \\rightarrow 56\\ \\text{B} \\)</span></div></li>
<li><strong>Variant total.</strong> All 320 elements sit in one buffer, 1 allocation.<div class="math chain"><span>\\(\\displaystyle T_{\\text{var}} = 320 \\times 56\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{17{,}920}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Saving.</strong> Compare the two totals.<div class="math chain"><span>\\(\\displaystyle \\text{saving} = 1 - \\frac{17{,}920\\ \\text{B}}{19{,}456\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{7.9\\%} \\)</span></div></li>
<li><strong>What it shows.</strong> The variant ROB is only slightly smaller, because ALU and branch entries waste space padded up to the 48 B load. The bigger win is 1 allocation instead of 321 and the layout: a walk over the variant ROB streams through one array, while the polymorphic walk follows 320 pointers to chunks scattered over the heap and makes an indirect call for each.</li>
</ol>`
      },
      {
        q: `<p>A market-data handler calls <code>h-&gt;on_msg(m)</code> through a <code>Handler*</code> for every message, with four handler classes. Find the share of the core spent on mispredicted calls, then say what changes if the call becomes a <code>switch</code> on a type field, or if messages are grouped by type.</p><p>Given:</p><ul><li>Message rate: 8,000,000 messages/s on one core.</li><li>Core: Golden Cove at 5.0 GHz.</li><li>Branch misprediction penalty: 17 cycles.</li><li>Message types arrive interleaved, and the indirect predictor gets 90% of the <code>on_msg</code> calls right.</li><li>A correctly predicted virtual call costs the same as a direct call (its two loads hit in L1 and are hidden behind the prediction).</li><li>When messages are grouped into per-type batches, assume the predictor gets every call right after the first in each batch, and batches hold 64 messages.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Mispredictions per second.</strong> 10% of the calls go to the wrong guess.<div class="math chain"><span>\\(\\displaystyle M = \\frac{8{,}000{,}000\\ \\text{calls}}{1\\ \\text{s}} \\times 0.1 \\)</span><span>\\(\\displaystyle = \\frac{800{,}000\\ \\text{mispredicts}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Cycles lost.</strong> Each one flushes the pipeline for the penalty.<div class="math chain"><span>\\(\\displaystyle L = \\frac{800{,}000\\ \\text{mispredicts}}{1\\ \\text{s}} \\times \\frac{17\\ \\text{cycles}}{1\\ \\text{mispredict}} \\)</span><span>\\(\\displaystyle = \\frac{13{,}600{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Share of the core.</strong> Divide by the cycles the core has each second.<div class="math chain"><span>\\(\\displaystyle \\text{share} = \\frac{13{,}600{,}000\\ \\text{cycles}}{5{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.272\\%} \\)</span></div></li>
<li><strong>Per message.</strong> Spread the same numbers over each message: the cycle budget per message, and the misprediction cost per message.<div class="math chain"><span>\\(\\displaystyle B = \\frac{5{,}000{,}000{,}000\\ \\text{cycles}}{8{,}000{,}000\\ \\text{messages}} \\)</span><span>\\(\\displaystyle = \\frac{625\\ \\text{cycles}}{1\\ \\text{message}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle m = \\frac{0.1\\ \\text{mispredicts}}{1\\ \\text{message}} \\times \\frac{17\\ \\text{cycles}}{1\\ \\text{mispredict}} \\)</span><span>\\(\\displaystyle = \\frac{1.7\\ \\text{cycles}}{1\\ \\text{message}} \\)</span></div>The dispatch itself is cheap. Its real cost is that nothing inlines across it, which shows up as the handler's own code running unoptimized, not in this number.</li>
<li><strong>A switch on a type field.</strong> The <code>switch</code> compiles to a compare chain or a jump table, and the jump table is itself an indirect jump on a data-dependent index. The types still arrive in the same random order, so the branch mispredicts about as often. What the switch can win is inlining of the four handlers into one function, not prediction.</li>
<li><strong>Grouping by type.</strong> With 64-message batches, at most the first call of each batch mispredicts.<div class="math chain"><span>\\(\\displaystyle M_{b} = \\frac{8{,}000{,}000\\ \\text{calls}}{1\\ \\text{s}} \\times \\frac{1\\ \\text{mispredict}}{64\\ \\text{calls}} \\)</span><span>\\(\\displaystyle = \\frac{125{,}000\\ \\text{mispredicts}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{share}_{b} = \\frac{125{,}000\\ \\text{mispredicts} \\times \\frac{17\\ \\text{cycles}}{1\\ \\text{mispredict}}}{5{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.0425\\%} \\)</span></div>Batching also lets you hoist the dispatch out of the loop entirely (one call per batch into a loop over messages of one type), which brings back inlining. The cost is latency: a message waits until its batch is processed, which a market-data path often can't accept.</li>
</ol>`
      },
      {
        q: `<p>A trading engine keeps 200,000 timer callbacks in a <code>std::vector&lt;std::function&lt;void()&gt;&gt;</code>. Each callback is a lambda capturing <code>this</code>, an order id and a price. Find the memory and the number of heap allocations, then redesign the capture so no callback allocates.</p><p>Given:</p><ul><li>libstdc++ <code>std::function</code>: 32 B, with 16 B of local storage used only when the callable is trivially copyable, at most 16 B, and aligned to at most 8 B. Otherwise the callable is allocated with <code>new</code>.</li><li>Captures: <code>this</code> (8 B pointer), order id (<code>uint64_t</code>, 8 B), price (<code>int64_t</code>, 8 B), all by value. The lambda has no other members.</li><li>glibc chunk size: request + 8 B header, rounded up to a multiple of 16 B.</li><li>Count the vector's buffer at its exact size, as one allocation.</li><li>For the redesign, the engine already keeps each order's price in an array indexed by a 64-bit slot number.</li></ul><p class="given">The slot number identifies the order, so the order id can be read from the same slot.</p>`,
        a: `<ol class="steps">
<li><strong>Closure size.</strong> The lambda is a struct with one member per capture, all 8 B and 8 B aligned, so there is no padding.<div class="math chain"><span>\\(\\displaystyle S = 8\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} = 24\\ \\text{B} \\)</span></div></li>
<li><strong>Local or heap.</strong> It's trivially copyable (a pointer and two integers), but 24 B is more than the 16 B buffer, so each <code>std::function</code> stores it on the heap and keeps only the pointer in its local storage.</li>
<li><strong>Heap chunk.</strong><div class="math chain"><span>\\(\\displaystyle C = 24\\ \\text{B} + 8\\ \\text{B} = 32\\ \\text{B} \\)</span></div>32 B is already a multiple of 16 B.</li>
<li><strong>Total.</strong> The vector holds 200,000 32 B <code>std::function</code> objects, and each one owns a 32 B chunk. There are 200,000 + 1 = 200,001 allocations.<div class="math chain"><span>\\(\\displaystyle T = 200{,}000 \\times 32\\ \\text{B} + 200{,}000 \\times 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = 6{,}400{,}000\\ \\text{B} + 6{,}400{,}000\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{12{,}800{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Redesign.</strong> Capture <code>this</code> and the 64-bit slot number instead of the order id and the price, and read the price from the existing array when the timer fires. The closure is 8 B + 8 B = 16 B, still trivially copyable and 8 B aligned, so it fits the local buffer.<div class="math chain"><span>\\(\\displaystyle T' = 200{,}000 \\times 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{6{,}400{,}000}\\ \\textbf{B} \\)</span></div>That's 1 allocation in all. Firing a timer also stops chasing a pointer to a separate heap chunk, which is often a cache miss for a timer that has been idle. Each call still goes through the indirect <code>_M_invoker</code>, so for a fixed set of timer kinds a <code>variant</code> or a plain struct with a kind field would be cheaper again.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Two files in a simulator include <code>config.h</code>, which defines <code>inline int rob_size() { return ROB_SIZE; }</code>. The build compiles <code>core.cpp</code> with <code>-DROB_SIZE=512</code> (Golden Cove) and, by mistake, <code>stats.cpp</code> with <code>-DROB_SIZE=256</code> (Zen 3). The program links with no errors or warnings. What value does each file see from <code>rob_size()</code>, why does the linker not complain, and how would you prevent this class of bug?</p><div class="given"><p>Given:</p><ul><li>GCC 15 at <code>-O2</code>, x86-64 Linux, ELF objects linked with GNU <code>ld</code>, no LTO</li><li><code>config.h</code> is identical in both files, and only the <code>-D</code> flag differs</li><li>ROB sizes: Golden Cove 512 entries, Zen 3 256 entries</li><li>An out-of-line copy of an <code>inline</code> function is emitted as a weak symbol in a COMDAT group in each object file that needs one</li><li>The stats code computes occupancy in floating point, as entries in use divided by <code>rob_size()</code></li></ul></div>`,
        a: `<p><strong>Why it links.</strong> An <code>inline</code> function may be defined in every translation unit that uses it. Each object file carries its own out-of-line copy as a weak symbol in a COMDAT group, and the linker keeps the first one it sees without comparing them. Two different bodies break the One Definition Rule, which is undefined behavior with no diagnostic required, so nothing has to complain.</p>
<p><strong>What each file sees depends on inlining.</strong> At <code>-O2</code> the call is almost certainly inlined, so <code>core.cpp</code> uses 512 and <code>stats.cpp</code> uses 256, each from its own copy of the body. Any call that isn't inlined (at <code>-O0</code>, or where the function's address is taken) goes to the one copy the linker kept, usually from the first object file on the link line. So the answer can change with the optimization level or the link order, which makes the bug hard to reproduce.</p>
<p><strong>Symptoms.</strong> The stats code reports occupancy against a 256-entry ROB while the core fills 512 entries, so utilization reads as 200%, or a stats array indexed by ROB entry number overflows.</p>
<p><strong>Prevention.</strong> Don't let macros change what a header means per file. Put the size in one place: a <code>constexpr</code> in one config header that every file sees identically, or a run-time value in a config object passed to both. Build with <code>-flto -Wodr</code>, which catches some ODR violations such as mismatched type definitions (not differing inline bodies in general), and keep per-file <code>-D</code> flags out of the build system.</p>`
      },
      {
        q: `<p>A <code>Strategy</code> base class's constructor calls its non-virtual member <code>subscribe()</code>, which loops over the symbols returned by the pure virtual <code>symbols()</code> and subscribes to each feed. <code>MomentumStrategy</code> overrides <code>symbols()</code>. At startup, constructing a <code>MomentumStrategy</code> kills the process with "pure virtual method called". Explain exactly what happens in terms of the vptr, why the compiler didn't catch it, what changes if <code>symbols()</code> had a default implementation in <code>Strategy</code>, and how you would restructure the code.</p>`,
        a: `<p><strong>What happens.</strong> Constructing a <code>MomentumStrategy</code> first runs <code>Strategy</code>'s constructor. Its first action is to store <code>Strategy</code>'s vtable address into the object's vptr. <code>MomentumStrategy</code>'s constructor will overwrite it, but hasn't run yet. <code>subscribe()</code> makes an ordinary virtual call: it loads the vptr, loads the <code>symbols</code> slot and calls it. In <code>Strategy</code>'s vtable that slot holds <code>__cxa_pure_virtual</code>, the ABI's placeholder for pure virtual functions, which prints "pure virtual method called" and calls <code>std::terminate</code>.</p>
<p><strong>Why it isn't a compile error.</strong> Calling a pure virtual function directly in the constructor body is diagnosable, and GCC warns. But the call here is inside <code>subscribe()</code>, a separate function that could be called from anywhere, and the compiler has no way to know the object is still under construction when it compiles <code>subscribe()</code>. The language makes the call undefined behavior, and the ABI makes the undefined behavior a clean abort.</p>
<p><strong>With a default implementation,</strong> the same call quietly runs <code>Strategy::symbols()</code>, because that's what <code>Strategy</code>'s vtable holds during its constructor. The strategy subscribes to the default symbol list instead of its own, and nothing crashes. That's worse, because it trades in production with the wrong subscriptions.</p>
<p><strong>Restructuring.</strong> The rule behind the bug is that the object is a <code>Strategy</code>, not yet a <code>MomentumStrategy</code>, during <code>Strategy</code>'s constructor, so the base can't ask the derived class anything. The fixes:</p>
<ul>
<li>Pass the data down instead of calling up: <code>MomentumStrategy() : Strategy(momentum_symbols()) {}</code>, where <code>momentum_symbols()</code> is a static function, so it needs no object.</li>
<li>Two-phase initialization behind a factory: <code>auto s = std::make_unique&lt;MomentumStrategy&gt;(); s-&gt;subscribe();</code>, wrapped in a function so nobody can forget the second step.</li>
<li>If the strategy type is known at compile time, CRTP: <code>Strategy&lt;MomentumStrategy&gt;</code> calls <code>Derived::symbols()</code> as a static member, resolved at compile time.</li>
</ul>`
      },
      {
        q: `<p>An order class derives from two polymorphic bases: <code>struct Order : Priced, Logged { ... };</code>. A logging subsystem stores <code>Logged*</code> pointers in an <code>std::unordered_set&lt;void*&gt;</code> to deduplicate objects, while the matching engine inserts <code>Order*</code> pointers, converted to <code>void*</code>, into the same set. Duplicates show up. Explain the layout that causes it, what the compiler emits for a <code>Order*</code> to <code>Logged*</code> conversion and why, and how to fix the set.</p><p>Given:</p><ul><li><code>Priced</code>: a vptr and an <code>int64_t</code> price, 16 B.</li><li><code>Logged</code>: a vptr and two <code>uint64_t</code> fields, 24 B.</li><li><code>Order</code> adds one <code>uint64_t</code> quantity.</li><li>GCC on x86-64 Linux, Itanium C++ ABI.</li></ul>`,
        a: `<p><strong>Layout.</strong> Bases are laid out in declaration order, each with its own vptr at its own offset 0. <code>Priced</code> occupies bytes 0 to 15, so its vptr doubles as <code>Order</code>'s. <code>Logged</code> starts at offset 16 and occupies bytes 16 to 39, and the quantity sits at 40, for 48 B in all. A <code>Logged*</code> to an <code>Order</code> therefore points 16 B past the <code>Order*</code>.</p>
<p><strong>The conversion.</strong> <code>Logged* l = o;</code> compiles to "l = o + 16, unless o is null", a <code>lea rax, 16[rdi]</code> followed by a <code>test</code> and <code>cmove</code>. The add exists because code compiled for <code>Logged</code> expects its vptr at <code>[rdi]</code> and its fields at fixed offsets from there. The null test exists because a null <code>Order*</code> must convert to a null <code>Logged*</code>, not to address 16. A reference conversion skips the test, since references can't be null.</p>
<p><strong>Why duplicates appear.</strong> Converting to <code>void*</code> doesn't adjust anything. It keeps whatever address the pointer holds. The engine inserts the address of the whole <code>Order</code>, the logger inserts the address of its <code>Logged</code> subobject, and the two differ by 16 B, so the set sees two keys for one object. (By contrast, <code>l == o</code> compares true, because the compiler converts <code>o</code> to <code>Logged*</code> before comparing.)</p>
<p><strong>Fix.</strong> Normalize to the address of the most derived object before inserting: <code>dynamic_cast&lt;void*&gt;(p)</code>. It loads the vptr and adds the offset-to-top stored at <code>[vptr - 16]</code>, which is −16 B in the <code>Logged</code>-in-<code>Order</code> vtable and 0 in the primary one, so both paths produce the same key. It's two loads and an add, no library call, but it needs a polymorphic type. Cleaner still: key the set on a real object id rather than an address.</p>`
      },
      {
        q: `<p>After a refactor that turned an order-book class into a template over 40 instrument types, the trading binary's <code>.text</code> grew from 6 MB to 21 MB, compile time tripled, and the p99 latency of the hot path got worse even though no hot-path code changed. Explain how templates cause each of the three effects, how you would find which instantiations are responsible, and what you would change.</p><p class="given">Given: the server cores are Golden Cove, with a 32 KiB L1 instruction cache per core.</p>`,
        a: `<p><strong>Size.</strong> Each instantiation is separate machine code. <code>OrderBook&lt;Bond&gt;</code> and <code>OrderBook&lt;Future&gt;</code> share nothing, even where the generated instructions are identical, and every container and algorithm they use is instantiated for each type as well. Forty types multiply everything that depends on the type parameter, including code that doesn't actually use it (logging, validation, snapshotting).</p>
<p><strong>Compile time.</strong> Templates are instantiated in every translation unit that uses them, and the duplicates are thrown away only at link time (weak symbols in COMDAT groups, one kept per name). Forty types times every .cpp file that includes the header means the compiler does the same work many times.</p>
<p><strong>Latency.</strong> The hot code didn't change, but it's now spread over more distinct copies, and the cold code around it grew too. When several instrument types are active, their copies of the hot path compete for the 32 KiB L1 instruction cache, the micro-op cache and the instruction TLB, where before one copy served all of them. More front-end misses show up at the tail, p99, first, because a rarely traded instrument's code path is cold when its message arrives.</p>
<p><strong>Finding the culprits.</strong> <code>nm -C --size-sort -S binary | tail -50</code> lists the largest symbols, and summing sizes grouped by template name (with a short script over the demangled names) shows which templates multiply. <code>-ftime-report</code> or Clang's <code>-ftime-trace</code> shows where compile time goes, and <code>perf stat -e frontend_retired.l1i_miss,iTLB-load-misses</code> or a top-down profile confirms the front-end stalls.</p>
<p><strong>Changes.</strong></p>
<ul>
<li>Hoist everything that doesn't depend on the instrument type into a non-template base class or free functions, so it's compiled once. Keep only the tight per-type inner loop as a template.</li>
<li>Ask whether 40 types need 40 instantiations: if they differ only in data (tick size, lot size), make that data a run-time member and keep one instantiation, or group the types into a few instantiations by layout.</li>
<li>Add <code>extern template class OrderBook&lt;Bond&gt;;</code> declarations in the header and the explicit instantiations in one .cpp file, so each is compiled once. That fixes compile time, not size.</li>
<li>Mark cold paths <code>[[gnu::cold]]</code> or move them out of line, so the hot copies stay small and densely packed in the instruction cache.</li>
</ul>`
      }
    ]
  }
}
]);
