// Forecast engine: walks day by day and tracks the checking balance.
// No money moves in here, it only reads the settings and does the math.

const WEEKDAY_NUMBERS = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };

function toDateText(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(dateText, numberOfDays) {
  const date = new Date(dateText + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + numberOfDays);
  return toDateText(date);
}

function roundToCents(amount) {
  return Math.round(amount * 100) / 100;
}

// Day 31 in a 30-day month lands on the last day of that month.
function dayOfMonthOn(dateText, dayOfMonth) {
  const date = new Date(dateText + "T00:00:00Z");
  const lastDayOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return date.getUTCDate() === Math.min(dayOfMonth, lastDayOfMonth);
}

// Is this date a payday? frequency: weekly (default), biweekly (every other pay weekday, counted from biweekly_start_date),
// semimonthly (two days a month) or monthly (one day a month).
function isPaydayOn(paycheck, dateText) {
  const frequency = paycheck.frequency || "weekly";
  if (frequency === "monthly") return dayOfMonthOn(dateText, paycheck.month_day || 1);
  if (frequency === "semimonthly") return (paycheck.semimonthly_days || [1, 15]).some((day) => dayOfMonthOn(dateText, day));
  if (new Date(dateText + "T00:00:00Z").getUTCDay() !== WEEKDAY_NUMBERS[paycheck.pay_weekday]) return false;
  if (frequency === "biweekly" && paycheck.biweekly_start_date) {
    const weeksApart = Math.round((new Date(dateText + "T00:00:00Z") - new Date(paycheck.biweekly_start_date + "T00:00:00Z")) / (7 * 86400000));
    return weeksApart % 2 === 0;
  }
  return true;
}

// A bill that comes only in some months (insurance twice a year, a yearly plan) lists them in only_months ([1, 7]). Without it, every month.
function comesInMonth(item, dateText) {
  return !item.only_months || item.only_months.includes(Number(dateText.slice(5, 7)));
}

// Does a bill or subscription come out on this day? Most come on a day of the month. A weekly or every-two-weeks one
// (day care, some car loans) has every_days (7 or 14) and is counted from the date in counted_from.
function itemComesOn(item, dateText) {
  if (item.every_days) return Math.round((Date.parse(dateText + "T00:00:00Z") - Date.parse(item.counted_from + "T00:00:00Z")) / 86400000) % item.every_days === 0;
  return (item.assumed_days_of_month || [item.day_of_month]).some((day) => day && dayOfMonthOn(dateText, day));
}
// The days of one month an item comes on: [15], or [2, 9, 16, 23, 30] for a weekly one.
function itemDaysInMonth(item, yearMonth) {
  if (!item.every_days) return item.assumed_days_of_month || [item.day_of_month];
  const daysInMonth = new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: daysInMonth }, (_, position) => position + 1).filter((day) => itemComesOn(item, `${yearMonth}-${String(day).padStart(2, "0")}`));
}

function paychecksPerYear(paycheck) {
  return { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }[paycheck.frequency || "weekly"] || 52;
}

// Which statement a new charge lands on, and the date that statement is due.
function dueDateForCharge(card, chargeDate) {
  let closeDate = chargeDate.slice(0, 8) + String(card.statement_close_day).padStart(2, "0");
  if (closeDate < chargeDate) closeDate = addDays(closeDate.slice(0, 8) + "01", 32).slice(0, 8) + String(card.statement_close_day).padStart(2, "0");
  const closeMonthStart = new Date(closeDate.slice(0, 8) + "01T00:00:00Z");
  const monthsToAdd = card.payment_due_in_following_month ? 1 : 0;
  const dueMonth = new Date(Date.UTC(closeMonthStart.getUTCFullYear(), closeMonthStart.getUTCMonth() + monthsToAdd, card.payment_due_day));
  return toDateText(dueMonth);
}

