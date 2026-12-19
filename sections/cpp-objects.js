/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Objects and Calls: this, layout, mangling, references, constructors and destructors, RVO, moves.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-objects",
  region: "cpph",
  title: "Objects and Calls",
  sections: [{ id: "this", label: "Member Functions Take a Hidden Pointer" }, { id: "bytes", label: "What a Class Costs in Bytes" }, { id: "mangle", label: "Names: Mangling and Overloading" }, { id: "refs", label: "References Are Pointers" }, { id: "ctor", label: "A Constructor Fills In Reserved Storage" }, { id: "life", label: "Where Constructors and Destructors Run" }, { id: "order", label: "The Order of Bases and Members" }, { id: "init", label: "Initializer Lists Versus Assignment in the Body" }, { id: "rvo", label: "Returning Objects: Return Slots and Elision" }, { id: "moves", label: "Value Categories and What a Move Copies" }],
  body: `
<p>This page follows a C++ object through a call: how a member function finds its object, what name the linker sees, how references and return values travel through registers and memory, where the compiler plants constructor and destructor calls, and what a move actually does to the bytes. The next page, <a href="#/cpp-lifetime">Object Lifetime and RAII</a>, builds on it to explain why classes that own memory need the special member functions.</p>

<h3 id="sec-this">Member Functions Take a Hidden Pointer</h3>
<p>Every non-static member function is compiled as an ordinary function with one extra first parameter: the address of the object it was called on. That address arrives in <code>rdi</code> like any other pointer argument, and it is how <code>c.inc()</code> knows which <code>Counter</code> to increment, since the compiler turns the call into <code>Counter::inc(&amp;c)</code>. Inside the function, every member access is a load or store at a fixed offset from that pointer, which the language names <code>this</code>.</p>
<pre><code>struct Counter {
    uint64_t hits;
    static uint64_t created;
    void inc();
    uint64_t get() const;
    static uint64_t count();
};
void Counter::inc() { ++hits; }                  <span class="cm">// ++this-&gt;hits</span>
uint64_t Counter::get() const { return hits; }
uint64_t Counter::count() { return created; }

<span class="cm">// GCC 15 -O2, Intel syntax (endbr64 trimmed)</span>
_ZN7Counter3incEv:                    <span class="cm">// Counter::inc(): this is rdi</span>
    add  QWORD PTR [rdi], 1
    ret
_ZNK7Counter3getEv:                   <span class="cm">// Counter::get() const: this is rdi</span>
    mov  rax, QWORD PTR [rdi]
    ret
_ZN7Counter5countEv:                  <span class="cm">// Counter::count(): no this at all</span>
    mov  rax, QWORD PTR _ZN7Counter7createdE[rip]
    ret</code></pre>
<p>A <code>const</code> member function promises not to modify the object, so the compiler gives the hidden parameter the type <code>const Counter*</code>, and any write through it fails to compile (GCC says "increment of member 'Counter::hits' in read-only object"). The machine code is no different, since constness is a type-checking rule and not an instruction. What does change is the symbol: the <code>K</code> in <code>_ZNK7Counter3getEv</code> records that <code>this</code> is const, which is why you can overload <code>get()</code> and <code>get() const</code> and have the call pick one by the constness of the object. That is how <code>vector::operator[]</code> returns <code>T&amp;</code> on a mutable vector and <code>const T&amp;</code> on a const one.</p>
<p>A <code>static</code> member function belongs to the class rather than to any one object. You can call it as <code>Counter::count()</code> with no object anywhere, so there is no address to pass, and the compiler doesn't add the parameter. The same fact explains its restriction: it can't read non-static members, because a member's address is computed as an offset from <code>this</code>, and there is no <code>this</code> (GCC: "invalid use of member 'Counter::hits' in static member function"). In the assembly it looks exactly like a free function in a namespace, and a static data member such as <code>created</code> is one global variable (<code>_ZN7Counter7createdE</code>, addressed relative to <code>rip</code>), not a field repeated in each object.</p>
<p>To check it yourself, compile with <code>g++ -O2 -S -masm=intel</code> and look for the register a member reads: a field access is always <code>[rdi + offset]</code> in a member function that isn't inlined. Virtual functions add an indirect call through a table, covered on <a href="#/cpp-dispatch/vtable">Dispatch and Generics</a>, but the hidden <code>this</code> argument is the same.</p>

<h3 id="sec-bytes">What a Class Costs in Bytes</h3>
<p>Because member functions are separate functions and static members are globals, neither takes space in the object. <code>sizeof(Counter)</code> above is 8 B, exactly its one <code>uint64_t</code>, laid out by the same alignment rules as a C struct. The only features that add hidden bytes to an object are virtual functions and virtual bases, which add a vptr (on <a href="#/cpp-dispatch/vtable">Dispatch and Generics</a>). A class without them whose data members all have the same access level is <em>standard-layout</em>, which means its layout is the C layout, and you can pass a pointer to it to C code or <code>memcpy</code> it into a network buffer if it is also trivially copyable.</p>
<p>The C rules also decide the padding. Each member sits at an offset that is a multiple of its own alignment, the class takes the largest member alignment, and <code>sizeof</code> is rounded up to a multiple of that so every element of an array stays aligned. So member order changes the size: <code>struct { char a; int b; char c; }</code> is 12 B (3 B of padding after <code>a</code> and 3 B at the end), while <code>struct { int b; char a; char c; }</code> is 8 B. A class of only 4 B members has 4 B alignment and no padding. <code>alignas(64)</code> raises a type's alignment to a cache line, which keeps objects written by different cores off a shared line (<a href="#/cpp-cost/false-sharing">False Sharing</a>).</p>
<p>An empty class still has <code>sizeof</code> 1 B. The reason is identity: two distinct objects must have distinct addresses, and an array of a 0 B type would put every element at the same address, so pointer arithmetic and <code>==</code> on addresses would stop working. The cost shows up when an empty type is a member: <code>struct { Empty e; uint64_t x; }</code> is 16 B, because the 1 B member is padded to the 8 B alignment of <code>x</code>. Containers often hold empty members (a stateless allocator, comparator or deleter), so C++20 added <code>[[no_unique_address]]</code>, which lets such a member overlap other members: the same struct with the attribute on <code>e</code> is 8 B. Before C++20, libraries got the same effect by inheriting from the empty type (the empty base optimization). libstdc++ 15 now uses the attribute itself, which GCC accepts in every language mode as <code>[[__no_unique_address__]]</code>: <code>std::unique_ptr&lt;T&gt;</code> holds a <code>std::tuple&lt;T*, std::default_delete&lt;T&gt;&gt;</code>, and the tuple stores an empty, non-final element as a <code>[[__no_unique_address__]]</code> member, so the <code>unique_ptr</code> stays one pointer (on <a href="#/cpp-smart/unique">Smart Pointers</a>). The inheritance version is kept only as a fallback for compilers without the attribute.</p>

<h3 id="sec-mangle">Names: Mangling and Overloading</h3>
<p>C++ lets several functions share a name if their parameter types differ, and lets the same name exist in different namespaces and classes. The linker, though, matches flat strings, and a C object file can have only one symbol called <code>lookup</code>. So the compiler encodes the full name and the parameter types into each symbol. On Linux the encoding is the one the Itanium C++ ABI defines:</p>
<pre><code>namespace sim {
    uint64_t lookup(uint64_t addr);             <span class="cm">// _ZN3sim6lookupEm</span>
    uint64_t lookup(uint64_t addr, int way);    <span class="cm">// _ZN3sim6lookupEmi</span>
    uint64_t lookup(const char* name);          <span class="cm">// _ZN3sim6lookupEPKc</span>
}
extern "C" uint64_t sim_lookup(uint64_t addr);  <span class="cm">// sim_lookup</span>

$ nm -n -C sim.o
0000000000000060 T sim::lookup(unsigned long)
0000000000000070 T sim::lookup(unsigned long, int)
0000000000000080 T sim::lookup(char const*)
0000000000000090 T sim_lookup</code></pre>
<p>Reading one symbol shows the scheme. <code>_Z</code> marks a mangled name. <code>N ... E</code> wraps a nested name, written as length-prefixed pieces (<code>3sim</code>, <code>6lookup</code>). After the name come the parameter types, one code each: <code>m</code> is <code>unsigned long</code> (what <code>uint64_t</code> is on x86-64 Linux), <code>i</code> is <code>int</code>, <code>j</code> is <code>unsigned int</code>, and <code>PKc</code> is pointer to const char. A <code>K</code> right after the <code>N</code> marks a const member function, <code>R</code> is an lvalue reference, <code>O</code> an rvalue reference, and <code>S_</code>, <code>S0_</code> refer back to a type already spelled out earlier in the name so long names don't repeat (for example <code>_Z8add_crefRKmS0_</code> is <code>add_cref(unsigned long const&amp;, unsigned long const&amp;)</code>). <code>c++filt</code>, <code>nm -C</code> and <code>objdump -C</code> decode it.</p>
<p>This is what overloading compiles to. Overload resolution runs entirely at compile time: the compiler looks at the argument types at each call, picks the best candidate, and emits a <code>call</code> to that candidate's mangled symbol. After that the three <code>lookup</code>s are unrelated functions with unrelated symbols, and nothing about the choice survives to run time. It also explains a rule: for an ordinary (non-template) function the return type is not part of the symbol, because the caller must be able to name the symbol from the call alone, and a call doesn't say what return type it expects. So two functions that differ only in return type can't be overloaded.</p>
<p>Mangling turns a type mismatch between a declaration and a definition into a link error instead of a silent bug. If a header declares <code>void resize(uint32_t)</code> and the <code>.cpp</code> defines <code>void resize(unsigned long)</code>, callers reference <code>_Z6resizej</code> while the object file defines <code>_Z6resizem</code>, and the linker reports the demangled signature it couldn't find. In C both would be the symbol <code>resize</code>, the link would succeed, and the callee would read the wrong register width.</p>
<p><code>extern "C"</code> turns mangling off for a declaration, so the symbol is the bare name. That is how C++ calls C libraries and how C code (or Python's <code>ctypes</code>, or <code>dlsym</code>) calls into C++. The price follows from the mechanism: with only the name in the symbol, two <code>extern "C"</code> functions can't share a name, and GCC rejects a second one with "conflicting declaration of C function". Headers shared with C wrap their declarations in <code>extern "C" { ... }</code> guarded by <code>#ifdef __cplusplus</code>. MSVC uses a different mangling scheme and a different class layout ABI, so a C interface is also the only portable boundary between C++ binaries built by different compilers.</p>

<h3 id="sec-refs">References Are Pointers</h3>
<p>A reference exists so that a function can modify or avoid copying its caller's object without the caller writing <code>&amp;</code> and the callee writing <code>*</code>. Underneath, the only way to let a callee reach an object in the caller's frame is to give it the address, so the ABI passes a reference exactly as it passes a pointer. The two functions below compile to the same bytes:</p>
<pre><code>void bump_ref(uint64_t&amp; x) { ++x; }
void bump_ptr(uint64_t* x) { ++*x; }

_Z8bump_refRm:                   <span class="cm">// bump_ref(unsigned long&amp;)</span>
    add  QWORD PTR [rdi], 1
    ret
_Z8bump_ptrPm:                   <span class="cm">// bump_ptr(unsigned long*)</span>
    add  QWORD PTR [rdi], 1
    ret</code></pre>
<p>The differences are compile-time rules layered on that pointer. A reference must be bound when it is created and can't be re-seated, so the compiler never needs to track which object it refers to after initialization. It can't legally be null, since the only way to make one from a null pointer is to dereference it, which is already undefined behavior. A member of reference type takes 8 B in the object, like a pointer member, and makes the class non-assignable, because assignment would have to re-seat it.</p>
<p>The consequence for performance is that a reference to a small value forces it into memory. A value has an address only if it sits in memory, so to pass <code>const uint64_t&amp;</code> the caller must store the value to its stack and pass that slot's address, and the callee must load it back. Passing <code>uint64_t</code> by value keeps it in a register:</p>
<pre><code>__attribute__((noinline)) uint64_t add_cref(const uint64_t&amp; a, const uint64_t&amp; b) { return a + b; }
__attribute__((noinline)) uint64_t add_val(uint64_t a, uint64_t b) { return a + b; }
uint64_t caller_cref(uint64_t x) { return add_cref(x, 5); }
uint64_t caller_val(uint64_t x)  { return add_val(x, 5); }

_Z11caller_crefm:                       <span class="cm">// stack canary lines trimmed</span>
    sub  rsp, 40
    mov  QWORD PTR 8[rsp], rdi           <span class="cm"># spill x so it has an address</span>
    lea  rsi, 16[rsp]
    lea  rdi, 8[rsp]
    mov  QWORD PTR 16[rsp], 5            <span class="cm"># the literal 5 needs an address too</span>
    call _Z8add_crefRKmS0_               <span class="cm"># which loads both back from memory</span>
    add  rsp, 40
    ret
_Z10caller_valm:
    mov  esi, 5
    jmp  _Z7add_valmm                    <span class="cm"># x stays in rdi, tail call</span></code></pre>
<p>The <code>const uint64_t&amp;</code> parameter also had to bind to the literal <code>5</code>, which shows how a const reference binds to a temporary: the compiler creates the temporary in the caller's frame and passes its address. A further cost is aliasing: through a reference the compiler must assume any store might change the referred-to value, so it reloads it after each store it can't rule out. The guideline that follows is to pass types up to about 16 B that are trivially copyable by value, and larger or owning types by <code>const&amp;</code>.</p>

<h3 id="sec-ctor">A Constructor Fills In Reserved Storage</h3>
<p>In C, initializing a struct is whatever code each caller remembers to write. A constructor moves that code into the type: a member function named after the class, with no return type, that the compiler calls itself wherever an object is created, so no object of the type exists uninitialized. Like every member function it gets <code>this</code> in <code>rdi</code>, and the explicit arguments shift to <code>rsi</code>, <code>rdx</code> and onward. <code>this</code> points at storage the caller already reserved. That is why there is no return value: the constructor doesn't produce the object, it fills in bytes that are already there. Compiled, it is the function a C programmer writes by hand, <code>Quote_ctor(struct Quote* this, ...)</code>, and at <code>-O0</code> GCC emits identical instructions for the two (in the example below).</p>
<p><code>class</code> and <code>struct</code> differ only in default access: members and bases are private in a <code>class</code> and public in a <code>struct</code> until a label says otherwise. <code>public</code>, <code>private</code> and <code>protected</code> are checked at compile time and generate no instructions.</p>
<p>Constructors overload on parameter types, so they are mangled like any overload, with <code>C</code> (constructor) or <code>D</code> (destructor) in place of a name: <code>_ZN5QuoteC2Ell</code> is <code>Quote::Quote(long, long)</code>, and <code>_ZN5QuoteD2Ev</code> would be <code>~Quote()</code>. The ABI defines a complete-object constructor (C1) and a base-object constructor (C2). They differ only when the class has virtual bases, which only the complete-object version builds (<a href="#/cpp-dispatch/vbase">Virtual Inheritance</a>). Otherwise GCC emits C2 once and defines C1 as an alias of it (<code>.set _ZN5QuoteC1Ell,_ZN5QuoteC2Ell</code>). A declaration calls C1, and a derived class's constructor calls its base's C2.</p>
<p>Reading <code>-O0</code> output needs one more fact. GCC spills each register argument into the callee's own frame, <code>this</code> to <code>rbp-8</code>, then the next arguments to <code>rbp-16</code> and <code>rbp-24</code>, and reloads them for every use, so every variable has an address for the debugger. That is GCC's choice, not the ABI's. Integer arguments past the sixth arrive on the stack instead, at <code>16[rbp]</code> and up, above the saved <code>rbp</code> and the return address. At <code>-O2</code> the constructor inlines away: <code>use_quote()</code> folds to <code>mov eax, 25</code>, and if the object escapes to an opaque function, construction is a single 16 B store of a constant pair. A trivial constructor costs exactly what initializing a C struct costs.</p>
<p>The compiler also plants a cleanup path. When a constructed local is alive across a call that may throw, it emits a landing pad that calls the destructor and resumes unwinding. The pad sits out of line and is reached only through the unwind tables, so the normal path pays nothing for it (<a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a>).</p>
<details class="ex"><summary>Example: Quote in C++ and in C at -O0</summary>
<pre><code>class Quote {
public:
    Quote(int64_t bid, int64_t ask) : bid_(bid), ask_(ask) {}
    int64_t spread() const { return ask_ - bid_; }
private:
    int64_t bid_;
    int64_t ask_;
};
int64_t use_quote() { Quote q(100250, 100275); return q.spread(); }

<span class="cm">// what it means, written in C</span>
struct Quote { int64_t bid_, ask_; };
void Quote_ctor(struct Quote* this_, int64_t bid, int64_t ask) { this_-&gt;bid_ = bid; this_-&gt;ask_ = ask; }
int64_t use_quote(void) { struct Quote q; Quote_ctor(&amp;q, 100250, 100275); return Quote_spread(&amp;q); }</code></pre>
<pre><code><span class="cm">// GCC 15 -O0, Intel syntax, endbr64 trimmed. The C version differs only in symbol names.</span>
_Z9use_quotev:
    push  rbp
    mov   rbp, rsp
    sub   rsp, 32                     <span class="cm">// q at rbp-32 (16 B), canary at rbp-8</span>
    ...                               <span class="cm">// canary store</span>
    lea   rax, -32[rbp]               <span class="cm">// rax = &amp;q, an address computed, no memory access</span>
    mov   edx, 100275                 <span class="cm">// ask</span>
    mov   esi, 100250                 <span class="cm">// bid</span>
    mov   rdi, rax                    <span class="cm">// this = &amp;q</span>
    call  _ZN5QuoteC1Ell              <span class="cm">// Quote::Quote(long, long), lifetime of q begins</span>
    ...
_ZN5QuoteC2Ell:
    push  rbp
    mov   rbp, rsp
    mov   QWORD PTR -8[rbp], rdi      <span class="cm">// spill this</span>
    mov   QWORD PTR -16[rbp], rsi     <span class="cm">// spill bid</span>
    mov   QWORD PTR -24[rbp], rdx     <span class="cm">// spill ask</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -16[rbp]
    mov   QWORD PTR [rax], rdx        <span class="cm">// this-&gt;bid_ at offset 0</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -24[rbp]
    mov   QWORD PTR 8[rax], rdx       <span class="cm">// this-&gt;ask_ at offset 8</span>
    pop   rbp
    ret

<span class="cm">// -O2, with q passed to an opaque consume(const Quote&amp;)</span>
    movdqa  xmm0, XMMWORD PTR .LC0[rip]   <span class="cm">// the constant pair {100250, 100275}</span>
    mov     rdi, rsp
    movaps  XMMWORD PTR [rsp], xmm0       <span class="cm">// the whole constructor: one 16 B store</span>
    call    _Z7consumeRK5Quote@PLT</code></pre>
</details>

<h3 id="sec-life">Where Constructors and Destructors Run</h3>
<p>C resource bugs come from paths: a function that allocates must free on every return, and one forgotten early return leaks. C++ fixes this at compile time. A constructor is a function the compiler calls at the point an object's lifetime begins, with the object's address as <code>this</code>, and a destructor is a function it calls on every path that ends the lifetime. Nothing is decided at run time:</p>
<pre><code>void step() {
    Cache l1(1024, 8);       <span class="cm">// Cache::Cache(&amp;l1, 1024, 8)</span>
    if (stall()) return;     <span class="cm">// Cache::~Cache(&amp;l1), then return</span>
    tick(l1);                <span class="cm">// if tick throws, a landing pad calls ~Cache(&amp;l1)</span>
}                            <span class="cm">// Cache::~Cache(&amp;l1)</span></code></pre>
<p>The storage and the lifetime are separate things. The stack slot for <code>l1</code> is reserved for the whole frame by the function's <code>sub rsp</code>, but the object exists only from the end of its constructor to the start of its destructor. A type whose constructor and destructor are trivial, such as a struct of scalars with none written by the user, gets no calls at all, exactly as in C. <code>std::is_trivially_destructible_v&lt;T&gt;</code> tells you which case a type is in. How the exception path finds its destructor calls is shown in assembly on <a href="#/cpp-lifetime/unwind">Object Lifetime and RAII</a>.</p>
<p>Reserving every local in one prologue <code>sub</code> is a compiler convention, not a rule of the language. One adjustment gives each local a fixed offset from <code>rbp</code> (or <code>rsp</code>) and keeps the stack 16 B aligned at every call. Variable-length arrays and <code>alloca</code> are the exception, since their size is known only at run time.</p>
<details class="ex"><summary>Example: storage at function entry, lifetime at the declaration</summary>
<pre><code>struct Tracer { Tracer() { std::puts("Tracer()"); } ~Tracer() { std::puts("~Tracer()"); } };
int main() {
    std::puts("main: entered");
    { std::puts("before declaration"); Tracer t; std::puts("after declaration"); }
    std::puts("after closing brace");
}

<span class="cm">// output</span>
main: entered
before declaration
Tracer()
after declaration
~Tracer()
after closing brace</code></pre>
<pre><code><span class="cm">// GCC 15 -O0, Intel syntax, endbr64 trimmed</span>
main:
    push  rbp
    mov   rbp, rsp
    push  rbx                         <span class="cm">// saved rbx at rbp-8, the landing pad uses rbx</span>
    sub   rsp, 24                     <span class="cm">// storage for t reserved here, before any output</span>
    mov   rax, QWORD PTR fs:40
    mov   QWORD PTR -24[rbp], rax     <span class="cm">// 8 B canary at rbp-24 to rbp-17</span>
    ...                               <span class="cm">// puts "main: entered", puts "before declaration"</span>
    lea   rax, -25[rbp]               <span class="cm">// rax = &amp;t = rbp-25, the 1 B slot below the canary</span>
    mov   rdi, rax                    <span class="cm">// this = &amp;t</span>
    call  _ZN6TracerC1Ev              <span class="cm">// Tracer::Tracer(), lifetime begins</span>
    ...                               <span class="cm">// puts "after declaration"</span>
    lea   rax, -25[rbp]
    mov   rdi, rax
    call  _ZN6TracerD1Ev              <span class="cm">// Tracer::~Tracer(), lifetime ends at the closing brace</span>
    ...                               <span class="cm">// puts "after closing brace", canary check</span>
    mov   rbx, QWORD PTR -8[rbp]
    leave                             <span class="cm">// storage released</span>
    ret
.L8:                                  <span class="cm">// landing pad, if the middle puts throws</span>
    mov   rbx, rax                    <span class="cm">// keep the exception object</span>
    lea   rax, -25[rbp]
    mov   rdi, rax
    call  _ZN6TracerD1Ev
    ...
    call  _Unwind_Resume@PLT</code></pre>
</details>
<p><code>malloc</code> is storage with no lifetime started. For a plain struct of scalars that is enough: since C++20 (P0593R6), <code>malloc</code> implicitly creates objects of implicit-lifetime types in the block it returns, which made the usual C idiom well defined. A class with a non-trivial constructor that isn't an aggregate gets no such object. <code>(Book*)malloc(sizeof(Book))</code> for a class whose private member is a <code>std::vector&lt;int&gt;</code> points at 24 B of whatever the heap held, and no vector exists there. Calling <code>push_back</code> on it is undefined behavior even if the bytes happen to be zero, because the compiler may assume a live vector's invariants. Start the lifetime with placement new and end it explicitly, in reverse (<a href="#/cpp-heap/placement">Placement new</a>):</p>
<pre><code>void* mem = std::malloc(sizeof(Book));
Book* p = new (mem) Book;     <span class="cm">// constructor on existing storage, lifetime begins</span>
p-&gt;add(7);
p-&gt;~Book();                   <span class="cm">// lifetime ends</span>
std::free(mem);               <span class="cm">// storage released (never delete p: that frees through operator delete)</span></code></pre>
<p><strong>Temporaries</strong> are unnamed objects the compiler creates to hold an intermediate value, such as the string returned by <code>name()</code> in <code>name().size()</code>. They live until the end of the full expression that created them, which in practice means the semicolon, because the compiler has to destroy them somewhere and the end of the statement is the last point where every use is known to be finished. This program shows the order:</p>
<pre><code>struct Tag {
    const char* n;
    explicit Tag(const char* s) : n(s) { std::printf("  build %s\n", n); }
    ~Tag() { std::printf("  destroy %s\n", n); }
};
{ Tag("temp"), std::printf("  same full expression\n"); std::printf("  next statement\n"); }
{ const Tag&amp; r = Tag("extended"); std::printf("  using %s\n", r.n); }

<span class="cm">// output</span>
  build temp
  same full expression
  destroy temp
  next statement
  build extended
  using extended
  destroy extended</code></pre>
<p>The second block shows <em>lifetime extension</em>. Binding a temporary directly to a local <code>const T&amp;</code> or <code>T&amp;&amp;</code> makes the compiler keep it alive until the reference goes out of scope, because otherwise the reference would dangle the moment it was initialized. The rule only applies when the temporary itself is bound. If a function returns a reference into a temporary, the compiler can't see what the reference points at, so nothing is extended. The classic trap is a pointer into a temporary string:</p>
<pre><code>std::string name() { return std::string("load-store-queue-entry"); }
const char* p = name().c_str();    <span class="cm">// the string's heap buffer is freed at the semicolon</span>
std::puts(p);                       <span class="cm">// reads freed memory</span>

<span class="cm">// g++ -fsanitize=address</span>
ERROR: AddressSanitizer: heap-use-after-free ... READ of size 2
0x714859de0040 is located 0 bytes inside of 23-byte region
freed by thread T0 here:
    #0 operator delete(void*, unsigned long)</code></pre>
<p>The string is 22 characters, longer than the 15 that fit inline in a libstdc++ <code>std::string</code> (on <a href="#/cpp-containers/sso">Containers in Memory</a>), so its characters were in a 23 B heap block that the temporary's destructor freed. With a short string the bytes would live inside the dead temporary on the stack, and the bug would usually go unnoticed.</p>

<h3 id="sec-order">The Order of Bases and Members</h3>
<p>A class is built from parts, and the parts depend on each other. A derived class's constructor body may call base class functions, and a member may be initialized from an earlier member (<code>lsq{rob.size()}</code>). So every part must be fully constructed before anything that might use it, which fixes the order: base classes first, in the order they are listed in the class head, then members in the order they are declared, then the constructor body. Destruction must mirror it. The destructor body runs first, while every member and base is still alive and usable. Then members are destroyed in reverse declaration order, so each member's destructor still has every member declared before it, which it may have been built from. Bases go last, in reverse, since the derived parts were built on top of them. It is the same discipline as a stack: the last thing built depends on everything under it, so it is the first to go.</p>
<pre><code>struct Stats  { Tag t{"Stats base"};  };
struct Logger { Tag t{"Logger base"}; };
struct Core : Stats, Logger {
    Tag rob{"member rob"};
    Tag lsq{"member lsq"};
    Core()  { std::printf("  Core body\n"); }
    ~Core() { std::printf("  ~Core body\n"); }
};

<span class="cm">// output of { Core c; }</span>
  build Stats base
  build Logger base
  build member rob
  build member lsq
  Core body
  ~Core body
  destroy member lsq
  destroy member rob
  destroy Logger base
  destroy Stats base</code></pre>
<p>The base and member steps are code the compiler writes into your constructor ahead of its body, and into your destructor after its body. They are there even for <code>Core() {}</code>, because the braces supply only the body. The reverse order matters as soon as one member uses another. A feed handler whose order book keeps a pointer to its sequence tracker, and logs the last sequence number in its destructor, is correct only because the tracker is declared first and therefore destroyed after the book. It is the same LIFO discipline as C's chain of <code>goto</code> cleanup labels, written once by the compiler. With single inheritance (<code>class D : public B</code>) the base subobject sits at offset 0, so converting a <code>D*</code> to a <code>B*</code> is free: the address doesn't change (multiple inheritance needs an adjustment, on <a href="#/cpp-dispatch/multiple">Dispatch and Generics</a>). A <code>protected</code> member is reachable from derived classes but not from outside code.</p>
<details class="ex"><summary>Example: a feed handler's construction and destruction in assembly</summary>
<pre><code>struct FeedHandler { uint64_t msgs = 0; FeedHandler() {...} ~FeedHandler() {...} };     <span class="cm">// each prints its name</span>
struct SeqTracker  { uint64_t next = 0; SeqTracker() {...}  ~SeqTracker() {...} };
struct OrderBook {
    const SeqTracker* seq;
    explicit OrderBook(const SeqTracker&amp; s) : seq(&amp;s) {...}
    ~OrderBook() { std::printf("~OrderBook() last seq %lu\\n", seq-&gt;next); }      <span class="cm">// reads seq_</span>
};
class ItchFeed : public FeedHandler {
public:
    ItchFeed() : book_(seq_) { std::puts("ItchFeed() body"); }
    ~ItchFeed() { std::puts("~ItchFeed() body"); }
private:
    SeqTracker seq_;     <span class="cm">// offset 8, after the 8 B base</span>
    OrderBook  book_;    <span class="cm">// offset 16</span>
};

<span class="cm">// output of { ItchFeed f; }</span>
FeedHandler()
SeqTracker()
OrderBook()
ItchFeed() body
~ItchFeed() body
~OrderBook() last seq 0
~SeqTracker()
~FeedHandler()</code></pre>
<pre><code><span class="cm">// GCC 15 -O0, trimmed to the calls. this is spilled to rbp-24 and reloaded each time.</span>
_ZN8ItchFeedC2Ev:
    call  _ZN11FeedHandlerC2Ev                 <span class="cm">// base, this+0, base-object variant C2</span>
    add   rax, 8
    call  _ZN10SeqTrackerC1Ev                  <span class="cm">// seq_, this+8, complete-object variant C1</span>
    add   rax, 16                              <span class="cm">// rdi = this+16</span>
    add   rdx, 8                               <span class="cm">// rsi = this+8, the argument &amp;seq_</span>
    call  _ZN9OrderBookC1ERK10SeqTracker       <span class="cm">// book_, this+16</span>
    call  puts@PLT                             <span class="cm">// the body</span>
    ...
.L13: call _ZN9OrderBookD1Ev                  <span class="cm">// landing pads: if the body throws, start here</span>
.L12: call _ZN10SeqTrackerD1Ev                <span class="cm">// if book_'s constructor throws, start here</span>
.L11: call _ZN11FeedHandlerD2Ev               <span class="cm">// if seq_'s constructor throws, start here</span>
      call _Unwind_Resume@PLT

_ZN8ItchFeedD2Ev:
    call  puts@PLT                             <span class="cm">// the body first</span>
    add   rax, 16
    call  _ZN9OrderBookD1Ev                    <span class="cm">// this+16</span>
    add   rax, 8
    call  _ZN10SeqTrackerD1Ev                  <span class="cm">// this+8</span>
    call  _ZN11FeedHandlerD2Ev                 <span class="cm">// this+0, last</span></code></pre>
<p>The landing pads fall through into each other, so a throw from any step destroys exactly the parts already built, in reverse. The end of this section explains why.</p>
</details>
<p>The order is the declaration order even if a constructor's member initializer list names the members in a different order. The reason is that a class can have many constructors but only one destructor, and the destructor must undo construction in exactly the reverse order whichever constructor ran. If each constructor could choose its own order, the destructor would need to know which one built the object. GCC warns with <code>-Wreorder</code> (in <code>-Wall</code>) when the initializer list is written out of order, since the list reads as if it ran in that order when it doesn't.</p>
<p>The same bookkeeping handles a constructor that throws. If <code>lsq</code>'s constructor throws, the object never existed, so <code>~Core</code>'s body does not run. The compiler instead destroys exactly the parts already built, <code>rob</code>, then the <code>Logger</code> and <code>Stats</code> bases, in reverse order. This is why a class that acquires two resources in its constructor body leaks the first if the second throws, and why each resource should be its own member with its own destructor, which <a href="#/cpp-lifetime/unwind">Object Lifetime and RAII</a> develops.</p>

<h3 id="sec-init">Initializer Lists Versus Assignment in the Body</h3>
<p>Every member is already constructed when the first statement of a constructor body runs, so the body can only change members, never create them. The member initializer list, <code>Ctor(args) : m1_(x), m2_(y) { body }</code>, is the one place that chooses which constructor builds each member. A member not in the list gets its default member initializer (<code>uint64_t next = 0;</code>) if it has one, and is default-constructed otherwise. Writing <code>t_ = 9001;</code> in the body is therefore two operations: a default construction, then <code>operator=</code>.</p>
<p><code>operator=</code> is the function behind <code>=</code> on an object that already exists. <code>a = b</code> compiles to <code>a.operator=(b)</code>, which returns <code>*this</code> as a <code>T&amp;</code> so that assignments chain (how copy assignment is written safely is on <a href="#/cpp-lifetime/assign">Object Lifetime and RAII</a>). Members that can't be assigned, such as references, <code>const</code> members and types with no default constructor, must be initialized in the list.</p>
<p>What the extra step costs depends on the member's default constructor:</p>
<ul>
<li>An <code>int</code>, <code>size_t</code> or pointer costs nothing, because default-initializing a scalar generates no code, so the list and the body compile the same.</li>
<li>A <code>std::vector</code> costs zeroing its three pointers (a 16 B and an 8 B store at <code>-O2</code>), because its default constructor never allocates.</li>
<li>A buffer whose default constructor calls <code>new char[4096]</code> (the C++ array form of <code>malloc</code>, which must be paired with <code>delete[]</code>, on <a href="#/cpp-heap/arraynew">Heap Allocation</a>) costs an allocation and a free of a block that is never used.</li>
</ul>
<p>The last case is why the habit is to initialize every member in the list, in declaration order. The wasted allocation is invisible in an average and shows up in the latency tail, since a <code>malloc</code> call's cost depends on the heap's state (<a href="#/cpp-heap/hotpath">Keeping malloc off the Hot Path</a>).</p>
<details class="ex"><summary>Example: tracing the list and the body</summary>
<pre><code>struct Tracer {
    int v;
    Tracer() : v(0) { std::puts("  Tracer()"); }
    Tracer(int x) : v(x) { std::printf("  Tracer(int %d)\\n", x); }
    Tracer&amp; operator=(int x) { std::printf("  operator=(int %d)\\n", x); v = x; return *this; }
};
struct ListInit { Tracer t; ListInit() : t(9001) {} };
struct BodyInit { Tracer t; BodyInit() { t = 9001; } };

<span class="cm">// output of ListInit a; BodyInit b;</span>
list:
  Tracer(int 9001)
body:
  Tracer()
  operator=(int 9001)</code></pre>
<pre><code>struct Buffer {
    char* data; std::size_t cap;
    Buffer() : data(new char[4096]), cap(4096) {}
    explicit Buffer(std::size_t n) : data(new char[n]), cap(n) {}
    Buffer&amp; operator=(std::size_t n) {     <span class="cm">// allocate first, so a throwing new leaves *this intact</span>
        char* d = new char[n]; delete[] data; data = d; cap = n; return *this;
    }
    ~Buffer() { delete[] data; }
};
struct ListInit { Buffer b; ListInit() : b(65536) {} };
struct BodyInit { Buffer b; BodyInit() { b = 65536; } };

<span class="cm">// -O2 output, with operator new[] and delete[] replaced by printing versions</span>
list:
  new char[65536]
  delete[]          <span class="cm">// ~Buffer at the end of the scope</span>
body:
  new char[4096]    <span class="cm">// default constructor, block never used</span>
  new char[65536]   <span class="cm">// operator=</span>
  delete[]          <span class="cm">// operator= frees the 4096 B block</span>
  delete[]          <span class="cm">// ~Buffer at the end of the scope</span></code></pre>
</details>

<h3 id="sec-rvo">Returning Objects: Return Slots and Elision</h3>
<p>Returning a struct needs somewhere to put it. The System V x86-64 ABI, which the Itanium C++ ABI builds on, has two answers. An object of up to 16 B that is trivial for the purposes of calls (no user-provided copy constructor, move constructor or destructor) comes back in registers, <code>rax</code> and <code>rdx</code> (or <code>xmm0</code> and <code>xmm1</code> for floating-point members), which is free. A user-written copy assignment doesn't matter here, because returning never assigns. Anything larger, and any type that is "non-trivial for the purposes of calls" (it has a non-trivial copy constructor, move constructor or destructor), is returned in memory: the caller reserves space in its own frame and passes the address as a hidden first argument in <code>rdi</code>, the callee constructs the result at that address and returns the same address in <code>rax</code>. The visible arguments shift over by one register.</p>
<p>The rule about non-trivial types follows from what registers can't do. An object with a user-written copy constructor or destructor may care about its own address (it might store a pointer to itself, or register itself in a list), and a register has no address. So once a type has such a member, the ABI keeps it in memory at a real address the whole time, even if it is only 16 B. The same 16 B struct goes either way depending on that one property:</p>
<pre><code>struct Pair  { uint64_t lo, hi; };                <span class="cm">// trivially copyable, 16 B</span>
struct PairD { uint64_t lo, hi; ~PairD() {} };    <span class="cm">// same bytes, user-provided destructor</span>
struct Trio  { uint64_t a, b, c; };               <span class="cm">// trivially copyable, 24 B</span>
Pair  make_pair_(uint64_t x) { return {x, x + 1}; }
PairD make_paird(uint64_t x) { return {x, x + 1}; }
Trio  make_trio(uint64_t x)  { return {x, x + 1, x + 2}; }

make_pair_(unsigned long):           <span class="cm"># x in rdi, result in rax:rdx</span>
    lea  rax, 1[rdi]
    mov  rdx, rax
    mov  rax, rdi
    ret
make_paird(unsigned long):           <span class="cm"># rdi = return slot, x moved to rsi</span>
    mov  QWORD PTR [rdi], rsi
    add  rsi, 1
    mov  rax, rdi                    <span class="cm"># return the slot's address</span>
    mov  QWORD PTR 8[rdi], rsi
    ret
make_trio(unsigned long):            <span class="cm"># 24 B: also through the slot</span>
    lea  rdx, 1[rsi]
    mov  QWORD PTR [rdi], rsi
    add  rsi, 2
    mov  rax, rdi
    mov  QWORD PTR 8[rdi], rdx
    mov  QWORD PTR 16[rdi], rsi
    ret</code></pre>
<p>The return slot is what makes copy elision possible. Since the callee already has the address of the caller's destination, it can build its result there directly, and then there is nothing left to copy or move. C++ has two forms:</p>
<ul>
<li><strong>Guaranteed elision (C++17)</strong> applies when the function returns a prvalue, a freshly created object such as <code>return Pinned(x);</code>. Since C++17 a prvalue is not an object at all until it is used to initialize something, so the language says the return statement initializes the caller's object directly, with no copy or move constructor involved. Because no constructor is called, the type doesn't even need one: a type with deleted copy and move constructors can be returned this way, and the chain <code>use_pinned()</code> calling <code>make_pinned(7)</code> compiles to a single store of 7 into the caller's slot. <code>std::mutex make() { return std::mutex(); }</code> compiles in C++17 and fails in C++14, which still required an accessible copy or move constructor.</li>
<li><strong>Named return value optimization (NRVO)</strong> applies when the function returns a named local, as in <code>std::vector&lt;T&gt; out; ... return out;</code>. The compiler may allocate <code>out</code> in the return slot from the start, but it is permitted, not required, so the type still needs a move or copy constructor. GCC does it whenever every return statement returns the same local, even at <code>-O0</code>. When that fails, for example when one path returns <code>bid</code> and another returns <code>ask</code>, both can't live in the one slot, and the return becomes a move (the language treats a returned local as an rvalue).</li>
</ul>
<p>A function that builds a vector with NRVO shows the slot being used as the local. The three pointers of <code>out</code> are zeroed directly at <code>[rdi]</code> before the loop, the loop updates <code>8[rbp]</code> (the end pointer of the caller's vector), and the function ends with <code>mov rax, rbp</code>:</p>
<pre><code>std::vector&lt;uint64_t&gt; iota_vec(uint64_t n) {
    std::vector&lt;uint64_t&gt; out;
    out.reserve(n);
    for (uint64_t i = 0; i &lt; n; ++i) out.push_back(i);
    return out;
}
iota_vec(unsigned long):
    ...
    mov    rbp, rdi                     <span class="cm"># keep the return slot address</span>
    mov    QWORD PTR 16[rdi], 0         <span class="cm"># out._M_end_of_storage = nullptr, in the slot</span>
    movups XMMWORD PTR [rdi], xmm0      <span class="cm"># out._M_start = out._M_finish = nullptr</span>
    ...
    mov    QWORD PTR [rax], rbx         <span class="cm"># store element i</span>
    add    rax, 8
    mov    QWORD PTR 8[rbp], rax        <span class="cm"># ++out._M_finish, in the caller's object</span>
    ...
    mov    rax, rbp
    ret</code></pre>
<p>Counting the constructor calls for a 512 B type confirms the rules on GCC 15:</p>
<div class="tbl"><table>
<tr><th>How the function returns</th><th>Copy constructor calls</th><th>Move constructor calls</th><th>Why</th></tr>
<tr><td><code>Book b; ... return b;</code></td><td>0</td><td>0</td><td>NRVO: <code>b</code> is built in the return slot.</td></tr>
<tr><td><code>if (f) return bid; return ask;</code></td><td>0</td><td>1</td><td>Two locals can't share one slot, so the returned local is moved.</td></tr>
<tr><td><code>return std::move(b);</code></td><td>0</td><td>1</td><td>The operand is no longer a plain name, so NRVO doesn't apply.</td></tr>
<tr><td><code>Book from_param(Book b) { return b; }</code></td><td>0</td><td>1</td><td>A parameter lives in a slot the caller chose, never in the return slot.</td></tr>
</table></div>
<p>The third row is why <code>return std::move(local);</code> is a pessimization: it turns a free return into a move. GCC warns "moving a local object in a return statement prevents copy elision" (<code>-Wpessimizing-move</code>, in <code>-Wall</code>).</p>

<h3 id="sec-moves">Value Categories and What a Move Copies</h3>
<p>Copying a <code>vector</code> means allocating a new buffer and copying every element, because the copy must own its own elements. When the source is about to be destroyed anyway (a temporary, or a local being returned), that work is wasted: the destination could simply take the source's buffer. To do that safely the compiler must know which arguments are about to die, and that is what value categories encode. Every expression has one:</p>
<ul>
<li>An <strong>lvalue</strong> names an object that will still be there after the expression, such as <code>a</code>, <code>v[i]</code> or <code>*p</code>. Stealing from it would surprise whoever uses it next, so it binds to <code>const T&amp;</code> and selects the copy constructor.</li>
<li>A <strong>prvalue</strong> is a value being created, such as <code>f()</code> or <code>Order{"AAPL"}</code>. Nobody else can refer to it, so it binds to <code>T&amp;&amp;</code> and selects the move constructor (or, when it initializes an object of its own type, is elided entirely, as above).</li>
<li>An <strong>xvalue</strong> is an lvalue that the programmer has declared expendable, which is exactly what <code>std::move(a)</code> produces. It also binds to <code>T&amp;&amp;</code>.</li>
</ul>
<p><code>std::move</code> moves nothing. It is <code>static_cast&lt;T&amp;&amp;&gt;</code>, which changes the expression's category from lvalue to xvalue so that overload resolution picks the <code>T&amp;&amp;</code> overload. A function that only returns <code>std::move(v)</code> compiles to <code>mov rax, rdi</code>, passing the address through. All the work is in the move constructor that the cast selects, and for <code>std::vector</code> that work is copying three pointers and zeroing the source's three:</p>
<pre><code>void move_into(std::vector&lt;uint64_t&gt;* dst, std::vector&lt;uint64_t&gt;&amp; src) {
    new (dst) std::vector&lt;uint64_t&gt;(std::move(src));
}
move_into(...):                           <span class="cm"># rdi = dst, rsi = src</span>
    movdqu  xmm0, XMMWORD PTR [rsi]        <span class="cm"># load src._M_start, src._M_finish</span>
    mov     rax, QWORD PTR 16[rsi]         <span class="cm"># load src._M_end_of_storage</span>
    mov     QWORD PTR 16[rsi], 0
    movups  XMMWORD PTR [rdi], xmm0        <span class="cm"># dst takes the buffer</span>
    pxor    xmm0, xmm0
    mov     QWORD PTR 16[rdi], rax
    movups  XMMWORD PTR [rsi], xmm0        <span class="cm"># src is now empty</span>
    ret</code></pre>
<p>Eight instructions, no call to <code>operator new</code>, no loop. The copy constructor of the same vector calls <code>operator new</code> for <code>size() × 8 B</code> and then <code>memcpy</code>. Zeroing the source is not optional: the source's destructor will still run, and if it still pointed at the buffer it would free memory the destination now owns. A runtime check after <code>auto b = std::move(a)</code> on a 1000-element vector prints <code>b.data()</code> equal to the old buffer and <code>a.data() = nullptr</code>, <code>a.size() = 0</code>, <code>a.capacity() = 0</code>. The standard only promises that a moved-from library object is "valid but unspecified", but libstdc++'s vector and long strings are empty after a move, as the code shows.</p>
<p>It follows that a move is cheaper than a copy only for types that own something through a pointer. Moving a <code>std::array&lt;uint64_t, 4&gt;</code> compiles to two 16 B loads and two 16 B stores, the same as copying it, because the elements are inside the object and have to be copied to get them to the new address. The same is true of a plain struct, an <code>int</code>, and a <code>std::string</code> short enough for its small buffer.</p>
<p>Two rules about names trip people up, and both follow from "an lvalue is anything with a name". A named parameter of type <code>Order&amp;&amp;</code> is an lvalue inside the function, because it has a name and can be used again on the next line. Passing it on as <code>submit(o)</code> calls the copy overload, and you need <code>submit(std::move(o))</code> (or <code>std::forward</code> in a template) to keep moving. And <code>std::move</code> on a <code>const</code> object yields <code>const Order&amp;&amp;</code>, which can't bind to <code>Order&amp;&amp;</code>, so overload resolution silently falls back to the copy constructor. Writing move constructors and deciding when the compiler writes them for you is the subject of <a href="#/cpp-lifetime/move">Object Lifetime and RAII</a>.</p>
<p class="refs">References: Itanium C++ ABI (mangling, return values, non-trivial for the purposes of calls) · System V x86-64 psABI (classification of aggregates) · Lippman, Inside the C++ Object Model (member functions, constructor and destructor placement) · ISO C++20 [class.temporary], [class.base.init], [class.copy.elision], [intro.object] (implicit object creation) · P0593R6, Implicit creation of objects for low-level object manipulation · libstdc++ 15 bits/stl_vector.h · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace-driven model of Zen 5 holds 100,000,000 trace records in a <code>std::vector&lt;TraceRec&gt;</code> with <code>sizeof(TraceRec)</code> = 32 B. A <code>vector</code> object is 3 pointers of 8 B each. <code>load_trace</code> builds one local vector named <code>out</code> and every return statement returns <code>out</code>. Count the element bytes copied and the large allocations in this code, then fix it.</p><pre><code>class Sim {
    std::vector&lt;TraceRec&gt; trace_;
public:
    explicit Sim(std::vector&lt;TraceRec&gt; trace) : trace_(trace) {}
};
auto t = load_trace(path);
Sim sim(t);</code></pre><p>Given:</p><ul><li>Trace length: 100,000,000 records, with capacity equal to size</li><li>Record size: 32 B</li><li>Vector handle: 3 pointers × 8 B</li><li>Compiler: GCC 15 at <code>-O2</code></li><li>Count only the trace buffer, not the handles' own storage</li></ul>`,
        a: `<ol class="steps">
<li><strong>The return.</strong> Every return statement returns the same named local, so GCC applies NRVO: <code>out</code> is constructed in the return slot, which is <code>t</code> itself. No buffer is copied or allocated beyond the one <code>load_trace</code> builds.</li>
<li><strong>The by-value parameter.</strong> <code>t</code> is an lvalue, so initializing the parameter <code>trace</code> selects the copy constructor: one new buffer and every record copied.<div class="math chain"><span>\\(\\displaystyle B_{1} = 100{,}000{,}000\\ \\text{records} \\times \\frac{32\\ \\text{B}}{1\\ \\text{record}} \\)</span><span>\\(\\displaystyle = 3{,}200{,}000{,}000\\ \\text{B} \\)</span></div></li>
<li><strong>The member initializer.</strong> Inside the constructor, <code>trace</code> has a name, so it is an lvalue too, and <code>trace_(trace)</code> copies again: a second buffer of the same size.<div class="math chain"><span>\\(\\displaystyle B_{\\text{total}} = 2\\ \\text{buffers} \\times \\frac{3{,}200{,}000{,}000\\ \\text{B}}{1\\ \\text{buffer}} \\)</span><span>\\(\\displaystyle = \\mathbf{6{,}400{,}000{,}000}\\ \\textbf{B in 2 allocations} \\)</span></div></li>
<li><strong>Peak memory.</strong> Until the constructor returns and destroys <code>trace</code>, three buffers exist at once: <code>t</code>, <code>trace</code> and <code>trace_</code>.<div class="math chain"><span>\\(\\displaystyle B_{\\text{peak}} = 3\\ \\text{buffers} \\times \\frac{3{,}200{,}000{,}000\\ \\text{B}}{1\\ \\text{buffer}} \\)</span><span>\\(\\displaystyle = \\mathbf{9{,}600{,}000{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>The fix.</strong> Write <code>Sim sim(std::move(t));</code> and <code>trace_(std::move(trace))</code>. Each step is now a vector move, which copies the three pointers and nulls the source, with no allocation.<div class="math chain"><span>\\(\\displaystyle B_{\\text{moves}} = 2\\ \\text{moves} \\times 3\\ \\text{pointers} \\times \\frac{8\\ \\text{B}}{1\\ \\text{pointer}} \\)</span><span>\\(\\displaystyle = \\mathbf{48}\\ \\textbf{B} \\)</span></div>If the caller must keep <code>t</code>, the class should not own a copy at all: hold a <code>std::span&lt;const TraceRec&gt;</code> or a reference and document that <code>t</code> must outlive <code>sim</code>.</li>
</ol>`
      },
      {
        q: `<p>A market-data library builds, but every binary that uses it fails to link with an undefined reference. Explain the error from the symbols, and change the code so the mistake is caught at compile time instead.</p><p>Given:</p><ul><li>Header <code>md.h</code>: <code>namespace md { void on_trade(const Trade&amp; t, uint32_t qty); }</code></li><li>Source <code>md.cpp</code> includes <code>md.h</code> and defines <code>namespace md { void on_trade(const Trade&amp; t, unsigned long qty) { ... } }</code></li><li><code>Trade</code> is a struct in the global namespace</li><li>Platform: x86-64 Linux, GCC 15, Itanium C++ ABI, where <code>uint32_t</code> is <code>unsigned int</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>Mangle the declaration callers see.</strong> <code>_Z</code> starts the name, <code>N2md8on_tradeE</code> is the nested name <code>md::on_trade</code>, <code>RK5Trade</code> is a reference to const <code>Trade</code>, and <code>unsigned int</code> is <code>j</code>. Every caller compiled against the header emits a call to <code>_ZN2md8on_tradeERK5Tradej</code>.</li>
<li><strong>Mangle the definition.</strong> The only difference is the last parameter, <code>unsigned long</code>, which is <code>m</code>. <code>md.o</code> defines <code>_ZN2md8on_tradeERK5Tradem</code>.</li>
<li><strong>Why the compiler said nothing.</strong> Two functions with the same name and different parameter types are a legal overload set, so <code>md.cpp</code> declaring one and defining the other is valid C++. Including the header in <code>md.cpp</code> doesn't help, which surprises people.</li>
<li><strong>Why the linker fails.</strong> The linker matches strings. Callers need the <code>j</code> symbol, no object file defines it, so it reports <code>undefined reference to md::on_trade(Trade const&amp;, unsigned int)</code>, and <code>nm -C md.o</code> shows the <code>unsigned long</code> one defined. In C both would be the symbol <code>on_trade</code>, the link would succeed, and the callee would read a 64-bit register whose upper half the caller never set.</li>
<li><strong>Catch it at compile time.</strong> Define the function with a qualified name outside the namespace: <code>void md::on_trade(const Trade&amp; t, unsigned long qty) { ... }</code>. A qualified definition must match a declaration that already exists, so GCC now rejects it ("should have been declared inside 'md'"), and the fix is to make the types agree.</li>
</ol>`
      },
      {
        q: `<p>A trading engine is built from a base class and three members. One member's constructor throws during startup. What does the program print, and why does <code>~Engine</code>'s body never run?</p><pre><code>struct Tag {
    const char* n;
    Tag(const char* s, bool fail = false) : n(s) {
        if (fail) { std::printf("throw in %s\n", n); throw std::runtime_error(n); }
        std::printf("build %s\n", n);
    }
    ~Tag() { std::printf("destroy %s\n", n); }
};
struct Feed   { Tag t{"Feed"}; };
struct Engine : Feed {
    Tag book{"book"};
    Tag risk{"risk", true};
    Tag log{"log"};
    Engine()  { std::printf("Engine body\n"); }
    ~Engine() { std::printf("~Engine body\n"); }
};
int main() {
    try { Engine e; } catch (const std::exception&amp; ex) { std::printf("caught %s\n", ex.what()); }
}</code></pre><p>Given:</p><ul><li>The risk check's connection fails, modelled by <code>risk</code>'s constructor throwing</li><li>Standard C++20 rules, GCC 15</li></ul>`,
        a: `<ol class="steps">
<li><strong>Base first.</strong> Construction starts with the base class <code>Feed</code>, whose only member prints <code>build Feed</code>.</li>
<li><strong>Members in declaration order.</strong> <code>book</code> prints <code>build book</code>. <code>risk</code> prints <code>throw in risk</code> and throws before its own constructor finishes, so <code>risk</code> never becomes an object, and <code>log</code> is never started.</li>
<li><strong>Undo what was built.</strong> The compiler's cleanup code for the <code>Engine</code> constructor destroys only the completed parts, in reverse: <code>destroy book</code>, then the base, <code>destroy Feed</code>.</li>
<li><strong>No destructor body.</strong> <code>Engine</code>'s lifetime would have begun only when its constructor completed. It didn't, so there is no <code>Engine</code> to destroy, and <code>~Engine body</code> is not printed. Running it would be wrong anyway, since it could touch <code>risk</code> and <code>log</code>, which don't exist.</li>
<li><strong>The handler.</strong> The exception reaches <code>main</code>'s <code>catch</code>, which prints <code>caught risk</code>. The full output is <code>build Feed</code>, <code>build book</code>, <code>throw in risk</code>, <code>destroy book</code>, <code>destroy Feed</code>, <code>caught risk</code>. The design lesson: a resource acquired in <code>Engine()</code>'s body would leak if a later step threw, so each resource belongs in its own member whose destructor releases it.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>On x86-64 Linux with GCC, a memory model's hot path calls <code>void enqueue(std::unique_ptr&lt;Req&gt; r)</code> millions of times per second. A colleague notes that <code>sizeof(std::unique_ptr&lt;Req&gt;)</code> is 8 B, the same as <code>Req*</code>, and concludes that the call costs the same as <code>void enqueue(Req* r)</code>. Is that right? What does the call compile to, and when is each signature the right one?</p><p>Given:</p><ul><li>Caller: <code>void call_u(Req* r) { enqueue(std::unique_ptr&lt;Req&gt;(r)); }</code> versus <code>void call_raw(Req* r) { enqueue_raw(r); }</code></li><li><code>enqueue</code> is defined in another translation unit, so it is not inlined</li><li>Compiler: GCC 15, <code>-O2</code>, Itanium C++ ABI</li></ul>`,
        a: `<ul>
<li><strong>It is not the same.</strong> <code>unique_ptr</code> has a non-trivial destructor, so the ABI treats it as non-trivial for the purposes of calls and passes it in memory, never in a register: the object might care about its address, and a register has none. GCC 15 compiles <code>call_u</code> to a store of <code>r</code> into a stack slot, <code>mov rdi, rsp</code> to pass the slot's address, and the call.</li>
<li><strong>The caller also destroys it.</strong> In the Itanium ABI the caller owns the parameter object, so after <code>enqueue</code> returns, <code>call_u</code> loads the pointer back from the slot, tests it for null, and calls the sized <code>operator delete(p, sizeof(Req))</code> if <code>enqueue</code> didn't move from it. There is also a cold landing pad doing the same on the exception path, then <code>_Unwind_Resume</code>. The stack slot also brings the stack-protector canary check on Ubuntu's default flags.</li>
<li><strong>The raw pointer</strong> compiles to a single <code>jmp enqueue_raw</code>: <code>r</code> stays in <code>rdi</code>, nothing is stored or reloaded, and there is no cleanup, so the call becomes a tail call.</li>
<li><strong>When to use which:</strong> pass <code>unique_ptr</code> by value only when the function takes ownership, which is exactly what the signature documents. When it only uses the object, pass <code>Req&amp;</code> or <code>Req*</code>. In a hot path, an index into a preallocated request pool avoids both the ownership traffic and the per-request allocation.</li>
</ul>`
      },
      {
        q: `<p>A feed handler returns a book snapshot by value on every update and copies it into a ring-buffer slot. A colleague changes the copy to <code>slot = std::move(snap);</code> to make it cheaper. How many bytes does that move copy, what does the copy cost the core, and what would actually remove it?</p><p>Given:</p><ul><li>Snapshot type: <code>std::array&lt;Level, 20&gt;</code>, with <code>struct Level { int64_t px; int64_t qty; };</code></li><li>Update rate at the US equities open: 3,000,000 updates/s</li><li>One snapshot copy into the ring per update</li><li>The copy is L1-resident and limited by stores: assume 32 B/cycle (one 256-bit store per cycle)</li><li>Core clock: 4.0 GHz</li></ul>`,
        a: `<ol class="steps">
<li><strong>What the move does.</strong> <code>std::array</code> holds its elements inside the object, with no pointer to steal, so its implicit move assignment moves each <code>Level</code>, and moving two <code>int64_t</code>s copies them. The move copies every byte, the same as a copy.<div class="math chain"><span>\\(\\displaystyle S = 20\\ \\text{levels} \\times \\frac{16\\ \\text{B}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = 320\\ \\text{B} \\)</span></div></li>
<li><strong>Cycles per copy.</strong> The copy is store-bound at the given rate.<div class="math chain"><span>\\(\\displaystyle C = 320\\ \\text{B} \\times \\frac{1\\ \\text{cycle}}{32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 10\\ \\text{cycles} \\)</span></div></li>
<li><strong>Share of the core.</strong> Multiply by the update rate and compare with the clock.<div class="math chain"><span>\\(\\displaystyle R = \\frac{3{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{10\\ \\text{cycles}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{30{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{share} = \\frac{30{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\times \\frac{1\\ \\text{s}}{4{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.75\\%} \\)</span></div>That is small but pure waste. It also writes through L1 at this rate:<div class="math chain"><span>\\(\\displaystyle W = \\frac{3{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{320\\ \\text{B}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{960{,}000{,}000\\ \\text{B}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>What removes it.</strong> The copy exists only because the snapshot is built in one place and stored in another. Build it in place: pass the ring slot by reference to the function that fills it, or have the function return the prvalue directly into the slot's initialization so guaranteed elision constructs it there. Switching to <code>std::vector&lt;Level&gt;</code> would make the move 24 B but cost a heap allocation per snapshot, which is far worse at this rate.</li>
</ol>`
      },
      {
        q: `<p>Explain why the first function compiles under <code>-std=c++17</code> but not <code>-std=c++14</code>, and why the second fails under both, in terms of what the compiler does with the return slot.</p><pre><code>std::mutex make_mutex() { return std::mutex(); }
std::mutex make_mutex2() { std::mutex m; return m; }</code></pre><p>Given:</p><ul><li><code>std::mutex</code> has deleted copy and move constructors</li><li>Compiler: GCC 15, Itanium ABI, where a <code>std::mutex</code> is returned through a hidden return-slot pointer</li></ul>`,
        a: `<ul>
<li><strong>The ABI is the same in both standards.</strong> The caller reserves space for the mutex and passes its address in <code>rdi</code>, and in practice compilers have long constructed the result straight into that slot. What changed is what the language requires to exist, not the machine code.</li>
<li><strong>C++14:</strong> <code>return std::mutex();</code> was defined as creating a temporary and then copying or moving it into the result, an operation the compiler was allowed to skip. Skipping is an optimization, so the program still had to be valid without it, which needs an accessible move or copy constructor. Both are deleted, so it fails ("use of deleted function 'std::mutex::mutex(const std::mutex&amp;)'").</li>
<li><strong>C++17:</strong> a prvalue is no longer a temporary object. It is a recipe that initializes whatever object it is finally used for, here the caller's slot. No second object ever exists, so no constructor is needed and the function compiles. The same holds for returning <code>std::atomic&lt;long&gt;(0)</code>.</li>
<li><strong>The named local:</strong> <code>m</code> is an object with its own lifetime. Building it in the slot (NRVO) is still only permitted, not guaranteed, so the language requires a move constructor for the case where the compiler doesn't, and the return fails to compile under both standards. Factories for pinned types must return a prvalue.</li>
</ul>`
      },
      {
        q: `<p>Which overload does each of the six calls below select, and why? Point out the one that is a performance bug.</p><pre><code>struct Order { std::string sym; };
void submit(const Order&amp;);
void submit(Order&amp;&amp;);
Order make_order();
void forward_it(Order&amp;&amp; o) { submit(o); submit(std::move(o)); }

Order o{"MSFT"};
submit(o);                       <span class="cm">// 1</span>
submit(std::move(o));            <span class="cm">// 2</span>
submit(make_order());            <span class="cm">// 3</span>
forward_it(Order{"NVDA"});       <span class="cm">// 4 and 5, inside</span>
const Order c{"IBM"};
submit(std::move(c));            <span class="cm">// 6</span></code></pre><p>Given:</p><ul><li>Assume <code>submit(Order&amp;&amp;)</code> moves the order into a queue and <code>submit(const Order&amp;)</code> copies it</li><li>Standard C++20 overload resolution</li></ul>`,
        a: `<ol class="steps">
<li><strong>Call 1, <code>const Order&amp;</code>.</strong> <code>o</code> is a named object that is used again later, an lvalue, and an lvalue can't bind to <code>Order&amp;&amp;</code>.</li>
<li><strong>Call 2, <code>Order&amp;&amp;</code>.</strong> <code>std::move(o)</code> is a cast to <code>Order&amp;&amp;</code>, an xvalue, which binds to the rvalue overload. The cast itself emits no instructions.</li>
<li><strong>Call 3, <code>Order&amp;&amp;</code>.</strong> <code>make_order()</code> is a prvalue. It is materialized as a temporary in the caller's frame and binds to the rvalue reference, which is a better match than <code>const Order&amp;</code>.</li>
<li><strong>Call 4, <code>const Order&amp;</code>.</strong> Inside <code>forward_it</code>, <code>o</code> has type <code>Order&amp;&amp;</code> but is a name, so the expression <code>o</code> is an lvalue and the copy overload runs.</li>
<li><strong>Call 5, <code>Order&amp;&amp;</code>.</strong> <code>std::move(o)</code> restores the rvalue category.</li>
<li><strong>Call 6, <code>const Order&amp;</code>, the bug.</strong> <code>std::move(c)</code> has type <code>const Order&amp;&amp;</code>. It can't bind to <code>Order&amp;&amp;</code>, since that would let the callee modify a const object, but it can bind to <code>const Order&amp;</code>. So the code reads as a move and silently copies the string (and allocates, if it is longer than 15 characters). The same thing happens with <code>std::move</code> on a member inside a <code>const</code> member function. Running the program prints, in order, <code>const Order&amp;</code>, <code>Order&amp;&amp;</code>, <code>Order&amp;&amp;</code>, <code>const Order&amp;</code>, <code>Order&amp;&amp;</code>, <code>const Order&amp;</code>.</li>
</ol>`
      }
    ]
  }
}
]);
