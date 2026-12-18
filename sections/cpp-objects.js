/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Objects and Calls: this, mangling, references, constructors and destructors, RVO, moves.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-objects",
  region: "cpph",
  title: "Objects and Calls",
  sections: [{ id: "this", label: "Member Functions Take a Hidden Pointer" }, { id: "mangle", label: "Names: Mangling and Overloading" }, { id: "refs", label: "References Are Pointers" }, { id: "life", label: "Where Constructors and Destructors Run" }, { id: "rvo", label: "Returning Objects" }, { id: "moves", label: "What a Move Copies" }],
  body: `
<h3 id="sec-this">Member Functions Take a Hidden Pointer</h3>
<p>A class with no virtual functions is a C struct. Its member functions are ordinary functions whose first argument is a pointer to the object, named <code>this</code>.</p>
<pre><code><span class="cm">// C++</span>
struct Counter {
    uint64_t hits, misses;
    void hit() { ++hits; }
};
c.hit();

<span class="cm">// What the compiler makes of it, written as C</span>
struct Counter { uint64_t hits, misses; };
void Counter_hit(struct Counter* this) { ++this-&gt;hits; }
Counter_hit(&amp;c);

<span class="cm">// x86-64, GCC -O2 (Intel syntax): this arrives in rdi like any first argument</span>
Counter::hit():
    add QWORD PTR [rdi], 1
    ret</code></pre>
<ul>
<li><code>sizeof(Counter)</code> is 16 B, the same as the C struct. Member functions and <code>static</code> members add no bytes, and only virtual functions add a hidden pointer (on <a href="#/cpp-dispatch/vtable">Dispatch and Generics</a>).</li>
<li>A <code>const</code> member function receives <code>const Counter* this</code>. A <code>static</code> member function receives no <code>this</code> at all.</li>
<li>A class with no virtual functions and the same access level for all data members is <em>standard-layout</em>: its layout matches the C struct, so it can be passed to C code.</li>
<li>An empty class has <code>sizeof</code> 1 B, so two objects never share an address. <code>[[no_unique_address]]</code> (C++20) lets an empty member take 0 B, which is how containers store a stateless comparator or allocator for free.</li>
</ul>
<h3 id="sec-mangle">Names: Mangling and Overloading</h3>
<p>The linker only knows flat symbol names, so the compiler encodes the namespace, class, and parameter types into each name:</p>
<pre><code>namespace sim {
    uint64_t lookup(uint64_t addr);             <span class="cm">// symbol _ZN3sim6lookupEm</span>
    uint64_t lookup(uint64_t addr, int way);    <span class="cm">// symbol _ZN3sim6lookupEmi</span>
}

$ c++filt _ZN3sim6lookupEmi
sim::lookup(unsigned long, int)</code></pre>
<ul>
<li>Overloading is resolved at compile time. The two <code>lookup</code>s are two unrelated functions with different symbols. <code>m</code> is <code>unsigned long</code> (what <code>uint64_t</code> is on Linux) and <code>i</code> is <code>int</code>.</li>
<li><code>nm -C</code> and <code>objdump -C</code> demangle for you. An "undefined reference" linker error shows the demangled signature, so a mismatch in one parameter type is visible there.</li>
<li><code>extern "C"</code> turns mangling off, so C code can call the function and C++ can call C. The price is one function per name, with no overloads. Headers shared with C wrap their declarations in <code>#ifdef __cplusplus extern "C" { #endif</code>.</li>
<li>MSVC mangles with a different scheme and lays out classes differently, so C++ object files from MSVC and GCC don't link together. A C interface is the portable boundary.</li>
</ul>
<h3 id="sec-refs">References Are Pointers</h3>
<pre><code>void bump(uint64_t&amp; x) { ++x; }      <span class="cm">// identical code to</span>
void bump(uint64_t* x) { ++*x; }     <span class="cm">// this: the caller passes &amp;x in rdi</span></code></pre>
<ul>
<li>In the ABI a reference is a pointer. The differences are compile-time rules: a reference must be bound when it is created, can't be re-pointed, and can't legally be null (binding one to <code>*nullptr</code> is undefined behavior).</li>
<li>Binding <code>const T&amp;</code> to a temporary makes the compiler create the temporary in the caller's stack frame and pass its address.</li>
<li>That is why small values go by value: <code>const uint64_t&amp;</code> forces the caller to store the value to memory and the callee to load it back, while <code>uint64_t</code> stays in a register. The compiler also has to assume a reference may alias other memory, which can block optimizations.</li>
</ul>
<h3 id="sec-life">Where Constructors and Destructors Run</h3>
<p>RAII is not a runtime mechanism. The compiler inserts the constructor call where the object is defined and a destructor call on every path out of its scope:</p>
<pre><code>void step() {
    Cache l1(1024, 8);       <span class="cm">// Cache::Cache(&amp;l1, 1024, 8)</span>
    if (stall()) return;     <span class="cm">// Cache::~Cache(&amp;l1) inserted before this return</span>
    tick(l1);                <span class="cm">// and on the cleanup path if tick throws</span>
}                            <span class="cm">// and here</span></code></pre>
<ul>
<li><strong>Construction order:</strong> base classes, then members in declaration order, then the constructor body. Destruction runs the destructor body, then members in reverse declaration order, then bases.</li>
<li><strong>Temporaries</strong> die at the end of the full expression, the semicolon. <code>const char* p = name().c_str();</code> leaves <code>p</code> pointing into a string that was already freed. Binding a temporary directly to a local <code>const T&amp;</code> or <code>T&amp;&amp;</code> extends its life to the reference's scope.</li>
<li><strong>Trivial types cost nothing.</strong> A struct whose members are all scalars or arrays of scalars, with no user-written constructor or destructor, gets no calls inserted, exactly as in C. <code>std::is_trivially_destructible_v&lt;T&gt;</code> tells you which case you're in.</li>
<li><strong>Storage and lifetime are separate.</strong> A local's stack slot exists for the whole function frame, but the object's lifetime runs only from its constructor to its destructor.</li>
</ul>
<h3 id="sec-rvo">Returning Objects</h3>
<p>The x86-64 System V ABI returns a trivially copyable struct of up to 16 B in <code>rax</code> and <code>rdx</code>. Anything larger, or any type with a non-trivial copy constructor, move constructor or destructor, is returned through a hidden pointer: the caller reserves the space and passes its address as an extra first argument.</p>
<pre><code>std::vector&lt;Inst&gt; decode(const Block&amp; b) {   <span class="cm">// really: void decode(std::vector&lt;Inst&gt;* ret, const Block* b)</span>
    std::vector&lt;Inst&gt; out;                    <span class="cm">// built directly in *ret</span>
    for (...) out.push_back(...);
    return out;                               <span class="cm">// nothing to copy or move</span>
}
auto v = decode(blk);                         <span class="cm">// &amp;v is passed as ret</span></code></pre>
<ul>
<li><strong>Guaranteed elision (C++17):</strong> returning a temporary (<code>return Inst{...};</code>) always constructs it straight into the caller's slot. It works even for types that can't be copied or moved.</li>
<li><strong>Named return value optimization (NRVO):</strong> returning a named local, as above, is elided when every return statement returns the same object. It's allowed but not guaranteed, and GCC and Clang do it in that case. If it isn't elided, the return is a move.</li>
<li><code>return std::move(out);</code> turns NRVO off and forces a move. GCC's <code>-Wpessimizing-move</code> (in <code>-Wall</code>) warns about it.</li>
</ul>
<h3 id="sec-moves">What a Move Copies</h3>
<pre><code>std::vector&lt;uint64_t&gt; a(2'000'000);
auto b = a;              <span class="cm">// copy: malloc 16,000,000 B, then copy every element</span>
auto c = std::move(a);   <span class="cm">// move: copy 3 pointers, then null out a's 3 pointers</span>

<span class="cm">// vector's move constructor, written as C</span>
c.begin = a.begin;  c.end = a.end;  c.cap = a.cap;
a.begin = a.end = a.cap = NULL;</code></pre>
<ul>
<li><strong>Value categories decide which overload runs.</strong> An <em>lvalue</em> has a name and an address (<code>a</code>, <code>v[i]</code>). A <em>prvalue</em> is a temporary being created (<code>f()</code>, <code>x + 1</code>). An <em>xvalue</em> is an object about to expire, which is what <code>std::move(a)</code> produces. Rvalues (prvalues and xvalues) bind to a <code>T&amp;&amp;</code> overload, such as the move constructor. Lvalues bind to <code>const T&amp;</code>, such as the copy constructor.</li>
<li><code>std::move</code> is <code>static_cast&lt;T&amp;&amp;&gt;</code>: zero instructions. All the work is in the move constructor it selects.</li>
<li>A move is cheaper than a copy only when the object owns something through a pointer. Moving an <code>int</code>, a plain struct, or a <code>std::array&lt;uint64_t, 1024&gt;</code> copies all its bytes (8,192 B for the array), the same as a copy.</li>
<li>The moved-from object is "valid but unspecified". It must still be destructible and assignable. In practice a moved-from <code>vector</code> or <code>string</code> is empty.</li>
<li>A named <code>T&amp;&amp;</code> parameter is itself an lvalue, so passing it on requires <code>std::move</code> again, or <code>std::forward</code> in a template.</li>
</ul>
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
Sim sim(t);</code></pre>`,
        a: `<ol>
<li><code>auto t = load_trace(path);</code>: every return returns the same named local, so NRVO builds <code>out</code> directly in <code>t</code>. 0 B copied.</li>
<li><code>Sim sim(t);</code>: <code>t</code> is an lvalue, so the by-value parameter <code>trace</code> is copy-constructed: one allocation of 100,000,000 records × 32 B/record = 3,200,000,000 B, and the same number of bytes copied.</li>
<li><code>trace_(trace)</code>: a named parameter is an lvalue too, so <code>trace_</code> is copy-constructed again: a second 3,200,000,000 B allocation and copy.</li>
<li>Total: 2 allocations and 2 × 3,200,000,000 B = 6,400,000,000 B copied. Until the constructor returns and <code>trace</code> is destroyed, three copies exist at once: 3 × 3,200,000,000 B = 9,600,000,000 B.</li>
<li>Fix: <code>Sim sim(std::move(t));</code> and <code>trace_(std::move(trace))</code>. Each step now copies 3 pointers × 8 B/pointer = 24 B and allocates nothing. If the caller still needs <code>t</code>, take <code>const std::vector&lt;TraceRec&gt;&amp;</code> and store a pointer or a <code>std::span</code> instead of a copy.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>On x86-64 Linux with GCC, a memory model's hot path calls <code>void enqueue(std::unique_ptr&lt;Req&gt; r)</code> millions of times per second. A colleague notes that <code>sizeof(std::unique_ptr&lt;Req&gt;)</code> is 8 B, the same as <code>Req*</code>, and concludes that the call costs the same as <code>void enqueue(Req* r)</code>. Is that right? What does the call compile to, and when is each signature the right one?</p>`,
        a: `<ul>
<li><strong>It is not the same.</strong> <code>unique_ptr</code> has a non-trivial destructor, and the Itanium ABI passes such types in memory, never in a register. The caller materializes the <code>unique_ptr</code> in its own stack frame, passes its address in <code>rdi</code>, and the callee loads the pointer from there.</li>
<li><strong>The caller also destroys it.</strong> In the Itanium ABI the caller runs the parameter's destructor after the call returns: a load, a null check, and a call to <code>delete</code> if <code>enqueue</code> didn't move from it. That code is on the normal path, plus a landing pad for the exception path.</li>
<li><strong>The raw pointer</strong> is passed in <code>rdi</code> with no store, no load, and no cleanup. Assuming <code>enqueue</code> isn't inlined, that is a few instructions and a stack round trip saved per call, and more when the call is inlined into code the compiler could otherwise keep in registers.</li>
<li><strong>When to use which:</strong> pass <code>unique_ptr</code> by value only when the function takes ownership, which is exactly what the signature documents. When it only uses the object, pass <code>Req&amp;</code> or <code>Req*</code>. In a simulator's hot path, an index into a preallocated request pool avoids both the ownership traffic and the per-request allocation.</li>
</ul>`
      }
    ]
  }
}
]);
