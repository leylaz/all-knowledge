/* Page of the region C++ Memory and Ownership (cppm), registered with addPages().
   Inside the Allocator: glibc 2.43 chunk headers, bins, and the malloc and free paths.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppm", [
{
  id: "cpp-malloc",
  region: "cppm",
  title: "Inside the Allocator",
  sections: [
    { id: "chunks", label: "The Chunk Header" },
    { id: "free-chunks", label: "Free Chunks Hold Their Own Links" },
    { id: "bins", label: "The Bins" },
    { id: "versions", label: "What Changed in Recent glibc Releases" },
    { id: "malloc-path", label: "What malloc Searches" },
    { id: "free-path", label: "What free Does" }
  ],
  body: `
<p><code>operator new</code> calls <code>malloc</code> (<a href="#/cpp-heap/new">From new to malloc and Back</a>), and this page shows what <code>malloc</code> does with the request. It covers glibc's allocator (ptmalloc) in full detail, because its data structures explain both its speed when it is fast and its latency spikes when it is not. Every allocator number is for <strong>glibc 2.43</strong>, the version installed here, read from <code>malloc/malloc.c</code> at the <code>glibc-2.43</code> tag and confirmed by small C programs that read chunk headers, call <code>malloc_usable_size</code> and <code>malloc_info</code>, and trace system calls with <code>strace</code>. glibc 2.43 changed two numbers most references still quote (the tcache now holds 16 chunks per size, and fastbins are gone), so <a href="#/cpp-malloc/versions">the version notes</a> list what moved and when. The next page, <a href="#/cpp-heap-growth">Heap Growth and the Hot Path</a>, covers what happens when no free chunk fits.</p>

<h3 id="sec-chunks">The Chunk Header</h3>
<p><code>free(p)</code> gets nothing but an address, so the allocator must recover the block's size from the address alone. ptmalloc's answer is to put the size in the 8 B immediately below every pointer it returns. The unit it manages is a <em>chunk</em>: a header plus the user's bytes, where "chunk" names the header address and "mem" the pointer the user sees, 16 B later. <code>malloc/malloc.c</code> declares the header as a struct whose fields overlay the start of the chunk:</p>
<pre><code>struct malloc_chunk {                      <span class="cm">// glibc 2.43 malloc/malloc.c</span>
  size_t mchunk_prev_size;  <span class="cm">// size of the previous chunk, only meaningful if it is free</span>
  size_t mchunk_size;       <span class="cm">// this chunk's size in bytes, low 3 bits are flags</span>
  struct malloc_chunk* fd;  <span class="cm">// free chunks only: next chunk in the bin</span>
  struct malloc_chunk* bk;  <span class="cm">//                    previous chunk in the bin</span>
  struct malloc_chunk* fd_nextsize; <span class="cm">// free large chunks only: next smaller size</span>
  struct malloc_chunk* bk_nextsize; <span class="cm">//                         next larger size</span>
};</code></pre>
<p>Every chunk size is a multiple of 16 B, because glibc's <code>MALLOC_ALIGNMENT</code> on x86-64 is 16 B (twice <code>sizeof(size_t)</code>, and the alignment of <code>long double</code> and SSE types, so any object type fits). A multiple of 16 always has its low 4 bits clear, and glibc spends three of them on flags:</p>
<div class="tbl"><table>
<tr><th>Bit of the size field</th><th>Name</th><th>Meaning when set</th><th>Why the allocator needs it</th></tr>
<tr><td>bit 0 (0x1)</td><td><code>PREV_INUSE</code> (P)</td><td>The chunk just below this one in memory is in use (or sits in a tcache)</td><td><code>free</code> reads it to decide whether it can merge backward, and only then trusts <code>prev_size</code></td></tr>
<tr><td>bit 1 (0x2)</td><td><code>IS_MMAPPED</code> (M)</td><td>The chunk is its own <code>mmap</code> mapping</td><td><code>free</code> must <code>munmap</code> it instead of binning it, and the other bits are ignored</td></tr>
<tr><td>bit 2 (0x4)</td><td><code>NON_MAIN_ARENA</code> (A)</td><td>The chunk belongs to a thread arena, not the main arena</td><td><code>free</code> must find and lock the right arena (see <a href="#/cpp-heap-growth/arenas">Arenas</a>)</td></tr>
</table></div>
<p>The size of a chunk for a request of <code>req</code> bytes is <code>(req + 8 + 15) &amp; ~15</code>, with a minimum of 32 B (glibc's <code>request2size</code>). Only 8 B are added, not 16, and the reason is the cleverest trick in the layout: the <code>prev_size</code> field of the <em>next</em> chunk is only read when this chunk is free, so while this chunk is in use its last 8 B can hold user data. A 32 B chunk therefore serves up to 24 B: 8 B of size field, 16 B of its own space, and 8 B borrowed from the neighbour's <code>prev_size</code>. The experiment confirmed it: after <code>memset(a, 0xAB, 24)</code> on <code>a = malloc(24)</code>, the next chunk's <code>prev_size</code> slot read <code>0xabababababababab</code> while its size field (<code>0x21</code>, size 32 with P set) was untouched.</p>
<p>The minimum of 32 B comes from free chunks, not allocated ones. A chunk must be able to go on a doubly linked free list, so it needs room for the size field, <code>fd</code> and <code>bk</code>, plus the footer that lives in the next chunk's <code>prev_size</code>. glibc defines <code>MIN_CHUNK_SIZE</code> as <code>offsetof(struct malloc_chunk, fd_nextsize)</code>, which is 32 B on 64-bit, already a multiple of 16. So <code>malloc(0)</code>, <code>malloc(1)</code> and <code>malloc(24)</code> all take 32 B. You can watch this with a few lines that read the header (run it without ASan, which replaces <code>malloc</code>):</p>
<pre><code>[[gnu::noinline]] static std::size_t header(void* p) {   <span class="cm">// the 8 B just below the pointer</span>
  std::size_t h;
  std::memcpy(&amp;h, static_cast&lt;char*&gt;(p) - 8, sizeof h);
  return h;
}
int main() {
  for (std::size_t req : {1, 24, 25, 1000, 200000}) {
    void* p = std::malloc(req);
    std::size_t h = header(p);
    std::printf("malloc(%6zu): chunk %6zu B  usable %6zu B  P=%zu M=%zu A=%zu\\n",
                req, h &amp; ~std::size_t{7}, malloc_usable_size(p), h &amp; 1, (h &gt;&gt; 1) &amp; 1, (h &gt;&gt; 2) &amp; 1);
    std::free(p);
  }
}
<span class="cm">// glibc 2.43 output:</span>
<span class="cm">// malloc(     1): chunk     32 B  usable     24 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(    24): chunk     32 B  usable     24 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(    25): chunk     48 B  usable     40 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(  1000): chunk   1008 B  usable   1000 B  P=1 M=0 A=0</span>
<span class="cm">// malloc(200000): chunk 200688 B  usable 200680 B  P=0 M=1 A=0</span></code></pre>
<p>Consecutive <code>malloc(24)</code> calls on a fresh heap returned addresses exactly 32 B apart, and every pointer was 16 B aligned. The 200,000 B request crossed the <a href="#/cpp-heap-growth/mmap">mmap threshold</a>, so it has the M bit and a page-rounded size.</p>
<div class="tbl"><svg viewBox="0 0 700 260" style="min-width:560px" role="img" aria-label="Two views of the same 48 byte chunk returned by malloc(40). On the left, in use: the prev_size word at the chunk address belongs to the previous chunk, the size word holds 48 with flag bits A, M and P, and the pointer malloc returns is 16 bytes in, followed by 32 bytes of user data and then the next chunk's prev_size word, which also holds user data, for 40 usable bytes. The next chunk's size word has P equal to 1. On the right, free: the same size word, then fd and bk pointers where the user data was, 16 bytes unused (fd_nextsize and bk_nextsize, used only in large chunks), then the next chunk's prev_size word holding 48 as a footer, and the next chunk's size word with P equal to 0." style="max-width:700px">
<g style="fill:var(--surface);stroke:var(--muted);stroke-width:1.2;stroke-dasharray:4 3">
<rect x="110" y="40" width="200" height="26"/><rect x="460" y="40" width="200" height="26"/>
</g>
<g style="fill:var(--surface);stroke:var(--muted);stroke-width:1.2">
<rect x="110" y="66" width="200" height="26"/><rect x="460" y="66" width="200" height="26"/>
<rect x="110" y="222" width="200" height="26"/><rect x="460" y="222" width="200" height="26"/>
<rect x="460" y="144" width="200" height="52" style="stroke-dasharray:4 3"/>
</g>
<g style="fill:var(--trace-soft);stroke:var(--trace);stroke-width:1.5">
<rect x="110" y="92" width="200" height="104"/><rect x="110" y="196" width="200" height="26"/>
<rect x="460" y="92" width="200" height="26"/><rect x="460" y="118" width="200" height="26"/>
<rect x="460" y="196" width="200" height="26"/>
</g>
<g style="fill:var(--ink);font-size:12px;text-anchor:middle">
<text x="210" y="24" style="font-weight:600">In use: malloc(40), 48 B chunk</text>
<text x="560" y="24" style="font-weight:600">Free, in a small bin</text>
<text x="210" y="57" style="fill:var(--muted)">prev_size (previous chunk's data)</text>
<text x="210" y="83" style="font-family:var(--mono)">size = 48 | A | M | P</text>
<text x="210" y="140">user data</text><text x="210" y="156" style="fill:var(--muted)">32 B</text>
<text x="210" y="213">last 8 B of user data</text>
<text x="210" y="239" style="font-family:var(--mono)">next size | P = 1</text>
<text x="560" y="57" style="fill:var(--muted)">prev_size (previous chunk's data)</text>
<text x="560" y="83" style="font-family:var(--mono)">size = 48 | A | 0 | P</text>
<text x="560" y="109" style="font-family:var(--mono)">fd: next chunk in bin</text>
<text x="560" y="135" style="font-family:var(--mono)">bk: previous chunk in bin</text>
<text x="560" y="166" style="fill:var(--muted)">unused here</text><text x="560" y="182" style="fill:var(--muted)">(fd_nextsize, bk_nextsize if large)</text>
<text x="560" y="213" style="font-family:var(--mono)">footer: prev_size = 48</text>
<text x="560" y="239" style="font-family:var(--mono)">next size | P = 0</text>
</g>
<g style="fill:var(--muted);font-size:11px;text-anchor:end;font-family:var(--mono)">
<text x="104" y="57">chunk</text><text x="104" y="83">chunk+8</text><text x="104" y="109">mem = chunk+16</text><text x="104" y="213">next chunk</text><text x="104" y="239">next+8</text>
<text x="454" y="57">chunk</text><text x="454" y="83">chunk+8</text><text x="454" y="109">chunk+16</text><text x="454" y="135">chunk+24</text><text x="454" y="213">next chunk</text><text x="454" y="239">next+8</text>
</g>
<path d="M318,92 h6 v130 h-6" style="fill:none;stroke:var(--trace);stroke-width:1.2"/>
<g style="fill:var(--muted);font-size:11px">
<text x="330" y="150">40 B usable:</text><text x="330" y="164">32 B + the next</text><text x="330" y="178">chunk's prev_size</text>
</g>
</svg></div>
<p>The same 48 B change meaning when the chunk is freed. The pointers live where the user's data was, and the footer lives in the next chunk's <code>prev_size</code>, which is free to use because this chunk no longer holds data. The next chunk's P bit records which view applies. Tcache chunks keep P = 1 and hold only a next pointer and a key.</p>

<h3 id="sec-free-chunks">Free Chunks Hold Their Own Links</h3>
<p>An allocator needs lists of free blocks, and the lists need nodes. Allocating separate nodes would need an allocator, so ptmalloc stores the list pointers inside the free blocks themselves: once a chunk is free, its user bytes belong to nobody, and the first 16 B after the header become <code>fd</code> and <code>bk</code>. This costs no memory at all, and it is the reason a chunk can never be smaller than 32 B. Large free chunks also use the next 16 B for <code>fd_nextsize</code> and <code>bk_nextsize</code>, a second list that links only the first chunk of each distinct size in a large bin, so a best-fit search skips runs of equal sizes.</p>
<p>The <em>boundary tag</em> is the other half of the design, an idea from Knuth that CS:APP describes for explicit free lists. When a chunk is freed, the allocator wants to merge it with a free neighbour so that free space does not splinter. The neighbour above is easy: its header is at <code>chunk + size</code>. The neighbour below is the problem, since nothing in this chunk says where it starts. So a free chunk writes its size a second time at its end, in the next chunk's <code>prev_size</code>, and clears the P bit in the next chunk's size field. When <code>free</code> sees P clear, it reads <code>prev_size</code> and steps back that far to the start of the free neighbour. An in-use chunk doesn't need a footer, because nobody will ever merge into it, so the footer exists only in free chunks and the space goes to user data otherwise. The experiment showed the whole mechanism: freeing a 2,000 B block changed its upper neighbour's size field from <code>0x7e1</code> to <code>0x7e0</code> (P cleared) and wrote 2,016, the freed chunk's size, into the neighbour's <code>prev_size</code>.</p>
<p>The tcache (next section) uses an even smaller overlay: a singly linked <code>next</code> pointer at the user address, and a <code>key</code> word after it that marks "this chunk is in a tcache" so that a second <code>free</code> of the same pointer is caught (<code>free(): double free detected in tcache 2</code>). Since glibc 2.32 the stored <code>next</code> is mangled by <em>safe-linking</em>: glibc stores <code>(address_of_the_field &gt;&gt; 12) ^ next</code>, so a heap overflow that overwrites the field with a plain address produces, in 15 cases out of 16, a misaligned pointer that the next <code>malloc</code> rejects (<code>malloc(): unaligned tcache chunk detected</code>). Doubly linked bins get a different check: before unlinking a chunk, glibc verifies <code>p-&gt;fd-&gt;bk == p</code> and <code>p-&gt;bk-&gt;fd == p</code>, and that the chunk's size equals the next chunk's <code>prev_size</code>. These checks exist because the allocator's metadata sits right next to user data, where any buffer overrun can corrupt it.</p>

<h3 id="sec-bins">The Bins</h3>
<p>A free list is only useful if the allocator can find a chunk of the right size without walking everything, so ptmalloc keeps many lists, each for a size range, called <em>bins</em>. In glibc 2.43 there are two layers: a per-thread cache that needs no lock, and per-arena bins behind the arena's mutex.</p>
<div class="tbl"><table>
<tr><th>Bin type (glibc 2.43)</th><th>How many</th><th>Chunk sizes it holds</th><th>List shape and order</th><th>Lock</th></tr>
<tr><td>tcache, small</td><td>64 per thread</td><td>One exact size each: 32 B, 48 B, ... 1,040 B (requests up to 1,032 B)</td><td>Singly linked, LIFO, at most 16 chunks per bin by default (<code>glibc.malloc.tcache_count</code>)</td><td>None, thread-local</td></tr>
<tr><td>tcache, large</td><td>12 more per thread, off by default</td><td>Power-of-two size buckets above 1,040 B, up to 4 MiB, enabled by raising <code>glibc.malloc.tcache_max</code></td><td>Kept sorted by size, a hit needs an exact size match</td><td>None</td></tr>
<tr><td>Unsorted bin</td><td>1 per arena (bin 1)</td><td>Any size: freed large chunks and split remainders</td><td>Doubly linked queue, each chunk gets one chance to be reused before it is sorted</td><td>Arena mutex</td></tr>
<tr><td>Small bins</td><td>62 per arena (bins 2 to 63)</td><td>One exact size each: 32 B, 48 B, ... 1,008 B</td><td>Doubly linked, freed at the front, taken from the back (FIFO)</td><td>Arena mutex</td></tr>
<tr><td>Large bins</td><td>63 per arena (bins 64 to 126)</td><td>A size range each, 1,024 B and up (table below)</td><td>Doubly linked, sorted largest first, plus the <code>fd_nextsize</code> skip list</td><td>Arena mutex</td></tr>
</table></div>
<p>The small bins need no searching, since every chunk in a bin fits exactly. Large chunks vary too much for one bin per size, so the large bins widen geometrically, following <code>largebin_index_64</code> in <code>malloc.c</code>. Ranges computed from the macro (chunk sizes, inclusive):</p>
<div class="tbl"><table>
<tr><th>Large bins</th><th>Count</th><th>Width of each bin</th><th>Chunk sizes covered</th></tr>
<tr><td>64 to 96</td><td>33</td><td>64 B</td><td>1,024 B to 3,135 B</td></tr>
<tr><td>97 to 111</td><td>15</td><td>512 B (bin 97 is 3,136 B to 3,583 B)</td><td>3,136 B to 10,751 B</td></tr>
<tr><td>112 to 119</td><td>8</td><td>4 KiB (bin 112 is 10,752 B to 12,287 B)</td><td>10,752 B to 40,959 B</td></tr>
<tr><td>120 to 123</td><td>4</td><td>32 KiB (bin 120 is 40,960 B to 65,535 B)</td><td>40,960 B to 163,839 B</td></tr>
<tr><td>124 to 125</td><td>2</td><td>256 KiB (bin 124 is 163,840 B to 262,143 B)</td><td>163,840 B to 524,287 B</td></tr>
<tr><td>126</td><td>1</td><td>Unbounded</td><td>524,288 B and up</td></tr>
</table></div>
<p>The irregular edges are slop in the index macro that <code>malloc.c</code> admits to: bin 120 is reached both by the 4 KiB series and the 32 KiB series. <code>malloc_info</code> confirmed the boundaries on a live heap: after freeing separated chunks of 1,104 B and 1,136 B they shared one bin, 3,120 B and 3,136 B landed in different bins, as did 10,736 B and 10,752 B, and 40,960 B, 45,056 B and 60,000 B all sat in one bin. That gives 1 + 62 + 63 = 126 bins in use out of <code>NBINS</code> = 128 (bin 0 doesn't exist and bin 127 is never indexed). A 128-bit <code>binmap</code> marks non-empty bins so the search can skip empty ones a word at a time.</p>
<p>The tcache numbers come straight from the source: <code>TCACHE_SMALL_BINS</code> = 64, and bin <em>i</em> holds chunks of 32 + 16<em>i</em> bytes, so the last small bin holds 1,040 B chunks, which serve requests of up to 1,032 B. Freeing 20 separated 24 B blocks left exactly 16 of them looking "in use" to the arena (their neighbour's P bit stayed set, the tcache signature) and 4 in the 32 B small bin, and running the same program with <code>GLIBC_TUNABLES=glibc.malloc.tcache_count=7</code> moved the split to 7 and 13. The tcache itself is a 768 B chunk (<code>uint16_t num_slots[76]</code> plus 76 pointers), allocated lazily, usually by a thread's first <code>free</code> of a tcache-sized chunk (or by a <code>malloc</code> that finds same-size chunks to stash).</p>

<h3 id="sec-versions">What Changed in Recent glibc Releases</h3>
<p>Most descriptions of ptmalloc, including CS:APP-era material and many interview answers, describe an older glibc. The changes that matter, each checked against the <code>malloc.c</code> of the release or its <code>NEWS</code> entry:</p>
<div class="tbl"><table>
<tr><th>glibc release</th><th>Change</th><th>What it means for a program</th></tr>
<tr><td>2.26 (2017)</td><td>Per-thread tcache added: 64 bins, 7 chunks each</td><td>Most small <code>malloc</code>/<code>free</code> pairs stop taking the arena lock</td></tr>
<tr><td>2.29</td><td>The tcache <code>key</code> field for double-free detection</td><td>A same-thread double free aborts instead of corrupting the list</td></tr>
<tr><td>2.32</td><td>Safe-linking: single-list <code>next</code> pointers stored as <code>(pos &gt;&gt; 12) ^ ptr</code></td><td>Overwritten list pointers are detected, at the cost of a shift and an XOR per operation</td></tr>
<tr><td>2.34</td><td><code>__malloc_hook</code> and the other hooks removed</td><td>Interposition needs a replacement <code>malloc</code> or <code>operator new</code>, not hooks</td></tr>
<tr><td>2.41</td><td>Freed small chunks go straight to their small bin instead of the unsorted bin</td><td>Less sorting work in later <code>malloc</code> calls</td></tr>
<tr><td>2.42</td><td>Large tcache bins (above 1,040 B, up to 4 MiB) behind the <code>glibc.malloc.tcache_max</code> tunable, and a faster small-size tcache path</td><td>Large blocks can be cached per thread, but only if you raise the tunable</td></tr>
<tr><td>2.43 (installed)</td><td>Fastbins removed, and <code>TCACHE_FILL_COUNT</code> raised from 7 to 16</td><td>No more unmerged 32 B to 128 B fastbin chunks and no <code>malloc_consolidate</code>, and the lock-free cache absorbs bursts of up to 16 frees per size</td></tr>
</table></div>
<p>Up to glibc 2.42, chunks of up to 128 B that overflowed the tcache went to the <em>fastbins</em> (an array of ten, of which the default 128 B limit used seven): singly linked LIFO lists whose chunks kept their neighbours' P bit set, so they were never merged on <code>free</code>. A large request, or a free that produced a chunk of 64 KiB or more, triggered <code>malloc_consolidate</code>, which merged every fastbin chunk at once and could take a long time on a big heap. In 2.43 the fastbin array is gone from <code>struct malloc_state</code>, <code>mallopt(M_MXFAST, ...)</code> still returns 1 but does nothing, and <code>mallinfo2().smblks</code> (fastbin chunk count) is always 0, which the experiments confirmed. Two smaller findings from the same checks: the tunable value 4,194,304 named in the 2.42 <code>NEWS</code> is silently rejected by 2.43's index check (4,194,280 works), and <code>mmap</code>ed chunks are now laid out by a helper that keeps the offset from the mapping's base in <code>prev_size</code>.</p>

<h3 id="sec-malloc-path">What malloc Searches</h3>
<p>The search order follows from cost: try the cheapest structure that can possibly have an exact fit, and only fall back to splitting, growing the heap or calling the kernel when everything cheaper has failed. In glibc 2.43 <code>malloc(n)</code> does the following, in order:</p>
<ol>
<li><strong>Size and tcache.</strong> <code>__libc_malloc</code> computes the chunk size <code>nb</code>. If <code>nb</code> is below the tcache limit (1,041 B by default) and that tcache bin is non-empty, it pops the head and returns. No lock, no atomic, a few loads and stores, because the list belongs to this thread alone.</li>
<li><strong>Pick and lock an arena.</strong> A single-threaded process uses the main arena without locking (glibc checks <code>SINGLE_THREAD_P</code>). Otherwise the thread locks the arena it is attached to.</li>
<li><strong>Exact small bin.</strong> For <code>nb</code> under 1,024 B, the small bin for that exact size is checked. On a hit glibc takes the oldest chunk and also moves up to the bin's free tcache slots worth of same-size chunks into the tcache, so the next 16 requests need no lock.</li>
<li><strong>Drain the unsorted bin.</strong> Each chunk taken off the unsorted queue is either returned (an exact fit, after first filling the tcache with exact fits) or sorted into its small or large bin. A small request may instead split the <em>last remainder</em> if it is the only unsorted chunk, which keeps runs of small allocations adjacent. This is the only place chunks enter the large bins, and it stops after 10,000 chunks.</li>
<li><strong>Best fit in the large bin.</strong> For a large request, the bin for <code>nb</code> is searched along the <code>fd_nextsize</code> list for the smallest chunk that fits. Any remainder of at least 32 B is split off and queued in the unsorted bin.</li>
<li><strong>Any larger bin.</strong> The <code>binmap</code> is scanned for the next non-empty bin, and its chunk is split the same way.</li>
<li><strong>The top chunk.</strong> The free space at the end of the heap is split if it has <code>nb</code> + 32 B.</li>
<li><strong>The kernel.</strong> Only now does <code>sysmalloc</code> run: if <code>nb</code> is at least the mmap threshold, the chunk gets its own mapping, otherwise the heap grows (see <a href="#/cpp-heap-growth/top">The Top Chunk and brk</a>).</li>
</ol>
<p>Step 8 has a consequence that surprises people: the mmap threshold is consulted only when the top chunk cannot serve the request. In the test program, <code>malloc(131049)</code> (a 131,072 B chunk, exactly at the threshold) got its own mapping as the first allocation of the process, but the same call later came from the heap, because the previous heap growth had left more than 128 KiB in the top chunk. Similarly, after <code>mallopt(M_MMAP_THRESHOLD, 64 KiB)</code>, a 100 KiB request came from a large top chunk. "Everything above 128 KiB is mmapped" is a rule of thumb, not the algorithm.</p>

<h3 id="sec-free-path">What free Does</h3>
<p><code>free</code> runs the same idea in reverse: park the chunk somewhere cheap if possible, and do the expensive merging only when it cannot. In glibc 2.43:</p>
<ol>
<li><strong>Null and sanity.</strong> <code>free(NULL)</code> returns. The chunk address must be 16 B aligned, which is the check that catches <code>delete</code> on <code>new[]</code> memory.</li>
<li><strong>tcache.</strong> If the chunk size is below the tcache limit, glibc first compares the chunk's <code>key</code> word with the process's tcache key (a match triggers the double-free scan). If the bin has a free slot, the chunk is pushed and <code>free</code> returns. The chunk stays marked in use, so it never merges with its neighbours while it sits there.</li>
<li><strong>mmapped chunk.</strong> If the M bit is set, glibc may raise the <a href="#/cpp-heap-growth/mmap">mmap threshold</a> and calls <code>munmap</code>.</li>
<li><strong>Lock the owning arena.</strong> The arena is the main arena if A is clear, otherwise the one found from the address. A chunk freed by a thread that didn't allocate it locks the allocating thread's arena.</li>
<li><strong>Merge backward.</strong> If the P bit is clear, the free chunk below is found through <code>prev_size</code>, unlinked from its bin, and absorbed.</li>
<li><strong>Merge forward, or into top.</strong> If the chunk above is the top chunk, the freed chunk simply becomes part of top. Otherwise, if the chunk above is free (its successor's P bit tells), it is unlinked and absorbed, and if it is in use its P bit is cleared.</li>
<li><strong>Bin it.</strong> The result goes to its small bin if under 1,024 B (directly, since 2.41) or to the unsorted bin otherwise, with its footer written.</li>
<li><strong>Maybe trim.</strong> If the merged chunk is at least 64 KiB (<code>ATTEMPT_TRIMMING_THRESHOLD</code>) and the top chunk has reached the trim threshold, the heap is shrunk (<a href="#/cpp-heap-growth/top">The Top Chunk and brk</a>).</li>
</ol>
<p>Steps 5 and 6 are the boundary-tag payoff: both merges are O(1) pointer arithmetic plus an unlink, with no search. The invariant they keep is that no two free chunks in the bins are ever adjacent. Tcache chunks are the deliberate exception, trading some fragmentation for a lock-free fast path.</p>

<p class="refs">References: glibc 2.43 <code>malloc/malloc.c</code> (tag glibc-2.43, with 2.39 to 2.42 compared for the version notes) and <code>NEWS</code> · Bryant &amp; O'Hallaron, <em>Computer Systems: A Programmer's Perspective</em>, 3rd ed., chapter 9 (dynamic memory allocation, boundary tags, segregated fits) · Knuth, <em>The Art of Computer Programming</em>, vol. 1, section 2.5 (boundary tags) · all code compiled with GCC 15.2 (Ubuntu 15.2.0-16ubuntu1), malloc experiments on glibc 2.43 (Ubuntu 2.43-2ubuntu2.8) with strace 6.19, timed on an Intel Core i7-8565U under WSL2 (kernel 6.18)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A replay tool keeps a symbol's trade sizes in a <code>std::list&lt;int&gt;</code>. How many heap bytes does the list really use, how does that compare with a <code>std::vector&lt;int&gt;</code> holding the same values, and what share of the list's heap bytes is the data itself?</p><p>Given:</p><ul><li>Elements: 1,000,000 <code>int</code> values of 4 B</li><li>List node (libstdc++ 15, x86-64): next pointer 8 B, previous pointer 8 B, the <code>int</code> 4 B, padded to 24 B</li><li>Allocator: glibc 2.43, chunk size = request + 8 B rounded up to a multiple of 16 B, minimum 32 B</li><li>The vector's capacity equals its size, and its one header is negligible</li><li>Count heap bytes only, not the handles</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk per node.</strong> Each node is one <code>operator new(24)</code>, which is one <code>malloc(24)</code>. Add the 8 B size field and round up to 16 B.<div class="math chain"><span>\\(\\displaystyle C = 24\\ \\text{B} + 8\\ \\text{B} \\)</span><span>\\(\\displaystyle = 32\\ \\text{B} \\)</span></div>32 B is already a multiple of 16 B and equals the minimum, so the chunk is 32 B. The last 8 B of the node use the next chunk's <code>prev_size</code> slot, which is why the overhead is 8 B and not 16 B.</li>
<li><strong>List total.</strong><div class="math chain"><span>\\(\\displaystyle H_{\\text{list}} = 1{,}000{,}000\\ \\text{nodes} \\times \\frac{32\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = \\mathbf{32{,}000{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Vector total.</strong> One contiguous buffer of the values.<div class="math chain"><span>\\(\\displaystyle H_{\\text{vec}} = 1{,}000{,}000\\ \\text{values} \\times \\frac{4\\ \\text{B}}{1\\ \\text{value}} \\)</span><span>\\(\\displaystyle = 4{,}000{,}000\\ \\text{B} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\frac{H_{\\text{list}}}{H_{\\text{vec}}} = \\frac{32{,}000{,}000\\ \\text{B}}{4{,}000{,}000\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{8} \\)</span></div></li>
<li><strong>Useful share.</strong> Of each 32 B chunk, only the 4 B <code>int</code> is data. The two pointers, the padding and the size field are overhead.<div class="math chain"><span>\\(\\displaystyle s = \\frac{4\\ \\text{B}}{32\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\mathbf{12.5\\%} \\)</span></div>A traversal also follows a dependent pointer per element, and the nodes are only adjacent if nothing else was allocated in between, so the list costs 8 times the memory and far more than 8 times the time.</li>
</ol>`
      },
      {
        q: `<p>At the end of each burst, a strategy thread frees all its working <code>Order</code> objects, then allocates the same number again for the next burst. How many of the frees, and how many of the following mallocs, take the arena lock on glibc 2.43, and how many frees took it on glibc 2.41?</p><p>Given:</p><ul><li>Objects per burst: 40, each a <code>malloc(200)</code> made by this thread</li><li>The process is multithreaded, and each freed chunk has in-use neighbours, so no merging happens</li><li>The thread's tcache bin for this size is empty when the frees start</li><li>glibc 2.43 defaults: tcache holds 16 chunks per size, no fastbins, a small-bin hit moves same-size chunks into the tcache until its bin is full</li><li>glibc 2.41 defaults: tcache holds 7 chunks per size, fastbins hold chunks of up to 128 B</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk size.</strong><div class="math chain"><span>\\(\\displaystyle C = 200\\ \\text{B} + 8\\ \\text{B} = 208\\ \\text{B} \\)</span></div>208 B is a multiple of 16 B, below the 1,040 B tcache limit and below 1,024 B, so it has a tcache bin and a small bin of its own.</li>
<li><strong>Frees on 2.43.</strong> The first 16 frees fill the tcache bin without a lock. The rest go to the arena: lock, then straight into the 208 B small bin.<div class="math chain"><span>\\(\\displaystyle F_{2.43} = 40\\ \\text{frees} - 16\\ \\text{frees} \\)</span><span>\\(\\displaystyle = \\mathbf{24}\\ \\textbf{locked frees} \\)</span></div></li>
<li><strong>Mallocs on 2.43.</strong> Mallocs 1 to 16 pop the tcache. Malloc 17 misses, locks the arena, takes one chunk from the small bin (23 left), and moves 16 more into the now-empty tcache (7 left). Mallocs 18 to 33 hit the tcache. Malloc 34 locks again, takes one (6 left) and moves the last 6. Mallocs 35 to 40 hit the tcache.<div class="math chain"><span>\\(\\displaystyle M_{2.43} = \\mathbf{2}\\ \\textbf{locked mallocs of 40} \\)</span></div></li>
<li><strong>Frees on 2.41.</strong> Only 7 fit in the tcache, and a 208 B chunk is above the 128 B fastbin limit, so every other free takes the lock.<div class="math chain"><span>\\(\\displaystyle F_{2.41} = 40\\ \\text{frees} - 7\\ \\text{frees} \\)</span><span>\\(\\displaystyle = \\mathbf{33}\\ \\textbf{locked frees} \\)</span></div>The larger default tcache in 2.43 absorbs more of a burst, but any burst longer than the bin still locks, so the burst-free design is a pool owned by the thread.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>An order book keeps price levels in a <code>std::map&lt;uint64_t, Level&gt;</code>. Estimate its heap footprint, the share that is payload, and the heap footprint of the alternative, a sorted <code>std::vector&lt;std::pair&lt;uint64_t, Level&gt;&gt;</code> with capacity equal to size.</p><p>Given:</p><ul><li>Levels: 50,000</li><li><code>Level</code>: three <code>long</code> fields, 24 B</li><li>libstdc++ 15 map node: 32 B of tree header (color, parent, left, right) plus the 8 B key and the 24 B <code>Level</code>, 64 B in total</li><li>glibc 2.43: chunk = request + 8 B rounded up to 16 B</li><li>Count heap bytes only, ignore the map and vector handles</li></ul>`,
        a: `<ol class="steps">
<li><strong>Chunk per node.</strong><div class="math chain"><span>\\(\\displaystyle C = 64\\ \\text{B} + 8\\ \\text{B} = 72\\ \\text{B} \\to 80\\ \\text{B} \\)</span></div>The 8 B header pushes a 64 B node past a 16 B boundary, so 8 B of header and 8 B of rounding are added.</li>
<li><strong>Map footprint.</strong><div class="math chain"><span>\\(\\displaystyle H_{\\text{map}} = 50{,}000\\ \\text{nodes} \\times \\frac{80\\ \\text{B}}{1\\ \\text{node}} \\)</span><span>\\(\\displaystyle = \\mathbf{4{,}000{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Payload share.</strong> The key and the <code>Level</code> are the data.<div class="math chain"><span>\\(\\displaystyle s = \\frac{8\\ \\text{B} + 24\\ \\text{B}}{80\\ \\text{B}} \\)</span><span>\\(\\displaystyle = \\frac{32\\ \\text{B}}{80\\ \\text{B}} = \\mathbf{40\\%} \\)</span></div></li>
<li><strong>Vector footprint.</strong> Each element is the 32 B pair, contiguous.<div class="math chain"><span>\\(\\displaystyle H_{\\text{vec}} = 50{,}000\\ \\text{levels} \\times \\frac{32\\ \\text{B}}{1\\ \\text{level}} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}600{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>What it means.</strong> The map uses 2.5 times the memory, and an 80 B chunk never fits a 64 B line, so each node visited touches two lines in most alignments. A lookup visits about log2(50,000) ≈ 16 nodes along dependent pointers, while a binary search of the vector touches the same number of elements but in one array that the hardware prefetcher and the L2 cache hold far better. Inserting a level into the vector moves the levels behind it, which is cheap near the top of the book, where most activity is.</li>
</ol>`
      }
    ]
  }
}
]);
