// Data safety: settings versions, one-file backups, and checks on typed numbers.
// Pure functions only (no screen; storage is passed in), so they can be tested. The screens are in backup-page.js.

// ---- Settings versions ----
// Every saved settings object carries settings_version. When the way something is stored changes, add one step to
// SETTINGS_UPGRADES (never edit an old step): phones with older data upgrade themselves the next time the app opens.
const SETTINGS_VERSION = 2;
const SETTINGS_UPGRADES = {
  // 0 -> 1: no shape change; older settings simply had no version yet.
  1: (settings) => settings,
  // 1 -> 2: the typed take-home per overtime hour is gone; it is now worked out from the regular paycheck (takeHomeHourlyRates).
  2: (settings) => { if (settings.overtime) delete settings.overtime.take_home_per_overtime_hour; return settings; },
};

// Returns { settings, changed }. Settings from a newer copy of the app are left exactly as they are.
function upgradeSettings(settings) {
  const startVersion = Number(settings.settings_version) || 0;
  if (startVersion >= SETTINGS_VERSION) return { settings, changed: false };
  let upgraded = settings;
  for (let version = startVersion + 1; version <= SETTINGS_VERSION; version++) {
    upgraded = SETTINGS_UPGRADES[version](upgraded);
    upgraded.settings_version = version;
  }
  return { settings: upgraded, changed: true };
}

