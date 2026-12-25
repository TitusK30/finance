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
  if (filter.search.trim().startsWith("#")) parts.push("every month");
  else if (filter.period === "range") parts.push(`${filter.fromDate ? shortMonthDay(filter.fromDate) : "start"} to ${filter.toDate ? shortMonthDay(filter.toDate) : "today"}`);
  else parts.push(filter.period === "shown" ? monthLabel(spendingMonthShown) : periodLabel);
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
  const searchText = spendingFilter.search.trim();
  const otherMonthsCount = searchText && !searchText.startsWith("#") && spendingFilter.period === "shown" ? filterCharges(spendingCharges(store), { ...spendingFilter, period: "all" }, spendingMonthShown, todayText()).length - matches.length : 0;
  const resultActions = `<div class="result-actions">${otherMonthsCount > 0 ? `<button data-search-all-months>${otherMonthsCount} more in other months</button>` : ""}<button data-save-filter>&#11088; Save this filter</button></div>`;
  results.innerHTML = `<div class="tile"><div class="small">${escapeHtml(describeSpendingFilter(settings, store))}</div>
      <div class="huge-number">${formatMoney(totals.total)}</div>
      <div class="split-columns"><div><div class="small">Charges</div><div class="split-number">${totals.count}</div></div>
        <div class="split-right"><div class="small">Average · biggest</div><div class="split-number">${formatMoney(totals.average)} · ${formatMoney(totals.biggest)}</div></div></div>${resultActions}</div>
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
    const fromBox = cover.querySelector("#spend-filter-from"), toBox = cover.querySelector("#spend-filter-to");
    if (fromBox) draft.fromDate = fromBox.value;
    if (toBox) draft.toDate = toBox.value;
  };
  const chip = (isOn, attribute, value, color, label) => `<button class="choice-button${isOn ? " is-current" : ""}" ${attribute}="${escapeHtml(value)}" style="--dot:${color}"><i class="choice-dot"></i><b>${escapeHtml(label)}</b></button>`;
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question">Filter spending</div>
      <div class="filter-label">Card or account <span class="small">(none picked = all)</span></div>
      <div class="choice-list">${accountIds.map((accountId) => chip(draft.cards.has(accountId), "data-card", accountId, "var(--accent)", cardNameForAccount(settings, store, accountId))).join("")}</div>
      <div class="filter-label">Category</div>
      <div class="choice-list">${spendingCategoryChoices(settings).map((category) => chip(draft.categories.has(category), "data-category", category, CATEGORY_COLORS[category] || "var(--c-9ca3af)", categoryDisplayName(category))).join("")}</div>
      <div class="filter-label">Amount</div>
      <div class="filter-amounts"><input id="spend-filter-min" type="number" inputmode="decimal" placeholder="From ($)" value="${draft.minAmount ?? ""}"><input id="spend-filter-max" type="number" inputmode="decimal" placeholder="To ($)" value="${draft.maxAmount ?? ""}"></div>
      <div class="sheet-quick">${[["", 20, "Under $20"], [20, 100, "$20 to $100"], [100, "", "$100 and up"]].map(([low, high, label]) => `<button data-amount-quick="${low}|${high}" class="${String(draft.minAmount ?? "") === String(low) && String(draft.maxAmount ?? "") === String(high) ? "is-on" : ""}">${label}</button>`).join("")}</div>
      <div class="choice-list">${chip(draft.pendingOnly, "data-pending-toggle", "yes", "var(--warning)", "Pending only")}</div>
      <div class="filter-label">Months</div>
      <div class="choice-list">${SPENDING_PERIODS.map(([key, label]) => chip(draft.period === key, "data-period", key, "var(--accent)", label)).join("")}</div>
      ${draft.period === "range" ? `<div class="filter-amounts"><input id="spend-filter-from" type="date" value="${escapeHtml(draft.fromDate || "")}"><input id="spend-filter-to" type="date" value="${escapeHtml(draft.toDate || "")}"></div>` : ""}
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-filter-apply><b>Show</b></button><button class="choice-button is-wide" data-filter-reset><b>Clear filters</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    const toggle = (set, value) => { set.has(value) ? set.delete(value) : set.add(value); };
    const cardButton = event.target.closest("[data-card]");
    const categoryButton = event.target.closest("[data-category]");
    const periodButton = event.target.closest("[data-period]");
    const pendingButton = event.target.closest("[data-pending-toggle]");
    const quickAmount = event.target.closest("[data-amount-quick]");
    if (cardButton || categoryButton || periodButton || pendingButton || quickAmount) {
      readAmounts();
      if (quickAmount) { const [low, high] = quickAmount.dataset.amountQuick.split("|"); draft.minAmount = low === "" ? null : Number(low); draft.maxAmount = high === "" ? null : Number(high); }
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
  const rows = comparison.categories.slice(0, 6).map((entry) => `<div class="vs-row" style="--row-color:${CATEGORY_COLORS[entry.category] || "var(--c-9ca3af)"}">
      <div class="vs-row-head"><span class="vs-name"><i class="vs-dot"></i>${escapeHtml(entry.name)}</span>${entry.difference === 0 ? trendPillHtml(0, "same") : trendPillHtml(entry.difference, (entry.difference > 0 ? "+" : "&minus;") + formatMoney(Math.abs(entry.difference)))}</div>
      <div class="vs-bars"><div class="vs-bar"><i style="width:${Math.round((entry.total / biggest) * 100)}%"></i></div><div class="vs-bar is-last"><i style="width:${Math.round((entry.previousTotal / biggest) * 100)}%"></i></div></div>
      <div class="vs-row-foot"><span>${formatMoney(entry.total)} ${isCurrent ? "now" : "in " + monthLabel(yearMonth).slice(0, 3)}</span><span>${formatMoney(entry.previousTotal)} in ${lastMonthName}</span></div></div>`).join("");
  return `<details class="tile category-tile spending-accent insight-tile" style="--tile-accent:var(--c-818cf8)"><summary><div class="insight-head"><b>Vs last month</b>${headPill}</div>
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
function budgetsTileHtml(settings, month, yearMonth = budgetMonthOnScreen()) {
  const rows = budgetRows(settings, month);
  const isCurrentMonth = yearMonth === todayText().slice(0, 7);
  const [year, monthNumber] = yearMonth.split("-").map(Number);
  const daysInShownMonth = new Date(year, monthNumber, 0).getDate();
  const today = isCurrentMonth ? Number(todayText().slice(8, 10)) : daysInShownMonth;
  const daysLeftIncludingToday = daysInShownMonth - today + 1;
  const monthPacePercent = Math.round((today / daysInShownMonth) * 100);
  const projections = Object.fromEntries(budgetProjections(rows, today, daysInShownMonth).map((row) => [row.category, row.projected]));
  const wholeDollars = (amount) => "$" + Math.round(Math.abs(amount)).toLocaleString("en-US");
  const stateColor = (row) => row.state === "over" ? "var(--c-e88b8b)" : CATEGORY_COLORS[row.category] || "var(--accent)";
  const cards = rows.map((row) => {
    return `<div class="charge-row budget-card bb-row budget-${row.state}" role="button" data-budget-key="${escapeHtml(row.category)}" style="--budget-color:${stateColor(row)};--category-color:${CATEGORY_COLORS[row.category] || "var(--c-9ca3af)"}">
      <div class="bb-row-top"><span class="budget-name"><i class="budget-dot"></i>${escapeHtml(row.name)}</span><span class="bb-left">${row.left >= 0 ? `${wholeDollars(row.left)} <em>left</em>` : `${wholeDollars(row.left)} <em>over</em>`}</span></div>
      <div class="budget-track"><div class="budget-fill" style="width:${Math.min(100, row.percent)}%"></div>${isCurrentMonth ? `<i class="budget-pace" style="left:${monthPacePercent}%"></i>` : ""}</div>
      <div class="bb-row-foot"><span>${wholeDollars(row.spent)} of ${wholeDollars(row.limit)}</span></div>
      <button class="remove-link" data-remove-budget="${escapeHtml(row.category)}">remove</button></div>`;
  }).join("");
  // One-time costs from Plan my budgets (a gift, a trip) are small budgets of their own for this month.
  const regularCategories = new Set(rows.map((row) => row.category));
  const oneTimeRows = oneTimeBudgetsFor(settings, yearMonth).filter((extra) => !regularCategories.has(extra.category)).map((extra) => {
    const spent = (month.categories.find((entry) => entry.category === extra.category) || {}).total || 0;
    return { ...extra, spent, left: extra.amount - spent, percent: Math.round((spent / extra.amount) * 100) };
  });
  const oneTimeHtml = oneTimeRows.length ? `<div class="bb-oneoffs"><div class="bb-oneoff-label">One-time this month</div>${oneTimeRows.map((extra) => `<div class="bb-row oneoff-row${extra.left < 0 ? " budget-over" : ""}" role="button" data-oneoff="${extra.position}" data-oneoff-month="${yearMonth}">
      <div class="bb-row-top"><span class="budget-name"><span class="oneoff-icon">${oneTimeIcon(extra.kind)}</span>${escapeHtml(extra.name)}</span><span class="bb-left">${wholeDollars(extra.left)} <em>${extra.left >= 0 ? "left" : "over"}</em></span></div>
      <div class="budget-track"><div class="budget-fill" style="width:${Math.min(100, extra.percent)}%"></div></div>
      <div class="bb-row-foot"><span>${wholeDollars(extra.spent)} of ${wholeDollars(extra.amount)}</span><span>${extra.spent > 0 ? "" : "Tap to add charges"}</span></div></div>`).join("")}</div>` : "";
  const totalSpent = rows.reduce((sum, row) => sum + row.spent, 0) + oneTimeRows.reduce((sum, row) => sum + row.spent, 0);
  const totalLimit = rows.reduce((sum, row) => sum + row.limit, 0) + oneTimeRows.reduce((sum, row) => sum + row.amount, 0);
  const totalLeft = totalLimit - totalSpent;
  const counts = { ok: 0, near: 0, over: 0 };
  rows.forEach((row) => { counts[row.state]++; });
  const headingCount = rows.filter((row) => isCurrentMonth && row.state !== "over" && projections[row.category] > row.limit).length;
  const usedPercent = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const shownName = monthLabel(yearMonth).split(" ")[0];
  // The one number for the month: what is left in your budgets, with a ring of what is used and one status word.
  // status is shown as the first chip under the number
  const status = counts.over ? ["is-over", `${counts.over} over`] : headingCount ? ["is-near", `${headingCount} running high`] : ["is-ok", isCurrentMonth ? "On track" : "Stayed in budget"];
  const subLine = isCurrentMonth ? `of ${wholeDollars(totalLimit)} · ${daysLeftIncludingToday} day${daysLeftIncludingToday === 1 ? "" : "s"} left${totalLeft > 0 ? ` · ${wholeDollars(totalLeft / daysLeftIncludingToday)} a day` : ""}` : `of ${wholeDollars(totalLimit)} in ${shownName}`;
  const hero = rows.length || oneTimeRows.length ? `<div class="bb-hero">
      <div class="budget-ring" style="--ring-percent:${Math.min(100, usedPercent)};--ring-color:${totalLeft < 0 ? "var(--c-e88b8b)" : usedPercent > monthPacePercent + 5 && isCurrentMonth ? "var(--c-e6b85c)" : "var(--c-7fe3bb)"}"><b>${usedPercent}%</b></div>
      <div class="bb-hero-text"><div class="bb-hero-number ${totalLeft < 0 ? "negative" : ""}">${wholeDollars(totalLeft)} <em>${totalLeft >= 0 ? "left" : "over"}</em></div><div class="bb-hero-sub">${subLine}</div></div>
      </div>` : "";
  const nextMonthKey = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
  const nextMonthReady = "";
  const sourceLine = rows.length ? `<div class="bb-meta"><span class="bb-status ${status[0]}">${status[1]}</span>${nextMonthReady}</div>` : "";
  // Spending this month in categories with no budget: folded, tap one to give it a budget.
  const budgeted = new Set([...rows.map((row) => row.category), ...oneTimeRows.map((row) => row.category)]);
  const unbudgeted = month.categories.filter((entry) => !budgeted.has(entry.category) && entry.total > 0).sort((first, second) => second.total - first.total);
  const unbudgetedTotal = unbudgeted.reduce((sum, entry) => sum + entry.total, 0);
  const unbudgetedHtml = unbudgeted.length ? `<details class="bb-unset"><summary><span>Not budgeted</span><b>${wholeDollars(unbudgetedTotal)}</b><em>${unbudgeted.length} categor${unbudgeted.length === 1 ? "y" : "ies"}</em></summary>
      <div class="budget-unset">${unbudgeted.map((entry) => `<button data-budget-for="${escapeHtml(entry.category)}" style="--category-color:${CATEGORY_COLORS[entry.category] || "var(--c-9ca3af)"}"><i class="budget-dot"></i>${escapeHtml(entry.name)} <b>${wholeDollars(entry.total)}</b><span>+</span></button>`).join("")}</div></details>` : "";
  const empty = rows.length ? "" : `<div class="budget-empty"><b>No budgets for ${shownName} yet</b><span>Plan them from your pay and usual spending, or add one yourself.</span></div>`;
  return `<div class="tile budget-tile budget-board bb no-swipe-parent"><div class="bb-head"><div class="hero-label bb-title">Budgets</div><button class="bb-edit" data-edit-month-budget="${yearMonth}">Edit ${shownName} budget</button></div>${hero}${empty}${sourceLine}
    <div class="budget-cards">${cards}</div>${oneTimeHtml}${unbudgetedHtml}
    ${rows.length ? "" : `<div class="bb-actions"><button data-plan-budgets="yes" class="is-main">&#10024; Plan my budgets</button></div>`}<button class="bb-add-link" data-add-budget="yes">+ Add a category</button></div>`;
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
  const month = budgetMonthOnScreen();
  return budgetSourceForMonth(settings, month) === "month" || month < todayText().slice(0, 7) ? "month" : "usual";
}

