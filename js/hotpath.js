/* Pictures for the region Data Structures for the Hot Path (hotds): fixed
   node arrays, the open-addressing table, the LRU cache, packed arrays, the
   Fenwick tree, the design framework (hp-d-*), the chunk reader (hp-c-*), the
   bounded queue (hp-q-*), k smallest (hp-k-*), the sweep over ranges
   (hp-i-*), the two linked tables (hp-b-*) and the cut window (hp-w-*). Added to ANIMS (js/visual.js) as hp-*, drawn with the mf* helpers
   and colors of js/containers.js, which loads first.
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

/* ---------- The bounded queue: 300 s per sample, 11 in the system ----------
   hpServe runs the page's last_finish and keeps what each arrival did. sys: the
   finish times still ahead after it, as the simple version's deque holds them. */
const hpServe = arr => {
  let finish = 0, q = [];
  return arr.map(t => {
    const was = finish, held = q.filter(f => f > t), ok = !(t < finish - 3000), start = Math.max(t, finish);
    if (ok) finish = start + 300;
    q = ok ? held.concat(finish) : held;
    return { t, ok, was, start, finish, held, sys: q };
  });
};
const hpUpTo = (a, b, step) => { const r = []; for (; a <= b; a += step) r.push(a); return r; };
const hpNeg = v => String(v).replace("-", "−");
const HP_QKEY = { spill: "in the system", canary: "just accepted", pad: "free place", red: "rejected" };
/* The 11 places, the machine first. o: { hl: last one just accepted, sub } */
const HP_QW = 58, HP_QX = 21;
const hpSys = (y, sys, o) => hpUpTo(0, 10, 1).map(i => { const x = HP_QX + i * HP_QW, f = sys[i], now = o && o.hl && i === sys.length - 1;
  return hpChg(now, mfCells(x, y, HP_QW, [[f === undefined ? "pad" : now ? "canary" : "spill", f === undefined ? "" : f]], 32)) + hpMid(x + HP_QW / 2, y + 47, i ? "line " + i : "machine"); }).join("");
/* One row per sample: waiting, then running. */
function hpGantt(runs, n, y, H, max, mark) {
  const X = 104, u = 560 / max, at = new Set(), show = runs.slice(0, n);
  let s = show.map((r, i) => { const yy = y + i * H, a = X + r.t * u, b = X + r.start * u, last = mark && i === n - 1;
    at.add(r.start); at.add(r.finish);
    return mfText(16, yy + 17, `arrives ${r.t}`, "mono") + (b > a ? `<rect class="c k-pad" x="${a}" y="${yy}" width="${b - a}" height="24"/>` : "") +
      hpChg(last, mfCells(b, yy, 300 * u, [["spill", `${r.start}–${r.finish}`]], 24)); }).join("");
  const end = y + runs.length * H + 2;
  s += `<path class="bnd" d="M${X},${end} H${X + 560}"/>` + [...at].map(t => hpMid(X + t * u, end + 15, t)).join("");
  return s;
}
const HP_GKEY = { spill: "on the machine", pad: "waiting in line" };
const hpQTrace2 = (() => {
  const runs = hpServe([0, 100, 200, 2000, 2100]);
  return runs.map((r, i) => ({ label: `Arrival at ${r.t}`, svg: () => hpDraw(208, mfText(16, 16, `finish = ${r.finish}`, "hd") + hpGantt(runs, i + 1, 26, 27, 2600, true), HP_GKEY),
    cap: `max(${r.t}, ${r.was}) + 300 = ${r.finish}. ` + (i === 0 ? "The machine is idle, so the sample starts when it arrives." : r.start > r.t ? `The machine is busy until ${r.was}, so the sample waits ${r.start - r.t} s.`
      : `The machine has been idle since ${r.was}. The sample starts when it arrives, and the gap costs nothing extra to handle.`) }));
})();
const hpQTrace1 = (() => {
  const arr = hpUpTo(0, 400, 10), runs = hpServe(arr), frames = [], W = 15.8;
  const cap = {
    0: () => "The machine is idle, so the sample starts at once and finishes at 300.",
    1: r => `Each of these starts when the one before it finishes, so finish grows by 300 every time. After the arrival at 100 it is ${r.finish}. Eleven samples are in the system: one on the machine and ten in line.`,
    11: r => `All of these are earlier than finish − 3000 = ${r.finish - 3000}, so they are rejected. A rejected sample changes nothing, so finish stays at ${r.finish}.`,
    30: r => `The first sample finishes at exactly 300. 300 is not less than ${r.was} − 3000 = 300, so this sample is accepted. It finishes at ${r.was} + 300 = ${r.finish}.`,
    31: r => `The next place opens at ${r.finish} − 3000 = ${r.finish - 3000}, and the last arrival is at 400. All are rejected, and the answer is ${r.finish}.`
  };
  for (let i = 0; i < runs.length;) {
    let j = i; while (j + 1 < runs.length && runs[j + 1].ok === runs[i].ok && i > 0) j++;
    const a = i, b = j, r = runs[b];
    frames.push({ label: a === b ? `Arrival at ${arr[a]}: accepted` : `${arr[a]} to ${arr[b]}: ${r.ok ? "accepted" : "rejected"}`, cap: cap[a](r),
      svg: () => hpDraw(226, mfText(16, 16, "The 41 arrivals, from 0 to 400", "hd") + runs.map((q, k) => { const x = 16 + k * W;
        return hpChg(k >= a && k <= b, `<rect class="c k-${k > b ? "pad" : q.ok ? "spill" : "red"}" x="${x}" y="26" width="${W}" height="24"/>`) + (q.t % 100 ? "" : hpMid(x + W / 2, 65, q.t)); }).join("") +
        mfRow(16, 82, 200, "local", "finish", r.finish, 28) + mfRow(232, 82, 300, "local", "full before finish − 3000", hpNeg(r.finish - 3000), 28) +
        mfText(16, 134, `Finish times in the system at ${r.t}`, "hd") + hpSys(144, r.sys), { spill: "accepted, or in the system", red: "rejected", pad: "still to come, or a free place", local: "number" }) });
    i = j + 1;
  }
  return frames;
})();
const hpQDeque = (() => {
  const runs = hpServe(hpUpTo(0, 100, 10).concat(290, 300)), n = runs.length, frames = [];
  const add = (label, cap, sys, hl) => frames.push({ label, cap, svg: () => hpDraw(106, mfText(HP_QX, 16, "The deque of finish times, oldest first", "hd") + hpSys(26, sys, { hl }), HP_QKEY) });
  add("After the arrival at 100", "Eleven samples were accepted, and none has finished. The front of the deque is the sample on the machine.", runs[n - 3].sys);
  add("Arrival at 290", "The front finishes at 300, which is after 290, so nothing is popped. All 11 are still here, and the sample is rejected.", runs[n - 2].sys);
  add("Arrival at 300: pop", "The front finishes at 300, at or before this arrival, so it is popped. Everybody moves up by one place, and 10 are left.", runs[n - 1].held);
  add("Arrival at 300: push", `There is room. The new sample starts when the last one finishes, at ${runs[n - 1].start}, and its finish time, ${runs[n - 1].finish}, goes to the back.`, runs[n - 1].sys, true);
  return frames;
})();
/* Service times that vary: the page's last_finish_varied after all arrivals. */
const hpQVaried = (() => {
  const ring = Array(11).fill(0), svc = [300, 120, 480, 240, 360, 200, 420, 300, 150, 270, 330, 180, 390];
  let finish = 0, next = 0;
  svc.forEach((s, i) => { const t = i < 11 ? i * 10 : ring[next]; finish = Math.max(t, finish) + s; ring[next] = finish; next = (next + 1) % 11; });
  return { ring, next, finish };
})();

/* ---------- K smallest: the heap as a tree and as its array ----------
   o: { k: size of the heap (the rest is output), x: index of the value on the
   move, hl: outlined indices, idx: no array below } */
