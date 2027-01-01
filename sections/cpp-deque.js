/* Page of the region C++ Containers Under the Hood (cppc), registered with addPages().
   Deques, Queues and Heaps in Memory: deque, queue and stack, priority_queue.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppc", [
{
  id: "cpp-deque",
  region: "cppc",
  title: "Deques, Queues and Heaps in Memory",
  sections: [
    { id: "deque", label: "Deque: A Map of Chunks" },
    { id: "index", label: "What Indexing a Deque Costs" },
    { id: "adaptors", label: "queue and stack: Borrowed Layouts" },
    { id: "pq", label: "Priority Queue: A Heap in a Vector" }
  ],
  body: `
<p>A vector keeps everything in one block and a list gives every element its own. The containers here sit between the two. A deque splits its elements into chunks, so it can grow at both ends without moving anything. <code>queue</code> and <code>stack</code> are a deque with most of the interface hidden. A priority queue goes back to a single vector and hides a tree in its index arithmetic.</p>

<h3 id="sec-deque">Deque: A Map of Chunks</h3>
<p>Why split the elements across chunks instead of one block? The C++ standard ([deque.modifiers]) promises two things that no single contiguous block can keep:</p>
<ul>
<li><strong>Inserting at either end always takes constant time and calls T's constructor exactly once.</strong> A <code>vector</code> has no room in front of element 0, so <code>push_front</code> would shift every element. A ring buffer fixes the front, but when it fills it must move every element into a bigger block. That makes growth amortized O(1), not O(1), and costs n extra constructor calls.</li>
<li><strong>Inserting at either end leaves references to existing elements valid.</strong> Any growth of a single block moves the elements to a new address, so every pointer and reference into it dangles, as the <a href="#/cpp-containers/invalidation">invalidation</a> section showed.</li>
</ul>
<p>One node per element, as in a list, would keep both promises, but at the price of a <code>malloc</code> per element and no indexing. A deque takes the middle road: blocks that hold many elements each, and an array that remembers where the blocks are. It has three parts:</p>
<ul>
<li><strong>Chunks</strong> of 512 B each (<code>_GLIBCXX_DEQUE_BUF_SIZE</code>), so <code>__deque_buf_size</code> gives 512 B / sizeof(T) elements per chunk, or one element per chunk when T is larger than 512 B. Each chunk is its own heap allocation, so chunks land wherever the allocator puts them.</li>
<li><strong>The map</strong>, an array of pointers to chunks, kept with spare slots on both sides so either end can grow. It starts with <code>_S_initial_map_size</code> = 8 slots.</li>
<li><strong>Two iterators</strong>, <code>_M_start</code> and <code>_M_finish</code>, each holding the current element, the bounds of its chunk, and a pointer to its map slot, so the common case of pushing within the end chunk needs no map access.</li>
</ul>
<div class="anim" data-anim="mem-deque"></div>
<p>The handle in <code>bits/stl_deque.h</code> is the map pointer, the map size, and the two iterators of four pointers each (<code>_M_cur</code>, <code>_M_first</code>, <code>_M_last</code>, <code>_M_node</code>), 8 B + 8 B + 32 B + 32 B = 80 B. An iterator needs all four because <code>++it</code> has to notice the end of a chunk (<code>_M_last</code>) and then find the next one (<code>_M_node</code> + 1).</p>
<p>Chunks keep both promises because elements never move. A new element goes into the end chunk, or into a freshly allocated chunk whose pointer is written into a spare map slot. When the map itself runs out of slots, only the pointers are copied. For 1,000,000 elements of 8 B (64 elements/chunk), that is 1,000,000 elements / 64 elements/chunk = 15,625 pointers × 8 B/pointer = 125,000 B, instead of the 8,000,000 B a <code>vector</code> copies when it reallocates. Two side benefits follow. A deque can hold types that can be neither copied nor moved (built in place with <code>emplace_back</code> or <code>emplace_front</code>), since growth never relocates an element. And a large deque never needs one huge contiguous allocation, while popping from an end frees whole chunks as they empty.</p>
<div class="anim" data-anim="stl-deque"></div>
<p>Even an empty <code>deque&lt;int&gt;</code> allocates: its constructor requests a 64 B map and one 512 B chunk, 80 B + 528 B of malloc chunks, which matters when a class holds thousands of mostly empty <code>std::queue</code>s (each one is a deque). Other libraries pick different chunk sizes: libc++ uses 4,096 B blocks for elements under 256 B (16 elements per block above that), and MSVC only 16 B blocks for elements up to 8 B and one element per block beyond, so a deque of 64 B elements there allocates every element separately.</p>

<h3 id="sec-index">What Indexing a Deque Costs</h3>
<p>The price is the two-level lookup. <code>d[i]</code> adds i to the start position, splits the result into a chunk number (a shift by 7 for 128 ints per chunk) and an offset, loads the map slot, then loads the element. A <code>vector</code> needs one load:</p>
<pre><code>dat:    mov   rdx, QWORD PTR 16[rdi]      <span class="cm">// _M_start._M_cur</span>
        mov   rax, rdx
        sub   rax, QWORD PTR 24[rdi]      <span class="cm">// minus _M_start._M_first: offset in the first chunk</span>
        sar   rax, 2
        add   rax, rsi                    <span class="cm">// + i</span>
        ...
        sar   rdx, 7                      <span class="cm">// chunk number = position / 128</span>
        mov   rcx, QWORD PTR 40[rdi]      <span class="cm">// _M_start._M_node: map slot of the first chunk</span>
        mov   rdx, QWORD PTR [rcx+rdx*8]  <span class="cm">// dependent load 1: the chunk pointer</span>
        ...
        mov   eax, DWORD PTR [rax]        <span class="cm">// dependent load 2: the element</span></code></pre>
<p>When the position lands in the first chunk (at most 127 here), GCC branches to a one-load path that skips the map (<code>cmp rax, 127</code> / <code>jle</code>, then <code>[rdx+rsi*4]</code>), so the two dependent loads are the cost of every other index.</p>
<p>A scan is contiguous only within a chunk: every 512 B the walk jumps to an unrelated address, and each iterator increment checks for the chunk boundary, so a tight loop over a deque is slower and harder to vectorize than over a vector. When the capacity is fixed, as for a 192-entry load queue in a core model, an array with head and tail indices (a ring buffer) beats a deque's allocations and two-level lookups, because it never needs to grow.</p>

<h3 id="sec-adaptors">queue and stack: Borrowed Layouts</h3>
<p>A queue or a stack is a rule about which end you may touch, not a way of storing things. So the library doesn't give them storage. <code>std::queue</code> and <code>std::stack</code> are <em>adaptors</em>: classes with one member, another container, that forward a few calls to it. <code>sizeof(std::queue&lt;int&gt;)</code> is 80 B because it is a <code>deque&lt;int&gt;</code>, and nothing else.</p>
<div class="anim" data-anim="mem-adaptors"></div>
<p>Why a deque by default? A queue pushes at the back and pops at the front, and a vector can't pop its front without shifting every other element. A stack only works at the back, so a vector would do, but a deque never copies its elements to grow, and it gives chunks back as it shrinks. When the stack's depth is bounded, <code>std::stack&lt;int, std::vector&lt;int&gt;&gt;</code> is usually better. It is 24 B, allocates nothing while empty, and keeps the top in one contiguous block that stays in the cache.</p>
<p>Hiding the container is the point. Code that receives a <code>std::queue</code> can't index into it or iterate over it, so the order of service can't be broken by accident.</p>

<h3 id="sec-pq">Priority Queue: A Heap in a Vector</h3>
<p>A simulator's event queue, an order book's best-price tracker and a scheduler all need the same two operations: insert, and remove the smallest (or largest). A sorted container does more work than that requires, because it keeps every element in order when only the first one is ever asked for. A binary heap keeps just enough order: every parent has higher priority than its children, so the best element is at the root, and nothing is promised about the rest.</p>
<p>A tree normally means nodes and child pointers, as in a <a href="#/cpp-nodes/tree"><code>map</code></a>. A heap doesn't need them, because it chooses its own shape. Any element can go in any position as long as parents beat children, so the tree can always be filled level by level from the left, with no gaps. A tree with no gaps can be written into an array in that order, and then a node's position says where its children are. That is why <code>std::priority_queue&lt;T&gt;</code> is an adaptor over a <code>std::vector&lt;T&gt;</code>.</p>
<div class="anim" data-anim="mem-pq"></div>
<ul>
<li>The root is v[0], and <code>top()</code> just reads it, because the heap property puts the highest-priority element there.</li>
<li>The children of v[i] are v[2i + 1] and v[2i + 2], and its parent is v[(i − 1) / 2], so moving between levels is arithmetic, not a pointer load.</li>
<li><code>push(x)</code> is <code>push_back(x)</code> followed by <code>std::push_heap</code>: the new leaf swaps with its parent until the parent wins the compare. That is at most one compare per level, so O(log n).</li>
<li><code>pop()</code> (<code>std::pop_heap</code>, through <code>__adjust_heap</code>) saves the last element, then walks a hole from the root down to a leaf, at each level moving the higher-priority child up with one compare between the two children, and finally sifts the saved element up from that leaf. That is about log<sub>2</sub>(n) compares down plus a few up, since a former last element usually belongs near the bottom, which is fewer than the textbook 2 log<sub>2</sub>(n).</li>
</ul>
<p>The comparator answers "does a have lower priority than b?". The default <code>std::less</code> makes a max-heap, and <code>std::greater</code> makes a min-heap, which is what an event queue ordered by cycle needs. The handle is 32 B, not 24 B: libstdc++ declares the vector <code>c</code> and the comparator <code>comp</code> as two ordinary members, and an empty class member still occupies 1 B, padded to 8 B. (The containers built on <code>_Rb_tree</code> pay the same 8 B for their comparator.)</p>
<div class="anim" data-anim="stl-heap"></div>
<p>Only the path from the root to each leaf is sorted. Siblings and cousins are in no particular order, which is why a heap can't be iterated in priority order and why <code>priority_queue</code> hides everything but <code>top()</code>. The upper levels of the heap are packed into the first few cache lines of the vector, so a push that only climbs a few levels touches memory that is almost always cached, which is part of why a binary heap beats a <code>std::set</code> as an event queue.</p>

<p class="refs">References: libstdc++ 15 headers <code>bits/stl_deque.h</code>, <code>bits/stl_queue.h</code>, <code>bits/stl_stack.h</code>, <code>bits/stl_heap.h</code> · sizes, allocations and assembly checked with GCC 15.2 (<code>-std=c++20 -O2</code>, x86-64) and glibc 2.43 on Ubuntu · ISO C++ [deque.modifiers], [container.adaptors] · libc++ (LLVM main) <code>&lt;deque&gt;</code> (<code>__deque_block_size</code>) · Microsoft STL (main) <code>&lt;deque&gt;</code> (<code>_Block_size</code>)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A DDR5 memory-controller model gives every bank its own <code>std::queue&lt;Req&gt;</code>. How much memory do the queues take before the first request arrives, and how much would fixed ring buffers take?</p><p>Given:</p><ul><li>8 channels, 2 subchannels per channel, 2 ranks per subchannel, 32 banks per rank</li><li>sizeof(Req) = 32 B</li><li><code>std::queue</code> is a <code>std::deque</code>, with an 80 B handle</li><li>An empty libstdc++ deque requests a 64 B map and one 512 B chunk</li><li>glibc chunk for a request of n B: n + 8 B, rounded up to a multiple of 16 B</li><li>At most 4 requests wait per bank</li><li>A ring buffer holds 4 requests inline plus 8 B of head and tail indices</li><li>The CPU running the model has a 512 KiB L2 cache</li></ul>`,
        a: `<ol class="steps">
<li><strong>Number of queues.</strong> Count the ranks first, then the banks in them.<div class="math chain"><span>\\(\\displaystyle R = 8\\ \\text{ch} \\times \\frac{2\\ \\text{subch}}{1\\ \\text{ch}} \\times \\frac{2\\ \\text{ranks}}{1\\ \\text{subch}} \\)</span><span>\\(\\displaystyle = 32\\ \\text{ranks} \\)</span></div><div class="math chain"><span>\\(\\displaystyle Q = 32\\ \\text{ranks} \\times \\frac{32\\ \\text{banks}}{1\\ \\text{rank}} \\)</span><span>\\(\\displaystyle = 1024\\ \\text{banks} \\)</span></div>There is one queue per bank.</li>
<li><strong>Heap chunks of one empty deque.</strong> Both blocks pay the 8 B header and the rounding. The map's 64 B + 8 B = 72 B rounds up to 80 B, and the chunk's 512 B + 8 B = 520 B rounds up to 528 B.</li>
<li><strong>One empty queue.</strong> The handle plus the two blocks.<div class="math chain"><span>\\(\\displaystyle m_Q = 80\\ \\text{B} + 80\\ \\text{B} + 528\\ \\text{B} \\)</span><span>\\(\\displaystyle = 688\\ \\text{B} \\)</span></div></li>
<li><strong>All the queues.</strong><div class="math chain"><span>\\(\\displaystyle M_Q = 1024\\ \\text{queues} \\times \\frac{688\\ \\text{B}}{1\\ \\text{queue}} \\)</span><span>\\(\\displaystyle = \\mathbf{704{,}512}\\ \\textbf{B} \\)</span></div></li>
<li><strong>All the ring buffers.</strong><div class="math chain"><span>\\(\\displaystyle M_R = 1024\\ \\text{rings} \\times \\frac{4 \\times 32\\ \\text{B} + 8\\ \\text{B}}{1\\ \\text{ring}} \\)</span><span>\\(\\displaystyle = 1024\\ \\text{rings} \\times \\frac{136\\ \\text{B}}{1\\ \\text{ring}} \\)</span><span>\\(\\displaystyle = \\mathbf{139{,}264}\\ \\textbf{B} \\)</span></div></li>
<li><strong>What it means.</strong> The 512 KiB L2 is 524,288 B. The empty queues already exceed it, and the full ring buffers take about a quarter of it. The deque pays for unlimited growth, which a hardware queue with 4 entries never uses. The rings also make no allocation, and a bank's requests sit next to its indices, so the scheduler's scan over banks is sequential.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague replaces <code>std::priority_queue&lt;Event, std::vector&lt;Event&gt;, Cmp&gt;</code> with <code>std::set&lt;Event, Cmp&gt;</code> in a discrete-event simulator "because both are O(log n)". Event throughput drops by several times. Explain the difference from the memory layout, for push and pop.</p><p>Given:</p><ul><li>sizeof(Event) = 16 B (an 8 B cycle and an 8 B payload pointer), <code>Cmp</code> orders by cycle</li><li>About 4,000 pending events at any time</li><li>CPU: AMD Zen 4, 32 KiB L1D, 1 MiB L2 per core</li><li>Each event is pushed once and popped once</li></ul><p class="given">Assume each new event's cycle is later than most pending events (a typical scheduling horizon).</p>`,
        a: `<p><strong>Memory.</strong> The heap stores 4,000 events × 16 B/event = 64,000 B contiguously in the vector, with no per-element overhead. The set allocates one node per event: a 32 B red-black header plus 16 B, a 48 B request in a 64 B malloc chunk, so 4,000 nodes × 64 B/node = 256,000 B spread across the heap. Both fit in the 1 MiB L2, but only the heap's top levels are dense enough to live in the 32 KiB L1.</p>
<p><strong>Push.</strong> A heap push writes at the end of the vector and sifts up. Since each new event is later than most pending ones (as the question assumes), the sift typically stops after one or two compares, touching the last cache line and a parent nearby. A set insert always walks from the root to a leaf, about log<sub>2</sub>(4,000 nodes) ≈ 12 levels, each a dependent load of a node at an unrelated address, then calls <code>malloc</code> for the node and rebalances, writing parent, child and color fields in several nodes.</p>
<p><strong>Pop.</strong> A heap pop moves the last element to v[0] and sifts down about 12 levels, but the level-i nodes are at indices 2<sup>i</sup> − 1 to 2<sup>i+1</sup> − 2, so the top levels share a handful of cache lines that every pop reuses, and the child addresses are computed (2i + 1) rather than loaded, so the core can issue them early. A set pop of <code>begin()</code> is O(1) to find (the header caches the leftmost node), but erasing it rebalances and calls <code>free</code>, and the next <code>begin()</code> is reached through parent pointers to another scattered node.</p>
<p><strong>Conclusion.</strong> Both are O(log n) in compares, but the set pays an allocation and a free per event and a chain of dependent cache misses per insert, while the heap does arithmetic on a dense array. The set is the right choice only when you need what a heap can't do, such as cancelling an arbitrary event or iterating in order.</p>`
      }
    ]
  }
}
]);
