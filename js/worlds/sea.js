/* Sunken Arcade: an arcade under the sea. See js/worlds/engine.js for the fields. */

/* Watts's lamp goes out: the page darkens around the mouse for 6 seconds. */
function seaLights() {
  document.querySelectorAll(".world-dark").forEach(d => d.remove());
  const d = worldThing("world-dark", "", 6000);
  const move = e => { if (!d.isConnected) return removeEventListener("mousemove", move); d.style.setProperty("--mx", e.clientX + "px"); d.style.setProperty("--my", e.clientY + "px"); };
  addEventListener("mousemove", move);
}

/* Turbo the turtle's lap around the window. A copy of him swims, so the text
   under it stays put, and he comes back to wherever his place is by then.
   how: "" leaves bubbles, "family" brings three hatchlings along, and "turbo"
   is two quicker laps as a spinning shell. A press on the way is a barrel roll. */
function turtleSwim(el, how) {
  if (worldQuiet()) { worldBits(bitUp(["heart"], 5, 3), el); return 0; }
  const turbo = how === "turbo", ms = turbo ? 19600 : 36800, lag = 1470, kids = how === "family" ? 3 : 0;
  const sea = worldThing("sea-swim", `<div class="swimmer">${worldSVG("turtle")}${worldSVG("turtlekick")}</div>` + `<div class="swimmer hatchling">${worldSVG("hatchling")}</div>`.repeat(kids));
  const crew = [...sea.children], face = crew.map(() => 1), lead = crew[0], art = el.querySelector(".friend");
  sea.style.setProperty("--z", getComputedStyle(art).getPropertyValue("--z"));
  const home = () => { const r = art.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const w = document.documentElement.clientWidth, h = innerHeight, rx = w / 2 - Math.min(90, w * .16), ry = h / 2 - 95, cy = h / 2 + 25;
  const [x0, y0] = home(), a0 = Math.atan2((y0 - cy) / ry, (x0 - w / 2) / rx), way = Math.cos(a0) > 0 ? -1 : 1;   /* he sets off upward */
  const at = t => {
    const a = a0 + way * t * 6.2832 * (turbo ? 2 : 1), e = Math.max(0, Math.min(1, t / .14, (1 - t) / .14)), k = e * e * (3 - 2 * e), [hx, hy] = home();
    return [hx + (w / 2 + Math.cos(a) * rx - hx) * k, hy + (cy + Math.sin(a) * ry + Math.sin(t * 44) * 7 - hy) * k];
  };
  const drop = (name, x, y) => {
    const b = document.createElement("div");
    b.className = "swim-trail";
    b.style.cssText = `left:${x}px;top:${y}px`;
    b.innerHTML = worldSVG(name);
    sea.append(b);
    setTimeout(() => b.remove(), 1300);
  };
  const start = performance.now();
  let roll = -1e4, dropped = 0;
  lead.addEventListener("click", e => {
    e.stopPropagation();
    if (performance.now() - roll < 800) return;
    roll = performance.now();
    const r = lead.getBoundingClientRect();
    [-26, 0, 26].forEach(d => drop("heart", r.left + r.width / 2 + d, r.top - Math.abs(d) / 3));
  });
  el.classList.add("swim-away");
  const step = () => {
    const now = performance.now(), past = now - start;
    if (!sea.isConnected || !el.isConnected || past > ms + kids * lag) { el.classList.remove("swim-away"); sea.remove(); return; }
    crew.forEach((c, i) => {
      const t = (past - i * lag) / ms;
      c.style.visibility = t < 0 || t >= 1 ? "hidden" : "";
      if (t < 0 || t >= 1) { if (!i && t >= 1) el.classList.remove("swim-away"); return; }
      const [x, y] = at(t), [px, py] = at(t - .004), dx = x - px, dy = y - py;
      if (Math.abs(dx) > .4) face[i] = dx > 0 ? -1 : 1;   /* the sprites look left */
      const lean = Math.max(-50, Math.min(50, Math.atan2(dy, Math.abs(dx) + .01) * 57.3)) * Math.min(1, t / .05, (1 - t) / .05);
      const turn = turbo ? past * .26 : i ? 0 : Math.max(0, 1 - (now - roll) / 700) * 360;
      c.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scaleX(${face[i]}) rotate(${turn - lean}deg)`;
      c.classList.toggle("kick", Math.floor((past + i * 300) / 600) % 2 === 1);
      if (!i && now - dropped > (turbo ? 300 : 1000)) { dropped = now; drop(turbo ? "star" : "bubble", x, y); }
    });
    requestAnimationFrame(step);
  };
  step();
  return ms + kids * lag;
}

/* Dither the seahorse's coats: name, body, shade, belly, fins. Every press puts
   on the next one, and all the Dithers on the page wear it for the visit. */
const HORSE_COATS = [
  ["coral", "#FF8F7A", "#D95F5F", "#FFE0C2", "#FFC94D"], ["lemon", "#FFD65C", "#DFA032", "#FFF6D6", "#FF9F4A"],
  ["mint", "#7FE0B0", "#3FA67F", "#E4FBE9", "#5FC8E8"], ["sky", "#7DBDF7", "#4A7FD0", "#E0F3FF", "#CDBBFF"],
  ["grape", "#B79AF5", "#7D5CC9", "#EFE4FF", "#FF9CCB"], ["bubblegum", "#FF9CCB", "#D9609F", "#FFE6F1", "#8FE3E8"],
  ["rainbow", "#FF8FB8", "#8C6BEA", "#FFE58A", "#55D6C2"]];
const horseWear = (el, coat) => ["a", "b", "c", "d"].forEach((k, i) => el.style.setProperty("--horse-" + k, coat[i + 1]));
let horseCoat = 0;
function horseChange(el, extra) {
  const coat = HORSE_COATS[horseCoat = (horseCoat + 1) % HORSE_COATS.length];
  /* The new color pours down him from the crown to the tail. */
  if (!worldQuiet()) el.querySelectorAll(".friend rect").forEach(r => r.style.transition = `fill .15s ${(r.getAttribute("y") * .035).toFixed(2)}s`);
  el.getBoundingClientRect();
  horseWear(document.documentElement, coat);
  worldBits([['"' + coat[0] + "!", 0, -104, .1], ...(extra || [])], el);
}
/* Seahorse fathers carry the babies: five pop out of his pouch, each in its own coat. */
function horseFoals(el) {
  horseChange(el);
  const d = worldBits(bitRing(["foal"], 5, 84, 3), el);
  [...d.children].forEach((b, i) => horseWear(b, HORSE_COATS[(horseCoat + i + 1) % HORSE_COATS.length]));
}

WORLDS.sea = {
  name: "Sunken Arcade", icon: "jelly", start: "night", file: "reef.exe", win: "shell", walker: "crab", flip: true,
  line: "An arcade that slid into the ocean in 1989 and never stopped running. Kelp in the aisles, bubbles in the coin slots.",
  tip: "Try clicking any empty water. Then find the anglerfish.",
  count: n => `bubbles blown: ${n}`,
  small: ["bubble", "shell", "pearl"],
  /* The space above the turtle is for his greeting. */
  spots: [[0, "l", 11, 50], ["s0", "l", 23, 26], [1, "l", 34, 60], [8, "l", 54, 40], ["s1", "l", 66, 80], [2, "l", 76, 46], ["s2", "l", 89, 74],
    [3, "r", 11, 50], ["s1", "r", 21, 74], [4, "r", 31, 44], [9, "r", 54, 52], ["s2", "r", 63, 22], [5, "r", 71, 56], [7, "r", 87, 42]],
  cast: [
    ["octopus", "Octavia", "Player 1 through Player 8.", [{ go: "tilt", bits: [bitSay("8-wide!"), ...bitRing(["heart"], 8, 62)] }, { go: "vanish", bits: bitRing(["ink"], 7, 34, 5) }]],
    ["jelly", "Wobble", "Goes wherever the current goes.", [{ go: "squish", bits: bitUp(["bubble", "pearl"], 5) }, { go: "loop", bits: [bitSay("wheee")] }]],
    ["puffer", "Sir Puffs", "Easily startled. Sorry in advance.", [{ go: "puff", bits: [bitSay("!!!")] }, { go: "puff", bits: [bitSay("again?!"), ...bitRing(["bubble"], 8, 76)] }]],
    ["crab", "Floppy", "Hermit crab. Lives in 1.44 MB. Also patrols the window.", [{ go: "hide", bits: [bitSay("saving...", .3)] }, { go: "hop", bits: [bitSay("disk full"), ...bitUp(["shell"], 3)] }]],
    ["axolotl", "Lottie", "Always this happy.", [{ go: "hop", bits: bitUp(["heart"], 5) }, { go: "tilt", bits: [bitSay("blub"), ["fish", 50, -30, .3, 3]] }]],
    ["angler", "Watts", "Keeper of the only lamp. Click, then move your mouse.", [{ go: "buzz", bits: [bitSay("lights out")], run: seaLights }]],
    ["chest", "Cache", "Always a hit.", [{ go: "squish", bits: [bitSay("cache hit!"), ...bitUp(["coin", "pearl", "coin"], 7, 3)] }]],
    ["moonjelly", "Luna", "Moon jelly. Wobble's best friend, and the reef's night light.", [{ go: "glow", bits: [["\"glow!", 0, -104, .1], ...bitRing(["pearl"], 8, 70)] }, { go: "hop", bits: bitUp(["jellybaby"], 5, 3) }]],
    ["seahorse", "Dither", "Never wears the same color twice in a row.", [{ go: "gallop", run: el => horseChange(el, bitRing(["paint"], 8, 72, 3)) }, { go: "squish", run: horseFoals },
      { go: "vanish", run: el => horseChange(el, [['"can\'t see me', 0, 84, .5]]) }, { go: "loop", run: el => horseChange(el, bitRing(["paint", "star"], 8, 80)) }]],
    ["turtle", "Turbo", "Base clock: slow. Always says hi to Mom before a lap. Press him mid-swim.", [{ says: "Hi Mom", go: "swim", run: el => turtleSwim(el, "") },
      { says: "Hi Mom", go: "swim", run: el => turtleSwim(el, "family") }, { says: "Hi Mom", go: "swim", run: el => turtleSwim(el, "turbo") }]]
  ],
  hue: ["#3FD0C0", "#5E9BFF", "#FF9A7B", "#F2C94C", "#5AA8B8"],
  paint({ W, H, M, bx, pal, hue, day, BAYER, mix, rnd, R, lift, ground }) {
    /* Light from the surface, two layers of sand, and a coral on each side. */
    const ray = mix(pal.paper, day ? "#FFFFFF" : pal.edge, day ? .6 : .13);
    for (let k = 0; k < 7; k++) {
      const x0 = rnd(k) * W * 1.1, w = 5 + rnd(k + 9) * 12;
      for (let y = 0; y < H * .75; y++) for (let i = 0; i < w; i++) {
        const x = Math.floor(x0 + i - y * .35);
        if (BAYER[(y & 3) * 4 + (x & 3)] / 16 > .35 + y / H * .8) R(bx, ray, x, y);
      }
    }
    ground(pal.far, x => 5 + lift(x) * (9 + Math.sin(x * .11) * 4));
    ground(day ? "#F1DFB2" : pal.mid, x => 3 + lift(x) * (3 + Math.sin(x * .19 + 2) * 2));
    if (M > 24) [[M * .75, hue[2]], [W - M * .72, hue[1]]].forEach(([x, col]) => {
      const y = H - 7, c = mix(pal.paper2, col, .6);
      [[0, 14], [-5, 9], [5, 11], [-9, 6], [9, 6]].forEach(([d, h]) => {
        R(bx, c, x + d, y - h, 2, h);
        R(bx, c, x + Math.min(0, d), y - 4, Math.abs(d) + 2, 2);
        R(bx, mix(c, "#FFFFFF", .3), x + d, y - h, 2, 1);
      });
    });
  },
  frame({ W, H, M, cx, pal, hue, day, bits, mix, rnd, R, side }, t) {
    /* Kelp */
    if (M > 14) for (let k = 0; k < 16; k++) {
      const x0 = k % 2 ? W - 3 - rnd(k) * (M - 5) : 3 + rnd(k) * (M - 5), h = 16 + rnd(k + 4) * H * .24, col = k % 3 ? pal.mid : pal.near;
      for (let i = 0; i < h; i++) {
        const x = x0 + Math.sin(i * .13 + t * 1.1 + k) * i / h * 4;
        R(cx, col, x, H - 5 - i, 2);
        if (i % 5 === 2) R(cx, col, x + (i % 10 < 5 ? 2 : -2), H - 6 - i, 2, 2);
      }
    }
    /* The arcade cabinet, its screen blinking */
    if (M > 30) {
      const x = Math.round(M * .32), y = H - 28, e = pal.near;
      R(cx, e, x, y, 16, 26); R(cx, pal.mid, x + 1, y + 1, 14, 24); R(cx, hue[2], x + 2, y + 2, 12, 3); R(cx, "#02090D", x + 2, y + 6, 12, 9);
      R(cx, e, x - 1, y + 16, 18, 3); R(cx, "#EE5D67", x + 4, y + 14, 1, 2); R(cx, "#FFC94D", x + 10, y + 16); R(cx, "#FF9CCB", x + 12, y + 16); R(cx, e, x + 6, y + 21, 4, 3);
      if (Math.floor(t * 1.4) % 2) { R(cx, "#6FF0CF", x + 4, y + 8, 2, 1); R(cx, "#6FF0CF", x + 10, y + 8, 2, 1); R(cx, "#6FF0CF", x + 6, y + 11, 4, 1); }
    }
    /* Bubbles, then a school of fish that shows in the margins */
    const c = mix(pal.paper, day ? "#FFFFFF" : pal.edge, day ? .9 : .55);
    bits.forEach(b => {
      const y = ((b.y - t * (4 + b.s * 7)) % H + H) % H, x = b.x + Math.sin(t + b.i) * 2;
      if (!side(x) && b.i % 3) return;
      if (b.s > .5) { R(cx, c, x + 1, y, 2); R(cx, c, x + 1, y + 3, 2); R(cx, c, x, y + 1, 1, 2); R(cx, c, x + 3, y + 1, 1, 2); } else R(cx, c, x, y, 1);
    });
    for (let k = 0; k < 5; k++) {
      const x = ((t * 7 + k * 6) % (W + 60)) - 30, y = H * .5 + (k * 5 % 11) + Math.sin(t + k) * 2;
      if (side(x)) { R(cx, pal.near, x, y, 4, 2); R(cx, pal.near, x - 2, y - 1, 1, 4); R(cx, pal.near, x - 1, y, 1, 2); }
    }
    /* Far-off jellies, rising a little with every pulse */
    const far = mix(pal.paper, hue[1], day ? .35 : .4), arm = mix(pal.paper, hue[1], day ? .2 : .22);
    if (M > 14) for (let k = 0; k < 4; k++) {
      const x = Math.round((k % 2 ? W - M * (.25 + rnd(k + 20) * .5) : M * (.25 + rnd(k + 20) * .5)) + Math.sin(t * .4 + k * 2) * 3), beat = Math.sin(t * 2 + k * 1.7);
      const y = Math.round((((H * (.2 + k * .23) - t * 2.2 - beat) % (H + 20)) + H + 20) % (H + 20)) - 10, w = beat > 0 ? 3 : 4;
      R(cx, far, x - w + 1, y, 2 * w - 2); R(cx, far, x - w, y + 1, 2 * w, beat > 0 ? 3 : 2);
      for (let i = 0; i < 6; i++) [-2, 0, 2].forEach(d => R(cx, arm, x + d + Math.round(Math.sin(t * 2 + i * .8 + k) * .8), y + 4 + i));
    }
  },
  empty: e => worldSpot(e, bitUp(["bubble"], 5, 3))
};

/* Dither's inks: body, shade, belly and fins. */
Object.assign(WORLD_INK, Object.fromEntries(["a", "b", "c", "d"].map((k, i) => [i + 1, `var(--horse-${k}, ${HORSE_COATS[0][i + 1]})`])));

/* The turtle's two swimming strokes share everything but the flippers. */
const TURTLE_TOP = [
    ".........KKKKKKK......",
    ".......KKlllllllKK....",
    "......KlllPPlPPlleK...",
    ".KKKK.KlllPPPPPlleeK..",
    "KLLLLKlllllPPPllleeK..",
    "KLELLLKlllllPlllleeeK.",
    "KLFLLLKelleelleelleeKK",
    "KLPPLLKAAAAAAAAAAAAAKLK",
    ".KKLLLLKSSSSSSSSSSSKLLK",
    "...KKLLLLKKKKKKKKKKKKK."];

Object.assign(WORLD_SPRITES, {
  turtle: { face: "L", px: [...TURTLE_TOP,
    ".....KKLLLK...KLLK....",
    "......KLLLLK..KLLK....",
    ".......KLLLLK..KK.....",
    "........KKKKK........."] },
  turtlekick: { face: "L", px: [...TURTLE_TOP,
    "......KLLLLLLKKLLLLK..",
    ".......KKKKKKK.KKKK...",
    "......................",
    "......................"] },
  hatchling: { face: "L", px: [
    "....KKKK..",
    ".KKKlPPlK.",
    "KLLKlllleK",
    "KELKeeeeeK",
    "KLPLAAAAAK",
    ".KKLLKKLLK",
    "...KK..KK."] },
  seahorse: { face: "1", fins: "4", px: [
    "......4.4......",
    ".....K4K4K.....",
    "....K11111K....",
    "...K1111111K4..",
    "KKKK1E11112K44.",
    "K1111F11112K4..",
    "KKKK1hh1112K...",
    "...KKK11112K4..",
    ".....K11112K44.",
    "....K331112K444",
    "...K3331112K44.",
    "...K2231112K444",
    "...K3331112K44.",
    "...K2231112K4..",
    "....K331112K...",
    "....K22112K....",
    ".....K3112K....",
    ".KKK..K112K....",
    "K111K.K112K....",
    "K1K1K.K112K....",
    "K1KKKK112K.....",
    ".K111112K......",
    "..KKKKKK......."] },
  foal: { face: "1", px: [
    "..KKK.",
    "KK1E1K",
    "K1111K",
    "KKK11K",
    "..K31K",
    "..K31K",
    "KKK11K",
    "K1K1K.",
    ".KKK.."] },
  paint: { px: [
    "..1..",
    ".111.",
    "13111",
    "11112",
    ".122."] },
  octopus: { m: 1, face: "P", px: [
    "....KKKK",
    "..KKPPPP",
    ".KPMMPPP",
    ".KPMPPPP",
    "KPPPPPPP",
    "KPPPEPPP",
    "KPPPFPPP",
    "KPhhPPPK",
    "KPPPPPPP",
    ".KPPPPPP",
    "KKPPPPPP",
    "KPPKPPPP",
    "KPhKPhKP",
    ".KKKPhKP",
    "...KKK.K"] },
  jelly: { m: 1, drift: 5, face: "U", px: [
    "...KKKK",
    ".KKUUUU",
    "KUUWUUU",
    "KUWUUUU",
    "KUUUUUU",
    "KUUEUUU",
    "KUUFUUU",
    "KUPUUUK",
    "KuUuUuU",
    ".KKKKKK",
    ".U.u.U.",
    ".U..u.U",
    "..U.u.U",
    "..U..u.",
    ".U...u."] },
  moonjelly: { m: 1, drift: 7, face: "C", px: [
    "....KKKKK",
    "..KKCCCCC",
    ".KCWWCCCC",
    "KCWWCPPPC",
    "KCWCCPCPC",
    "KCCCCPPPC",
    "KCCCCCCCC",
    "KCCCECCCC",
    "KCCCFCCCN",
    "KCPPCCCCC",
    "KCCCCCCCC",
    "KBCBCBCBC",
    ".KKKKKKKK",
    "..B.PM.PM",
    "..B.MP.MP",
    "...B.PM.P",
    "...B.MP.M",
    "..B..P.MP",
    "..B...M.P",
    ".......P."] },
  jellybaby: { m: 1, drift: 2, face: "C", px: [
    ".KKK",
    "KCCC",
    "KCEC",
    "KPCC",
    ".KKK",
    ".B.P",
    "..B."] },
  puffer: { m: 1, face: "G", px: [
    "....o..o",
    "...KKKKK",
    ".oKGGGGG",
    "..KGGGGG",
    ".KGGGGGG",
    "KKGGEGGG",
    "OKGGFGGG",
    "OKGPGGGK",
    "KKSSSSSS",
    ".KSSSSSS",
    ".oKSSSSS",
    "..KKSSSS",
    "....KKKK",
    "...o..o."] },
  crab: { face: "S", px: [
    "KKKKKKKKKKK........",
    "KVVsssssVVVK.......",
    "KVVssKssVVVK.KK.KK.",
    "KVVsssssVVVKKSEKSEK",
    "KVVVVVVVVVVKKSFKSFK",
    "KVWWWWWWWWVK.KKKKK.",
    "KVWgggggWWVKKRRRRRK",
    "KVWWWWWWWWVKRPRNRPRK",
    "KVWggggggWVKRRRRRRRK",
    "KVWWWWWWWWVKRRRRRRRK",
    "KKKKKKKKKKKRRRRRRRK.",
    ".KRRKKRRKKRRKKKKKRRK",
    ".KRK.KRK..KRK..KRKRK",
    "..K...K....K....K.K."] },
  axolotl: { m: 1, face: "M", px: [
    "h..KKKKK",
    "hh.KMMMM",
    ".hKMMMMM",
    "hhKMMMMM",
    ".hKMEMMM",
    "hhKMFMMM",
    ".hKPPMMK",
    "h.KMMMMM",
    "...KKMMM",
    "..KMMMMM",
    ".KMMKSSS",
    ".KKKKSSS",
    "..KMMKKK",
    "..KKKK.."] },
  angler: { face: "d", eye: "#FFFFFF", px: [
    "...KKKK..........",
    "..K....K.........",
    ".GG.....K........",
    "GYYG....K..KK....",
    "GYYG..KKKKKccK..K",
    ".GG.KKdddddddKKcK",
    "...KdddddddddddcK",
    "..KddEEddddddddK.",
    "..KddFNdddddKddcK",
    ".KKddddddddKcKdcK",
    ".KWdWdWddddKKdKKK",
    "..KdddddddddK....",
    "...KKKKKKKKK....."] },
  chest: { m: 1, face: "a", px: [
    "..KKKKKK",
    ".KaaaaGa",
    "KaaaaaGa",
    "KaaaaaGa",
    "KKKKKKKG",
    "KbbbbbGG",
    "KaaaaaGN",
    "KaaEaaaG",
    "KaaFaaaa",
    "KaPPaaaK",
    "Kaaaaaaa",
    "KKKKKKKK"] },
  shell: { m: 2, px: [
    "..KKK",
    ".KPhP",
    "KPhPh",
    "KPhPh",
    ".KPhP",
    "..KKh",
    "...KK"] },
  fish: { px: [
    "..KKKK..K",
    ".KOOOOKKO",
    "KONOOOOOO",
    ".KOOOOKKO",
    "..KKKK..K"] },
  ink: { px: [
    ".DDD..",
    "DDDDD.",
    "DDDDDD",
    ".DDDD.",
    "..DD.."] }
});
