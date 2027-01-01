// The checking number explained, with made-up data: a card payment posted on the card on Christmas Day that checking has not shown yet,
// plus one pending transfer with a very long memo, quiet days, and a day the bank moved without saying why. Home, Since yesterday, Today, both sheets and "Don't count this one" must all tell the same story.
// SHOTS=/some/folder saves a picture of each screen in every look.
const path = require("path");
const RELAY_ADDRESS = "https://relay.example.test";
const TODAY = "2026-12-27", YESTERDAY = "2026-12-26";
const LOOKS = [["dark", "playful"], ["light", "playful"], ["dark", "classic"], ["light", "classic"]];

const LONG_MEMO = "Sample Transfer to Alex Sample 5550001111 for the shared weekend cabin deposit, groceries and the boat";
const PAYMENT_KIND = { name: "Payment Thank You", merchant_name: null, category: "LOAN_PAYMENTS", category_detail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" };
const line = (transaction_id, account_id, date, amount, more) => ({ transaction_id, account_id, date, amount, pending: false, category_detail: "", logo_url: null, ...more });
const LINES = [
  line("old-card", "card-3333", "2026-11-25", -650, PAYMENT_KIND), line("old-bank", "checking-1", "2026-11-27", 650, { ...PAYMENT_KIND, name: "Sample Card Autopay" }),
  line("card-paid", "card-3333", "2026-12-25", -700, PAYMENT_KIND),
  line("pay", "checking-1", "2026-12-24", -1800, { name: "ACME PAYROLL", merchant_name: "ACME PAYROLL", category: "INCOME" }),
  line("shop", "checking-1", "2026-12-22", 60.25, { name: "Corner <b>Market</b>", merchant_name: "Corner <b>Market</b>", category: "FOOD_AND_DRINK" }),
  line("small-transfer", "checking-1", "2026-12-20", 50, { name: "Sample Transfer to Savings 5550002222", merchant_name: null, category: "TRANSFER_OUT" }),
  line("big-transfer", "checking-1", "2026-12-20", 100, { name: "Sample Transfer to Alex Sample 5550001111", merchant_name: null, category: "TRANSFER_OUT" }),
  line("cafe", "checking-1", "2026-12-20", 12.5, { name: "Sample Cafe", merchant_name: "Sample Cafe", category: "FOOD_AND_DRINK" }),
  line("transfer", "checking-1", TODAY, 200, { name: LONG_MEMO, merchant_name: null, category: "TRANSFER_OUT", pending: true }),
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
      : relayPath === "/transactions" ? { items: [{ item_id: "sample-item", login: "Sample Bank", next_cursor: "cursor-1", accounts: ACCOUNTS.slice(0, 2), added: LINES, modified: [], removed: [] }, { item_id: "card-item", login: "Sample Card Bank", next_cursor: "cursor-1", accounts: ACCOUNTS.slice(2), added: [], modified: [], removed: [] }], problems: [] } : {};
    return route.fulfill({ status: route.request().method() === "OPTIONS" ? 204 : 200, headers, contentType: "application/json", body: JSON.stringify(answer) });
  });
  settings.monthly_bills_paid_from_checking = [];
  delete settings.credit_cards.example_card_b;
  settings.card_masks = { example_card_a: "3333" };
  await page.addInitScript((stored) => { for (const [key, value] of Object.entries(stored)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value); }, {
    finance_os_settings: JSON.stringify({ ...settings, starting_balances: { as_of_date: YESTERDAY, checking_balance: 3000, savings_balance: 5000 } }),
    finance_balance_snapshots: JSON.stringify({ [YESTERDAY]: { checking: 3000, savings: 5000, retirement: 0, networth: 7300 } }),
    finance_checking_bank_days: JSON.stringify({ "2026-12-18": 1500, "2026-12-19": 1422.75, "2026-12-23": 1200, "2026-12-24": 3000, [YESTERDAY]: 3000 }),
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
    await says("#home-changes", "Checking down $900.00 since yesterday");
    expect((await page.locator("#calendar-list .timeline-day").first().innerText()).includes("$2,100.00"), "Today and the Checking tile disagree");
    expect(await page.evaluate(() => buildForecast(loadSettings(), 5).lowest_balance) === 2100, "the paid statement comes off a second time in the forecast");

    step = "Since yesterday";
    await page.click("[data-open-since-yesterday]");
    await says(".yd-sheet", "Down $900.00", "now $2,100.00", "Bank -$200.00", "Card payment on its way -$700.00", "New charges", "Money in", "Due next 3 days");
    await page.click('[data-yd-tile="checking"]');
    await says(".yd-sheet", "Sample Transfer to Alex Sample", "-$200.00", "Card payment on its way", "-$700.00", "$3,000.00", "$2,100.00");
    await page.click("[data-yd-back]");
    await page.click(".yd-sheet [data-open-checking-days]");
    await says(".checking-sheet", "Up $1,300.00 at your bank over 10 days", "Today Transfer app $2,100.00 -$200.00", "Paycheck +$1,800.00", "2 transfers, 1 charge -$162.50", "2 quiet days", "Balance moved a few items not loaded yet -$77.25");
    await closeTopSheet();
    await closeTopSheet();

    step = "How this number adds up";
    await page.locator(".checking-why-button").click();
    await says(".checking-sheet", "$700.00 on its way out", "Bank says 10:31 AM $2,800.00", "On its way out -$700.00", "App shows $2,100.00", "All balances read 10:31 AM");
    expect(await page.locator(".checking-sheet details[open]").count() === 0, "a fold starts open");
    await page.click('[data-checking-fold="held"] summary');
    await says('[data-checking-fold="held"]', "Example Card A", "Posted Dec 25 · due out by Dec 29", "-$700.00");
    await page.click('[data-checking-fold="pending"] summary');
    await says('[data-checking-fold="pending"]', "Already in the bank (1)", "Sample Transfer to Alex Sample", "-$200.00");
    await page.click(".checking-times summary");
    await says(".checking-times", "Savings", "saved copy");
    await page.click("[data-count-payment]");
    await says(".checking-sheet", "Matches your bank", "Not counted", "Undo, count it again");
    await says("#toast", "Not counted. Checking is $2,800.00.");
    await page.evaluate(() => refreshFromBank());
    expect(await page.evaluate(() => loadSettings().starting_balances.checking_balance) === 2800, "a refresh forgot the choice");
    expect(await page.locator('[data-checking-fold="held"][open]').count() === 1, "the fold closed when its button was tapped");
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
    await page.click(".checking-quiet-days > summary");
    await says(".checking-quiet-days[open]", "Yesterday No change", "Fri 25 No change");
    expect(await page.locator(".checking-sheet b b").count() === 0, "a name was drawn as HTML");
    await page.locator(".checking-day summary").first().click();
    await says(".checking-day[open]", "Sample Transfer to Alex Sample", "Bank balance, Dec 27 $2,800.00", "App showed $2,100.00", "Example Card A payment $700.00 on its way");
    await page.locator('.checking-day [data-checking-line="transfer"]').click();
    await page.locator(".charge-sheet").waitFor();
    await page.mouse.click(195, 8);
    await closeTopSheet();
    await closeTopSheet();
    expect(await page.locator(".date-cover").count() === 0, "a sheet stayed open");
    expect(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "wider than the phone");

    step = "nothing cut off";
    // Longest names, small phones, and a phone zoomed to 130 percent (300 wide): every amount whole, nothing past the edge.
    await page.evaluate((memo) => {
      const change = (key, edit) => { const value = JSON.parse(localStorage.getItem(key)); edit(value); localStorage.setItem(key, JSON.stringify(value)); };
      change("finance_checking_held_days", (days) => { for (const held of Object.values(days)) for (const payment of held) payment.name = "Sample Extraordinarily Long Rewards Signature Card"; });
      const store = loadTransactionStore();
      store.transactions.shop.merchant_name = memo.replace(/ /g, "");
      saveTransactionStore(store);
      showEverything();
    }, LONG_MEMO);
    const shots = process.env.SHOTS;
    const sizes = [[390, 844], [360, 640], [300, 649]];
    for (const [width, height] of sizes) for (const [mode, style] of shots ? LOOKS : LOOKS.slice(0, 1)) {
      const cutOff = () => page.evaluate(() => {
        const box = [...document.querySelectorAll(".date-cover .date-box")].pop();
        const edge = box ? box.getBoundingClientRect().right : innerWidth;
        const amounts = [...(box || document.getElementById("home-changes")).querySelectorAll(".checking-amount, .checking-sum b, .checking-lead b, .checking-split b, .yd-prompt b")].filter((amount) => amount.getClientRects().length);
        return [...amounts.filter((amount) => amount.getBoundingClientRect().right > edge - 8 || amount.scrollWidth > amount.clientWidth + 1 && getComputedStyle(amount).display !== "inline").map((amount) => amount.textContent),
          ...(box && box.scrollWidth > box.clientWidth ? [`${box.querySelector(".date-question").textContent} is too wide`] : [])];
      });
      const look = async (name) => {
        const cut = await cutOff();
        expect(!cut.length, `cut off at ${width} wide, ${name}: ${cut.join(", ")}`);
        if (shots) { await page.waitForTimeout(150); await page.screenshot({ path: path.join(shots, `${width}-${mode}-${style}-${name}.png`) }); }
      };
      const tapFold = (key) => page.locator(`.date-cover [data-checking-fold="${key}"] > summary`).last().click();
      await page.setViewportSize({ width, height });
      await page.evaluate(([mode, style]) => { const settings = loadSettings(); settings.theme = { mode, style }; saveSettings(settings); showEverything(); document.getElementById("balance-tiles").scrollIntoView(); window.scrollBy(0, -90); }, [mode, style]);
      if (shots) await page.waitForTimeout(3500); // the toast leaves
      await look("1-home");
      await page.click("[data-open-since-yesterday]"); await look("2-since-yesterday");
      await page.click('[data-yd-tile="checking"]'); await page.waitForTimeout(350); await look("3-since-yesterday-checking"); await closeTopSheet();
      await page.click("#balance-tiles [data-open-checking-why]"); await look("4-adds-up");
      await tapFold("held"); await look("5-adds-up-on-its-way");
      await page.click("[data-count-payment]"); await look("6-adds-up-not-counted"); await page.click("[data-count-payment]"); await tapFold("held");
      await tapFold("pending"); await look("7-adds-up-pending"); await tapFold("pending");
      await tapFold("times"); await look("8-adds-up-times");
      await page.click(".checking-sheet [data-open-checking-days]"); await look("9-ten-days");
      await tapFold(`day-${TODAY}`); await look("a-ten-days-today"); await tapFold(`day-${TODAY}`);
      await tapFold(`quiet-${YESTERDAY}`); await tapFold("day-2026-12-20"); await look("b-ten-days-open");
      await closeTopSheet(); await closeTopSheet();
    }
  } catch (error) { report(String(error.message || error).split("\n").slice(0, 4).join(" ")); }
  await context.close();
  return problems;
}

module.exports = { runCheckingExplained };