// ---- Backing up everything ----
// The one list of everything this app stores on the phone. A new "finance_" entry MUST be added here (test-public/backup.test.js
// fails until it is), so nothing can silently miss the backup. docs/BACKUP-COVERAGE.md is the readable copy.
//   travels: true = in the backup file and put back by a restore. false = not in it, and `why` says the reason.
//   kind: "yours" = your own data or choices (compared when a backup is checked); "upkeep" = the app's own bookkeeping.
const BACKUP_REGISTRY = [
  { key: "finance_os_settings", travels: true, kind: "yours", what: "All settings: see SETTINGS_REGISTRY" },
  { key: "finance_os_transactions", travels: true, kind: "yours", what: "Every saved charge, the accounts they belong to and the place in the bank's list" },
  { key: "finance_os_bill_marks", travels: true, kind: "yours", what: "Charges marked as bills by hand" },
  { key: "finance_os_recurring_dismissed", travels: true, kind: "yours", what: "Recurring suggestions you dismissed" },
  { key: "finance_price_changes_ignored", travels: true, kind: "yours", what: "Price changes you ignored" },
  { key: "finance_alerts_dismissed", travels: true, kind: "yours", what: "Alerts you dismissed" },
  { key: "finance_os_bills_filter", travels: true, kind: "yours", what: "Bills filter and sort" },
  { key: "finance_outlook_mode", travels: true, kind: "yours", what: "Left to spend: even or by budget" },
  { key: "finance_outlook_open", travels: true, kind: "yours", what: "Left to spend tile open or closed" },
  { key: "finance_playbook_open", travels: true, kind: "yours", what: "Card playbook tile open or closed" },
  { key: "finance_review_hidden_month", travels: true, kind: "yours", what: "The month Month in review was hidden" },
  { key: "finance_os_hide_start_here", travels: true, kind: "yours", what: "Finish setting up card hidden" },
  { key: "finance_balance_snapshots", travels: true, kind: "yours", what: "Daily balances (14 days) behind the change triangles" },
  { key: "finance_os_holdings_history", travels: true, kind: "yours", what: "Daily investment totals; the bank cannot send these again" },
  { key: "finance_os_holdings", travels: true, kind: "yours", what: "Investment holdings from the last refresh" },
  { key: "finance_card_logos", travels: true, kind: "yours", what: "Bank logos per card" },
  { key: "finance_always_live_balances", travels: true, kind: "yours", what: "Live balances switch" },
  { key: "finance_sync_on", travels: true, kind: "yours", what: "Share with my spouse switch" },
  { key: "finance_relay_address", travels: true, kind: "yours", what: "Relay address (opens nothing without the app key). A phone that is already connected keeps its own" },
  { key: "finance_os_settings_file_name", travels: true, kind: "upkeep", what: "Name of the last settings file loaded" },
  { key: "finance_os_setup_done", travels: true, kind: "upkeep", what: "Guided set-up finished" },
  { key: "finance_auto_setup_ms", travels: true, kind: "upkeep", what: "When the bank history was first read, so it is not read over your edits again" },
  { key: "finance_auto_maintain_day", travels: true, kind: "upkeep", what: "Day of the last daily upkeep" },
  { key: "finance_before_auto_setup", travels: true, kind: "upkeep", what: "Settings before the bank filled them in (its Undo)" },
  { key: "finance_checking_bank_days", travels: true, kind: "upkeep", what: "The bank's own checking balance per day (30 days)" },
  { key: "finance_checking_held_days", travels: true, kind: "upkeep", what: "Card payments held back from checking, per day (30 days)" },
  { key: "finance_card_payments_not_counted", travels: true, kind: "yours", what: "Card payments you said not to take off checking" },
  { key: "finance_balance_times", travels: true, kind: "upkeep", what: "When each account's balance was last read" },
  { key: "finance_card_payments_left_checking", travels: true, kind: "upkeep", what: "Card payments found gone from checking" },
  { key: "finance_last_refresh_ms", travels: true, kind: "upkeep", what: "Time of the last refresh" },
  { key: "finance_last_live_balance_day", travels: true, kind: "upkeep", what: "Day of the last live balance" },
  { key: "finance_logos_backfilled", travels: true, kind: "upkeep", what: "Old charges already have logos" },
  { key: "finance_os_last_backup_ms", travels: true, kind: "upkeep", what: "Time of the last backup" },
  { key: "finance_sync_state", travels: true, kind: "upkeep", what: "What household sync last saw; a restore re-dates it so newer shared changes are never overwritten by accident" },
  { key: "finance_relay_key", travels: false, onRequest: true, why: "A secret. In a backup file you save while Include my connection is on (it starts on); never in the relay's own copy or household sync" },
  { key: "finance_push_device", travels: false, why: "This phone's own notification id and secret. Its switches, reminder time and quiet hours do travel, as notification_choices" },
  { key: "finance_os_pin", travels: false, why: "A 4-digit PIN could be guessed from the file. Set it again" },
  { key: "finance_transactions_pulled", travels: false, clearedOnRestore: true, why: "Tied to this phone's last pull. A restore clears it so the bank is asked for everything since the backup" },
  { key: "finance_os_before_refresh", travels: false, clearedOnRestore: true, why: "Scratch copy for Undo last refresh. A restore clears it so Undo cannot mix two sets of data" },
  { key: "finance_settings_damaged_copy", travels: false, why: "Scratch copy of unreadable settings" },
  { key: "finance_backup_phone_id", travels: false, why: "Names this phone's own backup slot on the relay; two phones must not share one" },
  { key: "finance_cloud_backup_ms", travels: false, why: "When this phone last saved to the relay; a reinstalled phone should save again soon" },
  { key: "finance_link_started", travels: false, why: "A bank sign-in open right now; over in hours" },
  { key: "finance_history_loading_ms", travels: false, why: "A new login's older charges are still on their way to this phone" },
  { key: "finance_update_tried", travels: false, why: "The last app update this phone tried" },
  { key: "finance_restore_undo_ms", travels: false, why: "An Undo last restore copy exists on this phone" },
];

