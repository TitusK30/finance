// The Loans tab. Overview: one ring for every loan together, three small chips that open in place, the loans, "What if I pay
// extra?", the next payments and the payoff timeline. Each loan has the same shape: ring, chips, then sections that open on a tap.
// The math lives in loan.js. Loans are saved in settings.loans.

let loanShown = "all"; // index of the loan on screen, or "all" for the overview
let drawnLoansHtml = ""; // what #car-summary shows now, so the same page is never drawn (and animated) twice
let openLoanParts = new Set(); // keys of the chips and sections that are open
let debtMethod = "avalanche";
const LOAN_COLOR_COUNT = 6; // --loan-color-1 to 6 in style.css, with a darker set for Light
const USUAL_TRY_EXTRA = 100; // the monthly extra "What if I pay extra?" starts with

function loanIcon(loan) {
  return (LOAN_KINDS[loan.kind] || LOAN_KINDS.car)[1];
}

function loanColor(position) {
  return `var(--loan-color-${(position % LOAN_COLOR_COUNT) + 1})`;
}

// Checks one loan's due dates against checking-account charges. null when the loan has no bank text saved.
function loanBankCheck(loan) {
  const store = loadTransactionStore();
  const charges = Object.values(store.transactions).filter((charge) => store.accounts[charge.account_id] && store.accounts[charge.account_id].type === "depository");
  const oldestKnown = charges.map((charge) => charge.date).sort()[0];
  return loanPaymentCheck(loan, todayText(), charges, oldestKnown);
}

function loanStatusNow(loan) {
  const check = loanBankCheck(loan);
  return { check, status: loanStatus(loan, todayText(), check && check.paid) };
}

// About what lands in checking each month (usual paycheck x paychecks a year / 12), or null when unknown.
function monthlyTakeHome(settings) {
  try {
    const each = usualPayDeposit(loadTransactionStore(), settings) ?? settings.paycheck.usual_take_home_amount;
    return each > 0 ? (each * paychecksPerYear(settings.paycheck)) / 12 : null;
  } catch (error) { return null; }
}

// "Mar 2028" for a number of months from now.
function monthsFromNowLabel(months) {
  const today = todayText();
  const date = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + months, 15));
  return monthAndYear(date.toISOString().slice(0, 10));
}

// ---- Short words and round numbers
// "$1,234" (no cents) for summaries.
function wholeDollars(amount) {
  return formatMoney(Math.round(amount)).replace(/\.00$/, "");
}

