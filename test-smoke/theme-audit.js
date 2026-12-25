// Opens every page and every sheet it can reach with made-up data, then dresses each one in every built-in theme (dark and light,
// playful and classic). Fails on: a page or console error, text below WCAG AA contrast, an icon spot left empty, or a color that does
// not follow the theme. Also saves one picture per theme per screen to look at.
// Run: node test-smoke/theme-audit.js                       (needs the "playwright" package and Chrome, like smoke.js)
//   THEME_SHOTS=folder   where the pictures go (default /tmp/theme-shots); THEME_SHOTS=none skips them and is much faster
//   THEMES=ocean,mono    only these themes                   SCREENS=bills  only screens whose name has this in it
//   VIEW=360x640         another phone size                  VERBOSE=1      list every finding, not one per kind
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright");
const { sampleStoredEntries, day } = require("../test-public/backup-sample.js");
const { BUILT_IN_THEMES } = require("../src/theme-tokens.js");

const repoFolder = path.join(__dirname, "..");
const TODAY = "2026-06-15";
const SHOTS = process.env.THEME_SHOTS || "/tmp/theme-shots";
const [VIEW_WIDTH, VIEW_HEIGHT] = (process.env.VIEW || "390x844").split("x").map(Number);
const TALL = 2600; // tall enough that nothing is scrolled away while colors are measured
const CONTENT_TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const themesWanted = (process.env.THEMES || Object.keys(BUILT_IN_THEMES).join(",")).split(",").filter((name) => BUILT_IN_THEMES[name]);
// Playful looks first: going back from line icons to emojis has its own check at the end.
const LOOKS = ["playful", "classic"].flatMap((style) => themesWanted.flatMap((name) => ["dark", "light"].map((mode) => ({ name, mode, style }))));
// The editor's furthest corners: everything big and roomy, everything small and tight, on a theme with a glow.
if (!process.env.THEMES || process.env.THEMES.includes("custom")) {
  const custom = (label, mode, look) => LOOKS.push({ label, name: "ocean", mode, style: look.icons === "line" ? "classic" : "playful", changes: { look } });
  custom("custom-big", "dark", { corners: "round", density: "roomy", text_size: "large", font: "serif", button_shape: "pill", button_style: "outlined", boxes: "outlined", glow: "strong", shadow: "strong" });
  custom("custom-small", "light", { corners: "square", density: "compact", text_size: "small", font: "mono", button_shape: "square", button_style: "tinted", boxes: "flat", glow: "none", icons: "line", motion: "calm" });
}
const lookName = (look) => `${look.label || look.name}-${look.mode}-${look.style}`;

function auditEntries() {
  const entries = sampleStoredEntries(TODAY), settings = JSON.parse(entries.finance_os_settings);
  delete settings.theme; delete settings.menu_labels; delete settings.menu_order;
  settings.hidden_tabs = []; settings.home_layout = { order: [], hidden: [] };
  settings.minimum_checking_floor = 500;
  settings.monthly_bills_paid_from_checking[1].amount = 60;
  for (const card of Object.values(settings.credit_cards)) card.balances_by_statement = [{ statement_close_date: day(TODAY, -10), payment_due_date: day(TODAY, 12), amount: 250 }];
  settings.loans.push({ name: "Sample House", amount: 250000, annual_rate_percent: 6, payment: 1500, first_payment_date: "2024-02-01" });
  settings.savings_goals[0].name = "Vacation";
  settings.net_worth_history = [120, 90, 60, 30, 1].map((daysAgo, position) => ({ date: day(TODAY, -daysAgo), net_worth: 18000 + position * 900 }));
  const holding = (name, ticker, value, kind) => ({ name, ticker, value, quantity: 10, price: value / 10, cost_basis: value * 0.9, type: kind, account: "Sample 401k", login: "Sample Retirement" });
  entries.finance_os_holdings = JSON.stringify({ as_of: TODAY, holdings: [holding("Sample Index Fund", "SMPL", 30000, "mutual fund"), holding("Sample Bond Fund", "BNDS", 8000, "fixed income"), holding("Sample Stock", "STCK", 7000, "equity")], problems: [], relay_is_old: false });
  for (const key of ["finance_os_pin", "finance_link_started", "finance_history_loading_ms", "finance_settings_damaged_copy", "finance_update_tried", "finance_before_auto_setup", "finance_os_before_refresh"]) delete entries[key];
  entries.finance_review_hidden_month = "none";
  entries.finance_os_settings = JSON.stringify(settings);
  return entries;
}

