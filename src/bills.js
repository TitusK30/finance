// Finds which charges are your recurring monthly bills and subscriptions, so the Spending page can leave them out.
// Pure math. It never talks to the network.
//
// A charge counts as a bill when it fits a bill from your settings by amount, timing and account:
//  - subscriptions are on a card: the charge must be on that card
//  - bills are paid from checking: the charge must be on a bank (deposit) account
// Bills whose amount changes every month (like electricity) are matched by timing plus a utilities-style category.

const billTools = typeof module !== "undefined" ? { ...require("./forecast.js"), ...require("./spending.js") } : { itemDaysInMonth, isNeverABill };

const BILL_DATE_WINDOW_DAYS = 5; // rent posted 4 days after its due date in real data

function dayNumber(dateText) {
  const [year, month, day] = dateText.split("-").map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / 86400000);
}

function dueDateInMonth(yearMonth, dayOfMonth) {
  const [year, month] = yearMonth.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return yearMonth + "-" + String(Math.min(dayOfMonth, lastDay)).padStart(2, "0");
}

function monthBefore(yearMonth) {
  const [year, month] = yearMonth.split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

function nameWords(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((word) => word.length >= 3);
}

// Your bills and subscriptions as one list.
function recurringBills(settings) {
  const bills = (settings.monthly_bills_paid_from_checking || []).map((bill) => ({
    name: bill.name, amount: bill.amount, known_amounts: bill.known_amounts, lastMonth: bill.last_month, firstMonth: bill.first_month, onlyMonths: bill.only_months, every_days: bill.every_days, counted_from: bill.counted_from, days: [bill.day_of_month], kind: "bill", cardKey: null,
    varies: Boolean(bill.amount_changes_every_month), anyDay: false, words: bill.charge_text_contains,
  }));
  const subscriptions = (settings.subscriptions_charged_to_cards || []).map((subscription) => ({
    name: subscription.name, amount: subscription.amount, known_amounts: subscription.known_amounts, lastMonth: subscription.last_month, firstMonth: subscription.first_month, onlyMonths: subscription.only_months, every_days: subscription.every_days, counted_from: subscription.counted_from, days: subscription.assumed_days_of_month || [subscription.day_of_month], kind: "subscription",
    cardKey: subscription.card, varies: Boolean(subscription.amount_changes_every_month), anyDay: Boolean(subscription.refills_when_needed), words: subscription.charge_text_contains,
  }));
  return [...bills, ...subscriptions];
}

function billMarkKey(charge) {
  return String(charge.merchant_name || charge.name || "").toLowerCase().trim() + "|" + charge.amount.toFixed(2);
}

function onRightAccount(bill, charge, store, settings) {
  const account = store.accounts[charge.account_id];
  if (!account) return false;
  if (bill.kind === "bill") return account.type === "depository";
  if (account.type !== "credit") return false;
  // The saved last-digits link can drift, so the card's name ("Venture X" inside "Capital One Venture X") counts as the same card too.
  const card = (settings.credit_cards || {})[bill.cardKey];
  const nameMatches = Boolean(card && account.name) && String(card.display_name || "").toLowerCase().includes(String(account.name).toLowerCase());
  return account.mask === (settings.card_masks || {})[bill.cardKey] || nameMatches;
}

// Words that identify the bill in the charge text: "charge_text_contains" from the settings, otherwise the words in the bill's name.
function billWords(bill) {
  return bill.words && bill.words.length ? bill.words.map((word) => String(word).toLowerCase()) : nameWords(bill.name);
}

function textMatches(bill, charge) {
  const text = (String(charge.merchant_name || "") + " " + String(charge.name || "")).toLowerCase();
  return billWords(bill).some((word) => text.includes(word));
}

// Matching is by account, text and date. Amount is only a tie-break (or the test for a bill with no identifying words).
function chargeFitsBill(bill, charge, store, settings, expected, yearMonth) {
  if (!onRightAccount(bill, charge, store, settings)) return false;
  if (bill.anyDay ? !charge.date.startsWith(yearMonth) : Math.abs(dayNumber(charge.date) - dayNumber(expected)) > BILL_DATE_WINDOW_DAYS) return false;
  if (billWords(bill).length > 0) return textMatches(bill, charge) || (bill.anyDay && /TOLL/.test(String(charge.category_detail || "")));
  return Math.abs(charge.amount - bill.amount) < 0.01;
}


// userMarks: ["merchant|12.34", ...] charges you marked as bills by hand.
// Returns { billCharges: { transactionId: billName }, byMonth: { "2026-11": { seen: [{bill, charge}], unseen: [bill] } } }
function matchBills(settings, store, userMarks = [], todayText = "9999-12-31") {
  const bills = recurringBills(settings);
  const charges = Object.values(store.transactions).filter((charge) => charge.amount > 0).sort((first, second) => first.date.localeCompare(second.date));
  const billCharges = {};
  const byMonth = {};
  if (charges.length === 0) return { billCharges, byMonth };
  const firstDate = charges[0].date;
  const months = [...new Set(charges.map((charge) => charge.date.slice(0, 7)))].sort();
  const monthsToCheck = [...new Set([...months, ...months.map(monthBefore)])].sort();

  for (const yearMonth of monthsToCheck) {
    const seen = [];
    const unseen = [];
    const upcoming = []; // not due yet this month: the rest of the month's bills still to come
    // Refill-style bills (the toll tag) are not claimed here: their charges show up in their own Spending category.
    // An amount you typed for this month (known_amounts) stands in for the usual one.
    const billsThisMonth = bills.filter((bill) => !bill.anyDay && (!bill.lastMonth || yearMonth <= bill.lastMonth) && (!bill.firstMonth || yearMonth >= bill.firstMonth) && (!bill.onlyMonths || bill.onlyMonths.includes(Number(yearMonth.slice(5, 7))))).map((bill) => (bill.every_days ? { ...bill, days: billTools.itemDaysInMonth(bill, yearMonth) } : bill)).map((bill) => ((bill.known_amounts || {})[yearMonth] > 0 ? { ...bill, amount: bill.known_amounts[yearMonth], known: true } : bill));
    for (const bill of billsThisMonth) {
      for (const day of bill.days) {
        const expected = dueDateInMonth(yearMonth, day);
        const candidates = charges.filter((charge) => !billCharges[charge.transaction_id] && chargeFitsBill(bill, charge, store, settings, expected, yearMonth));
        // A refill-style bill can show up several times a month. Others match once per due day, nearest date first
        // (a card payment or savings move that shares a word with the bill only when nothing else fits).
        const best = bill.anyDay ? candidates : candidates.sort((first, second) => Number(billTools.isNeverABill(first)) - Number(billTools.isNeverABill(second)) || Math.abs(dayNumber(first.date) - dayNumber(expected)) - Math.abs(dayNumber(second.date) - dayNumber(expected)) || Math.abs(first.amount - bill.amount) - Math.abs(second.amount - bill.amount)).slice(0, 1);
        for (const charge of best) { billCharges[charge.transaction_id] = bill.name; seen.push({ bill, charge }); }
        if (best.length === 0 && !bill.anyDay && expected <= todayText && expected >= firstDate) unseen.push({ ...bill, expected });
        else if (best.length === 0 && !bill.anyDay && expected > todayText && yearMonth === todayText.slice(0, 7)) upcoming.push({ ...bill, expected });
      }
    }
    byMonth[yearMonth] = { seen, unseen, upcoming };
  }
  // A bill that started recently is not "missing" for months before its first charge. One never seen yet is only flagged this month.
  const firstSeenDateOf = {};
  for (const month of Object.values(byMonth)) for (const { bill, charge } of month.seen) {
    if (!firstSeenDateOf[bill.name] || charge.date < firstSeenDateOf[bill.name]) firstSeenDateOf[bill.name] = charge.date;
  }
  for (const [yearMonth, month] of Object.entries(byMonth)) {
    month.unseen = month.unseen.filter((bill) => firstSeenDateOf[bill.name]
      ? dayNumber(bill.expected) + BILL_DATE_WINDOW_DAYS >= dayNumber(firstSeenDateOf[bill.name])
      : yearMonth === todayText.slice(0, 7));
  }
  // Flag bills well past their window (overdue). When a month is over, the ones the bank never showed move to neverCharged
  // and stop counting. Ones still inside their 5-day window are held back, since a charge may yet land just after month end.
  const thisMonth = todayText.slice(0, 7);
  for (const [yearMonth, month] of Object.entries(byMonth)) {
    for (const bill of month.unseen) bill.overdue = dayNumber(bill.expected) + BILL_DATE_WINDOW_DAYS < dayNumber(todayText);
    month.neverCharged = yearMonth < thisMonth ? month.unseen.filter((bill) => bill.overdue) : [];
    if (yearMonth < thisMonth) month.unseen = [];
  }
  for (const charge of charges) {
    if (!billCharges[charge.transaction_id] && userMarks.includes(billMarkKey(charge))) billCharges[charge.transaction_id] = "Marked by you";
  }
  return { billCharges, byMonth };
}

// What each bill really cost this month. Once a bill's charge has posted, that month uses the amount the bank charged
// instead of the amount set on the Bills tab, so every monthly total and plan fixes itself. Memory only (never saved).
// Skipped: items that charge several times a month (the toll tag), and a charge far from the set amount for a bill
// that does not vary (it is probably a different purchase that happens to share the name).
let actualBillAmounts = {};
function actualAmountFor(itemName, yearMonth) { return actualBillAmounts[itemName + "|" + yearMonth] || null; }
function rememberActualBillAmounts(settings, store, userMarks, todayText) {
  const found = {};
  const matches = matchBills(settings, store, userMarks, todayText);
  for (const [yearMonth, month] of Object.entries(matches.byMonth)) {
    const amountsByName = {};
    for (const { bill, charge } of month.seen) {
      if (bill.anyDay || bill.days.length > 1) continue;
      (amountsByName[bill.name] = amountsByName[bill.name] || []).push({ bill, amount: charge.amount });
    }
    for (const [name, entries] of Object.entries(amountsByName)) {
      if (entries.length !== 1) continue;
      const { bill, amount } = entries[0];
      const setAmount = Number((recurringBills(settings).find((item) => item.name === name) || {}).amount) || 0;
      const closeEnough = bill.varies || setAmount <= 0 || Math.abs(amount - setAmount) / setAmount <= 0.6;
      if (amount > 0 && closeEnough) found[name + "|" + yearMonth] = Math.round(amount * 100) / 100;
    }
  }
  actualBillAmounts = found;
}

// Price changes on your bills and subscriptions. One counts only when the last two charges matched to the item agree
// with each other (within 2 cents), differ from the amount you set by at least $0.50 but no more than 30%, and the newest
// is from the last 45 days. A one-off charge that shares a name (an Amazon order near a subscription's day) almost never
// lands twice in a row at the same new price, so it is not flagged. Bills that change every month, refill-style items
// and items with several days a month are skipped. dismissed: ["Name|12.34"] changes you said to ignore.
function priceChanges(billMatches, todayText, dismissed = []) {
  const chargesByBill = {};
  for (const month of Object.values(billMatches.byMonth)) for (const { bill, charge } of month.seen) {
    if (bill.varies || bill.known || bill.anyDay || bill.days.length > 1) continue;
    (chargesByBill[bill.name] = chargesByBill[bill.name] || { bill, charges: [] }).charges.push(charge);
  }
  return Object.values(chargesByBill).map(({ bill, charges }) => {
    const [previous, latest] = charges.sort((first, second) => first.date.localeCompare(second.date)).slice(-2);
    if (!previous || !latest || dayNumber(todayText) - dayNumber(latest.date) > 45) return null;
    const difference = Math.round((latest.amount - bill.amount) * 100) / 100;
    if (Math.abs(latest.amount - previous.amount) > 0.02) return null;
    if (Math.abs(difference) < 0.5 || Math.abs(difference) > bill.amount * 0.3) return null;
    if (dismissed.includes(`${bill.name}|${latest.amount.toFixed(2)}`)) return null;
    return { name: bill.name, kind: bill.kind, setAmount: bill.amount, newAmount: latest.amount, difference, firstDate: previous.date, latestDate: latest.date };
  }).filter(Boolean);
}

if (typeof module !== "undefined") module.exports = { dueDateInMonth, actualAmountFor, rememberActualBillAmounts, priceChanges, matchBills, recurringBills, billMarkKey, textMatches };
