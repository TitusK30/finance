// Set up: one calm hub where every setting lives, plus the guided first run.
// Every item opens in a bottom sheet and saves the moment you tap Save (there is no Apply button), so Set up, the tabs
// and the guided set-up all edit the same settings. Lists delete by swipe; tap or hold a row to edit it.
// Anything in the app can open one of these sheets with data-setup-open="key" (for example "addcard" on an empty Cards tab).

const SETUP_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const PAY_FREQUENCIES = [["weekly", "Every week"], ["biweekly", "Every 2 weeks"], ["semimonthly", "Twice a month"], ["monthly", "Once a month"]];
const DAY_CHOICES = Array.from({ length: 31 }, (unused, index) => [String(index + 1), String(index + 1)]);
const MONTH_CHOICES = Array.from({ length: 12 }, (unused, index) => [String(index + 1), new Date(2000, index, 1).toLocaleString("en-US", { month: "long" })]);
const SETUP_DONE_KEY = "finance_os_setup_done";
const AUTO_MAINTAIN_DAY_KEY = "finance_auto_maintain_day"; // the day bank-found items last followed the bank
const AUTO_SETUP_DONE_KEY = "finance_auto_setup_ms"; // when the bank history was last read to fill in set-up
const BEFORE_AUTO_SETUP_KEY = "finance_before_auto_setup"; // settings just before that, for Undo

function blankSettings() {
  return {
    starting_balances: { as_of_date: todayText(), checking_balance: 0, savings_balance: 0 },
    bank_reading: 2, // a new phone reads bank lines the newer way (spending.js); a phone set up before has no such part and keeps the old one
    minimum_checking_floor: 500,
    paycheck: { usual_take_home_amount: 0, pay_weekday: "Friday", one_time_amount_overrides: {} },
    credit_cards: {},
    monthly_bills_paid_from_checking: [],
    subscriptions_charged_to_cards: [],
    optional_monthly_variable_spending_allowance: null,
  };
}

// Settings to edit; a phone with none yet gets a blank set first, so every sheet works from the first tap.
function setupSettings() {
  if (!loadSettings()) saveSettings(blankSettings());
  return loadSettings();
}

function cardKeyFromName(name, settings) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "card";
  let cardKey = base;
  for (let number = 2; settings && settings.credit_cards[cardKey]; number++) cardKey = `${base}_${number}`;
  return cardKey;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function saveAndRefresh(settings, message = "Saved.") {
  saveSettings(settings);
  showEverything();
  showToast(message);
}

function wordsFromText(text) {
  return String(text || "").split(",").map((word) => word.trim()).filter(Boolean);
}

function hasRelay() {
  return Boolean(localStorage.getItem("finance_relay_address"));
}

// ---- Pay schedule ----

function payScheduleText(paycheck) {
  const frequency = paycheck.frequency || "weekly";
  if (frequency === "weekly") return `every ${paycheck.pay_weekday}`;
  if (frequency === "biweekly") return `every other ${paycheck.pay_weekday}`;
  if (frequency === "semimonthly") return `the ${(paycheck.semimonthly_days || [1, 15]).join(" & ")}`;
  return `day ${paycheck.month_day || 1} of the month`;
}

// Checks and writes the schedule picked in a sheet or the guided set-up. Returns an error message, or nothing.
function applyPaySchedule(paycheck, picked) {
  const frequency = picked.frequency || "weekly";
  if (frequency === "biweekly") {
    if (!picked.recentPayday) return "Pick a recent payday so the app knows which weeks you are paid.";
    if (new Date(picked.recentPayday + "T00:00:00Z").getUTCDay() !== WEEKDAY_NUMBERS[picked.weekday]) return `That date is not a ${picked.weekday}. Pick a recent ${picked.weekday} you were paid.`;
  }
  const firstDay = Number(picked.firstDay || 1), secondDay = Number(picked.secondDay || 15);
  if (frequency === "semimonthly" && firstDay === secondDay) return "Pick two different paydays.";
  paycheck.frequency = frequency;
  paycheck.pay_weekday = picked.weekday || paycheck.pay_weekday || "Friday";
  paycheck.biweekly_start_date = picked.recentPayday || undefined;
  paycheck.semimonthly_days = [firstDay, secondDay].sort((first, second) => first - second);
  paycheck.month_day = Number(picked.monthDay || 1);
}

function payScheduleFields(paycheck) {
  const [firstDay, secondDay] = paycheck.semimonthly_days || [1, 15];
  const isWeekly = (values) => ["weekly", "biweekly"].includes(values.frequency);
  return [
    { id: "frequency", label: "How often", chips: PAY_FREQUENCIES.map(([value, name]) => [value, name, "var(--c-4ade80)"]), value: paycheck.frequency || "weekly" },
    { id: "weekday", label: "Payday", chips: SETUP_WEEKDAYS.map((day) => [day, day.slice(0, 3), "var(--c-4ade80)"]), columns: 4, value: paycheck.pay_weekday || "Friday", showIf: isWeekly },
    { id: "recentPayday", label: "A recent payday", type: "date", hint: "So the app knows which weeks are paydays.", value: paycheck.biweekly_start_date || "", showIf: (values) => values.frequency === "biweekly" },
    { id: "firstDay", label: "First payday", options: DAY_CHOICES, value: String(firstDay), showIf: (values) => values.frequency === "semimonthly" },
    { id: "secondDay", label: "Second payday", options: DAY_CHOICES, value: String(secondDay), showIf: (values) => values.frequency === "semimonthly" },
    { id: "monthDay", label: "Paid on day", options: DAY_CHOICES, value: String(paycheck.month_day || 1), showIf: (values) => values.frequency === "monthly" },
  ];
}

// ---- Card statements typed by hand (a bank link fills these in on its own) ----

function closedAmountOf(card) {
  const closed = card && card.balances_by_statement ? card.balances_by_statement.find((statement) => !statement.still_accumulating) : null;
  return closed ? closed.amount : "";
}

function openAmountOf(card) {
  const open = card && card.balances_by_statement ? card.balances_by_statement.find((statement) => statement.still_accumulating) : null;
  return open ? open.amount : "";
}

// ---- Menu tabs you can hide. Home, Settings and Set up always stay. ----

const ALWAYS_SHOWN_TABS = ["home", "settings", "setup"];

function hideableTabs() {
  return PAGE_NAMES.filter((name) => !ALWAYS_SHOWN_TABS.includes(name));
}

function applyHiddenTabs(settings) {
  applyMenu(settings); // menu-and-pages.js: order, names, and hidden tabs moved to the Hidden list
}

// ---- The basics a forecast needs. Drives the ring on Set up and the Finish setting up card on Home. ----

function setupEssentials(settings) {
  return [
    { key: "paycheck", icon: "&#128181;", title: "Your paycheck", done: settings.paycheck.usual_take_home_amount > 0 },
    { key: "balances", icon: "&#127974;", title: "Checking balance", done: settings.starting_balances.checking_balance > 0 || hasRelay() },
    { key: "addcard", icon: "&#128179;", title: "A credit card", done: Object.keys(settings.credit_cards).length > 0 },
    { key: "addbill:checking", icon: "&#129534;", title: "A bill or subscription", done: settings.monthly_bills_paid_from_checking.length + settings.subscriptions_charged_to_cards.length > 0 },
    { key: "relay", icon: "&#128279;", title: "Bank link (optional)", done: hasRelay() },
  ];
}

function progressRingHtml(doneCount, totalCount) {
  const percent = Math.round((doneCount / totalCount) * 100);
  return `<div class="setup-ring" style="--ring:${percent}%"><b>${doneCount}</b><span>of ${totalCount}</span></div>`;
}

// ---- Editors: each key opens one sheet (or an existing tool). Used by Set up, the guided set-up, empty tabs and holds. ----

function editSetupItem(holdKey) {
  const colon = holdKey.indexOf(":");
  const kind = colon < 0 ? holdKey : holdKey.slice(0, colon);
  const key = colon < 0 ? "" : holdKey.slice(colon + 1);
  const actions = {
    bill: () => editBillItem("bill", Number(key)),
    sub: () => editBillItem("sub", Number(key)),
    card: () => openCardMenu(key),
    loan: () => openLoanEditor(Number(key)),
    addloan: () => openLoanEditor(null),
    addbenefit: () => addBenefitWithSheet(setupSettings()),
    theme: () => openThemeSheet(),
    menu: () => openMenuAndPages(),
    alerts: () => openNotificationCenter(),
    relay: () => openRelaySheet(),
    linkbank: () => (setupSettings().bank_reading === 2 ? linkMoreBanks() : openBankLink()),
    copykey: () => copyAppKey(),
    logins: () => openLinkedLogins(),
    guided: () => startGuidedSetup(),
    review: () => openReviewSheet(),
    autoread: () => { localStorage.removeItem(AUTO_SETUP_DONE_KEY); showToast("Reading your bank..."); refreshFromBank(false); },
    timeoff: () => { showPage("earnings"); const box = document.getElementById("page-pto"); if (box) setTimeout(() => box.scrollIntoView({ behavior: "smooth", block: "start" }), 60); showToast("Time off lives on Earnings. Hold a bucket to change it."); },
  };
  if (actions[kind]) return actions[kind]();
  const settings = setupSettings();
  const editor = setupEditorFor(kind, key, settings);
  // A tap way to delete, next to the swipe: it presses the row's own hidden control.
  const removeControl = () => document.querySelector(`#page-setup [data-setup-hold="${CSS.escape(holdKey)}"] .setup-remove`);
  if (editor && removeControl()) editor.extraAction = { label: "Delete", run: () => removeControl().click() };
  if (editor) openSetupItemSheet(editor, () => saveAndRefresh(settings, editor.savedText ? editor.savedText() : "Saved."));
}

// Split direct deposit: the part of each paycheck the employer sends straight to savings (first split account).
function splitToSavingsAmount(paycheck) {
  return ((paycheck.split_deposits || [])[0] || {}).amount || 0;
}

