// The Loans tab: an Overview of everything owed (loans and card balances, payoff timeline, debt-free planner, coming
// payments) and one chip per loan (car, mortgage, personal, any other) with its details, and add / edit / remove.
// The math lives in loan.js. Loans are saved in settings.loans.

let loanShown = "all"; // index of the loan on screen, or "all" for the overview
const LOAN_COLORS = ["#5aa2ff", "#4ade80", "#fb923c", "#a78bfa", "#f472b6", "#2dd4bf"];

function loanIcon(loan) {
  return (LOAN_KINDS[loan.kind] || LOAN_KINDS.car)[1];
}

function loanPayoffText(plan) {
  return plan.paymentsLeft > 0 ? monthAndYear(plan.payoffDate) : "Paid off";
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

// The last few due dates and what the bank shows for each.
function loanBankCheckHtml(loan, check) {
  if (!check) return `<div class="tile car-tile"><b>Bank check</b><div class="small">Payments are assumed paid on their due dates. Tap Edit this loan and add the bank text of your payment to check them against your bank.</div></div>`;
  const recent = loanDueDates(loan, 600).filter((dueDate) => dueDate <= todayText()).slice(-4).reverse();
  const rows = recent.map((dueDate) => {
    const found = check.found[dueDate];
    const text = found ? `<span class="positive">\u2713 paid ${shortMonthDay(found.date)} \u00b7 ${formatMoney(found.amount)}</span>`
      : check.waiting.includes(dueDate) ? `<span class="amber-text">\u23f3 not posted yet</span>`
      : check.missed.includes(dueDate) ? `<span class="negative">\u26a0 not found, not counted</span>`
      : `<span class="small">before your bank history</span>`;
    return `<div class="tile-row small"><span>${shortMonthDay(dueDate)} payment</span>${text}</div>`;
  }).join("");
  return `<div class="tile car-tile"><b>Bank check</b>${rows}<div class="small">Looks for charges with: ${escapeHtml(loan.payment_text_contains.join(", "))}</div></div>`;
}

// ---- Overview helpers
let debtExtraEachMonth = 100; // the "pay off everything faster" tool, kept while the app is open
let debtMethod = "avalanche";

function loanColor(position) {
  return LOAN_COLORS[position % LOAN_COLORS.length];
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

function cardsOwed(settings) {
  return Object.entries(settings.credit_cards || {}).map(([cardKey, card]) => ({ cardKey, name: card.display_name, balance: card.current_balance || 0, limit: card.credit_limit || 0 }))
    .filter((card) => card.balance > 0);
}

function loanChipsHtml(loans) {
  const chip = (key, label) => `<button class="loan-chip${String(loanShown) === String(key) ? " is-on" : ""}" data-loan-pick="${key}">${label}</button>`;
  return `<div class="loan-chips">${chip("all", "&#128202; Overview")}${loans.map((loan, position) => chip(position, `${loanIcon(loan)} ${escapeHtml(loan.name)}`)).join("")}<button class="loan-chip loan-chip-add" data-loan-add="yes">+ Add loan</button></div>`;
}

function loansOverviewHtml(settings, loans) {
  const overview = loanOverview(loans, todayText(), (loan) => { const check = loanBankCheck(loan); return check && check.paid; });
  const cards = cardsOwed(settings);
  const cardTotal = cards.reduce((sum, card) => sum + card.balance, 0);
  const owedTotal = overview.owed + cardTotal;
  const takeHome = monthlyTakeHome(settings);
  const paymentShare = takeHome ? Math.round((overview.monthlyPayments / takeHome) * 100) : null;
  const pieces = [
    ...overview.rows.filter((row) => row.status.balance > 0).map((row) => ({ name: row.loan.name, amount: row.status.balance, color: loanColor(overview.rows.indexOf(row)) })),
    ...cards.map((card) => ({ name: card.name, amount: card.balance, color: playbookCardColor(settings, card.cardKey) })),
  ];
  const hero = `<div class="tile debt-hero"><div class="small">Everything you owe</div><div class="huge-number">${formatMoney(owedTotal)}</div>
      ${owedTotal > 0 ? `<div class="debt-stack">${pieces.map((piece, position) => `<i style="width:${(piece.amount / owedTotal) * 100}%;background:${piece.color};animation-delay:${position * 0.07}s"></i>`).join("")}</div>
      <div class="debt-legend">${pieces.map((piece) => `<span><i style="background:${piece.color}"></i>${escapeHtml(piece.name)} <b>${formatMoney(Math.round(piece.amount))}</b></span>`).join("")}</div>` : `<div class="small positive">Nothing owed. &#127881;</div>`}</div>`;
  if (!loans.length) {
    return `${hero}${cardsOwedHtml(settings, cards)}<div class="tile"><div class="small">No loans yet. Add a car loan, a mortgage or any other loan to see what is still owed, when it will be paid off and how to get there sooner.</div><button data-loan-add="yes">+ Add a loan</button></div>`;
  }
  const shareTone = paymentShare === null ? "" : paymentShare <= 15 ? "positive" : paymentShare <= 30 ? "amber-text" : "negative";
  const stats = `<div class="debt-stats">
      <div><span>Loan payments</span><b>${wholeDollars(overview.monthlyPayments)}</b><em class="${shareTone}">${paymentShare === null ? "a month" : `${paymentShare}% of take-home`}</em></div>
      <div><span>Interest to come</span><b class="negative">${wholeDollars(overview.interestRemaining)}</b><em>if paid as planned</em></div>
      <div><span>Loan-free</span><b>${overview.lastPayoffDate ? monthAndYear(overview.lastPayoffDate) : "Done"}</b><em>${percentText(overview.principalPaid, overview.borrowed)} paid off</em></div></div>`;
  const rows = overview.rows.map((row, position) => {
    const paid = Math.round((row.status.principalPaid / row.loan.amount) * 100);
    const next = loanNextPayment(row.loan, todayText(), row.status.balance);
    return `<div class="debt-row" data-loan-pick="${position}" style="--tile-accent:${loanColor(position)}">
      <span class="debt-badge">${loanIcon(row.loan)}</span>
      <div class="debt-row-main"><div class="debt-row-top"><b>${escapeHtml(row.loan.name)}</b><b>${formatMoney(row.status.balance)}</b></div>
        <div class="debt-bar"><i style="width:${paid}%"></i></div>
        <div class="debt-row-sub"><span>${paid}% paid &middot; ${row.loan.annual_rate_percent}%</span><span>${next ? `next ${shortMonthDay(next.date)} &middot; ${formatMoney(next.amount)}` : "paid off"}</span></div></div>
      <span class="debt-chevron">&#8250;</span></div>`;
  }).join("");
  return `${hero}${stats}
    <div class="tile debt-list"><div class="debt-list-head"><b>Loans</b><span class="small">tap one for details</span></div>${rows}</div>
    ${cardsOwedHtml(settings, cards)}
    ${payoffTimelineHtml(overview)}
    ${overview.rows.filter((row) => row.status.balance > 0).length > 1 ? debtPlanHtml(overview) : ""}
    ${upcomingLoanPaymentsHtml(overview)}`;
}

// "$1,234" (no cents) for the small stat boxes.
function wholeDollars(amount) {
  return formatMoney(Math.round(amount)).replace(/\.00$/, "");
}

function percentText(part, whole) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%";
}

function cardsOwedHtml(settings, cards) {
  if (!cards.length) return "";
  const rows = cards.map((card) => {
    const percent = card.limit > 0 ? Math.round((card.balance / card.limit) * 1000) / 10 : null;
    const tone = percent === null ? "" : percent <= 10 ? "positive" : percent <= 30 ? "amber-text" : "negative";
    return `<div class="debt-row" style="--tile-accent:${playbookCardColor(settings, card.cardKey)}"><span class="debt-badge">&#128179;</span>
      <div class="debt-row-main"><div class="debt-row-top"><b>${escapeHtml(card.name)}</b><b>${formatMoney(card.balance)}</b></div>
        <div class="debt-bar"><i style="width:${Math.min(100, percent || 0)}%"></i></div>
        <div class="debt-row-sub"><span class="${tone}">${percent === null ? "no limit saved" : `${percent}% of the limit`}</span><span>pay in full = no interest</span></div></div></div>`;
  }).join("");
  return `<div class="tile debt-list"><div class="debt-list-head"><b>Credit cards</b><span class="small">balance today</span></div>${rows}</div>`;
}

// One bar per loan from today to its payoff date, all on the same scale.
function payoffTimelineHtml(overview) {
  const going = overview.rows.map((row, position) => ({ row, position })).filter(({ row }) => row.plan.paymentsLeft > 0);
  if (!going.length) return "";
  const longest = Math.max(...going.map(({ row }) => row.plan.paymentsLeft));
  const bars = going.sort((first, second) => first.row.plan.paymentsLeft - second.row.plan.paymentsLeft).map(({ row, position }) => `<div class="debt-time-row" style="--tile-accent:${loanColor(position)}">
      <span class="debt-time-name">${loanIcon(row.loan)} ${escapeHtml(row.loan.name)}</span>
      <div class="debt-time-track"><i style="width:${Math.max(4, (row.plan.paymentsLeft / longest) * 100)}%"></i></div>
      <span class="debt-time-end">${monthAndYear(row.plan.payoffDate)}</span></div>`).join("");
  const years = Math.round((longest / 12) * 10) / 10;
  return `<div class="tile debt-timeline"><div class="debt-list-head"><b>Payoff timeline</b><span class="small">now &rarr; ${years} yr${years === 1 ? "" : "s"}</span></div>${bars}</div>`;
}

// Pay off every loan faster: an extra amount each month, aimed by avalanche (highest rate first) or snowball (smallest first).
function debtPlanHtml(overview) {
  const live = overview.rows.filter((row) => row.status.balance > 0);
  const debts = live.map((row) => ({ balance: row.status.balance, rate: row.loan.annual_rate_percent, payment: row.loan.payment }));
  const alone = debtPayoffPlan(debts, 0, "avalanche", false);
  const plan = debtPayoffPlan(debts, debtExtraEachMonth, debtMethod, true);
  const otherMethod = debtMethod === "avalanche" ? "snowball" : "avalanche";
  const other = debtPayoffPlan(debts, debtExtraEachMonth, otherMethod, true);
  const sooner = alone.months - plan.months;
  const saved = alone.interest - plan.interest;
  const extras = [0, 50, 100, 250, 500];
  const order = plan.order.map((index, step) => `<div class="debt-order-row" style="--tile-accent:${loanColor(overview.rows.indexOf(live[index]))}">
      <span class="debt-order-step">${step + 1}</span><span>${loanIcon(live[index].loan)} ${escapeHtml(live[index].loan.name)} <em>${live[index].loan.annual_rate_percent}% &middot; ${formatMoney(Math.round(live[index].status.balance))}</em></span>
      <b>${monthsFromNowLabel(plan.payoffMonths[index])}${alone.payoffMonths[index] > plan.payoffMonths[index] ? `<em>was ${monthsFromNowLabel(alone.payoffMonths[index])}</em>` : ""}</b></div>`).join("");
  return `<div class="tile planner-card debt-plan"><div class="planner-head"><span class="planner-icon">&#127937;</span><span><b>Get debt-free sooner</b><span class="small">Extra each month on top of your usual payments</span></span></div>
    <div class="debt-chips">${extras.map((amount) => `<button class="${debtExtraEachMonth === amount ? "is-on" : ""}" data-debt-extra="${amount}">${amount ? `+${formatMoney(amount).replace(".00", "")}` : "No extra"}</button>`).join("")}<button class="${extras.includes(debtExtraEachMonth) ? "" : "is-on"}" data-debt-extra="other">${extras.includes(debtExtraEachMonth) ? "Other" : `+${formatMoney(debtExtraEachMonth).replace(".00", "")}`}</button></div>
    <div class="debt-methods"><button class="${debtMethod === "avalanche" ? "is-on" : ""}" data-debt-method="avalanche"><b>&#127956;&#65039; Avalanche</b><span>highest rate first &middot; least interest</span></button><button class="${debtMethod === "snowball" ? "is-on" : ""}" data-debt-method="snowball"><b>&#9924; Snowball</b><span>smallest first &middot; quick wins</span></button></div>
    <div class="debt-result"><div><span>Debt-free</span><b>${monthsFromNowLabel(plan.months)}</b><em>${sooner > 0 ? `${sooner} month${sooner === 1 ? "" : "s"} sooner` : "same as now"}</em></div>
      <div><span>Interest saved</span><b class="positive">${wholeDollars(Math.max(0, saved))}</b><em>vs. paying as you are</em></div></div>
    <div class="small debt-plan-note">Order to pay off: when one is gone, its payment rolls into the next.</div>
    ${order}
    <div class="small debt-plan-note">${otherMethod === "snowball" ? "Snowball" : "Avalanche"} instead: debt-free ${monthsFromNowLabel(other.months)}, ${formatMoney(Math.round(other.interest))} interest (${other.interest > plan.interest ? `${formatMoney(Math.round(other.interest - plan.interest))} more` : other.interest < plan.interest ? `${formatMoney(Math.round(plan.interest - other.interest))} less` : "the same"}). Estimates; not financial advice.</div></div>`;
}

function upcomingLoanPaymentsHtml(overview) {
  const today = todayText();
  const soon = overview.rows.flatMap((row, position) => {
    if (row.status.balance <= 0) return [];
    return loanDueDates(row.loan, 600).filter((dueDate) => dueDate > today && daysBetweenDates(today, dueDate) <= 45).map((dueDate) => ({ dueDate, row, position }));
  }).sort((first, second) => first.dueDate.localeCompare(second.dueDate));
  if (!soon.length) return "";
  return `<div class="tile debt-list"><div class="debt-list-head"><b>Coming up</b><span class="small">next 45 days</span></div>${soon.map(({ dueDate, row, position }) => `<div class="debt-soon" style="--tile-accent:${loanColor(position)}">
      <span class="debt-soon-date"><b>${shortMonthDay(dueDate).split(" ")[1]}</b>${shortMonthDay(dueDate).split(" ")[0]}</span><span>${loanIcon(row.loan)} ${escapeHtml(row.loan.name)}<em>in ${daysBetweenDates(today, dueDate)} days</em></span><b>${formatMoney(row.loan.payment)}</b></div>`).join("")}</div>`;
}

// A small picture of the balance from the start to payoff, with today marked (and the faster path when paying extra).
function loanBalanceChartHtml(loan, status, color, fasterPath) {
  const path = loanBalancePath(loan);
  const width = 320;
  const height = 110;
  const lastIndex = Math.max(path.length - 1, (fasterPath ? status.paymentsMade + fasterPath.length - 1 : 0), 1);
  const point = (index, balance) => `${((index / lastIndex) * width).toFixed(1)},${(height - (balance / loan.amount) * height).toFixed(1)}`;
  const line = path.map((balance, index) => point(index, balance)).join(" ");
  const todayIndex = Math.min(status.paymentsMade, path.length - 1);
  const todayX = (todayIndex / lastIndex) * width;
  const faster = fasterPath ? fasterPath.map((balance, step) => point(status.paymentsMade + step, balance)).join(" ") : "";
  return `<div class="tile debt-chart" style="--tile-accent:${color}"><div class="debt-list-head"><b>Balance over time</b><span class="small">${fasterPath ? "dashed = with extra" : "today is marked"}</span></div>
    <svg viewBox="-2 -6 ${width + 4} ${height + 12}" preserveAspectRatio="none" class="debt-chart-svg">
      <defs><linearGradient id="debt-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0.35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <polygon points="0,${height} ${line} ${width},${height}" fill="url(#debt-fill)"/>
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      ${faster ? `<polyline points="${faster}" fill="none" stroke="#7fe3bb" stroke-width="2.5" stroke-dasharray="6 5" vector-effect="non-scaling-stroke"/>` : ""}
      <line x1="${todayX}" y1="-6" x2="${todayX}" y2="${height}" stroke="rgba(255,255,255,0.7)" stroke-width="1.5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>
      <circle cx="${todayX}" cy="${height - (status.balance / loan.amount) * height}" r="4" fill="#fff"/></svg>
    <div class="debt-chart-axis"><span>${monthAndYear(loan.first_payment_date)}</span><span>Today &middot; ${formatMoney(Math.round(status.balance))}</span><span>${formatMoney(0)}</span></div></div>`;
}

function loanDetailHtml(loan, position, fasterPath) {
  const { check, status } = loanStatusNow(loan);
  const baseline = loanPayoffPlan(loan, status.balance, status.dueCount);
  const totalPayments = status.paymentsMade + baseline.paymentsLeft;
  const percentPaid = Math.round((status.principalPaid / loan.amount) * 100);
  const principalShare = status.totalPaid > 0 ? Math.round((status.principalPaid / status.totalPaid) * 100) : 0;
  const next = loanNextPayment(loan, todayText(), status.balance);
  const color = loanColor(position);
  const nextInterestShare = next ? Math.round((next.interest / next.amount) * 100) : 0;
  return `<div class="tile debt-hero" style="--accent:${color}"><div class="debt-hero-top"><span class="debt-badge">${loanIcon(loan)}</span><div><div class="small">${escapeHtml(loan.name)} &middot; still owed</div><div class="huge-number">${formatMoney(status.balance)}</div></div></div>
      <div class="debt-bar is-big"><i style="width:${percentPaid}%;background:${color}"></i></div>
      <div class="small">${percentPaid}% of the ${formatMoney(loan.amount)} loan paid off</div>
      <div class="debt-pills"><span>&#128200; ${loan.annual_rate_percent}%</span><span>&#128184; ${formatMoney(loan.payment)}/mo</span><span>&#127937; ${loanPayoffText(baseline)}</span></div>
      ${status.missedPayments ? `<div class="small negative">⚠ ${status.missedPayments} payment${status.missedPayments === 1 ? "" : "s"} not found in your bank, so not counted</div>` : ""}</div>
    ${next ? `<div class="tile debt-next"><div class="debt-list-head"><b>Next payment</b><span class="small">${shortMonthDay(next.date)} &middot; in ${daysBetweenDates(todayText(), next.date)} days</span></div>
      <div class="big-number">${formatMoney(next.amount)}</div>
      <div class="split-bar"><span class="split-loan" style="width:${100 - nextInterestShare}%"></span><span class="split-interest" style="width:${nextInterestShare}%"></span></div>
      <div class="tile-row small"><span><span class="dot dot-loan"></span>To the loan</span><span>${formatMoney(next.principal)}</span></div>
      <div class="tile-row small"><span><span class="dot dot-interest"></span>To interest</span><span>${formatMoney(next.interest)}</span></div></div>` : ""}
    ${loanBalanceChartHtml(loan, status, color, fasterPath)}
    <div class="debt-stats">
      <div><span>Payments left</span><b>${baseline.paymentsLeft}</b><em>of ${totalPayments}</em></div>
      <div><span>Interest to come</span><b class="negative">${wholeDollars(baseline.interestRemaining)}</b><em>about</em></div>
      <div><span>Interest a day</span><b>${formatMoney((status.balance * loan.annual_rate_percent) / 36500)}</b><em>on today's balance</em></div></div>
    <div class="tile car-tile"><div class="small">Paid so far</div><div class="big-number">${formatMoney(status.totalPaid)}</div>
      <div class="split-bar"><span class="split-loan" style="width:${principalShare}%"></span><span class="split-interest" style="width:${100 - principalShare}%"></span></div>
      <div class="tile-row small"><span><span class="dot dot-loan"></span>Went to the loan</span><span>${formatMoney(status.principalPaid)}</span></div>
      <div class="tile-row small"><span><span class="dot dot-interest"></span>Went to interest</span><span>${formatMoney(status.interestPaid)}</span></div>
      <div class="small">${status.paymentsMade} of ${totalPayments} payments made</div></div>
    ${baseline.waivedPayment ? `<div class="tile result-hero"><div class="tile-row"><b>Last payment waived</b><b>${formatMoney(baseline.waivedPayment.amount)} off</b></div>
      <div class="small">${escapeHtml(baseline.waivedPayment.reason)}. The ${monthAndYear(baseline.waivedPayment.date)} payment is null.</div></div>` : ""}
    <div class="tile car-tile"><b>Loan facts</b>
      <div class="facts-grid">
        <div><span class="fact-icon">${loanIcon(loan)}</span><b>${formatMoney(loan.amount)}</b><span class="small">Loan amount</span></div>
        <div><span class="fact-icon">&#128200;</span><b>${loan.annual_rate_percent}%</b><span class="small">Rate</span></div>
        <div><span class="fact-icon">&#128197;</span><b>${totalPayments}</b><span class="small">Payments</span></div>
        <div><span class="fact-icon">&#128184;</span><b>${formatMoney(status.interestPaid + baseline.interestRemaining)}</b><span class="small">Total interest</span></div>
      </div></div>
    ${loanBankCheckHtml(loan, check)}
    <button class="debt-edit" data-loan-edit="${position}">&#9998;&#65039; Edit this loan</button>`;
}

// Quick amounts for the Pay it off faster card on one loan.
function loanExtraChipsHtml(loan) {
  const monthly = Number(document.getElementById("car-extra-monthly").value) || 0;
  const lump = Number(document.getElementById("car-extra-now").value) || 0;
  const roundTo = Math.ceil((loan.payment + 1) / 50) * 50;
  const chips = [["monthly", 50, "+$50/mo"], ["monthly", 100, "+$100/mo"], ["monthly", 250, "+$250/mo"], ["monthly", Math.round((roundTo - loan.payment) * 100) / 100, `Round up to ${formatMoney(roundTo).replace(".00", "")}`], ["now", 500, "$500 now"], ["now", 1000, "$1,000 now"]];
  return chips.map(([field, amount, label]) => `<button class="${(field === "monthly" ? monthly : lump) === amount ? "is-on" : ""}" data-loan-extra="${field}:${amount}">${label}</button>`).join("") + (monthly || lump ? `<button data-loan-extra="clear">Clear</button>` : "");
}

function showLoansPage(settings) {
  const loans = loansOf(settings);
  const summary = document.getElementById("car-summary");
  const extraCard = document.getElementById("car-extra-card");
  const resultBox = document.getElementById("car-extra-result");
  if (loanShown !== "all" && !loans[loanShown]) loanShown = "all";
  if (loanShown === "all") {
    summary.innerHTML = `${loanChipsHtml(loans)}${loansOverviewHtml(settings, loans)}`;
    extraCard.hidden = true;
    resultBox.innerHTML = "";
    return;
  }
  // One loan, plus what paying extra would do to it.
  const loan = loans[loanShown];
  const { status } = loanStatusNow(loan);
  const baseline = loanPayoffPlan(loan, status.balance, status.dueCount);
  const lumpSum = parseFloat(document.getElementById("car-extra-now").value) || 0;
  const extraEachMonth = parseFloat(document.getElementById("car-extra-monthly").value) || 0;
  const paysExtra = (lumpSum > 0 || extraEachMonth > 0) && status.balance > 0;
  const plan = paysExtra ? loanPayoffPlan(loan, status.balance, status.dueCount, lumpSum, extraEachMonth) : null;
  let fasterPath = null;
  if (paysExtra) {
    fasterPath = [status.balance];
    let balance = Math.max(0, status.balance - lumpSum);
    fasterPath.push(balance);
    while (balance > 0 && fasterPath.length < 600) {
      const interest = Math.round(balance * loan.annual_rate_percent / 12) / 100;
      balance = Math.max(0, Math.round((balance - (Math.min(loan.payment + extraEachMonth, balance + interest) - interest)) * 100) / 100);
      fasterPath.push(balance);
    }
  }
  summary.innerHTML = `${loanChipsHtml(loans)}${loanDetailHtml(loan, loanShown, fasterPath)}`;
  extraCard.hidden = status.balance <= 0;
  document.getElementById("car-extra-chips").innerHTML = loanExtraChipsHtml(loan);
  if (!paysExtra) { resultBox.innerHTML = ""; return; }
  const monthsSaved = baseline.paymentsLeft - plan.paymentsLeft;
  resultBox.innerHTML = `<div class="tile result-hero debt-faster"><div class="debt-result">
      <div><span>Paid off</span><b>${plan.paymentsLeft === 0 ? "Now" : monthAndYear(plan.payoffDate)}</b><em>${monthsSaved > 0 ? `${monthsSaved} month${monthsSaved === 1 ? "" : "s"} sooner` : "same month"}</em></div>
      <div><span>Interest saved</span><b class="positive">${wholeDollars(baseline.interestRemaining - plan.interestRemaining)}</b><em>of ${wholeDollars(baseline.interestRemaining)}</em></div></div>
    <div class="result-rows"><div class="tile-row small"><span>Owed after extra</span><span>${formatMoney(Math.max(0, status.balance - lumpSum))}</span></div>
    <div class="tile-row small"><span>Payments left</span><span>${plan.paymentsLeft} (${monthsSaved} fewer)</span></div>
    <div class="tile-row small"><span>Interest still to come</span><span>${formatMoney(plan.interestRemaining)}</span></div></div>
    <div class="small">Before paying extra, check your lender applies it to the principal and has no prepayment fee. Not financial advice.</div></div>`;
}

// The add / edit sheet. position null = a new loan.
function openLoanEditor(position) {
  const settings = loadSettings();
  if (!settings) return;
  const existing = position === null ? {} : loansOf(settings)[position];
  if (!existing) return;
  const values = { name: existing.name || "", kind: existing.kind || "car", amount: existing.amount ?? "", rate: existing.annual_rate_percent ?? "", payment: existing.payment ?? "", first: existing.first_payment_date || "", words: (existing.payment_text_contains || []).join(", ") };
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor";
  let errorText = "";
  const input = (id, label, field, extra = "") => `<div class="filter-label">${label}</div><input id="${id}" value="${escapeHtml(values[field])}" ${extra}>`;
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question">${position === null ? "Add a loan" : "Edit " + escapeHtml(existing.name)}</div>
      <div class="filter-label">Type</div>
      <div class="choice-list">${Object.entries(LOAN_KINDS).map(([kind, [label, icon]]) => `<button class="choice-button${values.kind === kind ? " is-current" : ""}" data-loan-kind="${kind}" style="--dot:var(--accent)"><b>${icon} ${label}</b></button>`).join("")}</div>
      ${input("loan-edit-name", "Name", "name", 'autocomplete="off"')}
      ${input("loan-edit-amount", "Amount borrowed ($)", "amount", 'inputmode="decimal"')}
      ${input("loan-edit-rate", "Yearly interest rate (%)", "rate", 'inputmode="decimal"')}
      ${input("loan-edit-payment", "Monthly payment ($)", "payment", 'inputmode="decimal"')}
      ${input("loan-edit-first", "First payment date", "first", 'type="date"')}
      <div class="filter-label">Bank text of your payment <span class="small">(optional, commas)</span></div><input id="loan-edit-words" value="${escapeHtml(values.words)}" placeholder="like: zelle, jane" autocomplete="off" autocapitalize="off">
      <div class="small loan-hint">With this, the loan counts a payment only when a checking charge with all these words posts near its due date.</div>
      ${errorText ? `<div class="editor-error">${escapeHtml(errorText)}</div>` : ""}
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-loan-save><b>Save</b></button>${position === null ? "" : `<button class="choice-button is-wide" data-loan-remove><b>Remove this loan</b></button>`}<button class="choice-button is-wide" data-loan-cancel><b>Cancel</b></button></div></div>`;
  };
  const readFields = () => {
    for (const [field, id] of [["name", "loan-edit-name"], ["amount", "loan-edit-amount"], ["rate", "loan-edit-rate"], ["payment", "loan-edit-payment"], ["first", "loan-edit-first"], ["words", "loan-edit-words"]]) {
      const box = cover.querySelector("#" + id);
      if (box) values[field] = box.value;
    }
  };
  draw();
  cover.addEventListener("click", (event) => {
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
      if (!confirm(`Remove ${existing.name}?`)) return;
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

document.addEventListener("click", async (event) => {
  const debtExtra = event.target.closest("[data-debt-extra]");
  const method = event.target.closest("[data-debt-method]");
  const loanExtra = event.target.closest("[data-loan-extra]");
  if (!debtExtra && !method && !loanExtra) return;
  const settings = loadSettings();
  if (!settings) return;
  if (debtExtra) {
    if (debtExtra.dataset.debtExtra === "other") {
      openSetupItemSheet({ title: "Extra each month", icon: "&#127937;", accent: "#7fe3bb", saveLabel: "Try it",
        fields: [{ id: "amount", label: "Extra on top of your usual loan payments ($)", isMoney: true, value: debtExtraEachMonth }],
        save: (values) => { debtExtraEachMonth = Math.max(0, Math.round(values.amount || 0)); } },
      () => { showLoansPage(loadSettings()); showToast(`Planning +${formatMoney(debtExtraEachMonth)} a month.`); });
      return;
    }
    debtExtraEachMonth = Number(debtExtra.dataset.debtExtra);
    showLoansPage(settings);
    showToast(debtExtraEachMonth ? `Planning +${formatMoney(debtExtraEachMonth)} a month.` : "No extra: paying as you are.");
    return;
  }
  if (method) {
    debtMethod = method.dataset.debtMethod;
    showLoansPage(settings);
    showToast(debtMethod === "avalanche" ? "Avalanche: highest rate first." : "Snowball: smallest balance first.");
    return;
  }
  const [field, amount] = loanExtra.dataset.loanExtra.split(":");
  if (field === "clear") { document.getElementById("car-extra-now").value = ""; document.getElementById("car-extra-monthly").value = ""; }
  else document.getElementById(field === "now" ? "car-extra-now" : "car-extra-monthly").value = amount;
  showLoansPage(settings);
  showToast(field === "clear" ? "Extra cleared." : field === "now" ? `Trying ${formatMoney(Number(amount))} paid now.` : `Trying +${formatMoney(Number(amount))} a month.`);
});

document.addEventListener("click", (event) => {
  const pick = event.target.closest("[data-loan-pick]");
  const add = event.target.closest("[data-loan-add]");
  const edit = event.target.closest("[data-loan-edit]");
  if (!pick && !add && !edit) return;
  if (add) { openLoanEditor(null); return; }
  if (edit) { openLoanEditor(Number(edit.dataset.loanEdit)); return; }
  loanShown = pick.dataset.loanPick === "all" ? "all" : Number(pick.dataset.loanPick);
  document.getElementById("car-extra-now").value = "";
  document.getElementById("car-extra-monthly").value = "";
  const settings = loadSettings();
  if (settings) showLoansPage(settings);
});
