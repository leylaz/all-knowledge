/* Page of the region Data Structures for the Hot Path (hotds), registered with addPages().
   When Does the Last Job Finish?: a bounded queue in front of one machine.
   Code checked with GCC 15.2 on x86-64 Linux (WSL2). Drawings
   are in js/hotpath.js. Writing rules: tools/STYLE.md. */

addPages("hotds", [
{
  id: "hot-queue",
  region: "hotds",
  title: "When Does the Last Job Finish?",
  sections: [
    { id: "problem", label: "The Problem: A Line with N Places" },
    { id: "shape", label: "Spot the Shape" },
    { id: "start", label: "When Does a Sample Start?" },
    { id: "bound", label: "N + 1, Not N" },
    { id: "gaps", label: "The Newest Finish Time Is Enough" },
    { id: "tie", label: "An Arrival Exactly at a Finish" },
    { id: "final", label: "The Final Design" },
    { id: "varied", label: "When the Service Time Varies" },
    { id: "trace1", label: "Trace 1: An Arrival Every 10 Seconds" },
    { id: "trace2", label: "Trace 2: A Gap" },
    { id: "interview", label: "The Short Answer" }
  ],
  body: String.raw`
<p>A machine works on one job at a time, and the jobs that arrive meanwhile wait in a line that can get full. Whether a job is accepted depends on the jobs before it, so it looks as if the program has to keep the whole line. It doesn't. One number is enough, and this page shows why.</p>

<h3 id="sec-problem">The Problem: A Line with N Places</h3>
<p>The jobs are samples in a lab. One machine processes them one at a time, in the order in which they arrived, and each takes T seconds. The arrival times are given up front as a sorted list, in seconds from 0 on. While the machine is busy, new samples wait in line, and at most N can wait. A sample that arrives when the line is full is rejected for good. Write a function that returns the time at which the last accepted sample finishes, or 0 if there were no samples.</p>
<pre><code><span class="cm">// arrival[0..count) is sorted, N = places in line, T = seconds per sample</span>
long last_finish(const long* arrival, size_t count, long N, long T);</code></pre>
<p>The design works for any N and T. All the examples on this page use <strong>N = 4 places</strong> and <strong>T = 100 s</strong>.</p>

<h3 id="sec-shape">Spot the Shape</h3>
<p>Sorted event times come in, and one time goes out. Between them is a single server. The words that give this kind of problem away are "one at a time", "waits in line", "at most", and a question about <em>when</em> something finishes.</p>
<div class="anim" data-anim="hp-q-shape"></div>
<p>The word "queue" makes it easy to take this for a different problem. In a live queue, such as a <a href="#/hot-packed/ring">ring buffer</a> between two threads, elements come in while the program runs, and the consumer waits for them. Nothing waits here. All the arrivals are known, no clock is running, and the program never sleeps or spins. Time is only a number in the loop, and <strong>it moves when the loop steps to the next arrival</strong>.</p>
<p>For each arrival, the loop has to answer two questions. Is there a place for this sample? And if there is, when does it finish? The second one is easier, and its answer helps with the first.</p>

<h3 id="sec-start">When Does a Sample Start?</h3>
<p>A sample starts at some moment and finishes T later, so the question is when it starts. There are two cases. If the machine is still busy, the sample starts when the one before it finishes. If there was a gap and the machine is idle, it starts when it arrives. Each case is the later of the two times, so one formula covers both:</p>
<pre><code>finish = std::max(arrival, last_finish) + T;</code></pre>
<div class="anim" data-anim="hp-q-start"></div>
<p>Arrival + T would be right only for a sample that didn't wait. The maximum is what carries the waiting time from one sample to the next. Every later finish time contains it, until a gap resets it.</p>

<h3 id="sec-bound">N + 1, Not N</h3>
<p>Now the other question: is there a place? N samples can wait, but the sample on the machine is in the system too. It gave its place in line back when it started, so the line can have N samples behind it. The most that can ever be in the system is <strong>N + 1</strong>, which is 5 in the examples.</p>
<div class="anim" data-anim="hp-q-bound"></div>
<p>So an arriving sample is rejected exactly when N + 1 samples are still in the system.</p>

<h3 id="sec-gaps">The Newest Finish Time Is Enough</h3>
<p>Every sample in the line arrived while the machine was busy, so it starts exactly when the one before it finishes. There is no idle time between any two of them, and each takes T. So the finish times of everything in the system are exactly T apart, and <strong>the newest one gives all the others</strong>.</p>
<div class="anim" data-anim="hp-q-gaps"></div>
<p>Only one of them is needed for the decision: the oldest of the N + 1. If it hasn't finished, all N + 1 are still in the system, and if it has, there is a free place. From the newest sample to the oldest there are N steps back, because N + 1 samples in a row have N gaps between them, just as 5 fence posts have 4 pieces of fence. Each gap is T, so the oldest one finishes at finish − N × T. The line is full exactly when</p>
<pre><code>arrival &lt; finish - N * T</code></pre>
<p>In the examples, N × T = 4 × 100 s = 400 s, so a sample is rejected if it arrives before finish − 400.</p>
<p>What if fewer than N + 1 are in the system? Then the condition must be false, and it is. Say k samples were accepted since the machine was last idle, and the first of them arrived at a. They run back to back from a on, so finish = a + k × T.</p>
<ul>
<li>If k is at most N, then finish − N × T is at most a, and no later arrival can be less than a.</li>
<li>If k is more than N, then finish − N × T is the real finish time of the sample N places before the newest. If that one is over, the condition is false, as it should be.</li>
</ul>
<p>So the line never has to be stored. However many samples finished between two arrivals, one comparison with one number gives the answer.</p>

<h3 id="sec-tie">An Arrival Exactly at a Finish</h3>
<p>A sample can arrive at the same second in which another one finishes. Is the place free? The problem has to decide that, and the rule here is that <strong>it is already free</strong>, so the sample is accepted. That is why the condition uses <code>&lt;</code> and not <code>&lt;=</code>.</p>
<div class="anim" data-anim="hp-q-tie"></div>
<p>In an interview, ask about this case before writing the comparison. With the other rule, both the comparison and the argument above for fewer than N + 1 samples would have to be worked out again.</p>

<h3 id="sec-final">The Final Design</h3>
<pre><code>long last_finish(const long* arrival, size_t count, long N, long T) {
  <span class="cm">// finish time of the last accepted sample</span>
  long finish = 0;
  for (size_t i = 0; i &lt; count; ++i) {
    long t = arrival[i];
    <span class="cm">// N + 1 still in the system: rejected</span>
    if (t &lt; finish - N * T) continue;
    finish = std::max(t, finish) + T;
  }
  return finish;
}</code></pre>
<p>The state is one <code>long</code>, which stays in a register. There is nothing to allocate and nothing to prefault, and the only memory the loop reads is the list of arrivals, in order.</p>
<div class="tbl"><table>
<thead><tr><th>Case</th><th>What happens</th></tr></thead>
<tbody>
<tr><td>No arrivals</td><td>The loop doesn't run, and the function returns 0.</td></tr>
<tr><td>First arrival at 0</td><td><code>finish</code> is 0 and the limit is −N × T, which is −400 in the examples. The sample is accepted and finishes at T. This needs signed types. With unsigned ones, 0 − 400 would be a huge number, and the sample would be rejected.</td></tr>
<tr><td>Equal arrival times</td><td>They are handled in list order. Of the samples that arrive together at an idle machine, the first N + 1 are accepted. With N = 4, 8 samples at once give 5 accepted and 3 rejected.</td></tr>
<tr><td>A long gap</td><td>The maximum picks the arrival time, so the next finish time starts from there. Old finish times need no cleaning up.</td></tr>
<tr><td>Arrival exactly when a sample finishes</td><td>The place is already free, so the sample is accepted.</td></tr>
<tr><td>No line at all, N = 0</td><td>The limit is <code>finish</code> itself, so a sample is accepted only if the machine is idle when it arrives.</td></tr>
</tbody>
</table></div>
<p>What the design relies on:</p>
<ul>
<li>The service time T is the same for every sample. The step from the newest finish time to the others is only possible because all the gaps are equal.</li>
<li>The arrivals are sorted and not negative, because <code>finish</code> starts at 0 and stands for a machine that is idle from time 0 on.</li>
<li>Only the last finish time comes out. To report which samples were rejected, write down the index where the code says <code>continue</code>.</li>
</ul>

<h3 id="sec-varied">When the Service Time Varies</h3>
<p>Suppose that each sample brings its own service time in place of one T. The samples in the system still run back to back, but the gaps between their finish times now have different lengths, and the newest one says nothing about the others. So here they do have to be stored.</p>
<p>How many? The question is still the same one: has the oldest of the last N + 1 accepted samples finished? Samples finish in the order in which they were accepted, so if that one is over, there is room, and if it isn't, none of the N after it is over either. Keep the last N + 1 accepted finish times in a small ring. The slot that will be written next is the one that was written longest ago, so it holds exactly the time to compare with.</p>
<div class="anim" data-anim="hp-q-ring"></div>
<pre><code>long last_finish_varied(const long* arrival, const long* service,
                        size_t count, size_t N) {
  <span class="cm">// the last N + 1 accepted finish times, all 0 at first</span>
  std::vector&lt;long&gt; ring(N + 1);
  long finish = 0;
  for (size_t i = 0, next = 0; i &lt; count; ++i) {
    <span class="cm">// the one N + 1 places back is still here</span>
    if (arrival[i] &lt; ring[next]) continue;
    finish = std::max(arrival[i], finish) + service[i];
    ring[next] = finish;
    if (++next == ring.size()) next = 0;
  }
  return finish;
}</code></pre>
<p>There is no head, no tail and no count of what is inside, because nothing is ever removed. An old time is overwritten when its turn comes. The zeros at the start stand for samples that finished at time 0, so the first N + 1 arrivals are always accepted. The vector allocates once, before the loop, and never grows.</p>

<h3 id="sec-trace1">Trace 1: An Arrival Every 10 Seconds</h3>
<p>N = 4 and T = 100 s. Samples arrive at 0, 10, 20 and so on up to 150, much faster than the machine can process them. The final design only keeps <code>finish</code>. The pictures also show the last N + 1 finish times in the ring from the section above, so that you can see which sample each arrival is compared with.</p>
<div class="anim" data-anim="hp-q-trace1"></div>
<p>Of the 16 samples, 6 were accepted. The answer, 600 s, is 6 × T = 6 × 100 s, because the machine was never idle.</p>

<h3 id="sec-trace2">Trace 2: A Gap</h3>
<p>N = 4 and T = 100 s again. Here the machine finishes everything and then has nothing to do for 300 s.</p>
<div class="anim" data-anim="hp-q-trace2"></div>

<h3 id="sec-interview">The Short Answer</h3>
<div class="callout"><strong>Say It in an Interview.</strong> "I walk the sorted arrivals keeping one number, the finish time of the last accepted sample. A sample arriving at t is rejected if t is earlier than that finish time minus N times T, because then N + 1 are still in the system, one on the machine and N in line. Otherwise it starts at the later of t and that finish time, and finishes T after. At the end I return that finish time. It's one pass, constant space, no allocation."</div>

<p class="refs">References: both functions were compared with a simulation that steps through every second, on 20,000 random arrival lists with N from 0 to 12 and T from 1 to 40, including gaps, equal times and arrivals exactly at a finish, and the ring also with random service times · GCC 15.2, <code>-std=c++20 -O2</code>, and again with AddressSanitizer and UndefinedBehaviorSanitizer</p>
`,
  practice: {
    guided: [
      {
        q: String.raw`<p>An order gateway encodes outgoing messages one at a time, and drops a message that finds its queue full. Find which messages of a burst are accepted, and when the last accepted one is done. Use this page's design, and start by working out N + 1 and N × T.</p><p>Given:</p><ul><li>Encoding takes 450 ns per message, one message at a time, in order of arrival</li><li>At most 16 messages can wait, not counting the one being encoded</li><li>The burst has 64 messages, numbered from 0. Message i arrives at i × 100 ns</li><li>The encoder is idle before message 0</li><li>A message that arrives exactly when another one finishes finds that place free</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>The bound.</strong> Here N is 16 messages and T is 450 ns. The message being encoded is in the system but not in the queue, so at most N + 1 = 16 + 1 = 17 messages are in the system.</li>
<li><strong>The limit.</strong> The finish times of 17 messages in a row have N = 16 gaps between them, each T long. With F for the finish time of the last accepted message, a message arriving at t is dropped if t is less than:<div class="math chain"><span>\(\displaystyle L = F - 16\ \text{gaps} \times \frac{450\ \text{ns}}{1\ \text{gap}} \)</span><span>\(\displaystyle = F - 7200\ \text{ns} \)</span></div></li>
<li><strong>The encoder is never idle.</strong> Messages arrive faster than they are encoded, and at every later arrival there is still work in the system. So after k accepted messages:<div class="math chain"><span>\(\displaystyle F = k\ \text{messages} \times \frac{450\ \text{ns}}{1\ \text{message}} \)</span></div></li>
<li><strong>The first drop.</strong> While nothing has been dropped, message i arrives after i accepted ones. It is dropped if its arrival time is below the limit:<div class="math chain"><span>\(\displaystyle i \times 100\ \text{ns} \lt i \times 450\ \text{ns} - 16 \times 450\ \text{ns} \)</span><span>\(\displaystyle \Rightarrow\ i \gt \frac{16 \times 450\ \text{ns}}{450\ \text{ns} - 100\ \text{ns}} \)</span><span>\(\displaystyle \approx 20.6 \)</span></div>So messages 0 to 20 are accepted, which is 21 messages, and message 21 is the first to be dropped.</li>
<li><strong>After that.</strong> A place opens every 450 ns, whenever a message finishes, and the next message to arrive takes it. The finish time after 21 accepted messages is 21 × 450 ns, and the limit is 16 gaps before it:<div class="math chain"><span>\(\displaystyle L_0 = (21 - 16) \times 450\ \text{ns} \)</span><span>\(\displaystyle = 2250\ \text{ns} \)</span></div>Each accepted message moves the limit up by 450 ns. The message that takes the place is the first one at or after the limit:
<div class="tbl"><table><thead><tr><th>Limit (ns)</th><th>Accepted message</th><th>Its arrival (ns)</th></tr></thead><tbody>
<tr><td>2250</td><td>23</td><td>2300</td></tr><tr><td>2700</td><td>27</td><td>2700</td></tr><tr><td>3150</td><td>32</td><td>3200</td></tr><tr><td>3600</td><td>36</td><td>3600</td></tr><tr><td>4050</td><td>41</td><td>4100</td></tr><tr><td>4500</td><td>45</td><td>4500</td></tr><tr><td>4950</td><td>50</td><td>5000</td></tr><tr><td>5400</td><td>54</td><td>5400</td></tr><tr><td>5850</td><td>59</td><td>5900</td></tr><tr><td>6300</td><td>63</td><td>6300</td></tr>
</tbody></table></div>
Every second row is an arrival exactly at a finish, and the rule accepts it.</li>
<li><strong>The answer.</strong> Accepted are messages 0 to 20 and the 10 in the table, <strong>31 messages</strong>. The other 33 are dropped.<div class="math chain"><span>\(\displaystyle F = 31\ \text{messages} \times \frac{450\ \text{ns}}{1\ \text{message}} \)</span><span>\(\displaystyle = \mathbf{13{,}950}\ \textbf{ns} \)</span></div></li>
</ol>`
      }
    ],
    interview: [
      {
        q: String.raw`<p>A storage controller gets a second compression engine. Extend this page's design to two identical engines that share one line, and keep the state constant. Say what has to be remembered now and why it is enough, write the code, and find when the last accepted block of the trace below is done.</p><p>Given:</p><ul><li>Each engine compresses one block at a time, and every block takes 1600 ns on either engine</li><li>Blocks start in order of arrival. The first one in line goes to the engine that becomes free first</li><li>At most 8 blocks can wait, not counting those on the engines. A block that finds the line full is rejected for good</li><li>A block that arrives exactly when another one finishes finds that place free</li><li>Arrival times are sorted, in ns, and not negative. Both engines are idle at time 0</li><li>Trace: 30 blocks, numbered from 0. Block i arrives at i × 200 ns</li></ul>`,
        a: String.raw`<ol class="steps">
<li><strong>When a block starts.</strong> All blocks take the same time and start in order, so they also finish in order. When a new block comes, the engine that is free first is the one that had the block <em>before the last</em>. So the finish time depends on the accepted block two places back:<div class="math chain"><span>\(\displaystyle F_k = \max(t_k,\ F_{k-2}) + 1600\ \text{ns} \)</span></div>That needs the last two finish times, <code>older</code> and <code>newer</code>.</li>
<li><strong>The bound.</strong> 2 blocks on the engines and 8 in line make 10 in the system. The line is full if the oldest of the last 10 accepted blocks hasn't finished. If the next block would be number k, that one is number k − 10.</li>
<li><strong>Going back from two numbers.</strong> In a full system, the 8 blocks in line have to wait, and each starts exactly when the block two places before it finishes. So two places back is always 1600 ns earlier. From block k − 2, which is <code>older</code>, to block k − 10 there are 4 such steps, and the blocks that take them, k − 2, k − 4, k − 6 and k − 8, are all in line.<div class="math chain"><span>\(\displaystyle F_{k-10} = F_{k-2} - 4\ \text{steps} \times \frac{1600\ \text{ns}}{1\ \text{step}} \)</span><span>\(\displaystyle = F_{k-2} - 6400\ \text{ns} \)</span></div>So reject if t &lt; <code>older</code> − 6400.</li>
<li><strong>The condition is never true by mistake.</strong> Suppose t &lt; <code>older</code> − 6400. Then block k − 2 starts at <code>older</code> − 1600, which is later than t, so it is still waiting, and block k − 4 finishes at <code>older</code> − 1600. That one starts at <code>older</code> − 3200, also later than t. Two more steps of the same kind give block k − 10 a finish time of <code>older</code> − 6400, which is later than t. So it really is still there, and the system is full.</li>
<li><strong>The code.</strong>
<pre><code>long last_finish2(const long* arrival, size_t n) {
  <span class="cm">// the last two accepted finish times</span>
  long older = 0, newer = 0;
  for (size_t i = 0; i &lt; n; ++i) {
    long t = arrival[i];
    <span class="cm">// 10 still in the system</span>
    if (t &lt; older - 4 * 1600) continue;
    long f = std::max(t, older) + 1600;
    older = newer;
    newer = f;
  }
  return newer;
}</code></pre></li>
<li><strong>The trace, until the line is full.</strong> Blocks 0 and 1 start at 0 ns and 200 ns. The even blocks follow block 0 and the odd ones block 1. Block i is accepted while i × 200 ns is not below the limit. For even i, <code>older</code> is the finish time of block i − 2, and i / 2 blocks have gone before it on that engine, so the limit is:<div class="math chain"><span>\(\displaystyle L = \frac{i}{2} \times 1600\ \text{ns} - 4 \times 1600\ \text{ns} \)</span></div>Setting i × 200 ns ≥ L and solving for i gives:<div class="math chain"><span>\(\displaystyle i \le \frac{4 \times 1600\ \text{ns}}{800\ \text{ns} - 200\ \text{ns}} \)</span><span>\(\displaystyle \approx 10.7 \)</span></div>So block 10 is accepted. Block 11 arrives at 2200 ns. Its <code>older</code> is the finish time of block 9, the fifth odd block, 200 ns + 5 × 1600 ns = 8200 ns. The limit is 8200 ns − 6400 ns = 1800 ns, so it is accepted too. That makes 12 accepted blocks, 6 on each engine.</li>
<li><strong>The trace, after that.</strong> Now <code>older</code> is 6 × 1600 ns = 9600 ns and <code>newer</code> is 200 ns + 6 × 1600 ns = 9800 ns. From here on, each place opens at <code>older</code> − 6400 ns:
<div class="tbl"><table><thead><tr><th>older (ns)</th><th>Limit (ns)</th><th>Accepted block</th><th>Its arrival (ns)</th><th>Its finish (ns)</th></tr></thead><tbody>
<tr><td>9600</td><td>3200</td><td>16</td><td>3200</td><td>11,200</td></tr>
<tr><td>9800</td><td>3400</td><td>17</td><td>3400</td><td>11,400</td></tr>
<tr><td>11,200</td><td>4800</td><td>24</td><td>4800</td><td>12,800</td></tr>
<tr><td>11,400</td><td>5000</td><td>25</td><td>5000</td><td>13,000</td></tr>
<tr><td>12,800</td><td>6400</td><td>none, block 29 is the last</td><td>5800</td><td></td></tr>
</tbody></table></div>
16 blocks are accepted, 8 on each engine, and the last one is done at:<div class="math chain"><span>\(\displaystyle F = 200\ \text{ns} + 8\ \text{blocks} \times \frac{1600\ \text{ns}}{1\ \text{block}} \)</span><span>\(\displaystyle = \mathbf{13{,}000}\ \textbf{ns} \)</span></div></li>
<li><strong>What this relies on.</strong> Equal service times make the blocks finish in order. If they varied, a later block could finish first, and then neither the last two times nor a ring in order of acceptance would describe the system. You would keep the finish times of all 10 blocks and look for the earliest. Also, the line of 8 is a multiple of the 2 engines. With 7 places, the block to check would be number k − 9, and the steps of two would start from <code>newer</code>, block k − 1.</li>
</ol>`
      }
    ]
  }
}
]);
