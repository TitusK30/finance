// Card playbook on the Cards tab: which of your cards to use for each kind of purchase (math in card-catalog.js),
// what that earns a month at your budgets, and how last month compares. Tap a row to pin a card to it; tap one of
// your cards to change which product it is; tap a point value to change what a point is worth.

const STREAMING_WORDS = /netflix|hulu|disney|\bmax\b|hbo|peacock|paramount|spotify|youtube|apple tv|apple music|music|stream|prime video|sling|fubo/i;

// Dollars a month for each kind of purchase: your budget for the category this month, else what you usually spend.
// Streaming comes from your subscriptions on the Bills tab.
function playbookAmounts(settings) {
  const thisMonth = todayText().slice(0, 7);
  const budgets = budgetsForMonth(settings, thisMonth);
  let averages = [];
  try { averages = budgetPlannerData(settings, thisMonth).averages; } catch (error) { averages = []; }
  const usualByCategory = Object.fromEntries(averages.map((entry) => [entry.category, entry.average]));
  const amounts = {};
  for (const rewardKind of REWARD_KINDS) {
    amounts[rewardKind.kind] = Math.round(rewardKind.categories.reduce((sum, category) => sum + (budgets[category] ?? usualByCategory[category] ?? 0), 0));
  }
  amounts.streaming = Math.round(monthlyItemsForTab(settings, "subscriptions").filter((item) => item.paidFrom !== "checking" && STREAMING_WORDS.test(item.name)).reduce((sum, item) => sum + item.monthlyAmount, 0));
  return amounts;
}

// Which of your cards a bank account is (by its last 4 digits, or the card's name).
function cardKeyForAccount(settings, account) {
  if (!account || account.type !== "credit") return null;
  return Object.keys(settings.credit_cards).find((cardKey) => (settings.card_masks || {})[cardKey] === account.mask
    || (account.name && String(settings.credit_cards[cardKey].display_name || "").toLowerCase().includes(String(account.name).toLowerCase()))) || null;
}

// Last full month: what your card charges earned where you put them, and what the playbook would have earned.
function lastMonthRewards(settings, plan) {
  const store = loadTransactionStore();
  const lastMonth = previousYearMonth(todayText().slice(0, 7));
  const bestCentsByKind = Object.fromEntries(plan.rows.map((row) => [row.kind, row.ranked[0].centsPerDollar]));
  let earned = 0;
  let couldHave = 0;
  for (const charge of Object.values(store.transactions)) {
    if (!charge.date.startsWith(lastMonth) || !(charge.amount > 0) || isMoneyMovedNotSpent(charge)) continue;
    const cardKey = cardKeyForAccount(settings, store.accounts[charge.account_id]);
    if (!cardKey) continue;
    const category = categoryOf(charge);
    earned += rewardForCharge(settings, cardKey, category, charge.amount);
    couldHave += (charge.amount * (bestCentsByKind[rewardKindForCategory(category)] || 0)) / 100;
  }
  return { month: lastMonth, earned: Math.round(earned), couldHave: Math.round(couldHave) };
}

// What you are planning with right now (kept while the app is open): a monthly total to try ("what if I spend $3,000")
// and which view is showing. Amounts you set for a kind of purchase are saved in settings.card_playbook_amounts.
const playbookState = { total: null, view: "purchase", balance: null, manual: null };
const KIND_SHORT_NAMES = { dining: "dining", groceries: "groceries", gas: "gas", transit: "tolls and transit", travel: "travel", aa: "American Airlines", streaming: "streaming", amazon: "Amazon and online", drugstores: "drugstores", entertainment: "entertainment", other: "everything else" };
const productRatesText = (product) => Object.entries(product.rates).map(([kind, rate]) => `${rate}x ${KIND_SHORT_NAMES[kind] || kind}`).join(", ");
const PLAYBOOK_OPEN_KEY = "finance_playbook_open";
const PLAYBOOK_VIEWS = [["purchase", "Purchase"], ["card", "Card"], ["manual", "Your own"], ["setup", "Set up"]];

function playbookDollars(amount) {
  return "$" + Math.round(amount).toLocaleString("en-US");
}

function playbookCardColor(settings, cardKey) {
  return REWARD_COLORS[Math.max(0, Object.keys(settings.credit_cards).indexOf(cardKey)) % REWARD_COLORS.length];
}

// Your usual amounts (budgets or usual spending), with the amounts you set yourself on top.
function playbookBaseAmounts(settings) {
  return { ...playbookAmounts(settings), ...(settings.card_playbook_amounts || {}) };
}

