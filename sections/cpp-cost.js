/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   What Each Feature Costs: a cost model of C++ features on real cores.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-cost",
  region: "cpph",
  title: "What Each Feature Costs",
  sections: [{ id: "stack-heap", label: "Stack Versus Heap" }, { id: "dispatch", label: "Virtual Versus Template Dispatch" }, { id: "inline", label: "Inlining and What Blocks It" }, { id: "eh", label: "The Cost of Exceptions" }, { id: "containers", label: "Containers Compared" }, { id: "false-sharing", label: "False Sharing" }, { id: "branches", label: "Branch Mispredictions in Dispatch" }],
  body: `
<h3 id="sec-stack-heap">Stack Versus Heap</h3>
<p>Being written.</p>
<h3 id="sec-dispatch">Virtual Versus Template Dispatch</h3>
<p>Being written.</p>
<h3 id="sec-inline">Inlining and What Blocks It</h3>
<p>Being written.</p>
<h3 id="sec-eh">The Cost of Exceptions</h3>
<p>Being written.</p>
<h3 id="sec-containers">Containers Compared</h3>
<p>Being written.</p>
<h3 id="sec-false-sharing">False Sharing</h3>
<p>Being written.</p>
<h3 id="sec-branches">Branch Mispredictions in Dispatch</h3>
<p>Being written.</p>
`,
  practice: {
    guided: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }],
    interview: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }]
  }
}
]);
