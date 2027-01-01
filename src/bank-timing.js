// Bank timing: the bank, a card and checking each update on their own day. Every decision about that gap lives here:
// which statement is open or closed, whether a card payment has already left checking, and which bills checking already paid.
// Math only: no storage, no screen, no clock. Everything it needs is passed in, so each case can be tested (test-public/).

const timingForecast = typeof module !== "undefined" ? require("./forecast.js") : { dueDateForCharge };
const timingSummaries = typeof module !== "undefined" ? require("./summaries.js") : { nextStatementCloseDate };
const timingSpending = typeof module !== "undefined" ? require("./spending.js") : { isCardPayment, purchaseDateOf, plainMerchantText };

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

// The bank's statement details can be a day behind its own charge list. Payments the list shows as posted since the statement was
// issued count too, or the same payment would come off twice: held back from checking, and again on the statement's due date.
function cardAccountsWithListedPayments(accounts, store) {
  const every = Object.values(store.transactions || {});
  return accounts.map((account) => {
    if (account.type !== "credit" || !account.statement_issue_date) return account;
    const payments = every.filter((transaction) => transaction.account_id === account.account_id && !transaction.pending && transaction.amount < 0 && transaction.date >= account.statement_issue_date && timingSpending.isCardPayment(transaction));
    const listedTotal = timingCents(payments.reduce((sum, payment) => sum - payment.amount, 0));
    const reportedTotal = account.last_payment_date && account.last_payment_date >= account.statement_issue_date ? account.last_payment_amount || 0 : 0;
    if (listedTotal <= reportedTotal) return account;
    return { ...account, last_payment_amount: listedTotal, last_payment_date: payments.map((payment) => payment.date).sort().pop() };
  });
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

// Days banks move no money: weekends and the Federal Reserve's holidays (one on a Sunday moves to Monday, on a Saturday it is not moved).
function isBankHoliday(dateText) {
  const [, month, day] = dateText.split("-").map(Number);
  const weekday = new Date(dateText + "T00:00:00Z").getUTCDay();
  const fixedHolidays = ["01-01", "06-19", "07-04", "11-11", "12-25"];
  if (fixedHolidays.includes(dateText.slice(5))) return true;
  if (weekday === 1 && fixedHolidays.includes(timingShiftDate(dateText, -1).slice(5))) return true;
  const weekOfMonth = Math.ceil(day / 7);
  if (weekday === 1) return (month === 1 && weekOfMonth === 3) || (month === 2 && weekOfMonth === 3) || (month === 5 && day > 24) || (month === 9 && weekOfMonth === 1) || (month === 10 && weekOfMonth === 2);
  return weekday === 4 && month === 11 && weekOfMonth === 4;
}
function isBusinessDay(dateText) {
  const weekday = new Date(dateText + "T00:00:00Z").getUTCDay();
  return weekday !== 0 && weekday !== 6 && !isBankHoliday(dateText);
}
function addBusinessDays(dateText, businessDays) {
  let date = dateText;
  for (let left = businessDays; left > 0;) { date = timingShiftDate(date, 1); if (isBusinessDay(date)) left -= 1; }
  return date;
}
const USUALLY_LEAVES_AFTER_BUSINESS_DAYS = 2; // when a payment normally reaches checking
const LINE_COMES_WITHIN_BUSINESS_DAYS = 5; // after this no line is coming: the money probably came from somewhere else
const lastLineDate = (payment) => addBusinessDays(payment.date, LINE_COMES_WITHIN_BUSINESS_DAYS);
const expectedOutBy = (payment) => addBusinessDays(payment.date, USUALLY_LEAVES_AFTER_BUSINESS_DAYS); // held back until then at most

// Your card a bank line names by its last digits ("ENDING IN 4821"), or null.
function cardDigitsNamedIn(transaction, accounts) {
  const numbers = String(`${transaction.merchant_name || ""} ${transaction.name || ""}`).match(/\b\d{4}\b/g) || [];
  return numbers.find((digits) => Object.values(accounts).some((account) => account.type === "credit" && account.mask === digits)) || null;
}
const CARD_BANK_NAMES = [/capital one/, /\bciti/, /\bchase\b/, /\bdiscover\b/, /\bamex\b|american express/, /barclays/, /synchrony/, /bank of america/, /wells fargo/];
const namesSameCardBank = (first, second) => CARD_BANK_NAMES.some((bankName) => bankName.test(first) && bankName.test(second));
// How well a money-out line fits a card: 0 it names the card's digits, 1 it names the card's bank, 2 nothing speaks against it,
// null it names another of your cards. The same amount is checked by the caller.
function cardFitOfLine(line, cardAccount, accounts) {
  const digits = cardDigitsNamedIn(line, accounts);
  if (digits) return digits === cardAccount.mask ? 0 : null;
  return namesSameCardBank(timingSpending.plainMerchantText(line), `${cardAccount.name || ""} ${cardAccount.official_name || ""} ${cardAccount.login || ""}`.toLowerCase()) ? 1 : 2;
}

// Card payments the card shows (posted, oldest first), each with the bank line that paid it: same amount, close in time, and never a
// line that names another of your cards. Best fit first, so two cards paid the same amount each get their own line.
// Returns { cardSide, lineFor: { payment id: line } }.
function cardPaymentsWithTheirLines(store, moneyOut) {
  const accounts = store.accounts || {};
  const seenPayments = new Map(); // a bank linked twice sends the same card twice: each payment counts once
  const cardSide = Object.values(store.transactions || {}).filter((transaction) => !transaction.pending && transaction.amount < 0 && (accounts[transaction.account_id] || {}).type === "credit" && timingSpending.isCardPayment(transaction))
    .sort((first, second) => first.date.localeCompare(second.date))
    .filter((payment) => {
      const mask = accounts[payment.account_id].mask;
      const key = `${mask}|${payment.date}|${payment.amount}`;
      if (!seenPayments.has(key)) seenPayments.set(key, payment.account_id);
      return !mask || seenPayments.get(key) === payment.account_id;
    });
  const pairs = [];
  for (const payment of cardSide) for (const line of moneyOut) {
    if (Math.abs(line.amount + payment.amount) >= 0.01 || line.date < timingShiftDate(payment.date, -6) || line.date > lastLineDate(payment)) continue;
    const fit = cardFitOfLine(line, accounts[payment.account_id], accounts);
    if (fit !== null) pairs.push({ payment, line, fit, daysApart: Math.abs(timingDayNumber(line.date) - timingDayNumber(payment.date)) });
  }
  pairs.sort((first, second) => first.fit - second.fit || first.daysApart - second.daysApart);
  const lineFor = {}, used = new Set();
  for (const { payment, line } of pairs) {
    if (lineFor[payment.transaction_id] || used.has(line.transaction_id)) continue;
    lineFor[payment.transaction_id] = line;
    used.add(line.transaction_id);
  }
  return { cardSide, lineFor };
}
const moneyOutOfChecking = (store, checkingMask) => Object.values(store.transactions || {}).filter((transaction) => transaction.amount > 0 && timingIsChecking(store, checkingMask)(transaction));

// A card payment the card already shows as paid (posted, not pending), but whose money has not left the checking balance yet.
// The bank's checking balance lags a few business days, so the app takes that amount off until the checking side catches up.
// Only counted with proof from the same card: its newest earlier payment that had time to arrive left this checking account, and
// did so on a later day than the card showed it. (Same day or earlier, and a missing line only means the bank's list is behind.)
// A card from the same bank as checking is never held back: that bank moves the money on both at once.
function unclearedCardPaymentsFromChecking(store, checkingMask, today) {
  const accounts = store.accounts || {};
  const every = Object.values(store.transactions || {});
  const isChecking = timingIsChecking(store, checkingMask);
  // The bank's own line may be worded any way, so any checking money out of the same amount counts.
  const { cardSide, lineFor } = cardPaymentsWithTheirLines(store, moneyOutOfChecking(store, checkingMask));
  // On another bank account it must read like a card payment: the same amount can also be you moving money to checking to pay the card.
  const { lineFor: otherLineFor } = cardPaymentsWithTheirLines(store, every.filter((transaction) => transaction.amount > 0 && !isChecking(transaction) && (accounts[transaction.account_id] || {}).type === "depository" && timingSpending.isCardPayment(transaction)));
  const checkingHistoryStarts = every.filter(isChecking).reduce((oldest, transaction) => (transaction.date < oldest ? transaction.date : oldest), today);
  const bankTextOf = (account) => `${account.name || ""} ${account.official_name || ""} ${account.login || ""}`.toLowerCase();
  const checkingAccounts = Object.values(accounts).filter((account) => account.type === "depository" && (!checkingMask || account.mask === checkingMask));
  const isFromCheckingsBank = (card) => checkingAccounts.some((checking) => (card.login && card.login === checking.login) || namesSameCardBank(bankTextOf(card), bankTextOf(checking)));
  const reachesCheckingLater = {}; // card account id: did its newest payment we can judge leave this checking, on a later day?
  const items = [];
  for (const payment of cardSide) {
    if (payment.date > today) continue;
    const line = lineFor[payment.transaction_id];
    if (line) reachesCheckingLater[payment.account_id] = line.date > payment.date;
    else if (otherLineFor[payment.transaction_id]) reachesCheckingLater[payment.account_id] = false;
    else if (today > lastLineDate(payment)) { if (payment.date >= checkingHistoryStarts) reachesCheckingLater[payment.account_id] = false; }
    else if (reachesCheckingLater[payment.account_id] && today <= expectedOutBy(payment) && !isFromCheckingsBank(accounts[payment.account_id])) items.push(payment);
  }
  return { total: timingCents(items.reduce((sum, payment) => sum - payment.amount, 0)), items };
}

// The combination of payments that best explains a drop in checking. Normally small money the bank has not listed yet (a $20
// transfer) may blur it, but the payments must be most of the drop: a $50 payment does not explain $240.
function paymentsThatExplainDrop(payments, drop) {
  const newest = payments.slice(-10);
  let best = [], bestTotal = 0;
  for (let combination = 1; combination < (1 << newest.length); combination += 1) {
    const chosen = newest.filter((payment, position) => combination & (1 << position));
    const total = chosen.reduce((sum, payment) => sum - payment.amount, 0);
    const fits = total <= drop + Math.max(1, total * 0.05) && total >= drop / 2;
    if (fits && total > bestTotal) { best = chosen; bestTotal = total; }
  }
  return best;
}

// The bank's checking balance often drops before its own line for a card payment comes through. Then a held-back
// payment would come off twice. rawBefore = the bank's checking balance on beforeDate (before anything was held back).
// Money in and out on checking that the bank has listed since then explains part of the change; what is left is an
// unexplained drop. Held-back payments that explain that drop have already left checking: their ids.
function paymentsAlreadyLeftChecking(store, checkingMask, items, rawNow, rawBefore, beforeDate) {
  if (typeof rawNow !== "number" || typeof rawBefore !== "number" || !beforeDate || !items.length) return [];
  const oldestFirst = [...items].sort((first, second) => first.date.localeCompare(second.date));
  return paymentsThatExplainDrop(oldestFirst, unexplainedDropSince(store, checkingMask, rawNow, rawBefore, beforeDate)).map((payment) => payment.transaction_id);
}
function unexplainedDropSince(store, checkingMask, rawNow, rawBefore, beforeDate) {
  const isChecking = timingIsChecking(store, checkingMask);
  const listedNetOut = Object.values(store.transactions || {}).filter((transaction) => isChecking(transaction) && transaction.date > beforeDate).reduce((sum, transaction) => sum + transaction.amount, 0);
  return timingCents(rawBefore - listedNetOut - rawNow);
}

// The newest day before today in a { "YYYY-MM-DD": value } record, or null.
function lastDayBefore(valuesByDay, today) {
  return Object.keys(valuesByDay).filter((date) => date < today).sort().pop() || null;
}

// How much to hold back from checking for payments still on their way, and which ones have already left it.
// rawNow = the bank's checking balance now; rawBalancesByDay = that balance on earlier days; leftBefore = { payment id: date }
// found gone on an earlier refresh. notCounted = { payment id: date } you said not to count: still in held, not in heldTotal.
// No proof, no hold: a payment is held only when a bank balance from before it was kept and checking has not fallen by it since.
function heldCardPayments({ store, checkingMask, today, rawNow, rawBalancesByDay, leftBefore, notCounted = {} }) {
  const { items } = unclearedCardPaymentsFromChecking(store, checkingMask, today);
  const notLeftBefore = items.filter((payment) => !leftBefore[payment.transaction_id]);
  const beforeDate = lastDayBefore(rawBalancesByDay, today);
  const leftNow = paymentsAlreadyLeftChecking(store, checkingMask, notLeftBefore, rawNow, beforeDate && rawBalancesByDay[beforeDate], beforeDate);
  // Checking can also drop before the card shows its side, and together with other money the bank has not listed yet. So look at
  // the balances of the days before each payment: a fall of at least that much since one of them, with no line to explain it,
  // means the payment may well be in the bank's number. The oldest must be from two days before or earlier: the day before, the
  // payment can already be out of checking as pending.
  const amountOf = (ids) => notLeftBefore.filter((payment) => ids.includes(payment.transaction_id)).reduce((sum, payment) => sum - payment.amount, 0);
  for (const payment of notLeftBefore) {
    if (leftNow.includes(payment.transaction_id)) continue;
    const daysBefore = Object.keys(rawBalancesByDay).filter((date) => date < payment.date && date >= timingShiftDate(payment.date, -6));
    const canTell = typeof rawNow === "number" && daysBefore.some((date) => date <= timingShiftDate(payment.date, -2));
    const mostUnexplained = Math.max(0, ...daysBefore.map((date) => unexplainedDropSince(store, checkingMask, rawNow, rawBalancesByDay[date], date)));
    if (!canTell || mostUnexplained - amountOf(leftNow) >= -payment.amount - 0.005) leftNow.push(payment.transaction_id);
  }
  const stillHeld = notLeftBefore.filter((payment) => !leftNow.includes(payment.transaction_id));
  const held = stillHeld.map((payment) => ({ id: payment.transaction_id, account_id: payment.account_id, amount: timingCents(-payment.amount), date: payment.date,
    expected_by: expectedOutBy(payment), is_counted: !notCounted[payment.transaction_id] }));
  return {
    held,
    heldTotal: heldTotalOf(held),
    leftChecking: Object.fromEntries(items.filter((payment) => !stillHeld.includes(payment)).map((payment) => [payment.transaction_id, payment.date])),
  };
}

const heldTotalOf = (held) => timingCents((held || []).filter((payment) => payment.is_counted).reduce((sum, payment) => sum + payment.amount, 0));

// The checking number to show, worked out again from the bank's number whenever the app draws. A number saved by an older version
// (on this phone, in a backup or from the other phone; no checking_rule) starts over from the bank's. In a newer one only held
// payments that are not held any more go back in, so a number you typed stays. savedHeld = what was held back when it was saved.
const CHECKING_RULE = 2;
function checkingByTodaysRules(balances, rawNow, savedHeld, heldNow) {
  const isOlder = balances.checking_rule !== CHECKING_RULE;
  const stillHeld = savedHeld.filter((saved) => heldNow.some((payment) => payment.id === saved.id));
  if (typeof rawNow !== "number") return { balances, held: savedHeld };
  const checking = isOlder ? rawNow - heldTotalOf(stillHeld) : balances.checking_balance + heldTotalOf(savedHeld) - heldTotalOf(stillHeld);
  return { balances: { ...balances, checking_balance: timingCents(checking), checking_rule: CHECKING_RULE }, held: stillHeld };
}

// Home's saved checking per day, with the payments held back today also taken off the days they were not held back yet. Then
// "how far did checking move" means the bank moving, not the app starting to hold a payment back. heldByDay = { day: held }.
function snapshotsOnTodaysBasis(homeSnapshotsByDay, heldNow, heldByDay, rawBalancesByDay) {
  const counted = (heldNow || []).filter((payment) => payment.is_counted);
  return Object.fromEntries(Object.entries(homeSnapshotsByDay).map(([date, snapshot]) => {
    if (!snapshot || typeof snapshot.checking !== "number") return [date, snapshot];
    const nothingWasHeld = typeof rawBalancesByDay[date] === "number" && Math.abs(rawBalancesByDay[date] - snapshot.checking) < 0.01;
    const wasHeld = (payment) => (heldByDay[date] ? heldByDay[date].some((before) => before.id === payment.id && before.is_counted) : !nothingWasHeld && payment.date <= date);
    return [date, { ...snapshot, checking: timingCents(snapshot.checking - heldTotalOf(counted.filter((payment) => !wasHeld(payment)))) }];
  }));
}

// Home's saved balances, put right for days when the app took off a card payment that was already in the bank's number. Without this
// the number going back up would look like money coming in. It was already in there when the bank has not fallen by it since that day.
function snapshotsWithoutWrongHolds({ homeSnapshotsByDay, heldNow, heldByDay, rawBalancesByDay, store, checkingMask, rawNow }) {
  const { lineFor } = cardPaymentsWithTheirLines(store, moneyOutOfChecking(store, checkingMask));
  const wasAlreadyIn = (payment, date) => {
    const line = lineFor[payment.id];
    const itsOwnLine = line && line.date > date ? line.amount : 0; // listed since: part of the drop we are looking for
    return unexplainedDropSince(store, checkingMask, rawNow, rawBalancesByDay[date], date) + itsOwnLine < payment.amount - 1;
  };
  return Object.fromEntries(Object.entries(homeSnapshotsByDay).map(([date, snapshot]) => {
    if (!snapshot || typeof snapshot.checking !== "number" || typeof rawNow !== "number" || typeof rawBalancesByDay[date] !== "number") return [date, snapshot];
    const wrongTotal = heldTotalOf((heldByDay[date] || []).filter((payment) => payment.is_counted && !(heldNow || []).some((now) => now.id === payment.id) && wasAlreadyIn(payment, date)));
    if (!wrongTotal) return [date, snapshot];
    const fixed = { ...snapshot, checking: timingCents(snapshot.checking + wrongTotal) };
    if (typeof snapshot.networth === "number") fixed.networth = timingCents(snapshot.networth + wrongTotal);
    return [date, fixed];
  }));
}

// ---- Explaining checking: what a change is made of, and the last days one by one ----

// The app's change in checking, split into what the bank did and what the app's held-back card payments did (below zero = newly
// held back, above zero = one it had already taken off has now left the bank). Null when a number is missing.
function checkingChangeParts({ appBefore, rawBefore, appNow, rawNow }) {
  if ([appBefore, rawBefore, appNow, rawNow].some((amount) => typeof amount !== "number")) return null;
  const appChange = timingCents(appNow - appBefore), bankChange = timingCents(rawNow - rawBefore);
  return { appChange, bankChange, heldChange: timingCents(appChange - bankChange) };
}

// The lines to leave for the next day so the rest adds up to the day's change (the balance was read before they came in): the fewest.
function linesNotInBalanceYet(lines, tooMuch) {
  if (Math.abs(tooMuch) < 0.01 || lines.length > 12) return [];
  let fewest = [];
  for (let combination = 1; combination < (1 << lines.length); combination += 1) {
    const chosen = lines.filter((line, position) => combination & (1 << position));
    if ((!fewest.length || chosen.length < fewest.length) && Math.abs(chosen.reduce((sum, line) => sum + line.amount, 0) - tooMuch) < 0.01) fewest = chosen;
  }
  return fewest;
}

// Checking day by day, newest first, ending on the last day the bank's balance was read. A day the app was not opened is worked
// back from the next known balance and the bank's lines. kindOf(transaction) names a line's group. Each day:
// { date, balance, is_worked_out, change, lines: [{ id, amount (money in > 0), date, pending, kind }], unlisted (part of the change
//   no bank line explains), held, app_balance (what the app showed) }
function checkingDayByDay({ store, checkingMask, today, dayCount = 10, rawBalancesByDay, heldByDay = {}, homeSnapshotsByDay = {}, kindOf = () => "charge" }) {
  const lastDay = lastDayBefore(rawBalancesByDay, timingShiftDate(today, 1));
  if (!lastDay) return [];
  const dates = Array.from({ length: dayCount + 1 }, (_, position) => timingShiftDate(lastDay, position - dayCount)); // the first is only the starting balance
  const isChecking = timingIsChecking(store, checkingMask);
  const linesByDate = {};
  for (const transaction of Object.values(store.transactions || {})) {
    if (transaction.date < dates[0] || !isChecking(transaction)) continue;
    const date = timingSpending.purchaseDateOf(transaction); // a pending line moves the balance before its posted date
    (linesByDate[date] = linesByDate[date] || []).push({ id: transaction.transaction_id, amount: -transaction.amount, date, pending: Boolean(transaction.pending), kind: kindOf(transaction) });
  }
  const sumOf = (lines) => timingCents(lines.reduce((sum, line) => sum + line.amount, 0));
  const isKnown = (date) => typeof rawBalancesByDay[date] === "number";
  const balances = {};
  for (let position = dayCount; position >= 0; position -= 1) {
    const date = dates[position], nextDate = dates[position + 1];
    balances[date] = isKnown(date) ? rawBalancesByDay[date] : timingCents(balances[nextDate] - sumOf(linesByDate[nextDate] || []));
  }
  const days = [];
  let leftForNextDay = [];
  for (let position = 1; position <= dayCount; position += 1) {
    const date = dates[position];
    const change = timingCents(balances[date] - balances[dates[position - 1]]);
    const candidates = [...leftForNextDay, ...(linesByDate[date] || [])];
    leftForNextDay = linesNotInBalanceYet(candidates, timingCents(sumOf(candidates) - change));
    const lines = candidates.filter((line) => !leftForNextDay.includes(line));
    const held = heldByDay[date] || [];
    const snapshot = homeSnapshotsByDay[date];
    const appBalance = heldByDay[date] ? timingCents(balances[date] - heldTotalOf(held)) : isKnown(date) && snapshot && typeof snapshot.checking === "number" ? snapshot.checking : balances[date];
    days.push({ date, balance: balances[date], is_worked_out: !isKnown(date), change, lines, unlisted: timingCents(change - sumOf(lines)), held, app_balance: appBalance });
  }
  return days.reverse();
}

// A day in a few words: "Paycheck", the shop's name for a single charge, "2 transfers, 1 charge", or "No change".
const CHECKING_LINE_WORDS = { paycheck: ["paycheck", "paychecks"], deposit: ["deposit", "deposits"], transfer: ["transfer", "transfers"], card: ["card payment", "card payments"], charge: ["charge", "charges"] };
function checkingDayHeadline(day, nameOfLine) {
  if (!day.lines.length) return Math.abs(day.unlisted) >= 0.01 ? "Balance moved" : "No change";
  if (day.lines.length === 1) {
    const [word] = CHECKING_LINE_WORDS[day.lines[0].kind];
    return day.lines[0].kind === "charge" ? nameOfLine(day.lines[0]) : word[0].toUpperCase() + word.slice(1);
  }
  const counts = Object.entries(CHECKING_LINE_WORDS).map(([kind, [one, many]]) => ({ count: day.lines.filter((line) => line.kind === kind).length, one, many })).filter(({ count }) => count > 0);
  const inWords = ({ count, one, many }) => `${count} ${count === 1 ? one : many}`;
  return counts.length > 2 ? `${inWords(counts[0])}, ${day.lines.length - counts[0].count} more` : counts.map(inWords).join(", ");
}

// The days (newest first) in groups: each day that has something to say on its own, and each run of quiet days together. A day is
// quiet when nothing moved and the app was as far from the bank's number as the day before. Each group: { is_quiet, days }.
function groupQuietDays(days) {
  const appDifference = (day) => (day ? timingCents(day.app_balance - day.balance) : 0);
  const groups = [];
  days.forEach((day, position) => {
    const isQuiet = !day.lines.length && Math.abs(day.change) < 0.01 && Math.abs(appDifference(day) - appDifference(days[position + 1])) < 0.01;
    const newest = groups[groups.length - 1];
    if (isQuiet && newest && newest.is_quiet) newest.days.push(day);
    else groups.push({ is_quiet: isQuiet, days: [day] });
  });
  return groups;
}

// A bank's line without its long reference numbers: "Sample Transfer 5550001111" reads "Sample Transfer". The whole line shows when tapped.
function shortBankText(text) {
  const words = String(text).split(/\s+/).filter((word) => !/\d{6,}/.test(word));
  return words.length ? words.join(" ") : String(text);
}

// ---- Bills and card payments due now: did checking already pay them? ----

// Closed card statements due today that the bank still shows as owed.
function closedCardPaymentsDueOn(creditCards, today) {
  return Object.values(creditCards || {}).flatMap((card) => (card.balances_by_statement || [])
    .filter((statement) => !statement.still_accumulating && statement.due_date === today && statement.amount > 0)
    .map((statement) => ({ name: card.display_name + " payment", amount: statement.amount, isCardPayment: true })));
}

// Closed card statements that checking already lists as paid while the card still shows them owed: their names in the forecast.
// The line must read like a card payment of exactly that amount since the statement closed, and not belong to another card.
function closedStatementsPaidOnChecking(store, settings, today) {
  const accounts = store.accounts || {};
  const moneyOut = moneyOutOfChecking(store, (settings.account_masks || {}).checking);
  const used = new Set(Object.values(cardPaymentsWithTheirLines(store, moneyOut).lineFor).map((line) => line.transaction_id));
  const pairs = Object.entries(settings.credit_cards || {}).flatMap(([cardKey, card]) => {
    const mask = (settings.card_masks || {})[cardKey];
    const cardAccount = Object.values(accounts).find((account) => account.type === "credit" && account.mask === mask) || { mask, name: card.display_name };
    return (card.balances_by_statement || []).filter((statement) => !statement.still_accumulating && statement.amount > 0).flatMap((statement) => moneyOut
      .filter((line) => !used.has(line.transaction_id) && Math.abs(line.amount - statement.amount) < 0.01 && statement.statement_closed_on && line.date >= statement.statement_closed_on && line.date <= today && timingSpending.isCardPayment(line))
      .map((line) => ({ line, name: card.display_name + " payment", fit: cardFitOfLine(line, cardAccount, accounts) })));
  }).filter((pair) => pair.fit !== null).sort((first, second) => first.fit - second.fit);
  const names = [];
  for (const { line, name } of pairs) if (!used.has(line.transaction_id) && !names.includes(name)) { used.add(line.transaction_id); names.push(name); }
  return names;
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

if (typeof module !== "undefined") module.exports = { isBankHoliday, addBusinessDays, cardAccountsWithListedPayments, snapshotsOnTodaysBasis, snapshotsWithoutWrongHolds, CHECKING_RULE, checkingByTodaysRules, closedStatementsPaidOnChecking, checkingChangeParts, checkingDayByDay, checkingDayHeadline, groupQuietDays, shortBankText, openCycleCloseDate, statementsFromBank, statementsFromTypedAmounts, unclearedCardPaymentsFromChecking, paymentsAlreadyLeftChecking, lastDayBefore, heldCardPayments, closedCardPaymentsDueOn, stillOwedAfterCheckingDrop, cardPaymentWhy };
