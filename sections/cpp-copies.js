/* Page of the region C++ Memory and Ownership (cppm), registered with addPages().
   What Copies and Moves Compile To: implicit copy and move constructors, value categories, what a move copies.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppm", [
{
  id: "cpp-copies",
  region: "cppm",
  title: "What Copies and Moves Compile To",
  sections: [
    { id: "implgen", label: "What the Implicit Copy and Move Constructors Compile To" },
    { id: "moves", label: "Value Categories and What a Move Copies" },
    { id: "forward", label: "Forwarding References and std::forward" }
  ],
  body: `
<p>When a copy or a move isn't elided (<a href="#/cpp-elision">Returning Objects and Copy Elision</a>), a constructor runs. This page covers what the copy and move constructors the compiler writes compile to, how an expression's value category picks between them, and what a move actually does to the bytes. The next page, <a href="#/cpp-lifetime">Object Lifetime and RAII</a>, builds on it to explain why classes that own memory need the special member functions.</p>

<h3 id="sec-implgen">What the Implicit Copy and Move Constructors Compile To</h3>
<p>A struct with no special members can still be copied and moved, and in C++ every copy and every move is a constructor call. When the class doesn't declare them, the compiler writes them. Their behavior is fixed by the standard: a member-wise copy or move, the bases first and then the members in declaration order, each subobject copied or moved by its own constructor. That is the same order <a href="#/cpp-member-init/init">steps 2 and 3</a> use, for the same reason (<a href="#/cpp-ctor/order">The Order of Bases and Members</a>). The rules for when the compiler writes them, and when it stops, are in the table on <a href="#/cpp-lifetime/implicit">What the Compiler Generates</a>. This section is about the code they turn into, because that code decides what a copy costs, whether a move is really a move, and even how an object is passed to a function.</p>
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
<p>That is a move: the base and <code>px</code> are copied, each long string's buffer changes owner, and the source is left as a valid empty string, which its destructor will still run on (<a href="#/cpp-copies/moves">Value Categories and What a Move Copies</a>). Now add one line, an empty destructor "for logging", <code>~LoggedOrder() {}</code>, to an otherwise identical class. A user-declared destructor means the compiler doesn't declare a move constructor at all, so <code>std::move(s)</code>, an rvalue of type <code>LoggedOrder</code>, finds only the copy constructor and binds to its <code>const LoggedOrder&amp;</code>. <code>new (d) LoggedOrder(std::move(s))</code> compiles to the same <code>cmp r12, 15</code>, <code>operator new</code> and <code>memcpy</code> sequence as <code>copy_order</code>, with no warning. Members that print their copy and move constructors make the difference visible:</p>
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

<h3 id="sec-moves">Value Categories and What a Move Copies</h3>
<p>Copying a <code>vector</code> means allocating a new buffer and copying every element, because the copy must own its own elements. When the source is about to be destroyed anyway (a temporary, or a local being returned), that work is wasted: the destination could simply take the source's buffer. To do that safely the compiler must know which arguments are about to die, and that is what value categories encode. Every expression has one:</p>
<ul>
<li>An <strong>lvalue</strong> names an object that will still be there after the expression, such as <code>a</code>, <code>v[i]</code> or <code>*p</code>. Stealing from it would surprise whoever uses it next, so it binds to <code>const T&amp;</code> and selects the copy constructor.</li>
<li>A <strong>prvalue</strong> is a value being created, such as <code>f()</code> or <code>Order{"AAPL"}</code>. Nobody else can refer to it, so it binds to <code>T&amp;&amp;</code> and selects the move constructor (or, when it initializes an object of its own type, is elided entirely, as on <a href="#/cpp-elision/funcnot">the previous page</a>).</li>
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
<p>Two rules about names trip people up, and both follow from "an lvalue is anything with a name". A named parameter of type <code>Order&amp;&amp;</code> is an lvalue inside the function, because it has a name and can be used again on the next line. Passing it on as <code>submit(o)</code> calls the copy overload, and you need <code>submit(std::move(o))</code> (or <a href="#/cpp-copies/forward"><code>std::forward</code></a> in a template) to keep moving. And <code>std::move</code> on a <code>const</code> object yields <code>const Order&amp;&amp;</code>, which can't bind to <code>Order&amp;&amp;</code>, so overload resolution silently falls back to the copy constructor. Writing move constructors and deciding when the compiler writes them for you is the subject of <a href="#/cpp-lifetime/move">Object Lifetime and RAII</a>.</p>

<h3 id="sec-forward">Forwarding References and std::forward</h3>
<p>Some functions don't use their arguments at all. <code>std::make_unique</code>, <code>vector::emplace_back</code> and a pool's <code>create</code> only pass them on to a constructor. The caller may hand them a temporary, which is safe to move from, but inside the wrapper the parameter has a name, so it is an lvalue (<a href="#/cpp-copies/moves">the rule above</a>), and the constructor it is passed to copies. For a 32-character <code>std::string</code>, which is past the 15-character inline buffer, that is a needless heap allocation and a copy of the characters. For a <code>std::unique_ptr</code>, which has no copy constructor, it doesn't compile. Wrapping every argument in <code>std::move</code> is no fix: when the caller passes a variable it still needs, the wrapper would move out of it and leave it empty. Writing one overload taking <code>const T&amp;</code> and one taking <code>T&amp;&amp;</code> for each parameter works, but n parameters need 2<sup>n</sup> overloads, one per combination. What the wrapper needs is a single function that remembers, for each argument, whether the caller passed an lvalue or an rvalue, and passes it on the same way. This program compares a wrapper that does that with one that doesn't:</p>
<pre><code>#include &lt;iostream&gt;
#include &lt;string&gt;
#include &lt;utility&gt;

struct Order {
    std::string name;
    Order(const std::string&amp; s) : name(s)            { std::cout &lt;&lt; "copied\\n"; }
    Order(std::string&amp;&amp; s)      : name(std::move(s)) { std::cout &lt;&lt; "moved\\n"; }
};

template &lt;typename Arg&gt;
void without_forward(Arg&amp;&amp; arg) { Order o(arg); }

template &lt;typename Arg&gt;
void with_forward(Arg&amp;&amp; arg) { Order o(std::forward&lt;Arg&gt;(arg)); }

int main() {
    std::string s = "AAPL";

    std::cout &lt;&lt; "1. without, variable:  "; without_forward(s);
    std::cout &lt;&lt; "2. without, temporary: "; without_forward(std::string("MSFT"));
    std::cout &lt;&lt; "3. with, variable:     "; with_forward(s);
    std::cout &lt;&lt; "4. with, temporary:    "; with_forward(std::string("MSFT"));
}</code></pre>
<pre><code><span class="cm">// g++ -std=c++20 -O2 -Wall -Wextra -fsanitize=address,undefined, output</span>
1. without, variable:  copied
2. without, temporary: copied
3. with, variable:     copied
4. with, temporary:    moved</code></pre>
<p>The difference starts with how the parameter's type is chosen. When a function template's parameter is <code>Arg&amp;&amp;</code> and <code>Arg</code> is deduced from the call, deduction has a special case ([temp.deduct.call]): an lvalue argument makes <code>Arg</code> an lvalue reference, <code>std::string&amp;</code>, and a temporary makes it plain <code>std::string</code>. Substituting <code>Arg</code> back into <code>Arg&amp;&amp;</code> gives <code>std::string&amp; &amp;&amp;</code> in the first case. A reference to a reference can't be written by hand, but it can arise through a template parameter, and the collapsing rule ([dcl.ref]) turns it into a single reference: if either of the two is an lvalue reference, the result is an lvalue reference, so <code>std::string&amp; &amp;&amp;</code> becomes <code>std::string&amp;</code>. In the second case the substitution gives <code>std::string&amp;&amp;</code>, which needs no collapsing. Deduction comes first and instantiation second, both at compile time, so the two calls to <code>without_forward</code> instantiate two different functions, <code>without_forward&lt;std::string&amp;&gt;(std::string&amp;)</code> and <code>without_forward&lt;std::string&gt;(std::string&amp;&amp;)</code>, each with its own symbol and its own code.</p>
<p>So the same <code>&amp;&amp;</code> means two different things, depending on whether anything is deduced. In <code>without_forward(Arg&amp;&amp; arg)</code>, <code>Arg</code> is deduced from the argument, so <code>Arg&amp;&amp;</code> is a <em>forwarding reference</em>: deduction and collapsing turn it into whichever kind of reference matches the caller, and it accepts both lvalues and rvalues. In <code>Order(std::string&amp;&amp; s)</code>, the type was fixed when <code>Order</code> was written and nothing is deduced, so it is a plain rvalue reference and accepts only rvalues, which is why a named <code>std::string</code> picks the other constructor. The special case needs exactly the form <code>Arg&amp;&amp;</code> with <code>Arg</code> deduced at that call. <code>const Arg&amp;&amp;</code> is a plain rvalue reference, and so is <code>T&amp;&amp;</code> in a member of a class template, such as <code>vector&lt;T&gt;::push_back(T&amp;&amp;)</code>, because <code>T</code> was fixed when the class was instantiated. Passing a named <code>std::string</code> to either fails to compile with "cannot bind rvalue reference".</p>
<p>The four calls, one instantiation per row. The last two columns are what overload resolution sees when it picks <code>Order</code>'s constructor:</p>
<div class="tbl"><table>
<tr><th>Call</th><th><code>Arg</code> deduced as</th><th>Parameter type after collapsing</th><th>Expression passed to <code>Order</code></th><th><code>Order</code> constructor that runs</th></tr>
<tr><td><code>without_forward(s)</code></td><td><code>std::string&amp;</code></td><td><code>std::string&amp;</code></td><td><code>arg</code>, an lvalue</td><td>copy</td></tr>
<tr><td><code>without_forward(std::string("MSFT"))</code></td><td><code>std::string</code></td><td><code>std::string&amp;&amp;</code></td><td><code>arg</code>, an lvalue because it has a name</td><td>copy</td></tr>
<tr><td><code>with_forward(s)</code></td><td><code>std::string&amp;</code></td><td><code>std::string&amp;</code></td><td><code>std::forward&lt;Arg&gt;(arg)</code>, an lvalue</td><td>copy</td></tr>
<tr><td><code>with_forward(std::string("MSFT"))</code></td><td><code>std::string</code></td><td><code>std::string&amp;&amp;</code></td><td><code>std::forward&lt;Arg&gt;(arg)</code>, an rvalue</td><td>move</td></tr>
</table></div>
<p>Call 2 is the one that surprises people. The parameter's type is <code>std::string&amp;&amp;</code>, an rvalue reference bound to the caller's temporary, but the expression <code>arg</code> is an lvalue. Type and value category describe different things: the type belongs to the variable, and the category belongs to the expression that names it. Overload resolution looks at the expression, so it picks <code>Order(const std::string&amp;)</code>, and a temporary that was safe to steal from gets copied. The information the move needs is still there, in <code>Arg</code>, but nothing uses it. Both facts can be checked at compile time inside the template: <code>static_assert(std::is_same_v&lt;Arg, std::string&gt;)</code> and <code>static_assert(std::is_same_v&lt;decltype(arg), std::string&amp;&amp;&gt;)</code> pass for call 2, and so does <code>static_assert(std::is_lvalue_reference_v&lt;decltype((arg))&gt;)</code>, where the extra parentheses make <code>decltype</code> report the category of the expression rather than the declared type of the variable.</p>
<p>Each part of <code>with_forward</code> has one job. <code>Arg</code> records what the caller passed, a reference type for an lvalue and a plain type for an rvalue. <code>std::forward&lt;Arg&gt;</code> is a cast that restores it. libstdc++ defines it as <code>static_cast&lt;Arg&amp;&amp;&gt;(arg)</code> (<code>bits/move.h</code>), and the same collapsing rule makes that a cast to <code>std::string&amp;</code>, an lvalue, when <code>Arg</code> is <code>std::string&amp;</code>, and a cast to <code>std::string&amp;&amp;</code>, an xvalue, when <code>Arg</code> is <code>std::string</code>. Overload resolution then picks <code>Order</code>'s constructor from that category, as it would have at the call site. The <code>std::move(s)</code> inside <code>Order</code>'s second constructor is a separate step, one level down. <code>s</code> is a named parameter, so it is an lvalue again, and that cast picks which <code>std::string</code> constructor builds <code>name</code>. Without it, <code>Order(std::string&amp;&amp;)</code> would still be chosen, and would then copy into <code>name</code> anyway. So every level that passes a value on needs its own cast: <code>std::forward</code> where the type is deduced, <code>std::move</code> where it is known to be an rvalue. Both casts are resolved at compile time and do no work of their own at run time. A function that only returns <code>std::forward&lt;std::string&gt;(s)</code> compiles to <code>mov rax, rdi</code> and <code>ret</code>, passing the address through, the same as <code>std::move</code>.</p>
<p>A caveat on this example: <code>"AAPL"</code> and <code>"MSFT"</code> fit in <code>std::string</code>'s 15-character inline buffer, so the move in call 4 still copies the characters, as the inline-buffer test in <a href="#/cpp-copies/implgen"><code>move_order</code></a> shows. The output proves which constructor ran, not that it saved anything. The saving comes with longer strings, where the move takes over the heap pointer and the copy would call <code>operator new</code> and copy every character.</p>
<p>Wrappers take any number of arguments, so they combine forwarding references with a parameter pack. In <code>template &lt;class... Args&gt; T* create(Args&amp;&amp;... args)</code>, each argument deduces its own element of <code>Args</code>, and <code>T(std::forward&lt;Args&gt;(args)...)</code> expands the pattern once per argument, so the forward is applied to each argument in turn with its own type. A call that passes a variable and a temporary forwards the first as an lvalue and the second as an rvalue, from one function, which does the job of the 2<sup>n</sup> overloads. <code>std::make_unique</code> and <code>emplace_back</code> are written this way, and so is the object pool's <code>create</code> on <a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a>, which forwards its arguments to placement new in a free slot.</p>

<p class="refs">References: Itanium C++ ABI (non-trivial for the purposes of calls) · System V x86-64 psABI (classification of aggregates) · ISO C++20 [class.copy.ctor] (implicit copy and move constructors), [dcl.fct.def.default] (user-provided), [basic.lval], [temp.deduct.call] (forwarding references), [dcl.ref] (reference collapsing), [forward] · libstdc++ 15 <code>bits/move.h</code> (<code>std::forward</code>) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · What the Implicit Copy and Move Constructors Compile To also compiled with -std=c++17 -Wall and with -std=c++20 on Clang 21.1.8 · Forwarding References and std::forward checked with static_assert and std::is_same_v on the deduced and forwarded types · timings on an i7-8565U under WSL2</p>
`,
  practice: {
    guided: [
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
