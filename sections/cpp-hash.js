/* Page of the region C++ Containers Under the Hood (cppc), registered with addPages().
   Hash Tables in Memory: unordered_map's nodes, buckets, one list, allocations, lookup cost.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppc", [
{
  id: "cpp-hash",
  region: "cppc",
  title: "Hash Tables in Memory",
  sections: [
    { id: "hash", label: "Why Each Element Has Its Own Node" },
    { id: "buckets", label: "Buckets and Clashes" },
    { id: "handle", label: "The Object Itself: 56 Bytes" },
    { id: "one-list", label: "One List, Not One per Bucket" },
    { id: "steps", label: "Insert, Erase and Rehash" },
    { id: "growth", label: "How Many Buckets" },
    { id: "alloc", label: "What Allocates, and When" },
    { id: "source", label: "Where malloc Gets the Memory" },
    { id: "lookup", label: "What a Lookup Costs" },
    { id: "variants", label: "Sets and Multimaps" },
    { id: "hotpath", label: "Why This Matters on a Hot Path" },
    { id: "no-malloc", label: "A Table Without malloc" }
  ],
  body: `
<p>A hash table turns a key into an array index, so a lookup costs a constant number of steps instead of the log<sub>2</sub>(n) levels of a tree. That much is the same in every hash table. What makes <code>std::unordered_map</code> look the way it does in memory is a pair of promises in the C++ standard, and this page derives the layout from them: why every element is a separate heap block, why those blocks form one list, and what that costs when the map sits on a hot path.</p>

<h3 id="sec-hash">Why Each Element Has Its Own Node</h3>
<p>The fastest place to put the elements would be the array itself. That design is called open addressing: hash the key, go to that slot, and if another key already sits there, take another free slot. A lookup then touches one array and nothing else. The standard rules it out with two requirements.</p>
<p>The first is that <strong>a reference to an element stays valid until that element is erased, even if the table grows</strong>. A table has to grow, because a full one has no free slots and a nearly full one has long searches. With open addressing, growing means allocating a bigger array, moving every element to its new slot and freeing the old array. Code that did <code>Order&amp; o = map[id];</code> a moment earlier now holds an address inside the freed array, the same bug as a <a href="#/cpp-containers/invalidation">reference into a vector that grew</a>. The only way to keep the promise is to never move an element, so each one is built in a heap block of its own, a <em>node</em>, and stays there for life. What grows is a separate array of pointers. A rehash replaces that array and redoes the links between the nodes, and no element changes address.</p>
<div class="anim" data-anim="mem-hash-why"></div>
<p>The second requirement is the <strong>bucket interface</strong>. The standard lets you ask which bucket a key belongs to (<code>bucket(k)</code>), how many elements that bucket has (<code>bucket_size(b)</code>), and walk just those elements (<code>begin(b)</code> to <code>end(b)</code>). So the elements of one bucket must exist as a group that can be walked. In open addressing there is no such group: a clashing key goes to some other free slot, mixed in with keys that hash there directly. Nodes linked together by bucket give exactly that group, a scheme called separate chaining.</p>
<p>The price of both promises is one <code>malloc</code> per element and a pointer to follow for each access. The rest of the page is about what libstdc++ does to keep that price down.</p>

<h3 id="sec-buckets">Buckets and Clashes</h3>
<p>Every key gets a bucket, whether or not it clashes with another one: bucket = hash(key) % bucket_count. The hash spreads the keys out, and the remainder turns a 64-bit hash into an index that fits the array. For integers, libstdc++'s <code>std::hash</code> returns the value itself, so with 13 buckets key 2 goes to bucket 2, and key 15 goes there too, because 15 % 13 = 2.</p>
<p>Two different keys in one bucket is a clash, and it is normal. There are far more possible keys than buckets, and even a perfect hash puts some of them together. Both nodes then sit in that bucket's part of the list, and a lookup compares keys until it finds the right one. Clashes don't change the element count, which counts elements and not buckets in use: three nodes in one bucket are 3 elements and 1 used bucket. The two numbers drift far apart in practice. After inserting 1,000,000 random 64-bit keys into 1,056,323 buckets, 646,270 buckets were in use (61%) and the fullest held 9 elements.</p>

<h3 id="sec-handle">The Object Itself: 56 Bytes</h3>
<p>The map object is a fixed-size <a href="#/cpp-containers/sizes">handle</a>, so it can be a local variable on the stack while its nodes and buckets are on the heap. It needs to find the buckets, find the first element, and decide when to grow, and the members in <code>bits/hashtable.h</code> do one of those jobs each (trimmed):</p>
<pre><code>__buckets_ptr    _M_buckets = &amp;_M_single_bucket;   <span class="cm">// array of node-base pointers, offset 0</span>
size_type        _M_bucket_count = 1;               <span class="cm">// offset 8</span>
__node_base      _M_before_begin;                   <span class="cm">// just a next pointer: list head, offset 16</span>
size_type        _M_element_count = 0;              <span class="cm">// offset 24</span>
_RehashPolicy    _M_rehash_policy;                  <span class="cm">// float max load factor + next resize size, 16 B</span>
__node_base_ptr  _M_single_bucket = nullptr;        <span class="cm">// bucket storage while bucket_count is 1</span></code></pre>
<div class="tbl"><table>
<thead><tr><th>Member</th><th>Offset</th><th>Size</th><th>What it holds</th><th>Why it is there</th></tr></thead>
<tbody>
<tr><td>Bucket pointer</td><td>0 B</td><td>8 B</td><td>the address of an array of pointers, one per bucket</td><td>the array's length changes, so it can't be inside the object</td></tr>
<tr><td>Bucket count</td><td>8 B</td><td>8 B</td><td>the length of that array</td><td>every lookup divides by it</td></tr>
<tr><td>Before-begin</td><td>16 B</td><td>8 B</td><td>a fake node that has only a next pointer: the head of the list</td><td>gives the first real node a predecessor (<a href="#/cpp-hash/one-list">below</a>)</td></tr>
<tr><td>Element count</td><td>24 B</td><td>8 B</td><td>the number of elements</td><td>makes <code>size()</code> one load, and decides when to grow</td></tr>
<tr><td>Rehash policy</td><td>32 B</td><td>16 B</td><td>the maximum load factor (a 4 B float, 1.0 by default, and 4 B of padding) and the element count past which the table next grows (8 B)</td><td>the limit is computed once per growth, so an insert only compares two integers</td></tr>
<tr><td>Single bucket</td><td>48 B</td><td>8 B</td><td>one built-in bucket, used while the bucket count is 1</td><td>an empty map has a working bucket array without calling malloc</td></tr>
</tbody>
</table></div>
<p>The last member is worth 8 B in every map because empty maps are common: a class may hold several and fill none of them. Pointing the bucket pointer at a slot inside the object means that <code>find</code> on an empty map needs no "is there an array yet" check, and constructing or destroying one never touches the allocator.</p>

<h3 id="sec-one-list">One List, Not One per Bucket</h3>
<p>The textbook drawing of chaining has a separate list hanging off every bucket. That makes iteration expensive. To visit every element you would scan the whole bucket array, including the empty buckets, so walking 10 elements left in a table of 1,000,000 buckets would read 8 MB of null pointers. libstdc++ instead puts <strong>all nodes in one singly linked list</strong>, with the nodes of one bucket next to each other, and the bucket array only points into it. Iterating the map just follows <code>next</code> pointers, so it costs one step per element however many buckets there are, and <code>begin()</code> is one load.</p>
<div class="anim" data-anim="mem-hash"></div>
<p>The bucket pointers look off by one in that picture. <strong>Each bucket points to the node before its first node.</strong> The reason is erasing. To unlink a node from a singly linked list you have to change the <code>next</code> pointer of its predecessor, and a singly linked list can't go backwards. If bucket 2 pointed at A, the map would have to walk from the head of the list to find the node in front of A. Because it points at C, erasing A is one step: start from bucket 2, which gives C, and set C.next = B. Inserting at the front of a bucket has the same need and gets the same help. A doubly linked list would also solve this, at 8 B more per node and a second pointer to write on every insert and erase.</p>
<p>That leaves one node without a predecessor: the first in the list. It is why <strong>the fake node</strong> exists. <code>_M_before_begin</code> is a <code>next</code> pointer with no element behind it, and it stands in front of the first real node, so every real node has something before it and the insert and erase code needs no special case for the head. Since the fake node lives inside the map object, the bucket of the first element points into the handle itself. That has one visible consequence: when you move an <code>unordered_map</code>, the move constructor has to patch that one bucket to point at the new object.</p>

<h3 id="sec-steps">Insert, Erase and Rehash</h3>
<p>An insert has two cases, and both keep each bucket's nodes together. If the bucket already has nodes, the new one goes right after the bucket's "before" node, which makes it the first of its group and changes no bucket pointer. If the bucket is empty, there is no group to join, so the new node goes to the very front of the list, behind the fake node. That changes what comes before the old first node, so the bucket of <em>that</em> node has to be updated too. Step through it:</p>
<div class="anim" data-anim="mem-hash-steps"></div>
<p>This also explains why the iteration order of an <code>unordered_map</code> looks arbitrary. It is the order of the list, which depends on which buckets were empty at each insert, and a rehash rebuilds it. You can read the structure yourself: <code>m.bucket(k)</code> and <code>m.bucket_size(b)</code> show the grouping, and printing <code>&amp;m[k]</code> before and after <code>m.rehash(29)</code> shows that the element didn't move.</p>

<h3 id="sec-growth">How Many Buckets</h3>
<p>The bucket count comes from <code>_Prime_rehash_policy</code> in <code>bits/hashtable_policy.h</code>. It defaults to a maximum load factor of 1.0, so the table grows when the element count would exceed the bucket count, and it picks primes from a table, roughly doubling: printing <code>bucket_count()</code> while inserting gave 1 (empty), then 13, 29, 59, 127, 257, 541, 1109, 2357, 5087 as elements were added. A prime count makes <code>hash % count</code> use every bit of a poor hash (an identity hash on keys that are all multiples of 8 would leave 7 of every 8 buckets empty with a power-of-two count). The cost is that the modulo is a real 64-bit <code>div</code> on every lookup. Since GCC 12, libstdc++ also has a small-size shortcut: for slow hashes, a table with at most 20 elements (<code>__small_size_threshold</code>) is searched by walking the list and comparing keys, without hashing at all.</p>
<p>A rehash needs every element's bucket again, which means its hash again. That is free for an integer and slow for a long string, so libstdc++ decides per key type whether to <strong>store the hash in the node</strong>. <code>__cache_default</code> in <code>hashtable.h</code> adds a <code>size_t</code> to each node unless the hash is marked fast (<code>__is_fast_hash</code>, true by default) and <code>noexcept</code>. <code>std::hash&lt;std::string&gt;</code> is marked slow, so string nodes carry their hash. A rehash then only divides, and a chain walk compares the stored hashes first and calls <code>memcmp</code> only when they match. A node with a 64-bit integer key has no such field.</p>

<h3 id="sec-alloc">What Allocates, and When</h3>
<p>The layout decides the allocations. There are two kinds of heap block, nodes and bucket arrays, so every allocation is one or the other. These were logged by replacing <code>operator new</code>, for an <code>unordered_map&lt;uint64_t, uint64_t&gt;</code>, whose node is 24 B: the next pointer, the key and the value.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Node allocations</th><th>Bucket array allocations</th><th>Why</th></tr></thead>
<tbody>
<tr><td>Create an empty map</td><td>none</td><td>none</td><td>the built-in single bucket is enough</td></tr>
<tr><td>First insert, no <code>reserve</code></td><td>1 of 24 B</td><td>1 of 104 B</td><td>the smallest real array is 13 buckets × 8 B</td></tr>
<tr><td><code>reserve(1'000'000)</code></td><td>none</td><td>1 of 8,450,584 B</td><td>1,056,323 buckets × 8 B, the next prime in the library's table</td></tr>
<tr><td>Insert a new key, even after <code>reserve</code></td><td>1 of 24 B</td><td>none</td><td><code>reserve</code> sizes the array and can't know the elements</td></tr>
<tr><td>The 14th insert, no <code>reserve</code></td><td>1 of 24 B</td><td>1 of 232 B</td><td>14 elements would exceed 13 buckets × 1.0, so 13 grows to 29</td></tr>
<tr><td><code>map[key]</code> for a key that exists</td><td>none</td><td>none</td><td>it only looks the key up</td></tr>
<tr><td><code>emplace(key, v)</code> for a key that exists</td><td>1 of 24 B, freed again</td><td>none</td><td>it builds the node first to have a key to compare</td></tr>
</tbody>
</table></div>
<p>Three rows deserve a second look. <code>map[key]</code> <em>inserts</em> when the key is missing, so a loop that only meant to read can allocate. Use <code>find</code> to read. <code>emplace</code> on a key that exists pays a <code>malloc</code> and a <code>free</code> for nothing, which <code>try_emplace</code> avoids by looking the key up first.</p>
<p>And <code>reserve</code> does real work at the moment you call it. The buckets must start as null, so the map runs <code>memset</code> over the whole array. Those pages came fresh from the kernel, so writing them makes each one <a href="#/demand-paging/first-touch">fault</a>: 2,064 minor faults for the 8,450,584 B, which is every one of its 4 KiB pages. No node exists yet, so the nodes' pages still fault later, as the inserts reach them.</p>
<p>Going past the maximum load factor is the expensive case. The map allocates and zeroes a bigger bucket array, walks the list to relink every node, and frees the old array. All of it happens inside the one insert that crossed the limit, so that insert is O(n) while its neighbors are O(1). Timing each insert of 1,000,000 random keys on a Core i7-8565U under WSL2 (one run, pinned to one core, no <code>reserve</code>) shows the spikes:</p>
<div class="tbl"><table>
<thead><tr><th>Insert that triggers the rehash</th><th>Buckets before</th><th>Buckets after</th><th>Time of that one insert</th></tr></thead>
<tbody>
<tr><td>the median insert, no rehash</td><td>same</td><td>same</td><td>0.2 µs</td></tr>
<tr><td>number 5,088</td><td>5,087 buckets</td><td>10,273 buckets</td><td>124 µs</td></tr>
<tr><td>number 85,230</td><td>85,229 buckets</td><td>172,933 buckets</td><td>1,843 µs</td></tr>
<tr><td>number 712,698</td><td>712,697 buckets</td><td>1,447,153 buckets</td><td>66,848 µs</td></tr>
</tbody>
</table></div>
<p>The last one is 67 ms, because relinking visits 712,697 nodes scattered over the heap and most of them miss the cache. Averaged over all inserts the cost is small, which is what "amortized O(1)" means, and the average says nothing about the one caller who waits 67 ms.</p>

<h3 id="sec-source">Where malloc Gets the Memory</h3>
<p>The map never talks to the kernel. It calls <code>operator new</code>, which calls <code>malloc</code>, and glibc decides where the bytes come from, by size. The two kinds of block fall on opposite sides of that decision.</p>
<div class="anim" data-anim="mem-hash-malloc"></div>
<p>A node is small, so <code>malloc</code> serves it from memory it already holds: a freed chunk of the same size, or the next bytes of the <a href="#/cpp-heap-growth/top">top chunk</a>. When the top chunk runs out, it extends the heap with <code>brk</code>. A request of about 128 KiB or more goes to <code>mmap</code> by default, and gets its own region that returns to the kernel when freed (glibc can <a href="#/cpp-heap-growth/mmap">raise that threshold</a> while the program runs). So the 8 MB bucket array comes from <code>mmap</code>, and a trace of the system calls shows one <code>mmap</code> call for the <code>reserve</code>. The 1,000,000 inserts after it make 236 <code>brk</code> calls of 132 KiB each, about one <code>brk</code> per 4,200 inserts.</p>
<p>Most <code>malloc</code> calls therefore make no system call and take tens of nanoseconds. The slow ones are the few that do, plus the page faults when a new page is first written. That is the shape that hurts a latency-sensitive program: a good median with a long tail, <a href="#/cpp-heap-growth/hotpath">measured here</a>.</p>

<h3 id="sec-lookup">What a Lookup Costs</h3>
<p>The generated <code>find</code> for <code>unordered_map&lt;uint64_t, uint64_t&gt;</code> shows the whole path (trimmed):</p>
<pre><code>ufind:  mov   r9, QWORD PTR 8[rdi]        <span class="cm">// bucket count</span>
        mov   rax, rsi                    <span class="cm">// hash(k) = k</span>
        xor   edx, edx
        div   r9                          <span class="cm">// rdx = k % bucket_count</span>
        mov   rax, QWORD PTR [rdi]        <span class="cm">// _M_buckets</span>
        mov   rdi, QWORD PTR [rax+rdx*8]  <span class="cm">// load 1: the bucket slot = predecessor node</span>
        test  rdi, rdi
        je    .L25                        <span class="cm">// empty bucket: not found</span>
        mov   rax, QWORD PTR [rdi]        <span class="cm">// load 2: predecessor-&gt;_M_nxt = first node</span>
        mov   r8, QWORD PTR 8[rax]        <span class="cm">// load 3: the first node's key</span>
        cmp   r8, rsi
        je    .L19                        <span class="cm">// hit: the value is at node + 16</span>
.L32:   mov   rcx, QWORD PTR [rax]        <span class="cm">// next node in the chain</span>
        ...
        div   r9                          <span class="cm">// no cached hash: recompute its bucket to see if the chain left ours</span></code></pre>
<p>On a table much larger than the last-level cache, the three numbered loads are three dependent cache misses, each needing the address from the one before: the bucket slot, the predecessor node (which is the last node of some other bucket), and the node itself. In front of them sits the <code>div</code>, which Agner Fog's tables list at 35 to 88 cycles of latency for <code>DIV r64</code> on Skylake and 10 to 18 cycles on Zen 4. Each extra node in a collision chain adds another miss and, for uncached hashes, another <code>div</code>. Open-addressing tables (<code>absl::flat_hash_map</code>, <code>boost::unordered_flat_map</code>) store the elements in one array with a power-of-two size, so a lookup is a mask instead of a <code>div</code> and usually two misses (a control byte group and the slot), but a rehash moves elements, so they can't keep the standard's reference stability.</p>

<h3 id="sec-variants">Sets and Multimaps</h3>
<p>The other three unordered containers are the same <code>_Hashtable</code> class with a different element, so everything above applies to them, including the 56 B handle. <code>unordered_set&lt;K&gt;</code> stores the key alone, which makes the node for an 8 B key 16 B instead of 24 B. Both are 32 B malloc chunks, so the set saves no heap. <code>unordered_multimap</code> and <code>unordered_multiset</code> allow equal keys, and the one-list design pays off again: equal keys always share a bucket, and the insert links a new node next to its equals, so <code>equal_range(k)</code> is simply a stretch of the list.</p>

<h3 id="sec-hotpath">Why This Matters on a Hot Path</h3>
<p>Take a market data feed. Up to 1,000,000 orders are live at once, and every message (add, execute, cancel) names an order by a 64-bit ID that has to be looked up. The obvious fast structure, an array indexed by the ID, doesn't work, because the IDs are spread out over a 64-bit range and the array would be mostly empty and far too large. A hash map is the natural simple answer, and <code>unordered_map&lt;uint64_t, Order&gt;</code> is correct on the first try.</p>
<p>Its problem is where the time goes. Every "add order" message inserts a new key, so it calls <code>malloc</code> for a node, and every completed order calls <code>free</code>. Calling <code>reserve(1'000'000)</code> at startup removes the rehashes, and with them the spikes of milliseconds in the table above. It doesn't remove the <code>malloc</code> per insert, because that one comes from the promise this page started with: the element must have its own block so that it never moves. So <code>unordered_map</code> still allocates on the hot path, and now and then one of those calls runs into a <code>brk</code> or a page fault.</p>
<p>The way out starts from asking whether the feed handler needs that promise. If nothing holds a reference across a growth, or the table never grows because its maximum size is known, the reason for separate nodes is gone.</p>

<h3 id="sec-no-malloc">A Table Without malloc</h3>
<p>The replacement puts the elements in the array itself, which is the open addressing that this page began with. The array is allocated once, with room for about twice the 1,000,000 orders, so it never grows and no element ever has to move to a new array. A lookup starts at the slot that the hash gives and tries the next ones until it finds the ID or an empty slot. The price and quantity are in the slot next to the ID, so most lookups take one cache miss, and an insert writes into a slot that already exists. The difficult part is deleting, because an emptied slot could end another order's search too early. <a href="#/hot-table">An Order Table with Open Addressing</a> builds this table step by step.</p>

<p class="refs">References: libstdc++ 15 headers <code>bits/hashtable.h</code> (<code>_M_insert_bucket_begin</code>, <code>_M_remove_bucket_begin</code>), <code>bits/hashtable_policy.h</code> · layouts, allocations, timings and assembly checked with GCC 15.2 (<code>-O2</code>, x86-64) and glibc 2.43 on Ubuntu · Agner Fog, Instruction Tables (Skylake and Zen 4 <code>DIV r64</code>) · ISO C++ [unord.req] (references survive a rehash, bucket interface)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>Five order IDs go into an empty <code>std::unordered_map&lt;uint64_t, Order&gt;</code>. Draw the list and say where each used bucket points. Then erase ID 40 and say what changes.</p><p>Given:</p><ul><li>IDs, in insertion order: 27, 40, 5, 18, 31</li><li>The bucket count is 13 for all five inserts</li><li><code>std::hash&lt;uint64_t&gt;</code> returns the key itself</li><li>A node for an empty bucket goes to the front of the whole list</li><li>A node for a used bucket goes right after the node that bucket points to</li><li>Each bucket points to the node before its first node</li></ul>`,
        a: `<ol class="steps">
<li><strong>Find the buckets.</strong> Take each ID modulo 13. 27 and 40 both give 1, 5 and 31 both give 5, and 18 gives 5 as well. So two buckets are used, and the map has 5 elements.</li>
<li><strong>Insert 27.</strong> Bucket 1 is empty, so 27 goes to the front, and bucket 1 points to the fake node. The list is fake, 27.</li>
<li><strong>Insert 40.</strong> Bucket 1 is used and points to the fake node, so 40 goes right after the fake node. The list is fake, 40, 27, and no bucket changes.</li>
<li><strong>Insert 5.</strong> Bucket 5 is empty, so 5 goes to the front and bucket 5 points to the fake node. Node 40 used to be first, and node 5 is now in front of it, so bucket 1 must be changed to point to node 5. The list is fake, 5, 40, 27.</li>
<li><strong>Insert 18, then 31.</strong> Bucket 5 points to the fake node, so each goes right after it. The list is <strong>fake, 31, 18, 5, 40, 27</strong>. Bucket 5 points to the <strong>fake node</strong>. Bucket 1 still points to <strong>node 5</strong>, because node 5 is still the one in front of bucket 1's group.</li>
<li><strong>Erase 40.</strong> Bucket 1 gives node 5, the predecessor of 40. Set the next pointer of node 5 to node 27 and free node 40. Bucket 1 still has an element and node 5 is still in front of it, so no bucket pointer changes. One pointer write did the whole erase.</li>
</ol>`
      },
      {
        q: `<p>A reuse-distance study counts accesses per cache line in a <code>std::unordered_map&lt;uint64_t, uint64_t&gt;</code> and ends up with 3,000,000 distinct lines. In libstdc++ terms, how much heap does the map take, and how does that compare with an <code>absl::flat_hash_map</code> holding the same pairs?</p><p>Given:</p><ul><li>3,000,000 elements, each a 16 B key-value pair</li><li>libstdc++ node: an 8 B <code>next</code> pointer plus the 16 B pair, no cached hash for integer keys</li><li>glibc chunk for a request of n B: n + 8 B header, rounded up to a multiple of 16 B</li><li>Assume the bucket count equals the element count, 8 B per bucket</li><li>Flat map capacity: 2<sup>k</sup> − 1 slots for the smallest k with capacity × 7/8 ≥ the element count</li><li>Flat map storage: each 16 B pair in its slot plus 1 B of control data per slot, in one allocation (ignore its few extra control bytes)</li></ul>`,
        a: `<ol class="steps"><li><strong>Node chunk.</strong> Each node is its own allocation, so each pays the header and the rounding.<div class="math chain"><span>\\(\\displaystyle c = 8\\ \\text{B} + 16\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div>32 B is already a multiple of 16 B.</li><li><strong>unordered_map total.</strong> Nodes plus the bucket array.<div class="math chain"><span>\\(\\displaystyle N = 3{,}000{,}000\\ \\text{nodes} \\times \\frac{32\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = 96{,}000{,}000\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle K = 3{,}000{,}000\\ \\text{buckets} \\times \\frac{8\\ \\text{B}}{1\\ \\text{bucket}} \\)</span><span>\\(\\displaystyle = 24{,}000{,}000\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle M_u = 96{,}000{,}000\\ \\text{B} + 24{,}000{,}000\\ \\text{B} \\)</span><span>\\(\\displaystyle = 120{,}000{,}000\\ \\text{B} \\)</span></div>That is about 114.4 MiB in 3,000,001 separate allocations.</li><li><strong>Flat map capacity.</strong> Try k = 21 first.<div class="math chain"><span>\\(\\displaystyle (2^{21} - 1)\\ \\text{slots} \\times \\frac{7}{8} = 2{,}097{,}151\\ \\text{slots} \\times \\frac{7}{8} \\)</span><span>\\(\\displaystyle \\approx 1{,}835{,}007\\ \\text{slots} \\lt 3{,}000{,}000 \\)</span></div>That is too small, so try k = 22.<div class="math chain"><span>\\(\\displaystyle (2^{22} - 1)\\ \\text{slots} \\times \\frac{7}{8} = 4{,}194{,}303\\ \\text{slots} \\times \\frac{7}{8} \\)</span><span>\\(\\displaystyle \\approx 3{,}670{,}015\\ \\text{slots} \\ge 3{,}000{,}000 \\)</span></div>The capacity is 4,194,303 slots.</li><li><strong>Flat map total.</strong> One array of slots and control bytes.<div class="math chain"><span>\\(\\displaystyle M_f = 4{,}194{,}303\\ \\text{slots} \\times \\frac{16\\ \\text{B} + 1\\ \\text{B}}{1\\ \\text{slot}} \\)</span><span>\\(\\displaystyle = 71{,}303{,}151\\ \\text{B} \\)</span></div></li><li><strong>Compare.</strong> The node-based map needs more memory and many more allocations.<div class="math chain"><span>\\(\\displaystyle \\frac{M_u}{M_f} = \\frac{120{,}000{,}000\\ \\text{B}}{71{,}303{,}151\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1.68} \\)</span></div>The memory ratio understates the gap: each <code>unordered_map</code> lookup chases three dependent pointers (bucket slot, predecessor node, node) after a 64-bit <code>div</code>, while the flat map masks the hash and reads one control group and one slot.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A model keeps its statistics in <code>std::unordered_map&lt;std::string, uint64_t&gt; stats</code> and bumps a counter with <code>stats["core3.l2.prefetch.late"]++;</code> about 4 times per simulated instruction. Profiling shows the run spending a large share of its time in <code>malloc</code>, <code>free</code>, the string hash and <code>memcmp</code>. Built with Clang and libc++ instead of GCC and libstdc++, the same run is noticeably faster. libstdc++ stores up to 15 chars inside a <code>std::string</code> and libc++ up to 22. Explain both observations, and fix the code.</p>`,
        a: `<p><strong>Why it allocates.</strong> <code>operator[]</code> takes a <code>std::string</code> key, so each bump first builds a temporary string from the literal. The name "core3.l2.prefetch.late" is 22 chars. That is more than libstdc++'s 15-char local buffer, so the temporary's constructor calls <code>malloc</code> for 23 B and its destructor calls <code>free</code>, 4 times per simulated instruction.</p>
<p><strong>Why the lookup itself is slow.</strong> After building the key, the map hashes all 22 B (<code>std::hash&lt;std::string&gt;</code> is marked slow, which is also why the nodes cache their hash), divides the hash by a prime bucket count with a 64-bit <code>div</code>, loads the bucket slot, follows the predecessor's next pointer to the node, compares the cached hash and then <code>memcmp</code>s the 22 chars. That is a chain of dependent loads and a long-latency division for what should be one add.</p>
<p><strong>Why libc++ is faster.</strong> libc++'s short-string buffer holds exactly 22 chars, so the temporary needs no heap allocation, and the <code>malloc</code>/<code>free</code> pair disappears. The hash, division and pointer chasing remain, which is why it is faster but still slow.</p>
<p><strong>Fix.</strong> Look each counter up once at setup and keep a reference: <code>uint64_t&amp; late = stats["core3.l2.prefetch.late"];</code>. References to <code>unordered_map</code> elements stay valid across rehashes, because a rehash only rebuilds the bucket array and the nodes never move. The hot path becomes <code>++late</code>, one add to memory that stays in L1. Better still, give each counter an integer ID into a <code>std::vector&lt;uint64_t&gt;</code> and keep the names only for printing, so the counters are packed into a few cache lines.</p>`
      },
      {
        q: `<p>Estimate the latency of one <code>find</code> on a large, cold <code>std::unordered_map&lt;uint64_t, Order*&gt;</code>, explaining each memory access it makes. Then estimate it for an open-addressing table with power-of-two capacity.</p><p>Given:</p><ul><li>2,000,000 entries, far larger than the last-level cache, keys spread randomly over the table</li><li>CPU: Skylake-SP server core at 3.0 GHz</li><li><code>DIV r64</code> latency: 40 cycles for these operands</li><li>Each load to a cache line not touched recently misses to DRAM at 90 ns</li><li>The map handle is in L1, the key is in the bucket's first node, and each node's fields share one cache line</li><li>Open-addressing table: hash, mask, one load of a 16 B control group, one load of the slot, both cold and on different lines, and the two loads can't overlap (the slot index comes from the control group)</li></ul>`,
        a: `<ol class="steps"><li><strong>Bucket index.</strong> libstdc++ uses a prime bucket count, so the bucket is <code>hash % count</code>, and <code>std::hash&lt;uint64_t&gt;</code> is the identity, so the first step is a 64-bit <code>div</code>.<div class="math chain"><span>\\(\\displaystyle t_{div} = 40\\ \\text{cycles} \\times \\frac{1\\ \\text{ns}}{3.0\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\frac{40}{3}\\ \\text{ns} \\)</span></div></li><li><strong>Dependent misses.</strong> The bucket slot (an address computed from the remainder) is miss 1. It holds a pointer to the node <em>before</em> the bucket's first node, so reading that node's next pointer is miss 2. Reading the first node's key is miss 3, and the value is on the same line. Each address comes from the previous load, so they serialize.<div class="math chain"><span>\\(\\displaystyle t_{mem} = 3\\ \\text{misses} \\times \\frac{90\\ \\text{ns}}{1\\ \\text{miss}} \\)</span><span>\\(\\displaystyle = 270\\ \\text{ns} \\)</span></div></li><li><strong>Total for unordered_map.</strong><div class="math chain"><span>\\(\\displaystyle t_u = \\frac{40}{3}\\ \\text{ns} + 270\\ \\text{ns} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{283}\\ \\textbf{ns} \\)</span></div></li><li><strong>Open addressing.</strong> The mask is one cycle, then two dependent misses.<div class="math chain"><span>\\(\\displaystyle t_f = 2\\ \\text{misses} \\times \\frac{90\\ \\text{ns}}{1\\ \\text{miss}} \\)</span><span>\\(\\displaystyle = \\mathbf{180}\\ \\textbf{ns} \\)</span></div></li><li><strong>What it means.</strong> The flat table saves one DRAM miss and the division, about 103 ns per cold lookup. If the bucket's first node isn't the match, <code>unordered_map</code> adds another miss and another <code>div</code> per chain step (it has no cached hash for integers, so it recomputes each node's bucket to detect the chain's end). In a latency-critical path, the larger win is making the table small enough to stay in cache, for example by mapping order IDs to dense indices.</li></ol>`
      }
    ]
  }
}
]);
