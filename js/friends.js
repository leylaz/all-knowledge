/* Pixel art for the Defne theme: the floating friends in the side margins,
   the row at the foot of every page, and the blueberry in the theme menu.
   Each sprite is a grid of characters, one per pixel. Most map to a color in
   FRIEND_INK. Three are special so the friends can move:
     E, N, H  iris, pupil and glint (drop to the face color in a blink)
     F     lowest iris pixel (stays as a closed-eye line in a blink)
     t, T, u  the cat's tail: outline, fur, white tip
   H is the glint in an eye and "." is empty. Colors that must change between light and dark are CSS vars. */

const FRIEND_INK = {
  K: "var(--sp-line)", W: "#FFFFFF", w: "#FFFFFF", L: "#C6D6FF", V: "#6B8CF0", D: "#1B2A63", B: "#9ED8FF",
  P: "#FF9CCB", M: "#FFB3DA", q: "#F27FBC", h: "#E45FA6", g: "#A3ABBF", d: "#7C859C", N: "#1A1440", O: "#FFC24D",
  Y: "#FFE9A8", b: "#6B4238", s: "var(--sp-steam)", S: "var(--sp-star)", U: "#5C8BE8", c: "#2F6BFF", C: "#CFE6FF",
  p: "var(--sp-pin)", t: "var(--sp-line)", T: "#A3ABBF", u: "#FFFFFF"
};

