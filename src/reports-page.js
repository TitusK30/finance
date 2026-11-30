// Screens for: investment holdings (Retirement tab), Reports and export (Spending tab), Net worth with your own
// assets and debts (tap Net worth on Home), and splitting a charge or giving it a note and tags (hold a charge).

// ---- Holdings, kept on this phone after each refresh ----
const HOLDINGS_KEY = "finance_os_holdings";

// holdings is undefined when the relay is older than the app (it never sends them).
function saveHoldings(holdings, asOfDate, problems) {
  const relayIsOld = !Array.isArray(holdings);
  try { localStorage.setItem(HOLDINGS_KEY, JSON.stringify({ as_of: asOfDate, holdings: relayIsOld ? [] : holdings, problems: problems || [], relay_is_old: relayIsOld })); } catch (error) { /* storage full: keep the last ones */ }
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

function gainPillHtml(gain, percent) {
  if (gain === null) return "";
  const word = gain >= 0 ? "up" : "down";
  return `<span class="trend-pill ${gain >= 0 ? "is-down" : "is-up"}">${gain >= 0 ? "▲" : "▼"} ${formatMoney(Math.abs(gain))}${percent !== null ? ` (${Math.abs(percent)}%)` : ""} ${word}</span>`;
}

function holdingRowHtml(holding) {
  const title = holding.ticker ? `<b>${escapeHtml(holding.ticker)}</b> <span>${escapeHtml(holding.name)}</span>` : `<b>${escapeHtml(holding.name)}</b>`;
  const gainText = holding.gain === null ? "" : `<em class="${holding.gain >= 0 ? "is-gain" : "is-loss"}">${holding.gain >= 0 ? "+" : "−"}${formatMoney(Math.abs(holding.gain))}</em>`;
  return `<div class="holding-row"><span class="holding-name">${title}<small>${holding.share}% · ${escapeHtml(holding.account)}</small></span><span class="holding-value">${formatMoney(holding.value)}${gainText}</span></div>`;
}

// One calm tile: the total first, then what kind of things you own, then the biggest five. Everything else folds away.
function holdingsBlockHtml() {
  const saved = loadHoldings();
  const summary = holdingsSummary(saved.holdings);
  if (!summary.holdings.length) {
    return `<div class="tile holdings-tile is-empty"><div class="hero-label">What you own</div><div class="small">${holdingsEmptyReason(saved)}</div></div>`;
  }
  const bar = summary.kinds.map((kind) => `<i style="flex:${kind.value};background:${kind.color}"></i>`).join("");
  const legend = summary.kinds.map((kind) => `<span><i class="dot" style="background:${kind.color}"></i>${kind.label} ${kind.share}%</span>`).join("");
  const top = summary.holdings.slice(0, 5).map(holdingRowHtml).join("");
  const rest = summary.holdings.slice(5);
  return `<div class="tile holdings-tile">
    <div class="hero-label">What you own</div>
    <div class="holdings-total">${moneyHtml(summary.total)}</div>
    <div class="holdings-gain">${gainPillHtml(summary.gain, summary.gainPercent)}${summary.gain !== null ? `<span class="small">since you bought</span>` : ""}</div>
    <div class="debt-stack holdings-stack">${bar}</div>
    <div class="debt-legend">${legend}</div>
    <div class="holdings-list">${top}</div>
    ${rest.length ? `<details class="holdings-more"><summary>All ${summary.holdings.length} holdings</summary>${rest.map(holdingRowHtml).join("")}</details>` : ""}
    <div class="small holdings-asof">From your last refresh${saved.as_of ? ` (${saved.as_of})` : ""}. Not financial advice.</div></div>`;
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
  key: "reports", name: "Reports and export", icon: "&#128202;", color: "#5aa2ff",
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
      ${categoriesShown.map((entry) => reportBarRowHtml(`${escapeHtml(entry.name)} <em>${entry.share}%</em>`, entry.total, widestCategory, CATEGORY_COLORS[entry.category] || "#9ca3af")).join("")}
      ${report.categories.length > 5 ? `<button class="report-more" data-report-all>${state.showAll ? "Show fewer" : `Show all ${report.categories.length}`}</button>` : ""}
      ${monthBars}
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
const ASSET_KINDS = [["asset", "Something I own", "#4ade80"], ["debt", "Something I owe", "#ff6b6b"]];

function netWorthRowHtml(label, amount, note = "") {
  return `<div class="networth-row"><span>${label}${note ? `<small>${note}</small>` : ""}</span><b class="${amount < 0 ? "is-loss" : ""}">${amount < 0 ? "−" : ""}${formatMoney(Math.abs(amount))}</b></div>`;
}

const netWorthTool = {
  key: "networth", name: "Net worth", icon: "&#128142;", color: "#fbbf24",
  blurb: "Everything you have, minus everything you owe. Add a house, a car or crypto so the total is complete.",
  result: (settings) => {
    const owedOnCards = Object.values(settings.credit_cards).reduce((sum, card) => sum + (card.current_balance || 0), 0);
    const yours = (settings.manual_assets || []).map((item, position) => `<div class="networth-row swipe-item is-yours" data-asset-edit="${position}">
        <span><i class="dot" style="background:${item.kind === "debt" ? "#ff6b6b" : "#4ade80"}"></i>${escapeHtml(item.name)}${item.updated ? `<small>updated ${escapeHtml(item.updated)}</small>` : ""}</span>
        <b class="${item.kind === "debt" ? "is-loss" : ""}">${item.kind === "debt" ? "−" : ""}${formatMoney(item.value)}</b>
        <span data-remove-asset="${position}" hidden></span></div>`).join("");
    return `<div class="tool-hero"><div class="tool-hero-label">Net worth</div><div class="tool-hero-big">${formatMoney(netWorth(settings))}</div></div>
      <div class="tool-section-title">From your accounts</div>
      ${netWorthRowHtml("Checking", settings.starting_balances.checking_balance)}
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
    title: existing ? `Update ${existing.name}` : "Add to net worth", icon: "&#128142;", accent: "#fbbf24",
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
    title: `Move part of ${formatMoney(charge.amount)}`, icon: "&#9986;&#65039;", accent: "#a78bfa",
    fields: [
      { id: "category", label: "To", chips: categories.map((category) => [category, categoryDisplayName(category), CATEGORY_COLORS[category] || "#9ca3af"]), value: categories[0] },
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
    title: `${merchantName(charge)} · ${formatMoney(charge.amount)}`, icon: "&#128221;", accent: "#5aa2ff",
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
  if (event.target.closest("[data-open-networth]")) {
    const settings = loadSettings();
    if (settings) openPlannerToolSheet(netWorthTool, settings);
  }
});
