// Tab bar, plus the Subscriptions, Rewards and HSA pages. Taps on dotted numbers edit them.

const PAGE_NAMES = ["home", "spending", "budget", "earnings", "bills", "cards", "car", "retire", "goals", "hsa", "todo", "setup", "settings"];

const DEFAULT_EXTRA_SETTINGS = {
  rewards: {},
  hidden_tabs: [],
  card_benefits: [],
  card_expirations: {},
  annual_card_fees: [],
  other_cards: [],
  car_loan: null,
  todo_items: [],
  savings_goals: [],
  net_worth_history: [],
  credit_scores: [],
  retirement: { balance: null },
  overtime: { gross_hourly_rate: null, regular_hours_per_week: 40, multiplier: 1.5, paid_days_after_period_ends: 7 },
  pto: { pto_hours: null, comp_time_hours: null, holiday_hours: null },
  credit_utilization: { target_percent: 9 },
  hsa: { provider: "", balance: null, weekly_contribution: null, monthly_bill_payment: null, medical_bill_remaining: null },
};

// Old saved data on the phone has none of this yet, so fill in the blanks.
function addMissingExtraSettings(settings) {
  for (const sectionName of Object.keys(DEFAULT_EXTRA_SETTINGS)) {
    if (!settings[sectionName]) settings[sectionName] = structuredClone(DEFAULT_EXTRA_SETTINGS[sectionName]);
  }
  // Until the person changes them (Set up, Home): warn below $500, and aim for 9% of each card's limit.
  if (settings.minimum_checking_floor == null) settings.minimum_checking_floor = 500;
  if (settings.credit_utilization.target_percent == null) settings.credit_utilization.target_percent = 9;
  for (const cardKey of Object.keys(settings.credit_cards)) {
    settings.rewards[cardKey] = settings.rewards[cardKey] || { program: "Points", points_balance: null };
  }
  return settings;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);
}

// A number you can tap to change. Empty means "not set yet".
function editableNumber(path, label, value, isMoney) {
  const shown = value == null ? "Tap to set" : isMoney ? formatMoney(value) : value.toLocaleString("en-US");
  return `<span class="editable" data-edit-path="${path}" data-edit-label="${escapeHtml(label)}">${shown}</span>`;
}

function showPage(pageName) {
  for (const name of PAGE_NAMES) {
    document.getElementById("page-" + name).hidden = name !== pageName;
    document.getElementById("tab-" + name).classList.toggle("active-tab", name === pageName);
  }
  document.getElementById("apply-top-button").hidden = true; // Set up saves each sheet right away; no Apply needed
  const tabLabel = document.getElementById("tab-" + pageName).dataset.title;
  document.getElementById("page-title").textContent = pageName === "home" ? "Finance OS" : tabLabel;
  setMenuOpen(false);
  window.scrollTo(0, 0);
  if (pageName === "settings" && typeof showSettingsSummary === "function") showSettingsSummary();
}

function setMenuOpen(shouldBeOpen) {
  if (shouldBeOpen) document.getElementById("side-menu").classList.remove("is-reordering"); // the opening animation plays again
  document.getElementById("side-menu").classList.toggle("open", shouldBeOpen);
  document.getElementById("menu-overlay").hidden = !shouldBeOpen;
}

document.getElementById("menu-button").addEventListener("click", () => setMenuOpen(true));

// Swipe right from the left edge to open the menu, swipe left to close it.
let swipeStart = null;
document.addEventListener("touchstart", (event) => { swipeStart = { x: event.touches[0].clientX, y: event.touches[0].clientY, onMenuTab: Boolean(event.target.closest("#menu-tabs > button")) }; }, { passive: true });
document.addEventListener("touchend", (event) => {
  if (!swipeStart) return;
  const sideways = event.changedTouches[0].clientX - swipeStart.x;
  const upDown = Math.abs(event.changedTouches[0].clientY - swipeStart.y);
  const menuIsOpen = document.getElementById("side-menu").classList.contains("open");
  if (!menuIsOpen && swipeStart.x < 30 && sideways > 60 && upDown < 50) setMenuOpen(true);
  else if (menuIsOpen && !swipeStart.onMenuTab && sideways < -60 && upDown < 50) setMenuOpen(false); // a swipe on a tab reveals Hide instead
  swipeStart = null;
}, { passive: true });
document.getElementById("menu-overlay").addEventListener("click", () => setMenuOpen(false));

function payerName(settings, paidFrom) {
  return paidFrom === "checking" ? "Checking" : settings.credit_cards[paidFrom].display_name;
}

// Checking is slate; each card keeps the color it has on the Cards tab.
function payerColor(settings, paidFrom) {
  if (paidFrom === "checking") return "#94a3b8";
  const cardPosition = Math.max(0, Object.keys(settings.credit_cards).indexOf(paidFrom));
  return REWARD_COLORS[cardPosition % REWARD_COLORS.length];
}

// ---- Bills filter: which card or account pays, and when in the month. Saved on this phone only.
const BILLS_FILTER_KEY = "finance_os_bills_filter";
const BILLS_SORTS = [["date", "Date: 1st \u2192 end"], ["date-end", "Date: end \u2192 1st"], ["az", "Name: A \u2192 Z"], ["high", "$ high \u2192 low"], ["low", "$ low \u2192 high"]];
const BILLS_RANGES = [["all", "Whole month"], ["first", "Days 1\u201315"], ["second", "Days 16\u201331"], ["next7", "Next 7 days"], ["next14", "Next 14 days"], ["next30", "Next 30 days"]];

function loadBillsFilter() {
  try { return { payers: null, range: "all", sort: "date", ...JSON.parse(localStorage.getItem(BILLS_FILTER_KEY) || "{}") }; } catch (error) { return { payers: null, range: "all", sort: "date" }; }
}

function billsFilterIsOn(filter) {
  return filter.range !== "all" || Boolean(filter.payers && filter.payers.length);
}

function itemPassesBillsFilter(item, filter) {
  if (filter.payers && filter.payers.length && !filter.payers.includes(item.paidFrom)) return false;
  const days = item.daysOfMonth || [item.dayOfMonth];
  if (filter.range === "first") return days.some((day) => day <= 15);
  if (filter.range === "second") return days.some((day) => day >= 16);
  const nextDays = { next7: 7, next14: 14, next30: 30 }[filter.range];
  return nextDays ? days.some((day) => daysUntilNextDayOfMonth(day, todayText()) <= nextDays) : true;
}

function filteredItemsForTab(settings, tabName) {
  const filter = loadBillsFilter();
  return sortBillItems(monthlyItemsForTab(settings, tabName, todayText().slice(0, 7), true).filter((item) => itemPassesBillsFilter(item, filter)), filter.sort);
}

function billsFilterSummary(settings, filter) {
  const payers = filter.payers && filter.payers.length ? filter.payers.map((key) => payerName(settings, key)).join(", ") : "All cards and accounts";
  return `${payers} \u00b7 ${BILLS_RANGES.find(([key]) => key === filter.range)[1]}${billsSortSummary(filter)}`;
}

function billsSortSummary(filter) {
  const sortEntry = BILLS_SORTS.find(([key]) => key === filter.sort);
  return sortEntry && filter.sort !== "date" ? ` \u00b7 ${sortEntry[1]}` : "";
}

function showMonthlyItemsPage(settings, tabName, pageTitle) {
  const items = filteredItemsForTab(settings, tabName);
  const { monthlyTotal, totalsByPayer } = totalsForItems(items);
  const listElement = document.getElementById("page-" + tabName);
  // A brand-new user sees one calm "No bills yet" tile above; empty $0.00 totals under it would only add noise.
  if (!items.length && settings.monthly_bills_paid_from_checking.length + settings.subscriptions_charged_to_cards.length === 0) { listElement.innerHTML = ""; return; }
  const store = loadTransactionStore();
  const logosByBill = billLogosByName(store, matchBills(settings, store, loadBillMarks(), todayText()));
  const rows = items
    .map((item) => {
      const verb = item.paidFrom === "checking" ? "paid" : "charged";
      const whenText = (item.refillsPerMonth ? `about ${item.refillsPerMonth}x a month, ${formatMoney(item.amountEach)} each` : item.everyDays ? `${formatMoney(item.amountEach)} ${item.everyDays === 7 ? "every week" : "every 2 weeks"}` : `${verb} on the ${item.dayOfMonth}${ordinalEnding(item.dayOfMonth)}`) + (item.lastMonth ? ` \u00b7 stops after ${monthLabel(item.lastMonth).split(" ")[0].slice(0, 3)}` : "") + (item.onlyMonths ? ` \u00b7 only ${reviewMonthNames(item.onlyMonths)}` : item.notStarted ? ` \u00b7 starts ${monthLabel(item.firstMonth).split(" ")[0].slice(0, 3)}` : "");
      const amountText = item.onlyMonths ? `${formatMoney(item.monthlyAmount)} each time` : `${formatMoney(item.monthlyAmount)} / month${item.isEstimate ? " (est.)" : ""}`;
      const knownTags = Object.entries(item.knownAmounts || {}).filter(([month]) => month >= todayText().slice(0, 7)).sort()
        .map(([month, known]) => `<span class="known-tag">${monthLabel(month).split(" ")[0].slice(0, 3)} ${formatMoney(known)} known</span>`).join("");
      return `<div class="tile bill-tile" data-bill-source="${item.source}" data-bill-index="${item.index}" style="--tile-accent:${payerColor(settings, item.paidFrom)}"><div class="tile-row"><b class="logo-title">${logoBadgeHtml(item.name, logosByBill[item.name])}${escapeHtml(item.name)}</b><b>${amountText}</b></div>
        <div class="tile-row small"><span>${payerName(settings, item.paidFrom)}</span><span>${whenText}</span></div>${knownTags ? `<div class="known-tags">${knownTags}${item.knownAmount ? `<span class="small">usual ${formatMoney(item.usualAmount)}</span>` : ""}</div>` : ""}
        <button class="remove-link" data-remove-bill-item="${item.source}:${item.index}">remove</button></div>`;
    }).join("");
  const payerEntries = Object.entries(totalsByPayer).sort();
  const payerBar = `<div class="payer-bar">${payerEntries.map(([paidFrom, total]) => `<div class="seg" style="width:${monthlyTotal > 0 ? (total / monthlyTotal) * 100 : 0}%;background:${payerColor(settings, paidFrom)}"></div>`).join("")}</div>`;
  const payerTotals = payerEntries.map(([paidFrom, total]) =>
    `<div class="tile-row small"><span><span class="dot" style="background:${payerColor(settings, paidFrom)}"></span>${payerName(settings, paidFrom)}</span><span>${formatMoney(total)}</span></div>`).join("");
  document.getElementById("page-" + tabName).innerHTML = `<h2>${pageTitle}</h2>
    <div class="tile bills-total-tile"><div class="small">Total per month</div><div class="huge-number">${formatMoney(monthlyTotal)}</div>${payerBar}${payerTotals}</div>${rows || (billsFilterIsOn(loadBillsFilter()) ? `<div class="tile"><div class="small">Nothing here matches your filter.</div></div>` : "")}`;
}