function serveRepo() {
  const server = http.createServer((request, response) => {
    const pathName = new URL(request.url, "http://localhost").pathname, filePath = path.join(repoFolder, pathName === "/" ? "index.html" : pathName);
    if (!filePath.startsWith(repoFolder) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { "content-type": CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream" });
    response.end(fs.readFileSync(filePath));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// ---- Runs inside the page ----
function installAuditTools() {
  const parts = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const known = new Map();
  // Any CSS color (color-mix included) as [red, green, blue, alpha 0-1].
  const colorOf = (text) => {
    if (known.has(text)) return known.get(text);
    let color;
    const mixed = text.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/), plain = text.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/);
    if (mixed) color = [mixed[1] * 255, mixed[2] * 255, mixed[3] * 255, mixed[4] === undefined ? 1 : Number(mixed[4])];
    else if (plain) color = [Number(plain[1]), Number(plain[2]), Number(plain[3]), plain[4] === undefined ? 1 : Number(plain[4])];
    else { parts.clearRect(0, 0, 1, 1); parts.fillStyle = text; parts.fillRect(0, 0, 1, 1); const data = parts.getImageData(0, 0, 1, 1).data; color = [data[0], data[1], data[2], data[3] / 255]; }
    known.set(text, color);
    return color;
  };
  const over = (front, back, alpha = front[3]) => [0, 1, 2].map((part) => front[part] * alpha + back[part] * (1 - alpha)).concat(1);
  const luminance = (color) => { const [r, g, b] = color.map((part) => (part /= 255) <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (first, second) => { const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b); return (high + 0.05) / (low + 0.05); };
  const gradientColors = (image) => image.startsWith("url(") ? [] : (image.match(/color\([^()]*\)|rgba?\([^()]*\)/g) || []).map(colorOf);
  const nameOf = (element) => { const names = (one) => `${one.tagName.toLowerCase()}${one.id ? "#" + one.id : ""}${typeof one.className === "string" && one.className.trim() ? "." + one.className.trim().split(/\s+/).slice(0, 3).join(".") : ""}`; return (element.parentElement ? names(element.parentElement) + " > " : "") + names(element); };
  const isShown = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const topSheet = () => [...document.querySelectorAll(".date-cover:not(.leaving-sheet), #lock-screen:not([hidden]), #first-run")].filter(isShown).pop() || null;
  const scope = () => topSheet() || document.body;

  window.auditScreen = (isLineIcons) => {
    const findings = [], root = scope();
    const forced = document.createElement("style");
    forced.textContent = "* { pointer-events: auto !important; }"; // so elementsFromPoint sees every layer
    document.head.appendChild(forced);
    const page = colorOf(getComputedStyle(document.body).backgroundColor);
    const wash = getComputedStyle(document.documentElement, "::before").backgroundImage;
    const washColors = wash === "none" ? [page] : [page, ...gradientColors(wash).map((color) => over(color, page))];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.nodeValue.trim() || /^(?:\p{Extended_Pictographic}|\uFE0F|\s)+$/u.test(node.nodeValue)) continue;
      const element = node.parentElement;
      if (!element || element.closest("script, style, option, :disabled, .is-off") || !isShown(element)) continue;
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
      const style = getComputedStyle(element), size = parseFloat(style.fontSize);
      if (size < 2) continue;
      const stack = document.elementsFromPoint(Math.min(innerWidth - 2, Math.max(1, box.left + Math.min(box.width / 2, 12))), box.top + box.height / 2);
      let layers = stack.indexOf(element) >= 0 ? stack.slice(stack.indexOf(element)) : [];
      if (!layers.length) for (let one = element; one; one = one.parentElement) layers.push(one);
      if (layers.some((layer) => layer.tagName === "IMG")) continue;
      let backs = washColors, opacity = 1;
      for (let one = element; one && one !== document.documentElement; one = one.parentElement) opacity *= Number(getComputedStyle(one).opacity);
      for (const layer of layers.slice().reverse()) {
        if (layer === document.documentElement || layer === document.body) continue;
        const layerStyle = getComputedStyle(layer), flat = colorOf(layerStyle.backgroundColor), alpha = Number(layerStyle.opacity);
        if (flat[3]) backs = backs.map((back) => over(flat, back, flat[3] * alpha));
        if (layerStyle.backgroundImage !== "none" && !/repeating|conic/.test(layerStyle.backgroundImage)) {
          const stops = gradientColors(layerStyle.backgroundImage);
          if (stops.length) backs = backs.flatMap((back) => stops.map((stop) => over(stop, back, stop[3] * alpha))).slice(0, 12);
        }
      }
      const front = colorOf(style.webkitTextFillColor || style.color);
      const ratio = Math.min(...backs.map((back) => contrast(over(front, back, front[3] * opacity), back)));
      const isLarge = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (isLarge ? 3 : 4.5) - 0.05) findings.push({ kind: ratio < 1.15 ? "INVISIBLE" : "contrast", where: nameOf(element), text: node.nodeValue.trim().slice(0, 40), detail: ratio.toFixed(2) + (element.closest("[class*='done'], [class*='past'], .goal-reached") ? " (done)" : "") });
    }
    if (isLineIcons) for (const holder of root.querySelectorAll("[class*='icon'], [class*='badge'], [class*='emoji'], [class*='glyph']")) {
      if (!isShown(holder) || holder.closest("svg") || holder.children.length || holder.textContent.trim()) continue;
      const style = getComputedStyle(holder), box = holder.getBoundingClientRect();
      if (box.width > 14 && box.height > 14 && style.backgroundImage === "none" && ["none", "normal", "\"\""].includes(getComputedStyle(holder, "::before").content)) findings.push({ kind: "empty icon", where: nameOf(holder), text: "", detail: "" });
    }
    // Wider than the phone: something no longer fits.
    if (document.documentElement.scrollWidth > innerWidth + 1) findings.push({ kind: "too wide", where: "page", text: "", detail: String(document.documentElement.scrollWidth) });
    forced.remove();
    return findings;
  };

  // Every color on screen, then every color again with all tokens replaced by odd ones. What did not move is written into the code.
  const COLOR_PROPERTIES = ["color", "backgroundColor", "backgroundImage", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "boxShadow", "fill", "stroke"];
  window.auditFixedColors = () => {
    const root = document.documentElement, elements = [...scope().querySelectorAll("*")].filter((element) => isShown(element) && !element.closest("img, script, style, defs, mask, .theme-swatch, .theme-preview, .theme-dot, .theme-code")); // the theme picker shows other themes on purpose
    const look = () => elements.flatMap((element) => ["", "::before", "::after"].map((pseudo) => { const style = getComputedStyle(element, pseudo || null); return pseudo && ["none", "normal"].includes(style.content) ? null : COLOR_PROPERTIES.map((property) => (/^(fill|stroke)$/.test(property) && !element.matches("svg *")) || (/^border/.test(property)) && !parseFloat(style[property.replace("Color", "Width")]) ? "" : style[property]); }));
    const before = look(), saved = root.getAttribute("style");
    [...root.style].filter((name) => name.startsWith("--")).forEach((name, position) => {
      const value = root.style.getPropertyValue(name).trim();
      if (/^(#|rgb\()/.test(value)) root.style.setProperty(name, `rgb(${(position * 37) % 200 + 20}, ${(position * 61) % 190 + 31}, ${(position * 89) % 180 + 43})`);
      else if (/^\d+ \d+ \d+/.test(value)) root.style.setProperty(name, value.replace(/^\d+ \d+ \d+/, "91 17 133"));
    });
    const after = look(), findings = [];
    root.setAttribute("style", saved);
    before.forEach((colors, position) => { if (colors) colors.forEach((color, which) => {
      const isColor = /rgb|color\(/.test(color.replace(/rgba\(\d+, \d+, \d+, 0\)|color\(srgb [\d.]+ [\d.]+ [\d.]+ \/ 0\)/g, "")); // see-through ones do not count
      if (isColor && color === after[position][which]) findings.push({ kind: "not from the theme", where: nameOf(elements[Math.floor(position / 3)]) + ["", "::before", "::after"][position % 3], text: COLOR_PROPERTIES[which], detail: color.slice(0, 60) });
    }); });
    return findings;
  };
  window.auditWear = (look) => { const settings = loadSettings() || {}; settings.theme = look; applyTheme(settings); };
  window.auditTopSheet = topSheet;
  // The screen at rest: every opening animation at its end.
  window.auditSettle = () => { for (const animation of document.getAnimations()) try { animation.finish(); } catch (error) { /* it never ends, like the spinner */ } };
}

async function main() {
  const server = await serveRepo(), address = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const problems = new Map(); // one line per kind of problem -> { count, looks, sample }
  let screensSeen = 0, looksChecked = 0, step = "opening";
  const report = (finding, screen, look) => {
    const key = process.env.VERBOSE ? `${finding.kind}|${finding.where}|${screen}|${look}` : `${finding.kind}|${finding.where}|${finding.kind === "not from the theme" ? finding.text : ""}`;
    const known = problems.get(key) || problems.set(key, { ...finding, count: 0, looks: new Set(), screen }).get(key);
    known.count += 1; known.looks.add(look);
    if (Number.parseFloat(finding.detail) < Number.parseFloat(known.detail)) Object.assign(known, { detail: finding.detail, text: finding.text });
  };
  if (SHOTS !== "none") fs.mkdirSync(SHOTS, { recursive: true });

  const openPhone = async (entries) => {
    const context = await browser.newContext({ viewport: { width: VIEW_WIDTH, height: TALL }, hasTouch: true, reducedMotion: "reduce", timezoneId: "America/New_York" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (error) => report({ kind: "page error", where: String(error.stack || error).slice(0, 300), text: "", detail: "" }, step, "any"));
    page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) report({ kind: "console error", where: message.text().slice(0, 300), text: "", detail: "" }, step, "any"); });
    page.on("dialog", (dialog) => dialog.dismiss());
    await page.clock.setFixedTime(new Date(TODAY + "T16:00:00Z"));
    context.on("page", (opened) => { if (opened !== page) opened.close().catch(() => {}); }); // a bank link opens a new tab
    await context.route("**/*", (route) => /^(data|blob):/.test(route.request().url()) || route.request().url().startsWith(address) ? route.continue() : route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: "{}" }));
    await page.addInitScript((stored) => { if (!sessionStorage.getItem("filled")) { sessionStorage.setItem("filled", "1"); for (const [key, text] of Object.entries(stored)) localStorage.setItem(key, text); } }, entries);
    await page.addInitScript(installAuditTools); // stays after a button that reloads the app
    await page.goto(address + "/index.html", { waitUntil: "load" });
    return page;
  };

  const auditThisScreen = async (page, screen) => {
    step = screen;
    if (process.env.SCREENS && !screen.includes(process.env.SCREENS)) return;
    screensSeen += 1;
    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); auditSettle(); });
    await page.waitForTimeout(30);
    for (const finding of await page.evaluate(() => auditFixedColors())) report(finding, screen, "midnight-dark-playful");
    for (const look of LOOKS) {
      const findings = await page.evaluate((wanted) => { auditWear(wanted); return auditScreen(document.documentElement.dataset.icons === "line"); }, look);
      looksChecked += 1;
      for (const finding of findings) report(finding, screen, lookName(look));
      if (SHOTS !== "none") {
        await page.setViewportSize({ width: VIEW_WIDTH, height: VIEW_HEIGHT });
        await page.screenshot({ path: path.join(SHOTS, `${lookName(look)}__${screen.replace(/[^a-z0-9]+/gi, "-").slice(0, 70)}.jpg`), type: "jpeg", quality: 70 });
        await page.setViewportSize({ width: VIEW_WIDTH, height: TALL });
      }
    }
    await page.evaluate(() => auditWear({})); // back to the default, emojis included
  };

  // ---- A phone full of data: every page, then everything on it that opens a sheet, then what those sheets open.
  const page = await openPhone(auditEntries());
  // A tapped button may reload the app a moment later, so wait for the app and try again when it does.
  const startOver = async (pageName) => {
    for (let attempt = 1; ; attempt += 1) try { await page.waitForFunction(() => document.readyState === "complete"); return await drawAfresh(pageName); } catch (error) { if (attempt === 4) throw error; await page.waitForTimeout(400); }
  };
  const drawAfresh = (place) => page.evaluate(([[name, part], stored]) => { // "cards", or "settings:look" for a page behind a button
    document.querySelectorAll(".date-cover").forEach((sheet) => sheet.remove());
    localStorage.clear(); for (const [key, text] of Object.entries(stored)) localStorage.setItem(key, text);
    const wizardExit = document.querySelector("#page-setup [data-wizard-exit]"); // the guided set-up stays open otherwise
    if (wizardExit) wizardExit.click();
    showEverything(); showPage(name); scrollTo(0, 0);
    if (part) (name === "settings" ? showSettingsPart : showSetupPart)(part);
    document.querySelectorAll(`#page-${name} details`).forEach((fold) => { fold.open = true; });
  }, [place.split(":"), auditEntries()]);
  const TAPPABLE = "button, summary, [role='button'], [data-setup-open], [data-open-tool], [data-charge-id], [data-bill-source], [data-item-hold], [data-setup-hold], [data-yd-tile], [data-why-tap]";
  // Taps the nth thing inside `rootSelector`; says what sheet it opened, or null. `hold` presses instead of tapping.
  const press = async (rootSelector, position, hold) => {
    await page.evaluate(async ([selector, tappable, index, isHold]) => {
      const root = selector ? document.querySelector(selector) : auditTopSheet();
      const target = root && [...root.querySelectorAll(tappable)].filter((element) => element.checkVisibility())[index];
      if (!target) return;
      if (!isHold) { target.click(); return; }
      const box = target.getBoundingClientRect(), touch = new Touch({ identifier: 1, target, clientX: box.left + 20, clientY: box.top + 10 });
      target.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], targetTouches: [touch], changedTouches: [touch] }));
      await new Promise((done) => setTimeout(done, LONG_PRESS_MS + 60));
      target.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true, changedTouches: [touch] }));
    }, [rootSelector, TAPPABLE, position, hold]).catch(() => {});
    await page.waitForTimeout(25);
    await page.waitForLoadState("load");
    // A button that reloads the app can do so right now: then it opened no sheet.
    const readSheet = () => page.evaluate(() => { auditSettle(); const sheet = auditTopSheet(); return sheet && { depth: document.querySelectorAll(".date-cover").length, name: `${sheet.className.replace(/date-cover|category-picker/g, "").trim()} ${(sheet.querySelector(".date-question, .sheet-title, h2, b") || sheet).textContent.replace(/[^a-z ]/gi, "").trim().replace(/\s+/g, " ").slice(0, 34)}` }; });
    return readSheet().catch(async () => { await page.waitForLoadState("load"); return readSheet(); });
  };
  const tappables = (rootSelector) => page.evaluate(([selector, tappable]) => {
    const root = selector ? document.querySelector(selector) : auditTopSheet(), seen = {};
    return [...root.querySelectorAll(tappable)].map((element) => element).filter((element) => element.checkVisibility()).map((element, position) => {
      const holdKind = ["itemHold", "setupHold", "billSource", "chargeId"].find((name) => element.dataset[name] !== undefined);
      const kind = `${element.tagName}.${String(element.className).replace(/\s*(is-\w+|\d+)/g, "")}|${Object.keys(element.dataset).join()}|${holdKind && holdKind !== "chargeId" ? String(element.dataset[holdKind]).split(":")[0] : ""}|${element.dataset.setupOpen || element.dataset.openTool || ""}`;
      seen[kind] = (seen[kind] || 0) + 1;
      return { position, isHeld: Boolean(holdKind), isRepeat: seen[kind] > (element.id || element.classList.contains("question-bubble") ? 99 : 3), skip: element.id === "menu-button", isQuestion: element.classList.contains("question-bubble") };
    }).filter((one) => !one.isRepeat && !one.skip).sort((a, b) => b.isQuestion - a.isQuestion); // questions first: other taps can fold them away
  }, [rootSelector, TAPPABLE]);
  const sheetsSeen = new Set();
  const isNewSheet = (sheet) => sheet && !sheetsSeen.has(sheet.name) && sheetsSeen.add(sheet.name);

  const pageNames = await page.evaluate(() => [...PAGE_NAMES, ...Object.keys(SETTINGS_PARTS).map((part) => "settings:" + part), ...Object.keys(SETUP_PARTS).map((part) => "setup:" + part)]);
  for (const pageName of pageNames) {
    await startOver(pageName);
    await auditThisScreen(page, `page ${pageName}`);
  }
  await startOver("home");
  await page.evaluate(() => document.getElementById("menu-button").click());
  await page.waitForTimeout(400);
  await auditThisScreen(page, "menu");
  await page.evaluate(() => { document.getElementById("menu-overlay").click(); showToast("Saved. This is a sample message."); });
  await page.waitForTimeout(60);
  await auditThisScreen(page, "toast");
  for (const pageName of ["top-bar", ...pageNames]) {
    const rootSelector = pageName === "top-bar" ? "#top-bar" : `#page-${pageName.split(":")[0]}`, shownPage = pageName === "top-bar" ? "home" : pageName;
    await startOver(shownPage);
    for (const { position, isHeld } of await tappables(rootSelector)) for (const hold of isHeld ? [false, true] : [false]) {
      await startOver(shownPage);
      const sheet = await press(rootSelector, position, hold);
      if (!isNewSheet(sheet)) continue;
      await auditThisScreen(page, `${pageName} sheet ${sheet.name}`);
      const inside = (await tappables(null)).slice(0, 40);
      for (const deeper of inside) {
        await startOver(shownPage);
        if (!await press(rootSelector, position, hold)) break;
        const second = await press(null, deeper.position, false);
        if (isNewSheet(second)) await auditThisScreen(page, `${pageName} sheet ${sheet.name} then ${second.name}`);
      }
    }
  }
  await startOver("setup");
  await page.evaluate(() => document.querySelector('#page-setup [data-setup-open="guided"]').click());
  for (let wizardStep = 1; wizardStep <= 12; wizardStep += 1) {
    if (!await page.evaluate(() => Boolean(document.querySelector("#page-setup [data-wizard-exit]")))) break;
    await auditThisScreen(page, `guided set-up ${wizardStep}`);
    await page.evaluate(() => { const next = document.querySelector("#page-setup [data-wizard-next]"); if (next) next.click(); else document.querySelector("#page-setup [data-wizard-exit]").click(); });
    await page.waitForTimeout(60);
  }
  // Emojis come back exactly as they were after a visit to line icons.
  step = "emojis back";
  await startOver("home");
  const roundTrip = await page.evaluate(() => { const text = () => document.body.innerText; const before = text(); auditWear({ style: "classic" }); const during = text(); auditWear({}); return { isBack: before === text(), changed: before !== during }; });
  if (!roundTrip.isBack || !roundTrip.changed) report({ kind: "emojis", where: "Home text is not the same after Classic and back", text: "", detail: "" }, "home", "any");
  await page.context().close();

  // ---- A brand-new phone: the welcome page, the first set-up, the guided set-up and the lock screen.
  const newPhone = await openPhone({});
  await auditThisScreen(newPhone, "welcome");
  await newPhone.evaluate((stored) => { localStorage.setItem("finance_os_settings", stored); }, auditEntries().finance_os_settings);
  for (const firstStep of ["homescreen", "looking", "missing", "key", "address", "link", "reading", "done"]) {
    const isOpen = await newPhone.evaluate((name) => { try { showFirstRun(name, { missing: name === "missing" ? ["PLAID_CLIENT_ID"] : [], doneLines: 2 }); return true; } catch (error) { return String(error); } }, firstStep);
    if (isOpen === true) await auditThisScreen(newPhone, `first run ${firstStep}`); else report({ kind: "could not open", where: `first run ${firstStep}`, text: "", detail: String(isOpen) }, "first run", "any");
  }
  await newPhone.evaluate(() => { document.querySelectorAll("#first-run, .date-cover").forEach((one) => one.remove()); document.getElementById("lock-screen").hidden = false; });
  await auditThisScreen(newPhone, "lock screen");

  await browser.close(); server.close();
  const lines = [...problems.values()].sort((a, b) => a.kind.localeCompare(b.kind) || b.looks.size - a.looks.size);
  for (const one of lines) console.error(`FAIL ${one.kind}: ${one.where} ${one.text ? `"${one.text}" ` : ""}${one.detail} [${one.screen}; ${one.looks.size} looks: ${[...one.looks].slice(0, 3).join(", ")}]`);
  console.log(`${screensSeen} screens in ${LOOKS.length} looks (${looksChecked} checks), ${lines.length} kinds of problem.${SHOTS === "none" ? "" : ` Pictures: ${SHOTS}`}`);
  if (lines.length) process.exit(1);
}

main().catch((error) => { console.error(error); process.exit(1); });
