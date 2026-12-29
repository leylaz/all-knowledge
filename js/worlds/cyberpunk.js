/* Cyberpunk: a dark, rainy cyberpunk alley in blue and magenta.
   Its scenery cells are half the usual size (cell: 2), and so are its sprites' pixels.
   See js/worlds/engine.js for the fields. */
(function () {
const CY = "#35E6FF", MG = "#FF3DB8", VI = "#8C6BFF", AM = "#FFB45E";
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const dotLine = (c, col, x0, y0, x1, y1, w = 1) => {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))); c.fillStyle = col;
  for (let i = 0; i <= n; i++) c.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), w, w);
};

/* ---------- Neon lettering, as strokes on a 10 by 10 square ---------- */
const TUBE = {
  "ラ": [[2, 1, 8, 1], [1, 4, 9, 4, 8, 7, 4, 10]], "|": [[5, 0, 5, 9]], "メ": [[8, 0, 6, 6, 1, 10], [3, 3, 8, 9]], "ン": [[1, 2, 4, 4], [1, 10, 6, 8, 9, 3]],
  "ネ": [[5, 0, 5, 2], [1, 3, 8, 3, 5, 6, 1, 8], [5, 6, 5, 10], [6, 6, 9, 8]], "オ": [[1, 3, 9, 3], [6, 0, 6, 10, 4, 9], [6, 3, 1, 9]],
  B: [[2, 0, 2, 10, 7, 10, 8, 8, 7, 5, 2, 5], [2, 0, 6, 0, 7, 2, 6, 5]], A: [[1, 10, 5, 0, 9, 10], [3, 6, 7, 6]], R: [[2, 10, 2, 0, 7, 0, 8, 3, 7, 5, 2, 5], [5, 5, 8, 10]], 7: [[1, 0, 8, 0, 4, 10]],
  O: [[3, 0, 7, 0, 9, 3, 9, 7, 7, 10, 3, 10, 1, 7, 1, 3, 3, 0]], P: [[2, 10, 2, 0, 7, 0, 8, 3, 7, 5, 2, 5]], E: [[8, 0, 2, 0, 2, 10, 8, 10], [2, 5, 7, 5]], N: [[2, 10, 2, 0, 8, 10, 8, 0]],
  "*": [[1, 0, 7, 0, 9, 4, 5, 10, 0, 4, 1, 0], [0, 4, 9, 4], [3, 4, 5, 10, 6, 4]]
};
/* A glowing sign as its own picture. down: letters run downward. */
function neonSign(text, col, k, down, frame) {
  const n = text.length, cell = 10 * k, gap = 3, pad = 20, w = Math.round(down ? cell + 9 : n * (cell + gap) + 6), h = Math.round(down ? n * (cell + gap) + 7 : cell + 9);
  const cv = canvas(w + pad * 2, h + pad * 2), c = cv.getContext("2d");
  c.shadowColor = col; c.shadowBlur = 16; c.fillStyle = "#070B18"; c.fillRect(pad, pad, w, h); c.fillRect(pad, pad, w, h); c.shadowBlur = 0;
  c.fillStyle = "#0A0F20"; c.fillRect(pad, pad, w, h);
  if (frame) { c.strokeStyle = frame; c.strokeRect(pad + .5, pad + .5, w - 1, h - 1); }
  c.shadowColor = col; c.shadowBlur = 5;
  for (const pass of [0, 1]) {
    if (pass) c.shadowBlur = 0;
    [...text].forEach((ch, i) => TUBE[ch].forEach(p => { for (let j = 0; j + 3 < p.length; j += 2) {
      const ox = pad + 4 + (down ? 0 : i * (cell + gap)), oy = pad + 4 + (down ? i * (cell + gap) : 0), q = [p[j] * k + ox, p[j + 1] * k + oy, p[j + 2] * k + ox, p[j + 3] * k + oy];
      if (pass) dotLine(c, "#F2FDFF", ...q, 1); else dotLine(c, col, q[0] - (k > 1 ? 1 : 0), q[1] - (k > 1 ? 1 : 0), q[2] - (k > 1 ? 1 : 0), q[3] - (k > 1 ? 1 : 0), k > 1 ? 3 : 2);
    } }));
  }
  return { cv, w, h, pad, col };
}

function taxi({ cx, R }, x, y) {
  x = Math.round(x); y = Math.round(y);
  for (let j = 0; j < 20; j++) { cx.globalAlpha = .34 * Math.pow(1 - j / 20, 1.4); R(cx, "#58C8FF", x + 8 - j * .5, y + 19 + j, 42 + j, 1); } cx.globalAlpha = 1;
  /* roof, windows, body, then four turned-down wheels */
  [[20, 17], [18, 21], [16, 25], [14, 29], [12, 33], [2, 53], [0, 57], [0, 58], [0, 58], [0, 58], [1, 56], [2, 54]].forEach(([a, n], j) => { R(cx, j < 5 ? "#15233A" : j === 5 ? "#5C7FB8" : j < 8 ? "#2A3E60" : "#18253C", x + a, y + j + 3, n, 1); });
  for (let j = 0; j < 4; j++) { R(cx, "#4FB4D2", x + 19 - j * 2, y + 4 + j, 7 + j * 2, 1); R(cx, "#7C68D0", x + 28, y + 4 + j, 7 + j * 2, 1); }
  for (let i = 0; i < 9; i++) R(cx, i & 1 ? "#0C1424" : "#FFC98A", x + 17 + i * 3, y + 10, 3, 2);
  [9, 42].forEach(a => { R(cx, "#04070F", x + a - 1, y + 12, 11, 4); R(cx, "#04070F", x + a, y + 16, 9, 2); R(cx, CY, x + a + 1, y + 16, 7, 1); R(cx, "#DDFBFF", x + a + 3, y + 16, 3, 1); });
  R(cx, "#3FA9E8", x + 20, y + 15, 21, 1);
  R(cx, AM, x + 24, y, 9, 3); R(cx, "#FFF1D6", x + 25, y + 1, 7, 1); R(cx, "#F4FFFF", x + 55, y + 9, 4, 2); R(cx, MG, x - 1, y + 9, 3, 2);
  cx.globalAlpha = .22; for (let j = 0; j < 22; j++) R(cx, "#DDFBFF", x + 59 + j, y + 9 - j * .12, 1, 2 + j * .3); cx.globalAlpha = 1;
}