const FRIENDS = {
  /* A grey and white boy: small round head, big dark eyes, blue collar with a bell. */
  cat: { eye: "#1A1440", face: "g", shut: "N", px: [
    ".K........K.....",
    "KgK......KgK....",
    "KPgKKKKKKgPK....",
    "KgggdggdgggK....",
    "KggggwwggggK....",
    "KgHEgwwgHEgK....",
    "KgEEgwwgEEgK....",
    "KgFFwPPwFFgK....",
    "KgPwwddwwPgK....",
    ".KwwwwwwwwK.....",
    "..KccccccK......",
    "..KgwYYwgK...tt.",
    ".KggwwwwggK.tuut",
    ".KgwwwwwwgKKtTTt",
    ".KgwKwwKwgggggK.",
    "..KKKKKKKKKKKK.."] },
  /* The Defne icon in the theme menu. */
  blueberry: { px: [
    "...KKKKKK...",
    "..KVDVVDVK..",
    ".KVVDDDDVVK.",
    "KVVDDDDDDVUK",
    "KVCCVDDVVVUK",
    "KVCVVVVVVVUK",
    "KVVVVVVVVVUK",
    "KVVVVVVVVUUK",
    ".KVVVVVVUUK.",
    "..KUUUUUUK..",
    "...KKKKKK..."] },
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
  sun: { eye: "#1B2A63", face: "Y", shut: "D", px: [
    "........O........",
    "..O.....O.....O..",
    "...O.........O...",
    "......OOOOO......",
    "....OOYYYYYOO....",
    "....OYYYYYYYO....",
    "...OYYYYYYYYYO...",
    "...OYYEYYYEYYO...",
    "OO.OYYFYYYFYYO.OO",
    "...OYPYDYDYPYO...",
    "...OYYYYDYYYYO...",
    "....OYYYYYYYO....",
    "....OOYYYYYOO....",
    "......OOOOO......",
    "...O.........O...",
    "..O.....O.....O..",
    "........O........"] },
  rainbow: { px: [
    ".......PPPPPPPP.......",
    ".....PPPPPPPPPPPP.....",
    "...PPPOOOOOOOOOOPPP...",
    "..PPOOOYYYYYYYYOOOPP..",
    ".PPOOYYYBBBBBBYYYOOPP.",
    ".PPOYYBBBVVVVBBBYYOPP.",
    "PPOOYBBVVV..VVVBBYOOPP",
    "PPOYYBVV......VVBYYOPP",
    "PPOYBBV........VBBYOPP",
    "PPOYBVV........VVBYOPP"] },
  drop: { px: ["U", "U", "V"] },
  fish: { eye: "#1A1440", face: "B", shut: "K", px: [
    "..KKKK..K",
    ".KBBBBKKB",
    "KBNBBBBBB",
    ".KBBBBKKB",
    "..KKKK..K"] },
  yarn: { px: [
    "..KKKKK..",
    ".KPPhPPK.",
    "KPhPPhPPK",
    "KhPPhPPhK",
    "KPPhPPhPK",
    "KPhPPhPPK",
    ".KPPhPPK.",
    "..KKKKK.."] },
  cookie: { px: [
    ".KKKKK.",
    "KOObOOK",
    "KObOOOK",
    "KOOOObK",
    "KObOOOK",
    ".KKKKK."] },
  /* The industry stack's layers. */
  package: { px: [
    "...KKKKKKKKKK..",
    "..KYYYPPYYYYKK.",
    ".KYYYPPYYYYKOK.",
    "KKKKKKKKKKKOOK.",
    "KOOOPPPOOOKOOK.",
    "KOOOPPPOOOKOOK.",
    "KOOOPPPOOOKOOK.",
    "KOOOOOOOOOKOK..",
    "KOOOOOOOOOKK...",
    "KKKKKKKKKKK...."] },
  stepper: { px: [
    "..KKKKKKKKK..",
    "..KLLLLLPLK..",
    "..KVVVVVVVK..",
    "...KKVVVKK...",
    "....KKKKK....",
    "......P......",
    "......P......",
    ".....PPP.....",
    ".KKKKKKKKKKK.",
    "KCCCCPPPCCCCK",
    ".KKKKKKKKKKK.",
    "...KKKKKKK..."] },
  factory: { px: [
    "..ss...ss.....",
    ".ss...ss......",
    ".KKK..KKK.....",
    ".KPK..KPK.....",
    ".KWK..KWK.....",
    ".KPK..KPK.KKKK",
    "KKKKKKKKKKKLLK",
    "KVVVVVVVVVVVVK",
    "KVYYVYYVYYVYYK",
    "KVYYVYYVYYVYYK",
    "KVVVVVVVVVVVVK",
    "KKKKKKKKKKKKKK"] },
  waves: { px: [
    "KKKKKKKKKKKKKKK",
    "KLLLLLLLLLLLPLK",
    "KKKKKKKKKKKKKKK",
    "KDDDDDDDDDDDDDK",
    "KDBBBDDBBBDDBBK",
    "KDBDBDDBDBDDBDK",
    "KBBDBBBBDBBBBDK",
    "KDDDDDDDDDDDDDK",
    "KDDPPPPPDDDPPPK",
    "KPPPDDDPPPPPDDK",
    "KDDDDDDDDDDDDDK",
    "KKKKKKKKKKKKKKK"] },
  brick: { px: [
    "..KKKK..KKKK..",
    "..KCBK..KCBK..",
    "KKKBBKKKKBBKKK",
    "KCCCCCCCCCCCCK",
    "KCBBBBBBBBBBVK",
    "KCBBBBBBBBBBVK",
    "KCBBBBBBBBBBVK",
    "KVVVVVVVVVVVVK",
    "KKKKKKKKKKKKKK"] },
  crystal: { px: [
    ".....KK.....",
    "....KWBK....",
    "...KWCBBK...",
    "...KWCBBKKK.",
    ".KKKCCBVKPPK",
    "KWMKCCBVKPqK",
    "KMPKCCBVPPqK",
    "KMPPCCBVPqqK",
    "KMPPCCBVPqqK",
    ".KKKKKKKKKK."] },
  coin: { px: [
    "..KKKK..",
    ".KYYYYK.",
    "KYYOOYOK",
    "KYOYYOOK",
    "KYOYYOOK",
    "KYYOOYOK",
    ".KOOOOK.",
    "..KKKK.."] },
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
    } else if (c === "t" || c === "T" || c === "u") tail += dot(FRIEND_INK[c]);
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

/* Builds the friends of the Defne theme, or of the world that is on. CSS
   hides the ones in the margins on a narrow window. */
