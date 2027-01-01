/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   Two Linked Tables: Rolling Orders Up into Batches.
   Code checked and measured with GCC 15.2 and libstdc++ 15 on x86-64 Linux
   (WSL2). Drawings are in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-rollup",
  region: "hotds",
  title: "Two Linked Tables: Rolling Orders Up into Batches",
  sections: [
    { id: "problem", label: "The Problem: When Did the Batch Finish?" },
    { id: "shape", label: "Spot the Shape" },
    { id: "simple", label: "The Simple Version: Two unordered_maps" },
    { id: "flat", label: "Two Flat Tables" },
    { id: "size", label: "Count the Lines First" },
    { id: "link", label: "The Order Remembers Its Batch" },
    { id: "count", label: "When Is a Batch Finished?" },
    { id: "grow", label: "A Table That Starts Small" },
    { id: "final", label: "The Final Design" },
    { id: "trace", label: "Trace: Seven Lines and Two Questions" },
    { id: "dense", label: "Optional: Skip the Second Lookup" },
    { id: "interview", label: "The Short Answer" }
  ],
  body: String.raw`
<p>Orders belong to batches. Events arrive for the orders, and the questions are also about the batches. This page follows the <a href="#/hot-design">six steps</a> and ends with two flat tables, where each slot of the first one names a slot of the second.</p>

<h3 id="sec-problem">The Problem: When Did the Batch Finish?</h3>
<p>Two text files are read once, at startup. Each line of the <strong>open file</strong> has an order ID, a batch ID and the time at which the order was opened, and the lines are sorted by that time. Each line of the <strong>close file</strong> has an order ID and the time at which the order was closed, sorted by that time too. It doesn't say which batch the order is from.</p>
<p>The IDs are 32-bit numbers with large gaps between them. There are a few million orders in a few thousand batches. After loading, we get an order ID or a batch ID, and return its start and its end:</p>
<ul>
<li>An order starts when it is opened and ends when it is closed. If it is still open, its end is 0.</li>
<li>A batch starts at the earliest open of its orders, and ends at their latest close. If even one of them is still open, its end is 0.</li>
</ul>
<div class="anim" data-anim="hp-b-files"></div>
<div class="anim" data-anim="hp-b-time"></div>

<h3 id="sec-shape">Spot the Shape</h3>
<p>There are <strong>two kinds of IDs, and one owns the other</strong>. Events arrive with the ID of the child, and questions are also asked about the parent. Tasks and the job they are part of have this shape, and so do network packets and their message, or the fills of an order and the order itself.</p>
<p>The design follows from that. The children get a table in which each one points to its parent. The parents get a table of running totals, which are kept up to date as the children's events come in. Then a question about a parent never has to visit its children.</p>

<h3 id="sec-simple">The Simple Version: Two unordered_maps</h3>
<p>One map goes from order ID to a struct, and the other from batch ID to a struct:</p>
<pre><code>struct OrderInfo { uint32_t batch; uint64_t open, close; };
struct BatchInfo { uint64_t first_open, last_close; uint32_t still_open; };

std::unordered_map&lt;uint32_t, OrderInfo&gt; orders;
std::unordered_map&lt;uint32_t, BatchInfo&gt; batches;</code></pre>
<p>It is correct, and a query is O(1) expected. But every element is a node of its own, allocated separately, and a lookup <a href="#/cpp-hash/lookup">follows pointers</a> from the bucket to the node. A close does that twice, once in each map.</p>
<div class="anim" data-anim="hp-b-maps"></div>
<p>With 3,000,000 orders in 4,000 batches, loading took about 3,004,000 allocations, one for each node and a few for the bucket arrays.</p>

<h3 id="sec-flat">Two Flat Tables</h3>
<p>The nodes are there so that an element never moves when the map grows. We never hold on to a reference between two lines, so we don't need that. Put the elements in the array itself, with open addressing and linear probing. <a href="#/hot-table/probing">An Order Table with Open Addressing</a> explains how that works, and why the hash is a multiplication.</p>
<p>Most of that page is about deleting. Here <strong>nothing is ever deleted</strong>. An order that closes stays in the table, because somebody may ask for it later. So backward-shift deletion isn't needed, and the whole table is one loop: start at the home slot, and walk until you see the ID or an empty slot.</p>
<div class="anim" data-anim="hp-b-flat"></div>

<h3 id="sec-size">Count the Lines First</h3>
<p>How many slots does the order table need? Each line of the open file is at most one new order, so the number of lines, N, is the bound. It is not in the problem, but it can be had before the first insert: read the file into memory and count the newlines. Then take 2N and round it up to a power of two. For 3,000,000 orders:</p>
<div class="math chain"><span>\(\displaystyle 2 \times 3{,}000{,}000 = 6{,}000{,}000\ \text{slots} \)</span><span>\(\displaystyle \;\rightarrow\; 2^{23} = 8{,}388{,}608\ \text{slots} \)</span></div>
<div class="math chain"><span>\(\displaystyle \alpha = \frac{3{,}000{,}000\ \text{orders}}{8{,}388{,}608\ \text{slots}} \)</span><span>\(\displaystyle \approx 36\% \)</span></div>
<div class="anim" data-anim="hp-b-size"></div>
<p>At that load, the <a href="#/hot-table/probes">probe formulas</a> give 1.28 slots for an ID that is in the table and 1.71 for one that isn't. And the table never grows, so loading never stops to move 3,000,000 orders.</p>
<p>A slot has two 32-bit IDs and two 64-bit times, 24 B without any padding:</p>
<div class="math chain"><span>\(\displaystyle 8{,}388{,}608\ \text{slots} \times \frac{24\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = 201{,}326{,}592\ \text{B} \)</span><span>\(\displaystyle \approx 201\ \text{MB} \)</span></div>
<p>That is not less memory than the map takes. The nodes and buckets of the simple version came to 192 MB. What the flat table saves is the allocations and the pointers, not the bytes.</p>

<h3 id="sec-link">The Order Remembers Its Batch</h3>
<p>Now a close arrives. It has an order ID and a time, and the batch must be updated too. Which batch? Only the open file said that, so the order's slot has to remember it. That is the reason for the second ID in the slot. <strong>A close finds the order, and the order finds the batch.</strong></p>
<div class="anim" data-anim="hp-b-link"></div>
<p>It also means that the whole open file has to be read before the close file. A close can only be applied to an order that is already in the table.</p>

<h3 id="sec-count">When Is a Batch Finished?</h3>
<p>The start of a batch is the smallest open time of its orders, and a running minimum is enough for it. The end is harder. A running maximum gives the latest close <em>so far</em>, and that is the end only if no order is still open. To find that out, we could go through all the orders of the batch. But the question is only whether there are any, so a number will do: <strong>an open adds 1 to the batch's count, and a close subtracts 1</strong>. The end is the latest close if the count is 0, and 0 otherwise.</p>
<div class="anim" data-anim="hp-b-count"></div>
<p>So a batch slot holds the batch ID, the count, the earliest open and the latest close. That is 24 B again.</p>
<p>Both files are sorted by time, so the first open that we see for a batch is already the smallest, and each close is at least as late as the one before. The min and the max never have to correct anything. They stay in the code because they cost almost nothing, and with them the totals don't depend on the order of the lines.</p>

<h3 id="sec-grow">A Table That Starts Small</h3>
<p>How many slots for the batches? Nobody has told us how many there are. They can't outnumber the orders, so the size of the order table would always be enough. But there are only a few thousand, and that would spend another 201 MB on slots that stay empty.</p>
<div class="anim" data-anim="hp-b-waste"></div>
<p>This is a table that may grow. Start with 16,384 slots:</p>
<div class="math chain"><span>\(\displaystyle 16{,}384\ \text{slots} \times \frac{24\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = 393{,}216\ \text{B} \)</span><span>\(\displaystyle \approx 393\ \text{KB} \)</span></div>
<p>When a new batch would make it more than half full, double it. The home of an ID depends on the number of slots, so the slots can't just be copied. Each batch is inserted again into the new table.</p>
<div class="anim" data-anim="hp-b-grow"></div>
<p>Elsewhere in this region, growing is what we avoid. Why is it fine here? It moves a few thousand slots, and it happens while the files are loading, when nobody is waiting for an answer. The first doubling comes with batch number 8,193, so with 4,000 batches it doesn't even happen. <strong>The rule was never that a table must not grow. It must not grow on the hot path.</strong></p>

<h3 id="sec-final">The Final Design</h3>
<p>Both slots begin with a 32-bit ID, so one table serves for both. <code>at</code> returns the slot with the ID, or the empty slot where it belongs, and the caller sees from the ID which of the two it is.</p>
<pre><code>struct Order { uint32_t id, batch; uint64_t open, close; };   <span class="cm">// id 0 = empty, close 0 = open</span>
struct Batch { uint32_t id, still_open; uint64_t first_open, last_close; };

template &lt;class Slot&gt;
struct FlatTable {
  std::vector&lt;Slot&gt; s;                        <span class="cm">// a power of two, all zero</span>
  size_t used = 0;
  explicit FlatTable(size_t slots) : s(slots) {}

  Slot&amp; at(uint32_t id) {
    const size_t mask = s.size() - 1;
    size_t i = id * 0x9E3779B97F4A7C15u &gt;&gt; (64 - std::countr_zero(s.size()));
    while (s[i].id &amp;&amp; s[i].id != id) i = (i + 1) &amp; mask;
    return s[i];
  }
  void grow() {
    FlatTable t(2 * s.size());
    for (const Slot&amp; x : s) if (x.id) t.at(x.id) = x;
    s.swap(t.s);
  }
};</code></pre>
<p>Loading calls <code>open</code> for each line of the first file, and then <code>close</code> for each line of the second. The loop that parses the text is left out here:</p>
<pre><code>struct Span { uint64_t start, end; };

class Rollup {
  FlatTable&lt;Order&gt; orders;
  FlatTable&lt;Batch&gt; batches{16384};
 public:
  size_t errors = 0;
  explicit Rollup(size_t lines)
    : orders(std::bit_ceil(std::max&lt;size_t&gt;(2 * lines, 2))) {}

  void open(uint32_t id, uint32_t batch, uint64_t t) {
    Order&amp; o = orders.at(id);
    if (!id || !batch || o.id) { ++errors; return; }       <span class="cm">// o.id: opened twice</span>
    o = {id, batch, t, 0};
    Batch* b = &amp;batches.at(batch);
    if (!b-&gt;id) {                                          <span class="cm">// a new batch</span>
      if (2 * ++batches.used &gt; batches.s.size()) {
        batches.grow();
        b = &amp;batches.at(batch);                            <span class="cm">// its slot is somewhere else now</span>
      }
      *b = {batch, 0, t, 0};
    }
    b-&gt;first_open = std::min(b-&gt;first_open, t);
    ++b-&gt;still_open;
  }
  void close(uint32_t id, uint64_t t) {
    Order&amp; o = orders.at(id);
    if (!o.id || o.close || !t || t &lt; o.open) { ++errors; return; }
    o.close = t;
    Batch&amp; b = batches.at(o.batch);
    b.last_close = std::max(b.last_close, t);
    --b.still_open;
  }
  std::optional&lt;Span&gt; order(uint32_t id) {
    const Order&amp; o = orders.at(id);
    if (!o.id) return std::nullopt;
    return Span{o.open, o.close};
  }
  std::optional&lt;Span&gt; batch(uint32_t id) {
    const Batch&amp; b = batches.at(id);
    if (!b.id) return std::nullopt;
    return Span{b.first_open, b.still_open ? 0 : b.last_close};
  }
};</code></pre>
<p>Loading is linear in the lines of both files, and the batches are updated in the same two passes. A query for an order or for a batch is one table lookup, O(1) expected, and it doesn't allocate. However many orders a batch has, its answer is in one slot.</p>
<p>Measured on a Core i7-8565U under WSL2 with 3,000,000 orders in 4,000 batches, where every order closes, and the closes come in random order. The ranges are from three runs:</p>
<div class="tbl"><table>
<thead><tr><th>Version</th><th>Loading, without the parsing</th><th>Average time per order query</th><th>Calls to <code>operator new</code></th><th>Memory</th></tr></thead>
<tbody>
<tr><td>two <code>unordered_map</code>s</td><td>2.3 to 2.5 s</td><td>119 to 134 ns</td><td>3,004,028</td><td>192 MB</td></tr>
<tr><td>two flat tables</td><td>0.71 to 0.73 s</td><td>36 to 42 ns</td><td>3</td><td>202 MB</td></tr>
</tbody>
</table></div>
<p>The edges. The files come from somewhere else, so a bad line must not damage the totals. It is skipped and counted:</p>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>What happens</th></tr></thead>
<tbody>
<tr><td>Close for an order that was never opened</td><td><code>at</code> returns an empty slot. Skipped, and counted as an error.</td></tr>
<tr><td>The same order closes twice</td><td>The slot already has a close time, so the second close is skipped and counted. Otherwise it would subtract 1 a second time. If one other order is still open, the count is then 0, and the batch looks finished.</td></tr>
<tr><td>The same order is opened twice</td><td>The slot is already in use, so the second open is skipped and counted. Otherwise it would add 1 a second time, and the batch would never finish.</td></tr>
<tr><td>Close time before the open time</td><td>Skipped and counted. The order stays open, so its end and its batch's end are 0 unless a valid close follows.</td></tr>
<tr><td>Close time 0</td><td>0 means "not closed", so it can't be a real time. Skipped and counted.</td></tr>
<tr><td>ID 0</td><td>0 marks an empty slot, so it can't be a real ID. An open with it is skipped and counted, and a query for it finds nothing. If 0 were a valid ID, the marker would have to be another value that isn't.</td></tr>
<tr><td>Query for an ID that isn't there</td><td>Returns "not found", an empty <code>optional</code>. That is different from an end of 0, which says that the ID is known and not finished.</td></tr>
<tr><td>Empty open file</td><td>N is 0. The table gets 2 slots, since a shift by 64 bits would be undefined with a single one.</td></tr>
</tbody>
</table></div>
<p>What we gave up, or rely on:</p>
<ul>
<li>The open file has to be complete before the first close. If both came as one live stream, a count of 0 would only mean that no order is open <em>right now</em>, and another one could still be opened.</li>
<li>The open file is scanned twice, once to count the lines and once to parse them.</li>
<li>24 B doesn't divide 64 B, so one slot in four lies across two cache lines. Padding to 32 B would avoid it, and the table would be a third larger.</li>
<li>A batch can't list its orders. It knows how many are open, and not which ones.</li>
</ul>

<h3 id="sec-trace">Trace: Seven Lines and Two Questions</h3>
<div class="anim" data-anim="hp-b-trace"></div>

<h3 id="sec-dense">Optional: Skip the Second Lookup</h3>
<p>A close hashes twice: the order ID, and then the batch ID that it found. But the batch was already looked up when the order was opened. Could the order remember the <em>result</em> of that lookup, and not the ID? Not as a slot number, because growing the table moves the batches to other slots.</p>
<p>So give the batches a place that doesn't change. Keep their records in an array of their own, in order of arrival, and let the batch table map an ID to an index in that array. An order then stores the index, and a close goes straight to the record. It is the same split as in the <a href="#/hot-packed/set">packed set</a>, a dense array and a table of indices.</p>
<div class="anim" data-anim="hp-b-dense"></div>
<pre><code>struct BatchRef { uint32_t id, index; };      <span class="cm">// a slot of the batch table, 8 B</span>
struct BatchRec { uint64_t first_open, last_close; uint32_t still_open; };

FlatTable&lt;BatchRef&gt; index{16384};
std::vector&lt;BatchRec&gt; recs;                   <span class="cm">// orders store an index into this</span>

<span class="cm">// in close, in place of batches.at(o.batch):</span>
BatchRec&amp; b = recs[o.batch];</code></pre>
<p>Growing the table now moves 8 B slots and never a record. The vector of records may still move when it grows itself, and that is harmless: an index means the same element before and after, where a pointer wouldn't.</p>
<p>It is optional because it has a price. A batch query now reads the table and then the record, two loads where one depends on the other, and the queries are the part that has to be fast. What it saves is a multiplication and a probe per close, in a table of 393 KB that fits in the L2 cache of a current server core. It pays off when closes are much more frequent than batch queries, or when the records are large.</p>

<h3 id="sec-interview">The Short Answer</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "At startup I parse both files into two flat, open-addressed tables. Orders hold open time, close time and batch ID. Batches hold the earliest open, the latest close and a count of orders still open. A close looks up the order, then its batch. Each query is one O(1) expected lookup, and a batch's end is 0 unless its open count is 0. I count the lines first, so the order table never resizes. The batch table starts small and doubles, which is fine because it happens at startup."</div>

<p class="refs">References: both versions of the tables were compared with the two <code>unordered_map</code>s on 3,000 random pairs of files, with unknown IDs, double opens, double closes and closes before the open, and on 100,000 orders in about 37,000 batches, where the batch table grows, GCC 15.2, <code>-std=c++20 -O2</code>, and again with AddressSanitizer and UndefinedBehaviorSanitizer · allocations and their sizes were counted by replacing <code>operator new</code> · Knuth, The Art of Computer Programming, volume 3, section 6.4 (probe counts of linear probing)</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A build farm writes one file of task starts and one of task ends, and this page's design loads both. Go through the lines by hand. Give every error, the count of each build after the last line, and the start and end that are reported for each build. Then say what build 600 would report if a second end of the same task weren't detected, right after the line at 3,005 ms and after the last line.</p><p>Given:</p><ul><li>Start file, each line with task ID, build ID and time in ms:<ul><li>41207, 600, 1,020</li><li>41233, 600, 1,045</li><li>58810, 615, 1,200</li><li>41207, 600, 1,260</li><li>60042, 615, 1,310</li><li>73115, 622, 1,480</li></ul></li><li>End file, each line with task ID and time in ms:<ul><li>73115, 1,400</li><li>41233, 2,350</li><li>58810, 2,900</li><li>41233, 3,005</li><li>99120, 3,200</li><li>41207, 3,470</li></ul></li><li>A bad line is skipped and counted, as on this page</li><li>The count of open tasks is an unsigned 32-bit integer</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>The start file.</strong> Five tasks are new. The line at 1,260 ms opens task 41207 again, and its slot is already in use, so it is the <strong>first error</strong>. After the file, build 600 has 2 open tasks and starts at 1,020 ms, build 615 has 2 and starts at 1,200 ms, and build 622 has 1 and starts at 1,480 ms.</li>
<li><strong>The end file.</strong>
<div class="tbl"><table><thead><tr><th>Line</th><th>What happens</th><th>Open tasks of the build after it</th></tr></thead><tbody>
<tr><td>73115 at 1,400 ms</td><td><strong>error</strong>, the task started at 1,480 ms</td><td>build 622: 1</td></tr>
<tr><td>41233 at 2,350 ms</td><td>ends, build 600's last end is 2,350 ms</td><td>build 600: 1</td></tr>
<tr><td>58810 at 2,900 ms</td><td>ends, build 615's last end is 2,900 ms</td><td>build 615: 1</td></tr>
<tr><td>41233 at 3,005 ms</td><td><strong>error</strong>, the task has already ended</td><td>build 600: 1</td></tr>
<tr><td>99120 at 3,200 ms</td><td><strong>error</strong>, the task never started</td><td>none changes</td></tr>
<tr><td>41207 at 3,470 ms</td><td>ends, build 600's last end is 3,470 ms</td><td>build 600: 0</td></tr>
</tbody></table></div></li>
<li><strong>The answers.</strong> There are <strong>4 errors</strong>.
<ul>
<li>Build 600: count 0, so it reports <strong>(1,020 ms, 3,470 ms)</strong>.</li>
<li>Build 615: count 1, because task 60042 never ended. It reports <strong>(1,200 ms, 0)</strong>.</li>
<li>Build 622: count 1, because its only end was rejected. It reports <strong>(1,480 ms, 0)</strong>.</li>
</ul></li>
<li><strong>Without the check, after the line at 3,005 ms.</strong> The line would subtract 1 again, and the count would go from 1 to 0 while task 41207 is still running. Build 600 would report <strong>(1,020 ms, 3,005 ms)</strong>, a finished build with a wrong end.</li>
<li><strong>Without the check, after the last line.</strong> Task 41207 ends for real and subtracts 1 from 0. An unsigned 32-bit count wraps around to 4,294,967,295. That isn't 0, so build 600 would report <strong>(1,020 ms, 0)</strong>, and it would look unfinished forever. One repeated line gives two different wrong answers, depending on when somebody asks.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>Adapt this page's design to a live stream. A cluster scheduler publishes task starts and task ends as they happen, mixed in one stream, and a monitor has to send one notification for each job, at the moment when its last task ends. Explain why "the count of open tasks is 0" no longer means that a job is finished, and fix it. Then lay out the job slot, choose the size of both tables, give their memory, and write the two handlers.</p><p>Given:</p><ul><li>At most 5,400,000 tasks and 36,000 jobs in a day. Nothing is removed until a nightly restart, which clears both tables</li><li><code>start(task, job, tasks_in_job, t)</code>: every start of a job carries the same total number of tasks in that job, from 1 to 200,000</li><li><code>end(task, t)</code></li><li>Every task starts once and ends once, its start comes before its end, the whole stream is in time order, and no message is lost or repeated</li><li>IDs are 32-bit and never 0. Times are 64-bit, in ns, and never 0</li><li>A task slot holds the task ID, the job ID, the start and the end. Slots are aligned to 8 B</li><li>The number of slots is a power of two and at least twice the largest number of elements</li><li><code>at(id)</code> returns the slot with that ID, or the empty slot where it belongs, as on this page</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>What breaks.</strong> On this page, every open was read before the first close. So when a count fell to 0, all orders of the batch had been added before, and none could follow. In a mixed stream, a job with three tasks can start its first task and end it before the second one starts. Its count goes 1, 0, 1, and a monitor that looks for 0 would report the job as finished too early, and then again later.</li>
<li><strong>The fix.</strong> Count the tasks that <em>haven't ended</em>, and not the tasks that are open. The number of those is known at the first start, since the message has the total. So the job's counter begins at <code>tasks_in_job</code>, a start doesn't change it, and each end subtracts 1. Every task ends exactly once, so the counter reaches 0 exactly once, at the last end.</li>
<li><strong>The job slot.</strong> It holds the job ID (4 B), the tasks left (4 B), the start (8 B) and the end (8 B), 24 B in all. The stream is in time order, so the job's first start is the earliest, and the end message that brings the counter to 0 has the latest time. No min and no max are needed, and the end is written only once.</li>
<li><strong>The task table.</strong> Twice the maximum is 2 × 5,400,000 = 10,800,000 slots, and the next power of two is 2<sup>24</sup> = <strong>16,777,216 slots</strong>. A task slot is 4 B + 4 B + 8 B + 8 B = 24 B.<div class="math chain"><span>\(\displaystyle S_{task} = 16{,}777{,}216\ \text{slots} \times \frac{24\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{402{,}653{,}184}\ \textbf{B} \)</span></div></li>
<li><strong>The job table.</strong> Twice the maximum is 2 × 36,000 = 72,000 slots, and the next power of two is 2<sup>17</sup> = <strong>131,072 slots</strong>.<div class="math chain"><span>\(\displaystyle S_{job} = 131{,}072\ \text{slots} \times \frac{24\ \text{B}}{1\ \text{slot}} \)</span><span>\(\displaystyle = \mathbf{3{,}145{,}728}\ \textbf{B} \)</span></div>This table should have its full size from the start. Growing was fine at startup, but here it would happen in the middle of the stream and hold up the messages behind it. The limit is given, and the full table takes less than 1% of the memory of the other one.</li>
<li><strong>The handlers.</strong>
<pre><code>void start(uint32_t task, uint32_t job, uint32_t tasks_in_job, uint64_t t) {
  tasks.at(task) = {task, job, t, 0};
  Job&amp; j = jobs.at(job);
  if (!j.id) j = {job, tasks_in_job, t, 0};     <span class="cm">// first task: the earliest start</span>
}
void end(uint32_t task, uint64_t t) {
  Task&amp; k = tasks.at(task);
  k.end = t;
  Job&amp; j = jobs.at(k.job);
  if (--j.left == 0) { j.end = t; notify(j.id, j.start, j.end); }
}</code></pre>
Each one is two lookups, O(1) expected, and neither allocates. Both tables must be written to at startup, so that the stream doesn't take the page faults.</li>
<li><strong>What the fix relies on.</strong> The total in the start message. Without it, no count can tell "all done" from "nothing running at the moment", and the scheduler would have to send an explicit "no more tasks" message for each job. Then a job is finished when that message has arrived <em>and</em> its count of open tasks is 0.</li>
</ol>`
      }
    ]
  }
}
]);
