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
  const link = (sec, tip, inner) => `<a href="#/c-stack/${sec}" aria-label="${tip}"><title>${tip}</title>${inner}</a>`;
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
<li><a href="#/c-stack">The Call Stack and Stack Frames</a>: why a call needs a stack for its return address, a clickable map of two real stack frames, then each part in turn: <code>call</code>, <code>ret</code>, and <code>rip</code>, stack arguments, locals, callee-saved and caller-saved registers, recursion depth, the <code>rbp</code> chain, buffer overflows and the canary, 16 B alignment, the red zone, and the Windows differences.</li>
<li><a href="#/c-syntax">Syntax and Semantics</a>: reading declarations, integer promotions and conversions, precedence and sequencing traps, qualifiers, aggregates, the preprocessor, <code>typedef</code> versus <code>#define</code>, and what each standard from C89 to C23 added.</li>
<li><a href="#/c-widths">C and C++ Integer Widths and Data Models</a>: why C and C++ set minimum sizes rather than exact ones, the storage and range orderings and the padding bits that separate them, data models (ILP32, LP64, LLP64, ILP64) and why Windows chose LLP64, measuring a width with <code>sizeof</code> and <code>numeric_limits</code>, exact, least, and fast types, what breaks between LP64 and LLP64, and pointer tagging with <code>uintptr_t</code>.</li>
<li><a href="#/c-extend">Narrow Integer Types in 64-Bit Registers</a>: why a narrow type needs zero or sign extension in a wider register, a <code>uint16_t</code> loop on AArch64 before and after the optimizer, and the AArch64 extension instructions.</li>
<li><a href="#/c-index">size_t, Index Types, and Loop Codegen</a>: what <code>size_t</code> is and why it exists, signed versus unsigned overflow, and how <code>int</code>, <code>unsigned</code>, and <code>size_t</code> indices change the address arithmetic, strength reduction, and vectorization of a loop.</li>
<li><a href="#/c-fast">Writing Fast C</a>: measuring, aliasing and <code>restrict</code>, data layout, branches, arithmetic that costs more than it looks, inlining and whole-program builds, and allocation in hot paths.</li>
</ul>
<p>Related pages: the toolchain from parsing to loading in <a href="#/r/comp">Compilers and the Toolchain</a>, atomics and cache-line layout in <a href="#/r/conc">Concurrency in C</a>, and SIMD intrinsics in <a href="#/r/avx">AVX and SIMD</a>. The same view of C++ is in <a href="#/r/cpph">C++ Under the Hood</a>, and its library in <a href="#/r/stl">Using C++ and the STL</a>.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace-driven model stores each instruction as <code>struct Rec { uint64_t pc; long target; int op; };</code> and writes the array straight to disk with <code>fwrite</code>. A 1,000,000,000-instruction SimPoint trace is captured on Linux x86-64 and read on Windows x64 with the same source. How big is each record on each platform, how big is the file, and what goes wrong?</p>`,
        a: `<ol>
<li>Linux x86-64 is LP64, so <code>long</code> is 8 B. Offsets: <code>pc</code> at 0 B (8 B), <code>target</code> at 8 B (8 B), <code>op</code> at 16 B (4 B). The struct's alignment is 8 B, so 4 B of tail padding round it to <strong>24 B</strong>.</li>
<li>Windows x64 is LLP64, so <code>long</code> is 4 B. Offsets: <code>pc</code> at 0 B, <code>target</code> at 8 B (4 B), <code>op</code> at 12 B (4 B). Total <strong>16 B</strong>, with no padding.</li>
<li>File written on Linux: 1,000,000,000 records × 24 B/record = 24,000,000,000 B = 24 GB.</li>
<li>Read on Windows, every <code>fread</code> of 16 B/record takes two thirds of a Linux record, so from the second record on, fields land in the wrong places. The Windows reader sees 24,000,000,000 B / 16 B/record = 1,500,000,000 garbage records instead of 1,000,000,000.</li>
<li>Fix: use fixed-width types (<code>int64_t target</code>, <code>int32_t op</code>), add a <code>_Static_assert(sizeof(struct Rec) == 24, "trace format")</code>, and write the fields in a defined byte order rather than dumping the struct.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague says "C is portable assembly, so the compiler emits what I wrote." Give three concrete cases where an optimizing compiler's output does not follow the source line by line, and say why each is legal.</p>`,
        a: `<ul>
<li><strong>Code deleted because of undefined behavior:</strong> <code>if (x + 1 &lt; x)</code> on a signed <code>int</code> becomes <code>if (0)</code>, because signed overflow is undefined, so the compiler may assume it never happens.</li>
<li><strong>Loads and stores removed or merged:</strong> a value read through a pointer in a loop stays in a register, and repeated stores become one, under the as-if rule. Only <code>volatile</code> accesses and atomics are observable in their own right.</li>
<li><strong>Loops rewritten:</strong> a loop over an array is vectorized, unrolled, or replaced by a call to <code>memset</code> or <code>memcpy</code>, and a loop that computes a closed-form sum is replaced by the formula. The output only has to match the abstract machine's observable behavior.</li>
<li><strong>Layout the source doesn't show:</strong> struct padding, the order of locals on the stack, and whether a local exists in memory at all are the compiler's choice.</li>
</ul>
<p>The common reason is the as-if rule: the standard defines an abstract machine, and only its observable behavior (I/O, <code>volatile</code> accesses, and synchronization) has to be preserved.</p>`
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
<p>The main thread's stack is 8 MiB by default on Linux (<code>ulimit -s</code>) and 1 MiB on Windows. A large local array, such as a simulator's <code>uint64_t table[1 &lt;&lt; 20]</code> (8 MiB), overflows it and crashes with a segmentation fault on first touch. Make such arrays <code>static</code> or allocate them.</p>

<h3 id="sec-types">Types as Bytes</h3>
<p>The standard fixes only minimum ranges and an ordering (see <a href="#/c-widths/min">Minimum Sizes, Not Exact Sizes</a>). The actual sizes come from the platform's <a href="#/c-widths/models">data model</a>:</p>
<div class="tbl"><table>
<tr><th>Type</th><th>Linux, macOS (LP64)</th><th>Windows x64 (LLP64)</th></tr>
<tr><td><code>char</code>, <code>short</code>, <code>int</code></td><td>1 B, 2 B, 4 B</td><td>1 B, 2 B, 4 B</td></tr>
<tr><td><code>long</code></td><td>8 B</td><td>4 B</td></tr>
<tr><td><code>long long</code>, pointers, <code>size_t</code></td><td>8 B</td><td>8 B</td></tr>
<tr><td><code>float</code>, <code>double</code></td><td>4 B, 8 B (IEEE 754)</td><td>4 B, 8 B</td></tr>
<tr><td><code>long double</code></td><td>16 B (x87 80-bit value plus padding)</td><td>8 B (same as <code>double</code> in MSVC)</td></tr>
</table></div>
<ul>
<li><strong>Signedness of <code>char</code></strong> is the platform's choice: signed on x86, unsigned on Arm and RISC-V Linux, and signed again on Apple's arm64. Code that stores a byte above 127 in a <code>char</code> and compares it with 0 behaves differently across hosts.</li>
<li><strong>Integers are two's complement</strong> everywhere in practice, and C23 finally requires it. Signed overflow is still undefined behavior.</li>
<li><strong>Byte order</strong> is little-endian on x86 and on Arm and RISC-V as normally configured: the least significant byte sits at the lowest address.</li>
<li><strong>Use <code>&lt;stdint.h&gt;</code></strong> (<code>uint32_t</code>, <code>int64_t</code>, <code>uintptr_t</code>) whenever the width matters, which in a hardware model is almost always.</li>
</ul>

<h3 id="sec-structs">Struct Layout and Padding</h3>
<p>Each member sits at an offset that is a multiple of its own alignment (on x86-64 usually its size), and the whole struct's size is rounded up to a multiple of its largest member's alignment so that arrays of it stay aligned. Members are never reordered, and the first one sits at offset 0, so a pointer to a struct is also a pointer to its first member, and loading that member needs no displacement (<code>mov rax, [rdi]</code>).</p>
<pre><code>struct A { char tag; double v; int n; };   // sizeof = 24
//   tag at 0, 7 B padding, v at 8, n at 16, 4 B tail padding

struct B { double v; int n; char tag; };   // sizeof = 16
//   v at 0, n at 8, tag at 12, 3 B tail padding</code></pre>
<ul>
<li><strong>Sort members from largest to smallest alignment</strong> to remove interior padding. <code>offsetof(struct A, n)</code> and <code>sizeof</code> show the result, and <code>pahole</code> prints the holes of every struct in a binary.</li>
<li><strong>Size against cache lines matters more than bytes.</strong> An entry that grows from 64 B to 72 B makes every other array element straddle two 64 B lines.</li>
<li><strong><code>__attribute__((packed))</code></strong> removes padding but makes the compiler emit unaligned accesses, and taking a pointer to a packed member is a portability hazard. Use it for wire formats, not hot structures.</li>
<li><strong><code>_Alignas(64)</code></strong> (or <code>alignas</code> in C23) pads a struct to a cache line, which is how <a href="#/false-sharing">False Sharing and Cache-Line Isolation</a> separates per-thread counters.</li>
<li><strong>Bit-fields</strong> (<code>unsigned valid : 1;</code>) pack flags, but their order, straddling, and signedness are implementation-defined, and each write is a read-modify-write of the containing word.</li>
</ul>

<h3 id="sec-pointers">Pointers and Arrays as Addresses</h3>
<p>A pointer is a 64-bit address plus a type that scales arithmetic. <code>p + i</code> adds <code>i * sizeof(*p)</code> bytes, and <code>a[i]</code> is defined as <code>*(a + i)</code>. That maps straight onto x86's scaled addressing mode:</p>
<pre><code>int get(const int *a, long i) { return a[i]; }
//   mov eax, DWORD PTR [rdi+rsi*4]       one load, no separate multiply</code></pre>
<ul>
<li><strong>Arrays decay to pointers</strong> in almost every expression and in every function parameter. <code>void f(int a[64])</code> is really <code>void f(int *a)</code>, so <code>sizeof a</code> inside <code>f</code> is 8 B, not 256 B.</li>
<li><strong>Multidimensional arrays are row-major:</strong> <code>int m[R][C]</code> puts <code>m[r][c]</code> at byte offset (r × C + c) × 4. Walking <code>c</code> in the inner loop touches consecutive bytes, and walking <code>r</code> there jumps C × 4 B each step (see <a href="#/cache-patterns">Cache Access Patterns</a>).</li>
<li><strong>An array of pointers is not a 2D array.</strong> <code>int **m</code> needs a dependent load per row, and rows sit wherever <code>malloc</code> put them.</li>
<li><strong>Function pointers</strong> compile to an indirect <code>call rax</code>, which the branch target buffer must predict. A simulator that dispatches each simulated instruction through a table of function pointers has one indirect branch per simulated instruction, and its targets are as predictable as the simulated program's opcode sequence.</li>
<li><strong>Pointer arithmetic is only defined inside one array</strong> (plus one past the end). Comparing pointers into different objects with <code>&lt;</code>, or forming an address far outside the object, is undefined, even though the hardware would compute something.</li>
</ul>
<p>The full mapping from arrays and pointer expressions to address arithmetic, including what the optimizer does to matrix loops, is on <a href="#/c-arrays">Arrays and Address Arithmetic</a>.</p>

<h3 id="sec-abi">Calls and the x86-64 ABI</h3>
<p>The System V AMD64 ABI (Linux, macOS, BSD) decides where arguments and results go:</p>
<div class="tbl"><table>
<tr><th>What</th><th>System V (Linux)</th><th>Windows x64</th></tr>
<tr><td>Integer and pointer arguments</td><td><code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, <code>r9</code>, then the stack</td><td><code>rcx</code>, <code>rdx</code>, <code>r8</code>, <code>r9</code>, then the stack</td></tr>
<tr><td>Floating-point arguments</td><td><code>xmm0</code> to <code>xmm7</code></td><td><code>xmm0</code> to <code>xmm3</code>, sharing slots with the integer ones</td></tr>
<tr><td>Return value</td><td><code>rax</code> (and <code>rdx</code>), or <code>xmm0</code> (and <code>xmm1</code>)</td><td><code>rax</code> or <code>xmm0</code></td></tr>
<tr><td>Callee-saved registers</td><td><code>rbx</code>, <code>rbp</code>, <code>r12</code> to <code>r15</code></td><td>Those plus <code>rdi</code>, <code>rsi</code>, <code>xmm6</code> to <code>xmm15</code></td></tr>
<tr><td>Stack extras</td><td>128 B red zone below <code>rsp</code> that leaf functions may use without moving <code>rsp</code></td><td>32 B shadow space the caller reserves for the first four arguments</td></tr>
</table></div>
<ul>
<li><strong>Structs of 16 B or less</strong> are passed and returned in registers, split into 8 B pieces. Larger structs are copied to the stack for arguments and returned through a hidden pointer the caller passes in <code>rdi</code>.</li>
<li><strong><code>rsp</code> must be 16 B aligned at each <code>call</code></strong>, which is why compilers sometimes adjust the stack by 8 B for no visible reason.</li>
<li><strong>Every vector register is caller-saved on Linux.</strong> A call inside a vectorized loop forces the live vectors to be spilled and reloaded around it.</li>
<li>A non-inlined call costs a <code>call</code> and <code>ret</code> (predicted by the return stack buffer), saving and restoring any callee-saved registers the callee uses, and lost optimization across the boundary. That last cost is usually the biggest. Stack frames and spills are covered in <a href="#/comp-regalloc">Register Allocation, Spills, and Stack Frames</a>, and a full frame is mapped byte by byte in <a href="#/c-stack">The Call Stack and Stack Frames</a>.</li>
</ul>