function saveSplitToSavings(settings, typedAmount) {
  const paycheck = settings.paycheck;
  if (!(typedAmount > 0)) { delete paycheck.split_deposits; return; }
  const splits = paycheck.split_deposits && paycheck.split_deposits.length ? paycheck.split_deposits : [{ account_mask: (settings.account_masks || {}).savings || null, account_name: "Savings" }];
  splits[0] = { ...splits[0], amount: Math.round(typedAmount * 100) / 100 };
  paycheck.split_deposits = splits;
}

function setupEditorFor(kind, key, settings) {
  const paycheck = settings.paycheck;
  const overrides = paycheck.one_time_amount_overrides || {};
  const cardChoices = Object.entries(settings.credit_cards).map(([cardKey, card]) => [cardKey, card.display_name]);
  const editors = {
    paycheck: () => ({
      title: "Your paycheck", icon: "&#128181;", accent: "var(--c-4ade80)",
      fields: [{ id: "takeHome", label: "Take-home per paycheck", isMoney: true, prefix: "$", placeholder: "0.00", hint: "What lands in checking, after taxes and deductions.", value: paycheck.usual_take_home_amount || "" },
        ...payScheduleFields(paycheck),
        { id: "regular", label: "Regular check with no overtime (optional)", isMoney: true, prefix: "$", placeholder: "same as above", value: paycheck.regular_take_home_amount ?? "" },
        { id: "toSavings", label: "Sent straight to savings each check (optional)", isMoney: true, prefix: "$", placeholder: "0.00", hint: "When your employer splits your direct deposit.", value: splitToSavingsAmount(paycheck) || "" }],
      save: (values) => {
        if (!(values.takeHome > 0)) return "Type your take-home pay.";
        const problem = applyPaySchedule(paycheck, values);
        if (problem) return problem;
        paycheck.usual_take_home_amount = Math.round(values.takeHome * 100) / 100;
        if (values.regular > 0) paycheck.regular_take_home_amount = Math.round(values.regular * 100) / 100; else delete paycheck.regular_take_home_amount;
        saveSplitToSavings(settings, values.toSavings);
      },
      savedText: () => `Paycheck saved: ${formatMoney(paycheck.usual_take_home_amount)} ${payScheduleText(paycheck)}${splitToSavingsAmount(paycheck) ? ` + ${formatMoney(splitToSavingsAmount(paycheck))} to savings` : ""}.`,
    }),
    hours: (overtime = settings.overtime || {}, rates = takeHomeRatesOf(settings)) => ({
      title: "Hours and overtime", icon: "&#9201;&#65039;", accent: "var(--c-f87171)",
      note: rates.perHour ? `Your take-home hour is ${formatMoney(rates.perHour)}: your regular check divided by your regular hours. An overtime hour brings home ${formatMoney(rates.perOvertimeHour)}.` : "Add your paycheck first; your take-home hour is worked out from it.",
      fields: [{ id: "hours", label: "Regular hours a week", isMoney: true, suffix: "hrs", placeholder: "40", value: overtime.regular_hours_per_week ?? 40 },
        { id: "multiplier", label: "Overtime pays", isMoney: true, suffix: "x", placeholder: "1.5", quick: [["1.5", "1.5x"], ["2", "2x"]], value: overtime.multiplier ?? 1.5 },
        { id: "days", label: "Paid this many days after the pay period ends", isMoney: true, suffix: "days", placeholder: "7", value: overtime.paid_days_after_period_ends ?? 7 },
        { id: "gross", label: "Hourly rate before taxes (optional)", isMoney: true, prefix: "$", hint: "Only used to work out your salary for Retirement.", value: overtime.gross_hourly_rate ?? "" }],
      save: (values) => {
        if (values.hours > 100 || values.multiplier > 5 || values.days > 31) return "Check the hours, the overtime number and the days.";
        settings.overtime = { ...overtime, regular_hours_per_week: values.hours > 0 ? values.hours : 40, multiplier: values.multiplier > 0 ? values.multiplier : 1.5,
          paid_days_after_period_ends: values.days >= 0 ? values.days : 7, gross_hourly_rate: values.gross > 0 ? values.gross : null };
      },
      savedText: () => { const saved = takeHomeRatesOf(settings); return saved.perHour ? `Saved: ${formatMoney(saved.perHour)} an hour, ${formatMoney(saved.perOvertimeHour)} overtime.` : "Saved."; },
    }),
    otherpay: (other = key === "" ? { name: "", frequency: "biweekly", pay_weekday: "Friday" } : settings.other_paychecks[Number(key)]) => ({
      title: key === "" ? "Add a paycheck" : other.name, icon: "&#128101;", accent: "var(--c-34d399)", saveLabel: key === "" ? "Add" : "Save",
      fields: [{ id: "name", label: "Whose pay, or where from", placeholder: "for example: Second job", value: other.name },
        { id: "takeHome", label: "Lands in checking each time", isMoney: true, prefix: "$", placeholder: "0.00", value: other.usual_take_home_amount || "" }, ...payScheduleFields(other)],
      save: (values) => {
        if (!values.name) return "Give it a name.";
        if (!(values.takeHome > 0)) return "Type how much lands in checking.";
        const updated = { ...other, name: values.name, usual_take_home_amount: Math.round(values.takeHome * 100) / 100 };
        const problem = applyPaySchedule(updated, values);
        if (problem) return problem;
        settings.other_paychecks = [...(settings.other_paychecks || [])];
        if (key === "") settings.other_paychecks.push(updated); else settings.other_paychecks[Number(key)] = updated;
      },
    }),
    override: () => ({
      title: key ? "One-time paycheck" : "Add a one-time paycheck", icon: "&#127873;", accent: "var(--c-4ade80)", saveLabel: key ? "Save" : "Add",
      note: "For a bonus or a short check. That payday uses this amount instead of your usual pay.",
      fields: [{ id: "date", label: "Payday", type: "date", value: key }, { id: "amount", label: "Amount that day", isMoney: true, prefix: "$", value: key ? overrides[key] : "" }],
      save: (values) => {
        if (!values.date || !(values.amount > 0)) return "Pick a payday and an amount more than 0.";
        if (key) delete overrides[key];
        paycheck.one_time_amount_overrides = { ...overrides, [values.date]: values.amount };
      },
    }),
    balances: () => ({
      title: "Balances", icon: "&#127974;", accent: "var(--c-5aa2ff)",
      note: hasRelay() ? "Your bank link fills these in on every refresh. Type them only to correct them until the next refresh." : "Type what is there today. A bank link fills these in for you later.",
      fields: [{ id: "checking", label: "Checking", isMoney: true, prefix: "$", value: settings.starting_balances.checking_balance || "" },
        { id: "savings", label: "Savings (optional)", isMoney: true, prefix: "$", value: settings.starting_balances.savings_balance || "" },
        { id: "retirement", label: "Retirement (optional)", isMoney: true, prefix: "$", value: (settings.retirement || {}).balance ?? "" }],
      save: (values) => {
        settings.starting_balances.checking_balance = values.checking >= 0 ? values.checking : 0;
        settings.starting_balances.savings_balance = values.savings >= 0 ? values.savings : 0;
        settings.starting_balances.as_of_date = todayText();
        settings.retirement = { ...(settings.retirement || {}), balance: values.retirement >= 0 ? values.retirement : null };
      },
    }),
    floor: () => ({
      title: "Safety floor", icon: "&#128735;&#65039;", accent: "var(--c-fbbf24)",
      note: "The app warns you before checking would drop below this.",
      fields: [{ id: "floor", label: "Warn me below", isMoney: true, prefix: "$", quick: [["0", "$0"], ["250", "$250"], ["500", "$500"], ["1000", "$1,000"]], value: settings.minimum_checking_floor ?? 500 }],
      save: (values) => { settings.minimum_checking_floor = values.floor >= 0 ? values.floor : 0; },
      savedText: () => `Floor set to ${formatMoney(settings.minimum_checking_floor)}.`,
    }),
    everyday: () => ({
      title: "Everyday spending", icon: "&#128722;", accent: "var(--c-fb923c)",
      note: "Groceries, gas, eating out. The forecast takes it out of checking a week at a time, so the low point is realistic. Leave it empty if your cards pay for these.",
      fields: [{ id: "allowance", label: "About this much a month", isMoney: true, prefix: "$", quick: [["300", "$300"], ["600", "$600"], ["1000", "$1,000"], ["1500", "$1,500"]], value: settings.optional_monthly_variable_spending_allowance ?? "" }],
      save: (values) => { settings.optional_monthly_variable_spending_allowance = values.allowance > 0 ? values.allowance : null; },
    }),
    addcard: () => cardBasicsEditor(settings, null),
    cardbasics: () => cardBasicsEditor(settings, key),
    cardrewards: (reward = (settings.rewards || {})[key] || {}) => ({
      title: `${settings.credit_cards[key].display_name}: rewards`, icon: "&#11088;", accent: "var(--c-a78bfa)",
      fields: [{ id: "program", label: "Rewards program", placeholder: "for example: Chase points", value: reward.program && reward.program !== "Points" ? reward.program : "" },
        { id: "points", label: "Points balance (optional)", isMoney: true, value: reward.points_balance ?? "" }],
      save: (values) => {
        settings.rewards = settings.rewards || {};
        settings.rewards[key] = { ...reward, program: values.program || "Points", points_balance: values.points >= 0 ? values.points : null };
      },
    }),
    goal: (utilization = settings.credit_utilization || {}) => ({
      title: "Utilization goal", icon: "&#127919;", accent: "var(--c-2dd4bf)",
      note: "How much of each limit you want a statement to show. Lower helps a credit score; each card can have its own goal on the Cards tab.",
      fields: [{ id: "percent", label: "Goal", isMoney: true, suffix: "%", quick: [["1", "1%"], ["9", "9%"], ["29", "29%"]], value: utilization.target_percent ?? 9 }],
      save: (values) => {
        if (!(values.percent > 0) || values.percent > 100) return "Type a goal from 1 to 100%.";
        settings.credit_utilization = { ...utilization, target_percent: values.percent };
      },
    }),
    cardtarget: (card = settings.credit_cards[key], target = cardTargetFor(settings, key)) => ({
      title: `Goal for ${card.display_name}`, icon: "&#127919;", accent: "var(--c-2dd4bf)", saveLabel: "Save goal",
      fields: [{ id: "kind", label: "Set the goal as", chips: [["percent", "Percent of limit", "var(--c-2dd4bf)"], ["dollars", "Dollar amount", "var(--c-5aa2ff)"]], value: target.kind },
        { id: "value", label: `Goal (empty uses the main ${settings.credit_utilization.target_percent ?? 9}%)`, isMoney: true, placeholder: "for example 9 or 500", value: target.isOwn ? target.value : "" }],
      save: (values) => {
        settings.credit_utilization = settings.credit_utilization || {};
        const perCard = { ...(settings.credit_utilization.per_card || {}) };
        if (Number.isNaN(values.value)) delete perCard[key];
        else {
          const typed = cardTargetFromText((values.kind === "dollars" ? "$" : "") + values.value);
          if (!typed || typed.error) return typed ? typed.error : "Type a goal more than 0.";
          perCard[key] = typed;
        }
        settings.credit_utilization.per_card = perCard;
      },
    }),
    cardfacts: (card = settings.credit_cards[key], fee = settings.annual_card_fees.find((entry) => entry.card === key)) => ({
      title: `${card.display_name}: expiry and fee`, icon: "&#128197;", accent: "var(--c-a78bfa)",
      fields: [{ id: "expires", label: "Card expires (month)", type: "month", value: settings.card_expirations[key] || "" },
        { id: "fee", label: "Annual fee (empty if none)", isMoney: true, prefix: "$", value: fee ? fee.amount : "" },
        { id: "month", label: "Fee is charged in", options: MONTH_CHOICES, value: fee ? String(fee.month) : "1", showIf: (values) => Number(values.fee) > 0 },
        { id: "day", label: "On day", options: DAY_CHOICES, value: fee ? String(fee.day || 1) : "1", showIf: (values) => Number(values.fee) > 0 }],
      save: (values) => {
        if (values.expires) settings.card_expirations[key] = values.expires;
        else delete settings.card_expirations[key];
        settings.annual_card_fees = settings.annual_card_fees.filter((entry) => entry.card !== key);
        if (values.fee > 0) settings.annual_card_fees.push({ card: key, amount: values.fee, month: Number(values.month), day: Number(values.day) });
      },
    }),
    othercard: (otherCard = settings.other_cards[Number(key)]) => ({
      title: "Edit card", icon: "&#128179;", accent: "var(--c-5aa2ff)",
      fields: [{ id: "name", label: "Card name", value: otherCard.name }, { id: "expires", label: "Expires (month, optional)", type: "month", value: otherCard.expires || "" }],
      save: (values) => {
        if (!values.name) return "Give the card a name.";
        const updated = { ...otherCard, name: values.name, expires: values.expires };
        if (!values.expires) delete updated.expires;
        settings.other_cards[Number(key)] = updated;
      },
    }),
    newothercard: () => ({
      title: "Add other card", icon: "&#128179;", accent: "var(--c-5aa2ff)", saveLabel: "Add card",
      note: "A debit or store card you only want to keep an eye on the expiry of.",
      fields: [{ id: "name", label: "Card name", placeholder: "for example: Debit card" }, { id: "expires", label: "Expires (month, optional)", type: "month", value: "" }],
      save: (values) => {
        if (!values.name) return "Give the card a name.";
        settings.other_cards.push({ name: values.name, ...(values.expires ? { expires: values.expires } : {}) });
      },
    }),
    benefit: (benefit = settings.card_benefits[Number(key)]) => ({
      title: "Edit benefit", icon: "&#127873;", accent: "var(--c-a78bfa)",
      fields: [{ id: "name", label: "Benefit", value: benefit.name }, { id: "card", label: "Card", chips: benefitCardChipsFor(settings), value: benefit.card },
        { id: "total", label: "Total credit", isMoney: true, prefix: "$", value: benefit.total }, { id: "used", label: "Already used", isMoney: true, prefix: "$", value: benefit.used || 0 }],
      save: (values) => {
        if (!values.name || !(values.total > 0)) return "Give the benefit a name and a total amount.";
        settings.card_benefits[Number(key)] = { ...benefit, name: values.name, card: values.card, total: values.total, used: values.used || 0 };
      },
    }),
    addbill: () => addBillEditor(settings, key),
    hsa: (hsa = settings.hsa || {}) => ({
      title: "Health savings (HSA)", icon: "&#129658;", accent: "var(--c-ff6b6b)",
      fields: [{ id: "provider", label: "Provider (optional)", placeholder: "for example: your HSA bank", value: hsa.provider || "" },
        { id: "balance", label: "Balance", isMoney: true, prefix: "$", value: hsa.balance ?? "" },
        { id: "weekly", label: "You put in each week", isMoney: true, prefix: "$", value: hsa.weekly_contribution ?? "" },
        { id: "billPayment", label: "Medical bill payment a month (optional)", isMoney: true, prefix: "$", value: hsa.monthly_bill_payment ?? "" },
        { id: "billLeft", label: "Medical bill still owed (optional)", isMoney: true, prefix: "$", value: hsa.medical_bill_remaining ?? "" }],
      save: (values) => {
        const kept = (amount) => (amount >= 0 ? amount : null);
        settings.hsa = { ...hsa, provider: values.provider, balance: kept(values.balance), weekly_contribution: kept(values.weekly), monthly_bill_payment: kept(values.billPayment), medical_bill_remaining: kept(values.billLeft) };
      },
    }),
    depositwords: () => ({
      title: "Paycheck words", icon: "&#128176;", accent: "var(--c-4ade80)",
      note: "Paychecks that say payroll or direct deposit are found on their own. Add a word from your deposit (like your employer) if yours is missed.",
      fields: [{ id: "words", label: "Words in your paycheck deposit", placeholder: "separate with commas", value: (paycheck.deposit_text_contains || []).join(", ") }],
      save: (values) => { const words = wordsFromText(values.words); if (words.length) paycheck.deposit_text_contains = words; else delete paycheck.deposit_text_contains; },
    }),
    savingswords: () => ({
      title: "Savings transfer words", icon: "&#128055;", accent: "var(--c-2dd4bf)",
      note: "Moves to your savings account are not spending. Add the savings bank's name as it shows on checking, and those moves go to the Savings block instead.",
      fields: [{ id: "words", label: "Savings account name on bank charges", placeholder: "separate with commas", value: (settings.transfers_ignore_text || []).join(", ") }],
      save: (values) => { settings.transfers_ignore_text = wordsFromText(values.words); },
    }),
    rule: (rule = key === "" ? { text: "", category: "GROCERIES" } : settings.merchant_rules[Number(key)]) => ({
      title: key === "" ? "Add a category rule" : "Category rule", icon: "&#127991;&#65039;", accent: "var(--c-fb923c)", saveLabel: key === "" ? "Add rule" : "Save",
      note: key === "" ? "When a charge contains this word, it goes in the category you pick. Your rules win over the built-in ones, past charges too." : "",
      fields: [{ id: "text", label: "Charge contains", placeholder: "a store or word", value: rule.text },
        { id: "category", label: "Count it as", options: [...Object.entries(CATEGORY_NAMES), ...(CATEGORY_NAMES[rule.category] ? [] : [[rule.category, rule.category]])], value: rule.category }],
      save: (values) => {
        if (!values.text) return "Type a store name or word to look for.";
        const updated = { ...rule, text: values.text, category: values.category };
        if (key === "") settings.merchant_rules = [...(settings.merchant_rules || []), updated];
        else settings.merchant_rules[Number(key)] = updated;
      },
    }),
  };
  return editors[kind] ? editors[kind]() : null;
}