// How many days from today until the statement due on dueDate closes (0 when it closes today).
function daysUntilStatementCloses(card, dueDate, today) {
  const monthsBack = card.payment_due_in_following_month ? 1 : 0;
  const dueMonthStart = new Date(dueDate.slice(0, 8) + "01T00:00:00Z");
  const closeDate = toDateText(new Date(Date.UTC(dueMonthStart.getUTCFullYear(), dueMonthStart.getUTCMonth() - monthsBack, card.statement_close_day)));
  return Math.max(0, Math.round((Date.parse(closeDate + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000));
}

// whatIfPurchases: [{ label, amount, date, paid_with: "checking" or a card key }]
// Paydays whose paycheck already arrived early (set from the bank's deposits), so the forecast does not add it twice.
let paidEarlyDates = [];
function setPaidEarlyDates(dates) { paidEarlyDates = dates || []; }
// Bills paid from checking that are due today and not yet seen leaving the bank ([{name, amount, varies, known}]); they come out today.
// A bill or subscription's amount for the month a date falls in: the exact amount you typed for that month
// (known_amounts {"YYYY-MM": amount}, like an electric bill you already know), else its usual amount.
function knownAmountFor(item, dateText) {
  const yearMonth = String(dateText).slice(0, 7);
  const actual = typeof actualAmountFor === "function" ? actualAmountFor(item.name, yearMonth) : null; // what the bank really charged that month
  if (actual > 0 && !item.assumed_days_of_month) return actual;
  const known = (item.known_amounts || {})[yearMonth];
  return known > 0 ? known : item.amount;
}

let unpaidBillsDueToday = [];
function setUnpaidBillsDueToday(bills) { unpaidBillsDueToday = bills || []; }
// Closed card payments checking already paid (it lists them, or its balance fell by one due today; the card has not caught up): labels like "Citi payment".
let cardPaymentsAlreadyInBalance = [];
function setCardPaymentsAlreadyInBalance(labels) { cardPaymentsAlreadyInBalance = labels || []; }
function isCardPaymentAlreadyInBalance(label) { return cardPaymentsAlreadyInBalance.includes(label); }

// When the bank has not yet split a card into closed and open, the Cards tile guesses the split from charge dates
// ({closedAmount, openAmount, closeDate} per card key). The forecast uses the same guess, so the closed part is due on its own date.
let guessedStatementSplits = {};
function setGuessedStatementSplits(splitsByCardKey) { guessedStatementSplits = splitsByCardKey || {}; }
// Paychecks typed in by hand ([{date, amount}]) that are added on their own date.
let typedPaychecks = [];
function setTypedPaychecks(paychecks) { typedPaychecks = paychecks || []; }

function buildForecast(settings, horizonDays, whatIfPurchases = []) {
  const startDate = settings.starting_balances.as_of_date;
  const lastDate = addDays(startDate, horizonDays);
  // Optional everyday spending: the monthly allowance, taken out of checking in one weekly piece each Sunday.
  const weeklyEverydaySpending = roundToCents(((settings.optional_monthly_variable_spending_allowance || 0) * 12) / 52);

  // Card payments coming out of checking, keyed by due date.
  const cardPaymentsByDueDate = {};
  // isOpen: the amount comes from a statement still accumulating (it can grow); otherwise the statement is closed and final.
  // bankStatement: the statement the bank (or you) reported; without one the payment is only charges still to come.
  function scheduleCardPayment(dueDate, amount, label, isOpen = true, card = null, bankStatement = null) {
    cardPaymentsByDueDate[dueDate] = cardPaymentsByDueDate[dueDate] || [];
    const existingPayment = cardPaymentsByDueDate[dueDate].find((payment) => payment.label === label);
    if (existingPayment) { existingPayment.amount = roundToCents(existingPayment.amount + amount); existingPayment.isOpen = existingPayment.isOpen || isOpen; }
    else cardPaymentsByDueDate[dueDate].push({ label, amount, isOpen, card, hasBankStatement: Boolean(bankStatement), closesOn: bankStatement && bankStatement.statement_closes_on });
  }

  for (const [cardKey, card] of Object.entries(settings.credit_cards)) {
    const guessedSplit = guessedStatementSplits[cardKey];
    for (const statement of card.balances_by_statement) {
      if (guessedSplit && statement.still_accumulating) {
        scheduleCardPayment(dueDateForCharge(card, guessedSplit.closeDate), guessedSplit.closedAmount, card.display_name + " payment", false, card, { statement_closes_on: guessedSplit.closeDate });
        if (guessedSplit.openAmount > 0.005) scheduleCardPayment(statement.due_date, guessedSplit.openAmount, card.display_name + " payment", true, card, statement);
        continue;
      }
      scheduleCardPayment(statement.due_date, statement.amount, card.display_name + " payment", Boolean(statement.still_accumulating), card, statement);
    }
  }

  // Future subscription charges pile onto the statement they fall in.
  const subscriptions = settings.subscriptions_charged_to_cards || [];
  for (let date = addDays(startDate, 1); date <= lastDate; date = addDays(date, 1)) {
    for (const subscription of subscriptions) {
      if (!itemComesOn(subscription, date) || (subscription.last_month && date.slice(0, 7) > subscription.last_month) || (subscription.first_month && date.slice(0, 7) < subscription.first_month) || !comesInMonth(subscription, date)) continue;
      const card = settings.credit_cards[subscription.card];
      scheduleCardPayment(dueDateForCharge(card, date), knownAmountFor(subscription, date), card.display_name + " payment", true, card);
    }
    // Annual fees post once a year on their month and day.
    for (const fee of settings.annual_card_fees || []) {
      if (Number(date.slice(5, 7)) !== fee.month || !dayOfMonthOn(date, fee.day)) continue;
      const card = settings.credit_cards[fee.card];
      scheduleCardPayment(dueDateForCharge(card, date), fee.amount, card.display_name + " payment", true, card);
    }
  }

  // What-if purchases: a card purchase joins its statement, a checking purchase hits that day.
  const whatIfCheckingPurchases = [];
  const firstForecastDate = addDays(startDate, 1);
  for (const originalPurchase of whatIfPurchases) {
    const purchase = { ...originalPurchase, date: originalPurchase.date < firstForecastDate ? firstForecastDate : originalPurchase.date };
    if (purchase.paid_with === "checking") {
      whatIfCheckingPurchases.push(purchase);
    } else {
      const card = settings.credit_cards[purchase.paid_with];
      scheduleCardPayment(dueDateForCharge(card, purchase.date), purchase.amount, card.display_name + " payment", true, card);
    }
  }

  // bank-timing.js loads after this file, so it is looked up when a forecast is built.
  const whyOf = typeof cardPaymentWhy === "function" ? cardPaymentWhy : require("./bank-timing.js").cardPaymentWhy;
  const days = [];
  let checkingBalance = settings.starting_balances.checking_balance;

  // Today: a card statement due today that the bank still shows as owed has not left checking yet, so it comes out now.
  const todayBills = unpaidBillsDueToday.map((bill) => ({ label: bill.name, amount: -bill.amount, is_estimate: Boolean(bill.varies) && !bill.known, is_on_the_way: true }));
  const cardPaymentsToday = cardPaymentsByDueDate[startDate] || [];
  const alreadyLeftChecking = (cardPayment) => !cardPayment.isOpen && isCardPaymentAlreadyInBalance(cardPayment.label);
  const todayEvents = [...todayBills, ...cardPaymentsToday.filter((cardPayment) => !alreadyLeftChecking(cardPayment)).map((cardPayment) => ({ label: cardPayment.label, amount: -cardPayment.amount, card_state: cardPayment.isOpen ? "open" : "closed", why: whyOf(cardPayment, startDate) }))];
  // Left out of the math on purpose; kept so Today can say why.
  const skippedCardPayments = Object.keys(cardPaymentsByDueDate).filter((date) => date >= startDate && date <= lastDate).sort()
    .flatMap((date) => cardPaymentsByDueDate[date].filter(alreadyLeftChecking).map((cardPayment) => ({ label: cardPayment.label, amount: -cardPayment.amount, why: whyOf(cardPayment, date, true) })));
  for (const event of todayEvents) checkingBalance = roundToCents(checkingBalance + event.amount);
  const today = { date: startDate, events: todayEvents, checking_balance: checkingBalance };

  for (let date = addDays(startDate, 1); date <= lastDate; date = addDays(date, 1)) {
    const events = [];
    const dayOfWeek = new Date(date + "T00:00:00Z").getUTCDay();

    if (isPaydayOn(settings.paycheck, date) && !paidEarlyDates.includes(date)) {
      const paycheckAmount = settings.paycheck.one_time_amount_overrides[date] ?? settings.paycheck.usual_take_home_amount;
      events.push({ label: "Paycheck", amount: paycheckAmount });
    }
    // A second job or a partner's pay (settings.other_paychecks), each on its own schedule.
    for (const other of settings.other_paychecks || []) if (other.usual_take_home_amount > 0 && isPaydayOn(other, date)) events.push({ label: other.name || "Second paycheck", amount: other.usual_take_home_amount });
    for (const typed of typedPaychecks) if (typed.date === date || (date === firstForecastDate && typed.date <= startDate)) events.push({ label: "Paycheck", amount: typed.amount });

    if (weeklyEverydaySpending > 0 && dayOfWeek === 0) events.push({ label: "Everyday spending", amount: -weeklyEverydaySpending, is_estimate: true });

    for (const bill of settings.monthly_bills_paid_from_checking) {
      if (itemComesOn(bill, date) && !(bill.last_month && date.slice(0, 7) > bill.last_month) && !(bill.first_month && date.slice(0, 7) < bill.first_month) && comesInMonth(bill, date)) {
        const knownAmount = (bill.known_amounts || {})[date.slice(0, 7)];
        events.push({ label: bill.name, amount: -knownAmountFor(bill, date), is_estimate: Boolean(bill.is_estimate) && !(knownAmount > 0) });
      }
    }

    for (const purchase of whatIfCheckingPurchases) {
      if (purchase.date === date) events.push({ label: purchase.label, amount: -purchase.amount });
    }

    for (const cardPayment of (cardPaymentsByDueDate[date] || []).filter((payment) => !alreadyLeftChecking(payment))) {
      const cardEvent = { label: cardPayment.label, amount: -cardPayment.amount, card_state: cardPayment.isOpen ? "open" : "closed", why: whyOf(cardPayment, date) };
      if (cardPayment.isOpen && cardPayment.card) cardEvent.days_until_close = daysUntilStatementCloses(cardPayment.card, date, startDate);
      events.push(cardEvent);
    }

    for (const event of events) checkingBalance = roundToCents(checkingBalance + event.amount);
    days.push({ date, events, checking_balance: checkingBalance });
  }

  const lowestDay = days.reduce((lowest, day) => (day.checking_balance < lowest.checking_balance ? day : lowest), today);
  const floor = settings.minimum_checking_floor;
  const firstDayBelowFloor = days.find((day) => day.checking_balance < floor) || null;

  return {
    today,
    days,
    skipped_card_payments: skippedCardPayments,
    lowest_balance: lowestDay.checking_balance,
    lowest_balance_date: lowestDay.date,
    first_day_below_floor: firstDayBelowFloor ? firstDayBelowFloor.date : null,
    // Move this much from savings to keep the lowest point at the floor.
    savings_transfer_needed: roundToCents(Math.max(0, floor - lowestDay.checking_balance)),
    // The move has to land before checking first slips under the floor.
    savings_transfer_by_date: firstDayBelowFloor ? firstDayBelowFloor.date : null,
  };
}

// The most you could put on your cards over the whole forecast, all cards together, and still stay above the floor.
// Careful by design: it counts the spending as coming out of checking on the tightest day.
function cardRoom(forecast, floor) {
  const tightest = forecast.days.reduce((lowest, day) => (day.checking_balance < lowest.checking_balance ? day : lowest), forecast.days[0]);
  return { amount: roundToCents(Math.max(0, tightest.checking_balance - floor)), tightestDate: tightest.date, days: forecast.days.length };
}

function balanceOn(forecast, dateText) {
  return forecast.days.find((day) => day.date === dateText)?.checking_balance;
}

// Lets the same file run in a browser (plain script) and in the tests.
// How many paydays fall in a month ("YYYY-MM"), by the same rule the forecast uses.
function paydaysInMonth(paycheck, yearMonth) {
  const daysInMonth = new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
  let count = 0;
  for (let day = 1; day <= daysInMonth; day++) if (isPaydayOn(paycheck, `${yearMonth}-${String(day).padStart(2, "0")}`)) count++;
  return count;
}

if (typeof module !== "undefined") module.exports = { comesInMonth, itemComesOn, itemDaysInMonth, knownAmountFor, paydaysInMonth, setUnpaidBillsDueToday, setCardPaymentsAlreadyInBalance, isCardPaymentAlreadyInBalance, setGuessedStatementSplits, setTypedPaychecks, setPaidEarlyDates, buildForecast, cardRoom, balanceOn, dueDateForCharge, isPaydayOn, paychecksPerYear };
