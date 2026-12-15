/* Section: The Linux software stack
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "stack"). */

section({
  id: "stack",
  name: "The Linux Software Stack",
  cap: "ISA, ABI, libraries, glibc, distributions",
  sections: [
    { id: "layers", label: "The Layers" },
    { id: "journey", label: "One Program's Journey" },
    { id: "failures", label: "Three Everyday Failures" },
    { id: "pages", label: "Where Each Layer Is Covered" }
  ],
  body: `
<p>A program on a Linux machine runs only because several independently built layers agree with each other: the instruction set the CPU decodes, the binary conventions compiled code follows, the libraries it calls, the C library underneath them, the kernel, and the distribution that ships all of these as one consistent set. Each layer is made by different people at different times, often with different compilers. This region covers what each layer promises the others, and which promise is broken when a binary refuses to run.</p>

<h3 id="sec-layers">The Layers</h3>
<div class="tbl"><table>
<tr><th>Layer</th><th>What it is</th><th>Example</th></tr>
<tr><td><a href="#/r/isa">ISA</a></td><td>The instructions a CPU understands and how each one is encoded in bits. Machine code for one ISA doesn't run on another without translation.</td><td>x86-64, ARM64 (AArch64), RISC-V. Apple's Rosetta 2 translates x86-64 code to ARM64.</td></tr>
<tr><td><a href="#/stk-abi">ABI</a></td><td>The binary-level agreement for compiled code: which registers hold arguments, who saves which registers, type sizes, struct layout, and how a program makes system calls. Defined per ISA and OS.</td><td>The System V AMD64 psABI for x86-64 Linux</td></tr>
<tr><td><a href="#/r/comp">Compiler</a></td><td>Translates C into instructions of the target ISA, laying out every call according to the ABI.</td><td>GCC, Clang (see <a href="#/comp-impl">GCC, Clang, and LLVM</a>)</td></tr>
<tr><td><a href="#/stk-libs">Library</a></td><td>Compiled code someone else wrote, linked in statically at build time or dynamically (a <code>.so</code>) at load time. Linking works because both sides follow the same ABI.</td><td>libz, libssl, libstdc++</td></tr>
<tr><td><a href="#/stk-glibc">glibc</a></td><td>The C library on most Linux systems: <code>printf</code>, <code>malloc</code>, <code>strlen</code>, <code>fopen</code>, plus the wrappers that make the system calls behind <code>open()</code> and <code>write()</code>. Almost every program depends on it, including programs written in other languages whose runtimes call into it.</td><td>glibc 2.39 on Ubuntu 24.04</td></tr>
<tr><td><a href="#/r/os">Kernel</a></td><td>Manages the hardware and runs processes. Programs reach it only through system calls.</td><td>Linux 6.x</td></tr>
<tr><td><a href="#/stk-distro">Distribution</a></td><td>The kernel plus a chosen glibc, a compiler, and thousands of programs and libraries all built with those tools for one ISA and ABI, plus a package manager.</td><td>Debian, Ubuntu, Fedora, RHEL, Arch (apt, dnf, pacman)</td></tr>
</table></div>
<p>The ISA and the ABI sit underneath everything else: every other layer is compiled code, and compiled code is only meaningful for one ISA and one ABI. A distribution is what makes the middle layers line up. It picks one version of each and builds everything against them.</p>

<h3 id="sec-journey">One Program's Journey</h3>
<p>Follow <code>hello.c</code>, a program that calls <code>printf</code>, from source to output:</p>
<ol>
<li><strong>Write it.</strong> <code>hello.c</code> includes <code>stdio.h</code>, which declares <code>printf</code> but doesn't contain its code.</li>
<li><strong>Compile it.</strong> GCC or Clang translates it into instructions for the target ISA. The call to <code>printf</code> follows the ABI: on x86-64, the format string's address goes in <code>rdi</code> and <code>al</code> holds the number of vector registers used, since <code>printf</code> takes variable arguments. The <a href="#/r/comp">toolchain</a> covers the compile, assemble, and link steps.</li>
<li><strong>Link it.</strong> <code>printf</code> lives in glibc's <code>libc.so.6</code>, compiled earlier by the distribution, perhaps with a different compiler version. The linker records that the program needs <code>libc.so.6</code> and which versions of its symbols it uses.</li>
<li><strong>Load it.</strong> At startup the kernel maps the program and its interpreter, the dynamic loader <code>ld-linux-x86-64.so.2</code>, which ships with glibc. The loader maps <code>libc.so.6</code> and points the program's call at the real <code>printf</code> (see <a href="#/comp-load">Loading and Running</a>).</li>
<li><strong>Run it.</strong> <code>printf</code> formats the text into a buffer, and glibc's <code>write</code> wrapper executes the <code>syscall</code> instruction to enter the kernel (see <a href="#/exceptions/system-calls">System Calls</a>).</li>
<li><strong>Behind all of it,</strong> the distribution made sure the compiler, glibc, the loader, and the kernel are versions that fit together.</li>
</ol>

<h3 id="sec-failures">Three Everyday Failures</h3>
<p>Most "it won't run" problems are one of three mismatches, and the layers above say which:</p>
<ol>
<li><strong>An x86-64 binary on an ARM64 machine fails.</strong> The shell reports "cannot execute binary file: Exec format error". The ISA is different, so the bytes aren't valid instructions there. The fix is a rebuild for ARM64, or a translation layer such as Rosetta 2 or QEMU user mode.</li>
<li><strong>Mixing GCC-built and Clang-built code works.</strong> A library compiled by Clang links into a program compiled by GCC and runs correctly. Both compilers follow the same ABI, so they agree on every register, offset, and calling convention at the boundary.</li>
<li><strong>A binary built on a new distribution fails on an older one</strong> with "version \`GLIBC_2.xx' not found". The ISA and ABI match, but the binary asks for glibc symbol versions that the older system's glibc doesn't have. The fix is to build against the oldest glibc you need to support (see <a href="#/stk-glibc/versioning">Symbol Versioning</a>).</li>
</ol>

<h3 id="sec-pages">Where Each Layer Is Covered</h3>
<ul>
<li><a href="#/isa-defines/abi">What an ISA Defines: ISA vs. ABI</a> covers what an ABI specifies. <a href="#/stk-abi">ABI Compatibility in Practice</a> covers when it holds and when it breaks.</li>
<li><a href="#/comp-impl">GCC, Clang, and LLVM</a> (in the toolchain region) covers the two compilers and why their output mixes.</li>
<li><a href="#/stk-libs">Libraries: Static, Shared, and Versioned</a> covers sonames, library search, and compiler runtime libraries.</li>
<li><a href="#/stk-glibc">glibc and the C Runtime</a> covers program startup, the loader, and symbol versioning.</li>
<li><a href="#/stk-distro">Linux Distributions</a> covers what a distribution fixes, x86-64 microarchitecture levels, and moving binaries between systems.</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>Which layer of the stack explains each of these three outcomes?</p><p>Given:</p><ul><li>Case 1: a CLI tool built on an x86-64 laptop is copied to a Raspberry Pi 5 (Cortex-A76, ARM64) running Raspberry Pi OS, and the shell prints "cannot execute binary file: Exec format error"</li><li>Case 2: <code>libparse.a</code>, built by Clang 21, links into a program built by GCC 15 on the same x86-64 Ubuntu machine, and the program runs correctly</li><li>Case 3: a C program built with GCC 11 on Ubuntu 22.04 (glibc 2.35) is copied to a RHEL 8 machine (glibc 2.28, same x86-64 CPU), and it fails with "version \`GLIBC_2.34' not found"</li><li>Every program linked against glibc 2.34 or later references <code>__libc_start_main@GLIBC_2.34</code></li></ul>`,
        a: `<ol class="steps"><li><strong>Case 1 is the ISA.</strong> The binary holds x86-64 machine code, and the Cortex-A76 decodes only ARM64 instructions. The kernel checks the ELF header's machine field (x86-64) at <code>execve</code> and refuses to load it, hence "Exec format error". Nothing above the ISA matters until the instructions themselves match.</li><li><strong>Case 2 is the ABI holding.</strong> Both compilers target x86-64 Linux and follow the System V AMD64 psABI: the same argument registers, the same callee-saved registers, the same struct layout and type sizes. The linker only resolves symbol names, and the code on each side of every call agrees on where the values are.</li><li><strong>Case 3 is glibc's symbol versions.</strong> The ISA and ABI match, since both machines are x86-64 Linux. The program was linked against glibc 2.35, so its startup code calls <code>__libc_start_main@GLIBC_2.34</code>, even though the source never mentions that function. RHEL 8's glibc 2.28 predates that version, so the loader refuses to start the program before <code>main</code>. Building on a system with glibc 2.28 or older (or in a RHEL 8 container) fixes it, and the result still runs on Ubuntu 22.04, because newer glibc keeps every old version.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A colleague's binary runs on their Ubuntu 26.04 workstation but not on the team's RHEL 9 build servers. Which layer is the problem, will the binary run on RHEL 9 as is, and what are three ways to fix it?</p><p>Given:</p><ul><li>Workstation: Ubuntu 26.04, x86-64, glibc 2.43, GCC 15.2 (whose default C dialect is gnu23)</li><li>Build servers: RHEL 9, x86-64, glibc 2.34</li><li>The program is C, built with <code>gcc -O2</code> and no <code>-std</code> flag</li><li><code>objdump -T</code> on the binary lists exactly these glibc symbols:<ul><li><code>__libc_start_main</code> (GLIBC_2.34)</li><li><code>__isoc23_strtol</code> (GLIBC_2.38)</li><li><code>__printf_chk</code> (GLIBC_2.3.4)</li><li><code>__cxa_finalize</code> (GLIBC_2.2.5, weak)</li></ul></li><li>The binary links no libraries other than libc</li></ul>`,
        a: `<p>The ISA and the ABI match, so the problem is the glibc layer. The binary needs the newest version it references, <code>GLIBC_2.38</code>, and RHEL 9's glibc 2.34 doesn't define it. The loader stops with "version \`GLIBC_2.38' not found" before <code>main</code> runs. The other three symbols are fine there, because 2.34 includes <code>GLIBC_2.34</code> and everything older.</p><p>The 2.38 symbol comes from the C dialect, not from anything the program asked for. GCC 15 compiles as gnu23 by default, and under C23 glibc 2.38 and later map <code>strtol</code> to <code>__isoc23_strtol</code>, which also accepts <code>0b</code> binary prefixes. Three fixes:</p><ul><li><strong>Build on the oldest target.</strong> Compile inside a RHEL 9 (or UBI 9) container. The binary then references only versions that glibc 2.34 has, and it still runs on every newer glibc.</li><li><strong>Pick an older dialect.</strong> <code>-std=gnu17</code> turns off the C23 redirect, so <code>strtol</code> binds to <code>strtol@GLIBC_2.2.5</code> and the newest version needed becomes <code>GLIBC_2.34</code>, which RHEL 9 has. This works here only because <code>__libc_start_main@GLIBC_2.34</code> happens to fit. It isn't a general fix.</li><li><strong>Link statically.</strong> <code>-static</code> copies glibc's code into the binary, so there are no versioned imports. It is safe for a program that doesn't use name lookup or <code>dlopen</code>, both of which load shared parts of glibc at run time (see <a href="#/stk-glibc/static">Static Linking Caveats</a>).</li></ul><p>Building on the oldest supported system is the standard answer, because it removes the whole class of problems rather than the one symbol.</p>`
      }
    ]
  }
}, [
{
  id: "stk-abi",
  region: "stack",
  title: "ABI Compatibility in Practice",
  sections: [
    { id: "mech", label: "Mechanism in the ISA, Rules in the ABI" },
    { id: "psabi", label: "One psABI per ISA" },
    { id: "abi-api", label: "ABI vs. API Compatibility" },
    { id: "kernel", label: "The Kernel's Two ABIs" },
    { id: "cxx11", label: "A Real ABI Break: libstdc++'s Dual ABI" },
    { id: "mixing", label: "Why GCC and Clang Objects Link Together" }
  ],
  body: `
<p><a href="#/isa-defines/abi">What an ISA Defines: ISA vs. ABI</a> lists what an ABI specifies: argument and return registers, callee-saved registers, type sizes and alignment, struct layout, the stack frame, and the system call convention. This page is about keeping that agreement over time and across tools: where the rules are written down, what counts as breaking them, and one well-known case where they were broken on purpose.</p>

<h3 id="sec-mech">Mechanism in the ISA, Rules in the ABI</h3>
<p>The ISA provides the <strong>mechanisms</strong> for a procedure call. The <strong>rules</strong> for using them come from a separate document, the ABI. On x86-64 the ISA gives you:</p>
<ul>
<li><code>call</code>, which pushes the return address and jumps, and <code>ret</code>, which pops it and jumps back.</li>
<li><code>rsp</code> as the stack pointer, which <code>push</code> and <code>pop</code> change implicitly.</li>
<li>The registers and how each instruction uses them.</li>
</ul>
<p>The ISA says nothing about which register holds the first argument, who saves <code>rbx</code>, or how a frame is laid out. To the hardware, <code>rdi</code> is just a general-purpose register. Those rules come from the calling convention in the ABI (listed in <a href="#/isa-defines/abi">ISA vs. ABI</a>, with the x86-64 frame rules in <a href="#/comp-regalloc/frames">Prologue and Epilogue</a>).</p>
<p><strong>Who writes it.</strong> OS and toolchain vendors write the ABI, and compilers implement it:</p>
<ul>
<li>Microsoft writes the x64 convention that Windows uses.</li>
<li>The System V AMD64 psABI that Linux uses was drafted by GCC and SUSE developers together with AMD before the first x86-64 chips shipped. Intel later joined, and it's now maintained in the open by toolchain developers from Intel, SUSE, and others.</li>
</ul>
<p>The ABI is a software agreement, and it exists so that code from different compilers and libraries can call each other. That is why the same x86-64 hardware runs two different conventions on Linux and Windows.</p>
<p><strong>The rules only bind calls that cross a boundary.</strong> A <code>static</code> function that nothing outside its file can call is free to ignore the convention, because the compiler sees every caller. GCC does this through interprocedural passes. It makes specialized clones, named with suffixes such as <code>.isra.0</code> and <code>.constprop.0</code>, that drop or reorder arguments or pass parts of a struct in registers. <code>-fipa-ra</code> lets a caller keep values in caller-saved registers that the callee is known not to touch.</p>
<p><strong>The ISA still pushes the ABI in some directions.</strong> Some ISAs build parts of the convention into the hardware or the spec:</p>
<ul>
<li><strong>Arm:</strong> <code>bl</code> always writes the return address into x30, the link register, so that role is fixed by the hardware.</li>
<li><strong>RISC-V:</strong> <code>jal</code> can write any register, but the spec's register table uses the ABI names (<code>ra</code>, <code>sp</code>, <code>a0</code>), and its return-address-stack hints treat x1 and x5 as link registers. A call that uses another register works, but the return predictor won't track it.</li>
<li><strong>x86:</strong> <code>call</code> and <code>ret</code> use the stack, so the return address has to live in memory at <code>[rsp]</code>.</li>
<li><strong>SPARC:</strong> register windows shift on <code>save</code> and <code>restore</code>, so the caller's out registers become the callee's in registers, and the hardware fixes where arguments pass.</li>
</ul>
<p>Even so, the ISA and the ABI are separate documents.</p>

<h3 id="sec-psabi">One psABI per ISA</h3>
<p>The base System V ABI describes ELF and the parts that don't depend on the processor. Each ISA adds a <strong>processor-specific supplement (psABI)</strong>, and that document is what compilers, assemblers, linkers, and debuggers implement:</p>
<div class="tbl"><table>
<tr><th>ISA on Linux</th><th>psABI</th><th>Integer arguments</th><th>System call</th></tr>
<tr><td>x86-64</td><td>System V AMD64 psABI</td><td>rdi, rsi, rdx, rcx, r8, r9</td><td><code>syscall</code>, number in rax</td></tr>
<tr><td>ARM64</td><td>AAPCS64 (Arm's procedure call standard)</td><td>x0 to x7</td><td><code>svc #0</code>, number in x8</td></tr>
<tr><td>RISC-V</td><td>RISC-V ELF psABI (LP64D on Linux)</td><td>a0 to a7</td><td><code>ecall</code>, number in a7</td></tr>
</table></div>
<p>The psABI also fixes the data model. Linux on all three uses <strong>LP64</strong>: <code>int</code> is 4 bytes, and <code>long</code> and pointers are 8 bytes. 64-bit Windows uses LLP64, where <code>long</code> stays 4 bytes, which is one reason the same x86-64 code can't link across the two systems even though the ISA is identical.</p>

<h3 id="sec-abi-api">ABI vs. API Compatibility</h3>
<ul>
<li><strong>API compatible</strong> means old source still compiles against the new version: the same function names and argument types in the headers.</li>
<li><strong>ABI compatible</strong> means old binaries still work with the new version without recompiling: the same symbols, the same struct sizes and field offsets, the same calling conventions.</li>
</ul>
<p>The two come apart easily. Adding a field to the middle of a public struct keeps the API (source still compiles) but breaks the ABI (old binaries use the old offsets). Turning a function into a macro keeps the API but removes the symbol old binaries call. Changing <code>int</code> to <code>long</code> in a prototype may still compile, but callers built against the old header pass the value in a 32-bit register and the callee reads all 64 bits. Library maintainers who promise a stable ABI avoid all of these, or change the <a href="#/stk-libs/soname">soname</a> when they can't.</p>

<h3 id="sec-kernel">The Kernel's Two ABIs</h3>
<ul>
<li><strong>The system call ABI is stable.</strong> System call numbers, argument layouts, and the structures passed through them never change in a way that breaks a working program. A system call that needs new behavior gets a new number (<code>openat2</code>, <code>clone3</code>) and the old one stays. Linus Torvalds's rule is "we don't break userspace": a static binary from 2010 still runs on a current kernel.</li>
<li><strong>The internal kernel ABI is not stable.</strong> Functions and structures used inside the kernel, including those that loadable modules call, change in every release. A module must be built for the exact kernel it loads into, which is why out-of-tree drivers are rebuilt on every kernel update (DKMS automates this). Some enterprise distributions maintain a limited stable kernel ABI (kABI) for their own kernels within one major release.</li>
</ul>
<p>The split is deliberate: userspace is written by everyone and can't be recompiled on demand, while in-tree kernel code is all in one repository and can be changed together.</p>

<h3 id="sec-cxx11">A Real ABI Break: libstdc++'s Dual ABI</h3>
<p>C++11 required that <code>std::string</code> not use copy-on-write and that <code>std::list::size()</code> take constant time. libstdc++'s <code>std::string</code> was copy-on-write: a single pointer to a shared, reference-counted buffer. Meeting the standard meant a new layout (pointer, length, and a 16-byte small-string buffer), so the type changed size and every function taking a <code>std::string</code> changed meaning.</p>
<p>GCC 5 (2015) shipped both versions side by side:</p>
<ul>
<li>The new types live in an inline namespace, <code>std::__cxx11</code>, so they <strong>mangle to different symbol names</strong>. A library built with the old ABI exports <code>f(std::string const&amp;)</code> and a caller built with the new ABI looks for <code>f(std::__cxx11::basic_string&lt;...&gt; const&amp;)</code>. A mismatch fails at link time with an undefined reference, instead of corrupting memory at run time.</li>
<li>The macro <code>_GLIBCXX_USE_CXX11_ABI</code> chooses the ABI for each translation unit. It defaults to 1 (the new ABI), and setting it to 0 builds against the old one, for linking with libraries built before the switch.</li>
<li><code>libstdc++.so.6</code> contains both, so the soname didn't change and old binaries kept working.</li>
</ul>
<p>Distributions switched one release at a time and rebuilt every C++ package together. It is the standard example of why an ABI change, even one required by the language standard, costs an ecosystem far more than an API change.</p>

<h3 id="sec-mixing">Why GCC and Clang Objects Link Together</h3>
<p>For C, the psABI is the whole interface, and both compilers implement it, so a <code>.o</code> from one links with a <code>.o</code> from the other. For C++, both also follow the <strong>Itanium C++ ABI</strong>, the de facto standard on Linux for name mangling, vtable layout, exception handling, and RTTI, and Clang on Linux uses GCC's libstdc++ by default. What can still break the mix:</p>
<ul>
<li><strong>Different C++ standard libraries.</strong> libstdc++ and LLVM's libc++ define <code>std::string</code> and the containers differently. Code built against one can't pass those types to code built against the other.</li>
<li><strong>ABI-changing flags.</strong> <code>-fpack-struct</code>, <code>-mabi=</code>, <code>-fshort-enums</code>, or <code>-mregparm</code> on 32-bit x86 change layouts or conventions for one side only.</li>
<li><strong>Corners where the compilers disagreed.</strong> Rare types such as <code>__int128</code> alignment, <code>_BitInt</code>, or empty-struct arguments have had compiler bugs that were fixed in later versions. They are bugs against the psABI, not differences it allows.</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>Where does each argument and the return value of this function go, first on x86-64 Linux and then on ARM64 Linux?</p><pre><code>struct pair { long lo; long hi; };
double scale(long n, float f, int *p, struct pair s, double d, char c);</code></pre><p>Given:</p><ul><li>x86-64 follows the System V AMD64 psABI:<ul><li>Integer and pointer arguments: rdi, rsi, rdx, rcx, r8, r9, in order</li><li>Floating-point arguments: xmm0 to xmm7, in order, counted separately from the integer registers</li><li>A struct of at most 16 bytes made only of integer fields is split into 8-byte halves, each passed in the next integer register, if two are free</li><li>Floating-point return value: xmm0</li></ul></li><li>ARM64 follows AAPCS64:<ul><li>Integer and pointer arguments: x0 to x7 (w0 to w7 for 32-bit or smaller values)</li><li>Floating-point arguments: v0 to v7 (s for float, d for double), counted separately</li><li>A struct of at most 16 bytes that isn't all floating point goes in two consecutive integer registers</li><li>Floating-point return value: d0</li></ul></li></ul>`,
        a: `<ol class="steps"><li><strong>x86-64 integer class.</strong> Walk the arguments left to right and give each integer or pointer argument the next free integer register. <code>n</code> takes rdi and <code>p</code> takes rsi. The 16-byte struct has two integer halves, and two registers are free, so <code>s.lo</code> takes rdx and <code>s.hi</code> takes rcx. <code>c</code> takes r8 (the low byte, r8b).</li><li><strong>x86-64 floating-point class.</strong> The floating-point arguments use their own sequence: <code>f</code> takes xmm0 and <code>d</code> takes xmm1. The double result returns in xmm0.</li><li><strong>ARM64 integer class.</strong> Same walk with x registers: <code>n</code> in x0, <code>p</code> in x1, <code>s</code> in x2 and x3, and <code>c</code> in w4.</li><li><strong>ARM64 floating-point class.</strong> <code>f</code> in s0 and <code>d</code> in d1. The result returns in d0.</li><li><strong>What it shows.</strong> The two psABIs follow the same idea (separate integer and floating-point sequences, small structs split across registers) with different register names. Both compilers on a given ISA must produce exactly this assignment, which is the whole reason their objects can call each other.</li></ol>`
      },
      {
        q: `<p>A shared library was built with <code>_GLIBCXX_USE_CXX11_ABI=0</code> and an application with the default. They share a header that defines a plain struct (not a function taking <code>std::string</code>), so nothing fails to link. What size and field offsets does each side assume, and what happens when the application fills an array of these records and the library reads <code>id</code>?</p><pre><code>struct rec { std::string name; int id; };</code></pre><p>Given:</p><ul><li>Target: x86-64 Linux, GCC 15</li><li><code>sizeof(std::string)</code> with the old ABI: 8 bytes (one pointer)</li><li><code>sizeof(std::string)</code> with the new ABI: 32 bytes (pointer, length, 16-byte buffer)</li><li>Alignment of <code>std::string</code>: 8 bytes in both ABIs</li><li><code>int</code>: 4 bytes, 4-byte aligned</li><li>The array has 1,000 records, and the library reads <code>recs[1].id</code></li></ul>`,
        a: `<ol class="steps"><li><strong>Offset of <code>id</code>.</strong> <code>name</code> sits at offset 0, so <code>id</code> follows right after it, at the string's size.<div class="math chain"><span>\\(\\displaystyle \\text{off}_{\\text{old}} = 8\\ \\text{bytes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{off}_{\\text{new}} = 32\\ \\text{bytes} \\)</span></div></li><li><strong>Struct size.</strong> The struct's alignment is its largest member's, 8 bytes, so the size rounds the end of <code>id</code> up to a multiple of 8 bytes. In each sum below, the last 4 bytes are that padding.<div class="math chain"><span>\\(\\displaystyle S_{\\text{old}} = 8\\ \\text{bytes} + 4\\ \\text{bytes} + 4\\ \\text{bytes} \\)</span><span>\\(\\displaystyle = \\mathbf{16}\\ \\textbf{bytes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle S_{\\text{new}} = 32\\ \\text{bytes} + 4\\ \\text{bytes} + 4\\ \\text{bytes} \\)</span><span>\\(\\displaystyle = \\mathbf{40}\\ \\textbf{bytes} \\)</span></div></li><li><strong>Where the library reads.</strong> The library indexes with its own size and offset.<div class="math chain"><span>\\(\\displaystyle A_{\\text{lib}} = 1\\ \\text{record} \\times \\frac{16\\ \\text{bytes}}{1\\ \\text{record}} + 8\\ \\text{bytes} \\)</span><span>\\(\\displaystyle = 24\\ \\text{bytes} \\)</span></div></li><li><strong>What is at that address.</strong> In the application's layout, record 0 spans bytes 0 to 39, and its <code>name</code> holds a pointer (bytes 0 to 7), a length (bytes 8 to 15), and the 16-byte small-string buffer (bytes 16 to 31). Byte 24 is 8 bytes into that buffer. The library reads characters 8 to 11 of the first name as <code>id</code>, or unused buffer bytes if the name is long enough to live on the heap. If it reads <code>name</code> itself, it treats the application's buffer pointer as a pointer to a reference-counted copy-on-write block and may crash or corrupt the heap.</li><li><strong>Why nothing caught it.</strong> The <code>std::__cxx11</code> namespace changes the mangled name only of functions and variables whose types include the new string. A struct is a layout, not a symbol, so no symbol differs. This is why a library's public headers must not expose layouts that depend on a configurable ABI, or the library must be rebuilt with the same setting as its users.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A statically linked binary built in 2010 still runs on a Linux 6.18 kernel, but a driver module built for Linux 6.17 refuses to load on 6.18. Why the difference, and on x86-64, why does the fourth system call argument go in r10 when the fourth function argument goes in rcx?</p><p>Given:</p><ul><li>The binary was linked against glibc 2.11 for x86-64 Linux 2.6.32</li><li>The module was built out of tree against the 6.17 headers, with module versioning (CONFIG_MODVERSIONS) enabled</li><li>The x86-64 <code>syscall</code> instruction saves the return address in rcx and RFLAGS in r11</li></ul>`,
        a: `<p>A static binary depends on nothing but the system call ABI: its own copy of glibc executes <code>syscall</code> with a number in rax and arguments in registers. Linux keeps that ABI stable, so numbers, argument meanings, and structure layouts from 2.6.32 still work in 6.18, and newer behavior arrives under new numbers instead of changing old ones.</p><p>A module links against the kernel's internal functions and structures, which have no stability promise. With module versioning, each exported symbol carries a CRC of its prototype and the types it uses, and the loader compares the module's CRCs with the running kernel's. Any change to those types between 6.17 and 6.18 changes a CRC, and the load fails with "disagrees about version of symbol". Without that check, a changed struct offset would silently corrupt kernel memory, so the refusal is the safe outcome. The module has to be rebuilt against the 6.18 headers.</p><p>The register difference comes from the instruction. <code>syscall</code> overwrites rcx with the return address and r11 with RFLAGS, so neither can carry an argument into the kernel. The kernel's convention moves the fourth argument to r10, and glibc's system call wrappers put it there before executing <code>syscall</code>. The rest of the order (rdi, rsi, rdx, then r8, r9) matches the function call ABI, which keeps the wrapper short.</p>`
      },
      {
        q: `<p>Your team builds a C++ service with Clang 21 and links prebuilt vendor libraries that were built with GCC 13. When will this work, and what would you check if a call into a vendor library crashes?</p><p>Given:</p><ul><li>Target: x86-64 Linux</li><li>The vendor's public API passes <code>std::string</code>, <code>std::vector&lt;int&gt;</code>, and plain C structs</li><li>The vendor libraries are linked against <code>libstdc++.so.6</code></li><li>Your build uses Clang's default C++ standard library on Linux, unless someone set <code>-stdlib=libc++</code></li></ul>`,
        a: `<p>It works when both sides agree on three things:</p><ul><li><strong>The psABI</strong> (registers, struct layout, stack frame). Clang and GCC both implement the System V AMD64 psABI, so plain C structs and calls are fine.</li><li><strong>The C++ ABI</strong> (mangling, vtables, exceptions, RTTI). Both follow the Itanium C++ ABI, so names resolve and exceptions can cross the boundary.</li><li><strong>The standard library's types.</strong> <code>std::string</code> and <code>std::vector</code> layouts belong to the library, not the compiler. Clang on Linux uses libstdc++ by default, so they match, but only if nobody set <code>-stdlib=libc++</code>. libc++ has different layouts and its own inline namespace (<code>std::__1</code>), so a mismatch shows up as undefined references at link time.</li></ul><p>If it links but crashes, check, in order:</p><ol><li><strong>The dual ABI setting.</strong> If the vendor built with <code>_GLIBCXX_USE_CXX11_ABI=0</code>, functions taking strings fail to link, but structs that contain strings silently disagree on layout.</li><li><strong>The libstdc++ version at run time.</strong> Code built by a newer compiler may need newer <code>GLIBCXX_3.4.x</code> symbols. That gives a loader error, not a crash, but a wrongly bundled older <code>libstdc++.so.6</code> earlier in the search path is a common source of confusion.</li><li><strong>ABI-changing flags and macros on either side:</strong> <code>-fpack-struct</code>, <code>-fshort-enums</code>, <code>_GLIBCXX_DEBUG</code> (which changes container layouts), or different <code>#pragma pack</code> around the vendor's headers.</li><li><strong>One-definition violations:</strong> two different versions of the same inline function or class compiled into both sides, with the linker keeping one copy.</li></ol>`
      }
    ]
  }
},

