/* Page of the region C++ Dispatch, Runtime and Cost (cppr), registered with addPages().
   Exceptions and Unwinding: exception tables, unwinding, the cost of a throw, noexcept.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppr", [
{
  id: "cpp-exceptions",
  region: "cppr",
  title: "Exceptions and Unwinding",
  sections: [
    { id: "eh", label: "How Exceptions Unwind the Stack" },
    { id: "eh-cost", label: "What a Throw Costs and What noexcept Removes" }
  ],
  body: `
<p>An exception has to find its handler and run the destructors of every frame in between, without slowing down the code that never throws. The compiler does that with tables in the binary and support routines in <code>libstdc++</code> and <code>libgcc</code>. This page follows a throw through them, measures it, and shows what <code>noexcept</code> removes. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed), and all timings are from an Intel Core i7-8565U (Whiskey Lake, a Skylake-family core) under WSL 2.</p>

<h3 id="sec-eh">How Exceptions Unwind the Stack</h3>
<p>An error detected deep in a call chain often can only be handled many frames up, and every frame in between may own resources whose destructors must run. In C you thread an error code back through every return and write the cleanup by hand at each level, which costs a compare and branch on every call even when nothing fails. GCC's exceptions are designed so the path that doesn't throw runs no extra instructions at all. Everything needed to unwind is moved into read-only tables, and the work is paid only when something is thrown. This is the "zero-cost" (more precisely, table-based) model of the Itanium C++ ABI.</p>
<p><strong>The throw.</strong> <code>throw code;</code> allocates the exception object, fills it, and hands it to the runtime:</p>
<pre><code>void fail(int code) { throw code; }
    mov  ebx, edi
    mov  edi, 4                          <span class="cm">// sizeof(int)</span>
    call __cxa_allocate_exception@PLT    <span class="cm">// heap memory for the exception object</span>
    xor  edx, edx                        <span class="cm">// destructor: none for int</span>
    lea  rsi, _ZTIi[rip]                 <span class="cm">// type_info for int, for matching catch clauses</span>
    mov  DWORD PTR [rax], ebx            <span class="cm">// copy the value in</span>
    mov  rdi, rax
    call __cxa_throw@PLT                 <span class="cm">// never returns</span></code></pre>
<p><code>__cxa_allocate_exception</code> allocates the object plus a header the runtime uses for bookkeeping with <code>malloc</code>, and falls back to a small emergency pool when <code>malloc</code> fails, so that <code>std::bad_alloc</code> itself can still be thrown. The object can't live on the stack, because the stack frames are about to be torn down while it's still in flight.</p>
<p><strong>The tables.</strong> Two sections describe how to unwind every function:</p>
<ul>
<li><code>.eh_frame</code> holds the call frame information that GCC writes from its <code>.cfi_*</code> directives: for every instruction address, where the return address is and how to restore the caller's stack pointer and saved registers. Debuggers and profilers use the same data to walk stacks. <code>.eh_frame_hdr</code> adds a sorted table so the unwinder can binary-search for the entry that covers a given address.</li>
<li><code>.gcc_except_table</code> holds each function's <em>language-specific data area</em> (LSDA): a call-site table that maps ranges of instruction addresses to a <em>landing pad</em> (the code to jump to if a call in that range throws) and an action (which <code>catch</code> clauses apply).</li>
</ul>
<p>Each function that needs either names its <em>personality routine</em>, the language-specific function the generic unwinder calls to read the LSDA: <code>__gxx_personality_v0</code> for C++. Here is a function with a local whose destructor must run if <code>parse</code> throws:</p>
<pre><code>int with_cleanup(int x) {
    Buf b;                 <span class="cm">// ~Buf must run if parse throws</span>
    parse(x);
    return x;
}

_Z12with_cleanupi:
    .cfi_personality 0x9b,DW.ref.__gxx_personality_v0
    .cfi_lsda 0x1b,.LLSDA1838
    ...
    mov  rdi, rsp
.LEHB0:
    call _ZN3BufC1Ev@PLT           <span class="cm">// Buf::Buf()</span>
.LEHE0:
    mov  edi, ebp
.LEHB1:
    call _Z5parsei@PLT             <span class="cm">// parse(x)</span>
.LEHE1:
    mov  rdi, rsp
    call _ZN3BufD1Ev@PLT           <span class="cm">// normal path: ~Buf, then return</span>
    ...
.L7:                               <span class="cm">// landing pad, reached only by the unwinder</span>
    mov  rbp, rax                  <span class="cm">// rax = the in-flight exception</span>
    jmp  .L4                       <span class="cm">// to the cold section</span>

    .section .gcc_except_table     <span class="cm">// call-site table</span>
    .uleb128 .LEHB0-.LFB1838       <span class="cm">// Buf() call: start</span>
    .uleb128 .LEHE0-.LEHB0         <span class="cm">//   length</span>
    .uleb128 0                     <span class="cm">//   no landing pad: nothing to clean up yet</span>
    .uleb128 0
    .uleb128 .LEHB1-.LFB1838       <span class="cm">// parse() call: start</span>
    .uleb128 .LEHE1-.LEHB1         <span class="cm">//   length</span>
    .uleb128 .L7-.LFB1838          <span class="cm">//   landing pad .L7</span>
    .uleb128 0                     <span class="cm">//   action 0: cleanup only, no catch</span>

_Z12with_cleanupi.cold:            <span class="cm">// in .text.unlikely, away from the hot code</span>
.L4:
    mov  rdi, rsp
    call _ZN3BufD1Ev@PLT           <span class="cm">// run ~Buf</span>
    mov  rdi, rbp
    call _Unwind_Resume@PLT        <span class="cm">// continue unwinding to the next frame</span></code></pre>
<p>The normal path is the same code you'd get with no exceptions at all. The landing pad sits in <code>.text.unlikely</code>, so it doesn't even take up instruction cache next to the hot code. The table entry for the constructor call has no landing pad, because if <code>Buf</code>'s constructor throws, <code>b</code> was never built and there is nothing to destroy. This is how the language rule "destructors run for fully constructed objects only" (see <a href="#/cpp-lifetime/unwind">Destructors on Every Exit Path</a>) turns into data.</p>
<p><strong>Two-phase unwinding.</strong> <code>__cxa_throw</code> calls <code>_Unwind_RaiseException</code> in libgcc's unwinder, which walks the stack twice:</p>
<ol>
<li><strong>Search phase.</strong> Starting at the thrower, the unwinder finds each frame's <code>.eh_frame</code> entry from its return address, computes the caller's registers from it, and calls that frame's personality routine with <code>_UA_SEARCH_PHASE</code>. The personality routine looks the call site up in the LSDA and compares the exception's <code>type_info</code> with each <code>catch</code> clause. Nothing is modified in this phase: no destructors run and the stack stays intact.</li>
<li><strong>Cleanup phase.</strong> Once a handler is found, the unwinder walks the same frames again with <code>_UA_CLEANUP_PHASE</code>. For each frame with a landing pad, it restores that frame's registers, sets <code>rax</code> to the exception, and jumps to the pad. The pad runs destructors and calls <code>_Unwind_Resume</code> to continue. In the frame with the handler, the pad is the <code>catch</code> block, which calls <code>__cxa_begin_catch</code> and <code>__cxa_end_catch</code> around the handler body (the second one frees the exception object).</li>
</ol>
<p>Why search first? If no frame has a matching handler, the unwinder reports that before changing anything, and <code>__cxa_throw</code> calls <code>std::terminate</code> with the whole stack still in place, so the core dump shows exactly where the throw happened. The standard leaves it to the implementation whether the stack is unwound in that case, and this design chooses not to.</p>
<p>A <code>catch</code> shows the action side of the table: the landing pad receives a <em>selector</em> in <code>rdx</code> that says which clause matched.</p>
<pre><code>int catcher(int x) { try { parse(x); } catch (int e) { return e; } return 0; }

_Z7catcheri.cold:
    sub  rdx, 1                    <span class="cm">// selector 1 = catch (int)?</span>
    jne  .L23                      <span class="cm">// no: not ours, keep unwinding</span>
    call __cxa_begin_catch@PLT     <span class="cm">// returns a pointer to the exception object</span>
    mov  eax, DWORD PTR [rax]      <span class="cm">// e</span>
    mov  DWORD PTR 12[rsp], eax
    call __cxa_end_catch@PLT       <span class="cm">// done with it: free</span>
    mov  eax, DWORD PTR 12[rsp]
    jmp  .L17                      <span class="cm">// back to the normal return</span>
.L23:
    call _Unwind_Resume@PLT</code></pre>
<p>To check: <code>readelf -SW file.o</code> lists <code>.eh_frame</code> and <code>.gcc_except_table</code> (a few hundred bytes of <code>.eh_frame</code> and tens of bytes of <code>.gcc_except_table</code> for the functions above), and <code>g++ -O2 -S</code> shows the <code>.LEHB</code>/<code>.LEHE</code> labels and the call-site table.</p>

<h3 id="sec-eh-cost">What a Throw Costs and What noexcept Removes</h3>
<p>Everything the normal path saves, the throw pays for: an allocation, two walks of the stack, a table lookup and a binary search per frame, a call to the personality routine per frame and phase, and a jump into every landing pad. A benchmark that throws a <code>std::runtime_error</code> through a chain of frames, each holding one object with a destructor, and compares it with returning an error code through the same chain measured:</p>
<div class="tbl"><table>
<thead><tr><th>Frames between throw and catch</th><th>Return an error code (ns per call)</th><th>Throw and catch (ns per throw)</th></tr></thead>
<tbody>
<tr><td>1</td><td>2.6 to 3.5</td><td>2,300 to 3,400</td></tr>
<tr><td>11</td><td>17 to 22</td><td>11,700 to 12,900</td></tr>
<tr><td>51</td><td>100 to 116</td><td>45,900 to 51,600</td></tr>
</tbody>
</table></div>
<p>So a throw costs a few microseconds plus roughly 1 µs per frame with a destructor to run, about 400 to 1,300 times the error-code path, and the absolute cost grows with stack depth. The ranges are three runs of 200,000 throws each. The very first throw in a process is worse still: a separate test measured 36 µs for the first, 3 µs for the second and 1.6 µs for the third, because the first one has to locate the unwind tables of every loaded object and faults their pages in. That's why exceptions suit errors that end an operation (a bad configuration, a corrupt trace file, a lost connection) and not control flow that happens per message. Many low-latency and game codebases go further and build with <code>-fno-exceptions</code>, where <code>throw</code> is a compile error, and a failed <code>new</code> aborts.</p>
<p><strong>What the normal path still pays.</strong> The instructions are free, but optimization isn't quite: a call to a function that might throw is a point where control can leave, so the compiler has to keep any state its landing pad needs, and it can't move side effects across the call as freely. The tables also make the binary bigger.</p>
<p><strong>noexcept.</strong> Marking a function <code>noexcept</code> promises that no exception leaves it. For its callers, that means the call can't throw, so no landing pad is needed around it. The same function as above, calling a <code>noexcept</code> <code>parse_nx</code> instead:</p>
<pre><code>int with_cleanup_nx(int x) { Buf b; parse_nx(x); return x; }

_Z15with_cleanup_nxi:          <span class="cm">// no .cfi_personality, no .cfi_lsda, no cold section</span>
    ...
    call _ZN3BufC1Ev@PLT
    mov  edi, ebp
    call _Z8parse_nxi@PLT
    mov  rdi, rsp
    call _ZN3BufD1Ev@PLT
    ...</code></pre>
<p>Inside a <code>noexcept</code> function the promise has to be enforced. GCC emits an LSDA with an <em>empty</em> call-site table. When something throws through it, the personality routine finds no entry for the call site during the search phase, treats the frame as a handler that terminates, and the cleanup phase stops there with <code>std::terminate</code>. Frames below the <code>noexcept</code> function are unwound normally on the way, so their destructors run, but the <code>noexcept</code> function's own locals and everything above it are never destroyed. A test with a local in a callee and another in the <code>noexcept</code> function printed the callee's destructor, then "terminate called after throwing an instance of 'int'", and the <code>noexcept</code> function's local was never destroyed.</p>
<p>The biggest payoff of <code>noexcept</code> is in library code that asks about it at compile time. <code>std::vector</code> promises that if growing fails, the old contents are untouched (the strong guarantee). Moving elements into the new buffer destroys the old ones as it goes, so if a move constructor threw halfway, neither buffer would be whole. So <code>vector</code> moves only when the move constructor is <code>noexcept</code> (through <code>std::move_if_noexcept</code>), and copies otherwise. A test that grew a vector of 1,000 elements by one counted 1,000 copies and 0 moves for a type whose move constructor wasn't marked, and 0 copies and 1,000 moves once it was <code>noexcept</code>. For elements that own heap memory, that's 1,000 allocations and copies saved per growth. The move-constructor side of this is on <a href="#/cpp-lifetime/move">Move Operations and noexcept</a>.</p>

<p class="refs">References: Itanium C++ ABI, exception handling (base ABI, <code>__cxa_*</code> runtime, LSDA, personality routine) · libgcc unwinder (<code>unwind.inc</code>, <code>_Unwind_RaiseException</code>) and libsupc++ (<code>eh_alloc.cc</code>) as shipped with GCC 15 · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, glibc 2.43, timings on an Intel Core i7-8565U under WSL 2</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A feed handler parses exchange messages and throws an exception when a message fails a checksum. Find the share of one core spent throwing at normal rates and during a burst of corrupted packets, and decide whether the design survives the burst.</p><p>Given:</p><ul><li>Message rate: 5,000,000 messages/s, all on one core.</li><li>Normal corruption rate: 0.1% of messages.</li><li>Burst corruption rate (a flapping link): 20% of messages, for several seconds.</li><li>Measured cost of one throw and catch through the 6 frames between the checksum and the handler, on the production Zen 4 server: 1.8 µs.</li><li>The good-message path costs 150 ns per message.</li></ul>`,
        a: `<ol class="steps">
<li><strong>Throws per second, normal.</strong><div class="math chain"><span>\\(\\displaystyle R_{n} = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times 0.001 \\)</span><span>\\(\\displaystyle = \\frac{5{,}000\\ \\text{throws}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Time throwing, normal.</strong> Each throw costs 1.8 µs of the core.<div class="math chain"><span>\\(\\displaystyle T_{n} = \\frac{5{,}000\\ \\text{throws}}{1\\ \\text{s}} \\times \\frac{1.8\\ \\mu\\text{s}}{1\\ \\text{throw}} \\)</span><span>\\(\\displaystyle = \\frac{9{,}000\\ \\mu\\text{s}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\mathbf{0.9\\%}\\ \\textbf{of the core} \\)</span></div></li>
<li><strong>Throws during the burst.</strong><div class="math chain"><span>\\(\\displaystyle R_{b} = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times 0.2 \\)</span><span>\\(\\displaystyle = \\frac{1{,}000{,}000\\ \\text{throws}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Good messages during the burst.</strong> The rest of the messages still pass the checksum.<div class="math chain"><span>\\(\\displaystyle N_{g} = \\frac{5{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times (1 - 0.2) \\)</span><span>\\(\\displaystyle = \\frac{4{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\)</span></div></li>
<li><strong>Work per second during the burst.</strong> Good messages cost 150 ns each, and each throw costs 1.8 µs, which is 1,800 ns. Add the two kinds of work done in one second.<div class="math chain"><span>\\(\\displaystyle W_{g} = \\frac{4{,}000{,}000\\ \\text{messages}}{1\\ \\text{s}} \\times \\frac{150\\ \\text{ns}}{1\\ \\text{message}} \\)</span><span>\\(\\displaystyle = \\frac{600{,}000{,}000\\ \\text{ns}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle W_{e} = \\frac{1{,}000{,}000\\ \\text{throws}}{1\\ \\text{s}} \\times \\frac{1{,}800\\ \\text{ns}}{1\\ \\text{throw}} \\)</span><span>\\(\\displaystyle = \\frac{1{,}800{,}000{,}000\\ \\text{ns}}{1\\ \\text{s}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle W_{b} = \\frac{600{,}000{,}000\\ \\text{ns} + 1{,}800{,}000{,}000\\ \\text{ns}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{2.4}\\ \\textbf{s of work}}{\\mathbf{1}\\ \\textbf{s}} \\)</span></div></li>
<li><strong>Verdict.</strong> At normal rates exceptions cost under 1% and are acceptable. During the burst the core needs 2.4 s of work per second of traffic, so the queue grows without bound and every good message behind the bad ones arrives later and later, exactly when the market may be moving. The design fails because the error rate is not under the handler's control. Return a status from the checksum (an enum or <code>std::expected</code>), which costs nanoseconds, and keep exceptions for errors that stop the feed (lost connection, bad configuration).</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>An order gateway stores <code>std::vector&lt;Order&gt;</code>, where <code>Order</code> holds a <code>std::string</code> client tag plus numeric fields, and declares its own move constructor without <code>noexcept</code>. During the open, the vector grows from 1,048,576 to 2,097,152 elements and the gateway stalls. Explain what the growth does element by element and why, what <code>noexcept</code> changes, and what else you would do.</p><p>Given:</p><ul><li>Client tags are 24 characters, too long for libstdc++'s 15-character small-string buffer, so each tag owns a heap buffer.</li><li>The vector grows by doubling.</li></ul>`,
        a: `<p><strong>What growth does.</strong> When the vector is full, it allocates a buffer twice as large, transfers all 1,048,576 elements into it, destroys the old ones, and frees the old buffer. <code>vector</code> promises the strong exception guarantee for <code>push_back</code>: if the operation throws, the vector is unchanged. A move leaves the source element gutted, so if the 500,000th move threw, the old buffer would be half destroyed and the new one half built, and neither could be restored. So <code>vector</code> transfers elements with <code>std::move_if_noexcept</code>: it moves only if the move constructor is <code>noexcept</code> (or the type can't be copied), and otherwise it copies, because a failed copy leaves the old buffer intact.</p>
<p><strong>The cost here.</strong> The move constructor isn't <code>noexcept</code>, so every element is copied, and each copy of a 24-character tag allocates a new heap buffer, copies the characters, and later frees the old one. That's 1,048,576 <code>malloc</code> calls and 1,048,576 <code>free</code> calls on top of copying every element, all inside one <code>push_back</code> call during the open.</p>
<p><strong>With <code>noexcept</code>.</strong> Marking the move constructor <code>noexcept</code> (it only steals the string's pointer and copies numbers, so it can't throw) makes the growth move each element: the string's heap pointer is copied and the source is reset, with no allocation per element. A defaulted move constructor gets <code>noexcept</code> automatically when every member's move is <code>noexcept</code>, which is true for <code>std::string</code>, so deleting the hand-written one is usually the best fix. <code>static_assert(std::is_nothrow_move_constructible_v&lt;Order&gt;)</code> keeps it from regressing.</p>
<p><strong>Also:</strong> even with moves, the growth is a 2,097,152-element allocation and a pass over 1,048,576 elements in one call. Call <code>reserve</code> with the expected peak at startup so the open never reallocates, and consider keeping tags in a fixed-size <code>char</code> array or an interned id so the elements own no heap memory at all.</p>`
      }
    ]
  }
}
]);
