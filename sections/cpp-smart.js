/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Smart Pointers: unique_ptr, shared_ptr and its control block, make_shared, atomic count costs, weak_ptr.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-smart",
  region: "cpph",
  title: "Smart Pointers",
  sections: [{ id: "unique", label: "unique_ptr Is One Pointer" }, { id: "shared", label: "shared_ptr and Its Control Block" }, { id: "make-shared", label: "make_shared: One Allocation" }, { id: "counts", label: "What the Reference Counts Cost" }, { id: "weak", label: "weak_ptr" }],
  body: `
<h3 id="sec-unique">unique_ptr Is One Pointer</h3>
<p>Being written.</p>
<h3 id="sec-shared">shared_ptr and Its Control Block</h3>
<p>Being written.</p>
<h3 id="sec-make-shared">make_shared: One Allocation</h3>
<p>Being written.</p>
<h3 id="sec-counts">What the Reference Counts Cost</h3>
<p>Being written.</p>
<h3 id="sec-weak">weak_ptr</h3>
<p>Being written.</p>
`,
  practice: {
    guided: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }],
    interview: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }]
  }
}
]);
