// The relay's first set-up routes, with made-up data: a pretend Plaid, and SQLite standing in for Cloudflare D1.
const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const { pathToFileURL } = require("url");
const relayReady = import(pathToFileURL(path.join(__dirname, "../relay/worker.mjs")));

function pretendD1() {
  const database = new DatabaseSync(":memory:");
  const statement = (sql, values = []) => ({
    bind: (...bound) => statement(sql, bound), all: async () => ({ results: database.prepare(sql).all(...values) }),
    first: async () => database.prepare(sql).get(...values) || null, run: async () => { database.prepare(sql).run(...values); return {}; },
  });
  return { prepare: (sql) => statement(sql) };
}
function pretendKv() {
  const stored = new Map();
  return { stored, get: async (key) => stored.get(key) ?? null, put: async (key, text) => { stored.set(key, text); }, delete: async (key) => { stored.delete(key); },
    list: async ({ prefix }) => ({ keys: [...stored.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }) };
}
const KEY_ONE = "1".repeat(48), KEY_TWO = "2".repeat(48), LINK_TOKEN = "link-sandbox-11111111-2222-3333-4444-555555555555";

async function makeWorld(t, more = {}) {
  const relay = (await relayReady).default;
  const world = { env: { TOKENS: pretendKv(), PUSH_DB: pretendD1(), PLAID_CLIENT_ID: "c".repeat(24), PLAID_SECRET: "s".repeat(30), PLAID_ENV: "sandbox", ...more }, plaid: {}, calls: [] };
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (address, options) => {
    const route = new URL(address).pathname, body = JSON.parse(options.body);
    world.calls.push({ route, body });
    return Response.json(world.plaid[route] ? world.plaid[route](body) : {});
  });
  world.ask = async (route, { key, body } = {}) => {
    const response = await relay.fetch(new Request("https://relay.example.test" + route, { method: body ? "POST" : "GET", headers: key ? { "x-finance-key": key } : {}, body: body && JSON.stringify(body) }), world.env, { waitUntil() {} });
    return { status: response.status, ...(await response.json()) };
  };
  return world;
}

test("the first phone locks a new relay, and nobody else can", async (t) => {
  const world = await makeWorld(t);
  assert.deepEqual(await world.ask("/hello"), { status: 200, finance_relay: true, missing: [], can_claim: true });
  assert.equal((await world.ask("/version", { key: KEY_ONE })).error, "APP_KEY_NOT_SET");
  assert.equal((await world.ask("/claim", { body: { app_key: "short" } })).status, 400);
  assert.equal((await world.ask("/claim", { body: { app_key: KEY_ONE } })).ok, true);
  assert.equal((await world.ask("/claim", { body: { app_key: KEY_ONE } })).ok, true, "asking again with the same key is fine");
  assert.deepEqual(await world.ask("/claim", { body: { app_key: KEY_TWO } }), { status: 409, error: "ALREADY_LOCKED" });
  assert.equal((await world.ask("/version", { key: KEY_ONE })).relay_version, 2);
  assert.equal((await world.ask("/version", { key: KEY_TWO })).error, "WRONG_KEY");
  assert.equal((await world.ask("/version")).error, "WRONG_KEY");
  assert.equal((await world.ask("/hello")).can_claim, false);
  const kept = await world.env.PUSH_DB.prepare("SELECT key_hash FROM relay_key").first();
  assert.ok(!JSON.stringify(kept).includes(KEY_ONE), "only a hash is kept");
});

test("two phones claiming at once: exactly one wins", async (t) => {
  const world = await makeWorld(t);
  const answers = await Promise.all([KEY_ONE, KEY_TWO].map((app_key) => world.ask("/claim", { body: { app_key } })));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409]);
});

test("a relay with an APP_KEY secret works as before and can never be claimed", async (t) => {
  const world = await makeWorld(t, { APP_KEY: "my own key" });
  assert.equal((await world.ask("/hello")).can_claim, false);
  assert.equal((await world.ask("/claim", { body: { app_key: KEY_ONE } })).status, 409);
  assert.equal((await world.ask("/version", { key: "my own key" })).status, 200);
  assert.equal((await world.ask("/version", { key: KEY_ONE })).status, 401);
});

test("an APP_KEY secret added later replaces the first phone's key", async (t) => {
  const world = await makeWorld(t);
  await world.ask("/claim", { body: { app_key: KEY_ONE } });
  world.env.APP_KEY = "a new key";
  assert.equal((await world.ask("/version", { key: KEY_ONE })).status, 401);
  assert.equal((await world.ask("/version", { key: "a new key" })).status, 200);
});

test("a relay that lost its key but holds bank logins stays shut", async (t) => {
  const world = await makeWorld(t);
  world.env.TOKENS.stored.set("item:one", JSON.stringify({ access_token: "access-sample", label: "Sample Bank" }));
  assert.deepEqual(await world.ask("/hello"), { status: 200, finance_relay: true, missing: ["APP_KEY"], can_claim: false });
  assert.equal((await world.ask("/claim", { body: { app_key: KEY_ONE } })).status, 409);
  delete world.env.PUSH_DB;
  assert.equal((await world.ask("/claim", { body: { app_key: KEY_ONE } })).error, "APP_KEY_NOT_SET");
});

test("hello names what is missing, never a value", async (t) => {
  const world = await makeWorld(t, { PLAID_SECRET: "" });
  assert.deepEqual((await world.ask("/hello")).missing, ["PLAID_SECRET"]);
});

