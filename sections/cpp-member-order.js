/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Member Order and Default Initializers: declaration order versus list order, default member initializers.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-member-order",
  region: "cpph",
  title: "Member Order and Default Initializers",
  sections: [
    { id: "listorder", label: "Declaration Order Decides When, the List Decides How" },
    { id: "nsdmi", label: "Default Member Initializers" }
  ],
  body: `
<p>The initializer list says how each member is built, but not when. This page covers the two rules that follow: members are always built in declaration order, whatever order the list is written in, and a default member initializer fills in for a member the list leaves out. As on the previous page, "step 3" is the part of a constructor call that builds the members and "step 4" is the body (the numbered list in <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>). The next page, <a href="#/cpp-delegate">Delegating Constructors and Nested Members</a>, applies both rules to constructors that call other constructors.</p>

<h3 id="sec-listorder">Declaration Order Decides When, the List Decides How</h3>
<p>The initializer list reads like a sequence of statements, but it isn't one. Declaration order decides <em>when</em> each member is constructed, and the list only decides <em>how</em>, meaning with which arguments. It helps to think of the list as a lookup table: step 3 walks the member declarations from top to bottom, and for each member looks up its name in the list to find its arguments. The order the entries are written in is never consulted. (Why the language insists on declaration order, one destructor that must undo any constructor, is in <a href="#/cpp-ctor/order">The Order of Bases and Members</a>.)</p>
<p>That model predicts the bug. An initializer that reads another member reads it at the moment its own member is constructed. If the member it reads is declared later, it hasn't been constructed yet, and reading it is undefined behavior: for a scalar it holds whatever bytes were in the storage. A ring buffer for orders shows it. Its <code>Buffer</code> is declared first, and its list sizes the buffer from <code>elem_ * cap_</code>, two members declared after it:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;
#include &lt;cstring&gt;
#include &lt;new&gt;

<span class="cm">// This Buffer only records its size, so a garbage size prints instead of throwing.</span>
struct Buffer {
    explicit Buffer(std::size_t bytes) : bytes_(bytes) {
        std::printf("  Buffer(size_t=%zu) = %#zx\\n", bytes, bytes);
    }
    std::size_t bytes_;
};

class OrderRing {
public:
    OrderRing(std::size_t elem_size, std::size_t capacity)
        : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
        std::printf("  body: elem_=%zu cap_=%zu\\n", elem_, cap_);
    }
private:
    Buffer buf_;          <span class="cm">// declared first, so constructed first</span>
    std::size_t elem_;    <span class="cm">// offset 8</span>
    std::size_t cap_;     <span class="cm">// offset 16</span>
};

int main() {
    alignas(OrderRing) unsigned char storage[sizeof(OrderRing)];
    std::memset(storage, 0xAB, sizeof storage);      <span class="cm">// make "not yet written" visible</span>
    OrderRing* q = new (storage) OrderRing(64, 1024);
    q-&gt;~OrderRing();
}

<span class="cm">// g++ -std=c++17 -Wall orderring.cpp (warnings below), output</span>
  Buffer(size_t=16879089975265584185) = 0xea3e92e73b8fe439
  body: elem_=64 cap_=1024</code></pre>
<p><code>main</code> makes the uninitialized bytes visible on purpose. A plain local OrderRing would read whatever the stack held, which is often zero, and zero times anything is a plausible-looking empty buffer that hides the bug. So the program fills a byte array with <code>0xAB</code> and constructs the object in it with placement new, <code>new (storage) OrderRing(64, 1024)</code>, which runs the constructor on storage that already exists, then ends the lifetime with an explicit destructor call (both are introduced in <a href="#/cpp-ctor/life">Where Constructors and Destructors Run</a>). <code>alignas(OrderRing)</code> gives the array OrderRing's alignment, 8 B here. Without it an <code>unsigned char</code> array only needs 1 B alignment, and constructing an object at an address that isn't a multiple of its alignment is itself undefined behavior.</p>
<p>The printed size is no random number. When <code>buf_</code> is constructed, <code>elem_</code> and <code>cap_</code> each still hold eight <code>0xAB</code> bytes, and their product modulo 2<sup>64</sup> is 0xABABABABABABABAB × 0xABABABABABABABAB mod 2<sup>64</sup> = 0xEA3E92E73B8FE439 = 16879089975265584185, exactly what Buffer received. The body then prints the right values, 64 and 1024, because by step 4 both members have been constructed. That is why stepping through the constructor body in a debugger won't catch this: every member looks correct there, and the damage is already inside <code>buf_</code>. The <code>-O0</code> assembly shows the order directly:</p>
<pre><code><span class="cm">// g++ -std=c++17 -O0 -masm=intel -S, directives trimmed</span>
_ZN9OrderRingC2Emm:                    <span class="cm">// OrderRing::OrderRing(unsigned long, unsigned long)</span>
    push  rbp
    mov   rbp, rsp
    sub   rsp, 32
    mov   QWORD PTR -8[rbp], rdi        <span class="cm">// spill this</span>
    mov   QWORD PTR -16[rbp], rsi       <span class="cm">// spill elem_size</span>
    mov   QWORD PTR -24[rbp], rdx       <span class="cm">// spill capacity</span>
    mov   rax, QWORD PTR -8[rbp]        <span class="cm">// rax = this, Buffer's this (buf_ is at offset 0)</span>
    mov   rdx, QWORD PTR -8[rbp]
    mov   rcx, QWORD PTR 8[rdx]         <span class="cm">// load elem_ from this+8: not written yet</span>
    mov   rdx, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR 16[rdx]        <span class="cm">// load cap_ from this+16: not written yet</span>
    imul  rdx, rcx
    mov   rsi, rdx
    mov   rdi, rax
    call  _ZN6BufferC1Em                <span class="cm">// buf_ constructed first, from garbage</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -16[rbp]
    mov   QWORD PTR 8[rax], rdx         <span class="cm">// elem_ = elem_size, only now</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -24[rbp]
    mov   QWORD PTR 16[rax], rdx        <span class="cm">// cap_ = capacity</span>
    ...                                 <span class="cm">// the body's printf</span>
    leave
    ret</code></pre>
<p>Both compilers warn about this program, and the warnings divide the work:</p>
<pre><code><span class="cm">// g++ -std=c++17 -Wall orderring.cpp (paths trimmed)</span>
orderring.cpp: In constructor ‘OrderRing::OrderRing(std::size_t, std::size_t)’:
orderring.cpp:23:17: warning: ‘OrderRing::cap_’ will be initialized after [-Wreorder]
   23 |     std::size_t cap_;     // offset 16
      |                 ^~~~
orderring.cpp:21:12: warning:   ‘Buffer OrderRing::buf_’ [-Wreorder]
   21 |     Buffer buf_;          // declared first, so constructed first
      |            ^~~~
orderring.cpp:16:5: warning:   when initialized here [-Wreorder]
   16 |     OrderRing(std::size_t elem_size, std::size_t capacity)
      |     ^~~~~~~~~
orderring.cpp:17:50: warning: member ‘OrderRing::elem_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                  ^~~~~
orderring.cpp:17:58: warning: member ‘OrderRing::cap_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                          ^~~~
orderring.cpp: In constructor ‘OrderRing::OrderRing(std::size_t, std::size_t)’:
orderring.cpp:17:50: warning: ‘*this.OrderRing::elem_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                  ^~~~~
orderring.cpp:17:58: warning: ‘*this.OrderRing::cap_’ is used uninitialized [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                          ^~~~

<span class="cm">// clang++-21 -std=c++17 -Wall orderring.cpp (paths trimmed)</span>
orderring.cpp:17:29: warning: field 'cap_' will be initialized after field 'buf_' [-Wreorder-ctor]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |           ~~~~~~~~~~~~~~~~  ^~~~~~~~~~~~~~  ~~~~~~~~~~~~~~~~~~
      |           buf_(elem_ * cap_)elem_(elem_size)cap_(capacity)
orderring.cpp:17:50: warning: field 'elem_' is uninitialized when used here [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                  ^
orderring.cpp:17:58: warning: field 'cap_' is uninitialized when used here [-Wuninitialized]
   17 |         : elem_(elem_size), cap_(capacity), buf_(elem_ * cap_) {
      |                                                          ^
3 warnings generated.</code></pre>
<p>The reorder warning (<code>-Wreorder</code> in GCC, <code>-Wreorder-ctor</code> in Clang, both in <code>-Wall</code>) fires whenever the list's order differs from the declaration order, even when no initializer reads a member. It flags the misleading text, and Clang's fix-it line prints the list rewritten in the order it actually runs. <code>-Wuninitialized</code> catches the actual bad read. GCC reports it twice, once from the front end ("member ... is used uninitialized") and once from its later analysis pass ("*this.OrderRing::elem_"). Many codebases build with <code>-Werror</code>, which turns every warning into an error, so in practice the reorder warning alone fails the build.</p>
<p>There are two fixes, and the second is better. The first is to declare the members in dependency order, <code>elem_</code> and <code>cap_</code> before <code>buf_</code>. It works, but correctness then rests on the declaration order, which sits far from the constructor and which the next person may change to remove padding (<a href="#/cpp-objects/bytes">What a Class Costs in Bytes</a>) without knowing a constructor depends on it. The second is to initialize from the constructor's parameters rather than from other members: <code>buf_(elem_size * capacity)</code> reads nothing that step 3 builds, so it is correct in any declaration order, and RingCore in the next section does exactly that. The rule of thumb that follows is to write the list in declaration order, so it reads the way it runs and the reorder warning stays quiet, and to read parameters rather than members in it.</p>
<p>A sequence ring makes a good check of the model. It keeps its capacity and an index mask, and its constructor derives the capacity from the mask:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;
#include &lt;cstring&gt;
#include &lt;new&gt;

class SeqRing {
public:
    explicit SeqRing(std::size_t capacity) : mask_(capacity - 1), cap_(mask_ + 1) {}
    void dump() const { std::printf("  cap_=%#zx mask_=%#zx\\n", cap_, mask_); }
private:
    std::size_t cap_;     <span class="cm">// declared first, so cap_(mask_ + 1) runs first</span>
    std::size_t mask_;
};

int main() {
    alignas(SeqRing) unsigned char storage[sizeof(SeqRing)];
    std::memset(storage, 0xAB, sizeof storage);
    SeqRing* s = new (storage) SeqRing(4096);
    s-&gt;dump();
    s-&gt;~SeqRing();
}

<span class="cm">// g++ -std=c++17 -Wall seqring.cpp: -Wreorder and -Wuninitialized warnings, no errors. Output:</span>
  cap_=0xabababababababac mask_=0xfff</code></pre>
<p><code>void dump() const</code> is a const member function: the <code>const</code> after the parameter list makes <code>this</code> a <code>const SeqRing*</code>, so <code>dump</code> can read the members but not change them (<a href="#/cpp-objects/this">Member Functions Take a Hidden Pointer</a>). The program compiles, with warnings only, and step 3 runs like this:</p>
<ol>
<li>Step 3 takes the first declared member, <code>cap_</code>, and finds its entry <code>cap_(mask_ + 1)</code>. <code>mask_</code> hasn't been constructed and still holds 0xABABABABABABABAB, so <code>cap_</code> becomes 0xABABABABABABABAC.</li>
<li>It takes <code>mask_</code> and finds <code>mask_(capacity - 1)</code>, which reads the parameter: 4096 − 1 = 4095 = 0xfff.</li>
<li>The empty body runs, and <code>dump()</code> prints one correct member and one garbage member.</li>
</ol>
<p>Garbage is the usual result, but it is not a promise. The read is undefined behavior, so an optimizing compiler may assume it never happens and generate anything, and a different build may print something else or nothing useful at all. The fix reads only the parameter, in declaration order: <code>: cap_(capacity), mask_(capacity - 1)</code>, which prints <code>cap_=0x1000 mask_=0xfff</code> with no warnings.</p>
<p>Taken together, the last four sections come down to four facts. The body can't create members, because step 3 has already default-initialized every member the list leaves out, so assigning there is a second operation and sometimes a wasted allocation. That makes the list mandatory for const members, reference members and members with no default constructor, which have no usable default state. Assigning to a reference writes through it to the referent, so binding happens only in step 3. And step 3 runs in declaration order whatever order the list is written in, so an initializer should read parameters, not other members.</p>

<h3 id="sec-nsdmi">Default Member Initializers</h3>
<p>A class with several constructors has a maintenance problem: a member that should start at 0 has to appear in every constructor's list, and a constructor added later that forgets it leaves the member indeterminate. A <em>default member initializer</em> states the default once, at the declaration: <code>std::size_t orders_ = 0;</code> or <code>Tracer next_seq_{1};</code>. The braces are brace (list) initialization, which here calls <code>Tracer(int)</code> with 1, and which unlike <code>=</code> also rejects narrowing conversions such as a <code>double</code> into an <code>int</code>.</p>
<p>It is not a separate step that runs before or after the list. It plugs into step 3 as a fallback. For each member, in declaration order, step 3 now decides like this:</p>
<ol>
<li>If this constructor's list names the member, the list's arguments are used, and the default member initializer is never executed.</li>
<li>Otherwise, if the member has a default member initializer, it is used.</li>
<li>Otherwise, the member is default-initialized: a scalar is left indeterminate, a class type gets its default constructor, and a class with none (or a const or reference member) is a compile error, as in <a href="#/cpp-member-init/mustinit">Members That Can't Be Assigned in the Body</a>.</li>
</ol>
<p>Only the <code>=</code> and <code>{}</code> forms are allowed inside a class. Parentheses fail, with an error that looks unrelated:</p>
<pre><code>struct Tracer {
    Tracer(int x) : v_(x) {}
    int v_;
};

class Session {
    Tracer next_seq_(1);          <span class="cm">// parentheses are not allowed here</span>
};

int main() { Session s; }

<span class="cm">// g++ -std=c++17 -Wall -c session_paren.cpp (paths trimmed)</span>
session_paren.cpp:7:22: error: expected identifier before numeric constant
    7 |     Tracer next_seq_(1);          // parentheses are not allowed here
      |                      ^
session_paren.cpp:7:22: error: expected ‘,’ or ‘...’ before numeric constant</code></pre>
<p>The parser reads <code>Tracer next_seq_(</code> as the start of a member function declaration, like <code>Tracer next_seq_(int);</code>, because inside a class a name followed by parentheses is a function declarator. So it expects a parameter declaration and finds the number 1. C++11 allowed only <code>=</code> and braces for default member initializers to avoid that ambiguity. The same ambiguity outside a class, where a declaration that looks like it constructs an object declares a function, is known as the most vexing parse and gets its own section later.</p>
<p>A session object with a default constructor and a constructor that sets the starting sequence number shows the fallback at work. <code>Tracer</code> prints its constructor and its <code>operator=</code>, so any double construction would show:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;

struct Tracer {
    Tracer(int x) : v_(x) { std::printf("  Tracer(int=%d)\\n", x); }
    Tracer&amp; operator=(int x) { std::printf("  operator=(int=%d)\\n", x); v_ = x; return *this; }
    int v_;
};

class Session {
public:
    Session() {}                                            <span class="cm">// no list at all</span>
    explicit Session(int start_seq) : next_seq_(start_seq) {}
    void dump(const char* name) const {
        std::printf("  %s: orders_=%zu next_seq_=%d\\n", name, orders_, next_seq_.v_);
    }
private:
    std::size_t orders_ = 0;      <span class="cm">// default member initializer, = form</span>
    Tracer next_seq_{1};          <span class="cm">// default member initializer, {} form</span>
};

int main() {
    std::puts("Session a;");
    Session a;
    std::puts("Session b(500);");
    Session b(500);
    a.dump("a");
    b.dump("b");
}

<span class="cm">// g++ -std=c++17 -Wall session.cpp (no warnings), output</span>
Session a;
  Tracer(int=1)
Session b(500);
  Tracer(int=500)
  a: orders_=0 next_seq_=1
  b: orders_=0 next_seq_=500</code></pre>
<p><code>a</code> uses the default, <code>Tracer(int=1)</code>. <code>b</code> prints only <code>Tracer(int=500)</code>: no <code>Tracer(int=1)</code> followed by an <code>operator=</code>, because rule 1 skips the default entirely when the list names the member. <code>orders_</code> is 0 in both, since neither list names it. The assembly shows how this works:</p>
<details class="ex"><summary>Example: both Session constructors in assembly and in C</summary>
<pre><code><span class="cm">// session_asm.cpp: the same Session, with Tracer's constructor only declared</span>
struct Tracer { Tracer(int x); int v_; };
Session::Session() {}
Session::Session(int start_seq) : next_seq_(start_seq) {}

<span class="cm">// session_asm.c: what it means, written in C</span>
struct Tracer { int v_; };
void Tracer_ctor(struct Tracer* this_, int x);
struct Session { size_t orders_; struct Tracer next_seq_; };
void Session_ctor(struct Session* this_) {                     <span class="cm">/* Session() */</span>
    this_-&gt;orders_ = 0;                                         <span class="cm">/* copied from = 0 */</span>
    Tracer_ctor(&amp;this_-&gt;next_seq_, 1);                          <span class="cm">/* copied from {1} */</span>
}
void Session_ctor_int(struct Session* this_, int start_seq) {  <span class="cm">/* Session(int) */</span>
    this_-&gt;orders_ = 0;                                         <span class="cm">/* copied from = 0 */</span>
    Tracer_ctor(&amp;this_-&gt;next_seq_, start_seq);                  <span class="cm">/* the list wins */</span>
}</code></pre>
<pre><code><span class="cm">// g++ -std=c++17 -O1 -fno-inline -masm=intel -S, directives trimmed.</span>
<span class="cm">// gcc -O1 -fno-inline on the C file emits the same instructions.</span>
_ZN7SessionC2Ev:                       <span class="cm">// Session::Session()</span>
    sub   rsp, 8
    mov   QWORD PTR [rdi], 0            <span class="cm">// orders_ = 0, copied from the default</span>
    add   rdi, 8                        <span class="cm">// Tracer's this = this+8</span>
    mov   esi, 1                        <span class="cm">// the 1 from next_seq_{1}</span>
    call  _ZN6TracerC1Ei@PLT            <span class="cm">// Tracer::Tracer(int)</span>
    add   rsp, 8
    ret
_ZN7SessionC2Ei:                       <span class="cm">// Session::Session(int), start_seq in esi</span>
    sub   rsp, 8
    mov   QWORD PTR [rdi], 0            <span class="cm">// orders_ = 0, still from the default</span>
    add   rdi, 8
    call  _ZN6TracerC1Ei@PLT            <span class="cm">// start_seq is already in esi, no 1 anywhere</span>
    add   rsp, 8
    ret</code></pre>
</details>
<p>The compiler copies each default into every constructor that doesn't override it, as if you had written it in that constructor's list. <code>Session()</code> stores 0 into <code>orders_</code> and passes 1 to Tracer's constructor. <code>Session(int)</code> still stores the 0, but the constant 1 doesn't appear in it at all, because the default for <code>next_seq_</code> is never evaluated there. The cost is zero beyond what the list version would generate, and unlike assignment in the body there is no double construction. The symbols end in the parameter lists, <code>Ev</code> for none and <code>Ei</code> for one <code>int</code>. Since a default only fills in step 3, the ordering rules of the previous section still apply to it: a default runs at its member's place in declaration order, so <code>std::size_t mask_ = cap_ - 1;</code> declared above <code>cap_</code> reads an unconstructed <code>cap_</code>, and GCC's <code>-Wuninitialized</code> reports that <code>cap_</code> "is used uninitialized".</p>
<p>One declaration can introduce several members, and the defaults then need careful reading. In <code>std::size_t elem_, cap_, head_ = 0, tail_ = 0, count_ = 0;</code> each <code>= 0</code> belongs only to the name right before it, exactly as in C's <code>int a, b = 0;</code>, where only <code>b</code> is initialized. So <code>head_</code>, <code>tail_</code> and <code>count_</code> have defaults, and <code>elem_</code> and <code>cap_</code> have none and must come from every constructor's list.</p>
<p>A ring buffer core puts the pieces together. Its size fields come from the list, its indices from the defaults, and its buffer from the parameters. <code>= delete</code> on Buffer's copy operations declares them and makes any use a compile error, which rules out a shallow copy that would free the buffer twice:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdio&gt;
#include &lt;cstring&gt;

struct Buffer {
    explicit Buffer(std::size_t bytes) : data_(new char[bytes]), bytes_(bytes) {}
    ~Buffer() { delete[] data_; }
    Buffer(const Buffer&amp;) = delete;
    Buffer&amp; operator=(const Buffer&amp;) = delete;
    char* data_;
    std::size_t bytes_;
};

class RingCore {
public:
    RingCore(std::size_t elem_size, std::size_t capacity)
        : buf_(elem_size * capacity), elem_(elem_size), cap_(capacity) {}
    bool push(const void* elem) {
        if (count_ == cap_) return false;
        std::memcpy(buf_.data_ + tail_ * elem_, elem, elem_);
        tail_ = (tail_ + 1) % cap_;
        ++count_;
        return true;
    }
    void dump() const {
        std::printf("  bytes=%zu elem_=%zu cap_=%zu head_=%zu tail_=%zu count_=%zu\\n",
                    buf_.bytes_, elem_, cap_, head_, tail_, count_);
    }
private:
    Buffer buf_;
    std::size_t elem_, cap_, head_ = 0, tail_ = 0, count_ = 0;
};

int main() {
    RingCore r(64, 1024);
    r.dump();
    char msg[64] = "order 1";
    r.push(msg);
    r.dump();
}

<span class="cm">// g++ -std=c++17 -Wall ringcore.cpp (no warnings, also clean under -fsanitize=address,undefined), output</span>
  bytes=65536 elem_=64 cap_=1024 head_=0 tail_=0 count_=0
  bytes=65536 elem_=64 cap_=1024 head_=0 tail_=1 count_=1</code></pre>
<p>Step 3 walks the six members in declaration order. <code>buf_</code>, <code>elem_</code> and <code>cap_</code> are in the list, so rule 1 applies, and the list is written in that same order, so there is no reorder warning. <code>head_</code>, <code>tail_</code> and <code>count_</code> are not, so rule 2 gives each its <code>= 0</code>. Now suppose someone deletes <code>elem_(elem_size)</code> from the list. <code>elem_</code> has no default, so rule 3 default-initializes it, and for a <code>std::size_t</code> that means its value is indeterminate. Nothing fails at construction: reading it later, as <code>push</code> does for the offset and the <code>memcpy</code> length, is undefined behavior. <code>buf_(elem_size * capacity)</code> would still be correct, because it reads the parameters, not <code>elem_</code>, which is the payoff of the rule of thumb from the previous section.</p>

<p class="refs">References: ISO C++20 [class.base.init], [class.mem] (default member initializers) · libstdc++ 15 bits/stl_vector.h · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and Clang 21.1.8 for its warnings</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A FIX session object is built from three fields that print when they are built and destroyed. What does the program print, which default member initializers run, and what does GCC warn about?</p><pre><code>struct Field {
    const char* name;
    long v;
    Field(const char* n, long x) : name(n), v(x) { std::printf("  build %s = %ld\\n", n, x); }
    ~Field() { std::printf("  destroy %s\\n", name); }
};
class FixSession {
    Field next_seq_{"next_seq", 1};
    Field resend_ms_;                          <span class="cm">// no default member initializer</span>
    Field heartbeat_s_{"heartbeat_s", 30};
public:
    explicit FixSession(long hb_s)
        : heartbeat_s_("heartbeat_s", hb_s), resend_ms_("resend_ms", 2 * hb_s * 1000) {
        std::puts("  FixSession(long) body");
    }
    FixSession() : FixSession(10) { std::puts("  FixSession() body"); }
};
int main() {
    std::puts("start");
    { FixSession s; }
    std::puts("end");
}</code></pre><p>Given:</p><ul><li>FIX's common default heartbeat interval of 30 s is the default member initializer of <code>heartbeat_s_</code></li><li>The test harness uses a 10 s heartbeat, passed by the default constructor</li><li>The resend timeout is 2 heartbeat intervals, stored in ms</li><li>Build: GCC 15.2, <code>-std=c++20 -O2 -Wall</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>Which constructor does the work.</strong> <code>FixSession s;</code> calls <code>FixSession()</code>, which delegates to <code>FixSession(10)</code>. A delegating constructor's list can't name members (<a href="#/cpp-delegate/delegate">Delegating Constructors</a>), so every member is built by the target, with <code>hb_s</code> = 10 s.</li>
<li><strong>The order is the declaration order.</strong> The target builds <code>next_seq_</code>, <code>resend_ms_</code>, <code>heartbeat_s_</code>, top to bottom in the class, whatever order the list is written in. For each member, step 3 takes the list's initializer if the list names it, else its default member initializer, else default-initializes it.</li>
<li><strong><code>next_seq_</code>.</strong> The list doesn't name it, so its default member initializer runs and prints <code>build next_seq = 1</code>.</li>
<li><strong><code>resend_ms_</code>.</strong> The list names it, and its argument reads the parameter <code>hb_s</code>, not the member <code>heartbeat_s_</code>, which hasn't been built yet. Reading <code>heartbeat_s_.v</code> here would read a member that doesn't exist yet. The value is 2 heartbeat intervals in ms:
<div class="math chain"><span>\\(\\displaystyle t_{\\text{resend}} = 2 \\times 10\\ \\text{s} \\times \\frac{1000\\ \\text{ms}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = 20000\\ \\text{ms} \\)</span></div>
It prints <code>build resend_ms = 20000</code>.</li>
<li><strong><code>heartbeat_s_</code>.</strong> The list names it, so it prints <code>build heartbeat_s = 10</code>. Its default member initializer, 30 s, never runs. It isn't built as 30 and then overwritten: the compiler copies a default member initializer only into constructors that don't name the member, so there are 3 <code>Field</code> constructor calls, not 4.</li>
<li><strong>The bodies.</strong> The target's body prints <code>FixSession(long) body</code>, and only then does the delegating constructor's body print <code>FixSession() body</code>.</li>
<li><strong>Destruction.</strong> At the closing brace, <code>FixSession</code>'s implicit destructor destroys the members in reverse declaration order: <code>destroy heartbeat_s</code>, <code>destroy resend_ms</code>, <code>destroy next_seq</code>. The full output is <code>start</code>, <code>build next_seq = 1</code>, <code>build resend_ms = 20000</code>, <code>build heartbeat_s = 10</code>, <code>FixSession(long) body</code>, <code>FixSession() body</code>, <code>destroy heartbeat_s</code>, <code>destroy resend_ms</code>, <code>destroy next_seq</code>, <code>end</code>.</li>
<li><strong>The warning.</strong> <code>-Wall</code> includes <code>-Wreorder</code>, and GCC reports that <code>heartbeat_s_</code> "will be initialized after" <code>resend_ms_</code>, pointing at the list. Here it is harmless, since neither initializer reads the other member. Writing the list in declaration order, <code>resend_ms_</code> first, silences it and keeps the text honest about what runs first.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A market-data recorder starts a worker thread in its constructor. It works in testing, but in production about one start in a few thousand either dies with a divide error inside <code>run()</code> or comes up with a worker that has already exited and records nothing. Explain both failures from the class definition, say why the tests pass, and fix the class without adding a lock.</p><pre><code>class Recorder {
    std::thread worker_;
    std::vector&lt;Msg&gt; buf_;
    std::atomic&lt;bool&gt; stop_{false};
    void run() {
        std::size_t i = 0;
        while (!stop_.load(std::memory_order_acquire)) {
            receive_into(buf_[i % buf_.size()]);
            ++i;
        }
    }
public:
    explicit Recorder(std::size_t n) : buf_(n), worker_([this] { run(); }) {}
    ~Recorder() {
        stop_.store(true, std::memory_order_release);
        worker_.join();
    }
};</code></pre><p>Given:</p><ul><li><code>sizeof(Msg)</code> is 64 B</li><li>Production calls <code>Recorder r(65536);</code> as a local variable in <code>main</code>, and the tests use <code>Recorder r(1024);</code></li><li><code>std::thread</code>'s constructor starts the new thread, which may begin running before that constructor returns</li><li>libstdc++'s <code>vector</code> holds three pointers, <code>size()</code> is computed from the first two, and the count constructor makes those two equal first and moves the second one only after every element is filled</li><li>x86-64 Linux, where an integer division by zero raises SIGFPE</li><li>Build: GCC 15.2, <code>-std=c++20 -O2</code>, without <code>-Wall</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>The real construction order.</strong> Members are built in declaration order, whatever order the list is written in. So <code>worker_</code> is built first, then <code>buf_</code> with 65,536 elements, then <code>stop_</code> from its default member initializer. The list reads as if the buffer came first, but it only supplies arguments. A default member initializer isn't earlier either: it runs at its member's own place in the order, which is last here.</li>
<li><strong>What the worker can see.</strong> The thread is running <code>run()</code> while the constructing thread is still building <code>buf_</code> and <code>stop_</code>. Both are raw stack bytes until their constructors finish, and reading them is undefined behavior, as well as a data race with the constructor's writes. What happens depends on what those bytes hold:
<ul><li>If the byte of <code>stop_</code> happens to be nonzero, the loop condition is false at once and the thread returns. The recorder comes up looking healthy and records nothing.</li><li>If <code>stop_</code> reads as false and the first two pointers of <code>buf_</code> are equal, <code>buf_.size()</code> is 0 and <code>i % buf_.size()</code> divides by zero, which is the SIGFPE. The pointers are equal for as long as the vector's constructor is filling its elements, so this window is as long as the fill.</li><li>With other leftover bytes, the size is garbage and <code>buf_[...]</code> writes through a wild pointer. That can crash or silently corrupt memory, so it is the worst of the three.</li></ul></li>
<li><strong>Why the tests pass.</strong> Starting a thread takes time: the kernel has to create it and schedule it on a core. The constructing thread usually finishes the vector and the flag first, and the tests make that nearly certain, because they fill a much smaller buffer:
<div class="math chain"><span>\\(\\displaystyle 1024\\ \\text{messages} \\times \\frac{64\\ \\text{B}}{1\\ \\text{message}} \\)</span><span>\\(\\displaystyle = 65{,}536\\ \\text{B} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle 65{,}536\\ \\text{messages} \\times \\frac{64\\ \\text{B}}{1\\ \\text{message}} \\)</span><span>\\(\\displaystyle = 4{,}194{,}304\\ \\text{B} \\)</span></div>
Production zeroes 64 times as much, and takes a page fault on each fresh page while it does, so the worker has far longer to arrive too early. A busy machine that preempts the constructing thread widens the window further.</li>
<li><strong>The fix.</strong> Declare <code>worker_</code> last, after <code>buf_</code> and <code>stop_</code>, and write the list in the same order. Every member the thread uses is then complete before the thread exists. No lock is needed, because starting a thread synchronizes with the start of its function, so everything written before <code>std::thread</code>'s constructor is visible to the worker.</li>
<li><strong>Destruction also wants it last.</strong> Members are destroyed in reverse declaration order, so a thread declared last is destroyed first. The destructor's explicit <code>join()</code> already protects this class. If <code>worker_</code> were a <code>std::jthread</code> relying on its own destructor to join, the position would matter twice: declared first, it would be joined only after <code>buf_</code> had been freed under a running thread.</li>
<li><strong>How to catch it.</strong> <code>-Wall</code> includes <code>-Wreorder</code>, which reports that <code>buf_</code> "will be initialized after" <code>worker_</code>. Build with <code>-Wall -Werror</code>. ThreadSanitizer can report the race, but only on a run where the accesses really overlap closely enough for it to see them.</li>
</ol>`
      }
    ]
  }
}
]);
