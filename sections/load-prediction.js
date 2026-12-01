/* Section: Load Address and Value Prediction
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "ldp"). */

section({
  id: "ldp",
  name: "Load Address and Value Prediction",
  cap: "Guessing where a load reads and what it returns, before it executes",
  sections: [
    { id: "vs-mdp", label: "How This Differs From Dependence Prediction" },
    { id: "pages", label: "Pages in This Region" }
  ],
  body: `
<p>A memory dependence predictor (see <a href="#/r/mdep">Memory Dependence Prediction</a>) decides only <em>when</em> a load may issue past older stores. The load still computes its address and reads a real value. This region goes one step further. A load address predictor (LAP) guesses the load's address, so the load can issue before its address operands are ready. A load value predictor (LVP) guesses the value itself, so the load's consumers can run before the load issues at all. Recent Apple cores use all three mechanisms together, and the SLAP and FLOP papers (Kim et al., 2025) reverse-engineered how their LAP and LVP behave. Background comes from Hennessy and Patterson (chapter 3), the value prediction literature from Lipasti and Shen onward, and Perais and Seznec's work on practical value prediction.</p>

<h3 id="sec-vs-mdp">How This Differs From Dependence Prediction</h3>
<ul>
<li><strong>What is guessed:</strong> MDP guesses an ordering between a load and older stores. LAP guesses an address, and LVP guesses data.</li>
<li><strong>What it breaks:</strong> MDP removes false dependences on stores. LAP breaks the chain from address operands to the load, which matters for pointer chasing. LVP breaks the true data dependence from the load to its consumers, so it can beat even perfect dependence prediction.</li>
<li><strong>How it is checked:</strong> an MDP violation shows up in the store's load queue search. A LAP guess is checked when the real address is computed, and an LVP guess when the real value returns.</li>
<li><strong>What a wrong guess costs:</strong> all three usually recover by flushing, but a wrong value may already have fed a long chain of consumers, and on some designs it has also steered memory accesses that a side channel can observe.</li>
</ul>

<h3 id="sec-pages">Pages in This Region</h3>
<p>Planned pages, added one at a time:</p>
<ol>
<li><a href="#/ldp-why">Why Predict Load Values and Addresses</a>: value locality, which loads are predictable, and the limit studies.</li>
<li><a href="#/ldp-lvp-stride">Last-Value and Stride Predictors</a>: the first value predictors and their confidence counters.</li>
<li>VTAGE and EVES: context-based value prediction with TAGE-style tables.</li>
<li>Load Address Prediction: predicting addresses instead of values, and issuing the load early.</li>
<li>Confidence, Checking, and Recovery: why value predictors need very high confidence, validation at execute, and flush versus replay.</li>
<li>Apple's MDP, LAP, and LVP: what has been measured on M-series cores and how the three predictors fit together.</li>
<li>When Prediction Leaks: SLAP and FLOP, and how a wrong address or value becomes a side channel.</li>
<li>Takeaways and a design problem.</li>
</ol>`,
  practice: {
    guided: [
      {
        q: `<p>For each load below, which mechanism lets its consumers start earliest: memory dependence prediction (MDP), load address prediction (LAP), or load value prediction (LVP)?</p><p>Given:</p><ul><li>Load A reads a configuration flag on every iteration of a loop. No store in the loop writes it, and its value never changes.</li><li>Load B walks a linked list, <code>p = p-&gt;next</code>, whose nodes come from a pool allocator and sit at a constant stride in memory.</li><li>Load C reads <code>a[i]</code> right after a store to <code>a[j]</code> whose index comes from a cache miss. The two almost never alias, and the values in <code>a</code> are unpredictable.</li><li>All loads hit in the L1 data cache.</li><li>The core has all three predictors, each trained to steady state.</li></ul>`,
        a: `<ol class="steps"><li><strong>Load A.</strong> Its value repeats, so LVP can supply it at rename, and its consumers don't wait even for the L1 hit. LAP would also be right, since the address is constant, but the address is ready early anyway, and the consumers would still wait for the cache. MDP has nothing to do, because no older store aliases. LVP wins.</li><li><strong>Load B.</strong> Each address comes from the previous load's value, so without prediction the loop runs at one L1 latency per node. The addresses follow a constant stride, so LAP can issue each load before the previous one returns and break the chain. A last-value LVP fails, because each pointer differs from the last. A stride value predictor would also work here, since the loaded value is the next address. LAP wins over last-value prediction.</li><li><strong>Load C.</strong> Its address is ready early, so LAP gains nothing, and its values are random, so LVP stays below its confidence threshold and doesn't predict. What holds C back is the older store whose address waits on a miss. MDP predicts no dependence and lets C issue at once. MDP wins.</li><li><strong>The pattern.</strong> Each mechanism removes a different wait. MDP removes the wait on unrelated stores, LAP the wait on address operands, and LVP the wait on the load itself.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your core already has a store set predictor that is close to perfect. What would adding a load value predictor buy, and what new costs would it bring?</p>`,
        a: `<p>What it buys:</p><ul><li>Even perfect dependence prediction leaves true dependences in place. A load that does depend on a store, or that misses in the cache, still makes its consumers wait. LVP lets those consumers run on a predicted value, so it can raise IPC past the perfect-MDP bound.</li><li>The gain is largest for loads on the critical path with repeating or strided values, such as loop-invariant globals, spill reloads, and some pointers.</li></ul><p>What it costs:</p><ul><li><strong>Accuracy has to be very high.</strong> A wrong value is found only when the real one returns, after consumers have used it, and recovery is usually a flush. So predictors use strict confidence thresholds and cover only a fraction of loads.</li><li><strong>Validation hardware.</strong> Every predicted load needs its returned value compared with the prediction, and predicted values need a path into the register file or bypass network at rename.</li><li><strong>Table area and power,</strong> for tables indexed by PC and branch history, read on every load.</li><li><strong>Memory consistency.</strong> A predicted value can let a younger load appear to read before an older one, which the core must still check against its ordering rules.</li><li><strong>Security.</strong> Instructions running on a wrong predicted value can leave traces in the cache, which is the leak FLOP showed on Apple cores.</li></ul>`
      }
    ]
  }
}, [
{
  id: "ldp-why",
  region: "ldp",
  title: "Why Predict Load Values and Addresses",
  sections: [
    { id: "true-dep", label: "The Wait Dependence Prediction Can't Remove" },
    { id: "locality", label: "Value Locality" },
    { id: "how-much", label: "How Much Value Locality There Is" },
    { id: "sources", label: "Where It Comes From" },
    { id: "addresses", label: "Addresses as Well as Values" },
    { id: "payoff", label: "What It Buys" }
  ],
  body: `
<p>This page follows Lipasti, Wilkerson, and Shen's paper that introduced load value prediction (ASPLOS 1996). It asks whether a 32- or 64-bit load result can be predicted at all, why programs make it predictable, and how much that is worth to a real pipeline.</p>

<h3 id="sec-true-dep">The Wait Dependence Prediction Can't Remove</h3>
<p>Take a linked-list walk:</p>
<pre><code>for (n = head; n; n = n-&gt;next)
    sum += n-&gt;val;</code></pre>
<p>Each <code>n-&gt;next</code> load needs the previous one's result as its address. No store sits in the way, so a perfect memory dependence predictor has nothing to fix. The loop still runs at one load-to-use latency per node, however wide the core is. That chain is a <em>true</em> dependence, and the dataflow graph says no schedule can beat it.</p>
<p>The only way past it is to stop waiting for the value. If the core can guess what <code>n-&gt;next</code> will return, the next load can issue on the guess, and the real value only <em>checks</em> it. This is the same bet branch prediction makes on a condition bit, extended to a whole register. Lipasti and Shen's follow-up paper (MICRO 1996) calls it exceeding the dataflow limit.</p>
<p>The obvious objection is that a 64-bit register can hold any of 2<sup>64</sup> values, so guessing it should be hopeless. The paper's answer is to stop looking at all loads together and look at each static load on its own.</p>

<h3 id="sec-locality">Value Locality</h3>
<p>The paper defines <strong>value locality</strong> as the likelihood that a previously seen value recurs in a storage location. It sits beside the two localities caches already exploit:</p>
<ul>
<li><strong>Temporal locality:</strong> a recently used address is used again soon.</li>
<li><strong>Spatial locality:</strong> a neighbor of a recently used address is used soon.</li>
<li><strong>Value locality:</strong> a location, here the destination of one static load, keeps producing values it produced before.</li>
</ul>
<p>The measurement is per static load. For each dynamic load, check whether the value it returns matches one of the last <em>k</em> values that same load PC returned, and divide matches by all dynamic loads. The <strong>history depth</strong> is <em>k</em>:</p>
<ul>
<li><strong>Depth 1:</strong> the value equals the last one this load returned. A simple predictor can use this directly.</li>
<li><strong>Depth 16:</strong> the value is among the last 16 distinct values, with a hypothetical perfect choice of which one. This is an upper bound, not a buildable predictor.</li>
</ul>
<p>The history lives in a 1K-entry direct-mapped table indexed by load PC and not tagged, so two loads that map to one entry can help or hurt each other's numbers, as in an untagged branch predictor.</p>

<h3 id="sec-how-much">How Much Value Locality There Is</h3>
<p>The paper measured 17 programs (13 integer, 4 SPEC92 floating-point) on two ISAs, PowerPC and Alpha, compiled with each vendor's optimizing compilers:</p>
<ul>
<li>Most integer programs show load value locality around 50% at depth 1, and better than 80% at depth 16. Most static loads see very little variation in what they load.</li>
<li>Three programs have poor value locality: cjpeg, swm256, and tomcatv. All three stream through image or grid data. tomcatv stays under 10% even at depth 16.</li>
<li>The two ISAs give similar numbers, which argues that value locality is a property of programs, not of one instruction set or compiler.</li>
</ul>
<p>Splitting the PowerPC loads by what they load shows a pattern:</p>
<ul>
<li>Loads of <strong>addresses</strong> (pointers) have more value locality than loads of data.</li>
<li>Among address loads, <strong>instruction addresses</strong> (function pointers, return addresses, jump table entries) edge out data addresses.</li>
<li>Among data loads, <strong>integer data</strong> beats floating-point data.</li>
</ul>

<h3 id="sec-sources">Where It Comes From</h3>
<p>The paper's explanation is that real programs are general by design: they handle cases that almost never occur and are built for reuse, so much of what they load is constant in any given run. Its list of causes:</p>
<ul>
<li><strong>Data redundancy:</strong> inputs with little variation, such as sparse matrices, text with runs of white space, and empty spreadsheet cells.</li>
<li><strong>Error checking:</strong> tests for rare conditions compile into loads of values that are effectively run-time constants.</li>
<li><strong>Program constants:</strong> loading a constant from memory is often cheaper than building it from immediates.</li>
<li><strong>Computed branches:</strong> a switch statement loads the jump table's base address, a run-time constant.</li>
<li><strong>Virtual function calls:</strong> the function pointer a call loads is a run-time constant.</li>
<li><strong>Glue code:</strong> calls between compilation units load instruction and data addresses that stay fixed for the whole run.</li>
<li><strong>Addressability:</strong> pointers loaded from a table that is filled in when the program loads and never changes after.</li>
<li><strong>Call-subgraph identities:</strong> a function is called from a small set of callers, so the loads that restore its link register and callee-saved registers repeat.</li>
<li><strong>Memory alias resolution:</strong> the compiler can't prove a store doesn't alias a load, so it reloads a value that usually hasn't changed.</li>
<li><strong>Register spill code:</strong> spilled variables that stay constant are reloaded again and again.</li>
</ul>
<p>Many of these are compiler or ISA artifacts that a better toolchain could remove, and loop unrolling or other transformations can split one predictable static load into several. But the paper's point is that they exist in optimized code today, on two quite different ISAs.</p>

<h3 id="sec-addresses">Addresses as Well as Values</h3>
<p>In the list walk, the value of one <code>n-&gt;next</code> load is the address of the next. So there are two places to break the chain:</p>
<ul>
<li><strong>Predict the value</strong> the load returns, and give it to every consumer, including the next load's address calculation. This is load value prediction (LVP).</li>
<li><strong>Predict the address</strong> the load will read, from that load's own past addresses, and issue the load before its base register is ready. The value still comes from the cache, so consumers wait one cache latency, but not for the chain before it. This is load address prediction (LAP).</li>
</ul>
<p>The split by data type above already hints at why addresses are worth predicting: pointer-valued loads have the most value locality, and the addresses a load reads often follow a stride even when the data at them doesn't repeat. An address guess is also checked earlier, as soon as the real address is computed, rather than after the data returns. Load address prediction gets its own page later in this region.</p>

<h3 id="sec-payoff">What It Buys</h3>
<p>The paper built a load value prediction unit with three parts, covered in detail on later pages:</p>
<ul>
<li>A <strong>load value prediction table</strong> (LVPT), indexed by load PC, holding the last value or values the load returned.</li>
<li>A <strong>load classification table</strong> (LCT) of saturating counters, also indexed by PC, which decides whether to trust a prediction. It is to the LVPT what a direction predictor is to a BTB.</li>
<li>A <strong>constant verification unit</strong> (CVU), a small fully associative table of loads classified as constant. A matching load skips the cache entirely, and any store to its address removes the entry.</li>
</ul>
<p>It modeled two very different cores, the out-of-order PowerPC 620 and the in-order Alpha 21164, plus a wider "620+" with twice the reservation stations and rename buffers and a second load/store unit. Speedups over the same core without LVP (geometric means and two standouts, from the paper's Figure 6 and Table 6):</p>
<div class="tbl"><table>
<tr><th>Core</th><th>Simple (buildable)</th><th>Limit (16 values, perfect choice)</th><th>Perfect (every load right)</th></tr>
<tr><td>PowerPC 620, geometric mean</td><td>1.03</td><td>1.06</td><td>1.09</td></tr>
<tr><td>PowerPC 620+, geometric mean</td><td>1.046</td><td>1.077</td><td>1.113</td></tr>
<tr><td>PowerPC 620+, grep</td><td>1.329</td><td>1.531</td><td>1.789</td></tr>
<tr><td>PowerPC 620+, gawk</td><td>1.293</td><td>1.327</td><td>1.272</td></tr>
<tr><td>Alpha 21164, geometric mean</td><td>1.06</td><td>1.09</td><td>1.16</td></tr>
</table></div>
<p>What the numbers say:</p>
<ul>
<li><strong>The average gain is modest.</strong> A buildable predictor gave a few percent. Even predicting every load perfectly gave about 10% to 16%.</li>
<li><strong>Value locality is not the same as payoff.</strong> grep and gawk gained the most because they are bound by short data dependence chains in which load latency is a large share of the critical path. hydro2d and mpeg have high value locality but gained little, because their load latency is mostly off the critical path. This is Amdahl's law: LVP only speeds up the part of run time spent waiting on load values.</li>
<li><strong>A wider core gains more.</strong> On the 620+, the buildable configurations gained nearly 50% more than on the 620, because a wider machine has the parallelism to use values that arrive early.</li>
<li><strong>The in-order 21164 gained about twice as much as the 620.</strong> It can't schedule around load latency itself, and its small 8 KB direct-mapped L1 benefits more from the CVU skipping the cache.</li>
<li><strong>It can save bandwidth.</strong> Loads verified as constant skip the cache, which was 6% to 11% of dynamic loads on the 620 and 12% to 18% on the 21164, depending on the configuration. Unlike prefetching, LVP can reduce memory traffic rather than add to it.</li>
</ul>
<p>The paper's verdict is that load values are predictable enough to be worth chasing, and that simple hardware already gets measurable gains. The rest of this region follows how later predictors raised coverage and accuracy, and how far a commercial design (Apple's) took it.</p>
<p class="refs">References: Lipasti, Wilkerson, and Shen, "Value Locality and Load Value Prediction," ASPLOS 1996 · Lipasti and Shen, "Exceeding the Dataflow Limit via Value Prediction," MICRO 1996 · Hennessy and Patterson, Computer Architecture: A Quantitative Approach, chapter 3</p>`,
  practice: {
    guided: [
      {
        q: `<p>A linked-list walk runs on a Zen 4-class core with a stride value predictor on the <code>n-&gt;next</code> load. How many cycles per node does the walk take with the predictor, and what speedup is that? What prediction accuracy would make the predictor break even?</p><p>Given:</p><ul><li>The loop is <code>for (n = head; n; n = n-&gt;next) sum += n-&gt;val;</code> over nodes from a pool allocator, at a constant stride</li><li>L1 load-to-use latency: 4 cycles, and every load hits in L1</li><li>Without prediction, each node costs one load-to-use latency on the <code>n-&gt;next</code> chain, and everything else is hidden</li><li>The predictor predicts on 90% of nodes</li><li>99% of its predictions are correct</li><li>A correct prediction lets the next load issue at once, so that node costs 1 cycle, the loop's throughput limit</li><li>A node with no prediction costs the plain 4-cycle latency</li><li>A wrong prediction is found when the real value returns after 4 cycles, then costs a 13-cycle flush and refill</li><li>Each node's cost is independent of the others</li></ul>`,
        a: `<ol class="steps"><li><strong>Baseline.</strong> Without prediction, the walk is one load-to-use latency per node.<div class="math chain"><span>\\(\\displaystyle T_{0} = \\frac{4\\ \\text{cycles}}{1\\ \\text{node}} \\)</span></div></li><li><strong>Cost of a wrong prediction.</strong> The core waits the full latency to find out, then pays the flush on top.<div class="math chain"><span>\\(\\displaystyle T_{\\text{wrong}} = 4\\ \\text{cycles} + 13\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 17\\ \\text{cycles} \\)</span></div></li><li><strong>Expected cost per node.</strong> Weight the three outcomes: no prediction (10% of nodes), a correct prediction (90% × 99%), and a wrong one (90% × 1%).<div class="math chain"><span>\\(\\displaystyle T = 0.1 \\times 4\\ \\text{cycles} + 0.9 \\times 0.99 \\times 1\\ \\text{cycle} + 0.9 \\times 0.01 \\times 17\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 0.4\\ \\text{cycles} + 0.891\\ \\text{cycles} + 0.153\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = \\mathbf{1.444}\\ \\textbf{cycles/node} \\)</span></div></li><li><strong>Speedup.</strong> Divide the baseline by the predicted cost.<div class="math chain"><span>\\(\\displaystyle S = \\frac{4\\ \\text{cycles/node}}{1.444\\ \\text{cycles/node}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{2.77\\times} \\)</span></div></li><li><strong>Break-even accuracy.</strong> Call the accuracy <em>q</em>. The predictor breaks even when the expected cost equals the 4-cycle baseline. The 10% of nodes with no prediction contribute 0.4 cycles of that, so the predicted 90% must average (4 cycles − 0.4 cycles) / 0.9 = 4 cycles each. A predicted node costs 1 cycle with probability <em>q</em> and 17 cycles otherwise, so its average is 17 cycles − <em>q</em> × 16 cycles. Setting that to 4 cycles and solving for <em>q</em>:<div class="math chain"><span>\\(\\displaystyle q = \\frac{17\\ \\text{cycles} - 4\\ \\text{cycles}}{16\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\frac{13}{16} \\)</span><span>\\(\\displaystyle = \\mathbf{81.25\\%} \\)</span></div></li><li><strong>What it shows.</strong> On a load whose latency is the whole critical path, a correct prediction saves 3 cycles and a wrong one costs 13 extra, so even 81% accuracy pays. On a load whose latency is hidden anyway, a correct prediction saves nothing and every wrong one costs a flush, so the break-even accuracy is 100%. That is why value predictors demand very high confidence before they predict at all.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague measures 80% load value locality at a history depth of 16 on your team's workload and projects a large IPC gain from load value prediction. What is wrong with that projection, and what would you measure instead?</p>`,
        a: `<p>Several gaps between value locality and IPC:</p><ul><li><strong>Depth 16 assumes a perfect choice</strong> among 16 values. A real predictor must pick one, so achievable coverage is closer to depth-1 locality unless it uses context, such as branch history, to choose.</li><li><strong>Locality isn't criticality.</strong> Only loads whose latency is on the critical path gain anything. A highly predictable load whose consumers have slack gains nothing, and Amdahl's law caps the gain at the share of run time spent waiting on load values.</li><li><strong>Confidence cuts coverage.</strong> A wrong value costs a flush, so the predictor only predicts loads above a strict confidence threshold, which leaves out much of the measured locality.</li><li><strong>Mispredictions cost cycles</strong> and so do the structural effects, such as dependents that issue early and hold scheduler entries until the value is verified.</li><li><strong>The core may already hide the latency.</strong> A wide out-of-order core overlaps much load latency on its own, so its gain is smaller than an in-order core's.</li></ul><p>What to measure instead: the fraction of dynamic loads on the critical path (or the cycles that critical loads' consumers wait), the predictable fraction of <em>those</em> loads at the accuracy a real confidence scheme reaches, and a timing simulation with a realistic predictor and flush penalty.</p>`
      }
    ]
  }
},
{
  id: "ldp-lvp-stride",
  region: "ldp",
  title: "Last-Value and Stride Predictors",
  sections: [
    { id: "unit", label: "The LVP Unit, Table by Table" },
    { id: "configs", label: "Four Configurations" },
    { id: "lct", label: "How Well the LCT Sorts Loads" },
    { id: "stride", label: "Adding a Stride" },
    { id: "two-delta", label: "Two-Delta Stride" },
    { id: "catches", label: "What Each Predictor Catches" },
    { id: "confidence", label: "Confidence: Coverage Versus Accuracy" },
    { id: "context", label: "Toward Context-Based Prediction" }
  ],
  body: `
<p>The <a href="#/ldp-why">previous page</a> showed that loads have value locality and named the three parts of Lipasti, Wilkerson, and Shen's load value prediction unit. This page builds that unit in full, then follows the first step past it: predicting a value as the last one plus a stride. It draws on four papers:</p>
<ul>
<li>Lipasti, Wilkerson, and Shen (ASPLOS 1996), for the load unit and its configurations.</li>
<li>Lipasti and Shen (MICRO 1996), which extends the same design to every register-writing instruction.</li>
<li>Gabbay and Mendelson (ACM TOCS 1998), for the stride predictor and its measurements.</li>
<li>Sazeides and Smith (MICRO 1997), which compares last-value, stride, and context-based prediction on the same footing.</li>
</ul>

<h3 id="sec-unit">The LVP Unit, Table by Table</h3>
<p>The unit has three structures. Two are indexed by the load's PC at fetch, and one is searched by the load's data address after it is computed.</p>
<p>The <strong>load value prediction table (LVPT)</strong> holds the value each load returned last time. It is direct-mapped, indexed by the low-order bits of the load's PC, and <em>not tagged</em>. Two loads that map to one entry share it, which can help (both load the same constant) or hurt (each overwrites the other's value). The paper reserves a full 64 bits per entry, while noting that most loads produce 32 bits or fewer, so a real design could pack entries more tightly.</p>
<p>The <strong>load classification table (LCT)</strong> decides whether to use the LVPT's value. It is a direct-mapped table of <em>n</em>-bit saturating counters, also indexed by low PC bits. A counter goes up when the LVPT's value turns out right and down when it turns out wrong, and its state picks one of three classes:</p>
<ul>
<li><strong>2-bit counter:</strong> states 0 and 1 mean "don't predict", state 2 means "predict", and state 3 means "constant".</li>
<li><strong>1-bit counter:</strong> state 0 means "don't predict" and state 1 means "constant". There is no plain "predict" class.</li>
</ul>
<p>The paper compares the pair to branch prediction: the LCT plays the direction predictor's role (whether to act), and the LVPT plays the BTB's (what value to use).</p>
<p>The <strong>constant verification unit (CVU)</strong> handles loads the LCT calls constant. When such a load executes, its data address, concatenated with its LVPT index, goes into a small fully associative table. Every store searches the CVU by address and removes any matching entries. So when a later instance of the load finds its address and index in the CVU, no store has written that location since the value was last read, and the LVPT's value must equal memory. That load needs no cache access to verify its prediction. If there is no match, the load is demoted from constant to merely predictable and is verified the usual way.</p>
<p>The paper's pipeline walk (its Figure 3):</p>
<ol>
<li><strong>Fetch:</strong> the load's PC indexes the LVPT and the LCT in parallel. The LCT says whether to predict, and the LVPT supplies the value.</li>
<li><strong>Dispatch:</strong> a predicted value is forwarded to the load's dependents, which can issue at once. On the PowerPC 620 model, values travel on the rename busses, and dependents keep their reservation stations until the load is verified.</li>
<li><strong>Execute:</strong> once the address is generated, the cache access and the CVU search run in parallel.</li>
<li><strong>Verify:</strong> the returned value is compared with the predicted one. Dependents either complete or reissue with the real value, and the LVPT and LCT are updated.</li>
</ol>
<p>One timing detail limits the CVU. Its search can't finish early enough to stop the cache access from starting, so on the 620 model a CVU match only saves anything when the access would otherwise retry, after a bank conflict or a cache miss. On the in-order Alpha 21164 model, which can't predict past an L1 miss at all, the CVU is what lets constant loads proceed despite a miss.</p>
<p>The worst-case cost of a wrong prediction on the 620 model is one extra cycle, because the value compare takes a cycle beyond the 2-cycle load latency, plus any structural hazards the early, wrong issue caused. Even a correct prediction can cost a little, since dependents hold their reservation stations one cycle longer than without prediction. On the 21164 model, a wrong prediction squashes all eight instructions in flight and reissues them from a reissue buffer, a single-cycle penalty. These penalties are small because both cores verify the value before anything commits. Later designs that use deeper speculation pay far more, which is the subject of page 5 in this region.</p>

<h3 id="sec-configs">Four Configurations</h3>
<p>The paper's Table 2 defines four LVP unit configurations:</p>
<div class="tbl"><table>
<tr><th>Config</th><th>LVPT entries</th><th>Depth</th><th>LCT entries</th><th>LCT bits</th><th>CVU</th></tr>
<tr><td>Simple</td><td>1024</td><td>1</td><td>256</td><td>2</td><td>32</td></tr>
<tr><td>Constant</td><td>1024</td><td>1</td><td>256</td><td>1</td><td>128</td></tr>
<tr><td>Limit</td><td>4096</td><td>16, ideal pick</td><td>1024</td><td>2</td><td>128</td></tr>
<tr><td>Perfect</td><td>ideal</td><td>ideal</td><td>ideal</td><td>ideal</td><td>0</td></tr>
</table></div>
<p>The CVU column's header in the paper reads "bits/entry", but the values read as entry counts. A CVU entry holds a data address and an LVPT index, which doesn't fit in 32 bits.</p>
<ul>
<li><strong>Simple</strong> is the buildable baseline. Its LVPT is 1024 entries × 8 B = 8 KB, and its LCT is 256 entries × 2 bits = 64 B. The LCT has a quarter as many entries as the LVPT, so each counter is shared by the loads of four LVPT entries.</li>
<li><strong>Constant</strong> is just as buildable. Its 1-bit LCT has only "don't predict" and "constant", so it predicts only loads it expects the CVU to verify, and it has a 128-entry CVU to hold them. On the 620 it gave the same geometric-mean speedup as Simple (1.03), which is one reason the 21164 runs left it out.</li>
<li><strong>Limit</strong> is not buildable. It keeps the last 16 values per load and assumes a perfect way to pick the right one, so it measures how much a deeper history could give.</li>
<li><strong>Perfect</strong> predicts every load correctly but classifies none as constant, so it has no CVU and gets no bandwidth savings.</li>
</ul>
<p>The previous page's speedup table comes from these four. The bandwidth effect comes from the CVU: loads verified as constant were 6% of dynamic loads on the PowerPC with Simple and 11% with Limit, and 12% and 18% on the Alpha (geometric means, Table 4).</p>

<h3 id="sec-lct">How Well the LCT Sorts Loads</h3>
<p>The LCT has two jobs, and Table 3 scores each one separately:</p>
<ul>
<li><strong>Unpredictable hit rate:</strong> of the loads the LVPT would get wrong, the share the LCT marks as unpredictable. Missing one costs a misprediction.</li>
<li><strong>Predictable hit rate:</strong> of the loads the LVPT would get right, the share the LCT marks as predictable. Missing one costs a lost opportunity.</li>
</ul>
<p>Geometric means over the 17 benchmarks:</p>
<div class="tbl"><table>
<tr><th>ISA and configuration</th><th>Unpredictable loads caught</th><th>Predictable loads caught</th></tr>
<tr><td>PowerPC, Simple</td><td>90%</td><td>81%</td></tr>
<tr><td>PowerPC, Limit</td><td>75%</td><td>90%</td></tr>
<tr><td>Alpha, Simple</td><td>86%</td><td>78%</td></tr>
<tr><td>Alpha, Limit</td><td>81%</td><td>90%</td></tr>
</table></div>
<p>What the table shows:</p>
<ul>
<li><strong>Simple leans toward caution.</strong> It catches most bad loads but passes up about a fifth of the good ones.</li>
<li><strong>Limit leans the other way.</strong> It catches 90% of good loads on both ISAs, but lets more bad ones through, a quarter of them on PowerPC. The paper doesn't explain the shift. One plausible reading is that with 16 values and a perfect choice, most loads are right most of the time, so counters sit high and the occasional miss happens while the counter still says "predict".</li>
<li><strong>Per benchmark the spread is wide.</strong> On PowerPC with Limit, gawk's unpredictable hit rate is 44% and cc1-271's is 58%, while compress reaches 97%.</li>
</ul>
<p>Two later measurements tell the same story. Lipasti and Shen (MICRO 1996) tried six classification tables for all register writes, with 256 or 1024 entries and 1, 2, or 3 bits. The 1024-entry 3-bit table was best at finding predictable instructions, but they chose 1024 entries of 2 bits, which was better at spotting unpredictable ones and a third cheaper. Their 3-bit counters predicted in states 2 to 7, which favored predicting and hurt the unpredictable hit rate. Gabbay and Mendelson's 2-bit counters removed almost 94% of mispredictions and kept 92% of correct predictions on their integer benchmarks.</p>
<p>These rates aren't the accuracy of the predictions that get made. That depends on how many loads the LVPT gets right in the first place.</p>
<div class="example"><div class="ex-label">Example · From LCT Hit Rates to Prediction Accuracy</div>
<p>Take a program in which the LVPT's last value is right for a share \\(p = 0.5\\) of dynamic loads, typical of the depth-1 value locality the paper found in integer programs. Combine it with the PowerPC Simple geometric means: the LCT passes a share \\(h_p = 0.81\\) of right loads and stops a share \\(h_u = 0.90\\) of wrong ones. (Mixing these averages is an illustration, not a result from the paper.)</p>
<p>The <strong>coverage</strong> \\(c\\) is the share of all loads that get a prediction: the right loads it passes plus the wrong loads it fails to stop.</p>
<div class="math chain"><span>\\(\\displaystyle c = p\\, h_p + (1 - p)(1 - h_u) \\)</span><span>\\(\\displaystyle = 0.5 \\times 0.81 + 0.5 \\times (1 - 0.90) \\)</span><span>\\(\\displaystyle = 0.405 + 0.05 \\)</span><span>\\(\\displaystyle = 0.455 \\)</span></div>
<p>The <strong>accuracy</strong> \\(a\\) is the share of those predictions that are right.</p>
<div class="math chain"><span>\\(\\displaystyle a = \\frac{p\\, h_p}{c} \\)</span><span>\\(\\displaystyle = \\frac{0.405}{0.455} \\)</span><span>\\(\\displaystyle \\approx 0.890 \\)</span></div>
<p>Without the LCT, predicting every load would give 100% coverage at 50% accuracy. With it, about 46% of loads are predicted at about 89% accuracy. About 11% of predictions are still wrong, and the next sections show where those come from.</p>
</div>

<h3 id="sec-stride">Adding a Stride</h3>
<p>A last-value predictor only catches a value that repeats. Many values instead change by the same amount each time: a loop counter kept in memory, an array index, or a pointer that walks an array of records. Gabbay and Mendelson call this <strong>stride value predictability</strong>: the next value equals the last value plus a fixed delta, where the delta is the difference between the two most recent values.</p>
<p>Their <strong>stride predictor</strong> adds one field per entry. Each entry holds a tag, the last value, and a stride, and it predicts last value + stride. After each instance, the stride becomes the new value minus the old one. A constant is just stride 0, so in principle the stride predictor catches everything the last-value predictor does, plus strides. Unlike the ASPLOS LVPT, their tables are tagged and unbounded, and they are updated right after each prediction, so the numbers below are idealized.</p>
<p>On SPEC95 (SPARC, gcc 2.7.2), their Table 3.2 gives:</p>
<div class="tbl"><table>
<tr><th>Instructions</th><th>Stride</th><th>Last value</th></tr>
<tr><td>Integer loads, average</td><td>47.66%</td><td>50.22%</td></tr>
<tr><td>Integer ALU, average</td><td>61.12%</td><td>52.77%</td></tr>
<tr><td>Integer ALU, m88ksim</td><td>95.86%</td><td>75.88%</td></tr>
</table></div>
<p>What it shows:</p>
<ul>
<li><strong>On integer loads, the stride predictor lost.</strong> The paper's explanation is that integer loads barely show stride predictability, so the extra field isn't worth its cost for them. The next section shows a second reason: a stride that is always updated pays twice for every value change.</li>
<li><strong>On ALU results, it won,</strong> because add and subtract instructions, especially with immediates, produce strides directly.</li>
<li><strong>Floating-point programs show the gap most.</strong> In their compute phase, ALU instructions averaged 95% with the stride predictor and 23% with last value. Integer loads in those programs, which also follow strides there, averaged 63% against 37%.</li>
<li><strong>Non-zero strides were a minority of correct predictions:</strong> 16.48% on the integer benchmarks and 43.06% in the floating-point compute phase. Most of what a stride predictor gets right, a last-value predictor would get too.</li>
</ul>
<p>Where strides do matter, they matter a lot. In the paper's idealized machine with a 40-instruction window, a stride predictor raised m88ksim's ILP from about 7 to 34, while last value reached 13. That 34 needed what they call eager mode, which predicts each in-flight copy of a loop instruction, not just one. In scalar mode the stride predictor reached only 20. A stride is useful exactly when several instances are in flight, so each one needs its own prediction.</p>

<h3 id="sec-two-delta">Two-Delta Stride</h3>
<p>The simple stride predictor updates its stride after every instance. That is fragile. Take a load inside a nested loop that reads 100, 108, 116 and then starts over:</p>
<div class="tbl"><table>
<tr><th>Instance</th><th>Real value</th><th>Last value predicts</th><th>Simple stride predicts</th><th>Two-delta predicts</th></tr>
<tr><td>3</td><td>100</td><td>116 (wrong)</td><td>124 (wrong)</td><td>124 (wrong)</td></tr>
<tr><td>4</td><td>108</td><td>100 (wrong)</td><td>84 (wrong)</td><td>108 (right)</td></tr>
<tr><td>5</td><td>116</td><td>108 (wrong)</td><td>116 (right)</td><td>116 (right)</td></tr>
</table></div>
<p>Instances 0 to 2 (100, 108, 116) have trained all three, and the pattern above repeats on every later pass. At instance 3 the sequence restarts and every predictor misses. The simple stride predictor then sets its stride to 100 − 116 = −16 and predicts 100 − 16 = 84, so it misses a second time, on a value that follows the old stride perfectly.</p>
<p>The <strong>two-delta</strong> method fixes this. Sazeides and Smith credit it to Eickemeyer and Vassiliadis (1993), who used it for load addresses. It keeps two strides per entry:</p>
<ul>
<li><strong>s1</strong> is always set to the newest delta.</li>
<li><strong>s2</strong> is the stride used to predict. It changes only when the newest delta equals s1, meaning the same delta has shown up twice in a row.</li>
</ul>
<p>At instance 3 the delta is −16, which differs from s1 = 8, so s2 stays 8, and the next prediction is 100 + 8 = 108. One odd delta can't change the prediction stride, and a real change in stride is adopted after it appears twice. That cuts the misses on a repeating stride sequence from two per pass to one. Sazeides and Smith list another fix, from González and González (1997), which changes the stride only while a saturating counter is below a threshold, with the same effect on repeating strides.</p>
<p>The same thing happens when a constant changes once, say from 7 to 9. Last value misses once. A simple stride predictor misses on the first 9 and then predicts 9 + 2 = 11 for the second, missing twice. Two-delta misses once, like last value. Among the loads a last-value predictor gets right, many are constants that change now and then, which may be part of why Gabbay and Mendelson's simple stride predictor fell behind last value on integer loads.</p>

<h3 id="sec-catches">What Each Predictor Catches</h3>
<p>Sazeides and Smith classify value sequences into constant, stride, non-stride, and repeating versions of the stride and non-stride sequences. They score each predictor by its <strong>learning time</strong> (values seen before the first correct prediction) and <strong>learning degree</strong> (the share correct after that). Applied to the values loads return:</p>
<div class="tbl"><table>
<tr><th>Load returns</th><th>Last value</th><th>Two-delta stride</th><th>Context-based (FCM, order o)</th></tr>
<tr><td>A constant: a flag, a spill reload, a jump table base</td><td>Yes, after 1 value</td><td>Yes, after 1 value (stride 0)</td><td>Yes, after o values</td></tr>
<tr><td>A counter kept in memory, +1 per iteration</td><td>No</td><td>Yes, after 2 values</td><td>No, it never repeats</td></tr>
<tr><td>Pointers into a pool, walked in allocation order</td><td>No</td><td>Yes, the pointers follow the node size</td><td>Only once the walk repeats</td></tr>
<tr><td>The same stride run again in a nested loop, period p</td><td>No</td><td>(p − 1)/p of values, 1 miss per pass</td><td>All, after p + o values</td></tr>
<tr><td>Pointers in a list whose nodes were freed and reused</td><td>No</td><td>No</td><td>Only if the same order repeats</td></tr>
<tr><td>Random data: hashes, compressed input</td><td>No</td><td>No</td><td>No</td></tr>
</table></div>
<p>The last row is the confidence counter's job. No predictor gets random data right, so the best outcome is that it never predicts it.</p>
<p>Sazeides and Smith also measured the predictors directly. They used SimpleScalar on integer SPEC95 compiled at optimization level O3, predicting every register write, with unbounded, unaliased tables updated immediately:</p>
<ul>
<li>Last value (always updated): about 23% to 61%, averaging about 40%.</li>
<li>Two-delta stride: about 38% to 80%, averaging about 56%.</li>
<li>FCM of order 3: about 56% to over 90%, averaging 78%.</li>
</ul>
<p>Loads were among the harder instructions to predict, and add and subtract among the easiest, which matches Gabbay and Mendelson.</p>

<h3 id="sec-confidence">Confidence: Coverage Versus Accuracy</h3>
<p>Every predictor on this page pairs a value table with a saturating counter per entry. The counter isn't there to improve the value. It decides when to use it, and that decision trades two quantities:</p>
<ul>
<li><strong>Coverage:</strong> the share of dynamic loads that get a prediction.</li>
<li><strong>Accuracy:</strong> the share of predictions that are right.</li>
</ul>
<p>A lower threshold, or a narrower counter, predicts sooner after a run of hits and keeps predicting through occasional misses. Coverage goes up and accuracy goes down. A higher threshold, or a wider counter that needs more hits to climb, does the reverse. The Simple-versus-Limit split and the 2-bit-versus-3-bit choice above are this trade-off.</p>
<p>The right setting depends on what each outcome is worth. Say a correct prediction saves \\(B\\) cycles and a wrong one costs \\(C\\) cycles more than not predicting. A prediction made at accuracy \\(a\\) pays off on average when:</p>
<div class="math chain"><span>\\(\\displaystyle a\\, B > (1 - a)\\, C \\)</span><span>\\(\\displaystyle \\iff a > \\frac{C}{B + C} \\)</span></div>
<ul>
<li><strong>Cheap misses allow loose confidence.</strong> On the 620, a wrong value cost about one cycle plus any structural hazards, so \\(C\\) was small next to the latency a correct one saved, and a 2-bit counter that predicts at state 2 was enough.</li>
<li><strong>Expensive misses need tight confidence.</strong> If a wrong value means a pipeline flush, \\(C\\) is many times \\(B\\), and the break-even accuracy climbs toward 100%. In the previous page's linked-list problem, \\(B\\) = 3 cycles and \\(C\\) = 13 cycles give 13/16 = 81.25%. For a load whose latency is hidden anyway, \\(B\\) is 0 and no accuracy short of 100% pays.</li>
<li><strong>Coverage multiplies the gain.</strong> The saving per load is the coverage times the expected gain per prediction, so a very strict threshold that predicts almost nothing gains almost nothing, however accurate it is.</li>
</ul>
<p>A counter can't fix a predictable miss. In the nested-loop example above, two-delta stride misses at the same point on every pass. If the counter sits high, it still predicts the miss on every pass. If it sits at the threshold, the miss drops it below, and the correct prediction after it is lost too. Only a predictor that knows where in the sequence it is can skip it, which is what context-based prediction adds. How far real designs push confidence, and how they check and recover, is page 5 in this region.</p>

<h3 id="sec-context">Toward Context-Based Prediction</h3>
<p>Sazeides and Smith's <strong>finite context method (FCM)</strong> predictor borrows from text compression. An order-<em>k</em> FCM looks at the last <em>k</em> values an instruction produced, its context, and keeps a count of each value that has followed that context. It predicts the value with the highest count. A last-value predictor is the degenerate case: an order-0 FCM that keeps one value. Their results point at three things:</p>
<ul>
<li><strong>FCM sees patterns that computation can't.</strong> About 18% of predictions were right under none of the three predictors (last value, two-delta stride, and order-3 FCM), about 40% under all three, and over 20% only under FCM. Last value and stride together caught under 5% of the correct predictions FCM missed, so adding last value to a stride or FCM predictor gains almost nothing.</li>
<li><strong>The gain is concentrated.</strong> About 20% of the static instructions on which FCM beat stride accounted for about 97% of its improvement. The authors suggest a hybrid: stride for most instructions, FCM for the few that need it.</li>
<li><strong>FCM learns slowly but well.</strong> On a repeating sequence of period p it must see p + o values before it predicts, but then it is right every time, where a stride predictor misses on every pass.</li>
</ul>
<p>Their FCM assumes unbounded tables keyed by exact value histories, which hardware can't build. Page 3 in this region, VTAGE and EVES, follows how later predictors keep the idea of predicting from context but take the context from branch history in TAGE-style tables, and pair it with a stride component like the one on this page.</p>
<p class="refs">References: Lipasti, Wilkerson, and Shen, "Value Locality and Load Value Prediction," ASPLOS 1996 · Lipasti and Shen, "Exceeding the Dataflow Limit via Value Prediction," MICRO 1996 · Gabbay and Mendelson, "Using Value Prediction to Increase the Power of Speculative Execution Hardware," ACM TOCS 1998 · Sazeides and Smith, "The Predictability of Data Values," MICRO 1997</p>`,
  practice: {
    guided: [
      {
        q: `<p>Which value predictor should guard the <code>ptrs[j]</code> load below, and how many cycles per load does each option save or lose in steady state?</p><p>Given:</p><ul><li>The loop is <code>for (r = 0; r &lt; R; r++) for (j = 0; j &lt; 8; j++) sum += *ptrs[j];</code>, and R is large</li><li><code>ptrs</code> holds 8 pointers to consecutive 64 B lines of a buffer: <code>ptrs[j]</code> = 0x1000 + 64 B × j</li><li>The core is Golden Cove-class (Intel Alder Lake P-core) with an L1D load-to-use latency of 5 cycles, and every <code>ptrs[j]</code> load hits in L1</li><li>The 5-cycle wait on each <code>ptrs[j]</code> load is on the critical path, so a correct prediction saves 5 cycles</li><li>A wrong prediction is found when the real value returns and costs a 17-cycle flush and refill on top of the 5-cycle wait</li><li>The three candidates, each with one entry for this load and no aliasing:<ul><li>Last value</li><li>Simple stride: predicts last value + stride, and the stride is set to the newest delta after every load</li><li>Two-delta stride: s1 is set to the newest delta after every load, and the prediction stride s2 is set to s1 only when the newest delta equals s1</li></ul></li><li>Confidence: a 2-bit saturating counter per entry (0 to 3), incremented when the predictor's value matches the real one and decremented otherwise</li><li>The counter and the value state are updated after every load, predicted or not, before the next instance looks them up</li><li>A prediction is used when the counter is 2 or 3 at lookup</li><li>Each load's cost is independent of the others</li></ul>`,
        a: `<ol class="steps"><li><strong>Last value.</strong> Every <code>ptrs[j]</code> differs from the one before, including the jump from 0x11C0 back to 0x1000, so the last value is always wrong. The counter falls to 0 and stays there, so the load is never predicted. It saves and loses nothing.<div class="math chain"><span>\\(\\displaystyle S_{\\text{LV}} = 0\\ \\text{cycles/load} \\)</span></div></li><li><strong>Simple stride, value pattern.</strong> Within a pass the stride is 64 B. At <code>j</code> = 0 the predictor expects 0x11C0 + 64 B = 0x1200 but gets 0x1000, a miss. It sets the stride to 0x1000 − 0x11C0 = −448 B and predicts 0x1000 − 448 B = 0xE40 for <code>j</code> = 1, a second miss. The stride returns to 64 B, and <code>j</code> = 2 to 7 are right. Per pass: 2 misses, then 6 hits.</li><li><strong>Simple stride, counter.</strong> Before the first miss the counter is at 3 after six hits. It predicts and is wrong (to 2), predicts and is wrong again (to 1), skips <code>j</code> = 2 because 1 is below the threshold (back to 2), then predicts <code>j</code> = 3 to 7 correctly. Per pass of 8 loads that is 5 correct and 2 wrong predictions.<div class="math chain"><span>\\(\\displaystyle S_{\\text{stride}} = \\frac{5 \\times 5\\ \\text{cycles} - 2 \\times 17\\ \\text{cycles}}{8\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = \\frac{25\\ \\text{cycles} - 34\\ \\text{cycles}}{8\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = \\mathbf{-1.125}\\ \\textbf{cycles/load} \\)</span></div></li><li><strong>Two-delta, value pattern.</strong> At <code>j</code> = 0 it also predicts 0x1200 and misses. The delta −448 B differs from s1 = 64 B, so s1 becomes −448 B but s2 stays 64 B, and <code>j</code> = 1 is predicted as 0x1000 + 64 B = 0x1040, a hit. The delta 64 B now differs from s1 = −448 B, so s1 returns to 64 B, s2 stays 64 B, and every later load in the pass is right. Per pass: 1 miss, then 7 hits.</li><li><strong>Two-delta, counter.</strong> The counter is at 3 before the miss, drops to 2, and 2 still predicts, so all 8 loads are predicted: 7 correct and 1 wrong.<div class="math chain"><span>\\(\\displaystyle S_{\\text{2-delta}} = \\frac{7 \\times 5\\ \\text{cycles} - 1 \\times 17\\ \\text{cycles}}{8\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = \\frac{35\\ \\text{cycles} - 17\\ \\text{cycles}}{8\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = \\mathbf{2.25}\\ \\textbf{cycles/load} \\)</span></div></li><li><strong>Break-even accuracy.</strong> A prediction pays when accuracy times the 5 cycles saved beats the miss rate times the 17 cycles lost.<div class="math chain"><span>\\(\\displaystyle a_{\\text{min}} = \\frac{17\\ \\text{cycles}}{5\\ \\text{cycles} + 17\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\frac{17}{22} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{77.3\\%} \\)</span></div></li><li><strong>The verdict.</strong> Two-delta predicts at 7/8 = 87.5% accuracy, above break-even, and saves 2.25 cycles per load. The simple stride predictor predicts at 5/7 ≈ 71.4%, below break-even, and loses 1.125 cycles per load, worse than not predicting at all. Last value is harmless but useless. The two stride predictors differ only in how they update the stride, which is worth 3.375 cycles per load here. The remaining miss per pass is perfectly regular, but no counter can skip it, because the counter doesn't know <code>j</code> = 0 is coming. A context-based predictor could.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your two-delta stride value predictor gets a hot load right 99% of the time in a trace study, but in your cycle-level model the same load is almost never predicted. What is going on, and how would you change the predictor?</p><p>Given:</p><ul><li>The load is <code>key[i]</code> in <code>for (i = 0; i &lt; n; i++)</code>, and the array holds sorted IDs that increase by 4 each element</li><li>The trace study updates each predictor entry right after its lookup</li><li>The cycle model updates the entry, both its value state and its 2-bit confidence counter, when the load retires, about 40 cycles after the lookup</li><li>The loop starts a new iteration every 2 cycles, and n is large</li><li>Predictions are used at counter values 2 and 3</li></ul>`,
        a: `<p>The trace study assumes each lookup sees the value of the instance just before it. The cycle model doesn't. With about 40 cycles from lookup to retire and a new iteration every 2 cycles, about 40 cycles / 2 cycles per iteration = 20 later instances look up the entry before a given instance updates it.</p><ul><li><strong>Every prediction is stale.</strong> An instance looking up the entry sees the last <em>retired</em> value, about 20 iterations old, and predicts that + 4. The real value is about 20 × 4 = 80 above the retired one, so the prediction is about 76 short.</li><li><strong>The stride still trains correctly.</strong> Retired values arrive in order, 4 apart, so s1 and s2 settle at 4. The value table looks healthy.</li><li><strong>The counter hides the problem.</strong> Each retiring instance finds its prediction was wrong and decrements the counter. After a few misses it sits below 2, so the predictor stops predicting this load. What shows up is a coverage loss, not a burst of mispredictions, which is why it is easy to miss.</li><li><strong>Last value on a constant would be fine.</strong> Every in-flight instance of a constant load has the same value, so staleness doesn't matter. Strides are hurt exactly because each in-flight instance needs a different value.</li></ul><p>Fixes:</p><ul><li><strong>Speculative update.</strong> At lookup, write the predicted value into a speculative last-value field, so the next instance predicts from it. Keep the retired copy, and on a flush restore the speculative field from it.</li><li><strong>In-flight count.</strong> Keep a per-entry count of instances between lookup and retire, and predict last retired value + (count + 1) × stride. Increment at lookup, decrement at retire, and repair the count on a flush.</li><li><strong>Train confidence on the corrected prediction,</strong> not the stale one, or the counter stays low after the fix.</li></ul><p>Either fix makes one wrong prediction poison the predictions after it until it is caught, so the recovery path has to reset the speculative state. That is the eager mode Gabbay and Mendelson found necessary for strides to pay off: each in-flight copy of a loop's instruction needs its own prediction.</p>`
      }
    ]
  }
}
]);