// Changes one budget: scope "usual" changes your usual budgets, "month" only the month on screen.
function saveBudget(settings, category, limit, scope = defaultBudgetScope(settings)) {
  const month = budgetMonthOnScreen();
  const budgets = scope === "usual" && settings.usual_budgets ? { ...settings.usual_budgets.budgets } : budgetsForMonth(settings, month);
  if (limit > 0) budgets[category] = limit; else delete budgets[category];
  if (scope === "usual") setUsualBudgets(settings, budgets, month); else setBudgetsForMonth(settings, month, budgets);
  saveSettings(settings);
  showSpendingKeepingOpen(settings);
}

// Bottom sheet for one budget, in three calm layers: what is left (one big number, a thin bar and one quiet line),
// the card to pay with, then the limit to change (stepper, two one-tap amounts, and a "Just for MONTH" switch).
function openBudgetSheet(category) {
  const settings = loadSettings();
  const shownMonth = budgetMonthOnScreen();
  const current = budgetsForMonth(settings, shownMonth)[category];
  const roundUpTo = (amount, step) => Math.ceil(amount / step) * step;
  const usual = (budgetPlannerData(settings, shownMonth).averages.find((entry) => entry.category === category) || {}).average || 0;
  const lastMonthSpent = categorySpentInMonth(settings, category, previousYearMonth(shownMonth));
  const spent = categorySpentInMonth(settings, category, shownMonth);
  const quickAmounts = [["Usual", usual], ["Last month", lastMonthSpent]].filter(([, amount]) => amount > 0).map(([label, amount]) => [label, roundUpTo(amount, 10)]);
  const color = CATEGORY_COLORS[category] || "var(--c-9ca3af)";
  const shownMonthName = monthLabel(shownMonth).split(" ")[0];
  let typed = current ? String(current) : "";
  let typedName = ""; // Other can be given its own name (a trip, a project); that name becomes the category
  let errorText = "";
  let scope = defaultBudgetScope(settings);
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor budget-sheet bs2";
  cover.style.setProperty("--sheet-accent", color);
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="bs-title"><i class="budget-dot" style="--category-color:${color}"></i><span>${escapeHtml(categoryDisplayName(category))}</span></div>
      ${budgetSheetHeroHtml(settings, category, current, shownMonth, spent)}
      <div class="bs-edit">${category === "OTHER" ? `<div class="bs-edit-label">Name</div><input class="bs-name" id="budget-sheet-name" placeholder="Other" value="${escapeHtml(typedName)}" maxlength="30" autocomplete="off" aria-label="Name for this budget"><div class="bs-edit-label">Monthly limit</div>` : `<div class="bs-edit-label">Monthly limit</div>`}
        <div class="budget-stepper"><button data-budget-step="-25" aria-label="25 less">&minus;</button><input id="budget-sheet-amount" inputmode="decimal" placeholder="300" value="${escapeHtml(typed)}" autocomplete="off" aria-label="Monthly limit"><button data-budget-step="25" aria-label="25 more">+</button></div>
        ${quickAmounts.length ? `<div class="bs-quick">${quickAmounts.map(([label, amount]) => `<button data-budget-suggest="${amount}">${label} <b>$${amount.toLocaleString("en-US")}</b></button>`).join("")}</div>` : ""}
        <button class="bs-scope" data-budget-scope-toggle role="switch" aria-checked="${scope === "month"}"><span><b>Just for ${shownMonthName}</b><em>${scope === "month" ? `Other months keep their own` : "Off: this limit is used every month"}</em></span><i class="settings-switch${scope === "month" ? " is-on" : ""}"></i></button></div>
      ${errorText ? `<div class="editor-error">${escapeHtml(errorText)}</div>` : ""}
      <button class="choice-button is-wide is-apply bs-save" data-budget-save><b>Save</b></button>
      ${current ? `<button class="budget-sheet-remove" data-budget-sheet-remove>Remove this budget</button>` : ""}</div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    const keepTyped = () => { typed = cover.querySelector("#budget-sheet-amount").value.trim(); const nameBox = cover.querySelector("#budget-sheet-name"); if (nameBox) typedName = nameBox.value.trim(); };
    const suggestButton = event.target.closest("[data-budget-suggest]");
    if (suggestButton) { typed = suggestButton.dataset.budgetSuggest; errorText = ""; draw(); return; }
    if (event.target.closest("[data-budget-scope-toggle]")) { keepTyped(); scope = scope === "month" ? "usual" : "month"; draw(); return; }
    const stepButton = event.target.closest("[data-budget-step]");
    if (stepButton) {
      const typedNow = parseFloat(cover.querySelector("#budget-sheet-amount").value.replace(/[$,]/g, "")) || 0;
      typed = String(Math.max(0, Math.round(typedNow + Number(stepButton.dataset.budgetStep))));
      errorText = "";
      draw();
      return;
    }
    if (event.target.closest("[data-budget-save]")) {
      keepTyped();
      const limit = parseFloat(typed.replace(/[$,]/g, ""));
      if (!(limit > 0)) { errorText = "Type an amount more than 0, like 250."; draw(); return; }
      cover.remove();
      // A name typed on Other makes it its own category (a built-in name like Travel uses that category).
      const builtInMatch = typedName ? Object.keys(CATEGORY_NAMES).find((key) => CATEGORY_NAMES[key].toLowerCase() === typedName.toLowerCase()) : null;
      const finalCategory = !typedName || typedName.toLowerCase() === "other" ? category : (builtInMatch || typedName);
      if (finalCategory !== category && current) saveBudget(settings, category, 0, scope);
      saveBudget(settings, finalCategory, Math.round(limit * 100) / 100, scope);
      showToast(scope === "usual" ? `${categoryDisplayName(finalCategory)}: ${formatMoney(limit)} every month.` : `${categoryDisplayName(finalCategory)}: ${formatMoney(limit)} for ${shownMonthName} only.`);
      return;
    }
    if (event.target.closest("[data-budget-sheet-remove]")) {
      cover.remove();
      saveBudget(settings, category, 0, scope);
      showToast(`${categoryDisplayName(category)} budget removed.`);
      return;
    }
    if (event.target === cover) cover.remove();
  });
  document.body.appendChild(cover);
}

