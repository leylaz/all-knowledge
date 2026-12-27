/* Cloud Nine Post: the post office above the weather. See js/worlds/engine.js for the fields.
   Its ballet shoes are a cameo for Mili: every click on them spells the name. */

/* A satin ribbon unravels from the friend: a thin strand swoops up from the
   ankles, widens, and carries "Mili" across, then it all winds back in. The
   grid starts at the ankles, 3 CSS pixels to a cell. Each column of the wide
   part is a group, so a wave can run along it. */
function miliRibbon(el) {
  const z = 3, text = nameRows("Mili"), pad = 8, w = text[0].length + 2 * pad, top = -31, out = 1.1, back = 2.7;
  const r = el.getBoundingClientRect(), mid = r.left + r.width / 2, W = document.documentElement.clientWidth;
  const x0 = Math.round(Math.max((8 - mid) / z + 6, Math.min((W - 8 - mid) / z - w, -w / 2)));   /* stays inside the window */
  /* k runs from 0 at the ankles to 1 at the far end: the ribbon comes out in that order and leaves in reverse. */
  const when = k => `class="mili-bit" style="--in:${(k * out).toFixed(2)}s;--out:${(back + (1 - k) * .8).toFixed(2)}s"`;
  const from = [0, 0, 11, -9, x0 - 11, -5, x0, top + 7], cells = new Map();
  for (let i = 0; i <= 90; i++) {
    const t = i / 90, u = 1 - t, at = o => Math.round(u * u * u * from[o] + 3 * u * u * t * from[o + 2] + 3 * u * t * t * from[o + 4] + t * t * t * from[o + 6]);
    const key = at(0) + "," + at(1);
    if (!cells.has(key)) cells.set(key, t);
  }
  const strand = (grow, ink, dx) => [...cells].map(([key, t]) => {
    const [x, y] = key.split(",").map(Number), n = 2 + Math.round(Math.max(0, t - .7) * 12) + grow, h = n >> 1;
    return `<g ${when(t * .45)}>${nameRect(x - h + dx, y - h, dx ? 1 : n, dx ? 1 : n, ink)}</g>`;
  }).join("");
  let cols = "";
  for (let x = 0; x < w; x++) {
    const end = w - 1 - x, tail = end < 6, h = tail ? 14 : Math.min(14, 8 + 2 * x), y0 = tail ? 3 : (14 - h) / 2;   /* the tail hangs a little lower, behind */
    const dot = (y, n, ink) => nameRect(x + x0, y + top, 1, n, ink), notch = end < 3 ? 3 - end : 0;                 /* a V cut into the end */
    let g = dot(y0, h, "var(--sp-line)");
    if (!tail && end > 6) g += dot(y0 + 1, h - 2, "#FFC3DD") + dot(y0 + 1, 1, "#FFFFFF") + dot(y0 + h - 3, 2, "#FF9CCB");
    if (tail && end > 0) g += dot(y0 + 1, 12, "#F27FBC");
    if (notch) g = dot(y0, 7 - notch, "var(--sp-line)") + dot(y0 + 7 + notch, 7 - notch, "var(--sp-line)") +
      (end ? dot(y0 + 1, 5 - notch, "#F27FBC") + dot(y0 + 8 + notch, 5 - notch, "#F27FBC") : "");
    text.forEach((row, y) => { if (row[x - pad] === "X") g += dot(y + 2, 1, "#8E1F5C"); });
    cols += `<g ${when(.45 + x / w * .55)}><g class="mili-wave" style="animation-delay:${(-1.2 + x * .045).toFixed(2)}s">${g}</g></g>`;
  }
  const at = (x0 + w / 2) * z;
  const d = worldBits([["blossom", at - 66, -118, .9, 3], ["blossom", at + 68, -112, 1.1, 3], ["petal", at - 26, -134, 1.2, 3], ["petal", at + 32, -132, 1, 3]], el, 3700);
  d.insertAdjacentHTML("afterbegin", `<svg class="friend mili-ribbon" shape-rendering="crispEdges" viewBox="0 0 1 1" style="--w:1;--h:1;top:${-Math.round(r.height * .25)}px">${strand(2, "var(--sp-line)", 0)}${strand(0, "#FF9CCB", 0)}${cols}</svg>`);
}

