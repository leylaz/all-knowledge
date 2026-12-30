/* Section: Processes and threads
   One region of the die plus its pages, in display order.
   To add a page, append an object to the list below (region: "task"). */

section({
  id: "task",
  name: "Processes and Threads",
  cap: "fork, exec, exit and wait, signals, context switching, scheduling, preemption, fences, compare-and-swap, C11 atomics, spinlocks, futexes, seqlocks, RCU, deadlock, priority inversion",
  sections: [
    { id: "pages", label: "How the Pages Fit Together" }
  ],
  body: `
<p>A <strong>process</strong> is a running program plus everything the kernel tracks for it: an address space, open files, credentials, and one or more <strong>threads</strong>. Each thread has its own registers and stack, and threads of one process share everything else. These pages follow a process through its life and look at how the kernel shares cores among threads and keeps them from corrupting shared data.</p>
<p>The first three depend on the kernel entry path in <a href="#/r/os">Kernel Entry</a>: creating a process is a system call, a switch usually starts with a timer interrupt or a blocking call, and a sleeping lock parks its waiters in the kernel.</p>
<h3 id="sec-pages">How the Pages Fit Together</h3>
<ul>
<li><a href="#/process-syscalls">Process System Calls</a>: creating a process with <code>fork</code>, starting a program with <code>execve</code>, exiting and waiting, and signals.</li>
<li><a href="#/context-switch">Context Switching</a>: when the scheduler takes a core from one thread and gives it to another, what that costs directly and in cold caches and TLBs, and how low-latency systems avoid it.</li>
<li><a href="#/sync">Locks and Atomic Instructions</a>: data races and what a mutex guarantees, then building a lock from loads and stores, fences, exchange, compare-and-swap, and lock-free structures.</li>
<li><a href="#/spinlocks-futex">Spinlocks and the Futex</a>: spinlocks and the coherence traffic they cause, ticket and MCS locks, kernel spinlocks, and how a mutex sleeps through the futex system call, down to <code>std::mutex</code>.</li>
<li><a href="#/lock-hazards">Lock Alternatives, Hazards, and Costs</a>: seqlocks and RCU for read-mostly data, deadlock, priority inversion, and what locks cost.</li>
<li><a href="#/c11-atomics">The C11 Atomics API</a>: every <code>&lt;stdatomic.h&gt;</code> operation with its arguments and legal memory orders, GCC's <code>__atomic</code> builtins, and the x86-64 and Arm64 instructions each call becomes.</li>
</ul>`,
  practice: {
    guided: [
      {
        q: `<p>A core time-slices four CPU-bound threads with a 3 ms slice (the EEVDF base slice on a machine with 8 or more cores). The switch itself takes 2 µs. Each thread touches a 1 MiB working set that the other three evict from the private L2 while it waits, and refilling a 64-byte line from the L3 takes 40 ns, with about 4 misses overlapping. What fraction of each slice is lost to switching?</p>`,
        a: `<ol><li><strong>Direct cost:</strong> 2 µs / 3 ms = <strong>0.07%</strong>.</li><li><strong>Lines to refill:</strong> 1 MiB / 64 B = 16,384 lines.</li><li><strong>Refill time:</strong> 16,384 × 40 ns / 4 = 163,840 ns ≈ 164 µs.</li><li><strong>Indirect cost:</strong> 164 µs / 3 ms ≈ <strong>5.5%</strong>.</li><li><strong>Total:</strong> about 5.5% of every slice, almost all of it from cold caches rather than from the switch itself. A shorter slice or a larger working set makes it worse, which is why schedulers resist very short slices for CPU-bound work.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A web server can handle each request in a freshly forked and exec'd process or hand it to a thread from a pool that lives as long as the server. At tens of thousands of requests per second, where does the per-process design lose time? Assume x86-64 Linux with PCID enabled.</p>`,
        a: `<ul><li><strong>fork:</strong> the kernel copies the page tables, marks every writable page copy-on-write in both processes, and flushes the parent's TLB entries for them. The first writes afterwards take copy-on-write faults.</li><li><strong>execve:</strong> the new address space is torn down and rebuilt, so the program's code, data, and libraries come back one page fault at a time, and the dynamic linker relocates the libraries again.</li><li><strong>Cold caches:</strong> each new process starts with cold caches, TLBs, and branch predictors, which costs far more than the system calls themselves.</li><li><strong>Switching:</strong> a switch between processes loads a new CR3. PCID keeps the old TLB entries tagged, but they are still useless to the new process. A switch between threads of one process keeps the address space, so its TLB entries stay useful.</li><li><strong>The pool:</strong> threads are created once and reuse a warm address space, so a request costs a queue handoff and perhaps a futex wake. The price is weaker isolation, since a crash or memory corruption in one request can take down the whole server.</li></ul>`
      }
    ]
  }
}, [
{
  id: "process-syscalls",
  region: "task",
  title: "Process System Calls",
  sections: [
    { id: "lifecycle", label: "The Life of a Process" },
    { id: "fork", label: "Creating a Process with fork" },
    { id: "spawn", label: "Starting a New Program: Exec and Spawn" },
    { id: "exit-wait", label: "Exiting and Waiting" },
    { id: "signals", label: "Signals" },
    { id: "perf", label: "Performance Trade-Offs" }
  ],
  body: `
<p>A process is an address space, a descriptor table, and one or more threads, with an ID. A handful of calls create, change, and end processes. <code>fork</code> copies the calling process, <code>exec</code> replaces its program, <code>exit</code> ends it, and <code>wait</code> collects its result. Signals let the kernel and other processes interrupt it. Builds on <a href="#/demand-paging">Demand Paging and Copy-on-Write</a> and <a href="#/file-syscalls">File System Calls</a>. Main sources: Bryant and O’Hallaron’s <em>Computer Systems: A Programmer’s Perspective</em> (chapter 8), Arpaci-Dusseau’s <em>Operating Systems: Three Easy Pieces</em> (chapter 5, on the process API), and the Linux man pages.</p>

<h3 id="sec-lifecycle">The Life of a Process</h3>
<p>Every process except the first (<code>init</code>, PID 1) is created by another process, its parent. A shell running a command goes through the whole cycle:</p>
<ol>
<li><strong><code>fork</code>:</strong> the shell makes a copy of itself.</li>
<li><strong><code>exec</code>:</strong> the copy replaces its program with the command, keeping its PID and its open descriptors.</li>
<li><strong><code>exit</code>:</strong> the command finishes, and the kernel frees its memory and descriptors. The process becomes a <strong>zombie</strong> that keeps only its PID, exit status, and resource usage.</li>
<li><strong><code>wait</code>:</strong> the shell collects the exit status, and the kernel frees what was left of the zombie. This is called reaping.</li>
</ol>
<p>Other process calls worth knowing:</p>
<div class="tbl"><table>
<tr><th>Call</th><th>What it does</th></tr>
<tr><td><code>getpid</code>, <code>getppid</code></td><td>Return the caller's PID and its parent's PID</td></tr>
<tr><td><code>clone</code></td><td>Linux's general creation call. Its flags choose what the new task shares with its creator (address space, descriptor table, signal handlers), so it creates both processes and threads.</td></tr>
<tr><td><code>kill</code></td><td>Sends a signal to a process or a process group</td></tr>
<tr><td><code>sigaction</code></td><td>Installs a handler for a signal, or sets it to be ignored</td></tr>
<tr><td><code>nanosleep</code></td><td>Blocks the caller for a given time</td></tr>
<tr><td><code>sched_yield</code></td><td>Gives up the core to another runnable thread</td></tr>
</table></div>

<h3 id="sec-fork">Creating a Process with fork</h3>
<p><code>pid_t pid = fork()</code> is called once and returns twice: 0 in the child, and the child's PID in the parent (or −1 in the parent if it failed). The child starts as a copy of the parent at the moment of the call:</p>
<ul>
<li><strong>Copied:</strong> the address space (lazily, by <a href="#/demand-paging/cow">copy-on-write</a>), the registers, the descriptor table (pointing at the same open-file entries, see <a href="#/file-syscalls/sharing">Sharing Descriptors</a>), signal handlers, and the current directory.</li>
<li><strong>Not copied:</strong> the PID, pending signals, timers, record locks taken with <code>fcntl</code>, and every thread except the one that called <code>fork</code>.</li>
</ul>
<p>Which of the two runs first is up to the scheduler, so their output can interleave in any order. The missing threads are a trap for multithreaded programs. If another thread held a lock at the moment of the fork, the child's copy of that lock stays held forever by a thread that doesn't exist in the child. POSIX therefore allows only async-signal-safe functions in the child of a multithreaded program until it calls <code>exec</code>.</p>
<p>On Linux, <code>fork</code> is <code>clone</code> with no sharing flags. <code>pthread_create</code> is <code>clone</code> with flags such as <code>CLONE_VM</code>, <code>CLONE_FILES</code>, <code>CLONE_SIGHAND</code>, and <code>CLONE_THREAD</code>, so the new thread shares the address space and page table, and there is nothing to copy or write-protect.</p>

<h3 id="sec-spawn">Starting a New Program: Exec and Spawn</h3>
<p><code>execve(path, argv, envp)</code> replaces the calling process's program and doesn't return if it succeeds:</p>
<ul>
<li><strong>Replaced:</strong> the whole address space. The kernel discards every region and builds new ones for the executable's segments and its dynamic loader (see <a href="#/comp-load">Loading and Running</a>), plus a new stack holding <code>argv</code>, <code>envp</code>, and the auxiliary vector.</li>
<li><strong>Reset:</strong> caught signals go back to their default action, since the handler code no longer exists. Ignored signals stay ignored.</li>
<li><strong>Kept:</strong> the PID, the parent, descriptors not marked close-on-exec, the current directory, and resource limits.</li>
</ul>
<p>What starting a program costs, and how to avoid paying for a fork first:</p>
<ul>
<li><strong>Memory use</strong> starts near zero: the new regions point at the executable's file offsets, all not present. No memory is used until the program starts touching its pages, and the page cache and readahead usually have the hot pages ready before they are needed.</li>
<li><strong><code>fork</code> then <code>exec</code></strong> still pays for the fork: copying the page table and write-protecting every writable page of the parent, even though the child is about to discard all of it. For a parent with tens of gigabytes mapped, that is tens of megabytes of page-table entries to copy, then a write fault on the first store to each page.</li>
<li><strong><code>posix_spawn</code></strong> avoids the copy. glibc implements it with <code>clone(CLONE_VM | CLONE_VFORK)</code>: the child runs on the parent's own page table, with no copy and no write-protection, while the parent waits. The child does only a fixed list of safe steps (the file actions, such as redirecting descriptors), then calls <code>exec</code>, at which point the parent resumes. Because those steps are known not to disturb the parent's memory, sharing the address space for that short window is safe.</li>
</ul>

<h3 id="sec-exit-wait">Exiting and Waiting</h3>
<ul>
<li><strong><code>exit(status)</code></strong> is a library function. It runs <code>atexit</code> handlers and flushes <code>FILE</code> buffers, then calls <code>_exit</code>. Returning from <code>main</code> does the same.</li>
<li><strong><code>_exit(status)</code></strong> is the system call (<code>exit_group</code> on Linux, which ends every thread of the process). The kernel closes all descriptors, releases the address space, hands any children to <code>init</code> (or to a designated subreaper), keeps the low 8 bits of the status, and sends <code>SIGCHLD</code> to the parent.</li>
<li><strong><code>waitpid(pid, &amp;status, options)</code></strong> blocks until a child changes state, returns its PID, and reaps it. <code>WIFEXITED</code> and <code>WEXITSTATUS</code> decode a normal exit, and <code>WIFSIGNALED</code> and <code>WTERMSIG</code> decode a death by signal. With <code>WNOHANG</code>, it returns 0 at once instead of blocking if no child has finished.</li>
</ul>
<p>Until it is reaped, a finished child stays a zombie. It holds a PID and its kernel task structure, a few KiB, but no memory or files. A parent that never waits leaks PIDs. If the parent dies first, <code>init</code> adopts the orphan and reaps it.</p>

<h3 id="sec-signals">Signals</h3>
<p>A signal is a small message, just a number, that the kernel delivers to a process. Some start as a hardware exception, and the rest come from other processes or the kernel:</p>
<div class="tbl"><table>
<tr><th>Signal</th><th>Default action</th><th>Typical cause</th></tr>
<tr><td><code>SIGSEGV</code></td><td>Terminate and dump core</td><td>A page fault the kernel can't fix: the address is in no region, or the access breaks the region's permissions</td></tr>
<tr><td><code>SIGFPE</code></td><td>Terminate and dump core</td><td>An integer divide by zero</td></tr>
<tr><td><code>SIGILL</code></td><td>Terminate and dump core</td><td>An illegal instruction</td></tr>
<tr><td><code>SIGBUS</code></td><td>Terminate and dump core</td><td>A touch of a mapped file page past the end of the file</td></tr>
<tr><td><code>SIGINT</code></td><td>Terminate</td><td>Ctrl-C in the terminal</td></tr>
<tr><td><code>SIGTERM</code></td><td>Terminate</td><td>A polite request to exit, and the default for the <code>kill</code> command</td></tr>
<tr><td><code>SIGKILL</code></td><td>Terminate, and can't be caught or ignored</td><td><code>kill -9</code>, or the kernel's out-of-memory killer</td></tr>
<tr><td><code>SIGCHLD</code></td><td>Ignore</td><td>A child exited or stopped</td></tr>
</table></div>
<p>Delivery reuses the kernel-entry machinery from <a href="#/exceptions/trap-frame">The Handler and the Trap Frame</a>:</p>
<ol>
<li><code>kill(pid, sig)</code>, or the kernel itself, sets the signal's bit in the target's pending set. If the target is asleep in a system call that can be interrupted, the kernel wakes it.</li>
<li>Signals are acted on only on the way back to user mode. On every return from a system call, interrupt, or exception, the kernel checks for signals that are pending and not blocked.</li>
<li>For a caught signal, the kernel pushes a <strong>signal frame</strong> holding the saved user registers onto the user stack. Then it edits the trap frame so that the return lands at the start of the handler, with the signal number as its argument and a return address pointing at a short trampoline (provided by libc on x86-64 Linux).</li>
<li>The handler runs in user mode. When it returns, the trampoline calls <code>rt_sigreturn</code>, which restores the registers from the signal frame, and the program continues where it was interrupted.</li>
</ol>
<p>A signal that arrives while the process is blocked in a slow call, such as <code>read</code> on a pipe or terminal, makes the call fail with <code>EINTR</code> if no data has been transferred yet. If the handler was installed with <code>SA_RESTART</code>, the kernel restarts the call instead. Pending signals form a set, not a queue: two <code>SIGCHLD</code>s that arrive before the handler runs look like one.</p>

<h3 id="sec-perf">Performance Trade-Offs</h3>
<ul>
<li><strong><code>fork</code> scales with the parent's page table, not its work.</strong> Copying and write-protecting entries costs time per mapped page, and copy-on-write faults follow (see <a href="#/demand-paging/perf">Demand Paging and Copy-on-Write</a>). A threaded parent also pays TLB shootdowns.</li>
<li><strong>Threads are cheaper than processes</strong> to create and to switch between. A switch between threads of one process keeps the page table and the TLB's contents. A switch between processes loads a new page-table base, and ASID or PCID tags only avoid a full TLB flush, not the misses on the new process's pages.</li>
<li><strong><code>exec</code> costs mostly faults.</strong> The call itself is short, but the new program then faults in every page it touches, and dynamic linking loads and relocates shared libraries before <code>main</code> runs.</li>
<li><strong>Signals are slow</strong> compared with function calls: each delivery is a kernel entry, a frame built on the user stack, and a second system call to return, on the order of microseconds. Programs that handle frequent events (timers, I/O readiness) read them from a descriptor with <code>signalfd</code>, <code>timerfd</code>, or <code>epoll</code> instead.</li>
<li><strong>For a simulator:</strong> syscall-emulation modes such as gem5 SE carry out <code>fork</code>, <code>exec</code>, and signals inside the simulator, often only in part, so their kernel cost doesn't appear. Process-heavy workloads such as shells, build systems, and pre-fork servers need full-system simulation.</li>
</ul>`,
  practice: {
    guided: [
      {
        q: `<p>What does this program print when standard output is a terminal, and when it is redirected to a file?</p><pre><code>int main(void) {
    printf("A\\n");
    for (int i = 0; i &lt; 2; i++)
        fork();
    printf("B\\n");
    return 0;
}</code></pre>`,
        a: `<ol><li>Count processes: the first iteration's <code>fork</code> makes 2 processes, and both run the second iteration, making 4.</li><li>Each of the 4 processes prints "B", so there are 4 B lines in both cases.</li><li>Terminal: <code>stdout</code> is line-buffered, so "A\\n" is written to the terminal before the first fork, and no copy of it is left in any buffer. Output: one A, then four Bs, <strong>5 lines</strong>.</li><li>File: <code>stdout</code> is fully buffered (4 KiB), so "A\\n" is still in the buffer at the first fork, and each fork copies the buffer along with the rest of the address space. All 4 processes hold "A\\n", add "B\\n", and flush at exit. Output: A, B repeated four times, <strong>8 lines</strong>.</li><li>Fix: call <code>fflush(stdout)</code> before <code>fork</code>.</li></ol>`
      },
      {
        q: `<p>On x86-64 Linux, a program installs a <code>SIGINT</code> handler with <code>sigaction</code> (without <code>SA_RESTART</code>) that only sets a flag, then calls <code>read</code> on the terminal, and no input has been typed yet. The user presses Ctrl-C. Trace the events until the code after <code>read</code> runs, and say what <code>read</code> returns.</p>`,
        a: `<ol><li>The keyboard input arrives through an interrupt. The terminal driver sees the Ctrl-C character and sends <code>SIGINT</code> to the terminal's foreground process group, which sets the pending bit in the program and wakes it from its sleep inside <code>read</code>.</li><li>The <code>read</code> code in the kernel finds a signal pending and no data transferred, so it stops and prepares to return an interrupted-call error.</li><li>On the way back to user mode, the kernel finds <code>SIGINT</code> pending and caught. Because there is no <code>SA_RESTART</code>, it sets the saved rax to −EINTR. It pushes a signal frame with the saved registers onto the user stack and edits the trap frame so the return goes to the handler, with rdi = 2 (<code>SIGINT</code>).</li><li>The handler sets the flag and returns into the trampoline, which calls <code>rt_sigreturn</code>. The kernel restores the registers from the signal frame, including rax = −EINTR, and returns to the instruction after <code>syscall</code> in libc's <code>read</code> wrapper.</li><li>The wrapper sees −EINTR, sets <code>errno = EINTR</code>, and returns <strong>−1</strong>. The program can then check the flag. With <code>SA_RESTART</code>, the kernel would instead rewind the saved PC to the <code>syscall</code> instruction, and <code>read</code> would block again.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A 16-thread server calls <code>fork</code>, and before <code>execve</code> the child calls a logging library that takes the library's mutex. Occasionally the child hangs forever. Why, and what are two fixes?</p>`,
        a: `<p>Only the thread that called <code>fork</code> exists in the child. If one of the other 15 threads held the logging mutex at that moment, the child inherits a copy of the mutex in its locked state, and no thread in the child will ever unlock it, so the child's first lock attempt waits forever. It is intermittent because it needs the fork to land while the lock is held. glibc protects its own <code>malloc</code> and <code>stdio</code> locks with internal fork handlers, but other libraries' locks get no such care, which is why POSIX allows only async-signal-safe calls in the child of a multithreaded program until <code>exec</code>. Fixes:</p><ul><li>Do nothing in the child but async-signal-safe setup (<code>dup2</code>, <code>close</code>) and <code>execve</code>, or use <code>posix_spawn</code>, which does exactly that.</li><li>Register <code>pthread_atfork</code> handlers that take the mutex before the fork and release it in both processes after.</li><li>Fork all helpers from a small single-threaded process started before any threads exist.</li></ul>`
      },
      {
        q: `<p>A server forks a child per connection, and each child handles one request and exits. The server never calls <code>wait</code>. After a few days, <code>fork</code> starts failing with <code>EAGAIN</code>. What accumulated, what was freed, and how do you fix it without blocking the accept loop?</p>`,
        a: `<p>Every child became a zombie. Its memory, descriptors, and address space were freed at exit, but its PID and task structure stay until the parent reaps it. Eventually the zombies use up the PID space (<code>pid_max</code>) or the user's process limit, and <code>fork</code> fails. Fixes:</p><ul><li>Install a <code>SIGCHLD</code> handler that calls <code>waitpid(-1, &amp;status, WNOHANG)</code> in a loop until it returns 0 or −1. The loop is required because pending signals don't queue: if several children exit before the handler runs, the handler is called once.</li><li>Set <code>SIGCHLD</code> to <code>SIG_IGN</code>, which tells the kernel to reap children automatically (the server then can't read their exit status).</li><li>Reap from the event loop with a <code>WNOHANG</code> loop, or with <code>signalfd</code> or a pidfd, if the server already uses <code>epoll</code>.</li></ul>`
      },
      {
        q: `<p>A pre-fork web server's master process has 6 GiB of resident anonymous memory in 4 KiB pages, with 8-byte page-table entries. It forks 64 workers. Each fork copies and write-protects the leaf entries at 1.5 ns per entry. Over its life, each worker writes to 12.5% of the inherited pages, and each copy-on-write fault costs 1.2 µs including the copy. Assume no two workers' copies are shared and no huge pages. How long do the forks take, how much memory and fault time do the workers add, and how does total memory compare with 64 independent processes that each load the same 6 GiB?</p>`,
        a: `<ol><li>Pages = 6 GiB / 4 KiB = 1,572,864. Leaf entries copied per fork = 1,572,864 × 8 B = 12 MiB.</li><li>Fork time = 1,572,864 × 1.5 ns = 2.36 ms per fork, and 64 × 2.36 ms = <strong>151 ms</strong> for all workers.</li><li>Pages written per worker = 0.125 × 1,572,864 = 196,608, so each worker adds 196,608 × 4 KiB = 768 MiB. All 64 add 64 × 768 MiB = <strong>48 GiB</strong>.</li><li>Fault time per worker = 196,608 × 1.2 µs = 0.236 s, and 64 × 0.236 s = <strong>15.1 s</strong> of CPU time.</li><li>Total with copy-on-write = 6 GiB + 48 GiB = <strong>54 GiB</strong>. Independent processes need 64 × 6 GiB = <strong>384 GiB</strong>, about 7× more.</li><li>The write fraction drives everything. In CPython, reference counting and the garbage collector write to objects that are only read, which pushes the fraction up. That is why Instagram froze the collector's heap before forking, which led to <code>gc.freeze()</code> in Python 3.7.</li></ol>`
      },
      {
        q: `<p>On Linux, both <code>fork</code> and <code>pthread_create</code> are built on <code>clone</code>. Why is creating a thread so much cheaper than creating a process, and why is switching between two threads of one process cheaper than switching between two processes?</p>`,
        a: `<ul><li><strong>Creation:</strong> <code>pthread_create</code> passes <code>CLONE_VM</code> and related flags, so the new thread shares the creator's memory descriptor and page table. There are no page-table entries to copy, nothing to write-protect, no TLB shootdown, and no copy-on-write faults afterward. <code>fork</code> does all of these, with cost proportional to the parent's mapped memory. A thread still needs a kernel task structure, a kernel stack, and a user stack, which <code>mmap</code> reserves.</li><li><strong>Switching:</strong> both kinds of switch save and restore registers and run the scheduler. Between threads of one process, the page-table base stays the same, so every TLB entry stays valid, and the caches stay warm with shared data. Between processes, the kernel loads a new page-table base. PCID or ASID tags keep the old entries from being flushed, but the new process still misses on its own pages, and its working set must displace the old one in the caches.</li></ul>`
      }
    ]
  }
},

{
  id: "context-switch",
  region: "task",
  title: "Context Switching",
  sections: [
    { group: "What Has to Happen" },
    { id: "what-switch", label: "What a Context Switch Is" },
    { id: "triggers", label: "What Triggers a Switch" },
    { id: "preemption", label: "Preemption Points" },
    { id: "switch-path", label: "The Switch Itself" },
    { id: "scheduler", label: "How the Scheduler Decides" },
    { group: "What It Costs" },
    { id: "cost", label: "The Direct Cost" },
    { id: "indirect", label: "The Indirect Cost" },
    { id: "wakeup", label: "Wakeup Latency and the Tail" },
    { id: "measure", label: "Measuring and Modeling" },
    { group: "How to Avoid or Soften It" },
    { id: "dont-block", label: "Don't Block" },
    { id: "dont-preempt", label: "Don't Get Preempted" },
    { id: "soften", label: "Make the Remaining Switches Cheaper" },
    { id: "verify", label: "Checking That It Worked" }
  ],
  body: `
<p>This page answers three questions in order: what has to happen during a context switch, what it costs, and how to avoid the switch or soften its effects. The third matters most in low-latency systems such as trading.</p>
<div class="callout"><p><strong>The one-minute answer.</strong></p>
<ol>
<li><strong>What happens:</strong> a thread enters the kernel, either because it blocks or because an interrupt takes the core. The scheduler picks another thread, switches the page-table root if that thread is in a different process, switches kernel stacks and callee-saved registers, saves the vector state, and returns to user mode as the new thread.</li>
<li><strong>What it costs:</strong> a microsecond or two directly, then often tens of microseconds of cache, TLB, and branch-predictor misses. A thread that slept also pays for being woken, including the time its core needs to leave an idle state.</li>
<li><strong>How to avoid it:</strong> give each critical thread its own isolated core, never let it block (poll instead), and keep the tick, interrupts, and kernel threads off that core. For threads that must switch, batch the work, keep the working set small, and limit deep idle states. Then measure to check that it worked.</li>
</ol></div>

<p class="callout"><strong>Part 1: What Has to Happen.</strong></p>

<h3 id="sec-what-switch">What a Context Switch Is</h3>
<p>A <strong>context switch</strong> moves a core from running one thread to running another. It is different from a mode switch: a system call or an interrupt enters the kernel and usually returns to the same thread (see <a href="#/exceptions">Faults, Traps, Interrupts, and System Calls</a>). A context switch happens only when the kernel, already running on behalf of one thread, decides to return to a different one.</p>
<p>The state that has to change hands:</p>
<ul>
<li><strong>User registers, PC, and flags.</strong> These were already saved in the thread's <a href="#/exceptions/trap-frame">trap frame</a> on its kernel stack when it entered the kernel, so the switch doesn't copy them again.</li>
<li><strong>The kernel's own context:</strong> the callee-saved registers and the kernel stack pointer at the point where the thread called the scheduler. On x86-64, Linux pushes the registers onto the thread's kernel stack and keeps only the stack pointer in its <code>task_struct</code>. On Arm, it keeps both in the <code>task_struct</code>.</li>
<li><strong>Floating-point and vector state.</strong> With AVX-512 the XSAVE area is about 2.7 KB, and AMX tiles add 8 KB more.</li>
<li><strong>The address space</strong> (CR3 on x86, <code>satp</code> on RISC-V, TTBR0 on Arm), but only if the next thread belongs to a different process.</li>
<li><strong>Per-thread registers</strong> such as the thread-local storage base (FS base on x86-64) and debug registers.</li>
</ul>
<p>A <strong>thread switch</strong> within one process keeps the address space, so it skips the page-table switch and leaves the TLB and the process's cached data useful. A <strong>process switch</strong> changes the address space as well.</p>

<h3 id="sec-triggers">What Triggers a Switch</h3>
<p>Every switch starts with the kernel running, either because the thread called into it or because an interrupt took the core there. The triggers fall into two groups, which Linux counts separately per thread:</p>
<div class="tbl"><table>
<tr><th>Trigger</th><th>Kind</th><th>Example</th></tr>
<tr><td>Blocking</td><td>Voluntary</td><td>A <code>read</code> on an empty socket, a <code>futex</code> wait on a held lock (including a spin-then-sleep lock that gives up spinning), a major page fault waiting for the disk, <code>nanosleep</code></td></tr>
<tr><td>Yielding</td><td>Counted as involuntary</td><td><code>sched_yield</code>. The thread asks for the switch, but it stays runnable, and Linux counts a switch as voluntary only if the thread stops being runnable</td></tr>
<tr><td>Exit</td><td>Voluntary</td><td>The thread calls <code>exit</code></td></tr>
<tr><td>Time slice used up</td><td>Involuntary</td><td>The timer interrupt finds that the running thread has had its share</td></tr>
<tr><td>Wakeup preemption</td><td>Involuntary</td><td>A thread that was blocked becomes runnable and deserves the core more than the one running</td></tr>
<tr><td>Priority or policy change</td><td>Involuntary</td><td>A real-time thread becomes runnable, or a thread's priority is raised</td></tr>
<tr><td>Migration</td><td>Involuntary</td><td>Load balancing moves a thread to this core, or <code>sched_setaffinity</code> moves the running one away</td></tr>
</table></div>
<p>The timer is what makes involuntary switches possible at all. Without it, a thread in an infinite loop that never makes a system call would keep the core forever. Linux programs the local APIC timer to fire <code>CONFIG_HZ</code> times per second (typically 250 or 1,000), and the tick handler charges the running thread for the time it used and checks whether it should yield. An idle core stops its tick, and a core with a single runnable thread can stop it too (<code>nohz_full</code>), which matters to latency-sensitive and HPC workloads (see <a href="#/context-switch/dont-preempt">Don't Get Preempted</a>).</p>
<p>A wakeup on another core arrives as a <strong>reschedule IPI</strong>: when the thread a core wakes should run on a different core, it sends that core an inter-processor interrupt so it re-evaluates its choice right away instead of at its next tick.</p>

<h3 id="sec-preemption">Preemption Points</h3>
<p>The decision to switch and the switch itself happen at different times. When the tick or a wakeup decides the running thread should give up the core, the kernel only sets a flag on it (<code>TIF_NEED_RESCHED</code> on Linux). The thread is switched out at the next <strong>preemption point</strong>, where the kernel checks the flag and calls the scheduler:</p>
<ul>
<li><strong>Return to user mode</strong>, after any system call or interrupt. This is the common case, and it is always safe, because the thread holds no kernel locks there.</li>
<li><strong>Return from an interrupt to kernel code</strong>, if the kernel is built preemptible and the interrupted code holds no spinlocks (a per-thread preemption count tracks that).</li>
<li><strong>Explicit checks</strong> (<code>cond_resched</code>) that long-running kernel loops call.</li>
</ul>
<p>Linux offers several preemption models that trade throughput for latency: none (switch only on return to user or on blocking), voluntary (also at explicit checks), full (also on return from interrupts into the kernel), lazy (6.13 onward: full preemption for real-time threads, but fair-class threads are preempted in the kernel only at the next tick), and real-time (<code>PREEMPT_RT</code>, merged in 6.12, which makes even most spinlock sections preemptible).</p>

<h3 id="sec-switch-path">The Switch Itself</h3>
<p>On Linux x86-64, the scheduler's <code>__schedule</code> picks the next thread and calls <code>context_switch</code>, which does three things:</p>
<ol>
<li><strong>Switch the address space</strong> (<code>switch_mm_irqs_off</code>). If the next thread is in another process, it writes that process's page-table root into CR3 with its PCID, so the TLB keeps both processes' entries instead of flushing (see <a href="#/demand-paging/root-table">Setting Up CR3 and the Root Table</a>). Threads of the same process skip this step. Kernel threads have no user address space and borrow the previous one ("lazy TLB" mode), so switching to them and back costs no CR3 write either.</li>
<li><strong>Switch stacks</strong> (<code>switch_to</code>). It pushes the callee-saved registers on the old thread's kernel stack, saves the stack pointer in its <code>task_struct</code>, loads the new thread's stack pointer, and pops its callee-saved registers. From this instruction on, the core is running the new thread, still inside the scheduler, where that thread last called it.</li>
<li><strong>Switch the rest</strong> (<code>__switch_to</code>): the FS and GS bases, the per-CPU top-of-stack variable that the entry code reads to find the new thread's kernel stack on the next kernel entry, and the FPU state. The CPU itself still lands on the per-CPU entry stack from RSP0, which doesn't change between threads. Linux saves the old thread's vector registers with <code>XSAVES</code>, which skips components still in their initial state, and restores the new thread's lazily, on its next return to user mode, so a kernel thread or a thread that blocks again before returning never pays for it.</li>
</ol>
<p>The new thread then returns out of the scheduler along its own call chain, and eventually to user mode through its own trap frame. That is the sense in which a context switch "returns through a different thread's trap frame."</p>

<h3 id="sec-scheduler">How the Scheduler Decides</h3>
<p>Each core has its own run queue, and the scheduler picks the next thread from it. Linux tries its scheduling classes in strict priority order, and a thread in a higher class always runs before any thread in a lower one:</p>
<ol>
<li><strong>Deadline</strong> (<code>SCHED_DEADLINE</code>): each thread declares a runtime, deadline, and period, and the scheduler runs the one with the earliest deadline.</li>
<li><strong>Real-time</strong> (<code>SCHED_FIFO</code>, <code>SCHED_RR</code>), priorities 1&ndash;99: the highest-priority runnable thread runs. A FIFO thread runs until it blocks or yields, and a round-robin thread rotates with equal-priority peers every 100 ms.</li>
<li><strong>Fair</strong> (<code>SCHED_NORMAL</code>, <code>SCHED_BATCH</code>): almost every thread, sharing the core in proportion to weights set by the nice value.</li>
<li><strong>Idle</strong> (<code>SCHED_IDLE</code>): runs only when nothing else wants the core.</li>
</ol>
<p>Most threads are in the fair class, which gives each runnable thread a share of the core in proportion to its weight. How soon a thread runs after it wakes depends on its slice: a thread that asks for a shorter one runs sooner. The box has the details.</p>
<details class="deep"><summary>In depth: how the fair class picks a thread (CFS and EEVDF)</summary>
<p><strong>The fair class.</strong> Each nice value maps to a weight: 1,024 at nice 0, about 1.25&times; more per step down and 1.25&times; less per step up (nice 5 is 335, nice &minus;5 is 3,121). The scheduler gives each runnable thread a share of the core proportional to its weight. To track that, it keeps each thread's <strong>virtual runtime</strong>: real running time scaled by 1,024 / weight, so a heavy thread's virtual clock runs slowly. The completely fair scheduler (CFS, Linux 2.6.23 to 6.5) always ran the thread with the smallest virtual runtime, kept in a red-black tree, and let it run for a slice of a target latency (6 ms by default, scaled up on machines with more cores) divided among the runnable threads.</p>
<p>Since Linux 6.6 the fair class uses <strong>EEVDF</strong> (earliest eligible virtual deadline first, Stoica and Abdel-Wahab, 1995). It keeps the same weights and virtual time, but picks threads in two steps:</p>
<ul>
<li><strong>Eligibility:</strong> a thread is eligible if it has received no more than its fair share so far (its lag, fair service minus actual service, is at least 0).</li>
<li><strong>Deadline:</strong> each thread asks for a slice (3 ms by default on a machine with 8 or more CPUs), and its virtual deadline is its eligible time plus slice &times; 1,024 / weight. Among eligible threads, the one with the earliest virtual deadline runs.</li>
</ul>
<p>Fairness over time comes from the weights, and latency comes from the slice: a thread that asks for a shorter slice (through <code>sched_setattr</code>, since 6.12) gets an earlier deadline and runs sooner after it wakes, without getting a larger share. A waking thread preempts the running one if it is eligible and its deadline is earlier.</p>
</details>
<p><strong>Across cores</strong>, the scheduler balances load periodically and whenever a core goes idle, walking a hierarchy of scheduling domains (SMT siblings, then cores sharing a last-level cache, then NUMA nodes). Moving a thread costs its cache warmth, so the balancer prefers nearby cores and treats a thread that ran within the last 0.5 ms as cache-hot and not worth moving.</p>
<details class="ex"><summary>Worked example: how weights divide a core</summary>
<p><strong>Question.</strong> Two CPU-bound threads share one core under the fair class: thread A at nice 0 (weight 1,024) and thread B at nice 5 (weight 335). Neither ever blocks. Find:</p>
<ol>
<li>Each thread's share of the core.</li>
<li>How much each thread's virtual runtime grows over 1 second.</li>
<li>The shares after a third CPU-bound thread C at nice &minus;5 (weight 3,121) joins.</li>
</ol>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>Shares:</strong> total weight 1,024 + 335 = 1,359. A gets 1,024 / 1,359 = <strong>75.3%</strong>, B gets 335 / 1,359 = <strong>24.7%</strong>.</li>
<li><strong>Virtual runtime:</strong> A runs 753 ms and its virtual runtime grows by 753 &times; 1,024 / 1,024 = 753 ms. B runs 247 ms and grows by 247 &times; 1,024 / 335 = 755 ms. They grow at the same rate (up to rounding), which is exactly what the scheduler enforces.</li>
<li><strong>With C:</strong> total weight 4,480. C gets 3,121 / 4,480 = <strong>69.7%</strong>, A gets 1,024 / 4,480 = <strong>22.9%</strong>, and B gets 335 / 4,480 = <strong>7.5%</strong>.</li>
</ol>
</details>

<p class="callout"><strong>Part 2: What It Costs.</strong></p>

<h3 id="sec-cost">The Direct Cost</h3>
<p><strong>The direct cost</strong> is the kernel's work: the trap in, the scheduler's decision, the register and stack switch, a CR3 write for a process switch, and the trap out. Ping-ponging a token between two processes on one core through a pipe measures it at a microsecond or two per switch on recent cores, including the system calls around it. Security mitigations add to it: an indirect-branch predictor barrier (IBPB) on a switch between processes costs thousands of cycles on many cores, so Linux by default issues one only for processes that ask for it.</p>

<h3 id="sec-indirect">The Indirect Cost</h3>
<p><strong>The indirect cost</strong> is usually larger. While the other thread ran, it replaced the first thread's lines in the caches, its TLB entries, and its branch-predictor state. PCIDs keep the TLB from being flushed, but they can't stop the other process's entries from evicting its entries. When the first thread resumes, it runs slowly until it has refilled them. Li, Ding, and Shen measured direct costs of a few microseconds and indirect costs that grew with the working set, past a millisecond for large ones.</p>
<details class="ex"><summary>Worked example: refilling the cache after a switch</summary>
<p><strong>Question.</strong> Two processes alternate on one 3.0 GHz core, each running for 3 ms before the other one gets the core. Assume:</p>
<ul>
<li>Process A's working set is 1 MB and fits in the core's private 2 MB L2 cache, with 64-byte lines.</li>
<li>While B runs, it evicts 60% of A's lines from the L2.</li>
<li>Each evicted line costs A a miss to the L3 of 80 cycles, and A overlaps 4 misses at a time, so each miss effectively costs 20 cycles.</li>
<li>The direct cost of a switch is 2 µs.</li>
</ul>
<p>Find the indirect cost per switch, compare it with the direct cost, and find the total fraction of A's time lost.</p>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>Lines refilled:</strong> 1 MB / 64 B = 16,384 lines, and 60% of them is about 9,830.</li>
<li><strong>Indirect cost:</strong> 9,830 &times; 20 = 196,600 cycles, or 196,600 / 3.0 GHz &asymp; <strong>65.5 µs</strong>, about 33 times the 2 µs direct cost.</li>
<li><strong>Overhead:</strong> (65.5 + 2) / 3,000 µs &asymp; <strong>2.25%</strong> of each 3 ms slice.</li>
</ol>
<p>The switch itself is cheap. What costs time is the working set B destroyed, which is why the balancer keeps cache-hot threads where they are, and why latency-sensitive services pin threads to cores instead of sharing them.</p>
</details>

<h3 id="sec-wakeup">Wakeup Latency and the Tail</h3>
<p>The two costs above are usually quoted as a share of CPU time. In the example that was 2.25%, which a batch job would never notice. A trading system asks a different question: how long after the packet arrived did the thread start working on it? For that one packet, the whole cost lands at once, and if the thread was asleep there is more to pay than the switch:</p>
<ol>
<li><strong>The interrupt.</strong> The network card writes the packet to memory and interrupts a core, which runs the handler and then the network stack (see <a href="#/io-path/one-io">One I/O From Start to Finish</a>).</li>
<li><strong>The wakeup.</strong> The kernel marks the thread runnable and picks a core for it. If that is another core, it may need a reschedule IPI.</li>
<li><strong>Leaving the idle state.</strong> A core with nothing to run goes to sleep, and the deeper the sleep, the longer it takes to wake. Linux's idle driver lists worst-case exit latencies of 1 µs for C1 and 170 µs for C6 on Ice Lake servers, and 290 µs for C6 on Sapphire Rapids.</li>
<li><strong>Waiting for the core.</strong> If another thread is running there, the woken thread may not preempt it, and then it waits for up to a slice, which is milliseconds.</li>
<li><strong>The switch</strong>, and then <strong>the cold start</strong>: the thread's first instructions miss in the caches, the TLB, and the predictors, exactly when it is handling the packet.</li>
</ol>
<p>Steps 3 and 4 are why the tail is so much worse than the median. They cost almost nothing most of the time and hundreds of microseconds or more occasionally. Quiet periods make it worse, because a longer gap between packets lets the core sink into a deeper idle state and gives other threads more time to evict the cache. The message after a long silence, often the one that matters, is the slowest.</p>
<p>A small test shows the difference between sleeping and spinning. One thread publishes 20,000 events 200 µs apart, and a second thread, pinned to another core, either sleeps on a <a href="#/spinlocks-futex/futex">futex</a> or spins on the variable. The table gives the time from publishing an event to the receiver seeing it, in three runs of each:</p>
<div class="tbl"><table>
<tr><th>Receiver</th><th>Median (µs)</th><th>99th percentile (µs)</th><th>99.9th percentile (µs)</th><th>Voluntary switches</th><th>Involuntary switches</th></tr>
<tr><td>Sleeps, run 1</td><td>34.3</td><td>137</td><td>271</td><td>19,980</td><td>0</td></tr>
<tr><td>Sleeps, run 2</td><td>46.7</td><td>207</td><td>395</td><td>19,860</td><td>0</td></tr>
<tr><td>Sleeps, run 3</td><td>48.4</td><td>174</td><td>294</td><td>19,962</td><td>0</td></tr>
<tr><td>Spins, run 1</td><td>0.1</td><td>15.1</td><td>141</td><td>0</td><td>9</td></tr>
<tr><td>Spins, run 2</td><td>0.2</td><td>7,127</td><td>8,869</td><td>0</td><td>20</td></tr>
<tr><td>Spins, run 3</td><td>0.3</td><td>121</td><td>235</td><td>0</td><td>12</td></tr>
</table></div>
<p>These runs are from a laptop (Core i7-8565U) under WSL2, so every wakeup also goes through a hypervisor, and a bare-metal server would be much faster and steadier. The pattern is what carries over. Spinning removes the voluntary switches and cuts the median by more than 100 times, but nothing stops other work from taking the spinning thread's core, so its tail stays bad. <strong>Not blocking fixes the median. Not being preempted fixes the tail.</strong> A low-latency thread needs both, and Part 3 takes them in that order.</p>

<h3 id="sec-measure">Measuring and Modeling</h3>
<ul>
<li><strong>Counting switches:</strong> <code>/proc/&lt;pid&gt;/status</code> reports <code>voluntary_ctxt_switches</code> and <code>nonvoluntary_ctxt_switches</code> per thread. <code>perf stat -e context-switches,cpu-migrations</code> counts them over a run, and <code>vmstat</code>'s <code>cs</code> column shows the system-wide rate. Many voluntary switches mean the thread blocks a lot (on I/O or locks), and many involuntary ones mean the core is oversubscribed or the thread calls <code>sched_yield</code> in a loop.</li>
<li><strong>Scheduling latency:</strong> <code>perf sched record</code> and <code>perf sched latency</code> show how long runnable threads waited for a core, which is often what a tail-latency problem really is.</li>
<li><strong>In a performance model:</strong> trace-driven and sampled simulation (SimPoint regions of one process) never see a switch, so they report warm-cache behavior. To estimate the cost, flush or pollute the caches, TLBs, and predictor tables at the measured switch interval, or simulate a full system that runs the OS. A predictor or prefetcher that needs a long time to train loses more of its benefit at each switch than one that trains quickly.</li>
</ul>

<p class="callout"><strong>Part 3: How to Avoid It or Soften It.</strong> Remove the voluntary switches, then the involuntary ones, then make the switches that remain cheaper, and check the result.</p>

<h3 id="sec-dont-block">Don't Block</h3>
<p>A voluntary switch happens because the thread asked the kernel for something that wasn't ready. So the hot path must never make a call that can sleep, and each reason for sleeping has its own replacement:</p>
<ul>
<li><strong>Waiting for a packet: poll.</strong> A thread that checks the receive queue in a loop is already running, with warm caches, when the packet lands. <code>SO_BUSY_POLL</code> does this inside the kernel for ordinary sockets, but still pays for the system call and the network stack, and it sleeps once its time limit (set in microseconds) runs out. Kernel bypass maps the card's rings into the process, so the loop makes no system calls at all (see <a href="#/io-path/napi">Interrupts vs. Polling</a> and <a href="#/io-path/bypass">Kernel Bypass</a>).</li>
<li><strong>Waiting for another thread: use a lock-free queue.</strong> A single-producer, single-consumer ring between two pinned threads hands over a message for the price of moving a cache line or two between cores. A mutex is cheap until it is contended, and then the loser sleeps in the <a href="#/spinlocks-futex/futex">futex</a>. A spinlock only helps if its holder can't be preempted, because otherwise every waiter spins for the holder's whole time away.</li>
<li><strong>Page faults: touch everything at startup.</strong> The first touch of a page enters the kernel, and a page that has to come from disk puts the thread to sleep. Allocate up front, write to every page once, and call <code>mlockall(MCL_CURRENT | MCL_FUTURE)</code> so nothing is paged out later (see <a href="#/cpp-heap-growth/hotpath">Keeping malloc off the Hot Path</a>).</li>
<li><strong>Logging and files: hand them off.</strong> A <code>write</code> to a log can block on a full page cache or a busy disk. The hot thread copies a small binary record into a ring, and a thread on another core formats and writes it.</li>
<li><strong>Time: read it in user mode.</strong> <code>clock_gettime</code> normally goes through the <a href="#/exceptions/system-calls">vDSO</a>, and <code>rdtsc</code> is cheaper still, so neither enters the kernel.</li>
</ul>
<p>A system call that doesn't block isn't a context switch, but it still costs about 100 ns or more, disturbs the caches, and gives the kernel a preemption point on the way out. A hot thread therefore does all its setup first and then never enters the kernel:</p>
<pre><code>static void *hot_thread(void *arg)
{
    struct ring *rx = arg;
    struct msg *m;
    cpu_set_t set;

    CPU_ZERO(&amp;set);
    CPU_SET(5, &amp;set);                             <span class="cm">// core 5 is isolated (next section)</span>
    pthread_setaffinity_np(pthread_self(), sizeof set, &amp;set);
    mlockall(MCL_CURRENT | MCL_FUTURE);           <span class="cm">// nothing gets paged out later</span>
    prefault_pools();                             <span class="cm">// write to every page once</span>

    while (atomic_load_explicit(&amp;running, memory_order_relaxed)) {
        while ((m = ring_poll(rx)) != NULL)       <span class="cm">// plain loads, no system call</span>
            handle(m);
        _mm_pause();                              <span class="cm">// eases the loop for an SMT sibling</span>
    }
    return NULL;
}</code></pre>
<p><code>PAUSE</code> takes about 140 cycles on Skylake and similar Intel cores, up from about 10 before, which adds tens of nanoseconds to noticing a message. Loops that own a whole physical core often leave it out.</p>

<h3 id="sec-dont-preempt">Don't Get Preempted</h3>
<p>A thread that never blocks can still lose its core to anything else that is allowed to run there. The fix is one hot thread per core, with everything else moved away. Each kind of intruder has its own switch:</p>
<ul>
<li><strong>Other threads: isolate the core.</strong> Pinning (<code>sched_setaffinity</code>, <code>taskset</code>) only says where your thread may run. It doesn't keep anyone else out. <code>isolcpus=</code> removes cores from the scheduler's load balancing, so only threads explicitly placed there run on them. The kernel documentation now calls it deprecated and recommends cpusets, where an <code>isolated</code> partition does the same at run time without a reboot.</li>
<li><strong>The timer tick: <code>nohz_full=</code>.</strong> It stops the tick on a core while exactly one thread is runnable there. A second runnable thread brings the tick back, so it only works along with isolation. The scheduler still needs an update once per second, and the kernel runs that remotely from another core. In exchange, every kernel entry and exit on that core gets slightly slower.</li>
<li><strong>RCU callbacks: <code>rcu_nocbs=</code>.</strong> It moves the freeing work of <a href="#/lock-hazards/read-mostly">RCU</a> to kernel threads that can run elsewhere. <code>nohz_full</code> turns this on for its cores by itself.</li>
<li><strong>Device interrupts: <code>irqaffinity=</code></strong> and <code>/proc/irq/&lt;n&gt;/smp_affinity</code> send them to other cores. The <code>irqbalance</code> daemon has to be stopped or told to skip the isolated cores, or it may move them back. An interrupt isn't a context switch, but it takes the core and evicts cache lines the same way (see <a href="#/io-path/msix">Interrupts: MSI-X and Affinity</a>).</li>
<li><strong>The SMT sibling: leave it idle or turn SMT off.</strong> A thread on the other half of the physical core never shows up as a switch, but it competes for the same L1, L2, and execution ports the whole time (see <a href="#/smt/sharing">Shared, Partitioned, and Replicated</a>).</li>
</ul>
<p>On an 8-core machine that keeps cores 0 to 3 for the operating system and gives cores 4 to 7 to hot threads, the kernel command line is:</p>
<pre><code>isolcpus=managed_irq,domain,4-7 nohz_full=4-7 irqaffinity=0-3</code></pre>
<p><strong>What about <code>SCHED_FIFO</code>?</strong> A real-time thread always beats every fair-class thread, so it helps when a core has to be shared. On a properly isolated core it adds little, because there is nobody left to beat, and combined with spinning it has two traps:</p>
<ul>
<li><strong>It starves the kernel's own threads.</strong> Per-core kernel threads such as <code>kworker</code> and <code>ksoftirqd</code> are fair-class and can't move to another core. If a spinning FIFO thread never lets them run, whatever waits on their work can hang, even on other cores.</li>
<li><strong>The kernel protects itself by taking the core back.</strong> Before Linux 6.12, real-time throttling limited real-time threads to 950 ms of every second by default. Since 6.12, a <em>fair server</em> gives starved fair-class threads 50 ms of every second instead. Either way, a spinning FIFO thread can lose the core for up to 50 ms. Both limits can be turned off, but then the starvation is yours to prevent.</li>
</ul>

<h3 id="sec-soften">Make the Remaining Switches Cheaper</h3>
<p>Most threads can't have a core of their own. For those, reduce how often they switch and how much each switch destroys:</p>
<ul>
<li><strong>Batch.</strong> Handle everything that is ready before sleeping again. The switch cost is then divided over the whole batch, though the first item in it waits longer if you hold it to collect more.</li>
<li><strong>Spin briefly, then sleep.</strong> If the wait is usually shorter than a switch, a short spin avoids most switches. Spinning for about as long as a sleep and wakeup would cost is never worse than twice the best choice (see <a href="#/lock-hazards/perf">Performance Trade-Offs</a>).</li>
<li><strong>Switch between threads of one process.</strong> That skips the page-table switch and any predictor barrier, and the two threads share TLB entries and code.</li>
<li><strong>Keep the working set small.</strong> The indirect cost is the state that has to be refilled, so compact data structures cut it directly. Huge pages do the same for the TLB, since a few entries cover what took hundreds.</li>
<li><strong>Keep the path warm.</strong> A thread that owns its core still goes cold if the critical code runs rarely. Trading systems often run the order path on dummy messages, stopping just short of sending, so its code, data, and branch history are still in place when a real signal comes.</li>
<li><strong>Protect the shared cache.</strong> The last-level cache is shared even between isolated cores. Intel's Cache Allocation Technology can reserve some of its ways for the hot cores.</li>
<li><strong>Limit deep idle states.</strong> A process that holds <code>/dev/cpu_dma_latency</code> open with a small value written to it keeps cores out of states that take longer than that to leave. A spinning core never idles, so this is for threads that do sleep. <code>idle=poll</code> goes further and stops all cores from idling, but the kernel documentation warns that the heat and lost turbo can make latency worse.</li>
<li><strong>Ask for a shorter slice.</strong> With <a href="#/context-switch/scheduler">EEVDF</a>, a thread with a short slice gets an earlier deadline and runs sooner after it wakes, without a larger share of the core.</li>
<li><strong>Stay on one core and one NUMA node.</strong> A migrated thread leaves its L1 and L2 contents behind, and one that crosses sockets also leaves its memory behind.</li>
</ul>

<h3 id="sec-verify">Checking That It Worked</h3>
<p>These settings fail silently, so check each source of delay separately:</p>
<div class="tbl"><table>
<tr><th>What takes the core</th><th>How to stop it</th><th>How to see it</th></tr>
<tr><td>The thread blocks</td><td>Poll, lock-free queues, no blocking calls</td><td><code>voluntary_ctxt_switches</code> in <code>/proc/&lt;pid&gt;/task/&lt;tid&gt;/status</code> stops growing, and <code>strace -f</code> is silent on the hot path</td></tr>
<tr><td>Another thread runs</td><td>Isolated core, one thread on it</td><td><code>nonvoluntary_ctxt_switches</code> stops growing. <code>perf sched timehist -C 5</code> names the intruder</td></tr>
<tr><td>Timer tick</td><td><code>nohz_full</code></td><td>The <code>LOC</code> row of <code>/proc/interrupts</code> almost stops growing for that core</td></tr>
<tr><td>Device interrupts</td><td><code>irqaffinity</code>, no <code>irqbalance</code></td><td>The device rows of <code>/proc/interrupts</code> stay flat for that core</td></tr>
<tr><td>Page faults</td><td>Prefault and <code>mlockall</code></td><td><code>perf stat -e page-faults -t &lt;tid&gt;</code> reads 0</td></tr>
<tr><td>TLB shootdowns</td><td>No <code>munmap</code>, <code>mprotect</code>, or <code>free</code> of large blocks anywhere in the process while trading</td><td>The <code>TLB</code> row of <code>/proc/interrupts</code> (see <a href="#/shootdown-latency">Shootdowns in Low-Latency Systems</a>)</td></tr>
<tr><td>System management interrupts</td><td>Firmware settings only, since the kernel can't block them</td><td><code>MSR_SMI_COUNT</code> on Intel, or the kernel's hardware latency detector on a test machine</td></tr>
</table></div>
<p>Then measure the result itself. A loop that does nothing but read the timestamp counter and record every large gap shows all the time stolen from a core, whatever the source. The kernel's <code>osnoise</code> tracer does this and attributes the gaps to interrupts, softirqs, and threads. For the application, record the latency of every message and look at the 99.9th percentile and the maximum, not the mean. <a href="#/core-jitter">Core Isolation and Jitter</a> builds that loop and traces the gaps it finds to their sources.</p>
<p><strong>What it costs.</strong> Every polling thread burns a whole core and its power even when the market is quiet, and the heat can lower turbo frequencies for its neighbors. The isolated cores are lost to everything else, so the remaining cores are busier and the threads there switch more. There must be no more hot threads than isolated cores, because two spinning threads on one core are far worse than two sleeping ones: each burns its whole slice while the other waits. So only the few threads between market data and order get this treatment.</p>
<p class="refs">References: Arpaci-Dusseau and Arpaci-Dusseau, <em>Operating Systems: Three Easy Pieces</em>, Chapters 6&ndash;10 (limited direct execution, scheduling, multiprocessor scheduling) · Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Section 2.4 and Appendix B (protection and process switching) · Stoica and Abdel-Wahab, "Earliest Eligible Virtual Deadline First," 1995 · Linux kernel documentation, "EEVDF Scheduler" and "CFS Scheduler" · Li, Ding, and Shen, "Quantifying the Cost of Context Switch," ExpCS 2007 · Love, <em>Linux Kernel Development</em>, Chapter 4 (process scheduling) · Linux 6.12 documentation, "NO_HZ: Reducing Scheduling-Clock Ticks," "The kernel's command-line parameters," "Control Group v2," "PM Quality Of Service Interface," "NAPI," and "OSNOISE Tracer" · Linux 6.12 source, <code>kernel/sched/core.c</code>, <code>kernel/sched/deadline.c</code>, and <code>drivers/idle/intel_idle.c</code> (idle exit latencies) · Intel 64 and IA-32 Architectures Optimization Reference Manual (PAUSE latency)</p>
`,
  practice: {
    guided: [
      {
        q: `<p>An event-driven server on a 3.2 GHz core handles 40,000 requests per second on one thread. For each request, the thread blocks in <code>epoll_wait</code> and is woken when the request arrives, so every request costs 2 context switches (the switch away to the idle task and the switch back). Assume each switch costs 1.6 µs directly and 3 µs more in refilling caches and predictors, and nothing else runs on the core. Find:</p><ol><li>The fraction of the core the switches use, and whether <code>/proc</code> would report them as voluntary or involuntary.</li><li>The fraction if requests arrive in bursts so that each <code>epoll_wait</code> returns 8 requests on average.</li></ol>`,
        a: `<ol><li><strong>One request per wakeup:</strong> 40,000 &times; 2 = 80,000 switches per second, each 1.6 + 3 = 4.6 µs, so 80,000 &times; 4.6 µs = 368 ms per second, or <strong>36.8%</strong> of the core. They are <strong>voluntary</strong>, since the thread blocks itself.</li><li><strong>Eight per wakeup:</strong> the thread blocks 40,000 / 8 = 5,000 times per second, so 10,000 switches &times; 4.6 µs = 46 ms, or <strong>4.6%</strong>.</li></ol><p>Batching cuts the switch rate by 8. The alternative at very high rates is busy polling, which removes the switches but keeps the core at 100% even when idle.</p>`
      },
      {
        q: `<p>How much latency does a market-data thread save by busy polling instead of sleeping, at the median and at the 99th percentile?</p><p>Given:</p><ul><li>The server has Ice Lake cores, and the thread has a core to itself.</li><li>Interrupt delivery and the interrupt handler: 1.5 µs. Only the sleeping thread needs this.</li><li>Network stack work per packet: 2.0 µs, the same either way.</li><li>Waking the thread and switching to it: 1.8 µs.</li><li>Leaving the idle state: 1 µs from C1 and 170 µs from C6.</li><li>5% of packets arrive after a gap long enough for the core to be in C6. The other 95% find it in C1.</li><li>After each sleep, the thread refills 400 cache lines at 70 ns each, with 2 misses overlapped at a time. Assume this is the same after C1 and C6.</li><li>Handling a packet with warm caches: 2.5 µs.</li><li>A polling thread notices a packet at once and has warm caches.</li><li>Packets never queue, and nothing else adds delay.</li></ul><p>Find:</p><ol><li>The latency of a packet that finds the core in C1, and of one that finds it in C6.</li><li>The mean, median, and 99th percentile when the thread sleeps.</li><li>The latency when it polls.</li><li>What changes if the thread still sleeps but the core is kept out of C6.</li></ol>`,
        a: `<ol class="steps"><li><strong>Refilling the cache.</strong> The misses overlap in pairs, so the thread waits for half of the total miss time.<div class="math chain"><span>\\(\\displaystyle T_{\\text{refill}} = \\frac{400\\ \\text{lines}}{2\\ \\text{lines at a time}} \\times 70\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 14\\ \\text{µs} \\)</span></div></li><li><strong>Latency from C1.</strong> A packet pays for the idle exit, interrupt, network stack, wakeup, refill, and handling, one after another.<div class="math chain"><span>\\(\\displaystyle T_{\\text{C1}} = (1 + 1.5 + 2.0 + 1.8 + 14 + 2.5)\\ \\text{µs} \\)</span><span>\\(\\displaystyle = \\mathbf{22.8}\\ \\textbf{µs} \\)</span></div></li><li><strong>Latency from C6.</strong> Only the idle exit changes.<div class="math chain"><span>\\(\\displaystyle T_{\\text{C6}} = (170 + 1.5 + 2.0 + 1.8 + 14 + 2.5)\\ \\text{µs} \\)</span><span>\\(\\displaystyle = \\mathbf{191.8}\\ \\textbf{µs} \\)</span></div></li><li><strong>Mean when sleeping.</strong> Weight the two cases by how often they happen.<div class="math chain"><span>\\(\\displaystyle \\bar{T} = 0.95 \\times 22.8\\ \\text{µs} + 0.05 \\times 191.8\\ \\text{µs} \\)</span><span>\\(\\displaystyle = \\mathbf{31.25}\\ \\textbf{µs} \\)</span></div></li><li><strong>Median and 99th percentile when sleeping.</strong> 95% of packets take 22.8 µs, so the median is <strong>22.8 µs</strong>. The slow case covers the worst 5% of packets, which includes the 99th percentile, so that is <strong>191.8 µs</strong>. The mean describes neither kind of packet.</li><li><strong>Latency when polling.</strong> The thread is already running and warm, so only the network stack and the handling remain, for every packet.<div class="math chain"><span>\\(\\displaystyle T_{\\text{poll}} = (2.0 + 2.5)\\ \\text{µs} \\)</span><span>\\(\\displaystyle = \\mathbf{4.5}\\ \\textbf{µs} \\)</span></div>That is about 5 times better at the median and 43 times better at the 99th percentile.</li><li><strong>Sleeping without C6.</strong> Every packet now finds the core in C1, so the 99th percentile falls from 191.8 µs to <strong>22.8 µs</strong>. The median stays at 22.8 µs. Limiting idle states fixes most of the tail cheaply, but only polling removes the refill, which is 14 µs of the 22.8 µs.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A feed handler's busy-polling thread is pinned to core 5, but its latency still has spikes. What is taking the core, and what do you change?</p><p>Given:</p><ul><li>The thread is pinned with <code>sched_setaffinity</code> and runs under <code>SCHED_NORMAL</code>. The kernel command line has no isolation options.</li><li>Over one second, its <code>voluntary_ctxt_switches</code> doesn't change and its <code>nonvoluntary_ctxt_switches</code> grows by 240.</li><li>Over the same second on core 5, the <code>LOC</code> row of <code>/proc/interrupts</code> grows by 1,000, and a network card's row grows by 3,500.</li><li><code>perf sched timehist -C 5</code> shows <code>ksoftirqd/5</code>, <code>kworker/5:1</code>, and a metrics agent running between the thread's own runs.</li><li>The kernel is built with <code>CONFIG_HZ=1000</code>.</li></ul>`,
        a: `<ol class="steps"><li><strong>Read the switch counters.</strong> With no voluntary switches, the thread really never blocks, so the polling loop is fine. The 240 involuntary switches mean other threads take the core. Pinning restricted where this thread runs, but didn't keep anyone else off core 5.</li><li><strong>The metrics agent</strong> is an ordinary thread that the load balancer placed there, and the fair scheduler gives it a share. It may hold the core for up to a slice, milliseconds at a time, so it is the likely source of the worst spikes. Isolate core 5 with a cpuset <code>isolated</code> partition or <code>isolcpus=</code>.</li><li><strong>The network card's interrupts</strong> are 3,500 of the 4,500 interrupts per second counted here. Each one runs its handler on core 5, and the network stack's work follows it there. When there is too much of that work, it moves to <code>ksoftirqd/5</code>, which explains that thread too. Send the interrupts to another core with <code>irqaffinity=</code> or <code>/proc/irq/&lt;n&gt;/smp_affinity</code>, and keep <code>irqbalance</code> from moving them back.</li><li><strong>The tick</strong> is the 1,000 <code>LOC</code> interrupts, one per millisecond. Add <code>nohz_full=5</code>. It has to come with the isolation, because the tick returns as soon as a second thread is runnable on the core.</li><li><strong><code>kworker/5:1</code></strong> is a kernel thread bound to core 5, so isolation doesn't move it. It runs work that something queued on that core, often from an interrupt or a system call there. Removing those removes most of it. Trace the <code>workqueue_queue_work</code> event to find what is left.</li><li><strong>Check again.</strong> The involuntary count and the network card's row should stop growing, and <code>LOC</code> should nearly stop. If spikes remain with all of them flat, look at what these counters don't show: the SMT sibling, page faults, and system management interrupts.</li></ol><p>Raising the thread to <code>SCHED_FIFO</code> would hide the metrics agent, but not the interrupts or the tick, and it would starve <code>ksoftirqd/5</code> and <code>kworker/5:1</code>.</p>`
      },
      {
        q: `<p>A producer thread and a consumer thread pass messages through a lock-free ring, and both busy-wait. Someone pins both to core 3 to "share the cache." What happens to latency, and what happens if both are then made <code>SCHED_FIFO</code>?</p><p>Given:</p><ul><li>Linux 6.12 or later with the default 3 ms slice.</li><li>Both threads start as <code>SCHED_NORMAL</code> at nice 0, and nothing else runs on core 3.</li><li>The consumer spins while the ring is empty, and the producer spins while it is full. Neither makes a system call.</li><li>In the second case, both have the same real-time priority.</li></ul>`,
        a: `<ul><li><strong>Under <code>SCHED_NORMAL</code>, latency becomes milliseconds.</strong> Only one of them can run at a time. When the consumer empties the ring, it keeps spinning, and to the scheduler a spinning thread looks like one doing useful work. The producer can't add a message until the consumer's slice runs out, up to about 3 ms later. The same happens in reverse: messages the producer adds wait until its own turn ends. A handoff that takes around 100 ns between two cores now takes a good part of a slice.</li><li><strong>Under <code>SCHED_FIFO</code>, it hangs.</strong> A FIFO thread runs until it blocks, yields, or is preempted by a higher priority. The consumer does none of these, so once the ring is empty it spins forever, waiting for a producer that never gets the core. The fair server doesn't help, because it only gives time to starved fair-class threads, and the producer is real-time.</li><li><strong>What would make sharing work:</strong> the waiting thread has to give up the core. Calling <code>sched_yield</code> when the ring is empty or full lets the other run, and so does sleeping on a futex. Either one brings back a context switch for every handoff, which is what the lock-free ring was meant to avoid.</li><li><strong>The right fix</strong> is one spinning thread per core, on two physical cores that share a last-level cache, so the ring's lines move between them without crossing a socket. If only one core is available, do both jobs in one thread and call the consumer's code directly, which needs no handoff at all.</li></ul><p>The goal of sharing the cache was reasonable, but busy-waiting assumes that the thread you are waiting for is running at the same moment.</p>`
      },
      {
        q: `<p>On Linux 6.6 or later with EEVDF, on a 16-core machine with the default 3 ms base slice, a latency-critical thread at nice 0 shares a core with a CPU-bound batch thread, also at nice 0. The latency thread wakes for each request and runs for about 50 µs. Its p99 latency is about 3 ms worse than when it has the core to itself. Explain the 3 ms and give three fixes.</p>`,
        a: `<p>Assume the batch thread never blocks and the machine has no idle core to move either thread to.</p><ul><li><strong>Why:</strong> when the latency thread wakes, it preempts the batch thread only if it is eligible and its virtual deadline is earlier. Both threads have the same weight and the same 3 ms slice, so the waking thread's deadline is often not earlier than the batch thread's current one. Then it waits until the batch thread's slice ends, which takes up to 3 ms. Over many requests, the tail is that worst case.</li><li><strong>Fix 1:</strong> give the latency thread a short slice with <code>sched_setattr</code> (for example 0.1 ms, kernel 6.12 or later). Its deadline then lands early, so it preempts on wakeup, and its share of the core doesn't change.</li><li><strong>Fix 2:</strong> demote the batch thread to <code>SCHED_IDLE</code> (or nice 19), so any wakeup of the latency thread preempts it.</li><li><strong>Fix 3:</strong> separate them: pin the latency thread to a core the batch thread can't use (cpusets), or make it <code>SCHED_FIFO</code>, which always preempts the fair class. Pinning also keeps the batch thread from evicting the latency thread's cache lines.</li></ul>`
      },
      {
        q: `<p>On a CPU with PCIDs, a CR3 write no longer flushes the TLB. Why is switching between two threads of the same process still cheaper than switching between two processes? Assume the process-switch path issues no IBPB.</p>`,
        a: `<p>A thread switch does strictly less work and keeps more useful state:</p><ul><li><strong>No CR3 write.</strong> Threads share the page-table root, so the switch skips the write, which is a serializing instruction that costs hundreds of cycles even without a flush.</li><li><strong>Shared translations and data.</strong> Both threads use the same TLB entries, page-walk cache entries, and cached lines for shared code, heap, and libraries. With PCIDs, the other process's entries survive, but they are useless to this process and they evict its entries, so the TLB holds two working sets instead of one.</li><li><strong>Limited PCIDs.</strong> Linux uses only 6 PCIDs per core. A core that cycles through more processes than that reuses PCIDs and flushes their old entries, so process switches lose even that benefit.</li></ul><p>The indirect cost depends on how much the two threads share. Two threads of one process working on disjoint data still evict each other's cache lines.</p>`
      },
      {
        q: `<p>A bulk-synchronous HPC code runs on 64 cores, one thread per core, and every iteration takes 100 µs of compute followed by a barrier. Each core has a timer tick at 1,000 Hz that steals 5 µs (handler plus refilled state). Assume the ticks on different cores are not aligned (Linux's <code>skew_tick=1</code>), so each core's tick falls at an independent random point. What fraction of time does one core lose to ticks, and how much does the application slow down? What changes with <code>nohz_full</code>?</p>`,
        a: `<ol><li><strong>One core:</strong> 1,000 &times; 5 µs = 5 ms per second, or <strong>0.5%</strong>.</li><li><strong>Per iteration:</strong> a tick lands in a given 100 µs window on a given core with probability 100 µs / 1 ms = 0.1. The chance that no core is hit is 0.9<sup>64</sup> &asymp; 0.0012, so <strong>about 99.9%</strong> of iterations have at least one delayed core.</li><li><strong>Slowdown:</strong> the barrier waits for the slowest core, so almost every iteration takes 105 µs instead of 100 µs: about <strong>5%</strong>, 10 times the per-core loss.</li><li><strong>With <code>nohz_full</code>:</strong> a core with a single runnable thread stops its tick, and another core handles the once-per-second update that remains, so the jitter nearly disappears.</li></ol><p>With aligned ticks (the default <code>skew_tick=0</code>), every core is delayed in the same iteration, which happens in 1 of 10 iterations, so the slowdown would be about 0.5% instead.</p>`
      }
    ]
  }
},

{
  id: "sync",
  region: "task",
  title: "Locks and Atomic Instructions",
  sections: [
    { id: "why", label: "Data Races and Why Threads Need Locks" },
    { id: "mutex", label: "What a Mutex Guarantees" },
    { id: "loads-stores", label: "A Lock from Loads and Stores" },
    { id: "fences", label: "What a Fence Does" },
    { id: "exchange", label: "Atomic Exchange" },
    { id: "locked-rmw", label: "Inside a Locked Instruction" },
    { id: "cas", label: "Compare-and-Swap" },
    { id: "lock-free", label: "Lock-Free Structures" }
  ],
  body: `
<p>Threads that share memory need a way to take turns on shared data. This page starts with what goes wrong without a lock (data races) and what a mutex promises in return (mutual exclusion and a happens-before edge), then builds a lock up from the hardware: why plain loads and stores are not enough without a fence, the atomic exchange and compare-and-swap instructions, what a locked instruction does inside the core, and the lock-free structures that compare-and-swap makes possible. <a href="#/spinlocks-futex">Spinlocks and the Futex</a> turns these instructions into the locks real code uses, and <a href="#/lock-hazards">Lock Alternatives, Hazards, and Costs</a> covers read-mostly data, deadlock, priority inversion, and what locking costs. <a href="#/c11-ordering">C11 Memory Ordering</a> covers the ordering rules that every lock here relies on, and <a href="#/c11-atomics">The C11 Atomics API</a> lists every atomic function the code here calls, with its arguments and legal memory orders. Main sources: Hennessy &amp; Patterson, Section 5.5, Peterson's and Burns and Lynch's papers on mutual exclusion from reads and writes, Herlihy's "Wait-Free Synchronization," and the Intel and Arm architecture manuals.</p>

<h3 id="sec-why">Data Races and Why Threads Need Locks</h3>
<p><code>counter++</code> on shared memory is three operations: a load, an add, and a store. If two threads both load 7, both store 8, and one increment is lost. Two separate things go wrong in shared-memory code:</p>
<ul>
<li><strong>Atomicity:</strong> one thread's load, add, and store can interleave with another thread's, as in the lost increment.</li>
<li><strong>Visibility and ordering:</strong> even with no interleaving, a thread can see another thread's writes late, or in a different order than they were written. The compiler keeps values in registers and reorders accesses, and the core holds retired stores in its store buffer before other cores can see them (the litmus tests on <a href="#/consistency/litmus">Memory Consistency Models in Hardware</a> show the outcomes).</li>
</ul>
<p>The C++ memory model (and C11's, which is the same) turns the second problem into a rule. Two accesses <strong>conflict</strong> if they touch the same memory location and at least one of them writes. A program has a <strong>data race</strong> if two conflicting accesses in different threads are not both atomic and neither <em>happens before</em> the other (C++ standard, <a href="https://eel.is/c++draft/intro.races" target="_blank" rel="noopener">[intro.races]</a>). A data race is undefined behavior, not just a wrong value. The compiler may assume that no other thread changes a non-atomic variable between synchronization points, so it is allowed to read the variable once and keep it in a register:</p>
<pre><code>bool done = false;            // plain bool, set to true by another thread

while (!done)                 // g++ -O2 loads done once, before the loop ...
    ;                         // ... and then spins forever on that copy</code></pre>
<p><code>volatile</code> forces a load on every iteration but gives neither atomicity nor ordering, so it doesn't remove the race. An atomic variable (<code>std::atomic&lt;bool&gt; done</code>) does, but only for one access at a time. Any sequence of operations that must appear indivisible to other threads is a <strong>critical section</strong>, and a lock guarantees that at most one thread is inside it at a time. A correct lock needs three properties:</p>
<ul>
<li><strong>Mutual exclusion:</strong> at most one thread holds the lock.</li>
<li><strong>Progress:</strong> if the lock is free and threads want it, one of them gets it.</li>
<li><strong>Bounded waiting (fairness):</strong> a waiting thread is not passed over forever.</li>
</ul>

<h3 id="sec-mutex">What a Mutex Guarantees</h3>
<p>A mutex (<code>std::mutex</code>, which wraps <code>pthread_mutex_t</code> on Linux) fixes both problems above with two guarantees. The second is the one people forget:</p>
<ol>
<li><strong>Mutual exclusion:</strong> at most one thread is between <code>lock()</code> and <code>unlock()</code> at a time, so two critical sections on the same mutex never interleave.</li>
<li><strong>A happens-before edge:</strong> an <code>unlock()</code> <em>synchronizes-with</em> the <code>lock()</code> that next acquires the same mutex (C++ standard, [thread.mutex.requirements], and POSIX's "Memory Synchronization" rules for <code>pthread_mutex_t</code>). Everything the previous owner did before its unlock happens before everything the next owner does after its lock. So the next owner sees every write the previous owner made, including writes to plain, non-atomic variables, and those accesses are not a data race.</li>
</ol>
<pre><code>std::mutex m;
struct Quote { int bid, ask; } q;           // plain struct, guarded by m

// thread 0                       // thread 1
m.lock();                         m.lock();
q.bid = 101;                      b = q.bid;
q.ask = 102;                      a = q.ask;
m.unlock();                       m.unlock();</code></pre>
<p>Whichever thread takes the lock first, thread 1 reads either the old pair or the new pair, never a mix. If thread 0 goes first, the edge runs from its unlock to thread 1's lock, so both of its stores are visible to thread 1's loads, even on a machine that reorders stores. Real code doesn't call <code>lock()</code> and <code>unlock()</code> by hand. It writes <code>std::lock_guard&lt;std::mutex&gt; g(m);</code> (or <code>std::unique_lock</code> when it must unlock early or wait on a <a href="#/condition-variables">condition variable</a>), so the destructor unlocks even when an exception leaves the scope.</p>
<p><strong>A mutex is also a memory barrier.</strong> In memory-model terms, <code>lock()</code> is an <em>acquire</em> operation and <code>unlock()</code> a <em>release</em> (the pairing is on <a href="#/c11-ordering/synchronizes">C11 Memory Ordering</a>). The implementation makes that true with the orders on its atomic instructions, shown in <a href="#/spinlocks-futex/mutex-atomics">The Atomic Calls in the Mutex</a>. Each half is a one-way barrier, which binds the compiler and the hardware alike:</p>
<ul>
<li><strong><code>lock</code> (acquire):</strong> no load or store after <code>lock</code> may be moved before it. Otherwise a read of the guarded data could happen before the thread owns the lock.</li>
<li><strong><code>unlock</code> (release):</strong> no load or store before <code>unlock</code> may be moved after it. Otherwise a write could become visible after the next owner has already read.</li>
<li><strong>Accesses may move in, never out:</strong> an access before <code>lock</code> may sink into the critical section, and one after <code>unlock</code> may rise into it (the "roach motel" rule), since that only lengthens the critical section.</li>
<li><strong>Not a full fence:</strong> because of the previous rule, a store before <code>lock</code> and a load after <code>unlock</code> can both move inside and then pass each other, so <code>lock</code> followed by <code>unlock</code> is weaker than a <code>seq_cst</code> fence in the language. The hardware is often stronger. On x86, glibc's lock is a <code>lock cmpxchg</code> and its unlock an <code>xchg</code>, and both are full fences. On Arm64 with LSE they are <code>casa</code> and <code>swpl</code>, which order one direction each. What a fence does in the core is in <a href="#/sync/fences">What a Fence Does</a>.</li>
</ul>
<p>A memory barrier orders one thread's accesses. It is not a <em>thread</em> barrier, which makes a group of threads wait for each other (<code>pthread_barrier_wait</code>, see <a href="#/barrier">Sense-Reversing Barriers</a>).</p>

<h3 id="sec-loads-stores">A Lock from Loads and Stores</h3>
<p>In principle a lock needs no special instruction. <strong>Peterson's algorithm</strong> (1981) gives two threads mutual exclusion with three shared variables, each of which is only ever loaded or stored:</p>
<pre><code>std::atomic&lt;int&gt; flag[2];   // flag[i] == 1: thread i wants in
std::atomic&lt;int&gt; turn;      // which thread waits if both want in

void peterson_lock(int me) {
    int other = 1 - me;
    flag[me].store(1);                  // I want in
    turn.store(other);                  // but you go first
    // both stores must be visible to the other thread before the loads below read
    while (flag[other].load() &amp;&amp; turn.load() == other)
        ;                               // wait while you want in and have priority
}

void peterson_unlock(int me) {
    flag[me].store(0);
}</code></pre>
<ul>
<li><strong>No contention:</strong> if the other thread doesn't want in, its flag is 0, and this thread walks straight in.</li>
<li><strong>The tie-break:</strong> if both want in, both write <code>turn</code>, and it keeps whichever value was written last. The thread that wrote last gave priority away, so it waits, and the other enters.</li>
<li><strong>Why both can't be inside:</strong> suppose both are, and thread 0 wrote <code>turn</code> last. Then <code>turn</code> is 1 when thread 0 checks it, so thread 0 got in only by reading <code>flag[1] == 0</code>. But thread 1 stored <code>flag[1] = 1</code> before it stored <code>turn</code>, which came before thread 0 stored <code>turn</code>, which came before thread 0 loaded <code>flag[1]</code>. So that load had to return 1, a contradiction.</li>
</ul>
<p>The proof uses one step that the hardware does not provide for free. It assumes that a thread's store is visible to the other thread before that thread's own later load reads memory. A store buffer breaks exactly that. On x86, each thread's <code>flag</code> store can still be in its store buffer when its load of the other thread's flag reads 0 from the cache, and then both threads enter. This is the store-buffering litmus test on <a href="#/consistency/litmus">Memory Consistency Models in Hardware</a>, and Arm and RISC-V allow it too. The fix is a <strong>full fence</strong> between the stores and the loads. The default (<code>seq_cst</code>) <code>store</code> and <code>load</code> above ask for one: GCC on x86-64 compiles each <code>seq_cst</code> store to <code>xchg</code>, which drains the store buffer, and each load to a plain <code>mov</code>. With plain <code>int</code> variables the compiler could also hoist the loads out of the loop or reorder them, so the variables have to be atomics.</p>
<p>Peterson's lock is used for teaching, not in production code:</p>
<ul>
<li>It works only for two threads. Lamport's bakery algorithm and the filter lock extend it to <em>n</em>, but Burns and Lynch (1980) proved that mutual exclusion for <em>n</em> threads from loads and stores needs at least <em>n</em> shared variables, so the lock grows with the thread count.</li>
<li>It still needs a full fence, which on x86 is most of what an uncontended atomic instruction costs. So it saves nothing over an atomic instruction.</li>
<li>It touches three variables on every acquire instead of one lock word.</li>
</ul>

<h3 id="sec-fences">What a Fence Does</h3>
<p>A <strong>fence</strong> (memory barrier) is a rule about visibility. Every memory access of the kinds the fence covers that comes before it in program order must be <em>performed</em> before any access of those kinds after it. Performed means visible to every other core. A store is performed when it writes the coherent L1, not when it retires. A load is performed when its value can no longer change. A full fence (x86 <code>mfence</code>, Arm <code>DMB ISH</code>) covers all loads and stores on both sides. It says nothing about non-memory instructions.</p>
<p>The architecture defines a fence by what other cores can observe, so it is not a rule about when instructions issue or retire. Two common pictures of a fence each get part of it wrong:</p>
<ul>
<li><strong>"It waits until all older instructions retire" is not enough.</strong> A retired store still sits in the store buffer, invisible to other cores, until it writes the L1. A full fence has to wait for the store buffer to drain. If the buffered stores miss in the cache, that can be hundreds of cycles after they retired.</li>
<li><strong>"No younger instruction issues until it retires" asks for more than the rule needs.</strong> Only younger memory accesses are ordered. Arithmetic and branches may run ahead, and so may younger loads, as long as no other core can tell.</li>
</ul>
<p>An out-of-order core can implement a fence in one of two ways:</p>
<ol>
<li><strong>Stall:</strong> younger loads and stores don't access the cache until the fence completes. The fence completes when it is the oldest memory operation and the store buffer is empty.</li>
<li><strong>Speculate:</strong> younger loads execute early and stay in the load queue, which watches for invalidations and evictions of their lines. If none arrives before the fence completes, no other core could have seen the difference, so the loads keep their values. If one does arrive, the load and everything after it is squashed and re-executed (a memory-ordering machine clear). This is the technique of Gharachorloo, Gupta, and Hennessy (1991), described on <a href="#/consistency/impl">Speculating Past the Model</a>. Younger instructions still can't retire past the fence until it completes, so a slow drain still fills the reorder buffer and stalls the core.</li>
</ol>
<p>The fences each ISA offers:</p>
<ul>
<li><strong>x86 <code>mfence</code>:</strong> a full fence. On Skylake, the microcode fix for erratum SKL079 also made it hold back younger non-memory instructions, the way <code>lfence</code> does, so it became slower than a locked instruction. Since Linux 4.15, <code>smp_mb()</code> on x86-64 has been <code>lock addl $0,-4(%rsp)</code>, and GCC 15 compiles <code>std::atomic_thread_fence(std::memory_order_seq_cst)</code> to <code>lock or qword [rsp], 0</code>. Any locked instruction is a full fence.</li>
<li><strong>x86 <code>lfence</code>:</strong> this one does match the issue picture. Intel defines it to execute only after all older instructions have completed locally, and no younger instruction begins execution until it completes. It barely matters for memory ordering, since x86 never reorders loads with loads. Its real uses are stopping speculation, as in Spectre bounds-check fixes, and ordering <code>rdtsc</code>.</li>
<li><strong>x86 <code>sfence</code>:</strong> orders stores against stores. Ordinary x86 stores are already in order, so it matters only for non-temporal stores (<code>movnt*</code>) and write-combining memory.</li>
<li><strong>Arm <code>DMB</code>:</strong> <code>DMB ISH</code> orders all accesses among the cores, <code>DMB ISHLD</code> orders older loads against younger loads and stores, and <code>DMB ISHST</code> orders stores against stores.</li>
<li><strong>Arm <code>DSB</code> and <code>ISB</code>:</strong> <code>DSB</code> waits until older accesses and cache and TLB maintenance have completed, and no younger instruction executes until then. It is needed after a TLB invalidation, not for locking. <code>ISB</code> flushes the pipeline so that younger instructions are fetched again, for example after a system register changes.</li>
<li><strong>One-sided fences:</strong> Arm's <code>LDAR</code> (load-acquire) and <code>STLR</code> (store-release) order only one direction, which is all a lock needs. Acquiring the lock must come before the critical section, and the critical section must come before the release. They are cheaper than a <code>DMB</code>. <code>std::memory_order_acquire</code> and <code>std::memory_order_release</code> map onto them.</li>
</ul>
<p>Hand-written fences are rare. Lock functions and atomics with a memory order already include the fence they need. What fences cost is on <a href="#/consistency/cost">What Fences Cost</a>.</p>

<h3 id="sec-exchange">Atomic Exchange</h3>
<p>Every real lock is built on an atomic <strong>read-modify-write</strong> (RMW) instruction, which reads a location and writes it with no other core's write in between. The simplest one is <strong>atomic exchange</strong>, also called swap. It writes a new value to a memory location and returns the value the location held, in one indivisible step:</p>
<pre><code>// x.exchange(desired), done as one indivisible step
int old = x;
x = desired;
return old;</code></pre>
<p>It is called an exchange because the two values trade places. In <code>xchg eax, [rdi]</code>, the register gets the old memory value and memory gets the old register value. A thread that exchanges 1 into a free lock word and gets 0 back knows it was the one that took the lock. Every other thread's exchange happened either before its own, so this thread would have gotten 1, or after, so the other thread gets 1.</p>
<ul>
<li><strong>x86-64:</strong> <code>xchg</code> with a memory operand is always atomic. The Intel SDM says the processor's locking protocol applies "regardless of the presence or absence of the LOCK prefix." The other RMW instructions need the prefix: <code>lock cmpxchg</code>, <code>lock xadd</code>, <code>lock add</code>, <code>lock bts</code>. Every locked instruction, <code>xchg</code> included, is also a full fence.</li>
<li><strong>Arm64:</strong> load-exclusive and store-exclusive (<code>LDXR</code> and <code>STXR</code>), where the store fails and the loop retries if another core wrote the line in between. Armv8.1 added the LSE atomics (<code>CAS</code>, <code>SWP</code>, <code>LDADD</code>), single instructions that some implementations can execute at the shared cache or interconnect instead of pulling the line into the core.</li>
<li><strong>RISC-V:</strong> load-reserved and store-conditional (<code>LR</code> and <code>SC</code>) and the atomic memory operations (<code>AMOSWAP</code>, <code>AMOADD</code>) of the A extension.</li>
</ul>

<h3 id="sec-locked-rmw">Inside a Locked Instruction</h3>
<p>Modern x86 cores (since the P6) execute <code>xchg</code> with memory as a <strong>cache lock</strong>, in four steps:</p>
<ol>
<li><strong>Drain:</strong> wait until every older store has left the store buffer. This is what makes every locked instruction a full fence.</li>
<li><strong>Own the line:</strong> the load half needs the line in E or M. If the line is in this core's L1 in one of those states, it goes straight on. Otherwise it sends a read-for-ownership (RFO), which invalidates every other copy.</li>
<li><strong>Lock the line:</strong> the core marks the line locked in its L1 and reads the old value.</li>
<li><strong>Write and unlock:</strong> the store half writes the new value into the L1, and only then is the line unlocked.</li>
</ol>
<p><strong>Why the line ends in Modified.</strong> Under MESI, a core may write a line only while it holds it exclusively, in E or M. An S copy can't be written, because other caches hold copies that would go stale. So the RMW starts by owning the line, and it may own it clean, in E, for example a lock word no other core has read yet. But the store half writes it. A clean line must match memory and may be dropped without a writeback, and this one no longer matches, so it becomes M. The hardware doesn't check whether the value actually changed:</p>
<ul>
<li>Exchanging 1 into a lock that already holds 1 still takes ownership and leaves the line M.</li>
<li><code>lock cmpxchg</code> writes even when the comparison fails. The SDM says the destination "receives a write cycle without regard to the result of the comparison," and on failure it writes back the old value.</li>
</ul>
<p>That is why a spinning test-and-set and a failed compare-and-swap both pull the line away from every other core.</p>
<p><strong>Holding off snoops.</strong> Between the read in step 3 and the write in step 4, another core may send a snoop for the line: an RFO because it wants to write, or a read. A cache normally answers a snoop at once, giving up or downgrading its copy. If it did that here, the other core could write between this core's read and write, and the exchange would no longer be atomic. So while the line is locked, the core <em>holds off snoops</em> to it. It delays its answer, so the request waits or the interconnect retries it, until the store has written the L1. Then it answers, with the new value. To every other core, the read and the write happened at the same instant.</p>
<ul>
<li><strong>The hold is short:</strong> it covers the read-to-write window of one instruction, a few cycles, after the line is already owned. Other cores see a small delay, never a deadlock.</li>
<li><strong>One line only:</strong> a locked access that spans two cache lines (a <strong>split lock</strong>) or touches uncacheable memory can't use the cache lock. The core falls back to a <strong>bus lock</strong>, which stalls every core's memory traffic for the duration. Since Linux 5.7, <code>split_lock_detect</code> can warn about or kill a process that does this.</li>
</ul>
<p>LL/SC works differently and never holds off snoops. The load-exclusive sets a reservation (Arm's exclusive monitor) on the line, snoops are answered normally, and if another core takes the line, the reservation is cleared and the store-exclusive fails. Atomicity costs a retry instead of a delay. Arm's LSE atomics can instead be sent to wherever the line lives ("far atomics"), which avoids moving a contended line at all.</p>

<h3 id="sec-cas">Compare-and-Swap</h3>
<p><strong>Compare-and-swap</strong> (CAS, called compare-exchange in C and C++) writes a new value only if the location still holds the value the thread expects:</p>
<pre><code>// x.compare_exchange_strong(expected, desired), as one indivisible step
if (x == expected) {
    x = desired;            // still what we saw: install ours
    return true;
}
expected = x;               // someone changed it: report the current value
return false;</code></pre>
<p>On x86, <code>lock cmpxchg [mem], reg</code> compares <code>eax</code> with memory. If they are equal it stores <code>reg</code>, otherwise it loads memory into <code>eax</code>, and the zero flag says which happened. Arm has the LSE <code>CAS</code>, or on Armv8.0 a loop of <code>LDAXR</code>, compare, and <code>STLXR</code>.</p>
<p><strong>Why CAS is enough for anything.</strong> CAS makes a write conditional on nothing having changed since the thread looked. That gives one recipe for any atomic update of any shared state:</p>
<ol>
<li>Read the current value.</li>
<li>Compute the new value privately, with any function at all.</li>
<li>Install it with CAS, which succeeds only if the value is still the one read in step 1.</li>
<li>If the CAS fails, start again from the value it returned.</li>
</ol>
<pre><code>int old = x.load();
int desired;
do {
    desired = f(old);       // any function of the old value
} while (!x.compare_exchange_weak(old, desired));   // on failure, old is refreshed</code></pre>
<p>For a structure bigger than a word, the shared word is a pointer. The thread builds a new node or copy privately and uses CAS to swing the pointer. A lock is the special case <code>CAS(lock, 0, 1)</code>.</p>
<p>Herlihy (1991) made this precise with the <strong>consensus number</strong> of a primitive: the most threads for which it can solve consensus (every thread proposes a value and all must agree on one of them) wait-free, so no thread ever waits for another. He also proved that a primitive with consensus number <em>n</em> can implement every concurrent object wait-free for <em>n</em> threads.</p>
<div class="tbl"><table>
<tr><th>Primitive</th><th>Consensus number</th></tr>
<tr><td>Loads and stores</td><td>1</td></tr>
<tr><td>Test-and-set, exchange, fetch-and-add</td><td>2</td></tr>
<tr><td>Compare-and-swap, LL/SC</td><td>&infin;</td></tr>
</table></div>
<p>So with CAS, every object has a wait-free implementation for any number of threads, and lock-free ones follow too. With exchange or fetch-and-add alone, some objects have no wait-free implementation once there are three or more threads. The intuition is that exchange writes unconditionally. It can overwrite a value another thread installed a moment ago, and the thread learns what it destroyed only afterward. CAS checks first. Any lock, on the other hand, needs only exchange, since mutual exclusion lets a waiting thread wait.</p>
<p>Two details of using CAS:</p>
<ul>
<li><strong>Strong and weak:</strong> a weak CAS may fail even when the values match, which happens on LL/SC machines when the reservation is lost to an interrupt or an eviction. Inside a retry loop that costs nothing, so loops use the weak form. On x86 both forms compile to <code>lock cmpxchg</code>.</li>
<li><strong>The ABA problem:</strong> CAS compares values, not history. Suppose a thread reads <code>top = A</code> with <code>A-&gt;next = B</code> and is delayed. Meanwhile other threads pop A, pop B, and push A back. The CAS from A to B then succeeds and installs B, which was already popped. The fixes are a version counter next to the pointer, updated with a double-width CAS (<code>cmpxchg16b</code>, Arm <code>CASP</code>), safe memory reclamation (hazard pointers, epochs, or <a href="#/lock-hazards/read-mostly">RCU</a>), or LL/SC, whose store fails after any intervening write, even one that restored the old value.</li>
</ul>

<h3 id="sec-lock-free">Lock-Free Structures</h3>
<p>A data structure is <strong>lock-free</strong> if, while threads are operating on it, some thread always completes its operation in a finite number of its own steps, no matter how the others are delayed, descheduled, or killed. The definition is about progress, not about which instructions the code uses. A structure guarded by a spinlock is not lock-free, because if the holder is descheduled, no thread completes anything. Progress guarantees, from weakest to strongest:</p>
<ul>
<li><strong>Blocking:</strong> one stalled thread can stop all the others. Every lock is blocking.</li>
<li><strong>Obstruction-free:</strong> a thread completes if it runs alone for long enough.</li>
<li><strong>Lock-free:</strong> some thread always completes. One thread can still starve if others keep winning.</li>
<li><strong>Wait-free:</strong> every thread completes in a bounded number of its own steps.</li>
</ul>
<p>The standard example is Treiber's stack (IBM, 1986), a linked list whose head is changed only by CAS:</p>
<pre><code>struct Node { Node *next; int val; };
std::atomic&lt;Node *&gt; top{nullptr};

void push(Node *n) {
    Node *old = top.load(std::memory_order_relaxed);
    do {
        n-&gt;next = old;                    // link to the top we saw
    } while (!top.compare_exchange_weak(old, n,
                 std::memory_order_release, std::memory_order_relaxed));
}

Node *pop() {
    Node *old = top.load(std::memory_order_acquire);
    while (old &amp;&amp; !top.compare_exchange_weak(old, old-&gt;next,
                 std::memory_order_acquire, std::memory_order_acquire))
        ;                                 // old now holds the new top: retry
    return old;
}</code></pre>
<p>It is lock-free because a CAS on <code>top</code> fails only if another thread's CAS on <code>top</code> succeeded in between. Each failure means someone else finished an operation, so the structure as a whole always makes progress. No thread ever waits for a particular other thread.</p>
<ul>
<li><strong>What it buys:</strong> there is no holder to deschedule, so there is no lock-holder preemption, priority inversion, or deadlock, and the structure can be used from signal and interrupt handlers. Linux's <code>llist</code> (a lock-less list used for deferred work), DPDK's <code>rte_ring</code>, and the Michael and Scott queue (1996) behind Java's <code>ConcurrentLinkedQueue</code> are all lock-free.</li>
<li><strong>What it doesn't buy:</strong> speed under contention. Every thread still does an RMW on one head line, so throughput is still bounded by line transfers, as with a lock, and failed CAS attempts add more transfers.</li>
<li><strong>The hard part is freeing memory:</strong> <code>pop</code> reads <code>old-&gt;next</code>, and another thread may already have popped and freed <code>old</code>. That is a use-after-free as well as the ABA problem above. Real implementations free nodes only through hazard pointers, epochs, or RCU.</li>
</ul>

<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Section 5.5 (synchronization) · Peterson, "Myths About the Mutual Exclusion Problem," Information Processing Letters 1981 · Burns and Lynch, "Mutual Exclusion Using Indivisible Reads and Writes," Allerton 1980 · Gharachorloo, Gupta, and Hennessy, "Two Techniques to Enhance the Performance of Memory Consistency Models," ICPP 1991 · Herlihy, "Wait-Free Synchronization," ACM TOPLAS 1991 · Treiber, "Systems Programming: Coping with Parallelism," IBM RJ 5118, 1986 · Michael and Scott, "Simple, Fast, and Practical Non-Blocking and Blocking Concurrent Queue Algorithms," PODC 1996 · Intel 64 and IA-32 Architectures Software Developer's Manual, Volume 2 (<code>XCHG</code>, <code>CMPXCHG</code>, <code>LFENCE</code>, <code>MFENCE</code>) and Volume 3 ("Locked Atomic Operations") · Arm Architecture Reference Manual for A-profile (memory barriers) · IBM System/360 Principles of Operation (<code>TS</code>) · ISO/IEC 9899:2018 (C17), Sections 5.1.2.4 (data races) and 7.26.4 (mutex functions) · POSIX.1-2017, Base Definitions, Section 4.12, "Memory Synchronization" · Arpaci-Dusseau and Arpaci-Dusseau, <em>Operating Systems: Three Easy Pieces</em>, Chapter 28 (locks)</p>`,
  practice: {
    guided: [
      {
        q: `<p>Find an execution of Peterson's lock without a fence on x86 in which both threads enter the critical section.</p><p>Given:</p><ul><li>Thread 0 runs on core 0 and thread 1 on core 1 of an x86-64 machine.</li><li>The lock is the <code>peterson_lock</code> on this page, but every store and load is relaxed (a plain <code>mov</code>), and there is no fence.</li><li>At the start, <code>flag[0] = flag[1] = 0</code> and <code>turn = 0</code>, all in both cores' caches.</li><li>Each core has a FIFO store buffer. A load first checks its own core's store buffer, then reads the cache.</li><li>Both threads call <code>peterson_lock</code> at about the same time.</li></ul><p>Then say what one fence per thread changes.</p>`,
        a: `<ol class="steps"><li><strong>Both cores buffer their stores.</strong> Thread 0 stores <code>flag[0] = 1</code> and <code>turn = 1</code>, and both sit in core 0's store buffer. Thread 1 stores <code>flag[1] = 1</code> and <code>turn = 0</code>, and both sit in core 1's store buffer. Retiring a store puts it in the buffer, so nothing waits.</li><li><strong>Thread 0 loads <code>flag[1]</code>.</strong> Core 0's buffer has no store to <code>flag[1]</code>, so the load reads the cache and gets 0. The <code>&amp;&amp;</code> short-circuits, <code>turn</code> is never read, and thread 0 enters.</li><li><strong>Thread 1 loads <code>flag[0]</code>.</strong> Core 0's store to <code>flag[0]</code> is still in core 0's buffer, so core 1's cache still holds 0. Thread 1 enters as well.</li><li><strong>Both are inside.</strong> The buffers drain later, and <code>turn</code> ends up holding whichever store reached the cache last, but no thread reads it again. Each thread read the other's flag before the other's store was visible, which is the store-buffering outcome TSO allows.</li><li><strong>With a full fence after the <code>turn</code> store</strong> (<code>mfence</code>, or a <code>seq_cst</code> store compiled to <code>xchg</code>), each thread's flag store is visible before it loads the other's flag. Whichever thread loads second must see the other's flag at 1, so it checks <code>turn</code>. <code>turn</code> holds the value written last, and only one thread can be the one that wrote last, so only that thread waits.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Can a lock and unlock of a mutex stand in for a full fence? Decide whether <code>r0 = r1 = 0</code> is possible in each case below.</p><p>Given:</p><ul><li><code>std::atomic&lt;int&gt; x, y</code> both start at 0, and every access to them is <code>std::memory_order_relaxed</code>.</li><li>Thread 0 runs <code>x.store(1, relaxed); A.lock(); A.unlock(); r0 = y.load(relaxed);</code></li><li>Thread 1 runs <code>y.store(1, relaxed); B.lock(); B.unlock(); r1 = x.load(relaxed);</code></li><li>Case 1: <code>A</code> and <code>B</code> are the same mutex.</li><li>Case 2: <code>A</code> and <code>B</code> are different mutexes.</li><li>The mutexes are <code>std::mutex</code> on Linux with glibc, and the code runs on an x86-64 machine and on an Arm64 machine with LSE atomics.</li></ul>`,
        a: `<ol><li><strong>Case 1 is impossible.</strong> One thread takes the mutex first, say thread 0. Its unlock synchronizes-with thread 1's lock, so the store to <code>x</code>, which comes before thread 0's unlock, happens before the load into <code>r1</code>, which comes after thread 1's lock. Thread 1 must read 1. If thread 1 goes first, thread 0 reads <code>y = 1</code> the same way. On any machine, one of the two loads sees 1.</li><li><strong>Case 2 is allowed by the C++ memory model.</strong> Different mutexes create no edge between the threads. Within each thread, the store to <code>x</code> may sink below the acquire <code>lock()</code> and the load of <code>y</code> may rise above the release <code>unlock()</code>, so the load can be performed before the store. That is the store-buffering pattern, and the language permits <code>r0 = r1 = 0</code>.</li><li><strong>On x86 it won't happen with glibc.</strong> The lock is a <code>lock cmpxchg</code> and the unlock an <code>xchg</code>, and each locked instruction drains the store buffer before the later load reads. The outcome is allowed but not produced, so code that relies on it works by accident on x86.</li><li><strong>On Arm64 it can happen.</strong> The lock is a <code>casa</code>, which only keeps later accesses below it, and the unlock a <code>swpl</code>, which only keeps earlier accesses above it. The <code>str</code> of <code>x</code> and the later <code>ldr</code> of <code>y</code> are not ordered by either, so each load can read 0 while the other core's store is still in its store buffer.</li><li><strong>The fix</strong> for code that needs the ordering without a shared lock is a <code>std::atomic_thread_fence(std::memory_order_seq_cst)</code> between the store and the load, or <code>seq_cst</code> accesses to <code>x</code> and <code>y</code>.</li></ol>`
      },
      {
        q: `<p>A colleague proposes a Treiber stack push without CAS, using a single exchange. Is the stack still lock-free?</p><pre><code>void push(Node *n) {
    Node *old = top.exchange(n);
    n-&gt;next = old;
}</code></pre><p>Given:</p><ul><li><code>pop</code> is unchanged from this page and still uses CAS.</li><li>Nodes are never freed, so memory reclamation and ABA are not the issue.</li><li>Any thread can be descheduled between any two of its instructions.</li></ul><p>Then explain what this says about exchange versus CAS.</p>`,
        a: `<ol><li><strong>Concurrent pushes are fine.</strong> Each exchange returns the previous top and installs its node, so two pushers chain correctly: if pusher 1 swaps in <code>n1</code> over <code>A</code> and pusher 2 swaps in <code>n2</code> over <code>n1</code>, they then set <code>n2-&gt;next = n1</code> and <code>n1-&gt;next = A</code>. Each push is one exchange plus one store, so push alone is even wait-free.</li><li><strong>Pop sees a half-built node.</strong> Between the exchange and <code>n-&gt;next = old</code>, <code>top</code> points to <code>n</code>, whose <code>next</code> field is not set yet. A <code>pop</code> in that window reads garbage from <code>n-&gt;next</code> and CASes it into <code>top</code>, which loses every node below <code>n</code> or installs a wild pointer.</li><li><strong>The only fix is to wait.</strong> The pusher can set <code>n-&gt;next</code> to a reserved "not yet linked" value before the exchange, and <code>pop</code> can spin until it changes. But if the pusher is descheduled between its two instructions, every popper spins until it runs again. One stalled thread blocks all the others, so the stack is no longer lock-free.</li><li><strong>Why CAS avoids this.</strong> With CAS, the pusher sets <code>n-&gt;next</code> first and publishes <code>n</code> only if <code>top</code> is still the value it linked to. The node is complete before any other thread can see it. Exchange publishes unconditionally, so the pusher has to publish first and finish linking afterward. This is the consensus-number gap on this page in practice: exchange can build a lock, but not every lock-free structure.</li></ol>`
      }
    ]
  }
},

{
  id: "spinlocks-futex",
  region: "task",
  title: "Spinlocks and the Futex",
  sections: [
    { id: "spinlocks", label: "Spinlocks and Coherence Traffic" },
    { id: "kernel-spinlocks", label: "Spinlocks in the Kernel" },
    { id: "futex", label: "Sleeping Locks and the Futex" },
    { id: "mutex-atomics", label: "The Atomic Calls in the Mutex" },
    { id: "futex-kernel", label: "Inside the Futex System Call" },
    { id: "pthread-mutex", label: "From std::mutex to the Futex" }
  ],
  body: `
<p>This page turns the atomic instructions from <a href="#/sync">Locks and Atomic Instructions</a> into the locks real code uses. It starts with spinlocks and the coherence traffic their waiters cause, the ticket and MCS locks that tame that traffic, and how the Linux kernel uses spinlocks. Then it moves to sleeping locks: how a user-space mutex parks its waiters with the futex system call, the atomic calls inside that mutex, what the kernel does on a futex wait and wake, and how <code>std::mutex</code> reaches the futex through glibc. <a href="#/context-switch">Context Switching</a> covers what blocking costs, and <a href="#/lock-hazards">Lock Alternatives, Hazards, and Costs</a> covers when to spin and when to sleep. Main sources: Herlihy and Shavit's <em>The Art of Multiprocessor Programming</em> (chapter 7), Anderson's study of spin lock alternatives, Mellor-Crummey and Scott's MCS lock paper, and Ulrich Drepper's "Futexes Are Tricky."</p>

<h3 id="sec-spinlocks">Spinlocks and Coherence Traffic</h3>
<p>A <strong>spinlock</strong> waits by looping until the lock is free. The simplest one loops on <strong>test-and-set</strong>, an RMW that sets a word to 1 and returns its old value. The name comes from the IBM System/360's <code>TS</code> instruction (1964), which tested a byte, setting the condition code from its leftmost bit, and set the whole byte to ones, in one indivisible storage access. Today it is an exchange of 1 (x86 <code>xchg</code>, Arm <code>SWP</code>, RISC-V <code>AMOSWAP</code>), and C++ exposes it as <code>std::atomic_flag::test_and_set</code>:</p>
<pre><code>// flag.test_and_set(), as one indivisible step
bool old = flag;
flag = true;
return old;                 // false: the lock was free, and now it is ours</code></pre>
<pre><code>#include &lt;atomic&gt;
#include &lt;immintrin.h&gt;      // _mm_pause

std::atomic_flag lk;        // clear (unlocked) when default-constructed, since C++20

void tas_lock(std::atomic_flag &amp;l) {
    while (l.test_and_set(std::memory_order_acquire))
        _mm_pause();        // got true back: someone holds it
}

void tas_unlock(std::atomic_flag &amp;l) {
    l.clear(std::memory_order_release);
}</code></pre>
<p>GCC compiles the test-and-set to <code>mov eax, 1</code> and <code>xchg al, [lk]</code>, and the clear to a plain byte store. The acquire and the release are the lock's two one-way barriers from <a href="#/sync/mutex">What a Mutex Guarantees</a>.</p>
<p>Each exchange is a write, so each one takes the line in the modified state and invalidates every other copy, even when it writes the 1 that was already there (see <a href="#/sync/locked-rmw">Inside a Locked Instruction</a>). With several waiters, the lock's line moves from core to core on every iteration, and the holder's release has to win the line back from them. <strong>Test-and-test-and-set</strong> fixes the steady state by spinning on a plain load:</p>
<pre><code>void lock(std::atomic&lt;int&gt; &amp;l) {
    for (;;) {
        if (!l.exchange(1, std::memory_order_acquire))
            return;                       // was 0: we hold it
        while (l.load(std::memory_order_relaxed))
            _mm_pause();                  // spin on a shared copy in our own L1
    }
}

void unlock(std::atomic&lt;int&gt; &amp;l) {
    l.store(0, std::memory_order_release);
}</code></pre>
<p>While the lock is held, every waiter hits in its own L1 on a shared copy, so spinning causes no traffic. The trouble is the release. The holder's store invalidates every copy, every waiter misses and reads the line again, all of them see 0, and all of them try the exchange. One wins, and the rest fail but still take the line in the modified state, one after another. A single handoff costs a burst of coherence transactions that grows with the number of waiters, all serialized on one line (Anderson, 1990).</p>
<p>Three designs bound that burst:</p>
<ul>
<li><strong>Backoff:</strong> a waiter that fails waits a random, growing time before trying again. This cuts the traffic but leaves the lock idle while everyone is backing off.</li>
<li><strong>Ticket lock:</strong> an atomic increment of <code>next_ticket</code> hands each arriving thread a number, and the thread spins until <code>now_serving</code> equals it. The release increments <code>now_serving</code>. It is FIFO, and only the next owner sees its number, but the release still invalidates every waiter's copy, and the next owner's re-read waits in line with all the others. Linux on x86 used ticket spinlocks from 2.6.25 to 4.1.</li>
<li><strong>Queue lock (MCS):</strong> each waiter spins on a flag in its own node, in its own cache line, and the nodes form a queue. The lock word is just a pointer to the tail.</li>
</ul>
<pre><code>struct McsNode {
    std::atomic&lt;McsNode *&gt; next;
    std::atomic&lt;int&gt; locked;
};

void mcs_lock(std::atomic&lt;McsNode *&gt; &amp;tail, McsNode *me) {
    me-&gt;next.store(nullptr);
    me-&gt;locked.store(1);
    McsNode *prev = tail.exchange(me);    // join the queue
    if (prev) {
        prev-&gt;next.store(me);
        while (me-&gt;locked.load())
            _mm_pause();                  // nobody else touches this line
    }
}

void mcs_unlock(std::atomic&lt;McsNode *&gt; &amp;tail, McsNode *me) {
    McsNode *next = me-&gt;next.load();
    if (!next) {
        McsNode *expect = me;
        if (tail.compare_exchange_strong(expect, nullptr))
            return;                       // no one was waiting
        while (!(next = me-&gt;next.load()))
            ;                             // a successor is still linking in
    }
    next-&gt;locked.store(0);                // hand off to exactly one waiter
}</code></pre>
<p>An MCS handoff costs two line transfers no matter how many threads wait: the releaser's store pulls the successor's flag line over, and the successor's next load pulls it back. Linux's <strong>qspinlock</strong> (x86 since 4.2) packs this into a 4-byte word: a locked byte, a pending bit, and a tail that names a CPU and one of its four per-CPU MCS nodes (one each for task, softirq, hardirq, and NMI context). The first waiter spins on the word itself with the pending bit set, and only the third and later contenders queue on MCS nodes, so the common case of light contention never touches a node.</p>
<p>Two hardware details shape every spin loop:</p>
<ul>
<li><strong>Pause:</strong> x86's <code>pause</code> tells the core it is spinning. It avoids a memory-order machine clear when the line finally changes, saves power, and on an SMT core gives the sibling thread the execution resources. Its latency is about 140 cycles on Skylake server cores, up from about 10 on earlier ones, so a loop tuned in iterations behaves very differently across generations.</li>
<li><strong>Wait for event:</strong> Arm64 spinners pair a load-exclusive with <code>WFE</code>, which sleeps the core until the monitored line is written. Recent x86 cores offer <code>UMONITOR</code> and <code>UMWAIT</code> for the same purpose.</li>
</ul>

<h3 id="sec-kernel-spinlocks">Spinlocks in the Kernel</h3>
<p>The kernel uses spinlocks to protect data touched for short stretches, often from interrupt handlers, where sleeping is not allowed. Two rules follow from what can interrupt the holder:</p>
<ul>
<li><strong>Taking a spinlock disables preemption.</strong> If the holder were preempted, every other CPU that wants the lock would spin for the holder's whole time away. <code>spin_lock</code> raises the per-thread preemption count, which is also why the kernel may not reach a preemption point while holding a spinlock (see <a href="#/context-switch/preemption">Preemption Points</a>), and why sleeping while holding one is a bug ("scheduling while atomic").</li>
<li><strong>Data shared with an interrupt handler needs interrupts disabled.</strong> If code holding the lock is interrupted on its own CPU and the handler tries to take the same lock, the handler spins forever: the holder cannot run again until the handler returns. <code>spin_lock_irqsave</code> disables local interrupts for the critical section, and <code>spin_lock_bh</code> does the same for softirqs.</li>
</ul>
<p>Linux checks these rules at runtime with <strong>lockdep</strong>, which records every lock class's context and reports a lock that is taken both in an interrupt handler and elsewhere with interrupts enabled, before it has ever deadlocked. Under PREEMPT_RT, merged into mainline in 6.12, most <code>spinlock_t</code> locks become sleeping locks with priority inheritance and interrupt handlers run in threads, so only <code>raw_spinlock_t</code> still spins. That trades some throughput for bounded latency.</p>
<p>Virtualization adds one more problem: <strong>lock-holder preemption</strong>. The guest kernel disabled preemption, but the hypervisor can still deschedule the vCPU that holds the lock, and the other vCPUs spin for the rest of its host time slice. Intel's pause-loop exiting and AMD's pause filter count <code>pause</code> instructions and force a VM exit when a vCPU spins too long, and paravirtual qspinlocks let a waiting vCPU halt until the holder kicks it (see <a href="#/virtualization/vm-exits">VM Exits and Their Cost</a>).</p>

<h3 id="sec-futex">Sleeping Locks and the Futex</h3>
<p>Spinning wastes the waiter's core, which is fine for waits shorter than a context switch and wasteful for anything longer. A <strong>sleeping lock</strong> (mutex) blocks the waiter instead, but asking the kernel on every lock and unlock would cost a system call even when no one else wants the lock, which is almost always. The <strong>futex</strong> ("fast user-space mutex," Linux 2.6) splits the work: the lock word lives in user memory and the uncontended path is a single atomic instruction, and the kernel is involved only when a thread must sleep or wake one. It offers two basic operations on a 32-bit word:</p>
<ul>
<li><strong><code>FUTEX_WAIT(addr, val)</code>:</strong> sleep, but only if <code>*addr</code> still equals <code>val</code>. The kernel does the check and the sleep atomically with respect to a wake, which is what prevents a <strong>lost wakeup</strong> (see <a href="#/spinlocks-futex/futex-kernel">Inside the Futex System Call</a>).</li>
<li><strong><code>FUTEX_WAKE(addr, n)</code>:</strong> wake up to <code>n</code> threads sleeping on <code>addr</code>.</li>
</ul>
<p>Drepper's mutex encodes three states in the word: 0 for unlocked, 1 for locked with no waiters, and 2 for locked with possible waiters. Only state 2 makes the unlock call into the kernel. glibc has no wrapper for the futex system call, so the two helpers call it through <code>syscall</code>:</p>
<pre><code>#include &lt;atomic&gt;
#include &lt;linux/futex.h&gt;       // FUTEX_WAIT_PRIVATE, FUTEX_WAKE_PRIVATE
#include &lt;sys/syscall.h&gt;       // SYS_futex
#include &lt;unistd.h&gt;            // syscall

static_assert(sizeof(std::atomic&lt;int&gt;) == 4 &amp;&amp; std::atomic&lt;int&gt;::is_always_lock_free);

void futex_wait(std::atomic&lt;int&gt; &amp;m, int val) {   // sleep if m == val
    syscall(SYS_futex, &amp;m, FUTEX_WAIT_PRIVATE, val, nullptr, nullptr, 0);
}

void futex_wake(std::atomic&lt;int&gt; &amp;m, int n) {     // wake up to n sleepers
    syscall(SYS_futex, &amp;m, FUTEX_WAKE_PRIVATE, n, nullptr, nullptr, 0);
}

void mutex_lock(std::atomic&lt;int&gt; &amp;m) {
    int c = 0;
    if (m.compare_exchange_strong(c, 1,
            std::memory_order_acquire, std::memory_order_relaxed))
        return;                           // fast path: 0 -&gt; 1, no system call
    if (c != 2)
        c = m.exchange(2, std::memory_order_acquire);   // announce a waiter
    while (c != 0) {
        futex_wait(m, 2);                 // sleep while the word is still 2
        c = m.exchange(2, std::memory_order_acquire);
    }
}

void mutex_unlock(std::atomic&lt;int&gt; &amp;m) {
    if (m.fetch_sub(1, std::memory_order_release) != 1) {
        // it was 2: someone may be asleep
        m.store(0, std::memory_order_release);
        futex_wake(m, 1);
    }
}</code></pre>
<p>A thread that wakes sets the word back to 2, not 1, because it cannot know whether others are still asleep. The cost is an occasional wake call with no one to wake. Two states would not be enough: with only 0 and 1, <code>unlock</code> could not tell whether anyone sleeps, and it would have to call <code>FUTEX_WAKE</code> on every unlock, which is the system call the futex exists to avoid. Windows offers the same split through <code>WaitOnAddress</code> and <code>WakeByAddressSingle</code>, which its slim reader-writer locks use.</p>
<p>Most mutexes also spin briefly before sleeping. The kernel's own <code>mutex</code> spins as long as the owner is running on another CPU, since the owner is then likely to release soon, and sleeps as soon as the owner is not running. glibc offers the same idea as <code>PTHREAD_MUTEX_ADAPTIVE_NP</code>.</p>

<h3 id="sec-mutex-atomics">The Atomic Calls in the Mutex</h3>
<p>Every line of the mutex above that touches the word is a member function of <code>std::atomic&lt;int&gt;</code>. Each one has a C twin on <a href="#/c11-atomics">The C11 Atomics API</a>, which lists every operation's legal memory orders: <code>m.load(o)</code> is <code>atomic_load_explicit(&amp;m, o)</code>, <code>m.fetch_sub(1, o)</code> is <code>atomic_fetch_sub_explicit(&amp;m, 1, o)</code>, and so on. Here is what each call does in this mutex and why it has the arguments it has.</p>
<ul>
<li><strong><code>std::atomic&lt;int&gt;</code></strong> is an <code>int</code> whose every access is an atomic operation. Plain <code>int</code> would make the threads' concurrent accesses a data race. Every member function takes an optional memory order, and leaving it out means <code>std::memory_order_seq_cst</code>. So do the operators: <code>m = 0</code>, <code>m++</code>, and reading <code>m</code> are all <code>seq_cst</code> operations. It can't be copied, since a copy couldn't be atomic. On x86-64 and Arm64 it is 4 bytes, 4-byte aligned, and always lock-free, which is what the <code>static_assert</code> checks. That makes it the same 32-bit word the kernel reads as a <code>u32</code> when <code>futex_wait</code> passes <code>&amp;m</code>.</li>
<li><strong><code>m.compare_exchange_strong(c, 1, std::memory_order_acquire, std::memory_order_relaxed)</code></strong> is the compare-and-swap from <a href="#/sync/cas">Compare-and-Swap</a>, applied to <code>m</code> itself. The arguments, in order:
<ol>
<li><code>c</code>: the expected value, 0 here (unlocked). It is taken by reference (<code>int &amp;</code>) because it is in-out: on failure the call writes the word's current value into <code>c</code>, so the next line already knows whether the word was 1 or 2 without loading it again. C passes the same argument as a pointer.</li>
<li><code>1</code>: the desired value, stored only if the word still equals <code>c</code>.</li>
<li><code>std::memory_order_acquire</code>: the success order. Taking the lock is the acquire half of the happens-before edge.</li>
<li><code>std::memory_order_relaxed</code>: the failure order. A failed CAS stores nothing and takes no lock, so it needs no ordering. The lock is taken later by an acquire exchange.</li>
</ol>
It returns <code>true</code> if it stored. It uses the strong form because it is a single attempt, not a loop. A weak CAS could fail spuriously on an LL/SC machine with the word still 0, and the thread would then take the slow path, exchange in 2, get 0 back, and own the lock with the word at 2. That is still correct, but its unlock would make a <code>FUTEX_WAKE</code> call for nobody. On x86 it compiles to <code>lock cmpxchg</code>, on Arm64 with LSE to <code>casa</code>.</li>
<li><strong><code>m.exchange(2, std::memory_order_acquire)</code></strong> stores 2 unconditionally and returns the old value. One instruction both announces "there is a waiter" and tries to take the lock: if the old value was 0, the lock was free and this thread now owns it, which is why the order is acquire. An unconditional store is what the slow path wants, so there is no need for a CAS loop. It compiles to <code>xchg</code>, or <code>swpa</code> with LSE.</li>
<li><strong><code>m.fetch_sub(1, std::memory_order_release)</code></strong> subtracts 1 and returns the value <em>before</em> the subtraction. A result of 1 means the word was "locked, no waiters" and is now 0, so the unlock is done with no system call. A result of 2 means there may be sleepers, and the word is left at 1 for a moment, still locked. It is a release because on the fast path it is the store that frees the lock. It compiles to <code>lock xadd</code> (or <code>lock sub</code> when the result is unused), or <code>ldaddl</code> with LSE. Unlike <code>m--</code>, it lets the caller pick the order.</li>
<li><strong><code>m.store(0, std::memory_order_release)</code></strong> frees the lock on the slow path. It must be a release too: the next owner gets the lock by reading this 0, and the release is what makes the critical section's writes visible to it. A relaxed store here would break the edge, because a release sequence continues only through read-modify-writes, so the earlier <code>fetch_sub</code>'s release doesn't carry over to a plain store. On x86 it is a plain <code>mov</code>, on Arm64 <code>stlr</code>.</li>
</ul>
<p>The pattern is the general one: the operation that takes the lock is an acquire, the one that frees it is a release, and the attempts that take or free nothing are relaxed. That is the whole implementation of the barrier described in <a href="#/sync/mutex">What a Mutex Guarantees</a>.</p>

<h3 id="sec-futex-kernel">Inside the Futex System Call</h3>
<p>The system call is <code>long syscall(SYS_futex, uint32_t *uaddr, int futex_op, uint32_t val, const struct timespec *timeout, uint32_t *uaddr2, uint32_t val3)</code>. Only the first four arguments matter for wait and wake:</p>
<ul>
<li><strong><code>uaddr</code>:</strong> the address of the 32-bit word, which must be 4-byte aligned.</li>
<li><strong><code>futex_op</code>:</strong> the operation, such as <code>FUTEX_WAIT</code> or <code>FUTEX_WAKE</code>. The <code>_PRIVATE</code> forms add <code>FUTEX_PRIVATE_FLAG</code>, which promises the word is not shared with another process, so the kernel can key it by address space and virtual address without looking up the backing page.</li>
<li><strong><code>val</code>:</strong> for a wait, the value the word must still hold for the thread to sleep. For a wake, the most threads to wake.</li>
<li><strong><code>timeout</code>:</strong> for a wait, a relative timeout, or a null pointer to wait forever. <code>pthread_mutex_timedlock</code> uses it.</li>
</ul>
<p><code>FUTEX_WAIT</code> runs these steps in the kernel:</p>
<ol>
<li><strong>Find the bucket:</strong> hash the futex key (address space and virtual address for a private futex, or backing page and offset for a shared one, which is how two processes share a lock in a <code>MAP_SHARED</code> region) into a global table of hash buckets. Each bucket holds a spinlock and a priority-sorted list of waiters.</li>
<li><strong>Lock the bucket</strong> and read <code>*uaddr</code> from user memory.</li>
<li><strong>Re-check the value:</strong> if the word no longer equals <code>val</code>, unlock the bucket and return <code>EAGAIN</code> at once. The mutex then simply loops and exchanges again.</li>
<li><strong>Enqueue and sleep:</strong> otherwise, mark the thread as sleeping (interruptible), add it to the bucket's list, unlock the bucket, and call <code>schedule()</code>, which switches to another thread.</li>
<li><strong>Return:</strong> 0 after a wake, <code>ETIMEDOUT</code> if the timeout expired, or <code>EINTR</code> if a signal arrived. Callers treat all three the same way and re-check the word, since a wake only says "try again."</li>
</ol>
<p>Step 3 is the whole trick. The check and the enqueue happen under the bucket lock, and <code>FUTEX_WAKE</code> takes the same lock, so a wake can't fall between "I saw 2" and "I am on the list." Without it, the owner could unlock and wake nobody just before the waiter went to sleep, and the waiter would never wake (the lost wakeup).</p>
<p><code>FUTEX_WAKE</code> hashes to the same bucket, first checks a per-bucket waiter count without taking the lock (no waiters means return 0 at once), then locks the bucket, removes up to <code>val</code> waiters whose key matches, makes them runnable, and returns how many it woke. A woken thread is not handed the lock. It returns to user space and competes for the word with <code>exchange(2)</code> like anyone else, which is why a running thread can barge in ahead of it.</p>
<p>The costs follow from those steps. The fast path makes no system call at all. A wait or wake costs a kernel entry and exit plus the bucket lock, and a thread that actually sleeps adds two context switches, a few microseconds in all with cold caches afterward (see <a href="#/context-switch">Context Switching</a>).</p>

<h3 id="sec-pthread-mutex">From std::mutex to the Futex</h3>
<p>On Linux, <code>std::mutex</code> (in libstdc++ and libc++) holds a glibc <code>pthread_mutex_t</code>, and <code>lock()</code> and <code>unlock()</code> call <code>pthread_mutex_lock</code> and <code>pthread_mutex_unlock</code>. A default <code>pthread_mutex_t</code> is the three-state futex mutex above with small changes:</p>
<ul>
<li><strong>Lock:</strong> <code>lll_lock</code> tries the same acquire CAS from 0 to 1. On failure, <code>__lll_lock_wait</code> exchanges in 2 with acquire, and while the old value is not 0, calls <code>FUTEX_WAIT</code> with 2.</li>
<li><strong>Unlock:</strong> <code>lll_unlock</code> exchanges in 0 with release and calls <code>FUTEX_WAKE</code> for one thread if the old value was 2. One exchange replaces Drepper's <code>fetch_sub</code> and store, so the word goes straight to 0.</li>
<li><strong>Owner and count:</strong> the <code>pthread_mutex_t</code> also records the owner's thread ID and a recursion count, which the default type doesn't use for locking but the other types do.</li>
</ul>
<p>The C++ mutex types map onto the pthread types, which decide what misuse does:</p>
<ul>
<li><strong><code>std::mutex</code> (the default pthread type):</strong> relocking a mutex the thread already holds, or unlocking one another thread holds, is undefined behavior. With glibc the relock deadlocks the thread on itself.</li>
<li><strong><code>std::recursive_mutex</code> (<code>PTHREAD_MUTEX_RECURSIVE</code>):</strong> lets the owner lock again and counts, releasing on the matching last unlock. Needing it usually means a function takes a lock its caller already holds.</li>
<li><strong><code>PTHREAD_MUTEX_ERRORCHECK</code></strong> (pthreads only): checks the owner and returns <code>EDEADLK</code> on a relock and <code>EPERM</code> on an unlock by a non-owner.</li>
<li><strong>Robust and priority-inheritance mutexes</strong> (<code>PTHREAD_MUTEX_ROBUST</code>, <code>PTHREAD_PRIO_INHERIT</code>, pthreads only) store the owner's thread ID in the futex word itself, so the kernel can tell when an owner dies or must be boosted (see <a href="#/lock-hazards/inversion">Priority Inversion</a>).</li>
</ul>
<p>The same futex word also implements <code>std::condition_variable</code>, semaphores, <code>std::thread::join</code>, and <code>std::call_once</code>. C++20 exposes the futex itself portably: <code>m.wait(old)</code> blocks while <code>m</code> still holds <code>old</code>, and <code>m.notify_one()</code> and <code>m.notify_all()</code> wake waiters. libstdc++ implements them with <code>FUTEX_WAIT</code> and <code>FUTEX_WAKE</code> on Linux, so the mutex above can be written without <code>syscall</code> at all.</p>

<details class="ex"><summary>Worked example: what a handoff costs</summary>
<p><strong>Question.</strong> 32 threads, each on its own core, loop forever doing 10 µs of private work and then a 400 ns critical section under one lock. Assume:</p>
<ul>
<li>A cache-line transfer between cores takes 60 ns.</li>
<li>With an MCS lock, a handoff takes 2 line transfers.</li>
<li>With a sleeping lock that hands the lock directly to the longest-sleeping waiter (no barging), every handoff under contention waits for the waiter to wake and be switched in, which takes 4 µs.</li>
<li>The lock's throughput is bounded by one critical section plus one handoff per acquisition.</li>
</ul>
<p>Find each lock's maximum acquisition rate, whether 32 threads saturate it, and the fraction of each thread's time spent waiting.</p>
<p><strong>Solution.</strong></p>
<ol>
<li><strong>Demand:</strong> without waiting, each thread acquires once per 10 + 0.4 = 10.4 µs, so 32 threads ask for 32 / 10.4 µs &asymp; <strong>3.08 million</strong> acquisitions per second.</li>
<li><strong>MCS ceiling:</strong> a handoff is 2 &times; 60 = 120 ns, so each acquisition occupies the lock for 400 + 120 = 520 ns, and the ceiling is 1 / 520 ns &asymp; <strong>1.92 million</strong> per second. Demand exceeds it, so the lock is saturated.</li>
<li><strong>MCS waiting:</strong> at the ceiling, each thread completes a loop every 32 &times; 0.52 µs = 16.64 µs, of which 10.4 µs is useful, so each thread waits 6.24 / 16.64 = <strong>37.5%</strong> of the time.</li>
<li><strong>Sleeping-lock ceiling:</strong> each acquisition occupies the lock for 0.4 + 4 = 4.4 µs, so the ceiling is 1 / 4.4 µs &asymp; <strong>227,000</strong> per second, 8.5 times lower than MCS.</li>
<li><strong>Sleeping-lock waiting:</strong> each loop takes 32 &times; 4.4 µs = 140.8 µs, so each thread waits (140.8 &minus; 10.4) / 140.8 &asymp; <strong>92.6%</strong> of the time.</li>
</ol>
<p>Once the lock is saturated, strict handoff to sleeping waiters puts a full wakeup into every handoff, and the threads form a <strong>lock convoy</strong>. That is why glibc's default mutex is not FIFO: a running thread that arrives while the woken one is still being scheduled may take the lock first (barging), which keeps the handoff near the cost of a line transfer at the price of fairness.</p>
</details>

<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Section 5.5 (synchronization) · Herlihy and Shavit, <em>The Art of Multiprocessor Programming</em>, chapter 7 (spin locks and contention) · Anderson, "The Performance of Spin Lock Alternatives for Shared-Memory Multiprocessors," IEEE TPDS 1990 · Mellor-Crummey and Scott, "Algorithms for Scalable Synchronization on Shared-Memory Multiprocessors," ACM TOCS 1991 · Franke, Russell, and Kirkwood, "Fuss, Futexes and Furwocks," Ottawa Linux Symposium 2002 · Drepper, "Futexes Are Tricky," 2011 · Linux man-pages, <code>futex(2)</code> and <code>pthread_mutexattr_settype(3)</code> · glibc source, <code>nptl/lowlevellock.c</code> and <code>sysdeps/nptl/lowlevellock.h</code> · Linux kernel documentation, "Lock types and their rules" · Arpaci-Dusseau and Arpaci-Dusseau, <em>Operating Systems: Three Easy Pieces</em>, Chapters 28&ndash;32</p>`,
  practice: {
    guided: [
      {
        q: `<p>Three threads use Drepper's three-state futex mutex from this page. The mutex word starts at 0. Thread A locks it. While A holds it, thread B calls <code>mutex_lock</code> and then thread C calls <code>mutex_lock</code>, and both go to sleep. A unlocks, B runs its critical section and unlocks, and then C runs its critical section and unlocks. No other thread touches the mutex, the kernel wakes sleepers in the order they went to sleep, and there are no spurious wakeups.</p><ol><li>Trace the mutex word through every step.</li><li>How many futex system calls are made in total, and which of them does no useful work?</li><li>How many system calls would a lock and unlock with no contention make?</li></ol>`,
        a: `<ol><li><strong>A locks:</strong> the compare-and-swap turns 0 into 1. Word = 1, no system call.</li><li><strong>B locks:</strong> the compare-and-swap fails and returns c = 1. Since c &ne; 2, B exchanges in 2 and gets back 1, which is not 0, so it calls <code>futex_wait(m, 2)</code>. The word is 2, so B sleeps. Word = 2. <strong>System call 1.</strong></li><li><strong>C locks:</strong> the compare-and-swap fails and returns c = 2, so C skips the exchange and calls <code>futex_wait(m, 2)</code> and sleeps. Word = 2. <strong>System call 2.</strong></li><li><strong>A unlocks:</strong> <code>fetch_sub</code> returns 2 (word now 1), which is not 1, so A stores 0 and calls <code>futex_wake(m, 1)</code>, waking B. Word = 0. <strong>System call 3.</strong></li><li><strong>B wakes:</strong> it exchanges in 2 and gets back 0, so it holds the lock. Word = 2, even though only C is still waiting.</li><li><strong>B unlocks:</strong> <code>fetch_sub</code> returns 2, so B stores 0 and wakes C. Word = 0. <strong>System call 4.</strong></li><li><strong>C wakes:</strong> it exchanges in 2, gets back 0, and holds the lock. Word = 2, although nobody is left waiting.</li><li><strong>C unlocks:</strong> <code>fetch_sub</code> returns 2, so C stores 0 and calls <code>futex_wake</code>, which finds no sleeper. Word = 0. <strong>System call 5</strong>, the wasted one.</li><li><strong>Total:</strong> 5 futex calls, 2 waits and 3 wakes. The last wake is unnecessary because a woken thread can't tell whether others still sleep, so it always sets the word to 2. Tracking the exact number of waiters would need a second shared counter and more atomics on every path.</li><li><strong>No contention:</strong> one compare-and-swap to lock and one <code>fetch_sub</code> returning 1 to unlock, so <strong>0</strong> system calls. That is the case the design optimizes.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>On one 56-core Sapphire Rapids socket, a lock protects a 100 ns critical section. Compare a ticket lock and an MCS lock with 4 and with 56 threads, each on its own core and always waiting for the lock. Assume:</p><ul><li>A cache-line transfer between cores takes 70 ns, and transfers of the same line are served one at a time.</li><li>Ticket lock: the release's store takes one transfer and invalidates every waiter's copy. The waiters' re-reads are then served one at a time in random order, and the handoff completes when the next owner's re-read is served.</li><li>MCS lock: a handoff takes 2 transfers.</li><li>Throughput is one critical section plus one handoff per acquisition.</li></ul><p>Find each lock's acquisition rate in both cases and explain the difference.</p>`,
        a: `<ol><li><strong>Ticket handoff with <em>N</em> waiters:</strong> 1 transfer for the release, then the next owner's re-read is equally likely to be any of positions 1 to <em>N</em>, so it waits (<em>N</em> + 1) / 2 transfers on average. Handoff = 1 + (<em>N</em> + 1) / 2 transfers.</li><li><strong>4 threads (3 waiters):</strong> 1 + 2 = 3 transfers = 210 ns, so the ticket lock runs at 1 / (100 + 210) ns &asymp; <strong>3.23 million</strong> per second. MCS: 2 &times; 70 = 140 ns, so 1 / 240 ns &asymp; <strong>4.17 million</strong> per second.</li><li><strong>56 threads (55 waiters):</strong> 1 + 28 = 29 transfers = 2,030 ns, so the ticket lock runs at 1 / 2,130 ns &asymp; <strong>469,000</strong> per second. MCS is unchanged at <strong>4.17 million</strong>.</li><li>The ticket lock's handoff grows linearly with the waiters because every waiter spins on the same line, and the release makes all of them re-read it, even though only one of them can use the news. MCS waiters spin on separate lines, so a release touches exactly one of them. At 56 threads the ticket lock is about 8.9 times slower, which is why Linux replaced ticket spinlocks with the MCS-based qspinlock.</li><li>Assumed and not modeled: the protected data's own misses, which add the same cost to both locks, and the pending-bit fast path qspinlock adds for light contention.</li></ol>`
      },
      {
        q: `<p>A Linux network driver keeps a statistics structure protected by a <code>spinlock_t</code>. Its <code>ioctl</code> path takes the lock with <code>spin_lock</code> to read the statistics, and its receive interrupt handler takes it with <code>spin_lock</code> to update them. The kernel is not PREEMPT_RT. Under heavy traffic, a CPU occasionally hangs with its interrupts disabled. Why, why does it never happen when the interrupt lands on a different CPU, and what is the fix?</p>`,
        a: `<ol><li>The <code>ioctl</code> path takes the lock with interrupts still enabled. If the receive interrupt arrives on that same CPU while the lock is held, the handler runs on top of the <code>ioctl</code> code and spins on the lock.</li><li>The holder is the code the handler interrupted. It can't run again until the handler returns, and the handler can't return until the holder releases. The CPU spins forever, with interrupts disabled because it is inside a handler.</li><li>If the interrupt lands on a different CPU, the handler spins there while the holder keeps running on its own CPU, releases the lock, and lets the handler proceed. The deadlock needs both on one CPU.</li><li><strong>Fix:</strong> take the lock in the <code>ioctl</code> path with <code>spin_lock_irqsave</code> (and <code>spin_unlock_irqrestore</code>), so the interrupt can't arrive on that CPU during the critical section. The handler can keep plain <code>spin_lock</code>, since Linux runs hard interrupt handlers with local interrupts disabled.</li><li>lockdep would have reported it on the first run in which the lock was taken in both contexts, as an inconsistent lock state between hard-interrupt and interrupts-enabled use, without waiting for the race.</li></ol>`
      }
    ]
  }
},

{
  id: "lock-hazards",
  region: "task",
  title: "Lock Alternatives, Hazards, and Costs",
  sections: [
    { id: "read-mostly", label: "Read-Mostly Data: Seqlocks and RCU" },
    { id: "deadlock", label: "Deadlock" },
    { id: "inversion", label: "Priority Inversion" },
    { id: "perf", label: "Performance Trade-Offs" }
  ],
  body: `
<p>The locks on <a href="#/spinlocks-futex">Spinlocks and the Futex</a> are neither the only option nor free. This page starts with data that is read far more often than it is written, where seqlocks and RCU let readers skip the lock entirely. Then it covers the two classic ways locking goes wrong, deadlock and priority inversion, and ends with what locks cost and how spinning distorts measurements such as IPC. Main sources: Paul McKenney's <em>Is Parallel Programming Hard, And, If So, What Can You Do About It?</em>, Coffman, Elphick, and Shoshani on deadlock, Sha, Rajkumar, and Lehoczky on priority inheritance, and Alameldeen and Wood on IPC in multiprocessor workloads.</p>

<h3 id="sec-read-mostly">Read-Mostly Data: Seqlocks and RCU</h3>
<p>Much kernel data is read constantly and changed rarely: routing tables, the directory-entry cache, the list of tasks, the current time. A reader-writer lock lets readers in together, but every reader still increments and decrements a shared count, so the count's line bounces between readers' cores even when no writer ever comes. Two designs remove writes from the read path entirely.</p>
<p><strong>Seqlocks.</strong> The writer, serialized by a spinlock, increments a sequence count before and after its update, so the count is odd during a write. A reader samples the count, reads the data, and samples it again, retrying if the count was odd or changed:</p>
<pre><code>do {
    seq = read_seqbegin(&amp;tk_lock);     /* wait while odd, then acquire */
    now = tk.xtime;                     /* may be torn, checked below */
} while (read_seqretry(&amp;tk_lock, seq));</code></pre>
<p>Readers never write a shared line, so they scale perfectly, but they may read a half-updated copy and must discard it. That rules out following pointers that the writer might free. Linux protects its timekeeping data this way, and the vDSO's <code>clock_gettime</code> reads the time in user mode with the same retry loop, with no system call.</p>
<p><strong>Read-copy-update (RCU).</strong> Readers follow a pointer to the data with no lock at all. A writer never changes data in place: it copies the object, edits the copy, publishes the copy by storing the new pointer, waits until every reader that might still hold the old pointer has finished, and only then frees the old object:</p>
<pre><code>/* reader */
rcu_read_lock();
struct route *r = rcu_dereference(tbl-&gt;slot[h]);
send_to(r-&gt;gateway);
rcu_read_unlock();

/* writer, holding the table's spinlock */
struct route *new = kmalloc(sizeof *new, GFP_KERNEL);
*new = *old;
new-&gt;gateway = gw;
rcu_assign_pointer(tbl-&gt;slot[h], new);   /* release store: new is complete first */
synchronize_rcu();                        /* wait for a grace period */
kfree(old);</code></pre>
<ul>
<li><strong>Grace period:</strong> readers may not block inside a read-side section, so once every CPU has context-switched, gone idle, or run in user mode, no reader can still hold the old pointer. In a non-preemptible kernel, <code>rcu_read_lock</code> therefore compiles to almost nothing. A grace period takes milliseconds, so writers that cannot wait use <code>call_rcu</code> or <code>kfree_rcu</code> to free the object later.</li>
<li><strong>The hardware dependency:</strong> <code>rcu_dereference</code> is an ordinary load. It relies on the CPU never reading through a pointer's target before the pointer itself (address-dependency ordering), which x86, Arm, POWER, and RISC-V all guarantee. Alpha did not, and needed a barrier there.</li>
<li><strong>Beyond the kernel:</strong> user-space RCU (liburcu) and hazard pointers solve the same "when is it safe to free" problem, and both are in C++26.</li>
</ul>

<h3 id="sec-deadlock">Deadlock</h3>
<p>A set of threads is <strong>deadlocked</strong> when each waits for a lock held by another in the set. Coffman, Elphick, and Shoshani (1971) showed it needs four conditions at once:</p>
<ol>
<li><strong>Mutual exclusion:</strong> a lock has one holder.</li>
<li><strong>Hold and wait:</strong> a thread holds one lock while it waits for another.</li>
<li><strong>No preemption:</strong> a lock can't be taken away from its holder.</li>
<li><strong>Circular wait:</strong> the waits form a cycle.</li>
</ol>
<p>The classic case is two threads taking the same two locks in opposite orders:</p>
<pre><code>// thread 0                    // thread 1
acct_a.lock();                  acct_b.lock();
acct_b.lock();  // waits        acct_a.lock();  // waits</code></pre>
<p>Breaking any one condition prevents deadlock, and in practice the one broken is circular wait: every lock gets a place in a global order, and code takes locks only in that order, for example by address when two locks of the same type are involved. The Linux memory manager writes its order down in a comment at the top of <code>mm/rmap.c</code>, and lockdep enforces orders at runtime: it records each order in which two lock classes are ever taken and reports any new order that would close a cycle, even if the threads involved never actually collided. Breaking hold-and-wait with <code>try_lock()</code> (take the second lock if free, otherwise release the first and retry) works too, but two threads can then keep backing off in step forever, which is <strong>livelock</strong>. C++17's <code>std::scoped_lock g(acct_a, acct_b);</code> takes several mutexes at once with exactly that try-and-back-off algorithm, in an order that avoids livelock in practice, and unlocks them all when it goes out of scope. Single-lock deadlocks exist as well: a thread that takes a non-recursive mutex it already holds, or a spinlock its own interrupt handler wants, waits for itself.</p>

<h3 id="sec-inversion">Priority Inversion</h3>
<p>Locks interfere with priority scheduling. Suppose a low-priority thread L holds a lock that a high-priority thread H needs. H blocks, which is expected, since L will finish soon. But if a medium-priority thread M becomes runnable, it preempts L, and as long as M runs, L can't release the lock and H can't run. A thread that doesn't touch the lock at all has delayed the highest-priority thread for an unbounded time. That is <strong>priority inversion</strong>.</p>
<p>It reset the Mars Pathfinder lander repeatedly in July 1997. A low-priority meteorological task held a VxWorks mutex protecting the lander's information bus, a medium-priority communications task ran long, and the high-priority bus-management task missed its deadline, which a watchdog treated as a fault and answered with a full system reset. The engineers reproduced it on a ground copy and uploaded a fix that turned on priority inheritance for that mutex.</p>
<ul>
<li><strong>Priority inheritance:</strong> while H waits, L runs at H's priority, so M can't preempt it. The boost passes along chains of locks and ends when L releases. On Linux, <code>PTHREAD_PRIO_INHERIT</code> mutexes use PI futexes (<code>FUTEX_LOCK_PI</code>), where the kernel tracks the owner through the futex word and boosts it, and the kernel's own <code>rt_mutex</code> does the same.</li>
<li><strong>Priority ceiling:</strong> each lock has a ceiling equal to the highest priority of any thread that uses it, and a thread holding it runs at that ceiling (<code>PTHREAD_PRIO_PROTECT</code>). This needs the priorities known in advance but also prevents some deadlocks (Sha, Rajkumar, and Lehoczky, 1990).</li>
</ul>
<p>Ordinary time-sharing schedulers avoid the worst of it by accident: a fair scheduler eventually runs L anyway. Inversion becomes unbounded only under strict priorities, which is why it matters most in real-time systems.</p>

<h3 id="sec-perf">Performance Trade-Offs</h3>
<ul>
<li><strong>Uncontended locks are cheap but not free.</strong> An atomic read-modify-write on a line already in the L1 costs roughly 10 to 20 cycles on recent x86 cores, mostly because it is a full fence and waits for the store buffer to drain. A lock and unlock per small operation still shows up in profiles.</li>
<li><strong>Contended locks cost line transfers.</strong> Once threads compete, the instruction hardly matters and the time goes to moving the lock's line: tens of nanoseconds between cores of one socket and 100 to 200 ns across sockets. The data protected by the lock moves too, since each new owner misses on whatever the previous owner wrote. Keep read-mostly fields off the lock's line (see <a href="#/false-sharing">False Sharing and Cache-Line Isolation</a>).</li>
<li><strong>Spin or sleep.</strong> Spinning wastes the waiter's core but hands off in nanoseconds, while sleeping frees the core but adds microseconds to every handoff. Spinning for as long as a block-and-wake would cost, then sleeping, never costs more than twice the best choice made in hindsight (Karlin, Li, Manasse, and Owicki, 1991). Adaptive mutexes apply a version of this rule.</li>
<li><strong>Fair locks can be slow locks.</strong> FIFO handoff to a sleeping waiter turns every handoff into a wakeup (see <a href="#/spinlocks-futex/pthread-mutex">the worked example</a>), and ticket locks lose throughput badly when the holder's vCPU or thread is descheduled, since every later ticket must wait for it. Barging trades fairness for throughput.</li>
<li><strong>Latency-critical paths avoid sleeping locks.</strong> A futex sleep adds microseconds of jitter and hands the scheduler a say in when the waiter runs again, which ruins the tail latency of something like an order path in a trading system. Such code pins its threads to dedicated cores, spins instead of sleeping, shards state so threads rarely share a lock, and passes data through lock-free single-producer, single-consumer queues. Mutexes stay on the cold paths.</li>
<li><strong>Spinning inflates IPC.</strong> A spin loop retires loads and branches that hit in the L1 at a high IPC and does no work, so a contended run can show higher IPC and more instructions while finishing less. Measure multi-threaded workloads in work per second or time per operation, not IPC (Alameldeen and Wood, 2006).</li>
<li><strong>For a simulator:</strong> syscall-emulation mode (gem5 SE) handles futex waits and wakes inside the simulator with little or none of the kernel's microseconds, so blocking looks almost free. User-level traces miss kernel lock contention altogether. If locks matter, use full-system simulation, and compare runs by completed work rather than instructions committed.</li>
</ul>

<p class="refs">References: Hennessy &amp; Patterson, <em>Computer Architecture: A Quantitative Approach</em>, Section 5.5 (synchronization) · McKenney, <em>Is Parallel Programming Hard, And, If So, What Can You Do About It?</em> (RCU and seqlocks) · Coffman, Elphick, and Shoshani, "System Deadlocks," ACM Computing Surveys 1971 · Sha, Rajkumar, and Lehoczky, "Priority Inheritance Protocols," IEEE Transactions on Computers 1990 · Karlin, Li, Manasse, and Owicki, "Empirical Studies of Competitive Spinning for a Shared-Memory Multiprocessor," SOSP 1991 · Alameldeen and Wood, "IPC Considered Harmful for Multiprocessor Workloads," IEEE Micro 2006 · Linux kernel documentation, "Runtime locking correctness validator" · Arpaci-Dusseau and Arpaci-Dusseau, <em>Operating Systems: Three Easy Pieces</em>, Chapter 32 (common concurrency problems)</p>`,
  practice: {
    guided: [
      {
        q: `<p>On a server, putting a waiting thread to sleep and waking it again costs 3.2 µs of CPU time in all (two context switches and the futex calls). Lock waits in a service have two kinds: 70% of waits last 0.5 µs, and 30% last 40 µs. Count only the waiting thread's CPU time, and treat a wait as ending the instant the lock is released. Compare the expected CPU time per wait for:</p><ol><li>Always spinning.</li><li>Always sleeping immediately.</li><li>Spinning for up to 3.2 µs, then sleeping.</li><li>An oracle that knows each wait's length in advance.</li></ol><p>How far is the third strategy from the oracle, and what is its worst case?</p>`,
        a: `<ol><li><strong>Always spin:</strong> 0.7 &times; 0.5 + 0.3 &times; 40 = 0.35 + 12 = <strong>12.35 µs</strong>.</li><li><strong>Always sleep:</strong> every wait costs the block and wake, <strong>3.2 µs</strong>, even the short ones.</li><li><strong>Spin, then sleep:</strong> a short wait ends after 0.5 µs of spinning. A long wait spins the full 3.2 µs and then sleeps for another 3.2 µs, 6.4 µs in all. Expected = 0.7 &times; 0.5 + 0.3 &times; 6.4 = 0.35 + 1.92 = <strong>2.27 µs</strong>.</li><li><strong>Oracle:</strong> spin on short waits (0.5 µs) and sleep at once on long ones (3.2 µs). Expected = 0.35 + 0.3 &times; 3.2 = 0.35 + 0.96 = <strong>1.31 µs</strong>.</li><li>The third strategy costs 2.27 / 1.31 &asymp; <strong>1.73 times</strong> the oracle here. Its worst case is a wait just longer than 3.2 µs: it spends 3.2 µs spinning and 3.2 µs sleeping, 6.4 µs, where the oracle would spend 3.2 µs, a ratio of <strong>2</strong>. No strategy that can't see the future does better than 2 in the worst case.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A Linux system has one core. Three <code>SCHED_FIFO</code> threads share it: L at priority 10, M at priority 50, and H at priority 90. L takes a default (non-PI) <code>pthread_mutex_t</code> for a critical section that needs 30 µs more of CPU time. H then wakes and blocks on the mutex. Immediately afterward, M wakes with 200 ms of CPU-bound work that never touches the mutex. Real-time throttling is off. How long does H wait, and how does <code>PTHREAD_PRIO_INHERIT</code> change it?</p>`,
        a: `<ol><li>When H blocks, L is the highest-priority runnable thread and resumes its critical section. Then M wakes at priority 50, above L's 10, and preempts L.</li><li>M runs its full 200 ms, since nothing higher is runnable: H is blocked on the mutex and L has lower priority. Only then does L finish its remaining 30 µs and unlock, which wakes H.</li><li>H waits about 200 ms + 30 µs &asymp; <strong>200 ms</strong>, almost all of it caused by a thread that never touched the mutex. That is priority inversion, the bug that reset Mars Pathfinder.</li><li><strong>With <code>PTHREAD_PRIO_INHERIT</code></strong>, glibc locks the mutex with a PI futex. When H blocks, the kernel boosts L to priority 90, so M's wakeup doesn't preempt L. L finishes in 30 µs and unlocks, the kernel drops L back to 10 and hands the mutex to H, and H waits about <strong>30 µs</strong> plus the switch.</li><li>On more cores the inversion needs more medium-priority threads, one busy thread per core that could otherwise run L, but it is the same bug.</li></ol>`
      },
      {
        q: `<p>A key-value server runs at 3.0 GHz with one thread per core. With 4 threads, it serves 2.0 million operations per second at an IPC of 1.1 per core. With 8 threads it serves only 1.6 million per second, yet its IPC per core rises to 1.6. Assume that with 4 threads the server's one global lock is almost never contended, and that the useful instructions per operation don't change. What fraction of the instructions at 8 threads do no useful work, and what happened? Which metric should the evaluation report instead?</p>`,
        a: `<ol><li><strong>4 threads:</strong> 4 &times; 3.0 &times; 10<sup>9</sup> &times; 1.1 = 13.2 &times; 10<sup>9</sup> instructions per second, divided by 2.0 &times; 10<sup>6</sup> operations, is <strong>6,600</strong> instructions per operation. With no contention, all of them are useful.</li><li><strong>8 threads:</strong> 8 &times; 3.0 &times; 10<sup>9</sup> &times; 1.6 = 38.4 &times; 10<sup>9</sup> instructions per second, divided by 1.6 &times; 10<sup>6</sup>, is <strong>24,000</strong> instructions per operation.</li><li>Wasted: (24,000 &minus; 6,600) / 24,000 = <strong>72.5%</strong> of the instructions.</li><li>The global lock is now contended, and waiters spin. A spin loop is a load that hits in the L1, a compare, and a branch that predicts well, so it retires at a high IPC while doing nothing, and it raises the average IPC even as throughput falls.</li><li>Report operations per second, or cycles per operation, which goes from 3.0 &times; 10<sup>9</sup> &times; 4 / 2.0 &times; 10<sup>6</sup> = 6,000 to 3.0 &times; 10<sup>9</sup> &times; 8 / 1.6 &times; 10<sup>6</sup> = 15,000 cycles of core time per operation. Alameldeen and Wood make this point for simulation studies: IPC is not a valid comparison when threads can spin. Fixes on the software side are a <code>pause</code> in the spin loop, a queue or sleeping lock, or splitting the global lock.</li></ol>`
      }
    ]
  }
},

{
  id: "c11-atomics",
  region: "task",
  title: "The C11 Atomics API",
  sections: [
    { id: "types", label: "Atomic Types and Initialization" },
    { id: "orders", label: "Memory Orders" },
    { id: "load-store", label: "Load and Store" },
    { id: "exchange", label: "Exchange and Compare-Exchange" },
    { id: "fetch", label: "Fetch-and-Modify" },
    { id: "flag", label: "The Atomic Flag" },
    { id: "fences", label: "Fences" },
    { id: "lock-free", label: "Lock-Free Queries" },
    { id: "gcc", label: "GCC Builtins" },
    { id: "codegen", label: "What Each Call Compiles To" },
    { id: "refcount", label: "Putting It Together: A Reference Count" }
  ],
  body: `
<p>This page lists every operation in C's <code>&lt;stdatomic.h&gt;</code>, with its arguments, its return value, and the memory orders it accepts, followed by GCC's builtins and the instructions each call becomes on x86-64 and Arm64. The ideas behind the operations are on <a href="#/sync">Locks and Atomic Instructions</a> (exchange, compare-and-swap, test-and-set, fences) and <a href="#/c11-ordering">C11 Memory Ordering</a> (what acquire and release guarantee). Linux's man-pages project has no pages for <code>&lt;stdatomic.h&gt;</code>, so the sources are the C standard (C17, section 7.17), the GCC manual, and GCC 15's output, checked by compiling each call.</p>
<p>The signatures use the standard's notation:</p>
<ul>
<li><code>A</code> is an atomic type, such as <code>atomic_int</code> or <code>_Atomic(struct node *)</code>.</li>
<li><code>C</code> is the matching non-atomic type, such as <code>int</code>.</li>
<li><code>M</code> is the type of an arithmetic operand: <code>C</code> for integers, <code>ptrdiff_t</code> for pointers.</li>
</ul>
<p>Each operation is a generic function (a macro in practice) that works on any atomic type. Every operation has a plain form, which uses <code>memory_order_seq_cst</code>, and an <code>_explicit</code> form that takes the order as its last argument (two orders for compare-exchange).</p>

<h3 id="sec-types">Atomic Types and Initialization</h3>
<ul>
<li><strong><code>_Atomic(T)</code> or <code>_Atomic T</code>:</strong> makes any type atomic, including pointers and small structs. <code>&lt;stdatomic.h&gt;</code> names the common ones: <code>atomic_bool</code>, <code>atomic_char</code>, <code>atomic_int</code>, <code>atomic_uint</code>, <code>atomic_long</code>, <code>atomic_llong</code>, <code>atomic_size_t</code>, <code>atomic_intptr_t</code>, <code>atomic_uintptr_t</code>, and the rest of the integer types.</li>
<li><strong>Plain operators are atomic too:</strong> on an <code>_Atomic</code> variable, <code>x++</code>, <code>x += 5</code>, <code>x = 3</code>, and reading <code>x</code> are all <code>seq_cst</code> atomic operations. Writing the calls out makes the order visible.</li>
<li><strong><code>void atomic_init(volatile A *obj, C value)</code>:</strong> sets the initial value of an atomic object that was not initialized where it was declared, for example one inside <code>malloc</code>ed memory. It is <em>not</em> atomic, so it must happen before any other thread can see the object.</li>
<li><strong>Declaration:</strong> <code>atomic_int n = 0;</code> initializes directly. The old <code>ATOMIC_VAR_INIT(value)</code> macro was deprecated in C17 and removed in C23.</li>
<li><strong>Size and alignment:</strong> an atomic type may be larger or more aligned than its plain type (a 16-byte struct may get 16-byte alignment so it can use <code>cmpxchg16b</code>), so don't assume <code>sizeof(_Atomic T) == sizeof(T)</code>.</li>
</ul>

<h3 id="sec-orders">Memory Orders</h3>
<p><code>memory_order</code> is an enumeration with six values. Each operation accepts only some of them, and passing one it doesn't accept is undefined behavior. GCC warns with <code>-Winvalid-memory-model</code> when it can see the order at compile time.</p>
<div class="tbl"><table>
<tr><th>Order</th><th>What it guarantees</th><th>Allowed on</th></tr>
<tr><td><code>memory_order_relaxed</code></td><td>Atomicity only. No ordering of other accesses around it.</td><td>Every operation</td></tr>
<tr><td><code>memory_order_consume</code></td><td>Acquire, but only for accesses that depend on the loaded value. Every compiler implements it as acquire.</td><td>Loads, RMWs, fences</td></tr>
<tr><td><code>memory_order_acquire</code></td><td>Later accesses in this thread can't move before it.</td><td>Loads, RMWs, fences</td></tr>
<tr><td><code>memory_order_release</code></td><td>Earlier accesses in this thread can't move after it.</td><td>Stores, RMWs, fences</td></tr>
<tr><td><code>memory_order_acq_rel</code></td><td>Both acquire and release.</td><td>RMWs, fences</td></tr>
<tr><td><code>memory_order_seq_cst</code></td><td>Acquire and release as fits the operation, plus one total order over all <code>seq_cst</code> operations that every thread agrees on. The default.</td><td>Every operation</td></tr>
</table></div>
<p>RMWs here are exchange, compare-exchange, the fetch operations, and <code>atomic_flag_test_and_set</code>. <code>atomic_flag_clear</code> is a store and follows the store rule.</p>

<h3 id="sec-load-store">Load and Store</h3>
<pre><code>C    atomic_load(const volatile A *obj);
C    atomic_load_explicit(const volatile A *obj, memory_order order);

void atomic_store(volatile A *obj, C desired);
void atomic_store_explicit(volatile A *obj, C desired, memory_order order);</code></pre>
<ul>
<li><strong><code>atomic_load</code>:</strong> returns the value of <code>*obj</code>. The order may be <code>relaxed</code>, <code>consume</code>, <code>acquire</code>, or <code>seq_cst</code>, never <code>release</code> or <code>acq_rel</code>.</li>
<li><strong><code>atomic_store</code>:</strong> replaces <code>*obj</code> with <code>desired</code>. The order may be <code>relaxed</code>, <code>release</code>, or <code>seq_cst</code>, never <code>consume</code>, <code>acquire</code>, or <code>acq_rel</code>.</li>
<li>A load can't release because it publishes nothing, and a store can't acquire because it observes nothing.</li>
</ul>

<h3 id="sec-exchange">Exchange and Compare-Exchange</h3>
<pre><code>C     atomic_exchange(volatile A *obj, C desired);
C     atomic_exchange_explicit(volatile A *obj, C desired, memory_order order);

_Bool atomic_compare_exchange_strong(volatile A *obj, C *expected, C desired);
_Bool atomic_compare_exchange_strong_explicit(volatile A *obj, C *expected, C desired,
                                              memory_order success, memory_order failure);
_Bool atomic_compare_exchange_weak(volatile A *obj, C *expected, C desired);
_Bool atomic_compare_exchange_weak_explicit(volatile A *obj, C *expected, C desired,
                                            memory_order success, memory_order failure);</code></pre>
<ul>
<li><strong><code>atomic_exchange</code>:</strong> stores <code>desired</code> into <code>*obj</code> and returns the value it replaced, in one step. Any order is allowed.</li>
<li><strong><code>atomic_compare_exchange_*</code>:</strong> if <code>*obj</code> equals <code>*expected</code>, stores <code>desired</code> and returns true. Otherwise it copies the current value of <code>*obj</code> into <code>*expected</code> and returns false. <code>expected</code> is a pointer for that reason: after a failure, it already holds the value to retry from.</li>
<li><strong>Equality is bitwise:</strong> the comparison works on the object's bytes, as <code>memcmp</code> would, so padding bytes in a struct and the two encodings of a floating-point zero can make "equal" values compare unequal.</li>
<li><strong><code>success</code>:</strong> the order of the read-modify-write when the store happens. Any order is allowed.</li>
<li><strong><code>failure</code>:</strong> the order of the plain load when the comparison fails. It may not be <code>release</code> or <code>acq_rel</code>, since nothing is stored, and C17 also requires it to be no stronger than <code>success</code>.</li>
<li><strong>Strong and weak:</strong> the weak form may fail even when the values are equal (a spurious failure, on LL/SC machines when the reservation is lost). Use weak inside a retry loop, and strong when a single attempt decides something. On x86 both are <code>lock cmpxchg</code>.</li>
</ul>

<h3 id="sec-fetch">Fetch-and-Modify</h3>
<pre><code>C atomic_fetch_add(volatile A *obj, M operand);
C atomic_fetch_sub(volatile A *obj, M operand);
C atomic_fetch_or (volatile A *obj, M operand);
C atomic_fetch_xor(volatile A *obj, M operand);
C atomic_fetch_and(volatile A *obj, M operand);
/* each also has an _explicit form: (volatile A *obj, M operand, memory_order order) */</code></pre>
<ul>
<li><strong>What they do:</strong> apply the operation to <code>*obj</code> and return the value <em>before</em> the change. C has no form that returns the new value, so compute it from the old one (<code>atomic_fetch_add(&amp;n, 1) + 1</code>). Any order is allowed.</li>
<li><strong>Types:</strong> integer types, and pointers for add and sub only. None of them apply to <code>atomic_bool</code>.</li>
<li><strong>Overflow:</strong> signed integers wrap around in two's complement, with no undefined behavior, unlike ordinary signed arithmetic.</li>
<li><strong>The pointer trap:</strong> on an atomic pointer, GCC adds bytes, not elements. Its <code>&lt;stdatomic.h&gt;</code> maps <code>atomic_fetch_add</code> to <code>__atomic_fetch_add</code>, which treats the pointer as an integer, so adding 1 to an <code>_Atomic(int *)</code> advances it by 1 byte. Portable code keeps an atomic index instead of doing atomic pointer arithmetic.</li>
<li><strong>Missing operations:</strong> C has no atomic multiply, min, or max. Build them with a compare-exchange loop.</li>
</ul>

<h3 id="sec-flag">The Atomic Flag</h3>
<pre><code>atomic_flag f = ATOMIC_FLAG_INIT;      /* the only portable initializer: clear */

_Bool atomic_flag_test_and_set(volatile atomic_flag *obj);
_Bool atomic_flag_test_and_set_explicit(volatile atomic_flag *obj, memory_order order);
void  atomic_flag_clear(volatile atomic_flag *obj);
void  atomic_flag_clear_explicit(volatile atomic_flag *obj, memory_order order);</code></pre>
<ul>
<li><strong><code>atomic_flag</code>:</strong> a boolean with only these two operations. It is the one type that is guaranteed lock-free on every implementation, so it is what the other types fall back on when the hardware lacks a wide enough atomic.</li>
<li><strong><code>atomic_flag_test_and_set</code>:</strong> sets the flag and returns whether it was already set. Any order is allowed. The test-and-set spinlock is on <a href="#/spinlocks-futex/spinlocks">Spinlocks and Coherence Traffic</a>.</li>
<li><strong><code>atomic_flag_clear</code>:</strong> clears the flag. It is a store, so the order may not be <code>consume</code>, <code>acquire</code>, or <code>acq_rel</code>.</li>
<li>C has no way to read the flag without setting it (C++20 added <code>test()</code>), so use an <code>atomic_bool</code> when a waiter needs to spin on a plain load, as test-and-test-and-set does.</li>
</ul>

<h3 id="sec-fences">Fences</h3>
<pre><code>void atomic_thread_fence(memory_order order);
void atomic_signal_fence(memory_order order);
C    kill_dependency(C y);</code></pre>
<ul>
<li><strong><code>atomic_thread_fence</code>:</strong> a standalone fence that orders this thread's atomic accesses around it. A release fence followed by a relaxed store acts like a release store, and a relaxed load followed by an acquire fence acts like an acquire load. That lets one fence cover several relaxed accesses, or acquire only on the path that needs it. With <code>relaxed</code> it does nothing.</li>
<li><strong><code>atomic_signal_fence</code>:</strong> the same ordering, but only against a signal handler running on the same thread. It stops the compiler from reordering and emits no instruction.</li>
<li><strong><code>kill_dependency</code>:</strong> returns <code>y</code> and ends the dependency chain that <code>memory_order_consume</code> would track. Since compilers treat consume as acquire, it has no effect in practice.</li>
</ul>
<p>Hardware fences, and why a fence is not an issue or retirement rule, are on <a href="#/sync/fences">What a Fence Does</a>.</p>

<h3 id="sec-lock-free">Lock-Free Queries</h3>
<ul>
<li><strong><code>_Bool atomic_is_lock_free(const volatile A *obj)</code>:</strong> true if operations on <code>*obj</code> use atomic instructions rather than a hidden lock. Wide types (a 16-byte struct, for example) may be implemented with a lock inside libatomic, and such an object is not safe to use from a signal handler or across processes.</li>
<li><strong>The <code>ATOMIC_*_LOCK_FREE</code> macros:</strong> <code>ATOMIC_BOOL_LOCK_FREE</code>, <code>ATOMIC_CHAR_LOCK_FREE</code>, <code>ATOMIC_SHORT_LOCK_FREE</code>, <code>ATOMIC_INT_LOCK_FREE</code>, <code>ATOMIC_LONG_LOCK_FREE</code>, <code>ATOMIC_LLONG_LOCK_FREE</code>, <code>ATOMIC_POINTER_LOCK_FREE</code>, and the <code>CHAR16_T</code>, <code>CHAR32_T</code>, and <code>WCHAR_T</code> forms. Each one is 0 (never lock-free), 1 (sometimes, depending on the object), or 2 (always). On x86-64 and Arm64 they are all 2.</li>
</ul>

<h3 id="sec-gcc">GCC Builtins</h3>
<p>GCC and Clang provide <code>__atomic</code> builtins that work on ordinary, non-<code>_Atomic</code> variables. Linux and many C libraries use them, since the kernel doesn't use <code>_Atomic</code>. The orders are the integer constants <code>__ATOMIC_RELAXED</code>, <code>__ATOMIC_CONSUME</code>, <code>__ATOMIC_ACQUIRE</code>, <code>__ATOMIC_RELEASE</code>, <code>__ATOMIC_ACQ_REL</code>, and <code>__ATOMIC_SEQ_CST</code>, with the same rules as above.</p>
<pre><code>type __atomic_load_n(type *ptr, int memorder);
void __atomic_store_n(type *ptr, type val, int memorder);
type __atomic_exchange_n(type *ptr, type val, int memorder);
bool __atomic_compare_exchange_n(type *ptr, type *expected, type desired, bool weak,
                                 int success_memorder, int failure_memorder);
type __atomic_fetch_add(type *ptr, type val, int memorder);   /* also sub, and, xor, or, nand */
type __atomic_add_fetch(type *ptr, type val, int memorder);   /* returns the new value */
bool __atomic_test_and_set(void *ptr, int memorder);
void __atomic_clear(bool *ptr, int memorder);
void __atomic_thread_fence(int memorder);
void __atomic_signal_fence(int memorder);
bool __atomic_always_lock_free(size_t size, void *ptr);       /* compile-time answer */
bool __atomic_is_lock_free(size_t size, void *ptr);</code></pre>
<ul>
<li><strong><code>_n</code> forms</strong> take and return values. The forms without <code>_n</code> (<code>__atomic_load</code>, <code>__atomic_store</code>, <code>__atomic_exchange</code>, <code>__atomic_compare_exchange</code>) pass values through pointers, so they work on types of any size.</li>
<li><strong>Compare-exchange</strong> takes <code>weak</code> as an argument instead of having two names.</li>
<li><strong>Both directions of fetch:</strong> <code>__atomic_fetch_OP</code> returns the old value and <code>__atomic_OP_fetch</code> returns the new one, and there is a <code>nand</code> that C lacks.</li>
<li><strong>The older <code>__sync</code> builtins</strong> (<code>__sync_fetch_and_add</code>, <code>__sync_val_compare_and_swap</code>, <code>__sync_bool_compare_and_swap</code>, <code>__sync_synchronize</code>) take no order and are full barriers, with two exceptions. <code>__sync_lock_test_and_set(ptr, value)</code> is only an acquire barrier, and on some targets the only value it can store is the constant 1. <code>__sync_lock_release(ptr)</code> is a release store of 0. New code should use <code>__atomic</code>.</li>
</ul>

<h3 id="sec-codegen">What Each Call Compiles To</h3>
<p>The x86-64 column is GCC 15 at <code>-O2</code>, checked by compiling each call. The Arm64 columns follow the standard C11 mappings, without LSE (Armv8.0, <code>-march=armv8-a</code>) and with it (Armv8.1 and later, or <code>-moutline-atomics</code>, which picks at run time).</p>
<div class="tbl"><table>
<tr><th>Call</th><th>x86-64</th><th>Arm64 v8.0</th><th>Arm64 with LSE</th></tr>
<tr><td>load, <code>relaxed</code></td><td><code>mov</code></td><td><code>ldr</code></td><td><code>ldr</code></td></tr>
<tr><td>load, <code>acquire</code> or <code>seq_cst</code></td><td><code>mov</code></td><td><code>ldar</code></td><td><code>ldar</code> (<code>ldapr</code> for acquire with RCpc)</td></tr>
<tr><td>store, <code>relaxed</code></td><td><code>mov</code></td><td><code>str</code></td><td><code>str</code></td></tr>
<tr><td>store, <code>release</code></td><td><code>mov</code></td><td><code>stlr</code></td><td><code>stlr</code></td></tr>
<tr><td>store, <code>seq_cst</code></td><td><code>xchg</code></td><td><code>stlr</code></td><td><code>stlr</code></td></tr>
<tr><td>exchange, <code>seq_cst</code></td><td><code>xchg</code></td><td><code>ldaxr</code> / <code>stlxr</code> loop</td><td><code>swpal</code></td></tr>
<tr><td>compare-exchange, <code>seq_cst</code></td><td><code>lock cmpxchg</code></td><td><code>ldaxr</code> / <code>cmp</code> / <code>stlxr</code> loop</td><td><code>casal</code></td></tr>
<tr><td>fetch_add, result used</td><td><code>lock xadd</code></td><td><code>ldaxr</code> / <code>add</code> / <code>stlxr</code> loop</td><td><code>ldaddal</code></td></tr>
<tr><td>fetch_add, result unused</td><td><code>lock add</code></td><td><code>ldaxr</code> / <code>add</code> / <code>stlxr</code> loop</td><td><code>ldaddal</code></td></tr>
<tr><td>fetch_or, result used</td><td><code>lock cmpxchg</code> loop</td><td><code>ldaxr</code> / <code>orr</code> / <code>stlxr</code> loop</td><td><code>ldsetal</code></td></tr>
<tr><td>fetch_or of one bit, only that bit tested</td><td><code>lock bts</code></td><td><code>ldaxr</code> / <code>orr</code> / <code>stlxr</code> loop</td><td><code>ldsetal</code></td></tr>
<tr><td>flag test-and-set</td><td><code>xchg</code> (byte)</td><td><code>ldaxrb</code> / <code>stlxrb</code> loop</td><td><code>swpalb</code></td></tr>
<tr><td>fence, <code>acquire</code></td><td>nothing (compiler barrier only)</td><td><code>dmb ishld</code></td><td><code>dmb ishld</code></td></tr>
<tr><td>fence, <code>release</code> or <code>acq_rel</code></td><td>nothing (compiler barrier only)</td><td><code>dmb ish</code></td><td><code>dmb ish</code></td></tr>
<tr><td>fence, <code>seq_cst</code></td><td><code>lock or qword [rsp], 0</code> (older GCC: <code>mfence</code>)</td><td><code>dmb ish</code></td><td><code>dmb ish</code></td></tr>
<tr><td>signal fence, any order</td><td>nothing</td><td>nothing</td><td>nothing</td></tr>
</table></div>
<ul>
<li><strong>x86 loads and stores are free:</strong> TSO already gives every load acquire and every store release, so only <code>seq_cst</code> stores and fences cost anything. That is also why code with missing orders often works on x86 and breaks on Arm.</li>
<li><strong>Why x86 fetch_or loops:</strong> <code>lock xadd</code> returns the old value for add, but there is no <code>lock</code> instruction that returns the old value for OR, AND, or XOR. When the result is used, the compiler falls back to a <code>lock cmpxchg</code> loop. When only one bit of it is tested, <code>lock bts</code> returns that bit in the carry flag.</li>
<li><strong>Arm <code>seq_cst</code> needs no <code>dmb</code>:</strong> <code>ldar</code> may not pass an earlier <code>stlr</code>, so <code>seq_cst</code> loads and stores are just <code>ldar</code> and <code>stlr</code>. The LSE suffixes encode the order: none for relaxed, <code>a</code> for acquire, <code>l</code> for release, <code>al</code> for both.</li>
</ul>

<h3 id="sec-refcount">Putting It Together: A Reference Count</h3>
<p>A shared object freed when its last user lets go shows how to pick the weakest order that is still correct for each call:</p>
<pre><code>struct obj { atomic_int refs; /* ... payload ... */ };

void obj_get(struct obj *o) {
    atomic_fetch_add_explicit(&amp;o-&gt;refs, 1, memory_order_relaxed);
}

void obj_put(struct obj *o) {
    if (atomic_fetch_sub_explicit(&amp;o-&gt;refs, 1, memory_order_release) == 1) {
        atomic_thread_fence(memory_order_acquire);
        free(o);
    }
}</code></pre>
<ul>
<li><strong>Increment, relaxed:</strong> a thread can take a new reference only through a reference it already holds, so the count can't reach 0 during the increment, and the increment publishes nothing. It needs atomicity and nothing else.</li>
<li><strong>Decrement, release:</strong> each thread's last writes to the object must be complete before its decrement can be seen, or the thread that frees the object could free it while a write is still pending.</li>
<li><strong>Acquire fence, only on the last decrement:</strong> the thread that saw the count reach 0 must see every other thread's writes before it frees. Putting the acquire in a fence on that one path saves the acquire on every other decrement. This is the pattern in the Boost.Atomic documentation.</li>
</ul>
<p class="refs">References: ISO/IEC 9899:2018 (C17), Section 7.17, "Atomics &lt;stdatomic.h&gt;" · GCC manual, "Built-in Functions for Memory Model Aware Atomic Operations" and "Legacy __sync Built-in Functions for Atomic Memory Access" · Sewell et al., "C/C++11 mappings to processors" (Cambridge) · Arm Architecture Reference Manual for A-profile (LSE atomics, <code>LDAR</code>, <code>STLR</code>, <code>DMB</code>) · Intel 64 and IA-32 Architectures Software Developer's Manual, Volume 2 (<code>XCHG</code>, <code>CMPXCHG</code>, <code>XADD</code>, <code>BTS</code>) · Boost.Atomic documentation, "Usage examples: reference counting"</p>`,
  practice: {
    guided: [
      {
        q: `<p>Which of these calls are invalid, and why?</p><p>Given:</p><ul><li><code>atomic_int x</code>, <code>int e</code>, and <code>atomic_flag f</code> are declared.</li><li>The calls:<ol><li><code>atomic_load_explicit(&amp;x, memory_order_release)</code></li><li><code>atomic_store_explicit(&amp;x, 4, memory_order_acquire)</code></li><li><code>atomic_exchange_explicit(&amp;x, 4, memory_order_acq_rel)</code></li><li><code>atomic_compare_exchange_strong_explicit(&amp;x, &amp;e, 4, memory_order_acquire, memory_order_release)</code></li><li><code>atomic_compare_exchange_weak_explicit(&amp;x, &amp;e, 4, memory_order_release, memory_order_relaxed)</code></li><li><code>atomic_flag_clear_explicit(&amp;f, memory_order_acquire)</code></li><li><code>atomic_thread_fence(memory_order_acq_rel)</code></li></ol></li></ul>`,
        a: `<ol class="steps"><li><strong>Call 1 is invalid.</strong> A load observes but publishes nothing, so it can't be a release. Use <code>acquire</code>.</li><li><strong>Call 2 is invalid.</strong> A store publishes but observes nothing, so it can't be an acquire. Use <code>release</code>.</li><li><strong>Call 3 is valid.</strong> Exchange is a read-modify-write, so every order is allowed, and <code>acq_rel</code> is the usual choice when the old value is used and the new one publishes data.</li><li><strong>Call 4 is invalid.</strong> The failure order applies to a plain load (nothing is stored when the comparison fails), so it may not be <code>release</code> or <code>acq_rel</code>. <code>memory_order_acquire, memory_order_acquire</code> is the likely intent.</li><li><strong>Call 5 is valid.</strong> A release on success with a relaxed failure is the standard order for a push that publishes a node. On failure the loop only retries, so it needs no ordering.</li><li><strong>Call 6 is invalid.</strong> <code>atomic_flag_clear</code> is a store. Unlocking a test-and-set lock uses <code>release</code>.</li><li><strong>Call 7 is valid.</strong> Fences accept every order. <code>acq_rel</code> makes it both an acquire fence and a release fence, but it is still not a <code>seq_cst</code> fence and doesn't order an earlier store against a later load.</li></ol>`
      },
      {
        q: `<p>Choose the weakest correct memory order for each atomic access in a single-producer, single-consumer ring buffer.</p><p>Given:</p><ul><li>The ring holds 1,024 slots of 64-byte messages, as in a queue between one network-receive thread and one worker thread.</li><li><code>atomic_size_t head</code> (next slot to read) is written only by the consumer, and <code>atomic_size_t tail</code> (next slot to write) only by the producer. Both start at 0 and only increase.</li><li>The producer, to enqueue: load <code>tail</code>, load <code>head</code>, and if <code>tail - head</code> is 1,024 slots, report full. Otherwise copy the message into <code>slot[tail % 1024]</code> with ordinary stores, then store <code>tail + 1</code> to <code>tail</code>.</li><li>The consumer, to dequeue: load <code>head</code>, load <code>tail</code>, and if they are equal, report empty. Otherwise copy the message out of <code>slot[head % 1024]</code> with ordinary loads, then store <code>head + 1</code> to <code>head</code>.</li></ul>`,
        a: `<ol class="steps"><li><strong>Each side's own index: relaxed load.</strong> The producer is the only writer of <code>tail</code>, so it always reads its own latest value, and no other thread's data depends on that read. The same holds for the consumer's load of <code>head</code>.</li><li><strong>Producer's store to <code>tail</code>: release.</strong> It publishes the slot. The message's ordinary stores must be visible before the consumer can see the new <code>tail</code>.</li><li><strong>Consumer's load of <code>tail</code>: acquire.</strong> It pairs with the release in step 2. Once the consumer sees the new <code>tail</code>, its later loads of the slot are guaranteed to see the message.</li><li><strong>Consumer's store to <code>head</code>: release.</strong> It hands the slot back. The consumer's reads of the message must be complete before the producer can see that the slot is free, or the producer could overwrite the message while it is still being read.</li><li><strong>Producer's load of <code>head</code>: acquire.</strong> It pairs with step 4, so the producer's later stores into a freed slot come after the consumer finished reading it.</li><li><strong>No seq_cst anywhere.</strong> Each index has one writer and one reader, and every dependency runs through a release-acquire pair. On x86 all of this compiles to plain <code>mov</code> instructions. On Arm64 it compiles to <code>ldr</code>, <code>ldar</code> (or <code>ldapr</code>), and <code>stlr</code>.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>Explain when <code>atomic_compare_exchange_weak</code> and <code>atomic_compare_exchange_strong</code> differ in what they compile to and in how they behave, and when you need the strong form.</p><p>Given:</p><ul><li>Three targets: x86-64, Arm64 at Armv8.0 (no LSE), and Arm64 with LSE (for example Neoverse V2).</li><li>Two uses: a lock-free counter update in a retry loop, and a one-shot "claim this slot" CAS whose failure means another thread owns the slot.</li></ul>`,
        a: `<ol><li><strong>x86-64:</strong> both are <code>lock cmpxchg</code>, which never fails spuriously. They compile and behave the same.</li><li><strong>Armv8.0:</strong> the weak form is one <code>ldaxr</code>, compare, <code>stlxr</code> attempt. The <code>stlxr</code> can fail even when the values matched, if the reservation was lost to an interrupt, a context switch, or an eviction of the line, or because the monitor tracks a larger granule than the variable. The strong form wraps that attempt in a loop that retries until the store-exclusive succeeds or the comparison really fails.</li><li><strong>Arm64 with LSE:</strong> both are a single <code>casal</code>, which never fails spuriously. They are the same again.</li><li><strong>Retry loop:</strong> use weak. A spurious failure just costs one more pass, and the strong form's inner loop inside an outer loop only makes the code bigger.</li><li><strong>One-shot claim:</strong> use strong. There a failure means "someone else owns the slot," and a spurious failure would wrongly give up a free slot. With weak, it would have to be wrapped in a loop that re-checks the value, which is exactly what strong does.</li><li><strong>The same holds on any LL/SC machine</strong> (RISC-V <code>LR</code>/<code>SC</code>, POWER <code>lwarx</code>/<code>stwcx.</code>), which is why the weak form exists at all.</li></ol>`
      },
      {
        q: `<p>A thread pool keeps a 32-bit mask of idle workers in an <code>atomic_uint</code>. Explain the x86-64 code GCC 15 emits for each of the three claim functions below, and which one to use.</p><p>Given:</p><ul><li>Variant 1: <code>old = atomic_fetch_or(&amp;mask, 1u &lt;&lt; k); return old;</code></li><li>Variant 2: <code>return atomic_fetch_or(&amp;mask, 1u &lt;&lt; k) &amp; (1u &lt;&lt; k);</code></li><li>Variant 3: <code>atomic_fetch_or(&amp;mask, 1u &lt;&lt; k);</code> with the result unused.</li><li>The caller only needs to know whether bit <code>k</code> was already set.</li><li>64 threads on a 2-socket server update the mask often.</li></ul>`,
        a: `<ol><li><strong>Variant 1 becomes a <code>lock cmpxchg</code> loop.</strong> x86 has no locked instruction that ORs memory and returns the old value. <code>lock xadd</code> exists only for add. So GCC loads the mask, ORs it in a register, and tries <code>lock cmpxchg</code>, retrying if the mask changed in between.</li><li><strong>Variant 2 becomes one <code>lock bts</code>.</strong> When only bit <code>k</code> of the old value is used, GCC recognizes the pattern and emits <code>lock bts [mask], k</code>, which sets the bit and returns its old value in the carry flag. It never fails and never retries.</li><li><strong>Variant 3 becomes <code>lock or</code>.</strong> With the result unused, the compiler can use the plain locked OR. But the caller then can't tell whether bit <code>k</code> was already set, so variant 3 doesn't meet the requirement.</li><li><strong>Why it matters with 64 threads:</strong> every locked instruction needs the line in M state, and moving it between sockets costs 100 to 200 ns. The <code>lock cmpxchg</code> loop needs a load and then a CAS, and if another thread updates the mask between them, it loses the line and pays again. Under heavy contention the retries multiply the transfers. <code>lock bts</code> takes the line once per claim.</li><li><strong>Use variant 2.</strong> It returns exactly what the caller needs, compiles to one instruction that always succeeds, and on Arm64 with LSE becomes one <code>ldsetal</code> either way.</li></ol>`
      }
    ]
  }
}
]);
