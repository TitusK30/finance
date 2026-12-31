// Spending with a made-up household full of transfers, savings moves and a big deposit: the total on the page must be the bills
// plus the category cards on the page, Home must say the same, and "What's counted" must list exactly that.
// SHOTS=/some/folder saves a picture.
const path = require("path");
const { householdStore, HOUSEHOLD_SETTINGS, PURCHASES_TOTAL, BILLS_TOTAL } = require("../test-public/spending-household.js");

async function runWhatsCounted(browser, appAddress, settings) {
  const problems = [];
  const report = (text) => problems.push(`[what's counted] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce", timezoneId: "America/New_York" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => report("page error: " + (error.stack || error)));
  page.on("console", (message) => { if (message.type() === "error") report("console error: " + message.text()); });
  await page.route("**/favicon.ico", (route) => route.fulfill({ status: 204 }));
  await page.clock.setFixedTime(new Date("2026-12-31T15:00:00Z"));
  const store = householdStore();
  store.transactions.cafe.name = "Sample <b>Cafe</b>";
  await page.addInitScript((stored) => { for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value); }, {
    finance_os_transactions: JSON.stringify(store),
    finance_os_settings: JSON.stringify({ ...settings, ...HOUSEHOLD_SETTINGS, credit_cards: { example_card_a: Object.values(settings.credit_cards)[0] }, transaction_categories: { "zelle-out": "Trip <i>fund</i>" } }),
  });
  try {
    await page.goto(appAddress + "/index.html", { waitUntil: "load" });
    await page.evaluate(() => showPage("spending"));
    const amountIn = (text) => Number(text.replace(/[^0-9.]/g, ""));
    const wanted = PURCHASES_TOTAL + BILLS_TOTAL + 80; // 80 = the Zelle payment given a category by hand
    const total = amountIn(await page.locator(".spend-hero .huge-number").innerText());
    const tiles = await page.locator("#spending-main .category-tile > summary > .tile-row").evaluateAll((rows) => rows.map((row) => [...row.children].map((part) => part.textContent)));
    const cardsTotal = tiles.filter(([name]) => !["Pending", "Transfers", "Savings"].includes(name)).reduce((sum, [, amount]) => sum + amountIn(amount), 0);
    expect(total === wanted, `the total is ${total}, not ${wanted}`);
    expect(Math.abs(cardsTotal - total) < 0.005, `the cards add up to ${cardsTotal}, the total says ${total}`);
    const pending = tiles.find(([name]) => name === "Pending");
    expect(pending && amountIn(pending[1]) === 25, "a pending transfer is on the Pending card: " + pending);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "spending.png") });

    await page.click(".counted-button");
    const sheet = page.locator(".checking-sheet");
    const text = (await sheet.innerText()).replace(/\s+/g, " ");
    expect(amountIn(await sheet.locator(".checking-lead > b").innerText()) === wanted, "the sheet's total is another number: " + text);
    const rows = await sheet.locator(".checking-list summary .checking-amount").allInnerTexts();
    expect(Math.abs(rows.reduce((sum, amount) => sum + amountIn(amount), 0) - wanted) < 0.005, "the sheet's rows do not add up: " + rows);
    for (const words of ["Trip <i>fund</i>", "Not counted", "Transfers", "Savings", "Card payments"]) expect(text.includes(words), `"${words}" is missing from: ${text}`);
    if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: path.join(process.env.SHOTS, "counted.png") }));
    await sheet.locator("summary", { hasText: "Food and drink" }).click();
    expect((await sheet.innerText()).includes("Sample <b>Cafe</b>"), "the charge's name is not shown as plain text");
    if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: path.join(process.env.SHOTS, "counted-open.png") }));
    await sheet.locator("[data-close-checking]").click();
    await page.click(".spend-hero .huge-number");
    expect(await page.locator(".checking-sheet").last().isVisible(), "tapping the total did not open the sheet");
  } catch (error) { report(String(error.stack || error)); }
  await context.close();
  return problems;
}

module.exports = { runWhatsCounted };
