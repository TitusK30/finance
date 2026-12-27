// Settings: a short home screen, and one page behind each of its buttons. Set up (setup-page.js) works the same way.
// This file holds the list of pages, their line icons, the "at a glance" facts, the Back button and the sliding between pages.
// Which page is open is kept in memory only. Pop-up motion lives in gestures.js.

// ---- Icons: two-tone line drawings like the menu's, drawn in the row's own color (they also work in Classic) ----
const SETTINGS_ICONS = {
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path d="M19.5 3.5v4.2h-4.2"/>',
  relay: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  bank: '<path class="duo" d="M3.5 9 12 4l8.5 5z"/><path d="M3.5 9 12 4l8.5 5zM6 9v8M10 9v8M14 9v8M18 9v8M4 17.3h16M3 20.3h18"/>',
  key: '<circle class="duo" cx="8" cy="15.5" r="4.3"/><circle cx="8" cy="15.5" r="4.3"/><path d="m11.2 12.3 8.3-8.3M15.8 7.7l2.8 2.8"/>',
  bolt: '<path class="duo" d="M13 3 5 13.5h6L10 21l9-11.5h-6.5z"/><path d="M13 3 5 13.5h6L10 21l9-11.5h-6.5z"/>',
  people: '<circle class="duo" cx="9" cy="8.5" r="3.3"/><circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.5a3.2 3.2 0 0 1 0 6M17.3 14.3a5.6 5.6 0 0 1 3.7 5.2"/>',
  sync: '<path d="M4.5 11a7.5 7.5 0 0 1 13.2-3.8L19.5 9M19.5 13a7.5 7.5 0 0 1-13.2 3.8L4.5 15"/><path d="M19.5 4.8V9h-4.2M4.5 19.2V15h4.2"/>',
  more: '<circle class="duo" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="8.5"/><path class="dot" d="M8 12h.01M12 12h.01M16 12h.01"/>',
  search: '<circle class="duo" cx="10.5" cy="10.5" r="6"/><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  copy: '<rect class="duo" x="8.5" y="8.5" width="11" height="11.5" rx="2.5"/><rect x="8.5" y="8.5" width="11" height="11.5" rx="2.5"/><path d="M15.5 5.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v8a2 2 0 0 0 1.5 2"/>',
  undo: '<path d="M9 13.5 4.5 9 9 4.5"/><path d="M4.5 9h9.3a5.6 5.6 0 0 1 0 11.2H9"/>',
  palette: '<path class="duo" d="M12 3.5a8.5 8.5 0 1 0 0 17c1.6 0 2.2-1.1 1.7-2.3-.6-1.6.4-2.8 2-2.8h2.2a2.6 2.6 0 0 0 2.6-2.7C20.3 7.6 16.7 3.5 12 3.5z"/><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.6 0 2.2-1.1 1.7-2.3-.6-1.6.4-2.8 2-2.8h2.2a2.6 2.6 0 0 0 2.6-2.7C20.3 7.6 16.7 3.5 12 3.5z"/><path class="dot" d="M7.8 12.5h.01M9.5 8.3h.01M14 7.8h.01"/>',
  pages: '<rect class="duo" x="4" y="4" width="16" height="16" rx="3"/><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 4v16M12.5 9H17M12.5 13H17"/>',
  bell: '<path class="duo" d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.7 1.5H4.3z"/><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.7 1.5H4.3zM10 20.8a2.2 2.2 0 0 0 4 0"/>',
  phone: '<rect class="duo" x="6.5" y="3" width="11" height="18" rx="2.8"/><rect x="6.5" y="3" width="11" height="18" rx="2.8"/><path d="M10.8 18h2.4"/>',
  bulb: '<path class="duo" d="M12 3.5a6 6 0 0 0-3.6 10.8c.8.6 1.1 1.3 1.1 2.2h5c0-.9.3-1.6 1.1-2.2A6 6 0 0 0 12 3.5z"/><path d="M12 3.5a6 6 0 0 0-3.6 10.8c.8.6 1.1 1.3 1.1 2.2h5c0-.9.3-1.6 1.1-2.2A6 6 0 0 0 12 3.5zM10 20h4"/>',
  shield: '<path class="duo" d="m12 3 7.5 2.8v5.7c0 4.6-3.2 7.9-7.5 9.5-4.3-1.6-7.5-4.9-7.5-9.5V5.8z"/><path d="m12 3 7.5 2.8v5.7c0 4.6-3.2 7.9-7.5 9.5-4.3-1.6-7.5-4.9-7.5-9.5V5.8zM8.8 11.8l2.3 2.3 4.1-4.2"/>',
  box: '<path class="duo" d="M4.5 8.5h15V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19z"/><path d="M4.5 8.5V19A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5V8.5M3 4.5h18v4H3zM10 12.5h4"/>',
  cloud: '<path class="duo" d="M7 18.5a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 11a3.8 3.8 0 0 1-.5 7.5z"/><path d="M7 18.5a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 11a3.8 3.8 0 0 1-.5 7.5zM12 10v5M9.8 13l2.2 2.2 2.2-2.2"/>',
  restore: '<path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4"/><path d="M4.5 3.5v4.2h4.2M12 8.3V12l2.6 1.6"/>',
  file: '<path class="duo" d="M6 3.5h8l4 4v13H6z"/><path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12.5h6M9 16h4"/>',
  save: '<path d="M12 4v10M8.3 10.5 12 14.2l3.7-3.7M5 16.5v3h14v-3"/>',
  pay: '<rect class="duo" x="3" y="6.5" width="18" height="11" rx="2.2"/><rect x="3" y="6.5" width="18" height="11" rx="2.2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 10v4M17.5 10v4"/>',
  coins: '<ellipse class="duo" cx="12" cy="7" rx="7.5" ry="3"/><ellipse cx="12" cy="7" rx="7.5" ry="3"/><path d="M4.5 7v5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V7M4.5 12v5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-5"/>',
  card: '<rect class="duo" x="2.5" y="5.5" width="19" height="13" rx="2.6"/><rect x="2.5" y="5.5" width="19" height="13" rx="2.6"/><path d="M2.5 10h19M6 14.5h4"/>',
  receipt: '<path class="duo" d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z"/><path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21zM9 8h6M9 12h6"/>',
  car: '<path class="duo" d="M3.5 12.5 6 7h12l2.5 5.5V17h-17z"/><path d="M3.5 12.5 6 7h12l2.5 5.5V17h-17zM3.5 12.5h17M6 17v2M18 17v2"/><path class="dot" d="M7.3 14.8h.01M16.7 14.8h.01"/>',
  heart: '<path class="duo" d="M12 20s-7.8-4.6-7.8-10.3A4.4 4.4 0 0 1 12 7.1a4.4 4.4 0 0 1 7.8 2.6C19.8 15.4 12 20 12 20z"/><path d="M12 20s-7.8-4.6-7.8-10.3A4.4 4.4 0 0 1 12 7.1a4.4 4.4 0 0 1 7.8 2.6C19.8 15.4 12 20 12 20z"/>',
  sun: '<circle class="duo" cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  clock: '<circle class="duo" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3.2 2"/>',
  gift: '<path class="duo" d="M5 11h14v9.5H5z"/><path d="M5 11v9.5h14V11M3.5 7.5h17V11h-17zM12 7.5v13M12 7.5C8 7.5 7 3.5 9.5 3.5c1.8 0 2.5 2.5 2.5 4 0-1.5.7-4 2.5-4 2.5 0 1.5 4-2.5 4z"/>',
  cart: '<path class="duo" d="M5 8.5h14l-1.2 11.7H6.200z"/><path d="M5 8.5h14l-1.2 11.7H6.200zM9 11V7a3 3 0 0 1 6 0v4"/>',
  target: '<circle class="duo" cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><path class="dot" d="M12 12h.01"/>',
  tag: '<path class="duo" d="M4 4h8l8.3 8.3-8 8L4 12z"/><path d="M4 4h8l8.3 8.3-8 8L4 12z"/><path class="dot" d="M8.3 8.300h.01"/>',
  question: '<circle class="duo" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.700a2.4 2.4 0 1 1 3.5 2.100c-.8.4-1.2.9-1.2 1.7"/><path class="dot" d="M12 16.400h.01"/>',
  sparkle: '<path class="duo" d="m12 3.5 2.2 6.3 6.3 2.2-6.3 2.200L12 20.500l-2.2-6.300L3.5 12l6.3-2.200z"/><path d="m12 3.5 2.2 6.3 6.3 2.2-6.3 2.200L12 20.500l-2.2-6.300L3.5 12l6.3-2.200z"/>',
  compass: '<circle class="duo" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="8.5"/><path d="m15.7 8.3-2.2 5.2-5.2 2.2 2.2-5.200z"/>',
  guide: '<path class="duo" d="M12 5.5v15a3 3 0 0 0-2.5-1.3H4V4.2h5.5A3 3 0 0 1 12 5.5z"/><path d="M12 5.5a3 3 0 0 0-2.5-1.3H4v15h5.5A3 3 0 0 1 12 20.5a3 3 0 0 1 2.5-1.3H20v-15h-5.5A3 3 0 0 0 12 5.5zM12 5.5v15"/>',
  info: '<circle class="duo" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="8.5"/><path d="M12 11.2v5"/><path class="dot" d="M12 7.8h.01"/>',
  setup: '<rect class="duo" x="4" y="3.5" width="16" height="17" rx="3"/><rect x="4" y="3.5" width="16" height="17" rx="3"/><path d="M7.5 9 9 10.5 11.5 8M7.5 15 9 16.5l2.5-2.5M14 9.5h3M14 15.5h3"/>',
};