/* The letters leap out one after another and land in a row, with extras around them. */
function miliLetters(el, extra) {
  const d = worldBits([["miliM", -46, -86, 0, 5], ["milii", -8, -86, .12, 5], ["milil", 23, -86, .24, 5], ["milii", 54, -86, .36, 5],
    [extra, -84, -40, .3, 3], [extra, 84, -44, .5, 3], ["petal", -66, 30, .6, 3], ["petal", 68, 26, .4, 3]], el, 3200);
  d.classList.add("slow");
  nameFit(d, el, 96, 140);
}

/* The whale's spout: a small fountain out of his blowhole that arcs over and
   falls. It is there only while this runs. The canvas has one cell per sprite pixel, and
   its bottom middle sits on the blowhole. */
function whaleSpout(el) {
  const W = 33, H = 30, g = .34, wet = 16, end = 36, cv = document.createElement("canvas"), c = cv.getContext("2d");
  let drops = [], k = 0;
  cv.className = "whale-spout";
  cv.width = W;
  cv.height = H;
  el.append(cv);
  const step = () => {
    k++;
    drops.forEach(d => { d.x += d.vx; d.y += d.vy; d.vy += g; });
    drops = drops.filter(d => d.y < H + 4);
    /* The pressure builds up, holds, and runs out. */
    const push = Math.min(1, (k + 3) / 8, (wet - k + 4) / 8);
    if (k <= wet) for (let i = 0; i < 3; i++) {
      const s = i - 1;
      drops.push({ x: W / 2, y: H - 1, vx: s * .45 + (Math.random() - .5) * .12, vy: -(2.7 - Math.abs(s) * .35 - Math.random() * .25) * push, ink: ["#9ED8FF", "#FFFFFF", "#9ED8FF"][i] });
    }
  };
  const draw = () => {
    c.clearRect(0, 0, W, H);
    /* Fast drops are streaks, so the jet has no gaps. The dark edge goes under all of them. */
    const each = f => drops.forEach(d => f(Math.floor(d.x), Math.round(d.y), Math.max(1, Math.round(Math.abs(d.vy))), d));
    c.fillStyle = "#3E7FD0";
    each((x, y, n) => c.fillRect(x - 1, y, 3, n + 1));
    each((x, y, n, d) => { c.fillStyle = d.ink; c.fillRect(x, y, 1, n); });
  };
  if (worldQuiet()) {
    while (k < 13) step();
    draw();
    setTimeout(() => cv.remove(), 2200);
    return;
  }
  /* He squishes down first. */
  setTimeout(() => {
    const t = setInterval(() => {
      if (k >= end || !cv.isConnected) { clearInterval(t); cv.remove(); return; }
      step();
      draw();
    }, 55);
  }, 350);
}

/* A falling petal, turning. */
const SAKURA = [[".hh", "hpp", "pp."], ["hhp.", ".ppp"], ["hh.", "pph", ".pp"], [".h", "hp", "pp", "p."]];

