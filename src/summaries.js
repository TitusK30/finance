// Plain math for the Subscriptions, Rewards and HSA pages. No screen code in here.

// In the browser forecast.js is already loaded; in the tests it is pulled in here.
if (typeof require !== "undefined" && typeof isPaydayOn === "undefined") { var { isPaydayOn, itemComesOn, itemDaysInMonth } = require("./forecast.js"); }

function roundMoney(amount) {
  return Math.round(amount * 100) / 100;
}

// The toll tag refills about 3 times a month, so its monthly cost is amount x refills.
function monthlyAmountOfSubscription(subscription) {
  if (subscription.every_days) return roundMoney((subscription.amount * 365.25) / 12 / subscription.every_days); // weekly: a bit more than 4 a month
  const chargesPerMonth = subscription.assumed_days_of_month ? subscription.assumed_days_of_month.length : 1;
  return roundMoney(subscription.amount * chargesPerMonth);
}

// Everything on this list shows on the Expenses tab. Anything else shows on Subs.
const EXPENSE_ITEM_NAMES = ["Auto/Renters insurance", "Toll tag (auto refill)", "Car payment", "Electricity", "Rent (first half)", "Rent (second half)"];

// Card subscriptions and checking bills in one list, filtered to one tab. With a month ("YYYY-MM"), an amount you
// typed for that month (known_amounts) replaces the usual one and the item gets knownAmount.
function monthlyItemsForTab(settings, tabName, yearMonth, includeNotStarted = false) {
  // The amount the bank really charged that month wins, then one you typed for it, else the usual amount.
  const knownIn = (item) => {
    if (!yearMonth || item.assumed_days_of_month || item.every_days) return null;
    const actual = typeof actualAmountFor === "function" ? actualAmountFor(item.name, yearMonth) : null;
    if (actual > 0) return actual;
    return (item.known_amounts || {})[yearMonth] > 0 ? item.known_amounts[yearMonth] : null;
  };
  // A weekly item: its days this month, and what they add up to (an average month when no month is asked for).
  const daysOf = (item) => itemDaysInMonth(item, yearMonth || new Date().toISOString().slice(0, 7));
  const monthAmountOf = (item) => (item.every_days && yearMonth ? roundMoney(item.amount * daysOf(item).length) : monthlyAmountOfSubscription(item));
  const itemsOnCards = settings.subscriptions_charged_to_cards.map((subscription, index) => ({
    source: "sub", index, isExpense: Boolean(subscription.is_expense), expenseSetting: subscription.is_expense,
    name: subscription.name,
    paidFrom: subscription.card,
    monthlyAmount: knownIn(subscription) ?? monthAmountOf(subscription),
    amountEach: subscription.amount, usualAmount: monthlyAmountOfSubscription(subscription), knownAmount: knownIn(subscription), knownAmounts: subscription.known_amounts || {},
    dayOfMonth: subscription.day_of_month || null,
    refillsPerMonth: subscription.assumed_days_of_month ? subscription.assumed_days_of_month.length : null,
    firstAssumedDay: subscription.assumed_days_of_month ? subscription.assumed_days_of_month[0] : null,
    daysOfMonth: daysOf(subscription), everyDays: subscription.every_days || null,
    isEstimate: Boolean(subscription.assumed_days_of_month),
    lastMonth: subscription.last_month || null, firstMonth: subscription.first_month || null, onlyMonths: subscription.only_months || null,
  }));
  const itemsFromChecking = settings.monthly_bills_paid_from_checking.map((bill, index) => ({
    source: "bill", index, isExpense: Boolean(bill.is_expense), expenseSetting: bill.is_expense,
    name: bill.name,
    paidFrom: "checking",
    monthlyAmount: knownIn(bill) ?? (bill.every_days ? monthAmountOf(bill) : bill.amount),
    amountEach: bill.amount, usualAmount: bill.every_days ? monthlyAmountOfSubscription(bill) : bill.amount, knownAmount: knownIn(bill), knownAmounts: bill.known_amounts || {},
    dayOfMonth: bill.day_of_month,
    daysOfMonth: daysOf(bill), everyDays: bill.every_days || null,
    refillsPerMonth: null,
    isEstimate: Boolean(bill.is_estimate) && !knownIn(bill),
    lastMonth: bill.last_month || null, firstMonth: bill.first_month || null, onlyMonths: bill.only_months || null,
  }));
  // Sorted by day of the month. The toll tag has no fixed day, so it sits at its first assumed refill day.
  const dayToSortBy = (item) => item.dayOfMonth || item.firstAssumedDay;
  // An item you stopped from some month on is gone from that month forward (this month when no month is asked for).
  const monthAsked = yearMonth || new Date().toISOString().slice(0, 7);
  return [...itemsOnCards, ...itemsFromChecking]
    .filter((item) => !item.lastMonth || monthAsked <= item.lastMonth)
    .map((item) => ({ ...item, notStarted: Boolean((item.firstMonth && monthAsked < item.firstMonth) || (item.onlyMonths && !item.onlyMonths.includes(Number(monthAsked.slice(5, 7))))) }))
    .filter((item) => includeNotStarted || !item.notStarted) // the Bills tab keeps not-started items visible (so you can hold them); every total skips them
    // An item you moved by hand (is_expense true or false) goes where you put it; otherwise the usual names and flag decide.
    .filter((item) => (item.expenseSetting === false ? false : EXPENSE_ITEM_NAMES.includes(item.name) || item.isExpense) === (tabName === "expenses"))
    .sort((first, second) => dayToSortBy(first) - dayToSortBy(second) || first.name.localeCompare(second.name));
}

