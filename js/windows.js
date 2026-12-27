/* The animated windows on the home page: the H100 on top of the GPUs tab, Mavi's
   Markov chain on top of Math Foundations, and three on the AI tab, each beside
   the region it belongs to. renderHome places them with top and beside,
   and starts them with start.

   A window is { id, file, name, hint, vb: [w, h], buttons: [[group, key, label]], make(c) }.
   make draws into c.svg, speaks in the status line with c.say, and returns
   { tick(dt), set(group, key) }, dt in seconds. The first button of a group is
   the one pressed at the start, or the one named in first, and the group "go" holds actions.
   Blocks link through link(), and tools/check.js checks the page ids.
   No DOM access at the top level. */

const TAB_WINDOWS = (() => {
const LIST = {}, add = w => LIST[w.id] = w;
const TOP = { gpu: "h100", math: "markov" }, BESIDE = { gen: "denoise", llm: "token", accel: "systolic" };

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
return { LIST, start, top: tab => TOP[tab] ? html(TOP[tab], "win-top") : "", beside: region => BESIDE[region] ? html(BESIDE[region], "win-beside beside-" + region) : "", get run() { return run; } };
})();
