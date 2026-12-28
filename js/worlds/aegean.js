/* Cats of the Aegean: a white island village, the sea, and the cats who run it.
   The friends in the margins sit on clouds, small cats sit on the page's blocks
   (perchCats), and Pithári sits on the chip window. */
Object.assign(WORLD_INK, { H: "#1F4F96", J: "#3F86D6", Z: "#E04A92", z: "#A62A6C", j: "#9BAA4E", q: "#5F702C", T: "#D9804F", t: "#A2542F",
  k: "#45445C", i: "#64637E", m: "#D3DDE9", n: "#6E4B3E", y: "#FFD95A" });

/* ---------- Cats in Mavi's style ----------
   Every cat is Mavi's own art from js/friends.js (sitting, curled up, or the prancing
   kitten) in another coat: fur, stripes, muzzle and chest, tail tip, eyes. Accessories
   are stamped on top. A sprite with svg draws itself, and its px only gives the size. */
const CAT_COATS = {
  ginger: ["#FF9F4A", "#D9722E", "#FFF6E3", "#FFF6E3"], grey: ["#CBD2E4", "#8A93AD", "#FFFFFF", "#FFFFFF"], black: ["#4A4964", "#64637E", "#5F5E7A", "#4A4964", "#FFD95A"],
  white: ["#FFFFFF", "#D9DFEA", "#FFFFFF", "#FFFFFF", "#2F6BD0"], cream: ["#F8E2BC", "#DDB985", "#FFFBF2", "#FFFBF2"], tux: ["#4A4964", "#64637E", "#FFFFFF", "#FFFFFF", "#8FE07A"],
  calico: ["#FFFFFF", "#FFFFFF", "#FFFFFF", "#FF9F4A"]
};
const CAT_COLLAR = { ginger: "#3F86D6", grey: "#7E9440", black: "#E04A92", white: "#3F86D6", cream: "#E04A92", tux: "#EE5D67", calico: "#2FA79A" };
function catInk(coat) {
  const [fur, stripe, pale, tip, eye] = CAT_COATS[coat], ink = { ...FRIEND_INK, d: stripe, w: pale, T: coat === "calico" ? "#5A5876" : fur, u: tip, c: CAT_COLLAR[coat] };
  /* A calico is white, with a ginger patch on one side of the face and a dark one on the other. */
  const patch = (x, y) => y < 6 ? x < 5 ? "#FF9F4A" : x > 6 && x < 12 ? "#5A5876" : x > 11 ? "#FF9F4A" : fur : x > 11 ? "#FF9F4A" : fur;
  return { at: (c, x, y) => coat === "calico" && "gd".includes(c) ? patch(x, y) : c === "g" ? fur : ink[c], face: (x, y) => coat === "calico" ? patch(x, y) : fur, eye: eye || "#1A1440", shut: "#1A1440" };
}
const worldInk = { at: c => WORLD_INK[c] };
/* An empty picture, and rows of art stamped on it at x, y */
const artNew = (w, h) => ({ w, h, g: Array.from({ length: h }, () => Array(w).fill(null)) });
function artPut(a, rows, x, y, ink = worldInk) {
  rows.forEach((r, j) => [...r].forEach((c, i) => {
    if (c === "." || !a.g[y + j] || x + i >= a.w) return;
    const cat = ink.face, eye = cat && "ENHF".includes(c);
    a.g[y + j][x + i] = eye ? { i: c === "F" ? ink.shut : ink.face(i, j), e: c === "H" ? "#FFFFFF" : c === "N" ? "#1A1440" : ink.eye } : { i: ink.at(c, i, j), t: cat && "tTu".includes(c) };
  }));
  return a;
}
const mirror = rows => rows.map(r => r + [...r].reverse().join(""));
function artSVG(a, legs) {
  let still = "", tail = "", eyes = "", stand = "";
  const dot = (x, y, c) => `<rect x="${x}" y="${y}" width="1" height="1" style="fill:${c}"/>`;
  a.g.forEach((r, y) => r.forEach((p, x) => { if (!p) return; if (p.t) tail += dot(x, y, p.i); else if (legs && y >= a.h - legs.h) stand += dot(x, y, p.i); else still += dot(x, y, p.i); if (p.e) eyes += dot(x, y, p.e); }));
  if (legs) { let step = ""; legs.g.forEach((r, y) => r.forEach((p, x) => { if (p) step += dot(x, y + a.h - legs.h, p.i); })); still += `<g class="step-a">${stand}</g><g class="step-b">${step}</g>`; }
  return `<svg class="friend" aria-hidden="true" focusable="false" shape-rendering="crispEdges" viewBox="0 0 ${a.w} ${a.h}" style="--w:${a.w};--h:${a.h}">${still}${tail ? `<g class="friend-tail">${tail}</g>` : ""}${eyes ? `<g class="friend-eyes">${eyes}</g>` : ""}</svg>`;
}
const artSprite = (a, legs) => ({ px: Array(a.h).fill("x".repeat(a.w)), svg: artSVG(a, legs) });
/* Mavi sitting, with room above him for what he wears */
const catSit = (coat, up = 0) => artPut(artNew(16, 16 + up), FRIENDS.cat.px, 0, up, catInk(coat));
const EYES = ["HE", "EE", "FF"], bigEyes = (a, face, xs, y) => { xs.forEach(x => artPut(a, EYES, x, y, { face: () => face, eye: "#1A1440", shut: "#1A1440", at: () => face })); return a; };

