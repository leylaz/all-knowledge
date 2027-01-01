/* Pictures for the region Data Structures for the Hot Path (hotds): fixed
   node arrays, the open-addressing table, the LRU cache, packed arrays, the
   Fenwick tree, the design framework (hp-d-*) and the chunk reader (hp-c-*). Added to ANIMS (js/visual.js) as hp-*, drawn with the mf*
   helpers and colors of js/containers.js, which loads first.
   The walk-throughs run the same algorithm as the C++ on the page and draw each
   state it passes through, so a picture can't disagree with the code.
   No DOM access here: tools/check.js loads this file. */

/* What the colors mean here. mfDraw() prints the ones a drawing used. */
const HP_KEY = { rbp: "index", spill: "element", canary: "sentinel", pad: "empty", red: "hole" };
const hpDraw = (h, s, names) => mfDraw(h, s, Object.assign({}, HP_KEY, names));
const hpChg = (on, s) => on ? `<g class="chg">${s}</g>` : s;
const hpMid = (x, y, t, cls) => mfText(x, y, t, cls || "note", "middle");
/* The table's hash on a tiny table: the top `bits` bits of key * odd constant. */
const hpHome = (key, bits) => Number(((BigInt(key) * 0x9E3779B97F4A7C15n) & 0xFFFFFFFFFFFFFFFFn) >> BigInt(64 - bits));

/* ---------- Table slots: two lines per slot, the element and its home ----------
   slots: { slot: [name, home] }, o: { show, w, x, y, hl, hole } */
function hpSlots(slots, o) {
  const w = o.w, y = o.y || 62, x0 = o.x === undefined ? (680 - w * o.show.length) / 2 : o.x;
  return o.show.map((i, k) => {
    const x = x0 + k * w, e = slots[i], kind = e ? "spill" : i === o.hole ? "red" : "pad";
    const box = `<rect class="c k-${kind}" x="${x}" y="${y}" width="${w}" height="44"/>` +
      (e ? hpMid(x + w / 2, y + 18, e[0], "mono") + hpMid(x + w / 2, y + 34, "home " + e[1]) : hpMid(x + w / 2, y + 26, i === o.hole ? "hole" : "empty"));
    return hpChg(o.hl === i, box) + hpMid(x + w / 2, y + 60, "slot " + i);
  }).join("");
}
const hpMid0 = (o, i) => { const x0 = (680 - o.w * o.show.length) / 2; return x0 + o.show.indexOf(i) * o.w + o.w / 2; };
/* An arc over the slots, from slot a to slot b. */
const hpArc = (o, a, b) => { const p = hpMid0(o, a), q = hpMid0(o, b); return mfTo(`M${p},59 C${p},22 ${q},22 ${q},59`); };

/* Backward-shift deletion, one frame per element looked at. */
function hpErase(size, start, del, show) {
  const s = Object.assign({}, start), M = size - 1, w = Math.min(120, 640 / show.length), frames = [], H = 196;
  const snap = (extra, o, notes) => {
    const c = Object.assign({}, s), opt = Object.assign({ show, w }, o);
    return () => hpDraw(H, hpSlots(c, opt) + (extra ? extra(opt) : "") + (notes || []).map((t, k) => hpMid(340, 146 + k * 17, t)).join(""));
  };
  let hole = +Object.keys(s).find(k => s[k][0] === del);
  frames.push({ label: "Before", svg: snap(null, { hl: hole }), cap: `${del} is in slot ${hole} and is about to be deleted.` });
  delete s[hole];
  let i = (hole + 1) & M, moved = 0;
  for (; s[i]; i = (i + 1) & M) {
    const [name, h] = s[i], dh = (i - h) & M, dg = (i - hole) & M, mv = dh >= dg, from = i, to = hole;
    frames.push({
      label: `Look at slot ${i}`,
      svg: snap(mv ? o => hpArc(o, from, to) : null, { hl: i, hole }, [`from its home to here: (${i} − ${h}) & ${M} = ${dh}`, `from the hole to here: (${i} − ${hole}) & ${M} = ${dg}`]),
      cap: mv ? `${name} is ${dh} past its home and ${dg} past the hole. ${dh} ≥ ${dg}, so the hole is at or after its home and ${name} may move there. Slot ${i} becomes the new hole.`
        : `${name} is ${dh} past its home and ${dg} past the hole. ${dh} &lt; ${dg}, so moving it to slot ${hole} would put it before its home, where no lookup would ever see it. It stays.`
    });
    if (mv) { s[hole] = s[i]; delete s[i]; hole = i; moved++; }
  }
  frames.push({ label: `Stop at slot ${i}`, svg: snap(null, {}),
    cap: `Slot ${i} is empty, so nothing after it was pushed there from before it, and the walk stops. Slot ${hole} is marked empty. ${moved} element${moved === 1 ? "" : "s"} moved.` });
  return frames;
}
const hpEraseAnim = (title, intro, ...a) => ({ kind: "steps", title, intro, height: 196, frames: hpErase(...a) });

/* ---------- A ring of nodes: names[0] is the sentinel ---------- */
function hpRing(y, names, hl, loose) {
  const n = names.length, w = 72, gap = 40, x0 = 24, at = i => x0 + i * (w + gap);
  let s = "";
  names.forEach((t, i) => {
    s += hpChg(hl === t, `<rect class="c k-${i ? "spill" : "canary"}" x="${at(i)}" y="${y}" width="${w}" height="28" rx="4"/>` + hpMid(at(i) + w / 2, y + 18, t, "mono"));
    if (i) s += mfTo(`M${at(i) - gap + 3},${y + 14} H${at(i) - 3}`, true);
  });
  const e = at(n - 1) + w / 2, b = y + 46;
  s += n > 1 ? mfTo(`M${e},${y + 31} V${b - 8} Q${e},${b} ${e - 8},${b} H${x0 + w / 2 + 8} Q${x0 + w / 2},${b} ${x0 + w / 2},${b - 8} V${y + 31}`, true) : "";
  if (loose) s += hpChg(true, `<rect class="c k-spill" x="${600}" y="${y}" width="${w}" height="28" rx="4"/>` + hpMid(600 + w / 2, y + 18, loose, "mono"));
  return s;
}
/* Nodes in index order, one column each. cols: [header, [[kind, label, value, changed]]] */
const hpCols = (x, y, w, cols, h = 22) => cols.map(([head, rows], i) =>
  hpMid(x + i * w + (w - 8) / 2, y - 6, head) + rows.map((r, k) => hpChg(r[3], mfRow(x + i * w, y + k * h, w - 8, r[0], r[1], r[2], h))).join("")).join("");