// The points-vs-credit balance (0 = most points, 100 = best for credit score), saved in settings.card_playbook_balance.
function playbookBalance(settings) {
  return settings.card_playbook_balance ?? 50;
}

// What the optimizer needs: each card's limit, goal, what is already charged to it each month (subscriptions and
// bills on the card), and cents back per $1 for every kind; picks and perks stay fixed.
function playbookOptimizerInputs(settings, plan) {
  const monthlyOnCard = {};
  for (const tab of ["subscriptions", "expenses"]) for (const item of monthlyItemsForTab(settings, tab)) monthlyOnCard[item.paidFrom] = (monthlyOnCard[item.paidFrom] || 0) + item.monthlyAmount;
  const cardKeys = [...new Set(plan.rows.flatMap((row) => row.ranked.map((option) => option.cardKey)))];
  const cards = cardKeys.map((cardKey) => ({
    cardKey, limit: settings.credit_cards[cardKey].credit_limit || 0, goal: cardTargetFor(settings, cardKey).percent / 100, baseline: Math.round(monthlyOnCard[cardKey] || 0),
    centsByKind: Object.fromEntries(plan.rows.map((row) => [row.kind, (row.ranked.find((option) => option.cardKey === cardKey) || {}).centsPerDollar || 0])),
  }));
  const fixed = Object.fromEntries(plan.rows.filter((row) => row.reason === "pinned" || row.reason === "perk").map((row) => [row.kind, row.chosen.cardKey]));
  return { kinds: plan.rows.filter((row) => row.amount > 0).map((row) => ({ kind: row.kind, amount: row.amount })), cards, fixed };
}

function optimizedPlaybook(settings, amounts, balance = playbookBalance(settings)) {
  const plan = cardPlaybook(settings, amounts);
  return { plan, optimized: optimizeCardSpend({ ...playbookOptimizerInputs(settings, plan), weight: balance / 100 }) };
}

// "Your own" view: dollars per card you typed (or saved in settings.card_playbook_manual); starts from the balanced plan.
function playbookManualPlan(settings) {
  const base = playbookBaseAmounts(settings);
  const baseTotal = Object.values(base).reduce((sum, amount) => sum + (amount || 0), 0);
  const balance = playbookBalance(settings);
  const suggested = optimizedPlaybook(settings, playbookState.total === null ? base : scaleAmounts(base, playbookState.total), balance).optimized;
  const saved = playbookState.manual || settings.card_playbook_manual;
  const budgets = Object.fromEntries(suggested.cards.map((card) => [card.cardKey, saved ? Math.max(0, saved[card.cardKey] || 0) : Math.round(card.spend)]));
  const total = Object.values(budgets).reduce((sum, dollars) => sum + dollars, 0);
  const plan = cardPlaybook(settings, scaleAmounts(base, total));
  const inputs = playbookOptimizerInputs(settings, plan);
  const optimized = fillCardsByHand({ kinds: inputs.kinds, cards: inputs.cards, budgets });
  optimized.pointsOnlyBack = optimizeCardSpend({ ...inputs, weight: 0 }).monthlyBack;
  return { plan, optimized, budgets, suggested, baseTotal, total, balance, isManual: true };
}

function playbookPlanNow(settings) {
  if (playbookState.view === "manual") return playbookManualPlan(settings);
  const base = playbookBaseAmounts(settings);
  const amounts = playbookState.total === null ? base : scaleAmounts(base, playbookState.total);
  const baseTotal = Object.values(base).reduce((sum, amount) => sum + (amount || 0), 0);
  const balance = playbookState.balance ?? playbookBalance(settings);
  return { ...optimizedPlaybook(settings, amounts, balance), baseTotal, total: playbookState.total ?? baseTotal, balance };
}

// For budgets: the card that carries most of each kind of purchase in the balanced plan.
function playbookMainCardByKind(settings) {
  const { plan, optimized } = optimizedPlaybook(settings, playbookBaseAmounts(settings));
  const result = {};
  for (const row of plan.rows) {
    const shares = optimized.allocation[row.kind];
    const topKey = shares ? Object.keys(shares).sort((first, second) => shares[second] - shares[first])[0] : null;
    const option = row.ranked.find((entry) => entry.cardKey === (shares && shares[topKey] > 0 ? topKey : row.chosen.cardKey));
    if (option) result[row.kind] = option;
  }
  return result;
}

function balanceReadout(balance) {
  if (balance === 0) return "All points";
  if (balance === 100) return "All credit score";
  if (balance === 50) return "Balanced 50 / 50";
  return `${100 - balance}% points \u00b7 ${balance}% credit`;
}