/* Pithári in his jar. The cat is a layer of its own, cut off at the rim, so a press can
   send him all the way down (go-pot): he ducks, peeks, ducks again and pops back up. */
function potCat() {
  const inner = a => artSVG(a).replace(/^<svg[^>]*>|<\/svg>$/g, ""), size = () => artNew(18, 21);
  const cat = inner(artPut(size(), FRIENDS.cat.px.slice(0, 10).map(r => r.slice(0, 12)), 3, 0, catInk("black")));
  const jar = artPut(size(), mirror([".KKKKKKKK", ".KTTTTTTT", "..KKKKKKK", ".KKKTTTTT", "KTKTTTTTT", "KtKYKKYKK", "KTKKYYKKY", ".KKTTTTTT", "..KTTTTTT", "...KtTTTT", "....KtTTT", "....KKKKK"]), 0, 9);
  const paws = inner(artPut(size(), ["KkkK....KkkK", "KkkK....KkkK", ".KK......KK."], 3, 9)), whole = artSprite(jar);
  whole.svg = whole.svg.replace(/^<svg[^>]*>/, m => `${m}<svg width="18" height="9" viewBox="0 0 18 9" overflow="hidden"><g class="pot-cat">${cat}</g></svg>`).replace(/<\/svg>$/, `<g class="pot-paws">${paws}</g></svg>`);
  return whole;
}
function potPop(el, bits) {
  setTimeout(() => { if (el.isConnected) worldBits(bits, el); }, worldQuiet() ? 0 : 2750);
  return 3600;
}

/* The visiting cats run in for whatever fish was tossed. Fixed to the window, so they never widen the page. */
function catFeast(e, n) {
  const x = e.clientX, y = e.clientY, coats = Object.keys(CAT_COATS), many = n % 5 ? 1 : 3;
  const fish = worldThing("aeg-fish", worldSVG("sardine"), worldQuiet() ? 4200 : 0);
  fish.style.left = x + "px"; fish.style.top = y + "px";
  if (worldQuiet()) return;
  fish.animate([{ transform: "translate(-50%,-140px) rotate(-200deg)" }, { transform: "translate(-50%,-50%)" }], { duration: 480, easing: "ease-in" });
  for (let i = 0; i < many; i++) {
    const left = many > 1 ? i % 2 === 0 : x < innerWidth / 2, from = left ? -90 : innerWidth + 90, stop = x + (left ? -62 - 40 * (i >> 1) : 12), ms = 1050 + Math.abs(x - from) * 1.65 + i * 240;
    const cat = worldThing("aeg-run", worldSVG("walk-" + coats[(n + i) % coats.length]), ms + 3600);
    if (left) cat.classList.add("back");
    cat.style.top = y - 24 + "px";
    cat.animate([{ left: from + "px" }, { left: stop + "px" }], { duration: ms, fill: "both", easing: "ease-out" });
    setTimeout(() => {
      cat.classList.add("eats");
      if (!i) { fish.remove(); if (worldKey() === "aegean") worldSpot({ pageX: x + scrollX, pageY: y + scrollY }, [...bitRing(["heart"], many > 1 ? 9 : 5, 46), ['"' + (n % 2 ? "nom nom" : "efharistó!"), 0, -74, .2]]); }
      setTimeout(() => cat.animate([{ left: stop + "px" }, { left: (left ? innerWidth + 90 : -90) + "px" }], { duration: 2250, fill: "both", easing: "ease-in" }), 1300);
    }, ms);
  }
}

/* Cats settle on top of the page's windows, and Pithári on the end of the one that has
   the walker. dressWorld calls this on every page render and clears it first (world-part). */
function perchCats() {
  const put = (el, cls, n, at) => el.insertAdjacentHTML("beforeend", `<div class="world-part aeg-perch ${cls}" aria-hidden="true" data-cast="${n}"${at ? ` style="left:${at}%"` : ""}>${worldSVG(n)}</div>`);
  const bar = document.querySelector(".win-bar:not(.win-beside *)");
  if (bar) put(bar, "aeg-pot", "pithari");
  const sits = [["nap-ginger", 24], ["sit-black", 60], ["sit-cream", 18], ["nap-grey", 46], ["sit-white", 72], ["nap-tux", 14]];
  document.querySelectorAll(".floor .block, article.note").forEach((b, i) => put(b, "", ...sits[i % sits.length]));
}

