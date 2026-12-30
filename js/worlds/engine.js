/* The pixel worlds: themes with their own cast, scenery and click surprises,
   each with a day and a night (data-theme is "<world>-day" or "<world>-night",
   and data-world is the world's key). This file is the shared engine. Each
   world registers itself in WORLDS from its own file in js/worlds/, and its
   colors are CSS tokens in index.html, so the scenery reads them from there.

   A world is:
     name, icon, start   its menu name and sprite, and the mode it opens in
     file, win           the chip window's title, and the sprite beside it
     walker, flip        who strolls along that window (flip: drawn facing right)
     line, tip, count    its story, what an empty-spot click does, the tally text
     spots               optional, its own WORLD_SPOTS
     small               three little sprites for the margins and the foot row
     cast                [sprite, name, what it does, [surprises]], where a surprise is
                         { go: move, bits: [[sprite or "text, end x, end y, delay s, zoom]], run, says }
                         (says: a line for its speech bubble, which plays first and by itself.
                         run may return how many ms it needs, and presses wait until then)
     sprites with drift  the last n rows sway like tentacles (drift: n)
     sprites with fins   the pixels of that one ink flutter together (fins: "4")
     cell                optional, CSS pixels to one scenery cell (4 if left out)
     hue                 five accent colors for the scenery
     sprites             its own pixel art
     paint(s), frame(s, t)   the still and the moving scenery, s is WORLD_SCENE
     empty(e, n)         what the nth click on an empty spot does
     dress()             optional, extra touches on the page that is showing. It runs on
                         every page render, and its elements need the class world-part

   No DOM access at the top level. */

const WORLDS = {};

/* ---------- Sprites ----------
   One character per pixel, "." is empty. m: 1 mirrors each row (even width),
   m: 2 mirrors around the last column (odd width). E and F are eyes: E drops to
   the face color in a blink, F becomes the closed line. A sprite with its own
   svg is drawn from that, and its px only gives the size. */
const WORLD_INK = { K: "var(--sp-line)", W: "#FFFFFF", N: "#1A1440", P: "#FF9CCB", h: "#E45FA6", M: "#FFC3DD", R: "#EE5D67", r: "#B23A52",
  O: "#FF9F4A", o: "#D9722E", Y: "#FFE9A8", G: "#FFC94D", L: "#B4F0CC", l: "#62C98C", e: "#2F8A62", C: "#CFF6F8", c: "#55C6D2", d: "#2B86A3",
  V: "#6B8CF0", B: "#9ED8FF", U: "#CDBBFF", u: "#9273E0", D: "#553D9E", A: "#EFC893", a: "#BE8350", b: "#6B4238", S: "#FFF6E3",
  s: "#CBD2E4", g: "#8A93AD", x: "#4F5678" };

/* Props that more than one world uses. Each world adds its own cast. */
const WORLD_SPRITES = {
  bubble: { px: [
    ".CCC.",
    "CW..C",
    "C...C",
    "C...C",
    ".CCC."] },
  pearl: { px: [
    ".KKK.",
    "KWWUK",
    "KWUUK",
    "KUUPK",
    ".KKK."] },
  coin: { px: [
    ".KKKK.",
    "KGYYGK",
    "KYGGoK",
    "KYGGoK",
    "KGoooK",
    ".KKKK."] },
  heart: { px: [
    ".RR.RR.",
    "RWRRRRr",
    "RRRRRRr",
    ".RRRRr.",
    "..RRr..",
    "...r..."] },
  star: { m: 2, px: [
    "...G",
    "...G",
    "..GG",
    "GGGY",
    "..GG",
    "...G",
    "...G"] },
  gem: { m: 2, px: [
    ".KKK",
    "KCBB",
    "KBBV",
    ".KBV",
    "..KV",
    "...K"] },
  flame: { px: [
    "..O..",
    ".OO..",
    ".OGO.",
    "OGYGO",
    "OGYGO",
    ".OOO."] }
};

