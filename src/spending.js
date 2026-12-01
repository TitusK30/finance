if (typeof require !== "undefined" && typeof isPaydayOn === "undefined") { var { isPaydayOn } = require("./forecast.js"); }

// Spending math: keeps the phone's copy of your transactions up to date and groups them by month and category.
// Pure math. It never talks to the network. Plaid sends amounts as positive = money out, negative = money in.

// Not spending: paychecks, moving money between your own accounts, and loan or card payments.
const NOT_SPENDING_CATEGORIES = ["INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"];
const KEEP_TRANSACTIONS_DAYS = 36500; // keep the whole history; if the phone ever runs out of room, saveTransactionStore drops the oldest month instead

const CATEGORY_NAMES = {
  FOOD_AND_DRINK: "Food and drink",
  GROCERIES: "Groceries",
  AMAZON: "Amazon",
  TOLLS: "Tolls",
  GENERAL_MERCHANDISE: "Shopping",
  TRANSPORTATION: "Transportation",
  TRAVEL: "Travel",
  ENTERTAINMENT: "Entertainment",
  RENT_AND_UTILITIES: "Rent and utilities",
  GENERAL_SERVICES: "Services",
  PERSONAL_CARE: "Personal care",
  MEDICAL: "Medical",
  BANK_FEES: "Bank fees",
  OTHER: "Other",
};

function roundCents(amount) {
  return Math.round(amount * 100) / 100;
}

function emptyTransactionStore() {
  return { cursors: {}, accounts: {}, transactions: {} };
}

function oldestDateToKeep(todayText) {
  const oldest = new Date(todayText + "T00:00:00Z");
  oldest.setUTCDate(oldest.getUTCDate() - KEEP_TRANSACTIONS_DAYS);
  return oldest.toISOString().slice(0, 10);
}

// Re-linked bank: when a bank login is removed and linked again (to pull more history), Plaid sends the same accounts
// under new ids. The charges already on the phone stay exactly as they are (same ids, so moved categories, splits and
// notes stay attached); they are only filed under the new account id and marked "from_old_login". The new login's
// copies of those same charges are then skipped (same account, date and amount, one for one), so only older
// history and new charges are added. It only happens when the old login no longer sends that account.
function adoptRelinkedAccounts(store, relayReply) {
  const incomingAccounts = (relayReply.items || []).flatMap((item) => item.accounts || []);
  const sameKind = (first, second) => first.mask && first.mask === second.mask && first.type === second.type && first.subtype === second.subtype;
  for (const newAccount of incomingAccounts) {
    if (store.accounts[newAccount.account_id]) continue;
    if (incomingAccounts.filter((other) => sameKind(other, newAccount)).length !== 1) continue; // old login still linked: wait
    const oldAccountIds = Object.keys(store.accounts).filter((accountId) => sameKind(store.accounts[accountId], newAccount)
      && !incomingAccounts.some((other) => other.account_id === accountId));
    if (oldAccountIds.length === 0) continue;
    for (const [transactionId, charge] of Object.entries(store.transactions)) {
      if (!oldAccountIds.includes(charge.account_id)) continue;
      if (charge.pending) { delete store.transactions[transactionId]; continue; } // the new login sends its own pending charges
      store.transactions[transactionId] = { ...charge, account_id: newAccount.account_id, from_old_login: true };
    }
    for (const oldAccountId of oldAccountIds) delete store.accounts[oldAccountId];
  }
}

// A charge from the re-linked login that the phone already holds from the old login: skip it (and remember its id).
function isCopyOfOldLoginCharge(store, transaction) {
  if (store.skipped_copies && store.skipped_copies[transaction.transaction_id]) return true;
  if (transaction.pending) return false;
  const oldTwin = Object.values(store.transactions).find((charge) => charge.from_old_login && charge.account_id === transaction.account_id
    && charge.date === transaction.date && Math.abs(charge.amount - transaction.amount) < 0.005);
  if (!oldTwin) return false;
  delete oldTwin.from_old_login; // one for one: two identical real charges still both count
  store.skipped_copies = { ...(store.skipped_copies || {}), [transaction.transaction_id]: true };
  return true;
}

