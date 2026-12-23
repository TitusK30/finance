// Bank timing: the bank, a card and checking each update on their own day. Every decision about that gap lives here:
// which statement is open or closed, whether a card payment has already left checking, and which bills checking already paid.
// Math only: no storage, no screen, no clock. Everything it needs is passed in, so each case can be tested (test-public/).

const timingForecast = typeof module !== "undefined" ? require("./forecast.js") : { dueDateForCharge };
const timingSummaries = typeof module !== "undefined" ? require("./summaries.js") : { nextStatementCloseDate };
const timingSpending = typeof module !== "undefined" ? require("./spending.js") : { isCardPayment };

const timingCents = (amount) => Math.round(amount * 100) / 100;
const timingShiftDate = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
const timingDayNumber = (dateText) => Math.round(Date.parse(dateText + "T00:00:00Z") / 86400000);
const timingLastDayOfMonth = (dateText) => new Date(Date.UTC(Number(dateText.slice(0, 4)), Number(dateText.slice(5, 7)), 0)).getUTCDate();

// ---- Which statement is open, and when it closes ----

// A statement that closes today is still the open one (the search starts the day after its start date, so start from yesterday).
function closeDateFromToday(card, today) {
  return timingSummaries.nextStatementCloseDate(card, timingShiftDate(today, -1));
}

// The close date to show for a card: once the bank shows that statement issued, the open cycle moves to the following month.
function openCycleCloseDate(card, today) {
  const closeDate = closeDateFromToday(card, today);
  // Issued = the bank's closed statement closed on or after this date, or is due on the date that close date's statement is due.
  const bankAlreadyIssued = card.balances_by_statement.some((statement) => !statement.still_accumulating && (statement.statement_closed_on >= closeDate || statement.due_date === timingForecast.dueDateForCharge(card, closeDate)));
  return bankAlreadyIssued ? timingSummaries.nextStatementCloseDate(card, timingShiftDate(closeDate, 1)) : closeDate;
}

// Closed = last statement still owed. Open = everything charged since, with pending charges included.
// The open entry's amount includes pending so the forecast and utilization see it; pending_amount says how much of it is pending.
function statementsFromBank(card, account, today, pendingAmount = 0) {
  const paidSinceStatement = account.last_payment_date && account.last_payment_date >= account.statement_issue_date ? account.last_payment_amount || 0 : 0;
  const closedOwed = timingCents(Math.max(0, account.statement_balance - paidSinceStatement));
  const closedIsStillDue = closedOwed > 0.005 && Boolean(account.next_due_date) && account.next_due_date >= today;
  const statements = [];
  if (closedIsStillDue) statements.push({ amount: closedOwed, statement_closed_on: account.statement_issue_date, due_date: account.next_due_date });
  const postedOpen = timingCents(Math.max(0, account.current - (closedIsStillDue ? closedOwed : 0)));
  if (postedOpen + pendingAmount > 0.005) {
    let closeDate = closeDateFromToday(card, today);
    // Once the bank shows today's statement issued, the open cycle moves to the following month.
    if (account.statement_issue_date && account.statement_issue_date >= closeDate) closeDate = timingSummaries.nextStatementCloseDate(card, closeDate);
    const openEntry = { amount: timingCents(postedOpen + pendingAmount), statement_closes_on: closeDate, due_date: timingForecast.dueDateForCharge(card, closeDate), still_accumulating: true };
    if (pendingAmount > 0.005) openEntry.pending_amount = pendingAmount;
    statements.push(openEntry);
  }
  return statements;
}

// The most recent statement close on or before today. Day 31 in a 30-day month closes on that month's last day.
function lastStatementCloseDate(card, today) {
  for (let date = today; ; date = timingShiftDate(date, -1)) {
    if (Number(date.slice(8, 10)) === Math.min(card.statement_close_day, timingLastDayOfMonth(date))) return date;
  }
}

// What you owe on a card, typed in: a closed statement (due on its date) and the open one that is still building.
function statementsFromTypedAmounts(card, closedAmount, openAmount, today) {
  const statements = [];
  const lastClose = lastStatementCloseDate(card, today);
  const closedDue = timingForecast.dueDateForCharge(card, lastClose);
  if (closedAmount > 0 && closedDue >= today) statements.push({ amount: closedAmount, statement_closed_on: lastClose, due_date: closedDue });
  if (openAmount > 0) {
    const closeDate = closeDateFromToday(card, today);
    statements.push({ amount: openAmount, statement_closes_on: closeDate, due_date: timingForecast.dueDateForCharge(card, closeDate), still_accumulating: true });
  }
  return statements;
}