/* One sprite as SVG, sized like friendSVG (--w, --h, --z). */
function worldSVG(name) {
  const s = WORLD_SPRITES[name];
  if (s.svg) return s.svg;
  const px = s.m ? s.px.map(r => r + [...r].reverse().slice(s.m - 1).join("")) : s.px;
  const w = Math.max(...px.map(r => r.length));
  let still = "", eyes = "", fins = "";
  const sway = px.length - (s.drift || 0);
  px.forEach((r, y) => {
    if (y >= sway) still += `<g class="drift" style="animation-delay:-${((px.length - y) * .22).toFixed(2)}s">`;
    [...r].forEach((c, x) => {
    if (c === ".") return;
    const dot = ink => `<rect x="${x}" y="${y}" width="1" height="1" style="fill:${ink}"/>`;
    if (c === "E" || c === "F") {
      still += dot(WORLD_INK[c === "E" ? s.face : s.shut || "N"]);
      eyes += dot(s.eye || WORLD_INK.N);
    } else if (c === s.fins) fins += dot(WORLD_INK[c]);
    else still += dot(WORLD_INK[c]);
    });
    if (y >= sway) still += "</g>";
  });
  return `<svg class="friend" aria-hidden="true" focusable="false" shape-rendering="crispEdges" viewBox="0 0 ${w} ${px.length}" style="--w:${w};--h:${px.length}">${fins ? `<g class="fins">${fins}</g>` : ""}${still}${eyes ? `<g class="friend-eyes">${eyes}</g>` : ""}</svg>`;
}

/* Bits for the surprises: a ring around the friend, a speech label, a rising row. */
const bitRing = (names, n, r, z) => Array.from({ length: n }, (_, i) => {
  const a = i / n * 6.283 - 1.57;
  return [names[i % names.length], Math.cos(a) * r, Math.sin(a) * r, i * .05, z || 2];
});
const bitSay = (t, d) => ['"' + t, 0, -78, d || .1];
const bitUp = (names, n, z) => Array.from({ length: n }, (_, i) => [names[i % names.length], (i - (n - 1) / 2) * 24, -58 - (i * 37 % 34), i * .12, z || 2]);

/* ---------- The world on screen ---------- */

const worldKey = () => document.documentElement.getAttribute("data-world");
const worldTally = {}; /* per world: { clicks, met } for this visit */
const tallyOf = k => worldTally[k] = worldTally[k] || { clicks: 0, met: new Set() };
const worldQuiet = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* [cast index or small sprite, side, top in % of the window, position across the margin in %] */
const WORLD_SPOTS = [[0, "l", 12, 50], ["s0", "l", 28, 26], [1, "l", 40, 56], ["s1", "l", 54, 76], [2, "l", 66, 44], ["s2", "l", 80, 72],
  [3, "r", 12, 50], ["s1", "r", 27, 74], [4, "r", 38, 46], ["s2", "r", 52, 24], [5, "r", 64, 56], ["s0", "r", 79, 30]];

/* A sprite's width in its own pixels: the margins keep a friend whole near an edge. */
const worldWide = n => { const s = WORLD_SPRITES[n], w = Math.max(...s.px.map(r => r.length)); return s.m ? 2 * w - s.m + 1 : w; };

/* The friends in the margins and the row at the foot, as { rails, row }. */
function worldFriends(key) {
  const T = WORLDS[key];
  const rail = side => `<div class="friend-rail ${side}">` + (T.spots || WORLD_SPOTS).map((s, i) => {
    if (s[1] !== side) return "";
    const n = typeof s[0] === "number" ? T.cast[s[0]][0] : T.small[+s[0][1]];
    return `<div class="friend-spot" style="top:${s[2]}%;--x:${s[3]}%;--half:${worldWide(n) / 2}"><div class="friend-bob b${i % 3}" data-cast="${n}" style="animation-delay:-${(i * 1.7).toFixed(1)}s">${worldSVG(n)}</div></div>`;
  }).join("") + "</div>";
  return {
    rails: rail("l") + rail("r"),
    row: T.cast.flatMap((c, i) => i % 2 ? [c[0], T.small[i % 3]] : [c[0]]).map((n, i) =>
      `<div class="friend-bob b${i % 3} small" data-cast="${n}" style="animation-delay:-${(i * 1.1).toFixed(1)}s">${worldSVG(n)}</div>`).join("")
  };
}

