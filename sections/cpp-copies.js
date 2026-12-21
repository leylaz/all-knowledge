/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Copies, Moves and Elision: guaranteed elision, implicit copy and move constructors, return slots, value categories and moves.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-copies",
  region: "cpph",
  title: "Copies, Moves and Elision",
  sections: [{ id: "funcnot", label: "Functional Notation: Temporaries and Guaranteed Copy Elision" }, { id: "implgen", label: "What the Implicit Copy and Move Constructors Compile To" }, { id: "rvo", label: "Returning Objects: Return Slots and Elision" }, { id: "moves", label: "Value Categories and What a Move Copies" }],
  body: `
<p>Every copy and every move in C++ is a constructor call, and many of the calls a program seems to make never happen. This page works out which ones do: when the language guarantees that no temporary exists, what the copy and move constructors the compiler writes compile to, how a returned object reaches its caller in registers or through a return slot, and what a move actually does to the bytes. The next page, <a href="#/cpp-lifetime">Object Lifetime and RAII</a>, builds on it to explain why classes that own memory need the special member functions.</p>

<h3 id="sec-funcnot">Functional Notation: Temporaries and Guaranteed Copy Elision</h3>
<p><code>T a = T(5);</code> reads as two objects: an unnamed <code>T</code> built from 5, and then <code>a</code> copied from it. Until C++14 that was the official meaning, and only the compiler's freedom to skip the copy kept it cheap. The difference matters in two ways. For a type that owns a heap buffer, the copy is an allocation, a <code>memcpy</code> and a free. For a type that can't be copied at all, such as <code>std::mutex</code>, the line wouldn't compile. C++17 fixed both by changing what the expression means, so the second object never exists, rather than by promising a better optimizer.</p>
<p><code>T(5)</code> is <em>functional notation</em>: a type name followed by arguments in parentheses. It calls the same constructor as <code>T t(5)</code>, but the object it makes has no name. Written as a statement on its own, it creates a <em>temporary</em>, and a temporary is destroyed at the end of the full-expression that created it, which is the semicolon (<a href="#/cpp-objects/life">Where Constructors and Destructors Run</a>). So <code>Tracer(1);</code> prints the constructor and then the destructor before the next statement runs. That is the bug in a scope guard written as a temporary: <code>std::lock_guard&lt;std::mutex&gt;{m}; ++counter;</code> compiles at <code>-O2</code> to <code>pthread_mutex_lock</code>, <code>pthread_mutex_unlock</code>, and only then the increment, outside the lock. GCC 15 warns about it, because libstdc++ marks that constructor <code>[[nodiscard]]</code> (<code>-Wunused-result</code>, on by default).</p>
<p>The C++17 change is in the value category. <code>T(5)</code> is a prvalue (<a href="#/cpp-copies/moves">Value Categories</a>), and since C++17 a prvalue is not an object. It is a recipe for initializing one, and it becomes a real object, a step the standard calls <em>temporary materialization</em>, only when the program needs something with an address: when it is bound to a reference, when one of its members is accessed, or when it is discarded, as in <code>Tracer(1);</code>. When the recipe initializes an object of the same type, it runs directly in that object's storage. <code>Tracer a = Tracer(5);</code> calls <code>Tracer(int)</code> once, with <code>this = &amp;a</code>. No temporary exists and no copy constructor is called. Nesting changes nothing: <code>Tracer(Tracer(3))</code> is a prvalue of type <code>Tracer</code> initialized from another prvalue of the same type, so the rule applies again at each layer, and <code>Tracer a = Tracer(Tracer(Tracer(3)));</code> still compiles to one constructor call on <code>a</code>.</p>
<p>This is a language rule, not an optimization. It holds at <code>-O0</code>, and <code>-fno-elide-constructors</code> can't turn it off, because there is no copy left to elide. The flag still matters for the cases that remain optional, such as NRVO (<a href="#/cpp-copies/rvo">Returning Objects</a>), and under C++14, where it shows what the language meant before the change. Without the flag, GCC skips the copies under C++14 too, even at <code>-O0</code>, so the plain C++14 build prints the same lines as C++17. The same program under both rules:</p>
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
<p>For <code>Tracer</code> the saved copy is a 4 B load and store. For a type that owns a heap buffer, each copy that no longer happens is a whole <code>operator new[]</code>, a <code>memcpy</code> of the contents, and the temporary's <code>delete[]</code>. The allocation and free alone cost 9 ns to 31 ns per pair on the machine measured in <a href="#/cpp-heap/new">From new to malloc and Back</a>. The function that would have run is the copy constructor, <code>T(const T&amp; other)</code>. Its parameter is a reference because taking the source by value would need a copy to create the parameter, which would call the copy constructor again, forever. It is <code>const</code> because copying must not change the source, and because only a <code>const T&amp;</code> can bind to a temporary. What the compiler writes when the class doesn't declare one is the next section.</p>

<h3 id="sec-implgen">What the Implicit Copy and Move Constructors Compile To</h3>
<p>A struct with no special members can still be copied and moved, and in C++ every copy and every move is a constructor call. When the class doesn't declare them, the compiler writes them. Their behavior is fixed by the standard: a member-wise copy or move, the bases first and then the members in declaration order, each subobject copied or moved by its own constructor. That is the same order <a href="#/cpp-member-init/init">steps 2 and 3</a> use, for the same reason (<a href="#/cpp-objects/order">The Order of Bases and Members</a>). The rules for when the compiler writes them, and when it stops, are in the table on <a href="#/cpp-lifetime/implicit">What the Compiler Generates</a>. This section is about the code they turn into, because that code decides what a copy costs, whether a move is really a move, and even how an object is passed to a function.</p>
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

<h3 id="sec-moves">Value Categories and What a Move Copies</h3>
<p>Copying a <code>vector</code> means allocating a new buffer and copying every element, because the copy must own its own elements. When the source is about to be destroyed anyway (a temporary, or a local being returned), that work is wasted: the destination could simply take the source's buffer. To do that safely the compiler must know which arguments are about to die, and that is what value categories encode. Every expression has one:</p>
<ul>
<li>An <strong>lvalue</strong> names an object that will still be there after the expression, such as <code>a</code>, <code>v[i]</code> or <code>*p</code>. Stealing from it would surprise whoever uses it next, so it binds to <code>const T&amp;</code> and selects the copy constructor.</li>
<li>A <strong>prvalue</strong> is a value being created, such as <code>f()</code> or <code>Order{"AAPL"}</code>. Nobody else can refer to it, so it binds to <code>T&amp;&amp;</code> and selects the move constructor (or, when it initializes an object of its own type, is elided entirely, as above).</li>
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
<p>Two rules about names trip people up, and both follow from "an lvalue is anything with a name". A named parameter of type <code>Order&amp;&amp;</code> is an lvalue inside the function, because it has a name and can be used again on the next line. Passing it on as <code>submit(o)</code> calls the copy overload, and you need <code>submit(std::move(o))</code> (or <code>std::forward</code> in a template) to keep moving. And <code>std::move</code> on a <code>const</code> object yields <code>const Order&amp;&amp;</code>, which can't bind to <code>Order&amp;&amp;</code>, so overload resolution silently falls back to the copy constructor. Writing move constructors and deciding when the compiler writes them for you is the subject of <a href="#/cpp-lifetime/move">Object Lifetime and RAII</a>.</p>
<p class="refs">References: Itanium C++ ABI (return values, non-trivial for the purposes of calls) · System V x86-64 psABI (classification of aggregates) · ISO C++20 [class.temporary], [class.copy.ctor] (implicit copy and move constructors), [dcl.fct.def.default] (user-provided), [class.copy.elision], [basic.lval] and [conv.rval] (prvalues and temporary materialization) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · Functional Notation and What the Implicit Copy and Move Constructors Compile To also compiled with -std=c++17 -Wall and with -std=c++20 on Clang 21.1.8, and Functional Notation with GCC 15.2 at -std=c++14 and -std=c++17 -O0 (with and without -fno-elide-constructors) · timings on an i7-8565U under WSL2</p>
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
      },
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
        q: `<p>Explain why the first function compiles under <code>-std=c++17</code> but not <code>-std=c++14</code>, and why the second fails under both, in terms of what the compiler does with the return slot.</p><pre><code>std::mutex make_mutex() { return std::mutex(); }
