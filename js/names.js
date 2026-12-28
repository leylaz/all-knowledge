/* The names hidden in the themes: Mili (js/worlds/sky.js) and
   Mavi, the Defne cat (js/friends.js). One pixel font, 9 rows tall, and the
   helpers they share. The l has a foot, so it can't pass for an i.
   No DOM access at the top level. */

const NAME_FONT = {
  M: [".......", ".......", "XX...XX", "XXX.XXX", "XXXXXXX", "XX.X.XX", "XX...XX", "XX...XX", "XX...XX"],
  i: ["..", "XX", "XX", "..", "XX", "XX", "XX", "XX", "XX"],
  l: ["XX..", "XX..", "XX..", "XX..", "XX..", "XX..", "XX..", "XXXX", ".XXX"],
  a: [".....", ".....", ".....", ".....", ".XXX.", "...XX", ".XXXX", "XX.XX", ".XXXX"],
  v: [".....", ".....", ".....", ".....", "XX.XX", "XX.XX", "XX.XX", ".XXX.", "..X.."]
};

/* A word as 9 strings of "X" and ".". */
const nameRows = word => NAME_FONT.M.map((_, y) => [...word].map(c => NAME_FONT[c][y]).join(".."));

const nameRect = (x, y, w, h, ink) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" style="fill:${ink}"/>`;

/* Rows of "X" as rects at (dx, dy). */
const nameDots = (rows, dx, dy, ink) => rows.map((r, y) => [...r].map((c, x) => c === "X" ? nameRect(x + dx, y + dy, 1, 1, ink) : "").join("")).join("");

/* A sprite-sized SVG for a drawing of w by h pixels. */
const nameSVG = (cls, w, h, art) => `<svg class="friend ${cls}" shape-rendering="crispEdges" viewBox="0 0 ${w} ${h}" style="--w:${w};--h:${h}">${art}</svg>`;