/* ---------- Meet the Cast ----------
   A paper scroll at the foot of the CPU Core tab, for the worlds and Defne. It
   starts rolled up, unrolls from the side, and winds on to the next set of up
   to three friends with each press of its right roll. */
const castAt = { open: false, set: 0, of: "" }; /* kept for the visit */
const castNow = () => WORLDS[worldKey()] || DEFNE_CAST;
function castSets(cast) {
  const n = Math.ceil(cast.length / 3), small = Math.floor(cast.length / n), big = cast.length % n;
  return Array.from({ length: n }, (_, i) => cast.slice(i * small + Math.min(i, big), (i + 1) * small + Math.min(i + 1, big)));
}
function castScroll() {
  const key = worldKey(), T = castNow(), of = key || "defne", sec = document.createElement("section");
  if (castAt.of !== of) { castAt.of = of; castAt.set = 0; }
  const sets = castSets(T.cast);
  const cards = () => sets[castAt.set].map(c => `<div class="cast-card"><button type="button" data-${key ? "cast" : "friend"}="${c[0]}" aria-label="${c[1]}">${key ? worldSVG(c[0]) : friendSVG(c[0])}</button><div><h3>${c[1]}</h3><p>${c[2]}</p></div></div>`).join("");
  /* Every set of every theme, unseen and stacked, so the open scroll is always as tall as the tallest one. */
  const size = [DEFNE_CAST, ...Object.values(WORLDS)].flatMap(t => castSets(t.cast).map(set => `<div class="scroll-set">${set.map(c => {
    const s = t === DEFNE_CAST ? FRIENDS[c[0]] : WORLD_SPRITES[c[0]], w = t === DEFNE_CAST ? s.px[0].length : worldWide(c[0]);
    return `<div class="cast-card"><button type="button" tabindex="-1"><span class="friend" style="--w:${w};--h:${s.px.length}"></span></button><div><h3>${c[1]}</h3><p>${c[2]}</p></div></div>`;
  }).join("")}</div>`)).join("");
  sec.className = "world-part world-cast";
  sec.setAttribute("aria-labelledby", "castTitle");
  sec.innerHTML = `<div class="scroll">
    <button type="button" class="scroll-roll"></button>
    <div class="scroll-paper">
      <div class="scroll-top"><h2 id="castTitle"><button type="button" class="scroll-title">Meet the Cast</button></h2><span class="scroll-count" aria-live="polite"></span></div>
      <div class="scroll-fold"><div class="scroll-view"><div class="scroll-size" aria-hidden="true" inert>${size}</div><div class="scroll-set">${cards()}</div></div></div>
    </div>
    <button type="button" class="scroll-roll next"><i aria-hidden="true">▸</i></button></div>
    <div class="scroll-note"><p>${T.line} ${T.tip}</p>${key ? '<p class="world-tally"></p>' : ""}</div>`;
  const $ = q => sec.querySelector(q), roll = $(".scroll-roll"), next = $(".next"), title = $(".scroll-title"), view = $(".scroll-view");
  let timer = 0;
  const label = () => {
    sec.classList.toggle("open", castAt.open);
    title.setAttribute("aria-expanded", String(castAt.open));
    roll.setAttribute("aria-label", castAt.open ? "Roll up the cast" : "Unroll the cast");
    next.setAttribute("aria-label", castAt.open ? "Show the next friends" : "Unroll the cast");
    $(".scroll-count").textContent = castAt.open ? `${castAt.set + 1} of ${sets.length}` : "";
  };
  /* While the paper moves, it is clipped at the rolls. At rest it isn't, so the surprises can leave it. */
  const moving = (ms, then) => {
    clearTimeout(timer);
    sec.classList.add("moving");
    timer = setTimeout(() => { sec.classList.remove("moving"); if (then) then(); }, worldQuiet() ? 0 : ms);
  };
  const toggle = () => { castAt.open = !castAt.open; moving(800); label(); };
  roll.addEventListener("click", toggle);
  title.addEventListener("click", toggle);
  next.addEventListener("click", () => {
    if (!castAt.open) { toggle(); return; }
    if (sec.classList.contains("moving")) return;
    view.querySelectorAll(".mavi-yarn").forEach(y => y.gone());
    castAt.set = (castAt.set + 1) % sets.length;
    const old = $(".scroll-view > .scroll-set"), fresh = document.createElement("div");
    fresh.className = "scroll-set";
    fresh.innerHTML = cards();
    view.append(fresh);
    label();
    if (worldQuiet()) { old.remove(); return; }
    old.inert = true;
    sec.classList.add("winding");
    moving(700, () => { old.remove(); sec.classList.remove("winding"); });
  });
  label();
  return sec;
}