function settingsIconHtml(name, extraClass = "") {
  return `<span class="settings-icon${extraClass}" aria-hidden="true"><svg class="menu-emblem" viewBox="0 0 24 24">${SETTINGS_ICONS[name] || SETTINGS_ICONS.more}</svg></span>`;
}
for (const holder of document.querySelectorAll("[data-settings-icon]")) holder.outerHTML = settingsIconHtml(holder.dataset.settingsIcon);

// ---- The pages behind the buttons on the Settings home, in the order they are shown. Colors are the --hue- names in style.css. ----
const SETTINGS_PARTS = {
  bank: { title: "Bank and sync", icon: "bank", color: "var(--hue-blue)" },
  look: { title: "Look and feel", icon: "palette", color: "var(--hue-pink)" },
  alerts: { title: "Notifications", icon: "bell", color: "var(--hue-amber)" },
  lock: { title: "Security", icon: "shield", color: "var(--hue-teal)" },
  backups: { title: "Backups", icon: "box", color: "var(--hue-green)" },
  about: { title: "About", icon: "info", color: "var(--hue-indigo)" },
};
let settingsPartOpen = ""; // "" is the Settings home

const pageIsOpen = (pageName) => !document.getElementById("page-" + pageName).hidden;
const openPageElement = () => document.getElementById("page-" + PAGE_NAMES.find(pageIsOpen));

