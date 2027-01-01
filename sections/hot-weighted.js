/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   Weighted Random Pick with a Fenwick Tree.
   Code checked with GCC 15.2 on x86-64 Linux. Drawings are in js/hotpath.js.
   Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-weighted",
  region: "hotds",
  title: "Weighted Random Pick with a Fenwick Tree",
  sections: [
    { id: "problem", label: "The Problem: Bigger Orders, Better Odds" },
    { id: "line", label: "Lay the Weights on a Line" },
    { id: "totals", label: "The Simple Version: Running Totals" },
    { id: "wrong", label: "What Is Wrong: One Change Moves Everything After It" },
    { id: "blocks", label: "Store Sums of Blocks" },
    { id: "sum", label: "Adding Up the First i Elements" },
    { id: "update", label: "Changing One Weight" },
    { id: "find", label: "Who Owns a Roll?" },
    { id: "delete", label: "Insert and Delete" },
    { id: "final", label: "The Final Design" },
    { id: "alias", label: "If the Weights Never Change" },
    { id: "interview", label: "In an Interview" }
  ],
  body: String.raw`
<p>This page continues the <a href="#/hot-packed/set">packed set</a>. Everything there stays: the array of IDs without holes, and the table from ID to index. Only the pick changes, and that one change needs a new data structure. The Fenwick tree looks like a trick when you see its code first, so here it comes last, after the reasons for it.</p>

<h3 id="sec-problem">The Problem: Bigger Orders, Better Odds</h3>
<p>An order waits at the exchange until somebody trades with it. Its quantity is counted in <em>lots</em>, the units in which the instrument is traded. An <strong>execution</strong> is a trade against a waiting order, and it can be for all of the order's lots or only some of them. If an order for 90 lots is executed for 5 lots, those 5 are traded, and the order stays with the other 85. It is removed only when no lots are left.</p>
<p>We simulate an exchange and want realistic executions. An order for 90 lots should be executed more often than an order for 10 lots, nine times as often. So pick an order at random, with a probability <strong>proportional to its quantity</strong>. The quantities change all the time: every execution makes one smaller, orders are added, and orders are cancelled.</p>
<p>Each pick must be an independent random draw. Nine out of ten picks should be the big order on average, and the next pick must not depend on the ones before it.</p>

<h3 id="sec-line">Lay the Weights on a Line</h3>
<p>A random generator gives numbers that are all equally likely. We need orders that are not. The way from one to the other is to let each order own as many numbers as it has lots.</p>
<p>Put the quantities end to end on a line. With A at 90 and B at 10, A covers the numbers 0 to 89 and B covers 90 to 99. Roll a whole number from 0 to total − 1, and see who owns it. Each number is equally likely, and A owns 90 of the 100, so A is picked with probability 90 / 100.</p>
<div class="anim" data-anim="hp-line"></div>

<h3 id="sec-totals">The Simple Version: Running Totals</h3>
<p>To find the owner we have to know where each order begins and ends on the line. Storing the end is enough, because each order begins where the one before it ends. The end of an order is its <strong>running total</strong>: its own quantity plus the quantities of all the orders before it. A's running total is 90. B's running total is 90 + 10 = 100.</p>
<p>A running total is the first number that the order <em>doesn't</em> own. A's running total is 90, and A owns 0 to 89. B's running total is 100, and B owns 90 to 99. So an order's numbers are all less than its own running total.</p>
<p>Weights are never negative, so the running totals never go down. They are a sorted array, and a sorted array can be searched by halving. The owner of a roll is the <strong>first order whose running total is greater than the roll</strong>. Here are the two rolls on either side of the border between A and B:</p>
<ul>
<li><strong>Roll 89:</strong> A's running total, 90, is greater than 89. A is the first order, so A owns the roll.</li>
<li><strong>Roll 90:</strong> A's running total, 90, is equal to the roll and not greater, so A doesn't own it. B comes next. B's running total, 100, is greater than 90, so B owns the roll.</li>
</ul>
<p>In C++, <code>std::upper_bound</code> does this search: it finds the first element of a sorted array that is greater than a given value. With a million orders it takes about 20 steps.</p>

<h3 id="sec-wrong">What Is Wrong: One Change Moves Everything After It</h3>
<p>The pick is O(log n), and the array can be allocated at startup, so this is a good design as long as nothing changes. But suppose the first order, A, is executed for 5 lots: 5 of its 90 lots are traded. A isn't deleted. It stays with 85 lots, so its running total goes from 90 to 85. Every order after it now begins and ends 5 earlier, and B's running total goes from 100 to 95. So every running total has to be rewritten. With a million orders, that is up to a million writes for one execution.</p>
<p>The opposite extreme is to store only the weights themselves. Then a change is one write, and a pick has to add them up from the start, which is O(n) again. Running totals put all the work into the update, and plain weights put all of it into the pick. We need something in between, where both are O(log n).</p>

<h3 id="sec-blocks">Store Sums of Blocks</h3>
<p>A running total is expensive because it covers so much: the last one contains every weight, so every change affects it. A single weight is cheap to update, and it says very little. So store something in between: sums of a few neighboring weights. Three words are needed to describe that, and the rest of the page uses them all the time:</p>
<ul>
<li><strong>Element:</strong> one order's weight. Element 1 is the weight of the first order on the line, element 2 is the weight of the second, and so on. These are the inputs.</li>
<li><strong>Block:</strong> a group of elements next to each other, such as elements 5 and 6. What we store for a block is one number, the sum of its elements.</li>
<li><strong>Slot:</strong> one position in a second array, the array of sums. Each slot holds the sum of one block.</li>
</ul>
<p>So there are two arrays of the same length. Element 6 is the weight of one order. Slot 6 is a place in the other array, and it holds a sum of several weights. For the rest of the page, take eight orders with the weights 5, 3, 7, 2, 6, 4, 1 and 8 lots. The picture shows them with two of the blocks:</p>
<div class="anim" data-anim="hp-words"></div>
<p>Which blocks should we store? We want two things from them:</p>
<ul>
<li>Any running total can be put together from a few blocks.</li>
<li>Each element is in only a few blocks, so a change touches only a few numbers.</li>
</ul>
<p>Block lengths that are powers of two do this, because every number is a sum of a few different powers of two. That is what writing it in binary means. Take the running total of the first 6 elements. 6 is 4 + 2, so lay down a block of 4 and then a block of 2, from left to right:</p>
<ul>
<li>The block of 4 covers elements 1, 2, 3 and 4. Its sum is 5 + 3 + 7 + 2 = 17.</li>
<li>The block of 2 covers the next two, elements 5 and 6. Its sum is 6 + 4 = 10.</li>
</ul>
<p>The running total is 17 + 10 = 27. Each block is stored in the slot with the same number as the block's <em>last</em> element. The block of 4 ends at element 4, so its sum is in slot 4. The block of 2 ends at element 6, so its sum is in slot 6.</p>
<p>That is why slot 6 covers elements 5 and 6 and not all six: elements 1 to 4 are already in slot 4. The slot number says where the block ends, and the block reaches <em>back</em> from there. Slot 6 has a block of length 2, so count two elements back, beginning with element 6 itself: 6, then 5. The order doesn't matter for the sum, so we write it as "5 to 6".</p>
<p>How long is the block in a given slot? The longer pieces are laid down first, so the piece that ends at element 6 is the smallest power of two in 4 + 2, which is 2. In binary, 6 is <code>110</code>, and its smallest power of two is its lowest set bit. The same holds for every slot, which gives the rule for slot number i:</p>
<ul>
<li><strong>Where the block ends:</strong> at element i.</li>
<li><strong>How many elements it has:</strong> the value of the lowest set bit of i. The <em>value</em> of the bit is meant, not its position, so for <code>110</code> it is 2.</li>
</ul>
<p>An array of sums that follows this rule is a <strong>Fenwick tree</strong>. Here are all eight slots:</p>
<div class="tbl"><table>
<thead><tr><th>Slot number i</th><th>i in binary</th><th>Number of elements in the block (value of the lowest set bit)</th><th>Elements in the block (the last one is element i)</th><th>Sum stored in the slot, in lots</th></tr></thead>
<tbody>
<tr><td>1</td><td><code>1</code></td><td>1</td><td>1</td><td>5</td></tr>
<tr><td>2</td><td><code>10</code></td><td>2</td><td>1 to 2</td><td>5 + 3 = 8</td></tr>
<tr><td>3</td><td><code>11</code></td><td>1</td><td>3</td><td>7</td></tr>
<tr><td>4</td><td><code>100</code></td><td>4</td><td>1 to 4</td><td>5 + 3 + 7 + 2 = 17</td></tr>
<tr><td>5</td><td><code>101</code></td><td>1</td><td>5</td><td>6</td></tr>
<tr><td>6</td><td><code>110</code></td><td>2</td><td>5 to 6</td><td>6 + 4 = 10</td></tr>
<tr><td>7</td><td><code>111</code></td><td>1</td><td>7</td><td>1</td></tr>
<tr><td>8</td><td><code>1000</code></td><td>8</td><td>1 to 8</td><td>5 + 3 + 7 + 2 + 6 + 4 + 1 + 8 = 36</td></tr>
</tbody>
</table></div>
<p>Slots and elements are both numbered from 1 here. The number 0 has no set bit, so a slot 0 would have a block with no elements.</p>
<p>The picture shows the same thing. The elements are at the bottom, and each bar above them is one slot, drawn over the elements that it sums:</p>
<div class="anim" data-anim="hp-blocks"></div>
<p>It is called a tree because short blocks lie inside longer ones, but there are no nodes and no pointers. Each slot is one number, and the whole tree is one array with as many numbers as there are elements. The elements stay in their own array and don't know about it. So it can be allocated at startup, and nothing here ever calls <code>malloc</code>.</p>
<p>The code needs the value of the lowest set bit, and <code>i &amp; -i</code> gives it. Negating a number in binary flips all the bits and adds 1. The zeros below the lowest set bit become ones, and the added 1 carries through them and back into that bit's place. So <code>-i</code> has the same lowest set bit as <code>i</code>, and above it every bit is flipped. The AND keeps only the one bit that they share. For 6, that is <code>0110 &amp; 1010 = 0010</code>, which is 2.</p>

<h3 id="sec-sum">Adding Up the First i Elements</h3>
<p>To add up elements 1 to 7, begin at the end. Slot 7 is the block that ends at element 7, and it covers 1 element, 7 itself. Elements 1 to 6 are still missing, and 6 is 7 − 1. Slot 6 is the block that ends at element 6, and it covers 2 elements, 5 and 6. Now elements 1 to 4 are missing, and 4 is 6 − 2. Slot 4 covers exactly those. Then nothing is missing.</p>
<p>In general, slot i covers the last (i &amp; −i) elements of the ones we want. What is missing is elements 1 to i − (i &amp; −i), and subtracting the lowest set bit is the same as clearing it. So: <strong>add slot i, clear the lowest set bit, and repeat until i is 0.</strong></p>
<div class="anim" data-anim="hp-sum"></div>
<p>Each step clears one set bit, and a number up to n has at most log<sub>2</sub>(n) + 1 bits. So a sum over a million elements reads at most 20 slots.</p>

<h3 id="sec-update">Changing One Weight</h3>
<p>When element i changes by some amount, every block that contains it has to change by the same amount. Which blocks are those? The first is slot i, whose block ends at element i. The next one is always slot i + L, where L is the value of the lowest set bit of i. The slots in between, if there are any, can be skipped.</p>
<p>Take element 4 first, because it has slots to skip. 4 is <code>100</code>, so L is 4, and the next slot is 4 + 4 = 8:</p>
<ul>
<li><strong>Slots 5, 6 and 7 don't contain element 4.</strong> Their blocks are element 5, elements 5 to 6, and element 7. All of them begin after element 4.</li>
<li><strong>Slot 8 does.</strong> Its block is elements 1 to 8.</li>
</ul>
<p>Now element 5. 5 is <code>101</code>, so L is 1, and the next slot is 5 + 1 = 6. That is the very next slot, so there is nothing in between to skip. Slot 6 covers elements 5 to 6, so it does contain element 5. The same happens for every odd i, because L is then 1.</p>
<p>Here is why it works for every i:</p>
<ul>
<li><strong>The slots between i and i + L don't contain element i.</strong> Write such a slot as i + k, where k is at least 1 and less than L. The bits of i below L are all 0, so the lowest set bit of i + k is the lowest set bit of k, which is at most k. The block is at most k long and ends at element i + k, so it begins after element i. If L is 1, there is no such k, and no slot is skipped.</li>
<li><strong>Slot i + L does.</strong> Adding L to a number whose lowest set bit is L carries into a higher bit, so the lowest set bit of i + L is at least 2L. Its block ends at element i + L and is at least 2L long, so it reaches back over all of slot i's block.</li>
</ul>
<p>The same argument then continues from slot i + L. So: <strong>change slot i, add the lowest set bit, and repeat until i is past the end.</strong> For element 5 that gives slot 5, then 5 + 1 = 6, then 6 + 2 = 8. The last step skips slot 7, which holds only element 7. Look back at the picture of the bars: slots 5, 6 and 8 are the three bars above element 5.</p>
<div class="anim" data-anim="hp-update"></div>
<p>Each step moves the lowest set bit to a higher position, and there are at most log<sub>2</sub>(n) + 1 positions. So an update also touches at most 20 slots for a million elements.</p>

<h3 id="sec-find">Who Owns a Roll?</h3>
<p>We could find the owner with a binary search that calls <code>sum</code> at each step. That would be log n sums of log n steps each. But the blocks are already arranged by halves, so the search can walk through them directly, in one pass.</p>
<p>Keep a position p, which means "the roll is somewhere after the first p elements". Start with p = 0 and try the largest block first. If the block that follows p ends at or before the roll, the owner is further on: skip the whole block, and subtract its sum from the roll. Otherwise the owner is inside it, so stay, and try a block of half the size. When the size gets below 1, the owner is element p + 1.</p>
<p>Why is the block we need always there, in slot p + step? Because p only contains powers of two that are larger than the current step. So the lowest set bit of p + step is the step itself, and slot p + step covers exactly the elements p + 1 to p + step.</p>
<div class="anim" data-anim="hp-find"></div>
<p>The comparison is "less than or equal", because a roll equal to a block's sum is the first number <em>after</em> that block. The same choice means that an element with weight 0 is never picked, since it owns no numbers.</p>

<h3 id="sec-delete">Insert and Delete</h3>
<p>The set is packed, so an insert goes to the end, and a delete moves the last element into the hole. The tree has to follow. The array starts at index 0 and the tree at 1, so the element at index k in the array is element k + 1 in the tree.</p>
<p>An insert is one update: add the new quantity at the new position. An execution is one update as well: subtract the executed quantity. A delete changes the weights at two positions, so it takes two updates:</p>
<ol>
<li>At the hole, the deleted weight goes away and the last element's weight comes in. Add (last weight − deleted weight).</li>
<li>At the last position there is no element any more. Subtract the last weight.</li>
</ol>
<p>Then move the element in the array, and update the moved ID's entry in the table, as on the <a href="#/hot-packed/where">page before</a>. If the deleted element is itself the last one, step 1 adds 0 and step 2 alone does the work, so the code needs no special case.</p>

<h3 id="sec-final">The Final Design</h3>
<p>The tree is three short loops:</p>
<pre><code>struct Fenwick {
  uint32_t n;
  std::vector&lt;uint64_t&gt; t;                      <span class="cm">// t[1 .. n], t[0] unused</span>
  explicit Fenwick(uint32_t n) : n(n), t(n + 1) {}

  void add(uint32_t i, int64_t d) { for (; i &lt;= n; i += i &amp; -i) t[i] += d; }
  uint64_t sum(uint32_t i) { uint64_t r = 0; for (; i; i -= i &amp; -i) r += t[i]; return r; }
  uint32_t find(uint64_t r) {          <span class="cm">// owner of roll r, 0 &lt;= r &lt; total</span>
    uint32_t p = 0;
    for (uint32_t st = std::bit_floor(n); st; st &gt;&gt;= 1)
      if (p + st &lt;= n &amp;&amp; t[p + st] &lt;= r) { p += st; r -= t[p]; }
    return p + 1;
  }
};</code></pre>
<p>And these are the operations of the set, as members of a class that has the tree, the two arrays and the table:</p>
<pre><code><span class="cm">// ids, qty: the packed arrays. count: elements in use. pos: ID to index. w: Fenwick</span>
void insert(uint64_t id, uint32_t q) {
  ids[count] = id;  qty[count] = q;  pos.insert(id, count);
  w.add(++count, q);                            <span class="cm">// index count-1 is tree element count</span>
}
void erase(uint64_t id) {
  uint32_t hole = pos.find(id)-&gt;index, last = --count;
  w.add(hole + 1, int64_t(qty[last]) - int64_t(qty[hole]));
  w.add(last + 1, -int64_t(qty[last]));
  ids[hole] = ids[last];  qty[hole] = qty[last];
  pos.find(ids[hole])-&gt;index = hole;            <span class="cm">// the moved ID</span>
  pos.erase(pos.find(id));
}
uint64_t pick(uint64_t roll) { return ids[w.find(roll) - 1]; }   <span class="cm">// 0 &lt;= roll &lt; total</span></code></pre>
<p>The roll has to be uniform from 0 to total − 1, and the total is <code>w.sum(count)</code>. If n is a power of two it is simply <code>w.t[n]</code>, because that slot covers everything. Turn random bits into the roll as shown in <a href="#/hot-packed/bias">Turning Random Bits into an Index</a>. Use 64 random bits for it, since a total quantity can be much larger than a number of orders.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Tree work</th><th>Steps for 1,000,000 orders, at most</th><th>Allocations</th></tr></thead>
<tbody>
<tr><td><code>pick</code></td><td>1 search</td><td>20 steps</td><td>none</td></tr>
<tr><td>execute part of an order</td><td>1 update</td><td>20 steps</td><td>none</td></tr>
<tr><td><code>insert</code></td><td>1 update</td><td>20 steps</td><td>none</td></tr>
<tr><td><code>erase</code></td><td>2 updates</td><td>40 steps</td><td>none</td></tr>
</tbody>
</table></div>
<p>A tree for a million orders is 8 MB, more than an L2 cache holds. But a search always begins with the same few large blocks, so those stay in the cache, and its last steps are next to each other in memory. The misses are in the middle.</p>
<p>What we gave up: picking is no longer O(1) as in the unweighted set, every change of a quantity costs a walk through the tree, and the capacity is fixed.</p>

<h3 id="sec-alias">If the Weights Never Change</h3>
<p>The tree is there for the updates. If the weights are fixed, running totals with a binary search are simpler and just as fast. And there is something faster still, the <strong>alias method</strong>. It cuts the line of weights into n pieces of equal length and arranges them so that each piece belongs to at most two elements. A pick chooses a piece at random, all equally likely, and then decides between its two owners with a second random number. That is O(1) for a pick, after an O(n) setup. One changed weight means doing the setup again, which is why it doesn't help here.</p>

<h3 id="sec-interview">In an Interview</h3>
<p>Nobody invents the Fenwick tree at a whiteboard, and nobody expects you to. What you can show is how you get to the point where you need it, and that you know what it does.</p>
<div class="callout"><strong>Say It in an Interview.</strong> "I lay the quantities end to end on a line, roll a number below the total, and pick whoever owns it. Running totals are sorted, so a binary search finds the owner in O(log n). But when one quantity changes, all the later totals change, so updates are O(n), and here quantities change on every execution. So I'd use a Fenwick tree: it stores sums of power-of-two blocks instead of full running totals, and both the update and the search are O(log n). It's one array of numbers, so it's allocated once. Deleting moves the last element into the hole, which is two tree updates and one table update. If the weights never changed, I'd use the alias method, with O(n) setup and O(1) per pick."</div>

<p class="refs">References: Fenwick, A New Data Structure for Cumulative Frequency Tables, Software: Practice and Experience, 1994 · Walker, An Efficient Method for Generating Discrete Random Variables with General Distributions, ACM Transactions on Mathematical Software, 1977 (the alias method) · the tree was tested against plain running sums with 210,000 random updates on 7 sizes, and the weighted set with 500,000 random inserts and deletes, GCC 15.2, <code>-std=c++20 -O2</code> and again with AddressSanitizer</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>Build a Fenwick tree by hand for eight resting orders, find the owner of a roll, and apply an execution and a cancel.</p><p>Given:</p><ul><li>Elements 1 to 8 have quantities 12, 4, 9, 1, 15, 6, 3 and 10 lots</li><li>Slot i holds the sum of the block that ends at element i, and its length is the value of the lowest set bit of i</li><li>The roll is 41, from the range 0 to total − 1</li><li>After the pick, an execution takes 7 lots from element 3</li><li>Then element 2 is cancelled, and the packed array moves the last element, number 8, into its place</li></ul><p>Give all eight slots at the start, the steps of the search, and every slot that each change writes.</p>`,
        a: String.raw`<ol class="steps">
<li><strong>The slots.</strong> Odd slots hold one element. Slots 2 and 6 hold two, slot 4 holds four, and slot 8 holds all of them.
<ul><li>Slot 1 = 12 lots, slot 3 = 9 lots, slot 5 = 15 lots, slot 7 = 3 lots</li><li>Slot 2 = 12 + 4 = 16 lots</li><li>Slot 6 = 15 + 6 = 21 lots</li><li>Slot 4 = 12 + 4 + 9 + 1 = 26 lots</li><li>Slot 8 = 12 + 4 + 9 + 1 + 15 + 6 + 3 + 10 = 60 lots</li></ul></li>
<li><strong>The search for roll 41.</strong> Start with p = 0.
<ul><li>Step 8: slot 8 holds 60, which is greater than 41. Stay at p = 0.</li><li>Step 4: slot 4 holds 26, which is at most 41. Now p = 4, and the roll is 41 − 26 = 15.</li><li>Step 2: slot 6 holds 21, which is greater than 15. Stay at p = 4.</li><li>Step 1: slot 5 holds 15, which is at most 15. Now p = 5, and the roll is 15 − 15 = 0.</li></ul>
The owner is element 5 + 1 = <strong>6</strong>. Check: the first five quantities add up to 12 + 4 + 9 + 1 + 15 = 41, so elements 1 to 5 own rolls 0 to 40, and 41 is the first roll of element 6.</li>
<li><strong>The execution.</strong> Element 3 loses 7 lots. The slots are 3, then 3 + 1 = 4, then 4 + 4 = 8.
<ul><li>Slot 3: 9 − 7 = <strong>2 lots</strong></li><li>Slot 4: 26 − 7 = <strong>19 lots</strong></li><li>Slot 8: 60 − 7 = <strong>53 lots</strong></li></ul></li>
<li><strong>The cancel, at the hole.</strong> Element 2's 4 lots go and element 8's 10 lots come in, so add 10 − 4 = 6 lots at element 2. The slots are 2, then 2 + 2 = 4, then 4 + 4 = 8.
<ul><li>Slot 2: 16 + 6 = <strong>22 lots</strong></li><li>Slot 4: 19 + 6 = <strong>25 lots</strong></li><li>Slot 8: 53 + 6 = 59 lots</li></ul></li>
<li><strong>The cancel, at the last position.</strong> Subtract element 8's 10 lots. The only slot is 8: 59 − 10 = <strong>49 lots</strong>.</li>
<li><strong>Check.</strong> The quantities are now 12, 10, 2, 1, 15, 6 and 3 lots, which add up to 49 lots, as slot 8 says. In the table, the ID that was element 8 must now point to element 2.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>An exchange simulator picks orders with probability proportional to their quantity. Your colleague wants to keep an array of running totals, "because rewriting an array is just a memory copy, and memory is fast". Check it with numbers. Then check a Fenwick tree under worst-case assumptions, and say when the colleague would be right.</p><p>Given:</p><ul><li>600,000 resting orders, and a running total is 8 B</li><li>400,000 quantity changes per second, on one thread, each at a random position, so on average half of the totals have to be rewritten</li><li>Rewriting totals in order reaches 20 GB/s (1 GB = 10<sup>9</sup> B)</li><li>For the tree, assume the worst: an update takes the largest possible number of steps, and every step is a DRAM access of 80 ns that can't overlap with the others</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Running totals, one change.</strong>First the bytes that one change rewrites, then the time for them.<div class="math chain"><span>\(\displaystyle b = \frac{600{,}000\ \text{totals}}{2} \times \frac{8\ \text{B}}{1\ \text{total}} \)</span><span>\(\displaystyle = 2{,}400{,}000\ \text{B} \)</span></div><div class="math chain"><span>\(\displaystyle t_{totals} = 2{,}400{,}000\ \text{B} \times \frac{1\ \text{s}}{20 \times 10^9\ \text{B}} \)</span><span>\(\displaystyle = \mathbf{120}\ \textbf{µs} \)</span></div></li>
<li><strong>Running totals, load on the thread.</strong><div class="math chain"><span>\(\displaystyle U_{totals} = \frac{400{,}000\ \text{changes}}{1\ \text{s}} \times \frac{120 \times 10^{-6}\ \text{s}}{1\ \text{change}} \)</span><span>\(\displaystyle = \mathbf{48} \)</span></div>One second of changes needs 48 seconds of work. Memory is fast, but not 48 times as fast as it would have to be, and the work can't be shared among 48 cores in a simple way, because the changes overlap.</li>
<li><strong>Fenwick tree, steps.</strong> An update visits at most one slot for each bit position of n. 2<sup>19</sup> = 524,288 is at most 600,000, and 2<sup>20</sup> = 1,048,576 is more, so the positions are 0 to 19. That is at most 20 steps.</li>
<li><strong>Fenwick tree, one change.</strong><div class="math chain"><span>\(\displaystyle t_{tree} = 20\ \text{steps} \times \frac{80\ \text{ns}}{1\ \text{step}} \)</span><span>\(\displaystyle = \mathbf{1.6}\ \textbf{µs} \)</span></div></li>
<li><strong>Fenwick tree, load on the thread.</strong><div class="math chain"><span>\(\displaystyle U_{tree} = \frac{400{,}000\ \text{changes}}{1\ \text{s}} \times \frac{1.6 \times 10^{-6}\ \text{s}}{1\ \text{change}} \)</span><span>\(\displaystyle = \mathbf{0.64} \)</span></div>It fits on one thread even under these assumptions. Reality is much better. The slots of an update don't depend on loaded data, only on i, so the core can have many of the misses in flight at once. The large blocks are used by almost every update and stay in the cache. And the average number of steps is about half of the maximum.</li>
<li><strong>When the colleague is right.</strong> When changes are rare compared with picks, or n is small. With 64 orders, all the running totals are 512 B, which is 8 cache lines, and rewriting them with SIMD takes a few nanoseconds. A simple loop over 64 numbers can also beat a tree search, whose branches are unpredictable. The crossover should be measured, and somewhere in the hundreds of elements is a fair first guess to test.</li>
</ol>`
      }
    ]
  }
}
]);
