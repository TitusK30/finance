// Keeping what the bank found right over time, and asking about its guesses. Math only: no network, no screen.
// 1) A card's statement days when the bank sends none, learned from its own payments (inferCardCycle) plus a statement estimate.
// 2) maintainFromBank: once a day, bank-found pay, bills, subscriptions and card days follow the bank when it changes
//    (a raise, a price rise, a moved bill), new recurring charges are added, and bills that stopped are flagged.
//    It only changes a value that still equals what the bank last wrote; anything the person typed or edited is never touched.
// 3) reviewItemsOf / applyReviewChoice: the "Is this right?" questions and what each answer does.

const reviewTools = typeof module !== "undefined" ? require("./auto-setup.js")
  : { autoShiftDays, autoDaysBetween, autoMedian, autoMostCommon, autoCents, autoLineText, detectPaycheck, detectRecurringCharges, autoAddRecurringItems, autoSeenKey };
const reviewSpending = typeof module !== "undefined" ? require("./spending.js") : { isCardPayment };
const reviewForecast = typeof module !== "undefined" ? require("./forecast.js") : { dueDateForCharge };

const REVIEW_HISTORY_DAYS = 230;
const STALE_AFTER_DAYS = 75;

const reviewCents = (amount) => Math.round(amount * 100) / 100;
const reviewLastDayOf = (dateText) => new Date(Date.UTC(Number(dateText.slice(0, 4)), Number(dateText.slice(5, 7)), 0)).getUTCDate();
// The day of the month, with the last day of any month counting as 31 (a statement that closes "at month end").
function reviewDayKey(dateText) {
  const day = Number(dateText.slice(8, 10));
  return day >= 28 && day === reviewLastDayOf(dateText) ? 31 : day;
}
// How far apart two days of the month are (the 30th and the 1st are neighbors).
function reviewDayGap(first, second) {
  const gap = Math.abs(Math.min(first, 30) - Math.min(second, 30));
  return Math.min(gap, 30 - gap);
}
function reviewIsCloseDay(closeDay, dateText) {
  return Math.min(closeDay, reviewLastDayOf(dateText)) === Number(dateText.slice(8, 10));
}

// ---- Card cycle when the bank sends no statement dates ----
// What a card owed at the end of a day: today's balance minus everything posted after that day.
function cardBalanceOn(charges, currentBalance, dateText) {
  let postedAfter = 0;
  for (const charge of charges) if (charge.date > dateText) postedAfter += charge.amount;
  return reviewCents(currentBalance - postedAfter);
}

