/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   The Busiest Point: Sweeping Over Ranges.
   Code checked with GCC 15.2 and libstdc++ 15 on x86-64 Linux (WSL2). Drawings
   are in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-sweep",
  region: "hotds",
  title: "The Busiest Point: Sweeping Over Ranges",
  sections: [
    { id: "problem", label: "The Problem: Street Lamps" },
    { id: "shape", label: "Spot the Shape" },
    { id: "simple", label: "The Simple Version: A Counter for Every Point" },
    { id: "edges", label: "Only the Edges Matter" },
    { id: "room", label: "Who Is Who Doesn't Matter" },
    { id: "merge", label: "Two Sorted Arrays, Two Pointers" },
    { id: "ties", label: "On a Tie, the End Goes First" },
    { id: "best", label: "When to Update the Best, and When to Stop" },
    { id: "final", label: "The Final Design" },
    { id: "trace", label: "Trace: Seven Lamps" },
    { id: "interview", label: "The Short Answer" }
  ],
  body: String.raw`
<p>Many ranges lie on one long line, and we want the point where most of them overlap. The line has a billion points, and at nearly all of them nothing changes. This page follows the <a href="#/hot-design">six steps</a> and ends with two sorted arrays and three numbers.</p>

<h3 id="sec-problem">The Problem: Street Lamps</h3>
<p>A street has up to 100,000 lamps, and at least one. Each is given as a pair, left and right, and lights every integer point from left to right, both included. Positions go from 0 to 1,000,000,000. We return the point that is lit by the most lamps, and if several points tie, the smallest of them.</p>

<h3 id="sec-shape">Spot the Shape</h3>
<p>Ranges come in, and one point goes out. The question is how many ranges overlap there. In other problems the lamps are meetings and the question is how many rooms they need, or they are orders with a time of entry and a time of cancellation, and we want the largest number that were open at once. "At the same time", "at most how many", and "the busiest" are the words to look for.</p>
<div class="anim" data-anim="hp-i-shape"></div>
<p>A better-known problem looks almost the same: merging intervals. It joins ranges that overlap into one longer range, so 3–5 and 4–5 become 3–5. What it forgets on the way is that two lamps were there. That is fine when the question is which parts of the street are lit. Here <strong>the count is the whole point</strong>, so merging would throw the answer away.</p>

<h3 id="sec-simple">The Simple Version: A Counter for Every Point</h3>
<p>Give every point a counter, and let each lamp add 1 to all the points that it lights:</p>
<pre><code>struct Lamp { int left, right; };

int busiest_simple(const std::vector&lt;Lamp&gt;&amp; lamps, int last) {     <span class="cm">// points 0 to last</span>
  std::vector&lt;int&gt; lit(last + 1);               <span class="cm">// one counter per point</span>
  for (const Lamp&amp; l : lamps)
    for (int p = l.left; p &lt;= l.right; ++p) ++lit[p];
  return std::max_element(lit.begin(), lit.end()) - lit.begin();   <span class="cm">// the first maximum</span>
}</code></pre>
<div class="anim" data-anim="hp-i-counters"></div>
<p>It is correct, and it is good for tests on a short street. On the real one, a billion counters of 4 B take 4 GB, and most of them belong to points where nothing ever changes. The time can be even worse, because a single long lamp can add 1 about a billion times.</p>

<h3 id="sec-edges">Only the Edges Matter</h3>
<p>Walk along the street and watch the count. Between two edges of lamps it stays the same, however far apart they are. It goes up where a lamp starts, and down where one stops. So instead of a count for every point, <strong>keep only the places where the count changes</strong>.</p>
<p>A lamp starts at left, so the count goes up by 1 there. Where does it go down? Not at right, because that point is still lit. The first point without the lamp is right + 1, so the −1 belongs there.</p>
<div class="anim" data-anim="hp-i-edges"></div>
<p>That is two events per lamp, so 100,000 lamps make 200,000 events, and this is the bound. It depends on the number of lamps and not on the length of the street. The count at any point is the sum of all the changes up to that point, so going through the events in order, with one running count, visits every value that the count ever has.</p>

<h3 id="sec-room">Who Is Who Doesn't Matter</h3>
<p>To go through the events in order, they have to be sorted. Must a lamp's start stay connected to its end for that? Ask which step would read the connection. Picture a room with a door, and somebody at the door who wants to know how many people are inside. They count everyone who walks in and everyone who walks out. The number inside is the walk-ins so far minus the walk-outs so far. Which of the people who came in has just left makes no difference to it.</p>
<div class="anim" data-anim="hp-i-room"></div>
<p>It is the same with the lamps. A −1 is a −1, whichever lamp it came from. So <strong>none of the events need to stay together</strong>, and the pairs can be taken apart: one array <code>on</code> with all the lefts, and one array <code>off</code> with all the values right + 1. Each is sorted on its own.</p>
<div class="anim" data-anim="hp-i-apart"></div>
<p>With one array of events, each would need a mark that says whether it is a start or an end, and the sort would have to compare the marks too. With two arrays the mark is the array itself, and what gets sorted is plain 32-bit integers.</p>

<h3 id="sec-merge">Two Sorted Arrays, Two Pointers</h3>
<p>Now the events have to come in one common order, and they are in two sorted arrays. That is the situation of the merge step in merge sort. Each array has its own pointer to its next event: <code>i</code> in <code>on</code>, and <code>j</code> in <code>off</code>. Compare the two, take the smaller one, and move <strong>only the pointer of the array it was taken from</strong>. The other event hasn't happened yet, so it has to be there for the next comparison.</p>
<div class="anim" data-anim="hp-i-merge"></div>
<p>The comparison is not between a lamp's start and its own end. That one would be useless, since every lamp starts before it ends. It asks what happens next on the street: does another lamp go on, or does one of those that are on go off? The two usually belong to different lamps, and after the sorts nobody knows which ones.</p>

<h3 id="sec-ties">On a Tie, the End Goes First</h3>
<p>What if the next start and the next end are at the same point? The end at 6 comes from a lamp whose last lit point is 5. At point 6 it is off. The start at 6 is a lamp that is on at 6. So the two are never on together, and the −1 has to come before the +1. Otherwise the count includes, for a moment, a lamp that is already off, and that moment could be taken for the maximum.</p>
<div class="anim" data-anim="hp-i-tie"></div>
<p>In the code this is one character. A start is taken only if it is <strong>strictly smaller</strong> than the next end, so on equal values the end is taken.</p>

<h3 id="sec-best">When to Update the Best, and When to Stop</h3>
<p>After each start, compare the count with the best one so far. Ends don't need this check, because they only lower the count. Update only when the count is <strong>strictly bigger</strong>. Points are visited from left to right, so if a later point reaches the same count, the one we already have is smaller, and the problem asks for the smallest. With "at least as big" the largest one would win. And the answer is always a left edge. The count can only go up there, so the first point with the highest count is one.</p>
<p>Several lamps can start at the same point. Then the count goes up in steps of 1 at that point, and the steps on the way are too low. That does no harm, since the last one is right, and it is the largest.</p>
<p>The walk ends when the starts run out. Ends are still left, always at least one, but they can only turn lamps off. The same fact keeps <code>j</code> inside its array. As long as there is a next start, its own lamp's end is larger than it, and the walk stops taking ends before it gets there. So the loop has to check only <code>i</code>.</p>

<h3 id="sec-final">The Final Design</h3>
<pre><code><span class="cm">// on[i] = left, off[i] = right + 1</span>
int busiest_point(int* on, int* off, size_t n) {   <span class="cm">// n &gt;= 1</span>
  std::sort(on, on + n);
  std::sort(off, off + n);
  int count = 0, best = 0, at = 0;
  for (size_t i = 0, j = 0; i &lt; n; ) {
    if (on[i] &lt; off[j]) {                       <span class="cm">// on a tie, the end goes first</span>
      if (++count &gt; best) { best = count; at = on[i]; }
      ++i;
    } else { --count; ++j; }
  }
  return at;
}</code></pre>
<p>The memory is two arrays of 100,000 × 4 B, 800,000 B in all. They are allocated once at startup and <a href="#/hot-method/prefault">written to</a> then. The caller fills them while it reads the lamps, and <code>std::sort</code> works in place, so the call doesn't allocate. The sorts are O(n log n), and the walk takes at most 2n steps through two arrays in order, which is the pattern that caches and prefetchers like best.</p>
<p>So the sorts are the slow part. A radix sort replaces them with a fixed number of passes, and makes the whole function linear in n. It needs a second buffer to write into, and that is no problem here: one of 100,000 × 4 B serves both arrays, allocated at startup like the rest. The positions need 30 bits, so 3 passes of 10 bits each are enough.</p>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>What happens</th></tr></thead>
<tbody>
<tr><td>One lamp</td><td>The count reaches 1 at its left edge, and that point is returned.</td></tr>
<tr><td>A lamp with left = right</td><td>It lights one point. Its end is at left + 1, so it still comes after its start.</td></tr>
<tr><td>Lamps that touch, such as 3–5 and 6–9</td><td>The end at 6 goes first, and the count doesn't reach 2.</td></tr>
<tr><td>Several points with the highest count</td><td>The first one is kept, because a later one isn't strictly bigger.</td></tr>
<tr><td>Identical lamps</td><td>Each one counts. Equal values in an array are separate events.</td></tr>
<tr><td>A lamp that ends at 1,000,000,000</td><td>right + 1 is 1,000,000,001, which fits in a signed 32-bit integer.</td></tr>
<tr><td>No lamps</td><td>Not allowed by the problem. The function would return 0, which looks like a real point, so a caller that can have no lamps must check first.</td></tr>
</tbody>
</table></div>
<p>What we gave up, or rely on:</p>
<ul>
<li>The pairs are gone. The function can say where the busiest point is, and not which lamps light it. That takes one more pass over the original lamps.</li>
<li>All lamps must be known before the walk. If lamps are added and removed between questions, the sorted arrays would have to change each time, and another structure is needed.</li>
<li>Both arrays are reordered by the call.</li>
</ul>

<h3 id="sec-trace">Trace: Seven Lamps</h3>
<p>The lamps are the ones from the first picture, 3–5, 4–5, 5–8 and four times 7–7. The sorted starts are 3 4 5 7 7 7 7, and the sorted ends are 6 6 8 8 8 8 9.</p>
<div class="anim" data-anim="hp-i-trace"></div>
<p>Only two of the seven ends were ever taken. The best count was 3 at point 5 for most of the walk, and the four short lamps at 7 raised it to 5.</p>

<h3 id="sec-interview">The Short Answer</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "Each lamp turns on at its left and off at right plus 1. I put the lefts in one array and the right-plus-ones in another, allocated once up front, and sort both. Then I walk them with two pointers, like a merge. A start adds 1 and an end subtracts 1, and on a tie the end goes first. I keep a running count and update the best point only when the count is strictly bigger, so ties keep the smallest point. It's n log n for the sorts and one pass after, and I never touch the billion empty positions."</div>

<p class="refs">References: the code was compared with the simple version on 20,000 random sets of lamps on short streets, with many ties and touching lamps, and run on the edges in the table, GCC 15.2, <code>-std=c++20 -O2</code>, and again with AddressSanitizer and UndefinedBehaviorSanitizer · allocations were counted by replacing <code>operator new</code> (none, also with 100,000 lamps)</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A trading system wants to know when it had the most open orders. Run this page's algorithm by hand on the six orders below. Give the two sorted arrays and every step of the walk, then the answer. What would come out if starts went first on a tie?</p><p>Given:</p><ul><li>Each order is open from its first to its last µs, both included</li><li>Order A: 120 to 480</li><li>Order B: 200 to 310</li><li>Order C: 311 to 900</li><li>Order D: 250 to 310</li><li>Order E: 480 to 700</li><li>Order F: 305 to 650</li><li>If several times tie, report the earliest</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>The arrays.</strong> An order is no longer open 1 µs after its last one, so each end is moved by 1. Each array is sorted on its own.
<ul><li><code>on</code>: 120 200 250 305 311 480</li><li><code>off</code>: 311 311 481 651 701 901</li></ul></li>
<li><strong>The walk.</strong> A start is taken only if it is strictly smaller than the next end.
<div class="tbl"><table><thead><tr><th>Next start (µs)</th><th>Next end (µs)</th><th>Taken</th><th>Open orders after</th><th>Best so far</th></tr></thead><tbody>
<tr><td>120</td><td>311</td><td>start</td><td>1</td><td>1 at 120 µs</td></tr>
<tr><td>200</td><td>311</td><td>start</td><td>2</td><td>2 at 200 µs</td></tr>
<tr><td>250</td><td>311</td><td>start</td><td>3</td><td>3 at 250 µs</td></tr>
<tr><td>305</td><td>311</td><td>start</td><td>4</td><td>4 at 305 µs</td></tr>
<tr><td>311</td><td>311</td><td>end, because of the tie</td><td>3</td><td>4 at 305 µs</td></tr>
<tr><td>311</td><td>311</td><td>end, because of the tie</td><td>2</td><td>4 at 305 µs</td></tr>
<tr><td>311</td><td>481</td><td>start</td><td>3</td><td>4 at 305 µs</td></tr>
<tr><td>480</td><td>481</td><td>start</td><td>4</td><td>4 at 305 µs, since 4 is not strictly bigger</td></tr>
</tbody></table></div>
The starts have run out, so the walk is over after 8 steps. Four of the six ends were never taken.</li>
<li><strong>The answer.</strong> <strong>305 µs, with 4 open orders.</strong> A, B, D and F are open then. At 480 µs there are 4 again (A, C, E and F), and the earlier time is kept.</li>
<li><strong>With starts first.</strong> At the tie, the start at 311 would be taken while the count is still 4. That makes 5, and the result would be <strong>311 µs with 5 open orders</strong>. That is wrong. B and D were open for the last time at 310 µs, and at 311 µs only A, C and F are open.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A scheduler has finished planning a day of simulation jobs on one large server. Find the highest total memory that is in use at any moment, and the earliest time at which it is reached. Change this page's design as little as possible, and say which of its arguments still hold. Write the code, give its memory for the largest input, and run it on the trace.</p><p>Given:</p><ul><li>1 to 250,000 jobs. Job k uses w MiB from second s up to, but not including, second e, with s &lt; e</li><li>s and e are from 0 to 86,400, and w is an integer from 1 to 65,536</li><li>Times and weights are integers, and sorting may use <code>std::sort</code></li><li>Trace, with each job as (s, e, w): (0, 40, 24,000), (10, 90, 8,000), (40, 70, 30,000), (55, 120, 12,000), (70, 100, 20,000)</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>What is different.</strong> An event no longer changes the total by 1. It changes it by the memory of its job. Also, the end is already exclusive here, so there is no + 1: at second e the memory is free.</li>
<li><strong>Can the pairs still be taken apart?</strong> Yes, but not as far. The total is all the memory that was taken so far minus all that was given back so far, so a start still doesn't need to know its own end. But each event needs its own weight. So there are still two arrays, sorted separately, and every element is a time together with a weight.</li>
<li><strong>Keep the sort simple.</strong> Put the time in the upper 32 bits of a <code>uint64_t</code> and the weight in the lower 32 bits. Then sorting plain integers sorts by time. Events at the same time in the same array come in order of weight, and their order doesn't matter.</li>
<li><strong>Ties.</strong> The end goes first, for the same reason as before: a job that ends at 40 has given its memory back when another one starts at 40. The comparison must look only at the time. If the whole integers were compared, a light start would be taken before a heavy end at the same second.</li>
<li><strong>The sum.</strong> If all jobs run at once with the largest weight, the total is:<div class="math chain"><span>\(\displaystyle S = 250{,}000\ \text{jobs} \times \frac{65{,}536\ \text{MiB}}{1\ \text{job}} \)</span><span>\(\displaystyle = 16{,}384{,}000{,}000\ \text{MiB} \)</span></div>That doesn't fit in 32 bits, so the running total is 64 bits wide.</li>
<li><strong>The code.</strong>
<pre><code><span class="cm">// on[i] = s &lt;&lt; 32 | w, off[i] = e &lt;&lt; 32 | w</span>
struct Peak { int64_t mib; uint32_t at; };

Peak peak_memory(uint64_t* on, uint64_t* off, size_t n) {
  std::sort(on, on + n);
  std::sort(off, off + n);
  int64_t sum = 0;
  Peak p{0, 0};
  for (size_t i = 0, j = 0; i &lt; n; ) {
    if (on[i] &gt;&gt; 32 &lt; off[j] &gt;&gt; 32) {           <span class="cm">// times only, on a tie the end goes first</span>
      sum += uint32_t(on[i]);
      if (sum &gt; p.mib) p = {sum, uint32_t(on[i] &gt;&gt; 32)};
      ++i;
    } else {
      sum -= uint32_t(off[j++]);
    }
  }
  return p;
}</code></pre></li>
<li><strong>What still holds.</strong> Stopping when the starts run out is right, because ends still only lower the total. Checking for the best after each start is right too. Several starts at the same second raise the total in steps, and since every weight is positive, the last step is the largest. With negative weights both arguments would fail.</li>
<li><strong>Memory.</strong> Two arrays with 250,000 events each are 500,000 events, allocated once:<div class="math chain"><span>\(\displaystyle M = 500{,}000\ \text{events} \times \frac{8\ \text{B}}{1\ \text{event}} \)</span><span>\(\displaystyle = \mathbf{4{,}000{,}000}\ \textbf{B} \)</span></div></li>
<li><strong>The trace.</strong>
<div class="tbl"><table><thead><tr><th>Time (s)</th><th>Event</th><th>Total after (MiB)</th><th>Best so far</th></tr></thead><tbody>
<tr><td>0</td><td>start, 24,000 MiB</td><td>24,000</td><td>24,000 MiB at 0 s</td></tr>
<tr><td>10</td><td>start, 8,000 MiB</td><td>32,000</td><td>32,000 MiB at 10 s</td></tr>
<tr><td>40</td><td>end, 24,000 MiB</td><td>8,000</td><td>32,000 MiB at 10 s</td></tr>
<tr><td>40</td><td>start, 30,000 MiB</td><td>38,000</td><td>38,000 MiB at 40 s</td></tr>
<tr><td>55</td><td>start, 12,000 MiB</td><td>50,000</td><td>50,000 MiB at 55 s</td></tr>
<tr><td>70</td><td>end, 30,000 MiB</td><td>20,000</td><td>50,000 MiB at 55 s</td></tr>
<tr><td>70</td><td>start, 20,000 MiB</td><td>40,000</td><td>50,000 MiB at 55 s</td></tr>
</tbody></table></div>
The peak is <strong>50,000 MiB at 55 s</strong>. With starts first, the total at 40 s would be 24,000 + 8,000 + 30,000 = 62,000 MiB, and the scheduler would believe that the plan needs a larger server.</li>
<li><strong>Another way.</strong> A day has only 86,401 different seconds. One array with a change for each second needs 86,401 × 8 B = 691,208 B and no sort at all: add w at s, subtract it at e, and walk the array once. It is less memory than the two arrays and linear time. The sweep is for the case where the line is much longer than the number of events, like the billion points on this page, and here it isn't.</li>
</ol>`
      }
    ]
  }
}
]);
