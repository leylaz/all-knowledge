/* The animated windows on the home page: MESI on top of Memory System, a perf
   session on top of Performance Modeling, the scheduler on top of Operating
   System, the H100 on top of the GPUs tab, Mavi's Markov chain on top of Math
   Foundations, and three on the AI tab, each beside the region it belongs to. renderHome places them with top and beside,
   and starts them with start.

   A window is { id, file, name, hint, vb: [w, h], buttons: [[group, key, label]], make(c) }.
   make draws into c.svg, speaks in the status line with c.say, and returns
   { tick(dt), set(group, key) }, dt in seconds. The first button of a group is
   the one pressed at the start, or the one named in first, and the group "go" holds actions.
   Blocks link through link(), with ids from a table marked by to(), and
   tools/check.js checks the page ids.
   No DOM access at the top level. */

const TAB_WINDOWS = (() => {
const LIST = {}, add = w => LIST[w.id] = w;
const TOP = { memsys: "mesi", perf: "perf", os: "sched", gpu: "h100", math: "markov" }, BESIDE = { gen: "denoise", llm: "token", accel: "systolic" };

/* ---------- Drawing ---------- */
const NS = "http://www.w3.org/2000/svg";
const symSize = {};
function buildSyms() {
  let out = "";
  const add = (id, w, h, art) => { symSize[id] = [w, h]; out += `<symbol id="s-${id}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${art}</symbol>`; };
  for (const n of Object.keys(FRIENDS)) {
    const svg = n === "kitten" ? kittenSVG() : friendSVG(n), [, w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
    add(n, w, h, svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, ""));
  }
  document.body.insertAdjacentHTML("beforeend", `<svg id="winSyms" width="0" height="0" style="position:absolute" aria-hidden="true">${out}</svg>`);
}
/* A sprite standing on (x, y), z units per pixel. */
const spr = (n, x, y, z, cls = "poke") => { const [w, h] = symSize[n]; return `<use class="${cls}" href="#s-${n}" x="${x - w * z / 2}" y="${y - h * z}" width="${w * z}" height="${h * z}"/>`; };
/* The same, at a set height. */
const sprH = (n, x, y, h) => spr(n, x, y, h / symSize[n][1]);
const txt = (x, y, t, cls = "", size) => `<text x="${x}" y="${y}" class="${cls}"${size ? ` style="font-size:${size}px"` : ""}>${t}</text>`;
const box = (x, y, w, h, cls = "card") => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const link = (page, label, art) => `<a href="#/${page}" aria-label="${label}"><title>${label}</title>${art}</a>`;
/* Marks a page id kept in a table, for tools/check.js. */
const to = page => page;
const node = (parent, html, tag = "g") => { const g = document.createElementNS(NS, tag); g.innerHTML = html; parent.append(g); return g; };
const at = (el, x, y, s) => el.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})${s ? ` scale(${s} 1)` : ""}`);
const lerp = (a, b, u) => a + (b - a) * u, clamp = u => Math.max(0, Math.min(1, u)), ease = u => (u = clamp(u), u * u * (3 - 2 * u));
const expo = mean => -Math.log(1 - Math.random()) * mean;
const pickBy = p => { let r = Math.random(), i = 0; while (i < p.length - 1 && (r -= p[i]) >= 0) i++; return i; };
const num = n => n.toLocaleString("en-US");

/* ---------- The windows ---------- */
/* One token at a time. The words and scores are made up. The steps are the real ones. */
add({ id: "token", file: "next_token.exe", name: "The Next Word Machine",
  hint: "The words and odds are made up. The steps are the real ones, with one layer drawn.",
  vb: [1000, 450], buttons: [["t", "0.2", "Temperature 0.2"], ["t", "1", "1.0"], ["t", "2", "2.0"]], first: { t: "1" },
  make(c) {
    const SLOT = [[["The", 1]], [["sleepy", .55], ["tiny", .3], ["brave", .15]], [["cat", .6], ["ghost", .25], ["chip", .15]], [["chased", .5], ["hugged", .3], ["guarded", .2]],
      [["the", .7], ["a", .3]], [["moon", .4], ["mug", .3], ["star", .2], ["cloud", .1]], [["softly", .45], ["twice", .35], ["forever", .2]], [[".", 1]]];
    const SCORE = [.1, .6, 2, 1.3, .2, 1.6, .4, .1], X = i => 74 + i * 121.5, W = 110, TY = 172;
    let temp = 1, words, phase, t, odds, pick, hop;
    c.svg.innerHTML = link("llm-kvcache", "Opens The KV Cache", box(12, 12, 976, 86, "ls hv") + txt(26, 40, "KV cache shelf", "", 25)) + `<g class="jars"></g><g class="arcs"></g><g class="words"></g>` +
      link("llm-attention", "Opens Attention, Step by Step", `<g class="m0">${box(12, 306, 180, 130, "fp2 hv")}</g>` + txt(102, 336, "Attention", "mid", 28)) + sprH("ghost", 102, 424, 72) +
      link("llm-block", "Opens The Rest of the Block", `<g class="m1">${box(216, 306, 180, 130, "fe hv")}</g>` + txt(306, 336, "MLP", "mid", 28)) + sprH("mug", 306, 424, 72) +
      link("llm-output", "Opens From Vector to Next Token", `<g class="m2">${box(420, 306, 568, 130, "co hv")}</g>` + txt(434, 334, "Odds for the next word", "", 25)) + `<g class="odds"></g><g class="bead"></g><g class="fly"></g>`;
    const $ = s => c.svg.querySelector(s), arcs = $(".arcs"), wordsEl = $(".words"), jars = $(".jars"), oddsEl = $(".odds"), bead = node($(".bead"), `<rect x="-9" y="-9" width="18" height="18" fill="#FFE27A" stroke="var(--sp-line)" stroke-width="3"/>`), fly = $(".fly");
    const tile = (w, cls) => box(-W / 2, -26, W, 50, cls) + `<text class="mid" y="9" style="font-size:30px">${w}</text>`;
    const add = w => { const i = words.length; words.push(w); at(node(wordsEl, tile(w, i ? "sr" : "ms")), X(i), TY); };
    const jar = i => at(node(jars, ["K", "V"].map((k, j) => `<g class="poke"><rect x="${-34 + j * 36}" y="-32" width="30" height="34" fill="var(--c-${j ? "fe" : "fp"})" stroke="var(--c-${j ? "fe" : "fp"}-l)" stroke-width="2"/><rect x="${-31 + j * 36}" y="-37" width="24" height="6" fill="var(--c-${j ? "fe" : "fp"}-l)"/><text class="mid" x="${-19 + j * 36}" y="-7" style="font-size:24px">${k}</text></g>`).join("")), X(i), 90);
    const glow = k => [0, 1, 2].forEach(i => $(".m" + i).querySelector("rect").classList.toggle("now", i === k));
    const begin = () => { words = []; wordsEl.innerHTML = jars.innerHTML = ""; add("The"); go(0); };
    const go = p => {
      phase = p; t = 0; glow(p < 3 ? p : -1); arcs.innerHTML = ""; if (p !== 3) fly.innerHTML = ""; if (p < 2) oddsEl.innerHTML = "";
      bead.style.display = p === 1 ? "" : "none";
      const i = words.length - 1;
      if (p === 0) {
        const e = words.map((_, j) => Math.exp(SCORE[j])), s = e.reduce((a, b) => a + b);
        arcs.innerHTML = e.map((v, j) => { const w = v / s, d = Math.abs(X(i) - X(j)); return `<path pathLength="1" stroke-dasharray="1" d="M${X(i)} ${TY + 26}${d ? `C${X(i)} ${TY + 46 + d * .12} ${X(j)} ${TY + 46 + d * .12} ${X(j)} ${TY + 28}` : `c-30 34 30 34 6 2`}" fill="none" stroke="var(--c-fp-l)" stroke-width="${(1.5 + w * 14).toFixed(1)}"/>`; }).join("");
        jar(i); c.say(i ? `"${words[i]}" looks back at ${i === 1 ? "1 earlier word" : i + " earlier words"} and itself` : `"The" starts the story, with only itself to look at`);
      } else if (p === 1) c.say("The MLP mixes in what the model knows");
      else if (p === 2) {
        const s = SLOT[words.length], q = s.map(o => Math.pow(o[1], 1 / temp)), z = q.reduce((a, b) => a + b);
        odds = q.map(v => v / z); pick = pickBy(odds);
        oddsEl.innerHTML = s.map((o, k) => txt(500, 360 + k * 23, o[0], "end", 24) + `<rect x="512" y="${346 + k * 23}" width="${(odds[k] * 390).toFixed(1)}" height="15" fill="var(--c-coh-l)"/>` + txt(520 + odds[k] * 390, 360 + k * 23, (odds[k] * 100).toFixed(0) + "%", "mut", 22)).join("");
        c.say("Softmax turns scores into odds");
      } else if (p === 3) {
        oddsEl.querySelectorAll("rect")[pick].setAttribute("fill", "var(--c-fp-l)");
        hop = node(fly, tile(SLOT[words.length][pick][0], "fp2")); at(hop, 480, 354 + pick * 23);
        c.say(`Picked "${SLOT[words.length][pick][0]}" at ${(odds[pick] * 100).toFixed(0)}%`);
      } else c.say(words.slice(0, -1).join(" ") + ". The end ♥");
    };
    begin();
    return {
      set(g, v) { temp = +v; if (phase === 2) go(2); },
      tick(dt) {
        t += dt;
        const i = words.length - 1;
        if (phase === 0) { arcs.querySelectorAll("path").forEach(p => p.setAttribute("stroke-dashoffset", 1 - ease(t / .7))); if (t > 1.5) go(1); }
        else if (phase === 1) { const u = t / 1.1; at(bead, u < .4 ? lerp(X(i), 102, ease(u / .4)) : lerp(102, 306, ease((u - .4) / .4)), u < .4 ? lerp(TY + 40, 356, ease(u / .4)) : 356); if (u > 1) go(2); }
        else if (phase === 2) { if (t > 1.3) go(3); }
        else if (phase === 3) {
          const u = ease(t / .8); at(hop, lerp(480, X(i + 1), u), lerp(354 + pick * 23, TY, u) - Math.sin(Math.PI * u) * 34);
          if (t > .9) { const w = SLOT[words.length][pick][0]; fly.innerHTML = ""; add(w); go(words.length === SLOT.length ? 4 : 0); }
        } else if (t > 3.2) begin();
      }
    };
  } });

/* A weight-stationary systolic array that really computes Y = X W. Input t reaches PE (r, c) in cycle t + r + c. */
add({ id: "systolic", file: "systolic.exe", name: "Bucket Brigade",
  hint: "Weight-stationary: the weights stay put, and input t reaches PE (r, c) in cycle t + r + c.",
  vb: [1000, 430], buttons: [["go", "new", "New Numbers"]],
  make(c) {
    const N = 4, T = 8, P = 78, OX = 300, OY = 40, S = 60, CY = .95;
    let Wt, Xs, k, u, rest, beads, saidK;
    const rnd = n => Math.floor(Math.random() * n), px = q => OX + q * P, py = r => OY + r * P;
    const psum = (t, r, q) => { let s = 0; for (let i = 0; i <= r; i++) s += Xs[t][i] * Wt[i][q]; return s; };
    const start = () => {
      Wt = Array.from({ length: N }, () => Array.from({ length: N }, () => 1 + rnd(3))); Xs = Array.from({ length: T }, () => Array.from({ length: N }, () => rnd(4)));
      k = 0; u = 0; rest = 0; saidK = -1;
      let a = txt(20, 26, "inputs →", "lit", 24);
      for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) a += link("accel-systolic", `PE (${r}, ${q}) holds weight ${Wt[r][q]}: opens Systolic Arrays`, `<g class="pe">${box(px(q), py(r), S, S, "sr hv")}<g class="face"><rect x="${px(q) + 17}" y="${py(r) + 17}" width="6" height="8"/><rect x="${px(q) + 37}" y="${py(r) + 17}" width="6" height="8"/><rect class="mo" x="${px(q) + 26}" y="${py(r) + 28}" width="8" height="3"/></g>${txt(px(q) + 24, py(r) + 53, "×" + Wt[r][q], "mid", 24)}</g>`);
      a += txt(px(0) - 14, py(4) + 34, "sums ↓", "end hot", 24) + `<g class="beads" style="pointer-events:none"></g>` + box(690, 20, 290, 392, "card") + txt(835, 50, "Y = X · W, filling in", "mid", 26);
      for (let t = 0; t < T; t++) { a += txt(712, 92 + t * 40, "y" + t, "mut", 24); for (let q = 0; q < N; q++) a += box(752 + q * 54, 67 + t * 40, 46, 33, "dash"); }
      c.svg.innerHTML = a + `<g class="ys"></g>`;
      c.pes = [...c.svg.querySelectorAll(".pe")]; c.ys = c.svg.querySelector(".ys");
      beads = [];
      const g = c.svg.querySelector(".beads");
      for (let t = 0; t < T; t++) for (let r = 0; r < N; r++) beads.push({ x: true, t, r, el: node(g, `<circle r="13" fill="var(--c-fe-l)" stroke="var(--sp-line)" stroke-width="2.5"/><text class="mid" y="7" style="font-size:21px;fill:#10204A">${Xs[t][r]}</text>`) });
      for (let t = 0; t < T; t++) for (let q = 0; q < N; q++) { const el = node(g, `<rect x="-15" y="-12" width="30" height="24" fill="var(--c-fp-l)" stroke="var(--sp-line)" stroke-width="2.5"/><text class="mid" y="7" style="font-size:21px;fill:#3A1030">0</text>`); beads.push({ t, q, el, tx: el.lastChild }); }
    };
    start();
    return {
      set: start,
      tick(dt) {
        if (rest > 0) { if ((rest -= dt) <= 0) start(); return; }
        u += dt / CY; if (u >= 1) { u = 0; k++; }
        const m = ease(u / .45), work = u > .4;
        for (const b of beads) {
          if (b.x) { const q = k - b.t - b.r; b.el.style.display = q >= -3 && q <= N ? "" : "none"; b.el.style.opacity = q === N ? 1 - m : q === -3 ? m : 1; at(b.el, px(q - 1 + m) + 2, py(b.r) + 6); }
          else {
            const r = k - b.t - b.q, show = r >= 0 && r <= N; b.el.style.display = show ? "" : "none";
            if (!show) continue;
            at(b.el, px(b.q) + S - 4, py(r === 0 ? 0 : r - 1 + m) + S - 2); b.el.style.opacity = r === 0 && !work ? 0 : 1;
            b.tx.textContent = r === N ? psum(b.t, N - 1, b.q) : work || r === 0 ? psum(b.t, r, b.q) : psum(b.t, r - 1, b.q);
            if (r === N && u > .6 && !b.done) { b.done = true; node(c.ys, `<g class="cellY" data-t="${b.t}" data-q="${b.q}">${box(752 + b.q * 54, 67 + b.t * 40, 46, 33, "fp2")}${txt(775 + b.q * 54, 92 + b.t * 40, psum(b.t, N - 1, b.q), "mid", 25)}</g>`); }
          }
        }
        let busy = 0;
        c.pes.forEach((pe, i) => { const r = i >> 2, q = i & 3, t = k - r - q, on = t >= 0 && t < T; if (on) busy++; pe.style.opacity = on ? 1 : .55; pe.querySelector(".face").setAttribute("fill", on ? "var(--pad)" : "var(--muted)"); pe.querySelectorAll(".face rect:not(.mo)").forEach(e => e.setAttribute("height", on ? work ? 8 : 5 : 2)); });
        if (k !== saidK) { saidK = k; c.say(busy ? `Cycle ${k}: ${busy} of 16 PEs busy${busy === 16 ? ", full house!" : k < 6 ? ", still filling" : ", draining"}` : `Done after ${k} cycles of work, all 8 rows of Y are in`); }
        if (k >= T + 2 * N - 1) rest = 2.6;
      }
    };
  } });

/* x_t = sqrt(a) x_0 + sqrt(1 - a) noise with the cosine schedule. The reverse walk knows the answer, unlike a real model. */
add({ id: "denoise", file: "denoise.exe", name: "Who's in the Static?",
  hint: "A real model has to predict the noise. This one already knows who is hiding.",
  vb: [1000, 390], buttons: [["go", "new", "New Mystery"]],
  make(c) {
    const G = 20, WHO = [["cat", "Mavi"], ["moon", "the moon"], ["ghost", "the ghost"], ["mug", "the mug"], ["computer", "the computer"], ["chip", "Ipsy the chip"], ["blueberry", "a blueberry"]];
    let who = 0, base, eps, t, last, rest, inTheme;
    const themeNow = () => document.documentElement.getAttribute("data-theme");
    const a = s => Math.cos((s / 1000 + .008) / 1.008 * Math.PI / 2) ** 2, cv = document.createElement("canvas"); cv.width = cv.height = G;
    const stops = [1000, 750, 500, 250, 0], tx = s => 420 + (1 - s / 1000) * 500;
    c.svg.innerHTML = link("gen-diffusion", "Opens Diffusion Models", box(18, 18, 330, 330, "co hv") + `<image class="big" x="28" y="28" width="310" height="310" style="image-rendering:pixelated"/>`) +
      txt(384, 50, "", "lab", 32) + stops.map((s, i) => box(tx(s) - 48, 80, 96, 96, "dash") + `<image class="st" x="${tx(s) - 45}" y="83" width="90" height="90" style="image-rendering:pixelated"/>` + txt(tx(s), 200, "t = " + num(s), "mid mut", 23)).join("") +
      `<path class="wire" d="M400 314H944"/>` + Array.from({ length: 21 }, (_, i) => `<path class="wire" d="M${tx(i * 50)} 314v${i % 5 ? 8 : 16}"/>`).join("") + txt(384, 374, "all noise", "mut", 24) + txt(952, 374, "all picture", "mut end", 24) + `<g class="walk"></g>`;
    const big = c.svg.querySelector(".big"), sts = [...c.svg.querySelectorAll(".st")], lab = c.svg.querySelector(".lab"), walk = node(c.svg.querySelector(".walk"), spr("kitten", 0, 0, 4.4));
    const rgb = v => { const m = /^var\((.*)\)$/.exec(v); if (m) v = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim(); return worldHex(v); };
    const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
    const frame = s => {
      const g = cv.getContext("2d"), im = g.createImageData(G, G), k = Math.sqrt(a(s)), n = Math.sqrt(1 - a(s));
      for (let i = 0; i < G * G; i++) { for (let j = 0; j < 3; j++) im.data[i * 4 + j] = ((k * base[i * 3 + j] + n * eps[i * 3 + j]) + 1) * 127.5; im.data[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0); return cv.toDataURL();
    };
    /* The picture in the theme's own colors, scaled to -1 to 1. */
    const paint = () => {
      inTheme = themeNow();
      const f = FRIENDS[WHO[who][0]], px = f.px, ox = (G - px[0].length) >> 1, oy = (G - px.length) >> 1, bg = rgb("var(--surface)");
      base = [];
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
        const ch = (px[y - oy] || "")[x - ox] || ".", col = ch === "." ? bg : rgb(ch === "E" || ch === "F" ? f.eye : ch === "H" ? "#FFFFFF" : FRIEND_INK[ch]);
        col.forEach(v => { base.push(v / 127.5 - 1); });
      }
    };
    const start = () => {
      who = (who + 1 + Math.floor(Math.random() * (WHO.length - 1))) % WHO.length;
      eps = Array.from({ length: G * G * 3 }, gauss);
      paint(); t = 1000; last = -1; rest = 0; sts.forEach(s => s.removeAttribute("href"));
    };
    start();
    return {
      set: start,
      tick(dt) {
        if (inTheme !== themeNow()) { paint(); last = -1; sts.forEach(s => s.removeAttribute("href")); }
        else if (rest > 0) { if ((rest -= dt) <= 0) start(); return; }
        t = Math.max(0, t - dt * 130);
        const s = Math.ceil(t / 20) * 20;
        at(walk, tx(t), 312 - Math.floor(Math.abs(Math.sin(t / 22)) * 3) * 4, -1);
        if (s === last) return;
        last = s; big.setAttribute("href", frame(s)); lab.textContent = `Step ${num(s)}: ${(a(s) / a(0) * 100).toFixed(0)}% of the variance is picture`;
        stops.forEach((q, i) => { if (s <= q && !sts[i].hasAttribute("href")) sts[i].setAttribute("href", frame(q)); });
        c.say(s > 700 ? "Just static. Any guesses?" : s > 400 ? "Something is in there" : s > 0 ? "Oh! Almost" : `It was ${WHO[who][1]}! ♥`);
        if (s === 0) rest = 3.4;
      }
    };
  } });
add({ id: "h100", file: "h100.exe", name: "The Sleepy H100",
  hint: "An H100 SXM: 132 of 144 SMs and 5 of 6 HBM sites are in use. Which SMs are off varies from chip to chip. Click any block to open its notes.",
  vb: [1200, 600], buttons: [["go", "launch", "Launch a Kernel"]],
  make(c) {
    const TOTAL = 1056, gx = g => 160 + g % 4 * 222.5, gy = g => g < 4 ? 84 : 336, off = g => g % 2 ? 1 : 2;
    let sm = "", art = box(8, 8, 1184, 584) + `<rect x="150" y="20" width="900" height="560" fill="var(--c-die)" stroke="var(--edge-line)" stroke-width="3"/>`;
    art += link("gpu-launch", "GigaThread engine: hands blocks to SMs", box(160, 30, 880, 44, "ms hv") + txt(600, 60, "GigaThread engine", "mid", 27));
    for (let g = 0; g < 8; g++) {
      art += link("gpu-visual", `GPC ${g}: opens GPU Hierarchy in Motion`, box(gx(g), gy(g), 212.5, 170, "fe hv") + txt(gx(g) + 106, gy(g) + 27, `GPC ${g}`, "mid", 26));
      for (let i = 0; i < 18; i++) {
        const x = gx(g) + 8 + i % 6 * 33.3, y = gy(g) + 38 + Math.floor(i / 6) * 43;
        if (i >= 18 - off(g)) { art += box(x, y, 29, 37, "dash"); continue; }
        sm += link("cuda-cores", "One SM: opens What a CUDA Core Is", `<g class="sm"><rect class="b sr" x="${x}" y="${y}" width="29" height="37"/><rect class="eye" x="${x + 7}" y="${y + 15}" width="4" height="2"/><rect class="eye" x="${x + 18}" y="${y + 15}" width="4" height="2"/><rect class="mouth" x="${x + 11}" y="${y + 23}" width="7" height="2"/></g>`);
      }
    }
    art += link("r/gmem", "L2 cache, 50 MB: opens GPU Memory System", box(160, 264, 880, 62, "co hv") + txt(600, 304, "L2 cache · 50 MB", "mid", 32));
    art += link("accel-scale", "NVLink: opens Scaling Out", box(160, 516, 880, 54, "ms hv") + txt(600, 552, "NVLink to the other GPUs", "mid", 27));
    const hy = i => 24 + i % 3 * 188, hbm = [0, 1, 2, 3, 4];
    hbm.forEach(i => { const x = i < 3 ? 18 : 1072; art += link("gpu-coalescing", `HBM3 stack ${i}, 16 GB: opens Memory Coalescing`, box(x, hy(i), 110, 176, "ls hv") + [0, 1, 2, 3].map(k => `<path d="M${x + 8} ${hy(i) + 118 + k * 13}h94" stroke="var(--c-lsu-l)" stroke-width="2"/>`).join("") + txt(x + 55, hy(i) + 32, `HBM ${i}`, "mid", 26) + txt(x + 55, hy(i) + 56, "16 GB", "mid mut", 21)) + sprH(["mug", "ghost", "moon", "chip", "computer"][i], x + 55, hy(i) + 111, 46); });
    art += box(1072, hy(5), 110, 176, "dash") + txt(1127, hy(5) + 34, "no memory", "mid mut", 21) + txt(1127, hy(5) + 56, "at this site", "mid mut", 21) + spr("catNap", 1127, hy(5) + 140, 5);
    c.svg.innerHTML = art + sm;
    const sms = [...c.svg.querySelectorAll(".sm")].map(el => ({ el, state: "", t: 0, eyes: el.querySelectorAll(".eye") })), pk = node(c.svg, "");
    pk.style.pointerEvents = "none";
    let left = 0, phase = "rest", t = .6, packets = [], due = 0, said = 0;
    const look = (s, k) => { s.state = k; s.el.setAttribute("class", "sm " + k); s.eyes.forEach(e => e.setAttribute("height", k === "on" ? 6 : 2)); };
    const launch = () => { left = TOTAL; phase = "run"; sms.forEach((s, i) => { look(s, ""); s.t = i * .006; }); };
    return {
      set: launch,
      tick(dt) {
        t -= dt;
        if (phase === "rest" && t <= 0) launch();
        if (phase === "run") {
          let busy = 0;
          for (const s of sms) {
            if ((s.t -= dt) <= 0) { if (left > 0) { left--; look(s, "on"); s.t = .7 + Math.random() * 1.1; } else if (s.state) look(s, ""); }
            if (s.state) busy++;
          }
          if ((said -= dt) <= 0) { said = .25; c.say(`${busy} of 132 SMs awake, ${num(left)} of ${num(TOTAL)} blocks still waiting`); }
          if (!left && !busy) { phase = "party"; t = 2.4; sms.forEach(s => look(s, "yay")); c.say("Kernel done! Everyone gets a nap"); }
          if ((due -= dt) <= 0 && busy > 20) {
            due = .09;
            const h = Math.floor(Math.random() * 5), g = Math.floor(Math.random() * 8), side = h < 3 ? 139 : 1061, x = gx(g) + 30 + Math.random() * 150;
            const el = node(pk, `<rect x="-6" y="-6" width="12" height="12" fill="${["#FF9CCB", "#FFE27A", "#8FE8C8", "#9ED8FF"][h % 4]}" stroke="var(--sp-line)" stroke-width="2"/>`);
            packets.push({ el, s: 0, p: [[h < 3 ? 128 : 1072, hy(h) + 88], [side, hy(h) + 88], [side, 318], [x, 318], [x, g < 4 ? 250 : 340]] });
          }
        } else if (phase === "party" && t <= 0) { phase = "rest"; t = 1.6; sms.forEach(s => look(s, "")); }
        packets = packets.filter(p => {
          let d = p.s += 420 * dt;
          for (let i = 0; i < p.p.length - 1; i++) {
            const [a, b] = [p.p[i], p.p[i + 1]], n = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
            if (d <= n) { at(p.el, lerp(a[0], b[0], n ? d / n : 1), lerp(a[1], b[1], n ? d / n : 1)); return true; }
            d -= n;
          }
          p.el.remove(); return false;
        });
      }
    };
  } });

