/* Memory pictures of the C++ containers, for the region C++ Containers Under
   the Hood (cppc). Each is an entry of ANIMS (js/visual.js), placed in a body
   with <div class="anim" data-anim="mem-..."></div>. kind "figure" is one
   still drawing, kind "steps" is a walk-through.
   Colors are the .stk classes and --stk-* tokens in index.html, so every theme
   works. Every drawing uses the same five meanings (MF_KEY), and mfDraw()
   prints the ones it used as a key along the bottom. js/hotpath.js draws with
   the same helpers and passes `names` where a color means something narrower.
   No DOM access here: tools/check.js loads this file. */

const MF_KEY = [
  ["rbp", "pointer"], ["spill", "element"], ["local", "count or setting"],
  ["canary", "link or node built into the handle"], ["pad", "unused"], ["red", "freed"]
];
const mfEsc = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const mfText = (x, y, t, cls, anchor) => `<text class="${cls || "note"}" x="${x}" y="${y}" style="text-anchor:${anchor || "start"}">${mfEsc(t)}</text>`;
/* A wide row: name on the left, value on the right. */
const mfRow = (x, y, w, kind, label, val, h = 24) =>
  `<rect class="c k-${kind}" x="${x}" y="${y}" width="${w}" height="${h}"/>` +
  `<text class="mono" x="${x + 8}" y="${y + h / 2 + 4}">${mfEsc(label)}</text>` +
  (val !== undefined ? `<text class="val" x="${x + w - 8}" y="${y + h / 2 + 4}">${mfEsc(val)}</text>` : "");
/* A stack of rows from y down: [kind, label, value]. */
const mfRows = (x, y, w, rows, h = 24) => rows.map((r, i) => mfRow(x, y + i * h, w, r[0], r[1], r[2], h)).join("");
/* A strip of cells from x right: [kind, text]. */
const mfCells = (x, y, w, cells, h = 28) => cells.map(([k, t], i) =>
  `<rect class="c k-${k}" x="${x + i * w}" y="${y}" width="${w}" height="${h}"/>` +
  `<text class="mono" x="${x + i * w + w / 2}" y="${y + h / 2 + 4}" style="text-anchor:middle">${mfEsc(t)}</text>`).join("");
const mfIdx = (x, y, w, labels) => labels.map((t, i) => mfText(x + i * w + w / 2, y, t, "note", "middle")).join("");
const mfTo = (d, both, dead) => `<path class="chain" d="${d}" marker-end="url(#mfArr)"${both ? ` marker-start="url(#mfArr)"` : ""}${dead ? ` style="stroke:var(--pad);stroke-dasharray:5 4"` : ""}/>`;
/* Right from (x, y), then up or down to (tx, ty), with a rounded corner. */
const mfTurn = (x, y, tx, ty) => { const s = ty > y ? 8 : -8; return mfTo(`M${x},${y} H${tx - 8} Q${tx},${y} ${tx},${y + s} V${ty}`); };
function mfDraw(h, s, names) {
  let x = 16, key = "";
  MF_KEY.forEach(([k, usual]) => {
    if (!s.includes(`k-${k}"`)) return;
    const name = (names && names[k]) || usual;
    key += `<rect class="c k-${k}" x="${x}" y="${h - 18}" width="12" height="12" rx="2"/>` + mfText(x + 17, h - 8, name);
    x += 34 + name.length * 5.9;
  });
  return `<defs><marker id="mfArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--stk-rbp-line)"/></marker></defs>` +
    `<g class="stk">${s}${key}</g>`;
}

/* ---------- unordered_map ----------
   st: { bc, cols: bucket numbers to show, bp: { bucket: "fake" or node name },
         list: [[name, key, bucket]], n, next, hl: names drawn outlined } */
