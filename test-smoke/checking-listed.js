// A card payment that is already in the bank's checking number, with made-up data. Yesterday the app took it off by mistake. First the
// bank's list is behind its balance (the payment and a bigger move are both missing), then the lines arrive. Home must show the
// bank's number both times (no balance from before the payment was kept, so there is no proof to hold it back), a number saved earlier
// with the payment off must go as soon as the app opens, and the day's change must be only what the bank moved.
const RELAY_ADDRESS = "https://relay.example.test";
const TODAY = "2027-01-01", YESTERDAY = "2026-12-31";
const line = (transaction_id, account_id, date, amount, name, more) => ({ transaction_id, account_id, date, amount, name, merchant_name: null, category: "TRANSFER_OUT", pending: false, category_detail: "", logo_url: null, ...more });
const FIRST_LINES = [
  line("old-card", "card-4821", "2026-11-30", -512.25, "Payment Thank You"), line("old-bank", "checking-1", "2026-12-01", 512.25, "PAYMENT TO CHASE CARD ENDING IN 4821 11/30"),
  line("card-paid", "card-4821", YESTERDAY, -640.5, "Payment Thank You"),
  line("gym", "checking-1", TODAY, 19.5, "ORIG CO NAME:SAMPLE GYM CLUB FEES", { category: "PERSONAL_CARE", pending: true }), line("friend", "checking-1", TODAY, 340, "ZELLE PAYMENT TO SAMPLE FRIEND", { pending: true }),
];
const LATER_LINES = [line("bank-paid", "checking-1", YESTERDAY, 640.5, "PAYMENT TO CHASE CARD ENDING IN 4821 12/31"), line("invest", "checking-1", YESTERDAY, 2000, "SAMPLE BROKER EDI PYMNTS WEB ID: 5550001")];
const ACCOUNTS = [
  { account_id: "checking-1", mask: "1111", name: "Sample Checking", type: "depository", subtype: "checking", current: 3359.5, available: 3000, balance_is_live: true },
  { account_id: "savings-1", mask: "2222", name: "Sample Savings", type: "depository", subtype: "savings", current: 5000, available: 5000, balance_is_live: true },
  { account_id: "card-4821", mask: "4821", name: "Example Card A", type: "credit", subtype: "credit card", current: 40, available: 4960, limit: 5000, statement_balance: 640.5, statement_issue_date: "2026-12-10", next_due_date: "2027-01-05", last_payment_date: YESTERDAY, last_payment_amount: 640.5 },
];

async function runCheckingListed(browser, appAddress, settings) {
  const problems = [];
  const expect = (isTrue, text) => { if (!isTrue) problems.push("[checking listed] " + text); };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", timezoneId: "America/New_York" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => expect(false, "page error: " + (error.stack || error)));
  await page.clock.setFixedTime(new Date(TODAY + "T15:31:00Z"));
  await page.route("**/favicon.ico", (route) => route.fulfill({ status: 204 }));
  let transactionCalls = 0;
  await page.route(RELAY_ADDRESS + "/**", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "x-relay-version": "2" };
    const isAsk = route.request().method() === "OPTIONS", relayPath = new URL(route.request().url()).pathname;
    if (relayPath === "/transactions" && !isAsk) transactionCalls += 1;
    const answer = relayPath === "/refresh" ? { as_of: TODAY + "T15:31:00Z", accounts: ACCOUNTS, holdings: [], problems: [] }
      : relayPath === "/transactions" ? { items: [{ item_id: "sample-item", login: "Chase", next_cursor: "cursor-" + transactionCalls, accounts: ACCOUNTS, added: transactionCalls <= 2 ? FIRST_LINES : LATER_LINES, modified: [], removed: [] }], problems: [] } : {};
    return route.fulfill({ status: isAsk ? 204 : 200, headers, contentType: "application/json", body: JSON.stringify(answer) });
  });
  settings.monthly_bills_paid_from_checking = [];
  delete settings.credit_cards.example_card_b;
  settings.card_masks = { example_card_a: "4821" };
  const wrongHold = { id: "card-paid", account_id: "card-4821", amount: 640.5, date: YESTERDAY, expected_by: "2027-01-05", is_counted: true, name: "Example Card A" };
  await page.addInitScript((stored) => { for (const [key, value] of Object.entries(stored)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value); }, {
    finance_os_settings: JSON.stringify({ ...settings, starting_balances: { as_of_date: YESTERDAY, checking_balance: 2719, savings_balance: 5000 } }),
    finance_balance_snapshots: JSON.stringify({ [YESTERDAY]: { checking: 2719, savings: 5000, retirement: 0, networth: 7700 } }),
    finance_checking_bank_days: JSON.stringify({ [YESTERDAY]: 3359.5 }), finance_checking_held_days: JSON.stringify({ [YESTERDAY]: [wrongHold] }),
    finance_relay_address: RELAY_ADDRESS, finance_relay_key: "sample-key", finance_auto_setup_ms: "1", finance_last_refresh_ms: String(Date.parse(TODAY + "T15:30:00Z")),
  });
  const textOf = async (selector) => (await page.locator(selector).last().innerText()).replace(/\s+/g, " ");
  try {
    await page.goto(appAddress + "/index.html", { waitUntil: "load" });
    await page.evaluate(() => refreshFromBank());
    // As an older version (or the other phone) would have saved it, then the app opens again.
    await page.evaluate((hold) => {
      const settings = loadSettings();
      delete settings.starting_balances.checking_rule;
      settings.starting_balances.checking_balance = 2359.5;
      saveSettings(settings);
      localStorage.setItem("finance_checking_held_days", JSON.stringify({ [settings.starting_balances.as_of_date]: [hold] }));
      localStorage.setItem("finance_last_refresh_ms", String(Date.now()));
    }, wrongHold);
    await page.reload({ waitUntil: "load" });
    const opened = await textOf(".balance-checking");
    expect(opened.includes("$3,000.00") && opened.includes("$359.50") && !/bank says/.test(opened), `opened with an old number: the Checking tile says ${opened}`);
    for (const step of ["list behind the balance", "lines arrived"]) {
      await page.evaluate(() => refreshFromBank());
      const tile = await textOf(".balance-checking");
      expect(tile.includes("$3,000.00") && tile.includes("$359.50") && !/bank says/.test(tile), `${step}: the Checking tile says ${tile}`);
      const today = await page.evaluate(() => { const forecast = buildForecast(loadSettings(), 10); return [forecast.today.checking_balance, forecast.days[4].events.length]; });
      expect(today[0] === 3000 && today[1] === 0, `${step}: the forecast starts at ${today[0]}, ${today[1]} events on the card's due date`);
      await page.click("#balance-tiles [data-open-checking-why]");
      const sheet = await textOf(".checking-sheet");
      expect(/Matches your bank/.test(sheet) && /Bank says .*\$3,000\.00/.test(sheet) && !/On its way out/i.test(sheet) && /Already in the bank \(2\)/.test(sheet), `${step}: the sheet says ${sheet}`);
      await page.locator(".date-cover").last().locator(".sheet-header-action").click();
    }
    expect(transactionCalls >= 3, "the later lines were never asked for");
  } catch (error) { expect(false, String(error.message || error).split("\n").slice(0, 4).join(" ")); }
  await context.close();
  return problems;
}

module.exports = { runCheckingListed };
