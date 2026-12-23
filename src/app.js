const STORAGE_KEY = "finance_os_settings";
const MINIMUM_ADVICE_DAYS = 60;
// How far ahead Home's savings transfer advice looks (hold the advice to change it; 60 days unless you pick another).
function transferAdviceDays(settings) {
  return [30, 45, 60, 90, 120].includes(settings.transfer_advice_days) ? settings.transfer_advice_days : MINIMUM_ADVICE_DAYS;
}
// "open" = look ahead until the soonest open statement is due, instead of a fixed number of days.
function transferAdviceLooksToOpenDue(settings) {
  return settings.transfer_advice_days === "open" && Boolean(nextOpenStatementDue(settings));
}
// How many days the Home advice looks ahead.
function transferAdviceHorizon(settings) {
  return transferAdviceLooksToOpenDue(settings)
    ? Math.max(1, daysBetween(settings.starting_balances.as_of_date, nextOpenStatementDue(settings).date))
    : transferAdviceDays(settings);
}

function formatMoney(amount) {
  if (Math.abs(amount) < 0.005) amount = 0; // never "-$0.00"
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// A money amount with smaller cents, for the big numbers on Home: "$2,122" reads first, ".51" sits quietly beside it.
function moneyHtml(amount) {
  const text = formatMoney(amount);
  const dotPosition = text.lastIndexOf(".");
  return dotPosition < 0 ? text : `${text.slice(0, dotPosition)}<span class="cents">${text.slice(dotPosition)}</span>`;
}

function formatDate(dateText) {
  return new Date(dateText + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function daysBetween(fromDateText, toDateText) {
  return Math.round((new Date(toDateText) - new Date(fromDateText)) / 86400000);
}

function todayText() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const DAMAGED_SETTINGS_KEY = "finance_settings_damaged_copy"; // a copy of unreadable saved settings, kept so nothing is lost

function loadSettings() {
  const savedText = localStorage.getItem(STORAGE_KEY);
  if (!savedText) return null;
  try {
    const upgrade = upgradeSettings(JSON.parse(savedText));
    if (upgrade.changed) localStorage.setItem(STORAGE_KEY, JSON.stringify(upgrade.settings));
    return addMissingExtraSettings(upgrade.settings);
  } catch (error) {
    // Unreadable (for example cut short by a full phone): keep a copy, then start like a fresh phone instead of a blank screen.
    try { localStorage.setItem(DAMAGED_SETTINGS_KEY, savedText); } catch (copyError) { /* nothing more to do */ }
    return null;
  }
}

// Returns false when the phone's storage is full, so an edit is never lost without a word.
function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    if (typeof scheduleSyncPush === "function") scheduleSyncPush();
    return true;
  } catch (error) {
    if (typeof showToast === "function") showToast("Not saved: this phone's storage for the app is full.");
    return false;
  }
}

// The four balances, each with a green or red triangle for the change since the last day the app saw.
// One snapshot per day is kept on the phone (the last 14 days), so the change compares with the day before today.
const BALANCE_SNAPSHOTS_KEY = "finance_balance_snapshots";
function balanceChanges(currentBalances) {
  let snapshots = {};
  try { snapshots = JSON.parse(localStorage.getItem(BALANCE_SNAPSHOTS_KEY)) || {}; } catch (error) { snapshots = {}; }
  const today = todayText();
  const earlierDates = Object.keys(snapshots).filter((date) => date < today).sort();
  const compareDate = earlierDates[earlierDates.length - 1] || null;
  snapshots[today] = currentBalances;
  const keptDates = Object.keys(snapshots).sort().slice(-14);
  localStorage.setItem(BALANCE_SNAPSHOTS_KEY, JSON.stringify(Object.fromEntries(keptDates.map((date) => [date, snapshots[date]]))));
  return { previous: compareDate ? snapshots[compareDate] : null, sinceText: !compareDate ? "" : daysBetween(compareDate, today) === 1 ? "since yesterday" : `since ${shortMonthDay(compareDate)}` };
}

// Card payments to take off checking because the card shows them paid but checking does not list them yet
// (unclearedCardPaymentsFromChecking). One the bank's checking balance already fell by is not taken off again.
// The bank's own checking balance is kept per day on this phone (14 days) to see how far it fell.
const CHECKING_BANK_DAYS_KEY = "finance_checking_bank_days";
const LEFT_CARD_PAYMENTS_KEY = "finance_card_payments_left_checking";
function cardPaymentsStillHeld(store, settings, bankAccounts) {
  const checkingMask = (settings.account_masks || {}).checking;
  const { items } = unclearedCardPaymentsFromChecking(store, checkingMask, todayText());
  const checkingAccount = (bankAccounts || []).find((account) => account.type === "depository" && account.mask === checkingMask);
  const rawNow = checkingAccount ? checkingAccount.available ?? checkingAccount.current : null;
  const readJson = (key) => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (error) { return {}; } };
  const bankDays = readJson(CHECKING_BANK_DAYS_KEY);
  const leftBefore = readJson(LEFT_CARD_PAYMENTS_KEY);
  let beforeDate = Object.keys(bankDays).filter((date) => date < todayText()).sort().pop() || null;
  let rawBefore = beforeDate ? bankDays[beforeDate] : null;
  if (rawBefore === null) {
    // No bank balance kept yet: the last day's Home balance had the payments dated by then already taken off.
    const snapshots = readJson(BALANCE_SNAPSHOTS_KEY);
    beforeDate = Object.keys(snapshots).filter((date) => date < todayText()).sort().pop() || null;
    const before = beforeDate ? snapshots[beforeDate] : null;
    rawBefore = before && typeof before.checking === "number" ? before.checking - items.filter((payment) => payment.date <= beforeDate).reduce((sum, payment) => sum + payment.amount, 0) : null;
  }
  const leftNow = paymentsAlreadyLeftChecking(store, checkingMask, items.filter((payment) => !leftBefore[payment.transaction_id]), rawNow, rawBefore, beforeDate);
  const stillHeld = items.filter((payment) => !leftBefore[payment.transaction_id] && !leftNow.includes(payment.transaction_id));
  localStorage.setItem(LEFT_CARD_PAYMENTS_KEY, JSON.stringify(Object.fromEntries(items.filter((payment) => !stillHeld.includes(payment)).map((payment) => [payment.transaction_id, payment.date]))));
  if (typeof rawNow === "number") {
    bankDays[todayText()] = rawNow;
    const keptDates = Object.keys(bankDays).sort().slice(-14);
    localStorage.setItem(CHECKING_BANK_DAYS_KEY, JSON.stringify(Object.fromEntries(keptDates.map((date) => [date, bankDays[date]]))));
  }
  return Math.round(stillHeld.reduce((sum, payment) => sum - payment.amount, 0) * 100) / 100;
}

// Checking bills that came due today or in the last few days and that the bank has not shown as a charge yet.
// The live checking balance often drops before the charge itself comes through, so any combination of these bills whose
// total equals how far checking fell since the last day this phone saw is treated as already paid; the rest are still owed.
function billsNotYetInBalance(settings, billsStillOwed) {
  if (billsStillOwed.length === 0) return billsStillOwed;
  let snapshots = {};
  try { snapshots = JSON.parse(localStorage.getItem(BALANCE_SNAPSHOTS_KEY)) || {}; } catch (error) { snapshots = {}; }
  const earlierDates = Object.keys(snapshots).filter((date) => date < todayText()).sort();
  const before = earlierDates.length ? snapshots[earlierDates[earlierDates.length - 1]] : null;
  if (!before || typeof before.checking !== "number") return billsStillOwed;
  const checkingDrop = Math.round((before.checking - settings.starting_balances.checking_balance) * 100) / 100;
  if (checkingDrop <= 0 || billsStillOwed.length > 12) return billsStillOwed;
  // Try every combination of the bills (a handful at most) and take the first one that adds up to the drop.
  for (let combination = 1; combination < (1 << billsStillOwed.length); combination += 1) {
    const paidOnes = billsStillOwed.filter((bill, position) => combination & (1 << position));
    const paidTotal = paidOnes.reduce((sum, bill) => sum + bill.amount, 0);
    if (Math.abs(paidTotal - checkingDrop) < 0.01) return billsStillOwed.filter((bill) => !paidOnes.includes(bill));
  }
  return billsStillOwed;
}

function changeLineHtml(now, before, sinceText) {
  if (now == null || before == null) return "";
  const change = Math.round((now - before) * 100) / 100;
  if (change === 0) return `<div class="balance-change">no change</div>`;
  return `<div class="balance-change ${change > 0 ? "change-up" : "change-down"}">${change > 0 ? "\u25b2" : "\u25bc"} ${formatMoney(Math.abs(change))}</div>`;
}

function showBalances(settings) {
  const { checking_balance, savings_balance } = settings.starting_balances;
  const current = { checking: checking_balance, savings: savings_balance, retirement: settings.retirement.balance, networth: netWorth(settings) };
  const { previous, sinceText } = balanceChanges(current);
  const change = (key) => previous ? changeLineHtml(current[key], previous[key], sinceText) : "";
  document.getElementById("balance-tiles").innerHTML = `<div class="horizon-grid">
    <div class="tile balance-tile balance-checking"><div class="small">Checking</div><div class="big-number">${moneyHtml(checking_balance)}</div>${change("checking")}</div>
    <div class="tile balance-tile balance-savings"><div class="small">Savings</div><div class="big-number">${settings.account_masks && settings.account_masks.savings ? moneyHtml(savings_balance) : editableNumber("starting_balances.savings_balance", "Savings balance", savings_balance, true)}</div>${change("savings")}</div>
    <div class="tile balance-tile balance-retirement"><div class="small">Retirement</div><div class="big-number">${settings.retirement.linked ? moneyHtml(settings.retirement.balance) : editableNumber("retirement.balance", "Retirement balance", settings.retirement.balance, true)}</div>${change("retirement")}</div>
    <div class="tile balance-tile balance-networth" data-open-networth role="button"><div class="small">Net worth &#8250;</div><div class="big-number">${moneyHtml(netWorth(settings))}</div>${change("networth")}</div></div>`;
}

// ---- Customize Home: the order of the blocks and which are hidden live in settings.home_layout.
const HOME_BLOCK_NAMES = { outlook: "Budget widget", transfer: "Checking status", balances: "Balances", changes: "Since yesterday", score: "Credit score", cards: "Credit cards", monthcal: "Financial forecast", calendar: "Next 40 days" }; // this order is the default Home order
// A saved layout ({ order, hidden }) checked against the known blocks; new blocks join at the end.
function blockLayoutOf(savedLayout, blockNames) {
  const layout = savedLayout || {};
  const savedOrder = (layout.order || []).filter((key) => blockNames[key]);
  return { order: [...savedOrder, ...Object.keys(blockNames).filter((key) => !savedOrder.includes(key))], hidden: (layout.hidden || []).filter((key) => blockNames[key]) };
}
function homeLayoutOf(settings) {
  const layout = blockLayoutOf(settings.home_layout, HOME_BLOCK_NAMES);
  const savedOrder = (settings.home_layout || {}).order || [];
  // Since yesterday is new: a saved Home order without it gets it right under Left to spend too.
  // Since yesterday always sits right under Balances.
  layout.order = layout.order.filter((key) => key !== "changes");
  layout.order.splice(layout.order.indexOf("balances") + 1, 0, "changes");
  // The month calendar is new: a saved Home order without it gets it right under Credit cards.
  if (!savedOrder.includes("monthcal")) {
    layout.order = layout.order.filter((key) => key !== "monthcal");
    layout.order.splice(layout.order.indexOf("cards") + 1, 0, "monthcal");
  }
  return layout;
}

function applyHomeLayout(settings) {
  const container = document.getElementById("home-blocks");
  const layout = homeLayoutOf(settings);
  for (const key of layout.order) {
    const block = container.querySelector(`[data-home-block="${key}"]`);
    block.hidden = layout.hidden.includes(key);
    container.appendChild(block);
  }
  showHomeCalendar(settings);
}

// Icon and color for each Home block in the Customize sheet.
const HOME_BLOCK_LOOKS = { outlook: ["&#128181;", "#4ade80"], earned: ["&#128176;", "#34d399"], balances: ["&#128176;", "#5aa2ff"], score: ["&#128200;", "#a78bfa"], transfer: ["&#128202;", "#5aa2ff"], changes: ["&#128340;", "#f59e0b"], cards: ["&#128179;", "#fb923c"], monthcal: ["&#128197;", "#5aa2ff"], calendar: ["&#128467;&#65039;", "#f472b6"] };

