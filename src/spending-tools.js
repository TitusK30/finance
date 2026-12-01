// Spending tools: search and filter, the daily pace line, budgets, merchant rules from one charge, and the recurring-charge detector.
// Pure math. It never touches the page or the network.
if (typeof require !== "undefined" && typeof categoryOf === "undefined") { var { categoryOf, merchantName, plainMerchantText, previousYearMonth, categoryDisplayName, monthlyBreakdown, chargeNoteOf } = require("./spending.js"); }

const SPENDING_PERIODS = [["shown", "Month shown"], ["this", "This month"], ["last", "Last month"], ["all", "All history"], ["range", "Pick dates"]];

function centsOf(amount) {
  return Math.round(amount * 100) / 100;
}

function emptySpendingFilter() {
  return { cards: [], categories: [], minAmount: null, maxAmount: null, pendingOnly: false, period: "shown", fromDate: "", toDate: "", search: "" };
}

function spendingFilterIsOn(filter) {
  return Boolean(String(filter.search || "").trim()) || filter.cards.length > 0 || filter.categories.length > 0 || filter.minAmount != null || filter.maxAmount != null || filter.pendingOnly || filter.period !== "shown";
}

// Charges that pass every part of the filter. Every word typed in search must appear in the charge's text or category name.
// A search that starts with # looks for that tag in every month. "Pick dates" keeps charges from fromDate to toDate.
function filterCharges(charges, filter, shownMonth, todayDate) {
  const searchText = String(filter.search || "").trim();
  const tagWanted = searchText.startsWith("#") ? searchText.slice(1).toLowerCase().trim() : "";
  const words = tagWanted ? [] : plainMerchantText({ name: searchText }).split(" ").filter(Boolean);
  const thisMonth = todayDate.slice(0, 7);
  const monthWanted = tagWanted ? null : { shown: shownMonth, this: thisMonth, last: previousYearMonth(thisMonth), all: null, range: null }[filter.period];
  return charges.filter((charge) => {
    if (monthWanted && !charge.date.startsWith(monthWanted)) return false;
    if (!tagWanted && filter.period === "range" && ((filter.fromDate && charge.date < filter.fromDate) || (filter.toDate && charge.date > filter.toDate))) return false;
    if (tagWanted && !chargeNoteOf(charge).tags.some((tag) => tag.startsWith(tagWanted))) return false;
    if (filter.cards.length && !filter.cards.includes(charge.account_id)) return false;
    const category = categoryOf(charge);
    if (filter.categories.length && !filter.categories.includes(category)) return false;
    if (filter.pendingOnly && !charge.pending) return false;
    if (filter.minAmount != null && charge.amount < filter.minAmount) return false;
    if (filter.maxAmount != null && charge.amount > filter.maxAmount) return false;
    const { note, tags } = chargeNoteOf(charge);
    const haystack = plainMerchantText(charge) + " " + categoryDisplayName(category).toLowerCase() + " " + plainMerchantText({ name: note + " " + tags.join(" ") });
    return words.every((word) => haystack.includes(word));
  });
}

function chargeTotals(charges) {
  const spent = charges.filter((charge) => charge.amount > 0);
  const total = centsOf(charges.reduce((sum, charge) => sum + charge.amount, 0));
  return { count: charges.length, total, average: spent.length ? centsOf(spent.reduce((sum, charge) => sum + charge.amount, 0) / spent.length) : 0, biggest: spent.length ? Math.max(...spent.map((charge) => charge.amount)) : 0 };
}

// ---- Daily pace: running total by day for the month shown and for the month before it.
function daysInYearMonth(yearMonth) {
  return new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
}

function runningTotalByDay(charges, yearMonth, lastDay) {
  const perDay = new Array(lastDay + 1).fill(0);
  for (const charge of charges) if (charge.date.startsWith(yearMonth) && Number(charge.date.slice(8, 10)) <= lastDay) perDay[Number(charge.date.slice(8, 10))] += charge.amount;
  const running = [];
  let sum = 0;
  for (let day = 1; day <= lastDay; day++) { sum += perDay[day]; running.push(centsOf(sum)); }
  return running;
}