/* ---------- Page 1: unlink B and move it to the front ---------- */
const hpUnlink = (() => {
  const name = ["sentinel", "A", "B", "C", "D"], n = [[4, 1], [0, 2], [1, 3], [2, 4], [3, 0]].map(([next, prev]) => ({ next, prev })), frames = [];
  const snap = (label, cap, chg, loose) => {
    const st = n.map(v => Object.assign({}, v)), ring = ["sentinel"];
    for (let i = st[0].next; i; i = st[i].next) ring.push(name[i]);
    frames.push({ label, cap, svg: () => hpDraw(232, mfText(16, 18, "The list, most recent first", "hd") + hpRing(30, ring, "B", loose) +
      mfText(16, 112, "The same nodes in the array", "hd") +
      hpCols(16, 140, 130, st.map((v, i) => [`[${i}]`, [["rbp", "next", v.next, chg.includes(i + "n")], ["rbp", "prev", v.prev, chg.includes(i + "p")], [i ? "spill" : "canary", i ? "order " + name[i] : "sentinel"]]]))) });
  };
  snap("A message arrives for B", "The caller holds B's index, 2. Nothing has to be searched.", []);
  const i = 2, p = n[i].prev, x = n[i].next;
  n[p].next = x; n[x].prev = p;
  snap("Unlink B", `Two writes, in B's neighbors: node ${p}'s next becomes ${x}, and node ${x}'s prev becomes ${p}. B's own fields are stale and nobody follows them.`, [p + "n", x + "p"], "B");
  const f = n[0].next;
  n[i].next = f; n[i].prev = 0;
  snap("Aim B at its new neighbors", `The front of the list is the sentinel's next, node ${f}. B's next becomes ${f} and its prev becomes 0, the sentinel.`, ["2n", "2p"], "B");
  n[f].prev = i; n[0].next = i;
  snap("Link B in at the front", `Node ${f}'s prev and the sentinel's next both become ${i}. Six writes in all, no branch, and no order moved in memory.`, [f + "p", "0n"]);
  return frames;
})();

/* ---------- Page 1: the free list ---------- */
const hpFree = (() => {
  const nx = [3, 0, 4, 1, 5, 0], frames = [], used = new Set([1, 3]);
  let free = 2;
  const snap = (label, cap, chg) => {
    const a = nx.slice(), u = new Set(used), chain = [];
    for (let i = free; i; i = a[i]) chain.push(i);
    frames.push({ label, cap, svg: () => {
      let s = mfText(16, 18, "The array", "hd") + hpCols(16, 46, 108, a.map((v, i) => [`[${i}]`, [["rbp", "next", v, chg.includes(i)], [i === 0 ? "canary" : u.has(i) ? "spill" : "pad", i === 0 ? "sentinel" : u.has(i) ? "order" : "free"]]]));
      s += mfText(16, 124, "The free list", "hd") + hpChg(chg.includes("f"), mfRow(16, 134, 100, "local", "free_", chain[0] || 0, 28));
      chain.forEach((i, k) => { const x = 166 + k * 110; s += mfTo(`M${x - 50},148 H${x - 3}`) + `<rect class="c k-pad" x="${x}" y="134" width="60" height="28"/>` + hpMid(x + 30, 152, `[${i}]`, "mono"); });
      return hpDraw(200, s + mfText(166 + chain.length * 110 - 42, 152, "then 0: the end", "note"), { local: "head of the free list" });
    } });
  };
  snap("Two slots in use", "Slots 1 and 3 hold orders. The free slots 2, 4 and 5 are chained through their own next fields, so the free list takes no extra memory.", []);
  const i = free; free = nx[i]; nx[i] = nx[0]; nx[0] = i; used.add(i);
  snap("Take a slot", "One load and one store: free_ gives slot 2, and slot 2's next gives the new head, 4. Then slot 2 is linked into the order list, so its next field changes meaning.", ["f", 2, 0]);
  nx[3] = 0; nx[1] = free; free = 1; used.delete(1);
  snap("Give slot 1 back", "The order in slot 1 is done. After unlinking it, its next points at the old head, 4, and free_ becomes 1. The slot used last is the next one taken, so it is probably still in the cache.", ["f", 1, 3]);
  return frames;
})();

/* ---------- Page 2: insert and lookup, then the lost key ---------- */
const HP_P = { show: [3, 4, 5, 6, 7], w: 112 };
const hpProbe = (slots, probes, notes, o) => () => hpDraw(196, hpSlots(slots, Object.assign({}, HP_P, o)) +
  probes.map((i, k) => hpMid(hpMid0(HP_P, i), 50, "probe " + (k + 1), "ptr")).join("") + notes.map((t, k) => hpMid(340, 146 + k * 17, t)).join(""));
const HP_Y = { 5: ["Y", 5] }, HP_YX = { 5: ["Y", 5], 6: ["X", 5] };

/* ---------- Page 3: the LRU cache, 4 nodes and 8 slots ----------
   Homes are the page's hash on the real packed symbols, 3 bits. */
const hpPack = s => [...s].reduce((k, c, i) => k | BigInt(c.charCodeAt(0)) << BigInt(8 * i), 0n);
function hpLruSvg(st, o) {
  o = o || {};
  const ring = ["sentinel"], loose = o.loose;
  for (let i = st.n[0].next; i; i = st.n[i].next) ring.push(st.n[i].key);
  let s = mfText(16, 18, "The table: symbol and node index, 8 slots", "hd");
  s += st.t.map((e, i) => { const x = 16 + i * 81;
    return hpChg((o.slot || []).includes(i), `<rect class="c k-${e ? "spill" : "pad"}" x="${x}" y="28" width="81" height="40"/>` +
      (e ? hpMid(x + 40, 44, e[0], "mono") + hpMid(x + 40, 60, "node " + e[1]) : hpMid(x + 40, 52, "empty"))) + hpMid(x + 40, 82, "slot " + i); }).join("");
  s += mfText(16, 112, "The node array", "hd");
  s += hpCols(16, 138, 130, st.n.map((v, i) => [`[${i}]`, [[i ? "spill" : "canary", i ? v.key || "" : "sentinel", undefined, (o.node || []).includes(i + "k")],
    ["rbp", "next", v.next, (o.node || []).includes(i + "n")], ["rbp", "prev", v.prev, (o.node || []).includes(i + "p")], [i ? "spill" : "pad", i ? "data, 48 B" : "unused", undefined, (o.node || []).includes(i + "k")]]]));
  s += mfText(16, 252, "The order of use, most recent first", "hd") + hpRing(262, ring, o.hl, loose);
  return o.raw ? s : hpDraw(338, s, { pad: "empty or unused" });
}
const hpLru = (() => {
  const t = Array(8).fill(null), n = [0, 1, 2, 3, 4].map(() => ({ next: 0, prev: 0, key: "" })), home = k => hpHome(hpPack(k), 3);
  const find = k => { let i = home(k); while (t[i] && t[i][0] !== k) i = (i + 1) & 7; return i; };
  const unlink = x => { const a = n[x].prev, b = n[x].next; n[a].next = b; n[b].prev = a; return [a + "n", b + "p"]; };
  const front = x => { const f = n[0].next; n[x].next = f; n[x].prev = 0; n[f].prev = x; n[0].next = x; return [x + "n", x + "p", f + "p", "0n"]; };
  const erase = hole => { const mv = []; for (let i = (hole + 1) & 7; t[i]; i = (i + 1) & 7) if (((i - home(t[i][0])) & 7) >= ((i - hole) & 7)) { mv.push([t[i][0], i, hole]); t[hole] = t[i]; hole = i; } t[hole] = null; return mv; };
  const copy = () => ({ t: t.map(e => e && e.slice()), n: n.map(v => Object.assign({}, v)) });
  ["AMZN", "TSLA", "AAPL", "MSFT"].forEach((k, i) => { n[i + 1].key = k; front(i + 1); t[find(k)] = [k, i + 1]; });
  const still = copy(), hit = [], evict = [];
  const add = (to, label, cap, o) => { const c = copy(); to.push({ label, cap, svg: () => hpLruSvg(c, o) }); };
  const probes = k => { const r = []; let i = home(k); for (;; i = (i + 1) & 7) { r.push(i); if (!t[i] || t[i][0] === k) return r; } };
  /* A hit on TSLA. */
  let p = probes("TSLA"), x = t[p[p.length - 1]][1];
  add(hit, "Look up TSLA", `TSLA hashes to slot ${p[0]}, which holds ${t[p[0]][0]}, so the search goes on to slot ${p[1]} and finds TSLA. Its entry says node ${x}.`, { slot: p });
  let c1 = unlink(x);
  add(hit, "Unlink its node", `Node ${x} knows both neighbors, so two writes take it out of the middle of the list. The table is not touched.`, { node: c1, loose: "TSLA" });
  c1 = front(x);
  add(hit, "Link it in at the front", "Four writes make it the most recently used. Its data is returned from the same node, which never moved.", { node: c1, hl: "TSLA" });
  /* NVDA into the full cache. */
  p = probes("NVDA");
  add(evict, "NVDA misses", `NVDA hashes to slot ${p[0]}. The search passes ${p.slice(0, -1).map(i => t[i][0]).join(" and ")} and stops at slot ${p[p.length - 1]}, which is empty. All four nodes are in use, so one has to go.`, { slot: p });
  x = n[0].prev; const old = n[x].key; c1 = unlink(x);
  add(evict, "Take the tail", `The sentinel's prev is the node used longest ago: node ${x}, ${old}. Unlink it. The node still holds its key, which is how we find its table entry next.`, { node: c1, loose: old });
  const at = find(old), mv = erase(at);
  add(evict, `Erase ${old} from the table`, `${old} was in slot ${at}. Backward shift closes the gap: ${mv.map(([k, a, b]) => `${k} moves from slot ${a} to ${b}`).join(", and ")}. The entries moved, but the node numbers inside them are still right, because no node moved.`, { slot: mv.map(m => m[2]), loose: old });
  n[x].key = "NVDA"; c1 = front(x);
  add(evict, "Reuse the node", `Node ${x} now gets NVDA's key and data and goes to the front. Nothing was freed and nothing was allocated.`, { node: c1.concat(x + "k"), hl: "NVDA" });
  const q = find("NVDA"); t[q] = ["NVDA", x];
  add(evict, "Search again, then insert", `The erase moved entries, so the empty slot found at the start (slot ${p[p.length - 1]}) is out of date. A new search from slot ${p[0]} stops at slot ${q}, and NVDA goes there. In slot ${p[p.length - 1]} it would sit behind an empty slot and never be found.`, { slot: [q], hl: "NVDA" });
  return { still, hit, evict };
})();