function buildFriends() {
  const world = document.documentElement.getAttribute("data-world"), of = world || "defne", old = document.getElementById("friends");
  if (old && old.dataset.of === of) return;
  document.querySelectorAll("#friends, .friend-row").forEach(e => e.remove());
  const own = world && worldFriends(world);
  const rail = side => `<div class="friend-rail ${side}">` + FRIEND_SPOTS.map((s, i) => s[1] !== side ? "" :
    `<div class="friend-spot${s[4] ? " wide" : ""}" style="top:${s[2]}%;left:${s[3]}%"><div class="friend-bob b${i % 3}" data-friend="${s[0]}" style="animation-delay:-${(i * 1.7).toFixed(1)}s">${friendSVG(s[0])}</div></div>`).join("") + "</div>";
  const box = document.createElement("div");
  box.id = "friends";
  box.setAttribute("aria-hidden", "true");
  box.dataset.of = of;
  box.innerHTML = own ? own.rails : rail("l") + rail("r");
  const row = document.createElement("div");
  row.className = "friend-row";
  row.setAttribute("aria-hidden", "true");
  row.innerHTML = own ? own.row : ["moon", "cat", "heart", "computer", "cloud", "mug", "letter", "chip", "heart", "ghost"].map((n, i) =>
    `<div class="friend-bob b${i % 3} small" data-friend="${n}" style="animation-delay:-${(i * 1.1).toFixed(1)}s">${friendSVG(n)}</div>`).join("");
  document.body.append(box, row);
  if (buildFriends.ready) return;
  buildFriends.ready = true;
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-friend]");
    if (el) pokeFriend(el);
  });
  /* Now and then a cloud rains by itself, unless movement is off. */
  setInterval(() => {
    const root = document.documentElement;
    if (document.hidden || !root.getAttribute("data-theme").startsWith("defne") || root.classList.contains("friends-still") ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const clouds = [...document.querySelectorAll('[data-friend="cloud"]')].filter(c => c.offsetParent !== null);
    if (clouds.length) pokeFriend(clouds[Math.floor(Math.random() * clouds.length)], 1);
  }, 24000);
}

/* ---------- Click surprises ----------
   Each friend has a few surprises, and every click plays its next one. One is:
     move   the friend's own move: a go-<move> class ("hide" when a prop stands in for it)
     bits   props that fly out from the friend's center and fade, each
            [sprite or "text", end x, end y, delay in s, zoom] in CSS pixels
     front, back   other props as HTML, drawn over or behind the friend
     fit    [half width, reach above the center]: keeps the front props on screen
     run    called with the friend and its front layer once they are on the page
     ms     how long it lasts (2200 by default)
   Everything is cleared at the end. */
const fxProp = (cls, sprite, style) => `<span class="${cls}"${style ? ` style="${style}"` : ""}>${friendSVG(sprite)}</span>`;
const fxDots = (rows, dx, dy) => rows.map((r, y) => [...r].map((c, x) =>
  c === "." ? "" : `<rect x="${x + dx}" y="${y + dy}" width="1" height="1" style="fill:${FRIEND_INK[c]}"/>`).join("")).join("");

/* Rain under the cloud: each drop has a column (in sprite pixels) and a delay. */
const fxRain = () => [-5, -3, -1, 1, 3, 5].map((x, i) => fxProp("fx-drop", "drop", `--x:${x};animation-delay:${(i * 5 % 6) * .13}s`)).join("");

/* Something drawn on the computer's screen, which covers x 3-16, y 2-9 of the sprite. */
const fxScreen = art => `<svg class="friend fx-boot" shape-rendering="crispEdges" viewBox="0 0 20 17" style="--w:20;--h:17"><rect class="fx-off" x="3" y="2" width="14" height="8"/>${art}</svg>`;