// Customize Home: drag a row by its handle to move it, flip the switch to show or hide it. Changes apply right away.
function openCustomizeHome() {
  openCustomizeSheet({ pageName: "Home", layoutKey: "home_layout", blockNames: HOME_BLOCK_NAMES, blockLooks: HOME_BLOCK_LOOKS, applyLayout: applyHomeLayout });
}

// The Customize sheet shared by Home and Spending. The layout is saved in settings[layoutKey].
// layoutOf / saveTo let a caller keep its layout somewhere else (the menu keeps menu_order and hidden_tabs);
// lockedKeys have no switch (Home always stays in the menu).
function openCustomizeSheet({ pageName, layoutKey, blockNames, blockLooks, applyLayout, layoutOf, saveTo, lockedKeys = [], itemWord = "blocks", where = pageName }) {
  const settings = loadSettings();
  const layout = layoutOf ? layoutOf(settings) : layoutKey === "home_layout" ? homeLayoutOf(settings) : blockLayoutOf(settings[layoutKey], blockNames);
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor customize-sheet";
  const draw = () => {
    const shownCount = layout.order.filter((key) => !layout.hidden.includes(key)).length;
    cover.innerHTML = `<div class="date-box" style="--sheet-accent:var(--accent)"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--accent)">&#9881;&#65039;</span><span>Customize ${pageName}</span></div>
      <div class="customize-summary"><span>${shownCount} of ${layout.order.length} ${itemWord} shown</span><span>Drag &#8801; to move</span></div>
      <div class="customize-list">${layout.order.map((key, position) => {
        const isShown = !layout.hidden.includes(key);
        const [icon, color] = blockLooks[key] || ["&#9632;", "var(--accent)"];
        return `<div class="customize-row${isShown ? "" : " is-hidden"}" data-block-key="${key}" style="--block-color:${color}">
          <span class="customize-handle" aria-label="Drag to move">&#8801;</span>
          <span class="customize-icon">${icon}</span>
          <span class="customize-name"><b>${blockNames[key]}</b><span>${isShown ? `#${layout.order.slice(0, position + 1).filter((shownKey) => !layout.hidden.includes(shownKey)).length} in ${where}` : `Hidden from ${where}`}</span></span>
          ${lockedKeys.includes(key) ? `<span class="customize-locked">always on</span>` : `<button class="customize-switch${isShown ? " is-on" : ""}" data-toggle-block="${key}" role="switch" aria-checked="${isShown}" aria-label="Show ${blockNames[key]}"></button>`}</div>`;
      }).join("")}</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-customize-done><b>Done</b></button><button class="choice-button is-wide" data-customize-reset><b>Back to the usual order</b></button></div></div>`;
  };
  const saveLayout = () => { if (saveTo) saveTo(settings, layout); else settings[layoutKey] = { order: layout.order, hidden: layout.hidden }; saveSettings(settings); applyLayout(settings); };
  draw();
  cover.addEventListener("click", (event) => {
    const toggleButton = event.target.closest("[data-toggle-block]");
    if (toggleButton) {
      const key = toggleButton.dataset.toggleBlock;
      const willShow = layout.hidden.includes(key);
      layout.hidden = willShow ? layout.hidden.filter((hiddenKey) => hiddenKey !== key) : [...layout.hidden, key];
      toggleButton.classList.toggle("is-on", willShow); // let the switch slide before the sheet re-draws
      saveLayout();
      setTimeout(draw, 180);
      return;
    }
    if (event.target.closest("[data-customize-reset]")) {
      layout.order = Object.keys(blockNames); layout.hidden = [];
      saveLayout(); draw(); showToast(`${pageName} is back to the usual order.`); return;
    }
    if (event.target.closest("[data-customize-done]") || event.target === cover) { cover.remove(); showToast(`${pageName} layout saved.`); }
  });
  // Dragging: the held row follows the finger, the others slide out of its way, and letting go drops it there.
  let drag = null;
  cover.addEventListener("touchstart", (event) => {
    const handle = event.target.closest(".customize-handle");
    if (!handle) return;
    const row = handle.closest(".customize-row");
    const rows = [...cover.querySelectorAll(".customize-row")];
    const rowStep = rows.length > 1 ? rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top : row.offsetHeight;
    drag = { row, rows, startY: event.touches[0].clientY, fromIndex: rows.indexOf(row), toIndex: rows.indexOf(row), rowStep };
    row.classList.add("is-dragging");
    if (navigator.vibrate) navigator.vibrate(8);
  }, { passive: true });
  cover.addEventListener("touchmove", (event) => {
    if (!drag) return;
    event.preventDefault();
    const offset = event.touches[0].clientY - drag.startY;
    drag.row.style.transform = `translateY(${offset}px) scale(1.03)`;
    drag.toIndex = Math.max(0, Math.min(drag.rows.length - 1, drag.fromIndex + Math.round(offset / drag.rowStep)));
    drag.rows.forEach((other, index) => {
      if (other === drag.row) return;
      const shift = index > drag.fromIndex && index <= drag.toIndex ? -drag.rowStep : index < drag.fromIndex && index >= drag.toIndex ? drag.rowStep : 0;
      other.style.transform = shift ? `translateY(${shift}px)` : "";
    });
  }, { passive: false });
  const dropRow = () => {
    if (!drag) return;
    const { fromIndex, toIndex } = drag;
    drag = null;
    if (fromIndex !== toIndex) {
      const [moved] = layout.order.splice(fromIndex, 1);
      layout.order.splice(toIndex, 0, moved);
      saveLayout();
      if (navigator.vibrate) navigator.vibrate(8);
    }
    draw();
  };
  cover.addEventListener("touchend", dropRow);
  cover.addEventListener("touchcancel", dropRow);
  document.body.appendChild(cover);
}

document.getElementById("customize-home-button").addEventListener("click", openCustomizeHome);

function adviceDaysFor(settings, purchases) {
  let neededDays = MINIMUM_ADVICE_DAYS;
  for (const purchase of purchases) {
    const paymentDate = purchase.paid_with === "checking" ? purchase.date : dueDateForCharge(settings.credit_cards[purchase.paid_with], purchase.date);
    neededDays = Math.max(neededDays, daysBetween(settings.starting_balances.as_of_date, paymentDate) + 1);
  }
  return neededDays;
}

function transferSentence(settings, forecast) {
  const savingsBalance = settings.starting_balances.savings_balance;
  const sentence = `Move ${formatMoney(forecast.savings_transfer_needed)} from savings by ${formatDate(forecast.savings_transfer_by_date)}`;
  return forecast.savings_transfer_needed > savingsBalance
    ? `${sentence}. Savings only has ${formatMoney(savingsBalance)}, so you are ${formatMoney(forecast.savings_transfer_needed - savingsBalance)} short`
    : sentence;
}

// The soonest due date of a card's open statement (what has not closed yet), with that card's name.
// Everything before it is already settled, so a forecast up to that day is the one the app can fully trust.
function nextOpenStatementDue(settings) {
  const today = settings.starting_balances.as_of_date;
  const dues = [];
  for (const card of Object.values(settings.credit_cards)) {
    for (const statement of card.balances_by_statement || []) {
      if (statement.still_accumulating && statement.due_date && statement.due_date > today) dues.push({ date: statement.due_date, name: card.display_name });
    }
  }
  dues.sort((first, second) => first.date.localeCompare(second.date));
  return dues[0] || null;
}

// The checking forecast card: the transfer verdict up top (hold it to edit the floor and look-ahead), nothing folds.
function showTransferAdvice(settings, forecast, chartForecast) {
  const box = document.getElementById("transfer-advice");
  const floor = formatMoney(settings.minimum_checking_floor);
  const needsTransfer = forecast.savings_transfer_needed > 0;
  const openDue = transferAdviceLooksToOpenDue(settings) ? nextOpenStatementDue(settings) : null;
  const reach = openDue ? `until ${shortMonthDay(openDue.date)}` : `for ${forecast.days.length} days`;
  const summary = needsTransfer
    ? `<b>${transferSentence(settings, forecast)}</b><div class="small">Dips under ${floor} on ${formatDate(forecast.lowest_balance_date)}.</div>`
    : `<b>No transfer needed</b><div class="small">Stays above ${floor} ${reach}.</div>`;
  box.innerHTML = `<div class="tile forecast-card ${needsTransfer ? "status-bad" : "status-good"}">
    <div class="status-row" data-item-hold="transfer:0"><span class="status-icon">${needsTransfer ? "!" : "&#10003;"}</span>
      <div>${summary}</div></div></div>`;
}

// The biggest planned payment between the last money in and the lowest day: the reason checking dips.
function lowPointCause(days, lowestDate) {
  const lowestPosition = days.findIndex((day) => day.date === lowestDate);
  let biggest = null;
  for (let position = lowestPosition; position >= 0; position -= 1) {
    const events = days[position].events || [];
    for (const event of events) if (event.amount < 0 && !event.is_estimate && (!biggest || event.amount < biggest.amount)) biggest = event;
    if (position < lowestPosition && events.some((event) => event.amount > 0)) break;
  }
  return biggest;
}

// One row like "Due   Dec 5 · 11d". Turns red or amber when the date is close.
function dateRow(label, dateText, today, redWithinDays, amberWithinDays) {
  const daysLeft = daysBetween(today, dateText);
  const colorClass = daysLeft <= redWithinDays ? "negative" : daysLeft <= amberWithinDays ? "amber" : "";
  return `<div class="date-row"><span>${label}</span><b class="${colorClass}">${shortMonthDay(dateText)}${daysLeft < 0 ? "" : " \u00b7 " + (daysLeft === 0 ? "today" : daysLeft + "d")}</b></div>`;
}

function showCards(settings) {
  const today = todayText();
  // Farthest statement close date first, closest last.
  // The statement stays open until its close day. Once the bank shows that statement as issued (even on the close day itself),
  // nothing more can be added to it, so the open cycle's close date moves to the following month.
  const closeDateOf = (card) => {
    const closeDate = nextStatementCloseDate(card, addDaysToDateText(today, -1));
    // Issued = the bank's closed statement closed on/after this date, or is due on the date that close date's statement is due.
    const bankAlreadyIssued = card.balances_by_statement.some((statement) => !statement.still_accumulating && (statement.statement_closed_on >= closeDate || statement.due_date === dueDateForCharge(card, closeDate)));
    return bankAlreadyIssued ? nextStatementCloseDate(card, addDaysToDateText(closeDate, 1)) : closeDate;
  };
  const cardsByCloseDate = Object.entries(settings.credit_cards).sort(([, first], [, second]) => closeDateOf(second).localeCompare(closeDateOf(first)));
  const html = cardsByCloseDate.map(([cardKey, card]) => {
    const closeDate = closeDateOf(card);
    const closed = card.balances_by_statement.filter((statement) => !statement.still_accumulating);
    const open = card.balances_by_statement.filter((statement) => statement.still_accumulating);
    // While the bank has not yet reported the statement that just closed, guess the split from charge dates.
    const store = loadTransactionStore();
    const guessedSplit = estimatedStatementSplit(card, store, accountIdForCard(store, settings, cardKey), today);
    const closedTotal = guessedSplit ? guessedSplit.closedAmount : closed.reduce((sum, statement) => sum + statement.amount, 0);
    const openTotal = guessedSplit ? guessedSplit.openAmount : open.reduce((sum, statement) => sum + statement.amount, 0); // the open statement already includes pending charges
    const closedDueRow = guessedSplit ? dateRow("Due", dueDateForCharge(card, guessedSplit.closeDate), today, 7, 14)
      : closed.length ? dateRow("Due", closed[0].due_date, today, 7, 14) : `<div class="date-row"><span>Nothing due</span></div>`;
    const openDueRow = open.length ? dateRow("Due", open[0].due_date, today, -1, -1) : "";
    return `<div class="tile card-tile"><div class="tile-row card-tile-head"><span class="card-tile-name"><span class="mini-card-chip"></span>${escapeHtml(card.display_name)}</span></div>
      <div class="statement-pair">
        <div class="statement-panel closed-panel"><div class="stat-label">CLOSED</div><div class="big-number">${moneyHtml(closedTotal)}</div>${closedDueRow}</div>
        <div class="statement-panel open-panel"><div class="stat-label">OPEN</div><div class="big-number">${moneyHtml(openTotal)}</div>
          ${dateRow("Closes", closeDate, today, -1, 7)}${openDueRow}</div></div></div>`;
  });
  document.getElementById("card-list").innerHTML = html.join("");
}

