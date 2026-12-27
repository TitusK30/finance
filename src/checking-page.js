// Explaining the checking number: the "How this number adds up" sheet, the "Last 10 days" sheet, and what they remember on this
// phone. The math is in bank-timing.js; every number here comes from data already on the phone (nothing extra is asked of the bank).

const CHECKING_HELD_DAYS_KEY = "finance_checking_held_days"; // { day: held card payments }, next to the bank's balance per day
const NOT_COUNTED_PAYMENTS_KEY = "finance_card_payments_not_counted"; // { payment id: the day you said so }
const BALANCE_TIMES_KEY = "finance_balance_times"; // { account id: { label, ms, is_live, is_posted_only } }

const newestDays = (valuesByDay, dayCount) => Object.fromEntries(Object.entries(valuesByDay).sort(([first], [second]) => first.localeCompare(second)).slice(-dayCount));

function rememberHeldPayments(held) {
  localStorage.setItem(CHECKING_HELD_DAYS_KEY, JSON.stringify(newestDays({ ...readJsonFromStorage(CHECKING_HELD_DAYS_KEY, {}), [todayText()]: held }, 30)));
}
function heldPaymentsOn(date) {
  return readJsonFromStorage(CHECKING_HELD_DAYS_KEY, {})[date] || [];
}

// When each balance was read. An account whose bank did not answer keeps its older time, so the app never calls it fresh.
function rememberBalanceTimes(settings, refresh) {
  const masks = settings.account_masks || {};
  const labelOf = (account) => {
    if (account.type === "depository") return account.mask === masks.checking ? "Checking" : account.mask === masks.savings ? "Savings" : account.name;
    const cardKey = Object.keys(settings.credit_cards).find((key) => (settings.card_masks || {})[key] === account.mask);
    return account.type === "credit" && cardKey ? settings.credit_cards[cardKey].display_name : account.name;
  };
  const times = (refresh.problems || []).length ? readJsonFromStorage(BALANCE_TIMES_KEY, {}) : {};
  const readMs = Date.parse(refresh.as_of) || Date.now();
  for (const account of refresh.accounts) {
    times[account.account_id] = { label: labelOf(account) || "Account", ms: Date.parse(account.balance_updated_at) || readMs, is_live: account.balance_is_live, is_posted_only: account.available == null };
  }
  localStorage.setItem(BALANCE_TIMES_KEY, JSON.stringify(times));
}

