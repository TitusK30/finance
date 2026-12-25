// Spending extras, round 2: double charges, final amounts that changed, charges with no category, money people pay you back,
// a page per store, saved filters and picking many charges at once. The math lives in spending.js (pure, tested).

const OWED_DEFAULT_COLOR = "var(--c-34d399)";

function saveChargeFlags(settings, flags) {
  settings.charge_flags = flags;
  saveSettings(settings);
  setChargeFlags(flags);
}

// Charges as the bank sent them (not the spending copies), found by id or by the pending id they came from.
function storedChargeFor(store, savedId) {
  return store.transactions[savedId] || Object.values(store.transactions).find((charge) => charge.was_pending_id === savedId) || null;
}

// ---- Needs a look: double charges, final amounts that changed, charges with no category ----
function reviewBlockHtml(settings, store, allCharges) {
  const today = todayText();
  const pairs = possibleDuplicates(allCharges, settings.duplicates_ok || [], today);
  const since = addDays(today, -10);
  // A restaurant, bar or coffee charge that rose by up to 40% from pending to final is a tip, not something to check.
  const isTipBump = (charge) => charge.category === "FOOD_AND_DRINK" && charge.amount + (charge.payback_share || 0) > charge.pending_amount
    && charge.amount + (charge.payback_share || 0) <= charge.pending_amount * 1.4;
  const changed = allCharges.filter((charge) => charge.pending_amount != null && charge.posted_date >= since && !charge.pending && !isTipBump(charge));
  const needCategory = uncategorizedCharges(allCharges);
  const leftOut = Object.entries(settings.charge_flags || {}).filter(([, flag]) => flag.duplicate).map(([savedId]) => storedChargeFor(store, savedId)).filter(Boolean);
  if (!pairs.length && !changed.length && !needCategory.length && !leftOut.length) return "";
  const shortDate = (dateText) => shortMonthDay(dateText);
  const pairRows = pairs.map((pair) => `<div class="review-row"><span class="review-dot is-bad"></span><div class="review-text"><b>Charged twice?</b>
      <span>${escapeHtml(merchantName(pair.second))} · ${formatMoney(pair.second.amount)} on ${shortDate(pair.first.date)} and ${shortDate(pair.second.date)}</span>
      <div class="review-actions"><button data-duplicate-leave="${escapeHtml(pair.second.transaction_id)}">Leave one out</button><button data-duplicate-ok="${escapeHtml(pair.pairKey)}">Both are real</button></div></div></div>`).join("");
  const changedRows = changed.slice(0, 4).map((charge) => `<div class="review-row"><span class="review-dot is-warn"></span><div class="review-text"><b>${escapeHtml(merchantName(charge))}</b>
      <span>Final amount ${formatMoney(charge.amount + (charge.payback_share || 0))}, pending was ${formatMoney(charge.pending_amount)}</span></div>
      <b class="${charge.amount + (charge.payback_share || 0) > charge.pending_amount ? "negative" : "positive"}">${charge.amount + (charge.payback_share || 0) > charge.pending_amount ? "+" : "−"}${formatMoney(Math.abs(charge.amount + (charge.payback_share || 0) - charge.pending_amount))}</b></div>`).join("");
  const categoryRow = needCategory.length ? `<button class="review-row review-tap" data-sort-uncategorized><span class="review-dot"></span><div class="review-text"><b>${needCategory.length} charge${needCategory.length === 1 ? "" : "s"} need${needCategory.length === 1 ? "s" : ""} a category</b>
      <span>Sort them one by one, a rule can do the rest</span></div><span class="outlook-chevron">&#8250;</span></button>` : "";
  const leftOutFold = leftOut.length ? `<details class="review-fold"><summary class="small">${leftOut.length} left out as double charges</summary>${leftOut.map((charge) =>
    `<button class="review-row review-tap" data-duplicate-restore="${escapeHtml(charge.transaction_id)}"><span class="review-dot"></span><div class="review-text"><b>${escapeHtml(merchantName(charge))} · ${formatMoney(charge.amount)}</b><span>${shortDate(charge.date)} · tap to put it back</span></div></button>`).join("")}</details>` : "";
  return `<div class="tile review-tile"><div class="small review-title">Needs a look</div>${pairRows}${categoryRow}${changedRows}${leftOutFold}</div>`;
}