<h3 id="sec-malloc">What malloc Does</h3>
<p>glibc's allocator (ptmalloc) is what most Linux C programs use:</p>
<ul>
<li><strong>Chunks with headers:</strong> each allocation is preceded by an 8 B size field, and results are 16 B aligned. <code>malloc(1)</code> occupies a 32 B chunk, the minimum.</li>
<li><strong>Thread cache first:</strong> since glibc 2.26, each thread keeps a <em>tcache</em> of recently freed chunks (64 size classes up to 1,032 B, 7 chunks each by default). A hit costs a few dozen instructions and no lock.</li>
<li><strong>Arenas and bins next:</strong> misses fall back to per-arena free lists, and arenas are locked.</li>
<li><strong>Large requests go to <code>mmap</code>:</strong> by default anything from 128 KiB up (the threshold adapts upward) gets its own mapping, and <code>free</code> returns it to the kernel with <code>munmap</code>. Each such pair is two system calls plus page faults on first touch.</li>
<li><strong><code>calloc</code> of a fresh <code>mmap</code> region skips the memset</strong>, because the kernel hands out zeroed pages anyway, so it can be much cheaper than <code>malloc</code> followed by <code>memset</code>.</li>
</ul>
<p>For a performance model, the lesson is that <code>malloc</code> in the per-cycle path (one per simulated instruction or per cache miss) costs real time and scatters related objects across memory. Preallocated arrays and free lists, as the hardware itself uses, avoid both (see <a href="#/c-fast/alloc">Allocation in Hot Paths</a>).</p>

<h3 id="sec-ub">Undefined Behavior and the Optimizer</h3>
<p>Undefined behavior (UB) means the standard places no requirement on the result. Optimizers treat it as a promise that it never happens, and they use that promise to generate faster code:</p>
<div class="tbl"><table>
<tr><th>UB</th><th>What the optimizer concludes</th><th>Effect</th></tr>
<tr><td>Signed overflow</td><td><code>x + 1 &gt; x</code> is always true</td><td><code>int f(int x) { return x + 1 &gt; x; }</code> compiles to <code>mov eax, 1</code>. Loop counters can be widened to 64 bits and trip counts computed in advance.</td></tr>
<tr><td>Null dereference</td><td>A pointer that was dereferenced is non-null</td><td>A later <code>if (!p)</code> check is deleted. A 2009 Linux kernel bug in the <code>tun</code> driver became exploitable this way.</td></tr>
<tr><td>Strict aliasing violation</td><td>An <code>int *</code> and a <code>float *</code> never point to the same object</td><td>Reading a <code>float</code>'s bits through <code>*(uint32_t *)&amp;f</code> may see a stale value. <code>memcpy(&amp;u, &amp;f, 4)</code> is defined and compiles to one <code>movd</code>.</td></tr>
<tr><td>Shift by the type's width or more</td><td>Shift counts are always in range</td><td>x86 hardware masks a 32-bit shift count to 5 bits, so <code>x &lt;&lt; 32</code> with a run-time count returns <code>x</code>, while a constant-folded one may return 0.</td></tr>
<tr><td>Out-of-bounds access</td><td>Indices stay in bounds</td><td>A loop that reads <code>a[i]</code> for <code>i</code> up to 64 on a 64-element array may be compiled as if it ran forever, or not at all.</td></tr>
<tr><td>Data race</td><td>No other thread writes a non-atomic variable</td><td>A spin loop on a plain <code>int flag</code> becomes an infinite loop that reads the flag once (see <a href="#/c11-ordering">C11 Memory Ordering</a>).</td></tr>
</table></div>
<p>Tools catch most of it: <code>-fsanitize=undefined,address</code> while testing, <code>-Wall -Wextra</code> always, and <code>-fwrapv</code> or <code>-fno-strict-aliasing</code> when old code depends on the hardware behavior (both cost some optimization).</p>
<p class="refs">References: ISO/IEC 9899:2024 (C23), sections 6.2.5 (types), 6.3 (conversions), and 6.5 (expressions) · H. J. Lu et al., <em>System V Application Binary Interface, AMD64 Architecture Processor Supplement</em> · Microsoft, <em>x64 calling convention</em> · glibc, <em>malloc/malloc.c</em> and the <code>mallopt</code> manual page · Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd ed., chapters 3 and 9 · Chris Lattner, "What Every C Programmer Should Know About Undefined Behavior," LLVM blog, 2011</p>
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
};</code></pre><p>on Linux x86-64. Lay out the struct, find its size, and find the size after reordering the members. How many 64 B cache lines does the whole ROB occupy in each case?</p>`,
        a: `<ol>
<li><code>pc</code>: offset 0 B, 8 B. <code>valid</code>: offset 8 B, 1 B.</li>
<li><code>dst_preg</code> needs 4 B alignment, so 3 B of padding (offsets 9 B to 11 B) put it at offset 12 B, ending at 16 B.</li>
<li><code>done</code>: offset 16 B. <code>lsq_idx</code> needs 2 B alignment, so 1 B of padding puts it at 18 B, ending at 20 B.</li>
<li><code>seq</code> needs 8 B alignment, so 4 B of padding put it at 24 B, ending at 32 B. The struct's alignment is 8 B and 32 B is a multiple of it, so <strong>sizeof = 32 B</strong>, of which 8 B are padding.</li>
<li>Reordered by alignment: <code>pc</code> (0 B), <code>seq</code> (8 B), <code>dst_preg</code> (16 B), <code>lsq_idx</code> (20 B), <code>valid</code> (22 B), <code>done</code> (23 B), ending at 24 B, a multiple of 8 B, so <strong>sizeof = 24 B</strong> with no padding.</li>
<li>Original: 512 entries × 32 B/entry = 16,384 B, and 16,384 B / 64 B/line = <strong>256 lines</strong>.</li>
<li>Reordered: 512 entries × 24 B/entry = 12,288 B, and 12,288 B / 64 B/line = <strong>192 lines</strong>, 25% fewer for a ROB walk at commit or flush.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>In a trace reader compiled with GCC <code>-O3</code> for x86-64, changing the loop counter in</p><pre><code>for (unsigned i = 0; i != n; i += 2) sum += rec[i].latency;</code></pre><p>from <code>unsigned</code> to <code>int</code> (with <code>n</code> also changed to <code>int</code> and <code>!=</code> to <code>&lt;</code>) makes the loop measurably faster. Explain why, in terms of what the compiler may assume.</p>`,
        a: `<p>The loop's speed depends on whether the compiler can turn <code>rec[i]</code> into a 64-bit pointer that simply advances by 2 records each iteration.</p>