/* ---------- Evening ----------
   Above the city at dusk: towers standing in cloud. All the
   lights are on layers of their own, so a power cut can take them and bring them back. */
const DUSK = ["#26345A", "#323D64", "#41466C", "#534F74", "#675878", "#7A6076", "#896872"], HAZE = ["#76607A", "#664F6C", "#513F5C", "#3B2E48", "#281F36"];
const CORAL = "#FF7A8C";
function duskPaint(s) {
  const { W, H, M, bx, rnd, R, mix } = s, wide = s.wide = M > 30, img = bx.createImageData(W, H), sky = DUSK.map(worldHex), haze = HAZE.map(worldHex), line = H * .58;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const up = y < line, r = up ? sky : haze, streak = up ? Math.sin(x * .021 + y * .19) * Math.sin(y * .31 + x * .006 + 2) * .5 : 0, v = (up ? y / line * (r.length - 1) : (y - line) / (H - line) * (r.length - 1)) - streak * (1 - y / line);
    const q = Math.max(0, Math.min(r.length - 1, Math.floor(v + (WORLD_BAYER[(y & 3) * 4 + (x & 3)] + .5) / 16))), o = (y * W + x) * 4;
    img.data[o] = r[q][0]; img.data[o + 1] = r[q][1]; img.data[o + 2] = r[q][2]; img.data[o + 3] = 255;
  }
  bx.putImageData(img, 0, 0);
  s.near = canvas(W, H); s.lit = [canvas(W, H), canvas(W, H)]; s.caps = [];
  const near = s.near.getContext("2d"), lit = s.lit.map(c => c.getContext("2d"));
  /* A tower seen at its corner: a lighter face, a darker face, and a roofline that slopes away from the corner */
  const tower = (c, l, x, top, w, corner, light, shade, o = {}) => {
    x = Math.round(x); top = Math.round(top);
    for (let i = 0; i < w; i++) {
      const y0 = top + Math.round(i < corner ? (corner - i) * .16 : (i - corner) * .14), col = i < corner ? light : shade;
      for (let y = y0; y < H; y += 6) R(c, o.fade ? mix(col, o.fade, Math.max(0, Math.min(1, (y - top) / (o.deep || H * .5)))) : col, x + i, y, 1, 6);
      R(c, mix(col, "#C79AA8", .35), x + i, y0);
    }
    if (corner > 4) for (let i = 5; i < corner - 2; i += 7) for (let y = top + 8; y < top + (o.deep || 90) * .55; y += 3) R(c, mix(light, "#000000", .08), x + i, y, 1, 2);
    /* Short rows of lit windows, more of them on some floors */
    for (let y = top + 9, f = 0; y < (o.end || H); y += 3, f++) for (let i = 2; i < w - 2; i++) {
      const v = rnd(x * 1.3 + f * 7.9 + (i >> 1) * 3.7), busy = rnd(f * 3.1 + x) > .72 ? .16 : .05;
      if (v < busy * (o.on || 1) && i !== corner) R(l, ["#FFD9B0", "#FFE9D0", "#FFB98A", "#8FE6EC", "#FF9DB8", "#C7B4FF"][Math.floor(rnd(i + f * 5) * 6)], x + i, y, 1, 1);
    }
    [[1, corner * .16], [corner, 0], [w - 2, (w - corner) * .14]].forEach(([i, d]) => s.caps.push([x + i, top + Math.round(d) - 1, c === near ? 1 : 0]));
    if (o.mast) { R(c, shade, x + corner - 1, top - o.mast, 1, o.mast); R(c, shade, x + corner + 2, top - (o.mast >> 1), 1, o.mast >> 1); s.caps.push([x + corner - 1, top - o.mast, c === near ? 1 : 0]); }
  };
  const fog = (c, y, h, col, a) => { const g = c.createLinearGradient(0, y - h, 0, y + h); g.addColorStop(0, col + "00"); g.addColorStop(.5, col + a); g.addColorStop(1, col + "00"); c.fillStyle = g; c.fillRect(0, y - h, W, h * 2); };
  /* The far city, and its lights along the horizon */
  for (let i = 0, x = -6; x < W; i++) { const w = 5 + Math.floor(rnd(i + 3) * 9); tower(bx, lit[0], x, H * (.44 + rnd(i + 20) * .09), w, w >> 1, "#6E5F7C", "#645876", { fade: "#7A627A", deep: H * .16, end: H * .57, on: .8 }); x += w + Math.floor(rnd(i + 8) * 7); }
  for (let i = 0; i < W * 1.1; i++) R(lit[0], ["#FFC79A", "#FFE2C4", "#FF9DA6"][i % 3], rnd(i + 5) * W, H * (.545 + rnd(i + 60) * .05));
  if (wide) for (let i = 0; i < 9; i++) { const x = M + (W - 2 * M) * (i + .15 + rnd(i) * .5) / 9; tower(bx, lit[0], x, H * (.26 + rnd(i + 31) * .16), 18 + rnd(i + 2) * 14, 9, "#5E5674", "#4B4867", { fade: "#75607A", deep: H * .34, end: H * .62, on: .7, mast: 6 + (i % 3) * 4 }); }
  fog(bx, H * .56, H * .07, "#8A6B7A", "88");
  /* The two giants. One wears a ring of light, the other a seam of it down the corner. */
  const lw = wide ? Math.min(44, M * .66) : 42, bw = wide ? Math.min(54, M * .76) : 52, lx = wide ? M * .5 - lw / 2 : W * .07, bigx = wide ? W - M * .5 - bw / 2 : W * .57;
  tower(bx, lit[0], lx, H * .2, lw, Math.round(lw * .38), "#6A5F7E", "#4C4A6A", { fade: "#70596F", deep: H * .48, end: H * .72, mast: 13 });
  tower(bx, lit[0], bigx, H * (wide ? .12 : .165), bw, Math.round(bw * .42), "#474566", "#33344F", { fade: "#67526C", deep: H * .6, end: H * .76, mast: 11, on: 1.2 });
  s.ring = [Math.round(lx + lw * .69), Math.round(H * (wide ? .265 : .285))]; s.seam = [Math.round(bigx + Math.round(bw * .42)), Math.round(H * (wide ? .12 : .165)), Math.round(H * .7)];
  /* Mid-size blocks in the haze */
  [[.36, .43, 26], [.86, .47, 30], [-.03, .42, 20], [.24, .52, 22], [.5, .55, 24], [.68, .56, 20]].forEach(([px, py, w], i) => tower(bx, lit[0], wide ? (i % 2 ? W - M : 0) + M * (.02 + .34 * (i >> 1)) : W * px, H * (wide ? py + .06 : py), w, Math.round(w * .45), "#54476A", "#3C3650", { fade: "#5E4A64", deep: H * .24, end: H * .72 }));
  fog(bx, H * .69, H * .1, "#7A5E72", "AA");
  /* Dark roofs close below, with the traffic running between them */
  const block = (x, y, w, i) => {
    /* Seen from above: the near corner is the lowest point of the roof. */
    const c = near, cut = Math.round(w * .42), k = .24; x = Math.round(x); y = Math.round(y);
    for (let i = 0; i < w; i++) {
      const front = Math.round(y - Math.abs(i - cut) * k), back = Math.round(i < w - cut ? y - cut * k - i * k : y - (w - cut) * k - (w - i) * k), col = i < cut ? "#2A2135" : "#1B1626";
      R(c, "#3A2F48", x + i, back, 1, front - back); R(c, "#8A6578", x + i, back); R(c, "#6A4F66", x + i, front, 1, 1); R(c, col, x + i, front + 1, 1, H);
      for (let yy = front + 7 - (front - y) % 3, f = 0; yy < H; yy += 4, f++) if (i > 1 && i < w - 2 && Math.abs(i - cut) > 1 && rnd(x + f * 5.7 + (i >> 1) * 3.3) < (rnd(f * 2.3 + x) > .7 ? .2 : .07)) R(lit[1], ["#FFD9B0", "#FFB98A", "#8FE6EC", "#C7B4FF", "#FF9DB8"][Math.floor(rnd(i * 1.7 + f) * 5)], x + i, yy, 1, 1);
    }
    const rx = Math.round(x + w * .4), ry = Math.round(y - w * k * .62); R(c, "#1C1726", rx, ry - 6, 11, 8); R(c, "#7A5A6E", rx, ry - 6, 11, 1); R(c, "#2A2135", rx, ry - 5, 4, 7); R(c, "#1C1726", rx + 15, ry - 2, 6, 4); R(c, "#1C1726", rx + 3, ry - 17, 1, 11);
    s.caps.push([rx + 3, ry - 18, 1], [x + cut, y - 1, 1]);
  };
  const blocks = wide ? [[-.02, .78, 60], [.1, .88, 74], [.29, .83, 58], [.46, .9, 70], [.63, .85, 66], [.78, .8, 58], [.9, .76, 78]] : [[-.12, .77, 58], [.7, .73, 74], [.36, .87, 58], [.02, .93, 60], [.78, .9, 70]];
  blocks.forEach(([px, py, w], i) => { block(W * px, H * py, w, i); if (i === (wide ? 2 : 1)) fog(near, H * .87, H * .06, "#4A3850", "55"); });
  const puff = tint => { const p = canvas(64, 40), q = p.getContext("2d"); [[20, 24, 16], [36, 18, 17], [48, 26, 13], [30, 28, 14]].forEach(([x, y, r]) => { const g = q.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, tint + "70"); g.addColorStop(.6, tint + "30"); g.addColorStop(1, tint + "00"); q.fillStyle = g; q.fillRect(0, 0, 64, 40); }); return p; };
  s.clouds = [puff("#B58A96"), puff("#8B6C8C"), puff("#D9A79C")];
}
function duskFrame(s, t) {
  const { W, H, M, cx, rnd, R, wide } = s, T = t - s.out, dark = T >= 0 && T < 3.4;
  /* The lights return from the street up. */
  const from = dark ? Math.round(H * (1 - Math.max(0, (T - 1.3) / 2.1))) : 0, lights = k => { if (from < H) cx.drawImage(s.lit[k], 0, from, W, H - from, 0, from, W, H - from); };
  const caps = k => { if (!dark) s.caps.forEach(([x, y, n], i) => { if (n === k && Math.sin(t * 1.8 + i * 1.3) > .1) R(cx, CORAL, x, y); }); };
  const drift = (n, y, h, z, v, a, seed) => { for (let i = 0; i < n; i++) { const w = z * (1 + rnd(i + seed)), span = W + w, x = (rnd(i + seed + 40) * span + t * v * (.6 + rnd(i + seed + 7))) % span - w; cx.globalAlpha = a * (.6 + rnd(i + seed + 3) * .4); cx.drawImage(s.clouds[(i + seed) % 3], x, y + rnd(i + seed + 15) * h - w * .3, w, w * .6); } cx.globalAlpha = 1; };
  for (let i = 0; i < 22; i++) if (Math.sin(t * 1.2 + i * 2.3) > -.3) R(cx, "#C9CFEA", rnd(i + 11) * W, rnd(i + 51) * H * .24);
  lights(0); caps(0);
  /* A few windows change their minds */
  if (!dark) for (let i = 0; i < 10; i++) { const k = Math.floor(t * .6 + rnd(i) * 9), x = s.seam[0] - 16 + rnd(i * 9 + k) * 34, y = s.seam[1] + 14 + Math.floor(rnd(i * 5 + k * 3) * 60) * 3; R(cx, "#FFE9D0", x, y, 2, 1); }
  if (!dark || T > 2.6) {
    const [x, y0, y1] = s.seam, p = .75 + Math.sin(t * 1.4) * .25;
    for (const [w, a] of [[9, .07], [5, .14], [3, .25]]) { cx.globalAlpha = a * p; R(cx, CORAL, x - (w >> 1), y0, w, y1 - y0); }
    cx.globalAlpha = .95; for (let y = y0; y < y1; y++) { cx.globalAlpha = Math.min(.95, (y1 - y) / (H * .16)); R(cx, y % 23 === 0 ? "#FFE3DC" : CORAL, x, y); }
    const q = y0 + (t * 40) % (y1 - y0); cx.globalAlpha = .9; R(cx, "#FFF3EC", x, q, 1, 9);
    const [rx, ry] = s.ring; const g = cx.createRadialGradient(rx, ry, 2, rx, ry, 20); g.addColorStop(0, "#FF5FB6AA"); g.addColorStop(1, "#FF5FB600"); cx.globalAlpha = p; cx.fillStyle = g; cx.fillRect(rx - 20, ry - 20, 40, 40); cx.globalAlpha = 1;
    for (let a = 0; a < 6.28; a += .1) { R(cx, "#FF6FBE", rx + Math.cos(a) * 6, ry + Math.sin(a) * 6, 2, 2); R(cx, "#FFE6F3", rx + .5 + Math.cos(a) * 6, ry + .5 + Math.sin(a) * 6); }
  }
  cx.globalAlpha = 1;
  /* Traffic: two strings of lights in the air, and the taxi */
  for (let k = 0; k < 26; k++) { const way = k & 1 ? 1 : -1, w = W + 30, x = ((k * 23 + way * t * 15) % w + w) % w - 15, y = H * (way > 0 ? .49 : .47) + Math.sin(x / W * 3 + way) * H * .02; R(cx, "#1E1A2C", x, y, 4, 1); R(cx, way > 0 ? "#FFF1D6" : CORAL, x + 4, y); R(cx, way > 0 ? CORAL : "#FFF1D6", x - 1, y); }
  taxi(s, (t * 12 + W * .3) % (W + 170) - 85, H * .4 + Math.sin(t * 1.2) * 3);
  drift(12, H * .6, H * .14, wide ? 130 : 84, 2.4, .85, 1);
  /* Vapor off a rooftop */
  for (let i = 0; i < 7; i++) { const p = (t * .07 + i / 7) % 1, z = 14 + p * 40; cx.globalAlpha = Math.sin(p * Math.PI) * .75; cx.drawImage(s.clouds[2], s.seam[0] + 14 + p * 22 + Math.sin(p * 7 + i) * 3, H * .5 - p * H * .13, z, z * .6); } cx.globalAlpha = 1;
  cx.drawImage(s.near, 0, 0); lights(1); caps(1);
  drift(7, H * .8, H * .13, wide ? 120 : 76, 3.6, .4, 5);
  if (dark && T < 1.4) { cx.globalAlpha = .45; R(cx, "#0A0814", 0, 0, W, H); cx.globalAlpha = 1; }
}