// Purchases from the last 90 days that ended up in Other.
function uncategorizedCharges(allCharges) {
  const since = addDays(todayText(), -90);
  return allCharges.filter((charge) => charge.amount > 0 && charge.date >= since && categoryOf(charge) === "OTHER");
}

document.addEventListener("click", (event) => {
  const leave = event.target.closest("[data-duplicate-leave]");
  const okay = event.target.closest("[data-duplicate-ok]");
  const restore = event.target.closest("[data-duplicate-restore]");
  if (!leave && !okay && !restore) return;
  const settings = loadSettings();
  const flags = { ...(settings.charge_flags || {}) };
  if (leave) { flags[leave.dataset.duplicateLeave] = { ...(flags[leave.dataset.duplicateLeave] || {}), duplicate: true }; saveChargeFlags(settings, flags); showToast("Left out of spending. Tap it under Needs a look to put it back."); }
  if (restore) { const { duplicate, ...rest } = flags[restore.dataset.duplicateRestore] || {}; if (Object.keys(rest).length) flags[restore.dataset.duplicateRestore] = rest; else delete flags[restore.dataset.duplicateRestore]; saveChargeFlags(settings, flags); showToast("Put back in spending."); }
  if (okay) { settings.duplicates_ok = [...(settings.duplicates_ok || []), okay.dataset.duplicateOk].slice(-200); saveSettings(settings); showToast("Got it, both count."); }
  showEverything();
});

// Walk through charges with no category: pick one per charge (a rule can sort the rest), Skip, or Stop.
async function sortUncategorized() {
  const skipped = new Set();
  let sortedCount = 0;
  for (;;) {
    const settings = loadSettings();
    const remaining = uncategorizedCharges(spendingCharges(loadTransactionStore())).filter((charge) => !skipped.has(charge.transaction_id));
    if (!remaining.length) break;
    const charge = remaining[0];
    const choices = spendingCategoryChoices(settings).filter((category) => category !== "OTHER")
      .map((category) => ({ title: categoryDisplayName(category), detail: "", value: category, color: CATEGORY_COLORS[category] || "var(--c-9ca3af)" }));
    choices.push({ title: "Skip this one", detail: "Leave it in Other", value: "__skip__", wide: true });
    const picked = await askChoice(`${remaining.length} left · ${merchantName(charge)} · ${formatMoney(charge.amount)} · ${shortMonthDay(charge.date)}`, choices, "category-picker", { label: "Stop", value: "__stop__" });
    if (!picked || picked === "__stop__") break;
    if (picked === "__skip__") { skipped.add(charge.transaction_id); continue; }
    settings.transaction_categories = { ...(settings.transaction_categories || {}), [charge.transaction_id]: picked };
    setTransactionCategories(settings.transaction_categories);
    await askAboutMerchantRule(settings, charge, picked);
    saveSettings(settings);
    setMerchantRules(settings.merchant_rules);
    sortedCount += 1;
  }
  showEverything();
  showToast(sortedCount ? `Sorted ${sortedCount} charge${sortedCount === 1 ? "" : "s"}.` : "Nothing changed.");
}
document.addEventListener("click", (event) => { if (event.target.closest("[data-sort-uncategorized]")) sortUncategorized(); });

// ---- Money people pay you back (a friend's share, a work expense) ----
// Only your share counts as spending; the rest waits under Owed to you until you mark it paid back.
function paybackEntries(settings, store) {
  return Object.entries(settings.charge_flags || {}).filter(([, flag]) => flag.payback).map(([savedId, flag]) => {
    const charge = storedChargeFor(store, savedId);
    if (!charge) return null;
    const owed = roundCents(Math.min(charge.amount, Number(flag.payback.amount) || charge.amount));
    return { savedId, charge, who: String(flag.payback.who || "Someone"), owed, settled: Boolean(flag.payback.settled) };
  }).filter(Boolean).sort((first, second) => second.charge.date.localeCompare(first.charge.date));
}