// One line of the timeline: an icon, the label (with a card's open or closed tag) and the amount.
// Today's balance line: the number the bank shows now. When bills from the last few days have not reached the bank yet,
// a tiny pill quietly shows where checking lands once they do.
function todayBalanceHtml(settings, forecast) {
  const onTheWay = forecast.today.events.some((event) => event.is_on_the_way);
  const shownNow = onTheWay ? settings.starting_balances.checking_balance : forecast.today.checking_balance;
  const landsAt = onTheWay ? `<span class="lands-pill" title="After the bills on their way">&#9719; ${formatMoney(forecast.today.checking_balance)}</span>` : "";
  return `<div class="timeline-balance small">${landsAt}balance <b>${formatMoney(shownNow)}</b></div>`;
}

function timelineEventHtml(event) {
  const isIncome = event.amount >= 0;
  const estimateTag = event.is_estimate ? " (est.)" : "";
  const icon = event.is_on_the_way ? `<span class="timeline-icon timeline-way" aria-label="On its way, not at the bank yet" title="On its way">&#9719;</span>` : `<span class="timeline-icon ${isIncome ? "timeline-in" : "timeline-out"}">${isIncome ? "&#8593;" : "&#8595;"}</span>`;
  return `<div class="timeline-event${event.is_on_the_way ? " is-on-the-way" : ""}">${icon}
    <span class="timeline-label">${event.label}${estimateTag}${event.card_state ? `<span class="pay-chip">${event.card_state}${event.days_until_close !== undefined ? ` \u00b7 ${event.days_until_close}d` : ""}</span>` : ""}</span><b class="${isIncome ? "positive" : "negative"}">${formatMoney(event.amount)}</b></div>`;
}

// A timeline: one row per day that has something happening, with the date on a rail, the events as lines and the day's ending balance.
function showCalendar(forecast, settings) {
  const dayBlocks = forecast.days.slice(0, 40).filter((day) => day.events.length > 0).map((day) => {
    const dateParts = new Date(day.date + "T00:00:00Z");
    const weekday = dateParts.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    const month = dateParts.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
    const eventLines = day.events.map(timelineEventHtml).join("");
    const belowFloor = day.checking_balance < settings.minimum_checking_floor;
    const dayNet = day.events.reduce((sum, event) => sum + event.amount, 0);
    return `<div class="timeline-day ${dayNet >= 0 ? "day-up" : "day-down"}${belowFloor ? " day-under-floor" : ""}"><div class="timeline-date"><span class="small">${weekday}</span><b>${dateParts.getUTCDate()}</b><span class="small">${month}</span></div>
      <div class="timeline-dot"></div>
      <div class="tile timeline-card">${eventLines}<div class="timeline-balance small">balance <b class="${belowFloor ? "negative" : ""}">${formatMoney(day.checking_balance)}</b></div></div></div>`;
  });
  // First row is today: the balance the bank shows now, plus any typed-in paycheck the balance already holds.
  const todayParts = new Date(settings.starting_balances.as_of_date + "T00:00:00Z");
  const depositsToday = payDeposits(loadTransactionStore(), settings, (transaction) => transaction.date === todayText() && isPaycheckSized(transaction, settings))
    .map((deposit) => `<div class="timeline-event"><span class="timeline-icon timeline-in">&#8593;</span><span class="timeline-label">Paycheck${deposit.pending ? " (pending)" : ""} \u00b7 already in your balance</span><b class="positive">${formatMoney(-deposit.amount)}</b></div>`).join("");
  const alreadyInBalance = depositsToday + expectedPaychecks(loadTransactionStore(), settings, todayText()).list.filter((entry) => entry.in_balance)
    .map((entry) => `<div class="timeline-event"><span class="timeline-icon timeline-in">&#8593;</span><span class="timeline-label">Paycheck (already in your balance)</span><b class="positive">${formatMoney(entry.amount)}</b></div>`).join("");
  const todayIsQuiet = !alreadyInBalance && forecast.today.events.length === 0;
  dayBlocks.unshift(`<div class="timeline-day"><div class="timeline-date"><span class="small">${todayParts.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}</span><b>${todayParts.getUTCDate()}</b><span class="small">${todayParts.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}</span></div>
      <div class="timeline-dot"></div>
      ${todayIsQuiet ? `<div class="tile today-hero"><div class="today-eyebrow">Today \u00b7 Checking</div><div class="today-number">${formatMoney(forecast.today.checking_balance)}</div><div class="small">Nothing scheduled today</div></div>`
        : `<div class="tile timeline-card"><div class="timeline-event"><span class="timeline-label">Today</span></div>${alreadyInBalance}${forecast.today.events.map(timelineEventHtml).join("")}${todayBalanceHtml(settings, forecast)}</div>`}</div>`);
  document.getElementById("calendar-list").innerHTML = `<div class="timeline">${dayBlocks.join("")}</div>`;
}

let whatIfPurchases = [];

function showWhatIf(settings) {
  const resultBox = document.getElementById("what-if-result");
  if (whatIfPurchases.length === 0) { resultBox.innerHTML = ""; return; }
  const lookAheadDays = adviceDaysFor(settings, whatIfPurchases);
  const whatIfForecast = buildForecast(settings, lookAheadDays, whatIfPurchases);
  const realForecast = buildForecast(settings, lookAheadDays);
  const purchaseRows = whatIfPurchases.map((purchase, position) => {
    const payerName = purchase.paid_with === "checking" ? "Checking" : settings.credit_cards[purchase.paid_with].display_name;
    const hours = workCost(purchase.amount, plannerPayRates(settings)).hours;
    return `<div class="wi-item swipe-item"><span><b>${escapeHtml(purchase.label)}</b><em>${shortMonthDay(purchase.date)} &middot; ${escapeHtml(payerName)}${hours !== null ? ` &middot; ${hours} hrs of work` : ""}</em></span>
      <b>${formatMoney(purchase.amount)}</b><button class="remove-link" data-whatif-remove data-position="${position}">remove</button></div>`;
  }).join("");
  const lowestChange = whatIfForecast.lowest_balance - realForecast.lowest_balance;
  const dipsUnderFloor = whatIfForecast.lowest_balance < settings.minimum_checking_floor;
  const verdict = whatIfForecast.savings_transfer_needed > 0 ? transferSentence(settings, whatIfForecast) : "Yes, you can";
  // One verdict card: a check or a warning, the answer, and one quiet line on the lowest checking day. Purchases sit under it.
  resultBox.innerHTML = `<div class="tile wi-result ${dipsUnderFloor ? "is-warn" : "is-good"}"><span class="wi-result-icon">${dipsUnderFloor ? "!" : "&#10003;"}</span>
    <div><b>${verdict}</b><span>Checking's lowest: <b>${formatMoney(whatIfForecast.lowest_balance)}</b> on ${shortMonthDay(whatIfForecast.lowest_balance_date)} &middot; ${lowestChange < 0 ? "&minus;" : "+"}${formatMoney(Math.abs(lowestChange))} vs now</span></div></div>
    <div class="tile wi-items no-swipe-parent">${purchaseRows}<div class="wi-items-hint">Swipe one away to take it back out.</div></div>`;
}

function fillWhatIfChoices(settings) {
  const choices = [`<option value="checking">Checking</option>`].concat(
    Object.entries(settings.credit_cards).map(([cardKey, card]) => `<option value="${cardKey}">${card.display_name}</option>`));
  const paidWithMenu = document.getElementById("what-if-paid-with");
  if (paidWithMenu.options.length === 0) paidWithMenu.innerHTML = choices.join("");
  document.getElementById("what-if-date").value ||= todayText();
  showWhatIfPicks(settings);
}

// Can I buy it?: the date chips and the pay-with pills mirror the date box and the hidden menu, so the add button reads them as before.
function showWhatIfPicks(settings) {
  const paidWith = document.getElementById("what-if-paid-with").value || "checking";
  const payers = [["checking", "Checking"], ...Object.entries(settings.credit_cards).map(([cardKey, card]) => [cardKey, card.display_name])];
  document.getElementById("what-if-payers").innerHTML = payers.map(([value, name]) => `<button class="${value === paidWith ? "is-on" : ""}" data-whatif-payer="${escapeHtml(value)}" aria-pressed="${value === paidWith}">${escapeHtml(name)}</button>`).join("");
  const date = document.getElementById("what-if-date").value;
  const payday = upcomingPaydays(settings, 1)[0];
  document.querySelectorAll("[data-whatif-when]").forEach((chip) => chip.classList.toggle("is-on", chip.dataset.whatifWhen === "today" ? date === todayText() : date === payday));
  document.querySelector(".wi-date").classList.toggle("is-on", date !== todayText() && date !== payday);
}
document.addEventListener("click", (event) => {
  const payer = event.target.closest("[data-whatif-payer]");
  const when = event.target.closest("[data-whatif-when]");
  if (!payer && !when) return;
  const settings = loadSettings();
  if (payer) document.getElementById("what-if-paid-with").value = payer.dataset.whatifPayer;
  if (when) document.getElementById("what-if-date").value = when.dataset.whatifWhen === "today" ? todayText() : upcomingPaydays(settings, 1)[0] || todayText();
  showWhatIfPicks(settings);
});
document.getElementById("what-if-date").addEventListener("change", () => showWhatIfPicks(loadSettings()));

// "Updated 5 min ago" under the Home title, or the balance date if nothing has refreshed yet.
function minutesAgoText(minutes) {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${Math.floor(minutes)} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
}

function showStatusLine(settings = loadSettings()) {
  if (!settings) return;
  const lastRefresh = Number(localStorage.getItem("finance_last_refresh_ms") || 0);
  document.getElementById("data-status").textContent = lastRefresh
    ? `Updated ${minutesAgoText((Date.now() - lastRefresh) / 60000)}`
    : `Bank balances as of ${formatDate(settings.starting_balances.as_of_date)}`;
  // Old bank numbers: amber after a day, and a banner with a refresh button after three days.
  const hoursOld = lastRefresh ? (Date.now() - lastRefresh) / 3600000 : 0;
  const isLinked = hasRelay() && lastRefresh > 0;
  document.getElementById("data-status").classList.toggle("is-stale", isLinked && hoursOld >= 24);
  const banner = document.getElementById("stale-banner");
  banner.hidden = !(isLinked && hoursOld >= 72);
  if (!banner.hidden) banner.innerHTML = `<div class="tile stale-banner"><span>Bank numbers are ${Math.floor(hoursOld / 24)} days old, so the forecast may be off.</span><button data-stale-refresh>Refresh</button></div>`;
}
document.addEventListener("click", (event) => { if (event.target.closest("[data-stale-refresh]")) refreshFromBank(); });
document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-open-since-yesterday]")) return;
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker";
  cover.innerHTML = `<div class="date-box yd-sheet"><div class="sheet-title-row"><div class="date-question">Since yesterday</div><button class="sheet-header-action" data-close-since>Done</button></div><div class="yd-body">${sinceYesterdayHtml}</div></div>`;
  cover.addEventListener("click", (clickEvent) => {
    if (clickEvent.target === cover || clickEvent.target.closest("[data-close-since]")) { cover.remove(); return; }
    const body = cover.querySelector(".yd-body");
    const tileButton = clickEvent.target.closest("[data-yd-tile]");
    if (tileButton) { body.innerHTML = sinceYesterdayDetailHtml(tileButton.dataset.ydTile); return; }
    if (clickEvent.target.closest("[data-yd-back]")) body.innerHTML = sinceYesterdayHtml;
  });
  document.body.appendChild(cover);
});

