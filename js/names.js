/* The names hidden in the themes: Mili (js/worlds/sky.js and bakery.js) and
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
  i: ["X", ".", "X", "X", "X", "X", "X"],
  e: ["....", "....", ".XX.", "X..X", "XXXX", "X...", ".XXX"],
  f: [".XX", "X..", "XXX", "X..", "X..", "X..", "X.."],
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
const SAY_MS = 2000;

/* A pixel speech bubble above and to the right of a friend, on the same kind of
   grid as the sprites. The words type themselves, and the tail's tip points
   back down at the friend. Near the window's edge the bubble slides left while
   the tail stays put. It plays alone: the friend's surprise starts SAY_MS later. */
function friendSays(el, text, ms = SAY_MS) {
  const z = 3, line = "var(--sp-line)", glyphs = [...text + " ♥"].map(c => SAY_FONT[c]);
  const w = glyphs.reduce((n, g) => n + g[0].length + 1, -1) + 10, h = 15, r = el.getBoundingClientRect(), gap = 10;
  const over = r.left + r.width / 2 + gap + (w + 2) * z + 6 - document.documentElement.clientWidth;
  const x0 = 2 - Math.max(0, Math.min(w - 11, Math.ceil(over / z)));
  /* Stepped corners: how far each row is cut in from the sides. */
  const cut = y => Math.max(0, 2 - Math.min(y, h - 1 - y));
  let art = "";
  for (let y = 0; y < h; y++) art += nameRect(x0 + cut(y), y, w - 2 * cut(y), 1, line);
  for (let y = 1; y < h - 1; y++) { const c = Math.max(1, cut(y) + (y === 1 || y === h - 2 ? 1 : 0)); art += nameRect(x0 + c, y, w - 2 * c, 1, y > h - 4 ? "#C6D6FF" : "#FFFFFF"); }
  ["...KLLLK", "..KLLLK.", ".KLLKK..", "KLKK....", "KK......"].forEach((row, i) => [...row].forEach((c, x) => { if (c !== ".") art += nameRect(x, h - 1 + i, 1, 1, c === "K" ? line : "#C6D6FF"); }));
  let x = x0 + 5;
  glyphs.forEach((g, i) => {
    const heart = i === glyphs.length - 1;
    art += `<g class="says-key${heart ? " says-heart" : ""}" style="animation-delay:${(.2 + i * .07).toFixed(2)}s">${nameDots(g, x, 4, heart ? "#E45FA6" : "#1B2A63")}</g>`;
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
  setTimeout(() => { el.classList.remove("poked"); if (el.isConnected) play(); }, SAY_MS);
}

/* Keeps a surprise inside the window and below the header: half is its half
   width, up how far it reaches above the friend's center, in CSS pixels. */
function nameFit(d, el, half, up) {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, top = r.top + r.height / 2 - up;
  const head = Math.max(0, document.querySelector("header.top").getBoundingClientRect().bottom), W = document.documentElement.clientWidth;
  d.style.marginLeft = Math.max(half + 6 - x, Math.min(0, W - half - 6 - x)) + "px";
  d.style.marginTop = Math.max(0, head - top) + "px";
}