add({ id: "markov", file: "mavi_chain.exe", name: "Mavi's Markov Day",
  hint: "The dashed boxes are the steady state, solved from the matrix. He starts with 20,000 steps behind him, so press Forget the Past to watch the bars find it again.",
  vb: [1000, 420], buttons: [["sp", "1", "Normal"], ["sp", "8", "Fast"], ["go", "reset", "Forget the Past"]],
  make(c) {
    const S = ["Nap", "Snack", "Zoomies"], M = [[.6, .3, .1], [.3, .2, .5], [.5, .2, .3]], P = [[130, 312], [335, 112], [540, 312]], CLS = ["fe", "fp2", "ls"], INK = ["fe", "fp", "lsu"];
    let pi = [1, 0, 0]; for (let i = 0; i < 200; i++) pi = pi.map((_, j) => pi.reduce((s, v, k) => s + v * M[k][j], 0));
    let cur = 0, to = 0, t = 0, n = [0, 0, 0], sp = 1, look = "";
    const FLOOR = 310, TALL = 400, BX = i => 682 + i * 107;
    for (let i = 0; i < 20000; i++) n[cur = pickBy(M[cur])]++;
    to = cur;
    const ctl = (i, j) => { const [a, b] = [P[i], P[j]], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy); /* bend each way apart */ return [(a[0] + b[0]) / 2 - dy / d * 58, (a[1] + b[1]) / 2 + dx / d * 58]; };
    let art = `<defs><marker id="mk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--muted)"/></marker></defs>`;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) {
      const q = ctl(i, j), cut = (p, z) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + (q[0] - p[0]) * z / d, p[1] + (q[1] - p[1]) * z / d]; }, a = cut(P[i], 60), b = cut(P[j], 66);
      art += `<path d="M${a}Q${q} ${b}" fill="none" stroke="var(--muted)" stroke-width="3" marker-end="url(#mk)"/>` + txt((a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4 + 8, M[i][j], "mid lit", 27).replace("<text", '<text paint-order="stroke" stroke="var(--c-die)" stroke-width="9"');
    }
    P.forEach(([x, y], i) => art += link("math-markov", `${S[i]}: opens Markov Chains`, `<circle class="${CLS[i]} hv" cx="${x}" cy="${y}" r="56"/>`) + txt(x, y + (i === 1 ? -68 : 84), `${S[i]}, stays ${M[i][i]}`, "mid", 25));
    art += link("math-steady", "Opens Steady State and Balance", box(660, 24, 322, 372, "card hv") + txt(821, 58, "Share of the day", "mid", 28)) + S.map((s, i) => txt(714 + i * 107, 340, s, "mid", 24) + `<rect class="bar" x="${BX(i)}" width="64" fill="var(--c-${INK[i]}-l)"/><rect class="goal" x="${BX(i)}" y="${FLOOR - pi[i] * TALL}" width="64" height="${pi[i] * TALL}"/>` + txt(714 + i * 107, 0, "", "mid pct", 24)).join("") + txt(821, 380, "", "mid mut tally", 23);
    c.svg.innerHTML = art;
    const who = node(c.svg, ""), bars = c.svg.querySelectorAll(".bar"), tally = c.svg.querySelector(".tally"), pct = c.svg.querySelectorAll(".pct");
    const dress = k => { if (k === look) return; look = k; who.innerHTML = spr(k, 0, 0, k === "kitten" ? 4.6 : k === "catNap" ? 4.4 : 4.6); };
    const count = () => {
      const s = n[0] + n[1] + n[2];
      bars.forEach((b, i) => { const v = s ? n[i] / s : 0; b.setAttribute("y", FLOOR - v * TALL); b.setAttribute("height", v * TALL); pct[i].setAttribute("y", FLOOR - Math.max(v, pi[i]) * TALL - 9); pct[i].textContent = s ? (v * 100).toFixed(1) + "%" : ""; });
      tally.textContent = `${num(s)} steps, dashed = steady state`;
    };
    count();
    return {
      set(g, v) { if (g === "sp") sp = +v; else { n = [0, 0, 0]; count(); } },
      tick(dt) {
        t += dt * sp;
        const [a, b] = [P[cur], P[to]], u = ease(t / .8);
        if (cur === to) { dress(["catNap", "cat", "kitten"][cur]); at(who, a[0], a[1] + 34 - (cur ? Math.sin(Math.PI * u) * 22 : 0)); }
        else { dress(t > .75 ? ["catNap", "cat", "kitten"][to] : "kitten"); const q = ctl(cur, to), v = 1 - u; at(who, v * v * a[0] + 2 * v * u * q[0] + u * u * b[0], v * v * a[1] + 2 * v * u * q[1] + u * u * b[1] + 34 - Math.sin(Math.PI * u) * 26, b[0] > a[0] && u < .98 && t <= .75 ? -1 : 1); }
        if (t > 1.5) { t = 0; cur = to; n[cur]++; count(); to = pickBy(M[cur]); if (sp === 1) c.say(to === cur ? ["Five more minutes", "One more snack", "Still zooming"][cur] : ["Nap time", "Is that the treat bag?", "ZOOMIES"][to]); else c.say(`Shares: nap ${(pi[0] * 100).toFixed(1)}%, snack ${(pi[1] * 100).toFixed(1)}%, zoomies ${(pi[2] * 100).toFixed(1)}% in the long run`); }
      }
    };
  } });