const HP_HKEY = { spill: "in the heap", canary: "the value being moved", rbp: "output, in order", pad: "not in the heap" };
function hpHeap(h, y, o) {
  const k = o.k === undefined ? h.length : o.k, deep = Math.floor(Math.log2(Math.max(o.size || h.length, 1))), P = [];
  let s = "", top = "";
  for (let i = 0; i < k; i++) {
    const l = Math.floor(Math.log2(i + 1)), x = 40 + (i + 1 - 2 ** l + 0.5) * 600 / 2 ** l, yy = y + l * 46;
    P.push([x, yy]);
    if (i) { const p = P[(i - 1) >> 1]; s += `<path class="chain" d="M${p[0]},${p[1] + 26} L${x},${yy}"/>`; }
    top += hpChg((o.hl || []).includes(i), mfCells(x - 26, yy, 52, [[i === o.x ? "canary" : "spill", h[i]]], 26)) + mfText(x + 30, yy + 17, `[${i}]`);
  }
  const ya = y + deep * 46 + 50, W = Math.min(64, 640 / h.length), X = (680 - W * h.length) / 2;
  return s + top + h.map((v, i) => hpChg((o.hl || []).includes(i), mfCells(X + i * W, ya, W, [[i >= k ? "rbp" : i === o.x ? "canary" : "spill", v]], 28)) + hpMid(X + i * W + W / 2, ya + 42, `[${i}]`)).join("");
}
/* Sift the value at index i down in h[0..k). seen(from, to) after each level. */
function hpSift(h, k, i, seen) {
  for (let c; (c = 2 * i + 1) < k; i = c) {
    if (c + 1 < k && h[c + 1] > h[c]) c++;
    if (h[c] <= h[i]) break;
    [h[i], h[c]] = [h[c], h[i]];
    if (seen) seen(i, c);
  }
  return i;
}
const hpHeapify = h => { for (let i = (h.length >> 1) - 1; i >= 0; i--) hpSift(h, h.length, i); return h; };
function hpBuild(start) {
  const h = start.slice(), n = h.length, frames = [], H = 46 * Math.floor(Math.log2(n)) + 134;
  const add = (label, cap, o) => { const c = h.slice(); frames.push({ label, cap, svg: () => hpDraw(H, hpHeap(c, 10, o), HP_HKEY) }); };
  const last = (n >> 1) - 1;
  add("Start", `The ${n} values as they came, already in the array. The last parent is at index ${n} / 2 − 1 = ${last}. Every index after it is a leaf.`, {});
  for (let i = last; i >= 0; i--) {
    const x = h[i], kids = () => [2 * i + 1, 2 * i + 2].filter(c => c < n), was = kids().map(c => h[c]);
    let m = 0;
    const end = hpSift(h, n, i, (a, b) => { m++;
      add(`Sift ${x}: one level down`, m === 1 ? `Index ${i} holds ${x}, and its larger child is ${h[a]}. ${h[a]} moves up, and ${x} moves down to index ${b}.` : `The larger child here is ${h[a]}, still more than ${x}. They change places too.` + (2 * b + 1 >= n ? ` Index ${b} has no children, so the sift ends.` : ""), { x: b, hl: [a, b] }); });
    if (!m) add(`Sift ${x}: it stays`, `Index ${i} holds ${x}, and its children are ${was.join(" and ")}. Neither is larger, so nothing moves.`, { x: end, hl: [i] });
  }
  add("A heap", `No value is smaller than its children, and the largest of all, ${h[0]}, is at index 0.`, {});
  return frames;
}
const hpKReplace = (() => {
  const h = hpHeapify([12, 17, 3, 9, 21, 5, 8]), x = 6, frames = [], old = h[0];
  const add = (label, cap, o) => { const c = h.slice(); frames.push({ label, cap, svg: () => hpDraw(226, hpHeap(c, 10, o), HP_HKEY) }); };
  add("The value 6 arrives", `The seven smallest values so far. 6 is less than the top, ${old}, so 6 belongs to them and ${old} doesn't any more.`, { hl: [0] });
  h[0] = x;
  add("6 takes the place of the top", `${old} is overwritten. The array is still full and has no gap. Only the top may be out of order now.`, { x: 0, hl: [0] });
  const end = hpSift(h, 7, 0, (a, b) => add("One level down", `The larger child is ${h[a]}. It moves up, because it has to be at least as large as its sibling.` + (2 * b + 1 >= 7 ? ` 6 is at index ${b}, a leaf, and the sift ends. The new top is ${h[0]}, the value to beat from now on.` : ""), { x: b, hl: [a, b] }));
  if (2 * end + 1 < 7) add("6 stays here", `Its children are not larger. The new top is ${h[0]}, the value to beat from now on.`, { x: end });
  return frames;
})();
const hpKOut = (() => {
  const h = hpHeapify([3, 9, 2, 7, 5]), frames = [];
  const add = (label, cap, o) => { const c = h.slice(); frames.push({ label, cap, svg: () => hpDraw(226, hpHeap(c, 10, Object.assign({ size: 5 }, o)), HP_HKEY) }); };
  add("The heap after the scan", "All five belong to the answer. Only the largest has a known place, and that place is the last one.", { hl: [0] });
  for (let k = 5; k > 1;) { const m = h[0], x = h[--k]; h[0] = x; h[k] = m; const e = hpSift(h, k, 0);
    add(`${m} goes to index ${k}`, `The top, ${m}, and the last value of the heap, ${x}, change places. The heap is now one shorter, and ${x} is sifted down in what is left.` + (k === 1 ? " One value remains, the smallest, and it is already in place. The array is in ascending order." : ""), { k, x: e, hl: [k] }); }
  return frames;
})();
const hpKTrace = (() => {
  const a = [7, 2, 9, 4, 8, 3, 9, 1, 3, 6], K = 4, frames = [];
  let h = a.slice(0, K);
  const add = (label, cap, i, o) => { const c = h.slice(); frames.push({ label, cap, svg: () => hpDraw(292, mfText(16, 16, "The input", "hd") +
    a.map((v, j) => hpChg(i[0] <= j && j <= i[1], mfCells(20 + j * 64, 24, 64, [[j <= i[1] ? "local" : "pad", v]], 26))).join("") + mfText(16, 74, `The ${K} smallest so far`, "hd") + hpHeap(c, 82, o), Object.assign({}, HP_HKEY, { local: "already read", pad: "still to come" })) }); };
  add("Copy the first four", "They are the four smallest of the four values seen so far, whatever they are.", [0, 3], {});
  hpHeapify(h);
  add("Heapify", `Now the largest of them, ${h[0]}, is at index 0.`, [0, 3], { hl: [0] });
  for (let i = K; i < a.length; i++) {
    const x = a[i], t = h[0];
    if (x < t) { h[0] = x; const e = hpSift(h, K, 0); add(`${x} replaces ${t}`, `${x} &lt; ${t}, so ${x} takes the place of the top` + (e ? ` and is sifted down to index ${e}. The new top is ${h[0]}.` : ". Both children are smaller, so it stays there and is the new top."), [i, i], { x: e, hl: [0] }); }
    else add(`${x} is skipped`, `${x} is not less than the top, ${t}. At least four values are as small or smaller, so ${x} isn't needed. One compare, and nothing is written.`, [i, i], { hl: [0] });
  }
  h = h.slice().sort((p, q) => p - q);
  add("Sort the heap", "The top goes to the back again and again, and the four values come out in ascending order. The 3 that came twice is there twice.", [0, 9], { k: 0 });
  return frames;
})();

