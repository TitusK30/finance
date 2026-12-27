// The checking number explained, with made-up data: a card payment posted on the card on Christmas Day that checking has not shown yet,
// plus one pending transfer. Home, Since yesterday, Today, both sheets and "Don't count this one" must all tell the same story.
// SHOTS=/some/folder saves a picture of each screen in every look.
const path = require("path");
const RELAY_ADDRESS = "https://relay.example.test";
const TODAY = "2026-12-27", YESTERDAY = "2026-12-26";
const LOOKS = [["dark", "playful"], ["light", "playful"], ["dark", "classic"], ["light", "classic"]];

const PAYMENT_KIND = { name: "Payment Thank You", merchant_name: null, category: "LOAN_PAYMENTS", category_detail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" };
const line = (transaction_id, account_id, date, amount, more) => ({ transaction_id, account_id, date, amount, pending: false, category_detail: "", logo_url: null, ...more });
const LINES = [
  line("old-card", "card-3333", "2026-11-25", -650, PAYMENT_KIND), line("old-bank", "checking-1", "2026-11-27", 650, { ...PAYMENT_KIND, name: "Sample Card Autopay" }),
  line("card-paid", "card-3333", "2026-12-25", -700, PAYMENT_KIND),
  line("pay", "checking-1", "2026-12-24", -1800, { name: "ACME PAYROLL", merchant_name: "ACME PAYROLL", category: "INCOME" }),
  line("shop", "checking-1", "2026-12-22", 60.25, { name: "Corner <b>Market</b>", merchant_name: "Corner <b>Market</b>", category: "FOOD_AND_DRINK" }),
  line("transfer", "checking-1", TODAY, 200, { name: "Zelle to Sample Friend", merchant_name: null, category: "TRANSFER_OUT", pending: true }),
];
const ACCOUNTS = [
  { account_id: "checking-1", mask: "1111", name: "Sample Checking", type: "depository", subtype: "checking", current: 2800, available: 2800, balance_is_live: true },
  { account_id: "savings-1", mask: "2222", name: "Sample Savings", type: "depository", subtype: "savings", current: 5000, available: 5000, balance_is_live: false },
  { account_id: "card-3333", mask: "3333", name: "Example Card A", type: "credit", subtype: "credit card", current: 40, available: 4960, limit: 5000, statement_balance: 700, statement_issue_date: "2026-12-01", next_due_date: "2026-12-28", last_payment_date: "2026-11-25", last_payment_amount: 650 },
];

async function runCheckingExplained(browser, appAddress, settings) {
  const problems = [];
  let step = "opening";
  const report = (text) => problems.push(`[checking explained, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce", timezoneId: "America/New_York" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => report("page error: " + (error.stack || error)));
  page.on("console", (message) => { if (message.type() === "error") report(`console error: ${message.text()} ${message.location().url}`); });
  await page.clock.setFixedTime(new Date(TODAY + "T15:31:00Z"));
  await page.route("**/favicon.ico", (route) => route.fulfill({ status: 204 }));
  await page.route(RELAY_ADDRESS + "/**", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "x-relay-version": "2" };
    const relayPath = new URL(route.request().url()).pathname;
    const answer = relayPath === "/refresh" ? { as_of: TODAY + "T15:31:00Z", accounts: ACCOUNTS, holdings: [], problems: [] }
      : relayPath === "/transactions" ? { items: [{ item_id: "sample-item", login: "Sample Bank", next_cursor: "cursor-1", accounts: ACCOUNTS, added: LINES, modified: [], removed: [] }], problems: [] } : {};
    return route.fulfill({ status: route.request().method() === "OPTIONS" ? 204 : 200, headers, contentType: "application/json", body: JSON.stringify(answer) });
  });
  settings.monthly_bills_paid_from_checking = [];
  delete settings.credit_cards.example_card_b;
  settings.card_masks = { example_card_a: "3333" };
  await page.addInitScript((stored) => { for (const [key, value] of Object.entries(stored)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value); }, {
    finance_os_settings: JSON.stringify({ ...settings, starting_balances: { as_of_date: YESTERDAY, checking_balance: 3000, savings_balance: 5000 } }),
    finance_balance_snapshots: JSON.stringify({ [YESTERDAY]: { checking: 3000, savings: 5000, retirement: 0, networth: 7300 } }),
    finance_checking_bank_days: JSON.stringify({ "2026-12-23": 1200, "2026-12-24": 3000, [YESTERDAY]: 3000 }),
    finance_relay_address: RELAY_ADDRESS, finance_relay_key: "sample-key", finance_auto_setup_ms: "1", finance_last_refresh_ms: String(Date.parse(TODAY + "T15:30:00Z")),
  });
  const textOf = async (selector) => (await page.locator(selector).last().innerText()).replace(/\s+/g, " ");
  const says = async (selector, ...wanted) => { const text = await textOf(selector); for (const words of wanted) expect(text.toLowerCase().includes(words.toLowerCase()), `"${words}" is missing from: ${text}`); };
  const closeTopSheet = () => page.locator(".date-cover").last().locator(".sheet-header-action").click();

  try {
    await page.goto(appAddress + "/index.html", { waitUntil: "load" });
    const said = await page.evaluate(async () => { await refreshFromBank(); return document.getElementById("refresh-note").textContent; });
    expect(/^Updated at /.test(said) && !/Problems|Skipped/.test(said), "refresh said: " + said);

    step = "Home";
    await says(".balance-checking", "$2,100.00", "$900.00", "bank says $2,800.00");
    await says("#home-changes", "bank down $200.00 + card payment on its way $700.00");
    expect((await page.locator("#calendar-list .timeline-day").first().innerText()).includes("$2,100.00"), "Today and the Checking tile disagree");
    expect(await page.evaluate(() => buildForecast(loadSettings(), 5).lowest_balance) === 2100, "the paid statement comes off a second time in the forecast");

    step = "Since yesterday";
    await page.click("[data-open-since-yesterday]");
    await page.click('[data-yd-tile="checking"]');
    await says(".yd-sheet", "Zelle to Sample Friend", "-$200.00", "Card payment on its way", "-$700.00", "$3,000.00", "$2,100.00");
    await page.click("[data-yd-back]");
    await page.click(".yd-sheet [data-open-checking-days]");
    await says(".checking-sheet", "Down $200.00 · 1 transfer", "Up $1,800.00 · 1 paycheck", "app $2,100.00");
    await closeTopSheet();
    await closeTopSheet();

    step = "How this number adds up";
    await page.locator(".checking-why-button").click();
    await says(".checking-sheet", "$2,800.00", "10:31 AM", "Example Card A payment", "Dec 25", "by about Dec 29", "-$700.00", "$2,100.00", "Zelle to Sample Friend", "Already in the bank's number");
    await page.click(".checking-times summary");
    await says(".checking-times", "Savings", "saved copy");
    await page.click("[data-count-payment]");
    await says(".checking-sheet", "Same as your bank", "Count it again");
    await says("#toast", "Not counted. Checking is $2,800.00.");
    await page.evaluate(() => refreshFromBank());
    expect(await page.evaluate(() => loadSettings().starting_balances.checking_balance) === 2800, "a refresh forgot the choice");
    await page.click("[data-count-payment]");
    expect(await page.evaluate(() => loadSettings().starting_balances.checking_balance) === 2100, "Count it again did not");
    await closeTopSheet();

    step = "before the first refresh after an update";
    const heldDays = await page.evaluate(() => { const saved = localStorage.getItem("finance_checking_held_days"); localStorage.removeItem("finance_checking_held_days"); return saved; });
    await page.click("#balance-tiles [data-open-checking-why]");
    await says(".checking-sheet", "Card payment on its way", "Refresh to see which one", "-$700.00");
    await page.evaluate((saved) => localStorage.setItem("finance_checking_held_days", saved), heldDays);
    await closeTopSheet();

    step = "Last 10 days";
    await page.locator("#balance-tiles [data-open-checking-why]").focus();
    await page.keyboard.press("Enter");
    await page.click(".checking-sheet [data-open-checking-days]");
    expect(await page.locator(".checking-day").count() === 10, "not ten days");
    expect(await page.locator(".checking-sheet b b").count() === 0, "a name was drawn as HTML");
    await page.locator(".checking-day summary").first().click();
    await says(".checking-day[open]", "Zelle to Sample Friend", "App showed $2,100.00", "Example Card A payment $700.00 on its way");
    await page.locator('.checking-day [data-checking-line="transfer"]').click();
    await page.locator(".charge-sheet").waitFor();
    await page.mouse.click(195, 8);
    await closeTopSheet();
    await closeTopSheet();
    expect(await page.locator(".date-cover").count() === 0, "a sheet stayed open");
    expect(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "wider than the phone");

    if (process.env.SHOTS) for (const [mode, style] of LOOKS) {
      const shot = (name) => page.screenshot({ path: path.join(process.env.SHOTS, `${mode}-${style}-${name}.png`) });
      await page.evaluate(([mode, style]) => { const settings = loadSettings(); settings.theme = { mode, style }; saveSettings(settings); showEverything(); document.getElementById("balance-tiles").scrollIntoView(); window.scrollBy(0, -90); }, [mode, style]);
      await page.waitForTimeout(3500); // the toast leaves
      await shot("home");
      await page.click("[data-open-since-yesterday]"); await page.waitForTimeout(300); await shot("since-yesterday");
      await page.click('[data-yd-tile="checking"]'); await page.waitForTimeout(900); await shot("since-yesterday-checking"); await closeTopSheet();
      await page.click("#balance-tiles [data-open-checking-why]"); await page.click(".checking-times summary"); await page.waitForTimeout(300); await shot("adds-up");
      await page.click(".checking-sheet [data-open-checking-days]"); await page.locator(".checking-day summary").first().click(); await page.waitForTimeout(300); await shot("ten-days");
      await closeTopSheet(); await closeTopSheet();
      await page.evaluate(() => { document.getElementById("calendar-list").scrollIntoView(); window.scrollBy(0, -120); }); await shot("today");
    }
  } catch (error) { report(String(error.message || error).split("\n").slice(0, 4).join(" ")); }
  await context.close();
  return problems;
}

module.exports = { runCheckingExplained };