{
  id: "stk-libs",
  region: "stack",
  title: "Libraries: Static, Shared, and Versioned",
  sections: [
    { id: "what", label: "What a Library Is" },
    { id: "kinds", label: "Static and Shared Libraries" },
    { id: "soname", label: "Sonames and Versions" },
    { id: "search", label: "How the Loader Finds a Library" },
    { id: "runtime", label: "Compiler Runtime Libraries" }
  ],
  body: `
<p>Libraries are how compiled code gets reused: written once, compiled once, and called by programs that were built later and separately. This page covers the files and the naming scheme that make that work. The mechanics of linking are in <a href="#/comp-link">Linking</a>, and how a call reaches a shared library at run time is in <a href="#/comp-plt">Dynamic Linking: The PLT and GOT</a>.</p>

<h3 id="sec-what">What a Library Is</h3>
<p>A library is a collection of compiled functions and data with a set of exported symbols, plus headers that declare them. The headers give the API, which the compiler checks. The compiled code gives the ABI, which the linker and loader rely on. A program and a library work together only if the program was compiled against headers that match the library's binary.</p>

<h3 id="sec-kinds">Static and Shared Libraries</h3>
<ul>
<li><strong>A static library</strong> (<code>libfoo.a</code>) is an archive of <code>.o</code> files made with <code>ar</code>. At link time, the linker copies in only the members that define a symbol the program still needs. The result has no dependency on the library at run time.</li>
<li><strong>A shared library</strong> (<code>libfoo.so</code>) is a complete ELF object built as position-independent code. The linker records it as a dependency (<code>DT_NEEDED</code>), and the dynamic loader maps it when the program starts. One copy of its code in memory serves every process that uses it.</li>
</ul>
<p>The trade-offs are in <a href="#/comp-link/static-dynamic">Static vs. Dynamic Linking</a>. In practice, a distribution builds almost everything against shared libraries, so a security fix to one library takes effect in every program after one package update.</p>

<h3 id="sec-soname">Sonames and Versions</h3>
<p>A shared library has three names, which do three different jobs:</p>
<div class="tbl"><table>
<tr><th>Name</th><th>Example</th><th>Used by</th></tr>
<tr><td>Real name</td><td><code>libz.so.1.3.1</code></td><td>The file that holds the code</td></tr>
<tr><td>Soname</td><td><code>libz.so.1</code></td><td>The loader at run time. Stored in the library's <code>DT_SONAME</code> and copied into each program's <code>DT_NEEDED</code>.</td></tr>
<tr><td>Linker name</td><td><code>libz.so</code></td><td>The linker at build time, for <code>-lz</code>. Shipped only in the development package.</td></tr>
</table></div>
<ul>
<li>The <strong>soname's number is the ABI version.</strong> A compatible release (new functions, bug fixes) keeps the soname, and existing programs pick it up automatically. An incompatible release bumps it to <code>libz.so.2</code>, and old programs keep loading <code>libz.so.1</code> as long as it stays installed. Both can be installed at once.</li>
<li><strong>ldconfig</strong> creates the soname symlink (<code>libz.so.1 → libz.so.1.3.1</code>) and rebuilds <code>/etc/ld.so.cache</code>, the index the loader searches. Package managers run it after installing a library.</li>
<li>Some libraries also version individual symbols, as glibc does (see <a href="#/stk-glibc/versioning">Symbol Versioning</a>). That lets one soname last for decades while individual functions change.</li>
</ul>

<h3 id="sec-search">How the Loader Finds a Library</h3>
<p>For each <code>DT_NEEDED</code> name without a slash, the glibc loader tries, in order:</p>
<ol>
<li><code>DT_RPATH</code> in the program, but only if it has no <code>DT_RUNPATH</code>. This is the legacy form.</li>
<li>The directories in <code>LD_LIBRARY_PATH</code>, ignored for setuid programs.</li>
<li><code>DT_RUNPATH</code> in the object that needs the library. Modern linkers write this for <code>-Wl,-rpath</code>.</li>
<li><code>/etc/ld.so.cache</code>, built by ldconfig from <code>/etc/ld.so.conf</code>.</li>
<li>The default directories, such as <code>/lib</code> and <code>/usr/lib</code> (or their multiarch forms, like <code>/usr/lib/x86_64-linux-gnu</code>).</li>
</ol>
<p>An rpath can contain <code>$ORIGIN</code>, the directory of the object itself, so an application can ship its libraries in <code>../lib</code> next to its binary and stay relocatable. <code>ldd prog</code> shows which file each dependency resolves to, and <code>LD_DEBUG=libs</code> shows every directory tried.</p>

<h3 id="sec-runtime">Compiler Runtime Libraries</h3>
<p>Compilers emit calls to helper functions for operations the ISA doesn't do in one instruction, and those helpers live in a runtime library that comes with the compiler, not with glibc:</p>
<ul>
<li><strong>libgcc</strong> (GCC) and <strong>compiler-rt</strong> (LLVM) hold the builtins: 128-bit division (<code>__divti3</code>, <code>__udivti3</code>), soft-float routines on cores without an FPU, and bit-counting fallbacks. Most of it is linked statically from <code>libgcc.a</code>. The shared <code>libgcc_s.so.1</code> holds the stack unwinder that C++ exceptions and <code>pthread_cancel</code> use. LLVM's equivalent unwinder is libunwind.</li>
<li><strong>C++ standard libraries:</strong> GCC's <strong>libstdc++</strong> (<code>libstdc++.so.6</code>) and LLVM's <strong>libc++</strong>. Clang on Linux uses libstdc++ by default, so it stays compatible with the rest of the distribution. The two libraries aren't interchangeable at the binary level (see <a href="#/stk-abi/mixing">Why GCC and Clang Objects Link Together</a>).</li>
<li><strong>libatomic</strong> supplies atomic operations too wide for the hardware (for example 16-byte atomics where the instruction isn't available), and <strong>libgomp</strong> or LLVM's <strong>libomp</strong> provide the OpenMP runtime.</li>
</ul>
<p>The compiler driver (<code>gcc</code> or <code>clang</code>, not <code>ld</code>) knows to add these. That's why linking by calling <code>ld</code> directly often fails with undefined references to names like <code>__udivti3</code>.</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A container image will hold n small C tools. How many tools does it take before dynamic linking uses less disk than static linking?</p><p>Given:</p><ul><li>Each tool is roughly the same size as this test program, measured on Ubuntu 26.04 x86-64 with GCC 15.2 and glibc 2.43, <code>-O2</code>:<ul><li>Dynamically linked: 16,008 bytes</li><li>Statically linked (<code>-static</code>): 816,808 bytes</li></ul></li><li>A dynamic build also needs these files in the image:<ul><li><code>libc.so.6</code>: 2,190,608 bytes</li><li><code>ld-linux-x86-64.so.2</code>: 254,864 bytes</li></ul></li><li>A static build needs no other files</li><li>Count only these files, and ignore file system block rounding</li></ul>`,
        a: `<ol class="steps"><li><strong>The shared files.</strong> A dynamic build pays for libc and the loader once, however many tools use them.<div class="math chain"><span>\\(\\displaystyle F = 2{,}190{,}608\\ \\text{bytes} + 254{,}864\\ \\text{bytes} \\)</span><span>\\(\\displaystyle = 2{,}445{,}472\\ \\text{bytes} \\)</span></div></li><li><strong>Disk for each choice.</strong> Static linking pays the full size for every tool. Dynamic linking pays a small size per tool plus F.<div class="math chain"><span>\\(\\displaystyle D_{\\text{static}}(n) = n \\times \\frac{816{,}808\\ \\text{bytes}}{1\\ \\text{tool}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle D_{\\text{dyn}}(n) = n \\times \\frac{16{,}008\\ \\text{bytes}}{1\\ \\text{tool}} + F \\)</span></div></li><li><strong>Saving per tool.</strong> Each tool built dynamically saves the difference between its static and dynamic sizes.<div class="math chain"><span>\\(\\displaystyle s = \\frac{816{,}808\\ \\text{bytes}}{1\\ \\text{tool}} - \\frac{16{,}008\\ \\text{bytes}}{1\\ \\text{tool}} \\)</span><span>\\(\\displaystyle = \\frac{800{,}800\\ \\text{bytes}}{1\\ \\text{tool}} \\)</span></div></li><li><strong>Break-even.</strong> Setting the two disk totals equal gives n s = F: the shared files are paid back once enough tools have each saved s.<div class="math chain"><span>\\(\\displaystyle n^{*} = 2{,}445{,}472\\ \\text{bytes} \\times \\frac{1\\ \\text{tool}}{800{,}800\\ \\text{bytes}} \\)</span><span>\\(\\displaystyle \\approx 3.05\\ \\text{tools} \\)</span></div></li><li><strong>Round to whole tools.</strong> n must be a whole number, so check the two whole numbers around 3.05. The gap D<sub>static</sub>(n) − D<sub>dyn</sub>(n) is n s − F. At 3 tools static is still smaller, and at 4 dynamic linking wins.<div class="math chain"><span>\\(\\displaystyle n s \\big|_{n=3} = 3\\ \\text{tools} \\times \\frac{800{,}800\\ \\text{bytes}}{1\\ \\text{tool}} \\)</span><span>\\(\\displaystyle = 2{,}402{,}400\\ \\text{bytes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\Delta D(3) = 2{,}402{,}400\\ \\text{bytes} - 2{,}445{,}472\\ \\text{bytes} \\)</span><span>\\(\\displaystyle = -43{,}072\\ \\text{bytes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle n s \\big|_{n=4} = 4\\ \\text{tools} \\times \\frac{800{,}800\\ \\text{bytes}}{1\\ \\text{tool}} \\)</span><span>\\(\\displaystyle = 3{,}203{,}200\\ \\text{bytes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\Delta D(4) = 3{,}203{,}200\\ \\text{bytes} - 2{,}445{,}472\\ \\text{bytes} \\)</span><span>\\(\\displaystyle = 757{,}728\\ \\text{bytes} \\)</span></div>Dynamic linking uses less disk from <strong>4 tools</strong> on.</li><li><strong>What it leaves out.</strong> Most of the static size is glibc's own code (stdio, locale support, and the IFUNC variants of string functions), which is why even a tiny program grows by about 800 KB. Memory behaves like disk here: the dynamic tools share one copy of libc's code in the page cache, while every static tool maps its own.</li></ol>`
      },
      {
        q: `<p>A project ships <code>libgeo</code>. Which files and symlinks exist after each step, and which <code>DT_NEEDED</code> name does the application record?</p><p>Given:</p><ul><li>Step 1: version 1.4.2 is built with <code>-Wl,-soname,libgeo.so.1</code> and installed as <code>/usr/lib/libgeo.so.1.4.2</code>, and ldconfig runs</li><li>Step 2: the development package adds the link-time symlink, and <code>app</code> is built with <code>-lgeo</code></li><li>Step 3: version 1.5.0 (only new functions) is installed as <code>libgeo.so.1.5.0</code> with soname <code>libgeo.so.1</code>, and ldconfig runs</li><li>Step 4: version 2.0.0 (a struct in the API changed size) is installed as <code>libgeo.so.2.0.0</code> with soname <code>libgeo.so.2</code>, the development symlink is updated, and ldconfig runs</li><li><code>app</code> is not rebuilt after step 2</li></ul>`,
        a: `<ol class="steps"><li><strong>After step 1.</strong> ldconfig reads the soname inside the file and creates <code>libgeo.so.1 → libgeo.so.1.4.2</code>. No <code>libgeo.so</code> exists yet, so nothing can link with <code>-lgeo</code>.</li><li><strong>After step 2.</strong> The development package adds <code>libgeo.so → libgeo.so.1</code>. The linker follows it to the real file, reads its <code>DT_SONAME</code>, and records <strong><code>libgeo.so.1</code></strong> as <code>app</code>'s <code>DT_NEEDED</code>, not the linker name or the real name.</li><li><strong>After step 3.</strong> ldconfig repoints <code>libgeo.so.1 → libgeo.so.1.5.0</code>. <code>app</code> loads the new file without being rebuilt, and works, because only functions were added.</li><li><strong>After step 4.</strong> ldconfig adds <code>libgeo.so.2 → libgeo.so.2.0.0</code> next to <code>libgeo.so.1</code>, and <code>libgeo.so</code> now points at version 2. <code>app</code> still asks for <code>libgeo.so.1</code> and keeps loading 1.5.0, so it is safe from the changed struct. Programs built after step 4 record <code>libgeo.so.2</code>. Version 1 can be removed only once nothing needs it.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Which copy of <code>libcrypto.so.3</code> does each program load, and why?</p><p>Given:</p><ul><li>Three copies exist:<ul><li><code>/opt/tool/lib/libcrypto.so.3</code> (bundled with the tool)</li><li><code>/home/ci/openssl/lib/libcrypto.so.3</code> (a developer's build)</li><li><code>/usr/lib/x86_64-linux-gnu/libcrypto.so.3</code> (the distribution's, listed in <code>/etc/ld.so.cache</code>)</li></ul></li><li>The environment has <code>LD_LIBRARY_PATH=/home/ci/openssl/lib</code></li><li>Program A, <code>/opt/tool/bin/tool</code>, was linked with <code>-Wl,-rpath,'$ORIGIN/../lib'</code> by a current GNU ld, which writes <code>DT_RUNPATH</code></li><li>Program B, <code>/opt/tool/bin/legacy</code>, has the same path in <code>DT_RPATH</code> and no <code>DT_RUNPATH</code></li><li>Program C is <code>/usr/bin/sudo</code>, which is setuid root and has no rpath</li><li>All three copies are built for x86-64 with the same soname</li></ul>`,
        a: `<ul><li><strong>Program A loads the developer's copy.</strong> <code>DT_RUNPATH</code> is searched after <code>LD_LIBRARY_PATH</code>, so <code>/home/ci/openssl/lib</code> wins over the bundled <code>/opt/tool/lib</code>. This is the intended difference between RUNPATH and RPATH: the user's environment can override it.</li><li><strong>Program B loads the bundled copy.</strong> A <code>DT_RPATH</code> in an object without <code>DT_RUNPATH</code> is searched before <code>LD_LIBRARY_PATH</code>, and <code>$ORIGIN/../lib</code> expands to <code>/opt/tool/lib</code>.</li><li><strong>Program C loads the distribution's copy.</strong> For setuid programs the loader runs in secure mode and ignores <code>LD_LIBRARY_PATH</code>, otherwise any user could inject code into a root process. With no rpath, the cache gives the distribution's copy.</li></ul><p>To check, run <code>ldd</code> on A and B, or run them with <code>LD_DEBUG=libs</code> to see every directory tried. <code>ldd</code> misleads on C: it runs the loader in list mode, not the setuid program itself, so secure mode is off and it reports the <code>LD_LIBRARY_PATH</code> copy that a real run ignores. A tool that bundles its libraries and must not be overridden should either use <code>DT_RPATH</code> (link with <code>--disable-new-dtags</code>) or, better, use library names that don't collide with the system's.</p>`
      },
      {
        q: `<p>A developer links a program by calling <code>ld</code> directly and gets "undefined reference to <code>__udivti3</code>". The same objects link fine with <code>gcc</code>. Where does that symbol come from, why didn't the source call it, and what changes if the build switches to <code>clang --rtlib=compiler-rt --unwindlib=libunwind</code>?</p><p>Given:</p><ul><li>Target: x86-64 Linux, GCC 15 and Clang 21</li><li>The source divides two <code>unsigned __int128</code> values</li><li>The program also throws and catches a C++ exception</li><li>x86-64's <code>div</code> instruction divides a 128-bit dividend by a 64-bit divisor and faults if the quotient doesn't fit in 64 bits</li></ul>`,
        a: `<p><code>__udivti3</code> is a compiler runtime helper: unsigned division of two 128-bit integers. x86-64's <code>div</code> takes only a 64-bit divisor and must produce a 64-bit quotient, so a general 128 by 128 division can't be one instruction. The compiler emits a call to the helper instead. The source never names it, and neither does glibc, which doesn't provide it.</p><p>It lives in <strong>libgcc.a</strong> for GCC (compiler-rt's builtins library provides the same name for Clang). The <code>gcc</code> driver adds <code>-lgcc</code>, <code>-lgcc_s</code> or <code>-lgcc_eh</code>, the C library, and the startup files (<code>crt1.o</code>, <code>crti.o</code>, <code>crtbegin.o</code>, <code>crtend.o</code>, <code>crtn.o</code>) to the <code>ld</code> command line. Calling <code>ld</code> directly leaves all of them out. Running <code>gcc -v</code> on the link shows the full command.</p><p>With <code>clang --rtlib=compiler-rt --unwindlib=libunwind</code>, the builtins come from compiler-rt's <code>libclang_rt.builtins</code> archive, and the exception unwinder comes from LLVM's libunwind instead of <code>libgcc_s.so.1</code>. The program then has no dependency on any GCC runtime library. The C++ standard library is a separate choice: it stays libstdc++ unless <code>-stdlib=libc++</code> is also given, and libstdc++ itself was built expecting GCC's unwinder interface, which libunwind implements.</p>`
      }
    ]
  }
},