/* ---------- Ranges: lamps, their edges, and the walk over both arrays ---------- */
const HP_LAMPS = [[3, 5], [4, 5], [5, 8]], HP_SEVEN = HP_LAMPS.concat([[7, 7], [7, 7], [7, 7], [7, 7]]);
const hpLit = (lamps, p) => lamps.filter(([l, r]) => l <= p && p <= r).length;
/* Lamps over the points a to b. o: { change: show the edges, best } */
function hpBars(lamps, a, b, o) {
  const n = b - a + 1, W = 560 / n, X = 104, H = 20, y = 8, e = y + lamps.length * H, x = p => X + (p - a) * W, pts = hpUpTo(a, b, 1);
  let s = lamps.map(([l, r], i) => mfText(16, y + i * H + 13, `lamp ${l}–${r}`, "mono") + `<rect class="c k-canary" x="${x(l) + 3}" y="${y + i * H}" width="${(r - l + 1) * W - 6}" height="${H - 4}" rx="3"/>`).join("");
  s += mfText(16, e + 15, "point") + pts.map(p => hpMid(x(p) + W / 2, e + 15, p)).join("");
  let yy = e + 24;
  if (o.change) {
    s += mfText(16, yy + 18, "change") + pts.map(p => { const up = lamps.filter(l => l[0] === p).length, dn = lamps.filter(l => l[1] + 1 === p).length, t = [up && "+" + up, dn && "−" + dn].filter(Boolean).join(" ");
      return mfCells(x(p), yy, W, [[t ? "local" : "pad", t]], 28); }).join("");
    yy += 38;
  }
  return s + mfText(16, yy + 18, "lamps on") + pts.map(p => hpChg(p === o.best, mfCells(x(p), yy, W, [["spill", hpLit(lamps, p)]], 28))).join("");
}
/* The page's busiest_point, with the state after every step. */
function hpWalk(lamps, startFirst) {
  const on = lamps.map(l => l[0]).sort((a, b) => a - b), off = lamps.map(l => l[1] + 1).sort((a, b) => a - b), n = on.length, st = [];
  let i = 0, j = 0, count = 0, best = 0, at = 0;
  const snap = (took, v, more) => st.push(Object.assign({ i, j, count, best, at, took, v }, more));
  snap("");
  while (i < n) {
    const a = on[i], b = off[j];
    if (a < b || (startFirst && a === b)) { const up = ++count > best; if (up) { best = count; at = a; } i++; snap("on", a, { b, up }); }
    else { --count; j++; snap("off", b, { b: a }); }
  }
  return { on, off, st };
}
const HP_IKEY = { spill: "start still to come", canary: "end still to come", pad: "taken", local: "number" };
function hpTwo(w, s, o) {
  const X = 104, W = Math.min(72, 480 / w.on.length);
  const row = (y, name, a, at, k, t) => mfText(16, y + 19, name, "mono") + a.map((v, q) => hpChg(s.took === t && q === at - 1, mfCells(X + q * W, y, W, [[q < at ? "pad" : k, v]], 30))).join("") +
    hpMid(X + at * W + W / 2, y + 45, `▲ ${t === "on" ? "i" : "j"} = ${at}`, "ptr");
  return row(8, "on", w.on, s.i, "spill", "on") + row(68, "off", w.off, s.j, "canary", "off") +
    ["count", "best", "at"].map((k, q) => mfRow(X + q * 136, 130, 126, "local", k, k === "at" && !s.best ? "–" : s[k], 28)).join("");
}
const hpTwoFrames = (w, first) => w.st.map(s => ({
  label: !s.took ? "Start" : s.took === "on" ? `Start at ${s.v}` : `End at ${s.v}`, svg: () => hpDraw(188, hpTwo(w, s), HP_IKEY),
  cap: !s.took ? first : s.took === "on" ? `${s.v} &lt; ${s.b}, so the start comes first. The count goes up to ${s.count}. ` + (s.up ? `That is the highest so far, so point ${s.v} is the best.` : `That is not more than the best, ${s.best}, so point ${s.at} stays.`) + (s.i === w.on.length ? " The starts have run out, so the walk is over." : "")
    : `${s.b} is not less than ${s.v}, so the end comes first. The count goes down to ${s.count}, and only j moves.` }));
const hpITrace = hpTwoFrames(hpWalk(HP_SEVEN), "Both arrays are sorted. i points to the next start and j to the next end, and no lamp is on.");
const hpITie = (() => {
  const two = [[3, 5], [6, 9]], f = hpTwoFrames(hpWalk(two), "The first lamp is off from point 6 on, and the second one starts there."), w = hpWalk(two, true), s = w.st[2];
  f[2].cap = `Both pointers show 6. ${f[2].cap} Point 6 is not lit by the first lamp.`;
  f.push({ label: "If the start went first", cap: `The count would reach ${s.count} at point ${s.v}, and point ${s.at} would be reported. But no point is lit by both lamps.`, svg: () => hpDraw(188, hpTwo(w, s), HP_IKEY) });
  return f;
})();

/* ---------- Two linked tables: orders rolled up into batches ----------
   Runs the page's open() and close() on small tables with the page's hash, and
   keeps a copy of both tables after each line. */
const HP_OPENS = [[5012, 71, 100], [8840, 71, 130], [3307, 90, 145], [6621, 71, 160]], HP_CLOSES = [[8840, 170], [3307, 210], [5012, 250]];
const HP_BKEY = { spill: "ID and times", rbp: "batch ID, the link", local: "orders still open", pad: "empty slot" };
const hpAt = (t, id, bits) => { let i = hpHome(id, bits); while (t[i] && t[i].id !== id) i = (i + 1) & (t.length - 1); return i; };
const hpRoll = (() => {
  const o = Array(8).fill(null), b = Array(4).fill(null), st = [], copy = t => t.map(e => e && Object.assign({}, e));
  const snap = more => st.push(Object.assign({ o: copy(o), b: copy(b) }, more));
  snap({});
  HP_OPENS.forEach(([id, batch, t]) => {
    const i = hpAt(o, id, 3), j = hpAt(b, batch, 2), fresh = !b[j];
    o[i] = { id, batch, open: t, close: 0 };
    if (fresh) b[j] = { id: batch, n: 0, first: t, last: 0 };
    b[j].n++;
    snap({ kind: "open", id, batch, t, i, j, fresh });
  });
  HP_CLOSES.forEach(([id, t]) => {
    const i = hpAt(o, id, 3), batch = o[i].batch, j = hpAt(b, batch, 2);
    o[i].close = t; b[j].last = Math.max(b[j].last, t); b[j].n--;
    snap({ kind: "close", id, batch, t, i, j });
  });
  return st;
})();
const hpOrderCols = (s, y, hl) => hpCols(16, y, 81, s.o.map((e, i) => ["slot " + i, e
  ? [["spill", "id", e.id, hl === i], ["rbp", "batch", e.batch, hl === i], ["spill", "open", e.open, hl === i], ["spill", "close", e.close, hl === i]]
  : [["pad", ""], ["pad", ""], ["pad", ""], ["pad", ""]]]));
const hpBatchCols = (s, y, hl) => hpCols(16, y, 162, s.b.map((e, i) => ["slot " + i, e
  ? [["spill", "id", e.id, hl === i], ["local", "still open", e.n, hl === i], ["spill", "first open", e.first, hl === i], ["spill", "last close", e.last, hl === i]]
  : [["pad", ""], ["pad", ""], ["pad", ""], ["pad", ""]]]));
/* Both tables. s.i and s.j are the slots that the line touched. */
function hpRollSvg(s, note, raw) {
  const link = s.i !== undefined && s.j !== undefined, x = 16 + s.i * 81 + 36, tx = 16 + s.j * 162 + 138;
  const svg = mfText(16, 18, "Order table", "hd") + hpOrderCols(s, 42, s.i) + mfText(16, 160, "Batch table", "hd") + hpBatchCols(s, 186, s.j) +
    (link ? mfTo(`M${x},133 C${x},162 ${tx},146 ${tx},183`) : "") + (note ? hpMid(340, 297, note, "ptr") : "");
  return raw ? svg : hpDraw(330, svg, HP_BKEY);
}
const hpAnswer = (s, id) => { const e = s.b.find(v => v && v.id === id); return [e.first, e.n ? 0 : e.last, e]; };
const hpRollTrace = (() => {
  const last = hpRoll[hpRoll.length - 1], pl = n => n === 1 ? "1 order is" : n + " orders are";
  const f = hpRoll.map(s => {
    const b = s.b[s.j];
    return !s.kind ? { label: "Start", cap: "Four lines in the open file, so the order table has 2 × 4 = 8 slots. The batch table starts with 4 in this small example.", svg: () => hpRollSvg(s) }
      : s.kind === "open" ? { label: `Open ${s.id}`, svg: () => hpRollSvg(s), cap: `Order ${s.id} goes to slot ${s.i}, together with its batch, ${s.batch}. ` + (s.fresh ? `Batch ${s.batch} is new, so its first open is ${s.t} and its count starts at 1.` : `Batch ${s.batch} already opened at ${b.first}, which is earlier, so only its count changes, to ${b.n}.`) }
        : { label: `Close ${s.id}`, svg: () => hpRollSvg(s), cap: `The line has an order ID and a time. Order ${s.id} is in slot ${s.i}, and the slot says batch ${s.batch}. The batch's last close becomes ${s.t}, and ${pl(b.n)} still open.` };
  });
  [90, 71].forEach(id => {
    const [a, z, e] = hpAnswer(last, id), j = last.b.indexOf(last.b.find(v => v && v.id === id));
    f.push({ label: `Ask for batch ${id}`, svg: () => hpRollSvg(Object.assign({}, last, { i: undefined, j }), `batch ${id}: (${a}, ${z})`),
      cap: e.n ? `The count is ${e.n}, so an order of this batch is still open and the end is 0. The last close so far, ${e.last}, isn't reported.` : `The count is 0, so the last close, ${e.last}, is the end of the batch. One lookup, and the orders weren't read.` });
  });
  return f;
})();
/* The batch table doubles: batches 71 and 90 in 4 slots, and 104 arrives. */
const hpGrowB = (() => {
  const ids = [71, 90], fill = (list, bits) => { const t = Array(1 << bits).fill(null); list.forEach(id => { t[hpAt(t, id, bits)] = { id }; }); return t; };
  const show = (t, bits, o) => hpSlots(Object.fromEntries(t.map((e, i) => [i, e && ["batch " + e.id, hpHome(e.id, bits)]]).filter(p => p[1])), Object.assign({ show: t.map((_, i) => i), w: 81, x: 16 }, o));
  const fr = (label, cap, small, big, hl) => ({ label, cap, svg: () => hpDraw(232, mfText(16, 18, "4 slots", "hd") + (small ? show(small, 2, { y: 26 }) : mfText(16, 50, "given back")) +
    (big ? mfText(16, 120, "8 slots", "hd") + show(big, 3, { y: 128, hl }) : ""), { spill: "batch slot", pad: "empty" }) });
  const s = fill(ids, 2), b1 = fill(ids, 3), b2 = fill(ids.concat(104), 3);
  return [
    fr("Half full", "2 of the 4 slots are in use. That is the limit that we set.", s, null),
    fr("Batch 104 arrives: get a table of twice the size", "A third batch would make the table more than half full. So a new, empty table with 8 slots is allocated.", s, fill([], 3)),
    fr("Insert every batch again", `The home comes from the top bits of the product, and now it is 3 bits and not 2. So every batch gets a new home: ${ids.map(id => `batch ${id} goes from home ${hpHome(id, 2)} to home ${hpHome(id, 3)}`).join(", and ")}.`, s, b1),
    fr("Free the old table, insert batch 104", "3 of 8 slots are in use, and there is room for one more batch before the next doubling.", null, b2, hpAt(b2, 104, 3))
  ];
})();

