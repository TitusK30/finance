// Made-up data that fills EVERY entry in BACKUP_REGISTRY and EVERY part in SETTINGS_REGISTRY, edge cases included.
// Used by backup.test.js and test-smoke/backup-round-trip.js. A new registry entry needs a value here (a test checks).
const longNote = "A very long note. ".repeat(400);
const day = (today, shift) => new Date(Date.parse(today + "T00:00:00Z") + shift * 86400000).toISOString().slice(0, 10);

function sampleTransactionStore(today) {
  const transactions = {};
  const add = (id, account_id, daysAgo, amount, name, category, more = {}) => { transactions[id] = { transaction_id: id, account_id, date: day(today, -daysAgo), amount, name, merchant_name: name, category, category_detail: "", pending: false, logo_url: null, ...more }; };
  add("moved", "card-3333", 1, 40, "Corner Market", "FOOD_AND_DRINK");
  add("split", "card-3333", 2, 100, "Big Box Store", "GENERAL_MERCHANDISE");
  add("split-too-big", "card-3333", 2, 20, "Small Store", "GENERAL_MERCHANDISE");
  add("owed", "card-4444", 3, 90, "Sample Diner", "FOOD_AND_DRINK");
  add("owed-zero", "card-4444", 3, 30, "Sample Cinema", "ENTERTAINMENT");
  add("paid-back", "card-4444", 4, 50, "Sample Tickets", "ENTERTAINMENT");
  add("double-1", "card-3333", 2, 12.34, "Sample Cafe", "FOOD_AND_DRINK");
  add("double-2", "card-3333", 2, 12.34, "Sample Cafe", "FOOD_AND_DRINK");
  add("real-1", "card-4444", 3, 8, "Sample Bakery", "FOOD_AND_DRINK");
  add("real-2", "card-4444", 3, 8, "Sample Bakery", "FOOD_AND_DRINK");
  add("posted", "card-3333", 1, 24, "Sample Grill", "FOOD_AND_DRINK", { was_pending_id: "was-pending", pending_amount: 20 });
  add("unicode", "card-3333", 4, 15.5, "Café Zoë 🍜 東京 \"quoted\" <b>\\", "FOOD_AND_DRINK");
  add("last-of-month", "card-3333", 0, 9.99, "Sample Kiosk", "OTHER", { date: "2026-05-31" });
  for (let daysAgo = 3; daysAgo < 120; daysAgo += 7) add(`pay-${daysAgo}`, "checking-1", daysAgo, -1800, "ACME PAYROLL", "INCOME");
  return {
    cursors: { "sample-item": "cursor-1" },
    accounts: Object.fromEntries([["checking-1", "1111", "depository", "checking"], ["savings-1", "2222", "depository", "savings"], ["card-3333", "3333", "credit", "credit card"], ["card-4444", "4444", "credit", "credit card"]]
      .map(([account_id, mask, type, subtype]) => [account_id, { account_id, mask, name: `Sample ${mask}`, type, subtype, login: "Sample Bank" }])),
    transactions,
  };
}