// Every top-level part of the settings object. The whole object travels as it is, so a new part is backed up by itself;
// the list exists so the test can make you say what it is, and so the coverage doc stays honest.
const SETTINGS_REGISTRY = {
  settings_version: "Version of the settings format; older files upgrade themselves",
  starting_balances: "Checking and savings balances and their date",
  minimum_checking_floor: "Safety floor",
  paycheck: "Pay amount, schedule, payer words, regular check, one-time paychecks, savings split, what the bank last read",
  paycheck_breakdown: "Gross pay, taxes, benefits, retirement percents and funds",
  overtime: "Hours, hourly rate, overtime multiplier",
  pto: "Time-off buckets",
  credit_cards: "Cards, limits, close and due days, statements, what the bank last read",
  card_expirations: "Card expiry months",
  annual_card_fees: "Annual fees",
  other_cards: "Other cards",
  card_benefits: "Card benefits and how much is used",
  card_order: "Order of the cards",
  card_products: "Which product each card is",
  card_point_values: "What a point is worth",
  card_playbook_pins: "Card playbook: pinned cards",
  card_playbook_amounts: "Card playbook: your amounts",
  card_playbook_balance: "Card playbook: points or credit slider",
  card_playbook_manual: "Card playbook: your own plan",
  bill_card_choices: "Best card for each bill: your choices",
  credit_utilization: "Utilization goal, per card too",
  rewards: "Points programs, balances and hidden tiles",
  other_points: "Other points balances",
  points_order: "Order of the points tiles",
  monthly_bills_paid_from_checking: "Bills and expenses, known amounts, first and last month, matching words",
  subscriptions_charged_to_cards: "Subscriptions, known amounts, first and last month, matching words",
  optional_monthly_variable_spending_allowance: "Everyday spending in the forecast",
  loans: "Loans",
  car_loan: "The older single loan; still read",
  account_masks: "Which bank account is checking and savings (last 4 digits)",
  card_masks: "Which bank card is which (last 4 digits)",
  bank_seen_keys: "Bank finds already handled, so a deleted one stays gone",
  bank_reading: "Which way bank lines are read: 2 on a phone set up with the newer first set-up, absent on one set up before it",
  other_paychecks: "A second job or a partner's pay: name, amount and schedule",
  bank_suggestions: "New recurring charges waiting for an answer",
  merchant_rules: "Keyword rules",
  transaction_categories: "Charges moved to another category",
  charge_splits: "Split charges",
  charge_notes: "Notes and tags on charges",
  charge_flags: "Who owes you, paid back, and doubles left out",
  duplicates_ok: "Doubles you said are both real",
  saved_filters: "Saved Spending filters",
  transfers_ignore_text: "Savings transfer words",
  category_budgets: "The oldest single budget set; still read",
  monthly_budgets: "Budgets per month",
  usual_budgets: "Usual budgets",
  budget_plan: "Planned budgets, gifts and trips",
  budget_order: "Order of the budgets",
  save_this_month: "What you want to save this month",
  savings_goals: "Goals",
  expected_money: "Money coming and going, typed paychecks",
  wishlist: "Things to buy",
  todo_items: "Tasks",
  credit_scores: "Credit scores",
  net_worth_history: "Net worth per day",
  manual_assets: "Assets and debts you typed",
  retirement: "Balance, birthday, salary, match, stock and plan",
  hsa: "HSA balance, contributions and listed items",
  transfer_advice_days: "How far the savings advice looks ahead",
  theme: "Theme: dark or light, style, which theme and your changes to it",
  my_themes: "Themes you saved under your own names",
  menu_order: "Menu order",
  menu_labels: "Menu names",
  hidden_tabs: "Hidden tabs",
  home_layout: "Home blocks",
  spending_layout: "Spending blocks",
  page_layouts: "Blocks on the other pages",
  notifications: "Alert choices",
  planner_layout: "Left over from the old Planner tab",
};

const BACKUP_KIND = "finance_os_full_backup";
const BACKUP_FORMAT = 2; // 1 = files without a format number (no checksum, no notification choices)
const SETTINGS_KEY_IN_BACKUP = "finance_os_settings", TRANSACTIONS_KEY_IN_BACKUP = "finance_os_transactions";
const RELAY_ADDRESS_IN_BACKUP = "finance_relay_address", RELAY_KEY_IN_BACKUP = "finance_relay_key", PUSH_DEVICE_IN_BACKUP = "finance_push_device", PIN_KEY_IN_BACKUP = "finance_os_pin";
const backupRegistryEntryOf = (key) => BACKUP_REGISTRY.find((entry) => entry.key === key);

// An entry nobody listed still travels: losing something is worse than carrying something extra.
function isBackedUpKey(key) {
  const listed = backupRegistryEntryOf(key);
  return key.startsWith("finance_") && (!listed || listed.travels);
}

function parsedOrNull(text) {
  try { return JSON.parse(text); } catch (error) { return null; }
}