/* Fits the page that is showing to the world: the chip window's title, walker
   and tally, the industry stack's mascot, and the cast on the CPU Core tab. Defne
   gets only the cast and its own walker, the kitten.
   Runs on every page render and theme change, and first undoes its last run. */
function dressWorld() {
  document.querySelectorAll(".world-part").forEach(e => e.remove());
  document.querySelectorAll("[data-plain]").forEach(e => { e.innerHTML = e.dataset.plain; e.removeAttribute("data-plain"); });
  if (quietLook()) return;
  const key = worldKey(), T = WORLDS[key];
  const cpu = document.querySelector('.floor[data-tab="cpu"]');
  if (cpu) cpu.parentElement.after(castScroll());
  /* The walker and the tally go on the window at the top of a tab, never on one beside a region. */
  const bar = document.querySelector(".win-bar:not(.win-beside *)"), status = document.querySelector(".win-status:not(.win-beside *)");
  const walk = (cls, attr, svg) => bar && bar.insertAdjacentHTML("beforeend", `<div class="world-part world-track"><div class="world-walker ${cls}" ${attr}>${svg}</div></div>`);
  if (!T) { walk("prance", 'data-friend="kitten"', kittenSVG()); return; }
  const swap = (el, html) => { if (el) { el.dataset.plain = el.innerHTML; el.innerHTML = html; } };
  document.querySelectorAll(".win-bar").forEach(b => swap(b.firstElementChild, worldSVG(T.win) + (b.dataset.file || T.file)));
  walk(T.flip ? "flip" : "", `data-cast="${T.walker}"`, worldSVG(T.walker));
  if (status) status.insertAdjacentHTML("beforeend", '<span class="world-part world-tally"></span>');
  swap(document.querySelector(".stack-cat"), `<div data-cast="${T.icon}">${worldSVG(T.icon)}</div>`);
  if (T.dress) T.dress();
  showTally();
}

function showTally() {
  const T = WORLDS[worldKey()], n = tallyOf(worldKey());
  document.querySelectorAll(".world-tally").forEach(e =>
    e.innerHTML = `<span>${T.count(n.clicks)}</span> <span>friends met: <b>${n.met.size}/${T.cast.length}</b>${n.met.size === T.cast.length ? " ♥" : ""}</span>`);
}

/* Called by the theme menu whenever the theme changes, also to leave a world. */
function enterWorld() {
  const key = worldKey(), T = WORLDS[key];
  if (!enterWorld.ready) {
    enterWorld.ready = true;
    new MutationObserver(dressWorld).observe(document.getElementById("app"), { childList: true });
  }
  if (T && !document.getElementById("worldScene")) {
    const cv = document.createElement("canvas");
    cv.id = "worldScene";
    cv.setAttribute("aria-hidden", "true");
    document.body.prepend(cv);
    document.addEventListener("click", worldClick);
    window.addEventListener("resize", () => { if (worldKey()) paintWorld(); });
  }
  document.querySelectorAll(".world-fx").forEach(e => e.remove());
  dressWorld();
  if (!T) return;
  document.documentElement.style.setProperty("--ico", `url("data:image/svg+xml,${encodeURIComponent(
    worldSVG(T.icon).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/var\(--sp-line\)/g, getComputedStyle(document.documentElement).getPropertyValue("--sp-line").trim()))}")`);
  paintWorld();
  if (!enterWorld.looping) { enterWorld.looping = true; requestAnimationFrame(worldLoop); }
}

