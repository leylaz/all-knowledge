/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Initialization Forms: default, value and zero initialization, parentheses versus braces, narrowing, the vexing parse, initializer_list, explicit.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-init-forms",
  region: "cpph",
  title: "Initialization Forms",
  sections: [{ id: "valinit", label: "Default, Value and Zero Initialization" }, { id: "direct", label: "Parentheses Convert Arguments Silently" }, { id: "narrow", label: "Braces Reject Narrowing Conversions" }, { id: "vexing", label: "The Most Vexing Parse" }, { id: "ilist", label: "How Braces Pick an initializer_list Constructor" }, { id: "explicit", label: "Converting Constructors and explicit" }],
  body: `
<p>C++ has several spellings for giving an object its first value, among them <code>T t;</code>, <code>T t{};</code>, <code>T t(x);</code>, <code>T t{x};</code> and <code>T t = x;</code>, and they don't all mean the same thing. This page works out what each one does: whether the bytes are zeroed or left as they were, which conversions each one allows, when a declaration parses as a function, when braces pick an <code>initializer_list</code> constructor, and which constructors may convert implicitly. It refers to the construction steps of <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a> by number. The next page, <a href="#/cpp-copies">Copies, Moves and Elision</a>, covers initializing an object from another object.</p>

<h3 id="sec-valinit">Default, Value and Zero Initialization</h3>
<p>C has one rule for a variable with no initializer: a local holds whatever bytes were in its stack slot, and a global or <code>static</code> is zero. C++ keeps both halves, but a class type adds a question C never had. When you write <code>T t{}</code> for a class whose constructor leaves a member out of its list, is that member zero or garbage? The answer depends on how the class declares its default constructor, not on what the constructor does, and getting it wrong costs in one of two directions. Either a struct you believed was zeroed carries stale fields into a calculation, or a hot path you believed was free pays for a zero-fill.</p>
<p>The language has three kinds of initialization for this, and each of the three spellings below picks one:</p>
<ul>
<li><strong>Default-initialization</strong> is what <code>T t;</code> does, and what <a href="#/cpp-member-init/init">step 3</a> does to every member the list leaves out. It calls the default constructor, and for a scalar it does nothing at all, so the bytes stay as they were.</li>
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
<p><code>order_id_</code> keeps the fill. <code>fills_</code> is a valid empty vector even though <code>Entry</code>'s constructor never mentions it, because step 3 ran <code>std::vector&lt;int&gt;()</code>, which in libstdc++ sets its three pointers to null and allocates nothing (the cost counted in <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>). The standard promises less than that: a default-constructed vector has <code>size() == 0</code>, and since C++17 its default constructor is <code>noexcept</code>. Three null pointers and no allocation is how libstdc++ meets that promise, not part of it.</p>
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
<p>The deciding word is user-provided: a constructor the user declared that is not defaulted or deleted <em>on its first declaration</em>. <code>InClass() = default;</code> inside the class is not user-provided, because the compiler sees at the declaration that the body is its own. <code>OutClass();</code> in the class with <code>OutClass::OutClass() = default;</code> in a .cpp file is user-provided, even though it generates the same empty body. The reason is what a caller can see. A translation unit that includes the header sees only the declaration, a promise of a body somewhere else that could do anything, so the compiler there can't decide to zero-fill on the strength of a body it has never read. The rule therefore keys on the first declaration, the one every caller sees. Four classes that differ only in that declaration show the effect, each constructed three ways in 0xAB-filled storage as in <a href="#/cpp-member-order/listorder">Declaration Order Decides When, the List Decides How</a>:</p>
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
<p><code>WithStr</code> shows the two halves of value-initialization in order. The whole object is zeroed, then the implicit default constructor runs <code>std::string()</code>, which overwrites the pointer field with the address of the string's own inline buffer (<a href="#/cpp-containers/sso">Short Strings</a>). Zeroing <code>seq</code> was the point, and zeroing the string's fields first is redundant work GCC doesn't remove. <code>Book</code> shows the cost scaling with size: the braces cost a 4 KB fill on every construction, and <code>new (p) Book;</code> costs nothing. So the choice follows from how the object is used. A buffer the next instruction overwrites in full should be default-initialized, and a struct that is read before every field is written should be value-initialized or given default member initializers (<a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>), which make the zero independent of how the caller spells the construction.</p>
<p>One warning about reproducing the table above: build it at <code>-O2</code> and the <code>OutClass</code> and <code>Empty</code> rows print 0 instead of 0xAB. The memory wasn't zeroed. GCC's <code>-flifetime-dse</code> optimization, on by default when optimizing, treats an object's bytes as indeterminate from the moment its constructor starts, so the <code>memset</code> right before the placement new is a dead store, and GCC deletes it. The stack happened to hold zeros. Building with <code>-fno-lifetime-dse</code> brings the 0xAB rows back. It is the same lesson as at the end of <a href="#/cpp-member-order/listorder">Declaration Order Decides When, the List Decides How</a>: reading an indeterminate value is undefined behavior, and the optimizer is entitled to make it print anything. To check a class yourself, compile a function that does <code>new (p) T{}</code> at <code>-O2 -S</code> and look for zeroing stores or a <code>memset</code> call. The trait <code>std::is_trivially_default_constructible_v&lt;T&gt;</code> doesn't settle it: it is false for any user-provided default constructor, but also for <code>WithStr</code>, whose braces still zero the whole object, because a member with its own constructor makes the implicit constructor non-trivial without making it user-provided.</p>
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
<p><code>Order a{id, id}</code> is rejected on its second argument only, since <code>id</code> into the <code>uint64_t</code> slot is an exact match. GCC's handling is the trap. It follows the standard for constants and turns each constant case above (<code>int{2.0}</code>, <code>float{16777217}</code>, <code>float{1e300}</code>, <code>unsigned char{256}</code>, <code>unsigned{-1}</code>) into an error. A runtime source, though, gets only a warning, and the conversion then happens exactly as it would in parentheses. Clang 21 errors on all of them. So code that builds with GCC can fail with Clang. Adding <code>-Werror=narrowing</code> or <code>-pedantic-errors</code> makes GCC agree ("error: narrowing conversion of ‘id’ ..."). Clang's fix-it note suggests <code>static_cast&lt;int64_t&gt;( )</code>, which is the right change when the conversion is intended. The same check applies inside a default member initializer's braces (<a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>) and to every element of an initializer_list, where it has a nastier consequence, shown below.</p>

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
<p>Braces end the ambiguity because no declarator can begin with <code>{</code>, so a braced initializer can only start an object definition. <code>Timer t{};</code> and <code>Ring r{Buffer{}};</code> both construct objects, and so does <code>Ring r((Buffer()));</code>, since a parameter declaration can't begin with a parenthesis either. The braces aren't a pure spelling change: <code>Timer t{}</code> value-initializes and <code>Timer t;</code> default-initializes, which by the previous section differ for a class whose default constructor isn't user-provided. The same ambiguity inside a class body is why a default member initializer can't use parentheses at all (<a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>). To catch both forms, build with <code>-Wall</code> (GCC's <code>-Wvexing-parse</code> is on by default and <code>-Wparentheses</code> is in <code>-Wall</code>) and treat the warnings as errors.</p>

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
<p>No copy constructor runs under C++20, even with elision turned off, because there is no longer a temporary to copy from. <code>-fno-elide-constructors</code> only shows what the C++14 rules would have permitted. <code>Price</code> declares a copy constructor and a destructor, so it isn't trivially copyable, and the Itanium ABI passes it by invisible reference (<a href="#/cpp-copies/rvo">Returning Objects</a> covers the same rule for return values). The caller builds the parameter in its own frame, passes its address, and destroys it once the call's full expression ends, which is why the first <code>~Price()</code> comes right after <code>submit</code> returns.</p>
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
<p>The second error shows what <code>explicit</code> keys on. <code>Px p = px;</code> is copy-initialization, the form used for function arguments and return values, and an explicit constructor isn't a candidate there. <code>Px p{px}</code> and <code>Px p(px)</code> are direct-initialization, which can call it. The same keyword works on conversion functions, where it matters most for <code>operator bool</code>. An <code>explicit operator bool() const</code> on a handle still works in <code>if (h)</code>, <code>!h</code> and <code>h &amp;&amp; ...</code>, which the language calls contextual conversions, but <code>int n = h;</code> fails with "cannot convert ‘Handle’ to ‘int’ in initialization", where a plain <code>operator bool</code> would have converted <code>h</code> to 0 or 1 and kept going. <code>Buffer</code> and <code>Session(int)</code> on <a href="#/cpp-member-init">Member Initializer Lists</a> and <code>Ring</code> in <a href="#/cpp-init-forms/vexing">The Most Vexing Parse</a> mark their one-argument constructors <code>explicit</code> for this reason: a buffer size, a sequence number and a buffer are not interchangeable with what they are built from, so the conversion should be written where it happens. Leave a constructor implicit only when the two types really are the same value in different forms, as with <code>std::string</code> from a literal. clang-tidy's <code>google-explicit-constructor</code> check flags the rest.</p>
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

<p class="refs">References: ISO C++20 [dcl.init] (default, value and zero initialization), [dcl.fct.def.default] (user-provided), [dcl.ambig.res] (the vexing parse), [dcl.init.list] and [over.match.list] (initializer_list, and explicit constructors in copy-list-initialization), [stmt.ranged] (range-based for), [class.conv.ctor] (explicit), [over.match.class.deduct] (class template argument deduction) · P2795R5, Erroneous behaviour for uninitialized reads (C++26) · P2752R3, Static storage for braced initializers · P1957R2, Converting from T* to bool should be considered narrowing · GCC 15 manual (-Wnarrowing, -flifetime-dse) · libstdc++ 15 initializer_list header · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and with -std=c++20 on Clang 21.1.8 · timings on an i7-8565U under WSL2</p>
`,
  practice: {
    guided: [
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
      }
    ]
  }
}
]);
