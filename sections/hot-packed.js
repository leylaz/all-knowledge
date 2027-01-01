/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   Two Packed Arrays: a ring buffer, and a set with a random pick.
   Code checked with GCC 15.2 on x86-64 Linux. Drawings are in js/hotpath.js.
   Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-packed",
  region: "hotds",
  title: "Two Packed Arrays",
  sections: [
    { id: "ring", label: "Problem 1: The Last N Trades" },
    { id: "ring-fix", label: "Move the Ends, Not the Elements" },
    { id: "counters", label: "Counters That Are Never Masked" },
    { id: "ring-final", label: "The Ring Buffer" },
    { id: "ring-say", label: "The Ring in an Interview" },
    { id: "set", label: "Problem 2: Insert, Delete, Pick at Random" },
    { id: "packed", label: "Keep the Array Packed" },
    { id: "where", label: "Where Is the ID to Delete?" },
    { id: "set-final", label: "The Packed Set" },
    { id: "bias", label: "Turning Random Bits into an Index" },
    { id: "set-say", label: "The Set in an Interview" }
  ],
  body: String.raw`
<p>The two problems on this page look unrelated, and both have short answers built on the same idea: <strong>arrange the elements so that an index is all you need</strong>. When position carries the meaning, there is nothing to search and nothing to link, and the structure is an array and one or two counters.</p>

<h3 id="sec-ring">Problem 1: The Last N Trades</h3>
<p>A strategy looks at the most recent trades, for example the last 1,000, to compute things like the average price or how fast trades are arriving. New trades come in at the back, and the oldest drops out at the front. The strategy also compares with a certain number of trades ago, so reading the i-th oldest trade must be O(1).</p>
<p>The simple version is a <code>std::vector</code> with the trades in order of arrival. Indexing is as fast as it gets: the i-th oldest is <code>v[i]</code>. The problem is at the front. Removing <code>v[0]</code> shifts all the other elements down by one, so each new trade costs O(n), 999 moves for a window of 1,000.</p>
<p><a href="#/cpp-deque/deque"><code>std::deque</code></a> removes from the front without shifting, and it still has an index. But it gets its memory in chunks, so as the window moves along it keeps allocating a chunk at the back and freeing one at the front, and each index takes <a href="#/cpp-deque/index">two loads</a>.</p>

<h3 id="sec-ring-fix">Move the Ends, Not the Elements</h3>
<p>What do we really need? The size never goes over N, so growing is not needed. And nobody asked for the oldest trade to be in slot 0. We only have to <em>know</em> where the oldest is. So leave the trades where they are, keep the position of the front in a variable, <code>head</code>, and remove the oldest by adding 1 to it.</p>
<p>The window then crawls forward through memory and would run off the end of the array. But it leaves free slots behind, as many as it needs in front. So let it wrap around: after the last slot comes slot 0. The array becomes a ring.</p>
<p>Wrapping means taking a position modulo the capacity. If the capacity is a power of two, that is an AND with capacity − 1, the same trick as in the <a href="#/hot-table/size">order table</a>. So for N = 1,000, use 1,024 slots, and the i-th oldest is at</p>
<pre><code>buf[(head + i) &amp; mask]</code></pre>

<h3 id="sec-counters">Counters That Are Never Masked</h3>
<p>The new trades go in at <code>tail</code>. If <code>head</code> and <code>tail</code> are slot numbers, there is an old problem: when they are equal, the ring is either empty or completely full, and nothing tells us which. Common answers are to keep one slot unused or to <a href="#/stl-elements">store a count as well</a>.</p>
<p>It is simpler not to throw the information away. Let <code>head</code> and <code>tail</code> count all the trades that ever left and ever arrived, and apply the mask only when they index the array. Then the size is <code>tail - head</code>, which is 0 when the ring is empty and the capacity when it is full.</p>
<p>What happens when a 32-bit counter overflows, after 4 billion trades? Nothing. Unsigned subtraction wraps too, so <code>tail - head</code> is still right. And the slot sequence continues without a jump, because 2<sup>32</sup> is a multiple of every smaller power of two: the counter goes from all ones to 0 at the same moment as the masked slot goes from the last one to 0. With a capacity of 1,000 and a real modulo, that would not be true.</p>
<div class="anim" data-anim="hp-ring"></div>

<h3 id="sec-ring-final">The Ring Buffer</h3>
<pre><code>struct Trade { uint64_t ns; int32_t px; uint32_t qty; };
template &lt;uint32_t N&gt;
class LastTrades {
  static constexpr uint32_t CAP = std::bit_ceil(N), MASK = CAP - 1;
  Trade buf[CAP];
  uint32_t head = 0, tail = 0;                  <span class="cm">// never masked when stored</span>
 public:
  uint32_t size() const { return tail - head; }
  void push(const Trade&amp; t) {
    if (size() == N) ++head;                    <span class="cm">// drop the oldest</span>
    buf[tail++ &amp; MASK] = t;
  }
  <span class="cm">// the i-th oldest, i = 0 is the oldest</span>
  const Trade&amp; operator[](uint32_t i) const { return buf[(head + i) &amp; MASK]; }
};</code></pre>
<p>A push is a compare, a store and one or two increments. An index is an add, an AND and a load. Nothing moves, and nothing allocates. With 16 B trades, 1,024 slots take 16 KiB, which fits in the L1 data cache, and scanning the window is sequential, apart from one jump where it wraps. The object holds its buffer inside itself, so create it at startup, as a global or as a member of something allocated then, and write to it once before trading, as with any other <a href="#/hot-method/prefault">new memory</a>.</p>
<p>What we gave up: N is fixed when the program is compiled, up to half of the slots are unused when N isn't a power of two, and a reference to a trade is silently overwritten once the ring comes around again. This version is for one thread. With one thread pushing and another reading, <code>head</code> and <code>tail</code> would have to be <a href="#/cpp-atomics">atomics</a>, each written by only one side.</p>

<h3 id="sec-ring-say">The Ring in an Interview</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "The trades arrive in order, so an array already has them sorted, and the only problem is that removing the front shifts everything. So I move the head index instead of the elements and let the array wrap around. The capacity is a power of two at or above N, so the i-th oldest is buf of head plus i, and the mask. I let head and tail run freely and mask them only when I index. Then tail minus head is the size, full and empty look different, and overflow is harmless because it's unsigned. Push and index are O(1), and it never allocates."</div>

<h3 id="sec-set">Problem 2: Insert, Delete, Pick at Random</h3>
<p>A test tool for an exchange keeps the IDs of all the orders it has open, and again and again it picks one of them at random to cancel or change. Each open order must be equally likely. So we need a set of IDs with three operations, all O(1): insert an ID, delete an ID, and pick a random one.</p>
<p>A hash table does the first two. The third is the difficulty. The elements are scattered over the slots with gaps in between, and there is no way to say "give me element number 17". Taking a random slot and walking to the next element is not fair: an element that comes after a long gap is picked more often than one right behind another element. Trying random slots until one is occupied is fair, but it takes capacity / count tries on average, and with 20 open orders in a table of 2,097,152 slots that is over 100,000.</p>
<p>What makes a fair pick easy is an array without gaps. If the IDs are at index 0 to count − 1, a random index in that range <em>is</em> a random ID. So keep the IDs in an array, allocated once for the largest number of open orders.</p>

<h3 id="sec-packed">Keep the Array Packed</h3>
<p>Inserting is easy, at index <code>count</code>. Deleting leaves a hole in the middle. But a random index must always land on a real element, so there can't be any holes: the elements have to stay packed at the front.</p>
<p>Shifting everything after the hole would keep them packed, in O(n). It would also keep their order, and that is a promise we don't need. A set has no order, and a random pick doesn't care which ID is at which index. So any element may fill the hole, and the cheapest one is the <strong>last</strong>, since taking it away leaves no new hole. Copy the last element into the hole and lower <code>count</code> by one. That is one move, however many elements there are.</p>

<h3 id="sec-where">Where Is the ID to Delete?</h3>
<p>A delete receives an ID and not an index, and searching the array for it would be O(n) again. So we also need a map from ID to index. That is the <a href="#/hot-table">order table</a>, with the index stored in the slot where the price and quantity used to be.</p>
<p>Now there are two structures that describe the same set, and every change has to be made in both. The deleted ID's entry goes, which is hard to forget. But a second ID was affected too: the last element has a new index, so <strong>its table entry has to be updated as well</strong>. This is the step people forget. The mistake doesn't show right away. The array looks fine and picks are fair, and only when that ID is deleted later does the old index lead to the wrong element.</p>
<div class="anim" data-anim="hp-packed"></div>

<h3 id="sec-set-final">The Packed Set</h3>
<pre><code><span class="cm">// pos: the order table, with slots {id, index} instead of {id, px, qty}</span>
template &lt;uint32_t BITS&gt;
class OrderSet {
  std::vector&lt;uint64_t&gt; ids;                    <span class="cm">// ids[0 .. count-1], no holes</span>
  uint32_t count = 0;
  IndexTable&lt;BITS&gt; pos;
 public:
  explicit OrderSet(uint32_t max) : ids(max) {}
  void insert(uint64_t id) { ids[count] = id;  pos.insert(id, count);  ++count; }
  void erase(uint64_t id) {
    uint32_t hole = pos.find(id)-&gt;index;
    uint64_t moved = ids[--count];              <span class="cm">// the last element</span>
    ids[hole] = moved;
    pos.find(moved)-&gt;index = hole;              <span class="cm">// the step people forget</span>
    pos.erase(pos.find(id));
  }
  <span class="cm">// r: 32 random bits</span>
  uint64_t pick(uint32_t r) const { return ids[uint64_t(r) * count &gt;&gt; 32]; }
  uint32_t size() const { return count; }
};</code></pre>
<p>The order of the last two lines in <code>erase</code> matters. If the deleted ID is itself the last element, then <code>moved</code> and <code>id</code> are the same. The code copies the element onto itself and updates an entry that is about to go, and then erases it. That is a little wasted work and needs no special case. If the entry were erased first, the lookup for <code>moved</code> would find nothing. The code also calls <code>find</code> again and doesn't keep slot pointers, although here it could: only the erase at the end moves entries.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Array work</th><th>Table work</th><th>Cost</th><th>Allocations</th></tr></thead>
<tbody>
<tr><td><code>insert</code></td><td>1 write at the end</td><td>1 insert</td><td>O(1) expected</td><td>none</td></tr>
<tr><td><code>erase</code></td><td>1 read, 1 write</td><td>3 lookups, 1 update, 1 erase</td><td>O(1) expected</td><td>none</td></tr>
<tr><td><code>pick</code></td><td>1 read</td><td>none</td><td>O(1)</td><td>none</td></tr>
</tbody>
</table></div>
<p>What we gave up: the IDs are in no particular order, an index is only good until the next delete, and the maximum number of orders is fixed.</p>

<h3 id="sec-bias">Turning Random Bits into an Index</h3>
<p>A random generator gives 32 or 64 random bits, and we need a number from 0 to count − 1. The usual <code>r % count</code> has two flaws.</p>
<p><strong>It is slow.</strong> <code>count</code> changes while the program runs, so the compiler has to use a real division. Multiplying is faster. Think of r as the fraction r / 2<sup>32</sup>, which is at least 0 and less than 1. Times <code>count</code>, and rounded down, it gives an index in the right range. In integers that is one multiply and one shift:</p>
<pre><code>uint32_t index = uint64_t(r) * count &gt;&gt; 32;</code></pre>
<p><strong>It is slightly unfair.</strong> There are 2<sup>32</sup> possible values of r, and unless <code>count</code> is a power of two, they can't be divided equally among the indices. Some indices get one value more than others. With <code>%</code>, those are the lowest ones. The multiply and shift has <em>the same</em> amount of bias. It only spreads the favored indices over the whole range. So it is the faster choice, and not a fairer one.</p>
<p>How much does it matter? With 32 random bits and 1,000,000 orders, each index gets 4,294 or 4,295 of the values, a difference of about 0.02%. For a test tool that is nothing. With 64 random bits it is too small to ever measure. To remove it completely, reject the few values of r that cause it and draw again. Lemire's method does that on top of the multiplication, and almost never has to divide. <code>std::uniform_int_distribution</code> in libstdc++ uses it when the generator gives full 32-bit or 64-bit numbers.</p>

<h3 id="sec-set-say">The Set in an Interview</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "A hash table gives me insert and delete, but it has gaps, so I can't pick a uniformly random element in O(1). An array without gaps can: a random index is a random element. So I keep the IDs packed in an array. To delete, I move the last element into the hole and shrink the count, which is fine because a set has no order. The delete gets an ID, so I also keep a hash table from ID to index, and I must remember to update the entry of the element that I moved. All three operations are O(1). Both arrays are allocated at startup, so nothing allocates later. For the index I'd multiply and shift instead of using modulo. It has the same tiny bias, but it avoids a division."</div>

<p class="refs">References: Lemire, Fast Random Integer Generation in an Interval, ACM Transactions on Modeling and Computer Simulation, 2019 · libstdc++ 15 header <code>bits/uniform_int_dist.h</code> (<code>_S_nd</code>) · both structures were tested against standard containers with 300,000 and 500,000 random operations, GCC 15.2, <code>-std=c++20 -O2</code> and again with AddressSanitizer</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A ring buffer of the last 500 quotes has been running for days, and its 32-bit counters have just overflowed. Compute its size, and the slots of the oldest quote, of the quote at i = 250 and of the newest quote. Then show what would go wrong with a capacity of 500 slots and <code>%</code> instead of a mask.</p><p>Given:</p><ul><li>Capacity 512 slots, mask 511</li><li><code>head</code> = 4,294,967,100 and <code>tail</code> = 304, both <code>uint32_t</code> and never masked when stored</li><li>2<sup>32</sup> = 4,294,967,296</li><li>i counts from 0 at the oldest quote, and quote i is in slot (head + i) &amp; 511</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Size.</strong> The subtraction wraps, so add 2<sup>32</sup> once.<div class="math chain"><span>\(\displaystyle n = 304 - 4{,}294{,}967{,}100 + 2^{32} \)</span><span>\(\displaystyle = \mathbf{500}\ \textbf{quotes} \)</span></div>The ring is at its limit of 500, which is right for one that has been running for days.</li>
<li><strong>The oldest, i = 0.</strong> 2<sup>32</sup> is a multiple of 512, and <code>head</code> is 196 below it. So the slot is 196 below a multiple of 512.<div class="math chain"><span>\(\displaystyle 4{,}294{,}967{,}100 \bmod 512 \)</span><span>\(\displaystyle = 512 - 196 \)</span><span>\(\displaystyle = \mathbf{316} \)</span></div></li>
<li><strong>The quote at i = 250.</strong> The sum overflows to a small number, and the mask leaves it as it is.<div class="math chain"><span>\(\displaystyle 4{,}294{,}967{,}100 + 250 - 2^{32} \)</span><span>\(\displaystyle = \mathbf{54} \)</span></div>Check it from the other side: 196 quotes fill slots 316 to 511, and quote 196 is in slot 0, so quote 250 is in slot 250 − 196 = 54.</li>
<li><strong>The newest, i = 499.</strong> It is at <code>tail</code> − 1 = 303, so in slot 303 &amp; 511 = <strong>303</strong>. The slots in use are 316 to 511 and 0 to 303, which is 196 + 304 = 500 slots.</li>
<li><strong>With 500 slots and <code>%</code>.</strong> The last counter value before the overflow is 4,294,967,295. Since 4,294,967,000 is a multiple of 500, it goes to slot 295. The next value is 0, which goes to slot 0 and not to slot 296. So at the overflow the sequence jumps. Slots 296 to 499 hold the oldest quotes and should be written next. Instead, slots 0 to 295 are, and each quote there is lost after only 296 newer ones have arrived, although it should survive until the 500th. It happens once in 4 billion quotes, and no short test will find it. 2<sup>32</sup> is a multiple of every power of two up to itself, so a capacity of 512 never jumps.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A load generator picks a random session out of a packed array with <code>ids[r % count]</code>. Exactly how unfair is it, which sessions are favored, and does <code>uint64_t(r) * count &gt;&gt; 32</code> fix it? Say what you would do if the picks had to be exactly uniform.</p><p>Given:</p><ul><li><code>count</code> = 5,000,000 sessions</li><li>r is a uniform 32-bit random number, so it has 2<sup>32</sup> = 4,294,967,296 equally likely values</li><li>Second case to compare: r has 64 bits, with 2<sup>64</sup> ≈ 1.845 × 10<sup>19</sup> values</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Divide the values among the sessions.</strong><div class="math chain"><span>\(\displaystyle 4{,}294{,}967{,}296 \)</span><span>\(\displaystyle = 858 \times 5{,}000{,}000 + 4{,}967{,}296 \)</span></div>Each session gets 858 values, and 4,967,296 values are left over. Each of those goes to a different session.</li>
<li><strong>Who is favored.</strong> With <code>%</code>, the leftover values are the last ones, and they land on the lowest indices. So sessions 0 to 4,967,295 are picked with 859 values each, and only the last 5,000,000 − 4,967,296 = <strong>32,704 sessions</strong> with 858.</li>
<li><strong>How much.</strong><div class="math chain"><span>\(\displaystyle \frac{859\ \text{values}}{858\ \text{values}} - 1 \)</span><span>\(\displaystyle = \frac{1}{858} \)</span><span>\(\displaystyle \approx \mathbf{0.12\%} \)</span></div>A favored session is 0.12% more likely than one of the others. A load test would never notice, and a statistical test with enough picks would.</li>
<li><strong>Multiply and shift.</strong> It doesn't fix that. The same 2<sup>32</sup> values still have to go to 5,000,000 sessions, so each gets 858 or 859 again, and just as many get 859. The sessions with 858 are now spread over the whole array and not all at the end. The reason to use it is speed: a multiplication of a few cycles replaces a division.</li>
<li><strong>64 random bits.</strong> The relative difference is at most one value in each session's share.<div class="math chain"><span>\(\displaystyle \frac{5{,}000{,}000}{1.845 \times 10^{19}} \)</span><span>\(\displaystyle \approx \mathbf{2.7 \times 10^{-13}} \)</span></div>No experiment could detect that. The product needs 128 bits, which is still one <code>mul</code> instruction on x86-64.</li>
<li><strong>Exactly uniform.</strong> The number of accepted values must be a multiple of <code>count</code>. So reject 4,967,296 of the 32-bit values and draw again when one of them comes up. Lemire's method finds out from the low half of the product whether r is one of those, and it needs a division only in the rare case where that is in doubt. With this count the plain version would reject 4,967,296 / 4,294,967,296 ≈ 0.12% of the draws, so the average cost hardly changes.</li>
</ol>`
      }
    ]
  }
}
]);
