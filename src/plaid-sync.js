// Turns what the relay returns (balances and card statement details) into this app's settings.
// Math only. It never talks to the network.

const syncTools = typeof module !== "undefined" ? { ...require("./forecast.js"), ...require("./summaries.js") } : { dueDateForCharge, nextStatementCloseDate };

const BANK_WORDS = ["bank", "of", "america", "wells", "fargo", "capital", "one", "chase", "citi", "citibank", "american", "express", "amex", "discover", "usaa", "barclays", "card", "credit", "visa", "mastercard"];

function cents(amount) {
  return Math.round(amount * 100) / 100;
}

function plainWords(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}

// "Example Bank Premier Card" -> ["premier"]. The bank's own name for the card has to contain every one.
function findCardAccount(card, creditAccounts, savedMask) {
  const bySavedMask = savedMask && creditAccounts.find((account) => account.mask === savedMask);
  if (bySavedMask) return bySavedMask;
  const wanted = plainWords(card.display_name).filter((word) => word.length > 1 && !BANK_WORDS.includes(word));
  if (wanted.length === 0) return null;
  const matches = creditAccounts.filter((account) => {
    const bankName = plainWords(account.name + " " + (account.official_name || ""));
    return wanted.every((word) => bankName.includes(word));
  });
  return matches.length === 1 ? matches[0] : null;
}

// Banks label cash accounts differently (some use "cash management"), so savings accepts a few names.
function isSlotKind(slot, subtype) {
  return slot === "savings" ? ["savings", "cash management", "money market"].includes(subtype) : subtype === slot;
}

function findDepositAccount(subtype, depositAccounts, savedMask) {
  const sameKind = depositAccounts.filter((account) => isSlotKind(subtype, account.subtype));
  const bySavedMask = savedMask && sameKind.find((account) => account.mask === savedMask);
  if (bySavedMask) return bySavedMask;
  return sameKind.length === 1 ? sameKind[0] : null;
}

// Charges the bank has seen but not added to the balance yet. The bank's available credit is the best guide:
// limit - balance - available = pending. Without it, fall back to the pending charges the transaction feed lists.
function pendingAmountFor(account, listedPendingTotal) {
  const hasAvailableCredit = account.limit != null && account.available != null;
  if (hasAvailableCredit) return Math.max(0, cents(account.limit - account.current - account.available));
  return Math.max(0, cents(listedPendingTotal || 0));
}

// Closed = last statement still owed. Open = everything charged since, with pending charges included.
// The open entry's amount includes pending so the forecast and utilization see it; pending_amount says how much of it is pending.
function statementsFromBank(card, account, todayText, pendingAmount = 0) {
  const paidSinceStatement = account.last_payment_date && account.last_payment_date >= account.statement_issue_date ? account.last_payment_amount || 0 : 0;
  const closedOwed = cents(Math.max(0, account.statement_balance - paidSinceStatement));
  const closedIsStillDue = closedOwed > 0.005 && Boolean(account.next_due_date) && account.next_due_date >= todayText;
  const statements = [];
  if (closedIsStillDue) statements.push({ amount: closedOwed, statement_closed_on: account.statement_issue_date, due_date: account.next_due_date });
  const postedOpen = cents(Math.max(0, account.current - (closedIsStillDue ? closedOwed : 0)));
  if (postedOpen + pendingAmount > 0.005) {
    // A statement that closes today is still the open one (the search starts the day after its start date, so start from yesterday);
    // once the bank shows it issued, the open cycle moves to the following month.
    const dayBefore = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
    let closeDate = syncTools.nextStatementCloseDate(card, dayBefore(todayText, -1));
    if (account.statement_issue_date && account.statement_issue_date >= closeDate) closeDate = syncTools.nextStatementCloseDate(card, closeDate);
    const openEntry = { amount: cents(postedOpen + pendingAmount), statement_closes_on: closeDate, due_date: syncTools.dueDateForCharge(card, closeDate), still_accumulating: true };
    if (pendingAmount > 0.005) openEntry.pending_amount = pendingAmount;
    statements.push(openEntry);
  }
  return statements;
}

