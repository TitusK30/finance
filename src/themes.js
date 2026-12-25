// Themes on screen: paints the saved theme (theme-tokens.js has the themes and the math), swaps emojis for line icons
// (theme-icons.js) and opens the Theme sheet (theme-editor.js). Themes are per phone; what is saved is described at the top of theme-tokens.js.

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
    if (!parent || parent.closest("script, style, textarea, .keeps-emoji")) continue;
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

document.getElementById("theme-button").addEventListener("click", () => openThemeSheet()); // theme-editor.js loads after this file

// Hold the title at the top of any page to open the Theme sheet.
(() => {
  let holdTimer = null;
  const title = document.getElementById("page-title");
  title.addEventListener("touchstart", () => { holdTimer = setTimeout(() => { holdTimer = null; longPressFired = true; openThemeSheet(); }, LONG_PRESS_MS); }, { passive: true });
  for (const name of ["touchmove", "touchend", "touchcancel"]) title.addEventListener(name, () => clearTimeout(holdTimer), { passive: true });
})();
