/* Pixel art for the Defne themes: the floating friends in the side margins,
   the row at the foot of every page, and the cat in the theme menu.
   Each sprite is a grid of characters, one per pixel. Most map to a color in
   FRIEND_INK. Three are special so the friends can move:
     E, N, H  iris, pupil and glint (drop to the face color in a blink)
     F     lowest iris pixel (stays as a closed-eye line in a blink)
     t, T, u  the cat's tail: outline, fur, white tip
   H is the glint in an eye and "." is empty. Colors that must change between light and dark are CSS vars. */

const FRIEND_INK = {
  K: "var(--sp-line)", W: "#FFFFFF", w: "#FFFFFF", L: "#C6D6FF", V: "#6B8CF0", D: "#1B2A63", B: "#9ED8FF",
  P: "#FF9CCB", M: "#FFB3DA", q: "#F27FBC", h: "#E45FA6", g: "#A3ABBF", d: "#7C859C", N: "#1A1440", O: "#FFC24D",
  Y: "#FFE9A8", b: "#6B4238", s: "var(--sp-steam)", S: "var(--sp-star)", U: "#5C8BE8", C: "#CFE6FF",
  p: "var(--sp-pin)", t: "var(--sp-line)", T: "#A3ABBF", u: "#FFFFFF"
};