// Payment days teach the cycle: a payment made in full equals what the card owed on the statement close day, so the day of
// the month where "balance that day = payment" repeats is the close day. Returns
// { closeDay, dueDay, dueInFollowingMonth, confidence: "high" | "medium" | "low", basis } or null when nothing can be learned.
function inferCardCycle(transactions, account, today) {
  const windowStart = reviewTools.autoShiftDays(today, -REVIEW_HISTORY_DAYS);
  const charges = transactions.filter((charge) => charge.account_id === account.account_id && !charge.pending && charge.date <= today && charge.date >= windowStart);
  const paymentsByDate = {};
  for (const charge of charges) if (charge.amount < 0 && reviewSpending.isCardPayment(charge)) paymentsByDate[charge.date] = (paymentsByDate[charge.date] || 0) - charge.amount;
  const payments = Object.entries(paymentsByDate).map(([date, amount]) => ({ date, amount: reviewCents(amount) })).filter((payment) => payment.amount >= 5).sort((first, second) => second.date.localeCompare(first.date)).slice(0, 8);
  if (!payments.length) return null;

  let closeDay = null, confidence = "low", basis = "";
  if (typeof account.current === "number") {
    const votes = new Map();
    for (const payment of payments) {
      const matchingDays = new Set();
      for (let back = 1; back <= 40; back++) {
        const dateText = reviewTools.autoShiftDays(payment.date, -back);
        if (dateText < windowStart) break;
        if (Math.abs(cardBalanceOn(charges, account.current, dateText) - payment.amount) < 0.01) matchingDays.add(reviewDayKey(dateText));
      }
      for (const day of matchingDays) votes.set(day, (votes.get(day) || 0) + 1);
    }
    const ranked = [...votes.entries()].sort((first, second) => second[1] - first[1] || first[0] - second[0]);
    if (ranked.length && ranked[0][1] >= 2) {
      const topVotes = ranked[0][1];
      const tied = ranked.filter(([, count]) => count === topVotes).map(([day]) => day);
      // Quiet days after a close fit just as well, so a run of neighboring days counts as one answer: take its first day.
      tied.sort((first, second) => first - second);
      closeDay = tied[0];
      const oneRun = tied.every((day, position) => position === 0 || day - tied[position - 1] === 1);
      confidence = oneRun && topVotes >= 3 && topVotes >= payments.length * 0.6 ? "high" : "medium";
      basis = "payments";
    }
  }
  if (!closeDay) {
    // Interest is charged on the statement date.
    const interestDays = charges.filter((charge) => charge.amount > 0 && /interest charge|purchase interest|interest on|finance charge/.test(reviewTools.autoLineText(charge))).map((charge) => reviewDayKey(charge.date));
    const common = reviewTools.autoMostCommon(interestDays);
    if (common.count >= 2) { closeDay = common.value; confidence = "medium"; basis = "interest"; }
  }
  let dueDay = null, dueIsFromPayments = false;
  if (closeDay) {
    // Autopay on the due date: payments 18 to 31 days after a close all land on the same day of the month.
    const lateDays = [];
    for (const payment of payments) {
      let priorClose = null;
      for (let back = 1; back <= 32 && !priorClose; back++) {
        const dateText = reviewTools.autoShiftDays(payment.date, -back);
        if (reviewIsCloseDay(closeDay, dateText)) priorClose = dateText;
      }
      const offset = priorClose ? reviewTools.autoDaysBetween(priorClose, payment.date) : 0;
      if (offset >= 18 && offset <= 31) lateDays.push(reviewDayKey(payment.date));
    }
    const common = reviewTools.autoMostCommon(lateDays);
    if (lateDays.length >= 2 && common.count >= 2) { dueDay = Math.min(common.value, 28); dueIsFromPayments = true; }
  } else if (payments.length >= 3) {
    // Last resort: the usual payment day is the due day, and a statement closes about 25 days before it.
    const common = reviewTools.autoMostCommon(payments.map((payment) => reviewDayKey(payment.date)));
    if (common.count >= Math.ceil(payments.length * 0.6)) {
      dueDay = Math.min(common.value, 28);
      closeDay = Number(reviewTools.autoShiftDays("2026-05-" + String(dueDay).padStart(2, "0"), -25).slice(8, 10));
      confidence = "low"; basis = "payment-days"; dueIsFromPayments = true;
    }
  }
  if (!closeDay) return null;
  if (!dueDay) dueDay = Math.min(Number(reviewTools.autoShiftDays("2026-05-" + String(Math.min(closeDay, 28)).padStart(2, "0"), 25).slice(8, 10)), 28);
  if (basis === "payments" && !dueIsFromPayments && confidence === "high") confidence = "medium";
  return { closeDay, dueDay, dueInFollowingMonth: dueDay <= closeDay, confidence, basis };
}

