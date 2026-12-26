/* Section: C++ Memory and Ownership
   The second of three regions on what C++ compiles to. Each page lives in its
   own file, loaded after this one in index.html.
   Sizes and layouts are for GCC 15, libstdc++ 15 and glibc 2.43 on x86-64
   Linux unless a page says otherwise. Writing rules: tools/STYLE.md. */

section({
  id: "cppm",
  name: "C++ Memory and Ownership",
  cap: "Copies, lifetimes, the heap, containers, and smart pointers",
  sections: [{ id: "pages", label: "How the Pages Fit Together" }],
  body: `
<p>In C, who frees a block of memory is a convention, kept in comments and in your head. In C++ it is part of the type: a class that owns memory frees it in its destructor, and its copy and move operations say what happens to the memory when the object is copied or handed on. That makes two questions worth asking about any C++ object. Which of its bytes are in the object itself and which are on the heap, and who is responsible for the heap ones? These pages answer both, from a single returned struct down to the allocator's chunk headers, and count what each answer costs in allocations, copied bytes and cache lines.</p>
<p>They rely on <a href="#/r/cpph">C++ Objects and Construction</a> for when constructors and destructors run. The runtime mechanisms and measured costs come after, in <a href="#/r/cppr">C++ Dispatch, Runtime and Cost</a>.</p>

<h3 id="sec-pages">How the Pages Fit Together</h3>
<p>The pages go from copying one object, to a class that owns memory, to where that memory comes from, and then to the library types built on all of it.</p>
<p><a href="#/cpp-elision">Returning Objects and Copy Elision</a> covers initializing one object from another when no copy happens: when C++17 guarantees that no temporary exists, and how objects are returned without copies.</p>
<p><a href="#/cpp-copies">What Copies and Moves Compile To</a> covers the calls that do happen: what the implicit copy and move constructors compile to, and what a move actually copies.</p>
<p><a href="#/cpp-lifetime">Object Lifetime and RAII</a> applies that picture to one class, <code>std::vector</code>. The vector is a small handle whose elements live on the heap, so something must free them when the handle dies, and that is why the class needs a destructor. A shallow copy of the handle would free the buffer twice, which is why it needs a copy constructor and copy assignment, then move operations to avoid copying at all. The rules of three, five and zero, and the destructor calls on exception paths, fall out of that one example.</p>
<p><a href="#/cpp-heap">From New to Malloc</a> follows the vector's buffer to where it comes from: <code>new</code> to <code>operator new</code> to <code>malloc</code>, the hidden count in front of an array, and constructing objects in memory you already have.</p>
<p><a href="#/cpp-malloc">Inside the Allocator</a> opens glibc's <code>malloc</code>: the chunk headers, the bins of free chunks, and the path a request and a free take through them.</p>
<p><a href="#/cpp-heap-growth">Heap Growth and the Hot Path</a> covers the <code>brk</code> and <code>mmap</code> calls that get memory from the kernel, arenas and fragmentation, and ends with why latency-sensitive code keeps <code>malloc</code> off the hot path and what it uses instead.</p>
<p><a href="#/cpp-containers">Vectors, Strings and Arrays in Memory</a> uses the lifetime and allocator pages to show each standard container as a handle plus heap blocks, starting with the contiguous ones: vector's three pointers and its growth, short strings stored inside the handle, and <code>std::array</code> with no handle at all.</p>
<p><a href="#/cpp-nodes">Nodes, Hash Tables and Deques</a> covers the rest: list and map nodes, hash buckets, the priority queue's heap, deque's map of chunks, and what one element costs in heap bytes and cache lines.</p>
<p><a href="#/cpp-smart">Smart Pointers</a> applies the same lifetime rules to ownership itself: <code>unique_ptr</code> as a pointer with a destructor and no other cost, and <code>shared_ptr</code> as a pointer plus a heap control block with atomic counts, which is where the first real run-time cost appears.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A TLB model stores one optional physical frame number per entry of AMD Zen 4's L2 data TLB. How much memory does <code>std::optional&lt;uint64_t&gt;</code> cost against a sentinel value, and why?</p><p>Given:</p><ul><li>Zen 4's L2 DTLB has 3,072 entries.</li><li>Option 1: <code>std::array&lt;std::optional&lt;uint64_t&gt;, 3072&gt;</code>.</li><li>Option 2: <code>std::array&lt;uint64_t, 3072&gt;</code> with the value <code>~0ull</code> meaning "empty" (no real frame number has all bits set).</li><li>libstdc++ stores an <code>optional</code> as the value followed by a <code>bool</code>, and the object is aligned to the value's alignment, 8 B for <code>uint64_t</code>.</li><li>Cache lines are 64 B.</li></ul><p class="given">Zen 4's L1 data cache is 32 KiB per core.</p>`,
        a: `<ol class="steps"><li><strong>Size of one optional.</strong> The value takes 8 B and the flag 1 B, which is 9 B. The object must be aligned to 8 B, and in an array every element must start at a multiple of 8 B, so the size rounds up to the next multiple of 8 B: 16 B, of which 7 B are padding.</li><li><strong>Option 1 footprint.</strong><div class="math chain"><span>\\(\\displaystyle M_{1} = 3072\\ \\text{entries} \\times \\frac{16\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = \\mathbf{49{,}152}\\ \\textbf{B} \\)</span></div></li><li><strong>Option 2 footprint.</strong><div class="math chain"><span>\\(\\displaystyle M_{2} = 3072\\ \\text{entries} \\times \\frac{8\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = \\mathbf{24{,}576}\\ \\textbf{B} \\)</span></div></li><li><strong>In cache lines.</strong><div class="math chain"><span>\\(\\displaystyle L_{1} = 49{,}152\\ \\text{B} \\times \\frac{1\\ \\text{line}}{64\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{768}\\ \\textbf{lines} \\)</span></div><div class="math chain"><span>\\(\\displaystyle L_{2} = 24{,}576\\ \\text{B} \\times \\frac{1\\ \\text{line}}{64\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{384}\\ \\textbf{lines} \\)</span></div></li><li><strong>The trade.</strong> The optional doubles the footprint: 48 KiB no longer fits in a 32 KiB L1D, while the 24 KiB sentinel array does. The optional is the safer interface (the empty case can't be confused with a value), so the usual answer is to keep <code>optional</code> in interfaces and use the sentinel, behind a small accessor, in the dense table the hot loop scans.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A gateway keeps its sessions in a <code>std::vector&lt;Session&gt;</code>. When one <code>Session</code> is moved, how many bytes are written into the new object, how many heap allocations and atomic operations happen, and what does each member of the old object hold afterwards? Would a copy compile?</p><pre><code>struct Session {
    std::unique_ptr&lt;Book&gt; book;
    std::vector&lt;Order&gt; open;
    std::string venue;
    std::shared_ptr&lt;const Limits&gt; limits;
    std::array&lt;std::uint64_t, 32&gt; seqs;
};</code></pre><p>Given:</p><ul><li>x86-64 Linux, libstdc++ 15, GCC 15 at <code>-O2</code></li><li>Handle sizes: <code>unique_ptr</code> 8 B, <code>vector</code> 24 B, <code>string</code> 32 B, <code>shared_ptr</code> 16 B, all with 8 B alignment</li><li><code>open</code> holds 2,500 orders</li><li><code>venue</code> is <code>"XNAS-OUCH50"</code>, 11 characters, and libstdc++ stores up to 15 characters inside the string object</li><li><code>limits</code> is shared by all sessions</li><li>Count the full size of the new object as bytes written</li></ul>`,
        a: `<ol class="steps">
<li><strong>The size of the object.</strong> Every member has 8 B alignment, so there is no padding. The array's elements are inside the object, and the other members are handles:
<div class="math chain"><span>\\(\\displaystyle S = (8 + 24 + 32 + 16 + 32 \\times 8)\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{336}\\ \\textbf{B} \\)</span></div>
The implicit move constructor moves member by member and fills all 336 B. The 2,500 orders and the book stay where they are on the heap.</li>
<li><strong>Allocations and atomics: none of either.</strong> <code>book</code> and <code>open</code> hand over pointers. The string is short, so its characters are copied from one inline buffer to the other. Moving a <code>shared_ptr</code> hands over both of its pointers and leaves the number of owners unchanged, so the reference count isn't touched. <em>Copying</em> it would have been an atomic increment on a line that every session shares.</li>
<li><strong>The old object afterwards.</strong> It is still a live object, and its destructor will run.
<ul><li><code>book</code> is null, guaranteed by the standard.</li><li><code>open</code> is empty, because its buffer now belongs to the new object. A vector that has been move-constructed from is guaranteed to be empty.</li><li><code>venue</code> is an empty string in libstdc++. The standard only promises a valid but unspecified value.</li><li><code>limits</code> is null, guaranteed by the standard.</li><li><code>seqs</code> still holds the same 32 numbers. An array owns nothing it could hand over, so moving it is copying it, all 256 B of the 336 B.</li></ul></li>
<li><strong>A copy doesn't compile.</strong> <code>unique_ptr</code> deletes its copy constructor, so <code>Session</code>'s implicit copy constructor is deleted too. That is the right outcome: two sessions can't both own one book.</li>
<li><strong>What this means for the vector.</strong> <code>Session</code> declares no destructor or copy operations, so it gets the implicit move constructor, and that is <code>noexcept</code> because every member's is. When the vector grows, it moves the sessions at 336 B each. If moves get hot, <code>seqs</code> is the member to look at, since it is most of the bytes: put it behind a pointer, or keep the sessions in a container that never relocates them.</li>
</ol>`
      }
    ]
  }
}, []);
