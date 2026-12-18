/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Object Lifetime and RAII: why vector needs a destructor, copies, moves, the rules of three, five and zero, unwinding.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-lifetime",
  region: "cpph",
  title: "Object Lifetime and RAII",
  sections: [{ id: "handle", label: "A Vector Is a Handle to Heap Memory" }, { id: "dtor", label: "Why the Class Needs a Destructor" }, { id: "copy", label: "Shallow Copies and Double Frees" }, { id: "move", label: "Move Operations" }, { id: "rules", label: "The Rules of Three, Five, and Zero" }, { id: "implicit", label: "What the Compiler Generates" }, { id: "unwind", label: "Destructors on Every Exit Path" }],
  body: `
<h3 id="sec-handle">A Vector Is a Handle to Heap Memory</h3>
<p>Being written.</p>
<h3 id="sec-dtor">Why the Class Needs a Destructor</h3>
<p>Being written.</p>
<h3 id="sec-copy">Shallow Copies and Double Frees</h3>
<p>Being written.</p>
<h3 id="sec-move">Move Operations</h3>
<p>Being written.</p>
<h3 id="sec-rules">The Rules of Three, Five, and Zero</h3>
<p>Being written.</p>
<h3 id="sec-implicit">What the Compiler Generates</h3>
<p>Being written.</p>
<h3 id="sec-unwind">Destructors on Every Exit Path</h3>
<p>Being written.</p>
`,
  practice: {
    guided: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }],
    interview: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }]
  }
}
]);
