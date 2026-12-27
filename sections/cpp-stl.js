/* Section: Using C++ and the STL (region id "stl")
   One region of the die plus its pages, in display order.
   Moved here from the study guide inside the C++ STL Data Structures Drill
   (cpp-drill/), which links back to these pages. The mechanisms behind
   these rules are in the regions cpph, cppm and cppr (sections/cpp-*.js). */

section({
  id: "stl",
  name: "Using C++ and the STL",
  cap: "Containers, iterators, classes, ownership, templates, and layout for writing a C++ simulator",
  sections: [{ id: "pages", label: "How the Pages Fit Together" }, { id: "cheat", label: "Syntax Cheat Sheet" }],
  body: `
<p>A cycle-level performance model is a C++ program whose data structures stand in for hardware structures: a ROB, an issue queue, a set-associative cache, an event queue. Writing one well takes two kinds of knowledge. The first is which container or language feature matches each structure, so the model behaves like the hardware (fixed capacity, conflicts, age order). The second is what that choice costs on the host machine, because a model runs billions of simulated cycles and its speed is decided by allocations, pointer chases and inlining in a few hot loops. These pages cover the first and give the short reason for each rule. The full mechanism behind each reason, what the compiler and the library turn the code into, is in <a href="#/r/cpph">C++ Objects and Construction</a>, <a href="#/r/cppm">C++ Memory and Ownership</a> and <a href="#/r/cppr">C++ Dispatch, Runtime and Cost</a>, and each section links to the page that explains it. Each topic ends with a link to the matching set in the <a href="#/r/cppd">C++ STL Data Structures Drill</a> in the Interview Prep tab.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<p>The pages follow the order in which you would write a model, so each one uses what the one before introduced:</p>
<ul>
<li><a href="#/stl-containers">Choosing and Declaring Containers</a> comes first, because every structure in the model starts as a container choice: which container models which structure, and how to declare and size it.</li>
<li><a href="#/stl-elements">Elements, Operations, and Iterators</a> follows, because once the containers exist the model spends its time reading, inserting, moving and erasing elements. It also covers bit tricks for select logic, ring buffers, common pitfalls, and iterator invalidation.</li>
<li><a href="#/stl-classes">Classes and Ownership</a> wraps those containers into components (a cache, a core) and explains who frees what, through RAII, smart pointers and moves.</li>
<li><a href="#/stl-templates">Templates, Lambdas, and Performance</a> covers what makes the components fast: lambdas and comparators that inline, templates, struct layout, and build flags.</li>
<li><a href="#/stl-skeleton">Code Traps and a Simulator Skeleton</a> ends the region with snippets that surprise people, a complete ROB and cache model that uses everything above, and small habits.</li>
</ul>
<h3 id="sec-cheat">Syntax Cheat Sheet</h3>
<h4>Qualifiers, Deduction, and Aliases</h4>
<p>Most of these exist to let the compiler know more at compile time (so it can fold constants and reject mistakes) or to stop a copy you didn't intend. The third column gives the mechanism behind each meaning.</p>
<div class="tbl"><table>
<thead><tr><th>Code you write</th><th>What it means</th><th>Why it behaves that way</th></tr></thead>
<tbody>
<tr><td><code>const int n = f();</code></td><td><code>n</code> can't be written after initialization, but its value may be computed at run time.</td><td><code>const</code> is a promise about writes that the compiler enforces. It says nothing about when the value is known, so <code>n</code> lives in a register or stack slot like any variable and can't size a <code>std::array</code>.</td></tr>
<tr><td><code>constexpr size_t kLine = 64;</code></td><td>A constant the compiler knows during compilation, usable as an array size or template argument.</td><td>The initializer must be a constant expression, so the compiler has the value and can put it in immediates, array bounds and template arguments, which all need a value before the program runs.</td></tr>
<tr><td><code>consteval</code> function (C++20)</td><td>Every call must be evaluated at compile time.</td><td>Each call is replaced by its result. A call with a run-time argument is a compile error, where a <code>constexpr</code> function would quietly run at run time instead.</td></tr>
<tr><td><code>const T* p</code></td><td>Pointer to const <code>T</code>: you can't write through <code>p</code>, but you can re-point it.</td><td><code>const</code> applies to what is on its left, or to what is on its right when nothing is on its left. Here it qualifies <code>T</code>.</td></tr>
<tr><td><code>T* const p</code></td><td>Const pointer: you can't re-point <code>p</code>, but <code>*p</code> is writable.</td><td>The <code>const</code> sits right of the <code>*</code>, so it qualifies the pointer itself.</td></tr>
<tr><td><code>const T&amp; r = make();</code></td><td>A read-only alias with no copy. Bound directly to a temporary, it keeps that temporary alive until <code>r</code> goes out of scope.</td><td>A reference is compiled as a pointer (<a href="#/cpp-objects/refs">References Are Pointers</a>), and a pointer to a destroyed temporary would dangle, so the language extends the temporary's lifetime. Only direct binding counts: a reference returned by a function call on the temporary does not extend it.</td></tr>
<tr><td><code>auto x = r;</code></td><td><code>x</code> is a new object, a copy, with the reference and top-level <code>const</code> dropped.</td><td><code>auto</code> uses template argument deduction, which deduces by value, so a large <code>T</code> costs a copy constructor call here.</td></tr>
<tr><td><code>const auto&amp; x = r;</code></td><td><code>x</code> stays a reference, with no copy.</td><td>The <code>&amp;</code> opts out of by-value deduction.</td></tr>
<tr><td><code>decltype(e)</code></td><td>The declared type of <code>e</code>, without evaluating <code>e</code>.</td><td>Like <code>sizeof</code>, its operand is unevaluated, so no code runs. With extra parentheses, <code>decltype((x))</code> gives <code>T&amp;</code>, because <code>(x)</code> is an lvalue expression rather than a name.</td></tr>
<tr><td><code>using Addr = uint64_t;</code></td><td>A type alias.</td><td>Unlike <code>typedef</code>, the <code>using</code> form can be a template (<code>template &lt;typename T&gt; using Table = ...</code>). The language only defines alias templates in this form.</td></tr>
<tr><td><code>enum class Op : uint8_t { ... }</code></td><td>Scoped enumerators, no implicit conversion to <code>int</code>, and an underlying type you choose.</td><td>The names stay inside <code>Op::</code>, so <code>Op::Load</code> can't collide with another enum's <code>Load</code>. The fixed underlying type makes <code>sizeof(Op)</code> 1 B, so it packs tightly into entries.</td></tr>
<tr><td><code>static_cast&lt;T&gt;(x)</code></td><td>A conversion the compiler checks against the type system at compile time (no run-time check).</td><td>It refuses conversions between unrelated pointer types, which need <code>reinterpret_cast</code> (raw bits). A C cast silently picks whichever of these works, while each named cast states intent and is easy to grep for.</td></tr>
<tr><td><code>alignas(64)</code></td><td>The object starts on a 64-byte boundary.</td><td>The compiler rounds the object's address, and the type's <code>sizeof</code>, up to a multiple of 64 B, so two such objects never share a cache line (<a href="#/cpp-cost/false-sharing">False Sharing</a>).</td></tr>
<tr><td><code>mutable</code> member</td><td>Writable inside <code>const</code> member functions.</td><td>A <code>const</code> member function receives <code>const T* this</code> (<a href="#/cpp-objects/this">the hidden pointer</a>). <code>mutable</code> exempts one member from that, for caches and counters that don't change the object's logical value.</td></tr>
</tbody>
</table></div>
<p>Read pointer declarations right to left, because that is the order in which each <code>const</code> or <code>*</code> applies to what came before it: <code>uint64_t* const p</code> reads "p is a const pointer to uint64_t".</p>
<p class="drill-link"><a href="#/r/cppd/kw">Practice in the drill: Const, Auto, and Using →</a></p>
<h4>Which Header</h4>
<p>Include the header that declares what you use, even when the code already compiles without it. libstdc++ headers include each other transitively (for example <code>&lt;map&gt;</code> may pull in pieces of <code>&lt;utility&gt;</code>), so a missing include can compile with GCC and then fail with Clang and libc++, or with the next GCC release.</p>
<div class="tbl"><table>
<thead><tr><th>Facility you use</th><th>Header that declares it</th></tr></thead>
<tbody>
<tr><td><code>vector</code>, <code>array</code>, <code>deque</code>, <code>list</code>, <code>forward_list</code></td><td><code>&lt;vector&gt;</code>, <code>&lt;array&gt;</code>, <code>&lt;deque&gt;</code>, <code>&lt;list&gt;</code>, <code>&lt;forward_list&gt;</code></td></tr>
<tr><td><code>queue</code>, <code>priority_queue</code>, <code>stack</code></td><td><code>&lt;queue&gt;</code> (both queues), <code>&lt;stack&gt;</code></td></tr>
<tr><td><code>map</code>, <code>multimap</code>, <code>set</code></td><td><code>&lt;map&gt;</code> (both maps), <code>&lt;set&gt;</code></td></tr>
<tr><td><code>unordered_map</code>, <code>unordered_set</code></td><td><code>&lt;unordered_map&gt;</code>, <code>&lt;unordered_set&gt;</code></td></tr>
<tr><td><code>bitset</code>, <code>optional</code>, <code>variant</code>, <code>tuple</code>, <code>span</code></td><td><code>&lt;bitset&gt;</code>, <code>&lt;optional&gt;</code>, <code>&lt;variant&gt;</code>, <code>&lt;tuple&gt;</code>, <code>&lt;span&gt;</code></td></tr>
<tr><td><code>pair</code>, <code>move</code>, <code>swap</code>, <code>exchange</code></td><td><code>&lt;utility&gt;</code></td></tr>
<tr><td><code>sort</code>, <code>find_if</code>, <code>rotate</code>, <code>remove_if</code>, <code>count_if</code></td><td><code>&lt;algorithm&gt;</code></td></tr>
<tr><td><code>countr_zero</code>, <code>popcount</code>, <code>bit_width</code></td><td><code>&lt;bit&gt;</code></td></tr>
<tr><td><code>uint64_t</code> and the other fixed-width integers</td><td><code>&lt;cstdint&gt;</code></td></tr>
<tr><td><code>unique_ptr</code>, <code>make_unique</code>, <code>shared_ptr</code></td><td><code>&lt;memory&gt;</code></td></tr>
<tr><td><code>std::function</code></td><td><code>&lt;functional&gt;</code></td></tr>
</tbody>
</table></div>
<p class="refs">References: ISO C++20 · cppreference.com · libstdc++ 15 headers in <code>/usr/include/c++/15</code> · GCC 15.2 (<code>-std=c++20 -O2 -Wall -Wextra</code>), checked in WSL Ubuntu</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Zen 5's 448-entry ROB stores it as <code>std::array&lt;RobEntry, 448&gt;</code> with <code>sizeof(RobEntry)</code> = 40 B, and simulates a 16-core chip on one host thread. How much ROB storage is that, and what does shrinking the entry to 24 B buy?</p><div class="given"><p>Given:</p><ul><li>The host is one Zen 5 core with a 48 KiB L1D, a 1 MiB L2 and 64 B cache lines.</li><li>The simulator walks all 16 ROBs once every simulated cycle.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>ROB storage per simulated core.</strong> A <code>std::array</code> holds its elements inline, so its size is the entry count times the entry size, with no handle or heap overhead.<div class="math chain"><span>\\(\\displaystyle S_{\\text{core}} = 448\\ \\text{entries} \\times \\frac{40\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = 17{,}920\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{17.5}\\ \\textbf{KiB} \\)</span></div></li>
<li><strong>Whole chip.</strong> One host thread owns all 16 arrays.<div class="math chain"><span>\\(\\displaystyle S_{\\text{chip}} = 16\\ \\text{cores} \\times \\frac{17{,}920\\ \\text{B}}{1\\ \\text{core}} \\)</span><span>\\(\\displaystyle = 286{,}720\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{280}\\ \\textbf{KiB} \\)</span></div>That is far more than the 48 KiB L1D but well inside the 1 MiB L2, so every simulated cycle's walk streams the ROBs from the host's L2.</li>
<li><strong>Lines per cycle at 40 B.</strong> The walk touches every line once.<div class="math chain"><span>\\(\\displaystyle L_{40} = \\frac{286{,}720\\ \\text{B}}{64\\ \\text{B/line}} \\)</span><span>\\(\\displaystyle = 4{,}480\\ \\text{lines} \\)</span></div></li>
<li><strong>At 24 B per entry.</strong> Repeat with the smaller entry.<div class="math chain"><span>\\(\\displaystyle S'_{\\text{chip}} = 16\\ \\text{cores} \\times 448\\ \\frac{\\text{entries}}{\\text{core}} \\times \\frac{24\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = 172{,}032\\ \\text{B} = 168\\ \\text{KiB} \\)</span></div><div class="math chain"><span>\\(\\displaystyle L_{24} = \\frac{172{,}032\\ \\text{B}}{64\\ \\text{B/line}} \\)</span><span>\\(\\displaystyle = 2{,}688\\ \\text{lines} \\)</span></div></li>
<li><strong>What it buys.</strong> The saving is the ratio of entry sizes.<div class="math chain"><span>\\(\\displaystyle 1 - \\frac{24\\ \\text{B}}{40\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{40\\%} \\)</span></div>The ROBs still don't fit in the L1D, so the gain is 40% fewer L2-to-L1 line fills per simulated cycle (2,688 instead of 4,480), not a change in which level serves them.</li>
</ol>`
      },
      {
        q: `<p>A model memoizes the last way that hit in each set of an L2 as <code>std::array&lt;std::optional&lt;uint32_t&gt;, kSets&gt;</code>. How many bytes does the array take, and how much does a <code>uint8_t</code> per set, with 0xFF meaning "no way", save?</p><p>Given:</p><ul><li>The L2 is Neoverse V2's in its 2 MiB configuration: 2,097,152 B, 8-way, 64 B lines.</li><li><code>uint32_t</code> is 4 B with 4 B alignment.</li><li>libstdc++ lays out <code>std::optional&lt;T&gt;</code> as the <code>T</code> payload followed by a <code>bool</code> engaged flag, and like any struct its size rounds up to a multiple of its alignment.</li></ul><div class="given"><ul><li>The host has a 32 KiB L1D.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Number of sets.</strong> Each set holds 8 lines of 64 B.<div class="math chain"><span>\\(\\displaystyle N = \\frac{2{,}097{,}152\\ \\text{B}}{8\\ \\text{ways/set} \\times 64\\ \\text{B/way}} \\)</span><span>\\(\\displaystyle = 4{,}096\\ \\text{sets} \\)</span></div></li>
<li><strong>Size of one optional.</strong> The payload takes 4 B and the flag 1 B, so the members end at 5 B. The struct's alignment is the <code>uint32_t</code>'s 4 B, and an array of optionals must keep every payload aligned, so the size rounds up to the next multiple of 4 B, which is 8 B. Three of those bytes are padding.</li>
<li><strong>Array of optionals.</strong><div class="math chain"><span>\\(\\displaystyle S_{\\text{opt}} = 4{,}096\\ \\text{sets} \\times \\frac{8\\ \\text{B}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = 32{,}768\\ \\text{B} = \\mathbf{32}\\ \\textbf{KiB} \\)</span></div></li>
<li><strong>Byte per set with a sentinel.</strong> Way numbers 0 to 7 fit in a byte with room to spare, so 0xFF can never be a real way and safely means "empty".<div class="math chain"><span>\\(\\displaystyle S_{\\text{u8}} = 4{,}096\\ \\text{sets} \\times \\frac{1\\ \\text{B}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = 4{,}096\\ \\text{B} = 4\\ \\text{KiB} \\)</span></div></li>
<li><strong>Saving.</strong><div class="math chain"><span>\\(\\displaystyle 32{,}768\\ \\text{B} - 4{,}096\\ \\text{B} \\)</span><span>\\(\\displaystyle = 28{,}672\\ \\text{B} = \\mathbf{28}\\ \\textbf{KiB} \\)</span></div>That is 7/8 of the memory. The optional is clearer and type-checked, so it is the right default, but in a table touched on every access the 4 KiB sentinel table fits in the host's 32 KiB L1D alongside other hot data, while the 32 KiB optional table alone fills it.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A simulator's 64-entry issue queue kept its ready entries in a <code>uint64_t</code> bit mask and picked with <code>std::countr_zero</code>. After a refactor to <code>std::set&lt;int&gt;</code> of ready slot numbers, the whole simulator runs 3 times slower. Why can one container change cost that much?</p><div class="given"><p>Given:</p><ul><li>The issue queue has 64 entries, and the old ready mask is one <code>uint64_t</code>.</li><li>libstdc++'s <code>std::set</code> is a red-black tree with one heap node per element.</li><li>Wakeup and select run every simulated cycle.</li><li>The whole simulator became 3 times slower after the refactor.</li></ul></div>`,
        a: `<p>Start with what each version does on the host. <code>std::set</code> is a red-black tree (<a href="#/cpp-nodes/nodes">node-based containers</a>), so every insert calls <code>operator new</code> for a node and then rebalances, every erase frees a node, and <code>begin()</code> walks to the leftmost node. Each of those walks follows child pointers through about log<sub>2</sub>(64) = 6 levels, and each step is a load whose address depends on the previous load, so the host can't overlap them, and any of them can miss in cache because the nodes are scattered over the heap.</p>
<p>The bit mask lives in one register. Waking an entry is one OR, selecting the lowest-numbered ready entry is one <code>tzcnt</code>, and clearing the granted entry is one AND. Those are single-cycle ALU instructions with no memory access at all.</p>
<p>Wakeup and select run every simulated cycle, for several entries per cycle, so this code is on the simulator's hottest path. Replacing a few single-cycle instructions with allocations, frees and chains of dependent loads multiplies the cost of that path by tens to hundreds, and because that path is a large share of the total runtime, the whole program slows down by 3 times. Keep the bit mask, and for queues larger than 64 entries use an array of <code>uint64_t</code> words, scanning the words in order.</p>`
      },
      {
        q: `<p>A colleague writes <code>const size_t ways = cfg.ways; std::array&lt;CacheLine, ways&gt; set;</code> inside a function, gets a compile error, and "fixes" it with <code>CacheLine set[ways];</code>, which g++ accepts. Explain both behaviors, the risk in the fix, and what you would write instead.</p><p>Given:</p><ul><li><code>cfg</code> is read from a config file at run time.</li><li>The build uses g++ 15 with <code>-Wall -Wextra</code> (no <code>-Wpedantic</code>).</li><li><code>sizeof(CacheLine)</code> is 16 B, and the default stack limit is 8 MiB.</li></ul>`,
        a: `<p><strong>Why the first line fails.</strong> The <code>N</code> of <code>std::array&lt;T, N&gt;</code> is a template argument, and template arguments are part of the type, so the compiler needs their value while compiling. <code>const</code> only forbids writes. Its initializer here comes from a file at run time, so <code>ways</code> is not a constant expression and can't be a template argument.</p>
<p><strong>Why the second line compiles.</strong> <code>CacheLine set[ways]</code> with a run-time bound is a variable-length array. ISO C++ forbids it, but GCC accepts it as an extension borrowed from C99, and it only warns with <code>-Wvla</code> or <code>-Wpedantic</code>, neither of which <code>-Wall -Wextra</code> turns on. The compiler computes <code>ways</code> × 16 B at run time and subtracts it from <code>rsp</code>.</p>
<p><strong>The risk.</strong> Nothing checks that subtraction against the 8 MiB stack limit. A config value of a million ways asks for 16,000,000 B, which runs past the guard page and dies with SIGSEGV and no message. The code also isn't portable (MSVC rejects it), and it loses the <code>std::array</code> interface.</p>
<p><strong>What to write.</strong> If the way count is a run-time parameter, size a <code>std::vector&lt;CacheLine&gt;</code> once when the cache is constructed (not on every call), so the heap allocation happens once. If it is fixed for each build, make it a template parameter, which turns the loop bound into a constant the compiler can unroll.</p>`
      },
      {
        q: `<p>Why does <code>const auto&amp; w = cache.lookup(a).value();</code> read garbage, while <code>const auto&amp; v = make_vec();</code> on the next line is fine?</p><p>Given:</p><ul><li><code>lookup</code> returns <code>std::optional&lt;uint32_t&gt;</code> by value, and <code>make_vec</code> returns <code>std::vector&lt;int&gt;</code> by value.</li><li>The build is g++ 15 with <code>-O2 -Wall -Wextra</code>.</li></ul>`,
        a: `<p><strong>Lifetime extension only covers direct binding.</strong> Both lines create a temporary. A temporary normally dies at the end of the full expression, at the semicolon. When a <code>const T&amp;</code> binds directly to the temporary, the language extends its life to the reference's scope, because the reference is a pointer to it and would otherwise dangle. That is what happens to <code>v</code>: the vector temporary is bound to <code>v</code>, so it lives until <code>v</code> goes out of scope.</p>
<p><strong>Why <code>w</code> is different.</strong> The temporary in the first line is the <code>optional</code>. <code>value()</code> returns a <code>uint32_t&amp;</code> into it, and <code>w</code> binds to that returned reference, not to the temporary. The compiler can't know in general where a returned reference points, so the rule doesn't apply, and the optional is destroyed at the semicolon. <code>w</code> now holds the address of a dead stack slot, and later code reuses that slot.</p>
<p><strong>How you find it.</strong> GCC 15 warns <code>possibly dangling reference to a temporary [-Wdangling-reference]</code> on this line under <code>-Wall</code>, and AddressSanitizer reports <code>stack-use-after-scope</code> on the read.</p>
<p><strong>Fix.</strong> Take it by value, <code>uint32_t w = cache.lookup(a).value();</code>. A 4 B copy goes in a register and is cheaper than a reference anyway, since reading through a reference is a load.</p>`
      }
    ]
  }
}, [
{
  id: "stl-containers",
  region: "stl",
  title: "Choosing and Declaring Containers",
  sections: [{ id: "pick", label: "Picking a Container" }, { id: "declare", label: "Declaring and Initializing" }],
  body: `
<h3 id="sec-pick">Picking a Container</h3>
<p>A container in a model has two jobs. It must behave like the hardware structure it stands in for, including the hardware's fixed capacity, its conflicts and its age order, or the model reports numbers the real chip can't reach. It must also be cheap on the host, because the model touches it every simulated cycle. The table pairs each need with a container and gives the mechanism that makes it fit. What each container looks like in memory is on <a href="#/cpp-containers">Vectors, Strings and Arrays in Memory</a>.</p>
<div class="tbl"><table>
<thead><tr><th>What the structure needs</th><th>Container to use</th><th>Simulator structure it models</th><th>Why it fits</th></tr></thead>
<tbody>
<tr><td>Growable, contiguous</td><td><code>std::vector</code></td><td>Trace buffer, stat arrays, cache lines</td><td>The elements sit in one heap buffer, so a scan streams through the host prefetcher and indexing is one address computation.</td></tr>
<tr><td>Size fixed at compile time</td><td><code>std::array&lt;T, N&gt;</code></td><td>32 architectural registers, RAT</td><td>The elements are stored inline in the enclosing object with no heap allocation, and the size is part of the type, so nothing stores it at run time.</td></tr>
<tr><td>FIFO</td><td><code>std::queue</code> or a ring buffer</td><td>Fetch buffer, decode queue</td><td><code>std::queue</code> wraps a <code>deque</code> and exposes only the two ends. A ring buffer adds a fixed capacity and stable slot numbers, which real queues have.</td></tr>
<tr><td>LIFO</td><td><code>std::stack</code> or an array plus a top index</td><td>Return address stack</td><td>A real RAS has a fixed depth and overwrites its oldest entry on overflow, which an array with a wrapping top index models directly.</td></tr>
<tr><td>Cheap at both ends, plus indexing</td><td><code>std::deque</code></td><td>Free list, instruction window</td><td>Elements live in fixed-size chunks, so a push at either end never moves existing elements (<a href="#/cpp-nodes/deque">a map of chunks</a>).</td></tr>
<tr><td>Always take the smallest or largest</td><td><code>std::priority_queue</code></td><td>Event queue ordered by cycle</td><td>It is a binary heap in a vector: reading the top is O(1) and a push or pop is O(log n) (<a href="#/cpp-nodes/pq">a heap in a vector</a>).</td></tr>
<tr><td>Key lookup, order irrelevant</td><td><code>std::unordered_map</code> or <code>unordered_set</code></td><td>Ideal PC → target map, set of unique PCs seen</td><td>Hashing goes straight to a bucket, so lookup is O(1) on average, at the price of one heap node per element.</td></tr>
<tr><td>Key lookup plus sorted keys or nearest key</td><td><code>std::map</code> or <code>std::set</code></td><td>Store queue by sequence number, stats printed sorted</td><td>A red-black tree keeps keys ordered, so <code>lower_bound</code> finds the nearest key in O(log n) and iteration is sorted.</td></tr>
<tr><td>O(1) move from anywhere to the front</td><td><code>std::list</code> plus a map of iterators</td><td>Large fully associative LRU</td><td><code>splice</code> relinks two pointers per node, so moving an element neither copies nor allocates.</td></tr>
<tr><td>Packed flags</td><td><code>std::bitset&lt;N&gt;</code> or <code>uint64_t</code></td><td>Ready bits, global history, PLRU tree</td><td>64 flags fit in one register, so set, clear and find-first are single ALU instructions.</td></tr>
<tr><td>Maybe a value</td><td><code>std::optional&lt;T&gt;</code></td><td>Tag lookup: hit way or miss</td><td>It stores the value and an engaged flag inline, with no heap allocation.</td></tr>
<tr><td>One of several types</td><td><code>std::variant&lt;A, B, C&gt;</code></td><td>Decoded ALU, load and branch records</td><td>It is a tagged union, the size of the largest alternative plus an index, with no heap and no vtable (<a href="#/cpp-templates/variant">a tagged union</a>).</td></tr>
<tr><td>Huge, sparse address space</td><td><code>unordered_map&lt;page, unique_ptr&lt;array&gt;&gt;</code></td><td>Simulated main memory</td><td>Only pages that are touched get storage, the same idea as <a href="#/demand-paging">demand paging</a>, so a 48-bit address space costs only what the program uses.</td></tr>
</tbody>
</table></div>
<p>Three rules matter more than the table, and each follows from how the hardware works.</p>
<p><strong>Dense small-integer keys mean you index an array.</strong> Register numbers, set indices and ROB IDs are already indices, because the hardware uses them to select a row. An array lookup is one address computation and one load. A hash map computes a hash, loads a bucket pointer and then follows a node pointer, and it hides the structure the hardware has. The difference in host cycles is on <a href="#/cpp-cost/containers">Containers Compared</a>.</p>
<p><strong>Capacity-limited hardware gets fixed storage and an explicit full check.</strong> A real BTB has a fixed number of sets and ways, so two branches whose PCs share index bits fight over the same set and evict each other. A hash map keyed by the full PC never conflicts and never fills, so a BTB modeled as <code>unordered_map</code> overstates accuracy. Index sets with PC bits and compare tags, as the hardware does, and the conflicts appear in the model by themselves.</p>
<p><strong>If you must touch the middle, don't use an adaptor.</strong> <code>queue</code>, <code>stack</code> and <code>priority_queue</code> wrap another container and deliberately expose only its ends, so the adaptor can guarantee its ordering. A ROB has to mark entry #37 complete while it sits in the middle, so it needs a ring buffer with indexed access.</p>
<div class="callout">Hennessy &amp; Patterson (6th ed.) ch. 2 covers caches and replacement, and ch. 3 covers renaming, the ROB and branch prediction. Those are the structures these containers stand in for.</div>
<p class="drill-link"><a href="#/r/cppd/pick">Practice in the drill: Pick the Structure →</a></p>
<h3 id="sec-declare">Declaring and Initializing</h3>
<p>Most declaration bugs in models come from two places: an initializer that means something other than what it looks like, and storage that was allocated but never initialized. The comments say what each line creates, and the paragraphs below explain the two traps.</p>
<pre><code><span class="cm">// Empty vector, no allocation yet</span>
std::vector&lt;int&gt; v;

<span class="cm">// Parentheses: 4096 counters, all set to 1</span>
std::vector&lt;uint8_t&gt; pht(4096, 1);

<span class="cm">// Braces: a list of 2 elements, 4096 and 1</span>
std::vector&lt;int&gt; two{4096, 1};

<span class="cm">// 32 registers, {} zero-fills them (a local without it holds garbage)</span>
std::array&lt;uint64_t, 32&gt; regs{};

<span class="cm">// Nested: one vector of ways per set, one allocation per set</span>
std::vector&lt;std::vector&lt;CacheLine&gt;&gt; sets(num_sets, std::vector&lt;CacheLine&gt;(num_ways));

<span class="cm">// Flat: one allocation, index as set * num_ways + way, usually faster</span>
std::vector&lt;CacheLine&gt; lines(num_sets * num_ways);

<span class="cm">// Hash map, iteration order unspecified</span>
std::unordered_map&lt;uint64_t, uint32_t&gt; counts;

<span class="cm">// Tree map, iterates in sorted key order</span>
std::map&lt;std::string, uint64_t&gt; stats;

<span class="cm">// Min-heap: std::greater puts the smallest value on top</span>
std::priority_queue&lt;uint64_t, std::vector&lt;uint64_t&gt;, std::greater&lt;uint64_t&gt;&gt; min_pq;

<span class="cm">// 64 packed flags, all clear</span>
std::bitset&lt;64&gt; ready;

<span class="cm">// Maybe a value, starts empty</span>
std::optional&lt;uint32_t&gt; way;

<span class="cm">// Type alias, like typedef</span>
using Addr = uint64_t;

<span class="cm">// Alias template: Table&lt;int&gt; is a vector of vectors of int</span>
template &lt;typename T&gt; using Table = std::vector&lt;std::vector&lt;T&gt;&gt;;</code></pre>
<p><strong>Parentheses versus braces.</strong> <code>(n, x)</code> means count and value, and <code>{a, b}</code> is a list of elements. So for <code>vector&lt;int&gt;</code>, <code>v(10, 2)</code> is ten 2s and <code>v{10, 2}</code> is two elements. The reason is overload resolution: when a class has a constructor taking <code>std::initializer_list</code>, brace initialization picks it whenever the elements can convert to the element type, ahead of every other constructor. Parentheses never consider it, so they reach the count-and-value constructor. The trap is silent when the types match exactly: <code>std::vector&lt;uint64_t&gt; hist{n}</code> with a <code>size_t n</code> builds a one-element vector holding <code>n</code>. When a value would narrow, as <code>{4096, 1}</code> would for <code>vector&lt;uint8_t&gt;</code>, g++ rejects the brace form with a <code>-Wnarrowing</code> error instead.</p>
<p><strong>Zero-filling a local array.</strong> A local <code>std::array&lt;uint64_t, 32&gt;</code> without an initializer is default-initialized, which for an integer means no code runs at all: the bytes are whatever the stack held. The empty braces value-initialize every element, which for integers means zero. At namespace scope or with <code>static</code>, the array is zeroed anyway, because static storage starts zero-filled before the program runs.</p>
<p><strong>Flat versus nested storage.</strong> The nested form builds an outer vector of 24 B handles plus one separate heap block per set. Every access first loads the inner handle's start pointer and then the line, two dependent loads, and the sets end up scattered across the heap. The flat form is one block, and <code>set * num_ways + way</code> is one multiply-add, so a set's ways sit next to each other in host cache lines.</p>
<p><strong>Unordered iteration order.</strong> An <code>unordered_map</code> iterates in bucket order, which depends on the hash function and the bucket count, and changes after every rehash. Stats printed from one aren't reproducible across library versions, which is why the printed stats above use <code>std::map</code>.</p>
<p><strong>Why <code>std::greater</code> makes a min-heap.</strong> <code>priority_queue</code> keeps on top the element that no other element compares greater than under its comparator. With the default <code>std::less</code> that is the largest value. With <code>std::greater</code> the order flips, and the smallest value is on top.</p>
<p><strong><code>reserve</code> versus <code>resize</code>.</strong> <code>reserve(n)</code> only allocates: it moves the end-of-storage pointer and leaves <code>size()</code> alone, so no elements exist yet and <code>v[i]</code> after it is undefined behavior. <code>resize(n)</code> constructs or destroys elements until <code>size() == n</code>, and new elements are value-initialized, which costs a fill. Use <code>reserve</code> plus <code>push_back</code> when filling incrementally (no reallocation until capacity runs out), and <code>resize</code> when you need indexable elements right away. Both follow from the three pointers inside a vector (<a href="#/cpp-containers/sizes">The Handle and the Heap</a>).</p>
<p class="drill-link"><a href="#/r/cppd/syntax">Practice in the drill: Write the Syntax →</a></p>
<p class="refs">References: Hennessy &amp; Patterson, Computer Architecture: A Quantitative Approach (6th ed.), ch. 2 and 3 · cppreference.com (initializer-list constructors, default initialization) · libstdc++ 15 <code>bits/stl_vector.h</code> · GCC 15.2 (<code>-std=c++20 -O2 -Wall -Wextra</code>), checked in WSL Ubuntu</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A TAGE predictor's base bimodal table has 16,384 2-bit counters, all reset to weakly taken (2). Declare it as a <code>std::vector</code>, say what the brace form would give instead, and compare its memory with packing four counters per byte.</p><div class="given"><p>Given:</p><ul><li>One counter per byte is stored as <code>uint8_t</code>.</li><li>The host has a 48 KiB L1D.</li><li>The build is g++ 15 with <code>-std=c++20 -Wall -Wextra</code>.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Declaration.</strong> Count and value go in parentheses, because only parentheses reach the count-and-value constructor: <code>std::vector&lt;uint8_t&gt; base(16384, 2);</code></li>
<li><strong>The brace form.</strong> <code>base{16384, 2}</code> asks for the initializer-list constructor, a list of two elements. The value 16,384 doesn't fit in a <code>uint8_t</code>, so the conversion narrows, and narrowing a constant inside braces is ill-formed. g++ 15 stops with <code>error: narrowing conversion of '16384' from 'int' to 'unsigned char'</code>. It never compiles, which is the lucky case: with <code>std::vector&lt;int&gt;</code> the same braces would compile silently into two counters.</li>
<li><strong>One counter per byte.</strong><div class="math chain"><span>\\(\\displaystyle S_{\\text{byte}} = 16{,}384\\ \\text{counters} \\times \\frac{1\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = 16{,}384\\ \\text{B} = 16\\ \\text{KiB} \\)</span></div></li>
<li><strong>Packed four per byte.</strong> Four 2-bit counters fill one 8-bit byte.<div class="math chain"><span>\\(\\displaystyle S_{\\text{packed}} = 16{,}384\\ \\text{counters} \\times \\frac{1\\ \\text{B}}{4\\ \\text{counters}} \\)</span><span>\\(\\displaystyle = 4{,}096\\ \\text{B} = 4\\ \\text{KiB} \\)</span></div></li>
<li><strong>Which to pick.</strong> Packing saves 16,384 B − 4,096 B = <strong>12 KiB</strong>, but every access then needs a shift and mask to read and a read-modify-write to update. The 16 KiB form already fits in the 48 KiB host L1D, so the saving buys no fewer misses, and the byte-per-counter form is usually the better choice for a model.</li>
</ol>`
      },
      {
        q: `<p>A model of an L2 stores its lines either nested, as <code>std::vector&lt;std::vector&lt;CacheLine&gt;&gt;</code> with one inner vector per set, or flat, as one <code>std::vector&lt;CacheLine&gt;</code>. How many heap bytes and allocations does each use, and how many dependent loads does reading one line take?</p><p>Given:</p><ul><li>The L2 is Zen 4's: 1,048,576 B, 8-way, 64 B lines.</li><li><code>sizeof(CacheLine)</code> is 16 B, and <code>sizeof(std::vector&lt;CacheLine&gt;)</code> is 24 B (three pointers).</li><li>glibc 2.43 malloc serves a small request of n bytes with a chunk of n + 8 B rounded up to a multiple of 16 B.</li><li>Ignore the chunk overhead of the one large buffer in each layout.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Sets.</strong><div class="math chain"><span>\\(\\displaystyle N = \\frac{1{,}048{,}576\\ \\text{B}}{8\\ \\text{ways/set} \\times 64\\ \\text{B/way}} \\)</span><span>\\(\\displaystyle = 2{,}048\\ \\text{sets} \\)</span></div></li>
<li><strong>Flat layout.</strong> One buffer holds every line.<div class="math chain"><span>\\(\\displaystyle S_{\\text{flat}} = 2{,}048\\ \\text{sets} \\times 8\\ \\frac{\\text{lines}}{\\text{set}} \\times \\frac{16\\ \\text{B}}{1\\ \\text{line}} \\)</span><span>\\(\\displaystyle = 262{,}144\\ \\text{B} \\)</span></div>That is 1 allocation.</li>
<li><strong>Nested layout, outer buffer.</strong> The outer vector's buffer holds one 24 B handle per set.<div class="math chain"><span>\\(\\displaystyle S_{\\text{outer}} = 2{,}048\\ \\text{sets} \\times \\frac{24\\ \\text{B}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = 49{,}152\\ \\text{B} \\)</span></div></li>
<li><strong>Nested layout, inner buffers.</strong> Each set requests 8 lines × 16 B = 128 B, and malloc adds 8 B and rounds up to a multiple of 16 B: 136 B becomes a 144 B chunk.<div class="math chain"><span>\\(\\displaystyle S_{\\text{inner}} = 2{,}048\\ \\text{sets} \\times \\frac{144\\ \\text{B}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = 294{,}912\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle S_{\\text{nested}} = 49{,}152\\ \\text{B} + 294{,}912\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{344{,}064}\\ \\textbf{B} \\)</span></div>That is 2,048 + 1 = 2,049 allocations, and 344,064 B / 262,144 B = 1.3125, so <strong>31% more memory</strong> than the flat layout's 262,144 B.</li>
<li><strong>Loads per access.</strong> Flat: the address is <code>start + (set * 8 + way) * 16</code>, so after the vector's start pointer (which stays in a register in a hot loop) one load reads the line. Nested: the code loads the inner handle's start pointer from the outer buffer, and only then can it load the line, so it takes <strong>2 dependent loads</strong> instead of 1, and the 2,048 inner blocks are spread over the heap instead of sitting in one contiguous range.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Pick a container for each structure and say why a hash map would be wrong or misleading:</p><ul><li>an L1D's 16 MSHRs, looked up by line address</li><li>a DRAM controller's 64-entry read queue, scheduled FR-FCFS</li><li>a 256-entry stride prefetcher table indexed by load PC</li></ul>`,
        a: `<p><strong>MSHRs.</strong> Use <code>std::array&lt;Mshr, 16&gt;</code> with a valid bit per entry, searched by a linear scan of 16 entries, which is what the hardware does in parallel with 16 comparators. The behavior that matters most is that a 17th outstanding miss must stall the cache, because MSHR-full stalls are what limit memory-level parallelism. An <code>unordered_map&lt;Addr, Mshr&gt;</code> grows without limit, so the model never stalls unless you remember to add a size check by hand, and it allocates a node per miss on top of that.</p>
<p><strong>Read queue.</strong> Use a fixed array of 64 slots with an arrival sequence number per slot (or a <code>std::vector</code> with a capacity check). FR-FCFS picks the oldest request that hits an open row, and that request can sit anywhere in the queue, so the scheduler must scan the middle. <code>std::queue</code> doesn't work because it exposes only the front. A hash map keyed by address would lose the arrival order that "oldest first" needs.</p>
<p><strong>Stride table.</strong> Use <code>std::array&lt;Entry, 256&gt;</code> indexed by <code>(pc &gt;&gt; 2) &amp; 255</code>, with a partial tag compare. The real table has 256 entries, so two load PCs that share those index bits evict each other, and the model must reproduce that aliasing. Keyed by the full PC, a hash map gives every load its own entry, which overstates prefetch coverage on code with more than 256 hot loads.</p>`
      },
      {
        q: `<p>A DRAM latency histogram is declared <code>std::vector&lt;uint64_t&gt; hist{max_lat};</code> and updated with <code>++hist[std::min(lat, max_lat - 1)];</code>. The run doesn't crash, but the printed histogram has one bin. What happened, and why didn't the compiler stop it?</p><p>Given:</p><ul><li><code>max_lat</code> is a <code>uint64_t</code> variable read from the config, 1,024 cycles in this run, and <code>lat</code> is a <code>uint64_t</code>.</li><li>The build is g++ 15 with <code>-O2 -Wall -Wextra</code> and no <code>-D_GLIBCXX_ASSERTIONS</code>.</li></ul>`,
        a: `<p><strong>What the braces built.</strong> Braces prefer the <code>initializer_list</code> constructor whenever the elements convert, so <code>hist{max_lat}</code> is a vector of one element whose value is 1,024. <code>hist.size()</code> is 1, which is why the output has one bin.</p>
<p><strong>Why it compiled cleanly.</strong> The element type is <code>uint64_t</code> and <code>max_lat</code> is a <code>uint64_t</code>, so there is no narrowing, and nothing else about the line is suspicious to the compiler. It is a perfectly valid one-element list. (With a <code>uint8_t</code> element type the narrowing would have been an error, which is why this trap usually shows up with wide types.)</p>
<p><strong>What every update did.</strong> <code>operator[]</code> in libstdc++ is an unchecked pointer add on the vector's start pointer, so <code>++hist[200]</code> writes at byte offset 200 × 8 B = 1,600 B, which is 1,592 B past the end of an 8 B heap buffer. That is undefined behavior. The run "works" because the writes land in other heap memory, corrupting whatever lives there, which can later crash in an unrelated <code>free</code> or skew another structure's data. AddressSanitizer reports <code>heap-buffer-overflow</code> on the first update that lands outside a live allocation, which with an 8 B buffer is almost always the first one.</p>
<p><strong>Fix.</strong> Use parentheses, <code>std::vector&lt;uint64_t&gt; hist(max_lat);</code>, which builds 1,024 zeroed bins. Build debug runs with <code>-D_GLIBCXX_ASSERTIONS</code>, which turns every out-of-range <code>[]</code> into an immediate abort with the index and size.</p>`
      },
      {
        q: `<p>A trace loader does <code>recs.reserve(n); for (size_t i = 0; i &lt; n; ++i) in.read(reinterpret_cast&lt;char*&gt;(&amp;recs[i]), sizeof(TraceRec));</code> and then <code>for (auto&amp; r : recs) feed(r);</code> processes nothing. Explain, and say whether AddressSanitizer catches it.</p><p>Given:</p><ul><li><code>recs</code> is a <code>std::vector&lt;TraceRec&gt;</code> and <code>n</code> comes from the trace header.</li><li>The build uses libstdc++ 15 with <code>-fsanitize=address</code> and no other defines.</li></ul>`,
        a: `<p><strong>Why nothing is processed.</strong> <code>reserve(n)</code> allocates room for <code>n</code> records by moving the vector's end-of-storage pointer, but it doesn't construct anything, so the finish pointer stays at the start and <code>size()</code> stays 0. The range-for walks from <code>begin()</code> to <code>end()</code>, which are equal, so the loop body never runs, even though the records were read into memory.</p>
<p><strong>Why it is also undefined behavior.</strong> <code>recs[i]</code> requires <code>i &lt; size()</code>. Here every index is past the end, so the reads write into allocated but unconstructed storage. It happens to land in valid memory, which is why nothing crashes.</p>
<p><strong>Why AddressSanitizer is silent.</strong> ASan checks whether a byte belongs to a live heap allocation, and the whole reserved buffer is one live allocation. libstdc++ can tell ASan which part of a vector's buffer is past <code>size()</code>, but only when you define <code>_GLIBCXX_SANITIZE_VECTOR</code>, and by default it isn't defined. <code>-D_GLIBCXX_ASSERTIONS</code> catches it on the first <code>recs[0]</code>, because its check compares the index with <code>size()</code>.</p>
<p><strong>Fix.</strong> <code>recs.resize(n)</code> and then one <code>in.read(reinterpret_cast&lt;char*&gt;(recs.data()), n * sizeof(TraceRec))</code>, which also turns <code>n</code> small reads into one large one. Or keep <code>reserve</code> and <code>push_back</code> each record after reading it into a local.</p>`
      }
    ]
  }
},
{
  id: "stl-elements",
  region: "stl",
  title: "Elements, Operations, and Iterators",
  sections: [{ id: "access", label: "Accessing and Moving Elements" }, { id: "ops", label: "Operations and Pitfalls" }, { id: "iter", label: "Iterators" }],
  body: `
<h3 id="sec-access">Accessing and Moving Elements</h3>
<h4>Reading and Writing</h4>
<p>What a container lets you reach follows from its layout. Contiguous containers can compute an element's address from its index, so they offer <code>[]</code>. Node-based containers only know their neighbors, so they offer no indexing. Adaptors hide everything except the ends they promise to keep ordered.</p>
<div class="tbl"><table>
<thead><tr><th>Container</th><th>Access by position</th><th>Access at the ends</th><th>Access by key, or other</th></tr></thead>
<tbody>
<tr><td><code>vector</code>, <code>array</code>, <code>deque</code></td><td><code>v[i]</code>, <code>v.at(i)</code></td><td><code>front()</code>, <code>back()</code></td><td><code>v.data()</code> (vector and array only, since a deque isn't contiguous)</td></tr>
<tr><td><code>list</code></td><td>None. <code>std::next(l.begin(), i)</code> walks i nodes.</td><td><code>front()</code>, <code>back()</code></td><td>None</td></tr>
<tr><td><code>forward_list</code></td><td>None</td><td><code>front()</code> only</td><td><code>before_begin()</code>, for inserting at the front</td></tr>
<tr><td><code>map</code>, <code>set</code></td><td>None</td><td><code>begin()</code> (smallest key), <code>rbegin()</code> (largest key)</td><td><code>find</code>, <code>at</code>, <code>contains</code>, <code>lower_bound</code>, <code>m[k]</code> (inserts if missing)</td></tr>
<tr><td><code>unordered_map</code></td><td>None</td><td>None</td><td><code>find</code>, <code>at</code>, <code>contains</code>, <code>count</code>, <code>m[k]</code> (inserts if missing)</td></tr>
<tr><td><code>queue</code></td><td>None</td><td><code>front()</code>, <code>back()</code></td><td>None</td></tr>
<tr><td><code>stack</code></td><td>None</td><td><code>top()</code></td><td>None</td></tr>
<tr><td><code>priority_queue</code></td><td>None</td><td><code>top()</code>, returned as a const reference</td><td>None</td></tr>
<tr><td><code>bitset</code></td><td><code>b[i]</code>, <code>b.test(i)</code></td><td>None</td><td><code>count()</code>, <code>any()</code>, <code>none()</code></td></tr>
<tr><td><code>pair</code>, <code>tuple</code>, <code>array</code></td><td><code>std::get&lt;I&gt;(t)</code>, <code>.first</code>, <code>.second</code></td><td>None</td><td><code>auto [a, b] = t;</code></td></tr>
<tr><td><code>optional</code></td><td><code>*o</code>, <code>o.value()</code>, <code>o.value_or(x)</code></td><td>None</td><td><code>if (o)</code>, <code>o.has_value()</code></td></tr>
<tr><td><code>variant</code></td><td><code>std::get&lt;T&gt;(v)</code>, <code>std::get_if&lt;T&gt;(&amp;v)</code></td><td>None</td><td><code>std::holds_alternative&lt;T&gt;(v)</code>, <code>std::visit</code></td></tr>
</tbody>
</table></div>
<p><strong>Checked versus unchecked.</strong> <code>[]</code>, <code>front()</code>, <code>back()</code>, <code>top()</code> and <code>*opt</code> on something empty or out of range are undefined behavior, while <code>at()</code>, <code>test()</code> and <code>value()</code> throw. The split exists for speed: <code>v[i]</code> in libstdc++ is <code>*(_M_start + i)</code>, one address computation and one load with no branch, and the library won't make every access pay for a compare it may not need. The checked forms add a compare against the size and a call that throws. Use them while bringing a model up, or build with <code>-D_GLIBCXX_ASSERTIONS</code>, which turns the <code>__glibcxx_requires_subscript</code> hook inside <code>operator[]</code> into an assertion, so you can check <code>[]</code> everywhere without editing code.</p>
<p>Members are reached with <code>line.tag</code> on an object or reference and <code>line-&gt;tag</code> through a pointer. A nested container reads <code>sets[s][w].tag</code>, and flat, set-major storage reads <code>lines[s * num_ways + w]</code>.</p>
<h4>Inserting and Removing at a Position</h4>
<pre><code>v.insert(v.begin() + i, x);               <span class="cm">// O(n - i): the tail shifts right</span>
v.erase(v.begin() + i);                   <span class="cm">// O(n - i): the tail shifts left</span>
v.insert(v.end(), w.begin(), w.end());    <span class="cm">// append a range, one reallocation at most</span>

v[i] = std::move(v.back());               <span class="cm">// O(1) erase when order doesn't matter</span>
v.pop_back();                             <span class="cm">//   ("swap and pop")</span>

d.push_front(x);  d.pop_front();          <span class="cm">// deque: O(1) at both ends</span>
l.erase(it);                              <span class="cm">// list: O(1) given the iterator</span>
l.remove(x);                              <span class="cm">// list: erase every node equal to x</span>
l.sort();                                 <span class="cm">// list: std::sort needs random access</span>
fl.insert_after(it, x);                   <span class="cm">// forward_list: everything is "_after"</span></code></pre>
<p>A vector's elements must stay contiguous and in order, so inserting or erasing at position i moves every element after it by one slot: n − i move assignments, which for a trivially copyable type become one <code>memmove</code>. Appending a range from forward iterators costs at most one reallocation, because the vector can measure the range with <code>std::distance</code> first and grow once. Swap and pop avoids the shift by moving the last element into the hole, which is O(1) but changes which element sits where. Never use it where position means age (ROB, LSQ), because the youngest instruction would jump into the middle. A list erases in O(1) because removing a node only rewrites its neighbors' pointers, and <code>forward_list</code> works "after" a position because its nodes have no back pointer to reach the predecessor.</p>
<h4>Moving Elements Without Copying</h4>
<p><strong><code>list::splice</code></strong> moves nodes between positions, or between lists, by rewriting the prev and next pointers of the nodes involved. It has three forms:</p>
<pre><code>dst.splice(pos, src, it);            <span class="cm">// one node</span>
dst.splice(pos, src);                <span class="cm">// all of src</span>
dst.splice(pos, src, first, last);   <span class="cm">// a range</span></code></pre>
<p><code>src</code> can be <code>dst</code> itself. Because the nodes stay where they are in memory and only their links change, nothing is allocated or copied, and every iterator stays valid, including the moved node's (it now points into <code>dst</code>). That is why storing list iterators in a hash map gives O(1) LRU: the map finds a key's node directly, and splice moves that node to the front without disturbing any other stored iterator.</p>
<pre><code>class LruTracker {
public:
    explicit LruTracker(size_t cap) : cap_(cap) {}

    bool access(uint64_t key) {                          <span class="cm">// true on hit</span>
        if (auto it = pos_.find(key); it != pos_.end()) {
            lru_.splice(lru_.begin(), lru_, it-&gt;second); <span class="cm">// move to MRU, O(1)</span>
            return true;
        }
        if (lru_.size() == cap_) {                       <span class="cm">// evict LRU</span>
            uint64_t victim = lru_.back();
            pos_.erase(victim);
            lru_.pop_back();
        }
        lru_.push_front(key);
        pos_[key] = lru_.begin();
        return false;
    }

private:
    size_t cap_;
    std::list&lt;uint64_t&gt; lru_;                                         <span class="cm">// front = MRU</span>
    std::unordered_map&lt;uint64_t, std::list&lt;uint64_t&gt;::iterator&gt; pos_;
};</code></pre>
<p>This design pays for its O(1) with a list node and a hash node per entry, each a separate heap allocation reached through pointers. For a normal set of up to 16 ways, per-way age counters in an array are faster: a scan of 16 small counters touches one host cache line and has no dependent loads, which beats the constant factor of two pointer chases. <a href="#/stl-skeleton/skeleton">The cycle-level skeleton</a> does that.</p>
<p><strong>Vector equivalent: <code>std::rotate</code>.</strong> A vector can't relink, so moving one element to the front means shifting the others. <code>rotate(first, middle, last)</code> makes <code>*middle</code> the new first element and keeps the rest in order, at a cost of O(last − first) moves:</p>
<pre><code>std::rotate(v.begin(), v.begin() + i, v.begin() + i + 1);   <span class="cm">// {1,2,3,4,5}, i = 3 -&gt; {4,1,2,3,5}</span></code></pre>
<p><strong>Map node handles (C++17).</strong> Keys in <code>map</code> and <code>set</code> are const, because a red-black tree places each node by its key, and editing a key in place could leave it on the wrong side of its parent and break every later search. <code>extract</code> unlinks the node from the tree without freeing it, you edit the key while the node belongs to no tree, and <code>insert</code> links it back in the right place. The node's memory is reused, so a re-keying costs no allocation:</p>
<pre><code>auto nh = m.extract(oldSeq);   <span class="cm">// node leaves m, nothing freed</span>
nh.key() = newSeq;             <span class="cm">// for a set: nh.value()</span>
m.insert(std::move(nh));

b.insert(a.extract(k));        <span class="cm">// move one node between maps</span>
a.merge(b);                    <span class="cm">// move all nodes, keys already in a stay in b</span></code></pre>
<p><strong>Moving values out.</strong></p>
<pre><code>dst.push_back(std::move(src[i]));   <span class="cm">// src[i] is left valid but unspecified</span>
auto r = std::move(q.front());      <span class="cm">// move first...</span>
q.pop();                            <span class="cm">// ...then pop</span>
auto n = std::exchange(misses, 0);  <span class="cm">// read and reset a stat in one step</span></code></pre>
<p>A move steals the source's resources (for a vector, its three pointers) and leaves the source in a state that is valid but unspecified, so you may destroy or assign it but shouldn't read it (<a href="#/cpp-copies/moves">What a Move Copies</a>). <code>pop()</code> returns <code>void</code> for an exception-safety reason: if it removed the element and then returned it by value, a copy constructor that threw during the return would lose the element for good. Splitting "read" from "remove" lets you move the element out first and pop only once you have it.</p>
<p><code>priority_queue::top()</code> returns a const reference, because changing the top element's priority in place would break the heap ordering the queue relies on. That makes <code>std::move(pq.top())</code> a <code>const Event&amp;&amp;</code>, which can't bind to the move constructor's non-const <code>Event&amp;&amp;</code>, so overload resolution quietly picks the copy constructor. To move out of a heap, keep a plain vector, call <code>std::pop_heap</code> (which swaps the top to the back and restores the heap on the rest), then <code>std::move(v.back())</code> and <code>pop_back()</code>.</p>
<p><strong>Lookups that don't insert by accident.</strong></p>
<pre><code>if (auto it = m.find(pc); it != m.end()) it-&gt;second.hits++;   <span class="cm">// C++17 if-init</span>
auto [it, inserted] = m.try_emplace(addr, 0);                  <span class="cm">// insert only if absent</span>
auto [it2, isNew] = m.insert_or_assign(key, val);              <span class="cm">// always overwrite</span>
auto [first, last] = mm.equal_range(addr);                     <span class="cm">// multimap: all entries for a key</span>
auto [tag, hit] = lookup(addr);                                <span class="cm">// unpack a pair or struct</span></code></pre>
<p><code>m[k]</code> must return a reference to something, so when the key is missing it inserts a default value to refer to. <code>find</code> returns an iterator that can be <code>end()</code> instead, so it never inserts. <code>try_emplace</code> builds the value only if the key is absent, so a costly value isn't constructed and thrown away, and the returned <code>bool</code> says which case happened. The if-init form keeps <code>it</code> scoped to the <code>if</code>, so it can't be used after the map changes.</p>
<h4>Bit Tricks for Select Logic</h4>
<p>Issue select and free-list search both reduce to "find the lowest set bit", because the hardware uses a priority encoder over a bit vector. C++20 <code>&lt;bit&gt;</code> exposes the host's matching instructions:</p>
<pre><code>while (ready) {
    int i = std::countr_zero(ready);   <span class="cm">// index of lowest set bit (tzcnt)</span>
    grant(i);
    ready &amp;= ready - 1;                <span class="cm">// clear exactly that bit</span>
}
std::popcount(x);         <span class="cm">// number of set bits</span>
std::bit_width(x);        <span class="cm">// floor(log2(x)) + 1 for x &gt; 0</span>
std::has_single_bit(x);   <span class="cm">// x is a power of two</span></code></pre>
<p><code>ready &amp; (ready - 1)</code> clears the lowest set bit because subtracting 1 flips that bit and every zero below it, so the AND keeps only the higher bits. Whether these calls become single instructions depends on the target. At GCC's default <code>-march=x86-64</code>, the compiler can't assume BMI1 or POPCNT, so <code>countr_zero</code> needs extra code for a zero input (BSF leaves its destination undefined there) and <code>popcount</code> becomes a library call. Built with <code>-march=x86-64-v3</code> (Haswell and later, Zen and later), each is one instruction, and GCC even uses <code>blsr</code> for the clear:</p>
<pre><code><span class="cm"># g++ 15 -O2, default -march=x86-64</span>
_Z3ctzm:                        <span class="cm"># int ctz(uint64_t r) { return std::countr_zero(r); }</span>
        xor     edx, edx
        mov     eax, 64
        rep bsf rdx, rdi        <span class="cm"># tzcnt encoding, runs as bsf on old CPUs</span>
        test    rdi, rdi
        cmovne  eax, edx        <span class="cm"># countr_zero(0) must be 64</span>
        ret
_Z2pcm:                         <span class="cm"># std::popcount</span>
        call    __popcountdi2@PLT

<span class="cm"># g++ 15 -O2 -march=x86-64-v3</span>
_Z3ctzm:
        xor     eax, eax
        tzcnt   rax, rdi
        ret
_Z2pcm:
        xor     eax, eax
        popcnt  rax, rdi
        ret
<span class="cm"># inside the while (ready) loop above:</span>
        tzcnt   rdi, rbx        <span class="cm"># i = countr_zero(ready)</span>
        call    _Z5granti@PLT   <span class="cm"># grant(i)</span>
        blsr    rbx, rbx        <span class="cm"># ready &amp;= ready - 1, sets ZF for the loop test</span></code></pre>
<p>Inside the loop GCC drops the zero check even at the default target, because the loop condition already proved <code>ready</code> is nonzero. The functions require an unsigned type, since the bit count of a negative number depends on its representation. For <code>std::bitset&lt;64&gt;</code>, call <code>b.to_ullong()</code> first.</p>
<h4>Ring Buffer Indexing</h4>
<pre><code>buf[tail] = x;  tail = (tail + 1) % N;  ++count;   <span class="cm">// allocate at tail</span>
head = (head + 1) % N;  --count;                    <span class="cm">// retire from head</span>
T kth = buf[(head + k) % N];                        <span class="cm">// k-th oldest</span></code></pre>
<p>A ring buffer gives a fixed-capacity FIFO whose slots never move, so a slot number works as a stable ID, just like a ROB entry number in hardware. The <code>count</code> field is what tells full from empty, since <code>head == tail</code> in both cases. When N is a power of two, <code>&amp; (N - 1)</code> replaces <code>%</code>, because the remainder by 2<sup>k</sup> is just the low k bits. Golden Cove's 512-entry ROB qualifies, but Zen 4's 320-entry ROB doesn't. For other sizes, a constant <code>%</code> still avoids a divide (GCC multiplies by a magic reciprocal), but a compare and reset is shorter:</p>
<pre><code><span class="cm"># g++ 15 -O2</span>
_Z7next320m:                    <span class="cm"># return (i + 1) % 320;</span>
        movabs  rdx, -3689348814741910323
        lea     rax, 1[rdi]
        mul     rdx             <span class="cm"># high half of (i+1) * magic</span>
        mov     rax, rdx
        shr     rax, 8          <span class="cm"># quotient q</span>
        lea     rdx, [rax+rax*4]
        lea     rax, 1[rdi]
        sal     rdx, 6          <span class="cm"># q * 320</span>
        sub     rax, rdx
        ret
_Z7next512m:                    <span class="cm"># return (i + 1) &amp; 511;</span>
        lea     rax, 1[rdi]
        and     eax, 511
        ret
_Z7wrap320m:                    <span class="cm"># return ++i == 320 ? 0 : i;</span>
        xor     edx, edx
        lea     rax, 1[rdi]
        cmp     rdi, 319
        cmove   rax, rdx
        ret</code></pre>
<p class="drill-link"><a href="#/r/cppd/acc">Practice in the drill: Access and Move Elements →</a></p>
<h3 id="sec-ops">Operations and Pitfalls</h3>
<p>Each of these pitfalls is a direct consequence of a mechanism above, which is why they surprise people who learned the interface without the layout.</p>
<p><strong><code>m[key]</code> inserts.</strong> As explained above, <code>[]</code> must return a reference, so a missing key gets a default-constructed value inserted. Test membership with <code>contains</code> (C++20), <code>find</code> or <code>count</code>, and use <code>[]</code> only when insert-if-missing is the point, as in <code>++m[pc]</code>, where the inserted 0 is exactly what you want to increment.</p>
<p><strong>Every <code>pop</code> returns <code>void</code>.</strong> For the exception-safety reason above, read <code>front()</code>, <code>top()</code> or <code>back()</code> first, then pop.</p>
<p><strong><code>clear()</code> keeps capacity.</strong> It destroys the elements and moves the finish pointer back to the start, but leaves the end-of-storage pointer and the buffer alone, so a per-cycle scratch vector that is cleared and refilled each cycle never reallocates after warm-up.</p>
<p><strong>Growth dangles everything.</strong> A <code>push_back</code> past capacity allocates a new, larger buffer (libstdc++ doubles it), moves the elements there and frees the old one, so every pointer, reference and iterator into the vector now points at freed memory. Store indices, which survive because they are offsets rather than addresses, or <code>reserve</code> the hardware capacity up front (<a href="#/cpp-containers/growth">Vector Growth</a>).</p>
<p><strong><code>std::remove_if</code> doesn't remove.</strong> An algorithm only sees an iterator pair, not the container, so it can't change the container's size. It moves the survivors forward and returns the new logical end, and you finish with <code>v.erase(new_end, v.end())</code>. C++20 <code>std::erase_if(v, pred)</code> does both in one call, because it takes the container itself.</p>
<p><strong><code>vector&lt;bool&gt;</code> is not a vector of bools.</strong> The standard specializes it to pack 8 flags per byte, and a single bit has no address, so <code>[]</code> returns a proxy object rather than a <code>bool&amp;</code>, and <code>bool&amp; b = v[0]</code> fails to compile. Its handle is also 40 B in libstdc++ instead of 24 B, because it tracks a bit offset. Use <code>vector&lt;uint8_t&gt;</code> for real bools, or <code>std::bitset</code> for a fixed count.</p>
<p><strong><code>for (auto x : rob)</code> copies every element.</strong> <code>auto</code> deduces by value, so each iteration copy-constructs an element into <code>x</code>. Write <code>const auto&amp;</code>, or <code>auto&amp;</code> to modify.</p>
<p><strong><code>m.erase(it); ++it;</code> is undefined behavior.</strong> Erasing frees the node <code>it</code> points to, so incrementing reads the freed node's links. <code>erase</code> returns the iterator to the next element for this reason: write <code>it = m.erase(it);</code>.</p>
<p><strong><code>v.at(i)</code> throws <code>std::out_of_range</code>, but <code>v[i]</code> doesn't check</strong>, for the speed reason given under Checked versus Unchecked.</p>
<p>The costs below follow from the same layouts. Every entry is the time for one operation in terms of the element count n.</p>
<div class="tbl"><table>
<thead><tr><th>Container</th><th>Read by index</th><th>Add or remove at the back</th><th>Add or remove at the front</th><th>Insert or erase in the middle</th><th>Find by key or value</th></tr></thead>
<tbody>
<tr><td><code>vector</code></td><td>O(1)</td><td>O(1) amortized (a reallocation copies all n, but rarely)</td><td>O(n), every element shifts</td><td>O(n), the tail shifts</td><td>O(n) scan</td></tr>
<tr><td><code>deque</code></td><td>O(1), two loads</td><td>O(1)</td><td>O(1)</td><td>O(n)</td><td>O(n) scan</td></tr>
<tr><td><code>list</code></td><td>O(n), walk the nodes</td><td>O(1)</td><td>O(1)</td><td>O(1) given an iterator</td><td>O(n) scan</td></tr>
<tr><td><code>map</code>, <code>set</code></td><td>Not offered</td><td>Not offered</td><td>Not offered</td><td>O(log n) by key, amortized O(1) to erase given an iterator</td><td>O(log n)</td></tr>
<tr><td><code>unordered_map</code></td><td>Not offered</td><td>Not offered</td><td>Not offered</td><td>O(1) average</td><td>O(1) average</td></tr>
<tr><td><code>priority_queue</code></td><td>Not offered</td><td><code>push</code>: O(log n)</td><td><code>top</code>: O(1), <code>pop</code>: O(log n)</td><td>Not offered</td><td>Not offered</td></tr>
</tbody>
</table></div>
<p>Big-O hides the constant, and on a modern host the constant is mostly cache misses: an O(n) scan of a contiguous vector often beats an O(log n) tree walk for the few dozen entries a hardware structure holds. <a href="#/cpp-cost/containers">Containers Compared</a> puts cycle numbers on that.</p>
<p class="drill-link"><a href="#/r/cppd/ops">Practice in the drill: Operations and Pitfalls →</a></p>
<h3 id="sec-iter">Iterators</h3>
<p>Algorithms like <code>find_if</code> and <code>sort</code> are written once and must work on every container, so they need one way to walk any of them. An iterator is that interface, a generalized pointer: <code>*it</code> reads, <code>it-&gt;field</code> reads a member, <code>++it</code> advances. For a vector it compiles to a raw pointer, and for a list or map it is a struct holding a node pointer whose <code>++</code> follows a link. Ranges are half-open, <code>[begin, end)</code>, with <code>end()</code> one past the last element. That choice makes the empty range simply <code>begin == end</code>, makes the length <code>end - begin</code> with no ±1, and lets a loop test <code>it != end</code> without ever dereferencing <code>end()</code>, which may point at nothing.</p>
<p>Iterators come in categories, and a container's category is set by what its layout can do cheaply. A list can step back because its nodes have prev pointers, but it can't jump n elements without following n links, so it doesn't offer <code>it + n</code>. Each category includes everything in the rows above it.</p>
<div class="tbl"><table>
<thead><tr><th>Iterator category</th><th>Operations it adds to the row above</th><th>Containers whose iterators are in this category</th></tr></thead>
<tbody>
<tr><td>Forward</td><td><code>++it</code>, and passing over the range more than once</td><td><code>forward_list</code>, <code>unordered_*</code></td></tr>
<tr><td>Bidirectional</td><td><code>--it</code></td><td><code>list</code>, <code>map</code>, <code>set</code></td></tr>
<tr><td>Random access</td><td><code>it + n</code>, <code>it[n]</code>, <code>&lt;</code>, <code>b - a</code></td><td><code>deque</code></td></tr>
<tr><td>Contiguous (C++20)</td><td>The guarantee that elements are adjacent in memory, so <code>&amp;*it</code> can be used as a raw pointer</td><td><code>vector</code>, <code>array</code>, <code>span</code>, <code>string</code></td></tr>
</tbody>
</table></div>
<pre><code>for (const auto&amp; inst : rob) { ... }                  <span class="cm">// range-for, no copies</span>
for (const auto&amp; [addr, cnt] : m) { ... }             <span class="cm">// structured bindings</span>
for (auto it = v.rbegin(); it != v.rend(); ++it)      <span class="cm">// youngest-first walk</span>
auto it = std::find_if(rob.begin(), rob.end(),
                       [](const Inst&amp; i) { return !i.done; });
if (it != rob.end()) { ... }                          <span class="cm">// always check before *it</span>

auto lb = sq.lower_bound(seq);     <span class="cm">// first key &gt;= seq   (upper_bound: first key &gt; seq)</span>
if (lb != sq.begin()) {
    auto older = std::prev(lb);    <span class="cm">// youngest store older than the load</span>
}
auto nx = std::next(it, n);  auto pv = std::prev(it);     <span class="cm">// return new iterators</span>
std::advance(it, n);  auto len = std::distance(a, b);    <span class="cm">// moves it in place, counts steps</span>

for (auto it = m.begin(); it != m.end(); )            <span class="cm">// erase while iterating</span>
    it = it-&gt;second.squashed ? m.erase(it) : std::next(it);</code></pre>
<p>A range-for is shorthand for a loop over <code>begin()</code> and <code>end()</code>, so the <code>const auto&amp;</code> rule from the pitfalls applies to it. <code>find_if</code> returns <code>end()</code> when nothing matches, which is why you test before dereferencing. <code>std::next</code>, <code>std::prev</code>, <code>std::advance</code> and <code>std::distance</code> pick the fastest implementation for the category: one add for random-access iterators, a loop of n steps otherwise. Because algorithms take an iterator pair, one template works for every container: <code>template &lt;typename It&gt; uint64_t sum(It first, It last);</code>. In C++20 ranges, <code>end()</code> may return a different type, called a sentinel, so a range can end on a condition (such as a null terminator) instead of a position.</p>
<h4>Iterator Invalidation</h4>
<p>An iterator is a pointer underneath, so it becomes invalid exactly when the thing it points at moves or is freed. Each row below follows from that and the container's layout.</p>
<div class="tbl"><table>
<thead><tr><th>Container</th><th>What an insert invalidates</th><th>What an erase invalidates</th><th>Why (the layout)</th></tr></thead>
<tbody>
<tr><td><code>vector</code></td><td>With reallocation: every iterator and reference. Without: those at and after the insert point.</td><td>Those at and after the erased element.</td><td>Reallocation moves the whole buffer, and a shift moves every element after the position.</td></tr>
<tr><td><code>deque</code></td><td>At either end: every iterator, but references stay valid. In the middle: everything.</td><td>At either end: only the erased elements (plus <code>end()</code> when erasing the back). In the middle: everything.</td><td>A push at an end may reallocate the map of chunk pointers that iterators index into, but elements never move between chunks. A middle insert shifts elements.</td></tr>
<tr><td><code>list</code>, <code>forward_list</code></td><td>Nothing</td><td>Only the erased elements</td><td>Each node is its own allocation and never moves.</td></tr>
<tr><td><code>map</code>, <code>set</code></td><td>Nothing</td><td>Only the erased elements</td><td>Tree nodes never move, and rebalancing only rewrites links.</td></tr>
<tr><td><code>unordered_*</code></td><td>With a rehash: every iterator, but references stay valid. Without: nothing.</td><td>Only the erased elements</td><td>Nodes never move, but a rehash relinks them into a new bucket order, so a held iterator would skip or repeat elements.</td></tr>
</tbody>
</table></div>
<p>Using an invalidated iterator is undefined behavior. <code>-fsanitize=address</code> catches the cases where the memory was freed (vector reallocation, erased nodes), and <code>-D_GLIBCXX_DEBUG</code> catches the rest, because its debug iterators record which container version they belong to.</p>
<p class="drill-link"><a href="#/r/cppd/iter">Practice in the drill: Iterators →</a></p>
<p class="refs">References: libstdc++ 15 headers (<code>bits/stl_vector.h</code>, <code>bits/stl_list.h</code>, <code>bits/stl_deque.h</code>, <code>bits/hashtable.h</code>, <code>bits/stl_tree.h</code>, <code>debug/assertions.h</code>) · cppreference.com (iterator invalidation rules) · GCC 15.2 (<code>-std=c++20 -O2</code>, <code>-masm=intel</code>), assembly produced in WSL Ubuntu · Agner Fog, instruction tables (TZCNT, POPCNT, BLSR)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Zen 5's 448-entry ROB uses the ring buffer from this page. <code>head</code> is 430 and <code>count</code> is 40. Find the slot of the 25th oldest instruction (k = 24, counting from 0) and the current <code>tail</code>. Can the model use a mask instead of <code>%</code>?</p><div class="given"><p>Given:</p><ul><li>The ring buffer has N = 448 slots.</li><li><code>head</code> = slot 430 and <code>count</code> = 40 instructions.</li><li>The k-th oldest instruction is at <code>(head + k) % N</code>, with k = 24 for the 25th oldest.</li><li>The tail is the first free slot, at <code>(head + count) % N</code>.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Slot of the 25th oldest.</strong> The k-th oldest sits k slots past <code>head</code>, wrapping at 448.<div class="math chain"><span>\\(\\displaystyle s = (430\\ \\text{slots} + 24\\ \\text{slots}) \\bmod 448\\ \\text{slots} \\)</span><span>\\(\\displaystyle = 454 \\bmod 448 \\)</span><span>\\(\\displaystyle = \\textbf{slot } \\mathbf{6} \\)</span></div></li>
<li><strong>Tail.</strong> The tail is the first free slot, <code>count</code> slots past the head.<div class="math chain"><span>\\(\\displaystyle t = (430\\ \\text{slots} + 40\\ \\text{slots}) \\bmod 448\\ \\text{slots} \\)</span><span>\\(\\displaystyle = 470 \\bmod 448 \\)</span><span>\\(\\displaystyle = \\textbf{slot } \\mathbf{22} \\)</span></div></li>
<li><strong>Mask or not.</strong> A mask computes the remainder only for a power of two, because only then is the remainder the low bits. 448 = 256 + 192 is not a power of two, so <code>&amp; 447</code> gives wrong slots (454 &amp; 447 = 390, not 6). Keep <code>%</code>, which GCC compiles to a multiply by a reciprocal, or wrap with a compare: <code>if (++i == N) i = 0;</code>, which becomes a compare and a conditional move.</li>
</ol>`
      },
      {
        q: `<p>A model keeps its trace buffer in a <code>std::vector&lt;TraceRec&gt;</code> and consumes one record per simulated cycle with <code>buf.erase(buf.begin())</code>. How many host cycles does each erase cost, and what would you use instead?</p><p>Given:</p><ul><li>The buffer holds 4,096 records of 24 B each, and is refilled at the back so it stays at that size.</li><li><code>TraceRec</code> is trivially copyable, so libstdc++ shifts the tail with one <code>memmove</code>.</li><li>Assume the host's <code>memmove</code> sustains 32 B/cycle on L1- and L2-resident data (one 256-bit store per cycle).</li></ul>`,
        a: `<ol class="steps">
<li><strong>Bytes moved per erase.</strong> Erasing the first element shifts every remaining record one slot toward the front.<div class="math chain"><span>\\(\\displaystyle B = (4{,}096 - 1)\\ \\text{records} \\times \\frac{24\\ \\text{B}}{1\\ \\text{record}} \\)</span><span>\\(\\displaystyle = 98{,}280\\ \\text{B} \\)</span></div></li>
<li><strong>Host cycles per erase.</strong><div class="math chain"><span>\\(\\displaystyle T = \\frac{98{,}280\\ \\text{B}}{32\\ \\text{B/cycle}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{3{,}071}\\ \\textbf{cycles} \\)</span></div>That is paid once per simulated cycle, so the trace buffer alone costs over 3,000 host cycles per simulated cycle, likely more than the rest of the model.</li>
<li><strong>What to use.</strong> The access pattern is FIFO, so nothing needs to move. A ring buffer of 4,096 slots advances <code>head</code> with an AND (4,096 is a power of two), a <code>std::deque</code> pops the front in O(1) because its elements live in fixed chunks, or a vector with a read index consumes records without erasing and is refilled in bulk. Each costs a few cycles per record instead of thousands.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>On a branch mispredict this code removes every ROB entry younger than the branch. The ROB is a <code>std::vector&lt;Inst&gt;</code> ordered oldest first, with 448 entries.</p><pre><code>for (auto it = rob.begin(); it != rob.end(); ++it)
    if (it-&gt;seq &gt; bad_seq) rob.erase(it);</code></pre><p>What is wrong with it, and how would you write it?</p><div class="given"><p>Given:</p><ul><li>The ROB holds 448 entries, ordered oldest first.</li><li>Sequence numbers <code>seq</code> increase with program order, so younger entries have larger <code>seq</code>.</li></ul></div>`,
        a: `<p><strong>Undefined behavior.</strong> A vector erase shifts every later element one slot left, so <code>erase</code> invalidates <code>it</code> and every iterator after it. The loop then increments the invalid <code>it</code>. In practice it also skips the element that slid into the erased slot, and after the last erase it can step past <code>end()</code> and run off the buffer.</p>
<p><strong>Still slow when fixed naively.</strong> With <code>it = rob.erase(it)</code> the loop becomes correct, but each erase shifts the whole tail. Squashing k of n entries costs O(k × n) element moves, and a mispredict deep in a full ROB squashes hundreds of entries.</p>
<p><strong>Use the order.</strong> The ROB is ordered oldest first and sequence numbers increase with age, so the younger entries form a suffix. Find where it starts with a binary search and drop it in one call:</p>
<pre><code>rob.erase(std::partition_point(rob.begin(), rob.end(),
              [&amp;](const Inst&amp; i) { return i.seq &lt;= bad_seq; }),
          rob.end());</code></pre>
<p>That is O(log n) to find the boundary plus O(k) destructor calls, with nothing shifted, because erasing a suffix moves no surviving element.</p>
<p><strong>Better still.</strong> With a ring-buffer ROB, a squash moves <code>tail</code> back to the slot after the branch and sets <code>count</code>, which is O(1) and is what the hardware does: it resets the tail pointer rather than touching each entry.</p>`
      },
      {
        q: `<p>A model takes <code>Inst* oldest = &amp;rob.front();</code> right after the first <code>push_back</code> into an empty, un-reserved <code>std::vector&lt;Inst&gt;</code>, then keeps pushing. On which push does <code>oldest</code> first dangle, and on which pushes does the buffer move while the ROB fills to 448 instructions?</p><p>Given:</p><ul><li>libstdc++ 15 grows a full vector to twice its size, starting from capacity 1 (capacities 1, 2, 4, 8, and so on).</li><li>The model never pops during this fill, and 448 is the modeled ROB size (Zen 5).</li></ul>`,
        a: `<ol class="steps">
<li><strong>When a push reallocates.</strong> A push reallocates when the vector is full, that is when size equals capacity before the push. Capacities go 1, 2, 4, ..., so the pushes that find it full are the ones that take the size from 2<sup>j</sup> to 2<sup>j</sup> + 1.</li>
<li><strong>First dangle.</strong> Push 1 allocates capacity 1 and <code>oldest</code> points into that buffer. Push 2 finds size 1 = capacity 1, allocates capacity 2, moves the element, and frees the old buffer, so <code>oldest</code> dangles from <strong>push 2</strong>.</li>
<li><strong>Every move up to 448.</strong> The buffer moves on pushes 2, 3, 5, 9, 17, 33, 65, 129 and 257. The next would be push 513, past 448, so the fill ends in a buffer of capacity 512, after <strong>9 moves</strong>.</li>
<li><strong>Why the bug hides.</strong> After push 257 nothing moves again for the rest of the run, and freed memory often still holds the old bytes for a while, so reads through <code>oldest</code> can look right until the allocator reuses the block. AddressSanitizer reports <code>heap-use-after-free</code> on the first read after push 2.</li>
<li><strong>Fix.</strong> Call <code>rob.reserve(448)</code> before the first push, which allocates once so no push ever moves the buffer, or store the index 0 instead of a pointer, since an index stays correct when the buffer moves.</li>
</ol>`
      },
      {
        q: `<p>A discrete-event model pops with <code>Event e = std::move(q.top()); q.pop();</code> where <code>q</code> is a <code>std::priority_queue&lt;Event&gt;</code> and <code>Event</code> holds a <code>std::vector&lt;Request&gt;</code> of waiting requests. Profiling shows a <code>malloc</code>, a <code>memcpy</code> and a <code>free</code> per event. Why, and how do you get a real move?</p><p>Given:</p><ul><li><code>Event</code> has compiler-generated copy and move constructors.</li><li>An event holds 6 requests of 32 B on average.</li></ul>`,
        a: `<p><strong>Why it copies.</strong> <code>top()</code> returns <code>const Event&amp;</code>, because modifying the top in place could break the heap order. <code>std::move</code> is only a cast, so it produces <code>const Event&amp;&amp;</code>. The move constructor takes a non-const <code>Event&amp;&amp;</code> (it must modify the source to steal its buffer), so it can't bind. The copy constructor's <code>const Event&amp;</code> can, and overload resolution picks it without any warning.</p>
<p><strong>What the copy costs.</strong> Copying the event copies its vector: one <code>malloc</code> for 6 × 32 B = 192 B, a <code>memcpy</code> of those 192 B, and then <code>pop()</code> destroys the original, which <code>free</code>s its buffer. That is the profile you see, once per event.</p>
<p><strong>A real move.</strong> Keep the heap in a plain <code>std::vector&lt;Event&gt;</code> and use the heap algorithms with the same comparator:</p>
<pre><code>std::pop_heap(v.begin(), v.end(), cmp);  <span class="cm">// top goes to v.back(), rest re-heaped</span>
Event e = std::move(v.back());           <span class="cm">// non-const: steals the vector's buffer</span>
v.pop_back();</code></pre>
<p>Now the move constructor copies three pointers and nulls the source's, with no allocation. Avoid <code>const_cast</code> on <code>top()</code>: it relies on <code>pop()</code> never reading the moved-from fields, which the library doesn't promise.</p>`
      }
    ]
  }
},
{
  id: "stl-classes",
  region: "stl",
  title: "Classes and Ownership",
  sections: [{ id: "classes", label: "Classes and Structs" }, { id: "own", label: "Memory and Ownership" }],
  body: `
<h3 id="sec-classes">Classes and Structs</h3>
<p>A simulator component such as a cache has state that must stay consistent: the line array must match the set and way counts, and the hit and miss counters must only change on accesses. A class lets the compiler enforce that, by keeping the state private and changing it only through member functions. <code>struct</code> and <code>class</code> are the same thing to the compiler and produce identical layouts. They differ only in default access, public for <code>struct</code> and private for <code>class</code>. The convention follows from that default: <code>struct</code> for plain data that anyone may read and write (<code>CacheLine</code>), <code>class</code> when the type protects an invariant (<code>Cache</code>).</p>
<pre><code>class Cache {
public:
    explicit Cache(uint32_t sets, uint32_t ways)    <span class="cm">// explicit: no implicit conversions</span>
        : sets_(sets), ways_(ways),                  <span class="cm">// initializer list constructs directly</span>
          lines_(size_t(sets) * ways) {}
    ~Cache() = default;                              <span class="cm">// destructor: runs at end of scope</span>

    std::optional&lt;uint32_t&gt; lookup(uint64_t addr) const;  <span class="cm">// const: won't modify *this</span>
    uint64_t misses() const { return misses_; }           <span class="cm">// defined in class: implicitly inline</span>

    static inline uint32_t instances = 0;            <span class="cm">// one per program, not per object</span>

protected:                                           <span class="cm">// visible to derived classes only</span>
    uint32_t sets_, ways_;                           <span class="cm">// initialized in DECLARATION order</span>
    std::vector&lt;CacheLine&gt; lines_;
    mutable uint64_t misses_ = 0;                    <span class="cm">// writable even in const methods</span>
};</code></pre>
<p>Each annotation has a reason behind it:</p>
<ul>
<li><strong><code>explicit</code></strong> stops the constructor from being used as an implicit conversion, because otherwise <code>Cache c = {64, 12};</code>, or passing <code>{64, 12}</code> to a function taking a <code>Cache</code>, would silently build a 64-set cache from a brace list.</li>
<li><strong>The member initializer list</strong> constructs each member directly with its arguments, because assigning in the constructor body would first default-construct the member (an empty vector) and then assign to it, doing the work twice.</li>
<li><strong>A <code>const</code> member function</strong> receives its hidden <code>this</code> as <code>const Cache*</code>, so any write to a member through it fails to compile (<a href="#/cpp-objects/this">Member Functions Take a Hidden Pointer</a>). That is what lets callers holding a <code>const Cache&amp;</code> call <code>lookup</code>.</li>
<li><strong>A function defined in the class body</strong> is implicitly <code>inline</code>, because its definition ends up in every .cpp file that includes the header, and <code>inline</code> is what permits those identical copies under the one-definition rule. It also hands the optimizer the body at every call site.</li>
<li><strong><code>static inline</code></strong> makes one variable shared by all objects, and the C++17 <code>inline</code> lets the header define it, because the linker merges the copies from each .cpp into one.</li>
<li><strong><code>mutable</code></strong> exempts one member from the <code>const</code> on <code>this</code>, so a lookup that is logically read-only can still count statistics.</li>
</ul>
<p><strong>Members are initialized in the order they are declared</strong>, whatever order the initializer list uses. The reason is the destructor. There is one destructor, but there can be many constructors, each with its own initializer list in its own order. Members must be destroyed in the reverse of the order they were built, so that a member can depend on members built before it. For the single destructor to know that order, it has to be fixed by the class definition rather than by whichever constructor ran (<a href="#/cpp-ctor/life">Where Constructors and Destructors Run</a>). <code>-Wall</code> includes <code>-Wreorder</code>, which warns when the list's order differs from the declaration order, because an initializer that reads a later member would read it uninitialized.</p>
<pre><code>struct Component {
    virtual ~Component() = default;   <span class="cm">// needed: delete via Component* must run ~Core</span>
    virtual void tick() = 0;          <span class="cm">// pure virtual: Component is abstract</span>
};
struct Core : Component {
    void tick() override;             <span class="cm">// compile error if it doesn't override anything</span>
};
std::vector&lt;std::unique_ptr&lt;Component&gt;&gt; parts;
for (auto&amp; p : parts) p-&gt;tick();</code></pre>
<p>Virtual functions let one loop tick components of different types. Each object with virtual functions carries a hidden pointer (the vptr) to its class's table of function addresses (the vtable), and a call loads the vptr, loads the function's address from the table, and calls it indirectly (<a href="#/cpp-dispatch/vtable">how the call works</a>). That mechanism explains the three annotations above:</p>
<ul>
<li><strong>The virtual destructor</strong> is needed because <code>unique_ptr&lt;Component&gt;</code> deletes through a <code>Component*</code>. Without a vtable entry for the destructor, the compiler calls <code>~Component</code> directly, so <code>~Core</code> never runs, <code>Core</code>'s members leak, and the sized <code>operator delete</code> is told the wrong size. That is undefined behavior, and AddressSanitizer reports it as <code>new-delete-type-mismatch</code>.</li>
<li><strong><code>= 0</code></strong> leaves the vtable slot without a real function (GCC fills it with <code>__cxa_pure_virtual</code>, which aborts), so the compiler forbids creating a <code>Component</code> directly.</li>
<li><strong><code>override</code></strong> asks the compiler to check that the function really replaces a base-class virtual function, because a small signature mismatch (a missing <code>const</code>) would otherwise silently declare a new, unrelated function and the base version would keep running.</li>
</ul>
<p>The cost is two dependent loads and an indirect branch per call, and, more importantly, the compiler can't inline a call when it doesn't know the target, so constant propagation stops at the call (unless it can devirtualize, for example when the class is <code>final</code>). Use virtual functions for coarse components ticked once per cycle, where a few cycles per call are noise. For per-instruction dispatch, prefer <code>std::variant</code> with <code>std::visit</code>: the alternatives are a closed set known at compile time, so <code>visit</code> becomes a switch on the variant's index, and each case can inline (<a href="#/cpp-templates/variant">std::variant: A Tagged Union</a>).</p>
<pre><code>struct Event {
    uint64_t time; int kind;
    bool operator&lt;(const Event&amp; o) const { return time &lt; o.time; }   <span class="cm">// enables sort, set</span>
};
struct Key {
    uint64_t pc; uint32_t hist;
    auto operator&lt;=&gt;(const Key&amp;) const = default;   <span class="cm">// C++20: all six comparisons, memberwise</span>
};</code></pre>
<p>The ordered containers and algorithms (<code>std::sort</code>, <code>std::set</code>, <code>std::map</code>) compare elements with <code>&lt;</code> by default, so defining <code>operator&lt;</code> is what makes a type usable there. A defaulted <code>operator&lt;=&gt;</code> generates the comparison by comparing members in declaration order, lexicographically: <code>pc</code> first, then <code>hist</code> only when the <code>pc</code> values are equal. The compiler then derives <code>&lt;</code>, <code>&lt;=</code>, <code>&gt;</code> and <code>&gt;=</code> from it, and a defaulted <code>&lt;=&gt;</code> also declares a defaulted <code>==</code>, which gives <code>!=</code>. Because the order comes from the declarations, reordering a struct's members changes how it sorts.</p>
<p class="drill-link"><a href="#/r/cppd/cls">Practice in the drill: Classes and Structs →</a></p>
<h3 id="sec-own">Memory and Ownership</h3>
<p>In C, every <code>malloc</code> needs a <code>free</code> on every path out of the function, and an early return or an error path that forgets one leaks. C++ ties the release to a scope instead, a rule called <strong>RAII</strong> (resource acquisition is initialization): an object acquires the resource in its constructor, and its destructor releases it. The compiler calls the destructor at every exit from the scope, including <code>return</code>, <code>break</code> and a thrown exception, which the unwinder handles with cleanup code it generates (<a href="#/cpp-lifetime/unwind">the destructor on every exit path</a>). So you almost never write <code>new</code> or <code>delete</code>: a vector frees its buffer, a <code>unique_ptr</code> deletes its object, and the code that would have leaked can't. Why a vector needs a destructor, and what follows from that for copying and moving, is derived on <a href="#/cpp-lifetime">Object Lifetime and RAII</a>.</p>
<pre><code>auto l1 = std::make_unique&lt;Cache&gt;(64, 12);    <span class="cm">// sole owner, freed at end of scope</span>
auto l2 = std::move(l1);                      <span class="cm">// ownership moves; l1 is now nullptr</span>
auto mem = std::make_shared&lt;Memory&gt;();        <span class="cm">// ref-counted, the atomic count costs more</span>

void replay(std::span&lt;const uint64_t&gt; addrs); <span class="cm">// view of vector/array/C array: ptr + length</span>
void bump(std::string_view name);             <span class="cm">// view of a string, no allocation</span>

rob.emplace_back(seq, pc);                    <span class="cm">// construct in place from constructor args</span></code></pre>
<p><strong><code>unique_ptr</code> versus <code>shared_ptr</code>.</strong> A <code>unique_ptr</code> is one 8 B pointer whose destructor calls <code>delete</code>, so it costs nothing over a raw pointer. It can't be copied, since two owners would delete twice, but it can be moved, which copies the pointer and nulls the source. That is why <code>l1</code> is null after the move. A <code>shared_ptr</code> is two pointers (16 B), one to the object and one to a control block holding the strong and weak counts, and every copy increments a count and every destruction decrements it. <code>make_shared</code> puts the control block and the object in one allocation (<a href="#/cpp-smart/make-shared">one allocation, not two</a>). The counts are what costs more: once a program has started a second thread, libstdc++ updates them with <code>lock</code>-prefixed instructions. Before that, it checks glibc's <code>__libc_single_threaded</code> flag and uses plain adds, so a single-threaded microbenchmark understates the cost (<a href="#/cpp-smart/counts">what the counts cost</a>).</p>
<p><strong>Views.</strong> <code>std::span</code> and <code>std::string_view</code> are a pointer and a length (16 B each in libstdc++), so passing one copies two registers and never allocates, and one function accepts a vector, an array or a C array alike. They don't own anything, so a view must not outlive the container it points into, for the same reason a pointer must not.</p>
<p><strong><code>emplace_back</code></strong> <a href="#/cpp-copies/forward">forwards its arguments</a> to a constructor that runs directly in the vector's buffer (placement new at the finish pointer), so no temporary is built and then moved in. For a type whose move is cheap the difference is small, and it matters most for types that are expensive or impossible to move.</p>
<p><strong>Passing arguments.</strong> Pass big objects as <code>const T&amp;</code>, and pass small trivially copyable ones (<code>uint64_t</code>, a 16-byte struct) by value. The reason is the System V x86-64 calling convention: a trivially copyable struct of up to 16 B travels in up to two registers, so passing by value costs nothing and the callee doesn't have to load through a pointer. A bigger struct is passed in memory, which means the caller copies it onto the stack for every call, and a type with a non-trivial copy constructor or destructor is always passed through a hidden pointer to a temporary copy. A <code>const&amp;</code> passes one pointer in a register regardless of size.</p>
<p><strong><code>std::move</code> moves nothing.</strong> It is a cast to an rvalue reference, and the cast only changes which overload is chosen: the move constructor, which steals the source's resources, instead of the copy constructor. On a <code>const</code> object the cast yields <code>const T&amp;&amp;</code>, which can't bind to the move constructor's <code>T&amp;&amp;</code>, so you silently get a copy. <a href="#/cpp-copies/moves">What a Move Copies</a> shows the generated code.</p>
<p><strong>Mark move constructors <code>noexcept</code>.</strong> When a vector reallocates, it promises that a throwing element constructor leaves the old buffer intact (the strong exception guarantee). Copying keeps that promise, since the old elements are untouched until every copy succeeds. Moving doesn't, because a move that throws halfway leaves some old elements already gutted. So libstdc++ moves elements only when the move constructor is <code>noexcept</code> (it uses <code>std::move_if_noexcept</code>), and otherwise copies them, which for elements owning heap memory means an allocation and a copy per element (<a href="#/cpp-lifetime/move">move operations</a>).</p>
<p><strong>Rule of zero and rule of five.</strong> Hold resources in members that already manage themselves (<code>vector</code>, <code>unique_ptr</code>) and write no special members: the compiler-generated destructor, copy and move operations then call the members' own, which are already correct, and the generated moves are <code>noexcept</code> when every member's are. If you do write a destructor, the class manages a resource by hand, and the compiler-generated copy would copy the raw handle, so two objects would free the same resource. That is why you then also write the copy constructor, copy assignment, move constructor and move assignment, or delete the ones that make no sense. The full derivation is on <a href="#/cpp-lifetime/rules">Rules of Three, Five and Zero</a>.</p>
<p><strong>A pointer into a vector dangles after reallocation</strong>, because growth moves the elements to a new buffer and frees the old one. Use indices, which survive the move and double as ROB IDs, or <code>reserve</code> the hardware capacity up front so the buffer never moves.</p>
<p class="drill-link"><a href="#/r/cppd/own">Practice in the drill: Memory and Ownership →</a></p>
<p class="refs">References: Lippman, Inside the C++ Object Model (vptr, constructor and destructor order) · System V AMD64 ABI (parameter passing) · libstdc++ 15 headers (<code>bits/shared_ptr_base.h</code>, <code>ext/atomicity.h</code>, <code>bits/stl_vector.h</code>, <code>bits/move.h</code>) · glibc 2.43 (<code>__libc_single_threaded</code>) · GCC 15.2 (<code>-std=c++20 -O2 -Wall -Wextra</code>, <code>-fsanitize=address,undefined</code>), checked in WSL Ubuntu</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Zen 4's 72-entry L1 DTLB has this class. What size does <code>entries_</code> get, and how do you fix it?</p><pre><code>class Tlb {
    std::vector&lt;TlbEntry&gt; entries_;
    uint32_t n_;
public:
    explicit Tlb(uint32_t n) : n_(n), entries_(n_) {}
};</code></pre>`,
        a: `<ol class="steps">
<li><strong>Construction order.</strong> Members are built in declaration order, not initializer-list order, because the single destructor must destroy them in the reverse of a fixed order. <code>entries_</code> is declared first, so it is constructed first, before <code>n_(n)</code> runs.</li>
<li><strong>What <code>entries_</code> reads.</strong> At that point <code>n_</code> holds whatever bytes were in the object's memory, so <code>entries_(n_)</code> reads an indeterminate value. That is undefined behavior. In practice the vector gets some garbage count of entries, which is often 0 for a freshly zeroed page, or a huge value that makes the allocation throw <code>std::bad_alloc</code> (a garbage value near 4 billion asks for 4 billion entries). It is almost never 72.</li>
<li><strong>What the compiler says.</strong> g++ 15 with <code>-Wall</code> prints <code>'Tlb::n_' will be initialized after ... [-Wreorder]</code> and <code>member 'Tlb::n_' is used uninitialized [-Wuninitialized]</code> on this constructor.</li>
<li><strong>Fix.</strong> Build from the parameter, <code>entries_(n)</code>, or declare <code>n_</code> first. Better, drop <code>n_</code> and use <code>entries_.size()</code>, so there is one source of truth for the 72 entries and the two can never disagree.</li>
</ol>`
      },
      {
        q: `<p>A memory request is passed by value to every cache level's <code>access(MemReq r)</code>. Find <code>sizeof(MemReq)</code> before and after adding a <code>uint64_t time</code> field at the end, and say how each version reaches the callee on x86-64 Linux.</p><p>Given:</p><ul><li><code>struct MemReq { uint64_t addr; uint32_t size; uint16_t core; uint8_t type; };</code></li><li>Each member is aligned to its own size, and a struct's size rounds up to a multiple of its largest member's alignment.</li><li>System V AMD64 ABI: a trivially copyable struct of at most 16 B is passed in up to two integer registers, and a larger one is passed in memory, copied by the caller onto the stack.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Offsets before.</strong> <code>addr</code> at 0 B (8 B), <code>size</code> at 8 B (4 B), <code>core</code> at 12 B (2 B), <code>type</code> at 14 B (1 B). The members end at 15 B.</li>
<li><strong>Size before.</strong> The largest alignment is 8 B, so the size rounds up from 15 B to the next multiple of 8 B.<div class="math chain"><span>\\(\\displaystyle \\text{sizeof} = \\left\\lceil \\frac{15\\ \\text{B}}{8\\ \\text{B}} \\right\\rceil \\times 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{16}\\ \\textbf{B} \\)</span></div></li>
<li><strong>How it is passed.</strong> 16 B is at most 16 B, so the struct travels in <code>rdi</code> (bytes 0 to 7, <code>addr</code>) and <code>rsi</code> (bytes 8 to 15, <code>size</code>, <code>core</code> and <code>type</code>). The callee extracts fields with shifts. g++ 15 -O2 compiles <code>return r.addr + r.core;</code> to <code>shr rsi, 32</code>, <code>movzx eax, si</code>, <code>add rax, rdi</code>: no memory access at all.</li>
<li><strong>Size after.</strong> <code>time</code> needs 8 B alignment, so it goes at 16 B and the members end at 24 B, already a multiple of 8 B.<div class="math chain"><span>\\(\\displaystyle \\text{sizeof} = 16\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{24}\\ \\textbf{B} \\)</span></div></li>
<li><strong>How it is passed now.</strong> 24 B is over 16 B, so the caller copies all 24 B onto its stack before every call, and the callee reads fields from memory (<code>movzx eax, WORD PTR 20[rsp]</code>, <code>add rax, QWORD PTR 8[rsp]</code>). Passed through every cache level, that is a 24 B copy per level per request. Switch the signature to <code>const MemReq&amp;</code>, which passes one pointer in <code>rdi</code>, or keep the hot fields within 16 B.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A simulator stores the ROB as <code>std::vector&lt;Inst&gt;</code>, and <code>Inst</code> holds a <code>std::vector&lt;uint16_t&gt;</code> of source registers. Profiling shows that when the vector grows past capacity, it spends its time in <code>malloc</code> and <code>memcpy</code> rather than moving pointers. <code>Inst</code> has a user-written move constructor. What is the likely cause, and what are two fixes?</p><div class="given"><p>Given:</p><ul><li>The modeled core is Zen 5, with a 448-entry ROB.</li><li>The modeled ISA has a known maximum number of register sources per µop, N.</li></ul></div>`,
        a: `<p><strong>Cause.</strong> The user-written move constructor is not <code>noexcept</code>. On reallocation, <code>vector</code> keeps the strong exception guarantee: if constructing an element in the new buffer throws, the old buffer must still be intact. A copy leaves the source untouched, so copying is always safe. A move that throws partway would leave some old elements already emptied, so libstdc++ moves only when the move constructor is declared <code>noexcept</code> (through <code>std::move_if_noexcept</code>). Here it isn't, so every <code>Inst</code> is copied, and each copy deep-copies its source-register vector: one <code>malloc</code> and one <code>memcpy</code> per element, followed by a <code>free</code> of the old one. That is exactly the profile.</p>
<p><strong>Fix 1.</strong> Mark the move constructor and move assignment <code>noexcept</code>, which is true for them, since stealing three pointers can't throw. Even better, follow the rule of zero: delete the hand-written ones. The compiler-generated moves move each member and are <code>noexcept</code> automatically when every member's move is, which holds for <code>std::vector</code>.</p>
<p><strong>Fix 2.</strong> <code>reserve(448)</code> up front, the modeled ROB size, so the vector never reallocates at all and pointers into it stay valid. Replacing the inner vector with a <code>std::array&lt;uint16_t, N&gt;</code> plus a count, together with deleting the hand-written move constructor (fix 1), also removes the per-instruction allocation and makes <code>Inst</code> trivially copyable, so a reallocation becomes one <code>memmove</code>.</p>`
      },
      {
        q: `<p>A multi-threaded simulator passes a <code>std::shared_ptr&lt;Packet&gt;</code> by value through each of 5 pipeline stages. <code>perf</code> shows time in <code>lock</code>-prefixed adds inside the stage functions, but the single-threaded unit test of the same stages shows none. Explain both observations and fix it.</p><p>Given:</p><ul><li>The library is libstdc++ 15 on glibc 2.43.</li><li>Stages run on different threads, and a packet moves from one stage's thread to the next.</li></ul>`,
        a: `<p><strong>Where the adds come from.</strong> Each by-value pass copies the <code>shared_ptr</code>, which increments the strong count in the control block, and destroying the copy when the stage returns decrements it. That is 2 count updates per stage, 10 per packet. A <code>shared_ptr</code> isn't trivially copyable, so it is also passed through a hidden pointer to a stack copy, not in registers.</p>
<p><strong>Why the unit test shows none.</strong> libstdc++ checks glibc's <code>__libc_single_threaded</code> flag before each count update. g++ 15 -O2 compiles the copy into <code>cmp BYTE PTR __libc_single_threaded[rip], 0</code>, then a plain <code>add DWORD PTR 8[rax], 1</code> if the flag is set, or a branch to a <code>lock</code>-prefixed add if it is clear. glibc clears the flag when the program creates its first thread. The unit test never creates one, so it takes the cheap path, while the simulator takes the locked path every time.</p>
<p><strong>Why it hurts more than the instruction.</strong> A locked add is a full barrier, and because stages run on different threads, the control block's cache line moves between cores on nearly every update, adding a cross-core transfer to each one.</p>
<p><strong>Fix.</strong> A stage that only uses the packet should take <code>const Packet&amp;</code> (or <code>const std::shared_ptr&lt;Packet&gt;&amp;</code> if it may keep a copy), which touches no count. Better, give each packet one owner at a time with <code>std::unique_ptr&lt;Packet&gt;</code> moved from stage to stage, since moving a <code>unique_ptr</code> copies one pointer and has no count at all.</p>`
      },
      {
        q: `<p>This compiles without warnings under <code>-Wall -Wextra</code>. What happens when <code>p</code> goes out of scope, and what does AddressSanitizer report?</p><pre><code>struct Component { ~Component() = default; virtual void tick() = 0; };
struct Core : Component {
    std::vector&lt;uint64_t&gt; regs = std::vector&lt;uint64_t&gt;(32);
    void tick() override {}
};
std::unique_ptr&lt;Component&gt; p = std::make_unique&lt;Core&gt;();</code></pre><p>Given:</p><ul><li>x86-64, libstdc++ 15, and a vptr of 8 B.</li><li><code>sizeof(std::vector&lt;uint64_t&gt;)</code> is 24 B, so <code>sizeof(Core)</code> is 32 B and <code>sizeof(Component)</code> is 8 B.</li></ul>`,
        a: `<p><strong>What the destructor call compiles to.</strong> <code>unique_ptr&lt;Component&gt;</code>'s deleter runs <code>delete ptr</code> on a <code>Component*</code>. <code>~Component</code> is not virtual, so it has no vtable slot, and the compiler calls <code>Component::~Component</code> directly rather than through the vptr. <code>Core::~Core</code> never runs.</p>
<p><strong>Consequences.</strong> <code>regs</code> is never destroyed, so its 32 × 8 B = 256 B buffer leaks. Then the sized <code>operator delete(void*, size_t)</code> is called with <code>sizeof(Component)</code> = 8 B for a block that was allocated as 32 B. The standard calls deleting a derived object through a base without a virtual destructor undefined behavior, and the size mismatch is how it can corrupt an allocator that trusts the size.</p>
<p><strong>What ASan says.</strong> <code>new-delete-type-mismatch</code>: "size of the allocated type: 32 bytes, size of the deallocated type: 8 bytes", and the process stops there, because ASan errors are fatal by default. The 256 B leak of <code>regs</code> is real, but LeakSanitizer only gets to report it if you run with <code>ASAN_OPTIONS=new_delete_type_mismatch=0</code>.</p>
<p><strong>Why no warning.</strong> The <code>delete</code> happens inside <code>std::default_delete</code>, in a system header, where GCC suppresses <code>-Wdelete-non-virtual-dtor</code>. Writing <code>delete</code> on a <code>Component*</code> yourself would warn.</p>
<p><strong>Fix.</strong> <code>virtual ~Component() = default;</code>. The destructor then gets a vtable slot, <code>delete</code> calls through it to <code>Core</code>'s deleting destructor, which destroys <code>regs</code> and frees the full 32 B.</p>`
      }
    ]
  }
},
{
  id: "stl-templates",
  region: "stl",
  title: "Templates, Lambdas, and Performance",
  sections: [{ id: "tmpl", label: "Templates and Lambdas" }, { id: "perf", label: "Performance and Layout" }],
  body: `
<h3 id="sec-tmpl">Templates and Lambdas</h3>
<p>C passes behavior as a function pointer plus a <code>void*</code> context, as <code>qsort</code> does, and pays for it: the callee calls through the pointer for every comparison and can never inline it. C++ lambdas and templates fix that by giving each piece of behavior its own type, so the compiler generates a specialized copy of the calling code in which the call is direct and can be inlined. A lambda is a compiler-generated struct whose data members are the captured variables and whose <code>operator()</code> is the body (<a href="#/cpp-templates/lambdas">Lambdas Are Structs</a>). The capture list decides what those members are.</p>
<pre><code>auto twice = [](int x) { return x * 2; };
<span class="cm">//           [capture] (params) { body }</span>

<span class="cm">// [&amp;]      capture what's used, by reference (fast, but must not outlive them)</span>
<span class="cm">// [=]      by value; inside a member function, this is still captured as a pointer</span>
<span class="cm">// [&amp;hits]  only hits, by reference</span>
auto bump = [x]() mutable { return ++x; };   <span class="cm">// changes the lambda's own copy, not the outer x</span>

std::sort(ev.begin(), ev.end(),
          [](const Event&amp; a, const Event&amp; b) { return a.time &lt; b.time; });
auto loads = std::count_if(rob.begin(), rob.end(),
                           [](const Inst&amp; i) { return i.is_load; });

auto later = [](const Event&amp; a, const Event&amp; b) { return a.time &gt; b.time; };
std::priority_queue&lt;Event, std::vector&lt;Event&gt;, decltype(later)&gt; events(later);</code></pre>
<p>Each capture form follows from the struct picture. <code>[&amp;]</code> stores a pointer to each used variable, so the lambda is small and sees later changes, but it dangles if it outlives those variables, for example when stored in a callback that runs after the function returns. <code>[=]</code> stores copies. Inside a member function, though, members are reached through <code>this</code>, so <code>[=]</code> copies the <code>this</code> pointer, not the members, and the lambda dangles if the object dies. C++20 deprecates that implicit capture, and g++ 15 warns <code>implicit capture of 'this' via '[=]' is deprecated</code>: write <code>[this]</code> or <code>[*this]</code> (a copy of the whole object) to say which you mean. The generated <code>operator()</code> is <code>const</code> by default, so the body can't change its own copies, and <code>mutable</code> removes that <code>const</code>, which is why <code>++x</code> changes the lambda's member and never the outer <code>x</code>.</p>
<p>Every lambda expression has its own unique type, so <code>std::sort</code> is instantiated separately for that comparator, and inside that copy the comparison is a direct call to a known function, which GCC inlines into a single compare. For <code>priority_queue</code>, <code>decltype(later)</code> names the lambda's type as the comparator. A heap comparator answers "does a have lower priority than b?", and the element nothing outranks goes on top, so <code>a.time &gt; b.time</code> makes the earliest time the top.</p>
<pre><code>template &lt;typename T, size_t N&gt;              <span class="cm">// N: non-type parameter, fixed at compile time</span>
class RingBuffer { std::array&lt;T, N&gt; buf_; /* ... */ };

template &lt;std::unsigned_integral T&gt;          <span class="cm">// C++20 concept: readable errors</span>
T log2i(T x) { return std::bit_width(x) - 1; }

template &lt;typename T&gt;
void store(T v) {
    if constexpr (sizeof(T) == 8) { /* ... */ }   <span class="cm">// the other branch isn't instantiated</span>
}

std::visit([](auto&amp; op) { op.execute(); }, insts[i]);   <span class="cm">// generic lambda: one copy per type</span>
std::function&lt;void(uint64_t)&gt; on_fill;   <span class="cm">// type-erased: flexible, may allocate, blocks inlining</span></code></pre>
<p>A template is a recipe the compiler stamps out once per distinct set of arguments (<a href="#/cpp-templates/templates">Templates: One Copy per Type</a>). Each line above uses that:</p>
<ul>
<li><strong>A non-type parameter</strong> such as <code>N</code> becomes a constant inside the generated code, so <code>% N</code> with N = 512 compiles to an AND and loops over N can unroll.</li>
<li><strong>A concept</strong> such as <code>std::unsigned_integral</code> is checked before the body is instantiated, so a wrong argument gives one line saying the constraint failed, instead of an error deep inside the body. Here it matters because <code>bit_width</code> itself only accepts unsigned types.</li>
<li><strong><code>if constexpr</code></strong> discards the untaken branch during instantiation, so that branch may contain code that wouldn't even compile for this <code>T</code>.</li>
<li><strong>A generic lambda</strong> (<code>auto&amp;</code> parameter) is a struct with a templated <code>operator()</code>, so <code>std::visit</code> instantiates one copy per alternative and each call to <code>execute</code> is direct.</li>
<li><strong><code>std::function</code></strong> erases the type: it stores any callable behind a function pointer, so every call is an indirect call that can't be inlined (<a href="#/cpp-templates/function">std::function: Type Erasure</a>). In libstdc++ 15 it is 32 B with 16 B of inline storage, and it keeps a callable inline only if the callable fits in those 16 B and is trivially copyable. Anything bigger is allocated on the heap each time it is assigned.</li>
</ul>
<p><strong>Template definitions live in headers.</strong> The compiler generates a template's code at the point of use, for the arguments used there, and it needs the body to do it. If <code>sim.cpp</code> sees only a declaration, it emits a call to the mangled name of the instantiation it wants, and no .cpp file ever generated that instantiation, so linking fails with an undefined reference.</p>
<p><strong><code>RingBuffer&lt;RobEntry, 512&gt;</code> and <code>RingBuffer&lt;RobEntry, 320&gt;</code> are different types</strong>, because template arguments are part of the type. Each gets its own copy of every member function, which is what lets each fold its own constant, and also why many instantiations grow the binary.</p>
<p><strong>In hot paths, take callbacks as a template parameter</strong> (<code>template &lt;typename F&gt; void each(F f)</code>) so they inline, for the same reason a lambda comparator inlines into <code>std::sort</code>. That is also why <code>std::sort</code> with a lambda beats C's <code>qsort</code>: <code>qsort</code> is compiled once inside libc and calls its comparator through a pointer for every comparison, while <code>std::sort</code> is compiled for your comparator.</p>
<p class="drill-link"><a href="#/r/cppd/tmpl">Practice in the drill: Templates and Lambdas →</a></p>
<h3 id="sec-perf">Performance and Layout</h3>
<p>A model's speed comes down to how many host cache lines each simulated cycle touches and how many calls the compiler could inline. Each rule below is one of those two effects. <a href="#/cpp-cost">What Each Feature Costs</a> puts cycle counts on them.</p>
<p><strong>Prefer vector over list for scans.</strong> A vector's elements are contiguous, so a scan reads consecutive cache lines, and the host's prefetcher sees the stride and fetches ahead. Each list node is a separate allocation, and the address of the next node is only known after the current one is loaded, so a scan is a chain of dependent loads that the prefetcher can't predict, with a possible cache miss per node.</p>
<p><strong>Use a struct of arrays when a per-cycle loop reads one field across many entries.</strong> With an array of structs, reading one field drags every other field of each entry into the cache, because the cache moves whole 64 B lines. Storing that field in its own array packs only what the loop needs: 4,096 valid bits take 4,096 / 8 = 512 B, eight cache lines, while 4,096 structs of 32 B take 131,072 B (128 KiB), 2,048 lines, for the same bits.</p>
<p><strong>Order members largest to smallest to cut padding.</strong> Each member must sit at an offset that is a multiple of its own alignment, so the compiler inserts padding before a member that would otherwise be misaligned. The struct's size is also rounded up to a multiple of its strictest member's alignment, so that every element of an array of the struct stays aligned. So <code>{char, uint64_t, char}</code> is 24 B (1 B, 7 B of padding, 8 B, 1 B, 7 B of tail padding), but <code>{uint64_t, char, char}</code> is 16 B (8 B, 1 B, 1 B, 6 B of tail padding). Sorting by size puts the small members together where they share the padding.</p>
<p><strong>Guard hot structs</strong> with <code>static_assert(sizeof(RobEntry) &lt;= 32);</code>. Adding one field can push a struct over a power of two and cost a whole extra cache line per entry, and nothing else would tell you. The assert turns that into a compile error.</p>
<p><strong>Keep per-thread counters on separate lines to avoid false sharing.</strong> Cache coherence works on whole lines: when one core writes a line, every other core's copy is invalidated. Two threads incrementing separate counters that share a line therefore take turns stealing it, and each increment waits for a cross-core transfer. <code>struct alignas(64) Counter { uint64_t v; };</code> raises the alignment and the size to 64 B, so each counter owns its own line (<a href="#/cpp-cost/false-sharing">False Sharing</a>). libstdc++ 15 defines <code>std::hardware_destructive_interference_size</code> as 64 on x86-64 for this purpose.</p>
<p><strong><code>unordered_map</code> is node-based.</strong> libstdc++'s hash table is an array of bucket pointers into a linked list of nodes, one heap allocation per element. A bucket slot points at the node <em>before</em> the bucket's first node (so that node can be unlinked in O(1)), so <code>find</code> loads the bucket slot, then that previous node's next pointer, then the node: three dependent loads, usually two or three cache misses (<a href="#/cpp-nodes/hash">unordered_map: Buckets and One List</a>). Prefer direct-indexed arrays for dense keys, or an open-addressing map such as <code>absl::flat_hash_map</code> or <code>boost::unordered_flat_map</code>, which store elements in the table itself and probe neighboring slots in the same cache line.</p>
<p><strong>Inlining unlocks constant propagation.</strong> Once a function's body is pasted into its caller, the compiler sees the caller's constants inside it, so a <code>% ways</code> with a known <code>ways</code> becomes a mask and a loop over a known count can unroll. The compiler can only inline a body it can see, and that gives three ways to get it:</p>
<ul>
<li>Define the function in the class body, which makes it implicitly <code>inline</code> and puts the body in every file that includes the header.</li>
<li>Build with <code>-flto</code>, because link-time optimization keeps GCC's intermediate code in the object files, so it can inline across .cpp files at link time.</li>
<li>Mark it <code>[[gnu::always_inline]]</code>, which overrides GCC's size heuristics, so profile first: forcing large functions inline can grow hot loops past the host's µop cache.</li>
</ul>
<p><strong><code>[[likely]]</code> and <code>[[unlikely]]</code></strong> (C++20) tell GCC which way a branch usually goes, so it lays out the likely path as straight-line fall-through code and moves the cold path out of line, which keeps the hot loop dense in the instruction cache.</p>
<p><strong>Cache lines are 64 B on x86 and 128 B on Apple M-series</strong> (the line size macOS reports in <code>hw.cachelinesize</code>), so alignment and padding sizes chosen for false sharing must match the host.</p>
<div class="tbl"><table>
<thead><tr><th>What you want</th><th>Flags</th><th>Why they do it</th></tr></thead>
<tbody>
<tr><td>Fast build you can still profile</td><td><code>-O2 -g -fno-omit-frame-pointer</code></td><td><code>-g</code> adds debug info without changing the code, and keeping the frame pointer lets <code>perf</code> walk call stacks cheaply.</td></tr>
<tr><td>Inline across .cpp files</td><td><code>-flto</code></td><td>The optimizer runs again at link time over the whole program.</td></tr>
<tr><td>Catch memory and UB bugs</td><td><code>-fsanitize=address,undefined -g</code></td><td>The compiler instruments every load and store with a shadow-memory check, and arithmetic with overflow checks.</td></tr>
<tr><td>Checked <code>[]</code> and iterators (libstdc++)</td><td><code>-D_GLIBCXX_ASSERTIONS</code>, <code>-D_GLIBCXX_DEBUG</code></td><td>The first enables cheap bounds checks in the headers, and the second swaps in debug containers whose iterators detect invalidation (it changes the ABI, so build everything with it).</td></tr>
<tr><td>Warnings worth having</td><td><code>-Wall -Wextra -Wconversion</code></td><td><code>-Wconversion</code> flags implicit narrowing, such as an <code>int</code> stored into a <code>uint8_t</code> counter.</td></tr>
<tr><td>Find the hot spots</td><td><code>perf record -g ./sim</code>, then <code>perf report</code></td><td><code>perf</code> samples the instruction pointer on hardware counter overflow, and <code>-g</code> records the call stack at each sample.</td></tr>
</tbody>
</table></div>
<p class="drill-link"><a href="#/r/cppd/perf">Practice in the drill: Performance and Layout →</a></p>
<p class="refs">References: Vandevoorde, Josuttis and Gregor, C++ Templates: The Complete Guide (2nd ed.) (instantiation, the inclusion model) · Agner Fog, Optimizing Software in C++ (inlining, data layout) · libstdc++ 15 headers (<code>bits/std_function.h</code>, <code>bit</code>, <code>new</code>) · GCC 15.2 (<code>-std=c++20 -O2 -Wall -Wextra</code>), checked in WSL Ubuntu</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Golden Cove's 97-entry scheduler uses this entry on x86-64. Find its size, reorder it, and compare how many 64 B host cache lines the per-cycle wakeup scan touches with an array of structs versus a separate bit mask of valid entries.</p><pre><code>struct IqEntry { bool valid; uint64_t seq; uint16_t dst; bool ready; uint32_t pc_lo; };</code></pre><div class="given"><p>Given:</p><ul><li>Each member is aligned to its own size, and the arrays start on a 64 B boundary.</li><li>The wakeup scan reads every entry once per simulated cycle.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Offsets as declared.</strong> <code>valid</code> at 0 B, then 7 B of padding so <code>seq</code> can start at a multiple of 8 B, at 8 B. <code>dst</code> at 16 B, <code>ready</code> at 18 B, then 1 B of padding so <code>pc_lo</code> starts at a multiple of 4 B, at 20 B. The members end at 24 B, already a multiple of the 8 B alignment, so <code>sizeof</code> is <strong>24 B</strong>.</li>
<li><strong>Reordered largest to smallest</strong> (<code>seq</code>, <code>pc_lo</code>, <code>dst</code>, <code>valid</code>, <code>ready</code>). Every member now lands on its alignment with no gaps.<div class="math chain"><span>\\(\\displaystyle \\text{sizeof} = 8\\ \\text{B} + 4\\ \\text{B} + 2\\ \\text{B} + 1\\ \\text{B} + 1\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{16}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Array of 24 B structs.</strong><div class="math chain"><span>\\(\\displaystyle L_{24} = \\left\\lceil \\frac{97\\ \\text{entries} \\times 24\\ \\text{B/entry}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\left\\lceil \\frac{2{,}328\\ \\text{B}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\lceil 36.375 \\rceil = \\mathbf{37}\\ \\textbf{lines} \\)</span></div></li>
<li><strong>Array of 16 B structs.</strong><div class="math chain"><span>\\(\\displaystyle L_{16} = \\left\\lceil \\frac{97\\ \\text{entries} \\times 16\\ \\text{B/entry}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\left\\lceil \\frac{1{,}552\\ \\text{B}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\lceil 24.25 \\rceil = \\mathbf{25}\\ \\textbf{lines} \\)</span></div></li>
<li><strong>Bit mask.</strong> 97 valid bits need 2 <code>uint64_t</code> words, 16 B, which is <strong>1 line</strong>. The scan becomes <code>countr_zero</code> on 2 words instead of 97 loads and compares, and the full entries are read only for the few entries that wake up.</li>
</ol>`
      },
      {
        q: `<p>A multi-threaded simulator runs one simulated core per host thread on a 16-core Ryzen 9 7950X, and each thread increments its own counter in <code>uint64_t retired[16]</code>. How many threads write each cache line, and what does switching to <code>struct alignas(64) Counter { uint64_t v; }; Counter retired[16];</code> cost in memory?</p><p>Given:</p><ul><li>The host's cache lines are 64 B, and the array starts on a 64 B boundary.</li><li><code>uint64_t</code> is 8 B, and <code>alignas(64)</code> rounds a type's size up to a multiple of 64 B.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Packed array size.</strong><div class="math chain"><span>\\(\\displaystyle S = 16\\ \\text{counters} \\times \\frac{8\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = 128\\ \\text{B} = 2\\ \\text{lines} \\)</span></div></li>
<li><strong>Writers per line.</strong> Each line holds 64 B / 8 B = 8 counters, so <strong>8 threads</strong> write each line. Every increment invalidates the line in the other 7 cores' caches, so each increment typically waits for the line to come from another core instead of hitting in its own L1.</li>
<li><strong>Padded size.</strong> <code>alignas(64)</code> makes <code>sizeof(Counter)</code> 64 B, 8 B of data and 56 B of padding, so each counter starts on its own line.<div class="math chain"><span>\\(\\displaystyle S' = 16\\ \\text{counters} \\times \\frac{64\\ \\text{B}}{1\\ \\text{counter}} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}024}\\ \\textbf{B} = 16\\ \\text{lines} \\)</span></div></li>
<li><strong>Trade.</strong> The array grows by 1,024 B − 128 B = 896 B, 8 times larger, and now <strong>1 thread</strong> writes each line, so every increment hits in that core's own L1. 896 B is nothing next to the model's state, so the padding is always worth it for counters written every cycle.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A discrete-event model uses this event queue. Which event comes out first, and is there a cost to switching the comparator to a <code>std::function&lt;bool(const Event&amp;, const Event&amp;)&gt;</code> so it can be configured at runtime?</p><pre><code>auto cmp = [](const Event&amp; a, const Event&amp; b) { return a.time &lt; b.time; };
std::priority_queue&lt;Event, std::vector&lt;Event&gt;, decltype(cmp)&gt; q(cmp);</code></pre><div class="given"><p>Given:</p><ul><li>About 10,000 events are pending at any time.</li><li>A heap push compares about once per level, and a pop about twice per level.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Which event is on top.</strong> The comparator answers "does a have lower priority than b?", and the element that nothing outranks goes on top. With <code>&lt;</code>, a later time means higher priority, so <code>top()</code> is the event furthest in the future, and the simulation runs backwards in time. Use <code>a.time &gt; b.time</code>. For equal times, add a tie-breaker such as a sequence number: the heap doesn't preserve insertion order, so ties come out in an order that depends on the library's heap code, and runs aren't reproducible across library versions.</li>
<li><strong>What the lambda costs now.</strong> The lambda has its own type, so the queue's heap code is instantiated for that type and each comparison inlines to one compare of two <code>uint64_t</code> values.</li>
<li><strong>What <code>std::function</code> costs.</strong> It erases the type and calls the comparator through a function pointer, so every comparison becomes an indirect call that can't be inlined. The heap has about log<sub>2</sub> of the pending count levels.<div class="math chain"><span>\\(\\displaystyle h = \\log_2(10{,}000\\ \\text{events}) \\)</span><span>\\(\\displaystyle \\approx 13.3\\ \\text{levels} \\)</span></div>A push compares about once per level and a pop about twice.<div class="math chain"><span>\\(\\displaystyle c_{\\text{push}} = \\frac{1\\ \\text{compare}}{1\\ \\text{level}} \\times \\log_2(10{,}000)\\ \\text{levels} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{13}\\ \\textbf{compares} \\)</span></div><div class="math chain"><span>\\(\\displaystyle c_{\\text{pop}} = \\frac{2\\ \\text{compares}}{1\\ \\text{level}} \\times \\log_2(10{,}000)\\ \\text{levels} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{27}\\ \\textbf{compares} \\)</span></div>Each of those compares is now an indirect call, on the simulator's hottest path, where each was one inlined compare before.</li>
<li><strong>Runtime choice without that cost.</strong> Make the event loop a template on the comparator and pick the instantiation once at startup, so the choice costs one branch per run, or branch on a config flag inside one inlined comparator, where the branch is perfectly predicted because the flag never changes.</li>
</ol>`
      },
      {
        q: `<p>A cache model stores an <code>on_fill</code> callback as <code>std::function&lt;void(uint64_t)&gt;</code> and reassigns it on every miss with <code>on_fill = [&amp;stats, &amp;mshr, &amp;trace](uint64_t a) { ... };</code>. A heap profile shows one allocation per miss. Where does it come from, and how do you remove it?</p><p>Given:</p><ul><li>libstdc++ 15: <code>std::function</code> is 32 B with 16 B of inline storage, and it stores a callable inline only if the callable is at most 16 B and trivially copyable.</li><li>A pointer is 8 B, and each by-reference capture is stored as a pointer.</li><li>The run takes 50 million misses.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Size of the lambda.</strong> The lambda is a struct with one pointer member per by-reference capture.<div class="math chain"><span>\\(\\displaystyle S = 3\\ \\text{captures} \\times \\frac{8\\ \\text{B}}{1\\ \\text{capture}} \\)</span><span>\\(\\displaystyle = 24\\ \\text{B} \\)</span></div></li>
<li><strong>Why it goes to the heap.</strong> 24 B is over the 16 B inline buffer, so each assignment calls <code>operator new</code> for a 24 B block to hold the lambda, and destroying the previous callable frees the old block. A run with 50 million misses does <strong>50 million allocations</strong> and as many frees. Measured with a counting <code>operator new</code> on libstdc++ 15: a 2-capture lambda (16 B) causes 0 allocations, and the 3-capture lambda causes 1 per assignment.</li>
<li><strong>Fix 1: shrink the capture.</strong> Put the three references in one struct and capture a pointer to it (<code>[ctx]</code>, 8 B). The lambda is trivially copyable and fits the inline buffer, so no allocation happens.</li>
<li><strong>Fix 2: don't reassign.</strong> If the callback's behavior doesn't change between misses, assign it once at construction and pass the per-miss data as arguments.</li>
<li><strong>Fix 3: remove the type erasure.</strong> If the callback type is known at build time, make the cache a template on the callback type. The call then inlines as well, which <code>std::function</code> never allows.</li>
</ol>`
      },
      {
        q: `<p>A colleague moves the body of <code>template &lt;std::unsigned_integral T&gt; T log2i(T x)</code> from <code>log2.h</code> into <code>log2.cpp</code>, leaving only the declaration in the header. <code>sim.cpp</code> calls <code>log2i&lt;uint32_t&gt;(64u)</code>. Everything compiles, but the link fails. Why, and what are two fixes?</p><p>Given:</p><ul><li>Both files are compiled separately with g++ 15 and linked together.</li><li><code>log2.cpp</code> never calls <code>log2i</code> itself.</li></ul>`,
        a: `<p><strong>Why each file compiles.</strong> <code>sim.cpp</code> sees a declaration that promises <code>log2i&lt;uint32_t&gt;</code> exists, so it emits a call to its mangled name, <code>_Z5log2iITkSt17unsigned_integraljET_S0_</code> (the name encodes the template, the constraint and <code>j</code> for <code>unsigned int</code>), and leaves the address for the linker. <code>log2.cpp</code> holds the template's body, but a template body is only a recipe: the compiler generates code for it only for the arguments it is used with in that file, and <code>log2.cpp</code> uses it with none. So it emits nothing.</p>
<p><strong>Why the link fails.</strong> No object file defines the symbol <code>sim.o</code> asked for, so ld reports <code>undefined reference to '_Z5log2iITkSt17unsigned_integraljET_S0_'</code>.</p>
<p><strong>Fix 1: definitions in the header.</strong> Put the body back in <code>log2.h</code>. Each .cpp then instantiates what it uses, and the linker merges the identical copies, since template instantiations are emitted as weak (COMDAT) symbols. This also lets the compiler inline the call, which for a one-instruction function is the point.</p>
<p><strong>Fix 2: explicit instantiation.</strong> Keep the body in <code>log2.cpp</code> and add <code>template uint32_t log2i&lt;uint32_t&gt;(uint32_t);</code> there (one line per type you need). That forces the compiler to emit the definition. It keeps compile times down for large templates, but callers can no longer inline it without <code>-flto</code>, and every new type needs a new line.</p>`
      }
    ]
  }
},
{
  id: "stl-skeleton",
  region: "stl",
  title: "Code Traps and a Simulator Skeleton",
  sections: [{ id: "traps", label: "Reading Code: The Classic Traps" }, { id: "skeleton", label: "Putting It Together: A Cycle-Level Skeleton" }, { id: "beyond", label: "Beyond the Drill" }],
  body: `
<h3 id="sec-traps">Reading Code: The Classic Traps</h3>
<p>Interviewers like snippets whose result surprises people who know the syntax but not the rule underneath. Each result below was checked by compiling and running it with g++ 15, and the last column gives the rule that produces it.</p>
<div class="tbl"><table>
<thead><tr><th>Snippet</th><th>What it prints or returns</th><th>Why</th></tr></thead>
<tbody>
<tr><td><code>vector&lt;int&gt; v{10, 2}; v.size()</code></td><td>2</td><td>Braces pick the <code>initializer_list</code> constructor whenever it is viable, so this is a list of two elements, 10 and 2.</td></tr>
<tr><td><code>vector&lt;int&gt; v(3); v[1]</code></td><td>0</td><td>The count constructor value-initializes each element, which for <code>int</code> means zero, unlike a bare local <code>int</code>.</td></tr>
<tr><td><code>uint8_t c = 255; c++; int(c)</code></td><td>0</td><td><code>c++</code> computes 256 as an <code>int</code>, and storing it back into an 8-bit unsigned type keeps it modulo 256.</td></tr>
<tr><td><code>std::cout &lt;&lt; c</code> with <code>uint8_t c = 65</code></td><td>The character <code>A</code></td><td><code>uint8_t</code> is a typedef for <code>unsigned char</code>, so the character overload of <code>&lt;&lt;</code> is chosen. Print <code>int(c)</code>.</td></tr>
<tr><td><code>(5u - 6) &gt; 0</code></td><td>true (prints 1)</td><td>An <code>unsigned</code> and an <code>int</code> combine as <code>unsigned</code>, so 5 − 6 wraps to 4,294,967,295.</td></tr>
<tr><td><code>remove_if(...)</code>, then <code>size()</code></td><td>Unchanged</td><td>An algorithm sees only iterators, so it can move elements but can't shrink the container. Finish with <code>erase</code>.</td></tr>
<tr><td><code>sizeof(S)</code> for <code>struct S { char a; uint64_t b; char c; };</code></td><td>24</td><td><code>b</code> must start at a multiple of 8 B, and the size rounds up to a multiple of 8 B: 1 + 7 + 8 + 1 + 7.</td></tr>
<tr><td><code>[x]() mutable { ++x; }</code> called, then the outer <code>x</code></td><td>Unchanged</td><td>The lambda is a struct holding its own copy of <code>x</code>, and <code>mutable</code> only lets it change that copy.</td></tr>
<tr><td><code>std::cout &lt;&lt; true</code></td><td>1</td><td>Streams print <code>bool</code> as a number unless <code>std::boolalpha</code> is set, which prints "true".</td></tr>
<tr><td><code>priority_queue&lt;int&gt;</code> after pushing 4, 9, 1: <code>top()</code></td><td>9</td><td>The default comparator is <code>std::less</code>, which makes a max-heap.</td></tr>
<tr><td>Empty <code>unordered_map&lt;int, int&gt; m</code>, test <code>m[5] == 0</code>, then <code>m.size()</code></td><td>1</td><td><code>[]</code> must return a reference, so it inserted key 5 with value 0 to have something to refer to.</td></tr>
</tbody>
</table></div>
<p class="drill-link"><a href="#/r/cppd/read">Practice in the drill: Read the Code →</a></p>
<h3 id="sec-skeleton">Putting It Together: A Cycle-Level Skeleton</h3>
<p>This program puts the region's rules together in a complete model you can compile and extend. It builds with <code>g++ -std=c++20 -O2 -Wall -Wextra</code> with no warnings and runs clean under <code>-fsanitize=address,undefined</code>. Sizes follow Golden Cove: a 48 KiB, 12-way L1D with 64 B lines, and a 512-entry ROB. Each design choice follows a rule from an earlier page:</p>
<ul>
<li><strong>The ROB is a ring buffer</strong> over a <code>std::array</code>, because its capacity is fixed like the hardware's, its slots never move (so a slot index works as a ROB ID), and it needs indexed access to the middle, which rules out <code>std::queue</code>.</li>
<li><strong>The cache stores its lines flat</strong> in one vector, indexed set-major, because one allocation and one multiply-add per access beat a vector of vectors with a dependent load per set.</li>
<li><strong>Replacement uses per-way age counters</strong>, because a 12-way set is small enough that scanning 12 counters is cheaper than maintaining a linked list.</li>
<li><strong><code>lookup</code> returns <code>std::optional&lt;uint32_t&gt;</code></strong>, because "hit in way w" and "miss" are two cases that the type makes impossible to confuse, with no sentinel value and no heap.</li>
<li><strong>Set and tag extraction use shifts and masks</strong> computed once from <code>countr_zero</code>, because the set count and line size are powers of two, as in hardware.</li>
</ul>
<pre><code>#include &lt;array&gt;
#include &lt;bit&gt;
#include &lt;cstdint&gt;
#include &lt;optional&gt;
#include &lt;vector&gt;

using Addr  = uint64_t;
using Cycle = uint64_t;

<span class="cm">// Fixed-capacity FIFO with stable indices (ROB, LSQ, fetch buffer)</span>
template &lt;typename T, size_t N&gt;
class RingBuffer {
public:
    bool   full()  const { return count_ == N; }
    bool   empty() const { return count_ == 0; }
    size_t size()  const { return count_; }

    size_t push(const T&amp; x) {            <span class="cm">// returns the slot index (the "ROB ID")</span>
        size_t id = tail_;
        buf_[tail_] = x;
        tail_ = (tail_ + 1) % N;
        ++count_;
        return id;
    }
    T&amp;   front()                { return buf_[head_]; }
    void pop()                  { head_ = (head_ + 1) % N; --count_; }
    T&amp;   operator[](size_t id)  { return buf_[id]; }               <span class="cm">// by slot</span>
    T&amp;   nth_oldest(size_t k)   { return buf_[(head_ + k) % N]; }  <span class="cm">// by age</span>

private:
    std::array&lt;T, N&gt; buf_{};
    size_t head_ = 0, tail_ = 0, count_ = 0;
};

struct CacheLine {
    Addr     tag   = 0;
    bool     valid = false;
    bool     dirty = false;
    uint32_t age   = 0;                  <span class="cm">// LRU: larger = older</span>
};

class Cache {
public:
    Cache(uint32_t sets, uint32_t ways, uint32_t line_bytes)
        : sets_(sets), ways_(ways),
          offset_bits_(std::countr_zero(line_bytes)),
          index_bits_(std::countr_zero(sets)),
          lines_(size_t(sets) * ways) {}

    std::optional&lt;uint32_t&gt; lookup(Addr a) const {
        uint32_t s = set_of(a);
        for (uint32_t w = 0; w &lt; ways_; ++w) {
            const CacheLine&amp; l = line(s, w);
            if (l.valid &amp;&amp; l.tag == tag_of(a)) return w;
        }
        return std::nullopt;
    }

    bool access(Addr a) {                <span class="cm">// true = hit</span>
        uint32_t s = set_of(a);
        if (auto w = lookup(a)) { touch(s, *w); ++hits_; return true; }
        uint32_t v = victim(s);
        line(s, v) = CacheLine{tag_of(a), true, false, 0};
        touch(s, v);
        ++misses_;
        return false;
    }

    uint64_t hits()   const { return hits_; }
    uint64_t misses() const { return misses_; }

private:
    uint32_t set_of(Addr a) const { return (a &gt;&gt; offset_bits_) &amp; (sets_ - 1); }
    Addr     tag_of(Addr a) const { return a &gt;&gt; (offset_bits_ + index_bits_); }
    CacheLine&amp;       line(uint32_t s, uint32_t w)       { return lines_[s * ways_ + w]; }
    const CacheLine&amp; line(uint32_t s, uint32_t w) const { return lines_[s * ways_ + w]; }

    void touch(uint32_t s, uint32_t w) {
        for (uint32_t i = 0; i &lt; ways_; ++i) ++line(s, i).age;
        line(s, w).age = 0;
    }
    uint32_t victim(uint32_t s) const {
        uint32_t best = 0;
        for (uint32_t w = 0; w &lt; ways_; ++w) {
            if (!line(s, w).valid) return w;          <span class="cm">// free way first</span>
            if (line(s, w).age &gt; line(s, best).age) best = w;
        }
        return best;
    }

    uint32_t sets_, ways_, offset_bits_, index_bits_;
    std::vector&lt;CacheLine&gt; lines_;       <span class="cm">// flat, set-major</span>
    uint64_t hits_ = 0, misses_ = 0;
};

struct RobEntry { uint64_t seq = 0; Addr pc = 0; bool done = false; };
static_assert(sizeof(RobEntry) &lt;= 24);

int main() {
    Cache l1d(64, 12, 64);               <span class="cm">// 64 sets x 12 ways x 64 B = 48 KiB</span>
    RingBuffer&lt;RobEntry, 512&gt; rob;
    uint64_t seq = 0;
    for (Cycle c = 0; c &lt; 1000; ++c) {
        if (!rob.full()) rob.push({seq++, 0x400000 + 4 * c, false});
        l1d.access(0x10000 + 64 * (c % 1024));
        if (!rob.empty() &amp;&amp; (c % 2)) rob.front().done = true;
        while (!rob.empty() &amp;&amp; rob.front().done) rob.pop();
    }
    return int(l1d.hits() &gt; l1d.misses());
}</code></pre>
<p>A few details are worth reading closely. <code>lookup</code> is <code>const</code> and has a <code>const</code> overload of <code>line()</code> to call, because a <code>const</code> member function's <code>this</code> is <code>const Cache*</code> and can only reach <code>const</code> members. The <code>static_assert</code> pins <code>RobEntry</code> at 24 B (8 B + 8 B + 1 B, rounded up to a multiple of 8 B), so a new field that grows it fails the build instead of silently slowing every ROB walk. <code>RingBuffer</code> computes <code>% N</code> with N = 512 as a constant, so GCC compiles it to an AND. <code>CacheLine{tag_of(a), true, false, 0}</code> is aggregate initialization, which C++14 and later allow even with default member initializers.</p>
<p>Ways to extend it, each with the reason it is the natural next step:</p>
<ul>
<li>Swap the age counters for tree-PLRU, one <code>uint16_t</code> per set with node i's children at 2i + 1 and 2i + 2, because real L1 caches use PLRU (a W-way tree needs only W − 1 bits per set) and its victim choice differs from true LRU.</li>
<li>Add MSHRs as a fixed array of entries, each holding a line address and a <code>vector&lt;Request&gt;</code> of merged misses, and stall when all are valid, because MSHR-full stalls are what limit memory-level parallelism. An <code>unordered_map&lt;Addr, vector&lt;Request&gt;&gt;</code> works too if you stall when <code>size()</code> reaches the MSHR count, since a hash map never fills by itself.</li>
<li>Drive it from a trace file instead of a synthetic loop (see Reading a Binary Trace below), because a synthetic stride never shows the conflict and reuse patterns of real programs.</li>
<li>Run the same trace through ChampSim and compare MPKI, because agreement with an established simulator on the same input is the cheapest check that the model is right.</li>
</ul>
<h3 id="sec-beyond">Beyond the Drill</h3>
<h4>Reproducible Runs</h4>
<pre><code>std::mt19937_64 rng(42);                                    <span class="cm">// fixed seed: identical runs</span>
std::uniform_int_distribution&lt;uint32_t&gt; pick(0, ways - 1);
uint32_t victim = pick(rng);                                <span class="cm">// random replacement</span></code></pre>
<p>A model with random replacement must produce the same numbers on every run, or a surprising result can't be investigated. The standard specifies the Mersenne Twister engine's algorithm exactly, so the same seed gives the same raw 64-bit sequence on every implementation. It does not specify how <code>uniform_int_distribution</code> maps those raw values into a range, so the same seed gives identical runs with the same standard library, but libstdc++ and libc++ can pick different ways. Seed from the config so a surprising result can be replayed exactly, and if results must match across compilers, write the range mapping yourself.</p>
<h4>Reading a Binary Trace</h4>
<pre><code>struct TraceRec { uint64_t pc, addr; uint8_t is_load, is_branch, taken, pad[5]; };
static_assert(sizeof(TraceRec) == 24);

std::ifstream in(path, std::ios::binary);
TraceRec r;
while (in.read(reinterpret_cast&lt;char*&gt;(&amp;r), sizeof r)) {
    <span class="cm">// feed r into fetch</span>
}</code></pre>
<p>Reading records straight into a struct is fast because it is one copy with no parsing, but it only works if the struct's layout matches the bytes the trace writer produced. That is why the padding is spelled out as <code>pad[5]</code> and the size is pinned with <code>static_assert</code>: the compiler would add the same 5 B of tail padding anyway, but naming it makes the layout explicit and keeps it from changing silently. The <code>reinterpret_cast</code> to <code>char*</code> is allowed because <code>char</code> may alias any object. The loop ends when <code>read</code> can't fill a whole record, since the stream's conversion to <code>bool</code> tests its fail bit.</p>
<h4>Printing Stats</h4>
<pre><code>std::cout &lt;&lt; std::format("{:&lt;20}{:&gt;12}\\n", "l1d.misses", misses);  <span class="cm">// C++20 &lt;format&gt;, GCC 13+</span>
double mpki = 1000.0 * misses / instructions;   <span class="cm">// 1000.0 forces floating-point division</span></code></pre>
<p><code>std::format</code> checks the format string against the argument types at compile time and pads columns without the sticky stream manipulators of <code>iostream</code>. libstdc++ first shipped it in GCC 13. In the MPKI line, <code>*</code> and <code>/</code> evaluate left to right, so <code>1000.0 * misses</code> is a <code>double</code> first and the division is floating point. With <code>1000 * misses / instructions</code> it would be integer division, which truncates an MPKI of 0.7 to 0.</p>
<h4>Small Habits</h4>
<ul>
<li>Put <code>[[nodiscard]]</code> on lookup functions, because then calling <code>cache.lookup(a);</code> and ignoring the result produces a warning, and an ignored lookup is almost always a bug.</li>
<li>Write <code>assert(!rob.empty());</code> to document invariants, because it checks them in debug builds and compiles out entirely with <code>-DNDEBUG</code>, so it costs nothing in release runs.</li>
<li>Remember that <code>uint8_t + uint8_t</code> is an <code>int</code>, because arithmetic first promotes every type narrower than <code>int</code>. It bites in <code>std::min(ctr + 1, kMax)</code> with <code>uint8_t ctr</code> and a <code>uint8_t kMax</code>: the two arguments deduce as <code>int</code> and <code>uint8_t</code>, and <code>std::min</code> needs one type, so it fails to compile. (<code>std::min(ctr + 1, 3)</code> compiles, since both are <code>int</code>, but the result must be narrowed back on assignment.)</li>
<li>Watch mixed signed and unsigned comparisons, because the signed side converts to unsigned and −1 becomes the largest value. <code>-Wall</code> already enables <code>-Wsign-compare</code> for C++, so keep it on and use <code>size_t</code> loop counters when comparing with <code>size()</code>.</li>
</ul>
<h4>Further Reading</h4>
<ul>
<li>Hennessy &amp; Patterson, Computer Architecture: A Quantitative Approach (6th ed.), ch. 2 and 3, for the structures being modeled.</li>
<li>cppreference.com, for each function's complexity, invalidation rules and C++ version.</li>
<li>Stroustrup, A Tour of C++ (3rd ed.), the whole language in about 300 pages for people who already program.</li>
<li>ChampSim and gem5 source code: real C++ simulators. ChampSim's cache and branch predictor modules are short enough to read in an afternoon.</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, Computer Architecture: A Quantitative Approach (6th ed.), ch. 2 and 3 · ISO C++20 [rand.predef] and [rand.dist] · cppreference.com · libstdc++ 15 headers · GCC 15.2 (<code>-std=c++20 -O2 -Wall -Wextra</code>, <code>-fsanitize=address,undefined</code>), every snippet and trap compiled and run in WSL Ubuntu</p>
`,
  practice: {
    guided: [
      {
        q: `<p>Configure the skeleton's <code>Cache</code> for Zen 4's L1D: 32 KiB, 8-way, 64 B lines. Find the set count, the offset and index bits, and the set and tag of address <code>0x12345678</code>.</p><div class="given"><p>Given:</p><ul><li>L1D capacity 32,768 B, 8 ways, 64 B lines.</li><li>Address <code>0x12345678</code>.</li><li>The skeleton's constructor is <code>Cache(sets, ways, line_bytes)</code>, and <code>set_of</code> masks with <code>sets_ - 1</code>.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Sets.</strong> Divide the capacity by the bytes in one set.<div class="math chain"><span>\\(\\displaystyle N = \\frac{32{,}768\\ \\text{B}}{8\\ \\text{ways/set} \\times 64\\ \\text{B/way}} \\)</span><span>\\(\\displaystyle = \\mathbf{64}\\ \\textbf{sets} \\)</span></div>64 is a power of two, so the mask <code>sets_ - 1</code> in <code>set_of</code> computes the set correctly.</li>
<li><strong>Offset and index bits.</strong> The offset selects a byte in a 64 B line, and the index selects one of 64 sets.<div class="math chain"><span>\\(\\displaystyle b_{\\text{off}} = \\log_2(64\\ \\text{B}) = \\mathbf{6}\\ \\textbf{bits} \\)</span></div><div class="math chain"><span>\\(\\displaystyle b_{\\text{idx}} = \\log_2(64\\ \\text{sets}) = \\mathbf{6}\\ \\textbf{bits} \\)</span></div></li>
<li><strong>Set.</strong> Drop the 6 offset bits, then keep the low 6 bits: <code>0x12345678 &gt;&gt; 6</code> = <code>0x48D159</code>, and <code>0x48D159 &amp; 63</code> = <code>0x19</code> = <strong>set 25</strong>.</li>
<li><strong>Tag.</strong> Drop the offset and index bits together: <code>0x12345678 &gt;&gt; (6 + 6)</code> = <strong><code>0x12345</code></strong>.</li>
<li><strong>Constructor call.</strong> <code>Cache l1d(64, 8, 64);</code>, with the arguments in the order sets, ways, line bytes.</li>
</ol>`
      },
      {
        q: `<p>A model of Neoverse V2's L1D replaces the skeleton's age counters with tree-PLRU. How many bytes of replacement state does each scheme need, does removing <code>age</code> from <code>CacheLine</code> shrink the line array, and which way does the PLRU tree pick for the state below?</p><p>Given:</p><ul><li>The L1D is 65,536 B, 4-way, 64 B lines.</li><li>The skeleton's <code>CacheLine</code> is <code>{ uint64_t tag; bool valid; bool dirty; uint32_t age; }</code>, and a struct's size rounds up to a multiple of its largest alignment (8 B).</li><li>The PLRU tree has W − 1 = 3 bits per set, stored in one <code>uint8_t</code>. Node i's children are nodes 2i + 1 (left) and 2i + 2 (right), node 1's children are ways 0 and 1, and node 2's are ways 2 and 3. A bit of 0 sends the victim search left, and 1 sends it right.</li><li>In one set, node 0 = 1, node 1 = 0, node 2 = 1.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Sets.</strong><div class="math chain"><span>\\(\\displaystyle N = \\frac{65{,}536\\ \\text{B}}{4\\ \\text{ways/set} \\times 64\\ \\text{B/way}} \\)</span><span>\\(\\displaystyle = 256\\ \\text{sets} \\)</span></div></li>
<li><strong>Age counters.</strong> One 4 B counter per way.<div class="math chain"><span>\\(\\displaystyle S_{\\text{age}} = 256\\ \\text{sets} \\times 4\\ \\frac{\\text{ways}}{\\text{set}} \\times \\frac{4\\ \\text{B}}{1\\ \\text{way}} \\)</span><span>\\(\\displaystyle = \\mathbf{4{,}096}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Tree-PLRU.</strong> One byte per set holds the 3 bits.<div class="math chain"><span>\\(\\displaystyle S_{\\text{plru}} = 256\\ \\text{sets} \\times \\frac{1\\ \\text{B}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = \\mathbf{256}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Does the line array shrink?</strong> With <code>age</code>, the members end at 8 B + 1 B + 1 B + 2 B of padding + 4 B = 16 B. Without it they end at 10 B, and the size rounds up to the next multiple of 8 B, which is still <strong>16 B</strong>. Removing the field frees no memory, because its 4 B turn into padding. The 4,096 B "saving" is only real if the age counters lived in a separate array.</li>
<li><strong>Victim walk.</strong> Start at node 0, whose bit is 1, so go right to node 2. Node 2's bit is 1, so go right again, to node 2's right child, <strong>way 3</strong>. Node 1's bit doesn't matter for this choice, because the walk never visits the left subtree.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>To save memory in a model of Raptor Cove's 2 MiB, 16-way L2, a colleague shrinks the skeleton's <code>CacheLine::age</code> from <code>uint32_t</code> to <code>uint8_t</code>. What goes wrong, after how many accesses, and how would you keep true LRU in 8 bits?</p><div class="given"><p>Given:</p><ul><li>The L2 has 64 B lines.</li><li>For the "how many accesses" estimate, assume accesses spread evenly over the sets.</li><li>A typical simulation point is 100 million instructions.</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>What breaks.</strong> <code>touch</code> increments every way's age on each access to the set. A <code>uint8_t</code> holds 0 to 255, so a way that isn't touched for 256 accesses to its set wraps from 255 to 0, and it now looks like the most recently used line. <code>victim</code> picks the largest age, so it keeps that old line and evicts younger ones instead. The miss rate is wrong, and nothing reports an error, because unsigned wraparound is well defined. (Shrinking also saves no memory: the line stays 16 B because <code>tag</code>'s 8 B alignment pads it.)</li>
<li><strong>When it happens.</strong> Whenever a line stays resident while its set sees 256 other accesses, for example a loop whose hot lines keep hitting in the same set. The next miss in that set then evicts a hot line. The sets:<div class="math chain"><span>\\(\\displaystyle N = \\frac{2{,}097{,}152\\ \\text{B}}{16\\ \\text{ways/set} \\times 64\\ \\text{B/way}} \\)</span><span>\\(\\displaystyle = 2{,}048\\ \\text{sets} \\)</span></div>With accesses spread evenly, every set reaches 256 accesses after<div class="math chain"><span>\\(\\displaystyle A = 2{,}048\\ \\text{sets} \\times \\frac{256\\ \\text{accesses}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = \\mathbf{524{,}288}\\ \\textbf{accesses} \\)</span></div>That is a tiny fraction of a 100-million-instruction simulation point, so the bug affects nearly the whole run.</li>
<li><strong>Fix: store a rank instead of a count.</strong> On a touch, increment only the ways whose rank is lower than the touched way's old rank, then set the touched way to 0. The ranks stay a permutation of 0 to 15 forever, so they never overflow, and the largest rank is always the true LRU way. 16 ranks need log<sub>2</sub>(16) = 4 bits, so <code>uint8_t</code> is more than enough.</li>
</ol>`
      },
      {
        q: `<p>Two teammates run the skeleton with random replacement, seeded <code>std::mt19937_64 rng(42)</code> and picking ways with <code>std::uniform_int_distribution&lt;uint32_t&gt; pick(0, 15)</code>. One builds with GCC and libstdc++, the other with Clang and libc++, and their L2 miss counts differ on the same trace. Is one build broken, and how do you make them agree?</p><p>Given:</p><ul><li>The skeleton's <code>Cache</code> is configured as Raptor Cove's 16-way L2.</li><li>Both builds read the same trace and use the same seed.</li><li>Each build alone gives identical results on every run.</li></ul>`,
        a: `<p><strong>Neither build is broken.</strong> The standard specifies the Mersenne Twister engine completely: its parameters, its seeding procedure and its output, down to requiring that the 10,000th value of a default-seeded <code>mt19937_64</code> be 9981545732273789042 (libstdc++ 15 produces exactly that). So both builds get the same raw 64-bit sequence from seed 42.</p>
<p><strong>Where they diverge.</strong> The standard says what distribution <code>uniform_int_distribution</code> must produce, but not the algorithm that maps raw engine output into [0, 15]. Implementations differ in how they reduce the range, how they reject values to avoid bias, and how many engine calls they consume per result. libstdc++ and libc++ use different algorithms, so the same raw sequence produces different victim ways, the caches diverge at the first random eviction, and every later miss differs.</p>
<p><strong>How to make them agree.</strong> Keep the engine and write the range mapping yourself, so every build runs the same arithmetic. For example, <code>uint32_t victim = uint32_t((unsigned __int128)rng() * 16 &gt;&gt; 64);</code> takes the high 64 bits of a 64 × 64-bit product, which maps the raw value into [0, 15] with exactly one engine call and works for any way count. With 16 ways, <code>rng() &amp; 15</code> is simpler and exactly unbiased, because 16 divides 2<sup>64</sup>. Record the seed in the output with the stats, so any result can be replayed.</p>`
      },
      {
        q: `<p>A trace written by a tool that declares its record with <code>#pragma pack(1)</code> (fields <code>pc</code>, <code>addr</code>, <code>is_load</code>, <code>is_branch</code>, <code>taken</code>) is read with this page's 24 B <code>TraceRec</code>. How many records does the read loop deliver, how many of them start on a real record boundary, and how should the format prevent this?</p><p>Given:</p><ul><li>The writer's packed record is 8 B + 8 B + 1 B + 1 B + 1 B with no padding.</li><li>The file holds 1,000,000 records and nothing else.</li><li>The read loop stops at the first <code>read</code> that can't fill a whole 24 B record.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Record and file size.</strong> The packed record has no padding, so it is 8 B + 8 B + 1 B + 1 B + 1 B = 19 B.<div class="math chain"><span>\\(\\displaystyle F = 1{,}000{,}000\\ \\text{records} \\times \\frac{19\\ \\text{B}}{1\\ \\text{record}} \\)</span><span>\\(\\displaystyle = 19{,}000{,}000\\ \\text{B} \\)</span></div></li>
<li><strong>Reads delivered.</strong> Each read consumes 24 B, and a partial read at the end fails and stops the loop.<div class="math chain"><span>\\(\\displaystyle R = \\left\\lfloor \\frac{19{,}000{,}000\\ \\text{B}}{24\\ \\text{B/read}} \\right\\rfloor \\)</span><span>\\(\\displaystyle = \\mathbf{791{,}666}\\ \\textbf{records} \\)</span></div>The last 19,000,000 B − 791,666 × 24 B = 16 B are left over, which is the failed partial read.</li>
<li><strong>Reads that start on a boundary.</strong> Read k starts at byte 24k, which is the start of a real record only when 24k is a multiple of 19 B. 24 and 19 share no factor, so that needs k to be a multiple of 19, for k = 0, 19, 38, ..., up to k = 791,665.<div class="math chain"><span>\\(\\displaystyle A = \\left\\lfloor \\frac{791{,}665}{19} \\right\\rfloor + 1 \\)</span><span>\\(\\displaystyle = 41{,}666 + 1 = \\mathbf{41{,}667}\\ \\textbf{records} \\)</span></div>Those records are read correctly: <code>pc</code>, <code>addr</code> and the three flags come from bytes 0 to 18 of one record, and only the unused <code>pad</code> takes bytes 19 to 23 from the next record. Every other read starts mid-record and mixes fields from two records, yet no read fails and nothing crashes. The model simply runs a garbage instruction stream.</li>
<li><strong>Why the reader's check didn't help.</strong> <code>static_assert(sizeof(TraceRec) == 24)</code> only checks the reader against itself. Nothing ties it to the writer.</li>
<li><strong>Prevention.</strong> Start the file with a header holding a magic number, a format version and the record size in bytes, and have the reader refuse a file whose record size differs from <code>sizeof(TraceRec)</code>. Share one header file defining the record between the writer and the reader, so the two can't drift. Also check that the file size minus the header is a whole multiple of the record size.</li>
</ol>`
      }
    ]
  }
}
]);