/* ---------- Click surprises ---------- */
const calm = () => worldQuiet();
function glitch() { if (!calm()) worldThing("cyber-glitch", "<i></i><i></i><i></i><i></i><i></i>", 1500); }
function beam() { if (!calm()) worldThing("cyber-beam", "", 4200); }
function codeRain() {
  if (calm()) return;
  worldThing("cyber-code", Array.from({ length: 22 }, (_, i) => `<b style="left:${i * 4.6}%;animation-delay:${(i * 37 % 19) / 14}s;color:${i % 4 ? CY : MG}">${Array.from({ length: 16 }, () => Math.random() < .5 ? 0 : 1).join("<br>")}</b>`).join(""), 5200);
}

WORLDS.cyberpunk = {
  name: "Cyberpunk", icon: "mavi", start: "night", file: "cyberpunk.exe", win: "chipset", walker: "mavi", cell: 2,
  line: "It is 3 a.m., it is raining, and the only light comes from the signs. By evening the clouds come up between the towers.",
  tip: "Click the dark to send a ping. Every tenth one trips the breaker.",
  count: n => `PINGS ${String(n).padStart(3, "0")}`,
  /* Only the cat, sitting on the street */
  spots: [[0, "l", 91, 50]],
  small: ["heart", "chipset", "spark"],
  cast: [
    /* The ones and zeros fall on every other press, with something else in between. */
    ["mavi", "Mavi", "A grey cat with a loose wire. The city glitches when he does.", [
      { go: "tilt", run: glitch }, { go: "hop", run: beam }, { go: "squish", bits: bitUp(["can"], 7, 2) },
      { go: "vanish", bits: [bitSay("...", 1)] }, { go: "loop", bits: [bitSay("no signal"), ...bitRing(["spark"], 8, 64, 1.5)] }, { go: "hop", bits: [bitSay("me0w"), ...bitUp(["heart"], 5, 1.5)] }
    ].flatMap(fx => [{ go: "buzz", run: codeRain }, fx])]
  ],
  hue: [CY, MG, VI, "#3F7DFF", AM],

  paint(s) {
    if (s.day) return duskPaint(s);
    const { W, H, M, bx, rnd, R, mix } = s, wide = M > 30, vx = W / 2, vy = Math.round(H * .64), wl = s.wl = Math.round(wide ? M + 4 : W * .31);
    const RAMP = ["#04060D", "#060C17", "#091523", "#0D2132", "#123246", "#1A475C", "#256075", "#3A8094"];
    const K = x => Math.abs(x + .5 - vx) / vx, Y = (x, y0) => vy + (y0 - vy) * K(x), floorAt = s.floorAt = x => vy + (H - vy) * Math.max(K(x), .07);
    s.vx = vx; s.vy = vy; s.wide = wide;
    /* Fog with a light at the end of the alley. It stays dim enough for text to sit on. */
    const spread = wide ? W * .3 : W * .27, img = bx.createImageData(W, H), ramp = RAMP.map(worldHex);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = (x - vx) / spread, up = y / vy, v = Math.exp(-d * d) * (wide ? 3 : 2.6 + 3.1 * Math.pow(Math.min(1, up), 3)) + .9 * (1 - Math.abs(d) * .3);
      const q = Math.max(0, Math.min(7, Math.floor(v + (WORLD_BAYER[(y & 3) * 4 + (x & 3)] + .5) / 16))), o = (y * W + x) * 4;
      img.data[o] = ramp[q][0]; img.data[o + 1] = ramp[q][1]; img.data[o + 2] = ramp[q][2]; img.data[o + 3] = 255;
    }
    bx.putImageData(img, 0, 0);
    /* Towers in the fog, each row nearer, darker, and farther from the middle */
    [[.03, .3, 5, .55], [.13, .2, 4, .45], [.26, .1, 3, .3]].forEach(([gap, top, tone, dim], k) => [-1, 1].forEach(dir => {
      let x = vx + dir * gap * vx * (wide ? 1.4 : 1);
      for (let i = 0; x > -20 && x < W + 20 && i < 60; i++) {
        const w = 9 + Math.floor(rnd(i + k * 31 + dir * 7) * 15), y = Math.round(H * (top + rnd(i * 3 + k * 17 + dir * 5) * .22)), l = Math.round(dir > 0 ? x : x - w), col = mix(RAMP[tone - 1], RAMP[tone], .35);
        R(bx, col, l, y, w, H - y); R(bx, RAMP[tone], dir > 0 ? l : l + w - 1, y, 1, H);
        R(bx, col, l + 2, y - 3, w - 5, 3); if (rnd(i + k) > .4) R(bx, col, l + (w >> 1), y - 14, 1, 14);
        for (let yy = y + 4; yy < vy + 8; yy += 4) for (let xx = 2; xx < w - 2; xx += 3) { const v = rnd(yy * 1.7 + xx * 9.1 + i * 13 + k); if (v > .8) R(bx, v > .985 ? mix(col, MG, .7) : v > .965 ? mix(col, AM, .6) : mix(col, "#7FE4F5", dim * (v - .4)), l + xx, yy, 1, 2); }
        x += dir * (w + Math.floor(rnd(i + 5) * 3));
      }
    }));

    /* In front: the two walls and the wet street, on their own layer so traffic passes behind */
    const front = s.front = canvas(W, H), c = front.getContext("2d");
    const quad = (col, x0, x1, ya, yb) => { for (let x = Math.max(0, Math.round(x0)); x < Math.min(W, x1); x++) { const a = Math.round(Y(x, ya)), b = Math.round(Y(x, yb)); R(c, typeof col === "function" ? col(x) : col, x, a, 1, Math.max(1, b - a)); } };
    const inner = x => { const d = x < vx ? x / wl : (W - x) / wl; return Math.max(0, Math.min(1, d)); };
    const span = side => side ? [W - wl, W] : [0, wl];
    [0, 1].forEach(side => {
      const [a, b] = span(side), glowCol = side ? "#2A1238" : "#0B2B3C";
      quad(x => mix("#05070F", side ? "#0E1428" : "#0B1828", inner(x)), a, b, -H * 4, H);
      /* Panels, with windows here and there */
      const edges = []; for (let n = 0, x = vx; n < 30 && x > vx - wl - 4; n++) { x = vx * Math.pow(.87, n); if (x < vx - wl) break; edges.push(side ? vx + x : vx - x); }
      for (let n = 0; n + 1 < edges.length; n++) {
        const l = Math.min(edges[n], edges[n + 1]), r = Math.max(edges[n], edges[n + 1]), g = r - l;
        for (let f = 0; f < 34; f++) {
          const y0 = H * .78 - f * 40, v = rnd(n * 17 + f * 5.3 + side * 91), at = x => Y(x, y0 - 30);
          if (at((l + r) / 2) < -40) break;
          if (f > 3 || n > 1) {
            const lit = v > .9 ? "#2A8FA8" : v > .84 ? "#6A2F86" : v > .8 ? "#A8713C" : v > .45 ? "#0E1C2E" : "#080D19";
            quad("#03050B", l + g * .2, r - g * .2, y0 - 31, y0 - 9); quad(lit, l + g * .26, r - g * .26, y0 - 29, y0 - 11); if (v > .8) quad(mix(lit, "#FFFFFF", .3), l + g * .26, r - g * .26, y0 - 29, y0 - 27);
          }
        }
        for (let y = 0; y < H; y++) if (y < Y(edges[n], H)) R(c, y % 3 ? "#03050A" : glowCol, edges[n], y);
      }
      for (let f = 0; f < 34; f++) quad("#03050A", a, b, H * .78 - f * 40, H * .78 - f * 40 + 2);
      /* Pipes running along the wall */
      [[H * .3, 7], [H * .345, 3], [H * -.05, 8], [H * .86, 4]].forEach(([y, t]) => { quad("#0B1322", a, b, y, y + t); quad(side ? "#3A2458" : "#1D4A60", a, b, y, y + 1.4); quad("#03050A", a, b, y + t, y + t + 2); });
      /* Rim of light down the corner */
      for (let y = 0; y < Y(side ? a : b - 1, H); y++) if (rnd(y >> 2) > .15) R(c, side ? "#3B2C6B" : "#226B82", side ? a : b - 1, y);
    });
    /* Air conditioners */
    [[wl - 17, H * .47], [wl * .2, H * .2], [W - wl + 4, H * .36], [W - wl * .38, H * .56]].forEach(([x, y]) => { x = Math.round(x); y = Math.round(y); R(c, "#101A2B", x, y, 15, 12); R(c, "#27405A", x, y, 15, 1); R(c, "#060A14", x + 2, y + 3, 7, 7); R(c, "#1B2C42", x + 5, y + 3, 1, 7); R(c, "#1B2C42", x + 2, y + 6, 7, 1); R(c, "#1B2C42", x + 11, y + 3, 2, 7); R(c, "#03050A", x + 1, y + 12, 13, 2); dotLine(c, "#03050A", x + 12, y + 12, x + 14, y + 40); });
    /* The street: dark and wet, with the light of the alley's end lying on it */
    for (let x = 0; x < W; x++) { const y0 = Math.round(floorAt(x)); for (let y = y0; y < H; y++) { const d = (y - vy) / (H - vy), lane = Math.exp(-Math.pow((x - vx) / (vx * (.1 + d * .22)), 2)) * (1.15 - d * .6), n = (WORLD_BAYER[(y & 3) * 4 + (x & 3)] + .5) / 16, q = Math.min(5, Math.floor(lane * 4 * (.6 + rnd((y >> 1) * 3.3 + (x >> 4)) * .6) + n + .1)); R(c, RAMP[q], x, y); } R(c, "#1B4257", x, y0); }
    for (let i = 1; i < 7; i++) { const y = vy + (H - vy) * Math.pow(i / 7, 2.1) + 5; for (let x = 0; x < W; x++) if (y > floorAt(x) + 1 && rnd(x >> 2) > .2) R(c, "#04070F", x, y); }
    for (let i = -3; i <= 3; i++) for (let y = vy + 8; y < H; y++) { const x = vx + i * vx * .42 * (y - vy) / (H - vy); if (y > floorAt(x) + 1 && y % 5) R(c, "#04070F", x, y); }

    /* A late-night noodle counter: the one warm light */
    const sw = Math.min(wl * .7, 74), sx0 = wide ? 6 : 0;
    quad(x => mix("#B8662C", "#FFD08A", Math.sin(Math.PI * (x - sx0) / sw)), sx0, sx0 + sw, H * .74, H * .885);
    for (let i = 0; i < 6; i++) quad("#7A3F22", sx0 + sw * (i / 6 + .06), sx0 + sw * (i / 6 + .12), H * .745, H * .79);
    quad("#5A2E1C", sx0, sx0 + sw, H * .795, H * .803); quad("#160F18", sx0, sx0 + sw, H * .885, H * .985); quad("#E89A52", sx0, sx0 + sw, H * .885, H * .891);
    quad(x => Math.floor(x / 5) % 2 ? "#3B2A6E" : "#1C1840", sx0 - 2, sx0 + sw + 3, H * .705, H * .745); quad("#7D66D8", sx0 - 2, sx0 + sw + 3, H * .705, H * .709);
    [.34, .66].forEach((p, i) => { const x = Math.round(sx0 + sw * p), y = Math.round(Y(x, H * .885)); s.R(c, "#0A0710", x - 3, y - 13 - i, 7, 13 + i); s.disc(c, "#0A0710", x, y - 16 - i, 3); R(c, "#FFB45E", x + 3, y - 12, 1, 10); });

    /* Screens on the walls: the pictures on them move, in frame() */
    s.screens = [{ x0: Math.round(wl * .2), x1: Math.round(wl * .84), a: H * (wide ? .46 : .4), b: H * .57, col: CY }, { x0: Math.round(W - wl * .86), x1: Math.round(W - wl * .16), a: H * (wide ? .67 : .62), b: H * .8, col: CY }];
    s.screens.forEach(q => { quad("#02040A", q.x0 - 2, q.x1 + 2, q.a - 4, q.b + 4); quad("#071C2C", q.x0, q.x1, q.a, q.b); });
    s.Y = Y;

    /* The signs */
    const k = wide ? 1.7 : 1.5, L = wide ? M - 30 : wl - 12, r = wide ? W - M + 6 : W - wl - 11;
    s.signs = [
      [neonSign("ラ|メン", CY, k, true, "#1C6F9A"), L, H * (wide ? .09 : .17)], [neonSign("ネオン", MG, k, true, "#6E2FA0"), r, H * (wide ? .14 : .2)],
      [neonSign("BAR7", VI, 1, false, MG), wide ? W - 62 : W - 61, H * .47], [neonSign("OPEN", AM, .9, false), sx0 + 4, H * .655],
      [neonSign("*", MG, 1.2, true, MG), 5, H * .31]
    ].slice(0, wide ? 4 : 5).map(([g, x, y], i) => ({ ...g, x: Math.round(x), y: Math.round(y), i }));
    /* Little ones, far off in the fog */
    [[-.17, .5, CY, 4, 15], [.2, .47, MG, 4, 18], [-.09, .56, MG, 3, 9], [.11, .55, CY, 8, 3], [.07, .5, VI, 3, 10], [-.23, .58, "#4C7DFF", 5, 9]].forEach(([dx, y, col, w, h]) => { const x = Math.round(vx + dx * W * (wide ? .6 : 1)), yy = Math.round(H * y); R(bx, mix(col, RAMP[4], .35), x, yy, w, h); for (let j = 1; j < Math.max(w, h) - 1; j += 2) R(bx, "#CFF6FF", x + (h > w ? 1 : j), yy + (h > w ? j : 1), h > w ? w - 2 : 1, 1); });

    /* Cables overhead */
    [[.02, .1, .1], [.1, .05, .13], [.26, .2, .08], [.3, .36, .07]].forEach(([a, b, sag], i) => { for (let x = wide ? 0 : 6; x < W; x++) { if (wide && x > M && x < W - M) continue; const p = x / W; R(c, i & 1 ? "#02040A" : "#060A15", x, H * (a + (b - a) * p) + Math.sin(p * Math.PI) * H * sag, 1, i === 1 ? 2 : 1); } });

    /* Steam, as one soft puff drawn many times */
    const puff = tint => { const p = canvas(40, 40), q = p.getContext("2d"), g = q.createRadialGradient(20, 20, 0, 20, 20, 20); g.addColorStop(0, tint + "99"); g.addColorStop(.5, tint + "3C"); g.addColorStop(1, tint + "00"); q.fillStyle = g; q.fillRect(0, 0, 40, 40); return p; };
    s.puffs = [puff("#8FEAF7"), puff("#D79BFF")];
    s.vents = [[wide ? M * .82 : W * .24, H * .875, 0], [wide ? W - M * .72 : W * .74, H * .93, 1]];
    s.vents.forEach(([x, y]) => { for (let j = 0; j < 5; j++) for (let i = -13 - j; i < 13 + j; i++) R(c, i % 3 ? "#0A1A28" : "#5FD3E6", x + i, y + j); });
    s.out = -99;
  },

  frame(s, t) {
    if (s.day) return duskFrame(s, t);
    const { W, H, M, cx, rnd, R, mix, vx, vy, wl, wide, Y } = s, T = t - s.out, dark = T >= 0 && T < 3.4;
    const mid = x => wide && x > M && x < W - M;
    /* An elevated train through the fog */
    const ry = Math.round(H * .43); R(cx, "#0C2030", 0, ry, W, 3); R(cx, "#2C6B80", 0, ry, W, 1);
    for (let x = Math.round(vx % 34); x < W; x += 34) R(cx, "#0C2030", x, ry, 3, H * .3);
    { const p = t % 15 * 46 - 130; if (p < W + 10) { R(cx, "#0A1826", p, ry - 11, 122, 11); R(cx, "#3E93A8", p, ry - 11, 122, 1); for (let i = 0; i < 24; i++) if (i % 8 !== 7) R(cx, i % 8 === 3 ? "#C9A0F5" : "#BDF3FC", p + 3 + i * 5, ry - 8, 3, 4); R(cx, "#FFFFFF", p + 121, ry - 5, 2, 2); } }
    /* Small traffic far away */
    for (let k = 0; k < 7; k++) { const w = W + 20, x = ((rnd(k + 3) * w + (k & 1 ? 1 : -1) * t * (5 + k)) % w + w) % w - 10, y = H * (.2 + rnd(k + 9) * .2); R(cx, "#0A1826", x, y, 5, 2); R(cx, k & 1 ? "#D8FAFF" : MG, x + 5, y); R(cx, k & 1 ? MG : "#D8FAFF", x - 1, y); }
    /* The taxi, with blue light under it */
    taxi(s, (t * 13 + W * .52) % (W + 170) - 85, H * (wide ? .3 : .345) + Math.sin(t * 1.3) * 3);
    /* Patrol drones */
    [[.42, .52, 0], [.63, .27, 2]].forEach(([px, py, o]) => { const x = Math.round(W * px + Math.sin(t * .5 + o) * 14), y = Math.round(H * py + Math.sin(t * 1.4 + o) * 4), f = Math.floor(t * 10) & 1; R(cx, "#050810", x - 5, y, 11, 3); R(cx, "#050810", x - 3, y + 3, 7, 2); R(cx, "#5E8FA6", x - 11 + f, y - 2, 8, 1); R(cx, "#5E8FA6", x + 4 - f, y - 2, 8, 1); if (Math.sin(t * 5 + o) > -.3) R(cx, MG, x - 1, y + 1, 3, 2); });

    cx.drawImage(s.front, 0, 0);

    /* The moving pictures */
    if (!dark || T > 2.4) s.screens.forEach((q, k) => { const b = Math.floor(t * 3);
      for (let x = q.x0; x < q.x1; x++) { const a = Math.round(Y(x, q.a)), e = Math.round(Y(x, q.b)), n = e - a, bar = .25 + .6 * rnd((x >> 2) + (b >> 1) * .37 + k * 50), wave = a + n * (.42 + Math.sin(x * .22 + t * 2) * .13);
        for (let y = a; y < e; y += 2) { const v = rnd((x >> 1) * 3.7 + (y >> 2) * 11.3 + (b >> 2)); R(cx, y > e - n * bar * .5 ? "#1FA9C6" : v > .8 ? "#2AC4DE" : v > .55 ? "#125A72" : "#0A2F42", x, y); }
        R(cx, k ? "#FF7AD0" : "#D8FBFF", x, wave, 1, 1); } });

    /* The signs, one with a loose wire, and what the wet street does with them */
    const loose = Math.floor(t / 4) % s.signs.length, lp = t % 4;
    s.signs.forEach(g => {
      let a = .93 + Math.sin(t * 2 + g.i) * .07; if (g.i === loose && (lp > 1 && lp < 1.15 || lp > 1.4 && lp < 1.65)) a = .3; if (dark) a = T > 1.5 + g.i * .35 ? 1 : .1;
      cx.globalAlpha = a; cx.drawImage(g.cv, g.x - g.pad, g.y - g.pad);
      const mx = g.x + g.w / 2, base = Math.round(Math.max(s.floorAt(mx), H * .8)) + 3, n = Math.min(H - base, Math.round(g.h * 1.1));
      for (let j = 0; j < n; j += 2) { cx.globalAlpha = a * .5 * (1 - j / n) * (.55 + .45 * rnd(j + g.i * 9 + Math.floor(t * 3) * .1)); const wob = Math.sin(j * .55 + t * 2.6 + g.i) * (1 + j * .05), ww = g.w * (.5 + rnd(j * 1.3 + g.i) * .5); R(cx, g.col, mx - ww / 2 + wob, base + j, ww, 1); }
      cx.globalAlpha = 1;
    });

    /* Someone walking away */
    {
      const x = Math.round(vx + (wide ? 0 : W * .02)), y = Math.round(H * .845), st = Math.floor(t * 2.5) % 4, b = st & 1, ink = "#03050A";
      const row = (yy, a, n) => { R(cx, ink, x + a, yy, n, 1); R(cx, "#2FA9C4", x + a, yy); R(cx, "#B02C86", x + a + n - 1, yy); };
      cx.globalAlpha = .6; for (let j = 0; j < 30; j++) R(cx, ink, x - 7 + Math.sin(j * .5 + t * 2) * 1.5 + j * .1, y + j, 14 - j * .25, 1); cx.globalAlpha = 1;
      for (let j = 0; j < 9; j++) row(y - 52 + b + j, -[2, 3, 4, 4, 5, 5, 5, 4, 4][j], [5, 7, 9, 9, 11, 11, 11, 9, 9][j]);
      for (let j = 0; j < 31; j++) { const w = Math.min(9, 5 + j) + Math.floor(j / 9); row(y - 43 + b + j, -w + (j > 22 ? (st > 1 ? 1 : 0) : 0), w * 2 + 1); }
      [[-6, st === 0 ? 3 : 0], [2, st === 2 ? 3 : 0]].forEach(([a, up]) => { for (let j = 0; j < 12 - up; j++) row(y - 12 + j, a, 5); R(cx, ink, x + a - 1, y - up, 6, 1); });
      R(cx, "#16324A", x, y - 40 + b, 1, 26); R(cx, MG, x - 6, y - 36 + b, 1, 9); R(cx, CY, x - 3, y - 47 + b, 7, 1);
    }
    /* Steam off the grates and the noodle counter */
    [...s.vents, [wide ? 40 : 20, H * .8, 2]].forEach(([x, y, k]) => { for (let i = 0; i < 9; i++) { const p = (t * .17 + i / 9 + k * .31) % 1, z = 12 + p * 46; cx.globalAlpha = Math.sin(p * Math.PI) * (k === 2 ? .3 : .8); cx.drawImage(s.puffs[k === 1 ? 1 : 0], x - z / 2 + Math.sin(p * 5 + i + k) * 8 * p, y - z / 2 - p * H * .2, z, z); } });
    cx.globalAlpha = 1;
    if (dark) { cx.globalAlpha = T < 1.5 ? .72 : Math.max(0, .72 * (1 - (T - 1.5) / 1.9)); R(cx, "#010208", 0, 0, W, H); cx.globalAlpha = 1; }
    /* Rain */
    for (let i = 0; i < (wide ? 230 : 120); i++) { const v = 150 + rnd(i) * 130, y = (rnd(i + 70) * H + t * v) % (H + 14) - 10, x = ((rnd(i + 300) * W - y * .1) % W + W) % W; cx.globalAlpha = mid(x) ? .13 : .16 + rnd(i + 5) * .22; R(cx, i % 9 ? "#9FEBFA" : "#F0A0E0", x, y, 1, 5 + i % 6); }
    for (let i = 0; i < 26; i++) { const p = (t * 1.6 + rnd(i)) % 1, k = Math.floor(t * 1.6 + rnd(i)), x = rnd(i * 7 + k) * W, y = H - rnd(i * 3 + k * 5) * H * .13; cx.globalAlpha = (1 - p) * .5; R(cx, "#9FEBFA", x - p * 4, y, 2 + p * 7, 1); }
    cx.globalAlpha = 1;
  },

  /* Each click is a ping. Every tenth one trips the breaker, and the signs come back one by one. */
  empty(e, n) {
    const said = ["ping", "pong", "access granted", "who's there?", "low battery", "signal lost", "keep walking", WORLD_SCENE.day ? "7:42 p.m." : "3:07 a.m.", "nice hat"];
    if (n % 10 === 0) { WORLD_SCENE.out = WORLD_SCENE.clock || 0; worldSpot(e, [['"oops', 0, -44, 0]]); return; }
    worldSpot(e, [['"' + said[(n - 1) % said.length], 0, -44, 0], ...bitRing(["spark"], 8, 48, 1.5)]);
    if (!calm()) { const d = worldThing("cyber-ping", "", 1100); d.style.left = e.clientX + "px"; d.style.top = e.clientY + "px"; }
  }
};

