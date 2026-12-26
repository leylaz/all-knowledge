/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Member Initializer Lists: initializer lists versus assignment, members that must be initialized, reference members.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-member-init",
  region: "cpph",
  title: "Member Initializer Lists",
  sections: [
    { id: "init", label: "Initializer Lists Versus Assignment in the Body" },
    { id: "mustinit", label: "Members That Can't Be Assigned in the Body" },
    { id: "refassign", label: "Assigning to a Reference Member Writes Through It" }
  ],
  body: `
<p>A constructor builds every base and every member before its body runs, so the body can only change members, never create them. This page follows from that one rule: why the initializer list, not the body, is where members get their values, and which members can't be given one any other way. It builds on <a href="#/cpp-ctor/ctor">A Constructor Fills In Reserved Storage</a> and <a href="#/cpp-ctor/order">The Order of Bases and Members</a>. The next page, <a href="#/cpp-member-order">Member Order and Default Initializers</a>, covers when each member is built.</p>

<h3 id="sec-init">Initializer Lists Versus Assignment in the Body</h3>
<p>Every member is already constructed when the first statement of a constructor body runs, so the body can only change members, never create them. The rest of this page refers to the parts of a constructor call by number, so here they are in the order they run:</p>
<ol>
<li>The caller reserves the storage and passes its address as <code>this</code>. It may be a stack slot, a heap block, or a member's place inside an enclosing object.</li>
<li>Code the compiler inserted constructs the base classes, in the order of the class head (<a href="#/cpp-ctor/order">The Order of Bases and Members</a>).</li>
<li>The same inserted code constructs each member, in declaration order. A member named in the <em>member initializer list</em>, <code>Ctor(args) : m1_(x), m2_(y) { body }</code>, is built with the list's arguments. Any other member gets its default member initializer (<code>uint64_t next = 0;</code>) if it has one, and is default-initialized otherwise (the full rule is in <a href="#/cpp-member-order/nsdmi">Default Member Initializers</a>).</li>
<li>The body runs, on an object whose bases and members are all alive.</li>
</ol>
<p>Step 3 is the one place that chooses which constructor builds each member, and the list is how you take part in it. Writing <code>t_ = 9001;</code> in the body is therefore two operations: a default construction in step 3, then <code>operator=</code> in step 4.</p>
<p><code>operator=</code> is the function behind <code>=</code> on an object that already exists. <code>a = b</code> compiles to <code>a.operator=(b)</code>, which returns <code>*this</code> as a <code>T&amp;</code> so that assignments chain (how copy assignment is written safely is on <a href="#/cpp-lifetime/assign">Object Lifetime and RAII</a>). Some members can't take the two-operation route at all, because step 3 can't default-initialize them: references, <code>const</code> members and types with no default constructor must be initialized in the list (<a href="#/cpp-member-init/mustinit">Members That Can't Be Assigned in the Body</a>).</p>
<p>What the extra step costs depends on the member's default constructor:</p>
<ul>
<li>An <code>int</code>, <code>size_t</code> or pointer costs nothing, because default-initializing a scalar generates no code, so the list and the body compile the same.</li>
<li>A <code>std::vector</code> costs zeroing its three pointers (a 16 B and an 8 B store at <code>-O2</code>), because its default constructor never allocates.</li>
<li>A buffer whose default constructor calls <code>new char[4096]</code> (the C++ array form of <code>malloc</code>, which must be paired with <code>delete[]</code>, on <a href="#/cpp-heap/arraynew">Heap Allocation</a>) costs an allocation and a free of a block that is never used.</li>
</ul>
<p>The last case is why the habit is to initialize every member in the list, in declaration order. The wasted allocation is invisible in an average and shows up in the latency tail, since a <code>malloc</code> call's cost depends on the heap's state (<a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a>).</p>
<details class="ex"><summary>Example: tracing the list and the body</summary>
<pre><code>struct Tracer {
    int v;
    Tracer() : v(0) { std::puts("  Tracer()"); }
    Tracer(int x) : v(x) { std::printf("  Tracer(int %d)\\n", x); }
    Tracer&amp; operator=(int x) { std::printf("  operator=(int %d)\\n", x); v = x; return *this; }
};
struct ListInit { Tracer t; ListInit() : t(9001) {} };
struct BodyInit { Tracer t; BodyInit() { t = 9001; } };

<span class="cm">// output of ListInit a; BodyInit b;</span>
list:
  Tracer(int 9001)
body:
  Tracer()
  operator=(int 9001)</code></pre>
<pre><code>struct Buffer {
    char* data; std::size_t cap;
    Buffer() : data(new char[4096]), cap(4096) {}
    explicit Buffer(std::size_t n) : data(new char[n]), cap(n) {}
    Buffer&amp; operator=(std::size_t n) {     <span class="cm">// allocate first, so a throwing new leaves *this intact</span>
        char* d = new char[n]; delete[] data; data = d; cap = n; return *this;
    }
    ~Buffer() { delete[] data; }
};
struct ListInit { Buffer b; ListInit() : b(65536) {} };
struct BodyInit { Buffer b; BodyInit() { b = 65536; } };

<span class="cm">// -O2 output, with operator new[] and delete[] replaced by printing versions</span>
list:
  new char[65536]
  delete[]          <span class="cm">// ~Buffer at the end of the scope</span>
body:
  new char[4096]    <span class="cm">// default constructor, block never used</span>
  new char[65536]   <span class="cm">// operator=</span>
  delete[]          <span class="cm">// operator= frees the 4096 B block</span>
  delete[]          <span class="cm">// ~Buffer at the end of the scope</span></code></pre>
</details>
<p>A <code>std::vector</code> member that the body sizes with <code>reserve</code> is the case where the body is the right place, and counting its allocations shows how the steps divide the work. Take a class whose only member is <code>std::vector&lt;int&gt; ids_</code>, left out of the list, with <code>ids_.reserve(1000)</code> in the body. <code>Registry r;</code> makes exactly one heap allocation. Step 3 default-constructs <code>ids_</code>, and libstdc++'s default constructor (<code>_Vector_impl_data() : _M_start(), _M_finish(), _M_end_of_storage()</code> in <code>bits/stl_vector.h</code>) only sets the three pointers to <code>nullptr</code>. Step 4's <code>reserve(1000)</code> then makes the one allocation: 1000 × <code>sizeof(int)</code> = 1000 × 4 B = 4000 B on x86-64. The standard only promises <code>capacity() &gt;= n</code> afterwards, so the block may be larger in principle, but libstdc++'s <code>reserve</code> calls <code>_M_allocate(n)</code> with exactly n. It leaves <code>_M_start == _M_finish ==</code> the start of the block, because no element exists yet, and <code>_M_end_of_storage = _M_start + 1000</code>. The list couldn't do better here: <code>ids_(1000)</code> would create 1000 zeroed elements, a size and not a capacity, and no vector constructor reserves without also constructing elements. So the three pointer stores in step 3 are the whole cost of the body approach.</p>
<p>Two more things in that program are decided before it runs. Registry has no base class, so step 2 is empty, and that is known when the class is compiled: the constructor contains no test for bases, the code for step 2 is simply absent. And <code>sizeof(std::vector&lt;int&gt;)</code> is a compile-time constant, 24 B with libstdc++ on 64-bit targets (three pointers, and libc++ also uses three, though it isn't installed here to measure), but that is an implementation detail and not a rule of the language. Finally, <code>Registry r;</code> is the call. There is no syntax for calling a constructor by name on an object (<code>r.Registry()</code> fails with "invalid use of 'Registry::Registry'"), because a constructor runs exactly once per object, at the point its lifetime begins. Placement new (in <a href="#/cpp-ctor/life">Where Constructors and Destructors Run</a>) is how you run one on storage you already have.</p>
<details class="ex"><summary>Example: one allocation, made by reserve in the body</summary>
<pre><code>#include &lt;cstdio&gt;
#include &lt;cstdlib&gt;
#include &lt;new&gt;
#include &lt;vector&gt;

<span class="cm">// Count every heap allocation the program makes through operator new.</span>
void* operator new(std::size_t n) {
    std::printf("  operator new(%zu)\\n", n);
    if (void* p = std::malloc(n)) return p;
    throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

class Registry {
public:
    Registry() {                                   <span class="cm">// ids_ is not in a list</span>
        std::printf("  body entered: capacity %zu, data %p\\n",
                    ids_.capacity(), static_cast&lt;const void*&gt;(ids_.data()));
        ids_.reserve(1000);
        std::printf("  after reserve: size %zu, capacity %zu\\n",
                    ids_.size(), ids_.capacity());
    }
    const std::vector&lt;int&gt;&amp; ids() const { return ids_; }
private:
    std::vector&lt;int&gt; ids_;
};

int main() {
    std::printf("sizeof(std::vector&lt;int&gt;) = %zu\\n", sizeof(std::vector&lt;int&gt;));
    Registry r;                                    <span class="cm">// calls Registry::Registry()</span>
    const std::vector&lt;int&gt;&amp; v = r.ids();
    const int* start = v.data();
    std::printf("finish - start = %td ints, end_of_storage - start = %td ints\\n",
                (start + v.size()) - start, (start + v.capacity()) - start);
}

<span class="cm">// g++ -std=c++17 -Wall registry.cpp (no warnings), output</span>
sizeof(std::vector&lt;int&gt;) = 24
  body entered: capacity 0, data (nil)
  operator new(4000)
  after reserve: size 0, capacity 1000
finish - start = 0 ints, end_of_storage - start = 1000 ints</code></pre>
<p>The first line inside the body shows step 3's work: capacity 0 and a null data pointer, with no <code>operator new</code> printed before it. The only allocation is the 4000 B one inside <code>reserve</code>. <code>data()</code> returns <code>_M_start</code>, <code>size()</code> is <code>_M_finish - _M_start</code> and <code>capacity()</code> is <code>_M_end_of_storage - _M_start</code>, which is how the last line reads the three pointers through the public interface.</p>
</details>

<h3 id="sec-mustinit">Members That Can't Be Assigned in the Body</h3>
<p>Assigning in the body is wasteful for a buffer, and for three kinds of member it doesn't compile at all. The cause is step 3. Any member the list doesn't name is default-initialized before the body runs, so a body assignment works only if default initialization is legal for the member and a later assignment means "give it its value". Each of these kinds breaks one of the two:</p>
<ul>
<li>A <code>const</code> member can't be default-initialized when its type is a scalar, because that would leave it holding an indeterminate value that no later statement may change. And assigning to it is forbidden anyway, since it is const.</li>
<li>A reference member has no unbound state, because a reference must refer to an object from the moment it exists. So step 3 has no way to default-initialize it, and a later assignment doesn't bind it either (the next section shows what it does instead).</li>
<li>A member whose class has no default constructor gives step 3 nothing to call.</li>
</ul>
<p>A feed handler has all three: a venue id fixed for its lifetime, a reference to the ring buffer it publishes into, and a scratch buffer whose only constructor takes a size. <code>explicit</code> on that constructor means it can't be used as an implicit conversion, so <code>Buffer b = 4096;</code> is rejected while <code>Buffer b(4096);</code> is fine, which keeps a stray integer from silently turning into a 4 KiB allocation. Written with assignments in the body, the class doesn't compile:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdint&gt;

struct Ring { int id_ = 0; };

struct Buffer {
    explicit Buffer(std::size_t bytes) : data_(new char[bytes]), bytes_(bytes) {}
    ~Buffer() { delete[] data_; }
    char* data_;
    std::size_t bytes_;
};

class FeedHandler {
public:
    FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
        venue_id_ = venue;
        ring_ = ring;
        scratch_ = Buffer(bytes);
    }
private:
    const std::uint32_t venue_id_;
    Ring&amp; ring_;
    Buffer scratch_;
};

int main() {
    Ring r;
    FeedHandler h(7, r, 4096);
}

<span class="cm">// g++ -std=c++17 -Wall -c feed_broken.cpp (paths trimmed)</span>
feed_broken.cpp: In constructor ‘FeedHandler::FeedHandler(uint32_t, Ring&amp;, std::size_t)’:
feed_broken.cpp:15:5: error: uninitialized const member in ‘const uint32_t’ {aka ‘const unsigned int’} [-fpermissive]
   15 |     FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
      |     ^~~~~~~~~~~
feed_broken.cpp:21:25: note: ‘const uint32_t FeedHandler::venue_id_’ should be initialized
   21 |     const std::uint32_t venue_id_;
      |                         ^~~~~~~~~
feed_broken.cpp:15:5: error: uninitialized reference member in ‘struct Ring&amp;’ [-fpermissive]
   15 |     FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
      |     ^~~~~~~~~~~
feed_broken.cpp:22:11: note: ‘Ring&amp; FeedHandler::ring_’ should be initialized
   22 |     Ring&amp; ring_;
      |           ^~~~~
feed_broken.cpp:15:69: error: no matching function for call to ‘Buffer::Buffer()’
   15 |     FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes) {
      |                                                                     ^
feed_broken.cpp:15:69: note: there are 2 candidates
feed_broken.cpp:7:14: note: candidate 1: ‘Buffer::Buffer(std::size_t)’
    7 |     explicit Buffer(std::size_t bytes) : data_(new char[bytes]), bytes_(bytes) {}
      |              ^~~~~~
feed_broken.cpp:7:14: note: candidate expects 1 argument, 0 provided
feed_broken.cpp:6:8: note: candidate 2: ‘constexpr Buffer::Buffer(const Buffer&amp;)’
    6 | struct Buffer {
      |        ^~~~~~
feed_broken.cpp:6:8: note: candidate expects 1 argument, 0 provided
feed_broken.cpp:16:19: error: assignment of read-only member ‘FeedHandler::venue_id_’
   16 |         venue_id_ = venue;
      |         ~~~~~~~~~~^~~~~~~</code></pre>
<p>Where the errors point tells you which step failed. Three of the four are on line 15, the constructor's signature, not on any statement in the body, because step 3 is code the compiler generates at the constructor itself. The const and reference errors mark the constructor's name (column 5), and the Buffer error marks column 69, the <code>{</code> that opens the body, the point by which every member must exist. Only <code>venue_id_ = venue;</code> gets an error of its own, "assignment of read-only member", since assigning to a const is wrong whatever step 3 did. <code>ring_ = ring;</code> gets none, which is the subject of the next section. <code>scratch_ = Buffer(bytes);</code> is a legal assignment, so its only problem is step 3 (it would also double free at run time: the implicit copy assignment copies <code>data_</code>, and the temporary's destructor frees the block <code>scratch_</code> now points at, the shallow copy problem on <a href="#/cpp-lifetime/copy">Object Lifetime and RAII</a>).</p>
<p>Two parts of the messages need decoding. A bracketed flag at the end of a GCC diagnostic names the option that controls it. For a warning that is the <code>-W</code> flag that turns it on, and here it is <code>-fpermissive</code>, an option that downgrades some errors to warnings and accepts the code anyway. Never use it to get past these: the result would be a const member with no value and a reference bound to nothing. The "candidate" notes list every constructor GCC considered for <code>Buffer()</code>. The second is <code>Buffer(const Buffer&amp;)</code>, a copy constructor nobody wrote, which the compiler generated implicitly. There is no implicit move constructor among them, because <code>Buffer</code> declares a destructor, and a user-declared destructor suppresses it (<a href="#/cpp-lifetime/implicit">What the Compiler Generates</a> derives the rules).</p>
<p>The fix is to give step 3 what it needs, in the list: <code>: venue_id_(venue), ring_(ring), scratch_(bytes)</code>. With prints added to Ring and Buffer, the program shows each member built once:</p>
<details class="ex"><summary>Example: the feed handler initialized in its list</summary>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdint&gt;
#include &lt;cstdio&gt;

struct Ring {
    Ring() { std::puts("  Ring()"); }
    ~Ring() { std::puts("  ~Ring()"); }
    int id_ = 0;
};

struct Buffer {
    explicit Buffer(std::size_t bytes) : data_(new char[bytes]) {
        std::printf("  Buffer(size_t=%zu)\\n", bytes);
    }
    ~Buffer() { std::puts("  ~Buffer()"); delete[] data_; }
    char* data_;
};

class FeedHandler {
public:
    FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes)
        : venue_id_(venue), ring_(ring), scratch_(bytes) {
        std::printf("  FeedHandler body: venue_id_=%u, &amp;ring_=%p\\n",
                    venue_id_, static_cast&lt;void*&gt;(&amp;ring_));
    }
    ~FeedHandler() { std::puts("  ~FeedHandler body"); }
private:
    const std::uint32_t venue_id_;   <span class="cm">// offset 0, 4 B, then 4 B of padding</span>
    Ring&amp; ring_;                     <span class="cm">// offset 8, stored as an 8 B pointer</span>
    Buffer scratch_;                 <span class="cm">// offset 16, one 8 B pointer</span>
};

int main() {
    Ring r;
    std::printf("  &amp;r=%p\\n", static_cast&lt;void*&gt;(&amp;r));
    {
        FeedHandler h(7, r, 4096);
        std::printf("  sizeof(FeedHandler)=%zu\\n", sizeof(FeedHandler));
    }
    std::puts("  h destroyed, r still alive");
}

<span class="cm">// g++ -std=c++17 -Wall feed_fixed.cpp (no warnings), output</span>
  Ring()
  &amp;r=0x7ffd7835121c
  Buffer(size_t=4096)
  FeedHandler body: venue_id_=7, &amp;ring_=0x7ffd7835121c
  sizeof(FeedHandler)=24
  ~FeedHandler body
  ~Buffer()
  h destroyed, r still alive
  ~Ring()</code></pre>
<p><code>Ring()</code> prints once, for <code>r</code> in <code>main</code>. Binding <code>ring_(ring)</code> creates no object, so no Ring constructor runs: it records where <code>r</code> is. Taking the address of a reference gives the address of the object it refers to, which is why <code>&amp;ring_</code> in the body equals <code>&amp;r</code>. Destruction runs in reverse: the destructor body, then <code>~Buffer()</code> for <code>scratch_</code>, and nothing for <code>ring_</code> or <code>venue_id_</code>. A reference member has no destructor, because the object it refers to belongs to someone else, which is exactly what this design wants: <code>r</code> outlives <code>h</code> and is destroyed at the end of <code>main</code>.</p>
</details>
<p>Compiled, the fixed constructor shows what each kind of member costs. With Buffer's constructor defined out of line and <code>-O1 -fno-inline</code> so the call stays visible, the constructor is three stores and a call, and the hand-written C equivalent compiles to the same instructions:</p>
<details class="ex"><summary>Example: the feed handler's constructor in assembly and in C</summary>
<pre><code><span class="cm">// feed_asm.cpp: the same FeedHandler, with Buffer's constructor only declared</span>
struct Buffer { explicit Buffer(std::size_t bytes); ~Buffer(); char* data_; };
FeedHandler::FeedHandler(std::uint32_t venue, Ring&amp; ring, std::size_t bytes)
    : venue_id_(venue), ring_(ring), scratch_(bytes) {}
static_assert(sizeof(FeedHandler) == 24, "4 + 4 padding + 8 + 8");

<span class="cm">// feed_asm.c: what it means, written in C</span>
struct Ring { int id_; };
struct Buffer { char* data_; };
void Buffer_ctor(struct Buffer* this_, size_t bytes);
struct FeedHandler {
    uint32_t venue_id_;        <span class="cm">/* const only in the C++ type system */</span>
    struct Ring* ring_;        <span class="cm">/* the reference member */</span>
    struct Buffer scratch_;
};
void FeedHandler_ctor(struct FeedHandler* this_, uint32_t venue,
                      struct Ring* ring, size_t bytes) {
    this_-&gt;venue_id_ = venue;
    this_-&gt;ring_ = ring;
    Buffer_ctor(&amp;this_-&gt;scratch_, bytes);
}</code></pre>
<pre><code><span class="cm">// g++ -std=c++17 -O1 -fno-inline -masm=intel -S, directives trimmed.</span>
<span class="cm">// gcc -O1 -fno-inline on the C file emits the same instructions as FeedHandler_ctor.</span>
_ZN11FeedHandlerC2EjR4Ringm:           <span class="cm">// FeedHandler::FeedHandler(unsigned int, Ring&amp;, unsigned long)</span>
    sub   rsp, 8                        <span class="cm">// keep rsp 16 B aligned at the call</span>
    mov   eax, esi                      <span class="cm">// venue</span>
    mov   rsi, rcx                      <span class="cm">// bytes becomes Buffer's argument</span>
    mov   DWORD PTR [rdi], eax          <span class="cm">// venue_id_ at this+0: an ordinary 4 B store</span>
    mov   QWORD PTR 8[rdi], rdx         <span class="cm">// ring_ at this+8: the address of ring, 8 B</span>
    add   rdi, 16                       <span class="cm">// Buffer's this = this+16</span>
    call  _ZN6BufferC1Em@PLT            <span class="cm">// Buffer::Buffer(unsigned long), once, in place</span>
    add   rsp, 8
    ret
    .set  _ZN11FeedHandlerC1EjR4Ringm,_ZN11FeedHandlerC2EjR4Ringm</code></pre>
</details>
<p>Each line answers a question about the three members. <code>const</code> is purely a compile-time rule: initializing <code>venue_id_</code> is an ordinary store, the same instruction a non-const member gets, and nothing in the binary marks the field read-only. The reference member is stored as a pointer, the 8 B address of the Ring at offset 8, exactly as <a href="#/cpp-objects/refs">References Are Pointers</a> predicts. <code>scratch_</code> is constructed exactly once, directly at <code>this+16</code>, with no temporary and no copy. The layout is 4 B for <code>venue_id_</code>, 4 B of padding to bring the pointer-sized <code>ring_</code> to an 8 B boundary, 8 B for <code>ring_</code> and 8 B for <code>scratch_</code>'s pointer, 24 B in all. The symbol spells out the parameter list: <code>j</code> is <code>unsigned int</code> (what <code>uint32_t</code> is), <code>R4Ring</code> is <code>Ring&amp;</code> (<code>R</code> for lvalue reference, then the length-prefixed name) and <code>m</code> is <code>unsigned long</code> (<code>size_t</code>). If Buffer's constructor throws, a member built before it that has a destructor would need cleaning up, and the compiler would add a landing pad for it. Here neither earlier member has a destructor, so this constructor has none. How landing pads are found is out of scope here and is on <a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a>.</p>

<h3 id="sec-refassign">Assigning to a Reference Member Writes Through It</h3>
<p>The broken constructor's <code>ring_ = ring;</code> raised no error of its own, and the reason is that it is legal code with a different meaning. Once a reference is bound, every use of its name means the object it refers to, including the left side of <code>=</code>. So <code>ring_ = x</code> calls <code>Ring::operator=</code> on the referent and copies <code>x</code>'s contents into it. It never changes which object <code>ring_</code> refers to. A member function that looks like it points the handler at a different ring therefore overwrites the first ring instead:</p>
<pre><code>#include &lt;cstddef&gt;
#include &lt;cstdint&gt;
#include &lt;cstdio&gt;

struct Ring {
    explicit Ring(int id) : id_(id) {}
    Ring&amp; operator=(const Ring&amp; other) {
        std::printf("  operator=: copying Ring %d into Ring %d\\n", other.id_, id_);
        id_ = other.id_;
        return *this;
    }
    int id_;
};

class FeedHandler {
public:
    FeedHandler(std::uint32_t venue, Ring&amp; ring) : venue_id_(venue), ring_(ring) {}
    void swap_in(Ring&amp; other) { ring_ = other; }   <span class="cm">// looks like rebinding</span>
    const Ring* bound() const { return &amp;ring_; }
private:
    const std::uint32_t venue_id_;
    Ring&amp; ring_;
};

int main() {
    Ring r1(1), r2(2);
    FeedHandler h(7, r1);
    std::printf("  before: &amp;h.ring_=%p (&amp;r1=%p, &amp;r2=%p)\\n", static_cast&lt;const void*&gt;(h.bound()),
                static_cast&lt;void*&gt;(&amp;r1), static_cast&lt;void*&gt;(&amp;r2));
    h.swap_in(r2);
    std::printf("  after:  &amp;h.ring_=%p, r1.id_=%d, r2.id_=%d\\n",
                static_cast&lt;const void*&gt;(h.bound()), r1.id_, r2.id_);
}

<span class="cm">// g++ -std=c++17 -Wall rebind.cpp (no warnings), output</span>
  before: &amp;h.ring_=0x7ffd7c91ea68 (&amp;r1=0x7ffd7c91ea68, &amp;r2=0x7ffd7c91ea6c)
  operator=: copying Ring 2 into Ring 1
  after:  &amp;h.ring_=0x7ffd7c91ea68, r1.id_=2, r2.id_=2</code></pre>
<p>The handler still refers to <code>r1</code>, and <code>r1</code> now holds <code>r2</code>'s id. In a real feed handler that is silent corruption of a ring other code is reading. The assembly of <code>swap_in</code> shows why rebinding is impossible:</p>
<pre><code><span class="cm">// g++ -std=c++17 -O1 -fno-inline -masm=intel -S, directives trimmed</span>
_ZN11FeedHandler7swap_inER4Ring:       <span class="cm">// FeedHandler::swap_in(Ring&amp;), other in rsi</span>
    sub   rsp, 8
    mov   rdi, QWORD PTR 8[rdi]         <span class="cm">// load the stored pointer ring_ from this+8</span>
    call  _ZN4RingaSERKS_               <span class="cm">// Ring::operator=(Ring const&amp;) with this = that pointer</span>
    add   rsp, 8
    ret</code></pre>
<p>The function loads the hidden pointer from <code>this+8</code> and passes it as the <code>this</code> of <code>Ring::operator=</code>, with <code>other</code> left in <code>rsi</code> as its argument. In the symbol, <code>aS</code> is the Itanium code for <code>operator=</code> and <code>RKS_</code> is its parameter: <code>R</code> reference, <code>K</code> const, <code>S_</code> the first name already spelled out in the symbol, which is <code>Ring</code>, so a <code>const Ring&amp;</code>. No instruction writes to <code>8[rdi]</code>, and there is no source syntax that would produce one: every expression naming <code>ring_</code> means the referent. The only code that ever stores that pointer is step 3, so a reference member can only be bound there, through the list (or a <a href="#/cpp-member-order/nsdmi">default member initializer</a>). The same fact is why the compiler defines <code>FeedHandler</code>'s implicit copy assignment as deleted: GCC rejects <code>x = y</code> on two such objects with "non-static reference member 'Ring&amp; F::r_', cannot use default assignment operator", since the generated operator could neither rebind <code>ring_</code> nor assign the const <code>venue_id_</code>. A class that needs a re-pointable handle stores a <code>Ring*</code> instead.</p>

<p class="refs">References: ISO C++20 [class.base.init] · libstdc++ 15 bits/stl_vector.h · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and Clang 21.1.8 for its warnings</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A latency recorder builds its histogram in the constructor body. How many heap allocations does constructing one recorder make, how many bytes of counters does it zero, and what do both numbers become with an initializer list?</p><pre><code>struct Histogram {
    std::vector&lt;std::uint32_t&gt; counts;
    Histogram() : counts(1024) {}
    explicit Histogram(std::size_t buckets) : counts(buckets) {}
};
class LatencyRecorder {
    Histogram hist_;
public:
    explicit LatencyRecorder(std::size_t buckets) { hist_ = Histogram(buckets); }
};</code></pre><p>Given:</p><ul><li>One recorder is built with 50,000 buckets, one per ns up to 50 µs</li><li><code>uint32_t</code> is 4 B</li><li><code>std::vector(n)</code> makes one allocation of n elements and sets every element to zero</li><li><code>Histogram</code> declares no copy or move operations, so it has the implicit ones</li><li>Moving a <code>std::vector</code> takes over the source's buffer, and move assignment frees the buffer the target held before</li><li>Count calls to <code>operator new</code> while the constructor runs, and assume the recorder is used afterwards, so the compiler doesn't optimize any allocation away</li></ul>`,
        a: `<ol class="steps">
<li><strong>Before the body: a default histogram.</strong> The list doesn't name <code>hist_</code>, and every member is built before the body runs, so step 3 calls <code>Histogram()</code>. That is the first allocation, all of it zeroed:
<div class="math chain"><span>\\(\\displaystyle B_{\\text{default}} = 1024\\ \\text{buckets} \\times \\frac{4\\ \\text{B}}{1\\ \\text{bucket}} \\)</span><span>\\(\\displaystyle = 4096\\ \\text{B} \\)</span></div></li>
<li><strong>In the body: the histogram you wanted.</strong> <code>Histogram(buckets)</code> builds a temporary, which is the second allocation, also zeroed:
<div class="math chain"><span>\\(\\displaystyle B_{\\text{wanted}} = 50{,}000\\ \\text{buckets} \\times \\frac{4\\ \\text{B}}{1\\ \\text{bucket}} \\)</span><span>\\(\\displaystyle = 200{,}000\\ \\text{B} \\)</span></div></li>
<li><strong>The assignment.</strong> The temporary is an rvalue and <code>Histogram</code> has an implicit move assignment, so <code>hist_</code> takes over the 200,000 B buffer and frees its own 4,096 B one. No third allocation happens and no counters are copied. The first buffer was allocated, zeroed and freed without ever being used.</li>
<li><strong>Total for the body version.</strong> There are <strong>2 allocations</strong> and 1 free, and the zeroed bytes are:
<div class="math chain"><span>\\(\\displaystyle B_{\\text{body}} = 1024 \\times 4\\ \\text{B} + 50{,}000 \\times 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{204{,}096}\\ \\textbf{B} \\)</span></div></li>
<li><strong>With the initializer list.</strong> <code>explicit LatencyRecorder(std::size_t buckets) : hist_(buckets) {}</code> gives step 3 the constructor to call. <code>hist_</code> is built once, in place, with <strong>1 allocation</strong> and no free inside the constructor:
<div class="math chain"><span>\\(\\displaystyle B_{\\text{list}} = 50{,}000\\ \\text{buckets} \\times \\frac{4\\ \\text{B}}{1\\ \\text{bucket}} \\)</span><span>\\(\\displaystyle = \\mathbf{200{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>What to take from it.</strong> The waste is whatever the member's default constructor does. Here it is an allocation and 4,096 B of zeroing. A plain <code>std::vector</code> member would waste only three pointer stores, and a member with no default constructor wouldn't compile this way at all. The list version is right in all three cases, so there is no need to know which case you are in.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A strategy manager keeps its strategies in a <code>std::vector&lt;Strategy&gt;</code>, and each strategy refers to its desk's risk limits. Removing a strategy with <code>erase</code> didn't compile, so a developer added the copy assignment shown, and now it compiles. What does the <code>erase</code> below do to the desks' limits, why did the original fail to compile, and what should the class hold instead?</p><pre><code>struct RiskLimits { std::int64_t max_position; std::int64_t max_notional_usd; };
struct Strategy {
    RiskLimits&amp; limits_;
    std::int64_t position_;
    Strategy(RiskLimits&amp; l, std::int64_t p) : limits_(l), position_(p) {}
    <span class="cm">// the next two members were added to make erase compile</span>
    Strategy(const Strategy&amp;) = default;
    Strategy&amp; operator=(const Strategy&amp; o) {
        limits_ = o.limits_;
        position_ = o.position_;
        return *this;
    }
};
RiskLimits desk_a{50000, 2000000};
RiskLimits desk_b{5000, 250000};
void rebalance() {
    std::vector&lt;Strategy&gt; s;
    s.emplace_back(desk_b, 300);
    s.emplace_back(desk_a, 1200);
    s.emplace_back(desk_a, -700);
    s.erase(s.begin());                      <span class="cm">// retire desk B's strategy</span>
}</code></pre><p>Given:</p><ul><li>Desk A's limits: 50,000 shares maximum position and $2,000,000 maximum notional</li><li>Desk B's limits: 5,000 shares maximum position and $250,000 maximum notional</li><li>Positions: 300 shares on desk B, then 1,200 and −700 shares on desk A</li><li><code>vector::erase</code> shifts each later element down one slot by assignment, then destroys the last element</li><li>Build: GCC 15.2, <code>-std=c++20 -O2 -Wall -Wextra</code>, libstdc++ 15</li></ul>`,
        a: `<ol class="steps">
<li><strong>Why the original failed.</strong> A reference can't be re-pointed, so the compiler can't write a member-wise assignment for a class with a reference member, and it defines both implicit assignment operators as deleted. Construction is fine, because a new object binds a new reference, so <code>emplace_back</code> and reallocation compile. <code>erase</code> is the first operation that needs assignment, and GCC reports "use of deleted function 'Strategy&amp; Strategy::operator=(Strategy&amp;&amp;)'", with the note "non-static reference member 'RiskLimits&amp; Strategy::limits_', cannot use default assignment operator".</li>
<li><strong>What the added operator does.</strong> Once a reference is bound, its name means the referent, on the left of <code>=</code> as well (<a href="#/cpp-member-init/refassign">Assigning to a Reference Member Writes Through It</a>). So <code>limits_ = o.limits_;</code> runs <code>RiskLimits</code>'s copy assignment and copies the other strategy's desk limits into this strategy's desk. The reference still refers to the same desk.</li>
<li><strong>Which assignment <code>erase</code> calls.</strong> <code>erase</code> move-assigns, <code>s[0] = std::move(s[1])</code> and then <code>s[1] = std::move(s[2])</code>. A user-declared copy assignment stops the compiler from declaring a move assignment, so the rvalue binds to <code>const Strategy&amp;</code> and the hand-written operator runs both times.
<ul><li><code>s[0] = s[1]</code>: <code>s[0].limits_</code> is <code>desk_b</code> and <code>s[1].limits_</code> is <code>desk_a</code>, so <code>desk_b</code> receives desk A's values, 50,000 shares and $2,000,000, and <code>s[0]</code> gets the 1,200-share position.</li><li><code>s[1] = s[2]</code>: both refer to <code>desk_a</code>, so <code>desk_a</code> is assigned to itself and doesn't change. <code>s[1]</code> gets the −700-share position.</li><li>The last element is destroyed, which doesn't touch either desk.</li></ul></li>
<li><strong>The damage.</strong> Desk B now runs with desk A's limits, a looser position limit and a looser notional limit by these factors:
<div class="math chain"><span>\\(\\displaystyle \\frac{50{,}000\\ \\text{shares}}{5{,}000\\ \\text{shares}} \\)</span><span>\\(\\displaystyle = \\mathbf{10} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\frac{\\$2{,}000{,}000}{\\$250{,}000} \\)</span><span>\\(\\displaystyle = \\mathbf{8} \\)</span></div>
That applies to every order check that reads <code>desk_b</code>, not just this vector. And <code>s[0]</code>, desk A's 1,200-share strategy, is now checked against <code>desk_b</code>'s object. Nothing crashes, and ASan and UBSan stay silent, because every write goes to a live object of the right type.</li>
<li><strong>What the class should hold.</strong> A pointer, <code>RiskLimits* limits_</code> (or <code>std::reference_wrapper&lt;RiskLimits&gt;</code>), with the hand-written operators removed. The implicit assignment then copies the address, so <code>s[0]</code> is re-pointed at desk A's limits, both desks keep their own values, and both remaining strategies refer to <code>desk_a</code>. Better still, make it <code>const RiskLimits*</code>, since a strategy reads its desk's limits and never writes them. Even a <code>const RiskLimits&amp;</code> member would have exposed the bug, because <code>limits_ = o.limits_;</code> then fails to compile ("passing 'const RiskLimits' as 'this' argument discards qualifiers"). A reference member makes a class non-assignable for a reason: an element that a container has to shift needs a handle that can be re-pointed.</li>
</ol>`
      }
    ]
  }
}
]);
