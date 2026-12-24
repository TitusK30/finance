// Tests for the relay's phone notifications with made-up data only: a pretend Plaid, a pretend push service, and a real SQLite
// database standing in for Cloudflare D1. Run: node --test test-public/*.test.js   (needs Node 22 or newer)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

// The relay is one file for pasting into Cloudflare, so its inner functions are only opened up here.
const INNER_NAMES = ["encryptForPhone", "base64UrlBytes", "base64UrlText", "localClock", "isQuietNow", "pickNewTransactions", "transactionsMessage", "isMoneyMovedBetweenOwnAccounts", "floorDip", "remindersFor", "cleanPushPreferences", "cleanPushSchedule"];
const relaySource = fs.readFileSync(path.join(__dirname, "../relay/worker.mjs"), "utf8") + `\nexport { ${INNER_NAMES.join(", ")} };`;
const relayReady = import("data:text/javascript;base64," + Buffer.from(relaySource).toString("base64"));

const APP_KEY = "sample-app-key";
const PHONE_A = { device_id: "phone-aaaaaaaaaaaa", device_secret: "a".repeat(64) };
const PHONE_B = { device_id: "phone-bbbbbbbbbbbb", device_secret: "b".repeat(64) };

function pretendD1() {
  const database = new DatabaseSync(":memory:");
  const statement = (sql, values = []) => ({
    bind: (...bound) => statement(sql, bound),
    all: async () => ({ results: database.prepare(sql).all(...values) }),
    first: async () => database.prepare(sql).get(...values) || null,
    run: async () => { database.prepare(sql).run(...values); return {}; },
    runNow: () => database.prepare(sql).run(...values),
  });
  return {
    database, prepare: (sql) => statement(sql),
    batch: async (statements) => { database.exec("BEGIN"); try { statements.forEach((one) => one.runNow()); database.exec("COMMIT"); } catch (error) { database.exec("ROLLBACK"); throw error; } },
  };
}
function pretendKv(entries) {
  const stored = new Map(Object.entries(entries));
  return { stored, get: async (key) => stored.get(key) ?? null, put: async (key, text) => { stored.set(key, text); }, delete: async (key) => { stored.delete(key); },
    list: async ({ prefix }) => ({ keys: [...stored.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }) };
}

// A phone's own keys, so the tests can open what the relay encrypted.
async function makePhoneKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { pair, p256dh: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url"), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url") };
}
async function openPush(phoneKeys, sealedBytes) {
  const hkdf = async (salt, key, info, length) => Buffer.from(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", key, "HKDF", false, ["deriveBits"]), length * 8));
  const sealed = Buffer.from(sealedBytes);
  const salt = sealed.subarray(0, 16), senderPublic = sealed.subarray(21, 86);
  const senderKey = await crypto.subtle.importKey("raw", senderPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = Buffer.from(await crypto.subtle.deriveBits({ name: "ECDH", public: senderKey }, phoneKeys.pair.privateKey, 256));
  const inputKey = await hkdf(Buffer.from(phoneKeys.auth, "base64url"), shared, Buffer.concat([Buffer.from("WebPush: info\0"), Buffer.from(phoneKeys.p256dh, "base64url"), senderPublic]), 32);
  const aesKey = await crypto.subtle.importKey("raw", await hkdf(salt, inputKey, Buffer.from("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const plain = Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv: await hkdf(salt, inputKey, Buffer.from("Content-Encoding: nonce\0"), 12) }, aesKey, sealed.subarray(86)));
  assert.equal(plain[plain.length - 1], 2);
  return JSON.parse(plain.subarray(0, -1).toString());
}

// A whole pretend world: relay, Plaid with a list of changes, push service, clock.
async function makeWorld(t, { startsAt = "2026-01-30T15:30:00Z" } = {}) {
  const relay = (await relayReady).default;
  const world = { plaidCalls: [], changes: [], received: [], pushStatus: 201, balance: 1000, nowMs: Date.parse(startsAt) };
  const phoneKeys = { "phone-aaaaaaaaaaaa": await makePhoneKeys(), "phone-bbbbbbbbbbbb": await makePhoneKeys() };
  const env = { APP_KEY, ALLOWED_ORIGIN: "https://app.example.test", PLAID_ENV: "sandbox", PUSH_DB: pretendD1(), TOKENS: pretendKv({ "item:login-1": JSON.stringify({ access_token: "access-sample", label: "Sample Bank" }) }) };
  t.mock.method(Date, "now", () => world.nowMs);
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (address, options) => {
    const url = new URL(address);
    if (url.hostname === "sandbox.plaid.com") {
      world.plaidCalls.push(url.pathname);
      const { cursor } = JSON.parse(options.body);
      const from = cursor === "now" ? world.changes.length : Number(cursor.slice(2));
      const waiting = world.changes.slice(from);
      return Response.json({ added: waiting.flatMap((change) => change.added || []), modified: [], removed: waiting.flatMap((change) => change.removed || []).map((transaction_id) => ({ transaction_id })), has_more: false, next_cursor: "c-" + world.changes.length,
        accounts: [{ account_id: "checking-1", type: "depository", subtype: "checking", name: "Sample Checking", mask: "1111", balances: { available: world.balance, current: world.balance } }, { account_id: "card-1", type: "credit", subtype: "credit card", name: "Card A", mask: "3333", balances: { current: 50 } }] });
    }
    const deviceId = url.pathname.slice(1);
    if (world.pushStatus !== 201) return new Response('{"reason":"Sample"}', { status: world.pushStatus });
    world.received.push({ deviceId, headers: options.headers, ...(await openPush(phoneKeys[deviceId], options.body)) });
    return new Response("", { status: 201 });
  });
  const waitingWork = [];
  const context = { waitUntil: (work) => waitingWork.push(work) };
  world.env = env;
  world.ask = async (pathName, body, key = APP_KEY) => {
    const response = await relay.fetch(new Request("https://relay.example.test" + pathName, { method: body ? "POST" : "GET", headers: { "x-finance-key": key }, body: body && JSON.stringify(body) }), env, context);
    await Promise.all(waitingWork.splice(0));
    return { status: response.status, ...(await response.json()) };
  };
  world.save = (phone, preferences = {}, schedule = {}, more = {}) => world.ask("/push/save", { ...phone, subscription: { endpoint: "https://web.push.apple.com/" + phone.device_id, keys: { p256dh: phoneKeys[phone.device_id].p256dh, auth: phoneKeys[phone.device_id].auth } }, time_zone: "America/Chicago", preferences, schedule, ...more });
  world.timer = async (minutesLater = 5) => { world.nowMs += minutesLater * 60000; await relay.scheduled({}, env, context); return world.received.splice(0); };
  return world;
}
let chargeNumber = 0;
const charge = (more = {}) => ({ transaction_id: "charge-" + (chargeNumber += 1), account_id: "card-1", date: "2026-01-30", name: "SAMPLE STORE 12", merchant_name: "Sample Store", amount: 12.34, pending: true, pending_transaction_id: null, personal_finance_category: { primary: "GENERAL_MERCHANDISE", detailed: "" }, ...more });

test("encryption matches the example in RFC 8291", async () => {
  const { encryptForPhone, base64UrlBytes, base64UrlText } = await relayReady;
  const senderPublic = base64UrlBytes("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const x = base64UrlText(senderPublic.slice(1, 33)), y = base64UrlText(senderPublic.slice(33));
  const senderKeys = { publicKey: await crypto.subtle.importKey("raw", senderPublic, curve, true, []), privateKey: await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, true, ["deriveBits"]) };
  const phone = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
  const sealed = await encryptForPhone("When I grow up, I want to be a watermelon", phone, senderKeys, base64UrlBytes("DGv6ra1nlYgDCS1FRnbzlw"));
  assert.equal(base64UrlText(sealed), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("without the database the push routes say so, the timer does nothing and the rest still answers", async (t) => {
  const world = await makeWorld(t);
  delete world.env.PUSH_DB;
  assert.deepEqual(await world.ask("/push/key"), { status: 501, error: "PUSH_NOT_SET_UP" });
  assert.deepEqual(await world.timer(), []);
  assert.deepEqual(world.plaidCalls, []);
  assert.equal((await world.ask("/version")).relay_version, 2);
});

test("a new charge is sent once, also after it posts under a new id with a tip", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  const pending = charge();
  world.changes.push({ added: [pending] });
  const [push, ...others] = await world.timer();
  assert.equal(others.length, 0);
  assert.equal(push.title, "New charge at Sample Store $12.34");
  assert.equal(push.url, "./?open=charge&id=" + pending.transaction_id);
  assert.match(push.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
  world.changes.push({ added: [charge({ pending: false, pending_transaction_id: pending.transaction_id, amount: 15 })], removed: [pending.transaction_id] });
  assert.deepEqual(await world.timer(), []);
  assert.deepEqual(await world.timer(), []);
  assert.deepEqual([...new Set(world.plaidCalls)], ["/transactions/sync"], "no billed or per-request Plaid call");
});

test("the relay's signature is valid and made for that push service", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  assert.deepEqual(await world.ask("/push/test", PHONE_A), { status: 201, sent: true, reason: "" });
  const [, token, publicKey] = world.received[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(publicKey, (await world.ask("/push/key")).public_key);
  const [header, payload, signature] = token.split(".");
  const key = await crypto.subtle.importKey("raw", Buffer.from(publicKey, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(signature, "base64url"), Buffer.from(header + "." + payload)));
  const claims = JSON.parse(Buffer.from(payload, "base64url"));
  assert.equal(claims.aud, "https://web.push.apple.com");
  assert.equal(claims.sub, "https://app.example.test");
  assert.equal((await world.ask("/push/test", PHONE_A)).status, 429, "tests are limited");
});

test("a charge already pending before notifications were on is not news", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  world.changes.push({ added: [charge({ pending: false, pending_transaction_id: "older-pending", authorized_date: "2026-01-27" }), charge({ date: "2025-11-01", pending: false })] });
  assert.deepEqual(await world.timer(), []);
});

test("several at once become one notification, and own transfers are left out unless wanted", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A, {}, { savings_words: ["Sample Savings"] });
  await world.save(PHONE_B, { include_transfers: true, hide_amounts: true });
  world.changes.push({ added: [charge(), charge({ merchant_name: "Corner Market", amount: 5 }), charge({ account_id: "checking-1", merchant_name: "ACME Payroll", amount: -900 }),
    charge({ name: "SAMPLE SAVINGS XFER", merchant_name: null, account_id: "checking-1", amount: 200 }), charge({ name: "Payment Thank You", merchant_name: null, amount: -80 })] });
  const pushes = await world.timer();
  const [forA, forB] = [PHONE_A, PHONE_B].map((phone) => pushes.filter((push) => push.deviceId === phone.device_id));
  assert.deepEqual([forA.length, forB.length], [1, 1]);
  assert.equal(forA[0].title, "3 new transactions");
  assert.equal(forA[0].body, "Sample Store $12.34\nCorner Market $5.00\nACME Payroll +$900.00");
  assert.equal(forA[0].url, "./?open=spending");
  assert.equal(forB[0].title, "5 new transactions");
  assert.ok(!/\$/.test(JSON.stringify([forB[0].title, forB[0].body])), "no amounts on a phone that hides them");
});

test("quiet hours hold charges back and send them together afterwards", async (t) => {
  const world = await makeWorld(t, { startsAt: "2026-01-31T04:30:00Z" }); // 10:30 PM on the phone
  await world.save(PHONE_A, { quiet_on: true, quiet_from: 1320, quiet_to: 420 });
  world.changes.push({ added: [charge()] });
  assert.deepEqual(await world.timer(), []);
  world.changes.push({ added: [charge()] });
  assert.deepEqual(await world.timer(), []);
  const [push] = await world.timer(9 * 60);
  assert.equal(push.title, "2 new transactions");
});

test("a failed send is tried again; a phone that is gone is forgotten", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  world.changes.push({ added: [charge()] });
  world.pushStatus = 503;
  assert.deepEqual(await world.timer(), []);
  world.pushStatus = 201;
  assert.equal((await world.timer()).length, 1);
  world.changes.push({ added: [charge()] });
  world.pushStatus = 410;
  await world.timer();
  for (const table of ["push_devices", "push_waiting", "push_sent"]) assert.equal(world.env.PUSH_DB.database.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total, 0, table);
});

test("two runs at the same moment send a charge once", async (t) => {
  const world = await makeWorld(t);
  const relay = (await relayReady).default;
  await world.save(PHONE_A);
  world.changes.push({ added: [charge()] });
  await Promise.all([relay.scheduled({}, world.env), relay.scheduled({}, world.env)]);
  assert.equal(world.received.length, 1);
});

test("due tomorrow: in the phone's own time zone, from its reminder time, once", async (t) => {
  const world = await makeWorld(t, { startsAt: "2026-01-30T14:50:00Z" }); // 8:50 AM in Chicago, Jan 30
  const due = [{ date: "2026-01-31", kind: "card_due", label: "Card A", amount: 250 }, { date: "2026-01-31", kind: "bill_due", label: "Rent", amount: 700 }, { date: "2026-02-01", kind: "bill_due", label: "Gym", amount: 30 }];
  await world.save(PHONE_A, { reminder_minute: 540 }, { due });
  await world.save(PHONE_B, { billdue: false }, { due }, { time_zone: "Asia/Tokyo" }); // already 11:50 PM there
  const early = await world.timer();
  assert.deepEqual(early.map((push) => [push.deviceId, push.title]), [[PHONE_B.device_id, "Card A payment due tomorrow"]]);
  const later = await world.timer(10);
  assert.deepEqual(later.map((push) => [push.deviceId, push.title, push.body]), [[PHONE_A.device_id, "Card A payment due tomorrow", "$250.00"], [PHONE_A.device_id, "Rent comes out tomorrow", "$700.00 from checking"]]);
  assert.deepEqual(await world.timer(), []);
  assert.deepEqual((await world.timer(24 * 60)).filter((push) => push.deviceId === PHONE_A.device_id).map((push) => push.title), ["Gym comes out tomorrow"]);
});

test("the floor warning goes out once a day and counts a paid bill once", async (t) => {
  const world = await makeWorld(t, { startsAt: "2026-01-30T16:00:00Z" });
  const schedule = { floor: 500, checking_balance: 1000, balance_date: "2026-01-30", balance_read_ms: Date.parse("2026-01-30T16:00:00Z"), checking_account_id: "checking-1", checking_events: [{ date: "2026-02-01", amount: -400 }] };
  await world.save(PHONE_A, { transactions: false }, schedule);
  assert.deepEqual(await world.timer(), [], "1000 - 400 stays above 500");
  world.balance = 850; // a $150 debit charge
  world.changes.push({ added: [charge({ account_id: "checking-1", amount: 150 })] });
  const [warning] = await world.timer();
  assert.equal(warning.title, "Checking may dip below your floor");
  assert.match(warning.body, /^About \$450\.00 on Feb 1\. Based on the last time you opened the app\.$/);
  assert.deepEqual(await world.timer(), []);
  assert.equal((await world.timer(24 * 60)).length, 1, "again the next day");
  world.balance = 550; // refilled to 950, then the $400 bill came out early: it must not come off again
  world.changes.push({ added: [charge({ account_id: "checking-1", amount: 400, date: "2026-01-31" })] });
  assert.deepEqual(await world.timer(24 * 60), []);
});

test("one phone can never change, remove or test another", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  await world.save(PHONE_B);
  const intruder = { device_id: PHONE_A.device_id, device_secret: PHONE_B.device_secret };
  const rowsBefore = world.env.PUSH_DB.database.prepare("SELECT * FROM push_devices ORDER BY device_id").all();
  assert.deepEqual(await world.save(intruder, { transactions: false }), { status: 403, error: "NOT_YOUR_DEVICE" });
  await world.ask("/push/remove", intruder);
  assert.equal((await world.ask("/push/test", intruder)).error, "PHONE_NOT_REGISTERED");
  assert.deepEqual(world.env.PUSH_DB.database.prepare("SELECT * FROM push_devices ORDER BY device_id").all(), rowsBefore);
  assert.equal((await world.ask("/push/test", PHONE_A, "wrong-key")).status, 401);
  // Turning one off leaves the other's notifications alone.
  await world.ask("/push/remove", PHONE_A);
  world.changes.push({ added: [charge()] });
  assert.deepEqual((await world.timer()).map((push) => push.deviceId), [PHONE_B.device_id]);
});

test("no answer or stored row gives away a secret, a bank token or the private signing key", async (t) => {
  const world = await makeWorld(t);
  const answers = JSON.stringify([await world.ask("/push/key"), await world.save(PHONE_A), await world.ask("/push/test", PHONE_A)]);
  const { private_jwk } = JSON.parse(world.env.PUSH_DB.database.prepare("SELECT value FROM push_config WHERE name = 'signing_keys'").get().value);
  for (const secret of [private_jwk.d, PHONE_A.device_secret, "access-sample"]) assert.ok(!answers.includes(secret));
  assert.ok(!JSON.stringify(world.env.PUSH_DB.database.prepare("SELECT * FROM push_devices").all()).includes(PHONE_A.device_secret), "only a hash of the phone's secret is kept");
});

test("only the browser makers' push services are accepted", async (t) => {
  const world = await makeWorld(t);
  for (const endpoint of ["https://evil.example.test/x", "http://web.push.apple.com/x", "https://web.push.apple.com.example.test/x", "https://127.0.0.1/x"]) {
    const answer = await world.ask("/push/save", { ...PHONE_A, subscription: { endpoint, keys: { p256dh: "A".repeat(87), auth: "A".repeat(22) } } });
    assert.equal(answer.error, "BAD_SUBSCRIPTION", endpoint);
  }
});

test("a webhook without Plaid's signature is turned away", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  world.changes.push({ added: [charge()] });
  assert.equal((await world.ask("/plaid-webhook", { webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "login-1" })).status, 401);
  assert.equal(world.received.length, 0);
});

test("a signed webhook sends the charge right away", async (t) => {
  const world = await makeWorld(t);
  await world.save(PHONE_A);
  world.changes.push({ added: [charge()] });
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  world.env.TOKENS.stored.set("webhookkey:sample", JSON.stringify(await crypto.subtle.exportKey("jwk", pair.publicKey)));
  const body = JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "login-1" });
  const bodyHash = Buffer.from(await crypto.subtle.digest("SHA-256", Buffer.from(body))).toString("hex");
  const unsigned = [{ alg: "ES256", kid: "sample" }, { iat: Math.floor(world.nowMs / 1000), request_body_sha256: bodyHash }].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.from(unsigned))).toString("base64url");
  const work = [];
  const response = await (await relayReady).default.fetch(new Request("https://relay.example.test/plaid-webhook", { method: "POST", body, headers: { "plaid-verification": unsigned + "." + signature } }), world.env, { waitUntil: (promise) => work.push(promise) });
  await Promise.all(work);
  assert.equal(response.status, 200);
  assert.equal(world.received.splice(0).length, 1);
  assert.deepEqual(await world.timer(), [], "the timer does not repeat it");
});

test("quiet hours can cross midnight", async () => {
  const { isQuietNow } = await relayReady;
  const overnight = { quiet_on: true, quiet_from: 1320, quiet_to: 420 };
  assert.deepEqual([1319, 1320, 0, 419, 420].map((minutes) => isQuietNow(overnight, minutes)), [false, true, true, true, false]);
  assert.equal(isQuietNow({ ...overnight, quiet_on: false }, 0), false);
});

test("the phone's day, not the server's, decides what tomorrow is", async () => {
  const { localClock } = await relayReady;
  assert.deepEqual(localClock("America/Chicago", Date.parse("2026-03-01T05:30:00Z")), { date: "2026-02-28", minutes: 1410 });
  assert.deepEqual(localClock("America/Chicago", Date.parse("2026-03-08T08:30:00Z")), { date: "2026-03-08", minutes: 210 }); // clocks went forward
});