const FRIENDS = {
  /* Grey and white, big dark eyes, pink collar with a bell. */
  cat: { eye: "#1A1440", face: "g", shut: "N", px: [
    "...KK........KK.....",
    "..KgPK......KPgK....",
    "..KgPPKKKKKKPPgK....",
    "..KgggdgddgdgggK....",
    ".KggggggwwggggggK...",
    ".KgHEggwwwwggHEgK...",
    ".KgEEggwwwwggEEgK...",
    ".KgFFgwwPPwwgFFgK...",
    ".KPPgwwKwwKwwgPPK...",
    "..KgwwwwKKwwwwgK....",
    "...KPPPPYYPPPPK.....",
    "...KggwwwwwwggK..tt.",
    "...KggwwwwwwggK.tuut",
    "...KgwwwwwwwwgKKtTTt",
    "...KgwwKwwKwwgggggK.",
    "....KKKKKKKKKKKKKK.."] },
  catface: { eye: "#1A1440", face: "g", shut: "N", px: [
    "..KK........KK..",
    ".KgPK......KPgK.",
    ".KgPPKKKKKKPPgK.",
    ".KgggdgddgdgggK.",
    "KggggggwwggggggK",
    "KgHEggwwwwggHEgK",
    "KgEEggwwwwggEEgK",
    "KgFFgwwPPwwgFFgK",
    "KPPgwwKwwKwwgPPK",
    ".KgwwwwKKwwwwgK.",
    "..KKKKKKKKKKKK.."] },
  computer: { eye: "#9ED8FF", face: "D", shut: "B", px: [
    "..KKKKKKKKKKKKKKKK..",
    ".KLLLLLLLLLLLLLLLLK.",
    ".KLDDDDDDDDDDDDDDLK.",
    ".KLDDDDDDDDDDDDDDLK.",
    ".KLDDDDEDDDDEDDDDLK.",
    ".KLDDDDFDDDDFDDDDLK.",
    ".KLDDDDDDDDDDDDDDLK.",
    ".KLDPDDBDDDDBDDPDLK.",
    ".KLDDDDDBBBBDDDDDLK.",
    ".KLDDDDDDDDDDDDDDLK.",
    ".KLLLLLLLLLLLLLLLLK.",
    ".KVVVVVVVVVVVVPVVVK.",
    "..KKKKKKKKKKKKKKKK..",
    "......KVVVVVVK......",
    "..KKKKKKKKKKKKKKKK..",
    ".KLVLVLVLVLVLVLVLVK.",
    ".KKKKKKKKKKKKKKKKKK."] },
  chip: { eye: "#1B2A63", face: "C", shut: "D", px: [
    "....p.p.p.p.p....",
    "..KKKKKKKKKKKKK..",
    "..KUUUUUUUUUUUK..",
    "..KUCCCCCCCCCUK..",
    "ppKUCCCCCCCCCUKpp",
    "..KUCCECCCECCUK..",
    "ppKUCCFCCCFCCUKpp",
    "..KUCPCCCCCPCUK..",
    "ppKUCCDCCCDCCUKpp",
    "..KUCCCDDDCCCUK..",
    "ppKUCCCCCCCCCUKpp",
    "..KUUUUUUUUUUUK..",
    "..KKKKKKKKKKKKK..",
    "....p.p.p.p.p...."] },
  mug: { eye: "#1B2A63", face: "M", shut: "D", px: [
    "....s...s......",
    "...s...s.......",
    "....s...s......",
    ".KKKKKKKKKK....",
    ".KbbbbbbbbK....",
    ".KMMMMMMMMKKK..",
    ".KMMEMMEMMKMMK.",
    ".KMMFMMFMMK.KMK",
    ".KMqMDDMqMK.KMK",
    ".KMMMMMMMMKMMK.",
    ".KMMMMMMMMKKK..",
    "..KMMMMMMK.....",
    "...KKKKKK......"] },
  moon: { eye: "#1B2A63", face: "Y", shut: "D", px: [
    "....KKKKK.....",
    "..KKYYYYYK....",
    ".KYYYYYKK.....",
    ".KYYYYK.......",
    "KYYYYYK.......",
    "KYYEYEK.......",
    "KYYFYFYK......",
    "KYPYYYPYK.....",
    "KYYYDDYYYKK.KK",
    ".KYYYYYYYYYKYK",
    ".KYYYYYYYYYYYK",
    "..KYYYYYYYYYK.",
    "...KKYYYYYKK..",
    ".....KKKKK...."] },
  ghost: { eye: "#1B2A63", face: "W", shut: "D", px: [
    "....KKKK....",
    "..KKWWWWKK..",
    ".KWWWWWWWWK.",
    ".KWWEWWEWWK.",
    "KWWWFWWFWWWK",
    "KWPWWWWWWPWK",
    "KWWWWDDWWWWK",
    "KWWWWWWWWWWK",
    "KWWWWWWWWWWK",
    "KWWKWWWWKWWK",
    ".KK.KKKK.KK."] },
  cloud: { eye: "#1B2A63", face: "W", shut: "D", px: [
    "......KKKK......",
    "....KKWWWWK.....",
    "...KWWWWWWWKK...",
    ".KKKWWWWWWWWWK..",
    "KWWWWEWWWEWWWWK.",
    "KWWWWFWWWFWWWWWK",
    "KWWWPWDDDWPWWWWK",
    "KWWWWWWWWWWWWWWK",
    ".KKKKKKKKKKKKKK."] },
  letter: { px: [
    "KKKKKKKKKKKKKKKK",
    "KLWWWWWWWWWWWWLK",
    "KWLWWWWWWWWWWLWK",
    "KWWLWWWWWWWWLWWK",
    "KWWWLWPWWPWLWWWK",
    "KWWWWPPPPPPWWWWK",
    "KWWWWPPPPPPWWWWK",
    "KWWWWWPPPPWWWWWK",
    "KWWWWWWPPWWWWWWK",
    "KWWWWWWWWWWWWWWK",
    "KKKKKKKKKKKKKKKK"] },
  heart: { px: [
    ".PP.PP.",
    "PWPPPPh",
    "PPPPPPh",
    ".PPPPh.",
    "..PPh..",
    "...h..."] },
  star: { px: [
    "...S...",
    "...S...",
    "..SSS..",
    "SSSWSSS",
    "..SSS..",
    "...S...",
    "...S..."] },
  /* Props for the click surprises. */
  sun: { px: [
    "........O........",
    "..O.....O.....O..",
    "...O.........O...",
    "......OOOOO......",
    "....OOYYYYYOO....",
    "....OYYYYYYYO....",
    "...OYYYYYYYYYO...",
    "...OYYYYYYYYYO...",
    "OO.OYYYYYYYYYO.OO",
    "...OYYYYYYYYYO...",
    "...OYYYYYYYYYO...",
    "....OYYYYYYYO....",
    "....OOYYYYYOO....",
    "......OOOOO......",
    "...O.........O...",
    "..O.....O.....O..",
    "........O........"] },
  arrow: { px: [
    "h.h...........VV...",
    ".h.h...........VV..",
    "..VVVVVVVVVVVVVVVVV",
    ".h.h...........VV..",
    "h.h...........VV..."] },
  zero: { px: [".pp.", "p..p", "p..p", "p..p", ".pp."] },
  one: { px: [".p.", "pp.", ".p.", ".p.", "ppp"] },
  bolt: { px: ["..OO", ".OO.", "OOOO", ".OO.", "OO.."] },
  puff: { px: [".sss.", "sssss", ".sss."] }
};

