/* Clickable diagrams: the 5-stage pipeline on the Pipeline Stages overview,
   and the chip floorplan and industry stack on the home page. Every link
   points at an existing note (and optionally a section anchor) by hash route. */

function svgEsc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

/* A clickable rectangle with centered label lines. kind: core | mem | io | ghost */
function fpBlock(x, y, w, h, href, lines, kind, tip) {
  const lh = 15, sub = lines.length > 1 ? lines.slice(1) : [];
  const total = lh + sub.length * 13;
  let ty = y + h / 2 - total / 2 + 11;
  const cx = x + w / 2;
  let t = `<text class="l" x="${cx}" y="${ty}">${svgEsc(lines[0])}</text>`;
  sub.forEach((s, i) => { t += `<text class="s" x="${cx}" y="${ty + 15 + i * 13}">${svgEsc(s)}</text>`; });
  const label = tip || lines.join(", ");
  return `<a href="#/${href}" class="fpb ${kind}" aria-label="${svgEsc(label)}"><title>${svgEsc(label)}</title>
    <rect class="b" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>${t}</a>`;
}

/* ---------- 5-stage pipeline ---------- */
function plStage(x, href, abbr, name, parts) {
  const cx = x + 59;
  return `<a href="#/${href}" class="fpb core" aria-label="${svgEsc(name)} (${abbr})"><title>${svgEsc(name)} (${abbr})</title>
    <rect class="b" x="${x}" y="110" width="118" height="130" rx="3"/>
    <text class="big" x="${cx}" y="142">${abbr}</text>
    <text class="s" x="${cx}" y="160">${svgEsc(name)}</text>
    ${parts.map((p, i) => `<text class="p" x="${cx}" y="${186 + i * 16}">${svgEsc(p)}</text>`).join("")}</a>`;
}
function plReg(x, name) {
  return `<a href="#/pipe-problems/pipe-regs" class="fpb preg" aria-label="${name} pipeline register"><title>${name} pipeline register</title>
    <rect class="b" x="${x}" y="96" width="12" height="160" rx="2"/>
    <text class="s" x="${x + 6}" y="272">${name}</text></a>`;
}
function plPath(href, d, cls, label, tip) {
  return `<a href="#/${href}" class="plp ${cls}" aria-label="${svgEsc(tip)}"><title>${svgEsc(tip)}</title>
    <path class="hit" d="${d}"/><path class="ln" d="${d}" marker-end="url(#ah-${cls})"/>${label}</a>`;
}

function pipelineSVG() {
  return `<figure class="fp-fig pl-fig">
  <div class="fp-scroll"><svg class="fp pl" viewBox="0 0 760 390" role="group" aria-label="Classic 5-stage pipeline. Stages, pipeline registers, forwarding paths, and the branch redirect link to their notes.">
    <defs>
      <marker id="ah-fwd" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ah fwd" d="M0,0 L10,5 L0,10 z"/></marker>
      <marker id="ah-redir" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ah redir" d="M0,0 L10,5 L0,10 z"/></marker>
      <marker id="ah-aux" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ah aux" d="M0,0 L10,5 L0,10 z"/></marker>
    </defs>

    ${plPath("branch-hazards/schemes", "M371,110 L371,58 L79,58 L79,106", "redir",
      `<text class="pl-lab redir" x="225" y="50">Branch redirect: target → PC, flush IF and ID</text>`,
      "Branch redirect: a taken or mispredicted branch resolved in EX sends its target to the PC and flushes the two younger instructions")}

    ${plStage(20, "stage-if", "IF", "Instruction fetch", ["PC → I-cache", "PC + 4"])}
    ${plReg(146, "IF/ID")}
    ${plStage(166, "stage-id", "ID", "Decode / reg read", ["Decode", "Register read", "Sign-extend"])}
    ${plReg(292, "ID/EX")}
    ${plStage(312, "stage-ex", "EX", "Execute / address", ["ALU", "Effective address", "Branch compare"])}
    ${plReg(438, "EX/MEM")}
    ${plStage(458, "stage-mem", "MEM", "Memory access", ["D-cache load", "D-cache store"])}
    ${plReg(584, "MEM/WB")}
    ${plStage(604, "stage-wb", "WB", "Write-back", ["Register write"])}

    ${plPath("data-hazards/forwarding", "M444,256 L444,300 L398,300 L398,244", "fwd",
      `<text class="pl-lab fwd" x="452" y="304" text-anchor="start">Forward EX/MEM → ALU</text>`,
      "Forwarding path: EX/MEM result back to the ALU input")}
    ${plPath("data-hazards/forwarding", "M590,256 L590,330 L344,330 L344,244", "fwd",
      `<text class="pl-lab fwd" x="598" y="334" text-anchor="start">Forward MEM/WB → ALU</text>`,
      "Forwarding path: MEM/WB result back to the ALU input")}

    ${fpBlock(20, 300, 118, 44, "branch-hazards/btb", ["Branch predictor", "+ BTB"], "core", "Branch-target buffer and dynamic prediction")}
    <path class="aux-ln" d="M79,300 L79,244" marker-end="url(#ah-aux)"/>
    ${fpBlock(166, 300, 118, 44, "data-hazards/load-use", ["Hazard detection", "load-use stall"], "core", "Hazard detection unit: load-use stall")}
    <path class="aux-ln" d="M225,300 L225,244" marker-end="url(#ah-aux)"/>

    <g class="pl-key" transform="translate(20,372)">
      <rect class="k-stage" x="0" y="-9" width="14" height="10" rx="2"/><text x="20" y="0">Stage</text>
      <rect class="k-reg" x="74" y="-9" width="14" height="10" rx="2"/><text x="94" y="0">Pipeline register</text>
      <line class="k-fwd" x1="214" y1="-4" x2="238" y2="-4"/><text x="244" y="0">Forwarding</text>
      <line class="k-redir" x1="330" y1="-4" x2="354" y2="-4"/><text x="360" y="0">Branch redirect</text>
      <text class="hint" x="720" y="0" text-anchor="end">Click any part</text>
    </g>
  </svg></div></figure>`;
}

