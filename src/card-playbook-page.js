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

function cardPlaybookTileHtml(settings) {
  if (!Object.keys(settings.credit_cards || {}).length) return "";
  const plan = cardPlaybook(settings, playbookAmounts(settings));
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const centsText = (cents) => `${Math.round(cents * 100) / 100}&cent;`;
  const isOpen = localStorage.getItem(PLAYBOOK_OPEN_KEY) === "yes";
  const reasonTag = (row) => row.reason === "pinned" ? `<span class="playbook-tag">your pick</span>` : row.reason === "perk" ? `<span class="playbook-tag is-perk">perk</span>` : row.reason === "tie" ? `<span class="playbook-tag is-tie">shared</span>` : "";
  const rows = plan.rows.map((row) => `<button class="playbook-row" data-playbook-kind="${row.kind}">
      <span class="playbook-icon">${row.icon}</span>
      <span class="playbook-main"><b>${row.name}</b><em>${escapeHtml(row.chosen.name)} &middot; ${row.chosen.rate}x${reasonTag(row)}</em>${row.chosen.perk ? `<small>${escapeHtml(row.chosen.perk)}</small>` : ""}</span>
      <span class="playbook-value">${row.amount > 0 ? `<b>${dollars(row.chosen.monthly)}</b><em>on ${dollars(row.amount)}</em>` : `<b>${centsText(row.chosen.centsPerDollar)}</b><em>per $1</em>`}</span></button>`).join("");
  const history = lastMonthRewards(settings, plan);
  const historyLine = history.earned + history.couldHave > 0 ? `<div class="playbook-history"><span>${monthLabel(history.month).split(" ")[0]}: you earned about <b>${dollars(history.earned)}</b></span><span>the playbook: about <b>${dollars(history.couldHave)}</b></span></div>` : "";
  const holdsPremiumChaseCard = Object.keys(settings.credit_cards).some((cardKey) => { const product = productForCard(settings, cardKey); return product && product.program === "chase_ur" && product.premium; });
  const yourCards = Object.keys(settings.credit_cards).map((cardKey) => {
    const product = productForCard(settings, cardKey);
    const program = product ? POINT_PROGRAMS[product.program] : null;
    return `<div class="playbook-card"><button class="playbook-card-match" data-playbook-card="${cardKey}"><b>${escapeHtml(settings.credit_cards[cardKey].display_name)}</b><em>${product ? `${escapeHtml(product.name)}${product.note ? ` &middot; ${escapeHtml(product.note)}` : ""}` : "Not matched: tap to pick the card"}</em></button>
      ${product ? `<button class="playbook-point" data-playbook-program="${product.program}">${escapeHtml(program.name)} &middot; ${pointCents(settings, product.program, holdsPremiumChaseCard)}&cent;</button>` : ""}</div>`;
  }).join("");
  const idle = plan.cardsWithoutJob.length ? `<div class="small playbook-note">No job right now: ${plan.cardsWithoutJob.map(escapeHtml).join(", ")}. Tap a row to give it one.</div>` : "";
  return `<details class="tile playbook-tile"${isOpen ? " open" : ""}><summary>
      <div class="playbook-head"><span class="playbook-badge">&#127919;</span><div><div class="small">Card playbook</div><b class="playbook-title">Which card for what</b></div><div class="playbook-total"><b>${dollars(plan.monthlyTotal)}</b><em>back a month</em></div></div></summary>
    ${historyLine}<div class="playbook-rows">${rows}</div>${idle}
    <div class="playbook-section">Your cards</div><div class="playbook-cards">${yourCards}</div>
    <div class="small playbook-note">Amounts are this month's budgets (or what you usually spend). Points are counted at the values shown; tap one to change it. Earning rates checked November 2026; terms change. Not financial advice.</div></details>`;
}

const PLAYBOOK_OPEN_KEY = "finance_playbook_open";
document.addEventListener("toggle", (event) => {
  if (event.target.classList && event.target.classList.contains("playbook-tile")) localStorage.setItem(PLAYBOOK_OPEN_KEY, event.target.open ? "yes" : "no");
}, true);

function refreshCardsPage(settings) {
  showCreditPage(settings);
  showSpendingKeepingOpen(settings);
}

document.addEventListener("click", async (event) => {
  const kindRow = event.target.closest("[data-playbook-kind]");
  const cardButton = event.target.closest("[data-playbook-card]");
  const programButton = event.target.closest("[data-playbook-program]");
  if (!kindRow && !cardButton && !programButton) return;
  event.preventDefault();
  const settings = loadSettings();
  if (kindRow) {
    // Pick the card for this kind of purchase, or go back to automatic.
    const plan = cardPlaybook(settings, playbookAmounts(settings));
    const row = plan.rows.find((entry) => entry.kind === kindRow.dataset.playbookKind);
    const pins = settings.card_playbook_pins || {};
    const choices = [{ title: "Automatic", detail: "the most back, perks first, shared on ties", value: "auto", color: "#8b9cf7", current: !pins[row.kind], wide: true },
      ...row.ranked.map((option) => ({ title: option.name, detail: `${option.rate}x · ${Math.round(option.centsPerDollar * 100) / 100}¢ per $1${row.amount > 0 ? ` · $${Math.round(option.monthly)} a month` : ""}${option.perk ? ` · ${option.perk}` : ""}`, value: option.cardKey, color: "#5aa2ff", current: pins[row.kind] === option.cardKey, wide: true }))];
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
    const choices = [...CARD_CATALOG.map((product) => ({ title: product.name, detail: Object.entries(product.rates).map(([kind, rate]) => `${rate}x ${kind}`).join(", "), value: product.id, color: "#5aa2ff", current: current && current.id === product.id, wide: true })),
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
