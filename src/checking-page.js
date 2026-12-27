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
const checkingLinkHtml = (opens, title, detail) => `<button class="checking-link" ${opens}><span><b>${title}</b><em>${detail}</em></span><i aria-hidden="true">&#8250;</i></button>`;
const checkingDaysLinkHtml = checkingLinkHtml("data-open-checking-days", "Last 10 days", "What came in and went out, day by day");
const checkingSheetLinksHtml = `<div class="checking-links">${checkingLinkHtml("data-open-checking-why", "How this number adds up", "The bank's number and the app's")}${checkingDaysLinkHtml}</div>`;

const signedMoney = (amount) => `${amount > 0 ? "+" : ""}${formatMoney(amount)}`;
const cardPaymentName = (payment) => escapeHtml(`${payment.name || "Card"} payment`);

function heldPaymentHtml(payment) {
  const isLate = todayText() > payment.expected_by;
  const when = `Paid on the card ${shortMonthDay(payment.date)}. ${!payment.is_counted ? "You said not to count it." : isLate ? "Later than usual; still not on checking." : `Should leave checking by about ${shortMonthDay(payment.expected_by)}.`}`;
  return `<div class="checking-step${payment.is_counted ? "" : " is-off"}"><span><b>${cardPaymentName(payment)}</b><em>${when}</em>
      <button class="checking-count" data-count-payment="${escapeHtml(payment.id)}">${payment.is_counted ? "Don't count this one" : "Count it again"}</button></span><b class="checking-amount">${formatMoney(-payment.amount)}</b></div>`;
}

function balanceTimesHtml() {
  const times = Object.values(readJsonFromStorage(BALANCE_TIMES_KEY, {}));
  if (!times.length) return "";
  const rows = times.map((time) => `<div class="checking-time"><span>${escapeHtml(time.label)}</span><span>${readTimeText(time.ms)}${time.is_live === false ? " &middot; saved copy" : ""}</span></div>`).join("");
  const savedCopyNote = times.some((time) => time.is_live === false) ? `<p>A saved copy can be a few hours older than its time.</p>` : "";
  return `<details class="checking-times"><summary>When each balance was read</summary>${rows}${savedCopyNote}</details>`;
}