function owedBlockHtml(settings, store) {
  const entries = paybackEntries(settings, store);
  if (!entries.length) return "";
  const open = entries.filter((entry) => !entry.settled), done = entries.filter((entry) => entry.settled);
  const total = roundCents(open.reduce((sum, entry) => sum + entry.owed, 0));
  const byPerson = {};
  for (const entry of open) byPerson[entry.who] = roundCents((byPerson[entry.who] || 0) + entry.owed);
  const people = Object.entries(byPerson).sort((first, second) => second[1] - first[1]).map(([who, amount]) => `<span class="owed-person">${escapeHtml(who)} <b>${formatMoney(amount)}</b></span>`).join("");
  const rowHtml = (entry) => `<button class="review-row review-tap" data-payback-open="${escapeHtml(entry.savedId)}"><span class="review-dot" style="background:${entry.settled ? "var(--muted-text)" : OWED_DEFAULT_COLOR}"></span>
    <div class="review-text"><b>${escapeHtml(merchantName(entry.charge))}</b><span>${escapeHtml(entry.who)} · ${shortMonthDay(entry.charge.date)}${entry.owed < entry.charge.amount ? ` · of ${formatMoney(entry.charge.amount)}` : ""}</span></div><b>${formatMoney(entry.owed)}</b></button>`;
  return `<details class="tile category-tile spending-accent owed-tile" style="--tile-accent:${OWED_DEFAULT_COLOR}"><summary><div class="tile-row"><b>Owed to you</b><b class="positive">${formatMoney(total)}</b></div>
    <div class="owed-people">${people || `<span class="small">All paid back</span>`}</div></summary>
    ${open.map(rowHtml).join("")}${done.length ? `<details class="review-fold"><summary class="small">${done.length} paid back</summary>${done.map(rowHtml).join("")}</details>` : ""}</details>`;
}

// Set who pays you back and how much (all of it or a share). Names you used before show as quick picks.
function editPayback(savedId) {
  const settings = loadSettings();
  const store = loadTransactionStore();
  const charge = storedChargeFor(store, savedId);
  if (!charge) return;
  const flag = (settings.charge_flags || {})[savedId] || {};
  const knownNames = [...new Set(paybackEntries(settings, store).map((entry) => entry.who))].slice(0, 4);
  openSetupItemSheet({
    title: `${merchantName(charge)} · ${formatMoney(charge.amount)}`, icon: "&#128184;", accent: OWED_DEFAULT_COLOR,
    note: "Only your share counts as spending. Their part waits under Owed to you until you mark it paid back.",
    fields: [
      { id: "who", label: "Who pays you back", placeholder: "A name, or Work", value: flag.payback ? flag.payback.who : "", quick: [...knownNames, "Work"].filter((name, position, all) => all.indexOf(name) === position).map((name) => [name, name]) },
      { id: "amount", label: "How much they owe", isMoney: true, prefix: "$", value: flag.payback ? Number(flag.payback.amount) || charge.amount : charge.amount,
        quick: [[charge.amount, "All of it"], [roundCents(charge.amount / 2), "Half"]] },
    ],
    save: (values) => {
      const amount = Number(values.amount);
      if (!String(values.who || "").trim()) return "Type who pays you back.";
      if (!(amount > 0) || amount > charge.amount + 0.005) return `Type an amount up to ${formatMoney(charge.amount)}.`;
      const fresh = loadSettings();
      const flags = { ...(fresh.charge_flags || {}) };
      flags[savedId] = { ...(flags[savedId] || {}), payback: { who: String(values.who).trim().slice(0, 40), amount: roundCents(amount), settled: Boolean(flag.payback && flag.payback.settled) } };
      saveChargeFlags(fresh, flags);
      return "";
    },
  }, () => { showEverything(); showToast("Saved. Only your share counts as spending now."); });
}

