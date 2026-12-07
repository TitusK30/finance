// Set up from the bank: after the first refresh, read the bank history and fill in what a person would otherwise type.
// Pay (how often, which day, the regular check, the payroll words), credit cards (limit, close day, due day), bills from
// checking, subscriptions and expenses on cards (name, amount, day, the words the bank uses) and savings transfers.
// Math only, no network, no screen. It only fills what is empty and never changes what the person typed.
// Uses only the free transaction feed (no paid Plaid recurring product).

const autoTools = typeof module !== "undefined" ? require("./spending.js") : { isPeerTransfer, isCardPayment, isRefund, isInterest };

const AUTO_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Words banks add to every line; they never tell two payers or merchants apart.
const AUTO_NOISE_WORDS = new Set(["ach", "ppd", "ccd", "web", "id", "co", "entry", "descr", "des", "dir", "dep", "direct", "deposit", "payroll", "pay", "payment", "pmt",
  "indn", "trn", "orig", "inc", "llc", "corp", "the", "from", "to", "for", "online", "transfer", "debit", "credit", "purchase", "pos", "recurring", "autopay", "bill",
  "www", "com", "card", "sale", "check", "checkcard", "visa", "mastercard", "type", "name", "and", "via", "xfer", "ref", "conf", "num", "ach_debit", "ach_credit"]);
const PAY_TEXT = /payroll|direct dep|dir dep|\bsalary\b|\bwages?\b|\bpayrl\b|\bpay ?check\b/;
const ONE_OFF_DEPOSIT_TEXT = /mobile deposit|remote deposit|check deposit|atm|deposit at|branch deposit|cash deposit|tax ref|irs treas|treas 310|cashback|cash back|reward/;
// Bills whose amount moves every month (power, water, phone, insurance, loans).
const VARYING_BILL_TEXT = /electric|energy|power|water|utilit|gas\b|sewer|trash|insurance|internet|wireless|mobile|phone|cable|loan|mortgage|rent|hoa/;
const EXPENSE_TEXT = /rent|insurance|electric|energy|power|water|utilit|gas\b|sewer|trash|mortgage|loan|hoa|internet|wireless|mobile|phone|cable|toll|tuition|daycare|child ?care/;

function autoCents(amount) {
  return Math.round(amount * 100) / 100;
}

function autoShiftDays(dateText, days) {
  return new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

function autoDaysBetween(firstDate, secondDate) {
  return Math.round((Date.parse(secondDate + "T00:00:00Z") - Date.parse(firstDate + "T00:00:00Z")) / 86400000);
}

function autoMedian(numbers) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function autoMostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  let best = null, bestCount = 0;
  for (const [value, count] of counts) if (count > bestCount) { best = value; bestCount = count; }
  return { value: best, count: bestCount };
}

// The words of a bank line without numbers, ids or punctuation: "ACME CORP PAYROLL PPD ID: 123" -> ["acme", "corp", "payroll", "ppd", "id"].
function autoWordsOf(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((word) => word && !/\d/.test(word));
}

// Who a deposit or charge is from or to: Plaid's cleaned merchant name when it has one, otherwise the first words of the line.
function autoSourceKey(transaction) {
  const words = autoWordsOf(transaction.merchant_name || transaction.name);
  return words.slice(0, 4).join(" ");
}

// One or two words that identify the payer or merchant in the bank's text (what charge_text_contains needs).
function autoTellingWords(transaction) {
  const words = autoWordsOf(transaction.merchant_name || transaction.name).filter((word) => word.length >= 3 && !AUTO_NOISE_WORDS.has(word));
  return [...new Set(words)].slice(0, 2);
}