{
  id: "stk-glibc",
  region: "stack",
  title: "glibc and the C Runtime",
  sections: [
    { id: "provides", label: "What glibc Provides" },
    { id: "startup", label: "From _start to main" },
    { id: "loader", label: "The Dynamic Loader Ships with glibc" },
    { id: "versioning", label: "Symbol Versioning" },
    { id: "merged", label: "One libc Since 2.34" },
    { id: "static", label: "Static Linking Caveats" },
    { id: "alternatives", label: "musl and Bionic" }
  ],
  body: `
<p>The GNU C Library is the C library on almost every desktop and server Linux distribution. Nearly every process links against it, either directly or through a language runtime (CPython, the JVM, and Node.js all do), so its version is one of the most important facts about a Linux system.</p>

<h3 id="sec-provides">What glibc Provides</h3>
<ul>
<li><strong>The ISO C standard library:</strong> <code>printf</code>, <code>malloc</code>, <code>strlen</code>, <code>fopen</code>, <code>qsort</code>, the math library (<code>libm</code>), and locale support.</li>
<li><strong>POSIX and Linux interfaces:</strong> threads (<code>pthread_create</code>), <code>dlopen</code>, sockets, <code>getaddrinfo</code>, users and groups (<code>getpwnam</code>).</li>
<li><strong>System call wrappers:</strong> <code>open</code>, <code>read</code>, <code>write</code>, <code>mmap</code>. Each one puts the arguments in the registers the kernel expects, executes the <code>syscall</code> instruction, and turns a negative result into <code>-1</code> plus <code>errno</code>. How the instruction enters the kernel is in <a href="#/exceptions/system-calls">System Calls</a>, and the process calls built on it are in <a href="#/process-syscalls">Process System Calls</a>.</li>
<li><strong>Tuned implementations</strong> chosen at load time: <code>memcpy</code>, <code>strlen</code>, and friends exist in several versions (SSE2, AVX2, AVX-512, EVEX), and an <strong>IFUNC</strong> resolver picks one for the running CPU when the symbol is bound.</li>
</ul>

<h3 id="sec-startup">From _start to main</h3>
<p><code>main</code> is not the first code that runs. For a dynamically linked program on x86-64:</p>
<ol>
<li><strong>The kernel</strong> (<code>execve</code>) maps the program, sees its <code>PT_INTERP</code> segment naming <code>/lib64/ld-linux-x86-64.so.2</code>, maps that too, puts <code>argc</code>, <code>argv</code>, the environment, and the auxiliary vector on the stack, and jumps to the loader's entry point.</li>
<li><strong>The loader</strong> maps every <code>DT_NEEDED</code> library, applies relocations, resolves symbols (running IFUNC resolvers), sets up thread-local storage, runs the libraries' initializers, and jumps to the program's entry point.</li>
<li><strong><code>_start</code></strong>, in <code>crt1.o</code> (<code>Scrt1.o</code> for a PIE), comes from glibc and is linked into every program. It is a few instructions of assembly: clear the frame pointer, align the stack, and call <code>__libc_start_main</code> with the address of <code>main</code>.</li>
<li><strong><code>__libc_start_main</code></strong>, in libc, finishes setup (security checks, the program's own constructors in <code>.init_array</code>, registering destructors), then calls <code>main(argc, argv, envp)</code>.</li>
<li><strong>When <code>main</code> returns,</strong> <code>__libc_start_main</code> passes its return value to <code>exit</code>, which runs <code>atexit</code> handlers and destructors, flushes stdio buffers, and makes the <code>exit_group</code> system call.</li>
</ol>
<p>The other startup files (<code>crti.o</code> and <code>crtn.o</code> from glibc, <code>crtbegin.o</code> and <code>crtend.o</code> from the compiler) frame the <code>.init</code> and <code>.fini</code> sections. The compiler driver adds all of them to the link.</p>

<h3 id="sec-loader">The Dynamic Loader Ships with glibc</h3>
<p>The dynamic loader (also called the dynamic linker, <code>ld.so</code>) is part of glibc, not a separate project, and its path is fixed by the psABI: <code>/lib64/ld-linux-x86-64.so.2</code> on x86-64 and <code>/lib/ld-linux-aarch64.so.1</code> on ARM64. The path is written into every dynamically linked program. The loader and <code>libc.so.6</code> share private interfaces and must come from the same glibc build, which is why a newer <code>libc.so.6</code> can't be dropped next to an older loader. The loader can also be run as a program: <code>ld-linux-x86-64.so.2 --list ./prog</code> is what <code>ldd</code> does underneath.</p>

<h3 id="sec-versioning">Symbol Versioning</h3>
<p>glibc's soname has been <code>libc.so.6</code> since 1997, yet its functions have changed many times. It manages that with <strong>symbol versions</strong>: each exported symbol carries a version tag, and one library can hold several versions of the same function.</p>
<ul>
<li>When a program links, it records the default (newest) version of each symbol it uses, such as <code>memcpy@GLIBC_2.14</code>. glibc 2.14 brought in a faster <code>memcpy</code> that may copy in a different order, which broke old programs that wrongly passed overlapping buffers. Old binaries kept the old, overlap-tolerant behavior through <code>memcpy@GLIBC_2.2.5</code> (2.2.5 is the first x86-64 version).</li>
<li>At startup, the loader checks that every version the program needs exists in the installed glibc. If one is missing, it stops before <code>main</code> with "version \`GLIBC_2.xx' not found".</li>
<li><strong>Backward compatible:</strong> a newer glibc keeps every old version, so old binaries run on new systems. <strong>Not forward compatible:</strong> a binary that needs a version newer than the installed glibc won't start.</li>
</ul>
<p>The versions a binary needs depend on the glibc it was built against, not on which functions the source calls. Linking against glibc 2.34 or later makes even an empty <code>main</code> need <code>__libc_start_main@GLIBC_2.34</code>, because 2.34 changed how the startup code calls it. With glibc 2.38 or later, a program compiled as C23 (the default from GCC 15) or with <code>_GNU_SOURCE</code> (which g++ always defines) uses <code>__isoc23_strtol@GLIBC_2.38</code> for every <code>strtol</code>. The rule follows: <strong>build on the oldest glibc you need to support</strong>, usually inside a container image of the oldest target distribution. <code>objdump -T prog | grep GLIBC_</code> lists what a binary needs.</p>

<h3 id="sec-merged">One libc Since 2.34</h3>
<p>Through glibc 2.33, threads lived in <code>libpthread.so.0</code>, <code>dlopen</code> in <code>libdl.so.2</code>, and a few functions in <code>librt</code> and <code>libutil</code>. glibc 2.34 (2021) moved all of them into <code>libc.so.6</code>. The old files remain as empty stubs, so old binaries that list them in <code>DT_NEEDED</code> still load, and <code>-lpthread</code> still links. Two effects followed: every program became thread-capable at no extra cost, and linking against 2.34 or later pulls in new symbol versions for these functions, part of why binaries built since then don't run on older systems.</p>

<h3 id="sec-static">Static Linking Caveats</h3>
<p><code>gcc -static</code> works with glibc, but glibc isn't designed for it:</p>
<ul>
<li><strong>Name lookup (NSS):</strong> <code>getaddrinfo</code>, <code>getpwnam</code>, and <code>getgrnam</code> read <code>/etc/nsswitch.conf</code>. The <code>files</code> and <code>dns</code> sources are built into current glibc, but others are plugins loaded with <code>dlopen</code>, such as <code>libnss_systemd.so.2</code> or SSSD's <code>libnss_sss.so.2</code>. A static binary still loads them at run time, and they must come from the same glibc version it was built with. The linker warns: "Using 'getaddrinfo' in statically linked applications requires at runtime the shared libraries from the glibc version used for linking."</li>
<li><strong><code>dlopen</code></strong> in a static program has the same problem for any library it loads.</li>
<li><strong>iconv and locales</strong> also load modules at run time.</li>
<li><strong>Licensing:</strong> glibc is LGPL, which allows static linking but obliges the distributor to let users relink with a modified glibc.</li>
</ul>
<p>Programs meant to be fully static, such as tools for minimal containers, are usually built against musl instead.</p>

<h3 id="sec-alternatives">musl and Bionic</h3>
<ul>
<li><strong>musl</strong> is a small, static-friendly C library. Alpine Linux uses it. It has no symbol versioning and does name lookup without loadable plugins, so fully static binaries work well. Its loader is <code>/lib/ld-musl-x86_64.so.1</code>. glibc binaries don't run on it unmodified, and the reverse doesn't work either.</li>
<li><strong>Bionic</strong> is Android's C library, written for small memory use and a non-GPL license. Android shares the Linux kernel with distributions, but its userspace and C library are separate, so ordinary Linux binaries don't run on Android.</li>
</ul>
<p>The target triple names the C library: <code>x86_64-linux-gnu</code> for glibc, <code>x86_64-linux-musl</code>, and <code>aarch64-linux-android</code> (see <a href="#/comp-impl/triples">Target Triples</a>).</p>
`,
  practice: {
    guided: [
      {
        q: `<p>Which of these distributions can run the binary, and which can after a rebuild with <code>-std=gnu17</code>?</p><p>Given:</p><ul><li>The binary was built on Ubuntu 26.04 (glibc 2.43) with GCC 15, and <code>objdump -T</code> lists these glibc versions:<ul><li><code>__libc_start_main@GLIBC_2.34</code></li><li><code>__isoc23_strtol@GLIBC_2.38</code></li><li><code>__printf_chk@GLIBC_2.3.4</code></li><li><code>__cxa_finalize@GLIBC_2.2.5</code></li></ul></li><li>With <code>-std=gnu17</code>, the <code>__isoc23_strtol</code> line becomes <code>strtol@GLIBC_2.2.5</code> and nothing else changes</li><li>Targets, all x86-64:<ul><li>RHEL 8: glibc 2.28</li><li>RHEL 9: glibc 2.34</li><li>Debian 12: glibc 2.36</li><li>Ubuntu 22.04: glibc 2.35</li><li>Ubuntu 24.04: glibc 2.39</li></ul></li></ul>`,
        a: `<ol class="steps"><li><strong>Find the floor.</strong> A binary runs only where glibc has every version it needs, so its floor is the newest version in the list: <code>GLIBC_2.38</code>.</li><li><strong>Compare with each target.</strong> Only glibc 2.38 or later qualifies, so of the five, only <strong>Ubuntu 24.04</strong> (2.39) runs it. The other four stop with "version \`GLIBC_2.38' not found".</li><li><strong>Floor after the rebuild.</strong> The C23 redirect is gone, and the newest version left is <code>GLIBC_2.34</code>, from <code>__libc_start_main</code>.</li><li><strong>Compare again.</strong> RHEL 9 (2.34), Ubuntu 22.04 (2.35), Debian 12 (2.36), and Ubuntu 24.04 (2.39) now run it. <strong>RHEL 8</strong> (2.28) still can't, because any program linked against glibc 2.34 or later needs <code>__libc_start_main@GLIBC_2.34</code>. Reaching RHEL 8 takes a build on glibc 2.28 or older, for example in a RHEL 8 container.</li></ol>`
      },
      {
        q: `<p>A program prints 10,000,000 lines with <code>printf</code>. How many <code>write</code> system calls does glibc make, and how long do they take, when stdout is a terminal and when it is redirected to a file?</p><p>Given:</p><ul><li>Each line is 24 bytes, newline included</li><li>glibc's stdout is line buffered on a terminal (one <code>write</code> per line) and fully buffered otherwise</li><li>The full buffer is the file's preferred block size, <code>st_blksize</code> = 4096 bytes on ext4</li><li>Measured cost of one small <code>write</code> system call, including the kernel's work: 0.6 µs on a terminal (pseudo-terminal), and 0.25 µs plus 0.05 µs per KiB copied to a file in the page cache</li><li>Ignore the time spent formatting in <code>printf</code></li></ul>`,
        a: `<ol class="steps"><li><strong>Terminal: one call per line.</strong> Line buffering flushes at every newline.<div class="math chain"><span>\\(\\displaystyle N_{\\text{tty}} = 10{,}000{,}000\\ \\text{lines} \\times \\frac{1\\ \\text{write}}{1\\ \\text{line}} \\)</span><span>\\(\\displaystyle = 10{,}000{,}000\\ \\text{writes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{tty}} = 10{,}000{,}000\\ \\text{writes} \\times \\frac{0.6\\ \\mu\\text{s}}{1\\ \\text{write}} \\)</span><span>\\(\\displaystyle = \\mathbf{6}\\ \\textbf{s} \\)</span></div></li><li><strong>File: one call per full buffer.</strong> The total output divided by the buffer size gives the number of flushes, rounded up for the final partial buffer that <code>exit</code> flushes.<div class="math chain"><span>\\(\\displaystyle B = 10{,}000{,}000\\ \\text{lines} \\times \\frac{24\\ \\text{bytes}}{1\\ \\text{line}} \\)</span><span>\\(\\displaystyle = 240{,}000{,}000\\ \\text{bytes} \\)</span></div><div class="math chain"><span>\\(\\displaystyle N_{\\text{file}} = \\left\\lceil 240{,}000{,}000\\ \\text{bytes} \\times \\frac{1\\ \\text{write}}{4096\\ \\text{bytes}} \\right\\rceil \\)</span><span>\\(\\displaystyle = \\lceil 58{,}593.75\\ \\text{writes} \\rceil \\)</span><span>\\(\\displaystyle = 58{,}594\\ \\text{writes} \\)</span></div></li><li><strong>File time.</strong> Each call pays the fixed cost, and the copy cost depends only on the total bytes, which is the same however they are split.<div class="math chain"><span>\\(\\displaystyle T_{\\text{fixed}} = 58{,}594\\ \\text{writes} \\times \\frac{0.25\\ \\mu\\text{s}}{1\\ \\text{write}} \\)</span><span>\\(\\displaystyle = 14{,}648.5\\ \\mu\\text{s} \\)</span></div><div class="math chain"><span>\\(\\displaystyle K = 240{,}000{,}000\\ \\text{bytes} \\times \\frac{1\\ \\text{KiB}}{1024\\ \\text{bytes}} \\)</span><span>\\(\\displaystyle = 234{,}375\\ \\text{KiB} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{copy}} = 234{,}375\\ \\text{KiB} \\times \\frac{0.05\\ \\mu\\text{s}}{1\\ \\text{KiB}} \\)</span><span>\\(\\displaystyle = 11{,}718.75\\ \\mu\\text{s} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{file}} = 14{,}648.5\\ \\mu\\text{s} + 11{,}718.75\\ \\mu\\text{s} \\)</span><span>\\(\\displaystyle = 26{,}367.25\\ \\mu\\text{s} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{26.4}\\ \\textbf{ms} \\)</span></div></li><li><strong>Compare.</strong> Divide the two call counts and the two times.<div class="math chain"><span>\\(\\displaystyle \\frac{N_{\\text{tty}}}{N_{\\text{file}}} = \\frac{10{,}000{,}000\\ \\text{writes}}{58{,}594\\ \\text{writes}} \\)</span><span>\\(\\displaystyle \\approx 171 \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\frac{T_{\\text{tty}}}{T_{\\text{file}}} = \\frac{6{,}000{,}000\\ \\mu\\text{s}}{26{,}367.25\\ \\mu\\text{s}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{228} \\)</span></div></li><li><strong>What it shows.</strong> The time drops even more than the call count, because the per-call cost into a file in the page cache is lower than into a terminal, and the copy cost doesn't depend on how the bytes are split. Buffering in the C library, above the system call layer, is what makes this possible. A program that calls <code>fflush</code> after every line, or writes with raw <code>write</code>, gives it all back.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A C service is built with <code>gcc -static</code> on Ubuntu 24.04 and runs on RHEL 9 hosts. <code>getpwnam("root")</code> works, but <code>getpwnam("alice")</code> returns NULL, although <code>id alice</code> on the same host prints her account. Separately, a dynamically linked build of the same service fails in an Alpine container with "exec ./svc: no such file or directory", although <code>./svc</code> is plainly there. Explain both.</p><p>Given:</p><ul><li>Ubuntu 24.04 ships glibc 2.39, RHEL 9 ships glibc 2.34</li><li>The static link printed: "Using 'getpwnam' in statically linked applications requires at runtime the shared libraries from the glibc version used for linking"</li><li>RHEL 9's <code>/etc/nsswitch.conf</code> has <code>passwd: sss files systemd</code></li><li><code>root</code> is in <code>/etc/passwd</code>, and <code>alice</code> comes from LDAP through SSSD, whose NSS plugin is <code>libnss_sss.so.2</code></li><li>glibc's <code>files</code> module is built into libc, and other modules are shared libraries loaded with <code>dlopen</code></li><li>Alpine uses musl, whose loader is <code>/lib/ld-musl-x86_64.so.1</code>, and has no glibc files</li><li>Both builds target x86-64, and every machine is x86-64</li></ul>`,
        a: `<p><strong>The static build:</strong> <code>getpwnam</code> walks the sources listed in <code>nsswitch.conf</code>. <code>files</code> is compiled into glibc, so the static binary carries its own copy and finds <code>root</code> in <code>/etc/passwd</code>. <code>sss</code> is a plugin: the static binary has to <code>dlopen</code> <code>libnss_sss.so.2</code>, which was built against RHEL 9's shared glibc 2.34 and pulls in <code>libc.so.6</code>. A static glibc 2.39 process can't safely host a second, different glibc, which is exactly what the warning says. The module fails to load (or, in worse cases, misbehaves), the <code>sss</code> source is skipped, and <code>alice</code> isn't found. <code>id</code> is dynamically linked against the host's glibc, so it loads the plugin normally. Fixes: link dynamically and build on RHEL 9 or older, or build against musl and ask SSSD for users some other way (musl has no NSS plugins at all).</p><p><strong>The dynamic build:</strong> the kernel reads the binary's <code>PT_INTERP</code>, <code>/lib64/ld-linux-x86-64.so.2</code>, and that file doesn't exist on Alpine. <code>execve</code> returns <code>ENOENT</code>, and the shell reports it as if the program itself were missing. A compatibility package that adds that path helps only with symbols musl happens to provide, and the binary still needs <code>GLIBC_2.34</code> or newer versions that musl doesn't define. The real fix is a glibc base image (Debian, UBI, Wolfi) or a musl build.</p><p>Both failures come from treating "Linux x86-64" as a complete target. The C library, and the version of it on the host, is part of the target. The triple says so: <code>x86_64-linux-gnu</code> and <code>x86_64-linux-musl</code> are different platforms.</p>`
      },
      {
        q: `<p>A binary built on RHEL 9 needs <code>__libc_start_main@GLIBC_2.34</code>, while one built on RHEL 8 needs <code>__libc_start_main@GLIBC_2.2.5</code>, although both contain the same <code>_start</code> code in source form and both call <code>main</code> the same way. Why did glibc add a new version of that one function, and how does a RHEL 9 system still run the RHEL 8 binary?</p><p>Given:</p><ul><li>RHEL 8 ships glibc 2.28, RHEL 9 ships glibc 2.34</li><li>Before 2.34, <code>_start</code> passed <code>__libc_csu_init</code> and <code>__libc_csu_fini</code> (code linked into each program from <code>libc_nonshared.a</code>) as arguments to <code>__libc_start_main</code>, which called them to run the program's constructors and destructors</li><li>In 2.34, <code>_start</code> passes null for those two arguments, and libc runs the program's <code>.init_array</code> itself</li></ul>`,
        a: `<p>The contract between <code>_start</code> (linked into every program) and <code>__libc_start_main</code> (in libc) changed. Before 2.34, each program carried its own copy of the constructor-running code, and libc called back into it. In 2.34 that code moved into libc, which reads the program's <code>.init_array</code> directly, so new programs pass null where the callbacks used to be. Removing that program-side code also removed a small block of executable code in every binary that exploit techniques had used as gadgets.</p><p>An old binary still passes real function pointers and expects libc to call them, while a new binary passes null and expects libc to do the work itself. One function can't safely serve both if it can't tell which kind of caller it has, so glibc gave the new behavior a new version, <code>GLIBC_2.34</code>, made it the default for new links, and kept the old implementation as <code>__libc_start_main@GLIBC_2.2.5</code>. At startup, the loader binds each binary to the version it recorded: the RHEL 8 binary gets the old entry point and its callbacks run as before.</p><p>That is symbol versioning working as intended, and its cost is the one the page describes: anything linked against 2.34 or later now needs a 2.34 glibc even if it uses no new function, which is why RHEL 8 can't run binaries built on RHEL 9.</p>`
      }
    ]
  }
},