/* ---------- Page 4: the ring buffer. Trade k is the k-th ever pushed. ---------- */
const hpRingBuf = (() => {
  const CAP = 8, X = 60, W = 70, frames = [];
  const draw = (head, tail, o) => () => {
    const live = {};
    for (let k = head; k < tail; k++) live[k & 7] = k;
    let s = mfText(X, 20, "buf, 8 slots", "hd");
    for (let i = 0; i < CAP; i++) s += hpChg(o.hl === i, mfCells(X + i * W, 32, W, [live[i] !== undefined ? ["spill", "trade " + live[i]] : ["pad", ""]], 34)) + hpMid(X + i * W + W / 2, 80, "slot " + i);
    const mark = (k, t, y) => hpMid(X + (k & 7) * W + W / 2, y, "▲ " + t, "ptr");
    s += mark(head, "head", 98) + mark(tail, "tail", 98) + (o.i !== undefined ? mark(head + o.i, "i = " + o.i, 98) : "");
    s += mfRow(X, 118, 150, "local", "head", head) + mfRow(X + 170, 118, 150, "local", "tail", tail) + mfRow(X + 340, 118, 220, "local", "size = tail − head", tail - head);
    return hpDraw(176, s, { local: "counter" });
  };
  frames.push({ label: "Six trades, wrapped", svg: draw(5, 11, {}), cap: "We keep the last N = 6 trades in 8 slots. The counters have never been masked: head is 5 and tail is 11, so there are 6 trades. Trades 8, 9 and 10 wrapped around to slots 0, 1 and 2." });
  frames.push({ label: "Read the trade at i = 4", svg: draw(5, 11, { i: 4, hl: 1 }), cap: "(head + i) & mask = (5 + 4) & 7 = 1. Slot 1 holds trade 9, and 9 is 5 + 4: the trade at i = 4, counting from the oldest at i = 0. One add, one AND, one load." });
  frames.push({ label: "Push trade 11: drop the oldest", svg: draw(6, 11, {}), cap: "The size is already 6, so head goes from 5 to 6. That alone drops trade 5. Nothing is moved or erased." });
  frames.push({ label: "Push trade 11: write it", svg: draw(6, 12, { hl: 3 }), cap: "The new trade goes to slot 11 & 7 = 3, and tail becomes 12. The size is 12 − 6 = 6 again." });
  return frames;
})();

/* ---------- Page 4: delete from the packed array, with its table ---------- */
function hpPackedSvg(ids, count, t, o) {
  let s = mfText(16, 18, "ids, packed", "hd");
  for (let i = 0; i < 6; i++) s += hpChg((o.a || []).includes(i), mfCells(16 + i * 92, 28, 92, [i < count ? ["spill", ids[i]] : ["pad", o.stale === i ? ids[i] + " (old)" : ""]], 30)) + hpMid(16 + i * 92 + 46, 73, "[" + i + "]");
  s += mfRow(584, 28, 80, "local", "count", count, 30);
  if (o.move) { const a = 16 + o.move[0] * 92 + 46, b = 16 + o.move[1] * 92 + 46; s += mfTo(`M${a},76 C${a},104 ${b},104 ${b},76`); }
  s += mfText(16, 122, "The table: ID to index", "hd") + t.map((e, i) => { const x = 16 + i * 81;
    return hpChg((o.t || []).includes(i), `<rect class="c k-${e ? "spill" : "pad"}" x="${x}" y="132" width="81" height="40"/>` +
      (e ? hpMid(x + 40, 148, e[0], "mono") + hpMid(x + 40, 164, "index " + e[1]) : hpMid(x + 40, 156, "empty"))) + hpMid(x + 40, 186, "slot " + i); }).join("");
  return hpDraw(220, s, { local: "elements in use" });
}
const hpPacked = (() => {
  const ids = [1041, 2307, 3118, 4620, 5093], t = Array(8).fill(null), frames = [];
  let count = 5;
  const find = k => { let i = hpHome(k, 3); while (t[i] && t[i][0] !== k) i = (i + 1) & 7; return i; };
  ids.forEach((k, i) => { t[find(k)] = [k, i]; });
  const add = (label, cap, o) => { const a = ids.slice(), c = count, tt = t.map(e => e && e.slice()); frames.push({ label, cap, svg: () => hpPackedSvg(a, c, tt, o) }); };
  const id = 2307, s = find(id), hole = t[s][1], last = count - 1, moved = ids[last];
  add(`Find ${id}`, `The caller names the order by its ID. The table says ${id} is at index ${hole}.`, { t: [s], a: [hole] });
  ids[hole] = moved; count--;
  add("Move the last element into its place", `The last element, ${moved}, is copied from index ${last} to index ${hole}, and count drops to ${count}. The array has no hole. But the table still says ${moved} is at index ${last}, which is no longer in use.`, { a: [hole], stale: last, move: [last, hole], t: [find(moved)] });
  t[find(moved)][1] = hole;
  add(`Update ${moved}'s entry`, `${moved} moved, so its table entry must say index ${hole}. Without this step the next delete of ${moved} would overwrite the wrong element.`, { t: [find(moved)], a: [hole] });
  let h = find(id); const mv = [];
  for (let i = (h + 1) & 7; t[i]; i = (i + 1) & 7) if (((i - hpHome(t[i][0], 3)) & 7) >= ((i - h) & 7)) { mv.push(`${t[i][0]} moves from slot ${i} to ${h}`); t[h] = t[i]; h = i; }
  t[h] = null;
  add(`Erase ${id} from the table`, `Backward-shift deletion removes the entry${mv.length ? ": " + mv.join(", and ") : ". The next slot is empty, so nothing shifts"}. Every ID in the array has one entry, and every entry points below count.`, { t: [h] });
  return frames;
})();

