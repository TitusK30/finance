// The Earnings tab: Earned this month (with the add-paycheck form), your next paycheck and pay at a glance, earnings history,
// questions about your pay, Overtime, Price in work hours and Time off (your PTO, comp time and holiday hours).
// Blocks can be moved or hidden with Customize Earnings (PAGE_BLOCKS.earnings in menu-and-pages.js).

let earningsMonthShown = null; // a month picked from the history bars; null = this month

function earningsMonthOnScreen() {
  return earningsMonthShown || todayText().slice(0, 7);
}

// Earned per month for the last 12 months the bank history fully covers, plus this month (still going).
function earningsByMonth(settings, store) {
  const thisMonth = todayText().slice(0, 7);
  return fullMonthsOfHistory(recentYearMonths(thisMonth, 12), earliestTransactionDate(store), thisMonth)
    .map((yearMonth) => ({ yearMonth, total: earnedInMonth(store, yearMonth, settings).total }));
}

function showEarningsPage(settings) {
  if (!document.getElementById("page-earnings")) return;
  const store = loadTransactionStore();
  const hasBank = spendingCharges(store).length > 0;
  const yearMonth = earningsMonthOnScreen();
  const earnedBox = document.getElementById("earnings-earned");
  earnedBox.innerHTML = hasBank || (settings.paycheck.expected_paychecks || []).length
    ? `${yearMonth !== todayText().slice(0, 7) ? `<button class="earnings-back" data-earnings-month="">&#8249; Back to this month</button>` : ""}${earnedTileHtml(settings, store, yearMonth)}${yearMonth === todayText().slice(0, 7) ? nextPaycheckLineHtml(settings) : ""}`
    : (hasRelay() ? `<div class="tile small">Earned this month fills in after the next refresh.</div>` : `<div class="tile empty-start"><span class="empty-start-icon">&#128176;</span><b>Earned fills in from your bank</b><span>Link it to see every paycheck land. Your next paydays below come from your pay settings.</span><button class="add-dashed" data-setup-open="relay">+ Connect my bank</button></div>`);
  const nextBody = nextPaycheckHtml(settings);
  document.getElementById("earnings-next").innerHTML = nextBody.startsWith("<button") ? nextBody : earningsFoldHtml("next", "&#128197;", "Pay at a glance", nextBody);
  document.getElementById("earnings-paysplit").innerHTML = earningsFoldHtml("paysplit", "&#129534;", "Where your paycheck goes", paysplitHtml(settings).replace(/<h2 class="budget-section-title">[^<]*<\/h2>/, ""));
  document.getElementById("earnings-raises").innerHTML = raisesHtml(settings);
  const months = hasBank ? earningsByMonth(settings, store) : [];
  document.getElementById("earnings-history").innerHTML = months.length > 1 ? earningsHistoryHtml(months, yearMonth) : "";
  const overtimeBody = hasBank ? overtimeWorkedHtml(settings, paycheckPicture(settings, store)) : "";
  document.getElementById("earnings-overtime-worked").innerHTML = overtimeBody ? earningsFoldHtml("otworked", "&#9201;", "Overtime worked", overtimeBody.replace(/<h2 class="budget-section-title">[^<]*<\/h2>/, "")) : "";
  document.getElementById("earnings-questions").innerHTML = earningsQuestionsHtml(settings, store, months, hasBank);
}

// ---- Paychecks and overtime. Only your employer's paychecks count here (not interest or refunds): see payrollPaychecks.
// Regular pay = paycheck.regular_take_home_amount (your check with no overtime), else your usual take-home.
function regularPayOf(settings) {
  return settings.paycheck.regular_take_home_amount || settings.paycheck.usual_take_home_amount || 0;
}

function paycheckPicture(settings, store) {
  const thisMonth = todayText().slice(0, 7);
  const deposits = payDeposits(store, settings, () => true).map((deposit) => ({ date: deposit.date, amount: -deposit.amount, text: `${deposit.merchant_name || ""} ${deposit.name || ""}`, pending: deposit.pending }));
  const usualPay = regularPayOf(settings);
  const paychecks = payrollPaychecks(deposits, usualPay, settings.paycheck.deposit_text_contains || []);
  // Without a regular pay you typed, use the paycheck amount seen most often near your usual pay (to the cent).
  const timesSeen = {};
  for (const paycheck of paychecks) if (Math.abs(paycheck.amount - usualPay) <= usualPay * 0.03) timesSeen[paycheck.amount] = (timesSeen[paycheck.amount] || 0) + 1;
  const mostSeen = Object.keys(timesSeen).map(Number).sort((first, second) => timesSeen[second] - timesSeen[first] || first - second)[0];
  const regularPay = settings.paycheck.regular_take_home_amount || mostSeen || usualPay;
  const monthsSeen = [...new Set(paychecks.map((paycheck) => paycheck.date.slice(0, 7)))];
  const fullMonths = fullMonthsOfHistory(monthsSeen, earliestTransactionDate(store), null).filter((yearMonth) => yearMonth !== thisMonth);
  return { regularPay, paychecks, overtime: overtimeFromPaychecks(paychecks, regularPay, overtimeTakeHomeHour(settings), fullMonths) };
}

// The work week a paycheck pays for: the pay period ends paid_days_after_period_ends before payday (weekly or every two weeks).
function workWeekText(settings, paydayText) {
  const frequency = settings.paycheck.frequency || "weekly";
  if (frequency !== "weekly" && frequency !== "biweekly") return `paid ${shortMonthDay(paydayText)}`;
  const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const periodEnd = shift(paydayText, -((settings.overtime || {}).paid_days_after_period_ends ?? 7));
  const periodStart = shift(periodEnd, frequency === "weekly" ? -6 : -13);
  const endText = periodStart.slice(5, 7) === periodEnd.slice(5, 7) ? String(Number(periodEnd.slice(8, 10))) : shortMonthDay(periodEnd);
  return `${shortMonthDay(periodStart)}\u2013${endText}`;
}

