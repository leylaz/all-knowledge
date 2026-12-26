/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Default, Value and Zero Initialization: which initializers zero the bytes and which leave them as they were.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-init-forms",
  region: "cpph",
  title: "Default, Value and Zero Initialization",
  sections: [
    { id: "valinit", label: "Default, Value and Zero Initialization" }
  ],
  body: `
<p>C++ has several spellings for giving an object its first value, among them <code>T t;</code>, <code>T t{};</code>, <code>T t(x);</code>, <code>T t{x};</code> and <code>T t = x;</code>, and they don't all mean the same thing. This page and the next three work out what each one does. This one covers the spellings with no value in them: whether the bytes are zeroed or left as they were, and what the zeroing costs. It refers to the construction steps of <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a> by number. The next page, <a href="#/cpp-parens">Parentheses, Narrowing and the Vexing Parse</a>, adds the arguments.</p>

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

<p class="refs">References: ISO C++20 [dcl.init] (default, value and zero initialization), [dcl.fct.def.default] (user-provided) · P2795R5, Erroneous behaviour for uninitialized reads (C++26) · GCC 15 manual (-flifetime-dse) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and with -std=c++20 on Clang 21.1.8 · timings on an i7-8565U under WSL2</p>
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
        q: `<p>A capture process allocates one packet buffer per packet, and a profile shows several percent of its core in <code>memset</code>, though the code never calls it. Which of the five allocation forms below zero the payload, what share of the core does the zeroing take, and what changes if someone gives <code>len</code> a default member initializer, <code>std::uint32_t len = 0;</code>?</p><pre><code>struct Pkt {
    std::uint32_t len;
    std::byte data[2044];
};
auto a = new Pkt;                                  <span class="cm">// 1</span>
auto b = new Pkt();                                <span class="cm">// 2</span>
auto c = new Pkt{};                                <span class="cm">// 3</span>
auto d = std::make_unique&lt;Pkt&gt;();                  <span class="cm">// 4, the form the code uses</span>
auto e = std::make_unique_for_overwrite&lt;Pkt&gt;();    <span class="cm">// 5</span></code></pre><p>Given:</p><ul><li><code>sizeof(Pkt)</code> = 2,048 B</li><li>Rate: 5,000,000 packets/s, one buffer each, on one core</li><li>The zeroing is limited by stores: assume 32 B/cycle into L1-resident memory</li><li>Core clock: 4.5 GHz</li><li>The receive code overwrites <code>len</code> and the payload bytes it uses</li><li>C++20, where <code>make_unique&lt;T&gt;()</code> evaluates <code>new T()</code> and <code>make_unique_for_overwrite&lt;T&gt;()</code> evaluates <code>new T</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>Sort the forms by kind of initialization.</strong> <code>Pkt</code> has no user-provided constructor, so whether its bytes are zeroed depends only on the spelling at the call site.
<ul><li>Form 1 has no initializer, so it default-initializes. The implicit constructor is trivial and does nothing, so every byte stays as malloc left it.</li><li>Form 2 has empty parentheses, so it value-initializes. For a class with no user-provided default constructor, that zeroes the whole object first.</li><li>Form 3 is empty braces on an aggregate. Each member is initialized from an empty list, which zeroes <code>len</code> and all of <code>data</code>.</li><li>Form 4 is <code>new Pkt()</code> inside <code>make_unique</code>, so it zeroes like form 2.</li><li>Form 5 is <code>new Pkt</code>, so it leaves the bytes alone like form 1.</li></ul>
So <strong>forms 2, 3 and 4 zero the payload</strong>, and forms 1 and 5 don't. The <code>memset</code> in the profile is the compiler's code for form 4.</li>
<li><strong>Cost of the zeroing.</strong> Every packet's buffer is filled once before the receive code overwrites it:
<div class="math chain"><span>\\(\\displaystyle c = \\frac{2048\\ \\text{B}}{1\\ \\text{packet}} \\times \\frac{1\\ \\text{cycle}}{32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\frac{64\\ \\text{cycles}}{1\\ \\text{packet}} \\)</span></div>
As a share of the core's cycles in one second:
<div class="math chain"><span>\\(\\displaystyle f = \\frac{5{,}000{,}000\\ \\text{packets} \\times \\frac{64\\ \\text{cycles}}{1\\ \\text{packet}}}{4.5 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{7.1\\%} \\)</span></div>
That is a floor. If the buffers aren't in the L1 data cache, the stores also wait for lines to arrive and push other data out.</li>
<li><strong>The fix.</strong> Use form 5. It keeps the <code>unique_ptr</code> ownership and drops the fill. The receive code must then never read a payload byte it didn't write, since those bytes are indeterminate. Reusing buffers from a pool saves the malloc and free as well.</li>
<li><strong>With <code>len = 0</code> added.</strong> The implicit default constructor now has work to do, storing 0 in <code>len</code>, so it is no longer trivial. It is still not user-provided, though, and that is what decides the zeroing.
<ul><li>Forms 1 and 5 run that constructor: <code>len</code> becomes 0 and <code>data</code> stays indeterminate. The cost is one 4 B store.</li><li>Forms 2 and 4 still zero the whole object first, and then run the constructor.</li><li>Form 3 is still aggregate initialization, since C++14 allows default member initializers in an aggregate. <code>len</code> takes its default and <code>data</code> is zeroed.</li></ul>
So the same three forms zero the payload as before. Only a user-provided constructor, such as <code>Pkt() : len(0) {}</code>, would stop them, because then <code>()</code> and <code>{}</code> just call it. That also makes the class lose its aggregate status, and the choice moves from the call site, where it is visible, into the class.</li>
</ol>`
      }
    ]
  }
}
]);
