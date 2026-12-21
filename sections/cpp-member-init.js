/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Member Initializer Lists: initializer lists, members that must be initialized, declaration order, default member initializers, delegation, nested members.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-member-init",
  region: "cpph",
  title: "Member Initializer Lists",
  sections: [{ id: "init", label: "Initializer Lists Versus Assignment in the Body" }, { id: "mustinit", label: "Members That Can't Be Assigned in the Body" }, { id: "refassign", label: "Assigning to a Reference Member Writes Through It" }, { id: "listorder", label: "Declaration Order Decides When, the List Decides How" }, { id: "nsdmi", label: "Default Member Initializers" }, { id: "delegate", label: "Delegating Constructors" }, { id: "member", label: "A Member Built by Its Owner's Initializer List" }],
  body: `
<p>A constructor builds every base and every member before its body runs, so the body can only change members, never create them. This page follows from that one rule: why the initializer list, not the body, is where members get their values, which members can't be given one any other way, why the declaration order and not the list's order decides when each member is built, how default member initializers and delegating constructors share setup code, and how a member's constructor runs nested inside its owner's. It builds on <a href="#/cpp-objects/ctor">A Constructor Fills In Reserved Storage</a> and <a href="#/cpp-objects/order">The Order of Bases and Members</a>. The next page, <a href="#/cpp-init-forms">Initialization Forms</a>, works out what each spelling of an initializer does.</p>

<h3 id="sec-init">Initializer Lists Versus Assignment in the Body</h3>
<p>Every member is already constructed when the first statement of a constructor body runs, so the body can only change members, never create them. The rest of this page refers to the parts of a constructor call by number, so here they are in the order they run:</p>
<ol>
<li>The caller reserves the storage and passes its address as <code>this</code>. It may be a stack slot, a heap block, or a member's place inside an enclosing object.</li>
<li>Code the compiler inserted constructs the base classes, in the order of the class head (<a href="#/cpp-objects/order">The Order of Bases and Members</a>).</li>
<li>The same inserted code constructs each member, in declaration order. A member named in the <em>member initializer list</em>, <code>Ctor(args) : m1_(x), m2_(y) { body }</code>, is built with the list's arguments. Any other member gets its default member initializer (<code>uint64_t next = 0;</code>) if it has one, and is default-initialized otherwise (the full rule is in <a href="#/cpp-member-init/nsdmi">Default Member Initializers</a>).</li>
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
<p>The last case is why the habit is to initialize every member in the list, in declaration order. The wasted allocation is invisible in an average and shows up in the latency tail, since a <code>malloc</code> call's cost depends on the heap's state (<a href="#/cpp-heap/hotpath">Keeping malloc off the Hot Path</a>).</p>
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
<p>Two more things in that program are decided before it runs. Registry has no base class, so step 2 is empty, and that is known when the class is compiled: the constructor contains no test for bases, the code for step 2 is simply absent. And <code>sizeof(std::vector&lt;int&gt;)</code> is a compile-time constant, 24 B with libstdc++ on 64-bit targets (three pointers, and libc++ also uses three, though it isn't installed here to measure), but that is an implementation detail and not a rule of the language. Finally, <code>Registry r;</code> is the call. There is no syntax for calling a constructor by name on an object (<code>r.Registry()</code> fails with "invalid use of 'Registry::Registry'"), because a constructor runs exactly once per object, at the point its lifetime begins. Placement new (in <a href="#/cpp-objects/life">Where Constructors and Destructors Run</a>) is how you run one on storage you already have.</p>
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
<p>The function loads the hidden pointer from <code>this+8</code> and passes it as the <code>this</code> of <code>Ring::operator=</code>, with <code>other</code> left in <code>rsi</code> as its argument. In the symbol, <code>aS</code> is the Itanium code for <code>operator=</code> and <code>RKS_</code> is its parameter: <code>R</code> reference, <code>K</code> const, <code>S_</code> the first name already spelled out in the symbol, which is <code>Ring</code>, so a <code>const Ring&amp;</code>. No instruction writes to <code>8[rdi]</code>, and there is no source syntax that would produce one: every expression naming <code>ring_</code> means the referent. The only code that ever stores that pointer is step 3, so a reference member can only be bound there, through the list (or a default member initializer, below). The same fact is why the compiler defines <code>FeedHandler</code>'s implicit copy assignment as deleted: GCC rejects <code>x = y</code> on two such objects with "non-static reference member 'Ring&amp; F::r_', cannot use default assignment operator", since the generated operator could neither rebind <code>ring_</code> nor assign the const <code>venue_id_</code>. A class that needs a re-pointable handle stores a <code>Ring*</code> instead.</p>

<h3 id="sec-listorder">Declaration Order Decides When, the List Decides How</h3>
<p>The initializer list reads like a sequence of statements, but it isn't one. Declaration order decides <em>when</em> each member is constructed, and the list only decides <em>how</em>, meaning with which arguments. It helps to think of the list as a lookup table: step 3 walks the member declarations from top to bottom, and for each member looks up its name in the list to find its arguments. The order the entries are written in is never consulted. (Why the language insists on declaration order, one destructor that must undo any constructor, is in <a href="#/cpp-objects/order">The Order of Bases and Members</a>.)</p>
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
<p><code>main</code> makes the uninitialized bytes visible on purpose. A plain local OrderRing would read whatever the stack held, which is often zero, and zero times anything is a plausible-looking empty buffer that hides the bug. So the program fills a byte array with <code>0xAB</code> and constructs the object in it with placement new, <code>new (storage) OrderRing(64, 1024)</code>, which runs the constructor on storage that already exists, then ends the lifetime with an explicit destructor call (both are introduced in <a href="#/cpp-objects/life">Where Constructors and Destructors Run</a>). <code>alignas(OrderRing)</code> gives the array OrderRing's alignment, 8 B here. Without it an <code>unsigned char</code> array only needs 1 B alignment, and constructing an object at an address that isn't a multiple of its alignment is itself undefined behavior.</p>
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
<p>A ring buffer core puts the pieces together. Its size fields come from the list, its indices from the defaults, and its buffer from the parameters. <code>= delete</code> on Buffer's copy operations declares them and makes any use a compile error, which rules out the shallow copy seen earlier:</p>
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

<h3 id="sec-delegate">Delegating Constructors</h3>
<p>Classes with several constructors share setup code. Before C++11 the usual answer was a private <code>init()</code> member function called from every constructor body, and the earlier sections show what that costs: by the time a body runs, step 3 has already default-constructed every member, so <code>init()</code> assigns over them (the double construction from <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>), and const and reference members can't be set from it at all. A delegating constructor names another constructor of the same class as its whole initializer list, so the shared code runs as a real constructor, in place of steps 2 and 3:</p>
<pre><code>struct Conn {
    Conn(const char* host, int port) : tag_(host), port_(port) {}   <span class="cm">// the target</span>
    Conn(const char* host) : Conn(host, 443) { handshake(port_); }   <span class="cm">// delegates, then runs its own body</span>
    ~Conn();
    Tag tag_;
    int port_;
};</code></pre>
<p>The target constructor runs completely, steps 2 to 4 on the storage the caller already reserved, building every base and member in declaration order and running its own body. Only then does the delegating constructor's body run. Since every member is already constructed when the target returns, there is nothing left for the delegating constructor's list to do, and the language forbids it to add anything. GCC rejects <code>Conn(const char* host) : Conn(host, 443), retries_(3) {}</code> with "mem-initializer for ‘Conn::retries_’ follows constructor delegation", and Clang 21 says "an initializer for a delegating constructor must appear alone". In the assembly the delegation is an ordinary call with the same <code>this</code>:</p>
<pre><code><span class="cm">// g++ -std=c++20 -O2 -fno-inline -S, raw symbols, directives trimmed (-masm=intel for the instructions)</span>
_ZN4ConnC2EPKc:                        <span class="cm">// Conn::Conn(const char*)</span>
    push  r14
    mov   edx, 443                       <span class="cm">// the delegated argument; rdi (this) and rsi (host) pass through</span>
    push  rbx
    mov   rbx, rdi
    sub   rsp, 8
    call  _ZN4ConnC1EPKci                <span class="cm">// Conn::Conn(const char*, int), the whole target</span>
    mov   edi, DWORD PTR 8[rbx]          <span class="cm">// the body: handshake(port_)</span>
    call  _Z9handshakei@PLT
    add   rsp, 8
    pop   rbx
    pop   r14
    ret
.L7:                                   <span class="cm">// landing pad, reached if handshake throws</span>
    mov   r14, rax                       <span class="cm">// save the exception object pointer</span>
    mov   rdi, rbx
    call  _ZN4ConnD1Ev@PLT               <span class="cm">// Conn::~Conn(), the whole destructor</span>
    mov   rdi, r14
    call  _Unwind_Resume@PLT</code></pre>
<p>The call goes to the target's C1 symbol, which GCC defines as an alias of C2 since <code>Conn</code> has no virtual bases (<a href="#/cpp-objects/ctor">A Constructor Fills In Reserved Storage</a>). Without <code>-fno-inline</code>, GCC inlines the target and the call disappears. The landing pad is the interesting part. A non-delegating constructor's pad destroys only the members built so far, as in the <code>Engine</code> practice problem on <a href="#/cpp-objects/practice">Objects and Calls</a>. This one calls the complete destructor, <code>~Conn()</code>, because the standard says an object counts as constructed once any constructor of it, here the target, has completed. If the delegating body then throws, the object's destructor runs. A trace with <code>Tag</code> members that print shows the difference:</p>
<pre><code><span class="cm">// Conn's delegating body throws, Plain's ordinary body throws. g++ -std=c++20 -O2 -Wall -Wextra</span>
<span class="cm">// -fsanitize=address,undefined delegate.cpp, output</span>
Conn c("feed-a");
  build feed-a
  target body: port 443
  delegating body: handshake fails, throw
  ~Conn body, port 443          <span class="cm">// the destructor body runs</span>
  destroy feed-a
  caught handshake
Plain p("feed-b");
  build feed-b
  body: handshake fails, throw
  destroy feed-b                <span class="cm">// members only, ~Plain's body never runs</span>
  caught handshake</code></pre>
<p>The consequence is a technique. Write a private target constructor that only acquires the resource and records it in members, and have the public constructors delegate to it and then do the steps that can fail. If one of those steps throws, the destructor releases the resource, which an ordinary constructor can't rely on. The trap is a cycle. Two constructors that delegate to each other, <code>Loop() : Loop(0) {}</code> and <code>Loop(int) : Loop() {}</code>, are ill-formed with no diagnostic required, and GCC 15 compiles them without a word, even with <code>-Wall -Wextra</code>. The program segfaults from stack overflow at <code>-O0</code> and spins forever at <code>-O2</code>, where GCC turns the mutual calls into a loop. Clang 21 rejects the cycle with "constructor for 'Loop' creates a delegation cycle", a good reason to build with both compilers.</p>

<h3 id="sec-member">A Member Built by Its Owner's Initializer List</h3>
<p>A typed ring buffer is usually split in two. A non-template core holds the bytes and the indices, and works in units of <code>elem_size</code>, so its code is compiled once. A thin class template on top supplies the type, so each <code>Ring&lt;T&gt;</code> adds almost no code of its own. The template has to build its core from a value only it knows, <code>sizeof(T)</code>. By the time a constructor body runs, every member is already constructed (step 3 in <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>), and <code>RingCore</code> has no default constructor to run there anyway. So the initializer list is the only place to pass the arguments. This is the core from <a href="#/cpp-member-init/listorder">Declaration Order Decides When</a>, with <code>buf_</code> declared after <code>elem_</code> and <code>cap_</code>, the fix that section recommends:</p>
<pre><code>class RingCore {
public:
    RingCore(std::size_t elem_size, std::size_t capacity)
        : elem_(elem_size), cap_(capacity), buf_(elem_size * capacity) {}
    bool push(const void* e);            <span class="cm">// memcpy(buf_.data() + tail_ * elem_, e, elem_), as before</span>
private:
    std::size_t elem_, cap_;             <span class="cm">// offsets 0 and 8</span>
    std::size_t head_ = 0, tail_ = 0, count_ = 0;   <span class="cm">// offsets 16, 24, 32</span>
    std::vector&lt;unsigned char&gt; buf_;     <span class="cm">// offset 40, three 8 B pointers</span>
};

template &lt;class T&gt;
class Ring {
public:
    explicit Ring(std::size_t capacity) : core_(sizeof(T), capacity) {}
    bool push(const T&amp; v) { return core_.push(&amp;v); }
private:
    RingCore core_;
};

struct Quote { std::int64_t px; std::uint32_t qty; std::uint32_t venue; };   <span class="cm">// 16 B</span>
Ring&lt;Quote&gt; r(1024);</code></pre>
<p><code>core_(sizeof(T), capacity)</code> direct-initializes the member in place: <code>RingCore</code>'s constructor is called with <code>this</code> pointing inside the storage of the <code>Ring</code> being built. It is construction nested inside construction, and the order follows from the rules on this page:</p>
<ol>
<li>The storage for <code>r</code>, 64 B, already exists, reserved by <code>main</code>'s prologue, before any constructor runs.</li>
<li><code>Ring&lt;Quote&gt;::Ring(1024)</code> is called with <code>this = &amp;r</code>. Before its body, it builds its members. The only one is <code>core_</code>, at offset 0, so <code>RingCore(16, 1024)</code> is called with <code>this = &amp;r + 0</code>.</li>
<li>Inside <code>RingCore</code>, the members are built in declaration order. <code>elem_</code> and <code>cap_</code> come from the list. <code>head_</code>, <code>tail_</code> and <code>count_</code> aren't in the list, so they get their <code>= 0</code> default member initializers. <code>buf_</code> is built by the vector count constructor, <code>vector(size_type n)</code>, which makes one heap allocation of 16 B × 1024 slots = 16384 B and value-initializes every byte to zero.</li>
<li><code>RingCore</code>'s body runs, then <code>Ring</code>'s body.</li>
</ol>
<p>Destruction runs the same nesting inside out (<a href="#/cpp-objects/order">The Order of Bases and Members</a>): <code>~Ring</code>'s body, then <code>core_</code> is destroyed, which means <code>~RingCore</code>'s body and then <code>buf_</code>'s destructor, which frees the 16384 B. A traced build (<code>g++ -std=c++20 -O0</code>, prints added to each body) shows that every <code>this</code> is the same address:</p>
<pre><code>  RingCore body: this=0x7ffc77f4bdc0 elem_=16 cap_=1024 buf_.size()=16384
  Ring body: this=0x7ffc77f4bdc0 &amp;core_=0x7ffc77f4bdc0
  &amp;r=0x7ffc77f4bdc0 sizeof(r)=64
  ~Ring body
  ~RingCore body</code></pre>
<p>The layout explains the shared address. <code>sizeof(RingCore)</code> is 5 × 8 B of <code>size_t</code> plus 24 B of vector = 64 B, and <code>sizeof(Ring&lt;Quote&gt;)</code> is also 64 B, checked with <code>static_assert</code>. A class whose only member is <code>core_</code> has exactly the core's layout, so wrapping costs no bytes. At <code>-O2</code> it costs no calls either: <code>Ring</code>'s, <code>RingCore</code>'s and the vector's constructors all inline into <code>main</code>, which is left with <code>operator new</code>, a <code>memset</code> that zeroes the buffer, the call to <code>consume</code>, and the sized <code>operator delete</code>. <code>sizeof(T)</code> is a compile-time constant: <code>Quote</code> is 8 B + 4 B + 4 B = 16 B with no padding, and it reaches the core as the immediate in <code>mov esi, 16</code>.</p>
<pre><code><span class="cm">// g++ -std=c++17 -O0 -masm=intel -S, endbr64, directives and the canary check trimmed</span>
Ring&lt;Quote&gt;::Ring(unsigned long):
    push  rbp
    mov   rbp, rsp
    sub   rsp, 16
    mov   QWORD PTR -8[rbp], rdi      <span class="cm">// spill this</span>
    mov   QWORD PTR -16[rbp], rsi     <span class="cm">// spill capacity</span>
    mov   rax, QWORD PTR -8[rbp]
    mov   rdx, QWORD PTR -16[rbp]     <span class="cm">// 3rd argument: capacity</span>
    mov   esi, 16                     <span class="cm">// 2nd argument: sizeof(Quote), an immediate</span>
    mov   rdi, rax                    <span class="cm">// 1st argument: this of core_ = this + 0</span>
    call  RingCore::RingCore(unsigned long, unsigned long)
    leave
    ret

RingCore::RingCore(unsigned long, unsigned long):
    push  rbp
    mov   rbp, rsp
    push  rbx
    sub   rsp, 72
    mov   QWORD PTR -56[rbp], rdi     <span class="cm">// spill this</span>
    mov   QWORD PTR -64[rbp], rsi     <span class="cm">// spill elem_size</span>
    mov   QWORD PTR -72[rbp], rdx     <span class="cm">// spill capacity, rdx is free from here on</span>
    ...                               <span class="cm">// canary to -24[rbp]</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   rdx, QWORD PTR -64[rbp]     <span class="cm">// rdx = elem_size, used as scratch</span>
    mov   QWORD PTR [rax], rdx        <span class="cm">// elem_ = elem_size</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   rdx, QWORD PTR -72[rbp]
    mov   QWORD PTR 8[rax], rdx       <span class="cm">// cap_ = capacity</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   QWORD PTR 16[rax], 0        <span class="cm">// head_ = 0, the default member initializer</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   QWORD PTR 24[rax], 0        <span class="cm">// tail_ = 0</span>
    mov   rax, QWORD PTR -56[rbp]
    mov   QWORD PTR 32[rax], 0        <span class="cm">// count_ = 0</span>
    mov   rax, QWORD PTR -56[rbp]
    lea   rcx, 40[rax]                <span class="cm">// &amp;buf_ = this + 40, no memory access</span>
    lea   rax, -33[rbp]               <span class="cm">// the default allocator argument, a 1 B temporary</span>
    mov   QWORD PTR -32[rbp], rax
    mov   rax, QWORD PTR -64[rbp]
    imul  rax, QWORD PTR -72[rbp]     <span class="cm">// elem_size * capacity</span>
    lea   rdx, -33[rbp]               <span class="cm">// 3rd argument: const allocator&amp;</span>
    mov   rsi, rax                    <span class="cm">// 2nd argument: n</span>
    mov   rdi, rcx                    <span class="cm">// 1st argument: this of buf_</span>
    call  std::vector&lt;unsigned char&gt;::vector(unsigned long, std::allocator&lt;unsigned char&gt; const&amp;)
    lea   rax, -33[rbp]
    mov   rdi, rax
    call  std::__new_allocator&lt;unsigned char&gt;::~__new_allocator()   <span class="cm">// the allocator temporary dies</span>
    ...</code></pre>
<p>Five habits make this readable:</p>
<ul>
<li>At <code>-O0</code> GCC spills every incoming argument register to a stack slot and reloads it on each use (<a href="#/cpp-objects/ctor">A Constructor Fills In Reserved Storage</a>), using <code>rax</code> and <code>rdx</code> as scratch. That is why <code>rdx</code> holds <code>elem_size</code> a few lines after it arrived holding <code>capacity</code>: the capacity is safe in <code>-72[rbp]</code>, so the register is free.</li>
<li>System V passes integer and pointer arguments in <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, <code>r9</code>, and <code>this</code> is always the first, because a member function is compiled as a free function with <code>this</code> as an extra first parameter. <code>RingCore(this, elem_size, capacity)</code> arrives in <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, and the vector constructor gets <code>&amp;buf_</code>, <code>n</code> and the allocator's address in the same three.</li>
<li>A member's <code>this</code> is its owner's <code>this</code> plus the member's offset. For <code>core_</code> the offset is 0, so <code>Ring</code> passes its own <code>this</code> through. For <code>buf_</code> it is 40, hence <code>lea rcx, 40[rax]</code>. <code>lea</code> (load effective address) computes an address with the addressing hardware and stores it in a register without touching memory, so it is plain pointer arithmetic.</li>
<li><code>imul rax, QWORD PTR -72[rbp]</code> multiplies <code>rax</code> by an operand loaded from memory, here <code>elem_size * capacity</code> with the capacity read from its spill slot.</li>
<li>The vector constructor is declared <code>vector(size_type n, const allocator_type&amp; a = allocator_type())</code>. A default argument is filled in by the caller, so <code>RingCore</code>'s constructor builds an empty <code>std::allocator&lt;unsigned char&gt;</code> temporary in a 1 B slot at <code>-33[rbp]</code>, passes its address, and destroys it once the member's initialization is done. <code>std::allocator</code> is empty, so this is free at <code>-O2</code>.</li>
</ul>
<p>The frames themselves are worth one look. <code>main</code> is <code>Ring&lt;Quote&gt; r(1024); consume(r);</code>, with <code>consume</code> defined in another file. Its prologue is <code>push rbp</code>, <code>push rbx</code>, <code>sub rsp, 88</code>, which puts <code>rsp</code> 8 B + 88 B = 96 B below <code>rbp</code>, a multiple of 16 B, so the stack stays 16 B aligned at each call:</p>
<div class="tbl"><table>
<thead><tr><th>Bytes below <code>rbp</code></th><th>Size (B)</th><th>Contents</th><th>Why it is there</th></tr></thead>
<tbody>
<tr><td>1 to 8 (<code>-8[rbp]</code>)</td><td>8</td><td>Saved <code>rbx</code></td><td><code>rbx</code> is callee-saved, and <code>main</code> uses it on the cleanup path: if <code>consume</code> throws, the landing pad keeps the in-flight exception pointer in <code>rbx</code> while it calls <code>~Ring()</code>, then passes it to <code>_Unwind_Resume</code>.</td></tr>
<tr><td>9 to 16</td><td>8</td><td>Unused</td><td>Left empty by GCC's frame layout.</td></tr>
<tr><td>17 to 24 (<code>-24[rbp]</code>)</td><td>8</td><td>Stack canary, copied from <code>fs:40</code></td><td>Ubuntu's GCC enables <code>-fstack-protector-strong</code> by default, and it guards any function that takes a local's address, as <code>main</code> does with <code>&amp;r</code>. It isn't in the code.</td></tr>
<tr><td>25 to 32</td><td>8</td><td>Unused</td><td>Left empty by GCC's frame layout.</td></tr>
<tr><td>33 to 96 (<code>-96[rbp]</code>)</td><td>64</td><td><code>r</code>, with <code>core_</code> at offset 0 and <code>buf_</code>'s three pointers at offsets 40 to 63</td><td><code>lea rax, -96[rbp]</code> passes it as <code>this</code> to <code>Ring(1024)</code>, <code>consume</code> and <code>~Ring()</code>.</td></tr>
</tbody>
</table></div>
<p><code>RingCore</code>'s constructor has a frame of its own, 80 B below its <code>rbp</code>: saved <code>rbx</code> at <code>-8[rbp]</code>, its canary at <code>-24[rbp]</code> (it takes the allocator temporary's address), a copy of that temporary's address at <code>-32[rbp]</code> that nothing reads, the 1 B allocator at <code>-33[rbp]</code>, and the three spilled arguments at <code>-56[rbp]</code>, <code>-64[rbp]</code> and <code>-72[rbp]</code>. Its <code>rbx</code> plays the same part: if the vector's allocation throws, the landing pad holds the exception in <code>rbx</code> while it destroys the allocator temporary. To check all of this yourself, compile the snippet with <code>g++ -std=c++17 -O0 -masm=intel -S</code> and pipe it through <code>c++filt</code>.</p>

<p class="refs">References: ISO C++20 [class.base.init], [class.mem] (default member initializers), [except.ctor] (delegating constructors that throw) · libstdc++ 15 bits/stl_vector.h · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · the examples also compiled with -std=c++17 -Wall (run at -O0, assembly at -O1 -fno-inline or -O0 as labeled), and Clang 21.1.8 for its warnings · Delegating Constructors and A Member Built by Its Owner's Initializer List also compiled with -std=c++20 on Clang 21.1.8, and A Member Built by Its Owner's Initializer List with GCC 15.2 at -std=c++14 and -std=c++17 -O0 (with and without -fno-elide-constructors) and -std=c++20 -O2 -fsanitize=address,undefined, sizes checked with static_assert</p>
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
<li><strong>Which constructor does the work.</strong> <code>FixSession s;</code> calls <code>FixSession()</code>, which delegates to <code>FixSession(10)</code>. A delegating constructor's list can't name members (<a href="#/cpp-member-init/delegate">Delegating Constructors</a>), so every member is built by the target, with <code>hb_s</code> = 10 s.</li>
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
