// Screens for: investment holdings (How it's split on the Retirement tab), Reports and export (Spending tab), Net worth with your own
// assets and debts (tap Net worth on Home), and splitting a charge or giving it a note and tags (hold a charge).

// ---- Holdings, kept on this phone after each refresh ----
const HOLDINGS_KEY = "finance_os_holdings";

// holdings is undefined when the relay is older than the app (it never sends them).
function saveHoldings(holdings, asOfDate, problems) {
  const relayIsOld = !Array.isArray(holdings);
  if (!relayIsOld) rememberHoldingsTotal(holdings, asOfDate);
  try { localStorage.setItem(HOLDINGS_KEY, JSON.stringify({ as_of: asOfDate, holdings: relayIsOld ? [] : holdings, problems: problems || [], relay_is_old: relayIsOld })); } catch (error) { /* storage full: keep the last ones */ }
}

// The invested total by day, so the tile can show a line and the change this month.
const HOLDINGS_HISTORY_KEY = "finance_os_holdings_history";
function loadHoldingsHistory() {
  try { return JSON.parse(localStorage.getItem(HOLDINGS_HISTORY_KEY)) || {}; } catch (error) { return {}; }
}
function rememberHoldingsTotal(holdings, asOfDate) {
  const total = holdingsSummary(holdings).total;
  if (!(total > 0)) return;
  try { localStorage.setItem(HOLDINGS_HISTORY_KEY, JSON.stringify(addDailySnapshot(loadHoldingsHistory(), asOfDate, total))); } catch (error) { /* storage full */ }
}

// A small calm line: one point per week. Needs two weeks before it draws.
function sparklineHtml(points, color) {
  if (points.length < 2) return "";
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const coordinates = values.map((value, position) => `${((position / (values.length - 1)) * 100).toFixed(1)},${(28 - ((value - low) / span) * 24).toFixed(1)}`).join(" ");
  return `<svg class="sparkline" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${coordinates}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function monthChangePillHtml(change) {
  if (change === null) return "";
  return `<span class="trend-pill ${change >= 0 ? "is-down" : "is-up"}">${change >= 0 ? "\u25b2" : "\u25bc"} ${formatMoney(Math.abs(change))} this month</span>`;
}

// A plain reason for an empty holdings tile.
function holdingsEmptyReason(saved) {
  if (saved.relay_is_old) return "Your relay is older than the app. Paste the newest relay/worker.mjs into Cloudflare, Deploy, then refresh.";
  const problem = (saved.problems || [])[0];
  if (!problem) return saved.as_of ? "No investment accounts came through. Link a retirement or brokerage login (choose Retirement / investments), then refresh." : "Refresh to load what your retirement and brokerage accounts hold.";
  const reasons = {
    ADDITIONAL_CONSENT_REQUIRED: "hasn't allowed sharing holdings yet. Link it again with Retirement / investments to allow it.",
    PRODUCTS_NOT_SUPPORTED: "doesn't share holdings through Plaid. Its balance still updates.",
    INVALID_PRODUCT: "was linked without investments. Link it again with Retirement / investments.",
    ITEM_LOGIN_REQUIRED: "needs you to sign in again. Link it again to fix it.",
    PRODUCT_NOT_READY: "is still getting ready at Plaid. Try a refresh in a few minutes.",
  };
  return `${escapeHtml(problem.login)} ${reasons[problem.error] || `could not send holdings (${escapeHtml(problem.error)}).`}`;
}

function loadHoldings() {
  try { return JSON.parse(localStorage.getItem(HOLDINGS_KEY)) || { as_of: null, holdings: [] }; } catch (error) { return { as_of: null, holdings: [] }; }
}

// Inside How it's split: the colored bar and up to four kinds. The lists fold away, and show three at a time.
const SPLIT_KINDS_SHOWN = 4;
const HOLDINGS_SHOWN_FIRST = 3;

function holdingsBlockHtml() {
  const saved = loadHoldings();
  const summary = holdingsSummary(saved.holdings);
  const title = `<div class="retire-own-title">How it's split</div>`;
  if (!summary.holdings.length) {
    const hasReason = saved.relay_is_old || (saved.problems || []).length;
    return `${title}<p class="retire-plain">${hasReason ? holdingsEmptyReason(saved) : "Link a retirement account to see it here."}</p>${hasReason ? "" : `<button class="retire-link" data-setup-open="linkbank">Link an account</button>`}`;
  }
  const kinds = splitKindsShown(summary);
  const kindShareText = (kind) => { const percent = (kind.value / summary.total) * 100; return percent < 1 ? "under 1%" : `${Math.round(percent)}%`; };
  const bar = kinds.map((kind) => `<i style="flex:${kind.value / summary.total};background:${kind.color}"></i>`).join("");
  const legend = kinds.map((kind) => `<span><i style="background:${kind.color}"></i>${kind.label} <b>${kindShareText(kind)}</b></span>`).join("");
  const accounts = holdingAccountTotals(summary.holdings);
  return `${title}<div class="debt-stack" aria-hidden="true">${bar}</div><div class="debt-legend">${legend}</div>
    ${holdingsFoldHtml("Each investment", summary.holdings.map((holding) => [holding.ticker || holding.name, holding.ticker ? holding.name : "", holding.value]))}
    ${accounts.length > 1 ? holdingsFoldHtml("By account", accounts.map(([name, value]) => [name, "", value])) : ""}`;
}