/* Switches off, then boots: dark screen, one bright line, "HI!", and its face again. */
const fxBoot = () => fxScreen(`<rect class="fx-line" x="3" y="6" width="14" height="1"/><g class="fx-hi">` +
  fxDots(["B..B.BBB.B", "B..B..B..B", "BBBB..B..B", "B..B..B...", "B..B.BBB.B"], 5, 3) + "</g>");
const fxHeart = () => fxScreen(`<g class="fx-beat">${fxDots(FRIENDS.heart.px, 7, 3)}</g><g class="fx-beat two">${fxDots(["P.P", "PPP", ".P."], 9, 4)}</g>`);
const fxPong = () => fxScreen(`<g fill="#9EDCFF"><rect class="fx-pad" x="4" y="3" width="1" height="3"/><rect class="fx-pad two" x="15" y="6" width="1" height="3"/><rect class="fx-ball" x="5" y="4" width="1" height="1" fill="#FF9CCB"/></g>`);

/* The envelope opens and a letter slides out. Drawn 9 pixels taller at both ends, so it stays centered. */
const fxMail = () => `<svg class="friend fx-boot" shape-rendering="crispEdges" viewBox="0 -9 16 29" style="--w:16;--h:29">` +
  fxDots([".......KK.......", ".....KKLLKK.....", "...KKLLLLLLKK...", ".KKLLLLLLLLLLKK.",
    ...Array(6).fill("KLLLLLLLLLLLLLLK")], 0, -4) +
  `<g class="fx-paper">${fxDots(["KKKKKKKKKKKK", "KWWWWWWWWWWK", "KWWPPWWPPWWK", "KWWPPPPPPWWK", "KWWWPPPPWWWK", "KWWWWPPWWWWK", "KWWWWWWWWWWK", "KWLLLLLLLLWK", "KWWWWWWWWWWK"], 2, 1)}</g>` +
  fxDots(["K..............K", "KWK..........KWK", "KWWKK......KKWWK", "KWWWWKK..KKWWWWK", "KWWWWWWKKWWWWWWK", "KWWWWPPWWPPWWWWK",
    "KWWWWPPPPPPWWWWK", "KWWWWWPPPPWWWWWK", "KWWWWWWPPWWWWWWK", "KWWWWWWWWWWWWWWK", "KKKKKKKKKKKKKKKK"], 0, 0) + "</svg>";

/* ---------- Mavi ----------
   The cat's name is Mavi ("blue" in Turkish), and some surprises spell it. */
const MAVI_BLUE = "#2450B8", maviMoves = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* His collar tag swings forward, big enough to read. */
const fxTag = () => {
  const w = 33, L = "var(--sp-line)";
  let art = nameRect(14, 0, 5, 1, L) + nameRect(13, 1, 2, 3, L) + nameRect(18, 1, 2, 3, L);
  for (let y = 0; y < 15; y++) {
    const n = Math.max(0, 2 - y, y - 12);
    art += nameRect(n, y + 3, w - 2 * n, 1, L);
    const m = n ? n + 1 : 1;
    if (y && y < 14) art += nameRect(m, y + 3, w - 2 * m, 1, y === 1 ? "#FFFFFF" : y > 11 ? "#FFC24D" : "#FFE9A8");
  }
  return nameSVG("mavi-tag", w, 18, art + nameDots(nameRows("Mavi"), 4, 5, MAVI_BLUE));
};

/* The yarn ball rolls along and its yarn writes "Mavi" in cursive. The path is
   cubic curves on a 58 by 24 pixel grid, each starting where the last ended. */
const MAVI_PATH = [[2, 20, 4, 12, 5, 6, 7, 3], [7, 3, 8, 8, 8, 14, 9, 19], [9, 19, 11, 12, 13, 6, 15, 3], [15, 3, 16, 8, 16, 14, 17, 18], [17, 18, 17.5, 21, 20, 21, 22, 18],
  [22, 18, 24, 14, 28, 9.5, 32, 11], [32, 11, 28, 8.5, 24, 12, 24.5, 16], [24.5, 16, 25, 21.5, 30.5, 21, 32.5, 14], [32.5, 14, 32.7, 13, 33, 11, 33, 10], [33, 10, 32.5, 14, 32, 20, 34.5, 20],
  [34.5, 20, 36.5, 20, 37.5, 15, 38, 10.5], [38, 10.5, 38.5, 14, 39.5, 18, 41, 20], [41, 20, 43, 18, 45, 14, 45, 10], [45, 10, 45.5, 12.5, 48, 12.5, 50, 10.5],
  [50, 10.5, 49.5, 14, 49, 20, 51.5, 20], [51.5, 20, 53.5, 20, 55, 18, 56, 16]];