async function openPaybackChoices(savedId) {
  const settings = loadSettings();
  const flag = (settings.charge_flags || {})[savedId];
  if (!flag || !flag.payback) { editPayback(savedId); return; }
  const picked = await askChoice(`${flag.payback.who} · ${formatMoney(Number(flag.payback.amount) || 0)}`, [
    { title: flag.payback.settled ? "Not paid back yet" : "Mark paid back", detail: "", value: "settle", wide: true },
    { title: "Change who or how much", detail: "", value: "edit", wide: true },
    { title: "Stop tracking", detail: "It all counts as your spending again", value: "stop", wide: true },
  ], "category-picker");
  if (!picked) return;
  if (picked === "edit") { editPayback(savedId); return; }
  const flags = { ...(settings.charge_flags || {}) };
  if (picked === "settle") flags[savedId] = { ...flag, payback: { ...flag.payback, settled: !flag.payback.settled } };
  else { const { payback, ...rest } = flag; if (Object.keys(rest).length) flags[savedId] = rest; else delete flags[savedId]; }
  saveChargeFlags(settings, flags);
  showEverything();
  showToast(picked === "settle" ? (flag.payback.settled ? "Marked as still owed." : "Marked paid back.") : "Stopped tracking. It all counts as yours again.");
}
document.addEventListener("click", (event) => {
  const row = event.target.closest("[data-payback-open]");
  if (row) openPaybackChoices(row.dataset.paybackOpen);
});

// ---- A page per store: tap any charge ----
function openMerchantSheet(chargeId) {
  const store = loadTransactionStore();
  const allCharges = spendingCharges(store);
  const tapped = allCharges.find((charge) => charge.transaction_id === chargeId);
  if (!tapped) return;
  const key = merchantKeyOf(tapped);
  const visits = allCharges.filter((charge) => merchantKeyOf(charge) === key && charge.amount > 0);
  const total = roundCents(visits.reduce((sum, charge) => sum + charge.amount, 0));
  const thisYear = todayText().slice(0, 4);
  const yearTotal = roundCents(visits.filter((charge) => charge.date.startsWith(thisYear)).reduce((sum, charge) => sum + charge.amount, 0));
  const months = recentYearMonths(todayText().slice(0, 7), 6);
  const byMonth = months.map((yearMonth) => [yearMonth, roundCents(visits.filter((charge) => charge.date.startsWith(yearMonth)).reduce((sum, charge) => sum + charge.amount, 0))]);
  const biggestMonth = Math.max(1, ...byMonth.map(([, amount]) => amount));
  const firstVisit = visits.length ? visits[visits.length - 1].date : tapped.date;
  const monthsSpan = Math.max(1, Math.round(daysApartOf(firstVisit, todayText()) / 30.4));
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker";
  cover.innerHTML = `<div class="date-box merchant-sheet"><div class="sheet-title-row"><div class="date-question">${escapeHtml(merchantName(tapped))}</div><button class="sheet-header-action" data-close-merchant>Done</button></div>
    <div class="merchant-stats">
      <div><span class="small">All the time</span><b>${formatMoney(total)}</b></div><div><span class="small">This year</span><b>${formatMoney(yearTotal)}</b></div>
      <div><span class="small">Visits</span><b>${visits.length}</b></div><div><span class="small">Average</span><b>${formatMoney(visits.length ? total / visits.length : 0)}</b></div>
      <div><span class="small">A month</span><b>${formatMoney(total / monthsSpan)}</b></div><div><span class="small">Category</span><b>${escapeHtml(categoryDisplayName(categoryOf(tapped)))}</b></div></div>
    <div class="filter-label">Last 6 months</div>
    <div class="merchant-bars">${byMonth.map(([yearMonth, amount]) => `<div class="merchant-bar-col"><span class="merchant-bar" style="height:${Math.max(3, Math.round((amount / biggestMonth) * 64))}px"></span><span class="small">${monthLabel(yearMonth).slice(0, 3)}</span></div>`).join("")}</div>
    <div class="filter-label">Every charge</div>
    <div class="merchant-list">${visits.slice(0, 60).map((charge) => `<div class="tile-row small"><span>${shortMonthDay(charge.date)}${charge.date.slice(0, 4) !== thisYear ? " " + charge.date.slice(0, 4) : ""}${charge.pending ? ' <span class="pending-tag">pending</span>' : ""}</span><b>${formatMoney(charge.amount)}</b></div>`).join("")}${visits.length > 60 ? `<div class="small">and ${visits.length - 60} older</div>` : ""}</div></div>`;
  cover.addEventListener("click", (event) => { if (event.target === cover || event.target.closest("[data-close-merchant]")) cover.remove(); });
  document.body.appendChild(cover);
}