/* ---------- Clouds ----------
   Places the friends and the sun or moon in the margins, in canvas cells (4 CSS pixels),
   so that nothing meets even while it drifts: they stack from the header down to the
   temple (left) and the village (right), as large as leaves CLOUD_GAP between them.
   The room above Anthí is for her greeting. x is a friend's middle, y its seat. */
const CLOUD_GAP = 6;
const CLOUD_SIZES = [[5, 8, 17], [5, 7, 13], [4, 7, 13], [4, 6, 10], [3.5, 5, 8], [3, 5, 8], [2.5, 4, 7], [2, 4, 7]]; /* zoom, moon, its glow */
function cloudSeats({ W, H, M }) {
  const sea = H - 20, top = Math.ceil(Math.max(64, document.querySelector("header.top").offsetHeight) / 4) + 2, right = Math.floor(document.documentElement.clientWidth / 4);
  const width = n => Math.max(worldWide(n), CLOUDS[n] ? CLOUDS[n][0] : 0), tall = n => WORLD_SPRITES[n].px.length, low = n => CLOUDS[n] ? CLOUDS[n][1] : 0;
  const says = ["elia", "anthi"], wing = ["feta", "psari", "lemoni"];
  for (const [z, r, glow] of CLOUD_SIZES) {
    const last = z === 2, k = z / 4, size = n => (tall(n) + low(n)) * k, half = n => width(n) * k / 2 + 2;
    if (width("psari") * k + 3 > M && !last) continue;
    /* One column: each friend's cell from the top, with the spare room shared out */
    const stack = (from, to, names, extra) => {
      const spare = to - from - extra - names.reduce((s, n) => s + size(n), 0), gap = spare / names.length;
      if (gap < CLOUD_GAP) return null;
      return names.map(n => { const y = from + gap * .5; from = y + size(n) + gap * .5 + (n === "elia" ? extra : 0); return { n, y: y + tall(n) * k }; });
    };
    const bubble = 28, floorL = sea - 64, floorR = sea - 34, under = top + 2 * glow + 2; /* above the cat on the temple's roof, and the village */
    let l = stack(top, floorL, [...says, "frappe"], bubble), beside = false;
    if (!l) { l = stack(top, floorL, says, bubble - CLOUD_GAP); beside = width("anthi") * k + width("frappe") * k + 6 <= M; }
    let r2 = stack(under, floorR, wing, 0);
    if (!last && !(l && r2 && (beside || l.length > 2))) continue;
    /* A window too short for everyone keeps the ones that fit */
    for (let n = says.length; !l && n--;) l = stack(top, floorL, says.slice(0, n), 0);
    for (let n = wing.length; !r2 && n--;) r2 = stack(under, floorR, wing.slice(0, n), 0);
    const at = { elia: .36, anthi: beside ? 0 : .6, frappe: beside ? 1 : .34, feta: .12, psari: .7, lemoni: .1 };
    const place = (q, a, b) => ({ ...q, x: a + half(q.n) + Math.max(0, b - a - 2 * half(q.n)) * at[q.n] });
    if (beside && l[1]) l.push({ n: "frappe", y: l[1].y + 2 });
    return { z, l: l.map(q => place(q, 0, M)), r: r2.map(q => place(q, right - M, right)), moon: { x: Math.round(right - glow - 2 - Math.max(0, M - 2 * glow - 4) * .12), y: top + glow, r, glow } };
  }
}

/* Each friend's own cloud: width, rows under the seat, then its puffs as [x, y, r] from the
   middle of the seat. Two layers, so the friend sits in it: the cloud behind, and a row of
   small puffs in front of the feet. */