// Add or edit a card's basics. Rewards, its own goal, expiry and fee live in their own short sheets (tap the card).
function cardBasicsEditor(settings, cardKey) {
  const existing = cardKey ? settings.credit_cards[cardKey] : null;
  return {
    title: existing ? existing.display_name : "Add a credit card", icon: "&#128179;", accent: "var(--c-a78bfa)", saveLabel: existing ? "Save" : "Add card",
    fields: [{ id: "name", label: "Card name", placeholder: "for example: Visa Rewards", value: existing ? existing.display_name : "" },
      { id: "limit", label: "Credit limit", isMoney: true, prefix: "$", value: existing ? existing.credit_limit : "" },
      { id: "closeDay", label: "Statement closes on day", options: DAY_CHOICES, value: existing ? String(existing.statement_close_day) : "1" },
      { id: "dueDay", label: "Payment due on day", options: DAY_CHOICES, value: existing ? String(existing.payment_due_day) : "25" },
      { id: "dueWhen", label: "The due date is in", chips: [["next", "The next month", "var(--c-a78bfa)"], ["same", "The same month", "var(--c-5aa2ff)"]], value: !existing || existing.payment_due_in_following_month ? "next" : "same" },
      { id: "closed", label: "Owed on the last statement (optional)", isMoney: true, prefix: "$", hint: hasRelay() ? "Your bank link fills this in." : "A bank link fills this in later.", value: closedAmountOf(existing) },
      { id: "open", label: "Spent since it closed (optional)", isMoney: true, prefix: "$", value: openAmountOf(existing) }],
    save: (values) => {
      if (!values.name) return "Give the card a name.";
      if (!(values.limit > 0)) return "Type the credit limit.";
      const key = cardKey || cardKeyFromName(values.name, settings);
      const previous = settings.credit_cards[key] || {};
      settings.credit_cards[key] = { ...previous, display_name: values.name, credit_limit: values.limit, current_balance: previous.current_balance ?? 0, balances_by_statement: previous.balances_by_statement || [],
        statement_close_day: Number(values.closeDay), payment_due_day: Number(values.dueDay), payment_due_in_following_month: values.dueWhen === "next" };
      const closedTyped = values.closed > 0 ? values.closed : 0, openTyped = values.open > 0 ? values.open : 0;
      if (closedTyped !== (closedAmountOf(previous) || 0) || openTyped !== (openAmountOf(previous) || 0)) {
        settings.credit_cards[key].balances_by_statement = statementsFromTypedAmounts(settings.credit_cards[key], closedTyped, openTyped, todayText());
        settings.credit_cards[key].current_balance = Math.round((closedTyped + openTyped) * 100) / 100;
      }
      settings.rewards = settings.rewards || {};
      settings.rewards[key] = settings.rewards[key] || { program: "Points", points_balance: null };
    },
    savedText: () => (existing ? `${existing.display_name} saved.` : "Card added. Tap it for rewards, its own goal, expiry and fee."),
  };
}

