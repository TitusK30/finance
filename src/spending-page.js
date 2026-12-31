// The Spending page, plus the phone's saved copy of your transactions.
// Transactions are kept on this phone only, apart from your settings.

const TRANSACTIONS_KEY = "finance_os_transactions";
const BILL_MARKS_KEY = "finance_os_bill_marks";
let spendingMonthShown = null;
let earnedTileOpen = false; // stays open after adding or removing a typed paycheck

function loadTransactionStore() {
  try {
    return JSON.parse(localStorage.getItem(TRANSACTIONS_KEY)) || emptyTransactionStore();
  } catch (error) {
    return emptyTransactionStore();
  }
}

// History is kept for good. Only if the phone's storage for the app is full does the oldest month go, one at a time,
// so new charges always save.
function saveTransactionStore(store) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      localStorage.setItem(TRANSACTIONS_KEY, JSON.stringify(store));
      return;
    } catch (error) {
      const months = [...new Set(Object.values(store.transactions).map((charge) => charge.date.slice(0, 7)))].sort();
      if (months.length < 2) return;
      for (const [transactionId, charge] of Object.entries(store.transactions)) if (charge.date.startsWith(months[0])) delete store.transactions[transactionId];
    }
  }
}

// Ask the phone to treat the app's saved data as something to keep, not a cache it may clear when space runs low.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// Charges you marked as bills by hand ("merchant|amount"), kept on this phone.
function loadBillMarks() {
  try {
    return JSON.parse(localStorage.getItem(BILL_MARKS_KEY)) || [];
  } catch (error) {
    return [];
  }
}

function saveBillMarks(marks) {
  try {
    localStorage.setItem(BILL_MARKS_KEY, JSON.stringify(marks));
  } catch (error) {
    // Storage full: skip.
  }
}

// Card name if this account is one of your tracked cards, otherwise the bank's name for the account.
function cardNameForAccount(settings, store, accountId) {
  const account = store.accounts[accountId];
  if (!account) return "";
  const cardKey = Object.keys(settings.credit_cards).find((key) => (settings.card_masks || {})[key] === account.mask && account.type === "credit");
  return cardKey ? settings.credit_cards[cardKey].display_name : account.name;
}

function chargeRowHtml(settings, store, charge, markButton = "") {
  const pendingTag = charge.pending ? ` <span class="pending-tag">pending</span>` : "";
  const splitTag = (charge.is_split_part ? ` <span class="pending-tag split-tag">split</span>` : "")
    + (charge.pending_amount != null && !charge.pending ? ` <span class="pending-tag info-tag">was ${formatMoney(charge.pending_amount)}</span>` : "")
    + (charge.refunded ? ` <span class="pending-tag good-tag">${formatMoney(charge.refunded)} back</span>` : "")
    + (charge.refund_of ? ` <span class="pending-tag good-tag">refund</span>` : "")
    + (charge.payback_share ? ` <span class="pending-tag good-tag">${formatMoney(charge.payback_share)} ${charge.payback_settled ? "paid back" : "owed to you"}</span>` : "");
  const cardName = cardNameForAccount(settings, store, charge.account_id);
  const { note, tags } = chargeNoteOf(charge);
  const noteLine = note || tags.length ? `<span class="charge-note">&#128221; ${escapeHtml([note, ...tags.map((tag) => "#" + tag)].filter(Boolean).join(" "))}</span>` : "";
  const logoBadge = logoBadgeHtml(merchantName(charge), charge.logo_url, "", "logo-large");
  const dateText = logoBadge ? new Date(charge.date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) + " \u00b7 " : "";
  return openRowHtml(logoBadge || dateBadgeHtml(charge.date), escapeHtml(merchantName(charge)), dateText + escapeHtml(cardName) + pendingTag + splitTag + noteLine, formatMoney(charge.amount) + markButton, ` class="open-row charge-row" data-charge-id="${charge.transaction_id}"`);
}

// A small rounded badge: short month on top, the day number under it.
function dateBadgeHtml(dateText) {
  const date = new Date(dateText + "T00:00:00Z");
  return badgeHtml(date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), date.getUTCDate());
}
function badgeHtml(topText, bigText) {
  return `<div class="date-badge"><span>${topText}</span><b>${bigText}</b></div>`;
}

// One row inside an opened Spending block: badge, name with a muted line under it, amount on the right.
function openRowHtml(badge, title, subtitle, amountHtml, rowAttributes = ` class="open-row"`, belowHtml = "") {
  return `<div${rowAttributes}>${badge}<div class="open-row-text"><div class="open-row-title">${title}</div>${subtitle ? `<div class="open-row-sub">${subtitle}</div>` : ""}${belowHtml}</div><div class="open-row-amount">${amountHtml}</div></div>`;
}