function countText(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function timeToGoText(months) {
  if (months < 12) return `${countText(months, "month")} to go`;
  const years = Math.round((months / 12) * 10) / 10;
  return `${years} year${years === 1 ? "" : "s"} to go`;
}

function inDaysText(date) {
  const days = daysBetweenDates(todayText(), date);
  return days === 1 ? "tomorrow" : `in ${days} days`;
}

// 0 to 100, and never 100 while something is still owed.
function percentPaidOff(paidAmount, borrowed, stillOwed) {
  const percent = borrowed > 0 ? Math.round((paidAmount / borrowed) * 100) : 0;
  return Math.max(0, Math.min(stillOwed > 0 ? 99 : 100, percent));
}

// ---- Shared pieces
function loanRingSvg(percent, className) {
  return `<svg class="${className}" viewBox="0 0 120 120" aria-hidden="true"><circle class="loan-ring-track" cx="60" cy="60" r="53"/><circle class="loan-ring-fill" cx="60" cy="60" r="53" pathLength="100" stroke-dasharray="${percent} 200"${percent ? "" : ' visibility="hidden"'}/></svg>`;
}

// The one big picture. Tapping the ring flips it between what is left and what is paid.
function loanHeroHtml({ title, owed, paidAmount, borrowed, headline, detail, color, warning = "" }) {
  const percent = percentPaidOff(paidAmount, borrowed, owed);
  const big = (amount) => `<b class="loan-ring-number" data-count-to="${Math.round(amount)}" style="font-size:${Math.min(36, Math.round(245 / wholeDollars(amount).length))}px">${wholeDollars(amount)}</b>`;
  return `<div class="tile loan-hero" style="--block-color:${color}">${title ? `<div class="loan-hero-title">${title}</div>` : ""}
    <button class="loan-ring" data-loan-flip aria-label="${escapeHtml(`${formatMoney(owed)} left, ${percent}% paid off. Tap to switch between left and paid.`)}">
      ${loanRingSvg(percent, "loan-ring-svg")}
      <span class="loan-ring-side">${big(owed)}<em>left to pay</em></span>
      <span class="loan-ring-side is-back">${big(paidAmount)}<em>paid of ${wholeDollars(borrowed)}</em></span></button>
    <div class="loan-hero-line"><b>${headline}</b><span>${detail}</span></div>${warning}</div>`;
}

// Three small chips; tapping one opens its details right below.
function loanGlanceHtml(chips) {
  return `<div class="loan-glance"><div class="loan-glance-chips">${chips.map((chip) => `<button class="loan-glance-chip" data-loan-fold="glance:${chip.key}" aria-expanded="false"><span>${chip.label}</span><b>${chip.value}</b></button>`).join("")}</div>
    ${chips.map((chip) => `<div class="loan-fold-body" data-loan-fold-body="glance:${chip.key}"><div><div class="tile loan-glance-panel">${chip.panel}</div></div></div>`).join("")}</div>`;
}

// A section that opens on a tap. preview = something always visible under its title.
function loanFoldHtml({ key, icon, color, title, summary, body, preview = "" }) {
  return `<div class="tile loan-fold" style="--block-color:${color}"><button class="loan-fold-head" data-loan-fold="${key}" aria-expanded="false"><span class="loan-fold-icon" aria-hidden="true">${icon}</span><span class="loan-fold-text"><b>${title}</b><em>${summary}</em></span><i class="loan-chevron" aria-hidden="true"></i></button>
    ${preview}<div class="loan-fold-body" data-loan-fold-body="${key}"><div><div class="loan-fold-inside">${body}</div></div></div></div>`;
}

function loanFactHtml(label, value) {
  return `<div class="loan-fact"><span>${label}</span><b>${value}</b></div>`;
}

// How much of a payment lowers the loan and how much is interest.
function loanSplitHtml(principal, interest, principalLabel, interestLabel) {
  const total = principal + interest;
  const interestShare = total > 0 ? (interest / total) * 100 : 0;
  return `<div class="loan-split" aria-hidden="true"><i style="width:${100 - interestShare}%"></i><i class="is-interest" style="width:${interestShare}%"></i></div>
    <div class="loan-split-key"><span><i></i>${principalLabel} <b>${formatMoney(principal)}</b></span><span class="is-interest"><i></i>${interestLabel} <b>${formatMoney(interest)}</b></span></div>`;
}

// ---- The switcher at the top: a pill slides to the loan you pick.
let loanSwitchPlace = null; // where the sliding pill was last, so it can glide from there

function loanSwitchHtml(loans) {
  const option = (key, label) => `<button role="tab" aria-selected="${String(loanShown) === String(key)}" data-loan-pick="${key}">${label}</button>`;
  return `<div class="loan-switch-line"><div class="loan-switch" role="tablist" aria-label="Loans"><i class="loan-switch-glide" aria-hidden="true"></i>${option("all", "Overview")}${loans.map((loan, position) => option(position, `${loanIcon(loan)} ${escapeHtml(loan.name)}`)).join("")}</div><button class="loan-switch-add" data-loan-add="yes" aria-label="Add a loan">+</button></div>`;
}

function placeLoanSwitch() {
  const track = document.querySelector("#car-summary .loan-switch");
  const picked = track && track.querySelector('[aria-selected="true"]');
  if (!picked || !picked.offsetWidth) return; // the tab is not on screen yet
  const place = { left: picked.offsetLeft, width: picked.offsetWidth };
  if (loanSwitchPlace && loanSwitchPlace.left === place.left && loanSwitchPlace.width === place.width && track.dataset.placed) return;
  const glide = track.querySelector(".loan-switch-glide");
  const moveTo = ({ left, width }) => { glide.style.width = `${width}px`; glide.style.transform = `translateX(${left}px)`; };
  if (loanSwitchPlace && !track.dataset.placed) { moveTo(loanSwitchPlace); glide.getBoundingClientRect(); } // draw it at the old spot first
  glide.classList.add("is-ready");
  moveTo(place);
  track.dataset.placed = "yes";
  track.scrollLeft = picked.offsetLeft - (track.clientWidth - picked.offsetWidth) / 2;
  loanSwitchPlace = place;
}

// ---- Overview
function loansOverviewHtml(settings, loans) {
  if (!loans.length) {
    return `<div class="tile empty-start"><span class="empty-start-icon">&#127793;</span><b>No loans here</b><span>Add a car loan, a mortgage or any other, and watch it shrink to zero.</span><button class="add-dashed" data-loan-add="yes">+ Add a loan</button></div>`;
  }
  const overview = loanOverview(loans, todayText(), (loan) => { const check = loanBankCheck(loan); return check && check.paid; });
  const monthsLeft = Math.max(...overview.rows.map((row) => row.plan.paymentsLeft));
  const percent = percentPaidOff(overview.principalPaid, overview.borrowed, overview.owed);
  const hero = loanHeroHtml({
    owed: overview.owed, paidAmount: overview.principalPaid, borrowed: overview.borrowed, color: "var(--accent)",
    headline: overview.lastPayoffDate ? `Debt-free ${monthAndYear(overview.lastPayoffDate)}` : "All paid off &#127881;",
    detail: overview.lastPayoffDate ? `${timeToGoText(monthsLeft)} &middot; ${percent}% paid off` : "Nothing left to pay.",
  });
  // Each part is a block that Customize Loans can move or hide.
  const block = (key, html) => html ? `<div data-page-block="${key}">${html}</div>` : "";
  return `${block("owed", hero)}${block("stats", loanOverviewGlanceHtml(settings, overview))}
    ${block("loans", loanRowsHtml(overview))}
    ${overview.owed > 0 ? `<div data-page-block="plan" data-loan-extra-slot></div>` : ""}
    ${block("soon", upcomingLoanPaymentsHtml(overview))}
    ${block("timeline", payoffTimelineHtml(overview))}`;
}

function loanOverviewGlanceHtml(settings, overview) {
  const payingRows = overview.rows.filter((row) => row.status.balance > 0);
  const nextPayments = payingRows.map((row) => ({ row, next: loanNextPayment(row.loan, todayText(), row.status.balance) }));
  if (!nextPayments.length) return "";
  const nextDate = nextPayments.map(({ next }) => next.date).sort()[0];
  const dueNext = nextPayments.filter(({ next }) => next.date === nextDate); // two loans can share a due day
  const nextTotal = dueNext.reduce((total, { next }) => total + next.amount, 0);
  const takeHome = monthlyTakeHome(settings);
  const payShare = takeHome ? Math.round((overview.monthlyPayments / takeHome) * 100) : null;
  const load = payShare === null ? "" : payShare <= 15 ? "light" : payShare <= 30 ? "medium" : "heavy";
  const nextPanel = dueNext.map(({ row, next }) => `<div class="loan-panel-title"><b>${escapeHtml(row.loan.name)}</b><span>${formatMoney(next.amount)} ${inDaysText(next.date)}</span></div>${loanSplitHtml(next.principal, next.interest, "To the loan", "Interest")}`).join("");
  const monthlyPanel = `${payShare === null ? "" : `<div class="loan-panel-title"><b>${payShare}% of your take-home pay</b><span class="loan-load is-${load}">${load}</span></div><div class="loan-split" aria-hidden="true"><i style="width:${Math.min(100, payShare)}%"></i></div>`}
    ${payingRows.map((row) => loanFactHtml(escapeHtml(row.loan.name), formatMoney(row.loan.payment))).join("")}`;
  const interestPanel = `${loanFactHtml("Owed today", formatMoney(overview.owed))}${loanFactHtml("Interest still to come", formatMoney(overview.interestRemaining))}${loanFactHtml("All together", formatMoney(overview.owed + overview.interestRemaining))}<div class="loan-note">If you keep paying as planned. Paying extra shrinks the interest.</div>`;
  return loanGlanceHtml([
    { key: "next", label: `Next &middot; ${shortMonthDay(nextDate)}`, value: wholeDollars(nextTotal), panel: nextPanel },
    { key: "monthly", label: "Each month", value: wholeDollars(overview.monthlyPayments), panel: monthlyPanel },
    { key: "interest", label: "Interest left", value: wholeDollars(overview.interestRemaining), panel: interestPanel },
  ]);
}

// One calm row per loan with its own small ring. Swipe left deletes, hold edits (both are also on the loan's own page).
function loanRowsHtml(overview) {
  return `<div class="tile loan-rows no-swipe-parent">${overview.rows.map((row, position) => {
    const percent = percentPaidOff(row.status.principalPaid, row.loan.amount, row.status.balance);
    return `<div class="swipe-item loan-line" data-setup-hold="loan:${position}" style="--block-color:${loanColor(position)}"><button class="loan-line-open" data-loan-pick="${position}">
      <span class="loan-mini-ring">${loanRingSvg(percent, "")}<span aria-hidden="true">${loanIcon(row.loan)}</span></span>
      <span class="loan-line-text"><b>${escapeHtml(row.loan.name)}</b><em>${percent}% paid off</em></span>
      <b class="loan-line-amount">${row.status.balance > 0 ? wholeDollars(row.status.balance) : "Done"}</b><i class="loan-chevron is-side" aria-hidden="true"></i></button>
      <button class="loan-line-remove setup-remove" data-setup-remove-loan="${position}" aria-hidden="true" tabindex="-1">Remove</button></div>`;
  }).join("")}</div>`;
}

// One line from now to debt-free with a dot where each loan ends; open it for the dates.
function payoffTimelineHtml(overview) {
  const going = overview.rows.map((row, position) => ({ row, position })).filter(({ row }) => row.plan.paymentsLeft > 0)
    .sort((first, second) => first.row.plan.paymentsLeft - second.row.plan.paymentsLeft);
  if (!going.length) return "";
  const lastOne = going[going.length - 1].row;
  const dots = going.map(({ row, position }) => `<i style="left:${(row.plan.paymentsLeft / lastOne.plan.paymentsLeft) * 100}%;--block-color:${loanColor(position)}"></i>`).join("");
  const dates = going.map(({ row, position }) => `<div class="loan-fact" style="--block-color:${loanColor(position)}"><span><i class="loan-dot"></i>${escapeHtml(row.loan.name)}</span><b>${monthAndYear(row.plan.payoffDate)}<em>${timeToGoText(row.plan.paymentsLeft)}</em></b></div>`).join("");
  return loanFoldHtml({
    key: "timeline", icon: "&#128197;", color: "var(--accent)", title: "Payoff timeline", summary: `${going.length > 1 ? "Last loan ends" : "Ends"} ${monthAndYear(lastOne.plan.payoffDate)}`,
    preview: `<div class="loan-track" aria-hidden="true"><div>${dots}</div><span>Now</span><span>${monthAndYear(lastOne.plan.payoffDate)}</span></div>`, body: dates,
  });
}

function upcomingLoanPaymentsHtml(overview) {
  const today = todayText();
  const soon = overview.rows.flatMap((row, position) => {
    if (row.status.balance <= 0) return [];
    return loanDueDates(row.loan, 600).filter((dueDate) => dueDate > today && daysBetweenDates(today, dueDate) <= 45).map((dueDate) => ({ dueDate, row, position }));
  }).sort((first, second) => first.dueDate.localeCompare(second.dueDate));
  if (!soon.length) return "";
  const paymentRow = ({ dueDate, row, position }) => {
    const [month, day] = shortMonthDay(dueDate).split(" ");
    return `<div class="loan-soon" style="--block-color:${loanColor(position)}"><span class="loan-soon-date"><b>${day}</b>${month}</span><span class="loan-line-text"><b>${escapeHtml(row.loan.name)}</b><em>${inDaysText(dueDate)}</em></span><b>${formatMoney(row.loan.payment)}</b></div>`;
  };
  const later = soon.slice(2);
  return `<div class="tile loan-soon-tile"><div class="loan-tile-title"><b>Coming up</b></div>${soon.slice(0, 2).map(paymentRow).join("")}
    ${later.length ? `<div class="loan-fold-body" data-loan-fold-body="soon"><div>${later.map(paymentRow).join("")}</div></div><button class="loan-see-all" data-loan-fold="soon" aria-expanded="false"><span class="when-closed">See all ${soon.length}</span><span class="when-open">Show less</span></button>` : ""}</div>`;
}

// ---- One loan
function loanDetailHtml(loan, position) {
  const check = loanBankCheck(loan);
  const status = loanStatus(loan, todayText(), check && check.paid);
  const baseline = loanPayoffPlan(loan, status.balance, status.dueCount);
  const totalPayments = status.paymentsMade + baseline.paymentsLeft;
  const next = loanNextPayment(loan, todayText(), status.balance);
  const color = loanColor(position);
  const missedLine = status.missedPayments ? `<button class="loan-warning" data-loan-fold-open="payments">&#9888; ${countText(status.missedPayments, "payment")} not found in your bank</button>` : "";
  const hero = loanHeroHtml({
    title: `${loanIcon(loan)} ${escapeHtml(loan.name)}`, owed: status.balance, paidAmount: status.principalPaid, borrowed: loan.amount, color, warning: missedLine,
    headline: baseline.paymentsLeft > 0 ? `Paid off ${monthAndYear(baseline.payoffDate)}` : "Paid off &#127881;",
    detail: baseline.paymentsLeft > 0 ? `${timeToGoText(baseline.paymentsLeft)} &middot; ${percentPaidOff(status.principalPaid, loan.amount, status.balance)}% paid off` : "Nothing left to pay.",
  });
  const glance = next ? loanGlanceHtml([
    { key: "next", label: `Next &middot; ${shortMonthDay(next.date)}`, value: wholeDollars(next.amount), panel: `<div class="loan-panel-title"><b>${formatMoney(next.amount)}</b><span>${inDaysText(next.date)}</span></div>${loanSplitHtml(next.principal, next.interest, "To the loan", "Interest")}` },
    { key: "left", label: "Payments left", value: baseline.paymentsLeft, panel: `<div class="loan-panel-title"><b>${status.paymentsMade} of ${totalPayments} made</b></div><div class="loan-split" aria-hidden="true"><i style="width:${(status.paymentsMade / totalPayments) * 100}%"></i></div>` },
    { key: "interest", label: "Interest left", value: wholeDollars(baseline.interestRemaining), panel: `${loanFactHtml("Still to come", formatMoney(baseline.interestRemaining))}${loanFactHtml("Growing each day", formatMoney((status.balance * loan.annual_rate_percent) / 36500))}` },
  ]) : "";
  const paidSoFar = `${loanFactHtml("Paid so far", formatMoney(status.totalPaid))}${status.totalPaid > 0 ? loanSplitHtml(status.principalPaid, status.interestPaid, "To the loan", "Interest") : ""}`;
  const facts = [["Owed today", formatMoney(status.balance)], ["Borrowed", formatMoney(loan.amount)], ["Yearly rate", `${loan.annual_rate_percent}%`], ["Monthly payment", formatMoney(loan.payment)],
    ["First payment", `${shortMonthDay(loan.first_payment_date)}, ${loan.first_payment_date.slice(0, 4)}`], ["Payments in all", totalPayments], ["Interest in all", formatMoney(status.interestPaid + baseline.interestRemaining)]];
  const waived = baseline.waivedPayment;
  return `${hero}${glance}
    ${status.balance > 0 ? `<div data-loan-extra-slot></div>` : ""}
    ${loanFoldHtml({ key: "chart", icon: "&#128200;", color, title: "Balance over time", summary: "Slide along the line to any month", body: loanChartHtml(loan, status, baseline) })}
    ${loanFoldHtml({ key: "payments", icon: "&#9989;", color, title: "Payments", summary: `${countText(status.paymentsMade, "payment")} made${waived ? " &middot; last one waived" : ""}`, body: `${paidSoFar}${loanBankCheckHtml(loan, check, position)}
      ${waived ? `<div class="loan-note"><b>Last payment waived: ${formatMoney(waived.amount)} off.</b> ${escapeHtml(waived.reason)} (${monthAndYear(waived.date)}).</div>` : ""}` })}
    ${loanFoldHtml({ key: "facts", icon: "&#9998;&#65039;", color, title: "Details and edit", summary: `${loan.annual_rate_percent}% &middot; ${wholeDollars(loan.payment)} a month`, body: `${facts.map(([label, value]) => loanFactHtml(label, value)).join("")}<button class="loan-wide-button" data-loan-edit="${position}">Edit this loan</button>` })}`;
}

// The last few due dates and what the bank shows for each.
function loanBankCheckHtml(loan, check, position) {
  if (!check) return `<div class="loan-note">Every due date counts as paid. </div><button class="loan-text-button" data-loan-edit="${position}">Check them against my bank</button>`;
  const recent = loanDueDates(loan, 600).filter((dueDate) => dueDate <= todayText()).slice(-4).reverse();
  const rows = recent.map((dueDate) => {
    const found = check.found[dueDate];
    const text = found ? `<span class="positive">\u2713 ${formatMoney(found.amount)} on ${shortMonthDay(found.date)}</span>`
      : check.waiting.includes(dueDate) ? `<span class="amber-text">\u23f3 not posted yet</span>`
      : check.missed.includes(dueDate) ? `<span class="negative">\u26a0 not found, not counted</span>`
      : `<span>before your bank history</span>`;
    return loanFactHtml(`Due ${shortMonthDay(dueDate)}`, text);
  }).join("");
  return `<div class="loan-sub-title">Seen by your bank</div>${rows}<div class="loan-note">Looks for: ${escapeHtml(loan.payment_text_contains.join(", "))}</div>`;
}

// ---- Balance over time: drag along it (or use the arrow keys) to read any month.
let loanChartPoints = []; // [{ date, balance }] of the chart on screen

// Lines on one scale. lines: [{ balances, className }]
function loanLinesSvg(lines, highestBalance) {
  const lastIndex = Math.max(1, ...lines.map((line) => line.balances.length - 1));
  const pointsOf = (balances) => balances.map((balance, index) => `${((index / lastIndex) * 100).toFixed(2)},${(100 - (balance / highestBalance) * 100).toFixed(2)}`).join(" ");
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines.map((line) => `${line.hasFill ? `<polygon class="loan-chart-fill" points="0,100 ${pointsOf(line.balances)} 100,100"/>` : ""}<polyline class="${line.className}" points="${pointsOf(line.balances)}"/>`).join("")}</svg>`;
}

function loanChartHtml(loan, status, baseline) {
  const balances = loanBalancePath(loan);
  const dueDates = loanDueDates(loan, balances.length + status.dueCount);
  // Missed payments push every later one back.
  const dateAt = (index) => index === 0 ? loan.first_payment_date : dueDates[index <= status.paymentsMade ? index - 1 : status.dueCount + index - status.paymentsMade - 1];
  loanChartPoints = balances.map((balance, index) => ({ date: dateAt(index), balance }));
  const todayIndex = Math.min(status.paymentsMade, balances.length - 1);
  return `<div class="loan-chart-readout" aria-hidden="true"><b></b><span></span></div>
    <div class="loan-chart" role="slider" tabindex="0" aria-label="Balance by month" aria-valuemin="0" aria-valuemax="${balances.length - 1}" data-today="${todayIndex}">
      ${loanLinesSvg([{ balances, className: "loan-chart-line", hasFill: true }], loan.amount)}<i class="loan-chart-marker"></i></div>
    <div class="loan-chart-axis"><span>${monthAndYear(loan.first_payment_date)}</span><span>${monthAndYear(loanChartPoints[loanChartPoints.length - 1].date)}</span></div>`;
}

function showLoanChartPoint(chart, wantedIndex) {
  const index = Math.max(0, Math.min(loanChartPoints.length - 1, wantedIndex));
  const { date, balance } = loanChartPoints[index];
  const isToday = index === Number(chart.dataset.today);
  const whenText = isToday ? "Today" : monthAndYear(date);
  const marker = chart.querySelector(".loan-chart-marker");
  marker.style.left = `${(index / Math.max(1, loanChartPoints.length - 1)) * 100}%`;
  marker.style.top = `${100 - (balance / loanChartPoints[0].balance) * 100}%`;
  const readout = chart.parentElement.querySelector(".loan-chart-readout");
  readout.querySelector("b").textContent = wholeDollars(balance);
  readout.querySelector("span").textContent = whenText;
  chart.setAttribute("aria-valuenow", index);
  chart.setAttribute("aria-valuetext", `${whenText}: ${wholeDollars(balance)} left`);
}

for (const eventName of ["pointerdown", "pointermove"]) {
  document.getElementById("car-summary").addEventListener(eventName, (event) => {
    const chart = event.target.closest(".loan-chart");
    if (!chart || (eventName === "pointermove" && !event.buttons)) return;
    if (eventName === "pointerdown") chart.setPointerCapture(event.pointerId);
    const box = chart.getBoundingClientRect();
    showLoanChartPoint(chart, Math.round(((event.clientX - box.left) / box.width) * (loanChartPoints.length - 1)));
  });
}
document.getElementById("car-summary").addEventListener("keydown", (event) => {
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
  if (!step || !event.target.matches(".loan-chart")) return;
  event.preventDefault();
  showLoanChartPoint(event.target, Number(event.target.getAttribute("aria-valuenow")) + step);
});

// ---- "What if I pay extra?" One card (in index.html, so its boxes keep what you type) that moves into the overview or the
// loan on screen. On the overview the extra goes to one loan at a time; on a loan it can also be a one-time amount.
const extraMonthlyBox = document.getElementById("car-extra-monthly");
const extraOnceBox = document.getElementById("car-extra-now");
const extraSlider = document.getElementById("loan-extra-slider");

function typedExtra(box) {
  return Math.max(0, Number(box.value) || 0);
}

function resetLoanExtra() {
  extraMonthlyBox.value = USUAL_TRY_EXTRA;
  extraOnceBox.value = "";
}

function extraAnswer(saved, monthsSooner, newDateText, oldDateText) {
  if (saved < 0.5 && monthsSooner <= 0) return { short: "Slide to see what you would save", html: `<b>Add a little extra</b><span>Even a small amount each month adds up.</span>` };
  const savedParts = [saved >= 0.5 ? wholeDollars(saved) : "", monthsSooner >= 24 ? `${Math.round((monthsSooner / 12) * 10) / 10} years` : monthsSooner > 0 ? countText(monthsSooner, "month") : ""].filter(Boolean).join(" and ");
  const extraEachMonth = typedExtra(extraMonthlyBox);
  const onlyMonthly = extraEachMonth > 0 && (loanShown === "all" || !typedExtra(extraOnceBox));
  const lead = extraEachMonth > 0 || loanShown !== "all" ? "You save" : "Just by rolling each paid-off payment into the next loan"; // the overview saves something even at $0 extra
  return { short: `${onlyMonthly ? `+${wholeDollars(extraEachMonth)} a month saves` : "Could save"} ${saved >= 0.5 ? wholeDollars(saved) : savedParts}`, html: `<span>${lead}</span><b>${savedParts}</b><span>${monthsSooner > 0 ? `Done ${newDateText}, not ${oldDateText}` : `Still done ${newDateText}`}</span>` };
}

// The balance month by month from today when paying extra.
function balancesWithExtra(loan, balanceNow, extraOnce, extraEachMonth) {
  const balances = [Math.max(0, balanceNow - extraOnce)];
  while (balances[balances.length - 1] > 0 && balances.length < 600) {
    const balance = balances[balances.length - 1];
    const interest = Math.round((balance * loan.annual_rate_percent) / 12) / 100;
    balances.push(Math.max(0, Math.round((balance - (Math.min(loan.payment + extraEachMonth, balance + interest) - interest)) * 100) / 100));
  }
  return balances;
}

function extraForOneLoan(loan) {
  const check = loanBankCheck(loan);
  const status = loanStatus(loan, todayText(), check && check.paid);
  const extraOnce = typedExtra(extraOnceBox);
  const extraEachMonth = typedExtra(extraMonthlyBox);
  const baseline = loanPayoffPlan(loan, status.balance, status.dueCount);
  const plan = loanPayoffPlan(loan, status.balance, status.dueCount, extraOnce, extraEachMonth);
  const answer = extraAnswer(baseline.interestRemaining - plan.interestRemaining, baseline.paymentsLeft - plan.paymentsLeft, plan.paymentsLeft ? monthAndYear(plan.payoffDate) : "today", baseline.payoffDate ? monthAndYear(baseline.payoffDate) : "today");
  const asPlanned = loanBalancePath(loan).slice(status.paymentsMade);
  const chart = extraOnce || extraEachMonth ? `<div class="loan-compare">${loanLinesSvg([{ balances: asPlanned, className: "loan-chart-planned" }, { balances: balancesWithExtra(loan, status.balance, extraOnce, extraEachMonth), className: "loan-chart-line" }], status.balance)}</div>
    <div class="loan-compare-key"><span><i></i>With extra</span><span class="is-planned"><i></i>As planned</span></div>` : "";
  return { answer, details: `${chart}${loanFactHtml("Owed after the one-time extra", formatMoney(Math.max(0, status.balance - extraOnce)))}${loanFactHtml("Payments left", `${plan.paymentsLeft} <em>instead of ${baseline.paymentsLeft}</em>`)}${loanFactHtml("Interest left", `${formatMoney(plan.interestRemaining)} <em>instead of ${formatMoney(baseline.interestRemaining)}</em>`)}
    <div class="loan-note">Ask your lender to put extra toward the principal, and whether paying early has a fee. An estimate, not financial advice.</div>` };
}

function extraForEveryLoan(loans) {
  const overview = loanOverview(loans, todayText(), (loan) => { const check = loanBankCheck(loan); return check && check.paid; });
  const live = overview.rows.filter((row) => row.status.balance > 0);
  const debts = live.map((row) => ({ balance: row.status.balance, rate: row.loan.annual_rate_percent, payment: row.loan.payment }));
  const extraEachMonth = typedExtra(extraMonthlyBox);
  const alone = debtPayoffPlan(debts, 0, "avalanche", false);
  const plan = debtPayoffPlan(debts, extraEachMonth, debtMethod, true);
  const other = debtPayoffPlan(debts, extraEachMonth, debtMethod === "avalanche" ? "snowball" : "avalanche", true);
  const answer = extraAnswer(alone.interest - plan.interest, alone.months - plan.months, monthsFromNowLabel(plan.months), monthsFromNowLabel(alone.months));
  const order = plan.order.map((index, step) => `<div class="loan-order" style="--block-color:${loanColor(overview.rows.indexOf(live[index]))}"><i>${step + 1}</i><span class="loan-line-text"><b>${escapeHtml(live[index].loan.name)}</b><em>${live[index].loan.annual_rate_percent}% &middot; ${wholeDollars(live[index].status.balance)}</em></span>
      <b>${monthsFromNowLabel(plan.payoffMonths[index])}${alone.payoffMonths[index] > plan.payoffMonths[index] ? `<em>was ${monthsFromNowLabel(alone.payoffMonths[index])}</em>` : ""}</b></div>`).join("");
  const difference = Math.round(other.interest - plan.interest);
  const otherText = `${debtMethod === "avalanche" ? "Quick wins" : "Save the most"} instead: done ${monthsFromNowLabel(other.months)}, ${difference ? `${wholeDollars(Math.abs(difference))} ${difference > 0 ? "more" : "less"} interest` : "same interest"}.`;
  return { answer, details: `${live.length > 1 ? `<div class="loan-sub-title">Pay them off in this order</div>` : ""}${order}
    <div class="loan-note">${live.length > 1 ? `When one is gone, its payment rolls into the next. ${otherText} ` : ""}An estimate, not financial advice.</div>` };
}

// Redraws only the answer, so the slider and boxes stay under your finger.
function showLoanExtra(settings) {
  const loans = loansOf(settings);
  const isOverview = loanShown === "all";
  const payment = isOverview ? 0 : loans[loanShown].payment;
  const severalLoans = document.querySelector("#car-extra-card .loan-methods");
  const { answer, details } = isOverview ? extraForEveryLoan(loans) : extraForOneLoan(loans[loanShown]);
  document.getElementById("loan-extra-summary").textContent = answer.short;
  document.getElementById("car-extra-result").innerHTML = answer.html;
  document.getElementById("loan-extra-details").innerHTML = details;
  document.getElementById("loan-extra-once").hidden = isOverview;
  for (const box of [extraMonthlyBox, extraOnceBox]) box.style.width = `${Math.max(1, box.value.length) + 0.4}ch`; // hugs the number, so "+$" stays next to it
  extraSlider.max = Math.max(500, Math.ceil(payment / 100) * 100);
  extraSlider.value = typedExtra(extraMonthlyBox);
  extraSlider.style.setProperty("--filled", `${(extraSlider.value / extraSlider.max) * 100}%`);
  extraSlider.setAttribute("aria-valuetext", `${formatMoney(typedExtra(extraMonthlyBox))} extra a month`);
  severalLoans.hidden = !isOverview || loans.filter((loan) => { const check = loanBankCheck(loan); return loanStatus(loan, todayText(), check && check.paid).balance > 0; }).length < 2;
  for (const button of severalLoans.querySelectorAll("[data-debt-method]")) button.setAttribute("aria-pressed", button.dataset.debtMethod === debtMethod);
  const roundTo = Math.ceil((payment + 1) / 50) * 50;
  const roundUp = Math.round((roundTo - payment) * 100) / 100;
  document.getElementById("car-extra-chips").innerHTML = `${isOverview ? "" : `<button data-loan-extra="monthly:${roundUp}" aria-pressed="${typedExtra(extraMonthlyBox) === roundUp}">Round up to ${wholeDollars(roundTo)}</button>`}<button data-loan-extra="clear">Clear</button>`;
}

extraSlider.addEventListener("input", () => {
  extraMonthlyBox.value = extraSlider.value;
  const settings = loadSettings();
  if (settings) showLoanExtra(settings);
});

// ---- Drawing the page
function showLoansPage(settings) {
  const loans = loansOf(settings);
  const summary = document.getElementById("car-summary");
  const extraCard = document.getElementById("car-extra-card");
  if (loanShown !== "all" && !loans[loanShown]) loanShown = "all";
  const pageHtml = `${loans.length ? loanSwitchHtml(loans) : ""}${loanShown === "all" ? loansOverviewHtml(settings, loans) : loanDetailHtml(loans[loanShown], loanShown)}`;
  const drawingKey = document.documentElement.dataset.style + pageHtml; // Classic removes emojis, so a style change draws again
  if (drawingKey !== drawnLoansHtml) {
    drawnLoansHtml = drawingKey;
    document.getElementById("page-car").append(extraCard); // out of the way while the page is replaced
    summary.innerHTML = pageHtml;
    const extraSlot = summary.querySelector("[data-loan-extra-slot]");
    if (extraSlot) extraSlot.append(extraCard);
    extraCard.hidden = !extraSlot;
    const chart = summary.querySelector(".loan-chart");
    if (chart) showLoanChartPoint(chart, Number(chart.dataset.today));
    placeLoanSwitch();
  }
  if (!extraCard.hidden) showLoanExtra(settings);
  showOpenLoanParts();
}

function showOpenLoanParts() {
  for (const button of document.querySelectorAll("#page-car [data-loan-fold]")) button.setAttribute("aria-expanded", openLoanParts.has(button.dataset.loanFold));
  for (const body of document.querySelectorAll("#page-car [data-loan-fold-body]")) body.classList.toggle("is-open", openLoanParts.has(body.dataset.loanFoldBody));
}

function toggleLoanPart(key) {
  const wasOpen = openLoanParts.has(key);
  if (key.startsWith("glance:")) openLoanParts = new Set([...openLoanParts].filter((openKey) => !openKey.startsWith("glance:"))); // one chip at a time
  if (wasOpen) openLoanParts.delete(key); else openLoanParts.add(key);
  showOpenLoanParts();
}

// The big number counts up when its ring starts to fill. With reduced motion nothing animates, so the final number just stands there.
function countUpLoanNumber(numberElement) {
  const target = Number(numberElement.dataset.countTo);
  const startTime = performance.now();
  const step = (now) => {
    const progress = Math.max(0, Math.min(1, (now - startTime) / 900));
    numberElement.textContent = wholeDollars(target * (1 - (1 - progress) ** 3));
    if (progress < 1 && numberElement.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

document.getElementById("car-summary").addEventListener("animationstart", (event) => {
  if (event.animationName === "loan-ring-grow" && event.target.closest(".loan-ring")) countUpLoanNumber(event.target.closest(".loan-ring").querySelector(".loan-ring-number"));
});
new ResizeObserver(placeLoanSwitch).observe(document.getElementById("car-summary")); // the tab has no width until it is opened

// The add / edit sheet. position null = a new loan.
// startValues: what is already known about a new loan (a payment the bank shows), to save typing.
function openLoanEditor(position, startValues = {}) {
  const settings = loadSettings();
  if (!settings) return;
  const existing = position === null ? {} : loansOf(settings)[position];
  if (!existing) return;
  const values = { name: existing.name || "", kind: existing.kind || "car", amount: existing.amount ?? "", rate: existing.annual_rate_percent ?? "", payment: existing.payment ?? "", first: existing.first_payment_date || "", words: (existing.payment_text_contains || []).join(", "), ...startValues };
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor loan-editor";
  let errorText = "";
  // One labeled box, with a sign such as $ or % beside the number when there is one.
  const input = (id, label, field, extra = "", signBefore = "", signAfter = "") => `<div><label class="filter-label" for="${id}">${label}</label><div class="sheet-input">${signBefore ? `<span>${signBefore}</span>` : ""}<input id="${id}" value="${escapeHtml(values[field])}" ${extra}>${signAfter ? `<span>${signAfter}</span>` : ""}</div></div>`;
  const draw = () => {
    cover.innerHTML = `<div class="date-box" role="dialog" aria-label="${position === null ? "Add a loan" : "Edit loan"}"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--accent)">${LOAN_KINDS[values.kind] ? LOAN_KINDS[values.kind][1] : LOAN_KINDS.other[1]}</span><span>${position === null ? "Add a loan" : "Edit " + escapeHtml(existing.name)}</span></div>
      <div class="choice-list loan-kinds">${Object.entries(LOAN_KINDS).map(([kind, [label, icon]]) => `<button class="choice-button${values.kind === kind ? " is-current" : ""}" data-loan-kind="${kind}" aria-pressed="${values.kind === kind}" style="--dot:var(--accent)"><b>${icon} ${label}</b></button>`).join("")}</div>
      ${input("loan-edit-name", "Name", "name", 'autocomplete="off"')}
      <div class="loan-field-pair">${input("loan-edit-amount", "Borrowed", "amount", 'inputmode="decimal" autocomplete="off"', "$")}
      ${input("loan-edit-rate", "Yearly rate", "rate", 'inputmode="decimal" autocomplete="off"', "", "%")}</div>
      <div class="loan-field-pair">${input("loan-edit-payment", "Monthly payment", "payment", 'inputmode="decimal" autocomplete="off"', "$")}
      ${input("loan-edit-first", "First payment", "first", 'type="date"')}</div>
      ${input("loan-edit-words", 'Words your bank shows <span class="small">(optional)</span>', "words", 'placeholder="like: zelle, jane" autocomplete="off" autocapitalize="off"')}
      <div class="small loan-hint">Counts a payment only when a checking charge with all these words shows up near its due date. Separate words with commas.</div>
      ${errorText ? `<div class="editor-error" role="alert">${escapeHtml(errorText)}</div>` : ""}
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-loan-save><b>Save</b></button><button class="choice-button is-wide" data-loan-cancel><b>Cancel</b></button>${position === null ? "" : `<button class="choice-button is-wide loan-remove" data-loan-remove><b>Remove this loan</b></button>`}</div></div>`;
  };
  const readFields = () => {
    for (const [field, id] of [["name", "loan-edit-name"], ["amount", "loan-edit-amount"], ["rate", "loan-edit-rate"], ["payment", "loan-edit-payment"], ["first", "loan-edit-first"], ["words", "loan-edit-words"]]) {
      const box = cover.querySelector("#" + id);
      if (box) values[field] = box.value;
    }
  };
  draw();
  cover.addEventListener("click", async (event) => {
    const kindButton = event.target.closest("[data-loan-kind]");
    if (kindButton) {
      readFields();
      const nameIsStandard = !values.name.trim() || Object.values(LOAN_KINDS).some(([label]) => label === values.name.trim());
      values.kind = kindButton.dataset.loanKind;
      if (nameIsStandard) values.name = LOAN_KINDS[values.kind][0];
      draw();
      return;
    }
    if (event.target.closest("[data-loan-save]")) {
      readFields();
      const result = loanFromInputs(values, existing);
      if (result.error) { errorText = result.error; draw(); return; }
      const loans = [...loansOf(settings)];
      if (position === null) loans.push(result.loan); else loans[position] = result.loan;
      saveLoansTo(settings, loans);
      saveSettings(settings);
      loanShown = position === null ? loans.length - 1 : position;
      cover.remove();
      showEverything();
      showToast(position === null ? `${result.loan.name} added.` : `${result.loan.name} updated.`);
      return;
    }
    if (event.target.closest("[data-loan-remove]")) {
      const isSure = await askChoice(`Remove ${existing.name}?`, [{ title: "Remove it", detail: "Only from this app. Your lender is not affected.", value: true, wide: true }, { title: "Keep it", detail: "", value: false, wide: true }], "category-picker");
      if (!isSure) return;
      const loans = loansOf(settings).filter((unused, index) => index !== position);
      saveLoansTo(settings, loans);
      saveSettings(settings);
      loanShown = "all";
      cover.remove();
      showEverything();
      showToast(`${existing.name} removed.`);
      return;
    }
    if (event.target === cover || event.target.closest("[data-loan-cancel]")) cover.remove();
  });
  document.body.appendChild(cover);
}

document.getElementById("page-car").addEventListener("click", (event) => {
  const settings = loadSettings();
  const find = (selector) => event.target.closest(selector);
  if (!settings) return;
  if (find("[data-loan-add]")) { openLoanEditor(null); return; }
  if (find("[data-loan-edit]")) { openLoanEditor(Number(find("[data-loan-edit]").dataset.loanEdit)); return; }
  if (find("[data-loan-flip]")) { find("[data-loan-flip]").classList.toggle("is-flipped"); return; }
  if (find("[data-loan-fold]")) { toggleLoanPart(find("[data-loan-fold]").dataset.loanFold); return; }
  if (find("[data-loan-fold-open]")) {
    const key = find("[data-loan-fold-open]").dataset.loanFoldOpen;
    openLoanParts.add(key);
    showOpenLoanParts();
    document.querySelector(`#page-car [data-loan-fold="${key}"]`).scrollIntoView({ block: "start", behavior: "smooth" });
    return;
  }
  if (find("[data-loan-pick]")) {
    const picked = find("[data-loan-pick]").dataset.loanPick;
    loanShown = picked === "all" ? "all" : Number(picked);
    openLoanParts = new Set();
    resetLoanExtra();
    showLoansPage(settings);
    if (find(".loan-switch")) document.querySelector(`#car-summary .loan-switch [aria-selected="true"]`).focus({ preventScroll: true }); // keeps the keyboard in place
    else window.scrollTo(0, 0); // from a row lower down, start the loan at its top
    return;
  }
  if (find("[data-debt-method]")) {
    debtMethod = find("[data-debt-method]").dataset.debtMethod;
    showLoanExtra(settings);
    showToast(debtMethod === "avalanche" ? "Highest rate first." : "Smallest loan first.");
    return;
  }
  if (find("[data-extra-step]")) {
    const [boxName, change] = find("[data-extra-step]").dataset.extraStep.split(":");
    const box = boxName === "now" ? extraOnceBox : extraMonthlyBox;
    box.value = Math.max(0, typedExtra(box) + Number(change)) || "";
    showLoanExtra(settings);
    return;
  }
  if (find("[data-loan-extra]")) {
    const [field, amount] = find("[data-loan-extra]").dataset.loanExtra.split(":");
    extraMonthlyBox.value = field === "monthly" ? amount : "";
    if (field === "clear") extraOnceBox.value = "";
    showLoanExtra(settings);
    showToast(field === "clear" ? "Extra cleared." : `Trying +${formatMoney(Number(amount))} a month.`);
  }
});