// Same text, same number. Catches a file that was cut short or edited; it is not a security measure.
function backupChecksum(entries) {
  let first = 0xdeadbeef, second = 0x41c6ce57;
  for (const key of Object.keys(entries).sort()) {
    const text = key + "\n" + entries[key] + "\n";
    for (let position = 0; position < text.length; position++) {
      const code = text.charCodeAt(position);
      first = Math.imul(first ^ code, 2654435761);
      second = Math.imul(second ^ code, 1597334677);
    }
  }
  return (first >>> 0).toString(16).padStart(8, "0") + (second >>> 0).toString(16).padStart(8, "0");
}

// storedEntries: { key: text } as read from the phone. Returns the backup object to save as a file.
// includeConnection also puts the relay's app key in it (only for a file the person saves; off here so the relay's own copy can never get it).
function fullBackupOf(storedEntries, savedOn, { savedMs = Date.now(), includeConnection = false } = {}) {
  const entries = Object.fromEntries(Object.entries(storedEntries).filter(([key]) => isBackedUpKey(key) || (includeConnection && key === RELAY_KEY_IN_BACKUP)));
  const pushDevice = parsedOrNull(storedEntries[PUSH_DEVICE_IN_BACKUP] || "null") || {};
  return {
    kind: BACKUP_KIND, backup_format: BACKUP_FORMAT, saved_on: savedOn, saved_ms: savedMs, settings_version: SETTINGS_VERSION,
    includes_connection: Boolean(entries[RELAY_KEY_IN_BACKUP]), checksum: backupChecksum(entries),
    notification_choices: pushDevice.preferences || null, notifications_were_on: Boolean(pushDevice.is_on), pin_was_on: Boolean(storedEntries[PIN_KEY_IN_BACKUP]),
    entries,
  };
}

// Returns the entries to write back, or null when the file is not a full backup.
function entriesFromFullBackup(backup) {
  if (!backup || backup.kind !== BACKUP_KIND || !backup.entries || typeof backup.entries !== "object") return null;
  const entries = Object.fromEntries(Object.entries(backup.entries).filter(([key, text]) => (isBackedUpKey(key) || key === RELAY_KEY_IN_BACKUP) && typeof text === "string"));
  return Object.keys(entries).length ? entries : null;
}

const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// What is wrong with a backup, in plain words, or "" when it is safe to restore. Runs before anything is touched.
function backupProblemOf(backup) {
  const entries = entriesFromFullBackup(backup);
  if (!entries) return "That file is not a full backup.";
  if (Number(backup.backup_format) > BACKUP_FORMAT) return "This backup was made by a newer version of the app. Tap Update app first.";
  if (backup.checksum && backup.checksum !== backupChecksum(backup.entries)) return "This backup is damaged or incomplete. Use another copy.";
  const settings = parsedOrNull(entries[SETTINGS_KEY_IN_BACKUP] || "null");
  if (!isPlainObject(settings) || !isPlainObject(settings.credit_cards) || !isPlainObject(settings.paycheck) || !isPlainObject(settings.starting_balances)) return "This backup has no readable settings in it.";
  for (const listName of ["monthly_bills_paid_from_checking", "subscriptions_charged_to_cards"]) if (!Array.isArray(settings[listName])) return "This backup has no readable bills in it.";
  if (Number(settings.settings_version) > SETTINGS_VERSION) return "This backup was made by a newer version of the app. Tap Update app first.";
  if (entries[TRANSACTIONS_KEY_IN_BACKUP] !== undefined) {
    const store = parsedOrNull(entries[TRANSACTIONS_KEY_IN_BACKUP]);
    if (!isPlainObject(store) || !["transactions", "accounts", "cursors"].every((part) => isPlainObject(store[part]))) return "This backup's charges cannot be read. Use another copy.";
  }
  return "";
}