function monthLabel(yearMonth) {
  return new Date(yearMonth + "-01T00:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

// One color per spending category, used for the tile edge and its bar.
const CATEGORY_COLORS = { GROCERIES: "var(--c-4ade80)", AMAZON: "var(--c-fb923c)", TOLLS: "var(--c-2dd4bf)", FOOD_AND_DRINK: "var(--c-f87171)", GENERAL_MERCHANDISE: "var(--c-a78bfa)", TRANSPORTATION: "var(--c-5aa2ff)", TRAVEL: "var(--c-22d3ee)", ENTERTAINMENT: "var(--c-f472b6)", RENT_AND_UTILITIES: "var(--c-fbbf24)", GENERAL_SERVICES: "var(--c-818cf8)", PERSONAL_CARE: "var(--c-fb7185)", MEDICAL: "var(--c-ef4444)", BANK_FEES: "var(--c-9ca3af)", OTHER: "var(--c-d4a574)" };

// Charges that are not bills, with refill-style subscription charges (the toll tag) moved to the Tolls category.
function nonBillCharges(settings, store, billMatches) {
  const refillBills = recurringBills(settings).filter((bill) => bill.anyDay);
  return spendingCharges(store).filter((charge) => !billMatches.billCharges[charge.transaction_id])
    .map((charge) => refillBills.some((bill) => textMatches(bill, charge)) ? { ...charge, category: "TOLLS" } : charge);
}

// Paydays still ahead (after today) in the current month, each worth your usual bank pay deposit (no overtime).
function paydaysAhead(settings, store, yearMonth) {
  const usualPay = usualPayDeposit(store, settings) ?? settings.paycheck.usual_take_home_amount;
  const result = { count: 0, amount: 0, usualPay, known: Boolean(settings.paycheck) && yearMonth === todayText().slice(0, 7) };
  if (!result.known) return result;
  const lastDayOfMonth = new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
  const typedPay = expectedPaychecks(store, settings, todayText());
  const paidEarly = [...paidEarlyPaydays(store, settings, todayText()), ...typedPay.replacedPaydays];
  for (const typed of typedPay.list) if (typed.date.startsWith(yearMonth)) { result.count++; result.amount += typed.amount; }
  for (let day = Number(todayText().slice(8, 10)) + 1; day <= lastDayOfMonth; day++) {
    const dateText = `${yearMonth}-${String(day).padStart(2, "0")}`;
    if (isPaydayOn(settings.paycheck, dateText) && !paidEarly.includes(dateText)) { result.count++; result.amount += (settings.paycheck.one_time_amount_overrides || {})[dateText] ?? usualPay; }
    for (const other of settings.other_paychecks || []) if (isPaydayOn(other, dateText)) { result.count++; result.amount += other.usual_take_home_amount; }
  }
  return result;
}

// Home: this month at a glance. Earned and expected pay against everything spent plus bills still to pay.
// Bills and subscriptions due and not charged yet, plus the ones still to come later this month, soonest first.
function billsStillToPay(billMatches, yearMonth) {
  const month = billMatches.byMonth[yearMonth] || {};
  return [...(month.unseen || []), ...(month.upcoming || [])].sort((first, second) => first.expected.localeCompare(second.expected));
}

// The numbers behind the tile, folded away: a few short rows, each with its pieces in a quiet line underneath.
// rows = [label, note, amount, look] where look is "total" (a line above) or "aside" (quiet).
function outlookMathHtml(rows) {
  const rowHtml = ([label, note, amount, look]) => `<div class="math-row${look ? " is-" + look : ""}"><span>${label}${note ? `<small>${note}</small>` : ""}</span><b>${amount}</b></div>`;
  return `<details class="outlook-math"><summary>How it adds up</summary><div class="math-rows">${rows.map(rowHtml).join("")}</div></details>`;
}
function expectedPayRow(earnedSoFar, ahead, estimatedEarned, money) {
  const note = ahead.known ? `${money(earnedSoFar)} so far + ${money(ahead.amount)} from ${ahead.count} more payday${ahead.count === 1 ? "" : "s"}` : `${money(earnedSoFar)} so far`;
  return ["Expected pay", note, money(estimatedEarned)];
}

const OUTLOOK_OPEN_KEY = "finance_outlook_open"; // remembers whether the Left to spend tile is open

// Left to spend this month: on Home and at the top of the Budget tab (the same tile, kept in step).
function showMonthOutlook(settings) {
  document.getElementById("month-outlook").innerHTML = monthOutlookHtml(settings);
  const budgetLeft = document.getElementById("budget-left");
  if (budgetLeft && budgetMonthOnScreen() === todayText().slice(0, 7)) budgetLeft.innerHTML = monthOutlookHtml(settings);
}

function monthOutlookHtml(settings) {
  const store = loadTransactionStore();
  const yearMonth = todayText().slice(0, 7);
  if (spendingCharges(store).length === 0) return hasRelay()
    ? `<div class="tile small">Left to spend fills in after your next refresh.</div>`
    : `<div class="tile empty-start"><span class="empty-start-icon">&#128181;</span><b>See what is left to spend</b><span>Link your bank and this shows what is left this month after bills.</span><button class="add-dashed" data-setup-open="relay">+ Connect my bank</button></div>`;
  const billMatches = matchBills(settings, store, loadBillMarks(), todayText());
  // The same sum as Total spent on Spending: transfers and savings are never in it.
  const { everythingElse, billsTotal: billsCharged } = monthSpendingTotals(store, nonBillCharges(settings, store, billMatches), billMatches.billCharges, yearMonth);
  const billsUnpaid = billsStillToPay(billMatches, yearMonth).reduce((sum, bill) => sum + bill.amount, 0);
  const earnedSoFar = earnedInMonth(store, yearMonth, settings).total;
  const ahead = paydaysAhead(settings, store, yearMonth);
  const money = (amount) => formatMoney(Math.round(amount * 100) / 100);
  const estimatedEarned = earnedSoFar + ahead.amount;
  const estimatedSpent = everythingElse + billsCharged + billsUnpaid;
  // Optional: what you want to save this month (settings.save_this_month = { month, amount }); it comes off Left to spend.
  // A new month starts back at $0 (net zero).
  const savePlan = settings.save_this_month || {};
  const savingAmount = savePlan.month === yearMonth ? savePlan.amount || 0 : 0;
  const left = estimatedEarned - estimatedSpent - savingAmount;
  const scale = Math.max(estimatedEarned, estimatedSpent, 1);
  const percent = (amount) => Math.max(0, Math.min(100, (amount / scale) * 100));
  const shareOfEarned = (amount) => estimatedEarned > 0 ? `${Math.round((Math.max(amount, 0) / estimatedEarned) * 100)}% of pay` : "";
  const today = Number(todayText().slice(8, 10));
  const [year, monthNumber] = yearMonth.split("-").map(Number);
  const daysLeft = new Date(year, monthNumber, 0).getDate() - today + 1;
  const perDayLine = left > 0 ? `<div class="outlook-per-day">About <b>${money(left / daysLeft)}</b> a day for the ${daysLeft} day${daysLeft === 1 ? "" : "s"} left</div>` : `<div class="outlook-per-day negative">Over by ${money(-left)} this month</div>`;
  const segments = `<div class="outlook-bar">
      <div class="seg seg-else" style="width:${percent(everythingElse)}%"></div><div class="seg seg-bills" style="width:${percent(billsCharged)}%"></div>
      <div class="seg seg-unpaid" style="width:${percent(billsUnpaid)}%"></div>${savingAmount > 0 ? `<div class="seg seg-save" style="width:${percent(savingAmount)}%"></div>` : ""}<div class="seg seg-left" style="width:${percent(left)}%"></div></div>`;
  const legend = (className, label, amount) => `<div class="outlook-legend-item"><span class="dot ${className}"></span><span class="outlook-legend-label">${label}</span><b>${money(amount)}</b><span class="outlook-legend-share">${shareOfEarned(amount)}</span></div>`;
  const isOpen = localStorage.getItem(OUTLOOK_OPEN_KEY) === "yes";
  // Two ways to read the month: Break even (pay minus everything going out) or Budget (your budgets minus what you spent).
  const budgetLimits = { ...budgetsForMonth(settings, yearMonth) };
  for (const extra of oneTimeBudgetsFor(settings, yearMonth)) budgetLimits[extra.category] = (budgetLimits[extra.category] || 0) + extra.amount;
  const budgetTotal = Object.values(budgetLimits).reduce((sum, limit) => sum + (limit > 0 ? limit : 0), 0);
  const mode = budgetTotal > 0 && localStorage.getItem(OUTLOOK_MODE_KEY) === "budget" ? "budget" : "even";
  const modeSwitch = budgetTotal > 0 ? `<div class="outlook-mode" role="group" aria-label="How to count what is left">${[["even", "Break even"], ["budget", "Budget"]].map(([value, label]) => `<button class="${mode === value ? "is-on" : ""}" data-outlook-mode="${value}" aria-pressed="${mode === value}">${label}</button>`).join("")}</div>` : "";
  if (mode === "budget") return budgetOutlookHtml({ budgetTotal, everythingElse, billsCharged, billsUnpaid, earnedSoFar, ahead, estimatedEarned, daysLeft, isOpen, modeSwitch, money });
  // Tap the tile to open or close it. Closed, it shows just the number left and a thin version of the bar.
  return `<details class="tile outlook-tile ${left >= 0 ? "outlook-good" : "outlook-over"}"${isOpen ? " open" : ""}>
    <summary><div class="outlook-head"><div><div class="small">Left to break even in ${monthLabel(todayText().slice(0, 7)).split(" ")[0]}</div>
      <div class="huge-number ${left >= 0 ? "positive" : "negative"}">${moneyHtml(Math.round(left * 100) / 100)}</div></div><span class="outlook-chevron">&#8250;</span></div>
      ${modeSwitch}<div class="outlook-mini">${segments}</div></summary>
    <div class="outlook-body">
    ${perDayLine}
    <div class="outlook-save"><span>Save this month</span><div class="outlook-save-chips">${[0, 100, 250, 500].map((amount) => `<button class="${amount === savingAmount ? "is-on" : ""}" data-outlook-save="${amount}">${amount ? "$" + amount : "Net $0"}</button>`).join("")}<button class="${[0, 100, 250, 500].includes(savingAmount) ? "" : "is-on"}" data-outlook-save="other">${[0, 100, 250, 500].includes(savingAmount) ? "Other" : "$" + Math.round(savingAmount).toLocaleString("en-US")}</button></div></div>
    ${segments}
    <div class="outlook-legend">
      ${legend("dot-else", "Spent", everythingElse)}${legend("dot-bills", "Bills paid", billsCharged)}
      ${legend("dot-unpaid", "Bills to pay", billsUnpaid)}${legend("dot-left", "Left", Math.max(left, 0))}
    </div>
    ${outlookMathHtml([
      expectedPayRow(earnedSoFar, ahead, estimatedEarned, money),
      ["Expected out", `${money(everythingElse)} spent + ${money(billsCharged)} bills paid + ${money(billsUnpaid)} still due`, "&minus;" + money(estimatedSpent)],
      ...(savingAmount > 0 ? [["Set aside to save", "", "&minus;" + money(savingAmount)]] : []),
      ["Left to spend", "", `<span class="${left >= 0 ? "positive" : "negative"}">${money(left)}</span>`, "total"],
    ])}
    </div></div></details>`;
}
// Budget view of the same tile. Planned for the month = your budgets + the bills, subscriptions and expenses expected this month
// (what was charged, plus what is still to come: a charge that arrives at a new price replaces the expected amount,
// and one that never comes drops out). Left = your budgets minus what you spent outside of bills, so every bar piece adds up to the plan.
function budgetOutlookHtml({ budgetTotal, everythingElse, billsCharged, billsUnpaid, earnedSoFar, ahead, estimatedEarned, daysLeft, isOpen, modeSwitch, money }) {
  const billsExpected = billsCharged + billsUnpaid;
  const planned = budgetTotal + billsExpected;
  const spentSoFar = everythingElse + billsCharged;
  const left = budgetTotal - everythingElse;
  const scale = Math.max(planned, spentSoFar, 1);
  const percent = (amount) => Math.max(0, Math.min(100, (amount / scale) * 100));
  const share = (amount) => `${Math.round((Math.max(amount, 0) / Math.max(planned, 1)) * 100)}% of plan`;
  const segments = `<div class="outlook-bar"><div class="seg seg-else" style="width:${percent(everythingElse)}%"></div><div class="seg seg-bills" style="width:${percent(billsCharged)}%"></div>
      <div class="seg seg-unpaid" style="width:${percent(billsUnpaid)}%"></div><div class="seg seg-left" style="width:${percent(left)}%"></div></div>`;
  const legend = (className, label, amount) => `<div class="outlook-legend-item"><span class="dot ${className}"></span><span class="outlook-legend-label">${label}</span><b>${money(amount)}</b><span class="outlook-legend-share">${share(amount)}</span></div>`;
  const perDayLine = left > 0 ? `<div class="outlook-per-day">About <b>${money(left / daysLeft)}</b> a day to spend for the ${daysLeft} day${daysLeft === 1 ? "" : "s"} left</div>` : `<div class="outlook-per-day negative">Over your plan by ${money(-left)} this month</div>`;
  return `<details class="tile outlook-tile ${left >= 0 ? "outlook-good" : "outlook-over"}"${isOpen ? " open" : ""}>
    <summary><div class="outlook-head"><div><div class="small">Left in your ${monthLabel(todayText().slice(0, 7)).split(" ")[0]} budget</div>
      <div class="huge-number ${left >= 0 ? "positive" : "negative"}">${moneyHtml(Math.round(left * 100) / 100)}</div></div><span class="outlook-chevron">&#8250;</span></div>
      ${modeSwitch}<div class="outlook-mini">${segments}</div></summary>
    <div class="outlook-body">${perDayLine}${segments}
    <div class="outlook-legend">
      ${legend("dot-else", "Spent", everythingElse)}${legend("dot-bills", "Bills paid", billsCharged)}
      ${legend("dot-unpaid", "Bills to pay", billsUnpaid)}${legend("dot-left", "Left", Math.max(left, 0))}
    </div>
    ${outlookMathHtml([
      expectedPayRow(earnedSoFar, ahead, estimatedEarned, money),
      ["Planned out", `${money(budgetTotal)} budgets + ${money(billsExpected)} bills and subs`, "&minus;" + money(planned)],
      ["Spent so far", `${money(everythingElse)} spending + ${money(billsCharged)} bills paid`, "&minus;" + money(spentSoFar)],
      ["Bills still to pay", "", "&minus;" + money(billsUnpaid)],
      ["Left in your budget", "", `<span class="${left >= 0 ? "positive" : "negative"}">${money(left)}</span>`, "total"],
      ["Expected to keep", "pay minus plan", money(estimatedEarned - planned), "aside"],
    ])}
    </div></div></details>`;
}
const OUTLOOK_MODE_KEY = "finance_outlook_mode"; // "budget" or "even", this phone only
document.addEventListener("click", (event) => {
  const modeButton = event.target.closest("[data-outlook-mode]");
  if (!modeButton) return;
  event.preventDefault(); // inside the tile's summary: switch the view, don't fold the tile
  localStorage.setItem(OUTLOOK_MODE_KEY, modeButton.dataset.outlookMode);
  showMonthOutlook(loadSettings());
  showToast(modeButton.dataset.outlookMode === "budget" ? "Showing what is left in your budgets." : "Showing what is left to break even.");
});
document.addEventListener("toggle", (event) => { if (event.target.classList && event.target.classList.contains("outlook-tile")) localStorage.setItem(OUTLOOK_OPEN_KEY, event.target.open ? "yes" : "no"); }, true);

// Save-this-month chips on the Left to spend tile: pick an amount and Left to spend adjusts; "Other" types any amount.
function setSaveThisMonth(amount) {
  const settings = loadSettings();
  settings.save_this_month = { month: todayText().slice(0, 7), amount };
  saveSettings(settings);
  showMonthOutlook(settings);
  showToast(amount > 0 ? `Saving ${formatMoney(amount)} this month: Left to spend updated.` : "Back to net $0: nothing set aside.");
}

document.addEventListener("click", (event) => {
  const saveChip = event.target.closest("[data-outlook-save]");
  if (!saveChip) return;
  event.preventDefault();
  if (saveChip.dataset.outlookSave !== "other") { setSaveThisMonth(Number(saveChip.dataset.outlookSave)); return; }
  const settings = loadSettings();
  const current = (settings.save_this_month || {}).month === todayText().slice(0, 7) ? settings.save_this_month.amount : "";
  openSetupItemSheet({
    title: "Save this month", icon: "&#128176;", accent: "var(--c-a78bfa)", saveLabel: "Set",
    fields: [{ id: "amount", label: "Amount to set aside this month ($, empty for net $0)", isMoney: true, placeholder: "for example 300", value: current || "" }],
    save: (values) => {
      if (!Number.isNaN(values.amount) && values.amount < 0) return "Type an amount of 0 or more.";
      setSaveThisMonth(Number.isNaN(values.amount) ? 0 : Math.round(values.amount * 100) / 100);
    },
  }, () => {});
});

const REVIEW_HIDDEN_KEY = "finance_review_hidden_month"; // swipe the card away to hide it until next month (this phone only)

// ---- Month in review (Home, the first 7 days of a month): last month's earned, spent and net, the best and worst budget,
// and the categories that moved most against the month before. Tap it to open that month on Spending.
function showMonthReview(settings) {
  const box = document.getElementById("month-review");
  const store = loadTransactionStore();
  const thisMonth = todayText().slice(0, 7);
  const reviewedMonth = previousYearMonth(thisMonth);
  const hasMonth = Object.values(store.transactions).some((charge) => charge.date.startsWith(reviewedMonth));
  if (Number(todayText().slice(8, 10)) > 7 || !hasMonth || localStorage.getItem(REVIEW_HIDDEN_KEY) === thisMonth) { box.innerHTML = ""; return; }
  const billMatches = matchBills(settings, store, loadBillMarks(), todayText());
  const charges = nonBillCharges(settings, store, billMatches);
  const { month: monthCharges, total: spent } = monthSpendingTotals(store, charges, billMatches.billCharges, reviewedMonth);
  const earned = earnedInMonth(store, reviewedMonth, settings).total;
  const net = earned - spent;
  const facts = monthReviewFacts(budgetRows(settings, monthCharges), monthComparison(charges, reviewedMonth));
  const monthName = monthLabel(reviewedMonth).split(" ")[0];
  const previousName = monthLabel(previousYearMonth(reviewedMonth)).split(" ")[0].slice(0, 3);
  const wholeDollars = (amount) => (amount < 0 ? "-$" : "$") + Math.round(Math.abs(amount)).toLocaleString("en-US");
  const factRow = (icon, label, text, tone = "") => `<div class="review-row"><span class="review-icon">${icon}</span><span class="review-label">${label}</span><b class="${tone}">${text}</b></div>`;
  const rows = [
    facts.bestBudget ? factRow("&#127942;", "Best budget", `${escapeHtml(facts.bestBudget.name)} &middot; ${facts.bestBudget.percent}% used`, "positive") : "",
    facts.worstBudget ? factRow(facts.worstBudget.percent > 100 ? "&#9888;&#65039;" : "&#128202;", facts.worstBudget.percent > 100 ? "Over budget" : "Closest to its limit", `${escapeHtml(facts.worstBudget.name)} &middot; ${facts.worstBudget.percent}%`, facts.worstBudget.percent > 100 ? "negative" : "") : "",
    facts.biggestUp ? factRow("&#9650;", `Up most vs ${previousName}`, `${escapeHtml(facts.biggestUp.name)} +${wholeDollars(facts.biggestUp.difference)}`, "negative") : "",
    facts.biggestDown ? factRow("&#9660;", `Down most vs ${previousName}`, `${escapeHtml(facts.biggestDown.name)} ${wholeDollars(facts.biggestDown.difference)}`, "positive") : "",
  ].join("");
  box.innerHTML = `<div class="tile review-tile" role="button" data-open-review="${reviewedMonth}">
    <div class="review-head"><span class="review-badge">&#128198;</span><div><div class="small">Month in review</div><b class="review-title">${monthName}</b></div><span class="review-open">See ${monthName.slice(0, 3)} &#8250;</span></div>
    <div class="review-stats"><div><span>Earned</span><b>${wholeDollars(earned)}</b></div><div><span>Spent</span><b>${wholeDollars(spent)}</b></div><div><span>${net >= 0 ? "Left over" : "Short"}</span><b class="${net >= 0 ? "positive" : "negative"}">${net >= 0 ? "+" : ""}${wholeDollars(net)}</b></div></div>
    ${rows ? `<div class="review-rows">${rows}</div>` : ""}<button class="remove-link" data-hide-review="${thisMonth}" data-swipe-label="Hide">hide</button></div>`;
}

document.addEventListener("click", (event) => {
  const hideButton = event.target.closest("[data-hide-review]");
  if (hideButton) {
    localStorage.setItem(REVIEW_HIDDEN_KEY, hideButton.dataset.hideReview);
    document.getElementById("month-review").innerHTML = "";
    showToast("Month in review hidden until next month.");
    return;
  }
  const reviewTile = event.target.closest("[data-open-review]");
  if (!reviewTile || event.target.closest(".swipe-delete") || reviewTile.classList.contains("swiped")) return;
  spendingMonthShown = reviewTile.dataset.openReview;
  const settings = loadSettings();
  showSpendingPage(settings);
  showPage("spending");
  showToast(`Showing ${monthLabel(spendingMonthShown).split(" ")[0]} on Spending.`);
});

// ---- Earned this month (on Home, under Left to spend): pay deposits, paychecks typed in by hand, and the add-paycheck form.
function earnedTileHtml(settings, store, yearMonth) {
  const isCurrentMonth = yearMonth === todayText().slice(0, 7);
  const earned = earnedInMonth(store, yearMonth, settings);
  const ahead = paydaysAhead(settings, store, yearMonth);
  const paydaysLeft = ahead.count;
  const expectedPayLeft = ahead.amount;
  const depositCountText = `${earned.count} deposit${earned.count === 1 ? "" : "s"}`;
  const refunds = refundsInMonth(store, yearMonth);
  const refundTotal = Math.round(refunds.reduce((sum, refund) => sum + refund.amount, 0) * 100) / 100;
  const refundLine = refunds.length ? `<div class="small refund-note">&#8617;&#65039; ${formatMoney(refundTotal)} in ${refunds.length} refund${refunds.length === 1 ? "" : "s"}, not counted as earned</div>` : "";
  const expectedChip = ahead.known ? `<span class="earn-chip earn-chip-soft">${formatMoney(earned.total + expectedPayLeft)} expected by month end</span>` : "";
  const weekdayOf = (dateText) => new Date(dateText + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const depositRows = earned.deposits.map((deposit) => openRowHtml(dateBadgeHtml(deposit.date), "Deposit", weekdayOf(deposit.date) + (deposit.pending ? ` <span class="pending-tag">pending</span>` : ""), `<span class="positive">+${formatMoney(-deposit.amount)}</span>`, ` class="open-row pay-row"`)).join("");
  // Paychecks typed in by hand: tap the chip to say whether the bank balance already holds it; swipe the row to delete.
  const typedPayRows = isCurrentMonth ? expectedPaychecks(store, settings, todayText()).list.map((entry) => openRowHtml(dateBadgeHtml(entry.date), "Upcoming paycheck",
    `<button class="pay-chip pay-chip-button${entry.in_balance ? " pay-chip-good" : ""}" data-toggle-typed-pay="${entry.date}">${entry.in_balance ? "in balance \u2713" : "arrives that day"}</button>`,
    `<span class="positive">+${formatMoney(entry.amount)}</span><button class="remove-link" data-remove-typed-pay="${entry.date}">remove</button>`, ` class="open-row pay-row tile-row open-row-upcoming"`)).join("") : "";
  const typedPayForm = isCurrentMonth ? `<details class="add-pay"><summary><span class="add-pay-plus">+</span>Add upcoming paycheck</summary>
    <div class="add-pay-body">
      <div class="add-pay-grid">
        <label class="add-pay-field"><span>Pay date</span><input data-field="typed-pay-date" type="date" value="${todayText()}"></label>
        <label class="add-pay-field"><span>Amount</span><span class="add-pay-money"><i>$</i><input data-field="typed-pay-amount" type="number" inputmode="decimal" placeholder="0.00"></span></label>
      </div>
      <input type="hidden" data-field="typed-pay-in-balance" value="">
      <div class="pay-segment"><button class="is-on" data-pay-arrival="">Arrives that day</button><button data-pay-arrival="yes">Already in balance</button></div>
      <button data-typed-pay-add class="add-pay-save">Add paycheck</button><div data-field="typed-pay-message" class="small"></div>
    </div></details>` : "";
  const earnedTile = `<details class="tile category-tile spending-accent no-swipe-parent earned-tile" style="--tile-accent:var(--c-34d399)"${earnedTileOpen ? " open" : ""}><summary><div class="hero-label">${isCurrentMonth ? "Earned this month" : `Earned in ${monthLabel(yearMonth).split(" ")[0]}`}</div><div class="earned-number">${moneyHtml(Math.round(earned.total * 100) / 100)}</div>
    <div class="earn-chips"><span class="earn-chip">${depositCountText}</span>${expectedChip}</div></summary>${depositRows}${refundLine}${typedPayRows}${typedPayForm}</details>`;
  return earnedTile;
}

function showHomeEarned(settings) {
  const box = document.getElementById("home-earned");
  const store = loadTransactionStore();
  box.innerHTML = spendingCharges(store).length || (settings.paycheck.expected_paychecks || []).length ? earnedTileHtml(settings, store, todayText().slice(0, 7)) : "";
}

// ---- Customize Spending: the order of the blocks and which are hidden live in settings.spending_layout.
// Earned this month lives on Earnings (and Home); budgets and Left to spend live on Budget (and Home).
const SPENDING_BLOCK_NAMES = { hero: "Total spent", review: "Needs a look", owed: "Owed to you", pending: "Pending", categories: "Categories",
  bills: "Bills and subscriptions", transfers: "Transfers", savings: "Savings", recurring: "Looks recurring", questions: "Questions" }; // this order is the default Spending order
const SPENDING_BLOCK_LOOKS = { hero: ["&#128184;", "var(--c-5aa2ff)"], review: ["&#128064;", "var(--c-f87171)"], owed: ["&#128184;", "var(--c-34d399)"], pending: ["&#9203;", "var(--c-fbbf24)"],
  categories: ["&#128722;", "var(--c-fb923c)"], bills: ["&#129534;", "var(--c-fbbf24)"], transfers: ["&#128257;", "var(--c-5aa2ff)"], savings: ["&#127974;", "var(--c-5aa2ff)"], recurring: ["&#128260;", "var(--c-fbbf24)"],
  questions: ["&#128172;", "var(--c-818cf8)"] };
// Spending sections (the number is the section): a bold line goes between sections, never between blocks of the same section.
const SPENDING_BLOCK_GROUPS = { hero: 0, review: 1, owed: 1, pending: 1, categories: 2, bills: 3, transfers: 3, savings: 3, recurring: 3, questions: 4 };
function spendingBlocksWithDividers(blockOrder, blocksByKey) {
  let html = "";
  let previousGroup = null;
  for (const key of blockOrder) {
    const blockHtml = blocksByKey[key];
    if (!blockHtml || !String(blockHtml).trim()) continue;
    const group = key in SPENDING_BLOCK_GROUPS ? SPENDING_BLOCK_GROUPS[key] : key;
    if (previousGroup !== null && group !== previousGroup && key !== "questions") html += `<div class="section-line"></div>`;
    html += blockHtml;
    previousGroup = group;
  }
  return html;
}
function spendingLayoutOf(settings) {
  const layout = blockLayoutOf(settings.spending_layout, SPENDING_BLOCK_NAMES);
  // Needs a look and Owed to you are newer: a saved order without them gets them right under Total spent.
  const savedOrder = (settings.spending_layout || {}).order || [];
  for (const key of ["owed", "review"]) if (savedOrder.length && !savedOrder.includes(key)) {
    layout.order = layout.order.filter((existing) => existing !== key);
    layout.order.splice(layout.order.indexOf("hero") + 1, 0, key);
  }
  return layout;
}
document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-customize-spending]")) return;
  openCustomizeSheet({ pageName: "Spending", layoutKey: "spending_layout", blockNames: SPENDING_BLOCK_NAMES, blockLooks: SPENDING_BLOCK_LOOKS, applyLayout: showSpendingPage });
});

