// Proof that a backup brings everything back, in the real app: fill every entry, back up, wipe the phone, restore, compare
// every entry and every page. Also: reconnecting to the relay never links a bank again. Made-up data and a pretend relay only.
// Runs as part of test-smoke/smoke.js.
const { sampleStoredEntries, day } = require("../test-public/backup-sample.js");

const RELAY_ADDRESS = "https://relay.example.test"; // the same as in backup-sample.js
const APP_KEY = "sample-app-key-never-shown";
const LONG_ENOUGH_MS = 8000;

function relayAccounts(today) {
  const card = (mask, current) => ({ account_id: "card-" + mask, mask, name: "Bank card " + mask, type: "credit", subtype: "credit card", login: "Sample Bank", current, available: 9000, limit: 10000,
    statement_balance: 260, statement_issue_date: day(today, -9), next_due_date: day(today, 13), last_payment_date: day(today, -20), last_payment_amount: 80 });
  return [{ account_id: "checking-1", mask: "1111", name: "Sample Checking", type: "depository", subtype: "checking", login: "Sample Bank", current: 4000, available: 4000 },
    { account_id: "savings-1", mask: "2222", name: "Sample Savings", type: "depository", subtype: "savings", login: "Sample Bank", current: 6000, available: 6000 },
    { account_id: "retire-1", mask: "5555", name: "Sample 401k", type: "investment", subtype: "401k", login: "Sample Retirement", current: 50000 }, card("3333", 410), card("4444", 120)];
}

async function runBackupRoundTrip(browser, appAddress, today) {
  const problems = [];
  // A step that cannot go on stops the run, but what was already wrong is still shown.
  try { await runEveryStep(browser, appAddress, today, problems); } catch (error) { problems.push(`[backup] stopped: ${error.stack || error}`); }
  return problems;
}