function sampleFullSettings(today) {
  const month = today.slice(0, 7), savedMs = Date.parse(today);
  const card = (display_name, close, due) => ({ display_name, credit_limit: 10000, statement_close_day: close, payment_due_day: due, payment_due_in_following_month: true, current_balance: 321.5,
    balances_by_statement: [{ statement_close_date: day(today, -10), payment_due_date: day(today, 12), balance: 250 }], dates_read: { close_day: close, due_day: due }, date_check: { close_day: 28, due_day: due, following: true } });
  return {
    settings_version: 2,
    starting_balances: { as_of_date: today, checking_balance: 3210.98, savings_balance: 5432.1 },
    minimum_checking_floor: 0,
    paycheck: { usual_take_home_amount: 1800, regular_take_home_amount: 1700, frequency: "weekly", pay_weekday: "Friday", one_time_amount_overrides: { [day(today, 40)]: 1650 }, deposit_text_contains: ["acme"], split_deposits: [{ account_mask: "2222", account_name: "Sample Savings", amount: 200 }], bank_read: { usual_take_home_amount: 1800 } },
    paycheck_breakdown: { gross: 2600, federal: 210, social_security: 161, medicare: 37, state: 0, health: 45, dental: 6, vision: 3, hsa: 50, pretax_percent: 6, roth_percent: 4, funds: [{ name: "Sample Index", percent: 100 }] },
    overtime: { gross_hourly_rate: 65, regular_hours_per_week: 40, multiplier: 1.5, paid_days_after_period_ends: 7 },
    pto: { buckets: [{ name: "PTO", hours: 41.5 }, { name: "Comp Time", hours: 0 }] },
    credit_cards: { example_card_a: card("Example Card A", 31, 25), example_card_b: card("Example Card B", 12, 8) },
    card_expirations: { example_card_a: "2030-01" },
    annual_card_fees: [{ card: "example_card_a", amount: 95, month: 3, day: 31 }],
    other_cards: [{ name: "Store card", expires: "2028-09" }],
    card_benefits: [{ name: "Travel credit", card: "example_card_a", total: 300, used: 75 }],
    card_order: ["example_card_b", "example_card_a"],
    card_products: { example_card_a: "none" },
    card_point_values: { chase_ur: 1.7 },
    card_playbook_pins: { dining: "example_card_a" },
    card_playbook_amounts: { dining: 333 },
    card_playbook_balance: 0,
    card_playbook_manual: { example_card_a: 150 },
    bill_card_choices: { streaming: "keep" },
    credit_utilization: { target_percent: 7, per_card: { example_card_b: 3 } },
    rewards: { example_card_a: { program: "Points", points_balance: 12345 }, example_card_b: { program: "Miles", points_balance: "678", hidden: true } },
    other_points: [{ name: "Sample Air", program: "Miles", points_balance: 999 }],
    points_order: ["other:Sample Air"],
    monthly_bills_paid_from_checking: [{ name: "Rent", amount: 1200, day_of_month: 31, is_expense: true, known_amounts: { [month]: 1234 }, bank_read: { amount: 1200 } }, { name: "Phone", amount: "60", day_of_month: 15, charge_text_contains: ["mobile"], last_month: "2027-02" }],
    subscriptions_charged_to_cards: [{ name: "Streaming", amount: 15.99, card: "example_card_a", day_of_month: 12, first_month: "2026-01" }],
    optional_monthly_variable_spending_allowance: 120,
    loans: [{ name: "Sample Loan", amount: 20000, annual_rate_percent: 5, payment: 400, first_payment_date: "2025-01-15", skipped_months: ["2025-07"], payment_text_contains: ["sample loan"] }],
    car_loan: null,
    account_masks: { checking: "1111", savings: "2222" },
    card_masks: { example_card_a: "3333", example_card_b: "4444" },
    bank_seen_keys: ["sample gym|15"],
    bank_reading: 1, other_paychecks: [{ name: "Sample second job", usual_take_home_amount: 300, frequency: "weekly", pay_weekday: "Friday" }],
    bank_suggestions: [{ key: "sample club", name: "Sample Club", amount: 17.99, day: 5, detected: { varies: false, accountType: "credit" } }],
    merchant_rules: [{ text: "sample kiosk", category: "Snacks 🍪" }],
    transaction_categories: { moved: "GROCERIES" },
    charge_splits: { split: [{ category: "GROCERIES", amount: 30 }, { category: "Gifts for the café", amount: 12.5 }], "split-too-big": [{ category: "GROCERIES", amount: 500 }] },
    charge_notes: { split: { note: longNote, tags: ["trip", "work"] }, unicode: { note: "🍜 naïve \u2028 line", tags: [] } },
    charge_flags: { owed: { payback: { who: "Friend", amount: 45, settled: false } }, "owed-zero": { payback: { who: "Work", amount: 0, settled: false } }, "paid-back": { payback: { who: "Friend", amount: 25, settled: true } }, "double-2": { duplicate: true }, "was-pending": { payback: { who: "Zoë", amount: 6, settled: false } } },
    duplicates_ok: ["real-1|real-2"],
    saved_filters: [{ name: "Big food", filter: { text: "sample", categories: ["FOOD_AND_DRINK"], min: 10 } }],
    transfers_ignore_text: ["my savings bank"],
    category_budgets: { GROCERIES: 111 },
    monthly_budgets: { [month]: { GROCERIES: 260, FOOD_AND_DRINK: 200, "Snacks 🍪": 15 }, "2026-05": { GROCERIES: 250 } },
    usual_budgets: { since: "2026-04", budgets: { GROCERIES: 240, FOOD_AND_DRINK: 180 } },
    budget_plan: { [month]: { extras: [{ kind: "trip", name: "Trip", amount: 400 }] } },
    budget_order: ["FOOD_AND_DRINK", "GROCERIES"],
    save_this_month: { month, amount: 350 },
    savings_goals: [{ name: "Emergency fund", target: 10000, saved: 2500 }, { name: "Follows savings", target: 8000, saved: 0, tracks_savings: true }, { name: "Done", target: 100, saved: 100 }],
    expected_money: [{ label: "Refund", kind: "in", date: day(today, 9), amount: 75 }, { label: "Gift", kind: "out", date: day(today, 11), amount: 60 }],
    wishlist: [{ name: "Tent", low: 100, high: 200, when: "soon", note: "green", got: false }],
    todo_items: [{ name: "Call the bank", due_date: day(today, 2), done: false }, { name: "Old task", due_date: null, done: true, done_ms: savedMs }],
    credit_scores: [{ date: day(today, -30), score: 740, source: "Sample Bureau" }, { date: today, score: 751, source: "Sample Bureau" }],
    net_worth_history: [{ date: day(today, -30), net_worth: 20000 }, { date: day(today, -1), net_worth: 21000.55 }],
    manual_assets: [{ name: "Car", value: 9000, updated: day(today, -5) }, { name: "Owed to a friend", value: -100, updated: day(today, -5) }],
    retirement: { balance: 45678.9, linked: true, birth_date: "1990-01-31", salary: 130000, match_rate: 50, match_up_to: 8, free_stock_mode: "dollars", free_stock_per_paycheck: 25, plan: { mode: "amount", amount: 150, per: "paycheck", retire_age: 60, return_percent: 6.5, goal_amount: 1500000 } },
    hsa: { provider: "Sample HSA", balance: 1500, weekly_contribution: 50, monthly_bill_payment: 40, medical_bill_remaining: 600, projection_includes_listed: true, expected_items: [{ label: "Glasses", kind: "out", date: day(today, 20), amount: 180 }] },
    transfer_advice_days: 45,
    theme: { mode: "light", style: "classic", name: "mine-sample", light_name: "ledger", changes: { dark: { accent: "#ffaa00" }, light: {}, look: { corners: "round" } } },
    my_themes: [{ id: "mine-sample", name: "Café 🎨 <b>", base: "ocean", style: "playful", changes: { dark: { background: "#101820", box: "#1a2530" }, light: { accent: "#0b5e83" }, look: { font: "rounded", density: "roomy" } } }],
    menu_order: ["spending", "home", "budget"],
    menu_labels: { spending: "Money out" },
    hidden_tabs: ["hsa"],
    home_layout: { order: ["balances", "outlook"], hidden: ["score"] },
    spending_layout: { order: [], hidden: [] },
    page_layouts: { bills: { order: [], hidden: [] } },
    notifications: { badge: false, kinds: { checkinglow: { on: false, days: 3 } } },
    planner_layout: { order: ["old"], hidden: [] },
  };
}