// The top of a budget sheet: what is left (big), a thin bar, one quiet line (spent of limit, a day, where it lands),
// and the card to pay with as a small pill.
function budgetSheetHeroHtml(settings, category, limit, yearMonth, spent) {
  const wholeDollars = (amount) => "$" + Math.round(Math.abs(amount)).toLocaleString("en-US");
  const isCurrentMonth = yearMonth === todayText().slice(0, 7);
  const [year, monthNumber] = yearMonth.split("-").map(Number);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const today = Number(todayText().slice(8, 10));
  let cardPill = "";
  try {
    const card = playbookMainCardByKind(settings)[rewardKindForCategory(category)];
    if (card) cardPill = `<div class="bs-card">&#128179; Pay with <b>${escapeHtml(card.name)}</b> &middot; ${card.rate}x</div>`;
  } catch (error) { cardPill = ""; }
  if (!(limit > 0)) return `<div class="bs-hero"><div class="bs-big">${wholeDollars(spent)} <em>spent in ${monthLabel(yearMonth).split(" ")[0]}</em></div><div class="bs-line">No budget yet: pick a limit below.</div></div>${cardPill}`;
  const left = limit - spent;
  const bits = [`${wholeDollars(spent)} of ${wholeDollars(limit)}`];
  if (isCurrentMonth && left > 0) bits.push(`${wholeDollars(left / (daysInMonth - today + 1))} a day`);
  if (isCurrentMonth && spent > 0) bits.push(`lands near ${wholeDollars((spent / Math.max(1, today)) * daysInMonth)}`);
  return `<div class="bs-hero${left < 0 ? " is-over" : ""}"><div class="bs-big ${left >= 0 ? "positive" : "negative"}">${wholeDollars(left)} <em>${left >= 0 ? "left" : "over"}</em></div>
    <div class="bs-bar"><i style="width:${Math.min(100, (spent / limit) * 100)}%"></i></div><div class="bs-line">${bits.join(" &middot; ")}</div></div>${cardPill}`;
}