/* ---------- CPU floorplan: one Zen 4 CCD ("Durango"), 8 cores ----------
   Two columns of four cores on either side of the shared 32 MB L3. Each
   core's FP region is on the outer edge (thermals) and its L2 faces its own
   L3 slice. Core 0 is traced from SemiAnalysis's annotation of AMD's ISSCC
   2023 Zen 4 core ("Persephone"); cores 1-7 are copies, mirrored on the right.
   Die proportions come from AMD's published areas (66.3 mm2 CCD, about
   3.84 mm2 per core, about 25 mm2 of L3). Dashed blocks are not labeled in
   the annotation, so their placement inside a partition is inferred.
   The colors here are fallbacks: each theme sets its own via the g-<group>
   classes and its --c-* tokens. */

const Z4_GROUPS = {
  fe:   { name: "Front end",                  fill: "#163A5C", stroke: "#6FA8DC" },
  ooo:  { name: "Dispatch, OoO, integer",     fill: "#0D4650", stroke: "#3FB8C4" },
  fp:   { name: "FP and SIMD",                fill: "#5A1F3D", stroke: "#E3699A" },
  lsu:  { name: "Load/store, prefetch",       fill: "#175A60", stroke: "#8FE0E3" },
  sram: { name: "SRAM and ROM arrays",        fill: "#4A2838", stroke: "#F4A9BF" },
  coh:  { name: "Ring, coherence",            fill: "#3A1C2C", stroke: "#C9809E" },
  io:   { name: "Die-to-die I/O",             fill: "#0F2D3C", stroke: "#7FC4D6" },
  misc: { name: "Pervasive: power, clocks, debug", fill: "#162B33", stroke: "#6E909A" }
};

/* Core 0, traced in the annotation image's pixel space (the core spans
   x 50-1135, y 505-1015 there): [x0, y0, x1, y1, group, href, lines, tip, inferred]. */
const CORE_TRACE = [
  [70, 515, 325, 575, "sram", "fe-decode/decode", ["uCode ROM"], "Microcode ROM"],
  [70, 575, 215, 745, "fp", "fp-units", ["FP/SIMD", "pipes"], "FP and SIMD execution pipes, 4 × 256-bit in total"],
  [215, 575, 325, 745, "fp", "prf-sizing", ["FP PRF"], "FP/vector physical register file, first half"],
  [70, 745, 325, 830, "fp", "scheduler", ["FP rename, sched"], "FP rename and FP scheduler (placement inferred)", true],
  [70, 830, 215, 1005, "fp", "fp-units", ["FP/SIMD", "pipes"], "FP and SIMD execution pipes, 4 × 256-bit in total"],
  [215, 830, 325, 1005, "fp", "prf-sizing", ["FP PRF"], "FP/vector physical register file, second half"],

  [330, 520, 510, 610, "fe", "fe-decode", ["Decode"], "Instruction decode"],
  [510, 520, 640, 610, "sram", "stage-if", ["L1I", "+ iTLB"], "L1 instruction cache and iTLB"],
  [640, 520, 830, 715, "fe", "fe-direction", ["Branch", "predictor", "BTBs"], "Branch predictor and BTBs"],
  [330, 610, 450, 715, "ooo", "renaming", ["Disp.", "rename"], "Dispatch and register renaming"],
  [450, 610, 640, 715, "sram", "fe-decode/uop-cache", ["Op cache", "6.75K ops"], "Op cache, decoded ops"],
  [330, 715, 600, 775, "ooo", "scheduler", ["Int scheduler"], "Integer scheduler: 4 queues shared by ALUs and AGUs"],
  [600, 715, 830, 775, "ooo", "rob", ["ROB"], "Reorder buffer / retire queue (placement inferred)", true],

  [330, 775, 510, 821, "ooo", "prf-sizing", ["Int PRF"], "Integer physical register file (placement inferred)", true],
  [330, 821, 510, 852, "ooo", "data-hazards/forwarding", ["Bypass"], "Bypass network (placement inferred)", true],
  [330, 852, 420, 905, "ooo", "exec-units", ["ALUs"], "4 integer ALUs"],
  [420, 852, 510, 905, "ooo", "exec-units", ["AGUs"], "3 address generation units, next to load/store and the L1D (placement inferred)", true],
  [510, 775, 645, 905, "lsu", "lsq", ["LSQ"], "Load and store queues (placement inferred)", true],
  [645, 775, 830, 830, "lsu", "r/mdep", ["MDP"], "Memory dependence predictor (placement inferred)", true],
  [645, 830, 830, 905, "lsu", "tlb", ["dTLB"], "L1 and L2 data TLBs (placement inferred)", true],
  [330, 905, 645, 1005, "sram", "dcache", ["L1 D-cache"], "L1 data cache, 32 KB"],
  [645, 905, 830, 1005, "lsu", "walk-steps/walk", ["Page", "walker"], "Page table walker"],

  [830, 515, 1135, 575, "misc", "gates-clocking", ["CPL"], "Chip pervasive logic: clocking, power, debug"],
  [830, 575, 900, 1005, "lsu", "prefetch", ["L2", "ctrl", "pref."], "L2 control and prefetchers (placement inferred)", true],
  [900, 575, 1135, 1005, "sram", "l2-banks", ["Private L2", "1 MB, 8-way"], "Private L2 cache and banking"]
];
const TRACE_S = 426 / 1085;
const Z4_LAYOUT = CORE_TRACE.map(([x0, y0, x1, y1, g, href, lines, tip, inf]) =>
  [(x0 - 50) * TRACE_S + 0.8, (y0 - 505) * TRACE_S + 0.8, (x1 - x0) * TRACE_S - 1.6, (y1 - y0) * TRACE_S - 1.6, g, href, lines, tip, !!inf]);
