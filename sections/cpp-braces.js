/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Braces and Initializer Lists: how braces pick an initializer_list constructor and what the backing array costs.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-braces",
  region: "cpph",
  title: "Braces and Initializer Lists",
  sections: [
    { id: "ilist", label: "How Braces Pick an initializer_list Constructor" }
  ],
  body: `
<p>A braced list can mean two things: the arguments of a constructor, or the elements of a container. This page covers how the compiler chooses, what it builds in memory to pass a list, and what that costs at run time. "Step 3" is the part of a constructor call that builds the members (<a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>). The next page, <a href="#/cpp-explicit">Implicit Conversions and the Explicit Keyword</a>, covers the constructors the compiler may call without being asked.</p>

<h3 id="sec-ilist">How Braces Pick an initializer_list Constructor</h3>
<p>C++11 made braces a uniform way to initialize anything, partly to end the vexing parse and to reject narrowing, and partly so a container could be written as its list of elements, <code>{100, 200, 300}</code>. The two goals collide in any class that has both a list constructor and ordinary ones, because <code>{10, 1}</code> could mean the list of 10 and 1 or the arguments 10 and 1. The everyday consequence, that <code>vector&lt;int&gt; v{10, 1}</code> is two elements and <code>v(10, 1)</code> is ten, is on <a href="#/stl-containers/declare">Declaring and Initializing</a>. This section covers the mechanism underneath it, because the same mechanism decides what a braced list costs.</p>
<p>A <code>std::initializer_list&lt;E&gt;</code> is not a container. In libstdc++ it is two fields, <code>_M_array</code> (a pointer) and <code>_M_len</code>, 16 B in all. For a braced list, the compiler creates a hidden array of <code>const E</code>, the <em>backing array</em>, initializes each element from the braces, and passes the constructor a list object that points at it. Overload resolution for braces then runs in two phases ([over.match.list]):</p>
<ol>
<li>If the class has any initializer-list constructor (first parameter <code>std::initializer_list&lt;E&gt;</code> or a reference to one, any other parameters defaulted), only those are considered, with the whole braced list as a single argument. If one is viable, the best of them wins, even when an ordinary constructor would match the elements exactly.</li>
<li>Only if no list constructor is viable are all constructors considered, with the elements as separate arguments.</li>
</ol>
<p>Empty braces are the exception: <code>{}</code> on a class with a default constructor value-initializes (<a href="#/cpp-init-forms/valinit">Default, Value and Zero Initialization</a>) and never reaches the list constructor. A class with three constructors shows each path:</p>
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
<p>Each row was printed by a program built with <code>g++ -std=c++20 -O2 -Wall -Wextra</code>. The mistake costs the most in a member initializer list, where the braces look like the modern spelling. Here is the ring buffer core from <a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>, rebuilt on <code>std::vector&lt;unsigned char&gt;</code>, with braces around the buffer's size:</p>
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

<p class="refs">References: ISO C++20 [dcl.init.list] and [over.match.list] (initializer_list), [stmt.ranged] (range-based for) · P2752R3, Static storage for braced initializers · GCC 15 manual (-Wnarrowing) · libstdc++ 15 initializer_list header · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and with -std=c++20 on Clang 21.1.8 · timings on an i7-8565U under WSL2</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A quoting process rebuilds a short list of option symbols on every underlying update, with a braced list. How many heap allocations does one rebuild make, how many would <code>reserve</code> and <code>emplace_back</code> make, and what share of a core does the difference cost?</p><pre><code>void on_update() {
    std::vector&lt;std::string&gt; syms{"AAPL  270115C00250000", "AAPL  270115P00250000",
                                  "AAPL  270115C00260000", "AAPL  270115P00260000"};
    requote(syms);
}</code></pre><p>Given:</p><ul><li>Each OSI option symbol is 21 characters</li><li>libstdc++'s <code>std::string</code> stores up to 15 characters inline, and a longer one makes 1 heap allocation</li><li><code>std::vector</code>'s constructor from a list makes 1 allocation for its elements, then copies each element from the list</li><li>Updates: 300,000 per second, all on one core</li><li>One <code>malloc</code> plus its <code>free</code> costs 18 ns here. Ignore the time to copy the characters</li><li><code>requote</code> takes a <code>const std::vector&lt;std::string&gt;&amp;</code> and allocates nothing</li></ul>`,
        a: `<ol class="steps">
<li><strong>The backing array.</strong> The braces make the compiler build a hidden array of 4 <code>const std::string</code> objects. Each symbol has 21 characters, more than the 15 that fit inline, so each string allocates: 4 allocations.</li>
<li><strong>The vector's buffer.</strong> The vector allocates room for its 4 elements: 1 allocation.</li>
<li><strong>The copies.</strong> The array's elements are <code>const</code>, so the vector can't move out of them. It copy-constructs each string, and each copy allocates its own buffer: 4 allocations. The array's own strings are then freed when the full expression ends, having existed only to be copied.</li>
<li><strong>Total with the braced list.</strong>
<div class="math chain"><span>\\(\\displaystyle A_{\\text{list}} = (4 + 1 + 4)\\ \\text{allocations} \\)</span><span>\\(\\displaystyle = \\mathbf{9}\\ \\textbf{allocations} \\)</span></div></li>
<li><strong>With reserve and emplace_back.</strong> <code>reserve(4)</code> makes the 1 buffer allocation, and each <code>emplace_back("...")</code> builds the string once, directly in its slot:
<div class="math chain"><span>\\(\\displaystyle A_{\\text{emplace}} = (1 + 4)\\ \\text{allocations} \\)</span><span>\\(\\displaystyle = \\mathbf{5}\\ \\textbf{allocations} \\)</span></div></li>
<li><strong>Cost of the difference.</strong> Every allocation is freed again before the function returns, so each costs one malloc and free pair:
<div class="math chain"><span>\\(\\displaystyle t = \\frac{(9 - 5)\\ \\text{pairs}}{1\\ \\text{update}} \\times \\frac{18\\ \\text{ns}}{1\\ \\text{pair}} \\)</span><span>\\(\\displaystyle = \\frac{72\\ \\text{ns}}{1\\ \\text{update}} \\)</span></div>
As a share of one second, 10<sup>9</sup> ns:
<div class="math chain"><span>\\(\\displaystyle f = \\frac{300{,}000\\ \\text{updates} \\times \\frac{72\\ \\text{ns}}{1\\ \\text{update}}}{10^{9}\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = \\mathbf{2.16\\%} \\)</span></div></li>
<li><strong>The better fix.</strong> The remaining 5 allocations per update are also avoidable, since the symbols never change. Make the vector a member or a <code>static const</code> built once, or use a <code>static constexpr std::array&lt;std::string_view, 4&gt;</code> over the literals, which allocates nothing if <code>requote</code> can take it.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A shared library adds one constructor to its histogram class, and after a rebuild with no source changes one service reports garbage latency percentiles. There are no compiler warnings. Which of the four lines below changed meaning, why, and why didn't the others? How should each side have avoided it?</p><pre><code>class Histogram {
public:
    Histogram();
    Histogram(std::size_t buckets, std::int64_t width_ns);
    explicit Histogram(const char* name);
    Histogram(std::initializer_list&lt;std::int64_t&gt; edges);   <span class="cm">// new in this release</span>
};
Histogram a(256, 100);     <span class="cm">// 1</span>
Histogram b{256, 100};     <span class="cm">// 2</span>
Histogram c{};             <span class="cm">// 3</span>
Histogram d{"rtt"};        <span class="cm">// 4</span></code></pre><p>Given:</p><ul><li>The new constructor takes explicit bucket edges in ns</li><li>GCC 15.2, <code>-std=c++20 -O2 -Wall -Wextra</code></li><li>All callers are recompiled against the new header</li></ul>`,
        a: `<p><strong>Line 2 changed.</strong> It used to build 256 buckets of 100 ns each. Now it builds a histogram from a list of two edges, 256 ns and 100 ns, which aren't even in increasing order, so every percentile computed from it is garbage.</p><ol class="steps">
<li><strong>Line 1, <code>a(256, 100)</code>, is unchanged.</strong> Parentheses are ordinary overload resolution with two separate arguments. The new constructor takes one parameter, a list, so it isn't viable for two arguments, and the call still picks <code>(size_t, int64_t)</code>.</li>
<li><strong>Line 2, <code>b{256, 100}</code>, switches.</strong> Braces resolve in two phases. Phase 1 looks only at initializer-list constructors, with the whole braced list as one argument, and phase 2 looks at all constructors only if phase 1 found nothing viable. Before the release there was no list constructor, so phase 2 chose <code>(size_t, int64_t)</code>. Now phase 1 finds one. Both constants convert to <code>int64_t</code> without narrowing, so it is viable and wins, however well the other constructor fits.</li>
<li><strong>Line 3, <code>c{}</code>, is unchanged.</strong> Empty braces on a class with a default constructor mean value-initialization, a special case checked before phase 1. It calls <code>Histogram()</code>.</li>
<li><strong>Line 4, <code>d{"rtt"}</code>, is unchanged.</strong> Phase 1 considers the list constructor, but a <code>const char*</code> has no conversion to <code>int64_t</code>, so it isn't viable. Phase 2 then picks <code>(const char*)</code>. Being <code>explicit</code> doesn't matter, because this is direct-initialization. Note the difference from narrowing: an element that <em>can't</em> convert sends resolution to phase 2, while one that would <em>narrow</em> still selects the list constructor and then fails to compile.</li>
<li><strong>Why nothing warned.</strong> Every step is well-defined, and the new meaning is just as legal as the old one. No diagnostic exists for "this call used to pick another overload".</li>
<li><strong>The library's side.</strong> Adding an initializer-list constructor to a released class is a breaking change for every caller that uses braces, so treat it as one. A named factory, <code>static Histogram from_edges(std::span&lt;const std::int64_t&gt;)</code>, adds the feature without joining overload resolution. Strong parameter types, such as a <code>Buckets</code> and a <code>Nanos</code> that don't convert to <code>int64_t</code>, would also have kept phase 1 from matching.</li>
<li><strong>The caller's side.</strong> Use parentheses when the arguments are parameters such as counts and sizes, and braces when they are elements. It is the same rule that keeps <code>std::vector&lt;int&gt; v(256, 100)</code> from becoming two elements.</li>
</ol>`
      }
    ]
  }
}
]);