// ---- One-time budgets: a gift or trip added in Plan my budgets (settings.budget_plan[YYYY-MM].extras) is its own small budget
// that month. A charge counts toward it when its category is the one-time name (pick charges here, or hold a charge on Spending).
function oneTimeBudgetsFor(settings, yearMonth) {
  return (((settings.budget_plan || {})[yearMonth] || {}).extras || []).map((extra, position) => ({ ...extra, position, category: String(extra.name || "").trim() })).filter((extra) => extra.amount > 0 && extra.category);
}
function oneTimeCategoryNames(settings) {
  return new Set(Object.keys(settings.budget_plan || {}).flatMap((yearMonth) => oneTimeBudgetsFor(settings, yearMonth).map((extra) => extra.category)));
}
function oneTimeIcon(kind) {
  return (ONE_TIME_KINDS.find(([key]) => key === kind) || ONE_TIME_KINDS[3])[2];
}

function openOneTimeSheet(yearMonth, position) {
  const settings = loadSettings();
  const extra = oneTimeBudgetsFor(settings, yearMonth).find((entry) => entry.position === position);
  if (!extra) return;
  const store = loadTransactionStore();
  const monthName = monthLabel(yearMonth).split(" ")[0];
  const inIt = spendingCharges(store).filter((charge) => charge.date.startsWith(yearMonth) && categoryOf(charge) === extra.category);
  const spent = inIt.reduce((sum, charge) => sum + charge.amount, 0);
  const wholeDollars = (amount) => "$" + Math.round(Math.abs(amount)).toLocaleString("en-US");
  const left = extra.amount - spent;
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor budget-sheet bs2";
  cover.style.setProperty("--sheet-accent", "var(--c-f472b6)");
  cover.innerHTML = `<div class="date-box"><div class="bs-title"><span class="oneoff-icon">${oneTimeIcon(extra.kind)}</span><span>${escapeHtml(extra.name)}</span><em class="bs-tag">One-time &middot; ${monthName}</em></div>
    <div class="bs-hero"><div class="bs-big ${left >= 0 ? "positive" : "negative"}">${wholeDollars(left)} <em>${left >= 0 ? "left" : "over"}</em></div>
      <div class="bs-bar"><i style="width:${Math.min(100, (spent / extra.amount) * 100)}%"></i></div><div class="bs-line">${wholeDollars(spent)} of ${wholeDollars(extra.amount)} &middot; ${inIt.length} charge${inIt.length === 1 ? "" : "s"}</div></div>
    ${inIt.length ? `<div class="bs-charges">${inIt.slice(0, 6).map((charge) => `<div><span>${escapeHtml(merchantName(charge))}<em>${shortMonthDay(charge.date)}</em></span><b>${formatMoney(charge.amount)}</b></div>`).join("")}${inIt.length > 6 ? `<div class="bs-more">${inIt.length - 6} more</div>` : ""}</div>` : `<div class="bs-line bs-empty">No charges in it yet. Pick the ones that were for ${escapeHtml(extra.name)}.</div>`}
    <button class="choice-button is-wide is-apply bs-save" data-oneoff-pick><b>Pick charges</b></button>
    <button class="choice-button is-wide" data-oneoff-edit><b>Change amount or name</b></button></div>`;
  cover.addEventListener("click", (event) => {
    if (event.target.closest("[data-oneoff-pick]")) { cover.remove(); pickChargesForOneTime(yearMonth, position); return; }
    if (event.target.closest("[data-oneoff-edit]")) { cover.remove(); editOneTimeBudget(yearMonth, position); return; }
    if (event.target === cover) cover.remove();
  });
  document.body.appendChild(cover);
}