/* ---------- Clicks ---------- */

/* Something that lives on the page for a moment. "world-fx" lets a theme change clear it. */
function worldThing(cls, html, ms) {
  const d = document.createElement("div");
  d.className = "world-fx " + cls;
  d.setAttribute("aria-hidden", "true");
  d.innerHTML = html;
  document.body.append(d);
  if (ms) setTimeout(() => d.remove(), ms);
  return d;
}
function worldBits(bits, parent, ms) {
  const d = document.createElement("div");
  d.className = "friend-fx front world-bits";
  d.innerHTML = bits.map(([w, x, y, delay, z]) =>
    `<span class="fx-bit" style="--x:${x}px;--y:${y}px;--z:${z || 1};animation-delay:${delay || 0}s">${w[0] === '"' ? `<b>${w.slice(1)}</b>` : worldSVG(w)}</span>`).join("");
  parent.append(d);
  setTimeout(() => d.remove(), ms || 2700);
  return d;
}
/* Bits at the clicked spot of the page. */
function worldSpot(e, bits) {
  const d = worldBits(bits, document.body);
  d.classList.add("world-fx", "at");
  d.style.left = e.pageX + "px";
  d.style.top = e.pageY + "px";
}

/* Plays the friend's next surprise. Meeting the whole cast starts a parade. */
function pokeCast(el) {
  if (el.classList.contains("poked")) return;
  const key = worldKey(), T = WORLDS[key], name = el.dataset.cast, c = T.cast.find(c => c[0] === name);
  const turn = Number(el.dataset.turn || 0);
  el.dataset.turn = turn + 1;
  const fx = c ? c[3][turn % c[3].length] : { go: "spin", bits: bitRing([name], 6, 44, 2) };
  sayThen(el, fx.says, () => {
    el.classList.add("poked", "go-" + fx.go);
    if (fx.bits) worldBits(fx.bits, el);
    const ms = fx.run && fx.run(el) || 2250;
    setTimeout(() => el.classList.remove("poked", "go-" + fx.go), ms);
  });
  if (!c) return;
  const met = tallyOf(key).met, before = met.size;
  met.add(name);
  showTally();
  if (T.cast.length > 1 && met.size > before && met.size === T.cast.length) setTimeout(() => {
    if (worldKey() === key) worldThing("world-parade", T.cast.map(c => `<div>${worldSVG(c[0])}</div>`).join(""), 11200);
  }, 1200);
}

function worldClick(e) {
  const T = WORLDS[worldKey()];
  if (!T) return;
  const el = e.target.closest("[data-cast]");
  if (el) return pokeCast(el);
  /* Empty means the page's own background, never text or a control. */
  if (!e.target.matches("html, body, main, main > .wrap, .intro, .die, .floor, .friend-row, .world-cast") || String(getSelection())) return;
  const n = ++tallyOf(worldKey()).clicks;
  showTally();
  T.empty(e, n);
}

/* ---------- Scenery: a low-resolution canvas, 1 cell = 4 CSS pixels ----------
   Tall things stay in the side margins, so the text column keeps a calm background. */