/* Linux's EEVDF pick rule on one CPU: of the tasks at or behind the average vruntime, run the one with the earliest virtual deadline. */
add({ id: "sched", file: "scheduler.exe", name: "Whose Turn Is It?",
  hint: "The dashed boxes are the shares that the nice values promise. Real queues also have sleepers, and every CPU has its own.",
  vb: [1000, 450], buttons: [["n", "0", "Mavi at Nice 0"], ["n", "-5", "Nice -5"], ["n", "5", "Nice 5"], ["go", "reset", "Start Over"]],
  make(c) {
    const WT = { "-5": 3121, 0: 1024, 5: 335 }, SLICE = 3, NAMES = ["Mavi", "Ghost", "Mug", "Moon"], ART = ["cat", "ghost", "mug", "moon"], INK = ["fp", "coh", "fe", "lsu"];
    const MID = 345, SC = 32, LINE = 330;
    let w = [1024, 1024, 1024, 335], v, d, ran, cur, t, shown, total, due = 0;
    c.svg.innerHTML = link("context-switch", "Opens Context Switching", box(12, 12, 666, 422, "card hv") + txt(30, 46, "The run queue", "", 28)) +
      `<path class="wire" d="M30 ${LINE}H660"/>` + Array.from({ length: 19 }, (_, i) => `<path class="wire" d="M${MID + (i - 9) * SC} ${LINE}v${i % 3 ? 7 : 14}"/>`).join("") +
      `<path d="M${MID} 84V${LINE + 22}" stroke="var(--c-fp-l)" stroke-width="3" stroke-dasharray="7 6"/>` + txt(MID, 74, "average vruntime", "mid hot", 23) +
      txt(30, 406, "◂ owed time, may run", "lit", 24) + txt(660, 406, "had extra, must wait ▸", "mut end", 24) + `<g class="who"></g>` +
      link("privilege-levels", "Opens Privilege Levels", box(700, 12, 288, 206, "fe hv") + txt(844, 44, "CPU 0", "mid", 28)) + sprH("computer", 912, 196, 104) + `<g class="run"></g>` +
      box(700, 234, 288, 200) + txt(844, 264, "Share of CPU time", "mid", 26) +
      NAMES.map((n, i) => txt(716, 300 + i * 34, n, "", 24) + `<rect class="bar" x="776" y="${283 + i * 34}" height="20" fill="var(--c-${INK[i]}-l)"/><rect class="goal" x="776" y="${283 + i * 34}" height="20" fill="none" stroke="var(--ink)" stroke-width="2" stroke-dasharray="5 4"/>` + txt(978, 300 + i * 34, "", "end pct", 23)).join("");
    const $ = s => [...c.svg.querySelectorAll(s)], whoG = $(".who")[0], bars = $(".bar"), goals = $(".goal"), pct = $(".pct");
    const who = ART.map((a, i) => node(whoG, `<path class="stem" stroke="var(--c-${INK[i]}-l)" stroke-width="3" stroke-dasharray="3 4"/>${sprH(a, 0, 0, 52)}${txt(38, -16, "", "lbl", 22).replace("<text", '<text paint-order="stroke" stroke="var(--c-die)" stroke-width="8"')}`));
    const runner = node($(".run")[0], "");
    const avg = () => v.reduce((s, x, i) => s + x * w[i], 0) / w.reduce((a, b) => a + b);
    const goal = () => { const s = w.reduce((a, b) => a + b); goals.forEach((g, i) => g.setAttribute("width", w[i] / s * 140)); };
    const pick = () => {
      const a = avg(); let best = -1;
      for (let i = 0; i < 4; i++) if (v[i] <= a + 1e-9 && (best < 0 || d[i] < d[best] - 1e-9)) best = i;
      cur = best; t = 0; runner.innerHTML = sprH(ART[cur], 780, 196, 100);
      who.forEach((g, i) => g.style.opacity = i === cur ? 1 : .72);
      c.say(`${NAMES[cur]} is owed time and has the earliest deadline, so ${NAMES[cur]} runs for ${SLICE} ms`);
    };
    const reset = () => { v = [0, .4, .8, 1.2]; ran = [0, 0, 0, 0]; total = 0; d = v.map((x, i) => x + SLICE * 1024 / w[i]); shown = avg(); goal(); draw(); pick(); };
    const draw = () => {
      who.forEach((g, i) => { const y = 142 + i * 56; at(g, MID + Math.max(-9.6, Math.min(8.2, v[i] - shown)) * SC, y); g.querySelector(".stem").setAttribute("d", `M0 2V${LINE - y}`); const l = v[i] - avg(); g.querySelector(".lbl").textContent = (l > 0 ? "+" : "") + l.toFixed(1) + " ms"; });
      bars.forEach((b, i) => { const s = total ? ran[i] / total : 0; b.setAttribute("width", s * 140); pct[i].textContent = (s * 100).toFixed(0) + "%"; });
    };
    reset();
    return {
      /* A new nice value keeps the lag scaled by the weight, as the kernel does. The shares restart. */
      set(g, k) {
        if (g === "n") { const a = avg(), lag = a - v[0], old = w[0]; w[0] = WT[k]; v[0] = a - lag * old / w[0]; d[0] = v[0] + SLICE * 1024 / w[0]; ran = [0, 0, 0, 0]; total = 0; goal(); draw(); pick(); }
        else reset();
      },
      tick(dt) {
        const T = 1.25, step = Math.min(dt, T - t), ms = step / T * SLICE;
        t += dt; v[cur] += ms * 1024 / w[cur]; ran[cur] += ms; total += ms;
        
        /* 20 pictures a second are plenty here, and repainting is the costly part. */
        if ((due += dt) >= .05) { shown += (avg() - shown) * Math.min(1, due * 6); due = 0; draw(); at(runner, 0, -Math.abs(Math.sin(t * 9)) * 5); }
        if (t >= T) { d[cur] = v[cur] + SLICE * 1024 / w[cur]; pick(); }
      }
    };
  } });