function cardPlaybookTileHtml(settings) {
  if (!Object.keys(settings.credit_cards || {}).length) return "";
  const { optimized, total, balance } = playbookPlanNow(settings);
  const isOpen = localStorage.getItem(PLAYBOOK_OPEN_KEY) === "yes";
  return `<details class="tile playbook-tile"${isOpen ? " open" : ""}><summary>
      <div class="playbook-head"><span class="playbook-badge">&#127919;</span><div><div class="small">Card playbook</div><b class="playbook-title">Which card for what</b></div><div class="playbook-total"><b data-playbook-headline>${playbookDollars(optimized.monthlyBack)}</b><em>back a month</em></div></div></summary>
    <div class="playbook-views">${PLAYBOOK_VIEWS.map(([view, label]) => `<button class="${playbookState.view === view ? "is-on" : ""}" data-playbook-view="${view}">${label}</button>`).join("")}</div>
    <details class="playbook-tune"${playbookState.tuneOpen ? " open" : ""}><summary><span class="playbook-tune-icon">&#127898;&#65039;</span><span class="playbook-tune-text"><b>${playbookDollars(total)} a month</b><em>${playbookState.view === "manual" ? "your own split" : balanceReadout(balance)}</em></span><span class="playbook-tune-edit">Adjust</span></summary>
    <div class="playbook-controls">
      <label class="playbook-spend"><span>Monthly card spending</span><span class="playbook-spend-box"><i>$</i><input data-playbook-total type="number" inputmode="decimal" value="${Math.round(total)}"${playbookState.view === "manual" ? " readonly" : ""}></span></label>
      ${playbookState.view === "manual" ? `<div class="small playbook-note">In Your own, the total is what you put on your cards below.</div>` : `<div class="playbook-chips"><button class="${playbookState.total === null ? "is-on" : ""}" data-playbook-amount="usual">Budgets</button>${[1500, 2500, 4000, 6000].map((amount) => `<button class="${playbookState.total === amount ? "is-on" : ""}" data-playbook-amount="${amount}">${playbookDollars(amount)}</button>`).join("")}</div>
      <div class="playbook-balance">
        <div class="playbook-balance-labels"><span>&#11088; Most points</span><span>Balanced</span><span>Best for credit &#128737;&#65039;</span></div>
        <input type="range" min="0" max="100" step="5" value="${balance}" data-playbook-balance style="--fill:${balance}%">
        <div class="playbook-balance-read" data-playbook-balance-read>${balanceReadout(balance)}</div>
      </div>`}
    </div></details>
    <div class="playbook-body">${playbookBodyHtml(settings)}</div></details>`;
}

// The part under the controls, redrawn live while you type a total.
function playbookBodyHtml(settings) {
  if (playbookState.view === "setup") return playbookSetupHtml(settings, playbookPlanNow(settings).plan);
  if (playbookState.view === "manual") return `${playbookManualInputsHtml(settings)}<div class="playbook-manual-results">${playbookResultsHtml(settings)}</div>`;
  return playbookResultsHtml(settings);
}

// Your own: a dollar box for each card, kept outside the part that redraws so typing keeps its place.
function playbookManualInputsHtml(settings) {
  const { budgets, suggested } = playbookManualPlan(settings);
  const rows = suggested.cards.map((card) => `<label class="playbook-manual-row" style="--card-color:${playbookCardColor(settings, card.cardKey)}">
      <span class="playbook-split-dot"></span><span class="playbook-split-name">${escapeHtml(settings.credit_cards[card.cardKey].display_name)}<small>limit ${playbookDollars(settings.credit_cards[card.cardKey].credit_limit || 0)} &middot; planner says ${playbookDollars(card.spend)}</small></span>
      <span class="playbook-spend-box"><i>$</i><input data-playbook-manual="${card.cardKey}" type="number" inputmode="decimal" value="${budgets[card.cardKey]}"></span></label>`).join("");
  return `<div class="playbook-manual"><div class="playbook-split-head">Put on each card a month</div>${rows}
    <div class="playbook-resets"><button data-playbook-reset="manual">Start from the planner's split</button></div></div>`;
}

