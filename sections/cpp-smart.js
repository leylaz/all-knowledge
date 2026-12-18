/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Smart Pointers: unique_ptr, shared_ptr and its control block, make_shared, atomic count costs, weak_ptr.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-smart",
  region: "cpph",
  title: "Smart Pointers",
  sections: [{ id: "unique", label: "unique_ptr Is One Pointer" }, { id: "unique-abi", label: "Passing unique_ptr by Value" }, { id: "shared", label: "shared_ptr and Its Control Block" }, { id: "make-shared", label: "make_shared: One Allocation" }, { id: "counts", label: "What the Reference Counts Cost" }, { id: "aliasing", label: "Aliasing and shared_from_this" }, { id: "weak", label: "weak_ptr" }],
  body: `
<h3 id="sec-unique">unique_ptr Is One Pointer</h3>
<p>In C, who frees a heap object is a convention written in comments, and every early return or error path must remember it. A <code>std::unique_ptr&lt;T&gt;</code> turns the convention into a type: it is the only owner, its destructor frees the object, and it can be moved (ownership transferred, the source set to null) but not copied, because two owners would free the object twice. The <a href="#/cpp-lifetime/dtor">lifetime page</a> shows how the compiler runs that destructor on every exit path. The question here is what the type costs, and the answer is nothing beyond the pointer.</p>
<p>The object has to store the pointer and the deleter (the thing that frees it, <code>std::default_delete&lt;T&gt;</code> unless you supply one). libstdc++ keeps both in <code>__uniq_ptr_impl</code> in <code>bits/unique_ptr.h</code>:</p>
<pre><code>template &lt;typename _Tp, typename _Dp&gt;
class __uniq_ptr_impl {
  ...
private:
  tuple&lt;pointer, _Dp&gt; _M_t;     <span class="cm">// the pointer and the deleter</span>
};</code></pre>
<p><code>default_delete</code> is an empty class: it has no data, only an <code>operator()</code> that runs <code>delete p</code>. An empty class member normally still takes 1 B (every object needs an address), which would pad the <code>unique_ptr</code> to 16 B. The <code>tuple</code> avoids that. In <code>&lt;tuple&gt;</code>, each element sits in a <code>_Head_base</code>, and for an empty, non-final type that member is declared <code>[[__no_unique_address__]] _Head _M_head_impl;</code>, which allows it to share an address with the pointer and occupy no bytes (older compilers got the same effect by inheriting from the empty type, the empty-base optimization). A deleter that carries state can't vanish, because its bytes must live somewhere. All three cases, checked with <code>static_assert</code>:</p>
<pre><code>auto lam = [](Order* o) { std::free(o); };                       <span class="cm">// captures nothing: empty</span>
static_assert(sizeof(std::unique_ptr&lt;Order&gt;) == 8);               <span class="cm">// default_delete: empty</span>
static_assert(sizeof(std::unique_ptr&lt;Order, decltype(lam)&gt;) == 8);
static_assert(sizeof(std::unique_ptr&lt;Order, void (*)(Order*)&gt;) == 16);   <span class="cm">// must store the function pointer</span></code></pre>
<p>A function-pointer deleter doubles the size and makes every destruction an indirect call, which is why a captureless lambda or a small struct with <code>operator()</code> is the better way to wrap <code>fclose</code> or a pool's release function. In generated code, the empty deleter's call inlines to <code>operator delete</code>, and the hot path is the code you would write by hand in C. GCC 15 at <code>-O2</code>, with <code>Order</code> a 24 B struct:</p>
<pre><code>void with_unique() {                          void with_raw() {
  std::unique_ptr&lt;Order&gt; p(new Order{1, 2.0, 3});  Order* p = new Order{1, 2.0, 3};
  use(p.get());                                 use(p);
}                                               delete p;
                                              }
<span class="cm">// both hot paths:</span>
        mov   edi, 24
        call  operator new(unsigned long)
        mov   rbx, rax
        ...                                   <span class="cm">// store the three fields</span>
        call  use(Order*)
        mov   rdi, rbx
        mov   esi, 24
        jmp   operator delete(void*, unsigned long)   <span class="cm">// sized delete, as a tail call</span></code></pre>
<p>There is no null test before the delete, because GCC knows <code>operator new</code> never returns null. The one difference is out of line: <code>with_unique</code> gets a landing pad in <code>.text.unlikely</code> that deletes the object if <code>use</code> throws, plus a call-site entry in the exception table. That code runs only during unwinding and costs nothing otherwise (<a href="#/cpp-runtime/eh">how unwinding finds it</a>), and it is exactly the cleanup <code>with_raw</code> is missing: if <code>use</code> throws there, the order leaks.</p>

<h3 id="sec-unique-abi">Passing unique_ptr by Value</h3>
<p>A <code>unique_ptr</code> has the same 8 B as a raw pointer, so you might expect it to travel in <code>rdi</code>. It doesn't. The Itanium C++ ABI says a class with a non-trivial copy constructor, move constructor or destructor is "non-trivial for the purposes of calls" and must be passed in memory: the caller builds the argument in its own stack frame and passes that temporary's address. The reason is identity. A non-trivial destructor or move constructor may depend on the object's address (it might be registered somewhere, or point into itself, like a short <code>std::string</code>), so the object can't be silently copied into a register and back. The caller also owns that temporary and destroys it after the call returns. The cost shows up on both sides:</p>
<pre><code>long id_raw(Order* p)                  { return p-&gt;id; }
long id_uptr(std::unique_ptr&lt;Order&gt; p) { return p-&gt;id; }

id_raw:   mov  rax, QWORD PTR [rdi]          <span class="cm">// one load</span>
          ret
id_uptr:  mov  rax, QWORD PTR [rdi]          <span class="cm">// load the pointer out of the caller's temporary</span>
          mov  rax, QWORD PTR [rax]          <span class="cm">// then the field</span>
          ret

void call_sink(Order* raw) { sink(std::unique_ptr&lt;Order&gt;(raw)); }

call_sink:
          mov  QWORD PTR [rsp], rdi          <span class="cm">// build the unique_ptr on the stack</span>
          mov  rdi, rsp                      <span class="cm">// pass its address</span>
          call sink(std::unique_ptr&lt;Order&gt;)
          mov  rdi, QWORD PTR [rsp]          <span class="cm">// caller destroys the parameter:</span>
          test rdi, rdi                      <span class="cm">// sink probably moved from it, so test for null</span>
          je   .L10
          mov  esi, 24
          call operator delete(void*, unsigned long)</code></pre>
<p>Each by-value <code>unique_ptr</code> parameter therefore costs a stack store, an extra dependent load in the callee, and a null test after the call, plus a landing pad. That is small, but it explains a guideline: pass <code>T*</code> or <code>T&amp;</code> when the callee only uses the object, and pass <code>unique_ptr&lt;T&gt;</code> by value only when ownership really moves. libc++ offers an opt-in attribute (<code>trivial_abi</code>, Clang only) that lets <code>unique_ptr</code> travel in a register, at the price of an ABI break, and libstdc++ does not use it.</p>

<h3 id="sec-shared">shared_ptr and Its Control Block</h3>
<p>Sometimes no single owner outlives the others: a market-data snapshot read by several strategy threads, a session object referenced by pending callbacks. <code>std::shared_ptr&lt;T&gt;</code> lets every holder be an owner and frees the object when the last one lets go. That needs a count that all owners can reach, so it can't live in any one <code>shared_ptr</code>. It lives in a separately allocated <em>control block</em>, and each <code>shared_ptr</code> holds two pointers (from <code>bits/shared_ptr_base.h</code>):</p>
<pre><code>element_type*        _M_ptr;        <span class="cm">// the object: what get() and -&gt; use, offset 0</span>
__shared_count&lt;_Lp&gt;  _M_refcount;   <span class="cm">// wraps a pointer to the control block, offset 8</span></code></pre>
<p>Keeping the object pointer in the handle, rather than reaching it through the control block, makes <code>p-&gt;x</code> one load like a raw pointer, and lets two <code>shared_ptr</code>s share a control block while pointing at different addresses (a base-class subobject after a conversion, or a member, as in <a href="#/cpp-smart/aliasing">aliasing</a>). The control block is a class hierarchy. Its base, <code>_Sp_counted_base</code>, is:</p>
<pre><code>class _Sp_counted_base : public _Mutex_base&lt;_Lp&gt; {   <span class="cm">// _Mutex_base is empty for the atomic policy</span>
  <span class="cm">// vptr at offset 0</span>
  virtual void _M_dispose() noexcept = 0;    <span class="cm">// destroy the object (run ~T or the deleter)</span>
  virtual void _M_destroy() noexcept { delete this; }   <span class="cm">// free the control block itself</span>
  ...
  _Atomic_word  _M_use_count;     <span class="cm">// #shared, offset 8, 4 B</span>
  _Atomic_word  _M_weak_count;    <span class="cm">// #weak + (#shared != 0), offset 12, 4 B</span>
};                                <span class="cm">// 16 B</span></code></pre>
<p>The virtual functions are type erasure. A <code>shared_ptr&lt;FILE&gt;</code> built with a lambda deleter and one built with a function-pointer deleter have the same type and the same 16 B handle, because the deleter is stored in a derived control block (<code>_Sp_counted_deleter</code>) and reached through the vptr when the count hits zero. For plain <code>shared_ptr&lt;T&gt;(new T)</code> the derived class is <code>_Sp_counted_ptr</code>, which adds the owned pointer: 16 B + 8 B = 24 B. So this line makes two allocations, which a logging <code>operator new</code> confirms for a 16 B <code>Quote</code>: <code>new(16)</code> for the object and <code>new(24)</code> for the control block.</p>
<p>The comment on <code>_M_weak_count</code> explains why both counts start at 1. The strong owners, as a group, hold one weak reference. The block's life then has a single exit: when the use count drops to 0, the last strong owner disposes of the object and then releases the group's weak reference, and whoever drops the weak count to 0 frees the block. If the weak count started at 0 and counted only <code>weak_ptr</code>s, the last <code>shared_ptr</code> and the last <code>weak_ptr</code>, released at the same moment on two threads, would each see the other's count at 0 and both free the block, or each see it nonzero and neither would. Folding "some strong owner exists" into the weak count turns two conditions into one atomic decrement.</p>
<p>GCC 12 and later add a shortcut on release, visible as a 64-bit constant in the generated code: if both 4 B counts are 1 (one owner, no weak pointers), a single 8 B load sees <code>0x0000000100000001</code> = 4294967297 and destroys everything with no atomic read-modify-write at all, since no other thread can legally be looking:</p>
<pre><code>        mov     rdx, QWORD PTR 8[rdi]      <span class="cm">// both counts at once</span>
        movabs  rax, 4294967297            <span class="cm">// use = 1, weak = 1</span>
        cmp     rdx, rax
        je      .L69                       <span class="cm">// sole owner: dispose and destroy directly</span></code></pre>

<h3 id="sec-make-shared">make_shared: One Allocation</h3>
<p>Two allocations per object cost two trips through malloc, two chunk headers, and two cache lines that the first access must fetch. <code>std::make_shared&lt;T&gt;(args...)</code> allocates once: it builds a <code>_Sp_counted_ptr_inplace</code>, a control block whose last member is raw storage for the object (<code>__gnu_cxx::__aligned_buffer&lt;_Tp&gt; _M_storage</code>), and constructs T in that storage. For a 16 B <code>Book</code>, GCC 15 produces:</p>
<pre><code>std::shared_ptr&lt;Book&gt; make_it() { return std::make_shared&lt;Book&gt;(); }

make_it:
        mov     edi, 32
        call    operator new(unsigned long)            <span class="cm">// one 32 B block</span>
        mov     rdx, QWORD PTR .LC0[rip]               <span class="cm">// 0x0000000100000001: both counts = 1</span>
        lea     rcx, vtable for _Sp_counted_ptr_inplace&lt;Book, ...&gt;[rip+16]
        pxor    xmm0, xmm0
        mov     QWORD PTR [rax], rcx                   <span class="cm">// vptr at +0</span>
        mov     QWORD PTR 8[rax], rdx                  <span class="cm">// counts at +8</span>
        movups  XMMWORD PTR 16[rax], xmm0              <span class="cm">// the Book at +16, zeroed</span>
        mov     QWORD PTR 8[rbx], rax                  <span class="cm">// handle: control block pointer</span>
        add     rax, 16
        mov     QWORD PTR [rbx], rax                   <span class="cm">// handle: object pointer = block + 16</span></code></pre>
<p>One allocation instead of two, and the object sits right after its counts, usually in the same cache line, so the first access after a copy finds the object already cached. There is also a structural benefit: <code>std::make_shared</code> never leaves a raw owning pointer in flight, so it can't leak if another argument's evaluation throws.</p>
<p>The single block has a downside that follows directly from it. The object's bytes can't be freed separately from the counts, and the counts must outlive the object for as long as any <code>weak_ptr</code> exists (a <code>weak_ptr</code> must be able to ask "is it still alive?"). So when the last <code>shared_ptr</code> goes, <code>make_shared</code>'s block runs <code>~T</code> but keeps the whole allocation until the last <code>weak_ptr</code> is gone. The logging run shows it: the object's destructor runs when the last owner is destroyed, and <code>delete(32)</code> runs only later, when the <code>weak_ptr</code> goes. For a small object that is harmless. For a 1 MiB snapshot held in a cache of <code>weak_ptr</code>s, it means the memory of every expired snapshot stays allocated. With <code>shared_ptr&lt;T&gt;(new T)</code> the object is freed at once and only the 24 B control block lingers.</p>
<p>A smaller cost of co-location: copies and releases write the counts, and when other threads are reading the object's fields in the same cache line, every count update invalidates their copy of the line. That is false sharing between the counts and the data, which two allocations would avoid.</p>

<h3 id="sec-counts">What the Reference Counts Cost</h3>
<p>Copying a <code>shared_ptr</code> increments the use count and destroying one decrements it. Two threads can copy and destroy <code>shared_ptr</code>s to the same object at once (each thread owning its own handle), so the counts must be updated atomically, or two increments could read the same old value and lose one. libstdc++ does it in <code>ext/atomicity.h</code>, and it first checks whether the process has ever had a second thread:</p>
<pre><code>__atomic_add_dispatch(_Atomic_word* __mem, int __val) {
  if (__is_single_threaded())         <span class="cm">// returns ::__libc_single_threaded when glibc provides it</span>
    __atomic_add_single(__mem, __val);   <span class="cm">// plain add</span>
  else
    __atomic_add(__mem, __val);          <span class="cm">// __atomic_fetch_add(..., __ATOMIC_ACQ_REL)</span>
}</code></pre>
<p><code>__libc_single_threaded</code> is a byte in glibc (since 2.32, declared in <code>&lt;sys/single_threaded.h&gt;</code>) that starts at 1 and is cleared when the process creates its first thread. It is never set back, even after that thread is joined, because another thread might still hold a stale view of shared state. Older setups fall back to <code>__gthread_active_p()</code>, which asked whether libpthread was linked. Since glibc 2.34 merged libpthread into libc, that would always say yes, which is why the runtime flag replaced it. Compiling a copy-then-destroy function with and without <code>-pthread</code> gives byte-identical assembly, because the choice is made at run time:</p>
<pre><code>void copy_one(const std::shared_ptr&lt;Book&gt;&amp; p) { std::shared_ptr&lt;Book&gt; q = p; use(q); }

        cmp   BYTE PTR __libc_single_threaded[rip], 0
        je    .L50
        add   DWORD PTR 8[rax], 1            <span class="cm">// single-threaded: plain increment</span>
        ...
.L50:   lock add DWORD PTR 8[rax], 1          <span class="cm">// multi-threaded: atomic increment</span>
        ...
.L54:   mov   eax, -1
        lock xadd DWORD PTR [rcx], eax       <span class="cm">// release: decrement and read the old value</span></code></pre>
<p>The release needs <code>lock xadd</code> rather than <code>lock sub</code> because it must know whether it took the count to 0, which only the old value tells it. On x86 every <code>lock</code>-prefixed instruction is a full barrier: it waits for the store buffer to drain and holds the cache line in Modified state for the duration (<a href="#/cpp-runtime/atomic">more on the lock prefix</a>). Agner Fog's instruction tables give the uncontended cost: on Skylake, <code>LOCK ADD m,r</code> is 8 µops and <code>LOCK XADD m,r</code> 9 µops, each with a reciprocal throughput of 18 cycles, against about 1 cycle for a plain add to memory. On Zen 4 he lists about 8 cycles for both. A copy plus a destroy is two of them.</p>
<p>Contention is far worse than the instruction cost, because the count lives in one cache line and each locked operation needs that line exclusively. When several cores copy the same <code>shared_ptr</code>, the line moves from core to core on every operation, a coherence transfer of tens of nanoseconds each time, and the operations serialize. A measurement of a copy-then-destroy loop (GCC 15, <code>-O2</code>, on an Intel Core i7-8565U, a Skylake-derived laptop part, under WSL 2, so take the ratios rather than the absolute times):</p>
<div class="tbl"><table>
<thead><tr><th>Scenario</th><th>Time per copy plus destroy, per thread</th></tr></thead>
<tbody>
<tr><td>1 thread, process still single-threaded (plain add)</td><td>about 12 ns</td></tr>
<tr><td>1 thread, after a thread was created (<code>lock add</code>, <code>lock xadd</code>)</td><td>about 36 ns</td></tr>
<tr><td>4 threads, each copying its own <code>shared_ptr</code></td><td>about 41 ns</td></tr>
<tr><td>4 threads, all copying the same <code>shared_ptr</code></td><td>about 305 ns</td></tr>
<tr><td>8 threads (4 cores, 2 hyperthreads each), all copying the same one</td><td>about 550 to 650 ns</td></tr>
</tbody>
</table></div>
<p>Four threads copying separate pointers barely slow down, because each core keeps its own count's line. Sharing one control block makes each copy about 7 times slower, and the cost grows with the number of cores fighting for the line. The practical rules all come from avoiding the locked operations: take <code>const std::shared_ptr&lt;T&gt;&amp;</code> or a plain <code>T&amp;</code> in functions that don't keep the object, <code>std::move</code> a <code>shared_ptr</code> into its final home instead of copying it (a move steals the two pointers and touches no count), and in hot multi-threaded code give each thread its own long-lived copy instead of copying per message.</p>

<h3 id="sec-aliasing">Aliasing and shared_from_this</h3>
<p>Because the handle stores the object pointer and the control block pointer separately, they don't have to agree. The <em>aliasing constructor</em> <code>shared_ptr&lt;U&gt;(const shared_ptr&lt;T&gt;&amp; owner, U* p)</code> copies <code>owner</code>'s control block pointer (one increment) and stores <code>p</code> as the object pointer. The result keeps the whole <code>T</code> alive while pointing at a part of it:</p>
<pre><code>struct Feed { Quote q; int venue; };
auto f = std::make_shared&lt;Feed&gt;();
std::shared_ptr&lt;Quote&gt; q(f, &amp;f-&gt;q);      <span class="cm">// points at the member, owns the Feed</span>
<span class="cm">// f.use_count() == 2, and q and f share one control block</span></code></pre>
<p>That lets an API hand out a <code>shared_ptr</code> to one field without exposing the enclosing object, and without a second allocation.</p>
<p>The opposite problem appears inside a member function: an object managed by a <code>shared_ptr</code> wants to hand out another owner of itself, for example to register a callback that must keep it alive. <code>std::shared_ptr&lt;Session&gt;(this)</code> would create a second, independent control block, and the two would each delete the object. The object needs a way to find its existing control block, and <code>std::enable_shared_from_this&lt;T&gt;</code> gives it one by embedding a <code>mutable weak_ptr&lt;T&gt; _M_weak_this</code> in the object. The <code>shared_ptr</code> constructor detects the base class and fills that <code>weak_ptr</code> in, and <code>shared_from_this()</code> locks it. The price is 16 B per object: a <code>Session</code> with one 8 B member is 24 B. Calling <code>shared_from_this()</code> on an object no <code>shared_ptr</code> owns finds an empty <code>weak_ptr</code> and throws <code>std::bad_weak_ptr</code> (since C++17).</p>

<h3 id="sec-weak">weak_ptr</h3>
<p>Some references should observe an object without keeping it alive: a cache entry, a back-pointer from child to parent that would otherwise form a reference cycle (two <code>shared_ptr</code>s pointing at each other never reach a count of 0, so neither is freed). A <code>std::weak_ptr&lt;T&gt;</code> is the same 16 B as a <code>shared_ptr</code>, the object pointer and the control block pointer, but it counts in <code>_M_weak_count</code>, which keeps only the control block alive. It can't be dereferenced, because the object may already be gone. To use it, you call <code>lock()</code>, which returns a <code>shared_ptr</code> that is empty if the object has died.</p>
<p><code>lock()</code> can't simply increment the use count. If the count is already 0, the object has been destroyed (or is being destroyed on another thread), and incrementing it back to 1 would hand out an owner of a dead object. The operation needed is "increment if not zero", and x86 has no instruction for that, so libstdc++'s <code>_M_add_ref_lock_nothrow</code> builds it from compare-and-swap. The generated loop:</p>
<pre><code>        mov   eax, DWORD PTR 8[rax]          <span class="cm">// read the use count</span>
.L22:   test  eax, eax
        je    .L20                           <span class="cm">// 0: expired, return an empty shared_ptr</span>
        lea   ecx, 1[rax]                    <span class="cm">// desired = count + 1</span>
        lock cmpxchg DWORD PTR [rdx], ecx    <span class="cm">// store it only if the count is still eax</span>
        jne   .L22                           <span class="cm">// someone changed it: eax now holds the new value, retry</span></code></pre>
<p>Uncontended, that is one <code>lock cmpxchg</code>, 10 µops with a reciprocal throughput of 18 cycles on Skylake per Agner Fog, about the cost of a copy. Under contention each failed attempt costs another trip for the cache line, so <code>lock()</code> on a hot shared object is slower than copying a <code>shared_ptr</code>. <code>expired()</code> is just a relaxed load of the use count, and it can only be trusted when it returns true: <code>if (!w.expired()) use(*w.lock());</code> races with the last owner's release between the two calls, while <code>if (auto p = w.lock()) use(*p);</code> checks and acquires in one atomic step.</p>
<p class="refs">References: libstdc++ 15 headers <code>bits/unique_ptr.h</code>, <code>tuple</code>, <code>bits/shared_ptr_base.h</code>, <code>bits/shared_ptr.h</code>, <code>ext/atomicity.h</code>, <code>ext/concurrence.h</code> · glibc 2.43 <code>sys/single_threaded.h</code> · Itanium C++ ABI (non-trivial parameters passed by invisible reference) · Agner Fog, Instruction Tables (Skylake and Zen 4 lock-prefixed instructions) · sizes, allocations, assembly and timings checked with GCC 15.2 (<code>-std=c++20 -O2</code>, x86-64, with and without <code>-pthread</code>) on Ubuntu under WSL 2 · Lippman, Inside the C++ Object Model (vptr layout of the control block)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>An order gateway keeps 1,000,000 live orders, each owned through a smart pointer stored in a <code>std::vector</code>. Compare the total memory (handles plus heap) and the number of heap allocations for three ownership schemes.</p><p>Given:</p><ul><li>sizeof(Order) = 48 B, alignment 8 B</li><li>Scheme 1: <code>std::shared_ptr&lt;Order&gt;(new Order)</code></li><li>Scheme 2: <code>std::make_shared&lt;Order&gt;()</code></li><li>Scheme 3: <code>std::make_unique&lt;Order&gt;()</code></li><li>Handle sizes: <code>shared_ptr</code> 16 B, <code>unique_ptr</code> 8 B</li><li>Control blocks: <code>_Sp_counted_ptr</code> 24 B (vptr, two 4 B counts, owned pointer), <code>_Sp_counted_ptr_inplace</code> 16 B of base followed by the object</li><li>glibc chunk for a request of n B: n + 8 B header, rounded up to a multiple of 16 B, minimum 32 B</li><li>Ignore the vector's spare capacity</li></ul>`,
        a: `<ol class="steps"><li><strong>Scheme 1 chunks.</strong> Two allocations per order. The object request is 48 B and the control block request 24 B.<div class="math chain"><span>\\(\\displaystyle c_o = 48\\ \\text{B} + 8\\ \\text{B} = 56\\ \\text{B} \\)</span><span>\\(\\displaystyle \\to 64\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle c_b = 24\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div></li><li><strong>Scheme 1 total.</strong> Handle plus both chunks, per order.<div class="math chain"><span>\\(\\displaystyle M_1 = 10^6\\ \\text{orders} \\times \\frac{16\\ \\text{B} + 64\\ \\text{B} + 32\\ \\text{B}}{1\\ \\text{order}} \\)</span><span>\\(\\displaystyle = \\mathbf{112{,}000{,}000}\\ \\textbf{B} \\)</span></div>That is in 2,000,000 allocations.</li><li><strong>Scheme 2 chunk.</strong> One request holding the 16 B base and the 48 B object.<div class="math chain"><span>\\(\\displaystyle c_2 = 16\\ \\text{B} + 48\\ \\text{B} + 8\\ \\text{B} = 72\\ \\text{B} \\)</span><span>\\(\\displaystyle \\to 80\\ \\text{B} \\)</span></div></li><li><strong>Scheme 2 total.</strong><div class="math chain"><span>\\(\\displaystyle M_2 = 1{,}000{,}000\\ \\text{orders} \\times \\frac{16\\ \\text{B} + 80\\ \\text{B}}{1\\ \\text{order}} \\)</span><span>\\(\\displaystyle = \\mathbf{96{,}000{,}000}\\ \\textbf{B} \\)</span></div>That is in 1,000,000 allocations.</li><li><strong>Scheme 3 total.</strong> No control block, the object chunk is 64 B as in step 1, and the handle is 8 B.<div class="math chain"><span>\\(\\displaystyle M_3 = 1{,}000{,}000\\ \\text{orders} \\times \\frac{8\\ \\text{B} + 64\\ \\text{B}}{1\\ \\text{order}} \\)</span><span>\\(\\displaystyle = \\mathbf{72{,}000{,}000}\\ \\textbf{B} \\)</span></div>That is in 1,000,000 allocations.</li><li><strong>Conclusion.</strong> Shared ownership costs 24,000,000 B to 40,000,000 B more than unique ownership here, and <code>make_shared</code> recovers part of it by merging the two chunks. If the gateway has exactly one owner per order, <code>unique_ptr</code> is both smaller and free of atomic count updates.</li></ol>`
      },
      {
        q: `<p>A feed handler publishes each order-book update as a <code>std::shared_ptr&lt;const Book&gt;</code>, and 4 strategy threads each copy the same pointer for every update and destroy the copy when done. Can the shared control block keep up with the feed?</p><p>Given:</p><ul><li>Peak feed rate: 5,000,000 updates/s</li><li>Each of the 4 threads makes 1 copy and 1 destroy per update</li><li>Each copy is 1 locked read-modify-write on the use count, and each destroy is 1</li><li>CPU: Ice Lake server core at 3.0 GHz, where Agner Fog lists a reciprocal throughput of 21 cycles for <code>LOCK ADD</code> and <code>LOCK XADD</code></li><li>When threads on different cores share the line, every locked operation must first take the line from another core: 55 ns per transfer, and transfers serialize</li></ul>`,
        a: `<ol class="steps"><li><strong>Demand.</strong> Every update causes 4 copies and 4 destroys, each one locked operation on the same line.<div class="math chain"><span>\\(\\displaystyle D = \\frac{5{,}000{,}000\\ \\text{updates}}{1\\ \\text{s}} \\times \\frac{4\\ \\text{threads} \\times 2\\ \\text{ops}}{1\\ \\text{update}} \\)</span><span>\\(\\displaystyle = \\frac{40{,}000{,}000\\ \\text{ops}}{1\\ \\text{s}} \\)</span></div></li><li><strong>Contended capacity.</strong> The line moves for every operation, and the transfers serialize, so the whole system completes at most one locked operation per transfer.<div class="math chain"><span>\\(\\displaystyle C = \\frac{1\\ \\text{op}}{55\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = \\frac{18{,}181{,}818\\ \\text{ops}}{1\\ \\text{s}} \\)</span></div></li><li><strong>Compare.</strong> Demand over capacity.<div class="math chain"><span>\\(\\displaystyle \\frac{D}{C} = \\frac{40{,}000{,}000\\ \\text{ops/s}}{18{,}181{,}818\\ \\text{ops/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{2.2} \\)</span></div>The control block needs 2.2 times the operations its cache line can serve, so <strong>no</strong>: at peak the threads queue on the line and fall behind the feed.</li><li><strong>Uncontended cost, for contrast.</strong> If each thread had its own count, each operation would cost only the instruction's throughput.<div class="math chain"><span>\\(\\displaystyle t = 2\\ \\text{ops} \\times 21\\ \\text{cycles} \\times \\frac{1\\ \\text{ns}}{3.0\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = 14\\ \\text{ns per update per thread} \\)</span></div>At 5,000,000 updates/s each thread would spend 70 ms of every second, 7% of a core, on counting.</li><li><strong>Fix.</strong> Remove the shared line from the per-update path: pass <code>const Book&amp;</code> to the strategies while the handler guarantees the book outlives the callback, or publish through a per-thread slot or an epoch scheme so that no count is written per update.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Give sizeof for each type below on GCC 15 with libstdc++, explain each from the layout, and say how many heap allocations constructing the last one makes.</p><p>Given:</p><ul><li><code>struct Closer { int fd; void operator()(std::FILE* f) const; };</code></li><li><code>auto lam = [](std::FILE* f) { std::fclose(f); };</code></li><li>Types:<ul><li><code>std::unique_ptr&lt;std::FILE, int (*)(std::FILE*)&gt;</code></li><li><code>std::unique_ptr&lt;std::FILE, Closer&gt;</code></li><li><code>std::unique_ptr&lt;std::FILE, decltype(lam)&gt;</code></li><li><code>std::shared_ptr&lt;std::FILE&gt;</code> constructed as <code>std::shared_ptr&lt;std::FILE&gt;(std::fopen(path, "r"), lam)</code></li></ul></li></ul>`,
        a: `<p><strong>Function-pointer deleter: 16 B.</strong> <code>unique_ptr</code> stores <code>tuple&lt;pointer, deleter&gt;</code>. A function pointer is 8 B of state that differs between objects, so the tuple holds 8 B + 8 B.</p>
<p><strong>Closer: 16 B.</strong> The deleter has a 4 B member, so it isn't empty and can't overlap the pointer. 8 B + 4 B is padded to the 8 B alignment of the pointer, giving 16 B.</p>
<p><strong>Captureless lambda: 8 B.</strong> Its closure type is an empty class. libstdc++'s <code>tuple</code> declares empty, non-final elements <code>[[no_unique_address]]</code>, so the deleter takes no storage and the <code>unique_ptr</code> is just the pointer. The call to it inlines, so the generated code is a null test and a call to <code>fclose</code>.</p>
<p><strong>shared_ptr: 16 B, whatever the deleter.</strong> The handle is always an object pointer and a control block pointer. The deleter lives in the control block (<code>_Sp_counted_deleter</code>), reached through the block's vptr when the use count hits 0, which is why the deleter isn't part of the <code>shared_ptr</code> type. Construction makes <strong>1 allocation</strong> for the control block (24 B in libstdc++: vptr, two counts, the pointer, and the empty lambda), plus whatever <code>fopen</code> allocates for the <code>FILE</code> itself, which isn't a C++ allocation.</p>`
      },
      {
        q: `<p>A code review flags <code>double mid(std::unique_ptr&lt;Book&gt; b)</code>, called in a hot loop as <code>mid(std::move(book))</code> followed by <code>book = rebuild()</code>, and suggests <code>double mid(const Book&amp; b)</code>. Explain what the first signature costs at the machine level, and why, even though <code>unique_ptr</code> is 8 B.</p><p>Given:</p><ul><li>GCC 15, x86-64 Linux, Itanium C++ ABI, <code>-O2</code></li><li><code>mid</code> is defined in another translation unit, so it isn't inlined</li><li><code>mid</code> only reads two fields of the <code>Book</code></li></ul>`,
        a: `<p><strong>Ownership.</strong> Passing <code>unique_ptr</code> by value transfers ownership into the parameter, and the parameter is destroyed when the call ends, so every call deletes the book, and the loop then pays for <code>rebuild()</code>, a fresh <code>operator new</code>, each iteration. That is the main cost, and it is a design error rather than an ABI detail: <code>mid</code> only reads.</p>
<p><strong>The ABI cost.</strong> <code>unique_ptr</code> has a non-trivial destructor and move constructor, so the Itanium ABI treats it as non-trivial for the purposes of calls: it can't go in <code>rdi</code>. The caller materializes the parameter object in its own stack frame (move-constructing it, which stores the pointer and nulls <code>book</code>), passes the temporary's address in <code>rdi</code>, and after the call destroys the temporary: a load, a null test and a call to <code>operator delete</code>. Inside <code>mid</code>, every use of the book first loads the pointer out of the caller's temporary, one extra dependent load. The caller also gets a landing pad for the case that <code>mid</code> throws.</p>
<p><strong>The fix.</strong> <code>double mid(const Book&amp; b)</code> passes the book's address in <code>rdi</code> directly, makes no ownership change, and leaves <code>book</code> intact for the next iteration, so the <code>rebuild()</code> and its allocation disappear. Use <code>unique_ptr</code> parameters only for sinks that keep the object.</p>`
      },
      {
        q: `<p>A risk service caches order-book snapshots in <code>std::unordered_map&lt;uint64_t, std::weak_ptr&lt;Snapshot&gt;&gt;</code>, created with <code>std::make_shared</code>. After a day, RSS is several GB though only a few snapshots are in use. Explain the mechanism and quantify it.</p><p>Given:</p><ul><li>sizeof(Snapshot) = 1,048,576 B</li><li>3,000 cache entries whose snapshots have no remaining <code>shared_ptr</code> owners, but whose <code>weak_ptr</code>s are still in the map</li><li>libstdc++ <code>make_shared</code> block: 16 B of control block followed by the object, one allocation</li><li>libstdc++ <code>_Sp_counted_ptr</code> control block: a 24 B request, which glibc places in a 32 B chunk</li><li>Ignore malloc's per-chunk overhead for the large blocks</li></ul>`,
        a: `<ol class="steps"><li><strong>Mechanism.</strong> A <code>weak_ptr</code> holds a weak count, which keeps the control block alive so that <code>lock()</code> can still read the use count and report "expired". With <code>make_shared</code>, the control block and the snapshot are one allocation. When the last <code>shared_ptr</code> goes, <code>~Snapshot</code> runs, but the block can't be partly freed, so the whole allocation stays until the weak count reaches 0, which happens only when the cache entry is erased.</li><li><strong>Memory retained with make_shared.</strong><div class="math chain"><span>\\(\\displaystyle R_1 = 3{,}000\\ \\text{entries} \\times \\frac{1{,}048{,}576\\ \\text{B} + 16\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = \\mathbf{3{,}145{,}776{,}000}\\ \\textbf{B} \\)</span></div>That is about 2.93 GiB of dead snapshots.</li><li><strong>Memory retained with separate allocations.</strong> With <code>std::shared_ptr&lt;Snapshot&gt;(new Snapshot)</code>, the snapshot is freed as soon as the use count reaches 0, and only the control block lingers.<div class="math chain"><span>\\(\\displaystyle R_2 = 3{,}000\\ \\text{entries} \\times \\frac{32\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = \\mathbf{96{,}000}\\ \\textbf{B} \\)</span></div></li><li><strong>Fixes.</strong> Construct large objects that are watched by long-lived <code>weak_ptr</code>s with <code>new</code> rather than <code>make_shared</code>, or purge expired entries (check <code>expired()</code> on a sweep and erase them), which releases the weak references and frees the blocks.</li></ol>`
      },
      {
        q: `<p>Why does <code>weak_ptr::lock()</code> compile to a <code>lock cmpxchg</code> loop instead of a single <code>lock xadd</code> like a <code>shared_ptr</code> copy? What does that loop cost when 16 threads call <code>lock()</code> on the same object at once, and how would you avoid it in a cache read path?</p><p>Given:</p><ul><li>GCC 15, libstdc++, x86-64</li><li>The object is alive throughout (its use count never reaches 0 during the test)</li><li>The 16 threads run on 16 different cores</li></ul>`,
        a: `<p><strong>Why CAS.</strong> A <code>shared_ptr</code> copy starts from an owner that is alive, so the count is at least 1 and an unconditional increment is safe. A <code>weak_ptr</code> owns nothing: the use count may already be 0, meaning the object has been destroyed or another thread is in the middle of destroying it. An unconditional increment would take 0 to 1 and return an owner of a dead object. The operation needed is "increment only if nonzero", and x86 has no single instruction for it, so libstdc++'s <code>_M_add_ref_lock_nothrow</code> reads the count, returns empty if it is 0, and otherwise tries <code>lock cmpxchg</code> from the value it read to that value + 1, retrying if another thread changed the count in between.</p>
<p><strong>Cost under contention.</strong> All 16 threads read the same count and race to swap it. Only one <code>cmpxchg</code> per round can succeed, because each success changes the value the others expected, so the losers fail, reload the new value from the failed instruction, and try again. Each attempt, failed or not, needs the line in exclusive state, so every attempt is a cache line transfer between cores, and in the worst case one call can retry many times while others win. Throughput is bounded by line transfers, as for a contended copy, but with wasted transfers for failed attempts, so it is worse than 16 threads copying a <code>shared_ptr</code> (whose <code>lock xadd</code> never fails). The release of each returned <code>shared_ptr</code> adds one more <code>lock xadd</code> on the same line.</p>
<p><strong>Avoiding it.</strong> Don't take ownership per read. Keep the hot object alive by a structural guarantee (an owner that outlives the readers, or an epoch or RCU-style reclamation scheme) and give readers a raw pointer or reference. If ownership is needed, let each thread lock once and keep its own <code>shared_ptr</code> for the lifetime of a batch, so the shared count is touched once per batch rather than once per read.</p>`
      }
    ]
  }
}
]);
