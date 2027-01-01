/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   Reading Any Size from a Fixed-Size Source: a wrapper around read_chunk.
   Code checked with GCC 15.2 and glibc 2.43 on x86-64 Linux (WSL2). Drawings
   are in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-chunk",
  region: "hotds",
  title: "Reading Any Size from a Fixed-Size Source",
  sections: [
    { id: "problem", label: "The Problem: 4096 Bytes or Nothing" },
    { id: "shape", label: "Spot the Shape" },
    { id: "simple", label: "The Simple Version: Keep Everything" },
    { id: "bound", label: "One Chunk Is Enough" },
    { id: "direct", label: "Skip the Buffer for Whole Chunks" },
    { id: "tail", label: "The Tail Goes Through the Buffer" },
    { id: "end", label: "The End of the Stream" },
    { id: "final", label: "The Final Design" },
    { id: "trace1", label: "Trace 1: Small and Large Reads" },
    { id: "trace2", label: "Trace 2: The Direct Path" },
    { id: "interview", label: "The Short Answer" }
  ],
  body: String.raw`
<p>Data often comes in pieces whose size somebody else chose: a disk block, a decompressed block, a page of a log. The code that uses it wants a 20 B header now and a 5,000 B message next. This page builds the small piece in between. It follows the <a href="#/hot-design">six steps</a>, and the result is one buffer and two numbers.</p>

<h3 id="sec-problem">The Problem: 4096 Bytes or Nothing</h3>
<p>We are given one function:</p>
<pre><code>size_t read_chunk(char* dst);   <span class="cm">// writes the next bytes of the stream to dst, returns how many</span></code></pre>
<p>It writes the next 4096 bytes of a stream. It returns less than 4096 only when the stream is ending, and 0 once nothing is left. It can't be asked for any other size, and it can't go back.</p>
<p>We have to provide this one:</p>
<pre><code>size_t read(char* out, size_t n);   <span class="cm">// writes the next n bytes to out, for any n</span></code></pre>
<p>It is called many times, with a different n each time. Together, the calls must deliver the stream exactly, with no byte skipped and none repeated. A call may return less than n only if the stream ran out.</p>

<h3 id="sec-shape">Spot the Shape</h3>
<p>A fixed 4096 comes in, and any n goes out. We are handed a call with one shape and asked for a call with another, so this is a <a href="#/hot-design/shapes">wrapper</a>. There is nothing to look up and nothing to sort. The only question is what to do when the two sizes don't line up.</p>
<p>They almost never do. Say the first call wants 20 bytes. The smallest thing we can get is a chunk, so 4096 bytes arrive and 4076 of them are left over. They can't be fetched again, because the source has already moved on. If we dropped them, the next call would skip 4076 bytes of the stream. So they must be kept, and that is the state: <strong>the bytes that were fetched and not yet delivered</strong>.</p>
<div class="anim" data-anim="hp-c-shape"></div>

<h3 id="sec-simple">The Simple Version: Keep Everything</h3>
<p>The easiest way to lose nothing is to throw nothing away. Append every chunk to one big region, remember how far the caller has read, and copy from there:</p>
<pre><code>struct SimpleReader {
  std::vector&lt;char&gt; all;                         <span class="cm">// every byte received so far</span>
  size_t pos = 0;                                <span class="cm">// next unread byte</span>

  size_t read(char* out, size_t n) {
    while (all.size() - pos &lt; n) {
      char chunk[4096];
      size_t r = read_chunk(chunk);
      all.insert(all.end(), chunk, chunk + r);   <span class="cm">// copy 1</span>
      if (r &lt; 4096) break;                       <span class="cm">// stream ended</span>
    }
    size_t got = std::min(n, all.size() - pos);
    std::copy_n(all.data() + pos, got, out);     <span class="cm">// copy 2</span>
    pos += got;
    return got;
  }
};</code></pre>
<p>It is correct, and it is what the later versions are tested against. But look at what it holds:</p>
<div class="anim" data-anim="hp-c-grow"></div>
<p>The region grows with the stream. A day of market data would all end up in memory, although nobody will ever read the delivered part again. Growing also means that the <code>vector</code> <a href="#/cpp-heap-growth">reallocates</a> now and then, and copies everything it has so far. And even without that, every byte is copied twice, once into the region and once into <code>out</code>.</p>

<h3 id="sec-bound">One Chunk Is Enough</h3>
<p>What is the most that we could ever have to hold? It depends on when we fetch. If a chunk were fetched while 100 bytes are still unread, we would need room for both, 4196 bytes. If chunks were fetched earlier still, we would need even more.</p>
<p>But nothing forces us to fetch early. The leftovers come first in the stream, so they have to be delivered first anyway. So <strong>call <code>read_chunk</code> only when the leftovers are used up</strong>. At that moment nothing unread is held, every slot is free, and a chunk is at most 4096 bytes. One buffer of 4096 bytes is always enough, for a stream of any length.</p>
<p>Two numbers describe what is in it. <code>pos</code> is the index of the next unread byte, and <code>len</code> is the number of valid bytes. The unread bytes are the ones from <code>pos</code> up to <code>len</code>, and when the two are equal, there are none.</p>
<div class="anim" data-anim="hp-c-refill"></div>
<p>At first sight this looks like a job for a <a href="#/hot-packed/ring">ring buffer</a>, since bytes go in at one end and come out at the other. A ring is for the case where new elements arrive while old ones are still waiting, so that the free slots are split between the two ends. Here that never happens. Each refill finds the buffer completely free and starts at index 0, so nothing ever wraps around.</p>
<pre><code>size_t read(char* out, size_t n) {
  size_t got = 0;
  while (got &lt; n) {
    if (pos == len) {                            <span class="cm">// used up: refill from index 0</span>
      len = read_chunk(buf);
      pos = 0;
      if (len == 0) break;                       <span class="cm">// stream ended</span>
    }
    size_t k = std::min(n - got, len - pos);
    std::memcpy(out + got, buf + pos, k);
    pos += k;
    got += k;
  }
  return got;
}</code></pre>
<p>The memory is fixed now, and one of the two copies is gone, because <code>read_chunk</code> writes into the buffer itself.</p>

<h3 id="sec-direct">Skip the Buffer for Whole Chunks</h3>
<p>One copy is left, from the buffer to <code>out</code>. When is it needed? The buffer is there for bytes that the caller doesn't want yet. If the leftovers are used up and the caller still wants at least 4096 bytes, then it wants the entire next chunk. Not one byte of it will be left over, so it has no reason to be in the buffer.</p>
<p>And <code>read_chunk</code> doesn't care where it writes. So <strong>pass it the address in <code>out</code> where the bytes belong</strong>, and do that again as long as at least 4096 bytes are missing.</p>
<div class="anim" data-anim="hp-c-direct"></div>
<p>This puts a limit on the copying. A call now copies only leftovers and the last partial piece. Each of them is at most 4095 bytes, so a call never copies more than 8190 bytes, even if it reads a gigabyte.</p>
<p>The C library does the same. With a 4096 B buffer, <code>fread</code> of 10,000 bytes from a file made two system calls: one that read 8192 bytes straight into the caller's memory, and one that filled the buffer for the rest.</p>

<h3 id="sec-tail">The Tail Goes Through the Buffer</h3>
<p>Why does the direct path stop when fewer than 4096 bytes are missing? Because <code>read_chunk</code> can't be told to write less. The caller promised room for n bytes and no more. If 1808 bytes are missing and the chunk has 4096, the last 2288 would be written past the end of <code>out</code>, over memory that belongs to something else.</p>
<p>The buffer is exactly the place for this chunk. It has room for all of it, and part of it is going to be left over. So read into the buffer, copy what is needed, and keep the rest.</p>
<div class="anim" data-anim="hp-c-tail"></div>
<p>One refill is always enough here. Fewer than 4096 bytes are missing, so a full chunk has all of them, and if the chunk isn't full, the stream is over and there is nothing more to get.</p>

<h3 id="sec-end">The End of the Stream</h3>
<p>The last chunk can be short, or there can be no chunk at all. Then there may be fewer bytes in the buffer than the caller wants. So <strong>copy the minimum of what is wanted and what is held</strong>, and return the number of bytes that were delivered. The caller sees that it is less than n, and knows that the stream ran out.</p>
<div class="anim" data-anim="hp-c-end"></div>
<p>On the direct path the rule is the same. A chunk that came back short, or empty, was the last one, so stop and return what has been delivered so far.</p>

<h3 id="sec-final">The Final Design</h3>
<pre><code>struct ChunkReader {
    static constexpr size_t kChunk = 4096;
    alignas(64) char buf[kChunk];
    size_t pos = 0;   <span class="cm">// next unread byte</span>
    size_t len = 0;   <span class="cm">// valid bytes in buf</span>

    size_t read(char* out, size_t n) {
        <span class="cm">// 1. Leftovers first</span>
        size_t got = std::min(n, len - pos);
        std::memcpy(out, buf + pos, got);
        pos += got;

        <span class="cm">// 2. Whole chunks go straight into out</span>
        while (n - got &gt;= kChunk) {
            size_t r = read_chunk(out + got);
            got += r;
            if (r &lt; kChunk) return got;   <span class="cm">// stream ended</span>
        }

        <span class="cm">// 3. The tail goes through the buffer</span>
        if (got &lt; n) {
            len = read_chunk(buf);
            pos = std::min(n - got, len);
            std::memcpy(out + got, buf, pos);
            got += pos;
        }
        return got;
    }
};</code></pre>
<p>The three parts run in the order of the stream: the oldest bytes first, then whole chunks, then the piece at the end. Parts 2 and 3 only ever fetch a chunk when the buffer is used up. If some leftovers had remained after part 1, it would have delivered all n bytes, and both conditions would be false.</p>
<p>The object is created once at startup, and its buffer is touched then. That takes one extra line. <code>buf</code> has no initializer, so creating the object doesn't write to it, and its page would be <a href="#/hot-method/prefault">touched for the first time</a> by the first <code>read_chunk</code>, on the hot path. So write to it before the stream starts:</p>
<pre><code>static ChunkReader reader;
std::memset(reader.buf, 0, sizeof reader.buf);   <span class="cm">// at startup</span></code></pre>
<p>The edges, one by one:</p>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>What happens</th></tr></thead>
<tbody>
<tr><td>n = 0</td><td>All three parts do nothing, no chunk is fetched, and the call returns 0. <code>out</code> must still be a valid pointer, because <code>memcpy</code> doesn't accept a null pointer even for 0 bytes.</td></tr>
<tr><td>n = 4096, nothing left over</td><td>One chunk goes straight into <code>out</code>. Nothing is missing after it, so the buffer isn't used.</td></tr>
<tr><td>Empty stream</td><td>The first <code>read_chunk</code> returns 0, and so does the call.</td></tr>
<tr><td>Stream length is a multiple of 4096</td><td>The last chunk is full, so nothing shows yet that it was the last. The next call that needs a chunk gets 0 bytes and returns what it has.</td></tr>
<tr><td>Calls after the end</td><td><code>pos</code> equals <code>len</code>, <code>read_chunk</code> returns 0 again, and the call returns 0.</td></tr>
</tbody>
</table></div>
<p>What we gave up, or rely on:</p>
<ul>
<li>A pointer into the buffer is never handed out, so the caller always pays for a copy of small reads. Returning a pointer would avoid that, but it would only be good until the next refill, and it couldn't cover bytes from two chunks.</li>
<li>The code trusts that a short chunk means the end. A network socket makes no such promise. It returns whatever has arrived, and then both places that stop on a short chunk would stop too early.</li>
<li>It is for one thread, because <code>pos</code> and <code>len</code> change on every call.</li>
</ul>

<h3 id="sec-trace1">Trace 1: Small and Large Reads</h3>
<p>A stream of 10,000 bytes comes in chunks of 4096, 4096 and 1808. Four calls read all of it: 20 + 36 + 5000 + 4944 = 10,000 bytes.</p>
<div class="anim" data-anim="hp-c-trace1"></div>
<p>No call here used the direct path, not even the one for 5000 bytes. It had 4040 leftovers to deliver first, and after those only 960 bytes were missing. What counts is how much is still wanted once the leftovers are gone.</p>

<h3 id="sec-trace2">Trace 2: The Direct Path</h3>
<p>Now a fresh reader, on a longer stream, and a single large read.</p>
<div class="anim" data-anim="hp-c-trace2"></div>
<p>Of the 10,000 bytes, 8192 were written once, by <code>read_chunk</code>, and only the last 1808 were copied. Without the direct path all 10,000 would have been.</p>

<h3 id="sec-interview">The Short Answer</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "I keep one pre-allocated 4096-byte buffer, plus where I am in it and how many valid bytes it holds. On a read, I first copy out whatever is left. Then, while at least 4096 bytes are still wanted, I call read_chunk straight into out, so there's no extra copy. For the last partial piece, I read into the buffer, copy what's needed, and keep the rest for next time. If read_chunk comes back short or zero, I stop and return what I delivered."</div>

<p class="refs">References: all three versions were tested on both traces, on the edges in the table and on 4,000 random streams with 36,347 reads in all, comparing every byte, GCC 15.2, <code>-std=c++20 -O2</code> and again with AddressSanitizer and UndefinedBehaviorSanitizer · the <code>fread</code> system calls were counted with <code>/proc/self/io</code> on glibc 2.43 · Linux man page <code>read(2)</code> (short reads) · ISO C23, section 7.26.1 (pointer arguments of the string functions must be valid even for a size of 0)</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>A log reader gets its data from a decompressor that always produces whole blocks. It uses this page's <code>ChunkReader</code> with a larger chunk. For each of the calls below, find what it returns and how many bytes are left in the buffer. Then count the calls to <code>read_chunk</code>, the bytes that <code>memcpy</code> copied, and the bytes that went straight to the caller.</p><p>Given:</p><ul><li><code>kChunk</code> = 65,536 B</li><li>The decompressed stream has 200,000 B</li><li>The reader is new, and the calls are <code>read(out, 1500)</code>, <code>read(out, 150000)</code>, <code>read(out, 100000)</code>, in this order</li><li><code>read_chunk</code> returns less than <code>kChunk</code> only at the end of the stream</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>The chunks.</strong> Three full chunks fit in the stream, and the last one has the rest.<div class="math chain"><span>\(\displaystyle 200{,}000\ \text{B} - 3\ \text{chunks} \times \frac{65{,}536\ \text{B}}{1\ \text{chunk}} \)</span><span>\(\displaystyle = 3392\ \text{B} \)</span></div></li>
<li><strong>Call 1, 1500 B.</strong> Nothing is left over, and less than a chunk is wanted, so chunk 1 goes into the buffer. 1500 B are copied. The call returns <strong>1500 B</strong>.<div class="math chain"><span>\(\displaystyle L_1 = 65{,}536\ \text{B} - 1500\ \text{B} \)</span><span>\(\displaystyle = \mathbf{64{,}036}\ \textbf{B left} \)</span></div></li>
<li><strong>Call 2, 150,000 B.</strong> The leftovers are copied first. What is still wanted then is:<div class="math chain"><span>\(\displaystyle 150{,}000\ \text{B} - 64{,}036\ \text{B} \)</span><span>\(\displaystyle = 85{,}964\ \text{B} \)</span></div>That is at least one chunk, so chunk 2 goes straight to the caller.<div class="math chain"><span>\(\displaystyle 85{,}964\ \text{B} - 65{,}536\ \text{B} \)</span><span>\(\displaystyle = 20{,}428\ \text{B} \)</span></div>That is less than a chunk, so chunk 3 goes into the buffer and 20,428 B are copied. The call returns <strong>150,000 B</strong>.<div class="math chain"><span>\(\displaystyle L_2 = 65{,}536\ \text{B} - 20{,}428\ \text{B} \)</span><span>\(\displaystyle = \mathbf{45{,}108}\ \textbf{B left} \)</span></div></li>
<li><strong>Call 3, 100,000 B.</strong> The 45,108 B of leftovers are copied. 54,892 B are still wanted, less than a chunk, so chunk 4 goes into the buffer. It has only 3392 B, and all of them are copied. Nothing is left.<div class="math chain"><span>\(\displaystyle 45{,}108\ \text{B} + 3392\ \text{B} \)</span><span>\(\displaystyle = \mathbf{48{,}500}\ \textbf{B returned} \)</span></div>This is less than 100,000 B, which tells the caller that the stream is over.</li>
<li><strong>Totals.</strong> There were <strong>4 calls</strong> to <code>read_chunk</code>, one for each chunk. Only chunk 2 went straight to the caller, <strong>65,536 B</strong>. Everything else was copied once.<div class="math chain"><span>\(\displaystyle 1500\ \text{B} + (64{,}036\ \text{B} + 20{,}428\ \text{B}) + (45{,}108\ \text{B} + 3392\ \text{B}) \)</span><span>\(\displaystyle = \mathbf{134{,}464}\ \textbf{B copied} \)</span></div>Check: 134,464 B + 65,536 B = 200,000 B, the whole stream.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A colleague reuses this page's <code>ChunkReader</code> on a TCP connection, by making <code>read_chunk</code> a wrapper around <code>recv</code>. Messages now arrive cut off. Explain which lines are wrong and whether any bytes are lost, and fix the code. Then trace <code>read(out, 10000)</code> on a new reader, before and after the fix.</p><p>Given:</p><ul><li><code>read_chunk(dst)</code> now calls <code>recv</code> with a limit of 4096 B, on a blocking socket. It returns between 1 B and 4096 B while the connection is open, and 0 only after the other side has closed it. Ignore errors</li><li>In the trace, each call to <code>recv</code> returns exactly one segment of 1448 B, and the connection stays open</li><li><code>read</code> should return less than n only if the connection was closed</li></ul><p>For the trace, give the return value, the number of calls to <code>read_chunk</code>, and after the fix also the bytes copied by <code>memcpy</code> and the bytes left in the buffer.</p>`,
        a: String.raw`<ol class="steps">
<li><strong>What changed.</strong> The class relies on "a short chunk means the end". A socket returns what has arrived so far, so a short chunk is normal, and only 0 means the end.</li>
<li><strong>The wrong lines.</strong> Two places use the old rule. The direct loop has <code>if (r &lt; kChunk) return got;</code>. The tail has a single refill, which was enough only because a chunk that isn't full was the last one.</li>
<li><strong>Is anything lost?</strong> No. Every byte that was received is either in <code>out</code> and counted in the return value, or still in the buffer between <code>pos</code> and <code>len</code>. The next call continues at the right byte. The bug is only the early return, which the caller takes for the end of the stream.</li>
<li><strong>The fix.</strong> Put both parts into one loop, and stop only on 0:
<pre><code>size_t got = std::min(n, len - pos);
std::memcpy(out, buf + pos, got);
pos += got;
while (got &lt; n) {
  if (n - got &gt;= kChunk) {
    size_t r = read_chunk(out + got);
    if (r == 0) break;                     <span class="cm">// closed</span>
    got += r;
  } else {
    len = read_chunk(buf);
    pos = std::min(n - got, len);
    if (len == 0) break;                   <span class="cm">// closed</span>
    std::memcpy(out + got, buf, pos);
    got += pos;
  }
}
return got;</code></pre>
The buffer is still used up whenever a chunk is fetched. If the tail leaves something in it, then <code>got</code> has reached n and the loop ends. The direct path still can't overrun <code>out</code>, because it only runs when there is room for 4096 B, whatever <code>recv</code> returns.</li>
<li><strong>Trace before the fix.</strong> 10,000 B are wanted, so the first chunk goes straight into <code>out</code>. It has 1448 B, less than 4096 B, and the call returns <strong>1448 B</strong> after <strong>1 call</strong> to <code>read_chunk</code>.</li>
<li><strong>Trace after the fix, direct part.</strong> Chunks go straight into <code>out</code> as long as at least 4096 B are missing. After 4 segments that is still true, and after 5 it isn't.<div class="math chain"><span>\(\displaystyle 10{,}000\ \text{B} - 4\ \text{segments} \times \frac{1448\ \text{B}}{1\ \text{segment}} \)</span><span>\(\displaystyle = 4208\ \text{B missing} \)</span></div><div class="math chain"><span>\(\displaystyle 10{,}000\ \text{B} - 5\ \text{segments} \times \frac{1448\ \text{B}}{1\ \text{segment}} \)</span><span>\(\displaystyle = 2760\ \text{B missing} \)</span></div></li>
<li><strong>Trace after the fix, tail.</strong> Segment 6 goes through the buffer and is used completely, and 2760 B − 1448 B = 1312 B are still missing. Segment 7 delivers those, and the rest stays.<div class="math chain"><span>\(\displaystyle L = 7\ \text{segments} \times \frac{1448\ \text{B}}{1\ \text{segment}} - 10{,}000\ \text{B} \)</span><span>\(\displaystyle = \mathbf{136}\ \textbf{B left} \)</span></div>The call returns <strong>10,000 B</strong> after <strong>7 calls</strong> to <code>read_chunk</code>, and <code>memcpy</code> copied 1448 B + 1312 B = <strong>2760 B</strong>.</li>
<li><strong>What the fix costs.</strong> <code>read</code> now waits until all n bytes have arrived. If the caller could use part of a message earlier, or must never block, it needs a different interface: one that returns what is there and lets the caller come back. That is a decision about the program, and a loop inside <code>read</code> hides it.</li>
</ol>`
      }
    ]
  }
}
]);
