if (typeof require !== "undefined" && typeof isPaydayOn === "undefined") { var { isPaydayOn } = require("./forecast.js"); }

// Spending math: keeps the phone's copy of your transactions up to date and groups them by month and category.
// Pure math. It never talks to the network. Plaid sends amounts as positive = money out, negative = money in.

// Not spending: paychecks, moving money between your own accounts, and loan or card payments.
const NOT_SPENDING_CATEGORIES = ["INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"];
const KEEP_TRANSACTIONS_DAYS = 36500; // keep the whole history; if the phone ever runs out of room, saveTransactionStore drops the oldest month instead

const CATEGORY_NAMES = {
  FOOD_AND_DRINK: "Food and drink",
  GROCERIES: "Groceries",
  AMAZON: "Amazon",
  TOLLS: "Tolls",
  GENERAL_MERCHANDISE: "Shopping",
  TRANSPORTATION: "Transportation",
  TRAVEL: "Travel",
  ENTERTAINMENT: "Entertainment",
  RENT_AND_UTILITIES: "Rent and utilities",
  GENERAL_SERVICES: "Services",
  PERSONAL_CARE: "Personal care",
  MEDICAL: "Medical",
  BANK_FEES: "Bank fees",
  OTHER: "Other",
};

// Two ways to read a bank line. 2 = the newer way, on phones first set up with it (settings.bank_reading); 1 = how the app always
// read, kept for everyone set up before, so nobody's months change under them.
let bankReading = 1;
function setBankReading(version) {
  bankReading = version === 2 ? 2 : 1;
}
function readsTheNewWay() {
  return bankReading === 2;
}

function roundCents(amount) {
  return Math.round(amount * 100) / 100;
}

function emptyTransactionStore() {
  return { cursors: {}, accounts: {}, transactions: {} };
}

function oldestDateToKeep(todayText) {
  const oldest = new Date(todayText + "T00:00:00Z");
  oldest.setUTCDate(oldest.getUTCDate() - KEEP_TRANSACTIONS_DAYS);
  return oldest.toISOString().slice(0, 10);
}

// Merges what the relay sent (new, changed and removed transactions) into the phone's saved copy.
function applyTransactionChanges(store, relayReply, todayText) {
  const updated = structuredClone(store);
  for (const item of relayReply.items || []) {
    updated.cursors[item.item_id] = item.next_cursor;
    for (const account of item.accounts || []) updated.accounts[account.account_id] = { ...account, login: item.login };
    for (const transaction of [...item.added, ...item.modified]) {
      // A posted charge replaces the pending one it came from. It keeps the pending amount when the final one differs
      // (a tip, a gas hold), the pending date as the purchase date, and the pending id so your notes and choices carry over.
      const saved = { ...transaction };
      const pendingBefore = transaction.pending_transaction_id && updated.transactions[transaction.pending_transaction_id];
      if (pendingBefore) {
        delete updated.transactions[transaction.pending_transaction_id];
        if (Math.abs(pendingBefore.amount - saved.amount) >= 0.01) saved.pending_amount = pendingBefore.pending_amount ?? pendingBefore.amount;
        if (!saved.authorized_date) saved.authorized_date = pendingBefore.authorized_date || pendingBefore.date;
        saved.was_pending_id = transaction.pending_transaction_id;
      }
      const existing = updated.transactions[transaction.transaction_id];
      if (existing && existing.pending_amount != null && saved.pending_amount == null) saved.pending_amount = existing.pending_amount;
      if (existing && existing.was_pending_id && !saved.was_pending_id) saved.was_pending_id = existing.was_pending_id;
      updated.transactions[transaction.transaction_id] = saved;
    }
    for (const removedId of item.removed) delete updated.transactions[removedId];
  }
  const oldest = oldestDateToKeep(todayText);
  for (const [transactionId, transaction] of Object.entries(updated.transactions)) {
    if (transaction.date < oldest) delete updated.transactions[transactionId];
  }
  return updated;
}

// Store names that override the bank's category. Names are compared with punctuation removed ("Trader Joe's" becomes "trader joes").
const GROCERY_STORES = /sprouts|trader joes?|whole foods|kroger|walmart|target|\bheb\b|family dollar/;
const TOLL_TEXT = /toll/;

