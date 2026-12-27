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

/* Keeps a surprise inside the window and below the header: half is its half
   width, up how far it reaches above the friend's center, in CSS pixels. */
function nameFit(d, el, half, up) {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, top = r.top + r.height / 2 - up;
  const head = Math.max(0, document.querySelector("header.top").getBoundingClientRect().bottom), W = document.documentElement.clientWidth;
  d.style.marginLeft = Math.max(half + 6 - x, Math.min(0, W - half - 6 - x)) + "px";
  d.style.marginTop = Math.max(0, head - top) + "px";
}
