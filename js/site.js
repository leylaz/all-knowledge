/* Shared data registry. Each file in sections/ calls section(region, notes).
   Script order in index.html decides region order on the page. */
const REGIONS = [];
const NOTES = [];
/* Regions whose pages are tabbed interview pages (Q/M cards, coding tab). */
const INTV_REGIONS = ["intv", "iqmem", "iqperf", "iqc", "iqos", "resume"];
const isIntv = id => INTV_REGIONS.includes(id);

/* js/manifest.js lists every region and page without its body, so the home
   page, sidebar, and links work before any notes load. When a notes file
   runs, section() and addPages() fill in those entries. An entry with no
   `body` hasn't loaded. The tools run without the manifest, so there the
   entries are added in load order. */
function putEntry(list, item, after) {
  const stub = list.find(x => x.id === item.id && x.body === undefined);
  if (stub) Object.assign(stub, item);
  else if (after) list.splice(list.findIndex(x => x.id === after) + 1, 0, item);
  else list.push(item);
}
function section(region, notes) {
  putEntry(REGIONS, region);
  addPages(region.id, notes);
}
/* Adds pages to a region that an earlier file created with section(), for
   regions split into one file per page (cpph, cppm, cppc, hotds, cppr) and for a page in its
   own file (cpp-orders, cpp-atomics and cpp-condvar in conc). Load order is page order,
   unless `after` names the page that these pages follow. */
function addPages(regionId, notes, after) {
  for (const n of notes) {
    putEntry(NOTES, Object.assign({ region: regionId }, n), after);
    if (after) after = n.id;
  }
}

/* ---------- Loading notes on demand ---------- */
let NOTE_FILES = {};
const FILE_LOADS = new Map(), FILES_READY = new Set();
function loadManifest(m) {
  NOTE_FILES = m.files;
  REGIONS.push(...m.regions);
  NOTES.push(...m.notes);
}
/* Runs a notes file once, after the files it needs. A failed load is
   forgotten, so the next touch tries again. */
function loadFile(f) {
  if (!FILE_LOADS.has(f)) {
    const run = () => new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = f + "?v=" + NOTE_FILES[f].v;
      s.onload = () => { FILES_READY.add(f); ok(); };
      s.onerror = () => { s.remove(); fail(new Error(f + " didn't load")); };
      document.head.append(s);
    });
    const p = Promise.all((NOTE_FILES[f].needs || []).map(loadFile)).then(run);
    p.catch(() => FILE_LOADS.delete(f));
    FILE_LOADS.set(f, p);
  }
  return FILE_LOADS.get(f);
}
const loadFiles = files => Promise.all(files.map(loadFile));
const notReady = files => [...new Set(files)].filter(f => !FILES_READY.has(f));

/* Home-page tabs, in display order. Every region sits in exactly one tab,
   and the first tab is the default home page. */
const TABS = [
  { id: "cpu", name: "CPU Core", regions: ["isa", "pipe", "fe", "core", "ren", "sched", "mord", "mdep", "ldp", "arith"] },
  { id: "memsys", name: "Memory System", regions: ["mem", "sram", "dram", "ctr", "vm", "coh", "icx"] },
  { id: "perf", name: "Performance Modeling", regions: ["perf", "stall", "prof", "proc"] },
  { id: "c", name: "C and C++", regions: ["clang", "cpph", "cppm", "cppc", "hotds", "cppr", "stl", "conc", "avx"] },
  { id: "gpu", name: "GPUs", regions: ["gk", "gthr", "gvis", "gsm", "gwarp", "gmem", "gai", "gperf"] },
  { id: "os", name: "Operating System", regions: ["os", "task", "osmem", "io", "lowlat"] },
  { id: "sw", name: "Systems Software", regions: ["comp", "stack"] },
  { id: "chip", name: "Chip Design and Verification", regions: ["fab", "circ", "eda", "verif"] },
  { id: "ai", name: "AI", regions: ["gen", "llm", "accel", "aisys"] },
  { id: "intv", name: "Interview Prep", regions: ["todo", "cal", "intv", "iqmem", "iqperf", "iqc", "iqos", "resume"] },
  { id: "math", name: "Math Foundations", regions: ["mexp", "mser", "mprob", "mstat", "mmark", "mque"] }
];
