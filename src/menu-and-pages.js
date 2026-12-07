// The side menu and the Customize button at the bottom of every page.
// Menu: hold a tab and drag it to move it, hold and let go to rename it, change its emoji or hide it, swipe it left to hide it.
// Hidden tabs wait under "Hidden" at the bottom of the menu; tap one to bring it back. All of it is saved in settings
// (menu_order, menu_labels, hidden_tabs), and Settings > Menu and pages opens the same list.

const MENU_FIXED_TABS = ["setup", "settings"]; // never moved: Set up has no button and Settings stays last

// The name and emoji each tab ships with, read once from index.html.
const MENU_DEFAULT_LABELS = Object.fromEntries([...document.querySelectorAll("#side-menu > button[id^='tab-']")].map((button) => {
  const icon = button.querySelector(".menu-icon");
  return [button.id.slice(4), { title: button.dataset.title, icon: icon ? icon.textContent : "" }];
}));

function menuTabNames() {
  return Object.keys(MENU_DEFAULT_LABELS).filter((name) => !MENU_FIXED_TABS.includes(name));
}

// A tab that is new since you saved your order goes right after the tab it follows in the default menu (Budget after Spending).
function menuOrderOf(settings) {
  const order = (settings.menu_order || []).filter((name) => menuTabNames().includes(name));
  const defaults = menuTabNames();
  for (const name of defaults) {
    if (order.includes(name)) continue;
    const before = defaults.slice(0, defaults.indexOf(name)).reverse().find((earlier) => order.includes(earlier));
    order.splice(before ? order.indexOf(before) + 1 : order.length, 0, name);
  }
  return order;
}


// TRIAL: menu emblems. Two-tone line drawings: a soft filled shape ("duo") under crisp outlines, drawn in each tab's color.
const MENU_EMBLEMS = {
  home: '<path class="duo" d="M5.5 10.5 12 5l6.5 5.5V20h-13z"/><path d="M3.5 11.5 12 4l8.5 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>',
  spending: '<path class="duo" d="M5 8.5h14l-1.2 11.7H6.2z"/><path d="M5 8.5h14l-1.2 11.7H6.2z"/><path d="M9 11V7a3 3 0 0 1 6 0v4"/>',
  budget: '<path class="duo" d="M12 3.5A8.5 8.5 0 0 1 20.5 12H12z"/><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5V12h8.5"/>',
  earnings: '<rect class="duo" x="3" y="6.5" width="18" height="11" rx="2"/><rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 10v4M17.5 10v4"/>',
  cards: '<path class="duo" d="M2.5 8a2.5 2.5 0 0 1 2.5-2.5h14A2.5 2.5 0 0 1 21.5 8v2h-19z"/><rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19M6 14.5h4"/>',
  bills: '<path class="duo" d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z"/><path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
  car: '<path class="duo" d="M3.5 9 12 4l8.5 5z"/><path d="M3.5 9 12 4l8.5 5z"/><path d="M6 9v8.5M10 9v8.5M14 9v8.5M18 9v8.5M4 17.5h16M3 20.5h18"/>',
  retire: '<path class="duo" d="M6.5 16a5.5 5.5 0 0 1 11 0z"/><path d="M6.5 16a5.5 5.5 0 0 1 11 0"/><path d="M3 16h18M7.5 19.5h9M12 5v2.2M5.3 8.3l1.6 1.6M18.7 8.3l-1.6 1.6"/>',
  todo: '<path class="duo" d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12a2.5 2.5 0 0 1 2.5 2.5V10h-17z"/><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path class="dot" d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>',
  goals: '<circle class="duo" cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle class="fill" cx="12" cy="12" r="1.6"/>',
  hsa: '<path class="duo" d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/><path d="M7.5 12.5h2.4l1.2-2.2 1.8 4.4 1.2-2.2h2.4"/>',
  setup: '<rect class="duo" x="4" y="3.5" width="16" height="17" rx="2.5"/><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M7.5 9l1.5 1.5L11.5 8M7.5 15l1.5 1.5 2.5-2.5M14 9.5h3M14 15.5h3"/>',
  settings: '<circle class="duo" cx="15" cy="7" r="2.2"/><circle class="duo" cx="9" cy="12" r="2.2"/><circle class="duo" cx="16" cy="17" r="2.2"/><path d="M4 7h8.8M17.2 7H20M4 12h2.8M11.2 12H20M4 17h9.8M18.2 17H20"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="12" r="2.2"/><circle cx="16" cy="17" r="2.2"/>',
};