// Merges what the relay sent (new, changed and removed transactions) into the phone's saved copy.
function applyTransactionChanges(store, relayReply, todayText) {
  const updated = structuredClone(store);
  adoptRelinkedAccounts(updated, relayReply);
  for (const item of relayReply.items || []) {
    updated.cursors[item.item_id] = item.next_cursor;
    for (const account of item.accounts || []) updated.accounts[account.account_id] = { ...account, login: item.login };
    for (const transaction of [...item.added, ...item.modified]) {
      if (isCopyOfOldLoginCharge(updated, transaction)) continue;
      // A posted charge replaces the pending one it came from.
      if (transaction.pending_transaction_id) delete updated.transactions[transaction.pending_transaction_id];
      updated.transactions[transaction.transaction_id] = transaction;
    }
    for (const removedId of item.removed) delete updated.transactions[removedId];
  }
  const oldest = oldestDateToKeep(todayText);
  for (const [transactionId, transaction] of Object.entries(updated.transactions)) {
    if (transaction.date < oldest) delete updated.transactions[transactionId];
  }
  return updated;
}

// Store names that override the bank's category. Names are compared with punctuation removed ("Trader Joe's" becomes "trader joes").
const GROCERY_STORES = /sprouts|trader joes?|whole foods|kroger|walmart|target|\bheb\b|family dollar/;
const TOLL_TEXT = /toll/;

