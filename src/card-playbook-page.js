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
const playbookState = { total: null, view: "purchase" };
const KIND_SHORT_NAMES = { dining: "dining", groceries: "groceries", gas: "gas", transit: "tolls and transit", travel: "travel", aa: "American Airlines", streaming: "streaming", amazon: "Amazon and online", drugstores: "drugstores", entertainment: "entertainment", other: "everything else" };
const productRatesText = (product) => Object.entries(product.rates).map(([kind, rate]) => `${rate}x ${KIND_SHORT_NAMES[kind] || kind}`).join(", ");
const PLAYBOOK_OPEN_KEY = "finance_playbook_open";
const PLAYBOOK_VIEWS = [["purchase", "By purchase"], ["card", "By card"], ["setup", "Set up"]];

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

function playbookPlanNow(settings) {
  const base = playbookBaseAmounts(settings);
  const amounts = playbookState.total === null ? base : scaleAmounts(base, playbookState.total);
  const baseTotal = Object.values(base).reduce((sum, amount) => sum + (amount || 0), 0);
  return { plan: cardPlaybook(settings, amounts), baseTotal, total: playbookState.total ?? baseTotal };
}

function cardPlaybookTileHtml(settings) {
  if (!Object.keys(settings.credit_cards || {}).length) return "";
  const { plan, total } = playbookPlanNow(settings);
  const isOpen = localStorage.getItem(PLAYBOOK_OPEN_KEY) === "yes";
  return `<details class="tile playbook-tile"${isOpen ? " open" : ""}><summary>
      <div class="playbook-head"><span class="playbook-badge">&#127919;</span><div><div class="small">Card playbook</div><b class="playbook-title">Which card for what</b></div><div class="playbook-total"><b data-playbook-headline>${playbookDollars(plan.monthlyTotal)}</b><em>back a month</em></div></div></summary>
    <div class="playbook-controls">
      <label class="playbook-spend"><span>Monthly card spending</span><span class="playbook-spend-box"><i>$</i><input data-playbook-total type="number" inputmode="decimal" value="${Math.round(total)}"></span></label>
      <div class="playbook-chips"><button class="${playbookState.total === null ? "is-on" : ""}" data-playbook-amount="usual">Budgets</button>${[1500, 2500, 4000, 6000].map((amount) => `<button class="${playbookState.total === amount ? "is-on" : ""}" data-playbook-amount="${amount}">${playbookDollars(amount)}</button>`).join("")}</div>
      <div class="playbook-views">${PLAYBOOK_VIEWS.map(([view, label]) => `<button class="${playbookState.view === view ? "is-on" : ""}" data-playbook-view="${view}">${label}</button>`).join("")}</div>
    </div>
    <div class="playbook-body">${playbookBodyHtml(settings)}</div></details>`;
}

// The part under the controls, redrawn live while you type a total.
function playbookBodyHtml(settings) {
  const { plan, total } = playbookPlanNow(settings);
  const single = bestSingleCard(plan);
  const gain = plan.monthlyTotal - single.monthlyBack;
  const history = lastMonthRewards(settings, cardPlaybook(settings, playbookBaseAmounts(settings)));
  const summary = `<div class="playbook-summary">
      <div><span>Back a month</span><b class="positive">${playbookDollars(plan.monthlyTotal)}</b></div>
      <div><span>Back a year</span><b>${playbookDollars(plan.monthlyTotal * 12)}</b></div>
      <div><span>Effective rate</span><b>${total > 0 ? (Math.round((plan.monthlyTotal / total) * 1000) / 10).toFixed(1) : "0.0"}%</b></div></div>
    <div class="playbook-facts">${single.cardKey && gain >= 1 ? `<span>&#10133; ${playbookDollars(gain)} a month more than putting everything on ${escapeHtml(settings.credit_cards[single.cardKey].display_name)}</span>` : ""}${history.earned + history.couldHave > 0 ? `<span>&#128197; ${monthLabel(history.month).split(" ")[0]}: you earned about ${playbookDollars(history.earned)}; the playbook would have earned about ${playbookDollars(history.couldHave)}</span>` : ""}</div>`;
  if (playbookState.view === "card") return summary + playbookByCardHtml(settings, plan);
  if (playbookState.view === "setup") return playbookSetupHtml(settings, plan);
  return summary + playbookByPurchaseHtml(settings, plan);
}

function playbookByPurchaseHtml(settings, plan) {
  const ownAmounts = settings.card_playbook_amounts || {};
  const reasonTag = (row) => row.reason === "pinned" ? `<span class="playbook-tag">your pick</span>` : row.reason === "perk" ? `<span class="playbook-tag is-perk">perk</span>` : row.reason === "tie" ? `<span class="playbook-tag is-tie">shared</span>` : "";
  const rows = [...plan.rows].sort((first, second) => second.amount - first.amount).map((row) => {
    const color = playbookCardColor(settings, row.chosen.cardKey);
    return `<div class="playbook-row" data-playbook-kind="${row.kind}" style="--card-color:${color}">
      <div class="playbook-row-top"><span class="playbook-icon">${row.icon}</span><b class="playbook-row-name">${row.name}</b><span class="playbook-row-amount${row.kind in ownAmounts ? " is-own" : ""}">${row.amount > 0 ? `${playbookDollars(row.amount)}<small>/mo</small>` : "&ndash;"}</span></div>
      <div class="playbook-row-pay"><span class="playbook-card-chip"><i></i>${escapeHtml(row.chosen.name)} &middot; ${row.chosen.rate}x</span>${reasonTag(row)}<span class="playbook-row-back">${row.amount > 0 ? `+${playbookDollars(row.chosen.monthly)}` : `${Math.round(row.chosen.centsPerDollar * 100) / 100}&cent;/$1`}</span></div>
      ${row.chosen.perk ? `<div class="playbook-perk">${escapeHtml(row.chosen.perk)}${row.amount > 0 ? "" : ". Hold to add how much you spend here."}</div>` : ""}
      ${row.costVersusBest >= 1 ? `<div class="playbook-perk is-cost">${playbookDollars(row.costVersusBest)} a month less than the top card here</div>` : ""}</div>`;
  }).join("");
  return `<div class="playbook-rows">${rows}</div><div class="small playbook-note">Tap a row to choose its card. Hold a row to set how much you spend on it.</div>`;
}