std::mutex make_mutex2() { std::mutex m; return m; }</code></pre><p>Given:</p><ul><li><code>std::mutex</code> has deleted copy and move constructors</li><li>Compiler: GCC 15, Itanium ABI, where a <code>std::mutex</code> is returned through a hidden return-slot pointer</li></ul>`,
        a: `<ul>
<li><strong>The ABI is the same in both standards.</strong> The caller reserves space for the mutex and passes its address in <code>rdi</code>, and in practice compilers have long constructed the result straight into that slot. What changed is what the language requires to exist, not the machine code.</li>
<li><strong>C++14:</strong> <code>return std::mutex();</code> was defined as creating a temporary and then copying or moving it into the result, an operation the compiler was allowed to skip. Skipping is an optimization, so the program still had to be valid without it, which needs an accessible move or copy constructor. Both are deleted, so it fails ("use of deleted function 'std::mutex::mutex(const std::mutex&amp;)'").</li>
<li><strong>C++17:</strong> a prvalue is no longer a temporary object. It is a recipe that initializes whatever object it is finally used for, here the caller's slot. No second object ever exists, so no constructor is needed and the function compiles. The same holds for returning <code>std::atomic&lt;long&gt;(0)</code>.</li>
<li><strong>The named local:</strong> <code>m</code> is an object with its own lifetime. Building it in the slot (NRVO) is still only permitted, not guaranteed, so the language requires a move constructor for the case where the compiler doesn't, and the return fails to compile under both standards. Factories for pinned types must return a prvalue.</li>
</ul>`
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
