/* Page of the region C++ Containers Under the Hood (cppc), registered with addPages().
   Vectors, Strings and Arrays in Memory: handles, vector, growth, invalidation, string SSO, array, span, optional, packed bits.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppc", [
{
  id: "cpp-containers",
  region: "cppc",
  title: "Vectors, Strings and Arrays in Memory",
  sections: [
    { id: "sizes", label: "The Handle and the Heap" },
    { id: "vector", label: "vector: Three Pointers" },
    { id: "growth", label: "Vector Growth and Amortized Cost" },
    { id: "invalidation", label: "Iterator and Pointer Invalidation" },
    { id: "sso", label: "Short Strings" },
    { id: "array", label: "std::array: No Handle at All" },
    { id: "views", label: "string_view and span: Borrowed Memory" },
    { id: "optional", label: "optional: A Value and a Flag" },
    { id: "bits", label: "vector<bool> and bitset: Packed Bits" }
  ],
  body: `
<p>This page starts with what every standard container has in common, a small handle that owns memory on the heap, and then takes apart the ones that keep their elements in one contiguous block. The containers built from many blocks come after it: <a href="#/cpp-nodes">lists, maps and sets</a>, <a href="#/cpp-hash">hash tables</a>, and <a href="#/cpp-deque">deques, queues and heaps</a>.</p>

<h3 id="sec-sizes">The Handle and the Heap</h3>
<p>A C++ container has to have a size known at compile time, because the compiler must reserve stack space for a local <code>std::vector</code> or lay it out inside a struct before anyone knows how many elements it will hold. So every container except <code>std::array</code> is split in two: a small fixed-size <em>handle</em>, which is what <code>sizeof</code> measures and what lives wherever you declared the variable, and a variable amount of memory on the heap that the handle points to and owns. The handle's constructor gets that memory through <code>std::allocator&lt;T&gt;</code>, which calls <code>operator new</code>, which calls <code>malloc</code> (the whole path is on <a href="#/cpp-heap/new">the heap page</a>), and its destructor gives it back. That ownership is the reason containers need destructors, copy constructors and moves at all, which <a href="#/cpp-lifetime/handle">the lifetime page</a> derives.</p>
<p>So <code>sizeof</code> measures only the inline footprint, and it is a compile-time constant: a <code>std::vector&lt;int&gt;</code> is 24 B empty and still 24 B after <code>reserve(1000)</code>. Reaching an element means loading the handle's data pointer first and then the element, a pointer chase that can cost a second cache miss when the handle and the elements are both cold.</p>
<p>The handle sizes below were printed with <code>sizeof</code> on GCC 15.2 and libstdc++ 15. Each one follows from the members in the library headers, and the sections below and the next three pages take them apart.</p>
<div class="tbl"><table>
<thead><tr><th>Type</th><th>sizeof the handle</th><th>What the handle holds</th><th>Where the elements live</th></tr></thead>
<tbody>
<tr><td><code>vector&lt;T&gt;</code></td><td>24 B</td><td>three pointers: begin, end of the elements, end of the capacity</td><td>one heap block</td></tr>
<tr><td><code>array&lt;T, N&gt;</code></td><td>N × sizeof(T) (1 B when N is 0)</td><td>the elements themselves</td><td>inside the object, no heap</td></tr>
<tr><td><code>string</code></td><td>32 B</td><td>data pointer, length, 16 B that hold either the capacity or up to 15 chars</td><td>inside the object up to 15 chars, otherwise one heap block</td></tr>
<tr><td><code>string_view</code>, <code>span&lt;T&gt;</code></td><td>16 B</td><td>pointer and length</td><td>memory someone else owns</td></tr>
<tr><td><code>list&lt;T&gt;</code></td><td>24 B</td><td>sentinel node (next, prev) and the element count</td><td>one heap node per element</td></tr>
<tr><td><code>map&lt;K, V&gt;</code>, <code>set&lt;K&gt;</code></td><td>48 B</td><td>comparator (1 B padded to 8 B), 32 B header node, element count</td><td>one heap node per element</td></tr>
<tr><td><code>unordered_map&lt;K, V&gt;</code></td><td>56 B</td><td>bucket array pointer, bucket count, list head, element count, rehash policy, a one-slot bucket array</td><td>one heap node per element plus a heap array of 8 B bucket pointers</td></tr>
<tr><td><code>deque&lt;T&gt;</code></td><td>80 B</td><td>map pointer, map size, two 32 B iterators</td><td>512 B heap chunks plus a heap array of chunk pointers</td></tr>
<tr><td><code>priority_queue&lt;T&gt;</code></td><td>32 B</td><td>a <code>vector&lt;T&gt;</code> and the comparator (1 B padded to 8 B)</td><td>the vector's heap block</td></tr>
<tr><td><code>queue&lt;T&gt;</code>, <code>stack&lt;T&gt;</code></td><td>80 B</td><td>a <code>deque&lt;T&gt;</code></td><td>the deque's chunks</td></tr>
<tr><td><code>forward_list&lt;T&gt;</code></td><td>8 B</td><td>a pointer to the first node</td><td>one heap node per element</td></tr>
<tr><td><code>flat_map&lt;K, V&gt;</code> (C++23)</td><td>48 B</td><td>a <code>vector&lt;K&gt;</code> and a <code>vector&lt;V&gt;</code></td><td>two heap blocks</td></tr>
<tr><td><code>vector&lt;bool&gt;</code></td><td>40 B</td><td>two bit iterators (word pointer and bit offset, 16 B each) and an end pointer</td><td>one heap block, 1 bit per element</td></tr>
<tr><td><code>bitset&lt;N&gt;</code></td><td>N bits rounded up to a multiple of 8 B</td><td>the bits themselves</td><td>inside the object, no heap</td></tr>
<tr><td><code>optional&lt;T&gt;</code></td><td>sizeof(T) + 1 B, rounded up to alignof(T) (16 B for <code>double</code>)</td><td>the value and an engaged flag</td><td>inside the object</td></tr>
<tr><td><code>unique_ptr&lt;T&gt;</code>, <code>shared_ptr&lt;T&gt;</code></td><td>8 B, 16 B</td><td>see <a href="#/cpp-smart">Smart Pointers</a></td><td>the owned object (and a control block)</td></tr>
<tr><td><code>function&lt;Sig&gt;</code></td><td>32 B</td><td>16 B buffer, manager pointer, invoker pointer</td><td>the buffer, or the heap when the callable doesn't fit (<a href="#/cpp-templates/function">details</a>)</td></tr>
</tbody>
</table></div>
<p>The handle is only half the cost. Each heap block also pays glibc's malloc overhead: a chunk carries an 8 B size header, is rounded up to a multiple of 16 B, and is never smaller than 32 B (<a href="#/cpp-malloc/chunks">why</a>). So a request of n B occupies max(32, round16(n + 8)) B of heap. For a contiguous container that overhead is paid once and vanishes per element. For a node container it is paid on every element, and it often costs more than the element itself. The node sizes below were logged from a replaced <code>operator new</code>, and the chunk size from <code>malloc_usable_size</code> + 8 B.</p>
<div class="tbl"><table>
<thead><tr><th>Container and element</th><th>Bytes requested per element</th><th>malloc chunk per element</th><th>Heap bytes per element, all in</th><th>Cache lines touched to visit one element</th></tr></thead>
<tbody>
<tr><td><code>vector&lt;uint64_t&gt;</code></td><td>8 B (in one shared block)</td><td>none of its own</td><td>8 B, up to 16 B right after a doubling</td><td>1/8 line, and the walk is sequential, so the prefetcher hides it</td></tr>
<tr><td><code>deque&lt;uint64_t&gt;</code></td><td>8 B (in 512 B chunks)</td><td>528 B per 64 elements</td><td>8.25 B plus the map</td><td>1/8 line, with a jump every 512 B</td></tr>
<tr><td><code>list&lt;uint64_t&gt;</code></td><td>24 B node (next, prev, value)</td><td>32 B</td><td>32 B</td><td>1 line, at an unrelated address</td></tr>
<tr><td><code>set&lt;uint32_t&gt;</code></td><td>40 B node (32 B header + 4 B, padded)</td><td>48 B</td><td>48 B</td><td>1 or 2 lines</td></tr>
<tr><td><code>map&lt;uint64_t, uint64_t&gt;</code></td><td>48 B node (32 B header + 16 B pair)</td><td>64 B</td><td>64 B</td><td>1 or 2 lines</td></tr>
<tr><td><code>unordered_map&lt;uint64_t, uint64_t&gt;</code></td><td>24 B node (next + 16 B pair)</td><td>32 B</td><td>32 B + about 8 B of bucket array at load factor 1</td><td>3 lines per lookup (bucket, predecessor node, node)</td></tr>
<tr><td><code>unordered_map&lt;string, int&gt;</code>, short keys</td><td>56 B node (next, 40 B pair, cached hash)</td><td>64 B</td><td>64 B + about 8 B of bucket array</td><td>3 lines, more if a key is longer than 15 chars</td></tr>
</tbody>
</table></div>
<p>To check a size yourself, <code>static_assert(sizeof(std::map&lt;uint64_t, uint64_t&gt;) == 48);</code> compiles or doesn't. To see the per-element requests, replace the global <code>operator new</code> with one that prints its argument and <code>malloc_usable_size</code> of the result, then insert two elements.</p>

<h3 id="sec-vector">vector: Three Pointers</h3>
<p>A dynamic array needs three facts: where the block starts, how many elements are in use, and how many fit before the block must grow. A C programmer would store a pointer and two counts. libstdc++ stores three pointers instead, in <code>_Vector_impl_data</code> in <code>bits/stl_vector.h</code> (trimmed):</p>
<pre><code>struct _Vector_impl_data
{
  pointer _M_start;            <span class="cm">// first element, offset 0</span>
  pointer _M_finish;           <span class="cm">// one past the last element in use, offset 8</span>
  pointer _M_end_of_storage;   <span class="cm">// one past the end of the block, offset 16</span>
};</code></pre>
<div class="anim" data-anim="mem-vector"></div>
<p>Pointers win because the operations a vector does most are pointer operations. <code>begin()</code> and <code>end()</code> return <code>_M_start</code> and <code>_M_finish</code> with no arithmetic, <code>push_back</code> constructs at <code>_M_finish</code> and bumps it, and "is it full" is <code>_M_finish == _M_end_of_storage</code>. Counts are derived on demand: <code>size()</code> is <code>_M_finish - _M_start</code>, and C pointer subtraction divides the byte difference by <code>sizeof(T)</code>. GCC 15 at <code>-O2</code>:</p>
<pre><code>std::size_t vsize(const std::vector&lt;double&gt;&amp; v) { return v.size(); }
std::size_t vcap(const std::vector&lt;double&gt;&amp; v)  { return v.capacity(); }

vsize:  mov  rax, QWORD PTR 8[rdi]     <span class="cm">// _M_finish</span>
        sub  rax, QWORD PTR [rdi]      <span class="cm">// minus _M_start: bytes in use</span>
        sar  rax, 3                    <span class="cm">// divide by sizeof(double) = 8</span>
        ret
vcap:   mov  rax, QWORD PTR 16[rdi]    <span class="cm">// _M_end_of_storage instead</span>
        sub  rax, QWORD PTR [rdi]
        sar  rax, 3
        ret</code></pre>
<p>The division is a shift because 8 is a power of two. For a 24 B element GCC divides by multiplying with a magic reciprocal instead, which is still a few cycles, and the subtraction is exact because the block holds a whole number of elements. <code>v[i]</code> is a single load through <code>_M_start</code>, <code>movsd xmm0, [rax+rsi*8]</code>, the same as indexing a C array through a pointer, and that is the reason <code>vector</code> is the default container: once the handle's first pointer is in a register, every element is one addressing mode away, and a scan is a sequential stream the hardware prefetcher follows.</p>

<h3 id="sec-growth">Vector Growth and Amortized Cost</h3>
<p>A heap block can't grow in place (the bytes after it may belong to another allocation), so when <code>push_back</code> finds <code>_M_finish == _M_end_of_storage</code>, the vector has to move house. libstdc++ does it in <code>_M_realloc_append</code> in <code>bits/vector.tcc</code>:</p>
<ol>
<li>Compute the new capacity with <code>_M_check_len(1)</code>, which is <code>size() + max(size(), 1)</code>: 1 for an empty vector and double the size otherwise.</li>
<li>Allocate the new block and construct the new element in it first, so that a throwing constructor leaves the old vector untouched.</li>
<li>Move each old element into the new block if T's move constructor is <code>noexcept</code> (libstdc++ calls this relocation and uses one <code>memcpy</code> for trivially copyable types), otherwise copy each one.</li>
<li>Destroy the old elements, free the old block, and point the three pointers at the new one.</li>
</ol>
<div class="anim" data-anim="mem-growth"></div>
<p>Step 3's condition is where the rule "mark move constructors <code>noexcept</code>" comes from. <code>push_back</code> promises the strong exception guarantee: if it throws, the vector is unchanged. If a move constructor threw halfway through step 3, some elements would already be moved out of the old block, and moving them back could throw too, so there would be no way to restore the old state. Copies leave the old elements intact, so a throwing copy can simply be abandoned. The library therefore moves only when moves can't throw, through <code>std::move_if_noexcept</code>, and a <code>std::string</code> member with a non-<code>noexcept</code> move constructor turns every reallocation into a full copy of every string.</p>
<p>Doubling makes <code>push_back</code> amortized O(1), even though a single call that triggers growth costs O(n). Starting empty, the capacity runs through 1, 2, 4, 8, … (printing <code>capacity()</code> after each <code>push_back</code> on GCC 15 gives 1 2 4 8 16 32 64 128). Reaching n = 2<sup>k</sup> elements has reallocated at sizes 1, 2, 4, …, 2<sup>k−1</sup>, and each reallocation moves every element present:</p>
<div class="math chain"><span>\\(\\displaystyle \\text{moves} = \\sum_{j=0}^{k-1} 2^j \\)</span><span>\\(\\displaystyle = 2^k - 1 \\)</span><span>\\(\\displaystyle = n - 1 \\)</span><span>\\(\\displaystyle \\lt n \\)</span></div>
<p>So n pushes cost fewer than n element moves on top of the n constructions, which is less than 2 element operations per push. Any constant factor r &gt; 1 gives the same O(1), with about 1/(r − 1) moves per element: 1 for doubling, 2 for MSVC's factor of 1.5. Growing by a constant amount instead (say 100 elements at a time) moves n²/200 elements in total, which is quadratic.</p>
<p>Two costs follow from the mechanism. First, peak memory: during step 3 the old block (n elements) and the new one (2n) both exist, so a vector that holds 4 GiB briefly needs 12 GiB. Second, a factor of exactly 2 means the new block is always larger than all the earlier blocks put together (2<sup>k</sup> &gt; 2<sup>k</sup> − 1), so even if the freed blocks were adjacent and coalesced, malloc could never reuse them for the next growth. That is the argument for factors below the golden ratio, such as 1.5. When the final size is known, <code>reserve(n)</code> does one allocation and no moves. It first checks <code>capacity() &gt;= n</code> and returns if so, which means it never shrinks. Otherwise it allocates exactly n elements, relocates the existing ones as in steps 3 and 4, and repoints the three pointers. After that, <code>push_back</code> calls up to n elements never reach the allocator. <code>clear()</code> destroys the elements but keeps the block, which is what a reused buffer on a hot path wants, and <code>shrink_to_fit()</code> is a non-binding request that libstdc++ honors by reallocating.</p>

<h3 id="sec-invalidation">Iterator and Pointer Invalidation</h3>
<p>The invalidation rules are not a separate list to memorize. They follow from one question: does the operation move elements to a different address? A vector iterator is a raw <code>T*</code> in libstdc++, and a reference is a pointer the compiler dereferences for you, so when growth moves the elements to a new block and frees the old one, every pointer, reference and iterator into the old block points at freed memory. Nothing tells them, because the vector doesn't know they exist. AddressSanitizer catches the classic case:</p>
<pre><code>std::vector&lt;long&gt; v{10, 20, 30, 40};      <span class="cm">// size 4, capacity 4</span>
long&amp; first = v[0];                      <span class="cm">// points into the current block</span>
v.push_back(50);                         <span class="cm">// full: allocate 8, move 4, free old block</span>
return (int)first;                       <span class="cm">// reads the freed block</span>

<span class="cm">// g++ -O2 -fsanitize=address,undefined:</span>
<span class="cm">// ERROR: AddressSanitizer: heap-use-after-free ... READ of size 8</span>
<span class="cm">// freed by thread T0 here: operator delete ... std::vector&lt;long&gt;::_M_realloc_append</span></code></pre>
<p>Without the sanitizer the read doesn't crash, and that is why this bug survives testing. The freed 32 B chunk goes into glibc's tcache, which writes its own free-list link and key over the first 16 B of the old block, so <code>first</code> silently reads a scrambled pointer value (the program exited with 154 in one run) rather than 10 or a fault. Elements further into a larger block keep their old values until malloc reuses the chunk, so a stale reference there even returns plausible data. The same reasoning gives every rule in the table. Inserting or erasing in the middle of a vector shifts the later elements by one slot, so only iterators at or after that point change meaning. Node containers allocate each element separately and never move it, so only the erased element's iterators die. A deque never moves elements but does rebuild its map of chunk pointers, which its iterators point into.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>What moves in memory</th><th>Iterators that become invalid</th><th>Pointers and references that become invalid</th></tr></thead>
<tbody>
<tr><td><code>vector</code> push_back or insert that reallocates</td><td>every element, to a new block</td><td>all</td><td>all</td></tr>
<tr><td><code>vector</code> push_back with spare capacity</td><td>nothing</td><td><code>end()</code> only</td><td>none</td></tr>
<tr><td><code>vector</code> insert or erase in the middle</td><td>elements after the position, by one slot</td><td>at and after the position</td><td>at and after the position</td></tr>
<tr><td><code>deque</code> push_back or push_front</td><td>no elements, but the map may be reallocated</td><td>all</td><td>none</td></tr>
<tr><td><code>deque</code> insert or erase in the middle</td><td>elements on the shorter side</td><td>all</td><td>all</td></tr>
<tr><td><code>list</code>, <code>map</code>, <code>set</code> insert or erase</td><td>nothing, nodes stay put</td><td>only the erased element's</td><td>only the erased element's</td></tr>
<tr><td><code>unordered_map</code> insert that rehashes</td><td>no nodes, only a new bucket array</td><td>all</td><td>none</td></tr>
</tbody>
</table></div>
<p>When code must keep handles to elements across growth, store indices into the vector instead of pointers (an index survives reallocation because it is relative to <code>_M_start</code>), <code>reserve</code> the final size first, or use a container whose elements don't move.</p>

<h3 id="sec-sso">Short Strings</h3>
<p>Most strings in real programs are short: symbols, field names, counter names. If every <code>std::string</code> put its characters on the heap, building one from <code>"AAPL"</code> would cost a <code>malloc</code> and destroying it a <code>free</code>, a function call and a free-list update each (<a href="#/cpp-heap-growth/hotpath">what that costs</a>), for 5 bytes. The small-string optimization (SSO) avoids that by storing short strings inside the 32 B handle. libstdc++'s members, from <code>bits/basic_string.h</code> (trimmed):</p>
<pre><code>_Alloc_hider  _M_dataplus;          <span class="cm">// holds pointer _M_p: offset 0, always points at the text</span>
size_type     _M_string_length;     <span class="cm">// offset 8</span>
enum { _S_local_capacity = 15 / sizeof(_CharT) };
union {                             <span class="cm">// offset 16, 16 B</span>
  _CharT    _M_local_buf[_S_local_capacity + 1];   <span class="cm">// 15 chars + NUL, for short strings</span>
  size_type _M_allocated_capacity;                 <span class="cm">// heap capacity, for long strings</span>
};</code></pre>
<div class="anim" data-anim="mem-string"></div>
<p>A short string doesn't need a capacity field, because its capacity is fixed at 15, and a long string doesn't need a local buffer, so the two share the last 16 B. One byte must hold the terminating NUL that <code>c_str()</code> promises, which is why the limit is 15 chars rather than 16. A test program shows it: a 10-char string's <code>data()</code> is the object's own address + 16 B, an empty string reports <code>capacity()</code> 15, and a 16-char string is on the heap with capacity 16, a 17 B request in a 32 B malloc chunk.</p>
<p>libstdc++ keeps <code>_M_p</code> pointing at the text even when the text is inside the object, so <code>data()</code> and <code>size()</code> compile to one load each with no branch:</p>
<pre><code>sdata:  mov  rax, QWORD PTR [rdi]     <span class="cm">// _M_p, wherever the text is</span>
ssize:  mov  rax, QWORD PTR 8[rdi]    <span class="cm">// _M_string_length</span></code></pre>
<p>The price of that design is that a short string holds a pointer into itself. Moving it can't just copy the 32 B, because the copy's <code>_M_p</code> would point into the source. The move constructor copies the characters into the destination's buffer and re-points <code>_M_p</code>, so moving a short string costs about as much as copying it, there being no heap block to steal. libc++ (Clang) makes the opposite choice: a flag bit says which layout is live, so it fits 22 chars in a 24 B handle and its objects can be moved with <code>memcpy</code>, but every <code>data()</code> tests the flag. MSVC fits 15 chars in 32 B like libstdc++.</p>

<h3 id="sec-array">std::array: No Handle at All</h3>
<p>When the element count is a compile-time constant, there is nothing to put on the heap and nothing to own. <code>std::array&lt;T, N&gt;</code> is a struct whose only member is a C array <code>T _M_elems[N]</code>, so <code>sizeof(std::array&lt;int, 4&gt;)</code> is 16 B, the same as <code>int[4]</code>. It is an aggregate with no constructor or destructor of its own, which is why <code>std::array&lt;int, 8&gt; a{};</code> is brace initialization of the C array inside it. The only oddity is <code>std::array&lt;int, 0&gt;</code>, which is 1 B because every complete object needs a distinct address.</p>
<div class="anim" data-anim="mem-array"></div>
<p>Indexing generates exactly what a C array does:</p>
<pre><code>int aget(const std::array&lt;int, 8&gt;&amp; a, std::size_t i) { return a[i]; }
int cget(const int (&amp;a)[8], std::size_t i)          { return a[i]; }

aget:   mov  eax, DWORD PTR [rdi+rsi*4]     <span class="cm">// identical for both</span>
        ret</code></pre>
<p>What <code>std::array</code> adds over the C array is value semantics. A C array decays to a pointer when passed or returned and can't be assigned, while a <code>std::array</code> is copied, compared and returned like any struct. Returned by value, it follows the struct rules of the System V ABI: anything over 16 B is returned in memory the caller provides, with its address in <code>rdi</code>, and copy elision lets the callee build the result directly there:</p>
<pre><code>std::array&lt;int, 8&gt; amake() { std::array&lt;int, 8&gt; a{}; a[3] = 7; return a; }

amake:  pxor    xmm0, xmm0
        mov     rax, rdi                         <span class="cm">// return the caller's buffer address</span>
        movups  XMMWORD PTR [rdi], xmm0          <span class="cm">// zero 32 B in place</span>
        movups  XMMWORD PTR 16[rdi], xmm0
        mov     DWORD PTR 12[rdi], 7             <span class="cm">// a[3] = 7</span>
        ret</code></pre>
<p>The flip side is that moving a <code>std::array</code> moves each element, so for <code>int</code> it is a full copy of N × 4 B, while moving a <code>vector</code> copies three pointers whatever its size. A <code>std::array</code> also lives where it is declared, so a large one as a local can overflow the 8 MiB default stack.</p>

<h3 id="sec-views">string_view and span: Borrowed Memory</h3>
<p>A function that only reads some characters shouldn't care who owns them. If its parameter is a <code>const std::string&amp;</code>, a caller holding a literal or a slice of a packet buffer has to build a <code>std::string</code> first, which copies the text and may call <code>malloc</code>, just to have it read once. C solved this by passing a pointer and a length as two arguments. <code>std::string_view</code> and <code>std::span&lt;T&gt;</code> are that pair as one 16 B object.</p>
<div class="anim" data-anim="mem-span"></div>
<p>The pair is trivially copyable and at most 16 B, so the System V ABI passes it in two registers, and a call with a <code>string_view</code> is as cheap as the C version. Taking a slice is an add and a subtract on those two words, with no allocation, which is why parsers are built on it. When the length is a compile-time constant, <code>std::span&lt;int, 4&gt;</code> moves it into the type and shrinks to the 8 B pointer.</p>
<p>What's missing from the layout is ownership. The view has no destructor and no way to keep the memory alive, so it is only as good as the block it points into. It dangles when that block is freed or when the vector behind it reallocates. <code>std::string_view v = make_name();</code> is the classic bug: the temporary string dies at the semicolon and takes its characters with it. Use views as function parameters, where the caller's object outlives the call, and be careful about storing one in a class.</p>

<h3 id="sec-optional">optional: A Value and a Flag</h3>
<p>"There may be no result" needs a representation. C code returns a null pointer, which means the result has to live somewhere with an address, or a special value such as −1, which works only if −1 can never be a real answer. <code>std::optional&lt;T&gt;</code> stores the answer to "is there one?" next to the value: storage for a T, then a <code>bool</code>. Both are inside the object, so returning an optional never allocates.</p>
<div class="anim" data-anim="mem-optional"></div>
<p>The storage is a union member rather than a plain T, so that an empty optional can exist without constructing a T. That matters when T is a class whose constructor does work or that has no default constructor. The cost is the flag plus alignment: 1 B becomes 8 B next to a <code>double</code>, and 4 B next to an <code>int</code>. For one return value that is nothing. For a large array of optionals it can double the memory, and then a sentinel value or a separate bitmap of flags is the better layout.</p>

<h3 id="sec-bits">vector&lt;bool&gt; and bitset: Packed Bits</h3>
<p>A <code>bool</code> takes a whole byte, because a byte is the smallest thing that has an address. For a large set of flags, 7 of every 8 bits are then wasted, along with the cache they occupy. <code>std::vector&lt;bool&gt;</code> is a special case in the standard library that packs 8 flags into each byte, and libstdc++ stores them in 64-bit words.</p>
<div class="anim" data-anim="mem-bits"></div>
<p>Packing breaks the thing every other vector offers, an address per element. There is no <code>bool*</code> to a bit, so <code>v[i]</code> can't return a <code>bool&amp;</code>. It returns a small proxy object holding a word pointer and a mask, and it is why <code>auto x = v[0];</code> gives you a live handle to the bit and not a copy of it. Reading a bit takes a load plus some arithmetic to find the word and mask the bit:</p>
<pre><code>bool vb(const std::vector&lt;bool&gt;&amp; v, std::size_t i) { return v[i]; }

vb:     ...
        mov   rdx, QWORD PTR [rax]           <span class="cm">// the word array</span>
        shr   rdi, 6                         <span class="cm">// word number = i / 64</span>
        mov   eax, 1
        sal   rax, cl                        <span class="cm">// mask = 1 &lt;&lt; (i % 64)</span>
        and   rax, QWORD PTR [rdx+rdi*8]     <span class="cm">// load the word, keep one bit</span>
        setne al
        ret</code></pre>
<p>Writing a bit is a read, a change and a write of the whole word, so two threads that set different elements of a <code>vector&lt;bool&gt;</code> race with each other, which no other vector does. Use <code>vector&lt;char&gt;</code> when threads write different flags or when you need real references.</p>
<p><code>std::bitset&lt;N&gt;</code> is the same packing with the size fixed at compile time, so it relates to <code>vector&lt;bool&gt;</code> as <code>array</code> does to <code>vector</code>: no handle, no heap, just ⌈N / 64⌉ words in the object (<code>bitset&lt;100&gt;</code> is 16 B). Its strength is working on 64 flags at a time. <code>&amp;</code>, <code>|</code> and <code>count()</code> go word by word, which makes it the natural type for a scheduler's ready mask in a core model.</p>

<p class="refs">References: libstdc++ 15 headers <code>bits/stl_vector.h</code>, <code>bits/vector.tcc</code>, <code>bits/basic_string.h</code>, <code>bits/stl_tree.h</code>, <code>bits/stl_list.h</code>, <code>bits/hashtable.h</code>, <code>bits/stl_deque.h</code>, <code>bits/stl_bvector.h</code>, <code>bitset</code>, <code>optional</code>, <code>span</code> · sizes, allocations and assembly checked with GCC 15.2 (<code>-std=c++20 -O2</code>, x86-64) and glibc 2.43 on Ubuntu · System V AMD64 ABI (struct return in memory) · ISO C++ [container.reqmts] · libc++ (LLVM main) <code>&lt;string&gt;</code> (<code>__min_cap</code>) · Microsoft STL (main) <code>&lt;xstring&gt;</code> (<code>_BUF_SIZE</code>) and <code>&lt;vector&gt;</code> (<code>_Calculate_growth</code>)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A market-data recorder appends every decoded message to a <code>std::vector&lt;Msg&gt;</code> without calling <code>reserve</code>. How many reallocations happen, how many bytes are moved in total, and what is the peak heap use during the last reallocation?</p><p>Given:</p><ul><li>sizeof(Msg) = 64 B (one cache line), trivially copyable</li><li>One trading day of messages on a busy feed: 10,000,000 messages</li><li>libstdc++ growth: the first push allocates capacity 1, and each later reallocation doubles the capacity</li><li>Ignore malloc headers (the blocks are this large, so they come from <code>mmap</code>)</li></ul>`,
        a: `<ol class="steps"><li><strong>Final capacity.</strong> Capacities are powers of two, so the last one is the first power of two at or above 10,000,000. 2<sup>23</sup> = 8,388,608 is too small and 2<sup>24</sup> = 16,777,216 is enough.</li><li><strong>Number of reallocations.</strong> The vector reallocates when it is full at sizes 1, 2, 4, …, 2<sup>23</sup>, which is one reallocation per exponent from 0 to 23: <strong>24 reallocations</strong> after the first allocation.</li><li><strong>Elements moved.</strong> Each reallocation moves every element present.<div class="math chain"><span>\\(\\displaystyle E = \\sum_{j=0}^{23} 2^j\\ \\text{elements} \\)</span><span>\\(\\displaystyle = (2^{24} - 1)\\ \\text{elements} \\)</span><span>\\(\\displaystyle = 16{,}777{,}215\\ \\text{elements} \\)</span></div></li><li><strong>Bytes moved.</strong><div class="math chain"><span>\\(\\displaystyle B = 16{,}777{,}215\\ \\text{elements} \\times \\frac{64\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}073{,}741{,}760}\\ \\textbf{B} \\)</span></div>That is about 1 GiB of copying, or 1.68 moves per message on top of writing it once.</li><li><strong>Peak during the last reallocation.</strong> The old block of 2<sup>23</sup> elements and the new block of 2<sup>24</sup> elements exist at the same time.<div class="math chain"><span>\\(\\displaystyle P = (2^{23} + 2^{24})\\ \\text{elements} \\times \\frac{64\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 25{,}165{,}824\\ \\text{elements} \\times \\frac{64\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}610{,}612{,}736}\\ \\textbf{B} \\)</span></div>That is 1.5 GiB to hold 640,000,000 B of messages.</li><li><strong>The fix.</strong> <code>reserve(10'000'000)</code> at startup makes one 640,000,000 B allocation and moves nothing, and keeps the hot path free of the 24 stalls, the last of which copies 512 MiB in the middle of the trading day.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>This order manager crashes intermittently, and only under heavy load. Find the bug, explain from the memory layout why it is intermittent, and give two fixes with their costs.</p><pre><code>struct Order { uint64_t id; int64_t px; int32_t qty; };
std::vector&lt;Order&gt; orders;
std::unordered_map&lt;uint64_t, Order*&gt; by_id;

void add(const Order&amp; o) {
    orders.push_back(o);
    by_id[o.id] = &amp;orders.back();
}</code></pre><p>Given:</p><ul><li>GCC 15 with libstdc++, <code>orders</code> is never reserved</li><li>Under normal load the book holds a few hundred orders, under heavy load tens of thousands</li></ul>`,
        a: `<p><strong>The bug.</strong> <code>by_id</code> stores raw pointers into the vector's heap block. When <code>push_back</code> finds the vector full, it allocates a block of twice the capacity, moves every <code>Order</code> into it, and frees the old block. Every pointer already in <code>by_id</code> still holds an address in the freed block, so a later lookup reads or writes freed memory.</p>
<p><strong>Why it is intermittent.</strong> Reallocation happens only when the size crosses a power of two, so between crossings the pointers are correct. After a crossing, the freed block still holds the old bytes until malloc reuses it, so reads through stale pointers often return plausible old values (an order that looks unfilled) instead of crashing. Under light load the size rarely crosses a new power of two after startup. Under heavy load it crosses 16,384, 32,768 and so on during trading, and the freed blocks get reused by other allocations, at which point a write through a stale pointer corrupts someone else's data or malloc's own metadata, and the crash appears far from the cause.</p>
<p><strong>Fix 1: store indices.</strong> Make the map <code>unordered_map&lt;uint64_t, uint32_t&gt;</code> holding the position in <code>orders</code>. An index is relative to <code>_M_start</code>, so it survives reallocation. The cost is one extra add per access (<code>orders[i]</code> is a load of <code>_M_start</code> plus an indexed load), and erasing from the middle needs a swap-with-last plus an index update.</p>
<p><strong>Fix 2: make elements stable.</strong> <code>reserve</code> the worst-case count at startup (wasting memory if the bound is generous, and still broken if it's ever exceeded), or keep the orders in a <code>std::deque</code>, whose push_back never moves elements, so references stay valid (two dependent loads per indexed access, and 512 B chunks), or in a pool allocator with a free list. Running the tests under <code>-fsanitize=address</code> would have reported the first stale access as a heap-use-after-free pointing at <code>_M_realloc_append</code>.</p>`
      }
    ]
  }
}
]);