// What is inside, as plain counts: [{ label, count }].
function backupCountsOf(entries) {
  const settings = parsedOrNull(entries[SETTINGS_KEY_IN_BACKUP] || "null") || {};
  const store = parsedOrNull(entries[TRANSACTIONS_KEY_IN_BACKUP] || "null") || {};
  const sizeOf = (value) => (Array.isArray(value) ? value.length : isPlainObject(value) ? Object.keys(value).length : 0);
  const listSize = (key) => sizeOf(parsedOrNull(entries[key] || "null"));
  const flags = Object.values(settings.charge_flags || {});
  const filled = (value) => Object.values(value || {}).filter((part) => part != null && part !== "" && !(typeof part === "object" && !sizeOf(part))).length;
  const monthsOfBudgets = [settings.monthly_budgets, settings.budget_plan].reduce((sum, months) => sum + sizeOf(months), 0);
  return [
    ["Charges", sizeOf(store.transactions)],
    ["Moved to a category", sizeOf(settings.transaction_categories)],
    ["Split charges", sizeOf(settings.charge_splits)],
    ["Paybacks", flags.filter((flag) => flag && flag.payback).length],
    ["Keyword rules", sizeOf(settings.merchant_rules)],
    ["Budgets", sizeOf((settings.usual_budgets || {}).budgets) + sizeOf(settings.category_budgets)],
    ["Budget months", monthsOfBudgets],
    ["Goals", sizeOf(settings.savings_goals)],
    ["Notes and tags", sizeOf(settings.charge_notes)],
    ["Doubles answered", sizeOf(settings.duplicates_ok) + flags.filter((flag) => flag && flag.duplicate).length],
    ["Marked as bills", listSize("finance_os_bill_marks")],
    ["Saved filters", sizeOf(settings.saved_filters)],
    ["Tasks", sizeOf(settings.todo_items)],
    ["Wishlist", sizeOf(settings.wishlist)],
    ["Money coming and going", sizeOf(settings.expected_money)],
    ["Cards", sizeOf(settings.credit_cards) + sizeOf(settings.other_cards)],
    ["Card benefits and points", sizeOf(settings.card_benefits) + sizeOf(settings.other_points)],
    ["Bills and subscriptions", sizeOf(settings.monthly_bills_paid_from_checking) + sizeOf(settings.subscriptions_charged_to_cards)],
    ["Loans", sizeOf(settings.loans) || (settings.car_loan ? 1 : 0)],
    ["Pay details", filled(settings.paycheck) + filled(settings.paycheck_breakdown) + filled(settings.overtime)],
    ["One-time paychecks", sizeOf((settings.paycheck || {}).one_time_amount_overrides)],
    ["Time-off buckets", sizeOf((settings.pto || {}).buckets)],
    ["Retirement details", filled(settings.retirement)],
    ["HSA details", filled(settings.hsa)],
    ["Credit scores", sizeOf(settings.credit_scores)],
    ["Your own assets", sizeOf(settings.manual_assets)],
    ["Net worth days", sizeOf(settings.net_worth_history)],
    ["Investment days", listSize("finance_os_holdings_history")],
    ["Page layouts", sizeOf(settings.page_layouts) + (settings.home_layout ? 1 : 0) + (settings.spending_layout ? 1 : 0)],
  ].map(([label, count]) => ({ label, count }));
}

// The same text for the same content, whatever order its parts were saved in.
function sameOrderText(value) {
  if (Array.isArray(value)) return `[${value.map(sameOrderText).join(",")}]`;
  if (isPlainObject(value)) return `{${Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + sameOrderText(value[key])).join(",")}}`;
  return JSON.stringify(value) || "null";
}

// The names of your own data that differ between two sets of entries (settings are compared part by part). Empty = the same.
function backupDifferencesOf(firstEntries, secondEntries) {
  const contentOf = (entries, key) => { const parsed = parsedOrNull(entries[key] || "null"); return parsed === null ? entries[key] || "" : sameOrderText(parsed); };
  const names = [];
  for (const { key, kind, what } of BACKUP_REGISTRY) {
    if (kind !== "yours" || key === SETTINGS_KEY_IN_BACKUP) continue;
    if (contentOf(firstEntries, key) !== contentOf(secondEntries, key)) names.push(key === TRANSACTIONS_KEY_IN_BACKUP ? "Charges" : what);
  }
  const firstSettings = parsedOrNull(firstEntries[SETTINGS_KEY_IN_BACKUP] || "null") || {}, secondSettings = parsedOrNull(secondEntries[SETTINGS_KEY_IN_BACKUP] || "null") || {};
  for (const section of new Set([...Object.keys(firstSettings), ...Object.keys(secondSettings)])) {
    if (sameOrderText(firstSettings[section]) !== sameOrderText(secondSettings[section])) names.push(SETTINGS_REGISTRY[section] || section);
  }
  return names;
}

