// Extras on the Spending page: search and filter, this month vs last month, daily pace, budgets,
// the recurring-charge detector and merchant rules. The math lives in spending-tools.js.

let spendingFilter = emptySpendingFilter(); // kept in memory only, so the page opens normally next time
let spendingSearchTimer = null;
const RECURRING_DISMISSED_KEY = "finance_os_recurring_dismissed";

function loadDismissedRecurring() {
  try { return JSON.parse(localStorage.getItem(RECURRING_DISMISSED_KEY)) || []; } catch (error) { return []; }
}

// ---- Search box and Filter button, above everything else on the page.
function spendingToolbarHtml() {
  return `<div class="spend-tools"><div class="spend-search${spendingFilter.search ? " has-text" : ""}"><input id="spending-search" type="search" placeholder="Search charges" autocomplete="off" autocapitalize="off" value="${escapeHtml(spendingFilter.search)}">
    <button class="spend-search-clear" data-clear-search aria-label="Clear search">&#10005;</button></div>
    <button id="spending-filter-button" class="filter-chip"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>Filter</button></div>`;
}

function describeSpendingFilter(settings, store) {
  const filter = spendingFilter;
  const parts = [];
  if (filter.search.trim()) parts.push(`“${filter.search.trim()}”`);
  if (filter.cards.length) parts.push(filter.cards.map((accountId) => cardNameForAccount(settings, store, accountId)).join(", "));
  if (filter.categories.length) parts.push(filter.categories.map(categoryDisplayName).join(", "));
  if (filter.minAmount != null && filter.maxAmount != null) parts.push(`${formatMoney(filter.minAmount)} to ${formatMoney(filter.maxAmount)}`);
  else if (filter.minAmount != null) parts.push(`${formatMoney(filter.minAmount)} and up`);
  else if (filter.maxAmount != null) parts.push(`up to ${formatMoney(filter.maxAmount)}`);
  if (filter.pendingOnly) parts.push("pending only");
  const periodLabel = SPENDING_PERIODS.find(([key]) => key === filter.period)[1];
  parts.push(filter.period === "shown" ? monthLabel(spendingMonthShown) : periodLabel);
  return parts.join(" · ");
}

// Shows the matching charges in place of the usual tiles while a search or filter is on, and the usual tiles otherwise.
function refreshSpendingResults(settings) {
  const results = document.getElementById("spending-results");
  const main = document.getElementById("spending-main");
  const filterButton = document.getElementById("spending-filter-button");
  if (!results || !main) return;
  const searchOnly = { ...spendingFilter, search: "" };
  if (filterButton) filterButton.classList.toggle("is-on", spendingFilterIsOn(searchOnly));
  const on = spendingFilterIsOn(spendingFilter);
  results.hidden = !on;
  main.hidden = on;
  if (!on) { results.innerHTML = ""; return; }
  const store = loadTransactionStore();
  const matches = filterCharges(spendingCharges(store), spendingFilter, spendingMonthShown, todayText());
  const totals = chargeTotals(matches);
  const rows = matches.slice(0, 150).map((charge) => chargeRowHtml(settings, store, charge)).join("");
  results.innerHTML = `<div class="tile"><div class="small">${escapeHtml(describeSpendingFilter(settings, store))}</div>
      <div class="huge-number">${formatMoney(totals.total)}</div>
      <div class="split-columns"><div><div class="small">Charges</div><div class="split-number">${totals.count}</div></div>
        <div class="split-right"><div class="small">Average · biggest</div><div class="split-number">${formatMoney(totals.average)} · ${formatMoney(totals.biggest)}</div></div></div></div>
    <div class="tile">${rows || `<div class="small">No charges match.</div>`}${matches.length > 150 ? `<div class="small">Showing the newest 150 of ${matches.length}. Narrow the filter to see the rest.</div>` : ""}</div>`;
}

document.addEventListener("input", (event) => {
  if (event.target.id !== "spending-search") return;
  spendingFilter.search = event.target.value;
  event.target.parentElement.classList.toggle("has-text", event.target.value !== "");
  clearTimeout(spendingSearchTimer);
  spendingSearchTimer = setTimeout(() => refreshSpendingResults(loadSettings()), 150);
});

// The round x in the search box empties it in one tap and keeps the keyboard up for a new word.
document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-clear-search]")) return;
  event.preventDefault();
  const searchBox = document.getElementById("spending-search");
  spendingFilter.search = "";
  searchBox.value = "";
  searchBox.parentElement.classList.remove("has-text");
  searchBox.focus();
  refreshSpendingResults(loadSettings());
  showToast("Search cleared.");
});

// The filter sheet: cards, categories, an amount range, pending only and which months, then Show.
function openSpendingFilter(settings) {
  const store = loadTransactionStore();
  const draft = { ...spendingFilter, cards: new Set(spendingFilter.cards), categories: new Set(spendingFilter.categories) };
  const accountIds = Object.keys(store.accounts).filter((accountId) => ["credit", "depository"].includes(store.accounts[accountId].type));
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet";
  const readAmounts = () => {
    const low = cover.querySelector("#spend-filter-min");
    const high = cover.querySelector("#spend-filter-max");
    if (low) draft.minAmount = low.value === "" ? null : Number(low.value);
    if (high) draft.maxAmount = high.value === "" ? null : Number(high.value);
  };
  const chip = (isOn, attribute, value, color, label) => `<button class="choice-button${isOn ? " is-current" : ""}" ${attribute}="${escapeHtml(value)}" style="--dot:${color}"><i class="choice-dot"></i><b>${escapeHtml(label)}</b></button>`;
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question">Filter spending</div>
      <div class="filter-label">Card or account <span class="small">(none picked = all)</span></div>
      <div class="choice-list">${accountIds.map((accountId) => chip(draft.cards.has(accountId), "data-card", accountId, "var(--accent)", cardNameForAccount(settings, store, accountId))).join("")}</div>
      <div class="filter-label">Category</div>
      <div class="choice-list">${spendingCategoryChoices(settings).map((category) => chip(draft.categories.has(category), "data-category", category, CATEGORY_COLORS[category] || "#9ca3af", categoryDisplayName(category))).join("")}</div>
      <div class="filter-label">Amount</div>
      <div class="filter-amounts"><input id="spend-filter-min" type="number" inputmode="decimal" placeholder="From ($)" value="${draft.minAmount ?? ""}"><input id="spend-filter-max" type="number" inputmode="decimal" placeholder="To ($)" value="${draft.maxAmount ?? ""}"></div>
      <div class="choice-list">${chip(draft.pendingOnly, "data-pending-toggle", "yes", "var(--warning)", "Pending only")}</div>
      <div class="filter-label">Months</div>
      <div class="choice-list">${SPENDING_PERIODS.map(([key, label]) => chip(draft.period === key, "data-period", key, "var(--accent)", label)).join("")}</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-filter-apply><b>Show</b></button><button class="choice-button is-wide" data-filter-reset><b>Clear filters</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    const toggle = (set, value) => { set.has(value) ? set.delete(value) : set.add(value); };
    const cardButton = event.target.closest("[data-card]");
    const categoryButton = event.target.closest("[data-category]");
    const periodButton = event.target.closest("[data-period]");
    const pendingButton = event.target.closest("[data-pending-toggle]");
    if (cardButton || categoryButton || periodButton || pendingButton) {
      readAmounts();
      if (cardButton) toggle(draft.cards, cardButton.dataset.card);
      if (categoryButton) toggle(draft.categories, categoryButton.dataset.category);
      if (periodButton) draft.period = periodButton.dataset.period;
      if (pendingButton) draft.pendingOnly = !draft.pendingOnly;
      draw();
      return;
    }
    const apply = event.target.closest("[data-filter-apply]");
    const reset = event.target.closest("[data-filter-reset]");
    if (!apply && !reset && event.target !== cover) return;
    if (apply) {
      readAmounts();
      spendingFilter = { ...draft, cards: [...draft.cards], categories: [...draft.categories], search: spendingFilter.search };
    }
    if (reset) {
      spendingFilter = emptySpendingFilter();
      const searchBox = document.getElementById("spending-search");
      if (searchBox) searchBox.value = "";
    }
    cover.remove();
    if (apply || reset) refreshSpendingResults(settings);
  });
  document.body.appendChild(cover);
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("#spending-filter-button")) return;
  const settings = loadSettings();
  if (settings) openSpendingFilter(settings);
});