function dailyPace(charges, yearMonth, todayDate) {
  const previousMonth = previousYearMonth(yearMonth);
  const isCurrent = todayDate.startsWith(yearMonth);
  const lastDayShown = isCurrent ? Number(todayDate.slice(8, 10)) : daysInYearMonth(yearMonth);
  const thisMonth = runningTotalByDay(charges, yearMonth, lastDayShown);
  const lastMonth = runningTotalByDay(charges, previousMonth, daysInYearMonth(previousMonth));
  // A finished month is compared with all of the month before; a month still going, with the same day of the month before.
  const lastAtSameDay = (isCurrent ? lastMonth[Math.min(lastDayShown, lastMonth.length) - 1] : lastMonth[lastMonth.length - 1]) || 0;
  const thisToDate = thisMonth[thisMonth.length - 1] || 0;
  return { thisMonth, lastMonth, lastDayShown, daysInMonth: Math.max(daysInYearMonth(yearMonth), lastMonth.length), thisToDate, lastAtSameDay, difference: centsOf(thisToDate - lastAtSameDay), hasLastMonth: lastMonth.some((amount) => amount !== 0) };
}

// ---- Spending questions on the Spending tab (pure math for the answer sheets).
// Pie slices: every spending category, plus bills and subscriptions, plus money sent by transfer (net), biggest first.
function spendingPieSlices(categories, billsTotal, transfersNetOut) {
  const slices = categories.map((entry) => ({ key: entry.category, name: entry.name, amount: entry.total }));
  if (billsTotal > 0) slices.push({ key: "BILLS", name: "Bills and subscriptions", amount: centsOf(billsTotal) });
  if (transfersNetOut > 0) slices.push({ key: "TRANSFERS", name: "Transfers out", amount: centsOf(transfersNetOut) });
  const total = centsOf(slices.reduce((sum, slice) => sum + slice.amount, 0));
  return { total, slices: slices.sort((first, second) => second.amount - first.amount).map((slice) => ({ ...slice, share: total > 0 ? (slice.amount / total) * 100 : 0 })) };
}

// What each day of the week cost this month (Sunday first), and which day cost the most.
function weekdayTotals(charges, yearMonth) {
  const totals = [0, 0, 0, 0, 0, 0, 0];
  for (const charge of charges) if (charge.date.startsWith(yearMonth)) totals[new Date(charge.date + "T00:00:00Z").getUTCDay()] += charge.amount;
  const rounded = totals.map(centsOf);
  return { totals: rounded, biggestDay: rounded.indexOf(Math.max(...rounded)) };
}

// The biggest single charges of the month, biggest first.
function biggestCharges(charges, yearMonth, howMany = 5) {
  return charges.filter((charge) => charge.date.startsWith(yearMonth) && charge.amount > 0).sort((first, second) => second.amount - first.amount).slice(0, howMany);
}

// Average per day so far, and where the month lands at that rate (a finished month just shows its own numbers).
function monthEndOutlook(monthTotal, yearMonth, todayDate) {
  const daysInMonth = daysInYearMonth(yearMonth);
  const daysSoFar = todayDate.startsWith(yearMonth) ? Number(todayDate.slice(8, 10)) : daysInMonth;
  const perDay = centsOf(monthTotal / Math.max(1, daysSoFar));
  const isFinished = !todayDate.startsWith(yearMonth);
  return { perDay, daysSoFar, daysInMonth, projectedTotal: isFinished ? centsOf(monthTotal) : centsOf(perDay * daysInMonth) };
}

// Earned against spent for a month: so far, and (this month) the estimate with paydays still ahead and bills still to pay.
function earnedVersusSpent({ earnedSoFar, payStillAhead = 0, spentSoFar, billsStillToPay = 0 }) {
  const estimatedEarned = centsOf(earnedSoFar + payStillAhead);
  const estimatedSpent = centsOf(spentSoFar + billsStillToPay);
  return { earnedSoFar: centsOf(earnedSoFar), spentSoFar: centsOf(spentSoFar), netSoFar: centsOf(earnedSoFar - spentSoFar),
    estimatedEarned, estimatedSpent, estimatedLeft: centsOf(estimatedEarned - estimatedSpent),
    spentShareOfEarned: earnedSoFar > 0 ? Math.round((spentSoFar / earnedSoFar) * 100) : null };
}

