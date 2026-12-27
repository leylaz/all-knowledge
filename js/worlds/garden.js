/* Mossmoon Garden: overgrown and a little enchanted. See js/worlds/engine.js for the fields. */

WORLDS.garden = {
  name: "Mossmoon Garden", icon: "mush", start: "night", file: "greenhouse.exe", win: "leaf", walker: "snail",
  line: "Overgrown on purpose. Everything here is a little bit enchanted, and the frog is in charge.",
  tip: "Click any empty ground to plant a flower. They stay.",
  count: n => `flowers planted: ${n}`,
  small: ["daisy", "tulip", "leaf"],
  cast: [
    ["mush", "Button", "Glows when complimented.", [{ go: "squish", bits: bitRing(["spark"], 9, 60, 3) }, { go: "tilt", bits: [bitSay("tee hee")] }]],
    ["frog", "King Ribbit", "Ruler of one (1) pond.", [{ go: "hop", bits: [bitSay("ribbit!")] }, { go: "squish", bits: [bitSay("bow"), ["gem", -46, -30, .3, 3], ["gem", 46, -30, .4, 3]] }]],
    ["snail", "Agate", "Crystal shell, long latency. Also strolls the window.", [{ go: "hide", bits: [bitSay("...", .6)] }, { go: "tilt", bits: [bitSay("still in flight")] }]],
    ["bee", "Buzzby", "Handles all the bus traffic.", [{ go: "loop", bits: [bitSay("bzzz")] }, { go: "buzz", bits: bitUp(["daisy", "tulip"], 4) }]],
    ["moth", "Selene", "Came for the moon, stayed for the screen.", [{ go: "loop", bits: bitRing(["spark"], 8, 60, 3) }, { go: "squish", bits: [bitSay("lamp?")] }]],
    ["sprout", "Turnip", "Do not pull.", [{ go: "buzz", bits: [bitSay("AAAAAA")] }, { go: "hop", bits: bitUp(["leaf"], 5, 3) }]],
    ["fox", "Kit", "Forest spirit in training.", [{ go: "vanish", bits: bitRing(["leaf"], 7, 50, 3) }, { go: "spin", bits: [bitSay("poof"), ...bitUp(["flame"], 3, 3)] }]]
  ],
  hue: ["#A9D65C", "#C79BF2", "#F39ACB", "#F0CC5A", "#7FB07A"],
  paint({ W, H, M, bx, pal, hue, day, mix, rnd, R, disc, glow, lift, ground }) {
    /* A crescent moon (a pale sun by day), two hills, and mushrooms that glow at night. */
    if (M > 24) {
      const x = Math.round(M * .66), y = Math.round(H * .26), c = day ? "#FFF6C2" : "#F6F3CF";
      if (!day) glow(bx, mix(pal.paper, c, .22), x, y, 26);
      disc(bx, mix(pal.paper, c, day ? .7 : .55), x, y, 13);
      if (!day) disc(bx, mix(pal.paper, c, .08), x + 6, y - 3, 11);
    }
    ground(pal.far, x => 4 + lift(x) * (14 + Math.sin(x * .09) * 6));
    ground(pal.mid, x => 3 + lift(x) * (6 + Math.sin(x * .16 + 1) * 3));
    if (M > 24) for (let i = 0; i < 12; i++) {
      const x = Math.round(i % 2 ? W - 4 - rnd(i) * (M - 8) : 4 + rnd(i) * (M - 8)), y = H - 5;
      const h = 7 + Math.floor(rnd(i + 3) * 16), r = 3 + Math.floor(rnd(i + 7) * 4), c = mix(pal.paper2, hue[i % 4], .62);
      if (!day) glow(bx, mix(pal.paper2, hue[i % 4], .25), x, y - h, r * 3);
      R(bx, mix(pal.paper2, "#FFF6E3", .5), x - 1, y - h, 2, h);
      for (let j = 0; j <= r; j++) { const w = Math.round(Math.sqrt(r * r - (r - j) * (r - j)) * 1.4) + 1; R(bx, c, x - w, y - h - r + j, 2 * w, 1); }
      R(bx, "#FFF6E3", x - 2, y - h - r + 2);
      R(bx, "#FFF6E3", x + 1, y - h - 1);
    }
  },
  frame({ W, H, cx, pal, day, bits, mix, rnd, R, glow, side }, t) {
    /* Grass in the wind, then petals by day or fireflies at night */
    for (let x = 0; x < W; x += 2) {
      const h = 2 + rnd(x) * (side(x) ? 7 : 3);
      for (let i = 0; i < h; i++) R(cx, x % 4 ? pal.near : pal.mid, x + Math.sin(t * 1.3 + x * .2) * i / 7 * 1.6, H - 1 - i);
    }
    bits.forEach(b => {
      if (day) {
        const y = (b.y + t * (3 + b.s * 4)) % H, x = b.x + Math.sin(t * .8 + b.i) * 5;
        if (side(x)) R(cx, b.i % 2 ? "#F7A9D2" : "#FFFFFF", x, y, 2, 1 + (Math.floor(t * 2 + b.i) & 1));
        return;
      }
      const x = Math.round(b.x + Math.sin(t * .5 + b.i) * 9), y = Math.round(b.y + Math.cos(t * .4 + b.i * 2) * 7), on = Math.sin(t * 1.6 + b.i * 1.7);
      if (on > -.1 && side(x)) { glow(cx, mix(pal.paper, "#E6F07A", .4), x, y, 4); R(cx, "#F7FFB0", x, y, 1 + (on > .6), 1 + (on > .6)); }
    });
  },
  /* Plants a flower where the click was. It stays on that page for the visit. */
  empty(e) {
    const p = document.createElement("div");
    p.className = "world-plant";
    p.setAttribute("aria-hidden", "true");
    p.dataset.at = worldPlace();
    p.style.left = e.pageX + "px";
    p.style.top = e.pageY + "px";
    p.innerHTML = worldSVG(["tulip", "daisy", "bell", "mush"][Math.floor(Math.random() * 4)]);
    document.body.append(p);
  }
};