const Z4_W = 426, Z4_H = 200;

/* Light top-left and dark bottom-right edges, like an old button. */
function bevel(x, y, w, h, t) {
  const l = x + t, r = x + w - t, a = y + t, b = y + h - t;
  return `<g class="bev" stroke-width="${t}"><path class="hi" d="M${l},${b} V${a} H${r}"/><path class="lo" d="M${l},${b} H${r} V${a}"/></g>`;
}

function dieBlock(x, y, w, h, g, href, lines, tip, inferred) {
  const G = Z4_GROUPS[g];
  const big = h >= 38 && w >= 80;
  const lh = big ? 14 : 12, sub = lines.slice(1);
  const total = lh + sub.length * 12;
  const ty = y + h / 2 - total / 2 + (big ? 11 : 9.5);
  const cx = x + w / 2;
  let t = `<text class="dl${big ? "" : " sm"}" x="${cx}" y="${ty}">${svgEsc(lines[0])}</text>`;
  sub.forEach((s, i) => { t += `<text class="ds" x="${cx}" y="${ty + 13 + i * 12}">${svgEsc(s)}</text>`; });
  const label = tip || lines.join(", ");
  const tex = g === "sram" ? `<rect class="tex" x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#sram)"/>` : "";
  const dash = inferred ? ` stroke-dasharray="4 2.5"` : "";
  return `<a href="#/${href}" class="dblk" aria-label="${svgEsc(label)}"><title>${svgEsc(label)}</title>
    <rect class="b g-${g}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${G.fill}" stroke="${G.stroke}"${dash}/>${tex}${bevel(x, y, w, h, 1.6)}${t}</a>`;
}

/* Core 0 in full detail. */
function coreDetail(ox, oy) {
  return `<rect class="core-edge" x="${ox}" y="${oy}" width="${Z4_W}" height="${Z4_H}" rx="3"/>` +
    Z4_LAYOUT.map(([x, y, w, h, g, href, lines, tip, inf]) => dieBlock(ox + x, oy + y, w, h, g, href, lines, tip, inf)).join("");
}

/* Study Mode draws the die without the pixel touches: every core in full, small labels. */
const quietLook = () => typeof document !== "undefined" && document.documentElement.getAttribute("data-look") === "quiet";