function plainMerchantText(transaction) {
  return (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
}

// The person's own rules from settings.merchant_rules: [{ text: "word in the charge", category: "GROCERIES" }]. They win over the built-in ones.
let customMerchantRules = [];
function setMerchantRules(rules) {
  customMerchantRules = (rules || []).filter((rule) => rule && rule.text && rule.category).map((rule) => ({ text: String(rule.text).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim(), category: rule.category }));
}

// Charges you moved by hand (long-press a charge): { transaction_id: category }. This beats every keyword rule.
let transactionCategoryOverrides = {};
function setTransactionCategories(overrides) {
  transactionCategoryOverrides = overrides || {};
}

// Split charges: { transaction_id: [{ category, amount }] }. Each part moves that much to another category;
// whatever is left stays in the charge's own category, so the parts always add up to the charge.
let chargeSplits = {};
function setChargeSplits(splits) {
  chargeSplits = splits || {};
}

function chargeParts(charge) {
  const ownCategory = categoryOf(charge);
  const typedParts = ((charge.transaction_id && chargeSplits[charge.transaction_id]) || []).filter((part) => part && part.category && part.amount > 0);
  if (!typedParts.length || !(charge.amount > 0)) return [{ category: ownCategory, amount: charge.amount }];
  const movedTotal = roundCents(typedParts.reduce((sum, part) => sum + part.amount, 0));
  if (movedTotal > charge.amount) return [{ category: ownCategory, amount: charge.amount }]; // charge changed under the split: ignore it
  const parts = typedParts.map((part) => ({ category: part.category, amount: roundCents(part.amount) }));
  const leftOver = roundCents(charge.amount - movedTotal);
  return leftOver > 0 ? [{ category: ownCategory, amount: leftOver }, ...parts] : parts;
}

// Notes and tags you add to a charge: { transaction_id: { note, tags: [] } }.
let chargeNotes = {};
function setChargeNotes(notes) {
  chargeNotes = notes || {};
}

function chargeNoteOf(charge) {
  const entry = (charge && charge.transaction_id && chargeNotes[charge.transaction_id]) || {};
  return { note: String(entry.note || ""), tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [] };
}

// "trip, Work,  #gifts" -> ["trip", "work", "gifts"]
function tagsFromText(text) {
  return [...new Set(String(text || "").split(/[,]+/).map((tag) => tag.replace(/#/g, "").trim().toLowerCase()).filter(Boolean))].slice(0, 8);
}

// The name shown for a category: built-in ones have a nice name, a category you typed shows as you typed it.
function categoryDisplayName(category) {
  return CATEGORY_NAMES[category] || category;
}

// Every category a charge can be moved to: the built-in ones (Other last) plus any you typed before.
function spendingCategoryChoices(settings) {
  const typedBefore = new Set([...Object.values((settings && settings.transaction_categories) || {}), ...((settings && settings.merchant_rules) || []).map((rule) => rule.category)]);
  const typedNames = [...typedBefore].filter((category) => category && !CATEGORY_NAMES[category]).sort();
  const builtIn = Object.keys(CATEGORY_NAMES).filter((category) => category !== "OTHER");
  return [...builtIn, ...typedNames, "OTHER"];
}

function categoryOf(transaction) {
  if (transaction.transaction_id && transactionCategoryOverrides[transaction.transaction_id]) return transactionCategoryOverrides[transaction.transaction_id];
  const text = plainMerchantText(transaction);
  const customRule = customMerchantRules.find((rule) => rule.text && text.includes(rule.text));
  if (customRule) return customRule.category;
  if (/amazon|amzn/.test(text)) return "AMAZON";
  if (/TOLL/.test(String(transaction.category_detail || "")) || TOLL_TEXT.test(text)) return "TOLLS";
  if (GROCERY_STORES.test(text)) return "GROCERIES";
  if (/sephora/.test(text) || transaction.category === "HOME_IMPROVEMENT") return "GENERAL_MERCHANDISE";
  if (/walgreens/.test(text)) return "MEDICAL";
  if (/7eleven/.test(text)) return "TRANSPORTATION";
  if (transaction.category === "GOVERNMENT_AND_NON_PROFIT") return "GENERAL_SERVICES";
  return transaction.category && CATEGORY_NAMES[transaction.category] ? transaction.category : "OTHER";
}

function merchantName(transaction) {
  return transaction.merchant_name || transaction.name || "Unknown";
}

// Money moved, not spent: paying a credit card, and moving money to or from your own savings.
// Savings is found by the words in settings.transfers_ignore_text (like the savings bank's name), set with setSavingsAccountWords.
let savingsAccountWords = [];
function setSavingsAccountWords(words) {
  savingsAccountWords = (words || []).map((word) => String(word).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()).filter(Boolean);
}
const CARD_PAYMENT_TEXT = /credit crd|credit card|crd pmt|card pmt|card payment|payment thank you|(capital one|citi|chase|discover|amex|american express|barclays|synchrony|bank of america|wells fargo)\b.*\b(pmt|payment|autopay|epay)\b/;
function isCardPayment(transaction) {
  return String(transaction.category_detail || "").includes("CREDIT_CARD_PAYMENT") || CARD_PAYMENT_TEXT.test(plainMerchantText(transaction));
}
function isSavingsMove(transaction) {
  const text = plainMerchantText(transaction);
  return savingsAccountWords.some((word) => text.includes(word));
}
function isMoneyMovedNotSpent(transaction) {
  return isCardPayment(transaction) || isSavingsMove(transaction);
}

// Everything that counts as spending (card and bank purchases, refunds as negatives), newest first.
function spendingCharges(store) {
  return Object.values(store.transactions)
    .filter((transaction) => !NOT_SPENDING_CATEGORIES.includes(transaction.category) && !isMoneyMovedNotSpent(transaction))
    .sort((first, second) => second.date.localeCompare(first.date));
}

// Paychecks and other income deposited to your bank accounts in a month. A deposit counts when the bank calls it income,
// when its text says payroll or direct deposit, or when it contains a word from settings.paycheck.deposit_text_contains.
// Bank deposits that look like pay: the bank calls them income, the text says payroll or direct deposit,
// or the text contains a word from settings.paycheck.deposit_text_contains. Newest first.
// Money back, not money earned: refunds, returns, reversals and tax refunds.
const REFUND_TEXT = /refund|reversal|chargeback|return credit|merchandise return|purchase return/;
function isRefund(transaction) {
  const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
  return /REFUND/.test(String(transaction.category_detail || "")) || REFUND_TEXT.test(text);
}

// Refunds in a month (on any account), newest first. Amounts come back positive.
function refundsInMonth(store, yearMonth) {
  return Object.values(store.transactions)
    .filter((transaction) => transaction.amount < 0 && transaction.date.startsWith(yearMonth) && isRefund(transaction) && !isMoneyMovedNotSpent(transaction))
    .map((transaction) => ({ ...transaction, amount: -transaction.amount }))
    .sort((first, second) => second.date.localeCompare(first.date));
}

function payDeposits(store, settings, isWanted) {
  const hintWords = ((settings && settings.paycheck && settings.paycheck.deposit_text_contains) || []).map((word) => String(word).toLowerCase());
  return Object.values(store.transactions).filter((transaction) => {
    if (transaction.amount >= 0 || !isWanted(transaction)) return false; // a pending paycheck counts: it is already in the bank's available balance
    const account = store.accounts[transaction.account_id];
    if (!account || account.type !== "depository" || isSavingsMove(transaction) || isRefund(transaction)) return false; // money back (savings, refunds) is not pay
    const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
    return transaction.category === "INCOME" || /payroll|direct dep/.test(text) || hintWords.some((word) => text.includes(word));
  }).sort((first, second) => second.date.localeCompare(first.date));
}

// Paychecks and other income deposited to your bank accounts in a month.
function earnedInMonth(store, yearMonth, settings) {
  const deposits = payDeposits(store, settings, (transaction) => transaction.date.startsWith(yearMonth));
  return { total: roundCents(-deposits.reduce((sum, transaction) => sum + transaction.amount, 0)), count: deposits.length, deposits };
}


// Which scheduled paydays already have their deposit? Each recent pay deposit is matched to the closest payday that is
// up to 4 days before it or up to 6 days after it, so a paycheck sent early (before a holiday, say) is matched to the
// payday it is for. Returns { "2026-11-27": deposit, ... }.
function paydayDepositMatches(store, settings, today) {
  const matches = {};
  if (!settings || !settings.paycheck) return matches;
  const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const deposits = payDeposits(store, settings, (transaction) => transaction.date >= shift(today, -24) && transaction.date <= today).reverse();
  const paydays = [];
  for (let offset = -28; offset <= 8; offset++) if (isPaydayOn(settings.paycheck, shift(today, offset))) paydays.push(shift(today, offset));
  for (const deposit of deposits) {
    let best = null, bestGap = Infinity;
    for (const payday of paydays) {
      const gap = Math.round((Date.parse(payday + "T00:00:00Z") - Date.parse(deposit.date + "T00:00:00Z")) / 86400000);
      if (matches[payday] || gap < -4 || gap > 6) continue;
      if (Math.abs(gap) < bestGap) { best = payday; bestGap = Math.abs(gap); }
    }
    if (best) matches[best] = deposit;
  }
  return matches;
}

// Upcoming paydays (after today) whose paycheck has already arrived, so they must not be counted again.
function paidEarlyPaydays(store, settings, today) {
  return Object.keys(paydayDepositMatches(store, settings, today)).filter((payday) => payday > today);
}

// Paychecks you typed in ahead of time (settings.paycheck.expected_paychecks: [{date, amount}]). Each one stands in for the
// scheduled payday closest to it (same window as a real deposit) until the bank shows a pay deposit within 4 days of that
// date; then the real deposit takes over and the typed one is ignored. Typed paychecks more than 7 days old with no
// deposit are dropped. Returns { list: still-expected paychecks, replacedPaydays: scheduled paydays they stand in for }.
function expectedPaychecks(store, settings, today) {
  const result = { list: [], replacedPaydays: [] };
  const typed = (settings && settings.paycheck && settings.paycheck.expected_paychecks) || [];
  if (!typed.length) return result;
  const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  for (const entry of typed) {
    if (entry.date < shift(today, -7)) continue;
    const realDepositArrived = payDeposits(store, settings, (transaction) => transaction.date >= shift(entry.date, -4) && transaction.date <= shift(entry.date, 4)).length > 0;
    if (realDepositArrived) continue;
    result.list.push(entry);
    let closestPayday = null;
    for (let gap = -4; gap <= 6; gap++) {
      const payday = shift(entry.date, gap);
      if (isPaydayOn(settings.paycheck, payday) && (closestPayday === null || Math.abs(gap) < Math.abs(closestPayday.gap))) closestPayday = { payday, gap };
    }
    if (closestPayday) result.replacedPaydays.push(closestPayday.payday);
  }
  return result;
}

// The most common pay deposit amount the bank has shown (a bonus or overtime check is a one-off, so it loses).
// Returns null when there are no pay deposits yet.
function usualPayDeposit(store, settings) {
  const timesSeen = {};
  for (const deposit of payDeposits(store, settings, () => true)) timesSeen[-deposit.amount] = (timesSeen[-deposit.amount] || 0) + 1;
  const amounts = Object.keys(timesSeen).map(Number).sort((first, second) => timesSeen[second] - timesSeen[first] || second - first);
  return amounts.length ? amounts[0] : null;
}

// Money moved in or out of your bank accounts that is neither pay nor spending: Zelle, Venmo, Cash App, PayPal,
// Apple Cash and transfers the bank labels as transfers. Card payments are left out (cards are not bank accounts).
// Transfers to or from your own savings are not spending and are skipped. Add other names to settings.transfers_ignore_text.
function transfersInMonth(store, yearMonth, settings, isBill = () => false) {
  const payIds = new Set(payDeposits(store, settings, (transaction) => transaction.date.startsWith(yearMonth)).map((transaction) => transaction.transaction_id));
  const ignoredWords = [...((settings && settings.transfers_ignore_text) || []).map((word) => String(word).toLowerCase())];
  const items = Object.values(store.transactions).filter((transaction) => {
    if (ignoredWords.some((word) => plainMerchantText(transaction).includes(word))) return false;
    if (transaction.pending || !transaction.date.startsWith(yearMonth) || payIds.has(transaction.transaction_id) || isBill(transaction) || isMoneyMovedNotSpent(transaction)) return false;
    const account = store.accounts[transaction.account_id];
    if (!account || account.type !== "depository") return false;
    const text = plainMerchantText(transaction);
    return transaction.category === "TRANSFER_IN" || transaction.category === "TRANSFER_OUT" || /zelle|venmo|cash app|cashapp|paypal|apple cash/.test(text);
  }).sort((first, second) => second.date.localeCompare(first.date));
  const sumOf = (list) => roundCents(list.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0));
  return { items, totalIn: sumOf(items.filter((transaction) => transaction.amount < 0)), totalOut: sumOf(items.filter((transaction) => transaction.amount > 0)) };
}

// Money moved between your bank and your savings in a month (pending included), seen from the bank side:
// amount > 0 left the bank for savings, amount < 0 came back from savings. The savings account's own copy is skipped.
function savingsMovesInMonth(store, yearMonth, settings) {
  const savingsMask = settings && settings.account_masks && settings.account_masks.savings;
  const items = Object.values(store.transactions).filter((transaction) => {
    const account = store.accounts[transaction.account_id];
    if (!account || account.type !== "depository" || (savingsMask && account.mask === savingsMask)) return false;
    return transaction.date.startsWith(yearMonth) && isSavingsMove(transaction);
  }).sort((first, second) => second.date.localeCompare(first.date));
  const sumOf = (list) => roundCents(list.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0));
  return { items, toSavings: sumOf(items.filter((transaction) => transaction.amount > 0)), fromSavings: sumOf(items.filter((transaction) => transaction.amount < 0)) };
}

// Puts a spending-history backup back into the phone's saved copy. What is already on the phone wins; the backup only fills gaps.
// Returns null when the file is not a spending-history backup. Plaid cursors are left alone so the next refresh stays valid.
function mergeHistoryBackup(store, backup) {
  if (!backup || backup.finance_os_backup !== "spending_history" || !backup.transactions || typeof backup.transactions.transactions !== "object") return null;
  const merged = structuredClone(store);
  merged.accounts = { ...backup.transactions.accounts, ...store.accounts };
  merged.transactions = { ...backup.transactions.transactions, ...store.transactions };
  const addedCount = Object.keys(merged.transactions).length - Object.keys(store.transactions).length;
  return { store: merged, addedCount, billMarks: Array.isArray(backup.bill_marks) ? backup.bill_marks : [] };
}

function monthsWithSpending(charges) {
  return [...new Set(charges.map((charge) => charge.date.slice(0, 7)))].sort().reverse();
}

// One month, grouped by category, biggest first. Pending charges are included and counted separately too.
function monthlyBreakdown(charges, yearMonth) {
  const inMonth = charges.filter((charge) => charge.date.startsWith(yearMonth));
  const byCategory = {};
  for (const charge of inMonth) {
    const parts = chargeParts(charge);
    for (const { category, amount } of parts) {
      byCategory[category] = byCategory[category] || { category, name: categoryDisplayName(category), total: 0, charges: [] };
      byCategory[category].total = roundCents(byCategory[category].total + amount);
      byCategory[category].charges.push(parts.length > 1 ? { ...charge, amount, is_split_part: true } : charge);
    }
  }
  const categories = Object.values(byCategory).filter((entry) => entry.total > 0).sort((first, second) => second.total - first.total);
  const total = roundCents(categories.reduce((sum, entry) => sum + entry.total, 0));
  for (const entry of categories) entry.share = total > 0 ? Math.round((entry.total / total) * 100) : 0;
  const merchantTotals = {};
  for (const charge of inMonth) merchantTotals[merchantName(charge)] = roundCents((merchantTotals[merchantName(charge)] || 0) + charge.amount);
  const topMerchants = Object.entries(merchantTotals).filter(([, amount]) => amount > 0).sort((first, second) => second[1] - first[1]).slice(0, 5).map(([name, amount]) => ({ name, amount }));
  const pendingTotal = roundCents(inMonth.filter((charge) => charge.pending && charge.amount > 0).reduce((sum, charge) => sum + charge.amount, 0));
  return { yearMonth, total, categories, topMerchants, pendingTotal };
}

// This month against last month, by category. upToDay limits last month to the same days
// (for a month still in progress), so a half month is not compared with a whole one.
function previousYearMonth(yearMonth) {
  const [year, month] = yearMonth.split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

function monthComparison(charges, yearMonth, upToDay = 31) {
  const previousMonth = previousYearMonth(yearMonth);
  const current = monthlyBreakdown(charges, yearMonth);
  const previousCharges = charges.filter((charge) => Number(charge.date.slice(8, 10)) <= upToDay);
  const previous = monthlyBreakdown(previousCharges, previousMonth);
  const previousByCategory = Object.fromEntries(previous.categories.map((entry) => [entry.category, entry.total]));
  const names = new Set([...current.categories.map((entry) => entry.category), ...previous.categories.map((entry) => entry.category)]);
  const currentByCategory = Object.fromEntries(current.categories.map((entry) => [entry.category, entry.total]));
  const categories = [...names].map((category) => {
    const total = currentByCategory[category] || 0;
    const before = previousByCategory[category] || 0;
    return { category, name: categoryDisplayName(category), total, previousTotal: before, difference: roundCents(total - before) };
  }).sort((first, second) => Math.abs(second.difference) - Math.abs(first.difference));
  return { previousMonth, total: current.total, previousTotal: previous.total, difference: roundCents(current.total - previous.total), hasPrevious: previous.total > 0, categories };
}

function pendingCharges(store) {
  return Object.values(store.transactions).filter((transaction) => transaction.pending && transaction.amount > 0).sort((first, second) => second.date.localeCompare(first.date));
}

// { accountId: total of that account's pending charges }
function pendingTotalsByAccount(store) {
  const totals = {};
  for (const charge of pendingCharges(store)) totals[charge.account_id] = roundCents((totals[charge.account_id] || 0) + charge.amount);
  return totals;
}

// Which bank account is this card? The refresh remembers each card by its last four digits.
function accountIdForCard(store, settings, cardKey) {
  const mask = (settings.card_masks || {})[cardKey];
  const match = Object.entries(store.accounts).find(([, account]) => account.mask === mask && account.type === "credit");
  return match ? match[0] : null;
}

function pendingChargesForCard(store, settings, cardKey) {
  const accountId = accountIdForCard(store, settings, cardKey);
  return accountId ? pendingCharges(store).filter((charge) => charge.account_id === accountId) : [];
}

// How much of this card's open statement is pending charges (0 if none).
function pendingAmountOnCard(card) {
  return roundCents(card.balances_by_statement.reduce((sum, statement) => sum + (statement.pending_amount || 0), 0));
}

// A replaced card (lost or stolen) comes back from the bank as a new account with new last digits, and the bank
// often copies the old card's recent charges onto it. Move the old card's charges onto the new account and drop
// the copies, so nothing shows twice and the card's history stays in one place.
function mergeReplacedCardAccount(store, oldMask, newMask) {
  const updated = structuredClone(store);
  const creditIdsWithMask = (mask) => Object.keys(updated.accounts).filter((id) => updated.accounts[id].type === "credit" && updated.accounts[id].mask === mask);
  const oldAccountIds = creditIdsWithMask(oldMask);
  const newAccountId = creditIdsWithMask(newMask)[0];
  if (!newAccountId || oldAccountIds.length === 0 || oldMask === newMask) return updated;
  const chargeTwinKey = (charge) => charge.date + "|" + Number(charge.amount).toFixed(2) + "|" + plainMerchantText(charge);
  const chargesOnNewCard = new Set(Object.values(updated.transactions).filter((charge) => charge.account_id === newAccountId).map(chargeTwinKey));
  for (const [transactionId, charge] of Object.entries(updated.transactions)) {
    if (!oldAccountIds.includes(charge.account_id)) continue;
    if (charge.pending || chargesOnNewCard.has(chargeTwinKey(charge))) delete updated.transactions[transactionId];
    else updated.transactions[transactionId] = { ...charge, account_id: newAccountId };
  }
  for (const oldAccountId of oldAccountIds) delete updated.accounts[oldAccountId];
  return updated;
}

if (typeof module !== "undefined") module.exports = { mergeReplacedCardAccount, isRefund, refundsInMonth, payDeposits, setChargeSplits, chargeParts, setChargeNotes, chargeNoteOf, tagsFromText, setSavingsAccountWords, isCardPayment, isSavingsMove, isMoneyMovedNotSpent, savingsMovesInMonth, plainMerchantText, setTransactionCategories, categoryDisplayName, spendingCategoryChoices, expectedPaychecks, paydayDepositMatches, paidEarlyPaydays, setMerchantRules, mergeHistoryBackup, transfersInMonth, earnedInMonth, usualPayDeposit, categoryOf, pendingAmountOnCard, emptyTransactionStore, applyTransactionChanges, spendingCharges, monthsWithSpending, monthlyBreakdown, monthComparison, previousYearMonth, pendingCharges, pendingTotalsByAccount, accountIdForCard, pendingChargesForCard, merchantName, CATEGORY_NAMES };
