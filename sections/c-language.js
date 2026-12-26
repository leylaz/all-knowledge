/* Section: C Language
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "clang"). */

/* The stack map on The Call Stack and Stack Frames (c-stack). Two real
   frames, dumped from inside W while Q was calling it (GCC 15.2 on Ubuntu,
   -O2 -fno-omit-frame-pointer -fstack-protector-strong, ASLR off). Rows run
   from high addresses (top) to low. Every slot links to the section that
   explains it. Colors are the --stk-* tokens in index.html. */
const STK_BASE = 0x7fffffff0000;
const stkHex = a => "0x" + (STK_BASE + a).toString(16);
const STK_SEC = { older: "stack", ret: "ret", rbp: "rbp", callee: "callee", canary: "canary", local: "locals",
  spill: "caller", arg: "args", pad: "align", red: "redzone" };
/* Sections on Frame Pointers, Overflows and Alignment (c-frames), not c-stack. */
const STK_FRAMES = new Set(["rbp", "canary", "align", "redzone"]);
const STK_KIND = {
  ret: ["Return address", "pushed by call, popped into rip by ret"],
  rbp: ["Saved rbp", "the caller's frame pointer, the link in the rbp chain"],
  callee: ["Callee-saved register", "the caller's value, saved so this function can use the register"],
  canary: ["Canary", "a random guard value checked before ret"],
  local: ["Local variable", "a local that needs an address"],
  spill: ["Spilled caller-saved", "a caller-saved register's value kept across a call"],
  arg: ["Stack argument", "argument 7 and up, at the bottom of the caller's frame"],
  pad: ["Padding or unused", "space that keeps rsp or an array 16 B aligned"]
};
/* [address (low 16 bits), size in B, kind, label, value] */
const STK_ROWS = [
  [0xe0c8, 8, "ret", "Return address into main", "0x401228"],
  [0xe0c0, 8, "rbp", "Saved rbp: main's frame pointer", "0x7fffffffe0d0"],
  [0xe0b8, 8, "callee", "Saved r14", "0x7ffff7ffd000"],
  [0xe0b0, 8, "callee", "Saved r13", "0x1"],
  [0xe0a8, 8, "callee", "Saved r12", "0x7fffffffe208"],
  [0xe0a0, 8, "callee", "Saved rbx", "0x0"],
  [0xe098, 8, "canary", "Canary", "0x291cb998ff466100"],
  [0xe090, 8, "pad", "Unused: name starts on a 16 B boundary", ""],
  [0xe080, 16, "local", "char name[16]", "\"leaf\""],
  [0xe078, 8, "local", "long n (get_name is passed &n)", "3"],
  [0xe070, 8, "pad", "Padding: rounds the locals to 48 B", ""],
  [0xe068, 8, "arg", "Arg 8: (long)name", "0x7fffffffe080"],
  [0xe060, 8, "arg", "Arg 7", "7"],
  [0xe058, 8, "ret", "Return address into P", "0x401324"],
  [0xe050, 8, "rbp", "Saved rbp: P's frame pointer", "0x7fffffffe0c0"],
  [0xe048, 8, "callee", "Saved r12 (P's x)", "0x1"],
  [0xe040, 8, "callee", "Saved rbx (P's t)", "0x5"],
  [0xe038, 8, "canary", "Canary (the same value)", "0x291cb998ff466100"],
  [0xe030, 8, "pad", "Unused: acc starts on a 16 B boundary", ""],
  [0xe020, 16, "local", "long acc[2] (fill writes it)", "10, 20"],
  [0xe018, 8, "spill", "Spilled a3 (rdx) across call fill", "3"],
  [0xe010, 8, "pad", "Padding: rounds the locals to 48 B", ""],
  [0xe008, 8, "pad", "Padding: sub rsp, 8 before 3 pushes", "stale 0x40125f"],
  [0xe000, 8, "arg", "Arg 9: acc[0]", "10"],
  [0xdff8, 8, "arg", "Arg 8: a8", "0x7fffffffe080"],
  [0xdff0, 8, "arg", "Arg 7: a7", "7"]
];

function stackMapSVG() {
  const W = 720, AX = 138, X = 146, CW = 330, RH = 26, PX = 512;
  const link = (sec, tip, inner) => `<a href="#/${STK_FRAMES.has(sec) ? "c-frames" : "c-stack"}/${sec}" aria-label="${tip}"><title>${tip}</title>${inner}</a>`;
  let s = "";
  /* Legend: one swatch per kind, each a link. */
  Object.entries(STK_KIND).forEach(([k, [name, what]], i) => {
    const lx = 8 + (i % 4) * 178, ly = 8 + Math.floor(i / 4) * 24;
    s += link(STK_SEC[k], `${name}: ${what}`,
      `<rect class="c k-${k}" x="${lx}" y="${ly}" width="16" height="16" rx="2"/><text x="${lx + 22}" y="${ly + 12.5}">${name}</text>`);
  });
  let y = 66;
  s += `<text class="note" x="${X}" y="${y + 12}">↑ higher addresses (pink addresses are multiples of 16, a dashed line marks each 16 B boundary)</text>`;
  y += 22;
  /* main's frame and everything older. */
  const olderTop = y;
  s += link("stack", "Earlier frames: main, and the C runtime's start code below it",
    `<rect class="c k-older" x="${X}" y="${y}" width="${CW}" height="34" rx="3"/><text x="${X + 10}" y="${y + 21}">⋮ main's frame and older frames (libc start code)</text>`);
  y += 34;
  const yc = {};
  STK_ROWS.forEach(([a, size, k, label, val]) => {
    const h = RH * size / 8, al = a % 16 === 0;
    yc[a] = y + h / 2;
    s += `<text class="addr${al ? " al" : ""}" x="${AX}" y="${y + h / 2 + 4}">${stkHex(a)}</text>`;
    s += link(STK_SEC[k], `${label}: ${STK_KIND[k][1]}`,
      `<rect class="c k-${k}" x="${X}" y="${y}" width="${CW}" height="${h}"/>` +
      `<text x="${X + 10}" y="${y + h / 2 + 4}">${label.replace(/&/g, "&amp;")}</text>` +
      (val ? `<text class="val" x="${X + CW - 8}" y="${y + h / 2 + 4}">${val.replace(/"/g, "&quot;")}</text>` : ""));
    y += h;
    if (al) s += `<line class="bnd" x1="${AX - 86}" y1="${y}" x2="${X + CW}" y2="${y}"/>`;
  });
  const bottom = y;
  /* Red zone: the 128 B below the current rsp. */
  s += link("redzone", "Red zone: the 128 B below rsp that signal handlers never touch",
    `<rect class="c k-red" x="${X}" y="${y + 6}" width="${CW}" height="58" rx="3"/>` +
    `<text x="${X + 10}" y="${y + 24}">Red zone: 128 B below rsp</text>` +
    `<text class="mono" x="${X + 10}" y="${y + 40}">${stkHex(0xdf70)} to ${stkHex(0xdfef)}</text>` +
    `<text class="note" x="${X + 10}" y="${y + 55}">call W will push its return address at ${stkHex(0xdfe8)}</text>`);
  s += `<text class="note" x="${X}" y="${y + 84}">↓ lower addresses: the stack grows down</text>`;
  /* Frame braces on the left. */
  const brace = (top, bot, name, sec) => {
    const mid = (top + bot) / 2;
    return link(sec, `${name}: open its notes`,
      `<path class="brace" d="M30,${top + 2} L22,${top + 2} L22,${bot - 2} L30,${bot - 2}"/>` +
      `<text class="hd" transform="translate(14 ${mid}) rotate(-90)" text-anchor="middle">${name}</text>`);
  };
  const rowTop = a => yc[a] - RH * STK_ROWS.find(r => r[0] === a)[1] / 16;
  const rowBot = a => yc[a] + RH * STK_ROWS.find(r => r[0] === a)[1] / 16;
  s += brace(olderTop, rowBot(0xe0c8), "main", "stack");
  s += brace(rowTop(0xe0c0), rowBot(0xe058), "P's frame", "stack");
  s += brace(rowTop(0xe050), rowBot(0xdff0), "Q's frame", "stack");
  /* The rbp chain: each saved rbp points at the caller's saved rbp. */
  const R = X + CW;
  s += `<defs><marker id="stkArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--stk-rbp-line)"/></marker></defs>`;
  s += link("rbp", "The rbp chain: each saved rbp holds the address of the caller's saved rbp",
    `<path class="chain" d="M${R + 2},${yc[0xe050]} C${R + 34},${yc[0xe050]} ${R + 34},${yc[0xe0c0]} ${R + 4},${yc[0xe0c0]}" marker-end="url(#stkArr)"/>` +
    `<path class="chain" d="M${R + 2},${yc[0xe0c0] - 4} C${R + 24},${yc[0xe0c0] - 4} ${R + 24},${olderTop + 17} ${R + 4},${olderTop + 17}" marker-end="url(#stkArr)"/>`);
  /* Pointer labels. */
  const ptr = (a, sec, l1, l2) => link(sec, `${l1}: ${l2}`,
    `<text class="ptr" x="${PX}" y="${yc[a] - 2}">◀ ${l1}</text><text class="note" x="${PX + 14}" y="${yc[a] + 11}">${l2}</text>`);
  s += ptr(0xe0c0, "rbp", "rbp while P runs", "Q puts it back with pop rbp");
  s += ptr(0xe060, "align", "rsp at P's call Q", "…e060, a multiple of 16 ✓");
  s += ptr(0xe058, "align", "rsp on entry to Q", "…e058, 8 past a multiple of 16");
  s += ptr(0xe050, "rbp", "rbp now, in Q", "a7 at [rbp+16], a8 at [rbp+24]");
  s += ptr(0xe010, "align", "rsp at Q's call fill", "…e010, a multiple of 16 ✓");
  s += ptr(0xdff0, "align", "rsp now, at Q's call W", "…dff0, a multiple of 16 ✓");
  /* rip and the return addresses. */
  const py = rowTop(0xe0b8) + 2, lines = [
    ["hd", "Registers now"], ["mono", "rip = 0x401287  Q: call W"], ["mono", "rsp = 0x7fffffffdff0"], ["mono", "rbp = 0x7fffffffe050"],
    ["hd", "Return addresses"], ["note", "Each is the instruction after a call:"],
    ["mono", "0x401228  main: and eax, 0x7f"], ["mono", "0x401324  P: add rbx, rax"], ["mono", "0x40128c  Q: add rax, [rbp-0x28]"],
    ["note", "The last one is pushed when call W runs."]
  ];
  s += link("ret", "rip and the return addresses: call pushes the address of the next instruction, ret pops it into rip",
    `<rect class="panel" x="${PX - 6}" y="${py}" width="${W - PX + 2}" height="${lines.length * 17 + 14}" rx="4"/>` +
    lines.map(([c, t], i) => `<text class="${c}" x="${PX + 4}" y="${py + 20 + i * 17}">${t}</text>`).join(""));
  const H = bottom + 96;
  return `<div class="tbl"><svg class="stk" viewBox="0 0 ${W} ${H}" role="group" aria-label="The stack at the moment Q calls W: main's frame on top, then P's frame (return address into main, saved rbp, saved r14, r13, r12, and rbx, the canary, name, n, padding, and arguments 8 and 7), then Q's frame (return address into P, saved rbp, saved r12 and rbx, the canary, acc, the spilled a3, padding, and arguments 9, 8, and 7 for W), then the red zone. Each slot links to its section.">${s}</svg></div>`;
}

section({
  id: "clang",
  name: "C Language",
  cap: "What C compiles to, the rules of the language, and writing it for speed",
  sections: [{ id: "pages", label: "How the Pages Fit Together" }],
  body: `
<p>C is the language closest to the machine that still runs everywhere, which is why kernels, runtimes, and many trace-driven performance models are written in it. Almost every C construct maps to a small, predictable set of instructions and bytes. Knowing that mapping lets you read a simulator's hot loop and predict its cost, and knowing where the mapping breaks (undefined behavior, aliasing, padding) explains most of the surprises.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/c-hood">C Under the Hood</a>: where each variable lives, how types and structs are laid out in bytes, pointers as addresses, the x86-64 calling convention, what <code>malloc</code> does, and how the optimizer uses undefined behavior.</li>
<li><a href="#/c-arrays">Arrays and Address Arithmetic</a>: how an array is laid out, pointer arithmetic and the types it produces, row-major nested arrays and the instructions that index them, arrays of pointers, how the compiler turns fixed- and variable-size matrix loops into pointer stepping, and why nothing checks bounds.</li>
<li><a href="#/c-stack">The Call Stack and Stack Frames</a>: why a call needs a stack for its return address, a clickable map of two real stack frames, then each part in turn: <code>call</code>, <code>ret</code>, and <code>rip</code>, stack arguments, locals, callee-saved and caller-saved registers, and recursion depth.</li>
<li><a href="#/c-frames">Frame Pointers, Overflows and Alignment</a>: the <code>rbp</code> chain, buffer overflows and the canary, 16 B alignment, the red zone, and the Windows differences.</li>
<li><a href="#/c-syntax">Syntax and Semantics</a>: reading declarations, integer promotions and conversions, precedence and sequencing traps, qualifiers, aggregates, the preprocessor, <code>typedef</code> versus <code>#define</code>, and what each standard from C89 to C23 added.</li>
<li><a href="#/c-widths">C and C++ Integer Widths and Data Models</a>: why C and C++ set minimum sizes rather than exact ones, the storage and range orderings and the padding bits that separate them, data models (ILP32, LP64, LLP64, ILP64) and why Windows chose LLP64, measuring a width with <code>sizeof</code> and <code>numeric_limits</code>, exact, least, and fast types, what breaks between LP64 and LLP64, and pointer tagging with <code>uintptr_t</code>.</li>
<li><a href="#/c-extend">Narrow Integer Types in 64-Bit Registers</a>: why a narrow type needs zero or sign extension in a wider register, a <code>uint16_t</code> loop on AArch64 before and after the optimizer, and the AArch64 extension instructions.</li>
<li><a href="#/c-index">size_t, Index Types, and Loop Codegen</a>: what <code>size_t</code> is and why it exists, signed versus unsigned overflow, and how <code>int</code>, <code>unsigned</code>, and <code>size_t</code> indices change the address arithmetic, strength reduction, and vectorization of a loop.</li>
<li><a href="#/c-fast">Writing Fast C</a>: measuring, aliasing and <code>restrict</code>, data layout, branches, arithmetic that costs more than it looks, inlining and whole-program builds, and allocation in hot paths.</li>
</ul>
<p>Related pages: the toolchain from parsing to loading in <a href="#/r/comp">Compilers and the Toolchain</a>, atomics and cache-line layout in <a href="#/r/conc">Concurrency in C and C++</a>, and SIMD intrinsics in <a href="#/r/avx">AVX and SIMD</a>. The same view of C++ starts in <a href="#/r/cpph">C++ Objects and Construction</a>, and its library in <a href="#/r/stl">Using C++ and the STL</a>.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace-driven model stores each instruction as <code>struct Rec { uint64_t pc; long target; int op; };</code> and writes the array straight to disk with <code>fwrite</code>. A 1,000,000,000-instruction SimPoint trace is captured on Linux x86-64 and read on Windows x64 with the same source. How big is each record on each platform, how big is the file, and what goes wrong?</p><div class="given"><p>Given:</p><ul><li>Linux x86-64 uses the LP64 data model: <code>long</code> is 8 B with 8 B alignment</li><li>Windows x64 uses the LLP64 data model: <code>long</code> is 4 B with 4 B alignment</li><li>On both: <code>uint64_t</code> is 8 B with 8 B alignment, <code>int</code> is 4 B with 4 B alignment, both little-endian</li><li>Each member sits at the next offset that is a multiple of its alignment, and the struct's size is rounded up to a multiple of its largest member alignment</li><li>The file is one <code>fwrite</code> of the whole array, with no header, and the reader does one <code>fread</code> of <code>sizeof(struct Rec)</code> per record</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Linux layout.</strong> <code>pc</code> takes offsets 0 B to 7 B, <code>target</code> 8 B to 15 B, and <code>op</code> 16 B to 19 B. The largest alignment is 8 B, so 4 B of tail padding round the struct up, which keeps <code>pc</code> aligned in the next array element.<div class="math chain"><span>\\(\\displaystyle S_{\\text{Linux}} = 8\\ \\text{B} + 8\\ \\text{B} + 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 20\\ \\text{B} \\)</span><span>\\(\\displaystyle \\to \\mathbf{24}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Windows layout.</strong> <code>target</code> shrinks to 4 B at offset 8 B, and <code>op</code> moves to offset 12 B. The end, 16 B, is already a multiple of 8 B, so there is no padding.<div class="math chain"><span>\\(\\displaystyle S_{\\text{Win}} = 8\\ \\text{B} + 4\\ \\text{B} + 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{16}\\ \\textbf{B} \\)</span></div></li>
<li><strong>File size.</strong> The file holds the Linux records byte for byte, padding included.<div class="math chain"><span>\\(\\displaystyle F = 1{,}000{,}000{,}000\\ \\text{records} \\times \\frac{24\\ \\text{B}}{1\\ \\text{record}} \\)</span><span>\\(\\displaystyle = \\mathbf{24{,}000{,}000{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>What the Windows reader sees.</strong> Already in record 0, <code>target</code> reads only the low 4 B of the Linux <code>target</code> (bytes 8 B to 11 B), and <code>op</code> reads its high 4 B (bytes 12 B to 15 B), which are 0 or 0xFFFFFFFF instead of the opcode. From record 1 on, the 16 B windows no longer start where the 24 B records do, so even <code>pc</code> is garbage, and the reader finds more records than were written.<div class="math chain"><span>\\(\\displaystyle N_{\\text{Win}} = \\frac{24{,}000{,}000{,}000\\ \\text{B}}{16\\ \\text{B/record}} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}500{,}000{,}000}\\ \\textbf{records} \\)</span></div></li>
<li><strong>Fix.</strong> Declare the fields with fixed-width types (<code>int64_t target</code>, <code>int32_t op</code>), which gives 24 B on both platforms, and pin the format with <code>_Static_assert(sizeof(struct Rec) == 24, "trace format")</code> so a change fails the build instead of the run. The 4 B of tail padding still hold whatever was on the stack, so either name them (<code>uint32_t reserved</code>, written as 0) or serialize each field in a stated byte order rather than dumping the struct.</li>
</ol>`
      },
      {
        q: `<p>A feed handler reads Nasdaq TotalView-ITCH 5.0 Add Order messages by casting the packet pointer to a struct that lists the message's fields in order. What is the struct's size and the offset of <code>price</code>, what does <code>m-&gt;price</code> read, what does it read after a colleague adds <code>__attribute__((packed))</code>, and how should the field be read?</p><pre><code>struct AddOrder {
    uint8_t  type;      <span class="cm">/* 'A' */</span>
    uint16_t locate;
    uint16_t tracking;
    uint8_t  ts[6];     <span class="cm">/* ns since midnight */</span>
    uint64_t ref;
    char     side;      <span class="cm">/* 'B' or 'S' */</span>
    uint32_t shares;
    char     stock[8];
    uint32_t price;     <span class="cm">/* 4 implied decimals */</span>
};
const struct AddOrder *m = (const struct AddOrder *)(pkt + off);</code></pre><p>Given:</p><ul><li>Wire format: the fields back to back with no padding, with sizes 1 B, 2 B, 2 B, 6 B, 8 B, 1 B, 4 B, 8 B and 4 B in the order above, 36 B in all</li><li>Integers on the wire are big-endian</li><li>Host: Linux x86-64, GCC 15 at <code>-O2</code>, little-endian</li><li>Each member is aligned to its own size (<code>char</code> and <code>uint8_t</code> arrays to 1 B), and the struct's size is rounded up to its largest alignment</li><li>The order's price is 150.25 dollars, sent as 1,502,500 (bytes <code>00 16 ED 24</code>)</li><li>Messages are packed back to back in the packet, so byte 36 B of this message is byte 0 B of the next one</li></ul>`,
        a: `<ol class="steps">
<li><strong>Where <code>price</code> is on the wire.</strong> It follows the other eight fields with no gaps.<div class="math chain"><span>\\(\\displaystyle O_{\\text{wire}} = 1\\ \\text{B} + 2\\ \\text{B} + 2\\ \\text{B} + 6\\ \\text{B} + 8\\ \\text{B} + 1\\ \\text{B} + 4\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div></li>
<li><strong>Where the compiler puts it.</strong> Walking the members with their alignments: <code>type</code> at 0 B, 1 B of padding so <code>locate</code> lands at 2 B, <code>tracking</code> at 4 B, <code>ts</code> from 6 B to 11 B, 4 B of padding so <code>ref</code> lands at 16 B, <code>side</code> at 24 B, 3 B of padding so <code>shares</code> lands at 28 B, <code>stock</code> from 32 B to 39 B, and <code>price</code> at <strong>40 B</strong>, ending at 44 B. The struct's alignment is 8 B (from <code>ref</code>), so its size rounds up.<div class="math chain"><span>\\(\\displaystyle P = 1\\ \\text{B} + 4\\ \\text{B} + 3\\ \\text{B} + 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 12\\ \\text{B of padding} \\)</span></div><div class="math chain"><span>\\(\\displaystyle S = 36\\ \\text{B} + 12\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{48}\\ \\textbf{B} \\)</span></div><code>offsetof(struct AddOrder, price)</code> prints 40 and <code>sizeof</code> prints 48 with GCC 15.</li>
<li><strong>What the cast reads.</strong> <code>m-&gt;price</code> loads bytes 40 B to 43 B from the message start, which are bytes 4 B to 7 B of the next message, so the value has nothing to do with this order. Every field after <code>locate</code> is shifted the same way.</li>
<li><strong>With <code>packed</code>.</strong> The padding goes, <code>price</code> moves to 32 B, and the bytes are right, but x86-64 loads them little-endian, so the 4 bytes <code>00 16 ED 24</code> are read back to front as 0x24ED1600.<div class="math chain"><span>\\(\\displaystyle v = \\text{0x24ED1600} \\)</span><span>\\(\\displaystyle = 619{,}517{,}440 \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{price} = \\frac{619{,}517{,}440}{10{,}000} \\)</span><span>\\(\\displaystyle = \\mathbf{61{,}951.744}\\ \\textbf{dollars} \\)</span></div>The cast is also undefined behavior even when packed, because it reads bytes of a <code>char</code> buffer through a <code>uint32_t</code> lvalue, so the compiler may assume the two never alias and reorder the read past the code that filled the buffer.</li>
<li><strong>The defined way.</strong> Copy the bytes out and swap them. GCC 15 at <code>-O2</code> turns the 4 B <code>memcpy</code> into one load and <code>__builtin_bswap32</code> into one instruction, so the correct version costs the same as the cast:<pre><code>uint32_t price_of(const unsigned char *msg) {
    uint32_t v;
    memcpy(&amp;v, msg + 32, 4);
    return __builtin_bswap32(v);      <span class="cm">/* or be32toh(v) */</span>
}
<span class="cm"># gcc -O2 -S</span>
    mov   eax, DWORD PTR 32[rdi]
    bswap eax
    ret</code></pre>It returns 1,502,500, which is 150.25 dollars. The load has no alignment requirement on x86-64, so the odd offsets in a packet cost nothing.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague says "C is portable assembly, so the compiler emits what I wrote." Give three concrete cases where an optimizing compiler's output does not follow the source line by line, and say why each is legal.</p><div class="given"><p>Given:</p><ul><li>Compiler: GCC 15 at <code>-O2</code>, x86-64 Linux</li><li>The code is single-threaded and has no <code>volatile</code> objects unless a case says so</li></ul></div>`,
        a: `<p>The common reason is the as-if rule: the standard describes an abstract machine, and a compiler only has to reproduce that machine's observable behavior, which is I/O, <code>volatile</code> accesses and synchronization. Everything else, including which instructions run and which bytes exist in memory, is the compiler's choice, and undefined behavior removes even the obligation to reproduce the abstract machine.</p>
<ul>
<li><strong>Code deleted because of undefined behavior.</strong> <code>int ovf(int x) { return x + 1 &lt; x; }</code> compiles to <code>xor eax, eax</code> and <code>ret</code>. Signed overflow is undefined, so the compiler may assume <code>x + 1</code> never wraps, and then <code>x + 1 &lt; x</code> is false for every defined input.</li>
<li><strong>Loads and stores removed or merged.</strong> A value read through a pointer in a loop stays in a register, and repeated stores to the same location become one, because nothing observable can see the intermediate values. Only <code>volatile</code> accesses and atomics count as observable in their own right, which is why a spin loop on a plain <code>int</code> can be compiled into an infinite loop that never reloads.</li>
<li><strong>Loops rewritten.</strong> A loop over an array is vectorized, unrolled, or replaced by a call to <code>memset</code> or <code>memcpy</code>, and a loop that sums 0 to <code>n − 1</code> can be replaced by the closed form. The result only has to match what the abstract machine would compute.</li>
<li><strong>Layout the source doesn't show.</strong> Struct padding, the order of locals on the stack, and whether a local exists in memory at all are decided by the ABI and the register allocator, not by the declaration order of locals.</li>
</ul>`
      },
      {
        q: `<p>A risk check sums a position array once as <code>int</code> and once as <code>double</code>, with the same loop <code>for (long i = 0; i &lt; n; i++) s += a[i];</code>, where <code>n</code> is known only at run time. Estimate each loop's time at <code>-O2</code> and at <code>-O3</code>, explain why the <code>double</code> loop doesn't get faster at <code>-O3</code>, and say what it would take to speed it up.</p><p>Given:</p><ul><li>Elements: <code>n</code> = 1,000,000, already in cache</li><li>CPU: AMD Ryzen 9 7950X (Zen 4) at 5.7 GHz</li><li>Latency: integer add 1 cycle, packed integer add (<code>paddd</code>) 1 cycle, scalar or packed double add (<code>addsd</code>, <code>addpd</code>) 3 cycles</li><li>Zen 4 has two floating-point add pipes</li><li>Compiler: GCC 15 with the default x86-64 target (SSE2, 16 B vectors), no <code>-march</code> and no <code>-ffast-math</code></li><li>At <code>-O2</code>, GCC's vectorizer uses the "very cheap" cost model, which vectorizes a loop only if its trip count is known to be a multiple of the vector width</li><li>Assume loads and loop overhead allow one loop iteration per cycle, so a loop is limited only by its add chain or by that rate</li></ul>`,
        a: `<ol class="steps">
<li><strong>What each build emits.</strong> At <code>-O2</code> the trip count is unknown, so the very cheap model vectorizes neither loop, and both are one scalar add per element into one accumulator. At <code>-O3</code> the <code>int</code> loop becomes <code>paddd</code> on 4 lanes, because integer addition is associative, so four partial sums added at the end give the same bits. The <code>double</code> loop stays scalar <code>addsd</code>: floating-point addition rounds after every add, so summing in a different order gives a different result, and without <code>-ffast-math</code> GCC must keep the source order. That order is one dependent chain.</li>
<li><strong><code>int</code> at <code>-O2</code>.</strong> One element per iteration, and the 1-cycle add chain matches the one-iteration-per-cycle limit.<div class="math chain"><span>\\(\\displaystyle T_{i,2} = 1{,}000{,}000\\ \\text{elements} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{element}} \\times \\frac{1\\ \\text{s}}{5.7 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{175.4}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div></li>
<li><strong><code>double</code> at <code>-O2</code> and <code>-O3</code>.</strong> Each add waits for the previous one, so the chain sets the pace at 3 cycles per element.<div class="math chain"><span>\\(\\displaystyle T_{d} = 1{,}000{,}000\\ \\text{elements} \\times \\frac{3\\ \\text{cycles}}{1\\ \\text{element}} \\times \\frac{1\\ \\text{s}}{5.7 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{526.3}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div></li>
<li><strong><code>int</code> at <code>-O3</code>.</strong> Each iteration adds 4 elements with a 1-cycle <code>paddd</code>.<div class="math chain"><span>\\(\\displaystyle T_{i,3} = \\frac{1{,}000{,}000\\ \\text{elements}}{4\\ \\text{elements/iteration}} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{iteration}} \\times \\frac{1\\ \\text{s}}{5.7 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{43.9}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div>The horizontal add of the 4 lanes at the end is a few instructions, negligible here.</li>
<li><strong>Speeding up the <code>double</code> loop.</strong> The result has to be allowed to change: <code>-ffast-math</code> (or <code>-fassociative-math</code> with <code>-fno-signed-zeros -fno-trapping-math</code>) lets GCC 15 at <code>-O3</code> emit <code>addpd</code>, but with a single vector accumulator, so it is still one chain, now 2 elements per 3 cycles.<div class="math chain"><span>\\(\\displaystyle T_{d,\\text{fm}} = \\frac{1{,}000{,}000\\ \\text{elements}}{2\\ \\text{elements/add}} \\times \\frac{3\\ \\text{cycles}}{1\\ \\text{add}} \\times \\frac{1\\ \\text{s}}{5.7 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{263.2}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div>To keep both add pipes busy for the whole latency, the loop needs this many independent chains, which you write by hand as separate accumulators.<div class="math chain"><span>\\(\\displaystyle k = 3\\ \\text{cycles} \\times \\frac{2\\ \\text{adds}}{1\\ \\text{cycle}} \\)</span><span>\\(\\displaystyle = \\mathbf{6}\\ \\textbf{accumulators} \\)</span></div>Either way the sum is rounded in a different order, so a risk check that must match a reference bit for bit should keep the scalar loop, or sum in integer ticks.</li>
</ol>`
      },
      {
        q: `<p>A feed thread fills a message and then sets a flag, and a strategy thread spins on the flag and then reads the message. With GCC 15 at <code>-O2</code> the strategy thread sometimes hangs forever. After someone makes the flag <code>volatile</code>, it stops hanging but now and then reads a half-written message. Explain both, give the fix, and say what the fix costs on x86-64.</p><pre><code>struct Msg msg;
int ready;

<span class="cm">/* feed thread */</span>       msg = fill();  ready = 1;
<span class="cm">/* strategy thread */</span>   while (!ready) { }  use(msg);</code></pre><p>Given:</p><ul><li>x86-64 Linux, the two threads on different cores</li><li>GCC 15 at <code>-O2</code>, <code>msg</code> and <code>ready</code> are plain globals</li><li>x86-64 hardware ordering (TSO): a core's stores become visible in program order, and its loads are not reordered with other loads</li></ul>`,
        a: `<p><strong>The hang.</strong> Two threads accessing <code>ready</code> without synchronization, one of them writing, is a data race, and a data race is undefined behavior. So the compiler may assume no other thread changes <code>ready</code> while the loop runs. The loop body stores nothing, so <code>ready</code> can't change inside it, and GCC loads it once:</p>
<pre><code>    mov  eax, DWORD PTR ready[rip]
    test eax, eax
    je   .L21           <span class="cm"># .L21: jmp .L21, a loop with no load</span>
    mov  eax, DWORD PTR msg[rip]</code></pre>
<p>If the flag was 0 at that one load, the thread spins forever on a register.</p>
<p><strong>The torn read.</strong> <code>volatile</code> forces a load of <code>ready</code> on every iteration, which fixes the hang, but it says nothing about the ordinary accesses around it. The compiler may still sink stores of <code>msg</code> below the <code>volatile</code> store of <code>ready</code> in the feed thread, or hoist loads of <code>msg</code> above the loop's exit in the strategy thread. The hardware would have kept the order (TSO keeps stores in order and loads in order), but the compiler reordered first.</p>
<p><strong>The fix.</strong> Make the flag atomic and give the two sides release and acquire ordering. The release store means every write before it is visible to a thread that sees the flag set, and the acquire load means no later read moves above it.</p>
<pre><code>_Atomic int ready;
<span class="cm">/* feed */</span>      msg = fill();  atomic_store_explicit(&amp;ready, 1, memory_order_release);
<span class="cm">/* strategy */</span>  while (!atomic_load_explicit(&amp;ready, memory_order_acquire)) { }  use(msg);</code></pre>
<p><strong>The cost.</strong> On x86-64 both compile to plain <code>mov</code> instructions, exactly what the racy version would have been, because TSO already gives release and acquire ordering in hardware. GCC 15 emits <code>mov DWORD PTR ready[rip], 1</code> for the store and a reloaded <code>mov</code> in the loop. The atomics only stop the compiler from reordering. The default sequentially consistent <code>atomic_store</code> is different: GCC 15 emits <code>xchg</code> for it, a locked instruction that drains the store buffer, so use release explicitly on a hot publish path. For the ordering rules in depth, see <a href="#/r/conc">Concurrency in C</a>.</p>`
      }
    ]
  }
}, [
{
  id: "c-hood",
  region: "clang",
  title: "C Under the Hood",
  sections: [
    { id: "where", label: "Where Variables Live" },
    { id: "types", label: "Types as Bytes" },
    { id: "structs", label: "Struct Layout and Padding" },
    { id: "pointers", label: "Pointers and Arrays as Addresses" },
    { id: "abi", label: "Calls and the x86-64 ABI" },
    { id: "malloc", label: "What malloc Does" },
    { id: "ub", label: "Undefined Behavior and the Optimizer" }
  ],
  body: `
<p>This page follows a C program from source to the bytes and instructions it becomes on Linux x86-64 with GCC or Clang. The toolchain steps themselves (preprocess, compile, assemble, link, load) are covered in <a href="#/r/comp">Compilers and the Toolchain</a>. Two commands show most of what follows: <code>gcc -O2 -S -masm=intel f.c</code> prints the assembly, and <a href="https://godbolt.org">Compiler Explorer</a> shows it next to the source.</p>

<h3 id="sec-where">Where Variables Live</h3>
<p>A running process's address space holds a few regions, and every C object lands in one of them. The map below runs from high addresses at the top to low addresses at the bottom, as on Linux x86-64:</p>
<div class="tbl"><svg viewBox="0 0 700 472" role="img" aria-label="Process address space from high to low addresses. At the top, the stack grows down and holds automatic local variables that are not kept in registers. Below a gap are mmap regions, another gap, and the heap, which grows up. Both hold malloc results. Below the heap are .bss for zero or uninitialized globals and static locals, .data for those with a nonzero initializer, .rodata for string literals and const globals, and .text for function code at the lowest addresses." style="max-width:700px">
<defs><marker id="vlarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--trace)"/></marker></defs>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5">
<rect x="20" y="26" width="170" height="70"/><rect x="20" y="124" width="170" height="46"/><rect x="20" y="198" width="170" height="46"/>
</g>
<g style="fill:none;stroke:var(--muted);stroke-width:1;stroke-dasharray:4 3">
<rect x="20" y="96" width="170" height="28"/><rect x="20" y="170" width="170" height="28"/>
</g>
<g style="fill:var(--surface);stroke:var(--muted);stroke-width:1.2">
<rect x="20" y="244" width="170" height="50"/><rect x="20" y="294" width="170" height="50"/><rect x="20" y="344" width="170" height="50"/><rect x="20" y="394" width="170" height="50"/>
</g>
<g style="stroke:var(--trace);stroke-width:1.5">
<line x1="40" y1="78" x2="40" y2="118" marker-end="url(#vlarrow)"/>
<line x1="40" y1="226" x2="40" y2="176" marker-end="url(#vlarrow)"/>
</g>
<path d="M200,124 h6 v120 h-6" style="fill:none;stroke:var(--muted);stroke-width:1.2"/>
<g style="fill:var(--ink);font-family:var(--mono);font-size:13px;text-anchor:middle">
<text x="95" y="66">stack</text><text x="95" y="152">mmap regions</text><text x="95" y="226">heap (brk)</text>
<text x="95" y="274">.bss</text><text x="95" y="324">.data</text><text x="95" y="374">.rodata</text><text x="95" y="424">.text</text>
</g>
<g style="fill:var(--muted);font-size:11px">
<text x="20" y="16">high addresses</text><text x="20" y="462">low addresses</text>
<text x="50" y="114">grows down</text><text x="50" y="188">grows up</text>
</g>
<g style="font-size:12px">
<text x="216" y="44" style="fill:var(--ink);font-weight:600">Automatic (local) variables: registers, or the stack</text>
<text x="216" y="61" style="fill:var(--muted)">At <tspan style="font-family:var(--mono)">-O2</tspan> most locals never touch memory.</text>
<text x="216" y="77" style="fill:var(--muted)">One whose address escapes (<tspan style="font-family:var(--mono)">&amp;x</tspan> passed to a call that isn't inlined)</text>
<text x="216" y="93" style="fill:var(--muted)">must live in memory, on the stack. <a href="#/comp-ir/promote"><tspan style="fill:var(--trace);text-decoration:underline">See From Stack Slots to Registers</tspan></a></text>
<text x="216" y="168" style="fill:var(--ink);font-weight:600"><tspan style="font-family:var(--mono)">malloc</tspan> results</text>
<text x="216" y="185" style="fill:var(--muted)">Heap (<tspan style="font-family:var(--mono)">brk</tspan> area) or separate <tspan style="font-family:var(--mono)">mmap</tspan> regions</text>
<a href="#/c-hood/malloc"><text x="216" y="202" style="fill:var(--trace);text-decoration:underline">See What malloc Does</text></a>
<text x="216" y="260" style="fill:var(--ink);font-weight:600">Globals and <tspan style="font-family:var(--mono)">static</tspan> locals that are zero or uninitialized</text>
<text x="216" y="275" style="fill:var(--muted)">Only the size is stored, and the loader maps zero pages,</text>
<text x="216" y="289" style="fill:var(--muted)">so a 1 GiB zero array costs nothing in the file</text>
<text x="216" y="314" style="fill:var(--ink);font-weight:600">Globals and <tspan style="font-family:var(--mono)">static</tspan> locals with a nonzero initializer</text>
<text x="216" y="330" style="fill:var(--muted)">Initial values are stored in the file</text>
<text x="216" y="364" style="fill:var(--ink);font-weight:600">String literals, <tspan style="font-family:var(--mono)">const</tspan> globals</text>
<text x="216" y="380" style="fill:var(--muted)">Writing to <tspan style="font-family:var(--mono)">"abc"[0]</tspan> faults, because the page is read-only</text>
<text x="216" y="414" style="fill:var(--ink);font-weight:600">Function code</text>
<text x="216" y="430" style="fill:var(--muted)">Read and execute only, shared between processes running the same binary</text>
</g>
</svg></div>
<p>The region a variable lands in follows from how long it must live. A local exists only while its function runs, so it can sit in the frame that the call pushes and the return pops, which costs one <code>sub rsp</code> for all locals together. A global or <code>static</code> must exist for the whole run, so the linker gives it a fixed address in <code>.data</code> or <code>.bss</code>. A <code>malloc</code> result lives until <code>free</code>, an order no stack can follow, so it needs the heap. Each region's protection follows from what may happen to it: <code>.text</code> and <code>.rodata</code> are never written, so they are mapped read-only, which lets processes running the same binary share one physical copy and turns a stray write into an immediate fault.</p>
<p>The stack is the one region with a hard size limit, because it has to stay contiguous below its starting address while other mappings sit underneath it. The main thread's stack may grow to 8 MiB by default on Linux (<code>ulimit -s</code>), and a Windows executable reserves 1 MiB unless linked otherwise. A large local array, such as a simulator's <code>uint64_t table[1 &lt;&lt; 20]</code> (8 MiB), moves <code>rsp</code> past that limit. GCC lowers <code>rsp</code> in one <code>sub</code>, or one page at a time with a probe store per page when <code>-fstack-clash-protection</code> is on (the default in Ubuntu's and Fedora's GCC). The first access beyond the limit touches an address the kernel refuses to map, so the program dies with a segmentation fault. With the probes that happens in the function's prologue. Without them it happens at the first access below the limit, typically the next <code>call</code> pushing its return address, rather than at the line that looks wrong. Making the array <code>static</code> moves it to <code>.bss</code>, and allocating it puts it on the heap, and neither has that limit. A thread's stack is fixed when the thread is created (glibc gives it the same <code>ulimit -s</code> size by default, and thread pools often set it smaller), so it can't grow at all, as <a href="#/c-stack/recur">Recursion and Stack Depth</a> shows.</p>

<h3 id="sec-types">Types as Bytes</h3>
<p>C was meant to run on machines with 16-, 18-, 32-, and 36-bit words, so the standard fixes only minimum ranges and an ordering and lets each platform pick sizes that match its registers (see <a href="#/c-widths/min">Minimum Sizes, Not Exact Sizes</a>). The actual sizes come from the platform's <a href="#/c-widths/models">data model</a>, which the ABI fixes so that separately compiled files agree:</p>
<div class="tbl"><table>
<tr><th>Type</th><th>Size on Linux and macOS (LP64)</th><th>Size on Windows x64 (LLP64)</th></tr>
<tr><td><code>char</code>, <code>short</code>, <code>int</code></td><td>1 B, 2 B, 4 B</td><td>1 B, 2 B, 4 B</td></tr>
<tr><td><code>long</code></td><td>8 B</td><td>4 B</td></tr>
<tr><td><code>long long</code>, pointers, <code>size_t</code></td><td>8 B</td><td>8 B</td></tr>
<tr><td><code>float</code>, <code>double</code></td><td>4 B, 8 B (IEEE 754)</td><td>4 B, 8 B</td></tr>
<tr><td><code>long double</code></td><td>16 B (x87 80-bit value plus padding)</td><td>8 B (same as <code>double</code> in MSVC)</td></tr>
</table></div>
<p>Whether plain <code>char</code> is signed is also the platform's choice, and the choice traces back to which byte load each ISA made cheap. The PDP-11's byte move sign-extended, so early C treated <code>char</code> as signed, and the x86 ABIs kept that. Early Arm cores had only a zero-extending byte load (<code>LDRB</code>, with the sign-extending <code>LDRSB</code> arriving in ARMv4), so the Arm Linux ABI made <code>char</code> unsigned, and RISC-V followed. Apple's arm64 ABI makes plain <code>char</code> signed, as on x86. The consequence is that code storing a byte above 127 in a <code>char</code> and comparing it with 0, or using it as an array index, behaves differently across hosts. Write <code>unsigned char</code> or <code>uint8_t</code> for raw bytes, which removes the question.</p>
<p>Integers are two's complement on every machine still in use, which is why C23 finally requires it. Signed overflow nevertheless stays undefined behavior, because compilers rely on "a signed counter never wraps" to widen loop indices to 64 bits and compute trip counts (see <a href="#/c-index/signed">Signed Indices in Loops</a>). Byte order is little-endian on x86 and on Arm and RISC-V as normally configured: the least significant byte sits at the lowest address. That is invisible until code looks at the bytes of a wider value, such as a trace file written by one host and read by another, or a <code>uint32_t</code> read through a <code>uint8_t *</code>.</p>
<p>Because <code>int</code> and <code>long</code> change size with the data model, a hardware model should use the <code>&lt;stdint.h&gt;</code> types (<code>uint32_t</code>, <code>int64_t</code>, <code>uintptr_t</code>) wherever the width matters, which for register fields, tags, and addresses is almost everywhere. They are typedefs for whichever built-in type has that width on the target, so they cost nothing and mean the same thing on every host.</p>

<h3 id="sec-structs">Struct Layout and Padding</h3>
<p>Hardware loads a naturally aligned value in one access: an 8 B value at a multiple of 8 can never straddle a 64 B cache line or a 4 KiB page. A misaligned one can, which costs a split access on x86 and faulted outright on many older RISC cores. The ABI therefore requires every scalar to sit at a multiple of its alignment (on x86-64 usually its size), and struct layout follows from applying that rule to each member in turn. Each member goes at the next offset that is a multiple of its own alignment, and the compiler fills the gap with padding. The struct's own alignment is the largest of its members', and its size is rounded up to a multiple of that, because in an array element 1 starts at <code>sizeof</code> bytes and its members must be aligned too. That rounding is the tail padding.</p>
<p>The compiler may not reorder members to close the gaps. The standard requires members at increasing addresses in declaration order, which is what lets two separately compiled files, or a C file and an assembly routine, agree on a layout from the declaration alone. It also puts the first member at offset 0, so a pointer to a struct is also a pointer to its first member, and loading that member needs no displacement (<code>mov rax, [rdi]</code>).</p>
<pre><code>struct A { char tag; double v; int n; };   // sizeof = 24
//   tag at 0, 7 B padding, v at 8, n at 16, 4 B tail padding

struct B { double v; int n; char tag; };   // sizeof = 16
//   v at 0, n at 8, tag at 12, 3 B tail padding</code></pre>
<p>Since the compiler won't reorder, you do it: declaring members from largest to smallest alignment means each one starts where the previous one ended at a multiple of its own alignment, so no interior padding is needed, as <code>struct B</code> shows. <code>offsetof(struct A, n)</code> and <code>sizeof</code> confirm the result, and <code>pahole</code> prints the holes of every struct in a binary. What matters most is the size against the 64 B cache line, not the byte count itself. An entry that grows from 64 B to 72 B no longer fits in one line, so every element of a 64 B-aligned array spans two lines, and a random lookup of one entry touches two lines instead of one. Shrinking it back to 64 B halves the lines per lookup.</p>
<p>Three tools override the default layout, and each has a cost that follows from the alignment rule:</p>
<ul>
<li><code>__attribute__((packed))</code> sets every member's alignment to 1 B, which removes all padding, but the compiler must then assume any member may be misaligned. On x86 that means split loads when a member crosses a line, and on strict-alignment ISAs it means byte loads and shifts. A pointer to a packed member loses that knowledge, so code that dereferences it as an ordinary <code>uint32_t *</code> may fault on such ISAs. That is why packed suits wire and file formats but not hot structures.</li>
<li><code>_Alignas(64)</code> (spelled <code>alignas</code> in C23), written on the struct's first member, raises the struct's alignment to a cache line (C, unlike C++, doesn't accept it on the struct type itself), and the size rounding then pads it to 64 B. Two such objects can never share a line, which is how <a href="#/false-sharing">False Sharing and Cache-Line Isolation</a> separates per-thread counters.</li>
<li>Bit-fields (<code>unsigned valid : 1;</code>) pack flags below the byte level. The hardware has no instruction that stores 1 bit, so each write compiles to a read-modify-write of the containing word (load, mask, or, store), and the bit order, straddling, and signedness are implementation-defined, which makes bit-fields unsuitable for layouts that other code or hardware must match.</li>
</ul>

<h3 id="sec-pointers">Pointers and Arrays as Addresses</h3>
<p>A pointer is a 64-bit address plus a type that scales arithmetic. <code>p + i</code> adds <code>i * sizeof(*p)</code> bytes, and <code>a[i]</code> is defined as <code>*(a + i)</code>. That maps straight onto x86's scaled addressing mode:</p>
<pre><code>int get(const int *a, long i) { return a[i]; }
//   mov eax, DWORD PTR [rdi+rsi*4]       one load, no separate multiply</code></pre>
<p>The scaling is why a pointer carries a type at all: the type is what tells the compiler the 4 in <code>rsi*4</code>. It also explains array decay. An array name used in almost any expression, and every array declared as a function parameter, turns into a pointer to its first element, because C passes arguments by copying them and the language's designers chose to copy an address rather than the whole array. So <code>void f(int a[64])</code> is really <code>void f(int *a)</code>, the 64 is ignored, and <code>sizeof a</code> inside <code>f</code> is 8 B, not 256 B.</p>
<p>The same arithmetic, applied twice, lays out multidimensional arrays in row-major order: <code>int m[R][C]</code> puts <code>m[r][c]</code> at byte offset (r × C + c) × 4, because <code>m[r]</code> is itself an array of C <code>int</code>s. Walking <code>c</code> in the inner loop therefore touches consecutive bytes, and walking <code>r</code> there jumps C × 4 B each step, which uses one element per cache line once a row is 64 B or longer (see <a href="#/cache-patterns">Cache Access Patterns</a>). An array of pointers, <code>int **m</code>, looks the same at the use site, but <code>m[r][c]</code> now means "load the row pointer, then load the element", a dependent load per row, with rows wherever <code>malloc</code> put them.</p>
<p>A function pointer is an address too, and a call through it compiles to an indirect <code>call rax</code>. The core can't know the target until <code>rax</code> is loaded, so it guesses from the branch target buffer. A simulator that dispatches each simulated instruction through a table of function pointers therefore has one indirect branch per simulated instruction, and its targets are exactly as predictable as the simulated program's opcode sequence.</p>
<p>Pointer arithmetic is only defined inside one array, plus the address one past its end. Comparing pointers into different objects with <code>&lt;</code>, or forming an address far outside the object, is undefined even though the hardware would compute something. The rule exists so that the compiler can reason about where a pointer can point: if <code>p</code> was derived from array <code>a</code>, no arithmetic on <code>p</code> can legally reach array <code>b</code>, so stores through <code>p</code> can't change <code>b</code>, and loads of <code>b</code> can stay in registers across them.</p>
<p>The full mapping from arrays and pointer expressions to address arithmetic, including what the optimizer does to matrix loops, is on <a href="#/c-arrays">Arrays and Address Arithmetic</a>.</p>

<h3 id="sec-abi">Calls and the x86-64 ABI</h3>
<p>A caller and a callee are often compiled separately, by different compilers or years apart, so they need a fixed contract for where arguments, results, and saved registers go. That contract is the ABI. Passing in registers rather than on the stack, as the 32-bit x86 ABI did, saves a store and a load per argument, so both 64-bit ABIs pass the first few arguments in registers. They differ in how many registers they use and in which ones a callee must preserve:</p>
<div class="tbl"><table>
<tr><th>Convention item</th><th>System V AMD64 (Linux, macOS, BSD)</th><th>Windows x64</th></tr>
<tr><td>Integer and pointer arguments</td><td><code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, <code>r9</code>, then the stack</td><td><code>rcx</code>, <code>rdx</code>, <code>r8</code>, <code>r9</code>, then the stack</td></tr>
<tr><td>Floating-point arguments</td><td><code>xmm0</code> to <code>xmm7</code></td><td><code>xmm0</code> to <code>xmm3</code>, sharing slots with the integer ones</td></tr>
<tr><td>Return value</td><td><code>rax</code> (and <code>rdx</code>), or <code>xmm0</code> (and <code>xmm1</code>)</td><td><code>rax</code> or <code>xmm0</code></td></tr>
<tr><td>Callee-saved registers</td><td><code>rbx</code>, <code>rbp</code>, <code>r12</code> to <code>r15</code></td><td>Those plus <code>rdi</code>, <code>rsi</code>, <code>xmm6</code> to <code>xmm15</code></td></tr>
<tr><td>Stack extras</td><td>128 B red zone below <code>rsp</code> that leaf functions may use without moving <code>rsp</code></td><td>32 B shadow space the caller reserves for the first four arguments</td></tr>
</table></div>
<p>Structs follow the same register-first idea, within limits. System V splits a struct of 16 B or less into 8 B pieces and classifies each one as integer or floating-point, so a <code>struct { long a; double b; }</code> travels in one general-purpose register and one <code>xmm</code> register. A larger struct would use up too many argument registers, so it is classed as MEMORY: the caller copies it to the stack for an argument, and for a return value the caller passes a hidden pointer in <code>rdi</code> to space it reserved, which the callee fills and also returns in <code>rax</code>. That copy is why a large struct passed by value in a hot call costs stores and loads, and why passing a <code>const</code> pointer is cheaper.</p>
<p>The ABI also requires <code>rsp</code> to be a multiple of 16 B at every <code>call</code>. With that guarantee, a callee knows the alignment of its own frame without checking, so it can spill <code>xmm</code> values and place aligned locals with aligned instructions such as <code>movaps</code>. The cost is that compilers sometimes adjust the stack by 8 B for no visible reason, to restore the alignment that the 8 B return address broke (see <a href="#/c-frames/align">16-Byte Alignment at Every call</a>).</p>
<p>Which registers survive a call is a split of the saving work. Callee-saved registers cost a push and a pop in any function that uses them, and caller-saved registers cost a spill around every call that the caller makes while holding a value in them. System V makes every vector register caller-saved, because most functions use none, and saving a 64 B <code>zmm</code> register in every function that might touch one would tax all of them. The consequence lands on vector code: a call inside a vectorized loop forces the live vectors to be spilled and reloaded around it, which is one more reason to inline hot helpers.</p>
<p>All of this adds up to the cost of a non-inlined call: a <code>call</code> and <code>ret</code> (the return predicted by the return stack buffer), argument setup, saving and restoring the callee-saved registers the callee uses, and the optimization lost across the boundary, since the compiler can't keep values in registers across code it can't see or specialize the callee for constant arguments. That last cost is usually the biggest. Stack frames and spills are covered in <a href="#/comp-regalloc">Register Allocation, Spills, and Stack Frames</a>, and a full frame is mapped byte by byte in <a href="#/c-stack">The Call Stack and Stack Frames</a>.</p>

<h3 id="sec-malloc">What malloc Does</h3>
<p><code>free(p)</code> receives only a pointer, so glibc's allocator (ptmalloc, which most Linux C programs use) must find the block's size from the pointer alone. It does that by placing an 8 B size field just below every pointer it returns, so each allocation is a <em>chunk</em>: header plus payload, rounded up so that every result is 16 B aligned, the strictest alignment any scalar type needs on x86-64. A freed chunk must later hold the list pointers that link it into a free list, which sets the minimum chunk at 32 B, so <code>malloc(1)</code> occupies 32 B and reports 24 B usable through <code>malloc_usable_size</code> (glibc 2.43, checked locally). Freed chunks go into lists sorted by size. First comes a per-thread <em>tcache</em> (since glibc 2.26: 64 size classes up to 1,032 B, 16 chunks each by default in glibc 2.43, 7 in earlier releases), which a thread can use without a lock, so a hit costs a few dozen instructions. Misses fall back to the shared bins of an arena, which takes a lock once the process has started a second thread, and new space is cut from the top of the heap, which grows with <code>brk</code>. Only when the top of the heap can't serve a request does glibc consult the <code>mmap</code> threshold: a request of 128 KiB or more by default (the threshold adapts upward as large blocks are freed) then gets its own <code>mmap</code> mapping instead of growing the heap, and <code>free</code> hands it straight back with <code>munmap</code>, so each such pair costs two system calls plus a page fault on first touch of every page. The same fact makes <code>calloc</code> of a large block cheap: fresh <code>mmap</code> pages are already zeroed by the kernel, so <code>calloc</code> skips the <code>memset</code> that <code>malloc</code> plus <code>memset</code> would pay. The full mechanism is on <a href="#/cpp-malloc">Inside the Allocator</a> and <a href="#/cpp-heap-growth">Heap Growth and the Hot Path</a>: <a href="#/cpp-malloc/chunks">chunk layout</a>, <a href="#/cpp-malloc/bins">the bins</a>, <a href="#/cpp-heap-growth/mmap">the mmap threshold</a>, and <a href="#/cpp-heap-growth/hotpath">why hot paths avoid malloc</a>.</p>
<p>For a performance model, the lesson is that <code>malloc</code> in the per-cycle path (one per simulated instruction or per cache miss) costs real time, possibly a lock, and scatters related objects across memory in whatever order chunks come back. Preallocated arrays and free lists, as the hardware itself uses, avoid both (see <a href="#/c-fast/alloc">Allocation in Hot Paths</a>).</p>

<h3 id="sec-ub">Undefined Behavior and the Optimizer</h3>
<p>Undefined behavior (UB) means the standard places no requirement on the result. C left these cases undefined so that each machine could do whatever was cheapest: a signed add that overflows might wrap, saturate, or trap depending on the hardware, and a C compiler that had to pick one result would need extra instructions on every other machine. Modern optimizers read the same rule from the other side. A valid program never executes UB, so any path that would execute it can be assumed unreachable, and every fact that assumption implies can be used to generate faster code:</p>
<div class="tbl"><table>
<tr><th>Undefined operation</th><th>What the optimizer may assume</th><th>Resulting code and consequence</th></tr>
<tr><td>Signed overflow</td><td><code>x + 1 &gt; x</code> is always true</td><td><code>int f(int x) { return x + 1 &gt; x; }</code> compiles to <code>mov eax, 1</code>. Loop counters can be widened to 64 bits and trip counts computed in advance.</td></tr>
<tr><td>Null dereference</td><td>A pointer that was dereferenced is non-null</td><td>A later <code>if (!p)</code> check is deleted. A 2009 Linux kernel bug in the <code>tun</code> driver became exploitable this way.</td></tr>
<tr><td>Strict aliasing violation</td><td>An <code>int *</code> and a <code>float *</code> never point to the same object</td><td>Reading a <code>float</code>'s bits through <code>*(uint32_t *)&amp;f</code> may see a stale value. <code>memcpy(&amp;u, &amp;f, 4)</code> is defined and compiles to one <code>movd</code>.</td></tr>
<tr><td>Shift by the type's width or more</td><td>Shift counts are always in range</td><td>x86 hardware masks a 32-bit shift count to 5 bits, so <code>x &lt;&lt; 32</code> with a run-time count returns <code>x</code>, while a constant-folded one may return 0.</td></tr>
<tr><td>Out-of-bounds access</td><td>Indices stay in bounds</td><td>A loop that reads <code>a[i]</code> for <code>i</code> up to 64 on a 64-element array may be compiled as if it ran forever, or not at all.</td></tr>
<tr><td>Data race</td><td>No other thread writes a non-atomic variable</td><td>A spin loop on a plain <code>int flag</code> becomes an infinite loop that reads the flag once (see <a href="#/c11-ordering">C11 Memory Ordering</a>).</td></tr>
</table></div>
<p>The pattern in every row is the same: the source has a bug only on some inputs, and the optimizer, reasoning as if those inputs never occur, removes the code that would have made the bug harmless or visible. That is why UB bugs appear and disappear with optimization level or an unrelated edit. The sanitizers catch most of it at run time, because <code>-fsanitize=undefined,address</code> inserts the checks the compiler normally omits, so use them while testing, along with <code>-Wall -Wextra</code> always. When old code depends on the hardware behavior, <code>-fwrapv</code> makes signed overflow wrap and <code>-fno-strict-aliasing</code> makes every pointer a possible alias. Both cost some optimization, for exactly the reasons in the table: the compiler loses the facts it was using.</p>
<p class="refs">References: ISO/IEC 9899:2024 (C23), sections 6.2.5 (types), 6.3 (conversions), and 6.5 (expressions) · H. J. Lu et al., <em>System V Application Binary Interface, AMD64 Architecture Processor Supplement</em> · Microsoft, <em>x64 calling convention</em> · glibc, <em>malloc/malloc.c</em> and the <code>mallopt</code> manual page · Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd ed., chapters 3 and 9 · Chris Lattner, "What Every C Programmer Should Know About Undefined Behavior," LLVM blog, 2011 · Struct sizes, the <code>get</code>, <code>x + 1 &gt; x</code>, and <code>memcpy</code> code, and the <code>malloc(1)</code> chunk size checked with GCC 15.2 <code>-O2</code> and glibc 2.43</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Golden Cove's 512-entry ROB declares each entry as</p><pre><code>struct RobEntry {
    uint64_t pc;
    uint8_t  valid;
    uint32_t dst_preg;
    uint8_t  done;
    uint16_t lsq_idx;
    uint64_t seq;
};</code></pre><p>on Linux x86-64. Lay out the struct, find its size, and find the size after reordering the members. How many 64 B cache lines does the whole ROB occupy in each case?</p><div class="given"><p>Given:</p><ul><li>ROB entries: 512, stored as one array that starts on a 64 B boundary</li><li>Cache line: 64 B</li><li>System V x86-64 ABI: each member is aligned to its own size (<code>uint8_t</code> 1 B, <code>uint16_t</code> 2 B, <code>uint32_t</code> 4 B, <code>uint64_t</code> 8 B), and the struct's size is rounded up to a multiple of its largest member alignment</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>First two members.</strong> <code>pc</code> sits at offset 0 B and takes 8 B. <code>valid</code> needs no alignment and sits at 8 B.</li>
<li><strong><code>dst_preg</code>.</strong> It needs a multiple of 4 B, and the next free offset is 9 B, so the compiler inserts 3 B of padding (offsets 9 B to 11 B) and places it at 12 B. It ends at 16 B.</li>
<li><strong><code>done</code> and <code>lsq_idx</code>.</strong> <code>done</code> sits at 16 B. <code>lsq_idx</code> needs a multiple of 2 B, so 1 B of padding puts it at 18 B, and it ends at 20 B.</li>
<li><strong><code>seq</code> and the total.</strong> <code>seq</code> needs a multiple of 8 B, so 4 B of padding put it at 24 B, and it ends at 32 B, which is already a multiple of the struct's 8 B alignment.<div class="math chain"><span>\\(\\displaystyle S = 8\\ \\text{B} + 1\\ \\text{B} + 3\\ \\text{B} + 4\\ \\text{B} + 1\\ \\text{B} + 1\\ \\text{B} + 2\\ \\text{B} + 4\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{32}\\ \\textbf{B} \\)</span></div>Of these, 3 B + 1 B + 4 B = 8 B are padding.</li>
<li><strong>Reordered.</strong> Sorting by alignment, largest first, means every member starts at a multiple of its alignment with no gap: <code>pc</code> at 0 B, <code>seq</code> at 8 B, <code>dst_preg</code> at 16 B, <code>lsq_idx</code> at 20 B, <code>valid</code> at 22 B, <code>done</code> at 23 B.<div class="math chain"><span>\\(\\displaystyle S' = 8\\ \\text{B} + 8\\ \\text{B} + 4\\ \\text{B} + 2\\ \\text{B} + 1\\ \\text{B} + 1\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{24}\\ \\textbf{B} \\)</span></div>24 B is a multiple of 8 B, so there is no tail padding either.</li>
<li><strong>Lines, original.</strong><div class="math chain"><span>\\(\\displaystyle L = \\frac{512\\ \\text{entries} \\times 32\\ \\text{B/entry}}{64\\ \\text{B/line}} \\)</span><span>\\(\\displaystyle = \\mathbf{256}\\ \\textbf{lines} \\)</span></div></li>
<li><strong>Lines, reordered.</strong><div class="math chain"><span>\\(\\displaystyle L' = \\frac{512\\ \\text{entries} \\times 24\\ \\text{B/entry}}{64\\ \\text{B/line}} \\)</span><span>\\(\\displaystyle = \\mathbf{192}\\ \\textbf{lines} \\)</span></div>A walk over the whole ROB at commit or flush touches 64 fewer lines, 25% fewer. Some 24 B entries now straddle two lines, which costs a little on random access to one entry but nothing on a full walk.</li>
</ol>`
      },
      {
        q: `<p>A pricing function takes four small structs by value. On Linux x86-64, which register or stack slot does each argument go in, how many registers and stack bytes does the call use, and which argument costs memory traffic?</p><pre><code>struct Quote { double bid, ask; };
struct Fill  { int32_t qty; float px; };
struct Vec3  { float x, y, z; };
struct Ids   { uint64_t order, client, venue; };

double price(struct Quote q, struct Fill f, struct Vec3 v, struct Ids id);</code></pre><p>Given:</p><ul><li>System V AMD64 ABI, GCC 15 at <code>-O2</code></li><li>An aggregate larger than 16 B has class MEMORY and is copied into the caller's outgoing argument area on the stack</li><li>An aggregate of 16 B or less is split into 8 B pieces ("eightbytes"), and each piece has class INTEGER if any field in it is an integer, otherwise SSE</li><li>INTEGER pieces take the next free register of <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, <code>r9</code>, and SSE pieces take the next free register of <code>xmm0</code> to <code>xmm7</code></li><li>Sizes: <code>double</code> and <code>uint64_t</code> 8 B, <code>int32_t</code> and <code>float</code> 4 B</li></ul>`,
        a: `<ol class="steps">
<li><strong><code>Quote</code>.</strong> It is 16 B, so it splits into two eightbytes, <code>bid</code> and <code>ask</code>. Each holds only a <code>double</code>, so both are SSE: <code>bid</code> goes in <code>xmm0</code> and <code>ask</code> in <code>xmm1</code>.</li>
<li><strong><code>Fill</code>.</strong> It is 8 B, one eightbyte holding an <code>int32_t</code> and a <code>float</code>. The integer makes the whole piece INTEGER, so both fields travel in <code>rdi</code>: <code>qty</code> in the low 4 B and the bits of <code>px</code> in the high 4 B. The callee has to shift <code>px</code> down and move it to an <code>xmm</code> register before it can do arithmetic on it, which costs ALU work but no memory access.</li>
<li><strong><code>Vec3</code>.</strong> It is 12 B, so it splits into two eightbytes: <code>x</code> and <code>y</code> in the first, <code>z</code> alone in the second. Both hold only floats, so both are SSE, and they take the next two vector registers, <code>xmm2</code> (<code>x</code>, <code>y</code>) and <code>xmm3</code> (<code>z</code>).</li>
<li><strong><code>Ids</code>.</strong> It is larger than 16 B, so it is MEMORY.<div class="math chain"><span>\\(\\displaystyle S_{\\text{Ids}} = 3\\ \\text{fields} \\times \\frac{8\\ \\text{B}}{1\\ \\text{field}} \\)</span><span>\\(\\displaystyle = 24\\ \\text{B} \\gt 16\\ \\text{B} \\)</span></div>The caller copies all 24 B to the bottom of its frame, and the callee reads them from there. That is the only argument that costs stores before the call and loads after it.</li>
<li><strong>Totals.</strong> <strong>4 vector registers</strong> (<code>xmm0</code> to <code>xmm3</code>), <strong>1 integer register</strong> (<code>rdi</code>), and <strong>24 B of stack</strong>. The result comes back in <code>xmm0</code>. GCC 15's code for a call with constant arguments shows exactly this:<pre><code>    movsd   xmm1, QWORD PTR .LC5[rip]         <span class="cm"># ask</span>
    movq    xmm2, rax                         <span class="cm"># x, y</span>
    movss   xmm3, DWORD PTR .LC2[rip]         <span class="cm"># z</span>
    movabs  rdi, 4634204016564240391          <span class="cm"># qty | px &lt;&lt; 32</span>
    movups  XMMWORD PTR [rsp], xmm0           <span class="cm"># id.order, id.client</span>
    mov     QWORD PTR 16[rsp], 33             <span class="cm"># id.venue</span>
    movsd   xmm0, QWORD PTR .LC4[rip]         <span class="cm"># bid</span>
    call    price</code></pre>To remove the stack copy, pass <code>const struct Ids *</code>, or pass only the field the callee needs.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>In a trace reader compiled with GCC <code>-O3</code> for x86-64, changing the loop counter in</p><pre><code>for (unsigned i = 0; i != n; i += 2) sum += rec[i].latency;</code></pre><p>from <code>unsigned</code> to <code>int</code> (with <code>n</code> also changed to <code>int</code> and <code>!=</code> to <code>&lt;</code>) makes the loop measurably faster. Explain why, in terms of what the compiler may assume.</p><div class="given"><p>Given:</p><ul><li>GCC 15 at <code>-O3</code>, x86-64 Linux</li><li><code>rec</code> points to 16 B records with <code>int latency</code> at offset 0, and <code>sum</code> is a <code>long</code></li><li>The value of <code>n</code> is unknown at compile time</li></ul></div>`,
        a: `<p>The loop's speed depends on whether the compiler can turn <code>rec[i]</code> into a 64-bit pointer that simply advances by 2 records, 32 B, each iteration.</p>
<ul>
<li><strong>With <code>unsigned</code>:</strong> unsigned arithmetic wraps by definition, so <code>i</code> may legally go from 4,294,967,294 back to 0, and with <code>i += 2</code> and <code>i != n</code>, an odd <code>n</code> is never hit, so the loop wraps forever. The compiler must keep the real 32-bit <code>i</code>, zero-extend it into a 64-bit register, and scale it for every address. GCC 15 emits 7 instructions per iteration:<pre><code>.L3: mov    edx, eax              <span class="cm"># zero-extend i</span>
     add    eax, 2
     sal    rdx, 4                <span class="cm"># i * 16 B</span>
     movsxd rdx, DWORD PTR [rdi+rdx]
     add    rcx, rdx
     cmp    esi, eax
     jne    .L3</code></pre></li>
<li><strong>With <code>int</code> and <code>&lt;</code>:</strong> signed overflow is undefined, so the compiler assumes <code>i</code> never wraps. Then <code>i</code> is just a counter it can replace by a pointer, and the trip count is known on entry, so GCC computes the end address once (<code>rdi + 32 × ((n − 1) / 2) + 32</code>) and bumps the pointer:<pre><code>.L9: movsxd rdx, DWORD PTR [rdi]
     add    rdi, 32
     add    rax, rdx
     cmp    rcx, rdi
     jne    .L9</code></pre>Neither version vectorizes, because a stride of 2 records needs a gather, so the whole difference is the two instructions of index arithmetic per element.</li>
<li><code>size_t</code> with <code>&lt;</code> gives the same pointer loop while staying unsigned: it is already 64 bits, so no extension is needed, and <code>i &lt; n</code> exits even when <code>n</code> is odd. That is the usual fix in code that must stay unsigned.</li>
</ul>
<p>To confirm it, look in the <code>-S</code> output for a 32-bit <code>mov</code> to a second register (a zero extension) and a shift inside the loop, or read GCC's <code>-fopt-info-loop</code> report.</p>`
      },
      {
        q: `<p>A cache model's hot function is <code>struct Res access(struct Req r)</code>, called once per simulated memory access. <code>struct Req</code> holds a 64-bit address, a 64-bit PC, and a 32-bit flags word, and <code>struct Res</code> holds a 32-bit way and a 32-bit latency. On Linux x86-64, how is each passed, and what would you change if the call shows up in a profile?</p><div class="given"><p>Given:</p><ul><li>System V AMD64 ABI, GCC 15 at <code>-O2</code>, <code>access</code> is defined in another file and LTO is off</li><li>Aggregates larger than 16 B are class MEMORY, copied to the stack by the caller</li><li>Aggregates of 16 B or less travel in registers, one register per 8 B piece</li><li>Each member is aligned to its own size, and the struct size is rounded up to its largest alignment</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Size of <code>Req</code>.</strong> The 4 B flags word is followed by 4 B of tail padding, because the struct's alignment is 8 B.<div class="math chain"><span>\\(\\displaystyle S_{\\text{Req}} = 8\\ \\text{B} + 8\\ \\text{B} + 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 20\\ \\text{B} \\)</span><span>\\(\\displaystyle \\to 24\\ \\text{B} \\)</span></div></li>
<li><strong>How <code>Req</code> is passed.</strong> 24 B is over the 16 B limit, so it is MEMORY: the caller writes all 24 B into its outgoing argument area (two or three stores), and the callee loads the fields back from the stack. Each call pays those stores and loads, and the loads depend on the stores through store-to-load forwarding, which adds a few cycles of latency to the start of the function.</li>
<li><strong>Size and passing of <code>Res</code>.</strong><div class="math chain"><span>\\(\\displaystyle S_{\\text{Res}} = 4\\ \\text{B} + 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 8\\ \\text{B} \\)</span></div>One 8 B piece of integers, so it comes back in <code>rax</code> alone (way in the low 32 bits, latency in the high 32 bits), with no memory traffic.</li>
<li><strong>Changes.</strong> Pass the three fields as scalars, which go in <code>rdi</code>, <code>rsi</code> and <code>edx</code>, or pass <code>const struct Req *</code> if the caller already has one in memory. Better still, make <code>access</code> a <code>static inline</code> function in a header or build with LTO: then the call, the copy and the return packing all disappear, and the optimizer sees the caller's values, so it can keep them in registers across accesses.</li>
</ol>`
      },
      {
        q: `<p>A packet parser guards each variable-length field with the function below, where <code>len</code> comes straight from the packet header. GCC 15 at <code>-O2</code> compiles the first check into something else. What does it become, why is that allowed, and can a malicious <code>len</code> still make <code>fits</code> return 1 for a field that runs past <code>end</code>?</p><pre><code>int fits(const char *p, const char *end, size_t len) {
    if (p + len &lt; p) return 0;       <span class="cm">/* wraparound check */</span>
    return p + len &lt;= end;
}</code></pre><p>Given:</p><ul><li>x86-64 Linux with 4-level paging: user-space addresses are below 2<sup>47</sup> B</li><li><code>p</code> and <code>end</code> point into or just past a 9,000 B jumbo-frame receive buffer</li><li><code>len</code> is a 64-bit field from the packet and can hold any value from 0 to 2<sup>64</sup> − 1</li><li>GCC 15 at <code>-O2</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>What GCC emits.</strong><pre><code>fits:
    xor   eax, eax
    test  rdx, rdx          <span class="cm"># len, read as signed</span>
    js    .L27              <span class="cm"># "negative": return 0</span>
    add   rdi, rdx
    cmp   rsi, rdi
    setnb al                <span class="cm"># end &gt;= p + len</span>
.L27:
    ret</code></pre>The wraparound check became "<code>len</code> has its top bit set", that is, <code>len</code> ≥ 2<sup>63</sup>.</li>
<li><strong>Why that is allowed.</strong> Pointer arithmetic is only defined while the result stays inside the same array or one past its end, so the compiler may assume <code>p + len</code> never wraps around the address space. Under that assumption, <code>p + len &lt; p</code> can only be true if the offset is negative, and a <code>size_t</code> added to a pointer is treated as the signed offset <code>(ptrdiff_t)len</code>. So the test is rewritten as <code>(ptrdiff_t)len &lt; 0</code>, which says nothing about wrapping.</li>
<li><strong>Can it be fooled here?</strong> Any <code>len</code> of 2<sup>63</sup> or more is rejected by the sign test. Any smaller <code>len</code> passes to the <code>add</code>, which is a plain 64-bit add in hardware, and with <code>p</code> below 2<sup>47</sup> the sum cannot wrap.<div class="math chain"><span>\\(\\displaystyle p + \\text{len} \\lt 2^{47}\\ \\text{B} + 2^{63}\\ \\text{B} \\)</span><span>\\(\\displaystyle \\lt 2^{64}\\ \\text{B} \\)</span></div>So the final compare sees the true sum, and a field past <code>end</code> gives 0. On this platform, with this compiler, <strong>no <code>len</code> gets through</strong>, but only by luck: the protection now comes from the address-space layout and from GCC's choice of rewrite, not from the source's logic.</li>
<li><strong>Why it is still a bug.</strong> For any <code>len</code> past <code>end − p</code>, merely computing <code>p + len</code> is undefined, so both tests are reasoning about a value the program isn't allowed to form. A compiler that inlines <code>fits</code> where it knows <code>end</code> is the end of the 9,000 B buffer may conclude that every defined <code>p + len</code> is at most <code>end</code> and fold the second test to 1 as well.</li>
<li><strong>Fix.</strong> Compare lengths, never form the pointer: <code>return len &lt;= (size_t)(end - p);</code>. <code>end - p</code> is defined because both point into the same buffer, the comparison is between two plain integers, and it compiles to one <code>sub</code> and one <code>cmp</code>.</li>
</ol>`
      }
    ]
  }
},

{
  id: "c-arrays",
  region: "clang",
  title: "Arrays and Address Arithmetic",
  sections: [
    { id: "layout", label: "One Contiguous Block" },
    { id: "ptr", label: "Pointer Arithmetic and Its Types" },
    { id: "nested", label: "Nested Arrays in Row-Major Order" },
    { id: "ptrs", label: "Two-Dimensional Arrays Versus Arrays of Pointers" },
    { id: "fixed", label: "Fixed Dimensions: Indexing Becomes Pointer Stepping" },
    { id: "vla", label: "Variable Dimensions: A Multiply per Row" },
    { id: "bounds", label: "No Bounds Checks" }
  ],
  body: `
<p>A C array is the simplest aggregate there is: a run of equal-size elements and a name for where it starts. Every index and every pointer step compiles to an address computation, and an optimizing compiler rewrites those computations so freely that the assembly often looks nothing like the loop that produced it. This page follows that mapping on x86-64. All assembly is GCC 15 output at <code>-O2</code> in Intel syntax (<code>gcc -O2 -S -masm=intel</code>) unless it says otherwise. How the index's integer type changes the arithmetic is covered separately in <a href="#/c-index">size_t, Index Types, and Loop Codegen</a>.</p>

<h3 id="sec-layout">One Contiguous Block</h3>
<p>A declaration <code>T A[N]</code> does two things. It reserves one contiguous block of N × L bytes, where L is <code>sizeof(T)</code>, and it makes <code>A</code> name the block's start address, written x<sub>A</sub> below. Element <code>i</code> sits at x<sub>A</sub> + L × i, for <code>i</code> from 0 to N − 1. Nothing else is stored: no length, no header, and no bounds. Some arrays from a cache model:</p>
<div class="tbl"><table>
<tr><th>Declaration</th><th>Element Size</th><th>Total Size</th><th>Address of Element i</th></tr>
<tr><td><code>uint8_t lru[64]</code></td><td>1 B</td><td>64 B</td><td>x + i</td></tr>
<tr><td><code>uint16_t tag[512]</code></td><td>2 B</td><td>1,024 B</td><td>x + 2i</td></tr>
<tr><td><code>float lat[48]</code></td><td>4 B</td><td>192 B</td><td>x + 4i</td></tr>
<tr><td><code>struct line *way[16]</code></td><td>8 B (a pointer)</td><td>128 B</td><td>x + 8i</td></tr>
<tr><td><code>struct { uint64_t tag; uint32_t age; } e[16]</code></td><td>16 B (4 B of tail padding)</td><td>256 B</td><td>x + 16i</td></tr>
</table></div>
<p>x86-64 addressing modes compute base + index × scale + displacement inside the load or store itself, and the allowed scales, 1, 2, 4, and 8, are exactly the sizes of the integer types up to 8 B, pointers, <code>float</code>, and <code>double</code> (not the 16 B <code>long double</code>). So <code>a[i]</code> on an array of any of these types is a single instruction, as in <a href="#/c-hood/pointers">Pointers and Arrays as Addresses</a>. An element of another size costs one or two extra instructions to scale the index first:</p>
<ul>
<li><strong>A power of two above 8 B</strong>, such as the 16 B struct above, needs a <code>sal</code> by 4 first and then scale 1 in the load, because no addressing mode scales past 8.</li>
<li><strong>A small multiple of a scale</strong>, such as 12 B: <code>lea rax, [rsi+rsi*2]</code> computes 3i, and the load scales that by 4. Nested arrays below use exactly this.</li>
<li><strong>Anything else</strong> gets an <code>imul</code> by the element size.</li>
</ul>
<p>AArch64 has the same idea with a tighter rule: <code>ldr x0, [x1, x2, lsl #3]</code> may shift the index by 0 or by the log<sub>2</sub> of the access size and nothing in between, because the encoding has a single bit for the shift, so an 8 B load can scale by 1 or 8 but never by 2 or 4.</p>

<h3 id="sec-ptr">Pointer Arithmetic and Its Types</h3>
<p>C scales pointer arithmetic by the pointed-to type. If <code>p</code> has type <code>T *</code> and value x<sub>p</sub>, then <code>p + i</code> has value x<sub>p</sub> + L × i. <code>&amp;</code> takes an object's address, <code>*</code> reads or writes through one, and <code>A[i]</code> is defined as <code>*(A + i)</code>, so subscripts work the same on arrays and on pointers. Here <code>int *E</code> is in <code>rdi</code> and <code>long i</code> in <code>rsi</code>, with each expression compiled as the return value of its own function:</p>
<div class="tbl"><table>
<tr><th>Expression</th><th>Type</th><th>Value</th><th>GCC Output</th></tr>
<tr><td><code>E</code></td><td><code>int *</code></td><td>x<sub>E</sub></td><td><code>mov rax, rdi</code></td></tr>
<tr><td><code>E[0]</code></td><td><code>int</code></td><td>M[x<sub>E</sub>]</td><td><code>mov eax, DWORD PTR [rdi]</code></td></tr>
<tr><td><code>E[i]</code></td><td><code>int</code></td><td>M[x<sub>E</sub> + 4i]</td><td><code>mov eax, DWORD PTR [rdi+rsi*4]</code></td></tr>
<tr><td><code>&amp;E[2]</code></td><td><code>int *</code></td><td>x<sub>E</sub> + 8</td><td><code>lea rax, [rdi+8]</code></td></tr>
<tr><td><code>E + i - 1</code></td><td><code>int *</code></td><td>x<sub>E</sub> + 4i − 4</td><td><code>lea rax, [rdi+rsi*4-4]</code></td></tr>
<tr><td><code>*(E + i - 3)</code></td><td><code>int</code></td><td>M[x<sub>E</sub> + 4i − 12]</td><td><code>mov eax, DWORD PTR [rdi+rsi*4-12]</code></td></tr>
<tr><td><code>&amp;E[i] - E</code></td><td><code>ptrdiff_t</code> (<code>long</code>)</td><td>i</td><td><code>lea rax, [rsi*4]</code>, then <code>sar rax, 2</code></td></tr>
</table></div>
<ul>
<li><strong>The type picks the operand size.</strong> Expressions of type <code>int</code> are 4 B loads into <code>eax</code>. Expressions of pointer type are 8 B values in <code>rax</code>.</li>
<li><strong><code>lea</code> is address arithmetic without the memory access.</strong> It runs the addressing-mode adder and keeps the address, so every pointer-valued row is one <code>lea</code>, and the same displacement folding (−4, −12) shows up in the loads.</li>
<li><strong>Subtracting two pointers gives an element count</strong>, not a byte count: the byte difference divided by L, of type <code>ptrdiff_t</code>. GCC forms the byte difference 4i and shifts it back down rather than folding the pair away. The result is i either way.</li>
<li><strong>Subtraction and comparison are only defined within one array</strong> (plus the address one past its end), because the standard doesn't assume one flat address space (it was written for segmented machines too), so separate objects have no defined placement relative to each other and their distance means nothing. See <a href="#/c-hood/pointers">Pointers and Arrays as Addresses</a>.</li>
</ul>

<h3 id="sec-nested">Nested Arrays in Row-Major Order</h3>
<p>C has no separate two-dimensional array type. <code>int occ[4][3]</code> is an array of 4 elements, each of which is an array of 3 <code>int</code>s, exactly as if written <code>typedef int row_t[3]; row_t occ[4];</code>. Each row is 12 B, the whole array is 48 B, and because the outer array's elements are rows, row 0 comes first, then row 1, and so on. That is <strong>row-major order</strong>:</p>
<div class="tbl"><svg viewBox="0 0 680 128" role="img" aria-label="The 12 elements of int occ[4][3] in memory, left to right: occ[0][0], occ[0][1], occ[0][2] (row 0, byte offsets 0 to 8), then row 1 at offsets 12 to 20, row 2 at 24 to 32, and row 3 at 36 to 44. Each row is 12 bytes." style="max-width:680px">
<g style="stroke:var(--trace);stroke-width:1.2">
<rect x="20" y="44" width="52" height="34" style="fill:var(--trace-soft)"/><rect x="72" y="44" width="52" height="34" style="fill:var(--trace-soft)"/><rect x="124" y="44" width="52" height="34" style="fill:var(--trace-soft)"/>
<rect x="176" y="44" width="52" height="34" style="fill:var(--surface)"/><rect x="228" y="44" width="52" height="34" style="fill:var(--surface)"/><rect x="280" y="44" width="52" height="34" style="fill:var(--surface)"/>
<rect x="332" y="44" width="52" height="34" style="fill:var(--trace-soft)"/><rect x="384" y="44" width="52" height="34" style="fill:var(--trace-soft)"/><rect x="436" y="44" width="52" height="34" style="fill:var(--trace-soft)"/>
<rect x="488" y="44" width="52" height="34" style="fill:var(--surface)"/><rect x="540" y="44" width="52" height="34" style="fill:var(--surface)"/><rect x="592" y="44" width="52" height="34" style="fill:var(--surface)"/>
</g>
<g style="fill:none;stroke:var(--muted);stroke-width:1.2">
<path d="M22,34 v-6 h152 v6"/><path d="M178,34 v-6 h152 v6"/><path d="M334,34 v-6 h152 v6"/><path d="M490,34 v-6 h152 v6"/>
</g>
<g style="fill:var(--ink);font-size:12px;text-anchor:middle">
<text x="98" y="20">row 0: occ[0]</text><text x="254" y="20">row 1: occ[1]</text><text x="410" y="20">row 2: occ[2]</text><text x="566" y="20">row 3: occ[3]</text>
</g>
<g style="fill:var(--ink);font-family:var(--mono);font-size:12px;text-anchor:middle">
<text x="46" y="66">[0][0]</text><text x="98" y="66">[0][1]</text><text x="150" y="66">[0][2]</text>
<text x="202" y="66">[1][0]</text><text x="254" y="66">[1][1]</text><text x="306" y="66">[1][2]</text>
<text x="358" y="66">[2][0]</text><text x="410" y="66">[2][1]</text><text x="462" y="66">[2][2]</text>
<text x="514" y="66">[3][0]</text><text x="566" y="66">[3][1]</text><text x="618" y="66">[3][2]</text>
</g>
<g style="fill:var(--muted);font-family:var(--mono);font-size:11px;text-anchor:middle">
<text x="46" y="96">+0</text><text x="98" y="96">+4</text><text x="150" y="96">+8</text>
<text x="202" y="96">+12</text><text x="254" y="96">+16</text><text x="306" y="96">+20</text>
<text x="358" y="96">+24</text><text x="410" y="96">+28</text><text x="462" y="96">+32</text>
<text x="514" y="96">+36</text><text x="566" y="96">+40</text><text x="618" y="96">+44</text>
</g>
<text x="20" y="120" style="fill:var(--muted);font-size:11px">byte offset from occ, increasing to the right</text>
</svg></div>
<p>In general, for <code>T D[R][C]</code> with element size L, element <code>D[i][j]</code> sits at x<sub>D</sub> + L × (C × i + j): skip i whole rows of C elements, then j elements into the row. GCC computes it for <code>occ</code> with two <code>lea</code>s and a scaled load, and no multiply:</p>
<pre><code>int get(int A[][3], long i, long j) { return A[i][j]; }
        lea     rax, [rsi+rsi*2]          ; 3i
        lea     rax, [rdi+rax*4]          ; x_A + 12i, the start of row i
        mov     eax, DWORD PTR [rax+rdx*4] ; M[x_A + 12i + 4j]</code></pre>
<ul>
<li><strong>The row count never appears.</strong> R is needed to size the array but never to address it, which is why a parameter may leave the first dimension empty (<code>int A[][3]</code>) and must spell out every other one.</li>
<li><strong>The row length is baked into the code.</strong> The 3 lives in the <code>lea</code>s, so changing C means recompiling every function that indexes the array.</li>
<li><strong>The inner index should be the last one.</strong> Stepping <code>j</code> moves L bytes, and stepping <code>i</code> moves C × L bytes. A loop that walks a column of a large matrix touches a new cache line on every access (see <a href="#/cache-patterns/strided">Strided Access</a>).</li>
</ul>

<h3 id="sec-ptrs">Two-Dimensional Arrays Versus Arrays of Pointers</h3>
<p>The same <code>m[i][j]</code> syntax on an <code>int **m</code> means something else: <code>m[i]</code> is a pointer loaded from memory, and <code>[j]</code> indexes whatever it points at.</p>
<pre><code>int get(int **m, long i, long j) { return m[i][j]; }
        mov     rax, QWORD PTR [rdi+rsi*8] ; load the row pointer m[i]
        mov     eax, DWORD PTR [rax+rdx*4] ; then the element, through it</code></pre>
<ul>
<li><strong>Two dependent loads instead of arithmetic.</strong> The second load's address comes out of the first, so the latencies add. On an L1D hit that is 2 × 5 cycles on Golden Cove, against 5 cycles plus two 1-cycle <code>lea</code>s for the real 2D array, and a miss on the row pointer stalls the element load behind it.</li>
<li><strong>Rows sit wherever <code>malloc</code> put them</strong>, so the end of one row says nothing about where the next starts, and no prefetcher can stride across rows.</li>
<li><strong>The upside is ragged rows</strong>: each row can have its own length, and rows can be swapped by swapping pointers.</li>
</ul>
<p>For a matrix whose size is known only at run time, a pointer to a variable-length row gives one allocation and the real 2D indexing: <code>int (*m)[n] = malloc(sizeof(int[rows][n]));</code> then <code>m[i][j]</code>.</p>

<h3 id="sec-fixed">Fixed Dimensions: Indexing Becomes Pointer Stepping</h3>
<p>Inside loops, the compiler rarely evaluates the row-major formula at all. Take element (i, k) of a product of two 16 × 16 <code>int</code> matrices, the inner product of row i of A with column k of B:</p>
<pre><code>#define N 16
typedef int fix_matrix[N][N];

int fix_prod_ele(fix_matrix A, fix_matrix B, long i, long k) {
    int result = 0;
    for (long j = 0; j &lt; N; j++)
        result += A[i][j] * B[j][k];
    return result;
}</code></pre>
<pre><code>        lea     rax, [rsi+rcx*4]          ; Bptr = x_B + 4k = &amp;B[0][k]
        sal     rdx, 6                    ; 64i
        xor     ecx, ecx                  ; result = 0
        add     rdi, rdx                  ; Aptr = x_A + 64i = &amp;A[i][0]
        lea     rsi, [rax+1024]           ; Bend = Bptr + 1024 = &amp;B[N][k]
.L7:
        mov     edx, DWORD PTR [rdi]      ; *Aptr
        imul    edx, DWORD PTR [rax]      ; times *Bptr
        add     rax, 64                   ; Bptr += N, one row down
        add     rdi, 4                    ; Aptr++, one column right
        add     ecx, edx                  ; result += product
        cmp     rax, rsi
        jne     .L7</code></pre>
<p>Recast into C, the compiler wrote this:</p>
<pre><code>int *Aptr = &amp;A[i][0];      /* walks along row i of A */
int *Bptr = &amp;B[0][k];      /* walks down column k of B */
int *Bend = &amp;B[N][k];      /* where Bptr stops */
int result = 0;
do {
    result += *Aptr * *Bptr;
    Aptr++;
    Bptr += N;
} while (Bptr != Bend);</code></pre>
<ul>
<li><strong>The index <code>j</code> is gone.</strong> Each array reference became a pointer that advances by a constant: 4 B along a row, 64 B (N × 4 B) down a column. This is strength reduction, and the multiply in L × (C × i + j) survives only once, as the <code>sal rdx, 6</code> before the loop.</li>
<li><strong>The loop test compares pointers.</strong> Bend is Bptr plus 16 rows of 64 B, so <code>cmp rax, rsi</code> replaces <code>j &lt; 16</code> and no counter is kept.</li>
<li><strong>No entry test.</strong> N is the constant 16, so the compiler knows the body runs at least once and emits a <code>do</code>-<code>while</code>.</li>
<li><strong>Column access costs a line per element.</strong> The 64 B stride down B is exactly one cache line, so the 16 iterations touch 16 lines of B and one line of A (two if row i of A doesn't start on a 64 B boundary, since nothing here aligns it).</li>
</ul>
<p>The same rewrite applies to any fixed stride. Setting the diagonal, <code>for (long i = 0; i &lt; N; i++) A[i][i] = val;</code>, steps (N + 1) × 4 B = 68 B per element and stops at 16 × 68 B = 1,088 B. GCC also unrolls it by 2:</p>
<pre><code>        lea     rax, [rdi+1088]           ; end = &amp;A[N][N]
.L10:
        mov     DWORD PTR [rdi], esi      ; A[i][i] = val
        add     rdi, 136                  ; two diagonal steps of 68 B
        mov     DWORD PTR [rdi-68], esi   ; A[i+1][i+1] = val
        cmp     rdi, rax
        jne     .L10</code></pre>

<h3 id="sec-vla">Variable Dimensions: A Multiply per Row</h3>
<p>C99 added variable-length arrays, whose dimensions are evaluated at run time. As a parameter, the size must come first so the declaration can use it:</p>
<pre><code>int var_ele(long n, int A[n][n], long i, long j) { return A[i][j]; }
        imul    rdi, rdx                  ; n·i
        sal     rcx, 2                    ; 4j
        lea     rax, [rcx+rdi*4]          ; 4(n·i + j)
        mov     eax, DWORD PTR [rsi+rax]  ; M[x_A + 4(n·i + j)]</code></pre>
<p>The formula is the same as for fixed dimensions, but the row length is now a register, so the compiler can't decompose it into <code>lea</code>s and needs a real <code>imul</code>, with 3 cycles of latency on current Intel and AMD cores against 1 to 2 cycles for each <code>lea</code> (the simple two-operand forms take 1 cycle, and some scaled or three-operand forms take 2). In a loop, that multiply moves out of the loop:</p>
<pre><code>int var_prod_ele(long n, int A[n][n], int B[n][n], long i, long k) {
    int result = 0;
    for (long j = 0; j &lt; n; j++)
        result += A[i][j] * B[j][k];
    return result;
}</code></pre>
<pre><code>        test    rdi, rdi
        jle     .L17                      ; n ≤ 0: return 0
        imul    rcx, rdi                  ; n·i, once
        lea     r9, [rdi*4]               ; 4n, the column stride in bytes
        xor     eax, eax                  ; j = 0
        lea     r10, [rsi+rcx*4]          ; Arow = &amp;A[i][0]
        lea     rcx, [rdx+r8*4]           ; Bptr = &amp;B[0][k]
        xor     esi, esi                  ; result = 0
.L16:
        mov     edx, DWORD PTR [r10+rax*4] ; Arow[j]
        imul    edx, DWORD PTR [rcx]      ; times *Bptr
        add     rax, 1                    ; j++
        add     rcx, r9                   ; Bptr += n
        add     esi, edx
        cmp     rdi, rax                  ; j against n
        jne     .L16</code></pre>
<ul>
<li><strong>Two forms of n.</strong> The loop keeps n for the trip count and 4n for the byte stride. In C, <code>Bptr += n</code> hides the scaling, so the second value doesn't show in the source.</li>
<li><strong>A different style, not a different cost.</strong> GCC kept the counter <code>j</code> and indexes <code>Arow[j]</code> here, where the fixed case used pointer comparison. Both loops issue the same 7 instructions per multiply-add, and the extra multiply is paid once per call.</li>
<li><strong>An entry test appears</strong>, because n could be zero or negative.</li>
<li><strong>Standard status.</strong> C11 made VLAs optional, and C23 makes variably modified types (VLA parameters and pointers to VLAs, as above) mandatory again while a VLA object on the stack stays optional. MSVC supports neither.</li>
</ul>

<h3 id="sec-bounds">No Bounds Checks</h3>
<p>None of the code on this page compares an index with the array's length, because the array carries no length to compare with. An out-of-range index just computes an address in whatever lies next to the array: another global, another row of the same matrix, or, for a local array, the saved registers and return address in the stack frame. That last case is the classic buffer overflow, covered in <a href="#/c-frames/overflow">Buffer Overflows</a> on the call stack page. The checks exist only as tools:</p>
<ul>
<li><strong><code>-fsanitize=address</code></strong> surrounds objects with poisoned red zones and checks every access against a shadow byte map before it happens, which costs roughly a 2× slowdown because every load and store gains a shadow load and a compare. It catches overruns of heap and stack objects whose size the compiler never sees, because the red zones are laid down at allocation time.</li>
<li><strong><code>-fsanitize=bounds</code></strong> (part of UBSan) checks indices into arrays whose size the compiler can see, such as a global or a local of fixed size. It is cheaper than ASan because it adds one compare per index, but it can't check an access through a bare pointer, which carries no size.</li>
<li><strong><code>-D_FORTIFY_SOURCE=2</code></strong> makes <code>memcpy</code>, <code>strcpy</code>, <code>sprintf</code>, and friends check the destination size when the compiler knows it (through <code>__builtin_object_size</code>), at almost no cost, so it is safe to leave on in release builds. It needs optimization enabled, because the object size is only known after inlining and constant propagation.</li>
</ul>

<p class="refs">References: Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd edition, section 3.8 (array allocation and access) · ISO/IEC 9899:2024 (C23), sections 6.5.3.2 (array subscripting), 6.5.7 (additive operators), and 6.7.7.3 (array declarators) · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Vol. 1, section 3.7.5 (specifying an offset) · Agner Fog, <em>Instruction Tables</em> · GCC 15.2 output at <code>-O2</code></p>
`,
  practice: {
    guided: [
      {
        q: `<p>A cache simulator keeps the tags of a 2 MiB, 16-way L2 with 64 B lines in a global 2D array. How big is the array, at what address is the tag for set 1500, way 9, and how does GCC compute that address?</p><p>Given:</p><ul><li>Declaration: <code>uint64_t tags[2048][16];</code> (2048 sets, 16 ways, one 8 B tag per way)</li><li>The array starts at address <code>0x4c5040</code></li><li>Function: <code>uint64_t get_tag(long s, long w) { return tags[s][w]; }</code>, with <code>s</code> in <code>rdi</code> and <code>w</code> in <code>rsi</code></li><li>GCC 15 at <code>-O2</code> compiles it to:<pre><code>        sal     rdi, 4
        lea     rax, tags[rip]
        add     rdi, rsi
        mov     rax, QWORD PTR [rax+rdi*8]</code></pre></li></ul>`,
        a: `<ol class="steps"><li><strong>Row size.</strong> A row holds one set's 16 tags.<div class="math chain"><span>\\(\\displaystyle R = 16\\ \\text{tags} \\times \\frac{8\\ \\text{B}}{1\\ \\text{tag}} \\)</span><span>\\(\\displaystyle = 128\\ \\text{B} \\)</span></div></li><li><strong>Array size.</strong> 2048 rows of that size, one after another.<div class="math chain"><span>\\(\\displaystyle S = 2048\\ \\text{sets} \\times \\frac{128\\ \\text{B}}{1\\ \\text{set}} \\)</span><span>\\(\\displaystyle = 262{,}144\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{256}\\ \\textbf{KiB} \\)</span></div></li><li><strong>Offset of tags[1500][9].</strong> Row-major order skips 1500 whole rows of 16 tags, then 9 tags into the row, and every tag is 8 B.<div class="math chain"><span>\\(\\displaystyle o = \\frac{8\\ \\text{B}}{1\\ \\text{tag}} \\times \\left(1500\\ \\text{sets} \\times \\frac{16\\ \\text{tags}}{1\\ \\text{set}} + 9\\ \\text{tags}\\right) \\)</span><span>\\(\\displaystyle = \\frac{8\\ \\text{B}}{1\\ \\text{tag}} \\times 24{,}009\\ \\text{tags} \\)</span><span>\\(\\displaystyle = 192{,}072\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\texttt{0x2ee48}\\ \\text{B} \\)</span></div></li><li><strong>Address.</strong> Add the offset to the start.<div class="math chain"><span>\\(\\displaystyle a = \\texttt{0x4c5040} + \\texttt{0x2ee48} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x4f3e88}} \\)</span></div></li><li><strong>How GCC computes it.</strong> It uses the element-count form of the formula, 16s + w, and lets the load scale that by 8 B. <code>sal rdi, 4</code> makes 16s, <code>add rdi, rsi</code> adds w, and <code>[rax+rdi*8]</code> multiplies by the tag size while adding the base. The 128 B row size never appears as a constant: it is the product of the shift (16) and the scale (8), so there is no multiply instruction at all.</li></ol>`
      },
      {
        q: `<p>A branch predictor model keeps 16-bit counters in an array and passes a pointer to it around. For each expression below, give its type, a formula for its value, and the instruction GCC uses for it.</p><p>Given:</p><ul><li><code>uint16_t *P</code> holds address x<sub>P</sub> and is in <code>rdi</code></li><li><code>long i</code> is in <code>rsi</code></li><li>Each expression is the return value of its own function, so the result goes in <code>rax</code> (or <code>eax</code> for a 2 B value, zero-extended)</li><li>Expressions:<ul><li><code>&amp;P[i + 3]</code></li><li><code>P[2 * i + 1]</code></li><li><code>(P + i) - (P + 2)</code></li></ul></li></ul>`,
        a: `<ol class="steps"><li><strong>&amp;P[i + 3].</strong> Taking the address of an element gives a pointer, <code>uint16_t *</code>. It is i + 3 elements past x<sub>P</sub>, at 2 B per element.<div class="math chain"><span>\\(\\displaystyle v_1 = x_P + \\frac{2\\ \\text{B}}{1\\ \\text{element}} \\times (i + 3)\\ \\text{elements} \\)</span><span>\\(\\displaystyle = x_P + 2i + 6\\ \\text{B} \\)</span></div>A pointer result needs no memory access, so it is one <code>lea rax, [rdi+rsi*2+6]</code>: scale 2 for the element size, displacement 6 for the constant.</li><li><strong>P[2 * i + 1].</strong> A subscript reads an element, so the type is <code>uint16_t</code>. Its address is 2i + 1 elements in.<div class="math chain"><span>\\(\\displaystyle a_2 = x_P + \\frac{2\\ \\text{B}}{1\\ \\text{element}} \\times (2i + 1)\\ \\text{elements} \\)</span><span>\\(\\displaystyle = x_P + 4i + 2\\ \\text{B} \\)</span></div>The value is M[x<sub>P</sub> + 4i + 2]. The 2 in 2i folds into the scale, which becomes 4, so the load is <code>movzx eax, WORD PTR [rdi+rsi*4+2]</code>. It reads 2 B and zero-extends them, because <code>uint16_t</code> is unsigned.</li><li><strong>(P + i) − (P + 2).</strong> Subtracting two pointers into one array gives an element count of type <code>ptrdiff_t</code> (<code>long</code> on x86-64), the byte difference divided by the element size.<div class="math chain"><span>\\(\\displaystyle \\Delta = (x_P + 2i\\ \\text{B}) - (x_P + 4\\ \\text{B}) \\)</span><span>\\(\\displaystyle = (2i - 4)\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle v_3 = (2i - 4)\\ \\text{B} \\times \\frac{1\\ \\text{element}}{2\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{i - 2}\\ \\textbf{elements} \\)</span></div>GCC computes it in that order: <code>lea rax, [rsi+rsi-4]</code> makes the byte difference 2i − 4, and <code>sar rax</code> divides by 2. The base x<sub>P</sub> cancels, so <code>rdi</code> is never read.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>You are reading GCC output for a scheduler model without its header. Two global arrays are declared with the same two constants in opposite orders. What are the two dimensions?</p><p>Given:</p><ul><li>Source:<pre><code>uint64_t busy[R][C];
uint64_t seen[C][R];
uint64_t pair_sum(long i, long j) { return busy[i][j] + seen[j][i]; }</code></pre></li><li><code>i</code> is in <code>rdi</code> and <code>j</code> in <code>rsi</code></li><li>GCC 15 at <code>-O2</code>:<pre><code>        lea     rax, [rdi+rdi*2]
        lea     rdx, [rdi+rsi*8]
        lea     rcx, [rsi+rax*4]
        lea     rax, seen[rip]
        mov     rax, QWORD PTR [rax+rdx*8]
        lea     rdx, busy[rip]
        add     rax, QWORD PTR [rdx+rcx*8]</code></pre></li><li><code>uint64_t</code> elements are 8 B</li></ul>`,
        a: `<ol class="steps"><li><strong>What each access must compute.</strong> With 8 B elements, row-major order puts <code>busy[i][j]</code> at x<sub>busy</sub> + 8(C·i + j) and <code>seen[j][i]</code> at x<sub>seen</sub> + 8(R·j + i). Both loads use scale 8, so each index register holds the element count in parentheses.</li><li><strong>The busy load.</strong> It uses <code>rcx</code>. Trace it back: <code>rax</code> = i + 2i, and <code>rcx</code> = j + 4·<code>rax</code>.<div class="math chain"><span>\\(\\displaystyle \\texttt{rcx} = j + 4 \\times 3i \\)</span><span>\\(\\displaystyle = 12i + j \\)</span></div>Matching C·i + j gives <strong>C = 12</strong>.</li><li><strong>The seen load.</strong> It uses <code>rdx</code> = i + 8j. Matching R·j + i gives <strong>R = 8</strong>.</li><li><strong>Check.</strong> Each array then holds 96 elements.<div class="math chain"><span>\\(\\displaystyle S = 8\\ \\text{rows} \\times \\frac{12\\ \\text{elements}}{1\\ \\text{row}} \\times \\frac{8\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 768\\ \\text{B} \\)</span></div>That matches the <code>.zero 768</code> GCC emits for each array in <code>.bss</code>. A model of 8 cores by 12 issue ports (Golden Cove's count) fits.</li><li><strong>Why no multiply.</strong> 12 = 3 × 4 is one <code>lea</code> for 3 and a scale of 4, and 8 is a scale by itself. A row length of 13 would have needed an <code>imul</code> or a longer <code>lea</code> chain.</li></ol>`
      },
      {
        q: `<p>A square matrix in a model has an unknown element type and size, and the only code you have is GCC's loop that fills its diagonal. What are the dimension M and the element size, and why are there two stores per iteration?</p><p>Given:</p><ul><li>Source: <code>void set_diag(T A[M][M], T v) { for (long i = 0; i &lt; M; i++) A[i][i] = v; }</code>, where <code>T</code> is an integer type and M a constant</li><li><code>A</code> is in <code>rdi</code> and <code>v</code> in <code>rsi</code></li><li>GCC 15 at <code>-O2</code>:<pre><code>        lea     rax, [rdi+33280]
.L4:
        mov     QWORD PTR [rdi], rsi
        add     rdi, 1040
        mov     QWORD PTR [rdi-520], rsi
        cmp     rdi, rax
        jne     .L4</code></pre></li></ul>`,
        a: `<ol class="steps"><li><strong>Address of a diagonal element.</strong> With element size L, row-major order puts <code>A[i][i]</code> at x<sub>A</sub> + L(M·i + i) = x<sub>A</sub> + L(M + 1)·i. Consecutive diagonal elements are a constant L(M + 1) bytes apart.</li><li><strong>The stride.</strong> The loop advances 1040 B per iteration and stores at the new address minus 520 B as well as at the old one, so it writes two diagonal elements 520 B apart per iteration. The stride is L(M + 1) = 520 B.</li><li><strong>The end.</strong> The loop stops when the pointer reaches x<sub>A</sub> + 33,280 B, which is M strides past the start (the address of the element after the last).<div class="math chain"><span>\\(\\displaystyle M = 33{,}280\\ \\text{B} \\times \\frac{1\\ \\text{element}}{520\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{64}\\ \\textbf{elements} \\)</span></div></li><li><strong>Element size.</strong> Solve the stride for L.<div class="math chain"><span>\\(\\displaystyle L = \\frac{520\\ \\text{B}}{(64 + 1)\\ \\text{elements}} \\)</span><span>\\(\\displaystyle = \\mathbf{8}\\ \\textbf{B} \\)</span></div>The <code>QWORD PTR</code> stores agree: <code>T</code> is a 64-bit integer, so the source was <code>uint64_t A[64][64]</code> or the signed version.</li><li><strong>Two stores per iteration.</strong> GCC unrolled the loop by 2. M = 64 is even, so the 32 iterations cover the diagonal exactly and no leftover iteration is needed. The pointer advances once per pair, and the second store reaches back 520 B with a negative displacement instead of using a second pointer.</li></ol>`
      },
      {
        q: `<p>A model accumulates per-column statistics from a 2D array of doubles by walking down column 0 and then down column 1. How many L1D misses do the two walks take, and how many after padding each row?</p><p>Given:</p><ul><li>Array: <code>double stats[512][512]</code>, 8 B per element, starting on a 4 KiB boundary</li><li>Walk: <code>for r in 0..511: read stats[r][0]</code>, then the same for column 1</li><li>L1D: Golden Cove, 48 KiB, 12-way set associative, 64 B lines, LRU replacement</li><li>No prefetching and no other memory traffic</li><li>The set index comes from address bits inside the 4 KiB page offset, so virtual and physical addresses give the same set</li><li>Padded version: <code>double stats[512][520]</code>, using only the first 512 columns</li></ul>`,
        a: `<ol class="steps"><li><strong>Number of sets.</strong><div class="math chain"><span>\\(\\displaystyle S = 49{,}152\\ \\text{B} \\times \\frac{1\\ \\text{line}}{64\\ \\text{B}} \\times \\frac{1\\ \\text{set}}{12\\ \\text{lines}} \\)</span><span>\\(\\displaystyle = 64\\ \\text{sets} \\)</span></div>The set index is the line number modulo 64, so addresses 64 lines (4096 B) apart share a set.</li><li><strong>Stride down a column.</strong> Row-major order puts consecutive rows one full row apart.<div class="math chain"><span>\\(\\displaystyle d = 512\\ \\text{elements} \\times \\frac{8\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 4096\\ \\text{B} \\)</span><span>\\(\\displaystyle = 64\\ \\text{lines} \\)</span></div>Every element of the column maps to the same set, so the walk competes for only 12 ways.</li><li><strong>Column 0.</strong> All 512 lines are new: 512 compulsory misses. When it ends, the set holds the lines of rows 500 to 511.</li><li><strong>Column 1.</strong> <code>stats[r][1]</code> shares a line with <code>stats[r][0]</code>, but row 0's line is long gone. The walk restarts at row 0, and each miss evicts the least recently used line, which is the oldest of rows 500 to 511. By the time the walk reaches row 500, its line has been evicted too. All 512 accesses miss.<div class="math chain"><span>\\(\\displaystyle m = 512\\ \\text{misses} + 512\\ \\text{misses} \\)</span><span>\\(\\displaystyle = \\mathbf{1024}\\ \\textbf{misses} \\)</span></div></li><li><strong>Padded rows.</strong> With 520 columns, a row is 65 lines.<div class="math chain"><span>\\(\\displaystyle d' = 520\\ \\text{elements} \\times \\frac{8\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 4160\\ \\text{B} \\)</span><span>\\(\\displaystyle = 65\\ \\text{lines} \\)</span></div>Row r's line is 65r lines from the start, and 65r mod 64 = r mod 64, so consecutive rows land in consecutive sets.</li><li><strong>Lines per set.</strong> The 512 rows spread evenly.<div class="math chain"><span>\\(\\displaystyle n = \\frac{512\\ \\text{lines}}{64\\ \\text{sets}} \\)</span><span>\\(\\displaystyle = 8\\ \\text{lines/set} \\)</span></div>8 lines fit in 12 ways, so after column 0's 512 compulsory misses every line is still resident, and column 1 hits every time.<div class="math chain"><span>\\(\\displaystyle m' = 512\\ \\text{misses} + 0\\ \\text{misses} \\)</span><span>\\(\\displaystyle = \\mathbf{512}\\ \\textbf{misses} \\)</span></div></li><li><strong>Takeaway.</strong> The row length enters every column access through C × L, and a power-of-two row length turns a column walk into conflict misses in one set. Padding costs 8 elements × 8 B = 64 B per row, 32 KiB in all, and halves the misses here. Walking rows instead of columns is better still: 8 doubles per line means 1 miss per 8 accesses.</li></ol>`
      }
    ]
  }
},

{
  id: "c-stack",
  region: "clang",
  title: "The Call Stack and Stack Frames",
  sections: [
    { id: "calls", label: "What a Function Call Needs" },
    { id: "stack", label: "The Run-Time Stack" },
    { id: "map", label: "Two Frames on the Stack" },
    { id: "walk", label: "Building the Frames Step by Step" },
    { id: "ret", label: "Passing Control with call and ret" },
    { id: "args", label: "Passing Arguments" },
    { id: "locals", label: "Locals on the Stack" },
    { id: "callee", label: "Callee-Saved Registers" },
    { id: "caller", label: "Caller-Saved Registers and Spill Slots" },
    { id: "recur", label: "Recursion and Stack Depth" }
  ],
  body: `
<p>This page follows how a C function call works on x86-64, from why calls need a stack down to the bytes of two real frames. It follows the System V ABI that Linux and macOS use. The next page, <a href="#/c-frames">Frame Pointers, Overflows and Alignment</a>, covers the frame pointer, what a buffer overflow overwrites, the alignment rule, and the Windows differences.</p>

<h3 id="sec-calls">What a Function Call Needs</h3>
<p>A function packages some code behind an interface: arguments in, an optional return value out. Its point is that it can be called from many places in a program. Suppose <code>P</code> calls <code>Q</code>, and <code>Q</code> runs and returns to <code>P</code>. The machine has to provide three things:</p>
<ul>
<li><strong>Passing control.</strong> On entry, <code>rip</code> (the program counter) must be set to <code>Q</code>'s first instruction. On return, it must be set back to the instruction in <code>P</code> right after the call.</li>
<li><strong>Passing data.</strong> <code>P</code> hands <code>Q</code> its arguments, and <code>Q</code> hands a return value back.</li>
<li><strong>Allocating and freeing memory.</strong> <code>Q</code> may need space for its locals when it starts, and must free that space before it returns.</li>
</ul>
<p>The return is the subtle part of passing control. <code>Q</code>'s code is the same no matter who called it, so its last instruction can't name a fixed place to jump back to. A function like <code>printf</code> is called from thousands of call sites. So the return point has to be recorded at run time, at the moment of the call. The question is where to keep it:</p>
<ul>
<li><strong>Not in one fixed register.</strong> As soon as <code>Q</code> calls another function, that call would overwrite it. Arm and RISC-V do put the return address in a link register (<code>x30</code> and <code>ra</code>), but a function that makes calls must then save it to memory itself.</li>
<li><strong>Not in one fixed memory slot per function.</strong> A recursive call would overwrite the slot while the outer call still needs it. Machines that stored the return address next to the callee's code, such as the PDP-8's <code>JMS</code>, couldn't run recursive functions without extra work.</li>
<li><strong>On a stack.</strong> Calls nest: while <code>Q</code> runs, <code>P</code> is suspended, and <code>Q</code> must return before <code>P</code> can continue. The most recent call is always the first to return, which is last-in, first-out order. So the call pushes the return address and the return pops it, and every pending call, recursive ones included, has its own slot.</li>
</ul>
<p>Once the stack is there, it also holds the rest of the state that must outlive the jump into <code>Q</code>: the caller's values in registers <code>Q</code> will reuse, locals that need an address, and arguments that don't fit in registers. x86-64 keeps all of it in one <strong>stack frame</strong> per active call. The page builds these mechanisms in that order:</p>
<ol>
<li>The run-time stack itself, and a map of two real frames, built step by step.</li>
<li>Passing control with <code>call</code> and <code>ret</code>.</li>
<li>Passing data, the arguments.</li>
<li>Allocating memory: locals on the stack, then the registers a call must preserve.</li>
<li>Recursion, which needs nothing new.</li>
<li>The x86-64 details beyond that: the frame pointer, buffer overflows and the canary that catches them, 16 B alignment, the red zone, and Windows.</li>
</ol>

<h3 id="sec-stack">The Run-Time Stack</h3>
<p>Each active call owns one frame on the stack. A call adds a frame at the top, and its return removes it, in the last-in, first-out order described above.</p>
<ul>
<li><strong><code>rsp</code> is the stack pointer.</strong> It holds the address of the lowest byte in use, the top of the stack. The stack grows toward lower addresses.</li>
<li><strong><code>push src</code></strong> subtracts 8 from <code>rsp</code> and stores 8 B at the new <code>[rsp]</code>. <strong><code>pop dst</code></strong> loads <code>[rsp]</code> and adds 8.</li>
<li><strong>Bulk allocation is one subtraction.</strong> <code>sub rsp, 0x30</code> reserves 48 B of locals in one instruction, and adding to <code>rsp</code> (or reloading it from <code>rbp</code>) frees them. Nothing is cleared either way. In the map below, Q's padding slot at <code>…e008</code> still holds <code>0x40125f</code>, the return address of Q's earlier call to <code>fill</code>.</li>
<li><strong>Frames are only as big as needed.</strong> A leaf function (one that calls nothing) that keeps everything in registers needs no frame at all. Its only stack use is the return address its caller pushed.</li>
<li><strong>Where the stack lives:</strong> the main thread's stack sits near the top of the user address space, and Linux grows it on demand, page fault by page fault, up to <code>ulimit -s</code> (8 MiB by default). Each extra thread gets its own fixed-size stack, which glibc sizes from the same limit by default.</li>
</ul>

<h3 id="sec-map">Two Frames on the Stack</h3>
<p>The example: <code>main</code> calls <code>P(1, 2)</code>, <code>P</code> calls <code>Q</code> with 8 arguments, and <code>Q</code> calls <code>W</code> with 9. <code>Q</code> is marked <code>noinline</code> so that it keeps its own frame.</p>
<pre><code>long W(long, long, long, long, long, long, long, long, long);
void fill(long *);
void get_name(char *, long *);

__attribute__((noinline))
long Q(long a1, long a2, long a3, long a4, long a5, long a6, long a7, long a8) {
    long acc[2];
    fill(acc);
    long r = W(a1, a2, a3, 4, 5, 6, a7, a8, acc[0]);
    return r + acc[1] + a1 + a2;
}

long P(long x, long y) {
    char name[16];
    long n;
    get_name(name, &amp;n);
    long t = x * y + n;
    long r = Q(x, y, n, 4, 5, 6, 7, (long)name);
    return r + t + x;
}</code></pre>
<p>The map shows the stack at the instant <code>Q</code> executes <code>call W</code>. It isn't a sketch. The values were dumped from inside <code>W</code> in a real run (GCC 15.2 on Ubuntu, <code>-O2 -fno-omit-frame-pointer -fstack-protector-strong</code>, address randomization off), and the offsets match GCC's assembly exactly. <strong>Click any slot to jump to the section that explains it.</strong></p>
${stackMapSVG()}
<p>How to read it:</p>
<ul>
<li><strong>Top to bottom is high to low addresses.</strong> The stack grows down, so the newest frame is at the bottom, and <code>rsp</code> points at its lowest used slot.</li>
<li><strong>Each row is one 8 B slot</strong>, with its address on the left and the value it held on the right. Addresses in pink are multiples of 16, and the dashed line under each marks a 16 B boundary.</li>
<li><strong>A frame runs from the caller's return address down.</strong> Following CSAPP, the return address and the stack arguments count as part of the <em>caller's</em> frame, because the caller put them there. Some texts count them with the callee instead, and the bytes are the same either way.</li>
<li><strong>Both frames have the same shape</strong>: saved <code>rbp</code>, callee-saved registers, canary, locals and spill slots, padding, and outgoing arguments. P's frame covers 14 slots (112 B, from <code>…e0c0</code> down to its return address at <code>…e058</code>), and Q's covers 13 so far (104 B, down to argument 7 at <code>…dff0</code>).</li>
</ul>

<h3 id="sec-walk">Building the Frames Step by Step</h3>
<p>Step through the real instructions from <code>main</code>'s <code>call P</code> to <code>Q</code>'s return. Each step shows the bytes it writes (outlined in pink), where <code>rsp</code> and <code>rbp</code> point, and the instruction <code>rip</code> is on. Faded slots are below <code>rsp</code>: free, but still holding whatever was written there last.</p>
<div class="anim" data-anim="call-stack"></div>

<h3 id="sec-ret">Passing Control with call and ret</h3>
<p>The register <code>rip</code> (the instruction pointer, or program counter) holds the address of the next instruction to run. Calling a function only means setting <code>rip</code> to the function's first instruction, but the callee must also learn where to come back to. x86-64 handles that with two instructions:</p>
<ul>
<li><strong><code>call Q</code></strong> pushes the <strong>return address</strong>, the address of the instruction right after the <code>call</code>, then sets <code>rip</code> to <code>Q</code>.</li>
<li><strong><code>ret</code></strong> pops 8 B off the stack into <code>rip</code>. It needs no operand, because by the time the callee has undone its own pushes, the return address its caller pushed is back at <code>[rsp]</code>.</li>
</ul>
<p><code>rip</code> itself is never stored on the stack. The return address is the value <code>rip</code> will have after the <code>ret</code>. P's <code>call Q</code> sits at <code>0x40131f</code> and is 5 B long, so it pushes <code>0x401324</code>, the address of P's next instruction, <code>add rbx, rax</code>.</p>
<div class="tbl"><table>
<tr><th>Instruction</th><th>At</th><th>rsp before</th><th>rsp after</th><th>Pushed or popped</th><th>rip after</th></tr>
<tr><td><code>main: call P</code></td><td><code>0x401223</code></td><td><code>…e0d0</code></td><td><code>…e0c8</code></td><td>Pushes <code>0x401228</code></td><td><code>0x4012c0</code> (P)</td></tr>
<tr><td><code>P: call Q</code></td><td><code>0x40131f</code></td><td><code>…e060</code></td><td><code>…e058</code></td><td>Pushes <code>0x401324</code></td><td><code>0x401230</code> (Q)</td></tr>
<tr><td><code>Q: call W</code></td><td><code>0x401287</code></td><td><code>…dff0</code></td><td><code>…dfe8</code></td><td>Pushes <code>0x40128c</code></td><td><code>0x401156</code> (W)</td></tr>
<tr><td><code>W: ret</code></td><td>end of W</td><td><code>…dfe8</code></td><td><code>…dff0</code></td><td>Pops <code>0x40128c</code></td><td><code>0x40128c</code> (back in Q)</td></tr>
<tr><td><code>Q: ret</code></td><td><code>0x4012ad</code></td><td><code>…e058</code></td><td><code>…e060</code></td><td>Pops <code>0x401324</code></td><td><code>0x401324</code> (back in P)</td></tr>
<tr><td><code>P: ret</code></td><td><code>0x401346</code></td><td><code>…e0c8</code></td><td><code>…e0d0</code></td><td>Pops <code>0x401228</code></td><td><code>0x401228</code> (back in main)</td></tr>
</table></div>
<p>The core doesn't wait for the <code>ret</code>'s load to learn where to fetch next. The front end keeps its own small stack of return addresses, the <a href="#/fe-indirect/ras">return address stack</a>, pushed on each predicted <code>call</code> and popped on each <code>ret</code>, so returns are predicted almost perfectly as long as calls and returns pair up. With control-flow enforcement (CET) on, the hardware also keeps a protected <strong>shadow stack</strong> of return addresses and faults if a <code>ret</code> pops a value that doesn't match. Ubuntu's GCC builds with <code>-fcf-protection=full</code> by default, so every function really starts with <code>endbr64</code>, CET's marker for a valid indirect-branch target. The listings on this page trim it.</p>

<h3 id="sec-args">Passing Arguments</h3>
<p>The first six integer or pointer arguments travel in registers, in order: <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, and <code>r9</code>. Floating-point arguments use <code>xmm0</code> to <code>xmm7</code>, and the return value comes back in <code>rax</code>. Only arguments 7 and up touch the stack:</p>
<ul>
<li><strong>The caller stores them at the bottom of its own frame</strong>, right before the <code>call</code>, with argument 7 at the lowest address. P does it with two pushes in reverse order, <code>push r14</code> (argument 8, the address of <code>name</code>) then <code>push 0x7</code> (argument 7), so argument 7 ends up at <code>[rsp]</code>.</li>
<li><strong>Every stack argument takes a full 8 B slot</strong>, even a <code>char</code>, because <code>push</code> always moves 8 B and because fixed-size slots let the callee find argument k at a constant offset without knowing the types of the arguments before it.</li>
<li><strong>The callee finds them above its return address.</strong> On entry, argument 7 is at <code>[rsp+8]</code> and argument k at <code>[rsp + 8 + 8(k − 7)]</code>. Once the callee has run <code>push rbp</code> and <code>mov rbp, rsp</code>, they are at <code>[rbp+16]</code>, <code>[rbp+24]</code>, and so on. Q forwards its a7 and a8 to <code>W</code> with <code>push QWORD PTR [rbp+0x10]</code> and <code>push QWORD PTR [rbp+0x18]</code>.</li>
<li><strong>The caller removes them</strong>, not the callee, because only the caller knows how many it pushed: a variadic callee such as <code>printf</code> can't tell from its own code. P never pops its two arguments: its epilogue's <code>lea rsp, [rbp-0x20]</code> discards them along with its locals.</li>
<li><strong>The argument build area.</strong> Instead of pushing, a compiler can reserve the outgoing-argument space once, in the prologue's <code>sub rsp</code>, and fill it with <code>mov [rsp], …</code> and <code>mov [rsp+8], …</code> before each call. CSAPP draws this as the argument build area at the bottom of the frame. GCC does it with <code>-maccumulate-outgoing-args</code>. Either way, the arguments sit at the bottom of the caller's frame when the <code>call</code> runs.</li>
<li><strong>Variadic calls</strong> such as <code>printf</code> also set <code>al</code> to the number of vector registers that carry arguments, so the callee knows how many of <code>xmm0</code> to <code>xmm7</code> to save.</li>
</ul>

<h3 id="sec-locals">Locals on the Stack</h3>
<p>Most locals never touch memory: <code>x</code>, <code>y</code>, and <code>t</code> in <code>P</code> live entirely in registers. A local gets a stack slot when:</p>
<ul>
<li><strong>Its address is taken.</strong> <code>get_name(name, &amp;n)</code> needs a memory address for <code>n</code>, so <code>n</code> lives at <code>[rbp-0x48]</code>.</li>
<li><strong>It is an array or struct</strong> accessed through an address. <code>name[16]</code> lives at <code>[rbp-0x40]</code>, and Q's <code>acc[2]</code> at <code>[rbp-0x30]</code>.</li>
<li><strong>There are more live values than registers</strong>, so some spill.</li>
</ul>
<p>The prologue reserves all of this with one <code>sub rsp</code>, and the code reaches each local at a fixed offset from <code>rbp</code> (or from <code>rsp</code> when there is no frame pointer). Two placement rules show up in the map:</p>
<ul>
<li><strong>An array of 16 B or more starts on a 16 B boundary</strong> (a System V rule). Both <code>name</code> and <code>acc</code> are 16 B, so each starts at a pink address, and the slot above each (<code>…e090</code> and <code>…e030</code>) goes unused.</li>
<li><strong>Arrays sit just below the canary (after any alignment gap), and scalars below the arrays</strong>, so an array overrun has to cross the canary before it reaches saved state. See <a href="#/c-frames/canary">The Stack Canary</a>.</li>
</ul>
<p>The epilogue frees the locals in one step. P and Q use <code>lea rsp, [rbp-0x20]</code> and <code>lea rsp, [rbp-0x10]</code>, which point <code>rsp</code> back at their last saved register, then pop. A local's address is meaningless after its function returns. The bytes stay until the next call overwrites them, which is why returning a pointer to a local sometimes appears to work.</p>

<h3 id="sec-callee">Callee-Saved Registers</h3>
<p>All functions share one register file, so the ABI splits the registers into two groups. <strong>Callee-saved</strong> registers (<code>rbx</code>, <code>rbp</code>, and <code>r12</code> to <code>r15</code>, plus <code>rsp</code> itself) must hold the same values when a function returns as when it was called. A function that wants to use one must first save the caller's value and put it back before returning:</p>
<ul>
<li><strong>The prologue pushes only the ones the function uses.</strong> P uses <code>rbx</code>, <code>r12</code>, <code>r13</code>, and <code>r14</code> (and <code>rbp</code> as its frame pointer), so it pushes those five. Q uses only <code>r12</code> and <code>rbx</code>, so it pushes just those two. Neither saves <code>r15</code>.</li>
<li><strong>The epilogue pops them in reverse order</strong>, because the stack is last in, first out: P pushes <code>r14</code>, <code>r13</code>, <code>r12</code>, <code>rbx</code> and pops <code>rbx</code>, <code>r12</code>, <code>r13</code>, <code>r14</code>.</li>
<li><strong>The saved values are the caller's.</strong> Q's slots hold 1 and 5, which are P's <code>x</code> (in <code>r12</code>) and P's <code>t</code> = 1 × 2 + 3 = 5 (in <code>rbx</code>). P's slots hold whatever <code>main</code> and the C runtime left in those registers.</li>
<li><strong>Why a function wants them:</strong> a value in a callee-saved register survives every call the function makes. P keeps <code>x</code> in <code>r12</code> and <code>t</code> in <code>rbx</code> across <code>call Q</code> with no extra loads or stores at the call itself.</li>
<li><strong>The cost</strong> is one push and one pop per register per invocation, paid once however many calls the function makes.</li>
</ul>

<h3 id="sec-caller">Caller-Saved Registers and Spill Slots</h3>
<p>Every other register is <strong>caller-saved</strong>: <code>rax</code>, <code>rcx</code>, <code>rdx</code>, <code>rsi</code>, <code>rdi</code>, <code>r8</code> to <code>r11</code>, and on Linux every vector register. A callee may overwrite them freely. If the caller has a value in one that it needs after a call, the caller has two choices:</p>
<ol>
<li>Move the value into a callee-saved register, which the caller must then save in its own prologue.</li>
<li>Store it to a slot in its own frame before the call and load it back afterward, a <strong>spill</strong> and a <strong>fill</strong>.</li>
</ol>
<p>Q uses both. Its arguments arrive in caller-saved registers, and <code>fill(acc)</code> may destroy all of them, but Q still needs a1, a2, and a3 for the call to <code>W</code>:</p>
<pre><code>Q:      push    rbp
        mov     rbp, rsp
        push    r12
        mov     r12, rdi                   ; a1 into a callee-saved register
        push    rbx
        mov     rbx, rsi                   ; a2 into a callee-saved register
        sub     rsp, 0x30
        mov     QWORD PTR [rbp-0x38], rdx  ; spill a3 before the call
        ...
        call    fill
        ...
        mov     rdx, QWORD PTR [rbp-0x38]  ; fill a3 back, as W's argument 3</code></pre>
<ul>
<li><strong>There is no separate pushed region for caller-saved registers.</strong> A spill slot is an ordinary 8 B slot in the locals area, reserved by the prologue's <code>sub rsp</code>, at a fixed offset like <code>[rbp-0x38]</code>.</li>
<li><strong>Values that die before the call aren't saved.</strong> Q never saves a4 to a6, because it doesn't use them again (it passes the constants 4, 5, and 6 to <code>W</code>).</li>
<li><strong>Which choice the compiler makes</strong> depends on how many calls the value must survive. A callee-saved register costs a push and a pop once per invocation, while a spill slot costs a store and a load around every call. The register allocator weighs the two, as covered in <a href="#/comp-regalloc/spill">Spill and Fill</a>.</li>
<li><strong>Vector code pays the most.</strong> Since all vector registers are caller-saved on Linux, a non-inlined call inside a vectorized loop spills every live vector register around it.</li>
</ul>

<h3 id="sec-recur">Recursion and Stack Depth</h3>
<p>Recursion needs no special support. Every invocation gets its own frame, with its own return address, saved registers, and locals, so the outstanding calls can't interfere with each other. This tree-height function, compiled at <code>-O2 -fno-inline-functions</code> without a <a href="#/c-frames/rbp">frame pointer</a>, shows the pattern. Plain <code>-O2</code> in GCC 15 inlines <code>height</code> into itself several levels deep, which builds one 80 B frame (4 pushes, <code>sub rsp, 40</code>, and the return address) per group of levels and hides the one-frame-per-call shape:</p>
<pre><code>long height(const struct node *t) {
    if (!t) return 0;
    long l = height(t-&gt;left);
    long r = height(t-&gt;right);
    return 1 + (l &gt; r ? l : r);
}

height: test    rdi, rdi
        je      .L5                        ; null: return without building a frame
        push    rbp                        ; rbp is just a callee-saved register here
        mov     rbp, rdi                   ; keep t across both calls
        push    rbx
        sub     rsp, 8                     ; realign rsp for the calls
        mov     rdi, QWORD PTR [rdi]
        call    height                     ; l = height(t-&gt;left)
        mov     rdi, QWORD PTR [rbp+8]
        mov     rbx, rax                   ; keep l across the second call
        call    height                     ; r = height(t-&gt;right)
        cmp     rbx, rax
        cmovge  rax, rbx
        add     rsp, 8
        pop     rbx
        pop     rbp
        add     rax, 1
        ret
.L5:    xor     eax, eax
        ret</code></pre>
<ul>
<li><strong>Each level costs 32 B:</strong> the 8 B return address, saved <code>rbp</code> and <code>rbx</code>, and 8 B of alignment padding.</li>
<li><strong>Shrink-wrapping</strong> moved the prologue below the null test, so the calls that hit a null child (n + 1 of the 2n + 1 calls for a tree of n nodes, just over half, whatever its shape) never build a frame.</li>
<li><strong>Depth, not node count, sets stack use.</strong> A balanced tree of 1,000,000 nodes is about 20 levels deep. A tree built by inserting sorted keys into a plain binary search tree is a 1,000,000-level chain, which needs 32,000,000 B, almost 4 times the 8 MiB default stack.</li>
<li><strong>Overflow is a crash, not an error code.</strong> Below the stack's lowest mapped page is a guard gap, so running past the limit raises a segmentation fault. Frames larger than a page (4 KiB) are touched one page at a time (<code>-fstack-clash-protection</code>), so a huge frame can't jump over the guard gap into another mapping.</li>
<li><strong>Tail calls can remove the growth.</strong> When the recursive call is the last thing a function does, <code>-O2</code> turns it into a jump that reuses the current frame. <code>height</code> can't use that, because it does work after both calls.</li>
</ul>

<p class="refs">References: Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd edition, sections 3.7 (procedures) and 3.10.5 (variable-size frames) · System V Application Binary Interface, AMD64 Architecture Processor Supplement, sections 3.2 (function calling sequence) and 3.1.2 (array alignment) · GCC manual, <code>-maccumulate-outgoing-args</code> · The listings are GCC 15.2 output on Ubuntu, and the stack values come from one run with address randomization off.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A simulator thread tracks in-flight loads in a plain binary search tree keyed by sequence number, then frees the tree with a recursive function after each simulated interval. Does the recursion fit in the thread's stack, and how deep does it get before it crashes if not?</p><p>Given:</p><ul><li>Loads tracked per interval: 120,000, inserted in increasing sequence-number order, with no rebalancing</li><li>Recursive frame of <code>free_tree</code>, per level:<ul><li>8 B return address</li><li>3 saved callee-saved registers, 8 B each</li><li>16 B of locals and padding</li></ul></li><li>Thread stack: 2 MiB, set with <code>pthread_attr_setstacksize</code> when the thread pool is created</li><li>Ignore the few hundred bytes the thread's start-up frames use</li></ul>`,
        a: `<ol class="steps"><li><strong>Tree shape.</strong> Each new key is larger than every key already in the tree, so it always goes to the right child of the rightmost node. The tree is a chain, and its depth equals the number of nodes, 120,000 levels.</li><li><strong>Frame size.</strong> Add the parts of one level's frame.<div class="math chain"><span>\\(\\displaystyle F = 8\\ \\text{B} + 3\\ \\text{registers} \\times \\frac{8\\ \\text{B}}{1\\ \\text{register}} + 16\\ \\text{B} \\)</span><span>\\(\\displaystyle = 48\\ \\text{B} \\)</span></div>48 B is a multiple of 16 B, as every non-leaf frame must be once its return address is counted.</li><li><strong>Stack needed.</strong> Multiply by the depth.<div class="math chain"><span>\\(\\displaystyle N = 120{,}000\\ \\text{levels} \\times \\frac{48\\ \\text{B}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = 5{,}760{,}000\\ \\text{B} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{5.49}\\ \\textbf{MiB} \\)</span></div>That is more than the 2 MiB stack, so it doesn't fit.</li><li><strong>Depth at the crash.</strong> Divide the stack by the frame size.<div class="math chain"><span>\\(\\displaystyle D = 2\\ \\text{MiB} \\times \\frac{1{,}048{,}576\\ \\text{B}}{1\\ \\text{MiB}} \\times \\frac{1\\ \\text{level}}{48\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 2{,}097{,}152\\ \\text{B} \\times \\frac{1\\ \\text{level}}{48\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{43{,}690}\\ \\textbf{levels} \\)</span></div>The thread takes a segmentation fault at about level 43,690, when the next frame lands in the guard page below the stack.</li><li><strong>The fix.</strong> Free the tree iteratively with an explicit work list, or recurse only into the smaller child and loop on the other, which bounds the depth whatever the tree's shape. A subtree of n nodes splits its n &minus; 1 descendants between two children, so the smaller child holds at most (n &minus; 1) / 2 nodes, and looping on the larger child only shrinks the subtree. The depth is then at most log<sub>2</sub>(n + 1) levels, rounded down, reached by a perfectly balanced tree. Assume the new function's frame is also 48 B.<div class="math chain"><span>\\(\\displaystyle D_{\\max} = \\lfloor \\log_2 (120{,}000 + 1) \\rfloor\\ \\text{levels} \\)</span><span>\\(\\displaystyle = 16\\ \\text{levels} \\)</span></div><div class="math chain"><span>\\(\\displaystyle S = 16\\ \\text{levels} \\times \\frac{48\\ \\text{B}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = 768\\ \\text{B} \\)</span></div>For this tree, the sorted chain, the smaller child is always null, so the fixed function never recurses past 1 level. Raising the thread's stack size only moves the crash to a larger interval.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Why does the x86-64 System V ABI split the general-purpose registers into callee-saved and caller-saved groups, instead of making every register one kind? What would each extreme cost, and why are all vector registers caller-saved on Linux?</p>`,
        a: `<ul><li><strong>All callee-saved:</strong> every function that wants a scratch register must push and pop it, even a leaf that only needs one temporary for two instructions. Most calls in real programs are to short leaf functions, so they would all grow a prologue and an epilogue.</li><li><strong>All caller-saved:</strong> every value that must survive a call has to be spilled and reloaded around each call. A loop that calls a function per iteration would pay a store and a load per live value per iteration.</li><li><strong>The split lets each function pay only for what it uses.</strong> Leaf functions use the 9 caller-saved general-purpose registers for free. Functions that make calls put values that must survive in the 6 callee-saved ones, and pay one push and one pop per register per invocation, however many calls they make.</li><li><strong>Vector registers:</strong> they are wide (up to 64 B with AVX-512), so saving one costs far more than saving a general-purpose register, and most functions use none of them. Making them all caller-saved puts the cost only on code that holds vectors across a call, which is usually a sign the call should be inlined. Windows instead makes <code>xmm6</code> to <code>xmm15</code> callee-saved, which helps floating-point code that calls helpers but taxes every function that touches those registers.</li><li><strong>What it means for the core:</strong> the extra pushes and pops are cheap on modern cores, because the front end's stack engine applies the <code>rsp</code> updates itself, so a run of pushes and pops doesn't serialize on <code>rsp</code>, and the reloads hit in the L1D cache, or forward from the store buffer when the function is short, because the slots were written moments earlier. The larger cost of a call is the optimization lost across it.</li></ul>`
      }
    ]
  }
},
{
  id: "c-frames",
  region: "clang",
  title: "Frame Pointers, Overflows and Alignment",
  sections: [
    { id: "rbp", label: "The Frame Pointer and the rbp Chain" },
    { id: "overflow", label: "Buffer Overflows" },
    { id: "canary", label: "The Stack Canary" },
    { id: "align", label: "16-Byte Alignment at Every call" },
    { id: "redzone", label: "The Red Zone" },
    { id: "win", label: "Windows x64 Differences" }
  ],
  body: `
<p>This page builds on the layout of a stack frame from <a href="#/c-stack">The Call Stack and Stack Frames</a>: how the frame pointer links frames together, what a buffer overflow overwrites and how the canary catches it, why <code>rsp</code> must be a multiple of 16 at every <code>call</code>, and where Windows x64 differs. Addresses such as <code>…e050</code> and the functions <code>P</code> and <code>Q</code> are the ones in that page's <a href="#/c-stack/map">map of two frames</a>.</p>

<h3 id="sec-rbp">The Frame Pointer and the rbp Chain</h3>
<p>The prologue's <code>push rbp</code> and <code>mov rbp, rsp</code> save the caller's <code>rbp</code> and point <code>rbp</code> at that saved slot. From then on <code>rbp</code> stays fixed while <code>rsp</code> moves with every push, so a slot keeps the same offset all through the function: Q's canary is always <code>[rbp-0x18]</code>, and its argument 7 always <code>[rbp+0x10]</code>.</p>
<ul>
<li><strong>The chain.</strong> Each saved <code>rbp</code> holds the address of the caller's saved <code>rbp</code>, which makes a linked list through every frame: <code>rbp</code> = <code>…e050</code> (Q), whose slot holds <code>…e0c0</code> (P), whose slot holds <code>…e0d0</code> (main). One slot above each saved <code>rbp</code> is that frame's return address. Debuggers and profilers (<code>perf record --call-graph fp</code>) walk this list to produce a backtrace, reading two loads per frame.</li>
<li><strong>It is optional on x86-64.</strong> At <code>-O2</code>, GCC and Clang omit it (<code>-fomit-frame-pointer</code>), which frees <code>rbp</code> as a sixth callee-saved register and saves three instructions per call (<code>push rbp</code>, <code>mov rbp, rsp</code>, and <code>pop rbp</code>). Locals are then addressed off <code>rsp</code>, and unwinders read DWARF call-frame tables (<code>.eh_frame</code>) instead. The <a href="#/c-stack/recur">recursion example</a> above uses <code>rbp</code> as an ordinary register. Fedora 38 and Ubuntu 24.04 build their packages with frame pointers again, for cheap profiling.</li>
<li><strong>It becomes necessary when the frame size varies.</strong> A variable-length array or <code>alloca</code> moves <code>rsp</code> by an amount known only at run time, so fixed offsets from <code>rsp</code> stop working. The compiler then keeps <code>rbp</code> for that function regardless of the flag.</li>
<li><strong>The epilogue.</strong> <code>leave</code> is <code>mov rsp, rbp</code> then <code>pop rbp</code>. P and Q can't use it directly, because their callee-saved pushes sit between <code>rbp</code> and the locals. They point <code>rsp</code> at the last saved register with <code>lea</code>, pop the saved registers, and finish with <code>pop rbp</code>. Q's <code>pop rbp</code> puts <code>…e0c0</code> back, which is P's frame pointer.</li>
</ul>

<h3 id="sec-overflow">Buffer Overflows</h3>
<p>C never checks an index against an array's length (see <a href="#/c-arrays/bounds">No Bounds Checks</a>), and a function's local arrays share its frame with the saved registers and the return address. A write past the end of a stack array therefore lands on exactly the state that the epilogue and <code>ret</code> are about to use. The classic case reads a string into a fixed-size buffer:</p>
<pre><code>void echo(void) {
    char buf[8];        /* far too small */
    gets(buf);          /* copies a whole input line, however long */
    puts(buf);
}</code></pre>
<p><code>gets</code> copies characters up to the newline and then a terminating zero byte, and it has no way to know how big <code>buf</code> is. It compiles only in a pre-C11 mode such as <code>-std=gnu99</code>, because glibc 2.43 stops declaring <code>gets</code> from C11 on and GCC 15 rejects the implicit declaration. Ubuntu's GCC also defines <code>_FORTIFY_SOURCE=3</code> at <code>-O1</code> and up, which turns the call into <code>__gets_chk(buf, 8)</code>, and that aborts with <code>*** buffer overflow detected ***</code> on any line longer than 7 characters. Compiled by GCC 15 at <code>-std=gnu99 -O1 -fno-stack-protector -U_FORTIFY_SOURCE</code>, so that neither check is present, the frame is:</p>
<pre><code>echo:
        push    rbx                     ; save the caller's rbx at [rsp+16] after the sub
        sub     rsp, 16
        lea     rbx, [rsp+8]            ; buf is at rsp+8, and rbx keeps its address
        mov     rdi, rbx
        call    gets
        mov     rdi, rbx
        call    puts
        add     rsp, 16
        pop     rbx                     ; reload the caller's rbx from the stack
        ret                             ; jump to the address in the next 8 B</code></pre>
<p>Counting up from <code>buf[0]</code>, bytes 0 to 7 are <code>buf</code>, 8 to 15 the saved <code>rbx</code>, 16 to 23 the return address, and everything from 24 up belongs to the caller. A line of n characters writes n + 1 bytes, so:</p>
<div class="tbl"><table>
<tr><th>Characters Typed</th><th>What the Copy Overwrites</th><th>Effect</th></tr>
<tr><td>0 to 7</td><td>Only <code>buf</code></td><td>None</td></tr>
<tr><td>8 to 15</td><td>The saved <code>rbx</code></td><td><code>echo</code> returns normally, but <code>pop rbx</code> hands the caller a wrong <code>rbx</code>, and the caller misbehaves later, far from the bug</td></tr>
<tr><td>16 to 23</td><td>The return address</td><td><code>ret</code> jumps to an address built from the input bytes</td></tr>
<tr><td>24 or more</td><td>The caller's frame</td><td>The caller's saved registers, locals, and its own return address</td></tr>
</table></div>
<p>None of this is visible in the C source. Which input lengths are harmless, which corrupt a register, and which redirect control depends entirely on the frame layout the compiler chose, so the bug can only be understood at the machine level. Built with the stack protector (Ubuntu's default), the same function puts <code>buf</code> at <code>rsp</code> and the canary at <code>rsp+8</code>, directly above it, so any line longer than 8 characters changes the canary.</p>
<p>A deliberate overflow turns the crash into control. The attacker's input carries two things:</p>
<ul>
<li><strong>Exploit code</strong>: the bytes of a short machine-code routine, which land in the buffer.</li>
<li><strong>A new return address</strong> that points back into the buffer, at those bytes, placed where the real return address sits.</li>
</ul>
<p>When the function executes <code>ret</code>, it jumps into the attacker's code. That code typically makes an <code>execve</code> system call to start a shell with the program's privileges. A quieter version does its work, repairs the stack, and executes <code>ret</code> again so the caller returns normally and nothing looks wrong. The Morris worm of November 1988 spread partly this way: the <code>fingerd</code> daemon read each request with <code>gets</code> into a 512 B buffer, and the worm sent a 536 B request that overwrote the return address and started a shell on the remote VAX. It infected an estimated 6,000 machines, about a tenth of the Internet at the time.</p>
<p>The fix is never to copy without a bound. The standard library functions that write an unbounded amount are the usual culprits:</p>
<ul>
<li><strong><code>gets</code></strong> takes no size at all and was removed from the language in C11. Use <code>fgets(buf, sizeof buf, stdin)</code>.</li>
<li><strong><code>strcpy</code> and <code>strcat</code></strong> copy until the source's zero byte. Check the length first, or build the string with <code>snprintf</code>. <code>strncpy</code> is a trap: when it truncates, it leaves the result without a terminating zero.</li>
<li><strong><code>sprintf</code></strong> writes as much as the data produces. Use <code>snprintf</code>, which takes the buffer size and returns the length it wanted.</li>
<li><strong><code>scanf("%s")</code></strong> is <code>gets</code> again for one word. Give it a width, <code>"%11s"</code> for a 12 B buffer.</li>
</ul>
<p>Compilers and operating systems add three defenses on top: the stack canary below detects an overwrite before <code>ret</code> uses it, a non-executable stack (the NX page bit) refuses to run injected code, and address-space layout randomization (ASLR) moves the stack, heap, and libraries on every run so the attacker can't know which address to write. None of them makes the program correct. At best they turn a hijack into a crash.</p>

<h3 id="sec-canary">The Stack Canary</h3>
<p>A local array that is overrun upward writes over everything above it: other locals, the canary's slot, saved registers, and the return address, which is how classic stack-smashing attacks redirect <code>ret</code>. The stack protector detects that before the <code>ret</code> uses it. <code>-fstack-protector-strong</code> (on by default in Ubuntu's GCC, and used to build most distributions' packages) adds it to every function with a local array or a local whose address is taken, which is why both P and Q have one.</p>
<pre><code>        mov     r13, QWORD PTR fs:0x28   ; load the guard value
        mov     QWORD PTR [rbp-0x28], r13  ; store it below the saved registers
        ...
        mov     rdx, QWORD PTR [rbp-0x28]  ; before returning, reload it
        sub     rdx, QWORD PTR fs:0x28   ; compare with the original
        jne     .fail                    ; different: call __stack_chk_fail</code></pre>
<ul>
<li><strong>Where the guard comes from:</strong> <code>fs:0x28</code> is a slot in the thread control block, which the <code>fs</code> segment base points at. glibc fills it with a random value at program start, so both frames hold the same <code>0x291cb998ff466100</code>.</li>
<li><strong>Its lowest byte is always zero.</strong> The canary is stored little-endian, so the first byte in memory is <code>0x00</code>. A string function such as <code>strcpy</code> stops at a zero byte, so an overflow through one can't write the correct canary back or read it out.</li>
<li><strong>What happens on a mismatch:</strong> <code>__stack_chk_fail</code> prints <code>*** stack smashing detected ***</code> and aborts. It catches only overwrites that cross the canary, not reads, and not writes that skip past it through a computed index.</li>
<li><strong>The cost</strong> is three loads, a store, a subtraction, and a branch per protected call, a few cycles, which is why the default protects only functions with arrays or address-taken locals.</li>
</ul>

<h3 id="sec-align">16-Byte Alignment at Every call</h3>
<p>The rule: <strong><code>rsp</code> must be a multiple of 16 when a <code>call</code> executes.</strong> The <code>call</code> then pushes 8 B, so every function starts with <code>rsp</code> 8 B past a multiple of 16, and must restore the alignment itself before it calls anything. The <a href="#/c-stack/map">map</a> marks the multiples of 16 in pink. Here is the bookkeeping for P and Q:</p>
<div class="tbl"><table>
<tr><th>Point</th><th>rsp</th><th>rsp mod 16</th><th>Why</th></tr>
<tr><td>Entry to P</td><td><code>…e0c8</code></td><td>8</td><td><code>main</code>'s <code>call</code> pushed 8 B</td></tr>
<tr><td>After <code>push rbp</code></td><td><code>…e0c0</code></td><td>0</td><td>The push realigns it, so <code>rbp</code> is aligned too</td></tr>
<tr><td>After 4 more pushes</td><td><code>…e0a0</code></td><td>0</td><td>4 × 8 B = 32 B</td></tr>
<tr><td>After <code>sub rsp, 0x30</code> (at <code>call get_name</code>)</td><td><code>…e070</code></td><td>0</td><td>Locals need 40 B and are rounded up to 48 B, the slot at <code>…e070</code> is padding</td></tr>
<tr><td>After 2 argument pushes (at <code>call Q</code>)</td><td><code>…e060</code></td><td>0</td><td>2 × 8 B = 16 B</td></tr>
<tr><td>Entry to Q</td><td><code>…e058</code></td><td>8</td><td>P's <code>call</code> pushed 8 B</td></tr>
<tr><td>After 3 pushes and <code>sub rsp, 0x30</code> (at <code>call fill</code>)</td><td><code>…e010</code></td><td>0</td><td>Locals need 40 B, rounded up to 48 B</td></tr>
<tr><td>After <code>sub rsp, 8</code> and 3 argument pushes (at <code>call W</code>)</td><td><code>…dff0</code></td><td>0</td><td>An odd number of stack arguments needs an 8 B pad first</td></tr>
</table></div>
<ul>
<li><strong>Why the rule exists:</strong> SSE's aligned loads and stores (<code>movaps</code>, <code>movdqa</code>) fault on an address that isn't a multiple of 16. Compilers use them to keep 16 B vectors in stack slots, and glibc's variadic prologues save <code>xmm0</code> to <code>xmm7</code> with them. With the rule in place, any function can align a slot by its offset alone, without checking <code>rsp</code> at run time.</li>
<li><strong>What breaking it looks like:</strong> hand-written assembly that calls <code>printf</code> with <code>rsp</code> off by 8 crashes with a segmentation fault on a <code>movaps</code> inside the C library, far from the real bug.</li>
<li><strong>Bigger alignments:</strong> a function that needs 32 B or 64 B alignment for AVX locals aligns <code>rsp</code> itself with <code>and rsp, -32</code>, and keeps <code>rbp</code> to find its arguments and restore <code>rsp</code>.</li>
<li><strong>It costs almost nothing:</strong> the padding is folded into the prologue's <code>sub rsp</code>, or is one <code>sub rsp, 8</code> before an odd number of argument pushes.</li>
</ul>

<h3 id="sec-redzone">The Red Zone</h3>
<p>System V reserves the <strong>128 B below <code>rsp</code></strong> as the red zone. Signal handlers and the kernel never write there, so a function may use it as scratch space without moving <code>rsp</code>. It pays off in leaf functions, which make no calls. Compiled without the stack protector, this function stores to the red zone with no prologue at all:</p>
<pre><code>long scale(long a, long b, long c) {
    volatile long t = a * b;
    return t + c;
}

scale:  imul    rdi, rsi
        mov     QWORD PTR [rsp-8], rdi     ; t lives in the red zone
        mov     rax, QWORD PTR [rsp-8]
        add     rax, rdx
        ret</code></pre>
<ul>
<li><strong>Only a leaf can rely on it.</strong> Any <code>call</code> pushes its return address into the red zone, at <code>[rsp-8]</code>. In the <a href="#/c-stack/map">map</a>, <code>call W</code> is about to write <code>…dfe8</code>, inside Q's red zone, so Q can't keep anything there across the call.</li>
<li><strong>Kernel code is built with <code>-mno-red-zone</code>.</strong> An interrupt taken in kernel mode pushes its frame onto the current stack, right below <code>rsp</code>, and would destroy anything stored there.</li>
<li><strong>Windows x64 has no red zone.</strong> Its ABI makes no promise about memory below <code>rsp</code>, so the system (a debugger, an exception dispatch, an asynchronous procedure call) may write there at any time, and a leaf that needs scratch memory must move <code>rsp</code> first.</li>
</ul>

<h3 id="sec-win">Windows x64 Differences</h3>
<p>The Microsoft x64 convention builds the same kind of frames with different rules:</p>
<div class="tbl"><table>
<tr><th>What</th><th>System V (Linux, macOS)</th><th>Windows x64</th></tr>
<tr><td>Integer register arguments</td><td>6: <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, <code>r9</code></td><td>4: <code>rcx</code>, <code>rdx</code>, <code>r8</code>, <code>r9</code></td></tr>
<tr><td>Space above the return address</td><td>Only real stack arguments</td><td>32 B of <strong>shadow space</strong> the caller always reserves, one 8 B home slot per register argument, so argument 5 is at <code>[rsp+0x28]</code> on entry</td></tr>
<tr><td>Callee-saved registers</td><td><code>rbx</code>, <code>rbp</code>, <code>r12</code> to <code>r15</code></td><td>Those plus <code>rdi</code>, <code>rsi</code>, and <code>xmm6</code> to <code>xmm15</code></td></tr>
<tr><td>Red zone</td><td>128 B</td><td>None</td></tr>
<tr><td>Alignment at a <code>call</code></td><td>16 B</td><td>16 B</td></tr>
<tr><td>Stack canary</td><td><code>fs:0x28</code>, checked before <code>ret</code></td><td><code>/GS</code> security cookie, XORed with <code>rsp</code> before it is stored</td></tr>
<tr><td>Unwinding</td><td>DWARF <code>.eh_frame</code>, or the <code>rbp</code> chain</td><td><code>.pdata</code> and <code>.xdata</code> tables, which require prologues and epilogues in a fixed form</td></tr>
<tr><td>Default main-thread stack</td><td>8 MiB (<code>ulimit -s</code>)</td><td>1 MiB, set in the executable's header</td></tr>
</table></div>
<p>The shadow space lets a callee spill its four register arguments next to any stack arguments, which keeps variadic functions and debuggers simple, at the cost of 32 B in every non-leaf frame. Because <code>xmm6</code> to <code>xmm15</code> are callee-saved, a Windows function that uses them pays to save them, while a Linux caller pays to spill vectors around its calls instead.</p>

<p class="refs">References: Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd edition, sections 3.10.3 (buffer overflow), 3.10.4 (stack protection), and 3.10.5 (variable-size frames) · System V Application Binary Interface, AMD64 Architecture Processor Supplement, sections 3.2 (function calling sequence) and 3.1.2 (array alignment) · Microsoft, "x64 calling convention" and "x64 stack usage" · GCC manual, <code>-fstack-protector-strong</code> and <code>-fstack-clash-protection</code> · Eugene Spafford, "The Internet Worm Program: An Analysis" (Purdue CSD-TR-823, 1988) · The listings are GCC 15.2 output on Ubuntu, and the stack values come from one run with address randomization off.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A function in a cycle-level simulator is compiled by GCC for x86-64 Linux with a frame pointer. At what offsets from <code>rbp</code> do its canary and locals sit, how many padding bytes does its frame need, and where does its callee find the stack arguments?</p><p>Given:</p><ul><li>Function: <code>step</code>, whose prologue is <code>push rbp</code>, <code>mov rbp, rsp</code>, then pushes of 3 callee-saved registers (<code>r12</code>, <code>r13</code>, <code>rbx</code>), 8 B each</li><li>Directly below the saved registers, in this order:<ul><li>An 8 B canary</li><li>A local array <code>uint64_t ready[4]</code> (32 B), which must start on a 16 B boundary</li><li>An 8 B local <code>long cycle</code> whose address is taken</li></ul></li><li>Any padding goes between <code>cycle</code> and the outgoing arguments</li><li><code>step</code> calls <code>issue</code>, which takes 10 integer arguments, so arguments 7 to 10 go on the stack, 8 B each, pushed just before the <code>call</code></li><li><code>issue</code> also starts with <code>push rbp</code>, <code>mov rbp, rsp</code></li><li>ABI rule: <code>rsp</code> is a multiple of 16 B at every <code>call</code>, so it is 8 B past a multiple of 16 B on entry to a function</li></ul>`,
        a: `<ol class="steps"><li><strong>Alignment of rbp.</strong> On entry <code>rsp</code> is 8 B past a multiple of 16 B. <code>push rbp</code> subtracts 8 B, and <code>mov rbp, rsp</code> copies the result, so <code>rbp</code> is a multiple of 16 B. Every offset below is relative to it.</li><li><strong>Saved registers.</strong> The 3 pushes fill the slots just below <code>rbp</code>.<div class="math chain"><span>\\(\\displaystyle S = 3\\ \\text{registers} \\times \\frac{8\\ \\text{B}}{1\\ \\text{register}} \\)</span><span>\\(\\displaystyle = 24\\ \\text{B} \\)</span></div>They sit at <code>[rbp-8]</code>, <code>[rbp-16]</code>, and <code>[rbp-24]</code>.</li><li><strong>Canary.</strong> The next 8 B below the saved registers.<div class="math chain"><span>\\(\\displaystyle o_{\\text{canary}} = -(24\\ \\text{B} + 8\\ \\text{B}) \\)</span><span>\\(\\displaystyle = \\mathbf{-32}\\ \\textbf{B} \\)</span></div></li><li><strong>The array.</strong> It ends right below the canary, so it covers the 32 B under <code>rbp-32</code>.<div class="math chain"><span>\\(\\displaystyle o_{\\text{ready}} = -32\\ \\text{B} - 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{-64}\\ \\textbf{B} \\)</span></div>64 B is a multiple of 16 B and <code>rbp</code> is aligned, so <code>ready</code> starts on a 16 B boundary with no gap.</li><li><strong>The scalar.</strong> <code>cycle</code> takes the next 8 B.<div class="math chain"><span>\\(\\displaystyle o_{\\text{cycle}} = -64\\ \\text{B} - 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{-72}\\ \\textbf{B} \\)</span></div></li><li><strong>Arguments without padding.</strong> Four stack arguments take 32 B. Without padding, <code>rsp</code> at the <code>call</code> would be:<div class="math chain"><span>\\(\\displaystyle d = 72\\ \\text{B} + 4\\ \\text{arguments} \\times \\frac{8\\ \\text{B}}{1\\ \\text{argument}} \\)</span><span>\\(\\displaystyle = 104\\ \\text{B} \\)</span></div>so <code>rsp</code> would be <code>rbp-104</code>. 104 B = 6 × 16 B + 8 B, so it would be 8 B off.</li><li><strong>Padding.</strong> The smallest addition that makes the distance a multiple of 16 B:<div class="math chain"><span>\\(\\displaystyle p = 7 \\times 16\\ \\text{B} - 104\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{8}\\ \\textbf{B} \\)</span></div>The pad sits at <code>[rbp-80]</code>, and <code>rsp</code> at the call is <code>rbp-112</code>. The prologue's allocation covers canary, array, scalar, and pad.<div class="math chain"><span>\\(\\displaystyle A = 8\\ \\text{B} + 32\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 56\\ \\text{B} \\)</span></div>That is <code>sub rsp, 56</code>, followed by the 4 pushes before the <code>call</code>.</li><li><strong>Arguments on entry to issue.</strong> The <code>call</code> pushes an 8 B return address at <code>[rsp]</code>, so argument 7 sits right above it, and argument 10 is 3 slots (10 − 7) higher.<div class="math chain"><span>\\(\\displaystyle o_7 = \\mathbf{+8}\\ \\textbf{B from rsp} \\)</span></div><div class="math chain"><span>\\(\\displaystyle o_{10} = 8\\ \\text{B} + 3\\ \\text{arguments} \\times \\frac{8\\ \\text{B}}{1\\ \\text{argument}} \\)</span><span>\\(\\displaystyle = \\mathbf{+32}\\ \\textbf{B from rsp} \\)</span></div></li><li><strong>After issue's own prologue.</strong> <code>push rbp</code> moves <code>rsp</code> down another 8 B before <code>rbp</code> copies it, so each offset grows by 8 B: argument 7 is at <strong><code>[rbp+16]</code></strong> and argument 10 at <strong><code>[rbp+40]</code></strong>.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A hand-written x86-64 assembly helper on Linux calls <code>printf("%f\\n", x)</code> and crashes with a segmentation fault on a <code>movaps</code> instruction inside glibc. The same helper works when the format has no <code>%f</code>. What is wrong, and how do you fix it?</p><p>Given:</p><ul><li>The helper:<pre><code>report:
        lea     rdi, [rip+fmt]
        mov     eax, 1          ; one vector register argument (x in xmm0)
        call    printf
        ret</code></pre></li><li><code>report</code> is called from C code compiled by GCC</li><li>The variant that works differs in two ways: its format has no <code>%f</code>, and it sets <code>eax</code> to 0 because it passes no vector argument</li></ul>`,
        a: `<ul><li><strong>The stack is misaligned at the call.</strong> <code>report</code> is entered with <code>rsp</code> 8 B past a multiple of 16, because its caller's <code>call</code> pushed 8 B. It calls <code>printf</code> without moving <code>rsp</code>, so <code>printf</code> is entered with <code>rsp</code> a multiple of 16, 8 B away from what the ABI promises.</li><li><strong>Why <code>movaps</code> faults:</strong> <code>printf</code> is variadic, and with <code>al</code> nonzero its prologue saves <code>xmm0</code> to <code>xmm7</code> to slots it believes are 16 B aligned, using <code>movaps</code>. <code>movaps</code> faults on any address that isn't a multiple of 16.</li><li><strong>Why the variant works:</strong> it is the <code>eax</code> = 0, not the missing <code>%f</code>, that saves it. A format without <code>%f</code> called with <code>eax</code> = 1 still faults. With <code>eax</code> = 0, the prologue skips the vector saves, and the rest of that path happens not to use an aligned access. The bug is still there, waiting for another aligned instruction.</li><li><strong>The fix:</strong> realign before the call and undo it after, for example <code>sub rsp, 8</code> before the <code>call</code> and <code>add rsp, 8</code> before the <code>ret</code>. A <code>push</code> of a callee-saved register that the helper needs anyway does the same job.</li><li><strong>The general lesson:</strong> any function that calls another must leave <code>rsp</code> a multiple of 16 at the <code>call</code>, counting every push it has done since entry. Misalignment bugs surface far from their cause, inside library code.</li></ul>`
      },
      {
        q: `<p>A simulator's configuration parser copies a key from the configuration file into a fixed-size buffer with <code>strcpy</code>. How long must the key be to change the canary, and to fully replace the return address? Why does the canary still catch the attack?</p><p>Given:</p><ul><li>GCC's frame layout for the parser, relative to <code>rbp</code>:<ul><li><code>char key[24]</code> starts at <code>rbp-0x30</code></li><li>The 8 B canary is at <code>rbp-0x8</code></li><li>The saved <code>rbp</code> is at <code>rbp</code></li><li>The 8 B return address is at <code>rbp+0x8</code></li></ul></li><li><code>strcpy</code> writes the key's characters followed by one terminating zero byte</li><li>The canary's lowest byte (its first byte in memory) is 0x00</li></ul>`,
        a: `<ol class="steps"><li><strong>Distance to the canary.</strong> The copy starts at <code>key[0]</code> and moves up through memory.<div class="math chain"><span>\\(\\displaystyle d_c = \\texttt{0x30}\\ \\text{B} - \\texttt{0x8}\\ \\text{B} \\)</span><span>\\(\\displaystyle = 48\\ \\text{B} - 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 40\\ \\text{B} \\)</span></div>The 16 B between the end of <code>key</code> and the canary hold other locals and padding, which a key of 24 to 40 characters corrupts without anything noticing.</li><li><strong>The first key that changes the canary.</strong> A 40-character key writes its terminator into the canary's first byte, but that byte is already 0x00, so the value doesn't change. With 41 characters, the 41st lands on canary byte 0 and replaces its 0x00.<div class="math chain"><span>\\(\\displaystyle L_c = 40\\ \\text{characters} + 1\\ \\text{character} \\)</span><span>\\(\\displaystyle = \\mathbf{41}\\ \\textbf{characters} \\)</span></div></li><li><strong>Distance to the end of the return address.</strong> The return address covers <code>rbp+0x8</code> to <code>rbp+0xf</code>.<div class="math chain"><span>\\(\\displaystyle d_r = \\texttt{0x30}\\ \\text{B} + \\texttt{0x8}\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 48\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 64\\ \\text{B} \\)</span></div>The copy must write 64 B, and the terminator counts as one of them.<div class="math chain"><span>\\(\\displaystyle L_r = 64\\ \\text{B} - 1\\ \\text{B} \\)</span><span>\\(\\displaystyle = 63\\ \\text{B} \\times \\frac{1\\ \\text{character}}{1\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{63}\\ \\textbf{characters} \\)</span></div>The terminator becomes the return address's top byte. That is no obstacle, because the top two bytes of every x86-64 Linux user-space code address are zero anyway.</li><li><strong>Why the canary still catches it.</strong> To reach the return address, the copy must write all 8 canary bytes. To pass the check they must equal the real canary, whose first byte is 0x00. <code>strcpy</code> stops at the first zero byte in its source, so it can write that 0x00 only as the terminator, and then nothing past it. The canary ends up with the attacker's bytes, the epilogue's comparison fails, and <code>__stack_chk_fail</code> aborts before the <code>ret</code> runs.</li><li><strong>What it doesn't protect:</strong> the 16 B of other locals between <code>key</code> and the canary. An overflow of up to 40 characters silently corrupts them. The real fix is a bounded copy (<code>snprintf</code>, or checking the length before copying).</li></ol>`
      },
      {
        q: `<p>A trace reader built without the stack protector reads each opcode token with <code>scanf("%s")</code> into a 12 B buffer, and it crashes on one line of an AVX-512 trace. How long may a token be before it corrupts anything, what does the crashing token leave in the caller's <code>rbx</code>, and where does <code>ret</code> jump?</p><p>Given:</p><ul><li>Source:<pre><code>int parse_op(void) {
    char op[12];
    scanf("%s", op);
    return lookup(op);
}</code></pre></li><li>GCC 15 at <code>-O2 -fno-stack-protector</code>:<pre><code>        push    rbx
        lea     rdi, .LC0[rip]          ; "%s"
        xor     eax, eax
        sub     rsp, 16
        lea     rsi, [rsp+4]            ; op
        call    __isoc23_scanf
        lea     rdi, [rsp+4]
        call    lookup
        add     rsp, 16
        pop     rbx
        ret</code></pre></li><li>On entry, the return address is <code>0x000055d0c3a01b37</code></li><li>The executable is mapped from <code>0x55d0c3a00000</code>, and its first 4 KiB page holds the ELF header, mapped read-only and not executable</li><li>The crashing token is <code>VPDPBUSD_ZMM_ZMM_M512</code> (21 characters)</li><li><code>scanf("%s")</code> writes the token's characters followed by one zero byte</li><li>ASCII codes: <code>_</code> = 0x5F, <code>Z</code> = 0x5A, <code>M</code> = 0x4D, <code>1</code> = 0x31, <code>2</code> = 0x32, <code>5</code> = 0x35</li><li>x86-64 is little-endian</li></ul>`,
        a: `<ol class="steps"><li><strong>The frame.</strong> On entry <code>rsp</code> points at the return address. <code>push rbx</code> puts the caller's <code>rbx</code> 8 B below it, and <code>sub rsp, 16</code> moves <code>rsp</code> another 16 B down. Relative to the final <code>rsp</code>, <code>op</code> is at +4, the saved <code>rbx</code> at +16, and the return address at +24. Measured from <code>op[0]</code>:<div class="math chain"><span>\\(\\displaystyle o_{\\text{rbx}} = 16\\ \\text{B} - 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 12\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle o_{\\text{ret}} = 24\\ \\text{B} - 4\\ \\text{B} \\)</span><span>\\(\\displaystyle = 20\\ \\text{B} \\)</span></div>So bytes 0 to 11 are <code>op</code>, 12 to 19 the saved <code>rbx</code>, and 20 to 27 the return address. Bytes 12 to 19 directly follow the array, with no padding between.</li><li><strong>Longest safe token.</strong> A token of n characters writes n + 1 bytes, and they must fit in the 12 B of <code>op</code>.<div class="math chain"><span>\\(\\displaystyle n_{\\max} = 12\\ \\text{B} \\times \\frac{1\\ \\text{character}}{1\\ \\text{B}} - 1\\ \\text{character} \\)</span><span>\\(\\displaystyle = \\mathbf{11}\\ \\textbf{characters} \\)</span></div>A 12-character token already writes its zero byte over the low byte of the caller's <code>rbx</code>.</li><li><strong>Where the crashing token goes.</strong> Characters 0 to 11, <code>VPDPBUSD_ZMM</code>, fill <code>op</code>. Characters 12 to 19, <code>_ZMM_M51</code>, fill the saved <code>rbx</code>. Character 20, <code>2</code>, and the zero byte after it land on bytes 0 and 1 of the return address.</li><li><strong>The caller's rbx.</strong> Little-endian means the byte at the lowest address is the least significant, so the 8 bytes 5F 5A 4D 4D 5F 4D 35 31 read as <strong><code>0x31354D5F4D4D5A5F</code></strong>. <code>pop rbx</code> loads this into <code>rbx</code> just before <code>ret</code>. The caller never sees it, because the program dies at the return, but with a shorter token (12 to 19 characters) this silent corruption would be the only symptom.</li><li><strong>The return address.</strong> The original bytes, from the lowest address up, are 37 1B A0 C3 D0 55 00 00. The overflow replaces the first two with 32 and 00 and leaves the other six, so <code>ret</code> jumps to <strong><code>0x000055d0c3a00032</code></strong>.</li><li><strong>Why it crashes there.</strong> That address is 0x32 B into the executable's first page, which holds the ELF header and is not executable. <code>ret</code> itself succeeds, and the instruction fetch at the new <code>rip</code> raises a page fault, which the kernel delivers as <code>SIGSEGV</code>, with <code>rip</code> = <code>0x55d0c3a00032</code>.</li><li><strong>The fix.</strong> Bound the read with a width, <code>scanf("%11s", op)</code>, and size the buffer for the longest opcode the trace format allows. The stack protector would also have caught this token before <code>ret</code> ran, because the copy must cross the canary to reach the return address.</li></ol>`
      }
    ]
  }
},

{
  id: "c-syntax",
  region: "clang",
  title: "Syntax and Semantics",
  sections: [
    { id: "decl", label: "Reading Declarations" },
    { id: "conv", label: "Integer Promotions and Conversions" },
    { id: "ops", label: "Precedence and Sequencing" },
    { id: "qual", label: "Storage Classes and Qualifiers" },
    { id: "agg", label: "Structs, Unions, Enums, and Initializers" },
    { id: "pre", label: "The Preprocessor" },
    { id: "typedef", label: "typedef Versus #define" },
    { id: "std", label: "C Standards from C89 to C23" }
  ],
  body: `
<p>C's grammar is small, but a few rules (declarator syntax, implicit conversions, and unsequenced side effects) account for most of the bugs in otherwise simple code. This page covers those rules with the cases that show up in simulator code.</p>

<h3 id="sec-decl">Reading Declarations</h3>
<p>C declarations look backwards to most readers because they were designed to mirror use, not to name a type: <code>int *p</code> says that the expression <code>*p</code> is an <code>int</code>, and <code>int a[8]</code> says that <code>a[i]</code> is an <code>int</code>. Since the declarator is an expression, the expression's precedence rules apply to it. Postfix <code>[]</code> and <code>()</code> bind tighter than prefix <code>*</code>, so you read from the name outward, right first, then left, and parentheses override exactly as they would in an expression:</p>
<div class="tbl"><table>
<tr><th>Declaration</th><th>What the name is</th></tr>
<tr><td><code>int *a[8]</code></td><td>array of 8 pointers to <code>int</code></td></tr>
<tr><td><code>int (*a)[8]</code></td><td>pointer to an array of 8 <code>int</code>s (one row of an <code>int m[][8]</code>)</td></tr>
<tr><td><code>int (*fp)(int)</code></td><td>pointer to a function taking <code>int</code> and returning <code>int</code></td></tr>
<tr><td><code>void (*tbl[256])(Cpu *)</code></td><td>array of 256 pointers to functions taking <code>Cpu *</code> (an opcode dispatch table)</td></tr>
<tr><td><code>const char *s</code></td><td>pointer to <code>const char</code>: the characters can't change through <code>s</code></td></tr>
<tr><td><code>char *const s</code></td><td><code>const</code> pointer to <code>char</code>: <code>s</code> itself can't change</td></tr>
</table></div>
<p>The last two rows follow the same rule: <code>const</code> applies to whatever sits immediately to its left, or to its right if nothing is on the left, so its position relative to the <code>*</code> decides whether the pointer or the pointee is fixed. Once a declarator nests more than two layers, a <code>typedef</code> per layer is clearer, because each typedef reads as a plain name: <code>typedef void Exec(Cpu *); Exec *tbl[256];</code> is the dispatch table above.</p>

<h3 id="sec-conv">Integer Promotions and Conversions</h3>
<p>C never does arithmetic in a type narrower than <code>int</code>, because <code>int</code> was defined as the machine's natural register width, and most machines (x86-64 included, for 32-bit operations) have no cheaper way to add two bytes than to add two registers. Two rules follow from that and decide the type of every expression, and they run in this order:</p>
<ol>
<li>Integer promotion converts <code>char</code>, <code>short</code>, their unsigned forms, <code>uint8_t</code>, <code>uint16_t</code>, <code>_Bool</code>, and narrow bit-fields to <code>int</code> before any operator touches them, because <code>int</code> can hold all their values. On a platform where it can't (a 16-bit <code>int</code> with a 16-bit <code>unsigned short</code>), the narrow type promotes to <code>unsigned int</code> instead.</li>
<li>The usual arithmetic conversions then give both operands of a binary operator one common type, because the hardware adds two registers of one width and signedness. If both are signed or both unsigned, the one of lower rank converts to the other's type. If the unsigned one has rank at least as high, the signed one becomes unsigned, since that type covers the unsigned operand's whole range. If the signed one has higher rank and can hold every value of the unsigned one, the unsigned one becomes signed (<code>long + unsigned</code> is <code>long</code> on LP64). Otherwise neither type can hold both ranges, so both become the unsigned version of the signed type, which is neither operand's type: <code>long long + unsigned long</code> is <code>unsigned long long</code> on LP64, and <code>long + unsigned</code> is <code>unsigned long</code> on Windows x64, where both are 4 B.</li>
</ol>
<p>The second rule is the source of most surprises, because it turns −1 into the largest unsigned value rather than failing:</p>
<pre><code>uint8_t a = 200, b = 100;
int     s = a + b;            <span class="cm">// 300: both promoted to int</span>
uint8_t c = a + b;            <span class="cm">// 44: 300 converted back to 8 bits (300 - 256)</span>

int x = -1; unsigned u = 1;
int r1 = x &lt; u;               <span class="cm">// 0: -1 converts to 4294967295u (-Wextra warns: -Wsign-compare)</span>
int r2 = -1 &lt; sizeof(int);    <span class="cm">// 0 for the same reason (size_t is unsigned)</span>

uint32_t m = 1 &lt;&lt; 31;        <span class="cm">// UB: 1 is an int and 2^31 doesn't fit</span>
uint32_t k = 1u &lt;&lt; 31;       <span class="cm">// fine</span></code></pre>
<p>The <code>1 &lt;&lt; 31</code> line is UB because the literal <code>1</code> is an <code>int</code>, so the shift happens in <code>int</code> before the assignment converts anything, and 2<sup>31</sup> is one past <code>INT_MAX</code>. The type of the left-hand side never flows into the right-hand side's arithmetic.</p>
<p>A few related operations are left to the implementation because hardware differs. Right-shifting a negative <code>int</code> is implementation-defined, since some machines had only a logical shift. GCC and Clang use an arithmetic shift (<code>sar</code>), which rounds toward minus infinity, while division rounds toward zero, so <code>-7 &gt;&gt; 1</code> is −4 and <code>-7 / 2</code> is −3. That difference is why <code>x / 2</code> on a signed value costs extra instructions to fix up negative values (see <a href="#/c-fast/arith">Arithmetic That Costs More Than It Looks</a>). Converting an out-of-range integer to a signed type is implementation-defined too, and GCC keeps the low bits, which is what the hardware does for free. Converting a floating-point value that doesn't fit into the integer type is undefined, because x86's <code>cvttsd2si</code> returns a special "indefinite" value while other ISAs saturate, and the standard wouldn't pick one. Since none of these conversions produce a diagnostic by default, <code>-Wconversion -Wsign-compare</code> is the way to find them.</p>

<h3 id="sec-ops">Precedence and Sequencing</h3>
<p>A few precedence levels sit where few people expect them, and the worst of them is historical. Early C had no <code>&amp;&amp;</code> or <code>||</code>, so <code>&amp;</code> and <code>|</code> served for both bitwise and logical tests, and they were placed below <code>==</code> so that <code>if (a == b &amp; c == d)</code> read naturally. When <code>&amp;&amp;</code> arrived, changing the bitwise operators' precedence would have broken existing code, so they stayed below the comparisons, which is wrong for the masking that is now their main use:</p>
<div class="tbl"><table>
<tr><th>Written</th><th>How the compiler parses it</th><th>What the author probably meant</th></tr>
<tr><td><code>x &amp; MASK == 0</code></td><td><code>x &amp; (MASK == 0)</code></td><td><code>(x &amp; MASK) == 0</code></td></tr>
<tr><td><code>a &lt;&lt; 2 + 1</code></td><td><code>a &lt;&lt; 3</code></td><td><code>(a &lt;&lt; 2) + 1</code></td></tr>
<tr><td><code>*p++</code></td><td><code>*(p++)</code>: read <code>*p</code>, then advance <code>p</code></td><td>usually that</td></tr>
<tr><td><code>flags &amp; F_A | F_B</code></td><td><code>(flags &amp; F_A) | F_B</code></td><td><code>flags &amp; (F_A | F_B)</code></td></tr>
<tr><td><code>c ? a : b + 1</code></td><td><code>c ? a : (b + 1)</code></td><td>depends</td></tr>
</table></div>
<p>GCC's <code>-Wparentheses</code> (part of <code>-Wall</code>) warns about the first, second, and fourth rows. Evaluation order is a separate question from precedence: precedence decides how the expression tree is shaped, not which subtree runs first. The standard leaves operand order unspecified so that the compiler can evaluate whichever operand frees a register soonest or schedules best. Between two <em>sequence points</em> (roughly, the end of a full expression, <code>&amp;&amp;</code>, <code>||</code>, <code>?:</code>, the comma operator, and a function call), modifying an object twice, or reading it apart from computing its new value, is undefined, because with no fixed order there is no single answer the compiler could be required to produce, and the store may be scheduled before or after the read:</p>
<pre><code>i = i++ + 1;          // UB: i modified twice
a[i] = i++;           // UB: read of i unsequenced with its increment
f(g(), h());          // fine, but g and h may run in either order
x = p &amp;&amp; p-&gt;valid;    // fine: &amp;&amp; is a sequence point and short-circuits</code></pre>

<h3 id="sec-qual">Storage Classes and Qualifiers</h3>
<p>Storage classes and qualifiers are mostly promises to the compiler, and a promise is worth exactly the optimizations it unlocks. <code>static</code> at file scope promises that no other file can see the name, so the compiler knows every caller. <code>restrict</code> promises no overlap, so it may reorder memory accesses. <code>volatile</code> works the other way, as a demand: it forbids the compiler from removing or merging accesses. The table pairs what each keyword means in the language with what the compiler does with it:</p>
<div class="tbl"><table>
<tr><th>Keyword</th><th>What it means in the language</th><th>What the compiler does with it</th></tr>
<tr><td><code>static</code> (file scope)</td><td>Internal linkage, visible only in this file</td><td>The compiler knows every caller, so it can inline or drop the function and change its calling convention</td></tr>
<tr><td><code>static</code> (in a function)</td><td>One instance for the whole program, initialized once</td><td>Lives in <code>.data</code> or <code>.bss</code>, not the stack</td></tr>
<tr><td><code>extern</code></td><td>Declares an object defined elsewhere</td><td>Resolved by the linker</td></tr>
<tr><td><code>const</code></td><td>Can't be modified through this name</td><td>Very little: it is a promise about this access path only, and another non-<code>const</code> pointer may still change the object, so the compiler must still reload through a <code>const int *</code> after an unknown store. A <code>const</code> global with an initializer, by contrast, goes in <code>.rodata</code> and can be constant-folded.</td></tr>
<tr><td><code>volatile</code></td><td>Every access is observable</td><td>Each read and write is emitted as written, never cached in a register or merged. Meant for memory-mapped I/O and locals that must survive <code>longjmp</code>. It is wrong for threads, because it neither makes a read-modify-write atomic nor orders other accesses or emits fences (use <code>_Atomic</code>).</td></tr>
<tr><td><code>restrict</code></td><td>For this pointer's lifetime, the object is reached only through it</td><td>Lets loads and stores be reordered and vectorized (see <a href="#/c-fast/alias">Aliasing and restrict</a>)</td></tr>
<tr><td><code>inline</code></td><td>Allows a definition in every file that includes it</td><td>Only a hint about inlining, which the compiler decides by its own cost model. In C, a plain <code>inline</code> definition provides no external symbol, so a call the compiler declines to inline fails to link unless one file supplies an <code>extern</code> definition. <code>static inline</code> in headers avoids that by giving each file its own private copy.</td></tr>
<tr><td><code>_Thread_local</code></td><td>One instance per thread</td><td>Each thread's copies sit in its own thread-local block, and the <code>fs</code> segment base points at it on x86-64 Linux, so an access is one <code>mov</code> with an <code>fs:</code> prefix in an executable</td></tr>
<tr><td><code>_Atomic</code></td><td>Accesses are atomic and ordered</td><td>See <a href="#/c11-ordering">C11 Memory Ordering</a></td></tr>
</table></div>

<h3 id="sec-agg">Structs, Unions, Enums, and Initializers</h3>
<pre><code>enum Op { OP_NOP, OP_ALU, OP_LOAD, OP_STORE, OP_BR, OP_COUNT };

typedef struct {
    uint64_t pc;
    uint8_t  op;
    uint8_t  src[3];
    int16_t  dst;
} Uop;

Uop u = { .pc = 0x401000, .op = OP_LOAD, .dst = -1 };   // designated: the rest are zeroed
Uop *q = &amp;(Uop){ .op = OP_NOP };                       // compound literal: an unnamed object

typedef struct {
    uint32_t n;
    uint64_t data[];          // flexible array member, sized at malloc time
} Trace;
Trace *make_trace(uint32_t n) { return malloc(sizeof(Trace) + n * sizeof(uint64_t)); }

union Bits { double d; uint64_t u; };   // reading the other member: allowed in C, not in C++</code></pre>
<p>Designated initializers name the field or index being set, so the initializer stays correct when members are reordered or added, and every member not named is zeroed, as in a static object. They work for arrays too: <code>int lat[OP_COUNT] = { [OP_LOAD] = 5, [OP_ALU] = 1 };</code> fills a latency table by opcode without counting positions. A compound literal is an unnamed object with the lifetime of the enclosing block, so <code>q</code> above is valid until the block ends, like a pointer to any local. The flexible array member puts a variable-length payload in the same allocation as its header, which saves a second <code>malloc</code> and a dependent pointer load on every access to <code>data</code>.</p>
<p>The union line shows type punning. C defines reading a member other than the one last written as reinterpreting the stored bytes, which is how <code>Bits</code> exposes a <code>double</code>'s encoding. C++ makes it undefined because its objects have lifetimes, and there only <code>memcpy</code> or <code>std::bit_cast</code> are defined. An enum constant is an <code>int</code>, and an enum variable is stored in some integer type that can hold all the listed values, so it may hold values outside the list and nothing checks a <code>switch</code> over it at run time. Ending the list with a <code>COUNT</code> member uses the numbering from 0 to give an array size that stays correct when an entry is added.</p>
<p>Struct assignment (<code>a = b</code>) copies all the bytes, usually as a few wide moves or a <code>memcpy</code> call. There is no <code>==</code> on structs, because comparing member by member needs a decision about padding and floating-point fields that the language won't make for you, and <code>memcmp</code> is not a substitute: it compares padding bytes too, which may hold garbage unless the object was zeroed first.</p>

<h3 id="sec-pre">The Preprocessor</h3>
<p>The preprocessor works on tokens before the compiler sees anything, with no knowledge of types, scopes, or evaluation. Every macro trap follows from that: a macro argument is pasted as text, so operator precedence inside the expansion applies to the pasted tokens, and an argument used twice is evaluated twice. <code>gcc -E</code> shows the output, which is the quickest way to see what a macro really did.</p>
<pre><code>#define SQR(x) x * x            // SQR(a + 1) becomes a + 1 * a + 1
#define SQR(x) ((x) * (x))      // the fix (replaces the line above), but SQR(i++) still increments twice
static inline int sqr(int x) { return x * x; }   // no surprises, same code

#define LOG(...) fprintf(stderr, __VA_ARGS__)   // variadic macro
#define STR(x) #x                               // stringize
#define CAT(a, b) a##b                          // paste tokens</code></pre>
<p><strong>X-macros</strong> keep one list of entries and expand it several ways, which suits an opcode table in a simulator: the enum, the name strings, and the latencies can never fall out of sync.</p>
<pre><code>#define OPS(X) \\
    X(ADD,  1) \\
    X(MUL,  3) \\
    X(LOAD, 5)

#define AS_ENUM(name, lat) OP_##name,
#define AS_NAME(name, lat) #name,
#define AS_LAT(name, lat)  lat,
enum Op { OPS(AS_ENUM) OP_COUNT };
static const char *op_name[] = { OPS(AS_NAME) };
static const uint8_t op_lat[] = { OPS(AS_LAT) };</code></pre>
<p><code>#include</code> is also plain text pasting, so a header included twice in one file defines its structs twice, which is an error. Include guards (<code>#ifndef FOO_H</code> / <code>#define FOO_H</code> / <code>#endif</code>) make the second paste expand to nothing, and <code>#pragma once</code> asks the compiler to skip the file entirely. Conditional compilation (<code>#if ROB_SIZE &gt; 256</code>) removes code before the compiler sees it, so a configuration fixed at build time costs nothing at run time, unlike a configuration field tested in the hot loop. Because macros can't see types, C11 added <code>_Generic</code>, which the compiler (not the preprocessor) resolves by the type of its controlling expression: <code>#define popc(x) _Generic((x), uint32_t: __builtin_popcount, uint64_t: __builtin_popcountll)(x)</code> picks the right builtin with no run-time cost.</p>

<h3 id="sec-typedef">typedef Versus #define</h3>
<p>Both can give a type a short name, but they work at different stages, and every difference between them follows from that. A <code>typedef</code> is a declaration the compiler processes: it gives an existing type a new name, and the compiler treats the name as exactly that type. It doesn't create a new type, so <code>size_t</code> and <code>uint32_t</code>, which are typedefs, convert freely to and from their underlying types. A <code>#define</code> is text substitution done by the preprocessor before the compiler sees the code, so the compiler never learns the name existed. The difference shows up as soon as a declaration names more than one variable, because <code>*</code> belongs to each declarator, not to the type:</p>
<pre><code>#define IntPtr int *
IntPtr a, b;           <span class="cm">// becomes int *a, b: a is a pointer, b is a plain int</span>

typedef int *IntPtr2;
IntPtr2 c, d;          <span class="cm">// c and d are both int *</span></code></pre>
<p>The same stage difference decides scope: a <code>typedef</code> follows the compiler's scope rules, so one declared inside a function or block stays there, while a macro is visible from its <code>#define</code> to the end of the file, or until <code>#undef</code>, regardless of braces. It decides what can be named: a <code>typedef</code> can name a declarator whose name sits in the middle, such as <code>typedef void (*handler_t)(int);</code> for a pointer to a function taking <code>int</code> (see <a href="#/c-syntax/decl">Reading Declarations</a>), which a macro can't express because <code>handler_t x;</code> would need the variable name pasted inside the parentheses. And it decides diagnostics: the typedef name survives into compiler errors and debug info, so the debugger shows <code>handler_t</code>, while a macro is gone after preprocessing and errors show its expansion.</p>

<h3 id="sec-std">C Standards from C89 to C23</h3>
<p>Each revision mostly standardized what compilers already offered as extensions, which is why features such as <code>inline</code>, <code>long long</code>, and <code>typeof</code> worked in GCC years before their standard. C11's memory model is the exception that mattered most: before it, a threaded C program had no defined meaning, and every lock-free algorithm relied on compiler-specific behavior. The table lists what each standard added to the one before:</p>
<div class="tbl"><table>
<tr><th>Standard</th><th>What it added over the previous standard</th></tr>
<tr><td>C89 / C90</td><td>The first ANSI and ISO standard: prototypes, <code>const</code>, <code>volatile</code>, <code>void *</code></td></tr>
<tr><td>C99</td><td><ul><li><code>//</code> comments and declarations anywhere, including in <code>for</code></li><li><code>&lt;stdint.h&gt;</code>, <code>long long</code>, <code>_Bool</code></li><li><code>inline</code>, <code>restrict</code></li><li>Designated initializers, compound literals, flexible array members, variable-length arrays</li></ul></td></tr>
<tr><td>C11</td><td><ul><li><code>_Atomic</code>, <code>&lt;stdatomic.h&gt;</code>, <code>&lt;threads.h&gt;</code>, <code>_Thread_local</code>, and a memory model</li><li><code>_Static_assert</code>, <code>_Alignas</code>, <code>_Alignof</code>, <code>_Generic</code>, <code>_Noreturn</code></li><li>Anonymous structs and unions</li><li>Variable-length arrays made optional</li></ul></td></tr>
<tr><td>C17</td><td>Defect fixes only</td></tr>
<tr><td>C23</td><td><ul><li><code>bool</code>, <code>true</code>, <code>false</code>, <code>alignas</code>, <code>static_assert</code>, and <code>thread_local</code> as keywords</li><li><code>nullptr</code>, <code>constexpr</code> objects, <code>typeof</code>, and <code>auto</code> type inference</li><li><code>[[nodiscard]]</code>, <code>[[maybe_unused]]</code>, and other attributes</li><li>Binary literals (<code>0b1010</code>) and digit separators (<code>1'000'000</code>)</li><li><code>_BitInt(N)</code>, <code>#embed</code>, <code>&lt;stdbit.h&gt;</code> (portable popcount and bit scans), and <code>unreachable()</code></li><li>Two's complement required, and old-style K&amp;R function definitions removed</li></ul></td></tr>
</table></div>
<p>GCC 14 and Clang 18 accept <code>-std=c23</code> (earlier versions spell it <code>-std=c2x</code>), and GCC 15 made C23 (as <code>gnu23</code>) the default. That default has a practical consequence: C23 drops old-style K&amp;R definitions, makes <code>bool</code>, <code>true</code>, and <code>false</code> keywords, and makes <code>f()</code> mean "no parameters" instead of "unknown parameters", so old code that declared <code>typedef int bool;</code> or called an unprototyped function stops compiling under GCC 15 until it is fixed or built with <code>-std=gnu17</code>.</p>
<p class="refs">References: ISO/IEC 9899:2024 (C23) and the N3096 working draft · Kernighan and Ritchie, <em>The C Programming Language</em>, 2nd ed. · Jens Gustedt, <em>Modern C</em> · SEI CERT C Coding Standard, rules INT30-C to INT36-C (integer conversions and overflow) and EXP30-C (evaluation order) · promotion, conversion, <code>-Wparentheses</code>, initializer, X-macro and <code>_Generic</code> examples checked with GCC 15.2 <code>-std=c17 -O2 -Wall -Wextra</code></p>
`,
  practice: {
    guided: [
      {
        q: `<p>Given <code>uint8_t a = 250, b = 10;</code>, evaluate each expression and give its type:</p><ol><li><code>a + b</code></li><li><code>(uint8_t)(a + b)</code></li><li><code>a + b &gt; 255</code></li><li><code>a - b &gt; 0u</code> with <code>a = 10, b = 250</code></li></ol><div class="given"><p>Given:</p><ul><li>x86-64 Linux: <code>int</code> and <code>unsigned int</code> are 32 bits, <code>uint8_t</code> is <code>unsigned char</code></li><li>Integer promotion: an operand whose type is narrower than <code>int</code> is converted to <code>int</code> if <code>int</code> can hold all its values</li><li>Converting to an unsigned type keeps the value modulo 2<sup>N</sup>, where N is that type's width in bits</li><li>A comparison has type <code>int</code> and value 1 or 0</li></ul></div>`,
        a: `<ol class="steps">
<li><strong><code>a + b</code>.</strong> <code>int</code> holds every <code>uint8_t</code> value, so both operands are promoted to <code>int</code> before the add, and the sum can't overflow 8 bits because it is never computed in 8 bits.<div class="math chain"><span>\\(\\displaystyle a + b = 250 + 10 \\)</span><span>\\(\\displaystyle = \\mathbf{260}\\ \\textbf{(int)} \\)</span></div></li>
<li><strong><code>(uint8_t)(a + b)</code>.</strong> The cast converts 260 to an 8-bit unsigned type, which keeps it modulo 2<sup>8</sup> = 256.<div class="math chain"><span>\\(\\displaystyle 260 \\bmod 256 = 260 - 256 \\)</span><span>\\(\\displaystyle = \\mathbf{4}\\ \\textbf{(uint8\\_t)} \\)</span></div></li>
<li><strong><code>a + b &gt; 255</code>.</strong> The comparison sees the <code>int</code> 260, so 260 &gt; 255 holds and the value is <strong>1</strong>, type <code>int</code>. Had the sum been stored in a <code>uint8_t</code> first, the test would compare 4 &gt; 255 and give 0, which is why overflow checks on narrow types must be written on the promoted value.</li>
<li><strong><code>a - b &gt; 0u</code>, with <code>a = 10, b = 250</code>.</strong> The subtraction happens in <code>int</code> and gives −240. The comparison then mixes <code>int</code> with <code>unsigned int</code> of the same rank, so the <code>int</code> is converted to <code>unsigned int</code>, modulo 2<sup>32</sup>.<div class="math chain"><span>\\(\\displaystyle -240 + 2^{32} = -240 + 4{,}294{,}967{,}296 \\)</span><span>\\(\\displaystyle = 4{,}294{,}967{,}056 \\)</span></div>That is greater than 0, so the value is <strong>1</strong> (true), type <code>int</code>. GCC's <code>-Wsign-compare</code> (in <code>-Wextra</code>) flags this comparison.</li>
</ol>`
      },
      {
        q: `<p>A cross-platform trace tool's unit tests pass on Linux and fail on Windows. Evaluate each comparison on Linux x86-64 and on Windows x64, and explain each result from the usual arithmetic conversions:</p><ol><li><code>-1L &lt; 1U</code></li><li><code>-1LL &lt; 1UL</code></li><li><code>-1 &lt; sizeof(int)</code></li></ol><p>Given:</p><ul><li>Linux x86-64 (LP64): <code>int</code> 32 bits, <code>long</code> 64 bits, <code>long long</code> 64 bits, <code>size_t</code> is <code>unsigned long</code></li><li>Windows x64 (LLP64): <code>int</code> 32 bits, <code>long</code> 32 bits, <code>long long</code> 64 bits, <code>size_t</code> is <code>unsigned long long</code></li><li>Rank: <code>long long</code> above <code>long</code> above <code>int</code>, and each unsigned type has the rank of its signed type</li><li>When a signed and an unsigned operand meet:<ul><li>If the unsigned type's rank is at least the signed type's rank, the signed operand is converted to the unsigned type</li><li>Otherwise, if the signed type can hold every value of the unsigned type, the unsigned operand is converted to the signed type</li><li>Otherwise both are converted to the unsigned version of the signed type</li></ul></li></ul>`,
        a: `<ol class="steps">
<li><strong><code>-1L &lt; 1U</code> on Linux.</strong> <code>long</code> outranks <code>unsigned int</code>, and a 64-bit <code>long</code> holds every 32-bit unsigned value, so <code>1U</code> becomes the <code>long</code> 1. The compare is −1 &lt; 1, which gives <strong>1</strong>.</li>
<li><strong><code>-1L &lt; 1U</code> on Windows.</strong> <code>long</code> still outranks <code>unsigned int</code>, but both are 32 bits, so <code>long</code> can't hold 4,294,967,295. Both operands become <code>unsigned long</code>, and −1 wraps.<div class="math chain"><span>\\(\\displaystyle -1 + 2^{32} = 4{,}294{,}967{,}295 \\)</span></div>4,294,967,295 &lt; 1 is false, so the value is <strong>0</strong>.</li>
<li><strong><code>-1LL &lt; 1UL</code> on Linux.</strong> <code>long long</code> outranks <code>unsigned long</code>, but both are 64 bits, so the signed type can't hold every unsigned value, and both become <code>unsigned long long</code>.<div class="math chain"><span>\\(\\displaystyle -1 + 2^{64} = 18{,}446{,}744{,}073{,}709{,}551{,}615 \\)</span></div>That is not less than 1, so the value is <strong>0</strong>.</li>
<li><strong><code>-1LL &lt; 1UL</code> on Windows.</strong> <code>unsigned long</code> is 32 bits, and a 64-bit <code>long long</code> holds all its values, so <code>1UL</code> becomes the <code>long long</code> 1. The compare is −1 &lt; 1, which gives <strong>1</strong>. The two platforms disagree in opposite directions on the first two lines, because the width of <code>long</code> decides which rule applies.</li>
<li><strong><code>-1 &lt; sizeof(int)</code> on both.</strong> <code>size_t</code> is a 64-bit unsigned type on both, and its rank is at least that of <code>int</code>, so the first rule applies and −1 becomes 2<sup>64</sup> − 1, which is not less than 4. The value is <strong>0</strong> on both, which is the classic reason a guard like <code>if (remaining &lt; sizeof(struct Hdr))</code> lets a negative <code>int remaining</code> through.</li>
<li><strong>Checking it.</strong> GCC 15 on Linux prints 1, 0, 0 for the three lines. Compiling the same lines with types of the Windows widths substituted (<code>-1 &lt; 1U</code> for line 1, <code>-1LL &lt; 1U</code> for line 2) prints 0 and 1. The portable fix is to never compare signed with unsigned: convert explicitly to a type that holds both ranges, such as <code>int64_t</code>, and build with <code>-Wsign-compare</code>.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A branch predictor model folds history with</p><pre><code>uint16_t a = 50000, b = 50000;
uint32_t h = a * b;</code></pre><p>It prints the expected 2,500,000,000 on one build and something else after an unrelated change elsewhere in the function. Both operands are unsigned and so is the result. What is wrong?</p><div class="given"><p>Given:</p><ul><li>x86-64 Linux, GCC 15 at <code>-O2</code></li><li><code>int</code> is 32 bits, so <code>INT_MAX</code> = 2,147,483,647</li><li><code>uint16_t</code> is <code>unsigned short</code>, 16 bits</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>The multiply is signed.</strong> Integer promotion converts each <code>uint16_t</code> operand to <code>int</code>, because a 32-bit <code>int</code> can hold every 16-bit unsigned value. The rule looks only at whether <code>int</code> can represent the narrow type, not at signedness, so two unsigned operands give a signed multiply.</li>
<li><strong>The product overflows <code>int</code>.</strong><div class="math chain"><span>\\(\\displaystyle a \\times b = 50{,}000 \\times 50{,}000 \\)</span><span>\\(\\displaystyle = 2{,}500{,}000{,}000 \\)</span><span>\\(\\displaystyle \\gt 2{,}147{,}483{,}647 \\)</span></div>That is signed overflow, which is undefined behavior.</li>
<li><strong>Why it usually "works".</strong> The hardware <code>imul</code> wraps, and converting the wrapped <code>int</code> to <code>uint32_t</code> gives back the same 32 bits, 2,500,000,000. But the optimizer may assume the product never exceeds <code>INT_MAX</code>, so it may treat <code>h</code> as known to be below 2<sup>31</sup> and fold later tests such as <code>h &gt;= 0x80000000</code> to false, or pick a shorter instruction sequence that relies on it. Whether it does depends on the surrounding code, which is why an unrelated change exposes it.</li>
<li><strong>Fix.</strong> Make the arithmetic unsigned before it happens: <code>uint32_t h = (uint32_t)a * b;</code>. Then <code>b</code> is converted to <code>uint32_t</code> too, the multiply is unsigned, and unsigned wraparound is defined. <code>-fsanitize=undefined</code> reports the original at run time as a signed integer overflow.</li>
</ol>`
      },
      {
        q: `<p>What is <code>dispatch</code> in <code>int (*(*dispatch)[16])(uint32_t);</code>? How would you write it readably, and how do you call the function in slot 3?</p><div class="given"><p>Given:</p><ul><li>x86-64 Linux, GCC 15 at <code>-O2</code></li><li>Pointers, including function pointers, are 8 B</li></ul></div>`,
        a: `<p>Read from the name outward, taking postfix <code>[]</code> and <code>()</code> before prefix <code>*</code> and using the parentheses to override: <code>dispatch</code> is a pointer (<code>*dispatch</code>) to an array of 16 (<code>[16]</code>) pointers (<code>*</code>) to functions taking a <code>uint32_t</code> (<code>(uint32_t)</code>) and returning <code>int</code>.</p>
<pre><code>typedef int Handler(uint32_t);     <span class="cm">// a function type</span>
typedef Handler *Table[16];        <span class="cm">// array of 16 function pointers</span>
Table *dispatch;                   <span class="cm">// pointer to such an array</span>

int r = (*dispatch)[3](insn);      <span class="cm">// dereference, index, call</span></code></pre>
<p><code>(*dispatch)</code> needs its parentheses because <code>[]</code> binds tighter than <code>*</code>: <code>dispatch[3]</code> would step over three whole tables of 128 B each. In machine terms the call is one load of <code>dispatch</code>, then an indirect call through slot 3 of the table it points to.</p>
<div class="math chain"><span>\\(\\displaystyle \\text{offset} = 3\\ \\text{slots} \\times \\frac{8\\ \\text{B}}{1\\ \\text{slot}} \\)</span><span>\\(\\displaystyle = 24\\ \\text{B} \\)</span></div>
<p>GCC 15 compiles <code>return (*dispatch)[3](insn);</code> to <code>mov rax, QWORD PTR dispatch[rip]</code> followed by <code>jmp [QWORD PTR 24[rax]]</code>, a tail call through the slot. Reading <code>int (*(*dispatch)[16])(uint32_t)</code> back with <code>cdecl</code> or from the typedefs gives the same answer.</p>`
      },
      {
        q: `<p>An order handler should rest non-IOC orders on the book, and a reviewer finds that no order has rested since the code below went in. Trace both lines for an order with flags 0x02 (a plain day order) and one with flags 0x06 (an IOC order), explain the grammar rule behind each bug, and say what would have caught them.</p><pre><code>#define FLAG_IOC   0x04
#define IS_IOC(o)  o-&gt;flags &amp; FLAG_IOC

if (o-&gt;flags &amp; FLAG_IOC == 0) rest_on_book(o);     <span class="cm">/* line 1 */</span>
if (!IS_IOC(o))               rest_on_book(o);     <span class="cm">/* line 2 */</span></code></pre><p>Given:</p><ul><li><code>flags</code> is an <code>unsigned int</code>, and bit 2 (0x04) marks an IOC order</li><li>GCC 15 with <code>-O2 -Wall</code></li><li>C precedence, highest first: postfix <code>-&gt;</code>, then unary <code>!</code>, then <code>==</code>, then binary <code>&amp;</code></li></ul>`,
        a: `<ol class="steps">
<li><strong>Line 1 parses as <code>o-&gt;flags &amp; (FLAG_IOC == 0)</code>.</strong> <code>==</code> binds tighter than <code>&amp;</code>. <code>0x04 == 0</code> is 0, and anything ANDed with 0 is 0, so the condition is 0 for 0x02 and for 0x06 alike. GCC 15 sees that the condition is constant and compiles the whole statement to nothing.</li>
<li><strong>Line 2 expands to <code>!o-&gt;flags &amp; FLAG_IOC</code>.</strong> The macro pastes tokens without parentheses, and unary <code>!</code> binds tighter than binary <code>&amp;</code>, so this is <code>(!o-&gt;flags) &amp; 0x04</code>. For any nonzero flags, <code>!</code> gives 0 and the result is 0. For flags of 0, <code>!</code> gives 1, and 1 &amp; 0x04 is still 0. The condition is 0 for every order, and GCC 15 compiles a function returning <code>!IS_IOC(o)</code> to <code>xor eax, eax</code> and <code>ret</code>.</li>
<li><strong>Why the precedence is like that.</strong> C's ancestors B and early C had no <code>&amp;&amp;</code>, and <code>&amp;</code> did double duty as the logical "and" in conditions such as <code>if (a == b &amp; c == d)</code>, where binding <code>==</code> first is what you want. When <code>&amp;&amp;</code> was added, Ritchie kept the old precedence of <code>&amp;</code> so existing code would not change meaning, and every C-family language inherited it (Ritchie, "The Development of the C Language", HOPL II, 1993).</li>
<li><strong>What would have caught them.</strong> <code>-Wall</code> already does. GCC 15 warns on line 1 with "suggest parentheses around comparison in operand of '&amp;'" and on line 2 with "suggest parentheses around operand of '!' or change '&amp;' to '&amp;&amp;' or '!' to '~'". Build with <code>-Werror</code> so warnings can't be ignored.</li>
<li><strong>Fix.</strong> Write <code>(o-&gt;flags &amp; FLAG_IOC) == 0</code>, and replace the macro with <code>static inline bool is_ioc(const Order *o) { return (o-&gt;flags &amp; FLAG_IOC) != 0; }</code>, which has a type, evaluates its argument once, and can't be re-parsed by its surroundings. It compiles to the same <code>test</code> instruction.</li>
</ol>`
      }
    ]
  }
},

{
  id: "c-widths",
  region: "clang",
  title: "C and C++ Integer Widths and Data Models",
  sections: [
    { id: "min", label: "Minimum Sizes, Not Exact Sizes" },
    { id: "order", label: "The Ordering Guarantee: Storage and Range" },
    { id: "models", label: "Data Models: Which Types Are 64 Bits" },
    { id: "measure", label: "Measuring and Naming Widths" },
    { id: "portable", label: "What Breaks Between LP64 and LLP64" },
    { id: "tag", label: "Pointer Tagging and uintptr_t" }
  ],
  body: `
<p>C fixes how many values an integer type must hold, not how many bits it takes. This page covers why the C and C++ standards are written that way, what they do and don't promise about the order of the types, how platforms fill in the actual sizes, how to measure a type's width and name the one you need, and how to write code that survives every data model. What a narrow type costs once it sits in a 64-bit register is on <a href="#/c-extend">Narrow Integer Types in 64-Bit Registers</a>. The x86-64 sizes and the promotion rules are on <a href="#/c-hood/types">Types as Bytes</a> and <a href="#/c-syntax/conv">Integer Promotions and Conversions</a>.</p>

<h3 id="sec-min">Minimum Sizes, Not Exact Sizes</h3>
<p>C was designed to compile for very different hardware, and an exact size would have fit only some of it.</p>
<div class="example"><div class="ex-label">Example · Hardware That Ruled Out Exact Sizes</div>
<ul>
<li><strong>8-bit microcontrollers</strong> such as the AVR in older Arduinos work on 8 bits at a time. With avr-gcc, <code>int</code> is 16 bits, so every <code>int</code> add is two 8-bit adds.</li>
<li><strong>36-bit mainframes</strong> such as the IBM 7090 and DEC PDP-10 had 36-bit words. C compilers for the PDP-10 used 9-bit <code>char</code>s, four to a word.</li>
<li><strong>DSPs</strong> often address only 16-bit or 32-bit words, so even <code>char</code> is that wide. On TI's C28x, <code>char</code>, <code>short</code>, and <code>int</code> are all 16 bits.</li>
</ul>
</div>
<p>So the standard sets minimum ranges and an <a href="#/c-widths/order">ordering</a> instead. C states the minimums as ranges in <code>&lt;limits.h&gt;</code>, and C++ (since C++20) as widths in bits in [basic.fundamental]. Both come to the same numbers:</p>
<div class="tbl"><table>
<tr><th>Type</th><th>Minimum width</th><th>Guaranteed range (unsigned form)</th></tr>
<tr><td><code>signed char</code>, <code>char</code></td><td>8 bits (<code>CHAR_BIT</code> ≥ 8)</td><td>0 to 255</td></tr>
<tr><td><code>short</code>, <code>int</code></td><td>16 bits</td><td>0 to 65,535</td></tr>
<tr><td><code>long</code></td><td>32 bits</td><td>0 to 4,294,967,295</td></tr>
<tr><td><code>long long</code></td><td>64 bits</td><td>0 to 2<sup>64</sup> − 1</td></tr>
</table></div>
<p>Each compiler then picks widths that suit its target and records them in <code>&lt;limits.h&gt;</code>. Code that assumes <code>int</code> is 32 bits or <code>long</code> is 64 bits is relying on the platform, not on C.</p>

<h3 id="sec-order">The Ordering Guarantee: Storage and Range</h3>
<p>For the five standard signed types, in the order <code>signed char</code>, <code>short</code>, <code>int</code>, <code>long</code>, <code>long long</code>, the standard makes two separate promises:</p>
<ol>
<li><strong>Storage never decreases.</strong> Each type takes at least as much storage as the one before it, so <code>sizeof</code> is non-decreasing along the list ([basic.fundamental]).</li>
<li><strong>Range never shrinks.</strong> Each type's range of values contains every value of the type before it.
<ul>
<li>C says it directly: a type of lower conversion rank has a range that is a subrange of the higher-ranked type's (C17 6.2.5, paragraph 8).</li>
<li>C++20 and later get it from two rules. A signed type's range is set by its width N alone, −2<sup>N−1</sup> to 2<sup>N−1</sup> − 1 ([basic.fundamental]). A signed type with a smaller width must have a lower rank ([conv.rank]). The list is in rank order, so width, and with it range, can't shrink along it.</li>
</ul></li>
</ol>
<p>The range rule is the one code relies on. It is what makes converting an <code>int</code> to <code>long</code>, or a <code>long</code> to <code>long long</code>, always keep the value.</p>
<p><strong>Why storage alone isn't enough: padding bits.</strong> An integer's storage may include bits that take space but are not part of its value. The standard splits a type's bits in two:</p>
<ul>
<li>The <strong>object representation</strong> is all <code>sizeof(T) * CHAR_BIT</code> bits the object occupies.</li>
<li>The <strong>value representation</strong> is the bits that carry the value, N of them for a type of width N. Any others are padding.</li>
</ul>
<p>Conversion works on values, not bytes, so extra storage helps only if it holds value bits.</p>
<div class="example"><div class="ex-label">Example · A long With Padding Bits</div>
<p>Picture an implementation with an 8-byte <code>int</code> that has 64 value bits, and an 8-byte <code>long</code> that has only 32 value bits and 32 padding bits. Each type meets its own minimum width (16 bits for <code>int</code>, 32 bits for <code>long</code>), so only the ordering rules can rule it out.</p>
<ul>
<li><code>sizeof(int) &lt;= sizeof(long)</code> holds, 8 bytes against 8, so the storage rule is satisfied.</li>
<li>This <code>long</code> holds only −2,147,483,648 to 2,147,483,647, so an <code>int</code> holding 10,000,000,000 can't be converted to it without wrapping.</li>
</ul>
<p>The range rule forbids this <code>long</code>. The storage rule on its own would not.</p>
</div>
<p>Real padding bits exist, though not in the integer types of x86-64 or AArch64.</p>
<div class="example"><div class="ex-label">Example · Real Padding Bits on x86-64</div>
<ul>
<li><strong><code>bool</code></strong> has 1 value bit in an 8-bit byte. The x86-64 System V ABI requires a stored <code>bool</code> to be 0 or 1, and compilers rely on it, so a byte holding 2 read as a <code>bool</code> can behave as neither true nor false.</li>
<li><strong><code>long double</code> on x86-64 Linux</strong> holds an 80-bit x87 extended-precision value in 16 bytes, so 48 of its 128 bits are padding.</li>
</ul>
</div>
<p><strong>Signed and unsigned are separate lists.</strong> The same two rules hold for <code>unsigned char</code> through <code>unsigned long long</code>, but nothing compares a signed type with an unsigned one. A 16-bit <code>unsigned short</code> next to a 16-bit <code>int</code> is allowed, and AVR and MSP430 compilers use it. That changes <a href="#/c-syntax/conv">integer promotion</a>, which turns <code>unsigned short</code> into <code>int</code> only if <code>int</code> can hold all of its values, and into <code>unsigned int</code> otherwise.</p>
<div class="example"><div class="ex-label">Example · One unsigned short Multiply, Two Platforms</div>
<p>Take two <code>unsigned short</code> variables <code>a</code> and <code>b</code>, both 65,535, and compute <code>a * b</code>.</p>
<ul>
<li><strong>32-bit <code>int</code> (x86-64, AArch64):</strong> both operands promote to <code>int</code>. The product, 4,294,836,225, is computed in <code>int</code>, which overflows and is undefined behavior.</li>
<li><strong>16-bit <code>int</code> (AVR, MSP430):</strong> both operands promote to <code>unsigned int</code>, and the same product wraps modulo 65,536 to 1, which is defined.</li>
</ul>
</div>
<p><strong>What else the ordering leaves open.</strong> Both promises are "at least", never "more than", so equal sizes are allowed: no type has to be strictly larger than the one before it, and ILP64, with <code>int</code>, <code>long</code>, and <code>long long</code> all 64 bits, conforms. For the same reason the ordering says nothing about any absolute width beyond the minimums. It doesn't make <code>int</code> 32 bits, it doesn't tie <code>long</code> to pointer width, so a <code>long</code> need not hold a pointer (see <a href="#/c-widths/tag">Pointer Tagging and uintptr_t</a>), and it doesn't require exact-width types such as <code>int8_t</code> to exist (see <a href="#/c-widths/measure">Measuring and Naming Widths</a>).</p>

<h3 id="sec-models">Data Models: Which Types Are 64 Bits</h3>
<p>A platform's choice of widths is summed up by its <strong>data model</strong>. The name lists the types that have the width in the name, with I for <code>int</code>, L for <code>long</code>, LL for <code>long long</code>, and P for pointers. All widths below are in bits, and <code>char</code> is 8 bits and <code>short</code> 16 bits in every row.</p>
<div class="tbl"><table>
<tr><th>Model</th><th><code>int</code> width (bits)</th><th><code>long</code> width (bits)</th><th><code>long long</code> width (bits)</th><th>Pointer width (bits)</th><th><code>size_t</code> width (bits)</th><th>Platforms that use it</th></tr>
<tr><td>ILP32</td><td>32</td><td>32</td><td>64</td><td>32</td><td>32</td><td>i386 Linux, 32-bit Windows, 32-bit Arm Linux</td></tr>
<tr><td>LP64</td><td>32</td><td>64</td><td>64</td><td>64</td><td>64</td><td>x86-64 Linux, AArch64 Linux, macOS, the BSDs</td></tr>
<tr><td>LLP64</td><td>32</td><td>32</td><td>64</td><td>64</td><td>64</td><td>Windows x64 and Windows on Arm64</td></tr>
<tr><td>ILP64</td><td>64</td><td>64</td><td>64</td><td>64</td><td>64</td><td>Rare, with no mainstream platform today. Classic Cray UNICOS C went further and made <code>short</code> as wide as <code>int</code> too (SILP64)</td></tr>
</table></div>
<p>LP64 and LLP64 differ only in <code>long</code>, which is the whole reason a struct with a <code>long</code> field changes size between Linux and Windows (see the trace-record problem on the <a href="#/r/clang">C Language</a> overview). Who makes the choice, and why the ISA doesn't, is on <a href="#/isa-defines/abi">ISA vs. ABI</a>.</p>
<p><strong>Signedness doesn't change with the data model.</strong> Plain <code>short</code>, <code>int</code>, <code>long</code>, and <code>long long</code> always mean the signed types, on every platform, because the language defines them that way. Only plain <code>char</code>'s signedness is implementation-defined, because early compilers made <code>char</code> whatever their ISA's byte load produced cheaply (see <a href="#/c-hood/types">Types as Bytes</a>), and the standard had to accept both. Each ABI fixes it: signed on x86-64 Linux, Windows x64, and Apple arm64, and unsigned on AArch64 Linux. What that does to generated code is on <a href="#/c-extend/ref">Extension Instructions on AArch64</a>.</p>
<p>Since a program can't know which of the two plain <code>char</code> behaves like, the language makes it a third, distinct type from both <code>signed char</code> and <code>unsigned char</code>, with the range and representation of one of them. That keeps code that names a signed or unsigned byte from silently changing meaning between platforms, and it has two visible consequences: <code>char *</code> doesn't convert implicitly to <code>signed char *</code>, and in C++ <code>f(char)</code> and <code>f(signed char)</code> are separate overloads, with a <code>signed char</code> argument never an exact match for <code>f(char)</code>. The same leftover freedom applies to a plain <code>int</code> bit-field such as <code>int b : 3;</code>. C++14 settled it as signed ([class.bit]), but in C it is still implementation-defined, so C code should write <code>signed int</code> or <code>unsigned int</code> for a bit-field.</p>
<p><strong>Why Windows chose LLP64.</strong> Win32's own typedefs are built on <code>long</code>: <code>DWORD</code> is <code>unsigned long</code> and <code>LONG</code> is <code>long</code>. Those types sit in structs that are written to files, sent over networks, and shared between 32-bit and 64-bit processes, and keeping <code>long</code> at 32 bits kept all of those structs the same on both.</p>
<div class="example"><div class="ex-label">Example · A .bmp Header Read Under LP64</div>
<p><code>BITMAPINFOHEADER</code>, the 40 B header inside a .bmp file, starts with <code>DWORD biSize</code>, <code>LONG biWidth</code>, <code>LONG biHeight</code>, then two 2 B <code>WORD</code>s. Read with <code>fread</code>, which copies bytes without converting them, a 1920 × 1080, 24-bit image's header lands like this:</p>
<div class="tbl"><table>
<tr><th>Header bytes</th><th>Bytes in the file</th><th>Field with 4 B <code>LONG</code> (Windows)</th><th>Field with 8 B <code>long</code> (LP64)</th></tr>
<tr><td>0 to 3</td><td><code>28 00 00 00</code></td><td><code>biSize</code> = 40</td><td><code>biSize</code>, low half</td></tr>
<tr><td>4 to 7</td><td><code>80 07 00 00</code></td><td><code>biWidth</code> = 1920</td><td><code>biSize</code>, high half</td></tr>
<tr><td>8 to 11</td><td><code>38 04 00 00</code></td><td><code>biHeight</code> = 1080</td><td><code>biWidth</code>, low half</td></tr>
<tr><td>12 to 13</td><td><code>01 00</code></td><td><code>biPlanes</code> = 1</td><td rowspan="2"><code>biWidth</code>, high half</td></tr>
<tr><td>14 to 15</td><td><code>18 00</code></td><td><code>biBitCount</code> = 24</td></tr>
</table></div>
<p>With 8-byte fields, <code>biSize</code> reads as 0x0000078000000028 and <code>biWidth</code> as 0x0018000100000438, both garbage.</p>
</div>
<p>The cost landed on Unix code instead: ILP32 and LP64 both have <code>sizeof(long) == sizeof(void *)</code>, so a lot of Unix code stored pointers in <code>long</code>, and that code breaks on LLP64.</p>

<h3 id="sec-measure">Measuring and Naming Widths</h3>
<p><strong><code>sizeof</code> counts <code>char</code>s, not 8-bit bytes.</strong> It is an operator, worked out at compile time (except for a variable-length array) without evaluating its operand, and its result is a <code>size_t</code> in units of <code>char</code>. <code>sizeof(char) == 1</code> is a rule of the language (C17 6.5.3.4, C++ [expr.sizeof]). How many bits that one byte has is <code>CHAR_BIT</code>, at least 8, normally the machine's smallest addressable unit. From there, a type has two widths:</p>
<ul>
<li><strong>Storage width:</strong> <code>sizeof(T) * CHAR_BIT</code>, which counts padding bits too.</li>
<li><strong>Value width:</strong> <code>std::numeric_limits&lt;T&gt;::digits + std::numeric_limits&lt;T&gt;::is_signed</code>. <code>digits</code> counts the value bits without the sign bit: 31 for a 32-bit <code>int</code> and 32 for <code>unsigned int</code>. Adding <code>is_signed</code> (1 or 0) puts the sign bit back.</li>
</ul>
<p>On x86-64 and AArch64 the two widths are equal for every integer type. <code>bool</code> is the exception: 8 bits of storage, and <code>digits == 1</code>. <code>std::numeric_limits</code> (in <code>&lt;limits&gt;</code>) is a class template, never a value itself. <code>digits</code> and <code>is_signed</code> are <code>static constexpr</code> data members, and <code>min()</code>, <code>max()</code>, and <code>lowest()</code> are <code>static constexpr</code> functions that need the parentheses. For floating-point types <code>min()</code> is the smallest positive normal value, so <code>lowest()</code> is the most negative one.</p>
<div class="example"><div class="ex-label">Example · Measuring Both Widths at Compile Time</div>
<p><code>storage_bits&lt;T&gt;</code> and <code>value_bits&lt;T&gt;</code> below are the two widths of a type <code>T</code>. Every check runs in <code>static_assert</code>, so a wrong assumption fails the build.</p>
<pre><code>#include &lt;climits&gt;
#include &lt;limits&gt;

template &lt;class T&gt;
constexpr int storage_bits = sizeof(T) * CHAR_BIT;              <span class="cm">// includes padding bits</span>

template &lt;class T&gt;
constexpr int value_bits = std::numeric_limits&lt;T&gt;::digits     <span class="cm">// value bits, no sign bit</span>
                         + std::numeric_limits&lt;T&gt;::is_signed; <span class="cm">// plus 1 for the sign bit</span>

static_assert(value_bits&lt;long&gt; &gt;= value_bits&lt;int&gt;);           <span class="cm">// the range rule: always true</span>
static_assert(storage_bits&lt;bool&gt; == 8 &amp;&amp; value_bits&lt;bool&gt; == 1); <span class="cm">// x86-64, AArch64</span>
static_assert(std::numeric_limits&lt;int&gt;::max() == INT_MAX);    <span class="cm">// max() is a function</span></code></pre>
</div>
<p>C has no <code>numeric_limits</code>. C23 adds width macros to <code>&lt;limits.h&gt;</code> and <code>&lt;stdint.h&gt;</code> instead, such as <code>INT_WIDTH</code> and <code>LONG_WIDTH</code>, which give the value width including the sign bit.</p>
<p><strong>Naming the width you need.</strong> <code>&lt;stdint.h&gt;</code> (C99) adds three families on top of the basic types:</p>
<ul>
<li><strong><code>uintN_t</code>, exact width:</strong> exactly N bits with no padding bits. It is optional (C17 7.20.1.1, C++ [cstdint.syn]): it exists only if the implementation has a type of that exact width, so code using it fails to compile rather than silently getting more bits. Every mainstream ISA (x86, Arm, RISC-V) provides 8, 16, 32, and 64.</li>
<li><strong><code>uint_leastN_t</code>, least width:</strong> the smallest type with at least N bits. It always exists for 8, 16, 32, and 64.</li>
<li><strong><code>uint_fastN_t</code>, fastest:</strong> a type with at least N bits that the implementation considers quickest, usually the native register width, because a narrow type can cost extension instructions (see <a href="#/c-extend">Narrow Integer Types in 64-Bit Registers</a>).</li>
</ul>
<div class="example"><div class="ex-label">Example · TI C28x, a Machine With 16-Bit Bytes</div>
<p>A machine with 16-bit bytes shows all of this at once. TI's C2000 DSPs (the C28x core) address memory only in 16-bit words, so <code>CHAR_BIT == 16</code>, and it conforms:</p>
<ul>
<li><code>sizeof(int) == 1</code> and <code>sizeof(long) == 2</code>. A 16-bit <code>int</code> meets its minimum, and <code>short</code>, squeezed between <code>char</code> and <code>int</code>, must be 16 bits too.</li>
<li><code>sizeof(std::uint16_t) == 1</code>, one 16-bit byte.</li>
<li><code>std::uint8_t</code> doesn't exist, and <code>std::uint_least8_t</code>, 16 bits wide there, is the portable choice for "at least 8 bits".</li>
</ul>
</div>
<p>The ABI fixes the fast types, once, for every program on the platform, and they are not always the best choice:</p>
<div class="tbl"><table>
<tr><th>Platform (C library)</th><th>Width of <code>int_fast8_t</code></th><th>Width of <code>int_fast16_t</code></th><th>Width of <code>int_fast32_t</code></th></tr>
<tr><td>glibc on any 64-bit target (x86-64, AArch64, RISC-V)</td><td>8 bits</td><td>64 bits</td><td>64 bits</td></tr>
<tr><td>musl</td><td>8 bits</td><td>32 bits</td><td>32 bits</td></tr>
<tr><td>Apple platforms</td><td>8 bits</td><td>16 bits</td><td>32 bits</td></tr>
<tr><td>Windows (MSVC)</td><td>8 bits</td><td>32 bits</td><td>32 bits</td></tr>
</table></div>
<p>"Fastest" was judged for a value in a register, where glibc reasoned that a full 64-bit register never needs an extension instruction. That reasoning ignores memory: an array of <code>int_fast16_t</code> under glibc takes 4 times the memory and cache of an array of <code>int16_t</code>, and in a simulator's big tables the extra cache misses cost far more than an occasional extension instruction saves. Nor can glibc revise the choice now, because the fast types appear in library interfaces and in structs that compiled programs already use, so changing their width would break the ABI. The rule of thumb follows from where each cost lands: fast types for locals and loop counters, which live in registers, and exact types for anything stored in bulk (arrays, structs, trace records, file formats), where size is what costs.</p>

<h3 id="sec-portable">What Breaks Between LP64 and LLP64</h3>
<p>Code written on Linux or macOS usually assumes, without saying so, that <code>long</code> is 64 bits and as wide as a pointer. Each of these compiles cleanly on LP64 and fails on Windows x64:</p>
<div class="tbl"><table>
<tr><th>Pattern that works on LP64</th><th>What goes wrong on LLP64</th><th>Portable replacement</th></tr>
<tr><td>A pointer stored in <code>long</code></td><td>Truncated to 32 bits</td><td><code>uintptr_t</code> (see <a href="#/c-widths/tag">Pointer Tagging and uintptr_t</a>)</td></tr>
<tr><td>A byte count summed in <code>long</code> or <code>unsigned long</code></td><td>Both are 32 bits, so a <code>long</code> turns negative past 2 GiB and an <code>unsigned long</code> wraps to a small value past 4 GiB</td><td><code>size_t</code> or <code>uint64_t</code></td></tr>
<tr><td><code>1ul &lt;&lt; 40</code></td><td><code>1ul</code> is 32 bits, so the shift is undefined</td><td><code>1ull &lt;&lt; 40</code>, or <code>UINT64_C(1) &lt;&lt; 40</code></td></tr>
<tr><td><code>printf("%ld", n)</code> for a <code>size_t</code></td><td>Reads 32 of the 64 bits passed</td><td><code>%zu</code></td></tr>
<tr><td>A struct with a <code>long</code> field written to a file</td><td>Different size and offsets</td><td>Exact-width fields</td></tr>
</table></div>
<p><strong>Literal suffixes set a minimum type, not a pointer-sized one.</strong> An integer literal's type is the first type in a list that can hold its value. The suffix picks the list, and so does the base: a hex, octal, or binary literal may also take the unsigned types.</p>
<div class="tbl"><table>
<tr><th>Suffix</th><th>Types tried in order for a decimal literal</th><th>Types tried in order for a hex, octal, or binary literal</th></tr>
<tr><td>none (<code>1</code>)</td><td><code>int</code> → <code>long</code> → <code>long long</code></td><td><code>int</code> → <code>unsigned int</code> → <code>long</code> → <code>unsigned long</code> → <code>long long</code> → <code>unsigned long long</code></td></tr>
<tr><td><code>u</code> (<code>1u</code>)</td><td colspan="2"><code>unsigned int</code> → <code>unsigned long</code> → <code>unsigned long long</code></td></tr>
<tr><td><code>l</code> (<code>1l</code>)</td><td><code>long</code> → <code>long long</code></td><td><code>long</code> → <code>unsigned long</code> → <code>long long</code> → <code>unsigned long long</code></td></tr>
<tr><td><code>ul</code> (<code>1ul</code>)</td><td colspan="2"><code>unsigned long</code> → <code>unsigned long long</code></td></tr>
<tr><td><code>ll</code> (<code>1ll</code>)</td><td><code>long long</code></td><td><code>long long</code> → <code>unsigned long long</code></td></tr>
<tr><td><code>ull</code> (<code>1ull</code>)</td><td colspan="2"><code>unsigned long long</code></td></tr>
<tr><td><code>z</code> (<code>1z</code>, C++23)</td><td>the signed type that matches <code>size_t</code></td><td>that signed type → <code>size_t</code></td></tr>
<tr><td><code>uz</code> (<code>1uz</code>, C++23)</td><td colspan="2"><code>size_t</code></td></tr>
</table></div>
<div class="example"><div class="ex-label">Example · One Value, Different Types</div>
<p>The value 2<sup>32</sup> − 1 written two ways:</p>
<ul>
<li><strong><code>4294967295</code> (decimal)</strong> doesn't fit a 32-bit <code>int</code>, and a decimal literal never tries <code>unsigned int</code>, so it is a <code>long</code> on LP64 and a <code>long long</code> on LLP64 and ILP32.</li>
<li><strong><code>0xFFFFFFFF</code> (hex)</strong> doesn't fit <code>int</code> either, but a hex literal tries <code>unsigned int</code> next, so it is an <code>unsigned int</code> on all three.</li>
</ul>
</div>
<p><strong><code>printf</code> learns its arguments' types only from the format string.</strong> For <code>size_t</code> the format is <code>%zu</code> (<code>%zd</code> for the signed counterpart), which names the type rather than a width, the same idea as <code>PRIu64</code> for <code>uint64_t</code>. MSVC has supported it since Visual Studio 2015, and <code>std::format</code> and <code>std::print</code> take the type from the argument, so the problem doesn't arise there.</p>
<div class="example"><div class="ex-label">Example · printf("%ld") on Each Data Model</div>
<p>Printing a <code>size_t</code> with <code>%ld</code> goes wrong differently on each data model:</p>
<ul>
<li><strong>ILP32:</strong> <code>size_t</code> is <code>unsigned int</code>, the same width as <code>long</code>, but the types still don't match.</li>
<li><strong>LP64:</strong> <code>size_t</code> is <code>unsigned long</code>, so the digits come out right unless bit 63 is set, which prints a negative number.</li>
<li><strong>LLP64:</strong> the full 64-bit value is passed in an 8-byte slot, and <code>%ld</code> reads only its low 32 bits as a signed <code>long</code>. A size of 6 GiB is 0x180000000, its low half is 0x80000000, and it prints as −2147483648.</li>
</ul>
</div>
<p>Any mismatch between a format and its argument's type is undefined behavior, even when the widths agree, and <code>-Wformat</code> (part of <code>-Wall</code>) warns about it.</p>

<h3 id="sec-tag">Pointer Tagging and uintptr_t</h3>
<p><code>size_t</code> and <code>uintptr_t</code> answer different questions. <code>size_t</code> only has to hold the size of the largest single object (more on <a href="#/c-index/sizet">What size_t Is</a>), while <code>uintptr_t</code> must hold a whole pointer, so that a <code>void *</code> converted to it and back compares equal to the original. On flat 32-bit and 64-bit targets any object can be as large as the address space, so the two have the same width, but on a machine where a pointer carries more than an offset into one object, nothing makes them match.</p>
<div class="example"><div class="ex-label">Example · Where size_t and Pointers Differ in Width</div>
<ul>
<li><strong>16-bit x86, large memory model:</strong> a far pointer holds a 16-bit segment and a 16-bit offset, 32 bits, reaching 1 MiB as segment × 16 + offset. No single object may cross out of its 64 KiB segment, so <code>size_t</code> and <code>ptrdiff_t</code> are 16 bits while pointers are 32.</li>
<li><strong>CHERI targets</strong> such as Arm's Morello board make a pointer a 128-bit capability: <code>uintptr_t</code> is 128 bits there, and <code>size_t</code> stays 64.</li>
</ul>
</div>
<p><strong>Why code puts pointers in integers.</strong> glibc's <code>malloc</code> returns 16-byte-aligned blocks on x86-64, so the low 4 bits of every heap address are 0, and code can borrow them for flags as long as it clears them before using the pointer. LLVM's <code>PointerIntPair</code> packs a small integer there, V8 marks small integers versus heap pointers with the low bit, garbage collectors keep mark bits there, and lock-free structures swap a pointer and a flag together with one compare-and-swap.</p>
<div class="example"><div class="ex-label">Example · A Tagged Pointer in a long on Windows x64</div>
<p>The bug is storing the tagged pointer in a <code>long</code>:</p>
<pre><code>long tag_ptr(void* p) { return reinterpret_cast&lt;long&gt;(p) | 1; }</code></pre>
<ul>
<li><strong>The rule.</strong> <code>reinterpret_cast</code> from a pointer produces an integer that holds the address (on flat-address targets, the address itself). A pointer converts only to an integer type large enough to hold it ([expr.reinterpret.cast]/4), so on LLP64 this line is ill-formed.</li>
<li><strong>What compilers do with it on Windows x64:</strong>
<ul>
<li>MSVC accepts it with level-1 warning C4311 ("pointer truncation") and keeps the low 32 bits. With <code>p</code> = 0x000001A34F200040, it returns 0x4F200041, and the 0x1A3 above bit 31 is gone. The build succeeds unless warnings are errors (<code>/WX</code>).</li>
<li>Clang targeting MSVC (<code>x86_64-pc-windows-msvc</code>) also accepts it, with a <code>-Wvoid-pointer-to-int-cast</code> warning.</li>
<li>GCC and Clang targeting MinGW-w64 reject it with an error.</li>
</ul></li>
<li><strong>On LP64 it compiles without a word,</strong> because <code>long</code> is 64 bits there. That is how this code arrives on Windows from Linux.</li>
<li><strong>Converting back makes it worse.</strong> MSVC turns a <code>long</code> back into a pointer with <code>movsxd</code>, a sign extension. If bit 31 of the truncated value is set, the pointer comes back as 0xFFFFFFFF'xxxxxxxx, a kernel-range address.</li>
</ul>
</div>
<p><strong>The fix</strong> is <code>std::uintptr_t</code> from <code>&lt;cstdint&gt;</code>:</p>
<pre><code>#include &lt;cstdint&gt;

std::uintptr_t tag_ptr(void* p) { return reinterpret_cast&lt;std::uintptr_t&gt;(p) | 1; }
void* untag(std::uintptr_t t) { return reinterpret_cast&lt;void*&gt;(t &amp; ~std::uintptr_t{1}); }</code></pre>
<p>This works because <code>uintptr_t</code> is defined by the one property tagging needs, the round trip: <code>void *</code> to <code>uintptr_t</code> and back gives the original pointer. It promises no exact size, only enough bits for that. It is optional, like the exact-width types, so on a platform with no suitable integer type it doesn't exist, and code using it fails to compile, which is better than silent truncation. <code>long long</code> isn't a fix, because its only promise is "at least 64 bits", with no tie to pointer size. It holds a pointer on ILP32, LP64, and LLP64 only by coincidence, it is too narrow on CHERI, and it is signed, so the round trip through it relies on implementation-defined conversions.</p>
<div class="example"><div class="ex-label">Example · Untagging a Pointer With Three Masks</div>
<p>On LP64, let <code>t</code> be a tagged pointer holding 0x00007F3A1C200041, so the original pointer is 0x00007F3A1C200040.</p>
<p><code>~std::uintptr_t{1}</code> is 0xFFFFFFFFFFFFFFFE, and <code>t &amp;</code> it gives 0x00007F3A1C200040, the original pointer. Every value is an <code>unsigned long</code>, so no conversion happens anywhere, and the braces reject a narrowing mistake such as <code>std::uintptr_t{-1}</code>.</p>
<p>Shorter masks depend on conversion rules:</p>
<ul>
<li><strong><code>t &amp; ~1u</code> is wrong.</strong> <code>1u</code> is a 32-bit <code>unsigned int</code>, so <code>~1u</code> is 0xFFFFFFFE. The usual arithmetic conversions turn it into <code>unsigned long</code> by value, which zero-extends it to 0x00000000FFFFFFFE. The result is 0x1C200040, with bits 32 to 47 wiped, and the program crashes when it uses the pointer. GCC 15 compiles it to a single 32-bit <code>and eax, 4294967294</code>, since writing <code>eax</code> clears the upper half of <code>rax</code>.</li>
<li><strong><code>t &amp; ~1</code> works, but only by luck.</strong> <code>~1</code> is the <code>int</code> −2. Converting it to <code>unsigned long</code> (modulo 2<sup>64</sup>) gives 0xFFFFFFFFFFFFFFFE, the same bits a sign extension would give.</li>
<li><strong><code>~std::uintptr_t{1}</code></strong> builds the mask at the right width from the start and depends on neither rule. GCC compiles it, and <code>~1</code>, to <code>and rax, -2</code>.</li>
</ul>
</div>

<p class="refs">References: ISO/IEC 9899:2018 (C17), sections 5.2.4.2.1 (sizes of integer types), 6.2.5 (types), 6.3.1.1 (integer promotions), 6.5.3.4 (<code>sizeof</code>), 6.7.2.1 (bit-fields), 7.19 (<code>&lt;stddef.h&gt;</code>), 7.20 (<code>&lt;stdint.h&gt;</code>), and 7.21.6.1 (<code>fprintf</code>) · ISO/IEC 14882:2020 (C++20), [basic.fundamental], [conv.rank], [conv.prom], [expr.sizeof], [expr.reinterpret.cast], [class.bit], [numeric.limits], and [cstdint.syn] · ISO/IEC 14882:2024 (C++23), [lex.icon] (integer literal types) · ISO/IEC 9899:2024 (C23), the <code>&lt;limits.h&gt;</code> width macros · Microsoft Learn, <code>BITMAPINFOHEADER</code> structure, compiler warning C4311, "Abstract Data Models" (64-bit Windows), and "Integer conversions" and "Bitwise shift operators" (Microsoft-specific behavior) · R. Watson et al., <em>CHERI C/C++ Programming Guide</em> (UCAM-CL-TR-947) · H. J. Lu et al., <em>System V Application Binary Interface, AMD64 Architecture Processor Supplement</em>, fundamental types · Texas Instruments, <em>TMS320C28x Optimizing C/C++ Compiler User's Guide</em> (SPRU514), data types · glibc and musl <code>stdint.h</code> · MSVC 19 latest, Clang 21.1, and GCC 15.2 behavior on the <code>tag_ptr</code> and mask examples checked on Compiler Explorer · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., Appendix A (operand types and sizes)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A cache model declares its partial-tag array with the wrong type. How much memory does the array take, and how many host cache lines does one set lookup touch, before and after the fix?</p><p>Given:</p><ul><li>Modeled cache: the L3 of one AMD Zen 4 CCD, 32 MiB, 16-way set-associative, 64 B lines</li><li>One partial tag stored per modeled line, in an array ordered by set, with a set's 16 tags next to each other</li><li>The tags fit in 16 bits</li><li>Before the fix, each tag is an <code>int_fast16_t</code>. After the fix, each is a <code>uint16_t</code>.</li><li>Host: Linux on x86-64 with glibc, 64 B cache lines, 1 MiB L2 per core</li><li>The tag array starts on a 64 B boundary</li><li>A lookup reads all 16 tags of one set</li></ul>`,
        a: `<ol class="steps"><li><strong>Number of tags.</strong> There is one tag per modeled line, so count the lines in 32 MiB.<div class="math chain"><span>\\(\\displaystyle L = 32\\ \\text{MiB} \\times \\frac{1{,}048{,}576\\ \\text{B}}{1\\ \\text{MiB}} \\times \\frac{1\\ \\text{line}}{64\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 524{,}288\\ \\text{lines} \\)</span></div></li><li><strong>Width of each type.</strong> <code>int_fast16_t</code> is <code>long</code> on any 64-bit glibc target, 8 B. <code>uint16_t</code> is exactly 2 B.</li><li><strong>Footprint before.</strong> Multiply the tag count by 8 B per tag.<div class="math chain"><span>\\(\\displaystyle F_{\\text{fast}} = 524{,}288\\ \\text{tags} \\times \\frac{8\\ \\text{B}}{1\\ \\text{tag}} \\)</span><span>\\(\\displaystyle = 4{,}194{,}304\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{4}\\ \\textbf{MiB} \\)</span></div></li><li><strong>Footprint after.</strong> The same count at 2 B per tag.<div class="math chain"><span>\\(\\displaystyle F_{16} = 524{,}288\\ \\text{tags} \\times \\frac{2\\ \\text{B}}{1\\ \\text{tag}} \\)</span><span>\\(\\displaystyle = 1{,}048{,}576\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{1}\\ \\textbf{MiB} \\)</span></div></li><li><strong>Bytes per lookup.</strong> A lookup reads one set's 16 tags, which sit next to each other.<div class="math chain"><span>\\(\\displaystyle B_{\\text{fast}} = 16\\ \\text{tags} \\times \\frac{8\\ \\text{B}}{1\\ \\text{tag}} \\)</span><span>\\(\\displaystyle = 128\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle B_{16} = 16\\ \\text{tags} \\times \\frac{2\\ \\text{B}}{1\\ \\text{tag}} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div></li><li><strong>Host lines per lookup.</strong> Before the fix, each set starts at a multiple of 128 B, so it covers exactly two aligned 64 B lines.<div class="math chain"><span>\\(\\displaystyle N_{\\text{fast}} = 128\\ \\text{B} \\times \\frac{1\\ \\text{line}}{64\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{2}\\ \\textbf{lines} \\)</span></div>After the fix, each set starts at a multiple of 32 B, and 32 B divides 64 B, so a set never straddles a line boundary: <strong>1 line</strong>, half of it used.</li><li><strong>What it shows.</strong> The fix cuts the array from 4 times the host's 1 MiB L2 to the size of that L2, and halves the lines each lookup touches. The 8 B type made no single operation faster, because the tag compare is one instruction either way, but it multiplied the data the model drags through the host's caches by 4.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A checkpointing tool for a full-system simulator reports a different checkpoint size on Windows than on Linux. What does the Windows build print, why, and what would it print if the accumulator were a signed <code>long</code>? Give the fix.</p><p>Given:</p><ul><li>Code:<pre><code>unsigned long footprint = 0;
for (size_t r = 0; r &lt; nregions; r++)
    footprint += regions[r].size;          <span class="cm">// size is a size_t</span>
printf("checkpoint: %lu MiB\\n", footprint &gt;&gt; 20);</code></pre></li><li>Regions, summed in this order:<ul><li>Simulated DRAM, bank 0: 4 GiB</li><li>Simulated DRAM, bank 1: 2 GiB</li><li>Device and microarchitectural state: 512 MiB</li></ul></li><li>Linux build: GCC on x86-64 (LP64), prints <code>checkpoint: 6656 MiB</code></li><li>Windows build: MSVC for x64 (LLP64)</li><li>MSVC documents that converting an out-of-range value to a signed integer type keeps the low bits (wraps modulo 2<sup>N</sup>), and that <code>&gt;&gt;</code> on a negative signed value shifts in copies of the sign bit</li></ul><div class="given"><p>For the signed-<code>long</code> variant, the format string is changed to <code>%ld</code> as well.</p></div>`,
        a: `<ol class="steps"><li><strong>Where the types differ.</strong> On LLP64, <code>unsigned long</code> is 32 bits while <code>size_t</code> is 64. Each <code>footprint += size</code> converts <code>footprint</code> to <code>size_t</code>, adds in 64 bits, then converts the sum back to a 32-bit <code>unsigned long</code>, which keeps it modulo 2<sup>32</sup>. The format <code>%lu</code> matches <code>unsigned long</code> on both platforms, so <code>printf</code> is not the bug.</li><li><strong>Total footprint.</strong> The true sum, as Linux computes it in a 64-bit <code>unsigned long</code>:<div class="math chain"><span>\\(\\displaystyle S = 4\\ \\text{GiB} + 2\\ \\text{GiB} + 512\\ \\text{MiB} \\times \\frac{1\\ \\text{GiB}}{1024\\ \\text{MiB}} \\)</span><span>\\(\\displaystyle = 6.5\\ \\text{GiB} \\times \\frac{1{,}073{,}741{,}824\\ \\text{B}}{1\\ \\text{GiB}} \\)</span><span>\\(\\displaystyle = 6{,}979{,}321{,}856\\ \\text{B} \\)</span></div></li><li><strong>What survives on Windows.</strong> Reducing modulo 2<sup>32</sup> after every add gives the same result as reducing the total once, so the first region (exactly 2<sup>32</sup> B) disappears entirely.<div class="math chain"><span>\\(\\displaystyle S_{32} = 6{,}979{,}321{,}856\\ \\text{B} \\bmod 4{,}294{,}967{,}296\\ \\text{B} \\)</span><span>\\(\\displaystyle = 2{,}684{,}354{,}560\\ \\text{B} \\)</span></div></li><li><strong>Printed value.</strong> Shifting right by 20 divides by 1,048,576 B/MiB.<div class="math chain"><span>\\(\\displaystyle P = 2{,}684{,}354{,}560\\ \\text{B} \\times \\frac{1\\ \\text{MiB}}{1{,}048{,}576\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{2560}\\ \\textbf{MiB} \\)</span></div>The Windows build prints <code>checkpoint: 2560 MiB</code>, the bank 1 and state regions only.</li><li><strong>With a signed <code>long</code>.</strong> The 64-bit sums are the same, but each is converted to a 32-bit signed type, which MSVC wraps. The low 32 bits end as 2,684,354,560, above 2<sup>31</sup> − 1, so they read as a negative number.<div class="math chain"><span>\\(\\displaystyle S_{\\text{signed}} = 2{,}684{,}354{,}560\\ \\text{B} - 4{,}294{,}967{,}296\\ \\text{B} \\)</span><span>\\(\\displaystyle = -1{,}610{,}612{,}736\\ \\text{B} \\)</span></div>MSVC's arithmetic shift keeps the sign, and the value is a whole number of MiB, so the shift divides exactly.<div class="math chain"><span>\\(\\displaystyle P_{\\text{signed}} = -1{,}610{,}612{,}736\\ \\text{B} \\times \\frac{1\\ \\text{MiB}}{1{,}048{,}576\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{-1536}\\ \\textbf{MiB} \\)</span></div>With <code>%ld</code> it prints <code>checkpoint: -1536 MiB</code>. On Linux the signed version still prints 6656 MiB, because a 64-bit <code>long</code> holds the sum.</li><li><strong>The fix.</strong> Accumulate in the type of what is being summed, <code>size_t footprint</code>, and print with <code>%zu</code>. Use <code>uint64_t</code> with <code>PRIu64</code> instead if the total must hold even on a 32-bit build, where <code>size_t</code> is 32 bits but a checkpoint file can still pass 4 GiB.</li></ol>`
      }
    ]
  }
},

{
  id: "c-extend",
  region: "clang",
  title: "Narrow Integer Types in 64-Bit Registers",
  sections: [
    { id: "extend", label: "Why Narrow Values Need Extension" },
    { id: "example", label: "Worked Example: A uint16_t Loop on AArch64" },
    { id: "ref", label: "Extension Instructions on AArch64" }
  ],
  body: `
<p>A <code>uint16_t</code> keeps its exact size and range in memory, but a 64-bit core has no 16-bit arithmetic to run it on. In a register it lives in the low bits of a wider one, and the compiler has to keep the bits above it clean. This page covers why that takes extension instructions, walks through a 16-bit loop on AArch64, and lists the extension instructions and where they appear. Why C has narrow types at all, and which widths each platform picks, is on <a href="#/c-widths">C and C++ Integer Widths and Data Models</a>. The same story for array indices on x86-64 is on <a href="#/c-index">size_t, Index Types, and Loop Codegen</a>.</p>

<h3 id="sec-extend">Why Narrow Values Need Extension</h3>
<p>Registers are wider than the narrow type. After arithmetic, the bits above the narrow width can hold a value that the narrow type isn't allowed to have. Before the value is used as a full-width number (compared, used as an index, divided), those upper bits must be made consistent:</p>
<ul>
<li><strong>Zero extension</strong> clears them, for unsigned types, because an unsigned value has no sign bit, so every bit above its width is 0 at any wider width.</li>
<li><strong>Sign extension</strong> fills them with copies of the narrow value's sign bit, for signed types, so a negative value stays negative at the wider width.</li>
</ul>
<div class="example"><div class="ex-label">Example · Extending a 16-Bit −1</div>
<p>The 16-bit pattern 0xFFFF read as an <code>int16_t</code> is −1, because its sign bit, bit 15, is 1.</p>
<ul>
<li><strong>Sign extension</strong> copies that 1 into every higher bit, giving 0xFFFFFFFF at 32 bits and 0xFFFFFFFFFFFFFFFF at 64 bits. Both are still −1.</li>
<li><strong>Zero extension</strong> of the same pattern gives 0x0000FFFF, which is 65,535, the right answer only for a <code>uint16_t</code>.</li>
</ul>
</div>
<p>C itself already works this way. <a href="#/c-syntax/conv">Integer promotion</a> widens a narrow operand to <code>int</code> before any arithmetic, so the arithmetic itself never wraps at 16 bits. Only converting the result back to the narrow type, on assignment, cuts it to the narrow width. In machine terms, that conversion is the extension instruction.</p>
<div class="example"><div class="ex-label">Example · A uint16_t Counter at 65,535</div>
<p>Take a <code>uint16_t i</code> holding 65,535, the largest value it can have.</p>
<ul>
<li><strong><code>i + 1</code></strong> is computed in <code>int</code>, because promotion widens <code>i</code> first. The result is 65,536, a perfectly good <code>int</code>.</li>
<li><strong><code>i = i + 1</code></strong> converts 65,536 back to 16 bits, modulo 65,536, so <code>i</code> becomes 0. That store is where the wraparound happens.</li>
</ul>
</div>
<p>Unsigned wraparound is defined, so the compiler has to produce it. A signed narrow type doesn't escape this, because <code>i++</code> on an <code>int16_t</code> never overflows: promotion makes the addition an <code>int</code> addition, and 32,767 + 1 = 32,768 fits in an <code>int</code>. The out-of-range step is only the conversion back to 16 bits, and converting an out-of-range value to a signed type is implementation-defined (C17 6.3.1.3), not undefined. GCC and Clang define it as wrapping modulo 2<sup>16</sup>, so they emit the extension every iteration (<code>sxth</code> instead of <code>uxth</code>), just as for <code>uint16_t</code>. The freedom from undefined overflow that lets a compiler drop extensions applies only to types at least as wide as <code>int</code>, such as an <code>int</code> counter used as a 64-bit index (<a href="#/c-index">size_t, Index Types, and Loop Codegen</a>).</p>

<h3 id="sec-example">Worked Example: A uint16_t Loop on AArch64</h3>
<p>A loop counter is the most common place a narrow type meets a 64-bit register: it is incremented every iteration and used as an index, so any extension it needs runs every iteration too.</p>
<div class="example"><div class="ex-label">Example · A uint16_t Sum Loop, Translated Directly</div>
<p>Here is a loop with a 16-bit counter <code>i</code> and a 16-bit bound <code>n</code>, summing the <code>uint32_t</code> array <code>a</code> into <code>s</code>:</p>
<pre><code>uint32_t sum(uint32_t *a, uint16_t n) {
    uint32_t s = 0;
    for (uint16_t i = 0; i != n; i++) s += a[i];
    return s;
}</code></pre>
<p>A direct translation into AArch64, keeping every step the C code asks for:</p>
<pre><code><span class="cm">// AArch64: x0 = a, w1 = n</span>
sum:
    uxth  w1, w1              <span class="cm">// n = zero-extend the 16-bit argument</span>
    mov   w8, #0              <span class="cm">// s = 0</span>
    mov   w9, #0              <span class="cm">// i = 0</span>
    cbz   w1, .done
.loop:
    ldr   w10, [x0, w9, uxtw #2]  <span class="cm">// a[i]</span>
    add   w8, w8, w10         <span class="cm">// s += a[i]</span>
    add   w9, w9, #1          <span class="cm">// i + 1 in a 32-bit reg: 0x0000FFFF -> 0x00010000</span>
    uxth  w9, w9              <span class="cm">// wrap: keep low 16 bits -> 0x00000000</span>
    cmp   w9, w1
    b.ne  .loop
.done:
    mov   w0, w8
    ret</code></pre>
<ul>
<li><strong><code>x0</code> and <code>w0</code> are the same register.</strong> <code>x0</code> names all 64 bits and <code>w0</code> the low 32. Writing a <code>w</code> register zeroes the upper 32 bits of the <code>x</code> register, so a 32-bit result never leaves stale bits above it.</li>
<li><strong>AArch64 has no 16-bit registers.</strong> A <code>uint16_t</code> keeps its exact 16-bit size and range in memory, but in the core it lives in the low half of a 32-bit <code>w</code> register, and the code has to keep the upper 16 bits zero.</li>
<li><strong>Arguments.</strong> <code>a</code> arrives in <code>x0</code> and <code>n</code> in <code>w1</code>. <code>uxth w1, w1</code> is needed because AAPCS64, the standard Arm procedure call standard, doesn't promise that the caller cleared the upper bits of an argument narrower than 32 bits. Apple's arm64 ABI does make the caller extend such arguments to 32 bits, so on Apple platforms this instruction disappears.</li>
<li><strong><code>cbz</code></strong> is "compare and branch if zero" (<code>cbnz</code> branches if not zero). It doesn't change the condition flags. Here it skips the loop when <code>n</code> is 0.</li>
<li><strong><code>[x0, w9, uxtw #2]</code></strong> computes the address <code>x0 + (zero_extend(w9) &lt;&lt; 2)</code>.
<ul>
<li>The index <code>w9</code> is what gets zero-extended to 64 bits, not the base address in <code>x0</code>.</li>
<li><code>#2</code> shifts left by 2 (multiplies by 4) to turn the element index into a byte offset, because each <code>uint32_t</code> is 4 bytes. In a load, the shift must be 0 or the log<sub>2</sub> of the access size.</li>
<li>In Arm syntax the modifier comes after the register it modifies (<code>Rm, extend #amount</code>), and the order matches the hardware: extend first, then shift.</li>
</ul></li>
<li><strong><code>uxth w9, w9</code></strong> is the wraparound. <code>i</code> is a local <code>uint16_t</code>, not an argument. When it is 0xFFFF, the 32-bit add gives 0x00010000. <code>uxth</code> keeps bits 0 to 15 (0x0000) and clears bit 16 and up, which gives 0, as C requires.</li>
</ul>
</div>
<div class="example"><div class="ex-label">Example · Register x9 at the Wraparound</div>
<p>The figure follows <code>x9</code>, which holds <code>i</code>, through the iteration where <code>i</code> is 0xFFFF. The top row is after <code>add w9, w9, #1</code>, and the bottom row is after <code>uxth w9, w9</code>. The highlighted field holds bit 16, the bit the extension has to clear.</p>
<div class="tbl"><svg viewBox="0 0 700 210" role="img" aria-label="Register x9 before and after uxth. x9 is 64 bits wide, and w9 is its low 32 bits. After add w9, w9, #1 with i equal to 0xFFFF, bits 63 to 32 are 0, bits 31 to 16 hold 0x0001, so bit 16 is set, and bits 15 to 0 are 0x0000. After uxth w9, w9, bits 31 to 16 are cleared to 0x0000, so the register holds 0, the wrapped uint16_t value." style="max-width:700px">
<g style="fill:none;stroke:var(--muted);stroke-width:1.2">
<path d="M190,28 v-6 h500 v6"/><path d="M430,56 v-6 h260 v6"/>
</g>
<g style="fill:var(--muted);font-family:var(--mono);font-size:12px;text-anchor:middle">
<text x="440" y="16">x9 (64 bits)</text><text x="560" y="44">w9 (low 32 bits)</text>
<text x="310" y="200">bits 63–32</text><text x="495" y="200">bits 31–16</text><text x="625" y="200">bits 15–0</text>
</g>
<g style="fill:var(--surface);stroke:var(--muted);stroke-width:1.2">
<rect x="190" y="66" width="240" height="40"/><rect x="560" y="66" width="130" height="40"/>
<rect x="190" y="136" width="240" height="40"/><rect x="430" y="136" width="130" height="40"/><rect x="560" y="136" width="130" height="40"/>
</g>
<rect x="430" y="66" width="130" height="40" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<g style="fill:var(--ink);font-family:var(--mono);font-size:13px;text-anchor:middle">
<text x="310" y="91">0x00000000</text><text x="495" y="91">0x0001</text><text x="625" y="91">0x0000</text>
<text x="310" y="161">0x00000000</text><text x="495" y="161">0x0000</text><text x="625" y="161">0x0000</text>
</g>
<g style="font-family:var(--mono);font-size:12px;text-anchor:end">
<text x="178" y="83" style="fill:var(--ink)">add w9, w9, #1</text><text x="178" y="99" style="fill:var(--muted)">bit 16 is set</text>
<text x="178" y="153" style="fill:var(--ink)">uxth w9, w9</text><text x="178" y="169" style="fill:var(--muted)">i wraps to 0</text>
</g>
</svg></div>
</div>
<p><strong>What the optimizer does.</strong> In <code>sum()</code>, the compiler can prove that <code>i</code> never passes <code>n</code>, which is at most 0xFFFF, so <code>i</code> never wraps and the <code>uxth</code> inside the loop can go. GCC 15 at <code>-O2</code> zero-extends <code>n</code> once on entry (as <code>ands w1, w1, 65535</code>) and turns the loop into a pointer walk with no extension at all, and Clang 21 also vectorizes it. The compiler has to keep the extension when it can't prove the counter stays in range, for example a <code>uint16_t</code> counter that runs until some unrelated condition, like the sentinel loop below.</p>
<div class="example"><div class="ex-label">Example · sum() After the Optimizer</div>
<p>GCC 15 at <code>-O2</code> for AArch64 keeps the loop scalar but takes the extension out of it:</p>
<pre><code><span class="cm">// AArch64: x0 = a, w1 = n</span>
sum:
    ands  w1, w1, 65535       <span class="cm">// zero-extend n once, and set Z if n is 0</span>
    beq   .L4                 <span class="cm">// n == 0: return 0</span>
    mov   x2, x0              <span class="cm">// p = a</span>
    add   x1, x0, w1, uxtw 2  <span class="cm">// end = a + n * 4 bytes</span>
    mov   w0, 0               <span class="cm">// s = 0</span>
.L3:
    ldr   w3, [x2], 4         <span class="cm">// load *p, then p += 4</span>
    add   w0, w0, w3          <span class="cm">// s += *p</span>
    cmp   x2, x1
    bne   .L3                 <span class="cm">// until p == end</span>
    ret
.L4:
    mov   w0, 0
    ret</code></pre>
<ul>
<li><strong>There is no <code>i</code> anymore.</strong> Since <code>i</code> never wraps, <code>a[i]</code> is always <code>a + 4*i</code>, so the compiler replaces the 16-bit counter with a 64-bit pointer <code>p</code> and compares it with an end pointer computed once. Nothing in the loop is 16 bits wide, so nothing needs extending.</li>
<li><strong><code>[x2], 4</code></strong> is post-index addressing. The load reads from <code>x2</code> and then adds 4 to <code>x2</code>, so one instruction does both the load and the pointer step.</li>
<li>The loop body drops from 6 instructions in the direct translation to 4.</li>
</ul>
<p>Clang 21 at <code>-O2</code> also vectorizes the loop. GCC 15 does the same only at <code>-O3</code>.</p>
<pre><code><span class="cm">// AArch64: x0 = a, w1 = n</span>
sum:
    tst   w1, #0xffff         <span class="cm">// n == 0?</span>
    b.eq  .LBB0_3
    and   w8, w1, #0xffff     <span class="cm">// n, zero-extended once</span>
    and   x9, x1, #0xffff     <span class="cm">// n as a 64-bit count</span>
    cmp   w8, #8
    b.hs  .LBB0_4             <span class="cm">// n &gt;= 8: vector loop</span>
    mov   x10, xzr            <span class="cm">// n &lt; 8: scalar loop from element 0</span>
    mov   w8, wzr             <span class="cm">// s = 0</span>
    b     .LBB0_7
.LBB0_3:
    mov   w8, wzr
    mov   w0, w8
    ret
.LBB0_4:
    movi  v0.2d, #0000000000000000  <span class="cm">// two accumulators, 4 lanes each</span>
    movi  v1.2d, #0000000000000000
    and   x10, x9, #0xfff8    <span class="cm">// n rounded down to a multiple of 8</span>
    add   x8, x0, #16         <span class="cm">// x8 = a + 16 bytes</span>
    mov   x11, x10            <span class="cm">// elements left for the vector loop</span>
.LBB0_5:
    ldp   q2, q3, [x8, #-16]  <span class="cm">// load 8 elements into two 128-bit registers</span>
    subs  x11, x11, #8
    add   x8, x8, #32         <span class="cm">// advance 8 elements</span>
    add   v0.4s, v2.4s, v0.4s <span class="cm">// 4 lane-wise adds</span>
    add   v1.4s, v3.4s, v1.4s <span class="cm">// 4 more, independent of the line above</span>
    b.ne  .LBB0_5
    add   v0.4s, v1.4s, v0.4s <span class="cm">// combine the two accumulators</span>
    cmp   x10, x9
    addv  s0, v0.4s           <span class="cm">// add the 4 lanes into one sum</span>
    fmov  w8, s0              <span class="cm">// copy it to a general register</span>
    b.eq  .LBB0_9             <span class="cm">// n was a multiple of 8: done</span>
.LBB0_7:                      <span class="cm">// scalar loop for the last n % 8 elements</span>
    add   x11, x0, x10, lsl #2  <span class="cm">// p = &amp;a[first leftover]</span>
    sub   x9, x9, x10         <span class="cm">// leftover count</span>
.LBB0_8:
    ldr   w10, [x11], #4
    subs  x9, x9, #1
    add   w8, w10, w8
    b.ne  .LBB0_8
.LBB0_9:
    mov   w0, w8
    ret</code></pre>
<ul>
<li><strong>8 elements per iteration.</strong> <code>ldp</code> loads two 128-bit <code>q</code> registers, each holding 4 <code>uint32_t</code> lanes. The <code>.4s</code> suffix means 4 lanes of 32 bits.</li>
<li><strong>Two accumulators.</strong> <code>v0</code> and <code>v1</code> collect alternate groups of 4, so the two vector adds don't depend on each other and can issue in the same cycle. With one accumulator, every add would wait for the one before it.</li>
<li><strong>Reordering the sum is exact.</strong> 32-bit unsigned addition wraps mod 2<sup>32</sup> and is associative, so adding in lanes and combining at the end gives the same result as the source order. A <code>float</code> sum would need <code>-ffast-math</code> to allow this.</li>
<li><strong>The no-wrap proof is what allows it.</strong> The compiler knows before the loop starts that it runs exactly <code>n</code> times over consecutive elements, so it can split the work into groups of 8 plus a remainder. The sentinel loop below has no known trip count, so neither compiler can do this.</li>
<li><strong><code>fmov w8, s0</code></strong> copies the 32 bits as they are from the SIMD register file to a general register. It doesn't convert anything to floating point.</li>
<li>The remainder loop for the last <code>n % 8</code> elements is the same pointer walk as GCC's, again with no extension.</li>
</ul>
</div>
<div class="example"><div class="ex-label">Example · GCC 15 Keeps the Wrap in a Sentinel Loop</div>
<p>This loop stops when it finds the value <code>stop</code> in <code>a</code>, so nothing bounds <code>i</code> and the compiler can't rule out a wrap:</p>
<pre><code>for (uint16_t i = 0; a[i] != stop; i++) s += a[i];</code></pre>
<p>GCC 15 at <code>-O2</code> for AArch64, with <code>s</code> in <code>w0</code>, <code>stop</code> in <code>w1</code>, <code>i</code> in <code>w3</code>, and <code>a</code> in <code>x4</code>:</p>
<pre><code>.L9:
    add   w0, w0, w2          <span class="cm">// s += a[i]</span>
    add   w2, w3, 1           <span class="cm">// i + 1</span>
    and   w3, w2, 65535       <span class="cm">// wrap i to 16 bits (the same operation as uxth)</span>
    ubfiz x2, x2, 2, 16       <span class="cm">// byte offset = low 16 bits of i + 1, shifted left by 2</span>
    ldr   w2, [x4, x2]        <span class="cm">// a[i]</span>
    cmp   w2, w1
    bne   .L9</code></pre>
<p>The <code>and</code> runs every iteration, because only it turns 0x10000 back into 0.</p>
</div>
<p>Compilers often print the extension as <code>and</code> with 0xFF or 0xFFFF instead of <code>uxtb</code> or <code>uxth</code>. The result is the same. With a counter as wide as the register, the extension isn't needed at all. That holds for <code>uint32_t</code>, and for <code>uint_fast16_t</code> on glibc (64 bits) and musl (32 bits). On Apple platforms, <code>uint_fast16_t</code> is 16 bits, so it doesn't help there.</p>
<p>x86-64 differs in one way. It does have 16-bit and 8-bit registers (<code>ax</code>, <code>al</code>), but writing one leaves the rest of the 64-bit register unchanged, so the result depends on the old value. Compilers avoid that partial-register write and use <code>movzx</code> or <code>movsx</code>, x86's zero and sign extensions, in the same places AArch64 uses <code>uxth</code> and <code>sxth</code>.</p>

<h3 id="sec-ref">Extension Instructions on AArch64</h3>
<div class="tbl"><table>
<tr><th>Instruction</th><th>What it does</th><th>Register forms and why</th></tr>
<tr><td><code>uxtb w0, w0</code>, <code>uxth w0, w0</code></td><td>Zero-extend a byte or a halfword</td><td>Writing a <code>w</code> register clears bits 32 to 63, so <code>uxtb w0, w0</code> zero-extends a byte all the way to 64 bits. There is no <code>x</code> form, and none is needed.</td></tr>
<tr><td><code>sxtb</code>, <code>sxth</code>, <code>sxtw</code>, as in <code>sxtb x0, w0</code></td><td>Sign-extend a byte, halfword, or word, by copying the narrow value's top bit into every higher bit</td><td><code>sxtb</code> and <code>sxth</code> have both a <code>w</code> and an <code>x</code> destination form, because a 32-bit sign extension doesn't reach bits 32 to 63.</td></tr>
<tr><td><code>uxtw</code>, <code>sxtw</code> as operand modifiers</td><td>Extend a 32-bit word to 64 bits inside another instruction</td><td><code>ldr w10, [x0, w9, uxtw #2]</code> above, or <code>add x0, x1, w2, sxtw #3</code>. <code>uxtw</code> is only a modifier, not a standalone instruction. The standalone way to zero-extend <code>w0</code> into <code>x0</code> is <code>mov w0, w0</code>, or any instruction that writes <code>w0</code>.</td></tr>
</table></div>
<ul>
<li><strong>Match the extension to the width.</strong> For a 16-bit value, use <code>uxth</code>, not <code>uxtw</code>: <code>uxtw</code> starts from bit 31, so it would keep whatever sits in bits 16 to 31.</li>
<li><strong>Plain <code>char</code> is implementation-defined.</strong> It is unsigned on AArch64 Linux, and signed on Apple platforms and on x86, so the same source can need a different extension on each. Write <code>signed char</code>, <code>unsigned char</code>, <code>int8_t</code>, or <code>uint8_t</code> when the sign matters.</li>
</ul>
<div class="example"><div class="ex-label">Example · int f(char c) on AArch64 Linux and Apple</div>
<p>Take <code>int f(char c) { return c; }</code>, where <code>c</code> arrives in <code>w0</code> and the result goes back in <code>w0</code>.</p>
<ul>
<li><strong>AArch64 Linux:</strong> <code>char</code> is unsigned, so the compiler zero-extends with <code>uxtb</code>, printed as <code>and w0, w0, #0xff</code>.</li>
<li><strong>Apple platforms:</strong> <code>char</code> is signed, so the value needs a sign extension (<code>sxtb</code>) instead. Apple's ABI makes the caller extend arguments narrower than 32 bits, so the <code>sxtb</code> runs in the caller and <code>f</code> itself compiles to a bare <code>ret</code>.</li>
</ul>
</div>

<p class="refs">References: ISO/IEC 9899:2018 (C17), sections 6.3.1.1 (integer promotions) and 6.3.1.3 (signed and unsigned integers) · Arm, <em>Arm Architecture Reference Manual for A-profile Architecture</em>, the UBFM, SBFM, ADD (extended register), and LDR (register) instruction descriptions · Arm, <em>Procedure Call Standard for the Arm 64-bit Architecture (AAPCS64)</em>, parameter passing · Apple, "Writing ARM64 Code for Apple Platforms" · glibc, musl, and Apple <code>stdint.h</code> · GCC 15.2 and Clang 21.1 <code>-O2</code> output checked on Compiler Explorer · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., Appendix A (operand types and sizes)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace replayer adds a 16-bit displacement to a base address. Which address does the compiled code produce, and which addresses would the wrong extension give?</p><p>Given:</p><ul><li>Source: <code>uint64_t ea(uint64_t base, int16_t disp) { return base + disp; }</code></li><li>Clang 21 at <code>-O2</code> for <code>aarch64-linux-gnu</code>: <code>add x0, x0, w1, sxth</code> then <code>ret</code></li><li>On entry, <code>x0</code> = 0x0000AAAAE3C41F40 (a heap address)</li><li>On entry, <code>w1</code> = 0x1234FF80. AAPCS64 leaves bits 16 to 31 of a 16-bit argument unspecified, and the caller, a hand-written assembly routine, left 0x1234 there.</li><li>Compare two variants: the same source with <code>uint16_t disp</code> (compiled as <code>add x0, x0, w1, uxth</code>), and a hand-written version that uses <code>add x0, x0, w1, sxtw</code></li></ul>`,
        a: `<ol class="steps"><li><strong>What the operand modifier reads.</strong> <code>sxth</code> takes only bits 0 to 15 of <code>w1</code> and ignores the rest, which is why the callee can tolerate whatever the caller left in bits 16 to 31.<div class="math chain"><span>\\(\\displaystyle h = \\texttt{0x1234FF80} \\mathbin{\\&amp;} \\texttt{0xFFFF} \\)</span><span>\\(\\displaystyle = \\texttt{0xFF80} \\)</span></div></li><li><strong>Sign-extend the halfword.</strong> Bit 15 of 0xFF80 is 1, so the value is negative: subtract 2<sup>16</sup> from its unsigned reading.<div class="math chain"><span>\\(\\displaystyle d_{\\text{s}} = 65{,}408\\ \\text{B} - 65{,}536\\ \\text{B} \\)</span><span>\\(\\displaystyle = -128\\ \\text{B} \\)</span></div></li><li><strong>The address.</strong> Add the extended displacement to the 64-bit base.<div class="math chain"><span>\\(\\displaystyle A_{\\text{sxth}} = \\texttt{0x0000AAAAE3C41F40} - 128\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x0000AAAAE3C41EC0}} \\)</span></div>This is what C asks for: an <code>int16_t</code> of −128 added to the base.</li><li><strong>Variant with <code>uint16_t</code>.</strong> <code>uxth</code> reads the same 16 bits but fills the upper bits with zeros, so 0xFF80 means +65,408 B.<div class="math chain"><span>\\(\\displaystyle A_{\\text{uxth}} = \\texttt{0x0000AAAAE3C41F40} + 65{,}408\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x0000AAAAE3C51EC0}} \\)</span></div>That is correct for a <code>uint16_t</code> source, but replaying a trace that stored −128 B as a <code>uint16_t</code> lands 64 KiB too high.</li><li><strong>Variant with <code>sxtw</code>.</strong> <code>sxtw</code> reads all 32 bits of <code>w1</code>, including the caller's leftover 0x1234. Bit 31 is 0, so the word is positive.<div class="math chain"><span>\\(\\displaystyle d_{\\text{w}} = \\texttt{0x1234FF80} \\)</span><span>\\(\\displaystyle = 305{,}463{,}168\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle A_{\\text{sxtw}} = \\texttt{0x0000AAAAE3C41F40} + 305{,}463{,}168\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x0000AAAAF5F91EC0}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle d_{\\text{w}} = 305{,}463{,}168\\ \\text{B} \\times \\frac{1\\ \\text{MiB}}{1{,}048{,}576\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx 291.3\\ \\text{MiB} \\)</span></div>That lands about 291 MiB past the base, in whatever happens to be mapped there.</li><li><strong>What it shows.</strong> The extension has to match both the width and the signedness of the C type. A wider extension than the type picks up bits the ABI never promised, and the wrong signedness turns a small backward step into a jump of nearly 64 KiB forward.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>One C function compiles to different code for AArch64 Linux and for Apple silicon. Explain each version, and say what would change if the function returned <code>long</code>.</p><p>Given:</p><ul><li>Source: <code>int f(char c) { return c; }</code></li><li>Clang 21 at <code>-O2</code> for <code>aarch64-linux-gnu</code>: <code>and w0, w0, #0xff</code> then <code>ret</code></li><li>Clang 21 at <code>-O2</code> for <code>arm64-apple-macos</code>: <code>ret</code> alone</li><li>On Linux the code follows AAPCS64. On Apple platforms it follows Apple's arm64 ABI.</li></ul>`,
        a: `<p>Two things differ, not one: plain <code>char</code> is unsigned on AArch64 Linux and signed on Apple platforms, and the two ABIs disagree on who extends a narrow argument.</p>
<p>On Linux, AAPCS64 leaves bits 8 to 31 of <code>w0</code> unspecified for a <code>char</code> argument. Returning it as an <code>int</code> requires the value 0 to 255, so the callee zero-extends with <code>and w0, w0, #0xff</code>, which is the same operation as <code>uxtb w0, w0</code>.</p>
<p>On Apple platforms, the ABI makes the caller sign- or zero-extend any argument narrower than 32 bits to 32 bits. <code>char</code> is signed there, so <code>w0</code> already holds the sign-extended <code>int</code> value, and the function is just <code>ret</code>. A hand-written caller in assembly that skipped the extension would break this function on Apple, but not on Linux.</p>
<p>Returning <code>long</code> needs 64 bits. On Linux the zero extension already covers it, because writing <code>w0</code> clears bits 32 to 63, and Clang 21 emits <code>and x0, x0, #0xff</code>. On Apple the caller's extension reaches only bit 31, so the callee must sign-extend from 32 to 64 bits with <code>sxtw x0, w0</code>. For <code>unsigned char</code> it would be <code>mov w0, w0</code>, the standalone zero extension from 32 bits, since <code>uxtw</code> exists only as an operand modifier.</p>
<p>So where an extension appears depends on the type's signedness, the platform's <code>char</code>, and the ABI's split of work between caller and callee. When comparing instruction counts across platforms, check all three before blaming the compiler.</p>`
      },
      {
        q: `<p>A trace scanner walks an array until a sentinel with a <code>uint16_t</code> counter. GCC and Clang produce different loops. Find each loop's bound in cycles per iteration and its run time, and say what a 32-bit counter would give.</p><p>Given:</p><ul><li>Source: <code>for (uint16_t i = 0; a[i] != stop; i++) s += a[i];</code> with <code>uint32_t *a</code></li><li>The sentinel is at index 40,000, so the loop runs 40,000 iterations and <code>i</code> never wraps</li><li>GCC 15 <code>-O2</code> loop body, 7 instructions:<pre><code>add   w0, w0, w2
add   w2, w3, 1
and   w3, w2, 65535
ubfiz x2, x2, 2, 16
ldr   w2, [x4, x2]
cmp   w2, w1
bne   .L9</code></pre></li><li>Clang 21 <code>-O2</code> loop body, 6 instructions:<pre><code>add   w10, w10, #1
add   w8, w9, w8
and   x11, x10, #0xffff
ldr   w9, [x0, x11, lsl #2]
cmp   w9, w1
b.ne  .LBB1_3</code></pre></li><li>Host: AWS Graviton4 (Arm Neoverse V2) at 2.8 GHz</li><li>The core sustains at most 6 instructions/cycle in this loop (its decode width)</li><li><code>add</code>, <code>and</code>, and <code>ubfiz</code> have 1-cycle latency</li><li>Every load hits the L1D, and loads are pipelined, so load latency is hidden unless a load is on a loop-carried chain</li><li>The loop branch is always predicted correctly. Ignore loop entry and exit.</li></ul>`,
        a: `<ol class="steps"><li><strong>Two bounds.</strong> A loop runs no faster than its longest loop-carried dependency chain allows, and no faster than the core can push its instructions through. The time per iteration is the larger of the two.</li><li><strong>GCC's loop-carried chains.</strong> The counter lives in <code>w3</code>. Each iteration computes <code>w2 = w3 + 1</code>, then <code>w3 = w2 &amp; 0xFFFF</code>, and the next iteration starts from that <code>w3</code>. The mask sits on the counter's chain. The load's address comes from the counter, but nothing the load produces feeds back into the address, so the load is off the chain. The sum <code>w0</code> is a 1-cycle chain of its own.<div class="math chain"><span>\\(\\displaystyle T_{\\text{rec,GCC}} = \\frac{1\\ \\text{cycle}}{1\\ \\text{add}} + \\frac{1\\ \\text{cycle}}{1\\ \\text{and}} \\)</span><span>\\(\\displaystyle = \\frac{2\\ \\text{cycles}}{1\\ \\text{iteration}} \\)</span></div></li><li><strong>GCC's instruction bound.</strong><div class="math chain"><span>\\(\\displaystyle T_{\\text{issue,GCC}} = \\frac{7\\ \\text{instructions}}{1\\ \\text{iteration}} \\times \\frac{1\\ \\text{cycle}}{6\\ \\text{instructions}} \\)</span><span>\\(\\displaystyle \\approx \\frac{1.17\\ \\text{cycles}}{1\\ \\text{iteration}} \\)</span></div>The chain is longer, so GCC's loop takes <strong>2 cycles per iteration</strong>.</li><li><strong>Clang's chains.</strong> Clang keeps the counter unmasked in <code>w10</code> and masks a copy into <code>x11</code> only for the address. The masked value never feeds back, so the counter's chain is one <code>add</code>. Letting <code>w10</code> run past 0xFFFF is legal, because only its low 16 bits are ever used, and 2<sup>32</sup> is a multiple of 2<sup>16</sup>, so those bits wrap correctly.<div class="math chain"><span>\\(\\displaystyle T_{\\text{rec,Clang}} = \\frac{1\\ \\text{cycle}}{1\\ \\text{iteration}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{issue,Clang}} = \\frac{6\\ \\text{instructions}}{1\\ \\text{iteration}} \\times \\frac{1\\ \\text{cycle}}{6\\ \\text{instructions}} \\)</span><span>\\(\\displaystyle = \\frac{1\\ \\text{cycle}}{1\\ \\text{iteration}} \\)</span></div>Both bounds agree: <strong>1 cycle per iteration</strong>.</li><li><strong>Run times.</strong><div class="math chain"><span>\\(\\displaystyle t_{\\text{GCC}} = 40{,}000\\ \\text{iterations} \\times \\frac{2\\ \\text{cycles}}{1\\ \\text{iteration}} \\)</span><span>\\(\\displaystyle = 80{,}000\\ \\text{cycles} \\times \\frac{1\\ \\text{s}}{2.8 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx 2.857 \\times 10^{-5}\\ \\text{s} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{28.6}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t_{\\text{Clang}} = 40{,}000\\ \\text{iterations} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{iteration}} \\)</span><span>\\(\\displaystyle = 40{,}000\\ \\text{cycles} \\times \\frac{1\\ \\text{s}}{2.8 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx 1.429 \\times 10^{-5}\\ \\text{s} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{14.3}\\ \\boldsymbol{\\mu}\\textbf{s} \\)</span></div></li><li><strong>A 32-bit counter.</strong> With <code>uint32_t i</code>, no mask is needed. The loop becomes <code>add</code> (counter), <code>ldr w9, [x0, w10, uxtw #2]</code>, <code>add</code> (sum), <code>cmp</code>, and the branch: a 1-cycle counter chain and 5 instructions.<div class="math chain"><span>\\(\\displaystyle T_{\\text{issue,32}} = \\frac{5\\ \\text{instructions}}{1\\ \\text{iteration}} \\times \\frac{1\\ \\text{cycle}}{6\\ \\text{instructions}} \\)</span><span>\\(\\displaystyle \\approx \\frac{0.83\\ \\text{cycles}}{1\\ \\text{iteration}} \\)</span></div>The chain still sets the pace at 1 cycle per iteration, the same 14.3 µs as Clang's loop. It is not faster in this model, but it no longer depends on the compiler moving the mask off the chain. Note that the meaning changes too: a <code>uint32_t</code> counter that misses the sentinel reads past index 65,535 instead of wrapping back to <code>a[0]</code>.</li><li><strong>What it shows.</strong> An extension costs an instruction slot everywhere, but it costs latency only when it sits on a loop-carried chain. GCC put it there and doubled the time. Clang kept it off the chain.</li></ol>`
      }
    ]
  }
},

{
  id: "c-index",
  region: "clang",
  title: "size_t, Index Types, and Loop Codegen",
  sections: [
    { id: "sizet", label: "What size_t Is" },
    { id: "overflow", label: "Signed and Unsigned Overflow" },
    { id: "address", label: "An Index Becomes a 64-Bit Address" },
    { id: "signed", label: "Signed Indices in Loops" },
    { id: "unsigned", label: "Why a 32-Bit Unsigned Index Costs Optimizations" },
    { id: "prove", label: "When the Compiler Can Prove No Wrap" },
    { id: "choose", label: "Choosing an Index Type" },
    { id: "check", label: "Checking What the Compiler Did" }
  ],
  body: `
<p>An array index looks like a plain integer, but on a 64-bit machine it ends up inside 64-bit address arithmetic, and the index's type decides how much work the compiler must do to get it there. This page covers <code>size_t</code>, the overflow rules that drive the difference, and what <code>int</code>, <code>unsigned</code>, and <code>size_t</code> indices compile to on x86-64. The same story for narrow types on AArch64 is on <a href="#/c-extend">Narrow Integer Types in 64-Bit Registers</a>.</p>

<h3 id="sec-sizet">What size_t Is</h3>
<p><code>size_t</code> is a <code>typedef</code>, not a new type: a name for whichever unsigned integer type can hold the size of any object. It is the result type of <code>sizeof</code>, and it is what <code>malloc</code>, <code>strlen</code>, <code>memcpy</code>, and <code>std::vector::size()</code> take or return.</p>
<p>It exists because no single built-in type has the right width everywhere (see <a href="#/c-hood/types">Types as Bytes</a>):</p>
<ul>
<li><strong><code>unsigned int</code></strong> is 32 bits on almost every 64-bit system, so it can't index past 4 GiB.</li>
<li><strong><code>unsigned long</code></strong> is 64 bits on Linux and macOS (LP64) but 32 bits on 64-bit Windows (LLP64).</li>
<li><strong><code>unsigned long long</code></strong> is 64 bits everywhere, which wastes registers and instructions on 32-bit embedded targets.</li>
</ul>
<p>So <code>size_t</code> is the portable "pointer-width unsigned" type, and it also documents that a variable holds a size or an index. Strictly, it only has to be wide enough for the largest object, not the largest integer type. On 64-bit targets that matches the address width, 64 bits.</p>
<p>Two signed counterparts cover the cases where a value can be negative:</p>
<ul>
<li><strong><code>ptrdiff_t</code></strong> (standard C) is the type of the difference of two pointers, signed because <code>p - q</code> is negative whenever <code>p</code> comes before <code>q</code>.</li>
<li><strong><code>ssize_t</code></strong> (POSIX) is a size that can also carry an error, as in <code>read()</code>, which returns a byte count or −1, so one register return value carries both outcomes without a separate error out-parameter.</li>
</ul>
<p>The classic pitfall is counting down:</p>
<pre><code>for (size_t i = n - 1; i &gt;= 0; --i)   <span class="cm">// never terminates</span>
    use(a[i]);

for (size_t i = n; i-- &gt; 0; )          <span class="cm">// visits n - 1 down to 0, and is safe for n == 0</span>
    use(a[i]);</code></pre>
<p>An unsigned <code>i</code> is always <code>&gt;= 0</code>. After <code>i</code> reaches 0, <code>--i</code> wraps to <code>SIZE_MAX</code> instead of going negative. <code>-Wextra</code> (through <code>-Wtype-limits</code>) warns that the comparison is always true.</p>

<h3 id="sec-overflow">Signed and Unsigned Overflow</h3>
<p>The two kinds of overflow are treated differently for historical reasons that now drive code generation. When C was standardized, signed integers had three encodings in use (two's complement, ones' complement, sign-magnitude) and some machines trapped on overflow, so no single result could be required, and signed overflow was left undefined. Unsigned arithmetic had one obvious hardware meaning everywhere, arithmetic modulo 2<sup>n</sup>, so it was defined that way: <code>UINT_MAX + 1 == 0</code>, and the compiler must produce that result whenever the program could observe it.</p>
<p>Optimizers turned the first rule into a license. Because <code>INT_MAX + 1</code> has no defined result, a valid program never computes it, so the compiler may treat <code>i + 1 &gt; i</code> as always true and may widen a loop counter to 64 bits without tracking where a 32-bit one would have wrapped (more cases in <a href="#/c-hood/ub">Undefined Behavior and the Optimizer</a>). Everything below follows from that asymmetry: a signed index gives the compiler a promise, and an unsigned 32-bit index gives it an obligation.</p>

<h3 id="sec-address">An Index Becomes a 64-Bit Address</h3>
<p><code>arr[i]</code> compiles to the address <code>arr + i * sizeof(elem)</code>, and on x86-64 that sum is computed in 64-bit registers. A 32-bit index has to be widened to 64 bits first. Here is the same function with three index types, compiled by GCC 15 at <code>-O2</code> (System V ABI, so <code>arr</code> is in <code>rdi</code> and <code>i</code> in <code>esi</code> or <code>rsi</code>):</p>
<pre><code>int get(int *arr, int i) { return arr[i]; }
    movsxd rsi, esi                    <span class="cm">// sign-extend the 32-bit i to 64 bits</span>
    mov    eax, DWORD PTR [rdi+rsi*4]  <span class="cm">// load arr[i]</span>
    ret

int get(int *arr, size_t i) { return arr[i]; }
    mov    eax, DWORD PTR [rdi+rsi*4]  <span class="cm">// i is already 64 bits</span>
    ret

int get(int *arr, unsigned i) { return arr[i]; }
    mov    esi, esi                    <span class="cm">// zero-extend i to 64 bits</span>
    mov    eax, DWORD PTR [rdi+rsi*4]
    ret</code></pre>
<p>With <code>size_t</code> the widening disappears, because the ABI already delivers a 64-bit value in <code>rsi</code>. With <code>unsigned</code> it is a 32-bit <code>mov esi, esi</code>, which looks like a no-op but isn't: x86-64 defines every write to a 32-bit register as zeroing the upper 32 bits, so copying the register to itself is the zero extension. AMD chose that rule so that 32-bit code would not carry a false dependency on stale upper bits. Clang 21 writes the same zero extension as <code>mov eax, esi</code>, into a fresh register. Either way it is nearly free, because it is one register-to-register move with no memory access. The caller's own 32-bit write to <code>esi</code> has usually zeroed the upper half already, but the System V ABI leaves the upper 32 bits of a 32-bit argument undefined, so the callee can't rely on that and repeats the extension. With <code>int</code>, the upper bits must be copies of the sign bit, which no 32-bit write produces, so it takes a real <code>movsxd</code>, one instruction per access in straight-line code like this.</p>

<h3 id="sec-signed">Signed Indices in Loops</h3>
<p>In a loop, a signed <code>int</code> index is usually not a cost at all. Because signed overflow is undefined, the compiler assumes <code>i</code> never wraps, and a 32-bit <code>i</code> that never wraps takes exactly the same values as a 64-bit counter started from the sign-extended initial value. So the compiler may replace <code>i</code> with a 64-bit counter or a pointer, set up once before the loop. The sign extension then happens once per loop entry rather than once per iteration. And because the addresses the loop touches are now known to be contiguous and the trip count is computable, strength reduction and vectorization (both explained in the next section) stay available. The one-instruction cost seen in <code>get()</code> above therefore applies to straight-line code, and inside an optimized loop a signed index is almost always as fast as <code>size_t</code>.</p>

<h3 id="sec-unsigned">Why a 32-Bit Unsigned Index Costs Optimizations</h3>
<p>With a 32-bit <code>unsigned i</code>, the wrap itself costs nothing: the 32-bit add wraps in hardware, so the compiler adds no instructions for it, and zero extension is free on x86-64. The problem is what the compiler can no longer assume:</p>
<ul>
<li><strong>It can't promote <code>i</code> to a 64-bit counter or pointer.</strong> After a wrap from 4,294,967,295 to 0, a 64-bit counter would hold 4,294,967,296 and point 16 GiB (for 4 B elements) past <code>arr</code>, while the program must access <code>arr[0]</code>. Promoting would change behavior.</li>
<li><strong>The addresses aren't guaranteed to be contiguous.</strong> A wrap in the middle of the loop jumps back to the start of the array.</li>
</ul>
<p>Two optimizations depend on those guarantees:</p>
<ol>
<li><strong>Strength reduction</strong> replaces an expensive operation with a cheaper one. In loops this usually means replacing <code>base + i * elem_size</code> with a pointer that advances by <code>elem_size</code> each iteration, so a multiply becomes an add. On x86 the scales 1, 2, 4, and 8 are free in the addressing mode (<code>[rdi+rcx*4]</code>), so it matters most for element sizes that aren't a power of two, for 2D indexing such as <code>arr[row * width + col]</code>, and on ISAs without scaled addressing.</li>
<li><strong>Vectorization</strong> processes several elements per instruction, for example loading <code>arr[i]</code> to <code>arr[i + 7]</code> with one 256-bit AVX load. It needs those elements to be contiguous, so <code>i + 1</code> to <code>i + 7</code> must not wrap, and it needs a computable trip count, which wraparound can make unknowable or infinite.</li>
</ol>
<p>When the compiler can't prove the absence of a wrap, it either keeps a scalar loop that recomputes the address from a 32-bit <code>i</code> every iteration, or vectorizes behind a run-time check with a scalar fallback.</p>

<h3 id="sec-prove">When the Compiler Can Prove No Wrap</h3>
<p>In the simplest loop, <code>for (unsigned i = 0; i &lt; n; i++)</code>, the compiler can usually prove that <code>i</code> never wraps: it starts at 0, steps by 1, and stops before <code>n</code>, which is itself a 32-bit value. Common, perfectly legitimate patterns break that proof:</p>
<ul>
<li>Offset indices, such as <code>arr[i + offset]</code>, break it because the bound on <code>i</code> says nothing about the sum: <code>i + offset</code> can wrap even though <code>i</code> can't.</li>
<li>Strides with an equality exit, such as <code>i += 2</code> with <code>i != end</code>, break it because an odd <code>end</code> is never hit exactly, so <code>i</code> runs on past <code>end</code> and wraps, and the trip count can't be computed.</li>
<li>Inclusive bounds, such as <code>i &lt;= n</code>, break it because every 32-bit value satisfies <code>i &lt;= UINT_MAX</code>, so with <code>n == UINT_MAX</code> the loop never ends, and the compiler must allow for that case.</li>
<li>Mixing 32-bit and 64-bit variables in the index expression breaks it because the wrap happens in the 32-bit part, before the widening, so the 64-bit result jumps back when the 32-bit part wraps.</li>
</ul>
<p>What GCC 15 at <code>-O2</code> does with these, for a <code>float</code> loop with <code>restrict</code> pointers:</p>
<div class="tbl"><table>
<tr><th>Loop body and exit test</th><th>Result with <code>int</code> index variables</th><th>Result with <code>unsigned</code> index variables</th><th>Result with <code>size_t</code> index variables</th></tr>
<tr><td><code>d[i] = s[i + off] * 2.0f</code>, <code>i &lt; n</code></td><td>Vectorized</td><td>Not vectorized, and <code>i + off</code> is re-extended every iteration</td><td>Vectorized</td></tr>
<tr><td><code>d[i / 2] = s[i] + s[i + 1]</code>, <code>i += 2</code>, <code>i != n</code></td><td>Vectorized</td><td>Not vectorized</td><td>Vectorized</td></tr>
<tr><td><code>d[i] *= 2.0f</code>, <code>i &lt;= n</code></td><td>Vectorized</td><td>Vectorized behind a run-time check on <code>n</code>, with a scalar fallback</td><td>Vectorized</td></tr>
</table></div>
<p>The result is always correct, just possibly slower, and how far each compiler gets differs by version. The fix is the index type, not avoiding the patterns.</p>
<p><code>size_t</code> is already address-width, so there is nothing to widen. It wraps only at 2<sup>64</sup>, the same point where address arithmetic itself wraps, so the index and the address stay in step and the compiler is free to optimize.</p>

<h3 id="sec-choose">Choosing an Index Type</h3>
<p>For hot loops on 64-bit targets, in order of preference:</p>
<ol>
<li><strong><code>size_t</code></strong>, the safest: no widening, no wrap the compiler has to preserve, and it matches the library's sizes.</li>
<li><strong><code>int</code></strong>, almost always fine: overflow is undefined, so the compiler promotes it once per loop. Only straight-line accesses pay the <code>movsxd</code>.</li>
<li><strong>32-bit <code>unsigned</code></strong>, to avoid: its defined wraparound can block promotion, strength reduction, and vectorization whenever the compiler can't prove that it doesn't happen.</li>
</ol>
<p>Counting down needs care with <code>size_t</code> (see <a href="#/c-index/sizet">What size_t Is</a>), and a difference of indices that can be negative belongs in <code>ptrdiff_t</code>.</p>

<h3 id="sec-check">Checking What the Compiler Did</h3>
<p>Compile with <code>-O2 -S</code> (add <code>-masm=intel</code> for Intel syntax), or paste the function into Compiler Explorer (godbolt.org). Find the loop body, the code between the loop label and the backward jump:</p>
<p>A <code>movsxd</code> or a 32-bit <code>mov</code> of the index inside the body means the widening happens every iteration, because the compiler couldn't prove the 32-bit value never wraps and so had to recompute the 64-bit address from it each time. One that appears only above the label means the compiler promoted the index, so it happens once, on loop entry.</p>
<p>For example, the offset loop from the table above, with vectorization turned off (<code>-fno-tree-vectorize</code>) to show the scalar loops:</p>
<pre><code><span class="cm">// int i, int off: widened once, then a 64-bit byte offset in rax</span>
    movsxd rcx, ecx
    lea    rcx, [rsi+rcx*4]          <span class="cm">// rcx = &amp;s[off]</span>
.L3:
    movss  xmm0, DWORD PTR [rcx+rax]
    addss  xmm0, xmm0
    movss  DWORD PTR [rdi+rax], xmm0
    add    rax, 4
    cmp    rdx, rax
    jne    .L3

<span class="cm">// unsigned i, unsigned off: the 32-bit sum is re-extended every iteration</span>
.L14:
    mov    eax, ecx                  <span class="cm">// zero-extend i + off</span>
    add    ecx, 1
    add    rdi, 4
    movss  xmm0, DWORD PTR [rsi+rax*4]
    addss  xmm0, xmm0
    movss  DWORD PTR -4[rdi], xmm0
    cmp    edx, ecx
    jne    .L14</code></pre>
<p>The compiler can also say whether a loop was vectorized and, if not, why (see also <a href="#/c-fast/measure">Measure Before Changing Code</a>):</p>
<ul>
<li><strong>GCC:</strong> <code>-fopt-info-vec</code> lists vectorized loops, and <code>-fopt-info-vec-missed</code> lists the ones it gave up on with a reason (verbose, so filter it by file and line).</li>
<li><strong>Clang:</strong> <code>-Rpass=loop-vectorize</code> and <code>-Rpass-missed=loop-vectorize</code> do the same, and <code>-Rpass-analysis=loop-vectorize</code> adds the reason.</li>
</ul>
<p class="refs">References: ISO/IEC 9899:2018 (C17), sections 6.2.5 (types), 6.5.6 (additive operators), 7.19 (<code>&lt;stddef.h&gt;</code>), and 7.20 (<code>&lt;stdint.h&gt;</code>) · POSIX.1-2017, <code>&lt;sys/types.h&gt;</code> and <code>read()</code> · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Vol. 1, section 3.4.1.1 (32-bit operands zero-extend in 64-bit mode) · H. J. Lu et al., <em>System V Application Binary Interface, AMD64 Architecture Processor Supplement</em> · Cooper and Torczon, <em>Engineering a Compiler</em>, 3rd ed., chapter 10 (strength reduction) · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., chapter 4 (vector and SIMD loops) · GCC 15.2 <code>-O2</code> output and <code>-fopt-info-vec</code> reports checked locally</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace reader walks a decompressed trace buffer with a 32-bit byte offset. Does the loop finish, and how many records does it reach?</p><p>Given:</p><ul><li>The whole trace is decompressed into one buffer of 6 GiB, and <code>len</code>, a <code>size_t</code>, holds its size in bytes</li><li>Records are ChampSim's 64 B <code>input_instr</code>, packed back to back from offset 0</li><li>Loop: <code>for (unsigned off = 0; off &lt; len; off += 64) process(buf + off);</code></li><li>Host: Linux on x86-64, where <code>unsigned</code> is 32 bits and <code>size_t</code> is 64 bits</li><li><code>process</code> doesn't change <code>off</code> or <code>len</code></li></ul>`,
        a: `<ol class="steps"><li><strong>Size of the buffer in bytes.</strong> Convert 6 GiB to bytes.<div class="math chain"><span>\\(\\displaystyle \\text{len} = 6\\ \\text{GiB} \\times \\frac{1{,}073{,}741{,}824\\ \\text{B}}{1\\ \\text{GiB}} \\)</span><span>\\(\\displaystyle = 6{,}442{,}450{,}944\\ \\text{B} \\)</span></div></li><li><strong>Records in the buffer.</strong><div class="math chain"><span>\\(\\displaystyle R = 6{,}442{,}450{,}944\\ \\text{B} \\times \\frac{1\\ \\text{record}}{64\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 100{,}663{,}296\\ \\text{records} \\)</span></div></li><li><strong>The largest offset <code>off</code> can hold.</strong> <code>off</code> steps by 64 from 0, and 2<sup>32</sup> is a multiple of 64, so the last value before the wrap is 2<sup>32</sup> − 64. The next <code>off += 64</code> gives 2<sup>32</sup>, which wraps to 0.<div class="math chain"><span>\\(\\displaystyle \\text{off}_{\\max} = 4{,}294{,}967{,}296\\ \\text{B} - 64\\ \\text{B} \\)</span><span>\\(\\displaystyle = 4{,}294{,}967{,}232\\ \\text{B} \\)</span></div></li><li><strong>The exit test.</strong> In <code>off &lt; len</code>, <code>off</code> is converted to <code>size_t</code>, so the comparison is exact. Every value <code>off</code> can hold is at most 4,294,967,232 B, below <code>len</code> = 6,442,450,944 B, so the test is always true and <strong>the loop never finishes</strong>. Because unsigned wrap is defined, the compiler must keep this behavior.</li><li><strong>Records reached.</strong> Each pass covers offsets 0 B to 4,294,967,232 B and then starts over.<div class="math chain"><span>\\(\\displaystyle R_{\\text{reached}} = 4{,}294{,}967{,}296\\ \\text{B} \\times \\frac{1\\ \\text{record}}{64\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{67{,}108{,}864}\\ \\textbf{records} \\)</span></div></li><li><strong>Records never read.</strong><div class="math chain"><span>\\(\\displaystyle R_{\\text{missed}} = 100{,}663{,}296\\ \\text{records} - 67{,}108{,}864\\ \\text{records} \\)</span><span>\\(\\displaystyle = \\mathbf{33{,}554{,}432}\\ \\textbf{records} \\)</span></div>That is the last third of the trace, while the first two thirds are processed again and again, so the statistics silently double-count until someone kills the job.</li><li><strong>Fix.</strong> Declare <code>off</code> as <code>size_t</code>. It then wraps only at 2<sup>64</sup> B, far beyond any buffer, the loop runs 100,663,296 times, and the compiler can keep a single pointer that advances by 64 B per record.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A squash routine walks a ROB array from the youngest entry back to the oldest and crashes. Explain what happens, what the compiler could have told you, and give two correct ways to write the loop.</p><p>Given:</p><ul><li>Code: <code>for (size_t i = n - 1; i &gt;= 0; --i) squash(&amp;rob[i]);</code></li><li><code>n</code> is a <code>size_t</code> holding the number of valid entries, up to 512 (Golden Cove's ROB size)</li><li>Host: Linux on x86-64, so <code>size_t</code> is 64 bits</li></ul>`,
        a: `<ul>
<li><strong>The condition is always true.</strong> <code>i</code> is unsigned, so <code>i &gt;= 0</code> holds for every value, and the compiler is entitled to delete the test. After squashing <code>rob[0]</code>, <code>--i</code> wraps to <code>SIZE_MAX</code>, 18,446,744,073,709,551,615.</li>
<li><strong>What gets touched next.</strong> <code>&amp;rob[SIZE_MAX]</code> is computed modulo 2<sup>64</sup>, so it lands one element before <code>rob</code>, and the loop keeps walking down through whatever memory precedes the array until it hits an unmapped page and crashes. That is out-of-bounds access, so the program is undefined from the first step past <code>rob[0]</code>.</li>
<li><strong>The empty case is worse.</strong> With <code>n == 0</code>, <code>n - 1</code> is already <code>SIZE_MAX</code>, so the first access is out of bounds.</li>
<li><strong>The warning.</strong> <code>-Wextra</code> (via <code>-Wtype-limits</code>) reports that a comparison of an unsigned expression with <code>&gt;= 0</code> is always true.</li>
<li><strong>Fix 1:</strong> <code>for (size_t i = n; i-- &gt; 0; ) squash(&amp;rob[i]);</code> tests before decrementing, so it visits n − 1 down to 0 and does nothing for <code>n == 0</code>.</li>
<li><strong>Fix 2:</strong> <code>for (size_t i = n; i &gt; 0; --i) squash(&amp;rob[i - 1]);</code> keeps <code>i</code> one above the index.</li>
<li>A signed <code>ptrdiff_t i</code> with <code>i &gt;= 0</code> also works, but the unsigned forms keep the index type consistent with <code>n</code> and avoid a signed/unsigned comparison.</li>
</ul>`
      },
      {
        q: `<p>A cache model copies one window of a sample buffer into another, and the loop doesn't vectorize. Explain why, and how you'd fix it without changing the loop's logic.</p><p>Given:</p><ul><li>Code: <code>void win(float *restrict d, const float *restrict s, unsigned n, unsigned off) { for (unsigned i = 0; i &lt; n; i++) d[i] = s[i + off] * 2.0f; }</code></li><li>GCC 15 at <code>-O2</code> on x86-64 with <code>-fopt-info-vec-missed</code> reports "couldn't vectorize loop"</li><li>The same loop with <code>int</code> or with <code>size_t</code> for all three variables is vectorized</li></ul>`,
        a: `<ul>
<li><strong><code>i</code> itself is fine.</strong> It starts at 0, steps by 1, and stops before a 32-bit <code>n</code>, so it can't wrap.</li>
<li><strong><code>i + off</code> can wrap.</strong> It is a 32-bit unsigned sum, and with a large <code>off</code> it goes from 4,294,967,295 to 0 partway through the loop. Unsigned wrap is defined, so the compiler must read <code>s[0]</code> at that point, not the element 16 GiB further on.</li>
<li><strong>Consequences.</strong> The source addresses aren't provably contiguous, so a vector load of 4 or 8 consecutive floats isn't legal without a check, and the compiler can't fold <code>s + off</code> into a single 64-bit pointer. The scalar loop it emits re-extends the 32-bit sum every iteration (a <code>mov eax, ecx</code> before the load).</li>
<li><strong>Why <code>int</code> works.</strong> Signed overflow is undefined, so the compiler assumes <code>i + off</code> never wraps, widens <code>off</code> once, and walks two 64-bit pointers.</li>
<li><strong>Fix:</strong> make <code>n</code>, <code>off</code>, and <code>i</code> <code>size_t</code>. The sum then wraps only at 2<sup>64</sup>, where the address would wrap anyway, so index and address stay in step and the loop vectorizes. Confirm with <code>-fopt-info-vec</code> (GCC) or <code>-Rpass=loop-vectorize</code> (Clang).</li>
</ul>`
      }
    ]
  }
},

{
  id: "c-fast",
  region: "clang",
  title: "Writing Fast C",
  sections: [
    { id: "measure", label: "Measure Before Changing Code" },
    { id: "alias", label: "Aliasing and restrict" },
    { id: "layout", label: "Data Layout for the Cache" },
    { id: "branch", label: "Branches" },
    { id: "arith", label: "Arithmetic That Costs More Than It Looks" },
    { id: "calls", label: "Inlining, LTO, and PGO" },
    { id: "alloc", label: "Allocation in Hot Paths" }
  ],
  body: `
<p>The compiler already does the transformations in <a href="#/comp-opt">Compiler Optimizations</a>. Writing fast C is mostly about not blocking them: giving the optimizer the facts it needs (no aliasing, known trip counts, visible callees) and laying out data the way the cache wants it. The examples come from the hot loops of a cycle-level simulator.</p>

<h3 id="sec-measure">Measure Before Changing Code</h3>
<p>Intuition about where a program spends its time is wrong often enough that changing code before measuring usually optimizes something that didn't matter. A simulator's time is typically concentrated in a few functions (the scheduler's wakeup, the cache lookup), and a 2× gain anywhere else is invisible. The workflow is a sequence, because each step tells you where to look in the next:</p>
<ol>
<li>Build the way you'll run, with <code>-O2</code> or <code>-O3</code>, plus <code>-march=native</code> if the binary only runs on this host, because a profile of a <code>-O0</code> build or a baseline-x86-64 build (no AVX2, no BMI) measures code you won't ship. <code>-g</code> adds debug info without changing the generated code, so keep it on.</li>
<li>Find the hot spots with <code>perf record -g ./sim</code> and <code>perf report</code> on Linux (see <a href="#/r/prof">Profiling with Perf</a>), or VTune. Then <code>perf stat -M TopdownL1</code> (Intel, or <code>-M PipelineL1</code> on AMD Zen 4) on the hot region tells you whether it is limited by the front end, bad speculation (mostly mispredictions), or the back end such as memory, because the top-down counters charge every pipeline slot either to useful retiring work or to exactly one of those causes. Zen 4 adds a fifth, SMT contention, for dispatch slots that went to the other hardware thread. Plain <code>-e cycles,instructions,branch-misses,cache-misses</code> gives IPC and miss counts but can't show a front-end limit (see <a href="#/perf-bounds">Bounding Each Stage</a>), and that decides which of the sections below applies.</li>
<li>Read the assembly of the hot loop with <code>perf annotate</code> or Compiler Explorer, because the source doesn't show spills to <code>[rsp+N]</code>, calls that weren't inlined, or scalar code where you expected vectors.</li>
<li>Ask the compiler what it didn't do: <code>-fopt-info-vec-missed</code> (GCC) and <code>-Rpass-missed=loop-vectorize</code> (Clang) say why a loop didn't vectorize, which usually points at an aliasing or index-type problem described below.</li>
<li>Benchmark with care. Pin the thread (<code>taskset</code>) so it doesn't migrate and lose its caches, fix the frequency or report cycles rather than time so turbo changes don't masquerade as speedups, repeat runs to see the noise, and make sure the result is used, since the compiler deletes work whose result nothing reads.</li>
</ol>

<h3 id="sec-alias">Aliasing and restrict</h3>
<p>If two pointers might point to overlapping memory, every store through one may change what the other reads. The compiler must then keep loads and stores in source order and reload values after each store.</p>
<pre><code>void add(float *dst, const float *a, const float *b, int n) {
    for (int i = 0; i &lt; n; i++) dst[i] = a[i] + b[i];
}</code></pre>
<p>Here <code>dst</code> might overlap <code>a</code> or <code>b</code>, for example <code>dst == a + 1</code>, and then each store changes the next iteration's input, so loading 4 or 8 elements of <code>a</code> ahead of the stores would compute the wrong result. GCC 15 therefore keeps this loop scalar at <code>-O2</code>, and at <code>-O3</code> it vectorizes it behind a run-time overlap check, with the scalar loop kept as the fallback (its <code>-fopt-info-vec</code> report says "loop versioned for vectorization because of possible aliasing"). Adding <code>restrict</code> to all three pointers promises no overlap, so the check and the fallback copy disappear, and GCC vectorizes it even at <code>-O2</code>:</p>
<pre><code>void add(float *restrict dst, const float *restrict a,
         const float *restrict b, int n);</code></pre>
<p>The language gives some of these guarantees without <code>restrict</code>. Under strict aliasing, an object may only be accessed through its own type (or a compatible one), so the compiler assumes a <code>float *</code> and an <code>int *</code> never point to the same object. Character types are the exception, because <code>memcpy</code>-style byte access must be able to read any object, so <code>char *</code> and <code>unsigned char *</code> may alias anything. <code>uint8_t</code> is a typedef for <code>unsigned char</code> on every common platform, so a loop that writes through a <code>uint8_t *</code> forces reloads of every other value it reads, of any type.</p>
<p>When the compiler can't prove that a field is unchanged, the fix is to make the proof unnecessary. Reading <code>cpu-&gt;rob_size</code> inside a loop that also writes through other pointers forces a reload after each such store, because any of them might have been to <code>rob_size</code>. Copying it into a local first lets it stay in a register, because no pointer can reach a local whose address is never taken. The same reasoning applies to stores: <code>for (...) stats-&gt;hits += f(i);</code> may load and store <code>stats-&gt;hits</code> each iteration, since <code>f</code> might read it, and summing into a local and storing once at the end removes both.</p>

<h3 id="sec-layout">Data Layout for the Cache</h3>
<p>A hot loop that touches one field of many records wastes most of every cache line it loads if the records are stored whole. That is the choice between an <em>array of structs</em> (AoS) and a <em>struct of arrays</em> (SoA):</p>
<pre><code><span class="cm">// AoS: one struct per cache block, all fields together</span>
struct Line { uint64_t tag; uint8_t valid, dirty, lru; uint32_t fill_cycle; };
struct Line l2[SETS][WAYS];

<span class="cm">// SoA: each field in its own array, so a tag search reads only tags</span>
struct L2 {
    uint64_t tag[SETS][WAYS];
    uint8_t  valid[SETS][WAYS];
    uint8_t  dirty[SETS][WAYS];
    uint8_t  lru[SETS][WAYS];
    uint32_t fill_cycle[SETS][WAYS];
};</code></pre>
<p>The cache moves whole 64 B lines, so the cost of a scan is the number of lines it touches, not the number of bytes it uses. A tag search over the AoS layout above loads every field of every way to read 8 B of tag from each 16 B <code>Line</code>, so half of every line it pulls in is wasted. In the SoA layout the same search reads only the <code>tag</code> array, 8 tags per line, and the tags sit contiguously, which is exactly the layout a vector compare needs (see <a href="#/r/avx">AVX and SIMD</a>). So use SoA for fields a loop scans across many entries (tags, ready bits, source tags). AoS wins in the opposite case, fields that are always used together on one entry, because then one line brings in everything the access needs, while SoA would touch one line per field.</p>
<p>Three related habits follow from the same line-counting argument. Splitting hot and cold fields keeps the per-cycle fields in a small struct and moves debug strings and statistics to a parallel array, so the hot struct packs more entries per line. Using a <code>uint32_t</code> index into an array instead of a pointer halves the field, survives a <code>realloc</code> that moves the array (a pointer would dangle), and keeps linked structures such as free lists and LRU stacks inside one block of memory, where the prefetcher and the TLB see one region. And walking memory in order, with the last index of a row-major array innermost, uses every byte of each line before moving to the next, so each line is fetched once.</p>

<h3 id="sec-branch">Branches</h3>
<p>A predictable branch is nearly free, because the front end follows the prediction and keeps fetching without waiting for the condition. An unpredictable one costs a pipeline flush of 15 to 20 cycles on Intel Skylake, Ice Lake and Tiger Lake, and 15 to 18 cycles on AMD Zen 4 (Agner Fog's measurements), since everything fetched after the wrong guess is thrown away and fetch restarts from the correct target. Golden Cove (the Alder Lake P-core, also in Sapphire Rapids) has no published measurement, but Intel told AnandTech at Architecture Day 2021 that its 6-wide decode adds one pipeline stage, raising the best case from its predecessor's 16 cycles to 17. Data-dependent conditions in simulators (is this way valid, did this tag match, is this operand ready) are often unpredictable, because they depend on the simulated workload's data rather than on a pattern in the simulator's own control flow.</p>
<pre><code><span class="cm">// branchy: a store under the condition, so GCC keeps one jge per element</span>
for (i = 0; i &lt; n; i++) if (v[i] &lt; t) out[k++] = i;

<span class="cm">// branchless: store every time, advance k by the comparison (setl / add)</span>
for (i = 0; i &lt; n; i++) { out[k] = i; k += v[i] &lt; t; }

<span class="cm">// select without a branch: cmov, or for two constants</span>
<span class="cm">// arithmetic (GCC 15: cmp edi, 1 / sbb / and / add)</span>
int lat = hit ? L1_LAT : MISS_LAT;</code></pre>
<p>A plain count such as <code>if (v[i] &lt; t) count++;</code> needs no rewriting: GCC 15 at <code>-O2</code> if-converts it to <code>cmp</code>, <code>setg</code>, and <code>add</code> per element, and with <code>-march=haswell</code> vectorizes it 8 elements at a time, because the branch only guards an increment of a register. A conditional store is different. The compiler may not invent a store to <code>out[k]</code> on the path where the source doesn't store, so GCC 15 keeps a <code>jge</code> per element in the filter above, and that branch mispredicts whenever the condition is random. The branchless version stores on every iteration (so <code>out</code> needs room for <code>n</code> elements, since <code>k</code> never exceeds <code>i</code>) and turns the condition into data with <code>setl</code> and <code>add</code>. Branchless isn't always faster, though. It turns a control dependency into a data dependency: the branchy code lets the core run ahead on a predicted outcome before the comparison's inputs arrive, while the branchless code must wait for them. When the branch is well predicted and the data comes from a cache miss, the branchy code wins.</p>
<p>Three other tools change how branches are laid out or remove them. <code>__builtin_expect(x, 0)</code> (C23 offers no standard spelling, and C++20 has <code>[[unlikely]]</code>) tells the compiler which path is cold, so it moves that path out of line and keeps the hot path as straight fall-through code. It changes code layout, not the hardware predictor, which learns from run-time history alone. A lookup table replaces a chain of <code>if</code>s or a <code>switch</code> with one load, which trades a possible misprediction for a load latency, a good trade when the table stays in L1. Bit tricks replace loops over flags, because one instruction does the whole scan: <code>__builtin_ctz(mask)</code> finds the first ready entry (<code>bsf</code>, or <code>tzcnt</code> with BMI), <code>__builtin_popcount(mask)</code> counts them (<code>popcnt</code> with <code>-mpopcnt</code> or <code>-march</code>), and <code>mask &amp;= mask - 1</code> clears the lowest set bit, so a loop over set bits runs once per set bit rather than once per position.</p>

<h3 id="sec-arith">Arithmetic That Costs More Than It Looks</h3>
<p>Most integer operations take one cycle, so the few that don't stand out in a hot loop. Division is the main one: a divider produces a few quotient bits per cycle and isn't fully pipelined, so its latency grows with the operand width, while a multiply finishes in 3 cycles. Compilers therefore replace division by a constant with a multiply by its reciprocal, and the cheaper forms in the table all come from making the divisor known at compile time, a power of two, or unnecessary:</p>
<div class="tbl"><table>
<tr><th>Code as written</th><th>What it compiles to and costs</th><th>Cheaper form</th></tr>
<tr><td><code>x / y</code>, <code>x % y</code> with run-time <code>y</code></td><td>A hardware divide: Agner Fog lists 35 to 88 cycles of latency for a 64-bit <code>div</code> on Skylake and 15 cycles on Ice Lake and Tiger Lake. An unsigned <code>/</code> on Skylake gets the low end, about 32 cycles (see below the table).</td><td>Make <code>y</code> a power of two and use a shift or mask, or keep it a compile-time constant</td></tr>
<tr><td><code>x / 10</code> with constant divisor</td><td>A multiply by a magic constant and a shift: <code>x * 0xCCCCCCCD &gt;&gt; 35</code> for unsigned 32-bit</td><td>Already done by the compiler</td></tr>
<tr><td><code>x / 2</code> on a signed <code>int</code></td><td>Shift plus a fix-up for negative values, because <code>sar</code> rounds toward minus infinity and C division rounds toward zero (GCC 15: <code>mov</code>, <code>shr eax, 31</code>, <code>add</code>, <code>sar</code>)</td><td>Use <code>unsigned</code> when the value can't be negative, then it is one shift</td></tr>
<tr><td><code>idx = (idx + 1) % size</code> in a ring buffer</td><td>A divide per step if <code>size</code> isn't a constant</td><td><code>if (++idx == size) idx = 0;</code>, or a power-of-two size with <code>&amp; (size - 1)</code></td></tr>
<tr><td><code>double</code> where <code>float</code> or integers suffice</td><td>Half as many lanes per vector, because a 256-bit register holds 4 <code>double</code>s but 8 <code>float</code>s</td><td>Use the narrowest type that holds the range</td></tr>
<tr><td><code>sqrt(x)</code>, <code>lrint(x)</code> and similar libm functions</td><td>A library call, or an inline instruction plus a fallback call, because the C library must set <code>errno</code> on a domain error</td><td><code>-fno-math-errno</code>, so the compiler can emit <code>sqrtsd</code> and other builtins inline. <code>pow(x, 2)</code> is already folded to <code>x * x</code>, and <code>fabs</code> is always inline (an <code>and</code> that clears the sign bit).</td></tr>
</table></div>
<p>Skylake's 64-bit divide is microcode (36 µops in Agner Fog's table), and its latency depends on the dividend rather than on the divisor. <code>div r64</code> divides the 128-bit value in RDX:RAX, and the long path runs whenever RDX, the high half, is not zero. For <code>uint64_t</code> operands GCC emits <code>xorl %edx, %edx</code> before <code>divq</code>, so a C division always takes the short path. A dependent chain of <code>div</code> instructions on an i7-8565U (Whiskey Lake, a Skylake-family core), timed with <code>perf stat -e cycles</code> against the same loop without the <code>div</code>, measured about 32 cycles with RDX = 0 for every dividend tried (from 13 up to 2<sup>64</sup> &minus; 1) and divisors from 3 up to 2<sup>48</sup> &minus; 1, and about 86 cycles with RDX &ne; 0. uops.info reports the same 32 to 87 cycle range from the dividend to the quotient, and 35 to 90 from the divisor to the quotient, so Agner Fog's lower bound of 35 matches the divisor path, not the dividend path that a dependent chain of divisions usually follows. Ice Lake replaced the microcoded divider with a 4-µop one whose latency doesn't depend on the operands, 14 cycles to the quotient and 18 to the remainder on uops.info.</p>
<p>Floating-point reductions don't vectorize by default, because floating-point addition isn't associative: summing 8 partial sums and combining them rounds differently from adding left to right, and the compiler may not change a program's result. <code>-ffast-math</code> (or just <code>-fassociative-math -fno-signed-zeros -fno-trapping-math</code>) gives that permission. Without it, GCC 15 at <code>-O3</code> for a Haswell target unrolls <code>s += a[i]</code> by 8 but still chains 8 dependent <code>vaddss</code> instructions per iteration, so the loop runs at one add per <code>vaddss</code> latency (3 cycles on Haswell) no matter how wide the vector unit is.</p>

<h3 id="sec-calls">Inlining, LTO, and PGO</h3>
<p>The compiler can only inline a function whose body it can see, and by default it sees one <code>.c</code> file at a time. A call into another file stays a call, with the costs from <a href="#/c-hood/abi">Calls and the x86-64 ABI</a>: argument setup, caller-saved spills, and above all no optimization across the boundary. The tools below each widen what the compiler can see or tell it what matters:</p>
<ul>
<li><code>static inline</code> in a header puts the body in every file that includes it, so every caller can inline a small hot function such as a set-index or tag computation, and <code>static</code> keeps the copies from clashing at link time.</li>
<li>Link-time optimization (<code>-flto</code>) stores the compiler's intermediate representation in the object files and runs the optimizer again over the whole program at link time, so it inlines across <code>.c</code> files, and splitting the simulator into many files no longer costs calls in the per-cycle loop.</li>
<li>Profile-guided optimization (<code>-fprofile-generate</code>, run on representative traces, then <code>-fprofile-use</code>) replaces the compiler's static guesses about branch frequencies with measured counts. It then lays out hot paths as fall-through, inlines what is actually hot, and orders <code>switch</code> cases by frequency. The gains are largest for branchy, interpreter-like code, which describes most simulators, because that is where static guesses are worst. Intel's 2015 PGO builds of CPython ran most benchmarks of the Python benchmark suite 7% to 20% faster, mostly from fewer instruction-cache misses and front-end stalls. PGO cut the Rust compiler's build times by 10% to 16% on real-world crates, and Chrome's PGO build loads pages up to 10% faster at the median. Expect gains around 10%, more for an interpreter loop.</li>
<li>Function attributes such as <code>__attribute__((hot))</code>, <code>cold</code>, <code>noinline</code>, and <code>always_inline</code> override the inliner's cost model where measurement shows it is wrong, for example forcing a large but rarely taken error path out of line so it doesn't bloat the hot loop.</li>
</ul>

<h3 id="sec-alloc">Allocation in Hot Paths</h3>
<p><code>malloc</code> is a general-purpose allocator: it must handle any size, any lifetime order, and any thread, so even its fast path (the per-thread tcache) runs a few dozen instructions, and its slow paths take an arena lock or a system call (see <a href="#/c-hood/malloc">What malloc Does</a> and <a href="#/cpp-heap-growth/hotpath">why hot paths avoid malloc</a>). It also places each block wherever a free chunk of the right size happens to be, so objects allocated one after another can land far apart. A simulator knows far more about its objects than <code>malloc</code> does, and each technique below uses one piece of that knowledge:</p>
<ul>
<li>Allocate at configuration time, because every hardware structure has a fixed capacity: the ROB, queues, MSHRs, and caches can each get their storage once, when the model is built, and the per-cycle path then never allocates at all.</li>
<li>Use a free list instead of <code>malloc</code> for objects created and destroyed every cycle (in-flight µops, memory requests), because they all have one size: keep a pool array plus a stack of free indices, and allocate and free become a pop and a push of a few instructions, with every object inside one contiguous array.</li>
<li>Use an arena for data that dies together, such as everything decoded from one trace chunk or one sampling interval: allocation bumps a pointer, and freeing the whole phase resets it, so there is no per-object free and no fragmentation.</li>
<li>Grow a dynamic array geometrically, doubling its capacity, because then the copies done by all the regrowths sum to less than the final size (n/2 + n/4 + … &lt; n elements), so the total copying stays linear, while growing by a fixed amount makes it quadratic.</li>
</ul>
<p class="refs">References: GCC manual, "Options That Control Optimization" and "Common Function Attributes" · Agner Fog, <em>Optimizing Software in C++</em>, <em>Instruction Tables</em> (2025-09-20, DIV r64 rows for Skylake and Ice Lake/Tiger Lake), and <em>The Microarchitecture of Intel, AMD, and VIA CPUs</em> (2026-05-23, sections 3.8 and 3.13 on misprediction penalties) · uops.info, <code>DIV R64</code> latencies for Skylake and Ice Lake · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em> · Linux perf metric tables, <code>tools/perf/pmu-events/arch/x86/skylake/skl-metrics.json</code> (TopdownL1) and <code>amdzen4/pipeline.json</code> (PipelineL1) · Python issue bpo-24915 (gh-69103), "Profile Guided Optimization improvements," Intel, 2015 · Rust compiler team, "Exploring PGO for the Rust Compiler," Inside Rust blog, 2020 · Chromium blog, "Chrome Just Got Faster with Profile Guided Optimization," 2020 · Dependent 64-bit <code>div</code> latency measured on an i7-8565U under WSL2 with <code>perf stat -e cycles</code> · AnandTech, "Intel Architecture Day 2021: Alder Lake, Golden Cove, and Gracemont Detailed," 2021-08-19, Golden Cove page (16 to 17 cycle best-case misprediction penalty) · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., section 2.3 (compiler optimizations that reduce miss rate, including loop interchange and blocking) · Ulrich Drepper, "What Every Programmer Should Know About Memory," 2007 · Vectorization of <code>add</code>, the branchless count, the select, division by constants, and the libm inlining checked with GCC 15.2 at <code>-O2</code> and <code>-O3</code></p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Golden Cove's 97-entry scheduler stores each entry as a 32 B struct (<code>uint64_t pc</code>, <code>uint16_t src1, src2, dst</code>, <code>uint8_t rdy1, rdy2</code>, <code>uint32_t opcode</code>, <code>uint64_t seq</code>). Each wakeup compares a destination tag against <code>src1</code> and <code>src2</code> of every entry. The array starts on a 64 B boundary. How many 64 B lines does one wakeup scan touch, and how many after moving <code>src1</code> and <code>src2</code> into their own arrays (each 64 B aligned)?</p><div class="given"><p>Given:</p><ul><li>Scheduler entries: 97, in one array of 32 B structs that starts on a 64 B boundary</li><li>Tags: <code>src1</code> and <code>src2</code> are 2 B each, 4 B per entry</li><li>Cache line: 64 B</li><li>After the split, <code>src1</code> and <code>src2</code> are each a separate array of 97 <code>uint16_t</code>, each starting on a 64 B boundary</li><li>Vector registers (AVX2): 32 B</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Array of structs.</strong> The tags of entry <code>i</code> sit inside its 32 B struct, so the scan has to load every struct, and the bytes it touches are the whole array.<div class="math chain"><span>\\(\\displaystyle B_{\\text{AoS}} = 97\\ \\text{entries} \\times \\frac{32\\ \\text{B}}{1\\ \\text{entry}} \\)</span><span>\\(\\displaystyle = 3{,}104\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle L_{\\text{AoS}} = \\left\\lceil \\frac{3{,}104\\ \\text{B}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\lceil 48.5 \\rceil \\)</span><span>\\(\\displaystyle = \\mathbf{49}\\ \\textbf{lines} \\)</span></div></li>
<li><strong>Useful share.</strong> Of each 32 B entry the compare needs only the two tags.<div class="math chain"><span>\\(\\displaystyle s = \\frac{4\\ \\text{B}}{32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 12.5\\% \\)</span></div>The other 87.5% of every loaded line is <code>pc</code>, <code>seq</code> and the rest, fetched only to be skipped.</li>
<li><strong>Struct of arrays.</strong> Each tag array is dense.<div class="math chain"><span>\\(\\displaystyle L_{\\text{src1}} = \\left\\lceil \\frac{97\\ \\text{tags} \\times 2\\ \\text{B/tag}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\left\\lceil \\frac{194\\ \\text{B}}{64\\ \\text{B/line}} \\right\\rceil \\)</span><span>\\(\\displaystyle = 4\\ \\text{lines} \\)</span></div><code>src2</code> is the same size and alignment, so it is also 4 lines.<div class="math chain"><span>\\(\\displaystyle L_{\\text{SoA}} = 4\\ \\text{lines} + 4\\ \\text{lines} \\)</span><span>\\(\\displaystyle = \\mathbf{8}\\ \\textbf{lines} \\)</span></div></li>
<li><strong>Comparison.</strong><div class="math chain"><span>\\(\\displaystyle \\frac{L_{\\text{AoS}}}{L_{\\text{SoA}}} = \\frac{49\\ \\text{lines}}{8\\ \\text{lines}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{6.1} \\)</span></div>The dense arrays also vectorize: one 32 B register holds 16 tags, so a broadcast of the destination tag and one <code>vpcmpeqw</code> compare 16 entries at once, while the struct layout would need a gather or 97 scalar compares per array.</li>
</ol>`
      },
      {
        q: `<p>A trace-driven core model runs one SPEC CPU 2017 SimPoint on a Golden Cove P-core, and <code>perf stat -e cycles,instructions,branches,branch-misses</code> prints the counts below. Find the run time, the IPC, the branch misprediction rate and MPKI, and an upper bound on the share of cycles lost to mispredictions. Then estimate the IPC if every misprediction were removed.</p><p>Given:</p><ul><li>Counts:<ul><li><code>cycles</code>: 9,800,000,000</li><li><code>instructions</code>: 14,700,000,000</li><li><code>branches</code>: 2,940,000,000</li><li><code>branch-misses</code>: 58,800,000</li></ul></li><li>Core clock: pinned at 4.9 GHz for the run</li><li>Misprediction penalty on Golden Cove: 17 cycles from the mispredicted branch's resolution to useful work on the right path, which is Intel's stated best case (one stage more than the predecessor's 16 cycles)</li><li>Assume each misprediction costs the full penalty and nothing else would hide it</li></ul>`,
        a: `<ol class="steps">
<li><strong>Run time.</strong> With the clock pinned, cycles convert directly to time.<div class="math chain"><span>\\(\\displaystyle T = \\frac{9{,}800{,}000{,}000\\ \\text{cycles}}{4.9 \\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle = \\mathbf{2.0}\\ \\textbf{s} \\)</span></div></li>
<li><strong>IPC.</strong><div class="math chain"><span>\\(\\displaystyle \\text{IPC} = \\frac{14{,}700{,}000{,}000\\ \\text{instructions}}{9{,}800{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{1.5}\\ \\textbf{instructions/cycle} \\)</span></div></li>
<li><strong>Misprediction rate.</strong> Per branch, and per thousand instructions, which is the number that compares across programs with different branch densities.<div class="math chain"><span>\\(\\displaystyle m = \\frac{58{,}800{,}000\\ \\text{misses}}{2{,}940{,}000{,}000\\ \\text{branches}} \\)</span><span>\\(\\displaystyle = \\mathbf{2.0\\%} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{MPKI} = \\frac{58{,}800{,}000\\ \\text{misses}}{14{,}700{,}000{,}000\\ \\text{instructions}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{4.0}\\ \\textbf{misses}}{\\mathbf{1{,}000}\\ \\textbf{instructions}} \\)</span></div>One instruction in five is a branch (2,940,000,000 of 14,700,000,000), typical of an interpreter-like model loop.</li>
<li><strong>Cycles lost, upper bound.</strong><div class="math chain"><span>\\(\\displaystyle C_{\\text{mp}} = 58{,}800{,}000\\ \\text{misses} \\times \\frac{17\\ \\text{cycles}}{1\\ \\text{miss}} \\)</span><span>\\(\\displaystyle = 999{,}600{,}000\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle f = \\frac{999{,}600{,}000\\ \\text{cycles}}{9{,}800{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{10.2\\%} \\)</span></div>It is an upper bound because some of the penalty overlaps with work the core would be stalled on anyway, such as a cache miss in flight. The Top-down "bad speculation" metric measures the overlap directly where the counters are available. The bound rests on the given assumption that every miss costs exactly the 17-cycle best case. Real mispredictions can cost more than Intel's best case, so the share measured on hardware could be higher.</li>
<li><strong>IPC without mispredictions.</strong> Remove the lost cycles and keep the instruction count.<div class="math chain"><span>\\(\\displaystyle \\text{IPC}' = \\frac{14{,}700{,}000{,}000\\ \\text{instructions}}{9{,}800{,}000{,}000\\ \\text{cycles} - 999{,}600{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\frac{14{,}700{,}000{,}000\\ \\text{instructions}}{8{,}800{,}400{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{1.67}\\ \\textbf{instructions/cycle} \\)</span></div>So at most an 11% speedup is available from branches. If the profile points at one hot data-dependent branch, a branchless rewrite is worth it, and if the misses are spread thinly, the time is better spent elsewhere.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A cache model counts, for 4,000,000 accesses, how many have a reuse distance under a threshold: <code>for (i) if (dist[i] &lt; T) near++;</code>. The compiler emitted a conditional branch, and about half the distances fall under <code>T</code> in random order. The host is a Golden Cove P-core at 4.9 GHz, the loop runs at 1 cycle per element when the branch is predicted, and a misprediction costs 17 cycles, Intel's stated best case for Golden Cove. Estimate the loop's time branchy and branchless, and say when the branchy version would win.</p><div class="given"><p>Given:</p><ul><li>Accesses: 4,000,000, with the outcome of <code>dist[i] &lt; T</code> random and true half the time</li><li>Assume the predictor is right half the time on random outcomes, so half the branches mispredict</li><li>Host: Golden Cove P-core at 4.9 GHz</li><li>Loop cost: 1 cycle per element when the branch is predicted, and also 1 cycle per element for the branchless version</li><li>Misprediction penalty: 17 cycles, Intel's stated best case for Golden Cove</li><li>A mispredicted element costs its 1 base cycle plus the penalty, not the penalty in place of the base cycle</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>Mispredictions.</strong><div class="math chain"><span>\\(\\displaystyle M = 4{,}000{,}000\\ \\text{elements} \\times \\frac{0.5\\ \\text{misses}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 2{,}000{,}000\\ \\text{misses} \\)</span></div></li>
<li><strong>Branchy time.</strong> Every element pays the base cycle, and every miss adds the penalty on top.<div class="math chain"><span>\\(\\displaystyle C_{0} = 4{,}000{,}000\\ \\text{elements} \\times \\frac{1\\ \\text{cycle}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 4{,}000{,}000\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle C_{\\text{mp}} = 2{,}000{,}000\\ \\text{misses} \\times \\frac{17\\ \\text{cycles}}{1\\ \\text{miss}} \\)</span><span>\\(\\displaystyle = 34{,}000{,}000\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle C_{b} = 4{,}000{,}000\\ \\text{cycles} + 34{,}000{,}000\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 38{,}000{,}000\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{b} = \\frac{38{,}000{,}000\\ \\text{cycles}}{4.9 \\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{7.76}\\ \\textbf{ms} \\)</span></div></li>
<li><strong>Branchless time.</strong> <code>near += dist[i] &lt; T;</code> turns the condition into data: a compare and a <code>setcc</code> or an add with carry, so there is nothing to predict.<div class="math chain"><span>\\(\\displaystyle T_{bl} = \\frac{4{,}000{,}000\\ \\text{elements} \\times 1\\ \\text{cycle/element}}{4.9 \\times 10^{9}\\ \\text{cycles/s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.82}\\ \\textbf{ms} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\frac{T_{b}}{T_{bl}} = \\frac{38{,}000{,}000\\ \\text{cycles}}{4{,}000{,}000\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{9.5} \\)</span></div>Since 17 cycles is Intel's best case and real mispredictions can cost more, the branchy time is a lower bound, and the branchless version is at least 9.5 times faster. Without a branch the loop can also vectorize: with <code>int</code> distances and <code>-mavx2</code>, one compare covers 8 elements.</li>
<li><strong>When the branch wins.</strong> Under these givens it can at best tie: at a 0% miss rate both cost 1 cycle per element. It wins when the branchless form costs extra work per element and the outcome is predictable, for example if <code>dist</code> is sorted or nearly all distances fall on one side of <code>T</code>. Then mispredictions vanish, and a branch has one advantage a data dependency doesn't: the core doesn't have to wait for the compare to resolve before running the code after it. That matters when the work behind the condition is long, such as a branch around an expensive update, not for a one-instruction increment.</li>
</ol>`
      },
      {
        q: `<p>A simulator spends 40% of its time in <code>void tick(Core *c)</code>, which loops over the ROB reading <code>c-&gt;rob[i]</code>, <code>c-&gt;cycle</code>, and <code>c-&gt;rob_size</code>, and incrementing <code>c-&gt;stats.retired</code> and <code>c-&gt;stats.stall[reason]</code>. <code>perf annotate</code> shows reloads of <code>c-&gt;cycle</code> and <code>c-&gt;rob_size</code> every iteration. Why, and how do you fix it without changing behavior?</p><div class="given"><p>Given:</p><ul><li>GCC 15 at <code>-O2</code>, x86-64 Linux, no LTO</li><li><code>Core</code> holds <code>RobEntry *rob</code>, <code>uint64_t cycle</code>, <code>int rob_size</code> and <code>struct { uint64_t retired; uint64_t stall[8]; } stats</code></li><li><code>RobEntry</code> holds <code>uint64_t pc</code> and <code>uint8_t reason</code></li><li>For each stalled entry the loop also calls <code>trace_stall(reason)</code>, defined in another file</li><li>Nothing in the program changes <code>cycle</code> or <code>rob_size</code> during <code>tick</code>, and neither <code>trace_stall</code> nor anything else reads <code>c-&gt;stats</code> until <code>tick</code> returns</li></ul></div>`,
        a: `<ol class="steps">
<li><strong>The rule the compiler follows.</strong> It may keep <code>c-&gt;cycle</code> and <code>c-&gt;rob_size</code> in registers only if it can prove nothing in the loop writes them. That proof fails at any store it can't separate from those fields, and at any call it can't see into.</li>
<li><strong>The call.</strong> <code>trace_stall</code> is compiled in another file, so GCC must assume it can write any memory reachable from a global, and the <code>Core</code> that <code>c</code> points to may be such memory. After each call, every field of <code>*c</code> must be loaded again. GCC 15's loop shows it, reloading <code>c-&gt;rob</code>, <code>c-&gt;cycle</code> and <code>c-&gt;rob_size</code> from <code>rbx</code> on every pass:<pre><code>.L5: mov  rax, rbp
     mov  rdx, QWORD PTR 8[rbx]        <span class="cm"># c-&gt;cycle</span>
     sal  rax, 4
     add  rax, QWORD PTR [rbx]         <span class="cm"># c-&gt;rob</span>
     cmp  QWORD PTR [rax], rdx         <span class="cm"># rob[i].pc &lt; cycle ?</span>
     ...
     call trace_stall@PLT
     cmp  DWORD PTR 16[rbx], ebp       <span class="cm"># c-&gt;rob_size</span>
     jg   .L5</code></pre></li>
<li><strong>The counters.</strong> Even without the call, <code>c-&gt;stats.retired++</code> stays a read-modify-write of memory (<code>add QWORD PTR 24[rbx], 1</code>) on every retirement. It is a store of a <code>uint64_t</code>, and <code>rob[i].pc</code>, loaded on the next iteration, is also a <code>uint64_t</code> reached through a different pointer, so type-based alias analysis can't rule out that they are the same bytes.</li>
<li><strong>Fix.</strong> Copy what the loop only reads into locals before it (<code>uint64_t now = c-&gt;cycle; int n = c-&gt;rob_size; RobEntry *rob = c-&gt;rob;</code>), count into local variables and a local <code>uint64_t st[8]</code>, and add them into <code>c-&gt;stats</code> once after the loop. Locals whose address is never taken can't be reached by <code>trace_stall</code> or by any pointer, so they stay in registers, or in the case of <code>st</code> in the stack frame, across the call. The result is the same because, as given, nothing changes <code>cycle</code> or <code>rob_size</code> during <code>tick</code>, and no one reads <code>c-&gt;stats</code> before it returns.</li>
<li><strong>Check.</strong> In the new assembly the loop has no loads from <code>8[rbx]</code> or <code>16[rbx]</code> and no stores to <code>c-&gt;stats</code>, only the call. Making <code>trace_stall</code> visible to the optimizer (a <code>static inline</code> definition or LTO) removes the reloads too, if its body touches nothing in <code>Core</code>.</li>
</ol>`
      },
      {
        q: `<p>A cache model looks up tags in an open-addressing hash table, indexed as <code>h % nbuckets</code> with <code>nbuckets</code> = 1,000,003 read from the config file at startup. Each lookup's key depends on the previous lookup's result, so lookups don't overlap. Estimate the lookup latency and the run time, then the same with a 2<sup>20</sup>-bucket table indexed by a mask, and with 1,000,003 as a compile-time constant.</p><p>Given:</p><ul><li>Host: Intel Core i7-8565U (Whiskey Lake), assume 4.0 GHz for the run</li><li>Lookups: 50,000,000, each dependent on the previous one</li><li>One lookup's dependent chain: the hash (one <code>imul</code>, 3 cycles), the index, the bucket load (an L1D hit, 5 cycles), and the key compare (1 cycle), with the branch on the compare predicted</li><li>Measured on this host with dependent chains timed against a pure <code>imul</code> chain: <code>imul</code> then 64-bit <code>div</code> takes 35 cycles per step, and <code>imul</code> then <code>and</code> takes 4 cycles per step</li><li>For a constant divisor, GCC 15 emits <code>mul</code> by a magic constant, <code>sub</code>, <code>shr</code>, <code>add</code>, <code>shr</code>, then <code>imul</code> by 1,000,003 and a <code>sub</code> to form the remainder, all dependent</li><li>Latencies: <code>mul</code> 4 cycles to its high half, <code>imul</code> 3 cycles, <code>add</code>, <code>sub</code>, <code>and</code> and shifts 1 cycle each</li></ul>`,
        a: `<ol class="steps">
<li><strong>Latency of <code>div</code> and <code>and</code>.</strong> Subtract the 3-cycle <code>imul</code> from each measured step.<div class="math chain"><span>\\(\\displaystyle t_{\\text{div}} = 35\\ \\text{cycles} - 3\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 32\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle t_{\\text{and}} = 4\\ \\text{cycles} - 3\\ \\text{cycles} \\)</span><span>\\(\\displaystyle = 1\\ \\text{cycle} \\)</span></div>A runtime divisor forces the real divide instruction, because the compiler doesn't know the value it would need to build a reciprocal for.</li>
<li><strong>Lookup with <code>%</code> at run time.</strong><div class="math chain"><span>\\(\\displaystyle L_{\\text{div}} = 3\\ \\text{cycles} + 32\\ \\text{cycles} + 5\\ \\text{cycles} + 1\\ \\text{cycle} \\)</span><span>\\(\\displaystyle = \\mathbf{41}\\ \\textbf{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{div}} = 50{,}000{,}000\\ \\text{lookups} \\times \\frac{41\\ \\text{cycles}}{1\\ \\text{lookup}} \\times \\frac{1\\ \\text{s}}{4.0 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.513}\\ \\textbf{s} \\)</span></div>The divide is 32 of the 41 cycles, 78% of every lookup.</li>
<li><strong>Lookup with a mask.</strong> With 2<sup>20</sup> buckets, <code>h % 1048576</code> equals <code>h &amp; 1048575</code>, one <code>and</code>.<div class="math chain"><span>\\(\\displaystyle L_{\\text{and}} = 3\\ \\text{cycles} + 1\\ \\text{cycle} + 5\\ \\text{cycles} + 1\\ \\text{cycle} \\)</span><span>\\(\\displaystyle = \\mathbf{10}\\ \\textbf{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{and}} = 50{,}000{,}000\\ \\text{lookups} \\times \\frac{10\\ \\text{cycles}}{1\\ \\text{lookup}} \\times \\frac{1\\ \\text{s}}{4.0 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.125}\\ \\textbf{s} \\)</span></div>The mask uses only the low 20 bits of the hash, so the hash has to mix its high bits down. A multiplicative hash should be shifted right (<code>h &gt;&gt; 44</code>) rather than masked, since a multiply pushes the mixing into the high bits.</li>
<li><strong>Lookup with a constant divisor.</strong> The compiler replaces the divide by a multiply by a precomputed reciprocal, then multiplies back and subtracts to get the remainder. The seven steps are all dependent.<div class="math chain"><span>\\(\\displaystyle t_{\\text{const}} = 4\\ \\text{cycles} + 4 \\times 1\\ \\text{cycle} + 3\\ \\text{cycles} + 1\\ \\text{cycle} \\)</span><span>\\(\\displaystyle = 12\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle L_{\\text{const}} = 3\\ \\text{cycles} + 12\\ \\text{cycles} + 5\\ \\text{cycles} + 1\\ \\text{cycle} \\)</span><span>\\(\\displaystyle = \\mathbf{21}\\ \\textbf{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{const}} = 50{,}000{,}000\\ \\text{lookups} \\times \\frac{21\\ \\text{cycles}}{1\\ \\text{lookup}} \\times \\frac{1\\ \\text{s}}{4.0 \\times 10^{9}\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{0.263}\\ \\textbf{s} \\)</span></div></li>
<li><strong>Design.</strong> Size the table to a power of two and mask or shift, or, if the bucket count must stay arbitrary, reduce with one multiply-high, <code>(uint64_t)(((unsigned __int128)h * nbuckets) &gt;&gt; 64)</code>, which maps a well-mixed 64-bit hash onto 0 to <code>nbuckets</code> − 1 for the cost of one <code>mul</code>. Either way the divide leaves the chain, and the lookup is bounded by the L1D hit, as it should be.</li>
</ol>`
      }
    ]
  }
}
]);