// One level up from what is on screen, or null when the menu button belongs there.
function placeAbove() {
  if (pageIsOpen("settings")) return settingsPartOpen ? { page: "settings", part: "" } : null;
  if (pageIsOpen("setup") && !wizardActive) return setupPartOpen ? { page: "setup", part: "" } : { page: "settings", part: "" };
  return null;
}
const placeOnScreen = () => (pageIsOpen("settings") ? { page: "settings", part: settingsPartOpen } : { page: "setup", part: setupPartOpen });

// The title and the button left of it: the menu on every normal page, Back inside Settings.
function showTopBarForPlace() {
  const canGoBack = Boolean(placeAbove());
  document.getElementById("back-button").hidden = !canGoBack;
  document.getElementById("menu-button").hidden = canGoBack;
  const partShown = pageIsOpen("settings") ? SETTINGS_PARTS[settingsPartOpen] : pageIsOpen("setup") && !wizardActive ? SETUP_PARTS[setupPartOpen] : null;
  if (partShown) document.getElementById("page-title").textContent = partShown.title;
}

function showSettingsPart(part) {
  settingsPartOpen = part;
  for (const view of document.querySelectorAll("#page-settings > [data-settings-part]")) view.hidden = view.dataset.settingsPart !== (part || "home");
  if (!part && pageIsOpen("settings")) document.getElementById("page-title").textContent = document.getElementById("tab-settings").dataset.title;
  showTopBarForPlace();
}