// The biggest kinds; the small ones past the limit join into Other.
function splitKindsShown(summary) {
  if (summary.kinds.length <= SPLIT_KINDS_SHOWN) return summary.kinds;
  const biggest = summary.kinds.filter((kind) => kind.label !== "Other").slice(0, SPLIT_KINDS_SHOWN - 1);
  return [...biggest, { label: "Other", color: "var(--c-9ca3af)", value: summary.total - biggest.reduce((sum, kind) => sum + kind.value, 0) }];
}

function holdingAccountTotals(holdings) {
  const totals = {};
  for (const holding of holdings) totals[holding.account] = (totals[holding.account] || 0) + holding.value;
  return Object.entries(totals).sort((first, second) => second[1] - first[1]);
}

function holdingsFoldHtml(title, rows) {
  const rowHtml = ([name, detail, value]) => `<div class="holding-row"><span class="holding-name"><b>${escapeHtml(name)}</b>${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</span><span class="holding-value">${retireShort(value)}</span></div>`;
  const rest = rows.slice(HOLDINGS_SHOWN_FIRST);
  return `<details class="holdings-more" name="retire-holdings"><summary>${title}</summary>${rows.slice(0, HOLDINGS_SHOWN_FIRST).map(rowHtml).join("")}
    ${rest.length ? `<details class="holdings-rest"><summary>Show all ${rows.length}</summary>${rest.map(rowHtml).join("")}</details>` : ""}</details>`;
}

// How much of what you own is stocks (80 until an account is linked). Play with it starts from here.
function currentStocksPercent() {
  const share = stocksShareOfHoldings(holdingsSummary(loadHoldings().holdings).kinds);
  return share === null ? 80 : share;
}

