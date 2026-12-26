/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Objects and Calls: this, layout, mangling, references.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-objects",
  region: "cpph",
  title: "Objects and Calls",
  sections: [
    { id: "this", label: "Member Functions Take a Hidden Pointer" },
    { id: "bytes", label: "What a Class Costs in Bytes" },
    { id: "mangle", label: "Names: Mangling and Overloading" },
    { id: "refs", label: "References Are Pointers" }
  ],
  body: `
<p>This page follows a C++ object through a call: how a member function finds its object, how many bytes a class takes, what name the linker sees, and how references travel through registers and memory. The next page, <a href="#/cpp-ctor">Constructors and Destructors</a>, covers the calls the compiler adds on its own, at the start and end of every object's life.</p>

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
<p>To check it yourself, compile with <code>g++ -O2 -S -masm=intel</code> and look for the register a member reads: a field access is always <code>[rdi + offset]</code> in a member function that isn't inlined. Virtual functions add an indirect call through a table, covered on <a href="#/cpp-dispatch/vtable">Virtual Functions and Vtables</a>, but the hidden <code>this</code> argument is the same.</p>

<h3 id="sec-bytes">What a Class Costs in Bytes</h3>
<p>Because member functions are separate functions and static members are globals, neither takes space in the object. <code>sizeof(Counter)</code> above is 8 B, exactly its one <code>uint64_t</code>, laid out by the same alignment rules as a C struct. The only features that add hidden bytes to an object are virtual functions and virtual bases, which add a vptr (on <a href="#/cpp-dispatch/vtable">Virtual Functions and Vtables</a>). A class without them whose data members all have the same access level is <em>standard-layout</em>, which means its layout is the C layout, and you can pass a pointer to it to C code or <code>memcpy</code> it into a network buffer if it is also trivially copyable.</p>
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

<p class="refs">References: Itanium C++ ABI (mangling, constructor and destructor variants) · Lippman, Inside the C++ Object Model (member functions) · ISO C++20 [class.temporary] · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A market-data library builds, but every binary that uses it fails to link with an undefined reference. Explain the error from the symbols, and change the code so the mistake is caught at compile time instead.</p><p>Given:</p><ul><li>Header <code>md.h</code>: <code>namespace md { void on_trade(const Trade&amp; t, uint32_t qty); }</code></li><li>Source <code>md.cpp</code> includes <code>md.h</code> and defines <code>namespace md { void on_trade(const Trade&amp; t, unsigned long qty) { ... } }</code></li><li><code>Trade</code> is a struct in the global namespace</li><li>Platform: x86-64 Linux, GCC 15, Itanium C++ ABI, where <code>uint32_t</code> is <code>unsigned int</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>Mangle the declaration callers see.</strong> <code>_Z</code> starts the name, <code>N2md8on_tradeE</code> is the nested name <code>md::on_trade</code>, <code>RK5Trade</code> is a reference to const <code>Trade</code>, and <code>unsigned int</code> is <code>j</code>. Every caller compiled against the header emits a call to <code>_ZN2md8on_tradeERK5Tradej</code>.</li>
<li><strong>Mangle the definition.</strong> The only difference is the last parameter, <code>unsigned long</code>, which is <code>m</code>. <code>md.o</code> defines <code>_ZN2md8on_tradeERK5Tradem</code>.</li>
<li><strong>Why the compiler said nothing.</strong> Two functions with the same name and different parameter types are a legal overload set, so <code>md.cpp</code> declaring one and defining the other is valid C++. Including the header in <code>md.cpp</code> doesn't help, which surprises people.</li>
<li><strong>Why the linker fails.</strong> The linker matches strings. Callers need the <code>j</code> symbol, no object file defines it, so it reports <code>undefined reference to md::on_trade(Trade const&amp;, unsigned int)</code>, and <code>nm -C md.o</code> shows the <code>unsigned long</code> one defined. In C both would be the symbol <code>on_trade</code>, the link would succeed, and the callee would read a 64-bit register whose upper half the caller never set.</li>
<li><strong>Catch it at compile time.</strong> Define the function with a qualified name outside the namespace: <code>void md::on_trade(const Trade&amp; t, unsigned long qty) { ... }</code>. A qualified definition must match a declaration that already exists, so GCC now rejects it ("should have been declared inside 'md'"), and the fix is to make the types agree.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>An order manager has one function that applies fills, and a "fill the rest" path that passes the order's own open quantity to it. After that path runs, the order is closed but the filled quantity is wrong. What do the two fields hold afterwards, what does the generated code do to cause it, and what is the smallest fix?</p><pre><code>struct Order {
    std::uint64_t id;
    std::uint32_t open;
    std::uint32_t filled;
};
void apply_fill(Order&amp; o, const std::uint32_t&amp; n) {
    o.open   -= n;
    o.filled += n;
}
void fill_rest(Order&amp; o) { apply_fill(o, o.open); }</code></pre><p>Given:</p><ul><li>Before <code>fill_rest</code>: <code>open</code> = 700 shares and <code>filled</code> = 300 shares</li><li><code>apply_fill</code> is not inlined</li><li>x86-64 Linux, GCC 15 at <code>-O2</code>, Itanium C++ ABI</li><li><code>uint32_t</code> is 4 B and <code>uint64_t</code> is 8 B, each aligned to its size</li></ul>`,
        a: `<ol class="steps">
<li><strong>What the call passes.</strong> A reference parameter is a pointer in the ABI, so <code>apply_fill</code> receives two addresses: <code>&amp;o</code> in <code>rdi</code> and the address of whatever <code>n</code> is bound to in <code>rsi</code>. <code>fill_rest</code> binds <code>n</code> to <code>o.open</code>, which sits 8 B into the struct, after the 8 B <code>id</code>. So <code>rsi</code> = <code>rdi</code> + 8 B, and <code>n</code> and <code>o.open</code> are two names for the same 4 B.</li>
<li><strong>The first statement changes n.</strong> <code>const</code> on the reference only means this function can't write through the name <code>n</code>. It doesn't promise that the value stays the same.
<div class="math chain"><span>\\(\\displaystyle \\text{open} = 700\\ \\text{shares} - 700\\ \\text{shares} \\)</span><span>\\(\\displaystyle = \\mathbf{0}\\ \\textbf{shares} \\)</span></div></li>
<li><strong>The second statement reads the new n.</strong> <code>n</code> now reads 0 shares, so nothing is added:
<div class="math chain"><span>\\(\\displaystyle \\text{filled} = 300\\ \\text{shares} + 0\\ \\text{shares} \\)</span><span>\\(\\displaystyle = \\mathbf{300}\\ \\textbf{shares} \\)</span></div>
The order looks closed, and the 700 shares just filled are recorded nowhere.</li>
<li><strong>What GCC emits.</strong> Both are <code>uint32_t</code>, so the compiler has to assume that the store to <code>o.open</code> may have changed <code>n</code>, and it loads <code>n</code> twice: <code>mov eax, [rsi]</code>, <code>sub [rdi+8], eax</code>, <code>mov eax, [rsi]</code>, <code>add [rdi+12], eax</code>. The second load is the bug in the assembly. It is correct compilation of what the source says.</li>
<li><strong>The fix.</strong> Take the quantity by value, <code>void apply_fill(Order&amp; o, std::uint32_t n)</code>. The caller then loads <code>o.open</code> once and passes 700 in <code>esi</code>, a private copy no store can reach, so the order ends with <code>open</code> = 0 shares and <code>filled</code> = 1,000 shares. It is also cheaper: a 4 B value fits in the register that was carrying its 8 B address, and the callee no longer has to load it. Swapping the two statements would also give the right answer here, but only until someone passes <code>o.filled</code>. Small trivially copyable parameters belong in registers, and <code>const T&amp;</code> is for types that are expensive to copy.</li>
</ol>`
      }
    ]
  }
}
]);