const CLOUDS = {
  elia: [34, 7, [[-11, 1, 5], [-5, -2, 5.5], [4, 0, 5], [10, -2, 5], [14, 2, 3]]],
  anthi: [22, 5, [[-7, 0, 4], [0, 0, 4.5], [7, -2, 4]]],
  feta: [27, 6, [[-9, -2, 4.6], [-2, 0, 5], [6, -1, 5], [10, 1, 3.4]]],
  psari: [37, 8, [[-14, 2, 4.4], [-8, -1, 6], [2, 1, 6], [10, -3, 6], [15, 2, 3.6]]],
  lemoni: [30, 7, [[-10, -1, 5], [-3, 1, 5.5], [5, 0, 5], [11, -2, 4]]]
};
function cloudSVG([w, low, puffs], front) {
  const up = front ? 3 : 9, h = up + low, half = w / 2, base = low - 3.2;
  /* The flat belly every cloud shares, and scallops for the front layer */
  const round = front ? Array.from({ length: Math.round(w * .74 / 5) }, (_, i, n = Math.round(w * .74 / 5)) => [(i - (n - 1) / 2) * 5, 1.2 + (i % 2) * .8, 3.1]) : [...puffs, [-half + 3.2, base, 3.2], [half - 3.2, base, 3.2]];
  const body = (x, y) => { const X = x + .5 - half, Y = y + .5 - up; return y >= 0 && y < h && (round.some(([a, b, r]) => (X - a) ** 2 + (Y - b) ** 2 <= r * r) && Y < low - (front ? 1.5 : 0) || Y > (front ? 1 : base - 2) && Y < low - (front ? 1.5 : 0) && Math.abs(X) < half - (front ? half * .3 : Y > low - 1 ? 4 : 2.4)); };
  let art = "";
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!body(x, y)) continue;
    const rim = !front && (!body(x - 1, y) || !body(x + 1, y) || !body(x, y + 1) || !body(x, y - 1)), Y = y - up;
    art += `<rect x="${x}" y="${y}" width="1" height="1" style="fill:var(--cloud-${rim ? "d" : !body(x, y - 1) || !body(x, y - 2) || !body(x - 1, y - 1) ? "a" : Y >= low - 3 ? "c" : "b"})"/>`;
  }
  return `<div class="aeg-cloud ${front ? "front" : ""}" style="--w:${w};--h:${h};--up:${up}"><svg aria-hidden="true" shape-rendering="crispEdges" viewBox="0 0 ${w} ${h}">${art}</svg></div>`;
}

/* Puts the friends on their seats, each with its cloud, and hides the ones without a seat. */
function seatCats(seats) {
  const box = document.getElementById("friends");
  if (!box) return;
  if (seats) box.style.setProperty("--z", seats.z);
  for (const side of ["l", "r"]) {
    const rail = box.querySelector(".friend-rail." + side), at = rail.getBoundingClientRect();
    rail.querySelectorAll(".friend-spot").forEach(e => {
      const bob = e.firstElementChild, n = bob.dataset.cast, q = seats && seats[side].find(q => q.n === n), c = CLOUDS[n];
      e.style.display = q ? "" : "none";
      if (!q) return;
      if (c && !bob.querySelector(".aeg-cloud")) { bob.insertAdjacentHTML("afterbegin", cloudSVG(c)); bob.querySelector(".friend").insertAdjacentHTML("afterend", cloudSVG(c, true)); }
      e.style.left = q.x * 4 - at.left + "px";
      e.style.top = q.y * 4 - at.top + "px";
    });
  }
}