// Since yesterday: a checking chip up top, then what happened (money in, new charges) and what is due in the next 3 days.
// Since yesterday: a tap row under Balances that opens a small summary sheet.
let sinceYesterdayHtml = "";
let sinceYesterdayDetails = {}; // tile key -> {label, bigHtml, rows: [{title, sub, amount}]}
// The small page a tile opens: its number again, then its rows sliding in one after another.
function sinceYesterdayDetailHtml(tileKey) {
  const detail = sinceYesterdayDetails[tileKey];
  if (!detail) return sinceYesterdayHtml;
  const rows = detail.rows.length
    ? detail.rows.map((row, position) => `<div class="yd-detail-row" style="--i:${position}"><span><b>${row.title}</b><span class="muted">${row.sub}</span></span><b>${row.amount}</b></div>`).join("")
    : `<div class="yd-detail-row" style="--i:0"><span class="muted">Nothing here yet.</span></div>`;
  return `<div class="yd-detail ${detail.accentClass}"><button class="yd-back" data-yd-back aria-label="Back to Since yesterday">&#8249; Back</button>
    <div class="yd-detail-head"><div class="small">${detail.label}</div><div class="big-number">${detail.bigHtml}</div><div class="balance-change">${detail.smallText}</div></div>
    <div class="yd-detail-rows">${rows}</div></div>`;
}
function showHomeChanges(settings, forecast) {
  const box = document.getElementById("home-changes");
  const store = loadTransactionStore();
  const today = todayText();
  const yesterday = addDays(today, -1);
  const checking = settings.starting_balances.checking_balance;
  const { previous } = balanceChanges({ checking, savings: settings.starting_balances.savings_balance, retirement: settings.retirement.balance, networth: netWorth(settings) });
  const nameOf = (charge) => escapeHtml(charge.merchant_name || charge.name || "Charge");
  const happened = [], comingUp = [];
  for (const deposit of payDeposits(store, settings, (transaction) => transaction.date >= yesterday)) {
    happened.push({ kind: "in", title: nameOf(deposit), sub: deposit.date === today ? "Landed today" : "Landed yesterday", amount: `+${formatMoney(-deposit.amount)}`, value: -deposit.amount });
  }
  const newCharges = spendingCharges(store).filter((charge) => charge.date >= yesterday && charge.amount > 0);
  if (newCharges.length) {
    const biggest = newCharges.reduce((top, charge) => (charge.amount > top.amount ? charge : top));
    const total = newCharges.reduce((sum, charge) => sum + charge.amount, 0);
    happened.push({ kind: "spend", title: newCharges.length === 1 ? nameOf(biggest) : `${newCharges.length} new charges`, sub: newCharges.length === 1 ? "New charge" : `Biggest: ${nameOf(biggest)} ${formatMoney(biggest.amount)}`, amount: formatMoney(total), value: total, count: `${newCharges.length} charge${newCharges.length === 1 ? "" : "s"}` });
  }
  for (const day of [forecast.today, ...forecast.days].filter((day) => day.date <= addDays(today, 3))) {
    for (const event of (day.events || []).filter((event) => event.amount < 0 && !event.is_estimate)) {
      comingUp.push({ kind: "due", title: escapeHtml(event.label), sub: day.date === today ? "Due today" : `Due ${new Date(day.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" })}`, amount: formatMoney(-event.amount), value: -event.amount });
    }
  }
  if (!happened.length && !comingUp.length && !previous) { box.innerHTML = ""; return; }
  // Big tiles like Balances: one number each, a triangle for checking, the details behind a tap.
  const checkingChange = previous && typeof previous.checking === "number" ? Math.round((checking - previous.checking) * 100) / 100 : null;
  const moneyIn = happened.filter((row) => row.kind === "in"), charges = happened.filter((row) => row.kind === "spend");
  const sumOf = (rows) => rows.reduce((sum, row) => sum + row.value, 0);
  const dayWord = (dateText) => (dateText === today ? "Today" : "Yesterday");
  const chargeRows = newCharges.map((charge) => ({ title: nameOf(charge), sub: dayWord(charge.date), amount: formatMoney(charge.amount) }));
  sinceYesterdayDetails = {};
  const tile = (tileKey, accentClass, label, bigHtml, smallText, rows) => {
    sinceYesterdayDetails[tileKey] = { label, bigHtml, smallText, accentClass, rows };
    return `<button class="tile balance-tile yd-tap ${accentClass}" data-yd-tile="${tileKey}" aria-label="${label}: see details"><div class="small">${label}</div><div class="big-number">${bigHtml}</div><div class="balance-change">${smallText}</div></button>`;
  };
  const checkingRows = checkingChange === null ? [] : [
    { title: "Yesterday", sub: "last saved balance", amount: formatMoney(previous.checking) },
    { title: "Now", sub: "after your latest refresh", amount: formatMoney(checking) },
    { title: "Change", sub: checkingChange > 0 ? "up" : checkingChange < 0 ? "down" : "no change", amount: `${checkingChange > 0 ? "+" : checkingChange < 0 ? "-" : ""}${formatMoney(Math.abs(checkingChange))}` }];
  const tiles = [];
  tiles.push(tile("checking", "balance-checking", "Checking", checkingChange === null || checkingChange === 0 ? "No change" : `<span class="${checkingChange > 0 ? "change-up" : "change-down"}">${checkingChange > 0 ? "\u25b2" : "\u25bc"} ${moneyHtml(Math.abs(checkingChange))}</span>`, `now ${formatMoney(checking)}`, checkingRows));
  tiles.push(tile("charges", "yd-tile-spend", "New charges", moneyHtml(charges.length ? charges[0].value : 0), charges.length ? charges[0].count : "none yet", chargeRows));
  tiles.push(tile("in", "balance-savings", "Money in", moneyIn.length ? `<span class="change-up">+${moneyHtml(sumOf(moneyIn))}</span>` : moneyHtml(0), moneyIn.length === 1 ? moneyIn[0].title : moneyIn.length ? `${moneyIn.length} deposits` : "none yet", moneyIn.map((row) => ({ title: row.title, sub: row.sub, amount: row.amount }))));
  tiles.push(tile("due", "yd-tile-due", "Due next 3 days", moneyHtml(sumOf(comingUp)), comingUp.length ? `${comingUp.length} bill${comingUp.length === 1 ? "" : "s"} \u00b7 ${comingUp[0].title}` : "nothing due", comingUp.map((row) => ({ title: row.title, sub: row.sub, amount: row.amount }))));
  sinceYesterdayHtml = `<div class="yd-tiles"><div class="horizon-grid">${tiles.join("")}</div></div>`;
  const hint = checkingChange ? `Checking ${checkingChange > 0 ? "\u25b2" : "\u25bc"} ${formatMoney(Math.abs(checkingChange))}` : `${happened.length + comingUp.length} thing${happened.length + comingUp.length === 1 ? "" : "s"} to see`;
  box.innerHTML = `<button class="tile yd-prompt" data-open-since-yesterday><span class="yd-prompt-icon">&#10024;</span><span><b>See what happened since yesterday!</b><span class="small">${hint}</span></span><span class="outlook-chevron">&#8250;</span></button>`;
}
setInterval(() => { if (!document.hidden && document.getElementById("data-status").textContent !== "Refreshing...") showStatusLine(); }, 30000);

// Pull down on Home to refresh.
const PULL_DISTANCE_TO_REFRESH = 80;
let pullStart = null;
let pullDistance = 0;
document.addEventListener("touchstart", (event) => {
  const canPull = !document.documentElement.classList.contains("sheet-open") && !document.getElementById("side-menu").classList.contains("open");
  pullStart = canPull && window.scrollY <= 0 && event.touches[0].clientX > 30 ? event.touches[0].clientY : null;
  pullDistance = 0;
}, { passive: true });
document.addEventListener("touchmove", (event) => {
  if (pullStart === null || refreshIsRunning) return;
  pullDistance = Math.max(0, event.touches[0].clientY - pullStart);
  const indicator = document.getElementById("pull-indicator");
  indicator.hidden = pullDistance < 12;
  indicator.textContent = pullDistance >= PULL_DISTANCE_TO_REFRESH ? "Release to refresh" : "Pull to refresh";
  indicator.style.opacity = String(Math.min(1, pullDistance / PULL_DISTANCE_TO_REFRESH));
}, { passive: true });
document.addEventListener("touchend", () => {
  if (!refreshIsRunning) document.getElementById("pull-indicator").hidden = true;
  if (pullStart !== null && pullDistance >= PULL_DISTANCE_TO_REFRESH) refreshFromBank();
  pullStart = null;
  pullDistance = 0;
}, { passive: true });

const HIDE_START_HERE_KEY = "finance_os_hide_start_here";

// Enough to draw a forecast: a paycheck or a checking balance.
function basicsAreSet(settings) {
  return settings.paycheck.usual_take_home_amount > 0 || settings.starting_balances.checking_balance > 0;
}

// "Finish setting up" on Home until the basics are in: a ring and one tap per missing item, each opening its own sheet.
// Swipe it away to hide it; Set up shows the same ring.
function showStartHere(settings) {
  const essentials = setupEssentials(settings);
  const missing = essentials.filter((item) => !item.done);
  const doneCount = essentials.length - missing.length;
  const box = document.getElementById("start-here");
  box.hidden = !missing.length || localStorage.getItem(HIDE_START_HERE_KEY) === "yes";
  box.className = "tile start-here swipe-item";
  box.innerHTML = `<div class="start-here-head">${progressRingHtml(doneCount, essentials.length)}<span><b>Finish setting up</b><em>${missing.length === 1 ? "One thing left" : `${missing.length} quick things left`}</em></span><button class="start-here-close" data-close-start-here>Hide</button></div>
    ${missing.map((item) => `<button class="start-here-row" data-setup-open="${item.key}"><span>${item.icon}</span><b>${item.title}</b></button>`).join("")}
    <button class="start-here-hide" data-hide-start-here data-swipe-label="Hide"></button>`;
}

document.addEventListener("click", (event) => {
  if (event.target.closest("[data-hide-start-here], [data-close-start-here]")) {
    localStorage.setItem(HIDE_START_HERE_KEY, "yes");
    document.getElementById("start-here").hidden = true;
    showToast("Hidden. Set up has the same list.");
  }
  if (event.target.id === "load-file-button") document.getElementById("settings-file-input").click();
});