function menuEmblemSvg(name) {
  return MENU_EMBLEMS[name] ? `<svg class="menu-emblem" viewBox="0 0 24 24" aria-hidden="true">${MENU_EMBLEMS[name]}</svg>` : "";
}

// TRIAL: tabs show an emblem in their color; an emoji you picked yourself for a tab still wins (Classic always uses line icons).
function menuIconHtml(settings, name, label) {
  const pickedOwnEmoji = Boolean(((settings.menu_labels || {})[name] || {}).icon);
  const useLineIcon = document.documentElement.dataset.style === "classic" || !pickedOwnEmoji;
  return (useLineIcon && (menuEmblemSvg(name) || classicIconSvg(name))) || escapeHtml(label.icon);
}

function menuLabelOf(settings, name) {
  const own = (settings.menu_labels || {})[name] || {};
  return { title: own.title || MENU_DEFAULT_LABELS[name].title, icon: own.icon || MENU_DEFAULT_LABELS[name].icon };
}

// Shown tabs go in #menu-tabs in your order; hidden ones wait in a box that is never shown, with a "bring back" chip each.
function applyMenu(settings) {
  const nav = document.getElementById("side-menu");
  let shownList = document.getElementById("menu-tabs");
  if (!shownList) {
    shownList = document.createElement("div");
    shownList.id = "menu-tabs";
    const stash = document.createElement("div");
    stash.id = "menu-stash";
    stash.hidden = true;
    const hiddenList = document.createElement("div");
    hiddenList.id = "menu-hidden";
    nav.prepend(shownList);
    nav.append(hiddenList, stash);
  }
  const hiddenTabs = settings.hidden_tabs || [];
  for (const name of menuOrderOf(settings)) {
    const button = document.getElementById("tab-" + name);
    const label = menuLabelOf(settings, name);
    button.dataset.title = label.title;
    button.innerHTML = `<span class="menu-icon">${menuIconHtml(settings, name, label)}</span>${escapeHtml(label.title)}${ALWAYS_SHOWN_TABS.includes(name) ? "" : `<span data-hide-tab="${name}" data-swipe-label="Hide" hidden></span>`}`;
    button.classList.add("menu-swipe");
    button.hidden = false;
    (hiddenTabs.includes(name) ? document.getElementById("menu-stash") : shownList).appendChild(button);
  }
  const settingsLabel = menuLabelOf(settings, "settings");
  document.getElementById("tab-settings").innerHTML = `<span class="menu-icon">${menuIconHtml(settings, "settings", settingsLabel)}</span>${escapeHtml(settingsLabel.title)}`;
  const hiddenNames = menuOrderOf(settings).filter((name) => hiddenTabs.includes(name));
  document.getElementById("menu-hidden").innerHTML = hiddenNames.length
    ? `<div class="menu-hidden-title">Hidden &middot; tap to bring back</div>${hiddenNames.map((name) => {
      const label = menuLabelOf(settings, name);
      return `<button class="menu-hidden-chip" data-menu-restore="${name}">${escapeHtml(label.icon)} ${escapeHtml(label.title)}</button>`;
    }).join("")}` : "";
  // The page title follows a renamed tab.
  const openPage = PAGE_NAMES.find((name) => !document.getElementById("page-" + name).hidden);
  if (openPage && openPage !== "home") document.getElementById("page-title").textContent = document.getElementById("tab-" + openPage).dataset.title;
}

function saveMenu(settings, message) {
  saveSettings(settings);
  applyMenu(settings);
  if (message) showToast(message);
}

function hideMenuTab(name) {
  const settings = loadSettings();
  if (ALWAYS_SHOWN_TABS.includes(name)) return;
  settings.hidden_tabs = [...new Set([...(settings.hidden_tabs || []), name])];
  saveMenu(settings, `${menuLabelOf(settings, name).title} is hidden. Bring it back from Hidden at the bottom of the menu.`);
  if (!document.getElementById("page-" + name).hidden) showPage("home");
}