function playbookResultsHtml(settings) {
  const { plan, optimized, total, isManual } = playbookPlanNow(settings);
  const single = bestSingleCard(plan);
  const gain = optimized.monthlyBack - single.monthlyBack;
  const history = lastMonthRewards(settings, cardPlaybook(settings, playbookBaseAmounts(settings)));
  const givenUp = optimized.pointsOnlyBack - optimized.monthlyBack;
  const useTone = (percent) => percent === null ? "" : percent <= 10 ? "positive" : percent <= 30 ? "warning-text" : "negative";
  const summary = `<div class="playbook-summary">
      <div><span>Back a month</span><b class="positive">${playbookDollars(optimized.monthlyBack)}</b><em>${playbookDollars(optimized.monthlyBack * 12)} a year</em></div>
      <div><span>Highest card</span><b class="${useTone(optimized.highestUtilization)}">${optimized.highestUtilization}%</b><em>of its limit</em></div>
      <div><span>All cards</span><b class="${useTone(optimized.overallUtilization)}">${optimized.overallUtilization ?? "\u2013"}%</b><em>${total > 0 ? `${(Math.round((optimized.monthlyBack / total) * 1000) / 10).toFixed(1)}% back` : ""}</em></div></div>
    ${playbookFactsHtml(`${givenUp >= 1 ? `<span>&#128737;&#65039; ${isManual ? "Your split earns" : "Leaning toward credit costs"} about ${playbookDollars(givenUp)} a month ${isManual ? "less than the most-points split" : "in points"}</span>` : `<span>&#11088; Every dollar goes where it earns the most</span>`}${optimized.cardsOverGoal ? `<span class="negative">&#9888;&#65039; ${optimized.cardsOverGoal} card${optimized.cardsOverGoal === 1 ? "" : "s"} over its utilization goal: ${isManual ? "move some dollars to a card with room" : "slide toward credit to spread it out"}</span>` : `<span>&#10003; Every card stays at or under its utilization goal</span>`}${single.cardKey && gain >= 1 ? `<span>&#10133; ${playbookDollars(gain)} a month more than putting everything on ${escapeHtml(settings.credit_cards[single.cardKey].display_name)}</span>` : ""}${history.earned + history.couldHave > 0 ? `<span>&#128197; ${monthLabel(history.month).split(" ")[0]}: you earned about ${playbookDollars(history.earned)}; the playbook would have earned about ${playbookDollars(history.couldHave)}</span>` : ""}`, optimized.cardsOverGoal > 0)}`;
  if (playbookState.view === "card") return summary + playbookByCardHtml(settings, plan, optimized);
  if (isManual) return summary + playbookByPurchaseHtml(settings, plan, optimized) + playbookByCardHtml(settings, plan, optimized) + playbookSplitGraphicHtml(settings, optimized);
  return summary + playbookByPurchaseHtml(settings, plan, optimized) + playbookSplitGraphicHtml(settings, optimized);
}

// The notes under the numbers: the most useful one shows (a card over its goal first), the rest fold under "Why this split".
function playbookFactsHtml(factsHtml, warnFirst) {
  const facts = factsHtml.split("</span>").filter((fact) => fact.trim()).map((fact) => fact + "</span>");
  if (warnFirst) facts.unshift(...facts.splice(facts.findIndex((fact) => fact.includes("negative")), 1));
  const [first, ...rest] = facts;
  return `<div class="playbook-facts">${first || ""}${rest.length ? `<details class="playbook-more"><summary>Why this split &middot; ${rest.length} more</summary>${rest.join("")}</details>` : ""}</div>`;
}

// Bottom graphic: one stacked bar of the monthly spending split by card, then a row per card.
function playbookSplitGraphicHtml(settings, optimized) {
  const cardsWithSpend = optimized.cards.filter((card) => card.spend > 0).sort((first, second) => second.spend - first.spend);
  const totalSpend = cardsWithSpend.reduce((sum, card) => sum + card.spend, 0);
  if (totalSpend <= 0) return "";
  const shareOf = (card) => (card.spend / totalSpend) * 100;
  const segments = cardsWithSpend.map((card, position) => `<i style="width:${shareOf(card)}%;background:${playbookCardColor(settings, card.cardKey)};animation-delay:${position * 0.08}s"></i>`).join("");
  const rows = cardsWithSpend.map((card) => `<div class="playbook-split-row" style="--card-color:${playbookCardColor(settings, card.cardKey)}">
      <span class="playbook-split-dot"></span>
      <span class="playbook-split-name">${escapeHtml(settings.credit_cards[card.cardKey].display_name)}<small>${Math.round(shareOf(card))}% &middot; earns +${playbookDollars(card.back)}</small></span>
      <b>${playbookDollars(card.spend)}</b></div>`).join("");
  return `<div class="playbook-split">
    <div class="playbook-split-head"><span>Where your ${playbookDollars(totalSpend)} goes each month</span></div>
    <div class="playbook-split-bar">${segments}</div>
    ${rows}</div>`;
}

