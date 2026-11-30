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
<li>Why Predict Load Values and Addresses: value locality, which loads are predictable, and the limit studies.</li>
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
}, []);
