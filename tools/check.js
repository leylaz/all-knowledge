#!/usr/bin/env node
/* Repo checks: run `node tools/check.js` before every commit.
   Loads js/site.js, every notes file (FILES in tools/manifest.js), and
   js/diagrams.js, then checks links, anchors, practice problems,
   and the home-page tabs and grids. Exits 1 on any error. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

/* ---------- Load the site data the way the browser does ---------- */
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const tags = [...html.matchAll(/<script src="([^"?]+)(?:\?v=([^"]*))?"><\/script>/g)].filter(m => !/^https?:/.test(m[1]));
const scripts = tags.map(m => m[1]);
const { stamp } = require("./stamp.js");
const { FILES, loadNotes, build } = require("./manifest.js");
for (const [, s, v] of tags) {
  if (!fs.existsSync(path.join(ROOT, s))) err("index.html", `script ${s} does not exist`);
  else if (v !== stamp(s)) err("index.html", `script ${s} has a stale cache stamp, run node tools/stamp.js`);
}
for (const dir of ["js", "sections", "coding"])
  for (const f of fs.readdirSync(path.join(ROOT, dir)))
    if (f.endsWith(".js") && !scripts.includes(`${dir}/${f}`) && !FILES.includes(`${dir}/${f}`)) err("tools/manifest.js", `${dir}/${f} is never loaded, add it to FILES`);
for (const f of FILES) if (scripts.includes(f)) err("index.html", `${f} loads on demand, so it needs no script tag`);

/* Only data files run here; js/app.js and the widget scripts need a DOM. */
const DATA = new Set(["js/site.js", "js/diagrams.js", "js/glossary.js", "js/calc.js", "js/trace.js", "js/visual.js", "js/containers.js", "js/hotpath.js"]);
/* Top-level consts aren't properties of the context, so copy them out. */
const EXPOSE = "\n;" + ["REGIONS", "NOTES", "TABS", "GLOSSARY", "CALCS", "TRACES", "ANIMS"].map(k => `if (typeof ${k} !== "undefined") globalThis.${k} = ${k};`).join(" ");
const ctx = vm.createContext({ console, window: {}, document: undefined });
const runFile = s => {
  const code = fs.readFileSync(path.join(ROOT, s), "utf8");
  try { vm.runInContext(code + EXPOSE, ctx, { filename: s }); }
  catch (e) { err(s, `failed to load: ${e.message}`); }
};
const fileOf = loadNotes(ctx, runFile);
for (const s of scripts) if (DATA.has(s) && s !== "js/site.js") runFile(s);
const manifestPath = path.join(ROOT, "js/manifest.js");
if (!fs.existsSync(manifestPath) || fs.readFileSync(manifestPath, "utf8").replace(/\r\n/g, "\n") !== build(stamp, ctx, fileOf))
  err("js/manifest.js", "is out of date, run node tools/stamp.js");
for (const s of scripts.filter(s => !DATA.has(s) && s.endsWith(".js"))) {
  try { new vm.Script(fs.readFileSync(path.join(ROOT, s), "utf8"), { filename: s }); }
  catch (e) { err(s, `syntax error: ${e.message}`); }
}
const REGIONS = ctx.REGIONS || [], NOTES = ctx.NOTES || [];

/* ---------- Ids ---------- */
const seen = new Map();
for (const r of REGIONS) seen.set("r/" + r.id, "region");
for (const n of NOTES) {
  if (seen.has(n.id)) err(n.id, "duplicate page id");
  seen.set(n.id, "page");
  if (!REGIONS.some(r => r.id === n.region)) err(n.id, `unknown region "${n.region}"`);
}
const byId = new Map(NOTES.map(n => [n.id, n]));
const regionById = new Map(REGIONS.map(r => [r.id, r]));

/* ---------- Anchors: every sections entry needs id="sec-<id>" in the body ---------- */
// Listed sections, practice, and any other id="sec-..." in the body (such as a run-in paragraph heading).
const secIds = page => new Set([...(page.sections || []).filter(s => !s.group).map(s => s.id), ...(page.practice ? ["practice"] : []),
  ...[...(page.body || "").matchAll(/id="sec-([^"]+)"/g)].map(m => m[1])]);
function checkAnchors(where, page) {
  for (const s of (page.sections || []).filter(s => !s.group))
    if (!(page.body || "").includes(`id="sec-${s.id}"`)) err(where, `section "${s.id}" has no id="sec-${s.id}" in the body`);
}
REGIONS.forEach(r => checkAnchors("r/" + r.id, r));
NOTES.forEach(n => checkAnchors(n.id, n));

/* ---------- Interview pages: both tabs hold questions ---------- */
const INTV_REGIONS = ["intv", "iqmem", "iqperf", "iqc", "iqos", "resume"]; /* keep in sync with js/site.js */
for (const n of NOTES.filter(n => INTV_REGIONS.includes(n.region)))
  for (const [t, name] of [["c", "Conceptual"], ["m", "Math"]])
    if (!(n.body || "").includes(`data-qid="${n.id}-${t}1"`)) err(n.id, `the ${name} tab has no questions`);

/* ---------- Coding problems (coding/interview.js, public repo only) ----------
   Each must name an interview page and one of its topic sections, or
   tabbed() silently drops it, and every interview page needs at least one. */
const CODING = ctx.window.INTV_CODING || [];
if (!CODING.length) err("coding/interview.js", "no coding problems loaded");
CODING.forEach((c, i) => {
  const where = `coding/interview.js problem ${i + 1} (${c.page}/${c.sec})`;
  const n = byId.get(c.page);
  if (!n || !INTV_REGIONS.includes(n.region)) return err(where, "names no interview page");
  if (!(n.sections || []).some(s => s.id === "k-" + c.sec)) err(where, `page has no topic section "${c.sec}"`);
  if (!["medium", "hard"].includes(c.lvl)) err(where, `level must be medium or hard, not "${c.lvl}"`);
  for (const k of ["q", "a", "impl", "skel", "sol"]) if (!c[k]) err(where, `missing ${k}`);
});
for (const n of NOTES.filter(n => INTV_REGIONS.includes(n.region) && n.id !== "intv"))
  if (!CODING.some(c => c.page === n.id)) err(n.id, "has no coding problems in coding/interview.js");

/* ---------- Links ---------- */
const ROUTES = new Set(["", "flagged", "drill", "review"]);
function checkHref(where, href) {
  const parts = href.replace(/^#\/?/, "").split("/");
  if (parts.length === 1 && ROUTES.has(parts[0])) return;
  if (parts[0] === "t") { if (parts.length !== 2 || !(ctx.TABS || []).some(t => t.id === parts[1])) err(where, `link ${href} points to no tab`); return; }
  let page = null;
  if (parts[0] === "r") { page = regionById.get(parts[1]); parts.shift(); }
  else page = byId.get(parts[0]);
  if (!page) return err(where, `link ${href} points to no page`);
  if (parts[1] && !secIds(page).has(parts[1])) err(where, `link ${href} points to no section`);
}
const hrefsIn = s => [...String(s).matchAll(/href="(#[^"]*)"/g)].map(m => m[1]);
const practiceText = p => JSON.stringify(p || "");
for (const r of REGIONS) hrefsIn(r.body + practiceText(r.practice)).forEach(h => checkHref("r/" + r.id, h));
for (const n of NOTES) hrefsIn(n.body + practiceText(n.practice) + (n.book || "")).forEach(h => checkHref(n.id, h));
for (const fn of ["pipelineSVG", "floorplanSVG", "stackHTML", "swStackSVG"]) {
  if (typeof ctx[fn] !== "function") continue;
  try { hrefsIn(ctx[fn]()).forEach(h => checkHref(`js/diagrams.js ${fn}()`, h)); }
  catch (e) { err("js/diagrams.js", `${fn}() threw: ${e.message}`); }
}
for (const m of fs.readFileSync(path.join(ROOT, "js/windows.js"), "utf8").matchAll(/\b(?:link|to)\("([^"]+)"/g)) checkHref("js/windows.js", "#/" + m[1]);
if (ctx.GLOSSARY) for (const [term, g] of Object.entries(ctx.GLOSSARY)) {
  if (!g.def) err("js/glossary.js", `"${term}" has no definition`);
  if (g.page) checkHref(`js/glossary.js "${term}"`, "#/" + g.page);
}

/* ---------- Calculators, traces, and animations named in page bodies exist ---------- */
for (const p of [...REGIONS.map(r => ["r/" + r.id, r]), ...NOTES.map(n => [n.id, n])])
  for (const m of String(p[1].body || "").matchAll(/data-calc="([^"]+)"/g))
    if (!ctx.CALCS || !ctx.CALCS[m[1]]) err(p[0], `calculator "${m[1]}" is not defined in js/calc.js`);
for (const p of [...REGIONS.map(r => ["r/" + r.id, r]), ...NOTES.map(n => [n.id, n])])
  for (const m of String(p[1].body || "").matchAll(/data-trace="([^"]+)"/g))
    if (!ctx.TRACES || !ctx.TRACES[m[1]]) err(p[0], `trace "${m[1]}" is not defined in js/trace.js`);
for (const p of [...REGIONS.map(r => ["r/" + r.id, r]), ...NOTES.map(n => [n.id, n])])
  for (const m of String(p[1].body || "").matchAll(/data-anim="([^"]+)"/g))
    if (!ctx.ANIMS || !ctx.ANIMS[m[1]]) err(p[0], `animation "${m[1]}" is not defined in js/visual.js, js/containers.js or js/hotpath.js`);

/* ---------- Practice problems ---------- */
for (const p of [...REGIONS.map(r => ["r/" + r.id, r]), ...NOTES.map(n => [n.id, n])]) {
  const [where, page] = p;
  if (INTV_REGIONS.includes(page.region) || INTV_REGIONS.includes(where.slice(2)) || where === "r/todo" || where === "r/cal" || page.noPractice) continue;
  const pr = page.practice;
  if (!pr || !(pr.guided || []).length || !(pr.interview || []).length) err(where, "needs Guided and Interview Level practice problems");
  else for (const x of [...pr.guided, ...pr.interview]) if (!x.q || !x.a) err(where, "a practice problem is missing its question or answer");
}

/* ---------- Home-page tabs and grids: every region sits in one tab and has a cell in its grid ---------- */
const TABS = ctx.TABS || [];
const tabOf = new Map();
for (const t of TABS) for (const id of t.regions) {
  if (!regionById.has(id)) err("js/site.js", `tab "${t.id}" lists unknown region "${id}"`);
  if (tabOf.has(id)) err("js/site.js", `region "${id}" is in tabs "${tabOf.get(id)}" and "${t.id}"`);
  tabOf.set(id, t.id);
}
for (const r of REGIONS) if (!tabOf.has(r.id)) err("js/site.js", `region "${r.id}" is in no tab`);
const grids = new Map([...html.matchAll(/\.floor\[data-tab="([^"]+)"\] \{ grid-template-areas:([^;]+);/g)]
  .map(m => [m[1], new Set(m[2].match(/[a-z0-9]+/gi))]));
/* Regions with an animated window beside them (js/windows.js), whose cell is "w<region>". */
const beside = new Set([...fs.readFileSync(path.join(ROOT, "js/windows.js"), "utf8").match(/BESIDE = \{([^}]*)\}/)[1].matchAll(/(\w+):/g)].map(m => m[1]));
for (const t of TABS) {
  const set = grids.get(t.id);
  if (!set) { err("index.html", `tab "${t.id}" has no grid-template-areas`); continue; }
  for (const id of t.regions) if (!set.has(id)) err("index.html", `grid for tab "${t.id}" has no cell for region "${id}"`);
  for (const id of t.regions) if (beside.has(id) && !set.has("w" + id)) err("index.html", `grid for tab "${t.id}" has no cell "w${id}" for its window`);
  for (const a of set) if (!t.regions.includes(a) && !(beside.has(a.slice(1)) && a[0] === "w" && t.regions.includes(a.slice(1)))) err("index.html", `grid for tab "${t.id}" has a cell "${a}" outside the tab`);
}
for (const id of grids.keys()) if (!TABS.some(t => t.id === id)) err("index.html", `grid for unknown tab "${id}"`);
/* Script order is region order, so each tab's regions load in one run. */
const loadOrder = REGIONS.map(r => tabOf.get(r.id));
TABS.forEach(t => { const first = loadOrder.indexOf(t.id), last = loadOrder.lastIndexOf(t.id);
  if (loadOrder.slice(first, last + 1).some(x => x !== t.id)) err("tools/manifest.js", `regions of tab "${t.id}" are not loaded together`); });

/* ---------- Titles in title case (first letter of each major word) ---------- */
const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "vs.", "with", "from", "into", "per", "via"]);
const titleCaseOk = t => t.split(/\s+/).every((w, i) => i === 0 || SMALL.has(w) || !/^[a-z]/.test(w));
for (const r of REGIONS) if (!titleCaseOk(r.name)) err("r/" + r.id, `name "${r.name}" is not in title case`);
for (const n of NOTES) if (!titleCaseOk(n.title)) err(n.id, `title "${n.title}" is not in title case`);

if (errors.length) { console.error(errors.map(e => "  " + e).join("\n") + `\n${errors.length} problem(s).`); process.exit(1); }
console.log(`OK: ${REGIONS.length} regions, ${NOTES.length} pages.`);