/* Cores 1-7 there: the same layout, unlabeled, mirrored on the right so the L2s face the L3. */
function coreGhost(n, ox, oy, flipX) {
  const rects = Z4_LAYOUT.map(([x, y, w, h, g]) =>
    `<rect class="g-${g}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${Z4_GROUPS[g].fill}" stroke="${Z4_GROUPS[g].stroke}" stroke-opacity=".5"/>`).join("");
  return `<a href="#/r/core" class="dghost" aria-label="Core ${n}: same design as core 0"><title>Core ${n}: same design as core 0 (opens Out-of-order core)</title>
    <rect class="core-edge" x="${ox}" y="${oy}" width="${Z4_W}" height="${Z4_H}" rx="3"/>
    <g class="gl" transform="translate(${ox + (flipX ? Z4_W : 0)},${oy}) scale(${flipX ? -1 : 1},1)">${rects}</g>
    <text class="gname" x="${ox + (flipX ? Z4_W - 10 : 10)}" y="${oy + Z4_H - 8}" text-anchor="${flipX ? "end" : "start"}">Core ${n}</text></a>`;
}
function quietDie() {
  const D = dieBlock;
  let cores = coreDetail(DIE_L, ROW0), l3 = "";
  for (let n = 0; n < 8; n++) {
    const right = n >= 4, y = ROW0 + n % 4 * ROW_DY, [href, tip] = L3_TOPICS[n];
    if (n) cores += coreGhost(n, right ? DIE_R : DIE_L, y, right);
    l3 += D(right ? 858 : 482, y, 300, 200, "sram", href, [`L3 slice ${n}`, "4 MB"], tip);
  }
  return `<text class="ext-t sm" x="820" y="26">Zen 4 CCD · 8 cores · 32 MB shared L3</text>
    <rect class="die-bg" x="40" y="40" width="1560" height="1000" rx="3" fill="#04141A" stroke="#2A5A66"/>
    <text class="gname" x="${DIE_L + 2}" y="60" text-anchor="start">Core 0</text>
    ${cores}${l3}
    ${D(788, ROW0, 64, 818, "coh", "icx-coherent", ["Ring", "TSVs"], "Ring bus between the L3 slices, and TSVs for stacked 3D V-Cache")}
    ${D(DIE_L, 894, 510, 136, "io", "icx-chiplets", ["IFoP PHYs", "2 × GMI3 links to the I/O die"], "Infinity Fabric on Package: links to the I/O die (placement inferred)", true)}
    ${D(566, 894, 334, 136, "misc", "gates-clocking", ["SMU", "power and clock management"], "System Management Unit (placement inferred)", true)}
    ${D(906, 894, 684, 136, "misc", "perf-stats", ["Test, debug, PMU"], "Test, debug and performance monitoring (placement inferred)", true)}
    <a href="#/icx-chiplets" class="ext" aria-label="I/O die"><title>The I/O die (DDR5, PCIe 5) is a separate chiplet: Chiplets and UCIe</title>
      <path class="ext-ln" d="M305,1040 L305,1060" marker-end="url(#ah-chip)"/>
      <text class="ext-t" x="305" y="1080">To the I/O die: DDR5, PCIe 5</text></a>`;
}

/* ---------- The zoomed-out die ----------
   A few big words instead of the block labels, which would be unreadable at
   this size. Core 0 zooms in when clicked; the other tiles are links. */

/* A pixel friend inside the diagram. */
function farFace(name, x, y, zoom, delay) {
  if (typeof friendSVG !== "function") return "";
  const f = FRIENDS[name].px;
  return friendSVG(name).replace('<svg class="friend"', `<svg class="far-face" x="${x}" y="${y}" width="${f[0].length * zoom}" height="${f.length * zoom}"`)
    .replace('style="', `style="--bd:-${delay}s;`);
}

/* One core: its blocks as unlabeled color, and a name plate. The right column
   is mirrored so its L2s face the L3. */
function coreFar(n, ox, oy, flipX) {
  const rects = Z4_LAYOUT.map(([x, y, w, h, g]) =>
    `<rect class="g-${g}" x="${x}" y="${y}" width="${w}" height="${h}" fill="${Z4_GROUPS[g].fill}" stroke="${Z4_GROUPS[g].stroke}"/>`).join("");
  const px = ox + 48, py = oy + 64, pw = 330, ph = 98;
  const art = `<rect class="core-edge" x="${ox}" y="${oy}" width="${Z4_W}" height="${Z4_H}" rx="3"/>
    <g class="gl" transform="translate(${ox + (flipX ? Z4_W : 0)},${oy}) scale(${flipX ? -1 : 1},1)">${rects}</g>
    <rect class="plate" x="${px}" y="${py}" width="${pw}" height="${ph}" rx="8"/>${bevel(px, py, pw, ph, 5)}
    ${farFace("chip", px + 16, py + 7, 6, (n * 1.3 % 4.6).toFixed(1))}
    <text class="cname" x="${px + pw / 2}" y="${py + 69}">Core ${n}</text>`;
  if (n === 0) return `<g class="dghost far-zoom" role="button" tabindex="0" aria-label="Zoom into Core 0"><title>Zoom into Core 0</title>${art}</g>`;
  const label = `Core ${n}: same design as core 0`;
  return `<a href="#/r/core" class="dghost" aria-label="${label}"><title>${label} (opens Out-of-order core)</title>${art}</a>`;
}

/* A big-lettered block: words are [text, font size, baseline y inside the block]. */
function farBlock(x, y, w, h, g, href, words, tip, extra) {
  const G = Z4_GROUPS[g];
  return `<a href="#/${href}" class="dblk" aria-label="${svgEsc(tip)}"><title>${svgEsc(tip)}</title>
    <rect class="b g-${g}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${G.fill}" stroke="${G.stroke}"/>${bevel(x, y, w, h, 5)}${extra || ""}
    ${words.map(([t, size, dy]) => `<text class="fw" x="${x + w / 2}" y="${y + dy}" style="--fs:${size}px">${svgEsc(t)}</text>`).join("")}</a>`;
}

