/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Heap Allocation Down to the Kernel: new and delete, glibc ptmalloc chunks, bins, arenas, brk and mmap, allocators for hot paths.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Every malloc number is for glibc 2.43
   (Ubuntu 2.43-2ubuntu2.8), checked against malloc/malloc.c at tag glibc-2.43 and by
   experiment. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-heap",
  region: "cpph",
  title: "Heap Allocation Down to the Kernel",
  sections: [{ id: "new", label: "From new to malloc and Back" }, { id: "arraynew", label: "new[] and the Array Cookie" }, { id: "placement", label: "Placement new and Replacing operator new" }, { id: "rawobj", label: "malloc Gives Storage, Not an Object" }, { id: "chunks", label: "The Chunk Header" }, { id: "free-chunks", label: "Free Chunks Hold Their Own Links" }, { id: "bins", label: "The Bins" }, { id: "versions", label: "What Changed in Recent glibc Releases" }, { id: "malloc-path", label: "What malloc Searches" }, { id: "free-path", label: "What free Does" }, { id: "top", label: "The Top Chunk and brk" }, { id: "mmap", label: "Large Blocks and the mmap Threshold" }, { id: "arenas", label: "Arenas and Threads" }, { id: "frag", label: "Fragmentation" }, { id: "hotpath", label: "Keeping malloc off the Hot Path" }, { id: "others", label: "jemalloc and tcmalloc" }],
  body: `
<p>Every <code>std::vector</code> buffer, <code>std::string</code> longer than 15 characters, map node and <code>make_shared</code> block ends in the same call chain: <code>operator new</code>, then <code>malloc</code>, then, now and then, the kernel. This page follows that chain from the C++ expression down to the system call, with glibc's allocator (ptmalloc) in full detail, because its data structures explain both its speed when it is fast and its latency spikes when it is not. Every allocator number on this page is for <strong>glibc 2.43</strong>, the version installed here, read from <code>malloc/malloc.c</code> at the <code>glibc-2.43</code> tag and confirmed by small C programs that read chunk headers, call <code>malloc_usable_size</code> and <code>malloc_info</code>, and trace system calls with <code>strace</code>. glibc 2.43 changed two numbers most references still quote (the tcache now holds 16 chunks per size, and fastbins are gone), so <a href="#/cpp-heap/versions">the version notes</a> list what moved and when.</p>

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
<p>The landing pad sits in a <code>.cold</code> clone, out of the hot instruction stream, and the unwinder finds it through the call-site table described on <a href="#/cpp-runtime/eh">Exceptions and Unwinding</a>. A replaced <code>operator new</code> that counted calls confirmed the effect: after <code>new Thrower</code> threw from its constructor, the 24 B block came back through <code>operator delete(p, 24)</code>, so a throwing constructor leaks nothing.</p>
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
<p><code>delete o</code> mirrors <code>new</code>: test for null (deleting a null pointer does nothing), run the destructor, then call the deallocation function. Since C++14 the compiler passes the object size to <em>sized</em> <code>operator delete(void*, size_t)</code>, because an allocator that segregates objects by size (as <a href="#/cpp-heap/others">tcmalloc</a> does) can skip looking the size up. glibc stores the size in the chunk header anyway, so libstdc++'s sized delete is one instruction, <code>jmp operator delete(void*)</code>, which is one instruction, <code>jmp free</code>. For a class with a virtual destructor, <code>delete base_ptr</code> calls the <em>deleting destructor</em> through the vtable (the second destructor slot on <a href="#/cpp-dispatch/vtable">Virtual Calls</a>), because only the dynamic type knows the right size to pass.</p>
<p>Written in C, a new-expression is <code>T* p = malloc(sizeof(T));</code> followed by an init function on <code>p</code>, and a delete-expression is a fini function on <code>p</code> followed by <code>free(p)</code>. C++ adds two things the C version leaves to the programmer: the free on the constructor's exception path, and the size passed to the deallocation function. The cost is the allocator's, not the language's.</p>
<p>The cost to remember: <code>new int</code> asks for 4 B and occupies a 32 B chunk, and a <code>new</code>/<code>delete</code> pair that hits the thread cache took 9 ns to 31 ns on an Intel Core i7-8565U (Whiskey Lake, 4 cores, 8 threads, under WSL2), averaged over an untimed loop of 50,000,000 pairs pinned to one core (<code>g++ -std=c++20 -O2</code>). The range spans runs on different days: this laptop's turbo and power state moved the absolute numbers by up to 3 times, so trust the ratios on this page more than the nanoseconds. That is the fast path, served from the thread cache. A request that has to take an arena lock or ask the kernel for memory through <code>brk</code> or <code>mmap</code> costs far more, which is why latency-critical code allocates before the hot loop starts (<a href="#/cpp-heap/hotpath">Keeping malloc off the Hot Path</a>). The rest of the page explains both numbers.</p>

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
<p>This is how <code>vector</code> builds elements in its spare capacity (<code>std::construct_at</code> is placement new) and how every pool allocator in <a href="#/cpp-heap/hotpath">the last section</a> works. The matching destruction is an explicit <code>p-&gt;~T()</code>, with no <code>delete</code>, because the memory was never allocated by <code>new</code>. The storage must be suitably aligned and big enough, which is why the slot is declared <code>alignas(Order)</code>.</p>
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
<p><code>malloc</code> doesn't create one either. It returns storage, and no constructor runs on it, so the bytes are indeterminate: whatever a previously freed chunk left there, or zeros when the chunk is carved from pages the kernel just handed out (<a href="#/cpp-heap/top">The Top Chunk and brk</a>). Using <code>p-&gt;member</code> or calling a member function is undefined behavior because no <code>T</code> object exists at that address, whatever the bytes are. C++20 rescues the C idiom only for <em>implicit-lifetime</em> types (P0593R6): scalars, arrays, aggregates whose destructor isn't user-provided, and classes with at least one trivial constructor and a trivial destructor. For those, <code>malloc</code> implicitly creates the object the program goes on to use. A class with a user-provided destructor is never one. A user-provided constructor alone doesn't disqualify a class whose copy constructor is still trivial, but then the object <code>malloc</code> creates has not run that constructor, so its members still hold whatever bytes were there. The rule for the other direction is simpler: <code>free</code> is a C function that receives a bare pointer, and it never runs a destructor.</p>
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
<p>The destructor call is the half people skip, so it is worth being exact about what it does. A destructor runs its body, then destroys the members in reverse declaration order, then the bases (<a href="#/cpp-objects/order">The Order of Bases and Members</a>). For a class whose members are all <code>int</code>s and that declares no destructor, the implicit one is trivial and compiles to nothing: <code>p-&gt;~Plain()</code> is a bare <code>ret</code> at <code>-O0</code>. Either way, once it returns the object's lifetime has ended but the storage is still there, untouched. The program may build a new object in it with another placement new, or give it back with <code>free</code>. The destructor and <code>free</code> release different things, which the table shows for a class holding a vector:</p>
<div class="tbl"><table>
<thead><tr><th>Call</th><th>What it releases</th><th>For <code>struct Book { std::vector&lt;int&gt; ids; }</code> (24 B), after 1,000 <code>push_back</code> calls</th><th>If it is skipped</th></tr></thead>
<tbody>
<tr><td><code>p-&gt;~Book()</code></td><td>What the object owns</td><td>The implicit destructor runs <code>ids</code>' destructor, which frees the element buffer: capacity 1,024 ints × 4 B = 4096 B</td><td>The 4096 B buffer leaks. LeakSanitizer reports "Direct leak of 4096 byte(s) in 1 object(s)", allocated from <code>_M_realloc_append</code>.</td></tr>
<tr><td><code>std::free(raw)</code></td><td>The object's own storage</td><td>The 24 B <code>malloc</code> returned, which held the vector's three pointers</td><td>The 24 B block leaks.</td></tr>
</tbody>
</table></div>
<p>The program behind the table runs clean under <code>-fsanitize=address,undefined</code>, and reports that leak when the destructor call is skipped. <code>delete p</code> does both steps in the right order, which is why the new-expression is the default and this split is for allocators and containers that manage storage themselves.</p>

<h3 id="sec-chunks">The Chunk Header</h3>
<p><code>free(p)</code> gets nothing but an address, so the allocator must recover the block's size from the address alone. ptmalloc's answer is to put the size in the 8 B immediately below every pointer it returns. The unit it manages is a <em>chunk</em>: a header plus the user's bytes, where "chunk" names the header address and "mem" the pointer the user sees, 16 B later. <code>malloc/malloc.c</code> declares the header as a struct whose fields overlay the start of the chunk:</p>
<pre><code>struct malloc_chunk {                      <span class="cm">// glibc 2.43 malloc/malloc.c</span>
  size_t mchunk_prev_size;  <span class="cm">// size of the previous chunk, only meaningful if it is free</span>
  size_t mchunk_size;       <span class="cm">// this chunk's size in bytes, low 3 bits are flags</span>
  struct malloc_chunk* fd;  <span class="cm">// free chunks only: next chunk in the bin</span>
  struct malloc_chunk* bk;  <span class="cm">//                    previous chunk in the bin</span>
  struct malloc_chunk* fd_nextsize; <span class="cm">// free large chunks only: next smaller size</span>
  struct malloc_chunk* bk_nextsize; <span class="cm">//                         next larger size</span>
};</code></pre>
<p>Every chunk size is a multiple of 16 B, because glibc's <code>MALLOC_ALIGNMENT</code> on x86-64 is 16 B (twice <code>sizeof(size_t)</code>, and the alignment of <code>long double</code> and SSE types, so any object type fits). A multiple of 16 always has its low 4 bits clear, and glibc spends three of them on flags:</p>
<div class="tbl"><table>
<tr><th>Bit of the size field</th><th>Name</th><th>Meaning when set</th><th>Why the allocator needs it</th></tr>
<tr><td>bit 0 (0x1)</td><td><code>PREV_INUSE</code> (P)</td><td>The chunk just below this one in memory is in use (or sits in a tcache)</td><td><code>free</code> reads it to decide whether it can merge backward, and only then trusts <code>prev_size</code></td></tr>
<tr><td>bit 1 (0x2)</td><td><code>IS_MMAPPED</code> (M)</td><td>The chunk is its own <code>mmap</code> mapping</td><td><code>free</code> must <code>munmap</code> it instead of binning it, and the other bits are ignored</td></tr>
<tr><td>bit 2 (0x4)</td><td><code>NON_MAIN_ARENA</code> (A)</td><td>The chunk belongs to a thread arena, not the main arena</td><td><code>free</code> must find and lock the right arena (see <a href="#/cpp-heap/arenas">Arenas</a>)</td></tr>
</table></div>
<p>The size of a chunk for a request of <code>req</code> bytes is <code>(req + 8 + 15) &amp; ~15</code>, with a minimum of 32 B (glibc's <code>request2size</code>). Only 8 B are added, not 16, and the reason is the cleverest trick in the layout: the <code>prev_size</code> field of the <em>next</em> chunk is only read when this chunk is free, so while this chunk is in use its last 8 B can hold user data. A 32 B chunk therefore serves up to 24 B: 8 B of size field, 16 B of its own space, and 8 B borrowed from the neighbour's <code>prev_size</code>. The experiment confirmed it: after <code>memset(a, 0xAB, 24)</code> on <code>a = malloc(24)</code>, the next chunk's <code>prev_size</code> slot read <code>0xabababababababab</code> while its size field (<code>0x21</code>, size 32 with P set) was untouched.</p>
<p>The minimum of 32 B comes from free chunks, not allocated ones. A chunk must be able to go on a doubly linked free list, so it needs room for the size field, <code>fd</code> and <code>bk</code>, plus the footer that lives in the next chunk's <code>prev_size</code>. glibc defines <code>MIN_CHUNK_SIZE</code> as <code>offsetof(struct malloc_chunk, fd_nextsize)</code>, which is 32 B on 64-bit, already a multiple of 16. So <code>malloc(0)</code>, <code>malloc(1)</code> and <code>malloc(24)</code> all take 32 B. You can watch this with a few lines that read the header (run it without ASan, which replaces <code>malloc</code>):</p>
<pre><code>[[gnu::noinline]] static std::size_t header(void* p) {   <span class="cm">// the 8 B just below the pointer</span>
  std::size_t h;
  std::memcpy(&amp;h, static_cast&lt;char*&gt;(p) - 8, sizeof h);
  return h;
}
int main() {
  for (std::size_t req : {1, 24, 25, 1000, 200000}) {
    void* p = std::malloc(req);
    std::size_t h = header(p);
    std::printf("malloc(%6zu): chunk %6zu B  usable %6zu B  P=%zu M=%zu A=%zu\\n",
                req, h &amp; ~std::size_t{7}, malloc_usable_size(p), h &amp; 1, (h &gt;&gt; 1) &amp; 1, (h &gt;&gt; 2) &amp; 1);
    std::free(p);
  }
}
<span class="cm">// glibc 2.43 output:</span>
<span class="cm">// malloc(     1): chunk     32 B  usable     24 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(    24): chunk     32 B  usable     24 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(    25): chunk     48 B  usable     40 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(  1000): chunk   1008 B  usable   1000 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(200000): chunk 200688 B  usable 200680 B  P=0 M=1 A=0</span></code></pre>
<p>Consecutive <code>malloc(24)</code> calls on a fresh heap returned addresses exactly 32 B apart, and every pointer was 16 B aligned. The 200,000 B request crossed the <a href="#/cpp-heap/mmap">mmap threshold</a>, so it has the M bit and a page-rounded size.</p>
<div class="tbl"><svg viewBox="0 0 700 260" style="min-width:560px" role="img" aria-label="Two views of the same 48 byte chunk returned by malloc(40). On the left, in use: the prev_size word at the chunk address belongs to the previous chunk, the size word holds 48 with flag bits A, M and P, and the pointer malloc returns is 16 bytes in, followed by 32 bytes of user data and then the next chunk's prev_size word, which also holds user data, for 40 usable bytes. The next chunk's size word has P equal to 1. On the right, free: the same size word, then fd and bk pointers where the user data was, 16 bytes unused (fd_nextsize and bk_nextsize, used only in large chunks), then the next chunk's prev_size word holding 48 as a footer, and the next chunk's size word with P equal to 0." style="max-width:700px">
<g style="fill:var(--surface);stroke:var(--muted);stroke-width:1.2;stroke-dasharray:4 3">
<rect x="110" y="40" width="200" height="26"/><rect x="460" y="40" width="200" height="26"/>
</g>
<g style="fill:var(--surface);stroke:var(--muted);stroke-width:1.2">
<rect x="110" y="66" width="200" height="26"/><rect x="460" y="66" width="200" height="26"/>
<rect x="110" y="222" width="200" height="26"/><rect x="460" y="222" width="200" height="26"/>
<rect x="460" y="144" width="200" height="52" style="stroke-dasharray:4 3"/>
</g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5">
<rect x="110" y="92" width="200" height="104"/><rect x="110" y="196" width="200" height="26"/>
<rect x="460" y="92" width="200" height="26"/><rect x="460" y="118" width="200" height="26"/>
<rect x="460" y="196" width="200" height="26"/>
</g>
<g style="fill:var(--ink);font-size:12px;text-anchor:middle">
<text x="210" y="24" style="font-weight:600">In use: malloc(40), 48 B chunk</text>
<text x="560" y="24" style="font-weight:600">Free, in a small bin</text>
<text x="210" y="57" style="fill:var(--muted)">prev_size (previous chunk's data)</text>
<text x="210" y="83" style="font-family:var(--mono)">size = 48 | A | M | P</text>
<text x="210" y="140">user data</text><text x="210" y="156" style="fill:var(--muted)">32 B</text>
<text x="210" y="213">last 8 B of user data</text>
<text x="210" y="239" style="font-family:var(--mono)">next size | P = 1</text>
<text x="560" y="57" style="fill:var(--muted)">prev_size (previous chunk's data)</text>
<text x="560" y="83" style="font-family:var(--mono)">size = 48 | A | 0 | P</text>
<text x="560" y="109" style="font-family:var(--mono)">fd: next chunk in bin</text>
<text x="560" y="135" style="font-family:var(--mono)">bk: previous chunk in bin</text>
<text x="560" y="166" style="fill:var(--muted)">unused here</text><text x="560" y="182" style="fill:var(--muted)">(fd_nextsize, bk_nextsize if large)</text>
<text x="560" y="213" style="font-family:var(--mono)">footer: prev_size = 48</text>
<text x="560" y="239" style="font-family:var(--mono)">next size | P = 0</text>
</g>
<g style="fill:var(--muted);font-size:11px;text-anchor:end;font-family:var(--mono)">
<text x="104" y="57">chunk</text><text x="104" y="83">chunk+8</text><text x="104" y="109">mem = chunk+16</text><text x="104" y="213">next chunk</text><text x="104" y="239">next+8</text>
<text x="454" y="57">chunk</text><text x="454" y="83">chunk+8</text><text x="454" y="109">chunk+16</text><text x="454" y="135">chunk+24</text><text x="454" y="213">next chunk</text><text x="454" y="239">next+8</text>
</g>
<path d="M318,92 h6 v130 h-6" style="fill:none;stroke:var(--trace);stroke-width:1.2"/>
<g style="fill:var(--muted);font-size:11px">
<text x="330" y="150">40 B usable:</text><text x="330" y="164">32 B + the next</text><text x="330" y="178">chunk's prev_size</text>
</g>
</svg></div>
<p>The same 48 B change meaning when the chunk is freed. The pointers live where the user's data was, and the footer lives in the next chunk's <code>prev_size</code>, which is free to use because this chunk no longer holds data. The next chunk's P bit records which view applies. Tcache chunks keep P = 1 and hold only a next pointer and a key.</p>

<h3 id="sec-free-chunks">Free Chunks Hold Their Own Links</h3>
<p>An allocator needs lists of free blocks, and the lists need nodes. Allocating separate nodes would need an allocator, so ptmalloc stores the list pointers inside the free blocks themselves: once a chunk is free, its user bytes belong to nobody, and the first 16 B after the header become <code>fd</code> and <code>bk</code>. This costs no memory at all, and it is the reason a chunk can never be smaller than 32 B. Large free chunks also use the next 16 B for <code>fd_nextsize</code> and <code>bk_nextsize</code>, a second list that links only the first chunk of each distinct size in a large bin, so a best-fit search skips runs of equal sizes.</p>
<p>The <em>boundary tag</em> is the other half of the design, an idea from Knuth that CS:APP describes for explicit free lists. When a chunk is freed, the allocator wants to merge it with a free neighbour so that free space does not splinter. The neighbour above is easy: its header is at <code>chunk + size</code>. The neighbour below is the problem, since nothing in this chunk says where it starts. So a free chunk writes its size a second time at its end, in the next chunk's <code>prev_size</code>, and clears the P bit in the next chunk's size field. When <code>free</code> sees P clear, it reads <code>prev_size</code> and steps back that far to the start of the free neighbour. An in-use chunk doesn't need a footer, because nobody will ever merge into it, so the footer exists only in free chunks and the space goes to user data otherwise. The experiment showed the whole mechanism: freeing a 2,000 B block changed its upper neighbour's size field from <code>0x7e1</code> to <code>0x7e0</code> (P cleared) and wrote 2,016, the freed chunk's size, into the neighbour's <code>prev_size</code>.</p>
<p>The tcache (next section) uses an even smaller overlay: a singly linked <code>next</code> pointer at the user address, and a <code>key</code> word after it that marks "this chunk is in a tcache" so that a second <code>free</code> of the same pointer is caught (<code>free(): double free detected in tcache 2</code>). Since glibc 2.32 the stored <code>next</code> is mangled by <em>safe-linking</em>: glibc stores <code>(address_of_the_field &gt;&gt; 12) ^ next</code>, so a heap overflow that overwrites the field with a plain address produces, in 15 cases out of 16, a misaligned pointer that the next <code>malloc</code> rejects (<code>malloc(): unaligned tcache chunk detected</code>). Doubly linked bins get a different check: before unlinking a chunk, glibc verifies <code>p-&gt;fd-&gt;bk == p</code> and <code>p-&gt;bk-&gt;fd == p</code>, and that the chunk's size equals the next chunk's <code>prev_size</code>. These checks exist because the allocator's metadata sits right next to user data, where any buffer overrun can corrupt it.</p>

<h3 id="sec-bins">The Bins</h3>
<p>A free list is only useful if the allocator can find a chunk of the right size without walking everything, so ptmalloc keeps many lists, each for a size range, called <em>bins</em>. In glibc 2.43 there are two layers: a per-thread cache that needs no lock, and per-arena bins behind the arena's mutex.</p>
<div class="tbl"><table>
<tr><th>Bin type (glibc 2.43)</th><th>How many</th><th>Chunk sizes it holds</th><th>List shape and order</th><th>Lock</th></tr>
<tr><td>tcache, small</td><td>64 per thread</td><td>One exact size each: 32 B, 48 B, ... 1,040 B (requests up to 1,032 B)</td><td>Singly linked, LIFO, at most 16 chunks per bin by default (<code>glibc.malloc.tcache_count</code>)</td><td>None, thread-local</td></tr>
<tr><td>tcache, large</td><td>12 more per thread, off by default</td><td>Power-of-two size buckets above 1,040 B, up to 4 MiB, enabled by raising <code>glibc.malloc.tcache_max</code></td><td>Kept sorted by size, a hit needs an exact size match</td><td>None</td></tr>
<tr><td>Unsorted bin</td><td>1 per arena (bin 1)</td><td>Any size: freed large chunks and split remainders</td><td>Doubly linked queue, each chunk gets one chance to be reused before it is sorted</td><td>Arena mutex</td></tr>
<tr><td>Small bins</td><td>62 per arena (bins 2 to 63)</td><td>One exact size each: 32 B, 48 B, ... 1,008 B</td><td>Doubly linked, freed at the front, taken from the back (FIFO)</td><td>Arena mutex</td></tr>
<tr><td>Large bins</td><td>63 per arena (bins 64 to 126)</td><td>A size range each, 1,024 B and up (table below)</td><td>Doubly linked, sorted largest first, plus the <code>fd_nextsize</code> skip list</td><td>Arena mutex</td></tr>
</table></div>
<p>The small bins need no searching, since every chunk in a bin fits exactly. Large chunks vary too much for one bin per size, so the large bins widen geometrically, following <code>largebin_index_64</code> in <code>malloc.c</code>. Ranges computed from the macro (chunk sizes, inclusive):</p>
<div class="tbl"><table>
<tr><th>Large bins</th><th>Count</th><th>Width of each bin</th><th>Chunk sizes covered</th></tr>
<tr><td>64 to 96</td><td>33</td><td>64 B</td><td>1,024 B to 3,135 B</td></tr>
<tr><td>97 to 111</td><td>15</td><td>512 B (bin 97 is 3,136 B to 3,583 B)</td><td>3,136 B to 10,751 B</td></tr>
<tr><td>112 to 119</td><td>8</td><td>4 KiB (bin 112 is 10,752 B to 12,287 B)</td><td>10,752 B to 40,959 B</td></tr>
<tr><td>120 to 123</td><td>4</td><td>32 KiB (bin 120 is 40,960 B to 65,535 B)</td><td>40,960 B to 163,839 B</td></tr>
<tr><td>124 to 125</td><td>2</td><td>256 KiB (bin 124 is 163,840 B to 262,143 B)</td><td>163,840 B to 524,287 B</td></tr>
<tr><td>126</td><td>1</td><td>Unbounded</td><td>524,288 B and up</td></tr>
</table></div>
<p>The irregular edges are slop in the index macro that <code>malloc.c</code> admits to: bin 120 is reached both by the 4 KiB series and the 32 KiB series. <code>malloc_info</code> confirmed the boundaries on a live heap: after freeing separated chunks of 1,104 B and 1,136 B they shared one bin, 3,120 B and 3,136 B landed in different bins, as did 10,736 B and 10,752 B, and 40,960 B, 45,056 B and 60,000 B all sat in one bin. That gives 1 + 62 + 63 = 126 bins in use out of <code>NBINS</code> = 128 (bin 0 doesn't exist and bin 127 is never indexed). A 128-bit <code>binmap</code> marks non-empty bins so the search can skip empty ones a word at a time.</p>
<p>The tcache numbers come straight from the source: <code>TCACHE_SMALL_BINS</code> = 64, and bin <em>i</em> holds chunks of 32 + 16<em>i</em> bytes, so the last small bin holds 1,040 B chunks, which serve requests of up to 1,032 B. Freeing 20 separated 24 B blocks left exactly 16 of them looking "in use" to the arena (their neighbour's P bit stayed set, the tcache signature) and 4 in the 32 B small bin, and running the same program with <code>GLIBC_TUNABLES=glibc.malloc.tcache_count=7</code> moved the split to 7 and 13. The tcache itself is a 768 B chunk (<code>uint16_t num_slots[76]</code> plus 76 pointers), allocated lazily, usually by a thread's first <code>free</code> of a tcache-sized chunk (or by a <code>malloc</code> that finds same-size chunks to stash).</p>

<h3 id="sec-versions">What Changed in Recent glibc Releases</h3>
<p>Most descriptions of ptmalloc, including CS:APP-era material and many interview answers, describe an older glibc. The changes that matter, each checked against the <code>malloc.c</code> of the release or its <code>NEWS</code> entry:</p>
<div class="tbl"><table>
<tr><th>glibc release</th><th>Change</th><th>What it means for a program</th></tr>
<tr><td>2.26 (2017)</td><td>Per-thread tcache added: 64 bins, 7 chunks each</td><td>Most small <code>malloc</code>/<code>free</code> pairs stop taking the arena lock</td></tr>
<tr><td>2.29</td><td>The tcache <code>key</code> field for double-free detection</td><td>A same-thread double free aborts instead of corrupting the list</td></tr>
<tr><td>2.32</td><td>Safe-linking: single-list <code>next</code> pointers stored as <code>(pos &gt;&gt; 12) ^ ptr</code></td><td>Overwritten list pointers are detected, at the cost of a shift and an XOR per operation</td></tr>
<tr><td>2.34</td><td><code>__malloc_hook</code> and the other hooks removed</td><td>Interposition needs a replacement <code>malloc</code> or <code>operator new</code>, not hooks</td></tr>
<tr><td>2.41</td><td>Freed small chunks go straight to their small bin instead of the unsorted bin</td><td>Less sorting work in later <code>malloc</code> calls</td></tr>
<tr><td>2.42</td><td>Large tcache bins (above 1,040 B, up to 4 MiB) behind the <code>glibc.malloc.tcache_max</code> tunable, and a faster small-size tcache path</td><td>Large blocks can be cached per thread, but only if you raise the tunable</td></tr>
<tr><td>2.43 (installed)</td><td>Fastbins removed, and <code>TCACHE_FILL_COUNT</code> raised from 7 to 16</td><td>No more unmerged 32 B to 128 B fastbin chunks and no <code>malloc_consolidate</code>, and the lock-free cache absorbs bursts of up to 16 frees per size</td></tr>
</table></div>
<p>Up to glibc 2.42, chunks of up to 128 B that overflowed the tcache went to the <em>fastbins</em> (an array of ten, of which the default 128 B limit used seven): singly linked LIFO lists whose chunks kept their neighbours' P bit set, so they were never merged on <code>free</code>. A large request, or a free that produced a chunk of 64 KiB or more, triggered <code>malloc_consolidate</code>, which merged every fastbin chunk at once and could take a long time on a big heap. In 2.43 the fastbin array is gone from <code>struct malloc_state</code>, <code>mallopt(M_MXFAST, ...)</code> still returns 1 but does nothing, and <code>mallinfo2().smblks</code> (fastbin chunk count) is always 0, which the experiments confirmed. Two smaller findings from the same checks: the tunable value 4,194,304 named in the 2.42 <code>NEWS</code> is silently rejected by 2.43's index check (4,194,280 works), and <code>mmap</code>ed chunks are now laid out by a helper that keeps the offset from the mapping's base in <code>prev_size</code>.</p>

<h3 id="sec-malloc-path">What malloc Searches</h3>
<p>The search order follows from cost: try the cheapest structure that can possibly have an exact fit, and only fall back to splitting, growing the heap or calling the kernel when everything cheaper has failed. In glibc 2.43 <code>malloc(n)</code> does the following, in order:</p>
<ol>
<li><strong>Size and tcache.</strong> <code>__libc_malloc</code> computes the chunk size <code>nb</code>. If <code>nb</code> is below the tcache limit (1,041 B by default) and that tcache bin is non-empty, it pops the head and returns. No lock, no atomic, a few loads and stores, because the list belongs to this thread alone.</li>
<li><strong>Pick and lock an arena.</strong> A single-threaded process uses the main arena without locking (glibc checks <code>SINGLE_THREAD_P</code>). Otherwise the thread locks the arena it is attached to.</li>
<li><strong>Exact small bin.</strong> For <code>nb</code> under 1,024 B, the small bin for that exact size is checked. On a hit glibc takes the oldest chunk and also moves up to the bin's free tcache slots worth of same-size chunks into the tcache, so the next 16 requests need no lock.</li>
<li><strong>Drain the unsorted bin.</strong> Each chunk taken off the unsorted queue is either returned (an exact fit, after first filling the tcache with exact fits) or sorted into its small or large bin. A small request may instead split the <em>last remainder</em> if it is the only unsorted chunk, which keeps runs of small allocations adjacent. This is the only place chunks enter the large bins, and it stops after 10,000 chunks.</li>
<li><strong>Best fit in the large bin.</strong> For a large request, the bin for <code>nb</code> is searched along the <code>fd_nextsize</code> list for the smallest chunk that fits. Any remainder of at least 32 B is split off and queued in the unsorted bin.</li>
<li><strong>Any larger bin.</strong> The <code>binmap</code> is scanned for the next non-empty bin, and its chunk is split the same way.</li>
<li><strong>The top chunk.</strong> The free space at the end of the heap is split if it has <code>nb</code> + 32 B.</li>
<li><strong>The kernel.</strong> Only now does <code>sysmalloc</code> run: if <code>nb</code> is at least the mmap threshold, the chunk gets its own mapping, otherwise the heap grows (see the next sections).</li>
</ol>
<p>Step 8 has a consequence that surprises people: the mmap threshold is consulted only when the top chunk cannot serve the request. In the test program, <code>malloc(131049)</code> (a 131,072 B chunk, exactly at the threshold) got its own mapping as the first allocation of the process, but the same call later came from the heap, because the previous heap growth had left more than 128 KiB in the top chunk. Similarly, after <code>mallopt(M_MMAP_THRESHOLD, 64 KiB)</code>, a 100 KiB request came from a large top chunk. "Everything above 128 KiB is mmapped" is a rule of thumb, not the algorithm.</p>

<h3 id="sec-free-path">What free Does</h3>
<p><code>free</code> runs the same idea in reverse: park the chunk somewhere cheap if possible, and do the expensive merging only when it cannot. In glibc 2.43:</p>
<ol>
<li><strong>Null and sanity.</strong> <code>free(NULL)</code> returns. The chunk address must be 16 B aligned, which is the check that catches <code>delete</code> on <code>new[]</code> memory.</li>
<li><strong>tcache.</strong> If the chunk size is below the tcache limit, glibc first compares the chunk's <code>key</code> word with the process's tcache key (a match triggers the double-free scan). If the bin has a free slot, the chunk is pushed and <code>free</code> returns. The chunk stays marked in use, so it never merges with its neighbours while it sits there.</li>
<li><strong>mmapped chunk.</strong> If the M bit is set, glibc may raise the mmap threshold (next sections) and calls <code>munmap</code>.</li>
<li><strong>Lock the owning arena.</strong> The arena is the main arena if A is clear, otherwise the one found from the address. A chunk freed by a thread that didn't allocate it locks the allocating thread's arena.</li>
<li><strong>Merge backward.</strong> If the P bit is clear, the free chunk below is found through <code>prev_size</code>, unlinked from its bin, and absorbed.</li>
<li><strong>Merge forward, or into top.</strong> If the chunk above is the top chunk, the freed chunk simply becomes part of top. Otherwise, if the chunk above is free (its successor's P bit tells), it is unlinked and absorbed, and if it is in use its P bit is cleared.</li>
<li><strong>Bin it.</strong> The result goes to its small bin if under 1,024 B (directly, since 2.41) or to the unsorted bin otherwise, with its footer written.</li>
<li><strong>Maybe trim.</strong> If the merged chunk is at least 64 KiB (<code>ATTEMPT_TRIMMING_THRESHOLD</code>) and the top chunk has reached the trim threshold, the heap is shrunk (next section).</li>
</ol>
<p>Steps 5 and 6 are the boundary-tag payoff: both merges are O(1) pointer arithmetic plus an unlink, with no search. The invariant they keep is that no two free chunks in the bins are ever adjacent. Tcache chunks are the deliberate exception, trading some fragmentation for a lock-free fast path.</p>

<h3 id="sec-top">The Top Chunk and brk</h3>
<p>The main arena lives in one contiguous region just above the program's <code>.bss</code>, the <code>[heap]</code> line in <code>/proc/self/maps</code> (see <a href="#/c-hood/where">Where Variables Live</a>). Its last chunk, the <em>top chunk</em>, is the unallocated tail. It is never in a bin, and it can be extended, so <code>malloc</code> treats it as the worst fit and uses it last. When top is too small, <code>sysmalloc</code> moves the program break with <code>brk</code> (glibc's <code>sbrk</code>), asking for the request plus <code>M_TOP_PAD</code> (128 KiB by default on Linux) plus 32 B, rounded up to a page. The padding means most small requests don't need a system call. <code>strace</code> on a loop of 64 B allocations showed exactly that: <code>brk</code> grew the heap by <code>0x21000</code> (132 KiB) at a time, once per 1,690 or so allocations (132 KiB of 80 B chunks), and the first <code>malloc</code> of a fresh process grew it by 135,168 B.</p>
<p><code>brk</code> only reserves address space. The kernel maps physical pages one at a time when they are first touched, through a page fault (see <a href="#/demand-paging/first-touch">Filling the Path on a First Touch</a>), and the allocator itself touches each new page when it writes a chunk header there. That is where most of <code>malloc</code>'s tail latency comes from (measured in <a href="#/cpp-heap/hotpath">the last section</a>).</p>
<p>The heap shrinks only from the top. When a <code>free</code> leaves the top chunk at or above <code>M_TRIM_THRESHOLD</code> (128 KiB by default), glibc lowers the break and keeps <code>M_TOP_PAD</code> worth of slack. Free space in the middle of the heap cannot be returned that way, because <code>brk</code> defines a single end address. <code>malloc_trim(0)</code> goes further: it also calls <code>madvise(MADV_DONTNEED)</code> on whole free pages inside free chunks, giving their physical memory back while the addresses stay reserved. In one run, after a 30 MiB block was freed into the heap, the <code>[heap]</code> mapping stayed at 32,776 KiB (the trim threshold had risen to twice the adaptive mmap threshold, explained next), and <code>malloc_trim(0)</code>, which trims the top chunk regardless of the trim threshold before it madvises free pages, lowered the break and brought it down to 1,928 KiB.</p>
<p>Threads other than the main one never use <code>brk</code>, since there is only one program break. Their arenas grow inside separate <code>mmap</code>ed heaps (see <a href="#/cpp-heap/arenas">Arenas and Threads</a>).</p>

<h3 id="sec-mmap">Large Blocks and the mmap Threshold</h3>
<p>Serving a very large block from the heap has two problems: it can only be returned to the kernel if it happens to end at the top, and it fragments the heap around it. So <code>sysmalloc</code> gives requests of at least <code>M_MMAP_THRESHOLD</code> (128 KiB by default) a private anonymous mapping of their own. The mapping is the chunk size plus the 16 B header, rounded up to whole pages: <code>malloc(131049)</code> mapped 135,168 B (33 pages) holding a 135,152 B chunk, and <code>malloc(200000)</code> a 200,688 B chunk. The M bit tells <code>free</code> to call <code>munmap</code>, which returns the memory to the kernel at once. How <code>mmap</code> and anonymous mappings work is on <a href="#/mmap/malloc">Where malloc Gets Its Memory</a>, and in glibc 2.43, when the <code>glibc.mem.decorate_maps=1</code> tunable is set (it is off by default), these mappings are named <code>[anon: glibc: malloc]</code> in <code>/proc/self/maps</code> on kernels that support VMA names.</p>
<p>Unmapping on every <code>free</code> is expensive for a program that keeps allocating and freeing the same large size: each cycle costs an <code>mmap</code>, an <code>munmap</code> and a page fault per touched page. So the threshold adapts. When <code>free</code> releases an <code>mmap</code>ed chunk larger than the current threshold but no larger than <code>DEFAULT_MMAP_THRESHOLD_MAX</code> (4 MiB × <code>sizeof(long)</code> = 32 MiB on 64-bit), glibc sets the threshold to that chunk's size and the trim threshold to twice that, so the next request of the same size comes from the heap and stays there. The measured sequence on glibc 2.43:</p>
<div class="tbl"><table>
<tr><th>Step</th><th>Call</th><th>Came from</th><th>Why</th></tr>
<tr><td>1</td><td><code>malloc(1 MiB)</code></td><td><code>mmap</code>, 1,052,656 B chunk</td><td>Above the 128 KiB default</td></tr>
<tr><td>2</td><td><code>free</code>, then <code>malloc(1 MiB)</code> again</td><td>Heap</td><td>The free raised the threshold to 1,052,656 B</td></tr>
<tr><td>3</td><td><code>malloc(900 KiB)</code>, then <code>malloc(2 MiB)</code></td><td>Heap, then <code>mmap</code></td><td>Below and above the new threshold</td></tr>
<tr><td>4</td><td>Free and reallocate 40 MiB, then 33 MiB</td><td><code>mmap</code> both times</td><td>Above the 32 MiB cap, so freeing them changes nothing</td></tr>
<tr><td>5</td><td>Free and reallocate 30 MiB</td><td>Heap</td><td>Under the cap, so the threshold rose to about 30 MiB</td></tr>
</table></div>
<p>Calling <code>mallopt(M_MMAP_THRESHOLD, ...)</code>, <code>M_TRIM_THRESHOLD</code>, <code>M_TOP_PAD</code> or <code>M_MMAP_MAX</code> (65,536 mappings by default) turns the adaptation off for good, which is what a latency-sensitive program wants: a fixed, predictable policy. The <code>strace</code> of a program that set the threshold to 64 KiB and then allocated 100 KiB, 10 B, 100 KiB and 200 KiB shows each path:</p>
<pre><code>mmap(NULL, 106496, PROT_READ|PROT_WRITE, MAP_PRIVATE|MAP_ANONYMOUS, -1, 0)  <span class="cm">// first 100 KiB: top is empty</span>
brk(NULL)                                                                  <span class="cm">// malloc(10): create the heap</span>
brk(0x57c628fe1000)                                                        <span class="cm">// +132 KiB, so the second 100 KiB fits in top</span>
munmap(0x792fc03c2000, 106496)                                             <span class="cm">// free of the first block</span>
mmap(NULL, 208896, PROT_READ|PROT_WRITE, MAP_PRIVATE|MAP_ANONYMOUS, -1, 0)  <span class="cm">// 200 KiB: top too small</span>
munmap(0x792fc03a9000, 208896)</code></pre>
<p>Fresh <code>mmap</code> pages are zero-filled by the kernel, so <code>calloc</code> of an <code>mmap</code>ed chunk skips its <code>memset</code> (the source returns early when the M bit is set), and for memory just obtained with <code>brk</code> it clears only the part that was not fresh. That makes <code>calloc(n, 1)</code> of a large block far cheaper than <code>malloc</code> plus <code>memset</code>, whose writes would fault in every page immediately.</p>

<h3 id="sec-arenas">Arenas and Threads</h3>
<p>One heap with one lock would serialize every allocating thread. ptmalloc instead keeps several <em>arenas</em>, each a complete allocator (a <code>malloc_state</code> with its own mutex, bins and top chunk). The main arena uses the <code>brk</code> heap. Every other arena carves its memory from <code>mmap</code>ed <em>heaps</em> of up to <code>HEAP_MAX_SIZE</code> = 64 MiB (twice the 32 MiB mmap threshold cap), each reserved at a 64 MiB-aligned address and made accessible in pieces as it grows. The alignment is what makes <code>free</code> cheap: for a chunk with the A bit set, <code>heap_for_ptr(p)</code> is just <code>p &amp; ~(64 MiB - 1)</code>, which lands on a <code>heap_info</code> header that points to the owning arena.</p>
<p>A thread is attached to an arena on its first allocation that misses the tcache. glibc creates a new arena whenever a thread finds no free one, up to a limit of 8 × the number of online CPUs on 64-bit (2 × on 32-bit), or <code>M_ARENA_MAX</code> if set. Past the limit, threads share arenas round-robin, trying to lock one that is not busy. With 80 threads allocating at once on the 8-thread i7-8565U, the chunks came from 63 distinct 64 MiB-aligned thread heaps plus the main arena, the 64 arenas that 8 × 8 predicts. Every chunk from a thread heap had the A bit set (77 to 79 of the 80 across runs, the rest coming from the shared main arena).</p>
<p>The tcache removes most lock traffic, but whatever misses it still contends. A churn test where each thread kept 64 live blocks of mixed sizes from 16 B to 2,015 B (so many miss the small tcache) measured, per <code>free</code> plus <code>malloc</code>:</p>
<div class="tbl"><table>
<tr><th>Configuration (i7-8565U, WSL2, glibc 2.43)</th><th>Time per free + malloc, per thread</th></tr>
<tr><td>1 thread</td><td>108 ns to 186 ns</td></tr>
<tr><td>4 threads, default (one arena each)</td><td>271 ns to 474 ns</td></tr>
<tr><td>4 threads, <code>GLIBC_TUNABLES=glibc.malloc.arena_max=1</code></td><td>1,699 ns to 1,901 ns</td></tr>
</table></div>
<p>With separate arenas the slowdown comes from sharing cores (4 cores, hyperthreaded) and caches. With one shared arena the mutex cache line bounces between cores on every miss and threads sleep in <code>futex</code>, 4 to 7 times slower than with separate arenas and about 10 times slower than one thread. Two patterns bring that contention back even with many arenas: a producer thread that allocates messages and a consumer that frees them (every consumer free locks the producer's arena once its own tcache bin is full), and more threads than the arena limit. More arenas also cost memory, since each keeps its own free chunks and top padding, which is why services set <code>MALLOC_ARENA_MAX</code> low to cap resident memory.</p>

<h3 id="sec-frag">Fragmentation</h3>
<p>An allocator loses memory in two ways, and the chunk design explains both.</p>
<p><em>Internal</em> fragmentation is space inside a chunk that the program didn't ask for: the 8 B size field plus rounding to 16 B. A request of <code>req</code> bytes wastes <code>chunk - req</code>, so a 25 B request takes a 48 B chunk (23 B wasted, 48%) while a 24 B request fits a 32 B chunk exactly (8 B, the header). A <code>std::map&lt;int, int&gt;</code> node is 40 B (32 B of tree links and color, 8 B of pair) and occupies a 48 B chunk, so 17% of every node's heap footprint is allocator overhead before counting the poor locality of nodes scattered through the heap (see <a href="#/cpp-containers/nodes">Node Containers</a>). Large <code>mmap</code>ed blocks waste up to a page minus one byte, plus the 16 B header. The rule that follows: many small objects lose a large fraction to headers, which is the argument for pools that store objects back to back with no per-object header.</p>
<p><em>External</em> fragmentation is free memory that cannot be used because it is in the wrong place or in pieces too small. Two experiments on glibc 2.43 show each form:</p>
<ul>
<li><strong>Holes too small to use.</strong> After allocating 20,000 blocks of 64 B and freeing every other one, the heap held 819,936 B free in 9,985 chunks, yet <code>malloc(1000)</code> came from the top chunk, 1,600,000 B above the first block, because no free chunk was bigger than 80 B. Each hole is bounded by live neighbours, so coalescing can't grow it.</li>
<li><strong>A pin at the top.</strong> After 100,000 blocks of 64 B were freed, the heap shrank by all 7,788 KiB it had grown. Repeating it with one 100 B block allocated after them and kept alive, the heap stayed at 7,788 KiB with 7,917 KiB free inside, because <code>brk</code> can only lower the end, and the end was pinned by 100 B. The same pin appears by accident: a thread's first <code>free</code> of a tcache-sized chunk usually allocates its 768 B tcache, and the first <code>printf</code> allocates the stdio buffer, wherever the heap's end happens to be at that moment.</li>
</ul>
<p>Long-running processes with mixed lifetimes therefore see their resident memory ratchet up, even when the live data stays constant. Allocators that segregate sizes into separate pages (<a href="#/cpp-heap/others">jemalloc, tcmalloc</a>) suffer less from the first form, and <code>malloc_trim</code> or <code>MADV_DONTNEED</code> on free pages fixes the second without moving anything.</p>

<h3 id="sec-hotpath">Keeping malloc off the Hot Path</h3>
<p>A trading system cares about the tail, not the mean. A <code>malloc</code> whose median is 70 ns but whose 99th percentile is several microseconds puts a spike on one order in a hundred, and the spikes are what lose the trade. Everything above explains where the spikes come from. These measurements are from an Intel Core i7-8565U under WSL2 (a virtual machine, so faults cost more than on bare-metal Linux), built with <code>gcc -O2</code>, with the thread pinned to one core (<code>taskset -c 2</code>). Each call or write was bracketed individually by two <code>rdtscp</code> reads, so every cell includes about 10 ns to 11 ns of timer overhead (the median of an empty <code>rdtscp</code> pair). Each row is one run of 200,000 calls or pages (5,000 iterations for the 256 KiB rows), and where two runs differed the cell gives both:</p>
<div class="tbl"><table>
<tr><th>Operation (glibc 2.43)</th><th>p50</th><th>p99</th><th>p99.9</th><th>Minor page faults (unit in each cell)</th></tr>
<tr><td>200,000 × <code>malloc(64)</code>, fresh heap</td><td>69 ns</td><td>3,822 ns</td><td>10,787 ns</td><td>3,907 per run</td></tr>
<tr><td>Same, heap top prefaulted at startup</td><td>64 ns</td><td>107 ns</td><td>426 ns</td><td>0 per run</td></tr>
<tr><td>First write to a fresh 4 KiB page</td><td>2,897 ns to 3,506 ns</td><td>57 µs to 96 µs</td><td>103 µs to 188 µs</td><td>1 per page</td></tr>
<tr><td>Second write to the same page</td><td>32 ns to 37 ns</td><td>164 ns to 246 ns</td><td>424 ns to 678 ns</td><td>0 per page</td></tr>
<tr><td><code>malloc(256 KiB)</code> + fill + <code>free</code>, threshold pinned so each is a new <code>mmap</code></td><td>352 µs</td><td>6.3 ms</td><td>11.7 ms</td><td>65 per iteration</td></tr>
<tr><td>Fill of a preallocated 256 KiB buffer</td><td>14.6 µs</td><td>83 µs</td><td>2.1 ms</td><td>0 per iteration</td></tr>
</table></div>
<p>The first row shows the mechanism exactly. Each 64 B request takes an 80 B chunk, so a 4 KiB page holds 51 chunk headers, and one call in 51 (2% of calls, 3,907 faults for 16 MB of chunks) is the first to write a new page and pays the fault. That 2% is the p99. Prefaulting the top chunk at startup removed every fault and cut p99 from 3.8 µs to 107 ns, with the same allocator and the same calls. The reasons to keep <code>malloc</code> off the hot path, in the order they usually bite:</p>
<ul>
<li><strong>Page faults</strong> make the tail, as measured, because heap growth reserves address space and the first touch of each page enters the kernel.</li>
<li><strong>System calls</strong> (<code>brk</code>, <code>mmap</code>, <code>munmap</code>) happen at unpredictable points, whenever top runs out, a trim triggers, or a size crosses the adaptive threshold, and <code>munmap</code> in a multithreaded process also sends TLB shootdown interrupts to other cores.</li>
<li><strong>Lock contention</strong> appears on every tcache miss, and the cross-thread free pattern makes misses the norm, with the costs measured in <a href="#/cpp-heap/arenas">Arenas and Threads</a>.</li>
<li><strong>Cache pollution</strong> comes from metadata: bins, the binmap, the arena and chunk headers are touched by slow paths, evicting the strategy's own working set, and the headers interleave with data so fewer objects fit per cache line.</li>
<li><strong>Variance in placement</strong> follows from best fit: consecutive objects can land far apart, so a later traversal misses where a contiguous layout would stream.</li>
</ul>
<p>The common fix is the same in each case: decide all memory at startup, when latency doesn't matter, and make the hot path a few instructions on memory that is already mapped and cached. The techniques:</p>
<p><strong>Pool (free-list) allocators.</strong> For one object type that is created and destroyed constantly (orders, messages, book levels), preallocate N slots and thread a free list through the unused ones, the same trick ptmalloc uses inside free chunks, minus the header:</p>
<pre><code>template &lt;class T, std::size_t N&gt;
class Pool {
  union Slot { Slot* next; alignas(T) unsigned char obj[sizeof(T)]; };
  Slot* slots_;      <span class="cm">// one allocation, made once at startup</span>
  Slot* free_;       <span class="cm">// head of the free list, threaded through unused slots</span>
 public:
  Pool() : slots_(static_cast&lt;Slot*&gt;(::operator new(N * sizeof(Slot)))), free_(slots_) {
    for (std::size_t i = 0; i + 1 &lt; N; ++i) slots_[i].next = &amp;slots_[i + 1];
    slots_[N - 1].next = nullptr;
  }
  ~Pool() { ::operator delete(slots_); }
  Pool(const Pool&amp;) = delete;
  Pool&amp; operator=(const Pool&amp;) = delete;

  template &lt;class... A&gt;
  T* create(A&amp;&amp;... a) {
    Slot* s = free_;
    if (!s) return nullptr;               <span class="cm">// full: the caller decides, no syscall</span>
    free_ = s-&gt;next;
    return ::new (s-&gt;obj) T(std::forward&lt;A&gt;(a)...);
  }
  void destroy(T* p) {
    p-&gt;~T();
    Slot* s = reinterpret_cast&lt;Slot*&gt;(p);
    s-&gt;next = free_;
    free_ = s;
  }
};

<span class="cm">// GCC 15 -O2 for Pool&lt;Fill, 4096&gt;::destroy, where</span>
<span class="cm">// struct Fill { long id; long px; int qty; int side; } is 24 B and trivially destructible:</span>
    mov   rax, QWORD PTR 8[rdi]            <span class="cm">// old head</span>
    mov   QWORD PTR [rsi], rax             <span class="cm">// slot-&gt;next = head</span>
    mov   QWORD PTR 8[rdi], rsi            <span class="cm">// head = slot</span>
    ret</code></pre>
<p><code>create</code> is the mirror image (load head, load its <code>next</code>, store it back, construct in place). Averaged over an untimed loop of 50,000,000 pairs (<code>g++ -std=c++20 -O2</code>, pinned to one core, two sessions on different days), a <code>create</code>/<code>destroy</code> pair took 2.0 ns to 5.5 ns against 9.1 ns to 31.3 ns for <code>new</code>/<code>delete</code> of the same 24 B type, about 4 to 6 times faster in every run. More important than the mean, it never faults (touch the slots once at startup), never locks, and keeps the objects in one contiguous array, so the most recently freed slot, still hot in L1, is the next one reused. A pool is single-threaded by design: cross-thread frees should go back to the owning thread through a queue rather than through a lock.</p>
<p><strong>Arena (bump) allocators.</strong> When many objects share a lifetime, such as everything built while handling one market-data packet, allocate by bumping a pointer through a buffer and free everything at once by resetting it. Allocation is an add and a compare, and freeing is a single store.</p>
<p><strong><code>std::pmr</code></strong> packages both ideas behind a standard interface. A <code>std::pmr::memory_resource</code> is an abstract allocator with virtual <code>do_allocate</code> and <code>do_deallocate</code>, and the <code>std::pmr</code> containers take a pointer to one at construction, so the container type stays the same whichever allocator you choose:</p>
<pre><code>void handle_batch(const int* qty, std::size_t n) {
  alignas(std::max_align_t) static unsigned char buf[64 * 1024];   <span class="cm">// reused for every batch</span>
  std::pmr::monotonic_buffer_resource arena(buf, sizeof buf, std::pmr::null_memory_resource());
  std::pmr::vector&lt;int&gt; fills(&amp;arena);       <span class="cm">// every allocation bumps a pointer in buf</span>
  fills.reserve(n);
  for (std::size_t i = 0; i &lt; n; ++i) fills.push_back(qty[i] * 2);
}   <span class="cm">// arena destructor: nothing to free one by one, the pointer just resets</span>

void order_book() {
  std::pmr::unsynchronized_pool_resource pool;   <span class="cm">// size-class pools, no locks, one thread</span>
  std::pmr::vector&lt;std::pmr::vector&lt;int&gt;&gt; levels(&amp;pool);
  for (int i = 0; i &lt; 4; ++i) levels.emplace_back(std::initializer_list&lt;int&gt;{i, i + 1});
  <span class="cm">// the inner vectors use &amp;pool too: pmr allocators propagate to nested containers</span>
}</code></pre>
<p><code>monotonic_buffer_resource</code> is the bump allocator: its <code>deallocate</code> does nothing, and passing <code>null_memory_resource()</code> as the upstream makes running out of the buffer throw <code>bad_alloc</code> instead of silently falling back to the heap. A bare <code>allocate(24, 8)</code> on it took 2.0 ns to 7.3 ns in the same benchmark. <code>unsynchronized_pool_resource</code> keeps per-size free lists carved from large upstream blocks, like a private, lock-free ptmalloc for one thread (<code>synchronized_pool_resource</code> is the thread-safe version). The cost of the interface is one virtual call per allocation, which the compiler can sometimes devirtualize.</p>
<p><strong><code>reserve</code> and fixed capacity.</strong> A <code>vector</code> that grows reallocates, copies and frees (see <a href="#/cpp-containers/growth">Growth</a>), so call <code>reserve</code> with the worst case at startup, or use fixed-capacity containers (<code>std::array</code>, a ring buffer) whose size is part of the type.</p>
<p><strong>Preallocate and prefault at startup.</strong> Reserving memory is not enough, because the pages aren't mapped until touched. Write every page of the pools once at startup, or map them with <code>MAP_POPULATE</code>, and call <code>mlockall(MCL_CURRENT | MCL_FUTURE)</code> so they are never paged out. To make <code>malloc</code> itself predictable for code you don't control, set <code>M_TOP_PAD</code> large, touch the top chunk, and disable trimming (<code>M_TRIM_THRESHOLD</code>) and <code>mmap</code> (<code>M_MMAP_MAX</code> = 0), exactly the configuration that produced the 107 ns p99 above. The fault mechanism is on <a href="#/demand-paging/first-touch">Demand Paging</a>.</p>
<p><strong>Huge pages.</strong> Backing pools with 2 MiB pages (<code>MAP_HUGETLB</code>, or transparent huge pages with <code>madvise(MADV_HUGEPAGE)</code>, or glibc's <code>glibc.malloc.hugetlb</code> tunable) cuts TLB misses on a large working set by 512 × per page and replaces 512 small faults with one big one, which must therefore also happen at startup, since zeroing 2 MiB on first touch takes tens of microseconds (see <a href="#/tlb/huge-pages">Huge Pages</a>).</p>
<p>To find allocations you missed, count them: the replacement <code>operator new</code> from <a href="#/cpp-heap/placement">Placement new and Replacing operator new</a> with a counter checked around the hot loop, or a breakpoint on <code>malloc</code> after warm-up. The allocation-in-hot-paths advice for simulators on <a href="#/c-fast/alloc">Allocation in Hot Paths</a> is the same technique, and the stack-versus-heap cost comparison is on <a href="#/cpp-cost/stack-heap">Stack Versus Heap</a>.</p>

<h3 id="sec-others">jemalloc and tcmalloc</h3>
<p>The two common replacements choose the opposite trade from ptmalloc: instead of boundary tags around variable-sized chunks, they round every small request up to a fixed <em>size class</em> and keep each class in its own pages, so an object needs no header at all.</p>
<ul>
<li><strong>jemalloc</strong> uses four size classes per doubling (with a 16 B quantum on x86-64, an 8 B class for requests up to half the quantum, then 16, 32, 48, 64, 80, 96, 112, 128, then 160, 192, 224, 256, then 320, 384, 448, 512, and so on), which bounds internal fragmentation at about 20% for all but the smallest classes, since the spacing between classes is a quarter of the power of two below them: a 129 B request lands in the 160 B class and wastes 31 B, about 19%. Small objects live in slabs of one class with a bitmap of used slots, and <code>free</code> finds the class from page-aligned extent metadata. Its default is 4 arenas per CPU plus per-thread caches, and it returns unused pages to the kernel gradually with <code>madvise</code>.</li>
<li><strong>tcmalloc</strong> (Google's current version) has 60 to 80 size classes chosen to minimize rounding waste, a per-CPU cache (one per hyperthread) updated without locks or atomics using restartable sequences (<code>rseq</code>), and a radix-tree <em>pagemap</em> from address to size class. It benefits from sized <code>operator delete</code>, because the size passed in skips the pagemap lookup.</li>
</ul>
<p>Neither stores a per-object header, so a 24 B object costs 24 B or 32 B instead of ptmalloc's 32 B with 8 B of it header, and objects of one size sit together, which reduces the hole problem from <a href="#/cpp-heap/frag">Fragmentation</a>. Their fast paths are similar in cost to the tcache. A low-latency system still preallocates, because none of them can avoid page faults on fresh memory or make a miss free.</p>

<p class="refs">References: glibc 2.43 <code>malloc/malloc.c</code> and <code>malloc/arena.c</code> (tag glibc-2.43, with 2.39 to 2.42 compared for the version notes) and <code>NEWS</code> · Bryant &amp; O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd ed., chapter 9 (dynamic memory allocation, boundary tags, segregated fits) · Knuth, <em>The Art of Computer Programming</em>, vol. 1, section 2.5 (boundary tags) · Itanium C++ ABI, section 2.7 (array operator new cookies) · ISO C++20 [expr.new], [expr.delete], [new.delete], [mem.res], [expr.static.cast], [class.prop] (implicit-lifetime classes), [class.dtor] · P0593R6, Implicit creation of objects for low-level object manipulation · jemalloc manual (jemalloc.net, size classes and arenas) · TCMalloc design notes (google.github.io/tcmalloc) · Agner Fog, <em>Optimizing Software in C++</em> (dynamic memory allocation) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, libstdc++ 15, runnable programs checked with -fsanitize=address,undefined, malloc experiments on glibc 2.43 (Ubuntu 2.43-2ubuntu2.8) with strace 6.19, timed on an Intel Core i7-8565U under WSL2 (kernel 6.18)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A replay tool keeps a symbol's trade sizes in a <code>std::list&lt;int&gt;</code>. How many heap bytes does the list really use, how does that compare with a <code>std::vector&lt;int&gt;</code> holding the same values, and what share of the list's heap bytes is the data itself?</p><p>Given:</p><ul><li>Elements: 1,000,000 <code>int</code> values of 4 B</li><li>List node (libstdc++ 15, x86-64): next pointer 8 B, previous pointer 8 B, the <code>int</code> 4 B, padded to 24 B</li><li>Allocator: glibc 2.43, chunk size = request + 8 B rounded up to a multiple of 16 B, minimum 32 B</li><li>The vector's capacity equals its size, and its one header is negligible</li><li>Count heap bytes only, not the handles</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk per node.</strong> Each node is one <code>operator new(24)</code>, which is one <code>malloc(24)</code>. Add the 8 B size field and round up to 16 B.<div class="math chain"><span>\\(\\displaystyle C = 24\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div>32 B is already a multiple of 16 B and equals the minimum, so the chunk is 32 B. The last 8 B of the node use the next chunk's <code>prev_size</code> slot, which is why the overhead is 8 B and not 16 B.</li>
<li><strong>List total.</strong><div class="math chain"><span>\\(\\displaystyle H_{\\text{list}} = 1{,}000{,}000\\ \\text{nodes} \\times \\frac{32\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = \\mathbf{32{,}000{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Vector total.</strong> One contiguous buffer of the values.<div class="math chain"><span>\\(\\displaystyle H_{\\text{vec}} = 1{,}000{,}000\\ \\text{values} \\times \\frac{4\\ \\text{B}}{1\\ \\text{value}} \\)</span><span>\\(\\displaystyle = 4{,}000{,}000\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\frac{H_{\\text{list}}}{H_{\\text{vec}}} = \\frac{32{,}000{,}000\\ \\text{B}}{4{,}000{,}000\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{8} \\)</span></div></li>
<li><strong>Useful share.</strong> Of each 32 B chunk, only the 4 B <code>int</code> is data. The two pointers, the padding and the size field are overhead.<div class="math chain"><span>\\(\\displaystyle s = \\frac{4\\ \\text{B}}{32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{12.5\\%} \\)</span></div>A traversal also follows a dependent pointer per element, and the nodes are only adjacent if nothing else was allocated in between, so the list costs 8 times the memory and far more than 8 times the time.</li>
</ol>`
      },
      {
        q: `<p>At the end of each burst, a strategy thread frees all its working <code>Order</code> objects, then allocates the same number again for the next burst. How many of the frees, and how many of the following mallocs, take the arena lock on glibc 2.43, and how many frees took it on glibc 2.41?</p><p>Given:</p><ul><li>Objects per burst: 40, each a <code>malloc(200)</code> made by this thread</li><li>The process is multithreaded, and each freed chunk has in-use neighbours, so no merging happens</li><li>The thread's tcache bin for this size is empty when the frees start</li><li>glibc 2.43 defaults: tcache holds 16 chunks per size, no fastbins, a small-bin hit moves same-size chunks into the tcache until its bin is full</li><li>glibc 2.41 defaults: tcache holds 7 chunks per size, fastbins hold chunks of up to 128 B</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk size.</strong><div class="math chain"><span>\\(\\displaystyle C = 200\\ \\text{B} + 8\\ \\text{B} = 208\\ \\text{B} \\)</span></div>208 B is a multiple of 16 B, below the 1,040 B tcache limit and below 1,024 B, so it has a tcache bin and a small bin of its own.</li>
<li><strong>Frees on 2.43.</strong> The first 16 frees fill the tcache bin without a lock. The rest go to the arena: lock, then straight into the 208 B small bin.<div class="math chain"><span>\\(\\displaystyle F_{2.43} = 40\\ \\text{frees} - 16\\ \\text{frees} \\)</span><span>\\(\\displaystyle = \\mathbf{24}\\ \\textbf{locked frees} \\)</span></div></li>
<li><strong>Mallocs on 2.43.</strong> Mallocs 1 to 16 pop the tcache. Malloc 17 misses, locks the arena, takes one chunk from the small bin (23 left), and moves 16 more into the now-empty tcache (7 left). Mallocs 18 to 33 hit the tcache. Malloc 34 locks again, takes one (6 left) and moves the last 6. Mallocs 35 to 40 hit the tcache.<div class="math chain"><span>\\(\\displaystyle M_{2.43} = \\mathbf{2}\\ \\textbf{locked mallocs of 40} \\)</span></div></li>
<li><strong>Frees on 2.41.</strong> Only 7 fit in the tcache, and a 208 B chunk is above the 128 B fastbin limit, so every other free takes the lock.<div class="math chain"><span>\\(\\displaystyle F_{2.41} = 40\\ \\text{frees} - 7\\ \\text{frees} \\)</span><span>\\(\\displaystyle = \\mathbf{33}\\ \\textbf{locked frees} \\)</span></div>The larger default tcache in 2.43 absorbs more of a burst, but any burst longer than the bin still locks, so the burst-free design is a pool owned by the thread.</li>
</ol>`
      },
      {
        q: `<p>A feed handler builds a book snapshot in a freshly allocated buffer, publishes it and frees it, once per snapshot. Count the <code>mmap</code>/<code>munmap</code> calls and page faults over the run with glibc's default adaptive threshold, and again after the team "fixed" memory use with <code>mallopt(M_MMAP_THRESHOLD, 131072)</code>, and estimate the fault time in the second case.</p><p>Given:</p><ul><li>Snapshot buffer: <code>malloc(614400)</code> (600 KiB), filled completely, then freed</li><li>Snapshots: 1,000, nothing else is allocated in between</li><li>Pages: 4 KiB, a minor fault costs 0.6 µs on this host</li><li>glibc 2.43: a chunk is the request + 8 B rounded up to 16 B, an mmapped chunk's mapping is the chunk size + 16 B rounded up to a page, the adaptive rule caps at 32 MiB</li><li>Assume the first snapshot finds a top chunk smaller than the request</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk and mapping size.</strong><div class="math chain"><span>\\(\\displaystyle C = 614{,}400\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 614{,}408\\ \\text{B} \\)</span><span>\\(\\displaystyle \\to 614{,}416\\ \\text{B} \\)</span></div>This is above the 131,072 B threshold, and top is too small, so the first snapshot is mmapped.<div class="math chain"><span>\\(\\displaystyle M = \\left\\lceil \\frac{614{,}416\\ \\text{B} + 16\\ \\text{B}}{4{,}096\\ \\text{B/page}} \\right\\rceil \\)</span><span>\\(\\displaystyle = 151\\ \\text{pages} \\)</span></div></li>
<li><strong>Default, snapshot 1.</strong> One <code>mmap</code>, 151 faults while filling, one <code>munmap</code>. The free sees an mmapped chunk larger than the threshold and under 32 MiB, so the threshold becomes that chunk's size and the trim threshold twice that.</li>
<li><strong>Default, snapshots 2 to 1,000.</strong> The request is now below the threshold, so snapshot 2 grows the heap with one <code>brk</code> and faults in about 151 pages. Its free merges into top, which stays under the doubled trim threshold, so nothing is returned. Every later snapshot reuses the same mapped pages: no system calls, no faults. Total: <strong>1 <code>mmap</code>, 1 <code>munmap</code>, 1 <code>brk</code>, about 302 faults</strong>.</li>
<li><strong>Pinned threshold.</strong> Setting the threshold disables adaptation, and the trim threshold stays at its default, so every snapshot takes the mmap path.<div class="math chain"><span>\\(\\displaystyle S = 1{,}000\\ \\text{snapshots} \\times \\frac{2\\ \\text{calls}}{1\\ \\text{snapshot}} \\)</span><span>\\(\\displaystyle = \\mathbf{2{,}000}\\ \\textbf{calls} \\)</span></div><div class="math chain"><span>\\(\\displaystyle F = 1{,}000\\ \\text{snapshots} \\times \\frac{151\\ \\text{faults}}{1\\ \\text{snapshot}} \\)</span><span>\\(\\displaystyle = 151{,}000\\ \\text{faults} \\)</span></div></li>
<li><strong>Fault time.</strong><div class="math chain"><span>\\(\\displaystyle T = 151{,}000\\ \\text{faults} \\times \\frac{0.6\\ \\mu\\text{s}}{1\\ \\text{fault}} \\)</span><span>\\(\\displaystyle = \\mathbf{90.6}\\ \\textbf{ms} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t = \\frac{90.6\\ \\text{ms}}{1{,}000\\ \\text{snapshots}} \\)</span><span>\\(\\displaystyle = \\mathbf{90.6}\\ \\boldsymbol{\\mu}\\textbf{s/snapshot} \\)</span></div>The fix made memory use worse in time, not better. A buffer reused across snapshots, allocated and touched at startup, costs neither.</li>
</ol>`
      },
      {
        q: `<p>A memory-system model does <code>Req* r = new Req{...};</code> for every L1D access and <code>delete r;</code> when it completes. <code>sizeof(Req)</code> is 56 B. A run simulates 2,000,000,000 accesses, and on the host one <code>malloc</code> plus <code>free</code> pair costs 20 ns. glibc adds an 8 B header to each request and rounds the total up to a multiple of 16 B. At most 64 requests are in flight at once, the L1D's MSHR count. Find the time spent in the allocator and the heap chunk per request, then replace the allocations.</p><div class="given"><p>Given:</p><ul><li><code>sizeof(Req)</code>: 56 B, and <code>Req</code> is default-constructible</li><li>Simulated L1D accesses: 2,000,000,000, each one <code>new Req</code> and one <code>delete</code></li><li>Host cost of one <code>malloc</code> plus <code>free</code> pair: 20 ns</li><li>glibc chunk: request + 8 B header, rounded up to a multiple of 16 B</li><li>At most 64 requests in flight (the L1D's 64 MSHRs)</li><li>A 64-bit mask can track one free bit per slot</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Allocator calls per access.</strong> <code>new</code> calls <code>operator new</code>, which calls <code>malloc</code>, and <code>delete</code> runs the destructor and then <code>operator delete</code>, which calls <code>free</code> (see <a href="#/cpp-heap/new">From new to malloc and Back</a>). So each access costs exactly one <code>malloc</code> plus <code>free</code> pair.<div class="math chain"><span>\\(\\displaystyle T = 2{,}000{,}000{,}000\\ \\text{accesses} \\times \\frac{20\\ \\text{ns}}{1\\ \\text{access}} \\)</span><span>\\(\\displaystyle = 40{,}000{,}000{,}000\\ \\text{ns} \\)</span><span>\\(\\displaystyle = \\mathbf{40}\\ \\textbf{s} \\)</span></div></li>
<li><strong>Chunk per request.</strong> The header sits in front of the payload, and the sum is rounded up to the 16 B alignment.<div class="math chain"><span>\\(\\displaystyle \\text{chunk} = 56\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{64}\\ \\textbf{B} \\)</span></div>64 B is already a multiple of 16 B, so no rounding is added.</li>
<li><strong>Replace the allocations with a fixed pool.</strong> At most 64 requests are live, so the model never needs more than 64 slots: <code>std::array&lt;Req, 64&gt; pool;</code> plus a 64-bit mask of free slots. Allocating takes the lowest set bit with <code>std::countr_zero</code> and clears it, and freeing sets the bit again. Both are a few register instructions with no lock and no system call.<div class="math chain"><span>\\(\\displaystyle \\text{pool} = 64\\ \\text{requests} \\times \\frac{56\\ \\text{B}}{1\\ \\text{request}} \\)</span><span>\\(\\displaystyle = \\mathbf{3{,}584}\\ \\textbf{B} \\)</span></div>It is allocated once, with 0 allocator calls per access afterwards. It also models the hardware: when the mask is empty, the L1D is out of MSHRs and must stall, which the <code>new</code> version never noticed.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>An order gateway's latency histogram shows a clean 2 µs body with a spike near 40 µs that recurs every few thousand orders, never in between, and it disappears if the process is restarted with transparent huge pages disabled. Each order allocates one object with <code>new</code> and keeps it for the session. Explain the spike and predict its period.</p><p>Given:</p><ul><li>Order object: <code>sizeof</code> = 520 B, allocated with <code>new</code> (glibc 2.43 <code>malloc</code>)</li><li>Objects are never freed during the session, so every allocation comes from the heap's top chunk</li><li>Transparent huge pages: <code>always</code></li><li>At startup the process set <code>mallopt(M_TOP_PAD, 64 MiB)</code>, so each heap extension reaches at least 64 MiB past the top chunk and the heap's mapping always covers the next whole 2 MiB-aligned region. The kernel only installs a huge page when the whole aligned 2 MiB range lies inside the mapping, so with this padding every first touch of a new 2 MiB region takes one huge-page fault.</li><li>The kernel zeroes a new huge page at 48 GB/s</li><li>A 4 KiB minor fault costs about 1 µs on this host</li><li>Page sizes: 4 KiB and 2 MiB</li><li>Chunk size = request + 8 B rounded up to 16 B</li></ul>`,
        a: `<ol class="steps">
<li><strong>Where the time goes.</strong> <code>brk</code> only extends the reservation. The first write into a new 2 MiB region, which is <code>malloc</code> writing the next chunk header, faults. Because the 64 MiB top pad keeps the whole aligned region inside the heap's mapping, the kernel uses THP and allocates and zeroes a whole 2 MiB page before returning. (With the default 128 KiB pad, the mapping usually ends before the next 2 MiB boundary, so the fault would be a 4 KiB one and <code>khugepaged</code> would collapse the region later, off the critical path.) That work lands on whichever order happens to cross the boundary.</li>
<li><strong>Cost of one huge-page fault.</strong><div class="math chain"><span>\\(\\displaystyle t = \\frac{2{,}097{,}152\\ \\text{B}}{48 \\times 10^{9}\\ \\text{B/s}} \\)</span><span>\\(\\displaystyle = \\mathbf{43.7}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div>That matches the 40 µs spike.</li>
<li><strong>Chunk per order.</strong><div class="math chain"><span>\\(\\displaystyle C = 520\\ \\text{B} + 8\\ \\text{B} = 528\\ \\text{B} \\)</span></div></li>
<li><strong>Period.</strong> One fault per 2 MiB of chunks.<div class="math chain"><span>\\(\\displaystyle N = \\frac{2{,}097{,}152\\ \\text{B}}{528\\ \\text{B/order}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{3{,}972}\\ \\textbf{orders} \\)</span></div></li>
<li><strong>Without THP.</strong> The same growth faults once per 4 KiB page instead.<div class="math chain"><span>\\(\\displaystyle N_{4K} = \\frac{4{,}096\\ \\text{B}}{528\\ \\text{B/order}} \\)</span><span>\\(\\displaystyle \\approx 7.8\\ \\text{orders} \\)</span></div>That is one 1 µs fault every 7.8 orders or so, which spreads the cost into the body of the histogram instead of a spike. Over one 2 MiB region it adds up to about the same time.<div class="math chain"><span>\\(\\displaystyle T_{4K} = \\frac{2{,}097{,}152\\ \\text{B}}{4{,}096\\ \\text{B/fault}} \\times \\frac{1\\ \\mu\\text{s}}{1\\ \\text{fault}} \\)</span><span>\\(\\displaystyle = \\mathbf{512}\\ \\boldsymbol{\\mu}\\textbf{s per 2 MiB} \\)</span></div>So disabling THP moved the cost rather than removing it, and per 2 MiB of heap it costs more than the single huge-page fault.<div class="math chain"><span>\\(\\displaystyle \\frac{T_{4K}}{t} = \\frac{512\\ \\mu\\text{s}}{43.7\\ \\mu\\text{s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{11.7} \\)</span></div></li>
<li><strong>Fix.</strong> Take the faults before the market opens: allocate orders from a pool whose memory is touched (or mapped with <code>MAP_POPULATE</code>) and locked at startup, ideally on huge pages for the TLB benefit. If <code>malloc</code> must stay, set <code>M_TOP_PAD</code> to the session's worst case, touch the top chunk at startup, and disable trimming.</li>
</ol>`
      },
      {
        q: `<p>A market-data thread A allocates 256 B message objects with <code>new</code> and hands pointers through a lock-free queue to a strategy thread B, which <code>delete</code>s them after use. B never allocates objects of that size. Under load the allocator shows up as the top lock in the profile. Using glibc 2.43's tcache and arena rules, explain which calls take which lock and how often, and propose a design that takes none.</p><p>Given:</p><ul><li>glibc 2.43 defaults: tcache of 16 chunks per size per thread, arenas per process up to 8 × online CPUs</li><li>A and B are attached to different arenas, and the messages come from A's arena</li><li>Steady state: millions of messages per second</li></ul>`,
        a: `<p>A <code>malloc(256)</code> needs a 272 B chunk. B's frees go to B's own tcache first, but B never mallocs that size, so its 272 B tcache bin fills after 16 frees and stays full forever. Every later <code>delete</code> in B falls through to <code>_int_free_chunk</code>, which locks the chunk's owning arena, A's, found from the A bit and the 64 MiB heap alignment: one lock acquisition per message. A in turn never frees, so its tcache bin is always empty, and each <code>malloc</code> misses into its arena under the same lock. A small-bin hit moves up to 16 more same-size chunks into A's tcache, so A locks once per 16 or so allocations, but only if B's frees left exact 272 B chunks: neighbouring free chunks merge on <code>free</code>, so A often splits larger chunks from the unsorted and large bins instead, which is slower. Both threads now bounce the arena mutex's cache line, and B may sleep in <code>futex</code> while A holds it.</p>
<p>The fix is to return objects to their owner instead of to the allocator: A allocates messages from a pool it owns (preallocated and prefaulted), B pushes finished pointers onto a second single-producer single-consumer ring back to A, and A drains that ring into its pool's free list before allocating. Each side then does only plain loads and stores on its own data plus the ring's indices, no lock, no system call, and no allocator metadata on the hot path. If the message size varies, a fixed ring of preallocated maximum-size buffers does the same job.</p>`
      },
      {
        q: `<p>An order book keeps price levels in a <code>std::map&lt;uint64_t, Level&gt;</code>. Estimate its heap footprint, the share that is payload, and the heap footprint of the alternative, a sorted <code>std::vector&lt;std::pair&lt;uint64_t, Level&gt;&gt;</code> with capacity equal to size.</p><p>Given:</p><ul><li>Levels: 50,000</li><li><code>Level</code>: three <code>long</code> fields, 24 B</li><li>libstdc++ 15 map node: 32 B of tree header (color, parent, left, right) plus the 8 B key and the 24 B <code>Level</code>, 64 B in total</li><li>glibc 2.43: chunk = request + 8 B rounded up to 16 B</li><li>Count heap bytes only, ignore the map and vector handles</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk per node.</strong><div class="math chain"><span>\\(\\displaystyle C = 64\\ \\text{B} + 8\\ \\text{B} = 72\\ \\text{B} \\to 80\\ \\text{B} \\)</span></div>The 8 B header pushes a 64 B node past a 16 B boundary, so 8 B of header and 8 B of rounding are added.</li>
<li><strong>Map footprint.</strong><div class="math chain"><span>\\(\\displaystyle H_{\\text{map}} = 50{,}000\\ \\text{nodes} \\times \\frac{80\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = \\mathbf{4{,}000{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Payload share.</strong> The key and the <code>Level</code> are the data.<div class="math chain"><span>\\(\\displaystyle s = \\frac{8\\ \\text{B} + 24\\ \\text{B}}{80\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\frac{32\\ \\text{B}}{80\\ \\text{B}} = \\mathbf{40\\%} \\)</span></div></li>
<li><strong>Vector footprint.</strong> Each element is the 32 B pair, contiguous.<div class="math chain"><span>\\(\\displaystyle H_{\\text{vec}} = 50{,}000\\ \\text{levels} \\times \\frac{32\\ \\text{B}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}600{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>What it means.</strong> The map uses 2.5 times the memory, and an 80 B chunk never fits a 64 B line, so each node visited touches two lines in most alignments. A lookup visits about log2(50,000) ≈ 16 nodes along dependent pointers, while a binary search of the vector touches the same number of elements but in one array that the hardware prefetcher and the L2 cache hold far better. Inserting a level into the vector moves the levels behind it, which is cheap near the top of the book, where most activity is.</li>
</ol>`
      },
      {
        q: `<p>A code review finds <code>Quote* q = new Quote[n];</code> released with <code>delete q;</code>, where <code>Quote</code> has a <code>std::string</code> member. The author says it passed tests last month, before the string was added, when <code>Quote</code> held only numbers. Explain exactly what happens now and then, in terms of the generated code and glibc 2.43, and why the tests passed.</p><p>Given:</p><ul><li>GCC 15, x86-64, Itanium C++ ABI, glibc 2.43</li><li>Last month <code>Quote</code> was trivially destructible, now its implicit destructor destroys the string</li><li>Assume the program is not built with ASan</li></ul>`,
        a: `<p>Now that <code>Quote</code> has a non-trivial destructor, <code>new Quote[n]</code> asks <code>operator new[]</code> for <code>n * sizeof(Quote) + 8</code> bytes, stores <code>n</code> in the first 8 B (the array cookie) and returns the address 8 B later. <code>delete q</code> is the single-object form: it runs <code>~Quote</code> once, on <code>q[0]</code>, and passes <code>q</code> itself to <code>operator delete</code>, which calls <code>free(q)</code>. But <code>q</code> is not the pointer <code>malloc</code> returned. glibc computes the chunk address as <code>q - 16</code>, which is 8 B off a 16 B boundary, and its first check in <code>free</code> rejects it: the process prints <code>free(): invalid pointer</code> and aborts. Even if it didn't, the other <code>n - 1</code> strings would never be destroyed, leaking any that had outgrown the 15-character SSO buffer.</p>
<p>Last month <code>Quote</code> was trivially destructible, so the compiler wrote no cookie: <code>new Quote[n]</code> returned exactly <code>malloc</code>'s pointer, and <code>delete q</code> freed that same pointer, while the missing destructor calls did nothing anyway. The undefined behavior had no visible effect, which is why the tests passed. GCC 15 flags the mismatch with <code>-Wmismatched-new-delete</code>, and ASan reports it as alloc-dealloc-mismatch. The fix is <code>delete[] q</code>, or better, <code>std::vector&lt;Quote&gt;</code> or <code>std::unique_ptr&lt;Quote[]&gt;</code>, whose deleters always pick the matching form.</p>`
      }
    ]
  }
}
]);
