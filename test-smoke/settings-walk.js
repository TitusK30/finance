// Settings, tapped through the way a person does: every page behind its buttons, Back by button and by swipe, every
// pop-up opened and closed, both switches. Run by smoke.js twice: with motion and with "reduce motion" on.

// Opened from the page it lives on: [Settings page, button, what the pop-up says].
const SHEETS_BEHIND_BUTTONS = [
  ["bank", "#connect-relay-button", "Connect your relay"], ["bank", "#linked-logins-button", "Linked bank logins"],
  ["look", "#theme-button", "Theme"], ["look", "#menu-pages-button", "Customize"],
  ["alerts", "#notification-center-button", "Notifications"], ["alerts", "#push-settings-button", "Phone notifications"],
  ["backups", "#export-backup-button", "Back up everything"], ["backups", "#restore-backup-button", "Restore or check a backup"],
];
// Everything Settings could do before it was split into pages must still be somewhere in it.
const CONTROLS_THAT_MUST_EXIST = ["refresh-button", "connect-relay-button", "linked-logins-button", "live-balances-button", "sync-button", "sync-now-button", "show-accounts-button", "copy-app-key-button", "undo-refresh-button",
  "open-setup-button", "theme-button", "menu-pages-button", "notification-center-button", "push-settings-button", "set-pin-button", "remove-pin-button", "export-backup-button", "relay-restore-button", "restore-backup-button",
  "undo-restore-button", "export-history-button", "history-file-input", "settings-file-input", "update-app-button"];