// ---- Questions: tap a bubble to open its answer in a bottom sheet. The answers are built with the page,
// so they always match the month shown.
let spendingAnswers = {};
// Each question has a wording for the month still going and one for a finished month ({M} = that month, {P} = the month before).
const SPENDING_QUESTIONS = [
  ["paywent", "&#129534;", "Where did my pay go?", "Where did my pay go in {M}?"], // finished months only
  ["earnedspent", "&#128181;", "How much have I earned compared to what I've spent?", "How much did I earn compared to what I spent in {M}?"],
  ["cutback", "&#9986;&#65039;", "Where could I cut back this month?", "Where did I spend more than usual in {M}?"],
  ["eatingout", "&#127869;&#65039;", "How often am I eating out, and what does a visit cost?", "How often did I eat out in {M}, and what did a visit cost?"],
  ["pie", "&#129383;", "Where did my money go? (pie chart by category)", "Where did my money go in {M}? (pie chart by category)"],
  ["places", "&#128205;", "What are this month's top 5 spending places?", "What were {M}'s top 5 spending places?"],
  ["pace", "&#128200;", "How is my spending pace compared to last month at this time?", "How did my spending pace in {M} compare to {P}?"],
  ["biggest", "&#128176;", "What were my biggest purchases this month?", "What were my biggest purchases in {M}?"],
  ["weekday", "&#128197;", "Which day of the week do I spend the most?", "Which day of the week did I spend the most in {M}?"],
  ["outlook", "&#128302;", "What's my daily average, and where will the month end?", "What was my daily average in {M}, and how did it end?"],
  ["bycard", "&#128179;", "Which card or account did I spend the most on?", "Which card or account did I spend the most on in {M}?"],
  ["trend", "&#128202;", "How does this month compare to my last 6 months?", "How did {M} compare to the months before it?"],
];
function spendingQuestionText(questionEntry, yearMonth) {
  if (yearMonth === todayText().slice(0, 7)) return questionEntry[2];
  return questionEntry[3].replace("{M}", monthLabel(yearMonth).split(" ")[0]).replace("{P}", monthLabel(previousYearMonth(yearMonth)).split(" ")[0]);
}