/* Rows of memory cells above and below an L3 slice's name; some of them twinkle. */
function l3Cells(x, y, n) {
  let out = "";
  [16, 38, 148, 170].forEach((dy, r) => {
    for (let i = 0; i < 12; i++) {
      const k = (i * 7 + r * 5 + n * 3) % 11;
      out += `<rect class="cell c${k % 3}${k < 3 ? " tw" : ""}" x="${x + 21 + i * 22}" y="${y + dy}" width="16" height="16"${k < 3 ? ` style="animation-delay:-${(k * .9 + n * .4).toFixed(1)}s"` : ""}/>`;
    }
  });
  return out;
}

/* The ring bus: its name runs down the block, with packets going both ways. */
function ringFar(x, y, w, h) {
  const packets = [0, 1, 2, 3].map(i => `<rect class="pkt ${i % 2 ? "up" : "down"}" x="${i % 2 ? x + w - 17 : x + 9}" y="${y + 10}" width="8" height="16" style="animation-delay:-${i * 1.5}s"/>`).join("");
  const cx = x + w / 2, cy = y + h / 2;
  return farBlock(x, y, w, h, "coh", "icx-coherent", [], "Ring bus between the L3 slices, and TSVs for stacked 3D V-Cache",
    `${packets}<text class="fw" style="--fs:46px" transform="translate(${cx + 13},${cy}) rotate(-90)">Ring bus</text>`);
}

/* Die geometry: left cores at x 50, L3 x 482-1158, right cores at x 1164;
   core rows every 206 from y 70; uncore strip below. */
const DIE_L = 50, DIE_R = 1164, ROW0 = 70, ROW_DY = 206;
const L3_TOPICS = [
  ["cache-size", "Shared L3 slice 0: cache size"], ["cache-assoc", "Shared L3 slice 1: associativity"],
  ["cache-replacement", "Shared L3 slice 2: replacement policies"], ["cache-write", "Shared L3 slice 3: write policies"],
  ["cache-line", "Shared L3 slice 4: cache lines"], ["cache-banking", "Shared L3 slice 5: banking"],
  ["mesi", "Shared L3 slice 6: coherence states (MOESI family)"], ["directory", "Shared L3 slice 7: the L3 tracks which cores hold each line (opens Directory-based coherence)"]
];

/* The status line under the die: zoomed out, zoomed in. */
const CHIP_MSG = ["8 cores online! Click Core 0 to zoom in", "Core 0 loaded! Click a block to open its notes"];

function floorplanSVG() {
  const quiet = quietLook();
  let cores = "", l3 = "";
  for (let n = 0; n < 8; n++) {
    const right = n >= 4, y = ROW0 + n % 4 * ROW_DY, [href, tip] = L3_TOPICS[n], lx = right ? 858 : 482;
    cores += coreFar(n, right ? DIE_R : DIE_L, y, right);
    l3 += farBlock(lx, y, 300, 200, "sram", href, [[`L3 slice ${n}`, 52, 101], ["4 MB", 38, 138]], tip, l3Cells(lx, y, n));
  }
  return `<figure class="fp-fig">
  <div class="chip-bar"><button type="button" class="chip-zoom" id="chipZoom" aria-pressed="true">Show all 8 cores</button>
    <span>or pinch / Ctrl + scroll over the chip</span></div>
  <div class="win-bar" aria-hidden="true"><span>♥ zen4.exe</span><span class="win-btns"><i></i><i></i><i></i></span></div>
  <div class="fp-scroll"><svg class="fp chip zoomed" viewBox="${Z4_CORE.join(" ")}" role="group" aria-label="Zen 4 core complex die floorplan, 8 cores. Each block links to its notes.">
    <defs>
      <pattern id="sram" width="6" height="6" patternUnits="userSpaceOnUse"><path class="sram-ln" d="M6 0H0V6" fill="none" stroke="#FFFFFF" stroke-opacity=".08" stroke-width="1"/></pattern>
      <pattern id="scan" width="6" height="6" patternUnits="userSpaceOnUse"><rect class="scan-ln" width="6" height="2"/></pattern>
      <marker id="ah-chip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ah-chip-p" d="M0,0 L10,5 L0,10 z" fill="#E3699A"/></marker>
    </defs>

    ${quiet ? quietDie() : `<text class="fw far-t" x="820" y="29" style="--fs:34px">Zen 4 · 8 cores · 32 MB of L3</text>
    <rect class="die-bg" x="40" y="40" width="1560" height="1000" rx="3" fill="#04141A" stroke="#2A5A66"/>
    ${cores}
    ${l3}
    ${ringFar(788, ROW0, 64, 818)}
    ${farBlock(DIE_L, 894, 510, 136, "io", "icx-chiplets", [["I/O links", 56, 85]], "Infinity Fabric on Package: 2 × GMI3 links to the I/O die (placement inferred)")}
    ${farBlock(566, 894, 334, 136, "misc", "gates-clocking", [["Power", 56, 85]], "System Management Unit: power and clock management (placement inferred)")}
    ${farBlock(906, 894, 684, 136, "misc", "perf-stats", [["Test and debug", 56, 85]], "Test, debug and performance monitoring (placement inferred)")}
    <a href="#/icx-chiplets" class="ext" aria-label="I/O die"><title>The I/O die (DDR5, PCIe 5) is a separate chiplet: Chiplets and UCIe</title>
      <path class="ext-ln" d="M305,1040 L305,1064" marker-end="url(#ah-chip)"/>
      <text class="fw ext-t" x="305" y="1096" style="--fs:34px">To memory and PCIe</text></a>
    <rect class="scan" x="40" y="40" width="1560" height="1000" fill="url(#scan)"/>

    <g class="near">
      <rect class="near-bg" x="41.5" y="41.5" width="440" height="28" fill="#04141A"/>
      <text class="gname" x="${DIE_L + 2}" y="60" text-anchor="start">Core 0</text>
      ${coreDetail(DIE_L, ROW0)}
    </g>`}
  </svg></div>
  <div class="win-status" aria-hidden="true"><span id="chipMsg">${CHIP_MSG[1]}</span></div>
  <figcaption class="fp-legend chip-legend">
    ${Object.entries(Z4_GROUPS).map(([k, g]) => `<span><i class="sw g-${k}" style="background:${g.fill};border-color:${g.stroke}"></i>${g.name}</span>`).join("")}
    <span><i class="sw" style="border-style:dashed;border-color:var(--muted)"></i>Placement inferred</span>
    <span class="hint">Core 0 is traced from SemiAnalysis's annotation of AMD's Zen 4 core; cores 1-7 are copies. Click any block to open its notes.</span>
  </figcaption></figure>`;
}

