// Themes: two switches, saved in settings.theme = { mode, style }.
//   mode: "dark" (default), "light", or "auto" (follows the phone's light/dark setting)
//   style: "playful" (default: emojis, round blocks, color) or "classic" (same layout and functions; plain business font,
//   squarer corners, calmer colors; the menu and the bell get simple single-color icons and every other emoji disappears)
// The look itself lives in style.css under html[data-mode="light"] and html[data-style="classic"].
// index.html sets both attributes from the saved settings before the page draws, so it never flashes the wrong theme.

const THEME_MODES = [["dark", "Dark", "#6366f1"], ["light", "Light", "#f59e0b"], ["auto", "Match my phone", "#14b8a6"]];
const THEME_STYLES = [["playful", "Playful", "#f472b6"], ["classic", "Classic", "#64748b"]];
const phonePrefersLight = window.matchMedia("(prefers-color-scheme: light)");

function themeOf(settings) {
  const saved = (settings && settings.theme) || {};
  return { mode: ["light", "auto"].includes(saved.mode) ? saved.mode : "dark", style: saved.style === "classic" ? "classic" : "playful" };
}

function applyTheme(settings) {
  const theme = themeOf(settings);
  const shownMode = theme.mode === "auto" ? (phonePrefersLight.matches ? "light" : "dark") : theme.mode;
  const root = document.documentElement;
  const styleChanged = root.dataset.style !== theme.style;
  root.dataset.mode = shownMode;
  root.dataset.style = theme.style;
  document.querySelector('meta[name="theme-color"]').content = shownMode === "light" ? "#f2f3f7" : "#0d0e11";
  const bell = document.querySelector("#alerts-button .bell-glyph");
  if (bell) bell.innerHTML = theme.style === "classic" ? classicIconSvg("bell") : "&#128276;";
  if (theme.style === "classic") stripEmojisIn(document.body);
  return styleChanged;
}
phonePrefersLight.addEventListener("change", () => applyTheme(loadSettings()));

// ---- Classic: simple line icons for the menu and the bell (drawn here, single color), no emojis anywhere else.
const CLASSIC_ICON_PATHS = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  spending: "M3 4h3l2 11h11l2-8H7 M10 20h.01 M17 20h.01",
  cards: "M3 6h18v12H3z M3 10h18 M7 15h4",
  bills: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6",
  car: "M3 10l9-6 9 6 M5 10v8 M10 10v8 M14 10v8 M19 10v8 M3 20h18",
  todo: "M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5 M8 14h.01 M12 14h.01 M16 14h.01",
  budget: "M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5",
  earnings: "M12 3v18 M16 7c0-1.7-1.8-3-4-3s-4 1.3-4 3 1.8 3 4 3 4 1.3 4 3-1.8 3-4 3-4-1.3-4-3",
  goals: "M12 3a9 9 0 1 0 .01 0z M12 8a4 4 0 1 0 .01 0z M12 12h.01",
  hsa: "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z",
  retire: "M3 18h18 M6 18a6 6 0 0 1 12 0 M12 6v3 M5 10l2 1.5 M19 10l-2 1.5",
  settings: "M12 9a3 3 0 1 0 .01 0z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 20a2 2 0 0 0 4 0",
};

function classicIconSvg(name) {
  const path = CLASSIC_ICON_PATHS[name];
  return path ? `<svg class="classic-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>` : "";
}

// Removes emoji characters from the text inside an element (inputs keep what you typed).
const EMOJI_PATTERN = /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])(?:️|⃣|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic})*️?|️/gu;
function stripEmojisIn(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const changes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (EMOJI_PATTERN.test(node.nodeValue)) changes.push(node);
    EMOJI_PATTERN.lastIndex = 0;
  }
  for (const node of changes) {
    let text = node.nodeValue.replace(EMOJI_PATTERN, "").replace(/ {2,}/g, " ");
    if (!node.previousSibling) text = text.replace(/^ +/, ""); // "🚗 Car loan" becomes "Car loan", not " Car loan"
    node.nodeValue = text;
  }
}

// In Classic, anything drawn later (a page, a sheet, a toast) loses its emojis too.
new MutationObserver((mutations) => {
  if (document.documentElement.dataset.style !== "classic") return;
  for (const mutation of mutations) for (const added of mutation.addedNodes) {
    if (added.nodeType === Node.TEXT_NODE) stripEmojisIn(added.parentNode);
    else if (added.nodeType === Node.ELEMENT_NODE) stripEmojisIn(added);
  }
}).observe(document.body, { childList: true, subtree: true });

// ---- The Theme sheet: Settings > Theme, or hold the title at the top of any page. Every tap applies right away.
function openThemeSheet() {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor theme-sheet";
  const draw = () => {
    const theme = themeOf(loadSettings());
    const chips = (field, options, current) => `<div class="choice-list sheet-chips">${options.map(([value, name, color]) =>
      `<button class="choice-button${value === current ? " is-current" : ""}" data-theme-${field}="${value}" style="--dot:${color}"><i class="choice-dot"></i><b>${name}</b></button>`).join("")}</div>`;
    cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:#f472b6">&#127912;</span><span>Theme</span></div>
      <div class="filter-label">Colors</div>${chips("mode", THEME_MODES, theme.mode)}
      <div class="filter-label">Style</div>${chips("style", THEME_STYLES, theme.style)}
      <div class="small theme-note">${theme.style === "classic" ? "Classic: a plain business look with the same pages and buttons. Simple icons in the menu, no emojis." : "Playful: emojis, round blocks and color."}</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-theme-done><b>Done</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-theme-done]")) { cover.remove(); return; }
    const modeButton = event.target.closest("[data-theme-mode]");
    const styleButton = event.target.closest("[data-theme-style]");
    if (!modeButton && !styleButton) return;
    const settings = loadSettings();
    settings.theme = { ...themeOf(settings), ...(modeButton ? { mode: modeButton.dataset.themeMode } : { style: styleButton.dataset.themeStyle }) };
    saveSettings(settings);
    const styleChanged = applyTheme(settings);
    if (styleChanged) showEverything(); // Playful needs its emojis drawn back in; Classic swaps the menu icons
    draw();
    const picked = modeButton ? THEME_MODES.find(([value]) => value === settings.theme.mode)[1] : THEME_STYLES.find(([value]) => value === settings.theme.style)[1];
    showToast(`Theme: ${picked}.`);
  });
  document.body.appendChild(cover);
}

document.getElementById("theme-button").addEventListener("click", openThemeSheet);

// Hold the title at the top of any page to open the Theme sheet.
(() => {
  let holdTimer = null;
  const title = document.getElementById("page-title");
  title.addEventListener("touchstart", () => { holdTimer = setTimeout(() => { holdTimer = null; longPressFired = true; openThemeSheet(); }, LONG_PRESS_MS); }, { passive: true });
  for (const name of ["touchmove", "touchend", "touchcancel"]) title.addEventListener(name, () => clearTimeout(holdTimer), { passive: true });
})();