function autoNiceName(transaction) {
  const raw = transaction.merchant_name || autoWordsOf(transaction.name).filter((word) => !AUTO_NOISE_WORDS.has(word)).slice(0, 3).join(" ") || transaction.name || "Bill";
  return transaction.merchant_name ? raw : raw.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function autoIsTransferCategory(transaction) {
  return /^TRANSFER/.test(String(transaction.category || "")) || /^TRANSFER/.test(String(transaction.category_detail || ""));
}

// ---- Pay. A paycheck repeats from the same payer on a steady rhythm. Zelle, Venmo, Cash App and other friend
// transfers, refunds, interest, check or ATM deposits and moves between your own accounts never count.
function payDepositCandidates(transactions, accounts, today) {
  const since = autoShiftDays(today, -200);
  return transactions.filter((transaction) => {
    if (!(transaction.amount < 0) || transaction.pending || transaction.date < since || transaction.date > today) return false;
    const account = accounts[transaction.account_id];
    if (!account || account.type !== "depository" || -transaction.amount < 100) return false;
    const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
    if (autoTools.isPeerTransfer(transaction) || autoTools.isRefund(transaction) || autoTools.isInterest(transaction) || ONE_OFF_DEPOSIT_TEXT.test(text)) return false;
    const isWages = /INCOME_WAGES/.test(String(transaction.category_detail || "")) || PAY_TEXT.test(text);
    if (autoIsTransferCategory(transaction) && !isWages) return false; // money from your own savings or another bank
    return true;
  });
}

function cadenceOf(dates) {
  const gaps = [];
  for (let position = 1; position < dates.length; position++) gaps.push(autoDaysBetween(dates[position - 1], dates[position]));
  const typicalGap = autoMedian(gaps);
  let frequency = null, expected = 0;
  if (typicalGap >= 6 && typicalGap <= 8) { frequency = "weekly"; expected = 7; }
  else if (typicalGap >= 12 && typicalGap <= 17) {
    const exactlyTwoWeeks = gaps.filter((gap) => gap === 14).length;
    frequency = exactlyTwoWeeks >= gaps.length * 0.6 ? "biweekly" : "semimonthly"; expected = frequency === "biweekly" ? 14 : 15;
  } else if (typicalGap >= 27 && typicalGap <= 33) { frequency = "monthly"; expected = 30; }
  if (!frequency) return null;
  const slack = frequency === "weekly" ? 1 : frequency === "biweekly" ? 2 : 4;
  const steady = gaps.filter((gap) => Math.abs(gap - expected) <= slack).length / gaps.length;
  return { frequency, expected, steady };
}

function detectPaycheck(transactions, accounts, today) {
  const groups = {};
  for (const deposit of payDepositCandidates(transactions, accounts, today)) {
    const key = autoSourceKey(deposit);
    if (key) (groups[key] = groups[key] || []).push(deposit);
  }
  let best = null;
  for (const [key, deposits] of Object.entries(groups)) {
    // Two deposits on one day from one payer (a split paycheck) count as one payday.
    const byDate = {};
    for (const deposit of deposits) byDate[deposit.date] = (byDate[deposit.date] || 0) - deposit.amount;
    const dates = Object.keys(byDate).sort();
    if (dates.length < 3) continue;
    const cadence = cadenceOf(dates);
    if (!cadence || cadence.steady < 0.6) continue;
    const lastDate = dates[dates.length - 1];
    if (autoDaysBetween(lastDate, today) > cadence.expected * 2 + 5) continue; // a job you no longer have
    const text = (deposits[0].merchant_name || "") + " " + (deposits[0].name || "");
    const isWages = deposits.some((deposit) => /INCOME_WAGES/.test(String(deposit.category_detail || ""))) || PAY_TEXT.test(text.toLowerCase());
    const amounts = dates.map((date) => autoCents(byDate[date]));
    const score = dates.length * cadence.steady + (isWages ? 10 : 0) + autoMedian(amounts) / 1000;
    if (!best || score > best.score) best = { key, deposits, dates, amounts, cadence, score };
  }
  if (!best) return null;
  const recentDates = best.dates.slice(-8);
  const recentAmounts = best.amounts.slice(-8);
  const usual = autoCents(autoMedian(recentAmounts.slice(-6)));
  // The regular check (no overtime): the amount seen most often to the cent, else the smallest normal check.
  const repeated = autoMostCommon(recentAmounts);
  const regular = repeated.count >= 2 ? repeated.value : Math.min(...recentAmounts.filter((amount) => amount >= usual * 0.7));
  const newest = best.deposits.slice().sort((first, second) => second.date.localeCompare(first.date))[0];
  const paycheck = { frequency: best.cadence.frequency, usual_take_home_amount: usual, regular_take_home_amount: autoCents(regular), deposit_text_contains: autoTellingWords(newest) };
  if (!paycheck.deposit_text_contains.length) delete paycheck.deposit_text_contains;
  const weekdays = recentDates.map((date) => new Date(date + "T00:00:00Z").getUTCDay());
  if (paycheck.frequency === "weekly" || paycheck.frequency === "biweekly") {
    const weekday = autoMostCommon(weekdays).value;
    paycheck.pay_weekday = AUTO_WEEKDAYS[weekday];
    if (paycheck.frequency === "biweekly") paycheck.biweekly_start_date = [...recentDates].reverse().find((date) => new Date(date + "T00:00:00Z").getUTCDay() === weekday);
  } else if (paycheck.frequency === "semimonthly") {
    const days = recentDates.map((date) => Number(date.slice(8, 10)));
    const first = autoMostCommon(days.filter((day) => day <= 15)).value || 15;
    const second = autoMostCommon(days.filter((day) => day > 15)).value || 31;
    paycheck.semimonthly_days = [first, second >= 28 ? 31 : second];
  } else {
    const day = autoMostCommon(recentDates.map((date) => Number(date.slice(8, 10)))).value;
    paycheck.month_day = day >= 28 ? 31 : day;
  }
  return { paycheck, payerName: autoNiceName(newest), checksSeen: best.dates.length };
}

// ---- Bills, subscriptions and expenses: the same merchant on the same account once a month, about the same day.
function detectRecurringCharges(transactions, accounts, today, alreadyBilledIds = new Set()) {
  const since = autoShiftDays(today, -200);
  const groups = {};
  for (const charge of transactions) {
    if (!(charge.amount > 0) || charge.pending || charge.date < since || charge.date > today || alreadyBilledIds.has(charge.transaction_id)) continue;
    const account = accounts[charge.account_id];
    if (!account || (account.type !== "depository" && account.type !== "credit")) continue;
    if (autoTools.isCardPayment(charge) || autoTools.isRefund(charge)) continue;
    const isPeer = autoTools.isPeerTransfer(charge);
    if (autoIsTransferCategory(charge) && !isPeer) continue; // moving your own money
    const key = autoSourceKey(charge);
    if (!key) continue;
    const groupKey = charge.account_id + "|" + key;
    (groups[groupKey] = groups[groupKey] || []).push(charge);
  }
  const thisMonth = today.slice(0, 7);
  const lastMonth = autoShiftDays(thisMonth + "-01", -1).slice(0, 7);
  const found = [];
  for (const charges of Object.values(groups)) {
    const byMonth = {};
    for (const charge of charges) (byMonth[charge.date.slice(0, 7)] = byMonth[charge.date.slice(0, 7)] || []).push(charge);
    const months = Object.keys(byMonth).sort().reverse();
    if (months[0] !== thisMonth && months[0] !== lastMonth) continue; // stopped
    const run = [];
    for (const month of months) {
      if (byMonth[month].length !== 1) break; // more than once a month: a store you visit, not a bill
      if (run.length && autoShiftDays(run[run.length - 1] + "-01", -1).slice(0, 7) !== month) break;
      run.push(month);
    }
    const runCharges = run.slice(0, 6).map((month) => byMonth[month][0]);
    const newest = runCharges[0];
    if (!newest) continue;
    const isPeer = autoTools.isPeerTransfer(newest);
    const text = (String(newest.merchant_name || "") + " " + String(newest.name || "")).toLowerCase();
    const category = String(newest.category || "") + " " + String(newest.category_detail || "");
    const canVary = VARYING_BILL_TEXT.test(text) || /RENT_AND_UTILITIES|LOAN_PAYMENTS|INSURANCE|TELEPHONE|INTERNET/.test(category);
    const amounts = runCharges.map((charge) => charge.amount);
    const spread = Math.max(...amounts) - Math.min(...amounts);
    const isFixed = spread <= Math.max(1, Math.max(...amounts) * 0.05);
    if (run.length < (isPeer || !isFixed ? 3 : 2)) continue;
    if (!isFixed && (!canVary || isPeer || spread > Math.max(...amounts) * 0.6)) continue;
    let days = runCharges.map((charge) => Number(charge.date.slice(8, 10)));
    if (Math.max(...days) - Math.min(...days) > 15) days = days.map((day) => (day < 10 ? day + 30 : day)); // the 30th and the 1st are neighbors
    if (Math.max(...days) - Math.min(...days) > 5) continue;
    const typicalDay = Math.round(autoMedian(days));
    const account = accounts[newest.account_id];
    found.push({
      name: isPeer ? autoNiceName({ name: newest.name }) : autoNiceName(newest),
      amount: isFixed ? autoCents(newest.amount) : autoCents(amounts.slice(0, 3).reduce((sum, amount) => sum + amount, 0) / Math.min(3, amounts.length)),
      day: typicalDay > 30 ? typicalDay - 30 : typicalDay,
      varies: !isFixed,
      isExpense: EXPENSE_TEXT.test(text) || /RENT_AND_UTILITIES|LOAN_PAYMENTS|INSURANCE/.test(category) || isPeer,
      words: autoTellingWords(newest),
      accountType: account.type,
      accountMask: account.mask,
      monthsSeen: run.length,
    });
  }
  return found.sort((first, second) => second.amount - first.amount);
}

// ---- Savings transfers: money leaving one of your accounts and landing in another of yours, same amount, within 3 days.
// The words on the leaving side (seen at least twice) become transfers_ignore_text, so those moves are never "spent".
function detectSavingsWords(transactions, accounts, today) {
  const since = autoShiftDays(today, -200);
  const own = transactions.filter((transaction) => !transaction.pending && transaction.date >= since && (accounts[transaction.account_id] || {}).type === "depository");
  const ins = own.filter((transaction) => transaction.amount < 0);
  const wordCounts = {};
  for (const out of own.filter((transaction) => transaction.amount > 0)) {
    const landed = ins.find((incoming) => incoming.account_id !== out.account_id && autoCents(-incoming.amount) === autoCents(out.amount) && Math.abs(autoDaysBetween(out.date, incoming.date)) <= 3);
    if (!landed) continue;
    for (const word of new Set([...autoTellingWords(out), ...autoTellingWords(landed)])) wordCounts[word] = (wordCounts[word] || 0) + 1;
  }
  return Object.entries(wordCounts).filter(([word, count]) => count >= 2 && word.length >= 4).sort((first, second) => second[1] - first[1]).slice(0, 2).map(([word]) => word);
}

// ---- Credit cards from the bank's own account list: name, limit, close day (from the last statement) and due day.
function autoCardKey(name, cards) {
  const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "card";
  let cardKey = base;
  for (let number = 2; cards[cardKey]; number++) cardKey = `${base}_${number}`;
  return cardKey;
}

function addCardsFromBank(settings, bankAccounts) {
  settings.credit_cards = settings.credit_cards || {};
  settings.card_masks = settings.card_masks || {};
  const knownMasks = new Set(Object.values(settings.card_masks));
  const added = [];
  for (const account of bankAccounts.filter((entry) => entry.type === "credit")) {
    if (knownMasks.has(account.mask)) continue;
    const issueDate = account.statement_issue_date, dueDate = account.next_due_date;
    if (!issueDate && !dueDate) continue; // no statement details: nothing to place it on the calendar
    const closeDate = issueDate || autoShiftDays(dueDate, -25);
    const due = dueDate || autoShiftDays(closeDate, 25);
    const name = account.official_name || account.name || "Card";
    const cardKey = autoCardKey(account.name || name, settings.credit_cards);
    settings.credit_cards[cardKey] = {
      display_name: name.replace(/\s+/g, " ").trim(),
      credit_limit: account.limit || 0,
      statement_close_day: Number(closeDate.slice(8, 10)),
      payment_due_day: Number(due.slice(8, 10)),
      payment_due_in_following_month: due.slice(0, 7) > closeDate.slice(0, 7),
    };
    settings.card_masks[cardKey] = account.mask;
    knownMasks.add(account.mask);
    added.push(settings.credit_cards[cardKey].display_name);
  }
  return added;
}

// Fills settings from the bank history. Only empty parts are filled; bills already in the app (by charge or by name) are skipped.
// Returns what it found, for the summary sheet.
function autoSetupFromBank(settings, store, today, alreadyBilledIds = new Set()) {
  const transactions = Object.values(store.transactions || {});
  const accounts = store.accounts || {};
  const found = { paycheck: null, payerName: "", bills: [], subscriptions: [], expenses: [], savingsWords: [] };
  settings.paycheck = settings.paycheck || {};
  settings.monthly_bills_paid_from_checking = settings.monthly_bills_paid_from_checking || [];
  settings.subscriptions_charged_to_cards = settings.subscriptions_charged_to_cards || [];

  const pay = detectPaycheck(transactions, accounts, today);
  if (pay) {
    const paycheck = settings.paycheck;
    if (!(paycheck.usual_take_home_amount > 0)) {
      Object.assign(paycheck, pay.paycheck);
      found.paycheck = pay.paycheck;
      found.payerName = pay.payerName;
    } else {
      // Pay was typed: keep the schedule, only add the payroll words and regular check if they are missing.
      if (!(paycheck.deposit_text_contains || []).length && pay.paycheck.deposit_text_contains) { paycheck.deposit_text_contains = pay.paycheck.deposit_text_contains; found.paycheck = { ...paycheck }; found.payerName = pay.payerName; }
      if (!(paycheck.regular_take_home_amount > 0) && pay.paycheck.frequency === paycheck.frequency) { paycheck.regular_take_home_amount = pay.paycheck.regular_take_home_amount; found.paycheck = { ...paycheck }; found.payerName = pay.payerName; }
    }
  }

  const existingWords = [...settings.monthly_bills_paid_from_checking, ...settings.subscriptions_charged_to_cards]
    .flatMap((item) => [...(item.charge_text_contains || []), ...autoWordsOf(item.name)]).map((word) => word.toLowerCase()).filter((word) => word.length >= 3);
  const cardKeyByMask = Object.fromEntries(Object.entries(settings.card_masks || {}).map(([cardKey, mask]) => [mask, cardKey]));
  for (const item of detectRecurringCharges(transactions, accounts, today, alreadyBilledIds)) {
    if (item.words.some((word) => existingWords.includes(word))) continue; // already in Bills under its own name
    const base = { name: item.name, amount: item.amount, day_of_month: item.day, ...(item.words.length ? { charge_text_contains: item.words } : {}), ...(item.isExpense ? { is_expense: true } : {}), found_by_bank: true };
    if (item.accountType === "depository") {
      settings.monthly_bills_paid_from_checking.push({ ...base, ...(item.varies ? { is_estimate: true, amount_changes_every_month: true } : {}) });
    } else {
      const cardKey = cardKeyByMask[item.accountMask];
      if (!cardKey) continue;
      settings.subscriptions_charged_to_cards.push({ ...base, card: cardKey });
    }
    existingWords.push(...item.words);
    const entry = { name: item.name, amount: item.amount, day: item.day, varies: item.varies, onCard: item.accountType === "credit" };
    if (item.isExpense) found.expenses.push(entry);
    else if (item.accountType === "credit") found.subscriptions.push(entry);
    else found.bills.push(entry);
  }

  if (!(settings.transfers_ignore_text || []).length) {
    const words = detectSavingsWords(transactions, accounts, today);
    if (words.length) { settings.transfers_ignore_text = words; found.savingsWords = words; }
  }
  return found;
}

if (typeof module !== "undefined") module.exports = { detectPaycheck, detectRecurringCharges, detectSavingsWords, addCardsFromBank, autoSetupFromBank, payDepositCandidates, autoSourceKey, autoTellingWords };