WORLDS.sky = {
  name: "Cloud Nine Post", icon: "sheep", start: "day", file: "airmail.exe", win: "letter", walker: "sheep",
  line: "The post office above the weather. Every letter arrives eventually, usually by whale.",
  tip: "Click any empty sky to send a paper plane.",
  count: n => `planes sent: ${n}`,
  small: ["letter", "star", "puff"],
  cast: [
    ["sheep", "Cumulus", "Half sheep, half forecast.", [{ go: "hop", bits: bitRing(["puff"], 6, 58, 3) }, { go: "tilt", bits: [bitSay("baa"), ...bitUp(["star"], 3)] }]],
    ["whale", "Big Air", "Carries the heavy parcels.", [{ go: "squish", run: whaleSpout }, { says: "Hi Annabelle", go: "squish", run: whaleSpout, bits: bitUp(["heart"], 5, 3) }, { go: "loop", bits: [bitSay("wooo")] }, { go: "tilt", bits: bitUp(["bubble", "letter"], 6, 3) }]],
    ["balloon", "Penny", "Afraid of heights. Doing great.", [{ go: "puff", bits: [bitSay("don't look down")] }, { go: "hop", bits: bitUp(["heart"], 4) }]],
    ["bunny", "Mochi", "Moon rabbit on the day shift.", [{ says: "Hi Srish", go: "hop", bits: bitRing(["star"], 6, 60) }, { says: "Hi Srish", go: "spin", bits: bitRing(["heart"], 5, 60) }]],
    ["starkid", "Twink", "Grants small wishes only.", [{ go: "spin", bits: bitRing(["star"], 8, 66) }, { go: "hop", bits: [bitSay("IPC +1")] }]],
    ["grumble", "Grumble", "Is not in the mood.", [{ go: "buzz", bits: [bitSay("hmph"), ["bolt", -26, 60, .1, 4], ["bolt", 26, 60, .3, 4]] }, { go: "squish", bits: [bitSay("ok fine"), ["heart", 46, -40, .5, 2]] }]],
    ["pointe", "Demi and Pointe", "Pink satin, never apart. Somebody signed the ribbon.", [{ go: "tilt", run: miliRibbon }, { go: "hop", run: el => miliLetters(el, "blossom") }]],
    ["cow", "Buttercup", "Jumped over the moon once. Stuck the landing.", [{ go: "over", bits: [["moon", 0, 0, .25, 5], ["star", -62, -20, .4, 2], ["star", 62, -16, .55, 2]] }, { go: "hop", bits: [bitSay("moo"), ["milk", -58, -24, .2, 3], ["heart", 56, -30, .4, 2]] }]]
  ],
  /* Scattered like clouds, on purpose: no two on one line. The space above the whale is for his greeting. */
  spots: [[0, "l", 11, 28], [1, "l", 37, 72], [6, "l", 54, 24], ["s0", "l", 59, 78], [5, "l", 71, 66], ["s2", "l", 78, 18], ["s1", "l", 90, 55],
    [2, "r", 17, 76], [3, "r", 36, 30], ["s2", "r", 46, 84], [7, "r", 57, 70], ["s1", "r", 66, 16], [4, "r", 76, 30], ["s0", "r", 88, 78]],
  hue: ["#F59AB5", "#A98BF0", "#FFAE7A", "#7DBDF2", "#C6A2E2"],
  paint({ W, H, M, bx, pal, day, mix, rnd, R, disc, side, lift }) {
    /* The moon (a low sun by day), then three banks of cloud, low behind the text. */
    const moon = day ? "#FFF1C4" : "#FFE9C8";
    if (M > 24) { disc(bx, mix(pal.paper2, moon, .5), W - M * .5, H - 26, 21); disc(bx, moon, W - M * .5, H - 26, 16); }
    [[pal.far, 15, 0], [pal.mid, 10, 40], [day ? "#FFFFFF" : pal.near, 5, 80]].forEach(([c, h, s], n) => {
      for (let i = 0; i < W / 7; i++) {
        const x = i * 7 + rnd(i + s) * 5, r = 4 + Math.floor(rnd(i + s + 5) * 6);
        if (side(x)) disc(bx, c, x, H - h * lift(x) + 2, r);
        else if (n === 2) disc(bx, mix(pal.paper2, c, .5), x, H + 2, 5);
      }
    });
  },
  frame({ W, H, M, cx, pal, day, bits, mix, rnd, R, disc, side }, t) {
    /* Stars at night, drifting clouds, and by day birds and cherry petals */
    if (!day) bits.forEach(b => { if (Math.sin(t * 1.5 + b.i * 2) > -.4) R(cx, mix(pal.paper, "#FFF3D6", side(b.x) ? .8 : .35), b.x, b.y * .75); });
    const c = day ? "#FFFFFF" : mix(pal.paper2, pal.edge, .35);
    for (let k = 0; k < 6; k++) {
      const x = ((rnd(k) * W + t * (1 + rnd(k + 2) * 2)) % (W + 40)) - 20, y = 26 + rnd(k + 30) * H * .55, cc = side(x) ? c : mix(pal.paper, c, .3);
      disc(cx, cc, x, y, 4); disc(cx, cc, x + 6, y - 2, 5); disc(cx, cc, x + 12, y, 4); R(cx, cc, x - 4, y + 2, 21, 3);
    }
    if (day) for (let k = 0; k < 4; k++) {
      const x = W - ((t * 6 + k * 9 + (k > 1 ? 70 : 0)) % (W + 40)) + 20, y = 40 + k * 4, f = Math.floor(t * 4 + k) % 2;
      if (side(x)) { R(cx, pal.near, x, y - f, 2); R(cx, pal.near, x + 2, y + 1 - f); R(cx, pal.near, x + 3, y - f, 2); }
    }
    /* Sakura season: petals flutter down on the wind, turning as they go. Most
       keep to the margins, and the few behind the text are pale. */
    if (day) for (let i = 0; i < 48; i++) {
      const y = (rnd(i + 230) * (H + 8) + t * (3 + rnd(i + 200) * 4)) % (H + 8) - 4, sway = Math.sin(t * .8 + i) * 4 - t * (1 + rnd(i + 290));
      const at = i % 6 && M > 8, span = at ? M : W, x = ((rnd(i + 260) * span + sway) % span + span) % span + (at && i % 2 ? W - M : 0);
      const near = side(x), ink = near ? "#F58DB8" : mix(pal.paper, "#F58DB8", .3), hi = near ? "#FFC3DD" : mix(pal.paper, "#F58DB8", .18);
      if (y < 20) continue;
      SAKURA[Math.floor(t * 2 + i) % 4].forEach((r, dy) => [...r].forEach((c, dx) => { if (c !== ".") R(cx, c === "h" ? hi : ink, x + dx, y + dy); }));
    }
  },
  /* A paper plane glides off from the click. */
  empty(e) {
    const p = worldThing("world-flyer", worldSVG("plane"), 3500);
    p.style.setProperty("--sx", e.clientX + "px");
    p.style.top = e.clientY - 12 + "px";
  }
};

