/* The page index the site starts from. The browser loads js/manifest.js,
   which holds only names, titles, and section lists, and fetches a sections/
   file the first time one of its pages is touched (js/site.js). This module
   builds that file. `node tools/stamp.js` writes it, and check.js fails while
   it is out of date. Not published. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");

/* Every notes file, in display order: this decides region and page order. */
const FILES = [
  "sections/instruction-sets.js",
  "sections/pipeline-stages.js",
  "sections/front-end.js",
  "sections/out-of-order-core.js",
  "sections/register-renaming.js",
  "sections/scheduling-execution.js",
  "sections/memory-ordering.js",
  "sections/dependence-prediction.js",
  "sections/load-prediction.js",
  "sections/computer-arithmetic.js",
  "sections/memory-hierarchy.js",
  "sections/sram.js",
  "sections/dram.js",
  "sections/cache-tradeoffs.js",
  "sections/virtual-memory.js",
  "sections/tlb-shootdowns.js",
  "sections/shootdown-triggers.js",
  "sections/shootdown-latency.js",
  "sections/cache-coherence.js",
  "sections/interconnects.js",
  "sections/performance-analysis.js",
  "sections/stalls-bottlenecks.js",
  "sections/profiling-with-perf.js",
  "sections/real-processors.js",
  "sections/c-language.js",
  "sections/cpp-construction.js",
  "sections/cpp-objects.js",
  "sections/cpp-ctor.js",
  "sections/cpp-member-init.js",
  "sections/cpp-member-order.js",
  "sections/cpp-delegate.js",
  "sections/cpp-init-forms.js",
  "sections/cpp-parens.js",
  "sections/cpp-braces.js",
  "sections/cpp-explicit.js",
  "sections/cpp-memory.js",
  "sections/cpp-elision.js",
  "sections/cpp-copies.js",
  "sections/cpp-lifetime.js",
  "sections/cpp-heap.js",
  "sections/cpp-malloc.js",
  "sections/cpp-smart.js",
  "sections/cpp-under-hood.js",
  "sections/cpp-heap-growth.js",
  "sections/cpp-containers.js",
  "sections/cpp-nodes.js",
  "sections/cpp-hash.js",
  "sections/cpp-deque.js",
  "sections/hot-path-structures.js",
  "sections/hot-design.js",
  "sections/hot-method.js",
  "sections/hot-table.js",
  "sections/hot-lru.js",
  "sections/hot-packed.js",
  "sections/hot-weighted.js",
  "sections/hot-chunk.js",
  "sections/hot-queue.js",
  "sections/hot-k-smallest.js",
  "sections/hot-sweep.js",
  "sections/hot-rollup.js",
  "sections/hot-window.js",
  "sections/cpp-dispatch-cost.js",
  "sections/cpp-dispatch.js",
  "sections/cpp-templates.js",
  "sections/cpp-exceptions.js",
  "sections/cpp-runtime.js",
  "sections/cpp-cost.js",
  "sections/cpp-stl.js",
  "sections/c-concurrency.js",
  "sections/cpp-orders.js",
  "sections/cpp-atomics.js",
  "sections/cpp-condvar.js",
  "sections/avx-simd.js",
  "sections/gpu-kernels.js",
  "sections/threads-and-launches.js",
  "sections/gpu-hierarchy-motion.js",
  "sections/cuda-cores-sm.js",
  "sections/warps-simt.js",
  "sections/gpu-memory-system.js",
  "sections/gpus-ai-workloads.js",
  "sections/gpu-performance-modeling.js",
  "sections/kernel-entry.js",
  "sections/processes-and-threads.js",
  "sections/os-memory-management.js",
  "sections/files-and-io.js",
  "sections/low-latency-systems.js",
  "sections/compilers.js",
  "sections/software-stack.js",
  "sections/fabrication.js",
  "sections/circuits.js",
  "sections/eda-stack.js",
  "sections/verification.js",
  "sections/neural-generative-models.js",
  "sections/language-models.js",
  "sections/ai-accelerators.js",
  "sections/ai-systems.js",
  "sections/todo-list.js",
  "sections/calendar.js",
  "coding/interview.js",
  "sections/interview-prep.js",
  "sections/resume-prep.js",
  "sections/exponentials-logarithms.js",
  "sections/sums-and-series.js",
  "sections/probability.js",
  "sections/statistics-for-measurement.js",
  "sections/markov-chains.js",
  "sections/queueing.js"
];
/* Files that must run before another one. */
const NEEDS = {
  "sections/interview-prep.js": ["coding/interview.js"],
  "sections/resume-prep.js": ["sections/interview-prep.js"]
};

/* Runs js/site.js and the notes files in one context, the way the browser
   would with every file loaded. `run` can replace how a file is run. */
function loadNotes(ctx, run) {
  run = run || (f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8") +
    (f === "js/site.js" ? "\n;globalThis.REGIONS = REGIONS; globalThis.NOTES = NOTES; globalThis.TABS = TABS;" : ""), ctx, { filename: f }));
  run("js/site.js");
  const fileOf = new Map();
  for (const f of FILES) {
    run(f);
    /* New entries can land mid-list (addPages with `after`). */
    for (const x of [...ctx.REGIONS, ...ctx.NOTES]) if (!fileOf.has(x)) fileOf.set(x, f);
  }
  return fileOf;
}

function build(stamp, ctx, fileOf) {
  if (!ctx) { ctx = vm.createContext({ console, window: {}, document: undefined }); fileOf = loadNotes(ctx); }
  const stub = (x, keys) => {
    const o = {};
    for (const k of keys) if (x[k] !== undefined) o[k] = x[k];
    if (x.practice) o.practice = true;
    o.file = fileOf.get(x);
    return "    " + JSON.stringify(o);
  };
  return `/* Generated by tools/stamp.js from the notes files. Don't edit. */
loadManifest({
  files: {
${FILES.map(f => `    ${JSON.stringify(f)}: ${JSON.stringify({ v: stamp(f), needs: NEEDS[f] })}`).join(",\n")}
  },
  regions: [
${ctx.REGIONS.map(r => stub(r, ["id", "name", "cap", "mini", "sections"])).join(",\n")}
  ],
  notes: [
${ctx.NOTES.map(n => stub(n, ["id", "title", "region", "sections"])).join(",\n")}
  ]
});
`;
}
module.exports = { FILES, NEEDS, loadNotes, build };