// "Where did my pay go in MONTH?" (finished months only): total pay, then withheld, insurance, HSA, retirement, bills, spending
// and what was left. Pay details come from Earnings > Where your paycheck goes; without them it shows money in, bills, spent, net.
function payWentAnswerHtml(settings, store, yearMonth, billsTotal, spentExcludingBills) {
  const earned = earnedInMonth(store, yearMonth, settings).total;
  if (earned <= 0) return "";
  const monthName = monthLabel(yearMonth).split(" ")[0];
  const split = settings.paycheck ? paycheckBreakdownOf(settings) : null;
  const checkAmounts = settings.paycheck ? paycheckPicture(settings, store).paychecks.filter((check) => check.date.startsWith(yearMonth) && !check.pending).map((check) => check.amount) : [];
  const details = settings.paycheck_breakdown || {};
  const pay = split && split.breakdown && checkAmounts.length ? monthPayPicture({ regular: split.breakdown, depositAmounts: checkAmounts, retirementPercent: (Number(details.pretax_percent) || 0) + (Number(details.roth_percent) || 0), matchPerCheck: split.match }) : null;
  const takeHome = pay ? pay.takeHome : earned;
  const otherMoneyIn = pay ? Math.round((earned - pay.takeHome) * 100) / 100 : 0;
  const net = Math.round((earned - billsTotal - spentExcludingBills) * 100) / 100;
  const totalPay = pay ? pay.gross + Math.max(0, otherMoneyIn) : earned;
  const share = (amount) => totalPay > 0 ? Math.round((amount / totalPay) * 1000) / 10 : 0;
  const look = { withheld: ["Withheld", "var(--c-94a3b8)"], insurance: ["Insurance", "var(--c-fbbf24)"], hsa: ["HSA", "var(--c-38bdf8)"], retirement: ["Retirement", "var(--c-a78bfa)"], other: ["Other deductions", "var(--c-f472b6)"], takehome: ["Take-home", "var(--c-34d399)"],
    bills: ["Bills and subscriptions", "var(--c-fb923c)"], spent: ["Spent", "var(--c-f87171)"], otherin: ["Other money in", "var(--c-2dd4bf)"], net: ["Left over", "var(--c-34d399)"] };
  const parts = [];
  if (pay) for (const key of ["withheld", "insurance", "hsa", "retirement", "other"]) if (pay[key] > 0) parts.push([key, pay[key]]);
  const row = (key, amount, className = "") => `<details class="paysplit-row ${className}"><summary><i style="background:${look[key][1]}"></i><span>${look[key][0]}</span><b>${formatMoney(amount)}</b><em>${share(amount)}%</em></summary></details>`;
  const takeHomeRow = pay ? row("takehome", pay.takeHome, "paysplit-total") : "";
  const afterRows = [["bills", billsTotal], ["spent", spentExcludingBills]].filter(([, amount]) => amount > 0);
  if (otherMoneyIn > 1) afterRows.unshift(["otherin", otherMoneyIn]);
  const barParts = [...parts, ...afterRows, ...(net > 0 ? [["net", net]] : [])];
  const bar = barParts.map(([key, amount]) => `<i style="flex:${amount};background:${look[key][1]}"></i>`).join("");
  const headLeft = pay ? `<span class="small">You kept</span><b>${Math.round((pay.takeHome / totalPay) * 1000) / 10}%</b>` : `<span class="small">Money in</span><b>${formatMoney(earned)}</b>`;
  const headRight = pay ? `<span class="small">total pay in ${monthName}${pay.checks ? ` (${pay.checks} paycheck${pay.checks === 1 ? "" : "s"})` : ""}</span><b>${formatMoney(totalPay)}</b>` : "";
  const match = pay && pay.match > 0 && pay.retirement > 0 ? `<div class="small insight-foot">Work added about ${formatMoney(pay.match)} to retirement on top (not counted above).</div>` : "";
  const notice = pay ? `<div class="small insight-foot">Withheld is worked out: total pay minus what you chose to take out minus take-home. Overtime is counted at your usual rate. Not tax advice.</div>`
    : `<div class="small insight-foot">Add your pay before taxes to also see withheld, insurance, HSA and retirement. <button class="paysplit-link" data-paysplit-edit="pay">Add pay details</button></div>`;
  return `<div class="paysplit"><div class="paysplit-head"><div>${headLeft}</div><div class="paysplit-gross">${headRight}</div></div><div class="paysplit-bar">${bar}</div>
    <div class="paysplit-rows">${parts.map(([key, amount]) => row(key, amount)).join("")}${takeHomeRow}${afterRows.map(([key, amount]) => row(key, amount)).join("")}</div>
    <div class="versus-net ${net >= 0 ? "positive" : "negative"}">${net >= 0 ? "+" : "&minus;"}${formatMoney(Math.abs(net))} <span>${net >= 0 ? "left over" : "overspent"} in ${monthName}</span></div>${match}${notice}</div>`;
}

function spendingQuestionsHtml({ settings, store, month, merchantRows, allCharges, charges, billsTotal, spentTotal, billsStillToPayTotal, savingsMoves, billCharges }) {
  const yearMonth = spendingMonthShown;
  const isCurrent = yearMonth === todayText().slice(0, 7);
  const earnedSoFar = earnedInMonth(store, yearMonth, settings).total;
  const daysInShownMonth = new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
  const daysSoFar = isCurrent ? Number(todayText().slice(8, 10)) : daysInShownMonth;
  const usualMonths = fullMonthsOfHistory(recentYearMonths(previousYearMonth(yearMonth), 3), earliestTransactionDate(store), null);
  const usualAverages = categoryMonthlyAverages(charges, usualMonths);
  const budgetRowsShown = budgetRows(settings, month);
  const budgetedCategories = new Set(budgetRowsShown.map((row) => row.category));
  const unbudgetedTotal = month.categories.filter((entry) => !budgetedCategories.has(entry.category)).reduce((sum, entry) => sum + entry.total, 0);
  const health = budgetHealth(budgetRowsShown, daysSoFar, daysInShownMonth, unbudgetedTotal, !isCurrent);
  // Last month at the same point (cut at today's day while this month is still going), for the budgets you have now.
  const previousMonth = previousYearMonth(yearMonth);
  const sameDayLastMonth = `${previousMonth}-${String(daysSoFar).padStart(2, "0")}`;
  const previousBreakdown = monthlyBreakdown(isCurrent ? charges.filter((charge) => charge.date <= sameDayLastMonth) : charges, previousMonth);
  const previousSpent = Object.fromEntries(previousBreakdown.categories.map((entry) => [entry.category, entry.total]));
  spendingAnswers = {
    budgetday: isCurrent && budgetRowsShown.length ? budgetDayAnswerHtml(health, isCurrent, monthLabel(yearMonth).split(" ")[0]) : "",
    budgetover: isCurrent && budgetRowsShown.length ? budgetOverAnswerHtml(health, isCurrent) : "",
    budgetvslast: isCurrent && budgetRowsShown.length && previousBreakdown.categories.length ? budgetVsLastAnswerHtml(budgetRowsShown, previousSpent, isCurrent, monthLabel(previousMonth).split(" ")[0]) : "",
    unbudgeted: isCurrent && budgetRowsShown.length && month.categories.length ? unbudgetedAnswerHtml(health, month.categories.filter((entry) => !budgetedCategories.has(entry.category)), isCurrent) : "",
    budgets: !isCurrent ? "" : budgetsAnswerHtml(budgetProjections(budgetRows(settings, month), daysSoFar, daysInShownMonth), isCurrent),
    cutback: usualMonths.length ? cutbackAnswerHtml(categoriesAboveUsual(month.categories, usualAverages, daysInShownMonth / daysSoFar), isCurrent, usualMonths.length) : "",
    eatingout: eatingOutAnswerHtml(visitStats(charges.filter((charge) => charge.date.startsWith(yearMonth) && categoryOf(charge) === "FOOD_AND_DRINK")), (usualAverages.find((entry) => entry.category === "FOOD_AND_DRINK") || {}).average, isCurrent, daysInShownMonth / daysSoFar),
    paywent: isCurrent ? "" : payWentAnswerHtml(settings, store, yearMonth, billsTotal, Math.round((spentTotal - billsTotal) * 100) / 100),
    earnedspent: earnedSpentAnswerHtml(earnedVersusSpent({ earnedSoFar, payStillAhead: paydaysAhead(settings, store, yearMonth).amount, spentSoFar: spentTotal, billsStillToPay: isCurrent ? billsStillToPayTotal : 0 }), isCurrent, monthLabel(yearMonth).split(" ")[0]),
    pie: spendingPieHtml(spendingPieSlices(month.categories, billsTotal)),
    places: merchantRows ? `<div class="places-tile">${merchantRows}</div>` : "",
    pace: paceTileHtml(allCharges, yearMonth),
    vslast: !isCurrent ? "" : vsLastMonthHtml(charges, yearMonth).replace("<details", "<details open"),
    biggest: biggestCharges(charges, yearMonth).map((charge) => openRowHtml(dateBadgeHtml(charge.date), escapeHtml(merchantName(charge)), escapeHtml(categoryDisplayName(categoryOf(charge))) + (charge.pending ? ` <span class="pending-tag">pending</span>` : ""), formatMoney(charge.amount))).join(""),
    weekday: weekdayAnswerHtml(weekdayTotals(charges, yearMonth)),
    outlook: outlookAnswerHtml(monthEndOutlook(month.total, yearMonth, todayText()), monthlyBreakdown(charges, previousYearMonth(yearMonth)).total, yearMonth),
    bycard: byCardAnswerHtml(spendingByAccount(allCharges, yearMonth).map((entry) => ({ ...entry, name: cardNameForAccount(settings, store, entry.accountId) || "Other account" }))),
    trend: trendAnswerHtml(fullMonthsOfHistory(recentYearMonths(yearMonth, 6), earliestTransactionDate(store), yearMonth).map((monthKey) => ({ yearMonth: monthKey,
      total: monthSpendingTotals(store, charges, billCharges, monthKey).total })), yearMonth),
  };
  const bubbles = SPENDING_QUESTIONS.filter(([key]) => spendingAnswers[key]).map((entry) => `<button class="question-bubble" data-spending-question="${entry[0]}"><span class="question-icon">${entry[1]}</span><span>${spendingQuestionText(entry, yearMonth)}</span></button>`).join("");
  const questionCount = SPENDING_QUESTIONS.filter(([key]) => spendingAnswers[key]).length;
  return bubbles ? questionsLauncherHtml("page-spending", `Ask about ${monthLabel(yearMonth)}`, bubbles, questionCount) : "";
}

// "Ask about..." is one big tap tile; the questions open in a sheet, so scrolling the page never lands inside a list.
const questionSheets = {};
function questionsLauncherHtml(pageId, title, bubblesHtml, count) {
  questionSheets[pageId] = { title, bubblesHtml };
  return `<button class="questions-tile questions-launch" data-open-questions="${pageId}" aria-label="${title}, ${count} questions"><span class="questions-launch-art" aria-hidden="true"><i>&#128172;</i><i>&#10067;</i></span><span class="questions-launch-text"><b>${title}</b><span>Tap to see ${count} question${count === 1 ? "" : "s"}</span></span><span class="questions-launch-go" aria-hidden="true">&rsaquo;</span></button>`;
}