<ul>
<li><strong>With <code>unsigned</code>:</strong> unsigned arithmetic wraps by definition, so <code>i</code> may go from 4,294,967,294 back to 0. And with <code>i += 2</code> and <code>i != n</code>, an odd <code>n</code> makes the loop wrap around and never hit <code>n</code> exactly. The compiler has to keep a 32-bit <code>i</code>, zero-extend it to 64 bits for every address, and can't compute the trip count in advance, which also blocks vectorization and unrolling with a known count.</li>
<li><strong>With <code>int</code> and <code>&lt;</code>:</strong> signed overflow is undefined, so the compiler assumes <code>i</code> never wraps. It widens <code>i</code> to a 64-bit induction variable (or a pointer), computes the trip count as (n + 1) / 2, and is free to vectorize or unroll.</li>
<li>The same effect comes from using <code>size_t</code> (64-bit, so wrapping is impossible in practice) with <code>&lt;</code>. That is the usual fix in code that must stay unsigned.</li>
</ul>
<p>To confirm it, compare the <code>-S</code> output for a <code>mov eax, eax</code> (zero extension) inside the loop, or check GCC's <code>-fopt-info-vec-missed</code> report.</p>`
      },
      {
        q: `<p>A cache model's hot function is <code>struct Res access(struct Req r)</code>, called once per simulated memory access. <code>struct Req</code> holds a 64-bit address, a 64-bit PC, and a 32-bit flags word, and <code>struct Res</code> holds a 32-bit way and a 32-bit latency. On Linux x86-64, how is each passed, and what would you change if the call shows up in a profile?</p>`,
        a: `<ul>
<li><strong><code>struct Req</code></strong> is 8 B + 8 B + 4 B = 20 B, padded to 24 B. That is over 16 B, so the System V ABI classifies it as MEMORY: the caller copies all 24 B to its stack before the call and the callee loads the fields back. That is 3 stores and up to 3 loads per call, plus store-to-load forwarding latency on the path.</li>
<li><strong><code>struct Res</code></strong> is 4 B + 4 B = 8 B, so it comes back in <code>rax</code> alone, with no memory traffic.</li>
<li><strong>Changes:</strong> pass <code>const struct Req *</code>, or pass the three fields as scalar arguments (they go in <code>rdi</code>, <code>rsi</code>, <code>edx</code>). Better still, make the function <code>static inline</code> in a header, or build with LTO, so the call and the copy disappear and the optimizer sees the caller's values.</li>
</ul>`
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
<p>x86-64 addressing modes compute base + index × scale + displacement inside the load or store itself, and the allowed scales, 1, 2, 4, and 8, are exactly the sizes of the primitive types. So <code>a[i]</code> on an array of any primitive type is a single instruction, as in <a href="#/c-hood/pointers">Pointers and Arrays as Addresses</a>. An element of another size costs one or two extra instructions to scale the index first:</p>
<ul>
<li><strong>A power of two above 8 B</strong>, such as the 16 B struct above: a shift by 4, then scale 1.</li>
<li><strong>A small multiple of a scale</strong>, such as 12 B: <code>lea rax, [rsi+rsi*2]</code> computes 3i, and the load scales that by 4. Nested arrays below use exactly this.</li>
<li><strong>Anything else</strong> gets an <code>imul</code> by the element size.</li>
</ul>
<p>AArch64 has the same idea with a tighter rule: <code>ldr x0, [x1, x2, lsl #3]</code> may shift the index only by the log<sub>2</sub> of the access size, so an 8 B load can scale by 8 and nothing else.</p>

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
<li><strong>Subtraction and comparison are only defined within one array</strong> (plus the address one past its end). See <a href="#/c-hood/pointers">Pointers and Arrays as Addresses</a>.</li>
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
<li><strong>Column access costs a line per element.</strong> The 64 B stride down B is exactly one cache line, so the 16 iterations touch 16 lines of B and one line of A.</li>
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
<p>The formula is the same as for fixed dimensions, but the row length is now a register, so the compiler can't decompose it into <code>lea</code>s and needs a real <code>imul</code>, with 3 cycles of latency on current Intel and AMD cores against 1 cycle for each <code>lea</code>. In a loop, that multiply moves out of the loop:</p>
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
<p>None of the code on this page compares an index with the array's length, because the array carries no length to compare with. An out-of-range index just computes an address in whatever lies next to the array: another global, another row of the same matrix, or, for a local array, the saved registers and return address in the stack frame. That last case is the classic buffer overflow, covered in <a href="#/c-stack/overflow">Buffer Overflows</a> on the call stack page. The checks exist only as tools:</p>
<ul>
<li><strong><code>-fsanitize=address</code></strong> surrounds objects with poisoned red zones and checks every access, at roughly a 2× slowdown.</li>
<li><strong><code>-fsanitize=bounds</code></strong> (part of UBSan) checks indices into arrays whose size the compiler can see.</li>
<li><strong><code>-D_FORTIFY_SOURCE=2</code></strong> makes <code>memcpy</code>, <code>strcpy</code>, <code>sprintf</code>, and friends check the destination size when the compiler knows it.</li>
</ul>

<p class="refs">References: Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd edition, section 3.8 (array allocation and access) · ISO/IEC 9899:2024 (C23), sections 6.5.2.1 (array subscripting), 6.5.6 (additive operators), and 6.7.7.3 (array declarators) · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Vol. 1, section 3.7.5 (specifying an offset) · Agner Fog, <em>Instruction Tables</em> · GCC 15.2 output at <code>-O2</code></p>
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
        a: `<ol class="steps"><li><strong>What each access must compute.</strong> With 8 B elements, row-major order puts <code>busy[i][j]</code> at x<sub>busy</sub> + 8(C·i + j) and <code>seen[j][i]</code> at x<sub>seen</sub> + 8(R·j + i). Both loads use scale 8, so each index register holds the element count in parentheses.</li><li><strong>The busy load.</strong> It uses <code>rcx</code>. Trace it back: <code>rax</code> = i + 2i, and <code>rcx</code> = j + 4·<code>rax</code>.<div class="math chain"><span>\\(\\displaystyle \\texttt{rcx} = j + 4 \\times 3i \\)</span><span>\\(\\displaystyle = 12i + j \\)</span></div>Matching C·i + j gives <strong>C = 12</strong>.</li><li><strong>The seen load.</strong> It uses <code>rdx</code> = i + 8j. Matching R·j + i gives <strong>R = 8</strong>.</li><li><strong>Check.</strong> Each array then holds 96 elements.<div class="math chain"><span>\\(\\displaystyle S = 8 \\times 12\\ \\text{elements} \\times \\frac{8\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 768\\ \\text{B} \\)</span></div>That matches the <code>.zero 768</code> GCC emits for each array in <code>.bss</code>. A model of 8 cores by 12 issue ports (Golden Cove's count) fits.</li><li><strong>Why no multiply.</strong> 12 = 3 × 4 is one <code>lea</code> for 3 and a scale of 4, and 8 is a scale by itself. A row length of 13 would have needed an <code>imul</code> or a longer <code>lea</code> chain.</li></ol>`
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
        a: `<ol class="steps"><li><strong>Number of sets.</strong><div class="math chain"><span>\\(\\displaystyle S = 49{,}152\\ \\text{B} \\times \\frac{1\\ \\text{line}}{64\\ \\text{B}} \\times \\frac{1\\ \\text{set}}{12\\ \\text{lines}} \\)</span><span>\\(\\displaystyle = 64\\ \\text{sets} \\)</span></div>The set index is the line number modulo 64, so addresses 64 lines (4096 B) apart share a set.</li><li><strong>Stride down a column.</strong> Row-major order puts consecutive rows one full row apart.<div class="math chain"><span>\\(\\displaystyle d = 512\\ \\text{elements} \\times \\frac{8\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 4096\\ \\text{B} \\)</span><span>\\(\\displaystyle = 64\\ \\text{lines} \\)</span></div>Every element of the column maps to the same set, so the walk competes for only 12 ways.</li><li><strong>Column 0.</strong> All 512 lines are new: 512 compulsory misses. When it ends, the set holds the lines of rows 500 to 511.</li><li><strong>Column 1.</strong> <code>stats[r][1]</code> shares a line with <code>stats[r][0]</code>, but row 0's line is long gone. The walk restarts at row 0, and each miss evicts the least recently used line, which is the oldest of rows 500 to 511. By the time the walk reaches row 500, its line has been evicted too. All 512 accesses miss.<div class="math chain"><span>\\(\\displaystyle m = 512\\ \\text{misses} + 512\\ \\text{misses} \\)</span><span>\\(\\displaystyle = \\mathbf{1024}\\ \\textbf{misses} \\)</span></div></li><li><strong>Padded rows.</strong> With 520 columns, a row is 65 lines.<div class="math chain"><span>\\(\\displaystyle d' = 520\\ \\text{elements} \\times \\frac{8\\ \\text{B}}{1\\ \\text{element}} \\)</span><span>\\(\\displaystyle = 4160\\ \\text{B} \\)</span><span>\\(\\displaystyle = 65\\ \\text{lines} \\)</span></div>Row r's line is 65r lines from the start, and 65r mod 64 = r mod 64, so consecutive rows land in consecutive sets.</li><li><strong>Lines per set.</strong> The 512 rows spread evenly.<div class="math chain"><span>\\(\\displaystyle n = \\frac{512\\ \\text{lines}}{64\\ \\text{sets}} \\)</span><span>\\(\\displaystyle = 8\\ \\text{lines/set} \\)</span></div>8 lines fit in 12 ways, so after column 0's 512 compulsory misses every line is still resident, and column 1 hits every time.<div class="math chain"><span>\\(\\displaystyle m' = 512\\ \\text{misses} + 0\\ \\text{misses} \\)</span><span>\\(\\displaystyle = \\mathbf{512}\\ \\textbf{misses} \\)</span></div></li><li><strong>Takeaway.</strong> The row length enters every column access through C × L, and a power-of-two row length turns a column walk into conflict misses in one set. Padding costs 8 × 8 B = 64 B per row, 32 KiB in all, and halves the misses here. Walking rows instead of columns is better still: 8 doubles per line means 1 miss per 8 accesses.</li></ol>`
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
    { id: "recur", label: "Recursion and Stack Depth" },
    { id: "rbp", label: "The Frame Pointer and the rbp Chain" },
    { id: "overflow", label: "Buffer Overflows" },
    { id: "canary", label: "The Stack Canary" },
    { id: "align", label: "16-Byte Alignment at Every call" },
    { id: "redzone", label: "The Red Zone" },
    { id: "win", label: "Windows x64 Differences" }
  ],
  body: `
<p>This page follows how a C function call works on x86-64, from why calls need a stack down to the bytes of two real frames. It follows the System V ABI that Linux and macOS use, with the Windows differences at the end.</p>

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
<li><strong><code>ret</code></strong> pops 8 B off the stack into <code>rip</code>.</li>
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
<p>The core doesn't wait for the <code>ret</code>'s load to learn where to fetch next. The front end keeps its own small stack of return addresses, the <a href="#/fe-indirect/ras">return address stack</a>, pushed on each predicted <code>call</code> and popped on each <code>ret</code>, so returns are predicted almost perfectly as long as calls and returns pair up. With control-flow enforcement (CET) on, the hardware also keeps a protected <strong>shadow stack</strong> of return addresses and faults if a <code>ret</code> pops a value that doesn't match. The <code>endbr64</code> at the top of each function in the listings is CET's marker for a valid indirect-branch target.</p>

<h3 id="sec-args">Passing Arguments</h3>
<p>The first six integer or pointer arguments travel in registers, in order: <code>rdi</code>, <code>rsi</code>, <code>rdx</code>, <code>rcx</code>, <code>r8</code>, and <code>r9</code>. Floating-point arguments use <code>xmm0</code> to <code>xmm7</code>, and the return value comes back in <code>rax</code>. Only arguments 7 and up touch the stack:</p>
<ul>
<li><strong>The caller stores them at the bottom of its own frame</strong>, right before the <code>call</code>, with argument 7 at the lowest address. P does it with two pushes in reverse order, <code>push r14</code> (argument 8, the address of <code>name</code>) then <code>push 0x7</code> (argument 7), so argument 7 ends up at <code>[rsp]</code>.</li>
<li><strong>Every stack argument takes a full 8 B slot</strong>, even a <code>char</code>.</li>
<li><strong>The callee finds them above its return address.</strong> On entry, argument 7 is at <code>[rsp+8]</code> and argument k at <code>[rsp + 8 + 8(k − 7)]</code>. Once the callee has run <code>push rbp</code> and <code>mov rbp, rsp</code>, they are at <code>[rbp+16]</code>, <code>[rbp+24]</code>, and so on. Q forwards its a7 and a8 to <code>W</code> with <code>push QWORD PTR [rbp+0x10]</code> and <code>push QWORD PTR [rbp+0x18]</code>.</li>
<li><strong>The caller removes them</strong>, not the callee. P never pops its two arguments: its epilogue's <code>lea rsp, [rbp-0x20]</code> discards them along with its locals.</li>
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
<li><strong>Arrays sit directly below the canary, and scalars below the arrays</strong>, so an array overrun has to cross the canary before it reaches saved state. See <a href="#/c-stack/canary">The Stack Canary</a>.</li>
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
<p>Recursion needs no special support. Every invocation gets its own frame, with its own return address, saved registers, and locals, so the outstanding calls can't interfere with each other. This tree-height function, compiled at <code>-O2</code> without a <a href="#/c-stack/rbp">frame pointer</a>, shows the pattern:</p>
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
<li><strong>Shrink-wrapping</strong> moved the prologue below the null test, so the calls that hit a null child (half of all calls in a full tree) never build a frame.</li>
<li><strong>Depth, not node count, sets stack use.</strong> A balanced tree of 1,000,000 nodes is about 20 levels deep. A tree built by inserting sorted keys into a plain binary search tree is a 1,000,000-level chain, which needs 32,000,000 B, almost 4 times the 8 MiB default stack.</li>
<li><strong>Overflow is a crash, not an error code.</strong> Below the stack's lowest mapped page is a guard gap, so running past the limit raises a segmentation fault. Frames larger than a page (4 KiB) are touched one page at a time (<code>-fstack-clash-protection</code>), so a huge frame can't jump over the guard gap into another mapping.</li>
<li><strong>Tail calls can remove the growth.</strong> When the recursive call is the last thing a function does, <code>-O2</code> turns it into a jump that reuses the current frame. <code>height</code> can't use that, because it does work after both calls.</li>
</ul>

<h3 id="sec-rbp">The Frame Pointer and the rbp Chain</h3>
<p>The prologue's <code>push rbp</code> and <code>mov rbp, rsp</code> save the caller's <code>rbp</code> and point <code>rbp</code> at that saved slot. From then on <code>rbp</code> stays fixed while <code>rsp</code> moves with every push, so a slot keeps the same offset all through the function: Q's canary is always <code>[rbp-0x18]</code>, and its argument 7 always <code>[rbp+0x10]</code>.</p>
<ul>
<li><strong>The chain.</strong> Each saved <code>rbp</code> holds the address of the caller's saved <code>rbp</code>, which makes a linked list through every frame: <code>rbp</code> = <code>…e050</code> (Q), whose slot holds <code>…e0c0</code> (P), whose slot holds <code>…e0d0</code> (main). One slot above each saved <code>rbp</code> is that frame's return address. Debuggers and profilers (<code>perf record --call-graph fp</code>) walk this list to produce a backtrace, reading two loads per frame.</li>
<li><strong>It is optional on x86-64.</strong> At <code>-O2</code>, GCC and Clang omit it (<code>-fomit-frame-pointer</code>), which frees <code>rbp</code> as a sixth callee-saved register and saves two instructions per call. Locals are then addressed off <code>rsp</code>, and unwinders read DWARF call-frame tables (<code>.eh_frame</code>) instead. The <a href="#/c-stack/recur">recursion example</a> above uses <code>rbp</code> as an ordinary register. Fedora 38 and Ubuntu 24.04 build their packages with frame pointers again, for cheap profiling.</li>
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
<p><code>gets</code> copies characters up to the newline and then a terminating zero byte, and it has no way to know how big <code>buf</code> is. Compiled by GCC 15 at <code>-O1</code> with <code>-fno-stack-protector</code>, the frame is:</p>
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
<p>The rule: <strong><code>rsp</code> must be a multiple of 16 when a <code>call</code> executes.</strong> The <code>call</code> then pushes 8 B, so every function starts with <code>rsp</code> 8 B past a multiple of 16, and must restore the alignment itself before it calls anything. The map marks the multiples of 16 in pink. Here is the bookkeeping for P and Q:</p>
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
<li><strong>Only a leaf can rely on it.</strong> Any <code>call</code> pushes its return address into the red zone, at <code>[rsp-8]</code>. In the map, <code>call W</code> is about to write <code>…dfe8</code>, inside Q's red zone, so Q can't keep anything there across the call.</li>
<li><strong>Kernel code is built with <code>-mno-red-zone</code>.</strong> An interrupt taken in kernel mode pushes its frame onto the current stack, right below <code>rsp</code>, and would destroy anything stored there.</li>
<li><strong>Windows x64 has no red zone.</strong> Anything below <code>rsp</code> may be overwritten at any time.</li>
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

<p class="refs">References: Bryant and O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd edition, sections 3.7 (procedures), 3.10.3 (buffer overflow), 3.10.4 (stack protection), and 3.10.5 (variable-size frames) · System V Application Binary Interface, AMD64 Architecture Processor Supplement, sections 3.2 (function calling sequence) and 3.1.2 (array alignment) · Microsoft, "x64 calling convention" and "x64 stack usage" · GCC manual, <code>-fstack-protector-strong</code>, <code>-maccumulate-outgoing-args</code>, and <code>-fstack-clash-protection</code> · Eugene Spafford, "The Internet Worm Program: An Analysis" (Purdue CSD-TR-823, 1988) · The listings are GCC 15.2 output on Ubuntu, and the stack values come from one run with address randomization off.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A function in a cycle-level simulator is compiled by GCC for x86-64 Linux with a frame pointer. At what offsets from <code>rbp</code> do its canary and locals sit, how many padding bytes does its frame need, and where does its callee find the stack arguments?</p><p>Given:</p><ul><li>Function: <code>step</code>, whose prologue is <code>push rbp</code>, <code>mov rbp, rsp</code>, then pushes of 3 callee-saved registers (<code>r12</code>, <code>r13</code>, <code>rbx</code>), 8 B each</li><li>Directly below the saved registers, in this order:<ul><li>An 8 B canary</li><li>A local array <code>uint64_t ready[4]</code> (32 B), which must start on a 16 B boundary</li><li>An 8 B local <code>long cycle</code> whose address is taken</li></ul></li><li>Any padding goes between <code>cycle</code> and the outgoing arguments</li><li><code>step</code> calls <code>issue</code>, which takes 10 integer arguments, so arguments 7 to 10 go on the stack, 8 B each, pushed just before the <code>call</code></li><li><code>issue</code> also starts with <code>push rbp</code>, <code>mov rbp, rsp</code></li><li>ABI rule: <code>rsp</code> is a multiple of 16 B at every <code>call</code>, so it is 8 B past a multiple of 16 B on entry to a function</li></ul>`,
        a: `<ol class="steps"><li><strong>Alignment of rbp.</strong> On entry <code>rsp</code> is 8 B past a multiple of 16 B. <code>push rbp</code> subtracts 8 B, and <code>mov rbp, rsp</code> copies the result, so <code>rbp</code> is a multiple of 16 B. Every offset below is relative to it.</li><li><strong>Saved registers.</strong> The 3 pushes fill the slots just below <code>rbp</code>.<div class="math chain"><span>\\(\\displaystyle S = 3\\ \\text{registers} \\times \\frac{8\\ \\text{B}}{1\\ \\text{register}} \\)</span><span>\\(\\displaystyle = 24\\ \\text{B} \\)</span></div>They sit at <code>[rbp-8]</code>, <code>[rbp-16]</code>, and <code>[rbp-24]</code>.</li><li><strong>Canary.</strong> The next 8 B below the saved registers.<div class="math chain"><span>\\(\\displaystyle o_{\\text{canary}} = -(24\\ \\text{B} + 8\\ \\text{B}) \\)</span><span>\\(\\displaystyle = \\mathbf{-32}\\ \\textbf{B} \\)</span></div></li><li><strong>The array.</strong> It ends right below the canary, so it covers the 32 B under <code>rbp-32</code>.<div class="math chain"><span>\\(\\displaystyle o_{\\text{ready}} = -32\\ \\text{B} - 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{-64}\\ \\textbf{B} \\)</span></div>64 B is a multiple of 16 B and <code>rbp</code> is aligned, so <code>ready</code> starts on a 16 B boundary with no gap.</li><li><strong>The scalar.</strong> <code>cycle</code> takes the next 8 B.<div class="math chain"><span>\\(\\displaystyle o_{\\text{cycle}} = -64\\ \\text{B} - 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{-72}\\ \\textbf{B} \\)</span></div></li><li><strong>Arguments without padding.</strong> Four stack arguments take 32 B. Without padding, <code>rsp</code> at the <code>call</code> would be:<div class="math chain"><span>\\(\\displaystyle d = 72\\ \\text{B} + 4\\ \\text{arguments} \\times \\frac{8\\ \\text{B}}{1\\ \\text{argument}} \\)</span><span>\\(\\displaystyle = 104\\ \\text{B} \\)</span></div>so <code>rsp</code> would be <code>rbp-104</code>. 104 B = 6 × 16 B + 8 B, so it would be 8 B off.</li><li><strong>Padding.</strong> The smallest addition that makes the distance a multiple of 16 B:<div class="math chain"><span>\\(\\displaystyle p = 7 \\times 16\\ \\text{B} - 104\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{8}\\ \\textbf{B} \\)</span></div>The pad sits at <code>[rbp-80]</code>, and <code>rsp</code> at the call is <code>rbp-112</code>. The prologue's allocation covers canary, array, scalar, and pad.<div class="math chain"><span>\\(\\displaystyle A = 8\\ \\text{B} + 32\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 56\\ \\text{B} \\)</span></div>That is <code>sub rsp, 56</code>, followed by the 4 pushes before the <code>call</code>.</li><li><strong>Arguments on entry to issue.</strong> The <code>call</code> pushes an 8 B return address at <code>[rsp]</code>, so argument 7 sits right above it, and argument 10 is 3 slots (10 − 7) higher.<div class="math chain"><span>\\(\\displaystyle o_7 = \\mathbf{+8}\\ \\textbf{B from rsp} \\)</span></div><div class="math chain"><span>\\(\\displaystyle o_{10} = 8\\ \\text{B} + 3\\ \\text{arguments} \\times \\frac{8\\ \\text{B}}{1\\ \\text{argument}} \\)</span><span>\\(\\displaystyle = \\mathbf{+32}\\ \\textbf{B from rsp} \\)</span></div></li><li><strong>After issue's own prologue.</strong> <code>push rbp</code> moves <code>rsp</code> down another 8 B before <code>rbp</code> copies it, so each offset grows by 8 B: argument 7 is at <strong><code>[rbp+16]</code></strong> and argument 10 at <strong><code>[rbp+40]</code></strong>.</li></ol>`
      },
      {
        q: `<p>A simulator thread tracks in-flight loads in a plain binary search tree keyed by sequence number, then frees the tree with a recursive function after each simulated interval. Does the recursion fit in the thread's stack, and how deep does it get before it crashes if not?</p><p>Given:</p><ul><li>Loads tracked per interval: 120,000, inserted in increasing sequence-number order, with no rebalancing</li><li>Recursive frame of <code>free_tree</code>, per level:<ul><li>8 B return address</li><li>3 saved callee-saved registers, 8 B each</li><li>16 B of locals and padding</li></ul></li><li>Thread stack: 2 MiB, set with <code>pthread_attr_setstacksize</code> when the thread pool is created</li><li>Ignore the few hundred bytes the thread's start-up frames use</li></ul>`,
        a: `<ol class="steps"><li><strong>Tree shape.</strong> Each new key is larger than every key already in the tree, so it always goes to the right child of the rightmost node. The tree is a chain, and its depth equals the number of nodes, 120,000 levels.</li><li><strong>Frame size.</strong> Add the parts of one level's frame.<div class="math chain"><span>\\(\\displaystyle F = 8\\ \\text{B} + 3\\ \\text{registers} \\times \\frac{8\\ \\text{B}}{1\\ \\text{register}} + 16\\ \\text{B} \\)</span><span>\\(\\displaystyle = 48\\ \\text{B} \\)</span></div>48 B is a multiple of 16 B, as every non-leaf frame must be once its return address is counted.</li><li><strong>Stack needed.</strong> Multiply by the depth.<div class="math chain"><span>\\(\\displaystyle N = 120{,}000\\ \\text{levels} \\times \\frac{48\\ \\text{B}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = 5{,}760{,}000\\ \\text{B} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{5.49}\\ \\textbf{MiB} \\)</span></div>That is more than the 2 MiB stack, so it doesn't fit.</li><li><strong>Depth at the crash.</strong> Divide the stack by the frame size.<div class="math chain"><span>\\(\\displaystyle D = 2\\ \\text{MiB} \\times \\frac{1{,}048{,}576\\ \\text{B}}{1\\ \\text{MiB}} \\times \\frac{1\\ \\text{level}}{48\\ \\text{B}} \\)</span><span>\\(\\displaystyle = 2{,}097{,}152\\ \\text{B} \\times \\frac{1\\ \\text{level}}{48\\ \\text{B}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{43{,}690}\\ \\textbf{levels} \\)</span></div>The thread takes a segmentation fault at about level 43,690, when the next frame lands in the guard page below the stack.</li><li><strong>The fix.</strong> Free the tree iteratively with an explicit work list, or recurse only into the smaller child and loop on the other, which bounds the depth at log<sub>2</sub> of the node count. A balanced tree of 120,000 nodes is about 17 levels deep, which needs under 1 KiB of stack. Raising the thread's stack size only moves the crash to a larger interval.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A hand-written x86-64 assembly helper on Linux calls <code>printf("%f\\n", x)</code> and crashes with a segmentation fault on a <code>movaps</code> instruction inside glibc. The same helper works when the format has no <code>%f</code>. What is wrong, and how do you fix it?</p><p>Given:</p><ul><li>The helper:<pre><code>report:
        lea     rdi, [rip+fmt]
        mov     eax, 1          ; one vector register argument (x in xmm0)
        call    printf
        ret</code></pre></li><li><code>report</code> is called from C code compiled by GCC</li></ul>`,
        a: `<ul><li><strong>The stack is misaligned at the call.</strong> <code>report</code> is entered with <code>rsp</code> 8 B past a multiple of 16, because its caller's <code>call</code> pushed 8 B. It calls <code>printf</code> without moving <code>rsp</code>, so <code>printf</code> is entered with <code>rsp</code> a multiple of 16, 8 B away from what the ABI promises.</li><li><strong>Why <code>movaps</code> faults:</strong> <code>printf</code> is variadic, and with <code>al</code> nonzero its prologue saves <code>xmm0</code> to <code>xmm7</code> to slots it believes are 16 B aligned, using <code>movaps</code>. <code>movaps</code> faults on any address that isn't a multiple of 16.</li><li><strong>Why it works without <code>%f</code>:</strong> with <code>eax</code> = 0, the prologue skips the vector saves, and the rest of that path happens not to use an aligned access. The bug is still there, waiting for another aligned instruction.</li><li><strong>The fix:</strong> realign before the call and undo it after, for example <code>sub rsp, 8</code> before the <code>call</code> and <code>add rsp, 8</code> before the <code>ret</code>. A <code>push</code> of a callee-saved register that the helper needs anyway does the same job.</li><li><strong>The general lesson:</strong> any function that calls another must leave <code>rsp</code> a multiple of 16 at the <code>call</code>, counting every push it has done since entry. Misalignment bugs surface far from their cause, inside library code.</li></ul>`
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
      },
      {
        q: `<p>Why does the x86-64 System V ABI split the general-purpose registers into callee-saved and caller-saved groups, instead of making every register one kind? What would each extreme cost, and why are all vector registers caller-saved on Linux?</p>`,
        a: `<ul><li><strong>All callee-saved:</strong> every function that wants a scratch register must push and pop it, even a leaf that only needs one temporary for two instructions. Most calls in real programs are to short leaf functions, so they would all grow a prologue and an epilogue.</li><li><strong>All caller-saved:</strong> every value that must survive a call has to be spilled and reloaded around each call. A loop that calls a function per iteration would pay a store and a load per live value per iteration.</li><li><strong>The split lets each function pay only for what it uses.</strong> Leaf functions use the 9 caller-saved general-purpose registers for free. Functions that make calls put values that must survive in the 6 callee-saved ones, and pay one push and one pop per register per invocation, however many calls they make.</li><li><strong>Vector registers:</strong> they are wide (up to 64 B with AVX-512), so saving one costs far more than saving a general-purpose register, and most functions use none of them. Making them all caller-saved puts the cost only on code that holds vectors across a call, which is usually a sign the call should be inlined. Windows instead makes <code>xmm6</code> to <code>xmm15</code> callee-saved, which helps floating-point code that calls helpers but taxes every function that touches those registers.</li><li><strong>What it means for the core:</strong> the extra pushes and pops are cheap on modern cores, because the front end's stack engine applies the <code>rsp</code> updates itself, so a run of pushes and pops doesn't serialize on <code>rsp</code>, and the reloads usually hit through store-to-load forwarding. The larger cost of a call is the optimization lost across it.</li></ul>`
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
<p>A declaration mirrors how the name is used: <code>int *p</code> says that <code>*p</code> is an <code>int</code>. Read it from the name outward, going right first (arrays <code>[]</code> and calls <code>()</code> bind tighter than <code>*</code>), then left, and let parentheses override:</p>
<div class="tbl"><table>
<tr><th>Declaration</th><th>Reads as</th></tr>
<tr><td><code>int *a[8]</code></td><td>array of 8 pointers to <code>int</code></td></tr>
<tr><td><code>int (*a)[8]</code></td><td>pointer to an array of 8 <code>int</code>s (one row of an <code>int m[][8]</code>)</td></tr>
<tr><td><code>int (*fp)(int)</code></td><td>pointer to a function taking <code>int</code> and returning <code>int</code></td></tr>
<tr><td><code>void (*tbl[256])(Cpu *)</code></td><td>array of 256 pointers to functions taking <code>Cpu *</code> (an opcode dispatch table)</td></tr>
<tr><td><code>const char *s</code></td><td>pointer to <code>const char</code>: the characters can't change through <code>s</code></td></tr>
<tr><td><code>char *const s</code></td><td><code>const</code> pointer to <code>char</code>: <code>s</code> itself can't change</td></tr>
</table></div>
<p>A <code>typedef</code> names each layer and makes the rest readable: <code>typedef void Exec(Cpu *); Exec *tbl[256];</code>.</p>

<h3 id="sec-conv">Integer Promotions and Conversions</h3>
<p>C never does arithmetic in a type narrower than <code>int</code>. Two rules decide the type of every expression:</p>
<ul>
<li><strong>Integer promotion:</strong> <code>char</code>, <code>short</code>, their unsigned forms, <code>uint8_t</code>, <code>uint16_t</code>, <code>_Bool</code>, and bit-fields are converted to <code>int</code> before any operator touches them.</li>
<li><strong>Usual arithmetic conversions:</strong> when two operands still differ, the one with lower rank is converted to the other's type. If one is unsigned and at least as wide, the signed one becomes unsigned.</li>
</ul>
<pre><code>uint8_t a = 200, b = 100;
int     s = a + b;      // 300: both promoted to int
uint8_t c = a + b;      // 44: 300 converted back to 8 bits (300 - 256)

int x = -1; unsigned u = 1;
x &lt; u                   // false: -1 converts to 4294967295u
-1 &lt; sizeof(int)        // false for the same reason (size_t is unsigned)

uint32_t m = 1 &lt;&lt; 31;  // UB: 1 is an int and 2^31 doesn't fit
uint32_t k = 1u &lt;&lt; 31; // fine</code></pre>
<ul>
<li><strong>Right-shifting a negative <code>int</code></strong> is implementation-defined. GCC and Clang use an arithmetic shift (<code>sar</code>), which rounds toward minus infinity, unlike division, which rounds toward zero.</li>
<li><strong>Converting an out-of-range value to a signed type</strong> is implementation-defined (GCC wraps). Converting a floating-point value that doesn't fit into any integer type is undefined.</li>
<li><strong><code>-Wconversion -Wsign-compare</code></strong> flag most of these silently changing conversions.</li>
</ul>

<h3 id="sec-ops">Precedence and Sequencing</h3>
<p>A few precedence levels sit where few people expect them:</p>
<div class="tbl"><table>
<tr><th>Written</th><th>Parsed as</th><th>Probably meant</th></tr>
<tr><td><code>x &amp; MASK == 0</code></td><td><code>x &amp; (MASK == 0)</code></td><td><code>(x &amp; MASK) == 0</code></td></tr>
<tr><td><code>a &lt;&lt; 2 + 1</code></td><td><code>a &lt;&lt; 3</code></td><td><code>(a &lt;&lt; 2) + 1</code></td></tr>
<tr><td><code>*p++</code></td><td><code>*(p++)</code>: read <code>*p</code>, then advance <code>p</code></td><td>usually that</td></tr>
<tr><td><code>flags &amp; F_A | F_B</code></td><td><code>(flags &amp; F_A) | F_B</code></td><td><code>flags &amp; (F_A | F_B)</code></td></tr>
<tr><td><code>c ? a : b + 1</code></td><td><code>c ? a : (b + 1)</code></td><td>depends</td></tr>
</table></div>
<p>Evaluation order is a separate question from precedence. Between two <em>sequence points</em> (roughly, the end of a full expression, <code>&amp;&amp;</code>, <code>||</code>, <code>?:</code>, the comma operator, and a function call), the order in which operands are evaluated is unspecified, and modifying an object twice, or reading it apart from computing its new value, is undefined:</p>
<pre><code>i = i++ + 1;          // UB: i modified twice
a[i] = i++;           // UB: read of i unsequenced with its increment
f(g(), h());          // fine, but g and h may run in either order
x = p &amp;&amp; p-&gt;valid;    // fine: &amp;&amp; is a sequence point and short-circuits</code></pre>

<h3 id="sec-qual">Storage Classes and Qualifiers</h3>
<div class="tbl"><table>
<tr><th>Keyword</th><th>Meaning</th><th>Under the hood</th></tr>
<tr><td><code>static</code> (file scope)</td><td>Internal linkage, visible only in this file</td><td>The compiler knows every caller, so it can inline or drop the function and change its calling convention</td></tr>
<tr><td><code>static</code> (in a function)</td><td>One instance for the whole program, initialized once</td><td>Lives in <code>.data</code> or <code>.bss</code>, not the stack</td></tr>
<tr><td><code>extern</code></td><td>Declares an object defined elsewhere</td><td>Resolved by the linker</td></tr>
<tr><td><code>const</code></td><td>Can't be modified through this name</td><td>A promise about this access path only, not that the object never changes</td></tr>
<tr><td><code>volatile</code></td><td>Every access is observable</td><td>Each read and write is emitted as written. Meant for memory-mapped I/O and <code>setjmp</code>, not for threads (use <code>_Atomic</code>).</td></tr>
<tr><td><code>restrict</code></td><td>For this pointer's lifetime, the object is reached only through it</td><td>Lets loads and stores be reordered and vectorized (see <a href="#/c-fast/alias">Aliasing and restrict</a>)</td></tr>
<tr><td><code>inline</code></td><td>Allows a definition in every file that includes it</td><td>A hint only. Write <code>static inline</code> in headers.</td></tr>
<tr><td><code>_Thread_local</code></td><td>One instance per thread</td><td>Addressed through the <code>fs</code> segment base on x86-64 Linux</td></tr>
<tr><td><code>_Atomic</code></td><td>Accesses are atomic and ordered</td><td>See <a href="#/c11-ordering">C11 Memory Ordering</a></td></tr>
</table></div>

<h3 id="sec-agg">Structs, Unions, Enums, and Initializers</h3>
<pre><code>typedef struct {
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
Trace *t = malloc(sizeof *t + n * sizeof t-&gt;data[0]);

union Bits { double d; uint64_t u; };   // reading the other member: allowed in C, not in C++

enum Op { OP_NOP, OP_ALU, OP_LOAD, OP_STORE, OP_BR, OP_COUNT };</code></pre>
<ul>
<li>Designated initializers also work for arrays: <code>int lat[OP_COUNT] = { [OP_LOAD] = 5, [OP_ALU] = 1 };</code>.</li>
<li>An enum constant is an <code>int</code>, and an enum variable may hold values outside the listed ones. Ending the list with a <code>COUNT</code> member gives an array size that stays correct when an entry is added.</li>
<li>Struct assignment (<code>a = b</code>) copies all the bytes, but <code>==</code> on structs isn't allowed. <code>memcmp</code> compares padding bytes too, which may hold garbage.</li>
</ul>

<h3 id="sec-pre">The Preprocessor</h3>
<p>The preprocessor works on tokens before the compiler sees anything. <code>gcc -E</code> shows its output.</p>
<pre><code>#define SQR(x) x * x            // SQR(a + 1) becomes a + 1 * a + 1
#define SQR(x) ((x) * (x))      // fixed, but SQR(i++) still increments twice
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
<ul>
<li><strong>Include guards</strong> (<code>#ifndef FOO_H</code> / <code>#define FOO_H</code> / <code>#endif</code>) or <code>#pragma once</code> stop double inclusion.</li>
<li><strong><code>#if</code> on configuration</strong> (<code>#if ROB_SIZE &gt; 256</code>) removes code entirely, so a compile-time configuration costs nothing at run time.</li>
<li><strong><code>_Generic</code></strong> (C11) picks an expression by type: <code>#define popc(x) _Generic((x), uint32_t: __builtin_popcount, uint64_t: __builtin_popcountll)(x)</code>.</li>
</ul>

<h3 id="sec-typedef">typedef Versus #define</h3>
<p>Both can give a type a short name, but they work at different stages:</p>
<ul>
<li><strong><code>typedef</code></strong> gives an existing type a new name, and the compiler treats the name as exactly that type. It doesn't create a new type: <code>size_t</code> and <code>uint32_t</code> are typedefs.</li>
<li><strong><code>#define</code></strong> is text substitution done by the preprocessor before the compiler sees the code.</li>
</ul>
<p>The difference shows up as soon as a declaration names more than one variable:</p>
<pre><code>#define IntPtr int *
IntPtr a, b;           <span class="cm">// becomes int *a, b: a is a pointer, b is a plain int</span>

typedef int *IntPtr2;
IntPtr2 c, d;          <span class="cm">// c and d are both int *</span></code></pre>
<ul>
<li><strong>Scope:</strong> a <code>typedef</code> follows the normal scope rules, so one declared inside a function or block stays there. A macro is visible from its <code>#define</code> to the end of the file, or until <code>#undef</code>.</li>
<li><strong>Complex types:</strong> a <code>typedef</code> names declarators that a macro can't express cleanly, such as <code>typedef void (*handler_t)(int);</code> for a pointer to a function taking <code>int</code> (see <a href="#/c-syntax/decl">Reading Declarations</a>).</li>
<li><strong>Diagnostics:</strong> the typedef name survives into compiler errors and debug info, so the debugger shows <code>handler_t</code>. A macro is gone after preprocessing, and errors show its expansion.</li>
</ul>

<h3 id="sec-std">C Standards from C89 to C23</h3>
<div class="tbl"><table>
<tr><th>Standard</th><th>What it added</th></tr>
<tr><td>C89 / C90</td><td>The first ANSI and ISO standard: prototypes, <code>const</code>, <code>volatile</code>, <code>void *</code></td></tr>
<tr><td>C99</td><td><ul><li><code>//</code> comments and declarations anywhere, including in <code>for</code></li><li><code>&lt;stdint.h&gt;</code>, <code>long long</code>, <code>_Bool</code></li><li><code>inline</code>, <code>restrict</code></li><li>Designated initializers, compound literals, flexible array members, variable-length arrays</li></ul></td></tr>
<tr><td>C11</td><td><ul><li><code>_Atomic</code>, <code>&lt;stdatomic.h&gt;</code>, <code>&lt;threads.h&gt;</code>, <code>_Thread_local</code>, and a memory model</li><li><code>_Static_assert</code>, <code>_Alignas</code>, <code>_Alignof</code>, <code>_Generic</code>, <code>_Noreturn</code></li><li>Anonymous structs and unions</li><li>Variable-length arrays made optional</li></ul></td></tr>
<tr><td>C17</td><td>Defect fixes only</td></tr>
<tr><td>C23</td><td><ul><li><code>bool</code>, <code>true</code>, <code>false</code>, <code>alignas</code>, <code>static_assert</code>, and <code>thread_local</code> as keywords</li><li><code>nullptr</code>, <code>constexpr</code> objects, <code>typeof</code>, and <code>auto</code> type inference</li><li><code>[[nodiscard]]</code>, <code>[[maybe_unused]]</code>, and other attributes</li><li>Binary literals (<code>0b1010</code>) and digit separators (<code>1'000'000</code>)</li><li><code>_BitInt(N)</code>, <code>#embed</code>, <code>&lt;stdbit.h&gt;</code> (portable popcount and bit scans), and <code>unreachable()</code></li><li>Two's complement required, and old-style K&amp;R function definitions removed</li></ul></td></tr>
</table></div>
<p>GCC 14 and Clang 18 accept <code>-std=c23</code> (earlier versions spell it <code>-std=c2x</code>), and GCC 15 made C23 the default.</p>
<p class="refs">References: ISO/IEC 9899:2024 (C23) and the N3096 working draft · Kernighan and Ritchie, <em>The C Programming Language</em>, 2nd ed. · Jens Gustedt, <em>Modern C</em> · SEI CERT C Coding Standard, rules INT30-C to INT36-C (integer conversions and overflow) and EXP30-C (evaluation order)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>Given <code>uint8_t a = 250, b = 10;</code>, evaluate each expression and give its type:</p><ol><li><code>a + b</code></li><li><code>(uint8_t)(a + b)</code></li><li><code>a + b &gt; 255</code></li><li><code>a - b &gt; 0u</code> with <code>a = 10, b = 250</code></li></ol>`,
        a: `<ol>
<li>Both operands are promoted to <code>int</code> before the add, so the result is 250 + 10 = <strong>260</strong>, type <code>int</code>.</li>
<li>Converting 260 to an 8-bit unsigned type keeps it modulo 256: 260 − 256 = <strong>4</strong>, type <code>uint8_t</code>.</li>
<li>The comparison is done in <code>int</code>: 260 &gt; 255 is true, so the value is <strong>1</strong>, type <code>int</code>. Had the sum been stored in a <code>uint8_t</code> first, the test would read 4 &gt; 255 and be false.</li>
<li>10 − 250 in <code>int</code> is −240. Comparing an <code>int</code> with an <code>unsigned int</code> converts −240 to 4,294,967,296 − 240 = 4,294,967,056, which is greater than 0, so the value is <strong>1</strong> (true), type <code>int</code>.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A branch predictor model folds history with</p><pre><code>uint16_t a = 50000, b = 50000;
uint32_t h = a * b;</code></pre><p>It prints the expected 2,500,000,000 on one build and something else after an unrelated change elsewhere in the function. Both operands are unsigned and so is the result. What is wrong?</p>`,
        a: `<ul>
<li>Integer promotion converts both <code>uint16_t</code> operands to <code>int</code>, because <code>int</code> (32 bits) can hold every <code>uint16_t</code> value. The multiply is a <em>signed</em> 32-bit multiply.</li>
<li>50,000 × 50,000 = 2,500,000,000, which is more than <code>INT_MAX</code> = 2,147,483,647. That is signed overflow, which is undefined behavior.</li>
<li>Usually the hardware <code>imul</code> wraps and the conversion to <code>uint32_t</code> gives the expected bits, which is why it "works". But the optimizer may assume the product is at most <code>INT_MAX</code> and therefore non-negative, and fold later comparisons or range checks on <code>h</code> accordingly. An unrelated change can expose that.</li>
<li>Fix: make the arithmetic unsigned before it happens, as in <code>uint32_t h = (uint32_t)a * b;</code>. Then <code>b</code> is converted to <code>uint32_t</code> as well, and unsigned overflow is defined. <code>-fsanitize=undefined</code> reports the original at run time.</li>
</ul>`
      },
      {
        q: `<p>What is <code>dispatch</code> in <code>int (*(*dispatch)[16])(uint32_t);</code>? How would you write it readably, and how do you call the function in slot 3?</p>`,
        a: `<p>Read from the name: <code>dispatch</code> is a pointer (<code>*dispatch</code>) to an array of 16 (<code>[16]</code>) pointers (<code>*</code>) to functions taking a <code>uint32_t</code> (<code>(uint32_t)</code>) and returning <code>int</code>.</p>
<pre><code>typedef int Handler(uint32_t);     // a function type
typedef Handler *Table[16];        // array of 16 function pointers
Table *dispatch;                   // pointer to such an array

int r = (*dispatch)[3](insn);      // dereference, index, call</code></pre>
<p><code>(*dispatch)</code> is needed because <code>[]</code> binds tighter than <code>*</code>. <code>dispatch[3]</code> would index a hypothetical array of tables. In machine terms the call is two loads (the table address, then slot 3 at byte offset 3 × 8 B = 24 B) and an indirect <code>call</code>.</p>`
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
<p>Picture an implementation with a 4-byte <code>int</code> that has 32 value bits, and an 8-byte <code>long</code> that has only 24 value bits and 40 padding bits.</p>
<ul>
<li><code>sizeof(int) &lt;= sizeof(long)</code> holds, 4 bytes against 8, so the storage rule is satisfied.</li>
<li>This <code>long</code> holds only −8,388,608 to 8,388,607, so an <code>int</code> holding 100,000,000 can't be converted to it without wrapping.</li>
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
<p><strong>What else the ordering leaves open:</strong></p>
<ul>
<li><strong>Equal sizes are allowed.</strong> No type has to be strictly larger than the one before it, so ILP64, with <code>int</code>, <code>long</code>, and <code>long long</code> all 64 bits, conforms.</li>
<li><strong>Not guaranteed:</strong> that <code>int</code> is 32 bits, that <code>long</code> can hold a pointer (see <a href="#/c-widths/tag">Pointer Tagging and uintptr_t</a>), or that exact-width types such as <code>int8_t</code> exist (see <a href="#/c-widths/measure">Measuring and Naming Widths</a>).</li>
</ul>

<h3 id="sec-models">Data Models: Which Types Are 64 Bits</h3>
<p>A platform's choice of widths is summed up by its <strong>data model</strong>. The name lists the types that have the width in the name, with I for <code>int</code>, L for <code>long</code>, LL for <code>long long</code>, and P for pointers. All widths below are in bits, and <code>char</code> is 8 bits and <code>short</code> 16 bits in every row.</p>
<div class="tbl"><table>
<tr><th>Model</th><th><code>int</code></th><th><code>long</code></th><th><code>long long</code></th><th>Pointer</th><th><code>size_t</code></th><th>Used by</th></tr>
<tr><td>ILP32</td><td>32</td><td>32</td><td>64</td><td>32</td><td>32</td><td>i386 Linux, 32-bit Windows, 32-bit Arm Linux</td></tr>
<tr><td>LP64</td><td>32</td><td>64</td><td>64</td><td>64</td><td>64</td><td>x86-64 Linux, AArch64 Linux, macOS, the BSDs</td></tr>
<tr><td>LLP64</td><td>32</td><td>32</td><td>64</td><td>64</td><td>64</td><td>Windows x64 and Windows on Arm64</td></tr>
<tr><td>ILP64</td><td>64</td><td>64</td><td>64</td><td>64</td><td>64</td><td>Cray supercomputers (UNICOS)</td></tr>
</table></div>
<p>LP64 and LLP64 differ only in <code>long</code>, which is the whole reason a struct with a <code>long</code> field changes size between Linux and Windows (see the trace-record problem on the <a href="#/r/clang">C Language</a> overview). Who makes the choice, and why the ISA doesn't, is on <a href="#/isa-defines/abi">ISA vs. ABI</a>.</p>
<p><strong>Signedness doesn't change with the data model.</strong></p>
<ul>
<li><strong>Plain <code>short</code>, <code>int</code>, <code>long</code>, and <code>long long</code></strong> always mean the signed types, on every platform.</li>
<li><strong>Only plain <code>char</code>'s signedness is implementation-defined.</strong> The ABI fixes it: signed on x86-64 Linux, Windows x64, and Apple arm64, and unsigned on AArch64 Linux. What that does to generated code is on <a href="#/c-extend/ref">Extension Instructions on AArch64</a>.</li>
<li><strong>Plain <code>char</code> is a distinct type</strong> from both <code>signed char</code> and <code>unsigned char</code>, even though it has the range and representation of one of them. So <code>char *</code> doesn't convert implicitly to <code>signed char *</code>, and an overload for <code>char</code> isn't picked for a <code>signed char</code>.</li>
<li><strong>A plain <code>int</code> bit-field</strong> such as <code>int b : 3;</code> is signed in C++ since C++14 ([class.bit]). In C it is still implementation-defined, so C code should write <code>signed int</code> or <code>unsigned int</code> for a bit-field.</li>
</ul>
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
<tr><th>Platform</th><th><code>int_fast8_t</code></th><th><code>int_fast16_t</code></th><th><code>int_fast32_t</code></th></tr>
<tr><td>glibc on any 64-bit target (x86-64, AArch64, RISC-V)</td><td>8 bits</td><td>64 bits</td><td>64 bits</td></tr>
<tr><td>musl</td><td>8 bits</td><td>32 bits</td><td>32 bits</td></tr>
<tr><td>Apple platforms</td><td>8 bits</td><td>16 bits</td><td>32 bits</td></tr>
<tr><td>Windows (MSVC)</td><td>8 bits</td><td>32 bits</td><td>32 bits</td></tr>
</table></div>
<ul>
<li><strong>glibc's 64-bit choice can hurt.</strong> An array of <code>int_fast16_t</code> takes 4 times the memory and cache of an array of <code>int16_t</code>. In a simulator's big tables, that costs far more than an occasional extension instruction saves.</li>
<li><strong>The choice can't change later.</strong> The fast types appear in library interfaces, so changing their width would break the ABI.</li>
<li><strong>Rule of thumb:</strong> fast types for locals and loop counters, exact types for anything stored in bulk (arrays, structs, trace records, file formats).</li>
</ul>

<h3 id="sec-portable">What Breaks Between LP64 and LLP64</h3>
<p>Code written on Linux or macOS usually assumes, without saying so, that <code>long</code> is 64 bits and as wide as a pointer. Each of these compiles cleanly on LP64 and fails on Windows x64:</p>
<div class="tbl"><table>
<tr><th>Pattern</th><th>What goes wrong on LLP64</th><th>Write instead</th></tr>
<tr><td>A pointer stored in <code>long</code></td><td>Truncated to 32 bits</td><td><code>uintptr_t</code> (see <a href="#/c-widths/tag">Pointer Tagging and uintptr_t</a>)</td></tr>
<tr><td>A byte count summed in <code>long</code> or <code>unsigned long</code></td><td>Wraps past 4 GiB</td><td><code>size_t</code> or <code>uint64_t</code></td></tr>
<tr><td><code>1ul &lt;&lt; 40</code></td><td><code>1ul</code> is 32 bits, so the shift is undefined</td><td><code>1ull &lt;&lt; 40</code>, or <code>UINT64_C(1) &lt;&lt; 40</code></td></tr>
<tr><td><code>printf("%ld", n)</code> for a <code>size_t</code></td><td>Reads 32 of the 64 bits passed</td><td><code>%zu</code></td></tr>
<tr><td>A struct with a <code>long</code> field written to a file</td><td>Different size and offsets</td><td>Exact-width fields</td></tr>
</table></div>
<p><strong>Literal suffixes set a minimum type, not a pointer-sized one.</strong> An integer literal's type is the first type in a list that can hold its value. The suffix picks the list, and so does the base: a hex, octal, or binary literal may also take the unsigned types.</p>
<div class="tbl"><table>
<tr><th>Suffix</th><th>Decimal literal</th><th>Hex, octal, or binary literal</th></tr>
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
<p><code>size_t</code> and <code>uintptr_t</code> answer different questions:</p>
<ul>
<li><strong><code>size_t</code></strong> only has to hold the size of the largest single object (more on <a href="#/c-index/sizet">What size_t Is</a>).</li>
<li><strong><code>uintptr_t</code></strong> is the integer type tied to pointers: a <code>void *</code> converted to it and back compares equal to the original.</li>
</ul>
<p>On flat 32-bit and 64-bit targets the two have the same width, but nothing requires it.</p>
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
<ul>
<li><strong>What it guarantees</strong> is the round trip: <code>void *</code> to <code>uintptr_t</code> and back gives the original pointer. It doesn't promise an exact size.</li>
<li><strong>It is optional,</strong> like the exact-width types. On a platform with no suitable integer type it doesn't exist, which is a compile error, better than silent truncation.</li>
<li><strong><code>long long</code> isn't a fix.</strong> It holds a pointer on ILP32, LP64, and LLP64 only by coincidence: it is at least 64 bits, with no tie to pointer size. It breaks on CHERI, and it is signed.</li>
</ul>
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
printf("checkpoint: %lu MiB\\n", footprint &gt;&gt; 20);</code></pre></li><li>Regions, summed in this order:<ul><li>Simulated DRAM, bank 0: 4 GiB</li><li>Simulated DRAM, bank 1: 2 GiB</li><li>Device and microarchitectural state: 512 MiB</li></ul></li><li>Linux build: GCC on x86-64 (LP64), prints <code>checkpoint: 6656 MiB</code></li><li>Windows build: MSVC for x64 (LLP64)</li><li>MSVC documents that converting an out-of-range value to a signed integer type keeps the low bits (wraps modulo 2<sup>N</sup>), and that <code>&gt;&gt;</code> on a negative signed value shifts in copies of the sign bit</li></ul>`,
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
<li><strong>Zero extension</strong> clears them, for unsigned types.</li>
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
<p>Unsigned wraparound is defined, so the compiler has to produce it. Signed overflow is undefined, so for a signed narrow type it may skip the extension when it can assume overflow never happens.</p>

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
<tr><th>Instruction</th><th>What it does</th><th>Notes</th></tr>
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
<li><strong>Apple platforms:</strong> <code>char</code> is signed, so the value would need <code>sxtb</code> instead.</li>
</ul>
</div>

<p class="refs">References: ISO/IEC 9899:2018 (C17), sections 6.3.1.1 (integer promotions) and 6.3.1.3 (signed and unsigned integers) · Arm, <em>Arm Architecture Reference Manual for A-profile Architecture</em>, the UBFM, SBFM, ADD (extended register), and LDR (register) instruction descriptions · Arm, <em>Procedure Call Standard for the Arm 64-bit Architecture (AAPCS64)</em>, parameter passing · Apple, "Writing ARM64 Code for Apple Platforms" · glibc, musl, and Apple <code>stdint.h</code> · GCC 15.2 and Clang 21.1 <code>-O2</code> output checked on Compiler Explorer · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., Appendix A (operand types and sizes)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trace replayer adds a 16-bit displacement to a base address. Which address does the compiled code produce, and which addresses would the wrong extension give?</p><p>Given:</p><ul><li>Source: <code>uint64_t ea(uint64_t base, int16_t disp) { return base + disp; }</code></li><li>Clang 21 at <code>-O2</code> for <code>aarch64-linux-gnu</code>: <code>add x0, x0, w1, sxth</code> then <code>ret</code></li><li>On entry, <code>x0</code> = 0x0000AAAAE3C41F40 (a heap address)</li><li>On entry, <code>w1</code> = 0x1234FF80. AAPCS64 leaves bits 16 to 31 of a 16-bit argument unspecified, and the caller, a hand-written assembly routine, left 0x1234 there.</li><li>Compare two variants: the same source with <code>uint16_t disp</code> (compiled as <code>add x0, x0, w1, uxth</code>), and a hand-written version that uses <code>add x0, x0, w1, sxtw</code></li></ul>`,
        a: `<ol class="steps"><li><strong>What the operand modifier reads.</strong> <code>sxth</code> takes only bits 0 to 15 of <code>w1</code> and ignores the rest, which is why the callee can tolerate whatever the caller left in bits 16 to 31.<div class="math chain"><span>\\(\\displaystyle h = \\texttt{0x1234FF80} \\mathbin{\\&amp;} \\texttt{0xFFFF} \\)</span><span>\\(\\displaystyle = \\texttt{0xFF80} \\)</span></div></li><li><strong>Sign-extend the halfword.</strong> Bit 15 of 0xFF80 is 1, so the value is negative: subtract 2<sup>16</sup> from its unsigned reading.<div class="math chain"><span>\\(\\displaystyle d_{\\text{s}} = 65{,}408\\ \\text{B} - 65{,}536\\ \\text{B} \\)</span><span>\\(\\displaystyle = -128\\ \\text{B} \\)</span></div></li><li><strong>The address.</strong> Add the extended displacement to the 64-bit base.<div class="math chain"><span>\\(\\displaystyle A_{\\text{sxth}} = \\texttt{0x0000AAAAE3C41F40} - 128\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x0000AAAAE3C41EC0}} \\)</span></div>This is what C asks for: an <code>int16_t</code> of −128 added to the base.</li><li><strong>Variant with <code>uint16_t</code>.</strong> <code>uxth</code> reads the same 16 bits but fills the upper bits with zeros, so 0xFF80 means +65,408 B.<div class="math chain"><span>\\(\\displaystyle A_{\\text{uxth}} = \\texttt{0x0000AAAAE3C41F40} + 65{,}408\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x0000AAAAE3C51EC0}} \\)</span></div>That is correct for a <code>uint16_t</code> source, but replaying a trace that stored −128 B as a <code>uint16_t</code> lands 64 KiB too high.</li><li><strong>Variant with <code>sxtw</code>.</strong> <code>sxtw</code> reads all 32 bits of <code>w1</code>, including the caller's leftover 0x1234. Bit 31 is 0, so the word is positive.<div class="math chain"><span>\\(\\displaystyle d_{\\text{w}} = \\texttt{0x1234FF80} \\)</span><span>\\(\\displaystyle = 305{,}463{,}168\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle A_{\\text{sxtw}} = \\texttt{0x0000AAAAE3C41F40} + 305{,}463{,}168\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{\\texttt{0x0000AAAAF5F91EC0}} \\)</span></div>About 291 MiB past the base, in whatever happens to be mapped there.</li><li><strong>What it shows.</strong> The extension has to match both the width and the signedness of the C type. A wider extension than the type picks up bits the ABI never promised, and the wrong signedness turns a small backward step into a jump of nearly 64 KiB forward.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>One C function compiles to different code for AArch64 Linux and for Apple silicon. Explain each version, and say what would change if the function returned <code>long</code>.</p><p>Given:</p><ul><li>Source: <code>int f(char c) { return c; }</code></li><li>Clang 21 at <code>-O2</code> for <code>aarch64-linux-gnu</code>: <code>and w0, w0, #0xff</code> then <code>ret</code></li><li>Clang 21 at <code>-O2</code> for <code>arm64-apple-macos</code>: <code>ret</code> alone</li><li>On Linux the code follows AAPCS64. On Apple platforms it follows Apple's arm64 ABI.</li></ul>`,
        a: `<ul>
