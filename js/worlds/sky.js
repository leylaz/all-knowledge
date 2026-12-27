/* Cloud Nine Post: the post office above the weather. See js/worlds/engine.js for the fields. */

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
    ["grumble", "Grumble", "Is not in the mood.", [{ go: "buzz", bits: [bitSay("hmph"), ["bolt", -26, 60, .1, 4], ["bolt", 26, 60, .3, 4]] }, { go: "squish", bits: [bitSay("ok fine"), ["heart", 46, -40, .5, 2]] }]]
  ],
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
  frame({ W, H, cx, pal, day, bits, mix, rnd, R, disc, side }, t) {
    /* Stars at night, drifting clouds, and birds by day */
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
  },
  /* A paper plane glides off from the click. */
  empty(e) {
    const p = worldThing("world-flyer", worldSVG("plane"), 3500);
    p.style.setProperty("--sx", e.clientX + "px");
    p.style.top = e.clientY - 12 + "px";
  }
};

Object.assign(WORLD_SPRITES, {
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
