// Walks the HSA tab with made-up data and animations on: every sheet, the forecast, adding, changing and deleting.
const SAMPLE_HSA = { provider: "Sample HSA", balance: 1000, weekly_contribution: 30, monthly_bill_payment: 100, medical_bill_remaining: 250,
  expected_items: [{ date: "2026-07-01", amount: 500, kind: "in", label: "Sample <b>deposit</b>" }, { date: "2026-08-20", amount: 80.5, kind: "out", label: "Sample visit" }, { date: "2026-06-01", amount: 20, kind: "out", label: "Past visit" }] };

async function runHsaTab(browser, appAddress, settings) {
  const problems = [];
  let step = "opening";
  const report = (text) => problems.push(`[HSA tab, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, timezoneId: "America/New_York" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => report("page error: " + (error.stack || error)));
  page.on("console", (message) => { if (message.type() === "error") report(`console error: ${message.text()} ${message.location().url}`); });
  page.on("dialog", (dialog) => { report("a browser box opened: " + dialog.message()); dialog.dismiss(); });
  await page.clock.install({ time: new Date("2026-06-15T16:00:00Z") });
  await page.addInitScript((stored) => { if (localStorage.getItem("finance_os_settings") === null) localStorage.setItem("finance_os_settings", stored); }, JSON.stringify({ ...settings, hsa: SAMPLE_HSA }));
  await page.route("**/favicon.ico", (route) => route.fulfill({ status: 204 })); // the browser asks for it by itself; the app has none
  const savedHsa = () => page.evaluate(() => loadSettings().hsa);
  const sheet = page.locator(".date-cover");
  const saveSheet = async () => { await page.click("[data-setup-sheet-save]"); await sheet.waitFor({ state: "detached" }); };

  try {
    await page.goto(appAddress + "/index.html", { waitUntil: "load" });
    await page.evaluate(() => showPage("hsa"));
    await page.waitForFunction(() => document.querySelector(".hsa-balance b").textContent === "$1,000.00" && !document.querySelector("#page-hsa .is-growing"));
    expect(await page.locator("#page-hsa .hsa-row").count() === 2, "the past item is not tucked away");
    expect(await page.locator("#page-hsa .hsa-row b b").count() === 0, "a label was drawn as HTML");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the phone");
    const smallTargets = await page.evaluate(() => [...document.querySelectorAll("#page-hsa button:not(.remove-link)")].filter((button) => button.offsetHeight < 44).map((button) => button.className || button.textContent));
    expect(!smallTargets.length, "too small to tap: " + smallTargets.join(", "));

    for (const holdKey of ["hsabalance:0", "hsain:0", "hsabill:0", "hsaname:0", "hsa:0"]) {
      step = "sheet " + holdKey;
      await page.click(`#page-hsa [data-hsa-open][data-item-hold="${holdKey}"], #page-hsa [data-item-hold="${holdKey}"] [data-hsa-open]`);
      await page.click("[data-setup-sheet-cancel]");
      await sheet.waitFor({ state: "detached" });
    }
    step = "changing the bill";
    await page.click('[data-item-hold="hsabill:0"]');
    await page.fill("#setup-sheet-owed", "400");
    await saveSheet();
    expect((await savedHsa()).medical_bill_remaining === 400 && (await savedHsa()).monthly_bill_payment === 100, "the bill was not saved");

    step = "forecast";
    const forecast = () => page.locator("#hsa-forecast-number").innerText();
    expect(await forecast() === "$2,580", "a year ahead says " + await forecast());
    await page.click('[data-hsa-months="1"]');
    expect(await forecast() === "$1,530", "a month ahead says " + await forecast());
    await page.locator(".hsa-bars").focus();
    await page.keyboard.press("ArrowRight");
    expect(await page.getAttribute(".hsa-bars", "aria-valuenow") === "2", "the arrow key did not move the month");
    const bars = await page.locator(".hsa-bars").boundingBox();
    await page.mouse.move(bars.x + 5, bars.y + 50);
    await page.mouse.down();
    await page.mouse.move(bars.x + bars.width - 5, bars.y + 50, { steps: 6 });
    await page.mouse.up();
    expect(await page.getAttribute(".hsa-bars", "aria-valuenow") === "12", "sliding across the bars did not move the month");
    await page.click("[data-hsa-projection]");
    expect((await savedHsa()).projection_includes_listed === false && await forecast() === "$2,160", "the list switch did not change the forecast");
    await page.click("[data-hsa-math]");
    await page.locator("#hsa-math").getByText("Weekly deposits").waitFor();

    step = "adding";
    await page.click("#page-hsa .hsa-main-button");
    await page.click("[data-setup-sheet-save]");
    expect(await page.locator(".editor-error").isVisible(), "an empty sheet was saved");
    await page.click('[data-chip-value="out"]');
    await page.fill("#setup-sheet-amount", "60");
    await page.click("[data-sheet-quick]:text('Tomorrow')");
    await page.click("[data-sheet-quick]:text('Dentist')");
    await saveSheet();
    const added = (await savedHsa()).expected_items[3];
    expect(added && added.date === "2026-06-16" && added.amount === 60 && added.kind === "out" && added.label === "Dentist", "saved " + JSON.stringify(added));

    step = "holding a row";
    const phone = await context.newCDPSession(page);
    const touch = (type, x, y) => phone.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const middleOf = async (position) => { const row = page.locator(`#page-hsa [data-item-hold="hsa:${position}"]`); await row.scrollIntoViewIfNeeded(); const box = await row.boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    await page.waitForTimeout(700);
    const [holdX, holdY] = await middleOf(3);
    await touch("touchStart", holdX, holdY);
    await page.waitForTimeout(700);
    await touch("touchEnd");
    await page.locator("#setup-sheet-amount").waitFor();
    step = "deleting from the sheet";
    await page.click("[data-setup-sheet-extra]");
    await page.click(".date-cover [data-choice='0']");
    await page.waitForFunction(() => loadSettings().hsa.expected_items.length === 3);

    step = "swiping to delete";
    await page.waitForTimeout(500);
    const [swipeX, swipeY] = await middleOf(1);
    await touch("touchStart", swipeX, swipeY);
    for (const moved of [20, 50, 90, 110]) await touch("touchMove", swipeX - moved, swipeY);
    await touch("touchEnd");
    await page.click('#page-hsa [data-item-hold="hsa:1"].swiped .swipe-delete');
    await page.waitForFunction(() => loadSettings().hsa.expected_items.length === 2);
    expect((await savedHsa()).expected_items.every((item) => item.label !== "Sample visit"), "the wrong item was deleted");

    step = "past items and Customize";
    await page.click("[data-hsa-see-all]");
    await page.getByText("Past visit").waitFor();
    await page.click('[data-customize-page="hsa"]');
    await page.locator(".date-cover").getByText("Where it's heading").waitFor();
    await page.evaluate(() => { document.querySelector(".date-cover").click(); const changed = loadSettings(); changed.page_layouts = { hsa: { order: ["money", "balance", "projection"], hidden: ["projection"] } }; saveSettings(changed); showEverything(); });
    await page.waitForFunction(() => document.querySelector("#page-hsa > [data-page-block]").dataset.pageBlock === "money" && document.querySelector('#page-hsa > [data-page-block="projection"]').hidden);

    step = "nothing filled in";
    await page.evaluate(() => { const changed = loadSettings(); delete changed.hsa; delete changed.page_layouts; saveSettings(changed); showEverything(); });
    await page.click("#page-hsa .hsa-empty .hsa-main-button");
    await page.fill("#setup-sheet-balance", "75");
    await saveSheet();
    expect((await savedHsa()).balance === 75, "the first balance was not saved");
  } catch (error) { report(String(error.message || error).split("\n").slice(0, 3).join(" ")); }
  await context.close();
  return problems;
}

module.exports = { runHsaTab };
