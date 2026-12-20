/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Objects and Calls: this, layout, mangling, references, constructors and destructors, RVO, moves.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-objects",
  region: "cpph",
  title: "Objects and Calls",
  sections: [{ id: "this", label: "Member Functions Take a Hidden Pointer" }, { id: "bytes", label: "What a Class Costs in Bytes" }, { id: "mangle", label: "Names: Mangling and Overloading" }, { id: "refs", label: "References Are Pointers" }, { id: "ctor", label: "A Constructor Fills In Reserved Storage" }, { id: "life", label: "Where Constructors and Destructors Run" }, { id: "order", label: "The Order of Bases and Members" }, { id: "init", label: "Initializer Lists Versus Assignment in the Body" }, { id: "mustinit", label: "Members That Can't Be Assigned in the Body" }, { id: "refassign", label: "Assigning to a Reference Member Writes Through It" }, { id: "listorder", label: "Declaration Order Decides When, the List Decides How" }, { id: "nsdmi", label: "Default Member Initializers" }, { id: "valinit", label: "Default, Value and Zero Initialization" }, { id: "direct", label: "Parentheses Convert Arguments Silently" }, { id: "narrow", label: "Braces Reject Narrowing Conversions" }, { id: "vexing", label: "The Most Vexing Parse" }, { id: "ilist", label: "How Braces Pick an initializer_list Constructor" }, { id: "explicit", label: "Converting Constructors and explicit" }, { id: "delegate", label: "Delegating Constructors" }, { id: "funcnot", label: "Functional Notation: Temporaries and Guaranteed Copy Elision" }, { id: "member", label: "A Member Built by Its Owner's Initializer List" }, { id: "implgen", label: "What the Implicit Copy and Move Constructors Compile To" }, { id: "rvo", label: "Returning Objects: Return Slots and Elision" }, { id: "moves", label: "Value Categories and What a Move Copies" }],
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
<p><code>malloc</code> is storage with no lifetime started. For a plain struct of scalars that is enough: since C++20 (P0593R6), <code>malloc</code> implicitly creates objects of implicit-lifetime types in the block it returns, which made the usual C idiom well defined. A class with a non-trivial constructor that isn't an aggregate gets no such object. <code>(Book*)malloc(sizeof(Book))</code> for a class whose private member is a <code>std::vector&lt;int&gt;</code> points at 24 B of whatever the heap held, and no vector exists there. Calling <code>push_back</code> on it is undefined behavior even if the bytes happen to be zero, because the compiler may assume a live vector's invariants. Start the lifetime with placement new and end it explicitly, in reverse (<a href="#/cpp-heap/placement">Placement new</a>, and <a href="#/cpp-heap/rawobj">malloc Gives Storage, Not an Object</a> for what each step releases):</p>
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
<p>The order is the declaration order even if a constructor's member initializer list names the members in a different order. The reason is that a class can have many constructors but only one destructor, and the destructor must undo construction in exactly the reverse order whichever constructor ran. If each constructor could choose its own order, the destructor would need to know which one built the object. GCC warns with <code>-Wreorder</code> (in <code>-Wall</code>) when the initializer list is written out of order, since the list reads as if it ran in that order when it doesn't. What goes wrong when one member's initializer reads another is traced in <a href="#/cpp-objects/listorder">Declaration Order Decides When, the List Decides How</a>.</p>
<p>The same bookkeeping handles a constructor that throws. If <code>lsq</code>'s constructor throws, the object never existed, so <code>~Core</code>'s body does not run. The compiler instead destroys exactly the parts already built, <code>rob</code>, then the <code>Logger</code> and <code>Stats</code> bases, in reverse order. This is why a class that acquires two resources in its constructor body leaks the first if the second throws, and why each resource should be its own member with its own destructor, which <a href="#/cpp-lifetime/unwind">Object Lifetime and RAII</a> develops.</p>

