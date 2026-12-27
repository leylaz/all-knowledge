/* Midnight Bakery: a night bakery run by a witch's cat. See js/worlds/engine.js for the fields. */

WORLDS.bakery = {
  name: "Midnight Bakery", icon: "cupcake", start: "day", file: "oven.exe", win: "cookie", walker: "toast",
  line: "Run by a cat who may be a witch. The bread is warm, the recipes are technically spells.",
  tip: "Click any empty spot to toss some sprinkles.",
  count: n => `sprinkles tossed: ${n * 9}`,
  small: ["cookie", "heart", "star"],
  cast: [
    ["witch", "Nettle", "Head baker. Denies everything.", [{ go: "vanish", bits: bitRing(["star"], 8, 60) }, { go: "tilt", bits: [bitSay("abracatabra")] }]],
    ["toast", "Crumb", "Warm on both sides. Walks the window ledge.", [{ go: "hop", bits: [bitSay("ding!")] }, { go: "squish", bits: bitUp(["heart"], 4) }]],
    ["boba", "Tapi", "A FIFO of pearls.", [{ go: "buzz", bits: [bitSay("sluuurp")] }, { go: "hop", bits: bitUp(["pearl"], 6, 2) }]],
    ["cauldron", "Bubbles", "Soup of the day: unclear.", [{ go: "squish", bits: bitUp(["bubble", "leaf", "star"], 7, 3) }, { go: "buzz", bits: [bitSay("needs salt")] }]],
    ["cupcake", "Sprinkle", "Overdressed for every occasion.", [{ go: "spin", bits: bitRing(["sprinkle", "sprinkle2", "sprinkle3"], 12, 62, 3) }, { go: "tilt", bits: [bitSay("ta-da!")] }]],
    ["onigiri", "Riku", "Calm. Triangular. Reliable.", [{ go: "tilt", bits: [bitSay("nom?")] }, { go: "hop", bits: [["leaf", -44, -40, .1, 3], ["leaf", 44, -40, .2, 3], ["heart", 0, -64, .3, 3]] }]],
    ["pudding", "Flan", "Structurally optimistic.", [{ go: "squish", bits: [bitSay("boing")] }, { go: "buzz", bits: [bitSay("jiggle jiggle")] }]]
  ],
  hue: ["#EE8F9C", "#B98AD0", "#F0A35E", "#8DBB6E", "#D09B78"],
  paint({ W, H, M, bx, pal, hue, mix, rnd, R, side }) {
    /* Striped wallpaper, a tiled floor, and a shelf of jars on each side. */
    const stripe = mix(pal.paper, pal.edge, .07);
    for (let x = 0; x < W; x += 12) for (let y = 1; y < H; y += 2) R(bx, stripe, x, y, 5);
    for (let x = 0; x < W; x += 6) for (let r = 0; r < 2; r++) R(bx, ((x / 6 + r) & 1) ? mix(pal.paper2, pal.edge, side(x) ? .38 : .15) : pal.paper2, x, H - 12 + r * 6, 6, 6);
    if (M > 24) [[2, 0], [W - M + 1, 9]].forEach(([x0, seed]) => {
      R(bx, pal.mid, x0, H - 20, M - 3, 2);
      R(bx, pal.near, x0, H - 18, M - 3, 1);
      for (let x = x0 + 3, i = seed; x < x0 + M - 12; i++) {
        const w = 6 + Math.floor(rnd(i) * 3), h = 7 + Math.floor(rnd(i + 2) * 6);
        R(bx, pal.near, x, H - 20 - h, w, h);
        R(bx, mix(pal.paper2, hue[i % 5], .75), x + 1, H - 18 - h, w - 2, h - 3);
        R(bx, pal.mid, x + 1, H - 22 - h, w - 2, 2);
        x += w + 3;
      }
    });
  },
  frame({ W, H, cx, pal, day, bits, mix, R, side }, t) {
    /* A string of lights under the header, and flour in the air */
    const y0 = Math.max(0, Math.ceil(document.querySelector("header.top").getBoundingClientRect().bottom / 4)) + 1, seg = 26, sag = W < 215 ? 12 : 24; /* shallower on a phone, clear of the title */
    for (let x = 0; x < W; x++) {
      const u = (x % seg) / seg, y = y0 + sag * u * (1 - u);
      R(cx, pal.near, x, y);
      if (x % seg % 6 === 3) {
        const k = Math.floor(x / 6), on = Math.sin(t * 2 + k * 2.4) > -.3;
        R(cx, on ? ["#FFC94D", "#FF9CCB", "#8FD9B0", "#9ED8FF"][k % 4] : pal.mid, x - 1, y + 1, 3, 3);
      }
    }
    bits.forEach(b => {
      const y = ((b.y - t * (2 + b.s * 4)) % H + H) % H, x = b.x + Math.sin(t * .7 + y * .12) * 3;
      if (side(x) && y > 28) R(cx, b.i % 3 ? mix(pal.paper2, day ? "#C9805A" : "#FFF0DA", .4) : "#FFC94D", x, y, 1 + (b.s > .6), 1 + (b.s > .6));
    });
  },
  empty: e => worldSpot(e, bitRing(["sprinkle", "sprinkle2", "sprinkle3"], 9, 46, 3))
};