function playbookByPurchaseHtml(settings, plan, optimized) {
  const ownAmounts = settings.card_playbook_amounts || {};
  const reasonTag = (row) => row.reason === "pinned" ? `<span class="playbook-tag">your pick</span>` : row.reason === "perk" ? `<span class="playbook-tag is-perk">perk</span>` : "";
  const rowHtml = (row) => {
    const shares = optimized.allocation[row.kind] || {};
    const split = row.ranked.filter((option) => (shares[option.cardKey] || 0) > 0).sort((first, second) => shares[second.cardKey] - shares[first.cardKey]);
    const back = split.reduce((sum, option) => sum + (shares[option.cardKey] * option.centsPerDollar) / 100, 0);
    const mainColor = playbookCardColor(settings, (split[0] || row.chosen).cardKey);
    const chips = split.length
      ? split.map((option) => `<span class="playbook-card-chip" style="--card-color:${playbookCardColor(settings, option.cardKey)}"><i></i>${escapeHtml(option.name)} &middot; ${option.rate}x${split.length > 1 ? ` &middot; ${playbookDollars(shares[option.cardKey])}` : ""}</span>`).join("")
      : `<span class="playbook-card-chip" style="--card-color:${mainColor}"><i></i>${escapeHtml(row.chosen.name)} &middot; ${row.chosen.rate}x</span>`;
    return `<div class="playbook-row" data-playbook-kind="${row.kind}" style="--card-color:${mainColor}">
      <div class="playbook-row-top"><span class="playbook-icon">${row.icon}</span><b class="playbook-row-name">${row.name}</b><span class="playbook-row-amount${row.kind in ownAmounts ? " is-own" : ""}">${row.amount > 0 ? `${playbookDollars(row.amount)}<small>/mo</small>` : "&ndash;"}</span></div>
      <div class="playbook-row-pay">${chips}${reasonTag(row)}<span class="playbook-row-back">${row.amount > 0 ? `+${playbookDollars(back)}` : `${Math.round(row.chosen.centsPerDollar * 100) / 100}&cent;/$1`}</span></div>
      ${split.length > 1 ? `<div class="playbook-perk is-cost">${playbookState.view === "manual" ? "Split to fit the dollars you put on each card" : "Split across cards to keep utilization down"}</div>` : ""}
      ${row.chosen.perk ? `<div class="playbook-perk">${escapeHtml(row.chosen.perk)}${row.amount > 0 ? "" : ". Hold to add how much you spend here."}</div>` : ""}</div>`;
  };
  // Purchases with money planned show first; the rest (no spending yet) fold away so the list stays short.
  const sorted = [...plan.rows].sort((first, second) => second.amount - first.amount);
  const withSpend = sorted.filter((row) => row.amount > 0);
  const withoutSpend = sorted.filter((row) => !(row.amount > 0));
  const rows = withSpend.map(rowHtml).join("") + (withoutSpend.length ? `<details class="playbook-more playbook-other"><summary>Other purchases &middot; ${withoutSpend.length} (best card for each)</summary>${withoutSpend.map(rowHtml).join("")}</details>` : "");
  return `<div class="playbook-rows">${rows}</div><div class="small playbook-note">Tap a row to choose its card. Hold a row to set how much you spend on it.</div>`;
}

function playbookByCardHtml(settings, plan, optimized) {
  const feeOf = (cardKey) => ((settings.annual_card_fees || []).find((fee) => fee.card === cardKey) || {}).amount || 0;
  const biggest = Math.max(1, ...optimized.cards.map((card) => card.spend));
  const cards = [...optimized.cards].sort((first, second) => second.spend - first.spend);
  return `<div class="playbook-cardlist">${cards.map((card) => {
    const color = playbookCardColor(settings, card.cardKey);
    const fee = feeOf(card.cardKey);
    const yearlyBack = card.back * 12;
    const feeLine = fee > 0 ? `<span class="${yearlyBack >= fee ? "positive" : "negative"}">${yearlyBack >= fee ? "&#10003; covers" : `${playbookDollars(fee - yearlyBack)} short of`} its ${playbookDollars(fee)} fee from points alone</span>` : `<span>no annual fee</span>`;
    const kindsHere = plan.rows.filter((row) => ((optimized.allocation[row.kind] || {})[card.cardKey] || 0) > 0);
    const utilization = card.utilization ?? 0;
    const tone = utilization <= card.goalPercent + 0.05 ? "is-good" : utilization <= 30 ? "is-near" : "is-bad";
    const scaleTop = Math.max(30, utilization, card.goalPercent) * 1.1;
    return `<div class="playbook-cardbox" style="--card-color:${color}">
      <div class="playbook-cardbox-head"><b>${escapeHtml(settings.credit_cards[card.cardKey].display_name)}</b><span class="playbook-cardbox-back">+${playbookDollars(card.back)}<small>/mo</small></span></div>
      <div class="playbook-cardbox-spend">Put <b>${playbookDollars(card.spend)}</b> a month on it</div>
      <div class="timing-track playbook-cardbox-bar"><i style="width:${(card.spend / biggest) * 100}%"></i></div>
      <div class="playbook-use"><span>Statement about <b class="${tone}">${utilization}%</b> of its limit</span><span>goal ${card.goalPercent}%</span></div>
      <div class="playbook-use-track"><i class="${tone}" style="width:${Math.min(100, (utilization / scaleTop) * 100)}%"></i><b style="left:${(card.goalPercent / scaleTop) * 100}%"></b><em style="left:${(30 / scaleTop) * 100}%"></em></div>
      <div class="playbook-cardbox-kinds">${kindsHere.length ? kindsHere.map((row) => `<span>${row.icon} ${row.name} &middot; ${playbookDollars(optimized.allocation[row.kind][card.cardKey])}</span>`).join("") : `<span>No spending planned here</span>`}</div>
      <div class="small playbook-cardbox-fee">${playbookDollars(yearlyBack)} a year &middot; ${feeLine}</div></div>`;
  }).join("")}</div><div class="small playbook-note">Statement % counts subscriptions already on each card plus the spending planned here, assuming you pay each card in full every month. White mark = your goal, dashed mark = 30%.</div>`;
}

