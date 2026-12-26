/* Page of the region C++ Memory and Ownership (cppm), registered with addPages().
   From New to Malloc: new and delete expressions, array cookies, placement new, raw storage from malloc.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppm", [
{
  id: "cpp-heap",
  region: "cppm",
  title: "From New to Malloc",
  sections: [
    { id: "new", label: "From new to malloc and Back" },
    { id: "arraynew", label: "new[] and the Array Cookie" },
    { id: "placement", label: "Placement new and Replacing operator new" },
    { id: "rawobj", label: "malloc Gives Storage, Not an Object" }
  ],
  body: `
<p>Every <code>std::vector</code> buffer, <code>std::string</code> longer than 15 characters, map node and <code>make_shared</code> block ends in the same call chain: <code>operator new</code>, then <code>malloc</code>, then, now and then, the kernel. This page covers the C++ end of that chain: what a <code>new</code> expression compiles to, where <code>new[]</code> hides the element count, how to construct in memory you already have, and why <code>malloc</code> alone doesn't give you an object. The next page, <a href="#/cpp-malloc">Inside the Allocator</a>, opens <code>malloc</code> itself, and <a href="#/cpp-heap-growth">Heap Growth and the Hot Path</a> follows it down to the kernel. The allocator numbers are for glibc 2.43.</p>

<h3 id="sec-new">From new to malloc and Back</h3>
<p>C separates getting memory (<code>malloc</code>) from giving it meaning (assigning fields). C++ joins them, because a constructor must run on raw memory before the object exists, and a destructor must run before the memory goes back. A <em>new-expression</em> therefore compiles to two calls: <code>operator new(sizeof(T))</code>, an ordinary function that returns raw bytes, and then the constructor on those bytes. The interesting part is what happens between them if the constructor throws: the object never existed, so nobody will ever call <code>delete</code> on it, and the compiler must free the memory itself. Here is GCC 15 at <code>-O2</code> for a type whose constructor and destructor live in another file:</p>
<pre><code>struct Order { Order(long id, int qty); ~Order(); long id; int qty; };   <span class="cm">// sizeof = 16</span>
Order* make_order(long id, int qty) { return new Order(id, qty); }
void kill_order(Order* o) { delete o; }

make_order(long, int):
    mov   edi, 16
    call  operator new(unsigned long)          <span class="cm">// raw 16 B, may throw bad_alloc</span>
    mov   edx, r12d
    mov   rsi, rbp
    mov   rdi, rax                             <span class="cm">// this = the new memory</span>
    mov   rbx, rax
    call  Order::Order(long, int)              <span class="cm">// covered by a call-site entry with a landing pad</span>
    mov   rax, rbx
    ret
make_order(long, int) [clone .cold]:           <span class="cm">// landing pad: the constructor threw</span>
    mov   rdi, rbx
    mov   esi, 16
    call  operator delete(void*, unsigned long) <span class="cm">// give the 16 B back</span>
    mov   rdi, rbp
    call  _Unwind_Resume                       <span class="cm">// keep unwinding with the same exception</span>

kill_order(Order*):
    test  rdi, rdi                             <span class="cm">// delete nullptr does nothing</span>
    je    .L7
    ...
    call  Order::~Order()
    mov   esi, 16
    jmp   operator delete(void*, unsigned long) <span class="cm">// sized delete, tail call</span></code></pre>
<p>The landing pad sits in a <code>.cold</code> clone, out of the hot instruction stream, and the unwinder finds it through the call-site table described on <a href="#/cpp-exceptions/eh">Exceptions and Unwinding</a>. A replaced <code>operator new</code> that counted calls confirmed the effect: after <code>new Thrower</code> threw from its constructor, the 24 B block came back through <code>operator delete(p, 24)</code>, so a throwing constructor leaks nothing.</p>
<p>At <code>-O0</code> the same logic shows up as a flag. For <code>new T(5)</code>, with an 8 B <code>T</code> whose constructor and destructor are only declared, GCC 15 keeps "the memory still belongs to this new-expression" in <code>r13</code>. It picks a callee-saved register so that the flag survives the constructor call:</p>
<pre><code><span class="cm">// g++ -std=c++20 -O0 -masm=intel -S, endbr64 and directives trimmed</span>
make():
    ...
    mov   edi, 8
    call  operator new(unsigned long)          <span class="cm">// no test of rax afterwards</span>
    mov   rbx, rax
    mov   r13d, 1                              <span class="cm">// flag: the new-expression owns the memory</span>
    mov   esi, 5
    mov   rdi, rbx
    call  T::T(int)
    mov   eax, 0                               <span class="cm">// normal path: the flag test, folded to "don't free"</span>
    test  al, al
    je    .L6
    ...
.L6:
    mov   rax, rbx                             <span class="cm">// return the new object</span>
    ...
.L9:                                           <span class="cm">// landing pad: T::T(int) threw</span>
    mov   r12, rax                             <span class="cm">// keep the exception object</span>
    test  r13b, r13b
    je    .L8
    mov   esi, 8
    mov   rdi, rbx
    call  operator delete(void*, unsigned long) <span class="cm">// free the 8 B, no ~T() call</span>
.L8:
    mov   rdi, r12
    call  _Unwind_Resume</code></pre>
<p>The landing pad frees the memory and never calls <code>~T()</code>, because the object's lifetime never began: a constructor that throws hasn't finished, and a destructor only runs on an object whose constructor finished. The members it had already built are destroyed by the constructor's own landing pads (<a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a>). At <code>-O2</code> the flag goes away, because the pad is reached only from the constructor's call site, where the flag is always set, so the <code>.cold</code> clone above frees unconditionally.</p>
<p>There is also no null check between the two calls. <code>operator new</code> reports failure by throwing <code>std::bad_alloc</code>, so a returned pointer is never null, and the compiler passes <code>rax</code> to the constructor directly. The opposite case proves it: <code>new (std::nothrow) T(5)</code> calls <code>operator new(size_t, const std::nothrow_t&amp;)</code>, which returns null on failure, and GCC adds a <code>test rax, rax</code> and skips the constructor when it is zero.</p>
<p><code>operator new</code> itself is short. Disassembling <code>_Znwm</code> in the installed <code>libstdc++.so.6</code> (GCC 15) shows the whole function: it turns a request of 0 B into 1 B (so every <code>new</code> returns a distinct address), calls <code>malloc</code>, and returns if the result is non-null. On null it calls the installed <code>std::new_handler</code> and retries, and with no handler it throws <code>std::bad_alloc</code>. On Linux with overcommit, <code>malloc</code> almost never returns null for ordinary sizes, so in practice the loop runs once.</p>
<p><code>delete o</code> mirrors <code>new</code>: test for null (deleting a null pointer does nothing), run the destructor, then call the deallocation function. Since C++14 the compiler passes the object size to <em>sized</em> <code>operator delete(void*, size_t)</code>, because an allocator that segregates objects by size (as <a href="#/cpp-heap-growth/others">tcmalloc</a> does) can skip looking the size up. glibc stores the size in the chunk header anyway, so libstdc++'s sized delete is one instruction, <code>jmp operator delete(void*)</code>, which is one instruction, <code>jmp free</code>. For a class with a virtual destructor, <code>delete base_ptr</code> calls the <em>deleting destructor</em> through the vtable (the second destructor slot on <a href="#/cpp-dispatch/vtable">Virtual Calls</a>), because only the dynamic type knows the right size to pass.</p>
<p>Written in C, a new-expression is <code>T* p = malloc(sizeof(T));</code> followed by an init function on <code>p</code>, and a delete-expression is a fini function on <code>p</code> followed by <code>free(p)</code>. C++ adds two things the C version leaves to the programmer: the free on the constructor's exception path, and the size passed to the deallocation function. The cost is the allocator's, not the language's.</p>
<p>The cost to remember: <code>new int</code> asks for 4 B and occupies a 32 B chunk, and a <code>new</code>/<code>delete</code> pair that hits the thread cache took 9 ns to 31 ns on an Intel Core i7-8565U (Whiskey Lake, 4 cores, 8 threads, under WSL2), averaged over an untimed loop of 50,000,000 pairs pinned to one core (<code>g++ -std=c++20 -O2</code>). The range spans runs on different days: this laptop's turbo and power state moved the absolute numbers by up to 3 times, so trust the ratios on this page more than the nanoseconds. That is the fast path, served from the thread cache. A request that has to take an arena lock or ask the kernel for memory through <code>brk</code> or <code>mmap</code> costs far more, which is why latency-critical code allocates before the hot loop starts (<a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a>). The rest of the page explains both numbers.</p>

<h3 id="sec-arraynew">new[] and the Array Cookie</h3>
<p><code>delete[] p</code> receives only a pointer, yet it must run the destructor on every element. Nothing in the pointer says how many elements there are, so for element types with a non-trivial destructor the Itanium C++ ABI stores the count in an 8 B <em>cookie</em> just before the first element. For a trivially destructible type there are no destructors to run, and <code>free</code> finds the block size in the chunk header by itself, so no cookie is written. Both cases, compiled with GCC 15 <code>-O2</code>:</p>
<pre><code>struct Tick { double px; int qty; };          <span class="cm">// sizeof 16, trivial destructor</span>
Tick* make_ticks(size_t n) { return new Tick[n]; }

make_ticks(unsigned long):
    mov   rax, rdi
    shr   rax, 59                             <span class="cm">// would n * 16 overflow?</span>
    jne   .L13                                <span class="cm">// then __cxa_throw_bad_array_new_length</span>
    sal   rdi, 4                              <span class="cm">// n * 16 B, no cookie</span>
    jmp   operator new[](unsigned long)

struct Probe { ~Probe(); };                    <span class="cm">// sizeof 1, non-trivial destructor</span>
Probe* make_probes(size_t n) { return new Probe[n]; }

make_probes(unsigned long):
    mov   rbx, rdi
    lea   rdi, 8[rdi]                         <span class="cm">// n * 1 B + 8 B cookie (clamped to -1 on overflow)</span>
    call  operator new[](unsigned long)
    mov   QWORD PTR [rax], rbx                <span class="cm">// cookie = n</span>
    add   rax, 8                              <span class="cm">// the array starts after the cookie</span>
    ret

void kill_orders(Order* o) { delete[] o; }     <span class="cm">// Order from the previous section</span>

kill_orders(Order*):
    mov   rbx, QWORD PTR -8[rdi]              <span class="cm">// n = cookie</span>
    sal   rbx, 4
    add   rbx, rdi                            <span class="cm">// one past the last element</span>
.L21:
    sub   rbx, 16
    mov   rdi, rbx
    call  Order::~Order()                     <span class="cm">// destroy in reverse order</span>
    cmp   rbp, rbx
    jne   .L21
    mov   rsi, QWORD PTR -8[rbp]
    sal   rsi, 4
    lea   rdi, -8[rbp]                        <span class="cm">// the pointer malloc returned</span>
    add   rsi, 8                              <span class="cm">// size = n * 16 + 8</span>
    jmp   operator delete[](void*, unsigned long)</code></pre>
<p>Run against glibc 2.43, <code>new Order[5]</code> wrote 5 into the cookie, called <code>malloc(88)</code> (5 × 16 B + 8 B), got a 96 B chunk, and <code>delete[]</code> passed 88 to the sized deallocation function. An over-aligned element type gets a cookie as wide as its alignment so that the elements stay aligned: for <code>struct alignas(32) Wide { double v[4]; ~Wide(); }</code>, GCC computes <code>(n + 1) * 32</code> and calls the aligned <code>operator new[](size_t, align_val_t{32})</code>, so the cookie occupies 32 B.</p>
<p>The cookie explains why mixing the forms breaks. <code>delete</code> on memory from <code>new Order[4]</code> runs one destructor and then frees the element pointer, which is 8 B past the address <code>malloc</code> returned. glibc looks for a chunk header 16 B below that pointer, finds a chunk address that is not 16 B aligned, and aborts: the test program printed <code>free(): invalid pointer</code> and died with SIGABRT (GCC 15 also warns with <code>-Wmismatched-new-delete</code>). For a trivially destructible type the same mistake frees the right address and appears to work, which is how the bug survives until someone adds a <code>std::string</code> member. The reverse, <code>delete[]</code> on a single object, reads 8 B of unrelated memory as the count and runs that many destructors.</p>

<h3 id="sec-placement">Placement new and Replacing operator new</h3>
<p>Because a new-expression is "allocate, then construct", C++ lets you supply the first half yourself. <em>Placement new</em>, <code>new (addr) T(args)</code>, calls a predefined <code>operator new(size_t, void*)</code> that simply returns <code>addr</code>, so the expression compiles to the constructor call alone:</p>
<pre><code>alignas(Order) unsigned char slot[sizeof(Order)];
Order* emplace_order(long id, int qty) { return new (slot) Order(id, qty); }

emplace_order(long, int):
    mov   edx, esi
    mov   rsi, rdi
    lea   rdi, slot[rip]                      <span class="cm">// this = &amp;slot, no allocation</span>
    call  Order::Order(long, int)
    lea   rax, slot[rip]
    ret</code></pre>
<p>This is how <code>vector</code> builds elements in its spare capacity (<code>std::construct_at</code> is placement new) and how every pool allocator in <a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a> works. The matching destruction is an explicit <code>p-&gt;~T()</code>, with no <code>delete</code>, because the memory was never allocated by <code>new</code>. The storage must be suitably aligned and big enough, which is why the slot is declared <code>alignas(Order)</code>.</p>
<p>The second half can be replaced too. The global <code>operator new</code> and <code>operator delete</code> are <em>replaceable</em>: if your program defines them, the linker resolves every call to your definitions instead of libstdc++'s, including the calls inside <code>vector</code>, <code>string</code> and the standard library's compiled code, because they reach <code>_Znwm</code> through the dynamic symbol table and the executable's definition wins. A counting version is the quickest way to prove a hot loop allocates nothing:</p>
<pre><code>static unsigned long g_allocs;
void* operator new(std::size_t n) {
  ++g_allocs;
  void* p = std::malloc(n ? n : 1);
  if (!p) throw std::bad_alloc{};
  return p;
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }</code></pre>
<p>With it, 1,000 insertions into a <code>std::map&lt;int, int&gt;</code> counted exactly 1,000 allocations, one 40 B node each. Replace the sized and array forms too if code may call them (the defaults forward to the forms above). Class-specific <code>operator new</code> works the same way but applies only to that class and its derived classes, which is the hook for a per-type pool.</p>

<h3 id="sec-rawobj">malloc Gives Storage, Not an Object</h3>
<p>A C programmer's first C++ allocation is often <code>T* p = static_cast&lt;T*&gt;(std::malloc(sizeof(T)));</code>. It compiles and it usually seems to work, but for a class with a constructor it produces a pointer to bytes, not to a <code>T</code>. Seeing why takes the two halves of the line apart.</p>
<p><code>static_cast&lt;T*&gt;</code> is a conversion the compiler checks: it accepts only conversions that make sense in the type system, such as <code>void*</code> to an object pointer, or a base class pointer to a derived one. C converts <code>void*</code> to any object pointer silently, and C++ forbids that implicit conversion so that losing type information always shows up in the source. A conversion with no meaning in the type system, such as <code>int*</code> to <code>T*</code>, doesn't compile as a <code>static_cast</code> and needs <code>reinterpret_cast</code>, which says "treat these bits as that type" and is checked by nobody. From <code>void*</code>, the cast emits no instructions at all: <code>T* cast_only(void* raw) { return static_cast&lt;T*&gt;(raw); }</code> compiles at <code>-O2</code> to <code>mov rax, rdi</code> and <code>ret</code>, the address unchanged. (A cast between a base and a derived class can add an offset, when the base isn't the first subobject.) It changes the type of the expression and does nothing to memory, so it can't create an object.</p>
<p><code>malloc</code> doesn't create one either. It returns storage, and no constructor runs on it, so the bytes are indeterminate: whatever a previously freed chunk left there, or zeros when the chunk is carved from pages the kernel just handed out (<a href="#/cpp-heap-growth/top">The Top Chunk and brk</a>). Using <code>p-&gt;member</code> or calling a member function is undefined behavior because no <code>T</code> object exists at that address, whatever the bytes are. C++20 rescues the C idiom only for <em>implicit-lifetime</em> types (P0593R6): scalars, arrays, aggregates whose destructor isn't user-provided, and classes with at least one trivial constructor and a trivial destructor. For those, <code>malloc</code> implicitly creates the object the program goes on to use. A class with a user-provided destructor is never one. A user-provided constructor alone doesn't disqualify a class whose copy constructor is still trivial, but then the object <code>malloc</code> creates has not run that constructor, so its members still hold whatever bytes were there. The rule for the other direction is simpler: <code>free</code> is a C function that receives a bare pointer, and it never runs a destructor.</p>
<p>The correct version keeps <code>malloc</code> for the storage and adds the two missing steps, constructing with placement new from the previous section and destroying with an explicit destructor call:</p>
<pre><code>void* raw = std::malloc(sizeof(T));
if (!raw) throw std::bad_alloc{};    <span class="cm">// placement new on a null pointer is undefined</span>
T* p = new (raw) T(5);               <span class="cm">// lifetime begins: the constructor runs on raw</span>
...
p-&gt;~T();                             <span class="cm">// lifetime ends: the destructor runs</span>
std::free(raw);                      <span class="cm">// the storage goes back</span>

<span class="cm">// the placement form of operator new, as GCC 15 emits it at -O0</span>
operator new(unsigned long, void*):
    push  rbp
    mov   rbp, rsp
    mov   QWORD PTR -8[rbp], rdi      <span class="cm">// spill the size, never used</span>
    mov   QWORD PTR -16[rbp], rsi     <span class="cm">// spill the pointer</span>
    mov   rax, QWORD PTR -16[rbp]     <span class="cm">// return it unchanged</span>
    pop   rbp
    ret</code></pre>
<p>That is the whole function. libstdc++ defines it inline in <code>&lt;new&gt;</code>, so at <code>-O2</code> it vanishes and the sequence is <code>call malloc</code>, then <code>call T::T(int)</code> with <code>rdi</code> set to the returned pointer. One difference from a plain new-expression shows up on the exception path. If the constructor throws, the compiler calls the matching placement <code>operator delete(void*, void*)</code>, which does nothing, so the <code>malloc</code>ed block is not freed. The code that called <code>malloc</code> owns it and must free it.</p>
<p>The destructor call is the half people skip, so it is worth being exact about what it does. A destructor runs its body, then destroys the members in reverse declaration order, then the bases (<a href="#/cpp-ctor/order">The Order of Bases and Members</a>). For a class whose members are all <code>int</code>s and that declares no destructor, the implicit one is trivial and compiles to nothing: <code>p-&gt;~Plain()</code> is a bare <code>ret</code> at <code>-O0</code>. Either way, once it returns the object's lifetime has ended but the storage is still there, untouched. The program may build a new object in it with another placement new, or give it back with <code>free</code>. The destructor and <code>free</code> release different things, which the table shows for a class holding a vector:</p>
<div class="tbl"><table>
<thead><tr><th>Call</th><th>What it releases</th><th>For <code>struct Book { std::vector&lt;int&gt; ids; }</code> (24 B), after 1,000 <code>push_back</code> calls</th><th>If it is skipped</th></tr></thead>
<tbody>
<tr><td><code>p-&gt;~Book()</code></td><td>What the object owns</td><td>The implicit destructor runs <code>ids</code>' destructor, which frees the element buffer: capacity 1,024 ints × 4 B = 4096 B</td><td>The 4096 B buffer leaks. LeakSanitizer reports "Direct leak of 4096 byte(s) in 1 object(s)", allocated from <code>_M_realloc_append</code>.</td></tr>
<tr><td><code>std::free(raw)</code></td><td>The object's own storage</td><td>The 24 B <code>malloc</code> returned, which held the vector's three pointers</td><td>The 24 B block leaks.</td></tr>
</tbody>
</table></div>
<p>The program behind the table runs clean under <code>-fsanitize=address,undefined</code>, and reports that leak when the destructor call is skipped. <code>delete p</code> does both steps in the right order, which is why the new-expression is the default and this split is for allocators and containers that manage storage themselves.</p>

<p class="refs">References: Itanium C++ ABI, section 2.7 (array operator new cookies) · ISO C++20 [expr.new], [expr.delete], [new.delete], [mem.res], [expr.static.cast], [class.prop] (implicit-lifetime classes), [class.dtor] · P0593R6, Implicit creation of objects for low-level object manipulation · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, libstdc++ 15, runnable programs checked with -fsanitize=address,undefined · malloc experiments on glibc 2.43 (Ubuntu 2.43-2ubuntu2.8) with strace 6.19, timed on an Intel Core i7-8565U under WSL2 (kernel 6.18)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A replay tool allocates three arrays with <code>new[]</code>. For each one, how many bytes does the program request from the allocation function, and how far past the start of that block is the pointer the program gets back?</p><pre><code>struct Fill { std::uint64_t id; std::int64_t px; std::string venue; };
struct Tick { std::int64_t px; std::int64_t qty; std::uint32_t venue; };
struct alignas(64) Slot { std::uint64_t seq; std::string text; };

Fill* f = new Fill[1500];
Tick* t = new Tick[1500];
Slot* s = new Slot[1500];</code></pre><p>Given:</p><ul><li>x86-64 Linux, GCC 15, Itanium C++ ABI. <code>size_t</code> is 8 B</li><li><code>std::string</code> is 32 B with 8 B alignment and has a non-trivial destructor</li><li>The 8 B integers have 8 B alignment, and <code>uint32_t</code> is 4 B with 4 B alignment</li><li>The ABI stores the element count in a cookie in front of the array only when the element type has a non-trivial destructor. The cookie's size is the larger of 8 B and the element's alignment</li><li>None of the classes defines its own <code>operator new[]</code> or <code>operator delete[]</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>Fill's size.</strong> No padding is needed: 8 B + 8 B + 32 B = 48 B, with 8 B alignment.</li>
<li><strong>Fill's request.</strong> The string member gives <code>Fill</code> a non-trivial destructor, so <code>delete[]</code> has to know how many destructors to run, and the count is stored in front. The cookie is the larger of 8 B and 8 B, so 8 B:
<div class="math chain"><span>\\(\\displaystyle R_{\\text{Fill}} = 1500\\ \\text{elements} \\times \\frac{48\\ \\text{B}}{1\\ \\text{element}} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{72{,}008}\\ \\textbf{B} \\)</span></div>
<code>f</code> is <strong>8 B</strong> past the start of the block.</li>
<li><strong>Tick's size.</strong> The members end at 8 B + 8 B + 4 B = 20 B, rounded up to a multiple of the 8 B alignment: 24 B.</li>
<li><strong>Tick's request.</strong> <code>Tick</code> is trivially destructible, so <code>delete[]</code> runs no destructors and needs no count:
<div class="math chain"><span>\\(\\displaystyle R_{\\text{Tick}} = 1500\\ \\text{elements} \\times \\frac{24\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = \\mathbf{36{,}000}\\ \\textbf{B} \\)</span></div>
<code>t</code> is the start of the block, an offset of <strong>0 B</strong>.</li>
<li><strong>Slot's size.</strong> The members end at 8 B + 32 B = 40 B, rounded up to a multiple of the 64 B alignment: 64 B.</li>
<li><strong>Slot's request.</strong> The string makes the destructor non-trivial, so there is a cookie. It can't be just 8 B, because the first element must itself start on a 64 B boundary. The cookie is the larger of 8 B and 64 B:
<div class="math chain"><span>\\(\\displaystyle R_{\\text{Slot}} = 1500\\ \\text{elements} \\times \\frac{64\\ \\text{B}}{1\\ \\text{element}} + 64\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{96{,}064}\\ \\textbf{B} \\)</span></div>
<code>s</code> is <strong>64 B</strong> past the start. Because 64 B is more than the default 16 B alignment, the call goes to the aligned overload, <code>operator new[](size_t, std::align_val_t)</code>.</li>
<li><strong>Why the offset matters.</strong> <code>delete[] f</code> passes the start of the block, 8 B before <code>f</code>, to <code>operator delete[]</code>. That is why <code>delete f</code> and <code>free(f)</code> hand the allocator a pointer it never returned, while the same mistake on <code>t</code> happens to pass the right address and hides until someone adds a string to <code>Tick</code>.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A code review finds <code>Quote* q = new Quote[n];</code> released with <code>delete q;</code>, where <code>Quote</code> has a <code>std::string</code> member. The author says it passed tests last month, before the string was added, when <code>Quote</code> held only numbers. Explain exactly what happens now and then, in terms of the generated code and glibc 2.43, and why the tests passed.</p><p>Given:</p><ul><li>GCC 15, x86-64, Itanium C++ ABI, glibc 2.43</li><li>Last month <code>Quote</code> was trivially destructible, now its implicit destructor destroys the string</li><li>Assume the program is not built with ASan</li></ul>`,
        a: `<p>Now that <code>Quote</code> has a non-trivial destructor, <code>new Quote[n]</code> asks <code>operator new[]</code> for <code>n * sizeof(Quote) + 8</code> bytes, stores <code>n</code> in the first 8 B (the array cookie) and returns the address 8 B later. <code>delete q</code> is the single-object form: it runs <code>~Quote</code> once, on <code>q[0]</code>, and passes <code>q</code> itself to <code>operator delete</code>, which calls <code>free(q)</code>. But <code>q</code> is not the pointer <code>malloc</code> returned. glibc computes the chunk address as <code>q - 16</code>, which is 8 B off a 16 B boundary, and its first check in <code>free</code> rejects it: the process prints <code>free(): invalid pointer</code> and aborts. Even if it didn't, the other <code>n - 1</code> strings would never be destroyed, leaking any that had outgrown the 15-character SSO buffer.</p>
<p>Last month <code>Quote</code> was trivially destructible, so the compiler wrote no cookie: <code>new Quote[n]</code> returned exactly <code>malloc</code>'s pointer, and <code>delete q</code> freed that same pointer, while the missing destructor calls did nothing anyway. The undefined behavior had no visible effect, which is why the tests passed. GCC 15 flags the mismatch with <code>-Wmismatched-new-delete</code>, and ASan reports it as alloc-dealloc-mismatch. The fix is <code>delete[] q</code>, or better, <code>std::vector&lt;Quote&gt;</code> or <code>std::unique_ptr&lt;Quote[]&gt;</code>, whose deleters always pick the matching form.</p>`
      }
    ]
  }
}
]);