{
  id: "stk-distro",
  region: "stack",
  title: "Linux Distributions",
  sections: [
    { id: "kernel-user", label: "Kernel and Userspace" },
    { id: "ships", label: "What a Distribution Picks and Ships" },
    { id: "packages", label: "Package Managers" },
    { id: "levels", label: "x86-64 Microarchitecture Levels" },
    { id: "levels-perf", label: "Why the Baseline Matters for Performance" },
    { id: "portable", label: "Moving Binaries Between Distributions" },
    { id: "containers", label: "Containers Share the Host Kernel" }
  ],
  body: `
<p>Linux, strictly, is only the kernel. Everything a user runs, from the shell to the compiler, comes from separate projects, and a <strong>distribution</strong> is the organization and the product that turns them into one working system. Most of what makes a binary portable or not is decided here.</p>

<h3 id="sec-kernel-user">Kernel and Userspace</h3>
<ul>
<li><strong>The kernel</strong> runs in privileged mode, manages the hardware, and offers system calls. Its system call ABI is stable (see <a href="#/stk-abi/kernel">The Kernel's Two ABIs</a>), so a program rarely cares which kernel version it gets, within reason.</li>
<li><strong>Userspace</strong> is everything else: the loader, glibc, the shell, systemd, compilers, language runtimes, and applications. Here the versions matter, because programs link against each other's libraries.</li>
</ul>

<h3 id="sec-ships">What a Distribution Picks and Ships</h3>
<div class="tbl"><table>
<tr><th>Choice</th><th>Why it matters</th></tr>
<tr><td>ISA and baseline</td><td>Which CPUs the packages run on, and which instructions the compiler may use (see the levels below)</td></tr>
<tr><td>Kernel version and configuration</td><td>Hardware support, available system calls and features</td></tr>
<tr><td>glibc version</td><td>The floor for every binary built on the distribution</td></tr>
<tr><td>Default compiler and flags</td><td>Code quality, hardening (stack protector, <code>_FORTIFY_SOURCE</code>, PIE), and the C++ ABI</td></tr>
<tr><td>Thousands of packages</td><td>All built with that compiler, against that glibc, for that ISA and ABI, so every library a package needs is present in a compatible version</td></tr>
<tr><td>Release model</td><td>Fixed releases with long support (RHEL, Debian, Ubuntu LTS) freeze versions and backport fixes. Rolling releases (Arch, openSUSE Tumbleweed) update continuously.</td></tr>
</table></div>
<p>The glibc each release ships, for reference: RHEL 8 has 2.28, RHEL 9 has 2.34, Debian 12 has 2.36, Ubuntu 22.04 has 2.35, and Ubuntu 24.04 has 2.39.</p>

<h3 id="sec-packages">Package Managers</h3>
<p>A package is compiled files plus metadata: the version, the packages it depends on (often with minimum versions), and scripts to run on install. The package manager resolves dependencies, verifies signatures, installs files, and runs triggers such as ldconfig.</p>
<ul>
<li><strong>Debian and Ubuntu:</strong> <code>.deb</code> packages, <code>dpkg</code> underneath and <code>apt</code> on top.</li>
<li><strong>Fedora, RHEL, and their rebuilds:</strong> <code>.rpm</code> packages, <code>rpm</code> underneath and <code>dnf</code> on top.</li>
<li><strong>Arch:</strong> <code>pacman</code>.</li>
</ul>
<p>Dependencies on shared libraries are generated automatically from each binary's <code>DT_NEEDED</code> entries and symbol versions, so a package built against glibc 2.39 declares that it needs at least 2.39.</p>

<h3 id="sec-levels">x86-64 Microarchitecture Levels</h3>
<p>The original x86-64 ISA from 2003 guarantees only SSE2 for vector work. Later CPUs added many extensions, and a binary that uses one crashes with an illegal instruction on a CPU without it. In 2020, the psABI maintainers defined four named levels so compilers and distributions could target a set of extensions at once:</p>
<div class="tbl"><table>
<tr><th>Level</th><th>Adds</th><th>First CPUs with all of it</th></tr>
<tr><td>x86-64 (baseline, "v1")</td><td>CMOV, CMPXCHG8B, SSE, SSE2</td><td>Every 64-bit x86 CPU</td></tr>
<tr><td>x86-64-v2</td><td>CMPXCHG16B, LAHF/SAHF, POPCNT, SSE3, SSSE3, SSE4.1, SSE4.2</td><td>Intel Nehalem (2008), AMD Bulldozer (2011)</td></tr>
<tr><td>x86-64-v3</td><td>AVX, AVX2, BMI1, BMI2, F16C, FMA, LZCNT, MOVBE</td><td>Intel Haswell (2013), AMD Excavator (2015) and Zen</td></tr>
<tr><td>x86-64-v4</td><td>AVX-512 F, BW, CD, DQ, and VL</td><td>Intel Skylake-SP (2017), AMD Zen 4 (2022)</td></tr>
</table></div>
<p>GCC and Clang accept <code>-march=x86-64-v3</code>. Distributions have been raising their baseline: RHEL 9 requires x86-64-v2, and RHEL 10 requires x86-64-v3. Raising it drops old CPUs, and also virtual machines whose virtual CPU model hides newer features (QEMU's default model reports less than v2).</p>

<h3 id="sec-levels-perf">Why the Baseline Matters for Performance</h3>
<ul>
<li><strong>Auto-vectorization:</strong> at the baseline, the compiler can use only 128-bit SSE2 vectors. At v3 it can use 256-bit AVX2 and fused multiply-add, which halves the instruction count of vectorized loops and removes a rounding step from each multiply-add.</li>
<li><strong>Scalar instructions:</strong> v2 adds <code>popcnt</code>, so a population count is one instruction instead of a dozen bit tricks. v3 adds BMI1 and BMI2 (<code>andn</code>, <code>shlx</code>, <code>pdep</code>, <code>tzcnt</code>) and <code>movbe</code>, used heavily in compression, hashing, and parsing.</li>
<li><strong>Code that already dispatches</strong> gains little. glibc's string functions, many math libraries, and codecs check the CPU at run time and pick the best version themselves (IFUNC, or a hand-written check). The baseline matters most for the bulk of ordinary compiled code that doesn't.</li>
<li><strong>A middle path:</strong> since glibc 2.33, the loader searches <code>glibc-hwcaps/x86-64-v3</code> (and v2 and v4) subdirectories of the library path first on CPUs that support them, so a distribution can ship an optimized build of a hot library next to the baseline one.</li>
</ul>
<p>Gains from rebuilding a whole distribution at v3 are usually a few percent on average, with much larger gains in specific vectorizable or bit-manipulation-heavy code.</p>

<h3 id="sec-portable">Moving Binaries Between Distributions</h3>
<p>The same x86-64 binary runs on a different distribution when everything it needs from userspace is there in a new enough version:</p>
<ul>
<li><strong>The glibc floor:</strong> the target's glibc must be at least the newest symbol version the binary needs (see <a href="#/stk-glibc/versioning">Symbol Versioning</a>). Build on the oldest glibc you support.</li>
<li><strong>Every other shared library</strong> must exist with the same soname: a binary needing <code>libssl.so.3</code> won't start where only <code>libssl.so.1.1</code> is installed.</li>
<li><strong>The microarchitecture level:</strong> a binary built with <code>-march=x86-64-v3</code> faults on a v2 CPU.</li>
</ul>
<p>Python's <strong>manylinux</strong> wheels formalize this. A wheel tagged <code>manylinux_2_28_x86_64</code> is built in a container with glibc 2.28, may link only against a short list of libraries every distribution has (libc, libm, libpthread, libstdc++, and a few others), and bundles everything else, renamed so it can't clash. The tag tells pip which systems can install it: any with glibc 2.28 or later.</p>

<h3 id="sec-containers">Containers Share the Host Kernel</h3>
<p>A container image carries a complete userspace (its own glibc, libraries, and loader) but no kernel. Its processes make system calls straight into the host's kernel. That's why a Debian 12 image runs on a RHEL 9 host: the stable system call ABI covers the boundary. The limits:</p>
<ul>
<li>A container gets the host kernel's features. A program that needs a system call newer than the host kernel gets <code>ENOSYS</code>.</li>
<li>Container runtimes filter system calls with seccomp. Older filters returned <code>EPERM</code> for system calls they didn't recognize, which broke newer glibc versions that try a new call (such as <code>clone3</code> or <code>faccessat2</code>) and fall back only on <code>ENOSYS</code>.</li>
<li>The image and host must share an ISA, unless the host runs the container's binaries under emulation (QEMU user mode through <code>binfmt_misc</code>).</li>
</ul>
`,
  practice: {
    guided: [
      {
        q: `<p>A single-precision dot product is compiled once for the x86-64 baseline and once with <code>-march=x86-64-v3</code>. What is the lower bound on cycles for each, and why is the speedup smaller than the drop in arithmetic instructions?</p><p>Given:</p><ul><li>The loop computes <code>s += a[i] * b[i]</code> for 4096 elements of type <code>float</code> (4 bytes), with both arrays in the L1 data cache</li><li>Baseline build: 128-bit SSE2 vectors, and each vector step does 2 vector loads (one from each array), 1 <code>mulps</code>, and 1 <code>addps</code></li><li>v3 build: 256-bit AVX2 vectors, and each vector step does 2 vector loads and 1 <code>vfmadd231ps</code></li><li>Both builds use enough independent accumulators to hide all latency</li><li>The core (modeled on AMD Zen 4) issues per cycle:<ul><li>2 vector loads, of either width</li><li>2 multiplies or FMAs, on separate pipes from the adds</li><li>2 adds</li></ul></li><li>Ignore loop overhead and the final reduction of the accumulators</li></ul>`,
        a: `<ol class="steps"><li><strong>Vector steps.</strong> Each step handles one register's worth of floats, so first find how many floats fit in each register width, then divide the array by it.<div class="math chain"><span>\\(\\displaystyle w_{\\text{v1}} = \\frac{128\\ \\text{bits}}{1\\ \\text{step}} \\times \\frac{1\\ \\text{float}}{32\\ \\text{bits}} \\)</span><span>\\(\\displaystyle = \\frac{4\\ \\text{floats}}{1\\ \\text{step}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle w_{\\text{v3}} = \\frac{256\\ \\text{bits}}{1\\ \\text{step}} \\times \\frac{1\\ \\text{float}}{32\\ \\text{bits}} \\)</span><span>\\(\\displaystyle = \\frac{8\\ \\text{floats}}{1\\ \\text{step}} \\)</span></div><div class="math chain"><span>\\(\\displaystyle V_{\\text{v1}} = 4096\\ \\text{floats} \\times \\frac{1\\ \\text{step}}{4\\ \\text{floats}} \\)</span><span>\\(\\displaystyle = 1024\\ \\text{steps} \\)</span></div><div class="math chain"><span>\\(\\displaystyle V_{\\text{v3}} = 4096\\ \\text{floats} \\times \\frac{1\\ \\text{step}}{8\\ \\text{floats}} \\)</span><span>\\(\\displaystyle = 512\\ \\text{steps} \\)</span></div></li><li><strong>Baseline bound.</strong> Each resource gives a lower bound, and the largest one sets the time. Loads need 2 per step on 2 ports, the multiplies 1 per step on 2 pipes, and the adds 1 per step on 2 pipes.<div class="math chain"><span>\\(\\displaystyle T_{\\text{load}} = 1024\\ \\text{steps} \\times \\frac{2\\ \\text{loads}}{1\\ \\text{step}} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = 1024\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{mul}} = 1024\\ \\text{steps} \\times \\frac{1\\ \\text{mul}}{1\\ \\text{step}} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{muls}} \\)</span><span>\\(\\displaystyle = 512\\ \\text{cycles} \\)</span></div>The adds have the same count on their own 2 pipes, so T<sub>add</sub> is also 512 cycles. The loads bind: <strong>1024 cycles</strong>.</li><li><strong>v3 bound.</strong> Same resources, half the steps, and no separate add.<div class="math chain"><span>\\(\\displaystyle T_{\\text{load}} = 512\\ \\text{steps} \\times \\frac{2\\ \\text{loads}}{1\\ \\text{step}} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{loads}} \\)</span><span>\\(\\displaystyle = 512\\ \\text{cycles} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{fma}} = 512\\ \\text{steps} \\times \\frac{1\\ \\text{FMA}}{1\\ \\text{step}} \\times \\frac{1\\ \\text{cycle}}{2\\ \\text{FMAs}} \\)</span><span>\\(\\displaystyle = 256\\ \\text{cycles} \\)</span></div>The loads bind again: <strong>512 cycles</strong>.</li><li><strong>Compare.</strong> Arithmetic instructions fall from 2 per step over 1024 steps to 1 per step over 512 steps.<div class="math chain"><span>\\(\\displaystyle A_{\\text{v1}} = 1024\\ \\text{steps} \\times \\frac{2\\ \\text{ops}}{1\\ \\text{step}} \\)</span><span>\\(\\displaystyle = 2048\\ \\text{ops} \\)</span></div><div class="math chain"><span>\\(\\displaystyle A_{\\text{v3}} = 512\\ \\text{steps} \\times \\frac{1\\ \\text{op}}{1\\ \\text{step}} \\)</span><span>\\(\\displaystyle = 512\\ \\text{ops} \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\frac{A_{\\text{v1}}}{A_{\\text{v3}}} = \\frac{2048\\ \\text{ops}}{512\\ \\text{ops}} \\)</span><span>\\(\\displaystyle = 4 \\)</span></div><div class="math chain"><span>\\(\\displaystyle \\text{speedup} = \\frac{1024\\ \\text{cycles}}{512\\ \\text{cycles}} \\)</span><span>\\(\\displaystyle = \\mathbf{2} \\)</span></div>The arithmetic count drops 4 times, but the loop is bound by loads, and wider vectors only halve those. A dot product does one multiply-add per two loaded values, so it can't keep the FMA pipes busy. That is typical: the level raises the ceiling, and the loop's own balance of loads and arithmetic decides how much of it is reached.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Your company plans to rebuild its internal Linux images at x86-64-v3, following RHEL 10. Which machines in this fleet can no longer boot or run the images, what else could break, and how would you get the performance without dropping them?</p><p>Given:</p><ul><li>Fleet:<ul><li>Build and CI servers: AMD EPYC 7003 (Zen 3)</li><li>Old storage nodes: Intel Xeon E5-2600 v2 (Ivy Bridge)</li><li>Edge appliances: Intel Atom C3000 (Goldmont)</li><li>Analytics servers: Intel Xeon Gold 6300 (Ice Lake-SP)</li><li>Developer VMs on QEMU/KVM with the default <code>qemu64</code> CPU model</li></ul></li><li>Ivy Bridge supports AVX but not AVX2, FMA, or BMI2</li><li>Goldmont supports SSE4.2 but no AVX</li><li>The <code>qemu64</code> model doesn't report SSSE3, SSE4.1, SSE4.2, or POPCNT</li></ul>`,
        a: `<p><strong>Which machines fail:</strong></p><ul><li><strong>Ivy Bridge</strong> storage nodes: v2 but not v3 (AVX without AVX2, FMA, or BMI2).</li><li><strong>Goldmont</strong> Atoms: v2 only, no AVX at all.</li><li><strong>Developer VMs</strong> with <code>qemu64</code>: not even v2. The host CPU is fine, but the guest sees only what the virtual CPU model reports. Switching the VMs to <code>-cpu host</code> or a named v3-capable model (such as <code>Haswell</code> or <code>EPYC</code>) fixes them.</li><li>Zen 3 and Ice Lake-SP support v3 (Ice Lake-SP also supports v4).</li></ul><p><strong>How it breaks:</strong> not cleanly. The kernel and loader may start, and the first AVX2 or BMI2 instruction then raises <code>#UD</code>, which the program sees as SIGILL, possibly deep inside a library and only on some code paths. glibc 2.33 and later can check the level at startup when a binary is marked with the x86 ISA-level property note, but only if the toolchain and distribution enable that. Testing on the oldest hardware is the only reliable check.</p><p><strong>Getting the speed without dropping them:</strong></p><ul><li>Keep the baseline at v2 and ship v3 builds of the hot libraries in <code>glibc-hwcaps/x86-64-v3/</code>. The loader picks them automatically on capable CPUs.</li><li>Use function multiversioning (<code>__attribute__((target_clones("avx2","default")))</code>) or IFUNC in the few hot loops, so one binary carries both versions.</li><li>Build v3 images only for the analytics and CI pools, where profiles show the hot code is vectorizable or bit-manipulation heavy, and measure the gain before committing: across whole distributions it is usually a few percent.</li></ul>`
      },
      {
        q: `<p>A team runs an Ubuntu 24.04 container image on RHEL 8 hosts. Most programs work, but a few fail at startup with "Operation not permitted" from <code>clone3</code> or <code>faccessat2</code>. Why can a newer userspace run on an older kernel at all, and why does it fail in exactly this way?</p><p>Given:</p><ul><li>Host: RHEL 8, kernel 4.18 (with RHEL backports), and an older container runtime</li><li>Image: Ubuntu 24.04, glibc 2.39</li><li><code>clone3</code> was added in Linux 5.3 and <code>faccessat2</code> in Linux 5.8</li><li>glibc 2.39 tries <code>clone3</code> (and <code>faccessat2</code> where needed) first, and falls back to <code>clone</code> (or <code>faccessat</code>) only when the call returns <code>ENOSYS</code></li><li>The runtime's default seccomp profile allows a fixed list of system calls and returns <code>EPERM</code> for anything else</li></ul>`,
        a: `<p>The container brings its whole userspace (glibc 2.39, its loader, and its libraries) and shares only the kernel, whose interface is the system call ABI. That ABI is stable, and glibc is written to run on kernels much older than itself: for each newer system call it tries the call and falls back to the older one when the kernel answers <code>ENOSYS</code>, "no such system call". On a bare 4.18 kernel that works: <code>clone3</code> returns <code>ENOSYS</code> and glibc uses <code>clone</code>.</p><p>The failure comes from the layer in between. The runtime's seccomp filter sees system calls before the kernel does, and an older profile doesn't list <code>clone3</code> or <code>faccessat2</code>, so it answers <code>EPERM</code>. glibc reads <code>EPERM</code> as a real permission error, not a missing call, so it doesn't fall back, and thread creation or the access check fails.</p><p>Fixes, best first:</p><ul><li>Update the container runtime and its seccomp profile. Current profiles return <code>ENOSYS</code> for unknown system calls exactly so this fallback works.</li><li>Use a custom profile that returns <code>ENOSYS</code> for those calls.</li><li>Use an image whose glibc doesn't need the newer calls.</li></ul><p>Running without seccomp hides the problem by removing a security layer, so it isn't a fix.</p>`
      }
    ]
  }
}
]);