/* ---------- Floorplan zoom (diagram only, never the page) ----------
   Pinch on a trackpad, Ctrl + scroll, a two-finger pinch on touch, or the
   button: zooms the SVG's viewBox onto Core 0 instead of zooming the page,
   so following a link always lands on an unzoomed page. */
const Z4_FULL = [0, 0, 1640, 1110];
const Z4_CORE = [42, 38, 442, 294];
function initChipZoom() {
  const svg = document.querySelector("svg.chip");
  const btn = document.getElementById("chipZoom");
  if (!svg || !btn) return;
  let zoomed = true, cur = Z4_CORE.slice(), anim = 0;
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const setVB = v => svg.setAttribute("viewBox", v.map(n => n.toFixed(2)).join(" "));
  function go(z) {
    if (z === zoomed) return;
    zoomed = z;
    btn.textContent = z ? "Show all 8 cores" : "Zoom into Core 0";
    btn.setAttribute("aria-pressed", String(z));
    svg.classList.toggle("zoomed", z);
    const msg = document.getElementById("chipMsg");
    if (msg) msg.textContent = CHIP_MSG[+z];
    const from = cur.slice(), to = z ? Z4_CORE : Z4_FULL, t0 = performance.now(), dur = reduce ? 0 : 380;
    cancelAnimationFrame(anim);
    const step = now => {
      const k = dur ? Math.min(1, Math.max(0, (now - t0) / dur)) : 1, e = 1 - Math.pow(1 - k, 3);
      cur = from.map((f, i) => f + (to[i] - f) * e); setVB(cur);
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  btn.addEventListener("click", () => go(!zoomed));
  const core0 = svg.querySelector(".far-zoom");
  if (core0) core0.addEventListener("click", () => go(true));
  if (core0) core0.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault(); go(true); btn.focus();
  });
  // Trackpad pinch and Ctrl+scroll arrive as wheel events with ctrlKey.
  let acc = 0;
  svg.addEventListener("wheel", e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    acc += e.deltaY;
    if (acc < -12) { go(true); acc = 0; } else if (acc > 12) { go(false); acc = 0; }
  }, { passive: false });
  // Safari trackpad pinch.
  ["gesturestart", "gesturechange"].forEach(t => svg.addEventListener(t, e => {
    e.preventDefault();
    if (e.scale > 1.08) go(true); else if (e.scale < 0.92) go(false);
  }, { passive: false }));
  // Two-finger pinch on touch screens (CSS touch-action stops the page from zooming here).
  const pts = new Map(); let d0 = 0;
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  svg.addEventListener("pointerdown", e => { if (e.pointerType !== "touch") return; pts.set(e.pointerId, e); if (pts.size === 2) d0 = dist(); });
  svg.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
    if (pts.size === 2 && d0) { const r = dist() / d0; if (r > 1.15) { go(true); d0 = dist(); } else if (r < 0.87) { go(false); d0 = dist(); } }
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(t => svg.addEventListener(t, e => { pts.delete(e.pointerId); if (pts.size < 2) d0 = 0; }));
  document.addEventListener("keydown", function onKey(e) {
    if (!document.body.contains(svg)) { document.removeEventListener("keydown", onKey); return; }
    if (e.key === "Escape" && zoomed) go(false);
  });
}

/* ---------- The semiconductor industry stack (bottom of the home page) ----------
   Eight layers from TestFlow's "8 Layers of the Semiconductor Industry",
   numbered 1-8 as in the article. Top of the stack first.
   [kind, name, description, companies, 2024 market size, main link, extra links]
   kind: sys | mfg | design. A null main link means no notes yet: the layer
   shows but isn't clickable. Links whose target doesn't exist are dropped. */