function overtimeWorkedHtml(settings, picture) {
  const { regularPay, overtime } = picture;
  const overtimeHourPay = overtimeTakeHomeHour(settings);
  if (!picture.paychecks.length || !regularPay) return "";
  const summary = overtime.summary;
  const period = settings.paycheck.frequency === "weekly" ? "week" : "paycheck";
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const biggest = Math.max(1, ...overtime.months.map((month) => month.hours));
  const bars = [...overtime.months].reverse().slice(-12).map((month) => `<div class="weekday-bar ot-bar${month.isFull ? "" : " is-now"}"><b>${month.hours ? month.hours.toFixed(1) : "0"}</b><div class="weekday-column"><i style="height:${Math.max(3, Math.round((month.hours / biggest) * 100))}%"></i></div><span>${monthLabel(month.yearMonth).slice(0, 3)}</span></div>`).join("");
  const rows = overtime.checks.map((check) => `<div class="ot-row${check.isOvertime ? " is-ot" : ""}"><div><b>${workWeekText(settings, check.date)}</b><span>paid ${shortMonthDay(check.date)}${check.pending ? " &middot; pending" : ""}</span></div>
    <div class="ot-row-right"><b>${formatMoney(check.amount)}</b>${check.isOvertime ? `<span class="ot-plus">+${formatMoney(check.extra)} &middot; ${check.hours} hrs</span>` : check.isShort ? `<span class="ot-short">${formatMoney(-check.extra)} less</span>` : `<span>regular</span>`}</div></div>`).join("");
  return `<h2 class="budget-section-title">Overtime worked</h2><div class="tile ot-tile" data-item-hold="paycheck:0">
    ${overtimeHourPay ? `<div class="ot-headline"><b>${summary.hoursPerPaycheck}</b><span>hrs of overtime a ${period}, on average</span></div>` : `<div class="ot-headline"><span>Add what one overtime hour brings home (hold here) to turn extra pay into hours.</span></div>`}
    <div class="earnings-stats"><div><span>${period === "week" ? "Weeks" : "Checks"} with OT</span><b>${summary.overtimeChecks}<small>/${summary.paychecks}</small></b><em>${summary.overtimeShare}%</em></div>
      <div><span>Hours a month</span><b>${summary.hoursPerMonth}</b><em>on average</em></div><div><span>Extra a month</span><b>${dollars(summary.extraPerMonth)}</b><em>take-home</em></div></div>
    ${overtimeHourPay && overtime.months.length > 1 ? `<div class="weekday-chart earnings-chart ot-chart" style="grid-template-columns:repeat(${Math.min(12, overtime.months.length)}, 1fr)">${bars}</div>` : ""}
    ${summary.mostHours ? `<div class="small ot-best">Most: ${summary.mostHours.hours} hrs the ${period} of ${workWeekText(settings, summary.mostHours.date)}</div>` : ""}
    <details class="ot-list"><summary><span class="ot-list-icon">&#129534;</span><b>Every paycheck</b><i class="ot-list-count">${overtime.checks.length}</i><span class="ot-list-chevron">&#8250;</span></summary>${rows}</details></div>`;
}

// ---- Next paycheck and pay at a glance. Hold it to change your usual pay.
function nextPaycheckHtml(settings) {
  const paycheck = settings.paycheck;
  const typed = (paycheck.expected_paychecks || []).filter((entry) => entry.date > todayText());
  const scheduled = upcomingPaydays(settings, 4).map((date) => ({ date, amount: (paycheck.one_time_amount_overrides || {})[date] ?? paycheck.usual_take_home_amount }));
  const coming = [...typed.map((entry) => ({ date: entry.date, amount: entry.amount, typed: true })), ...scheduled.filter((entry) => !typed.some((typedEntry) => typedEntry.date === entry.date))]
    .sort((first, second) => first.date.localeCompare(second.date)).slice(0, 4);
  if (!coming.length || !paycheck.usual_take_home_amount) return `<button class="add-dashed" data-setup-open="paycheck">+ Add your pay to see your next paychecks</button>`;
  const next = coming[0];
  // Overtime changes every check, so a future amount is only shown when you typed it or set a one-time amount.
  const amountIsKnown = (entry) => entry.typed || entry.amount !== paycheck.usual_take_home_amount;
  const daysAway = Math.round((new Date(next.date + "T12:00:00") - new Date(todayText() + "T12:00:00")) / 86400000);
  const perYear = paycheck.usual_take_home_amount * paychecksPerYear(paycheck);
  const rates = plannerPayRates(settings);
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const dayName = (dateText) => new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `<div class="tile pay-next" data-item-hold="paycheck:0">
    <div class="pay-next-head"><div><div class="small">Next paycheck</div><div class="pay-next-date">${dayName(next.date)}</div></div>
      <div class="pay-next-count"><b>${daysAway}</b><span>day${daysAway === 1 ? "" : "s"}</span></div></div>
    ${amountIsKnown(next) ? `<div class="pay-next-amount"><span>${moneyHtml(next.amount)}</span>${next.typed ? `<span class="pay-next-tag">you typed it</span>` : `<span class="pay-next-tag">one-time amount</span>`}</div>` : ""}
    <div class="pay-next-strip">${coming.slice(1).map((entry) => `<div><span>${new Date(entry.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })}</span><b>${shortMonthDay(entry.date)}</b>${amountIsKnown(entry) ? `<em>${dollars(entry.amount)}</em>` : ""}</div>`).join("")}</div>
    <div class="pay-glance"><div><span>A check</span><b>${dollars(paycheck.usual_take_home_amount)}</b></div><div><span>A month</span><b>${dollars(perYear / 12)}</b></div>
      <div><span>A year</span><b>${dollars(perYear)}</b></div><div><span>An hour</span><b>${rates.perHour ? "$" + rates.perHour.toFixed(2) : "–"}</b></div></div></div>`;
}