// Add a bill or subscription. payerKey "checking", "card" (the first card) or a card key picks where it is paid from.
function addBillEditor(settings, payerKey) {
  const cardKeys = Object.keys(settings.credit_cards);
  const firstPayer = payerKey === "card" ? cardKeys[0] || "checking" : payerKey && (payerKey === "checking" || settings.credit_cards[payerKey]) ? payerKey : "checking";
  return {
    title: firstPayer === "checking" ? "Add a bill" : "Add a subscription", icon: firstPayer === "checking" ? "&#129534;" : "&#128257;", accent: firstPayer === "checking" ? "var(--c-fbbf24)" : "var(--c-2dd4bf)", saveLabel: "Add",
    fields: [{ id: "name", label: "Name", placeholder: firstPayer === "checking" ? "for example: Rent" : "for example: Streaming", value: "" },
      { id: "amount", label: "Amount", isMoney: true, prefix: "$", value: "" },
      { id: "day", label: "Day of the month", options: DAY_CHOICES, value: "1" },
      { id: "payer", label: "Paid from", chips: ["checking", ...cardKeys].map((key) => [key, payerName(settings, key), payerColor(settings, key)]), value: firstPayer },
      { id: "varies", label: "The amount", chips: [["same", "Stays the same", "var(--c-4ade80)"], ["varies", "Changes monthly", "var(--c-fbbf24)"]], value: "same", showIf: (values) => values.payer === "checking" },
      { id: "words", label: "Shows on the bank as (optional)", placeholder: "if different from the name", hint: "Helps the app spot the charge. Separate words with commas.", value: "" }],
    save: (values) => {
      if (!values.name) return "Give it a name.";
      if (!(values.amount > 0)) return "Type an amount more than 0.";
      const words = wordsFromText(values.words);
      const item = { name: values.name, amount: values.amount, day_of_month: Number(values.day), ...(words.length ? { charge_text_contains: words } : {}) };
      if (values.payer === "checking") settings.monthly_bills_paid_from_checking.push({ ...item, ...(values.varies === "varies" ? { is_estimate: true, amount_changes_every_month: true } : {}) });
      else settings.subscriptions_charged_to_cards.push({ ...item, card: values.payer });
    },
    savedText: () => "Added. It shows on Bills and in your forecast.",
  };
}

// Tap a card: its short sheets in one chooser.
async function openCardMenu(cardKey) {
  const settings = setupSettings();
  const card = settings.credit_cards[cardKey];
  if (!card) return;
  const ownGoal = cardTargetFor(settings, cardKey);
  const fee = settings.annual_card_fees.find((entry) => entry.card === cardKey);
  const picked = await askChoice(card.display_name, [
    { title: "Limit and statement days", detail: `${formatMoney(card.credit_limit)} · closes ${card.statement_close_day} · due ${card.payment_due_day}`, value: "cardbasics", wide: true },
    { title: "Its own goal", detail: ownGoal.isOwn ? (ownGoal.kind === "dollars" ? "$" + ownGoal.value : ownGoal.value + "%") : "Uses the main goal", value: "cardtarget", wide: true },
    { title: "Expiry and annual fee", detail: [settings.card_expirations[cardKey] ? "expires " + settings.card_expirations[cardKey] : "", fee ? formatMoney(fee.amount) + " fee" : "no fee"].filter(Boolean).join(" · "), value: "cardfacts", wide: true },
    { title: "Rewards and points", detail: ((settings.rewards || {})[cardKey] || {}).program || "Points", value: "cardrewards", wide: true },
    ...(document.querySelector(`#page-setup [data-setup-remove-card="${CSS.escape(cardKey)}"]`) ? [{ title: "Remove this card", detail: "Asks first", value: "remove", wide: true }] : []),
  ], "category-picker");
  if (picked === "remove") { removeSetupItem({ dataset: { setupRemoveCard: cardKey } }, setupSettings()); return; }
  if (picked) editSetupItem(`${picked}:${cardKey}`);
}

// Opens the relay's Link a bank page, where a bank is picked and signed into with Plaid.
function openBankLink() {
  const address = localStorage.getItem("finance_relay_address");
  if (!address) { showToast("Connect your relay first, then link a bank."); return openRelaySheet(); }
  window.open(address + "/link", "_blank");
  showToast("Link your bank on that page, then come back and pull down to refresh.");
}

// ---- Set up: a short hub, and one page behind each of its buttons (the same pieces as Settings, see settings-nav.js) ----

const SETUP_PARTS = {
  pay: { title: "Your pay", icon: "pay", color: "var(--hue-green)" },
  checking: { title: "Checking", icon: "coins", color: "var(--hue-blue)" },
  cards: { title: "Credit cards", icon: "card", color: "var(--hue-violet)" },
  bills: { title: "Bills", icon: "receipt", color: "var(--hue-amber)" },
  loans: { title: "Loans", icon: "car", color: "var(--hue-slate)" },
  health: { title: "Health", icon: "heart", color: "var(--hue-red)" },
  charges: { title: "Charge rules", icon: "tag", color: "var(--hue-orange)" },
};
let setupPartOpen = ""; // "" is the hub; kept in memory only
const openSetupSections = new Set(["cards", "loans"]); // lists that are open: these two are the one thing on their page

const setupRowHtml = (openKey, icon, color, title, value, extraClass = "") =>
  `<button class="settings-row${extraClass}" data-setup-open="${openKey}" style="--row-color:var(--hue-${color})">${settingsIconHtml(icon)}<span class="settings-text"><b>${title}</b><span>${value}</span></span></button>`;

// A folding list (cards, bills, ...): the summary row shows the count, the open list has swipe-to-delete rows and an Add row.
function setupListHtml(sectionKey, icon, color, title, summary, itemsHtml, addKey, addLabel) {
  return `<details class="setup-list" data-setup-section="${sectionKey}" style="--row-color:var(--hue-${color})"${openSetupSections.has(sectionKey) ? " open" : ""}>
    <summary class="settings-row">${settingsIconHtml(icon)}<span class="settings-text"><b>${title}</b><span>${summary}</span></span></summary>
    <div class="setup-list-body">${itemsHtml}<button class="setup-add-row" data-setup-open="${addKey}">+ ${addLabel}</button></div></details>`;
}

function setupItemHtml(openKey, title, detail, amount, removeAttribute) {
  return `<div class="setup-item swipe-item" role="button" tabindex="0" data-setup-open="${openKey}" data-setup-hold="${openKey}"><span class="setup-item-text"><b>${escapeHtml(title)}</b><span>${detail}</span></span>${amount ? `<b class="setup-item-amount">${amount}</b>` : ""}<button class="setup-remove" ${removeAttribute}></button></div>`;
}

const setupGroupHtml = (rowsHtml) => `<div class="settings-list">${rowsHtml}</div>`;