function showEverything() {
  const settings = loadSettings();
  setMerchantRules(settings && settings.merchant_rules);
  setSavingsAccountWords(settings && settings.transfers_ignore_text);
  setTransactionCategories(settings && settings.transaction_categories);
  setChargeSplits(settings && settings.charge_splits);
  setChargeNotes(settings && settings.charge_notes);
  setChargeFlags(settings && settings.charge_flags);
  if (settings) rememberActualBillAmounts(settings, loadTransactionStore(), loadBillMarks(), todayText());
  document.getElementById("setup").hidden = Boolean(settings);
  document.getElementById("home-content").hidden = !settings || !basicsAreSet(settings);
  if (!settings) { document.getElementById("start-here").hidden = true; setTimeout(offerRelayRestoreOnFreshPhone, 0); return; }
  showStartHere(settings);
  let balanceSnapshots = {};
  try { balanceSnapshots = JSON.parse(localStorage.getItem(BALANCE_SNAPSHOTS_KEY)) || {}; } catch (error) { balanceSnapshots = {}; }
  setCheckingHistory(settings.starting_balances.checking_balance, balanceSnapshots);
  const typedPay = expectedPaychecks(loadTransactionStore(), settings, todayText());
  setPaidEarlyDates([...paidEarlyPaydays(loadTransactionStore(), settings, todayText()), ...typedPay.replacedPaydays]);
  const billsUnseenThisMonth = (matchBills(settings, loadTransactionStore(), loadBillMarks(), todayText()).byMonth[todayText().slice(0, 7)] || { unseen: [] }).unseen;
  // Bills and closed card statements due today that the bank has not shown as paid: any that checking's drop since yesterday already covers are not taken off again.
  const cardPaymentsDueToday = Object.values(settings.credit_cards || {}).flatMap((card) => (card.balances_by_statement || []).filter((statement) => !statement.still_accumulating && statement.due_date === todayText() && statement.amount > 0).map((statement) => ({ name: card.display_name + " payment", amount: statement.amount, isCardPayment: true })));
  const stillOwedToday = billsNotYetInBalance(settings, [...billsUnseenThisMonth.filter((bill) => bill.kind === "bill" && bill.expected <= todayText() && !bill.overdue), ...cardPaymentsDueToday]);
  setUnpaidBillsDueToday(stillOwedToday.filter((owed) => !owed.isCardPayment));
  setCardPaymentsAlreadyInBalance(cardPaymentsDueToday.filter((payment) => !stillOwedToday.includes(payment)).map((payment) => payment.name));
  setTypedPaychecks(typedPay.list.filter((entry) => !entry.in_balance)); // one the bank balance already holds must not be added again
  const forecast = buildForecast(settings, MINIMUM_ADVICE_DAYS);
  showStatusLine(settings);
  document.getElementById("home-date").textContent = new Date(todayText() + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  showBalances(settings);
  try { showMonthOutlook(settings); } catch (error) { document.getElementById("month-outlook").innerHTML = ""; }
  showTransferAdvice(settings, transferAdviceHorizon(settings) === MINIMUM_ADVICE_DAYS ? forecast : buildForecast(settings, transferAdviceHorizon(settings)), forecast);
  try { showHomeChanges(settings, forecast); } catch (error) { document.getElementById("home-changes").innerHTML = ""; }
  showCards(settings);
  showCalendar(forecast, settings);
  fillWhatIfChoices(settings);
  showWhatIf(settings);
  showExtraPages(settings);
  applyHomeLayout(settings);
  applyTheme(settings);
  applyMenu(settings);
  for (const pageKey of Object.keys(PAGE_BLOCKS)) applyPageLayout(pageKey, settings);
  refreshAlerts(settings);
}

document.getElementById("settings-file-input").addEventListener("change", async (event) => {
  const chosenFile = event.target.files[0];
  if (!chosenFile) return;
  event.target.value = "";
  let incomingSettings = null;
  try { incomingSettings = JSON.parse(await chosenFile.text()); } catch (error) { incomingSettings = null; }
  if (!incomingSettings || typeof incomingSettings !== "object") { showDataNote("That file is not a settings file."); return; }
  if (incomingSettings.kind === BACKUP_KIND) { restoreFullBackup(incomingSettings); return; }
  if (!incomingSettings.credit_cards) { showDataNote("That file is not a settings file."); return; }
  // Keep what you typed into the Rewards and HSA pages if the file doesn't have it.
  const previousSettings = loadSettings();
  for (const sectionName of ["bank_seen_keys", "bank_suggestions", "bill_card_choices", "rewards", "card_benefits", "hsa", "retirement", "credit_utilization", "overtime", "pto", "car_loan", "loans", "todo_items", "savings_goals", "net_worth_history", "credit_scores", "annual_card_fees", "card_expirations", "other_cards", "account_masks", "card_masks", "hidden_tabs", "expected_money", "transfers_ignore_text", "merchant_rules", "transaction_categories", "category_budgets", "other_points", "home_layout", "spending_layout", "card_order", "points_order", "budget_order", "budget_plan", "monthly_budgets", "usual_budgets", "card_products", "card_point_values", "card_playbook_pins", "card_playbook_amounts", "card_playbook_balance", "card_playbook_manual", "wishlist", "theme", "transfer_advice_days", "menu_order", "menu_labels", "page_layouts", "notifications", "save_this_month", "charge_splits", "charge_notes", "manual_assets", "paycheck_breakdown", "charge_flags", "duplicates_ok", "saved_filters", "planner_layout", "optional_monthly_variable_spending_allowance"]) {
    if (!incomingSettings[sectionName] && previousSettings) incomingSettings[sectionName] = previousSettings[sectionName];
  }
  keepBankAndTypedData(incomingSettings, previousSettings);
  saveSettings(incomingSettings);
  localStorage.setItem(STORAGE_KEY + "_file_name", chosenFile.name);
  event.target.value = "";
  showEverything();
  showDataNote(`Settings file "${chosenFile.name}" loaded at ${timeNowText()}.`);
});

// The settings file holds set-up values only. Balances and statements (from the bank refresh) and savings (typed in the app) stay as they are on the phone.
function keepBankAndTypedData(incomingSettings, previousSettings) {
  const previous = previousSettings || {};
  const previousBalances = previous.starting_balances || {};
  incomingSettings.starting_balances = {
    as_of_date: previousBalances.as_of_date || todayText(),
    checking_balance: previousBalances.checking_balance ?? 0,
    savings_balance: previousBalances.savings_balance ?? 0,
    ...incomingSettings.starting_balances,
  };
  for (const [cardKey, card] of Object.entries(incomingSettings.credit_cards || {})) {
    const previousCard = (previous.credit_cards || {})[cardKey] || {};
    card.current_balance = card.current_balance ?? previousCard.current_balance ?? 0;
    card.balances_by_statement = card.balances_by_statement || previousCard.balances_by_statement || [];
  }
}

function timeNowText() {
  return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

// Message under the Data section of Settings.
// A small message that slides up from the bottom for a moment, so a tap on a button always gets an answer.
let toastTimer = null;
function showToast(text) {
  if (!text) return;
  let toast = document.getElementById("toast");
  if (!toast) { toast = document.createElement("div"); toast.id = "toast"; document.body.appendChild(toast); }
  toast.textContent = text;
  toast.classList.add("toast-show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("toast-show"), 3500);
}
for (const noteId of ["data-note", "refresh-note"]) {
  new MutationObserver(() => showToast(document.getElementById(noteId).textContent)).observe(document.getElementById(noteId), { childList: true, characterData: true, subtree: true });
}

function showDataNote(text) {
  document.getElementById("data-note").textContent = text;
}

// "Update app" reloads with ?fresh=...; say so once the new files are in, then tidy the address.
if (location.search.includes("fresh=")) {
  showDataNote(`App updated at ${timeNowText()}.`);
  history.replaceState(null, "", location.pathname);
}

// Updates itself: on open and whenever the app comes back to the front, it asks GitHub Pages for the newest index.html.
// A different version tag means new files are out, so it reloads into them (saved data is never touched).
// It waits while a sheet is open or a refresh runs, and tries each new version only once, so it can never loop.
const RUNNING_VERSION = ((document.querySelector('script[src*="src/app.js?v="]') || {}).src || "").split("v=")[1] || "";
const UPDATE_TRIED_KEY = "finance_update_tried";
let lastUpdateCheckMs = 0;
async function updateIfNewVersion() {
  if (!RUNNING_VERSION || Date.now() - lastUpdateCheckMs < 60000) return;
  lastUpdateCheckMs = Date.now();
  try {
    const page = await (await fetch(location.pathname + "?check=" + Date.now(), { cache: "no-store" })).text();
    const newestVersion = (page.match(/src\/app\.js\?v=([0-9a-z]+)/) || [])[1];
    if (!newestVersion || newestVersion === RUNNING_VERSION || localStorage.getItem(UPDATE_TRIED_KEY) === newestVersion) return;
    if (document.documentElement.classList.contains("sheet-open") || refreshIsRunning) { lastUpdateCheckMs = 0; return; }
    localStorage.setItem(UPDATE_TRIED_KEY, newestVersion);
    location.replace(location.pathname + "?fresh=" + Date.now());
  } catch (error) {
    // Offline: try again next time.
  }
}
window.addEventListener("load", () => setTimeout(updateIfNewVersion, 1500));
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") updateIfNewVersion(); });

// A new web address makes iOS fetch the latest files. Your saved data is not touched.
document.getElementById("update-app-button").addEventListener("click", () => {
  location.href = location.pathname + "?fresh=" + Date.now();
});

// One file with everything this phone keeps for the app: settings, spending history, marks and layout choices.
// The relay's app key and the PIN are never in it, so the file is safe to keep in Files or iCloud.
document.getElementById("export-backup-button").addEventListener("click", () => {
  if (!localStorage.getItem(STORAGE_KEY)) { showDataNote("Nothing to back up yet."); return; }
  localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
  setTimeout(showSettingsSummary, 0);
  const storedEntries = {};
  for (let position = 0; position < localStorage.length; position++) {
    const key = localStorage.key(position);
    storedEntries[key] = localStorage.getItem(key);
  }
  const backup = fullBackupOf(storedEntries, todayText());
  const downloadLink = document.createElement("a");
  downloadLink.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: "application/json" }));
  downloadLink.download = `finance_backup_${todayText()}.json`;
  downloadLink.click();
  showDataNote(`Backed up everything (${Object.keys(backup.entries).length} parts) to a file.`);
});

// Replaces everything on this phone with the backup, after asking. The relay key and PIN stay as they are.
async function restoreFullBackup(backup) {
  const entries = entriesFromFullBackup(backup);
  if (!entries) { showDataNote("That file is not a full backup. For an older backup file, use Load settings file."); return; }
  const answer = await askChoice(`Restore the backup from ${backup.saved_on || "that file"}?`, [
    { title: "Restore", detail: "Replaces everything on this phone with the backup.", value: "restore" },
    { title: "Cancel", detail: "Keep this phone as it is.", value: "cancel" },
  ]);
  if (answer !== "restore") { showToast("Nothing changed."); return; }
  const entriesNow = {};
  for (let position = 0; position < localStorage.length; position++) {
    const key = localStorage.key(position);
    if (isBackedUpKey(key)) entriesNow[key] = localStorage.getItem(key);
  }
  const replaceAllWith = (newEntries) => {
    for (const key of Object.keys(entriesNow)) localStorage.removeItem(key);
    for (const [key, text] of Object.entries(newEntries)) localStorage.setItem(key, text);
  };
  try {
    replaceAllWith(entries);
  } catch (error) {
    try { replaceAllWith(entriesNow); } catch (putBackError) { /* the phone is out of room either way */ }
    showDataNote("Restore stopped: this phone's storage for the app is full. Nothing changed.");
    return;
  }
  showEverything();
  showDataNote(`Restored the backup from ${backup.saved_on || "that file"}.`);
}

document.getElementById("full-backup-file-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  let backup = null;
  try { backup = JSON.parse(await file.text()); } catch (error) { backup = null; }
  restoreFullBackup(backup);
});

// Spending history (every saved charge, plus the bills you marked by hand) in one file you can keep. Settings have their own backup above.
document.getElementById("export-history-button").addEventListener("click", () => {
  const history = { finance_os_backup: "spending_history", saved_on: todayText(), transactions: loadTransactionStore(), bill_marks: loadBillMarks() };
  const downloadLink = document.createElement("a");
  downloadLink.href = URL.createObjectURL(new Blob([JSON.stringify(history)], { type: "application/json" }));
  downloadLink.download = `finance_spending_history_${todayText()}.json`;
  downloadLink.click();
  showDataNote(`Saved ${Object.keys(history.transactions.transactions).length} charges to a file.`);
});

document.getElementById("history-file-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  let merged = null;
  try { merged = mergeHistoryBackup(loadTransactionStore(), JSON.parse(await file.text())); } catch (error) { merged = null; }
  if (!merged) { showDataNote("That is not a spending history backup."); return; }
  saveTransactionStore(merged.store);
  saveBillMarks([...new Set([...loadBillMarks(), ...merged.billMarks])]);
  showDataNote(`Restored. ${merged.addedCount} charges added back.`);
  showEverything();
});

document.getElementById("what-if-add-button").addEventListener("click", () => {
  const amount = parseFloat(document.getElementById("what-if-amount").value);
  const date = document.getElementById("what-if-date").value;
  if (!amount || !date) { showToast("Type an amount first."); return; }
  whatIfPurchases.push({
    label: document.getElementById("what-if-label").value || "Purchase",
    amount,
    date,
    paid_with: document.getElementById("what-if-paid-with").value,
  });
  document.getElementById("what-if-label").value = "";
  document.getElementById("what-if-amount").value = "";
  showEverything();
  showToast("Added. Here's what checking does.");
});

document.getElementById("what-if-result").addEventListener("click", (event) => {
  const position = event.target.dataset.position;
  if (position === undefined) return;
  whatIfPurchases.splice(Number(position), 1);
  showEverything();
});

showEverything();

// ---- Refresh from the bank (through the relay) ----

const RELAY_ADDRESS_KEY = "finance_relay_address";
const RELAY_APP_KEY_KEY = "finance_relay_key";
const BEFORE_REFRESH_KEY = "finance_os_before_refresh";
const LAST_REFRESH_KEY = "finance_last_refresh_ms";
const ALWAYS_LIVE_BALANCES_KEY = "finance_always_live_balances"; // "off" = back to one live balance a day; anything else = live on every refresh (free while on Plaid's trial logins)
function alwaysLiveBalances() { return localStorage.getItem(ALWAYS_LIVE_BALANCES_KEY) !== "off"; }
const LAST_LIVE_BALANCE_DAY_KEY = "finance_last_live_balance_day"; // live balances are billed per call, so only the first refresh of a day asks for them
const AUTO_REFRESH_AFTER_MINUTES = 30;

// Makes a long random app key for people setting up their own relay.
function makeAppKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Connect to your relay in one sheet: its address and the app key (left empty, a new key is made and shown to copy into Cloudflare).
function connectToRelay() {
  openRelaySheet();
}

