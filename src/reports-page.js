// Screens for: investment holdings (Retirement tab), Reports and export (Spending tab), Net worth with your own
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
    <div class="holdings-gain">${monthChangePillHtml(changeThisMonth(loadHoldingsHistory(), todayText()))}${gainPillHtml(summary.gain, summary.gainPercent)}</div>
    ${sparklineHtml(weeklyPoints(loadHoldingsHistory()), "#5aa2ff")}
    <div class="debt-stack holdings-stack">${bar}</div>
    <div class="debt-legend">${legend}</div>
    <div class="holdings-list">${top}</div>
    ${rest.length ? `<details class="holdings-more"><summary>All ${summary.holdings.length} holdings</summary>${rest.map(holdingRowHtml).join("")}</details>` : ""}
    ${accountsFoldHtml(summary)}
    <div class="small holdings-asof">From your last refresh${saved.as_of ? ` (${saved.as_of})` : ""}. Not financial advice.</div></div>`;
}

// Each linked account (401(k), Roth IRA, brokerage) with its total and share, folded away.
function accountsFoldHtml(summary) {
  const byAccount = {};
  for (const holding of summary.holdings) byAccount[holding.account] = Math.round(((byAccount[holding.account] || 0) + holding.value) * 100) / 100;
  const accounts = Object.entries(byAccount).sort((first, second) => second[1] - first[1]);
  if (accounts.length < 2) return "";
  return `<details class="holdings-more"><summary>By account (${accounts.length})</summary>${accounts.map(([name, value]) => `<div class="holding-row"><span class="holding-name"><b>${escapeHtml(name)}</b><small>${Math.round((value / summary.total) * 100)}% of everything</small></span><span class="holding-value">${formatMoney(value)}</span></div>`).join("")}</details>`;
}

// ---- Retirement tools: play with your mix, pre-tax or Roth ----
// A "type it" bubble next to a tool's chips, for an exact number. The tool's onTap passes the tap here.
function exactToolChipHtml(key) {
  return `<button class="exact-bubble" data-tool-exact="${key}">&#9998; Type</button>`;
}
function typeToolExact(event, state, redraw, rules) {
  const bubble = event.target.closest("[data-tool-exact]");
  if (!bubble) return false;
  const key = bubble.dataset.toolExact;
  const rule = rules[key];
  let chosen = null;
  openSetupItemSheet({
    title: rule.title, icon: "&#9998;", accent: "#a78bfa", saveLabel: "Use it",
    fields: [{ id: "value", label: `${rule.label} (${rule.min} to ${rule.max})`, isMoney: true, value: state[key] ?? "" }],
    save: (values) => {
      if (!Number.isFinite(values.value) || values.value < rule.min || values.value > rule.max) return `Pick a number from ${rule.min} to ${rule.max}.`;
      chosen = Math.round(values.value);
      return "";
    },
  }, () => { state[key] = chosen; redraw(); showToast(`${rule.title}: ${chosen}%.`); });
  return true;
}
function retireToolsHtml() {
  return `<div class="retire-tools">${toolRowHtml(mixTool, loadSettings())}${toolRowHtml(rothTool, loadSettings())}</div>`;
}

function currentStocksPercent() {
  const share = stocksShareOfHoldings(holdingsSummary(loadHoldings().holdings).kinds);
  return share === null ? 80 : share;
}