// Spending per card or account in a month, biggest first (refunds lower their own card's total).
function spendingByAccount(charges, yearMonth) {
  const totals = {};
  for (const charge of charges) if (charge.date.startsWith(yearMonth)) totals[charge.account_id] = centsOf((totals[charge.account_id] || 0) + charge.amount);
  return Object.entries(totals).filter(([, total]) => total > 0).map(([accountId, total]) => ({ accountId, total })).sort((first, second) => second.total - first.total);
}

// Months the bank history fully covers: it must start by the 3rd of the month (a day or two can pass with no charges).
// The month being looked at is always kept, even while it is still going.
function fullMonthsOfHistory(months, earliestDate, monthShown) {
  if (!earliestDate) return months.filter((yearMonth) => yearMonth === monthShown);
  return months.filter((yearMonth) => yearMonth === monthShown || earliestDate <= yearMonth + "-03");
}

// The first date in the saved bank history.
function earliestTransactionDate(store) {
  return Object.values(store.transactions || {}).reduce((earliest, charge) => (!earliest || charge.date < earliest ? charge.date : earliest), null);
}

// The months before (and including) yearMonth, oldest first, for a trend chart.
function recentYearMonths(yearMonth, howMany) {
  const months = [yearMonth];
  while (months.length < howMany) months.unshift(previousYearMonth(months[0]));
  return months;
}

// ---- Budgets per month: settings.monthly_budgets = { "YYYY-MM": { CATEGORY: monthly limit } }. A month uses its own set,
// else the latest earlier one, else the older single settings.category_budgets. So a plan for next month starts on its 1st,
// and past months keep the budgets they had.
// Usual budgets (settings.usual_budgets = { since: "YYYY-MM", budgets: {...} }): from that month on, a month without its own
// plan uses your usual set instead of the last month's plan, so a one-off month (holidays) does not carry forward.
function budgetSourceForMonth(settings, yearMonth) {
  const monthly = settings.monthly_budgets || {};
  if (monthly[yearMonth]) return "month";
  const usual = settings.usual_budgets;
  if (usual && usual.since && yearMonth >= usual.since) return "usual";
  return "carried";
}

function budgetsForMonth(settings, yearMonth) {
  const monthly = settings.monthly_budgets || {};
  const source = budgetSourceForMonth(settings, yearMonth);
  if (source === "month") return { ...monthly[yearMonth] };
  if (source === "usual") return { ...settings.usual_budgets.budgets };
  const startingMonth = Object.keys(monthly).filter((key) => key <= yearMonth).sort().pop();
  return { ...(startingMonth ? monthly[startingMonth] : settings.category_budgets || {}) };
}

// Saves your usual budgets. The first time, months before fromMonth keep what they had (their sets are saved first).
function setUsualBudgets(settings, budgets, fromMonth) {
  if (!settings.usual_budgets) {
    settings.monthly_budgets = { ...(settings.monthly_budgets || {}) };
    if (!Object.keys(settings.monthly_budgets).length && Object.keys(settings.category_budgets || {}).length) settings.monthly_budgets["0000-00"] = { ...settings.category_budgets };
  }
  settings.usual_budgets = { since: (settings.usual_budgets || {}).since || fromMonth, budgets: { ...budgets } };
}

// Saves a month's budgets; that set is used from that month on, until a later month has its own.
// The first time, the older single set is kept as "0000-00" so earlier months still show what they had.
function setBudgetsForMonth(settings, yearMonth, budgets) {
  settings.monthly_budgets = { ...(settings.monthly_budgets || {}) };
  if (!Object.keys(settings.monthly_budgets).length && Object.keys(settings.category_budgets || {}).length) settings.monthly_budgets["0000-00"] = { ...settings.category_budgets };
  settings.monthly_budgets[yearMonth] = { ...budgets };
}