document.addEventListener("click", (event) => {
  const launcher = event.target.closest("[data-open-questions]");
  if (!launcher) return;
  const pageId = launcher.dataset.openQuestions;
  const sheet = questionSheets[pageId];
  if (!sheet) return;
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker answer-sheet";
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-818cf8)">&#128172;</span><span>${sheet.title}</span></div>
    <div class="question-list">${sheet.bubblesHtml}</div><div class="choice-list filter-actions"><button class="choice-button is-wide" data-answer-close><b>Done</b></button></div></div>`;
  cover.addEventListener("click", (closeEvent) => { if (closeEvent.target === cover || closeEvent.target.closest("[data-answer-close]") || closeEvent.target.closest(".question-bubble")) cover.remove(); });
  document.getElementById(pageId).appendChild(cover); // inside the page so the question styles apply
});

// Earned against spent: two bars on the same scale, what is left so far, and (this month) the estimate to month end.
function earnedSpentAnswerHtml(result, isCurrent, monthName) {
  if (result.earnedSoFar <= 0 && result.spentSoFar <= 0) return "";
  const scale = Math.max(result.earnedSoFar, result.spentSoFar, 1);
  const bar = (className, label, amount) => `<div class="versus-row ${className}"><div class="versus-label"><span>${label}</span><b>${formatMoney(amount)}</b></div><div class="versus-track"><i style="width:${Math.max(1.5, (amount / scale) * 100)}%"></i></div></div>`;
  const when = isCurrent ? "so far" : `in ${monthName}`;
  const headline = result.spentShareOfEarned === null ? (isCurrent ? "No pay has landed yet this month." : `No pay landed in ${monthName}.`)
    : isCurrent ? (result.netSoFar >= 0 ? `You've spent <b>${result.spentShareOfEarned}%</b> of what you earned so far.` : `You've spent <b>${formatMoney(-result.netSoFar)}</b> more than you earned so far.`)
    : result.netSoFar >= 0 ? `You spent <b>${result.spentShareOfEarned}%</b> of what you earned in ${monthName}.` : `You spent <b>${formatMoney(-result.netSoFar)}</b> more than you earned in ${monthName}.`;
  const estimate = isCurrent ? `<div class="insight-stats"><div class="insight-stat"><span>Pay by month end</span><b>${formatMoney(result.estimatedEarned)}</b></div>
      <div class="insight-stat"><span>Spent + bills still to pay</span><b>${formatMoney(result.estimatedSpent)}</b></div></div>
    <div class="answer-note">${trendPillHtml(-result.estimatedLeft, `${formatMoney(Math.abs(result.estimatedLeft))} ${result.estimatedLeft >= 0 ? "left" : "over"} by month end (estimate)`)}</div>` : "";
  return `<div class="answer-headline">${headline}</div>${bar("is-earned", isCurrent ? "Earned so far" : `Earned in ${monthName}`, result.earnedSoFar)}${bar("is-spent", isCurrent ? "Spent so far" : `Spent in ${monthName}`, result.spentSoFar)}
    <div class="versus-net ${result.netSoFar >= 0 ? "positive" : "negative"}">${result.netSoFar >= 0 ? "+" : "&minus;"}${formatMoney(Math.abs(result.netSoFar))} <span>${isCurrent ? `${result.netSoFar >= 0 ? "ahead" : "behind"} so far` : result.netSoFar >= 0 ? "left over" : "overspent"}</span></div>
    ${estimate}<div class="small insight-foot">Spent includes bills and subscriptions. Transfers, savings moves and card payments are left out.</div>`;
}

function byCardAnswerHtml(rows) {
  if (!rows.length) return "";
  const biggest = rows[0].total;
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return `<div class="answer-headline">Most went on <b>${escapeHtml(rows[0].name)}</b>: ${total > 0 ? Math.round((rows[0].total / total) * 100) : 0}% of the month.</div>` +
    rows.map((row, position) => `<div class="versus-row" style="--versus-color:${REWARD_COLORS[position % REWARD_COLORS.length]}"><div class="versus-label"><span>${escapeHtml(row.name)}</span><b>${formatMoney(row.total)}</b></div><div class="versus-track"><i style="width:${Math.max(1.5, (row.total / biggest) * 100)}%"></i></div></div>`).join("") +
    `<div class="small insight-foot">Everything charged to each card or paid from each account, bills included.</div>`;
}

function trendAnswerHtml(shown, yearMonth) {
  if (shown.length < 2) return "";
  const biggest = Math.max(1, ...shown.map((entry) => entry.total));
  const earlier = shown.filter((entry) => entry.yearMonth !== yearMonth);
  const average = earlier.reduce((sum, entry) => sum + entry.total, 0) / earlier.length;
  const current = shown[shown.length - 1].total;
  const isCurrent = yearMonth === todayText().slice(0, 7);
  const bars = shown.map((entry) => `<div class="weekday-bar${entry.yearMonth === yearMonth ? " is-top" : ""}"><b>${entry.total >= 1000 ? "$" + (entry.total / 1000).toFixed(1) + "k" : "$" + Math.round(entry.total)}</b><div class="weekday-column"><i style="height:${Math.max(3, Math.round((entry.total / biggest) * 100))}%"></i></div><span>${monthLabel(entry.yearMonth).slice(0, 3)}</span></div>`).join("");
  return `<div class="answer-headline">Your average over the ${earlier.length} month${earlier.length === 1 ? "" : "s"} before: <b>${formatMoney(average)}</b></div>
    <div class="weekday-chart" style="grid-template-columns:repeat(${shown.length}, 1fr)">${bars}</div>
    <div class="answer-note">${trendPillHtml(current - average, `${formatMoney(Math.abs(current - average))} ${current > average ? "above" : "below"} average${isCurrent ? " so far" : ""}`)}</div>
    <div class="small insight-foot">Everything spent each month, bills included. Only full months of bank history are counted${isCurrent ? "; this month is still going" : ""}.</div>`;
}

// Each budget: spent so far against its limit, and (this month) where it lands at today's pace.
function budgetsAnswerHtml(rows, isCurrent) {
  if (!rows.length) return "";
  const onTrack = rows.filter((row) => (isCurrent ? row.overBy : Math.max(0, row.spent - row.limit)) <= 0).length;
  const rowHtml = rows.map((row) => {
    const overAmount = isCurrent ? row.overBy : Math.max(0, row.spent - row.limit);
    const pill = overAmount > 0 ? trendPillHtml(1, `${formatMoney(overAmount)} ${isCurrent ? "over at this pace" : "over"}`)
      : trendPillHtml(-1, `${formatMoney(isCurrent ? row.underBy : row.limit - row.spent)} ${isCurrent ? "to spare" : "under"}`);
    return `<div class="versus-row" style="--versus-color:${overAmount > 0 ? "var(--c-e88b8b)" : CATEGORY_COLORS[row.category] || "var(--c-8b9cf7)"}"><div class="versus-label"><span>${escapeHtml(row.name)}</span>${pill}</div>
      <div class="versus-track"><i style="width:${Math.min(100, Math.max(1.5, (row.spent / row.limit) * 100))}%"></i></div><div class="vs-row-foot"><span>${formatMoney(row.spent)} of ${formatMoney(row.limit)}</span>${isCurrent ? `<span>heading to ${formatMoney(row.projected)}</span>` : ""}</div></div>`;
  }).join("");
  return `<div class="answer-headline"><b>${onTrack} of ${rows.length}</b> budget${rows.length === 1 ? "" : "s"} ${isCurrent ? "on track at today's pace" : "stayed on budget"}.</div>${rowHtml}`;
}

// Budget questions (Spending > Ask). The budgets themselves live on the Budget tab.
function budgetDayAnswerHtml(health, isCurrent, monthName) {
  if (!isCurrent) {
    return `<div class="versus-net ${health.leftTotal >= 0 ? "positive" : "negative"}">${health.leftTotal >= 0 ? "" : "&minus;"}${formatMoney(Math.abs(health.leftTotal))} <span>${health.leftTotal >= 0 ? "left over" : "over"} across your budgets in ${monthName}</span></div>
      <div class="insight-stats"><div class="insight-stat"><span>Budgeted</span><b>${formatMoney(health.limitTotal)}</b></div><div class="insight-stat"><span>Spent</span><b>${formatMoney(health.spentTotal)}</b></div></div>`;
  }
  const rows = health.perDayByBudget.slice(0, 6).map((row) => `<div class="tile-row budget-day-row"><span><i class="budget-dot" style="--category-color:${CATEGORY_COLORS[row.category] || "var(--c-9ca3af)"}"></i>${escapeHtml(row.name)}</span><b>${formatMoney(row.perDay)}<em>/day</em></b></div>`).join("");
  return `<div class="versus-net ${health.perDay > 0 ? "positive" : "negative"}">${formatMoney(health.perDay)} <span>a day for the ${health.daysLeft} day${health.daysLeft === 1 ? "" : "s"} left</span></div>
    <div class="answer-headline">${formatMoney(Math.max(0, health.leftTotal))} left of ${formatMoney(health.limitTotal)} budgeted.</div>${rows ? `<div class="budget-day-list">${rows}</div>` : ""}
    <div class="small insight-foot">Spread evenly over the days left, today included.</div>`;
}

function budgetOverAnswerHtml(health, isCurrent) {
  if (!health.overOrHeading.length) return `<div class="answer-headline">${isCurrent ? "None. Every budget is on pace to finish under its limit." : "None. Every budget finished under its limit."}</div>`;
  return `<div class="answer-headline"><b>${health.overOrHeading.length}</b> budget${health.overOrHeading.length === 1 ? "" : "s"} ${isCurrent ? "over or heading over at today's pace" : "went over"}.</div>` +
    health.overOrHeading.map((row) => `<div class="versus-row" style="--versus-color:var(--c-e88b8b)"><div class="versus-label"><span>${escapeHtml(row.name)}</span>${trendPillHtml(1, row.overNow > 0 ? `${formatMoney(row.overNow)} over` : `heading ${formatMoney(row.overBy)} over`)}</div>
      <div class="versus-track"><i style="width:${Math.min(100, Math.max(1.5, (row.spent / row.limit) * 100))}%"></i></div><div class="vs-row-foot"><span>${formatMoney(row.spent)} of ${formatMoney(row.limit)}</span>${isCurrent && row.overNow === 0 ? `<span>heading to ${formatMoney(row.projected)}</span>` : ""}</div></div>`).join("");
}

function budgetVsLastAnswerHtml(rows, previousSpent, isCurrent, previousName) {
  const compared = rows.map((row) => ({ ...row, before: previousSpent[row.category] || 0 })).map((row) => ({ ...row, change: Math.round((row.spent - row.before) * 100) / 100 }))
    .sort((first, second) => Math.abs(second.change) - Math.abs(first.change));
  const lower = compared.filter((row) => row.change < 0).length;
  return `<div class="answer-headline"><b>${lower} of ${compared.length}</b> budget${compared.length === 1 ? "" : "s"} ${isCurrent ? "spending less than" : "spent less than in"} ${previousName}${isCurrent ? " at this point" : ""}.</div>` +
    compared.map((row) => `<div class="versus-row" style="--versus-color:${CATEGORY_COLORS[row.category] || "var(--c-8b9cf7)"}"><div class="versus-label"><span>${escapeHtml(row.name)}</span>${trendPillHtml(row.change, `${row.change >= 0 ? "+" : "&minus;"}${formatMoney(Math.abs(row.change))}`)}</div>
      <div class="vs-row-foot"><span>${previousName.slice(0, 3)} ${formatMoney(row.before)}</span><span>now ${formatMoney(row.spent)} of ${formatMoney(row.limit)}</span></div></div>`).join("");
}

function unbudgetedAnswerHtml(health, categories, isCurrent) {
  if (!categories.length) return `<div class="answer-headline">Nothing: every category you spent in has a budget.</div>`;
  const biggest = Math.max(1, ...categories.map((entry) => entry.total));
  return `<div class="versus-net">${formatMoney(health.unbudgeted)} <span>${health.unbudgetedShare}% of your everyday spending${isCurrent ? " so far" : ""}</span></div>` +
    categories.slice(0, 6).map((entry) => `<div class="versus-row" style="--versus-color:${CATEGORY_COLORS[entry.category] || "var(--c-8b9cf7)"}"><div class="versus-label"><span>${escapeHtml(entry.name)}</span><b>${formatMoney(entry.total)}</b></div><div class="versus-track"><i style="width:${Math.max(1.5, (entry.total / biggest) * 100)}%"></i></div></div>`).join("") +
    `<div class="small insight-foot">Give one a budget on the Budget tab to keep an eye on it.</div>`;
}

// Categories above what they usually cost (this month scaled up to a full month first).
function cutbackAnswerHtml(above, isCurrent, monthsCounted) {
  if (!above.length) return `<div class="answer-headline">Everything is at or below what you usually spend. Nice work.</div><div class="small insight-foot">Compared with your last ${monthsCounted} full month${monthsCounted === 1 ? "" : "s"}.</div>`;
  const top = above[0];
  const rows = above.slice(0, 4).map((entry) => `<div class="versus-row" style="--versus-color:${CATEGORY_COLORS[entry.category] || "var(--c-8b9cf7)"}"><div class="versus-label"><span>${escapeHtml(entry.name)}</span>${trendPillHtml(1, "+" + formatMoney(entry.above))}</div>
    <div class="vs-row-foot"><span>usually ${formatMoney(entry.usual)}</span><span>${isCurrent ? "heading to" : "spent"} ${formatMoney(entry.projected)}</span></div></div>`).join("");
  return `<div class="answer-headline">The biggest chance is <b>${escapeHtml(top.name)}</b>: about <b>${formatMoney(top.above)}</b> above usual.</div>${rows}
    <div class="small insight-foot">Compared with your last ${monthsCounted} full month${monthsCounted === 1 ? "" : "s"}${isCurrent ? "; this month is scaled to a full month at today's pace" : ""}.</div>`;
}

function eatingOutAnswerHtml(stats, usualMonthly, isCurrent, scaleToFullMonth) {
  if (!stats.count) return "";
  const monthAmount = Math.round(stats.total * (isCurrent ? scaleToFullMonth : 1) * 100) / 100;
  const usualLine = usualMonthly > 0 ? `<div class="answer-note">${trendPillHtml(monthAmount - usualMonthly, isCurrent ? `On pace for ${formatMoney(monthAmount)} (usually ${formatMoney(usualMonthly)})` : `${formatMoney(Math.abs(monthAmount - usualMonthly))} ${monthAmount > usualMonthly ? "more" : "less"} than usual`)}</div>` : "";
  return `<div class="insight-stats"><div class="insight-stat"><span>Visits</span><b>${stats.count}</b></div><div class="insight-stat"><span>Average visit</span><b>${formatMoney(stats.average)}</b></div></div>
    <div class="versus-net">${formatMoney(stats.total)} <span>on food and drink</span></div>
    ${stats.topPlace ? `<div class="answer-headline">Most visited: <b>${escapeHtml(stats.topPlace)}</b> (${stats.topVisits} time${stats.topVisits === 1 ? "" : "s"})</div>` : ""}${usualLine}`;
}

// A donut chart: each slice is a category in its Spending color, bills in amber, transfers in gray; total in the middle.
function spendingPieHtml(pie) {
  if (!pie.slices.length) return "";
  const sliceColor = (key) => key === "BILLS" ? "var(--c-e6b85c)" : key === "TRANSFERS" ? "var(--c-94a3b8)" : CATEGORY_COLORS[key] || "var(--c-9ca3af)";
  let startShare = 0;
  const arcs = pie.slices.map((slice) => {
    const arc = `<circle class="pie-slice" r="15.915" cx="21" cy="21" stroke="${sliceColor(slice.key)}" stroke-dasharray="${Math.max(0, slice.share - 0.6).toFixed(2)} ${(100 - Math.max(0, slice.share - 0.6)).toFixed(2)}" stroke-dashoffset="${(25 - startShare).toFixed(2)}"></circle>`;
    startShare += slice.share;
    return arc;
  }).join("");
  const legend = pie.slices.map((slice) => `<div class="pie-legend-row"><span><i style="background:${sliceColor(slice.key)}"></i>${escapeHtml(slice.name)}</span><b>${formatMoney(slice.amount)}</b><em>${Math.round(slice.share)}%</em></div>`).join("");
  return `<div class="pie-wrap"><svg viewBox="0 0 42 42" class="pie-chart" role="img" aria-label="Spending by category">${arcs}
      <text x="21" y="20.6" class="pie-total">$${Math.round(pie.total).toLocaleString("en-US")}</text><text x="21" y="25.5" class="pie-caption">spent</text></svg></div>
    <div class="pie-legend">${legend}</div>`;
}

function weekdayAnswerHtml(week) {
  const biggest = Math.max(1, ...week.totals);
  if (!week.totals.some((amount) => amount > 0)) return "";
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const bars = week.totals.map((amount, day) => `<div class="weekday-bar${day === week.biggestDay ? " is-top" : ""}"><b>${amount >= 1000 ? "$" + (amount / 1000).toFixed(1) + "k" : "$" + Math.round(amount)}</b><div class="weekday-column"><i style="height:${Math.max(3, Math.round((amount / biggest) * 100))}%"></i></div><span>${dayNames[day]}</span></div>`).join("");
  const fullDayName = new Date(Date.UTC(2026, 10, 1 + week.biggestDay)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return `<div class="answer-headline">${fullDayName}s cost the most: <b>${formatMoney(week.totals[week.biggestDay])}</b></div><div class="weekday-chart">${bars}</div>`;
}

function outlookAnswerHtml(outlook, lastMonthTotal, yearMonth) {
  const isCurrent = todayText().startsWith(yearMonth);
  const lastMonthName = monthLabel(previousYearMonth(yearMonth)).slice(0, 3);
  const difference = outlook.projectedTotal - lastMonthTotal;
  const compareLine = lastMonthTotal > 0 ? `<div class="answer-note">${trendPillHtml(difference, `${formatMoney(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than ${lastMonthName}`)}</div>` : "";
  return `<div class="insight-stats"><div class="insight-stat"><span>Average per day</span><b>${formatMoney(outlook.perDay)}</b></div>
      <div class="insight-stat"><span>${isCurrent ? "Month at this rate" : "Month total"}</span><b>${formatMoney(outlook.projectedTotal)}</b></div></div>
    ${compareLine}<div class="small insight-foot">${isCurrent ? `Based on ${outlook.daysSoFar} of ${outlook.daysInMonth} days. ` : ""}Card and bank purchases, bills not included.</div>`;
}

document.addEventListener("click", (event) => {
  const bubble = event.target.closest("[data-spending-question]");
  if (!bubble) return;
  const questionEntry = SPENDING_QUESTIONS.find(([questionKey]) => questionKey === bubble.dataset.spendingQuestion);
  const [key, icon] = questionEntry;
  const question = spendingQuestionText(questionEntry, spendingMonthShown);
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker answer-sheet";
  cover.innerHTML = `<div class="date-box"><button class="yd-back answer-back" data-answer-back aria-label="Back to questions">&#8249; Back</button><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-818cf8)">${icon}</span><span>${question}</span></div>
    <div class="answer-body">${spendingAnswers[key]}</div><div class="choice-list filter-actions"><button class="choice-button is-wide" data-answer-close><b>Done</b></button></div></div>`;
  cover.addEventListener("click", (closeEvent) => {
    if (closeEvent.target.closest("[data-answer-back]")) { cover.remove(); const launcher = document.querySelector('[data-open-questions="page-spending"]'); if (launcher) launcher.click(); return; }
    if (closeEvent.target === cover || closeEvent.target.closest("[data-answer-close]")) cover.remove();
  });
  document.getElementById("page-spending").appendChild(cover); // inside the page so the Spending styles apply
});

// "What's counted" (tap the big total): the total, then bills and each category that add up to it, each opening to its charges,
// and at the end what was left out. Built from the same sum as the page, so it can never tell another story.
function whatsCountedHtml(settings) {
  const store = loadTransactionStore();
  const { billCharges } = matchBills(settings, store, loadBillMarks(), todayText());
  const { month, bills, billsTotal, total } = monthSpendingTotals(store, nonBillCharges(settings, store, { billCharges }), billCharges, spendingMonthShown);
  const { transfers, savings, cardPayments, loanPayments } = notCountedInMonth(store, billCharges, spendingMonthShown, settings);
  const line = (name, amount) => `<div class="checking-line is-plain"><span>${name}</span><b>${amount}</b></div>`;
  const chargeLines = (charges) => charges.map((charge) => line(`${shortMonthDay(charge.date)} &middot; ${escapeHtml(merchantName(charge))}`, formatMoney(charge.amount))).join("");
  const fold = (key, name, amount, body) => checkingFoldHtml(escapeHtml(key), checkingRowInsideHtml(name, "", amount), body);
  const inAndOut = (moneyIn, moneyOut) => `${formatMoney(moneyIn)} in &middot; ${formatMoney(moneyOut)} out`;
  const leftOut = [
    transfers.items.length ? line("Transfers", inAndOut(transfers.totalIn, transfers.totalOut)) : "",
    savings.items.length ? line("Savings", inAndOut(savings.toSavings, savings.fromSavings)) : "",
    cardPayments ? line("Card payments", formatMoney(cardPayments)) : "",
    loanPayments ? line("Loan payments not on your Bills tab", formatMoney(loanPayments)) : "",
  ].join("");
  return checkingLeadHtml(monthLabel(spendingMonthShown), moneyHtml(total), "")
    + `<div class="checking-list">${bills.length ? fold("BILLS", "Bills and subscriptions", formatMoney(billsTotal), chargeLines(bills)) : ""}${month.categories.map((entry) => fold(entry.category, escapeHtml(entry.name), formatMoney(entry.total), chargeLines(entry.charges))).join("")}</div>`
    + `<div class="counted-out"><b>Not counted</b>${leftOut || line("Transfers, savings, card payments", "none")}</div>`;
}
document.addEventListener("click", (event) => { if (event.target.closest("[data-open-counted]")) openCheckingSheet("What's counted", whatsCountedHtml); });

function showSpendingPage(settings) {
  const page = document.getElementById("page-spending");
  const store = loadTransactionStore();
  const marks = loadBillMarks();
  const billMatches = matchBills(settings, store, marks, todayText());
  const isBill = (charge) => Boolean(billMatches.billCharges[charge.transaction_id]);
  const allCharges = spendingCharges(store);
  const charges = nonBillCharges(settings, store, billMatches);
  if (allCharges.length === 0) {

  if (!localStorage.getItem("finance_relay_address")) {
    page.innerHTML = `<div class="tile empty-start"><span class="empty-start-icon">&#128722;</span><b>Spending fills in from your bank</b><span>Link one and every charge sorts itself into categories, with budgets and questions to ask.</span><button class="add-dashed" data-setup-open="relay">+ Connect my bank</button><a class="empty-start-link" href="guide.html" target="_blank">How the bank link works</a></div>`;
    return;
  }
  page.innerHTML = `<h2>Spending</h2><div class="tile small">${localStorage.getItem("finance_relay_address") ? "No transactions yet. Tap the refresh button at the top. The bank shares about the last 90 days, and the app keeps everything it receives from then on." : ""}</div>`;
    return;
  }
  const months = monthsWithSpending(allCharges);
  if (!months.includes(spendingMonthShown)) spendingMonthShown = months[0];
  const position = months.indexOf(spendingMonthShown);
  const { month, bills: billRows, billsTotal, everythingElse: everythingElseTotal, total: spentTotal } = monthSpendingTotals(store, charges, billMatches.billCharges, spendingMonthShown);
  const transfers = transfersInMonth(store, spendingMonthShown, settings, isBill);
  const olderMonth = months[position + 1];
  const newerMonth = months[position - 1];
  const monthButton = (label, target) => target ? `<button class="small-button" data-spending-month="${target}">${label}</button>` : `<button class="small-button" disabled>${label}</button>`;

  // Bills and subscriptions in this month not seen yet.
  const notSeen = billsStillToPay(billMatches, spendingMonthShown);
  const neverCharged = (billMatches.byMonth[spendingMonthShown] || {}).neverCharged || [];
  const stillToPay = Math.round(notSeen.reduce((sum, bill) => sum + bill.amount, 0) * 100) / 100;
  const billsSharePercent = billsTotal > 0 ? Math.round((billsTotal / (billsTotal + everythingElseTotal)) * 100) : 0;
  const stillToPayLine = spendingMonthShown === todayText().slice(0, 7) ? `<div class="still-to-pay"><span class="still-to-pay-icon">&#9203;</span><span><b>${formatMoney(stillToPay)}</b> of bills and subscriptions still to pay this month</span></div>` : "";
  const billsTile = billRows.length || notSeen.length || neverCharged.length ? `<details class="tile category-tile spending-accent" style="--tile-accent:var(--warning)"><summary><div class="tile-row"><b>Bills and subscriptions</b><b>${formatMoney(billsTotal)}</b></div>
      <div class="small">${billRows.length} charge${billRows.length === 1 ? "" : "s"}</div></summary>
    ${billRows.map((charge) => {
      const markedByHand = billMatches.billCharges[charge.transaction_id] === "Marked by you";
      const button = markedByHand ? `<button class="mark-button" data-unmark-bill="${charge.transaction_id}">not a bill</button>` : "";
      return chargeRowHtml(settings, store, { ...charge, merchant_name: billMatches.billCharges[charge.transaction_id] + " · " + merchantName(charge) }, button);
    }).join("")}
    ${notSeen.length ? `<div class="open-group-label">Still to pay this month</div>${notSeen.map((bill) => openRowHtml(dateBadgeHtml(bill.expected), escapeHtml(bill.name), bill.overdue ? `<span class="pending-tag overdue-tag">\u26a0\ufe0f past due</span>` : `due ${shortMonthDay(bill.expected)}`, formatMoney(bill.amount), ` class="open-row open-row-faded"`)).join("")}` : ""}
    ${neverCharged.length ? `<div class="open-group-label">\u26a0\ufe0f Never charged (not counted)</div>${neverCharged.map((bill) => openRowHtml(dateBadgeHtml(bill.expected), escapeHtml(bill.name), `due ${shortMonthDay(bill.expected)}`, formatMoney(bill.amount), ` class="open-row open-row-faded"`)).join("")}` : ""}</details>` : "";

  const pending = charges.filter((charge) => charge.pending && charge.amount > 0 && charge.date.startsWith(spendingMonthShown)); // part of the total, so a pending transfer is not here
  const pendingTile = pending.length ? `<details class="tile category-tile spending-accent" style="--tile-accent:var(--warning)"><summary><div class="tile-row"><b>Pending</b><b class="amber-text">${formatMoney(pending.reduce((sum, charge) => sum + charge.amount, 0))}</b></div>
</summary>${pending.map((charge) => chargeRowHtml(settings, store, charge)).join("")}</details>` : "";

  const budgets = budgetsForMonth(settings, spendingMonthShown);
  const categoryRows = month.categories.map((entry) => {
    const limit = budgets[entry.category];
    const overBudget = limit > 0 && entry.total > limit;
    const budgetNote = limit > 0 ? ` · <span class="${overBudget ? "negative" : ""}">${formatMoney(entry.total)} of ${formatMoney(limit)} budget</span>` : "";
    return `<details class="tile category-tile spending-accent" style="--tile-accent:${CATEGORY_COLORS[entry.category] || "var(--muted-text)"}">
    <summary><div class="tile-row"><b>${escapeHtml(entry.name)}</b><b>${formatMoney(entry.total)}</b></div>
      <div class="bar"><div class="bar-fill" style="width:${entry.share}%${overBudget ? ";background:var(--bad)" : ""}"></div></div>
      <div class="small">${entry.share}% of the month · ${entry.charges.length} charge${entry.charges.length === 1 ? "" : "s"}${budgetNote}</div></summary>
    ${entry.charges.map((charge) => chargeRowHtml(settings, store, charge)).join("")}</details>`;
  }).join("");

  const isCurrentMonthShown = spendingMonthShown === todayText().slice(0, 7);


  const transferRows = transfers.items.map((transfer) => openRowHtml(dateBadgeHtml(transfer.date), escapeHtml(merchantName(transfer)), transfer.amount < 0 ? "money in" : "money out", `<span class="amount-nowrap ${transfer.amount < 0 ? "positive" : "negative"}">${transfer.amount < 0 ? "+" : "&minus;"}${formatMoney(Math.abs(transfer.amount))}</span>`, ` class="open-row charge-row transfer-row" data-charge-id="${escapeHtml(transfer.transaction_id)}"`)).join("");
  const netTransfers = Math.round((transfers.totalIn - transfers.totalOut) * 100) / 100;
  const transfersTile = transfers.items.length ? `<details class="tile category-tile spending-accent" style="--tile-accent:${netTransfers >= 0 ? "var(--good)" : "var(--bad)"}"><summary><div class="tile-row"><b>Transfers</b><b class="${netTransfers >= 0 ? "positive" : "negative"}">${netTransfers >= 0 ? "+" : "&minus;"}${formatMoney(Math.abs(netTransfers))}</b></div>
    <div class="small">${transfers.items.length} transfer${transfers.items.length === 1 ? "" : "s"} · not counted as spending</div></summary>${transferRows}</details>` : "";

  // Money moved to or from your savings (found by the savings words in Set up). Not spending, just shown here.
  const savingsMoves = savingsMovesInMonth(store, spendingMonthShown, settings);
  const netToSavings = Math.round((savingsMoves.toSavings - savingsMoves.fromSavings) * 100) / 100;
  const savingsRows = savingsMoves.items.map((move) => openRowHtml(dateBadgeHtml(move.date), escapeHtml(merchantName(move)), (move.amount > 0 ? "to savings" : "from savings") + (move.pending ? ' <span class="pending-tag">pending</span>' : ""), `<span class="amount-nowrap ${move.amount > 0 ? "positive" : "negative"}">${move.amount > 0 ? "+" : "&minus;"}${formatMoney(Math.abs(move.amount))}</span>`)).join(""); // into savings is +green, out of savings is -red
  const savingsTile = savingsMoves.items.length ? `<details class="tile category-tile spending-accent" style="--tile-accent:${netToSavings >= 0 ? "var(--good)" : "var(--bad)"}"><summary><div class="tile-row"><b>Savings</b><b class="${netToSavings >= 0 ? "positive" : "negative"}">${netToSavings >= 0 ? "+" : "&minus;"}${formatMoney(Math.abs(netToSavings))}</b></div>
    <div class="small">${formatMoney(savingsMoves.toSavings)} in · ${formatMoney(savingsMoves.fromSavings)} out · not counted as spending</div></summary>${savingsRows}</details>` : "";

  const biggestMerchant = Math.max(1, ...month.topMerchants.map((merchant) => merchant.amount));
  const merchantRows = month.topMerchants.map((merchant, position) => `<div class="place-row"><div class="tile-row"><span><span class="place-rank">${position + 1}</span>${escapeHtml(merchant.name)}</span><b>${formatMoney(merchant.amount)}</b></div>
    <div class="bar"><div class="bar-fill" style="width:${Math.round((merchant.amount / biggestMerchant) * 100)}%"></div></div></div>`).join("");

  const recurringTile = isCurrentMonthShown ? recurringTileHtml(settings, store) : "";
  // A finished month gets one small line at the bottom: what came in and what was left (or overspent).
  let monthResultLine = "";
  if (spendingMonthShown !== todayText().slice(0, 7)) {
    const earnedThatMonth = earnedInMonth(store, spendingMonthShown, settings).total;
    const netThatMonth = Math.round((earnedThatMonth - everythingElseTotal - billsTotal) * 100) / 100;
    monthResultLine = `<div class="month-result"><span class="month-result-item"><i class="dot dot-earned-past"></i>Earned <b>${formatMoney(earnedThatMonth)}</b></span>
      <span class="month-result-item">Net <b class="${netThatMonth >= 0 ? "positive" : "negative"}">${netThatMonth >= 0 ? "+" : "&minus;"}${formatMoney(Math.abs(netThatMonth))}</b></span><i class="month-result-line ${netThatMonth >= 0 ? "is-good" : "is-bad"}"></i></div>`;
  }
  const heroTile = `<div class="tile spend-hero"><div class="hero-label">${spendingMonthShown === todayText().slice(0, 7) ? "Total spent this month" : `Total spent in ${monthLabel(spendingMonthShown).split(" ")[0]}`}</div>
      <div class="huge-number" data-open-counted>${moneyHtml(spentTotal)}</div>
      <div class="split-bar"><div class="split-bills" style="width:${billsSharePercent}%"></div></div>
      <div class="spend-split">
        <div class="spend-split-card"><div class="spend-split-label"><span class="dot dot-bills"></span>Bills and subscriptions</div><div class="split-number">${formatMoney(billsTotal)}</div></div>
        <div class="spend-split-card"><div class="spend-split-label"><span class="dot dot-else"></span>Everything else</div><div class="split-number">${formatMoney(everythingElseTotal)}</div>${month.pendingTotal > 0 ? `<div class="spend-split-note">incl. ${formatMoney(month.pendingTotal)} pending</div>` : ""}</div>
      </div>
      ${stillToPayLine}${monthResultLine}<button class="counted-button" data-open-counted>What's counted &#8250;</button></div>`;
  // Every block by its key; Customize Spending decides the order and which are shown.
  const spendingBlocks = { hero: heroTile, review: reviewBlockHtml(settings, store, allCharges), owed: owedBlockHtml(settings, store), pending: pendingTile, categories: categoryRows,
    bills: billsTile, transfers: transfersTile, savings: savingsTile, recurring: recurringTile,
    questions: spendingQuestionsHtml({ settings, store, month, merchantRows, allCharges, charges, billsTotal,
      spentTotal, billsStillToPayTotal: stillToPay, savingsMoves, billCharges: billMatches.billCharges }) };
  const layout = spendingLayoutOf(settings);
  page.innerHTML = `<h2>Spending</h2>
    <div class="tile-row month-nav">${monthButton("‹", olderMonth)}<b>${monthLabel(spendingMonthShown)}</b>${monthButton("›", newerMonth)}</div>
    ${spendingToolbarHtml()}${savedFiltersHtml(settings)}<div id="spending-results" hidden></div>
    <div id="spending-main">${spendingBlocksWithDividers(layout.order.filter((key) => !layout.hidden.includes(key)), spendingBlocks)}
    <button class="customize-home" data-customize-spending>&#9881;&#65039; Customize Spending</button></div>`;
  refreshSpendingResults(settings);
}