// Every "finance_" entry the phone can hold.
function sampleStoredEntries(today) {
  const settings = sampleFullSettings(today), savedMs = Date.parse(today + "T12:00:00Z");
  const snapshot = Object.fromEntries(Object.entries(settings).map(([section, value]) => [section, JSON.stringify(value)]));
  const json = {
    finance_os_settings: settings, finance_os_transactions: sampleTransactionStore(today), finance_os_bill_marks: ["sample gym|15", "Café 🍜|9.99"], finance_os_recurring_dismissed: ["sample club"],
    finance_price_changes_ignored: ["streaming|15.99"], finance_alerts_dismissed: { "low|2026": savedMs }, finance_os_bills_filter: { payers: null, range: "all", sort: "amount" },
    finance_balance_snapshots: { [day(today, -1)]: { checking: 3300, savings: 5400, cards: 600, retirement: 45000 } }, finance_os_holdings_history: { [day(today, -2)]: 45000, [day(today, -1)]: 45100 },
    finance_os_holdings: { as_of: day(today, -1), holdings: [], problems: [], relay_is_old: false }, finance_card_logos: {}, finance_checking_bank_days: { [day(today, -1)]: 3300 }, finance_card_payments_left_checking: {},
    finance_checking_held_days: { [day(today, -1)]: [{ id: "sample-payment", account_id: "card-3333", name: "Sample Card", amount: 60, date: day(today, -1), expected_by: day(today, 1), is_counted: false }] },
    finance_card_payments_not_counted: { "sample-payment": day(today, -1) }, finance_balance_times: { "checking-1": { label: "Checking", ms: savedMs, is_live: true } },
    finance_before_auto_setup: { credit_cards: {} }, finance_sync_state: { snapshot, stamps: { savings_goals: savedMs - 5000 }, last_ms: savedMs - 4000 },
    finance_os_pin: { salt: "sample-salt", hash: "sample-hash" }, finance_push_device: { device_id: "sample-device", device_secret: "sample-device-secret", is_on: true, public_key: "sample", preferences: { transactions: false, reminder_minute: 450, quiet_on: true } },
    finance_transactions_pulled: { "sample-item": savedMs }, finance_os_before_refresh: { credit_cards: {} },
  };
  const text = {
    finance_outlook_mode: "budget", finance_outlook_open: "yes", finance_playbook_open: "yes", finance_review_hidden_month: today.slice(0, 7), finance_os_hide_start_here: "yes", finance_always_live_balances: "off",
    finance_sync_on: "no", finance_relay_address: "https://relay.example.test", finance_relay_key: "sample-app-key-never-shown", finance_os_settings_file_name: "sample.json", finance_os_setup_done: "yes", finance_auto_setup_ms: String(savedMs - 9000),
    finance_auto_maintain_day: today, finance_last_refresh_ms: String(savedMs), finance_last_live_balance_day: today, finance_logos_backfilled: String(savedMs), finance_os_last_backup_ms: String(savedMs - 86400000),
    finance_settings_damaged_copy: "{damaged", finance_backup_phone_id: "sample-phone-id", finance_cloud_backup_ms: String(savedMs), finance_update_tried: "20260101a", finance_link_started: { token: "link-sample", ms: savedMs }, finance_history_loading_ms: String(savedMs), finance_restore_undo_ms: String(savedMs),
  };
  return { ...Object.fromEntries(Object.entries(json).map(([key, value]) => [key, JSON.stringify(value)])), ...text };
}

module.exports = { sampleStoredEntries, sampleFullSettings, sampleTransactionStore, day };