// Spent = that category's total for the month.
function budgetRows(settings, monthBreakdown) {
  const spentByCategory = Object.fromEntries(monthBreakdown.categories.map((entry) => [entry.category, entry.total]));
  return Object.entries(budgetsForMonth(settings, monthBreakdown.yearMonth)).filter(([, limit]) => limit > 0).map(([category, limit]) => {
    const spent = spentByCategory[category] || 0;
    const percent = Math.round((spent / limit) * 100);
    return { category, name: categoryDisplayName(category), limit, spent, percent, left: centsOf(limit - spent), state: percent > 100 ? "over" : percent >= 85 ? "near" : "ok" };
  }).sort((first, second) => {
    // Your own order (set by dragging) wins; budgets not placed yet go after it, fullest first.
    const order = settings.budget_order || [];
    const firstPlace = order.includes(first.category) ? order.indexOf(first.category) : order.length;
    const secondPlace = order.includes(second.category) ? order.indexOf(second.category) : order.length;
    return firstPlace - secondPlace || second.percent - first.percent;
  });
}

// ---- Budget planner: what each category usually costs, and a split of an "everything else" amount that follows it.
// Average per category over the given months (a month with nothing in a category counts as $0 for it), biggest first.
function categoryMonthlyAverages(charges, months) {
  const totals = {};
  for (const yearMonth of months) for (const entry of monthlyBreakdown(charges, yearMonth).categories) {
    totals[entry.category] = totals[entry.category] || { category: entry.category, name: entry.name, total: 0 };
    totals[entry.category].total += entry.total;
  }
  return Object.values(totals).map((entry) => ({ category: entry.category, name: entry.name, average: centsOf(entry.total / Math.max(1, months.length)) }))
    .filter((entry) => entry.average > 0).sort((first, second) => second.average - first.average);
}

// Split an amount across categories in proportion to what they usually cost, in whole $5 steps, never more than the amount.
// Categories you set yourself (setByYou = { CATEGORY: amount }) keep their amount; only what is left is split over the others.
function suggestBudgets(averages, everythingElseBudget, setByYou = {}) {
  const fixedTotal = averages.reduce((sum, entry) => sum + (setByYou[entry.category] >= 0 ? setByYou[entry.category] : 0), 0);
  const toSplit = Math.max(0, everythingElseBudget - fixedTotal);
  const splitOver = averages.filter((entry) => !(setByYou[entry.category] >= 0));
  const usualTotal = splitOver.reduce((sum, entry) => sum + entry.average, 0);
  const suggestions = averages.map((entry) => setByYou[entry.category] >= 0 ? { ...entry, suggested: setByYou[entry.category], isSetByYou: true }
    : { ...entry, suggested: usualTotal > 0 ? Math.floor((entry.average / usualTotal) * toSplit / 5) * 5 : 0, isSetByYou: false });
  const leftOver = Math.floor((toSplit - suggestions.filter((entry) => !entry.isSetByYou).reduce((sum, entry) => sum + entry.suggested, 0)) / 5) * 5;
  const biggestSplit = suggestions.find((entry) => !entry.isSetByYou);
  if (biggestSplit && usualTotal > 0 && leftOver > 0) biggestSplit.suggested += leftOver; // the round-down change goes to the biggest category
  return suggestions;
}

// Where each budget lands at month end at today's pace (a finished month just uses what was spent).
function budgetProjections(rows, daysSoFar, daysInMonth) {
  return rows.map((row) => {
    const projected = centsOf(daysSoFar < daysInMonth ? (row.spent / Math.max(1, daysSoFar)) * daysInMonth : row.spent);
    return { ...row, projected, overBy: centsOf(Math.max(0, projected - row.limit)), underBy: centsOf(Math.max(0, row.limit - projected)) };
  });
}

// Categories running above what they usually cost. A month still going is scaled up to a full month first.
function categoriesAboveUsual(monthCategories, averages, scaleToFullMonth = 1) {
  const usual = Object.fromEntries(averages.map((entry) => [entry.category, entry.average]));
  return monthCategories.filter((entry) => usual[entry.category] > 0)
    .map((entry) => ({ category: entry.category, name: entry.name, projected: centsOf(entry.total * scaleToFullMonth), usual: usual[entry.category] }))
    .map((entry) => ({ ...entry, above: centsOf(entry.projected - entry.usual) }))
    .filter((entry) => entry.above > 0).sort((first, second) => second.above - first.above);
}