const mixTool = {
  key: "mix", name: "Play with your mix", icon: "&#127898;&#65039;", color: "#a78bfa",
  blurb: "Slide between growth and safety. See what it could mean by retirement, and what a bad year could cost.",
  teaser: () => `Now about <b>${currentStocksPercent()}% stocks</b>`,
  startState: () => ({ stocks: currentStocksPercent(), now: currentStocksPercent() }),
  controls: (settings, state) => plannerChips("stocks", [[state.now, "Yours now"], [40, "Careful 40"], [60, "Balanced 60"], [80, "Growth 80"], [100, "All in 100"]], state.stocks)
    + exactToolChipHtml("stocks") + `<div class="mix-slider"><span>Safer</span><input type="range" min="0" max="100" step="5" value="${state.stocks}" data-tool-input="stocks"><span>Growth</span></div>`,
  result: (settings, state) => {
    const stocks = Number(state.stocks);
    const picture = retirementPicture(settings);
    const chosen = mixOutlook(stocks);
    const current = mixOutlook(state.now);
    const project = (returnPercent) => projectRetirement({ balance: picture.balance, yearlyIn: picture.amounts.total, returnPercent, months: picture.months }).final;
    const chosenFinal = project(chosen.returnPercent);
    const difference = chosenFinal - project(current.returnPercent);
    const badYearDrop = Math.round(picture.balance * Math.abs(chosen.badYearPercent) / 100);
    const summary = holdingsSummary(loadHoldings().holdings);
    const biggest = summary.holdings[0];
    const concentration = biggest && biggest.share >= 25 ? `<div class="tool-note">&#9888;&#65039; ${escapeHtml(biggest.ticker || biggest.name)} is ${biggest.share}% of everything. One holding that big moves your whole balance.</div>` : "";
    return `<div class="tool-hero"><div class="tool-hero-label">${stocks}% growth \u00b7 ${100 - stocks}% safer</div><div class="tool-hero-big">${retireDollars(chosenFinal)} <em>by ${picture.retireAge ? "age " + picture.retireAge : "retirement"}</em></div>
        ${Math.abs(difference) >= 1 && stocks !== state.now ? `<div class="report-pair"><span>Against your mix now</span><span class="${difference >= 0 ? "is-gain" : "is-loss"}"><b>${difference >= 0 ? "+" : "\u2212"}${retireDollars(Math.abs(difference))}</b></span></div>` : ""}</div>
      <div class="mix-facts">
        <div><span>Grows about</span><b>${chosen.returnPercent}% a year</b></div>
        <div><span>A bad year (like 2008)</span><b class="is-loss">\u2212${chosen.badYearPercent * -1}% \u2248 \u2212${retireDollars(badYearDrop)}</b></div>
      </div>${concentration}
      ${picture.amounts.match > 0 ? `<div class="small tool-note">&#127873; Includes the ${retireDollars(picture.amounts.match)} a year work adds.</div>` : ""}
      <div class="small tool-note">Uses your balance, what you and work put in, and your retirement age from this tab. Stocks are assumed to grow ${MIX_BUCKETS.growth.returnPercent}% a year and bonds and cash ${MIX_BUCKETS.safer.returnPercent}%, from long-run history. Real years swing a lot. Not financial advice.</div>`;
  },
};

mixTool.onTap = (event, settings, state, redraw) => typeToolExact(event, state, redraw, { stocks: { title: "Growth share", label: "% in stocks", min: 0, max: 100 } });

const TAX_RATE_CHOICES = [[10, "10%"], [12, "12%"], [22, "22%"], [24, "24%"], [32, "32%"], [35, "35%"]];

const rothTool = {
  key: "roth", name: "Pre-tax or Roth?", icon: "&#9878;&#65039;", color: "#4ade80",
  blurb: "The same money out of your paycheck, two ways. Pre-tax skips tax now and pays it later; Roth pays now and is tax-free later.",
  teaser: () => "Which one leaves you more",
  startState: (settings) => {
    const picture = retirementPicture(settings);
    const startPercent = picture.amounts.percentOfPay || (picture.plan.mode !== "amount" && picture.plan.percent) || 6;
    return { percent: Math.round(startPercent), yearly: Math.round(picture.amounts.you) || 6000, years: Math.max(1, Math.round(picture.months / 12)) || 30, returnPercent: picture.plan.return_percent || 7, taxNow: 22, taxLater: 12 };
  },
  controls: (settings, state) => `<div class="tool-section-title">Your tax rate now</div>${plannerChips("taxNow", TAX_RATE_CHOICES, state.taxNow)}${exactToolChipHtml("taxNow")}
    <div class="tool-section-title">Your tax rate in retirement (a guess)</div>${plannerChips("taxLater", TAX_RATE_CHOICES, state.taxLater)}${exactToolChipHtml("taxLater")}
    ${rothContributionControlsHtml(settings, state)}`,
  result: (settings, state) => {
    const paycheck = rothPaycheckAmounts(settings, state);
    const result = pretaxOrRoth({ yearly: paycheck ? paycheck.you : Number(state.yearly) || 0, taxNowPercent: Number(state.taxNow), taxLaterPercent: Number(state.taxLater), years: Number(state.years), returnPercent: Number(state.returnPercent) });
    const widest = Math.max(result.traditional, result.roth, 1);
    const bar = (label, amount, color, isWinner) => `<div class="report-row${isWinner ? " is-winner" : ""}"><span>${label}${isWinner ? " <em>more</em>" : ""}</span><b>${retireDollars(amount)}</b><i style="width:${Math.max(3, Math.round((amount / widest) * 100))}%;background:${color}"></i></div>`;
    const headline = result.winner === "tie" ? "About the same either way" : result.winner === "roth" ? `Roth leaves you about ${retireDollars(result.difference)} more` : `Pre-tax leaves you about ${retireDollars(result.difference)} more`;
    const paycheckLine = paycheck ? `<div class="report-pair"><span>${state.percent}% \u2248 <b>${retireDollars(paycheck.perCheckYou)}</b> a paycheck</span><span><b>${retireDollars(paycheck.you)}</b> a year</span></div>` : "";
    const matchLine = paycheck && paycheck.match > 0 ? `<div class="tool-note">&#127873; Your employer adds about <b>${retireDollars(paycheck.match)}</b> a year on top. That always goes in pre-tax, whichever you pick.</div>` : "";
    return `<div class="tool-hero"><div class="tool-hero-label">After tax, in ${state.years} years</div><div class="tool-hero-big roth-headline">${headline}</div>${paycheckLine}</div>${matchLine}
      ${bar("Pre-tax (traditional)", result.traditional, "#5aa2ff", result.winner === "traditional")}
      ${bar("Roth (after-tax)", result.roth, "#4ade80", result.winner === "roth")}
      ${bar("Half and half", result.half, "#a78bfa", false)}
      <div class="tool-note">The rule of thumb: <b>lower tax now than later, pick Roth. Higher now, pick pre-tax.</b> Not sure? Half and half spreads the bet. Pre-tax also cuts this year's taxes by about ${retireDollars(result.taxSavedNowEachYear)}.</div>
      <div class="small tool-note">Grows ${state.returnPercent}% a year for ${state.years} years (from this tab). An employer match always goes in pre-tax. Roth IRAs have income limits; a Roth 401(k) does not. Not tax or financial advice.</div>`;
  },
};