// Returns the updated settings, plus questions for anything the app could not match on its own.
// pendingTotalsByAccount: { accountId: total pending charges from the transaction feed } (optional).
function applyRefresh(settings, refresh, todayText, pendingTotalsByAccount = {}, unclearedCardPayments = 0, cardStatementEstimates = {}) {
  const updated = structuredClone(settings);
  updated.account_masks = updated.account_masks || {};
  updated.card_masks = updated.card_masks || {};
  const result = { settings: updated, changed: [], skipped: [], needChoice: [] };
  const deposits = refresh.accounts.filter((account) => account.type === "depository");
  const credits = refresh.accounts.filter((account) => account.type === "credit");

  for (const slot of ["checking", "savings"]) {
    let candidates = deposits.filter((candidate) => isSlotKind(slot, candidate.subtype));
    let account = findDepositAccount(slot, deposits, updated.account_masks[slot]);
    // Some banks label a savings-like cash account "checking". If nothing is labelled savings, any deposit account
    // that is not your checking can be your savings: remembered by its last digits, or asked about on a manual refresh.
    if (slot === "savings" && !account && candidates.length === 0) {
      candidates = deposits.filter((candidate) => candidate.mask !== updated.account_masks.checking);
      account = candidates.find((candidate) => candidate.mask === updated.account_masks.savings) || null;
    }
    if (account) {
      updated.account_masks[slot] = account.mask;
      const bankBalance = account.available ?? account.current;
      // A card payment already shown as paid whose money has not left checking yet is taken off here.
      updated.starting_balances[slot + "_balance"] = slot === "checking" && unclearedCardPayments > 0 ? cents(bankBalance - unclearedCardPayments) : bankBalance;
      if (slot === "checking") updated.starting_balances.as_of_date = todayText;
      result.changed.push(slot);
    } else if (candidates.length > 1 || (slot === "savings" && candidates.length === 1)) {
      result.needChoice.push({ label: "your " + slot, maskGroup: "account_masks", slot, candidates });
    }
  }

  // Retirement = every investment account that is not an HSA. HSA = any account the bank calls an HSA.
  const investments = refresh.accounts.filter((account) => account.type === "investment" || account.subtype === "hsa");
  const hsaAccounts = investments.filter((account) => account.subtype === "hsa");
  const retirementAccounts = investments.filter((account) => account.subtype !== "hsa");
  if (retirementAccounts.length > 0) {
    updated.retirement = { ...updated.retirement, linked: true, balance: cents(retirementAccounts.reduce((sum, account) => sum + (account.current || 0), 0)) };
    result.changed.push("retirement");
  }
  if (hsaAccounts.length > 0) {
    updated.hsa = { ...updated.hsa, balance: cents(hsaAccounts.reduce((sum, account) => sum + (account.current || 0), 0)) };
    result.changed.push("HSA");
  }

  const claimedMasks = [];
  for (const [cardKey, card] of Object.entries(updated.credit_cards)) {
    const account = findCardAccount(card, credits, updated.card_masks[cardKey]);
    if (!account) {
      // A saved card the bank no longer sends (often a replaced card with new last digits).
      if (updated.card_masks[cardKey]) result.skipped.push(card.display_name + " (the bank did not send this card)");
      continue;
    }
    claimedMasks.push(account.mask);
    let statementAccount = account;
    if (account.statement_balance == null || !account.statement_issue_date) {
      // No statement details from the bank: use the app's own estimate from the card's history when it has one.
      const estimate = cardStatementEstimates[account.mask];
      updated.card_masks[cardKey] = account.mask;
      card.current_balance = account.current;
      if (account.limit) card.credit_limit = account.limit;
      if (!estimate) { result.skipped.push(card.display_name + " (no statement details from the bank)"); continue; }
      statementAccount = { ...account, ...estimate };
      card.statement_is_estimated = true;
    } else {
      delete card.statement_is_estimated;
    }
    updated.card_masks[cardKey] = account.mask;
    card.current_balance = account.current;
    if (account.limit) card.credit_limit = account.limit;
    card.balances_by_statement = statementsFromBank(card, statementAccount, todayText, pendingAmountFor(account, pendingTotalsByAccount[account.account_id]));
    result.changed.push(card.display_name);
  }
  const leftoverCredits = credits.filter((account) => !claimedMasks.includes(account.mask));
  for (const [cardKey, card] of Object.entries(updated.credit_cards)) {
    const savedCardIsGone = updated.card_masks[cardKey] && !credits.some((account) => account.mask === updated.card_masks[cardKey]);
    if ((!updated.card_masks[cardKey] || savedCardIsGone) && leftoverCredits.length > 0) result.needChoice.push({ label: card.display_name, maskGroup: "card_masks", slot: cardKey, candidates: leftoverCredits });
  }
  return result;
}

if (typeof module !== "undefined") module.exports = { applyRefresh, findCardAccount };