// How many charges, the average one, and the place visited most (by count) for a list of charges.
function visitStats(charges) {
  const paid = charges.filter((charge) => charge.amount > 0);
  const total = centsOf(paid.reduce((sum, charge) => sum + charge.amount, 0));
  const visitsByPlace = {};
  for (const charge of paid) visitsByPlace[merchantName(charge)] = (visitsByPlace[merchantName(charge)] || 0) + 1;
  const [topPlace, topVisits] = Object.entries(visitsByPlace).sort((first, second) => second[1] - first[1])[0] || [null, 0];
  return { count: paid.length, total, average: paid.length ? centsOf(total / paid.length) : 0, topPlace, topVisits };
}

// ---- Merchant rules: the words of a charge's merchant (up to three, no numbers) become a rule for every charge with that text.
function merchantRuleText(charge) {
  const source = charge.merchant_name || charge.name || "";
  const words = plainMerchantText({ name: source }).split(" ").filter((word) => word && !/^\d+$/.test(word));
  const text = words.slice(0, 3).join(" ");
  return text.length >= 3 ? text : "";
}

function chargesWithText(charges, ruleText) {
  return ruleText ? charges.filter((charge) => plainMerchantText(charge).includes(ruleText)) : [];
}

// Saves the rule (replacing an older rule for the same text) and clears hand-picked categories on those charges so the rule applies.
function applyMerchantRule(settings, ruleText, category, matchingCharges) {
  settings.merchant_rules = [...(settings.merchant_rules || []).filter((rule) => rule.text !== ruleText), { text: ruleText, category }];
  settings.transaction_categories = { ...(settings.transaction_categories || {}) };
  for (const charge of matchingCharges) delete settings.transaction_categories[charge.transaction_id];
}

// ---- Recurring detector: a merchant charged once a month, about the same amount and day, in each of the last few months in a row.
function monthCounter(yearMonth) {
  return Number(yearMonth.slice(0, 4)) * 12 + Number(yearMonth.slice(5, 7));
}

function recurringCandidates(charges, todayDate, dismissedKeys = []) {
  const byKey = {};
  for (const charge of charges) {
    if (charge.pending || !(charge.amount > 0)) continue;
    const key = merchantRuleText(charge);
    if (!key || dismissedKeys.includes(key)) continue;
    (byKey[key] = byKey[key] || []).push(charge);
  }
  const candidates = [];
  for (const [key, list] of Object.entries(byKey)) {
    const byMonth = {};
    for (const charge of list) (byMonth[charge.date.slice(0, 7)] = byMonth[charge.date.slice(0, 7)] || []).push(charge);
    const months = Object.keys(byMonth).sort().reverse();
    if (monthCounter(todayDate.slice(0, 7)) - monthCounter(months[0]) > 1) continue; // not charged this month or last month
    const run = [];
    for (const month of months) {
      if (run.length && monthCounter(run[run.length - 1]) - monthCounter(month) !== 1) break;
      if (byMonth[month].length !== 1) break;
      run.push(month);
    }
    if (run.length < 2) continue;
    const runCharges = run.map((month) => byMonth[month][0]);
    const amounts = runCharges.map((charge) => charge.amount);
    const days = runCharges.map((charge) => Number(charge.date.slice(8, 10)));
    if (Math.max(...amounts) - Math.min(...amounts) > Math.max(1, Math.max(...amounts) * 0.05)) continue;
    if (Math.max(...days) - Math.min(...days) > 4) continue;
    const latest = runCharges[0];
    candidates.push({ key, name: merchantName(latest), amount: latest.amount, day: Number(latest.date.slice(8, 10)), accountId: latest.account_id, monthsSeen: run.length });
  }
  return candidates.sort((first, second) => second.amount - first.amount);
}

// Where a detected charge would live in settings: a card subscription (the card's saved key) or a checking bill.
function payerForAccount(settings, account) {
  if (!account) return null;
  if (account.type === "credit") {
    const cardKey = Object.keys(settings.credit_cards || {}).find((key) => (settings.card_masks || {})[key] === account.mask);
    return cardKey ? { kind: "sub", cardKey } : null;
  }
  return account.type === "depository" ? { kind: "bill" } : null;
}

function addRecurringToSettings(settings, candidate, payer) {
  const words = plainMerchantText({ name: candidate.name }).split(" ").filter((word) => word.length >= 3);
  const item = { name: candidate.name, amount: candidate.amount, day_of_month: candidate.day, ...(words.length ? { charge_text_contains: words } : {}) };
  if (payer.kind === "sub") settings.subscriptions_charged_to_cards = [...(settings.subscriptions_charged_to_cards || []), { ...item, card: payer.cardKey }];
  else settings.monthly_bills_paid_from_checking = [...(settings.monthly_bills_paid_from_checking || []), item];
}