// ---- Card payments the card shows as paid: has the money left checking yet? ----

const timingIsChecking = (store, checkingMask) => (transaction) => {
  const account = (store.accounts || {})[transaction.account_id];
  return account && account.type === "depository" && (!checkingMask || account.mask === checkingMask);
};

// A card payment the card already shows as paid, but whose money has not left the checking balance yet.
// The bank's checking balance lags a day or two, so the app takes that amount off until the checking side catches up.
// Only counted when earlier card payments did leave this checking account (proof the payments come from here).
function unclearedCardPaymentsFromChecking(store, checkingMask, today) {
  const accounts = store.accounts || {};
  const every = Object.values(store.transactions || {});
  const isChecking = timingIsChecking(store, checkingMask);
  const cardSide = every.filter((transaction) => timingSpending.isCardPayment(transaction) && (accounts[transaction.account_id] || {}).type === "credit" && transaction.amount < 0);
  // The bank's own line may be worded any way, so any checking money out of the same amount counts.
  const bankSide = every.filter((transaction) => isChecking(transaction) && transaction.amount > 0);
  const used = new Set();
  const matches = (payment) => {
    const found = bankSide.find((out) => !used.has(out.transaction_id) && Math.abs(out.amount + payment.amount) < 0.01 && Math.abs(timingDayNumber(out.date) - timingDayNumber(payment.date)) <= 6);
    if (found) used.add(found.transaction_id);
    return Boolean(found);
  };
  const oldestFirst = [...cardSide].sort((first, second) => first.date.localeCompare(second.date));
  const unmatched = oldestFirst.filter((payment) => !matches(payment));
  const earlierOnesLeftChecking = oldestFirst.length > unmatched.length;
  const recentFrom = timingDayNumber(today) - 7;
  const items = earlierOnesLeftChecking ? unmatched.filter((payment) => timingDayNumber(payment.date) >= recentFrom && payment.date <= today) : [];
  return { total: timingCents(items.reduce((sum, payment) => sum - payment.amount, 0)), items };
}

// The bank's checking balance often drops before its own line for a card payment comes through. Then a held-back
// payment would come off twice. rawBefore = the bank's checking balance on beforeDate (before anything was held back).
// Money in and out on checking that the bank has listed since then explains part of the change; what is left is an
// unexplained drop. Held-back payments (oldest first) that fit in that drop have already left checking: their ids.
function paymentsAlreadyLeftChecking(store, checkingMask, items, rawNow, rawBefore, beforeDate) {
  if (typeof rawNow !== "number" || typeof rawBefore !== "number" || !beforeDate || !items.length) return [];
  const isChecking = timingIsChecking(store, checkingMask);
  const listedNetOut = Object.values(store.transactions || {}).filter((transaction) => isChecking(transaction) && transaction.date > beforeDate).reduce((sum, transaction) => sum + transaction.amount, 0);
  let unexplainedDrop = timingCents(rawBefore - listedNetOut - rawNow);
  const leftIds = [];
  for (const payment of [...items].sort((first, second) => first.date.localeCompare(second.date))) {
    const amount = -payment.amount;
    // Small money in or out the bank has not listed yet (a $20 transfer) can blur the drop, so near enough counts.
    if (amount <= unexplainedDrop + Math.max(1, amount * 0.05)) { leftIds.push(payment.transaction_id); unexplainedDrop -= amount; }
  }
  return leftIds;
}

// The newest day before today in a { "YYYY-MM-DD": value } record, or null.
function lastDayBefore(valuesByDay, today) {
  return Object.keys(valuesByDay).filter((date) => date < today).sort().pop() || null;
}