function checkingWhyHtml(settings) {
  const { app, bank, held, pending, other } = checkingNumberParts(settings);
  const checkingTime = Object.values(readJsonFromStorage(BALANCE_TIMES_KEY, {})).find((time) => time.label === "Checking");
  const lastRefreshMs = checkingTime ? checkingTime.ms : Number(localStorage.getItem(LAST_REFRESH_KEY)) || 0;
  const hero = `<div class="checking-hero"><span class="small">Checking in the app</span><div class="big-number">${moneyHtml(app)}</div><span class="small">${bank === null ? "Typed in, or from your other phone" : Math.abs(app - bank) < 0.005 ? "Same as your bank" : `${formatMoney(Math.abs(app - bank))} ${app < bank ? "less" : "more"} than your bank`}</span></div>`;
  if (bank === null) return hero + `<p class="checking-quiet">Link your bank in Settings to compare it here.</p>`;
  // Right after an app update the payments held back are not saved by name yet; the next refresh saves them.
  const isHeldBeforeUpdate = other < 0 && !readJsonFromStorage(CHECKING_HELD_DAYS_KEY, {})[settings.starting_balances.as_of_date];
  const [otherTitle, otherDetail] = isHeldBeforeUpdate ? ["Card payment on its way", "Refresh to see which one"] : ["Changed since", "Typed in, undone or from your other phone"];
  const steps = `<div class="checking-steps"><div class="checking-step"><span><b>Bank says</b><em>${lastRefreshMs ? `as of ${readTimeText(lastRefreshMs)}` : "last refresh"}</em></span><b class="checking-amount">${formatMoney(bank)}</b></div>
    ${held.map(heldPaymentHtml).join("")}
    ${Math.abs(other) >= 0.005 ? `<div class="checking-step"><span><b>${otherTitle}</b><em>${otherDetail}</em></span><b class="checking-amount">${signedMoney(other)}</b></div>` : ""}
    <div class="checking-step is-total"><span><b>App shows</b></span><b class="checking-amount">${formatMoney(app)}</b></div></div>`;
  const pendingNote = checkingTime && checkingTime.is_posted_only ? "Your bank sent only its posted balance, so these may not be in it yet" : "Already in the bank's number, so not taken off again";
  const pendingRows = pending.length ? `<div class="checking-pending"><b>Pending going out</b><em>${pendingNote}</em>${pending.map((charge) => checkingLineHtml({ id: charge.transaction_id, amount: -charge.amount, pending: true }, charge)).join("")}</div>` : "";
  return hero + steps + pendingRows + `<div class="checking-links">${checkingDaysLinkHtml}</div>` + balanceTimesHtml();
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
const upOrDownText = (amount) => (amount === 0 ? "no change" : `${amount > 0 ? "up" : "down"} ${formatMoney(Math.abs(amount))}`);
// "bank down $200.00 + card payment on its way $700.00". Empty when the bank's change is the whole story.
function checkingPartsText(parts) {
  if (!parts || Math.abs(parts.heldChange) < 0.01) return "";
  return `bank ${upOrDownText(parts.bankChange)} ${parts.heldChange < 0 ? `+ card payment on its way ${formatMoney(-parts.heldChange)}` : `(${formatMoney(parts.heldChange)} was already off here)`}`;
}
// Since yesterday > Checking: the bank's lines first, then the app's own part.
function checkingChangeRows(settings, parts, checkingChange, compareDate) {
  if (!parts) return [{ title: "Change", sub: "", amount: signedMoney(checkingChange) }];
  const transactions = loadTransactionStore().transactions;
  const newDays = lastCheckingDays(settings).filter((day) => day.date > compareDate);
  const lines = newDays.flatMap((day) => day.lines).map((line) => ({ title: escapeHtml(merchantName(transactions[line.id])), sub: `${shortMonthDay(line.date)}${line.pending ? " &middot; pending" : ""}`, amount: signedMoney(line.amount) }));
  const unlisted = timingCents(parts.bankChange - newDays.flatMap((day) => day.lines).reduce((sum, line) => sum + line.amount, 0));
  if (Math.abs(unlisted) >= 0.01) lines.push({ title: "Not listed by the bank yet", sub: "its balance moved first", amount: signedMoney(unlisted) });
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
  return `<button class="checking-line" data-checking-line="${escapeHtml(line.id)}"><span>${escapeHtml(merchantName(transaction))}${line.pending ? ` <em>pending</em>` : ""}</span><b class="${line.amount > 0 ? "positive" : ""}">${signedMoney(line.amount)}</b></button>`;
}

function checkingDayHtml(day, transactions) {
  const dayName = day.date === todayText() ? "Today" : day.date === addDays(todayText(), -1) ? "Yesterday" : formatDate(day.date);
  const lines = [...day.lines].sort((first, second) => Math.abs(second.amount) - Math.abs(first.amount)).map((line) => checkingLineHtml(line, transactions[line.id])).join("");
  const counted = day.held.filter((payment) => payment.is_counted);
  const appNote = Math.abs(day.app_balance - day.balance) < 0.005 ? "" : `<div class="checking-day-note"><span>App showed <b>${formatMoney(day.app_balance)}</b></span><em>${counted.length ? `${counted.map((payment) => `${cardPaymentName(payment)} ${formatMoney(payment.amount)}`).join(" and ")} on its way` : "a card payment was on its way"}</em></div>`;
  const unlisted = Math.abs(day.unlisted) < 0.01 ? "" : `<div class="checking-line is-plain"><span>Not listed by the bank yet</span><b>${signedMoney(day.unlisted)}</b></div>`;
  return `<details class="checking-day"><summary><span><b>${dayName}</b><em>${checkingDayHeadline(day, formatMoney)}</em></span><span class="checking-day-end"><b>${formatMoney(day.balance)}</b>${appNote ? `<em>app ${formatMoney(day.app_balance)}</em>` : ""}</span></summary>
    <div class="checking-day-body">${lines}${unlisted}${lines || unlisted ? "" : `<p class="checking-quiet">Nothing came in or went out.</p>`}${appNote}${day.is_worked_out ? `<p class="checking-quiet">App not refreshed that day; worked out from the bank's lines.</p>` : ""}</div></details>`;
}

function lastTenDaysHtml(settings) {
  const days = lastCheckingDays(settings);
  if (!days.length) return `<p class="checking-quiet">Your days show here after the next bank refresh.</p>`;
  const transactions = loadTransactionStore().transactions;
  const change = timingCents(days.reduce((sum, day) => sum + day.change, 0));
  return `<div class="checking-hero"><span class="small">Bank balance, 10 days</span><div class="big-number">${change === 0 ? "No change" : `${change > 0 ? "&#9650;" : "&#9660;"} ${moneyHtml(Math.abs(change))}`}</div><span class="small">${formatMoney(days[days.length - 1].balance - days[days.length - 1].change)} to ${formatMoney(days[0].balance)}</span></div>
    <div class="checking-days">${days.map((day) => checkingDayHtml(day, transactions)).join("")}</div>`;
}

function openCheckingSheet(title, bodyHtml) {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker";
  cover.innerHTML = `<div class="date-box checking-sheet" role="dialog" aria-label="${title}"><div class="sheet-title-row"><div class="date-question">${title}</div><button class="sheet-header-action" data-close-checking>Done</button></div><div class="checking-body">${bodyHtml(loadSettings())}</div></div>`;
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-close-checking]")) { cover.remove(); return; }
    const countButton = event.target.closest("[data-count-payment]");
    if (!countButton) return;
    setPaymentCounted(countButton.dataset.countPayment, countButton.textContent === "Count it again");
    cover.querySelector(".checking-body").innerHTML = bodyHtml(loadSettings());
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
