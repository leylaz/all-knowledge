/* Section: Data Structures for the Hot Path
   How to get from the obvious container to one that never allocates while the
   program is doing latency-sensitive work. Each page lives in its own file,
   loaded after this one. The drawings are in js/hotpath.js.
   Code and measurements are for GCC 15, libstdc++ 15 and glibc 2.43 on x86-64
   Linux unless a page says otherwise. Writing rules: tools/STYLE.md.
   Planned pages, each of which adds a row to the table and a paragraph to the
   page list, and a row to the table on hot-design: local minimum, longest
   common prefix, and a full order book. */

section({
  id: "hotds",
  name: "Data Structures for the Hot Path",
  cap: "From the obvious container to one that never calls malloc, one reason at a time",
  sections: [{ id: "method", label: "The Method" }, { id: "table", label: "The Designs Side by Side" }, { id: "pages", label: "How the Pages Fit Together" }],
  body: String.raw`
<p>The standard containers are correct for everyone, so they keep promises that your program may never use. Each promise has a price, and on a hot path the price is usually a <code>malloc</code> and a cache miss. These pages take real problems from trading systems and remove the unused promises one at a time, until what is left is an array or two and some index arithmetic. The goal is not to remember the final designs. It is to be able to reach them again from the problem.</p>

<h3 id="sec-method">The Method</h3>
<p>Every page works in the same order. Pin down what comes in and what goes out, ask what must be remembered between calls, and write the simple version. Then find the most it can ever hold, remove what is wasted one piece at a time, and check the edges. <a href="#/hot-design">How to Design a Hot-Path Structure</a> explains each step and why it comes where it does, and then shows what the steps found for every structure in this region.</p>
<p>The most useful question is usually "what is the largest number of elements there can ever be?". Once that number is known, all memory can be allocated at startup, the structure never grows, and most of the reasons for separate heap nodes disappear.</p>

<h3 id="sec-table">The Designs Side by Side</h3>
<div class="tbl"><table>
<thead><tr><th>Problem</th><th>Simple version</th><th>What allocates or is slow in it</th><th>Final design</th><th>Cost per operation</th></tr></thead>
<tbody>
<tr><td><a href="#/hot-method">Open orders by last message</a></td><td><code>std::list</code></td><td>one <code>malloc</code> per insert, nodes scattered over the heap</td><td>one array of nodes with 32-bit links, a sentinel and a free list</td><td>O(1) add, move to front and remove</td></tr>
<tr><td><a href="#/hot-table">Orders by ID</a></td><td><code>unordered_map</code></td><td>one <code>malloc</code> per insert, about three dependent misses per lookup</td><td>open addressing with backward-shift deletion</td><td>O(1) expected, about 1.5 probes for a hit</td></tr>
<tr><td><a href="#/hot-lru">Most recently used instruments</a></td><td><code>unordered_map</code> plus <code>std::list</code></td><td>two <code>malloc</code> calls per insert, two frees per eviction</td><td>the table above, storing indices into the node array above</td><td>O(1) expected hit, insert and evict</td></tr>
<tr><td><a href="#/hot-packed/ring">The last N trades</a></td><td><code>vector</code></td><td>removing the front shifts every element, O(n)</td><td>ring buffer with a power-of-two capacity</td><td>O(1) push and index</td></tr>
<tr><td><a href="#/hot-packed/set">A random order from a set</a></td><td><code>unordered_set</code></td><td>no O(1) way to reach a random element, one <code>malloc</code> per insert</td><td>packed array plus a table from ID to index</td><td>O(1) pick, O(1) expected insert and delete</td></tr>
<tr><td><a href="#/hot-weighted">A random order, weighted by quantity</a></td><td>running totals in an array</td><td>each weight change rewrites every later total, O(n)</td><td>packed array plus a Fenwick tree</td><td>O(log n) pick and update</td></tr>
<tr><td><a href="#/hot-chunk">Any number of bytes from 4,096 B chunks</a></td><td><code>vector</code> with every byte so far</td><td>grows with the stream, every byte copied twice</td><td>one chunk of buffer, with whole chunks going straight to the caller</td><td>at most 8,190 B copied per call</td></tr>
<tr><td><a href="#/hot-queue">When the last sample finishes, with a full line rejecting</a></td><td><code>deque</code> of finish times</td><td>stores up to 11 times that all follow from the newest one</td><td>one number, the last finish time</td><td>O(1) per arrival, no array at all</td></tr>
<tr><td><a href="#/hot-k-smallest">The K smallest of n values</a></td><td>copy and sort everything</td><td>orders n values when K are wanted</td><td>max heap of K values in one array</td><td>one compare per value, O(log K) when it replaces the top</td></tr>
<tr><td><a href="#/hot-sweep">The point covered by the most ranges</a></td><td>one counter per point</td><td>4 GB of counters, almost all of them never used</td><td>starts and ends in two sorted arrays, walked like a merge</td><td>O(n log n) for the sorts, then one pass</td></tr>
<tr><td><a href="#/hot-rollup">Start and end of an order or its batch</a></td><td>two <code>unordered_map</code>s</td><td>one <code>malloc</code> per order, and a chain of pointers in each map</td><td>two open-addressed tables, where an order's slot names its batch</td><td>O(1) expected per line and per query</td></tr>
<tr><td><a href="#/hot-window">The smallest gap with K prices in a row removed</a></td><td>rescan the rest for every cut</td><td>about 10<sup>12</sup> reads for 1,000,000 prices</td><td>suffix minima and maxima in one array, and a running pair for the prefix</td><td>two passes, O(n) in all</td></tr>
</tbody>
</table></div>

<h3 id="sec-pages">How the Pages Fit Together</h3>
<p>This region starts where <a href="#/r/cppc">C++ Containers Under the Hood</a> ends. That region shows why the standard containers allocate, and <a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a> measures what an allocation costs when it goes wrong.</p>
<p><a href="#/hot-design">How to Design a Hot-Path Structure</a> comes first. It explains the six steps on a small example, and its table applies them to all the pages below.</p>
<p><a href="#/hot-method">From the Simple Version to the Hot Path</a> works through the method on a linked list. Its result, a fixed array of nodes linked by index, is used again later.</p>
<p><a href="#/hot-table">An Order Table with Open Addressing</a> does the same for a hash table, and spends most of its time on the hard part, deleting.</p>
<p><a href="#/hot-lru">An LRU Cache Without Malloc</a> needs both a lookup and an order of use, so it puts the first two designs together.</p>
<p><a href="#/hot-packed">Two Packed Arrays</a> covers two short problems where choosing the right layout leaves almost no code: a ring buffer, and a set with a random pick.</p>
<p><a href="#/hot-weighted">Weighted Random Pick with a Fenwick Tree</a> extends the random pick to unequal weights, and explains the Fenwick tree from the beginning.</p>
<p><a href="#/hot-chunk">Reading Any Size from a Fixed-Size Source</a> is a different kind of problem, a wrapper. It turns a call with one fixed size into a call with any size, and all it has to hold is what was left over.</p>
<p>The next three pages are about questions that one pass over the input can answer, so what has to be remembered is whatever the next step of the loop needs. <a href="#/hot-queue">When Does the Last Job Finish?</a> has a line with a limited number of places, and ends with a single number in place of the queue. <a href="#/hot-k-smallest">The K Smallest Values with a Max Heap</a> keeps K values out of 500,000, and explains the heap as an array. <a href="#/hot-sweep">The Busiest Point: Sweeping Over Ranges</a> replaces a billion counters with two sorted arrays.</p>
<p><a href="#/hot-rollup">Two Linked Tables: Rolling Orders Up into Batches</a> goes back to the order table, without deletion this time. Events name the order, and questions also name its batch, so one table points into another that keeps running totals.</p>
<p><a href="#/hot-window">Everything Except a Window: Scanning from Both Ends</a> is the counterpart of the sweep. A count can be taken back when something leaves, and a minimum can't, so one side is prepared by a pass from the other end.</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>For each of three jobs in an options market-making system, name the promise of the simple container that the job doesn't need, and pick a layout that never allocates after startup.</p><p>Given:</p><ul><li>Job 1: outgoing messages kept for retransmission. Each has the next sequence number, the exchange may ask for any of the last 65,536 by number, and older ones are never requested. Simple version: <code>std::map&lt;uint64_t, Msg&gt;</code></li><li>Job 2: positions by contract. At most 180,000 contracts are traded in a day, each has a 64-bit key spread over the whole range, and no contract is removed until the evening. Simple version: <code>std::unordered_map&lt;uint64_t, Position&gt;</code></li><li>Job 3: pending hedge requests, at most 512 at once. A request can be cancelled from the middle, and the rest are sent in arrival order. Simple version: <code>std::list&lt;Hedge&gt;</code></li><li>All messages, positions and requests have a fixed size, and each job runs on one thread</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Job 1: a ring buffer.</strong> A <code>map</code> promises sorted order for keys that arrive in any order. Here the keys arrive already sorted and without gaps, so a sequence number is a position. An array of 65,536 messages, which is a power of two, holds number s in slot s &amp; 65,535. Writing a new message overwrites the one that is exactly 65,536 older, which is the one nobody may ask for any more. Before answering a request, check that the number is within the last 65,536.</li>
<li><strong>Job 2: open addressing.</strong> An <code>unordered_map</code> promises that an element never moves, even when the table grows. The maximum is known, so the table never grows, and the elements can be in the array itself. Twice 180,000 is 360,000, and the next power of two is 524,288 slots. Nothing is removed during the day, so not even deletion code is needed: the evening reset clears the whole array.</li>
<li><strong>Job 3: an array of linked nodes.</strong> A <code>list</code> promises unlimited growth, which is why every insert calls <code>malloc</code>. The job needs the links, since a cancel comes from the middle and the order must be kept. It doesn't need more than 512 nodes. So allocate 513 nodes at startup (one is the sentinel), link them by index, and keep the unused ones in a free list. The handle that a cancel uses is the node's index.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A candidate says: "I call <code>reserve(n)</code> on every container at startup, so nothing on my hot path allocates or faults." Check that claim for <code>std::vector</code>, <code>std::unordered_map</code>, <code>std::deque</code> and <code>std::list</code>.</p><p>Given:</p><ul><li>GCC 15 with libstdc++ and the default allocator on Linux</li><li>Each container gets at most n elements during the day, all inserted on the hot path</li><li>n is large enough that the memory spans thousands of 4 KiB pages, and that memory has not been used by the process before</li></ul>`,
        a: String.raw`<p><strong><code>vector</code>: no allocation, but it faults.</strong> <code>reserve</code> gets one block big enough for n elements, so no insert allocates. But <code>reserve</code> doesn't construct any elements, so it writes nothing into the block. The pages are mapped on first touch, which is the first insert that reaches each of them, on the hot path. To fix that, <code>resize(n)</code> and then <code>clear()</code> at startup: <code>resize</code> writes every element, and <code>clear</code> keeps the block.</p>
<p><strong><code>unordered_map</code>: still one allocation per insert.</strong> <code>reserve</code> sizes the bucket array and clears it, so the rehashes are gone and the bucket pages are already mapped. The elements are separate nodes, and <code>reserve</code> can't create those because it doesn't know the elements. Every new key calls <code>operator new</code>, and those nodes land on new pages that fault.</p>
<p><strong><code>deque</code> and <code>list</code>: the code doesn't compile.</strong> Neither has a <code>reserve</code> member. A <code>deque</code> allocates a chunk each time the last one fills (512 B in libstdc++), and a <code>list</code> allocates a node on every insert.</p>
<p><strong>What is missing.</strong> The claim mixes up three things: having the address range, having physical pages behind it, and having the elements themselves. Only a structure that stores its elements in one block, and whose startup code writes to that block, has all three. That is why the hot path ends up with arrays. A pool allocator under the node containers is the other way out, if their interface has to stay.</p>`
      }
    ]
  }
}, []);
