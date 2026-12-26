/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Implicit Conversions and the Explicit Keyword: converting constructors, copy-initialization, explicit.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-explicit",
  region: "cpph",
  title: "Implicit Conversions and the Explicit Keyword",
  sections: [
    { id: "explicit", label: "Converting Constructors and explicit" }
  ],
  body: `
<p>The last spelling, <code>T t = x;</code>, is also how every function argument and return value is initialized, so it decides which constructors the compiler may call without the source saying so. This page covers what those hidden calls cost, how they defeat a type check, and what <code>explicit</code> turns off. It uses the two-phase brace rules from <a href="#/cpp-braces/ilist">How Braces Pick an initializer_list Constructor</a>. The next page, <a href="#/cpp-elision">Returning Objects and Copy Elision</a>, covers initializing an object from another object of the same type.</p>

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
<p>No copy constructor runs under C++20, even with elision turned off, because there is no longer a temporary to copy from. <code>-fno-elide-constructors</code> only shows what the C++14 rules would have permitted. <code>Price</code> declares a copy constructor and a destructor, so it isn't trivially copyable, and the Itanium ABI passes it by invisible reference (<a href="#/cpp-elision/rvo">Returning Objects</a> covers the same rule for return values). The caller builds the parameter in its own frame, passes its address, and destroys it once the call's full expression ends, which is why the first <code>~Price()</code> comes right after <code>submit</code> returns.</p>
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
<p>The second error shows what <code>explicit</code> keys on. <code>Px p = px;</code> is copy-initialization, the form used for function arguments and return values, and an explicit constructor isn't a candidate there. <code>Px p{px}</code> and <code>Px p(px)</code> are direct-initialization, which can call it. The same keyword works on conversion functions, where it matters most for <code>operator bool</code>. An <code>explicit operator bool() const</code> on a handle still works in <code>if (h)</code>, <code>!h</code> and <code>h &amp;&amp; ...</code>, which the language calls contextual conversions, but <code>int n = h;</code> fails with "cannot convert ‘Handle’ to ‘int’ in initialization", where a plain <code>operator bool</code> would have converted <code>h</code> to 0 or 1 and kept going. <code>Buffer</code> and <code>Session(int)</code> on <a href="#/cpp-member-init">Member Initializer Lists</a> and <code>Ring</code> in <a href="#/cpp-parens/vexing">The Most Vexing Parse</a> mark their one-argument constructors <code>explicit</code> for this reason: a buffer size, a sequence number and a buffer are not interchangeable with what they are built from, so the conversion should be written where it happens. Leave a constructor implicit only when the two types really are the same value in different forms, as with <code>std::string</code> from a literal. clang-tidy's <code>google-explicit-constructor</code> check flags the rest.</p>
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
<p><code>Ring</code> is a class template, so <code>Ring&lt;int&gt;</code> asks the compiler to stamp out a class with <code>T</code> replaced by <code>int</code>, with its own layout, its own <code>sizeof</code> and its own mangled symbols (<a href="#/cpp-templates/templates">Templates: One Copy per Type</a>). Since C++17 the compiler can deduce <code>T</code> from constructor arguments (class template argument deduction, as in <code>std::vector v{1, 2}</code>), but only when <code>T</code> appears in a constructor parameter. <code>Ring(std::size_t)</code> never mentions <code>T</code>, so <code>Ring e(64);</code> fails, with GCC printing "class template argument deduction failed" and "couldn’t deduce template parameter ‘T’", and Clang printing "no viable constructor or deduction guide for deduction of template arguments of 'Ring'". The element type has to be written out.</p>

<p class="refs">References: ISO C++20 [class.conv.ctor] (explicit), [over.match.list] (explicit constructors in copy-list-initialization), [over.match.class.deduct] (class template argument deduction) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and with -std=c++20 on Clang 21.1.8</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A timer API takes its delay as <code>Nanos</code>. A caller reads a configured delay in µs and arms the timer with it, and the timer fires far too early. What delay does each of the four lines set, by what factor is the first one wrong, and which lines stop compiling once the two constructors from <code>int64_t</code> are marked <code>explicit</code>?</p><pre><code>struct Micros { Micros(std::int64_t v) : v_(v) {} std::int64_t v_; };
struct Nanos  {
    Nanos(std::int64_t v) : v_(v) {}
    Nanos(Micros m) : v_(m.v_ * 1000) {}
    std::int64_t v_;
};
void arm(Nanos delay);

std::int64_t cfg = 350;       <span class="cm">// from the config file, in µs</span>
arm(cfg);                     <span class="cm">// 1</span>
arm(Micros(cfg));             <span class="cm">// 2</span>
Nanos t = cfg;                <span class="cm">// 3</span>
Nanos u(cfg);                 <span class="cm">// 4</span></code></pre><p>Given:</p><ul><li>The intended delay is 350 µs, and 1 µs = 1,000 ns</li><li>For the last part, <code>Micros(std::int64_t)</code> and <code>Nanos(std::int64_t)</code> become <code>explicit</code>, and <code>Nanos(Micros)</code> doesn't</li><li>C++20. An implicit conversion sequence may contain at most one user-defined conversion</li></ul>`,
        a: `<ol class="steps">
<li><strong>Line 1.</strong> An argument is copy-initialized, so the compiler looks for an implicit conversion from <code>int64_t</code> to <code>Nanos</code>. <code>Nanos(std::int64_t)</code> isn't <code>explicit</code>, so it is one. The other route, <code>int64_t</code> to <code>Micros</code> to <code>Nanos</code>, needs two user-defined conversions and is never considered. The timer gets <strong>350 ns</strong>.</li>
<li><strong>The error.</strong>
<div class="math chain"><span>\\(\\displaystyle \\frac{350\\ \\text{µs} \\times \\frac{1000\\ \\text{ns}}{1\\ \\text{µs}}}{350\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = \\mathbf{1000} \\)</span></div>
The timer fires 1,000 times too early.</li>
<li><strong>Line 2.</strong> The code names <code>Micros</code>, so the argument already carries its unit. One implicit conversion, <code>Nanos(Micros)</code>, remains, and it multiplies: 350 µs × 1,000 ns/µs = <strong>350,000 ns</strong>. This is the only line that is right.</li>
<li><strong>Lines 3 and 4.</strong> Both call <code>Nanos(std::int64_t)</code> and hold <strong>350 ns</strong>. Line 3 is copy-initialization, with the same conversion as line 1, and line 4 is direct-initialization.</li>
<li><strong>With explicit.</strong> An <code>explicit</code> constructor isn't a candidate in copy-initialization, only where the code names the type.
<ul><li><strong>Line 1 fails to compile.</strong> <code>Nanos(std::int64_t)</code> no longer takes part, and the route through <code>Micros</code> would need two user-defined conversions, the first of which is now explicit as well. GCC says "could not convert 'cfg'".</li><li>Line 2 still compiles. <code>Micros(cfg)</code> is direct-initialization, and <code>Nanos(Micros)</code> is still implicit.</li><li><strong>Line 3 fails to compile</strong>, for the same reason as line 1.</li><li>Line 4 still compiles and is still wrong for a µs value. <code>explicit</code> makes the author write the unit down, but it can't check that the unit is true.</li></ul></li>
<li><strong>Why leave <code>Nanos(Micros)</code> implicit.</strong> That conversion loses nothing and can't be misread, since both sides carry their unit. A bare integer has no unit, so turning it into a duration should always be spelled out. <code>std::chrono</code> makes the same two choices: its constructor from a number is <code>explicit</code>, and µs to ns converts implicitly.</li>
</ol>`
      }
    ],
    interview: [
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
      }
    ]
  }
}
]);