const session = (publicToken, mask, name = "Sample Bank") => ({ finished_at: "2026-01-01T00:00:00Z", results: { item_add_results: [{ public_token: publicToken, institution: { name, institution_id: "ins_1" }, accounts: [{ id: "a", mask, subtype: "checking" }] }] } });

test("hosted link: no redirect address, one exchange per bank, the bank names itself, no token leaves the relay", async (t) => {
  const world = await makeWorld(t, { APP_KEY: "k" });
  let sessions = [];
  world.plaid["/link/token/create"] = () => ({ link_token: LINK_TOKEN, hosted_link_url: "https://secure.plaid.com/hl/sample" });
  world.plaid["/link/token/get"] = () => ({ link_sessions: sessions });
  world.plaid["/item/public_token/exchange"] = (body) => ({ access_token: "access-" + body.public_token, item_id: "item-" + body.public_token });
  assert.equal((await world.ask("/link-start", { body: { kind: "bank" } })).status, 401, "needs the key");
  const started = await world.ask("/link-start", { key: "k", body: { kind: "bank" } });
  assert.equal(started.hosted_link_url, "https://secure.plaid.com/hl/sample");
  const request = world.calls[0].body;
  assert.equal(request.redirect_uri, undefined);
  assert.equal(request.webhook, "https://relay.example.test/plaid-webhook");
  assert.equal(request.transactions.days_requested, 730);
  const finish = () => world.ask("/link-finish", { key: "k", body: { link_token: LINK_TOKEN } });
  assert.deepEqual(await finish(), { status: 200, linked: [], is_finished: false });
  sessions = [session("one", "1111")];
  const first = await finish();
  assert.deepEqual(first, { status: 200, linked: [{ label: "Sample Bank", already_linked: false }], is_finished: true });
  await finish();
  assert.equal(world.calls.filter((call) => call.route === "/item/public_token/exchange").length, 1);
  assert.deepEqual((await world.ask("/logins", { key: "k" })).logins, [{ item_id: "item-one", label: "Sample Bank" }]);
  assert.ok(!JSON.stringify(first).includes("access-"));
  // The same accounts linked a second time are let go again, so nothing is counted twice.
  sessions = [session("one", "1111"), session("two", "1111")];
  assert.deepEqual((await finish()).linked.map((bank) => bank.already_linked), [false, true]);
  assert.deepEqual(world.calls.filter((call) => call.route === "/item/remove").map((call) => call.body.access_token), ["access-two"]);
  assert.equal((await world.ask("/logins", { key: "k" })).logins.length, 1);
  // A second person's login at the same bank that shares one account but brings another is kept.
  const shared = session("three", "1111");
  shared.results.item_add_results[0].accounts.push({ id: "b", mask: "2222", subtype: "credit card" });
  sessions = [...sessions, shared];
  assert.deepEqual((await finish()).linked.map((bank) => bank.already_linked), [false, true, false]);
  assert.equal((await world.ask("/link-finish", { key: "k", body: { link_token: "../nope" } })).error, "BAD_LINK_TOKEN");
});

test("the app hears whether a new login's history has arrived, and loans carry their rate", async (t) => {
  const world = await makeWorld(t, { APP_KEY: "k" });
  world.env.TOKENS.stored.set("item:one", JSON.stringify({ access_token: "access-sample", label: "Sample Bank" }));
  world.plaid["/transactions/sync"] = () => ({ added: [], modified: [], removed: [], accounts: [], has_more: false, next_cursor: "c", transactions_update_status: "INITIAL_UPDATE_COMPLETE" });
  world.plaid["/accounts/get"] = () => ({ accounts: [{ account_id: "loan-1", name: "Mortgage", type: "loan", subtype: "mortgage", balances: { current: 200000 } }] });
  world.plaid["/liabilities/get"] = () => ({ liabilities: { credit: null, mortgage: [{ account_id: "loan-1", interest_rate: { percentage: 6.1 }, next_monthly_payment: 1500, next_payment_due_date: "2026-02-01" }] } });
  assert.equal((await world.ask("/transactions", { key: "k", body: {} })).items[0].history_status, "INITIAL_UPDATE_COMPLETE");
  const [loan] = (await world.ask("/refresh", { key: "k" })).accounts;
  assert.deepEqual([loan.loan_rate_percent, loan.loan_payment, loan.next_due_date], [6.1, 1500, "2026-02-01"]);
  // The app can tell a balance asked from the bank just now from Plaid's saved copy, also when the live question fails.
  world.plaid["/accounts/balance/get"] = () => ({ accounts: [{ account_id: "checking-1", type: "depository", balances: { current: 10, available: 10, last_updated_datetime: "2026-02-01T10:00:00Z" } }] });
  const [live] = (await world.ask("/refresh?live=1", { key: "k" })).accounts;
  assert.deepEqual([loan.balance_is_live, loan.balance_updated_at, live.balance_is_live, live.balance_updated_at], [false, null, true, "2026-02-01T10:00:00Z"]);
});

test("opening /hello in a browser gives a plain checklist, and never a value", async (t) => {
  const world = await makeWorld(t, { PLAID_SECRET: undefined });
  const relay = (await relayReady).default;
  const response = await relay.fetch(new Request("https://relay.example.test/hello", { headers: { accept: "text/html,application/xhtml+xml" } }), world.env, { waitUntil() {} });
  const page = await response.text();
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(page, /Add a Secret named PLAID_SECRET/);
  assert.ok(!page.includes("c".repeat(24)));
  assert.equal((await world.ask("/hello")).finance_relay, true); // the app still gets the data form
});