const STACK_SRC = "https://testflowinc.com/blog/8-layers-semiconductor-industry-trillion-dollar-breakdown";
const STACK_LAYERS = [
  ["sys", "System Companies", "Build the final products and drive chip demand", "Apple, Dell, Sony, Cisco", "$3.2T", null, []],
  ["mfg", "Packaging and Testing (OSAT)", "Assemble, package, and test chips before they ship", "ASE Group, Amkor, JCET, SPIL", "$35B", "icx-chiplets", [["eda-dft", "Design for Test"]]],
  ["mfg", "Equipment Vendors", "Build the machines that pattern, etch, and inspect wafers", "ASML, Applied Materials, Lam Research, KLA", "$109B", "fab-nodes", []],
  ["mfg", "Foundries and IDMs", "Manufacture chips for others (foundries) or for themselves (IDMs)", "TSMC, Samsung, GlobalFoundries, Intel", "$574B", "r/fab", [["fab-yield", "Yield and Die Cost"]]],
  ["design", "EDA Tools", "Software to design, simulate, and verify chips", "Synopsys, Cadence, Siemens EDA", "$15B", "r/eda", [["r/verif", "Verification"]]],
  ["design", "IP Cores", "Licensed processor cores, interfaces, and logic blocks", "Arm, Imagination, Rambus, CEVA", "$8B", "r/isa", [["icx-onchip", "On-Chip Buses"]]],
  ["design", "Fabless Design Companies", "Design chips and outsource the manufacturing", "Qualcomm, NVIDIA, AMD, Broadcom", "$385B", "eda-arch", [["r/core", "Out-of-Order Core"], ["r/mem", "Memory Hierarchy"]]],
  ["mfg", "Raw Materials", "Silicon wafers, chemicals, and process gases", "Shin-Etsu, SUMCO, BASF, Air Liquide", "$28B", "r/fab", []]
];

function stackTargetExists(href) {
  const [a, b] = href.split("/");
  return a === "r" ? REGIONS.some(r => r.id === b) : NOTES.some(n => n.id === a);
}

/* A pixel picture per layer, in the same order. */
const STACK_ICONS = ["computer", "package", "stepper", "factory", "waves", "brick", "chip", "crystal"];

function stackHTML() {
  const art = n => typeof friendSVG === "function" ? friendSVG(n) : "";
  const icon = Object.fromEntries(STACK_LAYERS.map((l, i) => [l[1], STACK_ICONS[i]]));
  const layers = STACK_LAYERS.filter(l => !l[5] || stackTargetExists(l[5]));
  const top = layers.length - 1;
  return `<section class="stack-fig" aria-labelledby="stackTitle">
    <h2 id="stackTitle">The Semiconductor Industry Stack</h2>
    <p class="stack-cap">Eight layers, from the sand to the finished product. Click a layer to open the related notes.</p>
    <div class="stack-cat" aria-hidden="true"><div data-friend="cat">${art("cat")}</div></div>
    <ol class="stack" style="--n:${top}">${layers.map(([kind, name, desc, cos, size, href, more], i) => `
      <li class="layer ${kind}${href ? "" : " nolink"}" style="--d:${i}">
        <span class="lvl" aria-hidden="true"><span class="lyr-ico">${art(icon[name])}</span><span class="lvl-n">${top - i + 1}</span></span>
        <div class="lyr-main">${href ? `<a class="lyr-name" href="#/${href}">${name}</a>` : `<span class="lyr-name">${name}</span>`}<span class="lyr-cap">${desc}</span>
          <span class="lyr-cos">${cos}</span></div>
        <div class="lyr-side"><span class="lyr-size" title="2024 market size"><span class="coin" aria-hidden="true">${art("coin")}</span>${size}</span>
          <div class="lyr-more">${more.filter(m => stackTargetExists(m[0])).map(([h, t]) => `<a href="#/${h}">${t}</a>`).join("")}</div></div>
      </li>`).join("")}
    </ol>
    <p class="stack-key"><span><i class="sys"></i>Products</span><span><i class="design"></i>Design</span><span><i class="mfg"></i>Manufacturing and supply</span></p>
    <p class="stack-src">Layers, companies, and 2024 market sizes from <a href="${STACK_SRC}" target="_blank" rel="noopener">8 Layers of the Semiconductor Industry (TestFlow)</a>. The article bills the industry as a $1 trillion ecosystem; the System Companies figure counts finished products, so the layers don't sum to that.</p>
  </section>`;
}

/* ---------- The Linux software stack (top of the Systems Software tab) ----------
   A distribution box holding the program, libraries, glibc, and the kernel,
   a compilers column that builds it, and the ABI and ISA bands underneath.
   Two layouts: a wide one, and a tall one for phones (CSS shows one).
   Links whose target doesn't exist are drawn without a link. */
function swTargetExists(href) {
  const [a, b] = href.split("/");
  if (a === "t") return TABS.some(t => t.id === b);
  return stackTargetExists(href);
}