/* A real session: perf 7.0 on a Core i7-8565U (Skylake counters), with lines and columns trimmed to fit.
   The program winds and chases yarn, counts treats and gets the zoomies. Each run has its own cycle count. */
add({ id: "perf", file: "perf_report.exe", name: "Leyla Runs Perf",
  hint: "Real counts from a Core i7-8565U, trimmed to fit. Event names change between CPU families. Click a counter card to open its notes.",
  vb: [1000, 500], buttons: [["go", "0", "The Basics"], ["go", "1", "Loads"], ["go", "2", "Stalls"], ["go", "3", "TLB and Front End"], ["go", "4", "Record and Report"], ["go", "6", "Annotate"]],
  make(c) {
    const FS = 17, LH = 24, CW = FS * .6, WRAP = 64, PS = "leyla:~$ ", INK = ["fe", "fp", "lsu", "coh"], CLS = ["fe", "fp2", "ls", "co"];
    const row = (n, e) => num(n).padStart(17) + "      " + e + ":u", stat = (...e) => ({ cmd: `perf stat -e ${e.map(x => x[1] + ":u").join(",")} ./mavi`, out: e.map(x => row(...x)) });
    /* A card is [unit, counter, value, what it means in two lines, page]. */
    const SAMPLED = [["", "cycles", "chase_yarn 50%", "Samples land where", "the time goes", to("prof-record")], ["mem_load_retired", ".l3_miss", "chase_yarn 66%", "Samples land near loads", "that went to DRAM", to("prof-precise")],
      ["", "branch-misses", "zoomies 100%", "Samples land near", "bad guesses", to("prof-record")], ["", "cycles:pp", "precise", "The CPU itself records", "the instruction: less skid", to("prof-precise")]];
    const CH = [
      { ...stat([3285807765, "cycles"], [2306955135, "instructions"], [296129661, "branches"], [20047654, "branch-misses"]),
        end: ["2.31 B instructions / 3.29 B cycles = IPC of 0.70", "and 6.8% of the branches were guessed wrong"], cards: [
        ["", "cycles", "3.29 B", "Clock ticks while your", "code was running", to("prof-stat")], ["", "instructions", "2.31 B", "Instructions that retired.", "Over cycles, it's IPC", to("prof-stat")],
        ["", "branches", "296 M", "Branches that retired", "", to("prof-stat")], ["", "branch-misses", "20.0 M", "Retired branches that", "were guessed wrong", to("prof-stat")]] },
      { ...stat([218606229, "mem_inst_retired.all_loads"], [9066509, "mem_load_retired.l1_miss"], [8851343, "mem_load_retired.l2_miss"], [8228559, "mem_load_retired.l3_miss"]),
        end: ["Only 4.1% of the loads miss L1, but 91% of", "those go all the way to DRAM. It's the yarn!"], cards: [
        ["mem_inst_retired", ".all_loads", "219 M", "Every load instruction", "that retired", to("prof-stat")], ["mem_load_retired", ".l1_miss", "9.07 M", "Loads whose data was", "not in L1", to("dcache")],
        ["mem_load_retired", ".l2_miss", "8.85 M", "...and not in L2 either", "", to("l2-banks")], ["mem_load_retired", ".l3_miss", "8.23 M", "...and not in L3. These", "went to DRAM", to("prof-precise")]] },
      { ...stat([3549441705, "cycles"], [2418977490, "cycle_activity.stalls_total"], [1302400343, "cycle_activity.stalls_l3_miss"], [2209286864, "resource_stalls.any"], [2341602299, "l1d_pend_miss.pending"]),
        end: ["68% of cycles start no µop. 37% of cycles do that", "while a load is waiting on DRAM"], cards: [
        ["cycle_activity", ".stalls_total", "68%", "Cycles where no µop", "started executing", to("perf-stalls")], ["cycle_activity", ".stalls_l3_miss", "37%", "The same, while a load", "is out past L3", to("latency-tolerance")],
        ["resource_stalls", ".any", "62%", "No room to allocate:", "ROB, scheduler or stores", to("perf-stage-stalls")], ["l1d_pend_miss", ".pending", "0.66", "Misses in flight, summed", "each cycle. Here: average", to("prof-precise")]] },
      { ...stat([3216185215, "cycles"], [296312954, "dtlb_load_misses.walk_active"], [728013122, "idq_uops_not_delivered.core"], [113591999, "int_misc.recovery_cycles"], [2165405707, "uops_retired.retire_slots"]),
        end: ["4 slots/cycle × 3.22 B cycles = 12.9 B slots,", "and only 17% of them retired a µop"], cards: [
        ["dtlb_load_misses", ".walk_active", "9.2%", "Cycles a page walk for", "a load was running", to("page-walk")], ["idq_uops_not_delivered", ".core", "5.7%", "Slots the front end left", "empty (Frontend Bound)", to("perf-stage-stalls")],
        ["int_misc", ".recovery_cycles", "3.5%", "Cycles spent recovering", "from bad speculation", to("perf-stalls")], ["uops_retired", ".retire_slots", "17%", "Slots that did useful", "work (Retiring)", to("perf-bottlenecks")]] },
      { cmd: "perf record -e cycles:u,mem_load_retired.l3_miss:u,branch-misses:u ./mavi", run: true, out: ["[ perf record: Woken up 1 times to write data ]", "[ perf record: Captured and wrote 0.238 MB perf.data", "  (3485 samples) ]"], end: ["3,485 peeks at the program, from 3 counters", "Who gets the blame?"], cards: SAMPLED },
      { cmd: "perf report --stdio -n --sort symbol", out: ["# Samples: 2K of event 'cycles:u'", ["    49.85%          1135  [.] chase_yarn", "hot"], "    20.12%           483  [.] count_treats", "    18.63%           459  [.] zoomies",
        "# Samples: 82  of event 'mem_load_retired.l3_miss:u'", ["    65.85%            54  [.] chase_yarn", "hot"], "    34.15%            28  [.] wind_yarn", "# Samples: 1K of event 'branch-misses:u'", ["    99.74%           460  [.] zoomies", "hot"]],
        end: ["Every counter has its own culprit: yarn for the", "L3 misses, zoomies for the bad branches"], cards: SAMPLED },
      { cmd: "perf annotate --stdio -M intel chase_yarn", out: [" Percent |  Disassembly of mavi for cycles:u", "    0.00 :  1257:  nop  WORD PTR [rax+rax*1+0x0]", ["    1.83 :  1260:  mov  rax,QWORD PTR [rdx+rax*8]", "lit"], ["   98.17 :  1264:  sub  rsi,0x1", "hot"], "    0.00 :  1268:  jae  1260 <chase_yarn+0x20>", "    0.00 :  126a:  ret"], skid: true,
        end: ["Skid! The slow load is guilty, but the sub after it", "takes the blame. A precise event helps"], cards: SAMPLED }];
    let k, ph, t, typed, shown, lit, beat;
    c.svg.innerHTML = link("prof-workflow", "Opens Profiling Workflow and Pitfalls", `<rect class="hv" x="12" y="12" width="690" height="350" fill="var(--code-bg)" stroke="var(--edge-line)" stroke-width="3"/>`) + `<g class="tt" style="pointer-events:none"></g>` +
      box(12, 376, 690, 112, "sr") + `<g class="tap">${sprH("cat", 72, 480, 92)}</g>` + sprH("computer", 164, 480, 78) + `<g class="note"></g><g class="cards"></g><g class="drops" style="pointer-events:none"></g>`;
    const $ = s => c.svg.querySelector(s), tt = $(".tt"), cat = $(".tap"), note = $(".note"), cards = $(".cards"), drops = $(".drops");
    const mono = (r, s, cls = "") => `<text x="28" y="${42 + r * LH}" class="${cls}" style="font-family:var(--mono);font-size:${FS}px;white-space:pre">${s.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`;
    const lines = s => { const a = []; for (let i = 0; i < s.length; i += WRAP) a.push(s.slice(i, i + WRAP)); return a; };
    const render = () => {
      const C = CH[k], rows = lines(PS + C.cmd.slice(0, typed)), r = rows.length;
      let a = rows.map((s, i) => mono(i, s, "lit")).join("");
      if (ph === "type" || ph === "enter") a += `<rect x="${30 + rows[r - 1].length * CW}" y="${28 + (r - 1) * LH}" width="${CW}" height="18" fill="var(--pad)"/>`;
      for (let i = 0; i < shown; i++) { const o = C.out[i], s = Array.isArray(o); a += mono(r + 1 + i, s ? o[0] : o, s ? o[1] : lit >= 0 && ph === "end" && !C.skid && k < 4 && o.endsWith(C.cards[lit][0] + C.cards[lit][1] + ":u") ? "hot" : ""); }
      if (C.skid && ph === "end") { const y = 42 + (r + 3) * LH; a += `<path d="M560 ${y - 5}h56v${LH}h-14" fill="none" stroke="var(--pad)" stroke-width="4"/><path d="M604 ${y + LH - 13}l-14 8l14 8z" fill="var(--pad)"/>` + txt(626, y + 14, "skid!", "hot", 28); }
      tt.innerHTML = a;
    };
    /* The counters of this command as flashcards. Values wait for the output. */
    const deal = () => cards.innerHTML = CH[k].cards.map((d, i) => { const y = 12 + i * 120.5; return `<a href="#/${d[5]}" aria-label="${d[0] + d[1]}: opens its notes"><title>${d[0] + d[1]}: opens its notes</title><g class="cd">${box(716, y, 272, 114.5, CLS[i] + " hv")}${txt(728, y + 24, d[0] || "perf event", "mut", 20)}${txt(728, y + 50, d[1], "", 25)}${txt(728, y + 78, d[3], "", 21)}${txt(728, y + 100, d[4], "", 21)}${txt(978, y + 50, "", "end hot val", 22)}</g></a>`; }).join("");
    const values = n => cards.querySelectorAll(".val").forEach((e, i) => e.textContent = i < n ? CH[k].cards[i][2] : "");
    const glow = i => { lit = i; cards.querySelectorAll("rect").forEach((e, j) => e.classList.toggle("now", j === i)); };
    const go = n => { const same = k !== undefined && CH[k].cards === CH[n].cards; k = n; ph = "type"; t = 0; typed = shown = 0; beat = -1; drops.innerHTML = note.innerHTML = ""; if (!same) deal(); glow(-1); values(n > 4 ? 4 : 0); render(); c.say(["First, the basics", "Next, where do the loads end up?", "What is everybody waiting for?", "Now the TLB and the front end", "Time to sample: 3 counters at once", "Drumroll...", "Which instruction, though?"][n]); };
    go(0);
    return {
      set(g, v) { go(+v); },
      tick(dt) {
        t += dt; const C = CH[k];
        if (ph === "type") {
          const b = Math.floor(t * 11);
          if (b !== beat) { beat = b; at(cat, 0, -(b % 2) * 4); note.innerHTML = txt(220 + b % 3 * 22, 430 - b % 2 * 8, "tap", "lit", 26); }
          const n = Math.min(C.cmd.length, Math.floor(t * 34)); if (n !== typed) { typed = n; render(); }
          if (n === C.cmd.length) { ph = "enter"; t = 0; at(cat, 0, 0); note.innerHTML = ""; }
        } else if (ph === "enter") { if (t > .4) { ph = C.run ? "run" : "out"; t = 0; render(); } }
        else if (ph === "run") {
          const f = Math.floor(t * 12);
          if (f !== beat) { beat = f; drops.innerHTML = [0, 1, 2, 3, 4, 5].map(j => { const u = (f / 12 * 1.3 + j / 6) % 1, i = j % 3; return `<rect x="${lerp(560, 712, u) - 6}" y="${lerp(180, 66 + i * 120, u) - 6}" width="12" height="12" fill="var(--c-${INK[i]}-l)" stroke="var(--sp-line)" stroke-width="2"/>`; }).join(""); c.say(`./mavi is running, ${num(Math.min(3485, Math.floor(t / 3.6 * 3485)))} samples so far`); }
          if (t >= 3.6) { drops.innerHTML = ""; ph = "out"; t = 0; }
        } else if (ph === "out") {
          const n = Math.min(C.out.length, 1 + Math.floor(t / .16)); if (n !== shown) { shown = n; if (k < 4) values(n - (C.out.length - 4)); render(); }
          if (t > C.out.length * .16 + .3) { ph = "end"; t = 0; note.innerHTML = C.end.map((s, i) => txt(220, 424 + i * 32, s, i ? "" : "hot", 25)).join(""); if (k > 3) c.say(C.skid ? "The load waits for DRAM, and the late interrupt lands on the next instruction" : k === 5 ? "Ask each counter separately, since they don't blame the same code" : "All the samples are in perf.data"); render(); }
        } else {
          /* One card at a time, so the names have time to stick. */
          const i = Math.floor(t / 2.4), T = k < 4 ? 9.8 : k === 4 ? 3 : 8.5;
          if (k < 4 && i < 4 && i !== lit) { glow(i); const d = C.cards[i]; c.say(`${d[0] + d[1]}: ${(d[3] + " " + d[4]).trim()}`); render(); }
          if (t > T) go((k + 1) % CH.length);
        }
      }
    };
  } });