// What the bank would have said about the last statement, worked out from the card's own history. Needs the card's
// statement days (typed or learned). owed = what the card owed at the last close, less payments since.
function estimateCardStatement(card, account, transactions, today) {
  if (!card || !card.statement_close_day || !card.payment_due_day || typeof account.current !== "number") return null;
  let lastClose = null;
  for (let back = 1; back <= 32 && !lastClose; back++) {
    const dateText = reviewTools.autoShiftDays(today, -back);
    if (reviewIsCloseDay(card.statement_close_day, dateText)) lastClose = dateText;
  }
  if (!lastClose) return null;
  const charges = transactions.filter((charge) => charge.account_id === account.account_id && !charge.pending && charge.date <= today);
  if (!charges.some((charge) => charge.date <= lastClose)) return null; // the history does not reach back past that close
  const after = charges.filter((charge) => charge.date > lastClose);
  const netAfter = after.reduce((sum, charge) => sum + charge.amount, 0);
  const payments = after.filter((charge) => charge.amount < 0 && reviewSpending.isCardPayment(charge));
  const paidAfter = reviewCents(payments.reduce((sum, charge) => sum - charge.amount, 0));
  const lastPaymentDate = payments.map((charge) => charge.date).sort().pop() || null;
  return {
    statement_balance: Math.max(0, reviewCents(account.current - netAfter)),
    statement_issue_date: lastClose,
    next_due_date: reviewForecast.dueDateForCharge(card, lastClose),
    last_payment_date: lastPaymentDate,
    last_payment_amount: paidAfter,
  };
}

// { mask: estimate } for every card the bank sent without statement details and that has statement days.
function statementEstimatesFor(settings, bankAccounts, transactions, today) {
  const estimates = {};
  for (const account of bankAccounts) {
    if (account.type !== "credit" || (account.statement_balance != null && account.statement_issue_date)) continue;
    const cardKey = Object.keys(settings.card_masks || {}).find((key) => settings.card_masks[key] === account.mask);
    const estimate = cardKey ? estimateCardStatement((settings.credit_cards || {})[cardKey], account, transactions, today) : null;
    if (estimate) estimates[account.mask] = estimate;
  }
  return estimates;
}

// ---- Keeping bank-found values current ----
const sameValue = (first, second) => JSON.stringify(first) === JSON.stringify(second);

function maintainPay(settings, transactions, accounts, today, changes) {
  const paycheck = settings.paycheck || {};
  const read = paycheck.bank_read;
  if (!read) return;
  const pay = reviewTools.detectPaycheck(transactions, accounts, today, (settings.account_masks || {}).checking);
  if (!pay) return;
  const untouched = (field) => sameValue(paycheck[field], read[field]);
  const scheduleFields = ["frequency", "pay_weekday", "biweekly_start_date", "semimonthly_days", "month_day"];
  const sameSchedule = pay.paycheck.frequency === paycheck.frequency && pay.paycheck.pay_weekday === paycheck.pay_weekday
    && sameValue(pay.paycheck.semimonthly_days, paycheck.semimonthly_days) && pay.paycheck.month_day === paycheck.month_day
    && (paycheck.frequency !== "biweekly" || !paycheck.biweekly_start_date || reviewTools.autoDaysBetween(paycheck.biweekly_start_date, pay.paycheck.biweekly_start_date) % 14 === 0);
  if (read.frequency && scheduleFields.every(untouched) && !sameSchedule && pay.confidence.schedule === "high") {
    for (const field of scheduleFields) {
      delete paycheck[field]; delete read[field];
      if (pay.paycheck[field] !== undefined) { paycheck[field] = pay.paycheck[field]; read[field] = pay.paycheck[field]; }
    }
    changes.push("Your pay schedule changed, so it was updated.");
  } else if (sameSchedule && pay.confidence.schedule === "high" && (read.review || []).includes("schedule") && scheduleFields.every(untouched)) {
    read.review = read.review.filter((part) => part !== "schedule");
  }
  const moved = (oldAmount, newAmount, share) => oldAmount > 0 && Math.abs(newAmount - oldAmount) / oldAmount > share;
  if (read.usual_take_home_amount !== undefined && untouched("usual_take_home_amount") && moved(paycheck.usual_take_home_amount, pay.paycheck.usual_take_home_amount, 0.03)) {
    paycheck.usual_take_home_amount = pay.paycheck.usual_take_home_amount; read.usual_take_home_amount = pay.paycheck.usual_take_home_amount;
    changes.push("Your take-home changed, so it was updated.");
  }
  if (read.regular_take_home_amount !== undefined && untouched("regular_take_home_amount") && pay.confidence.regularCheck === "high") {
    if (moved(paycheck.regular_take_home_amount, pay.paycheck.regular_take_home_amount, 0.005)) {
      paycheck.regular_take_home_amount = pay.paycheck.regular_take_home_amount; read.regular_take_home_amount = pay.paycheck.regular_take_home_amount;
      changes.push("Your regular check changed, so it was updated.");
    }
    if ((read.review || []).includes("regular")) read.review = read.review.filter((part) => part !== "regular");
  }
  if (read.review && !read.review.length) delete read.review;
}