Object.assign(WORLD_SPRITES, {
  pointe: { m: 1, face: "M", px: [
    ".KK.....",
    "KPPKK...",
    "KPhPPKKK",
    "KPPhPPKh",
    ".KKKPPKh",
    "...KPPKK",
    "..KPPK..",
    ".KKPPKK.",
    "KMMKKMMK",
    "KMSSSSMK",
    "KMSSSSMK",
    "KMMSSMMK",
    "KMMMMMMK",
    "KMEMMEMK",
    "KMFMMFMK",
    "KPMhhMPK",
    ".KMMMMK.",
    ".KWMMPK.",
    ".KPPPPK.",
    "..KKKK.."] },
  /* A calf with cloud wings and a bell. */
  cow: { face: "W", px: [
    "....KK......KK....",
    "...KSSK....KSSK...",
    "...KSSKKKKKKSSK...",
    ".KKKKWWWWWWbbKKKK.",
    "KWWWKWWWWWbbbKbbbK",
    "KWPPWWWWWWbbbbPPbK",
    ".KKKWWEWWWWEWWKKK.",
    "...KWWFWWWWFWWK...",
    "...KPMMMMMMMMPK...",
    "...KMMhMMMMhMMK...",
    "....KMMMhhMMMK....",
    ".BB.KKKKKKKKKK.BB.",
    "BWWBKRRRGGRRRKBWWB",
    "BWWKWWWWGGWWWWKWWB",
    ".BBKWbbWWWWWWWKBB.",
    "...KWbbWMMWWWWK...",
    "...KWWWKKKKWWWK...",
    "...KxxxK..KxxxK...",
    "...KKKKK..KKKKK..."] },
  moon: { px: [
    "...GGG..",
    ".GGYY...",
    ".GYY....",
    "GGYY....",
    "GGYY....",
    "GGYYY..G",
    ".GGYYYGG",
    "..GGGGG."] },
  milk: { px: [
    ".KKKK.",
    ".KRRK.",
    ".KCCK.",
    "KCWWWK",
    "KWWWWK",
    "KWPPWK",
    "KWPPWK",
    "KWWWWK",
    "KKKKKK"] },
  blossom: { px: [
    ".MM.MM.",
    "MPPMPPM",
    "MPPGPPM",
    ".MGhGM.",
    "MPPGPPM",
    "MPPMPPM",
    ".MM.MM."] },
  petal: { px: [
    ".MM",
    "MPM",
    "PP."] },
  sheep: { m: 1, face: "S", px: [
    ".....KKKK",
    "..KKKWWWW",
    ".KWWWWWWW",
    "KWWWWWWWW",
    "KWWWKKKKK",
    ".KKKSSSSS",
    "KMMKSESSS",
    ".KKKSFSSS",
    "KWWKPSSSK",
    "KWWWKSSSS",
    "KWWWWKKKK",
    ".KWWWWWWW",
    "..KKKKKKK",
    "...KxK...",
    "...KKK..."] },
  whale: { face: "V", px: [
    "................KK.KK.",
    "...KKKKKKK.....KVVKVVK",
    ".KKVVVVVVVKK....KVVVK.",
    "KVVVVVVVVVVVKK..KVVK..",
    "KVVVVVVVVVVVVVKKVVVK..",
    "KVVVEVVVVVVVVVVVVVK...",
    "KVVVFVVVVVVVVVVVVVK...",
    "KCCPPCVVVVKKVVVVVK....",
    ".KCCCCCCVKVVKVVKK.....",
    "..KCCCCCCKVKCKK.......",
    "...KKKKKKKKK.........."] },
  balloon: { m: 1, face: "S", px: [
    "...KKKK",
    ".KKPPSS",
    ".KPPSSS",
    "KPPPSSS",
    "KPPSSSS",
    "KPPSESS",
    "KPPSFSS",
    "KPPhSSK",
    ".KPPSSS",
    ".KKPPSS",
    "..KKPPS",
    "...KKKK",
    "...K..K",
    "...KKKK",
    "...Kaaa",
    "...Kbab",
    "....KKK"] },
  bunny: { m: 1, face: "W", px: [
    "..KK...",
    ".KWWK..",
    ".KWPK..",
    ".KWPK..",
    ".KWPKKK",
    "KWWWWWW",
    "KWWWWWW",
    "KWWEWWW",
    "KWWFWWW",
    "KWPPWWh",
    ".KWWWWW",
    "..KKWWW",
    ".KWWKUU",
    ".KWWKUU",
    "..KKKKK"] },
  starkid: { m: 2, face: "G", px: [
    ".......K",
    "......KG",
    "......KG",
    ".....KGY",
    "KKKKKKYG",
    "KGGGGGGG",
    ".KGGGEGG",
    "..KGGFGG",
    "..KGPGGK",
    "..KGGGGG",
    ".KGGGGGG",
    ".KGGGKKG",
    ".KGKK..K",
    ".KK....."] },
  grumble: { m: 1, face: "s", px: [
    ".....KKK",
    "...KKsss",
    "..Ksssss",
    ".Kssssss",
    "KsKKssss",
    "KsssEsss",
    "KsssFsss",
    "KsPPsssK",
    "KsssssKs",
    ".KKKKKKK",
    "...G..G.",
    "..GG.GG.",
    "...G..G."] },
  letter: { m: 1, px: [
    "KKKKKKK",
    "KSWWWWW",
    "KWSWWWW",
    "KWWSWPP",
    "KWWWSPP",
    "KWWWWWP",
    "KWWWWWW",
    "KKKKKKK"] },
  plane: { px: [
    "KK...........",
    "KWWKK........",
    ".KWWWKKK.....",
    "..KWWWWWKKK..",
    "...KWWWWWWWKK",
    "..KssWWWWKK..",
    ".KsssKKKK....",
    ".KKKK........"] },
  puff: { px: [
    "...KKK...",
    ".KKWWWKK.",
    "KWWWWWWWK",
    "KWWWWWWWK",
    ".KKKKKKK."] },
  bolt: { px: [
    "..GG",
    ".GG.",
    "GGGG",
    ".GG.",
    "GG.."] }
});

/* Each letter as a sprite of its own: pink, with an outline. */
for (const c of "Mil") {
  const rows = NAME_FONT[c], at = (x, y) => (rows[y] || "")[x] === "X";
  WORLD_SPRITES["mili" + c] = { px: Array.from({ length: 11 }, (_, y) => Array.from({ length: rows[0].length + 2 }, (_, x) =>
    at(x - 1, y - 1) ? "h" : [-1, 0, 1].some(i => [-1, 0, 1].some(j => at(x - 1 + i, y - 1 + j))) ? "W" : ".").join("")) };
}