/* ---------- Everything except a window: suffix minima and maxima ---------- */
const HP_PR = [4, 1, 6, 3, 5], HP_WKEY = { spill: "prefix", canary: "suffix", pad: "cut out", local: "number" };
const hpInf = v => v === Infinity ? "+∞" : v === -Infinity ? "−∞" : v;
const hpSuf = p => { const r = Array(p.length + 1); r[p.length] = [Infinity, -Infinity]; for (let i = p.length - 1; i >= 0; i--) r[i] = [Math.min(r[i + 1][0], p[i]), Math.max(r[i + 1][1], p[i])]; return r; };
/* The page's smallest_gap, with the state at every cut. */
function hpCuts(p, k) {
  const suf = hpSuf(p), st = [];
  let lo = Infinity, hi = -Infinity, best = Infinity;
  for (let i = 0; ; i++) {
    const [a, b] = suf[i + k], min = Math.min(lo, a), max = Math.max(hi, b), gap = max - min, up = gap < best;
    best = Math.min(best, gap);
    st.push({ i, lo, hi, a, b, min, max, gap, best, up });
    if (i + k === p.length) return { suf, st };
    lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]);
  }
}
const HP_CUT = hpCuts(HP_PR, 1);
const hpPrices = (X, y, W, i, k) => mfCells(X, y, W, HP_PR.map((v, q) => [q < i ? "spill" : q < i + k ? "pad" : "canary", v]), 30);
const hpIdxRow = (X, y, W, n) => mfIdx(X, y, W, hpUpTo(0, n - 1, 1).map(i => `[${i}]`));
/* Suffix rows from index `from` on, the rest still unknown. */
const hpSufRows = (X, y, W, from, hl) => ["min", "max"].map((t, r) => mfText(16, y + 19 + r * 30, "suffix " + t, "mono") +
  HP_CUT.suf.map((v, q) => hpChg(q === hl, mfCells(X + q * W, y + r * 30, W, [q < from ? ["red", ""] : ["canary", hpInf(v[r])]], 30))).join("")).join("");
const hpSufSteps = hpUpTo(0, 5, 1).map(n => { const i = 5 - n, [lo, hi] = HP_CUT.suf[i], q = HP_CUT.suf[i + 1];
  return { label: n ? `Index ${i}` : "Nothing to the right of the end", svg: () => hpDraw(176, mfText(16, 29, "prices", "mono") + HP_PR.map((v, j) => hpChg(n && j === i, mfCells(118 + j * 84, 10, 84, [["local", v]], 30))).join("") + hpIdxRow(118, 54, 84, 6) + hpSufRows(118, 66, 84, i, i) +
      hpMid(370, 146, n ? `min(${HP_PR[i]}, ${hpInf(q[0])}) = ${lo} and max(${HP_PR[i]}, ${hpInf(q[1])}) = ${hi}` : "empty", "ptr"), { canary: "suffix, known", red: "not yet computed", local: "price" }),
    cap: !n ? "Index 5 is one past the last price, so this suffix is empty. Its min starts at the largest value there is, and its max at the smallest, so that any price replaces both."
      : `The price at ${i} is ${HP_PR[i]}, and the entry to the right already covers everything after it. One min and one max give the entry for ${i}.` }; });
const hpCutSteps = HP_CUT.st.map(s => ({
  label: `Cut out index ${s.i}`, svg: () => hpDraw(204, mfText(16, 29, "prices", "mono") + hpPrices(118, 10, 84, s.i, 1) + hpIdxRow(118, 54, 84, 6) + hpSufRows(118, 62, 84, 0, s.i + 1) +
    [["prefix min", hpInf(s.lo), "spill"], ["prefix max", hpInf(s.hi), "spill"], ["min", s.min, "local"], ["max", s.max, "local"], ["gap", s.gap, "local"], ["best", s.best, "local"]].map(([t, v, k], q) => mfRow(16 + q * 109, 138, 103, k, t, v, 28)).join(""), HP_WKEY),
  cap: (s.i === 0 ? "The prefix is empty, and the suffix starts at index 1. " : s.i === 4 ? "The suffix is empty, and its entry is the one past the end. " : `The prefix holds ${s.i === 1 ? "one price" : s.i + " prices"}, and the suffix starts at index ${s.i + 1}. `) +
    `The smaller min is ${s.min} and the larger max is ${s.max}, so the gap is ${s.max} − ${s.min} = ${s.gap}. ` + (s.up ? s.i ? "That is the best so far." : "It is the first one, so it is the best so far." : `The best stays ${s.best}.`) }));

/* Three values a list visits, drawn as arcs over a strip of memory. */
const hpHops = (x0, w, y, cells) => cells.slice(1).map((c, k) => {
  const a = x0 + cells[k] * w + w / 2, b = x0 + c * w + w / 2, up = 14 + Math.abs(a - b) * 0.09;
  return mfTo(`M${a},${y - 2} C${a},${y - up} ${b},${y - up} ${b},${y - 3}`); }).join("");