// ---- Year in review: swipe through a few calm cards ----
function openYearInReview(year) {
  const store = loadTransactionStore();
  const settings = loadSettings();
  const review = yearInReview(spendingCharges(store), payDeposits(store, settings, () => true), year, chargeParts, categoryDisplayName, merchantName);
  if (!review.count) { showToast(`No charges saved for ${year}.`); return; }
  const worth = (settings.net_worth_history || []).filter((entry) => entry.date.startsWith(String(year)));
  const worthChange = worth.length > 1 ? worth[worth.length - 1].net_worth - worth[0].net_worth : null;
  const monthName = (yearMonth) => new Date(yearMonth + "-15T00:00:00Z").toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const cards = [
    ["&#127881;", `Your ${year}`, formatMoney(review.spent), `spent across ${review.count} charges`],
    ["&#128176;", "Earned", formatMoney(review.earned), review.keptPercent !== null ? (review.net >= 0 ? `You kept ${formatMoney(review.net)}, ${review.keptPercent}% of it` : `${formatMoney(-review.net)} more went out than came in`) : "Pay from your linked bank"],
    review.topCategory && ["&#127942;", "Where most went", escapeHtml(review.topCategory.name), `${formatMoney(review.topCategory.total)} \u00b7 ${review.topCategory.share}% of the year`],
    review.topMerchant && ["&#128205;", "Your top place", escapeHtml(review.topMerchant.name), `${review.topMerchant.visits} visits \u00b7 ${formatMoney(review.topMerchant.total)}`],
    review.biggestMonth && ["&#128200;", "Biggest month", monthName(review.biggestMonth.yearMonth), `${formatMoney(review.biggestMonth.total)}${review.calmestMonth ? ` \u00b7 calmest was ${monthName(review.calmestMonth.yearMonth)}` : ""}`],
    worthChange !== null && ["&#128142;", "Net worth", `${worthChange >= 0 ? "+" : "\u2212"}${formatMoney(Math.abs(worthChange))}`, `from ${formatMoney(worth[0].net_worth)} to ${formatMoney(worth[worth.length - 1].net_worth)}`],
  ].filter(Boolean);
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker year-review";
  cover.innerHTML = `<div class="date-box"><div class="year-cards">${cards.map(([icon, label, big, line], position) => `<section class="year-card" style="--card-color:${["var(--c-7aa7e8)", "var(--c-7fe3bb)", "var(--c-f1d08f)", "var(--c-f9a8d4)", "var(--c-c4b5fd)", "var(--c-5eead4)"][position % 6]}"><span class="year-icon">${icon}</span><span class="year-label">${label}</span><b class="year-big">${big}</b><span class="year-line">${line}</span></section>`).join("")}</div>
    <div class="year-dots">${cards.map((card, position) => `<i class="${position === 0 ? "is-on" : ""}"></i>`).join("")}</div>
    <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-year-done><b>Done</b></button></div></div>`;
  const strip = cover.querySelector(".year-cards");
  strip.addEventListener("scroll", () => {
    const shown = Math.round(strip.scrollLeft / strip.clientWidth);
    cover.querySelectorAll(".year-dots i").forEach((dot, position) => dot.classList.toggle("is-on", position === shown));
  }, { passive: true });
  cover.addEventListener("click", (event) => { if (event.target.closest("[data-year-done]") || event.target === cover) cover.remove(); });
  document.body.appendChild(cover);
}

function yearInReviewRowHtml() {
  const today = todayText();
  if (today.slice(5, 7) !== "01") return "";
  const year = Number(today.slice(0, 4)) - 1;
  return `<button class="pto-plan-button tool-row-button" data-open-year="${year}" style="--tool-color:var(--c-fbbf24)"><span class="planner-tile-icon">&#127881;</span><span><b>Your ${year} in review</b><em>Swipe through your year</em></span><span class="planner-tool-chevron">&#8250;</span></button>`;
}

// ---- Reports and export ----
function reportBarRowHtml(label, amount, widest, color) {
  const width = widest > 0 ? Math.max(3, Math.round((amount / widest) * 100)) : 0;
  return `<div class="report-row"><span>${label}</span><b>${formatMoney(amount)}</b><i style="width:${width}%;background:${color}"></i></div>`;
}

function reportFor(state) {
  const settings = loadSettings();
  const store = loadTransactionStore();
  const { from, to } = reportRangeDates(state.range, todayText(), state.from, state.to);
  const deposits = payDeposits(store, settings, () => true);
  return spendingReport(spendingCharges(store), deposits, from, to, chargeParts, categoryDisplayName);
}