// A small rounded pill for a change: up is soft red (more spending), down is soft green.
function trendPillHtml(difference, text) {
  const direction = difference > 0 ? "is-up" : difference < 0 ? "is-down" : "is-flat";
  const arrow = difference > 0 ? "&#9650; " : difference < 0 ? "&#9660; " : "";
  return `<span class="trend-pill ${direction}">${arrow}${text}</span>`;
}

// ---- This month against last month, by category (last month cut at the same day while this month is still going).
function vsLastMonthHtml(charges, yearMonth) {
  const isCurrent = yearMonth === todayText().slice(0, 7);
  const upToDay = isCurrent ? Number(todayText().slice(8, 10)) : 31;
  const comparison = monthComparison(charges, yearMonth, upToDay);
  if (!comparison.hasPrevious) return "";
  const percent = comparison.previousTotal > 0 ? Math.round((Math.abs(comparison.difference) / comparison.previousTotal) * 100) : 0;
  const lastMonthName = monthLabel(comparison.previousMonth).slice(0, 3);
  const headPill = comparison.difference === 0 ? trendPillHtml(0, "Same as last month") : trendPillHtml(comparison.difference, `${formatMoney(Math.abs(comparison.difference))} ${comparison.difference > 0 ? "more" : "less"} \u00b7 ${percent}%`);
  const biggest = Math.max(1, ...comparison.categories.map((entry) => Math.max(entry.total, entry.previousTotal)));
  const rows = comparison.categories.slice(0, 6).map((entry) => `<div class="vs-row" style="--row-color:${CATEGORY_COLORS[entry.category] || "#9ca3af"}">
      <div class="vs-row-head"><span class="vs-name"><i class="vs-dot"></i>${escapeHtml(entry.name)}</span>${entry.difference === 0 ? trendPillHtml(0, "same") : trendPillHtml(entry.difference, (entry.difference > 0 ? "+" : "&minus;") + formatMoney(Math.abs(entry.difference)))}</div>
      <div class="vs-bars"><div class="vs-bar"><i style="width:${Math.round((entry.total / biggest) * 100)}%"></i></div><div class="vs-bar is-last"><i style="width:${Math.round((entry.previousTotal / biggest) * 100)}%"></i></div></div>
      <div class="vs-row-foot"><span>${formatMoney(entry.total)} ${isCurrent ? "now" : "in " + monthLabel(yearMonth).slice(0, 3)}</span><span>${formatMoney(entry.previousTotal)} in ${lastMonthName}</span></div></div>`).join("");
  return `<details class="tile category-tile spending-accent insight-tile" style="--tile-accent:#818cf8"><summary><div class="insight-head"><b>Vs last month</b>${headPill}</div>
      <div class="insight-stats"><div class="insight-stat"><span>${isCurrent ? "This month so far" : monthLabel(yearMonth).split(" ")[0]}</span><b>${formatMoney(comparison.total)}</b></div>
        <div class="insight-stat"><span>${lastMonthName}${isCurrent ? ` by day ${upToDay}` : ""}</span><b>${formatMoney(comparison.previousTotal)}</b></div></div></summary>
    ${rows}<div class="small insight-foot">Bright bar is ${isCurrent ? "this month" : monthLabel(yearMonth).slice(0, 3)}, faded bar is ${lastMonthName}.</div></details>`;
}

// ---- Daily pace: a running total through the month, this month against last month.
function paceTileHtml(allCharges, yearMonth) {
  const pace = dailyPace(allCharges, yearMonth, todayText());
  if (pace.thisMonth.length === 0 || (!pace.hasLastMonth && pace.thisToDate <= 0)) return "";
  const width = 300;
  const height = 120;
  const pad = 8;
  const top = Math.max(1, ...pace.thisMonth, ...pace.lastMonth);
  const x = (day) => pad + ((day - 1) / Math.max(1, pace.daysInMonth - 1)) * (width - 2 * pad);
  const y = (amount) => height - pad - (Math.max(0, amount) / top) * (height - 2 * pad);
  const line = (series) => series.map((amount, position) => `${x(position + 1).toFixed(1)},${y(amount).toFixed(1)}`).join(" ");
  const lastPoint = pace.thisMonth.length;
  const areaUnderThisMonth = `${line(pace.thisMonth)} ${x(lastPoint).toFixed(1)},${height - pad} ${x(1).toFixed(1)},${height - pad}`;
  const headPill = !pace.hasLastMonth ? "" : pace.difference === 0 ? trendPillHtml(0, "On last month's pace") : trendPillHtml(pace.difference, `${formatMoney(Math.abs(pace.difference))} ${pace.difference > 0 ? "ahead" : "behind"}`);
  const thisMonthName = monthLabel(yearMonth).slice(0, 3);
  const isCurrentPace = yearMonth === todayText().slice(0, 7);
  const lastMonthName = monthLabel(previousYearMonth(yearMonth)).slice(0, 3);
  return `<div class="tile spending-accent insight-tile pace-tile" style="--tile-accent:var(--accent)"><div class="insight-head"><b>Spending pace</b>${headPill}</div>
    <div class="small insight-sub">Running total through the month${pace.hasLastMonth ? `, against ${lastMonthName}` : ""}</div>
    <svg viewBox="0 0 ${width} ${height}" class="pace-chart" role="img" aria-label="Running spending total by day, this month and last month">
      <defs><linearGradient id="pace-fill-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity="0.28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
      <polygon class="pace-area" points="${areaUnderThisMonth}"/>
      ${pace.hasLastMonth ? `<polyline class="pace-last" points="${line(pace.lastMonth)}"/>` : ""}<polyline class="pace-this" points="${line(pace.thisMonth)}"/>
      <circle class="pace-halo" cx="${x(lastPoint).toFixed(1)}" cy="${y(pace.thisToDate).toFixed(1)}" r="9"/><circle class="pace-dot" cx="${x(lastPoint).toFixed(1)}" cy="${y(pace.thisToDate).toFixed(1)}" r="4"/></svg>
    <div class="pace-axis"><span>Day 1</span><span>Day ${pace.daysInMonth}</span></div>
    <div class="insight-stats"><div class="insight-stat"><span><i class="dot pace-key-this"></i>${isCurrentPace ? `${thisMonthName} by day ${pace.lastDayShown}` : `${thisMonthName} total`}</span><b>${formatMoney(pace.thisToDate)}</b></div>
      ${pace.hasLastMonth ? `<div class="insight-stat"><span><i class="dot pace-key-last"></i>${isCurrentPace ? `${lastMonthName} by day ${pace.lastDayShown}` : `${lastMonthName} total`}</span><b>${formatMoney(pace.lastAtSameDay)}</b></div>` : ""}</div>
    <div class="small insight-foot">Card and bank purchases. Transfers are left out.</div></div>`;
}

