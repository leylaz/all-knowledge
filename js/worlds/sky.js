/* Cloud Nine Post: the post office above the weather. See js/worlds/engine.js for the fields.
   Its ballet friends (shoes, swan, music box) are a cameo for Mili: every click on one spells the name. */

/* A satin ribbon unrolls with "Mili" woven in. Each column is a group, so a wave can run along it. */
function miliRibbon(el) {
  const text = nameRows("Mili"), pad = 9, w = text[0].length + 2 * pad;
  let cols = "";
  for (let x = 0; x < w; x++) {
    const end = Math.min(x, w - 1 - x), tail = end < 6, y0 = tail ? 3 : 0;   /* the tails hang a little lower, behind */
    const dot = (y, h, ink) => `<rect x="${x}" y="${y}" width="1" height="${h}" style="fill:${ink}"/>`;
    const notch = end < 3 ? 3 - end : 0;                                       /* a V cut into each end */
    let g = dot(y0, 14, "var(--sp-line)");
    if (!tail && end > 6) g += dot(1, 12, "#FFC3DD") + dot(1, 1, "#FFFFFF") + dot(11, 2, "#FF9CCB");
    if (tail && end > 0) g += dot(y0 + 1, 12, "#F27FBC");
    if (notch) g = dot(y0, 7 - notch, "var(--sp-line)") + dot(y0 + 7 + notch, 7 - notch, "var(--sp-line)") +
      (end ? dot(y0 + 1, 5 - notch, "#F27FBC") + dot(y0 + 8 + notch, 5 - notch, "#F27FBC") : "");
    text.forEach((row, y) => { if (row[x - pad] === "X") g += dot(y + 2, 1, "#8E1F5C"); });
    cols += `<g style="animation-delay:${(-1.2 + x * .045).toFixed(2)}s">${g}</g>`;
  }
  const d = worldBits([["blossom", -70, -122, .5, 3], ["blossom", 72, -118, .7, 3], ["petal", -30, -132, .8, 3], ["petal", 34, -130, .6, 3]], el, 3200);
  d.insertAdjacentHTML("afterbegin", `<svg class="friend mili-ribbon" shape-rendering="crispEdges" viewBox="0 0 ${w} 17" style="--w:${w};--h:17">${cols}</svg>`);
  nameFit(d, el, w * 2, 140);
}

/* The letters leap out one after another and land in a row, with extras around them. */
function miliLetters(el, extra) {
  const d = worldBits([["miliM", -46, -86, 0, 5], ["milii", -8, -86, .12, 5], ["milil", 23, -86, .24, 5], ["milii", 54, -86, .36, 5],
    [extra, -84, -40, .3, 3], [extra, 84, -44, .5, 3], ["petal", -66, 30, .6, 3], ["petal", 68, 26, .4, 3]], el, 3200);
  d.classList.add("slow");
  nameFit(d, el, 96, 140);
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
    ["whale", "Big Air", "Carries the heavy parcels.", [{ go: "loop", bits: [bitSay("wooo")] }, { go: "tilt", bits: bitUp(["bubble", "letter"], 6, 3) }]],
    ["owl", "Postmaster Hoot", "Express delivery. Signature required.", [{ go: "hop", bits: [["letter", 0, -66, .1, 4], ["heart", 44, -48, .5, 2]] }, { go: "tilt", bits: [bitSay("ACK?")] }]],
    ["balloon", "Penny", "Afraid of heights. Doing great.", [{ go: "puff", bits: [bitSay("don't look down")] }, { go: "hop", bits: bitUp(["heart"], 4) }]],
    ["bunny", "Mochi", "Moon rabbit on the day shift.", [{ go: "hop", bits: bitRing(["star"], 6, 60) }, { go: "spin", bits: [bitSay("boing")] }]],
    ["starkid", "Twink", "Grants small wishes only.", [{ go: "spin", bits: bitRing(["star"], 8, 66) }, { go: "hop", bits: [bitSay("IPC +1")] }]],
    ["grumble", "Grumble", "Is not in the mood.", [{ go: "buzz", bits: [bitSay("hmph"), ["bolt", -26, 60, .1, 4], ["bolt", 26, 60, .3, 4]] }, { go: "squish", bits: [bitSay("ok fine"), ["heart", 46, -40, .5, 2]] }]],
    ["pointe", "Demi and Pointe", "Pink satin, never apart. Somebody signed the ribbon.", [{ go: "tilt", run: miliRibbon }, { go: "hop", run: el => miliLetters(el, "blossom") }]],
    ["swan", "Odette", "Principal dancer. Lands softer than snow.", [{ go: "twirl", run: el => miliLetters(el, "star") }, { go: "hop", run: miliRibbon }]],
    ["musicbox", "Coda", "Wind it up and it plays one name.", [{ go: "squish", run: el => miliLetters(el, "note") }, { go: "tilt", run: miliRibbon }]]
  ],
  spots: [[0, "l", 12, 50], [7, "l", 27, 48], [1, "l", 42, 54], ["s1", "l", 54, 76], [2, "l", 67, 44], [9, "l", 82, 56],
    [3, "r", 12, 50], ["s0", "r", 25, 74], [4, "r", 38, 46], [8, "r", 53, 50], [5, "r", 67, 56], ["s2", "r", 80, 30]],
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
  swan: { face: "W", px: [
    "....G.G.G...........",
    "...KGGGGGK..........",
    "..KWWWWWWWK.........",
    ".KWWEWWWWWK.........",
    "KOOWFWWWWWK.........",
    "KOOKWPPWWWK.........",
    ".KKKKWWWWK..........",
    "....KWWWK...........",
    "....KWWWK.....KK....",
    "....KWWWWKKKKKWWK...",
    "...KWWWWWWssWWWWWK..",
    "...KWWWWWWWssWWWK...",
    "..KPPhPPhPPhPPhPPK..",
    ".KPMPPMPPMPPMPPMPPK.",
    "KMMWMMMWMMMWMMMWMMMK",
    ".KKKKKKKKKKKKKKKKKK.",
    "........KOK.KOK.....",
    "........KOK..KOK....",
    "........KPK..KPK....",
    ".........K....K....."] },
  musicbox: { m: 1, face: "P", px: [
    "........K",
    ".......Kb",
    ".......KK",
    "......Kbb",
    "......KNS",
    "...KK.KSS",
    "...KSKKKS",
    "....KSSPP",
    ".....KKPP",
    "....KMMPP",
    "...KMWMMW",
    "...KKKKKK",
    ".......KS",
    ".KKKKKKKP",
    "KMMMMMMMM",
    "KKKKKKKKK",
    "KPPPPPPPP",
    "KPPPEPPPP",
    "KPPPFPPPP",
    "KPhhPPPGG",
    "KPPPPPPPG",
    "KGPPPPPPP",
    "KKKKKKKKK"] },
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
  note: { px: [
    "..KKKKK",
    "..KuuuK",
    "..KKKKK",
    "..K...K",
    ".KK..KK",
    "KuK.KuK",
    "KKK.KKK"] },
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
    "....C.C...............",
    "..C..C..C.............",
    ".....C..........KK.KK.",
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
  owl: { m: 1, face: "S", px: [
    "KK......",
    "KaKKKKKK",
    "Kaaaaaaa",
    "KaSSSSSa",
    "KaSSEESa",
    "KaSSEESO",
    "KaSSFFSO",
    "KaPSSSaa",
    "KbaaAAAA",
    "KbbAAaAA",
    "KbbAAAAa",
    ".KbAaAAA",
    "..KKKKKK",
    "...OO..."] },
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