// Days from today until the next time a day-of-month comes around (0 = today). A day past the month's end counts as its last day.
function daysUntilNextDayOfMonth(dayOfMonth, todayDateText) {
  const [year, month, day] = todayDateText.split("-").map(Number);
  const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const thisMonthDay = Math.min(dayOfMonth, lastDayOf(year, month));
  if (thisMonthDay >= day) return thisMonthDay - day;
  const nextMonthStart = new Date(Date.UTC(year, month, 1));
  const nextYear = nextMonthStart.getUTCFullYear();
  const nextMonth = nextMonthStart.getUTCMonth() + 1;
  const nextDate = Date.UTC(nextYear, nextMonth - 1, Math.min(dayOfMonth, lastDayOf(nextYear, nextMonth)));
  return Math.round((nextDate - Date.UTC(year, month - 1, day)) / 86400000);
}

function totalsForItems(items) {
  const totalsByPayer = {};
  let monthlyTotal = 0;
  for (const item of items) {
    if (item.notStarted) continue;
    monthlyTotal = roundMoney(monthlyTotal + item.monthlyAmount);
    totalsByPayer[item.paidFrom] = roundMoney((totalsByPayer[item.paidFrom] || 0) + item.monthlyAmount);
  }
  return { monthlyTotal, totalsByPayer };
}

function benefitRemaining(benefit) {
  return roundMoney(Math.max(0, benefit.total - (benefit.used || 0)));
}

function hsaMonthlyContribution(hsa) {
  return roundMoney(((hsa.weekly_contribution || 0) * 52) / 12);
}

function hsaMonthsUntilBillPaidOff(hsa) {
  if (hsa.medical_bill_remaining == null || !hsa.monthly_bill_payment) return null;
  return Math.ceil(hsa.medical_bill_remaining / hsa.monthly_bill_payment);
}

// Money you listed on the HSA page (hsa.expected_items: [{date, amount, kind: "in" or "out", label}]) dated after today
// and on or before throughDateText. Items dated today or earlier are not counted (they are in the balance already).
function hsaExpectedBetween(hsa, todayDateText, throughDateText) {
  const items = (hsa.expected_items || []).filter((item) => item.date > todayDateText && item.date <= throughDateText);
  const sumOf = (kind) => roundMoney(items.filter((item) => item.kind === kind).reduce((sum, item) => sum + item.amount, 0));
  return { items, inTotal: sumOf("in"), outTotal: sumOf("out") };
}

function hsaDateAfterMonths(dateText, months) {
  const date = new Date(dateText + "T00:00:00Z");
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate())).toISOString().slice(0, 10);
}

// Balance after N months of contributions, minus bill payments until the bill is gone.
// Pass today's date to also count the money you listed that lands within those months.
function hsaMathAfterMonths(hsa, months, todayDateText) {
  const billPaymentsIfNoLimit = months * (hsa.monthly_bill_payment || 0);
  const billPaid = hsa.medical_bill_remaining == null ? billPaymentsIfNoLimit : Math.min(hsa.medical_bill_remaining, billPaymentsIfNoLimit);
  const listed = todayDateText ? hsaExpectedBetween(hsa, todayDateText, hsaDateAfterMonths(todayDateText, months)) : { inTotal: 0, outTotal: 0 };
  const deposits = months * (((hsa.weekly_contribution || 0) * 52) / 12);
  return { deposits: roundMoney(deposits), billPaid: roundMoney(billPaid), listedIn: listed.inTotal, listedOut: listed.outTotal,
    total: roundMoney((hsa.balance || 0) + deposits - billPaid + listed.inTotal - listed.outTotal) };
}

