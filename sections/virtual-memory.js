/* Section: Virtual memory
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "vm"). */

section({
  id: "vm",
  name: "Virtual Memory",
  cap: "Address translation, TLBs, page walks, and virtualization",
  body: `
<p>Every load, store, and instruction fetch uses a virtual address, and the hardware must translate it before the access can finish. These pages build that up in order: the page table, the walk that reads it, the TLBs that avoid the walk, the hardware that makes the remaining walks faster, and then one TLB miss followed in full detail. Three more cover TLB shootdowns, the cost of changing a translation that other cores may hold, and the last one adds the second layer of translation that a virtual machine needs. What the OS does with the page tables (filling them on demand, evicting pages, mapping files) is in <a href="#/r/osmem">OS Memory Management</a>.</p>`,
  practice: {
    guided: [
      {
        q: `<p>A loop runs on a Zen 4 core with 4 KB pages. Assume:</p><ul><li>Per 1,000 loads, 20 miss the L1 DTLB, and 4 of those also miss the L2 DTLB.</li><li>An L2 DTLB hit adds 7 cycles to the load, and a page walk adds 45 cycles on average.</li><li>None of this latency overlaps with other work.</li></ul><p>Find the average translation cycles added per load. Then find it again if 2 MB pages cut the L2 DTLB misses to 0.5 per 1,000 loads and the walks to 30 cycles, with the L1 DTLB miss count unchanged.</p>`,
        a: `<ol><li><strong>4 KB pages:</strong> the 16 L1 misses that hit the L2 DTLB add 16 &times; 7 = 112 cycles, and the 4 walks add 4 &times; (7 + 45) = 208 cycles (each walk starts after the L2 DTLB lookup misses). Per load: (112 + 208) / 1,000 = <strong>0.32 cycles</strong>.</li><li><strong>2 MB pages:</strong> 19.5 L2 hits add 19.5 &times; 7 = 136.5 cycles, and 0.5 walks add 0.5 &times; (7 + 30) = 18.5 cycles. Per load: 155 / 1,000 = <strong>0.155 cycles</strong>, half as much.</li></ol><p>The walks were 65% of the cost with 4 KB pages (208 of 320) and are 12% with 2 MB pages, so after the change the L2 DTLB's hit latency is what is left to attack.</p>`
      }
    ],
    interview: [
      {
        q: `<p>Two processes both map the same shared library, so its code lives in the same physical frames for both. Assume physically tagged L1, L2, and L3 caches, PCID-tagged TLB entries, and library mappings that are not marked global. When the processes alternate on one core, which structures can share the library's state between them and which can't? What would change with virtually tagged caches?</p>`,
        a: `<ul><li><strong>Caches:</strong> they are physically tagged, so a line of library code fetched by one process hits for the other. The processes share one copy at every cache level.</li><li><strong>TLBs:</strong> each entry carries the PCID of the process that filled it, so the other process can't use it, even though both entries map the same frame. Each process fills its own entries for the library, and they compete for TLB capacity.</li><li><strong>Page tables:</strong> each process has its own leaf entries for the library, so walks don't share entries either. The lines that hold the page tables are separate.</li><li><strong>Virtually tagged caches:</strong> the same physical line would have two virtual names (synonyms) if the library sat at different virtual addresses in the two processes, so the cache would hold two copies of it. For shared writable data, a write through one name would also leave the other copy stale. The cache would need address-space tags, a flush on every switch, or synonym detection, which is why L1 caches are VIPT and not virtually tagged.</li></ul>`
      }
    ]
  }
}, [
{
  id: "virtual-memory",
  region: "vm",
  title: "Virtual and Physical Memory",
  sections: [
    { id: "motivation", label: "Motivation" },
    { id: "pages-page-tables", label: "Pages and Page Tables" },
    { id: "multilevel", label: "Multilevel Page Tables" }
  ],
  body: `
<h3 id="sec-motivation">Motivation</h3>
<p>The simplest machine lets every load and store use a physical address directly. Small microcontrollers such as Arm Cortex-M parts still work that way, with at most a memory protection unit that checks a handful of address ranges. On a machine that runs many programs at once, using only physical addresses causes problems that virtual memory solves (Hennessy &amp; Patterson, Appendix B):</p>
<ul>
<li><strong>Protection:</strong> with physical addresses alone, any program can read or overwrite another program's memory or the kernel's. A page table lists exactly which frames a process can touch and how (read, write, execute, user or kernel), and the hardware checks every access.</li>
<li><strong>Relocation:</strong> a program linked for fixed addresses could only run where those addresses happen to be free. With translation, every process can use the same layout (code near the bottom, stack near the top), and the OS places its pages in whatever frames are free, at load time or later.</li>
<li><strong>Fragmentation:</strong> giving each program one contiguous chunk of physical memory, as base-and-bound registers do, leaves free memory scattered in gaps too small to use. Pages let a large contiguous virtual region map onto scattered 4 KB frames, so any free frame is usable.</li>
<li><strong>Capacity and sparse use:</strong> a process can reserve far more address space than it touches. Its heap and stack sit terabytes apart, and only the pages it actually uses take frames, so physical memory holds the hot pages of many processes and the rest can wait on disk.</li>
<li><strong>Sharing:</strong> two virtual pages can map the same frame. Shared libraries, copy-on-write after <code>fork</code>, and memory-mapped files all rely on that.</li>
</ul>
<p>Each process sees its own virtual address space, and the hardware translates every virtual address (VA) to a physical address (PA) using page tables that the OS manages. The cost is a translation on every instruction fetch, load, and store. The rest of this page covers the tables, and <a href="#/walk-steps">The Page Walk</a> covers how they are read. <a href="#/tlb">Translation Lookaside Buffers</a> and <a href="#/page-walk">Faster Page Walks</a> cover the hardware that makes translation nearly free.</p>
<h3 id="sec-pages-page-tables">Pages and Page Tables</h3>
<p>Memory is divided into pages (commonly 4 KB; 16 KB on Apple's ARM systems). A VA splits into a virtual page number and an offset; translation maps the page number to a physical frame and keeps the offset. The figure shows the split for one address, with a made-up frame number:</p>
<div class="tbl"><svg viewBox="0 0 680 296" role="img" aria-label="The x86-64 virtual address 0x0000555555559ABC with 4 KB pages. Bits 47 to 12, 36 bits, are the virtual page number, 0x555555559. Bits 11 to 0, 12 bits, are the page offset, 0xABC. The page table, or a TLB hit, maps the virtual page number to physical frame number 0x1A2B3, which fills bits 51 to 12 of the physical address. The offset is copied unchanged, so the physical address is 0x1A2B3ABC." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrVPN" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Virtual address 0x0000555555559ABC (x86-64, 48-bit virtual addresses, 4 KB pages)</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)"><text x="22" y="40">47</text><text x="498" y="40" text-anchor="end">12</text><text x="502" y="40">11</text><text x="658" y="40" text-anchor="end">0</text><text x="22" y="262">51</text><text x="498" y="262" text-anchor="end">12</text><text x="502" y="262">11</text><text x="658" y="262" text-anchor="end">0</text></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="20" y="46" width="480" height="50" rx="3"/><rect x="20" y="196" width="480" height="50" rx="3"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="500" y="46" width="160" height="50" rx="3"/><rect x="500" y="196" width="160" height="50" rx="3"/></g>
<rect x="130" y="124" width="260" height="40" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="260" y="63">Virtual page number (VPN)</text><text x="580" y="63">Page offset</text><text x="260" y="140">Page table (or a TLB hit)</text><text x="260" y="213">Physical frame number (PFN)</text><text x="580" y="213">Page offset</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="260" y="77">36 bits</text><text x="580" y="77">12 bits</text><text x="260" y="156">maps VPN 0x555555559 to PFN 0x1A2B3</text><text x="260" y="227">40 bits (52-bit physical addresses)</text><text x="580" y="227">12 bits</text></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="260" y="91" style="fill:var(--trace)">0x555555559</text><text x="580" y="91" style="fill:var(--pad)">0xABC</text><text x="260" y="241" style="fill:var(--trace)">0x1A2B3</text><text x="580" y="241" style="fill:var(--pad)">0xABC</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrVPN)"><path d="M260,96 V122"/><path d="M260,164 V194"/><path d="M580,96 V194"/></g>
<text x="572" y="150" text-anchor="end" style="fill:var(--muted);font-size:11px">copied unchanged</text>
<text x="20" y="286" style="fill:var(--muted);font-size:11px">Physical address 0x1A2B3ABC: translation replaces the page number and keeps the low 12 bits.</text>
</svg></div>
<p>A page table entry holds the frame number plus permission and status bits: present, read/write, execute-disable, user/supervisor, accessed, and dirty.</p>
<h3 id="sec-multilevel">Multilevel Page Tables</h3>
<p>A flat table for a 48-bit address space with 4 KB pages needs 2<sup>36</sup> entries × 8 bytes = 512 GB per process, almost all of it describing addresses the process never uses. A multilevel (radix) table instead splits the page number into one index per level, and each table holds pointers to the tables one level down. On x86-64, each level indexes 9 bits into a 4 KB table of 512 entries: 9 + 9 + 9 + 9 + 12 = 48 bits. A fifth level extends this to 57 bits. Armv8 and RISC-V Sv48 use the same radix structure with their own entry formats. The figure walks one address through all four levels:</p>
<div class="tbl"><svg viewBox="0 0 680 404" role="img" aria-label="A 4-level x86-64 page walk for the virtual address 0x0000555555559ABC. The address splits into PML4 index 170 (bits 47 to 39), PDPT index 341 (bits 38 to 30), PD index 170 (bits 29 to 21), PT index 345 (bits 20 to 12), and page offset 0xABC (bits 11 to 0). CR3 points to the base of the PML4 table. Entry 170 of the PML4 points to the base of a PDPT, entry 341 of that PDPT points to a page directory, entry 170 of the page directory points to a page table, and entry 345 of the page table points to the 4 KB data page, where the offset selects byte 0xABC. Each table is 512 entries of 8 bytes, one 4 KB page. The walk is 4 dependent loads before the data access." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrWalkI" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--trace)"/></marker><marker id="arrWalkP" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--pad)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Walking the x86-64 4-level page table for 0x0000555555559ABC</text>
<g style="fill:var(--muted);font-size:11px;font-weight:600"><text x="20" y="68">Virtual</text><text x="20" y="82">address</text></g>
<rect x="100" y="46" width="105" height="50" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><rect x="205" y="46" width="105" height="50" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><rect x="310" y="46" width="105" height="50" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><rect x="415" y="46" width="105" height="50" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><rect x="520" y="46" width="140" height="50" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="152.5" y="63">PML4 index</text><text x="257.5" y="63">PDPT index</text><text x="362.5" y="63">PD index</text><text x="467.5" y="63">PT index</text><text x="590" y="63">Page offset</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="152.5" y="77">bits 47–39</text><text x="257.5" y="77">bits 38–30</text><text x="362.5" y="77">bits 29–21</text><text x="467.5" y="77">bits 20–12</text><text x="590" y="77">bits 11–0</text></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="152.5" y="91" style="fill:var(--trace)">170</text><text x="257.5" y="91" style="fill:var(--trace)">341</text><text x="362.5" y="91" style="fill:var(--trace)">170</text><text x="467.5" y="91" style="fill:var(--trace)">345</text><text x="590" y="91" style="fill:var(--pad)">0xABC</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="112.5" y="150" width="80" height="160" rx="2"/><rect x="217.5" y="150" width="80" height="160" rx="2"/><rect x="322.5" y="150" width="80" height="160" rx="2"/><rect x="427.5" y="150" width="80" height="160" rx="2"/><rect x="540" y="150" width="100" height="160" rx="2"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1"><rect x="112.5" y="196" width="80" height="14"/><rect x="217.5" y="250" width="80" height="14"/><rect x="322.5" y="196" width="80" height="14"/><rect x="427.5" y="251" width="80" height="14"/></g><rect x="540" y="252" width="100" height="10" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1"/>
<g style="fill:var(--trace);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="152.5" y="207">[170]</text><text x="257.5" y="261">[341]</text><text x="362.5" y="207">[170]</text><text x="467.5" y="262">[345]</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="152.5" y="326" style="fill:var(--ink);font-weight:600">PML4</text><text x="152.5" y="340">512 × 8 B = 4 KB</text><text x="257.5" y="326" style="fill:var(--ink);font-weight:600">PDPT</text><text x="257.5" y="340">512 × 8 B = 4 KB</text><text x="362.5" y="326" style="fill:var(--ink);font-weight:600">PD</text><text x="362.5" y="340">512 × 8 B = 4 KB</text><text x="467.5" y="326" style="fill:var(--ink);font-weight:600">PT</text><text x="467.5" y="340">512 × 8 B = 4 KB</text><text x="590" y="326" style="fill:var(--ink);font-weight:600">Data page</text><text x="590" y="340">4 KB frame, byte 0xABC</text></g>
<rect x="20" y="150" width="64" height="30" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><text x="52" y="170" text-anchor="middle" style="fill:var(--pad);font-size:12px;font-family:var(--mono)">CR3</text>
<g style="fill:var(--muted);font-size:10px"><text x="20" y="196">physical base</text><text x="20" y="208">of the PML4</text></g>
<g style="stroke:var(--trace);stroke-width:1.5;fill:none" marker-end="url(#arrWalkI)"><path d="M152.5,96 V194"/><path d="M257.5,96 V248"/><path d="M362.5,96 V194"/><path d="M467.5,96 V249"/><path d="M590,96 V250"/></g>
<g style="stroke:var(--pad);stroke-width:1.5;fill:none" marker-end="url(#arrWalkP)"><path d="M84,158 H110"/><path d="M192.5,203 H204.5 V158 H215.5"/><path d="M297.5,257 H309.5 V158 H320.5"/><path d="M402.5,203 H414.5 V158 H425.5"/><path d="M507.5,258 H519.5 V158 H538"/></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="372">Each entry holds the physical address of the next table, so the walk is 4 dependent loads before the data access.</text>
<text x="20" y="390">Only tables in use exist: mapping one aligned 2 MB region takes one table per level, 16 KB in all.</text></g>
</svg></div>
<p>A multilevel table allocates its lower-level tables lazily. A page table (covering 2 MB), page directory (1 GB), or PDPT (512 GB) exists only once some page in its range has been mapped. Until then, the entry above it is not present, which marks that whole range unmapped with a single entry. The page-fault handler builds the missing tables on the first touch of a page (see <a href="#/demand-paging/first-touch">Filling the Path on a First Touch</a>), and a new process starts with only its top-level table. How the OS fills, evicts, and shares pages is covered in <a href="#/demand-paging">Demand Paging and Copy-on-Write</a>, <a href="#/page-replacement">Page Replacement</a>, and <a href="#/mmap">Memory Mapping</a>.</p>
<details class="ex"><summary>Worked example: how many levels does a page table need?</summary>
<p><strong>Question.</strong> A core implements Armv8-A with the 16 KB translation granule (16 KB pages, as on Apple's ARM systems) and 48-bit virtual addresses. Every page table is one 16 KB page of 8-byte descriptors, and each level of the walk indexes one table. How many levels does a walk need, and how many entries of the top-level table can be used? How does the answer change for 47-bit virtual addresses?</p>
<ol>
<li><strong>Page offset.</strong> 16 KB = 2<sup>14</sup> bytes, so the offset is bits 13–0: <strong>14 bits</strong>, which translation never touches.</li>
<li><strong>Bits to translate.</strong> 48 − 14 = <strong>34</strong> bits of virtual page number.</li>
<li><strong>Bits per level.</strong> One table holds 16 KB / 8 B = 2048 = 2<sup>11</sup> descriptors, so each level resolves <strong>11 bits</strong>.</li>
<li><strong>Levels.</strong> ⌈34 / 11⌉ = ⌈3.09⌉ = <strong>4 levels</strong>. Three full levels cover 33 bits, so the top level resolves the single leftover bit, bit 47, and only <strong>2 of its 2048 entries</strong> can be used. Arm's specification defines that level 0 table with exactly 2 entries.</li>
<li><strong>47-bit addresses.</strong> 47 − 14 = 33 = 3 × 11, so exactly <strong>3 levels</strong>, each table fully used. The one extra address bit costs a whole extra dependent load on every walk that misses the page-walk caches.</li>
</ol>
<p>The general rule: levels = ⌈(VA bits − log<sub>2</sub> page size) / log<sub>2</sub>(page size / PTE size)⌉. Address widths that divide evenly (36 or 47 bits for this granule, 39 or 48 bits for 4 KB pages) waste nothing at the top.</p>
</details>`,
  practice: {
    guided: [
      {
        q: `<p>On x86-64 with 4-level paging and 4 KB pages, split the virtual address 0x00007F3A12345678 into its page-table indices and page offset.</p>`,
        a: `<ol><li>Layout: bits 47–39 (PML4), 38–30 (PDPT), 29–21 (PD), 20–12 (PT), 11–0 (offset).</li><li>Offset: low 12 bits = <strong>0x678</strong>.</li><li>Shift and mask 9 bits for each level: PML4 = <strong>254</strong>, PDPT = <strong>232</strong>, PD = <strong>145</strong>, PT = <strong>325</strong>.</li><li>A walk reads PML4[254] → PDPT[232] → PD[145] → PT[325], then adds 0x678 to the frame address: up to 4 memory accesses per TLB miss.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A Linux process on x86-64 uses 4-level paging with 4 KB pages and no huge pages. It has touched every page of these regions and nothing else:</p><ul><li>Code and data: 3 MB starting at 0x00400000</li><li>Heap: 64 MB starting at 0x01000000</li><li>Stack: 132 KB ending just below 0x7FFFFFFFF000</li><li>A shared library: 2 MB starting at 0x7F0000000000</li></ul><p>How many page-table pages does the user half of its address space use (count the PML4, but not the kernel's tables), how much memory is that, and when was each one allocated?</p>`,
        a: `<ol><li><strong>Page tables (each covers 2 MB).</strong> Code and data span 0x00400000 to 0x006FFFFF, which is 2 MB regions 2 and 3: 2 tables. The heap spans 0x01000000 to 0x04FFFFFF, 64 MB starting on a 2 MB boundary: 32 tables. The stack spans 0x7FFFFFFDE000 to 0x7FFFFFFFEFFF, all inside the 2 MB region at 0x7FFFFFE00000: 1 table. The library is 1 table. Total <strong>36</strong>.</li><li><strong>Page directories (each covers 1 GB).</strong> Code, data, and heap all sit in the first 1 GB: 1 directory. The stack and the library are each in their own 1 GB range: 2 more. Total <strong>3</strong>.</li><li><strong>PDPTs (each covers 512 GB).</strong> The low regions use PML4 entry 0. The library uses entry 0x7F0000000000 &gt;&gt; 39 = 254, and the stack uses entry 255. Total <strong>3</strong>.</li><li><strong>Total:</strong> 36 + 3 + 3 + 1 = <strong>43 tables × 4 KB = 172 KB</strong>, for about 69 MB of mapped data, roughly 0.24%. A flat table would need 512 GB.</li><li><strong>When:</strong> the PML4 at process creation. Each other table was allocated by the page-fault handler on the first touch of any page in its range: for example, the first stack access allocated the stack's PDPT, PD, and PT along with the data page. Later touches in the same 2 MB needed only a data frame.</li></ol>`
      }
    ]
  }
},

{
  id: "walk-steps",
  region: "vm",
  title: "The Page Walk",
  sections: [
    { id: "why-levels", label: "Why the Table Has Levels" },
    { id: "walk", label: "What a Page Walk Does" },
    { id: "cost", label: "What a Walk Costs" },
    { id: "who", label: "Hardware and Software Walkers" }
  ],
  body: `
<p>A <strong>page walk</strong> is the lookup that turns a virtual address into a physical one: read one entry at each level of the page table, from the root down to the entry that maps the page. <a href="#/virtual-memory">Virtual and Physical Memory</a> covers how the table is built. This page covers why the table has several levels and how it is read, on a machine with no shortcuts, where every translation takes a full walk. That cost is the reason for everything on the pages that follow, which avoid walks (<a href="#/tlb">Translation Lookaside Buffers</a>) or make them faster (<a href="#/page-walk">Faster Page Walks</a>).</p>

<h3 id="sec-why-levels">Why the Table Has Levels</h3>
<p>A single-level table would make the walk one memory read, but it has to be indexed directly by the virtual page number (VPN), so it needs an entry for every possible virtual page, even unmapped ones. Its size scales with the address space, not with the memory the process uses. With 48-bit addresses, 4 KB pages, and 8-byte entries, that is 512 GB of table per process. Address spaces are very sparse (a few regions such as code, heap, libraries, and stack, with huge gaps between them), so almost all of those entries would be empty.</p>
<p>A multilevel table is a radix tree: each level uses the next few bits of the VPN to pick an entry, and that entry points to a table one level down. If a region is unmapped, one not-present entry high up replaces the whole subtree below it. On x86-64, a single not-present entry in the top-level table (PML4) stands for 512 GB of unmapped addresses, and none of the tables under it exist. So the table's size scales with what's actually mapped: a process with one mapped page needs only one table per level, 4 tables &times; 4 KB = 16 KB.</p>
<p>The price is time. The walker has to follow the tree from the root, one dependent read per level, so a 4-level table turns one read into four.</p>

<h3 id="sec-walk">What a Page Walk Does</h3>
<p>A hardware <strong>page walker</strong> translates an address by reading the page table, starting from the root in CR3 and using one 9-bit index per level (the figure in <a href="#/virtual-memory/multilevel">Multilevel Page Tables</a> traces one address through all four levels of x86-64). It returns the frame number and the permission bits, or, if it reaches a not-present entry because the page or one of its tables isn't mapped, it marks the access as faulting, and the core takes the fault only at retirement (see <a href="#/tlb-miss/variations">When It Goes Differently</a>).</p>
<p>Each level of the walk goes through the same five steps:</p>
<ol>
<li><strong>Get the table's base address.</strong> At the first level, the walker reads CR3, a register inside the core, so this costs no memory access. Bits 51&ndash;12 of CR3 hold the physical frame number of the top-level table (PML4). Tables are page-aligned, so the walker appends 12 zero bits to the frame number to get the table's physical base address. At every later level, the frame number comes from the entry followed in step 5 instead. The figure uses a made-up CR3 value:
<div class="tbl"><svg viewBox="0 0 680 360" role="img" aria-label="CR3 holds 0x000000012A4F3000. Bits 63 to 52 are reserved. Bits 51 to 12, 40 bits, hold the PML4's physical frame number, 0x12A4F3. Bits 11 to 0 hold the PCID or cache-control flags. The walker copies the frame number into bits 51 to 12 of the base address and appends 12 zero bits as bits 11 to 0, giving the PML4's physical base address 0x12A4F3000. The base is 4 KB aligned because every table fills exactly one page. It points to entry 0 of the PML4, a 4 KB table of 512 entries of 8 bytes: entry 0 at 0x12A4F3000, entry 1 at 0x12A4F3008, through entry 511 at 0x12A4F3FF8." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrCR3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">CR3 = 0x000000012A4F3000 (a register in the core)</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)"><text x="22" y="40">63</text><text x="98" y="40" text-anchor="end">52</text><text x="102" y="40">51</text><text x="518" y="40" text-anchor="end">12</text><text x="522" y="40">11</text><text x="658" y="40" text-anchor="end">0</text><text x="102" y="200">51</text><text x="518" y="200" text-anchor="end">12</text><text x="522" y="200">11</text><text x="658" y="200" text-anchor="end">0</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="20" y="46" width="80" height="50" rx="3"/><rect x="520" y="46" width="140" height="50" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="100" y="46" width="420" height="50" rx="3"/><rect x="100" y="136" width="420" height="50" rx="3"/></g>
<rect x="520" y="136" width="140" height="50" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="60" y="68">Reserved</text><text x="310" y="63">PML4 frame number</text><text x="590" y="68">PCID or flags</text><text x="310" y="153">PML4 frame number</text><text x="590" y="153">Appended zeros</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="310" y="77">40 bits</text><text x="310" y="167">copied from CR3</text><text x="590" y="167">12 bits</text></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="310" y="91" style="fill:var(--trace)">0x12A4F3</text><text x="310" y="181" style="fill:var(--trace)">0x12A4F3</text><text x="590" y="181" style="fill:var(--pad)">0x000</text></g>
<path d="M310,96 V134" style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrCR3)"/>
<text x="318" y="120" style="fill:var(--muted);font-size:11px">walker copies bits 51&ndash;12</text>
<text x="240" y="226" style="fill:var(--muted);font-size:11px;font-weight:600">PML4: 512 entries &times; 8 bytes = 4 KB</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="240" y="234" width="180" height="22"/><rect x="240" y="256" width="180" height="22"/><rect x="240" y="278" width="180" height="22"/><rect x="240" y="300" width="180" height="22"/></g>
<rect x="240" y="234" width="180" height="22" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px" text-anchor="middle"><text x="330" y="249">Entry 0</text><text x="330" y="271">Entry 1</text><text x="330" y="293">&#8942;</text><text x="330" y="315">Entry 511</text></g>
<g style="fill:var(--muted);font-size:11px;font-family:var(--mono)"><text x="430" y="249">0x12A4F3000</text><text x="430" y="271">0x12A4F3008</text><text x="430" y="315">0x12A4F3FF8</text></g>
<path d="M180,186 V245 H238" style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrCR3)"/>
<text x="20" y="348" style="fill:var(--muted);font-size:11px">The base address 0x12A4F3000 points to entry 0. Every table fills one 4 KB page, so its low 12 bits are always 0.</text>
</svg></div></li>
<li><strong>Compute the entry's address.</strong> The walker takes this level's 9-bit index from the virtual address: bits 47&ndash;39 for the PML4, 38&ndash;30 for the PDPT, 29&ndash;21 for the page directory, and 20&ndash;12 for the page table. Each entry is 8 bytes, so it multiplies the index by 8 (a 3-bit shift) and adds the result to the base. The sum is the entry's physical address, so it needs no translation. The entry is an 8-byte slot in the current table. It holds the next table's frame number (a pointer to it) plus flag bits. The figure continues the example, with the virtual address from <a href="#/virtual-memory/multilevel">Multilevel Page Tables</a>:
<div class="tbl"><svg viewBox="0 0 680 308" role="img" aria-label="Computing the address of a PML4 entry. Bits 47 to 39 of the virtual address 0x0000555555559ABC are the PML4 index, 170. Bits 38 to 0 hold the lower indices and the page offset, used at later levels. The index times 8, a shift left by 3, is 1,360, or 0x550. Adding that to the PML4 base 0x12A4F3000 from step 1 gives 0x12A4F3550, the physical address of entry 170. Entries 168 to 175 share the 64-byte line at 0x12A4F3540." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrIdx" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Virtual address 0x0000555555559ABC, first level</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)"><text x="22" y="40">47</text><text x="198" y="40" text-anchor="end">39</text><text x="202" y="40">38</text><text x="658" y="40" text-anchor="end">0</text></g>
<rect x="20" y="46" width="180" height="50" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<rect x="200" y="46" width="460" height="50" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="20" y="126" width="220" height="50" rx="3"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="330" y="126" width="230" height="50" rx="3"/><rect x="160" y="216" width="300" height="50" rx="3"/></g>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="110" y="63">PML4 index</text><text x="430" y="68">Lower indices and page offset (later levels)</text><text x="130" y="143">Index &times; 8 (shift left 3)</text><text x="445" y="143">PML4 base (step 1)</text><text x="310" y="233">Address of PML4 entry 170</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="110" y="77">9 bits</text><text x="130" y="157">each entry is 8 bytes</text><text x="445" y="157">frame number + 12 zeros</text><text x="310" y="247">base + 0x550</text></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="110" y="91" style="fill:var(--pad)">170</text><text x="130" y="171" style="fill:var(--pad)">170 &times; 8 = 0x550</text><text x="445" y="171" style="fill:var(--trace)">0x12A4F3000</text><text x="310" y="261" style="fill:var(--trace)">0x12A4F3550</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrIdx)"><path d="M110,96 V124"/><path d="M130,176 V196 H260 V214"/><path d="M445,176 V196 H360 V214"/></g>
<text x="310" y="201" text-anchor="middle" style="fill:var(--ink);font-size:14px;font-weight:600">+</text>
<text x="20" y="296" style="fill:var(--muted);font-size:11px">Entry 170 sits 1,360 bytes into the table. Entries 168&ndash;175 share its 64-byte line at 0x12A4F3540 (step 3).</text>
</svg></div></li>
<li><strong>Fetch the line holding the entry.</strong> The walker sends the entry's physical address to the L1 data cache, which is probed for the 64-byte line containing it. On a miss, L2 is probed, then the LLC. If no cache holds the line, the request goes to the memory controller, which reads the line from DRAM, and the line is filled into the caches on its way back to the walker. Besides the entry, the line holds the 7 other entries of the same table that share its 64-byte block, so it covers 8 consecutive indices. Those entries map the neighboring virtual ranges: at the page-table level, the 7 nearby 4 KB pages, and at the page-directory level, the 7 nearby 2 MB regions. A later walk for a nearby address therefore usually finds its entry already cached. The figure follows entry 170 through the hierarchy, with every cache missing:
<div class="tbl"><svg viewBox="0 0 680 264" role="img" aria-label="Fetching PML4 entry 170 at physical address 0x12A4F3550. The page walker probes the L1 data cache, then L2 on a miss, then the LLC, and on a miss in every cache the memory controller reads DRAM. The 64-byte line comes back to the walker and is filled into the caches on the way. The line starts at 0x12A4F3540, the entry address with bits 5 to 0 cleared, and holds entries 168 to 175 at byte offsets 0x00 to 0x38. Bits 5 to 3 of the entry address are 010, so the walker takes slot 2, entry 170." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrLine" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Fetching PML4 entry 170 (physical address 0x12A4F3550)</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="160" y="30" width="100" height="40" rx="3"/><rect x="300" y="30" width="100" height="40" rx="3"/><rect x="440" y="30" width="100" height="40" rx="3"/><rect x="580" y="30" width="80" height="40" rx="3"/></g>
<rect x="20" y="30" width="100" height="40" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="70" y="54">Page walker</text><text x="210" y="54">L1 data cache</text><text x="350" y="54">L2</text><text x="490" y="54">LLC</text><text x="620" y="54">DRAM</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrLine)"><path d="M120,50 H158"/><path d="M260,50 H298"/><path d="M400,50 H438"/><path d="M540,50 H578"/><path d="M620,70 V100 H70 V72"/></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="140" y="86">probe</text><text x="280" y="86">miss</text><text x="420" y="86">miss</text><text x="560" y="86">miss</text></g>
<text x="345" y="116" text-anchor="middle" style="fill:var(--muted);font-size:11px">the 64-byte line returns, filled into the caches on the way</text>
<text x="20" y="148" style="fill:var(--muted);font-size:12px;font-weight:600">The line at 0x12A4F3540 (the entry address with bits 5&ndash;0 cleared)</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="60" y="170">+0x00</text><text x="140" y="170">+0x08</text><text x="220" y="170">+0x10</text><text x="300" y="170">+0x18</text><text x="380" y="170">+0x20</text><text x="460" y="170">+0x28</text><text x="540" y="170">+0x30</text><text x="620" y="170">+0x38</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="20" y="176" width="80" height="44"/><rect x="100" y="176" width="80" height="44"/><rect x="180" y="176" width="80" height="44"/><rect x="260" y="176" width="80" height="44"/><rect x="340" y="176" width="80" height="44"/><rect x="420" y="176" width="80" height="44"/><rect x="500" y="176" width="80" height="44"/><rect x="580" y="176" width="80" height="44"/></g>
<rect x="180" y="176" width="80" height="44" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px" text-anchor="middle"><text x="60" y="203">Entry 168</text><text x="140" y="203">Entry 169</text><text x="220" y="203">Entry 170</text><text x="300" y="203">Entry 171</text><text x="380" y="203">Entry 172</text><text x="460" y="203">Entry 173</text><text x="540" y="203">Entry 174</text><text x="620" y="203">Entry 175</text></g>
<text x="20" y="250" style="fill:var(--muted);font-size:11px">Bits 5&ndash;3 of 0x12A4F3550 are 010, so the walker takes slot 2: entry 170. Each neighbor maps its own 512 GB region.</text>
</svg></div>
<p>The walker only follows present entries, and a present entry always names a frame in DRAM, so the line can miss in every cache but DRAM always returns it. A table the OS has moved to disk is reached through a not-present entry, and the walk stops one level earlier with a page fault (see <a href="#/page-replacement/table-eviction">Paging Out Page Tables</a>).</p></li>
<li><strong>Check the entry's metadata.</strong> The walker picks the 8-byte entry out of the line (bits 5&ndash;3 of its address say which of the 8) and reads its flag bits:
<ul>
<li><strong>Present (bit 0):</strong> if clear, the next table or the page isn't mapped. This is the only way a missing table shows up. The walk stops and the access is marked as faulting.</li>
<li><strong>Read/write (bit 1), user/supervisor (bit 2), and no-execute (bit 63):</strong> the walker combines these across all levels, so an access is allowed only if every level allows it. A forbidden access is marked as faulting too.</li>
<li><strong>Accessed (bit 5):</strong> if clear, the walker sets it with an atomic write to the entry in memory, so the OS can tell which pages are in use. At the last level, a store also sets the dirty bit (bit 6).</li>
<li><strong>Page size (bit 7):</strong> if set in a PDPT or page-directory entry, the entry maps a 1 GB or 2 MB page directly and the walk ends here (see <a href="#/tlb/huge-pages">Huge Pages</a>).</li>
</ul>The example entry, with the bits the walker checks in purple:
<div class="tbl"><svg viewBox="0 0 680 232" role="img" aria-label="PML4 entry 170 holds 0x000000003B7C1027. Bit 63, NX, is 0. Bits 62 to 52 are ignored. Bits 51 to 12 hold the next table's frame number, 0x3B7C1. Bits 11 to 8 are ignored. Bit 7, PS, is 0. Bit 6, D, is 0. Bit 5, A, is 1. Bits 4 and 3, cache control, are 0. Bit 2, U/S, bit 1, R/W, and bit 0, P, are 1. The walker checks that the entry is present, that this level allows the access, that the accessed bit is already set, and that PS is 0, so the walk continues to the PDPT." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">PML4 entry 170 = 0x000000003B7C1027</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="40" y="40">63</text><text x="90" y="40">62&ndash;52</text><text x="240" y="40">51&ndash;12</text><text x="385" y="40">11&ndash;8</text><text x="427" y="40">7</text><text x="461" y="40">6</text><text x="495" y="40">5</text><text x="534" y="40">4&ndash;3</text><text x="573" y="40">2</text><text x="607" y="40">1</text><text x="641" y="40">0</text></g>
<rect x="20" y="46" width="40" height="46" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><rect x="60" y="46" width="60" height="46" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/><rect x="120" y="46" width="240" height="46" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/><rect x="360" y="46" width="50" height="46" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/><rect x="410" y="46" width="34" height="46" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><rect x="444" y="46" width="34" height="46" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/><rect x="478" y="46" width="34" height="46" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><rect x="512" y="46" width="44" height="46" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/><rect x="556" y="46" width="34" height="46" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><rect x="590" y="46" width="34" height="46" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/><rect x="624" y="46" width="34" height="46" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:10px;font-weight:600" text-anchor="middle"><text x="40" y="64">NX</text><text x="90" y="64">Ignored</text><text x="240" y="64">Next table's frame number</text><text x="385" y="64">Ignored</text><text x="427" y="64">PS</text><text x="461" y="64">D</text><text x="495" y="64">A</text><text x="534" y="64">Cache</text><text x="573" y="64">U/S</text><text x="607" y="64">R/W</text><text x="641" y="64">P</text></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="40" y="83" style="fill:var(--pad)">0</text><text x="90" y="83" style="fill:var(--muted)">0</text><text x="240" y="83" style="fill:var(--trace)">0x3B7C1</text><text x="385" y="83" style="fill:var(--muted)">0</text><text x="427" y="83" style="fill:var(--pad)">0</text><text x="461" y="83" style="fill:var(--muted)">0</text><text x="495" y="83" style="fill:var(--pad)">1</text><text x="534" y="83" style="fill:var(--muted)">00</text><text x="573" y="83" style="fill:var(--pad)">1</text><text x="607" y="83" style="fill:var(--pad)">1</text><text x="641" y="83" style="fill:var(--pad)">1</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="124">P = 1: the PDPT exists, so the walk continues. A 0 here would end the walk with a page fault.</text><text x="20" y="146">R/W = 1, U/S = 1, NX = 0: this level allows user reads, writes, and instruction fetches.</text><text x="20" y="168">A = 1: already set, so the walker writes nothing back to the entry.</text><text x="20" y="190">PS = 0: required in a PML4 entry. In a PDPT or page-directory entry, a 1 would end the walk at a huge page.</text><text x="20" y="212">D: used only at the last level, so it is ignored here.</text></g>
</svg></div></li>
<li><strong>Follow the pointer.</strong> Bits 51&ndash;12 of the entry hold the physical frame number of the next level's table. The walker repeats steps 1 and 2 with that frame number in place of CR3's and the next 9-bit index, as the figure shows, and then fetches the new entry in step 3.
<div class="tbl"><svg viewBox="0 0 680 304" role="img" aria-label="Following PML4 entry 170 to the PDPT. Bits 51 to 12 of the entry hold the PDPT's frame number, 0x3B7C1, and bits 11 to 0 hold the flags, 0x027. The walker appends 12 zero bits to the frame number, giving the PDPT base 0x3B7C1000, which replaces CR3's frame number. The next index, virtual address bits 38 to 30, is 341, and 341 times 8 is 0xAA8. The base plus 0xAA8 gives 0x3B7C1AA8, the address of PDPT entry 341, and the walker returns to step 3 to fetch it." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrPtr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">PML4 entry 170 (bits 51&ndash;0)</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)"><text x="22" y="40">51</text><text x="478" y="40" text-anchor="end">12</text><text x="482" y="40">11</text><text x="658" y="40" text-anchor="end">0</text></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="20" y="46" width="460" height="50" rx="3"/><rect x="20" y="136" width="460" height="50" rx="3"/><rect x="380" y="226" width="280" height="50" rx="3"/></g>
<rect x="480" y="46" width="180" height="50" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="480" y="136" width="180" height="50" rx="3"/><rect x="20" y="226" width="280" height="50" rx="3"/></g>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="250" y="65">PDPT frame number</text><text x="570" y="65">Flags</text><text x="250" y="155">PDPT frame number</text><text x="570" y="155">Appended zeros</text><text x="160" y="245">Next index: VA bits 38&ndash;30</text><text x="520" y="245">Address of PDPT entry 341</text></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="250" y="84" style="fill:var(--trace)">0x3B7C1</text><text x="570" y="84" style="fill:var(--muted)">0x027</text><text x="250" y="174" style="fill:var(--trace)">0x3B7C1</text><text x="570" y="174" style="fill:var(--pad)">0x000</text><text x="160" y="264" style="fill:var(--pad)">341 &times; 8 = 0xAA8</text><text x="520" y="264" style="fill:var(--trace)">0x3B7C1000 + 0xAA8</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrPtr)"><path d="M250,96 V134"/><path d="M430,186 V224"/><path d="M300,251 H378"/></g>
<text x="258" y="120" style="fill:var(--muted);font-size:11px">PDPT base 0x3B7C1000 replaces CR3's</text>
<text x="339" y="245" text-anchor="middle" style="fill:var(--ink);font-size:14px;font-weight:600">+</text>
<text x="20" y="296" style="fill:var(--muted);font-size:11px">Entry 341 is at 0x3B7C1AA8. Steps 3&ndash;5 repeat there, then for the page directory (index 170) and the page table (index 345).</text>
</svg></div></li>
</ol>
<p>At the last level, the page-table entry holds the frame number of the data page itself. The walker joins it with the 12-bit page offset to form the physical address, and saves the translation and its permission bits in a TLB, so that the next access to the page doesn't have to walk (see <a href="#/tlb">Translation Lookaside Buffers</a>).</p>

<h3 id="sec-cost">What a Walk Costs</h3>
<p>Step 2 of each level needs the frame number from step 5 of the level above, so the reads form a chain of dependent reads, like following a linked list. The walker can't issue the next read until the current one returns, and the out-of-order core can't overlap them the way it overlaps independent loads. A walk whose entries are all in L1 or L2 therefore costs tens of cycles, while one that misses to DRAM at every level costs four DRAM latencies back to back.</p>
<p>The levels don't miss equally often, because each one is 512 times smaller than the level below it. Mapping 64 GB with 4 KB pages takes 128 MB of page tables, 256 KB of page directories, and a single line of PDPT entries. The top levels stay in L1 or L2, and the page tables are too big for most caches, so a slow walk is usually slow because of its last read.</p>
<p>Without any shortcut, every load, store, and instruction fetch would pay this. Even if all four entries hit in an L1 that takes 5 cycles, a 5-cycle load would become a 25-cycle load, and each load would make five cache accesses instead of one. Three kinds of hardware keep that from happening:</p>
<ul>
<li><strong>Avoid the walk:</strong> keep finished translations in a <a href="#/tlb">TLB</a>, so most accesses never walk. <a href="#/tlb/huge-pages">Huge pages</a> make each saved translation cover more memory.</li>
<li><strong>Shorten the walk:</strong> keep upper-level entries in <a href="#/page-walk/pwc">page-walk caches</a>, so a walk starts near the bottom of the table.</li>
<li><strong>Hide the walk:</strong> run several walks at once, merge duplicates, and start walks early (<a href="#/page-walk/walkers">Multiple Walkers</a> and the sections after it).</li>
</ul>

<h3 id="sec-who">Hardware and Software Walkers</h3>
<p>On x86, Arm, and nearly all RISC-V cores, the whole walk is done by hardware. No instructions run, and the OS is not involved unless the walk ends in a fault. The walker is a finite-state machine in the memory unit (Intel calls it the page miss handler, or PMH), and the table's format is fixed by the ISA so that the hardware can read it.</p>
<p>The alternative is a <strong>software-managed TLB</strong>, used by MIPS and older SPARC. There, an access whose translation isn't in the TLB raises an exception right away, and an OS handler made of ordinary instructions reads the page table and writes the entry into the TLB with a special instruction (<code>tlbwr</code> on MIPS). The OS can then use any table format it likes, but every miss costs a pipeline flush plus tens of instructions, and nothing else runs alongside it. That cost is why hardware walkers took over.</p>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Appendix B (virtual memory) · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Volume 3, Chapter 4 (paging) · RISC-V International, <em>The RISC-V Instruction Set Manual</em>, Volume II (Sv39 and Sv48)</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A RISC-V core uses Sv39 paging, and a load to virtual address 0x3FB7A1C6E8 needs a full walk. Which entries does the walk read, and how long does it take?</p><p>Given:</p><ul><li>Sv39 has 3 levels, each indexed by 9 bits of the address: bits 38&ndash;30, 29&ndash;21, and 20&ndash;12. The page offset is bits 11&ndash;0, and each entry is 8 bytes.</li><li>The <code>satp</code> register holds the root table's frame number, 0x81F3A.</li><li>The root entry points to the table at frame 0x9C4D2, and that table's entry points to the table at frame 0xA07B5. The last entry maps data frame 0xB6E19.</li><li>An L1 hit takes 4 cycles, an L2 hit 15 cycles, and a DRAM access 220 cycles, each measured from the walker's read to its data. The lines are 64 bytes.</li><li>The root entry hits in L1, the middle entry in L2, and the last entry comes from DRAM.</li><li>The core has no TLB or page-walk cache, and the walker adds no cycles of its own.</li></ul><p>Find:</p><ol><li>The three indices, the physical address of each entry, and the load's physical address.</li><li>The walk's latency.</li><li>The latency of a walk right after this one for address 0x3FB7A1D010, with every line from the first walk now in L1.</li></ol>`,
        a: String.raw`<ol class="steps"><li><strong>Indices.</strong> Shift right by 30, 21, and 12, and keep 9 bits each time. That gives 254, 445, and 28, and the low 12 bits give the offset 0x6E8.</li><li><strong>Entry addresses.</strong> Each entry sits at its table's frame number times 4,096 plus its index times 8 bytes.<ul><li>Root: 0x81F3A000 + 0x7F0 = <strong>0x81F3A7F0</strong></li><li>Middle: 0x9C4D2000 + 0xDE8 = <strong>0x9C4D2DE8</strong></li><li>Last: 0xA07B5000 + 0x0E0 = <strong>0xA07B50E0</strong></li></ul>The load's physical address joins the data frame with the offset: <strong>0xB6E196E8</strong>.</li><li><strong>Latency.</strong> Each read needs the entry before it, so the three latencies add.<div class="math chain"><span>\(\displaystyle t_{\text{walk}} = 4\ \text{cycles} + 15\ \text{cycles} + 220\ \text{cycles} \)</span><span>\(\displaystyle = \mathbf{239}\ \textbf{cycles} \)</span></div>The last read is 92% of it.</li><li><strong>The next page.</strong> 0x3FB7A1D010 has the same two upper indices and last index 29. Its entry is at 0xA07B50E8, in the same 64-byte line as entry 28, since the line at 0xA07B50C0 holds entries 24&ndash;31. All three reads hit in L1.<div class="math chain"><span>\(\displaystyle t_{\text{walk}} = 3\ \text{reads} \times \frac{4\ \text{cycles}}{1\ \text{read}} \)</span><span>\(\displaystyle = \mathbf{12}\ \textbf{cycles} \)</span></div>One DRAM read brought in the entries of 8 neighboring pages.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>An in-memory database makes uniformly random reads over a 48 GB table. How long is its average page walk, and which level of the page table should you attack to shorten it?</p><p>Given:</p><ul><li>x86-64 with 4-level paging, 4 KB pages, and 8-byte entries. The table is aligned to 512 GB, and only its walks matter.</li><li>Assume no page-walk cache, so every walk reads all 4 levels in sequence.</li><li>Latencies from the walker's read to its data: L1 5 cycles, L2 14 cycles, LLC 70 cycles, DRAM 300 cycles.</li><li>In steady state, PML4 and PDPT entries always hit in L1, and page-directory entries always hit in L2.</li><li>30% of page-table entry reads hit in the LLC, and the rest go to DRAM.</li></ul><p>Find:</p><ol><li>The bytes of entries at each level that the table uses, and why the hit levels above are plausible for a 48 KB L1, a 1.25 MB L2, and a 48 MB LLC.</li><li>The average walk latency.</li><li>How much longer walks get if the OS turns on 5-level paging, with the new top entry always in L1.</li><li>What a hardware change should target.</li></ol>`,
        a: String.raw`<ol class="steps"><li><strong>Entries per level.</strong> One page-table entry maps 4 KB, one page-directory entry 2 MB, one PDPT entry 1 GB, and one PML4 entry 512 GB.<div class="math chain"><span>\(\displaystyle S_{\text{PT}} = 48\ \text{GB} \times \frac{1\ \text{entry}}{4\ \text{KB}} \times \frac{8\ \text{B}}{1\ \text{entry}} \)</span><span>\(\displaystyle = \mathbf{96}\ \textbf{MB} \)</span></div><div class="math chain"><span>\(\displaystyle S_{\text{PD}} = 48\ \text{GB} \times \frac{1\ \text{entry}}{2\ \text{MB}} \times \frac{8\ \text{B}}{1\ \text{entry}} \)</span><span>\(\displaystyle = \mathbf{192}\ \textbf{KB} \)</span></div><div class="math chain"><span>\(\displaystyle S_{\text{PDPT}} = 48\ \text{GB} \times \frac{1\ \text{entry}}{1\ \text{GB}} \times \frac{8\ \text{B}}{1\ \text{entry}} \)</span><span>\(\displaystyle = \mathbf{384}\ \textbf{B} \)</span></div>The PML4 uses <strong>one 8 B entry</strong>. The top two levels are 7 lines, reused by every walk, so they stay in L1. The page directories fit in the L2 but not in the L1. The page tables are twice the size of the LLC and share it with the data, so most of their reads miss.</li><li><strong>Average walk.</strong> The four reads are dependent, so their average latencies add.<div class="math chain"><span>\(\displaystyle t_{\text{walk}} = 5\ \text{cycles} + 5\ \text{cycles} + 14\ \text{cycles} + 0.3 \times 70\ \text{cycles} + 0.7 \times 300\ \text{cycles} \)</span><span>\(\displaystyle = \mathbf{255}\ \textbf{cycles} \)</span></div></li><li><strong>Fifth level.</strong> It adds one more L1 hit to the chain.<div class="math chain"><span>\(\displaystyle \frac{t_{\text{5-level}}}{t_{\text{4-level}}} = \frac{255\ \text{cycles} + 5\ \text{cycles}}{255\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{1.02} \)</span></div>Walks get about 2% longer. An extra level is cheap when its entries are hot.</li><li><strong>The target.</strong> The last read averages 0.3 &times; 70 cycles + 0.7 &times; 300 cycles = 231 cycles, 91% of the walk. Skipping all three upper levels saves at most 24 cycles. The change that matters is to make the last read rarer or closer: more translations kept in the core, or larger pages, which drop the 96 MB level entirely and leave a walk that ends in the 192 KB level.</li></ol>`
      }
    ]
  }
},