// ---- Loading a settings file, or adding a backup to what is here ----
// These parts are lists by name or id: what only the phone has is kept inside them too. Any other part comes whole from the file.
const SETTINGS_KEPT_BY_ENTRY = ["credit_cards", "card_masks", "account_masks", "card_expirations", "card_products", "card_point_values", "card_playbook_pins", "card_playbook_amounts", "bill_card_choices", "rewards", "transaction_categories", "charge_splits", "charge_notes", "charge_flags", "monthly_budgets", "category_budgets", "budget_plan", "page_layouts", "menu_labels", "starting_balances"];
const PAY_DETAILS_KEPT = ["one_time_amount_overrides", "split_deposits"];

// The file's settings win; anything the file does not have stays as it is on the phone, whatever it is called.
function settingsFromFileOver(fileSettings, phoneSettings) {
  const incoming = upgradeSettings(structuredClone(fileSettings)).settings; // before the phone's own version number is mixed in
  if (!phoneSettings) return incoming;
  const merged = { ...structuredClone(phoneSettings), ...Object.fromEntries(Object.entries(incoming).filter(([, value]) => value != null)) };
  for (const section of SETTINGS_KEPT_BY_ENTRY) {
    if (isPlainObject(incoming[section]) && isPlainObject(phoneSettings[section])) merged[section] = { ...phoneSettings[section], ...incoming[section] };
  }
  for (const cardKey of Object.keys(incoming.credit_cards || {})) merged.credit_cards[cardKey] = { ...((phoneSettings.credit_cards || {})[cardKey] || {}), ...incoming.credit_cards[cardKey] };
  if (isPlainObject(incoming.paycheck)) for (const detail of PAY_DETAILS_KEPT) {
    if (incoming.paycheck[detail] === undefined && (phoneSettings.paycheck || {})[detail] !== undefined) merged.paycheck = { ...merged.paycheck, [detail]: phoneSettings.paycheck[detail] };
  }
  return merged;
}

// ---- Restoring a full backup ----
// Works out everything the phone should hold afterwards, without touching anything. currentEntries: every "finance_" entry now.
//   keepExtras: false = exactly the backup. true = the backup wins, and what only this phone has stays.
//   sendToBothPhones: household sync should take the backup over newer changes from the other phone.
function entriesAfterRestore(currentEntries, backup, { keepExtras = false, sendToBothPhones = false, nowMs = Date.now() } = {}) {
  const fileEntries = entriesFromFullBackup(backup);
  const isCleared = (key) => (backupRegistryEntryOf(key) || {}).clearedOnRestore;
  const result = Object.fromEntries(Object.entries(currentEntries).filter(([key]) => !isCleared(key) && (keepExtras || !isBackedUpKey(key))));
  for (const [key, text] of Object.entries(fileEntries)) {
    const isUpkeep = (backupRegistryEntryOf(key) || {}).kind === "upkeep";
    if (!keepExtras || result[key] === undefined) { result[key] = text; continue; }
    if (!isUpkeep) result[key] = keepExtrasOf(key, result[key], text);
  }

  // The address and the key belong together. A phone that is already connected stays connected to its own relay.
  if (!fileEntries[RELAY_KEY_IN_BACKUP] && currentEntries[RELAY_KEY_IN_BACKUP] && currentEntries[RELAY_ADDRESS_IN_BACKUP]) result[RELAY_ADDRESS_IN_BACKUP] = currentEntries[RELAY_ADDRESS_IN_BACKUP];

  if (backup.notification_choices) {
    const pushDevice = parsedOrNull(currentEntries[PUSH_DEVICE_IN_BACKUP] || "null") || {};
    result[PUSH_DEVICE_IN_BACKUP] = JSON.stringify({ ...pushDevice, preferences: backup.notification_choices });
  }

  const upgraded = upgradeSettings(JSON.parse(result[SETTINGS_KEY_IN_BACKUP]));
  if (upgraded.changed) result[SETTINGS_KEY_IN_BACKUP] = JSON.stringify(upgraded.settings);
  const savedMs = Number(backup.saved_ms) || Number(fileEntries.finance_os_last_backup_ms) || Date.parse(backup.saved_on) || 0;
  const syncState = parsedOrNull(result.finance_sync_state || "null");
  if (sendToBothPhones) {
    const stamps = Object.fromEntries(syncedSections(upgraded.settings).map((section) => [section, nowMs]));
    result.finance_sync_state = JSON.stringify({ snapshot: snapshotOfSections(upgraded.settings), stamps, last_ms: nowMs });
  } else if (syncState && !(keepExtras && currentEntries.finance_sync_state)) {
    // Edits the backup holds that were never shared count from the day of the backup, not from today, so they cannot beat newer shared ones.
    const stamps = stampChangedSections(upgraded.settings, syncState.snapshot || {}, syncState.stamps || {}, savedMs);
    result.finance_sync_state = JSON.stringify({ ...syncState, snapshot: snapshotOfSections(upgraded.settings), stamps });
  }
  return result;
}

