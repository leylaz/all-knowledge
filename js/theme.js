/* Theme menu in the header. The page's first script applies the saved theme
   before render; this keeps the menu and the saved choice in sync. The keys
   are the data-theme values ("pink" is Mili). A new theme also has to be
   added to the first script in index.html and in cpp-drill/index.html. */

const THEMES = [
  { key: "night", name: "Night", icon: () => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>' },
  { key: "pink", name: "Mili", icon: () => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>' },
  { key: "defne-light", name: "Defne Light", icon: () => friendSVG("blueberry") },
  { key: "defne-dark", name: "Defne Dark", icon: () => friendSVG("blueberry") }
];

function initThemeToggle() {
  const btn = document.getElementById("themeBtn"), menu = document.getElementById("themeMenu");
  if (!btn || !menu) return;
  const root = document.documentElement;
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const cur = () => THEMES.find(t => t.key === root.getAttribute("data-theme")) || THEMES[0];
  let still = false;
  try { still = localStorage.getItem("friendsStill") === "1"; } catch (e) {}

  menu.innerHTML = THEMES.map(t =>
    `<button type="button" role="menuitemradio" tabindex="-1" data-key="${t.key}"><span class="theme-ico">${t.icon()}</span>${t.name}</button>`).join("") +
    '<button type="button" role="menuitemcheckbox" tabindex="-1" class="theme-move"><span class="theme-ico"></span>Floating movement</button>';
  const move = menu.querySelector(".theme-move");
  const items = () => [...menu.querySelectorAll("button")].filter(b => b.offsetParent);

  const sync = () => {
    const t = cur();
    if (t.key.startsWith("defne")) buildFriends();
    root.classList.toggle("friends-still", still);
    btn.innerHTML = `<span class="theme-ico">${t.icon()}</span><span>${t.name}</span><span class="theme-caret" aria-hidden="true">▾</span>`;
    btn.setAttribute("aria-label", "Theme: " + t.name);
    menu.querySelectorAll("[data-key]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.key === t.key)));
    move.setAttribute("aria-checked", String(!still));
    move.firstChild.textContent = still ? "" : "✓";
  };
  const open = yes => {
    menu.hidden = !yes;
    btn.setAttribute("aria-expanded", String(yes));
    menu.classList.remove("from-left");
    if (yes && menu.getBoundingClientRect().left < 8) menu.classList.add("from-left"); /* the header wraps on a phone */
    if (yes) menu.querySelector('[aria-checked="true"]').focus();
  };

  btn.addEventListener("click", () => open(menu.hidden));
  btn.addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); open(true); } });
  menu.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b === move) { still = !still; save("friendsStill", still ? "1" : "0"); sync(); return; }
    root.setAttribute("data-theme", b.dataset.key);
    save("theme", b.dataset.key);
    sync();
    open(false);
    btn.focus();
  });
  menu.addEventListener("keydown", e => {
    const list = items(), i = list.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); list[to].focus(); }
    else if (e.key === "Escape") { open(false); btn.focus(); }
    else if (e.key === "Tab") open(false);
  });
  document.addEventListener("click", e => { if (!menu.hidden && !e.target.closest(".theme-pick")) open(false); });
  sync();
}