{
  id: "tlb",
  region: "vm",
  title: "Translation Lookaside Buffers",
  sections: [
    { id: "hierarchy", label: "The TLB Hierarchy" },
    { id: "interaction-caches", label: "Interaction with Caches" },
    { id: "reach", label: "TLB Reach" },
    { id: "huge-pages", label: "Huge Pages" },
    { id: "shootdowns", label: "Keeping TLBs Coherent" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "model", label: "Modeling Translation" }
  ],
  body: `
<p>Every load, store, and instruction fetch needs its virtual address translated before (or while) the cache is accessed. <a href="#/walk-steps">The Page Walk</a> shows what that costs when it means reading the page table. This page covers the TLBs that let most accesses skip the walk: how they are organized, how much memory they reach, the huge pages that stretch that reach, and how the OS keeps them coherent. The hardware that makes the remaining walks cheaper is in <a href="#/page-walk">Faster Page Walks</a>.</p>

<h3 id="sec-hierarchy">The TLB Hierarchy</h3>
<p>Translation is cached in TLBs organized like data caches:</p>
<ul>
<li><strong>L1 TLBs</strong>, separate for instructions and data, small (tens of entries) and fast enough to look up in parallel with the L1 cache. With a virtually indexed, physically tagged L1, the cache set is chosen from page-offset bits while the TLB translates the rest, so translation adds no latency on a hit (see <a href="#/tlb/interaction-caches">Interaction with Caches</a>).</li>
<li><strong>A shared L2 TLB</strong> (thousands of entries) behind them, a few cycles slower. Zen 4, for example, has a 72-entry L1 DTLB and a 3,072-entry L2 DTLB.</li>
<li>Entries carry the page size, permissions, and an address-space tag (ASID or PCID) so context switches don't need a flush.</li>
</ul>
<p>A hit in the L1 TLB costs nothing beyond the cache access it overlaps, and an L2 TLB hit costs a few cycles. Only a miss in both starts a page walk. The walker then writes the new translation into both levels, and the access tries again. <a href="#/tlb-miss">Anatomy of a TLB Miss</a> follows one miss through every step.</p>

<h3 id="sec-interaction-caches">Interaction with Caches</h3>
<p>A virtually indexed, physically tagged (VIPT) L1 indexes with untranslated offset bits while the L1 TLB translates the tag in parallel, which bounds L1 size to page size × ways. <a href="#/cache-size/small">Small, Fast L1 Caches</a> covers the cache side of this limit.</p>
<p>Zen 4's L1 data cache is 32 KB and 8-way with 64-byte lines, so it has 32 KB / (8 × 64 B) = 64 sets: a 6-bit set index above a 6-bit block offset. Together they are exactly the 12-bit page offset, which translation never changes. The cache reads the selected set while the TLB translates the page number, and only the final tag compare waits for the frame number:</p>
<div class="tbl"><svg viewBox="0 0 680 552" role="img" aria-label="A virtually indexed, physically tagged lookup in a 32 KB, 8-way L1 data cache with 64-byte lines, so 64 sets, and 4 KB pages. The virtual address splits into the virtual page number, bits 47 to 12, and the page offset, bits 11 to 0. The virtual page number goes to the L1 DTLB, which returns the physical frame number. The page offset is the same 12 bits in the physical address and needs no translation. The cache splits the physical address into the tag, bits 51 to 12, which is the frame number from the TLB, the set index, bits 11 to 6, and the block offset, bits 5 to 0. The set index selects one of the 64 sets while the TLB is translating, reading 8 tags and 8 lines. The 8 tags are compared with the frame number from the TLB, the hit way selects one line, and the block offset selects the bytes for the load." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrVIPT" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">VIPT lookup: 32 KB, 8-way L1 data cache, 64-byte lines (64 sets), 4 KB pages</text>
<text x="20" y="38" style="fill:var(--ink);font-size:11px;font-weight:600">Virtual address, as the TLB sees it</text>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="20" y="44" width="400" height="46" rx="3"/><rect x="20" y="196" width="400" height="46" rx="3"/><rect x="150" y="430" width="140" height="36" rx="3"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="420" y="44" width="240" height="46" rx="3"/><rect x="420" y="196" width="120" height="46" rx="3"/><rect x="540" y="196" width="120" height="46" rx="3"/><rect x="400" y="430" width="260" height="36" rx="3"/></g>
<rect x="120" y="112" width="200" height="40" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="220" y="62">Virtual page number</text><text x="540" y="62">Page offset</text><text x="220" y="129">L1 DTLB</text><text x="220" y="214">Tag = PFN</text><text x="480" y="214">Set index</text><text x="600" y="214">Block offset</text><text x="220" y="452">8 tag compares</text><text x="530" y="452">Way select, then byte select</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="220" y="78">bits 47–12, 36 bits</text><text x="540" y="78">bits 11–0, 12 bits</text><text x="220" y="145">VPN to PFN</text><text x="220" y="230">bits 51–12, from the TLB</text><text x="480" y="230">bits 11–6, 64 sets</text><text x="600" y="230">bits 5–0, 64 B line</text></g>
<g style="stroke:var(--rule);stroke-width:1.5;stroke-dasharray:4 3"><path d="M420,90 V196"/><path d="M660,90 V196"/></g>
<g style="fill:var(--muted);font-size:11px" text-anchor="middle"><text x="540" y="136">same 12 bits, not translated,</text><text x="540" y="150">so the set read starts at once</text></g>
<text x="236" y="258" style="fill:var(--ink);font-size:11px;font-weight:600">Physical address, as the cache splits it</text>
<rect x="380" y="300" width="224" height="90" rx="2" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<rect x="380" y="336" width="224" height="14" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1"/>
<g style="stroke:var(--rule);stroke-width:1"><path d="M408,300 V390"/><path d="M436,300 V390"/><path d="M464,300 V390"/><path d="M492,300 V390"/><path d="M520,300 V390"/><path d="M548,300 V390"/><path d="M576,300 V390"/></g>
<text x="548" y="318" text-anchor="middle" style="fill:var(--muted);font-size:10px">64 sets × 8 ways</text>
<text x="548" y="372" text-anchor="middle" style="fill:var(--pad);font-size:10px">selected set</text>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrVIPT)"><path d="M220,90 V110"/><path d="M220,152 V194"/><path d="M220,242 V428"/><path d="M480,242 V334"/><path d="M380,343 H260 V428"/><path d="M560,390 V428"/><path d="M640,242 V428"/><path d="M290,448 H398"/><path d="M530,466 V486"/></g>
<g style="fill:var(--muted);font-size:10px"><text x="320" y="337" text-anchor="middle">8 tags</text><text x="566" y="414">8 lines</text><text x="344" y="442" text-anchor="middle">hit, way</text><text x="530" y="500" text-anchor="middle">bytes to the load</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="526">Set index + block offset = 6 + 6 = 12 bits = the page offset, so no index bit needs translation.</text>
<text x="20" y="544">That holds while size ÷ ways ≤ page size: 32 KB ÷ 8 ways = 4 KB.</text></g>
</svg></div>
<p>A 64 KB, 8-way cache would need a 7th index bit, bit 12, which belongs to the virtual page number. Two virtual addresses that map to the same physical line (synonyms) could then land in different sets. So designers add ways instead: Golden Cove's 48 KB L1 data cache is 12-way, still 4 KB per way.</p>

<h3 id="sec-reach">TLB Reach</h3>
<p><strong>Reach</strong> is how much memory the TLB covers: entries × page size. With 4 KB pages, a 3,072-entry L2 TLB reaches 12 MB, smaller than many last-level caches, so a workload can hit in L3 and still miss in the TLB on every access. With 2 MB pages the same entries reach 6 GB.</p>

<h3 id="sec-huge-pages">Huge Pages</h3>
<p>A huge page is a leaf entry one or two levels early. On x86-64, a page directory entry with its page-size (PS) bit set maps a 2 MB page directly: its frame number names a 2 MB-aligned physical region, and the low 21 bits of the virtual address are the offset. A PDPT entry with PS set maps 1 GB the same way, with a 30-bit offset. The figure walks one address both ways. In the 2 MB walk, the 9 bits that would index the page table become the top of the offset.</p>
<div class="tbl"><svg viewBox="0 0 680 416" role="img" aria-label="One virtual address, 0x7F3A8C645123, walked as a 4 KB page and as a 2 MB page. As a 4 KB page, the address splits into four 9-bit indices, 254 into the PML4 table, 234 into the PDPT, 99 into the page directory, and 69 into the page table, plus a 12-bit offset, 0x123. The walk starts at the PML4 table named by CR3, the PDPT and page-directory entries have PS = 0 and point to the next table, and page-table entry 69 is the leaf that names a 4 KB frame. As a 2 MB page, the address splits into three 9-bit indices, 254, 234, and 99, plus a 21-bit offset, 0x45123. Page-directory entry 99 has PS = 1, so it is the leaf and names a 2 MB frame directly. There is no page table, and the walk reads three entries instead of four." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrHuge" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<g style="fill:var(--ink);font-size:12px;font-weight:600"><text x="20" y="20">4 KB page: four levels, 12-bit offset</text><text x="20" y="220">2 MB page: three levels, 21-bit offset</text></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="20" y="30" width="120" height="34"/><rect x="140" y="30" width="120" height="34"/><rect x="260" y="30" width="120" height="34"/><rect x="380" y="30" width="120" height="34"/><rect x="20" y="230" width="120" height="34"/><rect x="140" y="230" width="120" height="34"/><rect x="260" y="230" width="120" height="34"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="500" y="30" width="160" height="34"/><rect x="380" y="230" width="280" height="34"/></g>
<g text-anchor="middle" style="fill:var(--ink);font-size:10px"><text x="80" y="44">PML4 [47:39]</text><text x="200" y="44">PDPT [38:30]</text><text x="320" y="44">PD [29:21]</text><text x="440" y="44">PT [20:12]</text><text x="580" y="44">Offset [11:0]</text><text x="80" y="244">PML4 [47:39]</text><text x="200" y="244">PDPT [38:30]</text><text x="320" y="244">PD [29:21]</text><text x="520" y="244">Offset [20:0]</text></g>
<g text-anchor="middle" style="fill:var(--ink);font-size:11px;font-family:var(--mono)"><text x="80" y="58">254</text><text x="200" y="58">234</text><text x="320" y="58">99</text><text x="440" y="58">69</text><text x="580" y="58">0x123</text><text x="80" y="258">254</text><text x="200" y="258">234</text><text x="320" y="258">99</text><text x="520" y="258">0x45123</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="32" y="96" width="96" height="60"/><rect x="152" y="96" width="96" height="60"/><rect x="272" y="96" width="96" height="60"/><rect x="392" y="96" width="96" height="60"/><rect x="32" y="296" width="96" height="60"/><rect x="152" y="296" width="96" height="60"/><rect x="272" y="296" width="96" height="60"/></g>
<rect x="392" y="296" width="96" height="24" style="fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:4 3"/>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="38" y="124" width="84" height="22"/><rect x="158" y="124" width="84" height="22"/><rect x="278" y="124" width="84" height="22"/><rect x="38" y="324" width="84" height="22"/><rect x="158" y="324" width="84" height="22"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="398" y="124" width="84" height="22"/><rect x="278" y="324" width="84" height="22"/><rect x="512" y="96" width="148" height="60"/><rect x="512" y="296" width="148" height="60"/></g>
<g text-anchor="middle" style="fill:var(--ink);font-size:10px;font-weight:600"><text x="80" y="112">PML4 table</text><text x="200" y="112">PDPT</text><text x="320" y="112">Page directory</text><text x="440" y="112">Page table</text><text x="586" y="120">4 KB frame</text><text x="80" y="312">PML4 table</text><text x="200" y="312">PDPT</text><text x="320" y="312">Page directory</text><text x="586" y="320">2 MB frame</text></g>
<text x="440" y="312" text-anchor="middle" style="fill:var(--muted);font-size:10px">no page table</text>
<g text-anchor="middle" style="fill:var(--ink);font-size:10px;font-family:var(--mono)"><text x="80" y="139">entry 254</text><text x="200" y="139">entry 234</text><text x="320" y="139">entry 99</text><text x="440" y="139">entry 69</text><text x="80" y="339">entry 254</text><text x="200" y="339">entry 234</text><text x="320" y="339">entry 99</text></g>
<g text-anchor="middle" style="fill:var(--muted);font-size:10px"><text x="586" y="138">byte 0x123</text><text x="586" y="338">byte 0x45123</text><text x="80" y="174">root from CR3</text><text x="200" y="174">PS = 0</text><text x="320" y="174">PS = 0</text><text x="440" y="174">leaf (PTE)</text><text x="80" y="374">root from CR3</text><text x="200" y="374">PS = 0</text><text x="320" y="374" style="fill:var(--pad);font-weight:600">PS = 1, leaf</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrHuge)"><path d="M80,64 V94"/><path d="M200,64 V94"/><path d="M320,64 V94"/><path d="M440,64 V94"/><path d="M580,64 V94"/><path d="M122,135 H150"/><path d="M242,135 H270"/><path d="M362,135 H390"/><path d="M482,135 H510"/><path d="M80,264 V294"/><path d="M200,264 V294"/><path d="M320,264 V294"/><path d="M520,264 V294"/><path d="M122,335 H150"/><path d="M242,335 H270"/><path d="M362,335 H510"/></g>
<text x="20" y="404" style="fill:var(--muted);font-size:11px">Index 69 from the 4 KB walk becomes bits 20:12 of the 2 MB offset: 0x45123 = 69 &times; 4096 + 0x123.</text>
</svg></div>
<ul>
<li><strong>Reach:</strong> one TLB entry covers 512 or 262,144 times as much memory.</li>
<li><strong>Walk length:</strong> 3 dependent loads for a 2 MB page and 2 for a 1 GB page, against 4.</li>
<li><strong>Page-table size:</strong> one directory entry replaces a whole 4 KB page table, so the remaining tables are small enough to stay in the data caches.</li>
</ul>
<p>That is why large-memory workloads (databases, JVMs, HPC codes, in-memory key-value stores) use huge pages, through explicit reservations or the kernel's transparent huge pages. The costs: memory fragmentation, internal waste for sparse data, and slower page faults (zeroing 2 MB at once). A 2 MB page also needs 2 MB of contiguous, aligned free physical memory, which a long-running system may not have without compaction, so Linux's <code>khugepaged</code> merges 4 KB pages into huge pages in the background.</p>
<p><strong>Holding several page sizes in one TLB.</strong> A set-associative TLB picks its set from the low bits of the virtual page number. Which bits those are depends on the page size: bits 12 and up for a 4 KB page, bits 21 and up for a 2 MB page. But the page size is stored in the entry, so it is known only after the lookup finds one. Designs get around this in three ways:</p>
<ul>
<li><strong>A separate array per size:</strong> each array is indexed with its own bits, and all of them are probed in parallel. Skylake's L1 DTLB is built this way, with 64 entries for 4 KB pages, 32 for 2 MB pages, and 4 for 1 GB pages. The cost is capacity that can't move between sizes: a program using only 4 KB pages leaves the other 36 entries idle.</li>
<li><strong>A fully associative array:</strong> every entry compares the page-number bits its own page size calls for, so any size fits in any entry. Zen 4's 72-entry L1 DTLB holds every page size this way. Full associativity limits the size, which is acceptable only for a small L1 TLB.</li>
<li><strong>One set-associative array, shared by sizes:</strong> Skylake's 1,536-entry L2 TLB holds both 4 KB and 2 MB pages, with 16 separate entries for 1 GB pages. Intel doesn't document how the shared array is probed. Research designs probe once per size in sequence, so a hit on the second size costs an extra lookup, or build a skewed-associative TLB whose ways each index one page size with its own bits (Seznec), so a single parallel probe covers every size.</li>
</ul>
<p>The same problem is why walk merging matches on the 4 KB page number: until a walk reaches its leaf, nothing knows the page size (see <a href="#/page-walk/coalesce">Coalescing Page Walks</a>).</p>

<h3 id="sec-shootdowns">Keeping TLBs Coherent</h3>
<p>Hardware keeps the data caches coherent, but nothing keeps TLBs coherent with the page table. When the OS changes an entry, a core that already holds the old translation keeps using it, without a walk or a fault. Software has to remove it, and it must do so whenever the old copy allows something the new entry doesn't: the page was unmapped, lost a permission, or moved to another frame. A mapping that was not present before needs nothing, because x86 never caches a not-present entry.</p>
<p>Each entry carries an address-space tag (PCID on x86, ASID on Arm and RISC-V), so a context switch doesn't have to flush anything. On its own core, the kernel drops single pages with <code>INVLPG</code> or everything under one tag. On x86 it generally can't reach into another core's TLB, so it interrupts every core that runs a thread of the process and waits for all of them to flush. This is a <strong>TLB shootdown</strong>. It costs microseconds, and most of the cost falls on threads that did nothing. Three pages cover it:</p>
<ul>
<li><a href="#/tlb-shootdowns">TLB Shootdowns</a>: why entries go stale, which cores are interrupted, and where the time goes.</li>
<li><a href="#/shootdown-triggers">What Triggers a Shootdown</a>: <code>munmap</code>, <code>mprotect</code>, <code>fork</code>, eviction, migration, and the rest, for threads and for separate processes.</li>
<li><a href="#/shootdown-latency">Shootdowns in Low-Latency Systems</a>: what they do to tail latency, and how to find and prevent them.</li>
</ul>

<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<p>Each structure on this page buys back part of the translation cost at a price:</p>
<div class="tbl"><table>
<tr><th>Structure</th><th>Typical size</th><th>Cost</th><th>What it buys</th><th>Where it stops paying</th></tr>
<tr><td>L1 DTLB</td><td>64&ndash;72 entries (Skylake: 64 for 4 KB pages, Zen 4: 72)</td><td>Looked up on every load in parallel with the L1 cache, so latency limits its size, as it does the L1 cache's</td><td>Translation with no added latency on a hit</td><td>Reach under 1 MB with 4 KB pages</td></tr>
<tr><td>L2 TLB</td><td>1,536&ndash;3,072 entries (Skylake: 1,536, Zen 4: 3,072)</td><td>A few cycles on every L1 TLB miss, and SRAM on the scale of a small cache</td><td>Reach of 6&ndash;12 MB with 4 KB pages, several GB with 2 MB pages</td><td>Footprints beyond its reach, which miss on nearly every access</td></tr>
<tr><td>Huge pages</td><td>No extra hardware beyond the page-size support in TLBs</td><td>Fragmentation, coarse copy-on-write, slower faults (see <a href="#/tlb/huge-pages">Huge Pages</a>)</td><td>512&times; the reach per entry and one fewer level per walk</td><td>Sparse data, and memory that can't be compacted into 2 MB runs</td></tr>
</table></div>
<p>These are the only structures that make walks rarer. Everything in <a href="#/page-walk">Faster Page Walks</a> makes each walk cheaper or hides it, which is why huge pages help random access over large data more than any amount of walker hardware does.</p>

<h3 id="sec-model">Modeling Translation</h3>
<ul>
<li><strong>TLB organization:</strong> model the real arrays per page size, with their own entry counts and associativity. One unified, fully associative TLB of the same total size overstates hit rates whenever the workload mixes page sizes (see <a href="#/tlb/huge-pages">Huge Pages</a>).</li>
<li><strong>Page sizes:</strong> use the ones the real system would use. A simulator that hands out 4 KB pages for a workload that runs on 2 MB pages in production overstates TLB misses enormously, and the reverse understates them.</li>
<li><strong>Invalidations:</strong> count TLB shootdowns and context switches if the workload has them, and flush the page-walk caches along with the TLBs when they happen (see <a href="#/tlb-shootdowns/inside">Keeping TLBs Coherent</a>). Trace-driven models usually don't see them at all.</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Appendix B and Chapter 2 (virtual memory and TLBs) · Seznec, "Concurrent Support of Multiple Page Sizes on a Skewed Associative TLB," IEEE Transactions on Computers, 2004 · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Volume 3, Chapter 4 (paging) · AMD, <em>Software Optimization Guide for the AMD Zen 4 Microarchitecture</em> · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em></p>`,
  practice: {
    guided: [
      {
        q: `<p>A key-value store randomly accesses a 32 GB table on a core whose L2 TLB has 2,048 entries for 4 KB or 2 MB pages and 16 entries for 1 GB pages. A 1 GB page walk reads only the top two page-table levels. What fraction of accesses miss the TLB with 4 KB pages, with 2 MB pages, and with 1 GB pages (assume uniform random access, and that the TLB holds only data pages)?</p>`,
        a: `<ol><li>4 KB pages: reach 2,048 × 4 KB = 8 MB. Hit fraction ≈ 8 MB / 32 GB ≈ 0.024%, so <strong>almost every access misses</strong>.</li><li>2 MB pages: reach 4 GB, so hit fraction ≈ 4 / 32 = 12.5%: about <strong>87.5% miss</strong>. Better per walk (fewer levels, smaller page tables that cache well), but still mostly misses.</li><li>1 GB pages: the table needs only 32 translations, but only 16 fit. Hit fraction ≈ 16 / 32 = 50%, so <strong>about 50% miss</strong>. Each walk, though, reads only two levels, and those 32 entries sit in a few lines that stay cached, so translation cost nearly disappears.</li><li>For random access over huge data, only 1 GB pages remove translation cost; 2 MB pages mainly make each walk cheaper.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A core's L1 DTLB has two arrays probed in parallel: 48 entries for 4 KB pages and 16 for 2 MB pages. A proposal replaces them with one 64-entry array that holds both sizes. Because the set index depends on the page size, the shared array is probed with the 4 KB index first and, if that misses, with the 2 MB index one cycle later. A JVM runs with its heap on 2 MB pages and everything else on 4 KB pages. Assume:</p><ul><li>75% of loads go to the heap and 25% to 4 KB pages.</li><li>With separate arrays, the L1 DTLB hit rate is 85% for heap loads and 92% for 4 KB loads. With the shared array, which can give either size more entries, it is 90% and 95%.</li><li>A hit adds no latency, except that a translation found by the second probe of the shared array adds 1 cycle.</li><li>Every L1 DTLB miss hits in the L2 TLB 7 cycles after the miss is known. Separate arrays know at once, so a miss costs 7 cycles. The shared array knows only after both probes, so a miss costs 8.</li><li>Every added cycle adds to the load's latency, and the designs are compared by average added cycles per load.</li></ul><ol><li>Which design adds less latency per load?</li><li>What if the shared array probes the 2 MB index first?</li><li>Why do real cores use separate arrays per page size in the L1 DTLB but share one array between 4 KB and 2 MB pages in the L2 TLB?</li></ol>`,
        a: `<ol><li><strong>Separate arrays.</strong> Heap: 0.75 × 0.15 × 7 = 0.7875. 4 KB: 0.25 × 0.08 × 7 = 0.14. Total <strong>0.93 cycles per load</strong>. <strong>Shared, 4 KB index first.</strong> Heap loads pay 1 cycle on a hit and 8 on a miss: 0.75 × (0.90 × 1 + 0.10 × 8) = 0.75 × 1.7 = 1.275. 4 KB loads pay only on a miss: 0.25 × 0.05 × 8 = 0.1. Total <strong>1.375</strong>. The shared array hits more often but adds about 48% more latency, because the common case, a heap hit, now pays the second probe.</li><li><strong>2 MB index first.</strong> Heap: 0.75 × 0.10 × 8 = 0.6. 4 KB: 0.25 × (0.95 × 1 + 0.05 × 8) = 0.25 × 1.35 = 0.3375. Total <strong>0.9375</strong>, about the same as separate arrays. The higher hit rates only pay for the extra probe, and the best probe order depends on the workload's page-size mix, which the designer can't know. This relies on the stated assumption that every added cycle is exposed. An out-of-order core hides some of them, which narrows the gaps but doesn't reverse them.</li><li><strong>Why L1 and L2 differ.</strong> The L1 DTLB is on every load's path, in parallel with the L1 cache, so a cycle added to a common hit is paid by most loads. Parallel arrays per size waste some capacity but never add a probe. The L2 TLB is reached only on an L1 DTLB miss, 0.75 × 0.15 + 0.25 × 0.08 = 13.25% of loads here, so a second probe there costs at most 0.13 cycles per load. In return, a shared L2 array lets its capacity follow the workload: a program on 4 KB pages gets every entry, and so does one on 2 MB pages.</li></ol>`
      }
    ]
  }
},

