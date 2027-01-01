/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   An Order Table with Open Addressing: layout, probe counts, backward-shift deletion.
   Measured with GCC 15.2 and glibc 2.43 on x86-64 Linux (WSL2). Drawings are
   in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-table",
  region: "hotds",
  title: "An Order Table with Open Addressing",
  sections: [
    { id: "problem", label: "The Problem: Find an Order by Its ID" },
    { id: "simple", label: "The Simple Version: unordered_map" },
    { id: "need", label: "What Do We Really Need?" },
    { id: "probing", label: "Elements in the Array Itself" },
    { id: "size", label: "How Many Slots, and the Hash" },
    { id: "slot", label: "What Goes in a Slot" },
    { id: "probes", label: "How Many Probes to Expect" },
    { id: "cache", label: "32 MiB Does Not Fit in L2" },
    { id: "delete", label: "Deleting Without Losing Anyone" },
    { id: "cases", label: "Backward Shift, Case by Case" },
    { id: "wrap", label: "Around the End of the Table" },
    { id: "tombstones", label: "The Alternative: Tombstones" },
    { id: "final", label: "The Final Design" },
    { id: "interview", label: "In an Interview" }
  ],
  body: String.raw`
<p><a href="#/cpp-hash">Hash Tables in Memory</a> ends with a feed handler whose <code>unordered_map</code> calls <code>malloc</code> for every new order. This page builds the table that replaces it. Lookup and insert turn out to be a few lines. Deletion is where the thinking is, so it gets most of the page.</p>

<h3 id="sec-problem">The Problem: Find an Order by Its ID</h3>
<p>An exchange publishes every change to its order book as a stream of messages, the market data feed. An <em>add</em> message introduces an order with a 64-bit ID, a price and a quantity. Later messages about that order save space by not repeating what was already said. A <em>cancel</em> or an <em>execute</em> carries the ID and not the price, so the receiver has to remember it. NASDAQ's ITCH feed works like this, with an 8 B order reference number.</p>
<p>So we need three operations by ID: insert, find and delete. Up to 1,000,000 orders are live at once. Each ID is unique, and the IDs are spread over a huge range. All three operations run for most messages, all day.</p>

<h3 id="sec-simple">The Simple Version: unordered_map</h3>
<p>The fastest lookup possible is an array indexed by the ID: no search, one load. But the array would need one slot for each possible ID, and there are 2<sup>64</sup> of those. Even if a day's IDs only went up to a few billion, almost all of the slots would be empty.</p>
<p>The standard answer to "few keys from a huge range" is a hash table, and <code>std::unordered_map&lt;uint64_t, Order&gt;</code> is correct at the first try. Its problem is <a href="#/cpp-hash/hotpath">explained on its own page</a>: every insert calls <code>malloc</code> for a node, even after <code>reserve(1'000'000)</code>, and every delete calls <code>free</code>. A lookup also <a href="#/cpp-hash/lookup">follows pointers</a> from the bucket to a node to the next node, and each of those can be a cache miss that has to wait for the one before.</p>

<h3 id="sec-need">What Do We Really Need?</h3>
<p>Why does <code>unordered_map</code> put each element in a node of its own? Because it promises that <a href="#/cpp-hash/hash">a reference to an element stays valid when the table grows</a>. Growing means a new array, so an element that must not move can't be in the array.</p>
<p>Our table has a known maximum. If the array is big enough for 1,000,000 orders from the start, it never grows, and a promise about what happens during growth is worth nothing to us. We also never keep a reference across messages: each message looks up its order, uses it and is done. So drop the promise, and the reason for the nodes is gone.</p>

<h3 id="sec-probing">Elements in the Array Itself</h3>
<p>Without nodes, the elements go straight into the array. Hash the ID to get a slot, which we call the element's <strong>home</strong>. If the home is taken, two IDs have met, and there is no chain to hang the second one on. It has to go in some other slot, and a later lookup has to be able to find it there. The simplest rule that both can follow is: <strong>try the next slot, and the next, until one is empty</strong>. At the end of the array, continue at slot 0. Storing the elements in the array is called <em>open addressing</em>, and this rule is <em>linear probing</em>.</p>
<p>Other rules jump further away to avoid crowding. Linear probing has the hardware on its side: the next slot is usually in the cache line that was just loaded, and when it isn't, it is in the next line, which the prefetchers are good at.</p>
<div class="anim" data-anim="hp-probe"></div>
<p>The last step of the walk-through is the important one. A lookup for an ID that isn't there stops at the first empty slot, because the insert would have used that slot. So the table always keeps this rule: <strong>every slot from an element's home up to the element is occupied</strong>. Insert and lookup keep it for free. Deletion doesn't, as we will see.</p>

<h3 id="sec-size">How Many Slots, and the Hash</h3>
<p>The fuller the table, the longer the runs of occupied slots, and every search has to walk along them. So leave room. Take twice the maximum, 2,000,000, and round up to a power of two: 2<sup>21</sup> = <strong>2,097,152 slots</strong>. The power of two turns "remainder by the table size" into keeping the low 21 bits, an AND with the mask M = 2,097,151. <code>unordered_map</code> uses a prime count and pays for a <code>div</code> on each lookup.</p>
<p>The prime count had a purpose, though: it makes up for a poor hash. With a mask, the hash has to spread the IDs itself. Multiplying by a large odd constant does that:</p>
<pre><code>home(id) = (id * 0x9E3779B97F4A7C15) &gt;&gt; (64 - 21)</code></pre>
<p>Why the <em>top</em> bits? In a multiplication, each bit of the result depends only on the bits of the ID at or below its own position, since carries move up. The lowest bit of the product depends on one bit of the ID, and the highest bits depend on all of them. The constant is 2<sup>64</sup> divided by the golden ratio, which spreads consecutive IDs very evenly. One multiply and one shift is about 4 cycles.</p>

<h3 id="sec-slot">What Goes in a Slot</h3>
<p>The slot needs the ID, so that a lookup can tell whether it found the right order. Should it hold the price and quantity too, or an index into a separate array of orders? It depends on what happens right after the lookup. Cancel and execute need both values immediately: how much quantity to take away, at which price. If they are in the slot, they arrive in the same cache line as the ID. If they are somewhere else, each message pays for a second cache miss.</p>
<p>So keep them in the slot, and keep them small. A price is a whole number of ticks (a tick is the smallest price step) and fits in 4 B, and so does a quantity: 8 B + 4 B + 4 B = <strong>16 B</strong>, four slots per 64 B line. The table takes 2,097,152 slots × 16 B = <strong>32 MiB</strong>.</p>
<div class="anim" data-anim="hp-line64"></div>
<p>The argument also works the other way. A field that is rarely needed, such as the time the order arrived, would make every slot bigger and bring fewer slots per line, to speed up a case that hardly ever happens. Such fields belong in a separate array with the same slot number.</p>
<p>How do we mark an empty slot? A separate valid bit would need at least a byte, and alignment would turn that byte into 8 B, so 24 B per slot. Instead use an ID that can't occur. If the exchange never sends ID 0, then 0 means empty, and a zeroed array is an empty table. If 0 is a real ID, use another value that isn't, such as all ones, and fill the array with it at startup.</p>

<h3 id="sec-probes">How Many Probes to Expect</h3>
<p>Is twice the maximum the right choice? That takes the average number of slots that a search looks at. Let α be the <em>load</em>, the fraction of slots that are occupied. When the table is as full as it will ever be:</p>
<div class="math chain"><span>\(\displaystyle \alpha = \frac{1{,}000{,}000\ \text{orders}}{2{,}097{,}152\ \text{slots}} \)</span><span>\(\displaystyle \approx 0.477 \)</span></div>
<p>Knuth derived the averages for linear probing. They assume a well-mixed hash, one that gives each ID a random home, independent of the others. The derivation is short enough to follow.</p>
<p><strong>Step 1: count who is pushed past a slot.</strong> Let C be the number of elements that wanted this slot or an earlier one and had to go further. The next slot is the home of A more elements, so C + A elements want it. It takes one of them, if there is one, and the rest move on:</p>
<div class="math chain"><span>\(\displaystyle C' = C + A - 1 + E \)</span><span>\(\displaystyle \quad E = 1 \text{ if the slot stays empty, else } 0 \)</span></div>
<p>This is a queue: elements arrive, and each slot serves one. In a large table, A is close to a Poisson number with mean α and variance α. The slot stays empty with probability 1 − α, because a fraction α of all slots is occupied.</p>
<p><strong>Step 2: square it and take averages.</strong> When E = 1, both C and A are 0, so C + A − 1 is −1 and C′ is 0. That gives C′² = (C + A − 1)² − E in both cases. Far from the start, C and C′ have the same distribution, so their mean squares cancel. C and A are independent, which leaves</p>
<div class="math chain"><span>\(\displaystyle 0 = -2(1 - \alpha)\,\mathrm{E}[C] + \alpha + (1 - \alpha)^2 - (1 - \alpha) \)</span></div>
<div class="math chain"><span>\(\displaystyle \mathrm{E}[C] = \frac{\alpha^2}{2(1 - \alpha)} \)</span></div>
<p>It is the same trick that gives the mean wait of a <a href="#/math-mg1/pk">single-server queue</a>.</p>
<p><strong>Step 3: a hit.</strong> An element that sits three slots past its home was pushed past three slots, so it is counted in C three times. Adding up C over all slots therefore gives the total number of extra probes, for all elements. Per slot that is E[C], and there are α elements per slot, so each element has E[C]/α extra probes on top of the first one:</p>
<div class="math chain"><span>\(\displaystyle H(\alpha) = 1 + \frac{\alpha}{2(1 - \alpha)} \)</span><span>\(\displaystyle = \frac{1}{2}\left(1 + \frac{1}{1 - \alpha}\right) \)</span></div>
<p><strong>Step 4: a miss.</strong> A search for an absent ID looks at the same slots as inserting it would. Fill the table from empty to load α, and the probes of all those inserts add up to the probes of all later hits, since each element is found with as many probes as its insert made. So αH(α) is the integral of the miss cost M from 0 to α, and M is its derivative:</p>
<div class="math chain"><span>\(\displaystyle M(\alpha) = \frac{d}{d\alpha}\big[\alpha H(\alpha)\big] \)</span><span>\(\displaystyle = \frac{1}{2}\left(1 + \frac{1}{(1 - \alpha)^2}\right) \)</span></div>
<p>With α = 0.477, that is 1.46 probes for a hit and 2.33 for a miss. Here are the three sizes worth considering, with the same counts from a real table filled with 1,000,000 random IDs:</p>
<div class="tbl"><table>
<thead><tr><th>Slots</th><th>Memory</th><th>Load α at 1,000,000 orders</th><th>Probes per hit, formula</th><th>Probes per hit, counted</th><th>Probes per miss, formula</th><th>Probes per miss, counted</th></tr></thead>
<tbody>
<tr><td>1,048,576 slots</td><td>16 MiB</td><td>0.954</td><td>11.3</td><td>11.1</td><td>233</td><td>224</td></tr>
<tr><td><strong>2,097,152 slots</strong></td><td>32 MiB</td><td>0.477</td><td>1.46</td><td>1.46</td><td>2.33</td><td>2.33</td></tr>
<tr><td>4,194,304 slots</td><td>64 MiB</td><td>0.238</td><td>1.16</td><td>1.16</td><td>1.36</td><td>1.36</td></tr>
</tbody>
</table></div>
<p>The miss formula has (1 − α)² at the bottom, so the cost explodes as the table fills up. Half the memory would be a disaster, and twice the memory would save a fraction of a probe that is usually in the same cache line anyway. Two slots per element is the sensible middle. The fullest moment is also the worst one, so on a normal day the searches are shorter.</p>

<h3 id="sec-cache">32 MiB Does Not Fit in L2</h3>
<p>A good hash sends each ID to a random place in the table. So consecutive messages read unrelated lines, and the whole 32 MiB is in use, not just a hot corner. An L2 cache holds 1 to 2 MiB on current x86 server cores. A lookup is therefore usually a last-level cache or DRAM access, and no hash table of this size can avoid that one miss. What we can do is make sure that it is only one. The home slot, its neighbors, the price and the quantity are all in the line that the miss brings in.</p>
<p>The second cost is address translation. On 4 KiB pages the table spans 8,192 pages, more than an L2 TLB of 2,048 entries can cover, so many lookups also need a page walk. With 2 MiB <a href="#/tlb/huge-pages">huge pages</a> it is 16 pages, few enough to stay in the L1 TLB. Get the memory with <code>mmap</code> and <code>MAP_HUGETLB</code>, or ask for huge pages with <code>madvise</code>, and write to it once at startup, as <a href="#/hot-method/prefault">the node array page</a> explains.</p>
<p>Measured on a Core i7-8565U (256 KiB L2, 8 MiB L3) under WSL2, with 1,000,000 live orders, 4 KiB pages, and 2,000,000 pairs of one cancel and one add on random IDs. Each operation was timed on its own, so every number includes the cost of reading the timer. The ranges are from four runs:</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Table</th><th>Median</th><th>99th percentile</th><th>99.9th percentile</th><th>Calls to <code>operator new</code></th></tr></thead>
<tbody>
<tr><td rowspan="2">Cancel: find, read, delete</td><td><code>unordered_map</code>, reserved</td><td>452 to 466 ns</td><td>1,064 to 1,296 ns</td><td>9.5 to 14.5 µs</td><td>none</td></tr>
<tr><td>this page's table</td><td>121 to 130 ns</td><td>467 to 473 ns</td><td>1.0 to 1.5 µs</td><td>none</td></tr>
<tr><td rowspan="2">Add: insert</td><td><code>unordered_map</code>, reserved</td><td>360 to 368 ns</td><td>982 to 1,075 ns</td><td>5.0 to 7.8 µs</td><td>1 per add</td></tr>
<tr><td>this page's table</td><td>111 to 119 ns</td><td>447 to 456 ns</td><td>1.0 to 1.4 µs</td><td>none</td></tr>
</tbody>
</table></div>
<p>This test is kind to <code>unordered_map</code>. Each add comes right after a delete, so <code>malloc</code> always finds the chunk that was just freed. The gap in the median is mostly the extra cache misses.</p>

<h3 id="sec-delete">Deleting Without Losing Anyone</h3>
<p>A lookup stops at the first empty slot. That makes lookups fast, and it also limits what a delete may do. Say X and Y both have home 5. Y was there first, so X went to slot 6. Now Y is deleted. If slot 5 simply became empty, a lookup for X would start at slot 5, see an empty slot, and report that X doesn't exist, while X is sitting in slot 6.</p>
<div class="anim" data-anim="hp-lost"></div>
<p>So the rule from the insert section is exactly what a delete must protect: <strong>it must not leave an empty slot between another element and its home</strong>. The way to keep it is to close the gap. Walk forward from the hole, and when an element comes that is allowed to be in the hole, move it there. That makes a new hole where it was, and the walk goes on with that one. This is called <em>backward-shift deletion</em>.</p>
<p>Three questions decide the details.</p>
<p><strong>Which elements may move into the hole?</strong> An element can be at its home or after it, never before, because a search starts at the home and only goes forward. So an element may move if the hole is at its home or after it.</p>
<p><strong>When does the walk stop?</strong> At the first empty slot. An insert always takes the first empty slot that it finds, so no element beyond this empty slot was pushed there from before it. Nothing out there depends on the slots we are changing.</p>
<p><strong>How do we know an element's home?</strong> We don't store it. The slot has the ID, so hash it again. For a 64-bit ID that is one multiply and one shift, tiny next to the cache miss that brought the line in. For long string keys it would be worth storing the hash.</p>

<h3 id="sec-cases">Backward Shift, Case by Case</h3>
<p>Each of these starts by deleting elem 1 from slot 4. In the first, everything after the hole moves up by one.</p>
<div class="anim" data-anim="hp-slide"></div>
<p>In the second, elem 3 is already at home. It must stay, and the hole stays in front of it. That is fine: elem 3's searches start at slot 6 and never see slot 5.</p>
<div class="anim" data-anim="hp-stay"></div>
<p>The third shows why the walk can't stop at the first element that stays. Elem 4 is further along, its home is slot 5, and slot 5 is now the hole. If the walk ended at elem 3, a search for elem 4 would start at an empty slot and fail. So elem 4 jumps over elem 3.</p>
<div class="anim" data-anim="hp-jump"></div>

<h3 id="sec-wrap">Around the End of the Table</h3>
<p>The table is a circle: after the last slot comes slot 0. So "the hole is at or after the home" can't be tested by comparing slot numbers. Take 8 slots, a hole at slot 7, and an element in slot 0 whose home is slot 0. Comparing directly, 0 ≤ 7, so the element would be moved to slot 7. Its next lookup starts at slot 0, finds it empty, and the element is lost.</p>
<p>What matters is how far the element is from each of the two, walking forward. From its home to slot i is (i − home) &amp; M steps, and from the hole to slot i is (i − hole) &amp; M steps. Both distances are circular, because unsigned subtraction followed by the mask wraps in the same way as the table does. If the home is at least as far back as the hole, the element may move:</p>
<pre><code>((i - home) &amp; M) &gt;= ((i - hole) &amp; M)</code></pre>
<p>In the example, the element is 0 steps past its home and (0 − 7) &amp; 7 = 1 step past the hole. 0 is less than 1, so it stays.</p>
<div class="anim" data-anim="hp-wrap"></div>
<p>How much work is this? At 1,000,000 orders, a delete read 2.8 slots after the hole on average, counting the empty one that ends the walk, and moved 0.55 elements. Most of those slots are in the line that the lookup had already loaded.</p>

<h3 id="sec-tombstones">The Alternative: Tombstones</h3>
<p>There is another way to keep searches from stopping too early: write a special "deleted" marker into the slot, a <em>tombstone</em>. A lookup walks past it, and an insert may reuse it. The delete itself is then a single store, and no element ever moves.</p>
<p>The cost comes later. A tombstone is as bad for a search as a real element, since neither one ends it. Delete and insert all day, and the markers pile up. The number of live orders stays the same, but the searches behave as if the table were almost full, and the table above shows what that does to a miss. The cure is to rebuild the table now and then, which is an O(n) pause at some moment that we don't get to choose.</p>
<p>Google's Swiss tables (<code>absl::flat_hash_map</code>) do use tombstones, for a good reason. They keep one metadata byte for each slot and compare a whole group of them with one SIMD instruction, so walking past a deleted slot is nearly free, and when the group still has an empty slot, a delete can mark the slot as empty and leave no tombstone at all. Our feed deletes as often as it inserts, and a pause is what we are trying to avoid, so backward shift fits better. After a delete, the table looks as if the element had never been there. Counted after 5,000,000 random deletes and inserts, hits still took 1.46 probes and misses 2.33.</p>

<h3 id="sec-final">The Final Design</h3>
<pre><code>struct Slot { uint64_t id; int32_t px; uint32_t qty; };   <span class="cm">// id 0 = empty</span>
static_assert(sizeof(Slot) == 16);

template &lt;uint32_t BITS&gt;
class OrderTable {
  static constexpr uint32_t M = (1u &lt;&lt; BITS) - 1;
  std::vector&lt;Slot&gt; s;
  static uint32_t home(uint64_t id) { return id * 0x9E3779B97F4A7C15u &gt;&gt; (64 - BITS); }
 public:
  OrderTable() : s(M + 1) {}          <span class="cm">// the only allocation, written at once</span>

  Slot* find(uint64_t id) {
    for (uint32_t i = home(id); s[i].id; i = (i + 1) &amp; M)
      if (s[i].id == id) return &amp;s[i];
    return nullptr;
  }
  void insert(uint64_t id, int32_t px, uint32_t qty) {   <span class="cm">// id is new and not 0</span>
    uint32_t i = home(id);
    while (s[i].id) i = (i + 1) &amp; M;
    s[i] = {id, px, qty};
  }
  void erase(Slot* p) { erase(uint32_t(p - s.data())); }
  void erase(uint32_t hole) {
    for (uint32_t i = (hole + 1) &amp; M; s[i].id; i = (i + 1) &amp; M) {
      uint32_t h = home(s[i].id);
      if (((i - h) &amp; M) &gt;= ((i - hole) &amp; M)) { s[hole] = s[i]; hole = i; }
    }
    s[hole].id = 0;
  }
};</code></pre>
<p>For this feed it is an <code>OrderTable&lt;21&gt;</code>. Creating one took 8,193 page faults, and 1,000,000 inserts after that took none. <code>insert</code> doesn't check the limit, so the caller counts the live orders, and at 1,000,000 it has to do something about it: raise an alarm and drop the symbol, or go to a slow path. The table must never fill up completely, because a search for a missing ID only ends at an empty slot.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Slots read, on average at 1,000,000 orders</th><th>Likely cache misses</th><th>Allocations</th></tr></thead>
<tbody>
<tr><td><code>find</code>, ID present</td><td>1.46 slots</td><td>1, sometimes the next line too</td><td>none</td></tr>
<tr><td><code>insert</code>, new ID</td><td>2.33 slots</td><td>1, sometimes the next line too</td><td>none</td></tr>
<tr><td><code>erase</code>, slot known</td><td>2.8 slots after the hole</td><td>usually none, the line was just read</td><td>none</td></tr>
</tbody>
</table></div>
<p>What we gave up:</p>
<ul>
<li>A pointer to a slot is only good until the next <code>erase</code>, which may move that element. With <code>unordered_map</code> it was good until the element itself was erased.</li>
<li>The capacity is fixed, and the full 32 MiB is used even with ten orders.</li>
<li>One ID value is reserved, and IDs must be unique, because <code>insert</code> doesn't look for an existing one.</li>
<li>The probe counts are averages. A long run is possible, just very unlikely with a good hash. If someone hostile could choose the IDs, the constant would have to be secret.</li>
</ul>

<h3 id="sec-interview">In an Interview</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "I can't index by the ID because the range is too big, so I'd start with an unordered_map. It mallocs a node per insert even after reserve, because it promises that references survive growth. My maximum is a million orders, so my table never grows, and I can put the elements in the array: open addressing with linear probing. I'd use two slots per order, rounded to a power of two, so about 2 million, and the load stays under a half. Then a hit takes about one and a half probes. Each slot has the ID, price and quantity, 16 bytes, so one cache miss brings everything. The hard part is delete. A lookup stops at the first empty slot, so I can't leave a gap between an element and its home. I walk forward from the hole, move back every element whose home is at or before the hole, using circular distance, and stop at the first empty slot. Nothing allocates, and there are no tombstones to clean up."</div>

<p class="refs">References: Knuth, The Art of Computer Programming, volume 3, section 6.4 (linear probing, its probe counts, and deletion in Algorithm R) · Abseil documentation on the design of Swiss tables (metadata bytes, and deleted slots that don't stop a probe) · NASDAQ TotalView-ITCH 5.0 specification (order reference numbers in add, cancel and execute messages) · tested against <code>std::unordered_map</code> with 3,600,000 random operations, including runs that wrap around the end of the table · counts and timings with GCC 15.2 (<code>-std=c++20 -O2</code>, x86-64) and glibc 2.43 on Ubuntu under WSL2</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>Choose the number of slots for a table of live client orders in a gateway: the smallest power of two that is at least twice the maximum, or half of that? Compare the probes, the memory, and whether the smaller table would fit in the L2 cache.</p><p>Given:</p><ul><li>At most 90,000 live orders, looked up by a 64-bit ID</li><li>A slot is 32 B: the ID, a price, a quantity, and 16 B of client data that every message needs</li><li>Open addressing with linear probing, and a hash that can be treated as random</li><li>Expected probes at load α: ½(1 + 1/(1 − α)) for a hit and ½(1 + 1/(1 − α)²) for a miss</li><li>CPU: Intel Sapphire Rapids, 2 MiB of L2 per core</li></ul><p>Also give the number of 4 KiB pages and of 2 MiB pages for the size you choose, with the table starting on a 2 MiB boundary.</p>`,
        a: String.raw`<ol class="steps">
<li><strong>The two sizes.</strong> Twice the maximum is 180,000 slots. The next power of two is 2<sup>18</sup> = 262,144 slots, and half of that is 131,072 slots, which still holds all 90,000 orders.</li>
<li><strong>Probes with 262,144 slots.</strong> Start with the share of empty slots, 1 − α.<div class="math chain"><span>\(\displaystyle 1 - \alpha = \frac{262{,}144 - 90{,}000}{262{,}144} \)</span><span>\(\displaystyle = \frac{172{,}144}{262{,}144} \)</span></div><div class="math chain"><span>\(\displaystyle H = \frac{1}{2}\left(1 + \frac{262{,}144}{172{,}144}\right) \)</span><span>\(\displaystyle \approx \mathbf{1.26}\ \textbf{probes} \)</span></div><div class="math chain"><span>\(\displaystyle M = \frac{1}{2}\left(1 + \left(\frac{262{,}144}{172{,}144}\right)^2\right) \)</span><span>\(\displaystyle \approx \mathbf{1.66}\ \textbf{probes} \)</span></div></li>
<li><strong>Probes with 131,072 slots.</strong><div class="math chain"><span>\(\displaystyle 1 - \alpha = \frac{131{,}072 - 90{,}000}{131{,}072} \)</span><span>\(\displaystyle = \frac{41{,}072}{131{,}072} \)</span></div><div class="math chain"><span>\(\displaystyle H = \frac{1}{2}\left(1 + \frac{131{,}072}{41{,}072}\right) \)</span><span>\(\displaystyle \approx \mathbf{2.10}\ \textbf{probes} \)</span></div><div class="math chain"><span>\(\displaystyle M = \frac{1}{2}\left(1 + \left(\frac{131{,}072}{41{,}072}\right)^2\right) \)</span><span>\(\displaystyle \approx \mathbf{5.59}\ \textbf{probes} \)</span></div></li>
<li><strong>Memory.</strong><div class="math chain"><span>\(\displaystyle S_{large} = 262{,}144\ \text{slots} \times \frac{32\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{8}\ \textbf{MiB} \)</span></div><div class="math chain"><span>\(\displaystyle S_{small} = 131{,}072\ \text{slots} \times \frac{32\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{4}\ \textbf{MiB} \)</span></div>The smaller table is still twice the size of the 2 MiB L2.</li>
<li><strong>Decision.</strong> Take the larger one. Even if the L2 held nothing else, it would hold half of the small table and a quarter of the large one, so the small table saves an L2 miss on at most a quarter of the lookups. For that, each insert searches 5.59 slots and not 1.66. With only two 32 B slots in a line, those extra slots are about two more cache lines, and each of them can miss as well.</li>
<li><strong>Pages for 8 MiB.</strong><div class="math chain"><span>\(\displaystyle P_{4K} = \frac{8 \times 1024\ \text{KiB}}{4\ \text{KiB/page}} \)</span><span>\(\displaystyle = \mathbf{2048}\ \textbf{pages} \)</span></div><div class="math chain"><span>\(\displaystyle P_{2M} = \frac{8\ \text{MiB}}{2\ \text{MiB/page}} \)</span><span>\(\displaystyle = \mathbf{4}\ \textbf{pages} \)</span></div></li>
</ol>`
      },
      {
        q: String.raw`<p>Delete Q from this table with backward-shift deletion. Show what happens at each slot, give the final table, and count the probes of a lookup for U before and after.</p><p>Given:</p><ul><li>16 slots, numbered 0 to 15, with linear probing</li><li>Slot 13 holds P, home 13</li><li>Slot 14 holds Q, home 13</li><li>Slot 15 holds R, home 15</li><li>Slot 0 holds S, home 14</li><li>Slot 1 holds T, home 1</li><li>Slot 2 holds U, home 15</li><li>Slots 3 to 12 are empty</li><li>An element in slot i moves into the hole if (i − home) &amp; 15 is at least (i − hole) &amp; 15</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Before.</strong> A lookup for U starts at its home, slot 15, and reads slots 15, 0, 1 and 2. That is <strong>4 probes</strong>.</li>
<li><strong>Hole at 14, look at slot 15: R, home 15.</strong> The distance from home is (15 − 15) &amp; 15 = 0, and from the hole (15 − 14) &amp; 15 = 1. 0 is less than 1, so R stays. It is at home already.</li>
<li><strong>Hole at 14, look at slot 0: S, home 14.</strong> From home it is (0 − 14) &amp; 15 = 2, and from the hole also (0 − 14) &amp; 15 = 2. Equal is enough: the hole is exactly S's home. S moves to slot 14, and the hole is now slot 0.</li>
<li><strong>Hole at 0, look at slot 1: T, home 1.</strong> From home (1 − 1) &amp; 15 = 0, from the hole (1 − 0) &amp; 15 = 1. T stays.</li>
<li><strong>Hole at 0, look at slot 2: U, home 15.</strong> From home (2 − 15) &amp; 15 = 3, from the hole (2 − 0) &amp; 15 = 2. 3 is at least 2, so U moves to slot 0, and the hole is now slot 2. Comparing slot numbers directly would ask whether 15 ≤ 0 and leave U behind an empty slot.</li>
<li><strong>Look at slot 3: empty.</strong> Stop, and mark slot 2 empty.</li>
<li><strong>Result.</strong> Slot 13 has P, slot 14 has <strong>S</strong>, slot 15 has R, slot 0 has <strong>U</strong>, slot 1 has T, and slot 2 is <strong>empty</strong>. A lookup for U now reads slots 15 and 0, which is <strong>2 probes</strong>.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A feed handler uses an open-addressing table with linear probing and backward-shift deletion. About once an hour, one order's quantity is reduced although no message mentioned it, and another order keeps a quantity that it should have lost. AddressSanitizer reports nothing. Find the bug in this code and give two fixes, with their costs.</p><pre><code>// A "replace" message: the old order ends, and a new one takes over its
// place. Any quantity executed in between is reported in the same message.
Slot* parent = table.find(msg.parent_id);
Slot* old    = table.find(msg.old_id);
table.erase(old);
parent-&gt;qty -= msg.executed;</code></pre><p>Given:</p><ul><li>Both IDs are always in the table, and they are different</li><li>The table has one thread, never grows, and is at most half full</li><li><code>erase</code> itself is correct</li></ul>`,
        a: String.raw`<p><strong>The bug.</strong> <code>parent</code> points to a slot, not to an order. <code>erase</code> closes the gap that it makes by moving later elements back, and the parent order can be one of them. If it is, then after the erase <code>parent</code> points to the slot where the parent used to be. That slot now holds whichever element was moved in there next, or it is empty. The subtraction changes the wrong order, and the parent keeps its old quantity. That is both halves of the report.</p>
<p><strong>Why it is so rare.</strong> The parent has to be in the same run of occupied slots, after the old order, and the walk has to move it, which needs a home at or before the hole at that moment. In a table at most half full the runs are short, so two unrelated IDs are almost never that close. <strong>Why the sanitizer is silent.</strong> The slot array was never freed, so the address is valid. Only the meaning of the slot has changed.</p>
<p><strong>Fix 1: don't keep a slot pointer across an erase.</strong> Do the subtraction first and erase afterwards, or call <code>find</code> for the parent again. Changing the order of the two lines costs nothing. A second <code>find</code> costs a multiply and a probe or two, in lines that are already in the cache. The rule is easy to state: a slot pointer is valid until the next <code>erase</code>. Inserts are harmless, since they never move an element.</p>
<p><strong>Fix 2: make the order's address stable.</strong> Store only the ID and a 32-bit index in the slot, and keep the orders in a separate array with a free list. Deletion then moves table entries and never an order, so a pointer to an order is good until that order ends. The cost is a second cache miss on every message, because the price and quantity are no longer next to the ID. That is worth it when other structures need to point at orders for a long time, such as the queue of a price level. It is not worth it just for this handler.</p>`
      }
    ]
  }
}
]);