function playbookSetupHtml(settings, plan) {
  const holdsPremiumChaseCard = Object.keys(settings.credit_cards).some((cardKey) => { const product = productForCard(settings, cardKey); return product && product.program === "chase_ur" && product.premium; });
  const yourCards = Object.keys(settings.credit_cards).map((cardKey) => {
    const product = productForCard(settings, cardKey);
    const program = product ? POINT_PROGRAMS[product.program] : null;
    return `<div class="playbook-card" style="--card-color:${playbookCardColor(settings, cardKey)}"><button class="playbook-card-match" data-playbook-card="${cardKey}"><b><i class="playbook-dot"></i>${escapeHtml(settings.credit_cards[cardKey].display_name)}</b><em>${product ? `${escapeHtml(product.name)}: ${productRatesText(product)}${product.note ? `. ${escapeHtml(product.note)}` : ""}` : "Not matched: tap to pick the card"}</em></button>
      ${product ? `<button class="playbook-point" data-playbook-program="${product.program}">${escapeHtml(program.name)} &middot; ${pointCents(settings, product.program, holdsPremiumChaseCard)}&cent; a point</button>` : ""}</div>`;
  }).join("");
  const pinCount = Object.keys(settings.card_playbook_pins || {}).length;
  const amountCount = Object.keys(settings.card_playbook_amounts || {}).length;
  return `<div class="playbook-section">Your cards (tap to change the match)</div><div class="playbook-cards">${yourCards}</div>
    ${pinCount || amountCount ? `<div class="playbook-resets">${pinCount ? `<button data-playbook-reset="pins">Clear ${pinCount} card pick${pinCount === 1 ? "" : "s"}</button>` : ""}${amountCount ? `<button data-playbook-reset="amounts">Clear ${amountCount} amount${amountCount === 1 ? "" : "s"} you set</button>` : ""}</div>` : ""}
    <div class="small playbook-note">How it picks: a card you chose wins; then a card with a perk for that purchase (an airline card for its airline); then the most back per $1; close calls are shared so every card has a job. Points count at the values shown. Earning rates checked November 2026 and change over time. Not financial advice.</div>`;
}

document.addEventListener("toggle", (event) => {
  if (event.target.classList && event.target.classList.contains("playbook-tile")) localStorage.setItem(PLAYBOOK_OPEN_KEY, event.target.open ? "yes" : "no");
  if (event.target.classList && event.target.classList.contains("playbook-tune")) playbookState.tuneOpen = event.target.open;
}, true);

function refreshCardsPage(settings) {
  showCreditPage(settings);
  showSpendingKeepingOpen(settings);
}

// Sliding the balance redraws the numbers live; letting go saves it.
document.addEventListener("input", (event) => {
  const slider = event.target.closest("[data-playbook-balance]");
  if (!slider) return;
  playbookState.balance = Number(slider.value);
  slider.style.setProperty("--fill", `${slider.value}%`);
  const settings = loadSettings();
  const tile = slider.closest(".playbook-tile");
  tile.querySelector("[data-playbook-balance-read]").textContent = balanceReadout(playbookState.balance);
  tile.querySelector(".playbook-body").innerHTML = playbookBodyHtml(settings);
  tile.querySelector("[data-playbook-headline]").textContent = playbookDollars(playbookPlanNow(settings).optimized.monthlyBack);
});
document.addEventListener("change", (event) => {
  const slider = event.target.closest("[data-playbook-balance]");
  if (!slider) return;
  const settings = loadSettings();
  settings.card_playbook_balance = Number(slider.value);
  saveSettings(settings);
  playbookState.balance = null;
  showSpendingKeepingOpen(settings);
  showToast(`Card playbook: ${balanceReadout(settings.card_playbook_balance)}.`);
});