const WORLD_BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const worldHex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const WORLD_SCENE = {
  W: 0, H: 0, M: 0,      /* cells across, down, and in each margin (0 on a narrow window) */
  bx: null, cx: null,    /* the still layer, and the canvas on screen */
  pal: {}, hue: [], day: false, bits: [],
  BAYER: WORLD_BAYER,
  mix(a, b, t) { a = worldHex(a); b = worldHex(b); return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join(""); },
  rnd(i) { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); },
  R(c, col, x, y, w, h) { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w || 1, h || 1); },
  disc(c, col, x, y, r) {
    c.fillStyle = col;
    for (let j = -r; j <= r; j++) { const w = Math.floor(Math.sqrt(r * r - j * j + r * .8)); c.fillRect(Math.round(x) - w, Math.round(y) + j, 2 * w + 1, 1); }
  },
  glow(c, col, x, y, r) {
    c.fillStyle = col;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const d = Math.hypot(i, j) / r;
      if (d < 1 && WORLD_BAYER[((y + j) & 3) * 4 + ((x + i) & 3)] / 16 > d * 1.1) c.fillRect(x + i, y + j, 1, 1);
    }
  },
  side: x => x < WORLD_SCENE.M || x > WORLD_SCENE.W - WORLD_SCENE.M,
  lift(x) { const { W, M } = WORLD_SCENE, d = x < W / 2 ? M - x : x - (W - M); return Math.max(0, Math.min(1, d / 14)); },
  ground(col, f) { const { W, H, bx } = WORLD_SCENE; for (let x = 0; x < W; x++) { const h = Math.round(f(x)); WORLD_SCENE.R(bx, col, x, H - h, 1, h); } }
};

/* Redraws the still layer: a dithered fade from --paper to --paper2, then the world's own. */
function paintWorld() {
  const s = WORLD_SCENE, T = WORLDS[worldKey()], root = document.documentElement;
  const cv = document.getElementById("worldScene"), css = getComputedStyle(root);
  const bg = s.bg = s.bg || document.createElement("canvas");
  s.bx = bg.getContext("2d");
  s.cx = cv.getContext("2d");
  const cell = T.cell || 4, W = s.W = Math.ceil(innerWidth / cell), H = s.H = Math.ceil(innerHeight / cell);
  s.M = Math.max(0, Math.floor((innerWidth - 1180) / (2 * cell)) - 3);
  s.day = root.getAttribute("data-theme").endsWith("-day");
  s.hue = T.hue;
  const tok = n => css.getPropertyValue("--" + n).trim(), pal = s.pal = { paper: tok("paper"), paper2: tok("paper2"), edge: tok("edge-line") };
  pal.far = s.mix(pal.paper2, pal.edge, .2);
  pal.mid = s.mix(pal.paper2, pal.edge, .38);
  pal.near = s.mix(pal.paper2, pal.edge, .6);
  cv.width = bg.width = W;
  cv.height = bg.height = H;
  const img = s.bx.createImageData(W, H), a = worldHex(pal.paper), b = worldHex(pal.paper2), N = 6;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / H * N, k = (Math.floor(v) + (v % 1 > (WORLD_BAYER[(y & 3) * 4 + (x & 3)] + .5) / 16 ? 1 : 0)) / N, o = (y * W + x) * 4;
    for (let i = 0; i < 3; i++) img.data[o + i] = a[i] + (b[i] - a[i]) * k;
    img.data[o + 3] = 255;
  }
  s.bx.putImageData(img, 0, 0);
  T.paint(s);
  s.bits = Array.from({ length: 34 }, (_, i) => ({ x: s.rnd(i + 60) * W, y: s.rnd(i + 90) * H, s: s.rnd(i + 120), i }));
  drawWorld();
}
function drawWorld() {
  const s = WORLD_SCENE;
  s.cx.drawImage(s.bg, 0, 0);
  WORLDS[worldKey()].frame(s, s.clock || 0);
}
/* About 12 frames a second. Stops outside the worlds. Movement off, or a
   reduced-motion setting, holds the picture still. */
function worldLoop(now) {
  if (!worldKey()) { enterWorld.looping = false; return; }
  const s = WORLD_SCENE, last = s.last || 0;
  if (now - last > 80) {
    if (!document.hidden && !document.documentElement.classList.contains("friends-still") && !worldQuiet()) {
      s.clock = (s.clock || 0) + Math.min(.2, (now - last) / 1000);
      drawWorld();
    }
    s.last = now;
  }
  requestAnimationFrame(worldLoop);
}
