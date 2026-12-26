/* Page of the region C++ Memory and Ownership (cppm), registered with addPages().
   Object Lifetime and RAII: why vector needs a destructor, copies, moves, the rules of three, five and zero, unwinding.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppm", [
{
  id: "cpp-lifetime",
  region: "cppm",
  title: "Object Lifetime and RAII",
  sections: [{ id: "handle", label: "A Vector Is a Handle to Heap Memory" }, { id: "dtor", label: "Why the Class Needs a Destructor" }, { id: "copy", label: "Shallow Copies and Double Frees" }, { id: "assign", label: "Copy Assignment and Copy-and-Swap" }, { id: "move", label: "Move Operations and noexcept" }, { id: "rules", label: "The Rules of Three, Five, and Zero" }, { id: "implicit", label: "What the Compiler Generates" }, { id: "unwind", label: "Destructors on Every Exit Path" }, { id: "minimal", label: "A Minimal Vector" }],
  body: `
<p>This page derives the special member functions (destructor, copy and move constructors, copy and move assignment) from one example: a class that owns a heap buffer, as <code>std::vector</code> does. Each one exists because, without it, the compiler's default behavior breaks something specific. It builds on <a href="#/cpp-ctor/life">where constructors and destructors run</a> and <a href="#/cpp-copies/moves">what a move copies</a>.</p>

<h3 id="sec-handle">A Vector Is a Handle to Heap Memory</h3>
<p>An object's size is fixed at compile time, because the compiler has to know how much stack to reserve and at which offset each member sits. A vector's element count is only known at run time and can grow. So a <code>std::vector</code> can't contain its elements. It is a small fixed-size handle that points at a buffer on the heap. In libstdc++ the handle is three pointers, declared in <code>_Vector_impl_data</code> in <code>bits/stl_vector.h</code>:</p>
<pre><code>pointer _M_start;            <span class="cm">// first element</span>
pointer _M_finish;           <span class="cm">// one past the last element</span>
pointer _M_end_of_storage;   <span class="cm">// one past the end of the buffer</span>

static_assert(sizeof(std::vector&lt;uint64_t&gt;) == 24);   <span class="cm">// for every T</span></code></pre>
<p><code>size()</code> is <code>_M_finish - _M_start</code> and <code>capacity()</code> is <code>_M_end_of_storage - _M_start</code>, so neither is stored. The handle lives wherever you declared the vector, and the elements are always somewhere else, in a block the allocator got through <code>operator new</code> and <code>malloc</code> (traced on <a href="#/cpp-heap/new">Heap Allocation</a>):</p>
<div class="tbl"><table>
<tr><th>Where <code>std::vector&lt;uint64_t&gt; v</code> is declared</th><th>Where the 24 B handle lives</th><th>Where the elements live</th></tr>
<tr><td>Local variable in a function</td><td>That function's stack frame</td><td>A heap block</td></tr>
<tr><td>Member of a struct</td><td>Inside each struct object, wherever that object is</td><td>A heap block per object</td></tr>
<tr><td>Global or <code>static</code></td><td><code>.bss</code> (the default constructor is <code>constexpr</code>, so it is zero-initialized at load time)</td><td>A heap block, allocated on first insert</td></tr>
<tr><td>Element of a <code>std::vector&lt;std::vector&lt;uint64_t&gt;&gt;</code></td><td>Inside the outer vector's heap buffer</td><td>A separate heap block per inner vector</td></tr>
<tr><td><code>new std::vector&lt;uint64_t&gt;</code></td><td>Its own 24 B heap block</td><td>Another heap block</td></tr>
</table></div>
<p>The split between a handle and the storage it points to is the whole story of this page. The compiler manages the handle's storage automatically, popping it with the stack frame or freeing it with the enclosing object. It knows nothing about the buffer the handle points to. Every special member function exists to keep the buffer's lifetime tied to the handle's. <code>std::string</code>, <code>std::unique_ptr</code>, <code>std::function</code> and every node container have the same shape (sizes on <a href="#/cpp-containers/sizes">Vectors, Strings and Arrays in Memory</a>).</p>

<h3 id="sec-dtor">Why the Class Needs a Destructor</h3>
<p>Write the handle as a plain struct and see what goes wrong. When a local <code>Buf</code> goes out of scope, the compiler reclaims its 24 B by moving the stack pointer, which costs nothing and does nothing to the heap. A 4096 B buffer (512 elements of 8 B) stays allocated with no pointer left to it, a leak on every call. In C you would write <code>free(b.first)</code> before every return, and forget one. A destructor is the function the compiler calls on every path that ends the object's lifetime, so writing the <code>free</code> once, in the destructor, covers them all:</p>
<pre><code>struct Buf {
    uint64_t* first;
    uint64_t* last;
    uint64_t* cap;
    explicit Buf(std::size_t n) : first(new uint64_t[n]()), last(first + n), cap(first + n) {}
    ~Buf() { delete[] first; }      <span class="cm">// the buffer dies with the handle</span>
};</code></pre>
<p>This pairing, acquiring in a constructor and releasing in the destructor, is called RAII (resource acquisition is initialization). It is not a runtime mechanism: there is no reference count or collector. The compiler sees the scope, inserts a call to <code>~Buf</code>, and the generated code is the same <code>operator delete</code> call you would have written by hand. The resource can be anything with an acquire and a release, such as a file descriptor, a lock (<code>std::lock_guard</code>), or a slot in a preallocated pool.</p>
<p>The destructor fixes the leak, but it creates a new problem: the struct still lets the compiler copy it, and the compiler's copy knows nothing about the buffer.</p>

<h3 id="sec-copy">Shallow Copies and Double Frees</h3>
<p>If a class doesn't declare a copy constructor, the compiler writes one that copies each member. For <code>Buf</code> that means copying three pointers, so the copy points at the same buffer as the original. Both objects now believe they own it, and both destructors will free it:</p>
<pre><code>int main() {
    Buf a(512);
    {
        Buf b = a;          <span class="cm">// implicit copy constructor: copies the 3 pointers</span>
    }                       <span class="cm">// ~Buf on b frees the buffer</span>
    a.first[0] = 1;         <span class="cm">// use after free</span>
}                           <span class="cm">// ~Buf on a frees it again</span></code></pre>
<p>Built with <code>-fsanitize=address</code>, the write is caught first. ASan keeps freed blocks in quarantine and marks their shadow bytes <code>fd</code>, so the first touch of the dead buffer reports where it was allocated and freed:</p>
<pre><code>ERROR: AddressSanitizer: heap-use-after-free on address 0x7a79a5be0100 ...
WRITE of size 8 at 0x7a79a5be0100 thread T0
0x7a79a5be0100 is located 0 bytes inside of 4096-byte region [0x7a79a5be0100,0x7a79a5be1100)
freed by thread T0 here:
    #0 operator delete[](void*)
previously allocated by thread T0 here:
    #0 operator new[](unsigned long)</code></pre>
<p>Without the write, the second <code>delete[]</code> is reported as <code>attempting double-free on 0x6e200bde0100</code>, with the same two stacks. Without ASan the outcome depends on the allocator and the optimizer, which is why this bug survives testing. Built at <code>-O0</code> against glibc 2.43, a 512 B buffer sits in the thread's tcache after the first free and the second free aborts with <code>free(): double free detected in tcache 2</code>, while the 4096 B buffer here has merged into the top chunk and aborts with <code>double free or corruption (top)</code> (the bins are explained on <a href="#/cpp-malloc/bins">Heap Allocation</a>). At <code>-O2</code> the same program exits 0 and prints nothing: GCC sees a <code>new[]</code> whose memory never escapes, deletes the allocation and both frees, and the undefined behavior vanishes from the binary.</p>
<p>The fix follows from the cause. The copy must get its own buffer with its own copy of the elements, a deep copy, so that each destructor frees a different block:</p>
<pre><code>Buf(const Buf&amp; o) : first(new uint64_t[o.size()]), last(first + o.size()), cap(last) {
    std::copy(o.first, o.last, first);
}
std::size_t size() const { return last - first; }</code></pre>
<p>This is what <code>vector</code>'s copy constructor does: one allocation of <code>size()</code> elements and an element-by-element copy (a single <code>memcpy</code> for trivially copyable <code>T</code>). That cost is why copies of large containers are expensive and why the next sections are about avoiding them.</p>

<h3 id="sec-assign">Copy Assignment and Copy-and-Swap</h3>
<p>Assignment, <code>a = b</code> on two objects that already exist, is a separate function from the copy constructor, and the implicit version has the same flaw: it copies the pointers, so <code>a</code>'s old buffer leaks and the new one is shared. Writing it by hand is harder than the constructor, because <code>a</code> already owns a buffer that must be released. The obvious version has two bugs:</p>
<pre><code>Buf&amp; operator=(const Buf&amp; o) {          <span class="cm">// wrong: shown for its bugs</span>
    delete[] first;                      <span class="cm">// step 1: free our buffer</span>
    first = new uint64_t[o.size()];      <span class="cm">// step 2: may throw std::bad_alloc</span>
    std::copy(o.first, o.last, first);   <span class="cm">// step 3</span>
    last = cap = first + o.size();
    return *this;
}</code></pre>
<ul>
<li><strong>Self-assignment</strong> (<code>a = a</code>, which happens through aliases such as <code>v[i] = v[j]</code>) frees the buffer in step 1 and then reads <code>o.first</code>, which is the same freed buffer, in steps 2 and 3. Worse, <code>o.size()</code> is computed from dangling pointers.</li>
<li><strong>A throwing allocation</strong> in step 2 leaves <code>first</code> pointing at the block freed in step 1. When the exception unwinds and <code>~Buf</code> runs, it frees that block a second time.</li>
</ul>
<p>Both bugs come from destroying the old state before the new state is safely built. Reversing the order fixes both, and the copy-and-swap idiom does it with code you already have: take the argument by value, which runs the copy constructor (all allocation happens there, before <code>*this</code> is touched), then swap the three pointers, which can't fail. The parameter now holds the old buffer, and its destructor frees it when the function returns:</p>
<pre><code>void swap(Buf&amp; o) noexcept {
    std::swap(first, o.first);
    std::swap(last, o.last);
    std::swap(cap, o.cap);
}
Buf&amp; operator=(Buf o) noexcept {     <span class="cm">// o is a copy (or, given an rvalue, a move)</span>
    swap(o);
    return *this;
}                                     <span class="cm">// ~Buf on o frees our old buffer</span></code></pre>
<p>Self-assignment is now merely wasteful (a copy, then a swap), and if the copy throws, <code>*this</code> was never modified, which is the strong exception guarantee. The cost is that it always allocates. <code>std::vector</code>'s own copy assignment (in <code>bits/vector.tcc</code>) checks <code>__x.size() &gt; capacity()</code> and, when the existing buffer is big enough, copies the elements into it with no allocation, trading the strong guarantee for speed. In a hot loop that reassigns a same-sized container, that difference is one <code>malloc</code> and one <code>free</code> per assignment.</p>

<h3 id="sec-move">Move Operations and noexcept</h3>
<p>With a deep copy, returning a <code>Buf</code> from a function where NRVO doesn't apply, or inserting a temporary into a container, allocates and copies a buffer that the source is about to free anyway. A move constructor handles exactly that case: when the source is an rvalue (<a href="#/cpp-copies/moves">value categories</a>), the new object takes the source's buffer instead of copying it. Taking it means copying the three pointers, and then the source must be left owning nothing, because its destructor still runs. If it kept its pointers, the destructor would free the buffer the new object now owns, the same double free as the shallow copy. Setting them to null makes that destructor's <code>delete[]</code> a no-op:</p>
<pre><code>Buf(Buf&amp;&amp; o) noexcept
    : first(std::exchange(o.first, nullptr)),
      last(std::exchange(o.last, nullptr)),
      cap(std::exchange(o.cap, nullptr)) {}</code></pre>
<p>That is why a moved-from <code>std::vector</code> is empty: <code>data()</code> is null and <code>size()</code> and <code>capacity()</code> are 0. With copy-and-swap, the by-value <code>operator=(Buf o)</code> already serves as move assignment too, since passing an rvalue move-constructs <code>o</code>.</p>
<p>The <code>noexcept</code> is not decoration. When <code>push_back</code> finds the buffer full, <code>vector</code> allocates a bigger one and transfers the old elements, and the standard promises that if this throws, the vector is left exactly as it was (the strong guarantee). With copies that is easy: if the 700th copy throws, destroy the 699 new copies, free the new buffer, and the old buffer is untouched. With moves it isn't: the first 699 old elements have already been emptied, and moving them back could throw too. So <code>vector</code> moves elements only if the move constructor is declared not to throw, and copies them otherwise. libstdc++ expresses the choice in <code>bits/vector.tcc</code>: <code>_M_realloc_append</code> relocates (move, then destroy the source) when <code>_S_use_relocate()</code> says the move is nothrow, and otherwise calls <code>__uninitialized_move_if_noexcept_a</code>, which uses <code>std::move_if_noexcept</code>. That function returns <code>T&amp;&amp;</code> when <code>T</code>'s move constructor is <code>noexcept</code> (or there is no copy constructor) and <code>const T&amp;</code> otherwise. Counting the constructor calls while pushing 1000 elements into an empty vector (with <code>emplace_back(i)</code>, so no temporary is moved in) shows the difference:</p>
<pre><code>template &lt;bool NX&gt;
struct Order {
    long id;
    Order(long i) : id(i) {}
    Order(const Order&amp; o) : id(o.id) { ++copies; }
    Order(Order&amp;&amp; o) noexcept(NX) : id(o.id) { ++moves; }
};

<span class="cm">// output, GCC 15 and libstdc++ 15</span>
noexcept move:         copies=0 moves=1023 cap=1024
potentially-throwing:  copies=1023 moves=0 cap=1024</code></pre>
<p>The 1023 transfers are 1 + 2 + 4 + ... + 512, one batch per doubling of the capacity. Without <code>noexcept</code>, every one of them is a full copy, and for a type holding a string or a vector that is a heap allocation per element per reallocation. Implicitly generated move constructors are <code>noexcept</code> automatically when every member's move is, which is one more reason to let the compiler write them.</p>

<h3 id="sec-rules">The Rules of Three, Five, and Zero</h3>
<p>The sections above show that the special members come as a set. A class needs a user-written destructor only because it owns something the compiler doesn't know about, and in that case the compiler's member-wise copy is wrong too, for the same reason. That gives the three rules:</p>
<ul>
<li><strong>Rule of three</strong> (C++98): if a class needs a user-written destructor, copy constructor or copy assignment, it needs all three, because each one is a consequence of owning a resource through a member the compiler copies shallowly.</li>
<li><strong>Rule of five</strong> (C++11): add the move constructor and move assignment. Declaring any of the three suppresses the implicit moves (next section), so a class that writes only the three is correct but copies wherever it could have moved.</li>
<li><strong>Rule of zero</strong>: a class that doesn't manage a resource directly should declare none of the five. Hold the resource in a member that already manages it (<code>std::vector</code>, <code>std::string</code>, <code>std::unique_ptr</code>), and the implicit member-wise operations call those members' correct operations. The result is correct, <code>noexcept</code> where possible, and often trivially copyable when the members are. Ownership types are covered on <a href="#/cpp-smart/unique">Smart Pointers</a>.</li>
</ul>
<p>In practice only a few classes in a codebase follow the rule of five (the ones that wrap a raw resource, like a pool or a mapped file), and everything else follows the rule of zero by composing them. A class that must not be copied at all, such as one holding a mutex or a pinned DMA buffer, declares <code>T(const T&amp;) = delete;</code> and <code>T&amp; operator=(const T&amp;) = delete;</code>.</p>

<h3 id="sec-implicit">What the Compiler Generates</h3>
<p>The compiler writes each special member function only when the class doesn't declare it, and the rules for when it stops are designed around the reasoning above. A user-declared destructor or copy operation is evidence that the class manages a resource, so the compiler won't guess how to move it, and drops the implicit moves. A user-declared move operation means the class has deliberately defined what a transfer means, so a member-wise copy is assumed wrong and the implicit copies are deleted. Declaring a function as <code>= default</code> or <code>= delete</code> still counts as declaring it.</p>
<p>The table reads by row: find what the class declares, and each cell says what happens to that member. "Implicit" means the compiler declares and defines it (member-wise). "Deprecated" means it is still implicit, but C++11 deprecated relying on it. "Not declared" means it doesn't exist at all. "Deleted" means it is declared as deleted, so using it is a compile error.</p>
<div class="tbl"><table>
<tr><th>What the class declares</th><th>Default constructor</th><th>Destructor</th><th>Copy constructor</th><th>Copy assignment</th><th>Move constructor</th><th>Move assignment</th></tr>
<tr><td>Nothing</td><td>Implicit</td><td>Implicit</td><td>Implicit</td><td>Implicit</td><td>Implicit</td><td>Implicit</td></tr>
<tr><td>A constructor other than copy or move</td><td>Not declared</td><td>Implicit</td><td>Implicit</td><td>Implicit</td><td>Implicit</td><td>Implicit</td></tr>
<tr><td>Destructor</td><td>Implicit</td><td>Yours</td><td>Implicit, deprecated</td><td>Implicit, deprecated</td><td>Not declared</td><td>Not declared</td></tr>
<tr><td>Copy constructor</td><td>Not declared</td><td>Implicit</td><td>Yours</td><td>Implicit, deprecated</td><td>Not declared</td><td>Not declared</td></tr>
<tr><td>Copy assignment</td><td>Implicit</td><td>Implicit</td><td>Implicit, deprecated</td><td>Yours</td><td>Not declared</td><td>Not declared</td></tr>
<tr><td>Move constructor</td><td>Not declared</td><td>Implicit</td><td>Deleted</td><td>Deleted</td><td>Yours</td><td>Not declared</td></tr>
<tr><td>Move assignment</td><td>Implicit</td><td>Implicit</td><td>Deleted</td><td>Deleted</td><td>Not declared</td><td>Yours</td></tr>
</table></div>
<p>"Not declared" for a move operation is quieter than it sounds. Overload resolution still has the copy, and an rvalue binds to <code>const T&amp;</code>, so <code>std::move(x)</code> compiles and silently copies. This is the trap in adding a destructor "just to log": a class of strings that was cheap to move becomes a class that copies every string on every move, and stops being nothrow-movable, so vectors of it copy on reallocation too. A check on GCC 15 with a 40-character string member: after <code>Plain q = std::move(p);</code> the source <code>p.s</code> is empty, but with an empty <code>~Dtor() {}</code> added, after <code>Dtor b = std::move(a);</code> the source still holds all 40 characters, because it was copied. If the class has a member that can't be copied, such as a <code>std::unique_ptr</code>, the implicit copy is deleted, so adding a destructor makes the class neither copyable nor movable at all.</p>
<p>Two more details complete the picture. An implicit member can be declared but defined as deleted when some member can't do the operation (a <code>unique_ptr</code> member makes the implicit copy constructor deleted, a reference member makes copy assignment deleted). And "move constructor not declared, copy constructor deleted" (the move assignment row) leaves the class with no way to be constructed from an rvalue at all. You can check any case with <code>static_assert(std::is_nothrow_move_constructible_v&lt;T&gt;)</code>, which is also the trait <code>vector</code> consults.</p>

<h3 id="sec-unwind">Destructors on Every Exit Path</h3>
<p>RAII is only as good as the guarantee that the destructor runs, and the hard path is an exception thrown by a function called while the object is alive. The compiler handles it with <em>landing pads</em>: for each call that might throw while objects with destructors are live, it emits a block of cleanup code and records the call's address range and the landing pad in the function's language-specific data area (LSDA, in <code>.gcc_except_table</code>). The normal path runs no extra instructions. When an exception passes through the function, the unwinder looks up the faulting call site, jumps to its landing pad, the pad runs the destructors, and <code>_Unwind_Resume</code> continues to the next frame. The mechanism and the cost of a throw are on <a href="#/cpp-exceptions/eh">Exceptions and Unwinding</a>. Here is what it looks like for one vector:</p>
<pre><code>void fill(std::vector&lt;uint64_t&gt;&amp; v);    <span class="cm">// may throw, defined elsewhere</span>
uint64_t sum_after_fill() {
    std::vector&lt;uint64_t&gt; v(64);
    fill(v);
    return v[0] + v[63];
}

sum_after_fill():                        <span class="cm"># canary and zeroing loop trimmed</span>
    push  rbx
    mov   edi, 512
    sub   rsp, 32
    call  operator new(unsigned long)     <span class="cm"># call site 1: landing pad 0 (none)</span>
    ...                                   <span class="cm"># zero 64 elements, v's handle at [rsp]</span>
    mov   rdi, rsp
    call  fill(std::vector&lt;...&gt;&amp;)        <span class="cm"># call site 2: landing pad .L6</span>
    mov   rdi, QWORD PTR [rsp]            <span class="cm"># v._M_start</span>
    mov   rsi, QWORD PTR 16[rsp]          <span class="cm"># v._M_end_of_storage</span>
    mov   rax, QWORD PTR 504[rdi]         <span class="cm"># v[63]</span>
    sub   rsi, rdi                        <span class="cm"># buffer size in bytes</span>
    add   rax, QWORD PTR [rdi]            <span class="cm"># + v[0]</span>
    mov   rbx, rax
    call  operator delete(void*, unsigned long)   <span class="cm"># ~vector, normal path</span>
    ...
    ret
.L6:                                      <span class="cm"># landing pad: fill threw</span>
    mov   rbx, rax                        <span class="cm"># save the exception object</span>
    jmp   .L2
sum_after_fill() [clone .cold]:
.L2:
    mov   rdi, QWORD PTR [rsp]
    test  rdi, rdi
    je    .L3
    mov   rsi, QWORD PTR 16[rsp]
    sub   rsi, rdi
    call  operator delete(void*, unsigned long)   <span class="cm"># ~vector, exception path</span>
.L3:
    mov   rdi, rbx
    call  _Unwind_Resume                  <span class="cm"># continue unwinding into the caller</span></code></pre>
<p>Three details follow from the mechanism. The call-site table gives <code>operator new</code> no landing pad, because if the allocation throws, <code>v</code> doesn't exist yet and there is nothing to destroy, which is the compiler applying "only completed objects are destroyed" at instruction granularity. The cleanup code is moved to a <code>.cold</code> section so it doesn't take space in the hot path's instruction cache lines. And the destructor's code is inlined twice, once per path, which is part of the code-size cost of exceptions.</p>
<p>Two rules protect this machinery. First, destructors are implicitly <code>noexcept</code>. If a destructor throws while the unwinder is already running destructors for another exception, there would be two exceptions in flight and no way to continue both, so the runtime calls <code>std::terminate</code>. Even outside unwinding, an exception escaping an implicitly <code>noexcept</code> destructor terminates. A destructor that can fail (flushing a file) should report the error another way or offer an explicit <code>close()</code>. Second, a constructor that acquires more than one resource must not hold them in raw members, because if it throws after the first acquisition, its own destructor will not run (the object never existed) and the first resource leaks. Either catch, release and rethrow inside the constructor, as the minimal vector below does, or give each resource its own RAII member, whose destructor the compiler does run for completed members (<a href="#/cpp-ctor/order">the order of bases and members</a>).</p>

<h3 id="sec-minimal">A Minimal Vector</h3>
<p>Putting the pieces together gives a small but complete owning container. It separates allocation from construction the way <code>std::vector</code> does: <code>::operator new</code> gets raw bytes, placement new constructs an element in them, <code>std::destroy</code> runs the destructors, and <code>::operator delete</code> returns the bytes. That separation is what lets capacity exceed size without constructing unused elements. It compiles with <code>-Wall -Wextra</code> clean, runs clean under ASan and UBSan with <code>std::string</code> elements, and <code>sizeof(Vec&lt;int&gt;)</code> is 24 B, like the real one.</p>
<pre><code>template &lt;class T&gt;
class Vec {
    T* first_ = nullptr;   <span class="cm">// like _M_start</span>
    T* last_  = nullptr;   <span class="cm">// like _M_finish</span>
    T* cap_   = nullptr;   <span class="cm">// like _M_end_of_storage</span>

    static T* allocate(std::size_t n) { return static_cast&lt;T*&gt;(::operator new(n * sizeof(T))); }
    static void deallocate(T* p, std::size_t n) { ::operator delete(p, n * sizeof(T)); }

public:
    Vec() = default;

    explicit Vec(std::size_t n) : first_(allocate(n)) {
        try {
            std::uninitialized_value_construct_n(first_, n);
        } catch (...) {                  <span class="cm">// ~Vec won't run for a half-built Vec</span>
            deallocate(first_, n);
            throw;
        }
        last_ = cap_ = first_ + n;
    }

    ~Vec() {
        std::destroy(first_, last_);     <span class="cm">// ~T on each element</span>
        if (first_) deallocate(first_, cap_ - first_);
    }

    Vec(const Vec&amp; o) : first_(allocate(o.size())) {     <span class="cm">// deep copy</span>
        try {
            last_ = std::uninitialized_copy(o.first_, o.last_, first_);
        } catch (...) {
            deallocate(first_, o.size());
            throw;
        }
        cap_ = last_;
    }

    Vec(Vec&amp;&amp; o) noexcept                 <span class="cm">// steal the three pointers</span>
        : first_(std::exchange(o.first_, nullptr)),
          last_(std::exchange(o.last_, nullptr)),
          cap_(std::exchange(o.cap_, nullptr)) {}

    Vec&amp; operator=(Vec o) noexcept {      <span class="cm">// copy-and-swap, also move assignment</span>
        swap(o);
        return *this;
    }

    void swap(Vec&amp; o) noexcept {
        std::swap(first_, o.first_);
        std::swap(last_, o.last_);
        std::swap(cap_, o.cap_);
    }

    void push_back(const T&amp; x) {
        if (last_ == cap_) grow();
        ::new (static_cast&lt;void*&gt;(last_)) T(x);
        ++last_;
    }

    std::size_t size() const { return last_ - first_; }
    T&amp; operator[](std::size_t i) { return first_[i]; }

private:
    void grow() {
        std::size_t n = size(), cap = n ? 2 * n : 1;
        T* p = allocate(cap);
        std::size_t done = 0;
        try {
            for (; done &lt; n; ++done)      <span class="cm">// move only if that can't throw</span>
                ::new (static_cast&lt;void*&gt;(p + done)) T(std::move_if_noexcept(first_[done]));
        } catch (...) {
            std::destroy(p, p + done);
            deallocate(p, cap);
            throw;                        <span class="cm">// old buffer untouched: strong guarantee</span>
        }
        std::destroy(first_, last_);
        if (first_) deallocate(first_, cap_ - first_);
        first_ = p;
        last_ = p + n;
        cap_ = p + cap;
    }
};</code></pre>
<p>Reading it against the sections above: the destructor is the reason the class exists, the copy constructor and copy-and-swap assignment prevent the double free, the <code>noexcept</code> move constructor and <code>move_if_noexcept</code> in <code>grow</code> give the strong guarantee cheaply, and every function that allocates before the object is complete cleans up itself, since no destructor will. One known gap: <code>push_back(v[0])</code> on a full vector reads <code>x</code> after <code>grow</code> has destroyed it. libstdc++ avoids this by constructing the new element in the new buffer before transferring the old ones.</p>
<p class="refs">References: libstdc++ 15 bits/stl_vector.h (_Vector_impl_data), bits/vector.tcc (operator=, _M_realloc_append), bits/stl_uninitialized.h (__relocate_a, __uninitialized_move_if_noexcept_a) · ISO C++20 [class.copy.ctor], [class.copy.assign], [class.dtor], [except.ctor] · Itanium C++ ABI exception handling (LSDA, landing pads) · Lippman, Inside the C++ Object Model (what constructors and destructors do) · glibc 2.43 malloc/malloc.c (double-free checks) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2 -Wall -Wextra, runnable programs checked with -fsanitize=address,undefined</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A simulator's event log pushes messages into a <code>std::vector&lt;Msg&gt;</code> that was never reserved. How many extra heap operations does reallocation cost, and how many does adding <code>noexcept</code> to the move constructor save?</p><pre><code>struct Msg {
    std::string payload;
    explicit Msg(std::string p) : payload(std::move(p)) {}
    Msg(const Msg&amp; o) : payload(o.payload) {}
    Msg(Msg&amp;&amp; o) : payload(std::move(o.payload)) {}       <span class="cm">// not noexcept</span>
};</code></pre><p>Given:</p><ul><li>Messages pushed with <code>emplace_back</code>: 1,000,000</li><li>Payload: 100 characters each, so each string's characters are on the heap (more than the 15 that fit inline)</li><li>Copying a payload: one <code>malloc</code> of 101 B (100 characters plus the terminator), and destroying a copied-from element's string: one <code>free</code></li><li>libstdc++ growth: capacity goes from 0 to 1, then doubles on each reallocation</li><li>Count only the payload heap operations caused by transferring elements during reallocation, not the vector's own buffer allocations and not the 1,000,000 payloads themselves</li></ul><p class="given"><code>sizeof(std::string)</code> is 32 B in libstdc++.</p>`,
        a: `<ol class="steps">
<li><strong>Find the reallocations.</strong> The capacity sequence is 1, 2, 4, ..., and the first power of two at least 1,000,000 is 2<sup>20</sup> = 1,048,576 (2<sup>19</sup> = 524,288 is too small). Each step from capacity 2<sup>k</sup> to 2<sup>k+1</sup> transfers the 2<sup>k</sup> elements already present, for k = 0 to 19.</li>
<li><strong>Count the transferred elements.</strong> Sum the geometric series.<div class="math chain"><span>\\(\\displaystyle N = \\sum_{k=0}^{19} 2^{k}\\ \\text{elements} \\)</span><span>\\(\\displaystyle = (2^{20} - 1)\\ \\text{elements} \\)</span><span>\\(\\displaystyle = 1{,}048{,}575\\ \\text{elements} \\)</span></div></li>
<li><strong>Which constructor runs.</strong> The move constructor isn't <code>noexcept</code> and a copy constructor exists, so <code>std::move_if_noexcept</code> yields <code>const Msg&amp;</code> and every transfer is a copy, so that a throw mid-way can leave the old buffer intact. Each copy allocates a new payload, and destroying each old element frees its payload.<div class="math chain"><span>\\(\\displaystyle H = 1{,}048{,}575\\ \\text{elements} \\times \\frac{2\\ \\text{heap ops}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = \\mathbf{2{,}097{,}150}\\ \\textbf{heap operations} \\)</span></div>That is 1,048,575 <code>malloc</code>s of 101 B and as many <code>free</code>s, plus copying 1,048,575 × 100 characters.</li>
<li><strong>With <code>noexcept</code>.</strong> Now <code>_S_use_relocate()</code> is true and each transfer is a move: the 32 B string handle is copied and the source's pointer reset, with no allocation, and destroying the empty source frees nothing. All 2,097,150 payload heap operations disappear, and only the vector's own buffer allocations remain. A run on GCC 15 prints <code>copies=1048575 moves=0</code> without <code>noexcept</code>. The simplest fix is to delete both user-written copy and move constructors: the implicit ones are member-wise and <code>noexcept</code>, because <code>std::string</code>'s move is.</li>
</ol>`
      },
      {
        q: `<p>An order pool owns its slots through a <code>unique_ptr</code>. Which special member functions does the compiler generate, is the class copyable and nothrow-movable, and what breaks when a teammate adds a logging destructor?</p><pre><code>struct OrderPool {
    std::unique_ptr&lt;Order[]&gt; slots;
    std::size_t n = 0;
    std::vector&lt;uint32_t&gt; free_list;
};
<span class="cm">// later: ~OrderPool() { log_pool(); } is added</span></code></pre><p>Given:</p><ul><li>Platform: x86-64 Linux, GCC 15, libstdc++ 15</li><li><code>sizeof(std::unique_ptr&lt;Order[]&gt;)</code> = 8 B, <code>sizeof(std::size_t)</code> = 8 B, <code>sizeof(std::vector&lt;uint32_t&gt;)</code> = 24 B</li><li>Pools are stored in a <code>std::vector&lt;OrderPool&gt;</code>, one per trading venue</li></ul>`,
        a: `<ol class="steps">
<li><strong>Size.</strong> Three 8-byte-aligned members with no padding between them.<div class="math chain"><span>\\(\\displaystyle S = 8\\ \\text{B} + 8\\ \\text{B} + 24\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{40}\\ \\textbf{B} \\)</span></div></li>
<li><strong>What is generated.</strong> The class declares nothing, so all six special members are implicit and member-wise. The implicit copy constructor and copy assignment are declared but defined as deleted, because they would have to copy <code>slots</code>, and <code>unique_ptr</code>'s copy operations are deleted. The implicit moves exist and are <code>noexcept</code>, because all three members have <code>noexcept</code> moves. So the class is move-only and nothrow-movable, which is exactly right for a unique owner, and <code>vector&lt;OrderPool&gt;</code> relocates pools on growth by moving 40 B each.</li>
<li><strong>Add the destructor.</strong> A user-declared destructor means the compiler no longer declares the move constructor or move assignment. The copy operations are still implicitly declared, but still deleted because of <code>slots</code>.</li>
<li><strong>What breaks.</strong> <code>OrderPool b = std::move(a);</code> finds no move constructor, falls back to the copy constructor, and that is deleted, so it fails to compile with "use of deleted function 'OrderPool::OrderPool(const OrderPool&amp;)'". Every <code>push_back</code> or <code>emplace_back</code> into the vector of pools fails the same way, since growth needs to move or copy elements. The class has become neither copyable nor movable.</li>
<li><strong>Fix.</strong> Either restore the moves explicitly with <code>OrderPool(OrderPool&amp;&amp;) noexcept = default;</code> and <code>OrderPool&amp; operator=(OrderPool&amp;&amp;) noexcept = default;</code> (which also keeps the copies deleted), or follow the rule of zero by putting the logging in the destructor of a small member type, so <code>OrderPool</code> itself declares nothing.</li>
</ol>`
      },
      {
        q: `<p>A dependency graph for a cycle-level simulator stores each node's successors in its own <code>std::vector&lt;uint32_t&gt;</code>. How much memory does that take compared with a flat compressed sparse row (CSR) layout?</p><p>Given:</p><ul><li>Nodes: 10,000,000, each with exactly 3 successors</li><li>Layout A: <code>std::vector&lt;std::vector&lt;uint32_t&gt;&gt;</code>, outer vector sized exactly, each inner vector built with <code>reserve(3)</code></li><li>Inner vector handle: 24 B, stored in the outer vector's buffer</li><li>glibc 2.43 on x86-64: a 12 B request gets a 32 B chunk (the minimum chunk size), counting its header</li><li>Layout B (CSR): one <code>uint32_t</code> offset array of 10,000,001 entries and one <code>uint32_t</code> successor array of 30,000,000 entries, each allocated once</li><li>Ignore the outer allocations' own headers</li></ul>`,
        a: `<ol class="steps">
<li><strong>Layout A per node.</strong> Each node costs its 24 B handle in the outer buffer plus one 32 B heap chunk for 3 × 4 B = 12 B of successors.<div class="math chain"><span>\\(\\displaystyle m = \\frac{24\\ \\text{B}}{1\\ \\text{node}} + \\frac{32\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = \\frac{56\\ \\text{B}}{1\\ \\text{node}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle M_{A} = 10{,}000{,}000\\ \\text{nodes} \\times \\frac{56\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = 560{,}000{,}000\\ \\text{B} \\)</span></div></li>
<li><strong>Layout B.</strong> Two flat arrays of 4 B entries.<div class="math chain"><span>\\(\\displaystyle M_{\\text{off}} = 10{,}000{,}001\\ \\text{entries} \\times \\frac{4\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = 40{,}000{,}004\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle M_{\\text{succ}} = 30{,}000{,}000\\ \\text{entries} \\times \\frac{4\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = 120{,}000{,}000\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle M_{B} = 40{,}000{,}004\\ \\text{B} + 120{,}000{,}000\\ \\text{B} \\)</span><span>\\(\\displaystyle = 160{,}000{,}004\\ \\text{B} \\)</span></div></li>
<li><strong>Ratio.</strong><div class="math chain"><span>\\(\\displaystyle \\frac{M_{A}}{M_{B}} = \\frac{560{,}000{,}000\\ \\text{B}}{160{,}000{,}004\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{3.5\\times} \\)</span></div></li>
<li><strong>The lifetime cost.</strong> Layout A also makes 10,000,000 <code>malloc</code> calls while building, and the outer vector's destructor runs 10,000,000 inner destructors, each a <code>free</code>, at teardown. Layout B is two allocations and two frees. Visiting a node's successors in A loads the handle and then follows its pointer to a separate chunk, two dependent cache misses on a cold node, against one cache line of contiguous successors in B (plus the offset). The handle-plus-heap-block shape is free for one large vector and expensive for millions of small ones.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>This class passed code review and crashes in production about once a day. Find the bug, say what AddressSanitizer would report, and give two fixes.</p><pre><code>class Samples {
    double* data_;
    std::size_t n_;
public:
    explicit Samples(std::size_t n) : data_(new double[n]()), n_(n) {}
    ~Samples() { delete[] data_; }
    double&amp; operator[](std::size_t i) { return data_[i]; }
    std::size_t size() const { return n_; }
};
double mean(Samples s);                <span class="cm">// called once per latency report</span></code></pre><p>Given:</p><ul><li>Each <code>Samples</code> holds one trading session's 23,400 one-second latency samples</li><li>Callers write <code>Samples day(23400); fill(day); report(mean(day));</code></li><li>Build: GCC 15, <code>-O2</code>, glibc 2.43</li></ul><p class="given">glibc's default mmap threshold is 128 KiB (131,072 B), and freeing an mmapped chunk raises it to that chunk's size. <code>sizeof(double)</code> is 8 B.</p>`,
        a: `<ul>
<li><strong>The bug.</strong> The class has a user-written destructor but no copy operations, so the compiler generates a member-wise copy constructor that copies <code>data_</code> and <code>n_</code>. Calling <code>mean(day)</code> copy-constructs the by-value parameter, which now points at <code>day</code>'s buffer. When <code>mean</code> returns, the parameter's destructor frees the buffer, so <code>day.data_</code> dangles. Any later read of <code>day</code> is a use after free, and <code>day</code>'s own destructor frees the block a second time.</li>
<li><strong>What ASan reports.</strong> A <code>heap-use-after-free</code> on the first access to <code>day</code> after the call, or, if <code>day</code> isn't used again, <code>attempting double-free</code> at its destructor. Both show the 187,200-byte region (23,400 × 8 B) and two stacks: freed in <code>~Samples</code> called from the caller after <code>mean</code> (the caller destroys parameters in the Itanium ABI), and allocated in the constructor.</li>
<li><strong>Why it is intermittent.</strong> Without ASan the symptom depends on allocator state. The 187,200 B block is above glibc's default 128 KiB mmap threshold, so the first such block is mapped with <code>mmap</code>, the bad free unmaps it, and a later read faults. But freeing a mapped chunk raises glibc's threshold to that chunk's size, so the next block of this size comes from the heap instead (a check on glibc 2.43 prints "first: mmap", "second: heap"), where the stale buffer can be reused by another allocation and read silently.</li>
<li><strong>Fix 1, rule of zero.</strong> Replace both members with <code>std::vector&lt;double&gt; data_;</code> and delete the destructor. Copies are now deep, moves are cheap and <code>noexcept</code>, and <code>size()</code> comes from the vector.</li>
<li><strong>Fix 2, rule of five.</strong> Keep the raw pointer and write the copy constructor (allocate and copy), copy-and-swap assignment, and a <code>noexcept</code> move constructor that nulls the source. Separately, <code>mean</code> should take <code>const Samples&amp;</code>: it only reads, so even a correct deep copy of 187,200 B per call is waste.</li>
</ul>`
      },
      {
        q: `<p>A risk engine republishes a positions snapshot by assigning it into a shared object, always with the same number of positions. A colleague implemented assignment with copy-and-swap. What does that cost compared with <code>std::vector</code>'s own copy assignment, and what does each give up?</p><p>Given:</p><ul><li>Assignments: 1,000,000 per second, each of a <code>std::vector&lt;Position&gt;</code> of the same size as the destination's current contents</li><li><code>Position</code> is trivially copyable</li><li>One <code>malloc</code> plus one <code>free</code> through glibc's tcache fast path: assume 40 cycles per pair</li><li>Core clock: 3.5 GHz</li><li>The element copy itself costs the same in both versions</li></ul>`,
        a: `<ol class="steps">
<li><strong>What copy-and-swap does.</strong> The by-value parameter is copy-constructed, which allocates a new buffer and copies the elements, the pointers are swapped, and the parameter's destructor frees the old buffer. That is one <code>malloc</code> and one <code>free</code> per assignment, whatever the sizes.</li>
<li><strong>What <code>std::vector::operator=</code> does.</strong> In <code>bits/vector.tcc</code> it compares the source size with <code>capacity()</code>. Here the sizes are equal, so it copies into the existing buffer and allocates nothing.</li>
<li><strong>The extra cost.</strong> Only copy-and-swap pays the allocation pair.<div class="math chain"><span>\\(\\displaystyle R = \\frac{1{,}000{,}000\\ \\text{pairs}}{1\\ \\text{s}} \\times \\frac{40\\ \\text{cycles}}{1\\ \\text{pair}} \\)</span><span>\\(\\displaystyle = \\frac{40{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{share} = \\frac{40{,}000{,}000\\ \\text{cycles}}{1\\ \\text{s}} \\times \\frac{1\\ \\text{s}}{3{,}500{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1.14\\%}\\ \\textbf{of a core} \\)</span></div>That is the fast-path best case. A buffer above the tcache limit takes the slower bin paths, and a large one may cross the mmap threshold and cost a system call each way.</li>
<li><strong>What each gives up.</strong> Copy-and-swap gives the strong guarantee: if the copy throws, the destination is unchanged. Reusing the buffer gives only the basic guarantee, since a throwing element copy would leave the destination partly overwritten. With trivially copyable <code>Position</code> nothing can throw after the capacity check, so the strong guarantee buys nothing here and the fast version is strictly better: write the rule of zero and let <code>vector</code>'s assignment run.</li>
</ol>`
      },
      {
        q: `<p>A logger flushes its buffer in its destructor and throws if the write fails. Under what circumstances does the program call <code>std::terminate</code>, and how should the class be designed instead?</p><pre><code>struct Flush {
    ~Flush() noexcept(false) { if (!write_all()) throw std::runtime_error("disk full"); }
};
void handle() {
    Flush f;
    process();               <span class="cm">// may throw std::runtime_error("bad fill")</span>
}</code></pre><p>Given:</p><ul><li>Compiler: GCC 15, C++20, table-based (zero-cost) exceptions</li><li>Assume <code>write_all()</code> fails when the disk is full</li></ul><p class="given">Assume <code>handle</code>'s caller catches <code>std::exception</code>.</p>`,
        a: `<ul>
<li><strong>Disk full, <code>process()</code> succeeds.</strong> <code>~Flush</code> runs on the normal path and throws. Because it is declared <code>noexcept(false)</code>, the exception propagates to <code>handle</code>'s caller like any other. Without that annotation the destructor would be implicitly <code>noexcept</code>, and the throw would call <code>std::terminate</code> immediately.</li>
<li><strong>Disk full, <code>process()</code> throws.</strong> The unwinder is running <code>handle</code>'s landing pad, which calls <code>~Flush</code> to destroy <code>f</code>. A second exception now tries to leave a destructor while "bad fill" is still in flight. The unwinder can't propagate two exceptions, and there is no rule that could pick one without losing the other, so the runtime calls <code>std::terminate</code>. GCC 15's run prints <code>terminate called after throwing an instance of 'std::runtime_error'</code> and aborts with <code>SIGABRT</code>, which the shell reports as exit status 128 + 6 = 134.</li>
<li><strong>Why destructors default to <code>noexcept</code>.</strong> The landing-pad mechanism relies on cleanup code completing. Making destructors <code>noexcept</code> by default means containers and the unwinder can call them freely, and lets the compiler omit cleanup paths around calls it knows can't throw.</li>
<li><strong>Better design.</strong> Give the class an explicit <code>void close()</code> that flushes and throws (or returns an error code), which callers invoke on the success path, where they can handle the failure. The destructor then calls a non-throwing best-effort flush only if <code>close()</code> wasn't called, and logs or counts a failure instead of throwing. Leave the destructor implicitly <code>noexcept</code>.</li>
</ul>`
      },
      {
        q: `<p>A colleague writes this move constructor for a buffer class and the unit test crashes at the end of <code>main</code>. Explain the crash, and say whether writing <code>Buf(Buf&amp;&amp;) noexcept = default;</code> instead would have fixed it.</p><pre><code>struct Buf {
    double* p;
    explicit Buf(std::size_t n) : p(new double[n]()) {}
    Buf(Buf&amp;&amp; o) noexcept : p(o.p) {}
    ~Buf() { delete[] p; }
};
int main() { Buf a(1000); Buf b = std::move(a); return b.p[0] &gt; 0; }</code></pre><p>Given:</p><ul><li>Build: GCC 15, <code>-O2 -fsanitize=address</code></li><li>One <code>Buf</code> of 1000 doubles, 8,000 B</li></ul>`,
        a: `<ul>
<li><strong>The crash.</strong> The move constructor copies <code>o.p</code> but leaves it pointing at the buffer, so after the move both <code>a</code> and <code>b</code> hold the same 8,000 B block. At the end of <code>main</code>, <code>b</code> is destroyed first (reverse order of construction) and frees it, then <code>a</code>'s destructor frees it again. ASan reports <code>attempting double-free</code>. It is exactly the shallow-copy bug, because a move that doesn't empty its source is a shallow copy.</li>
<li><strong>The fix.</strong> <code>Buf(Buf&amp;&amp; o) noexcept : p(std::exchange(o.p, nullptr)) {}</code>. The source's destructor still runs, and <code>delete[]</code> on a null pointer does nothing.</li>
<li><strong>Would <code>= default</code> fix it?</strong> No. A defaulted move constructor moves each member, and moving a raw pointer, like moving an <code>int</code>, copies it and leaves the source unchanged. The compiler doesn't know <code>p</code> is an owner. That is the case for holding the buffer in <code>std::unique_ptr&lt;double[]&gt;</code>: its move constructor nulls the source, so <code>= default</code>, or declaring nothing at all, becomes correct, and the destructor can be dropped too.</li>
</ul>`
      }
    ]
  }
}
]);
