/* Page of the region C++ Objects and Construction (cpph), registered with addPages().
   Delegating Constructors and Nested Members: delegating constructors, a member built by its owner's initializer list.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-delegate",
  region: "cpph",
  title: "Delegating Constructors and Nested Members",
  sections: [
    { id: "delegate", label: "Delegating Constructors" },
    { id: "member", label: "A Member Built by Its Owner's Initializer List" }
  ],
  body: `
<p>A constructor's initializer list can start another constructor in two ways. It can hand the whole job to a second constructor of the same class, or it can build a member whose own constructor does real work. This page traces both down to the calls and the <code>this</code> pointers, including what gets destroyed when one of them throws. "Step 3" is again the part of a constructor call that builds the members (<a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>). The next page, <a href="#/cpp-init-forms">Default, Value and Zero Initialization</a>, turns to the spellings of an initializer and what each one does.</p>

<h3 id="sec-delegate">Delegating Constructors</h3>
<p>Classes with several constructors share setup code. Before C++11 the usual answer was a private <code>init()</code> member function called from every constructor body, and <a href="#/cpp-member-init">Member Initializer Lists</a> shows what that costs: by the time a body runs, step 3 has already default-constructed every member, so <code>init()</code> assigns over them (the double construction from <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>), and const and reference members can't be set from it at all. A delegating constructor names another constructor of the same class as its whole initializer list, so the shared code runs as a real constructor, in place of steps 2 and 3:</p>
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
<p>The call goes to the target's C1 symbol, which GCC defines as an alias of C2 since <code>Conn</code> has no virtual bases (<a href="#/cpp-ctor/ctor">A Constructor Fills In Reserved Storage</a>). Without <code>-fno-inline</code>, GCC inlines the target and the call disappears. The landing pad is the interesting part. A non-delegating constructor's pad destroys only the members built so far, as in the <code>Engine</code> practice problem on <a href="#/cpp-ctor/practice">Constructors and Destructors</a>. This one calls the complete destructor, <code>~Conn()</code>, because the standard says an object counts as constructed once any constructor of it, here the target, has completed. If the delegating body then throws, the object's destructor runs. A trace with <code>Tag</code> members that print shows the difference:</p>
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
<p>A typed ring buffer is usually split in two. A non-template core holds the bytes and the indices, and works in units of <code>elem_size</code>, so its code is compiled once. A thin class template on top supplies the type, so each <code>Ring&lt;T&gt;</code> adds almost no code of its own. The template has to build its core from a value only it knows, <code>sizeof(T)</code>. By the time a constructor body runs, every member is already constructed (step 3 in <a href="#/cpp-member-init/init">Initializer Lists Versus Assignment in the Body</a>), and <code>RingCore</code> has no default constructor to run there anyway. So the initializer list is the only place to pass the arguments. This is the core from <a href="#/cpp-member-order/listorder">Declaration Order Decides When</a>, with <code>buf_</code> declared after <code>elem_</code> and <code>cap_</code>, the fix that section recommends:</p>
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
<p><code>core_(sizeof(T), capacity)</code> direct-initializes the member in place: <code>RingCore</code>'s constructor is called with <code>this</code> pointing inside the storage of the <code>Ring</code> being built. It is construction nested inside construction, and the order follows from the rules on the last two pages:</p>
<ol>
<li>The storage for <code>r</code>, 64 B, already exists, reserved by <code>main</code>'s prologue, before any constructor runs.</li>
<li><code>Ring&lt;Quote&gt;::Ring(1024)</code> is called with <code>this = &amp;r</code>. Before its body, it builds its members. The only one is <code>core_</code>, at offset 0, so <code>RingCore(16, 1024)</code> is called with <code>this = &amp;r + 0</code>.</li>
<li>Inside <code>RingCore</code>, the members are built in declaration order. <code>elem_</code> and <code>cap_</code> come from the list. <code>head_</code>, <code>tail_</code> and <code>count_</code> aren't in the list, so they get their <code>= 0</code> default member initializers. <code>buf_</code> is built by the vector count constructor, <code>vector(size_type n)</code>, which makes one heap allocation of 16 B × 1024 slots = 16384 B and value-initializes every byte to zero.</li>
<li><code>RingCore</code>'s body runs, then <code>Ring</code>'s body.</li>
</ol>
<p>Destruction runs the same nesting inside out (<a href="#/cpp-ctor/order">The Order of Bases and Members</a>): <code>~Ring</code>'s body, then <code>core_</code> is destroyed, which means <code>~RingCore</code>'s body and then <code>buf_</code>'s destructor, which frees the 16384 B. A traced build (<code>g++ -std=c++20 -O0</code>, prints added to each body) shows that every <code>this</code> is the same address:</p>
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
<li>At <code>-O0</code> GCC spills every incoming argument register to a stack slot and reloads it on each use (<a href="#/cpp-ctor/ctor">A Constructor Fills In Reserved Storage</a>), using <code>rax</code> and <code>rdx</code> as scratch. That is why <code>rdx</code> holds <code>elem_size</code> a few lines after it arrived holding <code>capacity</code>: the capacity is safe in <code>-72[rbp]</code>, so the register is free.</li>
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

<p class="refs">References: ISO C++20 [class.base.init], [except.ctor] (delegating constructors that throw) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, x86-64, runnable programs checked with -fsanitize=address,undefined on glibc 2.43 · Delegating Constructors and A Member Built by Its Owner's Initializer List also compiled with -std=c++20 on Clang 21.1.8, and A Member Built by Its Owner's Initializer List with GCC 15.2 at -std=c++14 and -std=c++17 -O0 (with and without -fno-elide-constructors) and -std=c++20 -O2 -fsanitize=address,undefined, sizes checked with static_assert</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A process opens a shared-memory ring at startup and retries forever when construction fails. A bad configuration value makes every attempt throw. How long after the first attempt does <code>open_shm</code> first fail for lack of a file descriptor, and why does the version with a delegating constructor never run out?</p><pre><code>class ShmRing {                                  <span class="cm">// version A</span>
    int fd_;
    std::size_t bytes_;
public:
    ShmRing(const char* name, std::size_t bytes) : fd_(open_shm(name)), bytes_(bytes) {
        if (bytes % 4096 != 0) throw std::invalid_argument("size");
    }
    ~ShmRing() { close(fd_); }
};

class ShmRing {                                  <span class="cm">// version B</span>
    int fd_;
    std::size_t bytes_;
    ShmRing(int fd, std::size_t bytes) : fd_(fd), bytes_(bytes) {}
public:
    ShmRing(const char* name, std::size_t bytes) : ShmRing(open_shm(name), bytes) {
        if (bytes % 4096 != 0) throw std::invalid_argument("size");
    }
    ~ShmRing() { close(fd_); }
};</code></pre><p>Given:</p><ul><li>The configured size is 1,000,000 B</li><li><code>open_shm</code> returns a new file descriptor, or fails when the process is at its limit</li><li>Descriptor limit: 1,024 per process (the usual Linux soft limit)</li><li>37 descriptors are already open before the first attempt, and nothing else opens or closes any</li><li>The first attempt is at time 0 s, and each later one comes 0.25 s after the one before</li><li>The caller catches the exception and does nothing else</li></ul>`,
        a: `<ol class="steps">
<li><strong>Every attempt throws.</strong> 1,000,000 B is not a multiple of 4,096 B (4,096 B × 244 = 999,424 B, which leaves 576 B), so the body throws after <code>open_shm</code> has already succeeded.</li>
<li><strong>Version A: who closes the descriptor?</strong> The exception leaves an ordinary constructor before it finishes, so the <code>ShmRing</code> object never existed and its destructor doesn't run. Only the members already built are destroyed, and <code>fd_</code> is an <code>int</code>, whose destruction does nothing. Nobody calls <code>close</code>, so each attempt leaks 1 descriptor.</li>
<li><strong>Attempts until the limit.</strong> The attempts that can still get a descriptor are:
<div class="math chain"><span>\\(\\displaystyle N = \\frac{1024\\ \\text{descriptors} - 37\\ \\text{descriptors}}{1\\ \\text{descriptor per attempt}} \\)</span><span>\\(\\displaystyle = 987\\ \\text{attempts} \\)</span></div>
So attempts 1 to 987 open one each, and attempt 988 is the first where <code>open_shm</code> fails.</li>
<li><strong>When that happens.</strong> Attempt 1 is at 0 s, so attempt 988 comes 987 intervals later:
<div class="math chain"><span>\\(\\displaystyle t = (988 - 1)\\ \\text{intervals} \\times \\frac{0.25\\ \\text{s}}{1\\ \\text{interval}} \\)</span><span>\\(\\displaystyle = \\mathbf{246.75}\\ \\textbf{s} \\)</span></div>
After about 4 minutes the process can't open anything, so its log files and sockets fail too, far from the real cause.</li>
<li><strong>Version B: the object already exists.</strong> The public constructor delegates to the private one, which runs to completion and stores the descriptor. The language counts an object as constructed once any of its constructors has completed, so when the delegating body then throws, the compiler's landing pad calls the full destructor <code>~ShmRing()</code>, which closes <code>fd_</code>. Each attempt opens 1 descriptor and closes 1, so the count returns to 37 every time and the process <strong>never runs out</strong>.</li>
<li><strong>The general rule.</strong> A constructor that acquires a raw resource and then does something that can throw leaks it, unless the resource already has an owner. Delegation makes the object itself the owner. A small RAII member that closes the descriptor in its own destructor works too, because completed members are always destroyed, and it scales better when a class holds several resources.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>An order gateway holds two typed rings, each a thin template over the same byte-level core. For one <code>Gateway g;</code>, find the <code>this</code> pointer each constructor and each <code>buf_</code> receives, the size of <code>g</code>, and the heap bytes requested. Then suppose the second ring's allocation throws <code>std::bad_alloc</code>: what runs, and what leaks?</p><pre><code>class RingCore {
    std::size_t elem_, cap_;
    std::size_t head_ = 0, tail_ = 0, count_ = 0;
    std::vector&lt;unsigned char&gt; buf_;
public:
    RingCore(std::size_t elem, std::size_t cap) : elem_(elem), cap_(cap), buf_(elem * cap) {}
    ~RingCore() {}
};
template &lt;class T&gt; class Ring {
    RingCore core_;
public:
    explicit Ring(std::size_t cap) : core_(sizeof(T), cap) {}
    ~Ring() {}
};
struct Exec { std::uint64_t id; std::int64_t px; std::uint64_t ts; std::uint32_t qty, venue; std::uint64_t client; };
struct Ack  { std::uint64_t id, ts; std::uint32_t code; };
class Gateway {
    std::uint64_t seq_ = 1;
    Ring&lt;Exec&gt; execs_;
    Ring&lt;Ack&gt;  acks_;
public:
    Gateway() : execs_(4096), acks_(512) {}
    ~Gateway() {}
};</code></pre><p>Given:</p><ul><li><code>g</code> is a local at address <code>0x7ffd3a41e0d0</code></li><li>x86-64 Linux, Itanium C++ ABI: members in declaration order, each aligned to its own alignment, and the size rounded up to the largest alignment</li><li><code>size_t</code>, <code>uint64_t</code>, <code>int64_t</code> and pointers are 8 B, <code>uint32_t</code> is 4 B, each aligned to its size</li><li><code>std::vector</code> is three pointers, and <code>vector(n)</code> makes one allocation of n elements</li><li>Count the bytes passed to <code>operator new</code>, not malloc's overhead</li></ul>`,
        a: `<ol class="steps">
<li><strong>Element sizes.</strong> <code>Exec</code> has no gaps. <code>Ack</code> ends after 20 B and is rounded up to a multiple of its 8 B alignment.
<div class="math chain"><span>\\(\\displaystyle \\text{Exec} = 8\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} + 2 \\times 4\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 40\\ \\text{B} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\text{Ack} = 2 \\times 8\\ \\text{B} + 4\\ \\text{B} + 4\\ \\text{B padding} \\)</span><span>\\(\\displaystyle = 24\\ \\text{B} \\)</span></div></li>
<li><strong>Ring size.</strong> <code>RingCore</code> is five <code>size_t</code> and a vector, with <code>buf_</code> at offset 5 × 8 B = 40 B. <code>Ring&lt;T&gt;</code> has <code>core_</code> as its only member, at offset 0 B, so it has the same size.
<div class="math chain"><span>\\(\\displaystyle \\text{RingCore} = 5 \\times 8\\ \\text{B} + 3 \\times 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 64\\ \\text{B} \\)</span></div></li>
<li><strong>Gateway's layout.</strong> <code>seq_</code> is at 0 B, <code>execs_</code> at 8 B, and <code>acks_</code> at 8 B + 64 B = 72 B.
<div class="math chain"><span>\\(\\displaystyle \\text{Gateway} = 8\\ \\text{B} + 64\\ \\text{B} + 64\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{136}\\ \\textbf{B} \\)</span></div></li>
<li><strong>The this pointers.</strong> A member's <code>this</code> is its owner's <code>this</code> plus the member's offset, so with the offsets in hex:
<ul><li><code>Gateway</code>: <strong><code>0x7ffd3a41e0d0</code></strong></li><li><code>execs_</code> and its <code>core_</code>, at +0x8: <strong><code>0x7ffd3a41e0d8</code></strong></li><li>The <code>buf_</code> of <code>execs_</code>, at +0x8 + 0x28: <strong><code>0x7ffd3a41e100</code></strong></li><li><code>acks_</code> and its <code>core_</code>, at +0x48: <strong><code>0x7ffd3a41e118</code></strong></li><li>The <code>buf_</code> of <code>acks_</code>, at +0x48 + 0x28: <strong><code>0x7ffd3a41e140</code></strong></li></ul></li>
<li><strong>Heap bytes.</strong> Each core makes one allocation:
<div class="math chain"><span>\\(\\displaystyle H = 4096 \\times 40\\ \\text{B} + 512 \\times 24\\ \\text{B} \\)</span><span>\\(\\displaystyle = 163{,}840\\ \\text{B} + 12{,}288\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{176{,}128}\\ \\textbf{B} \\)</span></div></li>
<li><strong>If the second allocation throws.</strong> The exception leaves the constructor of the <code>buf_</code> in <code>acks_</code>, so that vector, its <code>RingCore</code>, the <code>Ring&lt;Ack&gt;</code> and the <code>Gateway</code> were never finished, and none of their destructors run. Each enclosing constructor destroys only the members it had completed:
<ul><li><code>RingCore</code> had completed five integers, which need no destruction.</li><li><code>Ring&lt;Ack&gt;</code> had completed nothing.</li><li><code>Gateway</code> had completed <code>seq_</code>, an integer, and <code>execs_</code>. So <code>~Ring&lt;Exec&gt;</code> runs, then <code>~RingCore</code>, then the vector's destructor, which frees the 163,840 B.</li></ul>
<code>~Gateway</code> never runs, and <strong>nothing leaks</strong>, because the only resource acquired belonged to a member that was complete. If <code>RingCore</code> held a raw <code>new[]</code> pointer beside another throwing member, instead of a vector, the same path would leak it.</li>
</ol>`
      }
    ]
  }
}
]);