function openRelaySheet() {
  const savedAddress = localStorage.getItem(RELAY_ADDRESS_KEY) || "";
  const savedKey = localStorage.getItem(RELAY_APP_KEY_KEY) || "";
  let madeNewKey = false;
  openSetupItemSheet({
    title: "Connect your relay", icon: "&#128279;", accent: "#4ade80", saveLabel: "Connect",
    note: "Your relay is the small free Cloudflare worker that talks to your bank. The set-up guide walks through making one.",
    fields: [{ id: "address", label: "Relay address", type: "url", placeholder: "https://your-relay.workers.dev", value: savedAddress },
      { id: "key", label: "App key", placeholder: savedKey ? "leave empty to keep the saved one" : "leave empty to make a new one", hint: "The APP_KEY secret in Cloudflare.", value: "" }],
    save: (values) => {
      const address = String(values.address || "").trim().replace(/\/+$/, "");
      if (!/^https:\/\/\S+\.\S+/.test(address)) return "Type the relay address, starting with https://";
      const appKey = String(values.key || "").trim() || savedKey || makeAppKey();
      madeNewKey = !String(values.key || "").trim() && !savedKey;
      localStorage.setItem(RELAY_ADDRESS_KEY, address);
      localStorage.setItem(RELAY_APP_KEY_KEY, appKey);
    },
  }, async () => {
    showEverything();
    if (madeNewKey) await showNewAppKey(localStorage.getItem(RELAY_APP_KEY_KEY));
    testRelayConnection();
  });
}

// ---- Automatic backup to your own relay ----
// After a refresh (at most once a day) the phone sends everything it keeps to the relay, so nothing is lost if the
// phone is wiped, replaced or the app is removed. A phone with no set-up yet offers to bring the newest backup back.
const CLOUD_BACKUP_MS_KEY = "finance_cloud_backup_ms";
const BACKUP_PHONE_ID_KEY = "finance_backup_phone_id";
const CLOUD_BACKUP_EVERY_MS = 20 * 3600 * 1000;

function backupPhoneId() {
  let phoneId = localStorage.getItem(BACKUP_PHONE_ID_KEY);
  if (!phoneId) {
    phoneId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2)).toLowerCase();
    localStorage.setItem(BACKUP_PHONE_ID_KEY, phoneId);
  }
  return phoneId;
}

async function backUpToRelay(force = false) {
  if (!localStorage.getItem(RELAY_ADDRESS_KEY) || !loadSettings()) return false;
  const lastCloudBackup = Number(localStorage.getItem(CLOUD_BACKUP_MS_KEY) || 0);
  if (!force && Date.now() - lastCloudBackup < CLOUD_BACKUP_EVERY_MS) return false;
  const storedEntries = {};
  for (let position = 0; position < localStorage.length; position++) {
    const key = localStorage.key(position);
    storedEntries[key] = localStorage.getItem(key);
  }
  const backup = fullBackupOf(storedEntries, todayText());
  const charges = Object.keys(loadTransactionStore().transactions).length;
  await askRelayFor("/backup", { method: "PUT", body: JSON.stringify({ phone_id: backupPhoneId(), backup, charges }) });
  localStorage.setItem(CLOUD_BACKUP_MS_KEY, String(Date.now()));
  localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
  return true;
}

// Brings back the newest backup on the relay (asks first). quietIfNone: on a fresh phone, say nothing when there is none.
async function restoreFromRelay(quietIfNone = false) {
  let backups = [];
  try { backups = (await askRelayFor("/backup")).backups || []; } catch (error) { if (!quietIfNone) showToast(error.message); return; }
  const newest = backups.find((entry) => entry.charges > 0) || backups[0];
  if (!newest) { if (!quietIfNone) showToast("No backup on your relay yet. One is saved after your next refresh."); return; }
  try {
    const phonePart = "/backup?phone_id=" + encodeURIComponent(newest.phone_id);
    // The relay also keeps one copy per day for a week: offer them, so a bad day can be undone.
    const days = quietIfNone ? [] : ((await askRelayFor(phonePart + "&days=1").catch(() => ({}))).days || []);
    let chosenDay = null;
    if (days.length > 1) {
      chosenDay = await askChoice("Which backup?", [
        { title: "Newest", detail: shortDateFromMs(newest.saved_ms), value: "newest" },
        ...days.slice(1).map((entry) => ({ title: shortDateFromMs(entry.saved_ms), detail: entry.charges ? `${entry.charges.toLocaleString()} charges` : "", value: entry.day })),
      ]);
      if (!chosenDay) { showToast("Nothing changed."); return; }
    }
    const isOlderDay = chosenDay && chosenDay !== "newest";
    const { backup } = await askRelayFor(phonePart + (isOlderDay ? "&day=" + chosenDay : ""));
    const chosen = isOlderDay ? days.find((entry) => entry.day === chosenDay) : newest;
    backup.saved_on = shortDateFromMs(chosen.saved_ms) + (chosen.charges ? ` (${chosen.charges.toLocaleString()} charges)` : "");
    await restoreFullBackup(backup);
  } catch (error) {
    showToast("Could not get the backup: " + error.message);
  }
}

let offeredRelayRestore = false;
function offerRelayRestoreOnFreshPhone() {
  if (offeredRelayRestore || loadSettings() || !localStorage.getItem(RELAY_ADDRESS_KEY)) return;
  offeredRelayRestore = true;
  restoreFromRelay(true);
}

document.getElementById("relay-restore-button").addEventListener("click", () => restoreFromRelay(false));

// A new key is shown once, with a Copy button, to paste into Cloudflare as the APP_KEY secret.
function showNewAppKey(appKey) {
  return new Promise((resolve) => {
    const cover = document.createElement("div");
    cover.className = "date-cover category-picker filter-sheet bill-editor";
    cover.innerHTML = `<div class="date-box" style="--sheet-accent:#4ade80"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:#4ade80">&#128273;</span><span>Your new app key</span></div>
      <div class="sheet-note">Paste it into Cloudflare as the secret named APP_KEY, then deploy. Keep it private.</div>
      <div class="app-key-box">${escapeHtml(appKey)}</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-copy-key><b>Copy key</b></button><button class="choice-button is-wide" data-key-done><b>Done</b></button></div></div>`;
    const close = () => { cover.remove(); resolve(); };
    cover.addEventListener("click", async (event) => {
      if (event.target.closest("[data-copy-key]")) {
        try { await navigator.clipboard.writeText(appKey); showToast("Key copied. Paste it into Cloudflare."); } catch (error) { showToast("Hold the key to copy it."); }
        return;
      }
      if (event.target.closest("[data-key-done]") || event.target === cover) close();
    });
    document.body.appendChild(cover);
  });
}

// Checks the saved relay and says what it found, as a toast and on the Settings page.
async function testRelayConnection() {
  const note = document.getElementById("refresh-note");
  const say = (text) => { note.textContent = text; showToast(text); };
  const address = localStorage.getItem(RELAY_ADDRESS_KEY), appKey = localStorage.getItem(RELAY_APP_KEY_KEY);
  showToast("Testing the connection...");
  try {
    const response = await fetch(address + "/diag", { headers: { "x-finance-key": appKey } });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) say("The relay is there, but the app key does not match APP_KEY in Cloudflare.");
    else if (!response.ok) say("The relay answered with a problem: " + (result.error || response.status) + ".");
    else if (result.client_id_length !== 24 || result.secret_length < 20) say("Connected, but the Plaid keys in Cloudflare look wrong or missing.");
    else say("Connected (" + result.plaid_env + "). Next: Link a bank in Set up.");
  } catch (error) {
    say("Could not reach that address. Check it, and that ALLOWED_ORIGIN in Cloudflare is this site's address.");
  }
}

// Charges saved before the relay kept logos have none. Once, the whole history is asked for again
// (same charges, now with logos); nothing typed is touched because every edit is keyed by the charge's id.
const LOGOS_BACKFILLED_KEY = "finance_logos_backfilled";
function logosBackfillIsDue(store) {
  return !localStorage.getItem(LOGOS_BACKFILLED_KEY) && Object.keys(store.transactions || {}).length > 0;
}
// Only a relay that sends logo_url counts; an older relay leaves the backfill for later.
function markLogosBackfilledIfDone(transactionReply) {
  const sentLogos = (transactionReply.items || []).some((item) => [...(item.added || []), ...(item.modified || [])].some((transaction) => "logo_url" in transaction));
  if (sentLogos) localStorage.setItem(LOGOS_BACKFILLED_KEY, String(Date.now()));
}

let refreshIsRunning = false; // two quick taps must not run two refreshes over the same transaction cursors

let refreshStartedMs = 0;
let refreshRunNumber = 0;
async function refreshFromBank(quiet = false) {
  // A refresh that was cut off (the phone slept mid-call) must not block taps forever: after the give-up time plus a little, start fresh.
  const runningTooLong = Date.now() - refreshStartedMs > REFRESH_GIVE_UP_AFTER_MS + 15000;
  if (refreshIsRunning && !runningTooLong) { if (!quiet) showToast("Already refreshing, one moment..."); return; }
  refreshRunNumber += 1;
  const thisRunNumber = refreshRunNumber;
  refreshStartedMs = Date.now();
  refreshIsRunning = true;
  if (!quiet) showRefreshProgress(true);
  try { await refreshFromBankOnce(quiet); } catch (error) {
    // Never leave the status stuck on "Refreshing...": show what broke, even on a refresh that started by itself.
    const failureText = "Refresh failed: " + error.name + ": " + error.message;
    document.getElementById("refresh-note").textContent = failureText;
    document.getElementById("data-status").textContent = failureText;
  } finally { if (thisRunNumber === refreshRunNumber) { refreshIsRunning = false; if (!quiet) showRefreshProgress(false); } }
}

// Visible proof that a refresh is running: the circle arrow spins and a banner says so (works on every tab).
function showRefreshProgress(isRunning) {
  document.getElementById("refresh-top-button").classList.toggle("is-spinning", isRunning);
  const banner = document.getElementById("pull-indicator");
  banner.classList.toggle("is-refreshing", isRunning);
  banner.style.opacity = "1";
  if (isRunning) { banner.textContent = "Refreshing..."; banner.hidden = false; return; }
  banner.hidden = true;
  const result = document.getElementById("refresh-note").textContent;
  if (result) showToast(result);
}

const TRANSACTIONS_PULLED_KEY = "finance_transactions_pulled"; // {item_id: when this phone last pulled that login's charges}
function readJsonFromStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (error) { return fallback; }
}

// The relay answers with short codes; these say what they mean. Anything else is shown as is.
const RELAY_VERSION_WANTED = 2;
const RELAY_ERROR_WORDS = {
  WRONG_KEY: "The app key does not match the relay's APP_KEY secret",
  LOCKED: "Too many wrong app keys from this network. Wait 15 minutes",
  TOO_MANY_REQUESTS: "Too many requests at once. Wait a minute",
  PLAID_UNREACHABLE: "Plaid did not answer. Try again in a minute",
  PLAID_UNAVAILABLE: "Plaid is having trouble. Try again later",
  APP_KEY_NOT_SET: "The relay has no APP_KEY secret yet",
  ITEM_LOGIN_REQUIRED: "the bank wants you to sign in again (Settings > Linked bank logins > Choose accounts)",
};
function relayErrorText(code, requestId) {
  return (RELAY_ERROR_WORDS[code] || code || "Relay said no") + (requestId ? ` (ref ${requestId})` : "");
}
function relayIsOld(response) {
  return Number(response.headers.get("x-relay-version") || 0) < RELAY_VERSION_WANTED;
}

// A dropped connection or a blocked answer reaches the app as a bare "Load failed"; say what to check instead.
function refreshErrorText(error) {
  if (error.name === "TimeoutError") return "No answer after 2 minutes.";
  const isUnreachable = error instanceof TypeError || error instanceof SyntaxError;
  return isUnreachable ? "Could not reach your relay. Check your connection, the relay address, and ALLOWED_ORIGIN in Cloudflare." : error.message;
}

