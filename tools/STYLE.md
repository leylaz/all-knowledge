# Writing Style for the C and C++ Pages

Every agent and every edit to the "C and C++" tab follows these rules. Read them in full before writing. They add to the content rules in `CLAUDE.md` (title case, numbering, no semicolon lists, practice format), which still apply.

## The problem to fix

Many pages are bullet points that state facts without reasons. Example from `cpp-objects`, section "Member Functions Take a Hidden Pointer":

> A `const` member function receives `const Counter* this`. A `static` member function receives no `this` at all.

That says what happens and not why. Write it like this instead:

> Every non-static member function is compiled as an ordinary function with one extra first parameter: the address of the object it was called on. That address arrives in `rdi` like any other pointer argument, and it is how `c.inc()` knows which `Counter` to increment, since the compiler turns the call into `Counter::inc(&c)`. A `const` member function promises not to modify that object, so the compiler gives the hidden parameter the type `const Counter*`, and any write through it fails to compile. A `static` member function belongs to the class rather than to any one object. You can call it as `Counter::count()` with no object anywhere, so there is no address to pass, and the compiler doesn't add the parameter. The same fact explains its restriction: it can't read non-static members, because a member's address is computed as an offset from `this`, and there is no `this`. In the assembly it looks exactly like a free function in a namespace.

## Rules

1. **Paragraphs by default.** Each section opens with the motivation: what problem the feature solves, or what would go wrong without it. Then the mechanism (layout, generated code, runtime calls), then the consequence (cost, rules that follow from it, traps), then how to check it yourself (`sizeof`, `g++ -O2 -S`, Compiler Explorer, reading libstdc++ headers).
2. **Every rule is derived, not stated.** "Mark move constructors `noexcept`" comes with the reason (vector's strong exception guarantee during reallocation), and the reason follows from a mechanism already explained on the page or linked.
3. **Bullets only for content that is truly a list**: steps in order, an enumeration of options, a checklist. Each bullet is a full sentence that includes its "because". No bullet lists that only summarize.
4. **Tables need clear column headings.** A reader must never misread what a cell means. Put units in the heading or in every cell.
5. **Real code and real assembly**: GCC 15, x86-64, `-O2`, Itanium C++ ABI, libstdc++ 15, glibc 2.43 (the versions installed in WSL Ubuntu). Paste what the compiler actually produced, trimmed to the lines that matter. Short enough to read.
6. **Practice answers are reasoned too**: explain why, in steps, rather than giving bare facts.

The reader is a senior engineer with strong C and microarchitecture background. Don't explain C basics. Do explain every C++ mechanism down to memory layout and assembly.

## Practice problems

- Every page ends with `practice: { guided: [...], interview: [...] }`, written as Hudson River Trading style C++ interview questions (layout, cost, what the compiler generates, what goes wrong, design under latency constraints).
- Use realistic numbers from real systems (real cache sizes and latencies on named CPUs, real allocation sizes, real message rates), never the numbers in the page's own text.
- Every given value, assumption and limit goes in the question, under `<p>Given:</p>` and a `<ul>`. The answer introduces no new numbers: each number is given or computed in a visible step.
- State every assumption the answer relies on in the question. If one is left open on purpose, the answer says "assume ..." explicitly.
- Carry the original given numbers in each formula until the final answer. No rounded or pre-simplified intermediates. Round only the final answer, and bold it.
- Every number has a unit, including each term of a formula.
- Calculation answers use `<ol class="steps">` and `<div class="math chain">` as described in `CLAUDE.md`. Conceptual answers stay prose.
- After writing each problem, solve it again from the question alone and check it matches.
- If you edit an existing question, don't reword its first 160 characters unless the content is wrong (that is its saved-answer key). Add new givens in a `<p class="given">` at the end.

## Mechanics

- HTML conventions: `<h3 id="sec-...">`, `.tbl` tables, `<pre><code>` with `<span class="cm">` comments, `p.refs` references, internal links like `#/cpp-objects/moves`.
- Escape `<`, `>` and `&` inside code as `&lt;`, `&gt;`, `&amp;`.
- Bodies are template literals: a backslash or backtick must be escaped, and `${` must not appear. Write files with backslashes using the Write or Edit tool, not a shell heredoc (heredocs here eat backslashes).
- Keep existing section ids stable (flags and links key on them). Add new ids freely.
- Cross-link related pages. Link `#/osmem-...` pages for `mmap` and demand paging rather than repeating them.
- End each page body with a `<p class="refs">References: ...</p>` line naming sources, including the GCC, libstdc++ and glibc versions used for checks. Separate references with ` · `, never semicolons.

## Verification (required)

1. Compile every C++ snippet with `g++ -std=c++20 -O2 -Wall -Wextra` in WSL (and `-fsanitize=address,undefined` where it is a runnable program). A snippet that is meant not to compile says so in the text.
2. Check every layout claim (`sizeof`, `alignof`, `offsetof`, vptr position, SSO capacity) with `static_assert` or a printed check.
3. Check every assembly claim with `g++ -O2 -S` or `objdump -d`.
4. Check container internals against `/usr/include/c++/15/bits/*.h`, not memory.
5. Check malloc claims with small C programs on the installed glibc (`malloc_usable_size`, chunk address differences, `mallopt`, `strace`).
6. Run commands in WSL as a script: write a `.sh` file (LF line endings) to your scratch directory and run `wsl.exe -d Ubuntu --exec bash /mnt/c/.../script.sh` from PowerShell. `wsl -- bash -c '...'` mangles `$` and quotes. Use your own directory under `/tmp` inside WSL so agents don't collide.
7. `node tools/check.js` must report no errors for your files. Ignore "stale cache stamp" errors, since only the lead runs `node tools/stamp.js`.
