/* Section: C++ Containers Under the Hood
   The third of four regions on what C++ compiles to. Each page lives in its
   own file, loaded after this one. The drawings are in js/containers.js.
   Sizes and layouts are for GCC 15, libstdc++ 15 and glibc 2.43 on x86-64
   Linux unless a page says otherwise. Writing rules: tools/STYLE.md. */

section({
  id: "cppc",
  name: "C++ Containers Under the Hood",
  cap: "What every container looks like in memory, why, and what it costs",
  sections: [{ id: "choices", label: "Three Ways to Store Elements" }, { id: "pages", label: "How the Pages Fit Together" }],
  body: `
<p>The C++ standard never says "a map is a red-black tree" or "a hash table has one list". It says what each container must promise: how fast an insert is, and which pointers survive it. The layouts on these pages are what is left once you take the promises seriously, so each one starts with the promise and ends with a picture of the bytes.</p>

<h3 id="sec-choices">Three Ways to Store Elements</h3>
<p>Nearly everything follows from one question: <strong>may an element move after it is created?</strong></p>
<p>If it may, the elements can be packed into one block. Indexing is arithmetic, a scan is sequential, and there is one allocation however many elements there are. Growing means a new block, so every pointer to an element can break. That is <code>vector</code>, <code>string</code>, <code>priority_queue</code> and <code>flat_map</code>.</p>
<p>If it may not, and elements are inserted anywhere, then each one needs a heap block of its own, a node, joined to the others by pointers. Pointers to elements survive everything except erasing that element. Each insert calls <code>malloc</code>, and each step to another element is a likely cache miss. That is <code>list</code>, <code>map</code>, <code>set</code> and <code>unordered_map</code>.</p>
<p>If it may not, but elements are only added at the ends, blocks of many elements are enough: a full block is left alone and a new one is started. That is <code>deque</code>, and <code>queue</code> and <code>stack</code> on top of it.</p>
<div class="tbl"><table>
<thead><tr><th>Layout</th><th>Containers</th><th>Allocations for n elements</th><th>Do references survive an insert?</th><th>Cost of reaching the next element</th></tr></thead>
<tbody>
<tr><td>Inside the object</td><td><code>array</code>, <code>bitset</code>, <code>optional</code>, a short <code>string</code></td><td>none</td><td>the size is fixed</td><td>sequential</td></tr>
<tr><td>One block</td><td><code>vector</code>, long <code>string</code>, <code>priority_queue</code>, <code>flat_map</code></td><td>1, if reserved</td><td>no, if it grows or shifts</td><td>sequential</td></tr>
<tr><td>Chunks</td><td><code>deque</code>, <code>queue</code>, <code>stack</code></td><td>1 per 512 B of elements, plus the map</td><td>yes, at either end</td><td>sequential within a chunk</td></tr>
<tr><td>One node per element</td><td><code>list</code>, <code>forward_list</code>, <code>map</code>, <code>set</code>, <code>unordered_map</code></td><td>n, plus the bucket array in a hash table</td><td>yes</td><td>a pointer to an unrelated address</td></tr>
</tbody>
</table></div>

<h3 id="sec-pages">How the Pages Fit Together</h3>
<p>These pages continue from <a href="#/r/cppm">C++ Memory and Ownership</a>, which explains destructors and moves, and how <code>malloc</code> lays out its chunks.</p>
<p><a href="#/cpp-heap-growth">Heap Growth and the Hot Path</a> comes first because allocations are what separate the layouts in speed. It covers the <code>brk</code> and <code>mmap</code> calls that get memory from the kernel, arenas and fragmentation, and why latency-sensitive code keeps <code>malloc</code> off the hot path.</p>
<p><a href="#/cpp-containers">Vectors, Strings and Arrays in Memory</a> introduces the handle that every container has, then draws the ones in a single block: vector and its growth, short and long strings, <code>std::array</code>, and the small types built the same way, spans, optionals and packed bits.</p>
<p><a href="#/cpp-nodes">Lists, Maps and Sets in Memory</a> explains why an element would get its own heap node, and draws the list's ring, the map's tree, and the C++23 <code>flat_map</code> that gives the nodes up again.</p>
<p><a href="#/cpp-hash">Hash Tables in Memory</a> takes <code>unordered_map</code> apart: nodes, buckets, the one list through all of them, every allocation it makes, and what a lookup costs.</p>
<p><a href="#/cpp-deque">Deques, Queues and Heaps in Memory</a> covers the chunks of a deque, the adaptors on top of it, and the priority queue's tree without pointers.</p>
<p>The next region, <a href="#/r/hotds">Data Structures for the Hot Path</a>, starts from these containers and replaces them with ones that never allocate after startup.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>Pick a container for each of three jobs in an exchange gateway, and justify it from the memory layout alone.</p><p>Given:</p><ul><li>Job 1: 11,000 instrument definitions, loaded once before the open, then looked up by a 32-bit ID all day</li><li>Job 2: outgoing messages waiting for a socket, added at the back and sent from the front, with other code holding pointers to waiting messages</li><li>Job 3: resting orders at one price level, where any order can be cancelled from the middle through a pointer kept elsewhere, and time order must be kept</li></ul>`,
        a: `<ol class="steps">
<li><strong>Job 1: one block.</strong> Nothing is inserted after the open, so elements never need to move and nodes would buy nothing. A sorted <code>vector</code> or a <code>flat_map</code> packs 16 of the 4 B keys into a 64 B cache line, and a search makes no pointer loads.</li>
<li><strong>Job 2: chunks.</strong> Elements are added only at the back and removed only at the front, and pointers to them must survive. A <code>deque</code> gives exactly that without a <code>malloc</code> per message. A <code>vector</code> would break the pointers when it grows and shift everything on each send.</li>
<li><strong>Job 3: nodes.</strong> Erasing from the middle must leave every other order where it is, because pointers to them are kept elsewhere. Only separate nodes do that, so the layout is a doubly linked <code>list</code>: unlinking is two writes, and the time order is the link order. On a hot path, take the nodes from a pool so that the layout stays and the <code>malloc</code> goes.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>An interviewer says: "References into an <code>unordered_map</code> survive a rehash, but iterators don't. Both are just a pointer to the node, so that makes no sense." In libstdc++, what actually happens to an iterator after a rehash, and why does the standard still call it invalid?</p>`,
        a: `<p>In libstdc++ the iterator is indeed one pointer to a node, and a rehash moves no node. So after a rehash the iterator still points at the same live element, and dereferencing it happens to work.</p>
<p>What has changed is everything <em>around</em> the element. A rehash relinks the list, so <code>++it</code> follows the new order. A loop that inserts while iterating can therefore visit some elements twice and miss others, without any crash. A reference doesn't have this problem, since all you can do with it is use the element, and the element is intact.</p>
<p>The standard describes what every implementation may do, and an iterator's job includes finding the next element. Another library could store a bucket index or a pointer into the bucket array in its iterator, and a rehash frees that array. Declaring iterators invalid leaves room for those designs, and it also warns about the changed order. The practical rule is to keep references or pointers to elements across inserts, never iterators.</p>`
      }
    ]
  }
}, []);
