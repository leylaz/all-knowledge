/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Constructors and Destructors: what a constructor call compiles to, where the compiler places constructor and destructor calls, the order of bases and members.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-ctor",
  region: "cpph",
  title: "Constructors and Destructors",
  sections: [
    { id: "ctor", label: "A Constructor Fills In Reserved Storage" },
    { id: "life", label: "Where Constructors and Destructors Run" },
    { id: "order", label: "The Order of Bases and Members" }
  ],
  body: `
<p>A constructor is a function the compiler calls for you, and a destructor is one it calls without being asked. This page covers what a constructor call does to storage that already exists, where the compiler plants constructor and destructor calls, including for temporaries, and in what order the parts of an object are built and destroyed. It builds on the hidden <code>this</code> pointer from <a href="#/cpp-objects/this">Member Functions Take a Hidden Pointer</a>. The next page, <a href="#/cpp-member-init">Member Initializer Lists</a>, looks inside a constructor at how each member gets its first value.</p>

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
    explicit Tag(const char* s) : n(s) { std::printf("  build %s\\n", n); }
    ~Tag() { std::printf("  destroy %s\\n", n); }
};
{ Tag("temp"), std::printf("  same full expression\\n"); std::printf("  next statement\\n"); }
{ const Tag&amp; r = Tag("extended"); std::printf("  using %s\\n", r.n); }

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
<p>The string is 22 characters, longer than the 15 that fit inline in a libstdc++ <code>std::string</code> (on <a href="#/cpp-containers/sso">Vectors, Strings and Arrays in Memory</a>), so its characters were in a 23 B heap block that the temporary's destructor freed. With a short string the bytes would live inside the dead temporary on the stack, and the bug would usually go unnoticed.</p>

<h3 id="sec-order">The Order of Bases and Members</h3>
<p>A class is built from parts, and the parts depend on each other. A derived class's constructor body may call base class functions, and a member may be initialized from an earlier member (<code>lsq{rob.size()}</code>). So every part must be fully constructed before anything that might use it, which fixes the order: base classes first, in the order they are listed in the class head, then members in the order they are declared, then the constructor body. Destruction must mirror it. The destructor body runs first, while every member and base is still alive and usable. Then members are destroyed in reverse declaration order, so each member's destructor still has every member declared before it, which it may have been built from. Bases go last, in reverse, since the derived parts were built on top of them. It is the same discipline as a stack: the last thing built depends on everything under it, so it is the first to go.</p>
<pre><code>struct Stats  { Tag t{"Stats base"};  };
struct Logger { Tag t{"Logger base"}; };
struct Core : Stats, Logger {
    Tag rob{"member rob"};
    Tag lsq{"member lsq"};
    Core()  { std::printf("  Core body\\n"); }
    ~Core() { std::printf("  ~Core body\\n"); }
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
<p>The base and member steps are code the compiler writes into your constructor ahead of its body, and into your destructor after its body. They are there even for <code>Core() {}</code>, because the braces supply only the body. The reverse order matters as soon as one member uses another. A feed handler whose order book keeps a pointer to its sequence tracker, and logs the last sequence number in its destructor, is correct only because the tracker is declared first and therefore destroyed after the book. It is the same LIFO discipline as C's chain of <code>goto</code> cleanup labels, written once by the compiler. With single inheritance (<code>class D : public B</code>) the base subobject sits at offset 0, so converting a <code>D*</code> to a <code>B*</code> is free: the address doesn't change (multiple inheritance needs an adjustment, on <a href="#/cpp-dispatch/multiple">Virtual Functions and Vtables</a>). A <code>protected</code> member is reachable from derived classes but not from outside code.</p>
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
<p>The order is the declaration order even if a constructor's member initializer list names the members in a different order. The reason is that a class can have many constructors but only one destructor, and the destructor must undo construction in exactly the reverse order whichever constructor ran. If each constructor could choose its own order, the destructor would need to know which one built the object. GCC warns with <code>-Wreorder</code> (in <code>-Wall</code>) when the initializer list is written out of order, since the list reads as if it ran in that order when it doesn't. What goes wrong when one member's initializer reads another is traced in <a href="#/cpp-member-order/listorder">Declaration Order Decides When, the List Decides How</a>.</p>
<p>The same bookkeeping handles a constructor that throws. If <code>lsq</code>'s constructor throws, the object never existed, so <code>~Core</code>'s body does not run. The compiler instead destroys exactly the parts already built, <code>rob</code>, then the <code>Logger</code> and <code>Stats</code> bases, in reverse order. This is why a class that acquires two resources in its constructor body leaks the first if the second throws, and why each resource should be its own member with its own destructor, which <a href="#/cpp-lifetime/unwind">Object Lifetime and RAII</a> develops.</p>

<p class="refs">References: Itanium C++ ABI (mangling, constructor and destructor variants) · Lippman, Inside the C++ Object Model (constructor and destructor placement) · ISO C++20 [class.temporary], [class.base.init], [intro.object] (implicit object creation) · P0593R6, Implicit creation of objects for low-level object manipulation · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trading engine is built from a base class and three members. One member's constructor throws during startup. What does the program print, and why does <code>~Engine</code>'s body never run?</p><pre><code>struct Tag {
    const char* n;
    Tag(const char* s, bool fail = false) : n(s) {
        if (fail) { std::printf("throw in %s\\n", n); throw std::runtime_error(n); }
        std::printf("build %s\\n", n);
    }
    ~Tag() { std::printf("destroy %s\\n", n); }
};
struct Feed   { Tag t{"Feed"}; };
struct Engine : Feed {
    Tag book{"book"};
    Tag risk{"risk", true};
    Tag log{"log"};
    Engine()  { std::printf("Engine body\\n"); }
    ~Engine() { std::printf("~Engine body\\n"); }
};
int main() {
    try { Engine e; } catch (const std::exception&amp; ex) { std::printf("caught %s\\n", ex.what()); }
}</code></pre><p>Given:</p><ul><li>The risk check's connection fails, modelled by <code>risk</code>'s constructor throwing</li><li>Standard C++20 rules, GCC 15</li></ul>`,
        a: `<ol class="steps">
<li><strong>Base first.</strong> Construction starts with the base class <code>Feed</code>, whose only member prints <code>build Feed</code>.</li>
<li><strong>Members in declaration order.</strong> <code>book</code> prints <code>build book</code>. <code>risk</code> prints <code>throw in risk</code> and throws before its own constructor finishes, so <code>risk</code> never becomes an object, and <code>log</code> is never started.</li>
<li><strong>Undo what was built.</strong> The compiler's cleanup code for the <code>Engine</code> constructor destroys only the completed parts, in reverse: <code>destroy book</code>, then the base, <code>destroy Feed</code>.</li>
<li><strong>No destructor body.</strong> <code>Engine</code>'s lifetime would have begun only when its constructor completed. It didn't, so there is no <code>Engine</code> to destroy, and <code>~Engine body</code> is not printed. Running it would be wrong anyway, since it could touch <code>risk</code> and <code>log</code>, which don't exist.</li>
<li><strong>The handler.</strong> The exception reaches <code>main</code>'s <code>catch</code>, which prints <code>caught risk</code>. The full output is <code>build Feed</code>, <code>build book</code>, <code>throw in risk</code>, <code>destroy book</code>, <code>destroy Feed</code>, <code>caught risk</code>. The design lesson: a resource acquired in <code>Engine()</code>'s body would leak if a later step threw, so each resource belongs in its own member whose destructor releases it.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A pre-trade risk check sums the resting bid quantity in a fresh book snapshot, and its AddressSanitizer build stops on the loop line with <code>stack-use-after-scope</code>. Which object is dead when the loop reads it, why does iterating over <code>snapshot(f).bids_</code> instead of <code>snapshot(f).bids()</code> run cleanly, and how would you fix the function? What does building with <code>-std=c++23</code> change?</p><pre><code>struct Level { std::int64_t px; std::int64_t qty; };
struct Book {
    std::vector&lt;Level&gt; bids_;
    const std::vector&lt;Level&gt;&amp; bids() const { return bids_; }
};
Book snapshot(const Feed&amp; f);          <span class="cm">// defined in another translation unit</span>

std::int64_t resting_bid_qty(const Feed&amp; f) {
    std::int64_t sum = 0;
    for (const Level&amp; l : snapshot(f).bids()) sum += l.qty;
    return sum;
}</code></pre><p>Given:</p><ul><li><code>snapshot</code> returns the <code>Book</code> by value</li><li>A range-based <code>for</code> is defined as <code>auto&amp;&amp; __range = </code><em>range-initializer</em><code>;</code> followed by a loop from <code>__range.begin()</code> to <code>__range.end()</code></li><li>Build: GCC 15.2, <code>-std=c++20 -O2 -Wall -fsanitize=address,undefined</code>, x86-64 Linux</li></ul>`,
        a: `<ol class="steps">
<li><strong>What the loop line declares.</strong> Substituting into the definition, the loop's first statement is <code>auto&amp;&amp; __range = snapshot(f).bids();</code>. <code>snapshot(f)</code> is a value being created, and calling <code>bids()</code> on it needs a real object with an address, so the compiler builds a temporary <code>Book</code> in <code>resting_bid_qty</code>'s frame. That slot is where <code>snapshot</code> constructs its result, since a <code>Book</code> owns a vector and is returned through a hidden pointer. <code>bids()</code> returns a reference to that temporary's <code>bids_</code>, and <code>__range</code> binds to it.</li>
<li><strong>When the temporary dies.</strong> A temporary lives until the end of the full-expression that created it (<a href="#/cpp-ctor/life">Where Constructors and Destructors Run</a>), here the semicolon of the <code>__range</code> declaration. The exception, lifetime extension, applies only when a reference binds to the temporary or one of its members directly. <code>__range</code> is bound to whatever <code>bids()</code> returned, and the language doesn't look inside a function to see that its result points into the temporary. So <code>~Book</code> runs before the first iteration. It frees the vector's buffer, and the <code>Book</code>'s stack slot goes out of scope.</li>
<li><strong>What ASan catches.</strong> The loop then calls <code>__range.begin()</code>, which loads the vector's start pointer from the dead <code>Book</code>'s stack slot. ASan poisons a temporary's slot when its scope ends, so that first 8 B read is reported as <code>stack-use-after-scope</code> on the loop line, before the freed heap buffer is even touched. Without ASan the code tends to appear to work, because the stale stack bytes still hold the old pointers and the loop reads a freed heap block, which is how this bug survives testing. GCC 15 at <code>-O2 -Wall</code> without the sanitizers warns "using a dangling pointer to an unnamed temporary".</li>
<li><strong>Why <code>.bids_</code> runs cleanly.</strong> <code>auto&amp;&amp; __range = snapshot(f).bids_;</code> accesses a member of the temporary directly, so the reference is bound to a subobject of it. That is the case lifetime extension covers: the whole <code>Book</code> lives as long as <code>__range</code>, which is the whole loop. The bytes are the same in both versions. The only difference is whether the language can see that the reference points into the temporary.</li>
<li><strong>The fix.</strong> Give the snapshot a name, either <code>const Book b = snapshot(f);</code> before the loop or, with the C++20 init-statement, <code>for (const Book b = snapshot(f); const Level&amp; l : b.bids())</code>, which also limits <code>b</code> to the loop. Naming it costs no copy: <code>snapshot</code>'s result is built straight into <code>b</code> (<a href="#/cpp-elision/funcnot">Functional Notation: Temporaries and Guaranteed Copy Elision</a>).</li>
<li><strong>What C++23 changes.</strong> P2718R0 extends every temporary created in a range-based <code>for</code>'s range-initializer to the end of the loop. GCC 15 applies it under <code>-std=c++23</code> (and offers it to older modes as <code>-frange-for-ext-temps</code>), and the original function then runs cleanly. The change covers only range-based <code>for</code>: <code>auto&amp;&amp; r = snapshot(f).bids();</code> on its own line still dangles, so naming the snapshot is still the fix to write.</li>
</ol>`
      }
    ]
  }
}
]);