rothTool.onTap = (event, settings, state, redraw) => typeToolExact(event, state, redraw, {
  percent: { title: "Of each paycheck", label: "% of pay", min: 1, max: 100 },
  taxNow: { title: "Tax rate now", label: "% tax", min: 0, max: 50 },
  taxLater: { title: "Tax rate in retirement", label: "% tax", min: 0, max: 50 },
});

// A % of each paycheck when your salary is known (About you on this tab); otherwise a yearly amount to type.
function rothPaycheckAmounts(settings, state) {
  const picture = retirementPicture(settings);
  if (!(picture.salary.amount > 0)) return null;
  return retirementYearlyAmounts({ salary: picture.salary.amount, checksPerYear: picture.checksPerYear, mode: "percent", percent: Number(state.percent) || 0, matchRate: picture.retirement.match_rate || 0, matchUpTo: picture.retirement.match_up_to || 0 });
}

function rothContributionControlsHtml(settings, state) {
  if (!rothPaycheckAmounts(settings, state)) {
    return `<div class="tool-section-title">From your paycheck a year</div><div class="add-pay-money roth-yearly"><i>$</i><input type="number" inputmode="decimal" value="${state.yearly}" data-tool-input="yearly"></div>
      <div class="small tool-note">Add your salary under About you on this tab to use a % of each paycheck instead.</div>`;
  }
  return `<div class="tool-section-title">Of each paycheck</div>${plannerChips("percent", [[3, "3%"], [6, "6%"], [10, "10%"], [15, "15%"]], state.percent)}${exactToolChipHtml("percent")}
    <div class="mix-slider"><span>1%</span><input type="range" min="1" max="30" step="1" value="${state.percent}" data-tool-input="percent"><span>30%</span></div>`;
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
  cover.innerHTML = `<div class="date-box"><div class="year-cards">${cards.map(([icon, label, big, line], position) => `<section class="year-card" style="--card-hue:${[210, 150, 40, 330, 270, 190][position % 6]}"><span class="year-icon">${icon}</span><span class="year-label">${label}</span><b class="year-big">${big}</b><span class="year-line">${line}</span></section>`).join("")}</div>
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
  return `<button class="pto-plan-button tool-row-button" data-open-year="${year}" style="--tool-color:#fbbf24"><span class="planner-tile-icon">&#127881;</span><span><b>Your ${year} in review</b><em>Swipe through your year</em></span><span class="planner-tool-chevron">&#8250;</span></button>`;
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
    const worthHistory = Object.fromEntries((settings.net_worth_history || []).map((entry) => [entry.date, entry.net_worth]));
    return `<div class="tool-hero"><div class="tool-hero-label">Net worth</div><div class="tool-hero-big">${formatMoney(netWorth(settings))}</div>
        <div class="holdings-gain">${monthChangePillHtml(changeThisMonth(worthHistory, todayText()))}</div>${sparklineHtml(weeklyPoints(worthHistory), "#fbbf24")}</div>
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
  const yearButton = event.target.closest("[data-open-year]");
  if (yearButton) { openYearInReview(Number(yearButton.dataset.openYear)); return; }
  if (event.target.closest("[data-open-networth]")) {
    const settings = loadSettings();
    if (settings) openPlannerToolSheet(netWorthTool, settings);
  }
});
TOOLS_OPENED_ELSEWHERE.push(mixTool, rothTool); // opened from rows on the Retirement tab