function hsaBalanceAfterMonths(hsa, months, todayDateText) {
  return hsaMathAfterMonths(hsa, months, todayDateText).total;
}

// ---- Credit utilization planner ----

function addDaysToDateText(dateText, numberOfDays) {
  const date = new Date(dateText + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + numberOfDays);
  return date.toISOString().slice(0, 10);
}

// Day 31 in a 30-day month lands on the last day of that month.
function isDayOfMonth(dateText, dayOfMonth) {
  const [year, month, day] = dateText.split("-").map(Number);
  return day === Math.min(dayOfMonth, new Date(Date.UTC(year, month, 0)).getUTCDate());
}

// The first statement close after the as-of date.
function nextStatementCloseDate(card, asOfDateText) {
  for (let offset = 1; offset <= 31; offset++) {
    const date = addDaysToDateText(asOfDateText, offset);
    if (isDayOfMonth(date, card.statement_close_day)) return date;
  }
}

// The subscriptions and annual fees expected on one card after one date through another, each with its date.
function cardChargesBetween(settings, cardKey, afterDateText, throughDateText) {
  const charges = [];
  for (let date = addDaysToDateText(afterDateText, 1); date <= throughDateText; date = addDaysToDateText(date, 1)) {
    for (const subscription of settings.subscriptions_charged_to_cards) {
      if (subscription.card !== cardKey || (subscription.last_month && date.slice(0, 7) > subscription.last_month) || (subscription.first_month && date.slice(0, 7) < subscription.first_month) || (subscription.only_months && !subscription.only_months.includes(Number(date.slice(5, 7))))) continue;
      if (itemComesOn(subscription, date)) charges.push({ date, name: subscription.name, isRefill: Boolean(subscription.assumed_days_of_month), amount: (subscription.known_amounts || {})[date.slice(0, 7)] > 0 ? subscription.known_amounts[date.slice(0, 7)] : subscription.amount });
    }
    for (const fee of settings.annual_card_fees || []) {
      if (fee.card === cardKey && Number(date.slice(5, 7)) === fee.month && isDayOfMonth(date, fee.day)) charges.push({ date, name: "Annual fee", amount: fee.amount });
    }
  }
  return charges;
}

// What one card will most likely report at its next statement close.
// Bills tab order: "date" (1st to end of month, the default), "date-end" (end of month to 1st), "az" (A to Z),
// "high" (biggest monthly amount first) or "low" (smallest first). Ties keep the date order.
function sortBillItems(items, sortKey) {
  const dayOf = (item) => item.dayOfMonth || item.firstAssumedDay || 0;
  const byDate = [...items].sort((first, second) => dayOf(first) - dayOf(second));
  if (sortKey === "date-end") return byDate.sort((first, second) => dayOf(second) - dayOf(first));
  if (sortKey === "az") return byDate.sort((first, second) => first.name.localeCompare(second.name, "en", { sensitivity: "base" }));
  if (sortKey === "high") return byDate.sort((first, second) => second.monthlyAmount - first.monthlyAmount);
  if (sortKey === "low") return byDate.sort((first, second) => first.monthlyAmount - second.monthlyAmount);
  return byDate;
}

// A card's own utilization goal (a percent or a dollar amount, set on the Cards page or in Set up), else the main goal.
// Returns { percent, kind: "percent" | "dollars", value, isOwn }; a dollar goal becomes the matching percent of the limit.
function cardTargetFor(settings, cardKey) {
  const utilization = settings.credit_utilization || {};
  const mainPercent = utilization.target_percent ?? 9;
  const ownTarget = (utilization.per_card || {})[cardKey];
  const creditLimit = (settings.credit_cards[cardKey] || {}).credit_limit || 0;
  if (ownTarget && ownTarget.kind === "dollars" && ownTarget.value > 0 && creditLimit > 0) return { percent: (ownTarget.value / creditLimit) * 100, kind: "dollars", value: ownTarget.value, isOwn: true };
  if (ownTarget && ownTarget.kind === "percent" && ownTarget.value > 0) return { percent: ownTarget.value, kind: "percent", value: ownTarget.value, isOwn: true };
  return { percent: mainPercent, kind: "percent", value: mainPercent, isOwn: false };
}