// Finds the app's bank-found item that a freshly detected charge chain belongs to (same words, same account, nearest day).
function matchingBankItem(settings, detected) {
  const onCard = detected.accountType === "credit";
  const list = onCard ? settings.subscriptions_charged_to_cards : settings.monthly_bills_paid_from_checking;
  const cardKey = onCard ? Object.keys(settings.card_masks || {}).find((key) => settings.card_masks[key] === detected.accountMask) : null;
  let best = null, bestGap = Infinity;
  for (const item of list) {
    if (!item.bank_read || (onCard && item.card !== cardKey)) continue;
    const words = (item.charge_text_contains || []).map((word) => word.toLowerCase());
    if (!words.length || !detected.words.some((word) => words.includes(word))) continue;
    const gap = detected.day && item.day_of_month ? reviewDayGap(detected.day, item.day_of_month) : 0;
    if (gap < bestGap) { best = item; bestGap = gap; }
  }
  return best;
}

function maintainItems(settings, detectedItems, transactions, today, nowMs, changes) {
  const seenItems = new Set();
  for (const detected of detectedItems) {
    const item = matchingBankItem(settings, detected);
    if (!item) continue;
    seenItems.add(item);
    const read = item.bank_read;
    if (read.stale) delete read.stale;
    if (item.amount === read.amount) {
      const share = read.varies || detected.varies ? 0.05 : 0.005;
      const changedAmount = item.amount > 0 && Math.abs(detected.amount - item.amount) / item.amount > share;
      if (!detected.varies && !read.varies && changedAmount) {
        changes.push(`${item.name} is now ${reviewMoney(detected.amount)}.`);
        item.amount = detected.amount; read.amount = detected.amount;
      } else if (detected.varies && !read.varies && !item.amount_changes_every_month) {
        // It used to look fixed, but the amount now moves from month to month.
        item.amount_changes_every_month = true; item.is_estimate = true; read.varies = true;
        item.amount = detected.amount; read.amount = detected.amount;
        changes.push(`${item.name} changes month to month, so it is now an estimate.`);
      } else if (detected.varies && read.varies && changedAmount) {
        item.amount = detected.amount; read.amount = detected.amount;
      }
    }
    if (!item.every_days && !detected.everyDays && item.day_of_month !== undefined && item.day_of_month === read.day_of_month && detected.day && reviewDayGap(detected.day, item.day_of_month) >= 2) {
      changes.push(`${item.name} moved to day ${detected.day}.`);
      item.day_of_month = detected.day; read.day_of_month = detected.day;
    }
  }
  // A bank-found bill with no charge in 75 days (and read at least 40 days ago) is probably over: ask, never delete.
  for (const item of [...settings.monthly_bills_paid_from_checking, ...settings.subscriptions_charged_to_cards]) {
    const read = item.bank_read;
    if (!read || seenItems.has(item) || read.refills || item.refills_when_needed || item.only_months) continue;
    const words = (item.charge_text_contains || []).map((word) => word.toLowerCase());
    if (!words.length || (nowMs - (read.ms || 0)) < 40 * 86400000) continue;
    const lastCharge = transactions.filter((charge) => charge.amount > 0 && !charge.pending && charge.date <= today && words.every((word) => reviewTools.autoLineText(charge).includes(word))).map((charge) => charge.date).sort().pop();
    if (lastCharge && reviewTools.autoDaysBetween(lastCharge, today) <= STALE_AFTER_DAYS) { delete read.stale; continue; }
    if (lastCharge || (nowMs - (read.ms || 0)) > STALE_AFTER_DAYS * 86400000) read.stale = lastCharge || true;
  }
}


