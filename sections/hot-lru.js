/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   An LRU Cache Without Malloc: the order table plus the node array.
   Code checked with GCC 15.2 on x86-64 Linux. Drawings are in js/hotpath.js.
   Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-lru",
  region: "hotds",
  title: "An LRU Cache Without Malloc",
  sections: [
    { id: "problem", label: "The Problem: Recently Used Instruments" },
    { id: "two", label: "One Structure Is Not Enough" },
    { id: "simple", label: "The Simple Version: Two Containers" },
    { id: "wrong", label: "What Is Wrong with It" },
    { id: "nodes", label: "The List: Nodes from One Array" },
    { id: "table", label: "The Table: From Symbol to Node Index" },
    { id: "moves", label: "Entries Move, Nodes Don't" },
    { id: "hit", label: "A Hit" },
    { id: "evict", label: "A Full Cache: Evict and Insert" },
    { id: "final", label: "The Final Design" },
    { id: "clock", label: "When Every Hit Writes: CLOCK" },
    { id: "interview", label: "In an Interview" }
  ],
  body: String.raw`
<p>This is the classic interview design question, asked with a constraint: no allocation after startup. With the <a href="#/hot-method">node array</a> and the <a href="#/hot-table">order table</a> already built, almost all the work is done. What is left is to see why both are needed and how they stay in agreement.</p>

<h3 id="sec-problem">The Problem: Recently Used Instruments</h3>
<p>First the words. An <strong>instrument</strong> is something you can trade, such as Apple's stock. Its <strong>symbol</strong> is its short name, AAPL. Its <strong>instrument data</strong> is what you must know before sending an order for it: the tick size (the smallest price step), the lot size (the smallest quantity), which venue it trades on, and so on.</p>
<p>The full instrument data is large and slow to reach, maybe in another process or on disk. But at any time most activity is in a few thousand instruments. So keep those few thousand in memory, and look them up by symbol. When a new one is needed and there is no room, remove the one that was <strong>used longest ago</strong>, since it is the least likely to be needed soon.</p>
<p>That is a small cache in software. In hardware terms it is fully associative, because any instrument can be in any entry, and it uses true LRU replacement. Real hardware rarely builds that combination for more than a few dozen entries, because it would have to compare all tags at once and update a full order on every access. Software compares one tag at a time, so it needs a better way to find an entry, and a better way to keep the order.</p>

<h3 id="sec-two">One Structure Is Not Enough</h3>
<p>There are two questions to answer, and both have to be O(1):</p>
<ul>
<li><strong>Is this symbol in the cache, and where?</strong> That is a hash table. But a hash table puts its elements in an order that has nothing to do with time, so finding the oldest would mean scanning all of it.</li>
<li><strong>Which one was used longest ago?</strong> That is a list in order of use, the same "most recent at the front" list as in <a href="#/hot-method/simple">the list of open orders</a>. But finding a symbol in a list means walking it.</li>
</ul>
<p>Each structure is good at exactly what the other can't do. So use both on the same elements, with the table telling us where in the list an element is.</p>

<h3 id="sec-simple">The Simple Version: Two Containers</h3>
<p>Keep a <code>std::list</code> of (symbol, data) pairs, most recently used at the front, and an <code>unordered_map</code> from a symbol to its list node:</p>
<pre><code>std::list&lt;std::pair&lt;uint64_t, Instrument&gt;&gt; order;
std::unordered_map&lt;uint64_t, decltype(order)::iterator&gt; where;</code></pre>
<p>A hit finds the node through the map and moves it to the front. An insert into a full cache takes the last node, erases its symbol from the map, and removes it. The list has to be <em>doubly</em> linked, because a hit takes its node out of the middle, and unlinking needs the node before it.</p>

<h3 id="sec-wrong">What Is Wrong with It</h3>
<p>Each new instrument costs two calls to <code>malloc</code>, one for the list node and one for the map's node, and each eviction costs two calls to <code>free</code>. Once the cache is full, every miss does both. The sizes never change, and the number of elements never changes, and still the program keeps giving memory back and asking for the same amount again.</p>
<p>A hit doesn't allocate, but it is slow for its own reason. It goes from the bucket array to a map node to a list node, each at an unrelated address, and then to the two neighbors in the list.</p>

<h3 id="sec-nodes">The List: Nodes from One Array</h3>
<p>There is nothing wrong with the list as an idea. It gives us both operations we need, unlink and insert at the front, in a few writes. What allocates is only the source of its nodes, and that is the problem <a href="#/hot-method/array">the node array</a> solved. A cache has a maximum size by definition. So allocate all the nodes at startup in one array, link them with 32-bit indices, and use node 0 as the sentinel. The sentinel's <code>next</code> is the most recently used instrument, and its <code>prev</code> is the next one to evict.</p>

<h3 id="sec-table">The Table: From Symbol to Node Index</h3>
<p>The map becomes the <a href="#/hot-table">order table</a>: open addressing, linear probing, twice as many slots as elements. Two things change.</p>
<p><strong>The key is a symbol.</strong> A general string would need a slow hash and a <code>memcmp</code> for every probe. But stock symbols are at most 8 characters, and market data feeds already send them in a fixed field of 8 bytes, padded with spaces. Copy those 8 bytes into a <code>uint64_t</code>, and a symbol is an integer: one multiply to hash it, and one compare to check it. No symbol packs to 0, so 0 can still mean an empty slot. Longer names, such as those of options, need a wider key or the exchange's own numeric ID.</p>
<p><strong>The value is a node index.</strong> The order table kept the data in the slot because every message needed it right away. Here the data is bigger, 48 B, and the node has to exist anyway for its links. So the slot holds the key and the 4 B index, and the data is in the node, next to the links that every hit has to read and write.</p>
<div class="anim" data-anim="hp-lru"></div>

<h3 id="sec-moves">Entries Move, Nodes Don't</h3>
<p>Now the two structures point at each other, so check that nothing can break a reference. Backward-shift deletion moves entries around in the table. Each entry is a pair, and it moves as a whole, so its node index moves with it and still names the right node. The nodes themselves never move. So a reference from the table to a node is always valid.</p>
<p>The other direction is different. When the list picks a node to evict, its entry in the table has to go too, and the node needs a way to find it. It can't remember the slot number, since any deletion might have moved the entry in the meantime. So the node stores its <strong>key</strong>, and the eviction looks the key up like anybody else. It is the same reasoning as before: refer to an element by something that doesn't change.</p>

<h3 id="sec-hit">A Hit</h3>
<p>A hit is one table search, then an unlink and an insert at the front. The search ends at a node index, and from there on the table is not involved.</p>
<div class="anim" data-anim="hp-lru-hit"></div>

<h3 id="sec-evict">A Full Cache: Evict and Insert</h3>
<p>When the cache is full, one instrument leaves for each one that comes in. So the node that becomes free is the node we need. Take the tail, erase its key from the table, write the new key and data into the same node, and link it in at the front. No free list is needed, because the number of nodes in use never changes again. Before that, while the cache is still filling up, a counter hands out nodes that have never been used.</p>
<div class="anim" data-anim="hp-lru-evict"></div>
<p>The last step deserves attention. The failed lookup at the start already found an empty slot for the new key, and it is tempting to keep it. But the erase in between may have moved entries, or emptied a slot earlier in the same run. Then the saved slot would be behind an empty one, where no lookup can reach it. So search again after the erase.</p>

<h3 id="sec-final">The Final Design</h3>
<pre><code>struct Instrument { int64_t tick; uint32_t lot, venue; char name[32]; };   <span class="cm">// 48 B</span>
struct alignas(64) Node { uint64_t key; uint32_t next, prev; Instrument data; };
struct Entry { uint64_t key; uint32_t node; };                             <span class="cm">// key 0 = empty</span>
static_assert(sizeof(Node) == 64 &amp;&amp; sizeof(Entry) == 16);

template &lt;uint32_t BITS&gt;
class LruCache {
  static constexpr uint32_t CAP = 1u &lt;&lt; (BITS - 1), M = (1u &lt;&lt; BITS) - 1;
  std::vector&lt;Entry&gt; t;               <span class="cm">// twice as many slots as nodes</span>
  std::vector&lt;Node&gt;  n;               <span class="cm">// n[0] is the sentinel</span>
  uint32_t used = 0;

  static uint32_t home(uint64_t k) { return k * 0x9E3779B97F4A7C15u &gt;&gt; (64 - BITS); }
  uint32_t find(uint64_t k) const {   <span class="cm">// k's slot, or the empty slot where it would go</span>
    uint32_t i = home(k);
    while (t[i].key &amp;&amp; t[i].key != k) i = (i + 1) &amp; M;
    return i;
  }
  void erase(uint32_t hole) {         <span class="cm">// backward shift</span>
    for (uint32_t i = (hole + 1) &amp; M; t[i].key; i = (i + 1) &amp; M)
      if (((i - home(t[i].key)) &amp; M) &gt;= ((i - hole) &amp; M)) { t[hole] = t[i]; hole = i; }
    t[hole].key = 0;
  }
  void unlink(uint32_t x) { n[n[x].prev].next = n[x].next; n[n[x].next].prev = n[x].prev; }
  void link_front(uint32_t x) {
    uint32_t f = n[0].next;
    n[x].next = f;  n[x].prev = 0;  n[f].prev = x;  n[0].next = x;
  }
 public:
  LruCache() : t(M + 1), n(CAP + 1) {}

  const Instrument* get(uint64_t k) {
    const Entry&amp; e = t[find(k)];
    if (!e.key) return nullptr;
    unlink(e.node);  link_front(e.node);
    return &amp;n[e.node].data;
  }
  void put(uint64_t k, const Instrument&amp; d) {   <span class="cm">// after get(k) missed</span>
    uint32_t x;
    if (used &lt; CAP) x = ++used;                 <span class="cm">// still filling up</span>
    else { x = n[0].prev;  unlink(x);  erase(find(n[x].key)); }
    n[x].key = k;  n[x].data = d;  link_front(x);
    t[find(k)] = {k, x};                        <span class="cm">// search again: erase moved entries</span>
  }
};</code></pre>
<p>For the last 4,096 instruments, use an <code>LruCache&lt;13&gt;</code>: 8,192 slots of 16 B are 128 KiB, and 4,097 nodes of 64 B are just over 256 KiB. Both together fit in a 1 MiB L2 cache, so a hit is usually a few L2 hits. This is a different situation from the order table, where the table alone was 32 MiB. A node is exactly one cache line, so the key, the links and the data arrive together.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Table work</th><th>List work</th><th>Cost</th><th>Allocations</th></tr></thead>
<tbody>
<tr><td><code>get</code>, hit</td><td>1 search</td><td>unlink, link at the front</td><td>O(1) expected</td><td>none</td></tr>
<tr><td><code>get</code>, miss</td><td>1 search, ends at an empty slot</td><td>none</td><td>O(1) expected</td><td>none</td></tr>
<tr><td><code>put</code>, cache not full</td><td>1 search, 1 write</td><td>link at the front</td><td>O(1) expected</td><td>none</td></tr>
<tr><td><code>put</code>, cache full</td><td>2 searches, 1 erase, 1 write</td><td>unlink the tail, link at the front</td><td>O(1) expected</td><td>none</td></tr>
</tbody>
</table></div>
<p>What we gave up:</p>
<ul>
<li>The capacity is fixed, although for a cache that is hardly a loss.</li>
<li>The pointer that <code>get</code> returns is good only until a <code>put</code> evicts that instrument and reuses its node. Use it right away, or copy the data.</li>
<li>Keys are limited to 8 bytes.</li>
<li>It is for one thread, because even a lookup writes.</li>
</ul>

<h3 id="sec-clock">When Every Hit Writes: CLOCK</h3>
<p>That last point is the real weakness of true LRU. A hit only wants to read, but it has to record that it happened, and here that takes six writes in up to five cache lines. On one thread, with everything in L2, that is cheap. When several threads share the cache, every hit takes those lines away from the other cores, and the front of the list becomes a place where all of them meet.</p>
<p>CLOCK asks how much of the order we really need. Instead of a list, each node gets one bit, and a hit sets it to 1. If it is already 1, the hit writes nothing. To evict, a hand sweeps over the node array: a node with its bit set gets a second chance, so the bit is cleared and the hand moves on, and the first node whose bit is already 0 is evicted.</p>
<p>The price is precision. CLOCK knows that a node was used since the hand last passed it and not when, so it evicts <em>an</em> old instrument and not always the oldest. One eviction may also have to sweep over many nodes. For a cache that is usually a good deal, and operating systems choose which page to evict in <a href="#/page-replacement/eviction">a similar way</a>. Hardware caches make the same trade when they use <a href="#/cache-replacement">approximations of LRU</a>.</p>

<h3 id="sec-interview">In an Interview</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "I need a lookup by symbol and an order of use, and no single structure gives both in O(1). So it's a hash table plus a doubly linked list: a hit unlinks its node from the middle and moves it to the front, and I evict from the back. With std containers each insert mallocs two nodes and each eviction frees two. But a cache has a fixed size, so I allocate one array of nodes at startup, link them by 32-bit index with a sentinel, and use an open-addressing table from symbol to node index. Eight-character symbols pack into a 64-bit integer. Deleting from the table shifts entries, but nodes never move, so the indices stay right, and each node keeps its key so that eviction can find its entry. To evict, I take the tail, erase its key, and reuse the same node for the new one. The downside is that every hit writes to the list. If that hurts, CLOCK sets one bit per hit and gives an approximate order."</div>

<p class="refs">References: Hennessy and Patterson, Computer Architecture: A Quantitative Approach, 6th edition, appendix B (associativity and LRU replacement) · Corbató, A Paging Experiment with the Multics System, 1968 (the CLOCK algorithm) · NASDAQ TotalView-ITCH 5.0 specification (8-byte stock symbols, padded with spaces) · the code was tested against a <code>std::list</code> model with 1,000,000 random lookups and 428,473 evictions, GCC 15.2, <code>-std=c++20 -O2</code> and again with AddressSanitizer</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>An options desk caches contract data with LRU replacement. Compare the memory of the fixed-array design with the simple version made of <code>std::list</code> and <code>std::unordered_map</code>, and say which of them fits in the L2 cache.</p><p>Given:</p><ul><li>At most 6,000 contracts, each with an 8 B key and 112 B of data</li><li>Array design, nodes: key, two 4 B links and the data, plus one node for the sentinel</li><li>Array design, table: 16 B slots, and the number of slots is the smallest power of two that is at least twice the number of contracts</li><li>Simple version, list node: two 8 B pointers, the key and the data</li><li>Simple version, map node: an 8 B next pointer, the key, and an 8 B list iterator</li><li>Simple version, buckets: 8 B each, and assume as many buckets as contracts. Ignore the chunk header of the bucket array</li><li>glibc chunk for a request of n B: n + 8 B, rounded up to a multiple of 16 B</li><li>CPU: AMD Zen 4, 1 MiB of L2 per core</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Array design, nodes.</strong>The size of one node, then all of them.<div class="math chain"><span>\(\displaystyle s = 8\ \text{B} + 2 \times 4\ \text{B} + 112\ \text{B} \)</span><span>\(\displaystyle = 128\ \text{B} \)</span></div><div class="math chain"><span>\(\displaystyle N = (6{,}000 + 1)\ \text{nodes} \times \frac{128\ \text{B}}{1\ \text{node}} \)</span><span>\(\displaystyle = 768{,}128\ \text{B} \)</span></div>A node is exactly two cache lines.</li>
<li><strong>Array design, table.</strong> Twice 6,000 is 12,000, and the next power of two is 16,384.<div class="math chain"><span>\(\displaystyle T = 16{,}384\ \text{slots} \times \frac{16\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = 262{,}144\ \text{B} \)</span></div></li>
<li><strong>Array design, total.</strong><div class="math chain"><span>\(\displaystyle M_{array} = 768{,}128\ \text{B} + 262{,}144\ \text{B} \)</span><span>\(\displaystyle = \mathbf{1{,}030{,}272}\ \textbf{B} \)</span></div></li>
<li><strong>Simple version, chunks.</strong> A list node is 16 B + 8 B + 112 B = 136 B, and with the 8 B header 144 B, a multiple of 16 B. A map node is 8 B + 8 B + 8 B = 24 B, and with the header 32 B.</li>
<li><strong>Simple version, total.</strong>Each contract has a list node, a map node and a bucket.<div class="math chain"><span>\(\displaystyle c = 144\ \text{B} + 32\ \text{B} + 8\ \text{B} \)</span><span>\(\displaystyle = 184\ \text{B} \)</span></div><div class="math chain"><span>\(\displaystyle M_{simple} = 6{,}000\ \text{contracts} \times \frac{184\ \text{B}}{1\ \text{contract}} \)</span><span>\(\displaystyle = \mathbf{1{,}104{,}000}\ \textbf{B} \)</span></div></li>
<li><strong>Against the L2.</strong> 1 MiB is 1,048,576 B. The array design is just under it and the simple version just over, so the sizes alone don't decide much: in practice, other data also needs room in L2. What separates the two is everything else. After the cache is full, the simple version makes two <code>malloc</code> and two <code>free</code> calls for each new contract, and a hit goes through a bucket, a map node and a list node at three unrelated addresses. The array design makes no calls, and a hit goes through a slot and a node.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>To make an LRU cache's table smaller, a colleague stores only the 4 B node index in each slot, with 0 for empty, and compares the key inside the node. Is that faster? Work out the table sizes and the expected number of node lines read by a hit and by a miss, find what it does to deletion, and propose something better.</p><p>Given:</p><ul><li>2,000 entries, all in use, in a table of 4,096 slots with linear probing</li><li>The current slot is 16 B: an 8 B key, a 4 B index, and 4 B of padding</li><li>Each node is one 64 B line, holding the key, the links and the data, and the node array has 2,001 nodes</li><li>Expected probes at load α: ½(1 + 1/(1 − α)) for a hit and ½(1 + 1/(1 − α)²) for a miss. The last probe of a miss reads an empty slot</li><li>CPU: Intel Golden Cove, 48 KiB L1D and at least 1.25 MiB of L2</li><li>A key's home slot is the top 12 bits of its 64-bit hash</li><li>Deletion is by backward shift, which needs the home of every element that it passes</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Sizes.</strong><div class="math chain"><span>\(\displaystyle T_{16} = 4096\ \text{slots} \times \frac{16\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{64}\ \textbf{KiB} \)</span></div><div class="math chain"><span>\(\displaystyle T_{4} = 4096\ \text{slots} \times \frac{4\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{16}\ \textbf{KiB} \)</span></div>The 16 B table is larger than the 48 KiB L1D, and the 4 B table fits easily. The nodes, 2,001 × 64 B = 128,064 B, are in L2 either way. So the idea looks good so far.</li>
<li><strong>A hit.</strong> With the key in the slot, a hit reads one node: the right one. With only an index, each probed slot has to be checked in its node, so a hit reads one node per probe.<div class="math chain"><span>\(\displaystyle H = \frac{1}{2}\left(1 + \frac{4096}{4096 - 2000}\right) \)</span><span>\(\displaystyle \approx \mathbf{1.48}\ \textbf{node lines} \)</span></div>About half a node line more than before. It is a line of the wrong node, and the branch on the comparison goes either way, so it is hard to predict.</li>
<li><strong>A miss.</strong> With the key in the slot, a miss reads <strong>0 node lines</strong>. With only an index, every probe but the last one reads a node.<div class="math chain"><span>\(\displaystyle M - 1 = \frac{1}{2}\left(1 + \left(\frac{4096}{4096 - 2000}\right)^2\right) - 1 \)</span><span>\(\displaystyle \approx \mathbf{1.41}\ \textbf{node lines} \)</span></div></li>
<li><strong>Deletion.</strong> Backward shift needs the home of each element that it passes. The home comes from the key, and the key is now in the node, so each step of the walk loads one more node line. These are nodes that the eviction otherwise has nothing to do with.</li>
<li><strong>Something better.</strong> Use the space for part of the hash: a 4 B tag with the top 32 bits of the hash, next to the 4 B index.<div class="math chain"><span>\(\displaystyle T_{8} = 4096\ \text{slots} \times \frac{8\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{32}\ \textbf{KiB} \)</span></div>That still fits in the 48 KiB L1D. A probe compares tags and loads the node only when they match. Two different keys with the same 32-bit tag are so rare that a hit reads one node and a miss none, in practice. The full key in the node is still compared, so the answer is always right. The top 12 bits of the tag are the home slot, so deletion never has to touch a node.</li>
<li><strong>Conclusion.</strong> The index-only table saves L1 space and pays for it with extra L2 accesses in all three operations. The version with a tag keeps the small table and gives those back. All of these differences are a few L2 accesses per operation, so measure them in the real program before keeping the extra code.</li>
</ol>`
      }
    ]
  }
}
]);