document.addEventListener("click", (event) => {
  const monthButton = event.target.closest("[data-spending-month]");
  if (!monthButton) return;
  spendingMonthShown = monthButton.dataset.spendingMonth;
  earnedTileOpen = false;
  showSpendingPage(loadSettings());
});

document.addEventListener("click", (event) => {
  const markButton = event.target.closest("[data-mark-bill]");
  const unmarkButton = event.target.closest("[data-unmark-bill]");
  if (!markButton && !unmarkButton) return;
  event.preventDefault();
  const store = loadTransactionStore();
  const charge = store.transactions[(markButton || unmarkButton).dataset.markBill || (markButton || unmarkButton).dataset.unmarkBill];
  if (!charge) return;
  const key = billMarkKey(charge);
  const marks = loadBillMarks().filter((existing) => existing !== key);
  saveBillMarks(markButton ? [...marks, key] : marks);
  showSpendingPage(loadSettings());
  showBudgetPage(loadSettings()); // bills are left out of the budget bars
});

// Type in an upcoming paycheck (date and amount) or remove one. It lives in settings.paycheck.expected_paychecks.
document.addEventListener("click", (event) => {
  const addButton = event.target.closest("[data-typed-pay-add]");
  const removeButton = event.target.closest("[data-remove-typed-pay]");
  const toggleButton = event.target.closest("[data-toggle-typed-pay]");
  if (!addButton && !removeButton && !toggleButton) return;
  event.preventDefault();
  const settings = loadSettings();
  const typed = (settings.paycheck.expected_paychecks || []).filter((entry) => entry.date >= new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  let toastText;
  // The form can be on Home and on Spending at once, so read the boxes of the form that was tapped.
  const form = addButton ? addButton.closest(".add-pay") : null;
  const field = (name) => form.querySelector(`[data-field="${name}"]`);
  if (addButton) {
    const date = field("typed-pay-date").value;
    const amount = Number(field("typed-pay-amount").value);
    if (!date || !(amount > 0)) { field("typed-pay-message").textContent = "Pick the pay date and type the amount."; return; }
    settings.paycheck.expected_paychecks = [...typed.filter((entry) => entry.date !== date), { date, amount, in_balance: field("typed-pay-in-balance").value === "yes" }];
    toastText = `Paycheck of ${formatMoney(amount)} added for ${shortMonthDay(date)}.`;
  } else if (toggleButton) {
    const toggled = typed.find((entry) => entry.date === toggleButton.dataset.toggleTypedPay);
    settings.paycheck.expected_paychecks = typed.map((entry) => entry === toggled ? { ...entry, in_balance: !entry.in_balance } : entry);
    toastText = toggled && !toggled.in_balance ? "Marked as already in your balance." : "Marked as arriving that day.";
  } else {
    settings.paycheck.expected_paychecks = typed.filter((entry) => entry.date !== removeButton.dataset.removeTypedPay);
    toastText = "Upcoming paycheck removed.";
  }
  saveSettings(settings);
  earnedTileOpen = true;
  showEverything();
  showToast(toastText);
});

// The two "arrives that day / already in my balance" buttons in the add-paycheck form.
document.addEventListener("click", (event) => {
  const arrivalButton = event.target.closest("[data-pay-arrival]");
  if (!arrivalButton) return;
  event.preventDefault();
  arrivalButton.closest(".add-pay").querySelector('[data-field="typed-pay-in-balance"]').value = arrivalButton.dataset.payArrival;
  arrivalButton.parentElement.querySelectorAll("[data-pay-arrival]").forEach((button) => button.classList.toggle("is-on", button === arrivalButton));
});

// Pick a category for one charge. "Other..." asks for a new category name; "Back to automatic" clears your choice.
async function chooseCategoryForCharge(transactionId) {
  const settings = loadSettings();
  const charge = loadTransactionStore().transactions[transactionId];
  if (!settings || !charge) return;
  const overrides = settings.transaction_categories || {};
  const current = categoryOf(charge);
  const choices = spendingCategoryChoices(settings).map((category) => ({ title: categoryDisplayName(category), detail: "", value: category, current: category === current, color: CATEGORY_COLORS[category] || "var(--c-9ca3af)" }));
  // Other is only offered when that month has a budget for it; a budget with its own name (a trip, a project) is offered too.
  const monthBudgets = budgetsForMonth(settings, charge.date.slice(0, 7));
  const budgetedNames = Object.keys(monthBudgets).filter((category) => category !== "OTHER" && !choices.some((choice) => choice.value === category) && !oneTimeCategoryNames(settings).has(category));
  const otherPosition = choices.findIndex((choice) => choice.value === "OTHER");
  if (!("OTHER" in monthBudgets)) choices.splice(otherPosition, 1);
  choices.push(...budgetedNames.map((category) => ({ title: categoryDisplayName(category), detail: "", value: category, current: category === current, color: CATEGORY_COLORS[category] || "var(--c-d4a574)" })));
  // This month's one-time budgets (a gift, a trip) come first, so a charge can go straight into one.
  const oneTimeNames = oneTimeCategoryNames(settings);
  const oneTimeChoices = oneTimeBudgetsFor(settings, charge.date.slice(0, 7)).map((extra) => ({ title: `${extra.name}`, detail: "One-time budget", value: extra.category, current: extra.category === current, color: "var(--c-f472b6)", wide: true, icon: oneTimeIcon(extra.kind), tint: "var(--c-f472b6)" }));
  choices.splice(0, choices.length, ...oneTimeChoices, ...choices.filter((choice) => !oneTimeNames.has(choice.value)));
  choices.push({ title: "New category\u2026", detail: "Type a name", value: "__new__", wide: true, icon: "+", tint: "var(--c-a78bfa)" });
  if (overrides[transactionId]) choices.push({ title: "Back to automatic", detail: "Use the keyword rules again", value: "__auto__", wide: true, icon: "&#8634;", tint: "var(--c-9ca3af)" });
  const hasNote = chargeNoteOf(charge).note || chargeNoteOf(charge).tags.length;
  choices.unshift({ title: hasNote ? "Edit note and tags" : "Add a note or tags", detail: "", value: "__note__", wide: true, icon: "&#128221;", tint: "var(--c-fbbf24)" });
  const payback = (settings.charge_flags || {})[transactionId] && settings.charge_flags[transactionId].payback;
  if (charge.amount > 0) choices.unshift({ title: payback ? `${payback.who} pays you back` : "Someone pays me back", detail: payback ? "Change, mark paid back or stop" : "A friend's share, a work expense", value: "__payback__", wide: true, icon: "&#128184;", tint: "var(--c-34d399)" });
  if (charge.amount > 0) choices.unshift({ title: "Split across categories", detail: "Part groceries, part household", value: "__split__", wide: true, icon: "&#9986;&#65039;", tint: "var(--c-5aa2ff)" });
  if ((settings.charge_splits || {})[transactionId]) choices.unshift({ title: "Undo split", detail: "Back to one category", value: "__unsplit__", wide: true, icon: "&#8634;", tint: "var(--c-5aa2ff)" });
  // "Mark as bill" lives in this sheet (hold a charge); a charge you marked by hand offers "Not a bill" instead.
  const isMarkedBill = loadBillMarks().includes(billMarkKey(charge));
  const billAction = isMarkedBill ? { label: "&#10005; Not a bill", value: "__unmark_bill__" } : { label: "&#129534; Mark as bill", value: "__mark_bill__" };
  const picked = await askChoice(`${merchantName(charge)} \u00b7 ${formatMoney(charge.amount)}`, choices, "category-picker charge-sheet", billAction);
  if (!picked) return;
  if (picked === "__split__") { splitCharge(transactionId); return; }
  if (picked === "__unsplit__") { undoSplit(transactionId); return; }
  if (picked === "__note__") { editChargeNote(transactionId); return; }
  if (picked === "__payback__") { openPaybackChoices(transactionId); return; }
  if (picked === "__mark_bill__" || picked === "__unmark_bill__") {
    const key = billMarkKey(charge);
    const marks = loadBillMarks().filter((existing) => existing !== key);
    saveBillMarks(picked === "__mark_bill__" ? [...marks, key] : marks);
    showSpendingKeepingOpen(settings);
    showToast(picked === "__mark_bill__" ? `${merchantName(charge)} marked as a bill.` : `${merchantName(charge)} is not a bill anymore.`);
    if (picked === "__mark_bill__") offerToAddBill(charge);
    return;
  }
  const openTiles = [...document.querySelectorAll("#page-spending details")].map((tile) => tile.open);
  let category = picked;
  if (picked === "__new__") {
    category = await new Promise((resolve) => {
      let typedName = "";
      openSetupItemSheet({ title: "New category", icon: "&#127991;&#65039;", accent: "var(--c-5aa2ff)", saveLabel: "Create",
        fields: [{ id: "name", label: "Name", placeholder: "for example: Pets" }],
        save: (values) => { typedName = String(values.name || "").trim(); if (!typedName) return "Type a name."; } }, () => resolve(typedName));
    });
    if (!category) return;
  }
  settings.transaction_categories = { ...overrides };
  if (category === "__auto__") delete settings.transaction_categories[transactionId];
  else settings.transaction_categories[transactionId] = category === "Other" ? "OTHER" : category;
  const ruleSaved = category === "__auto__" ? "" : await askAboutMerchantRule(settings, charge, settings.transaction_categories[transactionId] || "OTHER");
  saveSettings(settings);
  setTransactionCategories(settings.transaction_categories);
  setMerchantRules(settings.merchant_rules);
  setSavingsAccountWords(settings.transfers_ignore_text);
  showSpendingPage(settings);
  showBudgetPage(settings); // the Budget tab counts this charge in its new category too
  [...document.querySelectorAll("#page-spending details")].forEach((tile, position) => { tile.open = Boolean(openTiles[position]); });
  const movedTo = categoryDisplayName(settings.merchant_rules && ruleSaved ? settings.merchant_rules.find((rule) => rule.text === ruleSaved).category : settings.transaction_categories[transactionId]);
  showToast(category === "__auto__" ? "Back to automatic." : ruleSaved ? `Rule saved: every \u201c${ruleSaved}\u201d charge goes to ${movedTo}.` : `Moved to ${movedTo}.`);
}

// After "Mark as bill": offer to make it a monthly item on the Bills tab (and in Set up), filled in from the charge.
// Marking alone only tags that one charge; a Bills tab item is expected every month and matched to future charges.
async function offerToAddBill(charge) {
  const name = merchantName(charge);
  const kind = await askChoice(`Add ${name} to your Bills tab?`, [
    { title: "Yes, a bill or subscription", detail: "Shows under Subscriptions", value: "sub", wide: true, color: "var(--c-a78bfa)" },
    { title: "Yes, an expense", detail: "Shows under Expenses (rent, insurance, utilities)", value: "expense", wide: true, color: "var(--c-5aa2ff)" },
    { title: "No, just this charge", detail: "Keep it marked as a bill, nothing else", value: "no", wide: true, color: "var(--c-94a3b8)" },
  ], "category-picker");
  if (!kind || kind === "no") return;
  const settings = loadSettings();
  const store = loadTransactionStore();
  const chargeCard = cardKeyForAccount(settings, store.accounts[charge.account_id]);
  const payers = ["checking", ...Object.keys(settings.credit_cards)];
  const matchWords = nameWords(name).slice(0, 2); // future charges match on these words, so a new amount still counts
  openSetupItemSheet({
    title: "New monthly item", icon: "&#129534;", accent: kind === "expense" ? "var(--c-5aa2ff)" : "var(--c-a78bfa)", saveLabel: "Add to Bills",
    fields: [
      { id: "name", label: "Name", value: name },
      { id: "amount", label: "Amount each month ($)", value: charge.amount, isMoney: true },
      { id: "day", label: "Day of the month it's charged", value: Number(charge.date.slice(8, 10)), type: "number" },
      { id: "payer", label: "Paid from", value: chargeCard || "checking", chips: payers.map((key) => [key, payerName(settings, key), payerColor(settings, key)]) },
    ],
    save: (values) => {
      const day = Number(values.day);
      if (!String(values.name || "").trim()) return "Give it a name.";
      if (!(values.amount > 0)) return "Amount needs to be more than 0.";
      if (!(Number.isInteger(day) && day >= 1 && day <= 31)) return "Day should be one number from 1 to 31.";
      const item = { name: values.name.trim(), amount: Math.round(values.amount * 100) / 100, day_of_month: day };
      if (matchWords.length) item.charge_text_contains = matchWords;
      if (kind === "expense") item.is_expense = true;
      if (values.payer === "checking") settings.monthly_bills_paid_from_checking.push(item);
      else settings.subscriptions_charged_to_cards.push({ ...item, card: values.payer });
    },
  }, () => {
    saveSettings(settings);
    showEverything();
    showToast(`${name} added to Bills ${kind === "expense" ? "(Expenses)" : "(Subscriptions)"}. Hold it there to change it.`);
  });
}
