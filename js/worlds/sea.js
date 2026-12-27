/* Sunken Arcade: an arcade under the sea. See js/worlds/engine.js for the fields. */

/* Watts's lamp goes out: the page darkens around the mouse for 6 seconds. */
function seaLights() {
  document.querySelectorAll(".world-dark").forEach(d => d.remove());
  const d = worldThing("world-dark", "", 6000);
  const move = e => { if (!d.isConnected) return removeEventListener("mousemove", move); d.style.setProperty("--mx", e.clientX + "px"); d.style.setProperty("--my", e.clientY + "px"); };
  addEventListener("mousemove", move);
}

WORLDS.sea = {
  name: "Sunken Arcade", icon: "jelly", start: "night", file: "reef.exe", win: "shell", walker: "crab", flip: true,
  line: "An arcade that slid into the ocean in 1989 and never stopped running. Kelp in the aisles, bubbles in the coin slots.",
  tip: "Try clicking any empty water. Then find the anglerfish.",
  count: n => `bubbles blown: ${n}`,
  small: ["bubble", "shell", "pearl"],
  /* The usual places, with Luna in the lower right. */
  spots: [...WORLD_SPOTS.slice(0, 11), [7, "r", 79, 42]],
  cast: [
    ["octopus", "Octavia", "Player 1 through Player 8.", [{ go: "tilt", bits: [bitSay("8-wide!"), ...bitRing(["heart"], 8, 62)] }, { go: "vanish", bits: bitRing(["ink"], 7, 34, 5) }]],
    ["jelly", "Wobble", "Goes wherever the current goes.", [{ go: "squish", bits: bitUp(["bubble", "pearl"], 5) }, { go: "loop", bits: [bitSay("wheee")] }]],
    ["puffer", "Sir Puffs", "Easily startled. Sorry in advance.", [{ go: "puff", bits: [bitSay("!!!")] }, { go: "puff", bits: [bitSay("again?!"), ...bitRing(["bubble"], 8, 76)] }]],
    ["crab", "Floppy", "Hermit crab. Lives in 1.44 MB. Also patrols the window.", [{ go: "hide", bits: [bitSay("saving...", .3)] }, { go: "hop", bits: [bitSay("disk full"), ...bitUp(["shell"], 3)] }]],
    ["axolotl", "Lottie", "Always this happy.", [{ go: "hop", bits: bitUp(["heart"], 5) }, { go: "tilt", bits: [bitSay("blub"), ["fish", 50, -30, .3, 3]] }]],
    ["angler", "Watts", "Keeper of the only lamp. Click, then move your mouse.", [{ go: "buzz", bits: [bitSay("lights out")], run: seaLights }]],
    ["chest", "Cache", "Always a hit.", [{ go: "squish", bits: [bitSay("cache hit!"), ...bitUp(["coin", "pearl", "coin"], 7, 3)] }]],
    ["moonjelly", "Luna", "Moon jelly. Wobble's best friend, and the reef's night light.", [{ go: "glow", bits: [["\"glow!", 0, -104, .1], ...bitRing(["pearl"], 8, 70)] }, { go: "hop", bits: bitUp(["jellybaby"], 5, 3) }]]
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

Object.assign(WORLD_SPRITES, {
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