/* MESI for one cache line and four cores on a snooping bus. */
add({ id: "mesi", file: "mesi.exe", name: "Sharing Is Hard",
  hint: "Plain MESI on a snooping bus with one line. Real chips have more states, and most use a directory or snoop filter instead of one bus.",
  vb: [1000, 460], buttons: [["m", "read", "Mostly Reading"], ["m", "mix", "Half Writes"], ["m", "war", "Tug of War"]],
  make(c) {
    const many = (k, one, more = one + "s") => `${k} ${k === 1 ? one : more}`;
    const WHO = ["cat", "ghost", "mug", "moon"], NAME = ["Mavi", "Ghost", "Mug", "Moon"], X = i => 128 + i * 248, FULL = { M: "Modified", E: "Exclusive", S: "Shared", I: "Invalid" }, CLS = { M: "fp2", E: "ls", S: "fe", I: "dash" }, BUS = 330;
    let st, val, mem = 0, ver = 0, mode = "read", ph, t, op, who, turn = 0, n = { bus: 0, inv: 0, wb: 0, hit: 0 }, src, hitList;
    c.svg.innerHTML = [0, 1, 2, 3].map(i => link([to("mesi"), to("snooping"), to("moesi"), to("coh-transient")][i], `Core ${i}'s cache: opens a Coherence page`, box(X(i) - 112, 14, 224, 260, "card hv")) + txt(X(i) - 98, 44, "Core " + i, "", 26) + sprH(WHO[i], X(i), 150, 88) + `<g class="line">${box(X(i) - 88, 164, 176, 92, "dash ln")}${txt(X(i) - 56, 226, "I", "mid ltr", 50)}${txt(X(i) + 22, 202, "Invalid", "mid mut full", 22)}${txt(X(i) + 22, 236, "", "mid data", 27)}</g><path class="wire" d="M${X(i)} 274V${BUS}"/>` + txt(X(i) + 98, 44, "", "end hot op", 26)).join("") +
      link("snooping", "The bus: opens Snooping Protocols", box(16, BUS, 968, 34, "ms hv bus") + txt(500, BUS + 25, "snooping bus", "mid", 24)) + `<path class="wire" d="M500 364V388"/>` + box(330, 388, 340, 56, "sr") + txt(500, 425, "", "mid memv", 27) + txt(24, 424, "", "mut l1", 24) + txt(976, 424, "", "mut end l2", 24) + `<g class="fx"></g>`;
    const $ = s => [...c.svg.querySelectorAll(s)], ln = $(".ln"), ltr = $(".ltr"), full = $(".full"), data = $(".data"), ops = $(".op"), fx = $(".fx")[0], bus = $(".bus")[0];
    const msg = node(fx, `<rect x="-74" y="-19" width="148" height="38" class="fp2"/><text class="mid" y="8" style="font-size:25px"></text>`), gift = node(fx, sprH("letter", 0, 16, 36)); msg.style.display = gift.style.display = "none";
    const draw = () => {
      st.forEach((s, i) => { ln[i].setAttribute("class", CLS[s] + " ln" + (i === who && ph !== "rest" ? " now" : "")); ltr[i].textContent = s; full[i].textContent = FULL[s]; data[i].textContent = s === "I" ? "" : "v" + val[i]; ops[i].textContent = i === who ? op : ""; });
      $(".memv")[0].textContent = `Memory: v${mem}${st.includes("M") ? " (stale)" : ""}`; $(".l1")[0].textContent = `${many(n.hit, "hit")}, ${many(n.bus, "bus request")}`; $(".l2")[0].textContent = `${many(n.inv, "copy", "copies")} popped`;
    };
    const next = () => {
      if (mode === "war") { who = turn = 1 - turn; op = "write"; } else { who = Math.floor(Math.random() * 4); op = Math.random() < (mode === "mix" ? .5 : .15) ? "write" : "read"; }
      t = 0; ph = "want"; draw();
      const s = st[who], N = NAME[who];
      if (s !== "I" && (op === "read" || s !== "S")) c.say(op === "read" ? `${N} already has a copy. No bus needed` : s === "M" ? `${N} already owns the line and writes again` : `${N} has the only copy, so E turns into M silently`);
      else c.say(op === "read" ? `${N} has no copy and asks the bus to read` : s === "S" ? `${N} has a shared copy and asks for permission to write` : `${N} asks to read the line and own it`);
    };
    const done = () => {
      const o = [0, 1, 2, 3].filter(i => i !== who && st[i] !== "I");
      if (op === "read") {
        if (st[who] === "I") { const m = o.find(i => st[i] === "M"); if (m !== undefined) { mem = val[m]; n.wb++; } o.forEach(i => st[i] = "S"); st[who] = o.length ? "S" : "E"; val[who] = mem; }
      } else {
        const m = o.find(i => st[i] === "M"); if (m !== undefined) mem = val[m];
        o.forEach(i => { st[i] = "I"; n.inv++; const g = node(c.svg, `<g class="pop">${txt(X(i), 214, "pop!", "mid hot", 40)}</g>`); setTimeout(() => g.remove(), 1100); });
        st[who] = "M"; val[who] = ++ver;
      }
      ph = "rest"; t = 0; draw();
    };
    const reset = () => { st = ["I", "I", "I", "I"]; val = [0, 0, 0, 0]; mem = ver = 0; n = { bus: 0, inv: 0, wb: 0, hit: 0 }; msg.style.display = gift.style.display = "none"; next(); };
    reset();
    return {
      set(g, k) { mode = k; bus.classList.remove("now"); reset(); },
      tick(dt) {
        t += dt; const s = st[who];
        if (ph === "want" && t > .8) {
          t = 0;
          if (s !== "I" && (op === "read" || s !== "S")) { n.hit++; done(); return; }
          n.bus++; ph = "ask"; msg.lastChild.textContent = op === "read" ? "BusRd" : s === "S" ? "BusUpgr" : "BusRdX"; msg.style.display = ""; draw();
        } else if (ph === "ask") {
          at(msg, X(who), lerp(262, BUS + 17, ease(t / .6))); bus.classList.toggle("now", t > .6);
          if (t > 1.1) {
            t = 0; msg.style.display = "none"; const m = st.findIndex((q, i) => q === "M" && i !== who); src = m >= 0 ? m : -1; ph = s === "S" ? "end" : "data";
            if (ph === "data") { gift.style.display = ""; c.say(src >= 0 ? `${NAME[src]} has the newest version, so ${NAME[src]} sends it and memory gets it too` : "The line comes from memory"); }
          }
        } else if (ph === "data") {
          const u = clamp(t / 1.1), a = src >= 0 ? [X(src), 262] : [500, 400], y = BUS + 17;
          at(gift, u < .3 ? a[0] : u < .7 ? lerp(a[0], X(who), ease((u - .3) / .4)) : X(who), u < .3 ? lerp(a[1], y, u / .3) : u < .7 ? y : lerp(y, 240, (u - .7) / .3));
          if (u >= 1) { gift.style.display = "none"; ph = "end"; }
        } else if (ph === "end") { bus.classList.remove("now"); done(); }
        else if (ph === "rest" && t > .9) next();
      }
    };
  } });

