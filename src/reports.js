// Reports, spreadsheet export and investment holdings. Pure functions only (no screen, no storage), so they can be tested.

// ---- Date ranges for a report ----
const REPORT_RANGES = [["thismonth", "This month"], ["lastmonth", "Last month"], ["thisyear", "This year"], ["lastyear", "Last year"], ["custom", "Pick dates"]];

// Returns { from, to } (both YYYY-MM-DD, inclusive). "custom" uses the dates you picked.
function reportRangeDates(rangeKey, today, customFrom, customTo) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthText = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
  if (rangeKey === "lastmonth") {
    const y = month === 1 ? year - 1 : year;
    const m = month === 1 ? 12 : month - 1;
    return { from: `${monthText(y, m)}-01`, to: `${monthText(y, m)}-${lastDayOf(y, m)}` };
  }
  if (rangeKey === "thisyear") return { from: `${year}-01-01`, to: today };
  if (rangeKey === "lastyear") return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  if (rangeKey === "custom" && customFrom && customTo) return customFrom <= customTo ? { from: customFrom, to: customTo } : { from: customTo, to: customFrom };
  return { from: `${monthText(year, month)}-01`, to: today };
}

// ---- The report ----
// charges: spending charges (positive = spent, negative = refund). deposits: pay deposits (negative amounts, as the bank sends them).
// partsOf(charge) splits a charge into [{ category, amount }] (split charges count in several categories).
function spendingReport(charges, deposits, from, to, partsOf, nameOfCategory) {
  const inRange = (item) => item.date >= from && item.date <= to;
  const chargesInRange = charges.filter(inRange);
  const byCategory = {};
  const byMonth = {};
  for (const charge of chargesInRange) {
    for (const part of partsOf(charge)) byCategory[part.category] = roundReportCents((byCategory[part.category] || 0) + part.amount);
    const yearMonth = charge.date.slice(0, 7);
    byMonth[yearMonth] = roundReportCents((byMonth[yearMonth] || 0) + charge.amount);
  }
  const spent = roundReportCents(chargesInRange.reduce((sum, charge) => sum + charge.amount, 0));
  const earned = roundReportCents(-deposits.filter(inRange).reduce((sum, deposit) => sum + deposit.amount, 0));
  const categories = Object.entries(byCategory).filter(([, total]) => total > 0).sort((first, second) => second[1] - first[1])
    .map(([category, total]) => ({ category, name: nameOfCategory(category), total, share: spent > 0 ? Math.round((total / spent) * 100) : 0 }));
  const months = Object.entries(byMonth).sort((first, second) => first[0].localeCompare(second[0])).map(([yearMonth, total]) => ({ yearMonth, total }));
  return { from, to, spent, earned, net: roundReportCents(earned - spent), count: chargesInRange.length, categories, months };
}

function roundReportCents(amount) {
  return Math.round(amount * 100) / 100;
}

// ---- Spreadsheet (CSV) export ----
// rows: [{ date, merchant, category, amount, account, pending, note, tags }]. Opens in Excel, Numbers and Google Sheets.
function chargesCsv(rows) {
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text) && !/^-?\d/.test(text)) text = "'" + text; // never let a merchant name run as a spreadsheet formula
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = ["Date", "Merchant", "Category", "Amount", "Account", "Pending", "Note", "Tags"];
  const lines = rows.map((row) => [row.date, row.merchant, row.category, Number(row.amount).toFixed(2), row.account, row.pending ? "yes" : "", row.note, (row.tags || []).join("; ")].map(cell).join(","));
  return [header.join(","), ...lines].join("\r\n");
}

// ---- Investment holdings ----
// holdings: [{ account, name, ticker, type, value, cost_basis }] from the relay. Types are Plaid's security types.
const HOLDING_TYPES = {
  equity: ["Stocks", "var(--c-5aa2ff)"],
  etf: ["Funds", "var(--c-a78bfa)"],
  "mutual fund": ["Funds", "var(--c-a78bfa)"],
  "fixed income": ["Bonds", "var(--c-fbbf24)"],
  cash: ["Cash", "var(--c-4ade80)"],
  derivative: ["Other", "var(--c-9ca3af)"],
  cryptocurrency: ["Crypto", "var(--c-fb923c)"],
};