// The lists on each page. Every row opens its own sheet; every list deletes by swipe.
const setupPartBody = {
  pay: (settings, paycheck = settings.paycheck, rates = takeHomeRatesOf(settings), otherPay = settings.other_paychecks || []) => {
    const overrides = Object.entries(paycheck.one_time_amount_overrides || {}).sort(([first], [second]) => first.localeCompare(second));
    return setupGroupHtml(setupRowHtml("paycheck", "pay", "green", "Paycheck", paycheck.usual_take_home_amount ? `${formatMoney(paycheck.usual_take_home_amount)} ${payScheduleText(paycheck)}${splitToSavingsAmount(paycheck) ? ` · ${formatMoney(splitToSavingsAmount(paycheck))} to savings` : ""}` : "Not set yet", paycheck.usual_take_home_amount ? "" : " is-missing")
        + setupRowHtml("hours", "clock", "orange", "Hours and overtime", rates.perHour ? `${formatMoney(rates.perHour)} an hour · ${formatMoney(rates.perOvertimeHour)} overtime` : `${(settings.overtime || {}).regular_hours_per_week ?? 40} hrs a week`))
      + setupGroupHtml(setupListHtml("overrides", "gift", "teal", "One-time paychecks", overrides.length ? plural(overrides.length, "payday") : "A bonus or a short check",
          overrides.map(([date, amount]) => setupItemHtml(`override:${date}`, formatDate(date), "instead of your usual pay", formatMoney(amount), `data-setup-remove-override="${date}"`)).join(""), "override", "Add a one-time paycheck")
        + (settings.bank_reading === 2 || otherPay.length ? setupListHtml("otherpay", "people", "blue", "Other paychecks", otherPay.length ? otherPay.map((other) => escapeHtml(other.name)).join(", ") : "A second job or a partner's pay",
          otherPay.map((other, position) => setupItemHtml(`otherpay:${position}`, other.name, payScheduleText(other), formatMoney(other.usual_take_home_amount), `data-setup-remove-otherpay="${position}"`)).join(""), "otherpay:", "Add a paycheck") : ""));
  },
  checking: (settings) => setupGroupHtml(
    setupRowHtml("balances", "coins", "blue", "Balances", `Checking ${formatMoney(settings.starting_balances.checking_balance || 0)}${checkingBankNote(settings) ? ` (${checkingBankNote(settings)})` : ""}${settings.starting_balances.savings_balance ? ` · Savings ${formatMoney(settings.starting_balances.savings_balance)}` : ""}${hasRelay() ? " · from your bank" : ""}`)
    + setupRowHtml("floor", "shield", "amber", "Safety floor", `Warn me below ${formatMoney(settings.minimum_checking_floor ?? 0)}`)
    + setupRowHtml("everyday", "cart", "orange", "Everyday spending", settings.optional_monthly_variable_spending_allowance ? `${formatMoney(settings.optional_monthly_variable_spending_allowance)} a month` : "Not counted")),
  cards: (settings, cards = Object.entries(settings.credit_cards)) => setupGroupHtml(
      setupListHtml("cards", "card", "violet", "Your cards", cards.length ? plural(cards.length, "card") : "None yet",
        cards.map(([cardKey, card]) => setupItemHtml(`card:${cardKey}`, card.display_name, `closes ${card.statement_close_day} · due ${card.payment_due_day}`, formatMoney(card.credit_limit).replace(/\.00$/, ""), `data-setup-remove-card="${cardKey}"`)).join(""), "addcard", "Add a card"))
    + setupGroupHtml(setupRowHtml("goal", "target", "teal", "Utilization goal", `${(settings.credit_utilization || {}).target_percent ?? 9}% of each limit`)
      + setupListHtml("benefits", "gift", "pink", "Card credits and perks", settings.card_benefits.length ? plural(settings.card_benefits.length, "benefit") : "Travel credits, free nights",
        settings.card_benefits.map((benefit, position) => setupItemHtml(`benefit:${position}`, benefit.name, escapeHtml(benefitCardName(settings, benefit)), `${formatMoney(benefit.used || 0).replace(/\.00$/, "")} of ${formatMoney(benefit.total).replace(/\.00$/, "")}`, `data-setup-remove-benefit="${position}"`)).join(""), "addbenefit", "Add a benefit")
      + setupListHtml("othercards", "card", "slate", "Other cards", settings.other_cards.length ? plural(settings.other_cards.length, "card") : "Debit or store cards, expiry only",
        settings.other_cards.map((otherCard, position) => setupItemHtml(`othercard:${position}`, otherCard.name, otherCard.expires ? `expires ${escapeHtml(otherCard.expires)}` : "no expiry", "", `data-setup-remove-othercard="${position}"`)).join(""), "newothercard", "Add a card")),
  bills: (settings, bills = settings.monthly_bills_paid_from_checking, subscriptions = settings.subscriptions_charged_to_cards, hasCards = Object.keys(settings.credit_cards).length > 0) => setupGroupHtml(
    setupListHtml("bills", "receipt", "amber", "From checking", bills.length ? `${plural(bills.length, "bill")} · ${monthlyTotalText(bills)} a month` : "Rent, power, phone",
      bills.map((bill, position) => setupItemHtml(`bill:${position}`, bill.name, `${bill.every_days ? whenWordsOf(bill) : `day ${bill.day_of_month || (bill.assumed_days_of_month || []).join(", ")}`}${bill.amount_changes_every_month ? " · changes" : ""}`, formatMoney(bill.amount), `data-setup-remove-bill="${position}"`)).join(""), "addbill:checking", "Add a bill")
    + setupListHtml("subs", "sync", "teal", "On cards", subscriptions.length ? `${plural(subscriptions.length, "subscription")} · ${monthlyTotalText(subscriptions)} a month` : "Streaming, gym, apps",
      subscriptions.map((subscription, position) => setupItemHtml(`sub:${position}`, subscription.name, `${escapeHtml((settings.credit_cards[subscription.card] || {}).display_name || "card")} · ${subscription.every_days ? whenWordsOf(subscription) : `day ${subscription.day_of_month || (subscription.assumed_days_of_month || []).join(", ")}`}`, formatMoney(subscription.amount), `data-setup-remove-subscription="${position}"`)).join(""), hasCards ? "addbill:card" : "addcard", hasCards ? "Add a subscription" : "Add a card first")),
  loans: (settings, loans = loansOf(settings)) => setupGroupHtml(
    setupListHtml("loans", "car", "slate", "Your loans", loans.length ? plural(loans.length, "loan") : "Car, mortgage, student",
      loans.map((loan, position) => setupItemHtml(`loan:${position}`, loan.name, `${loan.annual_rate_percent}% interest`, `${formatMoney(loan.payment)}/mo`, `data-setup-remove-loan="${position}"`)).join(""), "addloan", "Add a loan")),
  health: (settings) => setupGroupHtml(
    setupRowHtml("hsa", "heart", "red", "HSA", settings.hsa && settings.hsa.balance != null ? `${formatMoney(settings.hsa.balance)}${settings.hsa.provider ? " · " + escapeHtml(settings.hsa.provider) : ""}` : "Not set")
    + setupRowHtml("timeoff", "sun", "teal", "Time off", "PTO and comp time, on Earnings")),
  charges: (settings, payWords = settings.paycheck.deposit_text_contains || [], savingsWords = settings.transfers_ignore_text || [], rules = settings.merchant_rules || []) => setupGroupHtml(
    setupRowHtml("depositwords", "pay", "green", "Paycheck words", payWords.length ? escapeHtml(payWords.join(", ")) : "Found on their own")
    + setupRowHtml("savingswords", "coins", "teal", "Savings transfers", savingsWords.length ? escapeHtml(savingsWords.join(", ")) : "Not set")
    + setupListHtml("rules", "tag", "orange", "Category rules", rules.length ? plural(rules.length, "rule") : "Your own store to category picks",
      rules.map((rule, position) => setupItemHtml(`rule:${position}`, rule.text, escapeHtml(CATEGORY_NAMES[rule.category] || rule.category), "", `data-setup-remove-rule="${position}"`)).join(""), "rule:", "Add a rule")),
};

function monthlyTotalText(items) {
  return formatMoney(items.reduce((sum, item) => sum + monthlyAmountOfSubscription(item), 0)).replace(/\.00$/, "");
}

// For each page: [the big words on top (and on its button in the hub), the small words under them on the page].
function setupPartFacts(settings) {
  const { paycheck, starting_balances: balances } = settings;
  const cardCount = Object.keys(settings.credit_cards).length, loanCount = loansOf(settings).length, ruleCount = (settings.merchant_rules || []).length;
  const itemCount = settings.monthly_bills_paid_from_checking.length + settings.subscriptions_charged_to_cards.length;
  const wholeDollars = (amount) => formatMoney(amount).replace(/\.00$/, "");
  return {
    pay: [paycheck.usual_take_home_amount ? `${wholeDollars(paycheck.usual_take_home_amount)} ${payScheduleText(paycheck)}` : "Not set yet", "What lands in checking, and when"],
    checking: [`${wholeDollars(balances.checking_balance || 0)} in checking`, "Checking, savings, and when to warn you"],
    cards: [cardCount ? plural(cardCount, "card") : "None yet", "Limits, statement days and perks"],
    bills: [itemCount ? `${monthlyTotalText([...settings.monthly_bills_paid_from_checking, ...settings.subscriptions_charged_to_cards])} a month` : "None yet", itemCount ? `${plural(itemCount, "bill")} and subscriptions` : "Bills and subscriptions"],
    loans: [loanCount ? plural(loanCount, "loan") : "None yet", "Balances, rates and payments"],
    health: [settings.hsa && settings.hsa.balance != null ? `${wholeDollars(settings.hsa.balance)} in HSA` : "HSA and PTO", "Your HSA and your time off"],
    charges: [ruleCount ? plural(ruleCount, "rule") : "Automatic", "How your charges are read and sorted"],
  };
}

function showSetupPage(settings) {
  applyHiddenTabs(settings);
  showTopBarForPlace(); // Back inside Settings, except during the guided set-up
  const page = document.getElementById("page-setup");
  if (wizardActive) return showWizard(settings, page);
  const facts = setupPartFacts(settings);
  if (setupPartOpen) {
    const { icon, color } = SETUP_PARTS[setupPartOpen], [title, detail] = facts[setupPartOpen];
    page.innerHTML = `<div class="settings-lead" style="--row-color:${color}">${settingsIconHtml(icon, " is-big")}<b>${escapeHtml(title)}</b><span>${detail}</span></div>${setupPartBody[setupPartOpen](settings)}`;
    return;
  }
  const essentials = setupEssentials(settings);
  const missing = essentials.filter((item) => !item.done);
  const tileHtml = (hook, title, icon, color, line) => `<button class="settings-tile" ${hook} style="--row-color:${color}">${settingsIconHtml(icon)}<span class="settings-text"><b>${title}</b><span>${escapeHtml(line)}</span></span></button>`;
  page.innerHTML = `<div class="settings-now" style="--row-color:var(--hue-violet)">${progressRingHtml(essentials.length - missing.length, essentials.length)}
      <span class="settings-text"><b>${missing.length ? "Your set-up" : "All set"}</b><span>${missing.length ? `Next: ${missing[0].title.replace(" (optional)", "")}` : "Change anything, any time"}</span></span>
      ${missing.length ? `<button class="settings-now-button" data-setup-open="${missing[0].key}">Add</button>` : ""}</div>
    ${reviewRowHtml(settings)}
    <div class="settings-tiles">${Object.entries(SETUP_PARTS).map(([part, { title, icon, color }]) => tileHtml(`data-setup-part="${part}"`, title, icon, color, facts[part][0])).join("")}
      ${tileHtml('data-setup-open="guided"', "Guided set-up", "compass", "var(--hue-indigo)", "Ten short questions, keeps what you have")}</div>`;
}

function openSetupPart(part) {
  slideBetweenPages("forward", () => { showPlace({ page: "setup", part }); window.scrollTo(0, 0); });
}

// A details element does not bubble its toggle, so listen on the way down.
document.addEventListener("toggle", (event) => {
  const section = event.target.dataset && event.target.dataset.setupSection;
  if (!section) return;
  if (event.target.open) openSetupSections.add(section);
  else openSetupSections.delete(section);
}, true);

// Rows in lists are not real buttons (they swipe), so Enter and Space press them for keyboards and switch controls.
document.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches(".setup-item")) { event.preventDefault(); event.target.click(); }
});

// ---- Guided set-up: one calm question per screen; lists use the same sheets as Set up ----

let wizardActive = false;
let wizardStep = 0;

const WIZARD_STEPS = [
  { key: "pay", icon: "&#128181;", title: "When do you get paid?", hint: "So the forecast knows when money comes in." },
  { key: "takehome", icon: "&#128176;", title: "How much lands in checking?", hint: "Each paycheck, after taxes and deductions." },
  { key: "checking", icon: "&#127974;", title: "What's in checking today?", hint: "Your bank link can fill this in later." },
  { key: "cards", icon: "&#128179;", title: "Your credit cards", hint: "So the app can plan payments and statement dates.", list: true },
  { key: "bills", icon: "&#129534;", title: "Bills from checking", hint: "Rent, power, phone. Anything paid straight from checking.", list: true },
  { key: "subs", icon: "&#128257;", title: "Subscriptions on cards", hint: "Streaming, the gym, apps. Anything billed to a card each month.", list: true },
  { key: "loans", icon: "&#128663;", title: "Any loans?", hint: "A car loan, a mortgage or any other.", list: true },
  { key: "everyday", icon: "&#128722;", title: "Everyday spending from checking", hint: "Groceries, gas, eating out paid by debit. Skip it if your cards pay for these." },
  { key: "tabs", icon: "&#129517;", title: "Pick your tabs", hint: "Turn off what you won't use. Bring any back later." },
  { key: "bank", icon: "&#128279;", title: "Link your bank?", hint: "Optional. Balances, statements and spending then fill in on their own. It needs a free relay you set up once." },
];