const reportsTool = {
  key: "reports", name: "Reports and export", icon: "&#128202;", color: "var(--c-5aa2ff)",
  blurb: "Pick a stretch of time. Download it as a spreadsheet for taxes or your own records.",
  startState: () => ({ range: "thismonth", from: todayText().slice(0, 8) + "01", to: todayText(), showAll: false }),
  controls: (settings, state) => plannerChips("range", REPORT_RANGES, state.range)
    + (state.range === "custom" ? `<div class="add-pay-grid report-dates"><input type="date" data-tool-input="from" value="${state.from}"><input type="date" data-tool-input="to" value="${state.to}"></div>` : ""),
  result: (settings, state) => {
    const report = reportFor(state);
    if (!report.count && !report.earned) return `<div class="tool-hero"><div class="tool-hero-label">Nothing here</div><div class="small">No charges or pay in these dates.</div></div>`;
    const widestCategory = report.categories.length ? report.categories[0].total : 0;
    const categoriesShown = state.showAll ? report.categories : report.categories.slice(0, 5);
    const widestMonth = Math.max(0, ...report.months.map((month) => month.total));
    const monthBars = report.months.length > 1 ? `<div class="tool-section-title">By month</div><div class="report-months">${report.months.map((month) => `<div class="report-month"><i style="height:${widestMonth > 0 ? Math.max(4, Math.round((Math.max(0, month.total) / widestMonth) * 100)) : 0}%"></i><span>${shortMonthName(month.yearMonth + "-15")}</span></div>`).join("")}</div>` : "";
    return `<div class="tool-hero"><div class="tool-hero-label">Spent</div><div class="tool-hero-big">${formatMoney(report.spent)} <em>${report.count} charges</em></div>
        <div class="report-pair"><span>Earned <b>${formatMoney(report.earned)}</b></span><span class="${report.net >= 0 ? "is-gain" : "is-loss"}">${report.net >= 0 ? "Kept" : "Short"} <b>${formatMoney(Math.abs(report.net))}</b></span></div></div>
      <div class="tool-section-title">Where it went</div>
      ${categoriesShown.map((entry) => reportBarRowHtml(`${escapeHtml(entry.name)} <em>${entry.share}%</em>`, entry.total, widestCategory, CATEGORY_COLORS[entry.category] || "var(--c-9ca3af)")).join("")}
      ${report.categories.length > 5 ? `<button class="report-more" data-report-all>${state.showAll ? "Show fewer" : `Show all ${report.categories.length}`}</button>` : ""}
      ${monthBars}
      ${state.range === "lastyear" || state.range === "thisyear" ? `<button class="choice-button is-wide report-download" data-open-year="${reportRangeDates(state.range, todayText()).from.slice(0, 4)}"><b>&#127881; Year in review</b><span class="small">Swipe through the highlights</span></button>` : ""}
      <button class="choice-button is-wide report-download" data-report-csv><b>&#11015;&#65039; Download spreadsheet (CSV)</b><span class="small">Every charge with its category, card, note and tags</span></button>`;
  },
  onTap: (event, settings, state, redraw, cover) => {
    if (event.target.closest("[data-report-all]")) { state.showAll = !state.showAll; cover.querySelector(".tool-result").innerHTML = reportsTool.result(settings, state); return; }
    if (event.target.closest("[data-report-csv]")) downloadChargesCsv(state);
  },
};

function downloadChargesCsv(state) {
  const settings = loadSettings();
  const store = loadTransactionStore();
  const { from, to } = reportRangeDates(state.range, todayText(), state.from, state.to);
  const charges = spendingCharges(store).filter((charge) => charge.date >= from && charge.date <= to).reverse();
  const rows = [];
  for (const charge of charges) {
    const { note, tags } = chargeNoteOf(charge);
    for (const part of chargeParts(charge)) {
      rows.push({ date: charge.date, merchant: merchantName(charge), category: categoryDisplayName(part.category), amount: part.amount, account: cardNameForAccount(settings, store, charge.account_id), pending: charge.pending, note, tags });
    }
  }
  if (!rows.length) { showToast("No charges in these dates."); return; }
  const downloadLink = document.createElement("a");
  downloadLink.href = URL.createObjectURL(new Blob([chargesCsv(rows)], { type: "text/csv" }));
  downloadLink.download = `finance_charges_${from}_to_${to}.csv`;
  downloadLink.click();
  showToast(`Saved ${rows.length} rows to a spreadsheet.`);
}

// ---- Net worth: what makes it up, plus things you own or owe that no bank sends ----
const ASSET_KINDS = [["asset", "Something I own", "var(--c-4ade80)"], ["debt", "Something I owe", "var(--c-ff6b6b)"]];

