// The Theme sheet and the editor, tapped through the way a person does: pick, change, fix, save, rename, copy, delete, a separate
// theme for light, and that all of it is still there after a reload. Run by smoke.js on a small phone and on a normal one.
async function walkThemes(openApp, size) {
  const problems = [];
  let step = "opening the app";
  const report = (text) => problems.push(`[themes, ${size.width}x${size.height}, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  const { context, page } = await openApp(report);
  await page.setViewportSize(size);
  const token = (name) => page.evaluate((wanted) => document.documentElement.style.getPropertyValue(wanted), name);
  const savedTheme = () => page.evaluate(() => ({ theme: loadSettings().theme || {}, mine: loadSettings().my_themes || [] }));
  const toastSays = (text) => page.waitForFunction((wanted) => document.getElementById("toast").textContent.includes(wanted), text, { timeout: 4000 }).catch(async () => report(`expected the toast "${text}", got "${await page.locator("#toast").textContent()}"`));
  const sheet = (selector) => page.locator(`body > .date-cover ${selector}`).last();
  const typeName = async (name) => { await page.fill("#setup-sheet-name", name); await page.click("[data-setup-sheet-save]"); };
  const openEditor = async () => { await sheet("[data-theme-edit]").click(); await page.waitForSelector(".theme-editor"); };
  const shot = async (name) => { if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${size.width}.png` }); } };

  const defaultLook = await page.evaluate(() => document.documentElement.getAttribute("style").replace(/--keyboard-height: [^;]*;/, "").trim());
  step = "picking a theme";
  await page.evaluate(() => { showPage("home"); openThemeSheet(); });
  const homeText = await page.evaluate(() => document.getElementById("page-home").innerText);
  await shot("picker");
  await sheet('[data-theme-pick="ocean"]').click();
  await toastSays("Theme: Ocean.");
  expect(await token("--page-background") === "#06141f", "Ocean did not come on");
  await sheet('[data-theme-pick="ledger"]').click();
  await toastSays("Theme: Ledger.");
  expect(await page.evaluate(() => document.documentElement.dataset.icons) === "line", "a formal theme has no line icons");
  await sheet('[data-theme-mode="light"]').click();
  await toastSays("Theme: Light.");
  await sheet('[data-theme-mode="dark"]').click();
  await sheet('[data-theme-pick="midnight"]').click();
  await toastSays("Theme: Midnight.");
  expect(await page.evaluate(() => document.documentElement.getAttribute("style").replace(/--keyboard-height: [^;]*;/, "").trim()) === defaultLook, "Midnight again is not the look the phone started with");
  expect(await page.evaluate(() => document.getElementById("page-home").innerText) === homeText, "the emojis did not all come back");

  step = "changing colors";
  await openEditor();
  await shot("editor");
  await page.locator('.theme-editor [data-theme-color^="background:"]').nth(5).click();
  expect((await savedTheme()).theme.changes.dark.background === "#0b150f", "the background was not saved");
  await page.evaluate(() => { const input = document.querySelector('.theme-editor [data-theme-slider="text:l"]') || (document.querySelector('.theme-editor [data-theme-picker="text"]').click(), document.querySelector('.theme-editor [data-theme-slider="text:l"]')); input.value = 20; input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(await sheet("[data-theme-fix]").isVisible(), "dark letters on a dark page gave no warning");
  await shot("warning");
  await sheet("[data-theme-fix]").click();
  await toastSays("Fixed.");
  expect(await page.evaluate(() => contrastProblems(lookOfHalf(loadSettings(), "dark")).length) === 0 && await sheet("[data-theme-fix]").count() === 0, "Fix it for me left something unreadable");

  step = "changing shapes";
  await sheet('[data-theme-part="shape"]').click();
  await sheet('[data-theme-look="corners"][data-value="square"]').click();
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#page-home .tile")).borderRadius) === "0px", "the corners are not square");
  await sheet('[data-theme-look="corners"][data-value="round"]').click();
  await sheet('[data-theme-look="density"][data-value="roomy"]').click();
  await shot("shape");
  await sheet('[data-theme-part="letters"]').click();
  await sheet('[data-theme-look="text_size"][data-value="large"]').click();
  await sheet('[data-theme-look="icons"][data-value="line"]').click();
  await sheet('[data-theme-part="advanced"]').click();
  await sheet('[data-theme-code="good"]').fill("12zz");
  await sheet('[data-theme-code="good"]').press("Tab");
  await toastSays("A color code looks like");
  await sheet('[data-theme-code="good"]').fill("88ff88");
  await sheet('[data-theme-code="good"]').press("Tab");
  expect(await token("--good") === "#88ff88", "the typed color did not come on");
  await shot("advanced");

  step = "saving under a name";
  await sheet("[data-theme-save-new]").click();
  await typeName("Evening <b>");
  await toastSays("Saved: Evening <b>.");
  expect((await sheet(".theme-editor-title").innerText()).includes("Evening <b>"), "the new name is not shown as typed");
  await sheet('[data-theme-part="light"]').click();
  await sheet('[data-theme-look="glow"][data-value="strong"]').click();
  await sheet("[data-theme-save-into]").click();
  await toastSays("Theme saved.");
  await page.locator(".theme-editor [data-theme-done]").click();
  await shot("mine");
  const wornBefore = await page.evaluate(() => document.documentElement.getAttribute("style").replace(/--keyboard-height: [^;]*;/, "").trim());
  await page.reload({ waitUntil: "load" });
  expect(await page.evaluate(() => document.documentElement.getAttribute("style").replace(/--keyboard-height: [^;]*;/, "").trim()) === wornBefore, "the saved theme looks different after a reload");

  step = "your own themes";
  await page.evaluate(() => openThemeSheet());
  await sheet("[data-theme-mine]").click();
  await page.locator(".choice-button", { hasText: "Rename" }).click();
  await typeName("Late evening");
  await toastSays("Renamed");
  await sheet("[data-theme-mine]").click();
  await page.locator(".choice-button", { hasText: "Duplicate" }).click();
  await toastSays("Copied.");
  expect((await savedTheme()).mine.length === 2, "there is no copy");
  await page.evaluate(() => document.querySelectorAll("[data-remove-theme]")[0].click()); // what the swipe's Delete presses
  await page.locator(".choice-button", { hasText: "Delete it" }).click();
  await toastSays("deleted.");
  const afterDelete = await savedTheme();
  expect(afterDelete.mine.length === 1 && !afterDelete.theme.name, "deleting the theme in use did not go back to the one it came from");

  step = "changes without a name";
  await openEditor();
  await page.locator('.theme-editor [data-theme-color^="accent:"]').nth(3).click();
  await page.locator(".theme-editor [data-theme-done]").click();
  await sheet('[data-theme-pick="rose"]').click();
  await page.locator(".choice-button", { hasText: "Leave them behind" }).click();
  await toastSays("Theme: Rose.");
  expect(!(await savedTheme()).theme.changes, "the changes were not left behind");
  await openEditor();
  await page.locator('.theme-editor [data-theme-color^="accent:"]').nth(3).click();
  await sheet("[data-theme-reset]").click();
  await toastSays("Back to how it was.");
  expect(!(await savedTheme()).theme.changes, "Reset left something");
  await page.locator(".theme-editor [data-theme-done]").click();

  step = "a theme of its own for light";
  await sheet('[data-theme-mode="auto"]').click();
  await sheet("[data-theme-for-light]").click();
  await sheet('[data-theme-pick="sand"]').click();
  await toastSays("Theme: Sand.");
  await sheet("[data-theme-back]").click();
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--page-background") === "#f5eee2", null, { timeout: 3000 }).catch(() => report("Sand did not come on in light"));
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--page-background") === "#190f14", null, { timeout: 3000 }).catch(() => report("Rose did not come back in dark"));

  step = "tapping during the fade";
  const before = Date.now();
  for (const name of ["ocean", "candy", "mono", "forest"]) await sheet(`[data-theme-pick="${name}"]`).click();
  expect(Date.now() - before < 4000, `four taps took ${Date.now() - before} ms`);
  await toastSays("Theme: Forest.");
  await page.waitForFunction(() => !document.documentElement.classList.contains("is-changing-theme"), null, { timeout: 2000 }).catch(() => report("the fade never ends"));
  step = "sizes";
  for (const small of await page.evaluate(() => [...document.querySelectorAll(".theme-sheet button")].filter((button) => button.checkVisibility()).map((button) => ({ words: button.textContent.trim().slice(0, 20), box: button.getBoundingClientRect() })).filter(({ box }) => box.width < 43.5 || box.height < 43.5).map(({ words }) => words))) report(`"${small}" is smaller than 44 px`);
  await context.close();
  return problems;
}
module.exports = { walkThemes };