// Month in review: the budget that went best and worst (by share used) and the categories that moved most against the
// month before. rows = budgetRows for the month; comparison = monthComparison for the month.
function monthReviewFacts(rows, comparison) {
  const byUse = [...rows].sort((first, second) => first.percent - second.percent);
  const ups = comparison.hasPrevious ? comparison.categories.filter((entry) => entry.difference > 0).sort((first, second) => second.difference - first.difference) : [];
  const downs = comparison.hasPrevious ? comparison.categories.filter((entry) => entry.difference < 0).sort((first, second) => first.difference - second.difference) : [];
  return { bestBudget: byUse[0] || null, worstBudget: byUse.length > 1 ? byUse[byUse.length - 1] : null, biggestUp: ups[0] || null, biggestDown: downs[0] || null };
}

// ---- Earnings tab: from [{ yearMonth, total }] (full months), the average month, the best and smallest month,
// and the total for one year ("YYYY").
function earningsStats(months, year) {
  const counted = months.filter((entry) => entry.total > 0);
  if (!counted.length) return { average: 0, best: null, smallest: null, yearTotal: 0 };
  const byTotal = [...counted].sort((first, second) => second.total - first.total);
  return {
    average: centsOf(counted.reduce((sum, entry) => sum + entry.total, 0) / counted.length),
    best: byTotal[0], smallest: byTotal[byTotal.length - 1],
    yearTotal: centsOf(counted.filter((entry) => entry.yearMonth.startsWith(year)).reduce((sum, entry) => sum + entry.total, 0)),
  };
}

// ---- Budget questions: one look at every budget in a month. rows from budgetRows; daysSoFar of daysInMonth (equal for a
// finished month, with isFinished true); unbudgeted = spending in categories with no budget. Returns totals, the safe amount a day for each budget
// still going, and the budgets over (or heading over at today's pace), worst first.
function budgetHealth(rows, daysSoFar, daysInMonth, unbudgeted = 0, isFinished = daysSoFar > daysInMonth) {
  const daysLeft = Math.max(1, daysInMonth - daysSoFar + 1);
  const projected = budgetProjections(rows, daysSoFar, daysInMonth);
  const limitTotal = centsOf(rows.reduce((sum, row) => sum + row.limit, 0));
  const spentTotal = centsOf(rows.reduce((sum, row) => sum + row.spent, 0));
  return {
    limitTotal, spentTotal, leftTotal: centsOf(limitTotal - spentTotal), daysLeft: isFinished ? 0 : daysLeft,
    perDay: isFinished ? 0 : centsOf(Math.max(0, limitTotal - spentTotal) / daysLeft),
    perDayByBudget: projected.filter((row) => row.left > 0).map((row) => ({ category: row.category, name: row.name, perDay: centsOf(row.left / daysLeft), left: row.left }))
      .sort((first, second) => second.perDay - first.perDay),
    overOrHeading: projected.map((row) => ({ ...row, overNow: centsOf(Math.max(0, row.spent - row.limit)) }))
      .filter((row) => row.overNow > 0 || row.overBy > 0).sort((first, second) => (second.overNow || second.overBy) - (first.overNow || first.overBy)),
    unbudgeted: centsOf(unbudgeted),
    unbudgetedShare: spentTotal + unbudgeted > 0 ? Math.round((unbudgeted / (spentTotal + unbudgeted)) * 100) : 0,
  };
}