// ---- Budgets: a monthly limit per category. The open block starts with a summary (a ring for spent of the total, what is
// left, days left and a safe amount a day, and how many are on track / close / over). Each budget card leads with what is
// left; its bar fills in the category's color, a thin tick marks today and a faint outline shows where it lands by month end.
// Under the cards: spending with no budget yet (tap to add one), then Plan and Add. Hold a card to edit, hold and drag to
// move, swipe to delete.
function budgetsTileHtml(settings, month) {
  const rows = budgetRows(settings, month);
  const isCurrentMonth = spendingMonthShown === todayText().slice(0, 7);
  const [year, monthNumber] = spendingMonthShown.split("-").map(Number);
  const daysInShownMonth = new Date(year, monthNumber, 0).getDate();
  const today = isCurrentMonth ? Number(todayText().slice(8, 10)) : daysInShownMonth;
  const daysLeftIncludingToday = daysInShownMonth - today + 1;
  const monthPacePercent = Math.round((today / daysInShownMonth) * 100);
  const projections = Object.fromEntries(budgetProjections(rows, today, daysInShownMonth).map((row) => [row.category, row.projected]));
  const wholeDollars = (amount) => "$" + Math.round(Math.abs(amount)).toLocaleString("en-US");
  // Which card to use for each budget, from the card playbook (Cards tab).
  let cardForKind = {};
  try { cardForKind = playbookMainCardByKind(settings); } catch (error) { cardForKind = {}; }
  const stateColor = (row) => row.state === "over" ? "#e88b8b" : CATEGORY_COLORS[row.category] || "var(--accent)";
  const cards = rows.map((row) => {
    const projected = projections[row.category];
    const headingOver = isCurrentMonth && row.state !== "over" && projected > row.limit;
    const landsPercent = isCurrentMonth ? Math.min(100, Math.round((projected / row.limit) * 100)) : 0;
    const rightNote = !isCurrentMonth ? `${row.percent}% used`
      : headingOver ? `<span class="budget-heading-over">heading to ${wholeDollars(projected)}</span>`
      : row.left > 0 ? `about ${wholeDollars(row.left / daysLeftIncludingToday)} a day` : "";
    return `<div class="charge-row budget-card budget-${row.state}${headingOver ? " budget-heading" : ""}" data-budget-key="${escapeHtml(row.category)}" style="--budget-color:${stateColor(row)};--category-color:${CATEGORY_COLORS[row.category] || "#9ca3af"}">
      <div class="budget-head"><span class="budget-name"><i class="budget-dot"></i>${escapeHtml(row.name)}</span><span class="budget-left-amount">${row.left >= 0 ? `${wholeDollars(row.left)} <em>left</em>` : `${wholeDollars(row.left)} <em>over</em>`}</span></div>
      <div class="budget-track">${landsPercent > row.percent ? `<i class="budget-lands" style="width:${landsPercent}%"></i>` : ""}<div class="budget-fill" style="width:${Math.min(100, row.percent)}%"></div>${isCurrentMonth ? `<i class="budget-pace" style="left:${monthPacePercent}%"></i>` : ""}</div>
      <div class="budget-foot"><span>${wholeDollars(row.spent)} of ${wholeDollars(row.limit)}</span><span>${rightNote}</span></div>
      ${cardForKind[rewardKindForCategory(row.category)] ? `<div class="budget-card-pay">&#128179; ${escapeHtml(cardForKind[rewardKindForCategory(row.category)].name)} &middot; ${cardForKind[rewardKindForCategory(row.category)].rate}x</div>` : ""}
      <button class="remove-link" data-remove-budget="${escapeHtml(row.category)}">remove</button></div>`;
  }).join("");
  const totalSpent = rows.reduce((sum, row) => sum + row.spent, 0);
  const totalLimit = rows.reduce((sum, row) => sum + row.limit, 0);
  const totalLeft = totalLimit - totalSpent;
  const counts = { ok: 0, near: 0, over: 0 };
  rows.forEach((row) => { counts[row.state]++; });
  const usedPercent = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const summary = rows.length ? `<div class="budget-summary">
      <div class="budget-ring" style="--ring-percent:${Math.min(100, usedPercent)};--ring-color:${totalLeft < 0 ? "#e88b8b" : usedPercent > monthPacePercent + 5 && isCurrentMonth ? "#e6b85c" : "#7fe3bb"}"><b>${usedPercent}%</b><small>used</small></div>
      <div class="budget-summary-text"><div class="budget-summary-left ${totalLeft < 0 ? "negative" : ""}">${wholeDollars(totalLeft)} <em>${totalLeft >= 0 ? "left" : "over"}</em></div>
        <div class="small">${wholeDollars(totalSpent)} of ${wholeDollars(totalLimit)}${isCurrentMonth ? ` · ${daysLeftIncludingToday} day${daysLeftIncludingToday === 1 ? "" : "s"} left${totalLeft > 0 ? ` · about ${wholeDollars(totalLeft / daysLeftIncludingToday)} a day` : ""}` : ` in ${monthLabel(spendingMonthShown).split(" ")[0]}`}</div>
        <div class="budget-counts">${counts.ok ? `<span class="is-ok">${counts.ok} on track</span>` : ""}${counts.near ? `<span class="is-near">${counts.near} close</span>` : ""}${counts.over ? `<span class="is-over">${counts.over} over</span>` : ""}</div></div></div>` : "";
  // Spending this month in categories with no budget: tap one to give it a budget.
  const budgeted = new Set(rows.map((row) => row.category));
  const unbudgeted = month.categories.filter((entry) => !budgeted.has(entry.category) && entry.total > 0).sort((first, second) => second.total - first.total).slice(0, 6);
  const unbudgetedHtml = unbudgeted.length ? `<div class="budget-section-label">No budget yet</div><div class="budget-unset">${unbudgeted.map((entry) => `<button data-budget-for="${escapeHtml(entry.category)}" style="--category-color:${CATEGORY_COLORS[entry.category] || "#9ca3af"}"><i class="budget-dot"></i>${escapeHtml(entry.name)} <b>${wholeDollars(entry.total)}</b><span>+</span></button>`).join("")}</div>` : "";
  // Which set this month uses: its own plan, your usual budgets, or (before usual budgets were set) the last month's.
  const source = budgetSourceForMonth(settings, spendingMonthShown);
  const shownName = monthLabel(spendingMonthShown).split(" ")[0];
  const sourceButtons = [
    source === "month" && settings.usual_budgets ? `<button data-budget-use-usual="${spendingMonthShown}">Use usual instead</button>` : "",
    source !== "usual" && rows.length ? `<button data-budget-make-usual="${spendingMonthShown}">Make these my usual</button>` : "",
  ].join("");
  const sourceLine = rows.length ? `<div class="budget-source"><span>${source === "month" ? `&#128197; ${shownName} plan, just this month` : source === "usual" ? "&#128257; Your usual budgets" : "&#128257; Same as last month"}</span>${sourceButtons}</div>` : "";
  const nextMonthKey = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
  const nextMonthReady = (settings.monthly_budgets || {})[nextMonthKey] ? `<div class="small budget-next-ready">&#128197; ${monthLabel(nextMonthKey).split(" ")[0]} plan is ready: it starts on the 1st.</div>` : "";
  const note = !rows.length ? "None set yet" : counts.over ? `<span class="negative">${counts.over} over budget</span>` : `<span class="positive">All on track</span>`;
  const totals = rows.length ? `<span class="budget-amounts"><b>${wholeDollars(totalLeft)}</b> ${totalLeft >= 0 ? "left" : "over"}</span>` : "";
  const hint = rows.length ? `<div class="small budget-hint">Hold to change · hold and drag to move · swipe to delete${isCurrentMonth ? ". White tick = today, outline = where it lands." : "."}</div>` : "";
  return `<details class="tile category-tile spending-accent budget-tile no-swipe-parent" style="--tile-accent:#8b9cf7"><summary><div class="tile-row"><b>Budgets</b>${totals}</div><div class="small">${note}</div></summary>
    ${summary}${sourceLine}${cards}${nextMonthReady}${unbudgetedHtml}
    <div class="budget-actions"><button class="budget-plan" data-plan-budgets="yes"><span class="budget-plan-icon">&#10024;</span><span><b>Plan my budgets</b><em>From pay and usual spending</em></span></button>
    <button class="budget-add" data-add-budget="yes"><b>+</b><span>Add a budget</span></button></div>${hint}</details>`;
}

// How much went to one category in a month (bills left out, like the budget bars).
function categorySpentInMonth(settings, category, yearMonth) {
  const store = loadTransactionStore();
  const month = monthlyBreakdown(nonBillCharges(settings, store, matchBills(settings, store, loadBillMarks(), todayText())), yearMonth);
  return (month.categories.find((entry) => entry.category === category) || {}).total || 0;
}

// Where a budget change goes by default: a month with its own plan, or a past month, changes just that month;
// otherwise it changes your usual budgets (used by every month without its own plan).
function defaultBudgetScope(settings) {
  const month = spendingMonthShown || todayText().slice(0, 7);
  return budgetSourceForMonth(settings, month) === "month" || month < todayText().slice(0, 7) ? "month" : "usual";
}

// Changes one budget: scope "usual" changes your usual budgets, "month" only the month on screen.
function saveBudget(settings, category, limit, scope = defaultBudgetScope(settings)) {
  const month = spendingMonthShown || todayText().slice(0, 7);
  const budgets = scope === "usual" && settings.usual_budgets ? { ...settings.usual_budgets.budgets } : budgetsForMonth(settings, month);
  if (limit > 0) budgets[category] = limit; else delete budgets[category];
  if (scope === "usual") setUsualBudgets(settings, budgets, month); else setBudgetsForMonth(settings, month, budgets);
  saveSettings(settings);
  showSpendingKeepingOpen(settings);
}

// Bottom sheet to set or change a category's monthly budget, with last month's spending as a one-tap suggestion.
function openBudgetSheet(category) {
  const settings = loadSettings();
  const shownMonth = spendingMonthShown || todayText().slice(0, 7);
  const current = budgetsForMonth(settings, shownMonth)[category];
  const roundUpTo = (amount, step) => Math.ceil(amount / step) * step;
  // One-tap amounts: your usual (average of the last full months), last month, and this month so far.
  const usual = (budgetPlannerData(settings, shownMonth).averages.find((entry) => entry.category === category) || {}).average || 0;
  const lastMonthSpent = categorySpentInMonth(settings, category, previousYearMonth(shownMonth));
  const shownMonthSpent = categorySpentInMonth(settings, category, shownMonth);
  const quickAmounts = [["Average", usual], ["Last month", lastMonthSpent]].filter(([, amount]) => amount > 0).map(([label, amount]) => [label, amount, roundUpTo(amount, 10)]);
  const color = CATEGORY_COLORS[category] || "#9ca3af";
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor budget-sheet";
  cover.style.setProperty("--sheet-accent", color);
  let typed = current ? String(current) : "";
  let errorText = "";
  let scope = defaultBudgetScope(settings);
  const shownMonthName = monthLabel(shownMonth).split(" ")[0];
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:${color}"><i class="budget-dot" style="--category-color:${color}"></i></span><span>${escapeHtml(categoryDisplayName(category))} budget</span></div>
      ${shownMonthSpent > 0 ? `<div class="small budget-sheet-spent">Spent in ${shownMonthName} so far: <b>${formatMoney(shownMonthSpent)}</b></div>` : ""}
      <div class="budget-scope"><button class="${scope === "usual" ? "is-on" : ""}" data-budget-scope="usual">Usual (every month)</button><button class="${scope === "month" ? "is-on" : ""}" data-budget-scope="month">Only ${shownMonthName}</button></div>
      <div class="filter-label">${scope === "usual" ? "Usual monthly limit" : `Limit for ${shownMonthName} only`} ($)</div>
      <div class="budget-stepper"><button data-budget-step="-25">&minus;25</button><input id="budget-sheet-amount" inputmode="decimal" placeholder="for example 300" value="${escapeHtml(typed)}" autocomplete="off"><button data-budget-step="25">+25</button></div>
      ${quickAmounts.length ? `<div class="budget-quick">${quickAmounts.map(([label, spent, amount]) => `<button data-budget-suggest="${amount}"><b>$${amount.toLocaleString("en-US")}</b><span>${label}: spent $${Math.round(spent).toLocaleString("en-US")}</span></button>`).join("")}</div>` : ""}
      ${errorText ? `<div class="editor-error">${escapeHtml(errorText)}</div>` : ""}
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-budget-save><b>Save</b></button><button class="choice-button is-wide" data-budget-cancel><b>Cancel</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    const suggestButton = event.target.closest("[data-budget-suggest]");
    if (suggestButton) { typed = suggestButton.dataset.budgetSuggest; errorText = ""; draw(); return; }
    const scopeButton = event.target.closest("[data-budget-scope]");
    if (scopeButton) { typed = cover.querySelector("#budget-sheet-amount").value.trim(); scope = scopeButton.dataset.budgetScope; draw(); return; }
    const stepButton = event.target.closest("[data-budget-step]");
    if (stepButton) {
      const typedNow = parseFloat(cover.querySelector("#budget-sheet-amount").value.replace(/[$,]/g, "")) || 0;
      typed = String(Math.max(0, Math.round(typedNow + Number(stepButton.dataset.budgetStep))));
      errorText = "";
      draw();
      return;
    }
    if (event.target.closest("[data-budget-save]")) {
      typed = cover.querySelector("#budget-sheet-amount").value.trim();
      const limit = parseFloat(typed.replace(/[$,]/g, ""));
      if (!(limit > 0)) { errorText = "Type an amount more than 0, like 250."; draw(); return; }
      cover.remove();
      saveBudget(settings, category, Math.round(limit * 100) / 100, scope);
      showToast(scope === "usual" ? `${categoryDisplayName(category)}: ${formatMoney(limit)} usual budget.` : `${categoryDisplayName(category)}: ${formatMoney(limit)} for ${shownMonthName} only.`);
      return;
    }
    if (event.target.closest("[data-budget-cancel]") || event.target === cover) cover.remove();
  });
  document.body.appendChild(cover);
}