// How much to hold back from checking for payments still on their way, and which ones have already left it.
// rawNow = the bank's checking balance now; rawBalancesByDay = that balance on earlier days; homeSnapshotsByDay = Home's saved
// balances per day, used when no raw one was kept; leftBefore = { payment id: date } found gone on an earlier refresh.
function heldCardPayments({ store, checkingMask, today, rawNow, rawBalancesByDay, homeSnapshotsByDay, leftBefore }) {
  const { items } = unclearedCardPaymentsFromChecking(store, checkingMask, today);
  let beforeDate = lastDayBefore(rawBalancesByDay, today);
  let rawBefore = beforeDate ? rawBalancesByDay[beforeDate] : null;
  if (rawBefore === null) {
    // No bank balance kept yet: the last day's Home balance had the payments dated by then already taken off.
    beforeDate = lastDayBefore(homeSnapshotsByDay, today);
    const before = beforeDate ? homeSnapshotsByDay[beforeDate] : null;
    rawBefore = before && typeof before.checking === "number" ? before.checking - items.filter((payment) => payment.date <= beforeDate).reduce((sum, payment) => sum + payment.amount, 0) : null;
  }
  const notLeftBefore = items.filter((payment) => !leftBefore[payment.transaction_id]);
  const leftNow = paymentsAlreadyLeftChecking(store, checkingMask, notLeftBefore, rawNow, rawBefore, beforeDate);
  const stillHeld = notLeftBefore.filter((payment) => !leftNow.includes(payment.transaction_id));
  return {
    heldTotal: timingCents(stillHeld.reduce((sum, payment) => sum - payment.amount, 0)),
    leftChecking: Object.fromEntries(items.filter((payment) => !stillHeld.includes(payment)).map((payment) => [payment.transaction_id, payment.date])),
  };
}

// ---- Bills and card payments due now: did checking already pay them? ----

// Closed card statements due today that the bank still shows as owed.
function closedCardPaymentsDueOn(creditCards, today) {
  return Object.values(creditCards || {}).flatMap((card) => (card.balances_by_statement || [])
    .filter((statement) => !statement.still_accumulating && statement.due_date === today && statement.amount > 0)
    .map((statement) => ({ name: card.display_name + " payment", amount: statement.amount, isCardPayment: true })));
}

// The live checking balance often drops before the charge itself comes through, so any combination of these bills and card
// payments whose total equals (within a cent) how far checking fell is treated as already paid; the rest are still owed.
function stillOwedAfterCheckingDrop(owedItems, checkingBefore, checkingNow) {
  if (owedItems.length === 0 || typeof checkingBefore !== "number") return owedItems;
  const checkingDrop = timingCents(checkingBefore - checkingNow);
  if (checkingDrop <= 0 || owedItems.length > 12) return owedItems;
  // Try every combination (a handful of items at most) and take the first one that adds up to the drop.
  for (let combination = 1; combination < (1 << owedItems.length); combination += 1) {
    const paidOnes = owedItems.filter((item, position) => combination & (1 << position));
    const paidTotal = paidOnes.reduce((sum, item) => sum + item.amount, 0);
    if (Math.abs(paidTotal - checkingDrop) < 0.01) return owedItems.filter((item) => !paidOnes.includes(item));
  }
  return owedItems;
}

// ---- Why a card payment is in the forecast, in a few words ----

// The close date of the statement that is due on dueDate.
function closeDateOfStatementDue(card, dueDate) {
  const closeMonth = new Date(Date.UTC(Number(dueDate.slice(0, 4)), Number(dueDate.slice(5, 7)) - 1 - (card.payment_due_in_following_month ? 1 : 0), 1)).toISOString().slice(0, 8);
  return closeMonth + String(Math.min(card.statement_close_day, timingLastDayOfMonth(closeMonth + "01"))).padStart(2, "0");
}

// payment: { isOpen, hasBankStatement (false = only charges that are still to come), closesOn, card }.
function cardPaymentWhy(payment, dueDate, alreadyLeftChecking = false) {
  const monthAndDay = (dateText) => new Date(dateText + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (alreadyLeftChecking) return "already left checking, skipped";
  if (!payment.isOpen) return `closed statement, due ${monthAndDay(dueDate)}`;
  const closesOn = payment.closesOn || (payment.card ? closeDateOfStatementDue(payment.card, dueDate) : null);
  return (payment.hasBankStatement ? "open statement so far" : "expected charges only") + (closesOn ? `, closes ${monthAndDay(closesOn)}` : "");
}

if (typeof module !== "undefined") module.exports = { openCycleCloseDate, statementsFromBank, statementsFromTypedAmounts, unclearedCardPaymentsFromChecking, paymentsAlreadyLeftChecking, lastDayBefore, heldCardPayments, closedCardPaymentsDueOn, stillOwedAfterCheckingDrop, cardPaymentWhy };