function ordinalEnding(dayNumber) {
  if (dayNumber % 100 >= 11 && dayNumber % 100 <= 13) return "th";
  return { 1: "st", 2: "nd", 3: "rd" }[dayNumber % 10] || "th";
}

const REWARD_COLORS = ["#5aa2ff", "#4ade80", "#a78bfa", "#fb923c", "#f472b6", "#2dd4bf"];

function showRewardsPage(settings) {
  const cardKeys = Object.keys(settings.credit_cards);
  const colorOf = (cardKey) => cardKeys.includes(cardKey) ? REWARD_COLORS[cardKeys.indexOf(cardKey) % REWARD_COLORS.length] : "#9ca3af";
  const shownCards = Object.entries(settings.credit_cards).filter(([cardKey]) => !settings.rewards[cardKey].hidden);
  const hiddenCount = cardKeys.length - shownCards.length;
  const pointTiles = shownCards.map(([cardKey, card]) => {
    const reward = settings.rewards[cardKey];
    return `<div class="tile rewards-tile points-tile" data-points-hold="points:${cardKey}" data-order-key="card:${cardKey}" style="--tile-accent:${colorOf(cardKey)}"><div><b>${escapeHtml(card.display_name)}</b><div class="small">${escapeHtml(reward.program)}</div></div>
      <b class="points-number">${pointsText(reward.points_balance)}</b>
      <button class="remove-link" data-remove-points="${cardKey}">remove</button></div>`;
  }).join("\n<!--tile-->");
  // Points you track that are not on one of your credit cards (an airline or hotel account, for example).
  const otherPointTiles = (settings.other_points || []).map((entry, position) => `<div class="tile rewards-tile points-tile" data-points-hold="otherpoints:${position}" data-order-key="other:${escapeHtml(entry.name)}" style="--tile-accent:${REWARD_COLORS[(cardKeys.length + position) % REWARD_COLORS.length]}"><div><b>${escapeHtml(entry.name)}</b><div class="small">${escapeHtml(entry.program || "")}</div></div>
      <b class="points-number">${pointsText(entry.points_balance)}</b>
      <button class="remove-link" data-remove-other-points="${position}">remove</button></div>`).join("\n<!--tile-->");
  const showPointsButton = hiddenCount ? `<button class="mark-button points-show-button" data-show-points="yes">+ Show points for ${hiddenCount} hidden card${hiddenCount === 1 ? "" : "s"}</button>` : "";
  const benefitTiles = settings.card_benefits.map((benefit, position) => {
    const remaining = benefitRemaining(benefit);
    const percentUsed = Math.min(100, Math.round(((benefit.used || 0) / benefit.total) * 100));
    return `<div class="tile rewards-tile benefit-tile" data-benefit-hold="${position}" style="--tile-accent:${colorOf(benefit.card)}"><div class="tile-row"><b>${escapeHtml(benefit.name)}</b><b class="benefit-left">${formatMoney(remaining)} left</b></div>
      <div class="bar benefit-bar"><div class="bar-fill" style="width:${percentUsed}%"></div></div>
      <div class="tile-row small"><span>${escapeHtml(benefitCardName(settings, benefit))}</span>
        <span>used ${formatMoney(benefit.used || 0)} of ${formatMoney(benefit.total)}</span></div>
      <button class="remove-link" data-remove-benefit="${position}">remove</button></div>`;
  }).join("");
  // Points tiles follow settings.points_order (card points and other points mixed); anything not in it goes last.
  const pointsOrder = settings.points_order || [];
  const placeOf = (tileHtml) => { const place = pointsOrder.indexOf(tileHtml.match(/data-order-key="([^"]*)"/)[1]); return place < 0 ? pointsOrder.length : place; };
  const orderedPointTiles = [...pointTiles.split("\n<!--tile-->"), ...otherPointTiles.split("\n<!--tile-->")].filter(Boolean)
    .map((tileHtml, position) => ({ tileHtml, place: placeOf(tileHtml), position })).sort((first, second) => first.place - second.place || first.position - second.position).map((entry) => entry.tileHtml).join("");
  document.getElementById("page-rewards").innerHTML = `<h2 class="home-section"><span class="home-section-icon">&#11088;</span>Points</h2><div class="points-list">${orderedPointTiles}</div><button id="add-points-button" class="add-dashed">Add points</button>${showPointsButton}<div class="section-line"></div><h2 class="home-section"><span class="home-section-icon">&#127873;</span>Card benefits</h2><div class="benefit-list">${benefitTiles}</div>
    <button id="add-benefit-button" class="add-dashed">Add a benefit</button>`;
}

function expiryText(expiresMonth, settings) {
  if (!expiresMonth) return "";
  const status = cardExpiryStatus(expiresMonth, settings.starting_balances.as_of_date);
  const monthsLeft = Math.floor(status.daysLeft / 30.4);
  const timeLeft = status.daysLeft < 0 ? "expired" : status.daysLeft <= 90 ? `${status.daysLeft}d` : `${monthsLeft} mo`;
  return `<span class="${status.isExpiringSoon ? "negative" : ""}">Expires ${status.label} \u00b7 ${timeLeft}</span>`;
}

function annualFeeText(settings, cardKey) {
  const fee = nextAnnualFeeFor(settings, cardKey);
  if (!fee) return "No annual fee";
  const shortDate = new Date(fee.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${formatMoney(fee.amount)} fee \u00b7 ${shortDate} (${fee.daysUntil}d)`;
}

// Big numbers: what is on statements that already closed, and what is on the statement still open.
function closedAndOpenBlocks(card, closingText, expectedExtra) {
  const closed = card.balances_by_statement.filter((statement) => !statement.still_accumulating);
  const open = card.balances_by_statement.filter((statement) => statement.still_accumulating);
  const blockFor = (label, statements, extra) => {
    // The open statement's amount already holds pending charges; coming (expected) charges are added on top.
    const total = statements.reduce((sum, statement) => sum + statement.amount, 0) + extra;
    const dueDate = statements.length ? statements[0].due_date : "";
    const daysToDue = dueDate ? Math.round((new Date(dueDate + "T12:00:00") - new Date(todayText() + "T12:00:00")) / 86400000) : 0;
    const dueText = dueDate ? `due ${shortMonthDay(dueDate)}${daysToDue >= 0 ? ` \u00b7 ${daysToDue}d` : ""}` : "nothing due";
    const closingLine = label === "Open" && closingText ? `<div class="small">${closingText}</div>` : "";
    return `<div><div class="stat-label">${label}</div><div class="big-number">${formatMoney(total)}</div>${closingLine}<div class="small">${dueText}</div></div>`;
  };
  return `<div class="big-pair">${blockFor("Closed", closed, 0)}${blockFor("Open", open, expectedExtra)}</div>`;
}

// The pending charges behind a card's pending amount, when the bank shares them.
function pendingDetailsHtml(settings, cardKey) {
  const card = settings.credit_cards[cardKey];
  const pendingAmount = pendingAmountOnCard(card);
  if (pendingAmount <= 0) return "";
  const store = loadTransactionStore();
  const listed = pendingChargesForCard(store, settings, cardKey);
  if (listed.length === 0) return `<div class="small">Pending charges are counted in this card's open amount. The bank does not share the details.</div>`;
  return `<details class="pending-details"><summary class="small">+${formatMoney(pendingAmount)} pending</summary>${listed.map((charge) => chargeRowHtml(settings, store, charge)).join("")}</details>`;
}

function shortMonthDay(dateText) {
  return new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Subscriptions and fees due on this card before it closes: a small line like the pending one, tap to list them.
// They are not in the open amount yet; the list ends with what the statement should read at close.
function expectedChargesHtml(plan, estimateMark) {
  const coming = plan.comingCharges;
  if (!coming.length) return "";
  const comingRows = coming.map((charge) => `<div class="tile-row small"><span>${shortMonthDay(charge.date)} \u00b7 ${escapeHtml(charge.name)}</span><span>${formatMoney(charge.amount)}</span></div>`).join("");
  return `<details class="pending-details expected-details"><summary class="small">+${formatMoney(plan.comingTotal)} expected</summary>${comingRows}</details>`;
}

// The order of the card tiles: settings.card_order first, then any card not in it yet.
function cardOrderOf(settings) {
  return blockLayoutOf({ order: settings.card_order || [] }, settings.credit_cards).order;
}

function showCreditPage(settings) {
  const cardTiles = cardOrderOf(settings).map((cardKey) => {
    const card = settings.credit_cards[cardKey];
    const target = cardTargetFor(settings, cardKey);
    const targetPercent = target.percent;
    const plan = cardUtilizationPlan(settings, cardKey, targetPercent);
    const isOverGoal = !plan.limitIsMissing && plan.projectedStatement > plan.targetAmount;
    const estimateMark = plan.openBalanceIsGuess ? " est." : "";
    const cardColor = REWARD_COLORS[Math.max(0, Object.keys(settings.credit_cards).indexOf(cardKey)) % REWARD_COLORS.length];
    return `<div class="tile credit-tile" data-card-key="${cardKey}" style="--tile-accent:${cardColor}"><div class="tile-row"><b>${escapeHtml(card.display_name)}</b><b class="percent-badge ${isOverGoal ? "negative" : "positive"}">${plan.limitIsMissing ? "No limit" : plan.projectedPercent + "%"}</b></div>
      ${closedAndOpenBlocks(card, `closes ${shortMonthDay(plan.closeDate)} \u00b7 ${plan.daysUntilClose}d`, plan.comingTotal)}
      <div class="tile-row small card-facts" data-setup-hold="cardfacts:${cardKey}"><span>${expiryText(settings.card_expirations[cardKey], settings)}</span><span>${annualFeeText(settings, cardKey)}</span></div></div>`;
  }).join("");
  const otherCardRows = settings.other_cards.map((otherCard, position) =>
    `<div class="tile-row other-card-row" data-other-card-hold="${position}"><span class="mini-card"></span><span class="other-card-name">${escapeHtml(otherCard.name)}</span><span class="other-card-expiry">${expiryText(otherCard.expires, settings) || "no expiry"}</span><button class="remove-link" data-remove-other-card="${position}">remove</button></div>`).join("");
  const otherCardsTile = `<div class="tile other-cards-tile no-swipe-parent"><b>Other cards</b>${otherCardRows}
    <button class="add-other-card" data-setup-hold-button="newothercard:new">+ Add other card</button>
    <div class="other-fees"><span>Annual fees across all cards</span><b>${formatMoney(totalAnnualFees(settings))} / year</b></div></div>`;
  const noCardsYet = Object.keys(settings.credit_cards).length === 0 ? `<div class="tile empty-start"><span class="empty-start-icon">&#128179;</span><b>No credit cards yet</b><span>Add one to see statements, due dates and how much of each limit you use.</span><button class="add-dashed" data-setup-open="addcard">+ Add a card</button></div>` : "";
  const holdHint = "";
  let playbookTile = "";
  try { playbookTile = cardPlaybookTileHtml(settings); } catch (error) { playbookTile = ""; }
  document.getElementById("page-credit").innerHTML = `<h2 class="home-section"><span class="home-section-icon">&#128179;</span>Credit utilization</h2>${noCardsYet}${cardTiles}${holdHint}${otherCardsTile}`;
  // The card playbook sits under everything else on the Cards tab (after points and benefits).
  document.getElementById("page-playbook").innerHTML = playbookTile ? `<h2 class="home-section"><span class="home-section-icon">&#127919;</span>Card playbook</h2>${playbookTile}` : "";
}

// "+ Add other card" opens the same styled sheet as a hold; swiping an other card deletes it.
document.addEventListener("click", (event) => {
  const addButton = event.target.closest("#page-credit [data-setup-hold-button]");
  if (addButton) return editSetupItem(addButton.dataset.setupHoldButton);
  const removeButton = event.target.closest("#page-credit [data-remove-other-card]");
  if (!removeButton) return;
  const settings = loadSettings();
  const [removed] = settings.other_cards.splice(Number(removeButton.dataset.removeOtherCard), 1);
  saveSettings(settings);
  showEverything();
  showToast(`${removed ? removed.name : "Card"} removed.`);
});

// ---- Hold and drag to reorder a list in place. After a hold the item lifts (a small pop and a shadow) and follows the finger;
// the others slide out of the way and the page scrolls near the screen edges. Nothing else on screen changes.
// Releasing without moving calls onHoldWithoutMove (for example: open the editor).
// scrollerId: the list scrolls inside that element (the side menu) instead of the page.
function holdToDragList({ itemSelector, ignoreSelector, onHoldWithoutMove, onDrop, scrollerId }) {
  const scroller = () => (scrollerId ? document.getElementById(scrollerId) : null);
  const scrolledBy = () => (scroller() ? scroller().scrollTop : window.scrollY);
  const scrollList = (pixels) => (scroller() ? scroller().scrollBy(0, pixels) : window.scrollBy(0, pixels));
  let holdTimer = null;
  let holdStartPoint = null;
  let drag = null;
  const stopHold = () => { clearTimeout(holdTimer); holdTimer = null; };

  document.addEventListener("touchstart", (event) => {
    const item = event.target.closest(itemSelector);
    stopHold();
    if (!item || (ignoreSelector && event.target.closest(ignoreSelector)) || event.touches.length > 1) return;
    holdStartPoint = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    holdTimer = setTimeout(() => { holdTimer = null; liftItem(item); }, LONG_PRESS_MS);
  }, { passive: true });

  function liftItem(item) {
    const items = [...item.parentElement.querySelectorAll(":scope > " + itemSelector.split(" ").pop())];
    const boxes = items.map((each) => { const box = each.getBoundingClientRect(); return { top: box.top + scrolledBy(), height: box.height }; });
    const fromIndex = items.indexOf(item);
    const gap = items.length > 1 ? boxes[1].top - boxes[0].top - boxes[0].height : 0;
    drag = { item, items, boxes, fromIndex, toIndex: fromIndex, gap, startPageY: holdStartPoint.y + scrolledBy(), fingerY: holdStartPoint.y, moved: false, scrollFrame: null };
    items.forEach((each) => each.classList.add("drag-sibling"));
    item.classList.add("is-lifted");
  }

  function placeItems() {
    const { item, items, boxes, fromIndex, gap } = drag;
    const offset = drag.fingerY + scrolledBy() - drag.startPageY;
    item.style.transform = `translateY(${offset}px)`;
    const liftedCenter = boxes[fromIndex].top + boxes[fromIndex].height / 2 + offset;
    drag.toIndex = boxes.filter((box, index) => index !== fromIndex && box.top + box.height / 2 < liftedCenter).length;
    const step = boxes[fromIndex].height + gap;
    items.forEach((other, index) => {
      if (other === item) return;
      const shift = index > fromIndex && index <= drag.toIndex ? -step : index < fromIndex && index >= drag.toIndex ? step : 0;
      other.style.transform = shift ? `translateY(${shift}px)` : "";
    });
  }

  // Near the top or bottom edge, scroll the page a little each frame so a card can travel past the screen.
  function scrollNearEdges() {
    if (!drag) return;
    const edge = 90;
    const speed = drag.fingerY < edge ? -(edge - drag.fingerY) / 6 : drag.fingerY > window.innerHeight - edge ? (drag.fingerY - (window.innerHeight - edge)) / 6 : 0;
    if (speed) { scrollList(speed); placeItems(); }
    drag.scrollFrame = requestAnimationFrame(scrollNearEdges);
  }

  document.addEventListener("touchmove", (event) => {
    if (holdTimer && Math.abs(event.touches[0].clientX - holdStartPoint.x) + Math.abs(event.touches[0].clientY - holdStartPoint.y) > 10) stopHold();
    if (!drag) return;
    event.preventDefault(); // no page scroll and no swipe-to-delete while something is lifted
    event.stopImmediatePropagation();
    drag.fingerY = event.touches[0].clientY;
    if (!drag.moved && Math.abs(drag.fingerY - holdStartPoint.y) > 6) { drag.moved = true; drag.scrollFrame = requestAnimationFrame(scrollNearEdges); }
    if (drag.moved) placeItems();
  }, { passive: false });

  const release = () => {
    stopHold();
    if (!drag) return;
    const { item, items, boxes, fromIndex, toIndex, gap, moved } = drag;
    cancelAnimationFrame(drag.scrollFrame);
    drag = null;
    if (!moved) {
      item.classList.remove("is-lifted");
      items.forEach((each) => { each.classList.remove("drag-sibling"); each.style.transform = ""; });
      if (onHoldWithoutMove) { longPressFired = true; onHoldWithoutMove(item); } // the tap that ends the hold must not close the sheet
      return;
    }
    // Glide the lifted item into its new slot, then save (the page re-draws in the new order).
    const settleOffset = toIndex > fromIndex ? boxes.slice(fromIndex + 1, toIndex + 1).reduce((sum, box) => sum + box.height + gap, 0)
      : -boxes.slice(toIndex, fromIndex).reduce((sum, box) => sum + box.height + gap, 0);
    item.classList.add("is-settling");
    item.style.transform = `translateY(${settleOffset}px)`;
    setTimeout(() => onDrop(fromIndex, toIndex), 220);
  };
  document.addEventListener("touchend", release, { passive: true });
  document.addEventListener("touchcancel", release, { passive: true });
}

// Credit card tiles: the order is saved in card_order.
holdToDragList({
  itemSelector: "#page-credit .credit-tile",
  ignoreSelector: "[data-setup-hold], details, button",
  onDrop: (fromIndex, toIndex) => {
    const settings = loadSettings();
    const newOrder = cardOrderOf(settings);
    newOrder.splice(toIndex, 0, newOrder.splice(fromIndex, 1)[0]);
    settings.card_order = newOrder;
    saveSettings(settings);
    showCreditPage(settings);
    showToast(fromIndex === toIndex ? "Card order unchanged." : "Card order saved.");
  },
});

// Points and benefits: a hold without moving edits it; hold and drag moves it.
holdToDragList({
  itemSelector: "#page-rewards .points-tile",
  onHoldWithoutMove: (tile) => editTrackedItem(tile.dataset.pointsHold),
  onDrop: (fromIndex, toIndex) => {
    const orderKeys = [...document.querySelectorAll("#page-rewards .points-list > .points-tile")].map((tile) => tile.dataset.orderKey);
    orderKeys.splice(toIndex, 0, orderKeys.splice(fromIndex, 1)[0]);
    const settings = loadSettings();
    settings.points_order = orderKeys;
    saveSettings(settings);
    showRewardsPage(settings);
    showToast(fromIndex === toIndex ? "Order unchanged." : "Points order saved.");
  },
});
holdToDragList({
  itemSelector: "#page-rewards .benefit-tile",
  onHoldWithoutMove: (tile) => editSetupItem("benefit:" + tile.dataset.benefitHold),
  onDrop: (fromIndex, toIndex) => {
    const settings = loadSettings();
    settings.card_benefits.splice(toIndex, 0, settings.card_benefits.splice(fromIndex, 1)[0]);
    saveSettings(settings);
    showEverything();
    showToast(fromIndex === toIndex ? "Order unchanged." : "Benefits order saved.");
  },
});

// Budget cards on the Budget tab: hold and let go edits the budget, hold and move reorders (saved as budget_order).
holdToDragList({
  itemSelector: "#page-budget .budget-card",
  onHoldWithoutMove: (card) => openBudgetSheet(card.dataset.budgetKey),
  onDrop: (fromIndex, toIndex) => {
    const order = [...document.querySelectorAll("#page-budget .budget-cards > .budget-card")].map((card) => card.dataset.budgetKey);
    order.splice(toIndex, 0, order.splice(fromIndex, 1)[0]);
    const settings = loadSettings();
    settings.budget_order = order;
    saveSettings(settings);
    showSpendingKeepingOpen(settings);
    showToast(fromIndex === toIndex ? "Order unchanged." : "Budget order saved.");
  },
});

// Other cards: a hold without moving edits the card; hold and drag reorders the list (Set up shows the same order).
holdToDragList({
  itemSelector: "#page-credit .other-card-row",
  onHoldWithoutMove: (row) => editSetupItem("othercard:" + row.dataset.otherCardHold),
  onDrop: (fromIndex, toIndex) => {
    const settings = loadSettings();
    settings.other_cards.splice(toIndex, 0, settings.other_cards.splice(fromIndex, 1)[0]);
    saveSettings(settings);
    showEverything();
    showToast(fromIndex === toIndex ? "Order unchanged." : "Other cards order saved.");
  },
});

let hsaMessage = ""; // one-time confirmation shown after adding money to the list
let hsaFormOpen = false;

// The money you listed: each row shows what the HSA holds right after it. Swipe a row to delete it.
function hsaExpectedHtml(hsa) {
  const today = todayText();
  const items = (hsa.expected_items || []).map((item, position) => ({ ...item, position })).sort((a, b) => (a.date < b.date ? -1 : 1));
  let running = hsa.balance || 0;
  const rows = items.map((item) => {
    const isOut = item.kind === "out";
    const counted = item.date > today;
    if (counted) running = Math.round((running + (isOut ? -item.amount : item.amount)) * 100) / 100;
    const [monthName, dayNumber] = shortMonthDay(item.date).split(" ");
    return `<div class="tile expected-tile ${isOut ? "expected-out" : "expected-in"}${counted ? "" : " is-past"}" data-item-hold="hsa:${item.position}">
      <span class="hsa-date"><b>${dayNumber}</b>${monthName}</span>
      <div class="expected-body"><b>${escapeHtml(item.label || (isOut ? "Money going out" : "Money coming in"))}</b>
        <div class="small">${counted ? `HSA then <b>${formatMoney(running)}</b>` : "date has passed, not counted"}</div></div>
      <b class="hsa-amount ${isOut ? "negative" : "positive"}">${isOut ? "&#8595; -" : "&#8593; +"}${formatMoney(item.amount)}</b>
      <button class="remove-link" data-remove-hsa-item="${item.position}">remove</button></div>`;
  }).join("");
  const totals = hsaExpectedBetween(hsa, today, "9999-12-31");
  const summary = totals.items.length ? `<div class="tile hsa-after"><div class="small">HSA after everything you listed</div><div class="big-number">${formatMoney(Math.round(((hsa.balance || 0) + totals.inTotal - totals.outTotal) * 100) / 100)}</div>
      <div class="hsa-after-split"><span class="positive">&#8593; +${formatMoney(totals.inTotal)} <em>coming in</em></span><span class="negative">&#8595; -${formatMoney(totals.outTotal)} <em>going out</em></span></div></div>` : "";
  const form = `<details class="tile hsa-add"${hsaFormOpen ? " open" : ""}><summary><span class="hsa-add-plus">+</span> Add money coming in or going out</summary>
      <div class="hsa-kind"><button class="hsa-kind-button active" data-hsa-kind="in">&#8593; Coming in</button><button class="hsa-kind-button" data-hsa-kind="out">&#8595; Going out</button></div>
      <input id="hsa-item-label" type="text" placeholder="What is it? (employer deposit, dentist...)">
      <div class="add-pay-grid"><input id="hsa-item-date" type="date" value="${today}"><input id="hsa-item-amount" type="number" inputmode="decimal" placeholder="Amount ($)"></div>
      <button id="hsa-item-add">Add</button></details>`;
  const message = hsaMessage ? `<div class="small positive hsa-message">${hsaMessage}</div>` : "";
  hsaMessage = "";
  return `<h3 class="hsa-heading">Money coming and going</h3>${summary}${rows || `<div class="tile small">Nothing listed yet. Add an employer deposit, a dentist visit, anything with a known date.</div>`}${form}${message}`;
}

function showHsaPage(settings) {
  const hsa = settings.hsa;
  const monthsLeft = hsaMonthsUntilBillPaidOff(hsa);
  // The projection counts the money listed below unless the toggle on the tile is set to "Usual only".
  const hasListed = (hsa.expected_items || []).length > 0;
  const includeListed = hasListed && hsa.projection_includes_listed !== false;
  const projected = [1, 3, 6, 12].map((months) => ({ months, amount: hsaBalanceAfterMonths(hsa, months, includeListed ? todayText() : undefined) }));
  const tallest = Math.max(1, ...projected.map((entry) => Math.abs(entry.amount)));
  const projectionCells = projected.map(({ months, amount }, position) =>
    `<div class="hsa-bar-col"><b>${formatMoney(amount)}</b><span class="hsa-bar"><i class="${amount < 0 ? "is-negative" : ""}" style="height:${Math.max(4, (Math.abs(amount) / tallest) * 100)}%;animation-delay:${position * 0.08}s"></i></span><span class="small">In ${months} month${months > 1 ? "s" : ""}</span></div>`).join("");
  const projectionToggle = hasListed ? `<div class="hsa-kind"><button class="hsa-kind-button${includeListed ? "" : " active"}" data-hsa-projection="plain">Usual only</button><button class="hsa-kind-button${includeListed ? " active" : ""}" data-hsa-projection="listed">Plus my list</button></div>` : "";
  const payoffShort = monthsLeft == null ? "set amounts for payoff" : `${monthsLeft} payment${monthsLeft === 1 ? "" : "s"} left`;
  document.getElementById("page-hsa").innerHTML = `
    <div data-page-block="balance"><div class="tile hsa-hero"><div class="hsa-eyebrow"><span class="hsa-badge">&#129657;</span>HSA balance<span class="hsa-provider${hsa.provider ? "" : " is-empty"}" data-item-hold="hsaname:0">${hsa.provider ? escapeHtml(hsa.provider) : "Hold to name"}</span></div>
      <div class="huge-number">${editableNumber("hsa.balance", "HSA balance", hsa.balance, true)}</div>
      <div class="hsa-cells">
        <div class="hsa-cell hsa-cell-in"><span class="hsa-cell-icon">&#8593;</span><span class="hsa-cell-text"><span class="hsa-cell-label">In each week</span><span class="small">about ${formatMoney(hsaMonthlyContribution(hsa))} / month</span></span><b>${editableNumber("hsa.weekly_contribution", "Weekly HSA contribution", hsa.weekly_contribution, true)}</b></div>
        <div class="hsa-cell hsa-cell-out"><span class="hsa-cell-icon">&#8595;</span><span class="hsa-cell-text"><span class="hsa-cell-label">Bill payment / month</span></span><b>${editableNumber("hsa.monthly_bill_payment", "Monthly medical bill payment", hsa.monthly_bill_payment, true)}</b></div>
        <div class="hsa-cell hsa-cell-owed"><span class="hsa-cell-icon">&#9203;</span><span class="hsa-cell-text"><span class="hsa-cell-label">Bill still owed</span><span class="small">${payoffShort}</span></span><b>${editableNumber("hsa.medical_bill_remaining", "Medical bill still owed", hsa.medical_bill_remaining, true)}</b></div>
      </div></div></div>
    <div data-page-block="projection"><h3 class="hsa-heading">Projected balance</h3>
    <div class="tile hsa-projection">${projectionToggle}<div class="hsa-bars">${projectionCells}</div>
      <div class="small">Assumes the weekly deposits keep coming and the bill is paid from the HSA${includeListed ? ", plus the money you listed below" : ""}.</div></div></div>
    <div data-page-block="money">${hsaExpectedHtml(hsa)}</div>`;
}

// Add money coming in or going out on the HSA page.
document.addEventListener("click", (event) => {
  const projectionButton = event.target.closest("[data-hsa-projection]");
  if (projectionButton) {
    const settings = loadSettings();
    settings.hsa.projection_includes_listed = projectionButton.dataset.hsaProjection === "listed";
    saveSettings(settings);
    showHsaPage(settings);
    showToast(settings.hsa.projection_includes_listed ? "Projection includes your list." : "Projection uses usual deposits and bill only.");
    return;
  }
  const kindButton = event.target.closest("[data-hsa-kind]");
  if (kindButton) {
    for (const button of kindButton.parentElement.children) button.classList.toggle("active", button === kindButton);
    return;
  }
  const removeButton = event.target.closest("[data-remove-hsa-item]");
  if (!event.target.closest("#hsa-item-add") && !removeButton) return;
  event.preventDefault();
  const settings = loadSettings();
  settings.hsa.expected_items = settings.hsa.expected_items || [];
  if (removeButton) {
    settings.hsa.expected_items.splice(Number(removeButton.dataset.removeHsaItem), 1);
  } else {
    const kind = document.querySelector(".hsa-kind-button.active").dataset.hsaKind;
    const date = document.getElementById("hsa-item-date").value;
    const amount = Number(document.getElementById("hsa-item-amount").value);
    const label = document.getElementById("hsa-item-label").value.trim();
    if (!date || !(amount > 0)) { alert("Pick a date and type the amount."); return; }
    settings.hsa.expected_items.push({ date, amount, kind, label });
    hsaMessage = `Added ${escapeHtml(label || (kind === "out" ? "money going out" : "money coming in"))}: ${kind === "out" ? "-" : "+"}${formatMoney(amount)} on ${shortMonthDay(date)}.`;
    hsaFormOpen = true;
  }
  saveSettings(settings);
  showHsaPage(settings);
});

// Time off is a list of buckets ({ name, hours }). Older copies kept three fixed numbers; they read as the first three buckets.
const PTO_STARTER_BUCKETS = [["PTO", "pto_hours"], ["Comp Time", "comp_time_hours"], ["Holiday Hours", "holiday_hours"]];
function ptoBucketsOf(pto) {
  if (pto && Array.isArray(pto.buckets)) return pto.buckets;
  return PTO_STARTER_BUCKETS.map(([name, oldKey]) => ({ name, hours: pto && pto[oldKey] != null ? pto[oldKey] : null }));
}

// Icon and color by name, so the starter buckets keep their look and new ones get their own.
function ptoLook(name, position) {
  const lowerName = name.toLowerCase();
  if (lowerName.includes("holiday")) return ["&#127876;", "#fb923c"];
  if (lowerName.includes("comp")) return ["&#128260;", "#5aa2ff"];
  if (lowerName.includes("pto") || lowerName.includes("vacation")) return ["&#127796;", "#4ade80"];
  if (lowerName.includes("sick")) return ["&#129658;", "#f87171"];
  return ["&#9201;&#65039;", ["#a78bfa", "#f472b6", "#2dd4bf", "#fbbf24"][position % 4]];
}

// Tap the hours to change them, hold a bucket to rename it, swipe it to delete.
function showPtoPage(settings) {
  if (!Array.isArray((settings.pto || {}).buckets)) { settings.pto = { buckets: ptoBucketsOf(settings.pto) }; saveSettings(settings); }
  const blocks = settings.pto.buckets.map((bucket, position) => {
    const [icon, color] = ptoLook(bucket.name, position);
    const shown = bucket.hours == null ? "Tap to set" : `${bucket.hours.toLocaleString("en-US")}<span class="hours-unit"> hrs</span>`;
    return `<div class="tile pto-tile" style="--tile-accent:${color}" data-item-hold="pto:${position}"><span class="pto-icon">${icon}</span><div><div class="small">${escapeHtml(bucket.name)}</div><div class="huge-number"><span class="editable" data-edit-path="pto.buckets.${position}.hours" data-edit-label="${escapeHtml(bucket.name)} (hours)">${shown}</span></div></div>
      <button class="remove-link" data-remove-pto="${position}">remove</button></div>`;
  }).join("");
  document.getElementById("page-pto").innerHTML = `<h2>Work time off</h2><div data-page-block="buckets">${blocks || `<div class="tile small">Nothing listed. Add PTO, sick time, comp time or anything you track in hours.</div>`}
    <button id="add-pto-button">+ Add time off</button></div>
    <button data-page-block="trip" class="pto-plan-button" data-open-tool="timeoff" style="--tool-color:#38bdf8"><span class="planner-tile-icon">&#127958;&#65039;</span><span><b>Plan time off + a trip</b><em>Hours left after the days off, and how to pay for the trip</em></span><span class="planner-tool-chevron">&#8250;</span></button>`;
}

document.addEventListener("click", (event) => {
  const removeButton = event.target.closest("[data-remove-pto]");
  if (!removeButton && !event.target.closest("#add-pto-button")) return;
  const settings = loadSettings();
  if (!settings) return;
  settings.pto = { buckets: ptoBucketsOf(settings.pto) };
  if (removeButton) {
    const [removed] = settings.pto.buckets.splice(Number(removeButton.dataset.removePto), 1);
    saveSettings(settings);
    showPtoPage(settings);
    showToast(`${removed.name} removed.`);
    return;
  }
  openSetupItemSheet({
    title: "Add time off",
    fields: [{ id: "name", label: "Name (for example: Sick time)", value: "" }, { id: "hours", label: "Hours you have now (optional)", isMoney: true, value: "" }],
    save: (values) => {
      if (!values.name) return "Give it a name.";
      settings.pto.buckets.push({ name: values.name, hours: values.hours >= 0 ? values.hours : null });
    },
  }, () => saveAndRefresh(settings));
});

let plannedOvertime = [];

function showOvertimePlanner(settings) {
  const workDateInput = document.getElementById("overtime-work-date");
  if (!workDateInput.value) {
    const asOfDate = settings.starting_balances.as_of_date;
    workDateInput.min = asOfDate;
    workDateInput.max = addDays(asOfDate, 50);
    workDateInput.value = todayText() < asOfDate ? asOfDate : todayText();
  }
  const takeHomePerOvertimeHour = overtimeTakeHomeHour(settings);
  const resultBox = document.getElementById("overtime-result");
  if (plannedOvertime.length === 0) { resultBox.innerHTML = ""; return; }
  const baseline = buildForecast(settings, MINIMUM_ADVICE_DAYS);
  const withOvertime = buildForecast(settingsWithOvertime(settings, plannedOvertime, takeHomePerOvertimeHour), MINIMUM_ADVICE_DAYS);
  const totalHours = plannedOvertime.reduce((sum, entry) => sum + entry.hours, 0);
  const extraTakeHome = Math.round(totalHours * takeHomePerOvertimeHour * 100) / 100;
  const firstPayday = plannedOvertime.map((entry) => entry.payday).sort()[0];
  const lowestBefore = lowestBalanceFrom(baseline, firstPayday);
  const lowestAfter = lowestBalanceFrom(withOvertime, firstPayday);
  const dipComesFirstNote = baseline.lowest_balance_date < firstPayday
    ? `<div class="small">Your lowest point (${formatMoney(baseline.lowest_balance)} on ${formatDate(baseline.lowest_balance_date)}) comes before this pay lands, so it can't help that dip.</div>` : "";
  const rows = plannedOvertime.map((entry, position) =>
    `<div class="tile entry-tile entry-in"><span class="timeline-icon timeline-in">&#8593;</span>
      <div class="entry-body"><b>${entry.hours} hrs on ${formatDate(entry.workDate)}</b><div class="small">Paid ${formatDate(entry.payday)}</div></div>
      <b class="positive">+${formatMoney(Math.round(entry.hours * takeHomePerOvertimeHour * 100) / 100)}</b>
      <button class="remove-link" data-remove-overtime="${position}">remove</button></div>`).join("");
  resultBox.innerHTML = `<div class="tile result-hero"><div class="small">Extra take-home from ${totalHours} overtime hour${totalHours === 1 ? "" : "s"}</div>
    <div class="big-number positive">+${formatMoney(extraTakeHome)}</div>
    <div class="result-pairs"><div><span class="small">In 40 days</span><b>${formatMoney(baseline.days[39].checking_balance)} &rarr; ${formatMoney(withOvertime.days[39].checking_balance)}</b></div>
      <div><span class="small">Lowest after ${formatDate(firstPayday)}</span><b>${formatMoney(lowestBefore)} &rarr; ${formatMoney(lowestAfter)}</b></div></div>
    ${dipComesFirstNote}</div>${rows}`;
}

// Quick hour chips under the overtime box.
document.addEventListener("click", (event) => {
  const chip = event.target.closest("[data-overtime-quick]");
  if (!chip) return;
  event.preventDefault();
  document.getElementById("overtime-hours").value = chip.dataset.overtimeQuick;
});

function monthAndYear(dateText) {
  return new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function showBillsTotal(settings) {
  const filter = loadBillsFilter();
  const monthlyTotal = totalsForItems(filteredItemsForTab(settings, "subscriptions")).monthlyTotal + totalsForItems(filteredItemsForTab(settings, "expenses")).monthlyTotal;
  const nothingAddedYet = settings.monthly_bills_paid_from_checking.length + settings.subscriptions_charged_to_cards.length === 0;
  const filterOn = billsFilterIsOn(filter);
  const filterRow = nothingAddedYet ? "" : `<div class="bills-filter-row"><span class="small">${escapeHtml(filterOn ? "Filters applied" : "Showing everything")}</span>
    <button id="bills-filter-button" class="filter-chip${filterOn ? " is-on" : ""}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>Filter</button></div>`;
  document.getElementById("bills-total").innerHTML = nothingAddedYet
    ? `<div class="tile empty-start"><span class="empty-start-icon">&#129534;</span><b>No bills yet</b><span>Add what you pay each month. The forecast takes each one out on its day.</span><button class="add-dashed" data-setup-open="addbill:checking">+ Add a bill</button>${Object.keys(settings.credit_cards).length ? `<button class="add-dashed" data-setup-open="addbill:card">+ Add a subscription on a card</button>` : ""}</div>`
    : `${filterRow}<div class="tile bills-total-tile"><div class="small">${filterOn ? "Matching your filter" : "All bills and subscriptions"}</div><div class="huge-number">${formatMoney(monthlyTotal)} / month</div></div>${billPriceChangesHtml(settings)}`;
}

// ---- Price changes: a bill or subscription charged at a new price twice in a row (see priceChanges in bills.js).
const PRICE_DISMISSED_KEY = "finance_price_changes_ignored";
function billPriceChangesHtml(settings) {
  let dismissed = [];
  try { dismissed = JSON.parse(localStorage.getItem(PRICE_DISMISSED_KEY)) || []; } catch (error) { dismissed = []; }
  const changes = priceChanges(matchBills(settings, loadTransactionStore(), loadBillMarks(), todayText()), todayText(), dismissed);
  if (!changes.length) return "";
  const shortDay = (dateText) => new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `<div class="tile price-change-tile"><div class="price-change-title">&#128200; Price change${changes.length === 1 ? "" : "s"}</div>${changes.map((change) => {
    const wentUp = change.difference > 0;
    return `<div class="price-change-row"><div class="tile-row"><b>${escapeHtml(change.name)}</b><b class="${wentUp ? "negative" : "positive"}">${wentUp ? "&#9650; +" : "&#9660; -"}${formatMoney(Math.abs(change.difference))}</b></div>
      <div class="small">You set ${formatMoney(change.setAmount)}; charged ${formatMoney(change.newAmount)} on ${shortDay(change.firstDate)} and ${shortDay(change.latestDate)}</div>
      <div class="price-change-actions"><button class="price-change-apply" data-price-update="${escapeHtml(change.kind)}|${escapeHtml(change.name)}|${change.newAmount}">Update to ${formatMoney(change.newAmount)}</button><button class="price-change-ignore" data-price-ignore="${escapeHtml(change.name)}|${change.newAmount.toFixed(2)}">Ignore</button></div></div>`;
  }).join("")}</div>`;
}

document.addEventListener("click", (event) => {
  const updateButton = event.target.closest("[data-price-update]");
  const ignoreButton = event.target.closest("[data-price-ignore]");
  if (!updateButton && !ignoreButton) return;
  if (ignoreButton) {
    let dismissed = [];
    try { dismissed = JSON.parse(localStorage.getItem(PRICE_DISMISSED_KEY)) || []; } catch (error) { dismissed = []; }
    localStorage.setItem(PRICE_DISMISSED_KEY, JSON.stringify([...dismissed, ignoreButton.dataset.priceIgnore]));
    showBillsTotal(loadSettings());
    showToast("Ignored. It will show again if the price changes again.");
    return;
  }
  const [kind, name, newAmount] = updateButton.dataset.priceUpdate.split("|");
  const settings = loadSettings();
  const list = kind === "bill" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards;
  const item = list.find((entry) => entry.name === name);
  if (!item) return;
  item.amount = Number(newAmount);
  saveSettings(settings);
  showEverything();
  showToast(`${name} is now ${formatMoney(item.amount)} a month.`);
});

// The filter sheet: tap chips to pick cards or accounts and a time range, then Show.
function openBillsFilter(settings) {
  const saved = loadBillsFilter();
  const draft = { payers: new Set(saved.payers || []), range: saved.range, sort: saved.sort };
  const payerKeys = ["checking", ...Object.keys(settings.credit_cards)];
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet";
  const draw = () => {
    cover.innerHTML = `<div class="date-box"><div class="date-question">Filter and sort bills</div>
      <div class="filter-label">Paid from <span class="small">(none picked = all)</span></div>
      <div class="choice-list">${payerKeys.map((key) => `<button class="choice-button${draft.payers.has(key) ? " is-current" : ""}" data-payer="${key}" style="--dot:${payerColor(settings, key)}"><i class="choice-dot"></i><b>${escapeHtml(payerName(settings, key))}</b></button>`).join("")}</div>
      <div class="filter-label">When</div>
      <div class="choice-list">${BILLS_RANGES.map(([key, label]) => `<button class="choice-button${draft.range === key ? " is-current" : ""}" data-range="${key}" style="--dot:var(--accent)"><b>${label}</b></button>`).join("")}</div>
      <div class="filter-label">Sort by</div>
      <div class="choice-list">${BILLS_SORTS.map(([key, label]) => `<button class="choice-button${draft.sort === key ? " is-current" : ""}" data-sort="${key}" style="--dot:var(--accent)"><b>${label}</b></button>`).join("")}</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-filter-apply><b>Show</b></button><button class="choice-button is-wide" data-filter-reset><b>Clear filters</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("click", (event) => {
    const payerButton = event.target.closest("[data-payer]");
    const rangeButton = event.target.closest("[data-range]");
    if (payerButton) { const key = payerButton.dataset.payer; draft.payers.has(key) ? draft.payers.delete(key) : draft.payers.add(key); draw(); return; }
    if (rangeButton) { draft.range = rangeButton.dataset.range; draw(); return; }
    const sortButton = event.target.closest("[data-sort]");
    if (sortButton) { draft.sort = sortButton.dataset.sort; draw(); return; }
    const reset = event.target.closest("[data-filter-reset]");
    const apply = event.target.closest("[data-filter-apply]");
    if (!reset && !apply && event.target !== cover) return;
    if (reset) { draft.payers.clear(); draft.range = "all"; draft.sort = "date"; }
    if (reset || apply) {
      const allPicked = draft.payers.size === payerKeys.length;
      localStorage.setItem(BILLS_FILTER_KEY, JSON.stringify({ payers: draft.payers.size && !allPicked ? [...draft.payers] : null, range: draft.range, sort: draft.sort }));
      showBillsTotal(settings);
      showMonthlyItemsPage(settings, "subscriptions", "Subscriptions");
      showMonthlyItemsPage(settings, "expenses", "Expenses");
      showToast(reset ? "Filters cleared." : "Bills updated.");
    }
    cover.remove();
  });
  document.body.appendChild(cover);
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("#bills-filter-button")) return;
  const settings = loadSettings();
  if (settings) openBillsFilter(settings);
});

function showExtraPages(settings) {
  showBillsTotal(settings);
  showMonthlyItemsPage(settings, "subscriptions", "Subscriptions");
  showMonthlyItemsPage(settings, "expenses", "Expenses");
  showRewardsPage(settings);
  showCreditPage(settings);
  showHsaPage(settings);
  showPtoPage(settings);
  showRetirementPage(settings);
  showLoansPage(settings);
  showSpendingPage(settings);
  showSetupPage(settings);
  showTrackingPages(settings);
  showOvertimePlanner(settings);
  showPlannerTools(settings);
  showBudgetPage(settings);
  showEarningsPage(settings);
}

function setValueAtPath(settings, path, newValue) {
  const steps = path.split(".");
  const lastStep = steps.pop();
  const container = steps.reduce((current, step) => current[step], settings);
  container[lastStep] = newValue;
}

function valueAtPath(settings, path) {
  return path.split(".").reduce((current, step) => current[step], settings);
}

function pointsText(pointsBalance) {
  return pointsBalance == null ? `<span class="points-empty">Hold to set</span>` : Math.round(pointsBalance).toLocaleString("en-US");
}

// The card buttons used in the points and benefit sheets: name and color, like the card tiles.
function cardChipsFor(settings) {
  return Object.entries(settings.credit_cards).map(([cardKey, card], position) => [cardKey, card.display_name, REWARD_COLORS[position % REWARD_COLORS.length]]);
}

// A benefit can sit on one of your credit cards or on "Other" (a card listed under Other cards, a debit card and so on).
const OTHER_BENEFIT_CARD = "other";
function benefitCardChipsFor(settings) {
  return [...cardChipsFor(settings), [OTHER_BENEFIT_CARD, "Other", "#9ca3af"]];
}
function benefitCardName(settings, benefit) {
  return (settings.credit_cards[benefit.card] || {}).display_name || "Other";
}

function addBenefitWithSheet(settings) {
  const cardChips = benefitCardChipsFor(settings);
  openSetupItemSheet({
    title: "Add a card benefit", icon: "&#127873;", accent: "#a78bfa", saveLabel: "Add benefit",
    fields: [{ id: "name", label: "Benefit", placeholder: "for example: Airline fee credit", value: "" }, { id: "card", label: "Card", chips: cardChips, value: cardChips[0][0] },
      { id: "total", label: "Total credit ($)", isMoney: true, placeholder: "300", value: "" }, { id: "used", label: "Already used ($, optional)", isMoney: true, placeholder: "0", value: "" }],
    save: (values) => {
      if (!values.name || !(values.total > 0)) return "Give the benefit a name and a total more than 0.";
      settings.card_benefits.push({ name: values.name, card: values.card, total: values.total, used: values.used >= 0 ? values.used : 0 });
    },
  }, () => saveAndRefresh(settings));
}

function addPointsWithSheet(settings) {
  openSetupItemSheet({
    title: "Add points", icon: "&#11088;", accent: "#fbbf24", saveLabel: "Add points",
    fields: [{ id: "name", label: "Name (card or account)", placeholder: "for example: Hilton Honors", value: "" }, { id: "program", label: "Rewards program (optional)", placeholder: "for example: Hilton points", value: "" },
      { id: "points", label: "Points", isMoney: true, placeholder: "25000", value: "" }],
    save: (values) => {
      if (!values.name) return "Give it a name.";
      settings.other_points = [...(settings.other_points || []), { name: values.name, program: values.program, points_balance: values.points >= 0 ? Math.round(values.points) : null }];
    },
  }, () => saveAndRefresh(settings));
}

for (const inputId of ["car-extra-now", "car-extra-monthly"]) {
  document.getElementById(inputId).addEventListener("input", () => { const settings = loadSettings(); if (settings) showLoansPage(settings); });
}

for (const pageName of PAGE_NAMES) {
  document.getElementById("tab-" + pageName).addEventListener("click", () => showPage(pageName));
}

document.addEventListener("click", (event) => {
  const settings = loadSettings();
  if (!settings) return;
  const editTarget = event.target.closest("[data-edit-path]");
  if (editTarget) {
    const currentValue = valueAtPath(settings, editTarget.dataset.editPath);
    const answer = prompt(editTarget.dataset.editLabel, currentValue == null ? "" : currentValue);
    if (answer === null) return;
    const newValue = answer.trim() === "" ? null : parseFloat(answer.replace(/[$,]/g, ""));
    if (Number.isNaN(newValue)) return;
    setValueAtPath(settings, editTarget.dataset.editPath, newValue);
    saveSettings(settings);
    showEverything();
  }
  const removeTarget = event.target.closest("[data-remove-benefit]");
  if (removeTarget && confirm("Remove this benefit?")) {
    settings.card_benefits.splice(Number(removeTarget.dataset.removeBenefit), 1);
    saveSettings(settings);
    showEverything();
  }
  if (event.target.id === "add-benefit-button") addBenefitWithSheet(settings);
  if (event.target.id === "add-points-button") addPointsWithSheet(settings);
  if (event.target.id === "overtime-add-button") {
    const hours = parseFloat(document.getElementById("overtime-hours").value);
    if (!hours || hours <= 0) return;
    const workDate = document.getElementById("overtime-work-date").value;
    if (!workDate) return;
    plannedOvertime.push({ workDate, payday: paydayForWorkDate(settings, workDate), hours });
    document.getElementById("overtime-hours").value = "";
    showEverything();
  }
  const removeOvertimeTarget = event.target.closest("[data-remove-overtime]");
  if (removeOvertimeTarget) {
    plannedOvertime.splice(Number(removeOvertimeTarget.dataset.removeOvertime), 1);
    showEverything();
  }
});

// ---- Hold a bill or subscription to edit it. Changes go straight into your settings, so the forecast, matching and totals follow.
// The next 8 months (plus the item's own start month if it is further out), for the "Starts in" chips.
function startMonthChoices(currentStartMonth) {
  const thisMonth = todayText().slice(0, 7);
  const months = [1, 2, 3, 4, 5, 6, 7, 8].map((offset) => new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7));
  return currentStartMonth && !months.includes(currentStartMonth) && currentStartMonth > thisMonth ? [...months, currentStartMonth] : months;
}

// Bank charges near a bill's day that no bill has claimed yet (this month and last), so a bill that lost its words can pick its charge.
function nearbyChargesHtml(settings, source, daysText) {
  const day = Number(String(daysText).split(/[ ,]+/)[0]);
  if (!(day >= 1 && day <= 31)) return "";
  const store = loadTransactionStore();
  const claimed = matchBills(settings, store, loadBillMarks(), todayText()).billCharges;
  const thisMonth = todayText().slice(0, 7);
  const dueDates = [thisMonth, monthBefore(thisMonth)].map((yearMonth) => dueDateInMonth(yearMonth, day));
  const wantsCard = source === "sub";
  const nearby = Object.values(store.transactions).filter((charge) => {
    const account = store.accounts[charge.account_id];
    if (!account || charge.amount <= 0 || charge.pending || claimed[charge.transaction_id] || (account.type === "depository") === wantsCard) return false;
    if (typeof isCardPayment === "function" && (isCardPayment(charge) || isSavingsMove(charge))) return false;
    return dueDates.some((dueDate) => Math.abs(dayNumber(charge.date) - dayNumber(dueDate)) <= BILL_DATE_WINDOW_DAYS);
  }).sort((first, second) => second.date.localeCompare(first.date)).slice(0, 5);
  if (!nearby.length) return "";
  return `<div class="bill-sheet-note">Is one of these its charge? Tap it to fill in the words.</div><div class="bill-sheet-track is-charges" role="group" aria-label="Charges near this day">${nearby.map((charge) =>
    `<button class="bill-sheet-chip" data-pick-charge="${escapeHtml(charge.transaction_id)}" data-charge-words="${escapeHtml(autoTellingWords(charge).join(", "))}" aria-pressed="false"><b>${escapeHtml(merchantName(charge))}</b><span>${new Date(charge.date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} \u00b7 ${formatMoney(charge.amount)}</span></button>`).join("")}</div>`;
}

// ---- The Bills edit sheet: the name and amount up top, one friendly line (day and card), then short rows that open in place.
const CHEVRON_SVG = '<svg class="bill-sheet-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>';
const PENCIL_SVG = '<svg class="bill-sheet-pencil" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg>';

// A part that opens under its button. "inert" keeps a closed part away from taps and screen readers.
function billSheetPanel(key, content) {
  return `<div class="bill-sheet-panel" data-panel="${key}" inert><div><div class="bill-sheet-panel-inside">${content}</div></div></div>`;
}

function billSheetRow(key, title, content) {
  return `<div class="bill-sheet-item"><button class="bill-sheet-row" data-open-panel="${key}" aria-expanded="false"><span>${title}</span><b data-summary="${key}"></b>${CHEVRON_SVG}</button>${billSheetPanel(key, content)}</div>`;
}

// A row of choices with one highlight that glides to the chosen one. choices: [value, drawn html, spoken label].
function billSheetTrack(field, label, choices, extraClass = "") {
  return `<div class="bill-sheet-track ${extraClass}" role="group" aria-label="${label}"><i class="bill-sheet-thumb" aria-hidden="true"></i>${choices.map(([value, html, spokenLabel]) =>
    `<button data-choose="${field}" data-value="${escapeHtml(value)}" aria-label="${escapeHtml(spokenLabel)}" aria-pressed="false">${html}</button>`).join("")}</div>`;
}

const dayWithEnding = (day) => day + ordinalEnding(day);
const threeLetterMonth = (yearMonth) => monthLabel(yearMonth).slice(0, 3);

function editBillItem(source, index) {
  const settings = loadSettings();
  if (!settings) return;
  const original = (source === "bill" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards)[index];
  if (!original) return;
  const refillDays = original.assumed_days_of_month || null;
  const payerKeys = [...(refillDays ? [] : ["checking"]), ...Object.keys(settings.credit_cards)];
  const startingTab = original.is_expense === false ? "subscriptions" : (EXPENSE_ITEM_NAMES.includes(original.name) || original.is_expense ? "expenses" : "subscriptions");
  const thisMonth = todayText().slice(0, 7);
  // Exact amounts you already know for a month (an electric bill you got early). Kept for this month and later only.
  const knownAmounts = Object.fromEntries(Object.entries(original.known_amounts || {}).filter(([month]) => month >= thisMonth));
  const knownMonths = [0, 1, 2].map((offset) => new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 1 + offset, 1)).toISOString().slice(0, 7));
  const edited = {
    name: original.name, amount: String(original.amount ?? ""), days: refillDays ? [...refillDays] : [original.day_of_month].filter(Boolean),
    words: (original.charge_text_contains || []).join(", "), payer: source === "bill" ? "checking" : original.card, tab: startingTab,
    often: original.only_months || original.every_days ? "some" : "", startMonth: original.first_month || "", knownMonth: knownMonths.find((month) => knownAmounts[month]) || knownMonths[0],
  };
  const oftenWords = original.every_days ? (original.every_days === 7 ? "Every week" : "Every 2 weeks") : original.only_months ? reviewMonthNames(original.only_months) : "";
  const typedAmount = (text) => parseFloat(String(text).replace(/[$,]/g, ""));
  const nudgeStep = typedAmount(edited.amount) >= 100 ? 5 : 1;
  const store = loadTransactionStore();
  const logo = logoBadgeHtml(original.name, billLogosByName(store, matchBills(settings, store, loadBillMarks(), todayText()))[original.name]);

  const everyDay = Array.from({ length: 31 }, (_, position) => String(position + 1));
  const daysPanel = `${refillDays ? '<div class="bill-sheet-note">Tap each day it usually refills.</div>' : ""}${billSheetTrack("day", "Day of the month", everyDay.map((day) => [day, day, "The " + dayWithEnding(Number(day))]), refillDays ? "is-days is-many" : "is-days")}`;
  const payerPanel = billSheetTrack("payer", "Paid from", payerKeys.map((key) => [key, `<i class="bill-sheet-dot" style="--dot:${payerColor(settings, key)}"></i>${escapeHtml(payerName(settings, key))}`, payerName(settings, key)]));
  const startPanel = `${billSheetTrack("start", "Starts in", [["", "Now", "Already started"], ...startMonthChoices(original.first_month).map((month) => [month, threeLetterMonth(month), monthLabel(month)])])}<div class="bill-sheet-note">Not counted before it starts.</div>`;
  const knownPanel = `${billSheetTrack("known", "Which month", knownMonths.map((month) => [month, monthLabel(month).split(" ")[0], monthLabel(month)]), "is-segment")}
    <div class="bill-sheet-entry"><input id="edit-bill-known" inputmode="decimal" enterkeyhint="done" autocomplete="off"><button data-known-clear>Use usual</button></div><div class="bill-sheet-note">Already know the bill? Used for that month only.</div>`;
  const bankPanel = `<input id="edit-bill-words" autocomplete="off" autocapitalize="none" enterkeyhint="done" aria-label="Shows on the bank as"><div class="bill-sheet-note">Words the bank uses, with commas between.</div><div data-nearby-charges></div>`;

  const cover = document.createElement("div");
  cover.className = "date-cover category-picker bill-sheet";
  cover.innerHTML = `<div class="date-box" role="dialog" aria-modal="true" aria-label="Edit ${escapeHtml(original.name)}"><div class="tool-scroll">
      <div class="bill-sheet-hero">
        <div class="bill-sheet-badge" aria-hidden="true">${escapeHtml(logoInitial(original.name))}${logo}</div>
        <label class="bill-sheet-name"><input id="edit-bill-name" aria-label="Name" autocomplete="off" enterkeyhint="done">${PENCIL_SVG}</label>
        <div class="bill-sheet-amount">
          <button data-nudge="-1" aria-label="Take off $${nudgeStep}">\u2212</button>
          <label><span class="bill-sheet-amount-shown" aria-hidden="true"></span><span class="bill-sheet-amount-typing">$<input id="edit-bill-amount" aria-label="Amount in dollars" inputmode="decimal" autocomplete="off" enterkeyhint="done"></span></label>
          <button data-nudge="1" aria-label="Add $${nudgeStep}">+</button>
        </div>
        <div class="bill-sheet-caption"></div>
        <div class="bill-sheet-line"><button data-open-panel="when" aria-expanded="false"><b data-summary="when"></b>${CHEVRON_SVG}</button><button data-open-panel="payer" aria-expanded="false"><i class="bill-sheet-dot"></i><b data-summary="payer"></b>${CHEVRON_SVG}</button></div>
        ${billSheetPanel("when", daysPanel)}${billSheetPanel("payer", payerPanel)}
      </div>
      <div class="bill-sheet-list">
        <div class="bill-sheet-item bill-sheet-row is-plain"><span>Shows under</span>${billSheetTrack("tab", "Shows under", [["subscriptions", "Subscriptions", "Subscriptions"], ["expenses", "Expenses", "Expenses"]], "is-segment")}</div>
        ${oftenWords ? `<div class="bill-sheet-item bill-sheet-row is-plain"><span>How often</span>${billSheetTrack("often", "How often", [["some", oftenWords, oftenWords], ["", "Monthly", "Every month"]], "is-segment")}</div>` : ""}
        ${refillDays ? "" : billSheetRow("start", "Starts", startPanel) + (original.every_days ? "" : billSheetRow("known", "One month only", knownPanel)) + billSheetRow("bank", "Bank matching", bankPanel)}
      </div></div>
    <div class="bill-sheet-actions"><div class="bill-sheet-error" role="alert"></div><button class="bill-sheet-save" data-edit-save>Save</button><button class="bill-sheet-cancel" data-edit-cancel>Cancel</button></div></div>`;
  const find = (selector) => cover.querySelector(selector);
  const nameInput = find("#edit-bill-name"), amountInput = find("#edit-bill-amount"), knownInput = find("#edit-bill-known"), wordsInput = find("#edit-bill-words");

  const summaries = () => {
    const { days, payer, startMonth } = edited;
    const knownList = Object.keys(knownAmounts).sort();
    const typedWords = wordsFromText(edited.words), matchWords = typedWords.length ? typedWords : nameWords(edited.name);
    return {
      when: original.every_days && edited.often ? oftenWords : !days.length ? "Pick a day" : days.length > 3 ? `${days.length} days a month` : `The ${days.map(dayWithEnding).join(", ")}`,
      payer: payer === "checking" || settings.credit_cards[payer] ? payerName(settings, payer) : "Pick a card",
      start: startMonth > thisMonth ? monthLabel(startMonth) : "Already started",
      known: !knownList.length ? "Usual amount" : knownList.length === 1 ? `${formatMoney(knownAmounts[knownList[0]])} in ${threeLetterMonth(knownList[0])}` : `${knownList.length} months set`,
      bank: matchWords.length ? `Matches \u201c${matchWords.join(", ")}\u201d` : "Add words",
    };
  };
  const isChosen = (field, value) => ({
    day: edited.days.includes(Number(value)), payer: edited.payer === value, tab: edited.tab === value, known: edited.knownMonth === value, often: edited.often === value,
    start: value === (edited.startMonth > thisMonth ? edited.startMonth : ""),
  })[field];
  // Only touches what changed, so the small "pop" plays on the changed part alone.
  const drawInto = (element, html) => { if (element.dataset.drawn !== html) { element.dataset.drawn = html; element.innerHTML = `<span class="bill-sheet-pop">${html}</span>`; } };
  const slideThumbs = () => {
    for (const thumb of cover.querySelectorAll(".bill-sheet-thumb")) {
      const chosen = thumb.parentElement.querySelector(".is-on");
      thumb.style.opacity = chosen ? "1" : "0";
      if (chosen) { thumb.style.width = chosen.offsetWidth + "px"; thumb.style.transform = `translateX(${chosen.offsetLeft}px)`; }
    }
  };
  const centerChosen = (track, behavior) => {
    const chosen = track && track.querySelector(".is-on");
    if (chosen) track.scrollTo({ left: chosen.offsetLeft - (track.clientWidth - chosen.offsetWidth) / 2, behavior });
  };
  const showEdited = () => {
    cover.style.setProperty("--sheet-accent", payerColor(settings, edited.payer));
    find(".bill-sheet-line .bill-sheet-dot").style.setProperty("--dot", payerColor(settings, edited.payer));
    const amount = typedAmount(edited.amount);
    drawInto(find(".bill-sheet-amount-shown"), amount > 0 ? moneyHtml(amount) : "$0");
    amountInput.style.width = Math.max(1, edited.amount.length) + "ch";
    nameInput.size = Math.max(4, edited.name.length);
    find(".bill-sheet-caption").textContent = refillDays ? `each time, about ${edited.days.length}x a month` : edited.often ? (original.every_days ? oftenWords.toLowerCase() : `each time, in ${oftenWords}`) : edited.payer === "checking" ? "paid monthly" : "charged monthly";
    for (const [key, summary] of Object.entries(summaries())) { const place = find(`[data-summary="${key}"]`); if (place) drawInto(place, escapeHtml(summary)); }
    for (const button of cover.querySelectorAll("[data-choose], [data-pick-charge]")) {
      const chosen = button.dataset.choose ? isChosen(button.dataset.choose, button.dataset.value) : Boolean(edited.words) && button.dataset.chargeWords === edited.words;
      button.classList.toggle("is-on", chosen);
      button.setAttribute("aria-pressed", String(chosen));
    }
    if (knownInput) {
      const monthName = monthLabel(edited.knownMonth).split(" ")[0];
      knownInput.placeholder = `Usual ${formatMoney(amount || 0)}`;
      knownInput.setAttribute("aria-label", `Exact amount for ${monthName}`);
      find("[data-known-clear]").hidden = !knownAmounts[edited.knownMonth];
      wordsInput.placeholder = nameWords(edited.name).join(", ") || "words from the charge";
    }
    slideThumbs();
  };
  const showKnownMonth = () => { if (knownInput) knownInput.value = knownAmounts[edited.knownMonth] ?? ""; };
  // One part open at a time; tapping the open one closes it.
  const openPanel = (keyToOpen) => {
    for (const panel of cover.querySelectorAll(".bill-sheet-panel")) {
      const key = panel.dataset.panel, isOpen = key === keyToOpen;
      if (isOpen && key === "bank") { find("[data-nearby-charges]").innerHTML = nearbyChargesHtml(settings, source, edited.days.join(", ")); showEdited(); }
      panel.classList.toggle("is-open", isOpen);
      panel.inert = !isOpen;
      find(`[data-open-panel="${key}"]`).setAttribute("aria-expanded", String(isOpen));
      if (isOpen) { centerChosen(panel.querySelector(".bill-sheet-track"), "instant"); setTimeout(() => panel.scrollIntoView({ block: "nearest", behavior: "auto" }), 300); }
    }
  };
  const choose = (field, value) => {
    if (field === "day") {
      const day = Number(value);
      if (original.every_days) edited.often = ""; // a day of the month means monthly
      edited.days = !refillDays ? [day] : edited.days.includes(day) ? edited.days.filter((other) => other !== day) : [...edited.days, day].sort((first, second) => first - second);
    } else edited[{ payer: "payer", tab: "tab", start: "startMonth", known: "knownMonth", often: "often" }[field]] = value;
    if (field === "known") showKnownMonth();
  };
  const save = () => {
    const name = edited.name.trim(), amount = typedAmount(edited.amount), { days, payer, tab } = edited;
    const daysOk = days.length > 0 && days.every((day) => Number.isInteger(day) && day >= 1 && day <= 31);
    const errorText = !name ? "Give it a name." : !(amount > 0) ? "Amount needs to be more than 0." : !daysOk ? "Pick a day of the month." : "";
    find(".bill-sheet-error").textContent = errorText;
    if (errorText) { if (name && amount > 0) openPanel("when"); return; }
    applyBillEdit(settings, source, index, { name, amount, days, payer, knownAmounts: refillDays ? null : knownAmounts, words: refillDays ? null : wordsFromText(edited.words), expenseChoice: tab === startingTab ? undefined : tab === "expenses", firstMonth: refillDays ? undefined : edited.startMonth });
    if (oftenWords && !edited.often) for (const list of [settings.monthly_bills_paid_from_checking, settings.subscriptions_charged_to_cards]) for (const item of list) if (item.name === name) { delete item.only_months; delete item.every_days; delete item.counted_from; }
    saveSettings(settings);
    cover.remove();
    showEverything();
    const knownCount = Object.keys(knownAmounts).length;
    if (tab !== startingTab) { showToast(`${name} moved to ${tab === "expenses" ? "Expenses" : "Subscriptions"}.`); return; }
    showToast(knownCount && !refillDays ? `${name} saved, with ${knownCount === 1 ? "a known amount" : knownCount + " known amounts"}.` : `${name} saved.`);
  };

  cover.addEventListener("input", (event) => {
    if (event.target === nameInput) edited.name = nameInput.value;
    if (event.target === amountInput) edited.amount = amountInput.value;
    if (event.target === wordsInput) edited.words = wordsInput.value;
    if (event.target === knownInput) {
      const knownValue = typedAmount(knownInput.value);
      if (knownValue > 0) knownAmounts[edited.knownMonth] = Math.round(knownValue * 100) / 100; else delete knownAmounts[edited.knownMonth];
    }
    find(".bill-sheet-error").textContent = "";
    showEdited();
  });
  cover.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.matches("input")) event.target.blur(); });
  amountInput.addEventListener("focus", () => amountInput.select());
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-edit-cancel]")) { cover.remove(); return; }
    if (event.target.closest("[data-edit-save]")) { save(); return; }
    const panelButton = event.target.closest("[data-open-panel]");
    if (panelButton) { openPanel(panelButton.getAttribute("aria-expanded") === "true" ? null : panelButton.dataset.openPanel); return; }
    const nudgeButton = event.target.closest("[data-nudge]");
    const nudgedAmount = nudgeButton && Math.round(((typedAmount(edited.amount) || 0) + Number(nudgeButton.dataset.nudge) * nudgeStep) * 100) / 100;
    if (nudgedAmount > 0) { edited.amount = String(nudgedAmount); amountInput.value = edited.amount; }
    const choiceButton = event.target.closest("[data-choose]");
    if (choiceButton) choose(choiceButton.dataset.choose, choiceButton.dataset.value);
    const pickedCharge = event.target.closest("[data-pick-charge]");
    if (pickedCharge) { edited.words = wordsInput.value = pickedCharge.dataset.chargeWords; showToast("Words filled in. Tap Save."); }
    if (event.target.closest("[data-known-clear]")) {
      delete knownAmounts[edited.knownMonth];
      showKnownMonth();
      showToast(`${monthLabel(edited.knownMonth).split(" ")[0]} goes back to the usual amount.`);
    }
    if (!nudgeButton && !choiceButton && !pickedCharge && !event.target.closest("[data-known-clear]")) return;
    find(".bill-sheet-error").textContent = "";
    showEdited();
    if (choiceButton) centerChosen(choiceButton.parentElement, "auto");
  });

  nameInput.value = edited.name;
  amountInput.value = edited.amount;
  if (wordsInput) wordsInput.value = edited.words;
  showKnownMonth();
  document.body.appendChild(cover);
  showEdited();
  cover.offsetWidth; // place the highlights first, then let them glide
  cover.classList.add("is-ready");
  new ResizeObserver(slideThumbs).observe(find(".bill-sheet-list")); // turning the phone
}

// Writes the edit into settings. Keeps the match words so renaming does not break matching, keeps expenses on the Expenses tab,
// and moves the item between the checking bills and card subscriptions when "paid from" crosses over.
function applyBillEdit(settings, source, index, { name, amount, days, payer, knownAmounts, words, expenseChoice, firstMonth }) {
  const sourceList = source === "bill" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards;
  const original = sourceList[index];
  const updated = { ...original, name, amount };
  if (knownAmounts) { if (Object.keys(knownAmounts).length) updated.known_amounts = { ...knownAmounts }; else delete updated.known_amounts; }
  if (name !== original.name && !(original.charge_text_contains && original.charge_text_contains.length) && nameWords(original.name).length) updated.charge_text_contains = nameWords(original.name);
  if (words) { if (words.length) updated.charge_text_contains = words; else delete updated.charge_text_contains; }
  if (EXPENSE_ITEM_NAMES.includes(original.name)) updated.is_expense = true;
  if (firstMonth !== undefined) { if (firstMonth) updated.first_month = firstMonth; else delete updated.first_month; }
  if (expenseChoice !== undefined) updated.is_expense = expenseChoice; // moved by hand: true = Expenses, false = Subscriptions
  if (original.assumed_days_of_month) updated.assumed_days_of_month = days; else updated.day_of_month = days[0];
  if (source === "bill" && payer === "checking") { sourceList[index] = updated; return; }
  if (source === "sub" && payer !== "checking") { updated.card = payer; sourceList[index] = updated; return; }
  sourceList.splice(index, 1);
  if (source === "bill") {
    const { amount_changes_every_month, is_estimate, ...rest } = updated;
    settings.subscriptions_charged_to_cards.push({ ...rest, card: payer });
  } else {
    const { card, ...rest } = updated;
    settings.monthly_bills_paid_from_checking.push(rest);
  }
}

// Bills tab: swipe a bill or subscription to delete it. Points: swipe a card's points to hide them, the button brings them back.
document.addEventListener("click", async (event) => {
  const removeBillButton = event.target.closest("[data-remove-bill-item]");
  const removePointsButton = event.target.closest("[data-remove-points]");
  const removeOtherPointsButton = event.target.closest("[data-remove-other-points]");
  if (removeOtherPointsButton) {
    const settings = loadSettings();
    const [removed] = settings.other_points.splice(Number(removeOtherPointsButton.dataset.removeOtherPoints), 1);
    saveSettings(settings);
    showRewardsPage(settings);
    showToast(`${removed.name} removed.`);
    return;
  }
  const showPointsButton = event.target.closest("[data-show-points]");
  if (!removeBillButton && !removePointsButton && !showPointsButton) return;
  event.preventDefault();
  const settings = loadSettings();
  if (!settings) return;
  if (removeBillButton) {
    const [source, index] = removeBillButton.dataset.removeBillItem.split(":");
    const list = source === "bill" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards;
    const item = list[Number(index)];
    if (!item) return;
    // Stopping keeps every past month as it was (spending, bills seen, history); deleting takes the item out of all of them.
    const howToRemove = item.last_month ? "delete" : await askChoice(`Remove ${item.name}?`, [
      { title: "Stop from next month", detail: "Keeps this month and every past month", value: "stop", wide: true, icon: "&#9193;", tint: "#fbbf24" },
      { title: "Delete completely", detail: "Takes it out of every month", value: "delete", wide: true, icon: "&#128465;", tint: "#f87171" }], "category-picker");
    if (!howToRemove) return;
    if (howToRemove === "stop") {
      item.last_month = todayText().slice(0, 7);
      saveSettings(settings);
      showEverything();
      showToast(`${item.name} stops after ${monthLabel(item.last_month).split(" ")[0]}. Past months stay.`);
      return;
    }
    list.splice(Number(index), 1);
    saveSettings(settings);
    showEverything();
    showToast(`${item.name} deleted.`);
    return;
  }
  if (removePointsButton) {
    const cardKey = removePointsButton.dataset.removePoints;
    settings.rewards[cardKey].hidden = true;
    saveSettings(settings);
    showRewardsPage(settings);
    showToast(`${settings.credit_cards[cardKey].display_name} points hidden.`);
    return;
  }
  const hiddenChoices = Object.entries(settings.credit_cards).filter(([cardKey]) => settings.rewards[cardKey].hidden)
    .map(([cardKey, card]) => ({ title: card.display_name, detail: settings.rewards[cardKey].program || "", value: cardKey, color: REWARD_COLORS[Object.keys(settings.credit_cards).indexOf(cardKey) % REWARD_COLORS.length] }));
  const picked = await askChoice("Show points for which card?", hiddenChoices, "category-picker");
  if (!picked) return;
  delete settings.rewards[picked].hidden;
  saveSettings(settings);
  showRewardsPage(settings);
  showToast(`${settings.credit_cards[picked].display_name} points shown.`);
});