/* ---------- Sprites ----------
   Drawn as left halves, right-aligned to the middle. The edge facing left catches
   cyan light and the edge facing right catches magenta. */
const INK = { K: "#04060E", 1: "#101A30", 2: "#1B2945", 3: "#2B4068", 4: "#4A6698", C: CY, c: "#14566E", d: "#0B3348", M: MG, m: "#8E2A7C", V: VI, W: "#EAFBFF", Y: AM, y: "#A8683A", E: "#EAFBFF" };
function lit(half, opt = {}) {
  const w = Math.max(...half.map(r => r.length)), px = half.map(r => r.padStart(w, ".")).map(r => opt.whole ? r : r + [...r].reverse().join("")), full = px[0].length, at = (x, y) => px[y] && px[y][x] && px[y][x] !== "." ? px[y][x] : "";
  const inks = { ...INK, ...opt.ink };
  let body = "", eyes = "", tail = "";
  const ink = (x, y) => { const c = at(x, y); if (!c) return ""; if (c === "E" || c === "H") return opt.lid || INK.K; if ("K1234".includes(c)) { if (!at(x - 1, y)) return "#2BB8D4"; if (!at(x + 1, y)) return "#D236A0"; if (!at(x, y - 1)) return opt.top || "#5C7FC4"; } return inks[c]; };
  px.forEach((r, y) => [...r].forEach((c, x) => {
    const f = ink(x, y), dot = f => `<rect x="${x}" y="${y}" width="1" height="1" style="fill:${f}"/>`;
    if (!f) return;
    if (opt.eyes && "tTu".includes(c)) tail += dot(f); else body += dot(f);
    if (opt.eyes && opt.eyes[c]) eyes += dot(opt.eyes[c]);
  }));
  return { px, svg: `<svg class="friend" aria-hidden="true" focusable="false" shape-rendering="crispEdges" viewBox="0 0 ${full} ${px.length}" style="--w:${full};--h:${px.length}">${body}${tail ? `<g class="friend-tail">${tail}</g>` : ""}${eyes ? `<g class="friend-eyes">${eyes}</g>` : ""}</svg>` };
}
/* Mavi, as he sits in js/friends.js, in his own grey and white, with neon light on his edges */
const MAVI = { whole: true, top: "#8FB4F5", lid: "#A3ABBF", eyes: { E: "#1A1440", H: "#FFFFFF" }, ink: { g: "#A3ABBF", d: "#7C859C", w: "#FFFFFF", P: "#FF9CCB", F: "#1A1440", c: "#2F6BFF", Y: "#FFE9A8", T: "#A3ABBF", u: "#FFFFFF", t: "#D236A0" } };
Object.assign(WORLD_SPRITES, {
  mavi: lit([".K........K.....", "KgK......KgK....", "KPgKKKKKKgPK....", "KgggdggdgggK....", "KggggwwggggK....", "KgHEgwwgHEgK....", "KgEEgwwgEEgK....", "KgFFwPPwFFgK....", "KgPwwddwwPgK....", ".KwwwwwwwwK.....",
    "..KccccccK......", "..KgwYYwgK...tt.", ".KggwwwwggK.tuut", ".KgwwwwwwgKKtTTt", ".KgwKwwKwgggggK.", "..KKKKKKKKKKKK.."], MAVI),
  can: lit(["1444", "CCCC", "CCWW", "CCCW", "MMMM", "CCCC", "CCCC", "1333"]),
  chipset: lit(["..C.C.C", ".111111", "C122222", ".12KKKK", "C12KMMM", ".12KMWW", "C12KMWW", ".12KMMM", "C12KKKK", ".122222", ".111111", "..C.C.C"]),
  spark: lit(["..C", "..W", "CWW", "..W", "..C"].map(r => r + ".").map(r => r.slice(0, 3)))
});
/* The heart, in this alley's magenta */
WORLD_SPRITES.heart = lit([".MM.MM.", "MWMMMMm", "MMMMMMm", ".MMMMm.", "..MMm..", "...m..."], { whole: true });
})();