// Tap charges from that month to put them in (or take them out of) the one-time budget. Saved on Done.
function pickChargesForOneTime(yearMonth, position) {
  const settings = loadSettings();
  const extra = oneTimeBudgetsFor(settings, yearMonth).find((entry) => entry.position === position);
  if (!extra) return;
  const charges = spendingCharges(loadTransactionStore()).filter((charge) => charge.date.startsWith(yearMonth) && charge.amount > 0).sort((first, second) => second.date.localeCompare(first.date));
  const picked = new Set(charges.filter((charge) => categoryOf(charge) === extra.category).map((charge) => charge.transaction_id));
  const startedWith = new Set(picked);
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet planner-sheet tool-sheet oneoff-picker";
  const pickedTotal = () => charges.filter((charge) => picked.has(charge.transaction_id)).reduce((sum, charge) => sum + charge.amount, 0);
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="sheet-title-row"><div class="date-question">${oneTimeIcon(extra.kind)} ${escapeHtml(extra.name)}</div><button class="sheet-header-action" data-oneoff-done>Done</button></div>
      <div class="oneoff-picked">${picked.size} picked &middot; <b>${formatMoney(pickedTotal())}</b> of ${formatMoney(extra.amount)}</div>
      <div class="tool-scroll"><div class="oneoff-list">${charges.map((charge) => `<button class="oneoff-pick${picked.has(charge.transaction_id) ? " is-on" : ""}" data-pick-charge="${escapeHtml(charge.transaction_id)}"><i></i><span><b>${escapeHtml(merchantName(charge))}</b><em>${shortMonthDay(charge.date)} &middot; ${escapeHtml(categoryDisplayName(categoryOf(charge)))}</em></span><b>${formatMoney(charge.amount)}</b></button>`).join("") || `<div class="small">No charges in ${monthLabel(yearMonth)} yet.</div>`}</div></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    const row = event.target.closest("[data-pick-charge]");
    if (row) { const id = row.dataset.pickCharge; if (picked.has(id)) picked.delete(id); else picked.add(id); draw(); return; }
    if (event.target.closest("[data-oneoff-done]") || event.target === cover) {
      const fresh = loadSettings();
      fresh.transaction_categories = { ...(fresh.transaction_categories || {}) };
      for (const id of picked) if (!startedWith.has(id)) fresh.transaction_categories[id] = extra.category;
      for (const id of startedWith) if (!picked.has(id)) delete fresh.transaction_categories[id]; // back to automatic
      saveSettings(fresh);
      setTransactionCategories(fresh.transaction_categories);
      cover.remove();
      showSpendingKeepingOpen(fresh);
      showToast(`${extra.name}: ${picked.size} charge${picked.size === 1 ? "" : "s"}, ${formatMoney(pickedTotal())}.`);
    }
  });
  document.body.appendChild(cover);
}

function editOneTimeBudget(yearMonth, position) {
  const settings = loadSettings();
  const plan = settings.budget_plan[yearMonth];
  const extra = plan.extras[position];
  const oldName = String(extra.name || "").trim();
  openSetupItemSheet({
    title: "One-time budget", icon: oneTimeIcon(extra.kind), accent: "var(--c-f472b6)", saveLabel: "Save",
    fields: [{ id: "name", label: "Name", value: extra.name }, { id: "amount", label: "Amount ($, empty removes it)", isMoney: true, value: extra.amount }],
    save: (values) => {
      if (Number.isNaN(values.amount)) { plan.extras.splice(position, 1); return; }
      if (!(values.amount > 0)) return "Type an amount more than 0.";
      const newName = String(values.name || "").trim() || oldName;
      // A new name carries its charges along.
      if (newName !== oldName) for (const [id, category] of Object.entries(settings.transaction_categories || {})) if (category === oldName) settings.transaction_categories[id] = newName;
      plan.extras[position] = { ...extra, name: newName, amount: Math.round(values.amount) };
    },
  }, () => {
    saveSettings(settings);
    setTransactionCategories(settings.transaction_categories || {});
    showSpendingKeepingOpen(settings);
    showToast("One-time budget saved.");
  });
}

document.addEventListener("click", (event) => {
  const row = event.target.closest("#page-budget [data-oneoff]");
  if (!row) return;
  openOneTimeSheet(row.dataset.oneoffMonth, Number(row.dataset.oneoff));
});

// Tap a budget row to open it (hold still works, and hold and drag still moves it).
document.addEventListener("click", (event) => {
  const row = event.target.closest("#page-budget .budget-card[data-budget-key]");
  if (!row || row.classList.contains("swiped") || event.target.closest(".swipe-delete, .remove-link")) return;
  openBudgetSheet(row.dataset.budgetKey);
});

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

// Pay for a month that has not started: each payday is your usual deposit, unless you typed a one-time amount for that day or
// added a paycheck you know is coming (that one stands in for the payday closest to it).
function plannedPayForFutureMonth(settings, yearMonth, usualPayEach) {
  const paycheck = settings.paycheck || {};
  const amountByPayday = {};
  const lastDay = new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
  for (let day = 1; day <= lastDay; day += 1) {
    const dateText = `${yearMonth}-${String(day).padStart(2, "0")}`;
    if (isPaydayOn(paycheck, dateText)) amountByPayday[dateText] = (paycheck.one_time_amount_overrides || {})[dateText] ?? usualPayEach;
  }
  const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  let extraTyped = 0;
  for (const typed of paycheck.expected_paychecks || []) {
    if (!typed.date.startsWith(yearMonth)) continue;
    let closest = null;
    for (let gap = -4; gap <= 6; gap += 1) {
      const payday = shift(typed.date, gap);
      if (payday in amountByPayday && (closest === null || Math.abs(gap) < Math.abs(closest.gap))) closest = { payday, gap };
    }
    if (closest) amountByPayday[closest.payday] = typed.amount; else extraTyped += typed.amount;
  }
  for (const other of settings.other_paychecks || []) extraTyped += paydaysInMonth(other, yearMonth) * other.usual_take_home_amount;
  return Object.values(amountByPayday).reduce((sum, amount) => sum + amount, extraTyped);
}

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
  const earnedThisMonth = Math.max(0, earnedInMonth(store, thisMonth, settings).total);
  return {
    months, paydays, isThisMonth, earnedThisMonth,
    // Card annual fees are planned from the Cards settings below, so they are not averaged in as "Bank fees".
    averages: categoryMonthlyAverages(charges, months).filter((entry) => entry.category !== "BANK_FEES" && !oneTimeCategoryNames(settings).has(entry.category)),
    lastMonthBudgets: budgetsForMonth(settings, previousYearMonth(yearMonth)),
    autoPay: Math.round(isThisMonth ? earnedThisMonth + paydaysAhead(settings, store, yearMonth).amount : plannedPayForFutureMonth(settings, yearMonth, usualPayEach)),
    autoBills: Math.round(plannedBillsForMonth(settings, yearMonth)),
    scheduled: annualFeesInMonth(settings, yearMonth),
  };
}