// Hold a tab without moving: rename it, pick its emoji, or hide it.
function editMenuTab(name) {
  const settings = loadSettings();
  const label = menuLabelOf(settings, name);
  const canHide = !ALWAYS_SHOWN_TABS.includes(name);
  const fields = [
    { id: "title", label: `Name (empty = ${escapeHtml(MENU_DEFAULT_LABELS[name].title)})`, value: label.title },
    { id: "icon", label: "Emoji", value: label.icon, placeholder: MENU_DEFAULT_LABELS[name].icon },
  ];
  if (canHide) fields.push({ id: "shown", label: "In the menu", value: "yes", chips: [["yes", "Shown", "#4ade80"], ["no", "Hidden", "#94a3b8"]] });
  openSetupItemSheet({
    title: "Menu item", icon: escapeHtml(label.icon), fields,
    save: (values) => {
      settings.menu_labels = settings.menu_labels || {};
      const title = (values.title || "").trim().slice(0, 24);
      const icon = (values.icon || "").trim().slice(0, 8);
      settings.menu_labels[name] = { title: title && title !== MENU_DEFAULT_LABELS[name].title ? title : undefined, icon: icon && icon !== MENU_DEFAULT_LABELS[name].icon ? icon : undefined };
      if (!settings.menu_labels[name].title && !settings.menu_labels[name].icon) delete settings.menu_labels[name];
      if (canHide && values.shown === "no") settings.hidden_tabs = [...new Set([...(settings.hidden_tabs || []), name])];
    },
  }, () => {
    const saved = loadSettings();
    Object.assign(saved, { menu_labels: settings.menu_labels, hidden_tabs: settings.hidden_tabs });
    saveMenu(saved, "Menu saved.");
    if ((saved.hidden_tabs || []).includes(name) && !document.getElementById("page-" + name).hidden) showPage("home");
  });
}

// Hold and drag a tab to move it.
holdToDragList({
  itemSelector: "#menu-tabs > button",
  scrollerId: "side-menu",
  onHoldWithoutMove: (button) => editMenuTab(button.id.slice(4)),
  onDrop: (fromIndex, toIndex) => {
    // The tab buttons are moved, not re-drawn: clear the drag's slide-aside offsets, and keep the opening
    // animation from replaying while they are put back in order (it plays again the next time the menu opens).
    const nav = document.getElementById("side-menu");
    nav.classList.add("is-reordering");
    for (const button of document.querySelectorAll("#menu-tabs > button")) { button.style.transform = ""; button.classList.remove("is-lifted", "is-settling", "drag-sibling"); }
    const settings = loadSettings();
    const shownOrder = [...document.querySelectorAll("#menu-tabs > button")].map((button) => button.id.slice(4));
    shownOrder.splice(toIndex, 0, shownOrder.splice(fromIndex, 1)[0]);
    const hiddenOrder = menuOrderOf(settings).filter((name) => !shownOrder.includes(name));
    settings.menu_order = [...shownOrder, ...hiddenOrder];
    saveMenu(settings, fromIndex === toIndex ? "Menu order unchanged." : "Menu order saved.");
  },
});

document.addEventListener("click", (event) => {
  const hideControl = event.target.closest("[data-hide-tab]");
  if (hideControl) { event.stopPropagation(); hideMenuTab(hideControl.dataset.hideTab); return; }
  const restore = event.target.closest("[data-menu-restore]");
  if (!restore) return;
  const settings = loadSettings();
  const name = restore.dataset.menuRestore;
  settings.hidden_tabs = (settings.hidden_tabs || []).filter((hiddenName) => hiddenName !== name);
  saveMenu(settings, `${menuLabelOf(settings, name).title} is back in the menu.`);
}, true);

// Settings > Menu and pages > Menu: the same list as the side menu, with switches and drag handles.
function openMenuCustomizer() {
  const settings = loadSettings();
  const names = Object.fromEntries(menuTabNames().map((name) => [name, menuLabelOf(settings, name).title]));
  const looks = Object.fromEntries(menuTabNames().map((name) => [name, [escapeHtml(menuLabelOf(settings, name).icon), "var(--accent)"]]));
  openCustomizeSheet({
    pageName: "Menu", where: "the menu", itemWord: "tabs", blockNames: names, blockLooks: looks, lockedKeys: ALWAYS_SHOWN_TABS,
    layoutOf: (current) => ({ order: menuOrderOf(current), hidden: (current.hidden_tabs || []).filter((name) => names[name]) }),
    saveTo: (current, layout) => { current.menu_order = layout.order; current.hidden_tabs = layout.hidden.filter((name) => !ALWAYS_SHOWN_TABS.includes(name)); },
    applyLayout: (current) => applyMenu(current),
  });
}