{
  id: "page-walk",
  region: "vm",
  title: "Faster Page Walks",
  sections: [
    { id: "pwc", label: "Page-Walk Caches" },
    { id: "walkers", label: "Multiple Walkers" },
    { id: "coalesce", label: "Coalescing Page Walks" },
    { id: "walk-prefetch", label: "Translation Prefetching and Speculation" },
    { id: "virt", label: "Walks Under Virtualization" },
    { id: "power-performance-area", label: "Power, Performance, Area" },
    { id: "model", label: "Modeling Translation" }
  ],
  body: `
<p>When both TLB levels miss, a hardware page walker has to read the page table, up to four dependent reads (<a href="#/walk-steps">The Page Walk</a>). This page covers the hardware that makes those walks cheaper: the page-walk caches that shorten them, the walkers that run several at once, and merging and prefetching walks. <a href="#/tlb-miss">Anatomy of a TLB Miss</a> then follows one walk through all of it.</p>

<h3 id="sec-pwc">Page-Walk Caches</h3>
<p>Consecutive walks mostly read the same upper-level entries. One PML4 entry covers 512 GB, one PDPT entry 1 GB, and one page-directory entry 2 MB, so two TLB misses a few megabytes apart share every level but the last. A <strong>page-walk cache</strong> (PWC) keeps those entries next to the walker, so a walk can skip the levels it already knows. Intel calls them paging-structure caches. Only <strong>non-leaf</strong> entries go in, the ones that point to another table. The leaf entry that maps the page goes into the TLBs instead, so a PWC never returns a translation by itself, and the walker always reads at least the last level.</p>
<p>Intel's design has one small cache per level, each tagged by virtual address. An entry holds:</p>
<ul>
<li><strong>Tag:</strong> the VA bits that index every level down to its own (bits 47&ndash;39 for a PML4 entry, 47&ndash;30 for a PDPT entry, and 47&ndash;21 for a page-directory entry), plus the PCID, so entries survive a context switch.</li>
<li><strong>Next table:</strong> the physical frame number of the table one level down.</li>
<li><strong>Permissions so far:</strong> the R/W, U/S, and NX results combined over the levels it skips, plus their cache-control bits, so the walker resumes in the same state it would have reached by reading those levels itself.</li>
</ul>
<p>Neither Intel nor AMD publishes the sizes, but they are tiny. Reverse-engineering studies find a few entries at the PML4 and PDPT levels and a few dozen at the page-directory level, and AMD's K10 page walk cache held 24 entries. Small is enough because reach grows with the level: 32 page-directory entries cover 32 &times; 2 MB = 64 MB, and 4 PDPT entries cover 4 GB. A workload whose misses scatter over more than 64 MB misses in the page-directory cache but still hits at the PDPT level, and then walks 2 levels instead of 4.</p>
<p>The walker starts only after the L1 DTLB and the L2 TLB have both missed, so no TLB holds the translation and the page table has to be read. Each of the 4 reads gives the base address of the table that the next one needs: CR3 &rarr; PML4 entry &rarr; PDPT entry &rarr; PD entry &rarr; PT entry. The PWC remembers those base addresses from earlier walks. The walker looks up the VA in all three of its caches at once (a CAM lookup of 1&ndash;2 cycles) and starts from the deepest one that hits:</p>
<div class="tbl"><table>
<tr><th>Deepest PWC hit</th><th>What it provides</th><th>First read</th><th>Reads left</th></tr>
<tr><td>PD cache</td><td>Base of the page table (PT)</td><td>PT entry</td><td>1</td></tr>
<tr><td>PDPT cache</td><td>Base of the page directory (PD)</td><td>PD entry</td><td>2</td></tr>
<tr><td>PML4 cache</td><td>Base of the PDPT</td><td>PDPT entry</td><td>3</td></tr>
<tr><td>None: all three miss</td><td>Nothing, so the walk starts from the PML4 base in CR3</td><td>PML4 entry</td><td>4</td></tr>
</table></div>
<p>The PWC is probed <strong>before</strong> the data cache, not in parallel with it, because its result decides which address the walker reads first. Page-table entries are cached in L1D, L2, and L3 like other data, and each one is 8 bytes, so its address is the table's base plus its index &times; 8. Take the example address from <a href="#/walk-steps/walk">What a Page Walk Does</a>, with PML4 index 170 and PT index 345:</p>
<ul>
<li><strong>The PD cache hits:</strong> it returns page-table frame 0x58E22, so the first read goes to 0x58E22000 + 345 &times; 8 = 0x58E22AC8.</li>
<li><strong>All three miss:</strong> the first read goes to the PML4 base in CR3 + 170 &times; 8, a different address.</li>
</ul>
<p>Until the PWC answers, the walker has no address to send to the L1 data cache. Some designs hide even those 1&ndash;2 cycles by probing the PWC alongside the L2 TLB, since both lookups need only the VA, and discarding the result when the L2 TLB hits. The figure shows the first case, with made-up frame numbers below the PDPT:</p>
<div class="tbl"><svg viewBox="0 0 680 366" role="img" aria-label="Page-walk cache lookup for virtual address 0x0000555555559ABC after an L2 TLB miss. Its indices are PML4 170, PDPT 341, page directory 170, and page table 345, with page offset 0xABC. The walker probes three caches at once. The PML4 cache, 2 entries, is tagged by VA bits 47 to 39 and hits on tag 170, giving the PDPT frame 0x3B7C1. The PDPT cache, 4 entries, is tagged by bits 47 to 30 and hits on 170, 341, giving the page directory frame 0x41D07. The page-directory cache, 32 entries, is tagged by bits 47 to 21 and hits on 170, 341, 170, giving the page table frame 0x58E22. The deepest hit wins, so the only read left is page-table entry 345 at 0x58E22000 plus 345 times 8, which is 0x58E22AC8, sent to the L1 data cache. Without the page-walk cache, the walk would need 4 dependent reads." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrPWC" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Page-walk cache lookup for VA 0x0000555555559ABC, after an L2 TLB miss</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="20" y="30" width="110" height="48" rx="3"/><rect x="130" y="30" width="110" height="48" rx="3"/><rect x="240" y="30" width="110" height="48" rx="3"/><rect x="350" y="30" width="110" height="48" rx="3"/><rect x="460" y="30" width="200" height="48" rx="3"/></g>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="75" y="46">PML4 index</text><text x="185" y="46">PDPT index</text><text x="295" y="46">PD index</text><text x="405" y="46">PT index</text><text x="560" y="46">Page offset</text></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="75" y="58">47&ndash;39</text><text x="185" y="58">38&ndash;30</text><text x="295" y="58">29&ndash;21</text><text x="405" y="58">20&ndash;12</text><text x="560" y="58">11&ndash;0</text></g>
<g style="fill:var(--pad);font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="75" y="72">170</text><text x="185" y="72">341</text><text x="295" y="72">170</text><text x="405" y="72">345</text><text x="560" y="72">0xABC</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrPWC)"><path d="M75,78 V120 H120 V136"/><path d="M185,78 V112 H340 V136"/><path d="M295,78 V104 H560 V136"/></g>
<text x="400" y="98" style="fill:var(--muted);font-size:11px">all three probed at once, 1&ndash;2 cycles</text>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="120" y="150">PML4 cache (2 entries)</text><text x="340" y="150">PDPT cache (4 entries)</text><text x="560" y="150">PD cache (32 entries)</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="120" y="163">tag: VA bits 47&ndash;39</text><text x="340" y="163">tag: VA bits 47&ndash;30</text><text x="560" y="163">tag: VA bits 47&ndash;21</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="20" y="170" width="200" height="20"/><rect x="20" y="212" width="200" height="22"/><rect x="240" y="170" width="200" height="20"/><rect x="240" y="212" width="200" height="22"/><rect x="460" y="170" width="200" height="20"/><rect x="460" y="212" width="200" height="22"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="20" y="190" width="200" height="22"/><rect x="240" y="190" width="200" height="22"/></g>
<rect x="460" y="190" width="200" height="22" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<g style="stroke:var(--rule);stroke-width:1"><path d="M120,170 V234"/><path d="M340,170 V234"/><path d="M570,170 V234"/></g>
<g style="fill:var(--muted);font-size:10px;font-weight:600" text-anchor="middle"><text x="70" y="184">Tag</text><text x="170" y="184">Next table</text><text x="290" y="184">Tag</text><text x="390" y="184">Next table</text><text x="515" y="184">Tag</text><text x="615" y="184">Next table</text></g>
<g style="fill:var(--ink);font-size:11px;font-family:var(--mono)" text-anchor="middle"><text x="70" y="205">170</text><text x="170" y="205">0x3B7C1</text><text x="290" y="205">170.341</text><text x="390" y="205">0x41D07</text><text x="515" y="205">170.341.170</text><text x="615" y="205">0x58E22</text><text x="70" y="227">0</text><text x="170" y="227">0x2F0A4</text><text x="290" y="227">0.0</text><text x="390" y="227">0x1C3E8</text><text x="515" y="227">170.341.169</text><text x="615" y="227">0x6A0F1</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="120" y="250">hit, not needed</text><text x="340" y="250">hit, not needed</text></g>
<text x="574" y="252" style="fill:var(--trace);font-size:10px;font-weight:600">deepest hit wins</text>
<path d="M560,234 V272" style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrPWC)"/>
<rect x="20" y="274" width="300" height="50" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<rect x="360" y="274" width="300" height="50" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="170" y="294">Without a PWC: 4 dependent reads</text><text x="510" y="294">With this hit: 1 read, to the L1 data cache</text></g>
<g style="font-size:11px;font-family:var(--mono)" text-anchor="middle"><text x="170" y="312" style="fill:var(--muted)">PML4 &rarr; PDPT &rarr; PD &rarr; PT</text><text x="510" y="312" style="fill:var(--trace)">0x58E22000 + 345 &times; 8 = 0x58E22AC8</text></g>
<text x="20" y="348" style="fill:var(--muted);font-size:11px">The hit entry also carries the R/W, U/S, and NX results of PML4 entry 170, PDPT entry 341, and PD entry 170.</text>
</svg></div>
<p>A page-directory hit removes 3 of the 4 dependent reads. Upper-level lines are hot, so each skipped read would usually have hit in L1 (about 5 cycles on Golden Cove and Zen 4) or L2 (about 14&ndash;16 cycles). The hit therefore saves roughly 15&ndash;45 cycles per walk, and a few hundred when a large footprint has pushed the upper-level lines out to the LLC or DRAM. The skipped reads also leave L1 load ports and fill buffers to the program's own loads.</p>
<p>AMD's original page walk cache took the other approach and tagged entries by the entry's <em>physical</em> address. It works as a private cache level for page-table entries: the walker still goes level by level, because it needs each entry to compute the next address, but the upper reads hit in a 1-cycle structure instead of the L1 data cache. Barr, Cox, and Rixner compared the two and found that VA-tagged caches, which skip levels instead of speeding them up, get more out of the same number of entries.</p>
<p>The area cost is small. 32 page-directory entries of about 90 bits each (a 27-bit tag, a 12-bit PCID, a 40-bit frame number, and the permission and cache-control bits) come to under 3 Kbit, smaller than a 72-entry L1 DTLB. The energy is a few CAM searches per walk, and walks happen only on L2 TLB misses. The real cost is correctness: every invalidation the OS performs must clear PWC entries too, and an OS that frees a page-table page must flush them before it reuses the frame, or a stale entry would point the walker at a frame that now holds something else (see <a href="#/tlb-shootdowns/inside">Keeping TLBs Coherent</a>). A PWC pays off when walks are frequent and their upper levels repeat:</p>
<ul>
<li><strong>Large, irregular footprints:</strong> graph analytics, databases, and key-value stores, which miss in the L2 TLB a few times per thousand instructions.</li>
<li><strong>Virtualized guests:</strong> each guest upper-level hit also skips a whole host walk (see <a href="#/virtualization/nested-walks">Two-Dimensional Page Walks</a>).</li>
</ul>
<p>A core whose working set fits in its L2 TLB's reach, such as a small embedded core with a few megabytes of memory, gains little, since it rarely walks at all. Because the cost is so low, every current Intel, AMD, and Arm application core has one.</p>
<details class="ex"><summary>Worked example: how much a page-walk cache saves on a hash-table lookup</summary>
<p><strong>Question.</strong> A key-value store on a Skylake-class core probes a 256 MB hash table, mapped with 4 KB pages, at uniformly random keys. It takes 12 L2 TLB misses per 1,000 instructions. Assume:</p>
<ul>
<li>The table starts on a 1 GB boundary, and its walks are the only ones that matter (ignore code, stack, and other data).</li>
<li>Each probe picks its page independently and uniformly at random.</li>
<li>The page-walk cache is VA-tagged, with a 16-entry fully associative LRU page-directory cache, and PML4 and PDPT caches of a few entries each. Probing it takes 2 cycles, before the first read.</li>
<li>PML4, PDPT, and page-directory entry reads hit in L2 at 12 cycles. Page-table entry reads hit in the LLC at 42 cycles.</li>
<li>Walks are fully exposed: each walk cycle adds one cycle to execution time. Apart from walks, the program runs at a CPI of 0.6.</li>
</ul>
<p>Find:</p>
<ol>
<li>The average walk latency without a PWC.</li>
<li>The page-directory cache's hit rate and the average walk latency with the PWC.</li>
<li>The average walk latency if the page-directory cache doubles to 32 entries, and why the gain is small.</li>
<li>The CPI with and without the PWC, and the speedup.</li>
</ol>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>Without a PWC</strong>, every walk reads all four levels in sequence: 12 + 12 + 12 + 42 = <strong>78 cycles</strong>.</li>
<li><strong>With the PWC.</strong> The table is 256 MB / 2 MB = 128 page-directory entries, all under one PDPT entry and one PML4 entry, since it sits inside one aligned 1 GB range. Every walk uses that PDPT entry, so after warm-up it never leaves the PDPT cache. The page-directory cache always holds 16 of the 128 page-directory entries, and the next probe's entry is uniformly random, so it hits with probability 16 / 128 = 12.5%.
<ul>
<li>A page-directory hit leaves 1 read: 2 + 42 = 44 cycles.</li>
<li>A miss there still hits at the PDPT level, leaving 2 reads: 2 + 12 + 42 = 56 cycles.</li>
</ul>
The average is 0.125 &times; 44 + 0.875 &times; 56 = 5.5 + 49 = <strong>54.5 cycles</strong>, 30% less than 78.</li>
<li><strong>32 entries:</strong> the hit rate becomes 32 / 128 = 25%, and the average is 0.25 &times; 44 + 0.75 &times; 56 = 11 + 42 = <strong>53 cycles</strong>, only 1.5 cycles better. Nearly all of the saving came from the PDPT level, which removes two 12-cycle reads on every walk. A page-directory hit removes only one more 12-cycle read, and the 42-cycle page-table read is left either way, since the PWC holds no leaf entries. Covering the whole table would take 128 entries, and even then the walk would cost 44 cycles.</li>
<li><strong>CPI.</strong> Walk cycles per instruction are 12 / 1,000 &times; latency.
<ul>
<li>Without a PWC: 0.6 + 0.012 &times; 78 = 0.6 + 0.936 = <strong>1.536</strong>.</li>
<li>With it: 0.6 + 0.012 &times; 54.5 = 0.6 + 0.654 = <strong>1.254</strong>.</li>
</ul>
The speedup is 1.536 / 1.254 &asymp; <strong>1.22</strong>. Even with the PWC, walks still take 0.654 / 1.254 &asymp; 52% of the time. The page-table read dominates, and only fewer walks (2 MB pages, so the table needs 128 L2 TLB entries) or a closer page-table line would cut it further.</li>
</ol>
</details>

<h3 id="sec-walkers">Multiple Walkers</h3>
<p>A walker is a small finite-state machine plus a register set that holds one walk in progress. The registers keep everything needed to resume the walk each time one of its reads returns. The figure shows walker 0 partway through the walk above, after the page-directory hit:</p>
<div class="tbl"><svg viewBox="0 0 680 372" role="img" aria-label="Walker 0, a state machine with a register set, partway through a walk. Its fields: busy 1, virtual page number 0x555555559, access type load, requester load-buffer entry 37, PCID 0x012, level PT (4 of 4), table base 0x58E22, permissions so far R/W and U/S with NX clear, read in flight 0x58E22AC8, prefetch walk no, fault none. On the left, three inputs. An L2 TLB miss starts the walk and writes the virtual page number, access type, and requester registers. The page-walk caches, probed with the upper virtual-address bits, write the starting level and that table's frame number on a hit, so the levels above are skipped. On a page-walk cache miss, the walker's own copy of CR3 writes the table base, the frame of the top-level table. On the right, three outputs. When the walk ends, the requester register names the load-buffer entry to wake, and the load replays and hits in the L1 DTLB. At the leaf, the table base and permissions registers fill the L2 TLB and the L1 DTLB, and the page-walk caches get the upper-level entries. The read-in-flight register sends each level's 8-byte entry read to the L1 data cache, and the returning line is matched to the walk by that address." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrWlk" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<rect x="220" y="30" width="240" height="24" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<text x="340" y="46" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">Walker 0: state machine + registers</text>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="220" y="54" width="240" height="22"/><rect x="220" y="76" width="240" height="22"/><rect x="220" y="98" width="240" height="22"/><rect x="220" y="120" width="240" height="22"/><rect x="220" y="142" width="240" height="22"/><rect x="220" y="252" width="240" height="22"/><rect x="220" y="274" width="240" height="22"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="220" y="164" width="240" height="22"/><rect x="220" y="186" width="240" height="22"/><rect x="220" y="208" width="240" height="22"/><rect x="220" y="230" width="240" height="22"/></g>
<g style="fill:var(--ink);font-size:11px"><text x="228" y="69">Busy</text><text x="228" y="91">Virtual page number</text><text x="228" y="113">Access type</text><text x="228" y="135">Requester</text><text x="228" y="157">PCID</text><text x="228" y="179">Level</text><text x="228" y="201">Table base (PFN)</text><text x="228" y="223">Permissions so far</text><text x="228" y="245">Read in flight</text><text x="228" y="267">Prefetch walk</text><text x="228" y="289">Fault</text></g>
<g style="fill:var(--muted);font-size:11px;font-family:var(--mono)" text-anchor="end"><text x="452" y="69">1</text><text x="452" y="91">0x555555559</text><text x="452" y="113">load</text><text x="452" y="135">LB entry 37</text><text x="452" y="157">0x012</text><text x="452" y="179" style="fill:var(--trace)">PT (4 of 4)</text><text x="452" y="201" style="fill:var(--trace)">0x58E22</text><text x="452" y="223" style="fill:var(--trace)">R/W, U/S, NX=0</text><text x="452" y="245" style="fill:var(--trace)">0x58E22AC8</text><text x="452" y="267">no</text><text x="452" y="289">none</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="8" y="70" width="178" height="78" rx="3"/><rect x="8" y="156" width="178" height="78" rx="3"/><rect x="8" y="244" width="178" height="78" rx="3"/><rect x="494" y="56" width="178" height="78" rx="3"/><rect x="494" y="144" width="178" height="78" rx="3"/><rect x="494" y="232" width="178" height="78" rx="3"/></g>
<g style="fill:var(--ink);font-size:11px;font-weight:600"><text x="18" y="86">L2 TLB miss</text><text x="18" y="172">Page-walk caches</text><text x="18" y="260">CR3 copy</text><text x="504" y="72">Load buffer</text><text x="504" y="160">L2 TLB, L1 DTLB</text><text x="504" y="248">L1 data cache</text></g>
<g style="fill:var(--muted);font-size:10px">
<text x="18" y="101">Starts the walk. Hands the</text><text x="18" y="114">walker the VA, the access</text><text x="18" y="127">type, and the requester</text><text x="18" y="140">waiting on it (LB entry 37).</text>
<text x="18" y="187">Probed with the upper VA bits.</text><text x="18" y="200">A hit gives the start level</text><text x="18" y="213">and that table's frame, so</text><text x="18" y="226">the levels above are skipped.</text>
<text x="18" y="275">On a PWC miss, the walk</text><text x="18" y="288">starts at the top-level table.</text><text x="18" y="301">Its frame comes from the</text><text x="18" y="314">walker's own copy of CR3.</text>
<text x="504" y="87">When the walk ends, the</text><text x="504" y="100">walker wakes the entry in</text><text x="504" y="113">Requester. The load replays</text><text x="504" y="126">and hits in the L1 DTLB.</text>
<text x="504" y="175">At the leaf, the walker writes</text><text x="504" y="188">the frame (Table base) and</text><text x="504" y="201">permissions into both TLBs,</text><text x="504" y="214">and fills the PWCs too.</text>
<text x="504" y="263">Each level's 8-byte entry read</text><text x="504" y="276">goes to the address in Read</text><text x="504" y="289">in flight. The returning line</text><text x="504" y="302">is matched to the walk by it.</text>
</g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrWlk)"><path d="M186,87 H218"/><path d="M186,109 H218"/><path d="M186,131 H218"/><path d="M186,175 H218"/><path d="M186,192 H218"/><path d="M186,283 H202 V202 H218"/><path d="M460,131 H492"/><path d="M460,197 H492"/><path d="M460,216 H492"/><path d="M460,238 H492"/><path d="M494,248 H462"/></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="477" y="234">read</text><text x="477" y="261">line</text></g>
<text x="8" y="344" style="fill:var(--muted);font-size:11px">Highlighted: the progress registers, rewritten after every read. In all, under 200 bits of state per walker.</text>
<text x="8" y="362" style="fill:var(--muted);font-size:11px">More walkers means more register sets, plus the ports their reads and fills need.</text>
</svg></div>
<p>The registers fall into three groups:</p>
<ul>
<li><strong>Request:</strong> the virtual page number, the PCID, the access type (load, store, or instruction fetch, which decides which permission is checked and whether the dirty bit is set), and the ID of the waiting requester (a load-buffer entry, a store-buffer entry, or the ITLB).</li>
<li><strong>Progress:</strong> the current level, the current table's frame number, and the address of the read in flight, so its response can be matched to this walk.</li>
<li><strong>Result so far:</strong> the permissions combined over the levels read, the page size once a leaf is found, a fault flag if the walk reached a not-present entry or a forbidden access, and whether the walk is a prefetch (see <a href="#/page-walk/walk-prefetch">Translation Prefetching and Speculation</a>).</li>
</ul>
<p>A walker is cheap in registers. The expensive part is the traffic: each walker issues reads into the L1 data cache, competing with the program's loads for load ports and fill buffers, and needs a turn on the TLB and PWC fill paths. With one walker, every TLB miss waits behind the one before it. Intel went from one walker to two in Broadwell, and AMD went from two in Zen 2 to six in Zen 3. Walkers act like MSHRs for translation: their count caps how many TLB misses can be resolved at once, which is translation's memory-level parallelism (MLP). A miss to a page that already has a walk in flight doesn't take a second walker, it waits on the first, the way a secondary miss merges into an MSHR (see <a href="#/page-walk/coalesce">Coalescing Page Walks</a>).</p>
<details class="ex"><summary>Worked example: how the walker count caps translation MLP</summary>
<p><strong>Question.</strong> A graph kernel on a 4 GHz core gathers from a 64 GB array mapped with 4 KB pages. A window of 32 independent loads is in flight, each to a different random page, so every one misses the L2 TLB. Assume:</p>
<ul>
<li>Every walk hits the page-directory cache, so it is one read, the page-table entry. The page tables for 64 GB of 4 KB pages take 64 GB / 512 = 128 MB, far more than the LLC, so that read goes to DRAM: about 300 cycles (75 ns).</li>
<li>Each data load then misses to DRAM too, another 300 cycles.</li>
<li>The core has 16 L1 fill buffers, shared by walker reads and data misses.</li>
<li>Every DRAM read also holds an L2 MSHR. The L2 has 48 (as in Golden Cove), and the L2 prefetcher is off, so the L2 has more MSHRs than DRAM reads can ever be in flight.</li>
<li>All 32 loads fit in the ROB, so nothing but the walkers and L1 fill buffers limits overlap.</li>
</ul>
<p>How long do the 32 loads take with 1, 2, 4, and 6 walkers, and with TLB hits?</p>
<p><strong>Solution.</strong> Walks run in rounds of W, one round per 300 cycles. Each data load starts as soon as its walk ends, overlapping the next round of walks, and the last data loads finish 300 cycles after the last round. Even with 6 walkers, 6 walk reads plus 6 data misses use only 12 of the 16 fill buffers (and 12 of the 48 L2 MSHRs), so the batch takes &lceil;32 / W&rceil; &times; 300 + 300 cycles. Each load makes 2 DRAM accesses, 64 in all, so the average number in flight is 64 &times; 300 / total cycles. With TLB hits there are no walks, and the 16 fill buffers serve the 32 data misses in 2 rounds:</p>
<div class="tbl"><table>
<tr><th>Walkers</th><th>Rounds of walks</th><th>Cycles for 32 loads</th><th>Cycles per load</th><th>DRAM reads in flight (average)</th></tr>
<tr><td>1</td><td>32</td><td>9,900</td><td>309</td><td>1.9</td></tr>
<tr><td>2</td><td>16</td><td>5,100</td><td>159</td><td>3.8</td></tr>
<tr><td>4</td><td>8</td><td>2,700</td><td>84</td><td>7.1</td></tr>
<tr><td>6</td><td>6</td><td>2,100</td><td>66</td><td>9.1</td></tr>
<tr><td>TLB hits</td><td>0</td><td>600</td><td>19</td><td>16</td></tr>
</table></div>
<p>Cycles per load is a little more than 300 / W because the last data miss starts after the final round of walks, with nothing left to overlap. With one walker, 9,900 / 32 = 9,600 / 32 + 300 / 32 = 300 + 9.4 &asymp; 309. That 9.4 is a one-time 300 cycles spread over the batch, not a per-load cost, and it shrinks toward 0 as the batch grows. With 6 walkers the walk part is 6 &times; 300 / 32 &asymp; 56, not 300 / 6 = 50, because the last round has only 2 walks for its 6 walkers.</p>
<p>With one walker, translation sets the pace: the core keeps fewer than 2 DRAM reads in flight while its fill buffers could hold 16. Each doubling of the walker count nearly halves the time, as long as walkers are the bottleneck. Even with 6, the loads take 66 / 19 &asymp; 3.5&times; as long as with TLB hits, because each load now makes two serial DRAM accesses. More walkers can't remove that. Fewer page-table reads in DRAM can: with 2 MB pages, the page directories for 64 GB take only 256 KB, so each walk's one read usually hits on chip.</p>
</details>

<h3 id="sec-coalesce">Coalescing Page Walks</h3>
<p>Misses to the same page come in bursts. A loop streaming through an array issues dozens of loads to a new page before the first one's walk returns, and every one of them misses the TLB, because the translation arrives only when the walk ends. If each of those misses took its own walker, they would all repeat the same reads, and one page crossing could occupy every walker while misses to other pages wait. So the miss logic merges them: one walk per page, however many accesses wait on it. That takes three pieces:</p>
<ol>
<li><strong>Detect the match.</strong> Before allocating a walker, the miss logic compares the miss's virtual page number and PCID with those of every busy walker. With 4 to 6 walkers that is 4 to 6 comparators of about 48 bits, working in parallel, like an MSHR lookup but much smaller. A match makes the miss a <strong>secondary miss</strong>: it takes no walker and issues no reads. Two more places need the same check. A miss queued for a free walker must be checked again when it reaches the head of the queue, against the walkers and against the L2 TLB. Otherwise two queued misses to one page would each get a walker, and a miss whose page was walked while it waited would walk it again. And a miss that arrives in the cycle a walk ends must see that walk's TLB fill, or it starts a walk the fill just made unnecessary.</li>
<li><strong>Record the waiters in the load and store buffers.</strong> The walker keeps no list of waiters. Its Requester field (in the figure in <a href="#/page-walk/walkers">Multiple Walkers</a>) names only the miss that started the walk. Instead, each waiting load-buffer entry holds a <strong>wait tag</strong>: a valid bit plus the ID of the walker it waits on, 3 bits for 6 walkers. A store-buffer entry waiting for its store-address translation holds the same tag. A primary miss writes the ID of the walker it was given, and a secondary miss writes the ID of the walker it matched, so from then on the two look the same. Any number of loads and stores can wait on one walk, because the storage grows with the load and store buffers, not with the walker. An ITLB miss needs none: the fetch unit stalls and waits on a single walk.</li>
<li><strong>Wake every match.</strong> When the walk ends, the walker fills the TLBs and broadcasts its ID on a wake bus, the way a returning line wakes the loads waiting on an MSHR. Every entry whose tag matches clears it and is replayed: it probes the L1 DTLB again and hits. Each replayed access checks its own access type against the permission bits in the TLB entry, so a store that waited on a walk started by a load still gets its write check.</li>
</ol>
<div class="tbl"><svg viewBox="0 0 680 324" role="img" aria-label="Coalescing a page walk. A new L2 TLB miss from load-buffer entry 52, for virtual page 0x555555559, is compared with the virtual page of every busy walker. Walker 0 is walking 0x555555559 and matches. Walker 1 is walking 0x7F12A0004 and walker 3 is walking 0x0004B2C17, which don't match, and walker 2 is idle. The miss takes no walker, and load-buffer entry 52 records wait tag W0. Entries 37 and 41 already wait on W0, entry 44 on W1, and entry 50 on W3. When walker 0's walk ends, it broadcasts its ID and a fault bit on the wake bus, and entries 37, 41, and 52 match, wake, and replay." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrCoal" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<rect x="20" y="52" width="150" height="66" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<text x="95" y="74" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">New L2 TLB miss</text>
<text x="95" y="92" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-family:var(--mono)">VPN 0x555555559</text>
<text x="95" y="108" text-anchor="middle" style="fill:var(--muted);font-size:10px">from LB entry 52</text>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="200" y="30" width="280" height="22"/><rect x="520" y="30" width="140" height="22"/></g>
<g style="fill:var(--ink);font-size:11px;font-weight:600"><text x="208" y="45">Walker</text><text x="262" y="45">Busy</text><text x="302" y="45">VPN</text><text x="426" y="45">Match</text><text x="528" y="45">LB entry</text><text x="596" y="45">Waits on</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="200" y="74" width="280" height="22"/><rect x="200" y="96" width="280" height="22"/><rect x="200" y="118" width="280" height="22"/><rect x="520" y="52" width="140" height="22"/><rect x="520" y="74" width="140" height="22"/><rect x="520" y="96" width="140" height="22"/><rect x="520" y="118" width="140" height="22"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="200" y="52" width="280" height="22"/><rect x="520" y="140" width="140" height="22"/></g>
<g style="fill:var(--ink);font-size:11px;font-family:var(--mono)"><text x="208" y="67">0</text><text x="262" y="67">1</text><text x="302" y="67">0x555555559</text><text x="426" y="67" style="fill:var(--trace)">yes</text><text x="208" y="89">1</text><text x="262" y="89">1</text><text x="302" y="89">0x7F12A0004</text><text x="426" y="89">no</text><text x="208" y="111">2</text><text x="262" y="111">0</text><text x="302" y="111">&ndash;</text><text x="426" y="111">&ndash;</text><text x="208" y="133">3</text><text x="262" y="133">1</text><text x="302" y="133">0x0004B2C17</text><text x="426" y="133">no</text></g>
<g style="fill:var(--ink);font-size:11px;font-family:var(--mono)"><text x="528" y="67">37</text><text x="596" y="67">W0</text><text x="528" y="89">41</text><text x="596" y="89">W0</text><text x="528" y="111">44</text><text x="596" y="111">W1</text><text x="528" y="133">50</text><text x="596" y="133">W3</text><text x="528" y="155">52</text><text x="596" y="155" style="fill:var(--trace)">W0 (new)</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrCoal)"><path d="M170,85 H198"/><path d="M480,63 H500 V151 H518"/><path d="M240,140 V205 H590 V164"/></g>
<text x="250" y="199" style="fill:var(--muted);font-size:11px">walk done: broadcast walker ID 0 and the fault bit</text>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="246">Detect: the miss's VPN matches walker 0, so it takes no walker. LB entry 52 just records tag W0.</text><text x="20" y="266">Wake: when walker 0 fills the TLBs, entries 37, 41, and 52 match its ID, wake, and replay.</text><text x="20" y="286">Entry 44 keeps waiting on walker 1 and entry 50 on walker 3. Walker 2 is idle.</text><text x="20" y="306">Each entry needs only a valid bit and a 2-bit walker ID, so one walk can have any number of waiters.</text></g>
</svg></div>
<p>The alternative keeps a <strong>target list</strong> in each walker, like the target list of an MSHR: a few slots, each holding one requester ID. It takes less storage, 6 walkers &times; 4 slots &times; 9 bits (a valid bit and an 8-bit load-buffer ID) is 216 bits, against 192 entries &times; 4 bits = 768 bits for wait tags in a 192-entry load buffer. But it caps the waiters per walk, and a streaming loop fills 4 slots within a couple of cycles. Every later miss to the page is then rejected and replayed until the walk ends, and each retry takes a load-port slot and another L2 TLB probe. Vendors don't document which scheme their cores use. Wait tags fit the replay machinery the load buffer already has for loads waiting on cache misses.</p>
<p>Merging is safe because a walk's result, the translation and its permission bits, doesn't depend on which access asked for it. The corner cases are the parts that do:</p>
<ul>
<li><strong>Faults.</strong> x86 never caches a translation unless every level is present, so a waiter replayed after a walk that found a not-present entry would miss again, merge into a new walk, and loop. So the wake broadcast carries the walk's fault bit, and every matching entry is marked faulting instead of replayed. As in <a href="#/tlb-miss/variations">When It Goes Differently</a>, the fault is taken only if one of those accesses reaches retirement.</li>
<li><strong>Dirty bit.</strong> A walk started by a load sets only the accessed bit. A store merged onto it gets a TLB entry with D clear, so on replay it has to go back to a walker to set D in memory, a second, short walk. A walk started by a store sets both bits, and loads merged onto it lose nothing.</li>
<li><strong>Squashes.</strong> A mispredict can squash the load that started the walk while older loads still wait on it. The walk goes on, since its translation is valid on any path, and the other entries keep their tags. A squashed entry's tag is cleared when the entry is freed, so a new load in that entry isn't woken by mistake. With per-walker target lists, a stale ID can wake an entry that was reallocated, but that is harmless: a wake only causes a replay, and a load whose page isn't in the TLB yet just misses again.</li>
<li><strong>Page size.</strong> The match uses the 4 KB page number, because the page size is known only when the walk reaches its leaf. Two concurrent misses 8 KB apart inside one 2 MB page each start a walk. The second one is short: the page-walk caches skip the upper levels, and it stops at the page-directory entry, with PS = 1, often read from a line the first walk just brought into L1.</li>
</ul>
<p>Coalescing also happens one level down. Walks for neighboring pages read entries from the same 64-byte page-table line (step 3 of <a href="#/walk-steps/walk">What a Page Walk Does</a>), and if that line isn't in L1, the second walker's read merges into the first one's L1 MSHR. The walks stay separate, but they make one memory access. A simulator has to model both kinds of merging (see <a href="#/page-walk/model">Modeling Translation</a>).</p>
<details class="ex"><summary>Worked example: one page crossing, with and without merging</summary>
<p><strong>Question.</strong> A dot-product loop on a core like Golden Cove loads 32 bytes from array <code>a</code> and then 32 bytes from array <code>b</code> in each iteration. Assume:</p>
<ul>
<li>The core runs 1 iteration per cycle, so it issues 2 loads per cycle, and the 192-entry load buffer and 512-entry ROB never fill.</li>
<li>Both arrays use 4 KB pages. <code>a</code> starts at a page boundary and <code>b</code> at page offset 0x080, so <code>b</code> reaches each new page 4 iterations before <code>a</code>.</li>
<li>Cycle 0 is the cycle in which <code>b</code>'s first load to its new page issues. A load's L2 TLB miss reaches the walkers in the cycle it issues (the real L1 and L2 TLB delay is the same for every load, so leaving it out shifts every time equally).</li>
<li>The core has 4 page walkers, as Golden Cove does, all idle at cycle 0. Each walk takes 20 cycles: the page-directory cache hits and the page-table entry comes from L2. A walk that starts in cycle t fills the TLBs in cycle t + 20, and loads issued from then on hit.</li>
<li>There is no TLB prefetching.</li>
<li>Without merging, every L2 TLB miss takes a free walker. When none is free, misses wait in a FIFO in issue order. As soon as a walker frees up, the FIFO hands it to the oldest queued miss whose page is still not in the TLB, and the queued misses whose page has been filled replay and hit.</li>
</ul>
<p>Answer these:</p>
<ol>
<li>With merging and without it, how many walks start for the two new pages, and in which cycle is <code>a</code>'s translation in the TLB?</li>
<li>With merging, how many loads wait on each walk, and how many load-buffer entries hold a wait tag at the peak? What would a target list of 4 requester slots per walker do with these loads?</li>
</ol>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>With merging.</strong> <code>b</code>'s miss in cycle 0 takes walker 0, which fills the TLBs in cycle 20. <code>b</code>'s misses in cycles 1&ndash;19 match walker 0 and take no walker. <code>a</code> reaches its new page in cycle 4, matches no walker, and takes walker 1, which fills in cycle 24. That is <strong>2 walks</strong>, <code>a</code>'s translation is ready in <strong>cycle 24</strong>, and walkers 2 and 3 stay free the whole time.</li>
<li><strong>Without merging.</strong> <code>b</code>'s misses in cycles 0, 1, 2, and 3 take walkers 0&ndash;3, four walks of the same page. In cycle 4, <code>a</code>'s first miss finds no free walker and becomes the oldest entry in the FIFO, ahead of <code>b</code>'s miss from the same cycle, since <code>a</code> is loaded first. Walker 0 frees up in cycle 20 and goes to <code>a</code>, whose walk fills in cycle 40. Walkers 1&ndash;3 free up in cycles 21&ndash;23 after finishing duplicate walks of <code>b</code>'s page. <code>b</code>'s queued misses now hit, but <code>a</code>'s misses from cycles 5, 6, and 7 still find <code>a</code>'s page missing and take them. That is <strong>8 walks</strong>, 6 of them redundant, and <code>a</code>'s translation is ready in <strong>cycle 40</strong>, 16 cycles later. From cycle 3 to cycle 39 every walker is busy, so a third stream crossing a page in that window would wait too.</li>
<li><strong>Waiters.</strong> Walker 0 has the 20 <code>b</code> loads issued in cycles 0&ndash;19, and walker 1 has the 20 <code>a</code> loads issued in cycles 4&ndash;23. The peak is in cycle 19: 20 <code>b</code> loads plus the 16 <code>a</code> loads from cycles 4&ndash;19, so 36 entries hold a wait tag, well within 192. With 4 walkers, each tag is a valid bit and a 2-bit ID.</li>
<li><strong>Target lists.</strong> Walker 0's 4 slots fill with <code>b</code>'s misses from cycles 0&ndash;3, and walker 1's with <code>a</code>'s from cycles 4&ndash;7. The other 16 + 16 = 32 loads find the list full and are rejected. Each retry takes another load-port slot and L2 TLB probe until its walk ends, competing with the loop's own loads.</li>
</ol>
</details>

<h3 id="sec-walk-prefetch">Translation Prefetching and Speculation</h3>
<p>A translation can be ready before the access that needs it arrives. Three things start a walk early, and each is an ordinary walk on a free walker:</p>
<ul>
<li><strong>Out-of-order and speculative loads.</strong> A walk starts as soon as a load's address is known, not when the load reaches the head of the ROB. So loads far ahead of retirement, and loads on paths that later turn out to be mispredicted, warm the TLB for the instructions behind them (see <a href="#/tlb-miss/meanwhile">What the Core Does Meanwhile</a>). Software prefetches count as loads here: on recent x86 cores, a <code>PREFETCHT0</code> to a page missing in the TLB starts a walk, so software can prefetch the translation along with the data.</li>
<li><strong>Data prefetchers that cross a page.</strong> L2 prefetchers see physical addresses and stop at 4 KB page boundaries, since the next physical page is unrelated. A prefetcher that sees virtual addresses can follow a stream into the next page, and its request needs that page's translation first. Intel documents a next-page prefetcher in the L1 since Ivy Bridge. It watches for accesses near the end of a page and touches the next one, and measurements show it starts a walk on a TLB miss, so the translation arrives before the demand stream does.</li>
<li><strong>TLB prefetchers.</strong> These are triggered by demand L2 TLB misses. On each miss, the prefetcher predicts the next pages that will miss: the next sequential page, or a page at a distance it has seen between recent misses (Kandiraju and Sivasubramaniam's distance prefetching). It then queues prefetch walks for them.</li>
</ul>
<p>A prefetch walk is a normal walk, so it leaves something behind at every level it touches:</p>
<ul>
<li><strong>The translation:</strong> research designs put it in a small <strong>prefetch buffer</strong> next to the L2 TLB, a few dozen entries, rather than in the TLB, so a wrong guess can't evict a useful entry. A demand miss probes the buffer alongside the L2 TLB and moves a hit into the TLB. A simpler design writes the translation straight into the L2 TLB and accepts the pollution.
<div class="tbl"><svg viewBox="0 0 680 306" role="img" aria-label="Where a prefetched translation goes. A demand L1 DTLB miss for virtual page 0x55555555A probes the L2 TLB, 2,048 entries, and the prefetch buffer, 64 entries, in parallel. The L2 TLB misses. The prefetch buffer holds 0x55555555A, 0x55555555B, and 0x555555561, and hits on 0x55555555A, so that entry moves into the L2 TLB with no walk. On the right, a prefetch walk for 0x555555561 ends and fills the prefetch buffer. A dashed path shows the simpler design, which writes the prefetched translation straight into the L2 TLB. A wrong guess ages out of the buffer without evicting an L2 TLB entry." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrPfb" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Where a prefetched translation goes, and how a demand miss finds it</text>
<rect x="20" y="96" width="150" height="60" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<text x="95" y="118" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">Demand L1 DTLB miss</text>
<text x="95" y="138" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-family:var(--mono)">VPN 0x55555555A</text>
<text x="95" y="176" text-anchor="middle" style="fill:var(--muted);font-size:10px">both probed in parallel</text>
<rect x="230" y="36" width="200" height="60" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<text x="330" y="60" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">L2 TLB (2,048 entries)</text>
<text x="330" y="80" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-family:var(--mono)">0x55555555A: miss</text>
<rect x="230" y="124" width="200" height="100" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<text x="330" y="142" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">Prefetch buffer (64 entries)</text>
<rect x="240" y="150" width="180" height="22" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="240" y="172" width="180" height="22" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<rect x="240" y="194" width="180" height="22" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-family:var(--mono)"><text x="248" y="165">0x55555555A</text><text x="248" y="187">0x55555555B</text><text x="248" y="209">0x555555561</text></g>
<g style="font-size:10px"><text x="376" y="165" style="fill:var(--trace);font-weight:600">hit</text><text x="376" y="209" style="fill:var(--pad)">new</text></g>
<rect x="480" y="150" width="180" height="66" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<text x="570" y="170" text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600">Prefetch walk ends</text>
<text x="570" y="188" text-anchor="middle" style="fill:var(--muted);font-size:10px;font-family:var(--mono)">VPN 0x555555561</text>
<text x="570" y="205" text-anchor="middle" style="fill:var(--muted);font-size:10px">fills the buffer</text>
<path d="M170,126 H195" style="stroke:var(--muted);stroke-width:1.5;fill:none"/>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrPfb)"><path d="M195,126 V66 H228"/><path d="M195,126 V161 H238"/><path d="M480,183 H455 V205 H422"/></g>
<path d="M412,150 V98" style="stroke:var(--trace);stroke-width:1.5;fill:none" marker-end="url(#arrPfb)"/>
<text x="404" y="116" text-anchor="end" style="fill:var(--trace);font-size:10px;font-weight:600">moves into the L2 TLB</text>
<path d="M570,150 V66 H432" style="stroke:var(--muted);stroke-width:1.5;fill:none;stroke-dasharray:4 3" marker-end="url(#arrPfb)"/>
<text x="444" y="58" style="fill:var(--muted);font-size:10px">simpler design: fill the TLB directly</text>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="252">A buffer hit costs about as much as an L2 TLB hit, with no walk, and the entry then lives in the TLB.</text><text x="20" y="272">A wrong guess ages out of the buffer and never evicts an L2 TLB entry.</text><text x="20" y="292">The dashed path skips the buffer. It is simpler, but every useless prefetch takes an L2 TLB slot.</text></g>
</svg></div></li>
<li><strong>The page-walk caches:</strong> filled with the upper-level entries the walk read, like any walk. A prefetch target is usually close to the demand page, so the PWC already holds its upper levels, and the prefetch walk is a single read.</li>
<li><strong>The data caches:</strong> each page-table line the walk reads is filled into the caches like any walker read. Some designs stop there and prefetch only page-table lines. ASAP (Margaritov et al.) has the OS place each level's tables contiguously, so the address of a lower-level entry can be computed straight from the VA, and prefetches those lines into the cache while the upper levels are still being read. The dependent chain then overlaps instead of running back to back.
<div class="tbl"><svg viewBox="0 0 680 318" role="img" aria-label="Timeline of one page walk for virtual address 0x0000555555559ABC, with and without ASAP. Assume the page-walk caches hit through the PDPT in cycles 0 to 2, both remaining page-table reads miss to DRAM at 250 cycles each, and an L1 hit takes 5 cycles. Baseline: the read of page-directory entry 170 runs from cycle 2 to 252, and only then is the page-table address known, so the read of page-table entry 345 runs from 252 to 502, and the walk ends at cycle 502. With ASAP, the OS keeps the region's page tables contiguous, so at cycle 2 the address of page-table entry 345 is computed from the virtual address and its line is prefetched into the L1, from cycle 2 to 252, alongside the page-directory read. When the page-directory entry returns at cycle 252, the walker's page-table read hits in the L1 and returns at 257, so the walk ends at cycle 257, 245 cycles sooner." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">One walk for VA 0x0000555555559ABC, with and without ASAP (cycles)</text>
<g style="fill:var(--ink);font-size:11px;font-weight:600"><text x="20" y="52">Baseline</text><text x="20" y="112">ASAP</text></g>
<g style="fill:var(--muted);font-size:10px"><text x="20" y="66">reads in series</text><text x="20" y="126">walker</text><text x="20" y="150">prefetch</text></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1"><rect x="130" y="44" width="2" height="22"/><rect x="130" y="104" width="2" height="22"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="132" y="44" width="250" height="22"/><rect x="382" y="44" width="250" height="22"/><rect x="132" y="104" width="250" height="22"/></g>
<rect x="382" y="104" width="5" height="22" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="132" y="134" width="250" height="22" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:10px" text-anchor="middle"><text x="257" y="59">PD entry 170, DRAM</text><text x="507" y="59">PT entry 345, DRAM</text><text x="257" y="119">PD entry 170, DRAM</text><text x="257" y="149">PT entry 345 line into L1, DRAM</text></g>
<text x="394" y="119" style="fill:var(--trace);font-size:10px">PT entry 345, L1 hit</text>
<g style="stroke:var(--muted);stroke-width:1;stroke-dasharray:3 3"><path d="M632,36 V74"/><path d="M387,96 V164"/></g>
<g style="font-size:10px;font-weight:600"><text x="628" y="86" text-anchor="end" style="fill:var(--ink)">done at 502</text><text x="392" y="150" style="fill:var(--trace)">done at 257, 245 cycles sooner</text></g>
<path d="M130,186 H650" style="stroke:var(--rule);stroke-width:1"/>
<g style="stroke:var(--rule);stroke-width:1"><path d="M130,182 V190"/><path d="M230,182 V190"/><path d="M330,182 V190"/><path d="M430,182 V190"/><path d="M530,182 V190"/><path d="M630,182 V190"/></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="130" y="202">0</text><text x="230" y="202">100</text><text x="330" y="202">200</text><text x="430" y="202">300</text><text x="530" y="202">400</text><text x="630" y="202">500</text></g>
<rect x="20" y="216" width="640" height="44" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px"><text x="32" y="234">ASAP: the OS keeps a region's page tables contiguous, so the PT entry address needs no PD read:</text><text x="32" y="251" style="font-family:var(--mono)">PT entry = region's PT base + ((VA &minus; region start) &gt;&gt; 12) &times; 8</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="282">Assumed: the page-walk caches hit through the PDPT in cycles 0 to 2, both remaining reads miss to DRAM</text><text x="20" y="300">at 250 cycles, and an L1 hit is 5 cycles. The walker still reads the PD entry, since it checks the permissions.</text></g>
</svg></div></li>
</ul>
<p>The prefetcher doesn't own walkers. It shares them with demand misses, at lower priority:</p>
<ol>
<li><strong>Trigger.</strong> A demand L2 TLB miss for page P takes a walker as usual. At the same time, the prefetcher predicts P + 1, or P + d for a distance d it has learned, and puts the prediction in a small prefetch queue, after filtering out pages already in the TLB, in the prefetch buffer, or being walked.</li>
<li><strong>Piggyback on the current walk.</strong> When the demand walk's last read returns, its 64-byte line also holds the page-table entries of 7 neighboring pages (step 3 of <a href="#/walk-steps/walk">What a Page Walk Does</a>). A "free" prefetcher copies the useful neighbors into the prefetch buffer with no extra memory access. Vavouliotis et al.'s SBFP samples which neighbor distances have been useful and keeps only those. A prediction of P + 1 that falls in the same line is served this way and never needs a walker.
<div class="tbl"><svg viewBox="0 0 680 318" role="img" aria-label="Piggybacking on the demand walk for virtual address 0x0000555555559ABC. The walk's last read is page-table entry 345 at 0x58E22AC8, and the L1 returns the whole 64-byte line at 0x58E22AC0, which holds page-table entries 344 to 351 in slots 0 to 7. Slot 1, entry 345, is the demand page 0x555555559 at distance 0 and fills the L2 TLB and L1 DTLB. Slot 0, distance minus 1, and slots 2 and 3, distances plus 1 and plus 2, are distances SBFP has found useful, so they are copied into the prefetch buffer. Slots 4 to 6, distances plus 3 to plus 5, go only to SBFP's sampler. Slot 7, distance plus 6, is not present and is dropped. None of this needs a walker or an extra memory access." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">The demand walk's last read, for VA 0x0000555555559ABC</text>
<rect x="20" y="30" width="640" height="44" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px"><text x="32" y="48">Last read: PT entry 345 at <tspan style="font-family:var(--mono)">0x58E22AC8</tspan>, the read left after the page-walk cache hit.</text><text x="32" y="65">The L1 returns the whole 64-byte line at <tspan style="font-family:var(--mono)">0x58E22AC0</tspan>: PT entries 344 to 351, one per slot.</text></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="20" y="90" width="80" height="80"/><rect x="180" y="90" width="80" height="80"/><rect x="260" y="90" width="80" height="80"/></g>
<rect x="100" y="90" width="80" height="80" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="340" y="90" width="80" height="80"/><rect x="420" y="90" width="80" height="80"/><rect x="500" y="90" width="80" height="80"/></g>
<rect x="580" y="90" width="80" height="80" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5;stroke-dasharray:4 3"/>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="60" y="105">slot 0</text><text x="140" y="105">slot 1</text><text x="220" y="105">slot 2</text><text x="300" y="105">slot 3</text><text x="380" y="105">slot 4</text><text x="460" y="105">slot 5</text><text x="540" y="105">slot 6</text><text x="620" y="105">slot 7</text></g>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="60" y="122">PTE 344</text><text x="140" y="122">PTE 345</text><text x="220" y="122">PTE 346</text><text x="300" y="122">PTE 347</text><text x="380" y="122">PTE 348</text><text x="460" y="122">PTE 349</text><text x="540" y="122">PTE 350</text><text x="620" y="122">PTE 351</text></g>
<g style="fill:var(--muted);font-size:9px;font-family:var(--mono)" text-anchor="middle"><text x="60" y="139">0x555555558</text><text x="140" y="139">0x555555559</text><text x="220" y="139">0x55555555A</text><text x="300" y="139">0x55555555B</text><text x="380" y="139">0x55555555C</text><text x="460" y="139">0x55555555D</text><text x="540" y="139">0x55555555E</text><text x="620" y="139">0x55555555F</text></g>
<g style="fill:var(--ink);font-size:11px;font-family:var(--mono)" text-anchor="middle"><text x="60" y="160">d = &minus;1</text><text x="140" y="160">d = 0</text><text x="220" y="160">d = +1</text><text x="300" y="160">d = +2</text><text x="380" y="160">d = +3</text><text x="460" y="160">d = +4</text><text x="540" y="160">d = +5</text><text x="620" y="160">P = 0</text></g>
<g style="font-size:10px" text-anchor="middle"><text x="60" y="188" style="fill:var(--trace)">buffer</text><text x="140" y="188" style="fill:var(--pad)">demand</text><text x="220" y="188" style="fill:var(--trace)">buffer</text><text x="300" y="188" style="fill:var(--trace)">buffer</text><text x="380" y="188" style="fill:var(--muted)">sampler</text><text x="460" y="188" style="fill:var(--muted)">sampler</text><text x="540" y="188" style="fill:var(--muted)">sampler</text><text x="620" y="188" style="fill:var(--muted)">dropped</text></g>
<rect x="20" y="206" width="200" height="50" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<rect x="240" y="206" width="200" height="50" rx="3" style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"/>
<rect x="460" y="206" width="200" height="50" rx="3" style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"/>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="120" y="226">L2 TLB and L1 DTLB</text><text x="340" y="226">Prefetch buffer</text><text x="560" y="226">SBFP sampler</text></g>
<g style="fill:var(--muted);font-size:10px" text-anchor="middle"><text x="120" y="244">slot 1, the demand page</text><text x="340" y="244">slots 0, 2, 3: useful distances</text><text x="560" y="244">slots 4 to 6, kept to learn</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="282">P + 1 sits in slot 2, so it reaches the buffer with no walker and no extra memory access.</text><text x="20" y="302">SBFP keeps a counter per distance, &minus;7 to +7. A demand miss that hits the sampler raises its distance's counter.</text></g>
</svg></div></li>
<li><strong>Walk only when a walker is idle.</strong> A queued prefetch that the line didn't cover starts a walk only when a walker is free. If demand misses arrive while walkers are busy with prefetches, the design either aborts a prefetch walk or lets it finish, trading wasted work against delaying the demand miss. With 2 walkers, prefetches run mostly between bursts of misses. With 6, they also get a share during a burst.
<div class="tbl"><svg viewBox="0 0 680 382" role="img" aria-label="Walker timelines for a burst of demand misses, with 2 walkers and with 6. Assume each walk is one 60-cycle read after a page-walk cache hit, demand misses D0 to D3 arrive at cycles 0, 10, 20, and 30, each queues one prefetch walk, P0 to P3, and demand miss D4 arrives at cycle 200. A free walker always takes a waiting demand miss before a queued prefetch. With 2 walkers, D0 and D1 take both walkers, D2 and D3 wait 40 cycles each and run from 60 to 120 and 70 to 130, the prefetches run from 120 to 250, and D4 finds both walkers prefetching, so it waits 40 cycles if the prefetch walks finish, and runs from 240 to 300. With 6 walkers, D0 to D3 each get a walker at once, P0 and P1 start at cycles 2 and 12 on walkers 4 and 5, P2 and P3 take walkers 0 and 1 when they free at 60 and 70, all prefetches finish by cycle 130, and D4 starts at once at cycle 200." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">Demand and prefetch walks sharing the walkers (cycles)</text>
<path d="M410,44 V280" style="stroke:var(--muted);stroke-width:1;stroke-dasharray:3 3"/>
<text x="414" y="40" style="fill:var(--muted);font-size:10px">D4 arrives</text>
<text x="20" y="40" style="fill:var(--ink);font-size:11px;font-weight:600">2 walkers</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)"><text x="20" y="63">W0</text><text x="20" y="85">W1</text><text x="20" y="102" style="font-family:var(--sans)">waiting</text></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="110" y="50" width="90" height="18"/><rect x="200" y="50" width="90" height="18"/><rect x="470" y="50" width="90" height="18"/><rect x="125" y="72" width="90" height="18"/><rect x="215" y="72" width="90" height="18"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="290" y="50" width="90" height="18"/><rect x="380" y="50" width="90" height="18"/><rect x="305" y="72" width="90" height="18"/><rect x="395" y="72" width="90" height="18"/></g>
<g style="fill:none;stroke:var(--muted);stroke-width:1;stroke-dasharray:3 2"><rect x="140" y="94" width="60" height="6"/><rect x="155" y="103" width="60" height="6"/><rect x="410" y="94" width="60" height="6"/></g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="155" y="63">D0</text><text x="245" y="63">D2</text><text x="335" y="63">P0</text><text x="425" y="63">P2</text><text x="515" y="63">D4</text><text x="170" y="85">D1</text><text x="260" y="85">D3</text><text x="350" y="85">P1</text><text x="440" y="85">P3</text></g>
<g style="fill:var(--muted);font-size:10px"><text x="222" y="106">D2 and D3 wait 40 cycles</text><text x="478" y="102">D4 waits 40 cycles</text></g>
<text x="20" y="136" style="fill:var(--ink);font-size:11px;font-weight:600">6 walkers</text>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)"><text x="20" y="159">W0</text><text x="20" y="181">W1</text><text x="20" y="203">W2</text><text x="20" y="225">W3</text><text x="20" y="247">W4</text><text x="20" y="269">W5</text></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="110" y="146" width="90" height="18"/><rect x="410" y="146" width="90" height="18"/><rect x="125" y="168" width="90" height="18"/><rect x="140" y="190" width="90" height="18"/><rect x="155" y="212" width="90" height="18"/></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="200" y="146" width="90" height="18"/><rect x="215" y="168" width="90" height="18"/><rect x="113" y="234" width="90" height="18"/><rect x="128" y="256" width="90" height="18"/></g>
<g style="fill:var(--ink);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="155" y="159">D0</text><text x="245" y="159">P2</text><text x="455" y="159">D4</text><text x="170" y="181">D1</text><text x="260" y="181">P3</text><text x="185" y="203">D2</text><text x="200" y="225">D3</text><text x="158" y="247">P0</text><text x="173" y="269">P1</text></g>
<g style="fill:var(--muted);font-size:10px"><text x="508" y="159">D4 starts at once</text><text x="240" y="203">all prefetches done by cycle 130</text></g>
<path d="M110,290 H650" style="stroke:var(--rule);stroke-width:1"/>
<g style="stroke:var(--rule);stroke-width:1"><path d="M110,286 V294"/><path d="M185,286 V294"/><path d="M260,286 V294"/><path d="M335,286 V294"/><path d="M410,286 V294"/><path d="M485,286 V294"/><path d="M560,286 V294"/><path d="M635,286 V294"/></g>
<g style="fill:var(--muted);font-size:10px;font-family:var(--mono)" text-anchor="middle"><text x="110" y="306">0</text><text x="185" y="306">50</text><text x="260" y="306">100</text><text x="335" y="306">150</text><text x="410" y="306">200</text><text x="485" y="306">250</text><text x="560" y="306">300</text><text x="635" y="306">350</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="330">D is a demand walk, P a prefetch walk. Each is one 60-cycle read, and a free walker takes a waiting D first.</text><text x="20" y="348">2 walkers: the burst fills both, prefetches wait until cycle 120, and D4 finds both walkers prefetching.</text><text x="20" y="366">Letting them finish delays D4 by 40 cycles. Aborting P2 starts D4 at 200 and throws away 20 cycles of walk.</text></g>
</svg></div></li>
<li><strong>Never fault.</strong> A prefetch walk that reaches a not-present entry or a forbidden access is simply dropped. There is no load to mark as faulting, so the OS never sees it. It never sets a dirty bit, though x86 allows any speculative walk, prefetches included, to set accessed bits.</li>
</ol>
<p>The risk is the same as for data prefetching. Useless prefetch walks take walker time and cache bandwidth away from demand misses, which is why Vavouliotis et al.'s ATP turns TLB prefetching off in program phases where it isn't helping.</p>

<h3 id="sec-virt">Walks Under Virtualization</h3>
<p>Inside a virtual machine, every guest-physical address the walk produces has to be translated again through the host's table, so one TLB miss can cost up to 24 memory references instead of 4. <a href="#/virtualization/nested-walks">Two-Dimensional Page Walks</a> counts them and covers the guest page-walk caches, nested TLBs, and huge pages that bring the number back down.</p>

<h3 id="sec-power-performance-area">Power, Performance, Area</h3>
<p>Each structure on this page buys back part of the translation cost at a price:</p>
<div class="tbl"><table>
<tr><th>Structure</th><th>Typical size</th><th>Cost</th><th>What it buys</th><th>Where it stops paying</th></tr>
<tr><td>Page-walk caches</td><td>A few to a few dozen entries per level</td><td>Under 3 Kbit, a few CAM searches per walk, and flushes the OS must not forget</td><td>Skipping 2 or 3 of the 4 reads of a walk</td><td>The leaf read, which it never skips</td></tr>
<tr><td>Page walkers</td><td>2&ndash;6</td><td>A state machine and a few registers each, plus their reads' share of L1 load ports and fill buffers</td><td>Several misses resolved at once (translation MLP)</td><td>One serial page-table read per walk, which more walkers can't shorten</td></tr>
<tr><td>TLB prefetching</td><td>A queue and a prefetch buffer of a few dozen entries</td><td>Walker time and cache bandwidth spent on wrong guesses</td><td>Walks finished before the demand miss arrives</td><td>Irregular access, where the guesses are wrong</td></tr>
</table></div>
<p>All three make each walk cheaper or hide it, but none makes walks rarer. Only reach, from more TLB entries or larger pages, does that (see <a href="#/tlb/power-performance-area">the TLB trade-offs</a>). Hardware walkers themselves won over software-managed TLBs on the same grounds: they cost little area and let walks overlap with the program.</p>

<h3 id="sec-model">Modeling Translation</h3>
<ul>
<li><strong>Walks as real loads:</strong> send each walk's reads through the cache hierarchy instead of charging a fixed latency. Walk cost depends on whether page-table lines are cached, and that depends on the workload's footprint.</li>
<li><strong>Page-walk caches:</strong> model one per level with realistic sizes (a few to a few dozen entries), VA-tagged so a hit skips levels. Leaving them out makes every walk read 4 levels and overstates walk latency, and an unbounded one understates it.</li>
<li><strong>Walkers:</strong> model their number and their reads' share of L1 load ports and fill buffers, since together they set translation's MLP.</li>
<li><strong>Merging:</strong> before allocating a walker, look up (PCID, VPN) among the walks in flight, and keep a list of requests that all complete at the fill. Leaving it out makes a streaming loop look walker-bound, with dozens of walks per page crossing instead of one (see <a href="#/page-walk/coalesce">Coalescing Page Walks</a>). Reads of different walks to the same page-table line then merge in the L1 MSHRs on their own, as long as walks go through the cache model.</li>
<li><strong>Prefetch walks:</strong> give them walkers only when demand misses leave one idle, drop them instead of faulting, and count the useless ones, which cost walker time and cache bandwidth.</li>
<li><strong>Virtual machines:</strong> a workload measured in a guest needs nested walks and a nested TLB in the model. A native model of the same trace misses the host half of every walk (see <a href="#/virtualization/model">Modeling a Virtualized Workload</a>).</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Appendix B and Chapter 2 (virtual memory and TLBs) · Bhargava, Serebrin, Spadini, and Manne, "Accelerating Two-Dimensional Page Walks for Virtualized Systems," ASPLOS 2008 · Barr, Cox, and Rixner, "Translation Caching: Skip, Don't Walk (the Page Table)," ISCA 2010 · Kandiraju and Sivasubramaniam, "Going the Distance for TLB Prefetching," ISCA 2002 · Margaritov et al., "Prefetched Address Translation," MICRO 2019 · Vavouliotis et al., "Exploiting Page Table Locality for Agile TLB Prefetching," ISCA 2021 · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Volume 3, Chapter 4 (paging) · AMD, <em>Software Optimization Guide for the AMD Zen 4 Microarchitecture</em> · Intel, <em>Intel 64 and IA-32 Architectures Optimization Reference Manual</em></p>`,
  practice: {
    guided: [
      {
        q: `<p>On x86-64 with 4-level paging and 4 KB pages, a load misses both TLBs for virtual address 0x00007FFE8C3D2A10. CR3 holds PML4 frame 0x7A1C. The PML4 entry points to a PDPT at frame 0x1F3C2, the PDPT entry to a page directory at frame 0x2A8E1, the page-directory entry to a page table at frame 0x3B07D, and the page-table entry maps data frame 0x5C4E2. An L1 hit takes 4 cycles, an L2 hit 13, a DRAM access 280, and a page-walk cache probe 1.</p><ol><li>Find the four indices, the physical address of each entry the walk reads, and the load's physical address.</li><li>The PML4 and PDPT entries hit in L1, the page-directory entry hits in L2, and the page-table entry comes from DRAM. How long does the walk take without a page-walk cache, and with one that hits at the page-directory level?</li><li>Right after this walk, a load to 0x00007FFE8C3D3008 misses both TLBs. The page-walk cache hits at the page-directory level again, and the page-table line from part 2 is still in L1. How long does its walk take, and why?</li></ol>`,
        a: `<ol><li><strong>Indices.</strong> Shift right by 39, 30, 21, and 12 and keep 9 bits: PML4 <strong>255</strong>, PDPT <strong>506</strong>, PD <strong>97</strong>, PT <strong>466</strong>, and the offset is <strong>0xA10</strong>. Each entry is at frame × 4,096 + index × 8:<ul><li>PML4: 0x7A1C000 + 0x7F8 = <strong>0x7A1C7F8</strong></li><li>PDPT: 0x1F3C2000 + 0xFD0 = <strong>0x1F3C2FD0</strong></li><li>PD: 0x2A8E1000 + 0x308 = <strong>0x2A8E1308</strong></li><li>PT: 0x3B07D000 + 0xE90 = <strong>0x3B07DE90</strong></li></ul>The load's physical address is 0x5C4E2000 + 0xA10 = <strong>0x5C4E2A10</strong>.</li><li><strong>Without a page-walk cache</strong>, the four reads depend on each other: 4 + 4 + 13 + 280 = <strong>301 cycles</strong>. <strong>With a page-directory hit</strong>, only the page-table read is left: 1 + 280 = <strong>281 cycles</strong>. The cache saves just 20 cycles here, because the upper entries were already hot and the DRAM read it can't skip dominates.</li><li>0x00007FFE8C3D3008 has the same three upper indices and PT index <strong>467</strong>. Its entry is at 0x3B07D000 + 467 × 8 = 0x3B07DE98, in the same 64-byte line as entry 466 (the line at 0x3B07DE80 holds entries 464&ndash;471). The page-walk cache supplies the page table's frame, and the read hits in L1: 1 + 4 = <strong>5 cycles</strong>. The DRAM read in part 2 brought in the translations of 8 neighboring pages at once, so a walk for a nearby page is nearly free.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>An 8-row image filter runs on a Zen 5 core. The image is 4,096 pixels of 4 bytes wide, so each row is 16 KB, and every row starts at a page boundary. Each iteration loads one 64-byte line from each of rows 0&ndash;7, in row order, and then moves 64 bytes to the right. So all 8 rows reach a new 4 KB page in the same iteration. Assume:</p><ul><li>The core issues 2 of these 512-bit loads per cycle, so an iteration takes 4 cycles. Cycle 0 is the cycle in which row 0's first load to its new page issues, together with row 1's.</li><li>The core has 6 page walkers, all idle at cycle 0. Every walk takes 25 cycles: the page-directory cache hits, and the page-table entry comes from L2. A walk that starts in cycle t fills the TLBs in cycle t + 25, and loads issued from then on hit.</li><li>A load's L2 TLB miss reaches the walkers in the cycle it issues. Misses that find no free walker wait in a queue, in issue order, and the queue is long enough. When a walker frees up, it goes to the oldest queued miss whose page isn't in the TLB yet, and queued misses whose page has been filled replay and hit.</li><li>The 202-entry load queue and the ROB never fill, and there is no TLB prefetching.</li></ul><ol><li>With walk merging, how many walks start, and in which cycle does each row's translation arrive?</li><li>Without merging, so that every miss to a page with no fill yet can take a free walker, answer the same question. Does merging make the page crossing finish sooner? What does it save?</li><li>With merging, what is the largest number of loads waiting for a translation at once? How many bits do wait tags (a valid bit and a walker ID) take across the whole load queue?</li></ol>`,
        a: `<ol><li><strong>With merging: 8 walks.</strong> Rows 0 and 1 miss in cycle 0, rows 2 and 3 in cycle 1, and rows 4 and 5 in cycle 2, and they take walkers 0&ndash;5, which fill in cycles 25, 26, and 27. Rows 6 and 7 miss in cycle 3, find all 6 walkers busy, and queue. Their later misses (cycles 7, 11, &hellip;) queue behind them and merge once the first ones have walkers. Walkers 0 and 1 free up in cycle 25 and take rows 6 and 7, which fill in cycle <strong>50</strong>. Fills: rows 0&ndash;1 in cycle 25, rows 2&ndash;3 in 26, rows 4&ndash;5 in 27, rows 6&ndash;7 in 50.</li><li><strong>Without merging: 12 walks.</strong> The first 6 walks and the cycle-25 hand-off to rows 6 and 7 are the same. In cycle 26, walkers 2 and 3 free up. The queued misses of rows 0&ndash;3 now hit, but the cycle-6 misses of rows 4 and 5 find no fill yet (it comes in cycle 27), so they take walkers 2 and 3 for duplicate walks. In cycle 27, walkers 4 and 5 go to the cycle-7 misses of rows 6 and 7, whose walks are still in flight. Every page is filled in the same cycle as with merging, so the crossing ends in cycle <strong>50 either way</strong>: the walker count, not merging, sets the pace, because 8 pages need 2 rounds on 6 walkers. Merging saves 4 duplicate walks, 4 &times; 25 = 100 walker-cycles plus their L2 reads. More importantly, without merging all 6 walkers are busy from cycle 27 to cycle 50, so any other TLB miss in that window (a store stream, a lookup table, the next instruction page) waits until cycle 50. With merging, walkers 2&ndash;5 are free from cycle 27.</li><li><strong>Waiting loads.</strong> Each row issues a load every 4 cycles, so row r has loads in cycles &lfloor;r / 2&rfloor; + 4k. The peak is in cycle 24, just before the first fill: rows 0&ndash;1 have 7 each (cycles 0&ndash;24), and rows 2&ndash;3, 4&ndash;5, and 6&ndash;7 have 6 each, so 14 + 12 + 12 + 12 = <strong>50</strong> loads. In cycle 25, rows 0 and 1 wake and the count drops to 38. Rows 6 and 7 later reach 12 waiting loads each (cycles 3&ndash;47). With 6 walkers, an ID is 3 bits, so a tag is 4 bits and the load queue needs 202 &times; 4 = <strong>808 bits</strong>. A per-walker target list would have to hold 7 waiters to avoid rejections on rows 0&ndash;5, and 12 on rows 6&ndash;7.</li></ol>`
      }
    ]
  }
},