function netWorthRowHtml(label, amount, note = "") {
  return `<div class="networth-row"><span>${label}${note ? `<small>${note}</small>` : ""}</span><b class="${amount < 0 ? "is-loss" : ""}">${amount < 0 ? "−" : ""}${formatMoney(Math.abs(amount))}</b></div>`;
}

const netWorthTool = {
  key: "networth", name: "Net worth", icon: "&#128142;", color: "var(--c-fbbf24)",
  blurb: "Everything you have, minus everything you owe. Add a house, a car or crypto so the total is complete.",
  result: (settings) => {
    const owedOnCards = Object.values(settings.credit_cards).reduce((sum, card) => sum + (card.current_balance || 0), 0);
    const yours = (settings.manual_assets || []).map((item, position) => `<div class="networth-row swipe-item is-yours" data-asset-edit="${position}">
        <span><i class="dot" style="background:${item.kind === "debt" ? "var(--c-ff6b6b)" : "var(--c-4ade80)"}"></i>${escapeHtml(item.name)}${item.updated ? `<small>updated ${escapeHtml(item.updated)}</small>` : ""}</span>
        <b class="${item.kind === "debt" ? "is-loss" : ""}">${item.kind === "debt" ? "−" : ""}${formatMoney(item.value)}</b>
        <span data-remove-asset="${position}" hidden></span></div>`).join("");
    const worthHistory = Object.fromEntries((settings.net_worth_history || []).map((entry) => [entry.date, entry.net_worth]));
    return `<div class="tool-hero"><div class="tool-hero-label">Net worth</div><div class="tool-hero-big">${formatMoney(netWorth(settings))}</div>
        <div class="holdings-gain">${monthChangePillHtml(changeThisMonth(worthHistory, todayText()))}</div>${sparklineHtml(weeklyPoints(worthHistory), "var(--c-fbbf24)")}</div>
      <div class="tool-section-title">From your accounts</div>
      ${netWorthRowHtml("Checking", settings.starting_balances.checking_balance, checkingBankNote(settings))}
      ${netWorthRowHtml("Savings", settings.starting_balances.savings_balance)}
      ${settings.retirement.balance ? netWorthRowHtml("Retirement", settings.retirement.balance) : ""}
      ${settings.hsa.balance ? netWorthRowHtml("HSA", settings.hsa.balance) : ""}
      ${owedOnCards ? netWorthRowHtml("Credit cards", -owedOnCards, "what you owe now") : ""}
      <div class="tool-section-title">Yours${(settings.manual_assets || []).length ? `<span class="small"> · tap to update, swipe to remove</span>` : ""}</div>
      ${yours}
      <button class="add-dashed" data-asset-add>+ Add something you own or owe</button>`;
  },
  onTap: (event, settings, state, redraw) => {
    const remove = event.target.closest("[data-remove-asset]");
    if (remove) {
      const fresh = loadSettings();
      const [removed] = fresh.manual_assets.splice(Number(remove.dataset.removeAsset), 1);
      saveSettings(fresh);
      showToast(`Removed ${removed ? removed.name : "it"}.`);
      redraw();
      showEverything();
      return;
    }
    const edit = event.target.closest("[data-asset-edit]");
    if (edit) { editManualAsset(Number(edit.dataset.assetEdit), redraw); return; }
    if (event.target.closest("[data-asset-add]")) editManualAsset(null, redraw);
  },
};

function editManualAsset(position, afterSave) {
  const settings = loadSettings();
  const existing = position === null ? null : (settings.manual_assets || [])[position];
  openSetupItemSheet({
    title: existing ? `Update ${existing.name}` : "Add to net worth", icon: "&#128142;", accent: "var(--c-fbbf24)",
    fields: [
      { id: "kind", label: "It is", chips: ASSET_KINDS.map(([value, name, color]) => [value, name, color]), value: existing ? existing.kind : "asset" },
      { id: "name", label: "Name", placeholder: "House, car, crypto, loan from family", value: existing ? existing.name : "" },
      { id: "value", label: "What it's worth or what you owe ($)", isMoney: true, value: existing ? existing.value : "" },
    ],
    save: (values) => {
      if (!values.name) return "Give it a name.";
      if (!(values.value >= 0)) return "Type how much it's worth.";
      const fresh = loadSettings();
      fresh.manual_assets = fresh.manual_assets || [];
      const item = { name: values.name.slice(0, 40), kind: values.kind === "debt" ? "debt" : "asset", value: values.value, updated: todayText() };
      if (existing) fresh.manual_assets[position] = item; else fresh.manual_assets.push(item);
      saveSettings(fresh);
      return "";
    },
  }, () => { showToast(existing ? "Updated." : "Added to net worth."); afterSave(); showEverything(); });
}

