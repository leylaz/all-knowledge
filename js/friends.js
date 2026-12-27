/* Pixel art for the Defne themes: the floating friends in the side margins,
   the row at the foot of every page, and the cat in the theme menu.
   Each sprite is a grid of characters, one per pixel. Most map to a color in
   FRIEND_INK. Three are special so the friends can move:
     E, N, H  iris, pupil and glint (drop to the face color in a blink)
     F     lowest iris pixel (stays as a closed-eye line in a blink)
     t, T, u  the cat's tail: outline, fur, white tip
   "." is empty. Colors that must change between light and dark are CSS vars. */

const FRIEND_INK = {
  K: "var(--sp-line)", W: "#FFFFFF", w: "#FFFFFF", L: "#CDBFFF", V: "#8B6FE8", D: "#241B63", B: "#9ED8FF",
  P: "#FF9CCB", M: "#FFB3DA", q: "#F27FBC", h: "#E45FA6", g: "#A3ABBF", d: "#7C859C", N: "#1B2A5C",
  Y: "#FFE9A8", b: "#6B4238", s: "var(--sp-steam)", S: "var(--sp-star)", U: "#5C8BE8", C: "#CFE6FF",
  p: "var(--sp-pin)", t: "var(--sp-line)", T: "#A3ABBF", u: "#FFFFFF"
};

const FRIENDS = {
  /* Grey and white, blue eyes. */
  cat: { eye: "#4DB5FF", face: "g", shut: "K", px: [
    "..KK........KK......",
    ".KgPK......KPgK.....",
    ".KgPPKKKKKKPPgK.....",
    ".KgggdgddgdgggK.....",
    ".KgHEEgddgHEEgK.....",
    ".KgENEgwwgENEgK.....",
    ".KgFFFgwwgFFFgK.....",
    ".KPgwwwPPwwwgPK.....",
    ".KgwwwKwwKwwwgK.....",
    "..KgwwwKKwwwgK...tt.",
    "..KggwwwwwwggK..tuut",
    "..KggwwwwwwggK..tTTt",
    "..KggwwwwwwggKKtTTt.",
    "..KgwwKwwKwwgTTTTK..",
    "...KKKKKKKKKKKKKK..."] },
  catface: { eye: "#4DB5FF", face: "g", shut: "K", px: [
    ".KK........KK.",
    "KgPK......KPgK",
    "KgPPKKKKKKPPgK",
    "KgggdgddgdgggK",
    "KgHEEgddgHEEgK",
    "KgENEgwwgENEgK",
    "KgFFFgwwgFFFgK",
    "KPgwwwPPwwwgPK",
    "KgwwwKwwKwwwgK",
    ".KgwwwKKwwwgK.",
    "..KKKKKKKKKK.."] },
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
  chip: { eye: "#241B63", face: "C", shut: "D", px: [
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
  mug: { eye: "#241B63", face: "M", shut: "D", px: [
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
  moon: { eye: "#241B63", face: "Y", shut: "D", px: [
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
  ghost: { eye: "#241B63", face: "W", shut: "D", px: [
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
  cloud: { eye: "#241B63", face: "W", shut: "D", px: [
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
    "...S..."] }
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
    `<div class="friend-spot${s[4] ? " wide" : ""}" style="top:${s[2]}%;left:${s[3]}%"><div class="friend-bob b${i % 3}" style="animation-delay:-${(i * 1.7).toFixed(1)}s">${friendSVG(s[0])}</div></div>`).join("") + "</div>";
  const box = document.createElement("div");
  box.id = "friends";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = rail("l") + rail("r");
  const row = document.createElement("div");
  row.className = "friend-row";
  row.setAttribute("aria-hidden", "true");
  row.innerHTML = ["moon", "cat", "heart", "computer", "mug", "chip", "heart", "ghost"].map((n, i) =>
    `<div class="friend-bob b${i % 3} small" style="animation-delay:-${(i * 1.1).toFixed(1)}s">${friendSVG(n)}</div>`).join("");
  document.body.append(box, row);
}