// One entry when both the phone and the backup have it and nothing on the phone may be lost.
function keepExtrasOf(key, phoneText, fileText) {
  const onPhone = parsedOrNull(phoneText), inFile = parsedOrNull(fileText);
  if (key === "finance_sync_on") return phoneText; // adding a backup never switches sharing on or off
  if (key === SETTINGS_KEY_IN_BACKUP) return JSON.stringify(settingsFromFileOver(inFile, onPhone));
  if (key === TRANSACTIONS_KEY_IN_BACKUP && isPlainObject(onPhone)) { // the phone's own copy of a charge is the newer one
    return JSON.stringify({ ...inFile, ...onPhone, ...Object.fromEntries(["cursors", "accounts", "transactions"].map((part) => [part, { ...inFile[part], ...onPhone[part] }])) });
  }
  if (Array.isArray(onPhone) && Array.isArray(inFile)) return JSON.stringify([...new Set([...onPhone, ...inFile])]);
  if (isPlainObject(onPhone) && isPlainObject(inFile)) return JSON.stringify({ ...onPhone, ...inFile });
  return fileText;
}

const financeEntriesOf = (storage) => Object.fromEntries(Array.from({ length: storage.length }, (unused, position) => storage.key(position)).filter((key) => key.startsWith("finance_")).map((key) => [key, storage.getItem(key)]));

// All or nothing: the phone ends up with exactly newEntries, checked by reading them back, or with exactly what it had.
// storage is localStorage (or a stand-in in tests). Returns true when everything is in.
function writeEntriesOrPutBack(storage, newEntries) {
  const entriesBefore = financeEntriesOf(storage);
  const replaceAllWith = (entries) => {
    for (const key of Object.keys(financeEntriesOf(storage))) storage.removeItem(key);
    for (const [key, text] of Object.entries(entries)) storage.setItem(key, text);
  };
  try {
    replaceAllWith(newEntries);
    if (sameOrderText(financeEntriesOf(storage)) !== sameOrderText(newEntries)) throw new Error("not everything was written");
    return true;
  } catch (error) {
    replaceAllWith(entriesBefore);
    return false;
  }
}

// ---- Typed numbers ----
// Reads a typed amount strictly: "1,250.50" and "$40" are fine; "12abc", "1.2.3" and "--5" are not.
// Returns { value } (NaN when the box was left empty) or { error }.
const LARGEST_TYPED_AMOUNT = 100000000; // anything bigger is almost surely a typo
function readTypedAmount(text, fieldName, allowNegative = false) {
  const cleaned = String(text ?? "").replace(/[$,\s]/g, "");
  if (cleaned === "") return { value: NaN };
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return { error: `${fieldName}: type a number, like 125 or 125.50.` };
  const value = Number(cleaned);
  if (value < 0 && !allowNegative) return { error: `${fieldName}: use a number that is 0 or more.` };
  if (Math.abs(value) > LARGEST_TYPED_AMOUNT) return { error: `${fieldName}: that number looks too big. Check for an extra digit.` };
  return { value };
}