function openBudgetPlanner(onlyMonth) {
  const settings = loadSettings();
  const thisMonth = todayText().slice(0, 7);
  const nextMonth = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)), 1)).toISOString().slice(0, 7);
  let monthKey = onlyMonth || (Number(todayText().slice(8, 10)) >= 22 ? nextMonth : thisMonth); // late in the month, plan the next one; onlyMonth = edit just that month
  let plan, state;
  let saveAs = "month"; // "month" = just the planned month, "usual" = your usual budgets
  const draftsByMonth = {}; // switching months keeps what you typed for each one
  const wholeDollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const monthName = (yearMonth) => monthLabel(yearMonth).split(" ")[0];
  const loadMonth = () => {
    plan = budgetPlannerData(settings, monthKey);
    const saved = (settings.budget_plan || {})[monthKey] || {};
    if (draftsByMonth[monthKey]) { state = draftsByMonth[monthKey]; addYourCategoriesToPlan(); return; }
    // Pay and bills follow what the app knows (typed paychecks, known bill amounts) unless you typed that number yourself.
    state = draftsByMonth[monthKey] = { pay: saved.payTyped ? saved.pay : plan.autoPay, bills: saved.billsTyped ? saved.bills : plan.autoBills, payTyped: Boolean(saved.payTyped), billsTyped: Boolean(saved.billsTyped), added: [...(saved.added || [])], save: saved.save ?? 300, setByYou: { ...(saved.setByYou || {}) }, held: { ...(saved.held || {}) }, extras: [...(saved.extras || [])], spread: Boolean(saved.spread) };
    // A month with no plan of its own starts from your usual budgets, when you have set them.
    if (!(settings.budget_plan || {})[monthKey] && budgetSourceForMonth(settings, monthKey) !== "month" && Object.keys(usualBudgetAmounts()).length) applyUsualBudgets();
  };
  const addYourCategoriesToPlan = () => { for (const added of state.added) if (!plan.averages.some((entry) => entry.category === added.category)) plan.averages.push({ category: added.category, name: added.name, average: 0 }); };
  const categoryIsYours = (entry) => entry.category in state.setByYou;
  // Your usual budgets (the every-month set) become this month's amounts; categories not in the plan yet are added.
  const usualBudgetAmounts = () => (settings.usual_budgets && settings.usual_budgets.budgets) || {};
  const applyUsualBudgets = () => {
    const usualAmounts = usualBudgetAmounts();
    state.setByYou = { ...usualAmounts }; state.held = {}; state.spread = false;
    for (const category of Object.keys(usualAmounts)) if (!plan.averages.some((entry) => entry.category === category) && !state.added.some((entry) => entry.category === category)) state.added.push({ category, name: categoryDisplayName(category) });
    addYourCategoriesToPlan();
  };
  const totals = () => {
    const scheduledTotal = plan.scheduled.reduce((sum, fee) => sum + fee.amount, 0);
    const extrasTotal = state.extras.reduce((sum, extra) => sum + extra.amount, 0);
    const everythingElse = Math.max(0, state.pay - state.bills - state.save - scheduledTotal - extrasTotal);
    // Budgets start at what you usually spend (rounded up to $5); money past that stays "extra" until you add it to savings
    // or spread it over the budgets. Amounts you set (or that hold still after a change, state.held) always count as they are.
    const fixed = { ...state.held, ...state.setByYou };
    const usualNeed = plan.averages.reduce((sum, entry) => sum + (entry.category in fixed ? fixed[entry.category] : Math.ceil(entry.average / 5) * 5), 0);
    const toBudget = state.spread ? everythingElse : Math.min(everythingElse, usualNeed);
    let suggestions = suggestBudgets(plan.averages, toBudget, fixed);
    // With room for everything, each budget is simply its usual amount rounded up to $5 (no rounding change piled on one).
    if (!state.spread && everythingElse >= usualNeed) suggestions = suggestions.map((entry) => entry.isSetByYou ? entry : { ...entry, suggested: Math.ceil(entry.average / 5) * 5 });
    return { everythingElse, scheduledTotal, extrasTotal, suggestions };
  };
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet planner-sheet tool-sheet planner-v2"; // tool-sheet: title and buttons stay put, the middle scrolls
  const moneyInput = (key) => `<span class="pv-input"><i>$</i><input data-planner-input="${key}" type="number" inputmode="decimal" value="${Math.round(state[key])}" aria-label="${key}"></span>`;
  const drawWhen = () => {
    cover.querySelector(".planner-when").innerHTML = `${onlyMonth ? "" : `<div class="pv-months">${[thisMonth, nextMonth].map((yearMonth) => `<button class="${yearMonth === monthKey ? "is-on" : ""}" data-planner-month="${yearMonth}">${monthName(yearMonth)}</button>`).join("")}</div>`}${Object.keys(usualBudgetAmounts()).length ? `<button class="pv-link pv-use-usual" data-planner-usual-budgets="yes">Use my usual budgets</button>` : ""}`;
  };
  // Footer: where the plan goes (just this month, or every month) and Save.
  const drawSaveAs = () => {
    cover.querySelector(".planner-save-as").innerHTML = `<button class="pv-usual-button${saveAs === "usual" ? " is-on" : ""}" data-planner-save-as="toggle">${saveAs === "usual" ? "&#10003; This will be your every-month budget" : "Make this your every-month budget"}</button>`;
    cover.querySelector("[data-planner-apply] b").textContent = saveAs === "usual" ? "Save as my usual" : `Save for ${monthName(monthKey)}`;
  };
  const drawTop = () => { drawWhen(); };
  // 2. Where the money to spend comes from: pay, minus bills, savings and one-time costs. Drawn on its own so typing keeps focus.
  const drawMoney = () => {
    const result = totals();
    const oneTimeRows = [...plan.scheduled.map((fee) => `<div class="pv-sub"><span>&#128197; ${escapeHtml(fee.name)}</span><b>&minus;${wholeDollars(fee.amount)}</b></div>`),
      ...state.extras.map((extraCost, position) => `<button class="pv-sub" data-plan-extra="${position}"><span>${(ONE_TIME_KINDS.find(([kind]) => kind === extraCost.kind) || ONE_TIME_KINDS[3])[2]} ${escapeHtml(extraCost.name)}</span><b>&minus;${wholeDollars(extraCost.amount)}</b></button>`)].join("");
    const money = `<div class="pv-label">Money for ${monthName(monthKey)}</div><div class="pv-card pv-money">
      <label class="pv-line"><span>Pay<small>${plan.paydays} payday${plan.paydays === 1 ? "" : "s"}${plan.isThisMonth ? ` · ${wholeDollars(plan.earnedThisMonth)} in so far` : ""}</small></span>${moneyInput("pay")}</label>
      <label class="pv-line"><span>Bills and subscriptions</span><span class="pv-minus">&minus;</span>${moneyInput("bills")}</label>
      <label class="pv-line"><span>Savings</span><span class="pv-minus">&minus;</span>${moneyInput("save")}</label>
      <div class="pv-line pv-onetime"><span>One-time costs</span><b>${result.scheduledTotal + result.extrasTotal > 0 ? `&minus;${wholeDollars(result.scheduledTotal + result.extrasTotal)}` : "$0"}</b></div>
      ${oneTimeRows}<button class="pv-add" data-planner-add-oneoff>+ Gift, trip or fee</button>
      <div class="pv-line pv-result"><span>To spend</span><b data-pv-to-spend></b></div></div><div class="pv-note" data-pv-note></div>`;
    cover.querySelector(".planner-money").innerHTML = money;
  };

  const drawResult = () => {
    const result = totals();
    const plannedTotal = result.suggestions.reduce((sum, entry) => sum + entry.suggested, 0);
    const extra = Math.round(result.everythingElse - plannedTotal);
    const usualTotal = plan.averages.reduce((sum, entry) => sum + entry.average, 0);
    const shortBy = Math.round(usualTotal - result.everythingElse);
    const filledPercent = result.everythingElse > 0 ? Math.min(100, (plannedTotal / result.everythingElse) * 100) : (plannedTotal > 0 ? 100 : 0);
    // 1. The one number: what is budgeted out of what there is to spend, and what to do with the rest.
    const extraLine = result.everythingElse <= 0 ? `<span class="negative">Nothing left after bills and savings</span>` : extra < 0 ? `<span class="negative">Over by <b>${wholeDollars(-extra)}</b></span>`
      : extra < 5 ? `<span class="positive">Every dollar has a job</span>` : `<span><b>${wholeDollars(extra)}</b> extra</span>`;
    const extraActions = Object.keys(state.held).length && extra <= -5 ? `<span class="pv-extra-actions"><button data-planner-resplit>Fit the others</button></span>` : "";
    const budgetedTotal = Math.max(1, plannedTotal, result.everythingElse);
    const insidePercent = Math.min(plannedTotal, Math.max(0, result.everythingElse)) / budgetedTotal * 100;
    const overPercent = Math.max(0, plannedTotal - Math.max(0, result.everythingElse)) / budgetedTotal * 100;
    const tickPercent = Math.max(0, result.everythingElse) / budgetedTotal * 100;
    const heroLook = result.everythingElse <= 0 || extra < 0 ? "is-over" : extra < 5 ? "is-even" : "is-extra";
    const heroIcon = heroLook === "is-over" ? "!" : heroLook === "is-even" ? "&#10003;" : "+";
    const heroTitle = result.everythingElse <= 0 ? "Nothing left to budget" : extra < 0 ? `Over by ${wholeDollars(-extra)}` : extra < 5 ? `Saving ${wholeDollars(state.save)}` : state.save > 0 ? `${wholeDollars(state.save)} savings, ${wholeDollars(extra)} extra` : `${wholeDollars(extra)} extra`;
    const hero = `<div class="pv-hero2 ${heroLook}"><div class="pv-hero2-head"><span class="pv-hero2-icon">${heroIcon}</span><div><b>${heroTitle}</b><small>${wholeDollars(plannedTotal)} budgeted of ${wholeDollars(result.everythingElse)}</small></div></div>
      <div class="pv-meter"><i class="pv-meter-in" style="width:${insidePercent}%"></i><i class="pv-meter-over" style="left:${insidePercent}%;width:${overPercent}%"></i>${overPercent > 0 ? `<em class="pv-meter-tick" style="left:${tickPercent}%"></em>` : ""}</div>
      ${state.spread || extraActions ? `<div class="pv-hero2-foot">${state.spread ? `<button class="pv-link" data-planner-extra="usual">Back to usual</button>` : extraActions}</div>` : ""}</div>`;
    // 3. The budgets themselves: tap or hold one to set it.
    const categoryRows = result.suggestions.map((entry) => `<button class="pv-row" data-plan-category="${escapeHtml(entry.category)}"><i style="background:${CATEGORY_COLORS[entry.category] || "var(--c-9ca3af)"}"></i><span>${escapeHtml(entry.name)}<small>${categoryIsYours(entry) ? "set by you" : `usually ${wholeDollars(entry.average)}`}${plan.lastMonthBudgets[entry.category] ? ` &middot; ${monthName(previousYearMonth(monthKey)).slice(0, 3)} budget ${wholeDollars(plan.lastMonthBudgets[entry.category])}` : ""}</small></span><b>${wholeDollars(entry.suggested)}</b></button>`).join("");
    cover.querySelector("[data-pv-to-spend]").textContent = wholeDollars(result.everythingElse);
    cover.querySelector("[data-pv-note]").textContent = shortBy > 0 ? `That's ${wholeDollars(shortBy)} less than you usually spend.` : "";
    cover.querySelector(".planner-hero").innerHTML = hero;
    cover.querySelector(".planner-result").innerHTML = `
      <div class="pv-label">Budgets <em>tap one to change it</em></div><div class="pv-card pv-list">${categoryRows || '<div class="small pv-empty">No spending history yet.</div>'}</div>
      <button class="pv-add-category" data-planner-add-category><i>+</i>Add a category</button>
      ${plannerRewardsLine(settings, result.suggestions)}`;
  };
  const drawAll = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-8b9cf7)">&#10024;</span><span>Plan my budgets</span></div>
      <div class="planner-when"></div>
      <div class="tool-scroll"><div class="planner-hero"></div><div class="planner-money"></div><div class="planner-result"></div></div>
      <div class="tool-footer planner-footer"><div class="planner-save-as"></div>
      <div class="choice-list filter-actions planner-actions"><button class="choice-button" data-planner-cancel><b>Cancel</b></button><button class="choice-button is-apply" data-planner-apply><b>Save</b></button></div></div></div>`;
    drawTop();
    drawMoney();
    drawResult();
    drawSaveAs();
  };
  // + Add a category: pick one with no budget yet (or type a new one), then its amount.
  const addCategory = async () => {
    const inList = new Set(plan.averages.map((entry) => entry.category));
    const choices = spendingCategoryChoices(settings).filter((category) => category !== "OTHER" && !inList.has(category) && !oneTimeCategoryNames(settings).has(category))
      .map((category) => ({ title: categoryDisplayName(category), detail: "", value: category, color: CATEGORY_COLORS[category] || "var(--c-9ca3af)" }));
    choices.push({ title: "New category\u2026", detail: "Type a name", value: "__new__", wide: true, icon: "+", tint: "var(--c-a78bfa)" });
    const picked = await askChoice("Add a category", choices, "category-picker charge-sheet");
    if (!picked) return;
    const askAmount = (category, name, needsName) => openSetupItemSheet({
      title: needsName ? "New category" : `${name} budget`, icon: "&#127919;", accent: CATEGORY_COLORS[category] || "var(--c-a78bfa)", saveLabel: "Add",
      fields: [...(needsName ? [{ id: "name", label: "Name", placeholder: "for example: Pets" }] : []), { id: "amount", label: `Amount for ${monthName(monthKey)} ($)`, isMoney: true, value: "" }],
      save: (values) => {
        const finalName = needsName ? String(values.name || "").trim() : name;
        if (!finalName) return "Type a name.";
        if (!(values.amount > 0)) return "Type an amount more than 0.";
        const key = needsName ? finalName : category;
        if (plan.averages.some((entry) => entry.category === key)) return "That category is already in the list.";
        // Hold the others where they are, so only the total moves by this amount.
        totals().suggestions.forEach((suggestion) => { if (!(suggestion.category in state.setByYou)) state.held[suggestion.category] = suggestion.suggested; });
        state.added.push({ category: key, name: finalName });
        state.setByYou[key] = Math.round(values.amount);
        addYourCategoriesToPlan();
      },
    }, () => { drawResult(); showToast("Category added."); });
    askAmount(picked === "__new__" ? "" : picked, picked === "__new__" ? "" : categoryDisplayName(picked), picked === "__new__");
  };
  // Hold a category or a one-time cost to change it (a sheet on top of the planner); the planner re-draws when it is saved.
  const editCategory = (category) => {
    const entry = totals().suggestions.find((suggestion) => suggestion.category === category);
    openSetupItemSheet({
      title: `${entry.name} budget`, icon: "&#127919;", accent: CATEGORY_COLORS[category] || "var(--c-8b9cf7)", saveLabel: "Set",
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
      title: existing ? "Change one-time cost" : "Add a one-time cost", icon: "&#127873;", accent: "var(--c-f472b6)", saveLabel: existing ? "Save" : "Add",
      fields: [{ id: "kind", label: "What is it?", chips: ONE_TIME_KINDS.map(([kind, name]) => [kind, name, "var(--c-f472b6)"]), value: existing ? existing.kind : "gift" },
        { id: "name", label: "Name", placeholder: "for example: Birthday gift", value: existing ? existing.name : "" },
        { id: "amount", label: existing ? "Amount ($, empty removes it)" : "Amount ($)", isMoney: true, value: existing ? existing.amount : "" }],
      save: (values) => {
        if (existing && Number.isNaN(values.amount)) { state.extras.splice(position, 1); return; }
        if (!(values.amount > 0)) return "Type an amount more than 0.";
        const kindName = (ONE_TIME_KINDS.find(([kind]) => kind === values.kind) || ONE_TIME_KINDS[3])[1];
        const updated = { kind: values.kind, name: values.name || kindName, amount: Math.round(values.amount) };
        if (existing) state.extras[position] = updated; else state.extras.push(updated);
      },
    }, () => { drawMoney(); drawResult(); showToast(existing ? "One-time cost updated." : "One-time cost added."); });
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
    if (box.dataset.plannerInput === "pay" || box.dataset.plannerInput === "bills") state[box.dataset.plannerInput + "Typed"] = true;
    drawResult();
  });
  cover.addEventListener("click", (event) => {
    const monthButton = event.target.closest("[data-planner-month]");
    if (monthButton) { monthKey = monthButton.dataset.plannerMonth; loadMonth(); drawTop(); drawMoney(); drawResult(); drawSaveAs(); return; }
    if (event.target.closest("[data-planner-add-oneoff]")) { editOneTime(null); return; }
    if (event.target.closest("[data-planner-add-category]")) { addCategory(); return; }
    const extraButton = event.target.closest("[data-planner-extra]");
    if (extraButton) {
      const choice = extraButton.dataset.plannerExtra;
      if (choice === "save") {
        const result = totals();
        const extra = Math.floor((result.everythingElse - result.suggestions.reduce((sum, entry) => sum + entry.suggested, 0)) / 5) * 5;
        state.save += extra;
        showToast(`Added ${wholeDollars(extra)} to savings: ${wholeDollars(state.save)} this month.`);
      } else if (choice === "spread") { state.spread = true; state.held = {}; showToast("Spread the extra over your budgets."); }
      else { state.spread = false; state.held = {}; showToast("Back to your usual amounts."); }
      drawMoney();
      drawResult();
      return;
    }
    const planRow = event.target.closest("[data-plan-category], [data-plan-extra]");
    if (planRow) { if (planRow.dataset.planCategory) editCategory(planRow.dataset.planCategory); else editOneTime(Number(planRow.dataset.planExtra)); return; }
    if (event.target.closest("[data-planner-resplit]")) { state.held = {}; drawResult(); showToast("Fit the other categories to what's left."); return; }
    if (event.target.closest("[data-planner-usual-budgets]")) { applyUsualBudgets(); drawResult(); showToast(`${monthName(monthKey)} now uses your usual budgets.`); return; }
    const saveAsButton = event.target.closest("[data-planner-save-as]");
    if (saveAsButton) { saveAs = saveAs === "usual" ? "month" : "usual"; drawSaveAs(); showToast(saveAs === "usual" ? "This plan will become your usual budgets." : `This plan is for ${monthName(monthKey)} only.`); return; }
    if (event.target.closest("[data-planner-apply]")) {
      const picked = totals().suggestions.filter((entry) => entry.suggested > 0);
      if (!picked.length) { showToast("Nothing to set yet: pay is less than bills, savings and one-time costs."); return; }
      const pickedBudgets = Object.fromEntries(picked.map((entry) => [entry.category, entry.suggested]));
      if (saveAs === "usual") {
        setUsualBudgets(settings, pickedBudgets, thisMonth);
        if (settings.monthly_budgets) { delete settings.monthly_budgets[thisMonth]; delete settings.monthly_budgets[monthKey]; } // so this month and the planned one follow the new usual set
      } else setBudgetsForMonth(settings, monthKey, pickedBudgets);
      settings.budget_order = picked.map((entry) => entry.category);
      settings.budget_plan = { ...(settings.budget_plan || {}), [monthKey]: { pay: state.pay, bills: state.bills, payTyped: state.payTyped, billsTyped: state.billsTyped, added: state.added, save: state.save, setByYou: state.setByYou, held: state.held, extras: state.extras, spread: state.spread } };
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
  const editMonthButton = event.target.closest("[data-edit-month-budget]");
  if (editMonthButton) { event.preventDefault(); openBudgetPlanner(editMonthButton.dataset.editMonthBudget); return; }
  if (!event.target.closest("[data-plan-budgets]")) return;
  event.preventDefault();
  openBudgetPlanner();
});

function showSpendingKeepingOpen(settings) {
  const openTiles = [...document.querySelectorAll("#spending-main details")].map((tile) => tile.open);
  showSpendingPage(settings);
  [...document.querySelectorAll("#spending-main details")].forEach((tile, position) => { tile.open = Boolean(openTiles[position]); });
  showBudgetPage(settings); // budgets live on the Budget tab; Spending only shows each category's budget line
}

document.addEventListener("click", async (event) => {
  const removeButton = event.target.closest("[data-remove-budget]");
  const addButton = event.target.closest("[data-add-budget]");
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
  const budgeted = Object.keys(budgetsForMonth(settings, budgetMonthOnScreen()));
  const oneTimeNames = oneTimeCategoryNames(settings);
  const choices = spendingCategoryChoices(settings).filter((category) => !budgeted.includes(category) && !oneTimeNames.has(category)).map((category) => ({ title: categoryDisplayName(category), detail: "", value: category, color: CATEGORY_COLORS[category] || "var(--c-9ca3af)" }));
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