// Your own: typing a card's dollars redraws the results live; leaving the box saves them.
document.addEventListener("input", (event) => {
  const cardBox = event.target.closest("[data-playbook-manual]");
  if (!cardBox) return;
  const settings = loadSettings();
  const tile = cardBox.closest(".playbook-tile");
  playbookState.manual = Object.fromEntries([...tile.querySelectorAll("[data-playbook-manual]")].map((box) => [box.dataset.playbookManual, Math.max(0, parseFloat(box.value) || 0)]));
  const now = playbookManualPlan(settings);
  tile.querySelector(".playbook-manual-results").innerHTML = playbookResultsHtml(settings);
  tile.querySelector("[data-playbook-headline]").textContent = playbookDollars(now.optimized.monthlyBack);
  tile.querySelector("[data-playbook-total]").value = Math.round(now.total);
});
document.addEventListener("change", (event) => {
  const cardBox = event.target.closest("[data-playbook-manual]");
  if (!cardBox || !playbookState.manual) return;
  const settings = loadSettings();
  settings.card_playbook_manual = { ...playbookState.manual };
  saveSettings(settings);
  showToast(`${settings.credit_cards[cardBox.dataset.playbookManual].display_name}: ${playbookDollars(playbookState.manual[cardBox.dataset.playbookManual])} a month saved.`);
});

// Typing a monthly total redraws the numbers live (the box keeps its place).
document.addEventListener("input", (event) => {
  const totalBox = event.target.closest("[data-playbook-total]");
  if (!totalBox || totalBox.readOnly) return;
  const typed = parseFloat(totalBox.value);
  playbookState.total = typed >= 0 ? typed : null;
  const settings = loadSettings();
  const tile = totalBox.closest(".playbook-tile");
  tile.querySelector(".playbook-body").innerHTML = playbookBodyHtml(settings);
  tile.querySelector("[data-playbook-headline]").textContent = playbookDollars(playbookPlanNow(settings).optimized.monthlyBack);
  tile.querySelectorAll("[data-playbook-amount]").forEach((chip) => chip.classList.toggle("is-on", String(playbookState.total) === chip.dataset.playbookAmount));
});

// Hold a row to set your own monthly amount for that kind of purchase.
function editPlaybookAmount(kind) {
  const settings = loadSettings();
  const rewardKind = REWARD_KINDS.find((entry) => entry.kind === kind);
  const own = (settings.card_playbook_amounts || {})[kind];
  openSetupItemSheet({
    title: rewardKind.name, icon: rewardKind.icon, accent: "var(--c-8b9cf7)", saveLabel: "Set",
    fields: [{ id: "amount", label: `Spent a month ($, empty goes back to your budget or usual: ${playbookDollars(playbookAmounts(settings)[kind] || 0)})`, isMoney: true, value: own ?? "" }],
    save: (values) => {
      settings.card_playbook_amounts = { ...(settings.card_playbook_amounts || {}) };
      if (values.amount >= 0) settings.card_playbook_amounts[kind] = Math.round(values.amount); else delete settings.card_playbook_amounts[kind];
      saveSettings(settings);
    },
  }, () => { playbookState.total = null; refreshCardsPage(loadSettings()); showToast(`${rewardKind.name} amount saved.`); });
}

let playbookHoldTimer = null;
document.addEventListener("touchstart", (event) => {
  const row = event.target.closest(".playbook-row[data-playbook-kind]");
  clearTimeout(playbookHoldTimer);
  if (!row) return;
  const start = event.touches[0];
  const cancel = () => { clearTimeout(playbookHoldTimer); document.removeEventListener("touchmove", onMove); document.removeEventListener("touchend", cancel); };
  const onMove = (moveEvent) => { if (Math.abs(moveEvent.touches[0].clientX - start.clientX) + Math.abs(moveEvent.touches[0].clientY - start.clientY) > 10) cancel(); };
  playbookHoldTimer = setTimeout(() => { cancel(); longPressFired = true; editPlaybookAmount(row.dataset.playbookKind); }, LONG_PRESS_MS);
  document.addEventListener("touchmove", onMove, { passive: true });
  document.addEventListener("touchend", cancel, { passive: true });
}, { passive: true });