function playbookByCardHtml(settings, plan) {
  const feeOf = (cardKey) => ((settings.annual_card_fees || []).find((fee) => fee.card === cardKey) || {}).amount || 0;
  const cards = playbookByCard(plan, settings);
  const biggest = Math.max(1, ...cards.map((card) => card.monthlySpend));
  return `<div class="playbook-cardlist">${cards.map((card) => {
    const color = playbookCardColor(settings, card.cardKey);
    const fee = feeOf(card.cardKey);
    const yearlyBack = card.monthlyBack * 12;
    const feeLine = fee > 0 ? `<span class="${yearlyBack >= fee ? "positive" : "negative"}">${yearlyBack >= fee ? "&#10003; covers" : `${playbookDollars(fee - yearlyBack)} short of`} its ${playbookDollars(fee)} fee from points alone</span>` : `<span>no annual fee</span>`;
    return `<div class="playbook-cardbox" style="--card-color:${color}">
      <div class="playbook-cardbox-head"><b>${escapeHtml(card.name)}</b><span class="playbook-cardbox-back">+${playbookDollars(card.monthlyBack)}<small>/mo</small></span></div>
      <div class="playbook-cardbox-spend">Put <b>${playbookDollars(card.monthlySpend)}</b> a month on it</div>
      <div class="timing-track playbook-cardbox-bar"><i style="width:${(card.monthlySpend / biggest) * 100}%"></i></div>
      <div class="playbook-cardbox-kinds">${card.rows.length ? card.rows.map((row) => `<span>${row.icon} ${row.name} &middot; ${row.chosen.rate}x</span>`).join("") : `<span>No job yet: tap By purchase and give it a row</span>`}</div>
      <div class="small playbook-cardbox-fee">${playbookDollars(yearlyBack)} a year &middot; ${feeLine}</div></div>`;
  }).join("")}</div>`;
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
}, true);

function refreshCardsPage(settings) {
  showCreditPage(settings);
  showSpendingKeepingOpen(settings);
}

// Typing a monthly total redraws the numbers live (the box keeps its place).
document.addEventListener("input", (event) => {
  const totalBox = event.target.closest("[data-playbook-total]");
  if (!totalBox) return;
  const typed = parseFloat(totalBox.value);
  playbookState.total = typed >= 0 ? typed : null;
  const settings = loadSettings();
  const tile = totalBox.closest(".playbook-tile");
  tile.querySelector(".playbook-body").innerHTML = playbookBodyHtml(settings);
  tile.querySelector("[data-playbook-headline]").textContent = playbookDollars(playbookPlanNow(settings).plan.monthlyTotal);
  tile.querySelectorAll("[data-playbook-amount]").forEach((chip) => chip.classList.toggle("is-on", String(playbookState.total) === chip.dataset.playbookAmount));
});

// Hold a row to set your own monthly amount for that kind of purchase.
function editPlaybookAmount(kind) {
  const settings = loadSettings();
  const rewardKind = REWARD_KINDS.find((entry) => entry.kind === kind);
  const own = (settings.card_playbook_amounts || {})[kind];
  openSetupItemSheet({
    title: rewardKind.name, icon: rewardKind.icon, accent: "#8b9cf7", saveLabel: "Set",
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
    if (resetButton.dataset.playbookReset === "pins") delete settings.card_playbook_pins; else delete settings.card_playbook_amounts;
    saveSettings(settings);
    refreshCardsPage(settings);
    showToast(resetButton.dataset.playbookReset === "pins" ? "Card picks cleared: back to automatic." : "Amounts cleared: back to your budgets.");
    return;
  }
  if (kindRow) {
    // Pick the card for this kind of purchase, or go back to automatic.
    const row = playbookPlanNow(settings).plan.rows.find((entry) => entry.kind === kindRow.dataset.playbookKind);
    const pins = settings.card_playbook_pins || {};
    const choices = [{ title: "Automatic", detail: "the most back, perks first, close calls shared", value: "auto", color: "#8b9cf7", current: !pins[row.kind], wide: true },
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
    const choices = [...CARD_CATALOG.map((product) => ({ title: product.name, detail: productRatesText(product), value: product.id, color: "#5aa2ff", current: current && current.id === product.id, wide: true })),
      { title: "Not in the list", detail: "leave this card out of the playbook", value: "none", color: "#9ca3af", wide: true }];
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
    title: `${POINT_PROGRAMS[programId].name}`, icon: "&#11088;", accent: "#e6b85c", saveLabel: "Save",
    fields: [{ id: "cents", label: "What one point is worth, in cents (empty uses the default)", isMoney: true, placeholder: String(POINT_PROGRAMS[programId].cents), value: (settings.card_point_values || {})[programId] ?? "" }],
    save: (values) => {
      settings.card_point_values = { ...(settings.card_point_values || {}) };
      if (values.cents > 0) settings.card_point_values[programId] = values.cents; else delete settings.card_point_values[programId];
      saveSettings(settings);
    },
  }, () => { refreshCardsPage(settings); showToast("Point value saved."); });
});