WORLDS.aegean = {
  name: "Cats of the Aegean", icon: "elia", start: "night", file: "kafeneio.exe", win: "mati", walker: "walk-calico",
  line: "A whitewashed village above the sea. Officially, people live here too.",
  tip: "Click any empty spot to toss a fish, and see who comes running.",
  count: n => `fish tossed: ${n}`,
  small: ["olive", "mati", "bougain"],
  spots: [[0, "l", 12, 50], [1, "l", 40, 50], [6, "l", 66, 50], [3, "r", 12, 50], [4, "r", 38, 50], [5, "r", 64, 50]], /* cloudSeats moves them */
  dress: perchCats,
  cast: [
    ["elia", "Eliá", "Won the olive wreath. Won't say for what.", [{ go: "hop", bits: bitUp(["olive"], 5, 3) }, { go: "spin", bits: bitRing(["olive", "leaf2"], 8, 62) }]],
    ["anthi", "Anthí", "Picked one flower. Kept it forever.", [{ says: "Hi Annie", go: "squish", bits: bitRing(["bougain"], 6, 62) }, { says: "Hi Annie", go: "hop", bits: bitUp(["heart"], 5) }]],
    ["pithari", "Pithári", "If it fits, he sits. Since 480 BC.", [{ go: "pot", run: el => potPop(el, [bitSay("mrrp")]) }, { go: "pot", run: el => potPop(el, bitUp(["sardine"], 4, 3)) }]],
    ["feta", "Féta", "Wears a máti. Has never had bad luck.", [{ go: "glow", bits: bitRing(["mati"], 6, 64, 2) }, { go: "tilt", bits: [bitSay("mew"), ...bitUp(["star"], 4)] }]],
    ["psari", "Psári", "This is her fish. Get your own fish.", [{ go: "hop", bits: bitUp(["sardine"], 4, 3) }, { go: "tilt", bits: [bitSay("mmf!")] }]],
    ["lemoni", "Lemóni", "Balancing it since Tuesday.", [{ go: "tilt", bits: [bitSay("steady...")] }, { go: "hop", bits: bitRing(["lemon"], 7, 62, 2) }]],
    ["frappe", "Frappé", "Iced, foamy, and ready by noon.", [{ go: "buzz", bits: bitUp(["bubble"], 6, 3) }, { go: "hop", bits: bitRing(["heart", "bubble"], 8, 60) }]]
  ],
  hue: ["#3F86D6", "#E04A92", "#FFD95A", "#9BAA4E", "#D9804F"],
  paint(s) {
    const { W, H, M, bx, day, mix, rnd, R, disc, glow, lift } = s, sea = H - 20, roofs = s.roofs = [];
    const sky = s.pal.paper2, C = day ? { far: "#B4D3EA", mid: "#94BCDD", rock: "#C9A98A", rock2: "#AD8B6E", wall: "#FFFFFF", shade: "#D5E3F0", dome: "#2B6FC4", dome2: "#5C9BE4", win: "#2B6FC4", hill: "#A9B56A", hill2: "#8C9A50", col: "#F6EBD6", col2: "#D9C6A4", hole: "#A98F70", sand: "#EBD6AC", leaf: "#8C9C58", leaf2: "#AEBB7C", trunk: "#7E6248" }
      : { far: "#33467F", mid: "#273868", rock: "#4B4468", rock2: "#393354", wall: "#A9B8DE", shade: "#7484B4", dome: "#2F62B8", dome2: "#5487D8", win: "#FFD27A", hill: "#34506A", hill2: "#28405A", col: "#FFE3AE", col2: "#D9A968", hole: "#8A5A3C", sand: "#57557A", leaf: "#446858", leaf2: "#5E8468", trunk: "#3E3550" };
    s.C = C; s.sea = sea;
    const seats = M < 20 ? null : cloudSeats(s);
    seatCats(seats);
    /* Sun or moon */
    if (seats) { const { x, y, r, glow: g } = seats.moon, k = r / 8; glow(bx, day ? "#FFF3C4" : mix(sky, "#FFF1CC", .4), x, y, g); disc(bx, day ? "#FFE07A" : "#FFF1CC", x, y, r); if (!day) { disc(bx, mix("#FFF1CC", sky, .2), x - 3 * k, y - k, 2 * k | 0); disc(bx, mix("#FFF1CC", sky, .2), x + 3 * k, y + 3 * k, 1); } }
    /* Two island ridges, low behind the page and higher in the margins */
    const ridge = (col, base, amp, k, up) => { for (let x = 0; x < W; x++) { const h = base + amp * (Math.sin(x / 31 + k) * .6 + Math.sin(x / 13 + k * 2) * .3 + Math.sin(x / 4.3 + k) * .12) + up * (M ? lift(x) : 0); R(bx, col, x, sea - h, 1, h + 1); } };
    ridge(C.far, 15, 11, 1, 24); ridge(C.mid, 7, 7, 4, 9);
    if (day) for (let x = 0; x < W; x += 1) if (rnd(x) > .93) R(bx, mix(C.mid, "#FFFFFF", .55), x, sea - 2 - rnd(x + 7) * 4, 1 + (x & 1), 1);
    /* Sea */
    for (let y = sea; y < H; y++) R(bx, day ? mix("#7CCBEA", "#2F86CC", (y - sea) / 20) : mix("#2C5796", "#142B5E", (y - sea) / 20), 0, y, W, 1);
    if (!seats) return;
    /* Left: the rock with its temple, and an olive tree on the beach */
    const top = sea - 34, L = Math.min(M, 64), cx = Math.round(L * .44);
    for (let y = top; y < sea + 5; y++) { const w = 17 + (y - top) * .16 + rnd(y) * 2.4 + (y > top + 8 ? 3 : 0); R(bx, C.rock, 0, y, Math.min(L - 1, cx + w), 1); if (y % 3 === 0) R(bx, C.rock2, rnd(y + 5) * (cx + 8), y, 4 + rnd(y) * 7, 1); }
    for (let x = 0; x < cx + 19; x++) if (rnd(x + 200) > .35) R(bx, C.hill, x, top - (rnd(x) > .6 ? 1 : 0), 1, 2);
    const tx = cx - 14, ty = top - 1;
    R(bx, C.col2, tx - 2, ty - 1, 33, 2); R(bx, C.col, tx - 1, ty - 3, 31, 2); R(bx, C.hole, tx + 1, ty - 14, 27, 11);
    for (let i = 0; i < 7; i++) { R(bx, C.col, tx + 1 + i * 4, ty - 14, 2, 11); R(bx, C.col2, tx + 2 + i * 4, ty - 13, 1, 10); }
    R(bx, C.col, tx - 1, ty - 17, 31, 3); R(bx, C.col2, tx - 1, ty - 15, 31, 1);
    for (let i = 0; i < 5; i++) R(bx, i ? C.col : C.col2, tx + i * 3 - 1, ty - 18 - i, 31 - i * 6, 1);
    roofs.push([tx + 5, ty - 19, "#D9804F", 0], [tx + 22, ty - 4, "#45445C", 1]);
    for (let y = sea + 1; y < H; y++) R(bx, C.sand, 0, y, L * .95 - (y - sea) * .5 + Math.sin(y) * 1.5, 1);
    const ox = Math.round(L * .72), oy = sea + 6;
    for (let i = 0; i < 15; i++) R(bx, C.trunk, ox + Math.round(Math.sin(i / 2.4) * 1.3), oy - i, i < 3 ? 5 : 3, 1);
    [[0, -19, 6], [-7, -16, 5], [8, -16, 5], [2, -23, 4]].forEach(([a, b, r]) => disc(bx, C.leaf, ox + a, oy + b, r));
    for (let i = 0; i < 46; i++) R(bx, i % 5 ? C.leaf2 : day ? "#4C4A3A" : "#1E2C40", ox - 11 + rnd(i) * 24, oy - 25 + rnd(i + 60) * 12, i % 5 ? 2 : 1, 1);
    roofs.push([ox - 13, oy + 4, "#F4F1EA", 0]);
    /* Right: the village, stacked up its cliff */
    const w0 = W - Math.min(M, 84), n = W - w0, land = x => 6 + Math.max(0, x - w0) / n * 32;
    for (let x = w0; x < W; x++) { const h = land(x) + rnd(x) * 2; R(bx, C.rock, x, sea + 6 - h, 1, h); if (x % 4 === 0) R(bx, C.rock2, x, sea + 6 - rnd(x) * h, 2, 3); }
    const house = (x, y, w, h, kind, i) => {
      R(bx, C.wall, x, y - h, w, h); R(bx, C.shade, x + w - 2, y - h, 2, h); R(bx, C.shade, x, y - h, w, 1);
      if (kind === 1) { const r = (w >> 1) - 1, c = x + (w >> 1); for (let j = 0; j <= r; j++) { const q = Math.round(Math.sqrt(r * r - j * j)); R(bx, C.dome, c - q, y - h - 1 - j, 2 * q + 1, 1); if (j > 1 && j < r) R(bx, C.dome2, c - q + 1, y - h - 1 - j, 2, 1); } R(bx, C.wall, c, y - h - r - 4, 1, 3); }
      else if (i % 2) roofs.push([x + 2, y - h - 1, ["#D9804F", "#45445C", "#F4F1EA", "#8A93AD"][(i >> 1) % 4], i % 4 === 1]);
      R(bx, C.win, x + 2, y - h + 3, 2, 2); if (w > 9) R(bx, C.win, x + 6, y - h + 3, 2, 2);
      R(bx, day ? C.dome : "#1F4F96", x + (w > 9 ? 4 : 5), y - 4, 2, 4);
      if (i % 3 === 0) for (let j = 0; j < 9; j++) R(bx, j % 3 ? "#E04A92" : C.leaf, x + rnd(i * 9 + j) * 4, y - h + 1 + rnd(j + i) * 5, 1, 1);
    };
    let i = 0;
    for (const [dy, off] of [[0, 0], [-9, 5], [-19, 1]].reverse()) for (let x = w0 + 3 + off + (dy ? n * -dy / 36 : 0); x < W - 4; x += 12) { const y = Math.round(sea + 5 + dy - (x - w0) / n * 13); house(Math.round(x), y, i % 3 === 1 ? 11 : 10, 8 + i % 3, i % 4 === 1 ? 1 : 0, i); i++; }
    /* A windmill at the foot of the village; its sails turn in frame() */
    const mx = Math.round(w0 - 1), my = sea + 7; s.mill = [mx + 3, my - 17];
    R(bx, C.sand, mx - 8, my - 1, 24, 4); for (let j = 0; j < 14; j++) { const w = 9 - (j >> 2); R(bx, C.wall, mx + 3 - (w >> 1), my - j, w, 1); R(bx, C.shade, mx + 3 + (w >> 1) - 1, my - j, 2, 1); }
    for (let j = 0; j < 5; j++) R(bx, day ? "#B08A58" : "#5C4A5E", mx - 1 + j, my - 14 - j, 9 - 2 * j, 1); R(bx, C.win, mx + 3, my - 9, 1, 2);
  },
  frame(s, t) {
    const { W, H, M, cx, day, mix, rnd, R, side, C, sea, pal } = s;
    if (!day) for (let i = 0; i < 90; i++) { const x = rnd(i) * W, y = rnd(i + 300) * H * .62; if (Math.sin(t * 1.3 + i * 2) > -.4) R(cx, mix(pal.paper, "#FFF6DC", side(x) ? .8 : .28), x, y); }
    /* Glints on the water */
    const land = M >= 20;
    for (let i = 0; i < 80; i++) { const x = (land ? Math.min(M, 64) : 0) + rnd(i) * (land ? W - Math.min(M, 64) - Math.min(M, 84) - 8 : W), y = sea + 1 + rnd(i + 50) * 18; if (Math.sin(t * 2 + i * 1.7) > .15) R(cx, day ? mix("#5CB4E0", "#FFFFFF", .55) : mix("#2C5796", "#CFE0FF", .45), x + Math.sin(t + i) * 2, y, 2 + i % 3, 1); }
    /* A small sailing boat with a cat in the bow, kept between the shores */
    const a = land ? Math.min(M, 64) + 4 : 4, b = land ? W - Math.min(M, 84) - 34 : W - 26, u = t * 3 % (2 * (b - a)), back = u > b - a, x = a + (back ? 2 * (b - a) - u : u), y = sea + 6 + Math.round(Math.sin(t * 1.5) * .8), f = (dx, w) => back ? x + 22 - dx - w : x + dx;
    R(cx, "#2B6FC4", f(0, 22), y, 22, 1); R(cx, "#FFFFFF", f(1, 20), y + 1, 20, 2); R(cx, "#D94F4F", f(3, 16), y + 3, 16, 1);
    R(cx, "#7E6248", f(9, 1), y - 15, 1, 15);
    for (let j = 0; j < 12; j++) { R(cx, "#FFFFFF", f(8 - (j * .6 | 0), (j * .6 | 0) + 1), y - 14 + j, (j * .6 | 0) + 1, 1); R(cx, j % 4 < 2 ? "#3F86D6" : "#FFFFFF", f(11, (j * .45 | 0) + 1), y - 13 + j, (j * .45 | 0) + 1, 1); }
    const cat = (x, y, c, away, k) => {
      if (!day && c === "#45445C") c = "#6C6A92";
      const tail = Math.sin(t * 1.8 + k * 2) > 0 ? 1 : 0;
      R(cx, c, x, y - 3, 4, 3); R(cx, c, x + (away ? 0 : 1), y - 6, 4, 3); R(cx, c, x + (away ? 0 : 1), y - 7); R(cx, c, x + (away ? 3 : 4), y - 7);
      R(cx, c, x + (away ? 4 : -1), y - 1 - tail, 1, 1 + tail); R(cx, c, x + (away ? 5 : -2), y - 2 - tail);
      if (!away && Math.sin(t * .9 + k * 3) > -.95) { const e = ["#45445C", "#6C6A92", "#2A2846"].includes(c) ? "#FFD95A" : "#1A1440"; R(cx, e, x + 2, y - 5); R(cx, e, x + 4, y - 5); }
    };
    cat(f(15, 5), y, "#D9804F", back, 3);
    if (land) s.roofs.forEach(([x, y, c, away], k) => cat(x, y, c, away, k));
    /* The wanderers: each walks its stretch of the beach under the temple, sits a while, and walks back */
    const walker = (x, y, c, back, k) => {
      const f = (dx, w) => back ? x + 9 - dx - w : x + dx, st = Math.floor(t * 5 + k) % 2, e = ["#45445C", "#6C6A92", "#2A2846"].includes(c) ? "#FFD95A" : "#1A1440";
      R(cx, c, f(1, 5), y - 4, 5, 2); R(cx, c, f(5, 4), y - 6, 4, 3); R(cx, c, f(5, 1), y - 7); R(cx, c, f(8, 1), y - 7); R(cx, e, f(7, 1), y - 5);
      R(cx, c, f(0, 1), y - 6 - st, 1, 3 + st); [st, 3 - st, 4 + st].forEach(d => R(cx, c, f(1 + d, 1), y - 2, 1, 2));
    };
    const beach = (Math.min(M, 64) * .95 - 10) / W, all = land ? [[0, beach, 0, "#D9804F"], [0, beach + 3 / W, 4, "#45445C"], [0, beach + 5 / W, 8, "#8A93AD"]] : [];
    all.forEach(([a, b, up, c], k) => {
      if (!day && c === "#45445C") c = "#2A2846";
      const x0 = a * W + 1, span = (b - a) * W - 12, go = span / 5, rest = 5 + k, u = (t + k * 13.7) % (2 * (go + rest)), back = u > go + rest, v = back ? u - go - rest : u, p = Math.min(1, v / go), x = Math.round(x0 + (back ? 1 - p : p) * span);
      if (p < 1) walker(x, H - 1 - up, c, back, k); else cat(x + 2, H - 1 - up, c, back, k + 5);
    });
    /* Windmill sails */
    if (land && s.mill) for (let k = 0; k < 6; k++) { const g = t * .5 + k * Math.PI / 3, [mx, my] = s.mill; for (let r = 1; r < 9; r++) { R(cx, r > 3 ? (day ? "#FFFFFF" : "#C4D0EE") : "#7E6248", mx + Math.cos(g) * r, my + Math.sin(g) * r); if (r > 4) R(cx, C.shade, mx + Math.cos(g + .16) * r, my + Math.sin(g + .16) * r); } }
    /* A dolphin leaps now and then */
    const d = t % 11, p = d / 1.8;
    if (p < 1) { const k = Math.floor(t / 11), dx = W * (.35 + rnd(k) * .25) + p * 26, dy = sea + 8 - Math.sin(p * Math.PI) * 15, up = p < .5 ? -1 : 1, c = day ? "#4E7FA8" : "#86A6D0"; [[0, 0, 3], [-3, -up, 4], [-6, -2 * up, 3], [-8, -3 * up, 2]].forEach(([i, j, w]) => { R(cx, c, dx + i, dy + (up < 0 ? j : j), w, 2); }); R(cx, c, dx - 2, dy - 2, 2, 1); R(cx, "#FFFFFF", dx - 1, dy + 2, 3, 1); }
    /* Gulls by day, and petals from the bougainvillea always */
    if (day) for (let k = 0; k < 6; k++) { const gx = (rnd(k + 5) * W + t * (4 + k)) % (W + 20) - 10, gy = 26 + rnd(k + 9) * H * .35 + Math.sin(t + k) * 3, f = Math.floor(t * 4 + k) % 2, g = side(gx) ? "#6E93B8" : mix(pal.paper, "#6E93B8", .35); R(cx, g, gx, gy - f, 2); R(cx, g, gx + 2, gy + 1 - f); R(cx, g, gx + 3, gy - f, 2); }
    if (land) for (let k = 0; k < 14; k++) { const px = W - M + rnd(k + 20) * M + Math.sin(t * .8 + k) * 4, py = (rnd(k + 70) * H + t * (3 + k % 4)) % sea; R(cx, k % 3 ? "#E04A92" : "#FF8FC0", px, py, 1 + k % 2, 1); }
  },
  empty: catFeast
};

