/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   Everything Except a Window: Scanning from Both Ends.
   Code checked with GCC 15.2 and libstdc++ 15 on x86-64 Linux (WSL2). Drawings
   are in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-window",
  region: "hotds",
  title: "Everything Except a Window: Scanning from Both Ends",
  sections: [
    { id: "problem", label: "The Problem: Cut K Prices in a Row" },
    { id: "shape", label: "Spot the Shape" },
    { id: "simple", label: "The Simple Version: Rescan for Every Cut" },
    { id: "slide", label: "Two Prices Change, the Rest Is Read Again" },
    { id: "undo", label: "A Minimum Can't Be Undone" },
    { id: "suffix", label: "Scan Once from the Right" },
    { id: "prefix", label: "The Left Side Needs Two Numbers" },
    { id: "combine", label: "Every Cut, from Left to Right" },
    { id: "layout", label: "Min and Max Side by Side" },
    { id: "final", label: "The Final Design" },
    { id: "interview", label: "The Short Answer" }
  ],
  body: String.raw`
<p>We take a chunk out of an array and ask about everything that is left. There are about as many places for the chunk as there are elements, and looking at the rest again for each of them is far too slow. This page follows the <a href="#/hot-design">six steps</a> and ends with one pass from the right and one from the left.</p>

<h3 id="sec-problem">The Problem: Cut K Prices in a Row</h3>
<p>We have N prices, and have to remove exactly K of them, all in a row. Choose the place so that the largest remaining price minus the smallest remaining price is as small as possible, and return that gap.</p>
<div class="anim" data-anim="hp-w-shape"></div>

<h3 id="sec-shape">Spot the Shape</h3>
<p>The question is about <strong>everything except one contiguous chunk</strong>. What remains is then always two pieces, everything before the chunk and everything after it. So the answer can be put together from "everything before here" and "everything from here on". The chunk can be a maintenance window that is left out of a latency report, or one segment of a route that is closed.</p>
<p>There is a second sign. While the chunk moves, a running minimum or maximum would have to <strong>drop an element, and it can't</strong>. When that happens, prepare that side ahead of time, with a scan from the other direction.</p>

<h3 id="sec-simple">The Simple Version: Rescan for Every Cut</h3>
<p>The cut can start at index 0, 1, and so on up to N − K, which makes N − K + 1 places. For each one, read the N − K prices that remain and find their minimum and maximum:</p>
<pre><code>int64_t gap_simple(const std::vector&lt;int32_t&gt;&amp; p, size_t k) {   <span class="cm">// k &lt; p.size()</span>
  int64_t best = INT64_MAX;
  for (size_t cut = 0; cut + k &lt;= p.size(); ++cut) {
    int32_t lo = INT32_MAX, hi = INT32_MIN;
    for (size_t i = 0; i &lt; p.size(); ++i) {
      if (i &gt;= cut &amp;&amp; i &lt; cut + k) continue;
      lo = std::min(lo, p[i]);
      hi = std::max(hi, p[i]);
    }
    best = std::min(best, int64_t(hi) - lo);
  }
  return best;
}</code></pre>
<div class="anim" data-anim="hp-w-cuts"></div>
<p>When K is small, that is O(N²). Take N = 1,000,000 prices and K = 1,000:</p>
<div class="math chain"><span>\(\displaystyle 999{,}001\ \text{cuts} \times \frac{999{,}000\ \text{reads}}{1\ \text{cut}} \)</span><span>\(\displaystyle \approx 10^{12}\ \text{reads} \)</span></div>
<p>At a billion reads per second, it would run for more than a quarter of an hour.</p>

<h3 id="sec-slide">Two Prices Change, the Rest Is Read Again</h3>
<p>Where is the waste? Move the cut by one place and compare what remains before and after. One price comes out of the cut on its left side, and joins the left part. One price goes into the cut on its right side, and leaves the right part. All the others stay where they were.</p>
<div class="anim" data-anim="hp-w-slide"></div>
<p>So each step changes two prices, and the simple version reads 999,000.</p>

<h3 id="sec-undo">A Minimum Can't Be Undone</h3>
<p>Then keep a running minimum and maximum, and update them with just these two prices? For the one that joins, that works: compare it with the minimum, and keep the smaller one. For the one that leaves, it doesn't. At the first cut of the example, the right part is 1, 6, 3, 5, and its minimum is 1. At the next cut the 1 leaves. The new minimum is 3, and the only way to find that out is to read 6, 3 and 5 again.</p>
<p>In the <a href="#/hot-sweep">busiest-point sweep</a>, a lamp that goes off is no problem. The count goes down by 1, and it is right again. A sum could do the same. Subtracting gives back exactly what adding changed. But <code>min</code> keeps one value and forgets all the others, so once that value is gone, there is nothing to go back to.</p>
<div class="anim" data-anim="hp-w-undo"></div>

<h3 id="sec-suffix">Scan Once from the Right</h3>
<p>The right part only ever shrinks, and always from its left end. So it is always a <strong>suffix</strong>, all the prices from some index to the end, and there are only N + 1 of those, counting the empty one. What if we went through them in the other direction? From the right, each suffix is the one before it <em>plus</em> one price. Nothing has to be removed, and adding is the step that works. So scan once from the right, and write down the minimum and maximum of every suffix on the way.</p>
<div class="anim" data-anim="hp-w-suffix"></div>
<p>Later, when the right part loses a price, we don't compute anything. We read the next entry.</p>

<h3 id="sec-prefix">The Left Side Needs Two Numbers</h3>
<p>Does the left part need an array as well? It is a <strong>prefix</strong>, and as the cut moves right, it only grows. So a running minimum and maximum are enough, and each step adds one price to them. Old values are never needed again, because the cut never moves back.</p>

<h3 id="sec-combine">Every Cut, from Left to Right</h3>
<p>If the cut starts at index i, the prefix ends just before i, and the suffix starts at i + K. The minimum of everything that remains is the smaller of the two minima, and the maximum is the larger of the two maxima. The gap is their difference.</p>
<div class="anim" data-anim="hp-w-trace"></div>
<p>At the first cut the prefix is empty, and at the last one the suffix is. Neither needs a special case if an empty side starts with <strong>the largest possible value as its minimum and the smallest possible one as its maximum</strong>. Whatever it is compared with wins, so an empty side has no say.</p>

<h3 id="sec-layout">Min and Max Side by Side</h3>
<p>There are two numbers for each suffix, and there could be one array for the minima and one for the maxima. But no step ever reads one without the other. So store them as pairs. Then it is one array to allocate, one stream for the prefetcher to follow, and one cache line that brings both.</p>
<div class="anim" data-anim="hp-w-pairs"></div>

<h3 id="sec-final">The Final Design</h3>
<pre><code>struct MinMax { int32_t lo, hi; };
constexpr MinMax EMPTY{INT32_MAX, INT32_MIN};

inline MinMax add(MinMax m, int32_t p) { return {std::min(m.lo, p), std::max(m.hi, p)}; }

<span class="cm">// suf has room for n + 1 entries. Returns -1 if k &gt; n.</span>
int64_t smallest_gap(const int32_t* p, size_t n, size_t k, MinMax* suf) {
  if (k &gt; n) return -1;
  if (k == n) return 0;                       <span class="cm">// nothing remains</span>
  suf[n] = EMPTY;
  for (size_t i = n; i-- &gt; k; ) suf[i] = add(suf[i + 1], p[i]);

  MinMax pre = EMPTY;
  int64_t best = INT64_MAX;
  for (size_t i = 0; ; ++i) {                 <span class="cm">// the cut is i to i + k - 1</span>
    const MinMax r = suf[i + k];
    best = std::min(best, int64_t(std::max(pre.hi, r.hi)) - std::min(pre.lo, r.lo));
    if (i + k == n) return best;
    pre = add(pre, p[i]);
  }
}</code></pre>
<p>One pass backward and one pass forward, so the time is O(N), whatever K is. With 1,000,000 prices and K = 1,000 it took 2.4 to 2.9 ms. The backward pass stops at index K, because no cut leaves a suffix that starts earlier. The extra memory is one entry per price, O(N):</p>
<div class="math chain"><span>\(\displaystyle 1{,}000{,}000\ \text{prices} \times \frac{8\ \text{B}}{1\ \text{price}} \)</span><span>\(\displaystyle = 8{,}000{,}000\ \text{B} \)</span><span>\(\displaystyle = 8\ \text{MB} \)</span></div>
<p>The empty suffix at the end adds 8 B. The caller allocates the array once at startup, for the largest N, and <a href="#/hot-method/prefault">writes to it</a> then. The call itself doesn't allocate.</p>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>What happens</th></tr></thead>
<tbody>
<tr><td>Cut at the very start</td><td>The prefix is empty. Its minimum is the largest value and its maximum the smallest, so the suffix decides alone.</td></tr>
<tr><td>Cut at the very end</td><td>The suffix is empty. Its entry, one past the last price, was set up in the same way.</td></tr>
<tr><td>K = 0</td><td>Nothing is cut, and every place gives the gap of the whole array.</td></tr>
<tr><td>K = N</td><td>Nothing remains, so there is no largest or smallest price. We define the gap as 0. It needs its own line, because two empty sides would give a meaningless negative number.</td></tr>
<tr><td>K &gt; N</td><td>Not possible. The function returns −1, which can't be a real gap.</td></tr>
<tr><td>Very large and very small prices</td><td>The largest minus the smallest can be up to 4,294,967,295, which doesn't fit in a signed 32-bit integer. So the subtraction is done in 64 bits.</td></tr>
<tr><td>Several cuts with the same gap</td><td>It doesn't matter, because only the gap is returned.</td></tr>
</tbody>
</table></div>
<p>What we gave up, or rely on:</p>
<ul>
<li>All prices must be there before the first answer, because the first pass begins at the end.</li>
<li>The entries take twice the memory of the prices themselves.</li>
<li>If a price changes, every entry before it can change too, so the backward pass has to run again.</li>
</ul>

<h3 id="sec-interview">The Short Answer</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "What's left is a prefix plus a suffix. I precompute the suffix min and max from the right, then slide the cut left to right with a running min and max for the prefix. Each position's gap is the larger max minus the smaller min. That's two passes, linear time and linear extra space. I can't just keep one running min, because when the smallest price goes into the cut, I wouldn't know the next smallest."</div>

<p class="refs">References: the code was compared with the simple version on about 19,500 random inputs of up to 39 prices, including K = 0, many equal prices and prices from the whole 32-bit range, and run on the edges in the table, GCC 15.2, <code>-std=c++20 -O2</code>, and again with AddressSanitizer and UndefinedBehaviorSanitizer · timed on a Core i7-8565U under WSL2, three runs · allocations were counted by replacing <code>operator new</code> (none)</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A benchmark run sampled the core clock at regular intervals, and a report may leave out two samples in a row. Use this page's algorithm by hand to find the smallest possible difference between the highest and the lowest clock that remain. Give the suffix entries that are needed, the state at every cut, and the best cut. Is it enough to look only at cuts that contain the lowest sample?</p><p>Given:</p><ul><li>The samples in MHz, from index 0: 3400, 3650, 2900, 3100, 3800, 3500, 3450</li><li>K = 2</li><li>An empty side has the minimum +∞ and the maximum −∞</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>The suffix entries.</strong> There are 7 samples, and the first suffix that any cut needs starts at index 0 + 2 = 2. Go from the right.
<div class="tbl"><table><thead><tr><th>Suffix starts at index</th><th>Sample there (MHz)</th><th>Suffix min (MHz)</th><th>Suffix max (MHz)</th></tr></thead><tbody>
<tr><td>7</td><td>none, past the end</td><td>+∞</td><td>−∞</td></tr>
<tr><td>6</td><td>3450</td><td>3450</td><td>3450</td></tr>
<tr><td>5</td><td>3500</td><td>3450</td><td>3500</td></tr>
<tr><td>4</td><td>3800</td><td>3450</td><td>3800</td></tr>
<tr><td>3</td><td>3100</td><td>3100</td><td>3800</td></tr>
<tr><td>2</td><td>2900</td><td>2900</td><td>3800</td></tr>
</tbody></table></div></li>
<li><strong>The cuts.</strong> A cut that starts at index i uses the prefix before i and the suffix entry at i + 2. There are 7 − 2 + 1 = 6 cuts.
<div class="tbl"><table><thead><tr><th>Cut starts at index</th><th>Prefix min, max (MHz)</th><th>Suffix min, max (MHz)</th><th>Gap (MHz)</th><th>Best so far (MHz)</th></tr></thead><tbody>
<tr><td>0</td><td>+∞, −∞</td><td>2900, 3800</td><td>3800 − 2900 = 900</td><td>900</td></tr>
<tr><td>1</td><td>3400, 3400</td><td>3100, 3800</td><td>3800 − 3100 = 700</td><td>700</td></tr>
<tr><td>2</td><td>3400, 3650</td><td>3450, 3800</td><td>3800 − 3400 = 400</td><td>400</td></tr>
<tr><td>3</td><td>2900, 3650</td><td>3450, 3500</td><td>3650 − 2900 = 750</td><td>400</td></tr>
<tr><td>4</td><td>2900, 3650</td><td>3450, 3450</td><td>3650 − 2900 = 750</td><td>400</td></tr>
<tr><td>5</td><td>2900, 3800</td><td>+∞, −∞</td><td>3800 − 2900 = 900</td><td>400</td></tr>
</tbody></table></div></li>
<li><strong>The answer.</strong> <strong>400 MHz</strong>, with the samples at indices 2 and 3 left out, 2900 and 3100 MHz. The highest sample, 3800 MHz, stays in.</li>
<li><strong>Only cuts with the lowest sample?</strong> Not in general. Here the best cut does contain it. But if the highest sample is the one that is far away from all the others, the best cut is there, and the lowest sample stays. A gap smaller than that of the whole array needs a cut that removes every copy of the minimum or every copy of the maximum, and we don't know in advance which. The two passes try every cut in linear time, so there is nothing to gain from guessing.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A power trace is analyzed next to a running simulation, and this page's array of suffix entries takes too much of the cache. Keep the time linear, and reduce the extra memory so that it fits in the L1 data cache. Explain the idea, choose the block size that needs the least memory, compare the memory with this page's version, bound the number of sample reads, and write the code.</p><p>Given:</p><ul><li>N = 4,000,000 power samples, each a 4 B integer in mW, all in memory</li><li>K = 10,000 samples in a row are cut out, and we want the smallest possible maximum minus minimum of the rest</li><li>A min and max pair, <code>MinMax</code>, takes 8 B. <code>EMPTY</code> and <code>add</code> are the ones from this page</li><li>CPU: Intel Sapphire Rapids, 48 KiB of L1 data cache</li><li>The block size must divide N. Samples may be read more than once. Ignore the few single variables</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>What is wasted.</strong> This page's version stores an entry for every suffix, but each one is read once, and the reads go strictly from left to right. At any moment, only the entries just ahead are about to be used. The far ones are stored early because they can only be computed from the right.</li>
<li><strong>The idea.</strong> Divide the samples into blocks of B. The backward pass stores only one entry per block, a <strong>checkpoint</strong>: the min and max of everything after that block. When the forward pass enters a block, it rebuilds the B entries of that block in a small buffer, going from the right and starting with the checkpoint. The buffer is used for the next B cuts, and then overwritten.</li>
<li><strong>The block size.</strong> There are N/B checkpoints and B buffer entries. The sum has its minimum where its derivative is 0:<div class="math chain"><span>\(\displaystyle \frac{d}{dB}\left(\frac{N}{B} + B\right) = 1 - \frac{N}{B^2} = 0 \)</span><span>\(\displaystyle \;\Rightarrow\; B = \sqrt{N} \)</span></div><div class="math chain"><span>\(\displaystyle B = \sqrt{4{,}000{,}000} \)</span><span>\(\displaystyle = \mathbf{2000}\ \textbf{samples per block} \)</span></div>2000 divides 4,000,000, and there are 2,000 blocks.</li>
<li><strong>The memory.</strong> First the number of entries, and then their bytes.<div class="math chain"><span>\(\displaystyle E = \frac{4{,}000{,}000}{2000} + 2000 \)</span><span>\(\displaystyle = 4000\ \text{entries} \)</span></div><div class="math chain"><span>\(\displaystyle M = 4000\ \text{entries} \times \frac{8\ \text{B}}{1\ \text{entry}} \)</span><span>\(\displaystyle = \mathbf{32{,}000}\ \textbf{B} \)</span></div>This page's version has one entry per sample and one for the empty suffix, 4,000,001 in all.<div class="math chain"><span>\(\displaystyle 4{,}000{,}001\ \text{entries} \times \frac{8\ \text{B}}{1\ \text{entry}} \)</span><span>\(\displaystyle = \mathbf{32{,}000{,}008}\ \textbf{B} \)</span></div>That is about 1,000 times less. The L1 data cache has 48 × 1024 B = 49,152 B, so the state fits and leaves 17,152 B for the samples that stream through.</li>
<li><strong>The reads.</strong> The backward pass reads each sample at most once. The rebuilds read each block at most once. The prefix reads each sample at most once.<div class="math chain"><span>\(\displaystyle R \le 3\ \text{passes} \times \frac{4{,}000{,}000\ \text{reads}}{1\ \text{pass}} \)</span><span>\(\displaystyle = \mathbf{12{,}000{,}000}\ \textbf{reads} \)</span></div>This page's version needs at most 8,000,000. The time is still O(N), now with O(√N) extra memory.</li>
<li><strong>The code.</strong>
<pre><code><span class="cm">// n is a multiple of B, 0 &lt; k &lt; n. ck has n / B entries, buf has B.</span>
template &lt;size_t B&gt;
int64_t gap_blocks(const int32_t* p, size_t n, size_t k, MinMax* ck, MinMax* buf) {
  const size_t blocks = n / B;
  ck[blocks - 1] = EMPTY;                     <span class="cm">// ck[b]: everything after block b</span>
  for (size_t b = blocks - 1; b &gt; 0; --b) {
    MinMax m = ck[b];
    for (size_t q = 0; q &lt; B; ++q) m = add(m, p[b * B + q]);
    ck[b - 1] = m;
  }
  MinMax pre = EMPTY;
  int64_t best = INT64_MAX;
  size_t have = blocks;                       <span class="cm">// the block in buf, none yet</span>
  for (size_t i = 0; ; ++i) {
    const size_t j = i + k;                   <span class="cm">// the suffix starts here</span>
    MinMax r = EMPTY;
    if (j &lt; n) {
      if (j / B != have) {
        have = j / B;
        MinMax m = ck[have];
        for (size_t q = B; q-- &gt; 0; ) buf[q] = m = add(m, p[have * B + q]);
      }
      r = buf[j % B];
    }
    best = std::min(best, int64_t(std::max(pre.hi, r.hi)) - std::min(pre.lo, r.lo));
    if (j == n) return best;
    pre = add(pre, p[i]);
  }
}</code></pre></li>
<li><strong>The edges.</strong> The suffix usually starts in the middle of a block at the first cut. The rebuild fills the whole block anyway, and the entries in front of that index aren't used. At the last cut the suffix is empty and belongs to no block, so it is handled before the buffer is touched.</li>
<li><strong>When to do this.</strong> If the array of 32 MB is no problem, this page's version is shorter and reads less. The checkpoints are worth it when the cache is shared with work that matters more. The same trade, store every √N-th state and compute the ones in between again, works for anything that can only be computed backward and is needed forward.</li>
</ol>`
      }
    ]
  }
}
]);