function maviYarn(el, front) {
  const pts = MAVI_PATH.flatMap(([a, b, c, d, e, f, g, h]) => Array.from({ length: 16 }, (_, i) => {
    const t = i / 16, u = 1 - t, at = (p, q, r, s) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s;
    return [at(a, c, e, g), at(b, d, f, h)];
  }));
  const write = 2.2, cells = new Map();
  pts.forEach(([x, y], i) => { const k = Math.round(x) + "," + Math.round(y); if (!cells.has(k)) cells.set(k, i / pts.length * write); });
  const dots = (o, size, ink) => [...cells].map(([k, t]) => { const [x, y] = k.split(",").map(Number); return `<rect class="mavi-ink" x="${x + o}" y="${y + o}" width="${size}" height="${size}" style="fill:${ink};animation-delay:${t.toFixed(2)}s"/>`; }).join("");
  const dot = (o, n, ink) => `<rect class="mavi-ink" x="${50 + o}" y="${4 + o}" width="${n}" height="${n}" style="fill:${ink};animation-delay:${write}s"/>`;
  front.insertAdjacentHTML("beforeend", nameSVG("mavi-yarn", 60, 26, dots(-1, 4, "#FFFFFF") + dot(-1, 5, "#FFFFFF") + dots(0, 2, "#2F6BFF") + dot(0, 3, "#2F6BFF") +
    `<g class="mavi-ball"><g transform="scale(1.3) translate(-4 -4)">${fxDots(FRIENDS.yarn.px.map(r => r.replace(/P/g, "V").replace(/h/g, "D")), 0, 0)}</g></g>`));
  const ball = front.querySelector(".mavi-ball");
  if (!maviMoves()) { ball.remove(); return; }
  const step = pts.filter((_, i) => i % 4 === 0);
  ball.animate([...step, pts[pts.length - 1]].map(([x, y], i, all) => ({ transform: `translate(${x}px, ${y}px) rotate(${i * 24}deg) scale(${1 - .75 * i / (all.length - 1)})` })), { duration: write * 1000, fill: "forwards" });
  ball.animate([{ opacity: 1 }, { opacity: 0 }], { delay: write * 1000, duration: 200, fill: "forwards" });
}

/* He sits on a big computer, and its screen types his name three times. */
const fxTyping = () => {
  const w = 35, L = "var(--sp-line)", R = nameRect;
  const art = R(1, 0, 33, 19, L) + R(0, 1, 35, 17, L) + R(1, 1, 33, 17, "#C6D6FF") + R(2, 2, 31, 13, "#1B2A63") + R(1, 16, 33, 2, "#6B8CF0") + R(30, 16, 2, 1, "#FF9CCB") +
    R(13, 19, 9, 2, L) + R(14, 19, 7, 1, "#6B8CF0") + R(2, 21, 31, 4, L) + R(3, 22, 29, 2, "#C6D6FF") +
    Array.from({ length: 14 }, (_, i) => R(4 + i * 2, 22 + i % 2, 1, 1, "#6B8CF0")).join("");
  let x = 5;
  const text = [..."Mavi"].map((c, i) => { const g = `<g class="mavi-key k${i}">${nameDots(NAME_FONT[c], x, 4, "#9EDCFF")}</g>`; x += NAME_FONT[c][0].length + 2; return g; }).join("");
  return `<div class="mavi-desk">${nameSVG("", w, 25, art + text)}<span class="mavi-sits">${friendSVG("cat")}</span></div>`;
};
/* While he is there, his own spot in the margin is empty. */
function maviAway(el) {
  if (!el.closest("#friends")) return;
  document.documentElement.classList.add("mavi-away");
  setTimeout(() => document.documentElement.classList.remove("mavi-away"), 4400);
}