/* The small font of the speech bubbles, 7 rows tall. */
const SAY_FONT = {
  H: ["X...X", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
  D: ["XXXX.", "X...X", "X...X", "X...X", "X...X", "X...X", "XXXX."],
  S: [".XXXX", "X....", "X....", ".XXX.", "....X", "....X", "XXXX."],
  A: [".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
  i: ["X", ".", "X", "X", "X", "X", "X"],
  a: ["....", "....", ".XX.", "...X", ".XXX", "X..X", ".XXX"],
  b: ["X...", "X...", "XXX.", "X..X", "X..X", "X..X", "XXX."],
  l: ["X.", "X.", "X.", "X.", "X.", "X.", ".X"],
  e: ["....", "....", ".XX.", "X..X", "XXXX", "X...", ".XXX"],
  f: [".XX", "X..", "XXX", "X..", "X..", "X..", "X.."],
  m: [".....", ".....", "XXXX.", "X.X.X", "X.X.X", "X.X.X", "X.X.X"],
  n: ["....", "....", "XXX.", "X..X", "X..X", "X..X", "X..X"],
  r: ["...", "...", "X.X", "XX.", "X..", "X..", "X.."],
  s: ["....", "....", ".XXX", "X...", ".XX.", "...X", "XXX."],
  h: ["X...", "X...", "XXX.", "X..X", "X..X", "X..X", "X..X"],
  M: ["X...X", "XX.XX", "X.X.X", "X.X.X", "X...X", "X...X", "X...X"],
  o: ["....", "....", ".XX.", "X..X", "X..X", "X..X", ".XX."],
  w: [".....", ".....", "X...X", "X...X", "X.X.X", "X.X.X", ".X.X."],
  "!": ["X", "X", "X", "X", "X", ".", "X"],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
  "♥": [".......", ".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."]
};
/* Each greeting ends with its own face, 9 rows tall: X is the text's ink, and SAY_INK has the colors. */
const SAY_FACES = {
  /* a cat: whiskers, a pink nose and happy eyes */
  "Hi Defne": ["..X...........................X..", ".X.............................X.", "X.........X...........X.........X", "X...PPP..X.X...hhh...X.X..PPP...X", "X.......X...X...h...X...X.......X", "X...PPP.......X.X.X.......PPP...X", "X..............X.X..............X", ".X.............................X.", "..X...........................X.."],
  /* arms up, eyes squeezed shut, laughing */
  "Hi Srish": ["X.....X.......................X.....X", "X....X..XX.................XX..X....X", ".X..X.....X...............X.....X..X.", ".X..X......X....XXXXX....X......X..X.", "..X.X.....X.....XhhhX.....X.....X.X..", "....X...XX...PP.XhPhX.PP...XX...X....", "....X........PP..XXX..PP........X....", ".....X.........................X.....", "......X.......................X......"],
  /* curly eyes, rosy cheeks and a bow */
  "Hi Annabelle": ["..X...........................Xhh...hh", ".X...XX..................XX....hPh.hPh", "X...X..X................X..X...hPPhPPh", "X....XX..................XX....hPh.hPh", "X...X.X.X...............X.X.X..hh...hh", "X...X..X..PPP.X.X.X.PPP.X..X....X.....", "X....XX.X.PPP..X.X..PPP..XX.X...X.....", ".X.............................X......", "..X...........................X......."],
  /* three emojis: heart eyes, a tulip and a turtle */
  "Hi Mom": ["...YYYYY.....P..P..P.............", ".YYYYYYYYY...PP.P.PP......GGGG...", "YRYRYYYRYRY..PPPhPPP.....GgGGgG..", "YRRRYYYRRRY..PPhhhPP..LL.GGggGGG.", "YYRYYYYYRYY...PPhPP...LXLGgGGgGG.", "YYYYYYYYYYY.....G.....LLLGGGGGGGL", "YYXYYYYYXYY..G..G..G....LLLLLLLL.", ".YYXXXXXYY....GGGGG.....LL...LL..", "...YYYYY........G................"],
  /* a flower, a happy cream cat and a star */
  "Hi Annie": ["..........X.........X..........", ".PP.PP...XCX.......XCX.....Y...", "PPPhPPP..XCCXXXXXXXCCX.....Y...", "PPhYhPP..XCCCCCCCCCCCX....YYY..", ".hYYYh...XCCXCCCCCXCCX..YYYYYYY", "PPhYhPP..XCXCXCCCXCXCX...YYYYY.", "PPPhPPP..XPPCCChCCCPPX...YY.YY.", ".PP.PP...XPCCCXCXCCCPX..YY...YY", "..........XXXXXXXXXXX.........."]
};
const SAY_INK = { X: "#1B2A63", C: "#FBE6C0", P: "#FF9CCB", h: "#E45FA6", Y: "#FFC94D", R: "#EE5D67", G: "#3FA672", g: "#2F7A56", L: "#8FDDA9" };
/* Greetings with the face on a second line, in a bubble small enough to stay in
   the side margin, off the page's text. */
const SAY_STACKED = ["Hi Annabelle", "Hi Mom", "Hi Annie"];
const SAY_MS = 2000, sayTime = text => SAY_FACES[text] ? 3400 : SAY_MS;   /* longer with a face, to see it */

/* A pixel speech bubble above and to the right of a friend, on the same kind of
   grid as the sprites. The words type themselves, and the tail's tip points
   back down at the friend. Near the window's edge the bubble slides left while
   the tail stays put. It plays alone: the friend's surprise starts sayTime later. */
function friendSays(el, text, ms = sayTime(text)) {
  const line = "var(--sp-line)", face = SAY_FACES[text], stacked = SAY_STACKED.includes(text);
  const glyphs = [...text + " "].map(c => SAY_FONT[c]).concat(face ? [face, SAY_FONT[" "]] : [], [SAY_FONT["♥"]]);
  const wide = gs => gs.reduce((n, g) => n + g[0].length + 1, -1), turn = stacked ? glyphs.indexOf(face) : glyphs.length;
  const w = Math.max(wide(glyphs.slice(0, turn)), wide(glyphs.slice(turn))) + 10, h = stacked ? 25 : 15, r = el.getBoundingClientRect(), gap = 10;
  /* Stacked: as big as the margin allows, in half steps, and it ends inside the margin or just past the friend. */
  const rail = stacked && el.closest(".friend-rail"), room = rail && rail.getBoundingClientRect();
  /* In Meet the Cast, Anthí's and Panda Meen's go between the scroll's title and its count. */
  const top = ["Hi Annie", "Hi Kate "].includes(text) && el.closest(".scroll"), from = top ? top.querySelector(".scroll-title").getBoundingClientRect().right + 6 : 0, to = top ? top.querySelector(".scroll-count").getBoundingClientRect().left - 6 : 0;
  const z = !stacked ? 3 : rail ? Math.max(1.25, Math.min(3, Math.floor(2 * (room.width + 6) / w) / 2)) : top ? Math.max(1, Math.min(2, Math.floor(4 * (to - from) / (w + 2)) / 4)) : 2;
  const end = Math.min(document.documentElement.clientWidth, !stacked ? Infinity : rail ? room.right : top ? Math.max(r.right + 18, from + (w + 2) * z) : r.right + 18);
  const over = r.left + r.width / 2 + gap + (w + 2) * z + 6 - end;
  const slid = 2 - Math.max(0, Math.min(w - 11, Math.ceil(over / z)));
  const x0 = stacked ? Math.min(2, Math.max(slid, Math.ceil((4 - r.left - r.width / 2 - gap) / z))) : slid;   /* nor off the left edge */
  /* Stepped corners: how far each row is cut in from the sides. */
  const cut = y => Math.max(0, 2 - Math.min(y, h - 1 - y));
  let art = "";
  for (let y = 0; y < h; y++) art += nameRect(x0 + cut(y), y, w - 2 * cut(y), 1, line);
  for (let y = 1; y < h - 1; y++) { const c = Math.max(1, cut(y) + (y === 1 || y === h - 2 ? 1 : 0)); art += nameRect(x0 + c, y, w - 2 * c, 1, y > h - 4 ? "#C6D6FF" : "#FFFFFF"); }
  ["...KLLLK", "..KLLLK.", ".KLLKK..", "KLKK....", "KK......"].forEach((row, i) => [...row].forEach((c, x) => { if (c !== ".") art += nameRect(x, h - 1 + i, 1, 1, c === "K" ? line : "#C6D6FF"); }));
  let x = x0 + 5, down = 0;
  glyphs.forEach((g, i) => {
    if (i === turn) { x = x0 + Math.round((w - wide(glyphs.slice(turn))) / 2); down = 10; }
    const heart = i === glyphs.length - 1;
    const ink = g === face ? g.map((row, gy) => [...row].map((c, gx) => c === "." ? "" : nameRect(x + gx, gy + 3 + down, 1, 1, SAY_INK[c])).join("")).join("") : nameDots(g, x, 4 + down, heart ? "#E45FA6" : SAY_INK.X);
    art += `<g class="says-key${g === face ? " says-face" : heart ? " says-heart" : ""}" style="animation-delay:${(.2 + i * .07).toFixed(2)}s">${ink}</g>`;
    x += g[0].length + 1;
  });
  el.querySelectorAll(".friend-says").forEach(b => b.remove());
  const b = document.createElement("div");
  b.className = "friend-says";
  b.style.cssText = `--z:${z};--ms:${ms}ms;left:calc(50% + ${gap}px)`;
  b.innerHTML = nameSVG("", w + 2, h + 4, art);
  el.append(b);
  setTimeout(() => b.remove(), ms);
}

/* Says the friend's line, if it has one, and only then runs its surprise.
   "poked" holds further clicks back meanwhile. */
function sayThen(el, text, play) {
  if (!text) { play(); return; }
  el.classList.add("poked");
  friendSays(el, text);
  setTimeout(() => { el.classList.remove("poked"); if (el.isConnected) play(); }, sayTime(text));
}

/* Keeps a surprise inside the window and below the header: half is its half
   width, up how far it reaches above the friend's center, in CSS pixels. */
function nameFit(d, el, half, up) {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, top = r.top + r.height / 2 - up;
  const head = Math.max(0, document.querySelector("header.top").getBoundingClientRect().bottom), W = document.documentElement.clientWidth;
  d.style.marginLeft = Math.max(half + 6 - x, Math.min(0, W - half - 6 - x)) + "px";
  d.style.marginTop = Math.max(0, head - top) + "px";
}