// ---- Paychecks and overtime (Earnings tab). Income deposits include interest, refunds and the like, so first keep only
// the paychecks from your employer: deposits with your payroll words when you set them; otherwise deposits from the same
// source (bank text without numbers) as the ones near your regular pay, at least half of it. deposits = [{ date, amount
// (positive), text }]. Newest first.
function payrollTextKey(text) {
  return String(text || "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
}

function payrollPaychecks(deposits, regularPay, payrollWords = []) {
  const words = payrollWords.map((word) => String(word).toLowerCase()).filter(Boolean);
  if (words.length) return deposits.filter((deposit) => words.some((word) => String(deposit.text).toLowerCase().includes(word)));
  if (!(regularPay > 0)) return [];
  const payrollSources = new Set(deposits.filter((deposit) => Math.abs(deposit.amount - regularPay) <= regularPay * 0.03).map((deposit) => payrollTextKey(deposit.text)));
  return deposits.filter((deposit) => deposit.amount >= regularPay * 0.5 && (payrollSources.size ? payrollSources.has(payrollTextKey(deposit.text)) : deposit.amount >= regularPay * 0.9));
}

// Overtime from each paycheck: anything over your regular (no overtime) take-home is overtime pay, and that divided by
// what one overtime hour brings home is the hours. A paycheck $3 or less from regular counts as regular. fullMonths =
// the months your bank history fully covers (averages use only those); other months still list their paychecks.
function overtimeFromPaychecks(paychecks, regularPay, overtimeHourPay, fullMonths = []) {
  const checks = paychecks.map((paycheck) => {
    const extra = centsOf(paycheck.amount - regularPay);
    const isOvertime = extra > 3;
    return { ...paycheck, extra, isOvertime, isShort: extra < -3, hours: isOvertime && overtimeHourPay > 0 ? Math.round((extra / overtimeHourPay) * 10) / 10 : 0 };
  }).sort((first, second) => second.date.localeCompare(first.date));
  const byMonth = {};
  for (const check of checks) {
    const month = byMonth[check.date.slice(0, 7)] = byMonth[check.date.slice(0, 7)] || { yearMonth: check.date.slice(0, 7), paychecks: 0, overtimeChecks: 0, hours: 0, extra: 0, isFull: fullMonths.includes(check.date.slice(0, 7)) };
    month.paychecks += 1;
    if (check.isOvertime) { month.overtimeChecks += 1; month.hours = Math.round((month.hours + check.hours) * 10) / 10; month.extra = centsOf(month.extra + check.extra); }
  }
  const months = Object.values(byMonth).sort((first, second) => second.yearMonth.localeCompare(first.yearMonth));
  const counted = months.filter((month) => month.isFull);
  const countedChecks = checks.filter((check) => fullMonths.includes(check.date.slice(0, 7)));
  const overtimeChecks = countedChecks.filter((check) => check.isOvertime);
  const totalHours = overtimeChecks.reduce((sum, check) => sum + check.hours, 0);
  const oneDecimal = (number) => Math.round(number * 10) / 10;
  return {
    checks, months,
    summary: {
      paychecks: countedChecks.length, overtimeChecks: overtimeChecks.length,
      overtimeShare: countedChecks.length ? Math.round((overtimeChecks.length / countedChecks.length) * 100) : 0,
      hoursPerPaycheck: countedChecks.length ? oneDecimal(totalHours / countedChecks.length) : 0,
      hoursPerOvertimeCheck: overtimeChecks.length ? oneDecimal(totalHours / overtimeChecks.length) : 0,
      hoursPerMonth: counted.length ? oneDecimal(totalHours / counted.length) : 0,
      extraPerMonth: counted.length ? centsOf(overtimeChecks.reduce((sum, check) => sum + check.extra, 0) / counted.length) : 0,
      mostHours: overtimeChecks.reduce((most, check) => (!most || check.hours > most.hours ? check : most), null),
      months: counted.length,
    },
  };
}

if (typeof module !== "undefined") module.exports = { payrollTextKey, payrollPaychecks, overtimeFromPaychecks, earningsStats, budgetHealth, monthReviewFacts, budgetSourceForMonth, setUsualBudgets, budgetsForMonth, setBudgetsForMonth, categoryMonthlyAverages, suggestBudgets, budgetProjections, categoriesAboveUsual, visitStats, fullMonthsOfHistory, earliestTransactionDate, earnedVersusSpent, spendingByAccount, recentYearMonths, spendingPieSlices, weekdayTotals, biggestCharges, monthEndOutlook, SPENDING_PERIODS, emptySpendingFilter, spendingFilterIsOn, filterCharges, chargeTotals, dailyPace, budgetRows, merchantRuleText, chargesWithText, applyMerchantRule, recurringCandidates, payerForAccount, addRecurringToSettings };
