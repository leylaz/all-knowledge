/* Slime Dungeon: friendly monsters by night, a treasure map by day. See js/worlds/engine.js for the fields. */

/* Nat's roll. A 20 sets off the loot. */
function dungeonRoll(el) {
  const n = 1 + Math.floor(Math.random() * 20);
  worldBits([bitSay(n === 20 ? "NAT 20!!!" : n === 1 ? "1... L1 miss" : "rolled " + n, .7), ...(n === 20 ? bitRing(["star", "heart", "gem"], 12, 90, 3) : [])], el, 3200);
}

WORLDS.dungeon = {
  name: "Slime Dungeon", icon: "slime", start: "night", file: "floor_0.exe", win: "sword", walker: "slime",
  line: "A 16-bit dungeon where all the monsters are friendly and the loot is knowledge. By day it unfolds into a map.",
  tip: "Every click is XP. Roll the d20 before an interview.",
  count: n => `LV ${1 + Math.floor(n / 10)}   XP ${n % 10 * 10}/100`,
  small: ["gem", "heart", "coin"],
  cast: [
    ["slime", "Gloop", "First enemy, best friend. Patrols the window.", [{ go: "squish", bits: [["slime", -56, 6, 0, 2], ["slime", 56, 6, .1, 2], bitSay("fork()", .3)] }, { go: "hop", bits: bitUp(["heart"], 4) }]],
    ["mimic", "Definitely a Chest", "Nothing suspicious here.", [{ go: "buzz", bits: [bitSay("CHOMP")] }, { go: "squish", bits: [bitSay("false hit!"), ...bitUp(["coin", "gem"], 6, 2)] }]],
    ["dragon", "Ember", "Hoards semiconductors.", [{ go: "tilt", bits: bitUp(["flame"], 5, 4) }, { go: "hop", bits: [bitSay("rawr"), ["heart", 46, -46, .3, 2]] }]],
    ["potion", "Elixir", "Tastes like strawberry and +10 focus.", [{ go: "buzz", bits: bitUp(["bubble"], 6, 3) }, { go: "tilt", bits: [bitSay("+10 focus")] }]],
    ["d20", "Nat", "Really rolls. Good luck!", [{ go: "spin", run: dungeonRoll }]],
    ["skull", "Morty", "Dead tired. Very sweet.", [{ go: "tilt", bits: [bitSay("no bones about it")] }, { go: "buzz", bits: [bitSay("rattle rattle")] }]]
  ],
  hue: ["#FFB04A", "#A98CF0", "#EE6F78", "#86D86A", "#8B93B5"],
  paint({ W, H, M, bx, pal, day, mix, rnd, R, disc, side, ground }) {
    if (day) {
      /* A paper map: mountains, trees, and a dotted trail to an X on each side. */
      if (M <= 24) return;
      const ink = mix(pal.paper2, pal.edge, .5);
      for (let i = 0; i < 26; i++) {
        const x = Math.round(i % 2 ? W - 6 - rnd(i) * (M - 12) : 6 + rnd(i) * (M - 12)), y = Math.round(24 + rnd(i + 50) * (H - 34));
        if (i % 3) for (let j = 0; j < 7; j++) { R(bx, ink, x - j, y + j); R(bx, ink, x + j, y + j); if (j > 2) R(bx, pal.far, x + 1, y + j, j - 1); }
        else { disc(bx, mix(pal.paper2, "#6E9A4A", .45), x, y, 3); R(bx, ink, x, y + 4, 1, 3); }
      }
      [M / 2, W - M / 2].forEach((mid, s) => {
        const trail = y => mid + Math.sin(y * .08 + s * 2) * M * .3, x = Math.round(trail(H - 12));
        for (let y = 26; y < H - 14; y += 4) R(bx, "#C0563A", trail(y), y, 2, 2);
        for (let j = -3; j <= 3; j++) { R(bx, "#C0563A", x + j, H - 10 + j, 2); R(bx, "#C0563A", x + j, H - 10 - j, 2); }
      });
      return;
    }
    /* A brick wall, a stone floor, and chains. */
    const line = mix(pal.paper, "#000000", .3), lit = mix(pal.paper, pal.edge, .12);
    for (let y = 0, r = 0; y < H; y += 9, r++) {
      R(bx, line, 0, y, W, 1);
      R(bx, lit, 0, y + 1, W, 1);
      for (let x = r % 2 * 10; x < W; x += 20) R(bx, line, x, y, 1, 9);
    }
    ground(pal.mid, x => 4 + (side(x) ? 3 : 0));
    for (let x = 0; x < W; x += 14) R(bx, pal.far, x, H - 8, 1, 8);
    if (M > 24) [3, M - 5, W - M + 3, W - 5].forEach(x => { for (let y = 18; y < 44; y += 4) { R(bx, pal.near, x, y, 1, 3); R(bx, pal.mid, x + 1, y + 1, 1, 3); } });
  },
  frame({ W, H, M, cx, pal, day, bits, mix, rnd, R, disc, glow, side }, t) {
    if (day) {
      /* Clouds over the map */
      for (let k = 0; k < 4; k++) {
        const x = ((rnd(k + 5) * W + t * 2) % (W + 30)) - 15, y = 40 + rnd(k + 8) * H * .6, c = "#FFFBEF";
        if (side(x)) { disc(cx, c, x, y, 3); disc(cx, c, x + 5, y - 1, 4); disc(cx, c, x + 10, y, 3); }
      }
      return;
    }
    /* Torches and embers */
    if (M > 20) [M * .5, W - M * .5].map(Math.round).forEach((x, k) => {
      const y = Math.round(H * .3), f = Math.floor(t * 6 + k * 2) % 3;
      glow(cx, mix(pal.paper, "#FF9F4A", .2), x, y - 3, 24 + f);
      glow(cx, mix(pal.paper, "#FF9F4A", .4), x, y - 3, 12 + f);
      R(cx, "#6B4238", x - 1, y, 3, 9); R(cx, pal.near, x - 2, y, 5, 2);
      R(cx, "#FF7A3D", x - 2, y - 4, 5, 4); R(cx, "#FF7A3D", x - 1 + f % 2, y - 7, 3, 3); R(cx, "#FFC94D", x - 1, y - 4, 3, 4); R(cx, "#FFF3C4", x, y - 2, 1, 2);
    });
    bits.forEach(b => {
      const y = ((b.y - t * (4 + b.s * 8)) % H + H) % H, x = b.x + Math.sin(t + b.i) * 3;
      if (side(x)) R(cx, b.s > .5 ? "#FF9F4A" : "#B8552E", x, y);
    });
  },
  /* Ten clicks to a level. */
  empty: (e, n) => worldSpot(e, [['"' + (n % 10 ? "+10 XP" : "LEVEL UP!"), 0, -40, 0], ...(n % 10 ? [] : bitRing(["star", "gem"], 10, 74, 3))])
};