/* ---------- Page 5: the Fenwick tree as bars ---------- */
const HP_W = [0, 5, 3, 7, 2, 6, 4, 1, 8];
function hpTree(w) { const t = Array(9).fill(0); for (let i = 1; i <= 8; i++) for (let j = i; j <= 8; j += j & -j) t[j] += w[i]; return t; }
/* hl: outlined slots, el: outlined elements, dim: drawn faded, notes: lines at
   the bottom, raw: without the key, for a still figure */
function hpFen(t, w, o) {
  const X = 76, W = 72, row = { 8: 30, 4: 62, 2: 94, 1: 126 };
  let s = "";
  for (const [z, y] of Object.entries(row)) s += mfText(68, y + 17, `covers ${z}`, "note", "end");
  for (let i = 1; i <= 8; i++) {
    const z = i & -i, x = X + (i - z) * W, bar = `<rect class="c k-local" x="${x + 2}" y="${row[z]}" width="${z * W - 4}" height="26" rx="3"/>` +
      mfText(x + z * W - 10, row[z] + 17, `slot ${i}: ${t[i]}`, "mono", "end");
    s += (o.dim || []).includes(i) ? `<g class="dead">${bar}</g>` : hpChg((o.hl || []).includes(i), bar);
    s += hpChg((o.el || []).includes(i), mfCells(X + (i - 1) * W + 2, 172, W - 4, [["spill", w[i]]])) + hpMid(X + (i - 0.5) * W, 214, "element " + i);
  }
  s += mfText(68, 190, "weight", "note", "end");
  if (o.notes) s += o.notes.map((n, k) => mfText(X, 236 + k * 17, n, "ptr")).join("");
  return o.raw ? s : hpDraw(282, s, { local: "slot: the sum of the elements below it", spill: "weight" });
}
const hpBin = i => i.toString(2).padStart(4, "0");
const hpSum = (() => {
  const t = hpTree(HP_W), frames = [], seen = [];
  let r = 0;
  for (let i = 6; i; i -= i & -i) {
    r += t[i]; seen.push(i);
    const z = i & -i, next = i - z, hl = seen.slice(), tot = seen.map(k => t[k]).join(" + ");
    frames.push({ label: `Add slot ${i}`, svg: () => hpFen(t, HP_W, { hl, notes: [`sum = ${tot}${hl.length > 1 ? " = " + hl.reduce((a, k) => a + t[k], 0) : ""}`] }),
      cap: `Slot ${i} (${hpBin(i)}) covers ${z === 1 ? `element ${i}` : `elements ${i - z + 1} to ${i}`}. Clearing the lowest set bit gives ${next} (${hpBin(next)})${next ? `, and elements 1 to ${next} are still missing` : `, so nothing is missing. The sum is ${r}`}.` });
  }
  return frames;
})();
const hpUpd = (() => {
  const w = HP_W.slice(), t = hpTree(w), frames = [], seen = [], d = -6;
  w[5] = 0;
  for (let i = 5; i <= 8; i += i & -i) {
    const was = t[i]; t[i] += d; seen.push(i);
    const now = t.slice(), hl = seen.slice(), next = i + (i & -i);
    frames.push({ label: `Change slot ${i}`, svg: () => hpFen(now, w, { hl, el: [5], notes: [`slot ${i}: ${was} − 6 = ${now[i]}`] }),
      cap: `Slot ${i} (${hpBin(i)}) goes from ${was} to ${t[i]}. Adding its lowest set bit, ${i & -i}, gives ${next}${next <= 8 ? `, the next slot whose block contains element 5` : `, past the end of the tree, so the update is done`}.` });
  }
  return frames;
})();
const hpFind = (() => {
  const t = hpTree(HP_W), frames = [], dim = [];
  let p = 0, r = 20;
  for (let st = 8; st; st >>= 1) {
    const at = p + st, take = t[at] <= r, was = r, d = dim.slice(), from = p;
    if (take) { p = at; r -= t[at]; }
    const r1 = r, p1 = p;
    frames.push({ label: `Try slot ${at}`, svg: () => hpFen(t, HP_W, { hl: [at], dim: d, notes: [`roll left: ${was}, slot ${at} holds ${t[at]}`, take ? `${t[at]} ≤ ${was}: skip elements ${from + 1} to ${at}, roll left is ${r1}` : `${t[at]} > ${was}: the owner is inside this block`] }),
      cap: (take ? `The whole block ends at or before the roll, so the owner comes after element ${at}. Step past it and subtract its ${t[at]}.` : `The roll falls inside this block, so don't skip it.${st > 1 ? " Try a block half as big." : ""}`) +
        (st === 1 ? ` The step size is used up. ${p1} elements lie before the roll, so the owner is element ${p1 + 1}.` : "") });
    if (take) for (let k = 1; k <= at; k++) dim.push(k);
  }
  return frames;
})();

/* ---------- The framework page: round-trip times of numbered messages ----------
   slots: [message, time sent in µs] or null. The methods are the page's AckTimer. */
const hpAck = () => {
  const s = Array(8).fill(null);
  return {
    s, send: (m, t) => s[m & 7] ? false : (s[m & 7] = [m, t], true),
    ack: (m, t) => { const e = s[m & 7]; if (!m || !e || e[0] !== m) return 0; s[m & 7] = null; return t - e[1]; }
  };
};
const hpAckRow = (s, y, hl) => s.map((e, i) => { const x = 16 + i * 81;
  return hpChg(hl === i, `<rect class="c k-${e ? "spill" : "pad"}" x="${x}" y="${y}" width="81" height="44"/>` +
    (e ? hpMid(x + 40, y + 18, "msg " + e[0], "mono") + hpMid(x + 40, y + 34, `sent ${e[1]} µs`) : hpMid(x + 40, y + 26, "empty"))) + hpMid(x + 40, y + 60, "slot " + i); }).join("");
const HP_MSG = { spill: "message waiting for its ack" };
const HP_SENT = [[41, 10], [42, 14], [43, 21]];
const hpAckEdges = (() => {
  const frames = [], q = hpAck(), yes = r => r ? "returns " + r + " µs" : "returns 0: unknown";
  const add = (label, cap, hl, note) => { const c = q.s.map(e => e && e.slice()); frames.push({ label, cap, svg: () => hpDraw(150, hpAckRow(c, 34, hl) + hpMid(340, 18, note, "ptr"), HP_MSG) }); };
  add("Empty", "No message is waiting. An ack finds an empty slot, so it doesn't match anything, and the call says so.", 42 & 7, "ack(42) " + yes(q.ack(42, 45)));
  for (let m = 41; m <= 48; m++) q.send(m, 10 + 4 * (m - 41));
  const ok = q.send(49, 42);
  add("Full", "Messages 41 to 48 are all waiting. Message 49 belongs in slot 49 & 7 = 1, and message 41 is still there. So send returns false, and the sender waits. Nothing is overwritten.", 49 & 7, `send(49) returns ${ok}`);
  const r = q.ack(42, 45);
  add("An ack", "Slot 42 & 7 = 2 holds message 42. Return 45 µs − 14 µs = 31 µs, and mark the slot as empty.", 42 & 7, "ack(42) at 45 µs " + yes(r));
  add("The same ack again", "The slot is empty now, so the second ack for 42 matches nothing. Without the stored number it would be measured twice.", 42 & 7, "ack(42) at 47 µs " + yes(q.ack(42, 47)));
  add("A number that was never sent", "Message 51 would be in slot 51 & 7 = 3, which holds message 43. The numbers differ, so the ack is rejected and message 43 is left alone.", 51 & 7, "ack(51) at 48 µs " + yes(q.ack(51, 48)));
  return frames;
})();

