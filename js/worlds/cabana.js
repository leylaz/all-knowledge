/* Panda Cabana: pandas, watermelon, tangerines, cold zeros and a volleyball game that never ends.
   Six friends float in the margins, tiny pandas and berries sit on the page's blocks (perchFriends),
   and the fruit can be eaten. All of it is in one function, so its helpers stay out of the other scripts. */
(function () {
Object.assign(WORLD_INK, { k: "#45445C", i: "#64637E", Q: "#FF8A24", v: "#DB5C12", X: "#2E2A38", f: "#FF5B70", w: "#C93A54" });
Object.assign(SAY_FONT, { K: ["X...X", "X..X.", "X.X..", "XX...", "X.X..", "X..X.", "X...X"], t: [".X.", ".X.", "XXX", ".X.", ".X.", ".X.", "..X"] });
Object.assign(SAY_INK, { O: "#FF8A24", o: "#DB5C12", Z: "#2E2A38", s: "#CBD2E4", f: "#FF5B70", e: "#2F8A62" });
const beside = (...pics) => pics[0].map((_, y) => pics.map(p => p[y]).join("..."));
/* Panda Meen's greeting, with a panda, a slice of watermelon and a tangerine. The space at the end is part of the key. */
SAY_FACES["Hi Kate "] = beside(["ZZ.......ZZ", "ZZsssssssZZ", ".s.......s.", "s.ZZ...ZZ.s", "s.ZZ...ZZ.s", "sPP..Z..PPs", "s..Z...Z..s", ".s..ZZZ..s.", "..sssssss.."],
  ["...........", "...........", "ffffffffffe", "ffZfffZffLe", "effffffffLe", ".effZfffLe.", ".eLffffLe..", "..eeLLee...", "....ee....."].map(r => r.padEnd(11, ".")),
  ["...GGg...", "..OGgOO..", ".OOOOOOO.", "OOZOOOZOO", "OOZOOOZOO", "OPOZOZOPO", "OOOOZOOOo", ".OOOOOoo.", "..ooooo.."]);
SAY_STACKED.push("Hi Kate ");

const full = rows => rows.map(r => r + [...r].reverse().join("")), odd = rows => rows.map(r => r + [...r].reverse().slice(1).join(""));
const wideOf = rows => Math.max(...rows.map(r => r.length));
const roomy = (rows, up = 0, l = 0, r = 0, down = 0) => { const w = wideOf(rows) + l + r; return [...Array(up).fill(".".repeat(w)), ...rows.map(s => (".".repeat(l) + s).padEnd(w, ".")), ...Array(down).fill(".".repeat(w))]; };
function stamp(rows, art, x, y) {
  const g = rows.map(r => [...r]);
  art.forEach((r, j) => [...r].forEach((c, i) => { if (c !== "." && g[y + j] && x + i < g[y + j].length) g[y + j][x + i] = c; }));
  return g.map(r => r.join(""));
}
/* A sprite with big sparkly eyes: two of them, 2 by 3, at x0 and x1, row y. They blink down to a line. */
function cutie(rows, o = {}) {
  const dot = (x, y, c, w = 1, h = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" style="fill:${c}"/>`;
  let art = "", eyes = "";
  if (o.eyes) {
    const [a, b, y] = o.eyes;
    if (!o.plain) { rows = stamp(rows, ["PP"], a - 2, y + 3); rows = stamp(rows, ["PP"], b + 2, y + 3); const n = b - a - 2, m = o.mouth || "N"; if (!o.mute) rows = stamp(rows, n % 2 ? [m.repeat(3), ".h."] : [m + m, "hh"], a + 2 + (n - (n % 2 ? 3 : 2)) / 2, y + 3); }
    for (const x of [a, b]) { art += dot(x, y + 2, o.shut || "#1A1440", 2); eyes += dot(x, y, o.eye || "#1A1440", 2, 3) + dot(x, y, o.glint || "#FFFFFF") ; }
    /* the lids: the face behind an open eye */
    rows = stamp(rows, [o.face.repeat(2), o.face.repeat(2), o.face.repeat(2)], a, y); rows = stamp(rows, [o.face.repeat(2), o.face.repeat(2), o.face.repeat(2)], b, y);
  }
  let still = "";
  rows.forEach((r, y) => { for (let x = 0; x < r.length;) { let n = 1; while (r[x + n] === r[x]) n++; if (r[x] !== ".") still += dot(x, y, WORLD_INK[r[x]], n); x += n; } });
  return { px: rows, svg: `<svg class="friend" aria-hidden="true" focusable="false" shape-rendering="crispEdges" viewBox="0 0 ${wideOf(rows)} ${rows.length}" style="--w:${wideOf(rows)};--h:${rows.length}">${still}${art}${eyes ? `<g class="friend-eyes">${eyes}</g>` : ""}</svg>` };
}

/* ---------- Names in big letters ---------- */
const BIG = { K: ["XX..XX", "XX.XX.", "XXXX..", "XXX...", "XXXX..", "XX.XX.", "XX..XX"], A: [".XXXX.", "XX..XX", "XX..XX", "XXXXXX", "XX..XX", "XX..XX", "XX..XX"], T: ["XXXXXX", "XXXXXX", "..XX..", "..XX..", "..XX..", "..XX..", "..XX.."],
  E: ["XXXXXX", "XX....", "XX....", "XXXXX.", "XX....", "XX....", "XXXXXX"] };
/* ink(x, y) picks each pixel's color */
function bigLetters(prefix, word, ink) {
  for (const c of new Set(word)) {
    const at = (x, y) => (BIG[c][y] || "")[x] === "X";
    WORLD_SPRITES[prefix + c] = { px: Array.from({ length: 9 }, (_, y) => Array.from({ length: 8 }, (_, x) => at(x - 1, y - 1) ? ink(x - 1, y - 1) : [-1, 0, 1].some(i => [-1, 0, 1].some(j => at(x - 1 + i, y - 1 + j))) ? "K" : ".").join("")) };
  }
}
function nameLeap(el, prefix, word, extra) {
  const step = 34, d = worldBits([...[...word].map((c, i) => [prefix + c, (i - (word.length - 1) / 2) * step, -(el.offsetHeight / 2 + 50), i * .12, 4]),
    [extra[0], -88, -34, .5, 3], [extra[1], 88, -38, .6, 3], [extra[1], -66, 34, .7, 3], [extra[0], 68, 30, .8, 3]], el, 3200);
  d.classList.add("slow");
  nameFit(d, el, 108, 130);
}

/* Little ones settle on top of the page's windows. dressWorld calls this on every page render and clears it first (world-part). */
function perchFriends() {
  const sits = WORLDS.cabana.perch;
  document.querySelectorAll(".floor .block, article.note").forEach((b, i) => {
    const [n, at] = sits[i % sits.length];
    b.insertAdjacentHTML("beforeend", `<div class="world-part perch" aria-hidden="true" data-cast="${n}" style="left:${at}%">${worldSVG(n)}</div>`);
  });
}
/* Things that fall from the top of the window, for a treat every tenth click. */
function rain(names, n = 26) {
  if (worldQuiet()) return;
  for (let i = 0; i < n; i++) {
    const ms = 1700 + Math.random() * 1300, wait = Math.random() * 1400, d = worldThing("toss", worldSVG(names[i % names.length]), wait + ms);
    d.style.top = "0";
    d.style.left = (i + Math.random()) / n * 100 + "vw";
    d.animate([{ transform: "translateY(-90px) rotate(0)" }, { transform: `translateY(${innerHeight + 60}px) rotate(${i % 2 ? 360 : -360}deg)` }], { duration: ms, delay: wait, fill: "both", easing: "steps(40)" });
  }
}
/* Pixel art on the canvas. ink maps a character to a color; flip mirrors it. */
function pic(c, rows, x, y, ink, flip) {
  x = Math.round(x); y = Math.round(y);
  const w = wideOf(rows);
  rows.forEach((r, j) => [...r].forEach((k, i) => { if (ink[k]) { c.fillStyle = ink[k]; c.fillRect(flip ? x + w - 1 - i : x + i, y + j, 1, 1); } }));
}

/* ---------- Tangerines and the can ---------- */
const MINI_TANG = [".el.", "QQQQ", "QQQv", ".vv."];
const KATE_CAN = odd(["..KKKKKKK", ".KsWWsssK", ".KKKKKKKK", "KXiXXXXXX", "KXiXXXXXX", "KXiXXXXXX", "KXiXXXXXX", "KXiXXXXXX", "KRRRXXXXX", "KRRRRRRXX", "KXXRRRRRR", "KXXXXXXXX", "KXXXXXXXX", "KXXXXXXXX", "KXXXXXXXX", "KXXXXXXXX", "KXXXXXXXX", ".KsssssKK", "..KKKKKKK"].map(r => r.slice(0, 5) + r[4] + r.slice(5)));
const ZERO_WORD = ["WWW.WWW.WW..WWW", "..W.W...W.W.W.W", ".W..WW..WW..W.W", "W...W...W.W.W.W", "WWW.WWW.W.W.WWW"];

Object.assign(WORLD_SPRITES, {
  mikan: cutie(stamp(stamp(roomy(full([".....KKK", "...KKQQQ", "..KQQQQQ", ".KQQQQQQ", ".KQQQQQQ", "KQQQQQQQ", "KQQQQQQQ", "KQQQQQQQ", "KQQQQQQQ", "KvQQQQQQ", ".KvQQQQQ", ".KvvQQQQ", "..KKvvvv", "....KKKK"]), 3), ["..KKKK.", "KKlLlK.", "Kellle.", ".KKeeK.", "...bK.."].map(r => r.replace(/\.$/, ".")), 6, 0), ["YY", "Y."], 3, 6), { eyes: [4, 10, 8], face: "Q" }),
  wedge: { px: [".KKKKKKK.", "KvQQQQQvK", "KQYQYQYQK", ".KQYQYQK.", "..KKKKK.."] },
  tang: { px: ["....Kel.", "..KKKeK.", ".KQYQQQK", "KQYQQQQv".slice(0, 7) + "K", "KQQQQQvK", "KQQQQvvK", ".KvvvvK.", "..KKKK.."] }
});

/* ---------- Pandas ---------- */
const PANDA_HEAD = full(["..KKK....", ".KkkkK...", ".KkkkkKKK", ".KkkKWWWW", "..KKWWWWW", ".KWWWWWWW", ".KWWkkkWW", "KWWkkkkWW", "KWWkkkkWW", "KWWkkkWWk", "KWWkkWWWW", ".KWWWWWWW", "..KKKKKKK"]);
const PANDA_SIT = [...PANDA_HEAD, ...full(["..KkkkWWW", ".KkkkkWWW", ".KkkWWWWW", ".KkWWWWWW", "KkkkWWWWW", "KkPkkWWWW", "KkkkkKKKK", ".KKKKK..."])];
const PANDA_FACE = up => ({ eyes: [4, 12, 7 + up], face: "k", plain: 1, glint: "#FFFFFF", shut: "#A9A8C0" });
const pandaCheeks = (rows, up = 0) => stamp(stamp(rows, ["PP"], 1, 10 + up), ["PP"], 15, 10 + up);
const panda = (art, x, y, up = 0) => cutie(stamp(pandaCheeks(roomy(PANDA_SIT, up), up), art, x, y), PANDA_FACE(up));
const SLICE = ["KKKKKKKKKK", "KffNffNffK", "KeffffffeK", ".KLffffLK.", "..KeLLeK..", "...KKKK..."], VBALL = ["..KKKKK..", ".KGGKWWK.", "KGGGKWWWK", "KGGKWWWWK", "KKKWWWKKK", "KWWWWKBBK", "KWWWKBBBK", ".KWWKBBK.", "..KKKKK.."];
const MELON_BALL = full(["....KKKK", "..KKelle", ".KllelLe", ".KlelLle", "KlleLlle", "KlleLlle", "KlleLlle", ".KlelLle", ".KllelLe", "..KKelle", "....KKKK"]);

Object.assign(WORLD_SPRITES, {
  panda: panda(SLICE, 4, 14),
  helmet: cutie(stamp(pandaCheeks(roomy(PANDA_SIT, 2), 2), full(["....KKKKK", "..KKelLel", ".KelleLle", "KelLelLel", "KelLelLel", "KKKKKKKKK"]), 0, 0), PANDA_FACE(2)),
  chill: cutie(stamp([...["...........hKK...", "..........hhK....", "..PPP....hKK.....", ".PPYPP...hK......", "PPPYYPPP.hK......", "...bK....hK......"], ...KATE_CAN], ZERO_WORD, 2, 18), { eyes: [5, 12, 10], face: "X", mouth: "S", eye: "#FFF6E3", glint: "#1A1440", shut: "#FFF6E3" }),
  tube: cutie([...roomy(pandaCheeks(PANDA_HEAD).slice(0, 12), 0, 3, 3), ...full([".KKKKKkkkkkk", "KRRWWKKKKKKK", "KRRWWWRRRRWW", "KRRWWWRRRRWW", "KrRWWWRRRRWW", ".KKrsssrrrss", "...KKKKKKKKK"])], { eyes: [7, 15, 7], face: "k", plain: 1, shut: "#A9A8C0" }),
  napper: cutie(stamp(stamp(Array(17).fill(".".repeat(34)), ["...KKKKKKKKKKK....", "..KkkkWWWWWWWWKK..", ".KkkkkWWWWWWWWWWK.", ".KkkkWWWWWWWWWkkkK", ".KkkkWWWWWWWWkkkkK", ".KkkkkWWWWWWWkkPkK", ".KKkkkkWWWWWWkkkkK", "..KKKKKKKKKKKKKKK."], 15, 5).slice(0, 13).concat([".KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK.", "KRRRWWWRRRWWWRRRWWWRRRWWWRRRWWWRRK", "KRRRWWWRRRWWWRRRWWWRRRWWWRRRWWWRRK", ".KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK."]), stamp(stamp(pandaCheeks(PANDA_HEAD), ["ss"], 4, 8), ["ss"], 12, 8), 1, 0), {}),
  spike: cutie(["....KKKKKKKK....", "..KKYYYKWWWWKK..", ".KWYYYYKWWWWWWK.", ".KYYYYYKWWWWWWK.", "KWYYYYYYKWWWWWWK", "KYYYYYYYKWWWWWWK", "KYYYYWWWWWWWWWWK", "KKKWWWWWWWWWWKKK", "KWWWWWWWWWWWKBBK", "KWWWWWWWWWWKBBBK", "KWWWWKKKKKKBBBBK", ".KWWWWWKBBBBBBK.", ".KsWWWWWKBBBBBK.", "..KKsWWWKBBBKK..", "....KKKKKKKK...."], { eyes: [4, 10, 5], face: "W" }),
  roller: cutie([...pandaCheeks(PANDA_HEAD).slice(0, 12), ...full([".KkkKKKKK", "KkkkKelLe", "KKkKelLel", "KelLelLel", "KelLelLel", ".KKelLelL", "...KKKKKK"])], PANDA_FACE(0)),
  slice: { px: SLICE }, vball: { px: VBALL },
  sitpanda: cutie(pandaCheeks(PANDA_SIT), PANDA_FACE(0)), bigmelon: { px: MELON_BALL }
});

/* ---------- Fruit you can eat ---------- */
/* Takes round bites [x, y, r] out of a drawing, and outlines what is left. */
function bitten(rows, bites) {
  const near = (x, y, more) => bites.some(([a, b, r]) => Math.hypot(x - a, y - b) < r + more);
  return rows.map((r, y) => [...r].map((c, x) => c === "." || near(x, y, 0) ? "." : near(x, y, 1) ? "K" : c).join(""));
}
const MELON = full(["KKKKKKKKKK", "KfffffffNf", "KLffffffff", "KeLfffffff", "KeLfffffff", ".KeLffffff", ".KeLffffff", "..KeLfffff", "...KeLLfff", "....KeeLLL", ".....KKeee", ".......KKK"]);
const OH = stamp(MELON, ["NN", "hh"], 9, 6), BITE_R = [[18, 0, 4.3], [19.4, 4.6, 2.9]], BITE_L = [[1, 0, 4.3], [-.4, 4.6, 2.9]];
/* The tangerine has room at its sides for the peel, so every step is the same size. */
const TANG = roomy(stamp(WORLD_SPRITES.mikan.px, [".PP..", "PPYPP", "PYYYP", "PPYPP", ".P.P."], 10, 1), 0, 3, 3, 2);
const BARE = ["...........", "...........", "...........", "........KKK", "......KKOSO", ".....KOOSOO", "....KOSOSOO", "....KOSOOOO", "...KOSOOOOO", "...KOSOOOOO"];
const HALF = full([...BARE.slice(0, 9), ".KKKOSOOOOO", "KSSKQOOQOOO", "KQSKQQOQQOO", "KQQKQQQQQQQ", ".KKKvQQQQQQ", "....KvQQQQQ", "....KvvQQQQ", ".....KKvvvv", ".......KKKK", "..........."]);
const PEELED = full([...BARE, "...KOSOOOOO", "...KOSOOOOO", "KK.KOOSOOOO", "KQK.KOSOOSO", "KQSKKoOSOSO", "KQSSSKKoooo", ".KQSSSSKKKK", "..KQQQSSSSS", "...KKKKKKKK"]);
/* A pineapple: a leafy crown, and a body in a diamond pattern */
const PINA = [...full(["......KK", "..KK.Kll", "..KlKKle", "...KlKle", ".KKKelle", ".KllKele", "..KKelle", "...KKKKK"]), ...Array.from({ length: 15 }, (_, y) => Array.from({ length: 16 }, (_, x) => {
  const d = (x, y) => Math.pow(Math.abs(x - 7.5) / 8, 2.6) + Math.pow(Math.abs(y - 6.5) / 8, 2.6);
  return d(x, y) > 1 ? "." : y === 14 || d(x - 1, y) > 1 || d(x + 1, y) > 1 || d(x, y + 1) > 1 ? "K" : (x + y) % 5 === 0 || (x - y + 20) % 5 === 0 ? "O" : "G";
}).join(""))];
Object.assign(WORLD_SPRITES, {
  melon: cutie(MELON, { eyes: [6, 12, 2], face: "f" }),
  melon1: cutie(bitten(OH, BITE_R), { eyes: [6, 12, 3], face: "f", plain: 1 }),
  melon2: cutie(bitten(OH, [...BITE_R, ...BITE_L]), { eyes: [6, 12, 3], face: "f", plain: 1 }),
  melon3: cutie(stamp(bitten(MELON, [[1, 0, 6], [6, 0, 6], [9.5, -1, 6.6], [13, 0, 6], [18, 0, 6]]), ["PNN..NNP"], 6, 8), {}),
  peely: cutie(TANG, { eyes: [7, 13, 8], face: "Q" }),
  peely1: cutie(HALF, { eyes: [7, 13, 8], face: "O" }),
  peely2: cutie(PEELED, { eyes: [7, 13, 8], face: "O" }),
  peely3: cutie(bitten(stamp(PEELED, ["PP......PP", "....NN....", "....hh...."], 6, 11), [[17, 4, 3.6], [12.5, 2.5, 2.6]]), { eyes: [7, 13, 8], face: "O", plain: 1 }),
  pina: cutie(stamp(PINA, ["KKKKKKKKKKKKKK", ".KNWNNK.KNWNNK".slice(0, 7) + "KNWNNK.", ".KNNNNKKNNNNK.", "..KKKK..KKKK..", "PP..........PP", "PP...N..N...PP", "......NN......"], 1, 11), {}),
  pina1: cutie(PINA, { eyes: [4, 10, 12], face: "G" }),
  strawb: cutie(stamp(full(["...KKe", ".KKell", "KRlelR", "KRRRlR", "KRYRRR", "KRRRRR", "KrRYRR", ".KRRRR", ".KrRRY", "..KrRR", "...KrR", "....KK"]), ["P..NN..P"], 2, 8), { eyes: [3, 7, 5], face: "R", plain: 1 }),
  blueb: cutie(stamp(full(["...KKK", "..KVDD", ".KVVVD", "KVBVVV", "KVVVVV", "KVVVVV", "KVVVVV", "KDVVVV", ".KDVVV", "..KDDD", "...KKK"]), ["P..NN..P"], 2, 7), { eyes: [3, 7, 4], face: "V", plain: 1 }),
  ring: { px: ["..KKKKK..", ".KGGOGGK.", "KGOGGGOGK", "KGGKKKGGK", "KOGK.KGOK", "KGGKKKGGK", "KGOGGGOGK", ".KGGOGGK.", "..KKKKK.."] },
  pip: { px: [".N.", "NNN", "NNN"] }
});
/* Swaps the drawing on this one friend, with a little squash. A new theme starts it whole again. */
function wear(el, name) {
  const f = el.querySelector(":scope > .friend");
  if (!f) return;
  f.outerHTML = worldSVG(name);
  if (!worldQuiet()) el.querySelector(":scope > .friend").animate([{ scale: "1" }, { scale: "1.14 .84" }, { scale: ".93 1.09" }, { scale: "1" }], { duration: 320 });
}
/* One press, one step: the drawings play in turn and the last one stays. */
const eatStep = (names, word, bits) => ({ go: "eat", run: el => {
  names.forEach((n, i) => setTimeout(() => wear(el, n), i * 420));
  worldBits([bitSay(word), ...bits], el);
  return names.length * 420 + 500;
} });
/* The volleyball leaves the way it was hit, and comes back down with a bounce. */
const hitStep = (word, high) => ({ go: "hit", run: el => {
  worldBits([bitSay(word), ...bitRing(["star"], 5, 52, 1.5)], el);
  if (worldQuiet()) return 900;
  const up = (y, r) => ({ transform: `translateY(${-y}px) rotate(${r}deg)` });
  el.querySelector(":scope > .friend").animate([{ ...up(0, 0), easing: "ease-out" }, { ...up(high, 200), offset: .4, easing: "ease-in" }, { ...up(0, 360), offset: .72, easing: "ease-out" }, { ...up(high * .16, 360), offset: .86, easing: "ease-in" }, up(0, 360)], { duration: 900 + high });
  return 950 + high;
} });
/* A pineapple piñata: the shades come off, and fruit flies out of the top. */
const pinataStep = { go: "buzz", run: el => {
  wear(el, "pina1");
  worldBits([['"surprise!', 0, -140, .1], ...Array.from({ length: 14 }, (_, i) => { const a = -Math.PI * (i + .5) / 14, r = 84 + (i % 3) * 22; return [["strawb", "blueb", "ring"][i % 3], Math.cos(a) * r, Math.sin(a) * r + 10, .1 + i * .04, 2]; })], el);
  setTimeout(() => wear(el, "pina"), 2100);
  return 2300;
} };
/* Letters cut from a watermelon: red with seeds, a pale line, then the rind. */
bigLetters("mk", "KATE", (x, y) => y === 6 ? "e" : y === 5 ? "L" : y === 2 && x === 4 || y === 4 && x === 1 ? "N" : "f");

const MP = ["kk.....kk", "kkWWWWWkk", ".WWWWWWW.", ".WkkWkkW.", ".WkwWkwW.", ".WWWkWWW.", "..WWWWW..", ".kkkkkkk.", "k.WWWWW.k", "..WWWWW..", "..kk.kk.."], MPUP = ["kk.....kk", "kkWWWWWkk", "kWWWWWWWk", "kWkkWkkWk", "kWkwWkwWk", "kWWWkWWWk", ".kWWWWWk.", "..kkkkk..", "..WWWWW..", "..WWWWW..", "..kk.kk.."];
const MINK = { k: "#3B3A52", W: "#FFFFFF", w: "#FFFFFF" }, MBALL = [".YYW.", "YYWWW", "YWWWB", "WWWBB", ".WBB."];
/* The big sunset clouds: puffs [x, y, r] on a flat base, cream on top, peach, then coral underneath. Drawn once each. */
const PUFFS = [[[9, 15, 5], [18, 11, 8], [30, 9, 9], [41, 13, 6], [49, 16, 4]], [[8, 16, 4], [17, 12, 7], [27, 14, 6], [36, 16, 4]], [[8, 16, 4], [16, 14, 6], [28, 9, 9], [40, 11, 8], [51, 14, 6], [60, 17, 3]]];
let puffArt;
const puffs = disc => puffArt = puffArt || PUFFS.map(list => {
  const cv = document.createElement("canvas"), g = cv.getContext("2d"), base = 20;
  cv.width = Math.max(...list.map(([x, , r]) => x + r)) + 3; cv.height = base + 1;
  [["#F59A8C", 0, 0], ["#FFC4AE", -1, -2], ["#FFE3D2", -1, -4], ["#FFF6EC", -2, -6]].forEach(([col, dx, dr], i) => list.forEach(([x, y, r]) => { if (r + dr > 0) disc(g, col, x + dx, y - i, r + dr); }));
  g.clearRect(0, base, cv.width, 1);
  return cv;
});
WORLDS.cabana = {
  name: "Panda Cabana", icon: "panda", start: "day", file: "cabana.exe", win: "slice", walker: "roller",
  line: "Low tide, cold drinks, and a volleyball game nobody is keeping score of. The pandas called the good spot at sunrise.",
  tip: "Click any empty spot and a panda bumps the ball. Every fifth serve is a watermelon. The fruit on the sides is for eating.",
  count: n => `rally: ${n}`,
  small: ["strawb", "blueb", "tang"],
  dress: perchFriends,
  perch: [["sitpanda", 74], ["strawb", 14], ["blueb", 78], ["napper", 12], ["tube", 70]],
  /* Six friends only, three on each side. The space above Panda Meen is for his greeting. */
  spots: [[1, "l", 26, 44], [0, "l", 43, 66], [2, "l", 59, 34], [3, "r", 29, 40], [4, "r", 45, 64], [5, "r", 62, 38]],
  /* Panda Meen is second, so that in Meet the Cast his greeting fits between the title and the count. */
  cast: [
    ["melon", "Seedy", "Go on, take a bite. There is always another slice.", [eatStep(["melon1"], "chomp!", bitRing(["pip"], 6, 58)), eatStep(["melon2"], "crunch!", bitRing(["pip"], 6, 58)), eatStep(["melon3"], "all gone!", bitUp(["heart"], 3)), eatStep(["melon"], "seconds!", bitRing(["star"], 7, 60))]],
    ["panda", "Panda Meen", "Loves volleyball. Loves watermelon. Has spiked the wrong one twice, and ate the evidence.", [{ says: "Hi Kate ", go: "hop", run: el => nameLeap(el, "mk", "KATE", ["slice", "vball"]) }, { says: "Hi Kate ", go: "squish", bits: bitRing(["slice", "vball", "heart"], 9, 72, 2) }]],
    ["spike", "Spike", "Gets hit all day. Calls it networking.", [hitStep("bump!", 60), hitStep("set!", 150), hitStep("spike!", 420)]],
    ["peely", "Peely", "Never needs sunscreen. Comes with a peel.", [eatStep(["peely1", "peely2"], "peel!", []), eatStep(["peely3"], "juicy!", bitRing(["wedge"], 7, 66)), eatStep(["peely"], "good as new", bitUp(["heart"], 3))]],
    ["chill", "Zero", "Comes with an umbrella. Insists on it.", [{ go: "buzz", bits: [bitSay("psssht"), ...bitUp(["bubble"], 7, 3)] }, { go: "hop", bits: bitRing(["bubble", "star"], 8, 66) }]],
    ["pina", "Piña Ta", "Full of surprises. Mostly fruit.", [pinataStep]]
  ],
  hue: ["#FF5B70", "#46B57A", "#FFC94D", "#4FB8DC", "#FF9F4A"],
  paint(s) {
    const { W, H, M, day, mix, rnd, R, disc, glow, pal } = s, c = (a, b) => day ? a : b;
    let bx = s.bx;
    const sea = s.sea = H - 44, shore = s.shore = H - 21;
    /* The sun: high by day. Night is a sunset, light blue down to orange, with a big low sun that the sea cuts off. */
    const sx = s.sx = Math.round(M > 24 ? W - M * (day ? .2 : .5) : W - 14), sy = s.sy = day ? Math.round(H * .17) : sea - 6;
    if (!day) {
      const sky = [pal.paper, "#CDE8F5", "#F3E3DC", "#FFD2B0", "#FFB67C", pal.paper2], n = sky.length - 1, steps = n * 3;
      const band = Array.from({ length: steps + 1 }, (_, i) => { const v = i / steps * n, k = Math.min(n - 1, Math.floor(v)); return mix(sky[k], sky[k + 1], v - k); });
      for (let y = 0; y < sea; y++) { const v = y / sea * steps, k = Math.floor(v); for (let x = 0; x < W; x++) R(bx, band[v % 1 > (s.BAYER[(y & 3) * 4 + (x & 3)] + .5) / 16 ? k + 1 : k], x, y); }
    }
    if (M > 20) {
      glow(bx, c("#FFE9A0", "#FFD98A"), sx, sy, day ? 19 : 30);
      if (day) { disc(bx, "#FFD250", sx, sy, 8); disc(bx, "#FFE58A", sx - 2, sy - 2, 4); }
      else { disc(bx, "#FF7A3C", sx, sy, 14); disc(bx, "#FFA345", sx, sy - 1, 12); disc(bx, "#FFD05E", sx, sy - 3, 8); }
    }
    /* Islands far out, then the sea in flat bands */
    for (let x = 0; x < W; x++) { const h = 9 * Math.sin(x / 19 + 1) + 6 * Math.sin(x / 8) - 4; if (h > 0) R(bx, c("#A7D8DE", "#C98CA6"), x, sea - h * .8, 1, h); }
    const top = c("#5CCBE0", "#6FBEDD"), low = c("#B8F0EA", "#FFC79A");
    for (let y = sea; y < H; y++) R(bx, mix(top, low, Math.floor((y - sea) / 4) / 6), 0, y, W, 1);
    /* The low sun's path on the water */
    if (!day && M > 20) for (let y = sea; y < shore; y++) { const w = 13 - (y - sea) * .3 + rnd(y) * 5; R(bx, y % 3 ? "#FFC27A" : "#FFE3A8", sx - w + rnd(y + 40) * 4, y, w * 2, 1); }
    /* Sand, with a wavy edge */
    s.edge = x => shore + 2 + Math.sin(x / 17) * 2 + Math.sin(x / 6.3) * .8;
    const sand = c("#FFE3A8", "#F6C08A"), wet = c("#E8C484", "#D9976A");
    for (let x = 0; x < W; x++) { const y = Math.round(s.edge(x)); R(bx, wet, x, y, 1, 3); R(bx, sand, x, y + 3, 1, H); }
    for (let i = 0; i < W * 1.2; i++) R(bx, c(i % 3 ? "#F3CD86" : "#FFF3D0", i % 3 ? "#E8A874" : "#FFDDB0"), rnd(i) * W, shore + 7 + rnd(i + 900) * 16, 1 + i % 2, 1);
    /* What stands on the sand gets its own layer, so the tide can run behind it. */
    s.front = s.front || document.createElement("canvas"); s.front.width = W; s.front.height = H;
    if (M < 20) return;
    bx = s.front.getContext("2d");
    /* Left: a palm, an umbrella, a towel with somebody on it, and the cooler */
    const g = H - 6, px = Math.round(Math.min(M * .2, 16)), tall = 47;
    for (let j = 0; j < tall; j++) { const x = px + Math.round(Math.pow(j / tall, 2) * 9); R(bx, c("#A9713F", "#6E3F4C"), x, g - j, j < 4 ? 5 : 4, 1); R(bx, c("#C98F56", "#9A5C5C"), x, g - j, 2, 1); if (j % 4 === 0) R(bx, c("#7E5230", "#4F2C40"), x, g - j, 4, 1); }
    const hx = px + 11, hy = g - tall;
    [[-1, .42, 20], [-1, .05, 17], [-1, 1.05, 15], [1, .42, 20], [1, .02, 18], [1, 1.05, 14]].forEach(([d, a, n], k) => { for (let j = 0; j < n; j++) { const x = hx + d * j * Math.cos(a * .5), y = hy - Math.sin(1.15 - a) * j * .8 + j * j * .045; R(bx, c("#2F9160", "#3F6A5E"), x, y, 2, 2); R(bx, c("#5DC483", "#6FA078"), x, y - 1, 2, 1); if (j > 2) R(bx, c("#2F9160", "#3F6A5E"), x, y + 2, 1, Math.max(1, 4 - Math.abs(j - n * .55) * .35 | 0) + (j & 1)); } });
    disc(bx, c("#7E5230", "#4F2C40"), hx - 1, hy + 2, 1); disc(bx, c("#8F6038", "#5C3546"), hx + 3, hy + 3, 1);
    const ux = Math.round(M > 60 ? M * .62 : M * .7), uw = M > 60 ? 15 : 10;
    R(bx, c("#FFFFFF", "#FFF1E0"), ux, g - 27, 1, 26);
    for (let j = 0; j < 8; j++) { const w = Math.round(uw * Math.sqrt(1 - Math.pow(1 - (j + 1) / 8, 2))); for (let x = -w; x <= w; x++) R(bx, Math.floor((x / (w + .01) + 1) * 3.5) & 1 ? c("#FFFFFF", "#FFF1E0") : c("#FF5B70", "#F0566A"), ux + x, g - 31 + j); }
    for (let x = -uw; x <= uw; x++) if (Math.floor((x + uw) / 3) & 1) R(bx, c("#2F9160", "#2F8060"), ux + x, g - 23);
    R(bx, c("#FF5B70", "#F0566A"), ux, g - 33, 1, 2);
    const tw = uw * 2 - 3; for (let i = 0; i < tw; i++) R(bx, i >> 1 & 1 ? c("#FFFFFF", "#FFF1E0") : c("#4FB8DC", "#4FA8D0"), ux - uw + 3 + i, g, 1, 3);
    pic(bx, ["kk.....kk...........", "kkWWWWWkk.kkkkkkk...", ".WWWWWWW.kkkWWWWWkk.", ".WkkWkkW.kkkWWWWWWkk", ".WWWkWWW.kkkkWWWWkkk"], ux - uw + 4, g - 5, MINK);
    if (M > 66) { const kx = ux + uw + 3; R(bx, c("#1F6F56", "#2A5F58"), kx, g - 8, 13, 10); R(bx, c("#E8483F", "#D8453F"), kx + 1, g - 4, 11, 5); R(bx, "#FFFFFF", kx + 1, g - 7, 11, 2); for (let i = 0; i < 3; i++) { R(bx, "#2E2A38", kx + 2 + i * 3, g - 11, 2, 4); R(bx, "#E8483F", kx + 2 + i * 3, g - 9, 2, 1); } }
    /* A smaller umbrella that is half a slice of tangerine, with a few tangerines in its shade */
    const wide = M > 60, ox = wide ? Math.round(M * .3) : 15, or = wide ? 11 : 7, oy = g - (wide ? 16 : 11);
    R(bx, c("#FFFFFF", "#FFF1E0"), ox, oy, 1, g - oy);
    for (let j = 0; j <= or; j++) for (let x = -or; x <= or; x++) {
      const d = Math.hypot(x, j * 1.12); if (d > or + .3) continue;
      const seg = Math.atan2(j * 1.12, x) / Math.PI * 5, rib = Math.abs(seg - Math.round(seg)) * d * .63 < .5;
      R(bx, d > or - .8 ? c("#E8701C", "#D9601C") : d > or - 1.9 && wide || rib ? c("#FFF0CF", "#FFE8C4") : c("#FF9A33", "#F58A2C"), ox + x, oy - j);
    }
    const ot = oy - Math.round(or / 1.12); R(bx, c("#7E5230", "#4F2C40"), ox, ot - 2, 1, 2); R(bx, c("#46B57A", "#6FA078"), ox + 1, ot - 3, 3, 2);
    (wide ? [[-5, 0], [-1, 1], [4, 0]] : [[-3, 1]]).forEach(([x, y]) => pic(bx, MINI_TANG, ox + x, g - 3 + y, { e: "#2F8A62", l: "#62C98C", Q: c("#FF8A24", "#F58A2C"), v: c("#DB5C12", "#C9541A") }));
    /* Right: the court. The players and ball are in frame(). */
    const cw = s.cw = Math.min(M - 6, 74), cx0 = s.cx0 = W - M + Math.round((M - cw) / 2), nx = s.nx = cx0 + (cw >> 1), line = c("#4F86D8", "#3F7FC0");
    R(bx, line, cx0, H - 3, cw, 1); R(bx, line, cx0 + 5, H - 13, cw - 10, 1); for (let j = 0; j < 10; j++) { R(bx, line, cx0 + 5 - j / 2, H - 13 + j); R(bx, line, cx0 + cw - 6 + j / 2, H - 13 + j); }
    s.net = g - 1;
  },
  frame(s, t) {
    const { W, H, M, cx, day, mix, rnd, R, disc, side, pal, sea, shore } = s, c = (a, b) => day ? a : b;
    if (day) { /* clouds, and the sun's rays turning */
      for (let k = 0; k < 5; k++) { const x = (rnd(k) * W + t * (1 + rnd(k + 2) * 1.6)) % (W + 40) - 20, y = 28 + rnd(k + 31) * H * .3, q = side(x) ? "#FFFFFF" : mix(pal.paper, "#FFFFFF", .7); disc(cx, q, x, y, 3); disc(cx, q, x + 6, y - 2, 5); disc(cx, q, x + 13, y, 3); R(cx, q, x - 3, y + 1, 19, 3); }
      if (M > 20) for (let k = 0; k < 10; k++) for (let r = 11; r < 15 + (k & 1) * 2; r++) { const a = k * .6283 + t * .15; R(cx, "#FFC23C", s.sx + Math.cos(a) * r, s.sy + Math.sin(a) * r); }
      for (let k = 0; k < 6; k++) { const x = (rnd(k + 5) * W + t * (4 + k)) % (W + 20) - 10, y = 24 + rnd(k + 9) * H * .3 + Math.sin(t + k) * 3, f = Math.floor(t * 4 + k) % 2, q = side(x) ? "#5B93A8" : mix(pal.paper, "#5B93A8", .3); R(cx, q, x, y - f, 2); R(cx, q, x + 2, y + 1 - f); R(cx, q, x + 3, y - f, 2); }
    } else { /* long peach clouds, birds going home, and the first few stars */
      /* Big puffy ones, faint behind the page's text */
      for (let k = 0; k < 5; k++) {
        const art = puffs(disc)[k % 3], span = W + 80, x = Math.round((k * span / 5 + rnd(k + 70) * 18 + t * .9) % span - 70), y = Math.round(27 + [.02, .3, .12, .38, .2][k] * H);
        const part = (a, b, alpha) => { const l = Math.max(a, x), r = Math.min(b, x + art.width); if (r > l) { cx.globalAlpha = alpha; cx.drawImage(art, l - x, 0, r - l, art.height, l, y, r - l, art.height); } };
        part(-80, M, 1); part(M, W - M, .5); part(W - M, W + 80, 1); cx.globalAlpha = 1;
      }
      for (let k = 0; k < 6; k++) { const x = (rnd(k) * W + t * (.7 + rnd(k + 2))) % (W + 60) - 30, y = 30 + rnd(k + 31) * H * .42, q = v => side(x) ? v : mix(v, "#F6E3DA", .55); R(cx, q("#FFF1E4"), x + 5, y - 2, 15, 2); R(cx, q("#FFDCCB"), x - 2, y, 30, 2); R(cx, q("#F9AE98"), x + 3, y + 2, 21, 1); }
      for (let k = 0; k < 6; k++) { const x = (rnd(k + 5) * W + t * (4 + k)) % (W + 20) - 10, y = 24 + rnd(k + 9) * H * .3 + Math.sin(t + k) * 3, f = Math.floor(t * 4 + k) % 2, q = side(x) ? "#7A5878" : mix(pal.paper, "#7A5878", .3); R(cx, q, x, y - f, 2); R(cx, q, x + 2, y + 1 - f); R(cx, q, x + 3, y - f, 2); }
      for (let i = 0; i < 26; i++) { const x = rnd(i) * W; if (Math.sin(t * 1.3 + i * 2) > -.4) R(cx, side(x) ? "#FFFFFF" : mix(pal.paper, "#FFFFFF", .6), x, 24 + rnd(i + 300) * H * .22); }
    }
    /* Glints, and foam that runs up the sand and back */
    for (let i = 0; i < 90; i++) { const y = sea + 1 + rnd(i + 50) * 21; if (Math.sin(t * 1.8 + i * 1.7) > .2) R(cx, c("#EAFFFF", i % 4 ? "#FFE0B4" : "#FFFFFF"), rnd(i) * W + Math.sin(t * .7 + i) * 3, y, 2 + i % 4, 1); }
    const run = Math.sin(t * .8) * 2.4;
    for (let x = 0; x < W; x++) { const y = s.edge(x) + run + Math.sin(x / 9 + t) * .7; R(cx, c("#C6F4EE", "#FFC79A"), x, shore - 2, 1, Math.max(1, Math.round(y) - shore + 2)); R(cx, c("#FFFFFF", "#FFF6EA"), x, y, 1, 1 + (Math.sin(x * .7 + t * 2) > .4)); }
    /* A panda out at sea in half a watermelon */
    const a = M > 20 ? Math.min(34, M * .5) : 2, b = W - a - 26, u = t * 4 % (2 * (b - a)), back = u > b - a, bxx = a + (back ? 2 * (b - a) - u : u), by = sea + 11 + Math.round(Math.sin(t * 1.6));
    pic(cx, MP.slice(0, 8), bxx + 7, by - 8, MINK);
    for (let j = 0; j < 8; j++) { const w = Math.round(12 * Math.sqrt(1 - Math.pow(j / 8.5, 2))); R(cx, "#2F8A62", bxx + 12 - w, by + j, 2 * w, 1); if (j < 6) R(cx, "#D8F5D0", bxx + 14 - w, by + j, 2 * w - 4, 1); if (j < 5) R(cx, "#FF5B70", bxx + 15 - w, by + j, 2 * w - 6, 1); }
    for (let i = 0; i < 4; i++) R(cx, "#3A2030", bxx + 5 + i * 4, by + 1 + (i & 1) * 2);
    { const p = Math.sin(t * 2.4), ox = bxx + (back ? 6 : 17); for (let j = 0; j < 12; j++) R(cx, "#B98350", ox + (back ? -1 : 1) * j * (.3 + p * .22), by - 4 + j); }
    R(cx, "#FFFFFF", bxx - 3, by + 7, 30, 1);
    if (M < 20) return;
    cx.drawImage(s.front, 0, 0);
    /* The game: one hit every 1.5 s, and whoever is next gets under it */
    const T = 1.5, k = Math.floor(t / T), p = t / T - k, d = Math.min(s.cw * .32, 24), L = s.nx - d, Rr = s.nx + d, right = k & 1, g = s.net;
    const from = right ? Rr : L, to = right ? L : Rr, x = from + (to - from) * p, high = 26 + rnd(k) * 9, y = g - 15 - 4 * high * p * (1 - p);
    const nt = g - 21, nc = c("#FFFFFF", "#FFF6EA");
    R(cx, c("#8A5A34", "#6E3F4C"), s.nx, nt - 1, 1, 23); R(cx, c("#FF5B70", "#F0566A"), s.nx - 1, nt - 2, 3, 2);
    for (let i = 1; i < 6; i++) { R(cx, nc, s.nx + i, nt + 1 + i, 1, 10); R(cx, c("#FFC94D", "#FFC94D"), s.nx + i, nt + i, 1, 1); if (i & 1) for (let j = 1; j < 10; j += 2) R(cx, c("#9FBFC4", "#C99A94"), s.nx + i, nt + 1 + i + j); }
    R(cx, c("#8A5A34", "#6E3F4C"), s.nx + 6, nt + 5, 1, 21);
    [[L, 0], [Rr, 1]].forEach(([m, r]) => { const hit = right === r && p < .22 || right !== r && p > .88, hop = right === r && p < .3 ? Math.round(Math.sin(p / .3 * Math.PI) * 4) : 0, sway = hit ? 0 : Math.round(Math.sin(t * 5 + r * 2) * .9);
      R(cx, c("#E3BC78", "#D39A68"), m - 4, g + 1, 9, 1); pic(cx, hit ? MPUP : MP, m - 4 + sway, g - 10 - hop, MINK); R(cx, r ? "#4FB8DC" : "#FF5B70", m - 2 + sway, g - 2 - hop, 5, 1); });
    R(cx, c("#E3BC78", "#D39A68"), x - 1, g + 2, 3, 1); pic(cx, Math.floor(t * 5) & 1 ? MBALL : [...MBALL].reverse(), x - 2, y - 2, { Y: "#FFC94D", W: "#FFFFFF", B: "#4F8FE0" });
    if (day) return;
    /* Sunset: string lights over the court, a bonfire, and fireflies in the palm */
    for (let i = 0; i <= s.cw; i++) { const y2 = g - 44 + Math.pow(Math.sin(i / s.cw * Math.PI * 2), 2) * -1 * -5; R(cx, "#5A3448", s.cx0 + i, y2); if (i % 6 === 3) { const on = (i / 6 + Math.floor(t * 2) | 0) % 3; R(cx, on ? ["#FFD977", "#FF8A98", "#8FE8B4"][(i / 6 | 0) % 3] : "#F6C08A", s.cx0 + i, y2 + 1, 2, 2); } }
    [0, s.cw].forEach(i => R(cx, "#6E3F4C", s.cx0 + i, g - 45, 1, 46));
    const fx = M > 60 ? 7 : 2, fl = Math.floor(t * 7);
    R(cx, "#4E3034", fx - 4, H - 4, 10, 2); R(cx, "#6B4238", fx - 2, H - 5, 6, 1);
    for (let i = -3; i <= 3; i++) { const h = 8 - Math.abs(i) * 2 + Math.floor(rnd(fl + i * 7) * 4); if (h > 0) { R(cx, "#FF7A3C", fx + 1 + i, H - 5 - h, 1, h); if (h > 4) R(cx, "#FFC94D", fx + 1 + i, H - 5 - h + 3, 1, h - 3); } }
    for (let i = 0; i < 8; i++) { const q = (t * .5 + i / 8) % 1; R(cx, q < .5 ? "#FFC94D" : "#C2603C", fx + Math.sin(t * 2 + i * 3) * 4, H - 14 - q * 20); }
    for (let i = 0; i < 14; i++) if (Math.sin(t * 2 + i * 2.1) > 0) R(cx, "#FFF6B8", (i & 1 ? 0 : W - M) + rnd(i + 15) * M + Math.sin(t * .6 + i) * 6, sea - 8 - rnd(i + 44) * 40 + Math.cos(t * .5 + i) * 4);
  },
  /* A panda pops up under the click and bumps the ball away. Every fifth serve is a watermelon. */
  empty(e, n) {
    if (n % 10 === 0) { rain(["slice", "vball", "strawb", "tang", "blueb", "ring"], 26); return; }
    const x = e.clientX, y = e.clientY, melon = n % 5 === 0, left = x < innerWidth / 2, here = () => worldKey() === "cabana";
    if (worldQuiet()) { worldSpot(e, bitRing([melon ? "slice" : "vball"], 6, 58)); return; }
    const p = worldThing("toss", worldSVG(melon ? "helmet" : "sitpanda"), melon ? 2600 : 1900), b = worldThing("toss", worldSVG(melon ? "bigmelon" : "vball"), 2200);
    p.style.left = b.style.left = x + "px"; p.style.top = y + 36 + "px"; b.style.top = y - 24 + "px";
    const c = "translate(-50%,-50%) ";
    p.animate([{ transform: c + "scale(0)" }, { transform: c + "scale(1.1,.9)", offset: .5 }, { transform: c + "scale(.95,1.08) translateY(-10px)", offset: .8 }, { transform: c }], { duration: 760, easing: "steps(12)", fill: "both" });
    b.animate([{ transform: `translate(calc(-50% + ${left ? -260 : 260}px),calc(-50% - 180px)) rotate(0)` }, { transform: c + `rotate(${left ? 360 : -360}deg)` }], { duration: 620, easing: "ease-in", fill: "both" });
    setTimeout(() => {
      if (!here()) return;
      if (melon) { b.remove(); worldSpot({ pageX: e.pageX, pageY: e.pageY - 20 }, [...bitRing(["slice"], 8, 76, 2.5), ['"splat', 0, -84, .1]]); return; }
      worldSpot({ pageX: e.pageX, pageY: e.pageY - 20 }, [['"' + ["bump!", "set!", "spike!", "got it!"][n % 4], left ? -70 : 70, -8, 0], ...bitRing(["star"], 5, 40, 1.5)]);
      b.animate([{ transform: c, easing: "ease-out" }, { transform: `translate(calc(-50% + ${left ? 240 : -240}px),calc(-50% - 210px)) rotate(400deg)`, offset: .45, easing: "ease-in" }, { transform: `translate(calc(-50% + ${left ? 560 : -560}px),${innerHeight}px) rotate(900deg)` }], { duration: 1500, fill: "both" });
    }, 620);
    setTimeout(() => p.animate([{ transform: c }, { transform: c + "scale(0)" }], { duration: 220, easing: "steps(5)", fill: "both" }), melon ? 2300 : 1650);
  }
};
})();
