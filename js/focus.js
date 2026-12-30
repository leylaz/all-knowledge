/* The focus timer: a small window in the corner where Mavi naps while you study.
   The header's Focus button opens it. He sleeps through the focus time, then
   stretches, meows, and stays up for the break. It runs on the clock, not on
   ticks, so it survives a reload, a sleeping tab and a page change, and tabs
   share it. Saved in localStorage as "focusTimer":
     len     minutes of focus (the break is a fifth of it)
     ends    when the focus time ends, in ms since 1970, or 0 when it isn't running
     left    ms left while paused, or 0
     brk     ms of break, fixed at the start
     open    whether the window shows
   Sprites and the bubble come from js/friends.js and js/names.js. */

const FOCUS_MIN = 5, FOCUS_MAX = 120, FOCUS_STEP = 5;
const focusBreak = len => Math.max(1, Math.round(len / 5));

/* "idle", "focus", "pause", "break" or "over", and the ms left in it. */
function focusPhase(s, now) {
  if (s.left) return ["pause", s.left];
  if (!s.ends) return ["idle", s.len * 60000];
  if (now < s.ends) return ["focus", s.ends - now];
  if (now < s.ends + s.brk) return ["break", s.ends + s.brk - now];
  return ["over", 0];
}
/* Study Mode's picture: --sunk goes from 0 to 1 over the focus time. */
const FOCUS_SKY = `<svg class="focus-sky" viewBox="0 0 232 112" preserveAspectRatio="xMidYMax slice">
  <defs><linearGradient id="fsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--sky-a)"/><stop offset="1" style="stop-color:var(--sky-b)"/></linearGradient>
    <linearGradient id="fdusk" x1="0" y1="0" x2="0" y2="1"><stop offset=".1" style="stop-color:var(--glow);stop-opacity:0"/><stop offset=".8" style="stop-color:var(--glow)"/></linearGradient></defs>
  <rect width="232" height="112" fill="url(#fsky)"/><rect class="dusk" width="232" height="112" fill="url(#fdusk)"/>
  <g class="stars"><circle cx="34" cy="22" r="1"/><circle cx="66" cy="42" r=".8"/><circle cx="92" cy="16" r=".9"/><circle cx="188" cy="20" r="1"/><circle cx="210" cy="46" r=".8"/></g>
  <g class="orb"><circle class="day" cx="140" cy="28" r="13"/><path class="night" d="M145 15.5A13 13 0 1 0 152.500 32.500 11 11 0 0 1 145 15.500z"/></g>
  <path d="M0 78C30 66 58 64 92 74s70 6 140-8v46H0z" style="fill:var(--hill-a)"/>
  <path d="M0 92c40-14 78-12 112-3s74 6 120-7v30H0z" style="fill:var(--hill-b)"/>
  <path d="M0 101c52-7 96 6 140 2s64-9 92-8v17H0z" style="fill:var(--hill-c)"/></svg>`;
const focusClock = ms => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