function wizardMoneyHtml(id, value, placeholder = "0") {
  return `<label class="wizard-money"><span>$</span><input id="${id}" inputmode="decimal" placeholder="${placeholder}" value="${value ? escapeHtml(String(value)) : ""}" autocomplete="off"></label>`;
}

function wizardChipsHtml(attribute, choices, current, extraClass = "") {
  return `<div class="wizard-chips${extraClass}">${choices.map(([value, label]) => `<button class="${String(current) === String(value) ? "is-on" : ""}" ${attribute}="${escapeHtml(value)}">${label}</button>`).join("")}</div>`;
}

function wizardListHtml(itemsHtml, emptyText, addKey, addLabel) {
  return `<div class="wizard-list">${itemsHtml || `<div class="wizard-empty">${emptyText}</div>`}</div><button class="add-dashed" data-setup-open="${addKey}">+ ${addLabel}</button>`;
}

function wizardStepBody(step, settings) {
  const paycheck = settings.paycheck;
  const cards = Object.entries(settings.credit_cards);
  if (step.key === "pay") {
    const frequency = paycheck.frequency || "weekly";
    const [firstDay, secondDay] = paycheck.semimonthly_days || [1, 15];
    const select = (id, value) => `<select id="${id}">${DAY_CHOICES.map(([day]) => `<option value="${day}"${String(value) === day ? " selected" : ""}>${day}</option>`).join("")}</select>`;
    return `<div class="wizard-label">How often</div>${wizardChipsHtml("data-wizard-frequency", PAY_FREQUENCIES, frequency, " is-two")}
      ${["weekly", "biweekly"].includes(frequency) ? `<div class="wizard-label">Payday</div>${wizardChipsHtml("data-wizard-weekday", SETUP_WEEKDAYS.map((day) => [day, day.slice(0, 3)]), paycheck.pay_weekday || "Friday", " is-days")}` : ""}
      ${frequency === "biweekly" ? `<div class="wizard-label">A recent payday</div><input id="wizard-recent-payday" type="date" value="${paycheck.biweekly_start_date || ""}">` : ""}
      ${frequency === "semimonthly" ? `<div class="wizard-label">Paid on the</div><div class="wizard-pair">${select("wizard-day-1", firstDay)}<span>and</span>${select("wizard-day-2", secondDay)}</div>` : ""}
      ${frequency === "monthly" ? `<div class="wizard-label">Paid on day</div>${select("wizard-month-day", paycheck.month_day || 1)}` : ""}`;
  }
  if (step.key === "takehome") return wizardMoneyHtml("wizard-takehome", paycheck.usual_take_home_amount || "", "0.00");
  if (step.key === "checking") {
    return wizardMoneyHtml("wizard-checking", settings.starting_balances.checking_balance || "", "0.00");
  }
  if (step.key === "cards") return wizardListHtml(cards.map(([cardKey, card]) => setupItemHtml(`card:${cardKey}`, card.display_name, `closes ${card.statement_close_day} · due ${card.payment_due_day}`, formatMoney(card.credit_limit).replace(/\.00$/, ""), `data-setup-remove-card="${cardKey}"`)).join(""), "No cards yet.", "addcard", cards.length ? "Add another card" : "Add a card");
  if (step.key === "bills") return wizardListHtml(settings.monthly_bills_paid_from_checking.map((bill, position) => setupItemHtml(`bill:${position}`, bill.name, `${bill.every_days ? whenWordsOf(bill) : `day ${bill.day_of_month || (bill.assumed_days_of_month || []).join(", ")}`}`, formatMoney(bill.amount), `data-setup-remove-bill="${position}"`)).join(""), "No bills yet.", "addbill:checking", "Add a bill");
  if (step.key === "subs") {
    if (!cards.length) return `<div class="wizard-empty">Add a card first, then its subscriptions.</div><button class="add-dashed" data-setup-open="addcard">+ Add a card</button>`;
    return wizardListHtml(settings.subscriptions_charged_to_cards.map((subscription, position) => setupItemHtml(`sub:${position}`, subscription.name, escapeHtml((settings.credit_cards[subscription.card] || {}).display_name || ""), formatMoney(subscription.amount), `data-setup-remove-subscription="${position}"`)).join(""), "No subscriptions yet.", "addbill:card", "Add a subscription");
  }
  if (step.key === "loans") return wizardListHtml(loansOf(settings).map((loan, position) => setupItemHtml(`loan:${position}`, loan.name, `${loan.annual_rate_percent}%`, `${formatMoney(loan.payment)}/mo`, `data-setup-remove-loan="${position}"`)).join(""), "No loans yet.", "addloan", "Add a loan");
  if (step.key === "everyday") {
    const allowance = settings.optional_monthly_variable_spending_allowance;
    return `${wizardMoneyHtml("wizard-everyday", allowance || "", "0")}<div class="wizard-unit">a month</div>
      ${wizardChipsHtml("data-wizard-everyday", [["300", "$300"], ["600", "$600"], ["1000", "$1,000"], ["1500", "$1,500"]], allowance || "")}`;
  }
  if (step.key === "tabs") {
    return `<div class="wizard-tabs">${hideableTabs().map((name) => {
      const tabButton = document.getElementById("tab-" + name);
      const isOn = !settings.hidden_tabs.includes(name);
      return `<button class="${isOn ? "is-on" : ""}" data-wizard-tab="${name}"><span>${tabButton.querySelector(".menu-icon") ? tabButton.querySelector(".menu-icon").innerHTML : ""}</span><b>${escapeHtml(tabButton.dataset.title)}</b><i>${isOn ? "&#10003;" : ""}</i></button>`;
    }).join("")}</div>`;
  }
  if (step.key === "bank") {
    return hasRelay()
      ? `<div class="wizard-done-line">&#9989; Your relay is connected.</div><button class="add-dashed" data-setup-open="linkbank">+ Link a bank</button>`
      : `<button class="wizard-option" data-setup-open="relay"><span>&#128279;</span><span><b>I have a relay</b><em>Paste its address and key</em></span></button>
        <a class="wizard-option" href="guide.html" target="_blank"><span>&#128214;</span><span><b>Show me how</b><em>Four short steps in the guide</em></span></a>`;
  }
  return "";
}

function wizardStepHasEntries(step, settings) {
  if (step.key === "cards") return Object.keys(settings.credit_cards).length > 0;
  if (step.key === "bills") return settings.monthly_bills_paid_from_checking.length > 0;
  if (step.key === "subs") return settings.subscriptions_charged_to_cards.length > 0;
  if (step.key === "loans") return loansOf(settings).length > 0;
  return true;
}

function showWizard(settings, page) {
  const stepCount = WIZARD_STEPS.length;
  if (wizardStep >= stepCount) {
    const facts = [["&#128181;", settings.paycheck.usual_take_home_amount ? formatMoney(settings.paycheck.usual_take_home_amount).replace(/\.00$/, "") + " pay" : "No pay yet"], ["&#128179;", plural(Object.keys(settings.credit_cards).length, "card")],
      ["&#129534;", plural(settings.monthly_bills_paid_from_checking.length + settings.subscriptions_charged_to_cards.length, "bill")], ["&#128663;", plural(loansOf(settings).length, "loan")]];
    page.innerHTML = `<div class="wizard-card is-done"><div class="wizard-icon">&#127881;</div><h2>You're set up</h2>
      <div class="wizard-hint">Your forecast is ready. Change anything later in Set up.</div>
      <div class="wizard-facts">${facts.map(([icon, text]) => `<div><span>${icon}</span><b>${text}</b></div>`).join("")}</div></div>
      <div class="wizard-buttons"><button class="wizard-back" data-wizard-back>Back</button><button class="wizard-next" data-wizard-finish>Go to Home</button></div>`;
    return;
  }
  const step = WIZARD_STEPS[wizardStep];
  const dots = WIZARD_STEPS.map((unused, position) => `<i class="${position < wizardStep ? "is-done" : position === wizardStep ? "is-now" : ""}"></i>`).join("");
  const nextLabel = step.key === "bank" ? (hasRelay() ? "Finish" : "Later") : step.list && !wizardStepHasEntries(step, settings) ? "Skip" : "Next";
  page.innerHTML = `<div class="wizard-top"><div class="wizard-dots">${dots}</div><button class="wizard-exit" data-wizard-exit>Exit</button></div>
    <div class="wizard-card" data-wizard-step="${step.key}"><div class="wizard-icon">${step.icon}</div><div class="wizard-count">${wizardStep + 1} of ${stepCount}</div><h2>${step.title}</h2>
      <div class="wizard-hint">${step.hint}</div><div class="wizard-body">${wizardStepBody(step, settings)}</div></div>
    <div class="wizard-buttons">${wizardStep > 0 ? `<button class="wizard-back" data-wizard-back>Back</button>` : `<span></span>`}<button class="wizard-next" data-wizard-next>${nextLabel}</button></div>`;
}

// Reads the boxes on the current step. Returns an error message, or nothing.
function readWizardStep(settings) {
  const step = WIZARD_STEPS[wizardStep];
  const typed = (id) => { const box = document.getElementById(id); return box ? readTypedAmount(box.value, "That amount") : { value: NaN }; };
  if (step.key === "pay") {
    const paycheck = settings.paycheck;
    const box = (id) => (document.getElementById(id) || {}).value;
    return applyPaySchedule(paycheck, { frequency: paycheck.frequency || "weekly", weekday: paycheck.pay_weekday || "Friday", recentPayday: box("wizard-recent-payday"), firstDay: box("wizard-day-1"), secondDay: box("wizard-day-2"), monthDay: box("wizard-month-day") });
  }
  if (step.key === "takehome") {
    const amount = typed("wizard-takehome");
    if (amount.error) return amount.error;
    if (amount.value > 0) settings.paycheck.usual_take_home_amount = Math.round(amount.value * 100) / 100;
  }
  if (step.key === "checking") {
    const amount = typed("wizard-checking");
    if (amount.error) return amount.error;
    if (amount.value >= 0) { settings.starting_balances.checking_balance = amount.value; settings.starting_balances.as_of_date = todayText(); }
  }
  if (step.key === "everyday") {
    const amount = typed("wizard-everyday");
    if (amount.error) return amount.error;
    settings.optional_monthly_variable_spending_allowance = amount.value > 0 ? amount.value : null;
  }
}