<h3 id="sec-init">Initializer Lists Versus Assignment in the Body</h3>
<p>Every member is already constructed when the first statement of a constructor body runs, so the body can only change members, never create them. The rest of this page refers to the parts of a constructor call by number, so here they are in the order they run:</p>
<ol>
<li>The caller reserves the storage and passes its address as <code>this</code>. It may be a stack slot, a heap block, or a member's place inside an enclosing object.</li>
<li>Code the compiler inserted constructs the base classes, in the order of the class head (<a href="#/cpp-objects/order">The Order of Bases and Members</a>).</li>
<li>The same inserted code constructs each member, in declaration order. A member named in the <em>member initializer list</em>, <code>Ctor(args) : m1_(x), m2_(y) { body }</code>, is built with the list's arguments. Any other member gets its default member initializer (<code>uint64_t next = 0;</code>) if it has one, and is default-initialized otherwise (the full rule is in <a href="#/cpp-objects/nsdmi">Default Member Initializers</a>).</li>
<li>The body runs, on an object whose bases and members are all alive.</li>
</ol>
<p>Step 3 is the one place that chooses which constructor builds each member, and the list is how you take part in it. Writing <code>t_ = 9001;</code> in the body is therefore two operations: a default construction in step 3, then <code>operator=</code> in step 4.</p>
<p><code>operator=</code> is the function behind <code>=</code> on an object that already exists. <code>a = b</code> compiles to <code>a.operator=(b)</code>, which returns <code>*this</code> as a <code>T&amp;</code> so that assignments chain (how copy assignment is written safely is on <a href="#/cpp-lifetime/assign">Object Lifetime and RAII</a>). Some members can't take the two-operation route at all, because step 3 can't default-initialize them: references, <code>const</code> members and types with no default constructor must be initialized in the list (<a href="#/cpp-objects/mustinit">Members That Can't Be Assigned in the Body</a>).</p>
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
<p>A <code>std::vector</code> member that the body sizes with <code>reserve</code> is the case where the body is the right place, and counting its allocations shows how the steps divide the work. Take a class whose only member is <code>std::vector&lt;int&gt; ids_</code>, left out of the list, with <code>ids_.reserve(1000)</code> in the body. <code>Registry r;</code> makes exactly one heap allocation. Step 3 default-constructs <code>ids_</code>, and libstdc++'s default constructor (<code>_Vector_impl_data() : _M_start(), _M_finish(), _M_end_of_storage()</code> in <code>bits/stl_vector.h</code>) only sets the three pointers to <code>nullptr</code>. Step 4's <code>reserve(1000)</code> then makes the one allocation: 1000 × <code>sizeof(int)</code> = 1000 × 4 B = 4000 B on x86-64. The standard only promises <code>capacity() &gt;= n</code> afterwards, so the block may be larger in principle, but libstdc++'s <code>reserve</code> calls <code>_M_allocate(n)</code> with exactly n. It leaves <code>_M_start == _M_finish ==</code> the start of the block, because no element exists yet, and <code>_M_end_of_storage = _M_start + 1000</code>. The list couldn't do better here: <code>ids_(1000)</code> would create 1000 zeroed elements, a size and not a capacity, and no vector constructor reserves without also constructing elements. So the three pointer stores in step 3 are the whole cost of the body approach.</p>
<p>Two more things in that program are decided before it runs. Registry has no base class, so step 2 is empty, and that is known when the class is compiled: the constructor contains no test for bases, the code for step 2 is simply absent. And <code>sizeof(std::vector&lt;int&gt;)</code> is a compile-time constant, 24 B with libstdc++ on 64-bit targets (three pointers, and libc++ also uses three, though it isn't installed here to measure), but that is an implementation detail and not a rule of the language. Finally, <code>Registry r;</code> is the call. There is no syntax for calling a constructor by name on an object (<code>r.Registry()</code> fails with "invalid use of 'Registry::Registry'"), because a constructor runs exactly once per object, at the point its lifetime begins. Placement new (in <a href="#/cpp-objects/life">Where Constructors and Destructors Run</a>) is how you run one on storage you already have.</p>
<details class="ex"><summary>Example: one allocation, made by reserve in the body</summary>
<pre><code>#include &lt;cstdio&gt;
#include &lt;cstdlib&gt;
#include &lt;new&gt;
#include &lt;vector&gt;

<span class="cm">// Count every heap allocation the program makes through operator new.</span>
void* operator new(std::size_t n) {
    std::printf("  operator new(%zu)\\n", n);
    if (void* p = std::malloc(n)) return p;
    throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

class Registry {
public:
    Registry() {                                   <span class="cm">// ids_ is not in a list</span>
        std::printf("  body entered: capacity %zu, data %p\\n",
                    ids_.capacity(), static_cast&lt;const void*&gt;(ids_.data()));
        ids_.reserve(1000);
        std::printf("  after reserve: size %zu, capacity %zu\\n",
                    ids_.size(), ids_.capacity());
    }
    const std::vector&lt;int&gt;&amp; ids() const { return ids_; }
private:
    std::vector&lt;int&gt; ids_;
};

int main() {
    std::printf("sizeof(std::vector&lt;int&gt;) = %zu\\n", sizeof(std::vector&lt;int&gt;));
    Registry r;                                    <span class="cm">// calls Registry::Registry()</span>
    const std::vector&lt;int&gt;&amp; v = r.ids();
    const int* start = v.data();
    std::printf("finish - start = %td ints, end_of_storage - start = %td ints\\n",
                (start + v.size()) - start, (start + v.capacity()) - start);
}

<span class="cm">// g++ -std=c++17 -Wall registry.cpp (no warnings), output</span>
sizeof(std::vector&lt;int&gt;) = 24
  body entered: capacity 0, data (nil)
  operator new(4000)
  after reserve: size 0, capacity 1000
finish - start = 0 ints, end_of_storage - start = 1000 ints</code></pre>
<p>The first line inside the body shows step 3's work: capacity 0 and a null data pointer, with no <code>operator new</code> printed before it. The only allocation is the 4000 B one inside <code>reserve</code>. <code>data()</code> returns <code>_M_start</code>, <code>size()</code> is <code>_M_finish - _M_start</code> and <code>capacity()</code> is <code>_M_end_of_storage - _M_start</code>, which is how the last line reads the three pointers through the public interface.</p>
</details>

<h3 id="sec-mustinit">Members That Can't Be Assigned in the Body</h3>
<p>Assigning in the body is wasteful for a buffer, and for three kinds of member it doesn't compile at all. The cause is step 3. Any member the list doesn't name is default-initialized before the body runs, so a body assignment works only if default initialization is legal for the member and a later assignment means "give it its value". Each of these kinds breaks one of the two:</p>
<ul>
<li>A <code>const</code> member can't be default-initialized when its type is a scalar, because that would leave it holding an indeterminate value that no later statement may change. And assigning to it is forbidden anyway, since it is const.</li>
<li>A reference member has no unbound state, because a reference must refer to an object from the moment it exists. So step 3 has no way to default-initialize it, and a later assignment doesn't bind it either (the next section shows what it does instead).</li>
<li>A member whose class has no default constructor gives step 3 nothing to call.</li>
</ul>
<p>A feed handler has all three: a venue id fixed for its lifetime, a reference to the ring buffer it publishes into, and a scratch buffer whose only constructor takes a size. <code>explicit</code> on that constructor means it can't be used as an implicit conversion, so <code>Buffer b = 4096;</code> is rejected while <code>Buffer b(4096);</code> is fine, which keeps a stray integer from silently turning into a 4 KiB allocation. Written with assignments in the body, the class doesn't compile:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdint&gt;

struct Ring { int id_ = 0; };

struct Buffer {
    explicit Buffer(std::size_t bytes) : data_(new char[bytes]), bytes_(bytes) {}
    ~Buffer() { delete[] data_; }
    char* data_;
    std::size_t bytes_;
};

class FeedHandler {
public:
    FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
        venue_id_ = venue;
        ring_ = ring;
        scratch_ = Buffer(bytes);
    }
private:
    const std::uint32_t venue_id_;
    Ring&amp; ring_;
    Buffer scratch_;
};

int main() {
    Ring r;
    FeedHandler h(7, r, 4096);
}

<span class="cm">// g++ -std=c++17 -Wall -c feed_broken.cpp (paths trimmed)</span>
feed_broken.cpp: In constructor ‘FeedHandler::FeedHandler(uint32_t, Ring&amp;, std::size_t)’:
feed_broken.cpp:15:5: error: uninitialized const member in ‘const uint32_t’ {aka ‘const unsigned int’} [-fpermissive]
   15 |     FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
      |     ^~~~~~~~~~~
feed_broken.cpp:21:25: note: ‘const uint32_t FeedHandler::venue_id_’ should be initialized
   21 |     const std::uint32_t venue_id_;
      |                         ^~~~~~~~~
feed_broken.cpp:15:5: error: uninitialized reference member in ‘struct Ring&amp;’ [-fpermissive]
   15 |     FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
      |     ^~~~~~~~~~~
feed_broken.cpp:22:11: note: ‘Ring&amp; FeedHandler::ring_’ should be initialized
   22 |     Ring&amp; ring_;
      |           ^~~~~
feed_broken.cpp:15:69: error: no matching function for call to ‘Buffer::Buffer()’
   15 |     FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
      |                                                                     ^
feed_broken.cpp:15:69: note: there are 2 candidates
feed_broken.cpp:7:14: note: candidate 1: ‘Buffer::Buffer(std::size_t)’
    7 |     explicit Buffer(std::size_t bytes) : data_(new char[bytes]), bytes_(bytes) {}
      |              ^~~~~~
feed_broken.cpp:7:14: note: candidate expects 1 argument, 0 provided
feed_broken.cpp:6:8: note: candidate 2: ‘constexpr Buffer::Buffer(const Buffer&amp;)’
    6 | struct Buffer {
      |        ^~~~~~
feed_broken.cpp:6:8: note: candidate expects 1 argument, 0 provided
feed_broken.cpp:16:19: error: assignment of read-only member ‘FeedHandler::venue_id_’
   16 |         venue_id_ = venue;
      |         ~~~~~~~~~~^~~~~~~</code></pre>
<p>Where the errors point tells you which step failed. Three of the four are on line 15, the constructor's signature, not on any statement in the body, because step 3 is code the compiler generates at the constructor itself. The const and reference errors mark the constructor's name (column 5), and the Buffer error marks column 69, the <code>{</code> that opens the body, the point by which every member must exist. Only <code>venue_id_ = venue;</code> gets an error of its own, "assignment of read-only member", since assigning to a const is wrong whatever step 3 did. <code>ring_ = ring;</code> gets none, which is the subject of the next section. <code>scratch_ = Buffer(bytes);</code> is a legal assignment, so its only problem is step 3 (it would also double free at run time: the implicit copy assignment copies <code>data_</code>, and the temporary's destructor frees the block <code>scratch_</code> now points at, the shallow copy problem on <a href="#/cpp-lifetime/copy">Object Lifetime and RAII</a>).</p>
<p>Two parts of the messages need decoding. A bracketed flag at the end of a GCC diagnostic names the option that controls it. For a warning that is the <code>-W</code> flag that turns it on, and here it is <code>-fpermissive</code>, an option that downgrades some errors to warnings and accepts the code anyway. Never use it to get past these: the result would be a const member with no value and a reference bound to nothing. The "candidate" notes list every constructor GCC considered for <code>Buffer()</code>. The second is <code>Buffer(const Buffer&amp;)</code>, a copy constructor nobody wrote, which the compiler generated implicitly. There is no implicit move constructor among them, because <code>Buffer</code> declares a destructor, and a user-declared destructor suppresses it (<a href="#/cpp-lifetime/implicit">What the Compiler Generates</a> derives the rules).</p>
<p>The fix is to give step 3 what it needs, in the list: <code>: venue_id_(venue), ring_(ring), scratch_(bytes)</code>. With prints added to Ring and Buffer, the program shows each member built once:</p>
<details class="ex"><summary>Example: the feed handler initialized in its list</summary>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdint&gt;
#include &lt;cstdio&gt;

struct Ring {
    Ring() { std::puts("  Ring()"); }
    ~Ring() { std::puts("  ~Ring()"); }
    int id_ = 0;
};

struct Buffer {
    explicit Buffer(std::size_t bytes) : data_(new char[bytes]) {
        std::printf("  Buffer(size_t=%zu)\\n", bytes);
    }
    ~Buffer() { std::puts("  ~Buffer()"); delete[] data_; }
    char* data_;
};

class FeedHandler {
public:
    FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes)
        : venue_id_(venue), ring_(ring), scratch_(bytes) {
        std::printf("  FeedHandler body: venue_id_=%u, &amp;ring_=%p\\n",
                    venue_id_, static_cast&lt;void*&gt;(&amp;ring_));
    }
    ~FeedHandler() { std::puts("  ~FeedHandler body"); }
private:
    const std::uint32_t venue_id_;   <span class="cm">// offset 0, 4 B, then 4 B of padding</span>
    Ring&amp; ring_;                     <span class="cm">// offset 8, stored as an 8 B pointer</span>
    Buffer scratch_;                 <span class="cm">// offset 16, one 8 B pointer</span>
};

int main() {
    Ring r;
    std::printf("  &amp;r=%p\\n", static_cast&lt;void*&gt;(&amp;r));
    {
        FeedHandler h(7, r, 4096);
        std::printf("  sizeof(FeedHandler)=%zu\\n", sizeof(FeedHandler));
    }
    std::puts("  h destroyed, r still alive");
}

<span class="cm">// g++ -std=c++17 -Wall feed_fixed.cpp (no warnings), output</span>
  Ring()
  &amp;r=0x7ffd7835121c
  Buffer(size_t=4096)
  FeedHandler body: venue_id_=7, &amp;ring_=0x7ffd7835121c
  sizeof(FeedHandler)=24
  ~FeedHandler body
  ~Buffer()
  h destroyed, r still alive
  ~Ring()</code></pre>
<p><code>Ring()</code> prints once, for <code>r</code> in <code>main</code>. Binding <code>ring_(ring)</code> creates no object, so no Ring constructor runs: it records where <code>r</code> is. Taking the address of a reference gives the address of the object it refers to, which is why <code>&amp;ring_</code> in the body equals <code>&amp;r</code>. Destruction runs in reverse: the destructor body, then <code>~Buffer()</code> for <code>scratch_</code>, and nothing for <code>ring_</code> or <code>venue_id_</code>. A reference member has no destructor, because the object it refers to belongs to someone else, which is exactly what this design wants: <code>r</code> outlives <code>h</code> and is destroyed at the end of <code>main</code>.</p>
</details>
<p>Compiled, the fixed constructor shows what each kind of member costs. With Buffer's constructor defined out of line and <code>-O1 -fno-inline</code> so the call stays visible, the constructor is three stores and a call, and the hand-written C equivalent compiles to the same instructions:</p>
<details class="ex"><summary>Example: the feed handler's constructor in assembly and in C</summary>
<pre><code><span class="cm">// feed_asm.cpp: the same FeedHandler, with Buffer's constructor only declared</span>
struct Buffer { explicit Buffer(std::size_t bytes); ~Buffer(); char* data_; };
FeedHandler::FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes)
    : venue_id_(venue), ring_(ring), scratch_(bytes) {}
static_assert(sizeof(FeedHandler) == 24, "4 + 4 padding + 8 + 8");

<span class="cm">// feed_asm.c: what it means, written in C</span>
struct Ring { int id_; };
struct Buffer { char* data_; };
void Buffer_ctor(struct Buffer* this_, size_t bytes);
struct FeedHandler {
    uint32_t venue_id_;        <span class="cm">/* const only in the C++ type system */</span>
    struct Ring* ring_;        <span class="cm">/* the reference member */</span>
    struct Buffer scratch_;
};
void FeedHandler_ctor(struct FeedHandler* this_, uint32_t venue,
                      struct Ring* ring, size_t bytes) {
    this_-&gt;venue_id_ = venue;
    this_-&gt;ring_ = ring;
    Buffer_ctor(&amp;this_-&gt;scratch_, bytes);
}</code></pre>
<pre><code><span class="cm">// g++ -std=c++17 -O1 -fno-inline -masm=intel -S, directives trimmed.</span>
<span class="cm">// gcc -O1 -fno-inline on the C file emits the same instructions as FeedHandler_ctor.</span>
_ZN11FeedHandlerC2EjR4Ringm:           <span class="cm">// FeedHandler::FeedHandler(unsigned int, Ring&amp;, unsigned long)</span>
    sub   rsp, 8                        <span class="cm">// keep rsp 16 B aligned at the call</span>
    mov   eax, esi                      <span class="cm">// venue</span>
    mov   rsi, rcx                      <span class="cm">// bytes becomes Buffer's argument</span>
    mov   DWORD PTR [rdi], eax          <span class="cm">// venue_id_ at this+0: an ordinary 4 B store</span>
    mov   QWORD PTR 8[rdi], rdx         <span class="cm">// ring_ at this+8: the address of ring, 8 B</span>
    add   rdi, 16                       <span class="cm">// Buffer's this = this+16</span>
    call  _ZN6BufferC1Em@PLT            <span class="cm">// Buffer::Buffer(unsigned long), once, in place</span>
    add   rsp, 8
    ret
    .set  _ZN11FeedHandlerC1EjR4Ringm,_ZN11FeedHandlerC2EjR4Ringm</code></pre>
</details>
<p>Each line answers a question about the three members. <code>const</code> is purely a compile-time rule: initializing <code>venue_id_</code> is an ordinary store, the same instruction a non-const member gets, and nothing in the binary marks the field read-only. The reference member is stored as a pointer, the 8 B address of the Ring at offset 8, exactly as <a href="#/cpp-objects/refs">References Are Pointers</a> predicts. <code>scratch_</code> is constructed exactly once, directly at <code>this+16</code>, with no temporary and no copy. The layout is 4 B for <code>venue_id_</code>, 4 B of padding to bring the pointer-sized <code>ring_</code> to an 8 B boundary, 8 B for <code>ring_</code> and 8 B for <code>scratch_</code>'s pointer, 24 B in all. The symbol spells out the parameter list: <code>j</code> is <code>unsigned int</code> (what <code>uint32_t</code> is), <code>R4Ring</code> is <code>Ring&amp;</code> (<code>R</code> for lvalue reference, then the length-prefixed name) and <code>m</code> is <code>unsigned long</code> (<code>size_t</code>). If Buffer's constructor throws, a member built before it that has a destructor would need cleaning up, and the compiler would add a landing pad for it. Here neither earlier member has a destructor, so this constructor has none. How landing pads are found is out of scope here and is on <a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a>.</p>

<h3 id="sec-refassign">Assigning to a Reference Member Writes Through It</h3>
<p>The broken constructor's <code>ring_ = ring;</code> raised no error of its own, and the reason is that it is legal code with a different meaning. Once a reference is bound, every use of its name means the object it refers to, including the left side of <code>=</code>. So <code>ring_ = x</code> calls <code>Ring::operator=</code> on the referent and copies <code>x</code>'s contents into it. It never changes which object <code>ring_</code> refers to. A member function that looks like it points the handler at a different ring therefore overwrites the first ring instead:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdint&gt;
#include &lt;cstdio&gt;

struct Ring {
    explicit Ring(int id) : id_(id) {}
    Ring&amp; operator=(const Ring&amp; other) {
        std::printf("  operator=: copying Ring %d into Ring %d\\n", other.id_, id_);
        id_ = other.id_;
        return *this;
    }
    int id_;
};

class FeedHandler {
public:
    FeedHandler(std::uint32_t venue, Ring&amp; ring) : venue_id_(venue), ring_(ring) {}
    void swap_in(Ring&amp; other) { ring_ = other; }   <span class="cm">// looks like rebinding</span>
    const Ring* bound() const { return &amp;ring_; }
private:
    const std::uint32_t venue_id_;
    Ring&amp; ring_;
};

int main() {
    Ring r1(1), r2(2);
    FeedHandler h(7, r1);
    std::printf("  before: &amp;h.ring_=%p (&amp;r1=%p, &amp;r2=%p)\\n", static_cast&lt;const void*&gt;(h.bound()),
                static_cast&lt;void*&gt;(&amp;r1), static_cast&lt;void*&gt;(&amp;r2));
    h.swap_in(r2);
    std::printf("  after:  &amp;h.ring_=%p, r1.id_=%d, r2.id_=%d\\n",
                static_cast&lt;const void*&gt;(h.bound()), r1.id_, r2.id_);
}

<span class="cm">// g++ -std=c++17 -Wall rebind.cpp (no warnings), output</span>
  before: &amp;h.ring_=0x7ffd7c91ea68 (&amp;r1=0x7ffd7c91ea68, &amp;r2=0x7ffd7c91ea6c)
  operator=: copying Ring 2 into Ring 1
  after:  &amp;h.ring_=0x7ffd7c91ea68, r1.id_=2, r2.id_=2</code></pre>
<p>The handler still refers to <code>r1</code>, and <code>r1</code> now holds <code>r2</code>'s id. In a real feed handler that is silent corruption of a ring other code is reading. The assembly of <code>swap_in</code> shows why rebinding is impossible:</p>
<pre><code><span class="cm">// g++ -std=c++17 -O1 -fno-inline -masm=intel -S, directives trimmed</span>
_ZN11FeedHandler7swap_inER4Ring:       <span class="cm">// FeedHandler::swap_in(Ring&amp;), other in rsi</span>
    sub   rsp, 8
    mov   rdi, QWORD PTR 8[rdi]         <span class="cm">// load the stored pointer ring_ from this+8</span>
    call  _ZN4RingaSERKS_               <span class="cm">// Ring::operator=(Ring const&amp;) with this = that pointer</span>
    add   rsp, 8
    ret</code></pre>
<p>The function loads the hidden pointer from <code>this+8</code> and passes it as the <code>this</code> of <code>Ring::operator=</code>, with <code>other</code> left in <code>rsi</code> as its argument. In the symbol, <code>aS</code> is the Itanium code for <code>operator=</code> and <code>RKS_</code> is its parameter: <code>R</code> reference, <code>K</code> const, <code>S_</code> the first name already spelled out in the symbol, which is <code>Ring</code>, so a <code>const Ring&amp;</code>. No instruction writes to <code>8[rdi]</code>, and there is no source syntax that would produce one: every expression naming <code>ring_</code> means the referent. The only code that ever stores that pointer is step 3, so a reference member can only be bound there, through the list (or a default member initializer, below). The same fact is why the compiler defines <code>FeedHandler</code>'s implicit copy assignment as deleted: GCC rejects <code>x = y</code> on two such objects with "non-static reference member 'Ring&amp; F::r_', cannot use default assignment operator", since the generated operator could neither rebind <code>ring_</code> nor assign the const <code>venue_id_</code>. A class that needs a re-pointable handle stores a <code>Ring*</code> instead.</p>

<h3 id="sec-listorder">Declaration Order Decides When, the List Decides How</h3>
<p>The initializer list reads like a sequence of statements, but it isn't one. Declaration order decides <em>when</em> each member is constructed, and the list only decides <em>how</em>, meaning with which arguments. It helps to think of the list as a lookup table: step 3 walks the member declarations from top to bottom, and for each member looks up its name in the list to find its arguments. The order the entries are written in is never consulted. (Why the language insists on declaration order, one destructor that must undo any constructor, is in <a href="#/cpp-objects/order">The Order of Bases and Members</a>.)</p>
<p>That model predicts the bug. An initializer that reads another member reads it at the moment its own member is constructed. If the member it reads is declared later, it hasn't been constructed yet, and reading it is undefined behavior: for a scalar it holds whatever bytes were in the storage. A ring buffer for orders shows it. Its <code>Buffer</code> is declared first, and its list sizes the buffer from <code>elem_ * cap_</code>, two members declared after it:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;
#include &lt;cstring&gt;
#include &lt;new&gt;

<span class="cm">// This Buffer only records its size, so a garbage size prints instead of throwing.</span>
struct Buffer {
    explicit Buffer(std::size_t bytes) : bytes_(bytes) {
        std::printf("  Buffer(size_t=%zu) = %#zx\\n", bytes, bytes);
    }
    std::size_t bytes_;
};

class OrderRing {
public:
    OrderRing(std::size_t elem_size, std::size_t capacity)
        : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
        std::printf("  body: elem_=%zu cap_=%zu\\n", elem_, cap_);
    }
private:
    Buffer buf_;          <span class="cm">// declared first, so constructed first</span>
    std::size_t elem_;    <span class="cm">// offset 8</span>
    std::size_t cap_;     <span class="cm">// offset 16</span>
};

int main() {
    alignas(OrderRing) unsigned char storage[sizeof(OrderRing)];
    std::memset(storage, 0xAB, sizeof storage);      <span class="cm">// make "not yet written" visible</span>
    OrderRing* q = new (storage) OrderRing(64, 1024);
    q-&gt;~OrderRing();
}

<span class="cm">// g++ -std=c++17 -Wall orderring.cpp (warnings below), output</span>
  Buffer(size_t=16879089975265584185) = 0xea3e92e73b8fe439
  body: elem_=64 cap_=1024</code></pre>
<p><code>main</code> makes the uninitialized bytes visible on purpose. A plain local OrderRing would read whatever the stack held, which is often zero, and zero times anything is a plausible-looking empty buffer that hides the bug. So the program fills a byte array with <code>0xAB</code> and constructs the object in it with placement new, <code>new (storage) OrderRing(64, 1024)</code>, which runs the constructor on storage that already exists, then ends the lifetime with an explicit destructor call (both are introduced in <a href="#/cpp-objects/life">Where Constructors and Destructors Run</a>). <code>alignas(OrderRing)</code> gives the array OrderRing's alignment, 8 B here. Without it an <code>unsigned char</code> array only needs 1 B alignment, and constructing an object at an address that isn't a multiple of its alignment is itself undefined behavior.</p>
<p>The printed size is no random number. When <code>buf_</code> is constructed, <code>elem_</code> and <code>cap_</code> each still hold eight <code>0xAB</code> bytes, and their product modulo 2<sup>64</sup> is 0xABABABABABABABAB × 0xABABABABABABABAB mod 2<sup>64</sup> = 0xEA3E92E73B8FE439 = 16879089975265584185, exactly what Buffer received. The body then prints the right values, 64 and 1024, because by step 4 both members have been constructed. That is why stepping through the constructor body in a debugger won't catch this: every member looks correct there, and the damage is already inside <code>buf_</code>. The <code>-O0</code> assembly shows the order directly:</p>
<pre><code><span class="cm">// g++ -std=c++17 -O0 -masm=intel -S, directives trimmed</span>
_ZN9OrderRingC2Emm:                    <span class="cm">// OrderRing::OrderRing(unsigned long, unsigned long)</span>
    push  rbp
    mov   rbp, rsp
    sub   rsp, 32
    mov   QWORD PTR -8[rbp], rdi        <span class="cm">// spill this</span>
    mov   QWORD PTR -16[rbp], rsi       <span class="cm">// spill elem_size</span>
    mov   QWORD PTR -24[rbp], rdx       <span class="cm">// spill capacity</span>
    mov   rax, QWORD PTR -8[rbp]        <span class="cm">// rax = this, Buffer's this (buf_ is at offset 0)</span>
    mov   rdx, QWORD PTR -8[rbp]
    mov   rcx, QWORD PTR 8[rdx]         <span class="cm">// load elem_ from this+8: not written yet</span>
    mov   rdx, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR 16[rdx]        <span class="cm">// load cap_ from this+16: not written yet</span>
    imul  rdx, rcx
    mov   rsi, rdx
    mov   rdi, rax
    call  _ZN6BufferC1Em                <span class="cm">// buf_ constructed first, from garbage</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -16[rbp]
    mov   QWORD PTR 8[rax], rdx         <span class="cm">// elem_ = elem_size, only now</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -24[rbp]
    mov   QWORD PTR 16[rax], rdx        <span class="cm">// cap_ = capacity</span>
    ...                                 <span class="cm">// the body's printf</span>
    leave
    ret</code></pre>
<p>Both compilers warn about this program, and the warnings divide the work:</p>
<pre><code><span class="cm">// g++ -std=c++17 -Wall orderring.cpp (paths trimmed)</span>
orderring.cpp: In constructor ‘OrderRing::OrderRing(std::size_t, std::size_t)’:
orderring.cpp:23:17: warning: ‘OrderRing::cap_’ will be initialized after [-Wreorder]
   23 |     std::size_t cap_;     // offset 16
      |                 ^~~~
orderring.cpp:21:12: warning:   ‘Buffer OrderRing::buf_’ [-Wreorder]
   21 |     Buffer buf_;          // declared first, so constructed first
      |            ^~~~
orderring.cpp:16:5: warning:   when initialized here [-Wreorder]
   16 |     OrderRing(std::size_t elem_size, std::size_t capacity)
      |     ^~~~~~~~~
orderring.cpp:17:50: warning: member ‘OrderRing::elem_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                  ^~~~~
orderring.cpp:17:58: warning: member ‘OrderRing::cap_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                          ^~~~
orderring.cpp: In constructor ‘OrderRing::OrderRing(std::size_t, std::size_t)’:
orderring.cpp:17:50: warning: ‘*this.OrderRing::elem_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                  ^~~~~
orderring.cpp:17:58: warning: ‘*this.OrderRing::cap_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                          ^~~~

<span class="cm">// clang++-21 -std=c++17 -Wall orderring.cpp (paths trimmed)</span>
orderring.cpp:17:29: warning: field 'cap_' will be initialized after field 'buf_' [-Wreorder-ctor]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |           ~~~~~~~~~~~~~~~~  ^~~~~~~~~~~~~~  ~~~~~~~~~~~~~~~~~~
      |           buf_(elem_ * cap_)elem_(elem_size)cap_(capacity)
orderring.cpp:17:50: warning: field 'elem_' is uninitialized when used here [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                  ^
orderring.cpp:17:58: warning: field 'cap_' is uninitialized when used here [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                          ^
3 warnings generated.</code></pre>
<p>The reorder warning (<code>-Wreorder</code> in GCC, <code>-Wreorder-ctor</code> in Clang, both in <code>-Wall</code>) fires whenever the list's order differs from the declaration order, even when no initializer reads a member. It flags the misleading text, and Clang's fix-it line prints the list rewritten in the order it actually runs. <code>-Wuninitialized</code> catches the actual bad read. GCC reports it twice, once from the front end ("member ... is used uninitialized") and once from its later analysis pass ("*this.OrderRing::elem_"). Many codebases build with <code>-Werror</code>, which turns every warning into an error, so in practice the reorder warning alone fails the build.</p>
<p>There are two fixes, and the second is better. The first is to declare the members in dependency order, <code>elem_</code> and <code>cap_</code> before <code>buf_</code>. It works, but correctness then rests on the declaration order, which sits far from the constructor and which the next person may change to remove padding (<a href="#/cpp-objects/bytes">What a Class Costs in Bytes</a>) without knowing a constructor depends on it. The second is to initialize from the constructor's parameters rather than from other members: <code>buf_(elem_size * capacity)</code> reads nothing that step 3 builds, so it is correct in any declaration order, and RingCore in the next section does exactly that. The rule of thumb that follows is to write the list in declaration order, so it reads the way it runs and the reorder warning stays quiet, and to read parameters rather than members in it.</p>
<p>A sequence ring makes a good check of the model. It keeps its capacity and an index mask, and its constructor derives the capacity from the mask:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;
#include &lt;cstring&gt;
#include &lt;new&gt;

class SeqRing {
public:
    explicit SeqRing(std::size_t capacity) : mask_(capacity - 1), cap_(mask_ + 1) {}
    void dump() const { std::printf("  cap_=%#zx mask_=%#zx\\n", cap_, mask_); }
private:
    std::size_t cap_;     <span class="cm">// declared first, so cap_(mask_ + 1) runs first</span>
    std::size_t mask_;
};

int main() {
    alignas(SeqRing) unsigned char storage[sizeof(SeqRing)];
    std::memset(storage, 0xAB, sizeof storage);
    SeqRing* s = new (storage) SeqRing(4096);
    s-&gt;dump();
    s-&gt;~SeqRing();
}

<span class="cm">// g++ -std=c++17 -Wall seqring.cpp: -Wreorder and -Wuninitialized warnings, no errors. Output:</span>
  cap_=0xabababababababac mask_=0xfff</code></pre>
<p><code>void dump() const</code> is a const member function: the <code>const</code> after the parameter list makes <code>this</code> a <code>const SeqRing*</code>, so <code>dump</code> can read the members but not change them (<a href="#/cpp-objects/this">Member Functions Take a Hidden Pointer</a>). The program compiles, with warnings only, and step 3 runs like this:</p>
<ol>
<li>Step 3 takes the first declared member, <code>cap_</code>, and finds its entry <code>cap_(mask_ + 1)</code>. <code>mask_</code> hasn't been constructed and still holds 0xABABABABABABABAB, so <code>cap_</code> becomes 0xABABABABABABABAC.</li>
<li>It takes <code>mask_</code> and finds <code>mask_(capacity - 1)</code>, which reads the parameter: 4096 − 1 = 4095 = 0xfff.</li>
<li>The empty body runs, and <code>dump()</code> prints one correct member and one garbage member.</li>
</ol>
<p>Garbage is the usual result, but it is not a promise. The read is undefined behavior, so an optimizing compiler may assume it never happens and generate anything, and a different build may print something else or nothing useful at all. The fix reads only the parameter, in declaration order: <code>: cap_(capacity), mask_(capacity - 1)</code>, which prints <code>cap_=0x1000 mask_=0xfff</code> with no warnings.</p>
<p>Taken together, the last four sections come down to four facts. The body can't create members, because step 3 has already default-initialized every member the list leaves out, so assigning there is a second operation and sometimes a wasted allocation. That makes the list mandatory for const members, reference members and members with no default constructor, which have no usable default state. Assigning to a reference writes through it to the referent, so binding happens only in step 3. And step 3 runs in declaration order whatever order the list is written in, so an initializer should read parameters, not other members.</p>

<h3 id="sec-nsdmi">Default Member Initializers</h3>
<p>A class with several constructors has a maintenance problem: a member that should start at 0 has to appear in every constructor's list, and a constructor added later that forgets it leaves the member indeterminate. A <em>default member initializer</em> states the default once, at the declaration: <code>std::size_t orders_ = 0;</code> or <code>Tracer next_seq_{1};</code>. The braces are brace (list) initialization, which here calls <code>Tracer(int)</code> with 1, and which unlike <code>=</code> also rejects narrowing conversions such as a <code>double</code> into an <code>int</code>.</p>
<p>It is not a separate step that runs before or after the list. It plugs into step 3 as a fallback. For each member, in declaration order, step 3 now decides like this:</p>
<ol>
<li>If this constructor's list names the member, the list's arguments are used, and the default member initializer is never executed.</li>
<li>Otherwise, if the member has a default member initializer, it is used.</li>
<li>Otherwise, the member is default-initialized: a scalar is left indeterminate, a class type gets its default constructor, and a class with none (or a const or reference member) is a compile error, as in <a href="#/cpp-objects/mustinit">Members That Can't Be Assigned in the Body</a>.</li>
</ol>
<p>Only the <code>=</code> and <code>{}</code> forms are allowed inside a class. Parentheses fail, with an error that looks unrelated:</p>
<pre><code>struct Tracer {
    Tracer(int x) : v_(x) {}
    int v_;
};

class Session {
    Tracer next_seq_(1);          <span class="cm">// parentheses are not allowed here</span>
};

int main() { Session s; }

<span class="cm">// g++ -std=c++17 -Wall -c session_paren.cpp (paths trimmed)</span>
session_paren.cpp:7:22: error: expected identifier before numeric constant
    7 |     Tracer next_seq_(1);          // parentheses are not allowed here
      |                      ^
session_paren.cpp:7:22: error: expected ‘,’ or ‘...’ before numeric constant</code></pre>
<p>The parser reads <code>Tracer next_seq_(</code> as the start of a member function declaration, like <code>Tracer next_seq_(int);</code>, because inside a class a name followed by parentheses is a function declarator. So it expects a parameter declaration and finds the number 1. C++11 allowed only <code>=</code> and braces for default member initializers to avoid that ambiguity. The same ambiguity outside a class, where a declaration that looks like it constructs an object declares a function, is known as the most vexing parse and gets its own section later.</p>
<p>A session object with a default constructor and a constructor that sets the starting sequence number shows the fallback at work. <code>Tracer</code> prints its constructor and its <code>operator=</code>, so any double construction would show:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;

struct Tracer {
    Tracer(int x) : v_(x) { std::printf("  Tracer(int=%d)\\n", x); }
    Tracer&amp; operator=(int x) { std::printf("  operator=(int=%d)\\n", x); v_ = x; return *this; }
    int v_;
};

class Session {
public:
    Session() {}                                            <span class="cm">// no list at all</span>
    explicit Session(int start_seq) : next_seq_(start_seq) {}
    void dump(const char* name) const {
        std::printf("  %s: orders_=%zu next_seq_=%d\\n", name, orders_, next_seq_.v_);
    }
private:
    std::size_t orders_ = 0;      <span class="cm">// default member initializer, = form</span>
    Tracer next_seq_{1};          <span class="cm">// default member initializer, {} form</span>
};

int main() {
    std::puts("Session a;");
    Session a;
    std::puts("Session b(500);");
    Session b(500);
    a.dump("a");
    b.dump("b");
}

<span class="cm">// g++ -std=c++17 -Wall session.cpp (no warnings), output</span>
Session a;
  Tracer(int=1)
Session b(500);
  Tracer(int=500)
  a: orders_=0 next_seq_=1
  b: orders_=0 next_seq_=500</code></pre>
<p><code>a</code> uses the default, <code>Tracer(int=1)</code>. <code>b</code> prints only <code>Tracer(int=500)</code>: no <code>Tracer(int=1)</code> followed by an <code>operator=</code>, because rule 1 skips the default entirely when the list names the member. <code>orders_</code> is 0 in both, since neither list names it. The assembly shows how this works:</p>
<details class="ex"><summary>Example: both Session constructors in assembly and in C</summary>
<pre><code><span class="cm">// session_asm.cpp: the same Session, with Tracer's constructor only declared</span>
struct Tracer { Tracer(int x); int v_; };
Session::Session() {}
Session::Session(int start_seq) : next_seq_(start_seq) {}

<span class="cm">// session_asm.c: what it means, written in C</span>
struct Tracer { int v_; };
void Tracer_ctor(struct Tracer* this_, int x);
struct Session { size_t orders_; struct Tracer next_seq_; };
void Session_ctor(struct Session* this_) {                     <span class="cm">/* Session() */</span>
    this_-&gt;orders_ = 0;                                         <span class="cm">/* copied from = 0 */</span>
    Tracer_ctor(&amp;this_-&gt;next_seq_, 1);                          <span class="cm">/* copied from {1} */</span>
}
void Session_ctor_int(struct Session* this_, int start_seq) {  <span class="cm">/* Session(int) */</span>
    this_-&gt;orders_ = 0;                                         <span class="cm">/* copied from = 0 */</span>
    Tracer_ctor(&amp;this_-&gt;next_seq_, start_seq);                  <span class="cm">/* the list wins */</span>
}</code></pre>
<pre><code><span class="cm">// g++ -std=c++17 -O1 -fno-inline -masm=intel -S, directives trimmed.</span>
<span class="cm">// gcc -O1 -fno-inline on the C file emits the same instructions.</span>
_ZN7SessionC2Ev:                       <span class="cm">// Session::Session()</span>
    sub   rsp, 8
    mov   QWORD PTR [rdi], 0            <span class="cm">// orders_ = 0, copied from the default</span>
    add   rdi, 8                        <span class="cm">// Tracer's this = this+8</span>
    mov   esi, 1                        <span class="cm">// the 1 from next_seq_{1}</span>
    call  _ZN6TracerC1Ei@PLT            <span class="cm">// Tracer::Tracer(int)</span>
    add   rsp, 8
    ret
_ZN7SessionC2Ei:                       <span class="cm">// Session::Session(int), start_seq in esi</span>
    sub   rsp, 8
    mov   QWORD PTR [rdi], 0            <span class="cm">// orders_ = 0, still from the default</span>
    add   rdi, 8
    call  _ZN6TracerC1Ei@PLT            <span class="cm">// start_seq is already in esi, no 1 anywhere</span>
    add   rsp, 8
    ret</code></pre>
</details>
<p>The compiler copies each default into every constructor that doesn't override it, as if you had written it in that constructor's list. <code>Session()</code> stores 0 into <code>orders_</code> and passes 1 to Tracer's constructor. <code>Session(int)</code> still stores the 0, but the constant 1 doesn't appear in it at all, because the default for <code>next_seq_</code> is never evaluated there. The cost is zero beyond what the list version would generate, and unlike assignment in the body there is no double construction. The symbols end in the parameter lists, <code>Ev</code> for none and <code>Ei</code> for one <code>int</code>. Since a default only fills in step 3, the ordering rules of the previous section still apply to it: a default runs at its member's place in declaration order, so <code>std::size_t mask_ = cap_ - 1;</code> declared above <code>cap_</code> reads an unconstructed <code>cap_</code>, and GCC's <code>-Wuninitialized</code> reports that <code>cap_</code> "is used uninitialized".</p>
<p>One declaration can introduce several members, and the defaults then need careful reading. In <code>std::size_t elem_, cap_, head_ = 0, tail_ = 0, count_ = 0;</code> each <code>= 0</code> belongs only to the name right before it, exactly as in C's <code>int a, b = 0;</code>, where only <code>b</code> is initialized. So <code>head_</code>, <code>tail_</code> and <code>count_</code> have defaults, and <code>elem_</code> and <code>cap_</code> have none and must come from every constructor's list.</p>
<p>A ring buffer core puts the pieces together. Its size fields come from the list, its indices from the defaults, and its buffer from the parameters. <code>= delete</code> on Buffer's copy operations declares them and makes any use a compile error, which rules out the shallow copy seen earlier:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;
#include &lt;cstring&gt;

struct Buffer {
    explicit Buffer(std::size_t bytes) : data_(new char[bytes]), bytes_(bytes) {}
    ~Buffer() { delete[] data_; }
    Buffer(const Buffer&amp;) = delete;
    Buffer&amp; operator=(const Buffer&amp;) = delete;
    char* data_;
    std::size_t bytes_;
};

class RingCore {
public:
    RingCore(std::size_t elem_size, std::size_t capacity)
        : buf_(elem_size * capacity), elem_(elem_size), cap_(capacity) {}
    bool push(const void* elem) {
        if (count_ == cap_) return false;
        std::memcpy(buf_.data_ + tail_ * elem_, elem, elem_);
        tail_ = (tail_ + 1) % cap_;
        ++count_;
        return true;
    }
    void dump() const {
        std::printf("  bytes=%zu elem_=%zu cap_=%zu head_=%zu tail_=%zu count_=%zu\\n",
                    buf_.bytes_, elem_, cap_, head_, tail_, count_);
    }
private:
    Buffer buf_;
    std::size_t elem_, cap_, head_ = 0, tail_ = 0, count_ = 0;
};

int main() {
    RingCore r(64, 1024);
    r.dump();
    char msg[64] = "order 1";
    r.push(msg);
    r.dump();
}

<span class="cm">// g++ -std=c++17 -Wall ringcore.cpp (no warnings, also clean under -fsanitize=address,undefined), output</span>
  bytes=65536 elem_=64 cap_=1024 head_=0 tail_=0 count_=0
  bytes=65536 elem_=64 cap_=1024 head_=0 tail_=1 count_=1</code></pre>
<p>Step 3 walks the six members in declaration order. <code>buf_</code>, <code>elem_</code> and <code>cap_</code> are in the list, so rule 1 applies, and the list is written in that same order, so there is no reorder warning. <code>head_</code>, <code>tail_</code> and <code>count_</code> are not, so rule 2 gives each its <code>= 0</code>. Now suppose someone deletes <code>elem_(elem_size)</code> from the list. <code>elem_</code> has no default, so rule 3 default-initializes it, and for a <code>std::size_t</code> that means its value is indeterminate. Nothing fails at construction: reading it later, as <code>push</code> does for the offset and the <code>memcpy</code> length, is undefined behavior. <code>buf_(elem_size * capacity)</code> would still be correct, because it reads the parameters, not <code>elem_</code>, which is the payoff of the rule of thumb from the previous section.</p>

<h3 id="sec-valinit">Default, Value and Zero Initialization</h3>
<p>C has one rule for a variable with no initializer: a local holds whatever bytes were in its stack slot, and a global or <code>static</code> is zero. C++ keeps both halves, but a class type adds a question C never had. When you write <code>T t{}</code> for a class whose constructor leaves a member out of its list, is that member zero or garbage? The answer depends on how the class declares its default constructor, not on what the constructor does, and getting it wrong costs in one of two directions. Either a struct you believed was zeroed carries stale fields into a calculation, or a hot path you believed was free pays for a zero-fill.</p>
<p>The language has three kinds of initialization for this, and each of the three spellings below picks one:</p>
<ul>
<li><strong>Default-initialization</strong> is what <code>T t;</code> does, and what step 3 does to every member the list leaves out. It calls the default constructor, and for a scalar it does nothing at all, so the bytes stay as they were.</li>
<li><strong>Value-initialization</strong> is what <code>T t{};</code> and <code>T t = T();</code> do for a class with a default constructor (since C++17 the second form initializes <code>t</code> directly, with no temporary). If the default constructor is <em>user-provided</em>, value-initialization just calls it. Otherwise it first zero-initializes the whole object and then calls the implicit constructor, which still has to run if some member has a constructor of its own.</li>
<li><strong>Zero-initialization</strong> sets every scalar to 0 and every pointer to null. It is the first half of value-initialization, and it is also what every object with static storage gets before the program starts, which is why a global of a class type with a <code>constexpr</code> default constructor can sit in <code>.bss</code> (<a href="#/cpp-lifetime/handle">A Vector Is a Handle to Heap Memory</a>).</li>
</ul>
<p>Default-initialization of a class type is the case that gets misread. "An object of class type is never left uninitialized" is true only in the sense that its default constructor always runs, and that constructor does what was written in it and nothing more. Steps 3 and 4 still apply member by member. A scalar member that the list, a default member initializer and the body all leave alone stays indeterminate. A class-type member that nobody mentions gets its own default constructor. And if the class has no default constructor at all, <code>T a;</code> doesn't compile. So the guarantee is "the constructor runs", never "the members are zeroed". A price level with one member of each kind shows this, built once with static storage and once on the stack:</p>
<pre><code>struct Tracer { Tracer() { std::puts("Tracer()"); } };

class Level {
public:
    Level() { std::puts("Level()"); }    <span class="cm">// price_ and qty_ are not in a list</span>
    std::int64_t price() const { return price_; }
private:
    std::int64_t price_;
    std::uint32_t qty_;
    Tracer tag_;
};

Level g_level;                            <span class="cm">// static storage: zeroed, then Level()</span>

int main() {
    std::puts("main entered");
    Level lv;                             <span class="cm">// automatic storage: Level() only</span>
    std::printf("g_level.price() = %ld\\n", static_cast&lt;long&gt;(g_level.price()));
}

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra level.cpp (no warnings, also clean under -fsanitize=address,undefined), output</span>
Tracer()
Level()
main entered
Tracer()
Level()
g_level.price() = 0</code></pre>
<p>The <code>public:</code> label matters. A <code>class</code> starts out private, so without it the default constructor is private and both declarations fail to compile. The global is built before <code>main</code> starts, by an initialization function GCC registers in <code>.init_array</code>, and the local is built at its declaration. Both print <code>Tracer()</code> first, because <code>tag_</code> is a member built in step 3, before <code>Level</code>'s body runs in step 4. Neither constructor writes <code>price_</code> or <code>qty_</code>, yet the global reads 0. That zero comes from a step that has nothing to do with the constructor. An object with static storage (a global, a namespace-scope variable or a <code>static</code> local) is zero-initialized before its constructor runs, and that is free: the object sits in <code>.bss</code>, which the loader maps as zero-filled pages. The constructor then runs on top of the zeros, before <code>main</code> for a global and on first use for a <code>static</code> local. A local gets no such step. At <code>-O2</code>, with the local passed to a function in another file so that it can't be optimized away, the whole construction is the two inlined <code>puts</code> calls:</p>
<pre><code><span class="cm">// void make_level() { Level lv; consume(lv); }   g++ -std=c++20 -O2 -Wall -Wextra -masm=intel -S, canary trimmed</span>
level_asm.cpp:20:12: warning: ‘lv’ may be used uninitialized [-Wmaybe-uninitialized]
make_level():
    sub   rsp, 40                  <span class="cm">// lv at [rsp]: 8 + 4 + 1 B of members, padded to 16 B</span>
    ...
    lea   rdi, .LC0[rip]           <span class="cm">// "Tracer()": tag_'s constructor, step 3</span>
    call  puts@PLT
    lea   rdi, .LC1[rip]           <span class="cm">// "Level()": the body, step 4</span>
    call  puts@PLT
    mov   rdi, rsp                 <span class="cm">// &amp;lv, and no store to price_ or qty_ anywhere</span>
    call  consume(Level const&amp;)@PLT</code></pre>
<p>GCC even warns about it, because it can see an object whose first 12 B were never written being passed to a function that might read them. The opposite case is a member whose own default constructor was written to establish a valid state, which is true of every standard container:</p>
<pre><code>class Entry {
public:
    Entry() {}                           <span class="cm">// order_id_ and fills_ are not in a list</span>
    ...                                  <span class="cm">// dump() prints fills_ and its three raw pointers</span>
private:
    std::uint64_t order_id_;
    std::vector&lt;int&gt; fills_;
};

<span class="cm">// placement new into 0xAB-filled storage, like Entry e;   g++ -std=c++20 -O0 -Wall -Wextra entry.cpp, output</span>
  order_id_ bytes: 0xabababababababab
  fills_: size 0, capacity 0, pointers (nil) (nil) (nil)</code></pre>
<p><code>order_id_</code> keeps the fill. <code>fills_</code> is a valid empty vector even though <code>Entry</code>'s constructor never mentions it, because step 3 ran <code>std::vector&lt;int&gt;()</code>, which in libstdc++ sets its three pointers to null and allocates nothing (the cost counted in <a href="#/cpp-objects/init">Initializer Lists Versus Assignment in the Body</a>). The standard promises less than that: a default-constructed vector has <code>size() == 0</code>, and since C++17 its default constructor is <code>noexcept</code>. Three null pointers and no allocation is how libstdc++ meets that promise, not part of it.</p>
<p>For a scalar local, <code>int n;</code>, default-initialization emits no instructions at all. That is C's rule, kept for two reasons. C code has to compile as C++ at the same cost, and a mandatory zero-fill would be pure waste in the common case of a buffer that is about to be overwritten, such as a 4 KB scratch buffer handed to <code>read</code>. Writing <code>int n{};</code> value-initializes, which for a scalar means zero, and costs one store:</p>
<pre><code><span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra -masm=intel -S, canary lines trimmed</span>
default_int():                  <span class="cm">// int n; use(&amp;n);</span>
    sub   rsp, 24
    lea   rdi, 4[rsp]           <span class="cm">// &amp;n: the slot is reserved and never written</span>
    call  use(int*)@PLT
value_int():                    <span class="cm">// int n{}; use(&amp;n);</span>
    sub   rsp, 24
    lea   rdi, 4[rsp]
    mov   DWORD PTR 4[rsp], 0   <span class="cm">// the one store value-initialization costs</span>
    call  use(int*)@PLT
scratch():                      <span class="cm">// char buf[4096]; use_buf(buf);</span>
    sub   rsp, 4096
    or    QWORD PTR [rsp], 0    <span class="cm">// one probe of the new page (Ubuntu's -fstack-clash-protection), not a fill</span>
    sub   rsp, 24
    mov   rdi, rsp
    call  use_buf(char*)@PLT</code></pre>
<p>The same rule scales: value-initializing the 4 KB buffer would cost the <code>rep stosq</code> fill shown for <code>Book</code> below.</p>
<p>The deciding word is user-provided: a constructor the user declared that is not defaulted or deleted <em>on its first declaration</em>. <code>InClass() = default;</code> inside the class is not user-provided, because the compiler sees at the declaration that the body is its own. <code>OutClass();</code> in the class with <code>OutClass::OutClass() = default;</code> in a .cpp file is user-provided, even though it generates the same empty body. The reason is what a caller can see. A translation unit that includes the header sees only the declaration, a promise of a body somewhere else that could do anything, so the compiler there can't decide to zero-fill on the strength of a body it has never read. The rule therefore keys on the first declaration, the one every caller sees. Four classes that differ only in that declaration show the effect, each constructed three ways in 0xAB-filled storage as in <a href="#/cpp-objects/listorder">the previous sections</a>:</p>
<pre><code>struct NoCtor   { int64_t seq; int32_t qty; };                 <span class="cm">// no constructor at all</span>
struct InClass  { InClass() = default; int64_t seq; int32_t qty; };
struct OutClass { OutClass(); int64_t seq; int32_t qty; };
OutClass::OutClass() = default;                                 <span class="cm">// defaulted outside the class</span>
struct Empty    { Empty() {} int64_t seq; int32_t qty; };       <span class="cm">// empty body</span>

template &lt;class T&gt; void show(const char* name) {
    alignas(T) unsigned char s[sizeof(T)];
    std::memset(s, 0xAB, sizeof s);
    T* a = new (s) T;      <span class="cm">// initializes like T t;</span>
    ...                    <span class="cm">// print, refill with 0xAB</span>
    T* b = new (s) T{};    <span class="cm">// like T t{};</span>
    ...
    T* c = new (s) T();    <span class="cm">// like T t = T();</span>
    ...
}

<span class="cm">// g++ -std=c++20 -O0 -Wall -Wextra valinit.cpp (no warnings, also clean under -fsanitize=address,undefined), output</span>
  NoCtor    T t;        seq=0xabababababababab qty=0xabababab
  NoCtor    T t{};      seq=0 qty=0
  NoCtor    T t = T();  seq=0 qty=0
  InClass   T t;        seq=0xabababababababab qty=0xabababab
  InClass   T t{};      seq=0 qty=0
  InClass   T t = T();  seq=0 qty=0
  OutClass  T t;        seq=0xabababababababab qty=0xabababab
  OutClass  T t{};      seq=0xabababababababab qty=0xabababab
  OutClass  T t = T();  seq=0xabababababababab qty=0xabababab
  Empty     T t;        seq=0xabababababababab qty=0xabababab
  Empty     T t{};      seq=0xabababababababab qty=0xabababab
  Empty     T t = T();  seq=0xabababababababab qty=0xabababab</code></pre>
<p><code>T t;</code> leaves the bytes alone in every case, since default-initialization of a scalar does nothing. The braces zero <code>NoCtor</code> and <code>InClass</code>. (<code>NoCtor{}</code> is technically aggregate initialization, since a class with no user-declared constructor, no private or protected data members, no virtual functions and no virtual or non-public base classes is an aggregate, and a member the braces don't mention is initialized from <code>{}</code>, which is 0 for an integer. The result is the same.) <code>OutClass</code> and <code>Empty</code> stay 0xAB under every spelling, because their constructors are user-provided and value-initialization just calls them. <code>OutClass</code> is the trap: its source looks exactly like <code>InClass</code>, with one line moved to a .cpp file. The assembly shows the zero-fill as ordinary stores the caller emits before (or instead of) the constructor call:</p>
<pre><code><span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, endbr64 and directives trimmed</span>
in_default(InClass*):                 <span class="cm">// new (p) InClass;</span>
    ret                                <span class="cm">// nothing: the implicit constructor is trivial</span>
in_braces(InClass*):                  <span class="cm">// new (p) InClass{};</span>
    pxor    xmm0, xmm0
    movups  XMMWORD PTR [rdi], xmm0    <span class="cm">// zero all 16 B, padding included</span>
    ret
out_braces(OutClass*):                <span class="cm">// new (p) OutClass{};</span>
    ret                                <span class="cm">// the user-provided (empty) constructor, inlined: no zeroing</span>
str_braces(WithStr*):                 <span class="cm">// struct WithStr { WithStr() = default; int64_t seq; std::string sym; };</span>
    pxor    xmm0, xmm0
    lea     rax, 24[rdi]               <span class="cm">// &amp;sym's inline buffer</span>
    mov     QWORD PTR 32[rdi], 0
    movups  XMMWORD PTR [rdi], xmm0    <span class="cm">// zero-initialize all 40 B first...</span>
    movups  XMMWORD PTR 16[rdi], xmm0
    mov     QWORD PTR 8[rdi], rax      <span class="cm">// ...then std::string() points sym at its inline buffer</span>
    ret
book_braces(Book*):                   <span class="cm">// struct Book { int64_t px[512]; };  new (p) Book{};</span>
    mov     ecx, 512
    xor     eax, eax
    rep stosq                          <span class="cm">// 512 stores of 8 B: all 4 KB zeroed</span>
    ret</code></pre>
<p><code>WithStr</code> shows the two halves of value-initialization in order. The whole object is zeroed, then the implicit default constructor runs <code>std::string()</code>, which overwrites the pointer field with the address of the string's own inline buffer (<a href="#/cpp-containers/sso">Short Strings</a>). Zeroing <code>seq</code> was the point, and zeroing the string's fields first is redundant work GCC doesn't remove. <code>Book</code> shows the cost scaling with size: the braces cost a 4 KB fill on every construction, and <code>new (p) Book;</code> costs nothing. So the choice follows from how the object is used. A buffer the next instruction overwrites in full should be default-initialized, and a struct that is read before every field is written should be value-initialized or given default member initializers (<a href="#/cpp-objects/nsdmi">Default Member Initializers</a>), which make the zero independent of how the caller spells the construction.</p>
<p>One warning about reproducing the table above: build it at <code>-O2</code> and the <code>OutClass</code> and <code>Empty</code> rows print 0 instead of 0xAB. The memory wasn't zeroed. GCC's <code>-flifetime-dse</code> optimization, on by default when optimizing, treats an object's bytes as indeterminate from the moment its constructor starts, so the <code>memset</code> right before the placement new is a dead store, and GCC deletes it. The stack happened to hold zeros. Building with <code>-fno-lifetime-dse</code> brings the 0xAB rows back. It is the same lesson as the end of the previous section: reading an indeterminate value is undefined behavior, and the optimizer is entitled to make it print anything. To check a class yourself, compile a function that does <code>new (p) T{}</code> at <code>-O2 -S</code> and look for zeroing stores or a <code>memset</code> call. The trait <code>std::is_trivially_default_constructible_v&lt;T&gt;</code> doesn't settle it: it is false for any user-provided default constructor, but also for <code>WithStr</code>, whose braces still zero the whole object, because a member with its own constructor makes the implicit constructor non-trivial without making it user-provided.</p>
<p>What a read of an indeterminate value means changes in C++26. Through C++23 it is undefined behavior (apart from copying it through an <code>unsigned char</code> or <code>std::byte</code>), so the optimizer may assume it never happens. C++26 (P2795R5) makes it <em>erroneous behavior</em> for objects with automatic storage. Such an object starts out holding an erroneous value that the implementation picks without looking at the program's state. Reading it is still a bug, and implementations are encouraged to diagnose it, but the program's behavior stays defined. In practice that means the compiler writes a fixed pattern into the variable, so under C++26 <code>int n;</code> may cost the same store as <code>int n{}</code>. The attribute <code>[[indeterminate]]</code> opts a variable out, for buffers like <code>scratch()</code>'s where a fill would be wasted. Heap objects aren't covered and stay as before. None of this is in GCC 15: under <code>-std=c++26</code> it prints "‘indeterminate’ attribute directive ignored".</p>
<p>The compiler's warnings catch only the reads it can see. GCC 15 on four small functions, with the same result at <code>-O0</code> and <code>-O2</code>:</p>
<pre><code>int read_plain()        { int n; return n + 1; }            <span class="cm">// ‘n’ is used uninitialized [-Wuninitialized]</span>
int read_ptr()          { int m; int* p = &amp;m; return *p; }  <span class="cm">// ‘m’ is used uninitialized [-Wuninitialized]</span>
int read_branch(bool b) { int n; if (b) n = 1; return n; }  <span class="cm">// no warning</span>
void read_callee()      { int n; use(&amp;n); }                 <span class="cm">// no warning: use() might write n first</span>

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S</span>
read_branch(bool):
    mov   eax, 1                 <span class="cm">// b is never tested</span>
    ret</code></pre>
<p><code>read_branch</code> is the dangerous one. GCC gives no warning, and since the <code>b == false</code> path reads an indeterminate value, it is entitled to pick 1 for that value, so the function returns 1 without testing <code>b</code>. Clang 21 does warn there ("variable 'n' is used uninitialized whenever 'if' condition is false [-Wsometimes-uninitialized]"), but it misses <code>read_ptr</code>, which GCC catches, so neither compiler's set contains the other's. Nobody can warn about <code>read_callee</code>, because whether <code>use</code> reads or writes <code>n</code> is in another file. So the warnings are a backstop, not a proof. Initialize at the declaration, or run the tests under MemorySanitizer (Clang's <code>-fsanitize=memory</code>), which tracks uninitialized bits at run time.</p>

<h3 id="sec-direct">Parentheses Convert Arguments Silently</h3>
<p><code>T a(1, 2);</code> is <em>direct-initialization</em>, and it behaves exactly like a function call. The compiler collects <code>T</code>'s constructors, ranks them against the argument types with the ordinary overload rules, and emits a call to the winner. Those rules include every implicit conversion C allows, the lossy ones too, because C++ couldn't make old code stop compiling. So a constructor call can drop information without a word, and the generated code shows where:</p>
<pre><code>class Order {
public:
    Order(std::uint64_t id, std::int64_t px_ticks)
        : id_(id), px_(px_ticks), qty_(0) {}
    Order(std::uint64_t id, std::int64_t px_ticks, std::uint32_t qty)
        : id_(id), px_(px_ticks), qty_(qty) {}
    ...                                  <span class="cm">// dump() prints the three fields</span>
private:
    std::uint64_t id_;
    std::int64_t px_;
    std::uint32_t qty_;
};

Order a(7, 10050);          <span class="cm">// Order(uint64_t, int64_t)</span>
Order b(8, 10050, 300);     <span class="cm">// Order(uint64_t, int64_t, uint32_t)</span>
Order c(9, 10050.7);        <span class="cm">// double to int64_t, silently truncated</span>

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra order.cpp (no warnings), output</span>
  a: id_=7 px_=10050 qty_=0
  b: id_=8 px_=10050 qty_=300
  c: id_=9 px_=10050 qty_=0

<span class="cm">// nm -C order.o at -O0: two constructors, two symbols (plus their C2 twins)</span>
W Order::Order(unsigned long, long)                     <span class="cm">// _ZN5OrderC1Eml</span>
W Order::Order(unsigned long, long, unsigned int)       <span class="cm">// _ZN5OrderC1Emlj</span></code></pre>
<p>Picking between the two constructors costs nothing at run time. Each is a separate function with its own mangled symbol (<a href="#/cpp-objects/mangle">Names: Mangling and Overloading</a>), and the call site names one of them directly. The 0.7 in <code>c</code> is simply gone. GCC says nothing under <code>-Wall -Wextra</code>, and only <code>-Wfloat-conversion</code>, which <code>-Wconversion</code> includes, reports it: "conversion from ‘double’ to ‘int64_t’ {aka ‘long int’} changes value from ‘1.0050700000000001e+4’ to ‘10050’". Clang 21 warns by default, but only because the argument is a literal ("implicit conversion from 'double' to 'std::int64_t' (aka 'long') changes value from 10050.7 to 10050 [-Wliteral-conversion]").</p>
<p>With the constructor defined in another file, the call shows each conversion as the instructions the caller runs before the <code>call</code>:</p>
<pre><code><span class="cm">// Order(std::uint64_t, std::int64_t) declared only. g++ -std=c++20 -O2 -masm=intel -S, canary trimmed</span>
make_const():                       <span class="cm">// Order a(7, 10050); consume(a);</span>
    mov   esi, 7                    <span class="cm">// id: a 32-bit write zero-extends to all of rsi</span>
    mov   edx, 10050                <span class="cm">// px_ticks</span>
    mov   rdi, rsp                  <span class="cm">// this = &amp;a, the bottom of the frame</span>
    call  Order::Order(unsigned long, long)@PLT
make_runtime(unsigned long, double):    <span class="cm">// Order d(id, px); with px a runtime double</span>
    cvttsd2si rdx, xmm0             <span class="cm">// double to int64_t, truncating toward zero</span>
    mov   rsi, rdi                  <span class="cm">// id moves up one register to make room for this</span>
    mov   rdi, rsp
    call  Order::Order(unsigned long, long)@PLT
make_widen(unsigned int, int):      <span class="cm">// Order e(id, px); with 32-bit runtime arguments</span>
    movsxd rdx, esi                 <span class="cm">// int32_t to int64_t: copy the sign bit up</span>
    mov   esi, edi                  <span class="cm">// uint32_t to uint64_t: a 32-bit move zero-extends</span>
    mov   rdi, rsp
    call  Order::Order(unsigned long, long)@PLT

<span class="cm">// make_folded(), Order c(9, 10050.7); at -O0</span>
    mov   edx, 10050                <span class="cm">// converted at compile time: no cvttsd2si</span>
    mov   esi, 9
    mov   rdi, rax                  <span class="cm">// rax = &amp;c</span>
    call  Order::Order(unsigned long, long)@PLT</code></pre>
<p>The registers follow from <a href="#/cpp-objects/this">the hidden <code>this</code></a>. <code>this</code> takes <code>rdi</code>, so the written arguments start at <code>rsi</code>, and a caller that received <code>id</code> in <code>rdi</code> has to move it up one register. The conversions are cheap but not all free:</p>
<ul>
<li>Widening an unsigned value is free, because on x86-64 every write to a 32-bit register clears the upper 32 bits. That is why <code>mov esi, 7</code> is enough for a 64-bit parameter, and why the encoding is 5 B against 7 B for <code>mov rsi, 7</code>.</li>
<li>Widening a signed value needs the sign bit copied into the upper half, which takes one <code>movsxd</code>, a single-cycle ALU instruction.</li>
<li>A runtime <code>double</code> to integer conversion is <code>cvttsd2si</code>. The extra <code>t</code> means truncate, which is C's rule (toward zero, whatever MXCSR's rounding mode says). The instruction moves the value from the vector register file to the integer one, so it costs several cycles of latency. An out-of-range value gives 0x8000000000000000, and in C++ it is undefined behavior.</li>
<li>A constant is converted by the compiler's front end, even at <code>-O0</code>, since the value is already known while parsing. <code>Order c(9, 10050.7)</code> emits <code>mov edx, 10050</code>, and the program never contains 10050.7 at all.</li>
</ul>
<p>When the truncation is wanted, say so with <code>static_cast&lt;std::int64_t&gt;(px)</code>. It performs the same conversion and compiles to the same <code>cvttsd2si</code> (byte for byte the same function here), but it records the intent in the source and silences <code>-Wfloat-conversion</code> and the brace error in the next section. <code>static_cast&lt;T&gt;(x)</code> accepts only conversions the language defines between the two types: arithmetic conversions, enum to integer and back, <code>void*</code> to <code>T*</code>, base to derived pointers. A C-style cast <code>(T)x</code> also falls back to <code>const_cast</code> and <code>reinterpret_cast</code>, so it can silently cast away <code>const</code> or reinterpret a pointer's bits. Round to nearest is a different operation, <code>std::llround</code>, not a cast.</p>
<p>Both <code>Order</code> constructors are defined inside the class body, and a member function defined there is implicitly <code>inline</code>. The keyword is a linkage rule, not an optimization request: an inline function may be defined in every translation unit that includes the header, as long as the definitions are identical, and the linker keeps one copy. That is why <code>nm</code> prints <code>W</code> above. At <code>-O0</code> GCC emits each constructor as a weak symbol in its own COMDAT group so the duplicates can be merged. Whether a call is actually replaced by the body is the optimizer's decision, which starts at <code>-O1</code> and needs the definition to be visible. At <code>-O2</code>, <code>order.o</code> has no <code>Order</code> symbol at all, because every call was inlined and no copy was needed. A constructor declared in the header and defined in a .cpp file, as in the listing above, is always a real <code>call</code> unless link-time optimization (<code>-flto</code>) lets the optimizer see across files (<a href="#/cpp-cost/inline">Inlining and What Blocks It</a>).</p>

<h3 id="sec-narrow">Braces Reject Narrowing Conversions</h3>
<p>The conversion that dropped the 0.7 is legal because C allowed it, and parentheses had to keep C's rules. Braces arrived in C++11 with no old code using them, so they got a stricter rule. <code>Order a{7, 10050};</code> picks the same constructor by the same overload rules as the parentheses (unless the class has an initializer_list constructor, covered two sections on) and emits the same code. But a <em>narrowing</em> conversion of any element is ill-formed. The check is entirely at compile time, so it costs nothing on the machine. [dcl.init.list] defines narrowing as five cases:</p>
<ol>
<li>Floating to integer is always narrowing, even for a constant with no fraction: <code>int a{2.0}</code> fails, because the rule is about the types, and the type can't hold a fraction.</li>
<li>Integer to floating is narrowing unless the source is a constant whose value survives the conversion exactly. <code>double c{16777217}</code> is fine, since a <code>double</code> has a 53-bit significand. <code>float f{16777217}</code> fails, since 2<sup>24</sup> + 1 needs 25 bits and a <code>float</code> has 24.</li>
<li>Wider floating to narrower (<code>double</code> to <code>float</code>) is narrowing unless the source is a constant within the target's range. Losing precision is allowed: <code>float f{0.1}</code> compiles, <code>float f{1e300}</code> doesn't.</li>
<li>Integer to an integer type that can't represent every value of the source type is narrowing, signed and unsigned mismatches included, unless the source is a constant that fits. <code>int32_t</code> to <code>int64_t</code> never narrows. <code>int32_t</code> to <code>uint64_t</code> does, because of the negative values, and <code>uint64_t</code> to <code>int64_t</code> does, because of the values above 2<sup>63</sup> − 1.</li>
<li>A pointer or pointer to member converted to <code>bool</code> is narrowing. This case was added in C++20 (P1957R2), so that a <code>const char*</code> can't silently select a <code>bool</code> overload.</li>
</ol>
<p>"Constant" means a constant expression, which includes a <code>const</code> integer variable initialized from a constant. With <code>const std::int32_t tick = 10050;</code>, <code>Order e{tick, tick}</code> compiles, because the compiler knows 10050 fits both parameter types. The same <code>Order</code> class, built from runtime values:</p>
<pre><code>void build(std::uint64_t id, std::int32_t px32, double pxd) {
    Order a{id, id};            <span class="cm">// 1: uint64_t to int64_t, runtime: narrowing</span>
    Order b{id, px32};          <span class="cm">// 2: int32_t to int64_t: every value fits, fine</span>
    Order c{px32, 10050};       <span class="cm">// 3: int32_t to uint64_t: negatives don't fit, narrowing</span>
    Order d{id, pxd};           <span class="cm">// 4: double to int64_t: always narrowing</span>
    const std::int32_t tick = 10050;
    Order e{tick, tick};        <span class="cm">// 5: a constant that fits, fine</span>
}

<span class="cm">// g++ -std=c++20 -Wall -Wextra -c narrow.cpp: three warnings, and the object file is built</span>
narrow.cpp:12:17: warning: narrowing conversion of ‘id’ from ‘uint64_t’ {aka ‘long unsigned int’} to ‘int64_t’ {aka ‘long int’} [-Wnarrowing]
narrow.cpp:14:13: warning: narrowing conversion of ‘px32’ from ‘int32_t’ {aka ‘int’} to ‘uint64_t’ {aka ‘long unsigned int’} [-Wnarrowing]
narrow.cpp:15:17: warning: narrowing conversion of ‘pxd’ from ‘double’ to ‘int64_t’ {aka ‘long int’} [-Wnarrowing]

<span class="cm">// clang++-21 -std=c++20 -Wall -Wextra -c narrow.cpp: three errors (fix-it notes trimmed)</span>
narrow.cpp:12:17: error: non-constant-expression cannot be narrowed from type 'std::uint64_t' (aka 'unsigned long') to 'std::int64_t' (aka 'long') in initializer list [-Wc++11-narrowing]
narrow.cpp:14:13: error: non-constant-expression cannot be narrowed from type 'std::int32_t' (aka 'int') to 'std::uint64_t' (aka 'unsigned long') in initializer list [-Wc++11-narrowing]
narrow.cpp:15:17: error: type 'double' cannot be narrowed to 'std::int64_t' (aka 'long') in initializer list [-Wc++11-narrowing]</code></pre>
<p><code>Order a{id, id}</code> is rejected on its second argument only, since <code>id</code> into the <code>uint64_t</code> slot is an exact match. GCC's handling is the trap. It follows the standard for constants and turns each constant case above (<code>int{2.0}</code>, <code>float{16777217}</code>, <code>float{1e300}</code>, <code>unsigned char{256}</code>, <code>unsigned{-1}</code>) into an error. A runtime source, though, gets only a warning, and the conversion then happens exactly as it would in parentheses. Clang 21 errors on all of them. So code that builds with GCC can fail with Clang. Adding <code>-Werror=narrowing</code> or <code>-pedantic-errors</code> makes GCC agree ("error: narrowing conversion of ‘id’ ..."). Clang's fix-it note suggests <code>static_cast&lt;int64_t&gt;( )</code>, which is the right change when the conversion is intended. The same check applies inside a default member initializer's braces (<a href="#/cpp-objects/nsdmi">Default Member Initializers</a>) and to every element of an initializer_list, where it has a nastier consequence, shown below.</p>

<h3 id="sec-vexing">The Most Vexing Parse</h3>
<p>C++ inherited C's declaration grammar, and two pieces of it collide with constructor syntax. <code>int f();</code> declares a function, and a declarator may sit in redundant parentheses, so <code>int (x);</code> declares a variable <code>x</code>. A constructor call written with parentheses uses the same tokens, so some statements can be read either as an object definition or as a declaration. The standard settles every such case the same way: if a statement can be a declaration, it is one ([dcl.ambig.res]). The rule keeps every valid C declaration meaning what it meant in C, and the price is that some lines that look like they construct an object declare a function instead and construct nothing:</p>
<pre><code>struct Timer  { Timer(); ~Timer(); void start(); };
struct Buffer { Buffer() : bytes_(4096) {} std::size_t bytes_; };
struct Ring   { explicit Ring(Buffer b) : bytes_(b.bytes_) {} std::size_t size() const; std::size_t bytes_; };

int main() {
    Timer t();               <span class="cm">// declares a function t() returning Timer</span>
    Ring r(Buffer());        <span class="cm">// declares a function r taking a function pointer</span>
    t.start();
    std::printf("%zu\\n", r.size());
}

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra -c vexing.cpp (notes trimmed)</span>
vexing.cpp:20:12: warning: empty parentheses were disambiguated as a function declaration [-Wvexing-parse]
   20 |     Timer t();
      |            ^~
vexing.cpp:21:11: warning: parentheses were disambiguated as a function declaration [-Wvexing-parse]
   21 |     Ring r(Buffer());
      |           ^~~~~~~~~~
vexing.cpp:22:7: error: request for member ‘start’ in ‘t’, which is of non-class type ‘Timer()’
   22 |     t.start();
      |       ^~~~~
vexing.cpp:23:28: error: request for member ‘size’ in ‘r’, which is of non-class type ‘Ring(Buffer (*)())’
   23 |     std::printf("%zu\\n", r.size());
      |                            ^~~~</code></pre>
<p><code>Timer t();</code> is the simple case: a name, then an empty parameter list, which is a function declaration, exactly as in C. <code>Ring r(Buffer());</code> is the case that gave the parse its name. Inside a parameter list, <code>Buffer()</code> can be read as an unnamed parameter of type "function taking nothing and returning Buffer", and a parameter of function type is adjusted to a pointer, as an array parameter is in C. So <code>r</code> becomes a function taking a <code>Buffer (*)()</code> and returning <code>Ring</code>, which is exactly the type GCC prints in the error. Neither line emits a single instruction or calls a constructor, and the errors only appear because the next lines use <code>t</code> and <code>r</code> as objects.</p>
<p>That makes the dangerous case the object you never use, such as a scope timer or a lock guard, whose whole job is its constructor and destructor. Then nothing fails to compile. A lock written with the redundant-parentheses form is the worst version:</p>
<pre><code>std::mutex book_mtx;
int64_t fills = 0;

void on_fill() {
    std::unique_lock&lt;std::mutex&gt;(book_mtx);   <span class="cm">// meant: lock book_mtx for this scope</span>
    ++fills;
}

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra -masm=intel -S (notes trimmed)</span>
vexing_lock.cpp:8:33: warning: unnecessary parentheses in declaration of ‘book_mtx’ [-Wparentheses]
on_fill():
    add   QWORD PTR fills[rip], 1   <span class="cm">// the whole function: no lock, no unlock</span>
    ret</code></pre>
<p>The line reads as <code>std::unique_lock&lt;std::mutex&gt; book_mtx;</code> with parentheses around the name: a new local called <code>book_mtx</code> that shadows the global, built by <code>unique_lock</code>'s default constructor, which owns no mutex. The increment runs unlocked, and the generated code is one <code>add</code>. GCC reports it only under <code>-Wparentheses</code> (in <code>-Wall</code>), and Clang 21 under <code>-Wvexing-parse</code> ("parentheses were disambiguated as redundant parentheses around declaration of variable named 'book_mtx'"). <code>std::lock_guard</code> has no default constructor, so the same mistake with it fails to compile ("no matching function for call to ‘std::lock_guard&lt;std::mutex&gt;::lock_guard()’"), which is one reason to prefer it for a plain scoped lock. Giving the guard a name, <code>std::unique_lock&lt;std::mutex&gt; lk(book_mtx);</code>, is the fix.</p>
<p>Braces end the ambiguity because no declarator can begin with <code>{</code>, so a braced initializer can only start an object definition. <code>Timer t{};</code> and <code>Ring r{Buffer{}};</code> both construct objects, and so does <code>Ring r((Buffer()));</code>, since a parameter declaration can't begin with a parenthesis either. The braces aren't a pure spelling change: <code>Timer t{}</code> value-initializes and <code>Timer t;</code> default-initializes, which by the previous section differ for a class whose default constructor isn't user-provided. The same ambiguity inside a class body is why a default member initializer can't use parentheses at all (<a href="#/cpp-objects/nsdmi">Default Member Initializers</a>). To catch both forms, build with <code>-Wall</code> (GCC's <code>-Wvexing-parse</code> is on by default and <code>-Wparentheses</code> is in <code>-Wall</code>) and treat the warnings as errors.</p>

<h3 id="sec-ilist">How Braces Pick an initializer_list Constructor</h3>
<p>C++11 made braces a uniform way to initialize anything, partly to end the vexing parse and to reject narrowing, and partly so a container could be written as its list of elements, <code>{100, 200, 300}</code>. The two goals collide in any class that has both a list constructor and ordinary ones, because <code>{10, 1}</code> could mean the list of 10 and 1 or the arguments 10 and 1. The everyday consequence, that <code>vector&lt;int&gt; v{10, 1}</code> is two elements and <code>v(10, 1)</code> is ten, is on <a href="#/stl-containers/declare">Declaring and Initializing</a>. This section covers the mechanism underneath it, because the same mechanism decides what a braced list costs.</p>
<p>A <code>std::initializer_list&lt;E&gt;</code> is not a container. In libstdc++ it is two fields, <code>_M_array</code> (a pointer) and <code>_M_len</code>, 16 B in all. For a braced list, the compiler creates a hidden array of <code>const E</code>, the <em>backing array</em>, initializes each element from the braces, and passes the constructor a list object that points at it. Overload resolution for braces then runs in two phases ([over.match.list]):</p>
<ol>
<li>If the class has any initializer-list constructor (first parameter <code>std::initializer_list&lt;E&gt;</code> or a reference to one, any other parameters defaulted), only those are considered, with the whole braced list as a single argument. If one is viable, the best of them wins, even when an ordinary constructor would match the elements exactly.</li>
<li>Only if no list constructor is viable are all constructors considered, with the elements as separate arguments.</li>
</ol>
<p>Empty braces are the exception: <code>{}</code> on a class with a default constructor value-initializes (<a href="#/cpp-objects/valinit">Default, Value and Zero Initialization</a>) and never reaches the list constructor. A class with three constructors shows each path:</p>
<pre><code>struct Levels {
    Levels();
    Levels(int count, int px);
    Levels(std::initializer_list&lt;double&gt; l);
};

<span class="cm">// each constructor prints its signature, output of g++ -std=c++20 -O2 -Wall -Wextra</span>
Levels a(10, 1);    <span class="cm">//   Levels(int=10, int=1)                       parentheses never see the list constructor</span>
Levels b{10, 1};    <span class="cm">//   Levels(initializer_list&lt;double&gt;), size 2     phase 1 wins, int converts to double</span>
Levels c{};         <span class="cm">//   Levels()                                    empty braces: value-initialization</span>
Levels d({});       <span class="cm">//   Levels(initializer_list&lt;double&gt;), size 0     an explicit empty list argument</span></code></pre>
<p>Phase 1 doesn't back off when the list constructor is a bad fit. With <code>int</code> variables instead of constants, <code>Levels b{count, px}</code> still selects <code>initializer_list&lt;double&gt;</code>, and converting a non-constant <code>int</code> to <code>double</code> is narrowing, which is ill-formed inside braces. (A constant that fits exactly, like 10, is not narrowing.) The two compilers report it differently:</p>
<pre><code><span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra -c ilist_err.cpp: a warning, and the object file is built</span>
ilist_err.cpp:12:14: warning: narrowing conversion of ‘count’ from ‘int’ to ‘double’ [-Wnarrowing]
   12 |     Levels b{count, px};
      |              ^~~~~

<span class="cm">// clang++-21 -std=c++20 -Wall -Wextra -c ilist_err.cpp: an error</span>
ilist_err.cpp:12:14: error: non-constant-expression cannot be narrowed from type 'int' to 'double' in initializer list [-Wc++11-narrowing]</code></pre>
<p>GCC documents this split: narrowing a constant is an error, and narrowing a non-constant is only a warning. So code that builds with GCC can fail with Clang, and <code>-Werror=narrowing</code> makes GCC agree with Clang. Either way the ordinary <code>(int, int)</code> constructor is never chosen, so a class should add a list constructor only when braces of its element type really do mean "these elements".</p>
<p>The backing array also explains what a list costs. Its elements are <code>const</code>, so a container can only copy out of it, never move, and the array is destroyed at the end of the full expression. With an element type that prints its constructors:</p>
<pre><code>std::vector&lt;Sym&gt; v{"AAPL", "MSFT"};

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra ilist.cpp, output</span>
  Sym(const char*=AAPL)       <span class="cm">// the backing array, element 0</span>
  Sym(const char*=MSFT)       <span class="cm">// element 1</span>
  Sym(const Sym&amp;) copy AAPL   <span class="cm">// vector copies each element into its heap buffer</span>
  Sym(const Sym&amp;) copy MSFT
  ~Sym() MSFT                 <span class="cm">// the backing array dies at the semicolon, in reverse</span>
  ~Sym() AAPL
end of scope
  ~Sym() AAPL                 <span class="cm">// the vector's elements</span>
  ~Sym() MSFT</code></pre>
<p>Every element is built twice, even though <code>Sym</code> has a <code>noexcept</code> move constructor, and for a <code>std::string</code> longer than the inline buffer each copy is an allocation. The same rule makes a list of move-only elements impossible. <code>std::vector&lt;std::unique_ptr&lt;Req&gt;&gt; q{std::make_unique&lt;Req&gt;(), std::make_unique&lt;Req&gt;()};</code> fails inside libstdc++ with "use of deleted function ‘std::unique_ptr&lt;...&gt;::unique_ptr(const std::unique_ptr&lt;...&gt;&amp;)’", because copying out of the const array needs the copy constructor <code>unique_ptr</code> deletes. The fix in both cases is <code>reserve</code> followed by <code>emplace_back</code>, which builds each element once, in place. For trivially copyable elements the backing array costs nothing, because the compiler folds it into constants:</p>
<pre><code>std::vector&lt;int64_t&gt; make_levels() { return {100250, 100275, 100300, 100325}; }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, directives trimmed</span>
make_levels():
    push    rbx
    mov     rbx, rdi                    <span class="cm">// the return slot</span>
    mov     edi, 32
    call    operator new(unsigned long)@PLT    <span class="cm">// 4 elements × 8 B</span>
    movdqa  xmm0, XMMWORD PTR .LC0[rip]   <span class="cm">// {100250, 100275} from .rodata</span>
    lea     rdx, 32[rax]
    mov     QWORD PTR [rbx], rax        <span class="cm">// _M_start</span>
    movups  XMMWORD PTR [rax], xmm0
    movdqa  xmm0, XMMWORD PTR .LC1[rip]   <span class="cm">// {100300, 100325}</span>
    mov     QWORD PTR 16[rbx], rdx      <span class="cm">// _M_end_of_storage</span>
    movups  XMMWORD PTR 16[rax], xmm0
    mov     rax, rbx
    mov     QWORD PTR 8[rbx], rdx       <span class="cm">// _M_finish</span>
    pop     rbx
    ret</code></pre>
<p>No list object, no loop and no constructor call survive. To check a class yourself, give its element type printing constructors as above, or compile at <code>-O2 -S</code> and count the copy-constructor calls between the list's construction and its destruction.</p>
<p>When the list constructor isn't inlined, the call shows what a list is in the ABI. Here is a ladder of price levels whose constructor, in another file, copies the list into a vector:</p>
<pre><code>class Ladder {
public:
    Ladder(std::initializer_list&lt;std::int64_t&gt; px);   <span class="cm">// defined in another file</span>
private:
    std::vector&lt;std::int64_t&gt; px_;
};
void make_const()                    { Ladder b{10050, 10051, 10052};     consume(b); }
void make_runtime(std::int64_t best) { Ladder b{best, best + 1, best + 2}; consume(b); }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, canary and landing pads trimmed</span>
make_const():
    push  r14                        <span class="cm">// r14 and rbx: saved for the landing pad</span>
    mov   edx, 3                     <span class="cm">// list size: the second half of the list</span>
    push  rbx
    sub   rsp, 40                    <span class="cm">// b at [rsp], 24 B, canary at 24[rsp]</span>
    lea   rsi, C.0.0[rip]            <span class="cm">// list pointer: the backing array, in .rodata</span>
    mov   rdi, rsp                   <span class="cm">// this = &amp;b</span>
    call  Ladder::Ladder(std::initializer_list&lt;long&gt;)@PLT
    ...
C.0.0:
    .quad 10050
    .quad 10051
    .quad 10052
make_runtime(long):
    push  r14
    mov   edx, 3
    push  rbx
    sub   rsp, 72
    lea   rax, 1[rdi]
    mov   QWORD PTR 32[rsp], rdi     <span class="cm">// the backing array, built on the stack: best</span>
    add   rdi, 2
    mov   QWORD PTR 48[rsp], rdi     <span class="cm">// best + 2</span>
    lea   rsi, 32[rsp]
    mov   rdi, rsp                   <span class="cm">// b at [rsp]</span>
    mov   QWORD PTR 40[rsp], rax     <span class="cm">// best + 1</span>
    call  Ladder::Ladder(std::initializer_list&lt;long&gt;)@PLT

<span class="cm">// clang++-21 -std=c++20 -O2 -masm=intel -S, make_const()</span>
    push   rbx
    sub    rsp, 64
    movups xmm0, xmmword ptr [rip + .Lconstinit]   <span class="cm">// 10050, 10051 from .rodata</span>
    movaps xmmword ptr [rsp + 32], xmm0            <span class="cm">// copied into a stack array</span>
    mov    qword ptr [rsp + 48], 10052
    lea    rbx, [rsp + 8]                          <span class="cm">// b at rsp+8</span>
    lea    rsi, [rsp + 32]
    mov    edx, 3
    mov    rdi, rbx
    call   Ladder::Ladder(std::initializer_list&lt;long&gt;)@PLT</code></pre>
<p>The list object is 16 B, a pointer and a count, and trivially copyable, so the System V ABI passes it in two registers like any two-field struct: <code>rsi</code> holds the pointer and <code>rdx</code> the count, after <code>this</code> in <code>rdi</code>. Where the pointer points is where the compilers differ. GCC 15 points it at a static array in <code>.rodata</code> when every element is a constant. Earlier standards required a fresh array for every evaluation of the braces. C++26's P2752R3 lets the array have static storage, and GCC applies it in every language mode (the <code>-std=c++11</code> output is the same). Clang 21 still builds a new array on the stack each time, with a 16 B load from its constant pool, an aligned 16 B store, and an 8 B store. When the elements are runtime values, both compilers have to build the array on the stack.</p>
<p>The frame sizes follow from the ABI's alignment rule: <code>rsp</code> must be a multiple of 16 at every <code>call</code>. On entry it is 8 below a multiple of 16, because the <code>call</code> pushed the return address. In GCC's <code>make_runtime</code>, the two pushes leave it 8 off again, so the frame has to be 8 more than a multiple of 16. The function needs <code>b</code> (24 B at 0 to 24), the array (24 B at 32 to 56) and the canary (8 B at 56 to 64), which is 64 B of layout, and 64 rounds up to 72. The 8 B gap at 24 to 32 puts the array on a 16 B boundary, which <code>make_runtime</code> doesn't strictly need. Clang's frame does need it: <code>movaps</code> faults on an address that isn't 16 B aligned, so its array sits at <code>rsp + 32</code>, with <code>b</code> at 8 to 32. One push plus 64 B keeps the alignment at the call.</p>
<p>The constructor's definition reads the list with a range-based <code>for</code>, which the compiler rewrites into a pointer loop ([stmt.ranged]):</p>
<pre><code>Ladder::Ladder(std::initializer_list&lt;std::int64_t&gt; px) {
    px_.reserve(px.size());
    for (std::int64_t p : px) px_.push_back(p);
}

<span class="cm">// what the for statement means</span>
{
    auto&amp;&amp; range = px;
    auto first = range.begin();          <span class="cm">// const std::int64_t*</span>
    auto last = range.end();             <span class="cm">// begin() + size(), evaluated once</span>
    for (; first != last; ++first) {
        std::int64_t p = *first;         <span class="cm">// a copy of each element</span>
        px_.push_back(p);
    }
}

<span class="cm">/* the same loop in C, with the list as a struct */</span>
struct I64List { const int64_t* ptr; size_t len; };
for (const int64_t* it = list.ptr, *end = list.ptr + list.len; it != end; ++it) {
    int64_t p = *it;
    push_back(p);
}</code></pre>
<p>It works for any type with <code>begin()</code> and <code>end()</code>, as members or as free functions, and for built-in arrays. For an <code>initializer_list</code> or a <code>vector</code> those are plain pointers (or a class wrapping one), so the loop costs what the C loop costs. Two consequences follow from the expansion. <code>end()</code> is read once, so a body that grows the same container and makes it reallocate leaves both <code>first</code> and <code>last</code> pointing into freed memory. And the loop variable is initialized from <code>*first</code>, so <code>for (std::string s : names)</code> copies every string, where <code>const auto&amp;</code> binds to each element instead.</p>
<p>The two phases above make parentheses and braces mean different things for any container with a list constructor. With <code>std::vector&lt;int&gt;</code>:</p>
<div class="tbl"><table>
<tr><th>What you write</th><th>Constructor chosen and result</th></tr>
<tr><td><code>std::vector&lt;int&gt; v(3, 0);</code></td><td><code>vector(size_type n, const int&amp; value)</code>: 3 elements, {0, 0, 0}</td></tr>
<tr><td><code>std::vector&lt;int&gt; v{3, 0};</code></td><td><code>vector(initializer_list&lt;int&gt;)</code>: 2 elements, {3, 0}</td></tr>
<tr><td><code>std::vector&lt;int&gt; v(3);</code></td><td><code>vector(size_type n)</code>: 3 value-initialized elements, {0, 0, 0}</td></tr>
<tr><td><code>std::vector&lt;int&gt; v{3};</code></td><td><code>vector(initializer_list&lt;int&gt;)</code>: 1 element, {3}</td></tr>
<tr><td><code>std::vector&lt;int&gt; v{};</code></td><td><code>vector()</code>, because empty braces value-initialize and skip the list constructor: 0 elements</td></tr>
</table></div>
<p>Each row was printed by a program built with <code>g++ -std=c++20 -O2 -Wall -Wextra</code>. The mistake costs the most in a member initializer list, where the braces look like the modern spelling. Here is the ring buffer core from <a href="#/cpp-objects/nsdmi">Default Member Initializers</a>, rebuilt on <code>std::vector&lt;unsigned char&gt;</code>, with braces around the buffer's size:</p>
<pre><code>class RingCore {
public:
    RingCore(std::size_t elem_size, std::size_t capacity)
        : buf_{elem_size * capacity}, elem_(elem_size), cap_(capacity) {}   <span class="cm">// should be buf_(...)</span>
    bool push(const void* elem);        <span class="cm">// memcpy(buf_.data() + tail_ * elem_, elem, elem_), as before</span>
    std::size_t bytes() const { return buf_.size(); }
private:
    std::vector&lt;unsigned char&gt; buf_;
    std::size_t elem_, cap_, head_ = 0, tail_ = 0, count_ = 0;
};

int main() {
    RingCore r(8, 1024);                <span class="cm">// 1024 slots of one 8 B order id</span>
    std::printf("  buffer bytes: %zu\\n", r.bytes());
    std::uint64_t order_id = 4815162342;
    r.push(&amp;order_id);
    std::puts("  pushed");
}

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra ringcore.cpp: a warning, and it builds</span>
ringcore.cpp:11:26: warning: narrowing conversion of ‘(elem_size * capacity)’ from ‘std::size_t’ {aka ‘long unsigned int’} to ‘unsigned char’ [-Wnarrowing]
<span class="cm">// output, exit status 0</span>
  buffer bytes: 1
  pushed
<span class="cm">// the same build with -fsanitize=address</span>
ERROR: AddressSanitizer: heap-buffer-overflow on address 0x6de398fe0011 ...
WRITE of size 8 at 0x6de398fe0011 thread T0
    #0 ... in memcpy
0x6de398fe0011 is located 0 bytes after 1-byte region [0x6de398fe0010,0x6de398fe0011)

<span class="cm">// clang++-21 -std=c++20 -Wall -Wextra: an error</span>
ringcore.cpp:11:16: error: non-constant-expression cannot be narrowed from type 'std::size_t' (aka 'unsigned long') to 'value_type' (aka 'unsigned char') in initializer list [-Wc++11-narrowing]</code></pre>
<p>Phase 1 finds <code>vector(initializer_list&lt;unsigned char&gt;)</code>, and it is viable, because a <code>size_t</code> converts to <code>unsigned char</code>. Narrowing doesn't remove a candidate from overload resolution. It is checked after the choice is made, and then it makes the program ill-formed, or under GCC produces a warning. So GCC builds a list of one element: 8 × 1024 = 8192, reduced modulo 256 to <code>unsigned char</code>, which is 0. The buffer is 1 B holding 0, and the first <code>push</code> copies 8 B into it. Without a sanitizer nothing visible happens yet. glibc's smallest chunk has 24 usable bytes, so the first three pushes land in its slack, and the fourth, at offset 24, overwrites the size field of the next chunk's header, which <code>free</code> reads later. Clang refuses to compile it. With parentheses, <code>buf_(elem_size * capacity)</code> calls <code>vector(size_type n)</code>, which value-initializes, meaning it zeroes all 8192 B:</p>
<pre><code><span class="cm">// RingCore::RingCore with buf_(elem_size * capacity), g++ -std=c++20 -O2 -masm=intel -S, trimmed</span>
    imul  rsi, rdx                   <span class="cm">// n = elem_size * capacity</span>
    test  rsi, rsi
    js    .L8                        <span class="cm">// n above max_size(): throw length_error</span>
    je    .L11                       <span class="cm">// n == 0: no allocation</span>
    call  operator new(unsigned long)@PLT
    mov   QWORD PTR 0[rbp], rax      <span class="cm">// _M_start</span>
    mov   QWORD PTR 16[rbp], rcx     <span class="cm">// _M_end_of_storage = start + n</span>
    mov   BYTE PTR [rax], 0          <span class="cm">// the first byte is stored directly...</span>
    ...
    call  memset@PLT                 <span class="cm">// ...and memset(start + 1, 0, n - 1) zeroes the rest</span>
.L4:
    movups XMMWORD PTR 24[rbp], xmm0 <span class="cm">// elem_ and cap_ from the list</span>
    pxor  xmm0, xmm0
    mov   QWORD PTR 8[rbp], rdi      <span class="cm">// _M_finish</span>
    mov   QWORD PTR 56[rbp], 0       <span class="cm">// count_ = 0, from its default</span>
    movups XMMWORD PTR 40[rbp], xmm0 <span class="cm">// head_ and tail_ = 0</span>
    ret                              <span class="cm">// the body, {}, is empty</span></code></pre>
<p>All of it is step 3. The allocation and the 8 KB <code>memset</code> run while <code>buf_</code> is being initialized, before the constructor body, and the trailing <code>{}</code> in the source is that body, which is empty. If the zeroing is wasted, because every slot is written before it is read, <code>std::make_unique_for_overwrite&lt;unsigned char[]&gt;(n)</code> (C++20) default-initializes the bytes and skips it. The rule of thumb for containers follows: parentheses give a size, braces give the elements. Use braces when you are listing elements, and parentheses whenever the argument is a count.</p>

<h3 id="sec-explicit">Converting Constructors and explicit</h3>
<p>In C, passing an <code>int</code> where a <code>double</code> is expected converts silently. C++ extends implicit conversion to class types: a constructor that can be called with one argument, and isn't marked <code>explicit</code>, is a <em>converting constructor</em>, and the compiler calls it on its own whenever that makes an argument's type match. That is what lets a string literal be passed where a <code>const std::string&amp;</code> is expected. It is also a cost nobody wrote and a type check nobody gets, and both are worth seeing in the generated code.</p>
<p>The <code>=</code> form, <code>T a = 5;</code>, is <em>copy-initialization</em>, and it is where the conversion first shows. <code>Price p = 10050;</code> reads as "build a temporary <code>Price</code> from 10050, then copy it into <code>p</code>", and before C++17 that was the official meaning, with the copy allowed but not required to be elided. Since C++17 a prvalue initializes its target directly, so <code>p</code> is built in place by <code>Price(int64_t)</code>, with no temporary and no copy, at the same cost as <code>Price p(10050)</code>. A function argument is copy-initialized from the expression the caller wrote, so the same conversion happens, silently, in a call:</p>
<pre><code>class Price {
public:
    Price(std::int64_t ticks) : ticks_(ticks) { std::printf("  Price(int64_t %ld)\\n", static_cast&lt;long&gt;(ticks)); }
    Price(const Price&amp; o) : ticks_(o.ticks_) { std::puts("  Price(const Price&amp;)"); }
    ~Price() { std::puts("  ~Price()"); }
    std::int64_t ticks() const { return ticks_; }
private:
    std::int64_t ticks_;
};
void submit(Price p) { std::printf("  submit(%ld)\\n", static_cast&lt;long&gt;(p.ticks())); }

int main() {
    Price p = 10050;     <span class="cm">// copy-initialization: builds p directly</span>
    submit(10051);       <span class="cm">// the same conversion, for an argument</span>
    std::puts("  end of main");
}

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra price.cpp, output (the same with -fno-elide-constructors)</span>
  Price(int64_t 10050)
  Price(int64_t 10051)
  submit(10051)
  ~Price()             <span class="cm">// submit's parameter, destroyed by the caller after the call</span>
  end of main
  ~Price()             <span class="cm">// p</span>

<span class="cm">// g++ -std=c++14 -fno-elide-constructors price.cpp: the copies C++14 only allowed compilers to skip</span>
  Price(int64_t 10050)
  Price(const Price&amp;)
  ~Price()
  Price(int64_t 10051)
  Price(const Price&amp;)
  submit(10051)
  ...</code></pre>
<p>No copy constructor runs under C++20, even with elision turned off, because there is no longer a temporary to copy from. <code>-fno-elide-constructors</code> only shows what the C++14 rules would have permitted. <code>Price</code> declares a copy constructor and a destructor, so it isn't trivially copyable, and the Itanium ABI passes it by invisible reference (<a href="#/cpp-objects/rvo">Returning Objects</a> covers the same rule for return values). The caller builds the parameter in its own frame, passes its address, and destroys it once the call's full expression ends, which is why the first <code>~Price()</code> comes right after <code>submit</code> returns.</p>
<p>The cost first. Passing a literal to a function that takes a class by const reference makes the caller build a temporary of that class in its own frame, pass its address, and destroy it at the end of the full expression:</p>
<pre><code>struct Symbol {
    Symbol(const char* s) : name_(s) {}    <span class="cm">// converting constructor</span>
    std::string name_;
};
void route(const Symbol&amp; s);
void route_aapl() { route("AAPL"); }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, canary and directives trimmed</span>
route_aapl():
    push    r14
    push    rbx
    sub     rsp, 56
    ...
    mov     rdi, rsp                         <span class="cm">// this = the temporary, at rsp</span>
    lea     rbx, 16[rsp]                     <span class="cm">// its inline buffer</span>
    mov     DWORD PTR 16[rsp], 1280328001    <span class="cm">// 0x4C504141, "AAPL" in little-endian order</span>
    mov     QWORD PTR [rsp], rbx             <span class="cm">// pointer = inline buffer</span>
    mov     QWORD PTR 8[rsp], 4              <span class="cm">// size = 4</span>
    mov     BYTE PTR 20[rsp], 0              <span class="cm">// terminator</span>
    call    route(Symbol const&amp;)@PLT
    mov     rdi, QWORD PTR [rsp]             <span class="cm">// destroy the temporary:</span>
    cmp     rdi, rbx                         <span class="cm">// heap buffer only if the pointer moved off the inline one</span>
    je      .L1
    ...
    call    operator delete(void*, unsigned long)@PLT
.L1:
    ...                                      <span class="cm">// plus a landing pad that destroys it if route throws</span></code></pre>
<p>"AAPL" fits in the string's inline buffer, so GCC builds the temporary with four stores and no allocation. A symbol longer than 15 characters doesn't fit, and then every call allocates the temporary's buffer, copies the characters, and frees the buffer after the call returns, all for a value the callee only reads. Taking <code>std::string_view</code> (two registers, no ownership) instead of <code>const Symbol&amp;</code> removes the temporary entirely when the function only reads the name.</p>
<p>The type check is the bigger issue. Two wrapper types with converting constructors from <code>int64_t</code> look safer than raw integers, but the conversions let swapped arguments through:</p>
<pre><code>struct Px  { Px(int64_t v) : v_(v) {} int64_t v_; };
struct Qty { Qty(int64_t v) : v_(v) {} int64_t v_; };
void submit(Px px, Qty qty);
void on_signal(int64_t px, int64_t qty) { submit(qty, px); }    <span class="cm">// swapped, and it compiles</span>

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S: no diagnostic</span>
on_signal(long, long):
    mov   rax, rdi
    mov   rdi, rsi                  <span class="cm">// qty becomes the price</span>
    mov   rsi, rax                  <span class="cm">// px becomes the quantity</span>
    jmp   submit(Px, Qty)@PLT</code></pre>
<p>Each wrapper is trivially copyable and 8 B, so it travels in a register and the conversions compile to nothing. The only trace of the bug is the register swap. Marking both constructors <code>explicit</code> removes them from implicit conversion, while leaving them usable when the code names the type:</p>
<pre><code>struct Px  { explicit Px(int64_t v) : v_(v) {} int64_t v_; };
struct Qty { explicit Qty(int64_t v) : v_(v) {} int64_t v_; };
submit(Px{px}, Qty{qty});           <span class="cm">// fine: direct-initialization names the type</span>
submit(qty, px);                    <span class="cm">// error: could not convert ‘qty’ from ‘int64_t’ {aka ‘long int’} to ‘Px’</span>
Px p = px;                          <span class="cm">// error: conversion from ‘int64_t’ {aka ‘long int’} to non-scalar type ‘Px’ requested</span></code></pre>
<p>The second error shows what <code>explicit</code> keys on. <code>Px p = px;</code> is copy-initialization, the form used for function arguments and return values, and an explicit constructor isn't a candidate there. <code>Px p{px}</code> and <code>Px p(px)</code> are direct-initialization, which can call it. The same keyword works on conversion functions, where it matters most for <code>operator bool</code>. An <code>explicit operator bool() const</code> on a handle still works in <code>if (h)</code>, <code>!h</code> and <code>h &amp;&amp; ...</code>, which the language calls contextual conversions, but <code>int n = h;</code> fails with "cannot convert ‘Handle’ to ‘int’ in initialization", where a plain <code>operator bool</code> would have converted <code>h</code> to 0 or 1 and kept going. Buffer, <code>Session(int)</code> and Ring on this page mark their one-argument constructors <code>explicit</code> for this reason: a buffer size, a sequence number and a buffer are not interchangeable with what they are built from, so the conversion should be written where it happens. Leave a constructor implicit only when the two types really are the same value in different forms, as with <code>std::string</code> from a literal. clang-tidy's <code>google-explicit-constructor</code> check flags the rest.</p>
<p>The worst case is a class that owns memory. Here is a ring buffer template whose capacity constructor isn't <code>explicit</code>, and a function that was meant to take the ring by reference:</p>
<pre><code>struct Order { std::uint64_t id; std::int64_t px; std::uint32_t qty; };   <span class="cm">// 24 B</span>

template &lt;class T&gt;
class Ring {
public:
    Ring(std::size_t capacity)                  <span class="cm">// capacity must be a power of 2, not explicit</span>
        : buf_(capacity), cap_(capacity), mask_(capacity - 1) {}
    ...                                         <span class="cm">// push, size, capacity</span>
private:
    std::vector&lt;T&gt; buf_;
    std::size_t cap_, mask_, head_ = 0, tail_ = 0, count_ = 0;
};
static_assert(sizeof(Ring&lt;int&gt;) == 64);         <span class="cm">// 24 B vector + 5 × 8 B</span>

void drain(Ring&lt;Order&gt; r);                      <span class="cm">// meant: Ring&lt;Order&gt;&amp;</span>

int main() {
    Ring&lt;Order&gt; live(1024);
    live.push(Order{1, 10050, 300});
    drain(64);                                  <span class="cm">// meant: drain(live)</span>
    Ring&lt;int&gt; b = {64};
}

<span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra ring.cpp (no warnings), with a printing operator new and delete and a label printed before each step</span>
  operator new(24576)                          <span class="cm">// live: 1024 × 24 B</span>
drain(64):
  operator new(1536)                           <span class="cm">// a new Ring&lt;Order&gt;: 64 × 24 B</span>
  drain: size 0, capacity 64
  operator delete(1536)                        <span class="cm">// the parameter's destructor</span>
Ring&lt;int&gt; b = {64}:
  operator new(256)                            <span class="cm">// 64 × 4 B</span></code></pre>
<p><code>drain(64)</code> compiles because <code>Ring(std::size_t)</code> is a converting constructor and 64 converts to <code>size_t</code>. The caller builds a brand-new <code>Ring&lt;Order&gt;</code> with 64 slots as <code>drain</code>'s parameter, which means a heap allocation and a 1536 B zero-fill, then <code>drain</code> works on that empty throwaway ring, and the parameter's destructor frees it after the call. <code>live</code> is never touched. On a hot path that is a <code>malloc</code> and a <code>free</code> per call, and the logic is wrong as well as slow. <code>Ring&lt;int&gt; b = {64};</code> is copy-list-initialization, and no <code>initializer_list</code> is created, because <code>Ring</code> has no list constructor. Phase 1 of the brace rules finds nothing, phase 2 picks <code>Ring(std::size_t)</code> with 64 as its argument, and <code>b</code> itself is built by it directly. 64 is a constant that fits <code>size_t</code>, so it isn't narrowing.</p>
<p>Marked <code>explicit</code>, the constructor is usable only where the code names the type, which is the direct forms:</p>
<pre><code>Ring&lt;int&gt; a(64);      <span class="cm">// 1: direct-initialization, fine</span>
Ring&lt;int&gt; b{64};      <span class="cm">// 2: direct-list-initialization, fine</span>
Ring&lt;int&gt; c = 64;     <span class="cm">// 3: error: conversion from ‘int’ to non-scalar type ‘Ring&lt;int&gt;’ requested</span>
Ring&lt;int&gt; d = {64};   <span class="cm">// 4: error: converting to ‘Ring&lt;int&gt;’ from initializer list would use explicit constructor</span>
                      <span class="cm">//    ‘Ring&lt;T&gt;::Ring(std::size_t) [with T = int; std::size_t = long unsigned int]’</span>
drain(64);            <span class="cm">// 5: error: could not convert ‘64’ from ‘int’ to ‘Ring&lt;Order&gt;’</span></code></pre>
<p>The wording of error 4 reflects a real difference in the rules. In <code>= 64</code> and in an argument, an explicit constructor isn't a candidate at all, so the compiler reports that no conversion exists. In <code>= {64}</code> it is a candidate ([over.match.list]), and the program is ill-formed only if overload resolution picks it, which is what GCC says it "would use". Clang 21 phrases the same case as "chosen constructor is explicit in copy-initialization". The rule from above applies: mark a constructor that takes one argument <code>explicit</code> unless the conversion is genuinely natural, and a capacity isn't a ring.</p>
<p><code>Ring</code> is a class template, so <code>Ring&lt;int&gt;</code> asks the compiler to stamp out a class with <code>T</code> replaced by <code>int</code>, with its own layout, its own <code>sizeof</code> and its own mangled symbols (<a href="#/cpp-dispatch/templates">Templates: One Copy per Type</a>). Since C++17 the compiler can deduce <code>T</code> from constructor arguments (class template argument deduction, as in <code>std::vector v{1, 2}</code>), but only when <code>T</code> appears in a constructor parameter. <code>Ring(std::size_t)</code> never mentions <code>T</code>, so <code>Ring e(64);</code> fails, with GCC printing "class template argument deduction failed" and "couldn’t deduce template parameter ‘T’", and Clang printing "no viable constructor or deduction guide for deduction of template arguments of 'Ring'". The element type has to be written out.</p>

<h3 id="sec-delegate">Delegating Constructors</h3>
<p>Classes with several constructors share setup code. Before C++11 the usual answer was a private <code>init()</code> member function called from every constructor body, and the earlier sections show what that costs: by the time a body runs, step 3 has already default-constructed every member, so <code>init()</code> assigns over them (the double construction from <a href="#/cpp-objects/init">Initializer Lists Versus Assignment in the Body</a>), and const and reference members can't be set from it at all. A delegating constructor names another constructor of the same class as its whole initializer list, so the shared code runs as a real constructor, in place of steps 2 and 3:</p>
<pre><code>struct Conn {
    Conn(const char* host, int port) : tag_(host), port_(port) {}   <span class="cm">// the target</span>
    Conn(const char* host) : Conn(host, 443) { handshake(port_); }   <span class="cm">// delegates, then runs its own body</span>
    ~Conn();
    Tag tag_;
    int port_;
};</code></pre>
<p>The target constructor runs completely, steps 2 to 4 on the storage the caller already reserved, building every base and member in declaration order and running its own body. Only then does the delegating constructor's body run. Since every member is already constructed when the target returns, there is nothing left for the delegating constructor's list to do, and the language forbids it to add anything. GCC rejects <code>Conn(const char* host) : Conn(host, 443), retries_(3) {}</code> with "mem-initializer for ‘Conn::retries_’ follows constructor delegation", and Clang 21 says "an initializer for a delegating constructor must appear alone". In the assembly the delegation is an ordinary call with the same <code>this</code>:</p>
<pre><code><span class="cm">// g++ -std=c++20 -O2 -fno-inline -S, raw symbols, directives trimmed (-masm=intel for the instructions)</span>
_ZN4ConnC2EPKc:                        <span class="cm">// Conn::Conn(const char*)</span>
    push  r14
    mov   edx, 443                       <span class="cm">// the delegated argument; rdi (this) and rsi (host) pass through</span>
    push  rbx
    mov   rbx, rdi
    sub   rsp, 8
    call  _ZN4ConnC1EPKci                <span class="cm">// Conn::Conn(const char*, int), the whole target</span>
    mov   edi, DWORD PTR 8[rbx]          <span class="cm">// the body: handshake(port_)</span>
    call  _Z9handshakei@PLT
    add   rsp, 8
    pop   rbx
    pop   r14
    ret
.L7:                                   <span class="cm">// landing pad, reached if handshake throws</span>
    mov   r14, rax                       <span class="cm">// save the exception object pointer</span>
    mov   rdi, rbx
    call  _ZN4ConnD1Ev@PLT               <span class="cm">// Conn::~Conn(), the whole destructor</span>
    mov   rdi, r14
    call  _Unwind_Resume@PLT</code></pre>
<p>The call goes to the target's C1 symbol, which GCC defines as an alias of C2 since <code>Conn</code> has no virtual bases (<a href="#/cpp-objects/ctor">A Constructor Fills In Reserved Storage</a>). Without <code>-fno-inline</code>, GCC inlines the target and the call disappears. The landing pad is the interesting part. A non-delegating constructor's pad destroys only the members built so far, as in the <code>Engine</code> practice problem at the end of this page. This one calls the complete destructor, <code>~Conn()</code>, because the standard says an object counts as constructed once any constructor of it, here the target, has completed. If the delegating body then throws, the object's destructor runs. A trace with <code>Tag</code> members that print shows the difference:</p>
<pre><code><span class="cm">// Conn's delegating body throws, Plain's ordinary body throws. g++ -std=c++20 -O2 -Wall -Wextra</span>
<span class="cm">// -fsanitize=address,undefined delegate.cpp, output</span>
Conn c("feed-a");
  build feed-a
  target body: port 443
  delegating body: handshake fails, throw
  ~Conn body, port 443          <span class="cm">// the destructor body runs</span>
  destroy feed-a
  caught handshake
Plain p("feed-b");
  build feed-b
  body: handshake fails, throw
  destroy feed-b                <span class="cm">// members only, ~Plain's body never runs</span>
  caught handshake</code></pre>
<p>The consequence is a technique. Write a private target constructor that only acquires the resource and records it in members, and have the public constructors delegate to it and then do the steps that can fail. If one of those steps throws, the destructor releases the resource, which an ordinary constructor can't rely on. The trap is a cycle. Two constructors that delegate to each other, <code>Loop() : Loop(0) {}</code> and <code>Loop(int) : Loop() {}</code>, are ill-formed with no diagnostic required, and GCC 15 compiles them without a word, even with <code>-Wall -Wextra</code>. The program segfaults from stack overflow at <code>-O0</code> and spins forever at <code>-O2</code>, where GCC turns the mutual calls into a loop. Clang 21 rejects the cycle with "constructor for 'Loop' creates a delegation cycle", a good reason to build with both compilers.</p>

<h3 id="sec-funcnot">Functional Notation: Temporaries and Guaranteed Copy Elision</h3>
<p><code>T a = T(5);</code> reads as two objects: an unnamed <code>T</code> built from 5, and then <code>a</code> copied from it. Until C++14 that was the official meaning, and only the compiler's freedom to skip the copy kept it cheap. The difference matters in two ways. For a type that owns a heap buffer, the copy is an allocation, a <code>memcpy</code> and a free. For a type that can't be copied at all, such as <code>std::mutex</code>, the line wouldn't compile. C++17 fixed both by changing what the expression means, so the second object never exists, rather than by promising a better optimizer.</p>
<p><code>T(5)</code> is <em>functional notation</em>: a type name followed by arguments in parentheses. It calls the same constructor as <code>T t(5)</code>, but the object it makes has no name. Written as a statement on its own, it creates a <em>temporary</em>, and a temporary is destroyed at the end of the full-expression that created it, which is the semicolon (<a href="#/cpp-objects/life">Where Constructors and Destructors Run</a>). So <code>Tracer(1);</code> prints the constructor and then the destructor before the next statement runs. That is the bug in a scope guard written as a temporary: <code>std::lock_guard&lt;std::mutex&gt;{m}; ++counter;</code> compiles at <code>-O2</code> to <code>pthread_mutex_lock</code>, <code>pthread_mutex_unlock</code>, and only then the increment, outside the lock. GCC 15 warns about it, because libstdc++ marks that constructor <code>[[nodiscard]]</code> (<code>-Wunused-result</code>, on by default).</p>
<p>The C++17 change is in the value category. <code>T(5)</code> is a prvalue (<a href="#/cpp-objects/moves">Value Categories</a>), and since C++17 a prvalue is not an object. It is a recipe for initializing one, and it becomes a real object, a step the standard calls <em>temporary materialization</em>, only when the program needs something with an address: when it is bound to a reference, when one of its members is accessed, or when it is discarded, as in <code>Tracer(1);</code>. When the recipe initializes an object of the same type, it runs directly in that object's storage. <code>Tracer a = Tracer(5);</code> calls <code>Tracer(int)</code> once, with <code>this = &amp;a</code>. No temporary exists and no copy constructor is called. Nesting changes nothing: <code>Tracer(Tracer(3))</code> is a prvalue of type <code>Tracer</code> initialized from another prvalue of the same type, so the rule applies again at each layer, and <code>Tracer a = Tracer(Tracer(Tracer(3)));</code> still compiles to one constructor call on <code>a</code>.</p>
<p>This is a language rule, not an optimization. It holds at <code>-O0</code>, and <code>-fno-elide-constructors</code> can't turn it off, because there is no copy left to elide. The flag still matters for the cases that remain optional, such as NRVO (<a href="#/cpp-objects/rvo">Returning Objects</a>), and under C++14, where it shows what the language meant before the change. Without the flag, GCC skips the copies under C++14 too, even at <code>-O0</code>, so the plain C++14 build prints the same lines as C++17. The same program under both rules:</p>
<pre><code>struct Tracer {
    int id;
    Tracer(int i) : id(i) { std::printf("  Tracer(int) id=%d\\n", id); }
    Tracer(const Tracer&amp; o) : id(o.id) { std::printf("  Tracer(const Tracer&amp;) id=%d\\n", id); }
    ~Tracer() { std::printf("  ~Tracer() id=%d\\n", id); }
};
int main() {
    std::puts("Tracer(1);");
    Tracer(1);
    std::puts("Tracer a = Tracer(5);");
    Tracer a = Tracer(5);
    std::puts("Tracer b = Tracer(Tracer(Tracer(3)));");
    Tracer b = Tracer(Tracer(Tracer(3)));
    std::puts("end of main");
}</code></pre>
<div class="tbl"><table>
<thead><tr><th>Output, <code>g++ -std=c++17 -O0</code> (identical with <code>-fno-elide-constructors</code>, under <code>-std=c++20 -O2</code>, and under <code>-std=c++14</code> without the flag)</th><th>Output, <code>g++ -std=c++14 -O0 -fno-elide-constructors</code></th></tr></thead>
<tbody><tr><td><pre><code>Tracer(1);
  Tracer(int) id=1
  ~Tracer() id=1
Tracer a = Tracer(5);
  Tracer(int) id=5
Tracer b = Tracer(Tracer(Tracer(3)));
  Tracer(int) id=3
end of main
  ~Tracer() id=3
  ~Tracer() id=5</code></pre></td><td><pre><code>Tracer(1);
  Tracer(int) id=1
  ~Tracer() id=1
Tracer a = Tracer(5);
  Tracer(int) id=5
  Tracer(const Tracer&amp;) id=5
  ~Tracer() id=5
Tracer b = Tracer(Tracer(Tracer(3)));
  Tracer(int) id=3
  Tracer(const Tracer&amp;) id=3
  Tracer(const Tracer&amp;) id=3
  Tracer(const Tracer&amp;) id=3
  ~Tracer() id=3
  ~Tracer() id=3
  ~Tracer() id=3
end of main
  ~Tracer() id=3
  ~Tracer() id=5</code></pre></td></tr></tbody>
</table></div>
<p>The right column is the C++14 meaning, written out. <code>Tracer(int)</code> builds the innermost temporary, and each of the three layers of functional notation is a copy into a new object: two more temporaries, and finally <code>b</code>. A version of the program that also prints <code>this</code> and the source address shows each copy reading the object the previous line built. All three temporaries belong to the same full-expression, so they are destroyed together at the semicolon, in reverse order of construction, before <code>end of main</code>. In the left column, the <code>this</code> printed by <code>Tracer(int)</code> is <code>&amp;b</code> itself.</p>
<p>The assembly shows where the difference lives. Here <code>Tracer</code>'s members are only declared, so the calls stay visible, and <code>main</code> is <code>Tracer a = Tracer(5); use(a);</code>:</p>
<div class="tbl"><table>
<thead><tr><th>C++17, <code>-O0</code>: one constructor, on <code>a</code></th><th>C++14 with <code>-fno-elide-constructors</code>, <code>-O0</code>: temporary, copy, destroy</th></tr></thead>
<tbody><tr><td><pre><code>lea  rax, -28[rbp]     <span class="cm">// &amp;a</span>
mov  esi, 5
mov  rdi, rax          <span class="cm">// this = &amp;a</span>
call Tracer::Tracer(int)
lea  rax, -28[rbp]
mov  rdi, rax
call use(Tracer&amp;)
lea  rax, -28[rbp]
mov  rdi, rax
call Tracer::~Tracer()  <span class="cm">// a</span></code></pre></td><td><pre><code>lea  rax, -28[rbp]     <span class="cm">// &amp;temp</span>
mov  esi, 5
mov  rdi, rax          <span class="cm">// this = &amp;temp</span>
call Tracer::Tracer(int)
lea  rdx, -28[rbp]
lea  rax, -32[rbp]     <span class="cm">// &amp;a</span>
mov  rsi, rdx          <span class="cm">// other = &amp;temp</span>
mov  rdi, rax          <span class="cm">// this = &amp;a</span>
call Tracer::Tracer(Tracer const&amp;)
lea  rax, -28[rbp]
mov  rdi, rax
call Tracer::~Tracer()  <span class="cm">// temp, at the ;</span>
lea  rax, -32[rbp]
mov  rdi, rax
call use(Tracer&amp;)
lea  rax, -32[rbp]
mov  rdi, rax
call Tracer::~Tracer()  <span class="cm">// a</span></code></pre></td></tr></tbody>
</table></div>
<p>In the C++17 column <code>&amp;a</code> goes straight to <code>Tracer(int)</code> as <code>this</code>. In the C++14 column the temporary gets its own 4 B slot at <code>-28[rbp]</code> and <code>a</code> moves to <code>-32[rbp]</code>. The copy constructor is called with <code>rdi = &amp;a</code>, the object being built, and <code>rsi = &amp;temp</code>, its <code>const Tracer&amp;</code> parameter, which is passed as a pointer like every reference (<a href="#/cpp-objects/refs">References Are Pointers</a>). The C++14 build also gets a second landing pad, since the temporary and <code>a</code> each need their own cleanup if a later call throws. Both listings are GCC 15.2 with <code>-masm=intel -S</code>, prologue and landing pads trimmed. Dropping the flag from the C++14 build gives the left column back.</p>
<p>For <code>Tracer</code> the saved copy is a 4 B load and store. For a type that owns a heap buffer, each copy that no longer happens is a whole <code>operator new[]</code>, a <code>memcpy</code> of the contents, and the temporary's <code>delete[]</code>. The allocation and free alone cost 9 ns to 31 ns per pair on the machine measured in <a href="#/cpp-heap/new">From new to malloc and Back</a>. The function that would have run is the copy constructor, <code>T(const T&amp; other)</code>. Its parameter is a reference because taking the source by value would need a copy to create the parameter, which would call the copy constructor again, forever. It is <code>const</code> because copying must not change the source, and because only a <code>const T&amp;</code> can bind to a temporary. What the compiler writes when the class doesn't declare one is the next section.</p>

<h3 id="sec-member">A Member Built by Its Owner's Initializer List</h3>
<p>A typed ring buffer is usually split in two. A non-template core holds the bytes and the indices, and works in units of <code>elem_size</code>, so its code is compiled once. A thin class template on top supplies the type, so each <code>Ring&lt;T&gt;</code> adds almost no code of its own. The template has to build its core from a value only it knows, <code>sizeof(T)</code>. By the time a constructor body runs, every member is already constructed (step 3 in <a href="#/cpp-objects/init">Initializer Lists Versus Assignment in the Body</a>), and <code>RingCore</code> has no default constructor to run there anyway. So the initializer list is the only place to pass the arguments. This is the core from <a href="#/cpp-objects/listorder">Declaration Order Decides When</a>, with <code>buf_</code> declared after <code>elem_</code> and <code>cap_</code>, the fix that section recommends:</p>
<pre><code>class RingCore {
public:
    RingCore(std::size_t elem_size, std::size_t capacity)
        : elem_(elem_size), cap_(capacity), buf_(elem_size * capacity) {}
    bool push(const void* e);            <span class="cm">// memcpy(buf_.data() + tail_ * elem_, e, elem_), as before</span>
private:
    std::size_t elem_, cap_;             <span class="cm">// offsets 0 and 8</span>
    std::size_t head_ = 0, tail_ = 0, count_ = 0;   <span class="cm">// offsets 16, 24, 32</span>
    std::vector&lt;unsigned char&gt; buf_;     <span class="cm">// offset 40, three 8 B pointers</span>
};

template &lt;class T&gt;
class Ring {
public:
    explicit Ring(std::size_t capacity) : core_(sizeof(T), capacity) {}
    bool push(const T&amp; v) { return core_.push(&amp;v); }
private:
    RingCore core_;
};

struct Quote { std::int64_t px; std::uint32_t qty; std::uint32_t venue; };   <span class="cm">// 16 B</span>
Ring&lt;Quote&gt; r(1024);</code></pre>
<p><code>core_(sizeof(T), capacity)</code> direct-initializes the member in place: <code>RingCore</code>'s constructor is called with <code>this</code> pointing inside the storage of the <code>Ring</code> being built. It is construction nested inside construction, and the order follows from the rules on this page:</p>
<ol>
<li>The storage for <code>r</code>, 64 B, already exists, reserved by <code>main</code>'s prologue, before any constructor runs.</li>
<li><code>Ring&lt;Quote&gt;::Ring(1024)</code> is called with <code>this = &amp;r</code>. Before its body, it builds its members. The only one is <code>core_</code>, at offset 0, so <code>RingCore(16, 1024)</code> is called with <code>this = &amp;r + 0</code>.</li>
<li>Inside <code>RingCore</code>, the members are built in declaration order. <code>elem_</code> and <code>cap_</code> come from the list. <code>head_</code>, <code>tail_</code> and <code>count_</code> aren't in the list, so they get their <code>= 0</code> default member initializers. <code>buf_</code> is built by the vector count constructor, <code>vector(size_type n)</code>, which makes one heap allocation of 16 B × 1024 slots = 16384 B and value-initializes every byte to zero.</li>
<li><code>RingCore</code>'s body runs, then <code>Ring</code>'s body.</li>
</ol>
<p>Destruction runs the same nesting inside out (<a href="#/cpp-objects/order">The Order of Bases and Members</a>): <code>~Ring</code>'s body, then <code>core_</code> is destroyed, which means <code>~RingCore</code>'s body and then <code>buf_</code>'s destructor, which frees the 16384 B. A traced build (<code>g++ -std=c++20 -O0</code>, prints added to each body) shows that every <code>this</code> is the same address:</p>
<pre><code>  RingCore body: this=0x7ffc77f4bdc0 elem_=16 cap_=1024 buf_.size()=16384
  Ring body: this=0x7ffc77f4bdc0 &amp;core_=0x7ffc77f4bdc0
  &amp;r=0x7ffc77f4bdc0 sizeof(r)=64
  ~Ring body
  ~RingCore body</code></pre>
<p>The layout explains the shared address. <code>sizeof(RingCore)</code> is 5 × 8 B of <code>size_t</code> plus 24 B of vector = 64 B, and <code>sizeof(Ring&lt;Quote&gt;)</code> is also 64 B, checked with <code>static_assert</code>. A class whose only member is <code>core_</code> has exactly the core's layout, so wrapping costs no bytes. At <code>-O2</code> it costs no calls either: <code>Ring</code>'s, <code>RingCore</code>'s and the vector's constructors all inline into <code>main</code>, which is left with <code>operator new</code>, a <code>memset</code> that zeroes the buffer, the call to <code>consume</code>, and the sized <code>operator delete</code>. <code>sizeof(T)</code> is a compile-time constant: <code>Quote</code> is 8 B + 4 B + 4 B = 16 B with no padding, and it reaches the core as the immediate in <code>mov esi, 16</code>.</p>
<pre><code><span class="cm">// g++ -std=c++17 -O0 -masm=intel -S, endbr64, directives and the canary check trimmed</span>
Ring&lt;Quote&gt;::Ring(unsigned long):
    push  rbp
    mov   rbp, rsp
    sub   rsp, 16
    mov   QWORD PTR -8[rbp], rdi      <span class="cm">// spill this</span>
    mov   QWORD PTR -16[rbp], rsi     <span class="cm">// spill capacity</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -16[rbp]     <span class="cm">// 3rd argument: capacity</span>
    mov   esi, 16                     <span class="cm">// 2nd argument: sizeof(Quote), an immediate</span>
    mov   rdi, rax                    <span class="cm">// 1st argument: this of core_ = this + 0</span>
    call  RingCore::RingCore(unsigned long, unsigned long)
    leave
    ret

RingCore::RingCore(unsigned long, unsigned long):
    push  rbp
    mov   rbp, rsp
    push  rbx
    sub   rsp, 72
    mov   QWORD PTR -56[rbp], rdi     <span class="cm">// spill this</span>
    mov   QWORD PTR -64[rbp], rsi     <span class="cm">// spill elem_size</span>
    mov   QWORD PTR -72[rbp], rdx     <span class="cm">// spill capacity, rdx is free from here on</span>
    ...                               <span class="cm">// canary to -24[rbp]</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   rdx, QWORD PTR -64[rbp]     <span class="cm">// rdx = elem_size, used as scratch</span>
    mov   QWORD PTR [rax], rdx        <span class="cm">// elem_ = elem_size</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   rdx, QWORD PTR -72[rbp]
    mov   QWORD PTR 8[rax], rdx       <span class="cm">// cap_ = capacity</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   QWORD PTR 16[rax], 0        <span class="cm">// head_ = 0, the default member initializer</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   QWORD PTR 24[rax], 0        <span class="cm">// tail_ = 0</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   QWORD PTR 32[rax], 0        <span class="cm">// count_ = 0</span>
    mov   rax, QWORD PTR -56[rbp]
    lea   rcx, 40[rax]                <span class="cm">// &amp;buf_ = this + 40, no memory access</span>
    lea   rax, -33[rbp]               <span class="cm">// the default allocator argument, a 1 B temporary</span>
    mov   QWORD PTR -32[rbp], rax
    mov   rax, QWORD PTR -64[rbp]
    imul  rax, QWORD PTR -72[rbp]     <span class="cm">// elem_size * capacity</span>
    lea   rdx, -33[rbp]               <span class="cm">// 3rd argument: const allocator&amp;</span>
    mov   rsi, rax                    <span class="cm">// 2nd argument: n</span>
    mov   rdi, rcx                    <span class="cm">// 1st argument: this of buf_</span>
    call  std::vector&lt;unsigned char&gt;::vector(unsigned long, std::allocator&lt;unsigned char&gt; const&amp;)
    lea   rax, -33[rbp]
    mov   rdi, rax
    call  std::__new_allocator&lt;unsigned char&gt;::~__new_allocator()   <span class="cm">// the allocator temporary dies</span>
    ...</code></pre>
<p>Five habits make this readable:</p>
<ul>
<li>At <code>-O0</code> GCC spills every incoming argument register to a stack slot and reloads it on each use (<a href="#/cpp-objects/ctor">A Constructor Fills In Reserved Storage</a>), using <code>rax</code> and <code>rdx</code> as scratch. That is why <code>rdx</code> holds <code>elem_size</code> a few lines after it arrived holding <code>capacity</code>: the capacity is safe in <code>-72[rbp]</code>, so the register is free.</li>
<li>System V passes integer and pointer arguments in <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, <code>r9</code>, and <code>this</code> is always the first, because a member function is compiled as a free function with <code>this</code> as an extra first parameter. <code>RingCore(this, elem_size, capacity)</code> arrives in <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, and the vector constructor gets <code>&amp;buf_</code>, <code>n</code> and the allocator's address in the same three.</li>
<li>A member's <code>this</code> is its owner's <code>this</code> plus the member's offset. For <code>core_</code> the offset is 0, so <code>Ring</code> passes its own <code>this</code> through. For <code>buf_</code> it is 40, hence <code>lea rcx, 40[rax]</code>. <code>lea</code> (load effective address) computes an address with the addressing hardware and stores it in a register without touching memory, so it is plain pointer arithmetic.</li>
<li><code>imul rax, QWORD PTR -72[rbp]</code> multiplies <code>rax</code> by an operand loaded from memory, here <code>elem_size * capacity</code> with the capacity read from its spill slot.</li>
<li>The vector constructor is declared <code>vector(size_type n, const allocator_type&amp; a = allocator_type())</code>. A default argument is filled in by the caller, so <code>RingCore</code>'s constructor builds an empty <code>std::allocator&lt;unsigned char&gt;</code> temporary in a 1 B slot at <code>-33[rbp]</code>, passes its address, and destroys it once the member's initialization is done. <code>std::allocator</code> is empty, so this is free at <code>-O2</code>.</li>
</ul>
<p>The frames themselves are worth one look. <code>main</code> is <code>Ring&lt;Quote&gt; r(1024); consume(r);</code>, with <code>consume</code> defined in another file. Its prologue is <code>push rbp</code>, <code>push rbx</code>, <code>sub rsp, 88</code>, which puts <code>rsp</code> 8 B + 88 B = 96 B below <code>rbp</code>, a multiple of 16 B, so the stack stays 16 B aligned at each call:</p>
<div class="tbl"><table>
<thead><tr><th>Bytes below <code>rbp</code></th><th>Size (B)</th><th>Contents</th><th>Why it is there</th></tr></thead>
<tbody>
<tr><td>1 to 8 (<code>-8[rbp]</code>)</td><td>8</td><td>Saved <code>rbx</code></td><td><code>rbx</code> is callee-saved, and <code>main</code> uses it on the cleanup path: if <code>consume</code> throws, the landing pad keeps the in-flight exception pointer in <code>rbx</code> while it calls <code>~Ring()</code>, then passes it to <code>_Unwind_Resume</code>.</td></tr>
<tr><td>9 to 16</td><td>8</td><td>Unused</td><td>Left empty by GCC's frame layout.</td></tr>
<tr><td>17 to 24 (<code>-24[rbp]</code>)</td><td>8</td><td>Stack canary, copied from <code>fs:40</code></td><td>Ubuntu's GCC enables <code>-fstack-protector-strong</code> by default, and it guards any function that takes a local's address, as <code>main</code> does with <code>&amp;r</code>. It isn't in the code.</td></tr>
<tr><td>25 to 32</td><td>8</td><td>Unused</td><td>Left empty by GCC's frame layout.</td></tr>
<tr><td>33 to 96 (<code>-96[rbp]</code>)</td><td>64</td><td><code>r</code>, with <code>core_</code> at offset 0 and <code>buf_</code>'s three pointers at offsets 40 to 63</td><td><code>lea rax, -96[rbp]</code> passes it as <code>this</code> to <code>Ring(1024)</code>, <code>consume</code> and <code>~Ring()</code>.</td></tr>
</tbody>
</table></div>
<p><code>RingCore</code>'s constructor has a frame of its own, 80 B below its <code>rbp</code>: saved <code>rbx</code> at <code>-8[rbp]</code>, its canary at <code>-24[rbp]</code> (it takes the allocator temporary's address), a copy of that temporary's address at <code>-32[rbp]</code> that nothing reads, the 1 B allocator at <code>-33[rbp]</code>, and the three spilled arguments at <code>-56[rbp]</code>, <code>-64[rbp]</code> and <code>-72[rbp]</code>. Its <code>rbx</code> plays the same part: if the vector's allocation throws, the landing pad holds the exception in <code>rbx</code> while it destroys the allocator temporary. To check all of this yourself, compile the snippet with <code>g++ -std=c++17 -O0 -masm=intel -S</code> and pipe it through <code>c++filt</code>.</p>

<h3 id="sec-implgen">What the Implicit Copy and Move Constructors Compile To</h3>
<p>A struct with no special members can still be copied and moved, and in C++ every copy and every move is a constructor call. When the class doesn't declare them, the compiler writes them. Their behavior is fixed by the standard: a member-wise copy or move, the bases first and then the members in declaration order, each subobject copied or moved by its own constructor. That is the same order steps 2 and 3 use, for the same reason (<a href="#/cpp-objects/order">The Order of Bases and Members</a>). The rules for when the compiler writes them, and when it stops, are in the table on <a href="#/cpp-lifetime/implicit">What the Compiler Generates</a>. This section is about the code they turn into, because that code decides what a copy costs, whether a move is really a move, and even how an object is passed to a function.</p>
<p>For a struct of scalars, member-wise copying of each <code>int64_t</code> and <code>char</code> is the same as copying the bytes. The standard calls such a type <em>trivially copyable</em> and lets the compiler copy it as one block, padding included, ignoring the field boundaries:</p>
<pre><code>struct Fill { int64_t px; int32_t qty; uint16_t venue; char side; };   <span class="cm">// 15 B of fields, 16 B with padding</span>
struct Snap { int64_t bid[4]; int64_t ask[4]; };                       <span class="cm">// 64 B</span>
void copy_fill(Fill* d, const Fill&amp; s) { new (d) Fill(s); }
void copy_snap(Snap* d, const Snap&amp; s) { new (d) Snap(s); }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, endbr64 and directives trimmed</span>
copy_fill(Fill*, Fill const&amp;):
    movdqu  xmm0, XMMWORD PTR [rsi]     <span class="cm">// all four fields and the padding byte in one 16 B load</span>
    movups  XMMWORD PTR [rdi], xmm0
    ret
copy_snap(Snap*, Snap const&amp;):
    movdqu  xmm0, XMMWORD PTR [rsi]     <span class="cm">// four 16 B load and store pairs, like an inlined memcpy</span>
    movups  XMMWORD PTR [rdi], xmm0
    movdqu  xmm0, XMMWORD PTR 16[rsi]
    movups  XMMWORD PTR 16[rdi], xmm0
    movdqu  xmm0, XMMWORD PTR 32[rsi]
    movups  XMMWORD PTR 32[rdi], xmm0
    movdqu  xmm0, XMMWORD PTR 48[rsi]
    movups  XMMWORD PTR 48[rdi], xmm0
    ret</code></pre>
<p>The implicit move constructor of these types compiles to the same instructions, since moving an <code>int64_t</code> copies it. Give the struct members that own memory and the generated code changes completely. Here is an order with a base class and two strings:</p>
<pre><code>struct Base { int64_t id; };
struct Order : Base {
    std::string sym;     <span class="cm">// offset 8: pointer at 8, length at 16, inline buffer at 24..39</span>
    int64_t px;          <span class="cm">// offset 40</span>
    std::string acct;    <span class="cm">// offset 48: pointer at 48, length at 56, inline buffer at 64..79</span>
};                       <span class="cm">// sizeof(Order) == 80</span>
void copy_order(Order* d, const Order&amp; s) { new (d) Order(s); }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, trimmed to the main path</span>
copy_order(Order*, Order const&amp;):
    ...
    add     rdi, 24                     <span class="cm">// rdi = &amp;d-&gt;sym's inline buffer</span>
    mov     rax, QWORD PTR [rsi]
    mov     QWORD PTR -24[rdi], rax     <span class="cm">// 1. the base: d-&gt;id = s.id</span>
    mov     r12, QWORD PTR 16[rsi]      <span class="cm">// 2. sym: its length</span>
    mov     QWORD PTR 8[rbx], rdi       <span class="cm">//    point d-&gt;sym at its own inline buffer</span>
    mov     rsi, QWORD PTR 8[rsi]
    lea     rdx, 1[r12]                 <span class="cm">//    length + 1 for the terminator</span>
    cmp     r12, 15
    ja      .L58                        <span class="cm">//    longer than 15: operator new, then the copy</span>
    ...
    call    memcpy@PLT                  <span class="cm">//    copy the characters</span>
    mov     QWORD PTR 16[rbx], r12
    mov     rax, QWORD PTR 40[rbp]
    lea     rdi, 64[rbx]
    mov     QWORD PTR 48[rbx], rdi      <span class="cm">// 4. acct: point at its own inline buffer...</span>
    mov     rsi, QWORD PTR 48[rbp]
    mov     QWORD PTR 40[rbx], rax      <span class="cm">// 3. px</span>
    ...                                 <span class="cm">//    ...and the same length test, operator new, memcpy</span>
.L58:
    ...
    call    operator new(unsigned long)@PLT
    ...                                 <span class="cm">// a landing pad frees sym's buffer if acct's allocation throws</span></code></pre>
<p>The generated copy is the code you would write by hand: the base, then each member at its offset, in declaration order (GCC interleaves the <code>px</code> store with the start of <code>acct</code>, which changes nothing observable). Each string's copy is its own copy constructor inlined: point the new string at its own inline buffer, test the length against 15, call <code>operator new</code> for a longer string, and copy the characters. So copying an <code>Order</code> costs up to two allocations, one per string longer than 15 characters, and the compiler adds a landing pad so that if the second allocation throws, the first string is destroyed and nothing leaks. The implicit move constructor of the same class has no calls at all:</p>
<pre><code>void move_order(Order* d, Order&amp; s) { new (d) Order(std::move(s)); }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, main path for sym, acct is the same at +40</span>
move_order(Order*, Order&amp;):
    mov     rax, QWORD PTR [rsi]
    lea     rcx, 24[rdi]
    mov     QWORD PTR 8[rdi], rcx       <span class="cm">// d-&gt;sym points at its inline buffer, for now</span>
    mov     rdx, QWORD PTR 8[rsi]       <span class="cm">// s.sym's pointer</span>
    mov     QWORD PTR [rdi], rax        <span class="cm">// the base: d-&gt;id = s.id</span>
    lea     rax, 24[rsi]
    cmp     rdx, rax                    <span class="cm">// is s.sym using its inline buffer?</span>
    je      .L35                        <span class="cm">//   yes: copy the bytes (a short string can't be stolen)</span>
    mov     QWORD PTR 8[rdi], rdx       <span class="cm">//   no: steal the heap pointer</span>
    mov     rdx, QWORD PTR 24[rsi]
    mov     QWORD PTR 24[rdi], rdx      <span class="cm">//   and the capacity</span>
    ...
    mov     QWORD PTR 8[rsi], rax       <span class="cm">// leave s.sym empty: pointer back to its inline buffer,</span>
    mov     QWORD PTR 16[rsi], 0        <span class="cm">// length 0,</span>
    mov     BYTE PTR 24[rsi], 0         <span class="cm">// terminator</span>
    ...
    ret</code></pre>
<p>That is a move: the base and <code>px</code> are copied, each long string's buffer changes owner, and the source is left as a valid empty string, which its destructor will still run on (<a href="#/cpp-objects/moves">Value Categories and What a Move Copies</a>). Now add one line, an empty destructor "for logging", <code>~LoggedOrder() {}</code>, to an otherwise identical class. A user-declared destructor means the compiler doesn't declare a move constructor at all, so <code>std::move(s)</code>, an rvalue of type <code>LoggedOrder</code>, finds only the copy constructor and binds to its <code>const LoggedOrder&amp;</code>. <code>new (d) LoggedOrder(std::move(s))</code> compiles to the same <code>cmp r12, 15</code>, <code>operator new</code> and <code>memcpy</code> sequence as <code>copy_order</code>, with no warning. Members that print their copy and move constructors make the difference visible:</p>
<pre><code><span class="cm">// Base holds a Trace, sym and acct are Traces, and Trace prints its copies and moves. g++ -std=c++20 -O2 -Wall -Wextra, output</span>
Order a = o;
  copy Base
  copy sym
  copy acct
Order b = std::move(o);
  move Base
  move sym
  move acct
LoggedOrder c = std::move(l);   <span class="cm">// asked for a move, every member copied</span>
  copy Base
  copy sym
  copy acct</code></pre>
<p>The trace also shows the order (base, then <code>sym</code>, then <code>acct</code>), and that the generated move calls each member's move constructor, so a member with no move of its own falls back to its copy without affecting the others. The same mechanism decides what <code>vector</code> does when it reallocates: it moves elements only if the move constructor is <code>noexcept</code>, and a class with no move constructor gets copied. The fix is to delete the empty destructor, or if the destructor has real work, to declare the moves back as <code>= default</code>, and the copies too if the class should stay copyable, since a declared move constructor deletes the implicit copy constructor, which <a href="#/cpp-lifetime/implicit">What the Compiler Generates</a> covers with a measured example.</p>
<p>Whether the copy constructor is the compiler's or yours also changes how the object is passed. The Itanium ABI passes a class in registers only if its copy constructor, move constructor and destructor are all trivial. Otherwise it is "non-trivial for the purposes of calls" and goes in memory, as the <code>unique_ptr</code> practice problem below works through. A hand-written copy constructor that does exactly what the implicit one does is still user-provided, so it isn't trivial:</p>
<pre><code>struct Quote  { int64_t bid, ask; };                                   <span class="cm">// implicit copy: trivial</span>
struct QuoteU { QuoteU(const QuoteU&amp; o) : bid(o.bid), ask(o.ask) {}    <span class="cm">// same body, written by hand</span>
                QuoteU(int64_t b, int64_t a) : bid(b), ask(a) {}
                int64_t bid, ask; };
void take(Quote q);    void call_take(int64_t b, int64_t a)  { take(Quote{b, a}); }
void takeU(QuoteU q);  void call_takeU(int64_t b, int64_t a) { takeU(QuoteU{b, a}); }

<span class="cm">// g++ -std=c++20 -O2 -masm=intel -S, endbr64 trimmed</span>
call_take(long, long):
    xchg    rdi, rsi                <span class="cm">// GCC 15 swaps the two registers...</span>
    mov     rax, rsi
    mov     rsi, rdi
    mov     rdi, rax                <span class="cm">// ...and swaps them back: bid stays in rdi, ask in rsi</span>
    jmp     take(Quote)@PLT         <span class="cm">// passed in two registers, and a tail call</span>
call_takeU(long, long):
    sub     rsp, 40
    ...                             <span class="cm">// stack canary</span>
    mov     QWORD PTR [rsp], rdi    <span class="cm">// build the parameter object in the caller's frame</span>
    mov     rdi, rsp                <span class="cm">// pass its address</span>
    mov     QWORD PTR 8[rsp], rsi
    call    takeU(QuoteU)@PLT       <span class="cm">// no tail call: the object must outlive the call</span>
    ...
    add     rsp, 40
    ret</code></pre>
<p>Adding <code>QuoteU(const QuoteU&amp;) = default;</code> instead keeps the type trivially copyable and compiles exactly like <code>call_take</code>. So the rule that follows is to let the compiler write the copy and move constructors whenever member-wise is what you want, and to spell any you must declare as <code>= default</code>, so they stay trivial when the members are. To check a type, use <code>static_assert(std::is_trivially_copyable_v&lt;T&gt;)</code> for the register-passing and <code>memcpy</code> case, and <code>static_assert(std::is_nothrow_move_constructible_v&lt;T&gt;)</code> for the moves <code>vector</code> relies on. Each one fails at compile time the day someone adds a destructor or a hand-written copy, the first for a type of scalars like <code>Quote</code>, the second for a type that owns memory like <code>Order</code>, whose moves silently become copies.</p>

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
<p class="refs">References: Itanium C++ ABI (mangling, return values, non-trivial for the purposes of calls) · System V x86-64 psABI (classification of aggregates) · Lippman, Inside the C++ Object Model (member functions, constructor and destructor placement) · ISO C++20 [class.temporary], [class.base.init], [class.mem] (default member initializers), [dcl.init] (default, value and zero initialization), [dcl.fct.def.default] (user-provided), [dcl.ambig.res] (the vexing parse), [dcl.init.list] and [over.match.list] (initializer_list), [class.conv.ctor] (explicit), [except.ctor] (delegating constructors that throw), [class.copy.ctor] (implicit copy and move constructors), [class.copy.elision], [basic.lval] and [conv.rval] (prvalues and temporary materialization), [intro.object] (implicit object creation), [stmt.ranged] (range-based for), [over.match.list] (explicit constructors in copy-list-initialization), [over.match.class.deduct] (class template argument deduction) · P0593R6, Implicit creation of objects for low-level object manipulation · P2795R5, Erroneous behaviour for uninitialized reads (C++26) · P2752R3, Static storage for braced initializers · P1957R2, Converting from T* to bool should be considered narrowing · libstdc++ 15 bits/stl_vector.h · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the constructor examples from Initializer Lists Versus Assignment in the Body onward also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and Clang 21.1.8 for its warnings · the sections from Default, Value and Zero Initialization through What the Implicit Copy and Move Constructors Compile To compiled with -std=c++20 on GCC 15.2 and Clang 21.1.8 · GCC 15 manual (-Wnarrowing, -flifetime-dse) · libstdc++ 15 initializer_list header · Functional Notation and A Member Built by Its Owner's Initializer List compiled with GCC 15.2 at -std=c++14 and -std=c++17 -O0 (with and without -fno-elide-constructors) and -std=c++20 -O2 -fsanitize=address,undefined, sizes checked with static_assert · timings on an i7-8565U under WSL2</p>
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
      },
      {
        q: `<p>A trading gateway's per-session counters sometimes start with huge reject counts. For each of the four constructions below, which fields start at 0 and which keep the 0xAB fill, and why does the same <code>Stats</code> member come out differently in cases 1 and 3?</p><pre><code>struct Stats {                 <span class="cm">// stats.h</span>
    Stats();
    uint64_t msgs;
    uint64_t max_ns;
};
Stats::Stats() = default;      <span class="cm">// stats.cpp</span>

struct Counters {
    Counters() = default;
    uint64_t fills;
    uint64_t rejects;
    Stats stats;
};

struct Session {
    Session() : fills(0) {}
    uint64_t fills;
    uint64_t rejects;
    Stats stats;
};

Stats s{};          <span class="cm">// case 1</span>
Counters c;         <span class="cm">// case 2</span>
Counters c{};       <span class="cm">// case 3</span>
Session x{};        <span class="cm">// case 4</span></code></pre><p>Given:</p><ul><li>Each object is built with placement new in 64 B of storage filled with 0xAB just before, and the four lines show the declaration each placement new is equivalent to</li><li>Built with GCC 15 at <code>-O0</code>, so the fill is not removed as a dead store</li><li>Standard C++20 initialization rules</li></ul>`,
        a: `<ol class="steps">
<li><strong>Classify the default constructors.</strong> <code>Stats()</code> is declared without <code>= default</code> and defaulted later in stats.cpp, so its first declaration is not defaulted and it is user-provided. <code>Counters() = default;</code> is defaulted on its first declaration, so it is not user-provided. It is still non-trivial, because it has to call <code>Stats()</code>. <code>Session()</code> has a body, so it is user-provided.</li>
<li><strong>Case 1, <code>Stats s{};</code></strong> Value-initialization of a class with a user-provided default constructor only calls that constructor. <code>Stats()</code> has no list and an empty body, so <code>msgs</code> and <code>max_ns</code> both keep 0xABABABABABABABAB.</li>
<li><strong>Case 2, <code>Counters c;</code></strong> Default-initialization calls the implicit constructor. Step 3 default-initializes <code>fills</code> and <code>rejects</code>, which for scalars does nothing, and calls <code>Stats()</code>, which writes nothing either. Every field keeps the fill. (In the standard these fields have indeterminate values and reading them is undefined behavior. 0xAB is what this <code>-O0</code> build shows.)</li>
<li><strong>Case 3, <code>Counters c{};</code></strong> <code>Counters</code> has a user-declared constructor, so under C++20 it is not an aggregate, and empty braces on a class with a default constructor mean value-initialization. The default constructor is not user-provided, so value-initialization first zero-initializes the whole <code>Counters</code> object, including the bytes of its <code>stats</code> member, and only then calls the implicit constructor. That calls <code>Stats()</code>, which writes nothing, so the zeros survive: all four fields are 0. This answers the second question. The zero-fill belongs to the enclosing object's value-initialization and covers everything inside it. Whether <code>Stats</code> has a user-provided constructor only matters when a <code>Stats</code> is itself the object being value-initialized, as in case 1.</li>
<li><strong>Case 4, <code>Session x{};</code></strong> <code>Session()</code> is user-provided, so value-initialization only calls it. Its list sets <code>fills</code> to 0, and step 3 default-initializes the rest: <code>rejects</code>, <code>stats.msgs</code> and <code>stats.max_ns</code> keep 0xAB. This is the bug in the report: in production the storage holds whatever was there before, so <code>rejects</code> starts at a stale value.</li>
<li><strong>The fix.</strong> Give the fields default member initializers, <code>uint64_t rejects = 0;</code> in <code>Session</code> and <code>uint64_t msgs = 0, max_ns = 0;</code> in <code>Stats</code>. Every constructor that doesn't name a member then uses its default, so the result no longer depends on how the class declares its constructor or how the caller spells the construction.</li>
</ol>`
      },
      {
        q: `<p>An order gateway keeps its execution acknowledgements in a <code>std::vector&lt;Ack&gt;</code>. Someone added an empty destructor to <code>Ack</code> to set a breakpoint. When the vector is full and one more <code>Ack</code> is pushed, how many calls to <code>operator new</code> and <code>operator delete</code> does that push make, and how many without the destructor?</p><pre><code>struct Ack {
    ~Ack() { <span class="cm">/* log */</span> }
    uint64_t seq;
    std::string venue;     <span class="cm">// MIC code, such as "XNAS"</span>
    std::string clordid;   <span class="cm">// FIX ClOrdID</span>
    std::string text;      <span class="cm">// usually empty</span>
};

v.push_back(std::move(a));   <span class="cm">// v.size() == v.capacity() before this line</span></code></pre><p>Given:</p><ul><li><code>sizeof(Ack)</code> = 104 B</li><li>Before the push: size and capacity are both 4,096 elements</li><li>libstdc++ 15 doubles the capacity when it reallocates</li><li>In every element, including <code>a</code>:<ul><li><code>venue</code> is 4 characters</li><li><code>clordid</code> is 20 characters</li><li><code>text</code> is empty</li></ul></li><li>libstdc++'s <code>std::string</code> stores up to 15 characters inline, and a longer string allocates its buffer with <code>operator new</code></li><li>Count only the calls made inside this <code>push_back</code>, not the later destruction of <code>a</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>What a "move" of Ack does.</strong> The user-declared destructor stops the compiler from declaring a move constructor. <code>std::move(a)</code> and every element <code>vector</code> relocates therefore bind to the implicit copy constructor, which copies <code>seq</code> and copy-constructs each string. Of the three strings, only <code>clordid</code> is longer than 15 characters, so each <code>Ack</code> copy makes exactly 1 allocation.</li>
<li><strong>The new buffer.</strong> The vector is full, so it allocates a buffer of double the capacity. That is 1 call to <code>operator new</code>.<div class="math chain"><span>\\(\\displaystyle B = 2 \\times 4{,}096\\ \\text{elements} \\times \\frac{104\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 851{,}968\\ \\text{B} \\)</span></div></li>
<li><strong>The pushed element and the old elements.</strong> <code>a</code> is copied into slot 4,096, and the 4,096 existing elements are copied into the new buffer. Each copy allocates one <code>clordid</code> buffer.<div class="math chain"><span>\\(\\displaystyle A = (1 + 4{,}096)\\ \\text{copies} \\times \\frac{1\\ \\text{allocation}}{1\\ \\text{copy}} \\)</span><span>\\(\\displaystyle = 4{,}097\\ \\text{allocations} \\)</span></div>Adding the buffer from step 2 gives the total.<div class="math chain"><span>\\(\\displaystyle N_{\\text{new}} = 1\\ \\text{buffer} + 4{,}097\\ \\text{allocations} \\)</span><span>\\(\\displaystyle = \\mathbf{4{,}098}\\ \\textbf{calls} \\)</span></div></li>
<li><strong>Destroying the old elements and buffer.</strong> The 4,096 originals are destroyed after copying, and each one frees its <code>clordid</code> buffer. Then the old element buffer is freed.<div class="math chain"><span>\\(\\displaystyle F = 4{,}096\\ \\text{elements} \\times \\frac{1\\ \\text{free}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 4{,}096\\ \\text{frees} \\)</span></div><div class="math chain"><span>\\(\\displaystyle N_{\\text{delete}} = 4{,}096\\ \\text{frees} + 1\\ \\text{buffer} \\)</span><span>\\(\\displaystyle = \\mathbf{4{,}097}\\ \\textbf{calls} \\)</span></div></li>
<li><strong>Without the destructor.</strong> Now <code>Ack</code> gets an implicit move constructor, and it is <code>noexcept</code> because <code>std::string</code>'s move constructor is. So <code>vector</code> moves the elements. A move steals <code>clordid</code>'s heap pointer and copies the short strings' bytes, with no allocation, and the moved-from strings own nothing when they are destroyed. Only the element buffers remain: <strong>1</strong> <code>operator new</code> (the 851,968 B buffer) and <strong>1</strong> <code>operator delete</code> (the old buffer). To keep the breakpoint, declare all five special members <code>= default</code> alongside the destructor (<code>Ack()</code>, <code>Ack(const Ack&amp;)</code>, <code>Ack(Ack&amp;&amp;) noexcept</code>, and both assignment operators), which gives the same 1 and 1. Declaring the move constructor alone isn't enough, because a declared move constructor removes the implicit default constructor, deletes the implicit copy constructor and copy assignment, and stops a move assignment from being declared, so <code>Ack</code> could no longer be assigned and <code>v.erase</code> would fail to compile. Any declared constructor also ends <code>Ack</code>'s status as an aggregate, so field-by-field braces such as <code>Ack{1, "XNAS", ...}</code> stop compiling either way.</li>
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
<li><strong>Share of the core.</strong> Multiply by the update rate and compare with the clock.<div class="math chain"><span>\\(\\displaystyle R = \\frac{3{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{10\\ \\text{cycles}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{30{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle f = 4.0\\ \\text{GHz} \\)</span><span>\\(\\displaystyle = \\frac{4{,}000{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{share} = \\frac{R}{f} \\)</span><span>\\(\\displaystyle = \\frac{30{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\times \\frac{1\\ \\text{s}}{4{,}000{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.75\\%} \\)</span></div>That is small but pure waste. It also writes through L1 at this rate:<div class="math chain"><span>\\(\\displaystyle W = \\frac{3{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{320\\ \\text{B}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{960{,}000{,}000\\ \\text{B}}{1\\ \\text{s}} \\)</span></div></li>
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
      },
      {
        q: `<p>A matching engine's fill counter loses increments when several threads report fills at once, even though the function looks locked. What did the compiler build from the locking line, why did it compile without a diagnostic, and what would have made it fail the build?</p><pre><code>std::mutex book_mtx;
int64_t fills = 0;

void on_fill() {
    std::unique_lock&lt;std::mutex&gt;(book_mtx);
    ++fills;
}</code></pre><p>Given:</p><ul><li>4 order-entry threads call <code>on_fill</code> concurrently on an x86-64 machine</li><li>The project builds with <code>g++ -std=c++20 -O2</code> (GCC 15) and no warning flags</li></ul>`,
        a: `<ul>
<li><strong>The line is a declaration.</strong> C++ resolves a statement that can be read as a declaration as one, and C's grammar allows redundant parentheses around a declarator, as in <code>int (x);</code>. So the line means <code>std::unique_lock&lt;std::mutex&gt; book_mtx;</code>: a new local named <code>book_mtx</code> that shadows the global, built by <code>unique_lock</code>'s default constructor, which owns no mutex. Its constructor and destructor never touch the real mutex, and at <code>-O2</code> the whole function compiles to <code>add QWORD PTR fills[rip], 1</code>.</li>
<li><strong>Why increments are lost.</strong> Without a <code>lock</code> prefix, an <code>add</code> to memory is a separate load and store inside the core, and another core's store to the same line can land between them, so two threads can both read the same old value and both write old + 1. In C++ terms the unsynchronized writes are a data race, which is undefined behavior.</li>
<li><strong>Why nothing warned.</strong> The program is valid C++, so no error is required. GCC flags this form only under <code>-Wparentheses</code> ("unnecessary parentheses in declaration of ‘book_mtx’"), which <code>-Wall</code> enables and the default build does not. <code>-Wshadow</code>, which is in neither <code>-Wall</code> nor <code>-Wextra</code>, also catches it ("declaration of ‘book_mtx’ shadows a global declaration").</li>
<li><strong>How to make it fail the build.</strong> Build with <code>-Wall -Werror</code>, so the warning stops the build. Use <code>std::lock_guard</code> for plain scoped locks: it has no default constructor, so the same typo is a hard error ("no matching function for call to ‘std::lock_guard&lt;std::mutex&gt;::lock_guard()’"). And always name the guard, <code>std::lock_guard&lt;std::mutex&gt; lk(book_mtx);</code>, which can only be read as an object that locks the global mutex. Switching to <code>std::scoped_lock</code> alone doesn't help: <code>std::scoped_lock(book_mtx);</code> is the same declaration, deduced as an empty <code>std::scoped_lock&lt;&gt;</code> that locks nothing, and it also compiles without a diagnostic unless warnings are on. Braces are not a fix here: <code>std::unique_lock&lt;std::mutex&gt;{book_mtx};</code> does lock, but it builds an unnamed temporary that unlocks at the semicolon, before <code>++fills</code> runs. libstdc++ 15 marks that constructor <code>[[nodiscard]]</code>, so GCC warns about it even without <code>-Wall</code>. For a counter alone, <code>std::atomic&lt;int64_t&gt;</code> with <code>fetch_add</code> needs no lock at all.</li>
</ul>`
      },
      {
        q: `<p>A US equity options feed handler passes the raw symbol from each quote message to two functions that take <code>const Symbol&amp;</code>. How much of one core do the two calls take at the market open, and how much of that is the hidden temporaries, which changing both parameters to <code>std::string_view</code> removes?</p><pre><code>struct Symbol {
    Symbol(const char* s) : name_(s) {}     <span class="cm">// converting constructor</span>
    std::string name_;
};
void route(const Symbol&amp; s);
void risk_check(const Symbol&amp; s);

void on_quote(const Quote&amp; q) {
    route(q.occ_symbol);                    <span class="cm">// const char*</span>
    risk_check(q.occ_symbol);
}</code></pre><p>Given:</p><ul><li>Message rate at the open: 5,000,000 quote messages/s, all on one handler core</li><li><code>q.occ_symbol</code> is a NUL-terminated <code>const char*</code></li><li>Every OCC option symbol is 21 characters: a 6-character padded root, a 6-digit expiry, C or P, and an 8-digit strike</li><li>libstdc++'s <code>std::string</code> stores up to 15 characters inline, and a longer string allocates its buffer on the heap</li><li>Measured on an i7-8565U with GCC 15 at <code>-O2</code>, for a callee that does no work:<ul><li>a call through <code>const Symbol&amp;</code> from a 21-character <code>const char*</code>, including building and destroying the temporary: 18.0 ns/call</li><li>the same call taking <code>std::string_view</code>, including building the view from the pointer: 3.7 ns/call</li></ul></li><li>Assume <code>route</code> and <code>risk_check</code> only read the symbol and the core does nothing else</li></ul>`,
        a: `<ol class="steps">
<li><strong>Where the temporaries come from.</strong> <code>Symbol(const char*)</code> is not <code>explicit</code>, so each call converts the <code>const char*</code> by building a <code>Symbol</code> temporary in <code>on_quote</code>'s frame, passing its address, and destroying it at the end of the statement. Two calls per message make two temporaries, and each 21-character name is longer than the 15-character inline buffer, so each one allocates and frees a heap buffer. Every call therefore makes one allocation.<div class="math chain"><span>\\(\\displaystyle R = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times \\frac{2\\ \\text{calls}}{1\\ \\text{message}} \\)</span><span>\\(\\displaystyle = \\frac{10{,}000{,}000\\ \\text{calls}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Core share with <code>const Symbol&amp;</code>.</strong> Multiply the call rate R by the measured cost per call and divide by the nanoseconds in a second.<div class="math chain"><span>\\(\\displaystyle U_{\\text{Symbol}} = \\frac{10{,}000{,}000\\ \\text{calls}}{1\\ \\text{s}} \\times \\frac{18.0\\ \\text{ns}}{1\\ \\text{call}} \\)</span><span>\\(\\displaystyle = \\frac{180{,}000{,}000\\ \\text{ns}}{1{,}000{,}000{,}000\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = 0.18 \\)</span></div></li>
<li><strong>Core share with <code>std::string_view</code>.</strong> A <code>string_view</code> is a pointer and a length passed in two registers, built from the <code>const char*</code> by measuring its length, with no allocation and no destructor.<div class="math chain"><span>\\(\\displaystyle U_{\\text{view}} = \\frac{10{,}000{,}000\\ \\text{calls}}{1\\ \\text{s}} \\times \\frac{3.7\\ \\text{ns}}{1\\ \\text{call}} \\)</span><span>\\(\\displaystyle = \\frac{37{,}000{,}000\\ \\text{ns}}{1{,}000{,}000{,}000\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = 0.037 \\)</span></div></li>
<li><strong>The saving.</strong> The difference is the cost of the conversions alone.<div class="math chain"><span>\\(\\displaystyle \\Delta U = 0.18 - 0.037 \\)</span><span>\\(\\displaystyle = \\mathbf{0.143} \\)</span></div>So the two calls take <strong>18%</strong> of the core, of which <strong>14.3%</strong> is the temporaries themselves. <code>string_view</code> removes that share along with the 10,000,000 allocations per second, each of which could also miss the allocator's fast path. Marking the constructor <code>explicit</code> would have made both calls fail to compile, which is how the cost would have been noticed in review.</li>
</ol>`
      },
      {
        q: `<p>A market-data library passes a 16 B quote by value on its hot path. Four engineers each propose one change to the struct. For each change, does the caller still pass the quote in registers, and what does the call look like if not?</p><pre><code>struct Quote {
    Quote(int64_t b, int64_t a) : bid(b), ask(a) {}
    int64_t bid, ask;
};
void on_quote(Quote q);
void feed(int64_t b, int64_t a) { on_quote(Quote{b, a}); }

<span class="cm">// change 1: add  Quote(const Quote&amp;) = default;</span>
<span class="cm">// change 2: add  Quote(const Quote&amp; o) : bid(o.bid), ask(o.ask) {}</span>
<span class="cm">// change 3: add  ~Quote() {}</span>
<span class="cm">// change 4: add  ~Quote() = default;</span></code></pre><p>Given:</p><ul><li>x86-64 Linux, GCC 15 at <code>-O2</code>, Itanium C++ ABI and the System V psABI</li><li>Unchanged, <code>feed</code> compiles to a tail call, <code>jmp on_quote(Quote)</code>, with <code>bid</code> in <code>rdi</code> and <code>ask</code> in <code>rsi</code></li><li>Each change is applied on its own to the struct above</li><li><code>on_quote</code> is defined in another translation unit, so it can't be inlined into <code>feed</code></li></ul>`,
        a: `<ul>
<li><strong>The rule that decides it.</strong> The Itanium ABI passes a class by value in registers only if its copy constructor, move constructor and destructor are all trivial. If any is non-trivial, the class is non-trivial for the purposes of calls: the caller builds the parameter object in its own memory and passes its address, because a type with a user-written copy or destructor may depend on its address, and a register has none. A constructor that is not a copy or move constructor, like <code>Quote(int64_t, int64_t)</code>, plays no part in this, which is why the unchanged struct goes in registers.</li>
<li><strong>Change 1, no change.</strong> A copy constructor defaulted on its first declaration is not user-provided, and for members that are all <code>int64_t</code> it is trivial. <code>Quote</code> stays trivially copyable, and <code>feed</code> still ends in <code>jmp on_quote(Quote)</code> with the fields in <code>rdi</code> and <code>rsi</code>.</li>
<li><strong>Change 2, passed in memory.</strong> The body does exactly what the implicit copy does, but it is user-provided, so it is not trivial, whatever it contains. <code>feed</code> now reserves stack space (plus a stack canary, because Ubuntu's GCC enables <code>-fstack-protector-strong</code> by default and the frame now holds a local whose address escapes), stores <code>bid</code> and <code>ask</code> to <code>[rsp]</code> and <code>8[rsp]</code>, passes <code>rsp</code> in <code>rdi</code>, and makes a real <code>call</code>, since the object has to outlive the call and the frame can't be released first. On the other side, <code>on_quote</code> loads both fields from <code>[rdi]</code> and <code>8[rdi]</code> instead of using the registers directly.</li>
<li><strong>Change 3, passed in memory.</strong> An empty user-provided destructor is still non-trivial, and the ABI makes the caller responsible for destroying the parameter after the call returns, so the object needs an address. The generated code is the same as for change 2. The destructor itself is empty and inlined to nothing, but the calling convention has already changed.</li>
<li><strong>Change 4, no change.</strong> <code>~Quote() = default;</code> on its first declaration is trivial, so the struct stays in registers. It is still a user-declared destructor, though, so it removes the implicit move constructor. That costs nothing for two <code>int64_t</code>s, since the copy does the same work, but on a class with owning members it would turn every move into a copy.</li>
<li><strong>How to keep it from regressing.</strong> Put <code>static_assert(std::is_trivially_copyable_v&lt;Quote&gt;);</code> next to the struct. It fails at compile time for changes 2 and 3 and passes for 1 and 4, which are exactly the cases that change the calling convention.</li>
</ul>`
      }
    ]
  }
}
]);