// "10:31 AM" today, "yesterday", or "Dec 20".
function readTimeText(ms) {
  const readAt = new Date(ms);
  const readDay = new Date(ms - readAt.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (readDay === todayText()) return readAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return readDay === addDays(todayText(), -1) ? "yesterday" : shortMonthDay(readDay);
}

// ---- The number, taken apart ----

// { app, bank (null when no bank balance is saved), held, pending (outgoing, listed by the bank), other (a leftover: typed in or restored) }
function checkingNumberParts(settings) {
  const { checking_balance: app, as_of_date: asOfDate } = settings.starting_balances;
  const bank = readJsonFromStorage(CHECKING_BANK_DAYS_KEY, {})[asOfDate] ?? null;
  const held = bank === null ? [] : heldPaymentsOn(asOfDate);
  const store = loadTransactionStore();
  const isCheckingLine = timingIsChecking(store, (settings.account_masks || {}).checking);
  return { app, bank, held, pending: pendingCharges(store).filter(isCheckingLine), other: bank === null ? 0 : timingCents(app - bank + heldTotalOf(held)) };
}

// "bank says $900.00" when the app's number is another one, else "".
function checkingBankNote(settings) {
  const bank = readJsonFromStorage(CHECKING_BANK_DAYS_KEY, {})[settings.starting_balances.as_of_date];
  return typeof bank === "number" && Math.abs(bank - settings.starting_balances.checking_balance) >= 0.005 ? `bank says ${formatMoney(bank)}` : "";
}
const checkingBankNoteHtml = (settings) => (checkingBankNote(settings) ? `<div class="checking-bank-note">${checkingBankNote(settings)}</div>` : "");
const checkingWhyButtonHtml = `<button class="checking-why-button" data-open-checking-why>How is this worked out &#8250;</button>`;

// The pieces both sheets and Since yesterday are made of. A row: words, an amount that is never cut, and a chevron when it opens something.
const checkingRowInsideHtml = (title, detail, amount, amountClass = "") => `<span class="checking-words"><b>${title}</b>${detail ? `<em>${detail}</em>` : ""}</span><span class="checking-amount ${amountClass}">${amount}</span>`;
const checkingRowHtml = (opens, title, detail = "", amount = "", amountClass = "") => `<button class="checking-row" ${opens}>${checkingRowInsideHtml(title, detail, amount, amountClass)}<i class="checking-chevron" aria-hidden="true"></i></button>`;
const checkingFoldHtml = (key, summaryInside, body, foldClass = "") => `<details class="checking-fold ${foldClass}" data-checking-fold="${key}"><summary class="checking-row">${summaryInside}<i class="checking-chevron" aria-hidden="true"></i></summary><div class="checking-fold-body">${body}</div></details>`;
const checkingLeadHtml = (label, bigHtml, status) => `<div class="checking-lead"><span>${label}</span><b>${bigHtml}</b>${status}</div>`;
const checkingStatusHtml = (mood, text) => `<span class="checking-status ${mood}"><i class="checking-dot" aria-hidden="true"></i>${text}</span>`;
const checkingWhyRowHtml = checkingRowHtml("data-open-checking-why", "How this number adds up");
const checkingDaysRowHtml = checkingRowHtml("data-open-checking-days", "Last 10 days");

const signedMoney = (amount) => `${amount > 0 ? "+" : ""}${formatMoney(amount)}`;
const cardPaymentName = (payment) => escapeHtml(`${payment.name || "Card"} payment`);

function heldPaymentHtml(payment) {
  const isLate = todayText() > payment.expected_by;
  const when = !payment.is_counted ? "Not counted" : `Posted ${shortMonthDay(payment.date)} &middot; ${isLate ? "later than usual" : `due out by ${shortMonthDay(payment.expected_by)}`}`;
  return `<div class="checking-item${payment.is_counted ? "" : " is-off"}">${checkingRowInsideHtml(escapeHtml(payment.name || "Card payment"), when, formatMoney(-payment.amount))}
      <button class="checking-count" data-count-payment="${escapeHtml(payment.id)}" data-count-again="${!payment.is_counted}">${payment.is_counted ? "Don't count this one" : "Undo, count it again"}</button></div>`;
}

// One quiet line; every account's own time is behind the tap.
function balanceTimesHtml() {
  const times = Object.values(readJsonFromStorage(BALANCE_TIMES_KEY, {})).sort((first, second) => first.ms - second.ms);
  if (!times.length) return "";
  const oldest = readTimeText(times[0].ms), newest = readTimeText(times[times.length - 1].ms);
  const rows = times.map((time) => `<div class="checking-time"><span>${escapeHtml(time.label)}</span><span>${readTimeText(time.ms)}${time.is_live === false ? " &middot; saved copy" : ""}</span></div>`).join("");
  const savedCopyNote = times.some((time) => time.is_live === false) ? `<p class="checking-quiet">A saved copy can be a few hours older than its time.</p>` : "";
  return checkingFoldHtml("times", `<span>${oldest === newest ? `All balances read ${newest}` : `Balances read ${oldest} to ${newest}`}</span>`, rows + savedCopyNote, "checking-times");
}

function checkingWhyHtml(settings) {
  const { app, bank, held, pending, other } = checkingNumberParts(settings);
  const checkingTime = Object.values(readJsonFromStorage(BALANCE_TIMES_KEY, {})).find((time) => time.label === "Checking");
  const lastRefreshMs = checkingTime ? checkingTime.ms : Number(localStorage.getItem(LAST_REFRESH_KEY)) || 0;
  if (bank === null) return checkingLeadHtml("Checking", moneyHtml(app), checkingStatusHtml("", "Typed in, or from your other phone")) + `<p class="checking-quiet">Link your bank in Settings to compare it here.</p>`;
  // Right after an app update the payments held back are not saved by name yet; the next refresh saves them.
  const isHeldBeforeUpdate = other < 0 && !readJsonFromStorage(CHECKING_HELD_DAYS_KEY, {})[settings.starting_balances.as_of_date];
  const [otherTitle, otherDetail] = isHeldBeforeUpdate ? ["Card payment on its way", "Refresh to see which one"] : ["Changed since", "Typed in, undone or from your other phone"];
  const heldTotal = heldTotalOf(held), hasOther = Math.abs(other) >= 0.005, isSame = Math.abs(app - bank) < 0.005;
  const status = isSame ? checkingStatusHtml("is-same", "Matches your bank")
    : checkingStatusHtml("is-different", isHeldBeforeUpdate || !hasOther ? `${formatMoney(bank - app)} on its way out` : `${formatMoney(Math.abs(app - bank))} ${app < bank ? "less" : "more"} than your bank`);
  const sumLine = (label, detail, amount, lineClass = "") => `<div class="checking-sum ${lineClass}"><span>${label}${detail ? ` <em>${detail}</em>` : ""}</span><b>${amount}</b></div>`;
  const sum = `<div class="checking-sums">${sumLine("Bank says", lastRefreshMs ? readTimeText(lastRefreshMs) : "last refresh", formatMoney(bank))}
    ${heldTotal ? sumLine("On its way out", "", formatMoney(-heldTotal)) : ""}${hasOther ? sumLine(otherTitle, otherDetail, signedMoney(other)) : ""}
    ${isSame && !hasOther ? "" : sumLine("App shows", "", formatMoney(app), "is-total")}</div>`;
  const heldFold = held.length ? checkingFoldHtml("held", checkingRowInsideHtml(`On its way out (${held.length})`, "", heldTotal ? formatMoney(-heldTotal) : "not counted"), held.map(heldPaymentHtml).join("")) : "";
  const isPostedOnly = checkingTime && checkingTime.is_posted_only;
  const pendingFold = pending.length ? checkingFoldHtml("pending", checkingRowInsideHtml(isPostedOnly ? `Pending (${pending.length})` : `Already in the bank (${pending.length})`, "", formatMoney(-pending.reduce((total, charge) => total + charge.amount, 0))),
    `<p class="checking-quiet">${isPostedOnly ? "Your bank sent only its posted balance, so these may not be in it yet." : "Pending, and already in your bank's number, so not taken off again."}</p>${pending.map((charge) => checkingLineHtml({ id: charge.transaction_id, amount: -charge.amount }, charge)).join("")}`) : "";
  return checkingLeadHtml("Checking", moneyHtml(app), status) + sum + `<div class="checking-list">${heldFold}${pendingFold}${checkingDaysRowHtml}</div>` + balanceTimesHtml();
}

// One tap leaves a held-back payment out (or takes it off again): the number changes at once and stays that way on later refreshes.
function setPaymentCounted(paymentId, isCounted) {
  const settings = loadSettings();
  const asOfDate = settings.starting_balances.as_of_date;
  const heldDays = readJsonFromStorage(CHECKING_HELD_DAYS_KEY, {});
  const payment = (heldDays[asOfDate] || []).find((held) => held.id === paymentId);
  if (!payment || payment.is_counted === isCounted) return;
  const notCounted = readJsonFromStorage(NOT_COUNTED_PAYMENTS_KEY, {});
  if (isCounted) delete notCounted[paymentId]; else notCounted[paymentId] = todayText();
  const recentOnes = Object.entries(notCounted).filter(([, date]) => date >= addDays(todayText(), -30));
  localStorage.setItem(NOT_COUNTED_PAYMENTS_KEY, JSON.stringify(Object.fromEntries(recentOnes)));
  payment.is_counted = isCounted;
  localStorage.setItem(CHECKING_HELD_DAYS_KEY, JSON.stringify(heldDays));
  settings.starting_balances.checking_balance = timingCents(settings.starting_balances.checking_balance + (isCounted ? -payment.amount : payment.amount));
  if (!saveSettings(settings)) return;
  showEverything();
  showToast(`${isCounted ? "Counted again" : "Not counted"}. Checking is ${formatMoney(settings.starting_balances.checking_balance)}.`);
}

// ---- What changed since the last day ----

function checkingChangeSince(settings, compareDate, appBefore) {
  const bankDays = readJsonFromStorage(CHECKING_BANK_DAYS_KEY, {});
  const { checking_balance: appNow, as_of_date: asOfDate } = settings.starting_balances;
  return checkingChangeParts({ appBefore, appNow, rawBefore: bankDays[lastDayBefore(bankDays, addDays(compareDate, 1))], rawNow: bankDays[asOfDate] });
}
// The change in two: what the bank did, and the app's own part. Empty when the bank's change is the whole story.
function checkingSplitHtml(parts) {
  if (!parts || Math.abs(parts.heldChange) < 0.01) return "";
  const chip = (label, amount) => `<div><span>${label}</span><b>${amount === 0 ? "No change" : signedMoney(amount)}</b></div>`;
  return `<div class="checking-split">${chip("Bank", parts.bankChange)}${chip(parts.heldChange < 0 ? "Card payment on its way" : "Already taken off here", parts.heldChange)}</div>`;
}
// Since yesterday > Checking: the bank's lines first, then the app's own part.
function checkingChangeRows(settings, parts, checkingChange, compareDate) {
  if (!parts) return [{ title: "Change", sub: "", amount: signedMoney(checkingChange) }];
  const transactions = loadTransactionStore().transactions;
  const newDays = lastCheckingDays(settings).filter((day) => day.date > compareDate);
  const lines = newDays.flatMap((day) => day.lines).map((line) => ({ title: escapeHtml(shortBankText(merchantName(transactions[line.id]))), sub: `${shortMonthDay(line.date)}${line.pending ? " &middot; pending" : ""}`, amount: signedMoney(line.amount) }));
  const unlisted = timingCents(parts.bankChange - newDays.flatMap((day) => day.lines).reduce((sum, line) => sum + line.amount, 0));
  if (Math.abs(unlisted) >= 0.01) lines.push({ title: "A few items not loaded yet", sub: "the bank's balance moved first", amount: signedMoney(unlisted) });
  if (Math.abs(parts.heldChange) >= 0.01) lines.push(parts.heldChange < 0
    ? { title: "Card payment on its way", sub: "the card shows it paid", amount: signedMoney(parts.heldChange) }
    : { title: "Already off in the app", sub: "a card payment counted earlier", amount: signedMoney(parts.heldChange) });
  return lines;
}

// ---- Last 10 days ----

function lastCheckingDays(settings) {
  const store = loadTransactionStore();
  const payIds = new Set(payDeposits(store, settings, () => true).map((deposit) => deposit.transaction_id));
  const isTransfer = (transaction) => /^TRANSFER/.test(String(transaction.category || "")) || isPeerTransfer(transaction) || isSavingsMove(transaction);
  return checkingDayByDay({
    store, checkingMask: (settings.account_masks || {}).checking, today: todayText(), rawBalancesByDay: readJsonFromStorage(CHECKING_BANK_DAYS_KEY, {}),
    heldByDay: readJsonFromStorage(CHECKING_HELD_DAYS_KEY, {}), homeSnapshotsByDay: readJsonFromStorage(BALANCE_SNAPSHOTS_KEY, {}),
    kindOf: (transaction) => (payIds.has(transaction.transaction_id) ? "paycheck" : isCardPayment(transaction) ? "card" : isTransfer(transaction) ? "transfer" : transaction.amount < 0 ? "deposit" : "charge"),
  });
}

function checkingLineHtml(line, transaction) {
  return `<button class="checking-line" data-checking-line="${escapeHtml(line.id)}"><span>${escapeHtml(shortBankText(merchantName(transaction)))}</span>${line.pending ? `<em>pending</em>` : ""}<b class="checking-amount${line.amount > 0 ? " is-up" : ""}">${signedMoney(line.amount)}</b></button>`;
}
const checkingPlainLineHtml = (label, amount) => `<div class="checking-line is-plain"><span>${label}</span><b class="checking-amount">${amount}</b></div>`;

function checkingDayHtml(day, transactions) {
  const dayName = day.date === todayText() ? "Today" : day.date === addDays(todayText(), -1) ? "Yesterday" : `${new Date(day.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })} ${Number(day.date.slice(8))}`;
  const isMoved = Math.abs(day.change) >= 0.01, isUnlisted = Math.abs(day.unlisted) >= 0.01, isAppDifferent = Math.abs(day.app_balance - day.balance) >= 0.005;
  const headline = escapeHtml(checkingDayHeadline(day, (line) => shortBankText(merchantName(transactions[line.id]))));
  const quietLines = `${isUnlisted ? `<em>a few items not loaded yet</em>` : ""}${isAppDifferent ? `<em>app ${formatMoney(day.app_balance)}</em>` : ""}`;
  const lines = [...day.lines].sort((first, second) => Math.abs(second.amount) - Math.abs(first.amount)).map((line) => checkingLineHtml(line, transactions[line.id])).join("");
  const onItsWay = day.held.filter((payment) => payment.is_counted).map((payment) => `${cardPaymentName(payment)} ${formatMoney(payment.amount)}`).join(" and ");
  return checkingFoldHtml(`day-${day.date}`, `<span class="checking-day-name">${dayName}</span><i class="checking-dot${isMoved ? (day.change > 0 ? " is-up" : " is-down") : ""}" aria-hidden="true"></i><span class="checking-words"><b>${headline}</b>${quietLines}</span><span class="checking-amount${day.change > 0 ? " is-up" : ""}">${isMoved ? signedMoney(day.change) : ""}</span>`,
    `${lines}${isUnlisted ? checkingPlainLineHtml("Not loaded yet", signedMoney(day.unlisted)) : ""}${checkingPlainLineHtml(`Bank balance, ${shortMonthDay(day.date)}`, formatMoney(day.balance))}
    ${isAppDifferent ? checkingPlainLineHtml("App showed", formatMoney(day.app_balance)) + `<p class="checking-quiet">${onItsWay || "A card payment"} ${onItsWay ? "on its way" : "was on its way"}.</p>` : ""}${day.is_worked_out ? `<p class="checking-quiet">App not refreshed that day; worked out from the bank's lines.</p>` : ""}`, "checking-day");
}

function quietDaysHtml(days, transactions) {
  const newest = days[0].date, oldest = days[days.length - 1].date;
  const newestWords = newest === todayText() ? "today" : shortMonthDay(newest);
  return checkingFoldHtml(`quiet-${newest}`, `<span class="checking-words"><b>${days.length} quiet day${days.length === 1 ? "" : "s"}</b></span><span class="checking-amount">${days.length === 1 ? newestWords : `${shortMonthDay(oldest)} to ${newestWords}`}</span>`, days.map((day) => checkingDayHtml(day, transactions)).join(""), "checking-quiet-days");
}

// The bank's balance as one thin line, its first and last amount underneath.
function balanceLineHtml(balances) {
  const low = Math.min(...balances), high = Math.max(...balances);
  const lastFromTop = 28 - ((balances[balances.length - 1] - low) / (high - low || 1)) * 24; // the same scale as sparklineHtml
  return `<div class="checking-trend"><div>${sparklineHtml(balances.map((value) => ({ value })), "var(--checking-color)")}<i style="top:${((lastFromTop / 30) * 100).toFixed(1)}%"></i></div><span>${formatMoney(balances[0])}</span><span>${formatMoney(balances[balances.length - 1])}</span></div>`;
}

function lastTenDaysHtml(settings) {
  const days = lastCheckingDays(settings);
  if (!days.length) return `<p class="checking-quiet">Your days show here after the next bank refresh.</p>`;
  const transactions = loadTransactionStore().transactions;
  const oldestDay = days[days.length - 1];
  const balances = [timingCents(oldestDay.balance - oldestDay.change), ...days.map((day) => day.balance).reverse()];
  const change = timingCents(days[0].balance - balances[0]);
  return `<p class="checking-sentence">${change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} <b>${formatMoney(Math.abs(change))}</b>`} at your bank over ${days.length} days</p>${balanceLineHtml(balances)}
    <div class="checking-list checking-days">${groupQuietDays(days).map((group) => (group.is_quiet ? quietDaysHtml(group.days, transactions) : checkingDayHtml(group.days[0], transactions))).join("")}</div>`;
}

function openCheckingSheet(title, bodyHtml) {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker";
  cover.innerHTML = `<div class="date-box checking-sheet" role="dialog" aria-label="${title}"><div class="sheet-title-row"><div class="date-question">${title}</div><button class="sheet-header-action" data-close-checking>Done</button></div><div class="checking-body">${bodyHtml(loadSettings())}</div></div>`;
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-close-checking]")) { cover.remove(); return; }
    const countButton = event.target.closest("[data-count-payment]");
    if (!countButton) return;
    const openFolds = [...cover.querySelectorAll("[data-checking-fold][open]")].map((fold) => fold.dataset.checkingFold);
    setPaymentCounted(countButton.dataset.countPayment, countButton.dataset.countAgain === "true");
    cover.querySelector(".checking-body").innerHTML = bodyHtml(loadSettings());
    for (const fold of cover.querySelectorAll("[data-checking-fold]")) fold.open = openFolds.includes(fold.dataset.checkingFold);
    const sameButton = [...cover.querySelectorAll("[data-count-payment]")].find((button) => button.dataset.countPayment === countButton.dataset.countPayment);
    if (sameButton) sameButton.focus({ preventScroll: true });
  });
  document.body.appendChild(cover);
}
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-open-checking-why]")) openCheckingSheet("How this number adds up", checkingWhyHtml);
  else if (event.target.closest("[data-open-checking-days]")) openCheckingSheet("Last 10 days", lastTenDaysHtml);
  const line = event.target.closest("[data-checking-line]");
  if (line) chooseCategoryForCharge(line.dataset.checkingLine);
});
document.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-open-checking-why][role='button']")) { event.preventDefault(); event.target.click(); }
});