/* ---------- The chunk reader ----------
   hpReader runs the page's ChunkReader on sizes only. read(n) returns what it
   did: one event per place the bytes came from. */
const HP_CK = 4096;
const hpChunks = total => { const a = []; for (; total > 0; total -= HP_CK) a.push(Math.min(HP_CK, total)); return a; };
function hpReader(total) {
  const r = { chunks: hpChunks(total), next: 0, pos: 0, len: 0 };
  const chunk = () => r.next < r.chunks.length ? r.chunks[r.next++] : 0;
  r.read = (n, seen) => {
    const ev = [], did = (how, k) => { ev.push({ how, n: k, chunk: how === "left" ? 0 : r.next }); if (seen) seen(ev.slice()); };
    let got = Math.min(n, r.len - r.pos);
    r.pos += got;
    if (got) did("left", got);
    while (n - got >= HP_CK) { const k = chunk(); got += k; did("direct", k); if (k < HP_CK) return { got, ev }; }
    if (got < n) { r.len = chunk(); r.pos = Math.min(n - got, r.len); got += r.pos; did("tail", r.pos); }
    return { got, ev };
  };
  return r;
}
const HP_CKEY = { rbp: "copied", canary: "direct", spill: "unread", local: "still in the source", pad: "used or unfilled", red: "not valid" };
/* The buffer, one box per slot, leaving out the slots between the interesting ones. */
function hpBuf(y, pos, len, chg) {
  const at = [...new Set([0, 1, pos - 1, pos, len - 1, len, HP_CK - 1])].filter(i => i >= 0 && i < HP_CK).sort((a, b) => a - b), cells = [];
  at.forEach((i, k) => { if (k && i - at[k - 1] > 1) cells.push([at[k - 1] + 1, true]); cells.push([i, false]); });
  const w = Math.min(92, 648 / cells.length), kind = i => i >= len ? "red" : i < pos ? "pad" : "spill";
  let s = hpChg(chg, mfCells(16, y, w, cells.map(([i, gap]) => [kind(i), gap ? "…" : { red: "–", pad: "used", spill: "unread" }[kind(i)]]), 30));
  s += cells.map(([i, gap], k) => gap ? "" : hpMid(16 + k * w + w / 2, y + 44, "[" + i + "]")).join("");
  const mark = (i, t) => { const k = cells.findIndex(c => c[0] === i); return k < 0 ? mfText(16 + cells.length * w, y + 60, t + " ▲", "ptr", "end") : hpMid(16 + k * w + w / 2, y + 60, "▲ " + t, "ptr"); };
  return s + (pos === len ? mark(pos, "pos = len") : mark(pos, "pos") + mark(len, "len"));
}
function hpSrc(y, r, from) {
  const all = r.chunks.reduce((a, b) => a + b, 0); let x = 16;
  return r.chunks.map((c, k) => { const w = 648 * c / all, b = hpChg(k >= from && k < r.next, mfCells(x, y, w, [[k < r.next ? "pad" : "local", `chunk ${k + 1}: ${c}`]], 28)); x += w; return b; }).join("");
}
/* out after some events. Widths follow the sizes, with a minimum for the text. */
function hpOut(y, n, ev) {
  const got = ev.reduce((a, e) => a + e.n, 0), parts = ev.filter(e => e.n).map(e => [e.how === "direct" ? "canary" : "rbp", e.n, `${e.n} ${e.how === "left" ? "leftovers" : e.how === "tail" ? "via buffer" : "direct"}`]);
  if (got < n) parts.push(["pad", n - got, `${n - got} unfilled`]);
  const W = Math.min(648, Math.max(150, 648 * n / 5000)), raw = parts.map(p => Math.max(118, W * p[1] / n)), f = Math.max(W, 118 * parts.length) / raw.reduce((a, b) => a + b, 0);
  let x = 16, i = 0, s = "";
  parts.forEach(([k, c, t], j) => { const w = raw[j] * f; s += mfCells(x, y, w, [[k, t]], 30) + mfText(x + 2, y + 44, `[${i}]`, "note"); x += w; i += c; });
  return s;
}
const hpChunkSvg = (r, from, n, ev) => hpDraw(272,
  mfText(16, 16, "The stream, in chunks of up to 4096 bytes", "hd") + hpSrc(24, r, from) +
  mfText(16, 76, "buf, 4096 slots", "hd") + mfText(664, 76, `pos = ${r.pos}, len = ${r.len}, unread = ${r.len - r.pos}`, "mono", "end") + hpBuf(84, r.pos, r.len, r.next > from && ev.some(e => e.how === "tail")) +
  mfText(16, 174, `out, ${n} bytes wanted`, "hd") + hpOut(182, n, ev), HP_CKEY);
const hpSnap = (r, from, n, ev) => { const c = Object.assign({}, r); return () => hpChunkSvg(c, from, n, ev); };