// ---- Customize at the bottom of every other page: show, hide and reorder its blocks (settings.page_layouts).
// holder = the element whose [data-page-block] children are the blocks; page = where the Customize button goes.
const PAGE_BLOCKS = {
  cards: { holder: "page-cards", names: { credit: "Credit utilization", rewards: "Points and benefits", playbook: "Card playbook" },
    looks: { credit: ["&#128179;", "#5aa2ff"], rewards: ["&#11088;", "#fbbf24"], playbook: ["&#127919;", "#a78bfa"] } },
  bills: { holder: "page-bills", names: { subscriptions: "Subscriptions", expenses: "Expenses", cutsubs: "Cut subscriptions", bestcard: "Best card for each bill" },
    looks: { subscriptions: ["&#128257;", "#a78bfa"], expenses: ["&#127968;", "#5aa2ff"], cutsubs: ["&#9986;&#65039;", "#f87171"], bestcard: ["&#127919;", "#4ade80"] } },
  car: { holder: "car-summary", page: "page-car", names: { owed: "Still owed", stats: "Payments, interest, loan-free date", loans: "Loans list", timeline: "Payoff timeline", plan: "Get debt-free sooner", soon: "Coming up" },
    looks: { owed: ["&#127974;", "#5aa2ff"], stats: ["&#128202;", "#4ade80"], loans: ["&#128203;", "#a78bfa"], timeline: ["&#128197;", "#38bdf8"], plan: ["&#127937;", "#7fe3bb"], soon: ["&#9200;", "#fbbf24"] } },
  todo: { holder: "page-todo", names: { calendar: "Calendar", key: "Color key", list: "Tasks" }, looks: { calendar: ["&#128197;", "#5aa2ff"], key: ["&#127912;", "#fbbf24"], list: ["&#9989;", "#4ade80"] } },
  budget: { holder: "budget-blocks", page: "page-budget", names: { left: "Left to spend", budgets: "Budgets", plan: "Plan my budgets" },
    looks: { left: ["&#128176;", "#7fe3bb"], budgets: ["&#128203;", "#8b9cf7"], plan: ["&#10024;", "#a78bfa"] } },
  earnings: { holder: "earnings-blocks", page: "page-earnings", names: { earned: "Earned this month", next: "Next paycheck", paysplit: "Where your paycheck goes", history: "Earnings history", otworked: "Overtime worked", questions: "Questions", pto: "Time off" },
    looks: { earned: ["&#128176;", "#34d399"], next: ["&#128197;", "#5aa2ff"], paysplit: ["&#129534;", "#a78bfa"], history: ["&#128202;", "#7fe3bb"], otworked: ["&#9201;", "#4ade80"], questions: ["&#128172;", "#818cf8"], pto: ["&#127796;", "#38bdf8"] } },
  goals: { holder: "page-goals", names: { goals: "Savings goals", money: "Money coming and going", bydate: "Finish by a date", setamount: "Save a set amount", canbuy: "Can I buy it?", saveup: "Save up for it", wishlist: "Wishlist" },
    looks: { goals: ["&#127919;", "#4ade80"], money: ["&#128176;", "#fbbf24"], bydate: ["&#127937;", "#5aa2ff"], setamount: ["&#128184;", "#a78bfa"], canbuy: ["&#128161;", "#5aa2ff"], saveup: ["&#128055;", "#2dd4bf"], wishlist: ["&#127873;", "#f472b6"] } },
  hsa: { holder: "page-hsa", names: { balance: "Balance and numbers", projection: "Projected balance", money: "Money coming and going" },
    looks: { balance: ["&#129657;", "#ff6b6b"], projection: ["&#128200;", "#7fe3bb"], money: ["&#128176;", "#fbbf24"] } },
  retire: { holder: "page-retire", names: { now: "Balance and retirement amount", goal: "Your target", route: "How to get there", chart: "How it grows", plan: "Play with it", numbers: "Paycheck, year, growth", holdings: "What you own", tools: "Mix and Roth tools", details: "About you" },
    looks: { now: ["&#127749;", "#fb923c"], holdings: ["&#128202;", "#5aa2ff"], tools: ["&#127898;&#65039;", "#a78bfa"], chart: ["&#128200;", "#7fe3bb"], plan: ["&#127898;&#65039;", "#a78bfa"], numbers: ["&#128176;", "#4ade80"], goal: ["&#127937;", "#fbbf24"], route: ["&#129517;", "#4ade80"], details: ["&#128100;", "#5aa2ff"] } },
};