/* One sprite as SVG. Its size in CSS pixels is set by --w, --h and --z (the
   zoom), so a media query can shrink every friend by whole pixels. */
function friendSVG(name) {
  const f = FRIENDS[name], w = f.px[0].length, h = f.px.length;
  let still = "", eyes = "", tail = "";
  f.px.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === ".") return;
    const dot = ink => `<rect x="${x}" y="${y}" width="1" height="1" style="fill:${ink}"/>`;
    if ("ENHF".includes(c)) {
      still += dot(FRIEND_INK["F" === c ? f.shut : f.face]);
      eyes += dot(c === "N" ? FRIEND_INK.N : c === "H" ? FRIEND_INK.W : f.eye);
    } else if (c === "t" || c === "T" && x > 14 || c === "u") tail += dot(FRIEND_INK[c]);
    else still += dot(FRIEND_INK[c]);
  }));
  return `<svg class="friend" aria-hidden="true" focusable="false" shape-rendering="crispEdges" viewBox="0 0 ${w} ${h}" style="--w:${w};--h:${h}">${still}${tail ? `<g class="friend-tail">${tail}</g>` : ""}${eyes ? `<g class="friend-eyes">${eyes}</g>` : ""}</svg>`;
}

/* [sprite, side, top in % of the window, position across the margin in %, wide screens only] */
const FRIEND_SPOTS = [
  ["computer", "l", 14, 50], ["heart", "l", 33, 30], ["mug", "l", 45, 55], ["star", "l", 62, 70],
  ["cat", "l", 74, 50], ["heart", "l", 92, 75],
  ["moon", "r", 13, 50], ["star", "r", 31, 70], ["chip", "r", 41, 48], ["heart", "r", 60, 30],
  ["ghost", "r", 70, 55], ["star", "r", 90, 35],
  ["cloud", "l", 27, 80, true], ["letter", "l", 60, 22, true], ["star", "l", 88, 25, true],
  ["cloud", "r", 26, 20, true], ["letter", "r", 57, 80, true], ["heart", "r", 86, 80, true]
];

/* Builds the friends once, on first use of a Defne theme. CSS hides them in the others. */
function buildFriends() {
  if (document.getElementById("friends")) return;
  const rail = side => `<div class="friend-rail ${side}">` + FRIEND_SPOTS.map((s, i) => s[1] !== side ? "" :
    `<div class="friend-spot${s[4] ? " wide" : ""}" style="top:${s[2]}%;left:${s[3]}%"><div class="friend-bob b${i % 3}" data-friend="${s[0]}" style="animation-delay:-${(i * 1.7).toFixed(1)}s">${friendSVG(s[0])}</div></div>`).join("") + "</div>";
  const box = document.createElement("div");
  box.id = "friends";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = rail("l") + rail("r");
  const row = document.createElement("div");
  row.className = "friend-row";
  row.setAttribute("aria-hidden", "true");
  row.innerHTML = ["moon", "cat", "heart", "computer", "mug", "chip", "heart", "ghost"].map((n, i) =>
    `<div class="friend-bob b${i % 3} small" data-friend="${n}" style="animation-delay:-${(i * 1.1).toFixed(1)}s">${friendSVG(n)}</div>`).join("");
  document.body.append(box, row);
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-friend]");
    if (el) pokeFriend(el);
  });
}

