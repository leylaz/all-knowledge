/* Page of the region C++ Containers Under the Hood (cppc), registered with addPages().
   Lists, Maps and Sets in Memory: why nodes, list, forward_list, map and set, flat_map.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppc", [
{
  id: "cpp-nodes",
  region: "cppc",
  title: "Lists, Maps and Sets in Memory",
  sections: [
    { id: "nodes", label: "Why Each Element Gets Its Own Node" },
    { id: "list", label: "list: A Ring with a Sentinel" },
    { id: "flist", label: "forward_list: One Link per Node" },
    { id: "tree", label: "map and set: A Red-Black Tree" },
    { id: "chase", label: "What Following Pointers Costs" },
    { id: "flat", label: "flat_map: Giving the Nodes Up" }
  ],
  body: `
<p>A vector keeps its elements in one block (<a href="#/cpp-containers">Vectors, Strings and Arrays in Memory</a>), and everything good about it follows from that: indexing is arithmetic and a scan is sequential. The containers on this page give that up on purpose and allocate one heap block per element. This page starts with what they buy with it, then draws each one.</p>

<h3 id="sec-nodes">Why Each Element Gets Its Own Node</h3>
<p>Think about what a single block can't do. Inserting into the middle of a vector shifts every later element by one slot, and growing it moves all of them to a new address. Both cost O(n), and both break every pointer into the moved part. That is fine when nobody else knows where an element is. It is not fine for an order that sits in a price level's queue while an index by order ID also points at it, or for an object that can't be moved at all, such as a <code>std::mutex</code>.</p>
<p><code>list</code>, <code>map</code> and <code>set</code> promise the opposite: <strong>inserting or erasing never moves any other element</strong>. Follow that promise and the layout has no freedom left. If elements can't move, they can't be packed side by side, because there would be no room for a new one between two neighbors. So each element gets its own heap block, a <em>node</em>, at whatever address <code>malloc</code> returns. Once the addresses are arbitrary, position no longer says what comes next, so each node has to store it, as pointers to its neighbors. Inserting is then writing a few pointers in the nodes around the gap, and no element is touched.</p>
<p>Separate blocks give one more ability. A node belongs to no particular container, so it can be unlinked from one and linked into another without copying the element or calling <code>malloc</code>. That is what <code>list::splice</code> does, and <code>extract</code> with <code>insert</code> for a map or a set.</p>
<p>The cost is the reverse of the vector's advantages. Every element pays for its links and for a <a href="#/cpp-malloc/chunks">malloc chunk header</a>, every insert calls <code>malloc</code> and every erase calls <code>free</code>, and reaching an element means following pointers to unrelated addresses. <a href="#/cpp-hash/hash">Hash tables</a> use nodes for the same reason and are on the next page.</p>

<h3 id="sec-list">list: A Ring with a Sentinel</h3>
<p>To erase an element given only an iterator to it, a list has to fix the links on both sides, so a <code>std::list</code> node stores both neighbors. In <code>bits/stl_list.h</code> it is <code>_List_node_base</code> (<code>_M_next</code> and <code>_M_prev</code>, 16 B) followed by the element, which makes 24 B for an 8 B value.</p>
<p>The ends are where linked lists usually get ugly. With null pointers at both ends, every insert and erase has to ask whether there is a neighbor, and whether the list's head or tail pointer needs updating too. libstdc++ removes the question by making the list a ring. The handle contains one node base with no element, the <em>sentinel</em>, which sits between the last node and the first.</p>
<div class="anim" data-anim="mem-list"></div>
<p>Now every node always has two real neighbors, and unlinking one is the same two writes everywhere: <code>prev-&gt;next = next</code> and <code>next-&gt;prev = prev</code>. The sentinel also gives <code>end()</code> an address, and stepping back from it lands on the last element, which is why <code>--l.end()</code> works. An empty list is the sentinel pointing at itself, so it needs no allocation. The third word of the handle is the element count. C++11 requires <code>size()</code> to be O(1), and without a stored count it would have to walk the ring.</p>
<p>One consequence of a sentinel inside the handle is that moving a <code>std::list</code> isn't just copying 24 B. The first and last nodes point back at the old object, so the move has to re-aim those two pointers at the new one.</p>

<h3 id="sec-flist">forward_list: One Link per Node</h3>
<p><code>std::forward_list</code> exists for code that would otherwise write a C list by hand, so its goal is to cost nothing more than one: a handle of one pointer and nodes with one link. Everything unusual about its interface follows from the missing <code>prev</code>. To unlink a node you must change its predecessor, and you can't get there from the node itself, so the operations are <code>insert_after</code> and <code>erase_after</code>, which take the predecessor. To make that work for the first element too, <code>before_begin()</code> returns the handle's own pointer posing as a node. The same trick is at the heart of <a href="#/cpp-hash/one-list"><code>unordered_map</code></a>.</p>
<div class="anim" data-anim="mem-flist"></div>
<p>It has no <code>size()</code> at all, since a count would make the handle bigger than the C version, and a function that looks cheap but walks the list would be a trap. Check the real saving before choosing it: a 16 B node and a 24 B node both end up in a 32 B chunk, so for 8 B elements <code>forward_list</code> uses as much heap as <code>list</code>.</p>

<h3 id="sec-tree">map and set: A Red-Black Tree</h3>
<p>A list keeps elements in place but can only find one by walking. A sorted vector finds one in log<sub>2</sub>(n) steps but shifts elements on every insert. <code>std::map</code> and <code>std::set</code> want both: sorted order, fast search, and elements that never move. A binary search tree does that by storing the search itself as pointers. Each node points at a subtree of smaller keys and a subtree of larger ones, so each comparison discards one side, and inserting hangs a new node off a leaf.</p>
<p>A plain search tree has a weakness: insert sorted keys, such as rising timestamps, and every node goes to the right of the last one, which makes the tree a slow list. A red-black tree prevents that with one extra field per node, a color, and two rules: a red node has no red child, and every path from the root down has the same number of black nodes. So the longest path can at most alternate red and black while the shortest is all black, which keeps the height at most 2 log<sub>2</sub>(n + 1). Each node starts with this header from <code>bits/stl_tree.h</code>:</p>
<pre><code>struct _Rb_tree_node_base
{
  _Rb_tree_color _M_color;    <span class="cm">// enum: red or black, 4 B + 4 B padding</span>
  _Base_ptr      _M_parent;   <span class="cm">// offset 8</span>
  _Base_ptr      _M_left;     <span class="cm">// offset 16</span>
  _Base_ptr      _M_right;    <span class="cm">// offset 24</span>
};                            <span class="cm">// 32 B, then the value at offset 32</span></code></pre>
<p>The parent pointer is there so that <code>++it</code> can find the next key without keeping a stack, and so that rebalancing after an insert can climb toward the root.</p>
<div class="anim" data-anim="mem-map"></div>
<p>The handle solves the same edge problem as the list's sentinel. It contains a header node with no key, whose parent is the root and whose left and right are the smallest and largest nodes. <code>end()</code> is that header, <code>begin()</code> is its left pointer, and the root has a parent like every other node. With the comparator in front (1 B padded to 8 B) and the count behind, that is 8 B + 32 B + 8 B = 48 B. A <code>set</code> is the same tree with the key alone as the element, and <code>multimap</code> and <code>multiset</code> are the same tree with equal keys allowed next to each other.</p>
<p>A <code>map&lt;uint64_t, uint64_t&gt;</code> node is the 32 B header plus the 16 B pair, a 48 B request that malloc turns into a 64 B chunk. Three quarters of it is not your data.</p>

<h3 id="sec-chase">What Following Pointers Costs</h3>
<p>The generated code for a map lookup shows the node's offsets:</p>
<pre><code>mfind:  mov   rax, QWORD PTR 16[rdi]      <span class="cm">// root = header._M_parent</span>
        ...
.L37:   mov   rdx, QWORD PTR 16[rax]      <span class="cm">// node-&gt;_M_left</span>
        mov   rcx, QWORD PTR 24[rax]      <span class="cm">// node-&gt;_M_right</span>
        cmp   QWORD PTR 32[rax], rsi      <span class="cm">// node key vs the key we want</span>
        jb    .L44                        <span class="cm">// go right, else go left</span></code></pre>
<p>Each iteration's address comes from the previous iteration's load, so a lookup is a chain of about log<sub>2</sub>(n) dependent loads. With 1,000,000 elements that is around 20 levels. The top few levels stay in cache because every lookup visits them, but the lower levels are nodes allocated at unrelated times, each a likely cache miss, and the out-of-order core can't overlap them because it doesn't know the next address until the current load returns. Walking a list is the same chain with one miss per element. This, not the O() complexity, is why a sorted <code>vector</code> with <code>std::lower_bound</code> usually beats a <code>map</code> for lookups: the same log<sub>2</sub>(n) steps, but over 8 B elements packed 8 to a line instead of 64 B nodes scattered across the heap.</p>

<h3 id="sec-flat">flat_map: Giving the Nodes Up</h3>
<p>That comparison is common enough that C++23 added it to the library. <code>std::flat_map</code> has nearly the interface of <code>map</code> but stores no nodes: it keeps the keys in one sorted vector and the values in another, and searches by halving the index range.</p>
<div class="anim" data-anim="mem-flatmap"></div>
<p>Two arrays rather than one array of pairs, because a search reads many keys and only one value. Packed by themselves, eight 8 B keys share a cache line, while pairs would fit four. The last three steps of a search then usually stay within one line.</p>
<p>Everything nodes were buying is gone, and that is the trade. An insert in the middle shifts the later keys and values, O(n), and any insert can invalidate every iterator and reference. So <code>flat_map</code> fits tables that are built once and read often, such as a symbol table loaded at startup, and <code>map</code> fits data that changes constantly or whose elements are pointed at from elsewhere. In libstdc++ 15 the handle is the two vectors, 48 B, and <code>flat_set</code> is one, 24 B.</p>

<p class="refs">References: libstdc++ 15 headers <code>bits/stl_tree.h</code>, <code>bits/stl_list.h</code>, <code>bits/forward_list.h</code>, <code>flat_map</code> · sizes, allocations, tree shape and assembly checked with GCC 15.2 (<code>-std=c++23 -O2</code>, x86-64) and glibc 2.43 on Ubuntu · Cormen, Leiserson, Rivest and Stein, Introduction to Algorithms, Chapter 13 (red-black tree height) · Bryant and O'Hallaron, CS:APP, Chapter 9 (allocator overhead) · ISO C++ [list], [associative.reqmts], [flat.map]</p>
`,
  practice: {
    guided: [
      {
        q: `<p>An order-ID filter holds the IDs of live orders in a <code>std::set&lt;uint32_t&gt;</code>. Estimate its heap footprint and compare it with a sorted <code>std::vector&lt;uint32_t&gt;</code> searched with <code>std::lower_bound</code>, and say which fits in cache.</p><p>Given:</p><ul><li>2,500,000 live order IDs</li><li>libstdc++ <code>set</code> node: 32 B red-black header plus the 4 B key, padded to 8 B alignment</li><li>glibc chunk for a request of n B: n + 8 B header, rounded up to a multiple of 16 B, minimum 32 B</li><li>CPU: Intel Core i9-12900K, 1.25 MiB L2 per P-core, 30 MiB shared L3</li><li>Assume the vector's capacity equals its size</li></ul>`,
        a: `<ol class="steps"><li><strong>Node request.</strong> The header is 32 B and the key 4 B, padded to a multiple of 8 B.<div class="math chain"><span>\\(\\displaystyle n = 32\\ \\text{B} + 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 36\\ \\text{B} \\)</span></div>Padding 36 B up to a multiple of 8 B gives a 40 B request.</li><li><strong>Node chunk.</strong> Add the header and round up to 16 B.<div class="math chain"><span>\\(\\displaystyle c = 40\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 48\\ \\text{B} \\)</span></div></li><li><strong>Set footprint.</strong><div class="math chain"><span>\\(\\displaystyle M_s = 2{,}500{,}000\\ \\text{nodes} \\times \\frac{48\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = \\mathbf{120{,}000{,}000}\\ \\textbf{B} \\)</span></div></li><li><strong>Vector footprint.</strong><div class="math chain"><span>\\(\\displaystyle M_v = 2{,}500{,}000\\ \\text{IDs} \\times \\frac{4\\ \\text{B}}{1\\ \\text{ID}} \\)</span><span>\\(\\displaystyle = \\mathbf{10{,}000{,}000}\\ \\textbf{B} \\)</span></div></li><li><strong>Ratio.</strong> Each element carries three pointers, a color, padding and a malloc header around its 4 B key.<div class="math chain"><span>\\(\\displaystyle \\frac{M_s}{M_v} = \\frac{120{,}000{,}000\\ \\text{B}}{10{,}000{,}000\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{12} \\)</span></div></li><li><strong>Lookup depth.</strong> A balanced search over n keys takes about log<sub>2</sub>(n) steps, and a red-black tree is at most 2 log<sub>2</sub>(n + 1) deep.<div class="math chain"><span>\\(\\displaystyle d = \\log_2(2{,}500{,}000\\ \\text{keys}) \\)</span><span>\\(\\displaystyle \\approx 21.3\\ \\text{levels} \\)</span></div><div class="math chain"><span>\\(\\displaystyle d_{max} = 2 \\log_2(2{,}500{,}001) \\)</span><span>\\(\\displaystyle \\approx 42.5\\ \\text{levels} \\)</span></div></li><li><strong>Cache fit.</strong> The 30 MiB L3 is 31,457,280 B. The set's 120,000,000 B doesn't fit, so the lower levels of each lookup's chain of 21 to 42 dependent node loads go to DRAM. The vector's 10,000,000 B fits in L3 (not in the 1,310,720 B L2), and its binary search takes about 21 steps, but the first several probes hit lines shared by every search and stay in L1 and L2, and the loads are addresses computed from indices, which the core can speculate through. The vector wins on memory and on latency, as long as inserts are rare enough that shifting elements on insert is affordable.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A reference-data service keeps an LRU cache as a <code>std::list&lt;Entry&gt;</code> in recency order plus a <code>std::unordered_map&lt;uint64_t, std::list&lt;Entry&gt;::iterator&gt;</code> from instrument ID to list position. Why is it safe to keep list iterators in the map? How many allocator calls does a hit make, and a miss that evicts? How much heap does one entry take?</p><p>Given:</p><ul><li>x86-64 Linux, libstdc++ 15, glibc 2.43</li><li>sizeof(Entry) = 72 B (an 8 B ID and 64 B of data), 8 B aligned</li><li>A list node is 16 B of links plus the element</li><li>A list iterator is one 8 B pointer</li><li>A hash node here is an 8 B next pointer, an 8 B key and the mapped value</li><li>glibc chunk for a request of n B: n + 8 B, rounded up to a multiple of 16 B, minimum 32 B</li><li>The bucket array is reserved at startup, so ignore it</li><li>On a hit, the entry moves to the front with <code>splice</code></li><li>On a miss, the code calls <code>pop_back</code> and <code>erase</code> for the old entry, then <code>push_front</code> and <code>emplace</code> for the new one</li></ul>`,
        a: `<ol class="steps">
<li><strong>Why the iterators stay valid.</strong> A list iterator is the address of a node. Each entry has its own heap block that is never moved, so that address is right until the entry is erased, whatever happens to the others. <code>splice</code> only rewrites links, so an iterator still names the same entry after it moves to the front. With a <code>vector</code> or a <code>deque</code> in place of the list, moving an entry to the front would shift others and break the map.</li>
<li><strong>A hit makes no allocator calls.</strong> The lookup reads nodes, and <code>splice</code> writes the links of the entry, its two old neighbors, the sentinel and the old first node. This is the reason to use <code>splice</code> and not <code>erase</code> plus <code>push_front</code>.</li>
<li><strong>A miss that evicts makes 4 calls.</strong> Two containers each free one node and allocate one: 2 <code>free</code> and 2 <code>malloc</code>.</li>
<li><strong>List node chunk.</strong> Links, element and chunk header.<div class="math chain"><span>\\(\\displaystyle n_L = 16\\ \\text{B} + 72\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 96\\ \\text{B} \\)</span></div>That is already a multiple of 16 B.</li>
<li><strong>Hash node chunk.</strong> Next pointer, key, iterator and chunk header.<div class="math chain"><span>\\(\\displaystyle n_H = 8\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div></li>
<li><strong>Heap per entry.</strong><div class="math chain"><span>\\(\\displaystyle H = 96\\ \\text{B} + 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{128}\\ \\textbf{B} \\)</span></div></li>
<li><strong>How to remove the 4 calls.</strong> A full cache frees one node of each kind just before it needs one of the same kind, so reuse them. Overwrite the last list entry with the new data and <code>splice</code> it to the front. For the map, <code>extract</code> the old key's node, change its key, and <code>insert</code> the node back. Both work because a node is a separate block that can be relinked, and a miss then makes no allocator calls.</li>
</ol>`
      }
    ]
  }
}
]);
