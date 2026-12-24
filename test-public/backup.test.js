// Backups: nothing may be missing, nothing secret may leak, and a restore is all or nothing. Made-up data only.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const safety = require("../src/data-safety.js");
const { sampleStoredEntries, sampleFullSettings } = require("./backup-sample.js");

const TODAY = "2026-06-15";
const repoFolder = path.join(__dirname, "..");
const sourceNames = [...fs.readdirSync(path.join(repoFolder, "src")).filter((name) => name.endsWith(".js")).map((name) => "src/" + name), "push-worker.js", "index.html"];
const sources = sourceNames.map((name) => ({ name, text: fs.readFileSync(path.join(repoFolder, name), "utf8") }));
const registryKeys = safety.BACKUP_REGISTRY.map((entry) => entry.key);
const settingsOf = (entries) => JSON.parse(entries.finance_os_settings);
const throughAFile = (backup) => JSON.parse(JSON.stringify(backup));

function fakeStorage(entries, roomInCharacters = Infinity) {
  const kept = new Map(Object.entries(entries));
  return {
    get length() { return kept.size; }, key: (position) => [...kept.keys()][position], getItem: (key) => kept.get(key) ?? null, removeItem: (key) => kept.delete(key),
    setItem(key, text) { const used = [...kept].reduce((sum, [name, value]) => sum + (name === key ? 0 : value.length), 0); if (used + text.length > roomInCharacters) throw new Error("QuotaExceededError"); kept.set(key, String(text)); },
  };
}