const REFRESH_GIVE_UP_AFTER_MS = 120000;
async function refreshFromBankOnce(quiet) {
  const say = (text) => { document.getElementById("refresh-note").textContent = text; document.getElementById("data-status").textContent = text; };
  const relayAddress = localStorage.getItem(RELAY_ADDRESS_KEY);
  const relayAppKey = localStorage.getItem(RELAY_APP_KEY_KEY);
  if (!relayAddress || !relayAppKey) { if (!quiet) say("Bank linking is optional. To turn it on, connect to the relay in Settings (the README has the steps)."); return; }
  if (!quiet) say("Refreshing...");
  let refresh;
  const wantsLiveBalances = alwaysLiveBalances() || localStorage.getItem(LAST_LIVE_BALANCE_DAY_KEY) !== todayText();
  try {
    const response = await fetch(relayAddress.replace(/\/$/, "") + "/refresh" + (wantsLiveBalances ? "?live=1" : ""), { headers: { "x-finance-key": relayAppKey }, signal: AbortSignal.timeout(REFRESH_GIVE_UP_AFTER_MS) });
    refresh = await response.json();
    if (!response.ok) throw new Error(relayErrorText(refresh.error, refresh.request_id));
    refresh.relayIsOld = relayIsOld(response);
    if (wantsLiveBalances) localStorage.setItem(LAST_LIVE_BALANCE_DAY_KEY, todayText());
  } catch (error) { if (!quiet) say("Refresh failed: " + refreshErrorText(error)); return; }

  // Transactions come in a second call. If it fails, balances still refresh and pending falls back to the bank's available credit.
  let transactionStore = loadTransactionStore();
  let transactionProblems = [];
  try {
    // The relay skips logins Plaid has said nothing new about since this phone's last pull (at most a day old).
    const pullStartedMs = Date.now();
    const pulledMsByItem = readJsonFromStorage(TRANSACTIONS_PULLED_KEY, {});
    const transactionResponse = await fetch(relayAddress.replace(/\/$/, "") + "/transactions", {
      method: "POST", headers: { "x-finance-key": relayAppKey, "Content-Type": "application/json" }, body: JSON.stringify({ cursors: logosBackfillIsDue(transactionStore) ? {} : transactionStore.cursors, pulled_ms: pulledMsByItem }),
      signal: AbortSignal.timeout(REFRESH_GIVE_UP_AFTER_MS),
    });
    const transactionReply = await transactionResponse.json();
    if (transactionResponse.ok) {
      transactionStore = applyTransactionChanges(transactionStore, transactionReply, todayText());
      saveTransactionStore(transactionStore);
      for (const item of transactionReply.items || []) pulledMsByItem[item.item_id] = pullStartedMs;
      localStorage.setItem(TRANSACTIONS_PULLED_KEY, JSON.stringify(pulledMsByItem));
      markLogosBackfilledIfDone(transactionReply);
      transactionProblems = transactionReply.problems || [];
    } else {
      transactionProblems = [{ login: "Transactions", error: transactionReply.error || "relay said " + transactionResponse.status }];
    }
  } catch (error) {
    // Keep going without transactions, but say so: charges (like new subscriptions) will not move until this works.
    transactionProblems = [{ login: "Transactions", error: refreshErrorText(error) }];
  }
  const pendingTotals = pendingTotalsByAccount(transactionStore);

  // A phone with no set-up yet starts blank: the bank fills it in below.
  const settings = loadSettings() || blankSettings();
  localStorage.setItem(BEFORE_REFRESH_KEY, JSON.stringify(settings));
  // Set up from the bank: the first refresh with charges (or "Read my bank again") reads the history and fills in the rest.
  const autoSetupIsDue = !localStorage.getItem(AUTO_SETUP_DONE_KEY) && Object.keys(transactionStore.transactions || {}).length > 0;
  let cardsAddedFromBank = [];
  if (autoSetupIsDue) {
    localStorage.setItem(BEFORE_AUTO_SETUP_KEY, JSON.stringify(settings));
    cardsAddedFromBank = addCardsFromBank(settings, refresh.accounts, (account) => inferCardCycle(Object.values(transactionStore.transactions || {}), account, todayText()), Date.now());
  }
  const unclearedCardPayments = cardPaymentsStillHeld(transactionStore, settings, refresh.accounts);
  const cardStatementEstimates = statementEstimatesFor(settings, refresh.accounts, Object.values(transactionStore.transactions || {}), todayText());
  let result = applyRefresh(settings, refresh, todayText(), pendingTotals, unclearedCardPayments, cardStatementEstimates);
  if (result.needChoice.length > 0 && !quiet) {
    // Ask once which account is which. The answer is remembered by last four digits.
    const withAnswers = structuredClone(settings);
    for (const question of result.needChoice) {
      const list = question.candidates.map((account, position) => `${position + 1}. ${account.name} (${account.mask})`).join("\n");
      const chosen = question.candidates[Number(prompt(`Which one is ${question.label}? Enter its number, or cancel to skip.\n${list}`)) - 1];
      if (chosen) withAnswers[question.maskGroup] = { ...withAnswers[question.maskGroup], [question.slot]: chosen.mask };
    }
    result = applyRefresh(withAnswers, refresh, todayText(), pendingTotals, unclearedCardPayments, cardStatementEstimates);
    // A card that got new last digits (replaced card): fold its old charges into the new account.
    for (const [cardKey, oldMask] of Object.entries(settings.card_masks || {})) {
      const newMask = (result.settings.card_masks || {})[cardKey];
      if (newMask && newMask !== oldMask) transactionStore = mergeReplacedCardAccount(transactionStore, oldMask, newMask);
    }
    saveTransactionStore(transactionStore);
  }
  // Each refresh also records today's net worth, so the Track history builds itself.
  if (result.changed.length > 0) result.settings.net_worth_history = addEntryForDate(result.settings.net_worth_history, { date: todayText(), net_worth: netWorth(result.settings) });
  let foundInBank = null;
  if (autoSetupIsDue) {
    const alreadyBilled = new Set(Object.keys(matchBills(result.settings, transactionStore, loadBillMarks(), todayText()).billCharges));
    foundInBank = { ...autoSetupFromBank(result.settings, transactionStore, todayText(), alreadyBilled), cards: cardsAddedFromBank };
    localStorage.setItem(AUTO_SETUP_DONE_KEY, String(Date.now()));
    localStorage.setItem(SETUP_DONE_KEY, "yes");
  }
  // Once a day (and not on the first read): bank-found values follow the bank, new recurring charges appear, old ones are flagged.
  let upkeepChanges = [];
  if (!autoSetupIsDue && localStorage.getItem(AUTO_SETUP_DONE_KEY) && localStorage.getItem(AUTO_MAINTAIN_DAY_KEY) !== todayText() && Object.keys(transactionStore.transactions || {}).length > 0) {
    upkeepChanges = maintainFromBank(result.settings, transactionStore, refresh.accounts, todayText(), { alreadyBilledIds: new Set(Object.keys(matchBills(result.settings, transactionStore, loadBillMarks(), todayText()).billCharges)) }).changes;
    localStorage.setItem(AUTO_MAINTAIN_DAY_KEY, todayText());
  }
  saveSettings(result.settings);
  if (upkeepChanges.length) showToast(upkeepChanges.length === 1 ? upkeepChanges[0] : `${upkeepChanges.length} updates from your bank. See Set up.`);
  localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
  saveHoldings(refresh.holdings, todayText(), refresh.holdings_problems);
  const problems = [...(refresh.problems || []), ...transactionProblems].map((problem) => `${problem.login}: ${relayErrorText(problem.error)}`);
  say(`Updated at ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`
    + (result.skipped.length ? " Skipped: " + result.skipped.join(", ") + "." : "")
    + (problems.length ? " Problems: " + problems.join(", ") + "." : "")
    + (refresh.relayIsOld ? " Your relay is older than the app: redeploy it." : ""));
  showEverything();
  if (foundInBank) showAutoSetupSummary(foundInBank);
  backUpToRelay().catch(() => {}); // quiet: it simply tries again after the next refresh
}

document.getElementById("connect-relay-button").addEventListener("click", connectToRelay);
// Shows what the bank link sent (names, kinds, last 4 digits, no balances) so a missing account can be traced.
document.getElementById("show-accounts-button").addEventListener("click", async () => {
  const note = document.getElementById("refresh-note");
  const address = localStorage.getItem(RELAY_ADDRESS_KEY), appKey = localStorage.getItem(RELAY_APP_KEY_KEY);
  if (!address || !appKey) { note.textContent = "Connect to the relay first."; return; }
  note.textContent = "Asking the relay...";
  try {
    const response = await fetch(address + "/refresh", { headers: { "x-finance-key": appKey } });
    const data = await response.json();
    if (!response.ok) { note.textContent = "Relay said: " + (data.error || response.status); return; }
    const lines = data.accounts.map((account) => account.login + ": " + account.name + " | " + account.subtype + " | ..." + account.mask);
    (data.problems || []).forEach((problem) => lines.push(problem.login + ": PROBLEM " + problem.error));
    note.textContent = lines.length ? lines.join("\n") : "No accounts are linked yet.";
    note.style.whiteSpace = "pre-wrap";
  } catch (error) { note.textContent = "Could not reach the relay."; }
});
// ---- Linked bank logins: swipe one away to remove it at Plaid (that is what stops its monthly fee) ----
async function askRelayFor(path, options = {}) {
  const address = localStorage.getItem(RELAY_ADDRESS_KEY), appKey = localStorage.getItem(RELAY_APP_KEY_KEY);
  if (!address || !appKey) throw new Error("Connect to the relay first.");
  const response = await fetch(address.replace(/\/$/, "") + path, { ...options, headers: { "x-finance-key": appKey, "Content-Type": "application/json" } });
  const reply = await response.json().catch(() => ({}));
  if (response.status === 404) throw new Error("Your relay is older than this app. Paste the new relay/worker.mjs into Cloudflare and deploy.");
  if (!response.ok) throw Object.assign(new Error(relayErrorText(reply.error || "Relay said no (" + response.status + ")", reply.request_id)), { code: reply.error, status: response.status });
  return reply;
}

function linkedLoginsBodyHtml(logins) {
  if (!logins.length) return `<div class="alerts-empty"><span>&#127974;</span><b>No bank logins linked</b><em>Link one from your relay address plus /link in Safari.</em></div>`;
  return logins.map((login) => `<div class="tile login-row swipe-item"><span class="login-icon">&#127974;</span><b>${escapeHtml(login.label)}</b><button class="login-fix" data-fix-login="${escapeHtml(login.item_id)}">Choose accounts</button>
      <span data-remove-login="${escapeHtml(login.item_id)}" data-login-label="${escapeHtml(login.label)}" data-swipe-label="Remove" hidden></span></div>`).join("")
    + `<div class="small alerts-hint">Swipe a login to remove it. Each linked login can cost a monthly fee once Plaid is on a paid plan; removing it stops that fee.</div>`;
}