{
  id: "tlb-miss",
  region: "vm",
  title: "Anatomy of a TLB Miss",
  sections: [
    { id: "example", label: "The Example" },
    { id: "start", label: "From the Load to the Walker" },
    { id: "l1", label: "The Walker's Read in the L1 Data Cache" },
    { id: "uncore", label: "Through the L2, the Directory, and DRAM" },
    { id: "fill", label: "Checking the Entry and Filling the TLBs" },
    { id: "replay", label: "The Load Replays" },
    { id: "meanwhile", label: "What the Core Does Meanwhile" },
    { id: "variations", label: "When It Goes Differently" },
    { id: "counters", label: "Seeing It in Counters" },
    { id: "model", label: "What It Means for a Model" }
  ],
  body: String.raw`
<p>The earlier pages describe the parts: the <a href="#/walk-steps">walk</a>, the <a href="#/tlb">TLBs</a>, and the <a href="#/page-walk">page-walk caches and walkers</a>. This page puts them together. It follows one load that misses in both TLBs, on one real core, until its data arrives, with the page-table entry it needs all the way out in DRAM. A page-table entry (PTE) is 8 bytes of ordinary memory, so fetching it is a full cache miss of its own, with its own fill buffer, directory lookup, and DRAM access.</p>

<h3 id="sec-example">The Example</h3>
<p>The core is Intel's Skylake-SP, a server core with a mesh interconnect. The address and the table frames are the ones from <a href="#/walk-steps/walk">What a Page Walk Does</a> and <a href="#/page-walk/pwc">Page-Walk Caches</a>:</p>
<ul>
<li><strong>The load</strong> sits in load-buffer entry 37 and reads virtual address 0x0000555555559ABC, so its virtual page number is 0x555555559.</li>
<li><strong>The page-walk caches</strong> hold the page-directory entry, so the only read left is the leaf: page-table entry 345, at physical address 0x58E22AC8.</li>
<li><strong>The PTE's line,</strong> 0x58E22AC0, is in no cache on the chip. It is in the DRAM of the core's own socket.</li>
<li><strong>The PTE</strong> is present, allows the access, has its accessed bit set already, and maps frame 0x1A2B3. The load's physical address is therefore 0x1A2B3ABC, and its data is in DRAM too.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 330" role="img" aria-label="The path of one TLB miss, in 12 numbered steps. Top row, left to right: load-buffer entry 37, the L1 DTLB, the L2 TLB, and the page walker with its page-walk caches. The load probes the L1 DTLB in step 1 and misses, then the L2 TLB in step 2 and misses, and takes a walker in step 3. In step 4 the walker sends a read of the page-table entry down to the L1 data cache. Bottom row, right to left: the L1 data cache misses in step 5, the L2 cache misses in step 6, and the home CHA, with its LLC slice and snoop filter, misses in step 7, so the memory controller reads DRAM. In step 8 the line returns and fills the L2 and the L1 data cache but not the LLC. In step 9 the entry returns to the walker, which checks it. In step 10 the walker fills the L2 TLB and the L1 DTLB, and in step 11 it wakes load 37, which replays in step 12." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrMissA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--trace)"/></marker><marker id="arrMissB" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--pad)"/></marker></defs>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="20" y="62" width="126" height="54" rx="3"/><rect x="191" y="62" width="126" height="54" rx="3"/><rect x="362" y="62" width="126" height="54" rx="3"/><rect x="534" y="62" width="126" height="54" rx="3"/><rect x="20" y="186" width="126" height="54" rx="3"/><rect x="191" y="186" width="126" height="54" rx="3"/><rect x="362" y="186" width="126" height="54" rx="3"/><rect x="534" y="186" width="126" height="54" rx="3"/></g>
<g style="fill:var(--ink);font-size:12px;font-weight:600" text-anchor="middle"><text x="83" y="85">Load buffer</text><text x="254" y="85">L1 DTLB</text><text x="425" y="85">L2 TLB</text><text x="597" y="85">Page walker</text><text x="83" y="209">Memory controller</text><text x="254" y="209">Home CHA</text><text x="425" y="209">L2 cache</text><text x="597" y="209">L1 data cache</text></g>
<g style="fill:var(--muted);font-size:10.5px" text-anchor="middle"><text x="83" y="102">entry 37 waits</text><text x="254" y="102">64 entries</text><text x="425" y="102">1,536 entries</text><text x="597" y="102">and page-walk caches</text><text x="83" y="226">and DRAM</text><text x="254" y="226">LLC and snoop filter</text><text x="425" y="226">1 MB</text><text x="597" y="226">32 KB, fill buffers</text></g>
<g style="stroke:var(--trace);stroke-width:1.5;fill:none" marker-end="url(#arrMissA)"><path d="M146,89 H189"/><path d="M317,89 H360"/><path d="M488,89 H532"/><path d="M570,116 V184"/><path d="M534,213 H490"/><path d="M362,213 H319"/><path d="M191,213 H148"/></g>
<g style="fill:var(--trace);font-size:12px;font-weight:600" text-anchor="middle"><text x="167" y="82">1</text><text x="338" y="82">2</text><text x="510" y="82">3</text><text x="560" y="154">4</text><text x="512" y="206">5</text><text x="341" y="206">6</text><text x="170" y="206">7</text></g>
<g style="stroke:var(--pad);stroke-width:1.5;fill:none"><path d="M83,240 V268 H597 V242" marker-end="url(#arrMissB)"/><path d="M425,268 V242" marker-end="url(#arrMissB)"/><path d="M625,186 V118" marker-end="url(#arrMissB)"/><path d="M597,62 V36 H83 V60" marker-end="url(#arrMissB)"/><path d="M425,36 V60" marker-end="url(#arrMissB)"/><path d="M254,36 V60" marker-end="url(#arrMissB)"/></g>
<g style="fill:var(--pad);font-size:12px;font-weight:600" text-anchor="middle"><text x="254" y="262">8</text><text x="637" y="154">9</text><text x="340" y="30">10</text><text x="168" y="30">11</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="290">Steps 1 to 7: the miss moves outward. Steps 8 to 11: the line, the entry, and the translation come back.</text><text x="20" y="306">The line of step 8 fills the L2 and the L1 data cache, but not the LLC.</text><text x="20" y="322">Step 12, not drawn: load 37 probes the L1 DTLB again, hits, and starts its own data access.</text></g>
</svg></div>
<p>The table gives the time of each step. The end-to-end latencies are rounded from measurements: about 9 extra cycles for an L1 DTLB miss, 14 for an L2 hit, about 70 for an LLC hit, and about 90 ns for DRAM, which is 270 cycles at the 3 GHz assumed here. Intel doesn't publish the split inside the walker, so the 2 cycles for the page-walk cache probe and the 2 for checking and filling are assumptions.</p>
<div class="tbl"><table>
<tr><th>Cycle</th><th>What happens</th><th>Steps</th></tr>
<tr><td>0</td><td>The load issues. The L1 DTLB misses.</td><td>1</td></tr>
<tr><td>9</td><td>The L2 TLB has missed. A walker starts.</td><td>2 and 3</td></tr>
<tr><td>11</td><td>The page-walk caches have hit. The PTE read goes to the L1 data cache.</td><td>3 and 4</td></tr>
<tr><td>16</td><td>The L1 data cache has missed. The read holds a fill buffer and goes to the L2.</td><td>5</td></tr>
<tr><td>25</td><td>The L2 has missed. The request leaves the core for the mesh.</td><td>6</td></tr>
<tr><td>281</td><td>The line is back from DRAM, 270 cycles after the read issued, and the walker has the PTE.</td><td>7 to 9</td></tr>
<tr><td>283</td><td>The TLBs are filled, and the load replays.</td><td>10 to 12</td></tr>
<tr><td>553</td><td>The load's own data arrives from DRAM, 270 cycles later.</td><td>12</td></tr>
</table></div>
<p>With a TLB hit, the load would have taken 270 cycles. The miss doubled that, because the two DRAM reads can't overlap: until the PTE is back, the core doesn't know which line to ask for.</p>

<h3 id="sec-start">From the Load to the Walker</h3>
<p><strong>Step 1: the L1 DTLB misses.</strong> The load's address-generation unit computes the virtual address on a load port. In parallel, the L1 DTLB is probed with the virtual page number, and the L1 data cache reads the set picked by the page-offset bits (see <a href="#/tlb/interaction-caches">Interaction with Caches</a>). The DTLB has no entry with this page number and PCID, so there is no frame number to compare with the cache tags, and the cache read is thrown away.</p>
<p><strong>Step 2: the L2 TLB misses.</strong> The same page number goes to the L2 TLB, which holds 4 KB and 2 MB translations for both data and instructions. A hit here would refill the L1 DTLB and cost the load about 9 cycles.</p>
<p><strong>Step 3: a walker takes the miss.</strong> The TLB miss logic starts the walk, not an instruction and not the OS. It does the following:</p>
<ol>
<li><strong>Check for a walk already in flight</strong> to the same page. If there is one, this load waits on it instead (see <a href="#/page-walk/coalesce">Coalescing Page Walks</a>).</li>
<li><strong>Allocate a free walker.</strong> Skylake has two. If both are busy, the miss waits for one (the walkers are a pooled multi-server queue, and <a href="#/math-mmc/erlangc">Erlang C: Who Waits, How Long, and the Tail</a> gives how often a miss waits). The walker records the page number, the PCID, the access type, and who is waiting.</li>
<li><strong>Put the load to sleep.</strong> Load-buffer entry 37 is marked as waiting on this walker, and the load gives up its port. It keeps its load-buffer and ROB entries, but it doesn't retry every cycle.</li>
<li><strong>Probe the page-walk caches</strong> with the upper bits of the virtual address. The page-directory cache hits and gives the page table's frame, 0x58E22, along with the permissions combined over the levels it skips. If every page-walk cache missed, the walker would start from its own copy of CR3, which hardware updates whenever the OS writes the register.</li>
<li><strong>Compute the PTE's address:</strong> 0x58E22000 + 345 &times; 8 = 0x58E22AC8. This is a <em>physical</em> address, so the read that follows needs no translation. Otherwise walking the table would need a walk.</li>
</ol>

<h3 id="sec-l1">The Walker's Read in the L1 Data Cache</h3>
<p><strong>Step 4: the read issues, through a load port.</strong> In the designs Intel has patented, the walker has no private port into the cache. It shares the ones that program loads use:</p>
<ul>
<li>The original page miss handler patent calls the walker's reads <strong>stuffed loads</strong>. The walker inserts them into the memory pipeline itself, after winning arbitration for it. They have no destination register, and the scheduler and the ROB never see them. The DTLB lets them pass, since their address is already physical.</li>
<li>A 2020 patent for a pipelined page miss handler says that each walk's request to the data cache arbitrates for the load ports.</li>
</ul>
<p>So a walk's read takes a slot that a program load could have used. On Skylake, that is one slot on load port 2 or 3 for each level the walk reads. One slot is nothing next to a DRAM access, but a program that walks constantly also feels it in load bandwidth. A patent shows what a vendor designed, not always what it shipped, so for the shipped parts the evidence is Intel's counters, which count walker reads by the level that served them, starting with "L1+FB", the L1 data cache or a fill buffer.</p>
<p>This is a design choice. A walker can also have its own path into the L2, which saves L1 ports and keeps page-table lines from pushing data out of the L1, but makes every read of a walk an L2 access. AMD's optimization guide for Zen 3 describes its six walkers without saying which cache they read first.</p>
<p><strong>Step 5: the L1 data cache misses.</strong> From here the PTE read is handled like any load. Bits 11&ndash;6 of 0x58E22AC8 pick set 43, all 8 tags are compared with the physical address, and none matches. The miss allocates one of the 12 <strong>line fill buffers</strong>, the L1's MSHRs, for line 0x58E22AC0. Two things can happen at this point:</p>
<ul>
<li><strong>The line is already on its way.</strong> The other walker may be reading a neighboring PTE in the same line. Then no second request is sent, and both walkers get their entry when the line arrives. In the original patent, the cache rejects a stuffed load whose address matches an outstanding request, and the walker sends it again until it hits.</li>
<li><strong>Every fill buffer is busy.</strong> The read is retried until one frees up, and the walker waits, holding up any other miss that needs it. This is how heavy data misses slow down translation.</li>
</ul>

<h3 id="sec-uncore">Through the L2, the Directory, and DRAM</h3>
<p><strong>Step 6: the L2 misses.</strong> The fill buffer's request probes the L2, which is private to the core, 1 MB, and 16-way, so 1,024 sets. Bits 15&ndash;6 of the address pick set 171. It misses, and the request takes an entry in the queue of outstanding L2 misses (Intel's superqueue) and leaves the core as an ordinary data read. Nothing in the request matters to coherence except the address: page tables are write-back memory, kept coherent like any other data.</p>
<p><strong>Step 7: the directory misses, and memory is read.</strong> The physical address decides where the request goes next:</p>
<ol>
<li><strong>Find the home.</strong> An undocumented hash of the physical address picks one tile on the mesh. The request travels there, a few hops across the chip on average.</li>
<li><strong>Look up the line at the home.</strong> The tile's caching and home agent (CHA) checks its LLC slice and its slice of the <strong>snoop filter</strong> (see <a href="#/icx-fabrics/intel">Intel: A Mesh of CHAs</a>). The two answer different questions. The LLC says whether the shared cache has the data. The snoop filter is the on-chip directory, and it says whether some core's private L1 or L2 has the line. Both are needed because the LLC isn't inclusive: a line can be in another core's L2 and not in the LLC. Here both miss, so no core has to be snooped.</li>
<li><strong>Read DRAM.</strong> The CHA sends the read to the memory controller that owns the address. The controller queues it, opens the DRAM row if it isn't open already, and bursts out 64 bytes. The walker needs only 8 of them, but memory is read a line at a time.</li>
<li><strong>Check the other socket.</strong> On a machine with several sockets, memory also keeps a small directory state with each line, which says whether another socket may have a copy. It comes back with the data. Here it says no, so the CHA doesn't snoop the other socket.</li>
</ol>
<p><strong>Step 8: the line comes back.</strong> The data goes from the memory controller to the requesting core, and these structures change:</p>
<ul>
<li><strong>The L2 and the L1 data cache are filled.</strong> The victims are chosen by the normal replacement policy, so a PTE line can evict program data. No other core has a copy, so the line arrives in the exclusive (E) state.</li>
<li><strong>The LLC is not filled.</strong> On Skylake-SP the LLC mostly holds lines evicted from the L2s, so the PTE's line gets there only if it is later evicted from this L2. On older Xeons and most client chips of that time, the LLC was inclusive and would have been filled as well.</li>
<li><strong>The snoop filter gets an entry</strong> for the line, naming this core. If the OS on another core changes the PTE later, that write finds this entry and invalidates the line here. It doesn't touch the TLB entry made from it, which is why <a href="#/tlb-shootdowns">TLB shootdowns</a> exist.</li>
</ul>
<p>The line holds PTEs 344&ndash;351, so walks for the 7 neighboring pages will now hit in the L1 data cache.</p>

<h3 id="sec-fill">Checking the Entry and Filling the TLBs</h3>
<p><strong>Step 9: the walker checks the PTE.</strong> The fill buffer passes the data to the waiting read as the line arrives, and the 8 bytes go to the walker, not to a register. Bits 5&ndash;3 of the address are 001, so the entry is in slot 1 of the line. The walker then checks it:</p>
<ul>
<li><strong>Present:</strong> set, so the frame number is valid.</li>
<li><strong>Permissions:</strong> R/W, U/S, and NX are combined with the results from the upper levels, and the load is checked against the combination.</li>
<li><strong>Accessed:</strong> already set, so nothing has to be written.</li>
<li><strong>Memory type:</strong> the PTE's cache-control bits and the memory type range registers for frame 0x1A2B3 say whether the page is cacheable.</li>
</ul>
<p><strong>Step 10: the walker fills both TLBs.</strong> No instruction and no OS code writes a TLB on x86. The walker does it, and writes one entry with everything a later hit needs:</p>
<div class="tbl"><table>
<tr><th>Field</th><th>Value here</th><th>Where it came from</th></tr>
<tr><td>Virtual page number</td><td>0x555555559</td><td>The load's address</td></tr>
<tr><td>PCID</td><td>The running process's tag</td><td>CR3</td></tr>
<tr><td>Physical frame number</td><td>0x1A2B3</td><td>The PTE</td></tr>
<tr><td>Page size</td><td>4 KB</td><td>The level at which the walk ended</td></tr>
<tr><td>Permissions</td><td>R/W, U/S, NX</td><td>All four levels combined</td></tr>
<tr><td>Dirty and global bits</td><td>Copied</td><td>The PTE</td></tr>
<tr><td>Memory type</td><td>Write-back</td><td>The PTE and the range registers</td></tr>
</table></div>
<p>The two TLBs are filled by the same walk. Tatar et al. tested this on Skylake-SP and other cores by changing PTEs behind the TLB's back and watching which level still held the old translation. They found the following rules:</p>
<ul>
<li>A walk inserts the entry into both the L1 TLB of the access (data or instruction) and the L2 TLB.</li>
<li>A later L2 TLB hit copies the entry into the L1 TLB.</li>
<li>An entry evicted from an L1 TLB is not written to the L2 TLB, so the L2 TLB isn't a victim cache.</li>
<li>The L2 TLB isn't inclusive, so an entry can leave the L2 TLB and stay in the L1.</li>
</ul>
<p>Which of the two is written first isn't documented. It would only matter to a second access that arrives in those same few cycles. The page-walk caches are filled with the non-leaf entries that the walk read. This walk read none, so they only update their replacement state. The leaf PTE never goes there.</p>
<p>So the same 8 bytes now exist in two forms. The L1 data cache and the L2 hold the raw PTE as part of a coherent line, and the TLBs hold a decoded copy that no coherence protocol tracks.</p>

<h3 id="sec-replay">The Load Replays</h3>
<p><strong>Step 11: the load wakes.</strong> The walker signals that it is done, load-buffer entry 37 stops waiting along with any other load or store that waited on this walk, and the walker is free for the next miss.</p>
<p><strong>Step 12: the load runs again from the start.</strong> It takes a load port a second time and probes the L1 DTLB, which now hits and returns frame 0x1A2B3. The L1 data cache reads set 42 again and compares its tags with the frame number. In this example that misses as well, so the data line, 0x1A2B3A80, goes through steps 5 to 8 on its own: a fill buffer, the L2, its own home CHA (a different address, so probably a different tile), and DRAM. When it arrives, the load writes its register and wakes its dependents.</p>

<h3 id="sec-meanwhile">What the Core Does Meanwhile</h3>
<p>The walk runs in parallel with the rest of the program. Only the load that missed and the instructions that depend on its value wait. Independent loads, stores, and arithmetic keep issuing out of order, and other loads may hit in the TLB or even start walks of their own on other walkers. The core stalls only when the waiting load reaches the head of the ROB and the ROB fills up behind it, which happens when the walk misses to DRAM. An instruction-fetch miss hurts more: the front end has nothing to fetch until the ITLB gets its translation, so the core runs only on the instructions already in its buffers.</p>
<p>In the example, the load waits 553 cycles. Skylake's ROB has 224 entries, so at 4 instructions per cycle it fills after 224 / 4 = 56 cycles. For most of the miss, the core is stalled.</p>

<h3 id="sec-variations">When It Goes Differently</h3>
<p>The walk's length depends mostly on where the PTE is. With the numbers above, the read starts in cycle 11 and the check and fill take 2 cycles:</p>
<div class="tbl"><table>
<tr><th>The PTE's line is in</th><th>Read latency (cycles)</th><th>The load replays in cycle</th></tr>
<tr><td>The L1 data cache</td><td>5</td><td>18</td></tr>
<tr><td>The L2</td><td>14</td><td>27</td></tr>
<tr><td>The LLC</td><td>About 70</td><td>83</td></tr>
<tr><td>DRAM</td><td>About 270</td><td>283</td></tr>
</table></div>
<p>Other things can change along the way:</p>
<ul>
<li><strong>The PTE is modified in another core's cache.</strong> This is common just after that core's page-fault handler wrote it. In step 7 the snoop filter hits and names the owner. The CHA snoops that core, which sends the modified line, and the walker gets the new value without a DRAM read. The walker's read is coherent, so the kernel doesn't have to flush a PTE from its cache for other cores to see it.</li>
<li><strong>The accessed bit is clear.</strong> x86 doesn't allow a TLB entry to be made from a PTE whose accessed bit is 0, so the bit must be set first, with an atomic write that needs the line in a writable state. Intel doesn't document how its cores do this. Its patent, and tests by the authors of the Fallout attack, describe a slow path: the load is held until it is about to retire, and then a <strong>microcode assist</strong> repeats the walk and sets the bit. A store to a page whose dirty bit is clear is treated the same way. Kernels usually set both bits when they map a page on a fault, so this path is rare.</li>
<li><strong>The PTE isn't present, or forbids the access.</strong> Nothing is written to the TLBs, and the walk doesn't raise a page fault on the spot. It marks the load's ROB entry as faulting, and the core takes the fault only if that load reaches retirement, like any precise exception (see <a href="#/exceptions/out-order-core">Making the Exception Precise</a>). The OS fault handler then fixes the table, and the load re-executes and walks again.</li>
<li><strong>The load is squashed.</strong> A load on a mispredicted path can start a walk. If the branch resolves first, the walk is dropped or finishes and just fills the TLB. The cache lines it fetched stay either way (see <a href="#/page-walk/walk-prefetch">Translation Prefetching and Speculation</a>).</li>
<li><strong>The page-walk caches miss.</strong> Steps 4 to 9 repeat once per level, each level a separate read with its own trip through the caches.</li>
<li><strong>The core runs a virtual machine.</strong> The table frames are then guest addresses, which need walks of their own (see <a href="#/virtualization/nested-walks">Two-Dimensional Page Walks</a>).</li>
</ul>

<h3 id="sec-counters">Seeing It in Counters</h3>
<p>Skylake-SP's counters follow the same path, and two ratios say most of what you need:</p>
<div class="tbl"><table>
<tr><th>Event</th><th>What it counts</th></tr>
<tr><td><code>DTLB_LOAD_MISSES.STLB_HIT</code></td><td>Loads that missed in step 1 and hit in step 2</td></tr>
<tr><td><code>DTLB_LOAD_MISSES.MISS_CAUSES_A_WALK</code></td><td>Walks started for loads (step 3)</td></tr>
<tr><td><code>DTLB_LOAD_MISSES.WALK_COMPLETED</code></td><td>Walks for loads that ran to the end, with or without a fault</td></tr>
<tr><td><code>DTLB_LOAD_MISSES.WALK_PENDING</code></td><td>Adds 1 per cycle for each walker busy with a load</td></tr>
<tr><td><code>DTLB_LOAD_MISSES.WALK_ACTIVE</code></td><td>Cycles in which at least one walker is busy with a load</td></tr>
</table></div>
<ul>
<li><strong>Average walk length:</strong> WALK_PENDING / WALK_COMPLETED. About 15 cycles means the PTEs come from the L1 or L2, and more than 100 means that many come from DRAM.</li>
<li><strong>Walks in flight:</strong> WALK_PENDING / WALK_ACTIVE. It is between 1 and the number of walkers, and near 2 on Skylake it means that misses are queueing for a walker.</li>
</ul>
<p>Haswell and Broadwell also had <code>PAGE_WALKER_LOADS</code>, which split the walker's reads by where they hit: L1 or fill buffer, L2, L3, or memory. Skylake dropped it, so there the split has to be inferred from the average length.</p>

<h3 id="sec-model">What It Means for a Model</h3>
<ul>
<li><strong>Send the walker's reads down the real path.</strong> They take a load port, an L1 fill buffer, and an L2 miss entry, and they fill the caches. A fixed walk latency misses all of that contention, along with the hits that a cached PTE line gives to neighboring pages.</li>
<li><strong>Replay the load after the fill.</strong> It takes a second load-port slot, and its data access starts only after the walk ends. A model that overlaps the walk with the data miss makes a TLB miss to DRAM look free.</li>
<li><strong>Fill both TLB levels from the walk,</strong> and don't write L1 victims to the L2 TLB. An inclusive or victim L2 TLB has a different hit rate.</li>
<li><strong>Make the walker's reads coherent.</strong> In a multicore model they must go through the directory, or a PTE that another core has just written will come back stale.</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Appendix B and Chapter 2 · <a href="https://patents.google.com/patent/US5680565A/en">US Patent 5,680,565</a> (Intel, page table walks with stuffed loads and assists) · <a href="https://patents.google.com/patent/US11822486B2/en">US Patent 11,822,486</a> (Intel, pipelined page miss handler) · Tatar et al., <a href="https://download.vusec.net/papers/tlbdr_sec22.pdf">"TLB;DR: Enhancing TLB-based Attacks with TLB Desynchronized Reverse Engineering,"</a> USENIX Security 2022 · Gras et al., <a href="https://download.vusec.net/papers/anc_ndss17.pdf">"ASLR on the Line: Practical Cache Attacks on the MMU,"</a> NDSS 2017 (page-table lines in the L1 data cache) · Minkin et al., <a href="https://arxiv.org/pdf/1905.12701">"Fallout: Reading Kernel Writes From User Space,"</a> 2019 (accessed-bit assists) · <a href="https://arxiv.org/pdf/2103.04533">"Volcano: Stateless Cache Side-channel Attack by Exploiting Mesh Interconnect,"</a> 2021 (the miss path on Intel's mesh) · Intel, <em>Intel 64 and IA-32 Architectures Software Developer's Manual</em>, Volume 3, Chapter 4 (paging) · Intel performance monitoring events for Skylake-SP and Broadwell · AMD, <em>Software Optimization Guide for AMD EPYC 7003 Processors</em> · Latencies: <a href="https://www.7-cpu.com/cpu/Skylake_X.html">7-cpu.com, Skylake X</a>, and <a href="https://cvw.cac.cornell.edu/code-optimization/single-core-optimization/memory-access-times">Cornell Virtual Workshop</a> (Xeon Platinum 8176)</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>Three loads to three neighboring pages miss in both TLBs. When does each one get its data?</p><p>Given:</p><ul><li>The pages are 4 KB and the lines are 64 bytes. Page-table entries are 8 bytes.</li><li>Load A reads virtual page 0x7F21C3A5E and issues in cycle 0. Load B reads page 0x7F21C3A5F and issues in cycle 40. Load C reads page 0x7F21C3A60 and issues in cycle 45.</li><li>The L2 TLB reports its miss 8 cycles after the load issues.</li><li>Each load then gets a free walker, and the page-walk caches take 2 cycles to supply the page table's frame. Each walk is one read, of the page-table entry.</li><li>None of the page-table lines is in a cache at cycle 0. A read of a line that no one has requested takes 310 cycles from DRAM. A read of a line that is already in flight waits in the same fill buffer and gets its data in the cycle the line arrives.</li><li>Checking the entry, filling the TLBs, and waking the load takes 3 cycles. The load then replays at once.</li><li>After its replay, A's data comes from the L2 in 14 cycles, and B's and C's from the L1 in 5 cycles.</li><li>Ports and fill buffers are always free.</li></ul>`,
        a: String.raw`<ol class="steps"><li><strong>Which entries share a line.</strong> A 64-byte line holds 8 entries, so two pages share a line when their page numbers differ only in the low 3 bits. 0x5E ends in 110 and 0x5F in 111, so A's and B's entries are slots 6 and 7 of one line. 0x60 ends in 000, so C's entry is slot 0 of the next line.</li><li><strong>Load A.</strong> Its read issues after the L2 TLB miss and the page-walk cache probe.<div class="math chain"><span>\(\displaystyle t_{\text{read,A}} = 0\ \text{cycles} + 8\ \text{cycles} + 2\ \text{cycles} \)</span><span>\(\displaystyle = 10\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle t_{\text{line,A}} = 10\ \text{cycles} + 310\ \text{cycles} \)</span><span>\(\displaystyle = 320\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle t_{\text{A}} = 320\ \text{cycles} + 3\ \text{cycles} + 14\ \text{cycles} \)</span><span>\(\displaystyle = \text{cycle}\ \mathbf{337} \)</span></div></li><li><strong>Load B.</strong> Its read issues in cycle 40 + 8 + 2 = 50, finds A's line in flight, and gets its entry in cycle 320 too.<div class="math chain"><span>\(\displaystyle t_{\text{B}} = 320\ \text{cycles} + 3\ \text{cycles} + 5\ \text{cycles} \)</span><span>\(\displaystyle = \text{cycle}\ \mathbf{328} \)</span></div>B issued 40 cycles after A and finishes 9 cycles before it.</li><li><strong>Load C.</strong> Its line is a different one, so it needs its own DRAM read.<div class="math chain"><span>\(\displaystyle t_{\text{C}} = 45\ \text{cycles} + 8\ \text{cycles} + 2\ \text{cycles} + 310\ \text{cycles} + 3\ \text{cycles} + 5\ \text{cycles} \)</span><span>\(\displaystyle = \text{cycle}\ \mathbf{373} \)</span></div>All three walks overlap, so the three misses take 373 cycles together and not three times 310.</li></ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A graph service on a Cascade Lake server runs slowly, and you suspect address translation. What do these counters say about its page walks, and how much could fixing them help?</p><p>Given:</p><ul><li>Over the measured interval, one core counts 84.0 billion cycles.</li><li>DTLB_LOAD_MISSES.WALK_COMPLETED: 0.360 billion</li><li>DTLB_LOAD_MISSES.WALK_PENDING (adds 1 per cycle for each walker busy with a load): 66.6 billion</li><li>DTLB_LOAD_MISSES.WALK_ACTIVE (cycles with at least one such walker busy): 45.0 billion</li><li>The core has 2 page walkers. Walks for stores and instruction fetches are negligible, and every walk that starts completes.</li><li>Assume that every walk hits in the page-directory cache, so it makes one read, of the page-table entry. The walk lasts as long as that read plus 3 cycles.</li><li>The page-table entries are never in the L1 or L2. A read takes 72 cycles from the LLC and 280 cycles from DRAM.</li></ul><p>Find:</p><ol><li>The average walk length and the average number of walks in flight while any is.</li><li>The share of page-table entry reads that go to DRAM.</li><li>An upper bound on the speedup from removing every walk, and why the real gain would be smaller.</li><li>Whether a third walker or 2 MB pages would help more.</li></ol>`,
        a: String.raw`<ol class="steps"><li><strong>Average walk length.</strong> WALK_PENDING adds up the duration of every walk, so dividing by the number of walks gives the mean.<div class="math chain"><span>\(\displaystyle \bar{t} = \frac{66.6 \times 10^{9}\ \text{walker-cycles}}{0.360 \times 10^{9}\ \text{walks}} \)</span><span>\(\displaystyle = \mathbf{185}\ \frac{\textbf{cycles}}{\textbf{walk}} \)</span></div></li><li><strong>Walks in flight.</strong> Dividing the same total by the cycles with any walk active gives the average overlap.<div class="math chain"><span>\(\displaystyle \bar{n} = \frac{66.6 \times 10^{9}\ \text{walker-cycles}}{45.0 \times 10^{9}\ \text{cycles}} \)</span><span>\(\displaystyle = \mathbf{1.48}\ \textbf{walks} \)</span></div>Both walkers are busy in 48% of the active cycles.</li><li><strong>Share from DRAM.</strong> Let f be the share. The average length is the 3-cycle overhead plus the average read.<div class="math chain"><span>\(\displaystyle 185\ \text{cycles} = 3\ \text{cycles} + (1 - f) \times 72\ \text{cycles} + f \times 280\ \text{cycles} \)</span></div><div class="math chain"><span>\(\displaystyle f = \frac{185\ \text{cycles} - 3\ \text{cycles} - 72\ \text{cycles}}{280\ \text{cycles} - 72\ \text{cycles}} \)</span><span>\(\displaystyle = \frac{110\ \text{cycles}}{208\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{53\%} \)</span></div>The page tables have outgrown the LLC.</li><li><strong>Bound on the speedup.</strong> Removing the walks can't save more than the cycles in which one was active.<div class="math chain"><span>\(\displaystyle S \le \frac{84.0 \times 10^{9}\ \text{cycles}}{84.0 \times 10^{9}\ \text{cycles} - 45.0 \times 10^{9}\ \text{cycles}} \)</span><span>\(\displaystyle \approx \mathbf{2.15} \)</span></div>The real gain is smaller for two reasons. The out-of-order core does useful work during part of those cycles, and once the walks are gone, the data misses behind them are exposed. WALK_ACTIVE counts time that overlaps with walks, not time lost to them.</li><li><strong>Third walker or 2 MB pages.</strong> A third walker helps only when both are busy and another miss is waiting. That is possible in at most 48% of the active cycles, and it doesn't shorten the 185-cycle walk that each load waits for. With 2 MB pages, each TLB entry covers 512 times as much memory, so there are fewer walks. The walks that remain end at the page directory, a level 512 times smaller than the page tables, which likely fits in the caches. <strong>2 MB pages help more</strong>, as long as the graph's memory can be backed by them.</li></ol>`
      }
    ]
  }
},

