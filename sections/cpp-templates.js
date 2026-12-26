/* Page of the region C++ Dispatch, Runtime and Cost (cppr), registered with addPages().
   Templates, Lambdas and Type Erasure: templates, CRTP, lambdas, std::function, std::variant.
   Sizes, layouts and assembly are for GCC 15 and libstdc++ on x86-64 Linux
   (Itanium C++ ABI) unless the page says otherwise. Writing rules: tools/STYLE.md. */

addPages("cppr", [
{
  id: "cpp-templates",
  region: "cppr",
  title: "Templates, Lambdas and Type Erasure",
  sections: [
    { id: "templates", label: "Templates: One Copy per Type" },
    { id: "crtp", label: "CRTP: Static Polymorphism" },
    { id: "lambdas", label: "Lambdas Are Structs" },
    { id: "function", label: "std::function: Type Erasure" },
    { id: "variant", label: "std::variant: A Tagged Union" }
  ],
  body: `
<p>A virtual call picks its code at run time (<a href="#/cpp-dispatch">Virtual Functions and Vtables</a>). A template picks it at compile time, by stamping out a separate copy for each type, so every call is direct and can be inlined. This page covers what that costs in code size, and then the tools built from the two mechanisms: a lambda is a struct a template can be instantiated for, <code>std::function</code> hides a type behind a function pointer, and <code>std::variant</code> replaces the pointer with a tag. All assembly is GCC 15.2 at <code>-O2</code> on x86-64 (Intel syntax, trimmed).</p>

<h3 id="sec-templates">Templates: One Copy per Type</h3>
<p>A template is a recipe, not code. Nothing is compiled until something uses it with concrete arguments. Then the compiler <em>instantiates</em> it: it substitutes the types and compiles the result like hand-written code, with every type and constant known, so it inlines and optimizes fully. That's the reason templates beat virtual dispatch on speed, and also the source of their costs.</p>
<pre><code>template &lt;typename T&gt;
T max_of(const T* v, std::size_t n) {
    T m = v[0];
    for (std::size_t i = 1; i &lt; n; ++i) m = v[i] &gt; m ? v[i] : m;
    return m;
}
max_of&lt;uint32_t&gt;(ages, 16);    <span class="cm">// instantiates one function</span>
max_of&lt;uint64_t&gt;(tags, 16);    <span class="cm">// and a second, separate one</span></code></pre>
<p><strong>Instantiation happens per translation unit.</strong> To instantiate <code>max_of&lt;uint32_t&gt;</code> the compiler needs the body, which is why templates live in headers. So every .cpp file that uses <code>max_of&lt;uint32_t&gt;</code> compiles its own copy. Linking several copies of a normal function would fail with "multiple definition", so GCC marks each instantiation as a <em>weak</em> symbol and puts it in its own <em>COMDAT group</em>, a section the linker keeps once per name and discards for every other object file:</p>
<pre><code>$ g++ -O2 -S a.cpp        <span class="cm"># the section directive for the instantiation</span>
    .section .text._Z6max_ofIjET_PKS0_m,"axG",@progbits,_Z6max_ofIjET_PKS0_m,comdat
    .weak    _Z6max_ofIjET_PKS0_m

$ nm -C a.o b.o            <span class="cm"># both files compiled max_of&lt;unsigned int&gt;</span>
a.o:  W unsigned int max_of&lt;unsigned int&gt;(unsigned int const*, unsigned long)
b.o:  W unsigned int max_of&lt;unsigned int&gt;(unsigned int const*, unsigned long)
b.o:  W unsigned long max_of&lt;unsigned long&gt;(unsigned long const*, unsigned long)

$ nm -C ab | grep max_of   <span class="cm"># linked: one copy of each</span>
0000000000001260 W unsigned int max_of&lt;unsigned int&gt;(unsigned int const*, unsigned long)
00000000000012c0 W unsigned long max_of&lt;unsigned long&gt;(unsigned long const*, unsigned long)</code></pre>
<p>In that test, function pointers to <code>max_of&lt;uint32_t&gt;</code> taken in <code>a.cpp</code> and <code>b.cpp</code> compared equal at run time, because only one copy survived. The linker keeps whichever copy it sees first and never compares them. If two files compiled different bodies (different <code>-D</code> flags, different header versions), it silently keeps one. That breaks the <em>One Definition Rule</em>, and nothing reports it. Inline functions work the same way, which is what <code>inline</code> means to the linker: "this definition may appear in several object files, keep one."</p>
<p><strong>One copy per type is real code.</strong> <code>vector&lt;int&gt;</code> and <code>vector&lt;long&gt;</code> share no machine code, even when the instructions come out identical. A test program with <code>std::map&lt;uint64_t, string&gt;</code>, <code>std::map&lt;uint32_t, string&gt;</code> and <code>std::map&lt;string, uint64_t&gt;</code> contains three copies of the tree's <code>_M_erase</code>, each 0x2ee = 750 B, plus three copies of the insert path. To find what bloats a binary, sort its symbols by size:</p>
<pre><code>$ nm -C --size-sort -S bloat | tail -3    <span class="cm"># size is the second column, names trimmed</span>
0000000000001a50 00000000000002ee t std::_Rb_tree&lt;std::string, ...&gt;::_M_erase(...)
0000000000001da0 00000000000002ee t std::_Rb_tree&lt;unsigned int, ...&gt;::_M_erase(...)
00000000000020f0 00000000000002ee t std::_Rb_tree&lt;unsigned long, ...&gt;::_M_erase(...)</code></pre>
<p>Bloat costs instruction cache and iTLB space, and compile time grows with every instantiation in every file. The fixes, from cheapest:</p>
<ul>
<li><strong><code>extern template</code></strong> in the header, plus one <em>explicit instantiation</em> in one .cpp file, stops every other file from compiling its own copy, which saves compile time. With <code>extern template uint32_t max_of&lt;uint32_t&gt;(const uint32_t*, std::size_t);</code>, <code>nm</code> shows the symbol as <code>U</code> (undefined, to be found at link time), and the link fails with "undefined reference" until a file says <code>template uint32_t max_of&lt;uint32_t&gt;(const uint32_t*, std::size_t);</code>. The cost is inlining. For a function template that isn't <code>inline</code>, the declaration stops the compiler from instantiating the body in this file at all, so every call becomes a real call (<code>jmp _Z6max_ofIjET_PKS0_m@PLT</code> at <code>-O2</code>). Templates marked <code>inline</code>, and member functions defined inside a class template, are still instantiated for inlining, so keep small hot templates <code>inline</code> or out of the <code>extern template</code> list.</li>
<li><strong>Hoisting</strong> the code that doesn't depend on <code>T</code> into a non-template base or helper, so it's compiled once. libstdc++'s red-black tree does this: rebalancing lives in the non-template <code>_Rb_tree_insert_and_rebalance</code> in the shared library.</li>
<li><strong>Type erasure</strong> for the cold parts (a virtual interface, a function pointer), so only the hot inner loop is a template.</li>
</ul>
<p>Only what's used is instantiated: a member function of a class template that nobody calls is never compiled, so an error in its body stays hidden until something calls it.</p>

<h3 id="sec-crtp">CRTP: Static Polymorphism</h3>
<p>Sometimes you want the structure of a base class with virtual hooks, but every call site knows the concrete type, so paying for run-time dispatch is waste. The <em>curiously recurring template pattern</em> passes the derived class to its base as a template argument. The base then calls the derived implementation through a <code>static_cast</code>, which the compiler resolves at compile time: there is no vptr, no table and no indirect call.</p>
<pre><code><span class="cm">// Dynamic: one function works for any Pred, chosen at run time</span>
struct Pred { virtual ~Pred() {} virtual bool predict(uint64_t pc) = 0; };
struct Bimodal : Pred {
    uint8_t ctr[4096];
    bool predict(uint64_t pc) override { return ctr[pc % 4096] &gt;= 2; }
};
int count_taken_v(Pred&amp; p, const uint64_t* pcs, int n) {
    int t = 0;
    for (int i = 0; i &lt; n; ++i) t += p.predict(pcs[i]);
    return t;
}

<span class="cm">// Static: the base knows the derived type at compile time</span>
template &lt;typename D&gt; struct PredBase {
    bool predict(uint64_t pc) { return static_cast&lt;D*&gt;(this)-&gt;predict_impl(pc); }
};
struct BimodalS : PredBase&lt;BimodalS&gt; {
    uint8_t ctr[4096];
    bool predict_impl(uint64_t pc) { return ctr[pc % 4096] &gt;= 2; }
};
template &lt;typename D&gt;
int count_taken_s(PredBase&lt;D&gt;&amp; p, const uint64_t* pcs, int n) { <span class="cm">/* same loop */</span> }</code></pre>
<p>The two loops, side by side. GCC saw that <code>Bimodal</code> is the only override in the file, so it speculated on the virtual version, which leaves a vptr load, a slot load and a compare in every iteration. The CRTP version is just the work:</p>
<div class="tbl"><table>
<thead><tr><th>Virtual loop (speculatively devirtualized)</th><th>CRTP loop</th></tr></thead>
<tbody><tr><td><pre><code>.L7:
  mov  rax, QWORD PTR 0[rbp]   <span class="cm">// vptr</span>
  mov  rsi, QWORD PTR [rbx]    <span class="cm">// pcs[i]</span>
  mov  rax, QWORD PTR 16[rax]  <span class="cm">// slot</span>
  cmp  rax, r13                <span class="cm">// == Bimodal::predict?</span>
  je   .L11
  mov  rdi, rbp
  add  rbx, 8
  call rax                     <span class="cm">// other class</span>
  ...
.L11:
  and  esi, 4095
  cmp  BYTE PTR 8[rbp+rsi], 1  <span class="cm">// ctr at +8, after the vptr</span>
  seta al
  add  rbx, 8
  movzx eax, al
  add  r12d, eax
  cmp  r14, rbx
  je   .L3</code></pre></td><td><pre><code>.L14:
  mov  rax, QWORD PTR [rsi]    <span class="cm">// pcs[i]</span>
  and  eax, 4095
  cmp  BYTE PTR [rdi+rax], 1   <span class="cm">// ctr at +0, no vptr</span>
  seta al
  add  rsi, 8
  movzx eax, al
  add  edx, eax
  cmp  rsi, rcx
  jne  .L14</code></pre></td></tr></tbody>
</table></div>
<p>The CRTP object is also 8 B smaller, with no vptr. The price is that <code>PredBase&lt;BimodalS&gt;</code> and <code>PredBase&lt;GShare&gt;</code> are unrelated types, so you can't put both in one container or choose between them from a config file at run time without a template parameter all the way up, or a <code>std::variant</code> (<a href="#/cpp-templates/variant">below</a>). C++23's "deducing this" (<code>template &lt;class Self&gt; bool predict(this Self&amp; self, uint64_t pc)</code>) gives the same code with less ceremony.</p>

<h3 id="sec-lambdas">Lambdas Are Structs</h3>
<p>C callbacks pass a function pointer plus a <code>void*</code> context, and the callee can't inline either. A lambda bundles the code and the context into one object whose type the compiler knows. The compiler turns each lambda expression into an unnamed struct: each capture becomes a member, and the body becomes <code>operator()</code>.</p>
<pre><code>uint64_t limit = 400;
Stats stats;
auto late = [limit, &amp;stats](const Req&amp; r) { stats.n++; return r.lat &gt; limit; };

<span class="cm">// What the compiler generates, roughly</span>
struct __lambda_7 {
    uint64_t limit;                     <span class="cm">// captured by value: a copy</span>
    Stats&amp;   stats;                     <span class="cm">// captured by reference: stored as a pointer</span>
    bool operator()(const Req&amp; r) const { stats.n++; return r.lat &gt; limit; }
};
auto late = __lambda_7{limit, stats};
static_assert(sizeof(late) == 16);      <span class="cm">// 8 B copy + 8 B pointer</span></code></pre>
<p>Several rules fall out of the struct:</p>
<ul>
<li><code>operator()</code> is <code>const</code> by default, so the body can't modify a by-value capture. <code>mutable</code> removes the <code>const</code>. Writing <code>stats.n++</code> works anyway, because the member is a reference and the <code>const</code> applies to the reference, not to the <code>Stats</code> it refers to.</li>
<li>A lambda that captures nothing is an empty struct, and <code>sizeof</code> is 1 B, as for any empty class. Since its <code>operator()</code> doesn't use <code>this</code>, the compiler also gives it a conversion to a plain function pointer, which is how you hand one to a C API such as <code>qsort</code> or <code>pthread_create</code>.</li>
<li>Inside a member function, <code>[=]</code> and <code>[&amp;]</code> both capture <code>this</code> as a pointer member, not a copy of the object. A lambda stored as a callback that outlives its object dangles either way. <code>[*this]</code> (C++17) copies the object. C++20 deprecates the implicit <code>this</code> capture through <code>[=]</code> (GCC warns), because it looks like a copy and isn't. Write <code>[=, this]</code> to say you mean the pointer.</li>
<li>Every lambda expression has its own type, even two with identical text. Passing one to a template therefore creates an instantiation for that exact type.</li>
</ul>
<p>That last rule is why <code>std::sort</code> with a lambda beats <code>qsort</code>. <code>std::sort</code> is a template, and its instantiation for the lambda's type calls <code>operator()</code> on a known type, so the comparison inlines into the sorting loop. <code>qsort</code> is compiled once inside glibc and receives the comparator as a function pointer, so it makes an indirect call for every comparison, about n log<sub>2</sub> n calls. In the assembly for the two versions, the only calls in <code>std::sort</code>'s code are to its own recursive helper <code>__introsort_loop&lt;..., sort_cpp(...)::{lambda...}&gt;</code> and to <code>memmove</code>, while the C version is:</p>
<pre><code>void sort_c(Order* o, std::size_t n) { std::qsort(o, n, sizeof(Order), cmp); }
    lea  rcx, _ZL3cmpPKvS0_[rip]       <span class="cm">// address of cmp, called back for each comparison</span>
    mov  edx, 16
    jmp  qsort@PLT</code></pre>

<h3 id="sec-function">std::function: Type Erasure</h3>
<p>Every lambda has a different type, so you can't store two of them in one <code>vector</code>, or keep one as a class member without making the whole class a template. <code>std::function&lt;R(Args...)&gt;</code> has one fixed type that can hold any callable with a matching signature. That's <em>type erasure</em>: the concrete type disappears from the interface, and the object keeps function pointers that know how to call, copy and destroy it. In libstdc++ (<code>bits/std_function.h</code>) the object is 32 B:</p>
<pre><code><span class="cm">// libstdc++ 15, trimmed</span>
union _Nocopy_types { void* _M_object; const void* _M_const_object;
                      void (*_M_function_pointer)(); void (_Undefined_class::*_M_member_pointer)(); };
union _Any_data { _Nocopy_types _M_unused; char _M_pod_data[sizeof(_Nocopy_types)]; };  <span class="cm">// 16 B</span>

class _Function_base {
    static const size_t _M_max_size  = sizeof(_Nocopy_types);      <span class="cm">// 16 B: a member pointer is 2 words</span>
    static const size_t _M_max_align = __alignof__(_Nocopy_types); <span class="cm">// 8 B</span>
    _Any_data     _M_functor;        <span class="cm">// offset 0:  the callable itself, or a pointer to it on the heap</span>
    _Manager_type _M_manager;        <span class="cm">// offset 16: clone, destroy, get type_info, get pointer</span>
};
class function&lt;R(Args...)&gt; : _Function_base {
    _Invoker_type _M_invoker;        <span class="cm">// offset 24: calls the callable</span>
};</code></pre>
<p>The callable is stored inside <code>_M_functor</code> only when <code>__stored_locally</code> is true:</p>
<pre><code>static const bool __stored_locally =
    (__is_location_invariant&lt;_Functor&gt;::value        <span class="cm">// is_trivially_copyable</span>
     &amp;&amp; sizeof(_Functor) &lt;= _M_max_size              <span class="cm">// at most 16 B</span>
     &amp;&amp; __alignof__(_Functor) &lt;= _M_max_align        <span class="cm">// alignment at most 8 B</span>
     &amp;&amp; (_M_max_align % __alignof__(_Functor) == 0));</code></pre>
<p>So a lambda that captures two pointers or two integers fits, and one that captures three, or a <code>std::string</code> (not trivially copyable), is allocated on the heap with <code>new</code>. The trivially-copyable requirement exists because libstdc++ moves and swaps a <code>std::function</code> by copying the 16 B of <code>_M_functor</code> as raw bytes. That's only safe for objects whose bytes can be copied without running any code. Counting calls to <code>operator new</code> confirms it:</p>
<pre><code>uint64_t a = 1, b = 2, c = 3;
std::string s = "SPY";                                                                   <span class="cm">// short: in the SSO buffer</span>
std::function&lt;bool(const Req&amp;)&gt; f1 = [a, b](const Req&amp; r) { return r.lat &gt; a + b; };     <span class="cm">// 16 B: 0 allocations</span>
std::function&lt;bool(const Req&amp;)&gt; f2 = [a, b, c](const Req&amp; r) { return r.lat &gt; a + b + c; }; <span class="cm">// 24 B: 1 allocation</span>
std::function&lt;bool(const Req&amp;)&gt; f3 = [s](const Req&amp; r) { return r.lat &gt; s.size(); };     <span class="cm">// closure on the heap: 1 (a tag over 15 chars adds 1 for its copy)</span>
auto f4 = f2;                                                                           <span class="cm">// copy: 1 more, a deep copy</span></code></pre>
<p>(GCC 15 assumes by default that a replaced <code>operator new</code> has no side effects, so a counting test needs <code>-fno-assume-sane-operators-new-delete</code>, or ASan, to see every call.) Calling one is an indirect call through <code>_M_invoker</code>, after a check for an empty function:</p>
<pre><code>bool call_it(const std::function&lt;bool(const Req&amp;)&gt;&amp; f, const Req&amp; r) { return f(r); }
    cmp  QWORD PTR 16[rdi], 0          <span class="cm">// _M_manager == nullptr means empty</span>
    je   .L3                           <span class="cm">// throw std::bad_function_call</span>
    jmp  [QWORD PTR 24[rdi]]           <span class="cm">// _M_invoker(_M_functor, r)</span></code></pre>
<p>The invoker then calls the lambda, through the heap pointer if it didn't fit. Nothing can inline across that indirect call. Use <code>std::function</code> for callbacks registered once and called rarely, and take the callable as a template parameter (<code>template &lt;typename F&gt; void on_fill(F&amp;&amp; f)</code>) on hot paths. C++23's <code>std::move_only_function</code> and C++26's <code>std::function_ref</code> drop the copy requirement or the ownership, which allows cheaper storage.</p>

<h3 id="sec-variant">std::variant: A Tagged Union</h3>
<p>Virtual dispatch needs every object behind a pointer, because a <code>vector&lt;Base&gt;</code> can't hold derived objects of different sizes. That means one heap allocation per object and a pointer chase per element. When the set of types is closed and known at compile time, <code>std::variant</code> stores whichever one is alive inline, as a C tagged union does, and keeps the tag for you so you can't read the wrong member.</p>
<pre><code>struct AluOp { uint8_t dst, src1, src2; };      <span class="cm">// 3 B</span>
struct LoadOp { uint64_t addr; uint8_t dst; };  <span class="cm">// 16 B</span>
struct BranchOp { uint64_t target; bool taken; };<span class="cm">// 16 B</span>
using Op = std::variant&lt;AluOp, LoadOp, BranchOp&gt;;

<span class="cm">// Layout, written as C</span>
struct Op {
    union { struct AluOp alu; struct LoadOp load; struct BranchOp br; } u;  <span class="cm">// offset 0, 16 B</span>
    unsigned char index;                         <span class="cm">// offset 16: which member is alive</span>
};                                               <span class="cm">// padded to 24 B for 8 B alignment</span></code></pre>
<p>The size is the largest alternative plus the index, rounded up to the strictest alignment. libstdc++ (<code>__select_index</code>) stores the index as an <code>unsigned char</code>, 1 B, and switches to <code>unsigned short</code> only when there are too many alternatives for one byte, with the all-ones value reserved for the "valueless by exception" state. Checked with <code>static_assert</code>:</p>
<div class="tbl"><table>
<thead><tr><th>Type</th><th>Largest alternative (B)</th><th>Index (B)</th><th>sizeof (B)</th></tr></thead>
<tbody>
<tr><td><code>variant&lt;uint8_t, uint16_t&gt;</code></td><td>2</td><td>1</td><td>4</td></tr>
<tr><td><code>variant&lt;uint64_t, double&gt;</code></td><td>8</td><td>1</td><td>16</td></tr>
<tr><td><code>variant&lt;AluOp, LoadOp, BranchOp&gt;</code></td><td>16</td><td>1</td><td>24</td></tr>
<tr><td><code>variant&lt;std::string, uint64_t&gt;</code></td><td>32</td><td>1</td><td>40</td></tr>
</tbody>
</table></div>
<p><code>std::visit</code> calls the visitor's overload for the alternative that is alive, which means a branch on the index. libstdc++ 15 has two strategies, chosen in <code>&lt;variant&gt;</code>: for a single variant with at most 11 alternatives (<code>__max = 11</code>, with the comment "These go to eleven") it generates a <code>switch</code> on <code>index()</code>, and otherwise it indexes a table of function pointers (<code>_S_vtable</code>). The switch lets the compiler inline the handlers and pick its own code for the branch. Three alternatives with inlined handlers became a compare chain, eight became a jump table, and twelve became an indirect call through the library's table:</p>
<pre><code>int latency(const Op&amp; op) { return std::visit(Lat{}, op); }   <span class="cm">// 3 alternatives, handlers inline</span>
    movzx edx, BYTE PTR 16[rdi]       <span class="cm">// the index</span>
    mov   eax, 5                      <span class="cm">// LoadOp: 5</span>
    cmp   dl, 1
    je    .L14
    mov   eax, 1                      <span class="cm">// AluOp: 1</span>
    cmp   dl, 2
    jne   .L14
    movzx eax, BYTE PTR 8[rdi]        <span class="cm">// BranchOp: taken ? 2 : 1</span>
    add   eax, 1
.L14:
    ret

long f(const V&amp; v) { return std::visit(F{}, v); }              <span class="cm">// 8 alternatives</span>
    movzx  eax, BYTE PTR 8[rdi]
    lea    rdx, .L4[rip]
    movsxd rax, DWORD PTR [rdx+rax*4] <span class="cm">// jump table of 4 B offsets</span>
    add    rax, rdx
    jmp    rax

int big(const Big&amp; b) { return std::visit(Ext{}, b); }         <span class="cm">// 12 alternatives</span>
    movzx edx, BYTE PTR 8[rsi]
    call  [QWORD PTR [rax+rdx*8]]     <span class="cm">// rax = _S_vtable: no inlining</span></code></pre>
<p>Compared with a class hierarchy, a variant fixes the set of types when you compile, but stores objects inline with no vptr and no allocation, so a <code>vector&lt;Op&gt;</code> is one contiguous array that the prefetcher streams through. The branch on the index can still mispredict when the types arrive in random order, just like an indirect call. What the variant saves is the allocation, the pointer chase and, for small alternative counts, the lost inlining. The cost side of this trade is on <a href="#/cpp-cost/dispatch">What Each Feature Costs</a>.</p>

<p class="refs">References: Vandevoorde, Josuttis and Gregor, C++ Templates, 2nd ed. (instantiation, explicit instantiation, CRTP) · libstdc++ 15 sources: bits/std_function.h, variant · All code compiled with g++ 15.2.0 (Ubuntu 15.2.0-16ubuntu1), -std=c++20 -O2, libstdc++ 15, binutils nm and readelf, x86-64 Linux</p>
`,
  practice: {
    guided: [
      {
        q: `<p>A trading engine keeps 200,000 timer callbacks in a <code>std::vector&lt;std::function&lt;void()&gt;&gt;</code>. Each callback is a lambda capturing <code>this</code>, an order id and a price. Find the memory and the number of heap allocations, then redesign the capture so no callback allocates.</p><p>Given:</p><ul><li>libstdc++ <code>std::function</code>: 32 B, with 16 B of local storage used only when the callable is trivially copyable, at most 16 B, and aligned to at most 8 B. Otherwise the callable is allocated with <code>new</code>.</li><li>Captures: <code>this</code> (8 B pointer), order id (<code>uint64_t</code>, 8 B), price (<code>int64_t</code>, 8 B), all by value. The lambda has no other members.</li><li>glibc chunk size: request + 8 B header, rounded up to a multiple of 16 B.</li><li>Count the vector's buffer at its exact size, as one allocation.</li><li>For the redesign, the engine already keeps each order's price in an array indexed by a 64-bit slot number.</li></ul><p class="given">The slot number identifies the order, so the order id can be read from the same slot.</p>`,
        a: `<ol class="steps">
<li><strong>Closure size.</strong> The lambda is a struct with one member per capture, all 8 B and 8 B aligned, so there is no padding.<div class="math chain"><span>\\(\\displaystyle S = 8\\ \\text{B} + 8\\ \\text{B} + 8\\ \\text{B} = 24\\ \\text{B} \\)</span></div></li>
<li><strong>Local or heap.</strong> It's trivially copyable (a pointer and two integers), but 24 B is more than the 16 B buffer, so each <code>std::function</code> stores it on the heap and keeps only the pointer in its local storage.</li>
<li><strong>Heap chunk.</strong><div class="math chain"><span>\\(\\displaystyle C = 24\\ \\text{B} + 8\\ \\text{B} = 32\\ \\text{B} \\)</span></div>32 B is already a multiple of 16 B.</li>
<li><strong>Total.</strong> The vector holds 200,000 32 B <code>std::function</code> objects, and each one owns a 32 B chunk. There are 200,000 + 1 = 200,001 allocations.<div class="math chain"><span>\\(\\displaystyle T = 200{,}000 \\times 32\\ \\text{B} + 200{,}000 \\times 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = 6{,}400{,}000\\ \\text{B} + 6{,}400{,}000\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{12{,}800{,}000}\\ \\textbf{B} \\)</span></div></li>
<li><strong>Redesign.</strong> Capture <code>this</code> and the 64-bit slot number instead of the order id and the price, and read the price from the existing array when the timer fires. The closure is 8 B + 8 B = 16 B, still trivially copyable and 8 B aligned, so it fits the local buffer.<div class="math chain"><span>\\(\\displaystyle T' = 200{,}000 \\times 32\\ \\text{B} \\)</span><span>\\(\\displaystyle = \\mathbf{6{,}400{,}000}\\ \\textbf{B} \\)</span></div>That's 1 allocation in all. Firing a timer also stops chasing a pointer to a separate heap chunk, which is often a cache miss for a timer that has been idle. Each call still goes through the indirect <code>_M_invoker</code>, so for a fixed set of timer kinds a <code>variant</code> or a plain struct with a kind field would be cheaper again.</li>
</ol>`
      }
    ],
    interview: [
      {
        q: `<p>Two files in a simulator include <code>config.h</code>, which defines <code>inline int rob_size() { return ROB_SIZE; }</code>. The build compiles <code>core.cpp</code> with <code>-DROB_SIZE=512</code> (Golden Cove) and, by mistake, <code>stats.cpp</code> with <code>-DROB_SIZE=256</code> (Zen 3). The program links with no errors or warnings. What value does each file see from <code>rob_size()</code>, why does the linker not complain, and how would you prevent this class of bug?</p><div class="given"><p>Given:</p><ul><li>GCC 15 at <code>-O2</code>, x86-64 Linux, ELF objects linked with GNU <code>ld</code>, no LTO</li><li><code>config.h</code> is identical in both files, and only the <code>-D</code> flag differs</li><li>ROB sizes: Golden Cove 512 entries, Zen 3 256 entries</li><li>An out-of-line copy of an <code>inline</code> function is emitted as a weak symbol in a COMDAT group in each object file that needs one</li><li>The stats code computes occupancy in floating point, as entries in use divided by <code>rob_size()</code></li></ul></div>`,
        a: `<p><strong>Why it links.</strong> An <code>inline</code> function may be defined in every translation unit that uses it. Each object file carries its own out-of-line copy as a weak symbol in a COMDAT group, and the linker keeps the first one it sees without comparing them. Two different bodies break the One Definition Rule, which is undefined behavior with no diagnostic required, so nothing has to complain.</p>
<p><strong>What each file sees depends on inlining.</strong> At <code>-O2</code> the call is almost certainly inlined, so <code>core.cpp</code> uses 512 and <code>stats.cpp</code> uses 256, each from its own copy of the body. Any call that isn't inlined (at <code>-O0</code>, or where the function's address is taken) goes to the one copy the linker kept, usually from the first object file on the link line. So the answer can change with the optimization level or the link order, which makes the bug hard to reproduce.</p>
<p><strong>Symptoms.</strong> The stats code reports occupancy against a 256-entry ROB while the core fills 512 entries, so utilization reads as 200%, or a stats array indexed by ROB entry number overflows.</p>
<p><strong>Prevention.</strong> Don't let macros change what a header means per file. Put the size in one place: a <code>constexpr</code> in one config header that every file sees identically, or a run-time value in a config object passed to both. Build with <code>-flto -Wodr</code>, which catches some ODR violations such as mismatched type definitions (not differing inline bodies in general), and keep per-file <code>-D</code> flags out of the build system.</p>`
      },
      {
        q: `<p>After a refactor that turned an order-book class into a template over 40 instrument types, the trading binary's <code>.text</code> grew from 6 MB to 21 MB, compile time tripled, and the p99 latency of the hot path got worse even though no hot-path code changed. Explain how templates cause each of the three effects, how you would find which instantiations are responsible, and what you would change.</p><p class="given">Given: the server cores are Golden Cove, with a 32 KiB L1 instruction cache per core.</p>`,
        a: `<p><strong>Size.</strong> Each instantiation is separate machine code. <code>OrderBook&lt;Bond&gt;</code> and <code>OrderBook&lt;Future&gt;</code> share nothing, even where the generated instructions are identical, and every container and algorithm they use is instantiated for each type as well. Forty types multiply everything that depends on the type parameter, including code that doesn't actually use it (logging, validation, snapshotting).</p>
<p><strong>Compile time.</strong> Templates are instantiated in every translation unit that uses them, and the duplicates are thrown away only at link time (weak symbols in COMDAT groups, one kept per name). Forty types times every .cpp file that includes the header means the compiler does the same work many times.</p>
<p><strong>Latency.</strong> The hot code didn't change, but it's now spread over more distinct copies, and the cold code around it grew too. When several instrument types are active, their copies of the hot path compete for the 32 KiB L1 instruction cache, the micro-op cache and the instruction TLB, where before one copy served all of them. More front-end misses show up at the tail, p99, first, because a rarely traded instrument's code path is cold when its message arrives.</p>
<p><strong>Finding the culprits.</strong> <code>nm -C --size-sort -S binary | tail -50</code> lists the largest symbols, and summing sizes grouped by template name (with a short script over the demangled names) shows which templates multiply. <code>-ftime-report</code> or Clang's <code>-ftime-trace</code> shows where compile time goes, and <code>perf stat -e frontend_retired.l1i_miss,iTLB-load-misses</code> or a top-down profile confirms the front-end stalls.</p>
<p><strong>Changes.</strong></p>
<ul>
<li>Hoist everything that doesn't depend on the instrument type into a non-template base class or free functions, so it's compiled once. Keep only the tight per-type inner loop as a template.</li>
<li>Ask whether 40 types need 40 instantiations: if they differ only in data (tick size, lot size), make that data a run-time member and keep one instantiation, or group the types into a few instantiations by layout.</li>
<li>Add <code>extern template class OrderBook&lt;Bond&gt;;</code> declarations in the header and the explicit instantiations in one .cpp file, so each is compiled once. That fixes compile time, not size.</li>
<li>Mark cold paths <code>[[gnu::cold]]</code> or move them out of line, so the hot copies stay small and densely packed in the instruction cache.</li>
</ul>`
      }
    ]
  }
}
]);