<li><strong>Two things differ, not one.</strong> Plain <code>char</code> is unsigned on AArch64 Linux and signed on Apple platforms, and the two ABIs disagree on who extends a narrow argument.</li>
<li><strong>Linux.</strong> AAPCS64 leaves bits 8 to 31 of <code>w0</code> unspecified for a <code>char</code> argument. Returning it as an <code>int</code> requires the value 0 to 255, so the callee zero-extends with <code>and w0, w0, #0xff</code>, which is the same operation as <code>uxtb w0, w0</code>.</li>
<li><strong>Apple.</strong> Apple's ABI makes the caller sign- or zero-extend any argument narrower than 32 bits to 32 bits. <code>char</code> is signed there, so <code>w0</code> already holds the sign-extended <code>int</code> value, and the function is just <code>ret</code>. A hand-written caller in assembly that skipped the extension would break this function on Apple, but not on Linux.</li>
<li><strong>Returning <code>long</code>.</strong> Now the result needs 64 bits.
<ul>
<li>On Linux, the zero extension already covers it, because writing <code>w0</code> clears bits 32 to 63. The code would be <code>and x0, x0, #0xff</code> or the same <code>w</code> form.</li>
<li>On Apple, the caller's extension reaches only bit 31, so the callee must sign-extend from 32 to 64 bits with <code>sxtw x0, w0</code>. For <code>unsigned char</code> it would be <code>mov w0, w0</code>, the standalone zero extension from 32 bits, since <code>uxtw</code> exists only as an operand modifier.</li>
</ul></li>
<li><strong>Takeaway:</strong> where an extension appears depends on the type's signedness, the platform's <code>char</code>, and the ABI's split of work between caller and callee. When comparing instruction counts across platforms, check all three before blaming the compiler.</li>
</ul>`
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
<li><strong><code>ptrdiff_t</code></strong> (standard C) is the type of the difference of two pointers.</li>
<li><strong><code>ssize_t</code></strong> (POSIX) is a size that can also carry an error, as in <code>read()</code>, which returns a byte count or −1.</li>
</ul>
<p>The classic pitfall is counting down:</p>
<pre><code>for (size_t i = n - 1; i &gt;= 0; --i)   <span class="cm">// never terminates</span>
    use(a[i]);

for (size_t i = n; i-- &gt; 0; )          <span class="cm">// visits n - 1 down to 0, and is safe for n == 0</span>
    use(a[i]);</code></pre>
<p>An unsigned <code>i</code> is always <code>&gt;= 0</code>. After <code>i</code> reaches 0, <code>--i</code> wraps to <code>SIZE_MAX</code> instead of going negative. <code>-Wextra</code> (through <code>-Wtype-limits</code>) warns that the comparison is always true.</p>

<h3 id="sec-overflow">Signed and Unsigned Overflow</h3>
<ul>
<li><strong>Signed overflow is undefined behavior.</strong> <code>INT_MAX + 1</code> has no defined result, so the compiler may assume it never happens in a valid program. It may treat <code>i + 1 &gt; i</code> as always true, and it may widen a loop counter to 64 bits without worrying about where a 32-bit one would have wrapped (more cases in <a href="#/c-hood/ub">Undefined Behavior and the Optimizer</a>).</li>
<li><strong>Unsigned overflow is defined.</strong> An n-bit unsigned value wraps modulo 2<sup>n</sup>, so <code>UINT_MAX + 1 == 0</code>, and the compiler must produce that result whenever the program could observe it.</li>
</ul>
<p>Everything below follows from that asymmetry: a signed index gives the compiler a promise, and an unsigned 32-bit index gives it an obligation.</p>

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
<ul>
<li>With <code>size_t</code>, the widening disappears.</li>
<li>With <code>unsigned</code>, the widening is a 32-bit <code>mov</code>, because on x86-64 any write to a 32-bit register zero-extends into the full 64-bit register. Clang writes the same thing as <code>mov eax, esi</code>. Either way it is nearly free, and often the instruction that produced <code>i</code> already did it.</li>
<li>With <code>int</code>, it is a real <code>movsxd</code>, one instruction per access in straight-line code like this.</li>
</ul>

<h3 id="sec-signed">Signed Indices in Loops</h3>
<p>In a loop, a signed <code>int</code> index is usually not a cost at all. Because signed overflow is undefined, the compiler assumes <code>i</code> never wraps. It can then replace <code>i</code> with a 64-bit counter or a pointer, set up once before the loop:</p>
<ul>
<li>The sign extension happens once per loop entry, not once per iteration.</li>
<li>Strength reduction and vectorization (both explained in the next section) stay available, because the addresses the loop touches are known to be contiguous and the trip count is computable.</li>
</ul>
<p>So the one-instruction cost seen in <code>get()</code> above applies to non-loop code. Inside an optimized loop, a signed index is almost always as fast as <code>size_t</code>.</p>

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
<li>Offset indices, such as <code>arr[i + offset]</code>, where <code>i + offset</code> can wrap even though <code>i</code> can't.</li>
<li>Strides with an equality exit, such as <code>i += 2</code> with <code>i != end</code>, which never hits an odd <code>end</code>.</li>
<li>Inclusive bounds, such as <code>i &lt;= n</code>, which loops forever when <code>n</code> is <code>UINT_MAX</code>.</li>
<li>Mixing 32-bit and 64-bit variables in the index expression.</li>
</ul>
<p>What GCC 15 at <code>-O2</code> does with these, for a <code>float</code> loop with <code>restrict</code> pointers:</p>
<div class="tbl"><table>
<tr><th>Loop</th><th><code>int</code> index</th><th><code>unsigned</code> index</th><th><code>size_t</code> index</th></tr>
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
<ul>
<li>A <code>movsxd</code> or a 32-bit <code>mov</code> of the index inside the body means the widening happens every iteration.</li>
<li>One that appears only above the label means it happens once, on loop entry.</li>
</ul>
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
<li><strong>GCC:</strong> <code>-fopt-info-vec</code> lists vectorized loops, and <code>-fopt-info-vec-missed</code> lists the ones it gave up on with a reason.</li>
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
<ul>
<li><strong>Build the way you'll run:</strong> <code>-O2</code> or <code>-O3</code>, plus <code>-march=native</code> if the binary only runs on this host (it enables AVX2 or AVX-512, BMI, and so on). <code>-g</code> adds debug info without changing the code.</li>
<li><strong>Find the hot spots:</strong> <code>perf record -g ./sim</code> and <code>perf report</code> on Linux (see <a href="#/r/prof">Profiling with Perf</a>), or VTune. Then <code>perf stat -e cycles,instructions,branch-misses,cache-misses</code> tells you whether a hot function is limited by the front end, mispredictions, or memory (see <a href="#/perf-bounds">Bounds</a>).</li>
<li><strong>Read the assembly of the hot loop:</strong> <code>perf annotate</code> or Compiler Explorer. Look for spills to <code>[rsp+N]</code>, calls that weren't inlined, and scalar code where you expected vectors.</li>
<li><strong>Ask the compiler what it didn't do:</strong> <code>-fopt-info-vec-missed</code> (GCC) and <code>-Rpass-missed=loop-vectorize</code> (Clang) say why a loop didn't vectorize.</li>
<li><strong>Benchmark with care:</strong> pin the thread (<code>taskset</code>), fix the frequency or report cycles rather than time, repeat runs, and make sure the result is used so the work isn't deleted.</li>
</ul>

<h3 id="sec-alias">Aliasing and restrict</h3>
<p>If two pointers might point to overlapping memory, every store through one may change what the other reads. The compiler must then keep loads and stores in source order and reload values after each store.</p>
<pre><code>void add(float *dst, const float *a, const float *b, int n) {
    for (int i = 0; i &lt; n; i++) dst[i] = a[i] + b[i];
}</code></pre>
<p>Here <code>dst</code> might overlap <code>a</code> or <code>b</code>. GCC either keeps the loop scalar or vectorizes it behind a run-time overlap check, with a scalar copy as the fallback. Adding <code>restrict</code> to all three pointers promises no overlap, so the check and the fallback copy disappear:</p>
<pre><code>void add(float *restrict dst, const float *restrict a,
         const float *restrict b, int n);</code></pre>
<ul>
<li><strong>Strict aliasing helps automatically:</strong> pointers to different types (<code>float *</code> and <code>int *</code>) are assumed not to alias. But <code>char *</code> and <code>unsigned char *</code> may alias anything, so a loop that writes through a <code>uint8_t *</code> forces reloads of everything else.</li>
<li><strong>Copy to a local:</strong> reading a field like <code>cpu-&gt;rob_size</code> inside a loop that also writes through other pointers forces a reload each iteration. Copying it into a local first lets it stay in a register.</li>
<li><strong>Accumulate in a local:</strong> <code>for (...) stats-&gt;hits += f(i);</code> may store to memory each iteration. Summing into a local and storing once at the end avoids that.</li>
</ul>

<h3 id="sec-layout">Data Layout for the Cache</h3>
<p>A hot loop that touches one field of many records wastes most of every cache line it loads if the records are stored whole. That is the choice between an <em>array of structs</em> (AoS) and a <em>struct of arrays</em> (SoA):</p>
<pre><code>// AoS: one struct per cache block, all fields together
struct Line { uint64_t tag; uint8_t valid, dirty, lru; uint32_t fill_cycle; };
struct Line l2[SETS][WAYS];

// SoA: each field in its own array, so a tag search reads only tags
struct L2 {
    uint64_t tag[SETS][WAYS];
    uint8_t  valid[SETS][WAYS];
    uint8_t  lru[SETS][WAYS];
    uint32_t fill_cycle[SETS][WAYS];
};</code></pre>
<ul>
<li><strong>Use SoA</strong> for fields a loop scans across many entries (tags, ready bits, source tags), which also makes them vectorizable (see <a href="#/r/avx">AVX and SIMD</a>).</li>
<li><strong>Use AoS</strong> for fields always used together on one entry.</li>
<li><strong>Split hot and cold fields:</strong> keep the per-cycle fields in a small struct and move debug strings and statistics to a parallel array.</li>
<li><strong>Use indices instead of pointers:</strong> a <code>uint32_t</code> index into an array is half the size of a pointer, survives <code>realloc</code>, and keeps linked structures (free lists, LRU stacks) inside one block of memory.</li>
<li><strong>Walk memory in order:</strong> loop over the last index of a row-major array innermost.</li>
</ul>

<h3 id="sec-branch">Branches</h3>
<p>A predictable branch is nearly free, and an unpredictable one costs a pipeline flush of 15 to 20 cycles on current big cores. Data-dependent conditions in simulators (is this way valid, did this tag match, is this operand ready) are often unpredictable.</p>
<pre><code>// branchy: one branch per element, mispredicts when cond is random
for (i = 0; i &lt; n; i++) if (v[i] &lt; t) count++;

// branchless: the comparison becomes data (setl / adc), no branch to miss
for (i = 0; i &lt; n; i++) count += v[i] &lt; t;

// select without a branch: compiles to cmov
int lat = hit ? L1_LAT : MISS_LAT;</code></pre>
<ul>
<li><strong>Branchless isn't always faster:</strong> it turns a control dependency into a data dependency, so when the branch is well predicted, the branchy code can win by not waiting on the data.</li>
<li><strong><code>__builtin_expect(x, 0)</code></strong> (C23 offers no standard spelling, and C++20 has <code>[[unlikely]]</code>) moves the unlikely path out of line. It changes layout, not the hardware predictor.</li>
<li><strong>Lookup tables</strong> replace a chain of <code>if</code>s or a <code>switch</code> with one load, which is good when the table stays in L1.</li>
<li><strong>Bit tricks</strong> replace loops over flags: <code>__builtin_ctz(mask)</code> finds the first ready entry, <code>__builtin_popcount(mask)</code> counts them, and <code>mask &amp;= mask - 1</code> clears the lowest set bit.</li>
</ul>

<h3 id="sec-arith">Arithmetic That Costs More Than It Looks</h3>
<div class="tbl"><table>
<tr><th>Code</th><th>Cost</th><th>Cheaper form</th></tr>
<tr><td><code>x / y</code>, <code>x % y</code> with run-time <code>y</code></td><td>A hardware divide: Agner Fog lists 35 to 88 cycles of latency for a 64-bit <code>div</code> on Skylake, and about 15 cycles on Ice Lake</td><td>Make <code>y</code> a power of two and use a shift or mask, or keep it a compile-time constant</td></tr>
<tr><td><code>x / 10</code> with constant divisor</td><td>A multiply by a magic constant and a shift: <code>x * 0xCCCCCCCD &gt;&gt; 35</code> for unsigned 32-bit</td><td>Already done by the compiler</td></tr>
<tr><td><code>x / 2</code> on a signed <code>int</code></td><td>Shift plus a fix-up for negative values (3 or 4 instructions)</td><td>Use <code>unsigned</code> when the value can't be negative, then it is one shift</td></tr>
<tr><td><code>idx = (idx + 1) % size</code> in a ring buffer</td><td>A divide per step if <code>size</code> isn't a constant</td><td><code>if (++idx == size) idx = 0;</code>, or a power-of-two size with <code>&amp; (size - 1)</code></td></tr>
<tr><td><code>double</code> where <code>float</code> or integers suffice</td><td>Half as many lanes per vector</td><td>Use the narrowest type that holds the range</td></tr>
<tr><td><code>pow(x, 2)</code>, <code>fabs</code> through a non-inlined call</td><td>A library call</td><td><code>x * x</code>, and <code>-fno-math-errno</code> so the compiler can inline math builtins</td></tr>
</table></div>
<p>Floating-point reductions don't vectorize by default, because reordering a sum changes its rounding. <code>-ffast-math</code> (or just <code>-fassociative-math -fno-signed-zeros -fno-trapping-math</code>) permits it. Without them, GCC keeps strict left-to-right order: on a Haswell target it loads 8 floats at a time and then adds them one by one with 8 dependent <code>vaddss</code> instructions.</p>

<h3 id="sec-calls">Inlining, LTO, and PGO</h3>
<ul>
<li><strong><code>static inline</code> in a header</strong> lets every caller inline a small hot function, such as a set-index or tag computation.</li>
<li><strong>Link-time optimization</strong> (<code>-flto</code>) inlines across <code>.c</code> files, so splitting the simulator into many files no longer costs calls in the per-cycle loop.</li>
<li><strong>Profile-guided optimization</strong> (<code>-fprofile-generate</code>, run on representative traces, then <code>-fprofile-use</code>) lays out hot paths as fall-through, inlines what is actually hot, and orders <code>switch</code> cases by frequency. Gains of 10% to 30% are common for branchy, interpreter-like code, which describes most simulators.</li>
<li><strong>Function attributes</strong> such as <code>__attribute__((hot))</code>, <code>cold</code>, <code>noinline</code>, and <code>always_inline</code> override the heuristics where measurement says they are wrong.</li>
</ul>

<h3 id="sec-alloc">Allocation in Hot Paths</h3>
<ul>
<li><strong>Allocate at configuration time:</strong> every hardware structure has a fixed capacity, so its storage can be allocated once, when the model is built. ROB, queues, MSHRs, and caches all fit this.</li>
<li><strong>Free lists over <code>malloc</code>:</strong> for objects created and destroyed every cycle (in-flight µops, memory requests), keep a pool array plus a free list of indices. Allocate and free are then a push and a pop.</li>
<li><strong>Arenas for phase-lifetime data:</strong> bump-pointer allocate everything for one phase (a trace chunk, a sampling interval) and free it all at once by resetting the pointer.</li>
<li><strong>Grow geometrically:</strong> when a dynamic array must grow, double its capacity, so the total copying stays linear in the final size.</li>
</ul>
<p class="refs">References: GCC manual, "Options That Control Optimization" and "Common Function Attributes" · Agner Fog, <em>Optimizing Software in C++</em> and <em>Instruction Tables</em> · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em> · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, 6th ed., section 2.3 (compiler optimizations that reduce miss rate, including loop interchange and blocking) · Ulrich Drepper, "What Every Programmer Should Know About Memory," 2007</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A model of Golden Cove's 97-entry scheduler stores each entry as a 32 B struct (<code>uint64_t pc</code>, <code>uint16_t src1, src2, dst</code>, <code>uint8_t rdy1, rdy2</code>, <code>uint32_t opcode</code>, <code>uint64_t seq</code>). Each wakeup compares a destination tag against <code>src1</code> and <code>src2</code> of every entry. The array starts on a 64 B boundary. How many 64 B lines does one wakeup scan touch, and how many after moving <code>src1</code> and <code>src2</code> into their own arrays (each 64 B aligned)?</p>`,
        a: `<ol>
<li>AoS: the scan touches every entry, so it touches the whole array: 97 entries × 32 B/entry = 3,104 B.</li>
<li>3,104 B / 64 B/line = 48.5, so <strong>49 lines</strong>, of which only the 4 B of tags per 32 B entry are used: 4 B / 32 B = 12.5% of the bytes loaded.</li>
<li>SoA: <code>src1</code> is 97 entries × 2 B/entry = 194 B, and 194 B / 64 B/line = 3.03, so 4 lines. <code>src2</code> is the same, 4 lines.</li>
<li>Total: 4 lines + 4 lines = <strong>8 lines</strong>, about 6 times fewer (49 lines / 8 lines ≈ 6.1). The two arrays also hold 16 tags per 32 B vector register, so the compare can be vectorized.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>A cache model counts, for 4,000,000 accesses, how many have a reuse distance under a threshold: <code>for (i) if (dist[i] &lt; T) near++;</code>. The compiler emitted a conditional branch, and about half the distances fall under <code>T</code> in random order. The host is a Golden Cove P-core at 4.9 GHz, the loop runs at 1 cycle per element when the branch is predicted, and a misprediction costs 17 cycles. Estimate the loop's time branchy and branchless, and say when the branchy version would win.</p>`,
        a: `<ol>
<li>Random 50/50 outcomes mispredict about half the time: 4,000,000 elements × 0.5 mispredicts/element = 2,000,000 mispredicts.</li>
<li>Branchy cycles: 4,000,000 elements × 1 cycle/element + 2,000,000 mispredicts × 17 cycles/mispredict = 4,000,000 cycles + 34,000,000 cycles = 38,000,000 cycles. Time: 38,000,000 cycles / 4.9 GHz ≈ <strong>7.76 ms</strong>.</li>
<li>Branchless (<code>near += dist[i] &lt; T;</code>, a compare and an add with carry or <code>setl</code>): 4,000,000 elements × 1 cycle/element = 4,000,000 cycles, and 4,000,000 cycles / 4.9 GHz ≈ <strong>0.82 ms</strong>, about 9.5 times faster. With AVX2 the compiler can also vectorize it, 8 elements per compare.</li>
<li>The branchy version wins when the outcome is predictable, for example if <code>dist</code> is sorted, or nearly all distances fall on one side of <code>T</code>. Then mispredictions vanish and the branch adds no data dependency.</li>
</ol>`
      },
      {
        q: `<p>A simulator spends 40% of its time in <code>void tick(Core *c)</code>, which loops over the ROB reading <code>c-&gt;rob[i]</code>, <code>c-&gt;cycle</code>, and <code>c-&gt;rob_size</code>, and incrementing <code>c-&gt;stats.retired</code> and <code>c-&gt;stats.stall[reason]</code>. <code>perf annotate</code> shows reloads of <code>c-&gt;cycle</code> and <code>c-&gt;rob_size</code> every iteration. Why, and how do you fix it without changing behavior?</p>`,
        a: `<ul>
<li>The compiler keeps <code>c-&gt;cycle</code> and <code>c-&gt;rob_size</code> in registers only if it can prove that nothing in the loop writes them. The loop stores integers every iteration (<code>c-&gt;stats.retired</code>, <code>c-&gt;stats.stall[reason]</code>, and possibly ROB entry fields), and any store the compiler can't separate from those two fields counts as a possible write.</li>
<li>Typical culprits: a store through another pointer of the same integer type, a store through a <code>char *</code> or <code>uint8_t *</code> (character types may alias anything), or a call to a function that isn't inlined and can reach <code>c</code>. Any one of them forces a reload after it.</li>
<li><strong>Fix:</strong> copy the read-only values into locals before the loop (<code>uint64_t now = c-&gt;cycle; int n = c-&gt;rob_size;</code>), count into local variables or a local array, and add them to <code>c-&gt;stats</code> once after the loop. The behavior is the same because nothing in the loop legitimately changes <code>cycle</code> or <code>rob_size</code>.</li>
<li>Check the result in the assembly: the loop should have no loads from <code>[rdi+offset of cycle]</code> and one store per counter after the loop.</li>
</ul>`
      }
    ]
  }
}
]);