Object.assign(WORLD_SPRITES, {
  mush: { m: 1, face: "S", px: [
    "....KKKK",
    "..KKRRRR",
    ".KRRRRWW",
    "KRWWRRWW",
    "KRWWRRRR",
    "KRRRRRRR",
    "KrrRRrrR",
    ".KKKKKKK",
    "...KSSSS",
    "...KSESS",
    "...KSFSS",
    "...KPSSK",
    "...KSSSS",
    "....KKKK"] },
  frog: { m: 1, face: "W", px: [
    "....G..G",
    "....GGRG",
    ".KKKGGGG",
    "KlllKKKK",
    "KlWEllll",
    "KlWFllll",
    "Klllllll",
    "KlPPllll",
    "KllKllll",
    "KlllKKKK",
    ".KllLLLL",
    "KKllLLLL",
    "KllKlLLL",
    "KlllKKKK",
    ".KKKK..."] },
  snail: { face: "A", px: [
    ".K..K............",
    ".KK.KK...KKKK....",
    "..K..K..KUUUUK...",
    ".KKKKK.KUWUUuuK..",
    "KAAAAAKKUWKKUuuK.",
    "KAEAEAKUUKUUKUuK.",
    "KAFAFAKUUKUKKUuK.",
    "KPAKAPKUUUKUUuuK.",
    "KAAAAAAKuUUuuuK..",
    ".KAAAAAAKKKKKKAK.",
    ".KAAAAAAAAAAAAAAK",
    "..KKKKKKKKKKKKKKK"] },
  bee: { m: 1, face: "G", px: [
    "...K....",
    "....K...",
    "....KKKK",
    "CC.KGGGG",
    "CBCKGGGG",
    "CBBKGEGG",
    ".CBKGFGG",
    "..CKPGGK",
    "...KNNNN",
    "...KGGGG",
    "...KNNNN",
    "....KGGG",
    ".....KKK",
    ".......K"] },
  moth: { m: 1, face: "S", px: [
    "......K..",
    "KKKK...K.",
    "KLLLKK..K",
    "KLLLLLKKK",
    "KLhhLLLKS",
    "KLhYLLKSE",
    "KLLLLLKPF",
    ".KLLLLLKS",
    "..KKLLLKS",
    "..KLLlLKS",
    ".KLLlLKKS",
    ".KLlLK..K",
    ".KLLK....",
    "..KLK....",
    "...K....."] },
  sprout: { m: 1, face: "S", px: [
    ".KKK...",
    "KlllKK.",
    "KlLllLK",
    ".KKllll",
    "...KKKl",
    "..KKKKe",
    ".KSSSSS",
    "KSSSSSS",
    "KSSESSS",
    "KSSFSSS",
    "KSPPSSK",
    ".KSSSSS",
    "..KUUUU",
    "...KKUU",
    ".....KK"] },
  fox: { m: 1, face: "O", px: [
    ".KK.....",
    "KOOK....",
    "KObOK...",
    "KObbOKKK",
    "KOOOOOOO",
    "KOOOOOSS",
    "KOOEOOOO",
    "KOOFOOOO",
    "KSSSSOON",
    ".KSSSSSK",
    "..KKSSSS",
    ".KOOKKSS",
    ".KOOKSSS",
    ".KbbKKKK",
    "..KK...."] },
  tulip: { m: 2, px: [
    "P..P",
    "PPPP",
    "PPhP",
    ".PhP",
    "..PP",
    "...e",
    ".l.e",
    ".lle",
    "..le",
    "...e"] },
  daisy: { m: 2, px: [
    "..WW",
    ".WWW",
    "WWGG",
    "WWGG",
    ".WWW",
    "..WW",
    "...e",
    ".l.e",
    "..le",
    "...e"] },
  bell: { m: 2, px: [
    "...e",
    ".eee",
    "UU.e",
    "UUUe",
    "uu.e",
    "u..e",
    ".l.e",
    ".lle",
    "..le",
    "...e"] },
  spark: { m: 2, px: [
    ".Y",
    "YW",
    ".Y"] }
});