function pageLayoutOf(settings, pageKey) {
  const saved = (settings.page_layouts || {})[pageKey];
  const layout = blockLayoutOf(saved, PAGE_BLOCKS[pageKey].names);
  // A block added after you saved your order goes right after its default neighbor, not to the bottom.
  const savedOrder = ((saved || {}).order || []);
  if (!savedOrder.length) return layout;
  const defaultOrder = Object.keys(PAGE_BLOCKS[pageKey].names);
  for (const newKey of defaultOrder.filter((key) => !savedOrder.includes(key))) {
    layout.order = layout.order.filter((key) => key !== newKey);
    const neighbor = defaultOrder[defaultOrder.indexOf(newKey) - 1];
    layout.order.splice(neighbor ? layout.order.indexOf(neighbor) + 1 : 0, 0, newKey);
  }
  return layout;
}

// Puts the page's blocks in your order, hides the ones you switched off, and keeps the Customize button last.
// Only moves things that are out of place, so the page watcher below does not loop.
function applyPageLayout(pageKey, settings = loadSettings()) {
  if (!settings) return;
  const config = PAGE_BLOCKS[pageKey];
  const holder = document.getElementById(config.holder);
  const page = document.getElementById(config.page || config.holder);
  const layout = pageLayoutOf(settings, pageKey);
  const blocks = [...holder.querySelectorAll(":scope > [data-page-block]")];
  if (blocks.length) {
    for (const block of blocks) block.hidden = layout.hidden.includes(block.dataset.pageBlock);
    const wanted = [...blocks].sort((first, second) => layout.order.indexOf(first.dataset.pageBlock) - layout.order.indexOf(second.dataset.pageBlock));
    if (wanted.some((block, position) => block !== blocks[position])) {
      const anchor = blocks[blocks.length - 1].nextSibling;
      for (const block of wanted) holder.insertBefore(block, anchor);
    }
  }
  let button = page.querySelector(":scope > [data-customize-page]");
  if (!button) {
    button = document.createElement("button");
    button.className = "customize-home page-customize";
    button.dataset.customizePage = pageKey;
  }
  button.innerHTML = `&#9881;&#65039; Customize ${escapeHtml(document.getElementById("tab-" + pageKey).dataset.title)}`;
  if (page.lastElementChild !== button) page.appendChild(button);
}

function openPageCustomizer(pageKey) {
  const config = PAGE_BLOCKS[pageKey];
  const title = document.getElementById("tab-" + pageKey).dataset.title;
  openCustomizeSheet({
    pageName: title, blockNames: config.names, blockLooks: config.looks,
    layoutOf: (settings) => pageLayoutOf(settings, pageKey),
    saveTo: (settings, layout) => { settings.page_layouts = { ...(settings.page_layouts || {}), [pageKey]: { order: layout.order, hidden: layout.hidden } }; },
    applyLayout: (settings) => applyPageLayout(pageKey, settings),
  });
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-customize-page]");
  if (button) openPageCustomizer(button.dataset.customizePage);
});

// Re-apply whenever a page re-draws itself.
for (const pageKey of Object.keys(PAGE_BLOCKS)) {
  const config = PAGE_BLOCKS[pageKey];
  const watched = [...new Set([config.holder, config.page || config.holder])].map((id) => document.getElementById(id));
  const observer = new MutationObserver(() => applyPageLayout(pageKey));
  for (const element of watched) observer.observe(element, { childList: true });
}

// Settings > Menu and pages: pick the menu or a page to customize. Home, Spending and Planner use their own sheets.
async function openMenuAndPages() {
  const settings = loadSettings();
  const pages = [["menu", "Menu", "Move, rename, hide tabs"], ["home", "Home", ""], ["spending", "Spending", ""], ...Object.keys(PAGE_BLOCKS).map((key) => [key, "", ""])]
    .map(([key, title, detail]) => ({ key, title: key === "menu" ? title : menuLabelOf(settings, key).title, detail: detail || ((settings.hidden_tabs || []).includes(key) ? "Hidden from the menu" : "Blocks: show, hide, order") }));
  const key = await askChoice("Customize", pages.map((page) => ({ title: page.title, detail: page.detail, value: page.key, wide: true })), "category-picker");
  if (!key) return;
  if (key === "menu") openMenuCustomizer();
  else if (key === "home") openCustomizeHome();
  else if (key === "spending") openCustomizeSheet({ pageName: "Spending", layoutKey: "spending_layout", blockNames: SPENDING_BLOCK_NAMES, blockLooks: SPENDING_BLOCK_LOOKS, applyLayout: showSpendingPage });
  else openPageCustomizer(key);
}
