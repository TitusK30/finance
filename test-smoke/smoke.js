// Opens the real app in headless Chrome with made-up data, taps through every page and runs two bank refreshes
// against a pretend relay. Any page error, console error or failed refresh fails the run.
// Run: node test-smoke/smoke.js   (needs the "playwright" package and Chrome; CHROME_PATH overrides where Chrome is)
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright");
const { runBackupRoundTrip } = require("./backup-round-trip.js");
const { runHsaTab } = require("./hsa-tab.js");
const { runCheckingExplained } = require("./checking-explained.js");
const { runCheckingListed } = require("./checking-listed.js");
const { runWhatsCounted } = require("./whats-counted.js");
const { walkSettings } = require("./settings-walk.js");
const { walkThemes } = require("./theme-walk.js");

const repoFolder = path.join(__dirname, "..");
const RELAY_ADDRESS = "https://relay.example.test";
const TODAYS_TO_TRY = ["2026-06-15", "2026-08-31"]; // a plain day, and the last day of a long month
const SAMPLE_PUSH_KEY = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"; // the example public key in RFC 8291
const pushRequests = []; // what the app sent to the pretend relay's /push/ routes
const CONTENT_TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json" };

const shiftDate = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);

function serveRepo() {
  const server = http.createServer((request, response) => {
    const pathName = new URL(request.url, "http://localhost").pathname;
    const filePath = path.join(repoFolder, pathName === "/" ? "index.html" : pathName);
    if (!filePath.startsWith(repoFolder) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { "content-type": CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream" });
    response.end(fs.readFileSync(filePath));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function sampleSettings(today) {
  const settings = JSON.parse(fs.readFileSync(path.join(repoFolder, "finance_settings.example.json"), "utf8"));
  settings.starting_balances = { as_of_date: today, checking_balance: 3000, savings_balance: 5000 };
  settings.account_masks = { checking: "1111", savings: "2222" };
  settings.card_masks = { example_card_a: "3333", example_card_b: "4444" };
  for (const card of Object.values(settings.credit_cards)) Object.assign(card, { current_balance: 0, balances_by_statement: [] });
  // A phone from before the Calendar tab and tasks were removed still has them in its menu, hidden tabs and saved tasks.
  settings.menu_order = ["home", "todo", "spending"];
  settings.hidden_tabs = ["todo"];
  settings.todo_items = [{ name: "Old task", due_date: today, done: false }];
  return settings;
}

// What the relay's /refresh answers: balances and card statements.
function sampleRefresh(today) {
  const card = (mask, name, current, statementBalance) => ({
    account_id: "card-" + mask, mask, name, type: "credit", subtype: "credit card", login: "Sample Bank", current, available: 4000, limit: 5000,
    statement_balance: statementBalance, statement_issue_date: shiftDate(today, -12), next_due_date: shiftDate(today, 9), last_payment_date: shiftDate(today, -20), last_payment_amount: 80,
  });
  return {
    accounts: [
      { account_id: "checking-1", mask: "1111", name: "Sample Checking", type: "depository", subtype: "checking", login: "Sample Bank", current: 2950, available: 2900 },
      { account_id: "savings-1", mask: "2222", name: "Sample Savings", type: "depository", subtype: "savings", login: "Sample Bank", current: 5100, available: 5100 },
      card("3333", "Example Card A", 420, 250), card("4444", "Example Card B", 130, 0),
    ],
    holdings: [], problems: [],
  };
}

// What the relay's /transactions answers: five months of pay, a repeating subscription nobody typed in, card payments and everyday charges.
function sampleTransactions(today) {
  const added = [];
  const add = (account_id, daysAgo, amount, name, category, more = {}) => added.push({
    transaction_id: `sample-${added.length + 1}`, account_id, date: shiftDate(today, -daysAgo), amount, name, merchant_name: name, category, category_detail: "", pending: false, logo_url: null, ...more });
  for (let daysAgo = 3; daysAgo < 150; daysAgo += 7) add("checking-1", daysAgo, -1800, "ACME PAYROLL", "INCOME");
  for (let month = 0; month < 5; month += 1) {
    add("card-3333", 5 + month * 30, 17.99, "Sample Video Club", "ENTERTAINMENT");
    add("checking-1", 8 + month * 30, 1200, "Sample Apartments", "RENT_AND_UTILITIES");
    add("card-3333", 20 + month * 30, -80, "Payment Thank You", "LOAN_PAYMENTS", { category_detail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
    add("checking-1", 19 + month * 30, 80, "Sample Card Autopay", "LOAN_PAYMENTS", { category_detail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
    add("card-4444", 2 + month * 11, 35 + month, "Corner Market", "FOOD_AND_DRINK");
  }
  // Paid on the card, not on checking yet: exercises the "already left checking" logic.
  add("card-4444", 1, -60, "Payment Thank You", "LOAN_PAYMENTS", { category_detail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" });
  add("card-3333", 0, 12.5, "Sample Cafe", "FOOD_AND_DRINK", { pending: true });
  const accounts = sampleRefresh(today).accounts.map(({ account_id, mask, name, type, subtype }) => ({ account_id, mask, name, type, subtype }));
  return { items: [{ item_id: "sample-item", login: "Sample Bank", next_cursor: "cursor-1", accounts, added, modified: [], removed: [] }], problems: [] };
}

async function answerAsRelay(route, today) {
  const request = route.request();
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "x-relay-version": "2" };
  const relayPath = new URL(request.url()).pathname;
  const answers = { "/refresh": sampleRefresh(today), "/transactions": sampleTransactions(today),
    "/push/key": { public_key: SAMPLE_PUSH_KEY }, "/push/save": { ok: true, public_key: SAMPLE_PUSH_KEY, timer_last_ran_ms: null }, "/push/remove": { ok: true }, "/push/test": { sent: true, status: 201, reason: "" } };
  if (request.method() === "POST" && relayPath.startsWith("/push/")) pushRequests.push({ relayPath, body: request.postDataJSON() });
  await route.fulfill({ status: request.method() === "OPTIONS" ? 204 : 200, headers, contentType: "application/json", body: request.method() === "OPTIONS" ? "" : JSON.stringify(answers[relayPath] || {}) });
}

async function openApp(browser, appAddress, today, report, reducedMotion = "reduce") {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion, timezoneId: "America/New_York" });
  const page = await context.newPage();
  page.on("pageerror", (error) => report("page error: " + (error.stack || error)));
  page.on("console", (message) => { if (message.type() === "error") report("console error: " + message.text()); });
  await page.clock.setFixedTime(new Date(today + "T16:00:00Z"));
  await page.route("**/*", (route) => {
    const address = route.request().url();
    if (address.startsWith(RELAY_ADDRESS)) return answerAsRelay(route, today);
    if (address.startsWith(appAddress) || address.startsWith("data:") || address.startsWith("blob:")) return route.continue();
    return route.abort(); // the app must not need any other site; an attempt shows up as a console error
  });
  await page.addInitScript((storedEntries) => {
    for (const [key, value] of Object.entries(storedEntries)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, { finance_os_settings: JSON.stringify(sampleSettings(today)) });

  await page.goto(appAddress + "/index.html", { waitUntil: "load" });
  return { context, page };
}

async function runOneDay(browser, appAddress, today) {
  const problems = [];
  let step = "opening the app";
  const report = (text) => problems.push(`[${today}, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const { context, page } = await openApp(browser, appAddress, today, report);

  const openEveryPage = async (when) => {
    const pageNames = await page.evaluate(() => PAGE_NAMES);
    for (const pageName of pageNames) {
      step = `${when}: ${pageName} page`;
      if (pageName === "setup") await page.evaluate(() => document.getElementById("open-setup-button").click()); // Set up opens from Settings
      else {
        if (await page.locator("#back-button").isVisible()) await page.click("#back-button"); // Set up goes back to Settings, which has the menu
        await page.click("#menu-button");
        await page.locator("#tab-" + pageName).scrollIntoViewIfNeeded();
        await page.click("#tab-" + pageName);
      }
      await page.waitForTimeout(80);
      expect(await page.locator("#page-" + pageName).isVisible(), "the page did not open");
      expect((await page.locator("#page-" + pageName).innerText()).trim().length > 20, "the page is empty");
    }
    step = `${when}: Home blocks`;
    const blockIds = ["month-outlook", "transfer-advice", "balance-tiles", "card-list", "calendar-list"];
    if (when !== "typed data") blockIds.push("home-changes"); // rightly empty until the bank has sent something
    for (const blockId of blockIds) {
      expect(await page.evaluate((id) => document.getElementById(id).innerHTML.trim().length > 0, blockId), `#${blockId} is empty`);
    }
  };

  // The refresh catches its own errors and only writes them on screen, so read what it said.
  const refreshNow = async () => {
    const said = await page.evaluate(async () => { await refreshFromBank(); return document.getElementById("refresh-note").textContent; });
    expect(/^Updated at /.test(said) && !/Problems|Skipped/.test(said), "refresh said: " + said);
  };
  const connectRelay = (alreadySetUp) => page.evaluate(([address, isSetUp]) => {
    localStorage.setItem("finance_relay_address", address);
    localStorage.setItem("finance_relay_key", "sample-key");
    if (isSetUp) localStorage.setItem("finance_auto_setup_ms", "1"); else localStorage.removeItem("finance_auto_setup_ms");
    localStorage.removeItem("finance_auto_maintain_day");
  }, [RELAY_ADDRESS, alreadySetUp]);

  await openEveryPage("typed data");

  step = "refresh with daily upkeep";
  await connectRelay(true);
  await refreshNow();
  expect(await page.evaluate(() => localStorage.getItem("finance_auto_maintain_day")) === today, "the daily upkeep did not run");
  expect(await page.evaluate(() => (loadSettings().bank_suggestions || []).length > 0), "the new repeating charge was not suggested");
  expect(await page.evaluate(() => Object.values(loadSettings().credit_cards).some((card) => card.balances_by_statement.length > 0)), "no card statement was filled in");
  await openEveryPage("after a refresh");

  step = "tapping a card payment in the forecast";
  await page.evaluate(() => showPage("home"));
  const paymentRow = page.locator("#calendar-list .timeline-event[data-why-tap]").first();
  expect(!await paymentRow.locator(".timeline-why").isVisible(), "the reason shows before a tap");
  await paymentRow.click();
  expect(/closed statement|open statement|expected charges/.test(await paymentRow.locator(".timeline-why").innerText()), "the reason did not open");

  step = "first refresh that reads the bank";
  await connectRelay(false);
  await refreshNow();
  expect(await page.evaluate(() => localStorage.getItem("finance_auto_setup_ms")) !== null, "the bank history was not read");
  await page.evaluate(() => document.querySelectorAll(".date-cover").forEach((sheet) => sheet.remove()));
  await openEveryPage("after reading the bank");

  step = "phone notifications";
  await context.grantPermissions(["notifications"], { origin: appAddress });
  // Headless Chrome has no push service to subscribe to, so only the subscription itself is pretend.
  await page.evaluate(() => {
    let subscription = null;
    PushManager.prototype.getSubscription = async () => subscription;
    PushManager.prototype.subscribe = async (options) => {
      if (!options.userVisibleOnly || options.applicationServerKey.length !== 65) throw new Error("bad subscribe options");
      const endpoint = "https://web.push.apple.com/sample";
      return (subscription = { endpoint, options, toJSON: () => ({ endpoint, keys: { p256dh: "sample", auth: "sample" } }), unsubscribe: async () => { subscription = null; return true; } });
    };
    showPage("settings");
    openSettingsPart("alerts");
  });
  pushRequests.length = 0;
  const pushSwitch = (key) => page.locator(`.push-sheet [data-push-switch="${key}"]`);
  const toastSays = (text) => page.waitForFunction((wanted) => document.getElementById("toast").textContent.includes(wanted), text, { timeout: 5000 }).catch(async () => report(`expected the toast "${text}", got "${await page.locator("#toast").textContent()}"`));
  await page.click("#push-settings-button");
  await pushSwitch("master").click();
  await toastSays("Notifications are on");
  const firstSave = pushRequests.find((sent) => sent.relayPath === "/push/save");
  expect(firstSave && firstSave.body.schedule.floor > 0 && firstSave.body.schedule.checking_account_id === "checking-1" && firstSave.body.time_zone === "America/New_York", "the relay did not get this phone's schedule");
  await pushSwitch("billdue").click();
  await toastSays("Bill from checking due: off");
  await page.click(".push-sheet .push-more > summary");
  await page.click('.push-sheet [data-push-edit="time"]');
  await page.fill("#setup-sheet-time", "07:30");
  await page.click("[data-setup-sheet-save]");
  await toastSays("Reminders at 7:30 AM");
  const { preferences } = pushRequests[pushRequests.length - 1].body;
  expect(preferences.billdue === false && preferences.reminder_minute === 450, "the choices did not reach the relay");
  await page.click('.push-sheet [data-push-edit="quiet"]');
  await page.click('[data-sheet-chip="on"][data-chip-value="yes"]');
  await page.click("[data-setup-sheet-save]");
  await toastSays("Quiet hours are on");
  await page.click(".push-sheet [data-push-test]");
  await toastSays("Sent.");

  step = "tapping a notification";
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 5000 });
  // The real worker code: a push shows a notification, and a tap leaves its link and wakes the app.
  const shown = await worker.evaluate(async () => {
    const waiting = [];
    const send = (type, more) => { const event = new Event(type); Object.assign(event, more, { waitUntil: (work) => waiting.push(work) }); self.dispatchEvent(event); };
    send("push", { data: { json: () => ({ title: "New charge at Sample Cafe", body: "$12.50", tag: "charge-1", url: "./?open=charge&id=sample-31" }) } });
    send("push", { data: null });
    await Promise.all(waiting.splice(0));
    const notifications = await self.registration.getNotifications();
    send("notificationclick", { notification: notifications.find((one) => one.tag === "charge-1") });
    await Promise.all(waiting).catch(() => {});
    return notifications.map((one) => one.title).sort();
  });
  expect(JSON.stringify(shown) === '["Finance OS","New charge at Sample Cafe"]', "the notifications shown were " + JSON.stringify(shown));
  const chargeRow = page.locator('#spending-main .charge-row.is-from-push[data-charge-id="sample-31"]');
  await chargeRow.waitFor({ timeout: 5000 }).catch(() => report("the charge did not open"));
  await page.goto(appAddress + "/index.html?open=charge&id=sample-31", { waitUntil: "load" });
  await chargeRow.waitFor({ timeout: 5000 }).catch(() => report("the charge did not open from its address"));
  expect(!(await page.evaluate(() => location.search)), "the link stayed in the address: " + page.url());
  expect(await page.evaluate(() => !isBackedUpKey(PUSH_DEVICE_KEY)), "this phone's secret would go into backups");

  await context.close();
  return problems;
}

async function main() {
  const server = await serveRepo();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const problems = [];
  try {
    for (const today of TODAYS_TO_TRY) problems.push(...await runOneDay(browser, `http://127.0.0.1:${server.address().port}`, today));
    for (const reducedMotion of ["no-preference", "reduce"]) problems.push(...await walkSettings((report) => openApp(browser, `http://127.0.0.1:${server.address().port}`, TODAYS_TO_TRY[0], report, reducedMotion), RELAY_ADDRESS, reducedMotion));
    for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) problems.push(...await walkThemes((report) => openApp(browser, `http://127.0.0.1:${server.address().port}`, TODAYS_TO_TRY[0], report, "no-preference"), size));
    for (const today of TODAYS_TO_TRY) problems.push(...await runBackupRoundTrip(browser, `http://127.0.0.1:${server.address().port}`, today));
    problems.push(...await runHsaTab(browser, `http://127.0.0.1:${server.address().port}`, sampleSettings("2026-06-15")));
    problems.push(...await runCheckingExplained(browser, `http://127.0.0.1:${server.address().port}`, sampleSettings("2026-12-26")));
    problems.push(...await runCheckingListed(browser, `http://127.0.0.1:${server.address().port}`, sampleSettings("2026-12-31")));
    problems.push(...await runWhatsCounted(browser, `http://127.0.0.1:${server.address().port}`, sampleSettings("2026-12-26")));
  } finally { await browser.close(); server.close(); }
  for (const problem of problems) console.error("FAIL " + problem);
  if (problems.length) process.exit(1);
  console.log(`Smoke test OK: every page, both refreshes, phone notifications, the HSA tab, the checking number explained and never counted twice, what's counted on Spending, every Settings page and pop-up, the themes, and the backup round trip, on ${TODAYS_TO_TRY.length} dates.`);
}

main().catch((error) => { console.error(error); process.exit(1); });