// Detected charge chains that are not in the app yet become questions (settings.bank_suggestions), up to 10 at a time.
function suggestNewItems(settings, detected, nowMs) {
  const suggestions = settings.bank_suggestions = settings.bank_suggestions || [];
  const seenKeys = new Set(settings.bank_seen_keys || []);
  const known = new Set(suggestions.map((entry) => entry.key));
  const payWords = ((settings.paycheck || {}).deposit_text_contains || []).map((word) => word.toLowerCase());
  const added = [];
  for (const item of detected) {
    const key = reviewTools.autoSeenKey(item);
    if (known.has(key) || seenKeys.has(key) || suggestions.length >= 10) continue;
    if (matchingBankItem(settings, item)) continue;
    if (item.words.length && item.words.every((word) => payWords.includes(word))) continue;
    suggestions.push({ key, name: item.name, amount: item.amount, day: item.day, detected: item, ms: nowMs });
    known.add(key);
    added.push({ name: item.name, amount: item.amount });
  }
  return added;
}

// Card statement days: follow the bank (or the payments) for cards whose days the bank wrote; suggest the bank's days for typed ones.
function daysFromBankAccount(account) {
  const issueDate = account.statement_issue_date, dueDate = account.next_due_date;
  if (!issueDate && !dueDate) return null;
  const closeDate = issueDate || reviewTools.autoShiftDays(dueDate, -25);
  const due = dueDate && dueDate > closeDate ? dueDate : reviewTools.autoShiftDays(closeDate, 25);
  return { close: Number(closeDate.slice(8, 10)), due: Number(due.slice(8, 10)), following: due.slice(0, 7) > closeDate.slice(0, 7), basis: "bank", confidence: "high" };
}

function maintainCards(settings, bankAccounts, transactions, today, changes) {
  for (const [cardKey, card] of Object.entries(settings.credit_cards || {})) {
    const account = bankAccounts.find((entry) => entry.type === "credit" && entry.mask === (settings.card_masks || {})[cardKey]);
    if (!account) continue;
    let fresh = daysFromBankAccount(account);
    if (!fresh && card.dates_read) {
      const cycle = inferCardCycle(transactions, account, today);
      if (cycle && cycle.confidence !== "low") fresh = { close: cycle.closeDay, due: cycle.dueDay, following: cycle.dueInFollowingMonth, basis: cycle.basis, confidence: cycle.confidence };
    }
    if (!fresh) continue;
    const read = card.dates_read;
    if (read) {
      const untouched = card.statement_close_day === read.close_day && card.payment_due_day === read.due_day && card.payment_due_in_following_month === read.following;
      const differs = fresh.close !== read.close_day || fresh.due !== read.due_day || fresh.following !== read.following;
      if (untouched && differs && (fresh.basis === "bank" || fresh.confidence === "high" || read.review)) {
        card.statement_close_day = fresh.close; card.payment_due_day = fresh.due; card.payment_due_in_following_month = fresh.following;
        Object.assign(read, { close_day: fresh.close, due_day: fresh.due, following: fresh.following, basis: fresh.basis });
        if (fresh.confidence === "high") delete read.review;
        changes.push(`${card.display_name} statement days were updated.`);
      } else if (untouched && !differs && fresh.confidence === "high") delete read.review;
    } else if (fresh.basis === "bank") {
      // Days the person typed: only offer the bank's, and only when they are clearly different.
      const ignored = card.date_check_ignored === fresh.close;
      if (!ignored && reviewDayGap(fresh.close, card.statement_close_day) >= 2) card.date_check = { close_day: fresh.close, due_day: fresh.due, following: fresh.following };
      else delete card.date_check;
    }
  }
}