function startGuidedSetup() {
  setupSettings();
  wizardActive = true;
  wizardStep = 0;
  showEverything();
  showPage("setup");
}

function leaveWizard(goHome) {
  wizardActive = false;
  localStorage.setItem(SETUP_DONE_KEY, "yes");
  showEverything();
  if (goHome) showPage("home");
  else window.scrollTo(0, 0);
}

// Opens Set up. A first-timer (nothing added yet) gets the guided version.
function openSetupPage() {
  const settings = setupSettings();
  const nothingAddedYet = Object.keys(settings.credit_cards).length + settings.monthly_bills_paid_from_checking.length + settings.subscriptions_charged_to_cards.length === 0 && !(settings.paycheck.usual_take_home_amount > 0);
  wizardActive = nothingAddedYet && localStorage.getItem(SETUP_DONE_KEY) !== "yes";
  wizardStep = 0;
  showEverything();
  showPage("setup");
}

// Removing one item from a list (the swipe's Delete presses these hidden buttons).
async function removeSetupItem(target, settings) {
  const data = target.dataset;
  if (data.setupRemoveCard) {
    const cardKey = data.setupRemoveCard;
    const card = settings.credit_cards[cardKey];
    const linked = settings.subscriptions_charged_to_cards.filter((entry) => entry.card === cardKey).length;
    const answer = await askChoice(`Remove ${card.display_name}?`, [
      { title: "Remove it", detail: linked ? `Its ${plural(linked, "subscription")}, fee and benefits go too.` : "Its fee and benefits go too.", value: "yes", wide: true },
      { title: "Keep it", detail: "", value: "no", wide: true }], "category-picker");
    if (answer !== "yes") return showSetupPage(settings);
    delete settings.credit_cards[cardKey];
    delete settings.card_expirations[cardKey];
    delete settings.rewards[cardKey];
    settings.annual_card_fees = settings.annual_card_fees.filter((entry) => entry.card !== cardKey);
    settings.card_benefits = settings.card_benefits.filter((entry) => entry.card !== cardKey);
    settings.subscriptions_charged_to_cards = settings.subscriptions_charged_to_cards.filter((entry) => entry.card !== cardKey);
    return saveAndRefresh(settings, `${card.display_name} removed.`);
  }
  const lists = [["setupRemoveBill", settings.monthly_bills_paid_from_checking], ["setupRemoveSubscription", settings.subscriptions_charged_to_cards], ["setupRemoveOthercard", settings.other_cards],
    ["setupRemoveBenefit", settings.card_benefits], ["setupRemoveRule", settings.merchant_rules || []]];
  for (const [dataName, list] of lists) {
    if (data[dataName] === undefined) continue;
    const [removed] = list.splice(Number(data[dataName]), 1);
    return saveAndRefresh(settings, `${removed ? removed.name || removed.text : "Item"} removed.`);
  }
  if (data.setupRemoveOverride) {
    delete settings.paycheck.one_time_amount_overrides[data.setupRemoveOverride];
    return saveAndRefresh(settings, "One-time paycheck removed.");
  }
  if (data.setupRemoveOtherpay !== undefined) {
    const [removed] = settings.other_paychecks.splice(Number(data.setupRemoveOtherpay), 1);
    return saveAndRefresh(settings, `${removed ? removed.name : "Paycheck"} removed.`);
  }
  if (data.setupRemoveLoan !== undefined) {
    const loans = loansOf(settings);
    const [removed] = loans.splice(Number(data.setupRemoveLoan), 1);
    saveLoansTo(settings, loans);
    return saveAndRefresh(settings, `${removed ? removed.name : "Loan"} removed.`);
  }
}

document.addEventListener("click", (event) => {
  const target = event.target;
  if (target.closest("#open-setup-button")) return slideBetweenPages("forward", openSetupPage);
  if (target.id === "start-setup-button") return openSetupPage();
  if (target.id === "start-from-bank-button") return startFirstRun();
  const removeButton = target.closest(".setup-remove");
  if (removeButton) { event.stopPropagation(); return removeSetupItem(removeButton, setupSettings()); }
  const partButton = target.closest("[data-setup-part]");
  if (partButton) return openSetupPart(partButton.dataset.setupPart);
  const opener = target.closest("[data-setup-open]");
  if (opener) return editSetupItem(opener.dataset.setupOpen);
  if (!target.closest("#page-setup")) return;
  const settings = setupSettings();
  const chip = (name) => target.closest(`[data-wizard-${name}]`);
  if (chip("frequency")) { settings.paycheck.frequency = chip("frequency").dataset.wizardFrequency; saveSettings(settings); return showSetupPage(settings); }
  if (chip("weekday")) { settings.paycheck.pay_weekday = chip("weekday").dataset.wizardWeekday; saveSettings(settings); return showSetupPage(settings); }
  if (chip("everyday")) { settings.optional_monthly_variable_spending_allowance = Number(chip("everyday").dataset.wizardEveryday); saveSettings(settings); return showSetupPage(settings); }
  if (chip("tab")) {
    const name = chip("tab").dataset.wizardTab;
    settings.hidden_tabs = settings.hidden_tabs.includes(name) ? settings.hidden_tabs.filter((hidden) => hidden !== name) : [...settings.hidden_tabs, name];
    saveSettings(settings);
    applyHiddenTabs(settings);
    return showSetupPage(settings);
  }
  if (target.closest("[data-wizard-next]")) {
    const problem = readWizardStep(settings);
    if (problem) { showToast(problem); return; }
    saveSettings(settings);
    wizardStep += 1;
    showEverything();
    window.scrollTo(0, 0);
    return;
  }
  if (target.closest("[data-wizard-back]")) { if (wizardStep < WIZARD_STEPS.length && !readWizardStep(settings)) saveSettings(settings); wizardStep = Math.max(0, wizardStep - 1); showSetupPage(settings); window.scrollTo(0, 0); return; }
  if (target.closest("[data-wizard-exit]")) { readWizardStep(settings); saveSettings(settings); leaveWizard(false); showToast("Saved. Everything is here in Set up."); return; }
  if (target.closest("[data-wizard-finish]")) { leaveWizard(true); showToast("All set. Pull down on Home any time to refresh."); return; }
});

