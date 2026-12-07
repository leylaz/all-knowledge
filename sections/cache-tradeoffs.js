/* Section: Cache trade-offs
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "ctr"). */

section({
  id: "ctr",
  name: "Cache Trade-Offs",
  cap: "Size, associativity, line size, replacement, banking, write policy, by workload",
  sections: [
    { id: "workload-types", label: "The Workload Types Used Throughout" }
  ],
  body: `
<p>The first three pages set up the vocabulary and the measurements: <a href="#/cache-misses">Classifying Cache Misses</a> sorts misses into compulsory, capacity, conflict, and coherence, <a href="#/cache-stats">Tracking Cache Behavior in a Simulator</a> lists the counters a model keeps and when to increment them, and <a href="#/cache-patterns">Workload Access Patterns</a> describes the access patterns programs are built from. Each later page takes one cache parameter and splits it into options. Every option covers its motivation, how it works, an example, its implementation, and the access patterns and workloads it helps and hurts. The page then ends with the math, its power, performance, and area (PPA) cost, and how it plays out for every workload type below.</p>
<h3 id="sec-workload-types">The Workload Types Used Throughout</h3>
<div class="tbl"><table>
<tr><th>Workload</th><th>Examples</th><th>Memory signature</th></tr>
<tr><td>Compute-bound</td><td>548.exchange2, 508.namd, crypto</td><td>Small working set, few misses</td></tr>
<tr><td>Pointer chasing</td><td>505.mcf, graphs, trees, linked lists</td><td><ul><li>Dependent, irregular misses</li><li>Low MLP</li></ul></td></tr>
<tr><td>Streaming</td><td>519.lbm, STREAM, memcpy</td><td><ul><li>Sequential, little reuse</li><li>Bandwidth-bound</li></ul></td></tr>
<tr><td>Large code footprint</td><td>Servers, browsers, 502.gcc</td><td>Instruction misses dominate</td></tr>
<tr><td>Branch-heavy integer</td><td>531.deepsjeng, 557.xz</td><td><ul><li>Moderate working set</li><li>Mispredicts dominate</li></ul></td></tr>
<tr><td>Blocked numerics</td><td>GEMM, stencils, convolutions</td><td>High reuse inside tiles</td></tr>
<tr><td>ML inference</td><td>Transformer and CNN inference on CPU</td><td><ul><li>Large weights streamed</li><li>Activations reused</li></ul></td></tr>
<tr><td>Multithreaded shared data</td><td>Databases, web servers, key-value stores</td><td>Shared LLC pressure, coherence traffic</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>A workload's L1 miss rate barely changes when you double L1 size, double associativity, or change replacement policy, but nearly halves when you double line size. What kind of workload is it?</p>`,
        a: `<ol><li>Insensitive to size, associativity, and replacement means there is little reuse to capture.</li><li>Sensitive to line size means each miss brings in data that is used soon after: strong spatial locality.</li><li>That is a <strong>streaming</strong> workload. A good prefetcher would give the same benefit without changing the line size.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>You can spend a fixed area budget on either a larger L2 or a smarter replacement policy plus a prefetcher. How do you decide?</p>`,
        a: `<p>Classify the target workloads first. Capacity helps when working sets sit just above the current size (cliff behavior). Replacement policy helps when the cache thrashes with scans or cyclic patterns larger than capacity. Prefetching helps streaming and strided access regardless of size. Measure miss-rate curves versus size per workload, the share of misses from scans, and stride coverage, then compare predicted IPC per mm² and per watt. A larger cache also adds latency and leakage, while the policy changes add little of either.</p>`
      }
    ]
  }
}, [
{
  id: "cache-misses",
  region: "ctr",
  title: "Classifying Cache Misses",
  sections: [
    { id: "four-cs", label: "The Four Kinds of Misses" },
    { id: "seen-set", label: "Seen-Set Tracking" },
    { id: "shadow", label: "Shadow Caches" },
    { id: "classify", label: "Classifying Every Miss" },
    { id: "coherence", label: "Detecting Coherence Misses" },
    { id: "example", label: "Worked Example" },
    { id: "pitfalls", label: "Pitfalls" },
    { id: "fixes", label: "What Each Class Points To" }
  ],
  body: `
<p>Before changing a cache parameter, find out why the cache misses. Each kind of miss has a different fix, and a parameter that removes one kind does nothing for the others. A performance model sorts every miss into one of four classes by running two pieces of bookkeeping next to the real cache: a seen set and a shadow cache.</p>

<h3 id="sec-four-cs">The Four Kinds of Misses</h3>
<p>Mark Hill's "three Cs" (1987), as presented in Hennessy and Patterson, plus the coherence miss that multicore systems add:</p>
<ul>
<li><strong>Compulsory (cold):</strong> the first access to a line. No cache, however large, could hold a line it has never seen. These misses happen even in an infinite cache.</li>
<li><strong>Capacity:</strong> the line was seen before but was evicted because the program touched more distinct lines since then than the cache holds. A fully associative cache of the same size would also miss.</li>
<li><strong>Conflict:</strong> the line was evicted because too many lines mapped to its set, even though the cache as a whole had room. A fully associative cache of the same size would have hit.</li>
<li><strong>Coherence:</strong> the line was in the cache but another core's write invalidated it. Without that write the access would have hit. It is <em>true sharing</em> when the two cores touch the same bytes and <em>false sharing</em> when they touch different bytes that happen to share a line.</li>
</ul>
<p>The definitions are relative: capacity and conflict are defined by comparison with a reference cache, and compulsory by the line size. The reference cache is the standard convention, not a law of nature, and the <a href="#/cache-misses/pitfalls">pitfalls</a> below come from that.</p>

<h3 id="sec-seen-set">Seen-Set Tracking</h3>
<p><strong>What it is.</strong> A set of every line address the cache has ever been asked for. An access is compulsory if its line is not yet in the set. Classification inserts the line on every access, so each line produces exactly one compulsory miss per run.</p>
<p><strong>How it's keyed.</strong> By line address, which is the byte address shifted right by log<sub>2</sub>(line size): address &gt;&gt; 6 for 64-byte lines. Two loads to different bytes of one line are one entry. The seen set belongs to one cache, so each private L1 has its own. A line that core 0 has already used is still compulsory for core 1's L1, because core 1's cache never held it.</p>
<p><strong>Implementation in a simulator.</strong></p>
<ul>
<li><strong>Hash set:</strong> simplest, but costs tens of bytes per entry with pointer-based tables.</li>
<li><strong>Two-level bitmap:</strong> one bit per line, allocated one page at a time as pages are first touched. A page table of bitmaps costs footprint / 512 bytes for 64-byte lines: an 8 GB footprint is 128 M lines, so 16 MB of bits.</li>
<li><strong>Bloom filter:</strong> fixed memory, but a false positive calls a compulsory miss "seen" and pushes it into the capacity or conflict count. Use it only when the footprint is too large for a bitmap and report the false-positive rate.</li>
</ul>

<h3 id="sec-shadow">Shadow Caches</h3>
<p><strong>What it is.</strong> A second cache model that sees the same access stream as the real cache but never affects timing or data. For miss classification the shadow is <em>fully associative with LRU replacement</em> and holds the same number of lines as the real cache: a 48 KB cache with 64-byte lines gets a 768-line shadow. A miss that this shadow also takes is a capacity miss. A miss the shadow would have hit is a conflict miss, because only the mapping to sets stopped the real cache.</p>
<p><strong>Implementation in a simulator.</strong> A hash map from line address to a node in a doubly linked list. The list is the LRU stack: a hit unlinks the node and moves it to the head, a miss inserts at the head and, when full, removes the tail. Both are O(1). A 32 MB LLC shadow has 524,288 nodes, about 20 MB of host memory at roughly 40 bytes per node.</p>
<p><strong>Every size at once.</strong> Mattson's stack algorithm (1970) records each access's <em>stack distance</em>: the number of distinct lines touched since the last access to the same line. A fully associative LRU cache of C lines hits exactly when that distance is below C, so one pass yields capacity-miss counts for every cache size (<a href="#/cache-size/cliffs">Cache Size</a> uses this to explain the miss curve's cliffs). A balanced tree over last-access times makes each step O(log n).</p>
<p><strong>In hardware.</strong> Shadow tags also appear on real chips, without data and only on a sample of sets. Utility-based cache partitioning (Qureshi and Patt, MICRO 2006) keeps an auxiliary tag directory per core on 32 sampled sets and counts hits by LRU stack position, which tells it how many ways each core would use well.</p>

<h3 id="sec-classify">Classifying Every Miss</h3>
<p>Update all the bookkeeping on every access, whether the real cache hits or not, then classify in this order:</p>
<pre><code>/* L = address &gt;&gt; log2(line size), for one access by core c */
bool real_hit   = cache_access(&amp;real[c], L);
bool shadow_hit = fa_lru_access(&amp;shadow[c], L);  /* always updated */
bool first      = seen_insert(&amp;seen[c], L);      /* true if L is new */
bool inval      = inval_take(&amp;inval[c], L);      /* clears the mark */

if (real_hit)              return HIT;
if (inval &amp;&amp; shadow_hit)   return COHERENCE;
if (first)                 return COMPULSORY;
if (!shadow_hit)           return CAPACITY;
return CONFLICT;</code></pre>
<p>Coherence comes first because an invalidated line has been seen before and the shadow, which never sees invalidations, would otherwise call it a conflict. Compulsory comes before capacity because the shadow also misses on a line's first access.</p>

<h3 id="sec-coherence">Detecting Coherence Misses</h3>
<ul>
<li><strong>Mark invalidations.</strong> When the protocol invalidates line L in core c's cache because another core wrote it, add L to an invalidated set for core c. A refill of L takes the mark away.</li>
<li><strong>Check that it would have hit.</strong> Count a coherence miss only if the shadow still holds L. If the shadow has also evicted it, the line would have left anyway, and the miss is capacity.</li>
<li><strong>Split true from false sharing.</strong> Record, per line, a byte mask of what the remote writer changed. If the missing access reads none of those bytes, the miss is false sharing (the definition of Dubois and colleagues, 1993). Report it by line and load PC so the layout fix is obvious.</li>
<li><strong>Downgrades count too.</strong> A write to a line that another core's read downgraded from Modified or Exclusive to Shared needs an upgrade request. Count these separately as coherence upgrades: the data is present, so they are not misses in the data sense, but they cost a round trip.</li>
</ul>

<h3 id="sec-example">Worked Example</h3>
<p>A direct-mapped cache with 4 one-line sets (set = line mod 4) and its 4-line fully associative LRU shadow. Core 0 makes 10 accesses, and core 1 writes line 2 between accesses 5 and 6:</p>
<div class="tbl"><table>
<tr><th>Access</th><th>Line</th><th>Set</th><th>Real cache</th><th>Shadow (MRU → LRU)</th><th>Seen before?</th><th>Class</th></tr>
<tr><td>0</td><td>0</td><td>0</td><td>miss</td><td>0</td><td>no</td><td>compulsory</td></tr>
<tr><td>1</td><td>4</td><td>0</td><td>miss, evicts 0</td><td>4 0</td><td>no</td><td>compulsory</td></tr>
<tr><td>2</td><td>0</td><td>0</td><td>miss, evicts 4</td><td>0 4 (hit)</td><td>yes</td><td><strong>conflict</strong></td></tr>
<tr><td>3</td><td>1</td><td>1</td><td>miss</td><td>1 0 4</td><td>no</td><td>compulsory</td></tr>
<tr><td>4</td><td>2</td><td>2</td><td>miss</td><td>2 1 0 4</td><td>no</td><td>compulsory</td></tr>
<tr><td>5</td><td>3</td><td>3</td><td>miss</td><td>3 2 1 0 (evicts 4)</td><td>no</td><td>compulsory</td></tr>
<tr><td colspan="7">Core 1 writes line 2, invalidating it in core 0's cache. The shadow keeps it.</td></tr>
<tr><td>6</td><td>2</td><td>2</td><td>miss</td><td>2 3 1 0 (hit)</td><td>yes, invalidated</td><td><strong>coherence</strong></td></tr>
<tr><td>7</td><td>3</td><td>3</td><td>hit</td><td>3 2 1 0 (hit)</td><td>yes</td><td>hit</td></tr>
<tr><td>8</td><td>5</td><td>1</td><td>miss, evicts 1</td><td>5 3 2 1 (evicts 0)</td><td>no</td><td>compulsory</td></tr>
<tr><td>9</td><td>4</td><td>0</td><td>miss, evicts 0</td><td>4 5 3 2 (miss)</td><td>yes</td><td><strong>capacity</strong></td></tr>
</table></div>
<p>Result: 9 misses, made up of 6 compulsory, 1 conflict, 1 coherence, and 1 capacity. Access 2 shows the conflict case: lines 0 and 4 share set 0 while sets 1 to 3 are empty. Access 9 shows capacity: lines 1, 2, 3, 5, and 0 were touched after line 4's last use, five distinct lines for a four-line cache.</p>

<h3 id="sec-pitfalls">Pitfalls</h3>
<ul>
<li><strong>Negative conflict counts.</strong> The real cache can hit where the fully associative LRU shadow misses. A loop over C + 1 lines gets zero hits in a C-line LRU shadow, but a set-associative cache whose sets each see fewer lines, or one with a smarter policy, hits some of them. Subtracting totals (real misses − shadow misses) then gives a negative conflict count. Classifying each miss avoids negative numbers, but also count the "real hit, shadow miss" accesses, since they show the shadow is not a lower bound.</li>
<li><strong>Policy dependence.</strong> With an OPT shadow instead of LRU, many capacity misses become "policy misses" that a better replacement policy could remove. Some studies report capacity, conflict, and policy misses separately for this reason.</li>
<li><strong>Prefetching.</strong> A prefetched line's first demand access is a hit, so prefetching hides compulsory misses. Feed prefetch fills into the seen set and shadow too and tag each miss by whether a prefetch was in flight, or classify a no-prefetch run as the baseline.</li>
<li><strong>Multi-level caches.</strong> Classify each level against its own input stream. The L2 sees L1 misses and L1 writebacks, not the program's loads, so an L2 conflict miss says nothing about the L1.</li>
<li><strong>Line size changes the answer.</strong> Doubling the line size halves the seen set and moves some compulsory misses into hits. Compare classifications only between runs with the same line size.</li>
</ul>

<h3 id="sec-fixes">What Each Class Points To</h3>
<div class="tbl"><table>
<tr><th>Class</th><th>What fixes it</th><th>Where to read more</th></tr>
<tr><td>Compulsory</td><td><ul><li>Prefetching</li><li>Larger lines or sectored lines with adjacent-line fetch</li></ul></td><td><a href="#/cache-line">Cache-Line Size</a>, <a href="#/cache-patterns/stream">Sequential Streaming</a></td></tr>
<tr><td>Capacity</td><td><ul><li>A larger cache</li><li>Software blocking</li><li>A thrash-resistant policy that keeps part of the working set</li></ul></td><td><a href="#/cache-size">Cache Size</a>, <a href="#/cache-replacement">Replacement Policies</a>, <a href="#/cache-patterns/tiled">Blocked and Tiled Loops</a></td></tr>
<tr><td>Conflict</td><td><ul><li>More ways</li><li>Index hashing or skewing</li><li>Padding arrays and rows</li></ul></td><td><a href="#/cache-assoc">Associativity</a>, <a href="#/cache-patterns/strided">Strided Access</a></td></tr>
<tr><td>Coherence</td><td><ul><li>Padding per-thread data to separate lines (false sharing)</li><li>Fewer shared writes, batching, or per-core copies (true sharing)</li></ul></td><td><a href="#/cache-patterns/shared">Shared and Producer-Consumer Data</a>, <a href="#/cache-write">Write Policies</a></td></tr>
</table></div>
<p>Miss classes are one breakdown of a single counter. <a href="#/cache-stats">Tracking Cache Behavior in a Simulator</a> covers the rest of what a model counts: MSHR merges, traffic to the next level, replays, and which counts belong at retirement.</p>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Appendix B (the three Cs) · Hill, "Aspects of Cache Memory and Instruction Buffer Performance," PhD thesis, UC Berkeley, 1987 · Mattson et al., "Evaluation Techniques for Storage Hierarchies," IBM Systems Journal, 1970 · Dubois et al., "The Detection and Elimination of Useless Misses in Multiprocessors," ISCA 1993 · Qureshi and Patt, "Utility-Based Cache Partitioning," MICRO 2006</p>`,
  practice: {
    guided: [
      {
        q: `<p>A 2-set, 2-way LRU cache (set = line mod 2) and its 4-line fully associative LRU shadow see core 0's accesses to lines 0, 2, 4, 0, 1, 6, 2, then core 1 writes line 1, then core 0 accesses 1, 4, 8, 0. Classify every access.</p>`,
        a: `<ol><li>Lines 0, 2, 4: first uses, all <strong>compulsory</strong>. They all map to set 0, so 4 evicts 0 (the LRU line of the set).</li><li>0: seen, real miss, but the shadow still holds it (shadow 4 2 0). <strong>Conflict.</strong> It evicts 2 from set 0.</li><li>1 and 6: first uses, <strong>compulsory</strong>. 6 evicts 4 from set 0, and the shadow evicts 2.</li><li>2: seen, real miss, and the shadow evicted it at the previous step. <strong>Capacity.</strong></li><li>Core 1's write invalidates line 1 in core 0's cache and marks it.</li><li>1: marked and still in the shadow (2 6 1 0). <strong>Coherence.</strong></li><li>4: seen, shadow evicted it when 2 came back. <strong>Capacity.</strong> 8: first use, <strong>compulsory</strong>. 0: the shadow evicted it when 4 came back. <strong>Capacity.</strong></li><li>Totals: 11 misses: 6 compulsory, 1 conflict, 3 capacity, 1 coherence.</li></ol>`
      },
      {
        q: `<p>A model of a Golden Cove core's 48 KB, 12-way L1D with 64 B lines runs 200 M loads and stores and takes 6.0 M misses. The seen set ends with 0.9 M lines. The 768-line fully associative LRU shadow misses 4.4 M times, and every shadow miss is also a real miss. 0.3 M real misses are to invalidated lines that the shadow still holds. Classify the misses and say what to try first.</p>`,
        a: `<ol><li>Compulsory = lines in the seen set = <strong>0.9 M</strong>. The footprint is 0.9 M × 64 B ≈ 58 MB.</li><li>The shadow misses on every compulsory access too, so capacity = 4.4 − 0.9 = <strong>3.5 M</strong>.</li><li>Coherence = <strong>0.3 M</strong> (the shadow hits on these, so they are not in the 4.4 M).</li><li>Conflict = 6.0 − 0.9 − 3.5 − 0.3 = <strong>1.3 M</strong>, about 22% of misses.</li><li>Capacity dominates (58%), so the working set is well beyond 48 KB: blocking, or relying on the L2, matters most. The 22% conflict share is high for 12 ways and suggests power-of-two strides or aligned arrays. Look at the per-PC conflict counts for a stride before adding ways.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your simulator subtracts total shadow-cache misses from total real-cache misses to get conflict misses, and one benchmark reports a negative number. Is the simulator broken? What would you report instead?</p>`,
        a: `<p>Not necessarily. The fully associative LRU shadow is not a lower bound: on a cyclic loop slightly larger than the cache it misses every time, while a set-associative cache, whose sets each see a different subset of lines, or a thrash-resistant policy can hit on part of the loop. Classify each miss individually (real miss and shadow hit means conflict, both miss means capacity) so no class goes negative, and also count "real hit, shadow miss" accesses as a separate column. If that column is large, compare against an OPT shadow as well, which splits out the misses a better policy could remove.</p>`
      },
      {
        q: `<p>Two threads increment their own counters in an array of 8-byte counters, and your model reports many coherence misses. How do you prove they are false sharing rather than true sharing, and what does the fix cost?</p>`,
        a: `<p>Record a byte mask per line of what each remote write changed, and on each coherence miss check whether the missing access touches any of those bytes. If the masks never overlap, every such miss is false sharing. Here thread 0 writes bytes 0 to 7 and thread 1 bytes 8 to 15 of the same line. Fix: align each counter to its own line (64 B, or 128 B on Intel parts whose L2 spatial prefetcher fetches line pairs). That costs 56 or 120 bytes of padding per counter, which is trivial for per-thread counters but can matter for large arrays of per-object locks.</p>`
      }
    ]
  }
},

{
  id: "cache-stats",
  region: "ctr",
  title: "Tracking Cache Behavior in a Simulator",
  sections: [
    { id: "keys", label: "Keying Every Counter" },
    { id: "counters", label: "The Counter Set" },
    { id: "when", label: "Counting at the Event vs at Retirement" },
    { id: "speculative", label: "Speculative and Flushed Accesses" },
    { id: "levels", label: "Upper-Level Misses vs Lower-Level Accesses" },
    { id: "checks", label: "Conservation Checks" },
    { id: "replays", label: "Load Replays" },
    { id: "occupancy", label: "Occupancy, MLP, and Latency" },
    { id: "derived", label: "Derived Metrics and Their Sources" },
    { id: "sweep", label: "Counting for a Cache Size Sweep" },
    { id: "pf-shadow", label: "A Demand-Only Shadow for the Prefetcher" },
    { id: "pf-alpha", label: "How the Prefetcher Changes α" },
    { id: "pitfalls", label: "Pitfalls" }
  ],
  body: `
<p>Miss rate alone hides most of what a cache model has to report. It doesn't say whether a miss went to the next level or merged with one already in flight, whether the load that took it ever retired, how many misses were outstanding at once, or how many times the load ran before it got its data. This page lays out the counters a performance model keeps for each cache, the moment each one is incremented, and the checks that keep them honest. <a href="#/cache-misses">Classifying Cache Misses</a> splits the miss counter by cause. Here the miss counter is one row among many.</p>

<h3 id="sec-keys">Keying Every Counter</h3>
<p>Count each access once, along independent dimensions, so that every total is the sum of its breakdown and no access lands in two cells. The keys come from two kinds of attributes. Per-request attributes belong to the access and are known when it arrives. Per-line attributes are stored beside the line's tag and say how the line got there and what has happened to it since.</p>
<p>Keep the level apart from the requester. Each cache (L1I, L1D, L2, an LLC slice) keeps its own counter set, so the level decides which set an access lands in and is not a key inside it. The requester says who sent the access, and one level has many of them.</p>
<p><strong>Per-request attributes.</strong></p>
<ul>
<li><strong>Requester:</strong> the agent the request came from. At the L2 there are seven:<ul>
<li>L1D demand (loads, and the RFOs and upgrades of stores)</li>
<li>L1I demand</li>
<li>L1D prefetcher</li>
<li>L1I prefetcher</li>
<li>L2 prefetcher</li>
<li>L1 dirty writeback</li>
<li>Page-table walker</li>
</ul>Incoming snoops come from the coherence fabric rather than from a level above, so the code below gives them a requester of their own.</li>
<li><strong>Core and SMT thread:</strong> which core or hardware thread (core 0, core 1, and so on) the request belongs to. A shared cache needs it, or one noisy core hides inside the totals. A prefetch carries the thread whose accesses trained it.</li>
<li><strong>Access type:</strong><ul>
<li>Demand load</li>
<li>Demand store, or the read-for-ownership (RFO) it sends on a miss</li>
<li>Upgrade: a store to a line held Shared, which needs ownership but no data</li>
<li>Instruction fetch</li>
<li>Hardware prefetch, split by prefetcher (L1 stride, L2 stream, and so on)</li>
<li>Software prefetch</li>
<li>Page-walk load</li>
<li>Writeback from the level above</li>
<li>Incoming snoop or invalidation</li>
</ul></li>
<li><strong>Lookup and MSHR outcome:</strong><ul>
<li>Hit</li>
<li>Primary miss: no request for the line is in flight, so the access allocates an MSHR (miss status holding register, a fill buffer on Intel cores) and sends a request to the next level</li>
<li>Secondary (merged) miss: an MSHR already holds a request for the line, so the access joins it as another target and sends nothing</li>
<li>Rejected, to be retried: no free MSHR, no free target slot in the matching MSHR, or a busy bank, so the access has to try again<ul>
<li>An MSHR holds the line's address and a short, fixed list of targets, one per load waiting on the line. Each target records which load it is (its load-queue entry or destination register) and the offset and size of its part of the line, so the fill can be handed to every waiting load.</li>
<li>A secondary miss merges by taking a free target slot. When every slot in the matching MSHR is taken, the load can't merge, and it can't allocate a second MSHR for the same line, so it is rejected like a load that found no free MSHR (<a href="#/dcache/non-blocking">Non-Blocking Caches</a>).</li>
<li>The two limits are different. No free MSHR means too many different lines are in flight. A full target list means too many loads are waiting on one line, as when a loop reads consecutive words of a line that hasn't arrived yet. A load can be blocked by a full target list while other MSHRs are free, and can merge while every MSHR is busy. Counting the two separately says whether a design needs more MSHRs or more targets per MSHR.</li>
</ul></li>
</ul></li>
<li><strong>Path:</strong> whether the access came from an instruction that retired, from one that was squashed, or (for prefetches, writebacks, and snoops) from no instruction at all. This dimension decides when a counter can be incremented, which the <a href="#/cache-stats/when">next</a> <a href="#/cache-stats/speculative">two sections</a> cover.</li>
</ul>
<p><strong>Per-line attributes.</strong></p>
<ul>
<li><strong>Fill requester:</strong> the requester whose miss brought the line in, written at the fill. A line the L1D prefetcher brought in stays an L1D-prefetcher line until it is evicted, however many demand loads hit it.</li>
<li><strong>Data source:</strong> the LLC, DRAM, or another core's cache. It isn't known at the miss, because the level below decides where the data comes from. It arrives with the fill response.</li>
<li><strong>Dirty bit:</strong> set by a store or by a dirty writeback from above, and it decides whether the eviction sends a writeback.</li>
<li><strong>Demand access count:</strong> how many demand accesses the line has served, saturating at 3 (the usefulness histogram below).</li>
<li><strong>Late flag:</strong> set when a demand access merged into the line's in-flight prefetch, so the prefetch was used but arrived after the demand needed it.</li>
</ul>
<p><strong>Which key each counter takes.</strong></p>
<ul>
<li><strong>Accesses, hits, and misses</strong> are keyed by requester and access type, because they describe the request.</li>
<li><strong>Inserts, evictions, and usefulness</strong> are keyed by fill requester, because they describe the line.</li>
<li><strong>Hits that need both</strong> go in <code>hit[requester][fill_requester]</code>. An L1D demand hit on a line the L2 prefetcher brought in lands in <code>hit[L1D demand][L2 prefetcher]</code>: a demand hit for the request, and a hit on a prefetched line for the line. A row sums to the requester's hits, and a column to the hits each kind of fill earned.</li>
</ul>
<p>Keying accesses by the line's fill requester instead fails twice:</p>
<ul>
<li><strong>A miss has no line yet.</strong> There is nothing to read a fill requester from, so misses would need a different key than hits, and hits plus misses would no longer add up to accesses for any key.</li>
<li><strong>A demand hit on a prefetched line is two events.</strong> It is a demand access, and it is a useful prefetch. Filing it under the prefetcher takes it out of the demand accesses and demand hits, so the demand hit rate drops and demand accesses stop matching what the level above sent.</li>
</ul>
<p>ChampSim keeps the two apart the same way: hits are counted by the request's type, and a demand hit on a block whose prefetch bit is set also counts one useful prefetch and clears the bit, so only the first demand hit makes the prefetch useful.</p>
<p><strong>The usefulness histogram.</strong> When a line leaves the cache, <code>line_access[fill_requester][bucket]</code> gets one count in bucket 0, 1, 2, or 3+, by the line's demand access count.</p>
<ul>
<li><strong>Starting value:</strong> a prefetch fill starts at 0, since no demand access has used it yet. A demand fill starts at 1, since the miss that brought it in was its first use. A writeback fill starts at 0, and page-walk loads count as demand.</li>
<li><strong>Only demand accesses increment it.</strong> A prefetch probe that hits, a writeback, or a snoop doesn't make a line useful.</li>
<li><strong>Late prefetches:</strong> a demand load that merges into an in-flight prefetch's MSHR marks the MSHR late. The fill copies the flag into the line and starts its count at 1, since the demand load used the data. Without the flag, a prefetch that arrived late but was used would reach eviction at 0 and be counted useless.</li>
<li><strong>Lines still resident:</strong> at the end of the run, walk the cache and add every valid line to its bucket as if it were evicted. Otherwise the histogram covers only lines that left, and the long-lived, heavily used lines are the ones missing.</li>
</ul>
<p>In a prefetcher's row, bucket 0 holds its useless prefetches and the other buckets its useful ones, with the late flag splitting off the late ones. In a demand row, bucket 1 holds lines that were filled and never touched again, the dead-on-arrival lines that insertion policies such as <a href="#/cache-replacement/lip">LIP</a> insert at the LRU position so they leave first.</p>
<p><strong>Eviction as its own event.</strong> An eviction isn't an access. Its counters are keyed by the victim's line attributes, not by the request that made room. For each victim, record:</p>
<ul>
<li><strong>Its fill requester and demand access count:</strong> into <code>evict[fill_requester]</code> and the usefulness histogram.</li>
<li><strong>Its dirty bit:</strong> a dirty victim sends a writeback to the next level, counted in <code>evict_dirty</code> here and as a writeback access there.</li>
<li><strong>Back-invalidation:</strong> an inclusive L2 has to remove any L1 copy of its victim, counted in <code>back_inval</code>. A later L1 miss to that line is an inclusion victim, not a capacity miss of the L1.</li>
</ul>
<p>Victims are often chosen at fill time, when the response arrives, rather than at the miss. The eviction counters then move in the fill's cycle, and the replacement state at that moment decides which line goes.</p>
<p>In C, the per-request keys fit one array, the per-line attributes sit beside each tag, and the line counters are keyed by fill requester:</p>
<pre><code>enum req  { RQ_L1D, RQ_L1I, RQ_PF_L1D, RQ_PF_L1I, RQ_PF_L2,
            RQ_WB, RQ_WALK, RQ_SNOOP, N_REQ };
enum acc  { LD, ST, UPG, IFETCH, PF_HW, PF_SW, WALK, WB, SNOOP, N_ACC };
enum outc { HIT, MISS_PRI, MISS_SEC, REJECTED, N_OUT };
enum src  { SRC_L2, SRC_LLC, SRC_PEER, SRC_DRAM, N_SRC };  /* levels below this one */

struct line_meta {                /* beside each tag */
    uint8_t fill_req;             /* enum req of the miss that filled it */
    uint8_t src;                  /* from the fill response */
    uint8_t dirty, late;
    uint8_t demand_acc;           /* saturates at 3 */
};

struct cache_stats {
    /* per request */
    uint64_t acc[N_THREADS][N_REQ][N_ACC][N_OUT];
    uint64_t hit[N_REQ][N_REQ];            /* [requester][fill_requester] */
    /* per line, by fill requester */
    uint64_t fill[N_REQ][N_SRC];
    uint64_t evict[N_REQ], evict_dirty[N_REQ], back_inval[N_REQ];
    uint64_t line_access[N_REQ][4];        /* demand accesses 0, 1, 2, 3+ */
    uint64_t late[N_REQ];
    /* MSHRs, prefetch issue, latency */
    uint64_t mshr_alloc, mshr_free;
    uint64_t mshr_full_cycles, target_full_cycles;
    uint64_t mshr_occ_sum, mshr_busy_cycles;   /* added every cycle */
    uint64_t pf_issued, pf_dropped;
    uint64_t lat_hist[N_ACC][N_SRC][N_BUCKETS];
};</code></pre>
<p><code>REJECTED</code> counts rejected attempts, not accesses. When a rejected access is tried again and accepted, it is counted once under its real outcome, so the number of accesses is the sum of the other three outcomes. A prefetcher's useful, late, and unused counts come out of its rows of <code>line_access</code> and <code>late</code>. Reset the struct when warmup ends, and dump it at fixed intervals as well as at the end, so phase changes show up.</p>

<h3 id="sec-counters">The Counter Set</h3>
<div class="tbl"><table>
<tr><th>Group</th><th>Counters</th><th>What they answer</th></tr>
<tr><td>Accesses</td><td><ul><li>Accesses by requester, type, and outcome (the array above)</li><li>Hits by requester and fill requester</li></ul></td><td>How often each kind of request hits, and how many misses actually leave the cache</td></tr>
<tr><td>MSHRs</td><td><ul><li>Allocations and frees</li><li>Merges (the secondary misses)</li><li>Cycles with every MSHR allocated</li><li>Cycles with a target list full</li><li>Occupancy added up every cycle</li><li>Cycles with at least one MSHR allocated</li></ul></td><td>Memory-level parallelism, mean miss lifetime, and whether the MSHR count is the limit</td></tr>
<tr><td>Fills and evictions</td><td><ul><li>Fills by fill requester and source (L2, LLC, another core's cache, DRAM)</li><li>Evictions by fill requester</li><li>Dirty evictions (writebacks)</li><li>Back-invalidations from an inclusive L2 or LLC</li><li>The usefulness histogram, demand accesses per line by fill requester</li></ul></td><td>Traffic to the next level, where data comes from, inclusion victims</td></tr>
<tr><td>Prefetch</td><td><ul><li>Issued</li><li>Dropped before issue (line present or already in flight, queue full)</li><li>Useful: a demand access hit the prefetched line</li><li>Late: a demand access merged into the prefetch's MSHR</li><li>Unused: evicted with its prefetch bit still set</li></ul></td><td>Accuracy, coverage, and timeliness (<a href="#/prefetch">Prefetching</a>)</td></tr>
<tr><td>Coherence</td><td><ul><li>Invalidations received</li><li>Upgrades (Shared to Modified)</li><li>Snoops that hit</li><li>Coherence misses, split into true and false sharing</li></ul></td><td>What sharing costs (<a href="#/cache-misses/coherence">Detecting Coherence Misses</a>)</td></tr>
<tr><td>Latency</td><td><ul><li>Histogram of miss latency per access type and data source</li><li>Total miss cycles</li></ul></td><td>The latency distribution, not just its mean</td></tr>
<tr><td>Ports and banks</td><td><ul><li>Bank conflicts</li><li>Cycles with every port busy</li><li>Tag-only lookups</li></ul></td><td>Whether hits are delayed even without misses</td></tr>
<tr><td>Replays</td><td><ul><li>Replay events, distinct loads, and cancelled dependents, per cause (<a href="#/cache-stats/replays">below</a>)</li></ul></td><td>Issue bandwidth lost to wrong guesses about the cache</td></tr>
</table></div>
<p>Simulators and real cores name many of the same events, and those are the numbers a model gets validated against:</p>
<ul>
<li><strong>gem5 caches:</strong> <code>mshrHits</code> (secondary misses) and <code>mshrMisses</code> (primary misses) next to the plain hit and miss counts, and <code>blockedCycles</code> split into "no MSHRs" and "no targets".</li>
<li><strong>Intel cores, Skylake and later:</strong> <code>MEM_LOAD_RETIRED.FB_HIT</code> (a retired load whose line was already in flight in a fill buffer), <code>L1D.REPLACEMENT</code> (lines filled into the L1D), <code>L1D_PEND_MISS.PENDING</code> (outstanding misses added up every cycle), and <code>L1D_PEND_MISS.FB_FULL</code>.</li>
</ul>

<h3 id="sec-when">Counting at the Event vs at Retirement</h3>
<p>A counter can be incremented at two moments, and the choice decides what it means.</p>
<p><strong>At the event.</strong> The cache increments its counters when it handles the access, in the cycle it looks up its tags. For most of what a cache sees this is the only option: prefetches, writebacks, and snoops belong to no instruction, and an L2 or LLC can't tell which instruction, if any, caused a request. Event counts describe what the hardware did. They include every lookup: those from wrong-path loads, from loads that were later flushed, and from each replay of the same load.</p>
<p><strong>At retirement.</strong> The core records how each memory instruction was served while it executes, and increments the counters only when the instruction commits. Retired counts describe the program: each instruction the program actually ran is counted once, wherever it got its data. Intel's <code>MEM_LOAD_RETIRED.*</code> events work this way: a load is counted as <code>L1_HIT</code>, <code>FB_HIT</code>, <code>L2_HIT</code>, <code>L3_HIT</code>, and so on only when it retires.</p>
<p><strong>Implementing retire-time counts.</strong> Give each load queue entry a small record that the memory pipeline fills in as the load executes:</p>
<pre><code>struct mem_record {
    uint8_t  src;        /* final data source: L1, FB, L2, LLC, DRAM, STQ forward */
    uint8_t  first_out;  /* outcome of the first L1D lookup */
    uint8_t  lookups;    /* L1D lookups made, replays included */
    uint8_t  replays;    /* times the load was reissued */
    uint16_t latency;    /* issue to data, last execution */
};</code></pre>
<p>Commit reads the record and increments the retired counters. A squash moves the record into the squashed counters (<a href="#/cache-stats/speculative">next section</a>) and frees the entry. Two choices have to be made explicitly:</p>
<ul>
<li><strong>Which execution counts.</strong> A replayed load runs more than once. Its final data source goes in <code>src</code>, but the scheduler's wakeup guess was tested against the first lookup, so keep that outcome too.</li>
<li><strong>Stores.</strong> A store writes the L1D after it commits, from the store buffer, so its write already happens after retirement. An RFO sent early, while the store is still speculative, is an event and may belong to a store that never commits.</li>
</ul>
<p><strong>Which questions each clock answers.</strong></p>
<ul>
<li><strong>Retired counts answer questions about the program:</strong> MPKI charged to the program's own loads, where retired loads got their data, per-PC miss profiles, load-to-use latency of the loads that mattered, and the memory part of a CPI stack. A wrong-path load's miss isn't part of the program, and a per-PC profile that includes it blames code that never ran.</li>
<li><strong>Event counts answer questions about the hardware:</strong> the cache's own miss rate, traffic and bandwidth to the next level, MSHR occupancy and MLP, port and bank pressure, prefetch accuracy and timeliness, energy, and every counter at the L2 and below.</li>
</ul>
<p><strong>MPKI is the metric most often computed with mixed clocks.</strong> Its denominator is always retired instructions. With an event-time numerator it counts the misses the hardware took per 1000 instructions of program, wrong-path and flushed loads included, which is what the next level has to serve. With a retire-time numerator it counts the misses the program's own loads took, which is what a CPI stack should charge. gem5's cache miss counts are event counts, so misses divided by committed instructions from gem5 output is the first kind. Neither is wrong, but the label has to say which one, and comparing a model's event-time MPKI with an MPKI built from <code>MEM_LOAD_RETIRED</code> makes the model look worse than it is. The full list of metrics and their clocks is in <a href="#/cache-stats/derived">Derived Metrics and Their Sources</a>.</p>
<p><strong>Why the denominator stays retired when the numerator doesn't.</strong> Retired instructions are the one unit of useful work that stays the same for a fixed binary across every configuration in a sweep, so dividing by them makes the results comparable. The numerator, by contrast, is meant to capture the traffic the cache actually handles. Wrong-path loads really do use bandwidth, ports, MSHRs, and energy, and they can pollute the cache or even prefetch lines the right path needs. So the hardware-view metric reads as cache cost per unit of useful work. If you want the program's own locality instead, count only retired accesses, which is a separate, cleaner stat.</p>

<h3 id="sec-speculative">Speculative and Flushed Accesses</h3>
<p>An out-of-order core runs loads it later throws away: loads on a mispredicted path, loads younger than a memory-ordering violation or an exception, and loads caught in any other pipeline flush. Their cache accesses were real. They took a port, they may have allocated an MSHR, and their fills now sit in the cache, where they may help a later load or push out a line it needed.</p>
<ul>
<li><strong>Never decrement event counters on a squash.</strong> The access happened, used bandwidth, and changed the cache. Subtracting it would make traffic and energy too low and break the <a href="#/cache-stats/checks">conservation checks</a>.</li>
<li><strong>Count the squash itself.</strong> When a load is squashed, add its record to a squashed set of counters, split by cause: branch mispredict (wrong path), memory-ordering flush (right path, it will run again), and exception or other flush. Then every L1D lookup is accounted for, where each term adds up the <code>lookups</code> field of that group's records:<div class="math chain"><span>\\(\\displaystyle L_{\\text{event}} = L_{\\text{retired}} + L_{\\text{squashed}} + L_{\\text{in flight}} \\)</span></div>The squashed share of misses by cause shows how much of the L2's traffic comes from loads the program never kept.</li>
<li><strong>Leave the MSHR's request alone.</strong> A squashed load that allocated an MSHR doesn't cancel the request: the line still arrives and is filled, and the data may be useful. Remove only the squashed load's target, so the response doesn't wake a load that no longer exists. A squashed secondary miss just leaves the MSHR with one target fewer.</li>
<li><strong>Track what wrong-path fills did.</strong> Treat a line filled for a load that never retired like a prefetched line. Set a bit on the fill, count it useful when a retired load first hits it, and unused when it is evicted with the bit still set. Wrong-path loads often touch data the right path needs right after the branch resolves, so on some workloads they act as a free prefetcher. Also record which lines their fills evicted, and count a pollution miss when a retired load misses on one of those next. A model that never executes the wrong path loses both effects, which changes its miss counts and its IPC.</li>
<li><strong>Miss classification sees them too.</strong> The seen set and shadow cache of <a href="#/cache-misses/classify">Classifying Every Miss</a> run on the cache's input stream, so a line first touched on the wrong path takes its compulsory miss there, and the right-path load that uses it later hits.</li>
<li><strong>Trace-driven models only see the right path.</strong> Their event and retired counts differ only by replays. Their L2 traffic is therefore closer to hardware's retired counts than to its event counts, which matters when validating against L2 request counters.</li>
</ul>

<h3 id="sec-levels">Upper-Level Misses vs Lower-Level Accesses</h3>
<p>The number of requests an L2 receives from an L1D is not the L1D's miss count. For a write-back L1D with MSHR merging, the requests are:</p>
<div class="math chain"><span>\\(\\displaystyle A_{\\text{L2}} = M_{\\text{primary}} + U + P_{\\text{sent}} + W_{\\text{dirty}} \\)</span></div>
<p>where M<sub>primary</sub> counts primary misses (loads and RFOs), U upgrades, P<sub>sent</sub> the prefetch requests that left the L1D, and W<sub>dirty</sub> dirty evictions. The terms differ from the miss count in both directions:</p>
<ul>
<li><strong>Secondary misses never leave.</strong> They merge into an MSHR, so the L1D's miss count is larger than the number of requests its demand misses send.</li>
<li><strong>Prefetches, upgrades, and writebacks arrive without a demand miss.</strong> An L1 prefetcher's requests are L2 accesses that no load missed on, an upgrade asks for ownership of a line the L1D already holds, and a dirty eviction sends a line down.</li>
<li><strong>Retries can be counted twice.</strong> If the L2 rejects a request because its queue is full and the L1D sends it again, count it once, in the cycle it is accepted, on both sides.</li>
<li><strong>A unified L2 has other requesters.</strong> It also takes L1I misses and page-walk loads, so split its count by requester before comparing.</li>
</ul>
<p>The same holds at every boundary: LLC accesses from an L2, and DRAM reads from the LLC. Hennessy and Patterson define two miss rates for a lower level. The local miss rate is L2 misses over L2 accesses, and the global miss rate is L2 misses over the CPU's memory accesses. An L2's local miss rate looks poor because the L1 already took the easy hits. MPKI per level avoids choosing a denominator at all.</p>
<p><strong>Why this comparison is the most valuable check on the page.</strong></p>
<ul>
<li><strong>It catches the bugs that don't crash.</strong> A model that occasionally drops a request, sends a retry as a new request, or never merges secondary misses still runs to the end and reports an IPC a few percent off. Nothing looks wrong. Comparing what one level sent against what the next level received finds the bug in the interval where it starts.</li>
<li><strong>It sets the load on the next level.</strong> L2 bank and port pressure, queue occupancy, and DRAM bandwidth follow from the L2's request count, not from the L1's MPKI. A model that skips merging sends every secondary miss down and overstates L2 traffic. One that forgets prefetches or writebacks understates it.</li>
<li><strong>It explains mismatches with hardware.</strong> Hardware L2 request counters count what the L2 received, prefetches and RFOs included, while L1 miss counters count what the L1 missed. When the two don't line up, the identity above turns "the L2 numbers don't match" into a check of each term.</li>
<li><strong>It ties each level's classification to its input.</strong> A level classifies misses against its own input stream (<a href="#/cache-misses/pitfalls">Pitfalls</a> of miss classification). The per-requester split of that stream tells whether an L2 capacity problem comes from demand data, prefetches, or writebacks.</li>
</ul>

<h3 id="sec-checks">Conservation Checks</h3>
<p>Turn the identities into assertions that run at every stats dump. Each one is cheap, and each catches a whole class of bugs:</p>
<div class="tbl"><table>
<tr><th>Check</th><th>What a failure means</th></tr>
<tr><td>Hits + primary misses + secondary misses = accesses, for each requester and type</td><td>An access was counted under two outcomes, or under none</td></tr>
<tr><td>Sum of <code>hit[r][f]</code> over fill requesters f = hits of requester r</td><td>A hit counted on the request side but not the line side, or the other way round</td></tr>
<tr><td>Lines resident at the reset + fills = evictions + lines resident at the dump, for each fill requester</td><td>A fill or eviction that wasn't logged, or a line whose fill requester changed while it was resident</td></tr>
<tr><td>Requests the L1D sent = requests the L2 accepted from that L1D, for each type</td><td>A request was lost or duplicated at the interface</td></tr>
<tr><td>MSHR allocations = MSHR frees + MSHRs allocated at the dump</td><td>A leaked MSHR, which shows up as a deadlock long after the bug</td></tr>
<tr><td>Fills = MSHR frees, apart from uncacheable requests</td><td>A response that never filled, or a fill that no request asked for</td></tr>
<tr><td>Dirty evictions at the L1D = writebacks the L2 accepted from it</td><td>Lost writebacks, which in a model that carries data means silently wrong values</td></tr>
<tr><td>Event-time lookups = retired + squashed + in-flight lookups</td><td>A record lost on some squash path</td></tr>
<tr><td>Occupancy sum = sum of MSHR lifetimes, counting those still allocated up to the dump</td><td>Occupancy sampled at the wrong point in the cycle, or an MSHR freed without being logged</td></tr>
</table></div>

<h3 id="sec-replays">Load Replays</h3>
<p>A load replays when it was issued, or its dependents were woken, on an assumption that turned out false, so it and possibly its dependents go through the pipeline again (<a href="#/replay">Selective Replay</a>). Replays are not misses. One miss can cause several, and a replay can happen with no miss at all. Count them separately, split by cause:</p>
<ul>
<li><strong>L1D miss after a speculative wakeup:</strong> the scheduler woke dependents in time for a hit (<a href="#/scheduler/speculative-wakeup">Speculative Wakeup</a>), and they are cancelled and reissued (<a href="#/replay/later">Replay in Later Cores</a>).</li>
<li><strong>Late hit after a way mispredict:</strong> the way predictor or microtag picked the wrong way (<a href="#/dcache/way-pred">Way Prediction in the Data Cache</a>).</li>
<li><strong>Bank conflict:</strong> two loads in one cycle needed the same bank.</li>
<li><strong>No MSHR or no target slot:</strong> the load missed and couldn't allocate or merge, so it retries later (<a href="#/dcache/non-blocking">Non-Blocking Caches</a>).</li>
<li><strong>Store-to-load forwarding failure:</strong> the older store's data isn't ready, or the load only partly overlaps it (<a href="#/lsq/stores">The Store Queue</a>).</li>
<li><strong>DTLB miss:</strong> the load waits for a page walk and reissues (<a href="#/replay/later">the TLB on replay</a>).</li>
<li><strong>Cache-line split:</strong> a load that spans two lines needs a second pass.</li>
</ul>
<p>Memory-ordering violations are flushes, not replays: they refetch from the load and squash everything younger. Report them in the same table anyway, because they come from the same speculation. For each cause count three things:</p>
<ul>
<li><strong>Replay events:</strong> how often it happened.</li>
<li><strong>Distinct loads:</strong> how many loads replayed for it at least once. Many events per load means the same load replays over and over, as when it retries every cycle while the MSHRs stay full.</li>
<li><strong>Cancelled dependent µops:</strong> how many issue slots the replay wasted. This is the cost, and it is what a CPI stack should charge.</li>
</ul>
<p>Report them per 1000 retired instructions next to MPKI. Each load's record carries its replay count to retirement, so a retire-time histogram of replays per load shows how replays fall on the loads the program kept.</p>
<p><strong>Whether a replay is an L1 access.</strong> Whether a replayed lookup increments an L1 access counter depends on how the event is defined. Per-lookup counts are right for energy and port use, since every pass reads the tags and takes a port. Per-retired-load counts, the retired loads that hit the L1, missed it, or hit a fill buffer, are right for MPKI and for fitting α. A simulator should keep both: event-time lookups for the first, and the <code>src</code> of retired loads' records for the second. A replayed load usually hits on its later pass, so mixing the two inflates accesses and hits and makes the hit rate look better than the program's loads saw.</p>

<h3 id="sec-occupancy">Occupancy, MLP, and Latency</h3>
<p>Add the number of allocated MSHRs N(t) to a running sum every cycle, and count the cycles in which at least one is allocated. <a href="#/math-little">Little's Law</a> turns these two event-time counters into the two most useful numbers about misses:</p>
<div class="math chain"><span>\\(\\displaystyle \\text{MLP} = \\frac{\\sum_t N(t)}{\\text{cycles with } N(t) \\gt 0} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\bar{W} = \\frac{\\sum_t N(t)}{\\text{MSHR allocations}} \\)</span></div>
<p>MLP is the mean number of misses in flight while any is in flight (<a href="#/latency-tolerance/mlp">What Memory-Level Parallelism Means</a>), and W̄ is the mean time an MSHR stays allocated. Intel cores count the same sum as <code>L1D_PEND_MISS.PENDING</code> and the busy cycles as <code>L1D_PEND_MISS.PENDING_CYCLES</code>, and Intel's top-down analysis divides them the same way. Its mean miss latency, though, divides the pending sum by retired loads that missed the L1D or hit a fill buffer. That mixes the two clocks: the sum includes misses from loads that never retired and the count doesn't, so the mean comes out high when many misses are wrong-path.</p>
<ul>
<li><strong>Keep a histogram, not just a mean.</strong> L1D miss latency mixes L2 hits, LLC hits at different distances on the ring or mesh, and DRAM row hits and conflicts, and one mean hides which of them moved. Bucket by data source and by power-of-two latency, for each access type.</li>
<li><strong>Read MLP against the MSHR count.</strong> If MLP sits near the number of MSHRs and the all-allocated counter is high, the MSHRs are the limit, and more of them, or prefetching into the L2 instead of the L1D, would help. If MLP is far below the count, the misses are serialized by dependences, and more MSHRs do nothing.</li>
</ul>

<h3 id="sec-derived">Derived Metrics and Their Sources</h3>
<p>A ratio is safest when both sides come from the same clock. A mixed ratio, such as MPKI with an event-time numerator, is fine as long as its label says so.</p>
<div class="tbl"><table>
<tr><th>Metric</th><th>Computed as</th><th>Clock</th></tr>
<tr><td>MPKI, program view</td><td>Retired loads that missed the L1D or hit a fill buffer, per 1000 retired instructions</td><td>Retired</td></tr>
<tr><td>MPKI, hardware view</td><td>Event-time demand misses per 1000 retired instructions</td><td>Event over retired</td></tr>
<tr><td>Miss rate of the cache</td><td>(Primary + secondary misses) / accesses, for each type</td><td>Event</td></tr>
<tr><td>Local and global miss rate</td><td>L2 misses / L2 accesses, and L2 misses / CPU memory accesses</td><td>Event</td></tr>
<tr><td>Data-source breakdown</td><td>Retired loads by <code>src</code></td><td>Retired</td></tr>
<tr><td>Load-to-use latency</td><td>Sum of <code>latency</code> / retired loads</td><td>Retired</td></tr>
<tr><td>Per-PC miss profile</td><td>Retired records grouped by load PC</td><td>Retired</td></tr>
<tr><td>Memory part of a CPI stack</td><td>Cycles the ROB head is a load waiting on data, by data source</td><td>Retired (the ROB head is almost always a right-path instruction)</td></tr>
<tr><td>Bandwidth to the next level</td><td>(Fills + writebacks) × line size / cycles</td><td>Event</td></tr>
<tr><td>MLP and mean MSHR lifetime</td><td>As in the previous section</td><td>Event</td></tr>
<tr><td>Prefetch accuracy</td><td>(Useful + late) / issued</td><td>Event</td></tr>
<tr><td>Prefetch coverage</td><td>(Misses without prefetching − misses with it) / misses without it</td><td>Retired misses from two runs, so wrong-path changes don't count as coverage</td></tr>
<tr><td>Prefetch timeliness</td><td>Late / (useful + late)</td><td>Event</td></tr>
<tr><td>Replay rate</td><td>Replay events and cancelled µops, per 1000 retired instructions</td><td>Event over retired</td></tr>
<tr><td>Energy</td><td>Lookups and fills by type × energy of each</td><td>Event</td></tr>
</table></div>

<h3 id="sec-sweep">Counting for a Cache Size Sweep</h3>
<p>A size sweep is how α in the power law of <a href="#/cache-size/miss-curve">The Miss Curve</a> gets measured, the way Hartstein et al. (2006) fit it across many workloads:</p>
<div class="math chain"><span>\\(\\displaystyle M(C) = M_{0} \\left(\\frac{C}{C_{0}}\\right)^{-\\alpha} \\)</span></div>
<p>M is in misses per access to this cache. Most sweeps report MPKI instead, which is the miss rate times APKI. MPKI gives the same α only if this cache's APKI is the same at every size, and only if "access" and "miss" mean the same thing at every size. Compiler and code changes (spills, loop-invariant code motion, fusion, unrolling, vectorization) change APKI only between binaries. A sweep uses one fixed binary, so the only question is whether the cache's size feeds back into its own APKI or into what the counters record.</p>
<p><strong>Which APKI.</strong> The L2's access counters split into classes by requester (<a href="#/cache-stats/keys">Keying Every Counter</a>), and the law needs only one of them. Each is per 1000 retired instructions:</p>
<ul>
<li><strong>Demand APKI:</strong> L1D load and RFO misses plus L1I misses, counted as primary misses after MSHR merging, since a secondary miss never reaches the L2.</li>
<li><strong>Prefetch APKI:</strong> requests from the L1D prefetcher, the L1I prefetcher, and the L2 prefetcher.</li>
<li><strong>Total APKI:</strong> demand + prefetch + writebacks + page-walk reads + upgrades, plus snoops if the L2 counts them as accesses.</li>
</ul>
<p>The L2 prefetcher's requests start as probes of the L2's own tags. Count them in three counters: probes, probe hits (the line is already there, so the prefetch is dropped), and probe misses (sent to the LLC). Probes belong in total APKI, since they take tag ports and energy, but keep them out of the APKI and the misses used in the law. A probe miss is a prefetch, not a demand miss, and how many probes miss moves with L2 size.</p>
<p>The table takes an L2 sweep unless a row says otherwise.</p>
<div class="tbl"><table>
<tr><th>Mechanism</th><th>What changes with size</th><th>Counter it contaminates</th><th>How to count cleanly</th><th>Explained in</th></tr>
<tr><td>Late L1D prefetches</td><td>An L1D prefetch that hits in a bigger L2 returns sooner, so more are on time</td><td>The L1's miss count: the demand load is a secondary miss when the prefetch is late and a hit when it is on time. The L2's APKI moves only if the late demand load reaches the L2 again, as when the prefetch is tracked only at the L2 and the load merges in the L2's MSHR.</td><td>Count late and useful prefetches apart from demand outcomes, and fit on primary misses</td><td><a href="#/prefetch/three-metrics">Three Metrics</a></td></tr>
<tr><td>Dropped L1D prefetches</td><td>Fewer prefetches miss in a bigger L2, so fewer are dropped under bandwidth pressure</td><td>L2 demand APKI: a dropped prefetch followed by a demand miss costs two L2 accesses, and a prefetch that hits costs one</td><td>Count prefetch requests and drops in their own counters</td><td><a href="#/prefetch/three-metrics">Three Metrics</a></td></tr>
<tr><td>Prefetch requests counted as accesses</td><td>How many prefetches are sent, and how many hit, both move with size</td><td>Whether APKI is demand-only or total</td><td>Keep prefetch requests out of the demand counters, split by prefetcher</td><td><a href="#/cache-stats/keys">Keying Every Counter</a></td></tr>
<tr><td>The cache's own prefetcher</td><td>An L2 prefetcher trained on L2 misses issues fewer requests when a bigger L2 misses less, and how many demand misses it removes or causes changes with size</td><td><ul><li>Total L2 accesses and misses, and the L3's input</li><li>Which demand accesses miss, the numerator itself: covered misses become hits, and pollution misses appear</li><li>With an inclusive L2, demand APKI: its fills evict victims that back-invalidate L1 copies, and the L1 misses that follow raise it</li></ul></td><td>A prefetcher-off sweep for the capacity-only α, plus a prefetcher-on sweep with a demand-only shadow at each size</td><td><ul><li><a href="#/cache-stats/pf-shadow">A Demand-Only Shadow for the Prefetcher</a></li><li><a href="#/prefetch/common-designs">Common Designs</a></li></ul></td></tr>
<tr><td>Inclusion</td><td>A bigger inclusive L2 evicts less often, so it back-invalidates fewer L1 lines</td><td>L1 re-misses, and with them L2 demand APKI</td><td>Count back-invalidations and the L1 misses to lines they removed</td><td><a href="#/cache-size/mpki-inclusion">The Miss Curve</a></td></tr>
<tr><td>Writebacks</td><td>Only through inclusion: a back-invalidated dirty L1 line forces a writeback</td><td>L2 accesses, if writebacks count as accesses. L2 misses, if writebacks that miss are counted as misses, which mixes non-demand misses into the count.</td><td>Keep writebacks in their own access and miss counters</td><td><a href="#/cache-stats/levels">Upper-Level Misses vs Lower-Level Accesses</a></td></tr>
<tr><td>Secondary misses, at a fixed L1 size</td><td>A bigger L2 returns fills sooner, so fewer later loads find their line in flight</td><td>The L1 miss count, if it includes secondary misses</td><td>Count primary and secondary misses separately</td><td><a href="#/dcache/non-blocking">Non-Blocking Caches</a></td></tr>
<tr><td>Replays from MSHR pressure</td><td>Fewer cycles with every MSHR busy, so fewer "no MSHR" rejections</td><td>Any per-attempt L1 access counter. Secondary misses move too, in either direction, as a second-order effect: fewer rejections let some loads issue sooner and land inside a fill window, but a rejected primary also lets later loads to its line pile up and merge once it gets an MSHR.</td><td>Count each load once, per instruction or at retirement</td><td><a href="#/cache-stats/replays">Load Replays</a></td></tr>
<tr><td>Wrong-path loads</td><td>A bigger cache resolves miss-dependent branches sooner, so fewer wrong-path loads issue</td><td>Event-time accesses and misses at every level</td><td>Count retired loads</td><td><a href="#/cache-stats/speculative">Speculative and Flushed Accesses</a></td></tr>
</table></div>
<p><strong>The mix shift in an L1 sweep.</strong> A secondary miss happens when another load reaches a line during its fill. That is common for streaming or sequential access, where eight 8-byte loads walk one 64 B line within a few cycles, and rare for scattered reuse, where the next touch of a line comes long after its fill. A load hits a fully associative LRU cache when its reuse distance, the number of distinct lines touched since its last use, is below the capacity (Mattson et al., 1970, in <a href="#/cache-size/cliffs">Why a Curve Has Cliffs</a>). Growing the L1 removes the misses whose reuse distance lies between the old and new capacities, which are the temporal-reuse ones. Streaming lines have effectively infinite reuse distance, so they miss at every size.</p>
<p>The secondaries per line don't change, but the misses that remain shift toward streaming lines, so the average number of secondaries per primary rises. A counter that includes secondary misses then falls more slowly than the primary misses, and the α fitted from it comes out lower. For example, take an L1D that doubles from 32 KB to 64 KB, on a workload where each temporal-reuse miss brings 0.25 secondary misses and each streaming miss brings 3, counted per 1000 retired instructions:</p>
<div class="tbl"><table>
<tr><th>Misses per 1000 instructions</th><th>32 KB</th><th>64 KB</th></tr>
<tr><td>Temporal-reuse lines, primary</td><td>20</td><td>12</td></tr>
<tr><td>Temporal-reuse lines, secondary</td><td>5</td><td>3</td></tr>
<tr><td>Streaming lines, primary</td><td>10</td><td>10</td></tr>
<tr><td>Streaming lines, secondary</td><td>30</td><td>30</td></tr>
<tr><td>All primary misses</td><td>30</td><td>22</td></tr>
<tr><td>All misses</td><td>65</td><td>55</td></tr>
<tr><td>Secondaries per primary</td><td>35 / 30 ≈ 1.17</td><td>33 / 22 = 1.5</td></tr>
</table></div>
<p>For one doubling, C<sub>1</sub>/C<sub>0</sub> = 2, so the fit reduces to α = −log<sub>2</sub>(M<sub>1</sub>/M<sub>0</sub>).</p>
<div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{primary}} = -\\log_2 \\frac{22\\ \\text{misses}}{30\\ \\text{misses}} \\)</span><span>\\(\\displaystyle \\approx 0.45 \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{all}} = -\\log_2 \\frac{55\\ \\text{misses}}{65\\ \\text{misses}} \\)</span><span>\\(\\displaystyle \\approx 0.24 \\)</span></div>
<p>The same cache looks about half as sensitive to capacity by the all-misses count. None of the gap comes from the cache. It comes from counting streaming loads that no capacity can help.</p>
<p><strong>A counting recipe for fitting α.</strong></p>
<ul>
<li><strong>In M and in the access count:</strong> demand loads, RFOs, and instruction fetches.</li>
<li><strong>In buckets of their own:</strong><ul>
<li>Upgrades, which are coherence traffic, not capacity misses</li>
<li>Page-walk loads, with α reported both with and without them</li>
</ul></li>
<li><strong>Out of both:</strong><ul>
<li>Prefetches, L1D prefetcher requests included. If an L1D prefetch fails, its demand load is already counted on its own. The number of prefetches and how they turn out both move with L2 size. And useless prefetches add a floor of misses that capacity doesn't touch.</li>
<li>Writebacks</li>
<li>Incoming invalidations</li>
</ul></li>
<li><strong>Primary and secondary misses counted separately:</strong> primary misses are MSHR allocations. Fit on primary misses unless the study is about secondary ones.</li>
<li><strong>Merges into an L2 prefetch labeled:</strong> a demand load that merges into an in-flight L2 prefetch is a secondary miss of the L2 and a late prefetch. Say whether M counts it as a miss, as a hit, or leaves it out, since its share moves with size.</li>
<li><strong>Each load counted once:</strong> per instruction or at retirement, not per lookup or replay.</li>
<li><strong>Two run sets:</strong> a prefetcher-off sweep for the capacity-only α, and a prefetcher-on sweep with the <a href="#/cache-stats/pf-shadow">demand-only shadow</a> running at every size. Keep the L1D prefetcher in the same setting in both, so only the L2 prefetcher differs between them.</li>
<li><strong>One parameter changed at a time:</strong> an L1 grows by adding ways, so its capacity and associativity move together (<a href="#/cache-size/small">Small, Fast L1 Caches</a>). Say so when reporting its α.</li>
<li><strong>Demand APKI checked across the sweep:</strong> if it moves, as it does with an inclusive L2, fit on the demand miss rate instead of demand MPKI (<a href="#/cache-stats/pf-metric">which metric</a>), and label which one was used.</li>
<li><strong>A third size:</strong> confirm the two-point fit against a third measured size (<a href="#/cache-size/miss-curve">The Miss Curve</a>).</li>
</ul>

<h3 id="sec-pf-shadow">A Demand-Only Shadow for the Prefetcher</h3>
<p>A prefetcher-on run reports what the shipped chip does, but its demand misses mix capacity with what the prefetcher added and removed. A shadow tag array pulls the two apart inside the same run.</p>
<ul>
<li><strong>What it is:</strong> a tag-only copy of the L2, with the same sets, ways, and replacement policy, and no data. It is fed only demand accesses and never prefetch fills, so it holds what the L2 would hold if the same demand stream ran without the prefetcher.</li>
<li><strong>How it reads:</strong> every demand access looks up both arrays, and the pair of outcomes says what the prefetcher did to it.</li>
</ul>
<div class="tbl"><table>
<tr><th>Real L2</th><th>Shadow</th><th>What it means</th></tr>
<tr><td>Hit</td><td>Miss</td><td>Covered miss: the prefetcher turned a miss into a hit</td></tr>
<tr><td>Miss</td><td>Hit</td><td>Pollution miss: a prefetch fill pushed out a line demand still needed</td></tr>
<tr><td>Miss</td><td>Miss</td><td>A miss the L2 would have had anyway</td></tr>
<tr><td>Hit</td><td>Hit</td><td>A hit either way</td></tr>
</table></div>
<p>Every shadow miss is a miss the L2 would have had without the prefetcher, so the shadow's miss count stands in for the prefetcher-off demand misses, covered ones included. A late prefetch needs no special bucket. Its demand load merges into the prefetch's MSHR, a miss in the real L2, and misses in the shadow, so it lands in "a miss either way". The prefetch saved only part of that miss's latency, and the late flag records it.</p>
<p><strong>Why simpler bookkeeping falls short.</strong></p>
<ul>
<li><strong>Primary misses plus hits on prefetched lines.</strong> Adding the demand hits on prefetched lines back to the real primary misses rebuilds the prefetcher-off misses from the covered side only. It misses pollution: a pollution miss looks like any other miss, so it is kept as if it would have happened anyway. The estimate of prefetcher-off misses comes out too high by the pollution, and the prefetcher's net benefit looks that much larger than it is.</li>
<li><strong>Storing the prefetch victim's address in the prefetched line.</strong> When prefetch P evicts V, P keeps V's tag, and a later demand miss to V counts as pollution. The record is inexact in both directions:<ul>
<li>It is lost when P is evicted, so a miss to V after that isn't counted as pollution even when it is.</li>
<li>While P lives, it claims V would have hit, even when later demand fills to the set would have evicted V anyway. In a 4-way LRU set, P evicts V. Demand loads keep hitting P, so it stays most recently used, while 4 new demand lines fill the other ways in turn. Without the prefetcher, 4 new lines in a 4-way LRU set push out every line that was there before, V included, so a demand access to V would miss either way. P still names V, so the miss is counted as pollution.</li>
</ul></li>
</ul>
<p>Feedback Directed Prefetching (Srinath et al., HPCA 2007) uses the published approximation: a pollution filter, a bit array indexed by a hash of the address of each demand-fetched line a prefetch evicts. A demand miss that finds its bit set counts as pollution. The filter outlives the prefetched line, so it fixes the first error, but it keeps the second and adds aliasing between addresses. The shadow has neither problem, at the cost of a second tag array in the simulator.</p>
<p><strong>The shadow's caveat.</strong> Its input is the demand stream of the prefetcher-on run, and the prefetcher changes that stream in two ways:</p>
<ul>
<li><strong>Inclusion re-fetches:</strong> with an inclusive L2, prefetch fills evict victims whose L1 copies are back-invalidated, and the L1 fetches them again. These are extra demand accesses the prefetcher-off run never makes, and they mostly hit in the shadow, which never lost the line.</li>
<li><strong>Timing:</strong> faster fills change the order in which accesses reach a set, and LRU depends on that order. They also resolve miss-dependent mispredicted branches sooner, so fewer wrong-path loads issue.</li>
</ul>
<p>So the shadow approximates the prefetcher-off run but doesn't replace it. Fit the capacity-only α from the real prefetcher-off sweep, and use the shadow to say what the prefetcher did at each size of the prefetcher-on sweep.</p>

<h3 id="sec-pf-alpha">How the Prefetcher Changes α</h3>
<p>Take an L2 doubling from 1 MB to 2 MB with the prefetcher off. Demand MPKI falls from 12.0 to 8.5, and 3.0 MPKI of that is a streaming floor that misses at both sizes. For one doubling, α = log<sub>2</sub>(M<sub>0</sub>/M<sub>1</sub>):</p>
<div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{off}} = \\log_2 \\frac{12.0\\ \\text{MPKI}}{8.5\\ \\text{MPKI}} \\)</span><span>\\(\\displaystyle \\approx 0.50 \\)</span></div>
<p>Now turn the prefetcher on, and suppose it covers exactly the streaming floor at both sizes, with no pollution. It removes 3.0 MPKI at each size, leaving 9.0 and 5.5:</p>
<div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{on}} = \\log_2 \\frac{12.0\\ \\text{MPKI} - 3.0\\ \\text{MPKI}}{8.5\\ \\text{MPKI} - 3.0\\ \\text{MPKI}} \\)</span><span>\\(\\displaystyle = \\log_2 \\frac{9.0\\ \\text{MPKI}}{5.5\\ \\text{MPKI}} \\)</span><span>\\(\\displaystyle \\approx 0.71 \\)</span></div>
<p>The curve is steeper with the prefetcher on. Capacity removed the same 3.5 MPKI either way, but with the prefetcher off the floor sat in both counts and diluted the drop. This is the floor-subtracted fit of <a href="#/cache-size/miss-curve">The Miss Curve</a>, done by the prefetcher instead of by arithmetic.</p>
<p><strong>When it flattens instead.</strong> A prefetcher-on α below the prefetcher-off one, such as 0.3 against 0.5, means the prefetcher covers misses that extra capacity would also remove, and it removes a bigger share of them at the small size. Say it covers 4.0 MPKI at 1 MB and 2.0 MPKI at 2 MB, all of them misses a bigger L2 would also have caught:</p>
<div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{on}} = \\log_2 \\frac{12.0\\ \\text{MPKI} - 4.0\\ \\text{MPKI}}{8.5\\ \\text{MPKI} - 2.0\\ \\text{MPKI}} \\)</span><span>\\(\\displaystyle = \\log_2 \\frac{8.0\\ \\text{MPKI}}{6.5\\ \\text{MPKI}} \\)</span><span>\\(\\displaystyle \\approx 0.30 \\)</span></div>
<ul>
<li><strong>Training on L2 misses adds to it.</strong> A prefetcher trained on L2 misses sees fewer misses at the bigger size, so it trains less and covers less there, which flattens the curve further.</li>
<li><strong>Pollution can't explain a flatter curve.</strong> Pollution usually shrinks as the cache grows, since a bigger L2 has more room for prefetches beside the demand lines. It adds more misses at the small size than at the big one, which steepens the curve.</li>
<li><strong>The shadow says which effect is at work.</strong> Its covered and pollution counts at each size show whether coverage fell with size, which flattens, or pollution fell with size, which steepens.</li>
</ul>
<p><strong>For sizing,</strong> the prefetcher-on α is the one that describes a chip that ships with the prefetcher. When it is lower, doubling the L2 is worth less on that chip than the prefetcher-off curve suggests, because the prefetcher already removed part of what the extra capacity would have.</p>
<p id="sec-pf-metric"><strong>Which metric.</strong> Switching from MPKI to miss rate changes only the denominator, while the prefetcher changes the numerator, so neither metric isolates capacity by itself. Removing the prefetcher's effect takes the shadow or the prefetcher-off run.</p>
<ul>
<li><strong>Non-inclusive L2:</strong> demand APKI doesn't move with L2 size, so demand MPKI and the demand miss rate give the same α.</li>
<li><strong>Inclusive L2:</strong> back-invalidations raise demand APKI more at small sizes, so the demand miss rate is safer.</li>
<li><strong>Either way,</strong> keep the numerator and the denominator in the same class, demand misses over demand accesses. Prefetch accesses in the denominator would mix in a count that moves with size.</li>
</ul>

<h3 id="sec-pitfalls">Pitfalls</h3>
<ul>
<li><strong>Counting replays as new accesses.</strong> Each lookup counted as a fresh demand access inflates the hit rate. Keep per-lookup and per-retired-load counts apart (<a href="#/cache-stats/replays">Load Replays</a>).</li>
<li><strong>Splitting one instruction into two.</strong> A line-crossing load makes two lookups. Count both at event time and the instruction once at retirement.</li>
<li><strong>Counting at different points on two sides of an interface.</strong> If the L1D counts a request when it is sent and the L2 when it is accepted, every retry shows up as a mismatch.</li>
<li><strong>Warmup.</strong> Reset the counters after warmup, but start the occupancy sum from the MSHRs already allocated, and don't count the fills of requests sent during warmup as unrequested.</li>
<li><strong>Prefetch bits that are never cleared.</strong> A line counted useful on every hit makes accuracy exceed 1.</li>
<li><strong>Interval boundaries.</strong> An instruction that executes in one interval and retires in the next puts its event counts and retired counts in different dumps. Compare the two clocks over whole runs or long intervals.</li>
<li><strong>Fitting α from a counter whose meaning changes with size.</strong> Prefetch timeliness, inclusion, secondary misses, and replays all move with cache size, so a counter that mixes them in gives a wrong α even with one binary (<a href="#/cache-stats/sweep">Counting for a Cache Size Sweep</a>).</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 2 and Appendix B (local and global miss rates, nonblocking caches) · Kroft, "Lockup-Free Instruction Fetch/Prefetch Cache Organization," ISCA 1981 · Binkert et al., "The gem5 Simulator," SIGARCH Computer Architecture News, 2011 · Yasin, "A Top-Down Method for Performance Analysis and Counters Architecture," ISPASS 2014 · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em> (performance monitoring events) · Mutlu et al., "Understanding the Effects of Wrong-Path Memory References on Processor Performance," WMPI 2004 · Srinath et al., "Feedback Directed Prefetching," HPCA 2007 · Mattson et al., "Evaluation Techniques for Storage Hierarchies," IBM Systems Journal, 1970 · Hartstein et al., "Cache Miss Behavior: Is It √2?," Computing Frontiers 2006</p>`,
  practice: {
    guided: [
      {
        q: `<p>A model of an out-of-order core reports its L1D demand-load misses at event time and at retirement. What is the L1D MPKI by each count, what share of the misses the hardware took came from loads that never retired, and how useful were the lines those loads brought in?</p><p>Given:</p><ul><li>Retired instructions: 400 M</li><li>Event-time counters at the L1D, for every demand-load lookup, wrong-path and flushed loads included:<ul><li>Primary misses: 9.6 M</li><li>Secondary misses: 3.6 M</li></ul></li><li>Retire-time counters, one per retired load, by how its execution was served:<ul><li>Primary miss: 7.2 M loads</li><li>Secondary miss (fill-buffer hit): 2.0 M loads</li></ul></li><li>Every retired load executed exactly once (no replays), so every event-time miss without a matching retired miss came from a load that never retired</li><li>Each primary miss fills one line</li><li>Lines filled for loads that never retired and later hit by a retired load before eviction: 1.5 M lines</li><li>MPKI counts primary plus secondary misses per 1000 retired instructions</li></ul>`,
        a: `<ol class="steps"><li><strong>Event-time MPKI.</strong> Every lookup the cache handled is in the event counters, so add the two kinds of misses and divide by the retired instructions.<div class="math chain"><span>\\(\\displaystyle \\text{MPKI}_{\\text{event}} = \\frac{9.6\\ \\text{M misses} + 3.6\\ \\text{M misses}}{400\\ \\text{M instructions}} \\)</span><span>\\(\\displaystyle = \\frac{13.2\\ \\text{M misses}}{400\\ \\text{M instructions}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{33}\\ \\textbf{misses}}{\\mathbf{1000}\\ \\textbf{instructions}} \\)</span></div></li><li><strong>Retired MPKI.</strong> Only the program's own loads are in the retired counters, each counted once.<div class="math chain"><span>\\(\\displaystyle \\text{MPKI}_{\\text{retired}} = \\frac{7.2\\ \\text{M misses} + 2.0\\ \\text{M misses}}{400\\ \\text{M instructions}} \\)</span><span>\\(\\displaystyle = \\frac{9.2\\ \\text{M misses}}{400\\ \\text{M instructions}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{23}\\ \\textbf{misses}}{\\mathbf{1000}\\ \\textbf{instructions}} \\)</span></div></li><li><strong>Misses from loads that never retired.</strong> Each retired load made one lookup, so its miss is also one of the event-time misses. The rest belong to loads that were squashed.<div class="math chain"><span>\\(\\displaystyle N_{\\text{squashed}} = 13.2\\ \\text{M misses} - 9.2\\ \\text{M misses} \\)</span><span>\\(\\displaystyle = 4.0\\ \\text{M misses} \\)</span></div><div class="math chain"><span>\\(\\displaystyle s = \\frac{4.0\\ \\text{M misses}}{13.2\\ \\text{M misses}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{30.3\\%} \\)</span></div></li><li><strong>Lines those loads filled.</strong> Only a primary miss sends a request and fills a line, so the squashed loads' fills are the primary misses the retired loads don't account for.<div class="math chain"><span>\\(\\displaystyle F_{\\text{squashed}} = 9.6\\ \\text{M fills} - 7.2\\ \\text{M fills} \\)</span><span>\\(\\displaystyle = 2.4\\ \\text{M fills} \\)</span></div><div class="math chain"><span>\\(\\displaystyle u = \\frac{1.5\\ \\text{M lines}}{2.4\\ \\text{M lines}} \\)</span><span>\\(\\displaystyle = \\mathbf{62.5\\%} \\)</span></div></li><li><strong>What it shows.</strong> The CPI stack and per-PC profile should use 23 misses per 1000 instructions, since those are the program's loads. The L2 has to serve every primary miss, 9.6 M requests, not the 7.2 M the retired counts suggest, so an L2 model sized from retired counts would see a quarter too little demand traffic. And the squashed loads acted as a prefetcher: 62.5% of their fills were later used by retired loads. Without wrong-path execution, those 1.5 M hits could become misses, raising retired MPKI by up to 1.5 M misses / 400 M instructions, 3.75 misses per 1000 instructions.</li></ol>`
      },
      {
        q: `<p>A model of a Golden Cove-like core reports these L1D and L2 counters for one interval. Does the L1D-to-L2 interface balance, and what are the L1D's MLP and mean fill-buffer lifetime?</p><p>Given:</p><ul><li>Interval length: 200 M cycles</li><li>L1D primary misses, each allocating a fill buffer and sending one request to the L2:<ul><li>Demand loads: 6.0 M</li><li>RFOs for stores: 1.1 M</li></ul></li><li>L1D secondary misses, merged into a fill buffer: 2.3 M</li><li>L1D hardware prefetcher:<ul><li>Requests generated: 4.3 M</li><li>Dropped before sending because the line was already in the L1D or in a fill buffer: 0.9 M</li><li>Every request sent allocates a fill buffer and sends one request to the L2</li></ul></li><li>Dirty L1D evictions, each sending one writeback to the L2 without allocating a fill buffer: 1.6 M</li><li>No upgrades, and no other request types travel from this L1D to the L2</li><li>Requests the L2 rejected because its queue was full, each sent again later by the L1D from the fill buffer it already holds: 0.7 M rejections</li><li>The L2 counts every request that arrives from this L1D, rejected ones included: 12.8 M arrivals</li><li>Fill buffers: 16</li><li>Fill-buffer occupancy added up every cycle: 504 M fill-buffer-cycles</li><li>Cycles with at least one fill buffer allocated: 84 M cycles</li><li>No fill buffer is allocated at the start or the end of the interval</li></ul>`,
        a: `<ol class="steps"><li><strong>Prefetch requests sent.</strong> Dropped prefetches never leave the L1D, so only the rest reach the L2.<div class="math chain"><span>\\(\\displaystyle P_{\\text{sent}} = 4.3\\ \\text{M requests} - 0.9\\ \\text{M requests} \\)</span><span>\\(\\displaystyle = 3.4\\ \\text{M requests} \\)</span></div></li><li><strong>Requests the L1D sent.</strong> Primary misses, sent prefetches, and writebacks each send one request. Secondary misses merge into a fill buffer and send nothing, so the 2.3 M are left out.<div class="math chain"><span>\\(\\displaystyle A_{\\text{sent}} = 6.0\\ \\text{M requests} + 1.1\\ \\text{M requests} + 3.4\\ \\text{M requests} + 1.6\\ \\text{M requests} \\)</span><span>\\(\\displaystyle = 12.1\\ \\text{M requests} \\)</span></div></li><li><strong>Requests the L2 accepted.</strong> The L2 counted rejected arrivals too, and each rejected request arrived again later, so subtract the rejections.<div class="math chain"><span>\\(\\displaystyle A_{\\text{accepted}} = 12.8\\ \\text{M arrivals} - 0.7\\ \\text{M rejections} \\)</span><span>\\(\\displaystyle = \\mathbf{12.1}\\ \\textbf{M requests} \\)</span></div>The interface balances. Compared without the rejection term, the L2 would seem to have received 0.7 M requests nobody sent, so both sides should count at acceptance. Compared with the L1D's miss count instead of its requests, the L2 would seem to have received far more than it should:<div class="math chain"><span>\\(\\displaystyle M_{\\text{L1D}} = 6.0\\ \\text{M misses} + 1.1\\ \\text{M misses} + 2.3\\ \\text{M misses} \\)</span><span>\\(\\displaystyle = 9.4\\ \\text{M misses} \\)</span></div></li><li><strong>Fill-buffer allocations.</strong> Every primary miss and every sent prefetch allocates one. Writebacks don't.<div class="math chain"><span>\\(\\displaystyle N_{\\text{alloc}} = 6.0\\ \\text{M allocations} + 1.1\\ \\text{M allocations} + 3.4\\ \\text{M allocations} \\)</span><span>\\(\\displaystyle = 10.5\\ \\text{M allocations} \\)</span></div></li><li><strong>Mean fill-buffer lifetime.</strong> No buffer is held at either end of the interval, so the occupancy sum is exactly the total of all the lifetimes, and Little's law divides it by the number of allocations.<div class="math chain"><span>\\(\\displaystyle \\bar{W} = \\frac{504\\ \\text{M fill-buffer-cycles}}{10.5\\ \\text{M allocations}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{48}\\ \\textbf{cycles}}{\\mathbf{1}\\ \\textbf{allocation}} \\)</span></div></li><li><strong>MLP.</strong> Divide the same sum by the cycles in which anything was outstanding.<div class="math chain"><span>\\(\\displaystyle \\text{MLP} = \\frac{504\\ \\text{M fill-buffer-cycles}}{84\\ \\text{M cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{6}\\ \\textbf{fill buffers} \\)</span></div></li><li><strong>What it shows.</strong> While misses are outstanding, about 6 of the 16 fill buffers are in use on average, so the buffer count isn't the usual limit. Check the all-buffers-full cycles before adding any: a few bursts can still fill all 16 while the average stays low.</li></ol>`
      },
      {
        q: `<p>A model runs one workload with its L1D at two sizes from real cores. What α does the power law give from all L1D misses, and from primary misses only, and why do the two differ?</p><p>Given:</p><ul><li>L1D sizes, both with 64 B lines and 64 sets:<ul><li>32 KB, 8-way, as on Zen 4</li><li>48 KB, 12-way, as on Zen 5</li></ul></li><li>The same binary at both sizes, with 200 M retired instructions and the same number of retired demand loads</li><li>Prefetchers off</li><li>Only demand loads are counted, each once at retirement, by how it was served</li><li>Counts at 32 KB:<ul><li>Primary misses (the load allocated an MSHR): 4.80 M</li><li>Secondary misses (the load merged into an MSHR already in flight): 3.10 M</li></ul></li><li>Counts at 48 KB:<ul><li>Primary misses: 3.90 M</li><li>Secondary misses: 2.95 M</li></ul></li><li>The law M(C) = M<sub>0</sub> (C/C<sub>0</sub>)<sup>−α</sup> is fit through the two sizes, with α = −ln(M<sub>1</sub>/M<sub>0</sub>) / ln(C<sub>1</sub>/C<sub>0</sub>)</li></ul>`,
        a: `<ol class="steps"><li><strong>Why counts can stand in for miss rates.</strong> Both runs retire the same demand loads, each counted once, so this cache's accesses are the same at both sizes. The ratio of two miss counts is then the ratio of the miss rates, which is all the fit uses.</li><li><strong>All misses at each size.</strong> Add primary and secondary misses.<div class="math chain"><span>\\(\\displaystyle M_{\\text{all},32} = 4.80\\ \\text{M misses} + 3.10\\ \\text{M misses} \\)</span><span>\\(\\displaystyle = 7.90\\ \\text{M misses} \\)</span></div><div class="math chain"><span>\\(\\displaystyle M_{\\text{all},48} = 3.90\\ \\text{M misses} + 2.95\\ \\text{M misses} \\)</span><span>\\(\\displaystyle = 6.85\\ \\text{M misses} \\)</span></div></li><li><strong>α from all misses.</strong><div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{all}} = -\\frac{\\ln\\left(\\dfrac{6.85\\ \\text{M misses}}{7.90\\ \\text{M misses}}\\right)}{\\ln\\left(\\dfrac{48\\ \\text{KB}}{32\\ \\text{KB}}\\right)} \\)</span><span>\\(\\displaystyle \\approx \\frac{0.1426}{0.4055} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.35} \\)</span></div></li><li><strong>α from primary misses.</strong><div class="math chain"><span>\\(\\displaystyle \\alpha_{\\text{primary}} = -\\frac{\\ln\\left(\\dfrac{3.90\\ \\text{M misses}}{4.80\\ \\text{M misses}}\\right)}{\\ln\\left(\\dfrac{48\\ \\text{KB}}{32\\ \\text{KB}}\\right)} \\)</span><span>\\(\\displaystyle \\approx \\frac{0.2076}{0.4055} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.51} \\)</span></div></li><li><strong>Where the secondaries went.</strong> Compare the secondaries per primary at each size with those that left along with the removed primaries.<div class="math chain"><span>\\(\\displaystyle k_{32} = \\frac{3.10\\ \\text{M secondaries}}{4.80\\ \\text{M primaries}} \\)</span><span>\\(\\displaystyle \\approx 0.65 \\)</span></div><div class="math chain"><span>\\(\\displaystyle k_{48} = \\frac{2.95\\ \\text{M secondaries}}{3.90\\ \\text{M primaries}} \\)</span><span>\\(\\displaystyle \\approx 0.76 \\)</span></div><div class="math chain"><span>\\(\\displaystyle k_{\\text{removed}} = \\frac{3.10\\ \\text{M secondaries} - 2.95\\ \\text{M secondaries}}{4.80\\ \\text{M primaries} - 3.90\\ \\text{M primaries}} \\)</span><span>\\(\\displaystyle \\approx 0.17 \\)</span></div></li><li><strong>Why they differ.</strong> The extra 16 KB removed misses whose reuse distance fell between the two capacities. Those were temporal-reuse lines, touched once or twice per fill, so only about 0.17 secondaries left with each removed primary. Streaming lines miss at both sizes and bring several secondaries each, so they make up more of what remains, and secondaries per primary rise from about 0.65 to 0.76. The all-misses count falls more slowly, and its α of 0.35 understates how much capacity helped. Report the primary-miss α of 0.51, and note that the ways grew from 8 to 12 along with the capacity, so it also includes any change in conflict misses.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>In your model, the L2 reports about 18% more requests from the L1D than the L1D reports misses. Is the model broken? List the legitimate reasons and the counter that confirms each.</p>`,
        a: `<p>Not necessarily, because the L1D's miss count was never supposed to equal the L2's request count. Assume both are event-time counts from the same interval, and that the L2 counter is for this L1D only. Rebuild the L2's count term by term:</p><ul><li><strong>L1 prefetches:</strong> requests the L1D prefetcher sent, which no load missed on. Confirm with prefetches issued minus dropped.</li><li><strong>Writebacks:</strong> each dirty eviction sends a request. Confirm with the L1D's dirty-eviction count.</li><li><strong>Upgrades:</strong> stores to Shared lines ask for ownership without missing. Confirm with the upgrade count.</li><li><strong>Retries:</strong> if the L2 counts arrivals and rejects some, each retry arrives twice. Confirm with the L2's rejection count, and fix it by counting at acceptance.</li><li><strong>Other requesters:</strong> if the L2 counter is really per core rather than per L1D, it also includes L1I misses and page walks. Confirm with a split by requester.</li></ul><p>Merging pulls the other way: secondary misses are L1D misses that never reach the L2, so subtract them. If the L1D count is a retire-time count instead, wrong-path primary misses are also missing from it. After all of that, the two sides must match exactly. Any remaining difference is a lost or duplicated request, and the interval where it first appears says where to look.</p>`
      },
      {
        q: `<p>One load is replayed and then flushed, and runs again before it retires. How many times does each L1D and replay counter increment, at event time and at retirement?</p><p>Given:</p><ul><li>Execution 1: the load's L1D lookup misses with no request for the line in flight, so it allocates a fill buffer. Three dependent µops had been woken for a hit, and they are cancelled.</li><li>Execution 2: the load replays after the fill and hits in the L1D.</li><li>An older store then resolves to the same address, so the load and everything younger are flushed as a memory-ordering violation and fetched again.</li><li>Execution 3: the refetched load takes its data from the store queue by forwarding. Its L1D lookup runs in parallel and hits, and that data is discarded.</li><li>The load then retires.</li><li>Every L1D lookup counts as an access at event time, and a retired load is counted by where its data came from.</li></ul>`,
        a: `<p>The hardware did three lookups and one miss, but the program's load never missed:</p><ul><li><strong>Event time:</strong><ul><li>L1D demand-load lookups: 3 (a miss, then two hits)</li><li>Primary misses: 1, and secondary misses: 0</li><li>Fill-buffer allocations: 1, and fills: 1</li><li>Replay events: 1, cause L1D miss after a speculative wakeup</li><li>Cancelled dependent µops: 3</li><li>Memory-ordering flushes: 1</li><li>Squashed load records: 1 (the first instance, carrying 2 lookups and 1 replay)</li></ul></li><li><strong>At retirement:</strong> 1 retired load with data source store-queue forward, so the L1 hit, fill-buffer hit, and L1 miss counters each get 0. Its record shows 1 lookup and 0 replays.</li></ul><p>The lookup identity holds: 3 event lookups = 1 retired + 2 squashed. The two views disagree for a good reason. Retired MPKI correctly says this load cost the program no miss, since the data it used came from the store. Event counts correctly say the L2 served a request and the scheduler wasted 3 issue slots. A model that counted the load at retirement by its first lookup would wrongly charge the program a miss, and one that counted all 3 lookups as demand accesses would inflate the hit rate.</p>`
      },
      {
        q: `<p>After a change to the L1D model, IPC on one benchmark drops 3%, yet the retired L1D MPKI and its split into compulsory, capacity, conflict, and coherence misses are unchanged. Which counters do you check next, and what would each one show?</p><p class="given">Assume the same binary, the same retired instruction count, and the same retired MPKI at the L2 and LLC.</p>`,
        a: `<p>Unchanged retired MPKI means the program's loads find their data in the same places, so the loss has to be in time per access, in work the program didn't keep, or in issue slots. Check in this order:</p><ul><li><strong>Replays by cause and cancelled µops:</strong> a new bank conflict, way mispredict, or MSHR-full retry costs issue slots without adding a miss.</li><li><strong>Hit and miss latency histograms by data source:</strong> a longer hit pipeline or a slower fill path moves the whole distribution while counts stay put.</li><li><strong>MSHR all-allocated cycles, target-full cycles, and MLP:</strong> fewer MSHRs or targets serialize misses that used to overlap. MPKI is the same, but the misses no longer hide each other.</li><li><strong>Event-time misses against retired ones:</strong> if more wrong-path or flushed loads now miss, the L2 gets extra traffic and the right path waits behind it.</li><li><strong>Prefetch timeliness:</strong> if prefetches now arrive late, loads that used to hit the prefetched line merge into its fill buffer. That moves loads from the L1 hit counter to the fill-buffer hit counter and adds latency. With MPKI defined to include fill-buffer hits, it would rise, so check whether MPKI was defined that way.</li><li><strong>Port and bank busy cycles:</strong> fewer load ports or a bank-mapping change lowers the number of loads per cycle without touching any miss.</li></ul><p>Then confirm with the CPI stack: whichever counter moved should explain about 3% of the cycles.</p>`
      }
    ]
  }
},

{
  id: "cache-patterns",
  region: "ctr",
  title: "Workload Access Patterns",
  sections: [
    { id: "stream", label: "Sequential Streaming" },
    { id: "strided", label: "Strided Access" },
    { id: "hot", label: "Small Hot Working Sets" },
    { id: "tiled", label: "Blocked and Tiled Loops" },
    { id: "pointer", label: "Pointer Chasing" },
    { id: "random", label: "Random Hash Lookups" },
    { id: "ifetch", label: "Instruction Fetch" },
    { id: "thrash", label: "Cyclic Loops Larger Than the Cache" },
    { id: "scan", label: "Hot Data Plus Scans" },
    { id: "shared", label: "Shared and Producer-Consumer Data" }
  ],
  body: `
<p>The section's <a href="#/r/ctr">workload types</a> describe whole programs. Programs are built from a handful of access patterns, and the cache sees the patterns. A database mixes pointer chasing through index trees with sequential table scans. GEMM is a blocked loop whose inner kernel streams. Each pattern below lists real workloads that are dominated by it, its locality, the miss class it mostly produces (see <a href="#/cache-misses">Classifying Cache Misses</a>), and the cache configuration that suits it best.</p>
<div class="tbl"><table>
<tr><th>Workload type</th><th>Main patterns</th></tr>
<tr><td>Compute-bound</td><td>Small hot working sets</td></tr>
<tr><td>Pointer chasing</td><td><ul><li>Pointer chasing</li><li>Cyclic loops larger than the cache</li></ul></td></tr>
<tr><td>Streaming</td><td><ul><li>Sequential streaming</li><li>Strided access</li></ul></td></tr>
<tr><td>Large code footprint</td><td>Instruction fetch</td></tr>
<tr><td>Branch-heavy integer</td><td><ul><li>Random hash lookups</li><li>Small hot working sets</li></ul></td></tr>
<tr><td>Blocked numerics</td><td><ul><li>Blocked and tiled loops</li><li>Strided access</li></ul></td></tr>
<tr><td>ML inference</td><td><ul><li>Hot data plus scans (weights scan, activations stay hot)</li><li>Random hash lookups (embedding tables)</li></ul></td></tr>
<tr><td>Multithreaded shared data</td><td><ul><li>Shared and producer-consumer data</li><li>Hot data plus scans</li></ul></td></tr>
</table></div>

<h3 id="sec-stream">Sequential Streaming</h3>
<p>Each element is touched once per pass, in address order. The STREAM triad is the canonical form:</p>
<pre><code>for (i = 0; i &lt; n; i++)
    a[i] = b[i] + s * c[i];</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li><code>memcpy</code>, <code>memset</code>, checksums, and array sums</li><li>STREAM and other bandwidth benchmarks</li><li>519.lbm_r (lattice Boltzmann, sweeps a large grid each time step)</li><li>503.bwaves_r and 554.roms_r (structured-grid solvers)</li><li>Video encode and decode frame passes, such as parts of 525.x264_r</li></ul></li>
<li><strong>Locality:</strong> strong spatial (every byte of each line is used), no temporal (a line comes back only on the next pass, long after it's evicted).</li>
<li><strong>Dominant miss type:</strong> compulsory on a single pass, capacity on repeated passes over arrays larger than the cache. Neither can be fixed by capacity.</li>
<li><strong>Best cache size:</strong> irrelevant past the lines in flight. A core moving 20 GB/s with 80 ns of memory latency has 20 × 80 = 1600 bytes, 25 lines, in flight. That lives in fill buffers and MSHRs, not capacity.</li>
<li><strong>Best line size:</strong> larger. 128 B lines, or 64 B lines with adjacent-line prefetch, halve the misses per byte.</li>
<li><strong>Best associativity:</strong> low is fine. Enough ways to hold one line per concurrent stream, so that streams with aligned bases don't evict each other: 3 for the triad.</li>
<li><strong>Best replacement policy:</strong> the stream gets no hits under any policy. Choose one that keeps the stream from flushing other data: BRRIP, SHiP, or non-temporal hints that insert at the LRU position.</li>
<li><strong>Beyond the cache:</strong> a stream prefetcher hides the latency, and non-temporal stores avoid reading output lines before overwriting them.</li>
</ul>

<h3 id="sec-strided">Strided Access</h3>
<p>Each access is a fixed distance, the stride, past the previous one. Walking down a column of a row-major matrix is the classic case: in a <code>float m[1024][1024]</code>, each row is 4096 bytes, so the column walk has a 4096-byte stride:</p>
<pre><code>for (j = 0; j &lt; 1024; j++)
    for (i = 0; i &lt; 1024; i++)
        sum += m[i][j];</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>Naive matrix transpose and column sums of row-major data</li><li>Radix-2 FFT stages, whose strides are powers of two</li><li>Updating one field across an array of structs (stride = struct size)</li><li>Vertical passes of 2D image filters, as in 538.imagick_r</li><li>Stencils that read the rows above and below, as in 507.cactuBSSN_r</li></ul></li>
<li><strong>Locality:</strong> spatial only when the stride is smaller than a line. At a stride of 64 bytes or more, each line delivers one element (4 of 64 bytes, 6.25%, for floats). Temporal locality appears only if the walk comes back, as when the next column reuses the same lines.</li>
<li><strong>Dominant miss type:</strong> conflict, when the stride is a multiple of a large power of two. Otherwise capacity, with most of each line's bandwidth wasted.</li>
</ul>
<p><strong>Why a power-of-two stride uses so little of the cache.</strong> The set index is (address / line size) mod sets. On a 48 KB, 12-way L1D with 64-byte lines there are 64 sets, and one set's worth of lines spans 64 × 64 = 4096 bytes. A 4096-byte stride advances the address by exactly that much, so every access lands in the same set. The walk can keep only 12 lines no matter how empty the rest of the cache is:</p>
<div class="tbl"><svg viewBox="0 0 680 492" role="img" aria-label="Which sets of a 48 KB, 12-way L1D with 64-byte lines and 64 sets a strided walk can use. With a 4096-byte stride every address maps to set 0, so only 12 of 768 lines hold the walk. With a 1024-byte stride the walk uses sets 0, 16, 32, and 48, 48 lines. Padding each row by one line, a 4160-byte stride, spreads the walk over all 64 sets." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" style="fill:var(--ink);font-size:13px;font-weight:600">48 KB, 12-way L1D, 64 B lines: 64 sets, set = (address / 64) mod 64</text>
<text x="0" y="46" style="fill:var(--ink);font-size:12px;font-weight:600">Stride 4096 B: every access maps to set 0</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"><rect x="87" y="56" width="8" height="95"/><rect x="96" y="56" width="8" height="95"/><rect x="105" y="56" width="8" height="95"/><rect x="114" y="56" width="8" height="95"/><rect x="123" y="56" width="8" height="95"/><rect x="132" y="56" width="8" height="95"/><rect x="141" y="56" width="8" height="95"/><rect x="150" y="56" width="8" height="95"/><rect x="159" y="56" width="8" height="95"/><rect x="168" y="56" width="8" height="95"/><rect x="177" y="56" width="8" height="95"/><rect x="186" y="56" width="8" height="95"/><rect x="195" y="56" width="8" height="95"/><rect x="204" y="56" width="8" height="95"/><rect x="213" y="56" width="8" height="95"/><rect x="222" y="56" width="8" height="95"/><rect x="231" y="56" width="8" height="95"/><rect x="240" y="56" width="8" height="95"/><rect x="249" y="56" width="8" height="95"/><rect x="258" y="56" width="8" height="95"/><rect x="267" y="56" width="8" height="95"/><rect x="276" y="56" width="8" height="95"/><rect x="285" y="56" width="8" height="95"/><rect x="294" y="56" width="8" height="95"/><rect x="303" y="56" width="8" height="95"/><rect x="312" y="56" width="8" height="95"/><rect x="321" y="56" width="8" height="95"/><rect x="330" y="56" width="8" height="95"/><rect x="339" y="56" width="8" height="95"/><rect x="348" y="56" width="8" height="95"/><rect x="357" y="56" width="8" height="95"/><rect x="366" y="56" width="8" height="95"/><rect x="375" y="56" width="8" height="95"/><rect x="384" y="56" width="8" height="95"/><rect x="393" y="56" width="8" height="95"/><rect x="402" y="56" width="8" height="95"/><rect x="411" y="56" width="8" height="95"/><rect x="420" y="56" width="8" height="95"/><rect x="429" y="56" width="8" height="95"/><rect x="438" y="56" width="8" height="95"/><rect x="447" y="56" width="8" height="95"/><rect x="456" y="56" width="8" height="95"/><rect x="465" y="56" width="8" height="95"/><rect x="474" y="56" width="8" height="95"/><rect x="483" y="56" width="8" height="95"/><rect x="492" y="56" width="8" height="95"/><rect x="501" y="56" width="8" height="95"/><rect x="510" y="56" width="8" height="95"/><rect x="519" y="56" width="8" height="95"/><rect x="528" y="56" width="8" height="95"/><rect x="537" y="56" width="8" height="95"/><rect x="546" y="56" width="8" height="95"/><rect x="555" y="56" width="8" height="95"/><rect x="564" y="56" width="8" height="95"/><rect x="573" y="56" width="8" height="95"/><rect x="582" y="56" width="8" height="95"/><rect x="591" y="56" width="8" height="95"/><rect x="600" y="56" width="8" height="95"/><rect x="609" y="56" width="8" height="95"/><rect x="618" y="56" width="8" height="95"/><rect x="627" y="56" width="8" height="95"/><rect x="636" y="56" width="8" height="95"/><rect x="645" y="56" width="8" height="95"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:0.8"><rect x="78" y="56" width="8" height="95"/></g>
<path d="M78,63.5H653M78,71.5H653M78,79.5H653M78,87.5H653M78,95.5H653M78,103.5H653M78,111.5H653M78,119.5H653M78,127.5H653M78,135.5H653M78,143.5H653" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<g style="fill:var(--muted);font-size:10px"><text x="0" y="63">way 0</text><text x="0" y="151">way 11</text><text x="78" y="163">set 0</text><text x="653" y="163" text-anchor="end">set 63</text></g>
<text x="366" y="163" text-anchor="middle" style="fill:var(--muted);font-size:11px">12 of 768 lines usable (1.6%). The 13th line evicts the 1st while 756 lines sit unused.</text>
<text x="0" y="194" style="fill:var(--ink);font-size:12px;font-weight:600">Stride 1024 B: accesses map to sets 0, 16, 32, and 48</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"><rect x="87" y="204" width="8" height="95"/><rect x="96" y="204" width="8" height="95"/><rect x="105" y="204" width="8" height="95"/><rect x="114" y="204" width="8" height="95"/><rect x="123" y="204" width="8" height="95"/><rect x="132" y="204" width="8" height="95"/><rect x="141" y="204" width="8" height="95"/><rect x="150" y="204" width="8" height="95"/><rect x="159" y="204" width="8" height="95"/><rect x="168" y="204" width="8" height="95"/><rect x="177" y="204" width="8" height="95"/><rect x="186" y="204" width="8" height="95"/><rect x="195" y="204" width="8" height="95"/><rect x="204" y="204" width="8" height="95"/><rect x="213" y="204" width="8" height="95"/><rect x="231" y="204" width="8" height="95"/><rect x="240" y="204" width="8" height="95"/><rect x="249" y="204" width="8" height="95"/><rect x="258" y="204" width="8" height="95"/><rect x="267" y="204" width="8" height="95"/><rect x="276" y="204" width="8" height="95"/><rect x="285" y="204" width="8" height="95"/><rect x="294" y="204" width="8" height="95"/><rect x="303" y="204" width="8" height="95"/><rect x="312" y="204" width="8" height="95"/><rect x="321" y="204" width="8" height="95"/><rect x="330" y="204" width="8" height="95"/><rect x="339" y="204" width="8" height="95"/><rect x="348" y="204" width="8" height="95"/><rect x="357" y="204" width="8" height="95"/><rect x="375" y="204" width="8" height="95"/><rect x="384" y="204" width="8" height="95"/><rect x="393" y="204" width="8" height="95"/><rect x="402" y="204" width="8" height="95"/><rect x="411" y="204" width="8" height="95"/><rect x="420" y="204" width="8" height="95"/><rect x="429" y="204" width="8" height="95"/><rect x="438" y="204" width="8" height="95"/><rect x="447" y="204" width="8" height="95"/><rect x="456" y="204" width="8" height="95"/><rect x="465" y="204" width="8" height="95"/><rect x="474" y="204" width="8" height="95"/><rect x="483" y="204" width="8" height="95"/><rect x="492" y="204" width="8" height="95"/><rect x="501" y="204" width="8" height="95"/><rect x="519" y="204" width="8" height="95"/><rect x="528" y="204" width="8" height="95"/><rect x="537" y="204" width="8" height="95"/><rect x="546" y="204" width="8" height="95"/><rect x="555" y="204" width="8" height="95"/><rect x="564" y="204" width="8" height="95"/><rect x="573" y="204" width="8" height="95"/><rect x="582" y="204" width="8" height="95"/><rect x="591" y="204" width="8" height="95"/><rect x="600" y="204" width="8" height="95"/><rect x="609" y="204" width="8" height="95"/><rect x="618" y="204" width="8" height="95"/><rect x="627" y="204" width="8" height="95"/><rect x="636" y="204" width="8" height="95"/><rect x="645" y="204" width="8" height="95"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:0.8"><rect x="78" y="204" width="8" height="95"/><rect x="222" y="204" width="8" height="95"/><rect x="366" y="204" width="8" height="95"/><rect x="510" y="204" width="8" height="95"/></g>
<path d="M78,211.5H653M78,219.5H653M78,227.5H653M78,235.5H653M78,243.5H653M78,251.5H653M78,259.5H653M78,267.5H653M78,275.5H653M78,283.5H653M78,291.5H653" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<g style="fill:var(--muted);font-size:10px"><text x="0" y="211">way 0</text><text x="0" y="299">way 11</text><text x="78" y="311">set 0</text><text x="653" y="311" text-anchor="end">set 63</text></g>
<text x="366" y="311" text-anchor="middle" style="fill:var(--muted);font-size:11px">48 of 768 lines usable (6.25%).</text>
<text x="0" y="342" style="fill:var(--ink);font-size:12px;font-weight:600">Stride 4160 B (each row padded by one 64 B line): the walk covers all 64 sets</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:0.8"><rect x="78" y="352" width="8" height="95"/><rect x="87" y="352" width="8" height="95"/><rect x="96" y="352" width="8" height="95"/><rect x="105" y="352" width="8" height="95"/><rect x="114" y="352" width="8" height="95"/><rect x="123" y="352" width="8" height="95"/><rect x="132" y="352" width="8" height="95"/><rect x="141" y="352" width="8" height="95"/><rect x="150" y="352" width="8" height="95"/><rect x="159" y="352" width="8" height="95"/><rect x="168" y="352" width="8" height="95"/><rect x="177" y="352" width="8" height="95"/><rect x="186" y="352" width="8" height="95"/><rect x="195" y="352" width="8" height="95"/><rect x="204" y="352" width="8" height="95"/><rect x="213" y="352" width="8" height="95"/><rect x="222" y="352" width="8" height="95"/><rect x="231" y="352" width="8" height="95"/><rect x="240" y="352" width="8" height="95"/><rect x="249" y="352" width="8" height="95"/><rect x="258" y="352" width="8" height="95"/><rect x="267" y="352" width="8" height="95"/><rect x="276" y="352" width="8" height="95"/><rect x="285" y="352" width="8" height="95"/><rect x="294" y="352" width="8" height="95"/><rect x="303" y="352" width="8" height="95"/><rect x="312" y="352" width="8" height="95"/><rect x="321" y="352" width="8" height="95"/><rect x="330" y="352" width="8" height="95"/><rect x="339" y="352" width="8" height="95"/><rect x="348" y="352" width="8" height="95"/><rect x="357" y="352" width="8" height="95"/><rect x="366" y="352" width="8" height="95"/><rect x="375" y="352" width="8" height="95"/><rect x="384" y="352" width="8" height="95"/><rect x="393" y="352" width="8" height="95"/><rect x="402" y="352" width="8" height="95"/><rect x="411" y="352" width="8" height="95"/><rect x="420" y="352" width="8" height="95"/><rect x="429" y="352" width="8" height="95"/><rect x="438" y="352" width="8" height="95"/><rect x="447" y="352" width="8" height="95"/><rect x="456" y="352" width="8" height="95"/><rect x="465" y="352" width="8" height="95"/><rect x="474" y="352" width="8" height="95"/><rect x="483" y="352" width="8" height="95"/><rect x="492" y="352" width="8" height="95"/><rect x="501" y="352" width="8" height="95"/><rect x="510" y="352" width="8" height="95"/><rect x="519" y="352" width="8" height="95"/><rect x="528" y="352" width="8" height="95"/><rect x="537" y="352" width="8" height="95"/><rect x="546" y="352" width="8" height="95"/><rect x="555" y="352" width="8" height="95"/><rect x="564" y="352" width="8" height="95"/><rect x="573" y="352" width="8" height="95"/><rect x="582" y="352" width="8" height="95"/><rect x="591" y="352" width="8" height="95"/><rect x="600" y="352" width="8" height="95"/><rect x="609" y="352" width="8" height="95"/><rect x="618" y="352" width="8" height="95"/><rect x="627" y="352" width="8" height="95"/><rect x="636" y="352" width="8" height="95"/><rect x="645" y="352" width="8" height="95"/></g>
<path d="M78,359.5H653M78,367.5H653M78,375.5H653M78,383.5H653M78,391.5H653M78,399.5H653M78,407.5H653M78,415.5H653M78,423.5H653M78,431.5H653M78,439.5H653" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<g style="fill:var(--muted);font-size:10px"><text x="0" y="359">way 0</text><text x="0" y="447">way 11</text><text x="78" y="459">set 0</text><text x="653" y="459" text-anchor="end">set 63</text></g>
<text x="366" y="459" text-anchor="middle" style="fill:var(--muted);font-size:11px">All 768 lines usable.</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="474" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="484">sets the walk can use</text><rect x="170" y="474" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="192" y="484">sets the walk never touches</text></g>
</svg></div>
<p>The rule: a stride of S bytes advances the set index by S / 64 sets per access, and the walk visits 64 / gcd(S / 64, 64) distinct sets. Padding each row by one line makes S / 64 odd, so the walk visits every set. Padding fixes the conflict misses but not capacity: the 1024-row column still needs 1024 lines, more than the 768 the L1D holds, so the next column misses in L1D and now hits in L2. Interchanging the loops, or blocking 16 columns at a time so each line's 16 floats are all used, fixes it fully.</p>
<ul>
<li><strong>Best cache size:</strong> doesn't fix conflicts. A larger cache with the same set-to-way ratio has the same pathology at a larger stride.</li>
<li><strong>Best line size:</strong> smaller lines waste less bandwidth when the stride exceeds the line. Larger lines win only if neighboring columns are used before eviction.</li>
<li><strong>Best associativity:</strong> more ways raise the number of lines one set can keep. Index hashing (XOR-folding upper address bits into the index) or skewed associativity removes the pathology outright.</li>
<li><strong>Best replacement policy:</strong> LRU or PLRU, once the conflicts are gone. No policy helps when 1024 lines compete for 12 ways.</li>
<li><strong>Beyond the cache:</strong> an IP-stride prefetcher covers the latency, and padding or loop interchange in software is the cheapest fix.</li>
</ul>

<h3 id="sec-hot">Small Hot Working Sets</h3>
<p>A few KB of data is reused constantly. AES with T-tables is a typical case: four 1 KB tables indexed by state bytes every round:</p>
<pre><code>t0 = T0[s0 &gt;&gt; 24] ^ T1[(s1 &gt;&gt; 16) &amp; 0xff] ^ T2[(s2 &gt;&gt; 8) &amp; 0xff] ^ T3[s3 &amp; 0xff] ^ rk[4];</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>548.exchange2_r (Sudoku-style puzzle generator, tiny working set)</li><li>508.namd_r inner force kernels</li><li>Table-driven crypto, CRC, and Huffman decoding</li><li>Interpreter dispatch tables, stack frames, and small lookup tables</li></ul></li>
<li><strong>Locality:</strong> strong temporal, usually strong spatial too.</li>
<li><strong>Dominant miss type:</strong> compulsory during warm-up, then almost none. Occasional conflict misses if hot lines happen to share a set.</li>
<li><strong>Best cache size:</strong> just larger than the hot set. Extra capacity only adds latency, so a small, fast L1 is ideal.</li>
<li><strong>Best line size:</strong> 64 B. Line size barely matters once everything fits.</li>
<li><strong>Best associativity:</strong> moderate (4 to 8 ways), enough to avoid unlucky collisions between hot lines.</li>
<li><strong>Best replacement policy:</strong> LRU or tree PLRU. Every policy does well when nothing needs evicting, so choose the cheapest.</li>
</ul>

<h3 id="sec-tiled">Blocked and Tiled Loops</h3>
<p>Blocking (tiling) is a software technique that turns a capacity-bound loop nest into a cache-friendly one. Instead of sweeping whole rows and columns, the loops work on T × T tiles small enough to stay in the cache, and finish all the work that reuses a tile before moving on:</p>
<pre><code>for (ii = 0; ii &lt; n; ii += T)
  for (kk = 0; kk &lt; n; kk += T)
    for (jj = 0; jj &lt; n; jj += T)
      for (i = ii; i &lt; ii + T; i++)
        for (k = kk; k &lt; kk + T; k++)
          for (j = jj; j &lt; jj + T; j++)
            C[i][j] += A[i][k] * B[k][j];</code></pre>
<p><strong>Choosing T.</strong> Three tiles of doubles must fit: 3 × T² × 8 bytes ≤ cache size. For a 48 KB L1D, T² ≤ 2048, so T ≤ 45. Production code picks T = 32 to leave room for other data and to keep tile rows a whole number of lines. Each element of A and B is then loaded from memory about n / T times instead of n times, cutting their traffic by a factor of about T. High-performance BLAS libraries go further and copy ("pack") each tile into a contiguous buffer, which removes conflict misses between tile rows.</p>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>GEMM in OpenBLAS, Intel MKL, and BLIS</li><li>HPL (LINPACK) and LU factorization</li><li>Convolutions in oneDNN and other ML kernels</li><li>Time-skewed stencil codes</li></ul></li>
<li><strong>Locality:</strong> very high temporal reuse inside a tile, strong spatial along tile rows.</li>
<li><strong>Dominant miss type:</strong> compulsory per tile when tuned. Capacity if T is too large for the cache, conflict if the leading dimension is a power of two (tile rows then collide, as in <a href="#/cache-patterns/strided">strided access</a>).</li>
<li><strong>Best cache size:</strong> the software adapts. A larger cache allows a larger T, and memory traffic falls as 1 / T, which is about 1 / √(cache size).</li>
<li><strong>Best line size:</strong> 64 B. Tile rows are contiguous, so whole lines are used.</li>
<li><strong>Best associativity:</strong> high, or packed tiles. Unpacked tiles with a power-of-two leading dimension need at least T ways or padding.</li>
<li><strong>Best replacement policy:</strong> LRU. Reuse within a tile is short-range recency, which is exactly what LRU captures.</li>
</ul>

<h3 id="sec-pointer">Pointer Chasing</h3>
<p>Each load's address comes from the data the previous load returned, so the misses are serialized:</p>
<pre><code>while (p) {
    sum += p-&gt;val;
    p = p-&gt;next;
}</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>505.mcf_r (network simplex over linked arc and node structures)</li><li>520.omnetpp_r (discrete-event simulation with a heap-allocated event queue)</li><li>523.xalancbmk_r (XSLT over DOM trees)</li><li>B-tree and skip-list index lookups in databases</li><li>Garbage-collector marking in the JVM and other managed runtimes</li></ul></li>
<li><strong>Locality:</strong> weak spatial (nodes are often 16 to 48 bytes and scattered across the heap). Temporal locality depends on the structure: the top levels of a tree are hot, the leaves are not.</li>
<li><strong>Dominant miss type:</strong> capacity, plus compulsory on the first traversal. Memory-level parallelism (MLP) is near 1, so each miss costs its full latency.</li>
<li><strong>Best cache size:</strong> large, if the structure or its hot part crosses into "fits." Each avoided miss saves a full memory round trip, so pointer chasers gain more per hit than any other pattern.</li>
<li><strong>Best line size:</strong> 64 B or smaller. Larger lines bring in neighbors that are rarely the next node.</li>
<li><strong>Best associativity:</strong> moderate (8 to 16 ways). Heap addresses are spread evenly, so conflicts are average rather than pathological.</li>
<li><strong>Best replacement policy:</strong> one that keeps the hot levels: SHiP or Hawkeye, which learn which load PCs fetch reused nodes. For repeated traversals of a structure larger than the cache, BRRIP or random beats LRU.</li>
<li><strong>Beyond the cache:</strong> content-directed or pointer prefetchers, runahead execution, and software that lays out nodes in traversal order.</li>
</ul>

<h3 id="sec-random">Random Hash Lookups</h3>
<p>Addresses come from hashing independent keys, so they are spread uniformly over a large table. Unlike pointer chasing, the next address doesn't depend on the last load, so many misses can overlap:</p>
<pre><code>for (i = 0; i &lt; n; i++)
    count[hash(key[i]) &amp; mask]++;</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>HPCC RandomAccess (GUPS)</li><li>Hash joins and hash aggregation in databases</li><li>Redis and memcached lookups</li><li>531.deepsjeng_r's transposition table and 557.xz_r's match-finder hash chains</li><li>Embedding-table lookups in recommendation models such as DLRM</li></ul></li>
<li><strong>Locality:</strong> almost no spatial (one 8-byte word of a 64-byte line, 12.5%). Temporal only through skew: with Zipf-distributed keys, a few hot keys get most lookups.</li>
<li><strong>Dominant miss type:</strong> capacity. With uniform keys, hit rate ≈ cache size / table size.</li>
<li><strong>Best cache size:</strong> with uniform keys, hit rate grows only linearly with size. With skewed keys, a cache that holds the hot keys gets most of the benefit and more capacity adds little.</li>
<li><strong>Best line size:</strong> small. 32 B lines or 32 B sectors halve the wasted bandwidth, and adjacent-line prefetch hurts.</li>
<li><strong>Best associativity:</strong> moderate. Hashed addresses already spread over the sets.</li>
<li><strong>Best replacement policy:</strong> with uniform keys every policy gets about the same hit rate. With skew, frequency-aware policies (LFU-style counters, or SRRIP with frequency priority) keep the hot keys. PC-based predictors such as SHiP and Hawkeye gain nothing: every probe comes from the same few lookup PCs, so the reuse depends on the key, not the instruction.</li>
<li><strong>Beyond the cache:</strong> large pages to cut TLB misses, and software prefetching or batched lookups to raise MLP.</li>
</ul>

<h3 id="sec-ifetch">Instruction Fetch</h3>
<p>The front end fetches sequentially until a taken branch, then jumps. Server software has megabytes of hot code spread over thousands of functions, with no single hot loop.</p>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>Database servers such as MySQL and PostgreSQL</li><li>JavaScript engines and browsers (V8 in Node.js and Chrome)</li><li>502.gcc_r and 500.perlbench_r</li><li>The Linux kernel's network and file-system paths</li><li>Verilator-compiled RTL simulators, whose generated code can be tens of MB of straight-line code</li></ul></li>
<li><strong>Locality:</strong> strong spatial within basic blocks, temporal through hot functions. In large footprints, reuse distances exceed the L1I.</li>
<li><strong>Dominant miss type:</strong> capacity in the L1I (footprints of MBs against 32 to 64 KB), some conflict for aligned functions, and compulsory for cold paths.</li>
<li><strong>Best cache size:</strong> L1I is held at 32 to 64 KB by latency, so the L2 must hold the hot code: 1 to 2 MB private L2s help servers a lot.</li>
<li><strong>Best line size:</strong> 64 B, with next-line prefetch. Fetch is sequential between branches.</li>
<li><strong>Best associativity:</strong> 8 ways in the L1I. Code layout can collide, and the VIPT size limit applies here too.</li>
<li><strong>Best replacement policy:</strong> LRU or PLRU in the L1I. In the L2 and LLC, policies that protect code from data scans: EMISSARY (ISCA 2023) favors lines whose misses starved the decoder.</li>
<li><strong>Beyond the cache:</strong> fetch-directed instruction prefetching (FDIP) and profile-guided layout with BOLT or Propeller.</li>
</ul>

<h3 id="sec-thrash">Cyclic Loops Larger Than the Cache</h3>
<p>The same set of lines is swept over and over, and the set is a little larger than the cache. Under LRU each line is evicted just before it is needed again, so the hit rate is zero even though most of the data would fit.</p>
<pre><code>for (it = 0; it &lt; iters; it++)        /* x[] is 1.5 times the LLC */
    for (i = 0; i &lt; n; i++)
        x[i] = update(x[i], y[col[i]]);</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>Iterative solvers and k-means over a dataset 1 to 2 times the LLC</li><li>PageRank iterations when the vertex data is just above the LLC</li><li>429.mcf (SPEC CPU2006), one of the benchmarks where the DIP and RRIP papers show large gains over LRU</li></ul></li>
<li><strong>Locality:</strong> temporal reuse at a fixed distance, slightly larger than the cache.</li>
<li><strong>Dominant miss type:</strong> capacity. The classification says "add capacity," but a policy change recovers most of it.</li>
<li><strong>Best cache size:</strong> large enough to hold the loop removes the problem (the cliff in <a href="#/cache-size/cliffs">Cache Size</a>). Short of that, the policy matters more than size.</li>
<li><strong>Best line size:</strong> 64 B. Usually sequential within the sweep.</li>
<li><strong>Best associativity:</strong> any. A fully associative LRU cache thrashes too.</li>
<li><strong>Best replacement policy:</strong> thrash-resistant ones that keep a fixed part of the loop: LIP, BIP, BRRIP, or DRRIP and DIP, which pick them automatically. Random also beats LRU here.</li>
</ul>

<h3 id="sec-scan">Hot Data Plus Scans</h3>
<p>A reused working set that fits, interrupted by long scans of data used once. Under LRU each scan line enters at MRU and pushes the hot data out.</p>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>A database running index lookups (hot inner B-tree nodes) while a query scans a table</li><li>CPU inference that streams each layer's weights while activations stay hot</li><li>An application thread with a hot heap next to a garbage collector's sweep</li><li>Multi-programmed servers where one tenant streams</li></ul></li>
<li><strong>Locality:</strong> strong temporal on the hot set, none on the scan.</li>
<li><strong>Dominant miss type:</strong> capacity (the hot set is evicted by scan lines), plus compulsory on the scan itself.</li>
<li><strong>Best cache size:</strong> hot set plus a little. Capacity beyond that is spent on the scan.</li>
<li><strong>Best line size:</strong> 64 B. Large lines help the scan and hurt only if the hot set is sparse.</li>
<li><strong>Best associativity:</strong> moderate to high, so the hot lines and a few scan lines can share a set.</li>
<li><strong>Best replacement policy:</strong> scan-resistant ones: SRRIP (a new line must be reused before it outranks the hot set), SHiP (learns that the scanning PC's lines are dead), and Hawkeye.</li>
</ul>

<h3 id="sec-shared">Shared and Producer-Consumer Data</h3>
<p>Several cores read and write the same lines. With true sharing they touch the same bytes (a lock, a queue head). With false sharing, independent data lands in one line:</p>
<pre><code>long hits[NTHREADS];   /* 8 counters in one 64 B line: false sharing */

struct { _Alignas(64) long n; } hits_padded[NTHREADS];   /* one line each */</code></pre>
<ul>
<li><strong>Workload examples:</strong>
<ul><li>Spinlocks, reference counts, and shared statistics counters in the Linux kernel and databases</li><li>Work queues and pipeline stages, such as PARSEC's dedup and ferret</li><li>Phoenix's linear_regression, a known false-sharing case</li><li>Lock managers and buffer-pool metadata in PostgreSQL and MySQL</li></ul></li>
<li><strong>Locality:</strong> temporal, but split across cores, so it shows up as coherence traffic rather than hits.</li>
<li><strong>Dominant miss type:</strong> coherence, both true and false sharing.</li>
<li><strong>Best cache size:</strong> irrelevant for the shared lines. Coherence misses happen regardless of capacity.</li>
<li><strong>Best line size:</strong> smaller lines reduce false sharing. Adjacent-line prefetch effectively doubles the sharing unit to 128 B.</li>
<li><strong>Best associativity:</strong> irrelevant for the shared lines.</li>
<li><strong>Best replacement policy:</strong> irrelevant for the shared lines. The protocol matters instead: direct cache-to-cache forwarding (the O state in MOESI, the F state in MESIF) and the latency to the directory or snoop filter.</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Chapter 2 and Appendix B · McCalpin, "STREAM: Sustainable Memory Bandwidth in High Performance Computers" · Lam, Rothberg, and Wolf, "The Cache Performance and Optimizations of Blocked Algorithms," ASPLOS 1991 · Goto and van de Geijn, "Anatomy of High-Performance Matrix Multiplication," ACM TOMS 2008 · Nagendra et al., "EMISSARY: Enhanced Miss Awareness Replacement Policy for L2 Instruction Caching," ISCA 2023</p>`,
  practice: {
    guided: [
      {
        q: `<p>A Raptor Cove core has a 2 MB, 16-way L2 with 64 B lines. A loop walks down one column of a row-major <code>double m[2048][2048]</code>. How many L2 sets does the walk use, and how many lines can it keep? What padding fixes it, and does the next column then hit in L2?</p>`,
        a: `<ol><li>Lines: 2 MB / 64 B = 32,768. Sets: 32,768 / 16 = 2048.</li><li>Row size: 2048 × 8 B = 16,384 B, so the stride is 16,384 / 64 = 256 lines.</li><li>Sets visited: 2048 / gcd(256, 2048) = 2048 / 256 = <strong>8 sets</strong>, holding 8 × 16 = <strong>128 lines</strong> of 32,768 (0.4%).</li><li>The column has 2048 elements on 2048 different lines, so every access misses and the next column, which reuses the same lines, misses too.</li><li>Pad each row by one line (16,448 B): the stride becomes 257 lines, gcd(257, 2048) = 1, so the walk visits all 2048 sets.</li><li>The column now needs 2048 lines = 128 KB, well under 2 MB, so the next 7 columns (the rest of each line's 8 doubles) <strong>hit in L2</strong>.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>You have per-PC traces of L2 misses from a workload you have never seen. How would you tell pointer chasing apart from random hash lookups, and why does the distinction matter for the cache and prefetcher you would propose?</p>`,
        a: `<p>Both show no stride and little spatial reuse. The difference is dependence: in pointer chasing, a load's address comes from the value a previous missing load returned, so misses are serialized and MLP stays near 1. In hash lookups, addresses come from independent keys, so many misses can be outstanding. Measure the number of outstanding L2 misses per PC, and check whether the address register of each missing load was written by an earlier missing load. For pointer chasing, every avoided miss saves full latency, so capacity for the hot part of the structure, a policy like SHiP that keeps hot nodes, and pointer or content-directed prefetching pay off. For hash lookups, more MSHRs, software prefetching or batching, smaller lines or sectors, and large pages pay off, while extra capacity helps only in proportion to size / table size unless the keys are skewed.</p>`
      }
    ]
  }
},

{
  id: "cache-size",
  region: "ctr",
  title: "Cache Size",
  sections: [
    { id: "changes", label: "What It Changes" },
    { id: "math", label: "The Math" },
    { id: "miss-curve", label: "The Miss Curve" },
    { id: "cliffs", label: "Why a Curve Has Cliffs" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "small", label: "Small, Fast L1 Caches" },
    { id: "mid", label: "Private Mid-Level Caches" },
    { id: "llc", label: "Large Shared Last-Level Caches" },
    { id: "stacked", label: "Stacked Last-Level Caches" },
    { id: "workload", label: "By Workload" }
  ],
  body: `
<h3 id="sec-changes">What It Changes</h3>
<p>Capacity sets which working sets fit. Below a working set's size, its reuses miss as capacity misses. A bigger cache removes some of them, but every hit gets slower, every access costs more energy, and the array takes more area. Each level of the hierarchy settles that trade at a different point.</p>
<p>The page follows that order. <a href="#/cache-size/math">The Math</a> puts the trade in cycles. <a href="#/cache-size/miss-curve">The Miss Curve</a> predicts how misses fall with size, and <a href="#/cache-size/cliffs">Why a Curve Has Cliffs</a> shows where real curves leave that prediction. <a href="#/cache-size/power-performance-area">Power, Performance, Area</a> covers the costs. The sections after it size each level, from the L1 to stacked LLCs, and <a href="#/cache-size/workload">By Workload</a> sums up which workloads gain.</p>

<h3 id="sec-math">The Math</h3>
<ul>
<li><strong>√2 rule of thumb:</strong> miss rate ∝ size<sup>−0.5</sup>, so doubling size divides miss rate by about 1.41. It is an empirical average, and real curves have <a href="#/cache-size/cliffs">cliffs</a>. <a href="#/cache-size/miss-curve">The Miss Curve</a> covers the general form.</li>
<li><strong>AMAT</strong> = hit time + miss rate × miss penalty. A bigger cache lowers miss rate but often raises hit time.</li>
<li><strong>Access time</strong> grows with size because wires get longer, roughly with the square root of capacity when wire-dominated.</li>
</ul>
<p><strong>AMAT across several levels.</strong> Each level's miss penalty is the AMAT of the level below it, so the formula nests. Every m here is a <em>local</em> miss rate: misses at that level per access to that level.</p>
<div class="math">\\[ \\text{AMAT} = t_{L1} + m_{L1} \\left(t_{L2} + m_{L2} \\left(t_{L3} + m_{L3}\\, t_{\\text{mem}}\\right)\\right) \\]</div>
<p>A level's <em>global</em> miss rate, written M here, divides its misses by all L1 accesses instead of by only the accesses that reach it. An access misses in the L3 only if it already missed in the L1 and then in the L2, so the global rate multiplies the local rate of that level by the local rates of every level above it.</p>
<div class="math">\\[ M_{L3} = \\frac{\\text{L3 misses}}{\\text{L1 accesses}} = m_{L1}\\, m_{L2}\\, m_{L3} \\]</div>
<p>A large cache low in the hierarchy often has a high local miss rate because it only sees what the levels above failed to catch, so judge it by its global rate or its MPKI (<a href="#/math-cond/cond">Conditional Probability</a> and <a href="#/math-tele/products">telescoping products</a> derive this).</p>
<div class="example"><div class="ex-label">Example · Zen 3 Load Latency</div>
<p>A Zen 3 core has a 4-cycle L1D, a 12-cycle L2, and a 46-cycle L3, and DRAM adds 75 ns at 4.9 GHz beyond the L3. A workload measures local miss rates of 0.06 in the L1D, 0.35 in the L2, and 0.4 in the L3.</p>
<div class="math chain"><span>\\(\\displaystyle t_{\\text{mem}} = 75\\ \\text{ns} \\times 4.9\\ \\text{GHz} \\)</span><span>\\(\\displaystyle = 367.5\\ \\text{cycles} \\)</span></div>
<p>Work from the bottom up. Each level's AMAT is the miss penalty of the level above.</p>
<div class="math chain"><span>\\(\\displaystyle \\text{AMAT}_{L3} = 46\\ \\text{cycles} + 0.4 \\times 367.5\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 193\\ \\text{cycles} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\text{AMAT}_{L2} = 12\\ \\text{cycles} + 0.35 \\times 193\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 79.55\\ \\text{cycles} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\text{AMAT} = 4\\ \\text{cycles} + 0.06 \\times 79.55\\ \\text{cycles} \\)</span><span>\\(\\displaystyle \\approx 8.77\\ \\text{cycles} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle m_{L3,\\text{global}} = 0.06 \\times 0.35 \\times 0.4 \\)</span><span>\\(\\displaystyle = 0.0084 \\)</span></div>
<p>The L3's 40% local miss rate looks poor, but only 0.84% of loads reach DRAM. In an out-of-order core AMAT overstates the cost, because independent misses overlap (see the MLP form below).</p>
</div>
<p><strong>When a larger, slower cache pays.</strong> Growing a cache adds Δt to every hit and removes Δm of the misses per access to it, each saving the miss penalty. It pays only if the added hit time is less than the miss time saved, both per access to this cache.</p>
<div class="math">\\[ \\Delta t_{\\text{hit}} < \\Delta m \\times \\text{miss penalty} \\]</div>
<p>This is the same break-even as in <a href="#/cache-size/miss-curve">The Miss Curve</a>, with Δm measured instead of predicted. For an L1 it understates the cost. The extra cycle sits in the load-to-use loop, so every chain of dependent loads and their consumers lengthens by a cycle per link, and an out-of-order core can't hide that the way it hides part of a miss.</p>
<div class="example"><div class="ex-label">Example · Sunny Cove to Willow Cove L2</div>
<p>Intel grew the client L2 from 512 KB at 13 cycles (Sunny Cove) to 1.25 MB at 14 cycles (Willow Cove). Say a simulation measures local L2 miss rates of 0.38 at 512 KB and 0.31 at 1.25 MB, and an L2 miss costs 70 cycles on average, a mix of L3 hits and DRAM.</p>
<div class="math chain"><span>\\(\\displaystyle \\Delta t_{\\text{hit}} = 14\\ \\text{cycles} - 13\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 1\\ \\text{cycle} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\Delta m \\times \\text{miss penalty} = (0.38 - 0.31) \\times 70\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 4.9\\ \\text{cycles} \\)</span></div>
<p>The growth saves 4.9 cycles per L2 access for a cost of 1, so it pays. It would break even at a drop of only 1 cycle / 70 cycles ≈ 0.014 in the local miss rate.</p>
</div>
<p><strong>From MPKI to stall cycles.</strong> A first-order <a href="#/perf-analytical/cpi-stack">CPI stack</a> charges each miss its penalty. In an out-of-order core, misses in flight together share their latency, so divide by the memory-level parallelism (<a href="#/latency-tolerance/mlp">MLP</a>), the average number of misses overlapped.</p>
<div class="math">\\[ \\text{CPI}_{\\text{stall}} \\approx \\frac{\\text{MPKI}}{1000} \\times \\frac{\\text{miss penalty}}{\\text{MLP}} \\]</div>
<p>Capacity that removes dependent misses is worth far more than capacity that removes overlapped ones, which is the <a href="#/cache-size/workload">Pointer chasing</a> row in By Workload.</p>
<div class="example"><div class="ex-label">Example · Which Misses to Remove</div>
<p>A Sapphire Rapids core runs at 3.8 GHz with 110 ns DRAM latency. A larger LLC would remove 2 DRAM misses per 1000 instructions. Compare two cases: the removed misses are pointer-chasing loads with MLP ≈ 1, or streaming loads that overlap 8 at a time.</p>
<div class="math chain"><span>\\(\\displaystyle \\text{miss penalty} = 110\\ \\text{ns} \\times 3.8\\ \\text{GHz} \\)</span><span>\\(\\displaystyle = 418\\ \\text{cycles} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\Delta \\text{CPI}_{\\text{pointer}} = \\frac{2\\ \\text{misses}}{1000\\ \\text{instructions}} \\times \\frac{418\\ \\text{cycles}}{1\\ \\text{miss}} \\)</span><span>\\(\\displaystyle \\approx 0.836\\ \\text{cycles/instruction} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\Delta \\text{CPI}_{\\text{stream}} = \\frac{2\\ \\text{misses}}{1000\\ \\text{instructions}} \\times \\frac{418\\ \\text{cycles}}{8\\ \\text{misses}} \\)</span><span>\\(\\displaystyle \\approx 0.105\\ \\text{cycles/instruction} \\)</span></div>
<p>The same 2 MPKI is worth 8 times as much when the misses are dependent. Streaming misses are also the ones a prefetcher usually hides already, so the real gain there is smaller still.</p>
</div>

<h3 id="sec-miss-curve">The Miss Curve</h3>
<p>The √2 rule is one case of a power law. The formula is usually called the power law of cache misses, and it is often credited to C. K. Chow's 1970s work on memory hierarchy design. Hartstein et al. ("Cache Miss Behavior: Is It √2?", 2006) fit it across many workloads and found the exponent varies around 0.5 rather than sitting at it. The same law is used for any capacity-limited structure, including TLBs and BTBs. It is an empirical fit, not derived from first principles, and the exact fact underneath it is that in a fully associative LRU cache the miss rate at capacity C equals the share of accesses whose reuse distance is C lines or more (<a href="#/cache-size/cliffs">Why a Curve Has Cliffs</a>).</p>
<div class="math">\\[ M(C) = M_{0} \\left(\\frac{C}{C_{0}}\\right)^{-\\alpha} \\]</div>
<ul>
<li><strong>M(C):</strong> the miss rate at capacity C, in misses per access to this cache. Misses per 1000 instructions can stand in for it when this cache's access rate doesn't change with its size (<a href="#/cache-size/mpki">Why misses per 1000 instructions work</a>, below).</li>
<li><strong>C<sub>0</sub>:</strong> a capacity you have measured, usually today's design.</li>
<li><strong>M<sub>0</sub>:</strong> the miss rate measured at C<sub>0</sub>. The law only gives ratios between sizes, so it needs this one known point to scale from. At C = C<sub>0</sub> the ratio is 1, so M(C<sub>0</sub>) = M<sub>0</sub>.</li>
<li><strong>α:</strong> how fast misses fall as capacity grows. It is the slope of the curve on a log-log plot. Doubling capacity multiplies misses by 2<sup>−α</sup>.</li>
</ul>
<div class="tbl"><table><tr><th>α</th><th>Doubling multiplies misses by</th><th>Where it shows up</th></tr>
<tr><td>0.5</td><td>0.71, about 29% fewer</td><td>The typical average, the √2 rule</td></tr>
<tr><td>0.3</td><td>0.81, about 19% fewer</td><td>A flatter curve, such as large server code whose branches and instructions spread over a long tail of rarely used code. Extra capacity catches only a small slice of it.</td></tr>
<tr><td>Near 0</td><td>About 1, no change</td><td>Streaming, or a working set far larger than any size being considered</td></tr></table></div>
<div class="tbl"><svg viewBox="0 0 680 412" role="img" aria-label="Miss rate relative to today's, M over M0, against capacity relative to today's, C over C0, both on log scales from 1 times to 16 times capacity. Each value of alpha is a straight line with slope minus alpha. With alpha 0.5 the miss rate falls to 0.71 after one doubling and 0.25 at 16 times capacity, and it crosses half of today's misses at 4 times. With alpha 0.3 it falls to 0.44 at 16 times and crosses half at about 10 times. With alpha near 0, drawn as 0.05, it only falls to 0.87 at 16 times and never reaches half." style="width:100%;min-width:520px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" style="fill:var(--ink);font-size:13px;font-weight:600">Miss rate against capacity on log-log axes: each α is a straight line with slope −α</text>
<path d="M70,106.7H560M70,173.3H560M70,240H560M70,306.7H560M192.5,40V330M315,40V330M437.5,40V330M560,40V330" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<path d="M70,40H560" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<path d="M70,30V330H560" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<path d="M70,173.3H560" style="fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:5 4"/>
<text x="76" y="166" style="fill:var(--muted);font-size:10px">half of today's misses</text>
<g style="fill:var(--muted);font-size:11px" text-anchor="end"><text x="62" y="44">1</text><text x="62" y="110.7">0.71</text><text x="62" y="177.3">0.5</text><text x="62" y="244">0.35</text><text x="62" y="310.7">0.25</text></g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle"><text x="70" y="347">1×</text><text x="192.5" y="347">2×</text><text x="315" y="347">4×</text><text x="437.5" y="347">8×</text><text x="560" y="347">16×</text></g>
<text x="315" y="368" text-anchor="middle" style="fill:var(--ink);font-size:11px">Capacity C / C₀, log scale (each step is one doubling)</text>
<text transform="translate(16,185) rotate(-90)" text-anchor="middle" style="fill:var(--ink);font-size:11px">Miss rate M / M₀, log scale</text>
<path d="M70,40L560,66.7" style="fill:none;stroke:var(--accent-green);stroke-width:2.5"/>
<path d="M70,40L560,200" style="fill:none;stroke:var(--grid-b-line);stroke-width:2.5"/>
<path d="M70,40L560,306.7" style="fill:none;stroke:var(--trace);stroke-width:2.5"/>
<circle cx="315" cy="173.3" r="4.5" style="fill:var(--trace)"/>
<circle cx="478.3" cy="173.3" r="4.5" style="fill:var(--grid-b-line)"/>
<text x="315" y="191" text-anchor="middle" style="fill:var(--trace);font-size:11px;font-weight:600">4×</text>
<text x="478.3" y="191" text-anchor="middle" style="fill:var(--grid-b-line);font-size:11px;font-weight:600">≈10×</text>
<g style="font-size:11px"><text x="568" y="66" style="fill:var(--accent-green);font-weight:600">α ≈ 0 (0.05)</text><text x="568" y="80" style="fill:var(--muted)">0.87 at 16×</text>
<text x="568" y="199" style="fill:var(--grid-b-line);font-weight:600">α = 0.3</text><text x="568" y="213" style="fill:var(--muted)">0.44 at 16×</text>
<text x="568" y="305" style="fill:var(--trace);font-weight:600">α = 0.5</text><text x="568" y="319" style="fill:var(--muted)">0.25 at 16×</text></g>
<g style="fill:var(--muted);font-size:11px"><path d="M0,398H22" style="fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:5 4"/><text x="28" y="402">half of today's misses</text><circle cx="180" cy="398" r="4.5" style="fill:var(--muted)"/><text x="190" y="402">capacity that halves the misses (α = 0.5 at 4×, α = 0.3 at about 10×)</text></g>
</svg></div>
<p>On log-log axes the power law is a straight line, and α is how steeply it falls. Every doubling steps down by the same factor, 2<sup>−α</sup>, wherever the line starts. The steep line halves today's misses at 4× capacity. The flatter one needs about 10×, and the near-flat one doesn't reach half at any size a chip could hold. <a href="#/cache-size/cliffs">Why a Curve Has Cliffs</a> shows the reuse-distance histogram behind the α = 0.5 line.</p>
<p><strong>Misses removed.</strong> Growing from C<sub>0</sub> to C<sub>1</sub> removes the gap between two points on the curve.</p>
<div class="math">\\[ \\Delta M = M(C_{0}) - M(C_{1}) = M_{0} \\left[1 - \\left(\\frac{C_{1}}{C_{0}}\\right)^{-\\alpha}\\right] \\]</div>
<p>The bracket, s, is the share of today's misses that the growth removes. It depends only on the size ratio and α, not on how many misses there are. Multiplying by M<sub>0</sub> turns that share into misses removed, so the same growth saves more on a workload that misses more.</p>
<div class="example"><div class="ex-label">Example · Golden Cove to Raptor Cove L2</div>
<p>Grow a 1.25 MB L2 (Golden Cove) to 2 MB (Raptor Cove). Today the workload measures M<sub>0</sub> = 5 L2 misses per 1000 instructions at C<sub>0</sub> = 1.25 MB, and the new size is C<sub>1</sub> = 2 MB.</p>
<p>With the typical α = 0.5, the share removed, s<sub>0.5</sub>, is about a fifth.</p>
<div class="math chain"><span>\\(\\displaystyle s_{0.5} = 1 - \\left(\\frac{2\\ \\text{MB}}{1.25\\ \\text{MB}}\\right)^{-0.5} \\)</span><span>\\(\\displaystyle \\approx 0.209 \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\Delta M_{0.5} = \\frac{5\\ \\text{misses}}{1000\\ \\text{instructions}} \\times s_{0.5} \\)</span><span>\\(\\displaystyle \\approx \\frac{1.05\\ \\text{misses}}{1000\\ \\text{instructions}} \\)</span></div>
<p>With a flatter α = 0.3, the same growth removes only about an eighth.</p>
<div class="math chain"><span>\\(\\displaystyle s_{0.3} = 1 - \\left(\\frac{2\\ \\text{MB}}{1.25\\ \\text{MB}}\\right)^{-0.3} \\)</span><span>\\(\\displaystyle \\approx 0.132 \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\Delta M_{0.3} = \\frac{5\\ \\text{misses}}{1000\\ \\text{instructions}} \\times s_{0.3} \\)</span><span>\\(\\displaystyle \\approx \\frac{0.66\\ \\text{misses}}{1000\\ \\text{instructions}} \\)</span></div>
<div class="tbl"><svg viewBox="0 0 330 320" role="img" aria-label="L2 misses per 1000 instructions as three bars. Today's 1.25 MB L2 has 5.0. A 2 MB L2 with alpha 0.5 keeps 3.95 and removes 1.05. A 2 MB L2 with alpha 0.3 keeps 4.34 and removes 0.66." style="width:100%;max-width:330px;display:block;font-family:var(--sans)">
<text x="165" y="16" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">L2 misses per 1000 instructions</text>
<path d="M40,194H300M40,158H300M40,122H300M40,86H300M40,50H300" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<path d="M40,40V230H300" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<g style="fill:var(--muted);font-size:11px" text-anchor="end"><text x="34" y="234">0</text><text x="34" y="198">1</text><text x="34" y="162">2</text><text x="34" y="126">3</text><text x="34" y="90">4</text><text x="34" y="54">5</text></g>
<rect x="60" y="50" width="60" height="180" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="145" y="87.7" width="60" height="142.3" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="145" y="50" width="60" height="37.7" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="230" y="73.7" width="60" height="156.3" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="230" y="50" width="60" height="23.7" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<g style="font-size:11px;font-weight:600" text-anchor="middle"><text x="90" y="68" style="fill:var(--ink)">5.0</text><text x="175" y="105" style="fill:var(--ink)">3.95</text><text x="260" y="91" style="fill:var(--ink)">4.34</text><text x="175" y="73" style="fill:var(--grid-a-line)">−1.05</text><text x="260" y="66" style="fill:var(--grid-a-line)">−0.66</text></g>
<g style="fill:var(--ink);font-size:11px" text-anchor="middle"><text x="90" y="246">1.25 MB</text><text x="175" y="246">2 MB</text><text x="260" y="246">2 MB</text></g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle"><text x="90" y="260">today</text><text x="175" y="260">α = 0.5</text><text x="260" y="260">α = 0.3</text></g>
<rect x="8" y="276" width="14" height="14" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/><text x="30" y="287" style="fill:var(--ink);font-size:12px">misses left, M(C₁)</text>
<rect x="8" y="300" width="14" height="14" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/><text x="30" y="311" style="fill:var(--ink);font-size:12px">misses removed, ΔM = M₀ × s</text>
</svg></div>
<p>The same 1.6× growth removes 21% or 13% of today's misses depending on α, so knowing α for the workload matters as much as knowing M<sub>0</sub>.</p>
</div>
<p><strong>Break-even.</strong> If the growth costs something else, such as a cycle of hit latency or bits taken from another structure, set ΔM × (cycles per removed miss) equal to that cost and solve for M<sub>0</sub>. Workloads that miss more than the break-even M<sub>0</sub><sup>*</sup> gain from the growth. The <a href="#/fe-targets/practice">BTB partial-tag problem</a> works through this.</p>
<div class="math">\\[ M_{0}^{*} = \\frac{\\text{cost in cycles per 1000 instructions}}{\\text{cycles per removed miss} \\times s} \\]</div>
<p><strong>Fitting α.</strong> Measure the miss rate at two sizes and solve for the exponent. M<sub>1</sub> is the miss rate measured at the second capacity, C<sub>1</sub>.</p>
<div class="math chain"><span>\\(\\displaystyle \\alpha = -\\frac{\\ln\\left(M_{1} / M_{0}\\right)}{\\ln\\left(C_{1} / C_{0}\\right)} \\)</span></div>
<div class="example"><div class="ex-label">Example · Fitting α From Two L2 Sizes</div>
<p>Say the 1.25 MB L2 from the example above measures M<sub>0</sub> = 5 misses per 1000 instructions, and the 2 MB one measures M<sub>1</sub> = 4.2.</p>
<div class="math chain"><span>\\(\\displaystyle \\alpha = -\\frac{\\ln\\left(\\dfrac{4.2\\ \\text{misses}}{5\\ \\text{misses}}\\right)}{\\ln\\left(\\dfrac{2\\ \\text{MB}}{1.25\\ \\text{MB}}\\right)} \\)</span><span>\\(\\displaystyle \\approx \\frac{0.174}{0.470} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.37} \\)</span></div>
<div class="tbl"><svg viewBox="0 0 330 320" role="img" aria-label="Log-log plot of L2 misses per 1000 instructions against L2 capacity, with the same scale on both axes. The measured points are 5.0 at 1.25 MB and 4.2 at 2 MB. The run between them is ln 1.6, about 0.470, and the drop is ln of 5 over 4.2, about 0.174, so the fitted line's slope, alpha, is about 0.37." style="width:100%;max-width:330px;display:block;font-family:var(--sans)">
<text x="165" y="16" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">Two measurements fix the slope α</text>
<path d="M50,50H300M50,76.7H300M50,106.2H300M50,139.2H300M112.5,40V160M163.5,40V160M244.1,40V160" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<path d="M50,36V160H300" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<g style="fill:var(--muted);font-size:11px" text-anchor="end"><text x="44" y="54">5.5</text><text x="44" y="80.7">5</text><text x="44" y="110.2">4.5</text><text x="44" y="143.2">4</text></g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle"><text x="50" y="174">1</text><text x="112.5" y="174">1.25</text><text x="163.5" y="174">1.5</text><text x="244.1" y="174">2</text></g>
<text x="175" y="192" text-anchor="middle" style="fill:var(--ink);font-size:11px">L2 capacity, MB (log scale)</text>
<text transform="translate(12,100) rotate(-90)" text-anchor="middle" style="fill:var(--ink);font-size:11px">misses / 1000 instr (log)</text>
<path d="M50,53.5L295,144.4" style="fill:none;stroke:var(--trace);stroke-width:2"/>
<path d="M112.5,76.7H244.1V125.5" style="fill:none;stroke:var(--grid-a-line);stroke-width:1.5;stroke-dasharray:4 3"/>
<text x="178" y="70" text-anchor="middle" style="fill:var(--grid-a-line);font-size:11px;font-weight:600">run 0.470</text>
<text x="250" y="104" style="fill:var(--grid-a-line);font-size:11px;font-weight:600">drop 0.174</text>
<circle cx="112.5" cy="76.7" r="4.5" style="fill:var(--grid-b-line)"/><circle cx="244.1" cy="125.5" r="4.5" style="fill:var(--grid-b-line)"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600"><text x="112.5" y="96" text-anchor="middle">5.0</text><text x="236" y="141" text-anchor="end">4.2</text></g>
<circle cx="15" cy="222" r="4.5" style="fill:var(--grid-b-line)"/><text x="30" y="226" style="fill:var(--ink);font-size:12px">measured miss rate</text>
<path d="M8,246H22" style="fill:none;stroke:var(--trace);stroke-width:2"/><text x="30" y="250" style="fill:var(--ink);font-size:12px">power law through both points</text>
<text x="8" y="276" style="fill:var(--muted);font-size:12px">Both axes use the same log scale, so the</text>
<text x="8" y="294" style="fill:var(--muted);font-size:12px">line's slope is α, the drop over the run.</text>
<text x="8" y="316" style="fill:var(--ink);font-size:12px;font-weight:600">α = 0.174 / 0.470 ≈ 0.37</text>
</svg></div>
<p>This workload's curve is flatter than the √2 rule. Its measured drop of 0.8 misses per 1000 instructions falls between the two predictions in the example above.</p>
</div>
<p id="sec-mpki"><strong>Why misses per 1000 instructions work.</strong> The law describes the miss rate, misses per access to this cache, but counters and simulators usually report misses per 1000 instructions (MPKI). MPKI is the miss rate times how often the cache is accessed, its accesses per 1000 instructions (APKI).</p>
<div class="math chain"><span>\\(\\displaystyle \\text{MPKI} = \\frac{\\text{misses}}{\\text{accesses}} \\times \\frac{\\text{accesses}}{1000\\ \\text{instructions}} \\)</span><span>\\(\\displaystyle = \\text{miss rate} \\times \\text{APKI} \\)</span></div>
<p>If APKI is the same at every size, MPKI is the miss rate times a constant. The constant folds into M<sub>0</sub>, and α comes out the same from either metric, because every use of the law divides one point by another. APKI stays fixed when the accesses come from the level above and don't depend on this cache's size. An L2's accesses are L1 misses, and growing the L2 doesn't change how often the L1 misses. An L1D's accesses are the program's loads and stores, typically 300 to 400 per 1000 instructions in integer code.</p>
<p>It stops holding when this cache's size feeds back into its own access count, or into what the counters call an access or a miss.</p>
<ul>
<li><strong>Prefetch traffic:</strong> a prefetcher whose requests or hits depend on capacity, or counters that mix prefetch accesses with demand ones. Take an L2 sweep with an L1D prefetcher. An L1D prefetch that hits in the L2 returns sooner than one that goes to memory, so a bigger L2 makes more prefetches on time. A late prefetch's demand load merges into the L1's in-flight entry and makes no new L2 access, since the one L2 access was the prefetch request itself. So the L2's APKI is unchanged, and only the L1's miss count moves: the demand load is a secondary miss when the prefetch is late, and a hit when it is on time. The L2's APKI changes only when the late demand load reaches the L2 again, for example when the prefetch is tracked only at the L2 and the demand load merges in the L2's MSHR. Many prefetchers also drop a request that misses in the L2 under bandwidth pressure. A dropped prefetch followed by a demand miss costs two L2 accesses, and a prefetch that hits costs one. Whether APKI counts the prefetch request decides whether you are measuring demand-only or total APKI. <a href="#/cache-stats/sweep">Counting for a Cache Size Sweep</a> works through each case.</li>
<li><strong>The cache's own prefetcher:</strong> an L2 prefetcher trained on L2 misses issues fewer requests when a bigger L2 misses less, so any counter that includes its requests moves with size (<a href="#/cache-stats/sweep">Counting for a Cache Size Sweep</a>). It also changes which demand accesses miss, the numerator itself: misses it covers become hits, and lines its fills push out come back as pollution misses, and both shares move with size. With an inclusive L2, its fills evict victims that back-invalidate L1 copies, so the L1 misses more and the L2's demand APKI rises. A tag-only shadow of the L2 fed only demand accesses separates covered from pollution misses at each size (<a href="#/cache-stats/pf-shadow">A Demand-Only Shadow for the Prefetcher</a>).</li>
<li id="sec-mpki-inclusion"><strong>Inclusion:</strong> an inclusive cache back-invalidates the level above when it evicts, so a smaller inclusive L2 or LLC raises the L1 miss rate, and with it its own APKI.</li>
<li><strong>Writebacks:</strong> dirty evictions from the level above, if they are counted as accesses. How many the L1 writes back depends on L1 evictions, so L2 size changes that number only through inclusion, when a back-invalidated dirty L1 line forces a writeback (<a href="#/cache-size/mpki-inclusion">the inclusion point above</a>). The bigger effect is on the miss side. If writebacks that miss in the L2 are counted as L2 misses, the miss count mixes in non-demand misses whose rate also depends on L2 size. That breaks the law's demand-miss meaning even when APKI is unchanged.</li>
<li><strong>Secondary misses and replays, mainly in an L1:</strong> a load that misses to a line already in flight merges into that line's MSHR, and counters disagree on whether it is a miss, a hit, or a replayed access. A larger L1 changes how many misses overlap. Their number also changes with the size of the level below, not only this cache's own size: a bigger L2 returns fills sooner, so fewer later loads find their line still in flight at the L1 (<a href="#/cache-stats/sweep">Counting for a Cache Size Sweep</a>).</li>
<li><strong>Wrong-path loads:</strong> counting speculative loads ties APKI to how long mispredicted branches take to resolve, which grows when the branch waits on a miss. Counting retired loads removes this.</li>
</ul>
<p>How to count a size sweep so none of these leak into α is in <a href="#/cache-stats/sweep">Counting for a Cache Size Sweep</a>.</p>
<p>For an L1, the bigger problem is the law itself. Because of the VIPT limit in <a href="#/cache-size/small">Small, Fast L1 Caches</a>, an L1 grows by adding ways, so a sweep changes capacity and associativity together and the fitted α mixes the two. Real L1 sizes also come in only a few steps, such as 32, 48, and 64 KB, which is too short a range to trust a fit.</p>
<p>APKI also depends on the code. Compiler optimizations and data layout change it between binaries, as <a href="#/perf-stats/rates">Per-Instruction Rates and What Moves Them</a> lists, but within one size sweep the binary is fixed, so they don't affect α.</p>
<p><strong>The cost of halving the misses.</strong> Each doubling multiplies the misses by 2<sup>−α</sup>, so n doublings multiply them by 2<sup>−αn</sup>. Call the resulting miss ratio r, the misses m after the n doublings over the misses m<sub>0</sub> before them.</p>
<div class="math chain"><span>\\(\\displaystyle r = \\frac{m}{m_0} \\)</span><span>\\(\\displaystyle = 2^{-\\alpha n} \\)</span></div>
<p>Taking log<sub>2</sub> of both sides brings n down, and solving for it gives the number of doublings that reach any target ratio r.</p>
<div class="math chain"><span>\\(\\displaystyle \\log_2 r = -\\alpha n \\)</span><span>\\(\\displaystyle \\Rightarrow\\ n = -\\frac{1}{\\alpha} \\log_2 r \\)</span></div>
<p>Since r is below 1, log<sub>2</sub> r is negative and n comes out positive. Halving the misses sets r to 1/2. Its log<sub>2</sub> is exactly −1, so one halving takes 1/α doublings, and the capacity grows by 2<sup>n</sup>. Quartering them (r = 1/4) takes twice as many.</p>
<div class="math chain"><span>\\(\\displaystyle n = -\\frac{1}{\\alpha} \\log_2 \\frac{1}{2} \\)</span><span>\\(\\displaystyle = -\\frac{1}{\\alpha} \\times (-1) \\)</span><span>\\(\\displaystyle = \\frac{1}{\\alpha}\\ \\text{doublings} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\frac{C}{C_0} = 2^{n} \\)</span><span>\\(\\displaystyle = 2^{1/\\alpha} \\)</span></div>
<div class="tbl"><table><tr><th>α</th><th>Times the capacity doubles to halve the misses (n)</th><th>Capacity needed to halve the misses (2<sup>n</sup> × today)</th></tr>
<tr><td>0.5</td><td>2</td><td>4×</td></tr>
<tr><td>0.37, the fit above</td><td>2.7</td><td>About 6.5×</td></tr>
<tr><td>0.3</td><td>3.3</td><td>About 10×</td></tr>
<tr><td>Near 0</td><td>Very many</td><td>Out of reach</td></tr></table></div>
<p>These are the dots on the graph above. The factor doesn't depend on the starting size, so every further halving costs the same factor again. Area and leakage grow about linearly with capacity (<a href="#/cache-size/power-performance-area">Power, Performance, Area</a>), so each halving of the misses multiplies the array's area by 2<sup>1/α</sup>. That constant price for each halving of the misses is the diminishing return of cache sizing.</p>
<p><strong>Where it breaks.</strong> A fit through two measurements is a straight line on the log-log plot, so its error depends on what the real curve does outside them. Each kind of break pushes the estimate a known way. <a href="#/cache-size/cliffs">Why a Curve Has Cliffs</a>, next, graphs both cliff cases.</p>
<ul>
<li><strong>A cliff beyond the measured sizes:</strong> the law is a smooth average. If a hot working set fits somewhere above the larger measured size, the real curve drops there, and the law is pessimistic. It asks for more capacity than the real curve needs.</li>
<li><strong>A cliff between the measured sizes:</strong> the fitted α is steeper than the curve on either side. Past the cliff the next increase removes almost none of the misses, so extrapolating beyond the larger size is optimistic.</li>
<li><strong>The compulsory floor:</strong> misses never fall below the compulsory ones, but the law keeps falling toward 0, so a far extrapolation is optimistic. When the floor is known, for example from a run with an unbounded cache, fit the law to the misses above it instead.<div class="math chain"><span>\\(\\displaystyle M(C) = M_{\\text{floor}} + \\left(M_{0} - M_{\\text{floor}}\\right) \\left(\\frac{C}{C_{0}}\\right)^{-\\alpha} \\)</span></div>Both M<sub>floor</sub> terms are the same constant, a property of the workload, so they don't cancel. M<sub>0</sub> is the total measured at C<sub>0</sub>, floor included. Subtracting the floor leaves the part above it, and only that part shrinks with capacity. The floor is added back unscaled, so M(C<sub>0</sub>) = M<sub>0</sub>, and M falls toward M<sub>floor</sub> instead of 0 as C grows. A prefetcher doesn't remove a compulsory miss. It moves the memory fetch earlier so the demand access hits, so the same run can report very different miss counts depending on whether the counters include prefetch requests (the prefetch traffic point above).</li>
<li><strong>Conflict misses:</strong> the law describes capacity. Changing associativity at the same time moves the curve separately.</li>
</ul>
<p>Treat a two-point fit as a first estimate, and check it against a third measured size, ideally near the size you plan to build. If the third point falls off the line, the range holds a cliff or a floor.</p>

<h3 id="sec-cliffs">Why a Curve Has Cliffs</h3>
<p>A line's reuse distance is the number of distinct other lines touched between two accesses to it. In a fully associative LRU cache, a reuse hits exactly when its reuse distance is less than the capacity in lines (Mattson's stack algorithm, in <a href="#/cache-misses/shadow">Shadow Caches</a>). So the miss rate at capacity C is the share of accesses whose reuse distance is C lines or more, plus the compulsory misses.</p>
<p><strong>The reuse-distance histogram.</strong> Count the accesses at each reuse distance and plot them as a histogram, with reuse distance on the x axis and the number of accesses on the y axis. A cold access, the first touch of a line, has no earlier access, so its reuse distance is infinite and it sits at the far right. The miss rate at capacity C is the area of the histogram to the right of C, including the bar at C, divided by the total. Sweeping C from left to right traces the whole miss curve.</p>
<p><strong>The histogram behind the √2 rule.</strong> A smooth histogram gives a smooth miss curve. Write F(d) for the share of accesses whose reuse distance is d lines or more, cold accesses included. The miss rate at capacity C is F(C), so the power law in <a href="#/cache-size/miss-curve">The Miss Curve</a> says F falls as a power of the distance.</p>
<div class="math">\\[ F(d) = F_{0} \\left(\\frac{d}{d_{0}}\\right)^{-\\alpha} \\]</div>
<p>Group the distances into bins one doubling wide, from d up to 2d. A bin holds the accesses that reach d but not 2d.</p>
<div class="math chain"><span>\\(\\displaystyle F(d) - F(2d) = F(d) - 2^{-\\alpha} F(d) \\)</span><span>\\(\\displaystyle = \\left(1 - 2^{-\\alpha}\\right) F(d) \\)</span></div>
<p>The next bin is 2d up to 4d, not 2d up to 3d. Each bin starts where the last one ended and ends at twice its own start, for two reasons.</p>
<ul>
<li><strong>It matches how caches grow.</strong> Capacities step by doublings, 32 KB, 64 KB, 128 KB, so each doubling-wide bin is exactly the set of reuses that one more doubling of the cache turns into hits.</li>
<li><strong>It matches what the power law can say.</strong> The law fixes the ratio F(2x) / F(x) = 2<sup>−α</sup> for every x, but only for a doubling. A bin from 2d to 3d spans a ratio of 1.5, while the bin from d to 2d spans 2, so the two bins don't have the same shape and their sizes don't keep a fixed ratio. Equal-width bins (d to 2d, then 2d to 3d, then 3d to 4d) do shrink, but by a factor that keeps changing.</li>
</ul>
<p>The bin from 2d to 4d has the same form as the first one, starting at 2d instead of d, and F(2d) = 2<sup>−α</sup> F(d) links it back to the first bin.</p>
<div class="math chain"><span>\\(\\displaystyle F(2d) - F(4d) = \\left(1 - 2^{-\\alpha}\\right) F(2d) \\)</span><span>\\(\\displaystyle = \\left(1 - 2^{-\\alpha}\\right) 2^{-\\alpha} F(d) \\)</span><span>\\(\\displaystyle = 2^{-\\alpha} \\left[F(d) - F(2d)\\right] \\)</span></div>
<p>Every bin takes the same share, 1 − 2<sup>−α</sup>, of the accesses still left at its left edge, so each bin is 2<sup>−α</sup> times the one before. With α = 0.5, a bin takes about 29% of what remains and holds 0.71 times as many accesses as the bin before it. Read the other way, a histogram whose doubling-wide bins shrink by a steady factor r has α = −log<sub>2</sub> r. Counted per single line of distance, the histogram falls faster, as d<sup>−1.5</sup>, because each bin is twice as wide as the one before. That steep fall is why reuse-distance histograms are drawn with log-scale distance.</p>
<div class="example"><div class="ex-label">Example · The Histogram of a √2 Workload</div>
<p>A trace of 100,000 accesses goes to a fully associative LRU cache with 64 B lines. 3200 of them, 3.2%, have a reuse distance of 512 lines (32 KB) or more, and that tail follows α = 0.5 out to 2 MB. Each bin is labeled by the capacity its distances need, so the bar from 32 KB to 64 KB holds distances of 512 to 1023 lines.</p>
<div class="tbl"><svg viewBox="0 0 400 372" role="img" aria-label="Histogram of the 3200 out of 100000 accesses whose reuse distance is 512 lines or more, in bins one doubling wide, labeled by the capacity each distance needs with 64 B lines. The bars are 937 for 32 to 64 KB, 663 for 64 to 128 KB, 469 for 128 to 256 KB, 331 for 256 to 512 KB, 234 for 512 KB to 1 MB, and 166 for 1 to 2 MB, each about 0.71 times the one before. 400 accesses have a reuse distance of 2 MB or more or are cold. At a capacity of 128 KB the bars from 128 KB rightward miss, 1600 accesses, a 1.6% miss rate, half the 3.2% at 32 KB." style="width:100%;max-width:400px;display:block;font-family:var(--sans)">
<text x="200" y="14" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">α = 0.5: each bin is 0.71 × the one before</text>
<path d="M50,175.0H390M50,130.0H390M50,85.0H390M50,40.0H390" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<path d="M50,30V220H390" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<g style="fill:var(--muted);font-size:11px" text-anchor="end"><text x="44" y="224.0">0</text><text x="44" y="179.0">250</text><text x="44" y="134.0">500</text><text x="44" y="89.0">750</text><text x="44" y="44.0">1000</text></g>
<rect x="54" y="51.3" width="42" height="168.7" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<text x="75" y="46.3" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">937</text>
<rect x="100" y="100.7" width="42" height="119.3" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<text x="121" y="95.7" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">663</text>
<rect x="146" y="135.6" width="42" height="84.4" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<text x="167" y="130.6" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">469</text>
<rect x="192" y="160.4" width="42" height="59.6" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<text x="213" y="155.4" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">331</text>
<rect x="238" y="177.9" width="42" height="42.1" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<text x="259" y="172.9" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">234</text>
<rect x="284" y="190.1" width="42" height="29.9" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<text x="305" y="185.1" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">166</text>
<rect x="342" y="148.0" width="42" height="72.0" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<text x="363" y="143.0" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">400</text>
<path d="M144,48V224" style="fill:none;stroke:var(--grid-a-line);stroke-width:1.8;stroke-dasharray:5 3"/>
<text x="150" y="58" style="fill:var(--grid-a-line);font-size:11px;font-weight:600">C = 128 KB: 1.6% miss</text>
<text x="150" y="72" style="fill:var(--muted);font-size:11px">at 32 KB: 3.2%, at 2 MB: 0.4%</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="52" y="235">32 KB</text><text x="98" y="235">64 KB</text><text x="144" y="235">128 KB</text><text x="190" y="235">256 KB</text><text x="236" y="235">512 KB</text><text x="282" y="235">1 MB</text><text x="328" y="235">2 MB</text><text x="363" y="235">≥2 MB</text><text x="363" y="247">or cold</text></g>
<text x="200" y="266" text-anchor="middle" style="fill:var(--ink);font-size:11px">Reuse distance, as the capacity it needs (log scale)</text>
<text transform="translate(12,130) rotate(-90)" text-anchor="middle" style="fill:var(--ink);font-size:11px">Accesses (of 100,000)</text>
<rect x="8" y="284" width="14" height="14" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/><text x="30" y="295" style="fill:var(--ink);font-size:12px">hits at C = 128 KB: reuse distance below C</text>
<rect x="8" y="306" width="14" height="14" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/><text x="30" y="317" style="fill:var(--ink);font-size:12px">misses at C = 128 KB: distance C or more, plus cold</text>
<text x="8" y="341" style="fill:var(--muted);font-size:12px">Not drawn: 96,800 reuses under 32 KB (512 lines),</text>
<text x="8" y="359" style="fill:var(--muted);font-size:12px">which hit at every size on the axis.</text>
</svg></div>
<p>The first bar takes the share 1 − 2<sup>−0.5</sup> of the 3200 accesses that reach 512 lines.</p>
<div class="math chain"><span>\\(\\displaystyle N_{32\\text{–}64\\ \\text{KB}} = 3200\\ \\text{accesses} \\times \\left(1 - 2^{-0.5}\\right) \\)</span><span>\\(\\displaystyle \\approx 937\\ \\text{accesses} \\)</span></div>
<p>Each later bar is 2<sup>−0.5</sup> times the one before: 663, 469, 331, 234, and 166 accesses. The 400 left past 2 MB are the accesses a 2 MB cache still misses. At C = 128 KB (2048 lines), every bar from 128 KB rightward misses.</p>
<div class="math chain"><span>\\(\\displaystyle M(2048\\ \\text{lines}) = \\frac{(469 + 331 + 234 + 166 + 400)\\ \\text{misses}}{100{,}000\\ \\text{accesses}} \\)</span><span>\\(\\displaystyle = 0.016 \\)</span></div>
<p>That is half the 3.2% at 32 KB, from 4× the capacity, as the √2 rule predicts. Each doubling of the cache moves one bar to the hit side, and every bar is 29% of the misses left at that point, so the miss curve falls by the same factor at every step and has no cliff. The 400 at the end can't keep shrinking forever. Part of it is cold accesses, the compulsory floor from <a href="#/cache-size/miss-curve">The Miss Curve</a>.</p>
</div>
<p>Real histograms are rarely that smooth. Where many accesses share nearly the same reuse distance, the histogram has a spike. As C passes the spike, all of those accesses move from the miss side to the hit side at once, and the miss curve drops. That drop is a cliff.</p>
<div class="example"><div class="ex-label">Example · A Cyclic Sweep Over 40 KB</div>
<p>A loop sweeps a 40 KB array again and again through a fully associative LRU cache with 64 B lines. The array is 40 KB / 64 B = 640 lines, and every reuse has a reuse distance of 639 lines.</p>
<ul>
<li><strong>32 KB (512 lines) and 36 KB (576 lines):</strong> 639 is not below the capacity, so every line is evicted just before its reuse and the hit rate is 0%.</li>
<li><strong>40 KB (640 lines):</strong> 639 is below 640, so every access after the first sweep hits. Over many sweeps the hit rate approaches 100%.</li>
</ul>
<p>Adding 4 KB at 36 KB gains nothing, and adding the next 4 KB gains everything. This is LRU thrashing (<a href="#/cache-patterns/thrash">Cyclic Loops Larger Than the Cache</a>). Short of the capacity that holds the loop, a thrash-resistant policy such as <a href="#/cache-replacement/bip">BIP</a> or <a href="#/cache-replacement/brrip">BRRIP</a> keeps part of it and hits on that part.</p>
</div>
<div class="example"><div class="ex-label">Example · Reading the Miss Rate Off a Histogram</div>
<p>A trace of 1000 accesses mixes a small hot set, the 40 KB loop from the example above, and a long tail of rarer reuses. The cache is fully associative LRU with 64 B lines, so 32 KB is 512 lines and 40 KB is 640 lines. The histogram groups reuse distances into 64-line bins.</p>
<div class="tbl"><svg viewBox="0 0 400 352" role="img" aria-label="Histogram of reuse distances for 1000 accesses, in bins of 64 lines. Most reuses are short: 520 accesses have a reuse distance under 64 lines. A spike of 120 accesses sits at 639 lines, a 40 KB loop. 27 accesses have reuse distances of 1024 lines or more, and 20 are cold misses with no earlier access. At a capacity of 512 lines, every bar from 512 lines rightward misses, 198 of 1000 accesses, a 19.8% miss rate. At 640 lines the loop spike moves to the hit side and the miss rate falls to 7.0%." style="width:100%;max-width:400px;display:block;font-family:var(--sans)">
<text x="200" y="14" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">Miss rate at C = the area from C rightward</text>
<path d="M50,160.0H390M50,100.0H390M50,40.0H390" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<path d="M50,30V220H390" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<g style="fill:var(--muted);font-size:11px" text-anchor="end"><text x="44" y="224.0">0</text><text x="44" y="164.0">50</text><text x="44" y="104.0">100</text><text x="44" y="44.0">150</text></g>
<rect x="51" y="34.0" width="16" height="186.0" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="69" y="76.0" width="16" height="144.0" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="87" y="148.0" width="16" height="72.0" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="105" y="178.0" width="16" height="42.0" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="123" y="190.0" width="16" height="30.0" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="141" y="198.4" width="16" height="21.6" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="159" y="203.2" width="16" height="16.8" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="177" y="208.0" width="16" height="12.0" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/>
<rect x="195" y="210.4" width="16" height="9.6" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="213" y="76.0" width="16" height="144.0" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="231" y="212.8" width="16" height="7.2" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="249" y="214.0" width="16" height="6.0" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="267" y="215.2" width="16" height="4.8" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="285" y="216.4" width="16" height="3.6" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="303" y="216.4" width="16" height="3.6" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="321" y="217.6" width="16" height="2.4" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="347" y="187.6" width="16" height="32.4" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<rect x="371" y="196.0" width="16" height="24.0" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/>
<path d="M49,44l5,-4l5,4l5,-4l5,4" style="fill:none;stroke:var(--ex-bg);stroke-width:3"/>
<text x="74" y="44" style="fill:var(--ink);font-size:11px;font-weight:600">520 (bar cut off)</text>
<text x="221.0" y="70.0" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">120</text>
<text x="235.0" y="90.0" style="fill:var(--muted);font-size:10px">40 KB loop,</text><text x="235.0" y="103.0" style="fill:var(--muted);font-size:10px">distance 639</text>
<text x="355.0" y="183.6" text-anchor="middle" style="fill:var(--ink);font-size:10px">27</text><text x="379.0" y="192.0" text-anchor="middle" style="fill:var(--ink);font-size:10px">20</text>
<path d="M194,62V224" style="fill:none;stroke:var(--grid-a-line);stroke-width:1.8;stroke-dasharray:5 3"/>
<text x="190" y="74" text-anchor="end" style="fill:var(--grid-a-line);font-size:11px;font-weight:600">C = 512</text><text x="190" y="88" text-anchor="end" style="fill:var(--grid-a-line);font-size:11px">19.8% miss</text>
<path d="M230,62V224" style="fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:2 3"/>
<text x="234" y="56" style="fill:var(--muted);font-size:11px;font-weight:600">C = 640: 7.0% miss</text>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle"><text x="50" y="235">0</text><text x="122" y="235">256</text><text x="194" y="235">512</text><text x="266" y="235">768</text><text x="338" y="235">1024</text><text x="353.0" y="248">≥1024</text><text x="381.0" y="235">cold</text></g>
<text x="190" y="260" text-anchor="middle" style="fill:var(--ink);font-size:11px">Reuse distance, lines (64-line bins)</text>
<text transform="translate(14,130) rotate(-90)" text-anchor="middle" style="fill:var(--ink);font-size:11px">Accesses (of 1000)</text>
<rect x="8" y="280" width="14" height="14" style="fill:var(--grid-b);stroke:var(--grid-b-line);stroke-width:1"/><text x="30" y="291" style="fill:var(--ink);font-size:12px">hits at C = 512: reuse distance below C</text>
<rect x="8" y="302" width="14" height="14" style="fill:var(--grid-a);stroke:var(--grid-a-line);stroke-width:1"/><text x="30" y="313" style="fill:var(--ink);font-size:12px">misses at C = 512: distance C or more, plus cold</text>
<path d="M8,331H22" style="fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:2 3"/><text x="30" y="335" style="fill:var(--ink);font-size:12px">C = 640: the 120-access spike becomes hits</text>
</svg></div>
<p>The tall bar at the far left is 520 reuses under 64 lines (4 KB), which hit in any cache. At C = 512 lines, every bar from the 512 bin rightward misses. That is the bins up to 1023 lines, the 27 accesses at 1024 lines or more, and the 20 cold accesses.</p>
<div class="math chain"><span>\\(\\displaystyle M(512\\ \\text{lines}) = \\frac{(8 + 120 + 6 + 5 + 4 + 3 + 3 + 2 + 27 + 20)\\ \\text{misses}}{1000\\ \\text{accesses}} \\)</span><span>\\(\\displaystyle = 0.198 \\)</span></div>
<p>At C = 640 lines, the 512 bin and the loop's spike move to the hit side.</p>
<div class="math chain"><span>\\(\\displaystyle M(640\\ \\text{lines}) = \\frac{(6 + 5 + 4 + 3 + 3 + 2 + 27 + 20)\\ \\text{misses}}{1000\\ \\text{accesses}} \\)</span><span>\\(\\displaystyle = 0.070 \\)</span></div>
<p>Growing from 32 KB to 40 KB removes 128 misses, and 120 of them are the loop. Growing on from 40 KB to 64 KB (1024 lines) removes only the 23 in the bins between, for three times the added capacity. The cliff sits exactly where the spike is.</p>
</div>
<p><strong>What a cliff does to a two-point fit.</strong> The power law in <a href="#/cache-size/miss-curve">The Miss Curve</a> is a straight line on log-log axes, and a cliff is a step in the real curve. A fit through two measured sizes goes wrong in a direction set by where the step falls. The graph shows two LLC workloads, each simulated at 2 MB and 8 MB, with the fitted line extended to 32 MB.</p>
<div class="tbl"><svg viewBox="0 0 680 452" role="img" aria-label="Log-log plot of LLC misses per 1000 instructions against LLC capacity from 1 to 32 MB, with two workloads each measured at 2 and 8 MB. Workload A follows a power law with alpha 0.5 through 10 at 2 MB and 5 at 8 MB, then drops off a cliff between 12 and 16 MB, to 0.85 at 32 MB. Its two-point fit, extended to 32 MB, predicts 2.5, so it is pessimistic. Workload B is nearly flat at 1.5 at 2 MB, drops off a cliff between 3 and 5 MB, and is nearly flat again, 0.48 at 8 MB and 0.42 at 32 MB. Its two-point fit has a steep alpha of about 0.83 and predicts 0.15 at 32 MB, so it is optimistic." style="width:100%;min-width:520px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" style="fill:var(--ink);font-size:13px;font-weight:600">A two-point fit and a cliff: beyond the measurements (A) and between them (B)</text>
<path d="M70,330.0H520M70,292.1H520M70,241.9H520M70,204.0H520M70,166.0H520M70,115.9H520M70,77.9H520M70,40.0H520M160.0,40V330M250.0,40V330M340.0,40V330M430.0,40V330M520.0,40V330" style="fill:none;stroke:var(--rule);stroke-width:0.8"/>
<rect x="160.0" y="40" width="180.0" height="290" style="fill:var(--grid-b);opacity:0.45"/>
<text x="250.0" y="54" text-anchor="middle" style="fill:var(--muted);font-size:10px">measured range</text>
<path d="M70,30V330H520" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<g style="fill:var(--muted);font-size:11px" text-anchor="end"><text x="62" y="334.0">0.1</text><text x="62" y="296.1">0.2</text><text x="62" y="245.9">0.5</text><text x="62" y="208.0">1</text><text x="62" y="170.0">2</text><text x="62" y="119.9">5</text><text x="62" y="81.9">10</text><text x="62" y="44.0">20</text></g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle"><text x="70.0" y="347">1 MB</text><text x="160.0" y="347">2 MB</text><text x="250.0" y="347">4 MB</text><text x="340.0" y="347">8 MB</text><text x="430.0" y="347">16 MB</text><text x="520.0" y="347">32 MB</text></g>
<text x="295.0" y="368" text-anchor="middle" style="fill:var(--ink);font-size:11px">LLC capacity, log scale (each step is one doubling)</text>
<text transform="translate(16,185.0) rotate(-90)" text-anchor="middle" style="fill:var(--ink);font-size:11px">LLC misses / 1000 instructions, log scale</text>
<path d="M70.0,59.0L520.0,153.8" style="fill:none;stroke:var(--trace);stroke-width:1.6;stroke-dasharray:6 4"/>
<path d="M70.0,150.4L520.0,307.2" style="fill:none;stroke:var(--grid-b-line);stroke-width:1.6;stroke-dasharray:6 4"/>
<path d="M70.0,59.0L72.8,59.6L75.6,60.2L78.4,60.7L81.2,61.3L84.1,61.9L86.9,62.5L89.7,63.1L92.5,63.7L95.3,64.3L98.1,64.9L100.9,65.5L103.8,66.1L106.6,66.7L109.4,67.3L112.2,67.9L115.0,68.5L117.8,69.0L120.6,69.6L123.4,70.2L126.2,70.8L129.1,71.4L131.9,72.0L134.7,72.6L137.5,73.2L140.3,73.8L143.1,74.4L145.9,75.0L148.8,75.6L151.6,76.2L154.4,76.8L157.2,77.3L160.0,77.9L162.8,78.5L165.6,79.1L168.4,79.7L171.2,80.3L174.1,80.9L176.9,81.5L179.7,82.1L182.5,82.7L185.3,83.3L188.1,83.9L190.9,84.5L193.8,85.1L196.6,85.6L199.4,86.2L202.2,86.8L205.0,87.4L207.8,88.0L210.6,88.6L213.4,89.2L216.2,89.8L219.1,90.4L221.9,91.0L224.7,91.6L227.5,92.2L230.3,92.8L233.1,93.4L235.9,93.9L238.8,94.5L241.6,95.1L244.4,95.7L247.2,96.3L250.0,96.9L252.8,97.5L255.6,98.1L258.4,98.7L261.2,99.3L264.1,99.9L266.9,100.5L269.7,101.1L272.5,101.7L275.3,102.2L278.1,102.8L280.9,103.4L283.8,104.0L286.6,104.6L289.4,105.2L292.2,105.8L295.0,106.4L297.8,107.0L300.6,107.6L303.4,108.2L306.2,108.8L309.1,109.4L311.9,109.9L314.7,110.5L317.5,111.1L320.3,111.7L323.1,112.3L325.9,112.9L328.8,113.5L331.6,114.1L334.4,114.7L337.2,115.3L340.0,115.9L342.8,116.5L345.6,117.1L348.4,117.7L351.2,118.2L354.1,118.8L356.9,119.4L359.7,120.0L362.5,120.6L365.3,121.2L368.1,121.8L370.9,122.4L373.8,123.0L376.6,123.6L379.4,124.2L382.2,124.8L385.0,125.4L387.8,126.0L390.6,126.5L393.4,127.1L396.2,128.7L399.1,132.2L401.9,137.2L404.7,143.4L407.5,150.3L410.3,157.8L413.1,165.3L415.9,172.6L418.8,179.4L421.6,185.3L424.4,189.9L427.2,192.9L430.0,194.0L432.8,194.6L435.6,195.2L438.4,195.8L441.2,196.4L444.1,197.0L446.9,197.5L449.7,198.1L452.5,198.7L455.3,199.3L458.1,199.9L460.9,200.5L463.8,201.1L466.6,201.7L469.4,202.3L472.2,202.9L475.0,203.5L477.8,204.1L480.6,204.7L483.4,205.3L486.2,205.8L489.1,206.4L491.9,207.0L494.7,207.6L497.5,208.2L500.3,208.8L503.1,209.4L505.9,210.0L508.8,210.6L511.6,211.2L514.4,211.8L517.2,212.4L520.0,213.0" style="fill:none;stroke:var(--trace);stroke-width:2.5"/>
<path d="M70.0,178.0L72.8,178.1L75.6,178.2L78.4,178.3L81.2,178.5L84.1,178.6L86.9,178.7L89.7,178.8L92.5,178.9L95.3,179.0L98.1,179.2L100.9,179.3L103.8,179.4L106.6,179.5L109.4,179.6L112.2,179.8L115.0,179.9L117.8,180.0L120.6,180.1L123.4,180.2L126.2,180.4L129.1,180.5L131.9,180.6L134.7,180.7L137.5,180.8L140.3,180.9L143.1,181.1L145.9,181.2L148.8,181.3L151.6,181.4L154.4,181.5L157.2,181.7L160.0,181.8L162.8,181.9L165.6,182.0L168.4,182.1L171.2,182.3L174.1,182.4L176.9,182.5L179.7,182.6L182.5,182.7L185.3,182.8L188.1,183.0L190.9,183.1L193.8,183.2L196.6,183.3L199.4,183.4L202.2,183.6L205.0,183.7L207.8,183.8L210.6,183.9L213.4,184.0L216.2,184.5L219.1,185.5L221.9,187.0L224.7,189.0L227.5,191.4L230.3,194.1L233.1,197.1L235.9,200.4L238.8,203.8L241.6,207.4L244.4,211.1L247.2,214.8L250.0,218.4L252.8,222.0L255.6,225.4L258.4,228.7L261.2,231.7L264.1,234.4L266.9,236.8L269.7,238.8L272.5,240.4L275.3,241.4L278.1,241.9L280.9,242.0L283.8,242.1L286.6,242.2L289.4,242.3L292.2,242.5L295.0,242.6L297.8,242.7L300.6,242.8L303.4,242.9L306.2,243.1L309.1,243.2L311.9,243.3L314.7,243.4L317.5,243.5L320.3,243.7L323.1,243.8L325.9,243.9L328.8,244.0L331.6,244.1L334.4,244.2L337.2,244.4L340.0,244.5L342.8,244.6L345.6,244.7L348.4,244.8L351.2,245.0L354.1,245.1L356.9,245.2L359.7,245.3L362.5,245.4L365.3,245.5L368.1,245.7L370.9,245.8L373.8,245.9L376.6,246.0L379.4,246.1L382.2,246.3L385.0,246.4L387.8,246.5L390.6,246.6L393.4,246.7L396.2,246.9L399.1,247.0L401.9,247.1L404.7,247.2L407.5,247.3L410.3,247.4L413.1,247.6L415.9,247.7L418.8,247.8L421.6,247.9L424.4,248.0L427.2,248.2L430.0,248.3L432.8,248.4L435.6,248.5L438.4,248.6L441.2,248.7L444.1,248.9L446.9,249.0L449.7,249.1L452.5,249.2L455.3,249.3L458.1,249.5L460.9,249.6L463.8,249.7L466.6,249.8L469.4,249.9L472.2,250.1L475.0,250.2L477.8,250.3L480.6,250.4L483.4,250.5L486.2,250.6L489.1,250.8L491.9,250.9L494.7,251.0L497.5,251.1L500.3,251.2L503.1,251.4L505.9,251.5L508.8,251.6L511.6,251.7L514.4,251.8L517.2,252.0L520.0,252.1" style="fill:none;stroke:var(--grid-b-line);stroke-width:2.5"/>
<circle cx="160.0" cy="77.9" r="5" style="fill:var(--trace);stroke:var(--paper);stroke-width:1.5"/>
<circle cx="340.0" cy="115.9" r="5" style="fill:var(--trace);stroke:var(--paper);stroke-width:1.5"/>
<circle cx="160.0" cy="181.8" r="5" style="fill:var(--grid-b-line);stroke:var(--paper);stroke-width:1.5"/>
<circle cx="340.0" cy="244.5" r="5" style="fill:var(--grid-b-line);stroke:var(--paper);stroke-width:1.5"/>
<g style="font-size:11px;font-weight:600"><text x="160.0" y="67.9" text-anchor="middle" style="fill:var(--trace)">10</text><text x="340.0" y="105.9" text-anchor="middle" style="fill:var(--trace)">5</text>
<text x="160.0" y="171.8" text-anchor="middle" style="fill:var(--grid-b-line)">1.5</text><text x="340.0" y="234.5" text-anchor="middle" style="fill:var(--grid-b-line)">0.48</text></g>
<text x="404.7" y="174.9" text-anchor="end" style="fill:var(--trace);font-size:11px;font-weight:600">cliff A</text>
<text x="254.7" y="196.3" style="fill:var(--grid-b-line);font-size:11px;font-weight:600">cliff B</text>
<g style="font-size:11px"><text x="528" y="157.8" style="fill:var(--trace);font-weight:600">A fit: 2.5</text><text x="528" y="171.8" style="fill:var(--muted)">fit is pessimistic</text>
<text x="528" y="211.0" style="fill:var(--trace);font-weight:600">A real: 0.85</text>
<text x="528" y="260.1" style="fill:var(--grid-b-line);font-weight:600">B real: 0.42</text>
<text x="528" y="311.2" style="fill:var(--grid-b-line);font-weight:600">B fit: 0.15</text><text x="528" y="325.2" style="fill:var(--muted)">fit is optimistic</text></g>
<g style="fill:var(--ink);font-size:11px"><path d="M0,392H22" style="stroke:var(--muted);stroke-width:2.5"/><text x="28" y="396">real miss curve</text>
<path d="M140,392H162" style="stroke:var(--muted);stroke-width:1.6;stroke-dasharray:6 4"/><text x="168" y="396">power law through the two measurements</text>
<circle cx="430" cy="392" r="5" style="fill:var(--muted)"/><text x="440" y="396">measured at 2 MB and 8 MB</text>
<path d="M0,414H22" style="stroke:var(--trace);stroke-width:2.5"/><text x="28" y="418">A: α = 0.5, hot set fits at about 14 MB</text>
<path d="M300,414H322" style="stroke:var(--grid-b-line);stroke-width:2.5"/><text x="328" y="418">B: nearly flat, hot set fits at about 4 MB</text></g>
</svg></div>
<ul>
<li><strong>A, cliff beyond the measurements:</strong> the curve follows α = 0.5 through both points, 10 misses per 1000 instructions at 2 MB and 5 at 8 MB, so the fit is exact inside the measured range. A hot set of about 14 MB fits between 12 and 16 MB, and the real curve drops there. At 32 MB the fit predicts 2.5 but the real curve is at 0.85. The fit is pessimistic, so it asks for more capacity than the workload needs.</li>
<li><strong>B, cliff between the measurements:</strong> the curve is nearly flat on both sides of a cliff at about 4 MB. The fit through 1.5 at 2 MB and 0.48 at 8 MB gets α ≈ 0.83, far steeper than the curve anywhere outside the cliff. At 32 MB it predicts 0.15 but the real curve is at 0.42. The fit is optimistic, so it promises gains that a bigger cache won't deliver.</li>
</ul>
<p>Both fits pass through their measured points, so two measurements alone can't reveal either cliff. A third size past 8 MB does. At 16 MB, A sits far below its line (1.2 against 3.5) and B far above its line (0.45 against 0.27).</p>

<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<p>A bigger cache removes misses (<a href="#/cache-size/miss-curve">The Miss Curve</a>) and pays for them three ways: a slower hit, more energy per access and more leakage, and more silicon. This section is the cost side.</p>
<h4>Performance</h4>
<p><strong>Hit latency grows with capacity.</strong> A bigger array has longer wordlines and bitlines, and a longer route from its edge to the farthest sub-array. Splitting it into more sub-arrays keeps each one fast, but the routing between them grows with the array's side, roughly the square root of capacity. Real load-to-use latencies, all from the level sections below:</p>
<div class="tbl"><table><tr><th>Cache</th><th>Capacity</th><th>Load-to-use</th></tr>
<tr><td>Skylake L1D</td><td>32 KB, 8-way</td><td>4 cycles</td></tr>
<tr><td>Sunny Cove L1D</td><td>48 KB, 12-way</td><td>5 cycles</td></tr>
<tr><td>Sunny Cove L2</td><td>512 KB</td><td>13 cycles</td></tr>
<tr><td>Willow Cove L2</td><td>1.25 MB</td><td>14 cycles</td></tr>
<tr><td>Apple M1 P-cluster L2</td><td>12 MB, shared by 4 cores</td><td>About 18 cycles</td></tr>
<tr><td>Zen 3 L3</td><td>32 MB, shared by 8 cores</td><td>46 cycles</td></tr>
<tr><td>Zen 3 L3 with 3D V-Cache</td><td>96 MB, shared by 8 cores</td><td>About 50 cycles</td></tr></table></div>
<p>From 32 KB to 96 MB, capacity grows about 3000 times and latency about 12 times. Part of each jump between levels comes from the path, not the array. An L3 access first crosses the on-chip network to the slice that holds the line (NUCA, in <a href="#/cache-size/llc">Large Shared Last-Level Caches</a>).</p>
<p><strong>The cost lands where the hits are.</strong> An added cycle on L1 hits costs on nearly every load, and it lengthens every chain of dependent loads, which an out-of-order core can't hide. An added cycle on LLC hits costs only on L2 misses, a few per 1000 instructions. That is why the L1 grows in small steps that each cost a cycle, while the LLC grows by tens of MB at a time. <a href="#/cache-size/math">The Math</a> gives the break-even.</p>
<p><strong>Clock and bandwidth.</strong> An array that can't meet the cycle time forces another pipeline stage or a lower clock. Stacked caches lower the clock for a thermal reason instead, as in the 5800X3D's 4.5 GHz boost against the 5800X's 4.7 GHz. Bandwidth comes from banking more than from capacity. A larger cache is usually split into more banks or slices, so it can serve more independent accesses per cycle, while each bank's port stays as wide as the fill path, typically 64 B per cycle.</p>
<h4>Power</h4>
<p><strong>Dynamic energy per access grows with array size.</strong> A read drives a wordline, swings the bitlines, and carries the result out of the array, and all three get longer as the array grows. Horowitz's figures (ISSCC 2014, 45 nm) give the scale for one 64-bit read.</p>
<div class="tbl"><table><tr><th>Memory</th><th>Energy per 64-bit read</th></tr>
<tr><td>8 KB SRAM</td><td>10 pJ</td></tr>
<tr><td>32 KB SRAM</td><td>20 pJ</td></tr>
<tr><td>1 MB SRAM</td><td>100 pJ</td></tr>
<tr><td>DRAM</td><td>1.3 to 2.6 nJ</td></tr></table></div>
<p>A 1 MB read costs 10 times an 8 KB one, and one DRAM access costs as much as 13 to 26 reads of the 1 MB array. Access style matters as much as size. The L1 reads every way's data in parallel for speed. Larger caches read the tags first and then only the hit way's data, which makes them slower but spends far less energy than their size suggests.</p>
<p><strong>Leakage grows with capacity.</strong> Every bitcell leaks whether or not it is accessed, and most lines in a large LLC sit untouched for long stretches. So leakage scales with capacity, and it is the main power cost of a large LLC. Designs fight it in three ways.</p>
<ul>
<li><strong>Slower, less leaky transistors:</strong> high-threshold or long-channel devices in the big arrays, where the access already takes many cycles.</li>
<li><strong>Retention voltage:</strong> idle arrays drop to the lowest voltage that still holds their data.</li>
<li><strong>Power gating:</strong> in deep package sleep states, Intel client parts flush the LLC and power it down.</li>
</ul>
<p><strong>Energy break-even.</strong> A bigger cache saves energy only if the misses it removes cost more than the extra energy it spends on every access and every cycle. Per 1000 instructions:</p>
<div class="math">\\[ \\text{APKI} \\times \\Delta E_{\\text{access}} + \\Delta P_{\\text{leak}} \\times t_{1000} < \\Delta \\text{MPKI} \\times E_{\\text{miss}} \\]</div>
<ul>
<li><strong>APKI:</strong> accesses to this cache per 1000 instructions.</li>
<li><strong>ΔE<sub>access</sub>:</strong> the extra energy of each access to the larger array.</li>
<li><strong>ΔP<sub>leak</sub>:</strong> the extra leakage power of the added capacity.</li>
<li><strong>t<sub>1000</sub>:</strong> the time to run 1000 instructions.</li>
<li><strong>ΔMPKI:</strong> the misses removed per 1000 instructions.</li>
<li><strong>E<sub>miss</sub>:</strong> the energy the level below spends serving one miss, about a DRAM access for an LLC.</li>
</ul>
<p>An LLC sees few accesses and its misses go to DRAM, so removing misses usually pays for its growth in energy. An L1 sees 300 to 400 accesses per 1000 instructions and its misses go to a nearby L2, so a larger L1 rarely saves energy.</p>
<h4>Area</h4>
<p><strong>Data bits.</strong> Area is roughly linear in capacity, and the bitcell sets the floor. With TSMC's high-density bitcell of about 0.021 µm², the bitcells alone for 1 MiB of data take this much area.</p>
<div class="math chain"><span>\\(\\displaystyle A = 1\\ \\text{MiB} \\times \\frac{8{,}388{,}608\\ \\text{bits}}{1\\ \\text{MiB}} \\times \\frac{0.021\\ \\mu\\text{m}^2}{1\\ \\text{bit}} \\)</span><span>\\(\\displaystyle \\approx 0.176\\ \\text{mm}^2 \\)</span></div>
<p>A real array is larger. Decoders, sense amplifiers, redundant rows and columns, and the wiring between sub-arrays all add to it.</p>
<p><strong>Tags and state.</strong> Every line also stores a tag and state bits. Take a 1 MiB, 16-way L2 with 64 B lines and 48-bit physical addresses.</p>
<div class="math chain"><span>\\(\\displaystyle \\text{sets} = \\frac{1{,}048{,}576\\ \\text{B}}{64\\ \\text{B/line} \\times 16\\ \\text{lines/set}} \\)</span><span>\\(\\displaystyle = 1024\\ \\text{sets} \\)</span></div>
<div class="math chain"><span>\\(\\displaystyle \\text{tag} = 48\\ \\text{bits} - \\log_2 1024\\ \\text{index bits} - \\log_2 64\\ \\text{offset bits} \\)</span><span>\\(\\displaystyle = 32\\ \\text{bits} \\)</span></div>
<p>Add about 4 bits of valid, dirty, and coherence state per line.</p>
<div class="math chain"><span>\\(\\displaystyle \\text{overhead} = \\frac{32\\ \\text{bits} + 4\\ \\text{bits}}{64\\ \\text{B} \\times 8\\ \\text{bits/B}} \\)</span><span>\\(\\displaystyle \\approx 7.0\\% \\)</span></div>
<p>Doubling the capacity at the same associativity adds one index bit and removes one tag bit, so the tag share stays about the same as the cache grows. Smaller lines raise it (<a href="#/cache-line">Cache-Line Size</a>). Server caches also add ECC. SECDED over each 64-bit word adds 8 check bits, another 12.5%.</p>
<p><strong>Area across nodes.</strong> SRAM bitcell scaling has largely stalled. TSMC's high-density bitcell is about 0.021 µm² on both N5 and N3E, so a MB of cache costs about the same area on both nodes while logic keeps shrinking. SRAM is often already the largest share of core-plus-cache area, and it takes a growing share of each new die. That is one reason AMD adds L3 capacity on a separate stacked SRAM die instead of on the compute die (<a href="#/cache-size/stacked">Stacked Last-Level Caches</a>).</p>

<h3 id="sec-small">Small, Fast L1 Caches</h3>
<p><strong>Motivation.</strong> The L1D sits in the load-to-use loop: every dependent instruction waits for it, so each extra cycle of hit latency costs IPC on every workload. The L1 is therefore as large as it can be while still meeting a 4- or 5-cycle target at full clock.</p>
<p><strong>How it works.</strong> The L1 is indexed with virtual address bits while the TLB translates in parallel (virtually indexed, physically tagged, VIPT). To avoid aliasing, the index and offset bits must lie inside the page offset, which caps the size at page size × ways. With 4 KB pages, growing the L1 means adding ways.</p>
<div class="example"><div class="ex-label">Example · Growing the L1D by Adding Ways</div>
<p>Intel went from Skylake's 32 KB, 8-way, 4-cycle L1D to Sunny Cove's 48 KB, 12-way, 5-cycle L1D. In page size × ways, that is 4 KB × 8 to 4 KB × 12, and it cost one more cycle. AMD's Zen 4 kept 32 KB, 8 ways, and 4 cycles.</p>
<p>A larger page lifts the cap without more ways. Apple's Firestorm cores use 16 KB pages, so 8 ways allow a 128 KB L1D.</p>
</div>
<p><strong>Implementation.</strong> The array is split into small sub-arrays so wordlines and bitlines stay short. All ways' tags and data are read in parallel with the TLB lookup, and the hit way's data is selected at the end. Size beyond what the cycle allows forces either another pipeline stage or a lower clock.</p>
<h4>Where Small L1 Caches Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/hot">Small hot working sets</a> that fit in 32 to 48 KB</li><li><a href="#/cache-patterns/tiled">Tiled loops</a> whose inner tiles are sized for the L1</li><li>Stack pushes and pops with short reuse distances</li></ul></td><td><ul><li>548.exchange2_r</li><li>508.namd_r inner kernels</li><li>BLIS and OpenBLAS GEMM micro-kernels</li><li>AES and CRC table lookups</li></ul></td></tr></table></div>
<h4>Where Small L1 Caches Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Working sets between the L1 size and a few MB, which pay L2 latency on every miss</li><li><a href="#/cache-patterns/ifetch">Large instruction footprints</a> that overflow the L1I</li><li><a href="#/cache-patterns/pointer">Pointer chasing</a> over structures far larger than the L1</li></ul></td><td><ul><li>505.mcf_r</li><li>520.omnetpp_r</li><li>MySQL and PostgreSQL (L1I misses)</li><li>502.gcc_r</li></ul></td></tr></table></div>

<h3 id="sec-mid">Private Mid-Level Caches</h3>
<p><strong>Motivation.</strong> An L1 miss that goes straight to a shared LLC pays 40 to 70 cycles across the on-chip network. A private L2 of 1 to 2 MB catches most L1 misses in about 15 cycles, holds the code footprint of server software, and isn't contested by other cores.</p>
<p><strong>How it works.</strong> The L2 is private to one core, physically indexed, and holds L1 victims plus most hardware-prefetched lines (Intel's L2 streamer prefetches into it). It is usually non-inclusive of the L1s. Because it is accessed far less often than the L1, it can use more ways and serial tag-then-data access.</p>
<div class="example"><div class="ex-label">Example · Server L2s Growing</div>
<p>Skylake-SP grew the server L2 from 256 KB to 1 MB and shrank the shared L3 from 2.5 to 1.375 MB per core, moving capacity from the shared level to the private one.</p>
<p>Zen 4 doubled Zen 3's 512 KB L2 to 1 MB at about 14 cycles. Raptor Cove and Sapphire Rapids cores have 2 MB, 16-way L2s.</p>
</div>
<p><strong>Implementation.</strong> Tags are read first, then only the hit way's data array, which saves most of the energy of reading every way. The array is split into a few banks so a fill and a lookup can proceed together, and the fill path to the L1 is typically 64 bytes per cycle.</p>
<h4>Where Mid-Level Caches Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/ifetch">Instruction footprints</a> of 0.5 to 2 MB</li><li>Data working sets just above the L1 size</li><li><a href="#/cache-patterns/tiled">Blocked loops</a> with an L2-sized blocking level</li></ul></td><td><ul><li>502.gcc_r and 500.perlbench_r</li><li>OLTP database code (MySQL, PostgreSQL)</li><li>GotoBLAS-style GEMM, which keeps a packed block of A in L2</li><li>531.deepsjeng_r's search state</li></ul></td></tr></table></div>
<h4>Where Mid-Level Caches Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/stream">Sequential streams</a> with no reuse</li><li><a href="#/cache-patterns/random">Random lookups</a> over tables of GBs</li><li><a href="#/cache-patterns/shared">Shared data</a>, which is duplicated in every private L2 and moves by coherence</li></ul></td><td><ul><li>519.lbm_r</li><li>STREAM</li><li>HPCC RandomAccess (GUPS)</li><li>Lock-heavy server code with contended counters</li></ul></td></tr></table></div>

<h3 id="sec-llc">Large Shared Last-Level Caches</h3>
<p><strong>Motivation.</strong> The LLC is the last stop before DRAM, which costs 80 to 100 ns, or 300 to 500 cycles at 4 to 5 GHz. It also lets cores share capacity: one core with a large working set can use more than an even share.</p>
<p><strong>How it works.</strong> The LLC is split into slices, usually one beside each core, and a hash of the physical address picks the slice. Latency depends on how far the slice is from the requesting core (non-uniform cache access, NUCA). The LLC is inclusive, exclusive, or non-inclusive of the private levels, and non-inclusive designs add a snoop filter or directory to track private copies.</p>
<div class="example"><div class="ex-label">Example · Sapphire Rapids and Zen 4 L3</div>
<p>Sapphire Rapids has 1.875 MB of L3 per core, 105 MB on a 56-core part. A Zen 4 core complex shares 32 MB of 16-way L3 at about 50 cycles.</p>
</div>
<div class="example"><div class="ex-label">Example · Apple M1's Cluster-Shared L2</div>
<p>Apple's M1 has no private L2 and no CPU L3. Its four Firestorm P-cores share one 12 MB L2 at about 18 cycles, or 5.6 ns at 3.2 GHz. Behind it sits an 8 MB system level cache (SLC) that the CPU clusters, the GPU, and the other blocks on the chip all share. AnandTech's latency tests suggested a single core reaches only about 8 MB of the L2, but that is still several times a 1 to 2 MB private L2.</p>
<p>The tradeoff is capacity against latency. One busy core can use most of the cluster's capacity instead of a fixed quarter, which suits client workloads where one or two threads dominate. Every L1 miss pays the large array's 18 cycles, more than the 14 to 16 cycles of a 1 to 2 MB private L2.</p>
</div>
<p><strong>Implementation.</strong> Each slice has its own tag and data arrays plus a controller that also acts as the home agent for coherence. Slices are reached over a ring or mesh. Accesses are tag-then-data, and the slice hash is chosen to spread consecutive lines and common strides evenly.</p>
<h4>Where Large LLCs Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Working sets of 2 to 30 MB</li><li><a href="#/cache-patterns/pointer">Pointer structures</a> whose hot part newly fits</li><li>Read-mostly data shared by many threads</li></ul></td><td><ul><li>520.omnetpp_r</li><li>523.xalancbmk_r</li><li>Database buffer-pool hot pages and index upper levels</li><li>Graph analytics on graphs of a few million edges</li></ul></td></tr></table></div>
<h4>Where Large LLCs Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/stream">Streams</a> far larger than the LLC</li><li><a href="#/cache-patterns/random">Uniform random lookups</a> over GB-scale tables</li><li>Working sets that fit in L2, which only see the LLC's extra latency and leakage</li></ul></td><td><ul><li>519.lbm_r</li><li>HPCC RandomAccess (GUPS)</li><li>Graph analytics on billion-edge graphs, such as the GAP suite's Twitter input</li><li>548.exchange2_r</li></ul></td></tr></table></div>

<h3 id="sec-stacked">Stacked Last-Level Caches</h3>
<p><strong>Motivation.</strong> A planar LLC can only grow by growing the die, and its wires get longer. Stacking a second SRAM die on top adds capacity at almost the same footprint and only a few cycles of latency.</p>
<p><strong>How it works.</strong> An SRAM die is bonded face to face on top of the compute die's L3 region, with through-silicon vias and direct copper-to-copper hybrid bonds connecting it to the L3 controller below. The added arrays extend the existing L3, so software sees one larger cache. The stack insulates the cores thermally, so clocks and voltage limits are lower.</p>
<div class="example"><div class="ex-label">Example · AMD 3D V-Cache</div>
<p>AMD's Ryzen 7 5800X3D stacks 64 MB on a 32 MB L3 for 96 MB. It pays about 4 more cycles of L3 latency and a 4.5 GHz boost clock instead of the 5800X's 4.7 GHz.</p>
<p>AMD's Milan-X server parts reach 768 MB of L3 per socket, and AMD reported RTL simulation with Synopsys VCS running 66% faster than on the same-core-count Milan part.</p>
</div>
<p><strong>Implementation.</strong> Hybrid bonding gives a pitch of about 9 µm, so thousands of signals cross between dies. The L3 controller on the base die manages both dies' arrays, so the stacked die holds SRAM and little else.</p>
<h4>Where Stacked LLCs Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Working sets of 32 to 100 MB that miss a planar LLC</li><li><a href="#/cache-patterns/ifetch">Very large instruction footprints</a> with irregular data</li><li><a href="#/cache-patterns/pointer">Pointer structures</a> that fit only in the larger cache</li></ul></td><td><ul><li>RTL simulation (Synopsys VCS, Verilator)</li><li>Games with large world state</li><li>CFD and finite-element solvers on mid-sized meshes</li></ul></td></tr></table></div>
<h4>Where Stacked LLCs Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Compute-bound code with <a href="#/cache-patterns/hot">small working sets</a>, which only feels the lower clock</li><li><a href="#/cache-patterns/stream">Streams</a> far larger than even the stacked cache</li></ul></td><td><ul><li>548.exchange2_r</li><li>Cinebench-style rendering</li><li>519.lbm_r and STREAM</li></ul></td></tr></table></div>

<h3 id="sec-workload">By Workload</h3>
<div class="tbl"><table><tr><th>Workload</th><th>Effect</th></tr>
<tr><td>Compute-bound</td><td>No gain once the small working set fits, and a slower hit can hurt.</td></tr>
<tr><td>Pointer chasing</td><td>Big gain if the structure crosses into "fits," none if it's far larger (huge graphs). Since misses are dependent, each avoided miss saves its full latency.</td></tr>
<tr><td>Streaming</td><td>Almost no gain: data is used once. Larger caches only add latency and leakage.</td></tr>
<tr><td>Large code footprint</td><td>L1I and L2 capacity matter a lot, because instruction misses stall the whole frontend.</td></tr>
<tr><td>Branch-heavy integer</td><td>Moderate gain. Working sets are often mid-sized hash tables or search trees.</td></tr>
<tr><td>Blocked numerics</td><td>Gain only if the tile size can grow. Well-tuned code already tiles to fit, so software adapts.</td></tr>
<tr><td>ML inference</td><td>Weights larger than the cache stream through with no reuse. A bigger LLC helps if a layer's weights or activations newly fit.</td></tr>
<tr><td>Multithreaded shared data</td><td>Shared LLC capacity is critical: threads compete, and capacity per thread falls with core count.</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>A 32 KB L1D has a 4% miss rate and a 4-cycle hit, and L1 misses cost 14 cycles. Doubling it to 64 KB adds 1 cycle of hit latency. Using the √2 rule, is it worth it?</p><p class="given">The L1D is virtually indexed and physically tagged (VIPT), pages are 4 KB, and the 32 KB L1D has 8 ways.</p>`,
        a: `<ol><li>√2 rule: new miss rate ≈ 4% / √2 ≈ 2.83%.</li><li>Old AMAT = 4 + 0.04 × 14 = 4.56 cycles.</li><li>New AMAT = 5 + 0.0283 × 14 ≈ 5.40 cycles.</li><li><strong>Worse.</strong> The extra cycle on every hit outweighs the saved misses. This is why L1 sizes have stayed small while L2 and LLC grew.</li><li><strong>What the prediction mixes.</strong> A VIPT L1 is capped at page size × ways, so 32 KB / 4 KB = 8 ways becomes 64 KB / 4 KB = 16 ways. The doubling adds ways as well as capacity, and the 2.83% mixes the two, as <a href="#/cache-size/miss-curve">The Miss Curve</a> warns for L1 fits. The extra ways mostly remove conflict misses, so the real miss rate may differ from the prediction. The conclusion holds either way: even with no misses at all, the new AMAT would be 5 cycles, above the old 4.56.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Why have L1 caches stayed around 32–128 KB for years while last-level caches have grown to tens or hundreds of MB?</p>`,
        a: `<p>L1 latency is in the load-to-use loop that every dependent instruction waits on, so each extra cycle costs IPC across all workloads. Larger arrays have longer wires and need more cycles. For VIPT L1s, size is also capped at page size × ways without alias handling, and energy per access grows with size, which matters for the most frequently accessed array. LLC latency is already tens of cycles and is hit far less often, so capacity is worth more there than a few extra cycles.</p>`
      },
      {
        q: String.raw`<p>A simulation sweep of one Zen 4 core complex's L3 reports misses per kilo-instruction at two sizes. Show that fitting the power law to these counts gives the same exponent as fitting it to the miss rate, find the L3 capacity that would halve the misses measured at 96 MiB, and decide which way that estimate is off by refitting with the compulsory misses removed.</p><p>Given:</p><ul><li>At 32 MiB (Zen 4's planar L3): 2.4 L3 misses/kilo-instruction and 11.0 L3 accesses/kilo-instruction</li><li>At 96 MiB (Zen 4 with 3D V-Cache): 1.5 L3 misses/kilo-instruction and 11.0 L3 accesses/kilo-instruction</li><li>The miss rate means L3 misses per L3 access.</li><li>L3 accesses are the L2's demand and prefetch lookups. Victims the L2 writes into the L3 are not counted as accesses.</li><li>Both runs use 64 B lines, 16 ways, and the same 1 MiB L2 and L2 prefetcher. The L3 is a non-inclusive victim cache that never back-invalidates the L2, so its size doesn't change how often the L2 misses.</li><li>One thread runs alone on the core complex, with no I/O traffic.</li><li>As a first estimate, assume the miss rate follows \(M = M_0 (C / C_0)^{-\alpha}\).</li><li>Halving means going from 1.5 to 0.75 L3 misses/kilo-instruction, starting at 96 MiB.</li><li>A run with an unbounded L3 measures 0.6 L3 misses/kilo-instruction. These are the compulsory misses, a floor the miss count can't go below.</li><li>For the refit, assume the misses above that floor, \(M - 0.6\) misses/kilo-instruction, follow a power law in \(C\).</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Why the counts can stand in for the miss rate.</strong> The miss rate is misses per L3 access, which is the MPKI divided by the APKI. Both runs measure 11.0 accesses/kilo-instruction, because the L3 is a victim cache below a fixed L2, so the L3's size doesn't change how often the L2 misses. Every use of the law divides one point by another, and the APKI cancels from that ratio.<div class="math chain"><span>\(\displaystyle \frac{\text{miss rate}_{96}}{\text{miss rate}_{32}} = \frac{\dfrac{1.5\ \text{misses}}{11.0\ \text{accesses}}}{\dfrac{2.4\ \text{misses}}{11.0\ \text{accesses}}} \)</span><span>\(\displaystyle = \frac{1.5\ \text{misses}}{2.4\ \text{misses}} \)</span><span>\(\displaystyle = 0.625 \)</span></div>The miss rates are about 0.218 and 0.136 misses/access, but their ratio is the MPKI ratio, so the exponent is the same with either metric.</li><li><strong>Fit the exponent.</strong> Take logs of the miss ratio and the capacity ratio. Base 2 reads as halvings of the misses per doubling of the capacity.<div class="math chain"><span>\(\displaystyle \alpha = \frac{\log_2\left(\dfrac{2.4\ \text{misses}}{1.5\ \text{misses}}\right)}{\log_2\left(\dfrac{96\ \text{MiB}}{32\ \text{MiB}}\right)} \)</span><span>\(\displaystyle = \frac{\log_2 1.6}{\log_2 3} \)</span><span>\(\displaystyle \approx 0.4278 \)</span></div></li><li><strong>Doublings to halve the misses.</strong> Halving the misses takes \(1/\alpha\) doublings of capacity, wherever the curve starts.<div class="math chain"><span>\(\displaystyle n = \frac{\log_2\left(\dfrac{96\ \text{MiB}}{32\ \text{MiB}}\right)}{\log_2\left(\dfrac{2.4\ \text{misses}}{1.5\ \text{misses}}\right)} \)</span><span>\(\displaystyle = \frac{\log_2 3}{\log_2 1.6} \)</span><span>\(\displaystyle \approx 2.337\ \text{doublings} \)</span></div></li><li><strong>Capacity under the plain law.</strong> Grow the 96 MiB L3 by \(2^{n}\).<div class="math chain"><span>\(\displaystyle C = 96\ \text{MiB} \times 2^{\log_2 3 / \log_2 1.6} \)</span><span>\(\displaystyle \approx 96\ \text{MiB} \times 5.054 \)</span><span>\(\displaystyle \approx \mathbf{485}\ \textbf{MiB} \)</span></div>About 5× the capacity for half the misses, about 15 times Zen 4's planar L3.</li><li><strong>Why the floor matters here.</strong> The target, 0.75 misses/kilo-instruction, sits only 0.15 above the 0.6 floor. At 96 MiB the misses above the floor are 0.9, so reaching the target means removing five sixths of them, not half. The plain law can't see this, because it falls toward 0.<div class="math chain"><span>\(\displaystyle \frac{M_{\text{target}} - M_{\text{floor}}}{M_{96} - M_{\text{floor}}} = \frac{\dfrac{(0.75 - 0.6)\ \text{misses}}{1000\ \text{instructions}}}{\dfrac{(1.5 - 0.6)\ \text{misses}}{1000\ \text{instructions}}} \)</span><span>\(\displaystyle = \frac{1}{6} \)</span></div></li><li><strong>Refit above the floor.</strong> Subtract the floor from both measurements and fit the exponent again.<div class="math chain"><span>\(\displaystyle \alpha' = \frac{\log_2\left(\dfrac{(2.4 - 0.6)\ \text{misses}}{(1.5 - 0.6)\ \text{misses}}\right)}{\log_2\left(\dfrac{96\ \text{MiB}}{32\ \text{MiB}}\right)} \)</span><span>\(\displaystyle = \frac{\log_2 2}{\log_2 3} \)</span><span>\(\displaystyle \approx 0.6309 \)</span></div>The part of the curve that capacity can still remove falls faster than the plain fit says. It halves every \(1/\alpha' = \log_2 3 \approx 1.585\) doublings.</li><li><strong>Capacity under the floor-adjusted law.</strong> The above-floor misses must fall by a factor of 6, which takes \(\log_2 6\) halvings, each costing \(1/\alpha'\) doublings.<div class="math chain"><span>\(\displaystyle r' = 2^{\log_2 6 / \alpha'} \)</span><span>\(\displaystyle = 6^{\log_2 3} \)</span><span>\(\displaystyle \approx 17.11 \)</span></div><div class="math chain"><span>\(\displaystyle C' = 96\ \text{MiB} \times 6^{\log_2 3} \)</span><span>\(\displaystyle \approx \mathbf{1643}\ \textbf{MiB} \approx \mathbf{1.6}\ \textbf{GiB} \)</span></div></li><li><strong>Which way the estimate is off.</strong> The plain law is optimistic. It names about 485 MiB, while the floor-adjusted law needs about 1643 MiB.<div class="math chain"><span>\(\displaystyle \frac{C'}{C} = \frac{96\ \text{MiB} \times 6^{\log_2 3}}{96\ \text{MiB} \times 2^{\log_2 3 / \log_2 1.6}} \)</span><span>\(\displaystyle \approx 3.4 \)</span></div>So the plain law understates the capacity by about 3.4×. Both answers also lie 5× and 17× past the larger measured size, from two points only 3× apart. A cliff past 96 MiB, such as a hot set of a few hundred MiB, would pull the real answer back down, so neither number should be trusted without a third point.</li><li><strong>A third point to tell them apart.</strong> Simulate 192 MiB, one doubling past the larger size, and compare with what each law predicts.<div class="math chain"><span>\(\displaystyle f = \left(\frac{192\ \text{MiB}}{96\ \text{MiB}}\right)^{-0.4278} \)</span><span>\(\displaystyle \approx 0.7434 \)</span></div><div class="math chain"><span>\(\displaystyle M_{192} = \frac{1.5\ \text{misses}}{1000\ \text{instructions}} \times f \)</span><span>\(\displaystyle \approx \frac{1.12\ \text{misses}}{1000\ \text{instructions}} \)</span></div><div class="math chain"><span>\(\displaystyle f' = \left(\frac{192\ \text{MiB}}{96\ \text{MiB}}\right)^{-0.6309} \)</span><span>\(\displaystyle \approx 0.6458 \)</span></div><div class="math chain"><span>\(\displaystyle M'_{192} = \frac{0.6\ \text{misses}}{1000\ \text{instructions}} + \frac{0.9\ \text{misses}}{1000\ \text{instructions}} \times f' \)</span><span>\(\displaystyle \approx \frac{1.18\ \text{misses}}{1000\ \text{instructions}} \)</span></div>The two laws differ by only about 0.06 misses/kilo-instruction at 192 MiB, so the measurement has to be that precise. A point at 384 MiB would separate them more.</li></ol>`
      }
    ]
  }
},

{
  id: "cache-assoc",
  region: "ctr",
  title: "Associativity",
  sections: [
    { id: "changes", label: "What It Changes" },
    { id: "dm", label: "Direct-Mapped" },
    { id: "low", label: "2 to 4 Ways" },
    { id: "high", label: "8 to 16 Ways" },
    { id: "fa", label: "Fully Associative" },
    { id: "hash", label: "Hashed Indexing and Skewed Associativity" },
    { id: "math", label: "The Math" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "workload", label: "By Workload" }
  ],
  body: `
<h3 id="sec-changes">What It Changes</h3>
<p>Associativity is how many places a line can live within its set. Higher associativity reduces conflict misses: lines that would fit by capacity but collide on the same index.</p>

<h3 id="sec-dm">Direct-Mapped</h3>
<p><strong>Motivation.</strong> The fastest and cheapest hit. Each line has exactly one place to go, so there is no way to choose, no replacement state, and the data can be forwarded before the tag check finishes.</p>
<p><strong>How it works.</strong> The index selects one line. Its tag is compared with the address tag, and on a mismatch the old line is replaced. Two lines whose addresses differ by a multiple of the cache size always evict each other.</p>
<p><strong>Example.</strong> The DEC Alpha 21164 used 8 KB direct-mapped L1 caches to hit in 2 cycles at 300 MHz and relied on a 96 KB, 3-way on-chip L2 to absorb the conflicts. Two arrays exactly 8 KB apart, read together in <code>a[i] + b[i]</code>, would map every pair to the same line and miss on every access, where a 2-way cache of the same size hits on 7 of every 8 reads of 8-byte elements with 64-byte lines.</p>
<p><strong>Implementation.</strong> One tag comparator and no output multiplexer between ways. The data read can start with the index alone and be used speculatively, then cancelled if the tag mismatches, which takes the tag compare off the critical path.</p>
<h4>Where Direct-Mapped Caches Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/hot">Small hot working sets</a> spread over many addresses</li><li><a href="#/cache-patterns/stream">Single streams</a>, which get no reuse anyway</li><li>Tight loops whose few hot lines map to distinct sets, where a cycle of hit latency matters more than a rare miss</li></ul></td><td><ul><li>548.exchange2_r</li><li><code>memcpy</code> of one buffer</li><li>Instruction buffers and small loop caches</li></ul></td></tr></table></div>
<h4>Where Direct-Mapped Caches Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Several arrays with aligned bases read in the same loop</li><li><a href="#/cache-patterns/strided">Power-of-two strides</a></li><li>Interleaved accesses from several threads or processes sharing the cache</li></ul></td><td><ul><li>STREAM triad with arrays allocated at aligned addresses</li><li>Radix-2 FFT stages</li><li>Unpadded DGEMM with a 1024-element leading dimension</li></ul></td></tr></table></div>

<h3 id="sec-low">2 to 4 Ways</h3>
<p><strong>Motivation.</strong> Two or four candidate places remove most conflict misses for very little cost. The 2:1 rule of thumb says a 2-way cache of size N/2 misses about as often as a direct-mapped cache of size N.</p>
<p><strong>How it works.</strong> The index selects a set of 2 or 4 lines. All tags are compared at once, the matching way's data is selected, and on a miss the replacement policy picks the victim: one bit per set for 2-way LRU, 3 bits for 4-way tree PLRU.</p>
<p><strong>Example.</strong> Arm's Cortex-A53 and Cortex-A55 use 4-way L1 data caches. A loop reading three arrays with the same alignment, <code>a[i] = b[i] + c[i]</code>, needs three lines in the same set at once, so a 2-way cache misses on every access to one of them and a 4-way cache holds all three.</p>
<p><strong>Implementation.</strong> 2 or 4 tag comparators and a 2:1 or 4:1 data multiplexer after the compare. Parallel lookup reads every way's data, so energy per access is about 2 to 4 times that of a direct-mapped cache.</p>
<h4>Where 2- to 4-Way Caches Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Loops with 2 to 4 concurrent streams or arrays</li><li><a href="#/cache-patterns/hot">Small hot working sets</a></li></ul></td><td><ul><li>STREAM copy, scale, add, and triad</li><li>Mobile app code on Arm little cores</li><li>508.namd_r</li></ul></td></tr></table></div>
<h4>Where 2- to 4-Way Caches Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Loops touching 5 or more aligned arrays at once</li><li><a href="#/cache-patterns/strided">Power-of-two strides</a> and unpadded tiles</li><li>Interleaved accesses from many threads sharing the cache</li></ul></td><td><ul><li>Weather and CFD codes such as 521.wrf_r that read many same-sized field arrays per grid point</li><li>Naive matrix transpose</li><li>Multi-programmed server workloads</li></ul></td></tr></table></div>

<h3 id="sec-high">8 to 16 Ways</h3>
<p><strong>Motivation.</strong> Enough ways that conflict misses are rare for almost any single program, and enough for a shared LLC to hold several threads' data in each set. For L1 caches, more ways is also the only way to grow under the VIPT limit.</p>
<p><strong>How it works.</strong> L1 caches still read all ways in parallel and select at the end. L2 and LLC caches read the tags first and then only the hit way's data, so the extra ways cost tag comparisons rather than data energy.</p>
<p><strong>Example.</strong> Golden Cove's L1D is 12-way, Zen 4's L2 is 8-way, and its L3 is 16-way. Intel's Cache Allocation Technology partitions the LLC by ways, so a 16-way LLC can be split, for example, 12 ways for a latency-critical service and 4 for batch jobs.</p>
<p><strong>Implementation.</strong> More comparators and a wider multiplexer, plus wider replacement state (7 bits per set for 8-way tree PLRU, 15 for 16-way). L1s often add way prediction to read only one way's data. Each doubling of ways moves one bit from the index to the tag.</p>
<h4>Where 8- to 16-Way Caches Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Many concurrent streams</li><li>Interleaved accesses from many threads or programs sharing an LLC</li><li><a href="#/cache-patterns/tiled">Tiled loops</a> with power-of-two leading dimensions</li></ul></td><td><ul><li>519.lbm_r</li><li>Cloud servers co-locating several tenants</li><li>Unpacked DGEMM on 1024 × 1024 matrices</li></ul></td></tr></table></div>
<h4>Where 8- to 16-Way Caches Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Accesses already spread evenly over the sets, which pay the extra energy for nothing</li><li><a href="#/cache-patterns/strided">Strides</a> that map more lines to one set than any realistic number of ways</li><li><a href="#/cache-patterns/thrash">Cyclic loops larger than the cache</a>, where more ways don't help</li></ul></td><td><ul><li>548.exchange2_r</li><li>Naive transpose of a 1024 × 1024 matrix of doubles</li><li>Iterative solvers over data 1.5 times the LLC</li></ul></td></tr></table></div>

<h3 id="sec-fa">Fully Associative</h3>
<p><strong>Motivation.</strong> No conflict misses at all. Any line can go anywhere, so only capacity and the replacement policy matter. It is the reference cache for <a href="#/cache-misses/shadow">classifying misses</a>.</p>
<p><strong>How it works.</strong> Every entry compares its tag with the address at once, and the one that matches drives the output. There is no index, so the whole address above the offset is the tag.</p>
<p><strong>Example.</strong> Jouppi's victim cache (ISCA 1990) put 4 fully associative entries behind a 4 KB direct-mapped cache and removed 20% to 95% of its conflict misses, depending on the benchmark. L1 TLBs are often fully associative: Zen 4's L1 DTLB has 72 entries.</p>
<p><strong>Implementation.</strong> A content-addressable memory (CAM): each entry has its own comparator, and every lookup charges every match line, so energy and delay grow with the entry count. That limits it to tens or a few hundred entries (see <a href="#/cam/energy">Search Delay and Energy</a>).</p>
<h4>Where Fully Associative Structures Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Lines evicted by conflicts in a direct-mapped cache and reused soon after, which a small fully associative victim cache catches</li><li>Working sets of a few dozen pages or lines with arbitrary addresses</li></ul></td><td><ul><li>TLB lookups in 505.mcf_r and other sparse heap workloads</li><li>Radix-2 FFT stages behind a direct-mapped L1 with a victim cache</li></ul></td></tr></table></div>
<h4>Where Fully Associative Structures Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Working sets of KBs or more: a CAM large enough to hold them costs too much energy and latency</li><li><a href="#/cache-patterns/thrash">Cyclic loops larger than the cache</a> under LRU, which still get zero hits</li></ul></td><td><ul><li>The L1D traffic of any program, which needs 32 KB or more</li><li>Iterative solvers over data just above capacity</li></ul></td></tr></table></div>

<h3 id="sec-hash">Hashed Indexing and Skewed Associativity</h3>
<p><strong>Motivation.</strong> Power-of-two strides and aligned arrays defeat any fixed number of ways. Hashing the index spreads them over the sets without adding ways.</p>
<p><strong>How it works.</strong> Instead of taking the index straight from address bits, the cache XORs higher address bits into it, so addresses a multiple of the set span apart land in different sets. A skewed-associative cache (Seznec, ISCA 1993) uses a different hash for each way, so two lines that collide in one way probably don't collide in the others.</p>
<p><strong>Example.</strong> With 64 sets, a 4096-byte stride always hits set 0 under plain indexing. XORing address bits 12 to 17 into the 6-bit index makes the k-th access land in set k mod 64, so the walk uses every set. Intel's LLC slice selection is a hash of many physical address bits, reverse-engineered by Maurice and colleagues (RAID 2015).</p>
<p><strong>Implementation.</strong> A level of XOR gates on the index path, which adds a little latency. A VIPT L1 can hash only bits inside the page offset unless it waits for translation, so hashing is most common in L2s, LLCs, and slice selection.</p>
<h4>Where Hashed Indexing Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/strided">Power-of-two strides</a></li><li>Several arrays with aligned bases</li><li>Many threads whose stacks or heaps start at aligned addresses</li></ul></td><td><ul><li>FFTW radix-2 transforms</li><li>Unpadded matrix transpose</li><li>Multithreaded servers with page-aligned per-thread buffers</li></ul></td></tr></table></div>
<h4>Where Hashed Indexing Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Addresses already spread uniformly over the sets, which gain nothing and pay the extra index latency</li><li>Accesses that software places for a known set mapping, such as page coloring or cache-aware tile placement</li></ul></td><td><ul><li><a href="#/cache-patterns/random">Random hash lookups</a> such as GUPS</li><li>Real-time systems that partition the cache by page color</li></ul></td></tr></table></div>

<h3 id="sec-math">The Math</h3>
<ul>
<li><strong>Sets</strong> = size / (line size × ways). Index bits = log<sub>2</sub>(sets).</li>
<li><strong>2:1 rule of thumb:</strong> a direct-mapped cache of size N misses about as often as a 2-way cache of size N/2.</li>
<li><strong>Diminishing returns:</strong> most conflict misses are gone by 8 ways, and fully associative removes them entirely.</li>
<li><strong>Power-of-two strides</strong> map to few sets: if the stride is S bytes and S / line size divides the set count, the access pattern touches only sets ÷ (S / line size) distinct sets.</li>
</ul>
<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<ul>
<li><strong>Performance:</strong> fewer conflict misses, but a wider tag compare and output mux can lengthen hit time.</li>
<li><strong>Power:</strong> a parallel-lookup cache reads every way's tag and data each access, so energy ∝ ways. Way prediction or serial tag-then-data lookup trades latency for energy.</li>
<li><strong>Area:</strong> more comparators and wider replacement state. Tags grow by log<sub>2</sub>(ways) bits each since index bits shrink.</li>
</ul>
<h3 id="sec-workload">By Workload</h3>
<div class="tbl"><table><tr><th>Workload</th><th>Effect</th></tr>
<tr><td>Compute-bound</td><td>No effect.</td></tr>
<tr><td>Pointer chasing</td><td>Modest gain. Heap addresses are fairly random, so conflicts are average rather than pathological.</td></tr>
<tr><td>Streaming</td><td>No gain from reuse. It can help when several streams with aligned bases collide in the same sets.</td></tr>
<tr><td>Large code footprint</td><td>Moderate gain. Hot functions at aligned addresses can collide.</td></tr>
<tr><td>Branch-heavy integer</td><td>Small gain.</td></tr>
<tr><td>Blocked numerics</td><td>Large gain when leading dimensions are powers of two (rows of a tile collide). Padding fixes it more cheaply.</td></tr>
<tr><td>ML inference</td><td>Tensors with power-of-two shapes can collide. Layout and padding matter as much as ways.</td></tr>
<tr><td>Multithreaded shared data</td><td>High LLC associativity reduces inter-thread conflicts and enables partitioning between tenants.</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>A 32 KB cache with 64-byte lines walks down each column in turn of a float matrix with 1024 rows of 4096 bytes. How many sets does the walk use with a direct-mapped cache? With 8 ways? What fixes it?</p>`,
        a: `<ol><li>Direct-mapped: 512 sets. Each step moves 4096 / 64 = 64 lines, so set index advances by 64. Only 512 / 64 = <strong>8 sets</strong> are ever used, holding 8 lines.</li><li>8-way: 64 sets, and 4096 bytes is exactly 64 sets × 64 bytes, so every access maps to the <strong>same set</strong>, holding 8 lines. Still only 8 lines of reach.</li><li>With 1024 rows, the next column's reuse of each line comes after 1024 other lines: all misses either way.</li><li>Fix in software: pad each row by one line (4096 + 64 bytes) so successive rows land in different sets, or interchange loops to walk rows.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Why do last-level caches often use 16 ways or more, while L1s use 8–12?</p>`,
        a: `<p>The LLC is shared by many threads and processes whose data collide in sets. More ways reduce inter-thread conflicts and enable way partitioning. LLCs usually look up tags first and then read only the matching data way, so extra ways cost mostly tag comparisons, not data energy. L1s read all ways in parallel for speed, so each way adds energy on every access and widens the output mux on the critical path.</p>`
      }
    ]
  }
},

{
  id: "cache-line",
  region: "ctr",
  title: "Cache-Line Size",
  sections: [
    { id: "changes", label: "What It Changes" },
    { id: "b32", label: "32-Byte Lines" },
    { id: "b64", label: "64-Byte Lines" },
    { id: "b128", label: "128-Byte Lines" },
    { id: "sector", label: "Sectored Lines" },
    { id: "math", label: "The Math" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "workload", label: "By Workload" }
  ],
  body: `
<h3 id="sec-changes">What It Changes</h3>
<p>Line size is the unit of allocation and transfer. Larger lines exploit spatial locality and cut tag overhead. Smaller lines waste less bandwidth and capacity on unused bytes.</p>

<h3 id="sec-b32">32-Byte Lines</h3>
<p><strong>Motivation.</strong> When code uses only a few bytes per line, a smaller line wastes less of the cache and less bandwidth, and two cores' independent data are less likely to share a line.</p>
<p><strong>How it works.</strong> Each miss fetches 32 bytes. For a given capacity there are twice as many lines as with 64-byte lines, so more distinct scattered items fit, at the cost of twice as many misses for dense sequential data.</p>
<p><strong>Example.</strong> The Pentium III and Arm Cortex-A9 used 32-byte lines. For random 8-byte reads, a 32-byte line puts 25% of each fill to use against 12.5% for 64 bytes. NVIDIA GPUs keep 128-byte lines but fill them in 32-byte sectors for exactly this reason.</p>
<p><strong>Implementation.</strong> Twice the tags of a 64-byte-line cache: a 32 KB cache needs 1024 tags instead of 512. DDR4 and DDR5 deliver 64 bytes per burst, so a 32-byte fill uses half a burst (or a burst chop that takes the same time) and saves cache capacity more than DRAM time.</p>
<h4>Where 32-Byte Lines Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/random">Random lookups</a> that use one word per line</li><li><a href="#/cache-patterns/pointer">Pointer chasing</a> over small nodes</li><li><a href="#/cache-patterns/shared">Fine-grained shared data</a> prone to false sharing</li></ul></td><td><ul><li>HPCC RandomAccess (GUPS)</li><li>Hash joins in databases</li><li>Sparse gathers on GPUs</li></ul></td></tr></table></div>
<h4>Where 32-Byte Lines Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/stream">Sequential streams</a>, which take twice the misses</li><li><a href="#/cache-patterns/ifetch">Instruction fetch</a>, which is sequential between branches</li><li><a href="#/cache-patterns/tiled">Dense tiled loops</a></li></ul></td><td><ul><li>STREAM and <code>memcpy</code></li><li>519.lbm_r</li><li>502.gcc_r instruction fetch</li></ul></td></tr></table></div>

<h3 id="sec-b64">64-Byte Lines</h3>
<p><strong>Motivation.</strong> A 64-byte line matches one DRAM burst and balances spatial locality against waste and false sharing. It is the standard for x86 and most Arm cores.</p>
<p><strong>How it works.</strong> Each miss fetches 64 bytes, usually delivering the requested word first (critical word first) so the load can complete before the rest arrives.</p>
<p><strong>Example.</strong> A DDR4 channel is 64 bits wide with a burst length of 8: 8 × 8 = 64 bytes per access. A DDR5 subchannel is 32 bits wide with a burst length of 16: also 64 bytes.</p>
<p><strong>Implementation.</strong> A 48 KB L1D has 768 lines and 768 tags. The L2-to-L1 fill path is typically 64 bytes per cycle on recent cores, so a fill takes one cycle once the data arrives.</p>
<h4>Where 64-Byte Lines Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>General-purpose mixes of dense and sparse access</li><li><a href="#/cache-patterns/tiled">Tiled loops</a> with contiguous tile rows</li><li><a href="#/cache-patterns/ifetch">Instruction fetch</a> with next-line prefetch</li></ul></td><td><ul><li>Most of SPEC CPU2017, including 500.perlbench_r and 525.x264_r</li><li>DGEMM in MKL and OpenBLAS</li><li>Web and database servers</li></ul></td></tr></table></div>
<h4>Where 64-Byte Lines Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/random">Random 8-byte lookups</a>, which waste 87.5% of each line</li><li>Densely packed per-thread counters, which false-share</li><li><a href="#/cache-patterns/stream">Pure streams</a> without a prefetcher, which would prefer longer lines</li></ul></td><td><ul><li>GUPS</li><li>Phoenix linear_regression</li><li>STREAM with prefetchers disabled</li></ul></td></tr></table></div>

<h3 id="sec-b128">128-Byte Lines</h3>
<p><strong>Motivation.</strong> For dense data, a 128-byte line halves the misses per byte and halves the tag storage. Designs with wide memory interfaces and large caches use it.</p>
<p><strong>How it works.</strong> Each miss fetches 128 bytes, two 64-byte DRAM bursts or one access on a wider interface. Capacity holds half as many lines as with 64-byte lines.</p>
<p><strong>Example.</strong> IBM's POWER processors and Apple's M-series cores use 128-byte lines. A 32 MB cache needs 262,144 tags at 128 bytes instead of 524,288 at 64 bytes.</p>
<p><strong>Implementation.</strong> Fewer, larger lines: fewer tags and less tag energy, but longer fills, and each coherence transfer moves 128 bytes. False sharing now happens between any two variables within 128 bytes.</p>
<h4>Where 128-Byte Lines Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/stream">Sequential streams</a></li><li>Unit-stride sweeps over dense floating-point arrays</li><li><a href="#/cache-patterns/ifetch">Instruction fetch</a> of long straight-line code</li></ul></td><td><ul><li>519.lbm_r</li><li>503.bwaves_r</li><li>STREAM</li><li>Verilator-generated RTL models</li></ul></td></tr></table></div>
<h4>Where 128-Byte Lines Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/random">Random lookups</a>, which use 8 of 128 bytes</li><li><a href="#/cache-patterns/pointer">Pointer chasing</a> over small nodes</li><li><a href="#/cache-patterns/shared">Shared per-thread data</a> packed closer than 128 bytes</li></ul></td><td><ul><li>GUPS and hash joins</li><li>505.mcf_r</li><li>Lock arrays and per-core counters in kernels and databases</li></ul></td></tr></table></div>

<h3 id="sec-sector">Sectored Lines</h3>
<p><strong>Motivation.</strong> Get the low tag cost of large lines and the low bandwidth cost of small ones. One tag covers a large block, but only the sectors actually needed are fetched.</p>
<p><strong>How it works.</strong> Each block (for example 128 bytes) has one tag and a valid and dirty bit per sector (for example two 64-byte or four 32-byte sectors). A miss to a missing sector of a present block fetches only that sector. A miss to an absent block allocates the whole frame and fetches the needed sector, optionally plus its neighbors.</p>
<p><strong>Example.</strong> NVIDIA GPU caches use 128-byte lines with 32-byte sectors: a warp that gathers one 4-byte value per thread from scattered addresses moves 32 bytes per access instead of 128. Intel's L2 spatial prefetcher gets a similar effect from the other side: it completes the 128-byte-aligned pair of each 64-byte line it fetches.</p>
<p><strong>Implementation.</strong> Per-sector valid and dirty bits next to each tag, and a fill path that can write one sector. A block that uses only one sector still occupies the whole frame, so sparse data lowers the effective capacity.</p>
<h4>Where Sectored Lines Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Mixes of dense and sparse access in one cache</li><li>Partly coalesced accesses that touch only some sectors of each line</li></ul></td><td><ul><li>GPU SpMV and graph kernels</li><li>LLCs serving both streaming and pointer-heavy tenants</li></ul></td></tr></table></div>
<h4>Where Sectored Lines Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/random">Sparse access</a> where each block holds one used sector, wasting the rest of the frame</li><li><a href="#/cache-patterns/stream">Pure streams</a>, which pay per-sector fill overhead with no savings</li></ul></td><td><ul><li>GUPS</li><li>Hash-table probes in Redis</li><li>STREAM</li></ul></td></tr></table></div>

<h3 id="sec-math">The Math</h3>
<ul>
<li><strong>Miss penalty</strong> = latency + line size / bandwidth (critical-word-first hides most of the second term).</li>
<li><strong>Lines in cache</strong> = size / line size. Doubling line size halves the line count, which can raise conflict and capacity misses for sparse data.</li>
<li><strong>Tag overhead:</strong> one tag per line, so tag storage roughly halves when line size doubles.</li>
<li><strong>Useful fraction</strong> = bytes used before eviction / line size.</li>
</ul>
<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<ul><li><strong>Performance:</strong> fewer compulsory misses with spatial locality, but longer fills and more false sharing.</li><li><strong>Power:</strong> moving unused bytes costs DRAM and interconnect energy, which is often larger than the SRAM energy.</li><li><strong>Area:</strong> less tag area with larger lines.</li></ul>
<h3 id="sec-workload">By Workload</h3>
<div class="tbl"><table><tr><th>Workload</th><th>Effect</th></tr>
<tr><td>Compute-bound</td><td>Neutral.</td></tr>
<tr><td>Pointer chasing</td><td>Larger lines hurt: nodes are often smaller than a line, so bandwidth and capacity go to unused neighbors.</td></tr>
<tr><td>Streaming</td><td>Larger lines help: fewer misses per byte. A prefetcher gets the same effect without the downsides elsewhere.</td></tr>
<tr><td>Large code footprint</td><td>Larger lines help: code is mostly sequential between branches.</td></tr>
<tr><td>Branch-heavy integer</td><td>Mixed. It depends on how compact the data structures are.</td></tr>
<tr><td>Blocked numerics</td><td>Help: contiguous tile rows use whole lines.</td></tr>
<tr><td>ML inference</td><td>Help for dense weights, hurt for sparse or gather-heavy access (embedding lookups).</td></tr>
<tr><td>Multithreaded shared data</td><td>Larger lines raise false sharing and move more bytes per coherence transfer.</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>Memory latency is 100 cycles and the bus moves 16 bytes per cycle. Compute the miss penalty for 64-, 128-, and 256-byte lines. Then compute bandwidth efficiency for random 8-byte reads.</p>`,
        a: `<ol><li>Penalty = latency + line / bandwidth: 64 B → 104 cycles, 128 B → 108, 256 B → 116 (or less with critical-word-first).</li><li>Random 8-byte reads use 8 of each line's bytes: 8 / 64 = <strong>12.5%</strong>, 8 / 128 = 6.25%, 8 / 256 = 3.1%.</li><li>Streaming reads use every byte, so efficiency is 100% at any size, and larger lines halve the miss count.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Why is 64 bytes such a common line size?</p>`,
        a: `<p>It matches the DRAM burst: a DDR4 channel is 64 bits wide with a burst length of 8, delivering 64 bytes per access, and a DDR5 subchannel is 32 bits with burst length 16, also 64 bytes. It balances spatial locality against wasted bandwidth and false sharing, and keeps tag overhead small. Some designs use 128-byte lines (Apple's cores among them) or sector larger lines into 64-byte pieces to get both benefits.</p>`
      }
    ]
  }
},

{
  id: "cache-replacement",
  region: "ctr",
  title: "Replacement Policies",
  sections: [
    { id: "changes", label: "What It Changes" },
    { group: "Baseline" },
    { id: "opt", label: "Belady's Optimal Policy (OPT)" },
    { group: "Recency" },
    { id: "lru", label: "Least Recently Used (LRU)" },
    { id: "plru", label: "Tree Pseudo-LRU (PLRU)" },
    { id: "nru", label: "Not Recently Used (NRU)" },
    { group: "Other Classic Policies" },
    { id: "fifo", label: "First In, First Out (FIFO)" },
    { id: "random", label: "Random" },
    { id: "lfu", label: "Least Frequently Used (LFU)" },
    { group: "Insertion Policies" },
    { id: "lip", label: "LRU Insertion Policy (LIP)" },
    { id: "bip", label: "Bimodal Insertion Policy (BIP)" },
    { id: "dip", label: "Dynamic Insertion Policy (DIP)" },
    { group: "Re-Reference Prediction" },
    { id: "srrip", label: "Static Re-Reference Interval Prediction (SRRIP)" },
    { id: "brrip", label: "Bimodal RRIP (BRRIP)" },
    { id: "drrip", label: "Dynamic RRIP (DRRIP)" },
    { group: "Learned Predictors" },
    { id: "ship", label: "Signature-Based Hit Prediction (SHiP)" },
    { id: "hawkeye", label: "Hawkeye" },
    { group: "Trade-Offs" },
    { id: "reasoning", label: "Reasoning About Any Policy" },
    { id: "math", label: "The Math" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "access-pattern", label: "By Access Pattern" },
    { id: "workload", label: "By Workload" }
  ],
  body: `
<h3 id="sec-changes">What It Changes</h3>
<p>The replacement policy picks a victim in a full set. It decides whether a working set slightly larger than the cache gets partial hits or none, and whether a scan wipes out useful data.</p>
<p>Every policy answers three questions:</p>
<ul>
<li><strong>Insertion:</strong> how much protection does a newly filled line get?</li>
<li><strong>Promotion:</strong> what does a hit change?</li>
<li><strong>Eviction:</strong> which line leaves when a miss needs room?</li>
</ul>
<p>Each example below traces one 4-way set. Letters name lines that map to that set, every column is one access, and every row is one way. Several examples reuse the same access sequence so the policies can be compared directly.</p>

<h3 id="sec-opt">Belady's Optimal Policy (OPT)</h3>
<p><strong>Motivation.</strong> OPT is the yardstick. It gives the fewest misses any policy can get on a trace, so the gap between a real policy and OPT shows how much is left to gain. Performance models run it offline in trace-driven cache simulators. Hardware can't run it, because it needs the future, but Hawkeye (below) runs it on past accesses to train a predictor.</p>
<p><strong>How it works.</strong> On a miss in a full set, evict the line whose next use is furthest in the future. A line that is never used again is the ideal victim. Belady proved in 1966 that this minimizes misses. A variant that may also bypass, leaving the incoming line uncached, does at least as well.</p>
<p><strong>Example.</strong> The loop A B C D E F is six lines in a four-line set. At cycle 4 the next uses are A at 6, B at 7, C at 8, and D at 9, so OPT evicts D. At cycle 5 it evicts E, whose next use (10) is the furthest. A, B, and C then hit. LRU on the same accesses evicts exactly the line needed next, every time:</p>
<div class="tbl"><svg viewBox="0 0 680 497" role="img" aria-label="Two traces of a 4-way set on the access sequence A B C D E F A B C D E F. Belady's OPT, which evicts the line used furthest in the future, gets 4 hits. At cycle 4 it evicts D, at cycle 5 it evicts E, then A, B, and C hit, D and E miss, and F hits. LRU on the same sequence evicts each line just before it is needed again and gets 0 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">Belady's OPT: 4 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">E</text>
<text x="358.5" y="51">F</text>
<text x="405.5" y="51">A</text>
<text x="452.5" y="51">B</text>
<text x="499.5" y="51">C</text>
<text x="546.5" y="51">D</text>
<text x="593.5" y="51">E</text>
<text x="640.5" y="51">F</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="117.48" y="79">A</text><text x="164.48" y="79">A</text><text x="211.48" y="79">A</text><text x="258.48" y="79">A</text><text x="305.48" y="79">A</text><text x="352.48" y="79">A</text><text x="399.48" y="79">A</text><text x="446.48" y="79">A</text><text x="493.48" y="79">A</text><text x="540.48" y="79">D</text><text x="587.48" y="79">E</text><text x="634.48" y="79">E</text><text x="164.48" y="109">B</text><text x="211.48" y="109">B</text><text x="258.48" y="109">B</text><text x="305.48" y="109">B</text><text x="352.48" y="109">B</text><text x="399.48" y="109">B</text><text x="446.48" y="109">B</text><text x="493.48" y="109">B</text><text x="540.48" y="109">B</text><text x="587.48" y="109">B</text><text x="634.48" y="109">B</text><text x="211.48" y="139">C</text><text x="258.48" y="139">C</text><text x="305.48" y="139">C</text><text x="352.48" y="139">C</text><text x="399.48" y="139">C</text><text x="446.48" y="139">C</text><text x="493.48" y="139">C</text><text x="540.48" y="139">C</text><text x="587.48" y="139">C</text><text x="634.48" y="139">C</text><text x="258.48" y="169">D</text><text x="305.48" y="169">E</text><text x="352.48" y="169">F</text><text x="399.48" y="169">F</text><text x="446.48" y="169">F</text><text x="493.48" y="169">F</text><text x="540.48" y="169">F</text><text x="587.48" y="169">F</text><text x="634.48" y="169">F</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="141" y="80">6</text><text x="188" y="80">6</text><text x="235" y="80">6</text><text x="282" y="80">6</text><text x="329" y="80">6</text><text x="376" y="80">6</text><text x="423" y="80">–</text><text x="470" y="80">–</text><text x="517" y="80">–</text><text x="564" y="80">–</text><text x="611" y="80">–</text><text x="658" y="80">–</text><text x="188" y="110">7</text><text x="235" y="110">7</text><text x="282" y="110">7</text><text x="329" y="110">7</text><text x="376" y="110">7</text><text x="423" y="110">7</text><text x="470" y="110">–</text><text x="517" y="110">–</text><text x="564" y="110">–</text><text x="611" y="110">–</text><text x="658" y="110">–</text><text x="235" y="140">8</text><text x="282" y="140">8</text><text x="329" y="140">8</text><text x="376" y="140">8</text><text x="423" y="140">8</text><text x="470" y="140">8</text><text x="517" y="140">–</text><text x="564" y="140">–</text><text x="611" y="140">–</text><text x="658" y="140">–</text><text x="282" y="170">9</text><text x="329" y="170">10</text><text x="376" y="170">11</text><text x="423" y="170">11</text><text x="470" y="170">11</text><text x="517" y="170">11</text><text x="564" y="170">11</text><text x="611" y="170">11</text><text x="658" y="170">–</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="452.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="499.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="311.5" y="213">D</text>
<text x="358.5" y="213">E</text>
<text x="546.5" y="213">A</text>
<text x="593.5" y="213">D</text>
</g>
<text x="0" y="247" style="fill:var(--ink);font-size:13px;font-weight:600">LRU on the same accesses: 0 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="268" text-anchor="start">cycle</text>
<text x="123.5" y="268">0</text>
<text x="170.5" y="268">1</text>
<text x="217.5" y="268">2</text>
<text x="264.5" y="268">3</text>
<text x="311.5" y="268">4</text>
<text x="358.5" y="268">5</text>
<text x="405.5" y="268">6</text>
<text x="452.5" y="268">7</text>
<text x="499.5" y="268">8</text>
<text x="546.5" y="268">9</text>
<text x="593.5" y="268">10</text>
<text x="640.5" y="268">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="285" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="285">A</text>
<text x="170.5" y="285">B</text>
<text x="217.5" y="285">C</text>
<text x="264.5" y="285">D</text>
<text x="311.5" y="285">E</text>
<text x="358.5" y="285">F</text>
<text x="405.5" y="285">A</text>
<text x="452.5" y="285">B</text>
<text x="499.5" y="285">C</text>
<text x="546.5" y="285">D</text>
<text x="593.5" y="285">E</text>
<text x="640.5" y="285">F</text>
</g>
<text x="0" y="313" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="343" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="373" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="403" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="326" width="43" height="26" rx="3"/><rect x="102" y="356" width="43" height="26" rx="3"/><rect x="149" y="356" width="43" height="26" rx="3"/><rect x="102" y="386" width="43" height="26" rx="3"/><rect x="149" y="386" width="43" height="26" rx="3"/><rect x="196" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="296" width="43" height="26" rx="3"/><rect x="196" y="296" width="43" height="26" rx="3"/><rect x="243" y="296" width="43" height="26" rx="3"/><rect x="337" y="296" width="43" height="26" rx="3"/><rect x="384" y="296" width="43" height="26" rx="3"/><rect x="431" y="296" width="43" height="26" rx="3"/><rect x="525" y="296" width="43" height="26" rx="3"/><rect x="572" y="296" width="43" height="26" rx="3"/><rect x="619" y="296" width="43" height="26" rx="3"/><rect x="196" y="326" width="43" height="26" rx="3"/><rect x="243" y="326" width="43" height="26" rx="3"/><rect x="290" y="326" width="43" height="26" rx="3"/><rect x="384" y="326" width="43" height="26" rx="3"/><rect x="431" y="326" width="43" height="26" rx="3"/><rect x="478" y="326" width="43" height="26" rx="3"/><rect x="572" y="326" width="43" height="26" rx="3"/><rect x="619" y="326" width="43" height="26" rx="3"/><rect x="243" y="356" width="43" height="26" rx="3"/><rect x="290" y="356" width="43" height="26" rx="3"/><rect x="337" y="356" width="43" height="26" rx="3"/><rect x="431" y="356" width="43" height="26" rx="3"/><rect x="478" y="356" width="43" height="26" rx="3"/><rect x="525" y="356" width="43" height="26" rx="3"/><rect x="619" y="356" width="43" height="26" rx="3"/><rect x="290" y="386" width="43" height="26" rx="3"/><rect x="337" y="386" width="43" height="26" rx="3"/><rect x="384" y="386" width="43" height="26" rx="3"/><rect x="478" y="386" width="43" height="26" rx="3"/><rect x="525" y="386" width="43" height="26" rx="3"/><rect x="572" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="296" width="43" height="26" rx="3"/><rect x="290" y="296" width="43" height="26" rx="3"/><rect x="478" y="296" width="43" height="26" rx="3"/><rect x="149" y="326" width="43" height="26" rx="3"/><rect x="337" y="326" width="43" height="26" rx="3"/><rect x="525" y="326" width="43" height="26" rx="3"/><rect x="196" y="356" width="43" height="26" rx="3"/><rect x="384" y="356" width="43" height="26" rx="3"/><rect x="572" y="356" width="43" height="26" rx="3"/><rect x="243" y="386" width="43" height="26" rx="3"/><rect x="431" y="386" width="43" height="26" rx="3"/><rect x="619" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="123.5" y="313">A</text><text x="170.5" y="313">A</text><text x="217.5" y="313">A</text><text x="264.5" y="313">A</text><text x="311.5" y="313">E</text><text x="358.5" y="313">E</text><text x="405.5" y="313">E</text><text x="452.5" y="313">E</text><text x="499.5" y="313">C</text><text x="546.5" y="313">C</text><text x="593.5" y="313">C</text><text x="640.5" y="313">C</text><text x="170.5" y="343">B</text><text x="217.5" y="343">B</text><text x="264.5" y="343">B</text><text x="311.5" y="343">B</text><text x="358.5" y="343">F</text><text x="405.5" y="343">F</text><text x="452.5" y="343">F</text><text x="499.5" y="343">F</text><text x="546.5" y="343">D</text><text x="593.5" y="343">D</text><text x="640.5" y="343">D</text><text x="217.5" y="373">C</text><text x="264.5" y="373">C</text><text x="311.5" y="373">C</text><text x="358.5" y="373">C</text><text x="405.5" y="373">A</text><text x="452.5" y="373">A</text><text x="499.5" y="373">A</text><text x="546.5" y="373">A</text><text x="593.5" y="373">E</text><text x="640.5" y="373">E</text><text x="264.5" y="403">D</text><text x="311.5" y="403">D</text><text x="358.5" y="403">D</text><text x="405.5" y="403">D</text><text x="452.5" y="403">B</text><text x="499.5" y="403">B</text><text x="546.5" y="403">B</text><text x="593.5" y="403">B</text><text x="640.5" y="403">F</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="430" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="358.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="452.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="546.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="430" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="447" text-anchor="start">evicts</text>
<text x="311.5" y="447">A</text>
<text x="358.5" y="447">B</text>
<text x="405.5" y="447">C</text>
<text x="452.5" y="447">D</text>
<text x="499.5" y="447">E</text>
<text x="546.5" y="447">F</text>
<text x="593.5" y="447">A</text>
<text x="640.5" y="447">B</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="464" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">MRU → LRU</text>
<text x="123.5" y="464">A</text>
<text x="170.5" y="464">BA</text>
<text x="217.5" y="464">CBA</text>
<text x="264.5" y="464">DCBA</text>
<text x="311.5" y="464">EDCB</text>
<text x="358.5" y="464">FEDC</text>
<text x="405.5" y="464">AFED</text>
<text x="452.5" y="464">BAFE</text>
<text x="499.5" y="464">CBAF</text>
<text x="546.5" y="464">DCBA</text>
<text x="593.5" y="464">EDCB</text>
<text x="640.5" y="464">FEDC</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="479" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="489">filled on a miss</text>
<rect x="136" y="479" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="489">hit</text>
<text x="194" y="489">small number = cycle of next use (– = none)</text>
</g>
</svg></div>
<p>OPT keeps three lines of the loop and sacrifices the rest. That "keep part of the working set" behavior is what LIP, BRRIP, and the learned policies try to recover.</p>

<p><strong>Implementation.</strong> OPT runs only in simulators, in two passes over a recorded trace:</p>
<ol>
<li><strong>Next-use pass:</strong> walk the trace backward with a hash map from line address to the index of its most recent (later in time) access. For each access, store the index of the next access to the same line, or infinity if there is none. The array costs 4 to 8 bytes per access, so a 1-billion-access trace needs 4 to 8 GB.</li>
<li><strong>Simulation pass:</strong> walk forward with each cached line tagged by its next-use index. On a miss in a full set, evict the line with the largest next use: a linear scan of N ways, or a max-heap per set for highly associative caches. The bypass variant compares the incoming line's next use with the victim's and leaves the incoming line uncached if it is needed later.</li>
</ol>
<p>OPT minimizes misses, not cycles. It treats every miss as equal, ignores whether an eviction is dirty, and with several cache levels is optimal only for the level it runs on.</p>
<h4>Where OPT Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Any access pattern in an offline study: it sets the miss floor for that trace</li><li>Traces whose reuse is far from recency order, which show the largest gap between LRU and OPT and so the most room for a better policy</li></ul></td><td><ul><li>The ChampSim traces of SPEC CPU2017 used in replacement-policy research</li><li>505.mcf_r and 520.omnetpp_r, where the LRU-to-OPT gap at the LLC is large</li></ul></td></tr></table></div>
<h4>Where OPT Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Any access pattern in real hardware: it needs the future</li><li>Mixes of isolated and overlapping misses or of clean and dirty lines: OPT only counts misses, but an isolated miss costs more than one that overlaps with others, and a dirty eviction costs a writeback</li><li>Prefetch-heavy traces: plain OPT values a prefetched line's first use like any other hit (Harmony, ISCA 2018, extends OPT for prefetching)</li></ul></td><td><ul><li>505.mcf_r, where isolated pointer-chasing misses cost far more than overlapped ones (MLP-aware replacement, ISCA 2006)</li><li>519.lbm_r with aggressive stream prefetching</li></ul></td></tr></table></div>

<h3 id="sec-lru">Least Recently Used (LRU)</h3>
<p><strong>Motivation.</strong> Temporal locality: a line used recently is likely to be used again soon. For most programs at L1 and L2, recency is the best cheap predictor of reuse, so LRU's miss rate is close to OPT's when the working set fits. With 2 ways it costs a single bit per set.</p>
<p><strong>How it works.</strong> The lines of a set are kept in order from most recently used (MRU) to least recently used (LRU). A fill or a hit moves the line to the MRU end, and the victim is the line at the LRU end.</p>
<p><strong>Example.</strong> A is reused at cycles 4, 8, and 11, and each access puts it back at the MRU end, so it is never the victim. The bottom row shows the order from MRU to LRU after each access:</p>
<div class="tbl"><svg viewBox="0 0 680 263" role="img" aria-label="LRU on a 4-way set with the sequence A B C D A E B F A C G A. A hits at cycles 4, 8, and 11 because each access moves it back to the MRU end. Misses at cycles 5, 6, 7, 9, and 10 evict the line at the LRU end: B, C, D, E, and B. 3 of 12 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">LRU: 3 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">A</text>
<text x="358.5" y="51">E</text>
<text x="405.5" y="51">B</text>
<text x="452.5" y="51">F</text>
<text x="499.5" y="51">A</text>
<text x="546.5" y="51">C</text>
<text x="593.5" y="51">G</text>
<text x="640.5" y="51">A</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="123.5" y="79">A</text><text x="170.5" y="79">A</text><text x="217.5" y="79">A</text><text x="264.5" y="79">A</text><text x="311.5" y="79">A</text><text x="358.5" y="79">A</text><text x="405.5" y="79">A</text><text x="452.5" y="79">A</text><text x="499.5" y="79">A</text><text x="546.5" y="79">A</text><text x="593.5" y="79">A</text><text x="640.5" y="79">A</text><text x="170.5" y="109">B</text><text x="217.5" y="109">B</text><text x="264.5" y="109">B</text><text x="311.5" y="109">B</text><text x="358.5" y="109">E</text><text x="405.5" y="109">E</text><text x="452.5" y="109">E</text><text x="499.5" y="109">E</text><text x="546.5" y="109">C</text><text x="593.5" y="109">C</text><text x="640.5" y="109">C</text><text x="217.5" y="139">C</text><text x="264.5" y="139">C</text><text x="311.5" y="139">C</text><text x="358.5" y="139">C</text><text x="405.5" y="139">B</text><text x="452.5" y="139">B</text><text x="499.5" y="139">B</text><text x="546.5" y="139">B</text><text x="593.5" y="139">G</text><text x="640.5" y="139">G</text><text x="264.5" y="169">D</text><text x="311.5" y="169">D</text><text x="358.5" y="169">D</text><text x="405.5" y="169">D</text><text x="452.5" y="169">F</text><text x="499.5" y="169">F</text><text x="546.5" y="169">F</text><text x="593.5" y="169">F</text><text x="640.5" y="169">F</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="452.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="358.5" y="213">B</text>
<text x="405.5" y="213">C</text>
<text x="452.5" y="213">D</text>
<text x="546.5" y="213">E</text>
<text x="593.5" y="213">B</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="230" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">MRU → LRU</text>
<text x="123.5" y="230">A</text>
<text x="170.5" y="230">BA</text>
<text x="217.5" y="230">CBA</text>
<text x="264.5" y="230">DCBA</text>
<text x="311.5" y="230">ADCB</text>
<text x="358.5" y="230">EADC</text>
<text x="405.5" y="230">BEAD</text>
<text x="452.5" y="230">FBEA</text>
<text x="499.5" y="230">AFBE</text>
<text x="546.5" y="230">CAFB</text>
<text x="593.5" y="230">GCAF</text>
<text x="640.5" y="230">AGCF</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="245" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="255">filled on a miss</text>
<rect x="136" y="245" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="255">hit</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> The hardware must remember the recency order of the N lines in each set and rewrite it on every access. There are three ways to store the order, from fewest bits to simplest logic.</p>
<p><strong>The minimum: log<sub>2</sub>(N!) bits.</strong> N lines can be ordered in N! ways: N choices for the MRU position, N − 1 for the next, and so on down to 1. Telling N! states apart takes at least log<sub>2</sub>(N!) bits, rounded up. Since the log of a product is the sum of the logs, log<sub>2</sub>(N!) = log<sub>2</sub>1 + log<sub>2</sub>2 + … + log<sub>2</sub>N:</p>
<ul>
<li><strong>4 ways:</strong> 4! = 24 orders, log<sub>2</sub>24 ≈ 4.58, so <strong>5 bits</strong>.</li>
<li><strong>8 ways:</strong> 8! = 40,320 orders, 0 + 1 + 1.58 + 2 + 2.32 + 2.58 + 2.81 + 3 ≈ 15.3, so <strong>16 bits</strong>.</li>
<li><strong>16 ways:</strong> 16! ≈ 2.09 × 10<sup>13</sup> orders, log<sub>2</sub> ≈ 44.25, so <strong>45 bits</strong>.</li>
</ul>
<p>This is a lower bound, not a circuit. Turning a permutation number into "which way is LRU" and back after every access takes a large table or multi-step arithmetic, so no cache stores the order this way.</p>
<p><strong>Age counters: N × log<sub>2</sub>(N) bits.</strong> Each line keeps its position as a log<sub>2</sub>(N)-bit age: 0 for MRU, N − 1 for LRU. On an access to a line with age a, every line with an age below a adds 1, and the accessed line becomes 0. The victim is the line with age N − 1. For 8 ways that is 8 × 3 = 24 bits per set, plus a comparator per line on every access.</p>
<p><strong>The N × N matrix: N(N − 1)/2 bits.</strong> Keep one bit for every pair of ways recording which of the two was used more recently. Picture an N × N bit matrix M where M[i][j] = 1 means way i was used more recently than way j:</p>
<ul>
<li><strong>On an access to way i:</strong> set row i to all 1s (i is now newer than every other way), then clear column i (no way is newer than i). That also leaves M[i][i] = 0.</li>
<li><strong>Finding the victim:</strong> the LRU way is the one whose row is all 0s: it is newer than nobody. The number of 1s in a row is that way's recency rank, N − 1 for the MRU way and 0 for the LRU way.</li>
</ul>
<p>Why N(N − 1)/2 bits and not N²: the N diagonal bits M[i][i] say nothing, and for i ≠ j exactly one of M[i][j] and M[j][i] is 1, so M[j][i] is always the complement of M[i][j]. Only the bits above the diagonal are stored: (N² − N) / 2 = N(N − 1)/2. That is one bit per pair of ways, the number of ways to choose 2 of N. For 8 ways: (64 − 8) / 2 = <strong>28 bits</strong>. For 4 ways: 6. For 16 ways: 120.</p>
<p>The grid below shows this for 4 ways. Each pair of ways has two cells, one on each side of the diagonal, holding the same fact:</p>
<div class="tri-fig"><div class="tri" role="img" aria-label="4 by 4 LRU matrix: diagonal cells are always 0, the 6 cells above the diagonal are stored bits, and each cell below the diagonal is the complement of its mirror above"><span class="h"></span><span class="h">0</span><span class="h">1</span><span class="h">2</span><span class="h">3</span><span class="h">0</span><span class="d">0</span><span class="s">m<sub>01</sub></span><span class="s">m<sub>02</sub></span><span class="s">m<sub>03</sub></span><span class="h">1</span><span class="c"><i>m<sub>01</sub></i></span><span class="d">0</span><span class="s">m<sub>12</sub></span><span class="s">m<sub>13</sub></span><span class="h">2</span><span class="c"><i>m<sub>02</sub></i></span><span class="c"><i>m<sub>12</sub></i></span><span class="d">0</span><span class="s">m<sub>23</sub></span><span class="h">3</span><span class="c"><i>m<sub>03</sub></i></span><span class="c"><i>m<sub>13</sub></i></span><span class="c"><i>m<sub>23</sub></i></span><span class="d">0</span></div><ul class="tri-key">
<li><span class="sw s"></span><strong>6 stored bits</strong> above the diagonal, one per pair of ways: N(N − 1)/2</li>
<li><span class="sw c"></span><strong>6 derived bits</strong> below it, each the complement (the overline) of its mirror, so an inverter replaces a storage cell</li>
<li><span class="sw d"></span><strong>4 diagonal bits</strong>, always 0 since a way is never newer than itself, so nothing is stored</li>
<li>16 cells − 4 diagonal = 12, and half of those are copies: 12 / 2 = 6</li>
</ul></div>
<p><strong>Example.</strong> The accesses A, B, C in an empty 4-way set. Rows are ways labeled with the line they hold, columns are the ways compared against, and the 1s column is the recency rank. Bold bits are the ones the access wrote. Empty ways fill first, in way order.</p>
<div class="mx-steps">
<p><strong>Cycle 0: A</strong> misses and fills empty way 0. Row 0 becomes 1s and column 0 0s. Order, MRU first: A.</p>
<div class="math">\\[ \\begin{array}{c|cccc|c} & 0 & 1 & 2 & 3 & \\text{1s} \\\\ \\hline \\text{0 (A)} & \\cdot & \\mathbf{1} & \\mathbf{1} & \\mathbf{1} & 3 \\\\ \\text{1 (–)} & \\mathbf{0} & \\cdot & 0 & 0 & 0 \\\\ \\text{2 (–)} & \\mathbf{0} & 0 & \\cdot & 0 & 0 \\\\ \\text{3 (–)} & \\mathbf{0} & 0 & 0 & \\cdot & 0 \\end{array} \\]</div>
<p><strong>Cycle 1: B</strong> misses and fills empty way 1. Row 1 becomes 1s and column 1 0s. Order, MRU first: B A.</p>
<div class="math">\\[ \\begin{array}{c|cccc|c} & 0 & 1 & 2 & 3 & \\text{1s} \\\\ \\hline \\text{0 (A)} & \\cdot & \\mathbf{0} & 1 & 1 & 2 \\\\ \\text{1 (B)} & \\mathbf{1} & \\cdot & \\mathbf{1} & \\mathbf{1} & 3 \\\\ \\text{2 (–)} & 0 & \\mathbf{0} & \\cdot & 0 & 0 \\\\ \\text{3 (–)} & 0 & \\mathbf{0} & 0 & \\cdot & 0 \\end{array} \\]</div>
<p><strong>Cycle 2: C</strong> misses and fills empty way 2. Row 2 becomes 1s and column 2 0s. Order, MRU first: C B A.</p>
<div class="math">\\[ \\begin{array}{c|cccc|c} & 0 & 1 & 2 & 3 & \\text{1s} \\\\ \\hline \\text{0 (A)} & \\cdot & 0 & \\mathbf{0} & 1 & 1 \\\\ \\text{1 (B)} & 1 & \\cdot & \\mathbf{0} & 1 & 2 \\\\ \\text{2 (C)} & \\mathbf{1} & \\mathbf{1} & \\cdot & \\mathbf{1} & 3 \\\\ \\text{3 (–)} & 0 & 0 & \\mathbf{0} & \\cdot & 0 \\end{array} \\]</div>
</div>
<p>After cycle 2, way 3 is still empty and its row is all 0s, so the next miss fills it. Among the valid lines, A has the fewest 1s, so it is the LRU line and would be the victim once the set is full. The NOR over each row finds the all-0 row in one step, without sorting anything.</p>
<p>The 6 stored bits at that point are the upper triangle: M[0][1], M[0][2], M[0][3], M[1][2], M[1][3], M[2][3] = 0, 0, 1, 0, 1, 1. In hardware, victim selection is one (N − 1)-input NOR per way over its row (reading the complement of the stored bit for entries below the diagonal), and an update writes the N − 1 bits that involve the accessed way. Both take one cycle. What limits it is the quadratic growth, 120 bits per set at 16 ways against 15 for tree PLRU, and the read-modify-write of the set's state on every hit, which needs its own port so it doesn't block the next lookup. That cost is why true LRU is rare above 4 to 8 ways.</p>
<h4>Where True LRU Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Code with strong temporal locality: a line is reused soon after its last use, with fewer than N other lines touched in its set in between</li><li>Working sets that fit in the cache</li><li>Tiled loops, whose reuse is short-range</li></ul></td><td><ul><li>548.exchange2_r</li><li>508.namd_r</li><li>DGEMM with cache-sized tiles</li><li>525.x264_r's motion search over a reference window</li></ul></td></tr></table></div>
<h4>Where True LRU Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Cyclic access over k + 1 lines in a k-way set: each line is evicted just before its reuse, so every access misses (the LRU trace under OPT above)</li><li>Scans of single-use lines: each enters at MRU and must travel all N positions, evicting N useful lines on the way</li><li>A streaming thread sharing an LLC with a reuse-heavy one</li></ul></td><td><ul><li>429.mcf (SPEC CPU2006) at the LLC, where the DIP and RRIP papers report large miss reductions over LRU</li><li>519.lbm_r sharing an LLC with 520.omnetpp_r</li><li>Database table scans that flush hot index pages</li></ul></td></tr></table></div>

<h3 id="sec-plru">Tree Pseudo-LRU (PLRU)</h3>
<p><strong>Motivation.</strong> It gets most of LRU's benefit with N − 1 bits per set (7 for 8 ways, 15 for 16 ways), and a hit updates only the log<sub>2</sub>(N) bits on one path. It is the usual choice for 4- to 16-way L1 and L2 caches. The PowerPC 7450's L1 caches use it, and reverse-engineering studies report it in Intel core caches.</p>
<p><strong>How it works.</strong> A binary tree sits over the ways. Each internal bit points toward the half that should be evicted from next: 0 for the left half, 1 for the right. On any access, every bit on the path to that way is set to point away from it. To find a victim, start at the root and follow the bits down.</p>
<p><strong>Example.</strong> On the same accesses as the LRU trace, just before cycle 5, the last accesses were A (way 0, at cycle 4), D (way 3), C (way 2), and B (way 1). True LRU would evict B. The tree only records that the right pair is older than the left pair, and that D is newer than C within it, so it picks C:</p>
<div class="tbl"><svg viewBox="0 0 680 256" role="img" aria-label="A tree pseudo-LRU for 4 ways, with 3 bits. The root bit b0 is 1, pointing to the right half, ways 2 and 3. Bit b1, over ways 0 and 1, is 1. Bit b2, over ways 2 and 3, is 0, pointing to way 2. Following the bits from the root reaches way 2, holding C, so C is the victim. True LRU would evict B in way 1, because the recency order from MRU to LRU is A, D, C, B." style="width:100%;min-width:520px;max-width:680px;display:block;font-family:var(--sans)">
<path d="M340,58 L200,90" style="fill:none;stroke:var(--rule);stroke-width:1.5"/><text x="260" y="70" style="fill:var(--muted);font-size:11px" text-anchor="middle">0</text>
<path d="M340,58 L480,90" style="fill:none;stroke:var(--trace);stroke-width:3"/><text x="420" y="70" style="fill:var(--muted);font-size:11px" text-anchor="middle">1</text>
<path d="M200,126 L130,166" style="fill:none;stroke:var(--rule);stroke-width:1.5"/><text x="155" y="142" style="fill:var(--muted);font-size:11px" text-anchor="middle">0</text>
<path d="M200,126 L270,166" style="fill:none;stroke:var(--rule);stroke-width:1.5"/><text x="245" y="142" style="fill:var(--muted);font-size:11px" text-anchor="middle">1</text>
<path d="M480,126 L410,166" style="fill:none;stroke:var(--trace);stroke-width:3"/><text x="435" y="142" style="fill:var(--muted);font-size:11px" text-anchor="middle">0</text>
<path d="M480,126 L550,166" style="fill:none;stroke:var(--rule);stroke-width:1.5"/><text x="525" y="142" style="fill:var(--muted);font-size:11px" text-anchor="middle">1</text>
<circle cx="340" cy="40" r="18" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/><text x="340" y="44" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">b0=1</text>
<circle cx="200" cy="108" r="18" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/><text x="200" y="112" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">b1=1</text>
<circle cx="480" cy="108" r="18" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/><text x="480" y="112" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">b2=0</text>
<rect x="96" y="166" width="68" height="34" rx="4" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/>
<text x="130" y="181" text-anchor="middle" style="fill:var(--ink);font-size:13px;font-weight:600">A</text><text x="130" y="195" text-anchor="middle" style="fill:var(--muted);font-size:10px">way 0</text>
<rect x="236" y="166" width="68" height="34" rx="4" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/>
<text x="270" y="181" text-anchor="middle" style="fill:var(--ink);font-size:13px;font-weight:600">B</text><text x="270" y="195" text-anchor="middle" style="fill:var(--muted);font-size:10px">way 1</text>
<rect x="376" y="166" width="68" height="34" rx="4" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<text x="410" y="181" text-anchor="middle" style="fill:var(--ink);font-size:13px;font-weight:600">C</text><text x="410" y="195" text-anchor="middle" style="fill:var(--muted);font-size:10px">way 2</text>
<rect x="516" y="166" width="68" height="34" rx="4" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/>
<text x="550" y="181" text-anchor="middle" style="fill:var(--ink);font-size:13px;font-weight:600">D</text><text x="550" y="195" text-anchor="middle" style="fill:var(--muted);font-size:10px">way 3</text>
<text x="410" y="220" text-anchor="middle" style="fill:var(--trace);font-size:11px;font-weight:600">PLRU victim</text>
<text x="270" y="220" text-anchor="middle" style="fill:var(--muted);font-size:11px">true LRU victim</text>
<text x="0" y="16" style="fill:var(--ink);font-size:13px;font-weight:600">Bits just before cycle 5 of the trace below</text>
<text x="340" y="244" text-anchor="middle" style="fill:var(--muted);font-size:11px">Each bit points toward the half to evict from. True recency, MRU to LRU, is A D C B.</text>
</svg></div>
<div class="tbl"><svg viewBox="0 0 680 263" role="img" aria-label="Tree pseudo-LRU on the same sequence A B C D A E B F A C G A. At cycle 5, E evicts C in way 2 while true LRU would have evicted B. B then hits at cycle 6. 4 of 12 hits, one more than true LRU on this sequence." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">Tree PLRU: 4 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">A</text>
<text x="358.5" y="51">E</text>
<text x="405.5" y="51">B</text>
<text x="452.5" y="51">F</text>
<text x="499.5" y="51">A</text>
<text x="546.5" y="51">C</text>
<text x="593.5" y="51">G</text>
<text x="640.5" y="51">A</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="123.5" y="79">A</text><text x="170.5" y="79">A</text><text x="217.5" y="79">A</text><text x="264.5" y="79">A</text><text x="311.5" y="79">A</text><text x="358.5" y="79">A</text><text x="405.5" y="79">A</text><text x="452.5" y="79">A</text><text x="499.5" y="79">A</text><text x="546.5" y="79">A</text><text x="593.5" y="79">A</text><text x="640.5" y="79">A</text><text x="170.5" y="109">B</text><text x="217.5" y="109">B</text><text x="264.5" y="109">B</text><text x="311.5" y="109">B</text><text x="358.5" y="109">B</text><text x="405.5" y="109">B</text><text x="452.5" y="109">B</text><text x="499.5" y="109">B</text><text x="546.5" y="109">B</text><text x="593.5" y="109">G</text><text x="640.5" y="109">G</text><text x="217.5" y="139">C</text><text x="264.5" y="139">C</text><text x="311.5" y="139">C</text><text x="358.5" y="139">E</text><text x="405.5" y="139">E</text><text x="452.5" y="139">E</text><text x="499.5" y="139">E</text><text x="546.5" y="139">C</text><text x="593.5" y="139">C</text><text x="640.5" y="139">C</text><text x="264.5" y="169">D</text><text x="311.5" y="169">D</text><text x="358.5" y="169">D</text><text x="405.5" y="169">D</text><text x="452.5" y="169">F</text><text x="499.5" y="169">F</text><text x="546.5" y="169">F</text><text x="593.5" y="169">F</text><text x="640.5" y="169">F</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="452.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="358.5" y="213">C</text>
<text x="452.5" y="213">D</text>
<text x="546.5" y="213">E</text>
<text x="593.5" y="213">B</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="230" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">bits b0 b1 b2</text>
<text x="123.5" y="230">110</text>
<text x="170.5" y="230">100</text>
<text x="217.5" y="230">001</text>
<text x="264.5" y="230">000</text>
<text x="311.5" y="230">110</text>
<text x="358.5" y="230">011</text>
<text x="405.5" y="230">101</text>
<text x="452.5" y="230">000</text>
<text x="499.5" y="230">110</text>
<text x="546.5" y="230">011</text>
<text x="593.5" y="230">101</text>
<text x="640.5" y="230">111</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="245" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="255">filled on a miss</text>
<rect x="136" y="245" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="255">hit</text>
</g>
</svg></div>
<p>Here the approximation happens to help: B is used at cycle 6 and hits, so PLRU gets 4 hits to LRU's 3. Over full benchmarks the two are usually within a few percent of each other in miss rate.</p>

<p><strong>Implementation.</strong> The N − 1 tree bits are stored in heap order: b0 is the root, and node k's children are nodes 2k + 1 and 2k + 2. For 8 ways, write the way number in binary as w2 w1 w0:</p>
<ul>
<li><strong>Update on an access to way w:</strong> b0 ← NOT w2, then b[1 + w2] ← NOT w1, then b[3 + 2·w2 + w1] ← NOT w0. Each bit on the path now points away from w. An access to way 5 (binary 101) writes b0 = 0, b2 = 1, and b5 = 0.</li>
<li><strong>Victim:</strong> read the path the same way: v2 = b0, v1 = b[1 + v2], v0 = b[3 + 2·v2 + v1]. The victim is way v2 v1 v0, a chain of three 2:1 multiplexers.</li>
</ul>
<p>An update writes only the log<sub>2</sub>(N) bits on one path, done as a masked write of the whole N − 1-bit vector. The MRU line is never chosen, because every bit on its path points away from it, but the victim can be fairly recent, as the example above shows.</p>
<h4>Where Tree PLRU Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>The same temporal locality LRU suits, in 4- to 16-way L1 and L2 caches</li><li>Hit-heavy traffic, where every hit updates the tree and the update must be cheap and fast</li></ul></td><td><ul><li>Most SPEC CPU2017 integer benchmarks at L1 and L2, such as 502.gcc_r and 523.xalancbmk_r</li><li>548.exchange2_r</li><li>Intel and PowerPC L1 caches running general code</li></ul></td></tr></table></div>
<h4>Where Tree PLRU Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Everything that defeats LRU: cyclic loops larger than the set and scans</li><li>Access orders where the coarse tree history points at a recently used line</li></ul></td><td><ul><li>429.mcf (SPEC CPU2006) at the LLC</li><li>519.lbm_r streaming through a shared LLC</li><li>Iterative solvers over data 1.5 times the cache</li></ul></td></tr></table></div>

<h3 id="sec-nru">Not Recently Used (NRU)</h3>
<p><strong>Motivation.</strong> It is even cheaper than tree PLRU: one bit per line, and a hit sets only its own line's bit, with no shared tree to update. Sun's UltraSPARC T2 used it in its L2. It is also the one-bit special case of RRIP (below).</p>
<p><strong>How it works.</strong> Each line has a used bit U, set to 1 on a fill or a hit. The victim is the first line, searching from way 0, with U = 0. If every bit is 1, clear them all and search again, which picks way 0.</p>
<p><strong>Example.</strong> At cycle 5 every line has U = 1, so all bits are cleared and way 0 is evicted. That is A, which was used one access earlier. After a clear, NRU can't tell old lines from new ones:</p>
<div class="tbl"><svg viewBox="0 0 680 246" role="img" aria-label="NRU on the sequence A B C D A E B F A C G A. Each line's used bit is set on access. At cycle 5 every bit is 1, so all are cleared and the first way, holding A, is evicted even though A was just used. 3 of 12 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">NRU: 3 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">A</text>
<text x="358.5" y="51">E</text>
<text x="405.5" y="51">B</text>
<text x="452.5" y="51">F</text>
<text x="499.5" y="51">A</text>
<text x="546.5" y="51">C</text>
<text x="593.5" y="51">G</text>
<text x="640.5" y="51">A</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="117.48" y="79">A</text><text x="164.48" y="79">A</text><text x="211.48" y="79">A</text><text x="258.48" y="79">A</text><text x="305.48" y="79">A</text><text x="352.48" y="79">E</text><text x="399.48" y="79">E</text><text x="446.48" y="79">E</text><text x="493.48" y="79">E</text><text x="540.48" y="79">C</text><text x="587.48" y="79">C</text><text x="634.48" y="79">C</text><text x="164.48" y="109">B</text><text x="211.48" y="109">B</text><text x="258.48" y="109">B</text><text x="305.48" y="109">B</text><text x="352.48" y="109">B</text><text x="399.48" y="109">B</text><text x="446.48" y="109">B</text><text x="493.48" y="109">B</text><text x="540.48" y="109">B</text><text x="587.48" y="109">G</text><text x="634.48" y="109">G</text><text x="211.48" y="139">C</text><text x="258.48" y="139">C</text><text x="305.48" y="139">C</text><text x="352.48" y="139">C</text><text x="399.48" y="139">C</text><text x="446.48" y="139">F</text><text x="493.48" y="139">F</text><text x="540.48" y="139">F</text><text x="587.48" y="139">F</text><text x="634.48" y="139">F</text><text x="258.48" y="169">D</text><text x="305.48" y="169">D</text><text x="352.48" y="169">D</text><text x="399.48" y="169">D</text><text x="446.48" y="169">D</text><text x="493.48" y="169">A</text><text x="540.48" y="169">A</text><text x="587.48" y="169">A</text><text x="634.48" y="169">A</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="141" y="80">1</text><text x="188" y="80">1</text><text x="235" y="80">1</text><text x="282" y="80">1</text><text x="329" y="80">1</text><text x="376" y="80">1</text><text x="423" y="80">1</text><text x="470" y="80">1</text><text x="517" y="80">1</text><text x="564" y="80">1</text><text x="611" y="80">1</text><text x="658" y="80">1</text><text x="188" y="110">1</text><text x="235" y="110">1</text><text x="282" y="110">1</text><text x="329" y="110">1</text><text x="376" y="110">0</text><text x="423" y="110">1</text><text x="470" y="110">1</text><text x="517" y="110">1</text><text x="564" y="110">0</text><text x="611" y="110">1</text><text x="658" y="110">1</text><text x="235" y="140">1</text><text x="282" y="140">1</text><text x="329" y="140">1</text><text x="376" y="140">0</text><text x="423" y="140">0</text><text x="470" y="140">1</text><text x="517" y="140">1</text><text x="564" y="140">0</text><text x="611" y="140">0</text><text x="658" y="140">0</text><text x="282" y="170">1</text><text x="329" y="170">1</text><text x="376" y="170">0</text><text x="423" y="170">0</text><text x="470" y="170">0</text><text x="517" y="170">1</text><text x="564" y="170">0</text><text x="611" y="170">0</text><text x="658" y="170">1</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="452.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="358.5" y="213">A</text>
<text x="452.5" y="213">C</text>
<text x="499.5" y="213">D</text>
<text x="546.5" y="213">E</text>
<text x="593.5" y="213">B</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="228" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="238">filled on a miss</text>
<rect x="136" y="228" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="238">hit</text>
<text x="194" y="238">small number = used bit U</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> One U bit per line, often stored in the tag entry. A hit sets only its own bit. The victim is found by a priority encoder over the inverted U bits (first 0 from way 0). An N-input AND detects "all ones," and the clear happens in the same cycle. Some variants keep the just-accessed line's bit set when clearing, so it is not the next victim. N bits per set: 8 for 8 ways. NRU is RRIP with a 1-bit RRPV: U = 1 is RRPV 0, U = 0 is RRPV 1.</p>
<h4>Where NRU Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Coarse reuse in the filtered traffic of large, highly associative L2s and LLCs, where a recent-or-not split is enough</li><li>Interleaved accesses from many threads on throughput cores, where every hit's update must be a single bit</li></ul></td><td><ul><li>Throughput server workloads on Sun's UltraSPARC T2 L2</li><li>LLC traffic of web and application servers</li></ul></td></tr></table></div>
<h4>Where NRU Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Hot lines in a small set that are all reused between misses: after a clear, a just-used line becomes the victim</li><li>Scans, which get no protection</li></ul></td><td><ul><li>Embedded control code on small 4-way L1 caches</li><li>PostgreSQL sequential scans next to index lookups</li></ul></td></tr></table></div>

<h3 id="sec-fifo">First In, First Out (FIFO)</h3>
<p><strong>Motivation.</strong> Hits change nothing, so there is no state to update on the most common event. Each set needs only a log<sub>2</sub>(N)-bit pointer. That suits highly associative structures and designs where hit-path power matters, and ARM calls it round-robin and offers it as a cache option on several Cortex cores.</p>
<p><strong>How it works.</strong> A pointer names the next victim. Each fill replaces the line at the pointer and advances the pointer by one way, wrapping around. The victim is the line filled longest ago, however often it has been used since. FIFO can also show Belady's anomaly: adding ways can increase misses on some traces.</p>
<p><strong>Example.</strong> A hits at cycle 4, but it was the first line in, so at cycle 5 E evicts it anyway. LRU would have kept A and evicted B:</p>
<div class="tbl"><svg viewBox="0 0 680 263" role="img" aria-label="FIFO on the sequence A B C D A E B F A C G A. The hit on A at cycle 4 changes nothing, so at cycle 5 E evicts A, the oldest line, even though it was just used. B hits at cycle 6 and A at cycle 11. 3 of 12 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">FIFO: 3 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">A</text>
<text x="358.5" y="51">E</text>
<text x="405.5" y="51">B</text>
<text x="452.5" y="51">F</text>
<text x="499.5" y="51">A</text>
<text x="546.5" y="51">C</text>
<text x="593.5" y="51">G</text>
<text x="640.5" y="51">A</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="123.5" y="79">A</text><text x="170.5" y="79">A</text><text x="217.5" y="79">A</text><text x="264.5" y="79">A</text><text x="311.5" y="79">A</text><text x="358.5" y="79">E</text><text x="405.5" y="79">E</text><text x="452.5" y="79">E</text><text x="499.5" y="79">E</text><text x="546.5" y="79">E</text><text x="593.5" y="79">G</text><text x="640.5" y="79">G</text><text x="170.5" y="109">B</text><text x="217.5" y="109">B</text><text x="264.5" y="109">B</text><text x="311.5" y="109">B</text><text x="358.5" y="109">B</text><text x="405.5" y="109">B</text><text x="452.5" y="109">F</text><text x="499.5" y="109">F</text><text x="546.5" y="109">F</text><text x="593.5" y="109">F</text><text x="640.5" y="109">F</text><text x="217.5" y="139">C</text><text x="264.5" y="139">C</text><text x="311.5" y="139">C</text><text x="358.5" y="139">C</text><text x="405.5" y="139">C</text><text x="452.5" y="139">C</text><text x="499.5" y="139">A</text><text x="546.5" y="139">A</text><text x="593.5" y="139">A</text><text x="640.5" y="139">A</text><text x="264.5" y="169">D</text><text x="311.5" y="169">D</text><text x="358.5" y="169">D</text><text x="405.5" y="169">D</text><text x="452.5" y="169">D</text><text x="499.5" y="169">D</text><text x="546.5" y="169">C</text><text x="593.5" y="169">C</text><text x="640.5" y="169">C</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="452.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="358.5" y="213">A</text>
<text x="452.5" y="213">B</text>
<text x="499.5" y="213">C</text>
<text x="546.5" y="213">D</text>
<text x="593.5" y="213">E</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="230" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">next victim</text>
<text x="123.5" y="230">way 1</text>
<text x="170.5" y="230">way 2</text>
<text x="217.5" y="230">way 3</text>
<text x="264.5" y="230">way 0</text>
<text x="311.5" y="230">way 0</text>
<text x="358.5" y="230">way 1</text>
<text x="405.5" y="230">way 1</text>
<text x="452.5" y="230">way 2</text>
<text x="499.5" y="230">way 3</text>
<text x="546.5" y="230">way 0</text>
<text x="593.5" y="230">way 1</text>
<text x="640.5" y="230">way 1</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="245" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="255">filled on a miss</text>
<rect x="136" y="245" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="255">hit</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> A log<sub>2</sub>(N)-bit pointer per set: 3 bits for 8 ways. A fill writes the line at the pointer and increments it modulo N. Hits never touch it, so the pointer is written only on misses, together with the tag, and needs no separate port. The cheapest variant shares one round-robin counter among all sets.</p>
<h4>Where FIFO Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Data with no reuse to exploit, where any policy does equally well</li><li>Hit-heavy traffic in highly associative structures, where skipping the per-hit update saves more power than a few extra misses cost</li></ul></td><td><ul><li><code>memcpy</code> and STREAM</li><li>519.lbm_r</li><li>Small embedded caches on Arm Cortex-R cores</li></ul></td></tr></table></div>
<h4>Where FIFO Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Hot lines that stay in use for a long time: the hottest line is evicted every N fills regardless of how often it hits</li><li>Some traces where adding ways adds misses (Belady's anomaly)</li></ul></td><td><ul><li>AES with T-tables encrypting a large buffer: the streaming input evicts the tables every N fills</li><li>Interpreters with a hot dispatch table next to streaming data</li></ul></td></tr></table></div>

<h3 id="sec-random">Random</h3>
<p><strong>Motivation.</strong> It needs one LFSR for the whole cache, nothing per set, and nothing on a hit. It also has no pathological pattern: a loop slightly larger than the cache gets some hits instead of LRU's none. Hennessy and Patterson show its miss rate approaching LRU's as caches grow, since the victim matters less when there are many candidates. ARM's Cortex-A8 and Cortex-A9 L1 caches use pseudo-random replacement.</p>
<p><strong>How it works.</strong> On a miss in a full set, a pseudo-random generator (usually an LFSR) picks the way. Empty ways are filled first.</p>
<p><strong>Example.</strong> The same six-line loop that gave LRU zero hits, with the LFSR producing ways 2, 0, 3, 1, 2, 0, and 1 on the seven evictions. B happens to survive long enough to hit:</p>
<div class="tbl"><svg viewBox="0 0 680 246" role="img" aria-label="Random replacement on the cyclic sequence A B C D E F A B C D E F, with the LFSR choosing ways 2, 0, 3, 1, 2, 0, and 1 on the seven misses that need a victim. B survives long enough to hit at cycle 7. 1 of 12 hits, where LRU gets 0." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">Random: 1 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">E</text>
<text x="358.5" y="51">F</text>
<text x="405.5" y="51">A</text>
<text x="452.5" y="51">B</text>
<text x="499.5" y="51">C</text>
<text x="546.5" y="51">D</text>
<text x="593.5" y="51">E</text>
<text x="640.5" y="51">F</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="431" y="92" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="123.5" y="79">A</text><text x="170.5" y="79">A</text><text x="217.5" y="79">A</text><text x="264.5" y="79">A</text><text x="311.5" y="79">A</text><text x="358.5" y="79">F</text><text x="405.5" y="79">F</text><text x="452.5" y="79">F</text><text x="499.5" y="79">F</text><text x="546.5" y="79">F</text><text x="593.5" y="79">E</text><text x="640.5" y="79">E</text><text x="170.5" y="109">B</text><text x="217.5" y="109">B</text><text x="264.5" y="109">B</text><text x="311.5" y="109">B</text><text x="358.5" y="109">B</text><text x="405.5" y="109">B</text><text x="452.5" y="109">B</text><text x="499.5" y="109">C</text><text x="546.5" y="109">C</text><text x="593.5" y="109">C</text><text x="640.5" y="109">F</text><text x="217.5" y="139">C</text><text x="264.5" y="139">C</text><text x="311.5" y="139">E</text><text x="358.5" y="139">E</text><text x="405.5" y="139">E</text><text x="452.5" y="139">E</text><text x="499.5" y="139">E</text><text x="546.5" y="139">D</text><text x="593.5" y="139">D</text><text x="640.5" y="139">D</text><text x="264.5" y="169">D</text><text x="311.5" y="169">D</text><text x="358.5" y="169">D</text><text x="405.5" y="169">A</text><text x="452.5" y="169">A</text><text x="499.5" y="169">A</text><text x="546.5" y="169">A</text><text x="593.5" y="169">A</text><text x="640.5" y="169">A</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="452.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="499.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="311.5" y="213">C</text>
<text x="358.5" y="213">A</text>
<text x="405.5" y="213">D</text>
<text x="499.5" y="213">B</text>
<text x="546.5" y="213">E</text>
<text x="593.5" y="213">F</text>
<text x="640.5" y="213">C</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="228" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="238">filled on a miss</text>
<rect x="136" y="228" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="238">hit</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> One linear-feedback shift register (LFSR) for the whole cache. A 16-bit maximal-length LFSR with the polynomial x<sup>16</sup> + x<sup>14</sup> + x<sup>13</sup> + x<sup>11</sup> + 1 steps through all 65,535 non-zero states. The low log<sub>2</sub>(N) bits name the victim, and each value of those bits appears almost equally often (for 3 bits, seven values 8,192 times per period and one 8,191 times). The register advances on every miss or every cycle. Invalid ways are filled first, chosen by a priority encoder over the valid bits. In a simulator, seed the generator so runs are reproducible.</p>
<h4>Where Random Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Cyclic loops a little larger than the cache, where it keeps some lines by chance</li><li>Reuse spread over many ways, where the choice of victim matters less</li></ul></td><td><ul><li>Iterative solvers and k-means over data just above the cache size</li><li>Phone and tablet code on Arm Cortex-A8 and Cortex-A9 L1 caches</li></ul></td></tr></table></div>
<h4>Where Random Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Small hot sets in low-associativity caches, where it can evict the hottest line</li><li>Timing-sensitive code that needs the same hits and misses on every run</li></ul></td><td><ul><li>AES T-table lookups sharing a 4-way cache with streaming input</li><li>Timing-sensitive control loops on embedded cores</li></ul></td></tr></table></div>

<h3 id="sec-lfu">Least Frequently Used (LFU)</h3>
<p><strong>Motivation.</strong> Frequency separates a line used many times from one used once, which recency alone can't do. A single-use scan line can never displace a line with a high count. Pure LFU is rare in CPU caches, but it is common in software caches, and frequency-style reuse counters appear inside hardware policies such as SHiP.</p>
<p><strong>How it works.</strong> Each line has a saturating counter, set to 1 on a fill and incremented on every hit. The victim is the line with the lowest count, with ties broken toward the lowest way. Counts must also age, for example by halving every count periodically. Otherwise a line that was hot in an old phase keeps its high count and occupies the cache forever.</p>
<p><strong>Example.</strong> A reaches a count of 4 and is never in danger. New lines all start at 1, so they keep replacing one another in way 1. B is evicted at cycle 5 and misses at cycle 6, because to LFU a line used once is a line used once:</p>
<div class="tbl"><svg viewBox="0 0 680 246" role="img" aria-label="LFU on the sequence A B C D A E B F A C G A. A's use count climbs to 4, so it is never the victim. New lines start at count 1 and keep replacing each other in way 1. 4 of 12 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">LFU: 4 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">A</text>
<text x="358.5" y="51">E</text>
<text x="405.5" y="51">B</text>
<text x="452.5" y="51">F</text>
<text x="499.5" y="51">A</text>
<text x="546.5" y="51">C</text>
<text x="593.5" y="51">G</text>
<text x="640.5" y="51">A</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="117.48" y="79">A</text><text x="164.48" y="79">A</text><text x="211.48" y="79">A</text><text x="258.48" y="79">A</text><text x="305.48" y="79">A</text><text x="352.48" y="79">A</text><text x="399.48" y="79">A</text><text x="446.48" y="79">A</text><text x="493.48" y="79">A</text><text x="540.48" y="79">A</text><text x="587.48" y="79">A</text><text x="634.48" y="79">A</text><text x="164.48" y="109">B</text><text x="211.48" y="109">B</text><text x="258.48" y="109">B</text><text x="305.48" y="109">B</text><text x="352.48" y="109">E</text><text x="399.48" y="109">B</text><text x="446.48" y="109">F</text><text x="493.48" y="109">F</text><text x="540.48" y="109">F</text><text x="587.48" y="109">G</text><text x="634.48" y="109">G</text><text x="211.48" y="139">C</text><text x="258.48" y="139">C</text><text x="305.48" y="139">C</text><text x="352.48" y="139">C</text><text x="399.48" y="139">C</text><text x="446.48" y="139">C</text><text x="493.48" y="139">C</text><text x="540.48" y="139">C</text><text x="587.48" y="139">C</text><text x="634.48" y="139">C</text><text x="258.48" y="169">D</text><text x="305.48" y="169">D</text><text x="352.48" y="169">D</text><text x="399.48" y="169">D</text><text x="446.48" y="169">D</text><text x="493.48" y="169">D</text><text x="540.48" y="169">D</text><text x="587.48" y="169">D</text><text x="634.48" y="169">D</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="141" y="80">1</text><text x="188" y="80">1</text><text x="235" y="80">1</text><text x="282" y="80">1</text><text x="329" y="80">2</text><text x="376" y="80">2</text><text x="423" y="80">2</text><text x="470" y="80">2</text><text x="517" y="80">3</text><text x="564" y="80">3</text><text x="611" y="80">3</text><text x="658" y="80">4</text><text x="188" y="110">1</text><text x="235" y="110">1</text><text x="282" y="110">1</text><text x="329" y="110">1</text><text x="376" y="110">1</text><text x="423" y="110">1</text><text x="470" y="110">1</text><text x="517" y="110">1</text><text x="564" y="110">1</text><text x="611" y="110">1</text><text x="658" y="110">1</text><text x="235" y="140">1</text><text x="282" y="140">1</text><text x="329" y="140">1</text><text x="376" y="140">1</text><text x="423" y="140">1</text><text x="470" y="140">1</text><text x="517" y="140">1</text><text x="564" y="140">2</text><text x="611" y="140">2</text><text x="658" y="140">2</text><text x="282" y="170">1</text><text x="329" y="170">1</text><text x="376" y="170">1</text><text x="423" y="170">1</text><text x="470" y="170">1</text><text x="517" y="170">1</text><text x="564" y="170">1</text><text x="611" y="170">1</text><text x="658" y="170">1</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="452.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="546.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="358.5" y="213">B</text>
<text x="405.5" y="213">E</text>
<text x="452.5" y="213">B</text>
<text x="593.5" y="213">F</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="228" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="238">filled on a miss</text>
<rect x="136" y="228" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="238">hit</text>
<text x="194" y="238">small number = use count</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> A k-bit saturating counter per line, with k between 2 and 4: 24 bits per set for 8 ways at 3 bits. Finding the minimum takes a comparator tree of N − 1 comparators in log<sub>2</sub>(N) levels, with ties going to the lower way. For aging, when any counter in a set saturates, every counter in that set shifts right by one bit, halving the counts while keeping their order.</p>
<h4>Where LFU Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Skewed (Zipf-like) popularity, where a few lines get most of the accesses</li><li>Hot data that must survive long scans of single-use data</li></ul></td><td><ul><li>Redis and memcached under Zipfian key distributions (YCSB)</li><li>Embedding-table lookups in DLRM-style recommendation models</li><li>Software caches in CDNs and databases</li></ul></td></tr></table></div>
<h4>Where LFU Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Phase changes: lines that were hot in an old phase keep high counts and stay too long</li><li>Newly hot data, which starts at 1 and needs time to outrank stale lines</li></ul></td><td><ul><li>502.gcc_r moving from one compiler pass to the next</li><li>Servers whose popular content shifts during the day</li></ul></td></tr></table></div>

<h3 id="sec-lip">LRU Insertion Policy (LIP)</h3>
<p><strong>Motivation.</strong> In last-level caches, many lines are never reused after they're filled. Under LRU each of them is inserted at MRU and must work its way down the whole stack, pushing out N other lines first. LIP (Qureshi, Jaleel, Patt, Steely, and Emer, ISCA 2007) makes a new line earn its place: it must hit before it gets any protection. It needs no state beyond LRU's.</p>
<p><strong>How it works.</strong> It is LRU with one change: a filled line is placed at the LRU end instead of the MRU end. A hit still moves a line to MRU. Lines that are never reused then replace one another in the LRU position, and the rest of the set is untouched.</p>
<p><strong>Example.</strong> The six-line loop again. E and F go in at the LRU end and evict each other in way 3, while A, B, and C stay and hit. LRU gets 0 of 12 on this sequence:</p>
<div class="tbl"><svg viewBox="0 0 680 263" role="img" aria-label="LRU insertion policy on the cyclic sequence A B C D E F A B C D E F. E and F are inserted at the LRU position and evict each other in way 3, so A, B, and C stay and hit at cycles 6, 7, and 8. 3 of 12 hits, where LRU gets 0." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">LIP: 3 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">E</text>
<text x="358.5" y="51">F</text>
<text x="405.5" y="51">A</text>
<text x="452.5" y="51">B</text>
<text x="499.5" y="51">C</text>
<text x="546.5" y="51">D</text>
<text x="593.5" y="51">E</text>
<text x="640.5" y="51">F</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="123.5" y="79">A</text><text x="170.5" y="79">A</text><text x="217.5" y="79">A</text><text x="264.5" y="79">A</text><text x="311.5" y="79">A</text><text x="358.5" y="79">A</text><text x="405.5" y="79">A</text><text x="452.5" y="79">A</text><text x="499.5" y="79">A</text><text x="546.5" y="79">A</text><text x="593.5" y="79">A</text><text x="640.5" y="79">A</text><text x="170.5" y="109">B</text><text x="217.5" y="109">B</text><text x="264.5" y="109">B</text><text x="311.5" y="109">B</text><text x="358.5" y="109">B</text><text x="405.5" y="109">B</text><text x="452.5" y="109">B</text><text x="499.5" y="109">B</text><text x="546.5" y="109">B</text><text x="593.5" y="109">B</text><text x="640.5" y="109">B</text><text x="217.5" y="139">C</text><text x="264.5" y="139">C</text><text x="311.5" y="139">C</text><text x="358.5" y="139">C</text><text x="405.5" y="139">C</text><text x="452.5" y="139">C</text><text x="499.5" y="139">C</text><text x="546.5" y="139">C</text><text x="593.5" y="139">C</text><text x="640.5" y="139">C</text><text x="264.5" y="169">D</text><text x="311.5" y="169">E</text><text x="358.5" y="169">F</text><text x="405.5" y="169">F</text><text x="452.5" y="169">F</text><text x="499.5" y="169">F</text><text x="546.5" y="169">D</text><text x="593.5" y="169">E</text><text x="640.5" y="169">F</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="452.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="499.5" y="196" style="fill:var(--accent-green)">hit</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="311.5" y="213">D</text>
<text x="358.5" y="213">E</text>
<text x="546.5" y="213">F</text>
<text x="593.5" y="213">D</text>
<text x="640.5" y="213">E</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="230" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">MRU → LRU</text>
<text x="123.5" y="230">A</text>
<text x="170.5" y="230">AB</text>
<text x="217.5" y="230">ABC</text>
<text x="264.5" y="230">ABCD</text>
<text x="311.5" y="230">ABCE</text>
<text x="358.5" y="230">ABCF</text>
<text x="405.5" y="230">ABCF</text>
<text x="452.5" y="230">BACF</text>
<text x="499.5" y="230">CBAF</text>
<text x="546.5" y="230">CBAD</text>
<text x="593.5" y="230">CBAE</text>
<text x="640.5" y="230">CBAF</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="245" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="255">filled on a miss</text>
<rect x="136" y="245" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="255">hit</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> No state beyond LRU's, only a different fill rule. With the matrix, a fill of way i clears row i and sets column i, making i older than everything, instead of the reverse. A tree-PLRU version leaves the path bits pointing at the newly filled way, so it is the next victim unless it hits first.</p>
<h4>Where LIP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Cyclic loops larger than the cache: one way churns and the rest keep part of the loop</li><li>Streams of single-use lines next to reused data</li></ul></td><td><ul><li>Iterative solvers and PageRank over data 1 to 2 times the LLC</li><li>429.mcf (SPEC CPU2006) at the LLC</li></ul></td></tr></table></div>
<h4>Where LIP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Phase changes: old lines keep their MRU positions and never age out</li><li>Recency-friendly code whose new lines are reused only after a few other misses to their set</li></ul></td><td><ul><li>Multi-phase programs such as 502.gcc_r moving between passes</li><li>Network stacks that reuse packet buffers shortly after writing them</li></ul></td></tr></table></div>

<h3 id="sec-bip">Bimodal Insertion Policy (BIP)</h3>
<p><strong>Motivation.</strong> LIP never ages its lines. When a program moves to a new working set, the old lines keep their MRU positions and the new lines fight over the single LRU slot, even if the new working set would fit. BIP adds a small chance of a normal MRU insertion, so the cache slowly turns over to the new working set while still resisting thrashing.</p>
<p><strong>How it works.</strong> On a fill, insert at MRU with a small probability ε (1/32 in the paper, from a counter or an LFSR), otherwise at the LRU end. Hits move the line to MRU as in LRU.</p>
<p><strong>Example.</strong> The set starts full of W, X, Y, and Z, which the program no longer uses. It now loops over A, B, and C, which would fit in three ways. Under LIP every new line lands in way 0 at the LRU end and is evicted by the next one, so the loop never hits. Under BIP, the coin picks MRU for B at cycle 1. That pushes stale X down to the LRU end, where the next miss evicts it, and B then hits on every trip around the loop. Later lucky insertions bring in A and C the same way:</p>
<div class="tbl"><svg viewBox="0 0 680 514" role="img" aria-label="A phase change. The set starts full of W, X, Y, and Z, which are no longer used, and the program now loops over A, B, and C, which would fit. Under LIP every new line goes into the LRU slot, way 0, and is evicted by the next new line, so the loop never hits. Under BIP, B is inserted at MRU on cycle 1 and hits at cycles 4 and 7. 0 of 9 hits for LIP, 2 of 9 for BIP." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">LIP: 0 of 9 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="124" y="34">start</text>
<text x="172" y="34">0</text>
<text x="220" y="34">1</text>
<text x="268" y="34">2</text>
<text x="316" y="34">3</text>
<text x="364" y="34">4</text>
<text x="412" y="34">5</text>
<text x="460" y="34">6</text>
<text x="508" y="34">7</text>
<text x="556" y="34">8</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="172" y="51">A</text>
<text x="220" y="51">B</text>
<text x="268" y="51">C</text>
<text x="316" y="51">A</text>
<text x="364" y="51">B</text>
<text x="412" y="51">C</text>
<text x="460" y="51">A</text>
<text x="508" y="51">B</text>
<text x="556" y="51">C</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="102" y="62" width="44" height="26" rx="3"/><rect x="102" y="92" width="44" height="26" rx="3"/><rect x="150" y="92" width="44" height="26" rx="3"/><rect x="198" y="92" width="44" height="26" rx="3"/><rect x="246" y="92" width="44" height="26" rx="3"/><rect x="294" y="92" width="44" height="26" rx="3"/><rect x="342" y="92" width="44" height="26" rx="3"/><rect x="390" y="92" width="44" height="26" rx="3"/><rect x="438" y="92" width="44" height="26" rx="3"/><rect x="486" y="92" width="44" height="26" rx="3"/><rect x="534" y="92" width="44" height="26" rx="3"/><rect x="102" y="122" width="44" height="26" rx="3"/><rect x="150" y="122" width="44" height="26" rx="3"/><rect x="198" y="122" width="44" height="26" rx="3"/><rect x="246" y="122" width="44" height="26" rx="3"/><rect x="294" y="122" width="44" height="26" rx="3"/><rect x="342" y="122" width="44" height="26" rx="3"/><rect x="390" y="122" width="44" height="26" rx="3"/><rect x="438" y="122" width="44" height="26" rx="3"/><rect x="486" y="122" width="44" height="26" rx="3"/><rect x="534" y="122" width="44" height="26" rx="3"/><rect x="102" y="152" width="44" height="26" rx="3"/><rect x="150" y="152" width="44" height="26" rx="3"/><rect x="198" y="152" width="44" height="26" rx="3"/><rect x="246" y="152" width="44" height="26" rx="3"/><rect x="294" y="152" width="44" height="26" rx="3"/><rect x="342" y="152" width="44" height="26" rx="3"/><rect x="390" y="152" width="44" height="26" rx="3"/><rect x="438" y="152" width="44" height="26" rx="3"/><rect x="486" y="152" width="44" height="26" rx="3"/><rect x="534" y="152" width="44" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="150" y="62" width="44" height="26" rx="3"/><rect x="198" y="62" width="44" height="26" rx="3"/><rect x="246" y="62" width="44" height="26" rx="3"/><rect x="294" y="62" width="44" height="26" rx="3"/><rect x="342" y="62" width="44" height="26" rx="3"/><rect x="390" y="62" width="44" height="26" rx="3"/><rect x="438" y="62" width="44" height="26" rx="3"/><rect x="486" y="62" width="44" height="26" rx="3"/><rect x="534" y="62" width="44" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="124" y="79">W</text><text x="172" y="79">A</text><text x="220" y="79">B</text><text x="268" y="79">C</text><text x="316" y="79">A</text><text x="364" y="79">B</text><text x="412" y="79">C</text><text x="460" y="79">A</text><text x="508" y="79">B</text><text x="556" y="79">C</text><text x="124" y="109">X</text><text x="172" y="109">X</text><text x="220" y="109">X</text><text x="268" y="109">X</text><text x="316" y="109">X</text><text x="364" y="109">X</text><text x="412" y="109">X</text><text x="460" y="109">X</text><text x="508" y="109">X</text><text x="556" y="109">X</text><text x="124" y="139">Y</text><text x="172" y="139">Y</text><text x="220" y="139">Y</text><text x="268" y="139">Y</text><text x="316" y="139">Y</text><text x="364" y="139">Y</text><text x="412" y="139">Y</text><text x="460" y="139">Y</text><text x="508" y="139">Y</text><text x="556" y="139">Y</text><text x="124" y="169">Z</text><text x="172" y="169">Z</text><text x="220" y="169">Z</text><text x="268" y="169">Z</text><text x="316" y="169">Z</text><text x="364" y="169">Z</text><text x="412" y="169">Z</text><text x="460" y="169">Z</text><text x="508" y="169">Z</text><text x="556" y="169">Z</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="172" y="196" style="fill:var(--accent-red)">miss</text>
<text x="220" y="196" style="fill:var(--accent-red)">miss</text>
<text x="268" y="196" style="fill:var(--accent-red)">miss</text>
<text x="316" y="196" style="fill:var(--accent-red)">miss</text>
<text x="364" y="196" style="fill:var(--accent-red)">miss</text>
<text x="412" y="196" style="fill:var(--accent-red)">miss</text>
<text x="460" y="196" style="fill:var(--accent-red)">miss</text>
<text x="508" y="196" style="fill:var(--accent-red)">miss</text>
<text x="556" y="196" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="172" y="213">W</text>
<text x="220" y="213">A</text>
<text x="268" y="213">B</text>
<text x="316" y="213">C</text>
<text x="364" y="213">A</text>
<text x="412" y="213">B</text>
<text x="460" y="213">C</text>
<text x="508" y="213">A</text>
<text x="556" y="213">B</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="230" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">MRU → LRU</text>
<text x="124" y="230">ZYXW</text>
<text x="172" y="230">ZYXA</text>
<text x="220" y="230">ZYXB</text>
<text x="268" y="230">ZYXC</text>
<text x="316" y="230">ZYXA</text>
<text x="364" y="230">ZYXB</text>
<text x="412" y="230">ZYXC</text>
<text x="460" y="230">ZYXA</text>
<text x="508" y="230">ZYXB</text>
<text x="556" y="230">ZYXC</text>
</g>
<text x="0" y="264" style="fill:var(--ink);font-size:13px;font-weight:600">BIP, with the 1-in-32 MRU insertion landing on cycle 1: 2 of 9 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="285" text-anchor="start">cycle</text>
<text x="124" y="285">start</text>
<text x="172" y="285">0</text>
<text x="220" y="285">1</text>
<text x="268" y="285">2</text>
<text x="316" y="285">3</text>
<text x="364" y="285">4</text>
<text x="412" y="285">5</text>
<text x="460" y="285">6</text>
<text x="508" y="285">7</text>
<text x="556" y="285">8</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="302" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="172" y="302">A</text>
<text x="220" y="302">B</text>
<text x="268" y="302">C</text>
<text x="316" y="302">A</text>
<text x="364" y="302">B</text>
<text x="412" y="302">C</text>
<text x="460" y="302">A</text>
<text x="508" y="302">B</text>
<text x="556" y="302">C</text>
</g>
<text x="0" y="330" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="360" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="390" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="420" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="102" y="313" width="44" height="26" rx="3"/><rect x="246" y="313" width="44" height="26" rx="3"/><rect x="294" y="313" width="44" height="26" rx="3"/><rect x="390" y="313" width="44" height="26" rx="3"/><rect x="438" y="313" width="44" height="26" rx="3"/><rect x="534" y="313" width="44" height="26" rx="3"/><rect x="102" y="343" width="44" height="26" rx="3"/><rect x="150" y="343" width="44" height="26" rx="3"/><rect x="198" y="343" width="44" height="26" rx="3"/><rect x="342" y="343" width="44" height="26" rx="3"/><rect x="486" y="343" width="44" height="26" rx="3"/><rect x="102" y="373" width="44" height="26" rx="3"/><rect x="150" y="373" width="44" height="26" rx="3"/><rect x="198" y="373" width="44" height="26" rx="3"/><rect x="246" y="373" width="44" height="26" rx="3"/><rect x="294" y="373" width="44" height="26" rx="3"/><rect x="342" y="373" width="44" height="26" rx="3"/><rect x="390" y="373" width="44" height="26" rx="3"/><rect x="438" y="373" width="44" height="26" rx="3"/><rect x="486" y="373" width="44" height="26" rx="3"/><rect x="534" y="373" width="44" height="26" rx="3"/><rect x="102" y="403" width="44" height="26" rx="3"/><rect x="150" y="403" width="44" height="26" rx="3"/><rect x="198" y="403" width="44" height="26" rx="3"/><rect x="246" y="403" width="44" height="26" rx="3"/><rect x="294" y="403" width="44" height="26" rx="3"/><rect x="342" y="403" width="44" height="26" rx="3"/><rect x="390" y="403" width="44" height="26" rx="3"/><rect x="438" y="403" width="44" height="26" rx="3"/><rect x="486" y="403" width="44" height="26" rx="3"/><rect x="534" y="403" width="44" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="150" y="313" width="44" height="26" rx="3"/><rect x="198" y="313" width="44" height="26" rx="3"/><rect x="246" y="343" width="44" height="26" rx="3"/><rect x="294" y="343" width="44" height="26" rx="3"/><rect x="390" y="343" width="44" height="26" rx="3"/><rect x="438" y="343" width="44" height="26" rx="3"/><rect x="534" y="343" width="44" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="342" y="313" width="44" height="26" rx="3"/><rect x="486" y="313" width="44" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="124" y="330">W</text><text x="172" y="330">A</text><text x="220" y="330">B</text><text x="268" y="330">B</text><text x="316" y="330">B</text><text x="364" y="330">B</text><text x="412" y="330">B</text><text x="460" y="330">B</text><text x="508" y="330">B</text><text x="556" y="330">B</text><text x="124" y="360">X</text><text x="172" y="360">X</text><text x="220" y="360">X</text><text x="268" y="360">C</text><text x="316" y="360">A</text><text x="364" y="360">A</text><text x="412" y="360">C</text><text x="460" y="360">A</text><text x="508" y="360">A</text><text x="556" y="360">C</text><text x="124" y="390">Y</text><text x="172" y="390">Y</text><text x="220" y="390">Y</text><text x="268" y="390">Y</text><text x="316" y="390">Y</text><text x="364" y="390">Y</text><text x="412" y="390">Y</text><text x="460" y="390">Y</text><text x="508" y="390">Y</text><text x="556" y="390">Y</text><text x="124" y="420">Z</text><text x="172" y="420">Z</text><text x="220" y="420">Z</text><text x="268" y="420">Z</text><text x="316" y="420">Z</text><text x="364" y="420">Z</text><text x="412" y="420">Z</text><text x="460" y="420">Z</text><text x="508" y="420">Z</text><text x="556" y="420">Z</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="447" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="172" y="447" style="fill:var(--accent-red)">miss</text>
<text x="220" y="447" style="fill:var(--accent-red)">miss</text>
<text x="268" y="447" style="fill:var(--accent-red)">miss</text>
<text x="316" y="447" style="fill:var(--accent-red)">miss</text>
<text x="364" y="447" style="fill:var(--accent-green)">hit</text>
<text x="412" y="447" style="fill:var(--accent-red)">miss</text>
<text x="460" y="447" style="fill:var(--accent-red)">miss</text>
<text x="508" y="447" style="fill:var(--accent-green)">hit</text>
<text x="556" y="447" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="464" text-anchor="start">evicts</text>
<text x="172" y="464">W</text>
<text x="220" y="464">A</text>
<text x="268" y="464">X</text>
<text x="316" y="464">C</text>
<text x="412" y="464">A</text>
<text x="460" y="464">C</text>
<text x="556" y="464">A</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="481" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">MRU → LRU</text>
<text x="124" y="481">ZYXW</text>
<text x="172" y="481">ZYXA</text>
<text x="220" y="481">BZYX</text>
<text x="268" y="481">BZYC</text>
<text x="316" y="481">BZYA</text>
<text x="364" y="481">BZYA</text>
<text x="412" y="481">BZYC</text>
<text x="460" y="481">BZYA</text>
<text x="508" y="481">BZYA</text>
<text x="556" y="481">BZYC</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="496" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="506">filled on a miss</text>
<rect x="136" y="496" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="506">hit</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> LIP plus a source for the 1-in-32 choice: a free-running 5-bit counter that selects MRU insertion when it wraps to 0, or 5 bits of an LFSR compared with 0. That is 5 bits for the whole cache.</p>
<h4>Where BIP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Cyclic loops larger than the cache</li><li>Programs that move between thrashing working sets, where the 1-in-32 MRU insertions let a new working set in</li></ul></td><td><ul><li>Iterative solvers whose dataset changes between solves</li><li>429.mcf (SPEC CPU2006)</li></ul></td></tr></table></div>
<h4>Where BIP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>LRU-friendly code: new lines start unprotected, so some that LRU would have kept are evicted before their reuse</li><li>Small working sets that fit, where it only adds risk</li></ul></td><td><ul><li>Request-driven servers whose per-request data is reused within the request</li><li>548.exchange2_r-style hot loops in a cache under pressure from other cores</li></ul></td></tr></table></div>

<h3 id="sec-dip">Dynamic Insertion Policy (DIP)</h3>
<p><strong>Motivation.</strong> BIP loses to LRU when the working set fits, because new lines that would have been reused start out unprotected. Neither policy wins on every program, or even across the phases of one program. DIP picks between them at run time, and set dueling lets it do that with one counter instead of a second set of tags per policy.</p>
<p><strong>How it works.</strong> A few sets are leaders that always use LRU, a few always use BIP, and the rest are followers. The paper uses 32 leaders per policy and a 10-bit saturating counter, PSEL:</p>
<ul>
<li>A miss in an LRU leader increments PSEL.</li>
<li>A miss in a BIP leader decrements PSEL.</li>
<li>When a follower set fills a line, it uses BIP if PSEL's most significant bit is 1 (the LRU leaders have been missing more), and LRU otherwise.</li>
</ul>
<p>The leaders are picked by a fixed function of the set index bits, so finding them costs a little logic and no storage.</p>
<div class="tbl"><svg viewBox="0 0 680 282" role="img" aria-label="Set dueling in DIP. A 2 MB, 16-way LLC with 64-byte lines has 2048 sets. 32 sets always use LRU and 32 always use BIP, and the other 1984 are followers. A miss in an LRU leader increments a 10-bit PSEL counter and a miss in a BIP leader decrements it. Follower sets insert with BIP when the counter's most significant bit is 1, meaning the LRU leaders have been missing more, and with LRU otherwise." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="16" style="fill:var(--ink);font-size:13px;font-weight:600">A 2 MB, 16-way LLC with 64 B lines: 2048 sets, drawn as 32</text>
<rect x="68" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="83" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="102" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2"/><text x="117" y="45" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">L</text>
<rect x="136" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="151" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="170" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="185" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="204" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="219" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="238" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="253" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="272" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="287" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="306" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="321" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="340" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="355" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="374" y="30" width="30" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="389" y="45" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">B</text>
<rect x="408" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="423" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="442" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="457" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="476" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="491" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="510" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="525" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="544" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="559" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="578" y="30" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="593" y="45" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="68" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="83" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="102" y="58" width="30" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="117" y="73" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">B</text>
<rect x="136" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="151" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="170" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="185" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="204" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="219" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="238" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="253" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="272" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="287" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="306" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="321" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="340" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="355" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="374" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2"/><text x="389" y="73" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">L</text>
<rect x="408" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="423" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="442" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="457" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="476" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="491" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="510" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="525" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="544" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="559" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<rect x="578" y="58" width="30" height="22" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="593" y="73" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:400"></text>
<g style="fill:var(--muted);font-size:11px"><text x="0" y="45">sets</text></g>
<g style="font-size:11px"><rect x="68" y="96" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2"/><text x="90" y="106" style="fill:var(--muted)">L: 32 LRU leaders</text>
<rect x="230" y="96" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="252" y="106" style="fill:var(--muted)">B: 32 BIP leaders</text>
<rect x="392" y="96" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/><text x="414" y="106" style="fill:var(--muted)">1984 followers</text></g>
<rect x="250" y="148" width="180" height="44" rx="4" style="fill:var(--surface);stroke:var(--ink);stroke-width:1.5"/>
<text x="340" y="166" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">PSEL: 10-bit counter</text><text x="340" y="182" text-anchor="middle" style="fill:var(--muted);font-size:11px">0 to 1023, MSB = bit 9</text>
<defs><marker id="arrDuel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<g style="fill:none;stroke:var(--muted);stroke-width:1.5"><path d="M118,116 V170 H246" marker-end="url(#arrDuel)"/><path d="M562,116 V170 H434" marker-end="url(#arrDuel)"/><path d="M340,192 V226" marker-end="url(#arrDuel)"/></g>
<text x="0" y="140" style="fill:var(--ink);font-size:11px">LRU leader miss:</text><text x="0" y="155" style="fill:var(--ink);font-size:11px">PSEL + 1</text>
<text x="680" y="140" text-anchor="end" style="fill:var(--ink);font-size:11px">BIP leader miss:</text><text x="680" y="155" text-anchor="end" style="fill:var(--ink);font-size:11px">PSEL − 1</text>
<rect x="170" y="230" width="340" height="44" rx="4" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5"/>
<text x="340" y="248" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">followers read the MSB on each fill</text><text x="340" y="264" text-anchor="middle" style="fill:var(--muted);font-size:11px">MSB 1 (LRU leaders miss more): insert with BIP, MSB 0: LRU</text>
</svg></div>
<p><strong>Example.</strong> PSEL starts at 512. Over a stretch of a streaming phase, the LRU leaders miss 2,400 times and the BIP leaders 1,900 times. PSEL climbs by the net 500 to 1012, below the 1023 ceiling, so its MSB is 1 and all 1984 followers insert with BIP. When the program returns to a loop that fits, the BIP leaders start missing more, PSEL falls back below 512, and the followers switch to LRU.</p>

<p><strong>Implementation.</strong> Choosing leaders takes a few gates. The paper's "complement-select" scheme compares two fields of the set index. For 2048 sets (index bits 10 to 0):</p>
<ul>
<li><strong>LRU leader:</strong> index[10:6] = index[4:0] and index[5] = 0.</li>
<li><strong>BIP leader:</strong> index[10:6] = NOT index[4:0] and index[5] = 0.</li>
</ul>
<p>Each rule matches exactly one set in each group of 64 consecutive sets, 32 sets in all, and no set matches both. PSEL is one 10-bit saturating up/down counter for the cache. In a shared LLC, thread-aware DIP (TADIP) keeps one PSEL per thread, so one thrashing program doesn't switch every core's followers to BIP.</p>
<h4>Where DIP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Programs that alternate between LRU-friendly and thrashing phases</li><li>Code whose best policy isn't known at design time</li></ul></td><td><ul><li>art and mcf from SPEC CPU2000, the DIP paper's largest gains</li><li>Iterative solvers that alternate between a fitting setup phase and an oversized sweep</li></ul></td></tr></table></div>
<h4>Where DIP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Programs with opposite behavior interleaved in a shared LLC, where a single PSEL lets one program set everyone's policy</li><li>Programs whose sets behave differently, so the leader sets misrepresent the followers</li></ul></td><td><ul><li>519.lbm_r sharing an LLC with 520.omnetpp_r under one PSEL</li><li>Workloads with a few hot sets, such as lock-heavy server code</li></ul></td></tr></table></div>

<h3 id="sec-srrip">Static Re-Reference Interval Prediction (SRRIP)</h3>
<p><strong>Motivation.</strong> An LRU position is really a prediction of when a line will be used again: MRU means "soon" and LRU means "far off." LRU predicts "soon" for every new line, which is wrong for scans. RRIP (Jaleel, Theobald, Steely, and Emer, ISCA 2010) stores the prediction directly in a small counter per line and gives new lines a "long" prediction, between soon and far off. A new line must be reused to become safe, so a scan can't flush lines that have shown reuse. It costs 2 bits per line.</p>
<p><strong>How it works.</strong> Each line has a 2-bit re-reference prediction value (RRPV): 0 means near-immediate reuse, 3 means distant.</p>
<ul>
<li><strong>Insertion:</strong> RRPV 2.</li>
<li><strong>Hit:</strong> RRPV 0.</li>
<li><strong>Eviction:</strong> the first line from way 0 with RRPV 3. If there is none, add 1 to every RRPV in the set and search again.</li>
</ul>
<p><strong>Example.</strong> A and B are hot, then a four-line scan passes through. At cycle 6 no line has RRPV 3, so every RRPV goes up by one: A and B to 1, C and D to 3, and C is evicted. The scan lines keep evicting each other, and A and B survive:</p>
<div class="tbl"><svg viewBox="0 0 680 497" role="img" aria-label="A scan. Hot lines A and B are used twice, then the scan C D E F passes through, then A and B are used again. LRU lets the scan evict A and B, so they miss at cycles 8 and 9: 2 of 10 hits. SRRIP inserts the scan lines at RRPV 2 while A and B sit at 0, so the scan lines evict each other and A and B hit at the end: 4 of 10 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">LRU: 2 of 10 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="124" y="34">0</text>
<text x="172" y="34">1</text>
<text x="220" y="34">2</text>
<text x="268" y="34">3</text>
<text x="316" y="34">4</text>
<text x="364" y="34">5</text>
<text x="412" y="34">6</text>
<text x="460" y="34">7</text>
<text x="508" y="34">8</text>
<text x="556" y="34">9</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="124" y="51">A</text>
<text x="172" y="51">B</text>
<text x="220" y="51">A</text>
<text x="268" y="51">B</text>
<text x="316" y="51">C</text>
<text x="364" y="51">D</text>
<text x="412" y="51">E</text>
<text x="460" y="51">F</text>
<text x="508" y="51">A</text>
<text x="556" y="51">B</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="44" height="26" rx="3"/><rect x="102" y="122" width="44" height="26" rx="3"/><rect x="150" y="122" width="44" height="26" rx="3"/><rect x="198" y="122" width="44" height="26" rx="3"/><rect x="246" y="122" width="44" height="26" rx="3"/><rect x="102" y="152" width="44" height="26" rx="3"/><rect x="150" y="152" width="44" height="26" rx="3"/><rect x="198" y="152" width="44" height="26" rx="3"/><rect x="246" y="152" width="44" height="26" rx="3"/><rect x="294" y="152" width="44" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="150" y="62" width="44" height="26" rx="3"/><rect x="246" y="62" width="44" height="26" rx="3"/><rect x="294" y="62" width="44" height="26" rx="3"/><rect x="342" y="62" width="44" height="26" rx="3"/><rect x="438" y="62" width="44" height="26" rx="3"/><rect x="486" y="62" width="44" height="26" rx="3"/><rect x="534" y="62" width="44" height="26" rx="3"/><rect x="198" y="92" width="44" height="26" rx="3"/><rect x="294" y="92" width="44" height="26" rx="3"/><rect x="342" y="92" width="44" height="26" rx="3"/><rect x="390" y="92" width="44" height="26" rx="3"/><rect x="486" y="92" width="44" height="26" rx="3"/><rect x="534" y="92" width="44" height="26" rx="3"/><rect x="342" y="122" width="44" height="26" rx="3"/><rect x="390" y="122" width="44" height="26" rx="3"/><rect x="438" y="122" width="44" height="26" rx="3"/><rect x="534" y="122" width="44" height="26" rx="3"/><rect x="390" y="152" width="44" height="26" rx="3"/><rect x="438" y="152" width="44" height="26" rx="3"/><rect x="486" y="152" width="44" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="44" height="26" rx="3"/><rect x="390" y="62" width="44" height="26" rx="3"/><rect x="150" y="92" width="44" height="26" rx="3"/><rect x="438" y="92" width="44" height="26" rx="3"/><rect x="294" y="122" width="44" height="26" rx="3"/><rect x="486" y="122" width="44" height="26" rx="3"/><rect x="342" y="152" width="44" height="26" rx="3"/><rect x="534" y="152" width="44" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="198" y="62" width="44" height="26" rx="3"/><rect x="246" y="92" width="44" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="124" y="79">A</text><text x="172" y="79">A</text><text x="220" y="79">A</text><text x="268" y="79">A</text><text x="316" y="79">A</text><text x="364" y="79">A</text><text x="412" y="79">E</text><text x="460" y="79">E</text><text x="508" y="79">E</text><text x="556" y="79">E</text><text x="172" y="109">B</text><text x="220" y="109">B</text><text x="268" y="109">B</text><text x="316" y="109">B</text><text x="364" y="109">B</text><text x="412" y="109">B</text><text x="460" y="109">F</text><text x="508" y="109">F</text><text x="556" y="109">F</text><text x="316" y="139">C</text><text x="364" y="139">C</text><text x="412" y="139">C</text><text x="460" y="139">C</text><text x="508" y="139">A</text><text x="556" y="139">A</text><text x="364" y="169">D</text><text x="412" y="169">D</text><text x="460" y="169">D</text><text x="508" y="169">D</text><text x="556" y="169">B</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="124" y="196" style="fill:var(--accent-red)">miss</text>
<text x="172" y="196" style="fill:var(--accent-red)">miss</text>
<text x="220" y="196" style="fill:var(--accent-green)">hit</text>
<text x="268" y="196" style="fill:var(--accent-green)">hit</text>
<text x="316" y="196" style="fill:var(--accent-red)">miss</text>
<text x="364" y="196" style="fill:var(--accent-red)">miss</text>
<text x="412" y="196" style="fill:var(--accent-red)">miss</text>
<text x="460" y="196" style="fill:var(--accent-red)">miss</text>
<text x="508" y="196" style="fill:var(--accent-red)">miss</text>
<text x="556" y="196" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="412" y="213">A</text>
<text x="460" y="213">B</text>
<text x="508" y="213">C</text>
<text x="556" y="213">D</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="230" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">MRU → LRU</text>
<text x="124" y="230">A</text>
<text x="172" y="230">BA</text>
<text x="220" y="230">AB</text>
<text x="268" y="230">BA</text>
<text x="316" y="230">CBA</text>
<text x="364" y="230">DCBA</text>
<text x="412" y="230">EDCB</text>
<text x="460" y="230">FEDC</text>
<text x="508" y="230">AFED</text>
<text x="556" y="230">BAFE</text>
</g>
<text x="0" y="264" style="fill:var(--ink);font-size:13px;font-weight:600">SRRIP: 4 of 10 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="285" text-anchor="start">cycle</text>
<text x="124" y="285">0</text>
<text x="172" y="285">1</text>
<text x="220" y="285">2</text>
<text x="268" y="285">3</text>
<text x="316" y="285">4</text>
<text x="364" y="285">5</text>
<text x="412" y="285">6</text>
<text x="460" y="285">7</text>
<text x="508" y="285">8</text>
<text x="556" y="285">9</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="302" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="124" y="302">A</text>
<text x="172" y="302">B</text>
<text x="220" y="302">A</text>
<text x="268" y="302">B</text>
<text x="316" y="302">C</text>
<text x="364" y="302">D</text>
<text x="412" y="302">E</text>
<text x="460" y="302">F</text>
<text x="508" y="302">A</text>
<text x="556" y="302">B</text>
</g>
<text x="0" y="330" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="360" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="390" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="420" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="343" width="44" height="26" rx="3"/><rect x="102" y="373" width="44" height="26" rx="3"/><rect x="150" y="373" width="44" height="26" rx="3"/><rect x="198" y="373" width="44" height="26" rx="3"/><rect x="246" y="373" width="44" height="26" rx="3"/><rect x="102" y="403" width="44" height="26" rx="3"/><rect x="150" y="403" width="44" height="26" rx="3"/><rect x="198" y="403" width="44" height="26" rx="3"/><rect x="246" y="403" width="44" height="26" rx="3"/><rect x="294" y="403" width="44" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="150" y="313" width="44" height="26" rx="3"/><rect x="246" y="313" width="44" height="26" rx="3"/><rect x="294" y="313" width="44" height="26" rx="3"/><rect x="342" y="313" width="44" height="26" rx="3"/><rect x="390" y="313" width="44" height="26" rx="3"/><rect x="438" y="313" width="44" height="26" rx="3"/><rect x="534" y="313" width="44" height="26" rx="3"/><rect x="198" y="343" width="44" height="26" rx="3"/><rect x="294" y="343" width="44" height="26" rx="3"/><rect x="342" y="343" width="44" height="26" rx="3"/><rect x="390" y="343" width="44" height="26" rx="3"/><rect x="438" y="343" width="44" height="26" rx="3"/><rect x="486" y="343" width="44" height="26" rx="3"/><rect x="342" y="373" width="44" height="26" rx="3"/><rect x="438" y="373" width="44" height="26" rx="3"/><rect x="486" y="373" width="44" height="26" rx="3"/><rect x="534" y="373" width="44" height="26" rx="3"/><rect x="390" y="403" width="44" height="26" rx="3"/><rect x="486" y="403" width="44" height="26" rx="3"/><rect x="534" y="403" width="44" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="313" width="44" height="26" rx="3"/><rect x="150" y="343" width="44" height="26" rx="3"/><rect x="294" y="373" width="44" height="26" rx="3"/><rect x="390" y="373" width="44" height="26" rx="3"/><rect x="342" y="403" width="44" height="26" rx="3"/><rect x="438" y="403" width="44" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="198" y="313" width="44" height="26" rx="3"/><rect x="486" y="313" width="44" height="26" rx="3"/><rect x="246" y="343" width="44" height="26" rx="3"/><rect x="534" y="343" width="44" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="117.84" y="330">A</text><text x="165.84" y="330">A</text><text x="213.84" y="330">A</text><text x="261.84" y="330">A</text><text x="309.84" y="330">A</text><text x="357.84" y="330">A</text><text x="405.84" y="330">A</text><text x="453.84" y="330">A</text><text x="501.84" y="330">A</text><text x="549.84" y="330">A</text><text x="165.84" y="360">B</text><text x="213.84" y="360">B</text><text x="261.84" y="360">B</text><text x="309.84" y="360">B</text><text x="357.84" y="360">B</text><text x="405.84" y="360">B</text><text x="453.84" y="360">B</text><text x="501.84" y="360">B</text><text x="549.84" y="360">B</text><text x="309.84" y="390">C</text><text x="357.84" y="390">C</text><text x="405.84" y="390">E</text><text x="453.84" y="390">E</text><text x="501.84" y="390">E</text><text x="549.84" y="390">E</text><text x="357.84" y="420">D</text><text x="405.84" y="420">D</text><text x="453.84" y="420">F</text><text x="501.84" y="420">F</text><text x="549.84" y="420">F</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="142" y="331">2</text><text x="190" y="331">2</text><text x="238" y="331">0</text><text x="286" y="331">0</text><text x="334" y="331">0</text><text x="382" y="331">0</text><text x="430" y="331">1</text><text x="478" y="331">1</text><text x="526" y="331">0</text><text x="574" y="331">0</text><text x="190" y="361">2</text><text x="238" y="361">2</text><text x="286" y="361">0</text><text x="334" y="361">0</text><text x="382" y="361">0</text><text x="430" y="361">1</text><text x="478" y="361">1</text><text x="526" y="361">1</text><text x="574" y="361">0</text><text x="334" y="391">2</text><text x="382" y="391">2</text><text x="430" y="391">2</text><text x="478" y="391">2</text><text x="526" y="391">2</text><text x="574" y="391">2</text><text x="382" y="421">2</text><text x="430" y="421">3</text><text x="478" y="421">2</text><text x="526" y="421">2</text><text x="574" y="421">2</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="447" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="124" y="447" style="fill:var(--accent-red)">miss</text>
<text x="172" y="447" style="fill:var(--accent-red)">miss</text>
<text x="220" y="447" style="fill:var(--accent-green)">hit</text>
<text x="268" y="447" style="fill:var(--accent-green)">hit</text>
<text x="316" y="447" style="fill:var(--accent-red)">miss</text>
<text x="364" y="447" style="fill:var(--accent-red)">miss</text>
<text x="412" y="447" style="fill:var(--accent-red)">miss</text>
<text x="460" y="447" style="fill:var(--accent-red)">miss</text>
<text x="508" y="447" style="fill:var(--accent-green)">hit</text>
<text x="556" y="447" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="464" text-anchor="start">evicts</text>
<text x="412" y="464">C</text>
<text x="460" y="464">D</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="479" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="489">filled on a miss</text>
<rect x="136" y="479" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="489">hit</text>
<text x="194" y="489">small number = RRPV</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> A 2-bit RRPV per line, 2N bits per set: 16 for 8 ways. The victim search is a priority encoder over N "RRPV = 3" signals, each the AND of a line's two bits. The loop "add 1 to every RRPV and search again" never actually loops: the hardware finds the largest RRPV m in the set and adds 3 − m to every line at once, which leaves at least one line at 3. This is exactly the textbook loop (Jaleel et al., ISCA 2010): starting from a largest RRPV m, the loop runs 3 − m times, and no line saturates early because every line is at or below m, so one add of 3 − m gives the same RRPVs. The add happens before the victim is chosen, and only when no line is already at 3. A hit writes 0 (hit priority) or, in the frequency-priority variant, subtracts 1.</p>
<h4>Hit Priority vs. Frequency Priority</h4>
<p>The two variants differ only in how much protection one hit buys. A line at RRPV r survives 3 − r aging steps, so a new line (RRPV 2) survives one. Under hit priority (HP), any hit writes 0, so one hit buys three aging steps. Under frequency priority (FP), each hit subtracts 1, so after k hits the RRPV is max(2 − k, 0): one hit buys two steps and only a second hit buys full protection. HP treats reuse as recency-friendly, like LRU's move to MRU. FP turns the RRPV into a use counter that aging decays, an LFU with aging in 2 bits.</p>
<div class="tbl"><table class="halves"><tr><th>Hit Priority</th><th>Frequency Priority</th></tr><tr><td><ul><li>Newly hot data is protected after one hit, so it adapts quickly after a phase change</li><li>The hit writes a constant 00, independent of the old value</li><li>Wins on average in Jaleel et al.'s evaluation, and is the variant DRRIP uses</li><li>Fits the LLC well: the L1 and L2 absorb short-range reuse, so a hit that reaches the LLC is strong evidence of more</li></ul></td><td><ul><li>A line reused once and then dead gets two aging steps instead of three, so it leaves sooner</li><li>Separates hot from lukewarm lines under stable, skewed popularity (Zipfian key-value lookups), where HP puts a line hit once and a line hit a hundred times both at 0</li><li>A newly hot line needs two hits before it is fully protected, and can age out in between</li><li>Needs a 2-bit saturating decrement on the hit path</li></ul></td></tr></table></div>
<p>Set dueling in DRRIP chooses the insertion policy (SRRIP or BRRIP), not the promotion rule, which is fixed at design time.</p>
<h4>Where SRRIP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Hot data plus scans: a new line must be reused before it outranks the hot set</li><li>Mixes of reused and single-use data in the same sets</li></ul></td><td><ul><li>Databases mixing index lookups with table scans</li><li>CPU inference that streams weights past hot activations</li><li>520.omnetpp_r sharing an LLC with a streaming 519.lbm_r</li></ul></td></tr></table></div>
<h4>Where SRRIP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Cyclic loops larger than the cache: every line enters at the same RRPV and none is reused in time, so it behaves like FIFO and gets zero hits</li><li>Working sets far larger than the cache with uniform reuse</li></ul></td><td><ul><li>Iterative solvers over data 1.5 times the LLC</li><li>429.mcf (SPEC CPU2006) at the LLC</li></ul></td></tr></table></div>

<h3 id="sec-brrip">Bimodal RRIP (BRRIP)</h3>
<p><strong>Motivation.</strong> SRRIP still thrashes on a loop larger than the cache. Every line goes in at the same RRPV and none is reused in time, so SRRIP behaves like FIFO. BRRIP is RRIP's version of BIP: it makes almost every new line the first to go, so the lines already in the set stay long enough to hit.</p>
<p><strong>How it works.</strong> Insert at RRPV 3 (distant) most of the time, and at RRPV 2 with a small probability (1/32). Hits and eviction work as in SRRIP. The occasional RRPV 2 insertion lets a new working set get in after a phase change.</p>
<p><strong>Example.</strong> The six-line loop under both. The 1-in-32 insertion at RRPV 2 doesn't occur in these 12 accesses. Under BRRIP, E, F, and A take turns in way 0, while B, C, and D stay and hit:</p>
<div class="tbl"><svg viewBox="0 0 680 480" role="img" aria-label="Thrashing on the cyclic sequence A B C D E F A B C D E F. SRRIP inserts every line at RRPV 2, behaves like FIFO here, and gets 0 hits. BRRIP inserts at RRPV 3, so E, F, and A take turns in way 0 while B, C, and D stay and hit at cycles 7, 8, and 9: 3 of 12 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">SRRIP: 0 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="123.5" y="34">0</text>
<text x="170.5" y="34">1</text>
<text x="217.5" y="34">2</text>
<text x="264.5" y="34">3</text>
<text x="311.5" y="34">4</text>
<text x="358.5" y="34">5</text>
<text x="405.5" y="34">6</text>
<text x="452.5" y="34">7</text>
<text x="499.5" y="34">8</text>
<text x="546.5" y="34">9</text>
<text x="593.5" y="34">10</text>
<text x="640.5" y="34">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="51">A</text>
<text x="170.5" y="51">B</text>
<text x="217.5" y="51">C</text>
<text x="264.5" y="51">D</text>
<text x="311.5" y="51">E</text>
<text x="358.5" y="51">F</text>
<text x="405.5" y="51">A</text>
<text x="452.5" y="51">B</text>
<text x="499.5" y="51">C</text>
<text x="546.5" y="51">D</text>
<text x="593.5" y="51">E</text>
<text x="640.5" y="51">F</text>
</g>
<text x="0" y="79" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="109" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="139" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="169" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="92" width="43" height="26" rx="3"/><rect x="102" y="122" width="43" height="26" rx="3"/><rect x="149" y="122" width="43" height="26" rx="3"/><rect x="102" y="152" width="43" height="26" rx="3"/><rect x="149" y="152" width="43" height="26" rx="3"/><rect x="196" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="62" width="43" height="26" rx="3"/><rect x="196" y="62" width="43" height="26" rx="3"/><rect x="243" y="62" width="43" height="26" rx="3"/><rect x="337" y="62" width="43" height="26" rx="3"/><rect x="384" y="62" width="43" height="26" rx="3"/><rect x="431" y="62" width="43" height="26" rx="3"/><rect x="525" y="62" width="43" height="26" rx="3"/><rect x="572" y="62" width="43" height="26" rx="3"/><rect x="619" y="62" width="43" height="26" rx="3"/><rect x="196" y="92" width="43" height="26" rx="3"/><rect x="243" y="92" width="43" height="26" rx="3"/><rect x="290" y="92" width="43" height="26" rx="3"/><rect x="384" y="92" width="43" height="26" rx="3"/><rect x="431" y="92" width="43" height="26" rx="3"/><rect x="478" y="92" width="43" height="26" rx="3"/><rect x="572" y="92" width="43" height="26" rx="3"/><rect x="619" y="92" width="43" height="26" rx="3"/><rect x="243" y="122" width="43" height="26" rx="3"/><rect x="290" y="122" width="43" height="26" rx="3"/><rect x="337" y="122" width="43" height="26" rx="3"/><rect x="431" y="122" width="43" height="26" rx="3"/><rect x="478" y="122" width="43" height="26" rx="3"/><rect x="525" y="122" width="43" height="26" rx="3"/><rect x="619" y="122" width="43" height="26" rx="3"/><rect x="290" y="152" width="43" height="26" rx="3"/><rect x="337" y="152" width="43" height="26" rx="3"/><rect x="384" y="152" width="43" height="26" rx="3"/><rect x="478" y="152" width="43" height="26" rx="3"/><rect x="525" y="152" width="43" height="26" rx="3"/><rect x="572" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="62" width="43" height="26" rx="3"/><rect x="290" y="62" width="43" height="26" rx="3"/><rect x="478" y="62" width="43" height="26" rx="3"/><rect x="149" y="92" width="43" height="26" rx="3"/><rect x="337" y="92" width="43" height="26" rx="3"/><rect x="525" y="92" width="43" height="26" rx="3"/><rect x="196" y="122" width="43" height="26" rx="3"/><rect x="384" y="122" width="43" height="26" rx="3"/><rect x="572" y="122" width="43" height="26" rx="3"/><rect x="243" y="152" width="43" height="26" rx="3"/><rect x="431" y="152" width="43" height="26" rx="3"/><rect x="619" y="152" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="117.48" y="79">A</text><text x="164.48" y="79">A</text><text x="211.48" y="79">A</text><text x="258.48" y="79">A</text><text x="305.48" y="79">E</text><text x="352.48" y="79">E</text><text x="399.48" y="79">E</text><text x="446.48" y="79">E</text><text x="493.48" y="79">C</text><text x="540.48" y="79">C</text><text x="587.48" y="79">C</text><text x="634.48" y="79">C</text><text x="164.48" y="109">B</text><text x="211.48" y="109">B</text><text x="258.48" y="109">B</text><text x="305.48" y="109">B</text><text x="352.48" y="109">F</text><text x="399.48" y="109">F</text><text x="446.48" y="109">F</text><text x="493.48" y="109">F</text><text x="540.48" y="109">D</text><text x="587.48" y="109">D</text><text x="634.48" y="109">D</text><text x="211.48" y="139">C</text><text x="258.48" y="139">C</text><text x="305.48" y="139">C</text><text x="352.48" y="139">C</text><text x="399.48" y="139">A</text><text x="446.48" y="139">A</text><text x="493.48" y="139">A</text><text x="540.48" y="139">A</text><text x="587.48" y="139">E</text><text x="634.48" y="139">E</text><text x="258.48" y="169">D</text><text x="305.48" y="169">D</text><text x="352.48" y="169">D</text><text x="399.48" y="169">D</text><text x="446.48" y="169">B</text><text x="493.48" y="169">B</text><text x="540.48" y="169">B</text><text x="587.48" y="169">B</text><text x="634.48" y="169">F</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="141" y="80">2</text><text x="188" y="80">2</text><text x="235" y="80">2</text><text x="282" y="80">2</text><text x="329" y="80">2</text><text x="376" y="80">2</text><text x="423" y="80">2</text><text x="470" y="80">2</text><text x="517" y="80">2</text><text x="564" y="80">2</text><text x="611" y="80">2</text><text x="658" y="80">2</text><text x="188" y="110">2</text><text x="235" y="110">2</text><text x="282" y="110">2</text><text x="329" y="110">3</text><text x="376" y="110">2</text><text x="423" y="110">2</text><text x="470" y="110">2</text><text x="517" y="110">3</text><text x="564" y="110">2</text><text x="611" y="110">2</text><text x="658" y="110">2</text><text x="235" y="140">2</text><text x="282" y="140">2</text><text x="329" y="140">3</text><text x="376" y="140">3</text><text x="423" y="140">2</text><text x="470" y="140">2</text><text x="517" y="140">3</text><text x="564" y="140">3</text><text x="611" y="140">2</text><text x="658" y="140">2</text><text x="282" y="170">2</text><text x="329" y="170">3</text><text x="376" y="170">3</text><text x="423" y="170">3</text><text x="470" y="170">2</text><text x="517" y="170">3</text><text x="564" y="170">3</text><text x="611" y="170">3</text><text x="658" y="170">2</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="196" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="358.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="452.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="499.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="546.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="593.5" y="196" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="196" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="213" text-anchor="start">evicts</text>
<text x="311.5" y="213">A</text>
<text x="358.5" y="213">B</text>
<text x="405.5" y="213">C</text>
<text x="452.5" y="213">D</text>
<text x="499.5" y="213">E</text>
<text x="546.5" y="213">F</text>
<text x="593.5" y="213">A</text>
<text x="640.5" y="213">B</text>
</g>
<text x="0" y="247" style="fill:var(--ink);font-size:13px;font-weight:600">BRRIP: 3 of 12 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="268" text-anchor="start">cycle</text>
<text x="123.5" y="268">0</text>
<text x="170.5" y="268">1</text>
<text x="217.5" y="268">2</text>
<text x="264.5" y="268">3</text>
<text x="311.5" y="268">4</text>
<text x="358.5" y="268">5</text>
<text x="405.5" y="268">6</text>
<text x="452.5" y="268">7</text>
<text x="499.5" y="268">8</text>
<text x="546.5" y="268">9</text>
<text x="593.5" y="268">10</text>
<text x="640.5" y="268">11</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="285" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="123.5" y="285">A</text>
<text x="170.5" y="285">B</text>
<text x="217.5" y="285">C</text>
<text x="264.5" y="285">D</text>
<text x="311.5" y="285">E</text>
<text x="358.5" y="285">F</text>
<text x="405.5" y="285">A</text>
<text x="452.5" y="285">B</text>
<text x="499.5" y="285">C</text>
<text x="546.5" y="285">D</text>
<text x="593.5" y="285">E</text>
<text x="640.5" y="285">F</text>
</g>
<text x="0" y="313" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="343" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="373" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="403" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="326" width="43" height="26" rx="3"/><rect x="102" y="356" width="43" height="26" rx="3"/><rect x="149" y="356" width="43" height="26" rx="3"/><rect x="102" y="386" width="43" height="26" rx="3"/><rect x="149" y="386" width="43" height="26" rx="3"/><rect x="196" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="149" y="296" width="43" height="26" rx="3"/><rect x="196" y="296" width="43" height="26" rx="3"/><rect x="243" y="296" width="43" height="26" rx="3"/><rect x="431" y="296" width="43" height="26" rx="3"/><rect x="478" y="296" width="43" height="26" rx="3"/><rect x="525" y="296" width="43" height="26" rx="3"/><rect x="196" y="326" width="43" height="26" rx="3"/><rect x="243" y="326" width="43" height="26" rx="3"/><rect x="290" y="326" width="43" height="26" rx="3"/><rect x="337" y="326" width="43" height="26" rx="3"/><rect x="384" y="326" width="43" height="26" rx="3"/><rect x="478" y="326" width="43" height="26" rx="3"/><rect x="525" y="326" width="43" height="26" rx="3"/><rect x="572" y="326" width="43" height="26" rx="3"/><rect x="619" y="326" width="43" height="26" rx="3"/><rect x="243" y="356" width="43" height="26" rx="3"/><rect x="290" y="356" width="43" height="26" rx="3"/><rect x="337" y="356" width="43" height="26" rx="3"/><rect x="384" y="356" width="43" height="26" rx="3"/><rect x="431" y="356" width="43" height="26" rx="3"/><rect x="525" y="356" width="43" height="26" rx="3"/><rect x="572" y="356" width="43" height="26" rx="3"/><rect x="619" y="356" width="43" height="26" rx="3"/><rect x="290" y="386" width="43" height="26" rx="3"/><rect x="337" y="386" width="43" height="26" rx="3"/><rect x="384" y="386" width="43" height="26" rx="3"/><rect x="431" y="386" width="43" height="26" rx="3"/><rect x="478" y="386" width="43" height="26" rx="3"/><rect x="572" y="386" width="43" height="26" rx="3"/><rect x="619" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="296" width="43" height="26" rx="3"/><rect x="290" y="296" width="43" height="26" rx="3"/><rect x="337" y="296" width="43" height="26" rx="3"/><rect x="384" y="296" width="43" height="26" rx="3"/><rect x="572" y="296" width="43" height="26" rx="3"/><rect x="619" y="296" width="43" height="26" rx="3"/><rect x="149" y="326" width="43" height="26" rx="3"/><rect x="196" y="356" width="43" height="26" rx="3"/><rect x="243" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="431" y="326" width="43" height="26" rx="3"/><rect x="478" y="356" width="43" height="26" rx="3"/><rect x="525" y="386" width="43" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="117.48" y="313">A</text><text x="164.48" y="313">A</text><text x="211.48" y="313">A</text><text x="258.48" y="313">A</text><text x="305.48" y="313">E</text><text x="352.48" y="313">F</text><text x="399.48" y="313">A</text><text x="446.48" y="313">A</text><text x="493.48" y="313">A</text><text x="540.48" y="313">A</text><text x="587.48" y="313">E</text><text x="634.48" y="313">F</text><text x="164.48" y="343">B</text><text x="211.48" y="343">B</text><text x="258.48" y="343">B</text><text x="305.48" y="343">B</text><text x="352.48" y="343">B</text><text x="399.48" y="343">B</text><text x="446.48" y="343">B</text><text x="493.48" y="343">B</text><text x="540.48" y="343">B</text><text x="587.48" y="343">B</text><text x="634.48" y="343">B</text><text x="211.48" y="373">C</text><text x="258.48" y="373">C</text><text x="305.48" y="373">C</text><text x="352.48" y="373">C</text><text x="399.48" y="373">C</text><text x="446.48" y="373">C</text><text x="493.48" y="373">C</text><text x="540.48" y="373">C</text><text x="587.48" y="373">C</text><text x="634.48" y="373">C</text><text x="258.48" y="403">D</text><text x="305.48" y="403">D</text><text x="352.48" y="403">D</text><text x="399.48" y="403">D</text><text x="446.48" y="403">D</text><text x="493.48" y="403">D</text><text x="540.48" y="403">D</text><text x="587.48" y="403">D</text><text x="634.48" y="403">D</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="141" y="314">3</text><text x="188" y="314">3</text><text x="235" y="314">3</text><text x="282" y="314">3</text><text x="329" y="314">3</text><text x="376" y="314">3</text><text x="423" y="314">3</text><text x="470" y="314">3</text><text x="517" y="314">3</text><text x="564" y="314">3</text><text x="611" y="314">3</text><text x="658" y="314">3</text><text x="188" y="344">3</text><text x="235" y="344">3</text><text x="282" y="344">3</text><text x="329" y="344">3</text><text x="376" y="344">3</text><text x="423" y="344">3</text><text x="470" y="344">0</text><text x="517" y="344">0</text><text x="564" y="344">0</text><text x="611" y="344">0</text><text x="658" y="344">0</text><text x="235" y="374">3</text><text x="282" y="374">3</text><text x="329" y="374">3</text><text x="376" y="374">3</text><text x="423" y="374">3</text><text x="470" y="374">3</text><text x="517" y="374">0</text><text x="564" y="374">0</text><text x="611" y="374">0</text><text x="658" y="374">0</text><text x="282" y="404">3</text><text x="329" y="404">3</text><text x="376" y="404">3</text><text x="423" y="404">3</text><text x="470" y="404">3</text><text x="517" y="404">3</text><text x="564" y="404">0</text><text x="611" y="404">0</text><text x="658" y="404">0</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="430" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="123.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="170.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="217.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="264.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="311.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="358.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="405.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="452.5" y="430" style="fill:var(--accent-green)">hit</text>
<text x="499.5" y="430" style="fill:var(--accent-green)">hit</text>
<text x="546.5" y="430" style="fill:var(--accent-green)">hit</text>
<text x="593.5" y="430" style="fill:var(--accent-red)">miss</text>
<text x="640.5" y="430" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="447" text-anchor="start">evicts</text>
<text x="311.5" y="447">A</text>
<text x="358.5" y="447">E</text>
<text x="405.5" y="447">F</text>
<text x="593.5" y="447">A</text>
<text x="640.5" y="447">E</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="462" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="472">filled on a miss</text>
<rect x="136" y="462" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="472">hit</text>
<text x="194" y="472">small number = RRPV</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> SRRIP's 2 bits per line plus a 5-bit counter or LFSR field that picks RRPV 2 on one fill in 32. Victim search and aging are the same as SRRIP.</p>
<h4>Where BRRIP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Cyclic loops larger than the cache: nearly every new line is the next victim, so the lines already present stay and hit</li><li>Scans, whose lines are evicted first</li></ul></td><td><ul><li>Iterative solvers and PageRank over data just above the LLC size</li><li>429.mcf (SPEC CPU2006)</li></ul></td></tr></table></div>
<h4>Where BRRIP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Recency-friendly code whose new lines are reused soon: inserted at RRPV 3, they are often evicted before their first reuse</li><li>Frequent phase changes, which it adopts only slowly through the 1-in-32 insertions</li></ul></td><td><ul><li>Request-driven servers whose per-request data is reused within the request</li><li>502.gcc_r moving between compiler passes</li></ul></td></tr></table></div>

<h3 id="sec-drrip">Dynamic RRIP (DRRIP)</h3>
<p><strong>Motivation.</strong> SRRIP handles scans and BRRIP handles thrashing, and real programs move between the two. DRRIP chooses with set dueling, as DIP does, for 2 bits per line plus one counter. Reverse engineering of Intel's L3 from Ivy Bridge onward found adaptive replacement with set dueling between two policies, the same structure as DRRIP.</p>
<p><strong>How it works.</strong> 32 leader sets use SRRIP and 32 use BRRIP. A miss in an SRRIP leader increments the 10-bit PSEL, and a miss in a BRRIP leader decrements it. Follower sets insert with BRRIP when PSEL's MSB is 1 and with SRRIP otherwise.</p>
<p><strong>Example.</strong> A program alternates between a hot working set with scans and a loop larger than the LLC. In the first phase the BRRIP leaders miss more, because they insert reused lines at RRPV 3, so PSEL falls and followers use SRRIP. In the loop phase the SRRIP leaders thrash, PSEL climbs past 512, and followers switch to BRRIP:</p>
<div class="tbl"><svg viewBox="0 0 680 250" role="img" aria-label="An illustrative trace of DRRIP's PSEL counter over 10 million LLC accesses. In phase 1, a hot working set plus scans, the BRRIP leader sets miss more, so PSEL falls toward 0 and followers use SRRIP. In phase 2, a loop larger than the LLC, the SRRIP leader sets thrash, so PSEL climbs above 512 and followers switch to BRRIP. When phase 1 returns, PSEL falls back below 512 and followers return to SRRIP." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="16" style="fill:var(--ink);font-size:13px;font-weight:600">PSEL over one run (illustrative)</text>
<rect x="70" y="40" width="224" height="160" style="fill:var(--pad-soft);stroke:none"/><text x="182" y="34" text-anchor="middle" style="fill:var(--ink);font-size:11px">phase 1: hot set plus scans</text>
<rect x="294" y="40" width="224" height="160" style="fill:var(--trace-soft);stroke:none"/><text x="406" y="34" text-anchor="middle" style="fill:var(--ink);font-size:11px">phase 2: loop larger than the LLC</text>
<rect x="518" y="40" width="112" height="160" style="fill:var(--pad-soft);stroke:none"/><text x="574" y="34" text-anchor="middle" style="fill:var(--ink);font-size:11px">phase 1 again</text>
<path d="M70,119.92179863147605 H630" style="fill:none;stroke:var(--muted);stroke-width:1;stroke-dasharray:4 3"/>
<path d="M70,200 H630 M70,200 V40" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<polyline points="70.0,119.9 103.6,153.1 148.4,179.7 182.0,185.9 226.8,189.1 266.0,187.5 294.0,185.9 316.4,153.1 344.4,106.2 378.0,63.9 434.0,49.9 490.0,46.7 518.0,48.3 540.4,90.5 568.4,134.3 596.4,165.6 630.0,178.1" style="fill:none;stroke:var(--ink);stroke-width:2"/>
<g style="fill:var(--muted);font-size:10px" text-anchor="end"><text x="64" y="204">0</text><text x="64" y="123.92179863147605">512</text><text x="64" y="44">1023</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="70" y="214">0</text><text x="182" y="214">2</text><text x="294" y="214">4</text><text x="406" y="214">6</text><text x="518" y="214">8</text><text x="630" y="214">10</text></g>
<text x="350" y="230" text-anchor="middle" style="fill:var(--muted);font-size:11px">LLC accesses (millions)</text>
<text x="182" y="141.92179863147607" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">followers use SRRIP</text>
<text x="406" y="159.92179863147607" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">followers use BRRIP</text>
<text x="634" y="123.92179863147605" style="fill:var(--muted);font-size:10px">MSB flips</text>
</svg></div>

<p><strong>Implementation.</strong> SRRIP's 2 bits per line, the same leader selection as DIP (32 SRRIP leaders and 32 BRRIP leaders by complement-select), and one 10-bit PSEL. Followers check PSEL's most significant bit at fill time to choose the insertion RRPV. Like DIP, a shared LLC can keep one PSEL per thread.</p>
<h4>Where DRRIP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Programs that move between scan-heavy and thrashing phases</li><li>Unknown mixes of programs interleaved in a shared LLC</li></ul></td><td><ul><li>General-purpose server LLCs</li><li>Multi-programmed mixes of SPEC CPU2017, such as 520.omnetpp_r with 519.lbm_r</li><li>Intel L3 caches from Ivy Bridge onward, which use a similar dueling scheme</li></ul></td></tr></table></div>
<h4>Where DRRIP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Lines in the same sets whose reuse depends on which instruction loaded them: DRRIP gives them all the same insertion</li><li>Programs that change phase faster than PSEL can follow</li></ul></td><td><ul><li>CPU inference loops that stream weights and reuse activations in the same sets</li><li>Interpreters such as 500.perlbench_r, whose mix of hot and cold data shifts with the script</li></ul></td></tr></table></div>

<h3 id="sec-ship">Signature-Based Hit Prediction (SHiP)</h3>
<p><strong>Motivation.</strong> RRIP gives every new line the same prediction, but whether a line is reused depends heavily on the instruction that brought it in. A streaming loop's load never sees reuse, and a lookup into a small hot table almost always does. SHiP (Wu, Jaleel, Hasenplaugh, Martonosi, Steely, and Emer, MICRO 2011) learns reuse per signature, usually a hash of the load's PC, and uses it to set the insertion RRPV.</p>
<p><strong>How it works.</strong> It runs on top of SRRIP.</p>
<ul>
<li><strong>Per line:</strong> the 14-bit signature that filled it and an outcome bit, cleared on fill.</li>
<li><strong>Signature History Counter Table (SHCT):</strong> 16K 3-bit saturating counters, indexed by signature.</li>
<li><strong>Hit:</strong> set the line's outcome bit and increment SHCT[signature].</li>
<li><strong>Eviction of a line whose outcome bit is still 0:</strong> decrement SHCT[signature].</li>
<li><strong>Fill:</strong> if SHCT[signature] is 0, insert at RRPV 3, otherwise at RRPV 2.</li>
</ul>
<p><strong>Example.</strong> PC P1 loads the hot lines A and B. PC P2 runs a seven-line scan. For brevity, both counters start at 1. Under SRRIP the scan is long enough to age A and B to RRPV 3, and they're evicted at cycles 10 and 11. Under SHiP, C is evicted at cycle 6 without being reused, which drops P2's counter to 0. Every later P2 line goes in at RRPV 3 and is replaced in way 2, so A and B are never threatened:</p>
<div class="tbl"><svg viewBox="0 0 680 544" role="img" aria-label="SHiP against SRRIP. PC P1 loads hot lines A and B, which are reused. PC P2 runs a 7-line scan, C through I. Under SRRIP the scan ages A and B to RRPV 3 and evicts them at cycles 10 and 11, so A and B miss at the end: 2 of 13 hits. Under SHiP, C is evicted without reuse at cycle 6, which drops P2's counter to 0. Every later P2 line is inserted at RRPV 3 and replaced in way 2, so A and B hit at the end: 4 of 13 hits." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="13" style="fill:var(--ink);font-size:13px;font-weight:600">SRRIP: 2 of 13 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="34" text-anchor="start">cycle</text>
<text x="122" y="34">0</text>
<text x="166" y="34">1</text>
<text x="210" y="34">2</text>
<text x="254" y="34">3</text>
<text x="298" y="34">4</text>
<text x="342" y="34">5</text>
<text x="386" y="34">6</text>
<text x="430" y="34">7</text>
<text x="474" y="34">8</text>
<text x="518" y="34">9</text>
<text x="562" y="34">10</text>
<text x="606" y="34">11</text>
<text x="650" y="34">12</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="51" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="122" y="51">A</text>
<text x="166" y="51">B</text>
<text x="210" y="51">A</text>
<text x="254" y="51">B</text>
<text x="298" y="51">C</text>
<text x="342" y="51">D</text>
<text x="386" y="51">E</text>
<text x="430" y="51">F</text>
<text x="474" y="51">G</text>
<text x="518" y="51">H</text>
<text x="562" y="51">I</text>
<text x="606" y="51">A</text>
<text x="650" y="51">B</text>
</g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="66" text-anchor="start">load PC</text>
<text x="122" y="66">P1</text>
<text x="166" y="66">P1</text>
<text x="210" y="66">P1</text>
<text x="254" y="66">P1</text>
<text x="298" y="66">P2</text>
<text x="342" y="66">P2</text>
<text x="386" y="66">P2</text>
<text x="430" y="66">P2</text>
<text x="474" y="66">P2</text>
<text x="518" y="66">P2</text>
<text x="562" y="66">P2</text>
<text x="606" y="66">P1</text>
<text x="650" y="66">P1</text>
</g>
<text x="0" y="94" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="124" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="154" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="184" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="107" width="40" height="26" rx="3"/><rect x="102" y="137" width="40" height="26" rx="3"/><rect x="146" y="137" width="40" height="26" rx="3"/><rect x="190" y="137" width="40" height="26" rx="3"/><rect x="234" y="137" width="40" height="26" rx="3"/><rect x="102" y="167" width="40" height="26" rx="3"/><rect x="146" y="167" width="40" height="26" rx="3"/><rect x="190" y="167" width="40" height="26" rx="3"/><rect x="234" y="167" width="40" height="26" rx="3"/><rect x="278" y="167" width="40" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="146" y="77" width="40" height="26" rx="3"/><rect x="234" y="77" width="40" height="26" rx="3"/><rect x="278" y="77" width="40" height="26" rx="3"/><rect x="322" y="77" width="40" height="26" rx="3"/><rect x="366" y="77" width="40" height="26" rx="3"/><rect x="410" y="77" width="40" height="26" rx="3"/><rect x="454" y="77" width="40" height="26" rx="3"/><rect x="498" y="77" width="40" height="26" rx="3"/><rect x="586" y="77" width="40" height="26" rx="3"/><rect x="630" y="77" width="40" height="26" rx="3"/><rect x="190" y="107" width="40" height="26" rx="3"/><rect x="278" y="107" width="40" height="26" rx="3"/><rect x="322" y="107" width="40" height="26" rx="3"/><rect x="366" y="107" width="40" height="26" rx="3"/><rect x="410" y="107" width="40" height="26" rx="3"/><rect x="454" y="107" width="40" height="26" rx="3"/><rect x="498" y="107" width="40" height="26" rx="3"/><rect x="542" y="107" width="40" height="26" rx="3"/><rect x="630" y="107" width="40" height="26" rx="3"/><rect x="322" y="137" width="40" height="26" rx="3"/><rect x="410" y="137" width="40" height="26" rx="3"/><rect x="498" y="137" width="40" height="26" rx="3"/><rect x="542" y="137" width="40" height="26" rx="3"/><rect x="586" y="137" width="40" height="26" rx="3"/><rect x="366" y="167" width="40" height="26" rx="3"/><rect x="454" y="167" width="40" height="26" rx="3"/><rect x="542" y="167" width="40" height="26" rx="3"/><rect x="586" y="167" width="40" height="26" rx="3"/><rect x="630" y="167" width="40" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="77" width="40" height="26" rx="3"/><rect x="542" y="77" width="40" height="26" rx="3"/><rect x="146" y="107" width="40" height="26" rx="3"/><rect x="586" y="107" width="40" height="26" rx="3"/><rect x="278" y="137" width="40" height="26" rx="3"/><rect x="366" y="137" width="40" height="26" rx="3"/><rect x="454" y="137" width="40" height="26" rx="3"/><rect x="630" y="137" width="40" height="26" rx="3"/><rect x="322" y="167" width="40" height="26" rx="3"/><rect x="410" y="167" width="40" height="26" rx="3"/><rect x="498" y="167" width="40" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="190" y="77" width="40" height="26" rx="3"/><rect x="234" y="107" width="40" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="116.4" y="94">A</text><text x="160.4" y="94">A</text><text x="204.4" y="94">A</text><text x="248.4" y="94">A</text><text x="292.4" y="94">A</text><text x="336.4" y="94">A</text><text x="380.4" y="94">A</text><text x="424.4" y="94">A</text><text x="468.4" y="94">A</text><text x="512.4" y="94">A</text><text x="556.4" y="94">I</text><text x="600.4" y="94">I</text><text x="644.4" y="94">I</text><text x="160.4" y="124">B</text><text x="204.4" y="124">B</text><text x="248.4" y="124">B</text><text x="292.4" y="124">B</text><text x="336.4" y="124">B</text><text x="380.4" y="124">B</text><text x="424.4" y="124">B</text><text x="468.4" y="124">B</text><text x="512.4" y="124">B</text><text x="556.4" y="124">B</text><text x="600.4" y="124">A</text><text x="644.4" y="124">A</text><text x="292.4" y="154">C</text><text x="336.4" y="154">C</text><text x="380.4" y="154">E</text><text x="424.4" y="154">E</text><text x="468.4" y="154">G</text><text x="512.4" y="154">G</text><text x="556.4" y="154">G</text><text x="600.4" y="154">G</text><text x="644.4" y="154">B</text><text x="336.4" y="184">D</text><text x="380.4" y="184">D</text><text x="424.4" y="184">F</text><text x="468.4" y="184">F</text><text x="512.4" y="184">H</text><text x="556.4" y="184">H</text><text x="600.4" y="184">H</text><text x="644.4" y="184">H</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="138" y="95">2</text><text x="182" y="95">2</text><text x="226" y="95">0</text><text x="270" y="95">0</text><text x="314" y="95">0</text><text x="358" y="95">0</text><text x="402" y="95">1</text><text x="446" y="95">1</text><text x="490" y="95">2</text><text x="534" y="95">2</text><text x="578" y="95">2</text><text x="622" y="95">2</text><text x="666" y="95">2</text><text x="182" y="125">2</text><text x="226" y="125">2</text><text x="270" y="125">0</text><text x="314" y="125">0</text><text x="358" y="125">0</text><text x="402" y="125">1</text><text x="446" y="125">1</text><text x="490" y="125">2</text><text x="534" y="125">2</text><text x="578" y="125">3</text><text x="622" y="125">2</text><text x="666" y="125">2</text><text x="314" y="155">2</text><text x="358" y="155">2</text><text x="402" y="155">2</text><text x="446" y="155">2</text><text x="490" y="155">2</text><text x="534" y="155">2</text><text x="578" y="155">3</text><text x="622" y="155">3</text><text x="666" y="155">2</text><text x="358" y="185">2</text><text x="402" y="185">3</text><text x="446" y="185">2</text><text x="490" y="185">3</text><text x="534" y="185">2</text><text x="578" y="185">3</text><text x="622" y="185">3</text><text x="666" y="185">3</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="211" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="122" y="211" style="fill:var(--accent-red)">miss</text>
<text x="166" y="211" style="fill:var(--accent-red)">miss</text>
<text x="210" y="211" style="fill:var(--accent-green)">hit</text>
<text x="254" y="211" style="fill:var(--accent-green)">hit</text>
<text x="298" y="211" style="fill:var(--accent-red)">miss</text>
<text x="342" y="211" style="fill:var(--accent-red)">miss</text>
<text x="386" y="211" style="fill:var(--accent-red)">miss</text>
<text x="430" y="211" style="fill:var(--accent-red)">miss</text>
<text x="474" y="211" style="fill:var(--accent-red)">miss</text>
<text x="518" y="211" style="fill:var(--accent-red)">miss</text>
<text x="562" y="211" style="fill:var(--accent-red)">miss</text>
<text x="606" y="211" style="fill:var(--accent-red)">miss</text>
<text x="650" y="211" style="fill:var(--accent-red)">miss</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="228" text-anchor="start">evicts</text>
<text x="386" y="228">C</text>
<text x="430" y="228">D</text>
<text x="474" y="228">E</text>
<text x="518" y="228">F</text>
<text x="562" y="228">A</text>
<text x="606" y="228">B</text>
<text x="650" y="228">G</text>
</g>
<text x="0" y="262" style="fill:var(--ink);font-size:13px;font-weight:600">SHiP: 4 of 13 hits</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="283" text-anchor="start">cycle</text>
<text x="122" y="283">0</text>
<text x="166" y="283">1</text>
<text x="210" y="283">2</text>
<text x="254" y="283">3</text>
<text x="298" y="283">4</text>
<text x="342" y="283">5</text>
<text x="386" y="283">6</text>
<text x="430" y="283">7</text>
<text x="474" y="283">8</text>
<text x="518" y="283">9</text>
<text x="562" y="283">10</text>
<text x="606" y="283">11</text>
<text x="650" y="283">12</text>
</g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle">
<text x="0" y="300" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access</text>
<text x="122" y="300">A</text>
<text x="166" y="300">B</text>
<text x="210" y="300">A</text>
<text x="254" y="300">B</text>
<text x="298" y="300">C</text>
<text x="342" y="300">D</text>
<text x="386" y="300">E</text>
<text x="430" y="300">F</text>
<text x="474" y="300">G</text>
<text x="518" y="300">H</text>
<text x="562" y="300">I</text>
<text x="606" y="300">A</text>
<text x="650" y="300">B</text>
</g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle">
<text x="0" y="315" text-anchor="start">load PC</text>
<text x="122" y="315">P1</text>
<text x="166" y="315">P1</text>
<text x="210" y="315">P1</text>
<text x="254" y="315">P1</text>
<text x="298" y="315">P2</text>
<text x="342" y="315">P2</text>
<text x="386" y="315">P2</text>
<text x="430" y="315">P2</text>
<text x="474" y="315">P2</text>
<text x="518" y="315">P2</text>
<text x="562" y="315">P2</text>
<text x="606" y="315">P1</text>
<text x="650" y="315">P1</text>
</g>
<text x="0" y="343" style="fill:var(--muted);font-size:11px">way 0</text>
<text x="0" y="373" style="fill:var(--muted);font-size:11px">way 1</text>
<text x="0" y="403" style="fill:var(--muted);font-size:11px">way 2</text>
<text x="0" y="433" style="fill:var(--muted);font-size:11px">way 3</text>
<g style="fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:3 3"><rect x="102" y="356" width="40" height="26" rx="3"/><rect x="102" y="386" width="40" height="26" rx="3"/><rect x="146" y="386" width="40" height="26" rx="3"/><rect x="190" y="386" width="40" height="26" rx="3"/><rect x="234" y="386" width="40" height="26" rx="3"/><rect x="102" y="416" width="40" height="26" rx="3"/><rect x="146" y="416" width="40" height="26" rx="3"/><rect x="190" y="416" width="40" height="26" rx="3"/><rect x="234" y="416" width="40" height="26" rx="3"/><rect x="278" y="416" width="40" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="146" y="326" width="40" height="26" rx="3"/><rect x="234" y="326" width="40" height="26" rx="3"/><rect x="278" y="326" width="40" height="26" rx="3"/><rect x="322" y="326" width="40" height="26" rx="3"/><rect x="366" y="326" width="40" height="26" rx="3"/><rect x="410" y="326" width="40" height="26" rx="3"/><rect x="454" y="326" width="40" height="26" rx="3"/><rect x="498" y="326" width="40" height="26" rx="3"/><rect x="542" y="326" width="40" height="26" rx="3"/><rect x="630" y="326" width="40" height="26" rx="3"/><rect x="190" y="356" width="40" height="26" rx="3"/><rect x="278" y="356" width="40" height="26" rx="3"/><rect x="322" y="356" width="40" height="26" rx="3"/><rect x="366" y="356" width="40" height="26" rx="3"/><rect x="410" y="356" width="40" height="26" rx="3"/><rect x="454" y="356" width="40" height="26" rx="3"/><rect x="498" y="356" width="40" height="26" rx="3"/><rect x="542" y="356" width="40" height="26" rx="3"/><rect x="586" y="356" width="40" height="26" rx="3"/><rect x="322" y="386" width="40" height="26" rx="3"/><rect x="586" y="386" width="40" height="26" rx="3"/><rect x="630" y="386" width="40" height="26" rx="3"/><rect x="366" y="416" width="40" height="26" rx="3"/><rect x="410" y="416" width="40" height="26" rx="3"/><rect x="454" y="416" width="40" height="26" rx="3"/><rect x="498" y="416" width="40" height="26" rx="3"/><rect x="542" y="416" width="40" height="26" rx="3"/><rect x="586" y="416" width="40" height="26" rx="3"/><rect x="630" y="416" width="40" height="26" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="102" y="326" width="40" height="26" rx="3"/><rect x="146" y="356" width="40" height="26" rx="3"/><rect x="278" y="386" width="40" height="26" rx="3"/><rect x="366" y="386" width="40" height="26" rx="3"/><rect x="410" y="386" width="40" height="26" rx="3"/><rect x="454" y="386" width="40" height="26" rx="3"/><rect x="498" y="386" width="40" height="26" rx="3"/><rect x="542" y="386" width="40" height="26" rx="3"/><rect x="322" y="416" width="40" height="26" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"><rect x="190" y="326" width="40" height="26" rx="3"/><rect x="586" y="326" width="40" height="26" rx="3"/><rect x="234" y="356" width="40" height="26" rx="3"/><rect x="630" y="356" width="40" height="26" rx="3"/></g>
<g style="fill:var(--ink);font-size:13px;font-weight:600" text-anchor="middle"><text x="116.4" y="343">A</text><text x="160.4" y="343">A</text><text x="204.4" y="343">A</text><text x="248.4" y="343">A</text><text x="292.4" y="343">A</text><text x="336.4" y="343">A</text><text x="380.4" y="343">A</text><text x="424.4" y="343">A</text><text x="468.4" y="343">A</text><text x="512.4" y="343">A</text><text x="556.4" y="343">A</text><text x="600.4" y="343">A</text><text x="644.4" y="343">A</text><text x="160.4" y="373">B</text><text x="204.4" y="373">B</text><text x="248.4" y="373">B</text><text x="292.4" y="373">B</text><text x="336.4" y="373">B</text><text x="380.4" y="373">B</text><text x="424.4" y="373">B</text><text x="468.4" y="373">B</text><text x="512.4" y="373">B</text><text x="556.4" y="373">B</text><text x="600.4" y="373">B</text><text x="644.4" y="373">B</text><text x="292.4" y="403">C</text><text x="336.4" y="403">C</text><text x="380.4" y="403">E</text><text x="424.4" y="403">F</text><text x="468.4" y="403">G</text><text x="512.4" y="403">H</text><text x="556.4" y="403">I</text><text x="600.4" y="403">I</text><text x="644.4" y="403">I</text><text x="336.4" y="433">D</text><text x="380.4" y="433">D</text><text x="424.4" y="433">D</text><text x="468.4" y="433">D</text><text x="512.4" y="433">D</text><text x="556.4" y="433">D</text><text x="600.4" y="433">D</text><text x="644.4" y="433">D</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="end"><text x="138" y="344">2</text><text x="182" y="344">2</text><text x="226" y="344">0</text><text x="270" y="344">0</text><text x="314" y="344">0</text><text x="358" y="344">0</text><text x="402" y="344">1</text><text x="446" y="344">1</text><text x="490" y="344">1</text><text x="534" y="344">1</text><text x="578" y="344">1</text><text x="622" y="344">0</text><text x="666" y="344">0</text><text x="182" y="374">2</text><text x="226" y="374">2</text><text x="270" y="374">0</text><text x="314" y="374">0</text><text x="358" y="374">0</text><text x="402" y="374">1</text><text x="446" y="374">1</text><text x="490" y="374">1</text><text x="534" y="374">1</text><text x="578" y="374">1</text><text x="622" y="374">1</text><text x="666" y="374">0</text><text x="314" y="404">2</text><text x="358" y="404">2</text><text x="402" y="404">3</text><text x="446" y="404">3</text><text x="490" y="404">3</text><text x="534" y="404">3</text><text x="578" y="404">3</text><text x="622" y="404">3</text><text x="666" y="404">3</text><text x="358" y="434">2</text><text x="402" y="434">3</text><text x="446" y="434">3</text><text x="490" y="434">3</text><text x="534" y="434">3</text><text x="578" y="434">3</text><text x="622" y="434">3</text><text x="666" y="434">3</text></g>
<g style="font-size:11px;font-weight:600" text-anchor="middle">
<text x="0" y="460" text-anchor="start" style="font-weight:400;fill:var(--muted)">result</text>
<text x="122" y="460" style="fill:var(--accent-red)">miss</text>
<text x="166" y="460" style="fill:var(--accent-red)">miss</text>
<text x="210" y="460" style="fill:var(--accent-green)">hit</text>
<text x="254" y="460" style="fill:var(--accent-green)">hit</text>
<text x="298" y="460" style="fill:var(--accent-red)">miss</text>
<text x="342" y="460" style="fill:var(--accent-red)">miss</text>
<text x="386" y="460" style="fill:var(--accent-red)">miss</text>
<text x="430" y="460" style="fill:var(--accent-red)">miss</text>
<text x="474" y="460" style="fill:var(--accent-red)">miss</text>
<text x="518" y="460" style="fill:var(--accent-red)">miss</text>
<text x="562" y="460" style="fill:var(--accent-red)">miss</text>
<text x="606" y="460" style="fill:var(--accent-green)">hit</text>
<text x="650" y="460" style="fill:var(--accent-green)">hit</text>
</g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle">
<text x="0" y="477" text-anchor="start">evicts</text>
<text x="386" y="477">C</text>
<text x="430" y="477">E</text>
<text x="474" y="477">F</text>
<text x="518" y="477">G</text>
<text x="562" y="477">H</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="494" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">SHCT[P1]</text>
<text x="122" y="494">1</text>
<text x="166" y="494">1</text>
<text x="210" y="494">2</text>
<text x="254" y="494">3</text>
<text x="298" y="494">3</text>
<text x="342" y="494">3</text>
<text x="386" y="494">3</text>
<text x="430" y="494">3</text>
<text x="474" y="494">3</text>
<text x="518" y="494">3</text>
<text x="562" y="494">3</text>
<text x="606" y="494">4</text>
<text x="650" y="494">5</text>
</g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle">
<text x="0" y="511" text-anchor="start" style="font-family:var(--sans);font-size:11px;fill:var(--muted)">SHCT[P2]</text>
<text x="122" y="511">1</text>
<text x="166" y="511">1</text>
<text x="210" y="511">1</text>
<text x="254" y="511">1</text>
<text x="298" y="511">1</text>
<text x="342" y="511">1</text>
<text x="386" y="511">0</text>
<text x="430" y="511">0</text>
<text x="474" y="511">0</text>
<text x="518" y="511">0</text>
<text x="562" y="511">0</text>
<text x="606" y="511">0</text>
<text x="650" y="511">0</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<rect x="0" y="526" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="536">filled on a miss</text>
<rect x="136" y="526" width="16" height="12" rx="2" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2.5"/><text x="158" y="536">hit</text>
<text x="194" y="536">small number = RRPV</text>
</g>
</svg></div>

<p><strong>Implementation.</strong> The load's PC hash must travel with the request to the LLC, which adds bits to every request message. Storage for a 2 MB, 16-way LLC with 64 B lines:</p>
<ul>
<li><strong>Per line:</strong> 32,768 lines × (14-bit signature + 1 outcome bit) = 491,520 bits = 60 KB.</li>
<li><strong>SHCT:</strong> 16K × 3 bits = 6 KB.</li>
<li><strong>Sampled version (SHiP-S):</strong> keep signatures and outcome bits only in 64 sampled sets: 64 × 16 × 15 bits = 15,360 bits, about 1.9 KB. The SHCT trained there sets the insertion RRPV for every set.</li>
</ul>
<p>The signature can also be a memory-region hash (SHiP-Mem) or a hash of the recent instruction sequence (SHiP-ISeq). Training happens on hits and evictions, off the hit path.</p>
<h4>Where SHiP Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Programs where reuse depends on the instruction: a streaming loop's load never sees reuse, a lookup into a hot table always does</li><li>Hot data plus scans issued from different code</li></ul></td><td><ul><li>CPU inference: the weight-streaming loads and the activation loads have different PCs</li><li>Databases: scan operators and index lookups are different code</li><li>520.omnetpp_r and 523.xalancbmk_r, where objects from some allocation sites are reused and others are not</li></ul></td></tr></table></div>
<h4>Where SHiP Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>One PC that loads both reused and single-use data, so its counter averages them</li><li>Prefetch-filled lines, which have no demand PC</li><li>More hot PCs than the SHCT can hold without aliasing</li></ul></td><td><ul><li>500.perlbench_r, whose interpreter loads all of the script's data from a few dispatch PCs</li><li>Library routines like <code>memcpy</code> called on both hot and cold buffers</li></ul></td></tr></table></div>

<h3 id="sec-hawkeye">Hawkeye</h3>
<p><strong>Motivation.</strong> The other policies guess what makes a line worth keeping. Hawkeye (Jain and Lin, ISCA 2016) asks what OPT would have done on recent accesses and learns which load PCs bring in lines that OPT keeps. It's the basis for later learned policies: Glider (MICRO 2019) adds a better offline-trained predictor, and Mockingjay (HPCA 2022) predicts reuse distances to mimic OPT's eviction order directly.</p>
<p><strong>How it works.</strong></p>
<ol>
<li><strong>OPTgen:</strong> for a small sample of sets, keep a history of past accesses about 8 times as long as the associativity. An occupancy vector holds one count per past time slot: how many lines OPT keeps cached across that slot. When a line is reused, look at the interval since its last access. If every slot is below capacity, OPT would have kept it, so OPT hits and every slot in the interval goes up by 1. If any slot is already full, OPT would have missed.</li>
<li><strong>Predictor:</strong> 3-bit counters indexed by a hash of the PC that last accessed the line. An OPT hit trains that PC up, and an OPT miss trains it down.</li>
<li><strong>Cache:</strong> on a fill or a hit, the predictor classifies the PC. Lines from cache-friendly PCs get RRPV 0, and the other friendly lines in the set age by 1. Lines from cache-averse PCs get RRPV 7, the 3-bit maximum. The victim is a line at RRPV 7 if there is one. Otherwise it's the oldest friendly line, and its PC is trained down, because the prediction was wrong.</li>
</ol>
<p><strong>Example.</strong> OPTgen on one sampled set, with a capacity of 2 lines to keep the vector short. A and B come from P1, C and D from P2. At slot 6, C's interval from slot 2 crosses slot 2, where OPT is already keeping two lines (A and B), so OPT would not have kept C and P2 is trained down:</p>
<div class="tbl"><svg viewBox="0 0 680 296" role="img" aria-label="OPTgen on one sampled set with a capacity of 2 lines and the accesses A B C A D B C A at time slots 0 to 7. A and B come from PC P1, C and D from PC P2. Each slot of the occupancy vector counts how many lines OPT keeps cached across that slot. At slot 3, A's interval from slot 0 has every slot below 2, so OPT hits and slots 0 to 2 go up by 1, training P1 up. At slot 5, B's interval from slot 1 fits, so OPT hits and P1 trains up again. At slot 6, C's interval from slot 2 includes a slot already at 2, so OPT misses and P2 trains down. At slot 7, A's interval from slot 3 fits, so OPT hits and P1 trains up." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="16" style="fill:var(--ink);font-size:13px;font-weight:600">OPTgen on one sampled set, capacity 2 lines</text>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="0" y="34" text-anchor="start">time slot</text><text x="139" y="34">0</text><text x="177" y="34">1</text><text x="215" y="34">2</text><text x="253" y="34">3</text><text x="291" y="34">4</text><text x="329" y="34">5</text><text x="367" y="34">6</text><text x="405" y="34">7</text></g>
<g style="fill:var(--ink);font-size:12px;font-weight:600" text-anchor="middle"><text x="0" y="48" text-anchor="start" style="font-weight:400;font-size:11px;fill:var(--muted)">access, PC</text><text x="139" y="48">A<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P1</tspan></text><text x="177" y="48">B<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P1</tspan></text><text x="215" y="48">C<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P2</tspan></text><text x="253" y="48">A<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P1</tspan></text><text x="291" y="48">D<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P2</tspan></text><text x="329" y="48">B<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P1</tspan></text><text x="367" y="48">C<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P2</tspan></text><text x="405" y="48">A<tspan style="font-weight:400;font-size:9px;fill:var(--muted)"> P1</tspan></text></g>
<text x="0" y="74" style="fill:var(--muted);font-size:11px">after A at 0</text>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="74">0</text></g>
<text x="436" y="74" style="fill:var(--muted);font-size:11px;font-weight:400">first use</text>
<text x="0" y="98" style="fill:var(--muted);font-size:11px">after B at 1</text>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="98">0</text><text x="177" y="98">0</text></g>
<text x="436" y="98" style="fill:var(--muted);font-size:11px;font-weight:400">first use</text>
<text x="0" y="122" style="fill:var(--muted);font-size:11px">after C at 2</text>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="122">0</text><text x="177" y="122">0</text><text x="215" y="122">0</text></g>
<text x="436" y="122" style="fill:var(--muted);font-size:11px;font-weight:400">first use</text>
<text x="0" y="146" style="fill:var(--muted);font-size:11px">after A at 3</text>
<rect x="121" y="131" width="112" height="22" rx="3" style="fill:none;stroke:var(--accent-green);stroke-width:2"/>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="146">1</text><text x="177" y="146">1</text><text x="215" y="146">1</text><text x="253" y="146">0</text></g>
<text x="436" y="146" style="fill:var(--accent-green);font-size:11px;font-weight:600">OPT hit: P1 + 1</text>
<text x="0" y="170" style="fill:var(--muted);font-size:11px">after D at 4</text>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="170">1</text><text x="177" y="170">1</text><text x="215" y="170">1</text><text x="253" y="170">0</text><text x="291" y="170">0</text></g>
<text x="436" y="170" style="fill:var(--muted);font-size:11px;font-weight:400">first use</text>
<text x="0" y="194" style="fill:var(--muted);font-size:11px">after B at 5</text>
<rect x="159" y="179" width="150" height="22" rx="3" style="fill:none;stroke:var(--accent-green);stroke-width:2"/>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="194">1</text><text x="177" y="194">2</text><text x="215" y="194">2</text><text x="253" y="194">1</text><text x="291" y="194">1</text><text x="329" y="194">0</text></g>
<text x="436" y="194" style="fill:var(--accent-green);font-size:11px;font-weight:600">OPT hit: P1 + 1</text>
<text x="0" y="218" style="fill:var(--muted);font-size:11px">after C at 6</text>
<rect x="197" y="203" width="150" height="22" rx="3" style="fill:none;stroke:var(--accent-red);stroke-width:2"/>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="218">1</text><text x="177" y="218">2</text><text x="215" y="218">2</text><text x="253" y="218">1</text><text x="291" y="218">1</text><text x="329" y="218">0</text><text x="367" y="218">0</text></g>
<text x="436" y="218" style="fill:var(--accent-red);font-size:11px;font-weight:600">OPT miss: P2 − 1</text>
<text x="0" y="242" style="fill:var(--muted);font-size:11px">after A at 7</text>
<rect x="235" y="227" width="150" height="22" rx="3" style="fill:none;stroke:var(--accent-green);stroke-width:2"/>
<g style="fill:var(--ink);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="139" y="242">1</text><text x="177" y="242">2</text><text x="215" y="242">2</text><text x="253" y="242">2</text><text x="291" y="242">2</text><text x="329" y="242">1</text><text x="367" y="242">1</text><text x="405" y="242">0</text></g>
<text x="436" y="242" style="fill:var(--accent-green);font-size:11px;font-weight:600">OPT hit: P1 + 1</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="260" width="16" height="12" rx="2" style="fill:none;stroke:var(--accent-green);stroke-width:2"/><text x="22" y="270">interval fits (every slot below 2): OPT keeps the line, add 1 across it</text>
<rect x="0" y="278" width="16" height="12" rx="2" style="fill:none;stroke:var(--accent-red);stroke-width:2"/><text x="22" y="288">some slot already at 2: OPT would not have kept the line</text></g>
</svg></div>
<p>After this short history P1's counter has gone up three times and P2's down once, so lines loaded by P1 would be inserted as cache-friendly and lines from P2 as cache-averse.</p>

<p><strong>Implementation.</strong> Three structures, all off the hit path:</p>
<ul>
<li><strong>Sampler:</strong> a few dozen sampled sets (64 in the paper), each with a history of 8 × N past accesses holding a partial tag, a PC hash, and a timestamp.</li>
<li><strong>OPTgen:</strong> an occupancy vector of 8 × N small counters per sampled set, 128 entries for a 16-way cache, updated as shown above.</li>
<li><strong>Predictor:</strong> a table of 3-bit counters indexed by a PC hash.</li>
</ul>
<p>The cache itself keeps a 3-bit RRPV per line. As with SHiP, the PC must accompany each request to the LLC, and the tables total tens of KB for a 2 MB LLC.</p>
<h4>Where Hawkeye Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Complex reuse that correlates with the load PC but follows no simple recency or frequency rule</li><li>Mixes of scans, thrashing loops, and hot data in one program</li></ul></td><td><ul><li>505.mcf_r and 520.omnetpp_r, where learned policies close much of the gap between LRU and OPT</li><li>Database and graph-analytics LLC traffic</li></ul></td></tr></table></div>
<h4>Where Hawkeye Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Heavy prefetching: OPT ignores prefetch timeliness (Harmony, ISCA 2018, fixes this)</li><li>PCs that load both reused and single-use data</li><li>Phases shorter than the sampler's training time</li></ul></td><td><ul><li>519.lbm_r with aggressive stream prefetching</li><li>500.perlbench_r's interpreter loads</li></ul></td></tr></table></div>

<h3 id="sec-reasoning">Reasoning About Any Policy</h3>
<p>Every replacement policy is a bet about when a line will be used again. To predict how a policy does, classify the workload's access pattern and check whether the bet matches it.</p>
<ol>
<li><strong>Read the bet from the insertion position.</strong> Where a policy puts a new line is its prediction for that line:
<ul>
<li><a href="#/cache-replacement/lru">LRU</a> inserts at MRU, betting "reused soon." That suits recency-friendly code and fails on streams.</li>
<li><a href="#/cache-replacement/lip">LIP</a> inserts at the LRU end, betting "never reused." <a href="#/cache-replacement/bip">BIP</a> does the same except for 1 fill in 32, which goes to MRU so a new working set can get in. Both protect the lines already in the set.</li>
<li><a href="#/cache-replacement/srrip">SRRIP</a> inserts at RRPV 2 ("long"), a hedge between the two. <a href="#/cache-replacement/brrip">BRRIP</a> inserts at RRPV 3 ("distant") except for 1 fill in 32 at RRPV 2, close to BIP's bet.</li>
</ul></li>
<li><strong>Classify by four patterns, not dozens of workloads.</strong> The RRIP paper (Jaleel et al., ISCA 2010) uses these, where k is the number of distinct lines reused per set and N is the associativity:
<ul>
<li><strong>Recency-friendly:</strong> k ≤ N, so the working set fits. After warm-up nothing is evicted and every policy hits.</li>
<li><strong>Thrashing:</strong> a cyclic working set with k &gt; N. It hurts LRU most when k is just above N, because LRU gets nothing while a policy that keeps N − 1 lines would hit on most accesses.</li>
<li><strong>Streaming:</strong> no reuse at all. No policy gets hits, so the only question is what the stream evicts.</li>
<li><strong>Mixed:</strong> a recency-friendly working set interrupted by scans or streams. This is the realistic case and the one the insertion policies were built for.</li>
</ul></li>
<li><strong>Run the loop test.</strong> Take a 4-way set and the loop A B C D E A B C D E, five lines in four ways. LRU misses on every access, because it always evicts the line needed next. LIP keeps A, B, and C and lets D and E evict each other in the LRU way: 3 of 5 hits in steady state. MRU replacement (evict the most recently used line) and OPT also keep part of the loop. The rule: LRU's hit rate falls off a cliff as soon as the working set exceeds the associativity.</li>
<li><strong>Run the scan test.</strong> Ask whether one pass over a large array flushes the hot data:
<ul>
<li><strong>LRU, tree PLRU, NRU:</strong> yes. Every scanned line enters at MRU, so a scan of N lines per set evicts everything.</li>
<li><strong>LIP and BRRIP:</strong> no, for scans of almost any length. Scanned lines enter at the eviction position and replace one another, so the hot lines are never aged.</li>
<li><strong>SRRIP:</strong> only for short scans. Whenever no line has RRPV 3, every RRPV in the set goes up, hot lines included. In a 4-way set with 2 hot lines at RRPV 0, the hot lines reach RRPV 3 after three such rounds, and the 7th scan line to that set evicts one. SRRIP keeps the hot data only if it is reused during the scan or the scan is short. That is why DRRIP adds BRRIP.</li>
</ul></li>
<li><strong>Random has no pathological pattern.</strong> No trace drives it to zero hits the way the loop test does for LRU: on a loop just larger than the set, each line survives some evictions by chance. It gives up LRU's edge when a hot line must survive among lines that aren't reused, since it is as likely to evict the hot line as any other. It is cheap (one LFSR for the cache), competitive on thrashing patterns, and close to LRU in large, highly associative caches.</li>
<li><strong>Know which policies are stack algorithms.</strong> In a stack algorithm (Mattson et al., 1970) the contents of a smaller cache are always a subset of a larger one's on the same trace, so adding capacity never adds misses. LRU and OPT are stack algorithms, and in a set-associative cache the property holds per set: adding ways while keeping the number of sets fixed never hurts. It says nothing about raising associativity at a fixed capacity, which changes the set mapping. FIFO is not a stack algorithm and can show Belady's anomaly (Belady, Nelson, and Shedler, 1969), where more ways give more misses on some traces.</li>
<li><strong>Measure against OPT.</strong> <a href="#/cache-replacement/opt">Belady's OPT</a> (MIN in his 1966 paper) evicts the line whose next use is furthest in the future and gives the fewest misses on any trace. For any policy, ask how far it is from OPT on the pattern at hand. <a href="#/cache-replacement/hawkeye">Hawkeye</a> (Jain and Lin, ISCA 2016) trains its predictor by running OPT on past accesses to sampled sets.</li>
<li><strong>When the pattern is unknown, let sets vote.</strong> <a href="#/cache-replacement/dip">Set dueling</a> in DIP and DRRIP dedicates a few leader sets to each policy (32 each in the papers) and a 10-bit counter picks the one with fewer misses for all other sets. The hardware doesn't know the pattern ahead of time, so it measures it.</li>
<li><strong>Match the write policy to the reuse of written data.</strong> Write-back with write-allocate wins when written lines are read or written again soon. Large streaming writes, such as memcpy targets and framebuffers, favor <a href="#/cache-write/nwa">no-write-allocate or non-temporal stores</a>. These skip the read-for-ownership that would fetch each line only to overwrite it, and they keep the stream from evicting useful data.</li>
</ol>

<h3 id="sec-math">The Math</h3>
<ul>
<li><strong>True LRU state:</strong> log<sub>2</sub>(N!) bits per set at minimum: 8 ways → 16 bits, 16 ways → 45 bits. Practical implementations use more.</li>
<li><strong>Tree PLRU:</strong> N − 1 bits: 7 bits for 8 ways.</li>
<li><strong>RRIP:</strong> 2 bits per line: 16 bits for 8 ways.</li>
<li><strong>NRU:</strong> 1 bit per line: 8 bits for 8 ways.</li>
<li><strong>FIFO:</strong> a log<sub>2</sub>(N)-bit pointer per set: 3 bits for 8 ways.</li>
<li><strong>SHiP:</strong> RRIP's 2 bits plus a 14-bit signature and an outcome bit per line, and a 16K × 3-bit SHCT (6 KB).</li>
</ul>
<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<ul><li><strong>Performance:</strong> can be worth as much as a sizeable capacity increase for thrashing or scanning workloads, and zero for workloads that fit.</li><li><strong>Power:</strong> state updates on every hit, small next to data access.</li><li><strong>Area:</strong> a few bits per line or set, plus predictor tables for learned policies. Usually off the hit critical path.</li></ul>
<h3 id="sec-access-pattern">By Access Pattern</h3>
<p>The patterns are the ones on <a href="#/cache-patterns">Workload Access Patterns</a>. Each entry agrees with the "Where It Helps" and "Where It Hurts" tables above.</p>
<div class="tbl"><table><tr><th>Access Pattern</th><th>Best Policies</th><th>Worst Policies</th></tr>
<tr><td><a href="#/cache-patterns/stream">Sequential streaming</a></td><td>The stream gets no hits under any policy, so choose one that keeps it from flushing other data: BRRIP, SHiP, or non-temporal hints that insert at the LRU position.</td><td>LRU, tree PLRU, and NRU: every stream line enters fully protected and pushes useful lines out.</td></tr>
<tr><td><a href="#/cache-patterns/strided">Strided access</a></td><td>LRU or tree PLRU, once padding or hashed indexing has removed the conflicts.</td><td>None stands out: when far more lines map to a set than it has ways, no policy helps. Fix the mapping instead.</td></tr>
<tr><td><a href="#/cache-patterns/hot">Small hot working sets</a></td><td>LRU or tree PLRU. Nothing needs evicting, so the cheapest policy wins.</td><td><ul><li>Random and FIFO in low-associativity caches, which can evict the hottest line</li><li>BIP, which only adds risk when everything fits</li></ul></td></tr>
<tr><td><a href="#/cache-patterns/tiled">Blocked and tiled loops</a></td><td>LRU or tree PLRU. Reuse within a tile is short-range recency.</td><td>LIP, BIP, and BRRIP: new lines start unprotected, so some are evicted before their reuse in the tile.</td></tr>
<tr><td><a href="#/cache-patterns/pointer">Pointer chasing</a></td><td><ul><li>SHiP and Hawkeye, which learn which load PCs fetch reused nodes</li><li>BRRIP or Random for repeated traversals of a structure larger than the cache</li></ul></td><td>LRU and tree PLRU on repeated traversals larger than the cache, which behave as cyclic loops.</td></tr>
<tr><td><a href="#/cache-patterns/random">Random hash lookups</a></td><td><ul><li>Uniform keys: all policies get about the same hit rate, so choose the cheapest</li><li>Skewed keys: LFU-style counters, or SRRIP with frequency priority</li></ul></td><td>PC-based predictors (SHiP, Hawkeye) gain nothing: every probe comes from the same few lookup PCs, so the reuse depends on the key, not the instruction.</td></tr>
<tr><td><a href="#/cache-patterns/ifetch">Instruction fetch</a></td><td><ul><li>L1I: LRU or tree PLRU</li><li>L2 and LLC: policies that protect code from data scans, such as EMISSARY</li></ul></td><td>LRU-like policies in a shared L2 or LLC, where data scans flush hot code.</td></tr>
<tr><td><a href="#/cache-patterns/thrash">Cyclic loops larger than the cache</a></td><td>LIP, BIP, and BRRIP, which keep a fixed part of the loop, or DIP and DRRIP, which choose them automatically. Random also beats LRU.</td><td>LRU, tree PLRU, FIFO, and SRRIP: each line is evicted just before its reuse, so they get no hits.</td></tr>
<tr><td><a href="#/cache-patterns/scan">Hot data plus scans</a></td><td>SRRIP (a new line must be reused before it outranks the hot set), BRRIP, SHiP, Hawkeye, and LFU.</td><td>LRU, tree PLRU, and NRU, which give scans no protection, and FIFO, which evicts the hottest line every N fills.</td></tr>
<tr><td><a href="#/cache-patterns/shared">Shared and producer-consumer data</a></td><td>No policy decides the shared lines' misses. The coherence protocol does, through cache-to-cache forwarding and directory latency.</td><td>In an inclusive LLC, policies that age unused lines fast (BRRIP) can evict the cores' private hot data, which never hits in the LLC, and back-invalidate it.</td></tr>
</table></div>
<h3 id="sec-workload">By Workload</h3>
<div class="tbl"><table><tr><th>Workload</th><th>Effect</th></tr>
<tr><td>Compute-bound</td><td>No effect, since everything fits.</td></tr>
<tr><td>Large code footprint</td><td>Matters in L2/LLC. Code competes with data, and protecting hot code helps the frontend.</td></tr>
<tr><td>Branch-heavy integer</td><td>Small to moderate gains.</td></tr>
<tr><td>Blocked numerics</td><td>LRU works well when tiles fit, so there is little to gain.</td></tr>
<tr><td>ML inference</td><td>Streaming weights pollute LRU caches. Insertion-at-LRU keeps activations resident.</td></tr>
<tr><td>Multithreaded shared data</td><td>One streaming thread can evict everyone's data in a shared LLC. RRIP or partitioning protects the others.</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>A 4-entry fully associative cache sees the repeating pattern A B C D E A B C D E. What's the hit rate with LRU? With LRU insertion (new lines inserted at the LRU position, promoted to MRU on a hit)?</p>`,
        a: `<ol><li>LRU: each access evicts the line needed four accesses later, the next one in the cycle. <strong>0% hits.</strong></li><li>LRU insertion: after A B C D fill, E evicts D and is inserted at LRU. A, B, C then hit and move to MRU. D misses and evicts E (still at LRU), and E misses and evicts D.</li><li>Steady state: A, B, and C hit, and D and E miss. <strong>3 / 5 = 60% hits.</strong> Keeping part of a too-large working set beats losing all of it.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>What is Belady's optimal policy, why can't hardware implement it, and how do modern policies approximate it?</p>`,
        a: `<p>Belady's OPT evicts the line whose next use is furthest in the future. It gives the minimum possible misses but needs future knowledge. Approximations: RRIP predicts re-reference distance with a small counter per line and inserts new lines as "distant" for scan resistance. Hawkeye replays recent history to compute what OPT would have done and trains a PC-based predictor to classify loads as cache-friendly or cache-averse.</p>`
      }
    ]
  }
},

{
  id: "cache-write",
  region: "ctr",
  title: "Write Policies",
  sections: [
    { id: "changes", label: "What It Changes" },
    { id: "wb", label: "Write-Back" },
    { id: "wt", label: "Write-Through" },
    { id: "wa", label: "Write-Allocate" },
    { id: "nwa", label: "No-Write-Allocate and Non-Temporal Stores" },
    { id: "wc", label: "Write-Combining Buffers" },
    { id: "math", label: "The Math" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "workload", label: "By Workload" }
  ],
  body: `
<h3 id="sec-changes">What It Changes</h3>
<ul>
<li><strong>Write-back vs. write-through:</strong> whether a store updates only the cache (written back on eviction) or also the next level immediately.</li>
<li><strong>Write-allocate vs. no-write-allocate:</strong> whether a store miss brings the line into the cache.</li>
<li><strong>Write-combining buffers</strong> merge stores to the same line before sending them out.</li>
</ul>

<h3 id="sec-wb">Write-Back</h3>
<p><strong>Motivation.</strong> Stores to the same line are absorbed by the cache and reach the next level once, at eviction. That saves bandwidth and energy for every line written more than once.</p>
<p><strong>How it works.</strong> A store updates the cached line and sets its dirty bit. When a dirty line is evicted, it is written to the next level. A clean line is simply dropped.</p>
<p><strong>Example.</strong> A loop that adds 1,000 values into one 8-byte accumulator in memory makes 1,000 stores. Write-back sends one 64-byte line to L2 when the line is eventually evicted. Write-through would send 1,000 8-byte writes.</p>
<p><strong>Implementation.</strong> A dirty bit per line (or per sector), a writeback buffer that holds victims while the new line fills, and ECC rather than parity, since a dirty line is the only copy of its data. The coherence protocol must be able to fetch dirty data from the owning cache.</p>
<h4>Where Write-Back Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Repeated stores to the same lines: accumulators, stack frames, hot objects</li><li><a href="#/cache-patterns/tiled">Tiled loops</a> whose output tile stays in cache while it accumulates</li></ul></td><td><ul><li>DGEMM's C tile</li><li>531.deepsjeng_r's search-state updates</li><li>500.perlbench_r's stack and heap updates</li></ul></td></tr></table></div>
<h4>Where Write-Back Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/shared">Producer-consumer data</a>, where the dirty line must be fetched from the producer's cache by every consumer</li><li>Bulk output written once, which is evicted dirty after a pointless stay</li></ul></td><td><ul><li>PARSEC dedup's pipeline queues</li><li>Large <code>memset</code> calls</li></ul></td></tr></table></div>

<h3 id="sec-wt">Write-Through</h3>
<p><strong>Motivation.</strong> The next level always has current data. The cache never holds the only copy, so it needs only parity, and coherence is simpler because remote requests never need data from it.</p>
<p><strong>How it works.</strong> Every store updates the cache (if the line is present) and is also sent to the next level, usually through a store-merging buffer that combines stores to the same line first.</p>
<p><strong>Example.</strong> AMD's Bulldozer made its L1D write-through to the L2, with a 4 KB write-coalescing cache between them to absorb repeated stores. IBM's POWER cores also use store-through L1 data caches. GPU L1 caches are usually write-through for global memory.</p>
<p><strong>Implementation.</strong> Parity per line, no dirty bits, a store-merging buffer, and an L2 (or coalescing cache) that can absorb the store bandwidth of the core.</p>
<h4>Where Write-Through Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Read-mostly access with few stores</li><li><a href="#/cache-patterns/shared">Shared data</a> read by other cores soon after it is written</li></ul></td><td><ul><li>505.mcf_r</li><li>GPU kernels that write results once</li><li>Producer-consumer queues between cores</li></ul></td></tr></table></div>
<h4>Where Write-Through Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Repeated stores that rewrite the same lines</li><li>Stack-heavy code with many spills and reloads</li></ul></td><td><ul><li>500.perlbench_r</li><li>Histogram and counter updates</li><li>Accumulating GEMM output tiles</li></ul></td></tr></table></div>

<h3 id="sec-wa">Write-Allocate</h3>
<p><strong>Motivation.</strong> A store to a line is often followed by more loads and stores to the same line. Bringing the line in on a store miss makes those hits.</p>
<p><strong>How it works.</strong> A store miss fetches the line with a read-for-ownership (RFO) request, which also invalidates other cores' copies. The store then merges into the line in the cache.</p>
<p><strong>Example.</strong> A <code>memset</code> of 256 MB with ordinary stores reads 256 MB from memory through RFOs and later writes 256 MB back: 512 MB of traffic to write 256 MB.</p>
<p><strong>Implementation.</strong> The store waits in the store buffer while the RFO completes, then writes into the filled line. Some designs detect stores that will overwrite a whole line and skip the read: Intel's fast-string <code>rep stosb</code> and <code>rep movsb</code> can use full-line writes that request ownership without data.</p>
<h4>Where Write-Allocate Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Read-modify-write updates</li><li>Partial-line stores followed by loads to the same line</li><li>Small working sets where the written lines are reused</li></ul></td><td><ul><li>Hash-table inserts and updates</li><li>Histograms</li><li>525.x264_r's reconstructed-frame updates</li></ul></td></tr></table></div>
<h4>Where Write-Allocate Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/stream">Streaming writes</a> of full lines that are never read back soon: the RFO doubles the traffic</li><li>Output buffers larger than the cache, which also evict useful data</li></ul></td><td><ul><li>Large <code>memset</code> and <code>memcpy</code> destinations</li><li>519.lbm_r writing its destination grid each time step</li><li>STREAM copy and triad outputs</li></ul></td></tr></table></div>

<h3 id="sec-nwa">No-Write-Allocate and Non-Temporal Stores</h3>
<p><strong>Motivation.</strong> Data written once and not read soon shouldn't cost a read or occupy the cache. Sending it straight to memory halves the traffic of a streaming write and leaves the cache to useful data.</p>
<p><strong>How it works.</strong> A store miss doesn't allocate: the data goes to the next level, usually through write-combining buffers. On x86, non-temporal stores (<code>movntdq</code>, <code>vmovntps</code>) request this per instruction, and also evict the line from the caches if it is present. They are weakly ordered, so code needs an <code>sfence</code> before publishing the data to other threads.</p>
<p><strong>Example.</strong> The 256 MB <code>memset</code> above, done with non-temporal stores: 256 MB of writes and no reads, half the traffic. STREAM results are reported with and without them for this reason.</p>
<p><strong>Implementation.</strong> Stores bypass allocation and gather in write-combining buffers. Full lines go out as single writes. A partial line must be written with byte enables, and memory with ECC then needs a read-modify-write.</p>
<h4>Where Non-Temporal Stores Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li><a href="#/cache-patterns/stream">Large output buffers</a> written once, in full lines</li><li>Writes from one stage that the next stage won't read for a long time</li></ul></td><td><ul><li><code>memset</code> and <code>memcpy</code> larger than the LLC</li><li>519.lbm_r's destination grid</li><li>Video frames written for display or encoding</li></ul></td></tr></table></div>
<h4>Where Non-Temporal Stores Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Data read back soon, which must now come from DRAM</li><li>Partial-line or scattered writes, which flush half-filled buffers</li><li>Output buffers that fit in the cache</li></ul></td><td><ul><li>A 64 KB <code>memcpy</code> whose destination is used right away</li><li>Scatter updates in sparse codes</li><li>Small message buffers in RPC frameworks</li></ul></td></tr></table></div>

<h3 id="sec-wc">Write-Combining Buffers</h3>
<p><strong>Motivation.</strong> Sending each store separately wastes bandwidth on headers and partial transfers. Gathering stores to the same line and sending one full line uses the bus efficiently.</p>
<p><strong>How it works.</strong> Each buffer holds one line's data and a byte mask. Stores to that line merge into it. When the line is complete, or the buffer is needed for another line, or a fence arrives, the buffer is written out: as one full-line write if every byte is valid, otherwise as partial writes.</p>
<p><strong>Example.</strong> Intel cores use the L1D fill buffers as write-combining buffers for non-temporal stores and for memory mapped as write-combining, such as a GPU frame buffer. Sandy Bridge had 10 of them, so a loop writing 12 output arrays with non-temporal stores keeps evicting partly filled buffers.</p>
<p><strong>Implementation.</strong> A small fully associative array of line-sized buffers with byte masks, an address compare per buffer for each store, and logic to evict on full, on fence, or on pressure. It is shared with miss handling, so heavy non-temporal store traffic competes with load misses.</p>
<h4>Where Write-Combining Helps</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Sequential stores that fill whole lines</li><li>Writes to device memory mapped as write-combining</li><li>A few output streams at a time</li></ul></td><td><ul><li>Non-temporal <code>memcpy</code></li><li>Graphics drivers filling GPU command and vertex buffers</li><li>STREAM with non-temporal stores</li></ul></td></tr></table></div>
<h4>Where Write-Combining Hurts</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>More concurrent output streams than buffers</li><li>Scattered stores to many different lines</li><li>Stores interleaved with frequent fences, which flush buffers before they fill</li></ul></td><td><ul><li>Stencil codes writing 12 or more output arrays with non-temporal stores</li><li>Scatter phases of radix sort</li><li>Lock-heavy server code that fences on every release</li></ul></td></tr></table></div>
<h3 id="sec-math">The Math</h3>
<p>For write-through, traffic ∝ number of stores. For write-back, traffic ∝ dirty evictions. With write-allocate, a store miss to a line that is fully overwritten still costs a read: a full-line write is 2× the traffic unless the hardware detects it.</p>
<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<ul><li><strong>Write-back:</strong> least traffic and energy, but needs dirty bits and more careful coherence and error correction.</li><li><strong>Write-through:</strong> simpler, but bandwidth and energy grow with store count.</li><li><strong>Write-combining:</strong> a small buffer area that saves a lot of bandwidth.</li></ul>
<h3 id="sec-workload">By Workload</h3>
<div class="tbl"><table><tr><th>Workload</th><th>Effect</th></tr>
<tr><td>Compute-bound</td><td>Little effect.</td></tr>
<tr><td>Pointer chasing</td><td>Mostly reads, so little effect.</td></tr>
<tr><td>Streaming</td><td>Large effect: output arrays written once should bypass allocation (non-temporal stores).</td></tr>
<tr><td>Large code footprint</td><td>No effect on instruction fetch.</td></tr>
<tr><td>Branch-heavy integer</td><td>Write-back absorbs repeated updates to hot data.</td></tr>
<tr><td>Blocked numerics</td><td>Write-back keeps the output tile in cache while it accumulates.</td></tr>
<tr><td>ML inference</td><td>Activation outputs are rewritten repeatedly, so write-back is essential.</td></tr>
<tr><td>Multithreaded shared data</td><td>Dirty lines must be supplied by their owner on a remote read. Write-through to a shared level can simplify sharing at a bandwidth cost.</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>A loop stores 1 GB once and never reads it back. Compare memory traffic with write-allocate versus no-write-allocate (or non-temporal stores).</p>`,
        a: `<ol><li>Write-allocate: each line is first read from memory (1 GB read), then written back when evicted (1 GB written): <strong>2 GB</strong> of traffic.</li><li>No-write-allocate or non-temporal stores: writes go straight out through write-combining buffers: <strong>1 GB</strong>.</li><li>Half the traffic, and the cache isn't polluted with lines nobody reads.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Why are L1 data caches almost always write-back, while some designs make L1 write-through to an L2?</p>`,
        a: `<p>Write-back absorbs repeated stores to the same line, saving bandwidth and energy. Write-through to L2 simplifies coherence and error handling: L1 lines are never dirty, so the L2 always has current data and L1 can use simple parity. It works only if the L2 can absorb the store bandwidth, usually with a store-merging buffer between them.</p>`
      }
    ]
  }
},

{
  id: "cache-banking",
  region: "ctr",
  title: "Banking and Bank Size",
  sections: [
    { id: "why", label: "Why Caches Are Banked" },
    { id: "timing", label: "Single-Cycle and Two-Cycle Bank Access" },
    { id: "conflicts", label: "Bank Conflicts" },
    { id: "configs", label: "Bank Configurations" },
    { id: "few", label: "Few, Large Banks" },
    { id: "many", label: "Many, Small Banks" },
    { id: "slices", label: "Distributed LLC Slices" },
    { id: "ports", label: "Multiporting and Replication" },
    { id: "math", label: "The Math" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "workload", label: "By Workload" }
  ],
  body: `
<h3 id="sec-why">Why Caches Are Banked</h3>
<p>A large SRAM array is slow, power-hungry, and single-ported, and each cost grows with the array's size:</p>
<ul>
<li><strong>Wordlines:</strong> delay grows with the square of the columns a wordline crosses.</li>
<li><strong>Bitlines:</strong> delay grows linearly with the rows hanging on a bitline.</li>
<li><strong>Energy:</strong> every read swings a bitline in every column of the row, so read energy grows with rows × columns.</li>
<li><strong>Ports:</strong> a single-ported array has one decoder and one set of sense amplifiers, so it serves one access at a time (see <a href="#/cache-banking/ports">Multiporting and Replication</a> for adding ports instead).</li>
</ul>
<p><a href="#/sram-array-size">How Array Size Sets Delay and Energy</a>, in the SRAM vs. DRAM region, works through the physics behind each of these, and <a href="#/sram-banks">Splitting the Array into Banks</a> covers what one bank activation costs and how a copy of the data in flops can skip it.</p>
<p>Banking attacks all four at once. The array is cut into independent banks, and each bank gets its own decoder, sense amplifiers, and precharge logic. A few address bits pick the bank, and only that bank switches:</p>
<div class="tbl"><svg viewBox="0 0 680 352" role="img" aria-label="A 32 KB data array built two ways. On the left, one monolithic array of 512 rows by 512 columns with one row decoder and one row of sense amplifiers. Every access drives a wordline that crosses 512 cells and bitlines loaded by 512 cells, and the array serves one access per cycle. On the right, 16 banks of 2 KB, each 128 rows by 128 columns with its own decoder and sense amplifiers. Bank 1 serves port 0 and bank 9 serves port 1 in the same cycle through a crossbar, while the other 14 banks stay idle." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" style="fill:var(--ink);font-size:13px;font-weight:600">The same 32 KB of SRAM as one array or as 16 banks</text>
<text x="0" y="40" style="fill:var(--ink);font-size:12px;font-weight:600">Monolithic: 512 rows × 512 columns</text>
<rect x="0" y="54" width="24" height="210" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:1"/>
<text transform="translate(16,159) rotate(-90)" text-anchor="middle" style="fill:var(--muted);font-size:10px">row decoder</text>
<rect x="28" y="54" width="262" height="210" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/>
<rect x="28" y="268" width="262" height="20" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:1"/>
<text x="159" y="282" text-anchor="middle" style="fill:var(--muted);font-size:10px">sense amplifiers and column mux</text>
<path d="M28,120H290" style="fill:none;stroke:var(--trace);stroke-width:2.5"/>
<text x="130" y="112" text-anchor="middle" style="fill:var(--trace);font-size:10px">wordline: crosses 512 cells</text>
<path d="M250,54V264" style="fill:none;stroke:var(--accent-red);stroke-width:2;stroke-dasharray:5 3"/>
<text x="244" y="210" text-anchor="end" style="fill:var(--accent-red);font-size:10px">bitline: 512 cells</text>
<text x="244" y="223" text-anchor="end" style="fill:var(--accent-red);font-size:10px">hang on it</text>
<text x="145" y="318" text-anchor="middle" style="fill:var(--muted);font-size:11px">1 access per cycle, and every access</text>
<text x="145" y="332" text-anchor="middle" style="fill:var(--muted);font-size:11px">charges the long lines</text>
<text x="340" y="40" style="fill:var(--ink);font-size:12px;font-weight:600">Banked: 16 banks of 128 rows × 128 columns</text>
<rect x="340" y="54" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="54" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="94" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="384" y="77" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 0</text>
<rect x="425" y="54" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="434" y="54" width="70" height="38" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="434" y="94" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="469" y="70" text-anchor="middle" style="fill:var(--ink);font-size:10px">bank 1</text>
<text x="469" y="84" text-anchor="middle" style="fill:var(--trace);font-size:10px;font-weight:600">→ port 0</text>
<rect x="510" y="54" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="54" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="94" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="554" y="77" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 2</text>
<rect x="595" y="54" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="54" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="94" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="639" y="77" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 3</text>
<rect x="340" y="106" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="106" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="146" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="384" y="129" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 4</text>
<rect x="425" y="106" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="434" y="106" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="434" y="146" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="469" y="129" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 5</text>
<rect x="510" y="106" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="106" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="146" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="554" y="129" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 6</text>
<rect x="595" y="106" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="106" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="146" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="639" y="129" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 7</text>
<rect x="340" y="158" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="158" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="198" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="384" y="181" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 8</text>
<rect x="425" y="158" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="434" y="158" width="70" height="38" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="434" y="198" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="469" y="174" text-anchor="middle" style="fill:var(--ink);font-size:10px">bank 9</text>
<text x="469" y="188" text-anchor="middle" style="fill:var(--trace);font-size:10px;font-weight:600">→ port 1</text>
<rect x="510" y="158" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="158" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="198" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="554" y="181" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 10</text>
<rect x="595" y="158" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="158" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="198" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="639" y="181" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 11</text>
<rect x="340" y="210" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="210" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="349" y="250" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="384" y="233" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 12</text>
<rect x="425" y="210" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="434" y="210" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="434" y="250" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="469" y="233" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 13</text>
<rect x="510" y="210" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="210" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="519" y="250" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="554" y="233" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 14</text>
<rect x="595" y="210" width="7" height="38" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="210" width="70" height="38" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.8"/>
<rect x="604" y="250" width="70" height="6" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:0.8"/>
<text x="639" y="233" text-anchor="middle" style="fill:var(--muted);font-size:10px">bank 15</text>
<rect x="340" y="264" width="334" height="22" rx="3" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:1"/>
<text x="507" y="279" text-anchor="middle" style="fill:var(--ink);font-size:11px">crossbar: any bank to any load port</text>
<g style="fill:var(--surface);stroke:var(--trace);stroke-width:1.5"><rect x="380" y="300" width="100" height="20" rx="3"/><rect x="534" y="300" width="100" height="20" rx="3"/></g>
<path d="M430,286V300M584,286V300" style="fill:none;stroke:var(--trace);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px" text-anchor="middle"><text x="430" y="314">port 0</text><text x="584" y="314">port 1</text></g>
<text x="507" y="340" text-anchor="middle" style="fill:var(--muted);font-size:11px">2 accesses per cycle when they pick different banks</text>
</svg></div>
<ul>
<li><strong>Speed:</strong> in the figure, each bank's wordline crosses 128 cells instead of 512 (4× shorter, about 16× less wordline RC delay), and each bitline carries 128 cells instead of 512 (4× less capacitance).</li>
<li><strong>Energy:</strong> one bank of 16 swings its bitlines per access. The other 15 stay precharged and idle, and can be clock-gated.</li>
<li><strong>Bandwidth:</strong> two accesses to different banks proceed in the same cycle, each through its own decoder and sense amplifiers. Banking gives an L1D 2 or 3 loads per cycle with single-ported cells, and Hennessy &amp; Patterson list multibanked caches among their optimizations for cache bandwidth.</li>
</ul>
<p>A <strong>subarray</strong> and a <strong>bank</strong> are different things. Even a "monolithic" cache is physically cut into many subarrays to keep wires short (CACTI's Ndwl and Ndbl parameters), but all of them fire together to serve one access, so they help latency and not bandwidth. A bank is independently addressable: it has its own address input and can serve a different request than its neighbors in the same cycle. That independence is what costs a crossbar, conflict detection, and the problems below.</p>

<h3 id="sec-timing">Single-Cycle and Two-Cycle Bank Access</h3>
<p>Banking only adds bandwidth if a bank is free when the next access to it arrives. How long a bank stays busy after an access starts is its <strong>bank busy time</strong> (Hennessy &amp; Patterson use the term for vector memory banks, and it applies the same way to cache banks).</p>
<ul>
<li><strong>Single-cycle bank access:</strong> decode, wordline, bitline sensing, and precharge all fit in one core cycle. The bank is free again the next cycle, so the only conflict is two accesses to the same bank <em>in the same cycle</em>.</li>
<li><strong>Two-cycle bank access:</strong> at high clock rates the bank can't finish in one cycle. The pipeline can latch the decoded wordline and give sensing its own stage, but the bitlines must be precharged before the next read on them, so a bank often can't start a new access every cycle. With a busy time of 2 cycles, an access conflicts with anything sent to its bank in the same cycle <em>or the cycle after</em>:</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 372" role="img" aria-label="A 4-bank toy cache with 2 load ports. Loads A and B issue in cycle 0 to banks 0 and 1, C and D in cycle 1 to banks 0 and 2, E and F in cycle 2 to banks 3 and 1. With a 1-cycle bank busy time every load gets its bank on the cycle it issues and the last access ends in cycle 2. With a 2-cycle busy time, A holds bank 0 through cycle 1, so C, which issued in cycle 1, must wait until cycle 2, even though A and C never issued in the same cycle. The last access ends in cycle 3." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" style="fill:var(--ink);font-size:12px;font-weight:600">4-bank toy with 2 load ports: A and B issue in cycle 0, C and D in cycle 1, E and F in cycle 2</text>
<text x="0" y="46" style="fill:var(--ink);font-size:12px;font-weight:600">Case 1: 1-cycle bank busy time</text>
<text x="119" y="64" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 0</text>
<text x="199" y="64" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 1</text>
<text x="279" y="64" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 2</text>
<text x="359" y="64" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 3</text>
<text x="439" y="64" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 4</text>
<text x="0" y="87" style="fill:var(--muted);font-size:10px">bank 0</text>
<rect x="80" y="72" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="72" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="72" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="72" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="72" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="113" style="fill:var(--muted);font-size:10px">bank 1</text>
<rect x="80" y="98" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="98" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="98" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="98" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="98" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="139" style="fill:var(--muted);font-size:10px">bank 2</text>
<rect x="80" y="124" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="124" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="124" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="124" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="124" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="165" style="fill:var(--muted);font-size:10px">bank 3</text>
<rect x="80" y="150" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="150" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="150" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="150" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="150" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="80" y="72" width="78" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="119" y="87" text-anchor="middle" style="fill:var(--ink);font-size:11px">A</text>
<rect x="80" y="98" width="78" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="119" y="113" text-anchor="middle" style="fill:var(--ink);font-size:11px">B</text>
<rect x="160" y="72" width="78" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="199" y="87" text-anchor="middle" style="fill:var(--ink);font-size:11px">C</text>
<rect x="160" y="124" width="78" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="199" y="139" text-anchor="middle" style="fill:var(--ink);font-size:11px">D</text>
<rect x="240" y="150" width="78" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="279" y="165" text-anchor="middle" style="fill:var(--ink);font-size:11px">E</text>
<rect x="240" y="98" width="78" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="279" y="113" text-anchor="middle" style="fill:var(--ink);font-size:11px">F</text>
<text x="496" y="86" style="fill:var(--ink);font-size:11px;font-weight:600">No waits.</text>
<text x="496" y="101" style="fill:var(--muted);font-size:11px">A and C use bank 0 in</text>
<text x="496" y="116" style="fill:var(--muted);font-size:11px">back-to-back cycles with</text>
<text x="496" y="131" style="fill:var(--muted);font-size:11px">no conflict, because the</text>
<text x="496" y="146" style="fill:var(--muted);font-size:11px">bank is free again the</text>
<text x="496" y="161" style="fill:var(--muted);font-size:11px">cycle after an access.</text>
<text x="0" y="206" style="fill:var(--ink);font-size:12px;font-weight:600">Case 2: 2-cycle bank busy time</text>
<text x="119" y="224" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 0</text>
<text x="199" y="224" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 1</text>
<text x="279" y="224" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 2</text>
<text x="359" y="224" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 3</text>
<text x="439" y="224" text-anchor="middle" style="fill:var(--muted);font-size:10px">cycle 4</text>
<text x="0" y="247" style="fill:var(--muted);font-size:10px">bank 0</text>
<rect x="80" y="232" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="232" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="232" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="232" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="232" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="273" style="fill:var(--muted);font-size:10px">bank 1</text>
<rect x="80" y="258" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="258" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="258" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="258" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="258" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="299" style="fill:var(--muted);font-size:10px">bank 2</text>
<rect x="80" y="284" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="284" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="284" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="284" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="284" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="325" style="fill:var(--muted);font-size:10px">bank 3</text>
<rect x="80" y="310" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="160" y="310" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="240" y="310" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="320" y="310" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="400" y="310" width="78" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="80" y="232" width="158" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="159" y="247" text-anchor="middle" style="fill:var(--ink);font-size:11px">A</text>
<rect x="80" y="258" width="158" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="159" y="273" text-anchor="middle" style="fill:var(--ink);font-size:11px">B</text>
<rect x="240" y="232" width="158" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="319" y="247" text-anchor="middle" style="fill:var(--ink);font-size:11px">C (waited)</text>
<rect x="160" y="284" width="158" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="239" y="299" text-anchor="middle" style="fill:var(--ink);font-size:11px">D</text>
<rect x="240" y="310" width="158" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="319" y="325" text-anchor="middle" style="fill:var(--ink);font-size:11px">E</text>
<rect x="240" y="258" width="158" height="22" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="319" y="273" text-anchor="middle" style="fill:var(--ink);font-size:11px">F</text>
<text x="496" y="246" style="fill:var(--ink);font-size:11px;font-weight:600">C waits 1 cycle.</text>
<text x="496" y="261" style="fill:var(--muted);font-size:11px">C issued in cycle 1, but</text>
<text x="496" y="276" style="fill:var(--muted);font-size:11px">A holds bank 0 through</text>
<text x="496" y="291" style="fill:var(--muted);font-size:11px">cycle 1. Loads now clash</text>
<text x="496" y="306" style="fill:var(--muted);font-size:11px">across adjacent cycles,</text>
<text x="496" y="321" style="fill:var(--muted);font-size:11px">not just within one.</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="350" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="360">bank busy with that load</text><rect x="190" y="350" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="212" y="360">load delayed by a busy bank</text></g>
</svg></div>
<p>A longer busy time widens the conflict window. With k accesses per cycle, B banks, and a busy time of t cycles, a new access competes with the k × t − 1 others in flight:</p>
<ul>
<li><strong>Where k × t comes from:</strong> <a href="#/math-little">Little's law</a>. Accesses arrive at k accesses/cycle and each holds a bank for t cycles, so on average k accesses/cycle × t cycles = k × t accesses keep some bank busy.</li>
<li><strong>Where the − 1 comes from:</strong> the new access is one of the k × t, and it doesn't compete with itself.</li>
<li><strong>When it holds:</strong> Little's law assumes a steady state where all k accesses/cycle get through. A stalled access stays in flight longer, or the core issues fewer, so k × t − 1 is the no-stall count. It's accurate when conflicts are rare and drifts as they become common.</li>
</ul>
<p>Each of those others hits the new access's bank with probability 1/B, so for random addresses:</p>
<div class="math">\\[ P(\\text{conflict}) \\approx 1 - \\left(1 - \\frac{1}{B}\\right)^{k \\times t - 1} \\]</div>
<p>The derivation counts the ways to avoid a conflict and subtracts from 1:</p>
<ol>
<li><strong>One other access:</strong> it picks one of B banks uniformly, and B − 1 of them are not the new access's bank, so it misses that bank with probability \\( \\frac{B - 1}{B} = 1 - \\frac{1}{B} \\).</li>
<li><strong>All k × t − 1 others:</strong> treating their bank choices as independent, the chance that every one of them misses the bank is the product of their individual chances, \\( \\left(1 - \\frac{1}{B}\\right)^{k \\times t - 1} \\).</li>
<li><strong>Conflict:</strong> a conflict means at least one of them hits the bank, which is the complement of step 2, \\( 1 - \\left(1 - \\frac{1}{B}\\right)^{k \\times t - 1} \\).</li>
</ol>
<p>The ≈ covers two simplifications. First, the in-flight accesses aren't truly independent, because accesses that are already in flight without a stall must sit in different banks from one another. Second, the no-stall count of k × t − 1 is itself approximate, as noted above. When (k × t − 1) / B is small, the formula is close to (k × t − 1) / B, the expected number of accesses that land on the same bank.</p>
<ul>
<li>16 banks, 2 accesses/cycle, 1-cycle busy time: 1 − (15/16)<sup>1</sup> ≈ 6.3%.</li>
<li>16 banks, 2 accesses/cycle, 2-cycle busy time: 1 − (15/16)<sup>3</sup> ≈ 17.6%, almost 3× worse.</li>
</ul>
<p>The bank count also sets a hard floor on throughput: B banks with busy time t serve at most B / t accesses per cycle. Even a perfectly spread stream at 2 loads per cycle needs at least 4 banks once t = 2 cycles, and in practice several times that to keep random conflicts rare.</p>
<p>Some accesses hold a bank for two cycles even in a single-cycle design:</p>
<ul>
<li><strong>Line-split loads:</strong> a load that crosses a 64 B line boundary needs two line reads, which the cache does as two passes (Intel's "cache-line split").</li>
<li><strong>Partial stores under ECC:</strong> when ECC covers 8 bytes, a 1-byte store must read the 8 bytes, merge, recompute the code, and write back. The read-modify-write occupies the bank for two accesses.</li>
<li><strong>Wide accesses:</strong> a 32 B vector load in a cache with 8 B banks uses 4 banks at once, which a scalar load to any of them then conflicts with.</li>
<li><strong>Fills:</strong> writing a 64 B line from L2 into 8 B banks touches 8 of the 16 banks in the same cycle, so loads that cycle wait.</li>
</ul>

<h3 id="sec-conflicts">Bank Conflicts</h3>
<p>A <strong>bank conflict</strong> is two or more accesses that need the same bank at the same time. Only one can use the bank's single decoder and sense amplifiers, so the rest wait or replay. The hardware checks every cycle:</p>
<div class="tbl"><svg viewBox="0 0 680 252" role="img" aria-label="Bank-conflict detection in a 16-bank L1D whose bank is address bits 6 to 3. Port 0 issues a load to 0x7008 and port 1 a load to 0x9088. Both have bits 6 to 3 equal to 0001, so both want bank 1, and they are in different lines, 0x7000 and 0x9080. The comparator flags a conflict, the arbiter grants the older load on port 0, and the load on port 1 is replayed, along with any dependents already woken to use its result. A load to 0x7010 would have picked bank 2 and gone through in parallel." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrBank" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="0" y="14" style="fill:var(--ink);font-size:13px;font-weight:600">16 banks of 8 B, bank = address bits 6–3</text>
<rect x="0" y="40" width="150" height="40" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/>
<text x="10" y="56" style="fill:var(--ink);font-size:11px;font-weight:600">port 0: load 0x7008</text>
<text x="10" y="72" style="fill:var(--muted);font-size:10px">line 0x7000</text>
<text x="162" y="56" style="fill:var(--muted);font-size:11px">bits 6–3 = <tspan style="fill:var(--accent-red);font-weight:600;font-family:var(--mono)">0001</tspan></text>
<text x="162" y="72" style="fill:var(--ink);font-size:11px">→ bank 1</text>
<rect x="0" y="110" width="150" height="40" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1"/>
<text x="10" y="126" style="fill:var(--ink);font-size:11px;font-weight:600">port 1: load 0x9088</text>
<text x="10" y="142" style="fill:var(--muted);font-size:10px">line 0x9080</text>
<text x="162" y="126" style="fill:var(--muted);font-size:11px">bits 6–3 = <tspan style="fill:var(--accent-red);font-weight:600;font-family:var(--mono)">0001</tspan></text>
<text x="162" y="142" style="fill:var(--ink);font-size:11px">→ bank 1</text>
<g style="fill:none;stroke:var(--muted);stroke-width:1.5"><path d="M290,60 H320 V88 H352" marker-end="url(#arrBank)"/><path d="M290,130 H320 V108 H352" marker-end="url(#arrBank)"/><path d="M482,98 H510" marker-end="url(#arrBank)"/></g>
<rect x="354" y="70" width="128" height="56" rx="3" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:1"/>
<g style="fill:var(--ink);font-size:11px" text-anchor="middle"><text x="418" y="88">same bank bits?</text><text x="418" y="103">different lines?</text><text x="418" y="118" style="fill:var(--accent-red);font-weight:600">both yes: conflict</text></g>
<rect x="512" y="70" width="162" height="56" rx="3" style="fill:var(--pad-soft);stroke:var(--rule);stroke-width:1"/>
<g style="fill:var(--ink);font-size:11px" text-anchor="middle"><text x="593" y="94">arbiter</text><text x="593" y="110">older load wins</text></g>
<g style="fill:none;stroke:var(--muted);stroke-width:1.5"><path d="M560,126 V138 H487 V150" marker-end="url(#arrBank)"/><path d="M630,126 V150" marker-end="url(#arrBank)"/></g>
<rect x="420" y="152" width="134" height="40" rx="3" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:2"/>
<text x="487" y="168" text-anchor="middle" style="fill:var(--accent-green);font-size:11px;font-weight:600">port 0 reads bank 1</text><text x="487" y="184" text-anchor="middle" style="fill:var(--muted);font-size:10px">normal hit latency</text>
<rect x="570" y="152" width="110" height="40" rx="3" style="fill:var(--surface);stroke:var(--accent-red);stroke-width:2"/>
<text x="625" y="168" text-anchor="middle" style="fill:var(--accent-red);font-size:11px;font-weight:600">port 1 replays</text><text x="625" y="184" text-anchor="middle" style="fill:var(--muted);font-size:10px">with dependents</text>
<text x="0" y="218" style="fill:var(--muted);font-size:11px">A load to 0x7010 has bits 6–3 = 0010, picks bank 2, and would have gone through alongside port 0.</text>
<text x="0" y="236" style="fill:var(--muted);font-size:11px">A second load inside line 0x7000 is usually served by the same bank read, so it doesn't count as a conflict.</text>
</svg></div>
<ol>
<li>Each port extracts its access's bank bits.</li>
<li>Comparators check every pair of ports for equal bank bits. Many designs also compare the line (or row) address, because two loads to the same line can share one bank read and don't conflict. Sandy Bridge worked this way: loads with the same bits 6–3 conflicted only if they were in different lines (Agner Fog's microarchitecture guide).</li>
<li>An arbiter grants the bank to one access, usually the oldest.</li>
<li>The loser is delayed a cycle or sent back to the scheduler to replay.</li>
</ol>
<p>The real cost is the replay, not the one cycle. An out-of-order scheduler wakes a load's dependents speculatively, assuming the L1 hit latency (4 to 5 cycles on recent cores). When the load loses a bank conflict, those dependents have already issued, so they must be cancelled and reissued too. One conflict can waste several issue slots, and Haswell removed L1D bank conflicts while serving 2 loads plus 1 store per cycle.</p>
<p>Where conflicts come from:</p>
<ul>
<li><strong>Load vs load:</strong> two loads issued together pick the same bank, the case in the figure.</li>
<li><strong>Load vs store:</strong> committed stores drain from the store buffer into the data array and need a bank too. A store-heavy loop competes with its own loads.</li>
<li><strong>Load vs fill or eviction:</strong> a fill writes a whole line from L2 across several banks. A dirty eviction must first read the victim line out of the data array into the writeback buffer, which also occupies those banks. Either one blocks loads to those banks for a cycle or more. Clean evictions only update tags and cost no bank time.</li>
<li><strong>Random collisions:</strong> with k accesses per cycle over B banks and random addresses, P(conflict) = 1 − B! / ((B − k)! × B<sup>k</sup>), the birthday problem. For 16 banks, 3 loads per cycle conflict about 18% of the time.</li>
<li><strong>Systematic collisions:</strong> far worse than random. If two arrays start at addresses that differ by a multiple of the bank span (16 banks × 8 B = 128 B on Sandy Bridge), <code>a[i]</code> and <code>b[i]</code> pick the same bank on <em>every</em> iteration, and a strided walk whose stride is a multiple of the bank span does the same.</li>
</ul>
<p>Fixes, from hardware to software:</p>
<ul>
<li>More banks, so random collisions are rarer.</li>
<li>Same-line merging, so the common case of neighboring elements is free. When two same-cycle loads share bank bits but also share a line address, they want the same 8 B chunk, so the bank does one read and both ports take their bytes from it. A real conflict then needs the same bank <em>and</em> different lines.</li>
<li>XOR-hashing upper address bits into the bank number, so aligned arrays and power-of-two strides spread out.</li>
<li>Bank prediction, letting the scheduler avoid picking two loads to the same bank together (Yoaz and colleagues, ISCA 1999).</li>
<li>Padding and offsetting arrays in software, the same fix GPU programmers use for <a href="#/gpu-smem/banks">shared-memory bank conflicts</a>.</li>
</ul>

<h3 id="sec-configs">Bank Configurations</h3>
<p>The design choice that decides which patterns conflict is <em>which address bits pick the bank</em>. The figure shows the options for a 32 KB, 8-way L1D with 64 B lines and 16 banks:</p>
<div class="tbl"><svg viewBox="0 0 680 300" role="img" aria-label="Which address bits pick the bank in a 32 KB, 8-way L1D with 64-byte lines and 64 sets, so bits 5 to 0 are the line offset, bits 11 to 6 the set index, and bits 12 and up the tag. With 16 banks, word interleaving uses bits 6 to 3, line interleaving uses bits 9 to 6, high-order interleaving uses bits 11 to 8, and XOR hashing uses bits 9 to 6 XOR bits 15 to 12." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" style="fill:var(--ink);font-size:13px;font-weight:600">32 KB, 8-way, 64 B lines, 64 sets: which bits pick 1 of 16 banks</text>
<text x="128.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">15</text>
<text x="163.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">14</text>
<text x="198.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">13</text>
<text x="233.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">12</text>
<text x="268.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">11</text>
<text x="303.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">10</text>
<text x="338.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">9</text>
<text x="373.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">8</text>
<text x="408.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">7</text>
<text x="443.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">6</text>
<text x="478.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">5</text>
<text x="513.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">4</text>
<text x="548.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">3</text>
<text x="583.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">2</text>
<text x="618.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">1</text>
<text x="653.5" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px">0</text>
<path d="M113,56 V50 H249 V56" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<text x="181" y="68" text-anchor="middle" style="fill:var(--muted);font-size:10px">tag (continues up)</text>
<path d="M253,56 V50 H459 V56" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<text x="356" y="68" text-anchor="middle" style="fill:var(--muted);font-size:10px">set index</text>
<path d="M463,56 V50 H669 V56" style="fill:none;stroke:var(--muted);stroke-width:1"/>
<text x="566" y="68" text-anchor="middle" style="fill:var(--muted);font-size:10px">line offset</text>
<text x="0" y="100" style="fill:var(--ink);font-size:11px;font-weight:600">word-interleaved</text>
<rect x="112" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="147" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="182" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="217" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="252" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="287" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="322" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="357" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="392" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="427" y="84" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="462" y="84" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="497" y="84" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="532" y="84" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="567" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="602" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="637" y="84" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="144" style="fill:var(--ink);font-size:11px;font-weight:600">line-interleaved</text>
<rect x="112" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="147" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="182" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="217" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="252" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="287" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="322" y="128" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="357" y="128" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="392" y="128" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="427" y="128" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="462" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="497" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="532" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="567" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="602" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="637" y="128" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="188" style="fill:var(--ink);font-size:11px;font-weight:600">high-order</text>
<rect x="112" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="147" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="182" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="217" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="252" y="172" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="287" y="172" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="322" y="172" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="357" y="172" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="392" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="427" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="497" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="532" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="567" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="602" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="637" y="172" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="232" style="fill:var(--ink);font-size:11px;font-weight:600">XOR-hashed</text>
<rect x="112" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:1.5"/>
<rect x="147" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:1.5"/>
<rect x="182" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:1.5"/>
<rect x="217" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:1.5"/>
<rect x="252" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="287" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="322" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="357" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="392" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="427" y="216" width="33" height="24" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="462" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="497" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="532" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="567" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="602" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<rect x="637" y="216" width="33" height="24" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="112" y="256" style="fill:var(--muted);font-size:10px">bank = bits 9–6 XOR bits 15–12</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="276" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><text x="22" y="286">bank-select bits</text><rect x="140" y="276" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:1.5"/><text x="162" y="286">upper bits XORed in</text></g>
</svg></div>
<h4>Word-Interleaved</h4>
<p><strong>How it works.</strong> The bank bits sit just above the word offset (bits 6–3 for 8 B banks), so consecutive 8 B words land in consecutive banks and one line spreads across 8 of them. Each bank stores a column of words, and a scalar load reads one bank. Sandy Bridge's L1D and NVIDIA's shared memory (32 banks of 4 B) work this way.</p>
<ul>
<li><strong>Sequential scalar loads:</strong> neighbors are in different banks, or in the same line and merged. Conflict-free.</li>
<li><strong>Wide SIMD loads:</strong> a 32 B load takes 4 banks, so two 32 B loads conflict unless they cover disjoint banks.</li>
<li><strong>Several arrays at the same alignment:</strong> <code>a[i] + b[i]</code> with page-aligned arrays picks the same bank every iteration, the worst case.</li>
<li><strong>Strides:</strong> any stride that is a multiple of the bank span (128 B here) hits one bank. Column walks of row-major matrices with a power-of-two row size do this.</li>
<li><strong>Fills:</strong> a 64 B fill writes 8 banks at once, blocking loads to half the cache for that cycle.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 216" role="img" aria-label="Word-interleaved layout: 16 bank columns. Each 64-byte line is split into eight 8-byte words. Even lines put words 0 to 7 in banks 0 to 7, odd lines in banks 8 to 15, so each bank holds one word of half the lines." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Word-interleaved: each line is spread across 8 banks</text>
<text x="95" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B0</text><text x="131" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B1</text><text x="167" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B2</text><text x="203" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B3</text><text x="239" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B4</text><text x="275" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B5</text><text x="311" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B6</text><text x="347" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B7</text><text x="383" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B8</text><text x="419" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B9</text><text x="455" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B10</text><text x="491" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B11</text><text x="527" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B12</text><text x="563" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B13</text><text x="599" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B14</text><text x="635" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B15</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">lines 0, 1</text><rect x="78" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="114" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="131" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text><rect x="150" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text><rect x="186" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="203" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text><rect x="222" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text><rect x="258" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="275" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text><rect x="294" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text><rect x="330" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="347" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text><rect x="366" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="383" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="402" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text><rect x="438" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="455" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text><rect x="474" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text><rect x="510" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="527" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text><rect x="546" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text><rect x="582" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="599" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text><rect x="618" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">lines 2, 3</text><rect x="78" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="114" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="131" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text><rect x="150" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text><rect x="186" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="203" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text><rect x="222" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text><rect x="258" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="275" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text><rect x="294" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text><rect x="330" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="347" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text><rect x="366" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="383" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="402" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text><rect x="438" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="455" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text><rect x="474" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text><rect x="510" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="527" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text><rect x="546" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text><rect x="582" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="599" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text><rect x="618" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">lines 4, 5</text><rect x="78" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="114" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="131" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text><rect x="150" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text><rect x="186" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="203" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text><rect x="222" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text><rect x="258" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="275" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text><rect x="294" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text><rect x="330" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="347" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text><rect x="366" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="383" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="402" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text><rect x="438" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="455" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text><rect x="474" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text><rect x="510" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="527" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text><rect x="546" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text><rect x="582" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="599" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text><rect x="618" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="95" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="131" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="167" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="203" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="239" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="275" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="311" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="347" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="383" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="419" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="455" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="491" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="527" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="563" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="599" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="635" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="78" y="170" text-anchor="start" style="fill:var(--muted);font-size:10px">Each 64 B line splits into 8 words (w0–w7) across 8 banks. Even lines use B0–B7, odd lines B8–B15 (bit 6).</text><text x="78" y="184" text-anchor="start" style="fill:var(--muted);font-size:10px">Each bank: 32 sets × 8 ways × 8 B = 2 KB, one word column of half the lines.</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="198" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="22" y="208">even line (bit 6 = 0)</text><rect x="158" y="198" width="16" height="12" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="180" y="208">odd line (bit 6 = 1)</text></g>
</svg></div>
<p>The ways stay together inside each bank. B0 holds word 0 of all 8 ways for its 32 sets, so a load picks the bank with bits 6–3 and the row with the set index, reads that word from every way, and the tag compare picks the hit way afterward:</p>
<div class="tbl"><svg viewBox="0 0 680 316" role="img" aria-label="Inside bank B0 of the word-interleaved L1D: one row per even set, and each row holds word 0 of all 8 ways side by side, 64 bytes. A load to set 2 reads the whole row, and an 8 to 1 way mux driven by the tag compare picks the 8 bytes of the hit way, here way 3." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Inside bank B0: one row per even set, one 8 B slice per way</text>
<text x="109" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 0</text><text x="173" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 1</text><text x="237" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 2</text><text x="301" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 3</text><text x="365" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 4</text><text x="429" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 5</text><text x="493" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 6</text><text x="557" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 7</text><text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">set 0</text><rect x="78" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="109" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="142" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="173" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="206" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="237" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="270" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="301" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="334" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="365" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="398" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="429" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="462" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="493" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="526" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="557" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">set 2 (read)</text><rect x="78" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="109" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="142" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="173" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="206" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="237" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="270" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="301" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="334" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="365" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="398" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="429" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="462" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="493" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="526" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="557" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">set 4</text><rect x="78" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="109" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="142" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="173" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="206" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="237" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="270" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="301" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="334" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="365" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="398" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="429" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="462" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="493" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="526" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="557" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><text x="109" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="173" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="237" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="301" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="365" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="429" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="493" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="557" y="148" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="0" y="170" text-anchor="start" style="fill:var(--muted);font-size:10px">set 62</text><rect x="78" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="109" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="142" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="173" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="206" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="237" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="270" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="301" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="334" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="365" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="398" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="429" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="462" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="493" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><rect x="526" y="154" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="557" y="170" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text><text x="334" y="194" text-anchor="middle" style="fill:var(--muted);font-size:10px">row 512 bits wide = 8 ways × 8 B, 32 rows = 2 KB</text><rect x="108" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M109,204 L178,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><rect x="172" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M173,204 L220.85714285714286,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><rect x="236" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M237,204 L263.7142857142857,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><rect x="300" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M301,204 L306.57142857142856,234" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/><rect x="364" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M365,204 L349.42857142857144,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><rect x="428" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M429,204 L392.2857142857143,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><rect x="492" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M493,204 L435.1428571428571,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><rect x="556" y="200" width="2" height="4" style="fill:var(--muted)"/><path d="M557,204 L478,234" style="fill:none;stroke:var(--muted);stroke-width:0.8"/><text x="0" y="220" text-anchor="start" style="fill:var(--muted);font-size:10px">64 B read out</text><path d="M158,234 H498 L438,268 H218 Z" style="fill:var(--surface);stroke:var(--ink);stroke-width:1"/><text x="328" y="255" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">8:1 way mux</text><path d="M538,251 H472" style="fill:none;stroke:var(--accent-red);stroke-width:1.5"/><path d="M472,251 l8,-4 v8 Z" style="fill:var(--accent-red)"/><text x="542" y="248" text-anchor="start" style="fill:var(--ink);font-size:10px">hit way = 3</text><text x="542" y="261" text-anchor="start" style="fill:var(--muted);font-size:10px">(tag compare)</text><path d="M328,268 V286" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/><path d="M328,292 l-4,-8 h8 Z" style="fill:var(--accent-red)"/><text x="328" y="306" text-anchor="middle" style="fill:var(--ink);font-size:10px">8 B to the load port</text>
</svg></div>
<h4>Line-Interleaved</h4>
<p><strong>How it works.</strong> The bank bits sit just above the line offset (bits 9–6), so a whole line lives in one bank and consecutive lines go to consecutive banks. Hennessy &amp; Patterson call this sequential interleaving. It suits caches whose requests are whole lines: L2s, LLC banks, and fill paths.</p>
<ul>
<li><strong>Sequential streams:</strong> consecutive lines in different banks, so a stream of line requests (prefetches, L1 misses) runs at full rate.</li>
<li><strong>Two loads to neighboring elements:</strong> same line, same bank. Free with same-line merging and a conflict without it, which is why L1Ds rarely use pure line interleaving.</li>
<li><strong>Fills and evictions:</strong> touch only one bank, leaving the other 15 free for loads. The line's 8 words sit side by side in one row, so a fill is one line-wide row access (one wordline activation for all 512 bits), not 8 word accesses that need merging. The cost is that those line-wide rows also make each load more expensive. An 8 B load activates the whole row and then column-muxes out 8 B, and with all 8 ways read in parallel that is 8 × 64 B = 512 B of row for 8 B of data.</li>
<li><strong>Strides:</strong> multiples of 16 lines × 64 B = 1 KB hit one bank, so power-of-two strides of 1 KB or more serialize.</li>
<li><strong>Many independent misses:</strong> spread across banks, good for memory-level parallelism at L2.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 206" role="img" aria-label="Line-interleaved layout: 16 bank columns, each holding whole lines. Bank b holds sets b, b plus 16, b plus 32, and b plus 48, so consecutive lines go to consecutive banks and the pattern wraps every 1 KB." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Line-interleaved: each bank holds whole lines, round-robin</text>
<text x="95" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B0</text><text x="131" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B1</text><text x="167" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B2</text><text x="203" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B3</text><text x="239" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B4</text><text x="275" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B5</text><text x="311" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B6</text><text x="347" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B7</text><text x="383" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B8</text><text x="419" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B9</text><text x="455" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B10</text><text x="491" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B11</text><text x="527" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B12</text><text x="563" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B13</text><text x="599" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B14</text><text x="635" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B15</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">sets 0–15</text><rect x="78" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0</text><rect x="114" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="131" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1</text><rect x="150" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2</text><rect x="186" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="203" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3</text><rect x="222" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S4</text><rect x="258" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="275" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S5</text><rect x="294" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S6</text><rect x="330" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="347" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S7</text><rect x="366" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="383" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S8</text><rect x="402" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="419" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S9</text><rect x="438" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="455" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S10</text><rect x="474" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="491" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S11</text><rect x="510" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="527" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S12</text><rect x="546" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="563" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S13</text><rect x="582" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="599" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S14</text><rect x="618" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="635" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S15</text>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">sets 16–31</text><rect x="78" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="95" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S16</text><rect x="114" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="131" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S17</text><rect x="150" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="167" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S18</text><rect x="186" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="203" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S19</text><rect x="222" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="239" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S20</text><rect x="258" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="275" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S21</text><rect x="294" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="311" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S22</text><rect x="330" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="347" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S23</text><rect x="366" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="383" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S24</text><rect x="402" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S25</text><rect x="438" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="455" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S26</text><rect x="474" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S27</text><rect x="510" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="527" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S28</text><rect x="546" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S29</text><rect x="582" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="599" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S30</text><rect x="618" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S31</text>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">sets 32–47</text><rect x="78" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S32</text><rect x="114" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="131" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S33</text><rect x="150" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S34</text><rect x="186" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="203" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S35</text><rect x="222" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S36</text><rect x="258" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="275" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S37</text><rect x="294" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S38</text><rect x="330" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="347" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S39</text><rect x="366" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="383" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S40</text><rect x="402" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="419" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S41</text><rect x="438" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="455" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S42</text><rect x="474" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="491" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S43</text><rect x="510" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="527" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S44</text><rect x="546" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="563" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S45</text><rect x="582" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="599" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S46</text><rect x="618" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="635" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S47</text>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">sets 48–63</text><rect x="78" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="95" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S48</text><rect x="114" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="131" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S49</text><rect x="150" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="167" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S50</text><rect x="186" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="203" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S51</text><rect x="222" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="239" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S52</text><rect x="258" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="275" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S53</text><rect x="294" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="311" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S54</text><rect x="330" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="347" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S55</text><rect x="366" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="383" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S56</text><rect x="402" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S57</text><rect x="438" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="455" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S58</text><rect x="474" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S59</text><rect x="510" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="527" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S60</text><rect x="546" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S61</text><rect x="582" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="599" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S62</text><rect x="618" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63</text>
<text x="78" y="182" text-anchor="start" style="fill:var(--muted);font-size:10px">Whole 64 B lines (all 8 ways of set S) stay in one bank. Consecutive lines go to consecutive banks.</text><text x="78" y="196" text-anchor="start" style="fill:var(--muted);font-size:10px">Each bank: 4 sets × 8 ways × 64 B = 2 KB. Address +1 KB wraps back to the same bank.</text>
</svg></div>
<p>Inside a bank, each row holds one set: the full 64 B lines of all 8 ways side by side, 512 B (physically split into subarrays that share the row decode). B0 has 4 rows, for sets 0, 16, 32, and 48. A load activates its set's whole row, a column mux keeps the addressed word (bits 5–3) of each way, and the way mux picks the hit way. A fill writes one way's 64 B slot in one access:</p>
<div class="tbl"><svg viewBox="0 0 680 326" role="img" aria-label="Inside bank B0 of the line-interleaved L1D: 4 rows for sets 0, 16, 32, and 48, and each row holds the full 64-byte line of all 8 ways, 512 bytes. A load to set 16 activates the whole row, a column mux keeps word 3 of each way, and an 8 to 1 way mux picks the hit way, here way 3. A fill writes one 64-byte way slot of one row in a single access." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Inside bank B0: one row per set, one whole 64 B line per way</text>
<text x="109" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 0</text>
<text x="173" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 1</text>
<text x="237" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 2</text>
<text x="301" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 3</text>
<text x="365" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 4</text>
<text x="429" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 5</text>
<text x="493" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 6</text>
<text x="557" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 7</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">set 0</text>
<rect x="78" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M85.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="142" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M149.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="206" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M213.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="270" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M277.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="334" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M341.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="398" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M405.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M469.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="526" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M533.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">set 16 (read)</text>
<rect x="78" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M85.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="101.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="142" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M149.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="165.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="206" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M213.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="229.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="270" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<path d="M277.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="293.25" y="80" width="7.75" height="24" style="fill:var(--accent-red);fill-opacity:0.55"/>
<rect x="334" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M341.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="357.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="398" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M405.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="421.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="462" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M469.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="485.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="526" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M533.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="549.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">set 32</text>
<rect x="78" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M85.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="142" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M149.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="206" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M213.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="270" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M277.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="334" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M341.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="398" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M405.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="110" width="62" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<path d="M469.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="526" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M533.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">set 48</text>
<rect x="78" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M85.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="142" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M149.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="206" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M213.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="270" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M277.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="334" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M341.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="398" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M405.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M469.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="526" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M533.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<text x="334" y="182" text-anchor="middle" style="fill:var(--muted);font-size:10px">row 4096 bits wide = 8 ways × 64 B, 4 rows = 2 KB</text>
<path d="M105.13,188 L178.00,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M169.13,188 L220.86,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M233.13,188 L263.71,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M297.13,188 L306.57,218" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/>
<path d="M361.13,188 L349.43,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M425.13,188 L392.29,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M489.13,188 L435.14,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M553.13,188 L478.00,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<text x="0" y="204" text-anchor="start" style="fill:var(--muted);font-size:10px">word 3 of each way: 64 B</text>
<path d="M158,218 H498 L438,252 H218 Z" style="fill:var(--surface);stroke:var(--ink);stroke-width:1"/>
<text x="328" y="239" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">8:1 way mux</text>
<path d="M538,235 H472" style="fill:none;stroke:var(--accent-red);stroke-width:1.5"/><path d="M472,235 l8,-4 v8 Z" style="fill:var(--accent-red)"/>
<text x="542" y="232" text-anchor="start" style="fill:var(--ink);font-size:10px">hit way = 3</text>
<text x="542" y="245" text-anchor="start" style="fill:var(--muted);font-size:10px">(tag compare)</text>
<path d="M328,252 V270" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/><path d="M328,276 l-4,-8 h8 Z" style="fill:var(--accent-red)"/>
<text x="328" y="290" text-anchor="middle" style="fill:var(--ink);font-size:10px">8 B to the load port</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="304" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="22" y="314">row read by the load</text><rect x="168" y="304" width="16" height="12" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><text x="190" y="314">64 B fill, one access</text><rect x="330" y="304" width="16" height="12" rx="2" style="fill:var(--trace);fill-opacity:0.55"/><text x="352" y="314">word 3 (bits 5–3)</text></g>
</svg></div>
<h4>High-Order</h4>
<p><strong>How it works.</strong> The bank bits are the top of the set index (bits 11–8), so each bank holds a contiguous range of sets: here 4 sets, or 256 B of each 4 KB of address space. Hennessy &amp; Patterson describe it as the alternative to low-order interleaving in memory systems.</p>
<ul>
<li><strong>Sequential streams:</strong> stay in one bank for 4 lines before moving on, so two loads from one stream nearly always conflict.</li>
<li><strong>Independent regions:</strong> data that happens to sit in different ranges goes to different banks, but the hardware can't arrange that.</li>
<li><strong>Power:</strong> unused banks stay idle for long stretches, which helps if banks can be put to sleep.</li>
<li><strong>Verdict:</strong> poor for bandwidth and rarely used for cache banking.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 206" role="img" aria-label="High-order layout: 16 bank columns. Bank b holds the contiguous sets 4b to 4b plus 3, so a sequential stream stays in one bank for 4 lines." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">High-order: each bank holds a contiguous range of sets</text>
<text x="95" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B0</text><text x="131" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B1</text><text x="167" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B2</text><text x="203" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B3</text><text x="239" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B4</text><text x="275" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B5</text><text x="311" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B6</text><text x="347" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B7</text><text x="383" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B8</text><text x="419" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B9</text><text x="455" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B10</text><text x="491" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B11</text><text x="527" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B12</text><text x="563" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B13</text><text x="599" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B14</text><text x="635" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B15</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">1st set</text><rect x="78" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0</text><rect x="114" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="131" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S4</text><rect x="150" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S8</text><rect x="186" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="203" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S12</text><rect x="222" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S16</text><rect x="258" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="275" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S20</text><rect x="294" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S24</text><rect x="330" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="347" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S28</text><rect x="366" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="383" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S32</text><rect x="402" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S36</text><rect x="438" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="455" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S40</text><rect x="474" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S44</text><rect x="510" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="527" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S48</text><rect x="546" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S52</text><rect x="582" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="599" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S56</text><rect x="618" y="50" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S60</text>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">2nd set</text><rect x="78" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1</text><rect x="114" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="131" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S5</text><rect x="150" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S9</text><rect x="186" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="203" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S13</text><rect x="222" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S17</text><rect x="258" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="275" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S21</text><rect x="294" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S25</text><rect x="330" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="347" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S29</text><rect x="366" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="383" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S33</text><rect x="402" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S37</text><rect x="438" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="455" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S41</text><rect x="474" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S45</text><rect x="510" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="527" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S49</text><rect x="546" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S53</text><rect x="582" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="599" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S57</text><rect x="618" y="80" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S61</text>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">3rd set</text><rect x="78" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2</text><rect x="114" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="131" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S6</text><rect x="150" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S10</text><rect x="186" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="203" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S14</text><rect x="222" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S18</text><rect x="258" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="275" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S22</text><rect x="294" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S26</text><rect x="330" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="347" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S30</text><rect x="366" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="383" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S34</text><rect x="402" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S38</text><rect x="438" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="455" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S42</text><rect x="474" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S46</text><rect x="510" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="527" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S50</text><rect x="546" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S54</text><rect x="582" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="599" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S58</text><rect x="618" y="110" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S62</text>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">4th set</text><rect x="78" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="95" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3</text><rect x="114" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="131" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S7</text><rect x="150" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="167" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S11</text><rect x="186" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="203" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S15</text><rect x="222" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="239" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S19</text><rect x="258" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="275" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S23</text><rect x="294" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="311" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S27</text><rect x="330" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="347" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S31</text><rect x="366" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="383" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S35</text><rect x="402" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="419" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S39</text><rect x="438" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="455" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S43</text><rect x="474" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="491" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S47</text><rect x="510" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="527" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S51</text><rect x="546" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="563" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S55</text><rect x="582" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="599" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S59</text><rect x="618" y="140" width="34" height="24" rx="2" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.2"/><text x="635" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63</text>
<text x="78" y="182" text-anchor="start" style="fill:var(--muted);font-size:10px">Each bank holds a contiguous block of 4 sets (256 B of every 4 KB). Sets 0–3 all sit in B0.</text><text x="78" y="196" text-anchor="start" style="fill:var(--muted);font-size:10px">A sequential stream reads B0 four times before it reaches B1.</text>
</svg></div>
<p>The inside of a bank looks like the line-interleaved one, with whole lines and all 8 ways in each row. Only the rows differ. B0 holds sets 0–3, so a sequential stream walks down B0's rows, one access per cycle, before it reaches B1:</p>
<div class="tbl"><svg viewBox="0 0 680 300" role="img" aria-label="Inside bank B0 of the high-order banked L1D: 4 rows for the consecutive sets 0, 1, 2, and 3, each holding the full 64-byte line of all 8 ways. A sequential stream reads set 0, then set 1, then set 2, all in this one bank. The load to set 1 shown here keeps word 3 of each way and the way mux picks way 6." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Inside bank B0: four consecutive sets, one whole line per way</text>
<text x="109" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 0</text>
<text x="173" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 1</text>
<text x="237" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 2</text>
<text x="301" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 3</text>
<text x="365" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 4</text>
<text x="429" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 5</text>
<text x="493" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 6</text>
<text x="557" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 7</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">set 0</text>
<rect x="78" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M85.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="142" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M149.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="206" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M213.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="270" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M277.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="334" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M341.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="398" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M405.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M469.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="526" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M533.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,53 V71" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">set 1 (read)</text>
<rect x="78" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M85.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="101.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="142" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M149.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="165.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="206" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M213.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="229.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="270" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M277.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="293.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="334" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M341.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="357.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="398" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M405.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="421.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<rect x="462" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<path d="M469.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="485.25" y="80" width="7.75" height="24" style="fill:var(--accent-red);fill-opacity:0.55"/>
<rect x="526" y="80" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<path d="M533.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,83 V101" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="549.25" y="80" width="7.75" height="24" style="fill:var(--trace);fill-opacity:0.55"/>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">set 2</text>
<rect x="78" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M85.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="142" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M149.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="206" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M213.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="270" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M277.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="334" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M341.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="398" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M405.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M469.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="526" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M533.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,113 V131" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">set 3</text>
<rect x="78" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M85.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M93.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M101.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M109,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M116.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M124.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M132.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="142" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M149.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M157.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M165.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M173,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M180.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M188.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M196.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="206" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M213.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M221.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M229.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M237,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M244.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M252.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M260.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="270" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M277.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M285.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M293.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M301,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M308.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M316.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M324.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="334" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M341.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M349.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M357.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M365,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M372.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M380.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M388.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="398" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M405.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M413.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M421.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M429,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M436.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M444.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M452.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="462" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M469.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M477.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M485.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M493,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M500.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M508.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M516.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<rect x="526" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<path d="M533.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M541.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M549.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M557,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M564.75,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M572.5,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<path d="M580.25,143 V161" style="fill:none;stroke:var(--rule);stroke-width:0.6"/>
<text x="334" y="182" text-anchor="middle" style="fill:var(--muted);font-size:10px">row 4096 bits wide = 8 ways × 64 B, 4 rows = 2 KB, and a stream walks down these rows one at a time</text>
<path d="M105.13,188 L178.00,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M169.13,188 L220.86,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M233.13,188 L263.71,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M297.13,188 L306.57,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M361.13,188 L349.43,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M425.13,188 L392.29,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M489.13,188 L435.14,218" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/>
<path d="M553.13,188 L478.00,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<text x="0" y="204" text-anchor="start" style="fill:var(--muted);font-size:10px">word 3 of each way: 64 B</text>
<path d="M158,218 H498 L438,252 H218 Z" style="fill:var(--surface);stroke:var(--ink);stroke-width:1"/>
<text x="328" y="239" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">8:1 way mux</text>
<path d="M538,235 H472" style="fill:none;stroke:var(--accent-red);stroke-width:1.5"/><path d="M472,235 l8,-4 v8 Z" style="fill:var(--accent-red)"/>
<text x="542" y="232" text-anchor="start" style="fill:var(--ink);font-size:10px">hit way = 6</text>
<text x="542" y="245" text-anchor="start" style="fill:var(--muted);font-size:10px">(tag compare)</text>
<path d="M328,252 V270" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/><path d="M328,276 l-4,-8 h8 Z" style="fill:var(--accent-red)"/>
<text x="328" y="290" text-anchor="middle" style="fill:var(--ink);font-size:10px">8 B to the load port</text>
</svg></div>
<h4>XOR-Hashed</h4>
<p><strong>How it works.</strong> The low bank bits (word or line) are XORed with higher address bits (here bits 9–6 XOR bits 15–12), so addresses that agree in the low bits but differ higher up spread out. The XOR gates add a gate delay ahead of bank decode. Intel's LLC slice hash is the large-scale version.</p>
<ul>
<li><strong>Aligned arrays:</strong> <code>a</code> and <code>b</code> at different 4 KB pages differ in bits 15–12, so they usually pick different banks.</li>
<li><strong>Power-of-two strides:</strong> a 4 KB stride changes bits 15–12 on each step and walks across banks instead of hammering one.</li>
<li><strong>Sequential streams:</strong> unchanged within a 4 KB page, still conflict-free.</li>
<li><strong>Random:</strong> no better than plain interleaving. Pathological patterns still exist but no common loop hits them.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 228" role="img" aria-label="XOR-hashed layout: 16 bank columns, one row per 4 KB page. Within page 0, line x goes to bank x. In page p, line x goes to bank x XOR p, so line 0 of pages 0 to 3 lands in banks 0, 1, 2, and 3." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">XOR-hashed: each page permutes its lines across the banks</text>
<text x="95" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B0</text><text x="131" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B1</text><text x="167" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B2</text><text x="203" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B3</text><text x="239" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B4</text><text x="275" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B5</text><text x="311" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B6</text><text x="347" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B7</text><text x="383" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B8</text><text x="419" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B9</text><text x="455" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B10</text><text x="491" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B11</text><text x="527" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B12</text><text x="563" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B13</text><text x="599" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B14</text><text x="635" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B15</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">page 0</text><rect x="78" y="50" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="95" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L0</text><rect x="114" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="131" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L1</text><rect x="150" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="167" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L2</text><rect x="186" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="203" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L3</text><rect x="222" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="239" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L4</text><rect x="258" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="275" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L5</text><rect x="294" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="311" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L6</text><rect x="330" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="347" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L7</text><rect x="366" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="383" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L8</text><rect x="402" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="419" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L9</text><rect x="438" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="455" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L10</text><rect x="474" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="491" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L11</text><rect x="510" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="527" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L12</text><rect x="546" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="563" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L13</text><rect x="582" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="599" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L14</text><rect x="618" y="50" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="635" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L15</text>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">page 1</text><rect x="78" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="95" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L1</text><rect x="114" y="80" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="131" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L0</text><rect x="150" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="167" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L3</text><rect x="186" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="203" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L2</text><rect x="222" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="239" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L5</text><rect x="258" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="275" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L4</text><rect x="294" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="311" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L7</text><rect x="330" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="347" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L6</text><rect x="366" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="383" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L9</text><rect x="402" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="419" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L8</text><rect x="438" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="455" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L11</text><rect x="474" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="491" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L10</text><rect x="510" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="527" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L13</text><rect x="546" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="563" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L12</text><rect x="582" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="599" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L15</text><rect x="618" y="80" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="635" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L14</text>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">page 2</text><rect x="78" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="95" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L2</text><rect x="114" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="131" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L3</text><rect x="150" y="110" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="167" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L0</text><rect x="186" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="203" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L1</text><rect x="222" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="239" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L6</text><rect x="258" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="275" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L7</text><rect x="294" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="311" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L4</text><rect x="330" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="347" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L5</text><rect x="366" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="383" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L10</text><rect x="402" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="419" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L11</text><rect x="438" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="455" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L8</text><rect x="474" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="491" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L9</text><rect x="510" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="527" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L14</text><rect x="546" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="563" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L15</text><rect x="582" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="599" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L12</text><rect x="618" y="110" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="635" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L13</text>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">page 3</text><rect x="78" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="95" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L3</text><rect x="114" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="131" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L2</text><rect x="150" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="167" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L1</text><rect x="186" y="140" width="34" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="203" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L0</text><rect x="222" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="239" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L7</text><rect x="258" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="275" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L6</text><rect x="294" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="311" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L5</text><rect x="330" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="347" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L4</text><rect x="366" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="383" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L11</text><rect x="402" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="419" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L10</text><rect x="438" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="455" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L9</text><rect x="474" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="491" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L8</text><rect x="510" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="527" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L15</text><rect x="546" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="563" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L14</text><rect x="582" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="599" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L13</text><rect x="618" y="140" width="34" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="635" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">L12</text>
<text x="78" y="182" text-anchor="start" style="fill:var(--muted);font-size:10px">Lx = line x of the first 1 KB of 4 KB page p (p = bits 15–12). Bank = line bits 9–6 XOR page bits 15–12.</text><text x="78" y="196" text-anchor="start" style="fill:var(--muted);font-size:10px">Line 0 of each page (a[0], b[0], c[0], d[0] of page-aligned arrays) lands in B0, B1, B2, B3 instead of all in B0.</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="210" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="22" y="220">line 0 of each page</text></g>
</svg></div>
<p>Because the bank now depends on bits 15–12, the set index has to be hashed the same way. Otherwise the 8 ways of one set would scatter across banks. Each row is one hashed set (bits 11–10 plus the hashed bank bits), so its ways can hold lines from different pages. The tag keeps bits 15–12, which recovers the original bits 9–6 on a writeback:</p>
<div class="tbl"><svg viewBox="0 0 680 300" role="img" aria-label="Inside bank B0 of the XOR-hashed L1D: 4 rows, one per hashed set, selected by bits 11 to 10. Example contents: way w of row 0 holds line w of page w, because line bits 9 to 6 XOR page bits 15 to 12 is 0 for every one of them. A load to line 2 of page 2 reads row 0, and the way mux picks way 2." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Inside bank B0: one row per hashed set, ways from different pages</text>
<text x="109" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 0</text>
<text x="173" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 1</text>
<text x="237" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 2</text>
<text x="301" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 3</text>
<text x="365" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 4</text>
<text x="429" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 5</text>
<text x="493" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 6</text>
<text x="557" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">way 7</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">row 0 (read)</text>
<rect x="78" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="109" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p0·L0</text>
<rect x="142" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="173" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p1·L1</text>
<rect x="206" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="237" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p2·L2</text>
<rect x="270" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="301" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p3·L3</text>
<rect x="334" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="365" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p4·L4</text>
<rect x="398" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="429" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p5·L5</text>
<rect x="462" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="493" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p6·L6</text>
<rect x="526" y="50" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/>
<text x="557" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p7·L7</text>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">row 1</text>
<rect x="78" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p0·L16</text>
<rect x="142" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p1·L17</text>
<rect x="206" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p2·L18</text>
<rect x="270" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p3·L19</text>
<rect x="334" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p4·L20</text>
<rect x="398" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p5·L21</text>
<rect x="462" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p6·L22</text>
<rect x="526" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p7·L23</text>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">row 2</text>
<rect x="78" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p0·L32</text>
<rect x="142" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p1·L33</text>
<rect x="206" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p2·L34</text>
<rect x="270" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p3·L35</text>
<rect x="334" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p4·L36</text>
<rect x="398" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p5·L37</text>
<rect x="462" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p6·L38</text>
<rect x="526" y="110" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p7·L39</text>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">row 3</text>
<rect x="78" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p0·L48</text>
<rect x="142" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p1·L49</text>
<rect x="206" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p2·L50</text>
<rect x="270" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p3·L51</text>
<rect x="334" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p4·L52</text>
<rect x="398" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p5·L53</text>
<rect x="462" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p6·L54</text>
<rect x="526" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">p7·L55</text>
<text x="334" y="182" text-anchor="middle" style="fill:var(--muted);font-size:10px">Row = bits 11–10. pW·Lx = line x of page W. In B0, line bits 9–6 XOR page bits 15–12 = 0.</text>
<path d="M109.00,188 L178.00,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M173.00,188 L220.86,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M237.00,188 L263.71,218" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/>
<path d="M301.00,188 L306.57,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M365.00,188 L349.43,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M429.00,188 L392.29,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M493.00,188 L435.14,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<path d="M557.00,188 L478.00,218" style="fill:none;stroke:var(--muted);stroke-width:0.8"/>
<text x="0" y="204" text-anchor="start" style="fill:var(--muted);font-size:10px">one word per way: 64 B</text>
<path d="M158,218 H498 L438,252 H218 Z" style="fill:var(--surface);stroke:var(--ink);stroke-width:1"/>
<text x="328" y="239" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">8:1 way mux</text>
<path d="M538,235 H472" style="fill:none;stroke:var(--accent-red);stroke-width:1.5"/><path d="M472,235 l8,-4 v8 Z" style="fill:var(--accent-red)"/>
<text x="542" y="232" text-anchor="start" style="fill:var(--ink);font-size:10px">hit way = 2</text>
<text x="542" y="245" text-anchor="start" style="fill:var(--muted);font-size:10px">(tag compare)</text>
<path d="M328,252 V270" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/><path d="M328,276 l-4,-8 h8 Z" style="fill:var(--accent-red)"/>
<text x="328" y="290" text-anchor="middle" style="fill:var(--ink);font-size:10px">8 B to the load port</text>
</svg></div>
<h4>Way-Partitioned</h4>
<p><strong>How it works.</strong> Each way (or pair of ways) gets its own bank. It suits phased caches, mostly L2 and LLC, that read tags first and then only the hit way's data, so each data access activates one bank.</p>
<ul>
<li><strong>Energy:</strong> one bank of data switches per hit, a large saving in a 16-way LLC.</li>
<li><strong>Conflicts:</strong> two accesses conflict only if they hit the same way, which depends on replacement history, not address alignment, so aligned arrays and strides don't cause systematic conflicts.</li>
<li><strong>L1D:</strong> a poor fit, because an L1D reads all ways in parallel with the tags, so every bank is busy on every access.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 280" role="img" aria-label="Way-partitioned layout for an 8-way cache: 8 bank columns, bank w holding way w of all 64 sets. A hit in set 2, way 5 reads only bank 5." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Way-partitioned (8 ways): each bank holds one way of every set</text>
<text x="113" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B0</text><text x="185" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B1</text><text x="257" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B2</text><text x="329" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B3</text><text x="401" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B4</text><text x="473" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B5</text><text x="545" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B6</text><text x="617" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">B7</text>
<text x="70" y="40" text-anchor="middle" style=""></text><text x="113" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 0</text><text x="185" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 1</text><text x="257" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 2</text><text x="329" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 3</text><text x="401" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 4</text><text x="473" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 5</text><text x="545" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 6</text><text x="617" y="52" text-anchor="middle" style="fill:var(--muted);font-size:9px">way 7</text><text x="0" y="74" text-anchor="start" style="fill:var(--muted);font-size:10px">set 0</text><rect x="78" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="113" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W0</text><rect x="150" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="185" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W1</text><rect x="222" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="257" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W2</text><rect x="294" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="329" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W3</text><rect x="366" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="401" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W4</text><rect x="438" y="58" width="70" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="473" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W5</text><rect x="510" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="545" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W6</text><rect x="582" y="58" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="617" y="74" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S0 W7</text>
<text x="0" y="104" text-anchor="start" style="fill:var(--muted);font-size:10px">set 1</text><rect x="78" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="113" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W0</text><rect x="150" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="185" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W1</text><rect x="222" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="257" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W2</text><rect x="294" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="329" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W3</text><rect x="366" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="401" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W4</text><rect x="438" y="88" width="70" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="473" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W5</text><rect x="510" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="545" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W6</text><rect x="582" y="88" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="617" y="104" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S1 W7</text>
<text x="0" y="134" text-anchor="start" style="fill:var(--muted);font-size:10px">set 2</text><rect x="78" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="113" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W0</text><rect x="150" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="185" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W1</text><rect x="222" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="257" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W2</text><rect x="294" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="329" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W3</text><rect x="366" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="401" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W4</text><rect x="438" y="118" width="70" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="473" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W5</text><rect x="510" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="545" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W6</text><rect x="582" y="118" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="617" y="134" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S2 W7</text>
<text x="0" y="164" text-anchor="start" style="fill:var(--muted);font-size:10px">set 3</text><rect x="78" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="113" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W0</text><rect x="150" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="185" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W1</text><rect x="222" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="257" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W2</text><rect x="294" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="329" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W3</text><rect x="366" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="401" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W4</text><rect x="438" y="148" width="70" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="473" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W5</text><rect x="510" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="545" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W6</text><rect x="582" y="148" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="617" y="164" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S3 W7</text>
<text x="113" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="185" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="257" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="329" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="401" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="473" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="545" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="617" y="186" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text><text x="0" y="208" text-anchor="start" style="fill:var(--muted);font-size:10px">set 63</text><rect x="78" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="113" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W0</text><rect x="150" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="185" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W1</text><rect x="222" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="257" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W2</text><rect x="294" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="329" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W3</text><rect x="366" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="401" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W4</text><rect x="438" y="192" width="70" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="473" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W5</text><rect x="510" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="545" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W6</text><rect x="582" y="192" width="70" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/><text x="617" y="208" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">S63 W7</text><text x="78" y="234" text-anchor="start" style="fill:var(--muted);font-size:10px">Bank w holds way w of all 64 sets (64 × 64 B = 4 KB). Each 64 B line stays whole in its way's bank.</text><text x="78" y="248" text-anchor="start" style="fill:var(--muted);font-size:10px">A tag check that hits set 2, way 5 then activates only B5. The other 7 banks stay idle.</text>
<g style="fill:var(--muted);font-size:11px"><rect x="0" y="262" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/><text x="22" y="272">line read on the hit</text><rect x="152" y="262" width="16" height="12" rx="2" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.2"/><text x="174" y="272">rest of the active bank</text></g>
</svg></div>
<p>Inside a way-partitioned bank, each row is a single line: B5 holds way 5 of all 64 sets. The tags are read first, so by the time B5 is accessed the way is known and only one 64 B row switches:</p>
<div class="tbl"><svg viewBox="0 0 680 312" role="img" aria-label="Inside bank B5 of the way-partitioned cache: 64 rows, one per set, and each row holds only way 5, a single 64-byte line split into words 0 to 7. A hit in set 2, way 5 reads that one row and sends the 64-byte line out with no way mux, because the tag check already chose the way." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="0" y="14" text-anchor="start" style="fill:var(--ink);font-size:13px;font-weight:600">Inside bank B5: one row per set, way 5 only</text>
<text x="109" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 0</text>
<text x="173" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 1</text>
<text x="237" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 2</text>
<text x="301" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 3</text>
<text x="365" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 4</text>
<text x="429" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 5</text>
<text x="493" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 6</text>
<text x="557" y="40" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-weight:600">word 7</text>
<text x="0" y="66" text-anchor="start" style="fill:var(--muted);font-size:10px">set 0</text>
<rect x="78" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text>
<rect x="142" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text>
<rect x="206" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text>
<rect x="270" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text>
<rect x="334" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text>
<rect x="398" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text>
<rect x="462" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text>
<rect x="526" y="50" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="66" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="0" y="96" text-anchor="start" style="fill:var(--muted);font-size:10px">set 1</text>
<rect x="78" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text>
<rect x="142" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text>
<rect x="206" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text>
<rect x="270" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text>
<rect x="334" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text>
<rect x="398" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text>
<rect x="462" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text>
<rect x="526" y="80" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="96" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="0" y="126" text-anchor="start" style="fill:var(--muted);font-size:10px">set 2 (hit)</text>
<rect x="78" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="109" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text>
<rect x="142" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="173" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text>
<rect x="206" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="237" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text>
<rect x="270" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="301" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text>
<rect x="334" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="365" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text>
<rect x="398" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="429" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text>
<rect x="462" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="493" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text>
<rect x="526" y="110" width="62" height="24" rx="2" style="fill:var(--trace-soft);stroke:var(--accent-red);stroke-width:2"/>
<text x="557" y="126" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="0" y="156" text-anchor="start" style="fill:var(--muted);font-size:10px">set 3</text>
<rect x="78" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text>
<rect x="142" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text>
<rect x="206" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text>
<rect x="270" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text>
<rect x="334" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text>
<rect x="398" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text>
<rect x="462" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text>
<rect x="526" y="140" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="156" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="109" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="173" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="237" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="301" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="365" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="429" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="493" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="557" y="182" text-anchor="middle" style="fill:var(--muted);font-size:12px">⋮</text>
<text x="0" y="206" text-anchor="start" style="fill:var(--muted);font-size:10px">set 63</text>
<rect x="78" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="109" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w0</text>
<rect x="142" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="173" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w1</text>
<rect x="206" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="237" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w2</text>
<rect x="270" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="301" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w3</text>
<rect x="334" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="365" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w4</text>
<rect x="398" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="429" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w5</text>
<rect x="462" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="493" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w6</text>
<rect x="526" y="190" width="62" height="24" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:0.6"/>
<text x="557" y="206" text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)">w7</text>
<text x="334" y="232" text-anchor="middle" style="fill:var(--muted);font-size:10px">row 512 bits wide = 1 way × 64 B, 64 rows = 4 KB</text>
<path d="M334,242 V264" style="fill:none;stroke:var(--accent-red);stroke-width:1.8"/><path d="M334,270 l-4,-8 h8 Z" style="fill:var(--accent-red)"/>
<text x="334" y="286" text-anchor="middle" style="fill:var(--ink);font-size:10px">64 B line out, no way mux: the tag check already picked way 5</text>
<text x="334" y="302" text-anchor="middle" style="fill:var(--muted);font-size:10px">Only this 512-bit row switches. Reading all 8 ways in parallel would switch 8 rows like it, 4096 bits.</text>
</svg></div>
<h4>Summary by Access Pattern</h4>
<div class="tbl"><table><tr><th>Pattern</th><th>Word-Interleaved</th><th>Line-Interleaved</th><th>High-Order</th><th>XOR-Hashed</th></tr>
<tr><td>Sequential scalar loads (STREAM, <code>memcpy</code>)</td><td>Conflict-free</td><td>Same line, needs merging</td><td>Conflicts</td><td>Same line, needs merging</td></tr>
<tr><td>Line requests, prefetches, fills</td><td>Fill blocks 8 banks</td><td>Best, one bank each</td><td>Conflicts within a stream</td><td>Best, one bank each</td></tr>
<tr><td>Several page-aligned arrays (<code>a[i] + b[i]</code>)</td><td>Conflict every cycle</td><td>Conflict every cycle</td><td>Conflict every cycle</td><td>Usually spread</td></tr>
<tr><td>Power-of-two strides (transpose, FFT)</td><td>One bank at 128 B and up</td><td>One bank at 1 KB and up</td><td>One bank at 4 KB and up</td><td>Spread below 64 KB</td></tr>
<tr><td>Random or gathers (hash tables, 508.namd_r)</td><td>Birthday rate</td><td>Birthday rate</td><td>Birthday rate</td><td>Birthday rate</td></tr>
<tr><td>Pointer chasing (505.mcf_r)</td><td>Rarely matters</td><td>Rarely matters</td><td>Rarely matters</td><td>Rarely matters</td></tr>
</table></div>
<p>Pointer chasing barely notices banking because each load's address depends on the previous load, so two of them seldom issue in the same cycle. The <a href="#/cache-banking/slices">sliced LLC</a> is the same idea one level out: a hashed line-interleaved configuration whose banks sit across the die.</p>

<h3 id="sec-few">Few, Large Banks</h3>
<p><strong>Motivation.</strong> The densest, cheapest array. Every bank needs its own decoders, sense amplifiers, and drivers, so fewer banks put more of the area into storage.</p>
<p><strong>How it works.</strong> One or two address bits pick the bank. Accesses to different banks in the same cycle proceed together, and two to the same bank serialize.</p>
<p><strong>Example.</strong> With 2 banks and 2 random accesses per cycle, the chance of a conflict is 1/2: half the cycles lose one access. With 1 access per cycle there is never a conflict, which is why caches serving one request per cycle, like most L1Is and L2s, can use few banks.</p>
<p><strong>Implementation.</strong> Long wordlines and bitlines in each bank, so access time and energy per access are higher than for small banks. The crossbar between banks and ports is small.</p>
<h4>Where Few Large Banks Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Code issuing at most one access per cycle to the cache</li><li><a href="#/cache-patterns/pointer">Pointer chasing</a>, whose dependent loads rarely issue together</li><li><a href="#/cache-patterns/ifetch">Instruction fetch</a> through a single fetch port</li></ul></td><td><ul><li>505.mcf_r</li><li>B-tree index lookups in databases</li><li>L1I traffic of any program</li></ul></td></tr></table></div>
<h4>Where Few Large Banks Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Loops issuing 2 or more loads per cycle</li><li>Vector code with gathers</li></ul></td><td><ul><li>STREAM triad at 2 loads per cycle</li><li>508.namd_r and 538.imagick_r vectorized kernels</li></ul></td></tr></table></div>

<h3 id="sec-many">Many, Small Banks</h3>
<p><strong>Motivation.</strong> Wide out-of-order cores issue 2 or 3 loads per cycle. Many banks make conflicts rare without the area of true multiporting, and small banks are faster and use less energy per access.</p>
<p><strong>How it works.</strong> Low-order address bits (within or just above the line offset) pick the bank, so consecutive words or lines spread across banks. A conflict delays one access by a cycle, or replays it.</p>
<p><strong>Example.</strong> Sandy Bridge's L1D was split into banks by address bits within the line, and two loads to the same bank in different lines conflicted (Agner Fog's microarchitecture guide). Haswell removed these conflicts. With 16 random banks, 2 accesses conflict 1/16 = 6.25% of the time, and 3 accesses 1 − (16 × 15 × 14) / 16<sup>3</sup> ≈ 18%.</p>
<p><strong>Implementation.</strong> A bank-select decoder per port, conflict detection that compares the bank bits of all accesses issued in a cycle, and a crossbar from banks to load ports. The scheduler must replay or delay the losing access, which complicates load-latency speculation.</p>
<h4>Where Many Small Banks Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>High load bandwidth: 2 to 3 loads per cycle</li><li><a href="#/cache-patterns/stream">Streams</a> whose consecutive accesses fall in different banks</li><li><a href="#/cache-patterns/tiled">Tiled numerics</a> with padded leading dimensions</li></ul></td><td><ul><li>DGEMM and convolution kernels</li><li>STREAM</li><li>525.x264_r's SIMD loops</li></ul></td></tr></table></div>
<h4>Where Many Small Banks Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Several arrays with the same alignment, so every access in a cycle picks the same bank</li><li><a href="#/cache-patterns/strided">Strides</a> that are multiples of the bank interleave</li></ul></td><td><ul><li>Unpadded DGEMM with a 1024-element leading dimension</li><li>Unpadded matrix transpose</li></ul></td></tr></table></div>

<h3 id="sec-slices">Distributed LLC Slices</h3>
<p><strong>Motivation.</strong> One central LLC can't supply bandwidth to dozens of cores. Splitting it into slices, one near each core, scales bandwidth with the core count and spreads the traffic over the on-chip network.</p>
<p><strong>How it works.</strong> A hash of many physical address bits picks the slice, so consecutive lines and common strides spread evenly. Each slice has its own tags, data, and controller, which also acts as the coherence home for its lines. Latency depends on the distance from the core to the slice.</p>
<p><strong>Example.</strong> Skylake-SP has a 1.375 MB L3 slice next to each core on a mesh, and Sapphire Rapids 1.875 MB. A lock word lives on exactly one slice, so every core contending for it sends its requests to that one slice.</p>
<p><strong>Implementation.</strong> A slice hash in each core's request path (undocumented by Intel, reverse-engineered by Maurice and colleagues, RAID 2015), mesh or ring stops at each slice, and a per-slice snoop filter or directory.</p>
<h4>Where Sliced LLCs Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Many cores each streaming or missing independently</li><li>Data spread over many lines, which the hash spreads over slices</li></ul></td><td><ul><li>SPECrate runs of 519.lbm_r on every core</li><li>Multi-tenant cloud servers</li><li>Parallel graph analytics</li></ul></td></tr></table></div>
<h4>Where Sliced LLCs Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>A few <a href="#/cache-patterns/shared">hot shared lines</a> (locks, counters), which all land on one slice</li><li>Dependent misses from one thread to lines that hash to far slices</li></ul></td><td><ul><li>A global spinlock in a database or the kernel</li><li>Shared reference counts in multithreaded allocators</li></ul></td></tr></table></div>

<h3 id="sec-ports">Multiporting and Replication</h3>
<p><strong>Motivation.</strong> The alternatives to banking when conflicts are unacceptable: give every cell more ports, run the array twice per cycle, or keep two copies.</p>
<p><strong>How it works.</strong></p>
<ul>
<li><strong>Multiported cells:</strong> each SRAM cell gets extra wordlines and bitlines (an 8-transistor cell adds a separate read port), so any two addresses can be read at once. <a href="#/rat-circuit/word-bit-lines">Word Lines and Bit Lines</a> shows that read port's two-transistor stack and why cell area grows roughly with the square of the port count, and <a href="#/rename-cost">What Renaming Costs</a> scales it to wider renamers.</li>
<li><strong>Double pumping:</strong> the array runs at twice the core clock and serves one access per half cycle.</li>
<li><strong>Replication:</strong> two identical copies each serve one read. A store writes both.</li>
</ul>
<p><strong>Example.</strong> The Alpha 21264 double-pumped its 64 KB L1D to serve two loads per cycle. A true dual-ported array costs roughly 1.5 to 2 times the area of a single-ported one, and replication costs 2 times.</p>
<p><strong>Implementation.</strong> Multiporting grows each cell and slows every access. Double pumping needs an array fast enough for half a cycle, which limits it as clocks rise. Replication needs every store to update both copies in the same cycle.</p>
<h4>Where Multiporting and Replication Help</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Read-heavy code that issues 2 or more loads per cycle with unpredictable addresses</li><li>Small hot working sets, which fit in a structure small enough to replicate</li></ul></td><td><ul><li>Gathers in vectorized 508.namd_r</li><li>AES and CRC table lookups</li></ul></td></tr></table></div>
<h4>Where Multiporting and Replication Hurt</h4>
<div class="tbl"><table class="halves"><tr><th>Access Patterns</th><th>Workloads</th></tr><tr><td><ul><li>Store-heavy access, which must write every copy</li><li>Large working sets, which need a structure too big to multiport or replicate</li></ul></td><td><ul><li><code>memset</code> and other bulk stores</li><li>Server workloads with multi-MB working sets</li></ul></td></tr></table></div>

<h3 id="sec-math">The Math</h3>
<ul>
<li><strong>Conflict probability</strong> with k random accesses over B banks: 1 − B! / ((B − k)! × B<sup>k</sup>).</li>
<li><strong>Bank selection:</strong> bank = some address bits (low line bits for spreading sequential accesses), often XOR-hashed with higher bits.</li>
<li><strong>Bank size</strong> = cache size / banks. Smaller banks have shorter wordlines and bitlines, so they are faster and use less energy per access.</li>
</ul>
<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<ul>
<li><strong>More, smaller banks:</strong> more parallelism, faster and lower-energy access per bank, but each bank needs its own decoders, sense amplifiers, and drivers, and a wider crossbar connects banks to ports. Overhead area and routing rise.</li>
<li><strong>Fewer, larger banks:</strong><ul><li>Denser, with less overhead</li><li>Slower, with more conflicts</li></ul></li>
<li><strong>Versus multiporting:</strong> banking gives most of the bandwidth at far lower area than adding ports to every cell.</li>
</ul>
<h3 id="sec-workload">By Workload</h3>
<div class="tbl"><table><tr><th>Workload</th><th>Effect</th></tr>
<tr><td>Compute-bound</td><td>Little effect: few memory ops per cycle.</td></tr>
<tr><td>Pointer chasing</td><td>Little effect: dependent loads rarely issue in the same cycle.</td></tr>
<tr><td>Streaming</td><td>Sequential lines spread across banks well, but several arrays with identically aligned bases can hit the same bank every cycle.</td></tr>
<tr><td>Large code footprint</td><td>I-caches usually serve one fetch per cycle, so banking matters less.</td></tr>
<tr><td>Branch-heavy integer</td><td>Little effect.</td></tr>
<tr><td>Blocked numerics</td><td>Power-of-two leading dimensions cause repeated conflicts. Padding fixes it.</td></tr>
<tr><td>ML inference</td><td>High load bandwidth per cycle makes bank conflicts visible, so layout matters.</td></tr>
<tr><td>Multithreaded shared data</td><td>At the LLC, "banks" are slices across the chip. Hashing spreads load, but a single hot line (a lock) still serializes on one slice.</td></tr>
</table></div>`,
  practice: {
    guided: [
      {
        q: `<p>An L1 has 8 banks. Assuming random bank selection, what is the chance that 2 accesses in the same cycle conflict? 4 accesses?</p>`,
        a: `<ol><li>P(no conflict) = B! / ((B − k)! × B<sup>k</sup>).</li><li>k = 2: 1 − (8 × 7) / 64 = <strong>12.5%</strong> conflict.</li><li>k = 4: 1 − (8 × 7 × 6 × 5) / 4096 ≈ <strong>59%</strong> conflict.</li><li>Random banking works for 2 accesses per cycle, but supporting 3–4 loads per cycle needs more banks, smarter mapping, or replication.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>To support two loads per cycle, compare a true dual-ported L1, a banked L1, and a replicated L1.</p>`,
        a: `<p><strong>Dual-ported:</strong> no conflicts, but each SRAM cell needs extra ports, raising area roughly 1.5–2× and slowing access. <strong>Banked:</strong> nearly single-port area and energy, but same-bank pairs conflict and one load waits. It works well when address bits spread accesses. <strong>Replicated:</strong> two copies serve reads with no conflicts, but stores must write both and area doubles. Banking is the common choice for L1D, and replication suits read-heavy, small structures.</p>`
      }
    ]
  }
}
]);