// One pass, at most once a day (the caller decides). Mutates settings; returns the messages to tell the person and what was added.
function maintainFromBank(settings, store, bankAccounts, today, options = {}) {
  const nowMs = options.nowMs || Date.now();
  const transactions = Object.values(store.transactions || {});
  const accounts = store.accounts || {};
  const changes = [];
  settings.paycheck = settings.paycheck || {};
  settings.monthly_bills_paid_from_checking = settings.monthly_bills_paid_from_checking || [];
  settings.subscriptions_charged_to_cards = settings.subscriptions_charged_to_cards || [];
  maintainPay(settings, transactions, accounts, today, changes);
  const detected = reviewTools.detectRecurringCharges(transactions, accounts, today, options.alreadyBilledIds || new Set());
  maintainItems(settings, detected, transactions, today, nowMs, changes);
  // New recurring charges are only suggested, never added on their own: what the person already set up stays exactly as it is.
  const added = suggestNewItems(settings, detected, nowMs);
  for (const entry of added) changes.push(`New to check: ${entry.name}.`);
  maintainCards(settings, bankAccounts || [], transactions, today, changes);
  return { changes, added };
}


// A bank-added bill that is really something already tracked: a loan payment, or another item with the same amount around the same day.
function trackedTwinOf(settings, listName, item) {
  const closeInMoney = (first, second) => second > 0 && Math.abs(first - second) / second <= 0.02;
  const closeInDay = (first, second) => Boolean(first && second) && reviewDayGap(first, second) <= 3;
  if (listName === "bill") {
    const loans = Array.isArray(settings.loans) ? settings.loans : (settings.car_loan ? [settings.car_loan] : []);
    const loan = loans.find((entry) => closeInMoney(item.amount, entry.payment) && closeInDay(item.day_of_month, Number(String(entry.first_payment_date || "").slice(8, 10))));
    if (loan) return loan.name || "your loan";
  }
  const list = listName === "bill" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards;
  const areBothFinds = (other) => settings.bank_reading === 2 && other.bank_read && item.bank_read; // two payees the bank named itself are two bills
  const twin = list.find((other) => other !== item && !areBothFinds(other) && !(other.bank_read && !item.bank_read) && closeInMoney(item.amount, other.amount) && closeInDay(item.day_of_month, other.day_of_month) && (listName === "bill" || other.card === item.card));
  return twin ? twin.name : null;
}

