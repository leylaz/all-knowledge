/* Page of the region C++ Memory and Ownership (cppm), registered with addPages().
   Returning Objects and Copy Elision: temporaries, guaranteed elision, return slots.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppm", [
{
  id: "cpp-elision",
  region: "cppm",
  title: "Returning Objects and Copy Elision",
  sections: [
    { id: "funcnot", label: "Functional Notation: Temporaries and Guaranteed Copy Elision" },
    { id: "rvo", label: "Returning Objects: Return Slots and Elision" }
  ],
  body: `
<p>Every copy and every move in C++ is a constructor call, and many of the calls a program seems to make never happen. This page works out when: where the language guarantees that no temporary exists, and how a returned object reaches its caller, in registers or built directly in the caller's storage. The next page, <a href="#/cpp-copies">What Copies and Moves Compile To</a>, covers the calls that do happen.</p>

<h3 id="sec-funcnot">Functional Notation: Temporaries and Guaranteed Copy Elision</h3>
<p><code>T a = T(5);</code> reads as two objects: an unnamed <code>T</code> built from 5, and then <code>a</code> copied from it. Until C++14 that was the official meaning, and only the compiler's freedom to skip the copy kept it cheap. The difference matters in two ways. For a type that owns a heap buffer, the copy is an allocation, a <code>memcpy</code> and a free. For a type that can't be copied at all, such as <code>std::mutex</code>, the line wouldn't compile. C++17 fixed both by changing what the expression means, so the second object never exists, rather than by promising a better optimizer.</p>
<p><code>T(5)</code> is <em>functional notation</em>: a type name followed by arguments in parentheses. It calls the same constructor as <code>T t(5)</code>, but the object it makes has no name. Written as a statement on its own, it creates a <em>temporary</em>, and a temporary is destroyed at the end of the full-expression that created it, which is the semicolon (<a href="#/cpp-ctor/life">Where Constructors and Destructors Run</a>). So <code>Tracer(1);</code> prints the constructor and then the destructor before the next statement runs. That is the bug in a scope guard written as a temporary: <code>std::lock_guard&lt;std::mutex&gt;{m}; ++counter;</code> compiles at <code>-O2</code> to <code>pthread_mutex_lock</code>, <code>pthread_mutex_unlock</code>, and only then the increment, outside the lock. GCC 15 warns about it, because libstdc++ marks that constructor <code>[[nodiscard]]</code> (<code>-Wunused-result</code>, on by default).</p>
<p>The C++17 change is in the value category. <code>T(5)</code> is a prvalue (<a href="#/cpp-copies/moves">Value Categories</a>), and since C++17 a prvalue is not an object. It is a recipe for initializing one, and it becomes a real object, a step the standard calls <em>temporary materialization</em>, only when the program needs something with an address: when it is bound to a reference, when one of its members is accessed, or when it is discarded, as in <code>Tracer(1);</code>. When the recipe initializes an object of the same type, it runs directly in that object's storage. <code>Tracer a = Tracer(5);</code> calls <code>Tracer(int)</code> once, with <code>this = &amp;a</code>. No temporary exists and no copy constructor is called. Nesting changes nothing: <code>Tracer(Tracer(3))</code> is a prvalue of type <code>Tracer</code> initialized from another prvalue of the same type, so the rule applies again at each layer, and <code>Tracer a = Tracer(Tracer(Tracer(3)));</code> still compiles to one constructor call on <code>a</code>.</p>
<p>This is a language rule, not an optimization. It holds at <code>-O0</code>, and <code>-fno-elide-constructors</code> can't turn it off, because there is no copy left to elide. The flag still matters for the cases that remain optional, such as NRVO (<a href="#/cpp-elision/rvo">Returning Objects</a>), and under C++14, where it shows what the language meant before the change. Without the flag, GCC skips the copies under C++14 too, even at <code>-O0</code>, so the plain C++14 build prints the same lines as C++17. The same program under both rules:</p>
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
<p>For <code>Tracer</code> the saved copy is a 4 B load and store. For a type that owns a heap buffer, each copy that no longer happens is a whole <code>operator new[]</code>, a <code>memcpy</code> of the contents, and the temporary's <code>delete[]</code>. The allocation and free alone cost 9 ns to 31 ns per pair on the machine measured in <a href="#/cpp-heap/new">From new to malloc and Back</a>. The function that would have run is the copy constructor, <code>T(const T&amp; other)</code>. Its parameter is a reference because taking the source by value would need a copy to create the parameter, which would call the copy constructor again, forever. It is <code>const</code> because copying must not change the source, and because only a <code>const T&amp;</code> can bind to a temporary. What the compiler writes when the class doesn't declare one is on <a href="#/cpp-copies/implgen">the next page</a>.</p>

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

<p class="refs">References: Itanium C++ ABI (return values) · System V x86-64 psABI (classification of aggregates) · ISO C++20 [class.temporary], [class.copy.elision], [basic.lval] and [conv.rval] (prvalues and temporary materialization) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · Functional Notation also compiled with -std=c++17 -Wall, with -std=c++20 on Clang 21.1.8, and with GCC 15.2 at -std=c++14 and -std=c++17 -O0 (with and without -fno-elide-constructors)</p>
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
      }
    ],
    interview: [
      {
        q: `<p>Explain why the first function compiles under <code>-std=c++17</code> but not <code>-std=c++14</code>, and why the second fails under both, in terms of what the compiler does with the return slot.</p><pre><code>std::mutex make_mutex() { return std::mutex(); }
std::mutex make_mutex2() { std::mutex m; return m; }</code></pre><p>Given:</p><ul><li><code>std::mutex</code> has deleted copy and move constructors</li><li>Compiler: GCC 15, Itanium ABI, where a <code>std::mutex</code> is returned through a hidden return-slot pointer</li></ul>`,
        a: `<ul>
<li><strong>The ABI is the same in both standards.</strong> The caller reserves space for the mutex and passes its address in <code>rdi</code>, and in practice compilers have long constructed the result straight into that slot. What changed is what the language requires to exist, not the machine code.</li>
<li><strong>C++14:</strong> <code>return std::mutex();</code> was defined as creating a temporary and then copying or moving it into the result, an operation the compiler was allowed to skip. Skipping is an optimization, so the program still had to be valid without it, which needs an accessible move or copy constructor. Both are deleted, so it fails ("use of deleted function 'std::mutex::mutex(const std::mutex&amp;)'").</li>
<li><strong>C++17:</strong> a prvalue is no longer a temporary object. It is a recipe that initializes whatever object it is finally used for, here the caller's slot. No second object ever exists, so no constructor is needed and the function compiles. The same holds for returning <code>std::atomic&lt;long&gt;(0)</code>.</li>
<li><strong>The named local:</strong> <code>m</code> is an object with its own lifetime. Building it in the slot (NRVO) is still only permitted, not guaranteed, so the language requires a move constructor for the case where the compiler doesn't, and the return fails to compile under both standards. Factories for pinned types must return a prvalue.</li>
</ul>`
      }
    ]
  }
}
]);