async function openLinkedLogins() {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet logins-sheet";
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:#4ade80">&#128279;</span><span>Linked bank logins</span></div>
    <div class="logins-body small">Asking the relay...</div></div>`;
  cover.addEventListener("click", (event) => { if (event.target === cover) cover.remove(); });
  document.body.appendChild(cover);
  try {
    const { logins } = await askRelayFor("/logins");
    cover.querySelector(".logins-body").innerHTML = linkedLoginsBodyHtml(logins);
  } catch (error) {
    cover.querySelector(".logins-body").textContent = error.message;
  }
}

document.getElementById("linked-logins-button").addEventListener("click", openLinkedLogins);
// "Choose accounts" opens the relay's link page in update mode for that login (add a card the bank stopped sharing).
document.addEventListener("click", (event) => {
  const fixButton = event.target.closest("[data-fix-login]");
  if (!fixButton) return;
  const address = localStorage.getItem(RELAY_ADDRESS_KEY);
  if (!address) return;
  window.open(address.replace(/\/$/, "") + "/link?update=" + encodeURIComponent(fixButton.dataset.fixLogin), "_blank");
  showToast("Pick the accounts to share, then come back and refresh.");
});
function showLiveBalancesLabel() {
  document.getElementById("settings-live-value").textContent = alwaysLiveBalances() ? "Every refresh" : "First refresh each day";
  document.getElementById("settings-live-switch").classList.toggle("is-on", alwaysLiveBalances());
}
showLiveBalancesLabel();
document.getElementById("live-balances-button").addEventListener("click", () => {
  localStorage.setItem(ALWAYS_LIVE_BALANCES_KEY, alwaysLiveBalances() ? "off" : "on");
  showLiveBalancesLabel();
  showToast(alwaysLiveBalances() ? "Every refresh now asks your bank for live balances" : "Only the first refresh each day is live");
});

// ---- Share with a spouse: both phones use the same relay and app key, which keeps one shared copy of the typed settings ----
// Each section (bills, cards, budgets...) carries a time; the newer change wins. Looks (theme, menu) stay per phone.
const SYNC_ON_KEY = "finance_sync_on", SYNC_STATE_KEY = "finance_sync_state";
const SYNC_PULL_EVERY_SECONDS = 20;
let syncPushTimer = null, syncIsRunning = false, syncLastAttemptMs = 0, syncLastProblem = "";

function syncIsOn() { return localStorage.getItem(SYNC_ON_KEY) === "yes" && Boolean(localStorage.getItem(RELAY_ADDRESS_KEY)); }
function readSyncState() {
  try { return JSON.parse(localStorage.getItem(SYNC_STATE_KEY)) || null; } catch (error) { return null; }
}

function scheduleSyncPush() {
  if (!syncIsOn() || syncIsRunning) return;
  clearTimeout(syncPushTimer);
  syncPushTimer = setTimeout(() => syncWithSpouse(true), 2500);
}

async function syncWithSpouse(quiet) {
  if (!syncIsOn() || syncIsRunning) return;
  syncIsRunning = true;
  syncLastAttemptMs = Date.now();
  try {
    const settings = loadSettings();
    if (!settings) return;
    syncLastProblem = "";
    const now = Date.now();
    let merged = null;
    for (let attempt = 1; attempt <= 3 && !merged; attempt++) {
      const savedState = readSyncState();
      const remote = (await askRelayFor("/sync")).payload;
      // A phone joining for the first time takes what the relay already has, so its blank start never wins.
      const snapshot = savedState ? savedState.snapshot : (remote ? snapshotOfSections(settings) : {});
      const stamps = stampChangedSections(settings, snapshot, savedState ? savedState.stamps : {}, now);
      const attemptMerge = mergeSynced(settings, stamps, remote, now);
      try {
        // The relay refuses a save made on top of an older copy (the other phone saved in between): pull, merge, try again.
        if (attemptMerge.relayNeedsUpdate || !remote) await askRelayFor("/sync", { method: "PUT", body: JSON.stringify({ settings: syncedPart(attemptMerge.settings), stamps: attemptMerge.stamps, saved_ms: now, base_version: remote ? remote.version || 0 : 0 }) });
        merged = attemptMerge;
      } catch (error) {
        if (error.code !== "SYNC_CONFLICT" || attempt === 3) throw error;
      }
    }
    if (merged.phoneChanged) localStorage.setItem(STORAGE_KEY, JSON.stringify(merged.settings));
    localStorage.setItem(SYNC_STATE_KEY, JSON.stringify({ snapshot: snapshotOfSections(merged.settings), stamps: merged.stamps, last_ms: now }));
    if (merged.phoneChanged) { showEverything(); showToast("Updated from the other phone"); }
    else if (!quiet) showToast("Already in sync");
  } catch (error) {
    syncLastProblem = error.message === "Load failed" ? "Could not reach the relay (redeploy it?)" : (error.message || "Could not sync");
    if (!quiet) showToast(syncLastProblem);
  } finally {
    syncIsRunning = false;
    showSettingsSummary();
  }
}

function showSyncLabel() {
  const state = readSyncState();
  document.getElementById("settings-sync-value").textContent = syncIsOn() ? (syncLastProblem ? `On · ${syncLastProblem}` : state ? `On · synced ${minutesAgoText((Date.now() - state.last_ms) / 60000)}` : "On · syncing...") : "Off · same relay and key on both phones";
  document.getElementById("settings-sync-switch").classList.toggle("is-on", syncIsOn());
  document.getElementById("sync-now-button").hidden = !syncIsOn();
}
document.getElementById("sync-button").addEventListener("click", () => {
  if (!localStorage.getItem(RELAY_ADDRESS_KEY)) { showToast("Connect the relay first"); return; }
  localStorage.setItem(SYNC_ON_KEY, syncIsOn() ? "no" : "yes");
  showSyncLabel();
  if (syncIsOn()) { showToast("Syncing..."); syncWithSpouse(false); } else showToast("Sync is off. Each phone keeps its own copy.");
});
document.getElementById("sync-now-button").addEventListener("click", () => { showToast("Syncing..."); syncWithSpouse(false); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - syncLastAttemptMs > SYNC_PULL_EVERY_SECONDS * 1000) syncWithSpouse(true);
});
syncWithSpouse(true);

// The swipe's Remove presses this hidden control. Removing can't be undone without linking again, so it asks first.
document.addEventListener("click", async (event) => {
  const control = event.target.closest("[data-remove-login]");
  if (!control) return;
  event.stopPropagation();
  const label = control.dataset.loginLabel;
  const answer = await askChoice(`Remove ${label}?`, [
    { title: "Remove", detail: "Stops its bank data and its monthly fee. You can link it again later.", value: "remove" },
    { title: "Keep", detail: "Leave it linked.", value: "keep" },
  ]);
  if (answer !== "remove") { closeSwipedRows(); return; }
  try {
    await askRelayFor("/remove", { method: "POST", body: JSON.stringify({ item_id: control.dataset.removeLogin }) });
    showToast(`${label} removed.`);
    const openSheet = document.querySelector(".logins-sheet");
    if (openSheet) openSheet.querySelector(".logins-body").innerHTML = linkedLoginsBodyHtml((await askRelayFor("/logins")).logins);
  } catch (error) {
    showToast("Could not remove: " + error.message);
  }
}, true);

document.getElementById("refresh-button").addEventListener("click", () => refreshFromBank());
document.getElementById("refresh-top-button").addEventListener("click", () => refreshFromBank());
document.getElementById("undo-refresh-button").addEventListener("click", () => {
  const before = localStorage.getItem(BEFORE_REFRESH_KEY);
  if (!before) { document.getElementById("refresh-note").textContent = "Nothing to undo."; return; }
  saveSettings(JSON.parse(before));
  document.getElementById("refresh-note").textContent = "Put back what you had before the last refresh.";
  showEverything();
});

// Refresh by itself when the app opens or comes back to the front, at most every 30 minutes. Never asks questions.
function refreshIfStale() {
  const minutesSince = (Date.now() - Number(localStorage.getItem(LAST_REFRESH_KEY) || 0)) / 60000;
  if (document.visibilityState === "visible" && minutesSince >= AUTO_REFRESH_AFTER_MINUTES) refreshFromBank(true);
}
document.addEventListener("visibilitychange", refreshIfStale);
refreshIfStale();

// ---- Settings at a glance: the status pills up top and the small grey value under each row. Filled each time Settings opens.
const LAST_BACKUP_KEY = "finance_os_last_backup_ms";

function shortDateFromMs(milliseconds) {
  return new Date(milliseconds).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function showSettingsSummary() {
  const settings = loadSettings();
  const setValue = (id, text) => { const element = document.getElementById(id); if (element) element.textContent = text; };
  const relayAddress = localStorage.getItem(RELAY_ADDRESS_KEY);
  const lastRefresh = Number(localStorage.getItem(LAST_REFRESH_KEY) || 0);
  const lastBackup = Number(localStorage.getItem(LAST_BACKUP_KEY) || 0);
  const pinIsOn = Boolean(localStorage.getItem("finance_os_pin"));
  const daysSinceBackup = lastBackup ? Math.floor((Date.now() - lastBackup) / 86400000) : null;
  const pills = [
    ["&#127974;", relayAddress ? (lastRefresh ? `Bank · ${minutesAgoText((Date.now() - lastRefresh) / 60000)}` : "Bank connected") : "Bank not linked", relayAddress ? "good" : "quiet", "connect-relay-button"],
    ["&#128230;", lastBackup ? `Backed up ${daysSinceBackup === 0 ? "today" : shortDateFromMs(lastBackup)}` : "No backup yet", lastBackup && daysSinceBackup < 30 ? "good" : "warn", "export-backup-button"],
    ["&#128274;", pinIsOn ? "PIN on" : "No PIN", pinIsOn ? "good" : "quiet", "set-pin-button"],
  ];
  document.getElementById("settings-status").innerHTML = `<b class="settings-status-title">At a glance</b><div class="settings-pills">${pills.map(([icon, text, tone, target]) => `<button class="settings-pill is-${tone}" data-settings-jump="${target}"><span>${icon}</span>${text}</button>`).join("")}</div>`;
  setValue("settings-refresh-value", !relayAddress ? "Connect a relay first" : lastRefresh ? `Last ${minutesAgoText((Date.now() - lastRefresh) / 60000)}` : "Not refreshed yet");
  setValue("settings-relay-value", relayAddress ? "Connected" : "Not connected · optional");
  for (const bankOnlyRow of document.querySelectorAll("#page-settings .needs-relay")) bankOnlyRow.hidden = !relayAddress; // refresh, logins and live balances wait for a relay
  showLiveBalancesLabel();
  showSyncLabel();
  if (settings) {
    const essentials = setupEssentials(settings);
    const doneCount = essentials.filter((item) => item.done).length;
    setValue("settings-setup-value", doneCount === essentials.length ? "All basics done" : `${doneCount} of ${essentials.length} basics done`);
    const theme = settings.theme || {};
    setValue("settings-theme-value", `${({ dark: "Dark", light: "Light", auto: "Matches your phone" })[theme.mode] || "Dark"} · ${theme.style === "classic" ? "Classic" : "Playful"}`);
    setValue("settings-menu-value", settings.hidden_tabs.length ? `${plural(settings.hidden_tabs.length, "tab")} hidden` : "All tabs shown");
    const kindsOn = Object.values(notificationPrefs(settings).kinds).filter((kind) => kind.on).length;
    setValue("settings-alerts-value", `${kindsOn} of ${Object.keys(ALERT_KINDS).length} alerts on`);
  } else {
    for (const id of ["settings-setup-value", "settings-theme-value", "settings-menu-value", "settings-alerts-value"]) setValue(id, "Start set-up first");
  }
  setValue("settings-pin-title", pinIsOn ? "Change PIN" : "Set a PIN");
  setValue("settings-pin-value", pinIsOn ? "Asked each time the app opens" : "Keep the app private on this phone");
  document.getElementById("remove-pin-button").hidden = !pinIsOn;
  const lastCloudBackup = Number(localStorage.getItem(CLOUD_BACKUP_MS_KEY) || 0);
  setValue("relay-restore-value", lastCloudBackup ? `Saved automatically · last ${shortDateFromMs(lastCloudBackup)}` : "Saved automatically after a refresh");
  setValue("settings-backup-value", lastBackup ? `Last ${shortDateFromMs(lastBackup)}${daysSinceBackup >= 30 ? " · time for a new one" : ""}` : "Save one file to Files or iCloud");
  const versionTag = ((document.querySelector('script[src*="app.js"]') || {}).src || "").split("v=")[1] || "";
  setValue("settings-version-value", versionTag ? `Get the newest files · ${versionTag}` : "Get the newest files");
}

// A status pill jumps to its row and gives it a short glow.
document.addEventListener("click", (event) => {
  const pill = event.target.closest("[data-settings-jump]");
  if (!pill) return;
  const row = document.getElementById(pill.dataset.settingsJump);
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  row.classList.remove("is-glowing");
  void row.offsetWidth;
  row.classList.add("is-glowing");
});

// Top bar: always reachable. It slides away while you scroll down a long page and comes back when you scroll up
// a little or tap an empty part of the page, like most phone apps.
(function keepTopBarReachable() {
  const topBar = document.getElementById("top-bar");
  if (!topBar) return;
  let lastScrollY = window.scrollY;
  const showTopBar = () => topBar.classList.remove("is-tucked");
  window.addEventListener("scroll", () => {
    if (document.documentElement.classList.contains("sheet-open")) return;
    const scrollY = window.scrollY;
    const movedBy = scrollY - lastScrollY;
    if (scrollY < topBar.offsetHeight) showTopBar();
    else if (movedBy > 8) topBar.classList.add("is-tucked");
    else if (movedBy < -8) showTopBar();
    if (Math.abs(movedBy) > 8 || scrollY < topBar.offsetHeight) lastScrollY = scrollY;
  }, { passive: true });
  document.addEventListener("click", (event) => {
    if (!topBar.classList.contains("is-tucked")) return;
    if (event.target.closest("button, a, input, select, textarea, label, summary, details, [data-charge-id], [data-bill-source], [data-setup-hold], [data-item-hold], .date-cover, #side-menu")) return;
    showTopBar();
  });
})();
