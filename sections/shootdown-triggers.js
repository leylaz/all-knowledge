/* Page of the region Virtual Memory (vm), registered with addPages() and placed
   after tlb-shootdowns. What Triggers a Shootdown: each mapping change in turn,
   which cores it reaches, and a measurement (a Linux 6.18 guest under Hyper-V). */

addPages("vm", [
{
  id: "shootdown-triggers",
  region: "vm",
  title: "What Triggers a Shootdown",
  sections: [
    { id: "map", label: "The Two Kinds of Change" },
    { id: "unmap", label: "Unmapping: munmap and madvise" },
    { id: "protect", label: "Changing Permissions: mprotect" },
    { id: "cow", label: "Fork and Copy-on-Write" },
    { id: "swap", label: "Eviction and Swapping Out" },
    { id: "migrate", label: "Page Migration" },
    { id: "thp", label: "Huge Page Collapse and Split" },
    { id: "files", label: "Shared Files: Writeback and Truncation" },
    { id: "kernel", label: "Kernel Mappings" },
    { id: "measured", label: "Measured: Same Process or Another" }
  ],
  body: String.raw`
<p><a href="#/tlb-shootdowns">TLB Shootdowns</a> explains how one core makes others drop a translation. This page goes through the operations that need it. For each one, the questions are the same: what changes in the page-table entry (PTE), which cores are hit, when the memory can be reused, and what the running threads feel.</p>

<h3 id="sec-map">The Two Kinds of Change</h3>
<p>Every trigger falls into one of two groups, and the group decides whether other processes are affected.</p>
<ul>
<li><strong>A process changes its own address space.</strong> The call names virtual addresses: <code>munmap</code>, <code>mprotect</code>, <code>madvise</code>, <code>fork</code>, or a copy-on-write fault. Only that process's page table changes, so only cores running its threads are targets.</li>
<li><strong>The kernel changes what happens to a frame.</strong> Eviction, migration, and writeback start from physical memory. The kernel follows its reverse map from the frame to every PTE that maps it, in every process, and changes them all. The targets are the cores running any of those processes.</li>
</ul>
<div class="tbl"><svg viewBox="0 0 680 306" role="img" aria-label="Two kinds of page-table change when processes A and B both map frame F. Left: A calls munmap. Only A's page-table entry is cleared, B's entry still maps the frame, so only the cores running A's threads, cores 0 and 1, are interrupted, and core 2, which runs B, is not. Right: the kernel migrates frame F. It follows the reverse map to both entries and changes both, so cores 0, 1 and 2 are all interrupted." style="width:100%;min-width:560px;max-width:680px;display:block;font-family:var(--sans)">
<defs><marker id="arrTrig" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:var(--muted)"/></marker></defs>
<g text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600"><text x="170" y="20">A calls munmap</text><text x="510" y="20">The kernel migrates frame F</text></g>
<g style="fill:var(--surface);stroke:var(--accent-red);stroke-width:1.5"><rect x="20" y="112" width="190" height="44" rx="3"/><rect x="360" y="112" width="190" height="44" rx="3"/><rect x="560" y="112" width="100" height="44" rx="3"/></g>
<rect x="20" y="36" width="190" height="44" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<rect x="220" y="36" width="100" height="44" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<rect x="360" y="36" width="190" height="44" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<rect x="560" y="36" width="100" height="44" rx="3" style="fill:var(--pad-soft);stroke:var(--pad);stroke-width:1.5"/>
<rect x="220" y="112" width="100" height="44" rx="3" style="fill:var(--surface);stroke:var(--accent-green);stroke-width:1.5"/>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5"><rect x="100" y="188" width="140" height="40" rx="3"/><rect x="440" y="188" width="140" height="40" rx="3"/></g>
<g text-anchor="middle" style="fill:var(--ink);font-size:11px;font-weight:600"><text x="115" y="54">Cores 0 and 1</text><text x="270" y="54">Core 2</text><text x="455" y="54">Cores 0 and 1</text><text x="610" y="54">Core 2</text><text x="115" y="131">A's PTE: cleared</text><text x="270" y="131">B's PTE</text><text x="455" y="131">A's PTE: changed</text><text x="610" y="131">B's PTE</text><text x="170" y="212">frame F, kept for B</text><text x="510" y="212">frame F, moved</text></g>
<g text-anchor="middle" style="fill:var(--muted);font-size:10px"><text x="115" y="70" style="fill:var(--accent-red)">threads of A: interrupted</text><text x="270" y="70" style="fill:var(--accent-green)">B: not hit</text><text x="455" y="70" style="fill:var(--accent-red)">threads of A: interrupted</text><text x="610" y="70" style="fill:var(--accent-red)">B: interrupted</text><text x="115" y="146">by A's own call</text><text x="270" y="146">unchanged</text><text x="455" y="146">found by the reverse map</text><text x="610" y="146">changed too</text></g>
<g style="stroke:var(--muted);stroke-width:1.5;fill:none" marker-end="url(#arrTrig)"><path d="M115,82 V110"/><path d="M270,82 V110"/><path d="M455,82 V110"/><path d="M610,82 V110"/><path d="M270,156 L212,186"/><path d="M480,186 L456,158"/><path d="M550,186 L606,158"/></g>
<g style="fill:var(--muted);font-size:11px"><text x="20" y="258">Left: the change starts from A's virtual addresses, so only A's cores can hold a stale entry.</text><text x="20" y="278">Right: the change starts from the frame, so every process that maps it is affected.</text></g>
</svg></div>
<p>The table covers a process with threads on several cores. "Other processes" means processes that map the same memory. The sections below explain each row.</p>
<div class="tbl"><table>
<tr><th>Trigger</th><th>Other cores running the same process</th><th>Cores running other processes</th></tr>
<tr><td><code>munmap</code>, <code>MADV_DONTNEED</code>, <code>MADV_FREE</code></td><td>Interrupted</td><td>Not interrupted, even if the memory is shared</td></tr>
<tr><td><code>mprotect</code> that changes a permission, in either direction</td><td>Interrupted</td><td>Not interrupted</td></tr>
<tr><td>First touch of a new page</td><td>Not interrupted</td><td>Not interrupted</td></tr>
<tr><td><code>fork</code></td><td>Interrupted (the parent's threads)</td><td>Not interrupted</td></tr>
<tr><td>Copy-on-write fault that makes a copy</td><td>Interrupted (the writer's threads)</td><td>Not interrupted, the other sharers keep the old frame</td></tr>
<tr><td>Copy-on-write fault with one owner left</td><td>Not interrupted</td><td>Not interrupted</td></tr>
<tr><td>Eviction or swapping out</td><td>Interrupted</td><td>Interrupted</td></tr>
<tr><td>Page migration</td><td>Interrupted</td><td>Interrupted</td></tr>
<tr><td>Writeback of a dirty shared file page</td><td>Interrupted</td><td>Interrupted</td></tr>
<tr><td>Truncating or punching a hole in a shared file</td><td>Interrupted</td><td>Interrupted</td></tr>
<tr><td>Removing a kernel mapping</td><td>Interrupted</td><td>Every core, whatever it runs</td></tr>
</table></div>

<h3 id="sec-unmap">Unmapping: munmap and madvise</h3>
<p><strong>In the page table:</strong> <code>munmap</code> clears each present PTE in the range and frees page-table pages that end up empty. The kernel gathers the frames in a list as it goes, flushes once for the batch, and frees them afterward. That is why unmapping 1 MB in one call costs one shootdown, and unmapping it in 16 calls costs 16. Very large ranges are split into several batches.</p>
<p><strong>In the same process,</strong> every core running a thread is interrupted. If page-table pages were freed, cores in lazy TLB mode are interrupted too. <strong>In other processes,</strong> nothing happens. If the memory is shared, their PTEs still map the frame, which stays allocated because it is still in use.</p>
<p>The <code>madvise</code> variants look gentler but cost a shootdown too:</p>
<ul>
<li><strong><code>MADV_DONTNEED</code></strong> clears the PTEs and keeps the address range reserved. The next touch of each page then takes a page fault and gets a zeroed frame, so the process pays the shootdown now and the faults later.</li>
<li><strong><code>MADV_FREE</code></strong> leaves the pages mapped and lets the kernel take them under memory pressure. It clears each PTE's dirty bit, so that a later store shows up as the page being in use again. A stale entry with D = 1 would hide that store, so clearing D needs a flush. If the kernel does take the page, that is a second shootdown.</li>
<li><strong><code>mremap</code></strong> that moves a range clears the old addresses, which needs a flush like <code>munmap</code>.</li>
</ul>
<p>Most programs reach these calls without writing them. <code>free</code> on a large block calls <code>munmap</code>, and allocators return idle memory with <code>madvise</code> (<a href="#/mmap/malloc">Where malloc Gets Its Memory</a>).</p>

<h3 id="sec-protect">Changing Permissions: mprotect</h3>
<p><strong>Removing a permission must flush.</strong> If a thread makes a page read-only and another core still holds a writable entry, stores there keep succeeding with no fault. The program relies on the new permission from the moment <code>mprotect</code> returns, so the call waits for every acknowledgment. Garbage collectors, JIT compilers, and guard-page schemes depend on that.</p>
<p><strong>Adding a permission doesn't have to flush,</strong> as far as the architecture is concerned. The worst a stale read-only entry can do is cause one spurious fault, which drops the entry and retries. Linux's <code>mprotect</code> flushes anyway on x86. Its check treats any change to the writable, user, or no-execute bits as needing a flush, whichever way the bit moved, because one flush now is meant to avoid a spurious fault on each page and core later. The flush happens only if the PTE really changes. A page that is still shared for copy-on-write stays read-only in the PTE until the first store, so there is nothing to flush yet. For ordinary private memory, making a page read-only and then writable again costs two shootdowns, not one. The measurement at the end of this page shows both.</p>
<p>No frame changes hands in either case. <strong>Other processes</strong> are unaffected, because permissions belong to each process's own mapping. That gives a useful design: one process can map a shared region writable while another maps it read-only, set once at startup, with no <code>mprotect</code> at run time.</p>
<p>Protection keys (<code>pkey_mprotect</code> and the <code>WRPKRU</code> instruction) avoid the problem for programs that switch permissions often. The PTE holds a key number, and a per-thread register says what each key allows. Changing the register needs no PTE change and no flush. Only the initial assignment of keys to pages does. The change applies to the calling thread alone, though, so it doesn't replace <code>mprotect</code> where every thread must lose access.</p>

<h3 id="sec-cow">Fork and Copy-on-Write</h3>
<p>Copy-on-write causes shootdowns at two separate times (the mechanism is in <a href="#/demand-paging/cow">Copy-on-Write After Fork</a>).</p>
<p><strong>At the <code>fork</code>,</strong> the kernel clears the write permission in every private writable PTE of the parent, then flushes the parent's whole address space. Every core running one of the parent's threads takes a full flush. The child is new and has run nowhere, so nothing needs flushing for it. The parent's other threads never called <code>fork</code>, and they lose their entire TLB contents. Then they fault on their first store to each private page. This is why calling <code>system()</code> from a helper thread disturbs a hot thread twice.</p>
<p><strong>At a write that copies,</strong> the handler allocates a frame, copies the page, clears the old PTE, flushes that one page, and installs the new PTE. The flush is for the writer's <em>own</em> process: another of its threads may still hold a read-only entry for the old frame, and would keep reading old data after this thread's store went to the new one. The kernel clears and flushes before it installs the new PTE, so at no moment can two cores of the process use two different frames for the same address. The other process still maps the old frame with an unchanged PTE, so its cores are left alone.</p>
<p><strong>At a write with one owner left,</strong> there is nothing to copy. The kernel sets the write permission on the existing PTE and doesn't interrupt anyone. Stale read-only entries on other cores are harmless here for the reason above, and this path accepts the spurious fault.</p>
<p>In a single-threaded parent, the flushes stay on one core. In a parent with 30 threads, each copied page is a shootdown of up to 29 other cores.</p>

<h3 id="sec-swap">Eviction and Swapping Out</h3>
<p>When memory runs short, the kernel takes frames back from whoever has them, so the threads that suffer may belong to a process with nothing to do with the shortage. The steps for a dirty anonymous page are:</p>
<ol>
<li><strong>Unmap it everywhere.</strong> The reverse map leads to every PTE for the frame. Each is replaced with a swap entry, which has the present bit clear.</li>
<li><strong>Flush</strong> every core that may hold the translation, in all of those processes.</li>
<li><strong>Write the page to swap,</strong> after the flush. A store through a stale entry during or after the write would change the frame but not the copy on disk, and would be lost.</li>
<li><strong>Free the frame.</strong></li>
</ol>
<p>A shootdown per page would be ruinous, since reclaim takes pages by the thousands. Linux clears the PTEs of a whole batch, collects the target cores of all the affected processes in one mask, and sends one round of interrupts. The price of batching is precision. The batch covers unrelated addresses from several processes, so each target does a <strong>full flush</strong> rather than page-by-page invalidation. On kernels from 6.14, the mask can also include cores that ran an affected process earlier and have moved on.</p>
<p>Clean file pages follow the same steps without the write. A page-cache page that no process maps has no PTE, so evicting it needs no shootdown at all. A program that uses <code>read</code> rather than <code>mmap</code> for bulk files keeps its page cache cheap to evict.</p>
<p>Clearing accessed bits to see which pages are in use costs no shootdown on x86, for the reason in <a href="#/page-replacement/eviction">Evicting Pages</a>. When the evicted page is needed again, the fault maps it into an empty PTE, which needs no flush. The thread waits for the disk instead.</p>

<h3 id="sec-migrate">Page Migration</h3>
<p>Migration moves a page to another frame while the program runs. The virtual address stays the same and only the frame number changes. A stale entry would send some cores to the old frame and others to the new one, so the page must be unreachable during the copy:</p>
<ol>
<li><strong>Replace every PTE</strong> for the frame, in all processes, with a migration entry (present bit clear).</li>
<li><strong>Flush</strong> all cores that may hold the translation.</li>
<li><strong>Copy</strong> the 4 KB, or the 2 MB of a huge page.</li>
<li><strong>Install the new PTEs.</strong> The old entries were not present, so no flush is needed.</li>
</ol>
<p>The interrupt isn't the worst part. A thread that touches the page between steps 1 and 4 takes a page fault and <strong>waits in the kernel</strong> until the move is finished. For a huge page, that includes copying 2 MB. A low-latency thread that only spins on user memory can end up asleep in the kernel because of a decision made elsewhere.</p>
<p>Several parts of Linux migrate pages:</p>
<ul>
<li><strong>Automatic NUMA balancing</strong> moves pages toward the socket that uses them. To find out who that is, it periodically makes a range of a process's pages inaccessible, which changes PTEs and costs a flush. Each thread's next touch then takes a fault that records its node. If the page is remote, the kernel may then migrate it. That needs another flush only if some core can still use the old mapping, for example in another process that shares the page. The scan costs shootdowns and faults even when nothing moves. It only runs on machines with more than one NUMA node.</li>
<li><strong>Compaction</strong> moves pages together to create contiguous free memory for huge pages. It runs in the background and also inside allocations that need a large block.</li>
<li><strong>Explicit requests:</strong> <code>move_pages</code>, <code>migrate_pages</code>, and moving a task between cpusets with memory migration on.</li>
</ul>
<p><code>mlock</code> doesn't stop any of this. It guarantees that a page stays in memory, not that it stays in the same frame. Compaction skips locked pages only when <code>vm.compact_unevictable_allowed</code> is 0, and the default is 1 except on real-time kernels.</p>

<h3 id="sec-thp">Huge Page Collapse and Split</h3>
<p><code>khugepaged</code> looks for 512 small pages that could become one 2 MB page. It allocates the huge page, clears the page-directory entry that pointed at the page table, flushes the 2 MB range, copies the pages, and installs the huge entry. The flush covers more than 33 pages, so the process's cores do a full one. The kernel also sends every online core, isolated or not, an empty interrupt whose only purpose is to make sure that no code is still walking the page table being removed. During the copy, threads that touch the range wait.</p>
<p>A <strong>split</strong> goes the other way, for example when a program unmaps or protects 4 KB in the middle of a huge page. The 2 MB entry is invalidated on every core of the process, then replaced with 512 small ones. After that, the range needs up to 512 TLB entries instead of one, so the program keeps paying after the shootdown is over.</p>
<p>Both are properties of <em>transparent</em> huge pages. Pages from the reserved pool (<code>MAP_HUGETLB</code>) are never collapsed, split, or swapped, and NUMA balancing leaves them alone.</p>

<h3 id="sec-files">Shared Files: Writeback and Truncation</h3>
<p><strong>Writeback.</strong> A program that writes to a file through <code>MAP_SHARED</code> makes no system call per write, but the kernel must learn which pages are dirty. Before writing a dirty page to disk, it clears the dirty and write bits in every PTE for that page, in every process, and flushes. The next store then faults, which marks the page dirty again. So a memory-mapped log on a disk file system gets a periodic shootdown followed by a write fault on each page still in use. The fault can also wait for the file system. By default, dirty data is written back once it is about 30 seconds old, so the stall comes at an interval that is easy to miss in a short test.</p>
<p>Files on <code>tmpfs</code>, which includes <code>/dev/shm</code>, have no disk to write back to and avoid this entirely. They can still be swapped out, unless they are locked.</p>
<p><strong>Truncation.</strong> Shrinking a file with <code>ftruncate</code>, or freeing part of it with <code>fallocate</code> hole punching or <code>MADV_REMOVE</code>, removes the pages from every process that maps them. Unlike <code>munmap</code>, this reaches into other address spaces. A process that shrinks a shared segment interrupts every process using it, and a later access past the new end of the file is a <code>SIGBUS</code>.</p>

<h3 id="sec-kernel">Kernel Mappings</h3>
<p>Kernel mappings appear in every process's page table, so removing one can leave a stale entry on any core. The kernel interrupts all of them. It doesn't matter that a core is isolated or that its thread hasn't made a system call for hours.</p>
<p>The usual source is <code>vfree</code>, which releases memory that the kernel had mapped at contiguous virtual addresses. It backs module code, BPF programs, kernel thread stacks on many configurations, and large driver buffers. Linux doesn't flush for each one. It lets the freed ranges pile up and purges them together, once they reach 32 MB times a logarithmic factor of the core count. That factor is 7 on a 64-core machine, so the limit there is 224 MB. The result is a rare flush of every core that lines up with nothing the application did.</p>
<p>Other all-core interrupts have the same effect on a victim without being TLB shootdowns. Rewriting kernel code, as happens when someone turns on certain tracepoints or loads a BPF program, makes every core synchronize its instruction stream. <code>membarrier</code> in its expedited form interrupts the cores running the calling process. The next page shows how to tell them apart.</p>

<h3 id="sec-measured">Measured: Same Process or Another</h3>
<p>A small test program shows the difference. A <strong>victim</strong> thread pinned to one core does nothing but read the time-stamp counter in a loop, without system calls, and logs every gap longer than 1 µs:</p>
<pre><code>uint64_t last = __rdtsc();
while (!atomic_load_explicit(&amp;stop, memory_order_relaxed)) {
  uint64_t now = __rdtsc();
  if (now - last &gt; threshold)        <span class="cm">// the core was doing something else</span>
    log_gap(last, now);
  last = now;
}</code></pre>
<p>A <strong>caller</strong> on another physical core changes a 64 KB mapping (16 pages) every 150 µs, 3,000 times per run. It is either a second thread of the victim's process or a separate process. A call counts as a hit if a gap overlaps it. The two values in each cell are two separate passes:</p>
<div class="tbl"><table>
<tr><th>Caller</th><th>Operation</th><th>Calls that hit the victim (%)</th><th>Victim's median gap (µs)</th><th>Caller's median call time (µs)</th></tr>
<tr><td>Same process</td><td>None, just spins 15 µs (background)</td><td>14.8, 5.2</td><td></td><td></td></tr>
<tr><td>Same process</td><td><code>munmap</code></td><td>100, 100</td><td>7.0, 4.7</td><td>26.5, 19.2</td></tr>
<tr><td>Same process</td><td><code>madvise(MADV_DONTNEED)</code></td><td>100, 100</td><td>6.5, 4.8</td><td>21.9, 14.1</td></tr>
<tr><td>Same process</td><td><code>mprotect</code> to read-only</td><td>100, 100</td><td>4.4, 5.1</td><td>12.3, 14.1</td></tr>
<tr><td>Same process</td><td><code>mprotect</code> back to writable</td><td>100, 100</td><td>4.3, 5.0</td><td>11.7, 15.3</td></tr>
<tr><td>Same process</td><td><code>fork</code>, child exits at once</td><td>100, 100</td><td>2.6, 2.6</td><td>361, 357</td></tr>
<tr><td>Other process</td><td>None, just spins 15 µs (background)</td><td>5.7, 9.1</td><td></td><td></td></tr>
<tr><td>Other process</td><td><code>munmap</code>, private memory</td><td>6.8, 6.1</td><td></td><td>15.9, 11.8</td></tr>
<tr><td>Other process</td><td><code>munmap</code>, memory shared with the victim</td><td>6.4, 10.7</td><td></td><td>12.6, 14.9</td></tr>
<tr><td>Other process</td><td><code>MADV_REMOVE</code>, memory shared with the victim</td><td>98.1, 99.7</td><td>4.8, 4.4</td><td>39.0, 35.3</td></tr>
</table></div>
<p>Within the process, every call reached the victim, including the <code>mprotect</code> that only added a permission. From another process, <code>munmap</code> stayed at the background level even when the two shared the memory. <code>MADV_REMOVE</code> on the same shared memory acts on the frames, so it reached across.</p>
<p>The hit rates are the result here, not the times. The machine is a laptop (Core i7-8565U) running Linux 6.18 inside a Hyper-V virtual machine (WSL 2). There, Linux asks the hypervisor to flush the other virtual CPUs instead of sending its own interrupts, so the <code>TLB</code> row of <code>/proc/interrupts</code> stays at 0, and each gap includes trips through the hypervisor. The background hits come from other activity on the laptop. On a server without virtualization, expect the same pattern with shorter times.</p>
<p class="refs">References: Linux kernel source, mainline 7.4: <code>mm/rmap.c</code>, <code>mm/migrate.c</code>, <code>mm/memory.c</code>, <code>mm/mprotect.c</code>, <code>mm/madvise.c</code>, <code>mm/khugepaged.c</code>, <code>mm/vmalloc.c</code>, <code>mm/mmap.c</code>, <code>arch/x86/mm/tlb.c</code>, <code>arch/x86/include/asm/tlbflush.h</code>, <code>arch/x86/hyperv/mmu.c</code> (6.18) · Linux documentation, <code>admin-guide/sysctl/vm.rst</code> · Linux man pages: <code>madvise(2)</code>, <code>mlock(2)</code>, <code>mprotect(2)</code>, <code>pkeys(7)</code> · Measurements: GCC 15.2, Ubuntu on WSL 2, Linux 6.18.58</p>`,
  practice: {
    guided: [
      {
        q: String.raw`<p>How many <em>other</em> cores does each of these six events interrupt for a TLB flush?</p><p>Given:</p><ul><li>A 32-core Intel server (cores 0 to 31, SMT off, bare metal) running Linux 6.12, where a core leaves a process's CPU mask as soon as it switches away</li><li>Three processes, every thread pinned to its own core and running user code there:<ul><li>Feed handler: 2 threads, on cores 2 and 3</li><li>Strategy: 3 threads, on cores 4, 5, and 6</li><li>Logger: 1 thread, on core 7</li></ul></li><li>All three map one <code>tmpfs</code> segment with <code>MAP_SHARED</code>, and all its pages are present in all three page tables</li><li>All other cores are in kernel idle, not running any of these processes. None of the three processes has a page table loaded there, and no other process matters</li><li>The kernel thread in event 5 runs on core 0, and so does the purge in event 6</li></ul><p>Events:</p><ol><li>The strategy thread on core 5 calls <code>munmap</code> on 40 private pages</li><li>The logger calls <code>munmap</code> on the shared segment</li><li>The strategy thread on core 4 calls <code>mprotect</code> to make a present, read-only page writable. The page is anonymous memory that was never shared through <code>fork</code></li><li>The feed handler thread on core 2 calls <code>fork</code></li><li>Compaction migrates one page of the shared segment</li><li>The kernel purges freed <code>vmalloc</code> ranges</li></ol>`,
        a: String.raw`<ol class="steps"><li><strong>Strategy's <code>munmap</code>: 2 cores.</strong> It changes only the strategy's page table. The threads on cores 4 and 6 use it, so both are interrupted. With 40 pages, above the limit of 33, each does a full flush of the process's entries instead of page-by-page invalidation. The number of cores is the same either way.</li><li><strong>Logger's <code>munmap</code>: 0 cores.</strong> The segment is shared, but the logger clears only its own PTEs, and its only thread runs on the calling core. The other two processes keep their mappings and their TLB entries, which remain correct.</li><li><strong><code>mprotect</code> adding write permission: 2 cores.</strong> The architecture would allow skipping the flush. Since the page has a single owner, Linux sets the writable bit in the PTE right away, and on x86 it flushes on any change of that bit. Cores 5 and 6 are interrupted. If the page were still shared for copy-on-write, the PTE would stay read-only for now and nobody would be.</li><li><strong><code>fork</code>: 1 core.</strong> The feed handler's private writable pages become read-only, so its other thread, on core 3, must drop its writable entries. The child hasn't run anywhere yet.</li><li><strong>Migration: 6 cores.</strong> The frame is about to change, and all three processes map it. The reverse map leads to all three PTEs, so the targets are all the cores running them.<div class="math chain"><span>\(\displaystyle N = 2\ \text{cores} + 3\ \text{cores} + 1\ \text{core} \)</span><span>\(\displaystyle = \mathbf{6}\ \textbf{cores} \)</span></div></li><li><strong>Kernel purge: 31 cores.</strong> Kernel mappings are in every page table, so every core except the one doing the purge is interrupted, idle ones included.<div class="math chain"><span>\(\displaystyle N = 32\ \text{cores} - 1\ \text{core} \)</span><span>\(\displaystyle = \mathbf{31}\ \textbf{cores} \)</span></div></li></ol><p>Splitting the program into processes removes events 1 to 4 as a danger to the <em>other</em> processes. It does nothing about events 5 and 6.</p>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>An order gateway appends each order to an audit log through a memory-mapped file. The hot thread stalls for tens of microseconds, sometimes for milliseconds, in bursts roughly every 30 seconds. What is happening, why don't its precautions help, and how would you fix it?</p><p>Given:</p><ul><li>The log is a preallocated, circular file on an NVMe drive with ext4, mapped with <code>MAP_SHARED</code>. The hot thread writes through all of it about once per second and then starts over</li><li>At startup the process writes one byte to every page of the mapping and calls <code>mlockall(MCL_CURRENT | MCL_FUTURE)</code></li><li>The hot thread is pinned to an isolated core and makes no system calls. A housekeeping thread of the same process runs on another core</li><li>The machine has plenty of free memory, and the kernel's writeback settings are the defaults</li><li>The log must survive a crash of the process. It need not survive a power failure</li></ul>`,
        a: String.raw`<p><strong>The cause is writeback of the mapped file.</strong> The hot thread's stores make file pages dirty. The kernel writes dirty data back once it is about 30 seconds old, which matches the interval. For each dirty page it:</p><ol class="steps"><li><strong>Clears the dirty and write bits</strong> in the PTE, so that it can tell whether the page is written again.</li><li><strong>Shoots down the translation</strong> on the hot thread's core. A stale entry with D = 1 and write permission would let stores through unnoticed, and they might never reach the disk. The hot thread takes an interrupt.</li><li><strong>Writes the page to the drive.</strong></li></ol><p>The hot thread's next store to such a page then takes a <strong>write fault</strong>. Because it comes back to every page within about a second, each round of writeback is followed by a burst of these faults. They are usually the longer stall. The handler calls into ext4 to make the page writable again, and it may have to wait for a journal operation or, on storage that needs the page to stay unchanged during the write, for the write itself. That explains the millisecond cases.</p><p><strong>Why the precautions don't help:</strong></p><ul><li><strong>Touching every page at startup</strong> removes the first-touch faults. These faults are new, created by each round of writeback.</li><li><strong><code>mlockall</code></strong> keeps the pages in memory. It doesn't keep the PTEs unchanged, so the kernel may still write-protect them.</li><li><strong>The isolated core</strong> keeps other tasks away. A shootdown is addressed to any core running the process, isolated or not.</li></ul><p><strong>Fix.</strong> Take the file system out of the hot thread's path. The hot thread writes records to a ring buffer in shared memory on <code>tmpfs</code> or in huge pages, which has no writeback, and a logger drains it to the file with <code>write</code>. The ring is a named shared segment, so the records survive a crash of the gateway, and a restarted logger can drain what is left. That meets the requirement as given. If the log had to survive a power failure, the logger would also need <code>fdatasync</code>, and orders would have to wait for it or go out before they are durable.</p><p>The logger should be a separate process. If it were a thread, its own <code>free</code> and <code>munmap</code> calls would interrupt the hot core. Raising the writeback age only makes the stalls rarer and larger.</p><p><strong>To confirm it before changing anything,</strong> record the <code>exceptions:page_fault_user</code> tracepoint on the hot core and check that the faulting addresses lie in the log mapping, and that they follow <code>writeback</code> tracepoints for the same file.</p>`
      }
    ]
  }
}
], "tlb-shootdowns");