function editUsualPay() {
  const settings = loadSettings();
  openSetupItemSheet({
    title: "Your pay", icon: "&#128176;", accent: "#34d399",
    fields: [
      { id: "takeHome", label: "Usual take-home per paycheck ($)", isMoney: true, value: settings.paycheck.usual_take_home_amount ?? "" },
      { id: "regular", label: "Regular paycheck with no overtime ($, optional; overtime = anything above it)", isMoney: true, placeholder: "same as usual", value: settings.paycheck.regular_take_home_amount ?? "" },
      { id: "payrollWords", label: "Words in your payroll deposit (optional, commas; overtime then counts only those)", placeholder: "for example: employer name", value: (settings.paycheck.deposit_text_contains || []).join(", ") },
      { id: "hours", label: "Regular hours a week (your take-home hour = regular check / these hours)", isMoney: true, placeholder: "40", value: (settings.overtime || {}).regular_hours_per_week ?? "" },
      { id: "multiplier", label: "Overtime pays this many times an hour (1.5 = time and a half)", isMoney: true, placeholder: "1.5", value: (settings.overtime || {}).multiplier ?? "" },
      { id: "hourly", label: "Hourly rate before taxes ($, optional, for retirement)", isMoney: true, value: (settings.overtime || {}).gross_hourly_rate ?? "" },
    ],
    save: (values) => {
      if (!(values.takeHome > 0)) return "Type your usual take-home pay.";
      settings.paycheck.usual_take_home_amount = Math.round(values.takeHome * 100) / 100;
      if (values.regular > 0) settings.paycheck.regular_take_home_amount = Math.round(values.regular * 100) / 100; else delete settings.paycheck.regular_take_home_amount;
      const payrollWords = String(values.payrollWords || "").split(",").map((word) => word.trim()).filter(Boolean);
      if (payrollWords.length) settings.paycheck.deposit_text_contains = payrollWords; else delete settings.paycheck.deposit_text_contains;
      if (values.hours > 100 || values.multiplier > 5) return "Check the hours and the overtime number.";
      settings.overtime = { ...(settings.overtime || {}), gross_hourly_rate: values.hourly > 0 ? values.hourly : null, regular_hours_per_week: values.hours > 0 ? values.hours : 40, multiplier: values.multiplier > 0 ? values.multiplier : 1.5 };
      delete settings.overtime.take_home_per_overtime_hour;
    },
  }, () => {
    saveSettings(settings); showEverything();
    const rates = takeHomeRatesOf(settings);
    showToast(rates.perHour ? `Saved: ${formatMoney(rates.perHour)} an hour take-home, ${formatMoney(rates.perOvertimeHour)} an overtime hour.` : "Pay saved: forecasts and plans use it now.");
  });
}

// ---- Earnings history: a bar per month (tap one to see that month above), the average, best month and this year so far.
function earningsHistoryHtml(months, shownMonth) {
  const thisMonth = todayText().slice(0, 7);
  const stats = earningsStats(months.filter((entry) => entry.yearMonth !== thisMonth), thisMonth.slice(0, 4));
  const thisYear = months.filter((entry) => entry.yearMonth.startsWith(thisMonth.slice(0, 4))).reduce((sum, entry) => sum + entry.total, 0);
  const biggest = Math.max(1, ...months.map((entry) => entry.total));
  const short = (amount) => amount >= 1000 ? "$" + (amount / 1000).toFixed(1) + "k" : "$" + Math.round(amount);
  const bars = months.map((entry) => `<button class="weekday-bar earnings-bar${entry.yearMonth === shownMonth ? " is-top" : ""}${entry.yearMonth === thisMonth ? " is-now" : ""}" data-earnings-month="${entry.yearMonth}"><b>${short(entry.total)}</b><div class="weekday-column"><i style="height:${Math.max(3, Math.round((entry.total / biggest) * 100))}%"></i></div><span>${monthLabel(entry.yearMonth).slice(0, 3)}</span></button>`).join("");
  return `<h2 class="budget-section-title">History</h2><div class="tile earnings-history">
    <div class="earnings-stats"><div><span>Average month</span><b>${short(stats.average)}</b></div><div><span>Best month</span><b>${stats.best ? short(stats.best.total) : "–"}</b><em>${stats.best ? monthLabel(stats.best.yearMonth).slice(0, 3) : ""}</em></div><div><span>${thisMonth.slice(0, 4)} so far</span><b>${short(thisYear)}</b></div></div>
    <div class="weekday-chart earnings-chart" style="grid-template-columns:repeat(${months.length}, 1fr)">${bars}</div></div>`;
}

document.addEventListener("click", (event) => {
  const monthButton = event.target.closest("[data-earnings-month]");
  if (!monthButton) return;
  const picked = monthButton.dataset.earningsMonth;
  earningsMonthShown = !picked || picked === todayText().slice(0, 7) ? null : picked;
  showEarningsPage(loadSettings());
  document.getElementById("earnings-earned").scrollIntoView({ behavior: "smooth", block: "start" });
  showToast(earningsMonthShown ? `Showing what you earned in ${monthLabel(earningsMonthShown).split(" ")[0]}.` : "Back to this month.");
});

// A calm pill: green when the news is good, red when not (no arrow, since more pay is good and more spending is not).
function payPill(isGood, text) {
  return `<span class="trend-pill ${isGood ? "is-down" : "is-up"}">${text}</span>`;
}

// ---- Questions about your pay: tap a bubble for the answer in a bottom sheet.
let earningsAnswers = {};
// Two tools open from the same list: Overtime (add hours, see the pay land) and Price in work hours.
const EARNINGS_TOOLS = [
  ["overtime", "&#9201;", "What if I work overtime?"],
  ["workhours", "&#9203;", "How many work hours does a purchase cost?"],
];