// ---- The shared bottom sheet ----
// One box per field, Save and Cancel. editor.save returns an error message, or nothing when it worked.
// editor: title, fields, save; optional icon and accent (badge), saveLabel, note (a short line under the title),
// extraAction: { label, run } (a quiet red button under Cancel, like Delete).
// field: id, label, value; optional type, placeholder, hint (a line under the box), isMoney (read strictly as a number),
// prefix / suffix ("$", "%", "hrs"), quick: [[value, label]] (chips that fill the box), chips: [[value, name, color]]
// (tap-to-pick buttons instead of a box), columns (chips per row), options: [[value, name]] (a picker), showIf(values).
function openSetupItemSheet(editor, afterSave) {
  const cover = document.createElement("div");
  cover.className = `date-cover category-picker filter-sheet bill-editor ${editor.className || ""}`;
  const typedValues = Object.fromEntries(editor.fields.map((field) => [field.id, field.value ?? ""]));
  let errorText = "";
  const isShown = (field) => !field.showIf || field.showIf(typedValues);
  const boxHtml = (field) => {
    const input = `<input id="setup-sheet-${field.id}" type="${field.type || "text"}"${field.isMoney ? ' inputmode="decimal"' : ""}${field.placeholder ? ` placeholder="${escapeHtml(field.placeholder)}"` : ""} value="${escapeHtml(String(typedValues[field.id]))}" autocomplete="off">`;
    return field.prefix || field.suffix ? `<label class="sheet-input">${field.prefix ? `<span>${field.prefix}</span>` : ""}${input}${field.suffix ? `<span>${field.suffix}</span>` : ""}</label>` : input;
  };
  const fieldHtml = (field) => `<div class="filter-label">${field.label}</div>` + (field.chips
    ? `<div class="choice-list sheet-chips${field.columns ? " is-compact" : ""}"${field.columns ? ` style="grid-template-columns:repeat(${field.columns}, 1fr)"` : ""}>${field.chips.map(([value, name, color]) => `<button class="choice-button${String(typedValues[field.id]) === String(value) ? " is-current" : ""}" data-sheet-chip="${field.id}" data-chip-value="${escapeHtml(value)}" style="--dot:${color || "var(--accent)"}"><i class="choice-dot"></i><b>${escapeHtml(name)}</b></button>`).join("")}</div>`
    : field.options
    ? `<select id="setup-sheet-${field.id}">${field.options.map(([value, name]) => `<option value="${escapeHtml(value)}"${String(typedValues[field.id]) === String(value) ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}</select>`
    : boxHtml(field))
    + (field.quick ? `<div class="sheet-quick">${field.quick.map(([value, label]) => `<button class="${String(typedValues[field.id]) === String(value) ? "is-on" : ""}" data-sheet-quick="${field.id}" data-quick-value="${escapeHtml(value)}">${escapeHtml(label)}</button>`).join("")}</div>` : "")
    + (field.hint ? `<div class="sheet-hint">${escapeHtml(field.hint)}</div>` : "");
  const badge = editor.icon ? `<span class="sheet-badge" style="--badge-color:${editor.accent || "var(--accent)"}">${editor.icon}</span>` : "";
  const draw = () => {
    cover.innerHTML = `<div class="date-box" style="--sheet-accent:${editor.accent || "var(--accent)"}"><div class="date-question sheet-title">${badge}<span>${escapeHtml(editor.title)}</span></div>
      ${editor.note ? `<div class="sheet-note">${escapeHtml(editor.note)}</div>` : ""}
      ${editor.fields.filter(isShown).map(fieldHtml).join("")}
      ${errorText ? `<div class="editor-error">${escapeHtml(errorText)}</div>` : ""}
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-setup-sheet-save><b>${escapeHtml(editor.saveLabel || "Save")}</b></button><button class="choice-button is-wide" data-setup-sheet-cancel><b>Cancel</b></button></div>${editor.extraAction ? `<button class="sheet-extra-action" data-setup-sheet-extra>${escapeHtml(editor.extraAction.label)}</button>` : ""}</div>`;
  };
  // Keep what was typed in the boxes before the sheet re-draws (picking a chip re-draws it).
  const readTypedBoxes = () => { for (const field of editor.fields) { const box = cover.querySelector("#setup-sheet-" + field.id); if (box) typedValues[field.id] = box.value.trim(); } };
  const redrawKeepingScroll = () => { const box = cover.querySelector(".date-box"); const scrolled = box ? box.scrollTop : 0; draw(); cover.querySelector(".date-box").scrollTop = scrolled; };
  draw();
  cover.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-sheet-chip]");
    if (chip) { readTypedBoxes(); typedValues[chip.dataset.sheetChip] = chip.dataset.chipValue; redrawKeepingScroll(); return; }
    const quick = event.target.closest("[data-sheet-quick]");
    if (quick) { readTypedBoxes(); typedValues[quick.dataset.sheetQuick] = quick.dataset.quickValue; redrawKeepingScroll(); return; }
    if (event.target.closest("[data-setup-sheet-save]")) {
      readTypedBoxes();
      const values = {};
      errorText = "";
      for (const field of editor.fields) {
        if (!field.isMoney) { values[field.id] = typedValues[field.id]; continue; }
        if (!isShown(field)) { values[field.id] = NaN; continue; }
        const shortName = String(field.label).replace(/\s*\(.*\)\s*$/, "");
        const typed = readTypedAmount(typedValues[field.id], shortName, field.allowNegative);
        if (typed.error && !errorText) errorText = typed.error;
        values[field.id] = typed.value;
      }
      if (!errorText) errorText = editor.save(values) || "";
      if (errorText) { redrawKeepingScroll(); return; }
      cover.remove();
      afterSave();
      return;
    }
    if (event.target.closest("[data-setup-sheet-extra]")) { cover.remove(); editor.extraAction.run(); return; }
    if (event.target.closest("[data-setup-sheet-cancel]") || event.target === cover) cover.remove();
  });
  // Enter in a box saves, like tapping Save.
  cover.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.matches("input")) { event.preventDefault(); cover.querySelector("[data-setup-sheet-save]").click(); } });
  document.body.appendChild(cover);
}

// ---- What the bank filled in: one calm sheet after the first read. Each group folds; Undo puts the set-up back.
// Groups match the app's own tabs: Pay, Cards, Expenses (rent, power, phone, insurance, loans) and Subscriptions.
function showAutoSetupSummary(found) {
  const amountText = (item) => (item.varies ? "about " : "") + formatMoney(item.amount) + (item.refills ? "/mo" : "");
  const whenText = (item) => (item.refills ? "refills" : `day ${item.day}`) + (item.paidFrom ? ` · ${escapeHtml(item.paidFrom)}` : "");
  const listHtml = (items) => items.map((item) => `<div class="auto-item"><span>${escapeHtml(item.name)}</span><em>${whenText(item)}</em><b>${amountText(item)}</b></div>`).join("");
  const group = (icon, color, title, detail, inner) => `<details class="auto-group"><summary><span class="auto-icon" style="--auto-color:${color}">${icon}</span><span class="auto-text"><b>${title}</b><em>${detail}</em></span></summary>${inner ? `<div class="auto-list">${inner}</div>` : ""}</details>`;
  const monthlyTotal = (items) => formatMoney(items.reduce((sum, item) => sum + item.amount, 0)).replace(/\.00$/, "") + " a month";
  const groups = [];
  if (found.paycheck) {
    const splits = found.paycheck.split_deposits || [];
    const total = paycheckTotalTakeHome(found.paycheck);
    groups.push(group("&#128181;", "var(--c-4ade80)", "Pay", `${formatMoney(total)} ${payScheduleText(found.paycheck)}`,
      `<div class="auto-item"><span>From ${escapeHtml(found.payerName || "your employer")}</span></div>`
      + (splits.length ? `<div class="auto-item"><span>To checking</span><b>${formatMoney(found.paycheck.usual_take_home_amount)}</b></div>` + splits.map((split) => `<div class="auto-item"><span>Straight to ${escapeHtml(split.account_name || "savings")}${split.account_mask ? ` (${escapeHtml(split.account_mask)})` : ""}</span><b>${formatMoney(split.amount)}</b></div>`).join("") : "")
      + (found.paycheck.regular_take_home_amount ? `<div class="auto-item"><span>Regular check, no overtime</span><b>${formatMoney(found.paycheck.regular_take_home_amount)}</b></div>` : "")
      + `<div class="auto-item"><span>Friend transfers (Zelle, Venmo) are never counted as pay</span></div>`));
  }
  const cardLines = (found.cards || []).map((name) => `<div class="auto-item"><span>${escapeHtml(name)}</span></div>`).join("")
    + (found.annualFees || []).map((fee) => `<div class="auto-item"><span>${escapeHtml(fee.cardName)} annual fee</span><em>${fee.month}/${fee.day}</em><b>${formatMoney(fee.amount)}</b></div>`).join("");
  if (cardLines) groups.push(group("&#128179;", "var(--c-a78bfa)", "Cards", (found.cards || []).length ? plural(found.cards.length, "card") : plural(found.annualFees.length, "annual fee"), cardLines));
  if (found.expenses.length) groups.push(group("&#127968;", "var(--c-fb923c)", "Expenses", `${plural(found.expenses.length, "expense")} · ${monthlyTotal(found.expenses)}`, listHtml(found.expenses)));
  if (found.subscriptions.length) groups.push(group("&#128257;", "var(--c-2dd4bf)", "Subscriptions", `${plural(found.subscriptions.length, "subscription")} · ${monthlyTotal(found.subscriptions)}`, listHtml(found.subscriptions)));
  if ((found.bills || []).length) groups.push(group("&#129534;", "var(--c-fbbf24)", "Bills from checking", plural(found.bills.length, "bill"), listHtml(found.bills)));
  if (found.savingsWords.length) groups.push(group("&#128055;", "var(--c-f472b6)", "Savings transfers", "Not counted as spending", `<div class="auto-item"><span>Lines with: ${escapeHtml(found.savingsWords.join(", "))}</span></div>`));
  if (!groups.length) { showToast("Your bank history had nothing new to add."); return; }
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker auto-sheet";
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-facc15)">&#10024;</span><span>Set up from your bank</span></div>
    <div class="auto-lead">Read from your last few months. Tap a line to see it; hold anything later to change it.</div>
    <div class="auto-groups">${groups.join("")}</div>
    <div class="choice-list filter-actions">${reviewItemsOf(setupSettings()).length ? `<button class="choice-button is-wide" data-auto-review><b>Check ${reviewItemsOf(setupSettings()).length} I was unsure about</b></button>` : ""}<button class="choice-button is-wide" data-auto-done><b>Looks good</b></button></div>
    <button class="auto-undo" data-auto-undo>Undo all of this</button></div>`;
  cover.addEventListener("click", (event) => {
    if (event.target.closest("[data-auto-undo]")) {
      const before = JSON.parse(localStorage.getItem(BEFORE_AUTO_SETUP_KEY) || "null");
      saveSettings(before || blankSettings());
      cover.remove();
      showEverything();
      showToast("Undone. Set up is back to how it was.");
      return;
    }
    if (event.target.closest("[data-auto-review]")) { cover.remove(); openReviewSheet(); return; }
    if (event.target === cover || event.target.closest("[data-auto-done]")) { cover.remove(); showToast("All set from your bank."); }
  });
  document.body.appendChild(cover);
}


// ---- Is this right? : the bank's less certain finds, one tap each ----
function reviewRowHtml(settings) {
  const count = reviewItemsOf(settings).length;
  return count ? setupGroupHtml(setupRowHtml("review", "question", "amber", "Is this right?", plural(count, "thing") + " to check")) : "";
}

function openReviewSheet() {
  const settings = setupSettings();
  const items = reviewItemsOf(settings);
  if (!items.length) { showToast("Nothing to check. All good."); return; }
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker auto-sheet";
  const cardHtml = (item) => `<div class="review-card" data-review-id="${escapeHtml(item.id)}"><span class="review-icon">${item.icon}</span><div class="review-text"><b>${escapeHtml(item.title)}</b><em>${escapeHtml(item.detail)}</em></div><div class="review-choices">${item.choices.map((choice, position) => `<button class="review-choice${position === 0 ? " is-main" : ""}" data-review-choice="${choice.key}">${escapeHtml(choice.label)}</button>`).join("")}</div></div>`;
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-facc15)">&#10067;</span><span>Is this right?</span></div>
    <div class="auto-lead">The bank was not sure about these. One tap each. Not financial advice.</div>
    <div class="review-list">${items.map(cardHtml).join("")}</div>
    <div class="choice-list filter-actions"><button class="choice-button is-wide" data-review-done><b>Done</b></button></div></div>`;
  cover.addEventListener("click", (event) => {
    const choiceButton = event.target.closest("[data-review-choice]");
    if (choiceButton) {
      const card = choiceButton.closest("[data-review-id]");
      const outcome = applyReviewChoice(settings, card.dataset.reviewId, choiceButton.dataset.reviewChoice);
      saveSettings(settings);
      if (outcome.edit) { cover.remove(); showEverything(); editSetupItem(outcome.edit === "hours" ? "paycheck" : outcome.edit); return; }
      card.remove();
      if (outcome.toast) showToast(outcome.toast);
      showEverything();
      if (!cover.querySelector("[data-review-id]")) cover.remove();
      return;
    }
    if (event.target === cover || event.target.closest("[data-review-done]")) cover.remove();
  });
  document.body.appendChild(cover);
}