const hpTrace1 = (() => {
  const r = hpReader(10000), cap = [
    o => `The buffer is empty, so chunk 1 is fetched into it. ${o.got} bytes go to the caller, and ${r.len - r.pos} stay for later.`,
    o => `The leftovers are enough. No chunk is fetched, and the call is one short copy. ${r.len - r.pos} bytes are left.`,
    o => `First the ${o.ev[0].n} leftovers. That uses up the buffer, and ${o.ev[1].n} bytes are still wanted, fewer than a chunk. So chunk 2 is fetched into the buffer from index 0, and its first ${o.ev[1].n} bytes complete the call. ${r.len - r.pos} bytes are left.`,
    o => `First the ${o.ev[0].n} leftovers. Then ${6000 - o.ev[0].n} bytes are still wanted, but chunk 3 has only ${r.len}, because the stream is ending. All of them are delivered, and the call returns ${o.got}, less than it was asked for. The valid part of the buffer now ends at index ${r.len - 1}, and the slots after it still hold old bytes from chunk 2.`];
  return [20, 36, 5000, 6000].map((n, i) => { const from = r.next, o = r.read(n);
    return { label: `read(${n}) returns ${o.got}`, cap: cap[i](o), svg: hpSnap(r, from, n, o.ev) }; });
})();
const hpTrace2 = (() => {
  const r = hpReader(20000), frames = [], n = 10000;
  const cap = ["Nothing is left over, and 10000 bytes are wanted, at least a whole chunk. Chunk 1 is written straight into out, starting at out[0]. The buffer is not touched.",
    "5904 bytes are still wanted, again at least a chunk. Chunk 2 goes to out[4096]. Two calls have delivered 8192 bytes, and our code has copied none of them.",
    "1808 bytes are still wanted, fewer than a chunk. Chunk 3 goes into the buffer, 1808 bytes are copied to out[8192], and 2288 stay for the next call."];
  let from = 0;
  r.read(n, ev => { const k = frames.length; frames.push({ label: k < 2 ? `Chunk ${k + 1}, direct` : "The tail", cap: cap[k], svg: hpSnap(r, from, n, ev) }); from = r.next; });
  return frames;
})();
/* The simple version: one region that keeps every byte. */
const hpGrow = (() => {
  const total = 10000, sz = hpChunks(total), frames = []; let held = 0, pos = 0, k = 0;
  for (const n of [20, 36, 5000, 6000]) {
    const old = k;
    while (held - pos < n && k < sz.length) held += sz[k++];
    pos = Math.min(pos + n, held);
    const h = held, p = pos, c = k;
    frames.push({ label: `read(${n})`, cap: (c > old ? `Chunk ${c} is appended. ` : "Nothing is fetched. ") + (h > p ? `The region holds ${h} bytes. The first ${p} were delivered and will never be read again, and only ${h - p} are still needed.` : `The region holds all ${h} bytes of the stream, and none of them is needed any more.`),
      svg: () => { const u = 648 / total; let x = 16, s = mfText(16, 18, "One region with every byte so far", "hd");
        for (let i = 0, at = 0; i < c; at += sz[i], x += sz[i] * u, i++) {
          const d = Math.max(0, Math.min(sz[i], p - at)), w = d && Math.max(d * u, 4), box = (k, x, w) => w ? `<rect class="c k-${k}" x="${x}" y="28" width="${w}" height="34"/>` : "";
          s += box("pad", x, w) + box("spill", x + w, sz[i] * u - w) + hpMid(x + sz[i] * u / 2, 49, `chunk ${i + 1}: ${sz[i]}`, "mono");
        }
        const px = 16 + p * u;
        s += mfText(px, 78, p * u > 560 ? `pos = ${p} ▲` : `▲ pos = ${p}`, "ptr", p * u > 560 ? "end" : "start");
        return hpDraw(112, s, { spill: "unread", pad: "delivered, and still held" }); } });
  }
  return frames;
})();
const hpRefill = (() => {
  const r = hpReader(8192), f = [];
  r.read(4090);
  f.push({ label: "Six bytes left", svg: hpSnap(r, 1, 10, []), cap: "The caller has taken 4090 bytes of chunk 1, and now asks for 10. Six bytes are unread, and they go first." });
  r.pos = r.len;
  f.push({ label: "Used up", svg: hpSnap(r, 1, 10, [{ how: "left", n: 6 }]), cap: "pos has reached len. Every byte in the buffer has been delivered, so all 4096 slots are free. This is the only moment at which a chunk is fetched." });
  r.len = r.chunks[r.next++]; r.pos = 4;
  f.push({ label: "Refilled from index 0", svg: hpSnap(r, 1, 10, [{ how: "left", n: 6 }, { how: "tail", n: 4 }]), cap: "Chunk 2 fills the same buffer from index 0. Four bytes complete the call, and pos is 4. The leftovers and the new chunk never have to be in the buffer together." });
  return f;
})();

/* Three values a list visits, drawn as arcs over a strip of memory. */
const hpHops = (x0, w, y, cells) => cells.slice(1).map((c, k) => {
  const a = x0 + cells[k] * w + w / 2, b = x0 + c * w + w / 2, up = 14 + Math.abs(a - b) * 0.09;
  return mfTo(`M${a},${y - 2} C${a},${y - up} ${b},${y - up} ${b},${y - 3}`); }).join("");