// "$500" means dollars, "9" or "9%" means percent; empty means "use the main goal" (null). Anything else is an error.
function cardTargetFromText(text) {
  const cleaned = String(text || "").trim();
  if (!cleaned) return null;
  const number = parseFloat(cleaned.replace(/[$,%\s]/g, ""));
  if (!(number > 0)) return { error: "Type a goal more than 0, like 9% or $500." };
  if (cleaned.startsWith("$")) return { kind: "dollars", value: Math.round(number * 100) / 100 };
  if (number > 100) return { error: "A percent goal can be at most 100%." };
  return { kind: "percent", value: number };
}

function cardUtilizationPlan(settings, cardKey, targetPercent) {
  const card = settings.credit_cards[cardKey];
  const asOfDate = settings.starting_balances.as_of_date;
  const closeDate = nextStatementCloseDate(card, asOfDate);
  const openStatement = (card.balances_by_statement || []).find((statement) => statement.still_accumulating);
  const openBalanceNow = openStatement ? openStatement.amount : 0;
  // Refill items like a toll tag are not counted: their charges come and go on their own.
  const comingCharges = cardChargesBetween(settings, cardKey, asOfDate, closeDate).filter((charge) => !charge.isRefill);
  const comingTotal = comingCharges.reduce((total, charge) => roundMoney(total + charge.amount), 0);
  const projectedStatement = roundMoney(openBalanceNow + comingTotal);
  const targetAmount = roundMoney((card.credit_limit * targetPercent) / 100);
  return {
    closeDate,
    daysUntilClose: Math.round((new Date(closeDate) - new Date(asOfDate)) / 86400000),
    openBalanceIsGuess: !openStatement,
    openBalanceNow,
    comingCharges,
    comingTotal,
    projectedStatement,
    limitIsMissing: !(card.credit_limit > 0),
    projectedPercent: card.credit_limit > 0 ? roundMoney((projectedStatement / card.credit_limit) * 100) : 0,
    targetAmount,
    spendRoom: roundMoney(Math.max(0, targetAmount - projectedStatement)),
    payDownNeeded: roundMoney(Math.max(0, projectedStatement - targetAmount)),
  };
}

// Everything you have minus what you owe on cards. Unset balances count as zero.
// Things you own or owe that no bank sends (a house, a car's value, crypto, money owed to family): settings.manual_assets.
function manualAssetsTotals(manualAssets) {
  const valid = (manualAssets || []).filter((item) => item && Number.isFinite(item.value) && item.value >= 0);
  const owned = roundMoney(valid.filter((item) => item.kind !== "debt").reduce((sum, item) => sum + item.value, 0));
  const owed = roundMoney(valid.filter((item) => item.kind === "debt").reduce((sum, item) => sum + item.value, 0));
  return { owned, owed, net: roundMoney(owned - owed) };
}

function netWorth(settings) {
  const owedOnCards = Object.values(settings.credit_cards).reduce((sum, card) => sum + (card.current_balance || 0), 0);
  return roundMoney(
    settings.starting_balances.checking_balance + settings.starting_balances.savings_balance +
    (settings.retirement.balance || 0) + (settings.hsa.balance || 0) - owedOnCards + manualAssetsTotals(settings.manual_assets).net);
}

// ---- Overtime planner ----

const PAY_WEEKDAY_NUMBERS = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };

// Weekly and every-other-week pay: the pay period ends on payday's weekday (Friday 11:59pm) and overtime is paid a week after.
// Twice a month or monthly: overtime lands on the first payday on or after the wait.
function paydayForWorkDate(settings, workDateText) {
  const frequency = settings.paycheck.frequency || "weekly";
  const waitDays = settings.overtime.paid_days_after_period_ends ?? 7;
  if (frequency === "semimonthly" || frequency === "monthly") {
    let payday = addDaysToDateText(workDateText, waitDays);
    while (!isPaydayOn(settings.paycheck, payday)) payday = addDaysToDateText(payday, 1);
    return payday;
  }
  const periodEndsOnWeekday = PAY_WEEKDAY_NUMBERS[settings.paycheck.pay_weekday];
  let periodEndDate = workDateText;
  while (new Date(periodEndDate + "T00:00:00Z").getUTCDay() !== periodEndsOnWeekday) periodEndDate = addDaysToDateText(periodEndDate, 1);
  let payday = addDaysToDateText(periodEndDate, waitDays);
  while (frequency === "biweekly" && !isPaydayOn(settings.paycheck, payday)) payday = addDaysToDateText(payday, 7);
  return payday;
}