/* ---------- Click surprises ----------
   A click adds a layer of props over the friend (or behind it) and a go-<name>
   class for the friend's own move, then clears both. Each prop is
   [sprite or "text", end x, end y, delay in s, zoom], in CSS pixels from the
   friend's center. It flies there from the center and fades. */
const FRIEND_FX = {
  cat: [["heart", -36, -58, 0, 2], ["heart", 0, -62, .15, 3], ["heart", 36, -60, .3, 2], ["heart", -16, -78, .5, 2], ["heart", 20, -84, .65, 2]],
  mug: [["puff", -14, -58, 0, 3], ["puff", 6, -74, .2, 3], ["puff", -4, -92, .4, 2], ["heart", 18, -66, .5, 2]],
  moon: [["star", -40, -30, 0, 2], ["star", 38, -38, .2, 2], ["star", 42, 22, .4, 2], ["\"zzz", 46, -56, .3]],
  chip: [["bolt", -44, -36, 0, 3], ["one", 44, -40, .1, 3], ["zero", -48, 26, .2, 3], ["bolt", 46, 28, .3, 3], ["zero", 4, -60, .35, 3], ["one", -6, 56, .45, 3]],
  ghost: [["\"boo!", 0, -70, .35]],
  star: [["star", -34, -34, 0, 2], ["star", 34, -34, 0, 2], ["star", -34, 34, 0, 2], ["star", 34, 34, 0, 2], ["star", 0, -50, .15, 1], ["star", 0, 50, .15, 1]],
  letter: [["heart", 0, -62, .1, 4], ["heart", -36, -50, .35, 2], ["heart", 36, -52, .5, 2]],
  heart: [], cloud: [], computer: []
};
const FRIEND_FX_MS = 2200;

/* The computer switches off, then boots: dark screen, one bright line, "HI!", and its face again. */
function bootSVG() {
  const dots = ["B..B.BBB.B", "B..B..B..B", "BBBB..B..B", "B..B..B...", "B..B.BBB.B"].map((r, y) => [...r].map((c, x) =>
    c === "B" ? `<rect x="${x + 5}" y="${y + 3}" width="1" height="1"/>` : "").join("")).join("");
  return `<svg class="friend fx-boot" shape-rendering="crispEdges" viewBox="0 0 20 17" style="--w:20;--h:17"><rect class="fx-off" x="3" y="2" width="14" height="8"/><rect class="fx-line" x="3" y="6" width="14" height="1"/><g class="fx-hi">${dots}</g></svg>`;
}

function pokeFriend(el) {
  const name = el.dataset.friend;
  if (!FRIEND_FX[name] || el.classList.contains("poked")) return;
  const layer = (cls, html) => {
    const d = document.createElement("div");
    d.className = "friend-fx " + cls;
    d.innerHTML = html;
    return d;
  };
  const front = layer("front", FRIEND_FX[name].map(([what, x, y, delay, zoom]) =>
    `<span class="fx-bit" style="--x:${x}px;--y:${y}px;--z:${zoom || 1};animation-delay:${delay}s">${what[0] === '"' ? `<b>${what.slice(1)}</b>` : friendSVG(what)}</span>`).join("") +
    (name === "computer" ? bootSVG() : ""));
  const back = layer("back", name === "cloud" ? `<span class="fx-sun">${friendSVG("sun")}</span>` : name === "heart" ? `<span class="fx-arrow">${friendSVG("arrow")}</span>` : "");
  el.prepend(back);
  el.append(front);
  el.classList.add("poked", "go-" + name);
  setTimeout(() => { back.remove(); front.remove(); el.classList.remove("poked", "go-" + name); }, FRIEND_FX_MS);
}
