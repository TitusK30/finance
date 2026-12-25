// Themes on screen: paints the saved theme (theme-tokens.js has the themes and the math), swaps emojis for line icons
// (theme-icons.js) and opens the Theme sheet. Themes are per phone; what is saved is described at the top of theme-tokens.js.

const THEME_MODES = [["dark", "Dark", "var(--c-818cf8)"], ["light", "Light", "var(--c-f59e0b)"], ["auto", "Match my phone", "var(--c-2dd4bf)"]];
const THEME_STYLES = [["playful", "Playful", "var(--c-f472b6)"], ["classic", "Classic", "var(--c-94a3b8)"]];
const phonePrefersLight = window.matchMedia("(prefers-color-scheme: light)");

function applyTheme(settings) {
  const root = document.documentElement;
  const hadLineIcons = root.dataset.icons === "line";
  const { mode, look } = paintTheme(settings);
  document.querySelector('meta[name="theme-color"]').content = root.style.getPropertyValue("--page-background");
  if (look.icons === "line") swapEmojisIn(document.body);
  else if (hadLineIcons) bringEmojisBackIn(document.body);
  return mode;
}
phonePrefersLight.addEventListener("change", () => fadeToTheme(loadSettings()));

// The same, with the colors fading over (style.css, .is-changing-theme). Taps and scrolling go on meanwhile.
let themeFadeTimer = null;
function fadeToTheme(settings) {
  const { classList } = document.documentElement;
  classList.add("is-changing-theme");
  clearTimeout(themeFadeTimer);
  themeFadeTimer = setTimeout(() => classList.remove("is-changing-theme"), 340);
  applyTheme(settings);
}

// ---- Line icons: an emoji that stands alone becomes a drawing, one inside a sentence is left out. Both can be undone in place.
// Only real emojis count: signs such as the menu's three lines, arrows and stars are letters and stay.
const EMOJI_PATTERN = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}(?=\uFE0F)|[\u23F1\u26A0\u{1F321}-\u{1F6F3}])(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\u200D\p{Extended_Pictographic})*\uFE0F?/gu;
const textBeforeSwap = new WeakMap(); // text node -> what it said with its emojis
function swapEmojisIn(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.nodeValue.search(EMOJI_PATTERN) >= 0) textNodes.push(node);
  for (const node of textNodes) {
    const parent = node.parentElement, emojis = node.nodeValue.match(EMOJI_PATTERN);
    if (!parent || parent.closest("script, style, textarea")) continue;
    const standsAlone = emojis.length === 1 && node.nodeValue.trim() === emojis[0] && !parent.closest("svg, option");
    if (standsAlone) {
      const holder = document.createElement("template");
      holder.innerHTML = lineIconSvg(iconNameOfEmoji(emojis[0]));
      holder.content.firstChild.dataset.emoji = emojis[0];
      node.replaceWith(holder.content.firstChild);
      continue;
    }
    let text = node.nodeValue.replace(EMOJI_PATTERN, "").replace(/ {2,}/g, " ");
    if (!node.previousSibling) text = text.replace(/^ +/, ""); // "(car) Car loan" becomes "Car loan", not " Car loan"
    textBeforeSwap.set(node, [text, node.nodeValue]);
    node.nodeValue = text;
  }
}
function bringEmojisBackIn(root) {
  for (const icon of root.querySelectorAll("svg[data-emoji]")) icon.replaceWith(icon.dataset.emoji);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const [textNow, textBefore] = textBeforeSwap.get(node) || [];
    if (textNow === node.nodeValue) node.nodeValue = textBefore;
  }
}

// Anything drawn later (a page, a sheet, a toast) gets its line icons too, before it is painted.
new MutationObserver((mutations) => {
  if (document.documentElement.dataset.icons !== "line") return;
  for (const mutation of mutations) for (const added of mutation.addedNodes) {
    if (added.nodeType === Node.TEXT_NODE) swapEmojisIn(added.parentNode);
    else if (added.nodeType === Node.ELEMENT_NODE) swapEmojisIn(added);
  }
}).observe(document.body, { childList: true, subtree: true });

// ---- The Theme sheet: Settings > Theme, or hold the title at the top of any page. Every tap applies right away.
function openThemeSheet() {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor theme-sheet";
  const draw = () => {
    const theme = savedThemeOf(loadSettings());
    const chips = (field, options, current) => `<div class="choice-list sheet-chips">${options.map(([value, name, color]) =>
      `<button class="choice-button${value === current ? " is-current" : ""}" data-theme-${field}="${value}" style="--dot:${color}"><i class="choice-dot"></i><b>${name}</b></button>`).join("")}</div>`;
    cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-f472b6)">&#127912;</span><span>Theme</span></div>
      <div class="filter-label">Colors</div>${chips("mode", THEME_MODES, theme.mode)}
      <div class="filter-label">Style</div>${chips("style", THEME_STYLES, theme.style)}
      <div class="small theme-note">${theme.style === "classic" ? "Classic: a plain business look with the same pages and buttons. Line icons, no emojis." : "Playful: emojis, round blocks and color."}</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-theme-done><b>Done</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-theme-done]")) { cover.remove(); return; }
    const modeButton = event.target.closest("[data-theme-mode]");
    const styleButton = event.target.closest("[data-theme-style]");
    if (!modeButton && !styleButton) return;
    const settings = loadSettings();
    settings.theme = { ...settings.theme, ...(modeButton ? { mode: modeButton.dataset.themeMode } : { style: styleButton.dataset.themeStyle }) };
    saveSettings(settings);
    fadeToTheme(settings);
    if (styleButton) showEverything(); // the menu has its own icons for each style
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