{
  id: "virtualization",
  region: "vm",
  title: "Virtualization",
  sections: [
    { id: "what-vm", label: "What a Virtual Machine Is" },
    { id: "trap-emulate", label: "Trap-and-Emulate" },
    { id: "hw-support", label: "Hardware Support: Root and Non-Root Mode" },
    { id: "vm-exits", label: "VM Exits and Their Cost" },
    { id: "mem-virt", label: "Memory Virtualization: Shadow vs. Nested Paging" },
    { id: "nested-walks", label: "Two-Dimensional Page Walks" },
    { id: "io-virt", label: "I/O and Interrupt Virtualization" },
    { id: "perf", label: "Performance Trade-Offs" },
    { id: "model", label: "Modeling a Virtualized Workload" }
  ],
  body: `
<h3 id="sec-what-vm">What a Virtual Machine Is</h3>
<p>A virtual machine (VM) runs a complete guest operating system on hardware that it only appears to own. The software underneath, the <strong>virtual machine monitor</strong> (VMM) or <strong>hypervisor</strong>, owns the real CPUs, memory, and devices, and gives each guest a set of virtual CPUs (vCPUs), a guest-physical address space, and virtual devices. Hennessy and Patterson describe it as the same idea as virtual memory one level up: virtual memory lets processes share one OS safely, and a VMM lets operating systems share one machine safely.</p>
<ul>
<li><strong>Type 1 (bare-metal) hypervisors</strong> run directly on the hardware: Xen, VMware ESXi, Microsoft Hyper-V.</li>
<li><strong>Type 2 (hosted) hypervisors</strong> run as part of a host OS: KVM is a Linux kernel module, with a user-space device model such as QEMU, and VirtualBox runs on top of Windows, macOS, or Linux. With hardware support the line is blurry, since KVM's guests run on the bare CPU just like a Type 1 hypervisor's.</li>
</ul>
<p>The reasons to pay for it are isolation (one guest can't read or crash another), consolidation (many lightly loaded servers on one machine), and management (a VM can be snapshotted, migrated live to another host, or restarted elsewhere). Every public cloud is built on it. For a performance architect, the question is what the extra layer costs: every privileged operation the guest makes may have to pass through the hypervisor, and every guest memory access is translated twice.</p>

<h3 id="sec-trap-emulate">Trap-and-Emulate</h3>
<p>The classic way to build a VMM is <strong>trap-and-emulate</strong>. The guest kernel runs deprivileged, at user level or a ring in between. Ordinary instructions run natively at full speed. When the guest kernel executes a privileged instruction (write CR3, disable interrupts, access a device), the hardware traps to the VMM, which emulates the effect on the guest's virtual state and resumes the guest after the instruction.</p>
<p>Popek and Goldberg (1974) stated when this works. Call an instruction <strong>sensitive</strong> if it reads or changes machine state that the VMM must control (the privilege level, the page-table base, interrupt masking, device state), and <strong>privileged</strong> if it traps when executed outside the most privileged mode. Trap-and-emulate works if every sensitive instruction is privileged. Then the VMM sees everything it needs to see, and nothing the guest does can escape it.</p>
<p>x86 before 2005 broke the rule. Robin and Irvine (2000) counted 17 sensitive instructions that don't trap at user privilege. Two show the two ways it goes wrong:</p>
<ul>
<li><strong><code>POPF</code> fails silently.</strong> At a privilege level above IOPL, <code>POPF</code> loads the flags but leaves the interrupt flag unchanged, with no fault. A deprivileged guest kernel that disables interrupts this way believes it did, and the VMM never finds out.</li>
<li><strong><code>SGDT</code>, <code>SIDT</code>, and <code>SMSW</code> leak host state.</strong> They read privileged registers (the descriptor-table bases, part of CR0) from any ring, so the guest sees the VMM's values instead of its own. <code>PUSH CS</code> similarly reveals that the guest kernel isn't running in ring 0.</li>
</ul>
<p>Two software techniques worked around it:</p>
<ul>
<li><strong>Binary translation</strong> (VMware, 1999): the VMM scans guest kernel code before it runs and rewrites the problem instructions into calls to the VMM, caching the translated blocks. Guest user code runs untranslated.</li>
<li><strong>Paravirtualization</strong> (Xen, 2003): the guest kernel is modified to call the hypervisor directly (hypercalls) instead of executing sensitive instructions. It is fast, but it needs a modified guest. Paravirtual device drivers survive today as virtio, even with full hardware support.</li>
</ul>

<h3 id="sec-hw-support">Hardware Support: Root and Non-Root Mode</h3>
<p>Intel VT-x (2005) and AMD-V (2006) fixed the problem by adding a new dimension to privilege instead of a new ring. The CPU runs in either <strong>VMX root mode</strong> (the hypervisor) or <strong>VMX non-root mode</strong> (a guest), and each mode has the full set of rings 0&ndash;3. The guest kernel runs in ring 0 of non-root mode, so it sees the privilege level it expects, and the sensitive instructions behave correctly. Instead of trapping every privileged instruction, the hardware exits to the hypervisor only for events the hypervisor asked to see.</p>
<ul>
<li><strong>The VMCS</strong> (virtual machine control structure, AMD's VMCB) is a memory region of up to 4 KB per vCPU. It holds the guest state area (registers, CR3, segment state, saved on exit and loaded on entry), the host state area (where the hypervisor resumes on exit), the execution controls (which instructions, exceptions, I/O ports, and MSRs cause exits, set through bitmaps), and exit information (the reason and qualification of the last exit).</li>
<li><strong>VM entry</strong> (<code>VMLAUNCH</code> or <code>VMRESUME</code>, AMD's <code>VMRUN</code>) loads the guest state and starts the guest. <strong>VM exit</strong> saves the guest state, loads the host state, and jumps to the hypervisor's handler.</li>
<li><strong>Other ISAs</strong> made the same split. Arm adds exception level EL2 for the hypervisor, with stage-2 translation from intermediate physical to physical addresses (and, with VHE in Armv8.1, the host kernel itself can run in EL2). The RISC-V hypervisor extension adds HS-mode for the hypervisor and VS- and VU-modes for the guest, with G-stage translation through <code>hgatp</code>.</li>
</ul>
<p>The guest's own exceptions and system calls stay inside the guest. A guest system call enters the guest kernel through the guest's own descriptor tables (see <a href="#/exceptions/system-calls">System Calls</a>) with no hypervisor involvement, so a CPU-bound guest runs at nearly native speed.</p>

<h3 id="sec-vm-exits">VM Exits and Their Cost</h3>
<p>A VM exit is the virtualized version of a kernel entry, and it costs more: the hardware saves and loads hundreds of bytes of state, switches address-space tags, and the hypervisor handler runs with cold caches and predictors. Common reasons for an exit:</p>
<div class="tbl"><table>
<tr><th>Exit reason</th><th>Always or configurable</th><th>Typical cause</th></tr>
<tr><td><code>CPUID</code></td><td>Always</td><td>The guest probes CPU features, and the hypervisor decides what to report</td></tr>
<tr><td>I/O instruction or MMIO access</td><td>Configurable (I/O bitmap, EPT)</td><td>The guest touches an emulated device's registers</td></tr>
<tr><td>MSR read or write</td><td>Configurable (MSR bitmap)</td><td>Timer deadline writes, power management, performance counters</td></tr>
<tr><td>EPT violation</td><td>Whenever the host mapping is missing</td><td>The hypervisor hasn't backed a guest-physical page yet, or is tracking dirty pages for live migration</td></tr>
<tr><td>External interrupt</td><td>Configurable</td><td>A device or timer interrupt for the host arrives while the guest runs</td></tr>
<tr><td><code>HLT</code></td><td>Configurable</td><td>The guest's vCPU goes idle, and the hypervisor can run something else</td></tr>
<tr><td><code>VMCALL</code></td><td>Always</td><td>A hypercall, the guest asking the hypervisor for a service</td></tr>
</table></div>
<p>The cost has three layers:</p>
<ol>
<li><strong>The hardware round trip</strong> (exit plus entry). Adams and Agesen measured a few thousand cycles on the first VT-x Pentium 4s. Each generation since cut it, and on recent server cores it is several hundred cycles.</li>
<li><strong>The handler.</strong> A simple exit handled inside KVM's kernel module, such as <code>CPUID</code>, takes roughly 1,000 to 2,000 cycles in total. An exit that KVM hands to the user-space device model (QEMU) adds two more kernel crossings and a context switch, and takes several microseconds.</li>
<li><strong>The indirect cost.</strong> The hypervisor's code and data displace the guest's lines in the caches and the TLBs, and its branches train the predictors. The guest pays to refill them after it resumes.</li>
</ol>
<p>So the hypervisor's design goal is to remove exits, not to make them faster. Most of the hardware features added since VT-x (nested paging, VPIDs, APIC virtualization, posted interrupts) exist to turn a class of exits into work the hardware does in non-root mode.</p>
<details class="ex"><summary>Worked example: what exits cost a vCPU</summary>
<p><strong>Question.</strong> A KVM guest runs on a 2.9 GHz server core. Assume:</p>
<ul>
<li>Each vCPU takes 20,000 exits per second that KVM handles in the kernel (timer MSR writes and <code>HLT</code>), at 1,500 cycles each.</li>
<li>It also takes 5,000 exits per second that go to QEMU (emulated device registers), at 12 µs each.</li>
<li>After every exit, the guest spends 800 extra cycles refilling caches, TLBs, and predictors.</li>
</ul>
<p>Find:</p>
<ol>
<li>The fraction of each vCPU's time lost to exits.</li>
<li>The fraction if timer virtualization and posted interrupts remove all of the in-kernel exits.</li>
</ol>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>Total.</strong>
<ul>
<li>In-kernel exits: 20,000 &times; (1,500 + 800) = 46 million cycles per second, or 46 &times; 10<sup>6</sup> / 2.9 &times; 10<sup>9</sup> = 1.59% of the vCPU.</li>
<li>QEMU exits: 5,000 &times; 12 µs = 60 ms per second, or 6.0%, plus 5,000 &times; 800 = 4 million cycles of refills, another 0.14%.</li>
<li>Total: 1.59% + 6.0% + 0.14% &asymp; <strong>7.7%</strong>.</li>
</ul></li>
<li><strong>Without the in-kernel exits:</strong> 6.0% + 0.14% &asymp; <strong>6.1%</strong>.</li>
</ol>
<p>The rare exits to user space cost about 4 times as much as the frequent in-kernel ones. Removing exits that leave the kernel (with a paravirtual or passthrough device, see <a href="#/virtualization/io-virt">I/O and Interrupt Virtualization</a>) pays off more than shaving the common ones.</p>
</details>

<h3 id="sec-mem-virt">Memory Virtualization: Shadow vs. Nested Paging</h3>
<p>A guest has three kinds of addresses instead of two:</p>
<ul>
<li><strong>Guest-virtual</strong> (gVA): what guest programs use.</li>
<li><strong>Guest-physical</strong> (gPA): what the guest kernel thinks is physical memory. Its page tables map gVA to gPA.</li>
<li><strong>Host-physical</strong> (hPA): real DRAM. Only the hypervisor knows the gPA-to-hPA mapping.</li>
</ul>
<p>The hardware must still end up with gVA-to-hPA translations, and there are two ways to get them.</p>
<p><strong>Shadow paging</strong> (the only option before 2007) keeps the hardware unchanged. The hypervisor builds a shadow page table per guest process that maps gVA straight to hPA, and points the real CR3 at it, so the walker does an ordinary one-dimensional walk. To keep the shadow in sync, the hypervisor write-protects the guest's own page-table pages. Every guest page-table write then faults into the hypervisor, which updates the shadow, and every guest CR3 write exits too. TLB misses cost what they cost natively, but process creation, <code>fork</code>, <code>mmap</code>, and context switches in the guest each cost exits.</p>
<p><strong>Nested paging</strong> (AMD NPT in 2007, Intel EPT in 2008) teaches the walker both tables. The guest owns its page tables and writes them freely, and the hypervisor owns a second table (the EPT) that maps gPA to hPA. The guest's page-table updates and CR3 writes no longer exit at all. The price is that every TLB miss walks both tables, which the next subsection counts.</p>
<p>Two more pieces keep translation cheap across VM boundaries:</p>
<ul>
<li><strong>VPIDs</strong> (virtual processor IDs, 16 bits, Intel since 2008, ASIDs on AMD) tag TLB entries with the VM they belong to, like the PCIDs that tag them with a process (see <a href="#/tlb-shootdowns/inside">Keeping TLBs Coherent</a>). Without them, every VM entry and exit flushes the TLB.</li>
<li><strong>EPT violations</strong> let the hypervisor do its own demand paging. It can leave guest-physical pages unbacked, overcommit memory, or write-protect pages to track which ones the guest dirties during live migration. Each of those is an exit when it fires (see the Guest page fault row in <a href="#/exceptions/common-events">Common Events</a>).</li>
</ul>

<h3 id="sec-nested-walks">Two-Dimensional Page Walks</h3>
<p>Under hardware virtualization (Intel EPT, AMD NPT), the guest's page table holds guest-physical addresses, and each of them must itself be translated through the host's table. With 4 levels on each side, a walk can need up to (4 + 1) × (4 + 1) − 1 = <strong>24</strong> memory references: each of the guest's 4 table reads and the final guest-physical address needs a host walk of up to 4 references, plus the 4 guest reads themselves. A TLB hit inside a guest costs nothing extra: the TLB caches the combined translation, guest-virtual straight to host-physical, tagged with the VM's ID (VPID on Intel, ASID on AMD) as well as the guest's PCID. Only a miss pays for both dimensions. The figure numbers the references of one worst-case walk:</p>
<div class="tbl"><svg viewBox="0 0 680 356" role="img" aria-label="A two-dimensional page walk with 4 guest levels and 4 host levels. Five rows, one per guest-physical address the walk needs: the guest PML4 table from guest CR3, the guest PDPT, the guest page directory, the guest page table, and the data page. In each row, the guest-physical address is translated by a host walk of 4 reads, host L4 to host L1, and then the guest entry at the resulting host-physical address is read. Row 0 is references 1 to 5, row 1 is 6 to 10, row 2 is 11 to 15, row 3 is 16 to 20, and row 4 is host references 21 to 24 followed by the data access itself. That is 20 host reads plus 4 guest reads, 24 references. A guest page-directory hit in the page-walk cache gives the host-physical address of the guest page table, skipping references 1 to 19. 2 MB host pages remove the host L1 column, leaving 19 references." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<text x="20" y="18" style="fill:var(--muted);font-size:12px;font-weight:600">A nested walk: 4 guest levels, each guest-physical address walked through 4 host levels</text>
<g style="fill:var(--ink);font-size:11px;font-weight:600" text-anchor="middle"><text x="250" y="46">Host L4</text><text x="338" y="46">Host L3</text><text x="426" y="46">Host L2</text><text x="514" y="46">Host L1</text><text x="602" y="46">Guest entry</text></g>
<g style="font-size:11px;fill:var(--muted)"><text x="20" y="73" style="fill:var(--ink);font-weight:600">Guest PML4 table</text><text x="20" y="87">gPA from guest CR3</text><text x="20" y="119" style="fill:var(--ink);font-weight:600">Guest PDPT</text><text x="20" y="133">gPA from PML4 entry</text><text x="20" y="165" style="fill:var(--ink);font-weight:600">Guest page directory</text><text x="20" y="179">gPA from PDPT entry</text><text x="20" y="211" style="fill:var(--ink);font-weight:600">Guest page table</text><text x="20" y="225">gPA from PD entry</text><text x="20" y="257" style="fill:var(--ink);font-weight:600">Data page</text><text x="20" y="271">gPA from PT entry</text></g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="210" y="56" width="80" height="40" rx="3"/><rect x="298" y="56" width="80" height="40" rx="3"/><rect x="386" y="56" width="80" height="40" rx="3"/><rect x="474" y="56" width="80" height="40" rx="3"/><rect x="210" y="102" width="80" height="40" rx="3"/><rect x="298" y="102" width="80" height="40" rx="3"/><rect x="386" y="102" width="80" height="40" rx="3"/><rect x="474" y="102" width="80" height="40" rx="3"/><rect x="210" y="148" width="80" height="40" rx="3"/><rect x="298" y="148" width="80" height="40" rx="3"/><rect x="386" y="148" width="80" height="40" rx="3"/><rect x="474" y="148" width="80" height="40" rx="3"/><rect x="210" y="194" width="80" height="40" rx="3"/><rect x="298" y="194" width="80" height="40" rx="3"/><rect x="386" y="194" width="80" height="40" rx="3"/><rect x="474" y="194" width="80" height="40" rx="3"/><rect x="210" y="240" width="80" height="40" rx="3"/><rect x="298" y="240" width="80" height="40" rx="3"/><rect x="386" y="240" width="80" height="40" rx="3"/><rect x="474" y="240" width="80" height="40" rx="3"/></g>
<g style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"><rect x="562" y="56" width="80" height="40" rx="3"/><rect x="562" y="102" width="80" height="40" rx="3"/><rect x="562" y="148" width="80" height="40" rx="3"/><rect x="562" y="194" width="80" height="40" rx="3"/></g>
<g style="fill:var(--surface);stroke:var(--rule);stroke-width:1.5"><rect x="562" y="240" width="80" height="40" rx="3"/></g>
<g style="font-size:12px;font-family:var(--mono)" text-anchor="middle"><text x="250" y="81" style="fill:var(--trace)">1</text><text x="338" y="81" style="fill:var(--trace)">2</text><text x="426" y="81" style="fill:var(--trace)">3</text><text x="514" y="81" style="fill:var(--trace)">4</text><text x="602" y="81" style="fill:var(--pad)">5</text><text x="250" y="127" style="fill:var(--trace)">6</text><text x="338" y="127" style="fill:var(--trace)">7</text><text x="426" y="127" style="fill:var(--trace)">8</text><text x="514" y="127" style="fill:var(--trace)">9</text><text x="602" y="127" style="fill:var(--pad)">10</text><text x="250" y="173" style="fill:var(--trace)">11</text><text x="338" y="173" style="fill:var(--trace)">12</text><text x="426" y="173" style="fill:var(--trace)">13</text><text x="514" y="173" style="fill:var(--trace)">14</text><text x="602" y="173" style="fill:var(--pad)">15</text><text x="250" y="219" style="fill:var(--trace)">16</text><text x="338" y="219" style="fill:var(--trace)">17</text><text x="426" y="219" style="fill:var(--trace)">18</text><text x="514" y="219" style="fill:var(--trace)">19</text><text x="602" y="219" style="fill:var(--pad)">20</text><text x="250" y="265" style="fill:var(--trace)">21</text><text x="338" y="265" style="fill:var(--trace)">22</text><text x="426" y="265" style="fill:var(--trace)">23</text><text x="514" y="265" style="fill:var(--trace)">24</text><text x="602" y="265" style="fill:var(--muted);font-size:11px;font-family:var(--sans)">data</text></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="300">Each row: a 4-read host walk for one guest-physical address, then the guest entry there. 20 + 4 = 24.</text><text x="20" y="318">A guest page-directory hit in the page-walk cache skips references 1&ndash;19.</text><text x="20" y="336">2 MB host pages remove the Host L1 column: 5 &times; 3 + 4 = 19 references.</text></g>
</svg></div>
<p>Three structures cut that number, each attacking a different part of the grid:</p>
<ul>
<li><strong>The guest page-walk cache</strong> holds guest upper-level entries, like the native one. Under EPT, Intel's caches store the <em>host</em>-physical address of the next guest table, so a hit skips whole rows. After a guest page-directory hit, only reference 20 (the guest page-table entry) and the data page's host walk (21&ndash;24) remain.</li>
<li><strong>A nested TLB</strong> (Intel's guest-physical mappings, AMD's nested TLB) caches host translations, guest-physical to host-physical. A hit replaces a whole host walk, the first 4 cells of a row, with one lookup.</li>
<li><strong>Host page-walk caches and host huge pages</strong> shorten the host walks that remain. 2 MB host pages also multiply the nested TLB's reach by 512, so more host walks hit and disappear.</li>
</ul>
<p>Guest huge pages remove a guest row as well. With 2 MB pages on both sides, the bound is (3 + 1) &times; (3 + 1) &minus; 1 = 15, and in general n guest levels and m host levels need up to (n + 1)(m + 1) &minus; 1 references.</p>
<details class="ex"><summary>Worked example: what a nested walk costs once the caches are warm</summary>
<p><strong>Question.</strong> A database runs in a KVM guest on an Ice Lake server core, with 4-level paging and 4 KB pages in the guest and 4-level extended page tables on the host. Assume:</p>
<ul>
<li>The guest page-walk cache, which holds host-physical addresses of guest tables, hits at the guest page-directory level on 90% of guest TLB misses and at the guest PDPT level on the other 10%.</li>
<li>Every host walk first probes the nested TLB, at no cost. A hit needs no memory reference. On a miss, the host page-walk cache hits at the level just above the host leaf, so the host walk costs 1 reference.</li>
<li>The nested TLB hits on 60% of host walks with 4 KB host pages and on 95% with 2 MB host pages.</li>
<li>Every memory reference of a walk costs 35 cycles.</li>
<li>On bare metal, the same workload has the same page-walk cache hit rates.</li>
</ul>
<p>Find:</p>
<ol>
<li>The worst-case number of references per TLB miss with no caching at all, with 4 KB and with 2 MB host pages.</li>
<li>The average references and cycles per TLB miss with 4 KB host pages, against bare metal.</li>
<li>The same with 2 MB host pages.</li>
</ol>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>Worst case.</strong> With 4 KB host pages, (4 + 1)(4 + 1) &minus; 1 = <strong>24</strong>. With 2 MB host pages, every host walk stops at the host page directory after 3 references, so 5 &times; 3 + 4 = <strong>19</strong>.</li>
<li><strong>4 KB host pages.</strong> A guest page-directory hit leaves 1 guest reference (the guest page-table entry, whose host-physical address the cache supplies) and 1 host walk (for the data page). A guest PDPT hit leaves 2 guest references (the page-directory and page-table entries) and 2 host walks (for the guest page table and the data page).
<ul>
<li>Guest references: 0.9 &times; 1 + 0.1 &times; 2 = 1.1, and host walks: also 1.1.</li>
<li>A host walk costs (1 &minus; 0.6) &times; 1 = 0.4 references on average, so the host side adds 1.1 &times; 0.4 = 0.44.</li>
<li>Total: 1.1 + 0.44 = <strong>1.54 references</strong>, or 1.54 &times; 35 &asymp; <strong>53.9 cycles</strong>. Bare metal has only the guest part, 1.1 &times; 35 = 38.5 cycles, so a nested miss costs 1.4&times; as much.</li>
</ul></li>
<li><strong>2 MB host pages.</strong> A host walk now costs (1 &minus; 0.95) &times; 1 = 0.05 references, so the total is 1.1 + 1.1 &times; 0.05 = <strong>1.155 references</strong>, or about <strong>40.4 cycles</strong>, 5% over bare metal.</li>
</ol>
<p>With warm caches a nested walk is nowhere near 24 references. The gap that remains is host walks that miss the nested TLB, and host huge pages remove most of them by stretching its reach.</p>
</details>

<h3 id="sec-io-virt">I/O and Interrupt Virtualization</h3>
<p>Devices are where most of the remaining exits come from. There are three ways to give a guest a device, from slowest to fastest:</p>
<ul>
<li><strong>Full emulation.</strong> The hypervisor presents a real device model (an Intel e1000 NIC, an IDE disk), and every access to its registers exits to the device model. Any guest driver works, but a single packet can take several exits.</li>
<li><strong>Paravirtual devices (virtio).</strong> The guest driver knows it is virtualized. It puts requests in ring buffers in shared memory (virtqueues) and notifies the hypervisor with one register write per batch, and either side can suppress notifications while it is already busy. With the backend in the host kernel (vhost), the per-packet cost falls to a fraction of an exit.</li>
<li><strong>Device passthrough.</strong> The guest's driver talks to real hardware, a whole device or one virtual function of an SR-IOV device (a PCIe device that presents many lightweight virtual functions alongside its physical function). The data path has no exits at all.</li>
</ul>
<p>Passthrough needs two pieces of hardware:</p>
<ul>
<li><strong>An IOMMU</strong> (Intel VT-d, AMD-Vi, Arm SMMU) translates the device's DMA addresses. The guest programs the device with guest-physical addresses, and the IOMMU maps them through its own page tables, so the device can reach only that guest's memory. It caches translations in an IOTLB and has the same walk and invalidation costs as the CPU's TLB.</li>
<li><strong>Interrupt virtualization.</strong> APICv (Intel) and AVIC (AMD) give the guest a virtual APIC page that the hardware updates directly, so most APIC accesses no longer exit. <strong>Posted interrupts</strong> go further: the IOMMU records a device interrupt in the target vCPU's descriptor and the CPU delivers it to the running guest with no exit. Without them, each guest interrupt costs an exit to inject it and often another when the guest acknowledges it.</li>
</ul>

<h3 id="sec-perf">Performance Trade-Offs</h3>
<div class="tbl"><table>
<tr><th>Source of overhead</th><th>When it matters</th><th>Main fix</th></tr>
<tr><td>VM exits from device access</td><td>I/O-heavy guests with emulated devices</td><td>virtio with a vhost backend, or SR-IOV passthrough</td></tr>
<tr><td>VM exits from interrupts and timers</td><td>Latency-sensitive guests, high interrupt rates</td><td>APICv or AVIC, posted interrupts, timer virtualization</td></tr>
<tr><td>Nested page walks</td><td>Large working sets with high TLB miss rates</td><td>Huge pages in guest and host, nested TLBs, page-walk caches</td></tr>
<tr><td>Shadow page-table exits</td><td>Guests that change mappings often (fork, mmap, context switches)</td><td>Nested paging</td></tr>
<tr><td>TLB flushes on VM entry and exit</td><td>Frequent exits or vCPU switches</td><td>VPIDs</td></tr>
<tr><td>Cache and predictor pollution</td><td>Any exit-heavy guest, and guests sharing cores</td><td>Fewer exits, pinning vCPUs to dedicated cores</td></tr>
<tr><td>vCPU scheduling delay</td><td>Overcommitted hosts (more vCPUs than cores)</td><td>Pinning, pause-loop exiting so a spinning vCPU yields to the lock holder</td></tr>
</table></div>
<p>With modern hardware, a CPU-bound guest with a modest working set runs within a few percent of native. The large gaps come from I/O through emulated devices, from TLB-heavy workloads on 4 KB host pages, and from overcommitted hosts where a guest's vCPU waits for a physical core.</p>

<h3 id="sec-model">Modeling a Virtualized Workload</h3>
<ul>
<li><strong>Exits:</strong> model each exit as a fixed latency plus pollution: flush or randomize part of the caches, TLBs, and predictor tables at each exit, scaled by how much code the handler runs. A trace taken inside a guest doesn't contain the hypervisor's instructions, so it hides this cost entirely.</li>
<li><strong>Translation:</strong> model the nested walk explicitly, with the guest and host page-walk caches and a nested TLB (see <a href="#/page-walk/model">Modeling Translation</a>). A native model of a guest's trace undercounts every walk's references by up to 20.</li>
<li><strong>Exit rates as inputs:</strong> take exit counts per reason from the real system (<code>perf kvm stat</code> on Linux) instead of guessing them. They vary by orders of magnitude between an idle web server and a database doing direct I/O.</li>
<li><strong>Full-system simulation:</strong> gem5 and similar simulators can boot a hypervisor, but it is slow. A common compromise is to fast-forward on real hardware (gem5's KVM CPU) and simulate only the regions of interest in detail.</li>
</ul>
<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Section 2.4 (virtual memory and virtual machines) and Appendix B · Popek and Goldberg, "Formal Requirements for Virtualizable Third Generation Architectures," CACM 1974 · Robin and Irvine, "Analysis of the Intel Pentium's Ability to Support a Secure Virtual Machine Monitor," USENIX Security 2000 · Adams and Agesen, "A Comparison of Software and Hardware Techniques for x86 Virtualization," ASPLOS 2006 · Barham et al., "Xen and the Art of Virtualization," SOSP 2003 · Bhargava, Serebrin, Spadini, and Manne, "Accelerating Two-Dimensional Page Walks for Virtualized Systems," ASPLOS 2008 · Intel 64 and IA-32 Architectures Software Developer's Manual, Volume 3C (VMX)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A hypervisor on a 3.0 GHz core can use shadow paging or nested paging. Assume:</p><ul><li>Under shadow paging, every guest page-table write and every guest CR3 write causes an exit that costs 4,000 cycles in total, including updating the shadow table.</li><li>Under shadow paging, a TLB miss costs 30 cycles on average, the same as native. Under nested paging it costs 52 cycles on average.</li><li>Nothing else differs between the two.</li></ul><p>Two guests run on it:</p><ul><li>A build server makes 40,000 page-table writes, 2,000 CR3 writes, and 2,000,000 TLB misses per second.</li><li>A database makes 1,000 page-table writes, 500 CR3 writes, and 15,000,000 TLB misses per second.</li></ul><p>For each guest, find the translation overhead under each scheme as a fraction of the core's 3.0 &times; 10<sup>9</sup> cycles per second, and the exit rate at which the two schemes break even.</p>`,
        a: `<ol><li><strong>Build server, shadow:</strong> 42,000 exits &times; 4,000 = 168 &times; 10<sup>6</sup> cycles (5.6%), plus walks 2 &times; 10<sup>6</sup> &times; 30 = 60 &times; 10<sup>6</sup> (2.0%), so <strong>7.6%</strong>.</li><li><strong>Build server, nested:</strong> 2 &times; 10<sup>6</sup> &times; 52 = 104 &times; 10<sup>6</sup> cycles, or <strong>3.5%</strong>. Nested paging wins.</li><li><strong>Database, shadow:</strong> 1,500 &times; 4,000 = 6 &times; 10<sup>6</sup> cycles, plus 15 &times; 10<sup>6</sup> &times; 30 = 450 &times; 10<sup>6</sup>, so 456 &times; 10<sup>6</sup>, or <strong>15.2%</strong>.</li><li><strong>Database, nested:</strong> 15 &times; 10<sup>6</sup> &times; 52 = 780 &times; 10<sup>6</sup> cycles, or <strong>26.0%</strong>. Shadow paging wins.</li><li><strong>Break-even:</strong> nested paging adds 52 &minus; 30 = 22 cycles per miss, and shadow paging adds 4,000 per exit, so they tie at exits = misses &times; 22 / 4,000. That is 11,000 exits per second for the build server (it has 42,000, so nested wins) and 82,500 for the database (it has 1,500, so shadow wins).</li></ol><p>Nested paging won in practice anyway, because huge pages and walk caching shrink its 22-cycle penalty while shadow paging's exits have no hardware fix.</p>`
      }
    ],
    interview: [
      {
        q: `<p>Before VT-x, why couldn't a VMM run an unmodified x86 guest kernel simply by deprivileging it to ring 1 and emulating every instruction that traps? Name two instructions and what goes wrong with each, and say how VMware and Xen got around it.</p>`,
        a: `<p>Trap-and-emulate needs every sensitive instruction to be privileged (Popek and Goldberg), and x86 had sensitive instructions that run in ring 1 without trapping:</p><ul><li><strong><code>POPF</code>:</strong> at a privilege level above IOPL it silently leaves the interrupt flag unchanged. The guest kernel thinks it disabled interrupts, and the VMM never sees the attempt, so it may deliver a virtual interrupt into a critical section.</li><li><strong><code>SGDT</code>, <code>SIDT</code>, <code>SMSW</code>:</strong> they read privileged registers from any ring, so the guest sees the VMM's descriptor-table addresses instead of its own. <code>PUSH CS</code> shows the guest kernel's ring is 1, not 0.</li></ul><p>VMware used binary translation, rewriting those instructions in guest kernel code into calls to the VMM before running it. Xen used paravirtualization, modifying the guest kernel to make hypercalls instead. VT-x removed the need for both by giving the guest its own ring 0 in non-root mode.</p>`
      },
      {
        q: `<p>A KVM guest runs a network service at 60,000 packets per second. <code>perf kvm stat</code> shows 240,000 exits per second: 90% are MMIO accesses to an emulated e1000 NIC, at 4.5 µs each including QEMU, and the rest are handled in the kernel at 1.2 µs each. Assume the exits are the only virtualization overhead. How much host CPU do the exits take, how many exits does each packet cost, and what would you change?</p>`,
        a: `<ol><li><strong>CPU time:</strong> MMIO exits are 0.9 &times; 240,000 = 216,000 per second &times; 4.5 µs = 0.972 s per second. The other 24,000 &times; 1.2 µs = 0.029 s. Together the exits use about <strong>1.0 core</strong>.</li><li><strong>Per packet:</strong> 216,000 / 60,000 = <strong>3.6 MMIO exits per packet</strong>. The e1000 driver writes and reads several device registers (tail pointer, interrupt cause and mask) for every packet or small group, and each one is a round trip to QEMU.</li><li><strong>Fix:</strong> switch to virtio-net with a vhost backend, so packets go through shared rings and the guest notifies the host once per batch, with notifications suppressed while the host is busy. That drops exits per packet far below 1, and the remaining ones stay in the host kernel. For the lowest overhead, pass through an SR-IOV virtual function with posted interrupts, which leaves no exits on the data path at the cost of live migration being harder.</li></ol>`
      },
      {
        q: `<p>A workload runs 30% slower inside a virtual machine than on bare metal, with no I/O involved. The guest and host both use 4-level page tables. Counters show the same L2 TLB miss rate in both. Explain the gap and propose fixes.</p>`,
        a: `<p>The miss rate is the same, but each miss costs far more: a native walk is up to 4 dependent references, while a nested walk is up to 24, and the extra host-table lines compete for cache space, so more of those references miss. Confirm with page-walk cycles per miss (Intel's <code>DTLB_LOAD_MISSES.WALK_ACTIVE</code> divided by completed walks) inside and outside the VM. Fixes: back the guest with huge pages on the host (2 MB or 1 GB host pages remove most of the host dimension), use huge pages in the guest too, and make sure the host doesn't split those pages (for example, through memory overcommit or deduplication).</p>`
      },
      {
        q: `<p>An Ice Lake server runs a guest that uses 5-level paging (57-bit addresses) on a host whose extended page tables use 4 levels. How many memory references can one guest TLB miss cost in the worst case, and what removes most of them?</p>`,
        a: `<ol><li>Every guest page-table pointer is a guest-physical address, so each of the 5 guest table reads needs a host walk of up to 4 references before the read itself: 5 × (4 + 1) = 25.</li><li>The final guest-physical address of the data needs one more host walk: 4.</li><li>Total: (n + 1)(m + 1) − 1 with n = 5 and m = 4, so 6 × 5 − 1 = <strong>29</strong> references, against 5 natively.</li><li>Page-walk caches for both dimensions skip most upper levels, and huge pages on the host cut each host walk to 2 or 3 references. Huge pages in the guest also shorten the guest dimension.</li></ol>`
      }
    ]
  }
}
]);
