/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Parentheses, Narrowing and the Vexing Parse: direct initialization, narrowing in braces, the most vexing parse.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-parens",
  region: "cpph",
  title: "Parentheses, Narrowing and the Vexing Parse",
  sections: [
    { id: "direct", label: "Parentheses Convert Arguments Silently" },
    { id: "narrow", label: "Braces Reject Narrowing Conversions" },
    { id: "vexing", label: "The Most Vexing Parse" }
  ],
  body: `
<p><code>T t(x);</code> and <code>T t{x};</code> usually call the same constructor. This page covers the two places where they differ: parentheses convert the arguments the way C does, silently, while braces reject a conversion that could lose information, and a declaration written with parentheses can turn out to declare a function instead of an object. When a class also has an <code>initializer_list</code> constructor the two differ again, which is the subject of the next page, <a href="#/cpp-braces">Braces and Initializer Lists</a>.</p>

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
<p>The conversion that dropped the 0.7 is legal because C allowed it, and parentheses had to keep C's rules. Braces arrived in C++11 with no old code using them, so they got a stricter rule. <code>Order a{7, 10050};</code> picks the same constructor by the same overload rules as the parentheses (unless the class has an initializer_list constructor, covered on <a href="#/cpp-braces/ilist">the next page</a>) and emits the same code. But a <em>narrowing</em> conversion of any element is ill-formed. The check is entirely at compile time, so it costs nothing on the machine. [dcl.init.list] defines narrowing as five cases:</p>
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
<p><code>Order a{id, id}</code> is rejected on its second argument only, since <code>id</code> into the <code>uint64_t</code> slot is an exact match. GCC's handling is the trap. It follows the standard for constants and turns each constant case above (<code>int{2.0}</code>, <code>float{16777217}</code>, <code>float{1e300}</code>, <code>unsigned char{256}</code>, <code>unsigned{-1}</code>) into an error. A runtime source, though, gets only a warning, and the conversion then happens exactly as it would in parentheses. Clang 21 errors on all of them. So code that builds with GCC can fail with Clang. Adding <code>-Werror=narrowing</code> or <code>-pedantic-errors</code> makes GCC agree ("error: narrowing conversion of ‘id’ ..."). Clang's fix-it note suggests <code>static_cast&lt;int64_t&gt;( )</code>, which is the right change when the conversion is intended. The same check applies inside a default member initializer's braces (<a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>) and to every element of an initializer_list, where it has a nastier consequence, shown on <a href="#/cpp-braces/ilist">the next page</a>.</p>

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
<p>Braces end the ambiguity because no declarator can begin with <code>{</code>, so a braced initializer can only start an object definition. <code>Timer t{};</code> and <code>Ring r{Buffer{}};</code> both construct objects, and so does <code>Ring r((Buffer()));</code>, since a parameter declaration can't begin with a parenthesis either. The braces aren't a pure spelling change: <code>Timer t{}</code> value-initializes and <code>Timer t;</code> default-initializes, which differ (<a href="#/cpp-init-forms/valinit">Default, Value and Zero Initialization</a>) for a class whose default constructor isn't user-provided. The same ambiguity inside a class body is why a default member initializer can't use parentheses at all (<a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>). To catch both forms, build with <code>-Wall</code> (GCC's <code>-Wvexing-parse</code> is on by default and <code>-Wparentheses</code> is in <code>-Wall</code>) and treat the warnings as errors.</p>

<p class="refs">References: ISO C++20 [dcl.init] (direct initialization), [dcl.init.list] (narrowing), [dcl.ambig.res] (the vexing parse) · P1957R2, Converting from T* to bool should be considered narrowing · GCC 15 manual (-Wnarrowing) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and with -std=c++20 on Clang 21.1.8</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A cache model takes its geometry through one constructor, and five call sites pass it slightly wrong values. For each line, does GCC compile it, does Clang, and what do the three fields hold?</p><pre><code>struct CacheCfg {
    CacheCfg(std::uint32_t kib, std::uint32_t ways, std::uint32_t cycles)
        : kib_(kib), ways_(ways), cycles_(cycles) {}
    std::uint32_t kib_, ways_, cycles_;
};
void build(double lat) {
    CacheCfg a(48, 12, 4.6);       <span class="cm">// 1</span>
    CacheCfg b{48, 12, 4.6};       <span class="cm">// 2</span>
    CacheCfg c(2048, -1, 14);      <span class="cm">// 3</span>
    CacheCfg d{2048, 16, lat};     <span class="cm">// 4</span>
    CacheCfg e();                  <span class="cm">// 5</span>
}</code></pre><p>Given:</p><ul><li><code>build</code> is called with <code>lat</code> = 14.7 cycles, a measured average</li><li>GCC 15.2 and Clang 21, both with <code>-std=c++20</code> and default warnings, no <code>-Werror</code></li><li><code>uint32_t</code> holds 0 to 2<sup>32</sup> − 1, and converting an out-of-range integer to it keeps the value modulo 2<sup>32</sup></li><li>Treat each line on its own, as if the others weren't there</li></ul>`,
        a: `<ol class="steps">
<li><strong>Line 1: parentheses allow every implicit conversion.</strong> The call works like a function call, and <code>double</code> to <code>uint32_t</code> is a legal conversion that truncates toward zero. Both compilers build it, and the fields are <strong>48, 12, 4</strong>. The 0.6 cycles are gone. Clang warns by default, because the argument is a literal, and GCC says nothing even with <code>-Wall -Wextra</code>.</li>
<li><strong>Line 2: braces reject narrowing.</strong> Floating to integer is always narrowing, and the source is a constant, so <strong>both compilers reject it</strong>. This is the same mistake as line 1 with one character pair changed.</li>
<li><strong>Line 3: a negative constant in parentheses.</strong> <code>int</code> to <code>uint32_t</code> is also an implicit conversion, so both compilers build it. The stored way count is
<div class="math chain"><span>\\(\\displaystyle \\text{ways} = -1 + 2^{32} \\)</span><span>\\(\\displaystyle = \\mathbf{4{,}294{,}967{,}295} \\)</span></div>
and the fields are <strong>2048, 4294967295, 14</strong>. In braces, <code>-1</code> would be a constant that doesn't fit, which is an error in both.</li>
<li><strong>Line 4: narrowing of a run-time value.</strong> The standard makes this ill-formed as well, but the compilers differ. <strong>Clang rejects it.</strong> <strong>GCC only warns</strong> (<code>-Wnarrowing</code>, on by default) and then converts as parentheses would, so the fields are <strong>2048, 16, 14</strong>. Code that builds with GCC fails on the Clang build, and <code>-Werror=narrowing</code> makes GCC agree.</li>
<li><strong>Line 5: a function declaration.</strong> <code>CacheCfg e();</code> can be read as a declaration, so it is one: a function <code>e</code> that takes nothing and returns a <code>CacheCfg</code>. Both compilers accept it, with a vexing-parse warning, and <strong>no object exists</strong>, so there are no fields. That is why it compiles even though <code>CacheCfg</code> has no default constructor. The error comes later, at the first use of <code>e</code> as an object.</li>
<li><strong>What to do with the class.</strong> Call it with braces and build with <code>-Werror=narrowing</code>, so lines 1 to 4 all fail at the call. Line 5 written as <code>CacheCfg e{};</code> fails too, because there is no default constructor to call. If a latency really can be fractional, the bug is the parameter type, not the call.</li>
</ol>`
      }
    ],
    interview: [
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
      }
    ]
  }
}
]);