function mfHash(st) {
  const H = 24, X = 16, W = 220, Y = 30, NX = 300, NY = 150, cw = 48, hl = new Set(st.hl || []);
  const empty = st.bc === 1;
  let s = mfText(X, 20, "The handle, 56 B", "hd");
  s += mfRows(X, Y, W, [
    ["rbp", "_M_buckets", empty ? "own slot" : "heap array"], ["local", "_M_bucket_count", st.bc],
    ["canary", "_M_before_begin (fake)", st.list.length ? "next" : "null"], ["local", "_M_element_count", st.list.length],
    ["local", "max load factor", "1.0"], ["local", "next resize at", st.next], ["canary", "_M_single_bucket", "null"]], H);
  if (empty) return s + mfTo(`M${X + W},${Y + 12} C290,${Y + 12} 290,${Y + 156} ${X + W + 4},${Y + 156}`) +
    mfText(310, 110, "No heap memory at all: the bucket pointer points", "note") + mfText(310, 126, "back at the one bucket inside the handle.", "note");
  const nodeX = name => NX + st.list.findIndex(n => n[0] === name) * 128;
  const at = c => NX + st.cols.indexOf(c) * cw + cw / 2;
  s += mfText(NX, 20, `Bucket array on the heap, ${st.bc} × 8 B`, "hd");
  s += mfCells(NX, Y, cw, st.cols.map(c => c === "…" ? ["pad", "…"] : st.bp[c] ? ["rbp", "[" + c + "]"] : ["local", "null"]));
  s += st.cols.map((c, i) => c !== "…" && !st.bp[c] ? mfText(NX + i * cw + cw / 2, Y + 41, "[" + c + "]", "note", "middle") : "").join("");
  s += mfTo(`M${X + W},${Y + 12} H${NX - 3}`);
  for (const [b, to] of Object.entries(st.bp)) {
    const bx = at(+b);
    if (to === "fake") s += mfTo(`M${bx},${Y + 29} C${bx},${Y + 56} ${NX},${Y + 54} ${X + W + 4},${Y + 2 * H + 6}`);
    else { const nx = nodeX(to) + 70; s += mfTo(`M${bx},${Y + 29} C${bx},${Y + 84} ${nx},${Y + 70} ${nx},${NY - 3}`); }
  }
  s += mfTo(`M${X + W},${Y + 2 * H + 18} C276,${Y + 2 * H + 18} 258,${NY + 12} ${NX - 3},${NY + 12}`);
  st.list.forEach(([name, key, b], i) => {
    const x = NX + i * 128, last = i === st.list.length - 1;
    s += `<g class="${hl.has(name) ? "chg" : ""}">` + mfRows(x, NY, 100, [["rbp", "next", last ? "null" : ""], ["spill", "key " + key], ["spill", "value " + name]], H) + `</g>`;
    if (!last) s += mfTo(`M${x + 100},${NY + 12} H${x + 125}`);
    s += mfText(x + 50, NY + 3 * H + 15, `node ${name}, bucket ${b}`, "note", "middle");
  });
  return s;
}
const MF_HC = [0, 1, 2, 3, 4, "…", 12];

/* ---------- Tree for the map figure: [key, color, x, y] ---------- */
const MF_TREE = [["40", "black", 430, 34], ["20", "black", 330, 104], ["60", "black", 530, 104],
  ["10", "red", 275, 174], ["30", "red", 385, 174], ["50", "red", 475, 174], ["70", "red", 585, 174]];