// Planner: what these budgets earn back a month if paid with the card playbook's picks (Cards tab).
function plannerRewardsLine(settings, suggestions) {
  try {
    const amounts = {};
    for (const entry of suggestions) amounts[rewardKindForCategory(entry.category)] = (amounts[rewardKindForCategory(entry.category)] || 0) + entry.suggested;
    const total = optimizedPlaybook(settings, amounts).optimized.monthlyBack;
    return total > 0 ? `<div class="planner-rewards">&#127919; About <b>$${Math.round(total).toLocaleString("en-US")}</b> back a month in card rewards if you use the card playbook (Cards tab)</div>` : "";
  } catch (error) { return ""; }
}

// ---- Budget planner for a month (this one or the next): its pay (paydays in it), its bills (from the Bills tab), card annual fees
// that land in it, one-time costs you add (gift, trip, fee), and what you want to save. What is left is split over your usual
// categories; hold a category to set its amount yourself and the rest re-splits live. Saved per month in settings.budget_plan.
const ONE_TIME_KINDS = [["gift", "Gift", "&#127873;"], ["trip", "Trip", "&#9992;&#65039;"], ["fee", "Fee", "&#129534;"], ["other", "Other", "&#128204;"]];

function budgetPlannerData(settings, yearMonth) {
  const store = loadTransactionStore();
  const billMatches = matchBills(settings, store, loadBillMarks(), todayText());
  const charges = nonBillCharges(settings, store, billMatches);
  const thisMonth = todayText().slice(0, 7);
  const fullMonths = fullMonthsOfHistory(recentYearMonths(previousYearMonth(thisMonth), 3), earliestTransactionDate(store), null);
  const months = fullMonths.length ? fullMonths : [thisMonth];
  const usualPayEach = usualPayDeposit(store, settings) ?? settings.paycheck.usual_take_home_amount ?? 0;
  const paydays = paydaysInMonth(settings.paycheck, yearMonth);
  const isThisMonth = yearMonth === thisMonth;
  const earnedThisMonth = earnedInMonth(store, thisMonth, settings).total;
  return {
    months, paydays, isThisMonth, earnedThisMonth,
    // Card annual fees are planned from the Cards settings below, so they are not averaged in as "Bank fees".
    averages: categoryMonthlyAverages(charges, months).filter((entry) => entry.category !== "BANK_FEES"),
    autoPay: Math.round(isThisMonth ? earnedThisMonth + paydaysAhead(settings, store, yearMonth).amount : paydays * usualPayEach),
    autoBills: Math.round(plannedBillsForMonth(settings)),
    scheduled: annualFeesInMonth(settings, yearMonth),
  };
}