async function runEveryStep(browser, appAddress, today, problems) {
  let step = "opening";
  const report = (text) => problems.push(`[backup, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const relayCalls = [];
  let relayBackup = null, householdCopy = null;

  // One phone = one browser context: its own storage, like a fresh install.
  const newPhone = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce", timezoneId: "America/New_York", acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(LONG_ENOUGH_MS);
    page.on("pageerror", (error) => report("page error: " + (error.stack || error)));
    page.on("console", (message) => { if (message.type() === "error" && !/status of 401/.test(message.text())) report("console error: " + message.text()); if (message.text().includes(APP_KEY)) report("the app key was logged"); });
    await page.clock.setFixedTime(new Date(today + "T12:00:30Z"));
    await page.route("**/*", async (route) => {
      const request = route.request(), address = request.url();
      if (address.startsWith(appAddress) || address.startsWith("data:") || address.startsWith("blob:")) return route.continue();
      if (!address.startsWith(RELAY_ADDRESS)) return route.abort();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "x-relay-version": "2" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const { pathname, searchParams } = new URL(address);
      const hasRightKey = request.headers()["x-finance-key"] === APP_KEY;
      relayCalls.push({ path: pathname, method: request.method(), hasRightKey, body: request.method() === "GET" ? null : request.postDataJSON() });
      const answer = (body, status = 200) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
      if (!hasRightKey) return answer({ error: "WRONG_KEY" }, 401);
      if (pathname === "/logins") return answer({ logins: [{ item_id: "sample-item", label: "Sample Bank" }, { item_id: "retire-item", label: "Sample Retirement" }] });
      if (pathname === "/refresh") return answer({ accounts: relayAccounts(today), holdings: [], problems: [] });
      if (pathname === "/transactions") return answer({ items: [{ item_id: "sample-item", login: "Sample Bank", next_cursor: "cursor-2", accounts: [], modified: [], removed: [],
        added: [{ transaction_id: "since-backup", account_id: "card-3333", date: today, amount: 5, name: "Sample New Shop", merchant_name: "Sample New Shop", category: "OTHER", category_detail: "", pending: false, logo_url: null }] }], problems: [] });
      if (pathname === "/diag") return answer({ client_id_length: 24, secret_length: 30, plaid_env: "production" });
      if (pathname === "/sync") { if (request.method() === "PUT") householdCopy = request.postDataJSON(); return answer(request.method() === "PUT" ? { ok: true, version: 1 } : { payload: householdCopy }); }
      if (pathname === "/backup" && request.method() === "PUT") { relayBackup = request.postDataJSON().backup; return answer({ saved_ms: 1 }); }
      if (pathname === "/backup" && searchParams.get("days")) return answer({ days: [] });
      if (pathname === "/backup" && searchParams.get("phone_id")) return answer({ backup: relayBackup });
      if (pathname === "/backup") return answer({ backups: relayBackup ? [{ phone_id: "sample-phone-id", saved_ms: Date.parse(today), charges: 13 }] : [] });
      return answer({});
    });
    // The sample has a PIN, so the lock screen comes up. It is not what this test is about.
    await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const style = document.createElement("style"); style.textContent = "#lock-screen { display: none !important; }"; document.head.appendChild(style); }));
    await page.goto(appAddress + "/index.html", { waitUntil: "load" });
    return { context, page };
  };
  const storageOf = (page) => page.evaluate(() => financeEntriesOf(localStorage));
  const fillStorage = async (page, entries) => { await page.evaluate((stored) => { localStorage.clear(); for (const [key, text] of Object.entries(stored)) localStorage.setItem(key, text); }, entries); await page.reload({ waitUntil: "load" }); };
  const toastSays = (page, text) => page.waitForFunction((wanted) => (document.getElementById("toast") || {}).textContent?.includes(wanted), text).catch(async () => report(`expected the toast "${text}", got "${await page.locator("#toast").textContent().catch(() => "none")}"`));

  // Everything a person sees: the text of every page, plus the numbers behind them.
  const everythingShown = (page) => page.evaluate(() => {
    const settings = loadSettings(), store = loadTransactionStore(), month = todayText().slice(0, 7);
    const shown = Object.fromEntries(PAGE_NAMES.filter((name) => name !== "settings").map((name) => { showPage(name); return ["page " + name, document.getElementById("page-" + name).textContent.replace(/\s+/g, " ")]; }));
    showPage("setup");
    for (const part of Object.keys(SETUP_PARTS)) { showSetupPart(part); shown["set up " + part] = document.getElementById("page-setup").textContent.replace(/\s+/g, " "); }
    const breakdown = monthlyBreakdown(Object.values(store.transactions), month);
    return { ...shown, menu: document.getElementById("side-menu").textContent, theme: { ...document.documentElement.dataset, tokens: document.documentElement.getAttribute("style") }, spending: JSON.stringify(breakdown), paybacks: JSON.stringify(paybackEntries(settings, store)),
      budgets: JSON.stringify(budgetsForMonth(settings, month)), goals: JSON.stringify(goalTotalsOf(settings, goalsForScreen(settings))), retirement: JSON.stringify(retirementPicture(settings)), forecast: JSON.stringify(buildForecast(settings, 60)) };
  });
  const expectSameScreens = (before, after) => { for (const [name, value] of Object.entries(before)) { const now = JSON.stringify(after[name]), then = JSON.stringify(value); if (now !== then) { let at = 0; while (now[at] === then[at]) at++; report(`${name} is different: "${then.slice(Math.max(0, at - 40), at + 60)}" became "${now.slice(Math.max(0, at - 40), at + 60)}"`); } } };
  const expectSameEntries = async (page, before, extraKeysToSkip = []) => {
    const after = await storageOf(page);
    const travelling = await page.evaluate(() => BACKUP_REGISTRY.filter((entry) => entry.travels).map((entry) => entry.key));
    for (const key of travelling) if (!extraKeysToSkip.includes(key) && after[key] !== before[key]) report(`${key} is not the same after the restore`);
    return after;
  };
  const backUp = async (page, { withConnection = true } = {}) => {
    await page.evaluate(() => { showPage("settings"); openSettingsPart("backups"); document.getElementById("export-backup-button").click(); });
    const connectionSwitch = page.locator('[data-backup-action="connection"]');
    expect(await connectionSwitch.getAttribute("aria-checked") === "true" && /Keep it private/.test(await connectionSwitch.innerText()), "the connection switch is not on, or has no warning");
    if (!withConnection) await connectionSwitch.click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.click('[data-backup-action="save"]')]);
    await toastSays(page, "Backup sent to Downloads");
    const filePath = await download.path();
    await page.locator(".backup-sheet [data-backup-close]").click();
    return { text: require("fs").readFileSync(filePath, "utf8"), name: download.suggestedFilename() };
  };
  const chooseFile = async (page, text) => page.setInputFiles(".backup-file-input", { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
  const restoreOnEmptyPhone = async (page, text) => {
    expect(await page.locator("#load-file-button").isVisible(), "a fresh phone does not offer a restore");
    await page.click("#load-file-button");
    await chooseFile(page, text);
    expect((await page.locator(".backup-verdict").innerText()).includes("Complete and ready"), "the review did not say it is complete");
    await Promise.all([page.waitForEvent("load"), page.click('[data-backup-action="replace"]')]);
    await page.getByText("Everything is back").waitFor();
  };

  step = "filling every entry";
  const oldPhone = await newPhone();
  await fillStorage(oldPhone.page, sampleStoredEntries(today));
  const shownBefore = await everythingShown(oldPhone.page);
  expect(shownBefore["page spending"].includes("Sample Diner") || shownBefore.paybacks.includes("Friend"), "the sample paybacks are not on screen");
  // Walking the pages may add upkeep of its own; from here on this is what "before" means.
  step = "guard: only listed entries and settings parts exist after using the app";
  const unlisted = await oldPhone.page.evaluate(() => ({ keys: Object.keys(financeEntriesOf(localStorage)).filter((key) => !BACKUP_REGISTRY.some((entry) => entry.key === key)), parts: Object.keys(loadSettings()).filter((part) => !SETTINGS_REGISTRY[part]) }));
  expect(!unlisted.keys.length && !unlisted.parts.length, "not in the registry: " + JSON.stringify(unlisted));

  step = "backing up";
  const plainFile = await backUp(oldPhone.page, { withConnection: false });
  const connectedFile = await backUp(oldPhone.page);
  const entriesBefore = await storageOf(oldPhone.page);
  expect(!plainFile.text.includes(APP_KEY) && connectedFile.text.includes(APP_KEY), "the app key is in the wrong file");
  expect(connectedFile.name.includes("_private") && !plainFile.name.includes("_private"), "the file with the connection is not marked private");
  for (const secret of ["sample-device-secret", "sample-hash"]) expect(!connectedFile.text.includes(secret), "a phone secret is in the file");

  step = "checking the file on the same phone";
  await oldPhone.page.click("#restore-backup-button");
  await chooseFile(oldPhone.page, connectedFile.text);
  expect((await oldPhone.page.locator(".backup-verdict").innerText()).includes("matches this phone exactly"), "said: " + await oldPhone.page.locator(".backup-verdict").innerText());
  await oldPhone.page.locator(".backup-sheet .is-apply[data-backup-close]").click();

  step = "the phone's share sheet";
  const shareOutcomes = await oldPhone.page.evaluate(async () => {
    const outcomes = [];
    navigator.canShare = () => true;
    let sharedText = "";
    navigator.share = async ({ files }) => { sharedText = await files[0].text(); };
    outcomes.push(await saveBackupFile("sample 🍜", "sample.json"), sharedText);
    navigator.share = async () => { throw new DOMException("cancelled", "AbortError"); };
    outcomes.push(await saveBackupFile("sample", "sample.json"));
    return outcomes;
  });
  expect(JSON.stringify(shareOutcomes) === '["shared","sample 🍜","cancelled"]', "the share sheet gave " + JSON.stringify(shareOutcomes));
  const lastBackupMs = await oldPhone.page.evaluate(() => { localStorage.setItem(LAST_BACKUP_KEY, "5"); document.getElementById("export-backup-button").click(); return localStorage.getItem(LAST_BACKUP_KEY); });
  await oldPhone.page.click('[data-backup-action="save"]');
  await toastSays(oldPhone.page, "Not saved yet");
  expect(lastBackupMs === "5" && await oldPhone.page.evaluate(() => localStorage.getItem(LAST_BACKUP_KEY)) === "5", "a cancelled save counted as a backup");

  step = "restoring on an empty phone, connection included";
  const newOne = await newPhone();
  await restoreOnEmptyPhone(newOne.page, connectedFile.text);
  const entriesAfter = await expectSameEntries(newOne.page, entriesBefore, ["finance_sync_state"]);
  expect(entriesAfter.finance_relay_key === APP_KEY, "the connection did not come back");
  expect(!entriesAfter.finance_os_pin && !JSON.parse(entriesAfter.finance_push_device).device_secret && JSON.parse(entriesAfter.finance_push_device).preferences.reminder_minute === 450, "the PIN or the notification choices are wrong");
  expectSameScreens(shownBefore, await everythingShown(newOne.page));

  step = "one refresh after the restore";
  relayCalls.length = 0;
  await newOne.page.click('.backup-sheet [data-backup-action="refresh"]');
  await newOne.page.waitForFunction(() => /^Updated at /.test(document.getElementById("refresh-note").textContent));
  await newOne.page.waitForFunction(() => localStorage.getItem("finance_cloud_backup_ms") !== null);
  const afterRefresh = await newOne.page.evaluate(() => ({ note: document.getElementById("refresh-note").textContent, settings: loadSettings(), charges: Object.keys(loadTransactionStore().transactions), sheets: document.querySelectorAll(".date-cover").length }));
  const calledPaths = [...new Set(relayCalls.map((call) => call.path))];
  expect(["/logins", "/refresh", "/transactions"].every((path) => calledPaths.includes(path)) && relayCalls.every((call) => call.hasRightKey), "the relay was called wrong: " + calledPaths);
  expect(!calledPaths.some((path) => /link|exchange|remove/.test(path)) && newOne.context.pages().length === 1, "the restore tried to link or remove a bank: " + calledPaths);
  const transactionsCall = relayCalls.find((call) => call.path === "/transactions");
  expect(transactionsCall.body.cursors["sample-item"] === "cursor-1" && !Object.keys(transactionsCall.body.pulled_ms).length, "the bank was not asked for everything since the backup");
  expect(!/Skipped|Problems/.test(afterRefresh.note) && afterRefresh.sheets === 0, "the refresh asked or skipped something: " + afterRefresh.note);
  const { settings } = afterRefresh;
  expect(JSON.stringify([settings.account_masks, settings.card_masks]) === '[{"checking":"1111","savings":"2222"},{"example_card_a":"3333","example_card_b":"4444"}]', "the account links changed");
  expect(settings.starting_balances.savings_balance === 6000 && settings.retirement.balance === 50000 && settings.retirement.plan.goal_amount === 1500000, "balances or the retirement account did not come back");
  expect(settings.credit_cards.example_card_a.current_balance === 410 && settings.credit_cards.example_card_a.balances_by_statement.length > 0, "card statements were not rebuilt");
  expect(afterRefresh.charges.includes("since-backup") && afterRefresh.charges.includes("split"), "charges since the backup are missing");
  const typedParts = ["charge_splits", "charge_flags", "charge_notes", "transaction_categories", "duplicates_ok", "merchant_rules", "monthly_budgets", "savings_goals", "paycheck_breakdown"];
  for (const part of typedParts) expect(JSON.stringify(settings[part]) === JSON.stringify(JSON.parse(entriesBefore.finance_os_settings)[part]), part + " changed in the refresh");
  expect(relayBackup && !JSON.stringify(relayBackup).includes(APP_KEY), "the relay's own backup is missing or holds the app key");

  step = "household sync";
  await newOne.page.evaluate(async () => { localStorage.setItem(SYNC_ON_KEY, "yes"); await syncWithSpouse(true); });
  expect(householdCopy && !JSON.stringify(householdCopy).includes(APP_KEY), "household sync sent nothing, or the app key");
  expect(!relayCalls.some((call) => JSON.stringify(call.body || "").includes(APP_KEY)), "the app key was uploaded");
  await newOne.context.close();

  step = "restoring without the connection";
  const keylessPhone = await newPhone();
  await restoreOnEmptyPhone(keylessPhone.page, plainFile.text);
  relayCalls.length = 0;
  await keylessPhone.page.click('.backup-sheet [data-backup-action="key"]');
  expect(await keylessPhone.page.locator("#setup-sheet-address").count() === 0, "it asked for the address again");
  await keylessPhone.page.fill("#setup-sheet-key", "wrong-key");
  await keylessPhone.page.click("[data-setup-sheet-save]");
  await toastSays(keylessPhone.page, "does not match");
  await keylessPhone.page.fill("#setup-sheet-key", APP_KEY);
  await keylessPhone.page.click("[data-setup-sheet-save]");
  await keylessPhone.page.waitForFunction(() => /^Updated at /.test(document.getElementById("refresh-note").textContent));
  expect(!relayCalls.some((call) => /link|exchange/.test(call.path)), "it tried to link a bank");
  await keylessPhone.page.evaluate(() => testRelayConnection());
  await toastSays(keylessPhone.page, "2 bank logins already linked");
  await keylessPhone.context.close();

  step = "restoring from the relay on an empty phone";
  relayBackup = JSON.parse(plainFile.text);
  const relayPhone = await newPhone();
  await relayPhone.page.click("#load-file-button");
  await relayPhone.page.click('[data-backup-action="relay"]');
  await relayPhone.page.fill("#setup-sheet-address", RELAY_ADDRESS);
  await relayPhone.page.fill("#setup-sheet-key", APP_KEY);
  await relayPhone.page.click("[data-setup-sheet-save]");
  await Promise.all([relayPhone.page.waitForEvent("load"), relayPhone.page.click('[data-backup-action="replace"]')]);
  await relayPhone.page.getByText("Everything is back").waitFor();
  await expectSameEntries(relayPhone.page, entriesBefore, ["finance_sync_state"]);
  await relayPhone.context.close();

  step = "pasted text, and a damaged one";
  const pastePhone = await newPhone();
  await pastePhone.page.evaluate(() => { navigator.clipboard.readText = async () => { throw new Error("not allowed"); }; });
  const paste = async (text) => { await pastePhone.page.click("#load-file-button"); await pastePhone.page.click('[data-backup-action="paste"]'); await pastePhone.page.fill(".backup-text", text); await pastePhone.page.click('[data-backup-action="pasted"]'); };
  await paste(plainFile.text.slice(0, -200));
  await toastSays(pastePhone.page, "could not be read");
  await paste(plainFile.text.replace("Corner Market", "Korner Market"));
  await toastSays(pastePhone.page, "damaged");
  expect(!(await storageOf(pastePhone.page)).finance_os_settings, "a damaged backup was written");
  await paste("  \uFEFF" .trim() + plainFile.text + "\n");
  await Promise.all([pastePhone.page.waitForEvent("load"), pastePhone.page.click('[data-backup-action="replace"]')]);
  await expectSameEntries(pastePhone.page, entriesBefore, ["finance_sync_state"]);
  await pastePhone.context.close();

  step = "undo, on a phone with its own data";
  const { page } = oldPhone;
  await page.evaluate(() => { document.querySelectorAll(".date-cover").forEach((sheet) => sheet.remove()); const settings = loadSettings(); settings.savings_goals = [{ name: "Newer goal", target: 5, saved: 1 }]; saveSettings(settings); showEverything(); });
  const newerEntries = await storageOf(page);
  await page.evaluate(() => { showPage("settings"); openSettingsPart("backups"); });
  await page.click("#restore-backup-button");
  await chooseFile(page, plainFile.text);
  expect(/1 thing is different/.test(await page.locator(".backup-verdict").innerText()), "the review said: " + await page.locator(".backup-verdict").innerText());
  await Promise.all([page.waitForEvent("load"), page.click('[data-backup-action="replace"]')]);
  expect(await page.evaluate(() => loadSettings().savings_goals.length) === 3, "the backup's goals are not back");
  await page.click('.backup-sheet [data-backup-action="undo"]');
  await Promise.all([page.waitForEvent("load"), page.getByText("Undo it").click()]);
  await toastSays(page, "Undone");
  const afterUndo = await storageOf(page);
  for (const key of new Set([...Object.keys(newerEntries), ...Object.keys(afterUndo)])) if (key !== "finance_restore_undo_ms" && newerEntries[key] !== afterUndo[key]) report(`${key} is not what it was before the restore`);
  await oldPhone.context.close();
}

module.exports = { runBackupRoundTrip };