/* A box that links to its notes if the target exists. kind: core | mem | io | band */
function swBox(x, y, w, h, href, lines, kind, tip) {
  if (swTargetExists(href)) return fpBlock(x, y, w, h, href, lines, kind, tip);
  const cx = x + w / 2, ty = y + h / 2 + (lines.length > 1 ? -2 : 5);
  return `<g class="fpb nolink ${kind}"><rect class="b" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>
    <text class="l" x="${cx}" y="${ty}">${svgEsc(lines[0])}</text>${lines[1] ? `<text class="s" x="${cx}" y="${ty + 15}">${svgEsc(lines[1])}</text>` : ""}</g>`;
}

function swDistroLabel(x, y, anchor) {
  const t = `<text x="${x}" y="${y}"${anchor ? ` text-anchor="${anchor}"` : ""}>Linux distribution</text>`;
  return swTargetExists("stk-distro")
    ? `<a href="#/stk-distro" class="fp-title sw-dist" aria-label="Linux distribution"><title>Linux distribution: what it picks and ships</title>${t}</a>`
    : `<g class="fp-title sw-dist">${t}</g>`;
}

function swLayout(wide) {
  const id = wide ? "w" : "t";
  const B = swBox;
  const prog = ["comp-load", ["Your program"], "core", "Your program: loading and running"];
  const libs = ["stk-libs", ["Libraries", ".a and .so"], "core", "Libraries: static, shared, and versioned"];
  const glibc = ["stk-glibc", ["glibc", "C library + loader"], "core", "glibc and the C runtime"];
  const kern = ["t/os", ["Linux kernel"], "io", "Linux kernel: the Operating System tab"];
  const gcc = ["r/comp", ["gcc"], "mem", "GCC: Compilers and the Toolchain"];
  const clang = ["r/comp", ["clang"], "mem", "Clang: Compilers and the Toolchain"];
  const llvm = ["r/comp", ["LLVM"], "mem", "LLVM: Compilers and the Toolchain"];
  const abi = ["stk-abi", ["ABI", "calling convention, data layout, system calls"], "band", "ABI compatibility in practice"];
  const isa = ["r/isa", ["ISA", "x86-64, ARM64, RISC-V"], "band", "Instruction set architecture"];
  const box = (x, y, w, h, [href, lines, kind, tip]) => B(x, y, w, h, href, lines, kind, tip);
  const defs = `<defs><marker id="ah-sw-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ah aux" d="M0,0 L10,5 L0,10 z"/></marker></defs>`;
  const arrow = d => `<path class="aux-ln" d="${d}" marker-end="url(#ah-sw-${id})"/>`;
  if (wide) return `<svg class="fp sw-stack sw-wide" viewBox="0 0 760 374" role="group" aria-label="The Linux software stack. A Linux distribution holds your program, libraries, glibc, and the Linux kernel. gcc and clang with LLVM build it. Everything rests on the ABI and the ISA. Each layer links to its notes.">${defs}
    <rect class="sw-box" x="20" y="14" width="548" height="242" rx="6"/>
    ${swDistroLabel(36, 38)}
    ${box(40, 52, 508, 52, prog)}
    ${box(40, 116, 248, 64, libs)}
    ${box(300, 116, 248, 64, glibc)}
    ${box(40, 192, 508, 52, kern)}
    <text class="sw-note" x="680" y="40">Compilers</text>
    ${box(620, 52, 120, 44, gcc)}
    ${box(620, 124, 120, 44, clang)}
    ${box(620, 196, 120, 44, llvm)}
    ${arrow("M680,168 L680,192")}
    ${arrow("M620,74 L572,74")}
    ${arrow("M620,218 L572,218")}
    <text class="sw-note" x="595" y="66">build</text><text class="sw-note" x="595" y="210">build</text>
    ${box(20, 270, 720, 40, abi)}
    ${box(20, 318, 720, 46, isa)}
  </svg>`;
  return `<svg class="fp sw-stack sw-tall" viewBox="0 0 400 498" role="group" aria-label="The Linux software stack. gcc and clang with LLVM build a Linux distribution, which holds your program, libraries, glibc, and the Linux kernel. Everything rests on the ABI and the ISA. Each layer links to its notes.">${defs}
    <text class="sw-note" x="200" y="18">Compilers</text>
    ${box(14, 28, 104, 42, gcc)}
    ${box(148, 28, 104, 42, clang)}
    ${box(282, 28, 104, 42, llvm)}
    ${arrow("M252,49 L278,49")}
    ${arrow("M66,70 L66,104")}
    ${arrow("M334,70 L334,104")}
    <text class="sw-note" x="200" y="96">build</text>
    <rect class="sw-box" x="6" y="108" width="388" height="246" rx="6"/>
    ${swDistroLabel(20, 130)}
    ${box(20, 142, 360, 50, prog)}
    ${box(20, 204, 174, 72, libs)}
    ${box(206, 204, 174, 72, glibc)}
    ${box(20, 288, 360, 50, kern)}
    ${box(6, 368, 388, 56, abi)}
    ${box(6, 434, 388, 56, isa)}
  </svg>`;
}

function swStackSVG() {
  return `<figure class="fp-fig sw-fig">
  ${swLayout(true)}${swLayout(false)}
  <figcaption class="sw-cap">Click a layer to open its notes.</figcaption></figure>`;
}