// ---- Household sync (two phones, one relay) ----
// Each top-level setting is a "section" with a time stamp; when both phones changed the same section, the newer one wins.
// How the app looks (theme, menu, page layouts, alerts) stays on each phone.
const SYNC_LOCAL_ONLY = ["settings_version", "theme", "my_themes", "menu_order", "menu_labels", "hidden_tabs", "page_layouts", "home_layout", "spending_layout", "planner_layout", "notifications"];

function syncedSections(settings) {
  return Object.keys(settings || {}).filter((key) => !SYNC_LOCAL_ONLY.includes(key));
}

// snapshot: { section: json text } as it was at the last sync. Sections that changed since get the time now.
function stampChangedSections(settings, snapshot, stamps, now) {
  const updatedStamps = { ...stamps };
  for (const section of syncedSections(settings)) {
    if (snapshot[section] !== JSON.stringify(settings[section])) updatedStamps[section] = now;
  }
  return updatedStamps;
}

function snapshotOfSections(settings) {
  return Object.fromEntries(syncedSections(settings).map((section) => [section, JSON.stringify(settings[section])]));
}

// remote: { settings, stamps } or null. Returns the merged settings and stamps, and whether this phone or the relay needs the update.
function mergeSynced(localSettings, localStamps, remote, now) {
  const mergedSettings = { ...localSettings };
  const mergedStamps = { ...localStamps };
  const remoteSettings = (remote && remote.settings) || {};
  const remoteStamps = (remote && remote.stamps) || {};
  let phoneChanged = false, relayNeedsUpdate = false;
  // A household set up before the newer way of reading the bank keeps the old one: a new phone that joins follows it, never the reverse.
  const followsOlderHousehold = Boolean(remote && remote.settings && "bank_reading" in localSettings && !("bank_reading" in remoteSettings));
  if (followsOlderHousehold) { delete mergedSettings.bank_reading; phoneChanged = true; }
  const sections = new Set([...syncedSections(mergedSettings), ...syncedSections(remoteSettings)]);
  for (const section of sections) {
    const hasLocal = section in localSettings, hasRemote = section in remoteSettings;
    const localStamp = localStamps[section] || 0;
    // A checking number from a phone still on an older app (no checking_rule) never replaces one worked out by today's rules.
    const isOlderChecking = section === "starting_balances" && hasLocal && hasRemote && (remoteSettings[section].checking_rule || 0) < (localSettings[section].checking_rule || 0);
    const remoteStamp = isOlderChecking ? 0 : remoteStamps[section] || 0;
    if (hasLocal && hasRemote && JSON.stringify(localSettings[section]) === JSON.stringify(remoteSettings[section])) {
      mergedStamps[section] = Math.max(localStamp, remoteStamp);
    } else if (hasRemote && (!hasLocal || remoteStamp > localStamp)) {
      mergedSettings[section] = remoteSettings[section];
      mergedStamps[section] = remoteStamp;
      phoneChanged = true;
    } else {
      mergedStamps[section] = isOlderChecking ? now : localStamp || now; // something only this phone has counts as new
      relayNeedsUpdate = true;
    }
  }
  return { settings: mergedSettings, stamps: mergedStamps, phoneChanged, relayNeedsUpdate };
}

// What goes up to the relay: only the synced sections.
function syncedPart(settings) {
  return Object.fromEntries(syncedSections(settings).map((section) => [section, settings[section]]));
}

if (typeof module !== "undefined") module.exports = { SYNC_LOCAL_ONLY, syncedSections, stampChangedSections, snapshotOfSections, mergeSynced, syncedPart, SETTINGS_VERSION, upgradeSettings, BACKUP_KIND, BACKUP_FORMAT, BACKUP_REGISTRY, SETTINGS_REGISTRY, isBackedUpKey, backupChecksum, fullBackupOf, entriesFromFullBackup, backupProblemOf, backupCountsOf, backupDifferencesOf, settingsFromFileOver, entriesAfterRestore, financeEntriesOf, writeEntriesOrPutBack, readTypedAmount };