// Tap a charge: its store page.
document.addEventListener("click", (event) => {
  const row = event.target.closest("#page-spending .charge-row[data-charge-id]");
  if (!row || row.classList.contains("transfer-row") || event.target.closest("button")) return;
  if (typeof longPressFired !== "undefined" && longPressFired) return;
  openMerchantSheet(row.dataset.chargeId);
});

// ---- Saved filters: chips under the search box; tap to use, hold to remove ----
function savedFiltersHtml(settings) {
  const saved = settings.saved_filters || [];
  if (!saved.length) return "";
  return `<div class="saved-filters">${saved.map((entry, position) => `<button class="saved-filter-chip" data-saved-filter="${position}">${escapeHtml(entry.name)}</button>`).join("")}</div>`;
}
document.addEventListener("click", (event) => {
  const chip = event.target.closest("[data-saved-filter]");
  if (!chip || savedFilterHeld) return;
  const saved = (loadSettings().saved_filters || [])[Number(chip.dataset.savedFilter)];
  if (!saved) return;
  spendingFilter = { ...emptySpendingFilter(), ...saved.filter, search: saved.filter.search || "" };
  const searchBox = document.getElementById("spending-search");
  if (searchBox) searchBox.value = spendingFilter.search;
  refreshSpendingResults(loadSettings());
  showToast(`Showing ${saved.name}.`);
});
let savedFilterHeld = false;
let savedFilterTimer = null;
document.addEventListener("touchstart", (event) => {
  const chip = event.target.closest("[data-saved-filter]");
  savedFilterHeld = false;
  clearTimeout(savedFilterTimer);
  if (!chip) return;
  savedFilterTimer = setTimeout(async () => {
    savedFilterHeld = true;
    const settings = loadSettings();
    const position = Number(chip.dataset.savedFilter);
    const saved = (settings.saved_filters || [])[position];
    if (!saved) return;
    const picked = await askChoice(saved.name, [{ title: "Remove this saved filter", detail: "", value: "remove", wide: true }], "category-picker");
    if (picked !== "remove") return;
    settings.saved_filters = settings.saved_filters.filter((unused, index) => index !== position);
    saveSettings(settings);
    showSpendingPage(settings);
    showToast("Saved filter removed.");
  }, LONG_PRESS_MS);
}, { passive: true });
document.addEventListener("touchend", () => clearTimeout(savedFilterTimer), { passive: true });
document.addEventListener("touchmove", () => clearTimeout(savedFilterTimer), { passive: true });

function saveCurrentFilter() {
  openSetupItemSheet({ title: "Save this filter", icon: "&#11088;", accent: "var(--c-5aa2ff)", note: "It shows as a chip under the search box.",
    fields: [{ id: "name", label: "Name", placeholder: "Eating out over $30", value: "" }],
    save: (values) => {
      const name = String(values.name || "").trim();
      if (!name) return "Type a name.";
      const fresh = loadSettings();
      fresh.saved_filters = [...(fresh.saved_filters || []).filter((entry) => entry.name !== name), { name: name.slice(0, 30), filter: { ...spendingFilter } }].slice(-12);
      saveSettings(fresh);
      return "";
    } }, () => { showSpendingPage(loadSettings()); showToast("Filter saved."); });
}
document.addEventListener("click", (event) => { if (event.target.closest("[data-save-filter]")) saveCurrentFilter(); });

// While searching the month shown, offer every month when there are more matches there.
document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-search-all-months]")) return;
  spendingFilter.period = "all";
  refreshSpendingResults(loadSettings());
});