Object.assign(WORLD_SPRITES, {
  slime: { m: 1, face: "l", px: [
    ".......K",
    "......Kl",
    ".....KLl",
    "...KKLll",
    "..KlLlll",
    ".KlLllll",
    ".Kllllll",
    "KlllElll",
    "KlllFlll",
    "KlPPlllK",
    "Klllllll",
    "Kellllll",
    ".KKKKKKK"] },
  mimic: { m: 1, face: "a", eye: "#FFFFFF", shut: "N", px: [
    "..KKKKKK",
    ".KaaaaGa",
    "KaEEaaGa",
    "KaFFaaGG",
    "KKKKKKKK",
    "KWNWNWNW",
    "KNNNNNNN",
    "KNNNNRRR",
    "KWNWNRRR",
    "KKKKKKRR",
    "KaaaaKRP",
    "KaaaaKRR",
    "KKKKKKKK"] },
  dragon: { m: 1, face: "u", px: [
    ".KK.....",
    "KSSK.KKK",
    ".KSSKuuu",
    "..KKuuuu",
    ".Kuuuuuu",
    ".KuuEuuu",
    ".KuuFuuu",
    ".KuPuUUU",
    "..KuUUNU",
    "K..KKUUU",
    "uK.KKKKK",
    "uuKKuSSS",
    ".uuKuSSS",
    "..KKuSSS",
    "...KKKKK"] },
  potion: { m: 1, face: "P", px: [
    "....KK",
    "...Kaa",
    "...KKK",
    "....KC",
    "....KC",
    "..KKCC",
    ".KCCCC",
    ".KPPMP",
    "KPPPPP",
    "KPPEPP",
    "KPPFPP",
    "KPhPPK",
    ".KPPPP",
    "..KKKK"] },
  d20: { m: 2, face: "R", px: [
    ".......K",
    ".....KKR",
    "...KKRRr",
    ".KKRRRrR",
    "KRRRRrRR",
    "KRRRrRRR",
    "KRRrRERR",
    "KRrRRFRR",
    "KrRRPRRK",
    "Krrrrrrr",
    "KRRRRRRR",
    ".KKRRRRR",
    "...KKRRR",
    ".....KKR",
    ".......K"] },
  skull: { m: 1, face: "N", eye: "#9EF07A", shut: "g", px: [
    "...KKKK",
    ".KKSSSS",
    ".KSSSSS",
    "KSSSSSS",
    "KSSSSSS",
    "KSNNNSS",
    "KSNENSS",
    "KSNFNSN",
    "KSSSSSS",
    ".KKSSSS",
    "..KSKSK",
    "..KSKSK",
    "...KKKK"] },
  sword: { px: [
    "........KK",
    ".......KWK",
    "......KWsK",
    ".....KWsK.",
    "K...KWsK..",
    "KGKKWsK...",
    ".KGGsK....",
    "..KGGK....",
    ".KbKGGK...",
    "KbK.KKK...",
    "KK........"] }
});
