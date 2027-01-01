/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   The K Smallest Values with a Max Heap. Quickselect is only named here, and
   gets its own section later.
   Code checked with GCC 15.2 and libstdc++ 15 on x86-64 Linux (WSL2). Drawings
   are in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-k-smallest",
  region: "hotds",
  title: "The K Smallest Values with a Max Heap",
  sections: [
    { id: "problem", label: "The Problem: A Few Values out of Many" },
    { id: "shape", label: "Spot the Shape" },
    { id: "simple", label: "The Simple Version: Sort Everything" },
    { id: "max", label: "The Value to Beat Is the Largest" },
    { id: "array", label: "A Heap Is an Array" },
    { id: "replace", label: "Replace the Top" },
    { id: "heapify", label: "Build the First Heap in O(K)" },
    { id: "output", label: "Ascending Order in the Same Array" },
    { id: "final", label: "The Final Design" },
    { id: "others", label: "When Something Else Is Better" },
    { id: "trace", label: "Trace: The 4 Smallest of 10" },
    { id: "interview", label: "The Short Answer" }
  ],
  body: String.raw`
<p>Somebody has half a million numbers and wants to see the ten smallest. Sorting all of them gives the right answer and a lot that nobody asked for. This page follows the <a href="#/hot-design">six steps</a> to a design that keeps K values and looks at each of the others once.</p>

<h3 id="sec-problem">The Problem: A Few Values out of Many</h3>
<p>We get up to 500,000 integers of 32 bits, in any order, and a number K. We return the K smallest in ascending order. Duplicates count separately: for the values 5, 1, 5, 2, 1 and K = 3, the answer is 1, 1, 2. If there are fewer than K values, we return all of them.</p>

<h3 id="sec-shape">Spot the Shape</h3>
<p>Many values come in without any order, and K of them go out in order. The words that give this kind of problem away are "the K smallest", "the top ten", "the nearest five", and in general a small number of winners chosen from a large input.</p>
<div class="anim" data-anim="hp-k-shape"></div>
<p>The input has no order, so a value can't be judged by its position. The smallest one could be the very last. <strong>Every value has to be looked at</strong>, whatever the design is, and n looks are the least that any solution can cost. What can be saved is the work on each value after the look.</p>

<h3 id="sec-simple">The Simple Version: Sort Everything</h3>
<pre><code>std::vector&lt;int&gt; k_smallest_simple(const int* a, size_t n, size_t k) {
  std::vector&lt;int&gt; all(a, a + n);
  std::sort(all.begin(), all.end());
  all.resize(std::min(k, n));
  return all;
}</code></pre>
<p>It is three lines and easy to trust, so it is what the later versions are tested against. With 500,000 values, it copies 500,000 × 4 B = 2,000,000 B, and the sort does O(n log n) compares.</p>
<div class="anim" data-anim="hp-k-sort"></div>
<p>Where is the waste? With K = 10, the sort also finds out which of the 400,000th and the 400,001st value is smaller, and puts them in exact order. The answer is the same either way. For a value that isn't among the ten smallest, all we need to know is that it isn't.</p>

<h3 id="sec-max">The Value to Beat Is the Largest</h3>
<p>What has to be remembered while we go through the input? At any point, the K smallest of the values seen so far. Everything else can be forgotten, because a value that already has K others at or below it can never get back into the answer.</p>
<p>A running minimum would be one number, and it isn't enough. It knows the smallest value, and nothing about the second smallest. So we hold K values. Now a new one arrives. Does it belong to them? Comparing it with the smallest of the K says nothing, since a value that is larger than that one can still be the second smallest. <strong>It has to beat the largest of the K.</strong> If it is smaller than that one, it gets in, and the largest is pushed out. If it isn't, then K values at or below it are already there, and it is done after one compare.</p>
<div class="anim" data-anim="hp-k-top"></div>
<p>So the one that must always be at hand is the largest. A heap that gives us its largest value is a <strong>max heap</strong>. That sounds backward when we want the smallest values, and it isn't. The heap isn't there to hand out the answer. It is there to show which of the K is the weakest, because that is the one that every newcomer competes with and the only one that is ever removed.</p>

<h3 id="sec-array">A Heap Is an Array</h3>
<p>The bound is K. That is how many values are held, from the first compare to the last, so the memory is K × 4 B and never grows.</p>
<p>Keeping the K values sorted would also put the largest at a known place, but each newcomer would shift up to K − 1 others. A heap promises less. It only says that <strong>no value is smaller than its children</strong>, and that is enough to have the largest at the top. The rest is in no particular order, and keeping this weaker promise takes only O(log K) steps per change.</p>
<p>The heap is drawn as a tree, and no tree exists in memory. It is filled level by level from the left without gaps, so a value's index already says where its relatives are. With indices starting at 0, the children of i are at 2i + 1 and 2i + 2, and its parent is at (i − 1) / 2, rounded down. The links are arithmetic, so there are no pointers to store and none to follow. <a href="#/cpp-deque/pq">Priority Queue: A Heap in a Vector</a> has the same layout inside <code>std::priority_queue</code>.</p>
<div class="anim" data-anim="hp-k-tree"></div>
<p>So allocate one array of K slots at startup, and <a href="#/hot-method/prefault">write to it</a> then, which makes the kernel map its pages before the scan. If K is only known later, take the largest K that will be allowed.</p>

<h3 id="sec-replace">Replace the Top</h3>
<p>When a newcomer gets in, one value leaves and one comes. With <code>std::priority_queue</code> that is a <code>pop</code> and a <code>push</code>. The pop takes the last value of the array, and sends it from the top down to where it belongs. Then the push appends the new value at the end, and lets it climb. That is two walks through the tree, and the first one repairs a heap that is about to change again.</p>
<p>But the number of values doesn't change. The top leaves a free slot, and the new value needs one. So <strong>put the new value where the top was</strong>. Now only one place can be wrong, the top itself, since the new value may be smaller than its children. Compare it with the larger child. If the child is larger, the child moves up, and the new value moves down into the child's place. Repeat until no child is larger, or there are no children. This is called sifting down.</p>
<div class="anim" data-anim="hp-k-replace"></div>
<pre><code>void sift_down(int* h, size_t k, int x) {       <span class="cm">// put x in the place of the top</span>
  size_t i = 0;
  for (size_t c; (c = 2 * i + 1) &lt; k; i = c) {
    if (c + 1 &lt; k &amp;&amp; h[c + 1] &gt; h[c]) ++c;      <span class="cm">// the larger child</span>
    if (h[c] &lt;= x) break;
    h[i] = h[c];
  }
  h[i] = x;
}</code></pre>
<p>It has to be the larger child, because the one that moves up becomes the parent of the other one. Each level halves the number of slots below, so there are at most log<sub>2</sub>(K) levels, rounded down. For K = 10 that is 3. The code doesn't swap. It holds the new value in <code>x</code>, moves the children up, and writes <code>x</code> once at the end, so each level costs one store instead of two.</p>

<h3 id="sec-heapify">Build the First Heap in O(K)</h3>
<p>The scan needs a full heap to start from. The first K values are the K smallest of the first K, whatever they are, so they go into the array as they come. They still have to be put in heap order.</p>
<p>Pushing them one by one would work. Each push climbs from the bottom, though, and most slots are at the bottom. In ascending input every new value is the largest so far and climbs all the way to the top, which makes K pushes O(K log K). <strong>Heapify</strong> goes the other way. It takes the whole array at once, and goes backward from the last parent, at index K / 2 − 1, to index 0. It sifts each one down. When it gets to a slot, both subtrees below are already heaps, so one sift makes this one a heap too.</p>
<p>K is the number of values, so the last one is at index K − 1, and its parent is at (K − 2) / 2 = K / 2 − 1, rounded down. With 4 values, the last one is at index 3, and the last parent is at index 1.</p>
<div class="anim" data-anim="hp-k-build1"></div>
<p>Why is that only O(K)? Because the slots that can sink far are few. Half of all slots are leaves. They have no children, and never start a sift. A quarter are one level above, and sink at most one level. An eighth sink at most two, a sixteenth at most three. Each level up, the distance grows by one and the number of slots halves, so the sum</p>
<div class="math chain"><span>\(\displaystyle \frac{K}{4} \times 1 + \frac{K}{8} \times 2 + \frac{K}{16} \times 3 + \cdots \)</span><span>\(\displaystyle = K \)</span></div>
<p>stays below K levels for a real, finite heap. With pushes it is the other way around: the many slots at the bottom are the ones with the long way.</p>
<div class="anim" data-anim="hp-k-levels"></div>
<p>A leaf never starts a sift, but it can still move. In the next example the largest value is in a leaf, and it goes all the way up. That doesn't add any work to the sum. A value only moves up by one level when a parent sinks past it, and that step was counted as part of the parent's sift.</p>
<div class="anim" data-anim="hp-k-build2"></div>
<p><code>std::make_heap</code> does this. It reaches the same arrays in both examples.</p>

<h3 id="sec-output">Ascending Order in the Same Array</h3>
<p>After the scan the array holds the right values, in heap order. The answer should be ascending. Popping the values into a second array would give them largest first, so that array would have to be filled from the back.</p>
<p>It doesn't need to be a second array. The largest value belongs in the last slot. So swap the top with the last value, and treat the heap as one shorter. The value that came to the top is sifted down, and then the next largest is at the top, and belongs in the last slot of what is left. The heap gives up one slot each time, at exactly the place where the output needs it.</p>
<div class="anim" data-anim="hp-k-out"></div>
<p>This is the second half of heapsort, and <code>std::sort_heap</code> does it. It costs O(K log K) and no extra memory. And it is another reason for the max heap. A min heap in the same array would come out in descending order.</p>

<h3 id="sec-final">The Final Design</h3>
<p>With <code>sift_down</code> from above:</p>
<pre><code>size_t k_smallest(const int* a, size_t n, size_t k, int* h) {   <span class="cm">// h has room for k</span>
  k = std::min(k, n);
  if (k == 0) return 0;
  std::copy_n(a, k, h);
  std::make_heap(h, h + k);                     <span class="cm">// heapify, O(k)</span>
  for (size_t i = k; i &lt; n; ++i)
    if (a[i] &lt; h[0]) sift_down(h, k, a[i]);
  std::sort_heap(h, h + k);                     <span class="cm">// ascending, in place</span>
  return k;
}</code></pre>
<p>It returns the number of values in <code>h</code>. In the worst case every value replaces the top, and the total is O(n log K). For values in random order, that almost never happens. As the scan goes on, the top gets smaller and smaller, and fewer values beat it. With 500,000 random values and K = 10, about 109 replacements were counted on average, so nearly all of the work is one load and one compare per value, and the branch is easy to predict.</p>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>What happens</th></tr></thead>
<tbody>
<tr><td>K = 0</td><td>The call returns 0 before anything reads <code>h[0]</code>, which doesn't exist.</td></tr>
<tr><td>K ≥ n</td><td>k becomes n, the scan has nothing to do, and the heap code sorts the whole input.</td></tr>
<tr><td>All values equal</td><td>No value is less than the top, so none is replaced. The answer is K copies. With <code>&lt;=</code> instead of <code>&lt;</code> it would be the same answer, with a useless replacement for every value.</td></tr>
<tr><td>Input already ascending</td><td>The first K values are the answer, and nothing is replaced.</td></tr>
<tr><td>Input strictly descending</td><td>Every value replaces the top, and sinks to a leaf because it is the smallest so far. This is the worst case, O(n log K).</td></tr>
</tbody>
</table></div>
<p>In the ascending case the scan still reads all n values. It can't stop early, because nothing tells it that the input is sorted, and the smallest value could be the last one.</p>
<p>What we gave up, or rely on:</p>
<ul>
<li>The values that were pushed out are forgotten. To ask for a larger K later, the scan has to run again.</li>
<li>The caller provides room for K values, and that number has to be known before the scan.</li>
<li>In exchange, the input is only read, and only once. It could also come as a stream that never fits in memory.</li>
</ul>

<h3 id="sec-others">When Something Else Is Better</h3>
<p>The heap is good when K is much smaller than n. If K is close to n, almost everything is in the answer and has to be sorted anyway, so just sort. If the input may be reordered, <code>std::nth_element</code> moves the K smallest values to the front in O(n) on average, in no particular order, and then only those K are sorted. It needs all the values in memory, and it changes them, which the heap never does.</p>

<h3 id="sec-trace">Trace: The 4 Smallest of 10</h3>
<div class="anim" data-anim="hp-k-trace"></div>

<h3 id="sec-interview">The Short Answer</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "I keep a max heap of size K in one array, allocated once at startup. I heapify the first K values, which is linear. For each remaining value, if it's smaller than the top, it replaces the top and sifts down. That's n log K total, and no allocation on the scan. At the end, I pop the max into the back of the array, so it comes out ascending. If K is close to n, I'd just sort."</div>

<p class="refs">References: the code was compared with the simple version on 20,000 random inputs, including K = 0, K ≥ n, equal values, and ascending and descending input, GCC 15.2, <code>-std=c++20 -O2</code>, and again with AddressSanitizer and UndefinedBehaviorSanitizer · allocations were counted by replacing <code>operator new</code> (none) · the number of replacements is the average of 20 runs with random 32-bit values · ISO C++ [alg.nth.element] (linear on average), [make.heap] (at most 3n comparisons)</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A latency test measured 12 loads. Run this page's <code>k_smallest</code> on them by hand. Show the array after heapify and after every value that gets in, then give the output and the number of values that were skipped.</p><p>Given:</p><ul><li>The latencies in ns, in this order: 96, 14, 81, 77, 103, 15, 92, 14, 79, 110, 4, 88</li><li>K = 5</li><li>Heapify sifts down from the last parent to index 0, and a sift moves the larger child up</li><li>If both children are equal, the left one counts as the larger, as in <code>sift_down</code></li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Copy.</strong> The first five values go into the array as they are: 96 14 81 77 103.</li>
<li><strong>Heapify.</strong> The last parent is at index 5 / 2 − 1 = 1. It holds 14, and its children at indices 3 and 4 are 77 and 103. 103 moves up, and 14 goes to index 4. Then index 0: 96 has the children 103 and 81. 103 moves up, and 96 goes to index 1, where its children are 77 and 14, both smaller. The array is <strong>103 96 81 77 14</strong>.</li>
<li><strong>The scan.</strong> Each value is compared with the top, and only a smaller one gets in.
<div class="tbl"><table><thead><tr><th>Value (ns)</th><th>Top before (ns)</th><th>What happens</th><th>Array after (ns)</th></tr></thead><tbody>
<tr><td>15</td><td>103</td><td>gets in, sinks past 96 and 77</td><td>96 77 81 15 14</td></tr>
<tr><td>92</td><td>96</td><td>gets in, stays at the top</td><td>92 77 81 15 14</td></tr>
<tr><td>14</td><td>92</td><td>gets in, sinks past 81 to index 2, which has no children</td><td>81 77 14 15 14</td></tr>
<tr><td>79</td><td>81</td><td>gets in, stays at the top</td><td>79 77 14 15 14</td></tr>
<tr><td>110</td><td>79</td><td>skipped</td><td>79 77 14 15 14</td></tr>
<tr><td>4</td><td>79</td><td>gets in, sinks past 77 and 15</td><td>77 15 14 4 14</td></tr>
<tr><td>88</td><td>77</td><td>skipped</td><td>77 15 14 4 14</td></tr>
</tbody></table></div></li>
<li><strong>The output.</strong> Move the top to the back four times: 77, then 15, then 14, then the other 14. What is left at index 0 is 4. The output is <strong>4, 14, 14, 15, 77</strong> (ns).</li>
<li><strong>Skipped.</strong> 110 and 88, so <strong>2 values</strong>, each after one compare with the top.</li>
<li><strong>Check.</strong> Only four values of the input are below 77: 4, 14, 14 and 15. So 77 must be the fifth smallest.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A profiler should report the 100 <em>slowest</em> requests of a long run, from one pass over their latencies. Adapt this page's design. Say which heap you use and why, how much memory it takes, how many replacements to expect, and for which order of the input the cost is highest. Then bound the number of levels that all sifts of the scan can go down in that worst case.</p><p>Given:</p><ul><li>20,000,000 requests, each with a 4 B latency in ns</li><li>All latencies are different, and for the expected number, every order of the input is equally likely</li><li>The heap array starts at the beginning of a 64 B cache line</li><li>The sum 1 + 1/2 + ... + 1/m is close to ln(m) + 0.5772 for large m, and that is accurate enough here</li><li>The levels of a heap are counted from 0 at the top, so slot i is on level ⌊log<sub>2</sub>(i + 1)⌋</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Which heap.</strong> A <strong>min heap</strong>. The state is the 100 largest values so far, and a newcomer has to beat the weakest of them, which is now the smallest. So the smallest must be at the top. In the code, every comparison of values is turned around. The output then comes out in descending order, slowest first, which suits the report.</li>
<li><strong>Memory.</strong> The heap holds 100 values, whatever the length of the run.<div class="math chain"><span>\(\displaystyle M = 100\ \text{values} \times \frac{4\ \text{B}}{1\ \text{value}} \)</span><span>\(\displaystyle = \mathbf{400}\ \textbf{B} \)</span></div><div class="math chain"><span>\(\displaystyle \left\lceil \frac{400\ \text{B}}{64\ \text{B/line}} \right\rceil \)</span><span>\(\displaystyle = \mathbf{7}\ \textbf{lines} \)</span></div>It stays in the L1 data cache during the whole scan.</li>
<li><strong>When does a value get in?</strong> The value at index i gets in exactly if it is among the 100 largest of the first i + 1 values. In a random order, each of these i + 1 values is equally likely to have any rank, so the probability is 100 / (i + 1).</li>
<li><strong>Expected replacements.</strong> Add this up over the scan, from index 100 to the last index, 19,999,999. The result is a difference of two of the given sums, and the 0.5772 cancels.<div class="math chain"><span>\(\displaystyle E = \sum_{i=100}^{19{,}999{,}999} \frac{100}{i+1} \)</span><span>\(\displaystyle \approx 100 \times \left( \ln 20{,}000{,}000 - \ln 100 \right) \)</span><span>\(\displaystyle = 100 \times \ln \frac{20{,}000{,}000}{100} \)</span><span>\(\displaystyle \approx \mathbf{1{,}221}\ \textbf{replacements} \)</span></div>So of 20,000,000 values, all but about 1,221 cost one load and one compare. The heap hardly matters for the speed of a random input, and the scan itself does.</li>
<li><strong>The worst order.</strong> <strong>Ascending</strong> latencies. Each value is larger than everything before it, so each one gets in. It is also larger than everything in the heap, so it sinks until it has no children. That could happen in practice, for example with a service that gets slower and slower under load.</li>
<li><strong>Levels per sift.</strong> The last slot has index 99, so the deepest level is:<div class="math chain"><span>\(\displaystyle d = \lfloor \log_2 (99 + 1) \rfloor \)</span><span>\(\displaystyle = 6\ \text{levels} \)</span></div></li>
<li><strong>The bound.</strong> Every value after the first 100 starts one sift of at most 6 levels, and there are 20,000,000 − 100 = 19,999,900 of them.<div class="math chain"><span>\(\displaystyle W \le 19{,}999{,}900\ \text{sifts} \times \frac{6\ \text{levels}}{1\ \text{sift}} \)</span><span>\(\displaystyle = \mathbf{119{,}999{,}400}\ \textbf{levels} \)</span></div>It is a bound and not the exact number, because some leaves are on level 5, and a sift that ends there takes only 5 steps.</li>
<li><strong>If that is a concern.</strong> For a guarantee that doesn't depend on the order, collect newcomers that beat the top in a buffer of 100 more slots. When it is full, use <code>std::nth_element</code> on all 200 values to keep the 100 largest. Each round is linear in 200 values on average and takes in 100 new ones, so the cost per accepted value no longer grows with log K.</li>
</ol>`
      }
    ]
  }
}
]);