// The lowest checking balance on or after a date.
function lowestBalanceFrom(forecast, fromDateText) {
  return Math.min(...forecast.days.filter((day) => day.date >= fromDateText).map((day) => day.checking_balance));
}

// A copy of the settings where planned overtime is added onto those paychecks.
// plannedOvertime: [{ payday, hours }]
function settingsWithOvertime(settings, plannedOvertime, takeHomePerOvertimeHour) {
  const plannedSettings = structuredClone(settings);
  const overrides = plannedSettings.paycheck.one_time_amount_overrides;
  for (const entry of plannedOvertime) {
    const paycheckBeforeOvertime = overrides[entry.payday] ?? plannedSettings.paycheck.usual_take_home_amount;
    overrides[entry.payday] = roundMoney(paycheckBeforeOvertime + entry.hours * (takeHomePerOvertimeHour || 0));
  }
  return plannedSettings;
}

// ---- Card expiry and annual fees ----

// The next time a month/day comes around, strictly after the as-of date.
function nextYearlyDate(asOfDateText, month, day) {
  for (let offset = 1; offset <= 366; offset++) {
    const date = addDaysToDateText(asOfDateText, offset);
    if (Number(date.slice(5, 7)) === month && isDayOfMonth(date, day)) return date;
  }
}

// A card is good through the last day of its expiry month. expiresMonth looks like "2027-03".
function cardExpiryStatus(expiresMonth, asOfDateText) {
  const [year, month] = expiresMonth.split("-").map(Number);
  const lastGoodDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const daysLeft = Math.round((new Date(lastGoodDate) - new Date(asOfDateText)) / 86400000);
  return { label: `${String(month).padStart(2, "0")}/${String(year).slice(2)}`, lastGoodDate, daysLeft, isExpiringSoon: daysLeft <= 90 };
}

// Card annual fees charged in a month ("YYYY-MM"): [{ card, name, amount, day }].
function annualFeesInMonth(settings, yearMonth) {
  const monthNumber = Number(yearMonth.slice(5, 7));
  return (settings.annual_card_fees || []).filter((fee) => fee.month === monthNumber && fee.amount > 0)
    .map((fee) => ({ card: fee.card, name: `${((settings.credit_cards || {})[fee.card] || {}).display_name || "Card"} annual fee`, amount: fee.amount, day: fee.day || 1 }));
}

// What the Bills tab plans for a month (bills and subscriptions). Refill-style items like a toll tag are left out:
// their charges are counted with everyday spending (the Tolls category) instead.
function plannedBillsForMonth(settings, yearMonth) {
  const everyItem = [...monthlyItemsForTab(settings, "subscriptions", yearMonth), ...monthlyItemsForTab(settings, "expenses", yearMonth)].filter((item) => !item.refillsPerMonth);
  return roundMoney(everyItem.reduce((sum, item) => sum + item.monthlyAmount, 0));
}

function nextAnnualFeeFor(settings, cardKey) {
  const feePosition = (settings.annual_card_fees || []).findIndex((fee) => fee.card === cardKey);
  if (feePosition === -1) return null;
  const fee = settings.annual_card_fees[feePosition];
  const asOfDate = settings.starting_balances.as_of_date;
  const date = nextYearlyDate(asOfDate, fee.month, fee.day);
  return { feePosition, amount: fee.amount, date, daysUntil: Math.round((new Date(date) - new Date(asOfDate)) / 86400000) };
}

function totalAnnualFees(settings) {
  return roundMoney((settings.annual_card_fees || []).reduce((sum, fee) => sum + fee.amount, 0));
}

if (typeof module !== "undefined") {
  module.exports = { annualFeesInMonth, plannedBillsForMonth, sortBillItems, cardTargetFor, cardTargetFromText, cardChargesBetween, daysUntilNextDayOfMonth, monthlyAmountOfSubscription, monthlyItemsForTab, totalsForItems, benefitRemaining, hsaMonthlyContribution, hsaMonthsUntilBillPaidOff, hsaMathAfterMonths, hsaBalanceAfterMonths, hsaExpectedBetween, nextStatementCloseDate, cardUtilizationPlan, netWorth, manualAssetsTotals, paydayForWorkDate, lowestBalanceFrom, settingsWithOvertime, nextYearlyDate, cardExpiryStatus, nextAnnualFeeFor, totalAnnualFees };
}