Object.assign(ANIMS, {
  "hp-d-shape": {
    kind: "figure", title: "Step 1: Two Shapes That Don't Match", height: 178, names: { rbp: "returned by the source", canary: "given to the caller", spill: "left over" },
    cap: "The top row is what one call to the source returns, always 8 items. The bottom row is how our function splits them. Its caller asked for 5, so it gives items 0 to 4 to the caller. Items 5 to 7 have already left the source, so our function must keep them, and its next call starts with them.",
    svg: () => { const X = 100, W = 60, c = (k, n, from) => Array.from({ length: n }, (_, i) => [k, "[" + (from + i) + "]"]);
      return mfText(X, 18, "One call to the source returns 8 items", "hd") + mfCells(X, 28, W, c("rbp", 8, 0), 30) +
        mfTo(`M${X + 2.5 * W},60 V91`) + mfTo(`M${X + 6.5 * W},60 V91`) +
        mfCells(X, 94, W, c("canary", 5, 0), 30) + mfCells(X + 5 * W, 94, W, c("spill", 3, 5), 30) +
        hpMid(X + 2.5 * W, 140, "this call's answer") + hpMid(X + 6.5 * W, 140, "carried over to the next call"); }
  },
  "hp-d-state": {
    kind: "figure", title: "Step 2: What Must Be Remembered", height: 154, names: { spill: "remembered", local: "passed to ack", rbp: "returned by ack" },
    cap: "Our program calls ack with the message number, 42, and the time at which the ack arrived, 45 µs. The send time, 14 µs, was passed to an earlier call of send, which stored it. So for every message that is still waiting, the structure stores the number and the send time.",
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

  "hp-q-shape": {
    kind: "figure", title: "Step 1: Times Come In, One Time Goes Out", height: 184, names: { local: "arrival time", spill: "sample", canary: "the answer" },
    cap: "The arrivals are known from the start, in order. Between them and the answer there is one machine and a line with 10 places. A sample that finds all of them taken is gone.",
    svg: () => { const W = 30, X = 196;
      return mfText(16, 18, "The arrival times, sorted", "hd") + mfCells(16, 28, 54, ["0", "10", "20", "30", "…", "400"].map(t => ["local", t]), 30) + mfTo("M70,60 V125 H190") + mfText(82, 84, "no place left: rejected") +
        mfText(X, 102, "The line, 10 places", "hd") + mfCells(X, 112, W, Array(10).fill(["spill", ""]), 30) + mfTo(`M${X + 10 * W + 3},127 H523`) + hpMid(570, 157, "machine") + mfCells(526, 112, 88, [["spill", "300 s"]], 30) +
        mfTo("M570,110 V62") + mfCells(506, 28, 128, [["canary", "last finish"]], 30); }
  },
  "hp-q-start": {
    kind: "figure", title: "Step 2: When Does a Sample Start?", height: 138, names: HP_GKEY,
    cap: "The second sample arrives at 200, but the machine is busy until 300. It runs from 300 to 600, and not from 200 to 500. The third arrives at 900, long after the machine became idle, and starts at once.",
    svg: () => hpGantt(hpServe([0, 200, 900]), 3, 8, 28, 1200)
  },
  "hp-q-deque": { kind: "steps", title: "Step 3: A Deque of Finish Times", height: 106, frames: hpQDeque, intro: "Samples arrived every 10 s, from 0 to 100. Each box holds the time at which that sample finishes." },
  "hp-q-bound": {
    kind: "figure", title: "Step 4: Ten in Line, Eleven in the System", height: 126, names: { spill: "waiting", rbp: "on the machine" },
    cap: "The moment after the arrival at 100. Each box shows when its sample arrived. The line is full with ten samples, and the one on the machine took none of its places.",
    svg: () => hpServe(hpUpTo(0, 100, 10)).map((r, i) => mfCells(HP_QX + i * HP_QW, 28, HP_QW, [[i ? "spill" : "rbp", r.t]], 32) + hpMid(HP_QX + (i + 0.5) * HP_QW, 75, i ? "line " + i : "machine")).join("") +
      mfText(HP_QX + HP_QW, 18, "the line: 10", "hd") + mfText(HP_QX, 102, "1 + 10 = 11 in the system", "ptr")
  },
  "hp-q-gaps": {
    kind: "figure", title: "Step 5: The Newest One Gives All the Others", height: 130, names: { spill: "can be computed", canary: "kept" },
    cap: "Eleven finish times with ten gaps between them, each exactly 300. From the newest one, 3300, going back ten gaps gives the oldest: 3300 − 10 × 300 = 300. That is the moment at which the next place opens.",
    svg: () => { const r = hpServe(hpUpTo(0, 100, 10)).pop().sys, mid = i => HP_QX + (i + 0.5) * HP_QW;
      return r.map((f, i) => mfCells(HP_QX + i * HP_QW, 46, HP_QW, [[i === 10 ? "canary" : "spill", f]], 32)).join("") +
        r.slice(1).map((f, i) => mfTo(`M${mid(i + 1) - 5},43 C${mid(i + 1) - 10},26 ${mid(i) + 10},26 ${mid(i) + 5},43`) + hpMid((mid(i) + mid(i + 1)) / 2, 22, "−" + (f - r[i]))).join("") +
        mfText(HP_QX, 98, "▲ oldest = finish − 3000", "ptr") + mfText(HP_QX + 11 * HP_QW, 98, "newest = finish ▲", "ptr", "end"); }
  },
  "hp-q-tie": {
    kind: "figure", title: "Step 6: One Second Makes the Difference", height: 184, names: HP_QKEY,
    cap: "At 299 the first sample is still on the machine, and all 11 places are taken. At 300 it has finished, everyone has moved up, and the last place is free for the sample that arrives at this moment.",
    svg: () => { const a = hpUpTo(0, 100, 10), one = t => hpServe(a.concat(t)).pop();
      return [299, 300].map((t, k) => { const r = one(t), y = 26 + k * 82; return mfText(HP_QX, y - 8, `Arrival at ${t}: ${t} < ${r.was} − 3000 is ${!r.ok}, so it is ${r.ok ? "accepted" : "rejected"}`, "hd") + hpSys(y, r.sys, { hl: r.ok }); }).join(""); }
  },
  "hp-q-ring": {
    kind: "figure", title: "Finish Times That Are Not Evenly Spaced", height: 126, names: { spill: "finish time", canary: "the newest", rbp: "the oldest of the 11" },
    cap: "Thirteen samples have been accepted, with different service times, and two of them have overwritten the oldest entries. The slot to be written next always holds the finish time from 11 places back. If that one is over at the time of an arrival, there is room.",
    svg: () => mfText(HP_QX, 18, "ring, 11 slots", "hd") + hpQVaried.ring.map((f, i) => mfCells(HP_QX + i * HP_QW, 28, HP_QW, [[i === hpQVaried.next ? "rbp" : f === hpQVaried.finish ? "canary" : "spill", f]], 32) + hpMid(HP_QX + (i + 0.5) * HP_QW, 75, `[${i}]`)).join("") +
      hpMid(HP_QX + (hpQVaried.next + 0.5) * HP_QW, 93, "▲ next", "ptr")
  },
  "hp-q-trace1": { kind: "steps", title: "Trace 1: An Arrival Every 10 Seconds", height: 226, frames: hpQTrace1, intro: "Each picture covers the arrivals outlined in the top row. The program only keeps finish. The places at the bottom are drawn to show what that number stands for." },
  "hp-q-trace2": { kind: "steps", title: "Trace 2: A Gap", height: 208, frames: hpQTrace2, intro: "Arrivals at 0, 100, 200, 2000 and 2100. Nobody is rejected here." },

  "hp-k-shape": {
    kind: "figure", title: "Step 1: Many Values In, K Values Out", height: 152, names: { spill: "in the answer", pad: "not in the answer" },
    cap: "K = 3. Both 1s are in the answer, because each value counts on its own. The order of the input says nothing about where the small values are.",
    svg: () => { const a = [5, 1, 5, 2, 1], W = 64, X = 180, r = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0] || p[1] - q[1]).slice(0, 3);
      return mfText(X, 18, "The input, in any order", "hd") + mfCells(X, 28, W, a.map((v, i) => [r.some(q => q[1] === i) ? "spill" : "pad", v]), 30) + r.map((q, k) => mfTo(`M${X + (q[1] + 0.5) * W},60 L${X + (k + 0.5) * W},89`)).join("") +
        mfCells(X, 92, W, r.map(q => ["spill", q[0]]), 30) + mfText(X + 3 * W + 12, 112, "ascending"); }
  },
  "hp-k-sort": {
    kind: "figure", title: "Step 2: What a Full Sort Also Does", height: 138, names: { spill: "the answer", pad: "sorted for nothing" },
    cap: "500,000 values and K = 10. Ten slots are the answer. The other 499,990 were put in exact order too, and then thrown away.",
    svg: () => mfText(16, 18, "all, after the sort", "hd") + mfCells(16, 28, 72, [["spill", "1st"], ["spill", "…"], ["spill", "10th"], ["pad", "11th"], ["pad", "…"], ["pad", "400,000th"], ["pad", "400,001st"], ["pad", "…"], ["pad", "last"]], 32) +
      hpMid(16 + 1.5 * 72, 78, "10 values returned", "ptr") + hpMid(16 + 6 * 72, 78, "which of these is smaller? nobody asked", "ptr")
  },
  "hp-k-top": {
    kind: "figure", title: "Step 3: The Largest of the Small Ones Decides", height: 156, names: { spill: "the 4 smallest so far", rbp: "the largest of them", canary: "new value" },
    cap: "K = 4, and 8 arrives. It is more than 2, and that tells us nothing. It is less than 9, and that settles it: 8 is among the four smallest now, and 9 is the one that has to go.",
    svg: () => { const X = 110, W = 64, x = 500; return mfText(X, 50, "Kept", "hd") + mfCells(X, 60, W, [["spill", 2], ["spill", 4], ["spill", 7], ["rbp", 9]], 32) + mfText(x, 50, "New", "hd") + mfCells(x, 60, W, [["canary", 8]], 32) +
      mfTo(`M${x - 3},76 H${X + 4 * W + 3}`) + hpMid((x + X + 4 * W) / 2, 68, "8 < 9: replace it", "ptr") + mfTo(`M${x + W / 2},95 V112 H${X + W / 2} V95`) + hpMid((x + X + W) / 2, 126, "8 > 2: no use"); }
  },
  "hp-k-tree": {
    kind: "figure", title: "Step 4: A Tree Without Pointers", height: 226, names: HP_HKEY,
    cap: "The same seven values twice. The tree is how we think about them, and the array is all that exists. The value at index 1 has its children at indices 3 and 4, and its parent at index 0.",
    svg: () => hpHeap(hpHeapify([12, 17, 3, 9, 21, 5, 8]), 10, { hl: [1, 3, 4] })
  },
  "hp-k-replace": { kind: "steps", title: "Step 5: Replace the Top", height: 226, frames: hpKReplace, intro: "K = 7. The pictures move 6 down level by level. The code holds it in x and writes it once, at the end." },
  "hp-k-levels": {
    kind: "figure", title: "Step 6: How Far Can Each Slot Sink?", height: 214, names: { spill: "parent", pad: "leaf, never sifted" },
    cap: "15 slots, and in each one the most levels that a sift starting there can go down. 4 × 1 + 2 × 2 + 1 × 3 = 11 levels in all, less than the number of slots.",
    svg: () => [0, 1, 2, 3].map(l => hpUpTo(0, 2 ** l - 1, 1).map(p => { const X = q => 150 + q * 520, x = X((p + 0.5) / 2 ** l), y = 10 + l * 46;
      return (l ? `<path class="chain" d="M${X((Math.floor(p / 2) + 0.5) / 2 ** (l - 1))},${y - 20} L${x},${y}"/>` : "") + mfCells(x - 15, y, 30, [[l === 3 ? "pad" : "spill", 3 - l]], 26); }).join("") +
      mfText(16, 27 + l * 46, `${2 ** l} slot${l ? "s" : ""}, ${l === 3 ? "no sift" : `${3 - l} level${l === 2 ? "" : "s"} at most`}`)).join("")
  },
  "hp-k-build1": { kind: "steps", title: "Heapify 3 9 2 7 5", height: 226, frames: hpBuild([3, 9, 2, 7, 5]), intro: "Backward from the last parent. The value being sifted has its own color." },
  "hp-k-build2": { kind: "steps", title: "Heapify 3 9 2 7 11: A Leaf Climbs to the Top", height: 226, frames: hpBuild([3, 9, 2, 7, 11]), intro: "The largest value starts in the last leaf." },
  "hp-k-out": { kind: "steps", title: "Step 7: Ascending Order in the Same Array", height: 226, frames: hpKOut, intro: "The heap 9 7 2 3 5. The heap shrinks from the back, and the output grows into the space." },
  "hp-k-trace": { kind: "steps", title: "Trace: The 4 Smallest of 10 Values", height: 292, frames: hpKTrace, intro: "The top row is the input, and below it is the only memory the algorithm has." },

  "hp-i-shape": {
    kind: "figure", title: "Step 1: Ranges In, One Point Out", height: 236, names: { canary: "lamp", spill: "number of lamps that light the point" },
    cap: "Seven lamps, and four of them light only point 7. Together with lamp 5–8 that makes five, more than anywhere else. The answer is 7.",
    svg: () => hpBars(HP_SEVEN, 2, 10, { best: 7 })
  },
  "hp-i-counters": {
    kind: "figure", title: "Step 2: A Counter for Every Point", height: 104, names: { spill: "touched", pad: "no lamp lights it" },
    cap: "Lamps 3–5, 4–5 and 5–8. They need 6 counters, and the array has 1,000,000,001. The program must still clear it and search all of it for the maximum.",
    svg: () => { const W = 54, a = hpUpTo(0, 9, 1).map(p => hpLit(HP_LAMPS, p)); return mfText(16, 18, "lit, one int per point", "hd") + mfCells(16, 28, W, a.map(v => [v ? "spill" : "pad", v]).concat([["pad", "…"], ["pad", 0]]), 30) +
      a.map((v, i) => hpMid(16 + (i + 0.5) * W, 73, `[${i}]`)).join("") + mfText(664, 73, "[1,000,000,000]", "note", "end"); }
  },
  "hp-i-edges": {
    kind: "figure", title: "Step 3: The Count Changes Only at the Edges", height: 192, names: { canary: "lamp", local: "event", spill: "lamps on", pad: "no change" },
    cap: "Every lamp makes two events: +1 where it starts, and −1 one point after its last lit point. Lamps 3–5 and 4–5 still light point 5, so their −1 is at 6. Each count is the sum of all the changes up to that point.",
    svg: () => hpBars(HP_LAMPS, 2, 10, { change: true })
  },
  "hp-i-room": {
    kind: "figure", title: "Step 4: Count the Door, Not the People", height: 118, names: { spill: "walked in", canary: "walked out", pad: "later" },
    cap: "How many are inside just after 6? Three walked in and two walked out, so one is left. Nobody had to write down which of them it is.",
    svg: () => { const w = hpWalk(HP_LAMPS), X = 104, W = 72, row = (y, n, a, k) => mfText(16, y + 19, n) + mfCells(X, y, W, a.map(v => [v <= 6 ? k : "pad", v]), 30), a = w.on.filter(v => v <= 6).length, b = w.off.filter(v => v <= 6).length;
      return row(10, "in at", w.on, "spill") + row(50, "out at", w.off, "canary") + mfText(350, 29, `${a} so far`, "ptr") + mfText(350, 69, `${b} so far`, "ptr") + mfTo("M420,45 H467") + mfText(476, 49, `${a} − ${b} = ${a - b} inside`, "hd"); }
  },
  "hp-i-apart": {
    kind: "figure", title: "Step 5: Take the Pairs Apart", height: 148, names: { spill: "left", canary: "right + 1" },
    cap: "Three lamps in the order they were given. Each array is sorted on its own, so on[0] and off[0] don't have to come from the same lamp.",
    svg: () => { const l = [[5, 8], [3, 5], [4, 5]], w = hpWalk(l), W = 62; return mfText(16, 18, "The lamps", "hd") + l.map(([a, b], i) => mfText(16, 48 + i * 32, `${a}–${b}`, "mono") + mfCells(60, 28 + i * 32, W, [["spill", a], ["canary", b + 1]], 28)).join("") +
      mfTo("M200,74 H297") + hpMid(248, 66, "split, sort") + [["on", w.on, "spill"], ["off", w.off, "canary"]].map(([n, a, k], q) => mfText(312, 62 + q * 42, n, "mono") + mfCells(346, 42 + q * 42, W, a.map(v => [k, v]), 30)).join(""); }
  },
  "hp-i-merge": {
    kind: "figure", title: "Step 6: The Next Start Against the Next End", height: 188, names: Object.assign({}, HP_IKEY),
    cap: "Lamps A 1–9, B 2–3 and C 6–7. A and B are on. Now C's start at 6 is compared with B's end at 4. The end comes first, so B goes off before C goes on. The letters are only for us, the program doesn't store them.",
    svg: () => { const w = hpWalk([[1, 9], [2, 3], [6, 7]]), s = w.st[2], own = { on: ["A", "B", "C"], off: ["B", "C", "A"] }; return hpTwo({ on: w.on.map((v, i) => `${v} (${own.on[i]})`), off: w.off.map((v, i) => `${v} (${own.off[i]})`) }, Object.assign({}, s, { took: "" })); }
  },
  "hp-i-tie": { kind: "steps", title: "Step 7: An End and a Start at the Same Point", height: 188, frames: hpITie, intro: "Lamps 3–5 and 6–9. They touch and never overlap, so the count must not reach 2." },
  "hp-i-trace": { kind: "steps", title: "Trace: Seven Lamps", height: 188, frames: hpITrace, intro: "Lamps 3–5, 4–5, 5–8 and four times 7–7. Each picture shows the state after the step, and the value just taken is outlined." },

  "hp-b-files": {
    kind: "figure", title: "Step 1: Two Files In, Two Kinds of Questions", height: 184, names: { spill: "order ID or time", rbp: "batch ID", local: "answer: start and end" },
    cap: "Each file is sorted by its time, in the last column. Only the open file knows which batch an order belongs to. Order 6621 isn't in the close file, so it is still open, and so is batch 71.",
    svg: () => mfText(16, 18, "Open file", "hd") + mfText(16, 36, "order, batch, time") + HP_OPENS.map((r, i) => mfCells(16, 44 + i * 28, 56, [["spill", r[0]], ["rbp", r[1]], ["spill", r[2]]], 28)).join("") +
      mfText(224, 18, "Close file", "hd") + mfText(224, 36, "order, time") + HP_CLOSES.map((r, i) => mfCells(224, 44 + i * 28, 56, r.map(v => ["spill", v]), 28)).join("") +
      mfText(376, 18, "Questions", "hd") + mfText(376, 36, "0 means not finished") + [["order 5012", "100, 250"], ["order 6621", "160, 0"], ["batch 90", "145, 210"], ["batch 71", "100, 0"]].map(([a, b], i) => mfRow(376, 44 + i * 28, 200, "local", a, b, 28)).join("")
  },
  "hp-b-time": {
    kind: "figure", title: "Step 1: A Batch Spans Its Orders", height: 208, names: { spill: "order", rbp: "batch" },
    cap: "Batch 71 starts with its earliest order, at 100. Two of its orders are closed, and 6621 isn't, so the batch has no end yet. Batch 90 has one order and the same span.",
    svg: () => { const X = t => 130 + (t - 100) * 3, end = Object.fromEntries(HP_CLOSES), bar = (y, k, t, a, z) => mfText(16, y + 15, t, "mono") + `<rect class="c k-${k}" x="${X(a)}" y="${y}" width="${X(z || 262) - X(a)}" height="20" rx="3"${z ? "" : ` style="stroke-dasharray:5 4"`}/>` + hpMid(X(a) + 24, y + 14, a, "mono") + (z ? mfText(X(z) - 8, y + 14, z, "mono", "end") : mfText(X(262) - 8, y + 14, "still open", "note", "end"));
      const rows = [71, 90].flatMap(b => { const os = HP_OPENS.filter(o => o[1] === b), zs = os.map(o => end[o[0]]); return [["rbp", "batch " + b, Math.min(...os.map(o => o[2])), zs.every(Boolean) ? Math.max(...zs) : 0], ...os.map(o => ["spill", "  order " + o[0], o[2], end[o[0]]])]; });
      return rows.map((r, i) => bar(10 + i * 26 + (i > 3 ? 12 : 0), ...r)).join(""); }
  },
  "hp-b-maps": {
    kind: "figure", title: "Step 2: Closing One Order in the Simple Version", height: 142, names: { rbp: "bucket pointer", spill: "order node", local: "batch node", pad: "other data" },
    cap: "In libstdc++ a bucket points to the node in front of its first one. So the close for 8840 goes from the bucket to 3307 and on to 8840, and then in the batch map from the bucket to 90 and on to 71. Each arrow is a load that can't start before the one in front of it has finished.",
    svg: () => { const W = 54, c = Array(12).fill(["pad", ""]); [0, 1].forEach(i => { c[i] = ["rbp", ""]; }); [6, 7].forEach(i => { c[i] = ["rbp", ""]; }); c[3] = ["spill", 8840]; c[5] = ["spill", 3307]; c[9] = ["local", 71]; c[11] = ["local", 90];
      return mfText(16, 18, "The heap", "hd") + mfCells(16, 62, W, c, 30) + hpHops(16, W, 62, [0, 5, 3]) + hpHops(16, W, 62, [6, 11, 9]) + hpMid(16 + W, 106, "orders") + hpMid(16 + 7 * W, 106, "batches"); }
  },
  "hp-b-flat": {
    kind: "figure", title: "Step 3: The Orders in the Array Itself", height: 172, names: HP_BKEY,
    cap: "The four orders after the open file, in a table of 8 slots. A lookup for 8840 computes its home, slot 3, and finds the ID there, with everything else about the order next to it. No pointer is followed.",
    svg: () => { const s = hpRoll[HP_OPENS.length], i = hpAt(s.o, 8840, 3); return mfText(16, 18, "Order table", "hd") + hpOrderCols(s, 42, i) + hpMid(16 + i * 81 + 36, 146, `home of 8840: slot ${i}`, "ptr"); }
  },
  "hp-b-size": {
    kind: "figure", title: "Step 4: Two Slots per Order, Rounded Up", height: 96, names: { spill: "orders", pad: "empty" },
    cap: "3,000,000 orders in 8,388,608 slots. The table is 36% full when the whole open file has been read, and it is never fuller than that.",
    svg: () => { const a = 648 * 3000000 / 8388608; return mfText(16, 18, "The order table, 201 MB", "hd") + mfCells(16, 28, a, [["spill", "3,000,000"]], 32) + mfCells(16 + a, 28, 648 - a, [["pad", "5,388,608 empty slots"]], 32); }
  },
  "hp-b-link": {
    kind: "figure", title: "Step 5: From the Close to the Batch", height: 304, names: HP_BKEY,
    cap: "The line says only \"8840 closed at 170\". The order's slot is found by its ID, and the batch ID in that slot finds the batch. Outlined slots were read and written.",
    svg: () => hpRollSvg(hpRoll.find(s => s.kind === "close" && s.id === 8840), "", true)
  },
  "hp-b-count": {
    kind: "figure", title: "Step 6: Batch 71, Line by Line", height: 176, names: { spill: "last close", local: "orders still open", rbp: "end to report" },
    cap: "The lines of both files that belong to batch 71. After the last one, the latest close is 250, but the count is 1. Without the count, 250 would look like the end.",
    svg: () => { const s = hpRoll.filter(v => v.batch === 71), X = 118, W = 110, row = (y, t, k, f) => mfText(16, y + 19, t) + mfCells(X, y, W, s.map(v => [k, f(v.b[v.j])]), 30);
      return s.map((v, i) => hpMid(X + (i + 0.5) * W, 18, `${v.kind} ${v.id}`, "mono") + hpMid(X + (i + 0.5) * W, 34, "at " + v.t)).join("") + row(44, "still open", "local", b => b.n) + row(78, "last close", "spill", b => b.last) + row(112, "end", "rbp", b => b.n ? 0 : b.last); }
  },
  "hp-b-waste": {
    kind: "figure", title: "Step 7: 4,000 Batches in Two Table Sizes", height: 166, names: { spill: "batches", pad: "empty" },
    cap: "Above, 4,000 batches in as many slots as the order table has. They fill less than 0.05% of it, a line too thin to see at this scale. Below, the same batches in 16,384 slots, drawn larger.",
    svg: () => { const a = 648 * 4000 / 16384; return mfText(16, 18, "8,388,608 slots, 201 MB", "hd") + mfCells(16, 28, 648, [["pad", "8,384,608 empty slots"]], 32) + `<rect class="c k-spill" x="16" y="28" width="1" height="32"/>` +
      mfText(16, 86, "16,384 slots, 393 KB", "hd") + mfCells(16, 96, a, [["spill", "4,000"]], 32) + mfCells(16 + a, 96, 648 - a, [["pad", "12,384 empty slots"]], 32); }
  },
  "hp-b-grow": { kind: "steps", title: "Step 7: The Batch Table Doubles", height: 232, frames: hpGrowB, intro: "A small table with 4 slots, so that it fills up quickly. Each box shows a batch and its home slot." },
  "hp-b-trace": { kind: "steps", title: "Trace: Both Files, Then Two Questions", height: 330, frames: hpRollTrace, intro: "Every line of the example. The outlined slots are the ones that the line touched, and the arrow is the step from an order to its batch." },
  "hp-b-dense": {
    kind: "figure", title: "Optional: The Order Knows Where Its Batch Is", height: 250, names: { rbp: "index into the records", spill: "ID or time", local: "orders still open", pad: "empty" },
    cap: "The records are in order of arrival, without gaps. A close goes from the order straight to the record. The batch table is needed only when somebody asks by batch ID, and for each line of the open file.",
    svg: () => { const s = hpRoll.find(v => v.kind === "close" && v.id === 8840), o = s.o[s.i], order = [71, 90], recs = order.map(id => s.b.find(b => b && b.id === id));
      return mfText(16, 18, "Order 8840's slot", "hd") + mfRows(16, 28, 150, [["spill", "id", o.id], ["rbp", "batch index", order.indexOf(o.batch)], ["spill", "open", o.open], ["spill", "close", o.close]], 24) +
        mfText(300, 18, "Batch records, a dense array", "hd") + hpCols(300, 46, 150, recs.map((b, i) => [`[${i}]`, [["local", "still open", b.n], ["spill", "first open", b.first], ["spill", "last close", b.last]]]), 24) + mfTo("M166,64 H297") +
        mfText(16, 156, "Batch table, ID to index", "hd") + s.b.map((b, i) => mfCells(16 + i * 162, 166, 77, b ? [["spill", b.id], ["rbp", order.indexOf(b.id)]] : [["pad", ""], ["pad", ""]], 30) + hpMid(16 + i * 162 + 77, 212, "slot " + i)).join(""); }
  },

  "hp-w-shape": {
    kind: "figure", title: "Step 1: Take One Chunk Out, Look at the Rest", height: 168, names: { spill: "stays", pad: "cut out", local: "answer" },
    cap: "K = 1, and the price at index 1 is cut out. What is left is 4, 6, 3 and 5. The largest is 6 and the smallest is 3, so the gap is 3. No other cut does better.",
    svg: () => { const X = 118, W = 84, r = HP_PR.filter((_, i) => i !== 1), d = Math.max(...r) - Math.min(...r); return mfText(16, 29, "prices", "mono") + mfCells(X, 10, W, HP_PR.map((v, i) => [i === 1 ? "pad" : "spill", v]), 30) + hpIdxRow(X, 54, W, 5) +
      mfText(16, 99, "what is left", "mono") + mfCells(X, 80, W, [["spill", r[0]]], 30) + mfCells(X + 2 * W, 80, W, r.slice(1).map(v => ["spill", v]), 30) + mfText(X, 132, `largest ${Math.max(...r)}, smallest ${Math.min(...r)}`) + mfRow(X + 2 * W, 116, 84, "local", "gap", d, 26); }
  },
  "hp-w-cuts": {
    kind: "figure", title: "Step 2: All Five Cuts", height: 200, names: { spill: "stays", pad: "cut out", local: "gap" },
    cap: "Each row is one cut, and the simple version reads all the other prices of the row again to find its gap. The smallest gap is 3, from the cut at index 1.",
    svg: () => HP_CUT.st.map((s, r) => mfText(16, 28 + r * 34, `cut at ${s.i}`) + mfCells(90, 10 + r * 34, 72, HP_PR.map((v, q) => [q === s.i ? "pad" : "spill", v]), 28) + mfText(468, 28 + r * 34, `${s.max} − ${s.min}`, "mono") + hpChg(s.gap === 3, mfRow(530, 10 + r * 34, 84, "local", "gap", s.gap, 28))).join("")
  },
  "hp-w-slide": {
    kind: "figure", title: "Step 3: Only Two Prices Change Sides", height: 184, names: HP_WKEY,
    cap: "The cut moves from index 0 to index 1. The 4 joins the part on the left, and the 1 leaves the part on the right. The 6, the 3 and the 5 stay where they were, and the simple version reads them again.",
    svg: () => { const X = 118, W = 84; return mfText(16, 29, "cut at 0") + hpPrices(X, 10, W, 0, 1) + mfText(16, 125, "cut at 1") + hpPrices(X, 106, W, 1, 1) + [0, 1].map(i => mfTo(`M${X + (i + .5) * W},43 V103`)).join("") + hpIdxRow(X, 152, W, 5) +
      mfText(X + .5 * W + 6, 76, "joins left") + mfText(X + 1.5 * W + 6, 76, "leaves right"); }
  },
  "hp-w-undo": {
    kind: "figure", title: "Step 4: A Count Can Go Back, a Minimum Can't", height: 166, names: { local: "running value", canary: "the right part", pad: "has left" },
    cap: "Above, a running count of 3 loses one, and 3 − 1 is the new count. Below, the running minimum is 1, and the 1 leaves. The new minimum is 3, but nothing that we kept says so. Only the prices do.",
    svg: () => mfText(16, 18, "A count", "hd") + mfRow(16, 28, 110, "local", "count", 3, 28) + mfTo("M129,42 H247") + hpMid(188, 36, "−1") + mfRow(250, 28, 110, "local", "count", 2, 28) +
      mfText(16, 88, "A minimum", "hd") + mfRow(16, 98, 110, "local", "min", 1, 28) + mfTo("M129,112 H247") + hpMid(188, 106, "the 1 leaves") + mfRow(250, 98, 110, "local", "min", "?", 28) + mfCells(400, 98, 60, HP_PR.slice(1).map((v, i) => [i ? "canary" : "pad", v]), 28)
  },
  "hp-w-suffix": { kind: "steps", title: "Step 5: Fill the Suffix Entries from the Right", height: 176, frames: hpSufSteps, intro: "Each entry holds the min and the max from its index to the end." },
  "hp-w-trace": { kind: "steps", title: "Step 6: Every Cut, from Left to Right", height: 204, frames: hpCutSteps, intro: "The outlined entry is the suffix that starts right after the cut. The prefix needs only its two numbers." },
  "hp-w-pairs": {
    kind: "figure", title: "Step 7: Min and Max Side by Side", height: 128, names: { canary: "min", spill: "max" },
    cap: "An entry is 8 B, so eight of them fit in one 64 B line. The forward pass reads both halves of an entry, and the next seven cuts find theirs in the same line.",
    svg: () => mfText(20, 20, "One 64 B line", "hd") + hpUpTo(0, 7, 1).map(i => mfCells(20 + i * 80, 32, 40, [["canary", "min"], ["spill", "max"]], 34) + hpMid(60 + i * 80, 82, `[${i}]`)).join("")
  },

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
  "hp-words": {
    kind: "figure", title: "Elements, Blocks and Slots", height: 250, names: { spill: "element: one weight", canary: "block: neighboring elements", local: "slot: the sum of one block", pad: "slot not shown yet" },
    cap: "Each block adds up the elements directly above it, and the arrow shows the slot that stores its sum. The sum goes to the slot with the same number as the block's last element. The other six slots have blocks of their own, which come further down.",
    svg: () => { const X = 76, W = 72, t = hpTree(HP_W), on = [4, 6], n = [1, 2, 3, 4, 5, 6, 7, 8];
      return [["elements", 54], ["blocks", 112], ["slots", 182]].map(([r, y]) => mfText(68, y, r, "note", "end")).join("") +
        mfIdx(X, 24, W, n.map(i => "element " + i)) + mfCells(X, 34, W, n.map(i => ["spill", HP_W[i]]), 32) +
        on.map(i => { const z = i & -i, x = X + (i - z) * W;
          return `<rect class="c k-canary" x="${x + 2}" y="92" width="${z * W - 4}" height="32" rx="3"/>` +
            hpMid(x + z * W / 2, 112, `${HP_W.slice(i - z + 1, i + 1).join(" + ")} = ${t[i]}`, "mono") + mfTo(`M${X + (i - 0.5) * W},124 V160`); }).join("") +
        mfCells(X, 162, W, n.map(i => on.includes(i) ? ["local", t[i]] : ["pad", ""]), 32) + mfIdx(X, 210, W, n.map(i => "slot " + i)); }
  },
  "hp-back": {
    kind: "figure", title: "Why Slot 6 Covers Only Elements 5 and 6", height: 236, names: { spill: "element in the running total", local: "slot: the sum of its block", canary: "running total", pad: "element after the first 6" },
    cap: "Slot 6 ends at element 6 and has a block of 2, so count two elements back: element 6 is the first, element 5 is the second, and there it stops. Elements 1 to 4 are already summed in slot 4. Together the two slots give the running total of the first 6 elements.",
    svg: () => { const X = 76, W = 72, end = 6, t = hpTree(HP_W), n = [1, 2, 3, 4, 5, 6, 7, 8], mid = i => X + (i - 0.5) * W;
      const len = end & -end, rest = end - len, slots = [rest, end];
      const bar = (a, b, y, kind, text) => `<rect class="c k-${kind}" x="${X + (a - 1) * W + 2}" y="${y}" width="${(b - a + 1) * W - 4}" height="30" rx="3"/>` + hpMid(X + (a + b - 1) * W / 2, y + 19, text, "mono");
      const back = Array.from({ length: len }, (_, k) => end - k);
      return [["elements", 54], ["slots", 99], ["count back", 137], ["total", 189]].map(([r, y]) => mfText(68, y, r, "note", "end")).join("") +
        mfIdx(X, 24, W, n.map(i => "element " + i)) + mfCells(X, 34, W, n.map(i => [i <= end ? "spill" : "pad", HP_W[i]]), 32) +
        slots.map(i => bar(i - (i & -i) + 1, i, 80, "local", `slot ${i}: ${t[i]}`)).join("") +
        hpMid(X + rest * W / 2, 137, `already in slot ${rest}`) +
        back.map((i, k) => hpMid(mid(i), 137, ["1st", "2nd"][k], "ptr")).join("") + back.slice(1).map(i => mfTo(`M${mid(i + 1) - 16},133 H${mid(i) + 18}`)).join("") +
        bar(1, end, 170, "canary", `first ${end} elements: ${slots.map(i => t[i]).join(" + ")} = ${slots.reduce((a, i) => a + t[i], 0)}`); }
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