// Overtime opens in a sheet like the answers: the form (from #overtime-home) moves into it and goes back when it closes.
function openOvertimeSheet() {
  const form = document.getElementById("overtime-form");
  const result = document.getElementById("overtime-result");
  const home = document.getElementById("overtime-home");
  const overtimeHour = overtimeTakeHomeHour(loadSettings());
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker answer-sheet";
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:#4ade80">&#9201;</span><span>What if I work overtime?</span></div>
    <div class="small answer-lead">${overtimeHour ? `1 overtime hr \u2248 ${formatMoney(overtimeHour)} take-home. ` : ""}Pick the day and hours to see the pay land in your forecast.</div>
    <div class="answer-body overtime-sheet-body"></div><div class="choice-list filter-actions"><button class="choice-button is-wide" data-answer-close><b>Done</b></button></div></div>`;
  cover.querySelector(".overtime-sheet-body").append(form, result);
  const putBack = () => { if (!home.contains(form)) home.querySelector("#overtime-tool").appendChild(form); if (!home.contains(result)) home.appendChild(result); };
  cover.addEventListener("click", (event) => { if (event.target === cover || event.target.closest("[data-answer-close]")) { putBack(); cover.remove(); } });
  new MutationObserver((changes, watcher) => { if (!cover.isConnected) { putBack(); watcher.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
  document.getElementById("page-earnings").appendChild(cover);
}

document.addEventListener("click", (event) => {
  const toolBubble = event.target.closest("[data-earnings-tool]");
  if (!toolBubble) return;
  if (toolBubble.dataset.earningsTool === "overtime") openOvertimeSheet();
  else openPlannerToolSheet(workHoursTool, loadSettings());
});

// Removed by request (do not bring back): "How much of my pay goes to bills?" and "What is an hour of my time worth?".
const EARNINGS_QUESTIONS = [
  ["year", "&#128176;", "How much have I earned this year?"],
  ["paycheck", "&#129534;", "What does a typical paycheck look like?"],
  ["overtime", "&#9201;", "How much overtime do I work each month?"],
  ["usual", "&#9878;&#65039;", "Is this month's pay normal for me?"],
  ["extra", "&#127881;", "Which months bring an extra paycheck?"],
];

function earningsQuestionsHtml(settings, store, months, hasBank = true) {
  const toolBubbles = EARNINGS_TOOLS.map(([key, icon, text]) => `<button class="question-bubble" data-earnings-tool="${key}"><span class="question-icon">${icon}</span><span>${text}</span></button>`).join("");
  if (!hasBank) return questionsLauncherHtml("page-earnings", "Ask about your pay", toolBubbles, EARNINGS_TOOLS.length);
  const thisMonth = todayText().slice(0, 7);
  const thisYear = thisMonth.slice(0, 4);
  const fullMonths = months.filter((entry) => entry.yearMonth !== thisMonth);
  const stats = earningsStats(fullMonths, thisYear);
  const dollars = (amount) => formatMoney(Math.round(amount * 100) / 100);
  const yearMonths = months.filter((entry) => entry.yearMonth.startsWith(thisYear));
  const yearTotal = yearMonths.reduce((sum, entry) => sum + entry.total, 0);
  const ahead = paydaysAhead(settings, store, thisMonth);
  const thisMonthEstimate = earnedInMonth(store, thisMonth, settings).total + ahead.amount;
  const picture = paycheckPicture(settings, store);
  const deposits = picture.paychecks.map((paycheck) => paycheck.amount);
  const perYear = (settings.paycheck.usual_take_home_amount || 0) * paychecksPerYear(settings.paycheck);
  const monthlyBills = plannedBillsForMonth(settings, thisMonth);
  const usualMonthPay = stats.average || perYear / 12;
  const rates = plannerPayRates(settings);
  const nextMonths = Array.from({ length: 12 }, (unused, offset) => new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7))
    .map((yearMonth) => ({ yearMonth, checks: paydaysInMonth(settings.paycheck, yearMonth) }));
  const usualChecks = Math.min(...nextMonths.map((entry) => entry.checks));
  const extraMonths = nextMonths.filter((entry) => entry.checks > usualChecks);
  const stat = (label, value) => `<div class="insight-stat"><span>${label}</span><b>${value}</b></div>`;
  earningsAnswers = {
    year: yearMonths.length ? `<div class="versus-net positive">${dollars(yearTotal)} <span>earned in ${thisYear} so far</span></div>
      <div class="insight-stats">${stat("Months counted", yearMonths.length)}${stat("Average month", dollars(stats.average || yearTotal / yearMonths.length))}</div>
      <div class="answer-note">${payPill(true, `On pace for about ${dollars((stats.average || yearTotal / yearMonths.length) * 12)} a year`)}</div>
      <div class="small insight-foot">Pay deposits from the months your bank history covers; this month counts what has landed.</div>` : "",
    paycheck: deposits.length ? `<div class="insight-stats">${stat("Regular", dollars(picture.regularPay))}${stat("Average", dollars(deposits.reduce((sum, amount) => sum + amount, 0) / deposits.length))}</div>
      <div class="insight-stats">${stat("Smallest", dollars(Math.min(...deposits)))}${stat("Biggest", dollars(Math.max(...deposits)))}</div>
      <div class="answer-note">${payPill(true, `${picture.overtime.checks.filter((check) => check.isOvertime).length} of ${deposits.length} had overtime`)}</div>
      <div class="small insight-foot">From ${deposits.length} paycheck${deposits.length === 1 ? "" : "s"} from your employer (interest, refunds and other deposits left out). Hold Next paycheck to set your regular pay or payroll words.</div>` : "",
    overtime: deposits.length && overtimeTakeHomeHour(settings) ? (() => {
      const { summary, months: overtimeMonths } = picture.overtime;
      const biggestMonth = Math.max(1, ...overtimeMonths.map((month) => month.hours));
      return `<div class="versus-net positive">${summary.hoursPerMonth} hrs <span>of overtime a month on average</span></div>
        <div class="insight-stats">${stat(settings.paycheck.frequency === "weekly" ? "A week" : "A paycheck", `${summary.hoursPerPaycheck} hrs`)}${stat("On OT weeks", `${summary.hoursPerOvertimeCheck} hrs`)}</div>
        ${overtimeMonths.map((month) => `<div class="versus-row" style="--versus-color:#4ade80"><div class="versus-label"><span>${monthLabel(month.yearMonth)}${month.isFull ? "" : " (so far)"}</span><b>${month.hours} hrs</b></div><div class="versus-track"><i style="width:${Math.max(1.5, (month.hours / biggestMonth) * 100)}%"></i></div><div class="vs-row-foot"><span>${month.overtimeChecks} of ${month.paychecks} paychecks</span><span>+${dollars(month.extra)}</span></div></div>`).join("")}
        <div class="small insight-foot">Overtime = take-home above your regular ${dollars(picture.regularPay)} check, divided by ${dollars(overtimeTakeHomeHour(settings))} an overtime hour (${takeHomeRatesOf(settings).multiplier}x your ${formatMoney(takeHomeRatesOf(settings).perHour)} take-home hour). Averages use full months.</div>`;
    })() : "",
    usual: usualMonthPay > 0 ? `<div class="answer-headline">This month: about <b>${dollars(thisMonthEstimate)}</b> by month end${ahead.known ? ` (${ahead.count} more payday${ahead.count === 1 ? "" : "s"})` : ""}.</div>
      <div class="answer-note">${payPill(thisMonthEstimate >= usualMonthPay, `${dollars(Math.abs(thisMonthEstimate - usualMonthPay))} ${thisMonthEstimate >= usualMonthPay ? "more" : "less"} than your usual ${dollars(usualMonthPay)}`)}</div>
      <div class="small insight-foot">Usual = your average full month${fullMonths.length ? ` over the last ${fullMonths.length}` : ", from your pay settings"}.</div>` : "",
    bills: usualMonthPay > 0 && monthlyBills > 0 ? (() => {
      const billsShare = Math.round((monthlyBills / usualMonthPay) * 100);
      const budgetsTotal = Object.values(budgetsForMonth(settings, thisMonth)).reduce((sum, limit) => sum + limit, 0);
      const budgetShare = Math.round((budgetsTotal / usualMonthPay) * 100);
      return `<div class="answer-headline">Bills and subscriptions take <b>${billsShare}%</b> of a usual month's pay.</div>
        <div class="versus-row" style="--versus-color:#e6b85c"><div class="versus-label"><span>Bills and subscriptions</span><b>${dollars(monthlyBills)}</b></div><div class="versus-track"><i style="width:${Math.min(100, billsShare)}%"></i></div></div>
        ${budgetsTotal ? `<div class="versus-row" style="--versus-color:#8b9cf7"><div class="versus-label"><span>Budgets</span><b>${dollars(budgetsTotal)}</b></div><div class="versus-track"><i style="width:${Math.min(100, budgetShare)}%"></i></div></div>` : ""}
        <div class="answer-note">${payPill(usualMonthPay >= monthlyBills + budgetsTotal, `${dollars(Math.abs(usualMonthPay - monthlyBills - budgetsTotal))} ${usualMonthPay >= monthlyBills + budgetsTotal ? "left" : "short"} after bills${budgetsTotal ? " and budgets" : ""}`)}</div>
        <div class="small insight-foot">Usual month's pay: ${dollars(usualMonthPay)}. Bills from the Bills tab, with any amounts you typed for ${monthLabel(thisMonth).split(" ")[0]}.</div>`;
    })() : "",
    extra: settings.paycheck.usual_take_home_amount ? (extraMonths.length ? `<div class="answer-headline">${extraMonths.length} month${extraMonths.length === 1 ? "" : "s"} in the next year bring${extraMonths.length === 1 ? "s" : ""} ${usualChecks + 1} paychecks instead of ${usualChecks}.</div>
      <div class="extra-months">${extraMonths.map((entry) => `<span><b>${monthLabel(entry.yearMonth).slice(0, 3)}</b>${entry.yearMonth.slice(0, 4)}<em>+${dollars(settings.paycheck.usual_take_home_amount * (entry.checks - usualChecks))}</em></span>`).join("")}</div>
      <div class="small insight-foot">Plan a bigger savings move or a purchase for those months.</div>` : `<div class="answer-headline">Every month in the next year has ${usualChecks} paycheck${usualChecks === 1 ? "" : "s"}.</div>`) : "",
    hour: rates.perHour ? `<div class="versus-net">$${rates.perHour.toFixed(2)} <span>take-home an hour</span></div>
      <div class="insight-stats">${stat("A work day", dollars(rates.perHour * 8))}${stat("A work week", dollars(rates.perHour * 40))}</div>
      ${overtimeTakeHomeHour(settings) ? `<div class="insight-stats">${stat("Overtime hour", dollars(overtimeTakeHomeHour(settings)))}${stat("$100 costs", `${workCost(100, rates).hours} hrs`)}</div>` : ""}
      <div class="small insight-foot">From your usual take-home pay over a 40-hour week.</div>` : "",
  };
  const bubbles = EARNINGS_QUESTIONS.filter(([key]) => earningsAnswers[key]).map(([key, icon, text]) => `<button class="question-bubble" data-earnings-question="${key}"><span class="question-icon">${icon}</span><span>${text}</span></button>`).join("");
  return questionsLauncherHtml("page-earnings", "Ask about your pay", bubbles + toolBubbles, EARNINGS_QUESTIONS.filter(([key]) => earningsAnswers[key]).length + EARNINGS_TOOLS.length);
}