Object.assign(ANIMS, {
  "mem-vector": {
    kind: "figure", title: "A Vector of Five Ints with Room for Eight", height: 158,
    cap: "The 24 B handle is three pointers into one heap block. The distance between the first two is the size, and the distance between the first and the third is the capacity. Nothing in the block says how long it is.",
    svg: () => mfText(16, 20, "The handle, 24 B", "hd") +
      mfRows(16, 30, 200, [["rbp", "_M_start", "&v[0]"], ["rbp", "_M_finish", "&v[5]"], ["rbp", "_M_end_of_storage", "&v[8]"]], 28) +
      mfText(290, 20, "One heap block, 8 × 4 B", "hd") +
      mfCells(290, 30, 44, [..."73941"].map(t => ["spill", t]).concat([["pad", ""], ["pad", ""], ["pad", ""]])) +
      mfTo("M216,44 H287") + mfTurn(216, 72, 510, 61) + mfTurn(216, 100, 642, 61)
  },
  "mem-growth": {
    kind: "figure", title: "push_back on a Full Vector", height: 216,
    cap: "The bytes after the old block may belong to someone else, so the vector can't extend it. It takes a block twice as large, moves the elements, and frees the old one. The handle is updated. The reference <code>first</code>, which the vector knows nothing about, still points at the freed block.",
    svg: () => mfText(290, 20, "Old block, capacity 4: freed", "hd") +
      mfCells(290, 30, 44, ["10", "20", "30", "40"].map(t => ["red", t])) +
      mfText(290, 176, "New block, capacity 8", "hd") +
      mfCells(290, 130, 44, ["10", "20", "30", "40", "50"].map(t => ["spill", t]).concat([["pad", ""], ["pad", ""], ["pad", ""]])) +
      [0, 1, 2, 3].map(i => mfTo(`M${312 + i * 44},59 V127`)).join("") + mfText(476, 98, "move 4 elements", "note") +
      mfRow(16, 30, 200, "rbp", "long& first", "&old[0]", 28) + mfTo("M216,44 H287", false, true) + mfText(226, 36, "dangling", "note") +
      mfText(16, 120, "The vector's handle", "hd") + mfRow(16, 130, 200, "rbp", "_M_start", "&new[0]", 28) + mfTo("M216,144 H287")
  },
  "mem-string": {
    kind: "figure", title: "A Short String and a Long One, Same 32 B Object", height: 216,
    cap: "Short: the text sits in the handle's last 16 B, and <code>_M_p</code> points into the object itself. Long: the text is on the heap, and the same 16 B hold the capacity. Either way, reading the text starts at <code>_M_p</code>.",
    svg: () => mfText(16, 20, 'std::string s = "AAPL"', "hd") +
      mfRows(16, 30, 264, [["rbp", "_M_p", "&s + 16 B"], ["local", "_M_string_length", "4"], ["spill", "_M_local_buf", "A A P L \\0 + 11 B spare"]], 28) +
      mfTo("M280,44 C318,44 318,100 284,100") +
      mfText(16, 134, "No heap block, no malloc", "note") +
      mfText(376, 20, 'std::string s = "core3.l2.prefetch"', "hd") +
      mfRows(376, 30, 288, [["rbp", "_M_p", "heap"], ["local", "_M_string_length", "17"], ["local", "_M_allocated_capacity", "17 (+ 8 B unused)"]], 28) +
      mfTo("M376,44 C338,44 338,164 373,164") +
      mfRow(376, 150, 288, "spill", "core3.l2.prefetch\\0", "18 B", 28)
  },
  "mem-array": {
    kind: "figure", title: "std::array Next to a Vector", height: 168,
    cap: "The array is its elements. The compiler knows their address as an offset from <code>rsp</code>, so it reads <code>a[2]</code> with one load. For the vector, it first has to load <code>_M_start</code>.",
    svg: () => mfText(16, 20, "std::array<int, 4> a: 16 B, all on the stack", "hd") +
      mfCells(16, 30, 50, ["7", "3", "9", "4"].map(t => ["spill", t])) + mfIdx(16, 72, 50, ["a[0]", "a[1]", "a[2]", "a[3]"]) +
      mfText(340, 20, "std::vector<int> v: 24 B on the stack", "hd") +
      mfCells(340, 30, 70, [["rbp", "start"], ["rbp", "finish"], ["rbp", "end"]]) +
      mfText(456, 96, "and 16 B on the heap", "hd") +
      mfCells(456, 106, 50, ["7", "3", "9", "4"].map(t => ["spill", t])) +
      mfTo("M375,59 V112 Q375,120 383,120 H453")
  },
  "mem-span": {
    kind: "figure", title: "A Span Borrows Part of a Vector's Block", height: 168,
    cap: "<code>std::span&lt;int&gt; s(v.data() + 2, 4)</code> copies a pointer and a length and no elements. It doesn't own the block, so when the vector grows or dies, the span dangles.",
    svg: () => mfText(16, 20, "The owner", "hd") + mfRow(16, 30, 200, "rbp", "v._M_start", "&v[0]", 28) +
      mfText(290, 20, "The vector's heap block", "hd") +
      mfCells(290, 30, 44, [..."73941862"].map(t => ["spill", t])) + mfTo("M216,44 H287") +
      `<path class="brace" d="M380,64 V72 H552 V64"/>` + mfText(466, 88, "s: 4 elements", "note", "middle") +
      mfText(16, 86, "The borrower, 16 B", "hd") +
      mfRows(16, 94, 200, [["rbp", "s pointer", "&v[2]"], ["local", "s length", "4"]], 22) + mfTurn(216, 105, 380, 76)
  },
  "mem-optional": {
    kind: "figure", title: "std::optional<double>, Full and Empty", height: 142,
    cap: "The flag needs one byte, and alignment turns it into eight. The empty one still reserves the value's 8 B. It just never constructs a value there.",
    svg: () => [["optional<double> p = 1.5", "spill", "1.5", "1", 16], ["optional<double> q", "pad", "no value built", "0", 356]].map(([t, k, v, f, x]) =>
      mfText(x, 20, t, "hd") + mfRow(x, 30, 140, k, v, "", 30) + mfRow(x + 140, 30, 34, "local", f, undefined, 30) + mfRow(x + 174, 30, 126, "pad", "padding", undefined, 30) +
      mfText(x, 76, "0", "note") + mfText(x + 140, 76, "8", "note") + mfText(x + 174, 76, "9", "note") + mfText(x + 300, 76, "16 B", "note", "end")).join("") +
      mfText(16, 100, "The second field is the engaged flag, a bool.", "note")
  },
  "mem-bits": {
    kind: "figure", title: "vector<bool> Holding Three Bits", height: 208,
    cap: "A pointer can't name a bit, so each iterator is a word pointer plus a bit offset, and the handle grows to 40 B. The size is the distance between the two iterators in bits. Here the word holds 5, which is 101 in binary.",
    svg: () => mfText(16, 20, "The handle, 40 B", "hd") +
      mfRows(16, 30, 220, [["rbp", "_M_start word"], ["local", "_M_start bit offset", "0"], ["rbp", "_M_finish word"], ["local", "_M_finish bit offset", "3"], ["rbp", "_M_end_of_storage"]], 28) +
      mfText(300, 20, "One 8 B word on the heap: 64 bits", "hd") +
      mfCells(300, 30, 36, [["spill", "1"], ["spill", "0"], ["spill", "1"], ...Array(5).fill(["pad", ""]), ["pad", "…"], ["pad", ""]]) +
      mfIdx(300, 72, 36, ["bit 0", "1", "2", "3", "4", "5", "6", "7", "", "63"]) +
      mfTo("M236,44 H297") + mfTo("M236,100 C276,100 262,52 297,52") + mfTurn(236, 156, 660, 61) +
      mfText(300, 104, "_M_finish is bit 3 of this word: the first free bit", "note")
  },
  "mem-list": {
    kind: "figure", title: "A List of Three Is a Ring of Four", height: 220,
    cap: "The sentinel in the handle is a node with links and no element, so the ring is never broken, even when the list is empty. Each node was a separate <code>malloc</code>, so the neighbors drawn side by side here can be anywhere in the heap.",
    svg: () => mfText(16, 52, "The handle, 24 B", "hd") +
      mfRows(16, 60, 140, [["canary", "_M_next"], ["canary", "_M_prev"], ["local", "_M_size", "3"]], 28) +
      [["A", 222], ["B", 378], ["C", 534]].map(([v, x]) => mfRows(x, 60, 110, [["rbp", "_M_next"], ["rbp", "_M_prev"], ["spill", "value " + v]], 28) + mfText(x + 55, 158, "24 B request", "note", "middle")).join("") +
      mfTo("M156,74 H219") + mfTo("M332,74 H375") + mfTo("M488,74 H531") +
      mfTo("M222,102 H159") + mfTo("M378,102 H335") + mfTo("M534,102 H491") +
      mfTo("M644,74 H660 V30 H140 V57") + mfText(400, 24, "C's next is the sentinel, which is end()", "note", "middle") +
      mfTo("M16,102 H6 V174 H634 V147") + mfText(400, 188, "the sentinel's prev is the last node, so back() is O(1)", "note", "middle")
  },
  "mem-flist": {
    kind: "figure", title: "forward_list: One Link per Node", height: 124,
    cap: "The handle is one pointer. Dropping <code>prev</code> makes a node 16 B instead of 24 B for an 8 B value, but glibc's smallest chunk is 32 B, so here both take the same heap space.",
    svg: () => mfText(16, 20, "The handle, 8 B", "hd") + mfRow(16, 30, 140, "canary", "_M_next", "", 26) +
      [["A", 222], ["B", 378], ["C", 534]].map(([v, x]) => mfRows(x, 30, 110, [["rbp", "_M_next", v === "C" ? "null" : ""], ["spill", "value " + v]], 26)).join("") +
      mfTo("M156,43 H219") + mfTo("M332,43 H375") + mfTo("M488,43 H531")
  },
  "mem-map": {
    kind: "figure", title: "A Set of Seven Keys as a Red-Black Tree", height: 262,
    cap: "Every line is two pointers, child down and parent up. The header inside the handle has the same four fields as a node, so it can act as the root's parent. Its left and right point straight at the smallest and largest keys, which makes <code>begin()</code> O(1).",
    svg: () => {
      const P = Object.fromEntries(MF_TREE.map(n => [n[0], n]));
      let s = mfText(16, 20, "The handle, 48 B", "hd") + mfRows(16, 30, 170, [["local", "comparator", "8 B"], ["canary", "color", "red"],
        ["canary", "_M_parent", "root"], ["canary", "_M_left", "min"], ["canary", "_M_right", "max"], ["local", "node count", "7"]]);
      [["40", "20"], ["40", "60"], ["20", "10"], ["20", "30"], ["60", "50"], ["60", "70"]].forEach(([a, b]) => {
        s += mfTo(`M${P[a][2] + (P[b][2] > P[a][2] ? 14 : -14)},${P[a][3] + 33} L${P[b][2]},${P[b][3] - 3}`, true); });
      MF_TREE.forEach(([k, c, x, y]) => { s += `<rect class="c ${c === "red" ? "k-ret" : "k-older"}" x="${x - 34}" y="${y}" width="68" height="30" rx="4"${c === "red" ? "" : ` style="stroke:var(--ink)"`}/>` +
        `<text class="mono" x="${x}" y="${y + 19}" style="text-anchor:middle">${k} ${c}</text>`; });
      return s + mfTo("M186,90 C300,90 290,49 393,49") + mfTo("M186,114 C226,114 200,189 238,189") + mfTo("M186,138 H194 V226 H585 V207");
    }
  },
  "mem-flatmap": {
    kind: "figure", title: "flat_map: Two Sorted Arrays", height: 168,
    cap: "The tree is gone. Order is kept by position, so a search halves an index range instead of loading child pointers. Keys are packed 8 to a cache line, and the value is read once, at the index where the key was found.",
    svg: () => mfText(16, 20, "The handle, 48 B", "hd") +
      mfRow(16, 30, 200, "rbp", "keys: a vector", "24 B", 28) + mfRow(16, 92, 200, "rbp", "values: a vector", "24 B", 28) +
      mfCells(290, 30, 50, ["10", "20", "30", "40", "50", "60", "70"].map(t => ["spill", t])) +
      mfCells(290, 92, 50, ["a", "b", "c", "d", "e", "f", "g"].map(t => ["spill", t])) +
      mfTo("M216,44 H287") + mfTo("M216,106 H287") + mfTo("M515,59 V89") + mfText(524, 80, "same index", "note")
  },
  "mem-hash-why": {
    kind: "figure", title: "What Growth Does to Order& o = map[id]", height: 314,
    cap: "Top: elements stored in the array have to move with it, and <code>o</code> is left pointing at freed memory. Bottom: the array holds only pointers, so it can be thrown away and rebuilt while the element stays where it is.",
    svg: () => mfText(16, 20, "Elements in the array itself (open addressing)", "hd") +
      mfText(540, 66, "old array: freed", "note") + mfCells(290, 48, 60, [["red", ""], ["red", "id 7"], ["red", ""], ["red", "id 9"]]) +
      mfText(290, 138, "new array, twice as many slots", "note") + mfCells(290, 98, 44, [["pad", ""], ["spill", "id 9"], ["pad", ""], ["pad", ""], ["pad", ""], ["pad", ""], ["pad", ""], ["spill", "id 7"]]) +
      mfTo("M390,77 L612,96") + mfTo("M490,77 L346,96") +
      mfRow(16, 48, 200, "rbp", "Order& o", "old slot 1", 28) + mfTo("M216,62 C250,62 250,40 276,44 C330,34 380,34 380,46", false, true) +
      `<line class="bnd" x1="16" y1="156" x2="664" y2="156"/>` +
      mfText(16, 178, "One heap node per element (unordered_map)", "hd") +
      mfText(426, 219, "old bucket array: freed", "note") + mfCells(290, 204, 32, Array(4).fill(["red", ""]), 22) +
      mfText(290, 284, "new bucket array", "note") + mfCells(290, 248, 32, [["local", ""], ["local", ""], ["rbp", ""], ["local", ""], ["local", ""], ["local", ""], ["local", ""]], 22) +
      mfRow(560, 224, 104, "spill", "id 7, Order", undefined, 28) + mfText(612, 268, "never moves", "note", "middle") +
      mfTo("M370,247 C370,236 400,240 557,240") +
      mfRow(16, 204, 200, "rbp", "Order& o", "the node", 28) + mfTo("M216,218 C250,218 240,190 290,186 H590 Q612,186 612,221")
  },
  "mem-hash": {
    kind: "figure", title: "Three Elements in an unordered_map", height: 274,
    cap: "A real table from GCC 15, after inserting key 2 (B), then 15 (A), then 13 (C) with 13 buckets. Follow the <code>next</code> pointers for the one list: fake, C, A, B. Each used bucket points at the node <em>before</em> its first node: bucket 0 at the fake node, bucket 2 at C.",
    svg: () => mfHash({ bc: 13, cols: MF_HC, bp: { 0: "fake", 2: "C" }, list: [["C", 13, 0], ["A", 15, 2], ["B", 2, 2]], next: 13 })
  },
  "mem-hash-steps": {
    kind: "steps", title: "Walk-Through: Insert, Erase and Rehash",
    intro: "The same three keys, one operation at a time. The list order and every bucket pointer match a dump of a real map.",
    height: 274,
    frames: [
      { label: "An empty map", svg: () => mfDraw(274, mfHash({ bc: 1, cols: [], bp: {}, list: [], next: 0 })),
        cap: "The constructor allocates nothing. The bucket count is 1, and that bucket is the spare slot inside the handle." },
      { label: "Insert key 2 (B)", svg: () => mfDraw(274, mfHash({ bc: 13, cols: MF_HC, bp: { 2: "fake" }, list: [["B", 2, 2]], next: 13, hl: ["B"] })),
        cap: "Two mallocs: 24 B for the node and 104 B for 13 buckets. Bucket 2 was empty, so B goes to the front of the list. The node before B is the fake one, so bucket 2 points at it." },
      { label: "Insert key 15 (A), a clash", svg: () => mfDraw(274, mfHash({ bc: 13, cols: MF_HC, bp: { 2: "fake" }, list: [["A", 15, 2], ["B", 2, 2]], next: 13, hl: ["A"] })),
        cap: "15 % 13 = 2, the same bucket. The bucket already has a predecessor, so A is linked in right after it, in front of B. No bucket pointer changes, and the two nodes of bucket 2 are neighbors." },
      { label: "Insert key 13 (C)", svg: () => mfDraw(274, mfHash({ bc: 13, cols: MF_HC, bp: { 0: "fake", 2: "C" }, list: [["C", 13, 0], ["A", 15, 2], ["B", 2, 2]], next: 13, hl: ["C"] })),
        cap: "Bucket 0 was empty, so C goes to the front. That puts C before A, so bucket 2, which used to point at the fake node, now has to point at C. An insert can touch the bucket pointer of a different bucket." },
      { label: "Erase key 15 (A)", svg: () => mfDraw(274, mfHash({ bc: 13, cols: MF_HC, bp: { 0: "fake", 2: "C" }, list: [["C", 13, 0], ["B", 2, 2]], next: 13, hl: ["C"] })),
        cap: "Start at bucket 2, which gives C, the node before A. Set C.next = B and free A. Without the predecessor, the map would have to walk the list from its head to find C." },
      { label: "Rehash to 29 buckets", svg: () => mfDraw(274, mfHash({ bc: 29, cols: [0, 1, 2, "…", 13, "…", 28], bp: { 2: "fake", 13: "B" }, list: [["B", 2, 2], ["C", 13, 13]], next: 29 })),
        cap: "A new array of 29 buckets, forced here with <code>rehash(29)</code>. The map walks the old list and relinks each node: C lands in bucket 13, then B goes in front of it in bucket 2. The order changed, but both nodes are at the same addresses as before." }
    ]
  },
  "mem-hash-malloc": {
    kind: "figure", title: "Where One Map's Memory Comes From", height: 206,
    cap: "The map only ever calls <code>malloc</code>. The nodes are small, so they come from the heap, which grows with <code>brk</code>. The bucket array after <code>reserve(1'000'000)</code> is far over the 128 KiB threshold, so it gets its own <code>mmap</code> region.",
    svg: () => mfText(16, 20, "The heap: small requests", "hd") +
      mfCells(16, 30, 56, [["spill", "node"], ["spill", "node"], ["red", "free"], ["spill", "node"]]) + mfRow(240, 30, 84, "pad", "top chunk", undefined, 28) +
      mfTo("M326,44 H352") + mfText(290, 76, "brk moves this end", "note", "middle") +
      mfText(390, 20, "An mmap region: one big request", "hd") + mfRow(390, 30, 274, "rbp", "bucket array", "1,056,323 × 8 B", 28) +
      mfText(390, 76, "8,450,584 B, touched by memset at once", "note") +
      mfRow(16, 130, 308, "local", "operator new(24)", "once per new key", 28) + mfTo("M100,128 V61") +
      mfRow(390, 130, 274, "local", "operator new(8450584)", "once", 28) + mfTo("M630,128 V61")
  },
  "mem-deque": {
    kind: "figure", title: "A Deque in Three Chunks", height: 252,
    cap: "The map is an array of chunk pointers with spare slots at both ends. <code>push_front</code> fills the free cells before the first element, <code>push_back</code> the ones after the last, and neither ever moves an element. Six cells stand in for a 512 B chunk.",
    svg: () => {
      let s = mfText(16, 20, "The handle, 80 B", "hd") + mfRows(16, 30, 176, [["rbp", "_M_map"], ["local", "_M_map_size", "8"],
        ["rbp", "_M_start._M_cur", "a"], ["rbp", "  _M_first, _M_last"], ["rbp", "  _M_node", "[2]"],
        ["rbp", "_M_finish._M_cur", "after i"], ["rbp", "  _M_first, _M_last"], ["rbp", "  _M_node", "[4]"]]);
      s += mfText(256, 20, "The map, 8 × 8 B", "hd") + [0, 1, 2, 3, 4, 5, 6, 7].map(i => mfRow(256, 30 + i * 24, 76, i > 1 && i < 5 ? "rbp" : "pad", "[" + i + "]")).join("");
      s += mfTo("M192,42 H253") + mfText(420, 20, "Chunks, 512 B each, anywhere on the heap", "hd");
      [["", "", "", "", "a", "b"], [..."cdefgh"], ["i", "", "", "", "", ""]].forEach((c, i) => {
        const y = 42 + i * 62;
        s += mfCells(420, y, 40, c.map(t => [t ? "spill" : "pad", t])) + mfTo(`M332,${90 + i * 24} C380,${90 + i * 24} 372,${y + 14} 417,${y + 14}`);
      });
      return s + mfText(600, 84, "▲ _M_start", "note", "middle") + mfText(480, 208, "▲ _M_finish", "note", "middle");
    }
  },
  "mem-adaptors": {
    kind: "figure", title: "queue and stack: The Same Deque, Different Doors", height: 176,
    cap: "Neither adaptor has a layout of its own. Each holds one container and exposes only the ends it needs: a queue adds at the back and removes at the front, and a stack does both at the back.",
    svg: () => [["std::queue", 30, "pop()", "push(x)"], ["std::stack", 100, "", "push(x), pop()"]].map(([t, y, l, r]) =>
      mfText(16, y + 18, t, "hd") + mfCells(220, y, 50, ["a", "b", "c", "d", "e"].map(v => ["spill", v])) +
      (l ? mfTo(`M217,${y + 14} H170`) + mfText(164, y + 18, l, "mono", "end") : "") +
      mfTo(`M545,${y + 9} H474`) + (l ? "" : mfTo(`M474,${y + 20} H545`)) + mfText(552, y + 18, r, "mono")).join("") +
      mfText(245, 20, "front", "note", "middle") + mfText(445, 20, "back", "note", "middle")
  },
  "mem-pq": {
    kind: "figure", title: "A Priority Queue's Tree Is Only Arithmetic", height: 176,
    cap: "A real max-heap after pushing 40, 55, 23, 71, 12 and 38. The arrows are not stored anywhere. The children of index i are at 2i + 1 and 2i + 2, so the tree costs no bytes beyond the elements.",
    svg: () => {
      const X = 300, w = 56, c = i => X + i * w + w / 2;
      return mfText(16, 52, "The handle, 32 B", "hd") + mfRow(16, 62, 200, "rbp", "c: a vector", "24 B", 28) + mfRow(16, 90, 200, "local", "comp (empty)", "8 B", 28) +
        mfCells(X, 90, w, ["71", "55", "38", "40", "12", "23"].map(t => ["spill", t])) + mfIdx(X, 132, w, ["v[0]", "v[1]", "v[2]", "v[3]", "v[4]", "v[5]"]) +
        mfTo("M216,76 C262,76 250,104 297,104") +
        [[0, 1], [0, 2], [1, 3], [1, 4], [2, 5]].map(([a, b]) => mfTo(`M${c(a)},88 C${c(a)},${84 - (b - a) * 20} ${c(b) - 4},${84 - (b - a) * 20} ${c(b) - 4},87`)).join("");
    }
  }
});
