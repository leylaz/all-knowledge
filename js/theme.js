/* Theme menu in the header. The page's first script applies the saved theme
   before render; this keeps the menu and the saved choice in sync. Each theme
   has a day and a night (data-theme is "<key>-day" or "<key>-night"), and the
   Daytime switch picks between them. "start" is the one a theme opens in. A new
   world (js/worlds/) also has to be added to the first script in index.html. */

const STUDY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 3.5 4.8v13.4C7 17.9 10 18.4 12 20c2-1.6 5-2.1 8.5-1.8V4.8C17 4.5 14 5 12 6.5zM12 6.5V20"/></svg>';
const THEMES = [
  { key: "study", name: "Study Mode", start: "day", icon: () => STUDY_ICON },
  { key: "defne", name: "Defne's Blueberry OS", start: "night", icon: () => friendSVG("blueberry") },
  ...Object.entries(WORLDS).map(([key, w]) => ({ key, name: w.name, start: w.start, world: true, icon: () => worldSVG(w.icon) }))
];

function initThemeToggle() {
  const btn = document.getElementById("themeBtn"), menu = document.getElementById("themeMenu");
  if (!btn || !menu) return;
  const root = document.documentElement;
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const cur = () => THEMES.find(t => t.key === root.getAttribute("data-theme").replace(/-(day|night)$/, ""));
  const isDay = () => root.getAttribute("data-theme").endsWith("-day");
  const ico = t => `<span class="theme-ico${t.world ? " theme-world" : ""}">${t.icon()}</span>`;
  let still = false;
  try { still = localStorage.getItem("friendsStill") === "1"; } catch (e) {}

  menu.innerHTML = THEMES.map(t =>
    `<button type="button" role="menuitemradio" tabindex="-1" data-key="${t.key}">${ico(t)}${t.name}</button>`).join("") +
    '<button type="button" role="menuitemcheckbox" tabindex="-1" class="theme-day"><span class="theme-ico"></span>Daytime</button>' +
    '<button type="button" role="menuitemcheckbox" tabindex="-1" class="theme-move"><span class="theme-ico"></span>Floating movement</button>';
  const move = menu.querySelector(".theme-move"), day = menu.querySelector(".theme-day");
  const items = () => [...menu.querySelectorAll("button")].filter(b => b.offsetParent);

  const sync = () => {
    const t = cur();
    root.classList.toggle("friends-still", still);
    buildFriends();
    enterWorld();
    btn.innerHTML = `${ico(t)}<span>${t.name}</span><span class="theme-caret" aria-hidden="true">▾</span>`;
    btn.setAttribute("aria-label", "Theme: " + t.name);
    menu.querySelectorAll("[data-key]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.key === t.key)));
    move.setAttribute("aria-checked", String(!still));
    move.firstChild.textContent = still ? "" : "✓";
    day.setAttribute("aria-checked", String(isDay()));
    day.firstChild.textContent = isDay() ? "✓" : "";
  };
  const open = yes => {
    menu.hidden = !yes;
    btn.setAttribute("aria-expanded", String(yes));
    menu.classList.remove("from-left");
    if (yes && menu.getBoundingClientRect().left < 8) menu.classList.add("from-left"); /* the header wraps on a phone */
    if (yes) menu.querySelector('[aria-checked="true"]').focus();
  };

  /* The home page is drawn differently in Study Mode, so going in or out of it draws the page again. */
  const pick = key => {
    const was = quietLook(), y = window.scrollY;
    applyTheme(key); save("theme", key); sync();
    if (was !== quietLook() && document.querySelector("#app .floor")) { route(); window.scrollTo(0, y); }
  };

  btn.addEventListener("click", () => open(menu.hidden));
  btn.addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); open(true); } });
  menu.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b === move) { still = !still; save("friendsStill", still ? "1" : "0"); sync(); return; }
    if (b === day) { pick(cur().key + (isDay() ? "-night" : "-day")); return; }
    const t = THEMES.find(t => t.key === b.dataset.key);
    if (t !== cur()) pick(t.key + "-" + t.start);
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