/* ---------- On the page ---------- */
const POKES = ["Boop!", "Hi!", "♥", "Hehe", "Again!"];
const html = (id, cls) => {
  const w = LIST[id], firsts = Object.assign(Object.fromEntries([...w.buttons].reverse().map(b => [b[0], b[1]])), w.first);
  return `<figure class="fp-fig tab-win ${cls}" data-win="${id}">
    <div class="win-bar" data-file="${w.file}"><span>♥ ${w.file}</span><span class="win-btns" aria-hidden="true"><i></i><i></i><i></i></span></div>
    <div class="fp-scroll"><svg class="stage" viewBox="0 0 ${w.vb.join(" ")}" role="group" aria-label="${w.name}"></svg></div>
    <div class="win-status"><span class="say"></span></div>
    <div class="chip-bar"><button type="button" class="chip-zoom" data-g="pause">Pause</button>${w.buttons.map(([g, k, n]) => `<button type="button" class="chip-zoom" data-g="${g}" data-k="${k}"${g === "go" ? "" : ` aria-pressed="${firsts[g] === k}"`}>${n}</button>`).join("")}</div>
    <figcaption class="fp-legend"><span class="hint">${w.hint}</span></figcaption></figure>`;
};
let run = [], looping = false, last = 0;
/* One loop for the windows on screen. It ends when the page has none, and holds
   still when Floating movement is off. */