// Set up draws only the page that is open.
function showSetupPart(part) {
  const settings = loadSettings();
  if (setupPartOpen === part || !settings) return;
  setupPartOpen = part;
  if (!part && pageIsOpen("setup")) document.getElementById("page-title").textContent = document.getElementById("tab-setup").dataset.title;
  showSetupPage(settings);
}

// Every normal page change (showPage) starts at the top level.
function closeSettingsParts() {
  showSettingsPart("");
  showSetupPart("");
}

function showPlace(place) {
  if (!pageIsOpen(place.page)) showPage(place.page);
  if (place.page === "settings") showSettingsPart(place.part);
  else showSetupPart(place.part);
}

const scrollOfPlaces = {}; // where each list was, so Back lands on the same spot
const nameOfPlace = ({ page, part }) => `${page}:${part}`;
function openSettingsPart(part) {
  slideBetweenPages("forward", () => { showPlace({ page: "settings", part }); window.scrollTo(0, 0); });
}

function goBackInSettings() {
  const above = placeAbove();
  if (above) slideBetweenPages("back", () => { showPlace(above); window.scrollTo(0, scrollOfPlaces[nameOfPlace(above)] || 0); });
}

// ---- Sliding: the new page glides in over the old one, which drifts a little and dims. Only transform and opacity move.
const SLIDE_MS = 380;
let endSlideNow = null; // finishes a slide that is still running, so quick taps never stack up