function holdingsSummary(holdings) {
  const rows = (holdings || []).filter((holding) => holding && Number.isFinite(holding.value) && holding.value > 0)
    .sort((first, second) => second.value - first.value);
  const total = roundReportCents(rows.reduce((sum, holding) => sum + holding.value, 0));
  const withCost = rows.filter((holding) => Number.isFinite(holding.cost_basis) && holding.cost_basis > 0);
  const costTotal = roundReportCents(withCost.reduce((sum, holding) => sum + holding.cost_basis, 0));
  const valueWithCost = roundReportCents(withCost.reduce((sum, holding) => sum + holding.value, 0));
  const gain = withCost.length ? roundReportCents(valueWithCost - costTotal) : null;
  const byKind = {};
  for (const holding of rows) {
    const [label, color] = HOLDING_TYPES[String(holding.type || "").toLowerCase()] || ["Other", "var(--c-9ca3af)"];
    byKind[label] = byKind[label] || { label, color, value: 0 };
    byKind[label].value = roundReportCents(byKind[label].value + holding.value);
  }
  const kinds = Object.values(byKind).sort((first, second) => second.value - first.value)
    .map((kind) => ({ ...kind, share: total > 0 ? Math.round((kind.value / total) * 100) : 0 }));
  const shown = rows.map((holding) => ({
    ...holding,
    share: total > 0 ? Math.round((holding.value / total) * 1000) / 10 : 0,
    gain: Number.isFinite(holding.cost_basis) && holding.cost_basis > 0 ? roundReportCents(holding.value - holding.cost_basis) : null,
  }));
  return { total, gain, gainPercent: gain !== null && costTotal > 0 ? Math.round((gain / costTotal) * 1000) / 10 : null, kinds, holdings: shown };
}

// ---- Values over time (invested total, net worth) ----
// history: { "YYYY-MM-DD": value }, one per day (the last refresh of the day wins), trimmed to the newest keepDays.
function addDailySnapshot(history, date, value, keepDays = 800) {
  if (!Number.isFinite(value)) return history || {};
  const updated = { ...(history || {}), [date]: roundReportCents(value) };
  return Object.fromEntries(Object.entries(updated).sort((first, second) => first[0].localeCompare(second[0])).slice(-keepDays));
}

// The last value of each week (weeks start on Monday), oldest first, at most `weeks` of them.
function weeklyPoints(history, weeks = 26) {
  const byWeek = {};
  for (const [date, value] of Object.entries(history || {}).sort((first, second) => first[0].localeCompare(second[0]))) {
    const day = new Date(date + "T00:00:00Z");
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    byWeek[day.toISOString().slice(0, 10)] = value;
  }
  return Object.entries(byWeek).slice(-weeks).map(([week, value]) => ({ week, value }));
}

// Change since the month began: today's value minus the last value before the 1st (or the month's first value).
function changeThisMonth(history, today) {
  const entries = Object.entries(history || {}).sort((first, second) => first[0].localeCompare(second[0]));
  if (entries.length < 2) return null;
  const monthStart = today.slice(0, 8) + "01";
  const before = entries.filter(([date]) => date < monthStart).pop() || entries.find(([date]) => date >= monthStart);
  const latest = entries[entries.length - 1];
  if (!before || before[0] === latest[0]) return null;
  return roundReportCents(latest[1] - before[1]);
}

// ---- Year in review ----
function yearInReview(charges, deposits, year, partsOf, nameOfCategory, nameOfMerchant) {
  const report = spendingReport(charges, deposits, `${year}-01-01`, `${year}-12-31`, partsOf, nameOfCategory);
  const byMerchant = {};
  for (const charge of charges.filter((item) => item.date.startsWith(String(year)) && item.amount > 0)) {
    const name = nameOfMerchant(charge);
    byMerchant[name] = byMerchant[name] || { name, total: 0, visits: 0 };
    byMerchant[name].total = roundReportCents(byMerchant[name].total + charge.amount);
    byMerchant[name].visits += 1;
  }
  const topMerchant = Object.values(byMerchant).sort((first, second) => second.total - first.total)[0] || null;
  const biggestMonth = [...report.months].sort((first, second) => second.total - first.total)[0] || null;
  const calmestMonth = report.months.length > 1 ? [...report.months].sort((first, second) => first.total - second.total)[0] : null;
  const keptPercent = report.earned > 0 ? Math.round((report.net / report.earned) * 100) : null;
  return { year, ...report, topCategory: report.categories[0] || null, topMerchant, biggestMonth, calmestMonth, keptPercent };
}

if (typeof module !== "undefined") module.exports = { addDailySnapshot, weeklyPoints, changeThisMonth, yearInReview, REPORT_RANGES, reportRangeDates, spendingReport, chargesCsv, holdingsSummary };