async function walkSettings(openApp, relayAddress, reducedMotion) {
  const problems = [];
  let step = "opening the app";
  const report = (text) => problems.push(`[settings, motion ${reducedMotion}, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const { context, page } = await openApp(report);
  await page.evaluate((address) => { localStorage.setItem("finance_relay_address", address); localStorage.setItem("finance_relay_key", "sample-key"); localStorage.setItem("finance_auto_setup_ms", "1"); }, relayAddress);
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => /^Updated at /.test(document.getElementById("refresh-note").textContent));

  const slideIsOver = () => page.waitForFunction(() => !document.querySelector(".page-picture"));
  const sheetsAreGone = () => page.waitForFunction(() => !document.querySelector(".date-cover"));
  const title = () => page.locator("#page-title").innerText();
  const goHome = async () => { await page.evaluate(() => showPage("settings")); await slideIsOver(); };
  const openPart = async (part) => { await goHome(); await page.click(`[data-settings-open="${part}"]`); await slideIsOver(); };
  // A finger on the glass, so gestures.js and settings-nav.js see real touches.
  const touchScreen = await context.newCDPSession(page);
  const swipe = async (from, to, steps = 8) => {
    const point = (part) => [{ x: from[0] + (to[0] - from[0]) * part, y: from[1] + (to[1] - from[1]) * part }];
    await touchScreen.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
    for (let moved = 1; moved <= steps; moved += 1) { await touchScreen.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(moved / steps) }); await page.waitForTimeout(16); }
    await touchScreen.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  step = "the old controls";
  const missing = await page.evaluate((ids) => ids.filter((id) => !document.querySelector(`#page-settings #${id}`)), CONTROLS_THAT_MUST_EXIST);
  expect(!missing.length, "gone from Settings: " + missing);

  const parts = await page.evaluate(() => Object.entries(SETTINGS_PARTS).map(([part, { title }]) => ({ part, title })));
  for (const { part, title: wantedTitle } of parts) {
    step = `the ${part} page`;
    await openPart(part);
    expect(await title() === wantedTitle, "the title says " + await title());
    expect(await page.locator(`[data-settings-part="${part}"]`).isVisible() && await page.locator("[data-settings-part]:visible").count() === 1, "it is not the only page on screen");
    expect(!/undefined|NaN|null|\[object/.test(await page.locator("#page-settings").innerText()), "it shows a broken value");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "it is wider than the screen");
    const small = await page.evaluate(() => [...document.querySelectorAll("#page-settings :is(button, a, summary, label)")].filter((control) => control.offsetParent && control.getBoundingClientRect().height < 44).map((control) => control.id || control.textContent.trim()));
    expect(!small.length, "too small to tap: " + small);
    for (const summary of await page.locator(`[data-settings-part="${part}"] summary`).all()) {
      const isOpen = () => summary.evaluate((element) => element.parentElement.open);
      await summary.click();
      expect(await isOpen(), "a list did not open");
      await page.waitForTimeout(350);
      await summary.click();
      await page.waitForTimeout(350);
      expect(!(await isOpen()), "a list did not close");
    }
    await page.click("#back-button");
    await slideIsOver();
    expect(await title() === "Settings" && await page.locator("#menu-button").isVisible(), "Back did not go to the Settings home");
  }

  step = "the Set up buttons";
  await goHome();
  await page.click("#open-setup-button");
  await slideIsOver();
  const setupParts = await page.evaluate(() => Object.entries(SETUP_PARTS).map(([part, { title }]) => ({ part, title })));
  for (const { part, title: wantedTitle } of setupParts) {
    step = `the Set up page ${part}`;
    await page.click(`[data-setup-part="${part}"]`);
    await slideIsOver();
    expect(await title() === wantedTitle, "the title says " + await title());
    expect(!/undefined|NaN|null|\[object/.test(await page.locator("#page-setup").innerText()), "it shows a broken value");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "it is wider than the screen");
    await page.evaluate(() => document.querySelectorAll("#page-setup details").forEach((list) => { list.open = true; }));
    // Every row and every item opens its pop-up, and closing it leaves you on the same page.
    const openers = await page.evaluate(() => [...document.querySelectorAll("#page-setup [data-setup-open]")].map((row) => row.dataset.setupOpen).filter((key) => key !== "timeoff"));
    for (const opener of openers) {
      await page.locator(`#page-setup [data-setup-open="${opener}"]`).first().click();
      expect(await page.locator("body > .date-cover").count() === 1, opener + " opened nothing");
      await page.mouse.click(195, 8);
      await sheetsAreGone();
    }
    expect(await title() === wantedTitle, "closing a pop-up left the page");
    await page.click("#back-button");
    await slideIsOver();
    expect(await title() === "Set up", "Back did not go to Set up");
  }
  step = "deleting with a tap and with a swipe";
  await page.evaluate(() => { const settings = loadSettings(); settings.merchant_rules = [{ text: "sample one", category: "GROCERIES" }, { text: "sample two", category: "GROCERIES" }]; saveSettings(settings); openSetupSections.add("rules"); showEverything(); });
  await page.click('[data-setup-part="charges"]');
  await slideIsOver();
  await page.click('[data-setup-open="rule:0"]');
  await page.click("[data-setup-sheet-extra]");
  await sheetsAreGone();
  expect(await page.evaluate(() => loadSettings().merchant_rules.map((rule) => rule.text).join()) === "sample two", "Delete in the pop-up did not delete that rule");
  const row = await page.locator('[data-setup-open="rule:0"]').boundingBox();
  await swipe([row.x + 260, row.y + 20], [row.x + 120, row.y + 22]);
  await page.click(".swiped .swipe-delete");
  expect(await page.evaluate(() => loadSettings().merchant_rules.length) === 0 && await title() === "Charge rules", "the swipe did not delete the rule, or left the page");
  await page.click("#back-button");
  await slideIsOver();
  await page.click("#back-button");
  await slideIsOver();
  expect(await title() === "Settings", "Back from Set up did not go to Settings");

  step = "quick taps while pages slide";
  await page.evaluate(() => { openSettingsPart("bank"); goBackInSettings(); openSettingsPart("look"); goBackInSettings(); openSettingsPart("lock"); });
  await slideIsOver();
  expect(await title() === "Security" && await page.locator("[data-settings-part]:visible").count() === 1 && !(await page.evaluate(() => document.documentElement.classList.contains("is-sliding"))), "the pages got mixed up");

  step = "swipe from the edge";
  await openPart("bank");
  await swipe([5, 400], [70, 402], 14);
  await page.waitForTimeout(500);
  if (reducedMotion !== "reduce") expect(await title() === "Bank and sync", "a short swipe went back anyway");
  await openPart("bank");
  await swipe([5, 400], [320, 410]);
  await slideIsOver();
  expect(await title() === "Settings" && !(await page.evaluate(() => document.getElementById("side-menu").classList.contains("open"))), "a long swipe did not go back, or opened the menu");
  await swipe([5, 400], [200, 405]);
  expect(await page.evaluate(() => document.getElementById("side-menu").classList.contains("open")), "on the Settings home the swipe no longer opens the menu");
  await page.evaluate(() => setMenuOpen(false));

  for (const [part, button, words] of SHEETS_BEHIND_BUTTONS) {
    step = `the pop-up behind ${button}`;
    await openPart(part);
    await page.click(button);
    expect((await page.locator("body > .date-cover").last().innerText()).includes(words), "it does not say " + words);
    await page.mouse.click(195, 8); // the dimmed page above it
    await sheetsAreGone();
    await page.waitForFunction(() => !document.documentElement.classList.contains("sheet-open"));
  }

  step = "pulling a pop-up down";
  await openPart("look");
  await page.click("#theme-button");
  await page.waitForTimeout(500);
  const top = await page.evaluate(() => document.querySelector(".date-box").getBoundingClientRect().top);
  await swipe([195, top + 14], [195, top + 40]);
  await page.waitForTimeout(300);
  expect(await page.locator("body > .date-cover").count() === 1, "a short pull closed it");
  await swipe([195, top + 14], [195, top + 220]);
  await sheetsAreGone();

  step = "the two switches";
  await openPart("bank");
  for (const button of ["#live-balances-button", "#sync-button"]) {
    const isOn = () => page.locator(button).getAttribute("aria-checked");
    const before = await isOn();
    await page.click(button);
    expect(await isOn() !== before, button + " did not switch");
    await page.click(button);
    expect(await isOn() === before, button + " did not switch back");
  }

  step = "the button on the home card";
  await goHome();
  await page.evaluate(() => { document.getElementById("refresh-note").textContent = ""; });
  await page.click('[data-settings-now="refresh-button"]');
  await page.waitForFunction(() => /^Updated at /.test(document.getElementById("refresh-note").textContent)).catch(() => report("Refresh did nothing"));

  await context.close();
  return problems;
}

module.exports = { walkSettings };