function initFocus() {
  const btn = document.getElementById("focusBtn");
  if (!btn) return;
  const KEY = "focusTimer", title = document.title;
  let s, shown = "";
  const load = () => {
    let v = {};
    try { v = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
    const n = (k, d) => Number.isFinite(v[k]) ? v[k] : d;
    s = { len: Math.min(FOCUS_MAX, Math.max(FOCUS_MIN, n("len", 25))), ends: n("ends", 0), left: n("left", 0), brk: n("brk", 0), open: v.open === true };
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} };

  const box = document.createElement("section");
  box.className = "focus-win";
  box.setAttribute("aria-label", "Focus timer");
  box.innerHTML = `<div class="focus-bar"><span aria-hidden="true">♥ focus.exe</span><button type="button" class="focus-hide" aria-label="Hide the focus timer">_</button></div>
    <div class="focus-room" aria-hidden="true"><div class="focus-cat"></div>${FOCUS_SKY}</div>
    <div class="focus-time"><button type="button" data-do="less" aria-label="${FOCUS_STEP} minutes less">−</button><span role="timer"></span><button type="button" data-do="more" aria-label="${FOCUS_STEP} minutes more">+</button></div>
    <p class="focus-say" aria-live="polite"></p>
    <div class="focus-btns"><button type="button" data-do="main"></button><button type="button" data-do="stop">End</button></div>`;
  document.body.append(box);
  const $ = q => box.querySelector(q), cat = $(".focus-cat"), time = $("[role=timer]"), say = $(".focus-say"), main = $('[data-do="main"]');

  const LINE = {
    idle: () => `Then a ${focusBreak(s.len)} min break`,
    focus: () => "Shh, Mavi is napping",
    pause: () => "Paused",
    break: () => "Break time! Go stretch too",
    over: () => "Ready for another one?"
  };
  const QUIET = {
    idle: LINE.idle,
    focus: () => `Break in ${Math.ceil(focusPhase(s, Date.now())[1] / 60000)} min`,
    pause: () => "Paused",
    break: () => "Break time",
    over: () => "Break is over"
  };
  const MAIN = { idle: "Start", focus: "Pause", pause: "Resume", break: "Skip break", over: "Start again" };
  const sitting = () => friendSVG("cat"), asleep = () => friendSVG("catNap") + NAP_ZZZ;

  /* What Mavi does as one phase follows another. A page opened mid-phase just shows it. */
  let timer = 0;
  const pose = (phase, was) => {
    clearTimeout(timer);
    cat.className = "focus-cat " + phase;
    if (phase === "break" && was === "focus") {
      cat.classList.add("stretch");
      cat.innerHTML = friendSVG("catStretch");
      timer = setTimeout(() => {
        cat.classList.remove("stretch");
        cat.innerHTML = sitting();
        if (!quietLook()) friendSays(cat, "Meow!", 4000);
      }, maviMoves() ? 2400 : 0);
    } else cat.innerHTML = phase === "focus" || phase === "pause" ? asleep() : sitting();
  };

  const tick = () => {
    const [phase, ms] = focusPhase(s, Date.now()), clock = focusClock(ms);
    if (phase !== shown) {
      const was = shown;
      shown = phase;
      /* The end of a nap opens the window, so it isn't missed. */
      if (phase === "break" && was === "focus" && !s.open) { s.open = true; save(); }
      box.dataset.phase = phase;
      main.textContent = MAIN[phase];
      pose(phase, was);
    }
    box.hidden = !s.open;
    const line = (quietLook() ? QUIET : LINE)[phase]();
    if (say.textContent !== line) say.textContent = line;
    const sunk = phase === "focus" || phase === "pause" ? 1 - ms / (s.len * 60000) : phase === "break" ? 1 : 0;
    box.style.setProperty("--sunk", Math.min(1, Math.max(0, sunk)).toFixed(4));
    time.textContent = clock;
    $('[data-do="less"]').disabled = s.len <= FOCUS_MIN;
    $('[data-do="more"]').disabled = s.len >= FOCUS_MAX;
    const on = phase === "focus" || phase === "pause" || phase === "break";
    btn.textContent = on ? clock : "Focus";
    btn.setAttribute("aria-label", on ? `Focus timer, ${phase}, ${clock} left` : "Focus timer");
    btn.setAttribute("aria-expanded", String(s.open));
    document.title = phase === "focus" ? `${clock} · ${title}` : phase === "break" ? `${quietLook() ? "" : "Meow! "}Break time ${clock}` : title;
  };
  const go = change => { load(); Object.assign(s, change(s, focusPhase(s, Date.now()))); save(); tick(); };
  const start = () => ({ ends: Date.now() + s.len * 60000, left: 0, brk: focusBreak(s.len) * 60000 });
  const stop = () => ({ ends: 0, left: 0 });

  const DO = {
    less: () => ({ len: Math.max(FOCUS_MIN, s.len - FOCUS_STEP) }),
    more: () => ({ len: Math.min(FOCUS_MAX, s.len + FOCUS_STEP) }),
    stop,
    main: (_, [phase, ms]) => phase === "focus" ? { ends: 0, left: ms } : phase === "pause" ? { ends: Date.now() + ms, left: 0 } : phase === "break" ? stop() : start()
  };
  box.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.do) go(DO[b.dataset.do]);
    else { go(() => ({ open: false })); btn.focus(); }
    if (b.offsetParent === null && !box.hidden) main.focus();   /* End and the steppers hide themselves */
  });
  btn.addEventListener("click", () => { go(() => ({ open: !s.open })); if (s.open) main.focus({ preventScroll: true }); });
  window.addEventListener("storage", e => { if (e.key === KEY) { load(); tick(); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  load();
  tick();
  setInterval(tick, 500);
}
