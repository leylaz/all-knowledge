/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   How to Design a Hot-Path Structure: the framework that the other pages apply.
   A new pattern page adds a row to the table in sec-patterns.
   Code checked with GCC 15.2 on x86-64 Linux. Drawings are in js/hotpath.js.
   Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-design",
  region: "hotds",
  title: "How to Design a Hot-Path Structure",
  sections: [
    { id: "problem", label: "The Problem: Time Every Ack" },
    { id: "shapes", label: "Step 1: What Comes In, What Goes Out" },
    { id: "state", label: "Step 2: What Must Be Remembered" },
    { id: "simple", label: "Step 3: The Simple Version" },
    { id: "bound", label: "Step 4: Find the Bound" },
    { id: "waste", label: "Step 5: Hunt for Waste" },
    { id: "edges", label: "Step 6: Check the Edges" },
    { id: "result", label: "The Result" },
    { id: "patterns", label: "The Framework on Every Pattern" }
  ],
  body: String.raw`
<p>The pages of this region solve different problems, and they all get to their answers in the same way. This page is about that way: six steps, and the reason why each one comes where it does. The order matters, because every step needs something that the one before it found.</p>
<p>One small example goes through all six steps, so here is the full problem first.</p>

<h3 id="sec-problem">The Problem: Time Every Ack</h3>
<p>Our trading program sends messages to an exchange, such as new orders and cancels. It numbers them 1, 2, 3 and so on, and writes the number into each message. For every message that it receives, the exchange sends back a short reply called an acknowledgment, or <em>ack</em>. The ack contains the number of the message that it answers, and no time.</p>
<p>We want to know how long each message took to be acknowledged. This is its <strong>round-trip time</strong>: the time at which our program received the ack, minus the time at which our program sent the message. Both times are read from the same clock, on our machine. For example, if message 42 was sent at 14 µs and its ack arrived at 45 µs, the round-trip time is 31 µs.</p>
<p>We have to write the structure that measures this. It has two functions, and our own program calls both of them. The exchange never calls anything. It only sends acks over the network.</p>
<pre><code><span class="cm">// our program calls this just before it sends message number seq</span>
bool send(uint64_t seq, uint64_t now);

<span class="cm">// our program calls this when the ack for message number seq arrives</span>
uint64_t ack(uint64_t seq, uint64_t now);</code></pre>
<p>In both calls, <code>seq</code> is the message number and <code>now</code> is the current time in ns, which our program has just read from its clock. <code>send</code> returns whether the message may be sent. <code>ack</code> returns the round-trip time in ns, or 0 if no message with that number is waiting for an ack.</p>
<p>These rules hold:</p>
<ul>
<li>The program calls <code>send</code> with consecutive numbers, starting at 1. If <code>send</code> returns false, the program doesn't send the message, and tries the same number again later.</li>
<li>Acks can arrive in any order. The ack for message 43 may come before the ack for message 42.</li>
<li>The exchange sets a limit: message number n + 8 may be sent only after message n has been acknowledged. Message 49, for example, has to wait for the ack of message 41. <code>send</code> has to enforce this limit, by returning false.</li>
<li>An ack can arrive twice, or contain a number that was never sent. Neither may produce a round-trip time.</li>
<li>An ack always arrives at least 1 ns after its message was sent, so a real round-trip time is never 0.</li>
<li>One thread makes all the calls.</li>
</ul>

<h3 id="sec-shapes">Step 1: What Comes In, What Goes Out</h3>
<p>Write down every call: who makes it, what the caller passes in, what the call returns, and the exact shape of both. Shape means the type, the size, and the order in which things arrive. Also write down how often each call happens, since the most frequent one is the one worth making fast. This comes first because every later decision is checked against it. A design for the wrong calls can't be repaired by making it faster.</p>
<p>In the example, our program makes both calls:</p>
<div class="tbl"><table>
<thead><tr><th>Call</th><th>When our program makes it</th><th>What our program passes in</th><th>What the call returns</th></tr></thead>
<tbody>
<tr><td><code>send(seq, now)</code></td><td>once per message, just before sending it, and again if the limit made it wait</td><td>the message number and the current time, 8 B each</td><td>true if the message may be sent, false if it has to wait</td></tr>
<tr><td><code>ack(seq, now)</code></td><td>once per ack that arrives</td><td>the message number from the ack and the current time, 8 B each</td><td>the round-trip time in ns, or 0 if no such message is waiting</td></tr>
</tbody>
</table></div>
<p>Both run about once per message, so both have to be fast. The numbers passed to <code>send</code> arrive in order, and the numbers passed to <code>ack</code> don't have to.</p>
<p>Sometimes this step alone tells you what kind of problem you have. Suppose you are <em>given</em> a call with one fixed shape, and you are asked to <em>provide</em> one with a different shape. Then nothing has to be searched or sorted. It is a <strong>wrapper</strong>, also called an adapter, and its whole difficulty is that the two shapes don't line up. One call to the source brings more than this caller wants, or less. Whatever doesn't fit one call is carried over to the next.</p>
<div class="anim" data-anim="hp-d-shape"></div>
<p><a href="#/hot-chunk">Reading Any Size from a Fixed-Size Source</a> is a problem of exactly this kind, and most of its design follows from noticing that.</p>

<h3 id="sec-state">Step 2: What Must Be Remembered</h3>
<p>Now compare the two sides. Is there anything in the answer that can't be computed from the arguments of this call? It must have come from an earlier call, so something has to remember it in between. That is the <strong>state</strong>, and it is all that a data structure is for.</p>
<p>This step comes before choosing any container, because a container is only a way to hold the state. If you begin with "I'll use a hash map", you have decided how to store something before knowing what it is. It also keeps the state small. For each thing that you want to store, name the later call that reads it. If there is none, don't store it.</p>
<p>In the example, take the call <code>ack(42, now)</code>. Its arguments are the message number, 42, and the time at which the ack arrived. To compute the round-trip time, it also needs the time at which message 42 was sent, and that is not one of its arguments. Our program passed that time to an earlier call, <code>send(42, now)</code>. So <code>send</code> has to store the send time together with the message number, and <code>ack</code> reads it. After that, no later call needs the send time of message 42, so <code>ack</code> can delete it.</p>
<div class="anim" data-anim="hp-d-state"></div>

<h3 id="sec-simple">Step 3: The Simple Version</h3>
<p>Write it with whatever is easiest, such as a hash map or a vector, and don't think about speed yet. There are two reasons to do this before anything clever. A version that is obviously correct shows that steps 1 and 2 were right, and later it is what the fast version is tested against. It also gives the next steps something to look at. Waste can only be found in a design that exists.</p>
<p>Here, that is an <code>unordered_map</code> from message number to send time. <code>send</code> inserts the message number and the send time. <code>ack</code> looks up the number, subtracts the send time from the current time, and erases the entry. To enforce the limit, <code>send</code> first checks whether message seq − 8 is still in the map, and returns false if it is.</p>
<div class="anim" data-anim="hp-d-simple"></div>

<h3 id="sec-bound">Step 4: Find the Bound</h3>
<p>Ask for <strong>the most you could ever hold at once</strong>. Not the total over the day, only what is in the structure at the same moment. The standard containers can't ask this question, so they have to be ready to grow, and growing is where their allocations come from. You can ask it, and the answer is usually in the problem: a risk limit, a window, a capacity, or the size of one chunk.</p>
<p>This is the step that makes the hot path possible. With the number in hand, allocate everything once at startup, and <a href="#/hot-method/prefault">write to every page</a> of it. The allocation alone isn't enough, because the kernel only finds memory for a page when the page is first touched. After both, the hot path has no <code>malloc</code> and no first-touch page faults.</p>
<p>It comes before the hunt for waste because it decides what counts as waste. A node for each element is needed in a container that grows, and it is pure cost in one that doesn't.</p>
<p>In the example, the bound is the limit set by the exchange: message n + 8 may be sent only after message n has been acknowledged. Suppose the oldest message still waiting is number 41. Then message 49 can't be sent yet, so only messages 41 to 48 can be waiting. That is 8 messages, so 8 slots are always enough.</p>
<div class="anim" data-anim="hp-d-bound"></div>

<h3 id="sec-waste">Step 5: Hunt for Waste</h3>
<p>Go through the simple version and ask of each piece of work whether the problem needs it. Four kinds of waste turn up again and again:</p>
<ul>
<li><strong>Allocations.</strong> Each one can hit the <a href="#/hot-method/tail">slow tail of <code>malloc</code></a>. The bound from step 4 usually removes them all.</li>
<li><strong>Extra copies.</strong> If bytes pass through a place only to be copied on from there, ask whether they could be written to the final place directly.</li>
<li><strong>Pointer chasing.</strong> The address of the next load comes from the last one, so the core can't start it early, and each step can be a cache miss. Neighbors in an array need no pointers.</li>
<li><strong>Searching for something you could index directly.</strong> If the key already says where the element is, a hash or a scan computes what you knew before.</li>
</ul>
<p>Fix one at a time, and check the result against the simple version after each. Then you can say why every part of the design is there.</p>
<p>The example has the last kind. The message numbers are consecutive, and all the waiting messages lie within 8 numbers in a row, such as 41 to 48. Two numbers can only share the same low 3 bits if they are a multiple of 8 apart, and two waiting messages are never that far apart. So <code>number &amp; 7</code> gives each waiting message a slot of its own. The hash, the bucket and the pointer all disappear.</p>
<div class="anim" data-anim="hp-d-index"></div>

<h3 id="sec-edges">Step 6: Check the Edges</h3>
<p>Every fix in step 5 used a property of the problem, and the edges are where such properties stop being true. That is why this step is last: each change to the design moves the edges, so checking them earlier means checking them twice. Go through the same short list every time:</p>
<ul>
<li><strong>Empty.</strong> What does a call return when there is nothing to return? It must be different from every real answer.</li>
<li><strong>Full.</strong> A fixed size can run out, and someone has to <a href="#/hot-method/full">decide what happens then</a>: reject, drop the oldest, or take a slow path.</li>
<li><strong>Short.</strong> The source can give less than you asked for, or nothing.</li>
<li><strong>Duplicates.</strong> The same key or message can come twice, and so can one that you have never seen.</li>
</ul>
<p>For the example, all of these come down to one comparison. The slot says where the message <em>would</em> be, and only the stored number says whether it is there.</p>
<div class="anim" data-anim="hp-d-edges"></div>

<h3 id="sec-result">The Result</h3>
<pre><code>struct AckTimer {
  struct Slot { uint64_t seq, sent_ns; };        <span class="cm">// seq 0 = empty, real numbers start at 1</span>
  Slot s[8] = {};

  bool send(uint64_t seq, uint64_t now) {
    Slot&amp; x = s[seq &amp; 7];
    if (x.seq) return false;                     <span class="cm">// full: message seq - 8 is still waiting</span>
    x = {seq, now};
    return true;
  }
  uint64_t ack(uint64_t seq, uint64_t now) {     <span class="cm">// 0 = no such message is waiting</span>
    Slot&amp; x = s[seq &amp; 7];
    if (seq == 0 || x.seq != seq) return 0;
    x.seq = 0;
    return now - x.sent_ns;
  }
};</code></pre>
<p>The whole structure is 8 × 16 B = 128 B. Each call computes one index, does one or two compares, and touches one slot. None of this required a clever idea. The slot number came from asking what the key already tells us, and that question only made sense once the bound was known.</p>
<p>The last thing to say about any design is what was given up for it. Here the limit of 8 is built in, and the numbers have to be consecutive. If the exchange changed either rule, the design would have to change too.</p>

<h3 id="sec-patterns">The Framework on Every Pattern</h3>
<p>These are the answers to steps 2, 4 and 5 for each structure in this region. Read a row from left to right. What is remembered says what the structure holds, the bound says how much memory to take at startup, and the last column says why it doesn't look like the standard container any more.</p>
<div class="tbl"><table>
<thead><tr><th>Pattern</th><th>What is remembered between calls, or between steps of one pass</th><th>What bounds it</th><th>What waste was removed</th></tr></thead>
<tbody>
<tr><td><a href="#/hot-method">Open orders by last message</a></td><td>every open order, and the order in which they were last heard from</td><td>the risk limit, 4,000 open orders</td><td><ul><li>one <code>malloc</code> per new order</li><li>8 B pointers as links, now 4 B indices</li><li>branches for the two ends of the list, now a sentinel</li></ul></td></tr>
<tr><td><a href="#/hot-table">Order table</a></td><td>price and quantity of every live order, by ID</td><td>at most 1,000,000 live orders, in 2,097,152 slots</td><td><ul><li>one <code>malloc</code> per insert</li><li>the pointers from bucket to node to node</li><li>a division per lookup, now a multiply and a shift</li></ul></td></tr>
<tr><td><a href="#/hot-lru">LRU cache</a></td><td>the cached instruments by symbol, and the order in which they were used</td><td>the capacity of the cache, 4,096 instruments</td><td><ul><li>two <code>malloc</code> calls per insert and two frees per eviction, because the evicted node is reused</li><li>the pointers from bucket to map node to list node</li></ul></td></tr>
<tr><td><a href="#/hot-packed/ring">Ring buffer</a></td><td>the last N trades, and where the oldest one is</td><td>N itself, 1,000 trades in 1,024 slots</td><td><ul><li>shifting every trade when the oldest one leaves</li></ul></td></tr>
<tr><td><a href="#/hot-packed/set">Packed set with a random pick</a></td><td>the ID of every open order, and the index of each ID</td><td>the largest number of open orders</td><td><ul><li>one <code>malloc</code> per insert</li><li>searching for an occupied slot, since an array without gaps can be indexed by a random number</li></ul></td></tr>
<tr><td><a href="#/hot-weighted">Weighted pick</a></td><td>the packed set, the quantity of each order, and sums of blocks of quantities</td><td>the largest number of open orders, with one sum for each</td><td><ul><li>rewriting every later running total when one quantity changes</li></ul></td></tr>
<tr><td><a href="#/hot-chunk">Chunk reader</a></td><td>the bytes that were fetched and not yet delivered</td><td>one chunk, 4,096 B</td><td><ul><li>a region that grows with the stream</li><li>both copies of every whole chunk that goes straight to the caller</li></ul></td></tr>
<tr><td><a href="#/hot-queue">Bounded queue</a></td><td>one number, the finish time of the last accepted sample</td><td>N + 1 samples in the system, one on the machine and N in line</td><td><ul><li>storing the line at all, since the finish times in it are always T apart</li></ul></td></tr>
<tr><td><a href="#/hot-k-smallest">K smallest</a></td><td>the K smallest values so far, with the largest of them on top</td><td>K itself</td><td><ul><li>putting the values that aren't in the answer in order</li></ul></td></tr>
<tr><td><a href="#/hot-sweep">Busiest point</a></td><td>the sorted starts, the sorted ends, and a running count</td><td>two events per lamp, 200,000 in all</td><td><ul><li>a counter for every empty point</li></ul></td></tr>
<tr><td><a href="#/hot-rollup">Orders rolled up into batches</a></td><td>every order with its times and its batch, and for each batch the earliest open, the latest close and a count of open orders</td><td>the lines of the open file for the orders, and a few thousand batches in a table that may double at startup</td><td><ul><li>one <code>malloc</code> per order and per batch</li><li>the pointers from bucket to node, twice per close</li><li>a batch table as large as the order table</li></ul></td></tr>
<tr><td><a href="#/hot-window">Everything except a window</a></td><td>the min and max of every suffix, and the running min and max of the prefix</td><td>one pair per price, and one for the empty suffix</td><td><ul><li>reading all the remaining prices again for every cut</li></ul></td></tr>
</tbody>
</table></div>
<p>The third column is the one to practice. In almost every row the bound was already in the problem, and nobody had called it a data structure decision. For the batches, it had to be counted from the input first.</p>

<p class="refs">References: the code on this page was compiled and tested with GCC 15.2 (<code>-std=c++20 -O2</code>, and again with AddressSanitizer and UndefinedBehaviorSanitizer) on Ubuntu under WSL2 · the facts in the table come from the linked pages, which name their own sources</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>Use the six steps to design a filter that removes duplicate market data packets. An exchange sends every packet twice, on two separate lines, and the program should process whichever copy arrives first.</p><p>Given:</p><ul><li>Packets have consecutive 64-bit sequence numbers, starting at 1, and both lines use the same numbers</li><li>Each line sends at most 2,000,000 packets/s</li><li>A packet's second copy arrives at most 8 ms after its first</li><li>Either line can lose packets, and packets on one line never overtake each other</li><li>One thread reads both lines</li><li>Simple version: <code>std::unordered_set&lt;uint64_t&gt;</code>, whose node is an 8 B pointer and the 8 B number, in a 32 B <code>malloc</code> chunk. Ignore the bucket array</li><li>64 B cache lines and 4,096 B pages</li></ul><p>Give the size of your state in bytes and in cache lines, and compare it with the nodes of the simple version at the same bound.</p>`,
        a: String.raw`<ol class="steps">
<li><strong>In and out.</strong> One call: a sequence number comes in, and "first copy" or "duplicate" goes out. It runs for every packet on both lines, so up to 4,000,000 times per second.</li>
<li><strong>State.</strong> The number alone doesn't say whether its other copy was here before. So remember which numbers have been seen. That is one bit of information for each number, and no packet contents.</li>
<li><strong>Simple version.</strong> Insert each number into the <code>unordered_set</code>, and the result of the insert says whether it was new. It is correct, it calls <code>malloc</code> for every new packet, and it grows all day.</li>
<li><strong>Bound.</strong> A number matters only until its second copy can no longer arrive. In that time, the faster line can move ahead by this many packets:<div class="math chain"><span>\(\displaystyle D = \frac{2{,}000{,}000\ \text{packets}}{1000\ \text{ms}} \times 8\ \text{ms} \)</span><span>\(\displaystyle = 16{,}000\ \text{packets} \)</span></div>So a window of the newest 16,384 numbers, the next power of two, always contains every number that can still come again.</li>
<li><strong>Waste.</strong> The numbers are consecutive, so nothing has to be hashed. Number s has bit s &amp; 16,383 in an array of bits. Keep the highest number seen so far, and when a higher one arrives, clear the bits of all the numbers in between, since those bits still belong to numbers 16,384 earlier. At one bit for each number, the array takes:<div class="math chain"><span>\(\displaystyle S = 16{,}384\ \text{bits} \times \frac{1\ \text{B}}{8\ \text{bits}} \)</span><span>\(\displaystyle = \mathbf{2048}\ \textbf{B} \)</span></div><div class="math chain"><span>\(\displaystyle \frac{2048\ \text{B}}{64\ \text{B/line}} \)</span><span>\(\displaystyle = \mathbf{32}\ \textbf{lines} \)</span></div>It is written once at startup, fits in a single page if it is aligned to its size, and stays in the L1 data cache. The nodes of the simple version, holding just the 16,000 numbers of the bound, would take:<div class="math chain"><span>\(\displaystyle 16{,}000\ \text{numbers} \times \frac{32\ \text{B}}{1\ \text{number}} \)</span><span>\(\displaystyle = \mathbf{512{,}000}\ \textbf{B} \)</span></div>That is 250 times as much.</li>
<li><strong>Edges.</strong>
<ul>
<li>Empty: before the first packet, the highest number is 0 and all bits are clear, so packet 1 is new.</li>
<li>A gap: if both lines lose a packet, its bit is cleared when the window passes it and never set. The same place in the code can report the loss.</li>
<li>A jump of 16,384 or more: every old bit is out of date, so clear the whole array once.</li>
<li>Too old: a number 16,384 or more below the highest is outside the window, and its bit now belongs to another number. Drop the packet and count it, because it means that a line broke the 8 ms promise.</li>
</ul></li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>Design a limiter that keeps every trading client below a maximum order rate. <code>allow(client, now)</code> returns whether the client may send an order at this moment. Say what the state is, what bounds it, and how much memory it takes, and show that one call is O(1) without any loop.</p><p>Given:</p><ul><li>400 clients, numbered from 0 to 399</li><li>A client may have at most 250 accepted orders in any window of 1 s, where the window at time t covers the times after t − 1 s, up to and including t</li><li>Rejected orders don't count</li><li><code>now</code> is a signed 64-bit time in ns from a clock that starts at 0 or later and never goes backwards</li><li>Simple version: one <code>std::deque</code> of accepted times per client. Each call removes the times that are too old from the front, and compares the size with 250</li><li>Keep a 4 B index for each client, in an array of its own, and ignore padding</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>In and out.</strong> A client number and a time come in, and yes or no goes out. Only an accepted order changes anything.</li>
<li><strong>State.</strong> The answer depends on earlier orders, so their times have to be remembered. But the question is not how many orders are in the window. It is whether there are already 250. There are exactly if the <strong>250th most recent accepted order</strong> is still in the window, since all the later ones then are too. So no call ever needs a time older than that one.</li>
<li><strong>Bound.</strong> That gives 250 times per client, and it is exact. At startup, allocate one array for all clients, plus an index for each.<div class="math chain"><span>\(\displaystyle m = 250\ \text{times} \times \frac{8\ \text{B}}{1\ \text{time}} + 4\ \text{B} \)</span><span>\(\displaystyle = 2004\ \text{B per client} \)</span></div><div class="math chain"><span>\(\displaystyle M = 400\ \text{clients} \times \frac{2004\ \text{B}}{1\ \text{client}} \)</span><span>\(\displaystyle = \mathbf{801{,}600}\ \textbf{B} \)</span></div></li>
<li><strong>Waste.</strong> The deque allocates and frees chunks as it moves along, and after a quiet moment a single call may have to remove up to 250 old times. Neither is needed. Give each client a ring of 250 slots and an index <code>next</code>, the slot to be written next. The ring is always full, so that slot holds the oldest of the 250 times, which is exactly the one to check:
<pre><code>bool allow(uint32_t c, int64_t now) {
  int64_t&amp; oldest = t[c * 250 + next[c]];
  if (now - oldest &lt; 1'000'000'000) return false;
  oldest = now;                              <span class="cm">// the newest replaces the oldest</span>
  if (++next[c] == 250) next[c] = 0;
  return true;
}</code></pre>
One load of the index, one load of the time, one compare, and at most two stores. Old times are never removed. They are overwritten when their turn comes.</li>
<li><strong>Edges.</strong>
<ul>
<li>Empty: a new client has no 250th order. Fill all the slots with −1,000,000,000 ns at startup, and the check passes even at time 0. The same writes prefault the array.</li>
<li>Full: when the limit is reached, the call returns no and changes nothing, so rejected orders don't count.</li>
<li>Exactly 1 s: an order at t − 1 s is outside the window, so a difference of exactly 1,000,000,000 ns must be allowed. That is why the comparison is "less than".</li>
<li>Duplicates: two orders can have the same time. They take two slots and count as two.</li>
<li>Wrapping: 250 is not a power of two, so a mask doesn't work. The index goes up by one at a time, and a compare replaces the division.</li>
</ul></li>
<li><strong>What is given up.</strong> The limit decides the memory, so raising it while the program runs needs slots that were reserved ahead of time. And the structure can't say how many orders are in the window right now, only whether one more is allowed. That is all that was asked.</li>
</ol>`
      }
    ]
  }
}
]);