function loop(now) {
  run = run.filter(r => r.el.isConnected);
  if (!run.length) { looping = false; return; }
  const dt = Math.min(.05, Math.max(0, (now - last) / 1000)); last = now;
  if (!document.hidden && !document.documentElement.classList.contains("friends-still")) run.forEach(r => { if (r.on && r.play) r.it.tick(dt); });
  requestAnimationFrame(loop);
}
function start() {
  const figs = document.querySelectorAll(".tab-win");
  if (!figs.length) return;
  if (!document.getElementById("winSyms")) buildSyms();
  const seen = new IntersectionObserver(es => es.forEach(e => { const r = run.find(r => r.el === e.target); if (r) r.on = e.isIntersecting; }));
  run = [...figs].map(el => {
    const say = el.querySelector(".say"), c = { svg: el.querySelector(".stage"), say: s => { if (say.textContent !== s) say.textContent = s; } };
    const r = { id: el.dataset.win, el, on: false, play: true, it: LIST[el.dataset.win].make(c) }, pause = el.querySelector('[data-g="pause"]');
    /* With reduced motion, a still from 3 seconds in, and Play to start it. */
    if (worldQuiet()) { for (let i = 0; i < 90; i++) r.it.tick(1 / 30); r.play = false; pause.textContent = "Play"; }
    else r.it.tick(0);
    el.addEventListener("click", e => {
      const b = e.target.closest("button[data-g]");
      if (b === pause) { r.play = !r.play; b.textContent = r.play ? "Pause" : "Play"; }
      else if (b) {
        if (b.dataset.g !== "go") el.querySelectorAll(`[data-g="${b.dataset.g}"]`).forEach(x => x.setAttribute("aria-pressed", String(x === b)));
        r.it.set(b.dataset.g, b.dataset.k);
        if (!r.play) r.it.tick(1 / 30);
      } else if (e.target.closest(".poke")) {
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(c.svg.getScreenCTM().inverse());
        const g = node(c.svg, `<g class="pop">${txt(p.x, p.y - 16, POKES[Math.floor(Math.random() * POKES.length)], "mid hot", 34)}</g>`);
        setTimeout(() => g.remove(), 1100);
      }
    });
    seen.observe(el);
    return r;
  });
  if (!looping) { looping = true; last = performance.now(); requestAnimationFrame(loop); }
}
return { LIST, start, top: tab => TOP[tab] && !quietLook() ? html(TOP[tab], "win-top") : "", beside: region => BESIDE[region] && !quietLook() ? html(BESIDE[region], "win-beside beside-" + region) : "", get run() { return run; } };
})();
