/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   From the Simple Version to the Hot Path: the method, worked on a linked list.
   Measured with GCC 15.2 and glibc 2.43 on x86-64 Linux (WSL2). Drawings are
   in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-method",
  region: "hotds",
  title: "From the Simple Version to the Hot Path",
  sections: [
    { id: "problem", label: "The Problem: The Order We Haven't Heard About" },
    { id: "simple", label: "The Simple Version: std::list" },
    { id: "tail", label: "What Is Wrong: The Tail of malloc" },
    { id: "need", label: "What Do We Really Need?" },
    { id: "array", label: "Allocate Once" },
    { id: "prefault", label: "Write to Every Page First" },
    { id: "index", label: "Link by Index" },
    { id: "free", label: "Free Slots Form Their Own List" },
    { id: "sentinel", label: "A Sentinel Removes the Special Cases" },
    { id: "intrusive", label: "Put the Links Inside the Object" },
    { id: "full", label: "Decide What Happens When It Is Full" },
    { id: "final", label: "The Final Design" },
    { id: "interview", label: "In an Interview" }
  ],
  body: String.raw`
<p>This page shows how to turn an ordinary container into one that is safe on a hot path, where a late answer is as bad as a wrong one. The example is a linked list, because it is small enough to change one piece at a time. Every step answers a problem named just before it, and the result is a building block for the later pages.</p>

<h3 id="sec-problem">The Problem: The Order We Haven't Heard About</h3>
<p>An order gateway sends orders to an exchange and hears back about them: accepted, partly filled, done. If nothing has arrived about some order for too long, something may be wrong, and the gateway should ask. So it wants to know, at any moment, which open order has been silent the longest. It needs four operations:</p>
<ul>
<li><strong>Add</strong> a new order, which counts as just heard from.</li>
<li><strong>Heard</strong>: a message arrived for an order, so it becomes the most recent one. This is the most common operation, since every message causes one.</li>
<li><strong>Done</strong>: an order finished, so remove it, wherever it is.</li>
<li><strong>Stalest</strong>: return the order that has been silent the longest.</li>
</ul>

<h3 id="sec-simple">The Simple Version: std::list</h3>
<p>Keep the orders sorted by last message, most recent first. Each message makes its order the most recent of all, so nothing ever has to be compared: the order moves to the front, and the stalest one is at the back. A sequence where an element leaves the middle and goes to the front is what a doubly linked list is good at. Both neighbors are known, so unlinking is two writes, and no other order moves.</p>
<p>So the first version is a <code>std::list&lt;Order&gt;</code>, plus an iterator for each open order so that a message can find its node. <code>splice</code> moves a node to the front without copying it. It is short, it is correct, and all four operations are O(1).</p>

<h3 id="sec-tail">What Is Wrong: The Tail of malloc</h3>
<p>Every add calls <code>malloc</code> for a node, and every done calls <code>free</code>. On average that is fine, tens of nanoseconds. The trouble is that the average hides a few calls that are far slower, and on a hot path those few are the ones that matter. Each slow case has its own cause:</p>
<ul>
<li><strong>Searching.</strong> When the thread's own cache of free chunks has none of the right size, <code>malloc</code> <a href="#/cpp-malloc/malloc-path">searches its bins</a>, and may split a large chunk or merge small ones, because it has to serve any size in any order.</li>
<li><strong>Locking.</strong> That slower path works on an arena that other threads can use too, so it takes a <a href="#/cpp-heap-growth/arenas">lock</a>, and it waits if another thread has it.</li>
<li><strong>System calls.</strong> When the heap is used up, <code>malloc</code> asks the kernel for more with <a href="#/cpp-heap-growth/top"><code>brk</code></a>, or with <a href="#/cpp-heap-growth/mmap"><code>mmap</code></a> for a large block.</li>
<li><strong>Page faults.</strong> The kernel only hands out addresses at first. The <a href="#/demand-paging/first-touch">first touch</a> of each new page stops the program while the kernel finds a frame for it.</li>
<li><strong>TLB shootdowns.</strong> Freeing a large block calls <code>munmap</code>. The other cores that run threads of the same process may hold translations for those pages, so the kernel <a href="#/shootdown-latency/sources">interrupts them</a>. One thread's <code>free</code> can delay another thread that never allocates.</li>
</ul>
<p>The <a href="#/cpp-heap-growth/hotpath">measurements on the heap page</a> put numbers on this: with a fresh heap, the median <code>malloc(64)</code> took 69 ns and the 99th percentile 3,822 ns.</p>
<p>The second problem is where the nodes are. Each one is wherever <code>malloc</code> found room, so neighbors in the list are not neighbors in memory, and <a href="#/cpp-nodes/chase">following a link is a likely cache miss</a>.</p>

<h3 id="sec-need">What Do We Really Need?</h3>
<p>Why does <code>std::list</code> allocate one node at a time? Because it promises that it can always take one more element, and that it never moves the ones it has. Nobody tells it how many there will be, so it can't get the memory ahead of time.</p>
<p>Go through the operations again. We need O(1) removal from the middle, and we need an order. Those come from the links, and the links stay. Nothing in the list of operations asks for unlimited growth.</p>
<p>So find the limit. A gateway has a risk limit on open orders anyway, and if it is 4,000, no more than 4,000 nodes can ever be in use. That one number is what makes everything below possible.</p>

<h3 id="sec-array">Allocate Once</h3>
<p>With a known maximum, take all the nodes at startup, as one array. Adding an order then means using a node that already exists. <code>malloc</code> runs once, before trading starts, when nobody is waiting for it.</p>
<p>The array also fixes the scattering. All the nodes are in one block, packed together without <a href="#/cpp-malloc/chunks">malloc's header</a> between them. The list's order is still given by the links and not by the position, so a walk still jumps around, but only inside a block small enough to stay in the L2 cache.</p>
<div class="anim" data-anim="hp-list-array"></div>

<h3 id="sec-prefault">Write to Every Page First</h3>
<p>Allocating at startup is not enough. A fresh block is only a range of addresses, and the kernel finds the memory behind it one page at a time, when each page is first touched. If the first touch is the first order that lands on a page, we have moved the <code>malloc</code> off the hot path and left the page fault on it.</p>
<p>So touch every page at startup, and <strong>touch it with a write</strong>. A read isn't enough. When a program reads a page that has never been written, the kernel doesn't have to give it any memory, since the answer is known to be zero. It maps one <a href="#/demand-paging/backing">shared page of zeros</a>, read-only, and returns. The first write to that page then faults <em>again</em>, because now the program needs a frame of its own.</p>
<p>The number of faults is easy to predict, so it is easy to check. A page-aligned array of 128 KiB on 4 KiB pages has 128 KiB / 4 KiB = 32 pages. Counting minor faults with <code>getrusage</code> gives:</p>
<div class="tbl"><table>
<thead><tr><th>Startup code for 128 KiB from <code>mmap</code></th><th>Faults at startup</th><th>Faults at the first write afterwards</th></tr></thead>
<tbody>
<tr><td>nothing</td><td>0 faults</td><td>32 faults</td></tr>
<tr><td>read one byte per page</td><td>32 faults</td><td>32 faults</td></tr>
<tr><td>write one byte per page</td><td>32 faults</td><td>0 faults</td></tr>
<tr><td><code>mmap</code> with <code>MAP_POPULATE</code></td><td>32 faults, inside the call</td><td>0 faults</td></tr>
</tbody>
</table></div>
<p>The second row is the worst of them: it pays twice, and the second half comes during trading. <code>MAP_POPULATE</code> asks <code>mmap</code> itself to fill in the pages, and for private writable memory it does so as if they were written. <code>mlockall(MCL_CURRENT | MCL_FUTURE)</code> does the same for the whole process, and it also keeps the kernel from swapping the pages out later.</p>
<p>A container that constructs its elements writes to them, so a <code>std::vector&lt;Order&gt; n(4096)</code> is prefaulted by its own constructor. It took 33 faults, one more than 32, because <code>malloc</code> puts its 16 B header in front of the block and that pushes the end onto one more page.</p>
<p>There is one trap. GCC knows that <code>malloc</code> followed by <code>memset(p, 0, n)</code> gives the same result as <code>calloc</code>, and at <code>-O2</code> it replaces the pair. For a large block, <code>calloc</code> gets its memory straight from <code>mmap</code>, knows that it is already zero, and writes nothing. With a 32 MiB block, the <code>memset</code> that was meant to prefault it took 1 fault, and the other 8,191 came later, at the first real writes. So count the faults after startup, and don't trust the source code.</p>

<h3 id="sec-index">Link by Index</h3>
<p>Each node has two links, and as pointers they take 2 × 8 B = 16 B. A pointer can name any byte in the address space. Our links only ever name one of 4,096 nodes in one array, so the array index says the same thing, and a 32-bit index is far more than enough. Two links now take 2 × 4 B = 8 B.</p>
<p>A list node for a 24 B order shrinks from 16 B + 24 B = 40 B, which <code>malloc</code> rounds up to a 48 B chunk, to 8 B + 24 B = 32 B. Two nodes fit in a 64 B cache line, and none is split across two lines if the array starts on a line boundary. Following a link costs one extra address calculation, base + 32 × index, which is a shift and an add. Indices have another advantage: they stay correct if the whole array is copied or mapped at another address, for example in shared memory.</p>

<h3 id="sec-free">Free Slots Form Their Own List</h3>
<p>Adding an order needs a free node. Scanning the array for one would be O(n). But we don't care <em>which</em> free node we get, so it is enough to keep them in a list and take the first.</p>
<p>That list needs no memory. A free node isn't in the order list, so its <code>next</code> field isn't being used. Chain the free nodes through it, and remember the first one in <code>free_</code>. Taking a node is one load and one store, and giving it back is two stores.</p>
<div class="anim" data-anim="hp-free"></div>

<h3 id="sec-sentinel">A Sentinel Removes the Special Cases</h3>
<p>With a separate head and tail, unlinking has to ask questions. Is there a node before this one? If not, update the head. Is there one after it? If not, update the tail. Each question is a branch, and each branch is a chance for a bug.</p>
<p>The questions exist because the end nodes have no neighbor on one side. So give them one. Use slot 0 as a node that holds no order, and close the list into a ring through it. The sentinel's <code>next</code> is the head and its <code>prev</code> is the tail, and every real node now has two real neighbors. An empty list is the sentinel pointing at itself. This is the same idea as the <a href="#/cpp-nodes/list">ring inside <code>std::list</code></a>, and with indices it has one more benefit: 0 is never a real order, so it can also mean "none" in the free list and in return values, and a zeroed array is already a valid empty ring.</p>
<div class="anim" data-anim="hp-unlink"></div>

<h3 id="sec-intrusive">Put the Links Inside the Object</h3>
<p><code>std::list</code> wraps the element: the library's node has the links and holds a copy of your type. We can turn that around and make <code>next</code> and <code>prev</code> ordinary members of <code>Order</code>. Such a list is called <em>intrusive</em>, because the list's fields are inside your type.</p>
<p>It matters for two reasons. The object and its place in the list are now the same thing, so code that has the order can unlink it without first finding a node. And one object can be in several lists at once, with one pair of links for each. An order that must be in a "last heard" list and also in the queue of its price level gets two pairs, and still lives in one place. With <code>std::list</code>, the second list would have to hold pointers, in nodes of its own.</p>
<p>How does a message find its order? The gateway chooses the ID that it sends with an order, and the exchange repeats that ID in every message. Put the slot's index into the ID, and every message arrives with the index in hand. Since slots are reused, put a counter in the other bits, so that a late message for the slot's previous order can be recognized.</p>

<h3 id="sec-full">Decide What Happens When It Is Full</h3>
<p>A fixed array can run out, and <code>std::list</code> never had that case. It is a question about the product and not about the code, so it has to be decided on purpose. There are three usual answers:</p>
<ul>
<li><strong>Reject</strong> the new element, when each one matters and the caller can handle a no. Here the limit is a risk limit, so refusing the order is exactly right.</li>
<li><strong>Drop the oldest</strong>, when old data loses its value. A <a href="#/hot-packed/ring">buffer of recent trades</a> and a <a href="#/hot-lru">cache</a> do this.</li>
<li><strong>Take a slow path</strong>, such as allocating after all, when losing an element is worse than being late. Count how often it happens, because every time is a sign that the limit was wrong.</li>
</ul>

<h3 id="sec-final">The Final Design</h3>
<p>Here is everything together. The risk limit is 4,000 orders, and the array has 4,096 slots of 32 B, which is 128 KiB. Slot 0 is the sentinel, so 4,095 are left for orders.</p>
<pre><code>struct alignas(32) Order {
  uint32_t next, prev;     <span class="cm">// indices into the array, 0 = the sentinel</span>
  uint64_t id;
  int32_t  px;             <span class="cm">// price in ticks</span>
  uint32_t qty;
  uint64_t last_ns;        <span class="cm">// time of the last message</span>
};
static_assert(sizeof(Order) == 32);

class OpenOrders {
  std::vector&lt;Order&gt; n;    <span class="cm">// n[0] is the sentinel, sized once</span>
  uint32_t free_ = 1;      <span class="cm">// first free slot, 0 = none left</span>

  void unlink(uint32_t i) {
    n[n[i].prev].next = n[i].next;
    n[n[i].next].prev = n[i].prev;
  }
  void link_front(uint32_t i) {
    uint32_t f = n[0].next;
    n[i].next = f;  n[i].prev = 0;
    n[f].prev = i;  n[0].next = i;
  }
 public:
  explicit OpenOrders(uint32_t slots) : n(slots) {
    for (uint32_t i = 1; i + 1 &lt; slots; ++i) n[i].next = i + 1;
  }
  uint32_t add(uint64_t id, int32_t px, uint32_t qty, uint64_t now) {
    uint32_t i = free_;
    if (!i) return 0;                      <span class="cm">// full: the caller rejects the order</span>
    free_ = n[i].next;
    n[i] = {0, 0, id, px, qty, now};
    link_front(i);
    return i;                              <span class="cm">// the order's handle</span>
  }
  void heard(uint32_t i, uint64_t now) { n[i].last_ns = now; unlink(i); link_front(i); }
  void done(uint32_t i) { unlink(i); n[i].next = free_; free_ = i; }
  uint32_t stalest() const { return n[0].prev; }   <span class="cm">// 0 if there are none</span>
  const Order&amp; operator[](uint32_t i) const { return n[i]; }
};</code></pre>
<p>The constructor of the <code>vector</code> writes every slot, so it is also the prefault: creating <code>OpenOrders(4096)</code> took 33 faults, and 4,095 adds after it took none.</p>
<div class="tbl"><table>
<thead><tr><th>Operation</th><th>Work</th><th>Cache lines touched, at most</th><th>Allocations</th></tr></thead>
<tbody>
<tr><td><code>add</code></td><td>take a free slot, fill it, link it at the front</td><td>3 lines: the slot, the old front, the sentinel</td><td>none</td></tr>
<tr><td><code>heard</code></td><td>unlink, link at the front</td><td>5 lines: the slot, two neighbors, the old front, the sentinel</td><td>none</td></tr>
<tr><td><code>done</code></td><td>unlink, push on the free list</td><td>3 lines: the slot and two neighbors</td><td>none</td></tr>
<tr><td><code>stalest</code></td><td>read the sentinel's <code>prev</code></td><td>1 line</td><td>none</td></tr>
</tbody>
</table></div>
<p>The whole array fits in the L2 cache of any recent server core, so even five lines are five L2 hits at worst once it is warm. What we gave up:</p>
<ul>
<li>The capacity is fixed, so the limit has to be right, and the memory is used even when there are few orders.</li>
<li>An index is not checked. After <code>done(i)</code>, slot i will be reused, and an old copy of i then names a different order. A dangling pointer has the same problem, but a tool like AddressSanitizer can't catch this one, because the memory is still valid.</li>
<li>The structure belongs to one thread. Adding a lock would bring back the waiting that we just removed.</li>
</ul>
<p>Performance simulators use the same pattern for the same reason. The hardware they model has a fixed number of MSHRs and queue entries, so the maximum is known, and a fixed pool with a free list models the structure and also avoids a <code>malloc</code> for every simulated miss. There, "full" isn't a problem to solve. It is the stall that the model is supposed to show.</p>

<h3 id="sec-interview">In an Interview</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "I'd start with a doubly linked list, because I need to unlink from the middle and keep an order, both in O(1). std::list mallocs a node per insert, and malloc's average is fine but its tail isn't: it can take a lock, call brk, or fault on a new page. It allocates because it promises unlimited growth, and I don't need that. I have at most 4,000 orders. So I allocate one array of nodes at startup and write to every page, because a read would only map the zero page. Links are 32-bit indices into the array, free nodes are chained through the same next field, and slot 0 is a sentinel so there are no null checks. When it's full, I reject, since the limit is a risk limit. Every operation is O(1), touches a few cache lines, and never allocates."</div>

<p class="refs">References: fault counts, sizes and the <code>calloc</code> replacement checked with GCC 15.2 (<code>-std=c++20 -O2</code>, x86-64), glibc 2.43 and <code>getrusage</code> on Ubuntu under WSL2, with transparent huge pages set to <code>madvise</code> · the code was tested against <code>std::list</code> with 500,000 random operations · Linux man pages <code>mmap(2)</code> (<code>MAP_POPULATE</code>) and <code>mlockall(2)</code> · Knuth, The Art of Computer Programming, volume 1, section 2.2 (linked lists, list heads and the pool of free nodes)</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A smart order router keeps its child orders in a doubly linked list, and wants to replace <code>std::list</code> with a fixed array. How much memory does each version need, and what does prefaulting the array cost at startup?</p><p>Given:</p><ul><li>At most 30,000 child orders at once, each with 56 B of data</li><li>A <code>std::list</code> node is two 8 B pointers plus the data</li><li>glibc chunk for a request of n B: n + 8 B, rounded up to a multiple of 16 B</li><li>An array node is two 4 B indices plus the data, and one extra node is the sentinel</li><li>The array comes from <code>mmap</code>, so it starts on a page boundary, with 4,096 B pages and no huge pages</li><li>A minor page fault takes 0.7 µs, measured on the target machine</li><li>Version A of the startup code writes one byte to every page. Version B reads one byte from every page</li></ul><p>For each version of the startup code, say how many faults happen at startup and how many during trading, assuming that every page is written at some point during the day.</p>`,
        a: String.raw`<ol class="steps">
<li><strong>The list.</strong> Each node is its own chunk: the pointers, the data and the header.<div class="math chain"><span>\(\displaystyle c = 16\ \text{B} + 56\ \text{B} + 8\ \text{B} \)</span><span>\(\displaystyle = 80\ \text{B} \)</span></div>That is already a multiple of 16 B, so nothing is added.<div class="math chain"><span>\(\displaystyle M_{list} = 30{,}000\ \text{nodes} \times \frac{80\ \text{B}}{1\ \text{node}} \)</span><span>\(\displaystyle = \mathbf{2{,}400{,}000}\ \textbf{B} \)</span></div></li>
<li><strong>The array.</strong> The links shrink to 8 B, there is no header, and the sentinel adds one node.<div class="math chain"><span>\(\displaystyle s = 2 \times 4\ \text{B} + 56\ \text{B} \)</span><span>\(\displaystyle = 64\ \text{B} \)</span></div><div class="math chain"><span>\(\displaystyle M_{array} = (30{,}000 + 1)\ \text{nodes} \times \frac{64\ \text{B}}{1\ \text{node}} \)</span><span>\(\displaystyle = \mathbf{1{,}920{,}064}\ \textbf{B} \)</span></div>A node is now the size of one cache line.</li>
<li><strong>Pages.</strong> The array starts on a page boundary, so round up once at the end.<div class="math chain"><span>\(\displaystyle P = \left\lceil \frac{1{,}920{,}064\ \text{B}}{4096\ \text{B/page}} \right\rceil \)</span><span>\(\displaystyle = \mathbf{469}\ \textbf{pages} \)</span></div></li>
<li><strong>Version A, writing.</strong> A write to an untouched page gets a private frame at once. That is 469 faults at startup and <strong>0 faults</strong> during trading.<div class="math chain"><span>\(\displaystyle t_A = 469\ \text{faults} \times \frac{0.7\ \text{µs}}{1\ \text{fault}} \)</span><span>\(\displaystyle = \mathbf{328.3}\ \textbf{µs} \)</span></div>A third of a millisecond, once, before the market opens.</li>
<li><strong>Version B, reading.</strong> A read maps the shared zero page, read-only. That is also 469 faults at startup. The first write to each page then faults again to get a real frame, so another <strong>469 faults</strong> happen during trading, each one 0.7 µs on some order's path. Version B pays twice and removes nothing from the hot path.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>Design the memory layout for resting orders in an exchange simulator, where every order must be in two lists at once: the queue of its price level, in arrival order, and the list of its client session, so that all orders of a session can be cancelled when it disconnects. Give the node size and the total memory of your layout. Then count the cache lines that one cancel can touch, in your layout and in the simple version.</p><p>Given:</p><ul><li>At most 2,500,000 resting orders, each with 48 B of data</li><li>12,000 price levels and 300 sessions, and every list needs a sentinel</li><li>Sentinels are kept in the same array as the orders and use a full node each, to keep the code simple</li><li>64 B cache lines, and the array starts on a line boundary</li><li>A cancel already knows the order's index, and it must remove the order from both lists. Ignore the free list, and the element count that each <code>std::list</code> keeps</li><li>The simple version: orders allocated on their own, and two kinds of <code>std::list&lt;Order*&gt;</code>. Each order stores an iterator to its node in each list, and pointers and iterators are 8 B. Assume that every heap block lies inside one cache line, and that no two blocks share a line</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>Layout.</strong> Make both lists intrusive: the order has one pair of links for its level and another pair for its session. The array has 2,500,000 + 12,000 + 300 = 2,512,300 nodes, far below 2<sup>32</sup>, so 32-bit indices are enough.<div class="math chain"><span>\(\displaystyle s = 48\ \text{B} + 2\ \text{lists} \times \frac{2\ \text{links}}{1\ \text{list}} \times \frac{4\ \text{B}}{1\ \text{link}} \)</span><span>\(\displaystyle = \mathbf{64}\ \textbf{B} \)</span></div>A node is exactly one cache line. With 8 B pointers it would be 80 B, and most nodes would be split across two lines.</li>
<li><strong>Total memory.</strong><div class="math chain"><span>\(\displaystyle M = 2{,}512{,}300\ \text{nodes} \times \frac{64\ \text{B}}{1\ \text{node}} \)</span><span>\(\displaystyle = \mathbf{160{,}787{,}200}\ \textbf{B} \)</span></div>It is allocated and written once at startup, ideally on huge pages.</li>
<li><strong>Lines touched by a cancel.</strong> Read the order's own line, which has all four links. Then write its two neighbors in the level's queue and its two neighbors in the session's list. That is at most 1 + 2 + 2 = <strong>5 lines</strong>. The four neighbors' addresses are all known after the first line arrives, so the core can fetch them at the same time.</li>
<li><strong>The simple version.</strong> Read the order for its two iterators (1 line), then the two list nodes (2 lines), then the two neighbors of each (4 lines). That is at most <strong>7 lines</strong>, in three dependent rounds and not two. It also calls <code>free</code> three times, for the order and both nodes, and each new order calls <code>malloc</code> three times.</li>
<li><strong>What is given up.</strong> The order type now knows which lists it can be in, so a third list means changing the struct, and here it would push the node past 64 B. The maximum number of orders must be known, and the simulator needs a rule for order number 2,500,001, such as rejecting it the way a real exchange would.</li>
</ol>`
      }
    ]
  }
}
]);