// A still picture of the page that is leaving. It has no ids and takes no taps, so the real page is free right away.
function pictureOfPage(page) {
  const box = page.getBoundingClientRect();
  const picture = document.createElement("div");
  picture.className = "page-picture";
  picture.inert = true;
  picture.setAttribute("aria-hidden", "true");
  Object.assign(picture.style, { top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px` });
  const copy = page.cloneNode(true);
  for (const element of [copy, ...copy.querySelectorAll("[id]")]) element.removeAttribute("id");
  picture.appendChild(copy);
  return picture;
}

// direction: "forward" or "back". change() swaps the page. isHeld: a finger moves it (the edge swipe below).
function slideBetweenPages(direction, change, isHeld = false) {
  if (endSlideNow) endSlideNow();
  const isForward = direction === "forward";
  if (isForward) scrollOfPlaces[nameOfPlace(placeOnScreen())] = window.scrollY;
  const picture = pictureOfPage(openPageElement());
  change();
  const page = openPageElement();
  for (const move of page.getAnimations()) move.finish(); // the usual page fade would show through
  const [onTop, below] = isForward ? [page, picture] : [picture, page];
  picture.classList.toggle("is-below", isForward);
  onTop.classList.add("is-slide-on-top");
  document.documentElement.classList.add("is-sliding");
  document.body.appendChild(picture);
  const timing = { duration: SLIDE_MS, easing: isHeld ? "linear" : SHEET_EASING, fill: "both" };
  const away = "translateX(calc(100% + 40px))";
  const moves = motionIsReduced()
    ? [page.animate({ opacity: [0, 1] }, { duration: 140, fill: "both" }), picture.animate({ opacity: [1, 0] }, { duration: 100, fill: "both" })]
    : [onTop.animate({ transform: isForward ? [away, "none"] : ["none", away] }, timing),
      below.animate({ transform: isForward ? ["none", "translateX(-26%)"] : ["translateX(-26%)", "none"], opacity: isForward ? [1, 0.3] : [0.3, 1] }, timing)];
  const end = () => {
    if (endSlideNow !== end) return;
    endSlideNow = null;
    moves.forEach((move) => move.cancel());
    picture.remove();
    page.classList.remove("is-slide-on-top");
    document.documentElement.classList.remove("is-sliding");
  };
  endSlideNow = end;
  if (isHeld) moves.forEach((move) => move.pause());
  else moves[0].finished.then(end, () => {});
  return { moves, end };
}

// Swipe in from the left edge to go back: the page follows the finger, and letting go finishes it or puts it back.
(() => {
  const EDGE_PIXELS = 28;
  let edge = null;
  document.addEventListener("touchstart", (event) => {
    const touch = event.touches[0];
    const isBackSwipe = event.touches.length === 1 && touch.clientX < EDGE_PIXELS && placeAbove() && !event.target.closest(".date-cover, #side-menu");
    edge = isBackSwipe ? { startX: touch.clientX, startY: touch.clientY, lastX: touch.clientX, startTime: event.timeStamp, slide: null } : null;
  }, { passive: true });
  document.addEventListener("touchmove", (event) => {
    if (!edge) return;
    const x = event.touches[0].clientX, moved = x - edge.startX, upDown = Math.abs(event.touches[0].clientY - edge.startY);
    if (!edge.slide) {
      if (upDown > 10 && upDown > moved) { edge = null; return; } // a scroll
      if (moved < 8) return;
      const above = placeAbove();
      edge.returnTo = { place: placeOnScreen(), scrollY: window.scrollY };
      edge.slide = motionIsReduced() ? { moves: [] } : slideBetweenPages("back", () => { showPlace(above); window.scrollTo(0, scrollOfPlaces[nameOfPlace(above)] || 0); }, true);
    }
    event.preventDefault();
    edge.lastX = x;
    for (const move of edge.slide.moves) move.currentTime = Math.max(0, Math.min(1, moved / window.innerWidth)) * SLIDE_MS;
  }, { passive: false });
  const letGo = (event) => {
    if (!edge || !edge.slide) { edge = null; return; }
    const { slide, startX, lastX, startTime, returnTo } = edge;
    edge = null;
    const moved = lastX - startX, isQuickFlick = moved / Math.max(1, event.timeStamp - startTime) > 0.5;
    const goesBack = event.type === "touchend" && (moved > window.innerWidth * 0.35 || isQuickFlick);
    if (!slide.moves.length) { if (goesBack) goBackInSettings(); return; }
    for (const move of slide.moves) { move.playbackRate = goesBack ? 1.6 : -1.6; move.play(); }
    slide.moves[0].finished.then(() => {
      slide.end();
      if (goesBack) return;
      showPlace(returnTo.place);
      for (const move of openPageElement().getAnimations()) move.finish();
      window.scrollTo(0, returnTo.scrollY);
    }, () => {});
  };
  document.addEventListener("touchend", letGo, { passive: true });
  document.addEventListener("touchcancel", letGo, { passive: true });
})();

// ---- Lists that open in place grow and shrink instead of jumping (measured once, then only this one box moves) ----
document.addEventListener("click", (event) => {
  const summary = event.target.closest("summary");
  const fold = summary && summary.parentElement;
  if (!fold || !fold.matches(".setup-list, .push-more, .backup-more, .checking-fold") || motionIsReduced()) return;
  event.preventDefault();
  const body = summary.nextElementSibling;
  const isOpening = !fold.open || fold.classList.contains("is-closing");
  const startHeight = fold.open ? body.offsetHeight : 0;
  for (const move of body.getAnimations()) move.cancel();
  fold.classList.toggle("is-closing", !isOpening);
  fold.open = true;
  const fullHeight = body.offsetHeight;
  body.style.overflow = "hidden";
  const move = body.animate({ height: [`${startHeight}px`, `${isOpening ? fullHeight : 0}px`], opacity: isOpening ? [0.2, 1] : [1, 0] }, { duration: isOpening ? 300 : 220, easing: SHEET_EASING });
  move.onfinish = () => {
    body.style.overflow = "";
    if (isOpening) return;
    fold.classList.remove("is-closing");
    fold.open = false;
  };
});

// A sheet that draws itself again would make its switches jump. This draws, then lets every switch that changed glide over.
function drawWithGlidingSwitches(cover, draw) {
  const statesOf = () => [...cover.querySelectorAll('[role="switch"]')].map((control) => [control, control.getAttribute("aria-checked") === "true"]);
  const before = statesOf();
  draw();
  if (motionIsReduced() || !before.length) return;
  statesOf().forEach(([control, isOn], position) => {
    if (!before[position] || before[position][1] === isOn) return;
    const places = ["translateX(0)", "translateX(20px)"];
    control.animate({ transform: isOn ? places : places.reverse() }, { duration: 320, easing: "cubic-bezier(0.3, 1.45, 0.5, 1)", pseudoElement: "::after" });
  });
}

// ---- Settings at a glance: the bank card, one quiet line on every button, the top of every page and the small values.
// Filled each time Settings opens and whenever something behind it changes.
function shortDateFromMs(milliseconds) {
  return new Date(milliseconds).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function drawIfChanged(element, html) {
  if (element.dataset.drawn === html) return;
  element.dataset.drawn = html;
  element.innerHTML = html;
}

function showSettingsSummary() {
  const settings = loadSettings();
  const setValue = (id, text) => { document.getElementById(id).textContent = text; };
  const relayAddress = localStorage.getItem(RELAY_ADDRESS_KEY);
  const lastRefresh = Number(localStorage.getItem(LAST_REFRESH_KEY) || 0);
  const lastBackup = Number(localStorage.getItem(LAST_BACKUP_KEY) || 0);
  const pinIsOn = Boolean(localStorage.getItem("finance_os_pin"));
  const daysSinceBackup = lastBackup ? Math.floor((Date.now() - lastBackup) / 86400000) : null;
  const versionWords = RUNNING_VERSION ? `Version ${RUNNING_VERSION}` : "";
  const essentials = settings ? setupEssentials(settings) : [];
  const doneCount = essentials.filter((item) => item.done).length;
  const reviewCount = settings ? reviewItemsOf(settings).length : 0; // finds the bank was unsure about (Is this right?)
  const theme = savedThemeOf(settings);
  const themeWords = settings ? `${({ dark: "Dark", light: "Light", auto: "Matches your phone" })[theme.mode]} · ${themeNameOf(settings, nameOfHalf(settings, shownModeNow()), shownModeNow())}` : "Start set-up first";
  const alertWords = settings ? `${Object.values(notificationPrefs(settings).kinds).filter((kind) => kind.on).length} of ${Object.keys(ALERT_KINDS).length} alerts on` : "Start set-up first";
  const refreshWords = !relayAddress ? "Not linked yet" : lastRefresh ? `Updated ${minutesAgoText((Date.now() - lastRefresh) / 60000)}` : "Not refreshed yet";
  const backupWords = lastBackup ? `Backed up ${daysSinceBackup === 0 ? "today" : shortDateFromMs(lastBackup)}` : "No backup yet";
  const pinWords = pinIsOn ? "PIN is on" : "No PIN yet";

  // buttonLine: the quiet line on the home button. title and detail: the top of the page behind it.
  const facts = {
    bank: { buttonLine: refreshWords, title: relayAddress ? "Connected" : "No bank linked", detail: relayAddress ? refreshWords : "Optional. Your relay connects it." },
    look: { buttonLine: themeWords, title: themeWords, detail: "Colors, menu and shortcuts" },
    alerts: { buttonLine: alertWords, title: alertWords, detail: `Phone notifications: ${pushStatusText()}` },
    lock: { buttonLine: pinWords, title: pinWords, detail: pinIsOn ? "Asked each time the app opens" : "Keep the app private on this phone" },
    backups: { buttonLine: backupWords, title: backupWords, detail: !lastBackup ? "Save one file to Files or iCloud" : daysSinceBackup >= 30 ? "Time for a new one" : "One file holds everything", needsALook: !lastBackup || daysSinceBackup >= 30 },
    about: { buttonLine: versionWords || "Updates and guide", title: "Finance OS", detail: versionWords },
  };
  drawIfChanged(document.getElementById("settings-status"), `${settingsIconHtml("relay")}<span class="settings-text"><b>${relayAddress ? "Bank connected" : "No bank linked"}</b><span>${escapeHtml(relayAddress ? refreshWords : "Optional. Fills in your balances.")}</span></span>
    <button class="settings-now-button" data-settings-now="${relayAddress ? "refresh-button" : "connect-relay-button"}">${relayAddress ? "Refresh" : "Connect"}</button>`);
  drawIfChanged(document.getElementById("open-setup-button"), `${settings ? progressRingHtml(doneCount, essentials.length) : settingsIconHtml("setup")}<span class="settings-text"><b>Set up</b><span${reviewCount ? ' class="needs-a-look"' : ""}>${!settings ? "Pay, cards, bills and loans" : reviewCount ? `${plural(reviewCount, "thing")} to check` : doneCount === essentials.length ? "All basics done" : `${doneCount} of ${essentials.length} basics done`}</span></span>`);
  drawIfChanged(document.getElementById("settings-tiles"), Object.entries(SETTINGS_PARTS).map(([part, { title, icon, color }]) =>
    `<button class="settings-tile" data-settings-open="${part}" style="--row-color:${color}">${settingsIconHtml(icon)}<span class="settings-text"><b>${title}</b><span${facts[part].needsALook ? ' class="needs-a-look"' : ""}>${escapeHtml(facts[part].buttonLine)}</span></span></button>`).join(""));
  for (const lead of document.querySelectorAll("[data-settings-lead]")) {
    const part = lead.dataset.settingsLead;
    lead.style.setProperty("--row-color", SETTINGS_PARTS[part].color);
    drawIfChanged(lead, `${settingsIconHtml(SETTINGS_PARTS[part].icon, " is-big")}<b>${escapeHtml(facts[part].title)}</b><span>${escapeHtml(facts[part].detail)}</span>`);
  }

  setValue("settings-relay-value", relayAddress ? "Connected" : "Not connected · optional");
  for (const bankOnly of document.querySelectorAll("#page-settings .needs-relay")) bankOnly.hidden = !relayAddress; // refresh, logins and live balances wait for a relay
  document.getElementById("copy-app-key-button").hidden = (settings || {}).bank_reading !== 2; // the first phone made the key itself, so nobody has it written down
  showLiveBalancesLabel();
  showSyncLabel();
  setValue("settings-theme-value", themeWords);
  setValue("settings-menu-value", !settings ? "Start set-up first" : settings.hidden_tabs.length ? `${plural(settings.hidden_tabs.length, "tab")} hidden` : "All tabs shown");
  setValue("settings-alerts-value", alertWords);
  setValue("settings-push-value", pushStatusText());
  setValue("settings-pin-title", pinIsOn ? "Change PIN" : "Set a PIN");
  document.getElementById("remove-pin-button").hidden = !pinIsOn;
  const lastCloudBackup = Number(localStorage.getItem(CLOUD_BACKUP_MS_KEY) || 0);
  setValue("relay-restore-value", lastCloudBackup ? `Saved automatically · last ${shortDateFromMs(lastCloudBackup)}` : "Saved automatically after a refresh");
  document.getElementById("undo-restore-button").hidden = !localStorage.getItem(RESTORE_UNDO_KEY);
}

document.getElementById("back-button").addEventListener("click", goBackInSettings);
document.addEventListener("click", (event) => {
  const tile = event.target.closest("[data-settings-open]");
  if (tile) { openSettingsPart(tile.dataset.settingsOpen); return; }
  const shortcut = event.target.closest("[data-settings-now]");
  if (shortcut) document.getElementById(shortcut.dataset.settingsNow).click();
});
