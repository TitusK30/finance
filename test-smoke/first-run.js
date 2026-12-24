// A brand-new empty app through its whole first set-up in headless Chrome: the app and the REAL relay code on one address (as the
// Deploy button makes it), with a pretend Plaid and made-up households. No typing is allowed on the way.
// Run: node test-smoke/first-run.js   (SHOTS=/some/folder also saves a picture of every step, SHOT_HOME=name picks the household)
const fs = require("fs");
const http = require("http");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");
const { practice, unseen, TODAY } = require("../test-public/bank-corpus.js");
const { late } = require("../test-public/late-households.js");

const repoFolder = path.join(__dirname, "..");
const shotsFolder = process.env.SHOTS;
const CONTENT_TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const HOSTED_PAGE = "https://secure.plaid.example.test/hl/sample";

function pretendD1() {
  const database = new DatabaseSync(":memory:");
  const statement = (sql, values = []) => ({ bind: (...bound) => statement(sql, bound), all: async () => ({ results: database.prepare(sql).all(...values) }), first: async () => database.prepare(sql).get(...values) || null, run: async () => { database.prepare(sql).run(...values); return {}; } });
  return { prepare: (sql) => statement(sql), batch: async (list) => { for (const one of list) await one.run(); } };
}
function pretendKv() {
  const stored = new Map();
  return { stored, get: async (key) => stored.get(key) ?? null, put: async (key, text) => { stored.set(key, text); }, delete: async (key) => { stored.delete(key); },
    list: async ({ prefix }) => ({ keys: [...stored.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }) };
}

// Plaid for one made-up household: one login that holds every account.
function pretendPlaid(home) {
  const world = { isLinked: false, links: 0, syncs: 0 };
  const balances = (account) => ({ current: account.current, available: account.available, limit: account.limit });
  const accounts = home.accounts.map((account) => ({ account_id: account.account_id, name: account.name, official_name: null, mask: account.mask, type: account.type, subtype: account.subtype, balances: balances(account) }));
  const monthAgo = new Date(Date.parse(TODAY) - 30 * 86400000).toISOString().slice(0, 10);
  world.answer = (route, body) => ({
    "/link/token/create": () => ({ link_token: `link-sandbox-11111111-2222-3333-4444-55555555555${(world.links += 1) % 10}`, hosted_link_url: HOSTED_PAGE }),
    "/link/token/get": () => ({ link_sessions: world.isLinked && body.link_token.endsWith("1") ? [{ finished_at: "2026-10-20T16:00:00Z", results: { item_add_results: [{ public_token: "public-sample", institution: { name: "Sample Bank", institution_id: "ins_1" }, accounts: accounts.map(({ mask, subtype }) => ({ mask, subtype })) }] } }] : [] }),
    "/item/public_token/exchange": () => ({ access_token: "access-sample", item_id: "item-sample" }),
    "/accounts/get": () => ({ accounts }), "/accounts/balance/get": () => ({ accounts }),
    "/institutions/get_by_id": () => ({ institution: { name: "Sample Bank", logo: null } }),
    "/liabilities/get": () => ({ liabilities: {
      credit: home.accounts.filter((account) => account.type === "credit").map((account) => ({ account_id: account.account_id, last_statement_balance: account.statement_balance, last_statement_issue_date: account.statement_issue_date, next_payment_due_date: account.next_due_date })),
      mortgage: home.accounts.filter((account) => account.subtype === "mortgage").map((account) => ({ account_id: account.account_id, interest_rate: { percentage: account.loan_rate_percent }, next_monthly_payment: account.loan_payment, next_payment_due_date: account.next_due_date })) } }),
    // The last month first, the rest on the next ask: this is how Plaid fills a new login.
    "/transactions/sync": () => {
      world.syncs += 1;
      const lines = !body.cursor ? home.transactions.filter((transaction) => transaction.date >= monthAgo) : body.cursor === "c-1" ? home.transactions.filter((transaction) => transaction.date < monthAgo) : [];
      return { added: lines, modified: [], removed: [], accounts, has_more: false, next_cursor: body.cursor ? "c-2" : "c-1", transactions_update_status: body.cursor ? "HISTORICAL_UPDATE_COMPLETE" : "INITIAL_UPDATE_COMPLETE" };
    },
  }[route] || (() => ({})))();
  return world;
}

async function serveAppAndRelay(relay, env) {
  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const filePath = path.join(repoFolder, pathname === "/" ? "index.html" : pathname);
    if (filePath.startsWith(repoFolder) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) { response.writeHead(200, { "content-type": CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream" }); response.end(fs.readFileSync(filePath)); return; }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const answer = await relay.fetch(new Request("https://finance.sample.example.test" + request.url, { method: request.method, headers: request.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env, { waitUntil() {} });
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

async function runHousehold(browser, relay, home, { takesShots = false, breaksFirst = false } = {}) {
  const problems = [];
  const env = { TOKENS: pretendKv(), PUSH_DB: pretendD1(), PLAID_CLIENT_ID: "c".repeat(24), PLAID_SECRET: breaksFirst ? "" : "s".repeat(30), PLAID_ENV: "production" };
  const plaid = pretendPlaid(home);
  global.fetch = async (address, options) => Response.json(plaid.answer(new URL(address).pathname, JSON.parse(options.body)));
  const server = await serveAppAndRelay(relay, env);
  const address = `http://localhost:${server.address().port}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: takesShots ? 2 : 1, hasTouch: true, reducedMotion: "reduce", timezoneId: "America/New_York" });
  const page = await context.newPage();
  let step = "opening";
  const report = (text) => problems.push(`[${home.name}, ${step}] ${text}`);
  const expect = (isTrue, text) => { if (!isTrue) report(text); };
  let shotNumber = 0;
  const shot = async (name, target = page) => { if (takesShots && shotsFolder) { await target.waitForTimeout(500); await target.screenshot({ path: path.join(shotsFolder, `${String((shotNumber += 1)).padStart(2, "0")}-${name}.png`) }); } };
  page.on("pageerror", (error) => report("page error: " + (error.stack || error)));
  page.on("console", (message) => { if (message.type() === "error") report("console error: " + message.text()); });
  page.on("dialog", (dialog) => { report("a browser pop-up opened: " + dialog.message()); dialog.dismiss(); });
  await page.clock.setFixedTime(new Date(TODAY + "T16:00:00Z"));
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url === HOSTED_PAGE) return route.fulfill({ contentType: "text/html", body: "<h1>Plaid's page</h1>" });
    return url.startsWith(address) || url.startsWith("data:") ? route.continue() : route.abort();
  });
  const at = (name) => page.waitForSelector(`[data-first-run-step="${name}"]`, { timeout: 30000 }).catch(async () => { throw new Error(`[${home.name}] never reached "${name}". On screen: ${await page.evaluate(() => (document.getElementById("first-run") || document.body).innerText + JSON.stringify(firstRun))} ${problems.join(" ")}`.slice(0, 1500)); });

  await page.goto(address + "/", { waitUntil: "load" });
  await shot("welcome");
  await page.click("#start-from-bank-button");
  if (breaksFirst) {
    step = "a Plaid key is missing";
    await at("missing");
    expect((await page.innerText("#first-run")).includes("PLAID_SECRET"), "it does not name the missing key");
    await shot("something-missing");
    env.PLAID_SECRET = "s".repeat(30);
    await page.click('[data-first-run="connect"]');
  }
  step = "link a bank";
  await at("link");
  await page.waitForSelector("a.first-run-link");
  await shot("link-your-bank");
  expect(await page.evaluate(() => localStorage.getItem("finance_relay_address")) === address, "the relay did not connect by itself");
  const [bankPage] = await Promise.all([context.waitForEvent("page"), page.click("a.first-run-link")]);
  plaid.isLinked = true;
  await bankPage.close();
  await page.waitForSelector('[data-first-run="read"]', { timeout: 15000 });
  expect((await page.innerText("#first-run")).includes("Sample Bank"), "the linked bank is not named");
  await shot("bank-linked");

  step = "reading the bank";
  await page.click('[data-first-run="read"]');
  await at("reading");
  await page.waitForTimeout(300);
  await shot("setting-you-up");
  await at("done");
  await shot("what-i-found");
  expect(plaid.syncs >= 2, "it did not wait for the older history");
  if (takesShots) { await page.locator("#first-run summary").last().click(); await shot("what-i-found-open"); }

  // The questions, if there are any: only what the bank left open.
  const questions = await page.evaluate(() => reviewItemsOf(loadSettings()).map((item) => item.title));
  expect(questions.length <= 4, "too many questions: " + questions.join(" / "));
  if (questions.length) {
    await page.click(".first-run-ask");
    await shot("is-this-right");
    for (let left = questions.length; left > 0; left -= 1) await page.locator(".review-card .is-main").first().click();
    expect(!(await page.locator(".first-run-ask").count()), "the questions did not go away");
  }
  step = "every tab afterwards";
  await page.click('[data-first-run="finish"]');
  expect(!(await page.locator("#first-run").count()), "the set-up did not close");
  for (const pageName of await page.evaluate(() => PAGE_NAMES)) {
    step = `the ${pageName} tab`;
    await page.evaluate((name) => (name === "setup" ? openSetupPage() : showPage(name)), pageName);
    await page.waitForTimeout(60);
    const text = await page.locator("#page-" + pageName).innerText();
    expect(text.trim().length > 30, "it looks blank");
    expect(!/NaN|undefined|null|Infinity|\[object/.test(text), "it shows a broken value: " + (text.match(/.{0,30}(NaN|undefined|null|Infinity|\[object).{0,30}/) || [])[0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "it is wider than the screen");
    if (takesShots || process.env.ALL_TABS) await shot(`${process.env.ALL_TABS ? home.name + "-" : ""}tab-${pageName}`);
  }
  step = "a second refresh and a reopened app";
  const before = await page.evaluate(() => { const settings = loadSettings(); return JSON.stringify([settings.paycheck.usual_take_home_amount, settings.monthly_bills_paid_from_checking.length, settings.subscriptions_charged_to_cards.length]); });
  const said = await page.evaluate(async () => { await refreshFromBank(); return document.getElementById("refresh-note").textContent; });
  expect(/^Updated at /.test(said) && !/Problems|Skipped/.test(said), "refresh said: " + said);
  await page.reload({ waitUntil: "load" });
  expect(await page.locator("#setup").isHidden(), "the welcome card came back");
  expect(await page.evaluate(() => { const settings = loadSettings(); return JSON.stringify([settings.paycheck.usual_take_home_amount, settings.monthly_bills_paid_from_checking.length, settings.subscriptions_charged_to_cards.length]); }) === before, "a refresh changed the set-up");
  await context.close();
  server.close();
  return problems;
}

// The other ways in: Safari on an iPhone, a relay someone already locked, and the app on a website without a relay.
async function runOtherDoors(browser, relay) {
  const problems = [];
  const env = { TOKENS: pretendKv(), PUSH_DB: pretendD1(), PLAID_CLIENT_ID: "c", PLAID_SECRET: "s", APP_KEY: "sample-own-key" };
  global.fetch = async () => Response.json({ link_token: "link-sandbox-11111111-2222-3333-4444-555555555555", hosted_link_url: HOSTED_PAGE });
  const server = await serveAppAndRelay(relay, env);
  const address = `http://localhost:${server.address().port}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push("other doors: " + error));
  const shot = async (name) => { if (shotsFolder) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(shotsFolder, `other-${name}.png`) }); } };
  await page.addInitScript(() => { if (sessionStorage.getItem("looksLikeSafari")) { Object.defineProperty(navigator, "standalone", { value: false }); Object.defineProperty(navigator, "userAgent", { value: "iPhone" }); Object.defineProperty(navigator, "maxTouchPoints", { value: 5 }); } });
  await page.goto(address + "/");
  await page.evaluate(() => sessionStorage.setItem("looksLikeSafari", "yes"));
  await page.reload();
  await page.click("#start-from-bank-button");
  await page.waitForSelector('[data-first-run-step="homescreen"]');
  await shot("add-to-home-screen");
  await page.click('[data-first-run="browser"]');
  await page.waitForSelector('[data-first-run-step="key"]'); // this relay has its own APP_KEY, so it is never claimed
  await page.fill("#first-run-key", "wrong");
  await page.click('[data-first-run="usekey"]');
  await page.waitForSelector("#first-run .editor-error");
  await shot("paste-your-key");
  if (await page.evaluate(() => localStorage.getItem("finance_relay_address"))) problems.push("other doors: a wrong key was kept");
  await page.fill("#first-run-key", "sample-own-key");
  await page.click('[data-first-run="usekey"]');
  await page.waitForSelector('[data-first-run-step="link"]');
  await page.click('[data-first-run="exit"]');
  if (!(await page.locator("#setup").isVisible())) problems.push("other doors: Exit did not go back to the welcome card");
  await page.evaluate(() => localStorage.clear());
  await page.route("**/hello", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" }));
  await page.reload();
  await page.click("#start-from-bank-button");
  await page.click('[data-first-run="browser"]');
  await page.waitForSelector('[data-first-run-step="address"]');
  await shot("no-relay-here");
  await context.close();
  server.close();
  return problems;
}

(async () => {
  if (shotsFolder) fs.mkdirSync(shotsFolder, { recursive: true });
  const relay = (await import(pathToFileURL(path.join(repoFolder, "relay/worker.mjs")))).default;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const homes = Object.fromEntries([...practice, ...unseen, ...late].map((home) => [home.name, home]));
  const problems = await runHousehold(browser, relay, homes[process.env.SHOT_HOME || "semimonthly-homeowner"], { takesShots: true });
  for (const name of ["family-two-years", "credit-only", "savings-only", "thirty-days", "gig-worker", "saver-investor", "unseen-newlyweds", "late-parents"]) problems.push(...await runHousehold(browser, relay, homes[name], { breaksFirst: name === "credit-only" }));
  problems.push(...await runOtherDoors(browser, relay));
  await browser.close();
  for (const problem of problems) console.error("FAIL " + problem);
  if (problems.length) process.exit(1);
  console.log("First set-up OK: 9 made-up households from an empty app to every tab, with no typing, plus the other ways in.");
})();