document.addEventListener("click", (event) => {
  const bubble = event.target.closest("[data-earnings-question]");
  if (!bubble) return;
  const [key, icon, question] = EARNINGS_QUESTIONS.find(([questionKey]) => questionKey === bubble.dataset.earningsQuestion);
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker answer-sheet";
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:#34d399">${icon}</span><span>${question}</span></div>
    <div class="answer-body">${earningsAnswers[key]}</div><div class="choice-list filter-actions"><button class="choice-button is-wide" data-answer-close><b>Done</b></button></div></div>`;
  cover.addEventListener("click", (closeEvent) => { if (closeEvent.target === cover || closeEvent.target.closest("[data-answer-close]")) cover.remove(); });
  document.getElementById("page-earnings").appendChild(cover); // inside the page so the answer styles apply
});

// ---- Where your paycheck goes: gross pay split into take-home, withheld (worked out), retirement, HSA, insurance and other.
// Typed once in settings.paycheck_breakdown; take-home is your regular paycheck. Not tax advice: withheld is simply what is left.
const PAYSPLIT_LOOKS = { takehome: ["Take-home", "#34d399"], withheld: ["Withheld", "#94a3b8"], retirement: ["Retirement", "#a78bfa"], hsa: ["HSA", "#38bdf8"], insurance: ["Insurance", "#fbbf24"], other: ["Other", "#f472b6"] };

function paycheckBreakdownOf(settings) {
  const details = settings.paycheck_breakdown || {};
  const checksPerYear = paychecksPerYear(settings.paycheck || {});
  const salary = retirementSalary(settings).amount;
  const gross = details.gross > 0 ? details.gross : salary ? Math.round((salary / checksPerYear) * 100) / 100 : 0;
  const ofGross = (percent) => (gross * (Number(percent) || 0)) / 100;
  const deductions = [
    { key: "pretax", group: "retirement", label: `Pre-tax retirement ${details.pretax_percent || 0}%`, amount: ofGross(details.pretax_percent) },
    { key: "roth", group: "retirement", label: `Roth ${details.roth_percent || 0}%`, amount: ofGross(details.roth_percent) },
    { key: "hsa", group: "hsa", label: "HSA", amount: details.hsa },
    { key: "health", group: "insurance", label: "Health", amount: details.health },
    { key: "dental", group: "insurance", label: "Dental", amount: details.dental },
    { key: "vision", group: "insurance", label: "Vision", amount: details.vision },
    { key: "otherpre", group: "other", label: "Other before tax", amount: details.other_pretax },
    { key: "otherafter", group: "other", label: "Other after tax", amount: details.other_after_tax },
  ];
  const taxes = [["federal", "Federal"], ["state", "State"], ["social_security", "Social Security"], ["medicare", "Medicare"]].map(([key, label]) => ({ key, label, amount: details[key] }));
  const breakdown = paycheckBreakdown({ gross, takeHome: regularPayOf(settings), deductions, taxes });
  const retirement = settings.retirement || {};
  const totalPercent = (Number(details.pretax_percent) || 0) + (Number(details.roth_percent) || 0);
  const match = gross && totalPercent ? retirementYearlyAmounts({ salary: gross * checksPerYear, checksPerYear, mode: "percent", percent: totalPercent, matchRate: retirement.match_rate || 0, matchUpTo: retirement.match_up_to || 0 }).perCheckMatch : 0;
  return { details, gross, grossFrom: details.gross > 0 ? "typed" : salary ? "salary" : "none", checksPerYear, breakdown, match };
}

function paysplitHtml(settings) {
  const picture = paycheckBreakdownOf(settings);
  const { breakdown, details, checksPerYear } = picture;
  const title = `<h2 class="budget-section-title">Where your paycheck goes</h2>`;
  if (!breakdown) return `${title}<div class="tile paysplit-empty" data-item-hold="paysplit:0"><span>${regularPayOf(settings) ? "Add your pay before taxes to see where every dollar goes." : "Add your take-home pay first, then see where every dollar goes."}</span>
    ${regularPayOf(settings) ? `<button class="add-dashed" data-paysplit-edit="pay">+ Add my paycheck details</button>` : `<button class="add-dashed" data-setup-open="paycheck">+ Add my pay</button>`}</div>`;
  const dollars = (amount) => formatMoney(amount);
  const yearly = (amount) => "$" + Math.round(amount * checksPerYear).toLocaleString("en-US");
  const bar = breakdown.groups.map((group) => `<i style="flex:${group.amount};background:${PAYSPLIT_LOOKS[group.key][1]}"></i>`).join("");
  const line = (label, amount) => `<div class="paysplit-line"><span>${escapeHtml(label)}</span><b>${dollars(amount)}</b><em>${yearly(amount)} a yr</em></div>`;
  const moreFor = (group) => {
    if (group.key === "takehome") return `<div class="small">Your regular paycheck from the bank (no overtime). ${yearly(group.amount)} a year.</div>`;
    if (group.key === "withheld") return (group.items.length ? group.items.map((item) => line(item.label, item.amount)).join("") : `<div class="small">Taxes and anything else your employer keeps: gross minus everything else. ${yearly(group.amount)} a year.</div>`)
      + `<button class="paysplit-link" data-paysplit-edit="taxes">${group.items.length ? "Change the split" : "Split it (federal, state, ...)"}</button>`;
    let html = group.items.map((item) => line(item.label, item.amount)).join("");
    if (group.key === "retirement") {
      if (picture.match > 0) html += `<div class="paysplit-line is-match"><span>+ Work adds</span><b>${dollars(picture.match)}</b><em>${yearly(picture.match)} a yr</em></div>`;
      const accounts = details.accounts || [], funds = details.funds || [];
      if (accounts.length) html += `<div class="paysplit-mix"><span class="small">Accounts</span>${accounts.map((entry) => `<span class="paysplit-chip">${escapeHtml(entry.name)} ${entry.percent}%</span>`).join("")}</div>`;
      if (funds.length) html += `<div class="paysplit-mix"><span class="small">Funds</span>${funds.map((entry) => `<span class="paysplit-chip">${escapeHtml(entry.name)} ${entry.percent}%</span>`).join("")}</div>`;
      html += `<button class="paysplit-link" data-paysplit-edit="retire">${accounts.length || funds.length ? "Change accounts and funds" : "Add accounts and funds"}</button>`;
    }
    return html;
  };
  const rows = breakdown.groups.map((group) => `<details class="paysplit-row"><summary><i style="background:${PAYSPLIT_LOOKS[group.key][1]}"></i><span>${PAYSPLIT_LOOKS[group.key][0]}</span><b>${dollars(group.amount)}</b><em>${group.share}%</em></summary><div class="paysplit-more">${moreFor(group)}</div></details>`).join("");
  const problem = breakdown.problem === "over" ? "Your items add up to more than gross minus take-home. Check the numbers."
    : breakdown.problem === "taxes" ? "The tax lines add up to more than what is withheld. Check them." : "";
  return `${title}<div class="tile paysplit" data-item-hold="paysplit:0">
    <div class="paysplit-head"><div><span class="small">You keep</span><b>${breakdown.keepPercent}%</b></div><div class="paysplit-gross"><span class="small">of a typical paycheck${picture.grossFrom === "salary" ? " (from salary)" : ""}</span><b>${dollars(breakdown.gross)}</b></div></div>
    <div class="paysplit-bar">${bar}</div>
    ${problem ? `<div class="editor-error">${problem}</div>` : ""}
    <div class="paysplit-rows">${rows}</div>
    <div class="small pay-next-hint">Tap a line for more. Hold to change your numbers.</div></div>`;
}

async function editPaycheckDetails(part) {
  if (!part) part = await askChoice("Paycheck details", [
    { title: "Pay and deductions", detail: "gross, retirement %, HSA, insurance", value: "pay", wide: true },
    { title: "Split withheld", detail: "federal, state, Social Security, Medicare", value: "taxes", wide: true },
    { title: "Retirement accounts and funds", detail: "where your % goes", value: "retire", wide: true },
  ], "category-picker");
  if (!part) return;
  const settings = loadSettings();
  const details = settings.paycheck_breakdown || {};
  const picture = paycheckBreakdownOf(settings);
  const done = (message) => { settings.paycheck_breakdown = details; if (saveSettings(settings) !== false) { showEverything(); showToast(message); } };
  const keep = (values, keys) => { for (const key of keys) { if (values[key] > 0) details[key] = Math.round(values[key] * 100) / 100; else delete details[key]; } };
  if (part === "pay") {
    const money = (id, label) => ({ id, label, isMoney: true, value: details[id] ?? "" });
    openSetupItemSheet({ title: "Pay and deductions", icon: "&#129534;", accent: "#a78bfa", saveLabel: "Save", fields: [
      { id: "gross", label: "Gross pay per paycheck, before anything comes out ($)", isMoney: true, placeholder: picture.grossFrom === "salary" ? `${formatMoney(picture.gross)} from your salary` : "from your pay stub", value: details.gross ?? "" },
      { id: "pretax_percent", label: "Pre-tax retirement (% of gross)", isMoney: true, placeholder: "for example 6", value: details.pretax_percent ?? "" },
      { id: "roth_percent", label: "Roth retirement (% of gross)", isMoney: true, placeholder: "0", value: details.roth_percent ?? "" },
      money("hsa", "HSA per paycheck ($)"), money("health", "Health insurance ($)"), money("dental", "Dental ($)"), money("vision", "Vision ($)"),
      money("other_pretax", "Other before tax ($, optional)"), money("other_after_tax", "Other after tax ($, optional)"),
    ], save: (values) => {
      if (values.pretax_percent > 100 || values.roth_percent > 100) return "Percents go up to 100.";
      keep(values, ["gross", "pretax_percent", "roth_percent", "hsa", "health", "dental", "vision", "other_pretax", "other_after_tax"]);
    } }, () => done("Paycheck details saved."));
  } else if (part === "taxes") {
    // Social Security (6.2%) and Medicare (1.45%) skip HSA and insurance taken out through work, but not pre-tax retirement.
    const ficaPay = Math.max(0, picture.gross - (details.hsa || 0) - (details.health || 0) - (details.dental || 0) - (details.vision || 0));
    const guess = (rate) => picture.gross ? `about ${formatMoney(ficaPay * rate)}` : "";
    openSetupItemSheet({ title: "Split withheld", icon: "&#127963;", accent: "#94a3b8", fields: [
      { id: "federal", label: "Federal income tax ($)", isMoney: true, placeholder: "from your pay stub", value: details.federal ?? "" },
      { id: "state", label: "State income tax ($, blank if none)", isMoney: true, value: details.state ?? "" },
      { id: "social_security", label: "Social Security ($)", isMoney: true, placeholder: guess(0.062), value: details.social_security ?? "" },
      { id: "medicare", label: "Medicare ($)", isMoney: true, placeholder: guess(0.0145), value: details.medicare ?? "" },
    ], save: (values) => { keep(values, ["federal", "state", "social_security", "medicare"]); } }, () => done("Withheld split saved. Blanks stay in one line."));
  } else {
    const listText = (list) => (list || []).map((entry) => `${entry.name} ${entry.percent}`).join(", ");
    openSetupItemSheet({ title: "Retirement split", icon: "&#127793;", accent: "#a78bfa", fields: [
      { id: "accounts", label: "Accounts and % of what you put in (commas)", placeholder: "for example: 401k 80, Roth IRA 20", value: listText(details.accounts) },
      { id: "funds", label: "Funds and % (commas)", placeholder: "for example: Target 2060 70, Bond index 30", value: listText(details.funds) },
    ], save: (values) => {
      const accounts = parsePercentList(values.accounts), funds = parsePercentList(values.funds);
      for (const [list, word] of [[accounts, "Accounts"], [funds, "Funds"]]) {
        const total = list.reduce((sum, entry) => sum + entry.percent, 0);
        if (list.length && Math.abs(total - 100) > 0.5) return `${word} add up to ${total}%, not 100%.`;
      }
      if (accounts.length) details.accounts = accounts; else delete details.accounts;
      if (funds.length) details.funds = funds; else delete details.funds;
    } }, () => done("Retirement split saved."));
  }
}

document.addEventListener("click", (event) => {
  const editButton = event.target.closest("[data-paysplit-edit]");
  if (editButton) editPaycheckDetails(editButton.dataset.paysplitEdit);
});


// ---- Cleanup trial: one calm hero line, rarely used blocks fold, and a raise tracker.
const earningsFoldsOpen = new Set(); // which folds are open (kept while the page redraws)

function earningsFoldHtml(key, icon, title, bodyHtml) {
  return `<details class="earn-fold" data-earn-fold="${key}"${earningsFoldsOpen.has(key) ? " open" : ""}><summary><span class="earn-fold-icon">${icon}</span><b>${title}</b><span class="earn-fold-chevron">&#8250;</span></summary>${bodyHtml}</details>`;
}

document.addEventListener("toggle", (event) => {
  const fold = event.target.closest && event.target.closest("[data-earn-fold]");
  if (!fold || event.target !== fold) return;
  if (fold.open) earningsFoldsOpen.add(fold.dataset.earnFold); else earningsFoldsOpen.delete(fold.dataset.earnFold);
}, true);

// One quiet line under the Earned number: when the next paycheck lands.
function nextPaycheckLineHtml(settings) {
  const typed = (settings.paycheck.expected_paychecks || []).filter((entry) => entry.date > todayText()).map((entry) => entry.date);
  const nextDate = [...typed, ...upcomingPaydays(settings, 1)].sort()[0];
  if (!nextDate) return "";
  const daysAway = Math.round((new Date(nextDate + "T12:00:00") - new Date(todayText() + "T12:00:00")) / 86400000);
  const dayName = new Date(nextDate + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `<div class="earn-next-line">Next paycheck <b>${dayName}</b> &middot; ${daysAway} day${daysAway === 1 ? "" : "s"}</div>`;
}

// ---- Raise tracker. settings.raises = [{date, before, after}] (take-home per paycheck before and after).
function raisesSorted(settings) {
  return (settings.raises || []).map((raise, position) => ({ ...raise, position })).sort((first, second) => second.date.localeCompare(first.date));
}

function raisesHtml(settings) {
  const list = raisesSorted(settings);
  const checksPerYear = paychecksPerYear(settings.paycheck);
  const percentOf = (raise) => (raise.before > 0 ? Math.round(((raise.after - raise.before) / raise.before) * 1000) / 10 : 0);
  const yearlyOf = (raise) => Math.round((raise.after - raise.before) * checksPerYear);
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const hint = list.length ? `<em class="earn-fold-hint">${percentOf(list[0]) >= 0 ? "+" : ""}${percentOf(list[0])}% last</em>` : "";
  const rows = list.map((raise) => `<div class="raise-row swipe-item" data-raise="${raise.position}"><div><b>${escapeHtml(longDateText(raise.date))}</b><span>${formatMoney(raise.before)} &rarr; ${formatMoney(raise.after)} a check</span></div>
    <div class="raise-right"><b class="${raise.after >= raise.before ? "raise-up" : "raise-down"}">${raise.after >= raise.before ? "+" : ""}${percentOf(raise)}%</b><span>${yearlyOf(raise) >= 0 ? "+" : "-"}${dollars(Math.abs(yearlyOf(raise)))} a yr</span></div>
    <button class="remove-link" data-remove-raise="${raise.position}">remove</button></div>`).join("");
  const totalYearly = list.reduce((sum, raise) => sum + yearlyOf(raise), 0);
  const summary = list.length > 1 ? `<div class="earn-raise-total">Together: <b>${totalYearly >= 0 ? "+" : "-"}${dollars(Math.abs(totalYearly))}</b> a year of take-home</div>` : "";
  const empty = list.length ? "" : `<div class="small">Log a raise to see how much more each check, month and year brings home.</div>`;
  return `<details class="earn-fold" data-earn-fold="raises"${earningsFoldsOpen.has("raises") ? " open" : ""}><summary><span class="earn-fold-icon">&#128200;</span><b>Raises</b>${hint}<span class="earn-fold-chevron">&#8250;</span></summary>${empty}${rows}${summary}<button class="add-dashed" data-add-raise>+ Log a raise</button></details>`;
}

function longDateText(dateText) {
  return new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function editRaise(position) {
  const settings = loadSettings();
  const isNew = position === null;
  const raise = isNew ? { date: todayText(), before: "", after: settings.paycheck.usual_take_home_amount || "" } : settings.raises[position];
  openSetupItemSheet({
    title: isNew ? "Log a raise" : "Edit raise", icon: "&#128200;", accent: "#facc15", saveLabel: isNew ? "Add raise" : "Save",
    note: "Use your take-home per paycheck, before and after the raise.",
    fields: [
      { id: "date", label: "First paycheck with it (or the day it started)", type: "date", value: raise.date },
      { id: "before", label: "Take-home per check before", isMoney: true, prefix: "$", value: raise.before || "" },
      { id: "after", label: "Take-home per check after", isMoney: true, prefix: "$", value: raise.after || "" },
    ],
    save: (values) => {
      if (!values.date) return "Pick a date.";
      if (!(values.before > 0) || !(values.after > 0)) return "Type both amounts.";
      const updated = { date: values.date, before: Math.round(values.before * 100) / 100, after: Math.round(values.after * 100) / 100 };
      settings.raises = settings.raises || [];
      if (isNew) settings.raises.push(updated); else settings.raises[position] = updated;
    },
  }, () => {
    saveSettings(settings);
    earningsFoldsOpen.add("raises");
    showEarningsPage(settings);
    showToast(isNew ? "Raise logged." : "Raise saved.");
  });
}

document.addEventListener("click", (event) => {
  if (event.target.closest("[data-add-raise]")) { editRaise(null); return; }
  const removeButton = event.target.closest("[data-remove-raise]");
  if (removeButton) {
    const settings = loadSettings();
    settings.raises.splice(Number(removeButton.dataset.removeRaise), 1);
    saveSettings(settings);
    showEarningsPage(settings);
    showToast("Raise removed.");
    return;
  }
  const row = event.target.closest("[data-raise]");
  if (row && !row.classList.contains("swiped") && !event.target.closest(".swipe-delete")) editRaise(Number(row.dataset.raise));
});
