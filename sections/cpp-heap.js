/* Page of the region C++ Under the Hood (cpph), registered with addPages().
   Heap Allocation Down to the Kernel: new and delete, glibc ptmalloc chunks, bins, arenas, brk and mmap, allocators for hot paths.
   Sizes and layouts are for GCC 15 and libstdc++ on x86-64 Linux (Itanium
   C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cpph", [
{
  id: "cpp-heap",
  region: "cpph",
  title: "Heap Allocation Down to the Kernel",
  sections: [{ id: "new", label: "From new to malloc and Back" }, { id: "arraynew", label: "new[] and the Array Cookie" }, { id: "chunks", label: "The Chunk Header" }, { id: "free-chunks", label: "Free Chunks Hold Their Own Links" }, { id: "bins", label: "The Bins" }, { id: "malloc-path", label: "What malloc Searches" }, { id: "free-path", label: "What free Does" }, { id: "top", label: "The Top Chunk and brk" }, { id: "mmap", label: "Large Blocks and the mmap Threshold" }, { id: "arenas", label: "Arenas and Threads" }, { id: "frag", label: "Fragmentation" }, { id: "hotpath", label: "Keeping malloc off the Hot Path" }, { id: "others", label: "jemalloc and tcmalloc" }],
  body: `
<h3 id="sec-new">From new to malloc and Back</h3>
<p>Being written.</p>
<h3 id="sec-arraynew">new[] and the Array Cookie</h3>
<p>Being written.</p>
<h3 id="sec-chunks">The Chunk Header</h3>
<p>Being written.</p>
<h3 id="sec-free-chunks">Free Chunks Hold Their Own Links</h3>
<p>Being written.</p>
<h3 id="sec-bins">The Bins</h3>
<p>Being written.</p>
<h3 id="sec-malloc-path">What malloc Searches</h3>
<p>Being written.</p>
<h3 id="sec-free-path">What free Does</h3>
<p>Being written.</p>
<h3 id="sec-top">The Top Chunk and brk</h3>
<p>Being written.</p>
<h3 id="sec-mmap">Large Blocks and the mmap Threshold</h3>
<p>Being written.</p>
<h3 id="sec-arenas">Arenas and Threads</h3>
<p>Being written.</p>
<h3 id="sec-frag">Fragmentation</h3>
<p>Being written.</p>
<h3 id="sec-hotpath">Keeping malloc off the Hot Path</h3>
<p>Being written.</p>
<h3 id="sec-others">jemalloc and tcmalloc</h3>
<p>Being written.</p>
`,
  practice: {
    guided: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }],
    interview: [{ q: `<p>Being written.</p>`, a: `<p>Being written.</p>` }]
  }
}
]);