// ---- Is this right? ----
function reviewMoney(amount) {
  const rounded = reviewCents(amount);
  return "$" + rounded.toLocaleString("en-US", { minimumFractionDigits: rounded % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
const reviewOrdinal = (day) => (day >= 28 ? "last day" : day + ([, "st", "nd", "rd"][day % 10 > 3 || [11, 12, 13].includes(day % 100) ? 0 : day % 10] || "th"));
function reviewScheduleWords(paycheck) {
  if (paycheck.frequency === "weekly") return `every ${paycheck.pay_weekday || "week"}`;
  if (paycheck.frequency === "biweekly") return `every other ${paycheck.pay_weekday || "week"}`;
  if (paycheck.frequency === "semimonthly") return `on the ${(paycheck.semimonthly_days || []).map((day) => (day >= 28 ? "last day" : reviewOrdinal(day))).join(" and ")}`;
  return `on the ${reviewOrdinal(paycheck.month_day || 1)}`;
}
const reviewMonthNames = (months) => months.map((month) => ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1]).join(", "); // [1, 7] -> "Jan, Jul"
// "day 15", "refills", "every week", "day 5 in Jan, Jul". Takes a stored item or a fresh find.
function whenWordsOf(item) {
  const everyDays = item.every_days || item.everyDays, months = item.only_months || item.onlyMonths;
  if (everyDays) return everyDays === 7 ? "every week" : "every 2 weeks";
  if (item.refills_when_needed || item.refillDays) return "refills";
  return `day ${item.day_of_month || item.day}${months ? " in " + reviewMonthNames(months) : ""}`;
}
const reviewDayWords = (day) => (day >= 28 ? "the last day" : "the " + reviewOrdinal(day));

// Items to ask about, in the order they are shown. Each: { id, icon, title, detail, choices: [{ key, label }] }.
// A pay or bill item only appears while it still equals what the bank wrote: once the person edits it, it counts as confirmed.
function reviewItemsOf(settings) {
  const items = [];
  const paycheck = settings.paycheck || {};
  const read = paycheck.bank_read;
  if (read && (read.review || []).length) {
    const scheduleFields = ["frequency", "pay_weekday", "biweekly_start_date", "semimonthly_days", "month_day"];
    if (read.review.includes("schedule") && scheduleFields.every((field) => sameValue(paycheck[field], read[field])))
      items.push({ id: "pay|schedule", icon: "&#128181;", title: `Are you paid ${reviewScheduleWords(paycheck)}?`, detail: `${reviewMoney(paycheck.usual_take_home_amount || 0)} into checking`, choices: [{ key: "yes", label: "Yes" }, { key: "edit", label: "Change" }] });
    if (read.review.includes("regular") && sameValue(paycheck.regular_take_home_amount, read.regular_take_home_amount))
      items.push({ id: "pay|regular", icon: "&#129534;", title: `Is ${reviewMoney(paycheck.regular_take_home_amount || 0)} your regular check?`, detail: "With no overtime. Overtime is anything above it.", choices: [{ key: "yes", label: "Yes" }, { key: "edit", label: "Change" }] });
  }
  for (const [cardKey, card] of Object.entries(settings.credit_cards || {})) {
    const cardRead = card.dates_read;
    if (cardRead && cardRead.review && card.statement_close_day === cardRead.close_day && card.payment_due_day === cardRead.due_day)
      items.push({ id: `card|${cardKey}`, icon: "&#128179;", title: `${card.display_name}: closes on ${reviewDayWords(card.statement_close_day)}, due on ${reviewDayWords(card.payment_due_day)}?`, detail: "Worked out from your payments, because the bank sent no statement dates.", choices: [{ key: "yes", label: "Yes" }, { key: "edit", label: "Change" }] });
    if (card.date_check)
      items.push({ id: `cardcheck|${cardKey}`, icon: "&#128197;", title: `${card.display_name}: does it close on ${reviewDayWords(card.date_check.close_day)}?`, detail: `Your bank says so; you have ${reviewDayWords(card.statement_close_day)}.`, choices: [{ key: "use", label: "Use the bank's" }, { key: "keep", label: "Keep mine" }] });
  }
  for (const suggestion of settings.bank_suggestions || [])
    items.push({ id: "new|" + suggestion.key, icon: "&#10024;", title: `New: ${suggestion.name}`, detail: `${suggestion.detected.varies ? "about " : ""}${reviewMoney(suggestion.amount)} · ${whenWordsOf(suggestion.detected)} · ${suggestion.detected.accountType === "credit" ? "on a card" : "from checking"}`, choices: [{ key: "add", label: "Add it" }, { key: "skip", label: "Not a bill" }] });
  const listed = [["bill", settings.monthly_bills_paid_from_checking || [], "from checking"], ["sub", settings.subscriptions_charged_to_cards || [], "on a card"]];
  for (const [listKind, list, where] of listed) {
    for (const item of list) {
      const itemRead = item.bank_read;
      if (!itemRead) continue;
      const detail = `${item.amount_changes_every_month ? "about " : ""}${reviewMoney(item.amount)} · ${whenWordsOf(item)} · ${where}`;
      const twinName = itemRead.dup_ok ? null : trackedTwinOf(settings, listKind, item);
      if (twinName) {
        items.push({ id: `${listKind}|${item.name}`, icon: "&#128257;", title: `Is ${item.name} the same as ${twinName}?`, detail, choices: [{ key: "dupremove", label: "Same, remove it" }, { key: "dupkeep", label: "No, keep both" }] });
      } else if (itemRead.stale) {
        items.push({ id: `${listKind}|${item.name}`, icon: "&#128564;", title: `Still paying ${item.name}?`, detail: typeof itemRead.stale === "string" ? `No charge since ${itemRead.stale}.` : "No charge found lately.", choices: [{ key: "yes", label: "Yes, keep it" }, { key: "remove", label: "It ended" }] });
      } else if (itemRead.review && item.amount === itemRead.amount) {
        const choices = [{ key: "yes", label: "Yes" }, item.is_expense ? { key: "tosub", label: "A subscription" } : { key: "toexpense", label: "An expense" }, { key: "remove", label: "Not a bill" }];
        items.push({ id: `${listKind}|${item.name}`, icon: itemRead.is_new ? "&#10024;" : "&#129534;", title: itemRead.is_new ? `New: ${item.name}` : item.only_months || item.every_days ? `Is ${item.name} a ${item.is_expense ? "bill" : "subscription"}?` : `Is ${item.name} a monthly ${item.is_expense ? "expense" : "subscription"}?`, detail, choices });
      }
    }
  }
  return items;
}

// Applies one answer. Returns { toast, edit } where edit names an editor for the screen to open ("paycheck", "card:KEY").
function applyReviewChoice(settings, itemId, choiceKey, nowMs = Date.now()) {
  const separator = itemId.indexOf("|");
  const kind = itemId.slice(0, separator), name = itemId.slice(separator + 1);
  if (kind === "new") {
    const suggestions = settings.bank_suggestions || [];
    const position = suggestions.findIndex((entry) => entry.key === name);
    if (position < 0) return { toast: "" };
    const [suggestion] = suggestions.splice(position, 1);
    if (choiceKey !== "add") {
      settings.bank_seen_keys = [...(settings.bank_seen_keys || []), name].slice(-300);
      return { toast: "Skipped. It will not come back." };
    }
    reviewTools.autoAddRecurringItems(settings, [suggestion.detected], { expenses: [], subscriptions: [] }, { nowMs });
    for (const item of [...settings.monthly_bills_paid_from_checking, ...settings.subscriptions_charged_to_cards]) if (item.bank_read && item.name === suggestion.name) { delete item.bank_read.review; delete item.bank_read.is_new; }
    return { toast: `${suggestion.name} added.` };
  }
  if (kind === "pay") {
    const read = (settings.paycheck || {}).bank_read || {};
    if (choiceKey === "edit") return { toast: "", edit: name === "regular" ? "hours" : "paycheck" };
    read.review = (read.review || []).filter((part) => part !== name);
    if (!read.review.length) delete read.review;
    return { toast: "Good, kept." };
  }
  if (kind === "card" || kind === "cardcheck") {
    const card = (settings.credit_cards || {})[name];
    if (!card) return { toast: "" };
    if (kind === "card") {
      if (choiceKey === "edit") return { toast: "", edit: "card:" + name };
      if (card.dates_read) delete card.dates_read.review;
      return { toast: "Good, kept." };
    }
    const check = card.date_check;
    if (choiceKey === "use" && check) {
      card.statement_close_day = check.close_day; card.payment_due_day = check.due_day; card.payment_due_in_following_month = check.following;
      delete card.date_check_ignored;
      delete card.date_check;
      return { toast: "Using the bank's days." };
    }
    if (check) card.date_check_ignored = check.close_day;
    delete card.date_check;
    return { toast: "Kept yours." };
  }
  const list = kind === "bill" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards;
  const position = list.findIndex((item) => item.name === name && item.bank_read);
  if (position < 0) return { toast: "" };
  const item = list[position];
  if (choiceKey === "dupkeep") { item.bank_read.dup_ok = true; return { toast: "Kept both." }; }
  if (choiceKey === "dupremove" || choiceKey === "remove") { list.splice(position, 1); return { toast: "Removed. It will not come back on its own." }; }
  delete item.bank_read.review; delete item.bank_read.is_new;
  if (choiceKey === "yes") { if (item.bank_read.stale) { delete item.bank_read.stale; item.bank_read.ms = nowMs; } return { toast: "Good, kept." }; }
  if (choiceKey === "tosub") { delete item.is_expense; return { toast: `${item.name} is now a subscription.` }; }
  if (choiceKey === "toexpense") { item.is_expense = true; return { toast: `${item.name} is now an expense.` }; }
  return { toast: "" };
}

if (typeof module !== "undefined") module.exports = { inferCardCycle, estimateCardStatement, statementEstimatesFor, cardBalanceOn, maintainFromBank, reviewItemsOf, applyReviewChoice, reviewMoney };