Object.assign(ANIMS, {
  "hp-d-shape": {
    kind: "figure", title: "Step 1: Two Shapes That Don't Match", height: 178, names: { rbp: "given to the caller", spill: "left over", pad: "" },
    cap: "The call underneath always hands over 8 items, and the caller wants 5. The other 3 have already left the source, so they must be kept, and the next call starts with them.",
    svg: () => { const X = 100, W = 60, c = (k, n, from) => Array.from({ length: n }, (_, i) => [k, "[" + (from + i) + "]"]);
      return mfText(X, 18, "One call to the source: always 8 items", "hd") + mfCells(X, 28, W, c("rbp", 5, 0).concat(c("spill", 3, 5)), 30) +
        mfTo(`M${X + 2.5 * W},60 V91`) + mfTo(`M${X + 6.5 * W},60 V91`) +
        mfCells(X, 94, W, c("rbp", 5, 0), 30) + mfCells(X + 5 * W, 94, W, c("spill", 3, 5), 30) +
        hpMid(X + 2.5 * W, 140, "this call's answer") + hpMid(X + 6.5 * W, 140, "carried over to the next call"); }
  },
  "hp-d-state": {
    kind: "figure", title: "Step 2: What Must Be Remembered", height: 154, names: { spill: "remembered", local: "arrives with the call", rbp: "answer" },
    cap: "The ack brings a number and a time. The answer also needs the time at which that message was sent, and that was known only during an earlier call. So every message that is still waiting needs its number and its send time.",
    svg: () => mfText(16, 18, "Sent and not yet acknowledged", "hd") + HP_SENT.map(([m, t], i) => mfRow(16, 28 + i * 28, 210, "spill", "msg " + m, `sent ${t} µs`, 28)).join("") +
      mfText(290, 18, "ack(42) at 45 µs", "hd") + mfRow(290, 56, 130, "local", "msg 42", "45 µs", 28) + mfTo("M229,70 H287") + mfTo("M423,70 H477") + mfRow(480, 56, 184, "rbp", "45 − 14", "31 µs", 28)
  },
  "hp-d-simple": {
    kind: "figure", title: "Step 3: The Simple Version", height: 128, names: { rbp: "bucket pointer", spill: "node", pad: "other data" },
    cap: "An <code>unordered_map</code> from number to send time. It is correct right away. Each message is a node wherever <code>malloc</code> found room, and a lookup goes through the bucket array to reach it.",
    svg: () => { const W = 46, c = Array(14).fill(["pad", ""]); [0, 1, 2].forEach(i => { c[i] = ["rbp", ""]; }); [[41, 6], [42, 12], [43, 9]].forEach(([m, i]) => { c[i] = ["spill", m]; });
      return mfText(16, 18, "The heap", "hd") + mfCells(16, 62, W, c, 30) + [[0, 6], [1, 12], [2, 9]].map(p => hpHops(16, W, 62, p)).join(""); }
  },
  "hp-d-bound": {
    kind: "figure", title: "Step 4: Room for the Most There Can Ever Be", height: 122, names: Object.assign({}, HP_KEY, HP_MSG),
    cap: "At most 8 messages can be waiting, so 8 slots are always enough. They are allocated and written at startup. The messages are still in order of arrival here, so an ack has to search for its slot.",
    svg: () => hpAckRow(HP_SENT.concat(Array(5).fill(null)), 20)
  },
  "hp-d-index": {
    kind: "figure", title: "Step 5: Compute the Slot", height: 150, names: Object.assign({}, HP_KEY, HP_MSG),
    cap: "The numbers are consecutive, so number & 7 is a different slot for any 8 messages in a row. An ack for message 42 goes straight to slot 2. There is nothing to search and nothing to hash.",
    svg: () => { const q = hpAck(); HP_SENT.forEach(e => q.send(...e)); return hpMid(218, 14, "ack(42): 42 & 7 = 2", "ptr") + mfTo("M218,19 V45") + hpAckRow(q.s, 48, 2); }
  },
  "hp-d-edges": { kind: "steps", title: "Step 6: The Edges", height: 150, frames: hpAckEdges, intro: "The same eight slots at their limits. Each picture shows the slots after the call, and outlines the slot that the call looked at." },

  "hp-c-shape": {
    kind: "figure", title: "Step 1: 4096 Come, 20 Are Wanted", height: 176, names: { rbp: "delivered", spill: "left over, must be kept" },
    cap: "The caller asks for 20 bytes, and read_chunk can only give 4096. The other 4076 are gone from the source, so the only copy of them is ours.",
    svg: () => { const W = 92, a = ["[0]", "[1]", "…", "[19]"].map(t => ["rbp", t]), b = ["[20]", "…", "[4095]"].map(t => ["spill", t]), x = 16 + 4 * W;
      return mfText(16, 18, "One call to read_chunk", "hd") + mfCells(16, 28, W, a.concat(b), 30) + mfTo(`M${16 + 2 * W},60 V91`) + mfTo(`M${x + 1.5 * W},60 V91`) +
        mfCells(16, 94, W, a, 30) + mfCells(x, 94, W, b, 30) + hpMid(16 + 2 * W, 140, "out: 20 bytes") + hpMid(x + 1.5 * W, 140, "4076 bytes, and no way to fetch them again"); }
  },
  "hp-c-grow": { kind: "steps", title: "Step 2: Keep Everything", height: 112, frames: hpGrow, intro: "A stream of 10000 bytes, and four reads. The region is drawn to scale." },
  "hp-c-refill": { kind: "steps", title: "Step 3: Refill Only When Nothing Is Left", height: 272, frames: hpRefill, intro: "A stream of 8192 bytes, close to the end of chunk 1. Slots between the ones drawn are left out (…)." },
  "hp-c-direct": {
    kind: "figure", title: "Step 4: Skip the Buffer for Whole Chunks", height: 196, names: { spill: "chunk in the buffer", rbp: "copied by us", canary: "written by read_chunk itself" },
    cap: "The caller wants at least 4096 more bytes, so the whole chunk belongs in out. Through the buffer, its bytes are written twice. Straight into out, they are written once, in the place where they have to end up.",
    svg: () => { const box = (x, y, k, t) => mfCells(x, y, 170, [[k, t]], 32);
      return mfText(16, 18, "Through the buffer", "hd") + hpMid(66, 48, "read_chunk", "mono") + mfTo("M108,44 H177") + box(180, 28, "spill", "buf: 4096 bytes") + mfTo("M352,44 H491") + hpMid(421, 36, "memcpy") + box(494, 28, "rbp", "out: 4096 bytes") +
        mfText(16, 104, "Straight into out", "hd") + hpMid(66, 134, "read_chunk", "mono") + mfTo("M108,130 H491") + box(494, 114, "canary", "out: 4096 bytes"); }
  },
  "hp-c-tail": {
    kind: "figure", title: "Step 5: The Last Piece Doesn't Fit a Chunk", height: 246, names: { rbp: "copied", canary: "direct", spill: "kept", red: "past the end of out" },
    cap: "Of a read(10000), 8192 bytes are done and 1808 are missing. read_chunk would write up to 4096 bytes at out[8192], and up to 2288 of them would land in memory that isn't ours. So this chunk goes through the buffer.",
    svg: () => { const u = 648 / 12288, d = 8192 * u, t = 1808 * u, o = 2288 * u;
      return mfText(16, 18, "Writing chunk 3 straight into out", "hd") + mfCells(16, 28, d, [["canary", "8192 done"]], 30) + mfCells(16 + d, 28, t, [["canary", "1808"]], 30) + mfCells(16 + d + t, 28, o, [["red", "2288"]], 30) +
        mfText(16 + d + t, 74, "▲ out ends here, at 10000", "ptr", "middle") +
        mfText(16, 104, "Through the buffer", "hd") + mfCells(16 + d, 114, t, [["rbp", "1808"]], 30) + mfCells(16 + d + t, 114, o, [["spill", "2288"]], 30) + mfText(8 + d, 133, "buf", "mono", "end") +
        mfTo(`M${16 + d + t / 2},146 V175`) + mfCells(16, 178, d, [["canary", "8192 done"]], 30) + mfCells(16 + d, 178, t, [["rbp", "1808"]], 30) + mfText(24 + d + t, 197, "out", "mono"); }
  },
  "hp-c-end": {
    kind: "figure", title: "Step 6: The Stream Ends First", height: 150, names: HP_CKEY,
    cap: "2864 bytes are wanted and the last chunk has 1808. Copy the smaller number. Slots 1808 and up still hold bytes of the chunk before, which were already delivered, so len must stop anyone from reading them.",
    svg: () => mfText(16, 18, "buf after the last chunk arrived", "hd") + mfText(664, 18, "min(2864 wanted, 1808 held) = 1808", "mono", "end") + hpBuf(30, 0, 1808)
  },
  "hp-c-trace1": { kind: "steps", title: "Trace 1: Four Reads on a 10,000-Byte Stream", height: 272, frames: hpTrace1, intro: "The chunks have 4096, 4096 and 1808 bytes. Each picture shows the state after the call, and a chunk fetched by the call is outlined." },
  "hp-c-trace2": { kind: "steps", title: "Trace 2: read(10000) on a Fresh Reader", height: 272, frames: hpTrace2, intro: "A stream of 20,000 bytes. One call, with one picture for each chunk it fetches." },

  "hp-list-array": {
    kind: "figure", title: "The Same List, Twice", height: 262, names: Object.assign({}, HP_KEY, { rbp: "next link", pad: "other data or a free slot" }),
    cap: "Both lists read D, C, B, A. In a <code>std::list</code> each node is wherever <code>malloc</code> found room, with other data in between. In the array the nodes are neighbors, the links are small integers, and the whole list is one block that was allocated once. The links back (<code>prev</code>) are left out of the drawing.",
    svg: () => {
      const X = 16, W = 46, top = Array(14).fill(["pad", ""]);
      [["C", 1], ["A", 5], ["D", 9], ["B", 12]].forEach(([n, i]) => { top[i] = ["spill", n]; });
      return mfText(X, 18, "std::list: one malloc per node, anywhere on the heap", "hd") + mfCells(X, 78, W, top, 30) + hpHops(X, W, 78, [9, 1, 12, 5]) +
        mfText(X, 142, "One array of nodes, linked by index", "hd") +
        mfCells(X, 192, 80, [["canary", "sentinel"], ["spill", "A"], ["spill", "B"], ["spill", "C"], ["spill", "D"], ["pad", ""], ["pad", ""], ["pad", ""]], 30) +
        mfIdx(X, 236, 80, ["[0]", "[1]", "[2]", "[3]", "[4]", "[5]", "[6]", "[7]"]) + hpHops(X, 80, 192, [0, 4, 3, 2, 1, 0]);
    }
  },
  "hp-unlink": { kind: "steps", title: "Walk-Through: Move a Middle Node to the Front", height: 232, frames: hpUnlink,
    intro: "Four open orders, and a message arrives for B. The top shows the order of the list, the bottom shows where the nodes are. Outlined fields were just written." },
  "hp-free": { kind: "steps", title: "Walk-Through: Take a Slot and Give It Back", height: 200, frames: hpFree,
    intro: "An array of six nodes. The next field links an order to its neighbor while the slot is in use, and links the free slots together while it isn't." },

  "hp-line64": {
    kind: "figure", title: "Four Slots in One Cache Line", height: 128, names: Object.assign({}, HP_KEY, { local: "what cancel and execute need next" }),
    cap: "A slot is 16 B and the array starts on a 16 B boundary, so a slot never straddles two lines. The next slot to probe is usually in the line that was just loaded.",
    svg: () => [0, 1, 2, 3].map(i => mfCells(20 + i * 160, 32, 80, [["spill", "id, 8 B"]], 34) + mfCells(100 + i * 160, 32, 40, [["local", "px"], ["local", "qty"]], 34) +
      mfText(20 + i * 160, 82, i * 16 + " B", "note")).join("") + mfText(660, 82, "64 B", "note", "end") + mfText(20, 20, "One 64 B line", "hd")
  },
  "hp-probe": { kind: "steps", title: "Walk-Through: Insert and Look Up", height: 196, intro: "Part of a table. Y is already in its home slot, and X has the same home.",
    frames: [
      { label: "Insert X: try its home", svg: hpProbe(HP_Y, [5], ["X: home 5"], { hl: 5 }), cap: "X hashes to slot 5, but Y is there." },
      { label: "Insert X: take the next slot", svg: hpProbe(HP_YX, [5, 6], ["X: home 5"], { hl: 6 }), cap: "Slot 6 is the first empty slot from X's home on, so X goes there. That is the rule every insert follows, and everything below relies on it." },
      { label: "Look up X", svg: hpProbe(HP_YX, [5, 6], ["found after 2 probes"], { hl: 6 }), cap: "Start at home slot 5, compare the ID with Y's, go on to slot 6, and find X. Both slots can be in one cache line." },
      { label: "Look up Z, which isn't there", svg: hpProbe(HP_YX, [5, 6, 7], ["Z: home 5. Not in the table, known after 3 probes"], { hl: 7 }), cap: "Slot 7 is empty. If Z were in the table, its insert would have used slot 7 or an earlier one. So the search can stop here, and it doesn't have to scan the rest of the table." }
    ] },
  "hp-lost": { kind: "steps", title: "Walk-Through: Why a Delete Has to Shift", height: 196, intro: "Y and X both have home 5. Y is deleted.",
    frames: [
      { label: "Before", svg: hpProbe(HP_YX, [], [], { hl: 5 }), cap: "X sits one slot past its home because Y was there first. Every slot from X's home to X is occupied." },
      { label: "If slot 5 were left empty", svg: hpProbe({ 6: ["X", 5] }, [5], ["a lookup for X stops here and reports: not found"], { hole: 5, hl: 5 }), cap: "A lookup for X starts at slot 5. An empty slot means the end of the search, so X would be lost while still in the table." },
      { label: "Shift X back", svg: () => hpDraw(196, hpSlots({ 6: ["X", 5] }, Object.assign({ hole: 5, hl: 6 }, HP_P)) + hpArc(HP_P, 6, 5)), cap: "So the delete closes the gap. X may move to slot 5, since that is not before its home." },
      { label: "After", svg: hpProbe({ 5: ["X", 5] }, [5], ["a lookup for X finds it at the first probe"], { hl: 5 }), cap: "The table looks exactly as if Y had never been inserted. There is no marker left behind, and X is faster to find than before." }
    ] },
  "hp-slide": hpEraseAnim("Case 1: Both Slide Back", "Each box shows an element and its home slot.", 16, { 4: ["elem 1", 4], 5: ["elem 2", 4], 6: ["elem 3", 5] }, "elem 1", [4, 5, 6, 7]),
  "hp-stay": hpEraseAnim("Case 2: One Stays", "The same table, but elem 3 is already in its home slot.", 16, { 4: ["elem 1", 4], 5: ["elem 2", 4], 6: ["elem 3", 6] }, "elem 1", [4, 5, 6, 7]),
  "hp-jump": hpEraseAnim("Case 3: One Jumps over Another", "As in case 2, with elem 4 added. Its home is 5, and it ended up in slot 7.", 16, { 4: ["elem 1", 4], 5: ["elem 2", 4], 6: ["elem 3", 6], 7: ["elem 4", 5] }, "elem 1", [4, 5, 6, 7, 8]),
  "hp-wrap": hpEraseAnim("Case 4: Around the End of the Table", "A whole table of 8 slots. The element in slot 7 is deleted, and the walk continues at slot 0.", 8, { 7: ["elem 1", 7], 0: ["elem 2", 0] }, "elem 1", [0, 1, 2, 3, 4, 5, 6, 7]),

  "hp-lru": { kind: "figure", title: "An LRU Cache in Two Arrays", height: 338, names: Object.assign({}, HP_KEY, { pad: "empty or unused" }),
    cap: "Four instruments in a table of 8 slots. The table answers \"which node?\", and the links inside the nodes keep the order of use. MSFT was used last, and AMZN, the sentinel's prev, will be evicted first.",
    svg: () => hpLruSvg(hpLru.still, { raw: true }) },
  "hp-lru-hit": { kind: "steps", title: "Walk-Through: A Hit", height: 338, frames: hpLru.hit, intro: "The cache above, and a lookup for TSLA. Outlined slots were read, and outlined fields were written." },
  "hp-lru-evict": { kind: "steps", title: "Walk-Through: A New Instrument in a Full Cache", height: 338, frames: hpLru.evict, intro: "After the TSLA hit, NVDA is looked up for the first time. Its home is slot 2." },

  "hp-ring": { kind: "steps", title: "Walk-Through: A Ring Buffer That Wraps", height: 176, frames: hpRingBuf, intro: "Trades are numbered from 0 in the order they arrived, so trade k was written to slot k & 7." },
  "hp-packed": { kind: "steps", title: "Walk-Through: Delete Order 2307", height: 220, frames: hpPacked, intro: "Five order IDs, and the table that maps each ID to its index." },

  "hp-line": {
    kind: "figure", title: "Weights Laid End to End", height: 142, names: { spill: "order A, quantity 90", local: "order B, quantity 10" },
    cap: "A roll is an integer from 0 to 99, each equally likely. 90 of the 100 belong to A and 10 to B, so A is picked with probability 90%. Here the roll is 72.",
    svg: () => { const X = 30, u = 6.2;
      return mfRow(X, 50, 90 * u, "spill", "A", "90", 32) + mfRow(X + 90 * u, 50, 10 * u, "local", "B", "10", 32) +
        [[0, "0"], [90, "90"], [100, "100"]].map(([v, t]) => hpMid(X + v * u, 100, t)).join("") + mfTo(`M${X + 72.5 * u},24 V47`) + hpMid(X + 72.5 * u, 18, "roll 72", "ptr"); }
  },
  "hp-blocks": {
    kind: "figure", title: "Which Elements Each Slot Covers", height: 254, names: { local: "slot: the sum of the elements below it", spill: "weight" },
    cap: "Each bar is one number in the tree's array, drawn over the elements that it sums. A slot's bar always ends at its own number. Its length is the value of the lowest set bit: slot 6 is 110 in binary, its lowest set bit is worth 2, so it covers elements 5 and 6.",
    svg: () => hpFen(hpTree(HP_W), HP_W, { raw: true })
  },
  "hp-sum": { kind: "steps", title: "Walk-Through: Sum of Elements 1 to 6", height: 282, frames: hpSum, intro: "Start at slot 6, and clear the lowest set bit after each step." },
  "hp-update": { kind: "steps", title: "Walk-Through: Set Element 5's Weight to 0", height: 282, frames: hpUpd, intro: "The weight was 6, so −6 goes into every slot whose block contains element 5." },
  "hp-find": { kind: "steps", title: "Walk-Through: Who Owns Roll 20?", height: 282, frames: hpFind, intro: "The running totals are 5, 8, 15, 17, 23, 27, 28 and 36, so the answer must be element 5. The search finds it without computing them." }
});