// ---- Split a charge, or give it a note and tags (both from the hold-a-charge sheet) ----
async function splitCharge(transactionId) {
  const settings = loadSettings();
  const charge = loadTransactionStore().transactions[transactionId];
  if (!settings || !charge || !(charge.amount > 0)) return;
  const parts = chargeParts(charge);
  const leftInOwn = parts.find((part) => part.category === categoryOf(charge));
  const room = leftInOwn ? leftInOwn.amount : 0;
  if (!(room > 0)) { showToast("All of it is already split."); return; }
  const categories = spendingCategoryChoices(settings).filter((category) => category !== categoryOf(charge));
  openSetupItemSheet({
    title: `Move part of ${formatMoney(charge.amount)}`, icon: "&#9986;&#65039;", accent: "var(--c-a78bfa)",
    fields: [
      { id: "category", label: "To", chips: categories.map((category) => [category, categoryDisplayName(category), CATEGORY_COLORS[category] || "var(--c-9ca3af)"]), value: categories[0] },
      { id: "amount", label: `How much (up to ${formatMoney(room)})`, isMoney: true, placeholder: String(Math.round(room / 2)), value: "" },
    ],
    save: (values) => {
      if (!(values.amount > 0)) return "Type how much to move.";
      if (values.amount > room) return `That is more than the ${formatMoney(room)} left.`;
      const fresh = loadSettings();
      fresh.charge_splits = { ...(fresh.charge_splits || {}) };
      const existing = fresh.charge_splits[transactionId] || [];
      const same = existing.find((part) => part.category === values.category);
      if (same) same.amount = Math.round((same.amount + values.amount) * 100) / 100;
      else existing.push({ category: values.category, amount: values.amount });
      fresh.charge_splits[transactionId] = existing;
      saveSettings(fresh);
      return "";
    },
  }, () => { showEverything(); showToast("Split saved. Hold the charge again to split more or undo."); });
}

function undoSplit(transactionId) {
  const settings = loadSettings();
  if (!settings || !settings.charge_splits) return;
  delete settings.charge_splits[transactionId];
  saveSettings(settings);
  showEverything();
  showToast("Split undone.");
}

function editChargeNote(transactionId) {
  const charge = loadTransactionStore().transactions[transactionId];
  if (!charge) return;
  const { note, tags } = chargeNoteOf(charge);
  openSetupItemSheet({
    title: `${merchantName(charge)} · ${formatMoney(charge.amount)}`, icon: "&#128221;", accent: "var(--c-5aa2ff)",
    fields: [
      { id: "note", label: "Note", placeholder: "What was it for?", value: note },
      { id: "tags", label: "Tags (comma between)", placeholder: "trip, work, gift", value: tags.join(", ") },
    ],
    save: (values) => {
      const fresh = loadSettings();
      fresh.charge_notes = { ...(fresh.charge_notes || {}) };
      const newTags = tagsFromText(values.tags);
      if (!values.note && !newTags.length) delete fresh.charge_notes[transactionId];
      else fresh.charge_notes[transactionId] = { note: String(values.note).slice(0, 200), tags: newTags };
      saveSettings(fresh);
      return "";
    },
  }, () => { showEverything(); showToast("Note saved. Search finds notes and tags too."); });
}

// ---- Openers ----
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-open-reports]")) { openPlannerToolSheet(reportsTool, loadSettings()); return; }
  const yearButton = event.target.closest("[data-open-year]");
  if (yearButton) { openYearInReview(Number(yearButton.dataset.openYear)); return; }
  if (event.target.closest("[data-open-networth]")) {
    const settings = loadSettings();
    if (settings) openPlannerToolSheet(netWorthTool, settings);
  }
});