function plainMerchantText(transaction) {
  return (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
}

// The person's own rules from settings.merchant_rules: [{ text: "word in the charge", category: "GROCERIES" }]. They win over the built-in ones.
let customMerchantRules = [];
function setMerchantRules(rules) {
  customMerchantRules = (rules || []).filter((rule) => rule && rule.text && rule.category).map((rule) => ({ text: String(rule.text).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim(), category: rule.category }));
}

// Charges you moved by hand (long-press a charge): { transaction_id: category }. This beats every keyword rule.
let transactionCategoryOverrides = {};
function setTransactionCategories(overrides) {
  transactionCategoryOverrides = overrides || {};
}

// Split charges: { transaction_id: [{ category, amount }] }. Each part moves that much to another category;
// whatever is left stays in the charge's own category, so the parts always add up to the charge.
let chargeSplits = {};
// Your choices are saved under a charge's id; once a pending charge posts, the posted one still finds them.
function savedFor(savedById, charge) {
  if (!charge || !savedById) return undefined;
  return (charge.transaction_id && savedById[charge.transaction_id]) || (charge.was_pending_id && savedById[charge.was_pending_id]) || undefined;
}

// Your marks on charges (settings.charge_flags): { duplicate: true } leaves a double charge out of spending;
// { payback: { who, amount, settled } } is money someone pays you back, so only your share counts as spending.
let chargeFlags = {};
function setChargeFlags(flags) {
  chargeFlags = flags || {};
}
function chargeFlagOf(charge) {
  return savedFor(chargeFlags, charge) || {};
}
function paybackShareOf(charge) {
  const payback = chargeFlagOf(charge).payback;
  if (!payback || !(charge.amount > 0)) return 0;
  return roundCents(Math.min(charge.amount, Math.max(0, Number(payback.amount) || charge.amount)));
}

// The day you bought it: the bank's purchase date when it is a few days before the posted date,
// so a charge made on the 30th that posts on the 2nd stays in the month you made it.
function purchaseDateOf(transaction) {
  const authorized = transaction.authorized_date;
  if (!authorized || authorized >= transaction.date) return transaction.date;
  return daysApartOf(authorized, transaction.date) <= 10 ? authorized : transaction.date;
}
function daysApartOf(firstDate, secondDate) {
  return Math.round(Math.abs(Date.parse(secondDate + "T00:00:00Z") - Date.parse(firstDate + "T00:00:00Z")) / 86400000);
}

// A short key that names the store, the same for a purchase and its refund: the bank's clean merchant name when there is one
// ("Amazon" for both "AMZN Mktp" and "AMAZON REFUND"), else the first two words of the raw text without numbers.
function merchantKeyOf(transaction) {
  if (transaction.merchant_name) return plainMerchantText({ name: transaction.merchant_name }).trim();
  return plainMerchantText({ name: transaction.name }).replace(/[0-9]+/g, " ").replace(/\b(sq|tst|sp|pp|paypal|pos|purchase|debit|card)\b/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");
}

// A refund (money back from a store) is tied to the purchase it undoes: same store, on or after it, within 90 days,
// not more than the purchase. An exact amount wins, else the newest purchase. The refund then counts in that purchase's
// category, and the purchase shows how much came back. Works on copies, never on the saved charges.
function linkRefunds(charges) {
  const purchasesByStore = {};
  for (const charge of charges) if (charge.amount > 0) (purchasesByStore[merchantKeyOf(charge)] = purchasesByStore[merchantKeyOf(charge)] || []).push(charge);
  for (const refund of charges.filter((charge) => charge.amount < 0)) {
    const key = merchantKeyOf(refund);
    if (!key) continue;
    const fits = (purchasesByStore[key] || []).filter((purchase) => purchase.date <= refund.date && daysApartOf(purchase.date, refund.date) <= 90
      && roundCents(purchase.amount - (purchase.refunded || 0)) >= roundCents(-refund.amount));
    if (!fits.length) continue;
    const original = fits.find((purchase) => Math.abs(purchase.amount + refund.amount) < 0.01) || fits.sort((first, second) => second.date.localeCompare(first.date))[0];
    refund.refund_of = original.transaction_id;
    refund.refund_category = categoryOf(original);
    original.refunded = roundCents((original.refunded || 0) - refund.amount);
  }
  return charges;
}

// Charges that look charged twice: same account, store and amount within 2 days, in the last 45 days.
// okPairs holds the pairs you said are both real.
function possibleDuplicates(charges, okPairs, todayDate) {
  const since = new Date(Date.parse(todayDate + "T00:00:00Z") - 45 * 86400000).toISOString().slice(0, 10);
  const groups = {};
  for (const charge of charges) {
    if (!(charge.amount > 0) || charge.date < since) continue;
    const key = `${charge.account_id}|${Math.round(charge.amount * 100)}|${merchantKeyOf(charge)}`;
    (groups[key] = groups[key] || []).push(charge);
  }
  const pairs = [];
  for (const group of Object.values(groups)) {
    group.sort((first, second) => first.date.localeCompare(second.date));
    for (let position = 1; position < group.length; position += 1) {
      const first = group[position - 1], second = group[position];
      const pairKey = [first.transaction_id, second.transaction_id].sort().join("|");
      if (daysApartOf(first.date, second.date) <= 2 && !(okPairs || []).includes(pairKey)) pairs.push({ first, second, pairKey });
    }
  }
  return pairs;
}

function setChargeSplits(splits) {
  chargeSplits = splits || {};
}

function chargeParts(charge) {
  const ownCategory = categoryOf(charge);
  const typedParts = (savedFor(chargeSplits, charge) || []).filter((part) => part && part.category && part.amount > 0);
  if (!typedParts.length || !(charge.amount > 0)) return [{ category: ownCategory, amount: charge.amount }];
  const movedTotal = roundCents(typedParts.reduce((sum, part) => sum + part.amount, 0));
  if (movedTotal > charge.amount) return [{ category: ownCategory, amount: charge.amount }]; // charge changed under the split: ignore it
  const parts = typedParts.map((part) => ({ category: part.category, amount: roundCents(part.amount) }));
  const leftOver = roundCents(charge.amount - movedTotal);
  return leftOver > 0 ? [{ category: ownCategory, amount: leftOver }, ...parts] : parts;
}

// Notes and tags you add to a charge: { transaction_id: { note, tags: [] } }.
let chargeNotes = {};
function setChargeNotes(notes) {
  chargeNotes = notes || {};
}

function chargeNoteOf(charge) {
  const entry = savedFor(chargeNotes, charge) || {};
  return { note: String(entry.note || ""), tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [] };
}

// "trip, Work,  #gifts" -> ["trip", "work", "gifts"]
function tagsFromText(text) {
  return [...new Set(String(text || "").split(/[,]+/).map((tag) => tag.replace(/#/g, "").trim().toLowerCase()).filter(Boolean))].slice(0, 8);
}

// The name shown for a category: built-in ones have a nice name, a category you typed shows as you typed it.
function categoryDisplayName(category) {
  return CATEGORY_NAMES[category] || category;
}

// Every category a charge can be moved to: the built-in ones (Other last) plus any you typed before.
function spendingCategoryChoices(settings) {
  const typedBefore = new Set([...Object.values((settings && settings.transaction_categories) || {}), ...((settings && settings.merchant_rules) || []).map((rule) => rule.category)]);
  const typedNames = [...typedBefore].filter((category) => category && !CATEGORY_NAMES[category]).sort();
  const builtIn = Object.keys(CATEGORY_NAMES).filter((category) => category !== "OTHER");
  return [...builtIn, ...typedNames, "OTHER"];
}

// The newer way: the bank's own category decides, a few of its groups are filed where a person looks for them, and the words on
// the line are read only when the bank sent no category.
const CATEGORY_WORDS = [
  ["GROCERIES", /grocer|supermarket|supermercado|\bmercado\b|food (mart|lion|city)|fresh market|farmers market|\baldi\b|\blidl\b|kroger|safeway|publix|\bheb\b|wegmans|sprouts|trader joe|whole ?f(oo)?ds|meijer|winco|giant eagle|stop shop|piggly|albertsons|instacart/],
  ["TOLLS", /\btolls?\b|tollway|\btxtag\b|e ?z ?pass|sunpass|fastrak/],
  ["RENT_AND_UTILITIES", /\brent\b|apartment|\bapts?\b|townho(me|use)s?|\bcondos?\b|residences|\blofts?\b|property (mgmt|management)|electric|\benergy\b|power (and )?light|utilit|\bwater\b|sewer|natural gas|internet|wireless|broadband|xfinity|comcast|spectrum|verizon|t ?mobile|\batt\b/],
  ["ENTERTAINMENT", /cinema|theat(er|re)|\bamc\b|movie|netflix|hulu|spotify|disney|peacock|paramount|\bhbo\b|youtube|siriusxm|\bsteam\b|playstation|\bxbox\b|nintendo|ticketmaster|concert|museum|bowling|\btv\b|\bmaxcom\b|\bhbomax\b|prime video|sling tv|fubo|audible/],
  ["TRAVEL", /air ?lines?|airways|ryanair|easyjet|hotel|\binn\b|resort|airbnb|vrbo|expedia|booking com|marriott|hilton|hyatt|rent a car|hertz|\bavis\b|amtrak/],
  ["TRANSPORTATION", /\bshell\b|exxon|chevron|\bbp\b|texaco|valero|mobil\b|marathon|sunoco|quiktrip|racetrac|gas station|\bfuel\b|parking|\buber\b(?! ?eats)|\blyft\b|transit|\bmetro\b|auto (parts|repair)|autozone|o ?reilly auto|jiffy lube|discount tire|\btires?\b|car wash|\bbuc ?ees\b|\bwawa\b|sheetz|speedway|circle k|conoco|phillips 66|kwik trip|\barco\b/],
  ["MEDICAL", /pharma|dental|dentist|doctor|clinic|hospital|medical|urgent care|optical|vision|orthodont|\bcvs\b|walgreens|rite aid|therapy/],
  ["PERSONAL_CARE", /salon|barber|supercuts|great clips|hair|nails?\b|\bspa\b|\bgym\b|fitness|ymca|sephora|ulta/],
  ["FOOD_AND_DRINK", /restaurant|\bcafe\b|coffee|starbucks|dunkin|\bgrill\b|pizza|burger|taco|taqueria|sushi|bakery|diner|bistro|\bbbq\b|kitchen|chipotle|mcdonald|chick ?fil|subway|panera|wendys|doordash|grubhub|uber ?eats|brewing|brewery|\bbar\b|\bpub\b|liquor|panda express|wingstop|popeyes|\bkfc\b|\barbys\b|dairy queen|jack in the box|five guys|shake shack|in ?n ?out|whataburger|culvers|\bsonic\b|jimmy johns|jersey mikes|olive garden|applebees|\bihop\b|dennys|waffle house|roadhouse|steak|seafood|\bcrab\b|\bwings?\b|noodle|ramen|\bdeli\b|ice cream|creamery|do(ugh)?nuts?|smoothie|juice|tea house/],
  ["BANK_FEES", /maintenance fee|service fee|overdraft|\bnsf\b|foreign transaction|atm fee|late fee|interest charge|annual fee|membership fee/],
  ["GENERAL_SERVICES", /insurance|geico|progressive|state farm|allstate|storage|childcare|daycare|tuition|school|\busps\b|\bups\b|fedex|lawn|pest|plumb|cleaning|church|donation|\bdmv\b|\birs\b/],
  ["GENERAL_MERCHANDISE", /walmart|wal mart|\btarget\b|costco|sams club|best buy|home depot|\blowes\b|\bikea\b|etsy|ebay|macys|kohls|old navy|tj ?maxx|ross stores|marshalls|dollar (general|tree)|hardware|bookstore|boutique|clothing|shoes|pet ?smart|\bpetco\b|bath and body|staples|office depot|michaels|hobby lobby|gamestop|\bnike\b|\bnordstrom\b|jcpenney|wayfair|\bshein\b|\btemu\b|\bzara\b|uniqlo|sporting goods/],
];
function categoryFromBank(transaction) {
  const detail = String(transaction.category_detail || "");
  const text = plainMerchantText(transaction);
  if (/GROCERIES/.test(detail)) return "GROCERIES";
  if (/TOLLS/.test(detail)) return "TOLLS";
  if (/amazon|\bamzn/.test(text) && !/^(ENTERTAINMENT|FOOD_AND_DRINK|GENERAL_SERVICES)/.test(transaction.category || "")) return "AMAZON";
  if (transaction.category === "HOME_IMPROVEMENT") return /REPAIR|SECURITY/.test(detail) ? "GENERAL_SERVICES" : "GENERAL_MERCHANDISE";
  if (transaction.category === "GOVERNMENT_AND_NON_PROFIT") return "GENERAL_SERVICES";
  if (transaction.category && transaction.category !== "OTHER" && CATEGORY_NAMES[transaction.category]) return transaction.category;
  const byWords = CATEGORY_WORDS.find(([, words]) => words.test(text));
  return byWords ? byWords[0] : "OTHER";
}

function categoryOf(transaction) {
  const chosen = savedFor(transactionCategoryOverrides, transaction);
  if (chosen) return chosen;
  if (transaction.refund_category) return transaction.refund_category; // a refund counts where its purchase did
  const text = plainMerchantText(transaction);
  const customRule = customMerchantRules.find((rule) => rule.text && text.includes(rule.text));
  if (customRule) return customRule.category;
  if (readsTheNewWay()) return categoryFromBank(transaction);
  if (/amazon|amzn/.test(text)) return "AMAZON";
  if (/TOLL/.test(String(transaction.category_detail || "")) || TOLL_TEXT.test(text)) return "TOLLS";
  if (GROCERY_STORES.test(text)) return "GROCERIES";
  if (/sephora/.test(text) || transaction.category === "HOME_IMPROVEMENT") return "GENERAL_MERCHANDISE";
  if (/walgreens/.test(text)) return "MEDICAL";
  if (/7eleven/.test(text)) return "TRANSPORTATION";
  if (transaction.category === "GOVERNMENT_AND_NON_PROFIT") return "GENERAL_SERVICES";
  return transaction.category && CATEGORY_NAMES[transaction.category] ? transaction.category : "OTHER";
}

function merchantName(transaction) {
  return transaction.merchant_name || transaction.name || "Unknown";
}

// Money moved, not spent: paying a credit card, and moving money to or from your own savings.
// Savings is found by the words in settings.transfers_ignore_text (like the savings bank's name), set with setSavingsAccountWords.
let savingsAccountWords = [];
function setSavingsAccountWords(words) {
  savingsAccountWords = (words || []).map((word) => String(word).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()).filter(Boolean);
}
const CARD_PAYMENT_TEXT = /credit crd|credit card|crd pmt|card pmt|card payment|payment thank you|(capital one|citi|chase|discover|amex|american express|barclays|synchrony|bank of america|wells fargo)\b.*\b(pmt|payment|autopay|epay)\b|payment to (capital one|citi|chase|discover|amex|american express|barclays|synchrony|bank of america|wells fargo)\b.*\bcard\b/;
// Paying a mortgage, a car or a student loan is not paying a credit card, even when the lender is also a card bank.
const OTHER_LOAN_TEXT = /mortgage|\bmtg\b|auto (loan|finance|payment)|car (loan|payment)|student|personal loan|home equity|heloc|\bloan (pmt|pymt|payment)/;
function isOtherLoanPayment(transaction) {
  const detail = String(transaction.category_detail || "");
  return /^LOAN_PAYMENTS_/.test(detail) ? !detail.includes("CREDIT_CARD") : OTHER_LOAN_TEXT.test(plainMerchantText(transaction));
}
function isCardPayment(transaction) {
  if (readsTheNewWay() && isOtherLoanPayment(transaction)) return false;
  return String(transaction.category_detail || "").includes("CREDIT_CARD_PAYMENT") || CARD_PAYMENT_TEXT.test(plainMerchantText(transaction));
}
function isSavingsMove(transaction) {
  const text = plainMerchantText(transaction);
  return savingsAccountWords.some((word) => text.includes(word));
}
// Money you sent out (Venmo, Zelle) counts as spending once you pick a category for it by hand (hold it on Transfers).
function isTransferCountedAsSpending(transaction) {
  return transaction.category === "TRANSFER_OUT" && transaction.amount > 0 && Boolean(savedFor(transactionCategoryOverrides, transaction));
}
// A line that reads like money moved, by the bank's category, its words, or its other half on another of your accounts.
// A card purchase with "transfer" in its name is still a purchase; on a card only a money app (Apple Cash, Cash App) or a payment to the card is a move.
const SAVINGS_ACCOUNT_KINDS = ["savings", "cash management", "money market"];
function readsLikeTransfer(transaction, store) {
  const account = store.accounts[transaction.account_id] || {};
  const category = String(transaction.category || "");
  const text = plainMerchantText(transaction);
  const isUnsorted = !category || category === "OTHER"; // the bank did not say what it is
  const isVague = isUnsorted || category === "GENERAL_SERVICES";
  if (/^TRANSFER/.test(category)) return true;
  if (account.type === "credit") {
    if (transaction.amount < 0) return isUnsorted && !isRefund(transaction) && /\b(payment|autopay|pymt|pmt)\b/.test(text);
    return /\bzelle\b|apple cash/.test(text) || (isVague && /\bvenmo\b|cash ?app\b/.test(text));
  }
  if (account.type !== "depository") return false;
  if (TRANSFER_TEXT.test(text) || /\bzelle\b|\bvenmo\b|cash ?app|apple cash/.test(text) || isSavingsMove(transaction)) return true;
  if (isUnsorted && (/\batm\b|cash withdrawal/.test(text) || (/\bpaypal\b/.test(text) && !/paypal ?\*/i.test(String(transaction.name || ""))))) return true;
  if (isUnsorted && transaction.amount > 0 && SAVINGS_ACCOUNT_KINDS.includes(account.subtype)) return true; // money leaving the savings account itself
  return isVague && ownMoveIds.has(transaction.transaction_id);
}
// Transfers and deposits (money into a bank account that is not a refund) are never spending until you hold one and pick a category.
function isTransferLine(transaction, store) {
  if (savedFor(transactionCategoryOverrides, transaction)) return false;
  const isDeposit = transaction.amount < 0 && !isRefund(transaction) && (store.accounts[transaction.account_id] || {}).type === "depository";
  return isDeposit || readsLikeTransfer(transaction, store);
}
// Paying a card or moving money to savings is not a bill, even when a bill's words happen to fit the line.
function isNeverABill(transaction) {
  return isSavingsMove(transaction) || (isCardPayment(transaction) && !isOtherLoanPayment(transaction));
}
function isMoneyMovedNotSpent(transaction) {
  return isCardPayment(transaction) || isSavingsMove(transaction) || ownTransferIds.has(transaction.transaction_id);
}

// The newer way also spots moves between your own accounts by their two sides: the same amount leaves one bank account and lands in
// another within 4 days, and either line reads like a transfer.
let ownTransferIds = new Set();
let ownMoveIds = new Set(); // the same pairs, found in both ways of reading: only used to keep a move out of spending
const TRANSFER_TEXT = /transfer|\bxfer\b|\btrnsfr\b|sweep|round ?up/;
function setOwnTransferPairs(store) {
  ownMoveIds = new Set();
  const isBankAccount = (transaction) => (store.accounts[transaction.account_id] || {}).type === "depository";
  const looksLikeTransfer = (transaction) => /^TRANSFER/.test(String(transaction.category || "")) || TRANSFER_TEXT.test(plainMerchantText(transaction));
  const landedByAmount = {};
  const bankLines = Object.values(store.transactions).filter((transaction) => isBankAccount(transaction) && !isPeerTransfer(transaction));
  for (const landed of bankLines) if (landed.amount < 0) (landedByAmount[(-landed.amount).toFixed(2)] = landedByAmount[(-landed.amount).toFixed(2)] || []).push(landed);
  for (const left of bankLines) {
    if (!(left.amount > 0)) continue;
    const landed = (landedByAmount[left.amount.toFixed(2)] || []).find((other) => other.account_id !== left.account_id && !ownMoveIds.has(other.transaction_id) && daysApartOf(left.date, other.date) <= 4 && (looksLikeTransfer(left) || looksLikeTransfer(other)));
    if (landed) { ownMoveIds.add(left.transaction_id); ownMoveIds.add(landed.transaction_id); }
  }
  ownTransferIds = readsTheNewWay() ? ownMoveIds : new Set();
}

// A bank line with no category that is plainly not a purchase: a transfer, a loan payment, or money coming in that is not a refund.
function isUnlabeledMoneyMove(transaction, store) {
  if (!readsTheNewWay() || (transaction.category && transaction.category !== "OTHER") || savedFor(transactionCategoryOverrides, transaction)) return false;
  if ((store.accounts[transaction.account_id] || {}).type !== "depository") return false;
  if (transaction.amount < 0) return !isRefund(transaction);
  return isPeerTransfer(transaction) || TRANSFER_TEXT.test(plainMerchantText(transaction)) || OTHER_LOAN_TEXT.test(plainMerchantText(transaction)) || /\batm\b|cash withdrawal/.test(plainMerchantText(transaction));
}

// The one test for "is this spending". Every total, category and list goes through it.
function countsAsSpending(transaction, store) {
  return (!NOT_SPENDING_CATEGORIES.includes(transaction.category) || isTransferCountedAsSpending(transaction)) && !isMoneyMovedNotSpent(transaction)
    && !isTransferLine(transaction, store) && !isUnlabeledMoneyMove(transaction, store) && !chargeFlagOf(transaction).duplicate;
}

// Everything that counts as spending (card and bank purchases, refunds as negatives), newest first.
// Each one is a copy: dated by when you bought it, less any share someone pays you back, with refunds tied to their purchase.
// A charge you marked as a duplicate, or one paid back in full, is left out.
function spendingCharges(store) {
  const charges = Object.values(store.transactions)
    .filter((transaction) => countsAsSpending(transaction, store))
    .map((transaction) => {
      const theirShare = paybackShareOf(transaction);
      const purchaseDate = purchaseDateOf(transaction);
      return { ...transaction, date: purchaseDate, posted_date: transaction.date, amount: roundCents(transaction.amount - theirShare), payback_share: theirShare || undefined, payback_settled: theirShare && chargeFlagOf(transaction).payback.settled ? true : undefined, full_amount: theirShare ? transaction.amount : undefined };
    })
    .filter((charge) => !(charge.payback_share && charge.amount === 0));
  return linkRefunds(charges).sort((first, second) => second.date.localeCompare(first.date));
}

// Paychecks and other income deposited to your bank accounts in a month. A deposit counts when the bank calls it income,
// when its text says payroll or direct deposit, or when it contains a word from settings.paycheck.deposit_text_contains.
// Bank deposits that look like pay: the bank calls them income, the text says payroll or direct deposit,
// or the text contains a word from settings.paycheck.deposit_text_contains. Newest first.
// Money back, not money earned: refunds, returns, reversals and tax refunds.
const REFUND_TEXT = /refund|reversal|chargeback|return credit|merchandise return|purchase return/;
function isRefund(transaction) {
  const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
  return /REFUND/.test(String(transaction.category_detail || "")) || REFUND_TEXT.test(text);
}

// Refunds in a month (on any account), newest first. Amounts come back positive.
function refundsInMonth(store, yearMonth) {
  return Object.values(store.transactions)
    .filter((transaction) => transaction.amount < 0 && transaction.date.startsWith(yearMonth) && isRefund(transaction) && !isMoneyMovedNotSpent(transaction))
    .map((transaction) => ({ ...transaction, amount: -transaction.amount }))
    .sort((first, second) => second.date.localeCompare(first.date));
}

// Interest and dividends are money the account earns, not pay.
// Money to or from a friend through a payment app (Zelle, Venmo, Cash App, PayPal, Apple Cash). Never a paycheck.
const PEER_TRANSFER_TEXT = /\bzelle\b|\bvenmo\b|cash ?app|square cash|\bpaypal\b|apple cash|google pay|\bp2p\b|person to person/;
function isPeerTransfer(transaction) {
  // "PAYPAL *STORE", or a payment-app line the bank files under a real category, is a purchase, not a friend.
  if (readsTheNewWay() && transaction.amount > 0 && (/(paypal|venmo) ?\*/i.test(String(transaction.name || "")) || (transaction.category && !/^(TRANSFER|OTHER)/.test(transaction.category)))) return false;
  const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
  return PEER_TRANSFER_TEXT.test(text);
}

function isInterest(transaction) {
  const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
  return /INTEREST|DIVIDEND/.test(String(transaction.category_detail || "")) || /\binterest\b|\bint (paid|pymt|earned)|\bdividend/.test(text);
}

// A real paycheck is at least half the usual take-home. Anything smaller (interest, a small refund, a cash-back
// deposit, a friend paying you back) can never stand in for a payday.
// When you have set your payroll words (Earnings > hold your pay > payroll words), a deposit must also contain them.
function isPaycheckSized(deposit, settings) {
  const usualPay = Number(settings && settings.paycheck && settings.paycheck.usual_take_home_amount) || 0;
  if (usualPay > 0 && -deposit.amount < usualPay * 0.5) return false;
  const payrollWords = ((settings && settings.paycheck && settings.paycheck.deposit_text_contains) || []).map((word) => String(word).toLowerCase()).filter(Boolean);
  const text = (String(deposit.merchant_name || "") + " " + String(deposit.name || "")).toLowerCase();
  return payrollWords.length === 0 || payrollWords.some((word) => text.includes(word));
}

function payDeposits(store, settings, isWanted) {
  const hintWords = ((settings && settings.paycheck && settings.paycheck.deposit_text_contains) || []).map((word) => String(word).toLowerCase());
  return Object.values(store.transactions).filter((transaction) => {
    if (transaction.amount >= 0 || !isWanted(transaction)) return false; // a pending paycheck counts: it is already in the bank's available balance
    const account = store.accounts[transaction.account_id];
    if (!account || account.type !== "depository" || ownTransferIds.has(transaction.transaction_id) || isSavingsMove(transaction) || isRefund(transaction) || isInterest(transaction) || isPeerTransfer(transaction)) return false; // money back (savings, refunds) and interest are not pay
    const text = (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
    return transaction.category === "INCOME" || /payroll|direct dep/.test(text) || hintWords.some((word) => text.includes(word));
  }).sort((first, second) => second.date.localeCompare(first.date));
}

// Split direct deposit: the employer sends part of each paycheck straight to another of your accounts (usually savings).
// settings.paycheck.split_deposits = [{ account_mask, account_name, amount }]. Those deposits are pay too. A deposit counts
// when it lands in that account within a quarter of the usual amount and is not a transfer you made from another account.
function splitPayDeposits(store, settings, isWanted) {
  const splits = ((settings && settings.paycheck && settings.paycheck.split_deposits) || []).filter((split) => split.amount > 0);
  if (!splits.length) return [];
  const allTransactions = Object.values(store.transactions);
  const isOwnTransfer = (deposit) => allTransactions.some((other) => other.account_id !== deposit.account_id && other.amount > 0 && roundCents(other.amount) === roundCents(-deposit.amount)
    && Math.abs(Date.parse(other.date) - Date.parse(deposit.date)) <= 3 * 86400000 && (store.accounts[other.account_id] || {}).type === "depository");
  return allTransactions.filter((transaction) => {
    if (transaction.amount >= 0 || !isWanted(transaction)) return false;
    const account = store.accounts[transaction.account_id];
    const split = account && account.type === "depository" && splits.find((entry) => entry.account_mask === account.mask);
    if (!split || isRefund(transaction) || isInterest(transaction) || isPeerTransfer(transaction)) return false;
    return Math.abs(-transaction.amount - split.amount) <= split.amount * 0.25 && !isOwnTransfer(transaction);
  }).sort((first, second) => second.date.localeCompare(first.date));
}

// Everything one paycheck brings home: what lands in checking plus any part sent straight to savings.
function paycheckTotalTakeHome(paycheck) {
  const toOtherAccounts = ((paycheck && paycheck.split_deposits) || []).reduce((sum, split) => sum + (Number(split.amount) || 0), 0);
  return roundCents((Number(paycheck && paycheck.usual_take_home_amount) || 0) + toOtherAccounts);
}

// Paychecks and other income deposited to your bank accounts in a month (including pay split straight to savings).
function earnedInMonth(store, yearMonth, settings) {
  const inMonth = (transaction) => transaction.date.startsWith(yearMonth);
  const mainDeposits = payDeposits(store, settings, inMonth);
  const mainIds = new Set(mainDeposits.map((deposit) => deposit.transaction_id));
  const deposits = [...mainDeposits, ...splitPayDeposits(store, settings, inMonth).filter((deposit) => !mainIds.has(deposit.transaction_id))].sort((first, second) => second.date.localeCompare(first.date));
  return { total: roundCents(-deposits.reduce((sum, transaction) => sum + transaction.amount, 0)), count: deposits.length, deposits };
}


// Which scheduled paydays already have their deposit? Each recent pay deposit is matched to the closest payday that is
// up to 4 days before it or up to 6 days after it, so a paycheck sent early (before a holiday, say) is matched to the
// payday it is for. Returns { "2026-11-27": deposit, ... }.
function paydayDepositMatches(store, settings, today) {
  const matches = {};
  if (!settings || !settings.paycheck) return matches;
  const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const deposits = payDeposits(store, settings, (transaction) => transaction.date >= shift(today, -24) && transaction.date <= today && isPaycheckSized(transaction, settings)).reverse();
  const paydays = [];
  for (let offset = -28; offset <= 8; offset++) if (isPaydayOn(settings.paycheck, shift(today, offset))) paydays.push(shift(today, offset));
  for (const deposit of deposits) {
    let best = null, bestGap = Infinity;
    for (const payday of paydays) {
      const gap = Math.round((Date.parse(payday + "T00:00:00Z") - Date.parse(deposit.date + "T00:00:00Z")) / 86400000);
      if (matches[payday] || gap < -4 || gap > 6) continue;
      if (Math.abs(gap) < bestGap) { best = payday; bestGap = Math.abs(gap); }
    }
    if (best) matches[best] = deposit;
  }
  return matches;
}

// Upcoming paydays (after today) whose paycheck has already arrived, so they must not be counted again.
function paidEarlyPaydays(store, settings, today) {
  return Object.keys(paydayDepositMatches(store, settings, today)).filter((payday) => payday > today);
}

// Paychecks you typed in ahead of time (settings.paycheck.expected_paychecks: [{date, amount}]). Each one stands in for the
// scheduled payday closest to it (same window as a real deposit) until the bank shows a pay deposit within 4 days of that
// date; then the real deposit takes over and the typed one is ignored. Typed paychecks more than 7 days old with no
// deposit are dropped. Returns { list: still-expected paychecks, replacedPaydays: scheduled paydays they stand in for }.
// The bank balance moves before a deposit shows up in the charges. So a typed paycheck dated today or earlier counts as
// "already in your balance" on its own when checking rose by about that much since the last snapshot before its date.
let checkingNowForPaycheckGuess = null;
let checkingSnapshotsForPaycheckGuess = {};
function setCheckingHistory(checkingNow, snapshotsByDate) {
  checkingNowForPaycheckGuess = typeof checkingNow === "number" ? checkingNow : null;
  checkingSnapshotsForPaycheckGuess = snapshotsByDate || {};
}
function checkingRiseBefore(dateText) {
  const earlierDates = Object.keys(checkingSnapshotsForPaycheckGuess).filter((date) => date < dateText && checkingSnapshotsForPaycheckGuess[date] && typeof checkingSnapshotsForPaycheckGuess[date].checking === "number").sort();
  if (checkingNowForPaycheckGuess === null || !earlierDates.length) return null;
  return roundCents(checkingNowForPaycheckGuess - checkingSnapshotsForPaycheckGuess[earlierDates[earlierDates.length - 1]].checking);
}

function expectedPaychecks(store, settings, today) {
  const result = { list: [], replacedPaydays: [] };
  const typed = (settings && settings.paycheck && settings.paycheck.expected_paychecks) || [];
  if (!typed.length) return result;
  const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  for (const entry of typed) {
    if (entry.date < shift(today, -7)) continue;
    const realDepositArrived = payDeposits(store, settings, (transaction) => transaction.date >= shift(entry.date, -4) && transaction.date <= shift(entry.date, 4) && isPaycheckSized(transaction, settings)).length > 0;
    if (realDepositArrived) continue;
    const rise = entry.in_balance || entry.date > today ? null : checkingRiseBefore(entry.date);
    const balanceAlreadyHoldsIt = rise !== null && rise >= entry.amount * 0.9;
    result.list.push(balanceAlreadyHoldsIt ? { ...entry, in_balance: true } : entry);
    let closestPayday = null;
    for (let gap = -4; gap <= 6; gap++) {
      const payday = shift(entry.date, gap);
      if (isPaydayOn(settings.paycheck, payday) && (closestPayday === null || Math.abs(gap) < Math.abs(closestPayday.gap))) closestPayday = { payday, gap };
    }
    if (closestPayday) result.replacedPaydays.push(closestPayday.payday);
  }
  return result;
}

// The most common pay deposit amount the bank has shown (a bonus or overtime check is a one-off, so it loses).
// Returns null when there are no pay deposits yet.
function usualPayDeposit(store, settings) {
  const timesSeen = {};
  for (const deposit of payDeposits(store, settings, () => true)) timesSeen[-deposit.amount] = (timesSeen[-deposit.amount] || 0) + 1;
  const amounts = Object.keys(timesSeen).map(Number).sort((first, second) => timesSeen[second] - timesSeen[first] || second - first);
  return amounts.length ? amounts[0] : null;
}

// Money moved in or out of your bank accounts that is neither pay nor spending: Zelle, Venmo, Cash App, PayPal,
// Apple Cash and transfers the bank labels as transfers, plus money sent from a card that way. Card payments are left out.
// Never part of total spent, and a line that counts as spending is never listed here.
// Transfers to or from your own savings are not spending and are skipped. Add other names to settings.transfers_ignore_text.
function transfersInMonth(store, yearMonth, settings, isBill = () => false) {
  const inMonth = (transaction) => transaction.date.startsWith(yearMonth);
  const payIds = new Set([...payDeposits(store, settings, inMonth), ...splitPayDeposits(store, settings, inMonth)].map((transaction) => transaction.transaction_id));
  const ignoredWords = [...((settings && settings.transfers_ignore_text) || []).map((word) => String(word).toLowerCase())];
  const savingsMask = settings && settings.account_masks && settings.account_masks.savings;
  const savingsMovesFromBank = Object.values(store.transactions).filter(isSavingsMove);
  // The savings account's own copy of a move names the bank it came from (not the savings bank), so match it to the bank's line:
  // the same amount going the other way on another account within 5 days. It belongs only in Savings, never in Transfers.
  const isSavingsAccountsOwnCopy = (transaction) => {
    const account = store.accounts[transaction.account_id];
    if (savingsMask && account && account.mask === savingsMask) return true;
    return savingsMovesFromBank.some((move) => move.account_id !== transaction.account_id && Math.abs(move.amount + transaction.amount) < 0.01
      && Math.abs(Date.parse(move.date) - Date.parse(transaction.date)) <= 5 * 86400000);
  };
  const items = Object.values(store.transactions).filter((transaction) => {
    if (ignoredWords.some((word) => plainMerchantText(transaction).includes(word)) || isSavingsAccountsOwnCopy(transaction)) return false;
    if (transaction.pending || !transaction.date.startsWith(yearMonth) || payIds.has(transaction.transaction_id) || isBill(transaction) || isMoneyMovedNotSpent(transaction) || isTransferCountedAsSpending(transaction) || countsAsSpending(transaction, store)) return false;
    const account = store.accounts[transaction.account_id];
    if (!account || (account.type !== "depository" && !(account.type === "credit" && transaction.amount > 0))) return false;
    return readsLikeTransfer(transaction, store) || (account.type === "depository" && /paypal/.test(plainMerchantText(transaction)));
  }).sort((first, second) => second.date.localeCompare(first.date));
  const sumOf = (list) => roundCents(list.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0));
  return { items, totalIn: sumOf(items.filter((transaction) => transaction.amount < 0)), totalOut: sumOf(items.filter((transaction) => transaction.amount > 0)) };
}

// Money moved between your bank and your savings in a month (pending included), seen from the bank side:
// amount > 0 left the bank for savings, amount < 0 came back from savings. The savings account's own copy is skipped.
function savingsMovesInMonth(store, yearMonth, settings) {
  const savingsMask = settings && settings.account_masks && settings.account_masks.savings;
  const items = Object.values(store.transactions).filter((transaction) => {
    const account = store.accounts[transaction.account_id];
    if (!account || account.type !== "depository" || (savingsMask && account.mask === savingsMask)) return false;
    return transaction.date.startsWith(yearMonth) && isSavingsMove(transaction);
  }).sort((first, second) => second.date.localeCompare(first.date));
  const sumOf = (list) => roundCents(list.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0));
  return { items, toSavings: sumOf(items.filter((transaction) => transaction.amount > 0)), fromSavings: sumOf(items.filter((transaction) => transaction.amount < 0)) };
}

// Puts a spending-history backup back into the phone's saved copy. What is already on the phone wins; the backup only fills gaps.
// Returns null when the file is not a spending-history backup. Plaid cursors are left alone so the next refresh stays valid.
function mergeHistoryBackup(store, backup) {
  if (!backup || backup.finance_os_backup !== "spending_history" || !backup.transactions || typeof backup.transactions.transactions !== "object") return null;
  const merged = structuredClone(store);
  merged.accounts = { ...backup.transactions.accounts, ...store.accounts };
  merged.transactions = { ...backup.transactions.transactions, ...store.transactions };
  const addedCount = Object.keys(merged.transactions).length - Object.keys(store.transactions).length;
  return { store: merged, addedCount, billMarks: Array.isArray(backup.bill_marks) ? backup.bill_marks : [] };
}

function monthsWithSpending(charges) {
  return [...new Set(charges.map((charge) => charge.date.slice(0, 7)))].sort().reverse();
}

// One month, grouped by category, biggest first. Pending charges are included and counted separately too.
function monthlyBreakdown(charges, yearMonth) {
  const inMonth = charges.filter((charge) => charge.date.startsWith(yearMonth));
  const byCategory = {};
  for (const charge of inMonth) {
    const parts = chargeParts(charge);
    for (const { category, amount } of parts) {
      byCategory[category] = byCategory[category] || { category, name: categoryDisplayName(category), total: 0, charges: [] };
      byCategory[category].total = roundCents(byCategory[category].total + amount);
      byCategory[category].charges.push(parts.length > 1 ? { ...charge, amount, is_split_part: true } : charge);
    }
  }
  const categories = Object.values(byCategory).filter((entry) => entry.total > 0).sort((first, second) => second.total - first.total);
  const total = roundCents(categories.reduce((sum, entry) => sum + entry.total, 0));
  for (const entry of categories) entry.share = total > 0 ? Math.round((entry.total / total) * 100) : 0;
  const merchantTotals = {};
  for (const charge of inMonth) merchantTotals[merchantName(charge)] = roundCents((merchantTotals[merchantName(charge)] || 0) + charge.amount);
  const topMerchants = Object.entries(merchantTotals).filter(([, amount]) => amount > 0).sort((first, second) => second[1] - first[1]).slice(0, 5).map(([name, amount]) => ({ name, amount }));
  const pendingTotal = roundCents(inMonth.filter((charge) => charge.pending && charge.amount > 0).reduce((sum, charge) => sum + charge.amount, 0));
  return { yearMonth, total, categories, topMerchants, pendingTotal };
}

// Bill charges that count in a month. A savings move, a card payment or a move between your own accounts never does,
// even when it fits a bill's words, unless you marked it as a bill or picked its category by hand.
function billChargesInMonth(store, billCharges, yearMonth) {
  const isOwnMove = (charge) => isNeverABill(charge) || (ownMoveIds.has(charge.transaction_id) && readsLikeTransfer(charge, store));
  const isChosenByHand = (charge) => billCharges[charge.transaction_id] === "Marked by you" || savedFor(transactionCategoryOverrides, charge);
  return Object.values(store.transactions).filter((charge) => billCharges[charge.transaction_id] && charge.date.startsWith(yearMonth) && charge.amount > 0 && (isChosenByHand(charge) || !isOwnMove(charge)))
    .sort((first, second) => first.date.localeCompare(second.date));
}

// The one place a month's spending is added up: total = bills + every category. Transfers and savings are in neither.
// charges = spending that is not a bill (nonBillCharges); billCharges = what matchBills found.
function monthSpendingTotals(store, charges, billCharges, yearMonth) {
  const month = monthlyBreakdown(charges, yearMonth);
  const bills = billChargesInMonth(store, billCharges, yearMonth);
  const billsTotal = roundCents(bills.reduce((sum, charge) => sum + charge.amount, 0));
  return { month, bills, billsTotal, everythingElse: month.total, total: roundCents(month.total + billsTotal) };
}

// What was left out of the month's total, for the "What's counted" sheet: { transfers, savings, cardPayments, loanPayments }.
function notCountedInMonth(store, billCharges, yearMonth, settings) {
  const transfers = transfersInMonth(store, yearMonth, settings, (charge) => Boolean(billCharges[charge.transaction_id]));
  const countedBills = new Set(billChargesInMonth(store, billCharges, yearMonth).map((charge) => charge.transaction_id));
  const paidFromBank = Object.values(store.transactions).filter((transaction) => transaction.amount > 0 && transaction.date.startsWith(yearMonth) && !countedBills.has(transaction.transaction_id)
    && (store.accounts[transaction.account_id] || {}).type === "depository" && !isSavingsMove(transaction) && !countsAsSpending(transaction, store));
  const isCard = (transaction) => isCardPayment(transaction) && !isOtherLoanPayment(transaction);
  const sumOf = (list) => roundCents(list.reduce((sum, transaction) => sum + transaction.amount, 0));
  return { transfers, savings: savingsMovesInMonth(store, yearMonth, settings), cardPayments: sumOf(paidFromBank.filter(isCard)), loanPayments: sumOf(paidFromBank.filter((transaction) => transaction.category === "LOAN_PAYMENTS" && !isCard(transaction))) };
}

// This month against last month, by category. upToDay limits last month to the same days
// (for a month still in progress), so a half month is not compared with a whole one.
function previousYearMonth(yearMonth) {
  const [year, month] = yearMonth.split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

function monthComparison(charges, yearMonth, upToDay = 31) {
  const previousMonth = previousYearMonth(yearMonth);
  const current = monthlyBreakdown(charges, yearMonth);
  const previousCharges = charges.filter((charge) => Number(charge.date.slice(8, 10)) <= upToDay);
  const previous = monthlyBreakdown(previousCharges, previousMonth);
  const previousByCategory = Object.fromEntries(previous.categories.map((entry) => [entry.category, entry.total]));
  const names = new Set([...current.categories.map((entry) => entry.category), ...previous.categories.map((entry) => entry.category)]);
  const currentByCategory = Object.fromEntries(current.categories.map((entry) => [entry.category, entry.total]));
  const categories = [...names].map((category) => {
    const total = currentByCategory[category] || 0;
    const before = previousByCategory[category] || 0;
    return { category, name: categoryDisplayName(category), total, previousTotal: before, difference: roundCents(total - before) };
  }).sort((first, second) => Math.abs(second.difference) - Math.abs(first.difference));
  return { previousMonth, total: current.total, previousTotal: previous.total, difference: roundCents(current.total - previous.total), hasPrevious: previous.total > 0, categories };
}

function pendingCharges(store) {
  return Object.values(store.transactions).filter((transaction) => transaction.pending && transaction.amount > 0).sort((first, second) => second.date.localeCompare(first.date));
}

// { accountId: total of that account's pending charges }
function pendingTotalsByAccount(store) {
  const totals = {};
  for (const charge of pendingCharges(store)) totals[charge.account_id] = roundCents((totals[charge.account_id] || 0) + charge.amount);
  return totals;
}

// Which bank account is this card? The refresh remembers each card by its last four digits.
function accountIdForCard(store, settings, cardKey) {
  const mask = (settings.card_masks || {})[cardKey];
  const match = Object.entries(store.accounts).find(([, account]) => account.mask === mask && account.type === "credit");
  return match ? match[0] : null;
}

function pendingChargesForCard(store, settings, cardKey) {
  const accountId = accountIdForCard(store, settings, cardKey);
  return accountId ? pendingCharges(store).filter((charge) => charge.account_id === accountId) : [];
}

// How much of this card's open statement is pending charges (0 if none).
function pendingAmountOnCard(card) {
  return roundCents(card.balances_by_statement.reduce((sum, statement) => sum + (statement.pending_amount || 0), 0));
}

// The bank reports a new statement a day or two after it closes. Until then everything sits in Open.
// This guesses the split for those days: charges dated on or before the close day are Closed, later ones stay Open.
// Returns null when no guess is needed (the bank already shows a closed statement, no recent close day, nothing to move).
const ESTIMATE_MAX_DAYS_AFTER_CLOSE = 5;
function estimatedStatementSplit(card, store, accountId, todayDateText) {
  const hasClosedStatement = card.balances_by_statement.some((statement) => !statement.still_accumulating);
  const openStatement = card.balances_by_statement.find((statement) => statement.still_accumulating);
  if (hasClosedStatement || !openStatement || !accountId || !card.statement_close_day) return null;
  const [todayYear, todayMonth, todayDay] = todayDateText.split("-").map(Number);
  let lastCloseDate = null;
  for (let daysBack = 0; daysBack <= 31 && !lastCloseDate; daysBack++) {
    const day = new Date(Date.UTC(todayYear, todayMonth - 1, todayDay - daysBack));
    const lastDayOfThatMonth = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
    if (day.getUTCDate() === Math.min(card.statement_close_day, lastDayOfThatMonth)) lastCloseDate = day.toISOString().slice(0, 10);
  }
  const daysSinceClose = lastCloseDate ? Math.round((new Date(todayDateText) - new Date(lastCloseDate)) / 86400000) : 0;
  if (daysSinceClose < 1 || daysSinceClose > ESTIMATE_MAX_DAYS_AFTER_CLOSE) return null;
  const chargedAfterClose = roundCents(Object.values(store.transactions)
    .filter((charge) => charge.account_id === accountId && charge.date > lastCloseDate && charge.amount > 0)
    .reduce((sum, charge) => sum + charge.amount, 0));
  const openAmount = roundCents(Math.min(openStatement.amount, chargedAfterClose));
  const closedAmount = roundCents(openStatement.amount - openAmount);
  if (closedAmount < 0.005) return null;
  return { closedAmount, openAmount, closeDate: lastCloseDate };
}

// A replaced card (lost or stolen) comes back from the bank as a new account with new last digits, and the bank
// often copies the old card's recent charges onto it. Move the old card's charges onto the new account and drop
// the copies, so nothing shows twice and the card's history stays in one place.
function mergeReplacedCardAccount(store, oldMask, newMask) {
  const updated = structuredClone(store);
  const creditIdsWithMask = (mask) => Object.keys(updated.accounts).filter((id) => updated.accounts[id].type === "credit" && updated.accounts[id].mask === mask);
  const oldAccountIds = creditIdsWithMask(oldMask);
  const newAccountId = creditIdsWithMask(newMask)[0];
  if (!newAccountId || oldAccountIds.length === 0 || oldMask === newMask) return updated;
  const chargeTwinKey = (charge) => charge.date + "|" + Number(charge.amount).toFixed(2) + "|" + plainMerchantText(charge);
  const chargesOnNewCard = new Set(Object.values(updated.transactions).filter((charge) => charge.account_id === newAccountId).map(chargeTwinKey));
  for (const [transactionId, charge] of Object.entries(updated.transactions)) {
    if (!oldAccountIds.includes(charge.account_id)) continue;
    if (charge.pending || chargesOnNewCard.has(chargeTwinKey(charge))) delete updated.transactions[transactionId];
    else updated.transactions[transactionId] = { ...charge, account_id: newAccountId };
  }
  for (const oldAccountId of oldAccountIds) delete updated.accounts[oldAccountId];
  return updated;
}

if (typeof module !== "undefined") module.exports = { setBankReading, readsTheNewWay, categoryFromBank, setOwnTransferPairs, isOtherLoanPayment,
  // Moved to bank-timing.js; tests that still ask here are passed on (looked up late, because that file needs this one).
  get paymentsAlreadyLeftChecking() { return require("./bank-timing.js").paymentsAlreadyLeftChecking; },
  get unclearedCardPaymentsFromChecking() { return require("./bank-timing.js").unclearedCardPaymentsFromChecking; },
  isPeerTransfer, splitPayDeposits, paycheckTotalTakeHome, estimatedStatementSplit, setChargeFlags, chargeFlagOf, paybackShareOf, purchaseDateOf, merchantKeyOf, linkRefunds, possibleDuplicates, savedFor, isInterest, isPaycheckSized, mergeReplacedCardAccount, isRefund, refundsInMonth, payDeposits, setChargeSplits, chargeParts, setChargeNotes, chargeNoteOf, tagsFromText, setSavingsAccountWords, isCardPayment, isSavingsMove, isMoneyMovedNotSpent, savingsMovesInMonth, plainMerchantText, setTransactionCategories, categoryDisplayName, spendingCategoryChoices, expectedPaychecks, setCheckingHistory, paydayDepositMatches, paidEarlyPaydays, setMerchantRules, mergeHistoryBackup, transfersInMonth, earnedInMonth, usualPayDeposit, categoryOf, pendingAmountOnCard, emptyTransactionStore, applyTransactionChanges, spendingCharges, monthsWithSpending, isNeverABill, billChargesInMonth, monthSpendingTotals, notCountedInMonth, monthlyBreakdown, monthComparison, previousYearMonth, pendingCharges, pendingTotalsByAccount, accountIdForCard, pendingChargesForCard, merchantName, CATEGORY_NAMES };
