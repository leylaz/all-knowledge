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
<li>Last-Value and Stride Predictors: the first value predictors and their confidence counters.</li>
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
}
]);