/* He steals the blueberry from the theme button, bats it, and it splats into his name. */
const fxSplat = () => {
  const rows = nameRows("Mavi"), at = (x, y) => (rows[y] || "")[x] === "X", drips = [[1, 3], [6, 2], [12, 1], [17, 2], [24, 3]];
  let rim = "", ink = "";
  for (let y = -1; y < 10; y++) for (let x = -1; x < rows[0].length + 1; x++)
    if ([-1, 0, 1].some(i => [-1, 0, 1].some(j => at(x + i, y + j)))) rim += nameRect(x + 4, y + 3, 1, 1, "#FFFFFF");
  drips.forEach(([x, n]) => { rim += nameRect(x + 3, 12, 3, n + 1, "#FFFFFF"); ink += nameRect(x + 4, 12, 1, n, MAVI_BLUE); });
  [[1, 2, 2], [12, 1, 1], [20, 3, 2], [30, 1, 1], [31, 9, 2], [0, 10, 1], [14, 15, 1], [23, 14, 1]].forEach(([x, y, n]) => { ink += nameRect(x, y, n, n, "#5C8BE8"); });
  return nameSVG("mavi-splat", 33, 17, rim + ink + nameDots(rows, 4, 3, MAVI_BLUE));
};
function maviThief(el, front) {
  const from = document.querySelector("#themeBtn .theme-ico");
  if (!from || !maviMoves()) return;
  const a = from.getBoundingClientRect(), b = front.getBoundingClientRect(), fly = document.createElement("div");
  const y0 = Math.max(-30, a.top);
  fly.className = "mavi-berry";
  fly.setAttribute("aria-hidden", "true");
  fly.innerHTML = friendSVG("blueberry");
  document.body.append(fly);
  from.style.visibility = "hidden";
  const at = (x, y, r, s) => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${s})` });
  fly.animate([at(a.left, y0, 0, 1), at((a.left + b.left) / 2, Math.min(y0, b.top) - 10, -360, 1.6), at(b.left - 12, b.top - 85, -720, 2)], { duration: 1000, easing: "ease-in" }).onfinish = () => fly.remove();
  setTimeout(() => { from.style.visibility = ""; }, 3400);
}

const FRIEND_FX = {
  cat: [
    { move: "hop", front: fxTag, fit: [66, 40], ms: 3200 },
    { move: "hop", bits: [["heart", -36, -58, 0, 2], ["heart", 0, -62, .15, 3], ["heart", 36, -60, .3, 2], ["heart", -16, -78, .5, 2], ["heart", 20, -84, .65, 2]] },
    { move: "hop", run: maviYarn, fit: [90, 125], ms: 4200 },
    { move: "hop", bits: [["\"meow!", 0, -70, .7]], front: () => fxProp("fx-snack", "fish") },
    { move: "bat", front: fxSplat, run: maviThief, fit: [83, 130], ms: 3800,
      bits: [-150, -110, -70, -30, 10, 190].map((a, i) => ["drop", Math.cos(a / 57.3) * 88, Math.sin(a / 57.3) * 60 - 80, 1, 3]) }],
  mug: [
    { move: "tilt", bits: [["puff", -14, -58, 0, 3], ["puff", 6, -74, .2, 3], ["puff", -4, -92, .4, 2], ["heart", 18, -66, .5, 2]] },
    { bits: [["\"yum!", 0, -72, .9]], back: () => fxProp("fx-dunk", "cookie") }],
  moon: [
    { move: "tilt", bits: [["star", -40, -30, 0, 2], ["star", 38, -38, .2, 2], ["star", 42, 22, .4, 2], ["\"zzz", 46, -56, .3]] },
    { bits: [["\"make a wish!", 0, -64, .6]], front: () => fxProp("fx-shoot", "star") }],
  chip: [
    { move: "buzz", bits: [["bolt", -44, -36, 0, 3], ["one", 44, -40, .1, 3], ["zero", -48, 26, .2, 3], ["bolt", 46, 28, .3, 3], ["zero", 4, -60, .35, 3], ["one", -6, 56, .45, 3]] },
    { move: "hop", bits: [["\"IPC +1", 0, -66, .1], ["star", -44, -34, .2, 2], ["star", 44, -34, .35, 2], ["star", -46, 30, .5, 2], ["star", 46, 30, .65, 2]] }],
  ghost: [
    { move: "vanish", bits: [["\"boo!", 0, -70, .35]] },
    { move: "tilt", bits: [["ghost", -46, -34, 0, 2], ["ghost", 46, -34, .2, 2], ["ghost", 0, -66, .4, 2]] }],
  star: [
    { move: "spin", bits: [["star", -34, -34, 0, 2], ["star", 34, -34, 0, 2], ["star", -34, 34, 0, 2], ["star", 34, 34, 0, 2], ["star", 0, -50, .15, 1], ["star", 0, 50, .15, 1]] },
    { move: "thump", bits: [["\"twinkle!", 0, -44, .1]] }],
  letter: [
    { move: "hide", front: fxMail, bits: [["heart", -34, -50, .8, 2], ["heart", 34, -54, 1, 2]], ms: 3000 },
    { move: "hop", bits: [["heart", 0, -62, .1, 4], ["heart", -36, -50, .35, 2], ["heart", 36, -52, .5, 2]] }],
  heart: [
    { move: "thump", back: () => fxProp("fx-arrow", "arrow") },
    { move: "hide", front: () => fxProp("fx-half", "heart") + fxProp("fx-half two", "heart"), bits: [["heart", -26, -36, 1.2, 1], ["heart", 26, -36, 1.3, 1]], ms: 2600 }],
  cloud: [
    { back: () => fxProp("fx-sun", "sun"), ms: 3000 },
    { back: fxRain, ms: 2900 },
    { back: () => fxRain() + fxProp("fx-zap", "bolt"), move: "buzz", ms: 2900 },
    { back: () => fxProp("fx-rainbow", "rainbow"), ms: 2800 }],
  computer: [
    { move: "hide", front: fxTyping, run: maviAway, fit: [70, 100], ms: 4400 },
    { front: fxBoot },
    { front: fxHeart, bits: [["heart", -30, -62, .5, 2], ["heart", 30, -66, .8, 2]], ms: 2600 },
    { front: fxPong, ms: 3200 }]
};

/* Plays surprise n, or the friend's next one. */
function pokeFriend(el, n) {
  const list = FRIEND_FX[el.dataset.friend];
  if (!list || el.classList.contains("poked")) return;
  if (n === undefined) {
    n = Number(el.dataset.turn || 0) % list.length;
    el.dataset.turn = n + 1;
  }
  const fx = list[n], ms = fx.ms || 2200;
  const layer = (cls, html) => {
    const d = document.createElement("div");
    d.className = "friend-fx " + cls;
    d.style.setProperty("--ms", ms + "ms");
    d.innerHTML = html;
    return d;
  };
  const bits = (fx.bits || []).map(([what, x, y, delay, zoom]) =>
    `<span class="fx-bit" style="--x:${x}px;--y:${y}px;--z:${zoom || 1};animation-delay:${delay}s">${what[0] === '"' ? `<b>${what.slice(1)}</b>` : friendSVG(what)}</span>`).join("");
  const front = layer("front", (fx.front ? fx.front() : "") + bits), back = layer("back", fx.back ? fx.back() : "");
  const move = "go-" + (fx.move || "still");
  el.prepend(back);
  el.append(front);
  el.classList.add("poked", move);
  if (fx.fit) nameFit(front, el, ...fx.fit);
  if (fx.run) fx.run(el, front);
  setTimeout(() => { back.remove(); front.remove(); el.classList.remove("poked", move); }, ms);
}
