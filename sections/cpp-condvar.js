/* Page of the region Concurrency in C and C++ (conc), registered with addPages().
   Condition Variables and the Bounded Queue: five rules for waiting, each
   derived from the interleaving that breaks without it, and the queue that
   follows all five. Writing rules: tools/STYLE.md. */

addPages("conc", [
{
  id: "condition-variables",
  region: "conc",
  title: "Condition Variables and the Bounded Queue",
  sections: [
    { id: "sleep", label: "A Place to Sleep" },
    { id: "same-mutex", label: "Rule 1: Change Predicate State Under the Same Mutex" },
    { id: "predicate", label: "Rule 2: Always Wait with a Predicate" },
    { id: "two-cvs", label: "Rule 3: One Condition Variable per Reason to Sleep" },
    { id: "notify", label: "Rule 4: Notify One or Notify All" },
    { id: "outside", label: "Rule 5: Run the Job Outside the Lock" },
    { id: "shutdown", label: "Shutdown and the Whole Queue" }
  ],
  body: `
<p>A mutex lets a thread wait for another thread to leave a critical section. It gives no way to wait for something to become <em>true</em>, such as "the queue has an item". This page builds the standard answer, a condition variable, and uses it for the structure at the center of most thread pools: a bounded queue. Each of the five rules below exists because of something specific that goes wrong without it, so each section shows that failure. Where the failure is an interleaving of threads, a table traces it, with time running down and one step per row.</p>

<h3 id="sec-sleep">A Place to Sleep</h3>
<p>A thread pool has three parts. A <strong>job</strong> is one callable, such as a <code>std::function&lt;void()&gt;</code>. <strong>Producers</strong> are the threads that call <code>submit</code> to hand the pool a job. <strong>Workers</strong>, also called consumers, are the threads the pool owns, and each one takes a job, runs it, and comes back for the next. The queue sits between the two groups, and <code>submit</code> pushes onto it. It is bounded, meaning it holds at most a fixed number of jobs, because otherwise producers that outrun the workers would grow it until memory runs out. A mutex guards it, for the reasons on <a href="#/sync/mutex">What a Mutex Guarantees</a>.</p>
<p>Now a worker locks the mutex and finds the queue empty. It has two obvious choices, and both are bad. It can unlock and try again in a loop, but then an idle pool burns a whole core per worker to learn, over and over, that nothing has changed. Or it can sleep while it holds the mutex, but then no producer can ever lock the mutex to push, so the event it is waiting for can't happen. The worker has to release the mutex and go to sleep. Doing those as two separate steps leaves a gap between them, and a producer that pushes in the gap announces the job to a thread that isn't asleep yet. The worker then sleeps anyway, next to a queue with a job in it.</p>
<p>A condition variable closes that gap. Despite the name, it holds no condition and checks nothing. It is only a place to sleep and a way to wake whoever sleeps there. The condition, called the <strong>predicate</strong>, lives in your own variables, and your code checks it while holding the mutex. If it is false, you call <code>wait()</code>, which releases the mutex and goes to sleep as one step with respect to any thread that changes the state under that mutex. Before it returns, it locks the mutex again, so the code after it can safely look at the state. That is why <code>wait()</code> takes a <code>std::unique_lock</code>, which can unlock and lock again, and not a <code>std::lock_guard</code>, which has no operation except to unlock when it is destroyed.</p>
<p>The waking side is <code>notify_one()</code>, which wakes one sleeping thread, and <code>notify_all()</code>, which wakes all of them. A notify is not saved. If nobody is waiting, it does nothing, and a thread that starts to wait a moment later won't hear of it. A semaphore behaves differently: each post adds 1 to a count, so a post with nobody waiting lets a later wait straight through. A condition variable can afford to forget, because the memory of what happened is in the state that the mutex guards. A thread that arrives late reads that state and never needs the notify. This only works if every thread checks the state before it sleeps, and the first two rules follow from that.</p>
<p>A <strong>simplified model</strong> shows how "one step" can be built from separate operations. (glibc's implementation is more involved, because it also has to track which waiters a notify is meant for.) Let the condition variable be a futex word that counts notifies. <code>wait()</code> does three things: it reads the counter, unlocks the mutex, and asks the kernel to sleep only if the counter still holds the value it read. That last operation is the futex wait from <a href="#/spinlocks-futex/futex">Sleeping Locks and the Futex</a>, and the kernel makes the comparison and the sleep indivisible (<a href="#/spinlocks-futex/futex-kernel">Inside the Futex System Call</a> shows how). A notify adds 1 to the counter and then wakes sleepers. So a notify that lands in the gap is not lost:</p>
<div class="tbl"><table>
<thead><tr><th>Step</th><th>Worker, in <code>wait()</code></th><th>Producer</th></tr></thead>
<tbody>
<tr><td>1</td><td>Reads the counter: 5</td><td></td></tr>
<tr><td>2</td><td>Unlocks the mutex</td><td></td></tr>
<tr><td>3</td><td></td><td>Locks the mutex, pushes a job, unlocks</td></tr>
<tr><td>4</td><td></td><td>Notifies: the counter becomes 6, and there is no sleeper to wake yet</td></tr>
<tr><td>5</td><td>Asks the kernel to sleep if the counter is still 5. It is 6, so the kernel refuses</td><td></td></tr>
<tr><td>6</td><td>Locks the mutex again and returns from <code>wait()</code></td><td></td></tr>
</tbody>
</table></div>
<p>The order of steps 1 and 2 matters. The worker reads the counter while it still holds the mutex, so any change made under the mutex after the worker's check, and the notify that follows it, must come after the read and make the counter differ. Notice also that the worker returned without ever sleeping, and that nobody aimed that wakeup at it in particular. A return from <code>wait()</code> says very little, which is the subject of Rule 2.</p>

<h3 id="sec-same-mutex">Rule 1: Change Predicate State Under the Same Mutex</h3>
<p><strong>The rule:</strong> any state that a predicate reads is changed while holding the mutex that the waiters use, even if it is a single <code>bool</code>, and even if it is atomic. The notify may come after the unlock. The change may not come outside the lock.</p>
<p>The reason is what the mutex covers on the waiting side. A worker holds it from the moment it checks the predicate until <code>wait()</code> releases it, and by then the worker counts as waiting. A writer that needs the same mutex can therefore run before the check or after the worker is waiting, and nowhere in between. Those are the two safe cases: in the first the check sees the new state, and in the second the notify reaches the worker. A writer that skips the mutex can land in between, where neither happens.</p>
<p>A stop flag is where this usually goes wrong, because a flag looks too simple to need a lock. Here the pool's destructor sets an atomic <code>stop</code> without the mutex, and one worker is about to wait:</p>
<div class="tbl"><table>
<thead><tr><th>Step</th><th>Worker</th><th>Destructor</th></tr></thead>
<tbody>
<tr><td>1</td><td>Locks the mutex and checks: <code>stop</code> is false and the queue is empty</td><td></td></tr>
<tr><td>2</td><td></td><td>Sets <code>stop = true</code> and calls <code>notify_all</code>. Nobody is asleep, so it wakes no one</td></tr>
<tr><td>3</td><td>Goes to sleep, having already checked <code>stop</code></td><td></td></tr>
<tr><td>4</td><td></td><td>Calls <code>join()</code> and hangs forever</td></tr>
</tbody>
</table></div>
<p>This is a <strong>lost wakeup</strong>. The counter in the model doesn't help, because the notify comes before <code>wait()</code> reads the counter. The worker reads the value that already includes the notify, the kernel finds it unchanged, and the worker sleeps. No later notify is coming, since the destructor has nothing left to do except wait for this worker.</p>
<p>With the change made under the mutex, step 2 can't happen where it did. The destructor blocks until the worker is waiting:</p>
<div class="tbl"><table>
<thead><tr><th>Step</th><th>Worker</th><th>Destructor</th></tr></thead>
<tbody>
<tr><td>1</td><td>Locks the mutex and checks: <code>stop</code> is false and the queue is empty</td><td></td></tr>
<tr><td>2</td><td></td><td>Tries to lock the mutex and blocks</td></tr>
<tr><td>3</td><td><code>wait()</code> releases the mutex and sleeps</td><td></td></tr>
<tr><td>4</td><td></td><td>Gets the mutex, sets <code>stop = true</code>, unlocks</td></tr>
<tr><td>5</td><td></td><td>Calls <code>notify_all</code>, which wakes the worker, then calls <code>join()</code></td></tr>
<tr><td>6</td><td>Locks the mutex again, sees <code>stop == true</code>, and exits</td><td></td></tr>
<tr><td>7</td><td></td><td><code>join()</code> returns</td></tr>
</tbody>
</table></div>
<p>If the destructor locks first instead, the worker can't check until <code>stop</code> is already true, so it sees the flag and never waits. There is no third order.</p>
<p>Making <code>stop</code> atomic solves a different problem. It removes the data race, so the read and the write are well defined, but the lost wakeup is not a race on <code>stop</code>. Every access to it can be perfectly ordered, and the check still happens before the change and the sleep after the notify. ThreadSanitizer stays silent for the same reason: there is no data race to report. Once the flag is changed and read only under the mutex, it doesn't need to be atomic at all, and a plain <code>bool</code> is enough.</p>
<p>The notify can come after the unlock because by then the state is already correct. Any thread that checks from now on sees it, and any thread that checked earlier is waiting and can be woken. Moving the notify out of the critical section also means that the woken thread doesn't immediately block on a mutex that the notifier still holds.</p>

<h3 id="sec-predicate">Rule 2: Always Wait with a Predicate</h3>
<p><strong>The rule:</strong> never call a bare <code>wait(lock)</code>, and never guard it with an <code>if</code>. Use <code>cv.wait(lock, pred)</code>, which is defined as this loop:</p>
<pre><code>while (!pred()) cv.wait(lock);</code></pre>
<p>The loop is needed because a return from <code>wait()</code> means "check again", not "the condition is true". There are two reasons. The standard allows spurious wakeups, where <code>wait()</code> returns although nobody notified. And even after a real notify, the woken thread doesn't own the mutex yet. It has to compete for it, and another thread can get there first and take the item. An <code>if</code> checks once, before the sleep, and trusts that answer after it:</p>
<div class="tbl"><table>
<thead><tr><th>Step</th><th>Worker A</th><th>Worker B</th><th>Producer</th></tr></thead>
<tbody>
<tr><td>1</td><td>Finds the queue empty and sleeps</td><td>Is running an earlier job</td><td></td></tr>
<tr><td>2</td><td>Wakes, but doesn't have the mutex yet</td><td></td><td>Pushes one item and notifies</td></tr>
<tr><td>3</td><td></td><td>Finishes its job, takes the mutex, pops the item, unlocks</td><td></td></tr>
<tr><td>4</td><td>Gets the mutex, doesn't recheck, and pops an empty queue: undefined behavior</td><td></td><td></td></tr>
</tbody>
</table></div>
<p>Nobody misbehaved here. B never slept, so it had no reason to wait its turn, and taking an available item is what a worker should do. In libstdc++, A's <code>front()</code> on the empty <code>std::queue</code> then refers to an element that is no longer there, and <code>pop()</code> moves the queue's bookkeeping past its end, so the failure may show up much later and somewhere else. With the loop, A checks again at step 4, finds the queue empty, and goes back to sleep. B's theft costs one wasted wakeup and nothing more.</p>
<p>The loop also makes every other mistake in the direction of <em>too many</em> wakeups harmless. A thread that is woken for no reason checks, sees false, and sleeps again, so extra notifies can cost time but never correctness. Too few wakeups can still hang the program, and the next two rules are about those.</p>

<h3 id="sec-two-cvs">Rule 3: One Condition Variable per Reason to Sleep</h3>
<p><strong>The rule:</strong> threads that wait for different things sleep on different condition variables. This is about kinds of waiters, not about parts of a predicate. "Stopped or not empty" has two parts, but every worker waits for the same thing, so one condition variable is right for it.</p>
<p>A bounded queue has two reasons to sleep. Workers sleep because it is empty, and producers sleep because it is full. The trouble with putting both on one condition variable is that <code>notify_one</code> wakes one waiter and you don't choose which. A wakeup meant for a worker can go to a producer, which can't use it. The producer checks, sees a full queue, and goes back to sleep, and it does not pass the wakeup on. Rule 2 kept the producer correct, but the wakeup is gone.</p>
<p>That can stop the whole program. Take one shared condition variable, <code>notify_one</code>, a capacity of 1, workers W1 and W2, and producers P1, P2 and P3:</p>
<div class="tbl"><table>
<thead><tr><th>Step</th><th>W1</th><th>W2</th><th>P1</th><th>P2</th><th>P3</th></tr></thead>
<tbody>
<tr><td>1</td><td>Finds the queue empty, sleeps</td><td>Finds the queue empty, sleeps</td><td></td><td></td><td></td></tr>
<tr><td>2</td><td>Is woken by P1, doesn't have the mutex yet</td><td></td><td>Pushes (queue full), notifies. P1 is done</td><td></td><td></td></tr>
<tr><td>3</td><td></td><td></td><td></td><td>Finds the queue full, sleeps</td><td>Finds the queue full, sleeps</td></tr>
<tr><td>4</td><td>Pops (queue empty), notifies. Loops, finds the queue empty, sleeps</td><td></td><td></td><td>Is woken by W1, but hasn't run yet</td><td></td></tr>
<tr><td>5</td><td></td><td></td><td></td><td>Pushes (queue full), notifies</td><td>Is woken by P2: the wrong kind of thread</td></tr>
<tr><td>6</td><td></td><td></td><td></td><td></td><td>Finds the queue full, sleeps again. The wakeup is used up</td></tr>
<tr><td>7</td><td></td><td></td><td></td><td>Submits again, finds the queue full, sleeps</td><td></td></tr>
</tbody>
</table></div>
<p>At the end W1, W2, P2 and P3 are all asleep, and there is an item in the queue. Either worker could take it, but only a push or a pop sends a notify, and every thread that could push or pop is asleep. It is a deadlock, although a different one from the cycle of locks on <a href="#/lock-hazards/deadlock">Deadlock</a>: no thread holds a mutex, so a tool that looks for lock cycles finds nothing.</p>
<p>The outcome depends on timing. In step 5 the notify could have picked W1 or W2, and then everything would have continued. In step 4, if P2 had run before W1 came back to the empty queue, W1 would have found an item. The bug therefore tends to pass every light test and appear only under load, when many threads of both kinds are near the queue at once. The capacity hides it too. A search through every interleaving of this design, for capacities of 1 to 5 and up to 8 threads of each kind, finds the deadlock exactly when the threads that keep using the queue number at least its capacity plus 2. A queue that is large compared with the thread count can thus hide the hang until someone adds threads or shrinks the queue, while a shared condition variable keeps sending some wakeups to threads that can't use them.</p>
<p>The fix is to give each reason its own condition variable. Workers wait on <code>not_empty</code> and producers wait on <code>not_full</code>. A push makes the queue not empty, so it notifies <code>not_empty</code>, where only workers sleep. A pop makes room, so it notifies <code>not_full</code>, where only producers sleep. At step 5, P2's notify can then only reach a worker, and the worker pops. The same search finds no deadlock with two condition variables.</p>
<div class="callout"><strong>Say It in an Interview.</strong> "The queue is bounded, so threads sleep for two reasons: workers because it's empty, producers because it's full. If they share one condition variable, <code>notify_one</code> can wake the wrong kind. That thread rechecks, goes back to sleep, and the wakeup is wasted. In the worst case everyone is asleep with work still in the queue. Two condition variables send every wakeup to a thread that can use it."</div>

<h3 id="sec-notify">Rule 4: Notify One or Notify All</h3>
<p><strong>The rule:</strong> use <code>notify_one</code> when the change lets one thread make progress, and <code>notify_all</code> when every waiter needs to know about it. One push adds one item, which one worker can take, so waking a second worker for it is pointless. A shutdown concerns every thread that sleeps, so all of them have to wake.</p>
<p><strong>Too many wakeups</strong> are slow. The deadlock in Rule 3 can also be fixed by keeping one shared condition variable and always calling <code>notify_all</code>. That is correct: whatever the change was, every thread that could use it is woken and rechecks. But suppose 10 workers and 5 producers are asleep on it when a push notifies. (Both kinds can be asleep together: with a capacity of 1, the producers can find the queue full in the short time between that push and its notify.) The push wakes 15 threads. They all contend for one mutex, so they come through one at a time, one worker gets the item, and the rest find nothing to do and go back to sleep. This is the <strong>thundering herd</strong>. Each useless wakeup costs a futex wake, two context switches and a turn on a contended mutex (<a href="#/context-switch">Context Switching</a>), which can add up to far more than the push itself.</p>
<p><strong>Too few wakeups</strong> are wrong. If the pool calls <code>notify_one</code> at shutdown, one sleeping worker wakes, sees <code>stop</code>, and exits. It doesn't notify anyone on the way out, so the other workers stay asleep, and <code>join()</code> hangs on the first of them.</p>
<p>The two mistakes are not equally bad. Because of Rule 2, an unnecessary <code>notify_all</code> only wastes time, while a <code>notify_one</code> in the wrong place can hang the program. When it isn't clear that any single waiter can use the change, <code>notify_all</code> is the safe choice.</p>

<h3 id="sec-outside">Rule 5: Run the Job Outside the Lock</h3>
<p><strong>The rule:</strong> pop the job, unlock, and only then run it. The mutex protects the queue. Once the job has been moved out of the queue into the worker's own variable, no other thread can reach it, so there is nothing left for the mutex to protect.</p>
<p>Holding the lock while the job runs undoes the point of having a pool. Take 4 workers on free cores and jobs of 10 ms each. Under the lock only one job runs at a time, so the pool completes at most one job per 10 ms, which is 100 jobs per second, exactly what a single thread would do. With the unlock first, the 4 workers run 4 jobs at a time, for up to 400 jobs per second. The producers suffer as well. A <code>push</code> needs the same mutex, so <code>submit</code> blocks for as long as the current job runs, even when the queue has plenty of room.</p>
<p>It can also be a correctness bug. A job may call <code>submit()</code> on its own pool, for example to split its work into smaller pieces. If the worker still holds the mutex, that call locks a <code>std::mutex</code> that its own thread already holds, which is undefined behavior and usually a deadlock (<a href="#/spinlocks-futex/pthread-mutex">From std::mutex to the Futex</a>). Unlocking first removes that problem, but not every problem with such jobs. If the queue is full, <code>submit</code> sleeps until a worker pops, and if every worker is inside a job that is doing the same, no worker is left to pop. Jobs that submit to their own bounded pool need a version of <code>push</code> that returns when the queue is full instead of waiting.</p>

<h3 id="sec-shutdown">Shutdown and the Whole Queue</h3>
<p>Shutdown uses all five rules, so it is a good test of whether they fit together. The pool's destructor does it in this order:</p>
<ol>
<li><strong>Lock the mutex, set <code>stop</code>, and unlock</strong>, because the flag is part of both predicates and Rule 1 applies to it.</li>
<li><strong>Call <code>notify_all</code> on both condition variables</strong>, because threads may be asleep for either reason, and all of them need to know.</li>
<li><strong>Join every worker</strong>, because the queue and its mutex must stay alive until the last thread has finished with them. For the same reason, producers must have returned from <code>push</code> before the queue is destroyed.</li>
</ol>
<p>The worker's predicate is "stopped or not empty". When it returns, the worker looks at the queue rather than at <code>stop</code>, and that decides what happens to jobs that are still queued. If there is a job, the worker takes it even though the pool is stopping. It exits only when <code>stop</code> is true <em>and</em> the queue is empty, so everything that was accepted before the shutdown still runs.</p>
<p>Producers need <code>stop</code> in their predicate too. Without it, a producer blocked on a full queue wakes only when a pop happens to notify it. While the workers drain the queue, each pop wakes at most one producer, and after the last pop no more notifies come, so if more producers are blocked than there are jobs left, some may never wake. The ones that do wake would push jobs behind the shutdown, possibly after the last worker has gone. With <code>stop</code> in the predicate, every blocked producer wakes at step 2, and <code>push</code> returns false to say that the job was not accepted.</p>
<p>The complete queue:</p>
<pre><code>template &lt;class T&gt;
class BoundedQueue {
public:
    explicit BoundedQueue(std::size_t cap) : cap_(cap) {}

    bool push(T item) {
        {
            std::unique_lock lock(m_);
            not_full_.wait(lock, [&amp;] { return stop_ || q_.size() &lt; cap_; });
            if (stop_) return false;
            q_.push(std::move(item));
        }
        not_empty_.notify_one();
        return true;
    }

    bool pop(T&amp; out) {
        {
            std::unique_lock lock(m_);
            not_empty_.wait(lock, [&amp;] { return stop_ || !q_.empty(); });
            if (q_.empty()) return false;   <span class="cm">// stopped and drained</span>
            out = std::move(q_.front());
            q_.pop();
        }
        not_full_.notify_one();
        return true;
    }

    void shutdown() {
        {
            std::lock_guard lock(m_);
            stop_ = true;
        }
        not_empty_.notify_all();
        not_full_.notify_all();
    }

private:
    std::mutex m_;
    std::condition_variable not_empty_, not_full_;
    std::queue&lt;T&gt; q_;
    std::size_t cap_;
    bool stop_ = false;
};

<span class="cm">// Worker loop: the job runs after pop() has released the mutex.</span>
<span class="cm">// while (queue.pop(job)) job();</span></code></pre>
<p>Each part of it answers to one rule:</p>
<ul>
<li><strong>Rule 1, same mutex:</strong> <code>q_</code> and <code>stop_</code> are only ever changed inside a block that holds <code>m_</code>, which is why <code>stop_</code> can be a plain <code>bool</code>. The inner braces end each critical section before the notify.</li>
<li><strong>Rule 2, predicate:</strong> both waits pass a lambda, so a woken thread always rechecks under the lock, and the lines after the wait can rely on what the lambda said.</li>
<li><strong>Rule 3, two condition variables:</strong> <code>push</code> waits on <code>not_full_</code> and notifies <code>not_empty_</code>, and <code>pop</code> does the reverse, so a wakeup always reaches the kind of thread that the change helps.</li>
<li><strong>Rule 4, one or all:</strong> a push or a pop creates one item or one free slot, so it calls <code>notify_one</code>. Shutdown concerns everyone, so it calls <code>notify_all</code>.</li>
<li><strong>Rule 5, outside the lock:</strong> <code>pop</code> moves the job into the caller's variable and returns with the mutex released, so the worker loop can't run a job under the lock even by accident.</li>
</ul>
<p>One piece of job code can still run under the lock. The worker loop reuses the variable <code>job</code>, so it holds the finished job until the next <code>pop</code> assigns over it. That assignment, <code>out = std::move(q_.front())</code>, destroys the old callable and everything it captured, and it runs inside the critical section. Usually that is just a <code>free</code>. But if a capture's destructor is slow, every other thread waits for it, and if it calls <code>submit</code>, the thread locks a mutex it already holds. When jobs can own such objects, clear the variable before going back to the queue:</p>
<pre><code>while (queue.pop(job)) {
    job();
    job = nullptr;   <span class="cm">// destroy the captures here, outside the lock</span>
}</code></pre>
<p>To check a queue like this yourself, run several producers and workers under <code>-fsanitize=thread</code>, call <code>shutdown()</code> while jobs are still queued, and count: the jobs that ran must equal the <code>push</code> calls that returned true. ThreadSanitizer finds a missing lock. It doesn't find a lost wakeup, which appears only as a test that never finishes, so give the test a timeout as well. Use a capacity of 1 or 2 with more threads than that, since a small queue makes the waits, and the bugs in them, far more frequent.</p>
<p class="refs">References: ISO/IEC 14882:2020 (C++20), sections [thread.condition] (condition variables, including spurious wakeups and the definition of wait with a predicate) and [thread.mutex.requirements] (mutexes) · Williams, <em>C++ Concurrency in Action</em>, 2nd ed., chapter 4 (waiting for an event) and chapter 9 (thread pools) · Arpaci-Dusseau and Arpaci-Dusseau, <em>Operating Systems: Three Easy Pieces</em>, chapter 30 (condition variables and the bounded buffer) · Drepper, "Futexes Are Tricky," 2011 · Queue compiled with g++ 15.2.0 (libstdc++ 15, glibc 2.43) at -std=c++20 -O2 -Wall -Wextra and stress-tested under ThreadSanitizer, AddressSanitizer and UndefinedBehaviorSanitizer, including shutdowns with jobs still queued</p>`,
  practice: {
    guided: [
      {
        q: `<p>A logging library sometimes writes a record milliseconds late. For each of three timings, trace the flusher's wait, say whether the wakeup is lost, and find how long the first record waits before the flusher handles it.</p><p>Given:</p><ul><li>The flusher thread runs <code>std::unique_lock lock(m);</code> and then <code>cv.wait(lock, [&amp;] { return pending.load() &gt; 0; });</code>. <code>pending</code> is a <code>std::atomic&lt;int&gt;</code> that starts at 0.</li><li>Use the simplified model of a condition variable. A notify adds 1 to a counter and wakes any sleeper. <code>wait()</code> reads the counter, unlocks <code>m</code>, and asks the kernel to sleep only if the counter still holds the value it read.</li><li>The counter starts at 17.</li><li>The flusher locks <code>m</code> at 0 ns, evaluates the predicate at 20 ns, reads the counter at 60 ns, unlocks <code>m</code> at 80 ns, and the kernel compares the counter at 480 ns.</li><li>In cases 1 and 2, the logging thread runs <code>pending.fetch_add(1); cv.notify_one();</code> and never locks <code>m</code>.<ul><li>Case 1: the add happens at 30 ns and the notify at 40 ns.</li><li>Case 2: the add happens at 100 ns and the notify at 110 ns.</li></ul></li><li>In case 3, the logging thread is fixed to lock <code>m</code> around the add. It asks for <code>m</code> at 30 ns, gets it at 140 ns, adds at 150 ns, unlocks at 160 ns, and notifies at 170 ns.</li><li>The logging thread logs its next record 5 ms after the first. In case 1, that add happens at 5,000,030 ns and its notify at 5,000,040 ns.</li><li>There are no spurious wakeups. Waking up, relocking <code>m</code> and rechecking the predicate take no time.</li><li>A record's wait runs from its add to the moment the flusher sees <code>pending &gt; 0</code>.</li></ul>`,
        a: `<ol class="steps"><li><strong>Case 1: the change lands after the check.</strong> At 20 ns the predicate reads 0 and is false. The add at 30 ns and the notify at 40 ns both come after that check, and the notify raises the counter from 17 to 18 while nobody is asleep. At 60 ns <code>wait()</code> reads 18. At 480 ns the kernel finds 18 again, so the flusher goes to sleep with a record pending. The wakeup is <strong>lost</strong>.</li><li><strong>Case 1: how long the record waits.</strong> Nothing wakes the flusher until the next record's notify at 5,000,040 ns. It then sees <code>pending</code> at 2 and handles both records.<div class="math chain"><span>\\(\\displaystyle t_1 = 5{,}000{,}040\\ \\text{ns} - 30\\ \\text{ns} \\)</span><span>\\(\\displaystyle = 5{,}000{,}010\\ \\text{ns} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{5.0}\\ \\textbf{ms} \\)</span></div>The next record hides the bug, because it turns a hang into a delay. The last record before a quiet period would wait until logging resumed, however long that took.</li><li><strong>Case 2: the change lands after the counter is read.</strong> At 60 ns <code>wait()</code> reads 17. The notify at 110 ns raises the counter to 18. At 480 ns the kernel compares 18 with 17 and refuses to sleep, so <code>wait()</code> relocks <code>m</code>, the predicate reads 1, and the flusher continues. The wakeup is <strong>not lost</strong>.<div class="math chain"><span>\\(\\displaystyle t_2 = 480\\ \\text{ns} - 100\\ \\text{ns} \\)</span><span>\\(\\displaystyle = \\mathbf{380}\\ \\textbf{ns} \\)</span></div>The code is the same as in case 1. Only the timing differs, which is why the late records are occasional.</li><li><strong>Case 3: the lock moves the change.</strong> The logging thread wants to add at the same moment as in case 1, but the flusher holds <code>m</code> until 80 ns. By the time the add can happen, <code>wait()</code> has already read 17. The notify at 170 ns makes the counter 18, and the kernel refuses to sleep at 480 ns. The wakeup is <strong>not lost</strong>.<div class="math chain"><span>\\(\\displaystyle t_3 = 480\\ \\text{ns} - 150\\ \\text{ns} \\)</span><span>\\(\\displaystyle = \\mathbf{330}\\ \\textbf{ns} \\)</span></div></li><li><strong>Why no timing breaks the fixed version.</strong> The dangerous window runs from the check at 20 ns to the counter read at 60 ns, and the flusher holds <code>m</code> for all of it. An add under <code>m</code> happens either before the flusher locks, and then the predicate sees it, or after the flusher unlocks, and then its notify comes after the counter read. <code>pending</code> was atomic in all three cases, so atomicity was never what was missing.</li></ol>`
      },
      {
        q: `<p>A compression service holds its queue's mutex while each job runs. How many jobs per second does it complete, how many would it complete if it unlocked first, and does the speedup stay the same for much shorter jobs?</p><p>Given:</p><ul><li>The server has a 32-core AMD EPYC 9354. 16 workers are pinned to their own cores, and the producers run on other cores.</li><li>A job compresses one 64 KiB block and takes 250 µs of CPU time.</li><li>Each push holds the mutex for 150 ns, and each pop holds it for 150 ns. Both times include passing the lock between cores.</li><li>Every job needs one push and one pop. The producers are fast enough that the queue is never empty, and the queue is never full.</li><li>In the first version, a worker holds the mutex from the start of its pop until the job has finished. In the second version, it holds it only for the pop.</li><li>For the second version, find two limits: the rate at which 16 workers can loop (pop, then run the job) without ever waiting for the lock, and the rate at which the mutex can serve one push and one pop per job. Take the smaller limit as the throughput.</li><li>The shorter jobs take 2 µs each, and everything else stays the same.</li></ul>`,
        a: `<ol class="steps"><li><strong>Job inside the lock.</strong> Everything that needs the mutex happens one at a time, and that now includes the job. Each job occupies the mutex for its push, its pop and its whole run time, so the number of workers doesn't appear in the formula.<div class="math chain"><span>\\(\\displaystyle R_{\\text{in}} = \\frac{1\\ \\text{job}}{150\\ \\text{ns} + 150\\ \\text{ns} + 250{,}000\\ \\text{ns}} \\)</span><span>\\(\\displaystyle = \\frac{1\\ \\text{job}}{250{,}300\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\frac{\\mathbf{3{,}995}\\ \\textbf{jobs}}{1\\ \\text{s}} \\)</span></div></li><li><strong>Job outside the lock: the workers' limit.</strong> Each worker completes one job per pop plus run time, and 16 of them do so in parallel.<div class="math chain"><span>\\(\\displaystyle R_{\\text{workers}} = \\frac{16\\ \\text{jobs}}{150\\ \\text{ns} + 250{,}000\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\frac{63{,}962\\ \\text{jobs}}{1\\ \\text{s}} \\)</span></div></li><li><strong>Job outside the lock: the mutex's limit.</strong> Each job now occupies the mutex only for its push and its pop.<div class="math chain"><span>\\(\\displaystyle R_{\\text{mutex}} = \\frac{1\\ \\text{job}}{150\\ \\text{ns} + 150\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\frac{3{,}333{,}333\\ \\text{jobs}}{1\\ \\text{s}} \\)</span></div>The workers' limit is far lower, so the throughput is about <strong>63,962 jobs/s</strong>. The mutex is nearly idle.</li><li><strong>Speedup for 250 µs jobs.</strong><div class="math chain"><span>\\(\\displaystyle S = \\frac{16\\ \\text{jobs}}{150\\ \\text{ns} + 250{,}000\\ \\text{ns}} \\times \\frac{250{,}300\\ \\text{ns}}{1\\ \\text{job}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{16.0\\times} \\)</span></div>All 16 workers now count. The first version was using one of them at a time. (The exact ratio is slightly above 16, because the first version also makes every push wait for the running job.)</li><li><strong>2 µs jobs inside the lock.</strong><div class="math chain"><span>\\(\\displaystyle R_{\\text{in}}' = \\frac{1\\ \\text{job}}{150\\ \\text{ns} + 150\\ \\text{ns} + 2{,}000\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\frac{434{,}783\\ \\text{jobs}}{1\\ \\text{s}} \\)</span></div></li><li><strong>2 µs jobs outside the lock.</strong> The workers could now loop much faster.<div class="math chain"><span>\\(\\displaystyle R_{\\text{workers}}' = \\frac{16\\ \\text{jobs}}{150\\ \\text{ns} + 2{,}000\\ \\text{ns}} \\)</span><span>\\(\\displaystyle \\approx \\frac{7{,}441{,}860\\ \\text{jobs}}{1\\ \\text{s}} \\)</span></div>That is more than the mutex can serve, and the mutex's limit doesn't depend on the job, so the throughput is about <strong>3,333,333 jobs/s</strong>.</li><li><strong>Speedup for 2 µs jobs.</strong><div class="math chain"><span>\\(\\displaystyle S' = \\frac{1\\ \\text{job}}{150\\ \\text{ns} + 150\\ \\text{ns}} \\times \\frac{2{,}300\\ \\text{ns}}{1\\ \\text{job}} \\)</span><span>\\(\\displaystyle \\approx \\mathbf{7.7\\times} \\)</span></div></li><li><strong>What it means.</strong> The speedup does not stay the same. Unlocking first removes the job from the serial part, but the push and the pop are still serial. For long jobs they are negligible. For 2 µs jobs they are the bottleneck, and more than half of the workers' capacity goes unused. The next step is then to take the lock less often, for example by popping several jobs at a time or giving each worker its own queue.</li></ol>`
      }
    ],
    interview: [
      {
        q: `<p>A trading system's log queue hangs under load with every thread asleep and the queue full. Explain how it got there, find the fewest producers that make this sequence possible, and compare two fixes.</p><p>Given:</p><ul><li>One writer thread pops records and writes them to disk. 20 trading threads push records, in a loop.</li><li>The queue holds 8 records. Push waits for "not full" and pop waits for "not empty", both with a predicate loop and with every change made under one mutex.</li><li>Both waits use the same condition variable, and both push and pop call <code>notify_one</code> after unlocking.</li><li>A debugger attached to the hung process shows the writer in pop's wait, all 20 trading threads in push's wait, and 8 records in the queue.</li><li>Start your sequence from a moment when the disk has stalled: the queue is full, all 20 trading threads are asleep, and the writer is about to pop.</li><li>For the fewest producers, consider sequences that start from the same kind of moment: a full queue, every producer asleep, and the writer about to pop. A notify may wake any sleeping thread. Assume that each notify happens right after its unlock, before any other thread runs.</li><li>Fix A keeps one condition variable and changes every <code>notify_one</code> to <code>notify_all</code>. Under load it was measured at 30,000 records/s and 13 wakeups per record, of which 1 is useful. Each wakeup costs 5 µs of CPU time.</li><li>Fix B uses two condition variables and keeps <code>notify_one</code>.</li></ul>`,
        a: `<ol class="steps"><li><strong>The writer drains the queue.</strong> It pops 8 records. Each pop makes room for one record and sends one notify, and all the sleepers are trading threads, so 8 of them are woken. Call them P1 to P8. Suppose none of them gets the mutex until the writer is done. The writer comes back, finds the queue empty, and goes to sleep, on the same condition variable as the 12 trading threads that are still there.</li><li><strong>The woken producers fill it.</strong> P1 to P8 each push one record, and each push sends one notify. That notify is meant for the writer. There are 13 sleepers, though, and <code>notify_one</code> doesn't let you choose, so all 8 notifies can go to trading threads, P9 to P16.</li><li><strong>The wakeups are used up.</strong> The queue is full again. P9 to P16 wake, find it full, and go back to sleep without notifying anyone, because they changed nothing. P1 to P8 come back with their next records, find it full, and sleep too. P17 to P20 were asleep all along. The writer is asleep with 8 records waiting, and only a push or a pop would send another notify. This is exactly the state in the debugger.</li><li><strong>The fewest producers.</strong> The writer's 8 pops free 8 slots and wake 8 producers. Those must send 8 notifies to fill the queue, and every one of them has to miss the writer, so each needs its own sleeping producer to land on. That takes the 8 producers that push plus 8 more that are woken by mistake.<div class="math chain"><span>\\(\\displaystyle n = 8\\ \\text{producers} + 8\\ \\text{producers} \\)</span><span>\\(\\displaystyle = \\mathbf{16}\\ \\textbf{producers} \\)</span></div>With 15 producers, at most 7 are still asleep when the 8 pushes notify, so at least one notify reaches the writer. That is why a test with a few threads passes and why a larger queue seems to fix the hang. Neither removes the cause. The count also depends on the assumption that no thread runs between an unlock and its notify. In real code a thread can be delayed there, and then 9 producers are enough. P1 pushes and its notify wakes P9, P2 to P8 push but are delayed before they notify, and P1 and P9 find the queue full and sleep. The 7 late notifies can then all land on those sleeping producers instead of the writer.</li><li><strong>Fix A is correct and expensive.</strong> With <code>notify_all</code>, every push wakes the writer along with everyone else, so no wakeup can be stolen. The cost is the threads that wake for nothing.<div class="math chain"><span>\\(\\displaystyle w = \\frac{(13 - 1)\\ \\text{wakeups}}{1\\ \\text{record}} \\times \\frac{30{,}000\\ \\text{records}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\frac{360{,}000\\ \\text{wakeups}}{1\\ \\text{s}} \\)</span></div>Each of them costs CPU time.<div class="math chain"><span>\\(\\displaystyle c = \\frac{360{,}000\\ \\text{wakeups}}{1\\ \\text{s}} \\times \\frac{5\\ \\text{µs}}{1\\ \\text{wakeup}} \\)</span><span>\\(\\displaystyle = \\frac{1{,}800{,}000\\ \\text{µs}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\mathbf{1.8}\\ \\textbf{cores} \\)</span></div>Almost two cores do nothing but wake up, check, and go back to sleep, and those threads also queue for the mutex that the writer needs.</li><li><strong>Fix B is correct and cheap.</strong> The writer sleeps on <code>not_empty</code> and the trading threads on <code>not_full</code>. In step 2, the only thread that a push can wake is then the writer, so the sequence is impossible. Each notify also wakes at most one thread, and always one of the kind that the change helps. Choose B.</li></ol>`
      },
      {
        q: `<p>A thread pool's destructor hangs in <code>join()</code> about 3 times in 100,000 test runs. The author says it can't be the stop flag, "because it's atomic, and ThreadSanitizer is clean." Explain the hang and the clean report, then judge three proposed fixes.</p><pre><code>std::mutex m;
std::condition_variable cv;
std::queue&lt;Job&gt; q;                 // guarded by m
std::atomic&lt;bool&gt; stop{false};

// worker
std::unique_lock lock(m);
cv.wait(lock, [&amp;] { return stop.load() || !q.empty(); });

// destructor
stop.store(true);
cv.notify_all();
for (auto&amp; t : workers) t.join();</code></pre><p>Given:</p><ul><li>The pool has 48 workers. Nothing else calls notify once the destructor has started.</li><li>Fix A: the worker calls <code>cv.wait_for(lock, 50ms, pred)</code> in a loop until <code>pred</code> is true. The destructor is unchanged.</li><li>Fix B: the destructor runs <code>stop.store(true); { std::lock_guard g(m); } cv.notify_all();</code>, with an empty critical section. The worker is unchanged.</li><li>Fix C: the destructor calls <code>cv.notify_all()</code> twice in a row. The worker is unchanged.</li></ul>`,
        a: `<p><strong>The hang.</strong> A worker locks <code>m</code>, reads <code>stop</code> as false, and sees an empty queue. Before it has started to wait, the destructor stores true and calls <code>notify_all</code>. The destructor never touches <code>m</code>, so the worker's lock doesn't hold it back. The worker isn't waiting yet, so the notify doesn't reach it, and a notify is not saved. The worker then goes to sleep on the strength of a check that is out of date. No other notify is coming, so <code>join()</code> waits forever. The window between the check and the wait is only nanoseconds long, which is why it takes tens of thousands of runs to hit it.</p>
<p><strong>The clean report.</strong> ThreadSanitizer reports data races: two conflicting accesses, not both atomic, with nothing ordering them. There are none here, since <code>stop</code> is atomic and <code>q</code> is only touched under <code>m</code>. The author is right that the flag is atomic, and that settles whether the worker can read it safely. The bug is about when the worker reads it: check, change, notify, sleep. Making each access stronger doesn't remove that order, because the check and the start of the wait are two steps, and only the mutex joins them.</p>
<p><strong>Fix A hides it.</strong> A worker that misses the notify now wakes after at most 50 ms, checks again, and exits, so the hang becomes a slow shutdown. The price is polling. Each idle worker wakes up for nothing all day:</p>
<div class="math chain"><span>\\(\\displaystyle r = 48\\ \\text{workers} \\times \\frac{1\\ \\text{wakeup}}{50\\ \\text{ms}} \\times \\frac{1000\\ \\text{ms}}{1\\ \\text{s}} \\)</span><span>\\(\\displaystyle = \\frac{\\mathbf{960}\\ \\textbf{wakeups}}{1\\ \\text{s}} \\)</span></div>
<p>The lost wakeup is still there, and shutdown can now take up to 50 ms longer than it should.</p>
<p><strong>Fix B is correct,</strong> which is surprising, because the critical section is empty. Look at when a worker holds <code>m</code>: from before its check until <code>wait()</code> releases it, when it counts as waiting. The destructor's empty section can't overlap that, so there are two cases:</p>
<ul>
<li><strong>The worker's section comes first.</strong> By the time the destructor gets <code>m</code>, the worker is already waiting, and the notify comes later still, so it reaches the worker.</li>
<li><strong>The destructor's section comes first.</strong> The store came before the destructor's unlock, and the unlock comes before the worker's lock, so the worker's check is guaranteed to see true.</li>
</ul>
<p>What matters is that the mutex is taken between the change and the notify. Fix B is still not the version to ship. The next person to read an empty critical section will delete it.</p>
<p><strong>Fix C does nothing.</strong> Both calls can land in the same window, before the worker waits, and two notifies that nobody is waiting for are both dropped.</p>
<p><strong>What to ship:</strong> hold <code>m</code> while setting the flag, then unlock and notify. It has the same two cases as fix B, it says what it means, and <code>stop</code> can then be a plain <code>bool</code>.</p>`
      },
      {
        q: `<p>Design the shutdown of an upload service's thread pool that may have a full queue when it is told to stop. Find out whether the queued jobs can finish in time, and if they can't, design a shutdown that loses none of them.</p><p>Given:</p><ul><li>The pool has 16 workers and a queue of capacity 4,096 with two condition variables, <code>not_empty_</code> and <code>not_full_</code>, and a plain <code>bool stop_</code>, all guarded by <code>m_</code>. A worker exits when <code>stop_</code> is true and the queue is empty.</li><li>Each job uploads one object to storage and takes exactly 150 ms.</li><li>Shutdown is called at time 0 s. At that moment all 16 workers have just started a job, 4,096 more jobs are queued, and 6 producers are blocked in <code>push</code>.</li><li>Kubernetes sends SIGTERM at 0 s and kills the process 30 s later. A dedicated thread receives the signal with <code>sigwait</code>, so shutdown runs as ordinary code and not in a signal handler.</li><li>A job that has started must finish. A job that hasn't started can be saved to local disk by the shutting-down thread, which takes 1 ms per job, and it is uploaded after the restart. The disk is a volume that survives the restart.</li><li>If a cutoff is needed, workers start no new job at or after 25 s, and saving starts at 25 s.</li><li>A producer whose push is refused keeps its job and handles it itself.</li><li>Popping a job, waking a thread and joining a thread take no time.</li></ul>`,
        a: `<ol class="steps"><li><strong>Can the pool simply drain?</strong> The workers move in step, so the jobs run in rounds of 16. The jobs already running are the first round.<div class="math chain"><span>\\(\\displaystyle T = \\frac{(16 + 4096)\\ \\text{jobs}}{16\\ \\text{jobs/round}} \\times \\frac{150\\ \\text{ms}}{1\\ \\text{round}} \\)</span><span>\\(\\displaystyle = 257\\ \\text{rounds} \\times \\frac{150\\ \\text{ms}}{1\\ \\text{round}} \\)</span><span>\\(\\displaystyle = \\mathbf{38.55}\\ \\textbf{s} \\)</span></div>That is past the 30 s limit. A pool that only knows how to drain is killed with jobs still in the queue, and those jobs are lost. Shutdown therefore needs a cutoff and a way to hand back what hasn't started.</li><li><strong>How many jobs start before the cutoff?</strong> Rounds start at 0 ms, 150 ms, 300 ms and so on, and a round counts if it starts before 25,000 ms.<div class="math chain"><span>\\(\\displaystyle k = \\left\\lceil \\frac{25{,}000\\ \\text{ms}}{150\\ \\text{ms/round}} \\right\\rceil \\)</span><span>\\(\\displaystyle = 167\\ \\text{rounds} \\)</span></div>Each round starts 16 jobs, and the jobs that never start are the ones left over.<div class="math chain"><span>\\(\\displaystyle n = (16 + 4096)\\ \\text{jobs} - (167 \\times 16)\\ \\text{jobs} \\)</span><span>\\(\\displaystyle = \\mathbf{1{,}440}\\ \\textbf{jobs} \\)</span></div></li><li><strong>Does the plan fit?</strong> Two things happen after the cutoff, in parallel. The last round finishes, and the shutting-down thread saves the leftover jobs.<div class="math chain"><span>\\(\\displaystyle T_{\\text{upload}} = 167\\ \\text{rounds} \\times \\frac{150\\ \\text{ms}}{1\\ \\text{round}} \\)</span><span>\\(\\displaystyle = 25.05\\ \\text{s} \\)</span></div><div class="math chain"><span>\\(\\displaystyle T_{\\text{save}} = 25\\ \\text{s} + 1{,}440\\ \\text{jobs} \\times \\frac{1\\ \\text{ms}}{1\\ \\text{job}} \\)</span><span>\\(\\displaystyle = \\mathbf{26.44}\\ \\textbf{s} \\)</span></div>Everything is done by 26.44 s, which leaves more than 3 s before the kill.</li><li><strong>Stop taking work.</strong> At 0 s, lock <code>m_</code>, set <code>stop_</code>, unlock, and call <code>notify_all</code> on both condition variables. The 6 blocked producers have <code>stop_</code> in their predicate, so they wake at once and <code>push</code> returns false. Each caller then handles its own job, for example by reporting the failure upstream. If <code>push</code> takes the job by value, a refused job is destroyed with the parameter, so either the caller keeps a copy or <code>push</code> has to give it back.</li><li><strong>Wait for "drained or cutoff".</strong> The shutting-down thread now sleeps for a reason of its own. It isn't waiting for room or for an item, so it gets a third condition variable, <code>drained_</code>. If it shared one of the others, it could take a <code>notify_one</code> meant for a worker or a producer. The pop that empties the queue after a stop notifies it, and <code>wait_until</code> adds the cutoff.<pre><code>bool pop(T&amp; out) {
    bool drained;
    {
        std::unique_lock lock(m_);
        not_empty_.wait(lock, [&amp;] { return stop_ || !q_.empty(); });
        if (q_.empty()) return false;
        out = std::move(q_.front());
        q_.pop();
        drained = stop_ &amp;&amp; q_.empty();
    }
    not_full_.notify_one();
    if (drained) drained_.notify_one();
    return true;
}

// Call after shutdown(). Returns the jobs that no worker started.
std::queue&lt;T&gt; take_rest(std::chrono::steady_clock::time_point cutoff) {
    std::unique_lock lock(m_);
    drained_.wait_until(lock, cutoff, [&amp;] { return q_.empty(); });
    std::queue&lt;T&gt; rest;
    rest.swap(q_);
    return rest;
}</code></pre></li><li><strong>Why no job is lost or run twice.</strong> A job leaves the queue in one of two ways, a worker's <code>pop</code> or the swap in <code>take_rest</code>, and both hold <code>m_</code>. So each job is either uploaded or handed back, never both and never neither. The swap also does the workers' part of the shutdown. It leaves <code>stop_</code> true and the queue empty, so each worker finishes its current job, finds nothing to pop, and exits.</li><li><strong>Finish in this order.</strong> Save the jobs that <code>take_rest</code> returned, with the lock released, then join all 16 workers, then destroy the queue. If the queue had been short enough to drain, <code>take_rest</code> would have returned early with an empty queue, so the same code covers both situations.</li></ol>`
      }
    ]
  }
}
]);
