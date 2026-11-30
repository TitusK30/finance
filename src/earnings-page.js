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
    ? `${yearMonth !== todayText().slice(0, 7) ? `<button class="earnings-back" data-earnings-month="">&#8249; Back to this month</button>` : ""}${earnedTileHtml(settings, store, yearMonth)}`
    : `<div class="tile small">Earned this month fills in from your bank. Until then, add an upcoming paycheck on Home.</div>`;
  document.getElementById("earnings-next").innerHTML = nextPaycheckHtml(settings);
  const months = hasBank ? earningsByMonth(settings, store) : [];
  document.getElementById("earnings-history").innerHTML = months.length > 1 ? earningsHistoryHtml(months, yearMonth) : "";
  document.getElementById("earnings-questions").innerHTML = hasBank ? earningsQuestionsHtml(settings, store, months) : "";
}

// ---- Next paycheck and pay at a glance. Hold it to change your usual pay.
function nextPaycheckHtml(settings) {
  const paycheck = settings.paycheck;
  const typed = (paycheck.expected_paychecks || []).filter((entry) => entry.date > todayText());
  const scheduled = upcomingPaydays(settings, 4).map((date) => ({ date, amount: (paycheck.one_time_amount_overrides || {})[date] ?? paycheck.usual_take_home_amount }));
  const coming = [...typed.map((entry) => ({ date: entry.date, amount: entry.amount, typed: true })), ...scheduled.filter((entry) => !typed.some((typedEntry) => typedEntry.date === entry.date))]
    .sort((first, second) => first.date.localeCompare(second.date)).slice(0, 4);
  if (!coming.length || !paycheck.usual_take_home_amount) return `<div class="tile small" data-item-hold="paycheck:0">Add your take-home pay and payday in Set up to see your next paychecks here.</div>`;
  const next = coming[0];
  const daysAway = Math.round((new Date(next.date + "T12:00:00") - new Date(todayText() + "T12:00:00")) / 86400000);
  const perYear = paycheck.usual_take_home_amount * paychecksPerYear(paycheck);
  const rates = plannerPayRates(settings);
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const dayName = (dateText) => new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `<div class="tile pay-next" data-item-hold="paycheck:0">
    <div class="pay-next-head"><div><div class="small">Next paycheck</div><div class="pay-next-date">${dayName(next.date)}</div></div>
      <div class="pay-next-count"><b>${daysAway}</b><span>day${daysAway === 1 ? "" : "s"}</span></div></div>
    <div class="pay-next-amount"><span>${moneyHtml(next.amount)}</span>${next.typed ? `<span class="pay-next-tag">you typed it</span>` : next.amount !== paycheck.usual_take_home_amount ? `<span class="pay-next-tag">one-time amount</span>` : ""}</div>
    <div class="pay-next-strip">${coming.slice(1).map((entry) => `<div><span>${shortMonthDay(entry.date)}</span><b>${dollars(entry.amount)}</b></div>`).join("")}</div>
    <div class="pay-glance"><div><span>A check</span><b>${dollars(paycheck.usual_take_home_amount)}</b></div><div><span>A month</span><b>${dollars(perYear / 12)}</b></div>
      <div><span>A year</span><b>${dollars(perYear)}</b></div><div><span>An hour</span><b>${rates.perHour ? "$" + rates.perHour.toFixed(2) : "–"}</b></div></div>
    <div class="small pay-next-hint">Take-home pay. Hold to change your usual pay.</div></div>`;
}

function editUsualPay() {
  const settings = loadSettings();
  openSetupItemSheet({
    title: "Your pay", icon: "&#128176;", accent: "#34d399",
    fields: [
      { id: "takeHome", label: "Usual take-home per paycheck ($)", isMoney: true, value: settings.paycheck.usual_take_home_amount ?? "" },
      { id: "hourly", label: "Hourly rate before taxes ($, optional)", isMoney: true, value: (settings.overtime || {}).gross_hourly_rate ?? "" },
      { id: "overtimeHour", label: "Take-home per overtime hour ($, optional)", isMoney: true, value: (settings.overtime || {}).take_home_per_overtime_hour ?? "" },
    ],
    save: (values) => {
      if (!(values.takeHome > 0)) return "Type your usual take-home pay.";
      settings.paycheck.usual_take_home_amount = Math.round(values.takeHome * 100) / 100;
      settings.overtime = { ...(settings.overtime || {}), gross_hourly_rate: values.hourly > 0 ? values.hourly : null, take_home_per_overtime_hour: values.overtimeHour > 0 ? values.overtimeHour : null };
    },
  }, () => { saveSettings(settings); showEverything(); showToast("Pay saved: forecasts and plans use it now."); });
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
    <div class="weekday-chart earnings-chart" style="grid-template-columns:repeat(${months.length}, 1fr)">${bars}</div>
    <div class="small insight-foot">Pay deposits each month. Tap a month to see it above; this month is still going.</div></div>`;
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
const EARNINGS_QUESTIONS = [
  ["year", "&#128176;", "How much have I earned this year?"],
  ["paycheck", "&#129534;", "What does a typical paycheck look like?"],
  ["usual", "&#9878;&#65039;", "Is this month's pay normal for me?"],
  ["bills", "&#127968;", "How much of my pay goes to bills?"],
  ["extra", "&#127881;", "Which months bring an extra paycheck?"],
  ["hour", "&#9203;", "What is an hour of my time worth?"],
];

function earningsQuestionsHtml(settings, store, months) {
  const thisMonth = todayText().slice(0, 7);
  const thisYear = thisMonth.slice(0, 4);
  const fullMonths = months.filter((entry) => entry.yearMonth !== thisMonth);
  const stats = earningsStats(fullMonths, thisYear);
  const dollars = (amount) => formatMoney(Math.round(amount * 100) / 100);
  const yearMonths = months.filter((entry) => entry.yearMonth.startsWith(thisYear));
  const yearTotal = yearMonths.reduce((sum, entry) => sum + entry.total, 0);
  const ahead = paydaysAhead(settings, store, thisMonth);
  const thisMonthEstimate = earnedInMonth(store, thisMonth, settings).total + ahead.amount;
  const deposits = payDeposits(store, settings, () => true).map((deposit) => -deposit.amount);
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
    paycheck: deposits.length ? `<div class="insight-stats">${stat("Usual", dollars(usualPayDeposit(store, settings) || 0))}${stat("Average", dollars(deposits.reduce((sum, amount) => sum + amount, 0) / deposits.length))}</div>
      <div class="insight-stats">${stat("Smallest", dollars(Math.min(...deposits)))}${stat("Biggest", dollars(Math.max(...deposits)))}</div>
      <div class="small insight-foot">From ${deposits.length} pay deposit${deposits.length === 1 ? "" : "s"} in your bank history.</div>` : "",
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
      ${(settings.overtime || {}).take_home_per_overtime_hour ? `<div class="insight-stats">${stat("Overtime hour", dollars(settings.overtime.take_home_per_overtime_hour))}${stat("$100 costs", `${workCost(100, rates).hours} hrs`)}</div>` : ""}
      <div class="small insight-foot">From your usual take-home pay over a 40-hour week.</div>` : "",
  };
  const bubbles = EARNINGS_QUESTIONS.filter(([key]) => earningsAnswers[key]).map(([key, icon, text]) => `<button class="question-bubble" data-earnings-question="${key}"><span class="question-icon">${icon}</span><span>${text}</span></button>`).join("");
  return bubbles ? `<div class="tile questions-tile"><div class="hero-label">Ask about your pay</div><div class="question-list">${bubbles}</div></div>` : "";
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
