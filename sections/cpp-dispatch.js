/* Page of the region C++ Dispatch, Runtime and Cost (cppr), registered with addPages().
   Virtual Functions and Vtables: vtables, constructors and the vptr, multiple and virtual inheritance, devirtualization.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppr", [
{
  id: "cpp-dispatch",
  region: "cppr",
  title: "Virtual Functions and Vtables",
  sections: [
    { id: "vtable", label: "Virtual Calls Through the vptr and Vtable" },
    { id: "ctor-vptr", label: "Constructors and Destructors Rewrite the vptr" },
    { id: "multiple", label: "Multiple Inheritance, this Adjustment and Thunks" },
    { id: "vbase", label: "Virtual Inheritance: Offsets Read at Run Time" },
    { id: "devirt", label: "Devirtualization: Getting the Direct Call Back" }
  ],
  body: `
<p>C++ gives you two ways to write one piece of code that works on many types. Virtual functions pick the code at run time, through a table of function pointers that every object points to. Templates pick it at compile time, by stamping out a separate copy of the code for each type. This page covers the first: the table, what constructors and multiple bases do to it, and when the compiler can skip it. The next page, <a href="#/cpp-templates">Templates, Lambdas and Type Erasure</a>, covers the second. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed).</p>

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
<p>The Itanium C++ ABI, which GCC and Clang follow on Linux, fixes the layout. The vptr sits at offset 0 of the object, so <code>sizeof(Core)</code> is 16 B: 8 B of vptr and 8 B of <code>cycles</code>. The vtable starts with two header entries: the <em>offset-to-top</em> (how far this vptr is from the start of the whole object, 0 here, and used with multiple inheritance below) and a pointer to the class's <code>type_info</code> object (used by <code>typeid</code> and <code>dynamic_cast</code>, on <a href="#/cpp-runtime/rtti">Statics, Thread-Local Storage and RTTI</a>). The vptr doesn't point at the start of the table. It points past those two entries, at the first function slot, so a call indexes forward from it and the header sits at negative offsets.</p>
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
<p>Where the vtable lives: the compiler emits it in the translation unit that defines the class's <em>key function</em>, the first virtual function that is neither inline nor pure. If the class has none (every virtual defined in the class body), every .cpp file that uses the class emits a copy as a COMDAT group and the linker keeps one, the same mechanism templates use (<a href="#/cpp-templates/templates">Templates: One Copy per Type</a>). A missing key function definition is why the linker error "undefined reference to vtable for X" names the vtable rather than the function you forgot.</p>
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

<p class="refs">References: Itanium C++ ABI (vtable layout, virtual-base offsets, VTT, thunk and constructor/destructor variants) · Stanley Lippman, Inside the C++ Object Model (vptr placement, constructors and the vptr, multiple and virtual inheritance) · Agner Fog, The Microarchitecture of Intel, AMD and VIA CPUs (branch misprediction penalties) · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, libstdc++ 15, binutils nm and readelf, x86-64 Linux</p>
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
      }
    ],
    interview: [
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
      }
    ]
  }
}
]);