document.addEventListener("click", async (event) => {
  const amountChip = event.target.closest("[data-playbook-amount]");
  const viewButton = event.target.closest("[data-playbook-view]");
  const resetButton = event.target.closest("[data-playbook-reset]");
  const kindRow = event.target.closest(".playbook-row[data-playbook-kind]");
  const cardButton = event.target.closest("[data-playbook-card]");
  const programButton = event.target.closest("[data-playbook-program]");
  if (!amountChip && !viewButton && !resetButton && !kindRow && !cardButton && !programButton) return;
  event.preventDefault();
  if (longPressFired) { longPressFired = false; return; } // the tap that ended a hold
  const settings = loadSettings();
  if (amountChip || viewButton) {
    if (amountChip) playbookState.total = amountChip.dataset.playbookAmount === "usual" ? null : Number(amountChip.dataset.playbookAmount);
    if (viewButton) playbookState.view = viewButton.dataset.playbookView;
    showCreditPage(settings);
    if (amountChip) showToast(playbookState.total === null ? "Using your budgets." : `Planning ${playbookDollars(playbookState.total)} a month.`);
    return;
  }
  if (resetButton) {
    const resetWhat = resetButton.dataset.playbookReset;
    if (resetWhat === "pins") delete settings.card_playbook_pins; else if (resetWhat === "manual") delete settings.card_playbook_manual; else delete settings.card_playbook_amounts;
    if (resetWhat === "manual") playbookState.manual = null;
    saveSettings(settings);
    refreshCardsPage(settings);
    showToast(resetWhat === "pins" ? "Card picks cleared: back to automatic." : resetWhat === "manual" ? "Back to the planner's split." : "Amounts cleared: back to your budgets.");
    return;
  }
  if (kindRow) {
    // Pick the card for this kind of purchase, or go back to automatic.
    const row = playbookPlanNow(settings).plan.rows.find((entry) => entry.kind === kindRow.dataset.playbookKind);
    const pins = settings.card_playbook_pins || {};
    const choices = [{ title: "Automatic", detail: "the most back, perks first, close calls shared", value: "auto", color: "var(--c-8b9cf7)", current: !pins[row.kind], wide: true },
      ...row.ranked.map((option) => ({ title: option.name, detail: `${option.rate}x · ${Math.round(option.centsPerDollar * 100) / 100}¢ per $1${row.amount > 0 ? ` · $${Math.round(option.monthly)} a month` : ""}${option.perk ? ` · ${option.perk}` : ""}`, value: option.cardKey, color: playbookCardColor(settings, option.cardKey), current: pins[row.kind] === option.cardKey, wide: true }))];
    const picked = await askChoice(`${row.name}: which card?`, choices, "category-picker");
    if (!picked) return;
    settings.card_playbook_pins = { ...pins };
    if (picked === "auto") delete settings.card_playbook_pins[row.kind]; else settings.card_playbook_pins[row.kind] = picked;
    saveSettings(settings);
    refreshCardsPage(settings);
    showToast(picked === "auto" ? `${row.name}: back to automatic.` : `${row.name}: always ${settings.credit_cards[picked].display_name}.`);
    return;
  }
  if (cardButton) {
    const cardKey = cardButton.dataset.playbookCard;
    const current = productForCard(settings, cardKey);
    const choices = [...CARD_CATALOG.map((product) => ({ title: product.name, detail: productRatesText(product), value: product.id, color: "var(--c-5aa2ff)", current: current && current.id === product.id, wide: true })),
      { title: "Not in the list", detail: "leave this card out of the playbook", value: "none", color: "var(--c-9ca3af)", wide: true }];
    const picked = await askChoice(`Which card is ${settings.credit_cards[cardKey].display_name}?`, choices, "category-picker");
    if (!picked) return;
    settings.card_products = { ...(settings.card_products || {}), [cardKey]: picked };
    saveSettings(settings);
    refreshCardsPage(settings);
    showToast("Card matched.");
    return;
  }
  const programId = programButton.dataset.playbookProgram;
  openSetupItemSheet({
    title: `${POINT_PROGRAMS[programId].name}`, icon: "&#11088;", accent: "var(--c-e6b85c)", saveLabel: "Save",
    fields: [{ id: "cents", label: "What one point is worth, in cents (empty uses the default)", isMoney: true, placeholder: String(POINT_PROGRAMS[programId].cents), value: (settings.card_point_values || {})[programId] ?? "" }],
    save: (values) => {
      settings.card_point_values = { ...(settings.card_point_values || {}) };
      if (values.cents > 0) settings.card_point_values[programId] = values.cents; else delete settings.card_point_values[programId];
      saveSettings(settings);
    },
  }, () => { refreshCardsPage(settings); showToast("Point value saved."); });
});