Object.assign(WORLD_SPRITES, {
  mati: { m: 1, px: ["..KKK", ".KHHH", "KHHHH", "KHHWW", "KHWWB", "KHWBN", "KHWBN", "KHWWB", "KHHWW", "KHHHH", ".KHHH", "..KKK"] },
  olive: { px: ["......q..", "...KKqqq.", "..KjjKqqq", ".KjYjjK..", ".KjjjjqK.", ".KjjjqqK.", "..KjqqK..", "...KKK..."] },
  leaf2: { px: ["..q", ".jq", "jjq", "jq."] },
  bougain: { m: 2, px: ["...KK", "..KZZ", ".KKZP", "KZZKZ", "KZPZY", "KZZKZ", ".KKZP", "..KZZ", "...KK"] },
  sardine: { px: ["...KKKKK...K", "..KBBBBBKKKB", ".KBNBBcBBBBB", "KBBBBcBBBBBB", ".KsssssKKKsB", "..KKKKK...KK"] },
  lemon: { px: ["....qj.", ".KKKK..", "KYyyyKK", "KyyyyyK", ".KKKKK."] },
  elia: artSprite(artPut(catSit("grey"), ["...qj..jq...", "..jqjqqjqj..", "..qjqGGqjq.."], 0, 1)),
  anthi: artSprite(artPut(catSit("cream", 2), ["..KKK..", ".KZZZK.", "KZZPZZK", "KZPyPZK", "KZZPZZK", ".KZZZK.", "..KKK.."], 6, 0)),
  feta: artSprite(artPut(catSit("white", 2), ["..KKK..", ".KHHHK.", "KHWWWHK", "KHWNWHK", "KHWWWHK", ".KHHHK.", "..KKK.."], 0, 0)),
  psari: artSprite(artPut(artPut(artNew(25, 17), FRIENDS.cat.px, 9, 0, catInk("calico")), ["..KKKKK...K", ".KBBBBBKKBK", "KBNBBcBBBBK", "KBBBBcBBBBK", ".KssssKKKBK", "..KKKKK..K."], 0, 11)),
  lemoni: artSprite(artPut(catSit("tux", 4), ["......qjj.", ".....bqj..", "..KKKKKK..", ".KYYyyyyK.", "KyYyyyyyGK", ".KyyyyGGK.", "..KKKKKK.."], 1, 0)),
  pithari: potCat(),
  frappe: artSprite(bigEyes(artPut(artNew(14, 18), mirror(["......R", "......W", "......R", "..KKKKW", ".KSSSSR", ".KSSSSS", ".KKKKKK", ".KASASA", ".KAAAAA", ".Kaaaaa", ".Kaaaaa", ".Kaaaaa", ".KaPPaN", ".Kaaaaa", "..Kbaba", "..Kbbbb", "..Kbbbb", "..KKKKK"]), 0, 0), WORLD_INK.a, [3, 9], 9))
});
for (const c in CAT_COATS) {
  const ink = catInk(c), legs = FRIENDS.kitten.legs, put = (n, i) => artPut(artNew(FRIENDS[n].px[0].length, FRIENDS[n].px.length), FRIENDS[n].px, 0, 0, i || ink);
  WORLD_SPRITES["sit-" + c] = artSprite(catSit(c));
  WORLD_SPRITES["nap-" + c] = artSprite(put("catNap"));
  WORLD_SPRITES["walk-" + c] = artSprite(put("kitten"), artPut(artNew(17, legs.length), legs, 0, 0, { ...ink, at: (k, x) => ink.at(k, x, 9) }));
}