Object.assign(WORLD_SPRITES, {
  toast: { m: 1, face: "A", px: [
    ".KKKKKK",
    "Kaaaaaa",
    "KaAAAAA",
    "KaAAAAY",
    ".KaAAYY",
    ".KaAAAA",
    ".KaAEAA",
    ".KaAFAA",
    ".KaPAAK",
    ".KaAAAA",
    ".KaaaaA",
    ".KKKKKK"] },
  boba: { m: 1, face: "A", px: [
    "....KP",
    "....KP",
    ".KKKKP",
    "KSSSSS",
    ".KKKKK",
    ".KSSSS",
    ".KAAAA",
    ".KAEAA",
    ".KAFAA",
    ".KPAAK",
    "..KAAA",
    "..KAbA",
    "..KbAb",
    "...KKK"] },
  witch: { m: 1, face: "x", eye: "#FFE27A", shut: "N", px: [
    ".......K",
    "......Ku",
    ".....Kuu",
    ".....KGG",
    "KK.KKKKK",
    "KxKuuuuu",
    "KPxKKKKK",
    "KxPxxxxx",
    "Kxxxxxxx",
    "KxxEExxx",
    "KxxFFxxP",
    "KxPPxxWW",
    ".KxxxxWW",
    "..KKKKKK",
    "..KxxxWW",
    ".KxxxxWW",
    ".KxxKxxx",
    "..KKKKKK"] },
  cauldron: { m: 1, face: "x", eye: "#FFE27A", px: [
    "....l...",
    "..L...lL",
    "KKKKKKKK",
    "KlLlllll",
    "KKKKKKKK",
    ".Kxxxxxx",
    "Kgxxxxxx",
    "KxxxExxx",
    "KxxxFxxx",
    "KxPPxxxG",
    ".Kxxxxxx",
    "..KKKKKK",
    "..KKK..."] },
  cupcake: { m: 1, face: "A", px: [
    "......KR",
    "...KKKRR",
    "..KMMMMM",
    ".KMMGMMM",
    ".KKMMMBM",
    "KMMMMMMM",
    "KMBMMMGM",
    "KKKKKKKK",
    ".KAAAAAA",
    ".KAAEAAA",
    ".KAAFAAA",
    ".KaPAAAK",
    "..KaAaAa",
    "..KKKKKK"] },
  onigiri: { m: 1, face: "W", px: [
    "......KK",
    "....KKWW",
    "...KWWWW",
    "...KWWWW",
    "..KWWWWW",
    "..KWEWWW",
    ".KWWFWWW",
    ".KWPPWWK",
    "KWWWWWWW",
    "KWWWeeee",
    "KWWWeeee",
    ".KKKKKKK"] },
  pudding: { m: 1, face: "Y", px: [
    ".......R",
    "......RR",
    "...KKKWW",
    "..KooooW",
    "..Kooooo",
    "..KoYooY",
    ".KYYYYYY",
    ".KYYEYYY",
    ".KYYFYYY",
    "KYYPYYYK",
    "KYYYYYYY",
    "KKKKKKKK",
    "KsWWWWWW",
    ".KKKKKKK"] },
  sprinkle: { px: [
    "PP.",
    ".PP"] },
  sprinkle2: { px: [
    ".B",
    "BB",
    "B."] },
  sprinkle3: { px: [
    "GG"] },
  cookie: { px: [
    ".KKKKK.",
    "KAAbAAK",
    "KbAAAAK",
    "KAAAbAK",
    "KAbAAAK",
    "KAAAAbK",
    ".KKKKK."] }
});