function openBudgetPlanner() {
  const settings = loadSettings();
  const thisMonth = todayText().slice(0, 7);
  const nextMonth = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)), 1)).toISOString().slice(0, 7);
  let monthKey = Number(todayText().slice(8, 10)) >= 22 ? nextMonth : thisMonth; // late in the month, plan the next one
  let plan, state;
  let saveAs = "month"; // "month" = just the planned month, "usual" = your usual budgets
  const draftsByMonth = {}; // switching months keeps what you typed for each one
  const wholeDollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const monthName = (yearMonth) => monthLabel(yearMonth).split(" ")[0];
  const loadMonth = () => {
    plan = budgetPlannerData(settings, monthKey);
    const saved = (settings.budget_plan || {})[monthKey] || {};
    if (draftsByMonth[monthKey]) { state = draftsByMonth[monthKey]; return; }
    state = draftsByMonth[monthKey] = { pay: saved.pay ?? plan.autoPay, bills: saved.bills ?? plan.autoBills, save: saved.save ?? 300, setByYou: { ...(saved.setByYou || {}) }, held: { ...(saved.held || {}) }, extras: [...(saved.extras || [])] };
  };
  const categoryIsYours = (entry) => entry.category in state.setByYou;
  const totals = () => {
    const scheduledTotal = plan.scheduled.reduce((sum, fee) => sum + fee.amount, 0);
    const extrasTotal = state.extras.reduce((sum, extra) => sum + extra.amount, 0);
    const everythingElse = Math.max(0, state.pay - state.bills - state.save - scheduledTotal - extrasTotal);
    // After your first change, the other categories hold still (state.held), so the total moves by exactly what you change.
    return { everythingElse, scheduledTotal, extrasTotal, suggestions: suggestBudgets(plan.averages, everythingElse, { ...state.held, ...state.setByYou }) };
  };
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet planner-sheet tool-sheet"; // tool-sheet: title and buttons stay put, the middle scrolls
  const moneyBox = (key, label) => `<label class="planner-field"><span>${label}</span><span class="add-pay-money"><i>$</i><input data-planner-input="${key}" type="number" inputmode="decimal" value="${Math.round(state[key])}"></span></label>`;
  // What the picked month uses today, so it is clear what saving will change.
  const monthStatus = () => {
    const source = budgetSourceForMonth(settings, monthKey);
    const count = Object.keys(budgetsForMonth(settings, monthKey)).length;
    if (!count) return `${monthName(monthKey)} has no budgets yet.`;
    return source === "month" ? `${monthName(monthKey)} has its own budgets (${count}). Saving replaces them.`
      : source === "usual" ? `${monthName(monthKey)} uses your usual budgets (${count}).` : `${monthName(monthKey)} uses your latest budgets (${count}).`;
  };
  const drawWhen = () => {
    cover.querySelector(".planner-when").innerHTML = `<div class="planner-when-label">Planning for</div>
      <div class="pay-segment planner-months">${[thisMonth, nextMonth].map((yearMonth) => `<button class="${yearMonth === monthKey ? "is-on" : ""}" data-planner-month="${yearMonth}"><b>${monthName(yearMonth)}</b><small>${yearMonth === thisMonth ? "this month" : "next month"}</small></button>`).join("")}</div>
      <div class="planner-when-status">${monthStatus()}</div>`;
  };
  // Where the plan goes: only the planned month, or your usual budgets for every month without its own plan.
  const drawSaveAs = () => {
    const option = (value, icon, title) => `<button class="planner-save-option${saveAs === value ? " is-on" : ""}" data-planner-save-as="${value}"><span class="planner-save-radio"></span><b>${icon} ${title}</b></button>`;
    cover.querySelector(".planner-save-as").innerHTML = `<div class="planner-when-label">Use this plan for</div>
      <div class="planner-save-options">${option("month", "&#128197;", `${monthName(monthKey)} only`)}${option("usual", "&#128257;", "Every month")}</div>
      <div class="planner-save-hint">${saveAs === "usual" ? `Becomes your usual budgets: from ${monthName(thisMonth)} on, any month without its own plan uses these.` : `Only ${monthLabel(monthKey)}. Other months keep their budgets.`}</div>`;
    cover.querySelector("[data-planner-apply] b").textContent = saveAs === "usual" ? "Save as my usual budgets" : `Save for ${monthName(monthKey)} only`;
  };
  const drawTop = () => {
    drawWhen();
    cover.querySelector(".planner-top").innerHTML = `<div class="planner-chips"><span class="earn-chip">${plan.paydays} payday${plan.paydays === 1 ? "" : "s"} in ${monthName(monthKey)}</span>${plan.isThisMonth ? `<span class="earn-chip earn-chip-soft">Earned so far ${wholeDollars(plan.earnedThisMonth)}</span>` : ""}</div>
      <div class="planner-grid">${moneyBox("pay", "Monthly pay")}${moneyBox("bills", "Bills and subs")}${moneyBox("save", "Save / month")}</div>`;
  };
  const drawResult = () => {
    const result = totals();
    const usualTotal = plan.averages.reduce((sum, entry) => sum + entry.average, 0);
    const shortBy = Math.round(usualTotal - result.everythingElse);
    const categoryRows = result.suggestions.map((entry) => `<div class="planner-row" data-plan-category="${escapeHtml(entry.category)}"><span><i style="background:${CATEGORY_COLORS[entry.category] || "#9ca3af"}"></i>${escapeHtml(entry.name)}${categoryIsYours(entry) ? '<small class="planner-yours">yours</small>' : ""}</span><em>usually ${wholeDollars(entry.average)}</em><b>${wholeDollars(entry.suggested)}</b></div>`).join("");
    const scheduledRows = plan.scheduled.map((fee) => `<div class="planner-row planner-oneoff is-scheduled"><span><i class="planner-emoji">&#128197;</i>${escapeHtml(fee.name)}<small class="planner-yours">scheduled</small></span><em>${monthName(monthKey).slice(0, 3)} ${fee.day}</em><b>${wholeDollars(fee.amount)}</b></div>`).join("");
    const extraRows = state.extras.map((extra, position) => `<div class="planner-row planner-oneoff" data-plan-extra="${position}"><span><i class="planner-emoji">${(ONE_TIME_KINDS.find(([kind]) => kind === extra.kind) || ONE_TIME_KINDS[3])[2]}</i>${escapeHtml(extra.name)}</span><em>one time</em><b>${wholeDollars(extra.amount)}</b></div>`).join("");
    // Live tally: what the category amounts add up to against what is left, pinned while you scroll and edit.
    const plannedTotal = result.suggestions.reduce((sum, entry) => sum + entry.suggested, 0);
    const setByYouTotal = result.suggestions.filter(categoryIsYours).reduce((sum, entry) => sum + entry.suggested, 0);
    const notPlanned = Math.round(result.everythingElse - plannedTotal);
    const filledPercent = result.everythingElse > 0 ? Math.min(100, (plannedTotal / result.everythingElse) * 100) : (plannedTotal > 0 ? 100 : 0);
    cover.querySelector(".planner-result").innerHTML = `<div class="planner-total${notPlanned < 0 ? " is-over" : ""}">
        <div class="planner-total-pair"><div><span>Left for everything else</span><b>${wholeDollars(result.everythingElse)}</b></div><div class="planner-plan-total"><span>Your plan total</span><b>${wholeDollars(plannedTotal)}</b></div></div>
        <div class="planner-tally-bar"><i style="width:${filledPercent}%"></i></div>
        <div class="planner-tally"><span>${setByYouTotal > 0 ? `<em>You set ${wholeDollars(setByYouTotal)}</em>` : "Hold a category to change it"}</span><span>${notPlanned < 0 ? `Over by <b>${wholeDollars(-notPlanned)}</b>` : notPlanned === 0 ? "<b>Every dollar planned</b>" : `<b>${wholeDollars(notPlanned)}</b> not planned`}</span></div>
        ${Object.keys(state.held).length && Math.abs(notPlanned) >= 5 ? `<button class="planner-resplit" data-planner-resplit>Fit the others to ${wholeDollars(result.everythingElse)}</button>` : ""}
      </div>
      ${notPlanned < 0 ? `<div class="planner-note">Your amounts add up to ${wholeDollars(-notPlanned)} more than what's left. Lower a category, or change pay, bills or savings.</div>` : shortBy > 0 ? `<div class="planner-note">That's ${wholeDollars(shortBy)} less than you usually spend on these.</div>` : `<div class="planner-note is-good">That covers your usual spending with ${wholeDollars(-shortBy)} to spare.</div>`}
      ${plannerRewardsLine(settings, result.suggestions)}
      <div class="planner-list">${categoryRows || '<div class="small">No spending history yet.</div>'}</div>
      <div class="planner-subhead">One-time costs in ${monthName(monthKey)}${result.scheduledTotal + result.extrasTotal > 0 ? ` <b>${wholeDollars(result.scheduledTotal + result.extrasTotal)}</b>` : ""}</div>
      <div class="planner-list">${scheduledRows}${extraRows}${scheduledRows || extraRows ? "" : '<div class="small planner-empty">No annual fees due this month.</div>'}</div>
      <button class="planner-add-oneoff" data-planner-add-oneoff>+ Add a one-time cost (gift, trip, fee...)</button>`;
  };
  const drawAll = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:#8b9cf7">&#10024;</span><span>Plan my budgets</span></div>
      <div class="planner-when"></div>
      <div class="tool-scroll"><div class="planner-top"></div><div class="planner-result"></div>
      <div class="small insight-foot">Hold a category to change it; the others stay put, so your plan total moves by the same amount. "Fit the others" spreads what's left over them. Usual amounts come from ${plan.months.length === 1 ? monthLabel(plan.months[0]).split(" ")[0] : `your last ${plan.months.length} full months`}. A starting point, not financial advice.</div></div>
      <div class="tool-footer planner-footer"><div class="planner-save-as"></div>
      <div class="choice-list filter-actions planner-actions"><button class="choice-button is-apply" data-planner-apply><b>Save</b></button><button class="choice-button" data-planner-cancel><b>Cancel</b></button></div></div></div>`;
    drawTop();
    drawResult();
    drawSaveAs();
  };
  // Hold a category or a one-time cost to change it (a sheet on top of the planner); the planner re-draws when it is saved.
  const editCategory = (category) => {
    const entry = totals().suggestions.find((suggestion) => suggestion.category === category);
    openSetupItemSheet({
      title: `${entry.name} budget`, icon: "&#127919;", accent: CATEGORY_COLORS[category] || "#8b9cf7", saveLabel: "Set",
      fields: [{ id: "amount", label: `Amount for ${monthName(monthKey)} ($; usually ${wholeDollars(entry.average)})`, isMoney: true, value: entry.suggested }],
      save: (values) => {
        if (!(values.amount >= 0)) return "Type an amount of 0 or more.";
        // Hold every other category at what it shows now, so only this one changes and the total moves by the same amount.
        totals().suggestions.forEach((suggestion) => { if (!(suggestion.category in state.setByYou)) state.held[suggestion.category] = suggestion.suggested; });
        delete state.held[category];
        state.setByYou[category] = Math.round(values.amount);
      },
    }, () => { drawResult(); showToast(`${entry.name} updated.`); });
  };
  const editOneTime = (position) => {
    const existing = position === null ? null : state.extras[position];
    openSetupItemSheet({
      title: existing ? "Change one-time cost" : "Add a one-time cost", icon: "&#127873;", accent: "#f472b6", saveLabel: existing ? "Save" : "Add",
      fields: [{ id: "kind", label: "What is it?", chips: ONE_TIME_KINDS.map(([kind, name]) => [kind, name, "#f472b6"]), value: existing ? existing.kind : "gift" },
        { id: "name", label: "Name", placeholder: "for example: Birthday gift", value: existing ? existing.name : "" },
        { id: "amount", label: existing ? "Amount ($, empty removes it)" : "Amount ($)", isMoney: true, value: existing ? existing.amount : "" }],
      save: (values) => {
        if (existing && Number.isNaN(values.amount)) { state.extras.splice(position, 1); return; }
        if (!(values.amount > 0)) return "Type an amount more than 0.";
        const kindName = (ONE_TIME_KINDS.find(([kind]) => kind === values.kind) || ONE_TIME_KINDS[3])[1];
        const updated = { kind: values.kind, name: values.name || kindName, amount: Math.round(values.amount) };
        if (existing) state.extras[position] = updated; else state.extras.push(updated);
      },
    }, () => { drawResult(); showToast(existing ? "One-time cost updated." : "One-time cost added."); });
  };
  let holdTimer = null;
  let holdStart = null;
  cover.addEventListener("touchstart", (event) => {
    const row = event.target.closest("[data-plan-category], [data-plan-extra]");
    clearTimeout(holdTimer);
    if (!row) return;
    holdStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    holdTimer = setTimeout(() => {
      holdTimer = null;
      longPressFired = true; // the tap that ends the hold must not close the new sheet
      row.classList.add("is-held");
      setTimeout(() => row.classList.remove("is-held"), 300);
      if (row.dataset.planCategory) editCategory(row.dataset.planCategory); else editOneTime(Number(row.dataset.planExtra));
    }, LONG_PRESS_MS);
  }, { passive: true });
  cover.addEventListener("touchmove", (event) => { if (holdTimer && Math.abs(event.touches[0].clientX - holdStart.x) + Math.abs(event.touches[0].clientY - holdStart.y) > 10) { clearTimeout(holdTimer); holdTimer = null; } }, { passive: true });
  cover.addEventListener("touchend", () => { clearTimeout(holdTimer); holdTimer = null; }, { passive: true });
  cover.addEventListener("contextmenu", (event) => { if (event.target.closest("[data-plan-category], [data-plan-extra]")) event.preventDefault(); });
  cover.addEventListener("input", (event) => {
    const box = event.target.closest("[data-planner-input]");
    if (!box) return;
    state[box.dataset.plannerInput] = parseFloat(box.value) || 0;
    drawResult();
  });
  cover.addEventListener("click", (event) => {
    const monthButton = event.target.closest("[data-planner-month]");
    if (monthButton) { monthKey = monthButton.dataset.plannerMonth; loadMonth(); drawTop(); drawResult(); drawSaveAs(); showToast(`Planning ${monthLabel(monthKey)}.`); return; }
    if (event.target.closest("[data-planner-add-oneoff]")) { editOneTime(null); return; }
    if (event.target.closest("[data-planner-resplit]")) { state.held = {}; drawResult(); showToast("Fit the other categories to what's left."); return; }
    const saveAsButton = event.target.closest("[data-planner-save-as]");
    if (saveAsButton) { saveAs = saveAsButton.dataset.plannerSaveAs; drawSaveAs(); showToast(saveAs === "usual" ? "This plan will become your usual budgets." : `This plan is for ${monthName(monthKey)} only.`); return; }
    if (event.target.closest("[data-planner-apply]")) {
      const picked = totals().suggestions.filter((entry) => entry.suggested > 0);
      if (!picked.length) { showToast("Nothing to set yet: pay is less than bills, savings and one-time costs."); return; }
      const pickedBudgets = Object.fromEntries(picked.map((entry) => [entry.category, entry.suggested]));
      if (saveAs === "usual") {
        setUsualBudgets(settings, pickedBudgets, thisMonth);
        if (settings.monthly_budgets) { delete settings.monthly_budgets[thisMonth]; delete settings.monthly_budgets[monthKey]; } // so this month and the planned one follow the new usual set
      } else setBudgetsForMonth(settings, monthKey, pickedBudgets);
      settings.budget_order = picked.map((entry) => entry.category);
      settings.budget_plan = { ...(settings.budget_plan || {}), [monthKey]: { pay: state.pay, bills: state.bills, save: state.save, setByYou: state.setByYou, held: state.held, extras: state.extras } };
      saveSettings(settings);
      cover.remove();
      showSpendingKeepingOpen(settings);
      showToast(saveAs === "usual" ? `Saved as your usual budgets: ${picked.length} categories.` : monthKey > thisMonth ? `${monthName(monthKey)} budgets saved: they start ${monthName(monthKey).slice(0, 3)} 1.` : `Budgets set for ${monthName(monthKey)} only.`);
      return;
    }
    if (event.target.closest("[data-planner-cancel]") || event.target === cover) cover.remove();
  });
  loadMonth();
  drawAll();
  document.body.appendChild(cover);
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-plan-budgets]")) return;
  event.preventDefault();
  openBudgetPlanner();
});

function showSpendingKeepingOpen(settings) {
  const openTiles = [...document.querySelectorAll("#spending-main details")].map((tile) => tile.open);
  showSpendingPage(settings);
  [...document.querySelectorAll("#spending-main details")].forEach((tile, position) => { tile.open = Boolean(openTiles[position]); });
}

document.addEventListener("click", async (event) => {
  const removeButton = event.target.closest("[data-remove-budget]");
  const addButton = event.target.closest("[data-add-budget]");
  const useUsualButton = event.target.closest("[data-budget-use-usual]");
  const makeUsualButton = event.target.closest("[data-budget-make-usual]");
  if (useUsualButton || makeUsualButton) {
    event.preventDefault();
    const settings = loadSettings();
    const month = (useUsualButton || makeUsualButton).dataset.budgetUseUsual || makeUsualButton.dataset.budgetMakeUsual;
    if (useUsualButton) { delete settings.monthly_budgets[month]; showToast(`${monthLabel(month).split(" ")[0]} now uses your usual budgets.`); }
    else {
      setUsualBudgets(settings, budgetsForMonth(settings, month), month);
      if (settings.monthly_budgets) delete settings.monthly_budgets[month];
      showToast("Saved as your usual budgets.");
    }
    saveSettings(settings);
    showSpendingKeepingOpen(settings);
    return;
  }
  const unbudgetedChip = event.target.closest("[data-budget-for]");
  if (unbudgetedChip) { openBudgetSheet(unbudgetedChip.dataset.budgetFor); return; }
  if (!removeButton && !addButton) return;
  event.preventDefault();
  if (removeButton) {
    const category = removeButton.dataset.removeBudget;
    saveBudget(loadSettings(), category, 0);
    showToast(`${categoryDisplayName(category)} budget removed.`);
    return;
  }
  const settings = loadSettings();
  const budgeted = Object.keys(budgetsForMonth(settings, spendingMonthShown));
  const choices = spendingCategoryChoices(settings).filter((category) => !budgeted.includes(category)).map((category) => ({ title: categoryDisplayName(category), detail: "", value: category, color: CATEGORY_COLORS[category] || "#9ca3af" }));
  const picked = await askChoice("Budget for which category?", choices, "category-picker");
  if (picked) openBudgetSheet(picked);
});

// ---- Recurring detector: charges that repeat every month and are not in Bills yet.
function recurringCandidatesNow(settings, store) {
  const billMatches = matchBills(settings, store, loadBillMarks(), todayText());
  return recurringCandidates(nonBillCharges(settings, store, billMatches), todayText(), loadDismissedRecurring());
}

function recurringTileHtml(settings, store) {
  const candidates = recurringCandidatesNow(settings, store);
  if (!candidates.length) return "";
  const rows = candidates.map((candidate) => openRowHtml(badgeHtml("day", "~" + candidate.day), escapeHtml(candidate.name),
      `${candidate.monthsSeen} months in a row · ${escapeHtml(cardNameForAccount(settings, store, candidate.accountId))}`, formatMoney(candidate.amount), ` class="open-row"`,
      `<div class="open-row-actions"><button class="pill-button pill-button-main" data-add-recurring="${escapeHtml(candidate.key)}">Add to Bills</button><button class="pill-button" data-dismiss-recurring="${escapeHtml(candidate.key)}">Not recurring</button></div>`)).join("");
  return `<details class="tile category-tile spending-accent" style="--tile-accent:var(--warning)"><summary><div class="tile-row"><b>Looks recurring</b><b>${candidates.length}</b></div><div class="small">Charged every month, not in Bills yet</div></summary>${rows}</details>`;
}

document.addEventListener("click", (event) => {
  const addButton = event.target.closest("[data-add-recurring]");
  const dismissButton = event.target.closest("[data-dismiss-recurring]");
  if (!addButton && !dismissButton) return;
  event.preventDefault();
  const settings = loadSettings();
  const store = loadTransactionStore();
  if (dismissButton) {
    localStorage.setItem(RECURRING_DISMISSED_KEY, JSON.stringify([...loadDismissedRecurring(), dismissButton.dataset.dismissRecurring]));
    showSpendingKeepingOpen(settings);
    showToast("Okay, it won't be suggested again.");
    return;
  }
  const candidate = recurringCandidatesNow(settings, store).find((entry) => entry.key === addButton.dataset.addRecurring);
  if (!candidate) return;
  const payer = payerForAccount(settings, store.accounts[candidate.accountId]);
  if (!payer) { showToast("Add that card in Set up first, then try again."); return; }
  addRecurringToSettings(settings, candidate, payer);
  saveSettings(settings);
  showEverything();
  showSpendingPage(settings);
  showToast(`Added ${candidate.name} to Bills.`);
});

// ---- Merchant rule: after picking a category for one charge, offer to use it for every charge from that merchant.
// Returns the rule's text when one was saved, otherwise "".
async function askAboutMerchantRule(settings, charge, category) {
  const ruleText = merchantRuleText(charge);
  const matching = chargesWithText(spendingCharges(loadTransactionStore()), ruleText);
  if (matching.length < 2) return "";
  const picked = await askChoice(`Use ${categoryDisplayName(category)} for all ${matching.length} charges from ${merchantName(charge)}?`, [
    { title: "Just this charge", detail: "", value: "one", wide: true },
    { title: `All ${matching.length}, and future ones too`, detail: `Saves a rule for “${ruleText}”`, value: "rule", wide: true },
  ], "category-picker");
  if (picked !== "rule") return "";
  applyMerchantRule(settings, ruleText, category, matching);
  return ruleText;
}