// ---- The guard: anything new must be put in the registry on purpose ----
test("guard: every finance_ name in the code is in BACKUP_REGISTRY", () => {
  const notPhoneStorage = ["finance_os_full_backup", "finance_backup_", "finance_charges_", "finance_spending_history_", "finance_push_link", "finance_restore_result", "finance_", "finance_settings"]; // file names, kinds, sessionStorage
  const missing = [];
  for (const { name, text } of sources) for (const [, key] of text.matchAll(/["'`](finance_[a-zA-Z0-9_]*)/g)) if (!registryKeys.includes(key) && !notPhoneStorage.includes(key)) missing.push(`${name}: ${key}`);
  assert.deepStrictEqual(missing, [], "Add these to BACKUP_REGISTRY in src/data-safety.js (travels: true, or false with a why)");
});

test("guard: every localStorage call uses a key this test can trace to the registry", () => {
  const constants = Object.fromEntries(sources.flatMap(({ text }) => [...text.matchAll(/\b([A-Z][A-Z0-9_]+) = "([^"]*)"/g)].map((match) => [match[1], match[2]])));
  const helpersThatTakeAKey = ["key"]; // readJsonFromStorage(key, fallback): its callers are checked below
  const problems = [];
  const check = (name, expression) => {
    const joined = expression.split("+").map((part) => part.trim()).map((part) => (/^["'`]/.test(part) ? part.slice(1, -1) : constants[part])).join("");
    if (!helpersThatTakeAKey.includes(expression) && !registryKeys.includes(joined)) problems.push(`${name}: ${expression}`);
  };
  for (const { name, text } of sources) {
    for (const [, expression] of text.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(([^,)]+)/g)) check(name, expression.trim());
    for (const [, expression] of text.matchAll(/(?<!function )readJsonFromStorage\(([^,)]+)/g)) check(name, expression.trim());
    if (/localStorage\[|localStorage\.clear|window\.localStorage|document\.cookie/.test(text)) problems.push(`${name}: use localStorage.getItem and setItem`);
    if (/indexedDB/.test(text) && name !== "src/backup-page.js") problems.push(`${name}: indexedDB is not in backups`);
    if (/caches\.open/.test(text) && !["push-worker.js", "src/push-page.js"].includes(name)) problems.push(`${name}: caches are not in backups`);
  }
  assert.deepStrictEqual(problems, []);
});

test("guard: every settings part the code uses is in SETTINGS_REGISTRY", () => {
  // Names read off something called "...settings" that are not top-level parts (parts of one item, or of the charge store).
  const insideAnItem = ["account_id", "accounts", "assumed_days_of_month", "bank_read", "card", "charge_text_contains", "cursors", "day_of_month", "expires", "filter", "first_month", "last_month", "is_expense", "kind", "known_amounts", "saved", "tracks_savings", "transactions", "name", "amount", "length", "entries", "close", "due", "following", "basis", "confidence"];
  const found = new Set();
  for (const { text } of sources) {
    for (const [, field] of text.matchAll(/(?<![\w.])(?:\w*[sS]ettings|fresh|withAnswers)(?:\(\))?(?: \|\| \{\}\))?\??\.([a-z][a-z0-9_]*)\b(?!\()/g)) found.add(field);
    for (const [, field] of text.matchAll(/\w*[sS]ettings\["([^"]+)"\]/g)) found.add(field);
    for (const [, field] of text.matchAll(/layoutKey: "([^"]+)"/g)) found.add(field);
  }
  for (const field of safety.SYNC_LOCAL_ONLY) found.add(field);
  for (const field of Object.keys(JSON.parse(fs.readFileSync(path.join(repoFolder, "finance_settings.example.json"), "utf8")))) if (field !== "_note") found.add(field);
  const pickedByName = new Set(sources.flatMap(({ text }) => [...text.matchAll(/(?<![\w.])\w*[sS]ettings\[([^\]"]+)\]/g)].map((match) => match[1])));
  assert.deepStrictEqual([...pickedByName].filter((name) => !["layoutKey", "listName", "sectionName", "section", "SETTINGS_KEY_IN_BACKUP"].includes(name)), [], "settings[...] picked by a new variable: make sure its parts are listed");
  assert.ok(found.size > 60, "the search still matches the code");
  assert.deepStrictEqual([...found].filter((field) => !safety.SETTINGS_REGISTRY[field] && !insideAnItem.includes(field)), [], "Add these to SETTINGS_REGISTRY in src/data-safety.js (or to insideAnItem here)");
});

test("guard: the sample data and the coverage doc have every entry and every settings part", () => {
  assert.deepStrictEqual(registryKeys.filter((key) => sampleStoredEntries(TODAY)[key] === undefined), []);
  assert.deepStrictEqual(Object.keys(safety.SETTINGS_REGISTRY).filter((part) => sampleFullSettings(TODAY)[part] === undefined), []);
  const doc = fs.readFileSync(path.join(repoFolder, "docs/BACKUP-COVERAGE.md"), "utf8");
  assert.deepStrictEqual([...registryKeys, ...Object.keys(safety.SETTINGS_REGISTRY)].filter((name) => !doc.includes("`" + name + "`")), []);
  for (const entry of safety.BACKUP_REGISTRY) assert.ok(entry.travels ? entry.what && entry.kind : entry.why, entry.key + " needs a reason");
});

// ---- The round trip ----
test("a wiped phone gets every travelling entry back, letter for letter", () => {
  const before = sampleStoredEntries(TODAY);
  const backup = throughAFile(safety.fullBackupOf(before, TODAY));
  assert.strictEqual(safety.backupProblemOf(backup), "");
  const after = safety.entriesAfterRestore({}, backup);
  for (const { key, travels } of safety.BACKUP_REGISTRY) {
    if (key === "finance_sync_state" || key === "finance_push_device") continue; // checked below
    assert.strictEqual(after[key], travels ? before[key] : undefined, key);
  }
  assert.deepStrictEqual(JSON.parse(after.finance_push_device), { preferences: JSON.parse(before.finance_push_device).preferences });
  assert.deepStrictEqual(safety.backupDifferencesOf(before, after), []);
});

test("no secret is in a backup unless the connection was asked for", () => {
  const before = sampleStoredEntries(TODAY);
  const plainText = JSON.stringify(safety.fullBackupOf(before, TODAY));
  for (const secret of ["sample-app-key-never-shown", "sample-device-secret", "sample-hash", "sample-salt"]) assert.ok(!plainText.includes(secret), secret);
  const withConnection = safety.fullBackupOf(before, TODAY, { includeConnection: true });
  assert.strictEqual(withConnection.includes_connection, true);
  const after = safety.entriesAfterRestore({}, throughAFile(withConnection));
  assert.strictEqual(after.finance_relay_key, before.finance_relay_key);
  assert.strictEqual(after.finance_relay_address, before.finance_relay_address);
  for (const secret of ["sample-device-secret", "sample-hash", "sample-salt"]) assert.ok(!JSON.stringify(withConnection).includes(secret), secret);
});

test("a restore keeps this phone's own connection and id, and clears what would hide new charges", () => {
  const backup = safety.fullBackupOf(sampleStoredEntries(TODAY), TODAY);
  const phone = { finance_relay_address: "https://own.example.test", finance_relay_key: "own-key", finance_backup_phone_id: "own-phone", finance_transactions_pulled: "{\"sample-item\":9}", finance_os_before_refresh: "{}", finance_push_device: JSON.stringify({ device_id: "own", device_secret: "own-secret", is_on: true, preferences: {} }) };
  const after = safety.entriesAfterRestore(phone, backup);
  assert.strictEqual(after.finance_relay_address, "https://own.example.test");
  assert.strictEqual(after.finance_relay_key, "own-key");
  assert.strictEqual(after.finance_backup_phone_id, "own-phone");
  assert.strictEqual(after.finance_transactions_pulled, undefined);
  assert.strictEqual(after.finance_os_before_refresh, undefined);
  assert.strictEqual(JSON.parse(after.finance_push_device).device_secret, "own-secret");
  assert.strictEqual(JSON.parse(after.finance_push_device).preferences.reminder_minute, 450);
});

test("an unlisted finance_ entry still travels", () => {
  assert.strictEqual(safety.entriesAfterRestore({}, safety.fullBackupOf({ ...sampleStoredEntries(TODAY), finance_something_new: "kept" }, TODAY)).finance_something_new, "kept");
});

test("older files still restore: no format or checksum, and an older settings version upgrades", () => {
  const { finance_relay_key, finance_push_device, finance_os_pin, ...entries } = sampleStoredEntries(TODAY);
  const oldSettings = { ...settingsOf(entries), settings_version: undefined };
  oldSettings.overtime = { ...oldSettings.overtime, take_home_per_overtime_hour: 40 };
  const oldFile = throughAFile({ kind: safety.BACKUP_KIND, saved_on: TODAY, settings_version: 1, entries: { ...entries, finance_os_settings: JSON.stringify(oldSettings) } });
  assert.strictEqual(safety.backupProblemOf(oldFile), "");
  const restored = settingsOf(safety.entriesAfterRestore({}, oldFile));
  assert.strictEqual(restored.settings_version, safety.SETTINGS_VERSION);
  assert.strictEqual("take_home_per_overtime_hour" in restored.overtime, false);
  assert.deepStrictEqual(restored.charge_flags, sampleFullSettings(TODAY).charge_flags);
});

test("bad files are refused before anything is touched", () => {
  const good = () => throughAFile(safety.fullBackupOf(sampleStoredEntries(TODAY), TODAY));
  const broken = (change) => { const backup = good(); change(backup); return safety.backupProblemOf(backup); };
  const withoutChecksum = (change) => broken((backup) => { delete backup.checksum; change(backup.entries); });
  assert.strictEqual(safety.backupProblemOf(good()), "");
  for (const nothing of [null, {}, [], { kind: safety.BACKUP_KIND }, { kind: safety.BACKUP_KIND, entries: {} }, { kind: "other", entries: { finance_os_settings: "{}" } }]) assert.notStrictEqual(safety.backupProblemOf(nothing), "");
  assert.match(broken((backup) => { backup.backup_format = 99; }), /newer version/);
  assert.match(broken((backup) => { backup.entries.finance_os_transactions = backup.entries.finance_os_transactions.replace("Corner", "Korner"); }), /damaged/);
  assert.match(broken((backup) => { delete backup.entries.finance_os_bill_marks; }), /damaged/);
  assert.match(withoutChecksum((entries) => { entries.finance_os_settings = entries.finance_os_settings.slice(0, 500); }), /settings/);
  assert.match(withoutChecksum((entries) => { delete entries.finance_os_settings; }), /settings/);
  assert.match(withoutChecksum((entries) => { entries.finance_os_transactions = "[]"; }), /charges/);
  assert.match(withoutChecksum((entries) => { entries.finance_os_settings = JSON.stringify({ ...settingsOf(entries), settings_version: 99 }); }), /newer version/);
});

test("writing is all or nothing when the phone is full", () => {
  const phone = { finance_os_settings: "x".repeat(50), finance_os_pin: "pin", "not-ours": "stays" };
  const storage = fakeStorage(phone, 200);
  assert.strictEqual(safety.writeEntriesOrPutBack(storage, { finance_a_new_one: "small", finance_os_settings: "y".repeat(500) }), false);
  assert.deepStrictEqual(safety.financeEntriesOf(storage), { finance_os_settings: "x".repeat(50), finance_os_pin: "pin" });
  assert.strictEqual(safety.writeEntriesOrPutBack(storage, { finance_os_settings: "z" }), true);
  assert.deepStrictEqual(safety.financeEntriesOf(storage), { finance_os_settings: "z" });
  assert.strictEqual(storage.getItem("not-ours"), "stays");
});

test("adding a backup keeps what only this phone has", () => {
  const backup = safety.fullBackupOf(sampleStoredEntries(TODAY), TODAY);
  const phone = sampleStoredEntries(TODAY);
  const phoneSettings = settingsOf(phone);
  phoneSettings.charge_notes.extra = { note: "only here", tags: [] };
  phoneSettings.something_typed = 0;
  delete phoneSettings.wishlist;
  const phoneStore = JSON.parse(phone.finance_os_transactions);
  phoneStore.transactions["only-here"] = { transaction_id: "only-here", date: TODAY, amount: 1 };
  phoneStore.cursors["sample-item"] = "cursor-2";
  delete phoneStore.transactions.moved;
  const after = safety.entriesAfterRestore({ ...phone, finance_os_settings: JSON.stringify(phoneSettings), finance_os_transactions: JSON.stringify(phoneStore), finance_os_bill_marks: "[\"mine|1\"]" }, backup, { keepExtras: true });
  assert.strictEqual(settingsOf(after).charge_notes.extra.note, "only here");
  assert.strictEqual(settingsOf(after).something_typed, 0);
  assert.strictEqual(settingsOf(after).wishlist.length, 1);
  const store = JSON.parse(after.finance_os_transactions);
  assert.ok(store.transactions["only-here"] && store.transactions.moved);
  assert.strictEqual(store.cursors["sample-item"], "cursor-2");
  assert.deepStrictEqual(JSON.parse(after.finance_os_bill_marks), ["mine|1", "sample gym|15", "Café 🍜|9.99"]);
});

test("loading a settings file never wipes a part it does not have", () => {
  const phone = sampleFullSettings(TODAY);
  const file = { minimum_checking_floor: 700, credit_cards: { example_card_a: { display_name: "New name" } }, paycheck: { usual_take_home_amount: 2000 }, monthly_bills_paid_from_checking: [], subscriptions_charged_to_cards: [], optional_monthly_variable_spending_allowance: null };
  const merged = safety.settingsFromFileOver(file, phone);
  assert.strictEqual(merged.minimum_checking_floor, 700);
  assert.strictEqual(merged.credit_cards.example_card_a.display_name, "New name");
  assert.strictEqual(merged.credit_cards.example_card_a.credit_limit, 10000);
  assert.deepStrictEqual(merged.credit_cards.example_card_b, phone.credit_cards.example_card_b);
  assert.deepStrictEqual(merged.paycheck.one_time_amount_overrides, phone.paycheck.one_time_amount_overrides);
  for (const part of Object.keys(safety.SETTINGS_REGISTRY)) if (!(part in file) || file[part] === null) assert.deepStrictEqual(merged[part], phone[part], part);
});

// ---- Household sync ----
const relayCopyOf = (settings, stamps) => ({ settings: safety.syncedPart(settings), stamps });
const syncOnce = (entries, relayCopy, nowMs) => { // what syncWithSpouse does with the restored entries
  const settings = settingsOf(entries), state = JSON.parse(entries.finance_sync_state);
  return safety.mergeSynced(settings, safety.stampChangedSections(settings, state.snapshot, state.stamps, nowMs), relayCopy, nowMs);
};
test("a restore does not overwrite newer shared changes, unless it is told to", () => {
  const savedMs = Date.parse(TODAY + "T12:00:00Z"), nowMs = savedMs + 86400000;
  const entries = sampleStoredEntries(TODAY);
  const neverShared = settingsOf(entries);
  neverShared.savings_goals = [{ name: "Edited before the backup, never shared", target: 1, saved: 0 }];
  const backup = safety.fullBackupOf({ ...entries, finance_os_settings: JSON.stringify(neverShared) }, TODAY, { savedMs });
  const otherPhone = { ...sampleFullSettings(TODAY), savings_goals: [{ name: "Edited on the other phone after the backup", target: 2, saved: 0 }] };
  const relayCopy = relayCopyOf(otherPhone, { savings_goals: savedMs + 1000 });
  assert.strictEqual(syncOnce(safety.entriesAfterRestore({}, backup, { nowMs }), relayCopy, nowMs).settings.savings_goals[0].target, 2);
  const olderRelayCopy = relayCopyOf(otherPhone, { savings_goals: savedMs - 1000 });
  assert.strictEqual(syncOnce(safety.entriesAfterRestore({}, backup, { nowMs }), olderRelayCopy, nowMs).settings.savings_goals[0].target, 1);
  const sent = syncOnce(safety.entriesAfterRestore({}, backup, { nowMs, sendToBothPhones: true }), relayCopy, nowMs);
  assert.strictEqual(sent.settings.savings_goals[0].target, 1);
  assert.strictEqual(sent.relayNeedsUpdate, true);
  const unchanged = syncOnce(safety.entriesAfterRestore({}, safety.fullBackupOf(entries, TODAY, { savedMs })), relayCopyOf(sampleFullSettings(TODAY), {}), nowMs);
  assert.strictEqual(unchanged.phoneChanged || unchanged.relayNeedsUpdate, false);
});
