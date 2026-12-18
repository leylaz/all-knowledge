/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Containers in Memory: handles, vector, string SSO, nodes, hash tables, deque, priority_queue.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-containers",
  region: "cpph",
  title: "Containers in Memory",
  sections: [{ id: "sizes", label: "The Handle and the Heap" }, { id: "growth", label: "Vector Growth" }, { id: "sso", label: "Short Strings" }, { id: "nodes", label: "Node-Based Containers" }, { id: "smart", label: "Smart Pointers" }, { id: "pq", label: "Priority Queue: A Heap in a Vector" }, { id: "deque", label: "Deque: A Map of Chunks" }],
  body: `
<h3 id="sec-sizes">The Handle and the Heap</h3>
<p>Every container is a small fixed-size <em>handle</em> (what <code>sizeof</code> measures) plus memory it owns on the heap. In libstdc++ on x86-64:</p>
<div class="tbl"><table>
<thead><tr><th>Type</th><th><code>sizeof</code></th><th>Handle holds</th><th>Elements live in</th></tr></thead>
<tbody>
<tr><td><code>vector&lt;T&gt;</code></td><td>24 B</td><td>begin, end, end of capacity</td><td>one heap block</td></tr>
<tr><td><code>array&lt;T, N&gt;</code></td><td>N × sizeof(T)</td><td>the elements themselves</td><td>inside the object, no heap</td></tr>
<tr><td><code>string</code></td><td>32 B</td><td>pointer, length, 16 B for capacity or short text</td><td>inside the object up to 15 chars, else the heap</td></tr>
<tr><td><code>string_view</code>, <code>span&lt;T&gt;</code></td><td>16 B</td><td>pointer, length</td><td>someone else's memory</td></tr>
<tr><td><code>deque&lt;T&gt;</code></td><td>80 B</td><td>map pointer, map size, two iterators</td><td>512 B chunks</td></tr>
<tr><td><code>list&lt;T&gt;</code></td><td>24 B</td><td>sentinel node (prev, next), size</td><td>one node per element: 16 B of links + T</td></tr>
<tr><td><code>map&lt;K, V&gt;</code>, <code>set&lt;K&gt;</code></td><td>48 B</td><td>header node, count</td><td>one tree node per element: 32 B header + element</td></tr>
<tr><td><code>unordered_map&lt;K, V&gt;</code></td><td>56 B</td><td>bucket array pointer, bucket count, list head, count, rehash policy</td><td>one node per element + an array of 8 B bucket pointers</td></tr>
<tr><td><code>optional&lt;T&gt;</code></td><td>sizeof(T) + 1 B, rounded up to T's alignment</td><td>the value and a flag</td><td>inside the object</td></tr>
<tr><td><code>unique_ptr&lt;T&gt;</code></td><td>8 B</td><td>a pointer</td><td>the object it owns</td></tr>
<tr><td><code>shared_ptr&lt;T&gt;</code></td><td>16 B</td><td>object pointer, control block pointer</td><td>the object and a control block</td></tr>
<tr><td><code>function&lt;Sig&gt;</code></td><td>32 B</td><td>16 B buffer, manager, invoker</td><td>the buffer, or the heap if the callable doesn't fit</td></tr>
</tbody>
</table></div>
<p>A <code>vector</code> written as C is <code>struct { T* begin; T* end; T* cap; }</code>. <code>size()</code> is <code>end - begin</code>, a subtraction and a division by <code>sizeof(T)</code>, which is a shift when the size is a power of two.</p>
<h3 id="sec-growth">Vector Growth</h3>
<p>When <code>push_back</code> finds <code>size() == capacity()</code>, the vector reallocates:</p>
<ol>
<li>Allocate a new block of twice the capacity (libstdc++ and libc++, 1.5 times in MSVC).</li>
<li>Move each element into it if T's move constructor is <code>noexcept</code>, otherwise copy each one.</li>
<li>Destroy the old elements and free the old block.</li>
</ol>
<ul>
<li>Growing from empty one element at a time gives capacities 1, 2, 4, 8, and so on. Reaching n elements moves fewer than 2n elements in total, so <code>push_back</code> is amortized O(1), even though a single call can move everything.</li>
<li>During a reallocation the old and new blocks both exist, so the peak is 3 times the old size with doubling. For a vector of several gigabytes, that peak is what runs the host out of memory.</li>
<li><code>reserve(n)</code> does one allocation up front. <code>clear()</code> keeps the capacity, and <code>shrink_to_fit()</code> is only a request.</li>
</ul>
<h3 id="sec-sso">Short Strings</h3>
<pre><code>std::string a = "l1d.misses";                  <span class="cm">// 10 chars: stored inside the 32 B object, no malloc</span>
std::string b = "core0.l2.prefetch.useful";    <span class="cm">// 24 chars: heap allocation</span></code></pre>
<ul>
<li>The <em>small-string optimization</em> (SSO) reuses the capacity field's bytes as a text buffer. libstdc++ fits 15 chars plus the terminating NUL in 32 B, libc++ fits 22 chars in a 24 B string, and MSVC fits 15 chars in 32 B.</li>
<li>Moving a short string copies its bytes, since there's no heap pointer to steal.</li>
<li>Stats keyed by long names pay a heap allocation every time a <code>std::string</code> is built from a literal, plus hashing and comparing every character. Turn names into integer IDs or references once, at setup.</li>
</ul>
<h3 id="sec-nodes">Node-Based Containers</h3>
<p><code>list</code>, <code>map</code>, <code>set</code> and the <code>unordered_</code> containers allocate one node per element. That's what keeps their iterators valid when other elements are inserted, and it's also why they're slow to walk.</p>
<pre><code><span class="cm">// std::map&lt;uint64_t, uint64_t&gt; node: a red-black tree node</span>
struct map_node {
    int color;  struct map_node *parent, *left, *right;   <span class="cm">// 32 B with padding</span>
    uint64_t key, value;                                  <span class="cm">// 16 B</span>
};

<span class="cm">// std::unordered_map&lt;uint64_t, uint64_t&gt; node</span>
struct hash_node {
    struct hash_node* next;     <span class="cm">// all nodes form one singly linked list</span>
    uint64_t key, value;        <span class="cm">// (the hash is cached here too for slow-to-hash keys like strings)</span>
};</code></pre>
<ul>
<li><strong><code>map</code> lookup</strong> follows one pointer per tree level: about log<sub>2</sub>(n) dependent loads, each to a node allocated at some unrelated time and place.</li>
<li><strong><code>unordered_map</code> lookup</strong> computes the hash, takes it modulo the bucket count (libstdc++ uses prime bucket counts, so that's a 64-bit division), loads the bucket's pointer, which points to the node <em>before</em> the bucket's first node, and then follows <code>next</code>. That's at least three dependent loads to scattered addresses.</li>
<li><strong>Open-addressing tables</strong> (<code>absl::flat_hash_map</code>, <code>boost::unordered_flat_map</code>) store elements in one array, with no nodes and no per-element allocation. The trade-off is that a rehash moves elements, so references into the table don't survive one.</li>
</ul>
<h3 id="sec-smart">Smart Pointers</h3>
<ul>
<li><strong><code>unique_ptr&lt;T&gt;</code></strong> is a <code>T*</code> whose destructor is <code>if (p) delete p;</code>. A stateless custom deleter takes no space. A function-pointer deleter adds 8 B.</li>
<li><strong><code>shared_ptr&lt;T&gt;</code></strong> holds two pointers. The control block holds a vptr, a 4 B use count and a 4 B weak count, plus the deleter. Copying increments the use count atomically (<code>lock add</code> on x86), and destroying decrements it. When many threads copy the same pointer, its control block's cache line bounces between cores.</li>
<li><strong><code>make_shared</code></strong> puts the control block and the object in one allocation. <code>shared_ptr&lt;T&gt;(new T)</code> makes two. With <code>make_shared</code>, the object's memory is only freed when the last <code>weak_ptr</code> is gone too.</li>
</ul>
<h3 id="sec-pq">Priority Queue: A Heap in a Vector</h3>
<p><code>std::priority_queue&lt;T&gt;</code> is an adaptor over a <code>std::vector&lt;T&gt;</code> that keeps a binary heap in it. The tree is never stored as nodes and pointers. It is implied by the indices:</p>
<ul>
<li>The root is v[0], and <code>top()</code> just reads it.</li>
<li>The children of v[i] are v[2i + 1] and v[2i + 2], and its parent is v[(i − 1) / 2].</li>
<li><code>push(x)</code> is <code>push_back(x)</code> followed by <code>std::push_heap</code>: the new leaf swaps with its parent until the parent wins the compare. That is at most one compare per level, so O(log n).</li>
<li><code>pop()</code> moves the last element to the root and sifts it down, also O(log n).</li>
</ul>
<p>The comparator answers "does a have lower priority than b?". The default <code>std::less</code> makes a max-heap, and <code>std::greater</code> makes a min-heap, which is what a simulator's event queue ordered by cycle needs.</p>
<div class="anim" data-anim="stl-heap"></div>
<p>Only the path from the root to each leaf is sorted. Siblings and cousins are in no particular order, which is why a heap can't be iterated in priority order and why <code>priority_queue</code> hides everything but <code>top()</code>.</p>
<h3 id="sec-deque">Deque: A Map of Chunks</h3>
<p>A <code>std::deque</code> is not one contiguous block. In libstdc++ (GCC) it is two levels:</p>
<ul>
<li><strong>Chunks</strong> of 512 B each, so 512 B / sizeof(T) elements per chunk (one element per chunk when T is larger than 512 B). Each chunk is its own heap allocation, so chunks land wherever the allocator puts them.</li>
<li><strong>The map</strong>, an array of pointers to chunks, kept with spare slots on both sides so either end can grow. It starts with 8 slots.</li>
<li>Two iterators, <code>start</code> and <code>finish</code>, each hold the current element, the bounds of its chunk, and a pointer to its map slot.</li>
</ul>
<p>Other libraries pick different chunk sizes: libc++ (Clang) uses 4,096 B blocks, and MSVC uses only 16 B blocks, so a deque of 64 B elements there allocates every element separately.</p>
<p>Why split the elements across chunks instead of one block? The C++ standard ([deque.modifiers]) promises two things that no single contiguous block can keep:</p>
<ul>
<li><strong>Inserting at either end always takes constant time and calls T's constructor exactly once.</strong> A <code>vector</code> has no room in front of element 0, so <code>push_front</code> would shift every element. A ring buffer (one block with head and tail wrapping around) fixes the front, but when it fills it must copy or move every element into a bigger block. That makes growth amortized O(1), not O(1), and costs n extra constructor calls.</li>
<li><strong>Inserting at either end leaves references to existing elements valid.</strong> Any growth of a single block moves the elements to a new address, so every pointer and reference into it dangles.</li>
</ul>
<p>Chunks keep both promises because elements never move. A new element goes into the end chunk, or into a freshly allocated chunk whose pointer is written into a spare map slot. When the map itself runs out of slots, only the pointers are copied. For 1,000,000 elements of 8 B (64 elements/chunk), that is 1,000,000 elements / 64 elements/chunk = 15,625 pointers × 8 B/pointer = 125,000 B, instead of the 8,000,000 B a <code>vector</code> copies when it reallocates. Two side benefits follow:</p>
<ul>
<li>A deque can hold types that can be neither copied nor moved (built in place with <code>emplace_back</code> or <code>emplace_front</code>), since growth never relocates an element.</li>
<li>A large deque never needs one huge contiguous allocation, and popping from an end frees whole chunks as they empty.</li>
</ul>
<p>The price is the two-level lookup and broken contiguity described below.</p>
<div class="anim" data-anim="stl-deque"></div>
<p>What the layout means for a model:</p>
<ul>
<li><strong>Ends are cheap and stable.</strong> Pushing at either end writes into a chunk or allocates a new one. Existing elements never move, so references to them stay valid even when the map is reallocated. Iterators don't, because they point into the map.</li>
<li><strong>Indexing costs two dependent loads.</strong> <code>d[i]</code> reads the map slot, then the element. A <code>vector</code> computes the address directly.</li>
<li><strong>Scans are contiguous only within a chunk.</strong> Every 512 B the walk jumps to an unrelated address, and iterator increments check for the chunk boundary, so a tight loop over a deque is slower than over a vector.</li>
<li><strong>A fixed-capacity queue is better as a ring buffer.</strong> A 192-entry load queue in a model never needs to grow, so an array with head and tail indices beats a deque's allocations and two-level lookups.</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>A reuse-distance study counts accesses per cache line in a <code>std::unordered_map&lt;uint64_t, uint64_t&gt;</code> and ends up with 3,000,000 distinct lines. In libstdc++ each node is an 8 B <code>next</code> pointer plus the 16 B key-value pair, and glibc adds an 8 B header to each allocation and rounds the total up to a multiple of 16 B. Assume the bucket count equals the element count, with 8 B per bucket. Compare the memory with <code>absl::flat_hash_map</code>, whose capacity is 2<sup>k</sup> − 1 slots for the smallest k with capacity × 7/8 ≥ the element count, and which stores each 16 B pair in its slot plus 1 B of control data per slot.</p>`,
        a: `<ol>
<li>Node chunk: 8 B + 16 B + 8 B header = 32 B, already a multiple of 16 B.</li>
<li>Nodes: 3,000,000 nodes × 32 B/node = 96,000,000 B. Buckets: 3,000,000 buckets × 8 B/bucket = 24,000,000 B.</li>
<li><code>unordered_map</code> total: 96,000,000 B + 24,000,000 B = 120,000,000 B ≈ 114.4 MiB, in 3,000,000 separate allocations.</li>
<li>Flat map capacity: k = 21 gives (2<sup>21</sup> − 1) slots × 7/8 = 2,097,151 slots × 7/8 ≈ 1,835,007 slots, which is less than 3,000,000. k = 22 gives 4,194,303 slots × 7/8 ≈ 3,670,015 slots, which is enough, so the capacity is 4,194,303 slots.</li>
<li>Flat map total: 4,194,303 slots × (16 B + 1 B)/slot = 71,303,151 B ≈ 68.0 MiB, in one allocation.</li>
<li>The node-based map uses 120,000,000 B / 71,303,151 B ≈ 1.68 times the memory, and each lookup chases at least three dependent pointers instead of reading one control group and one slot.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A model keeps its statistics in <code>std::unordered_map&lt;std::string, uint64_t&gt; stats</code> and bumps a counter with <code>stats["core3.l2.prefetch.late"]++;</code> about 4 times per simulated instruction. Profiling shows the run spending a large share of its time in <code>malloc</code>, <code>free</code>, the string hash and <code>memcmp</code>. Built with Clang and libc++ instead of GCC and libstdc++, the same run is noticeably faster. libstdc++ stores up to 15 chars inside a <code>std::string</code> and libc++ up to 22. Explain both observations, and fix the code.</p>`,
        a: `<ul>
<li><strong>Each bump builds a temporary <code>std::string</code></strong> from the literal, because <code>operator[]</code> takes a key. The name is 22 chars long. That's more than 15, so with libstdc++ every bump does a <code>malloc</code> and a <code>free</code>.</li>
<li><strong>Then the lookup itself:</strong> hash all 22 B, take the hash modulo a prime bucket count (a 64-bit division), load the bucket pointer, follow the node chain, and <code>memcmp</code> the stored key against the 22 chars. All of that runs 4 times per instruction for what should be one increment.</li>
<li><strong>Why libc++ is faster:</strong> 22 chars fit exactly in libc++'s short-string buffer, so the temporary needs no heap allocation. The hash, division and pointer chases remain, which is why it is faster but still slow.</li>
<li><strong>Fix:</strong> look each counter up once at setup and keep a reference: <code>uint64_t&amp; late = stats["core3.l2.prefetch.late"];</code>. References to <code>unordered_map</code> elements stay valid across rehashes, because the nodes never move. The hot path becomes <code>++late</code>, one add. Better still, give each counter an integer ID into a <code>std::vector&lt;uint64_t&gt;</code> and keep the names only for printing.</li>
</ul>`
      }
    ]
  }
}
]);
