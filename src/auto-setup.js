// Set up from the bank: after the first refresh, read the bank history and fill in what a person would otherwise type.
// Pay (how often, which day, the regular check, the payroll words, and the part the employer sends straight to savings),
// credit cards (limit, close day, due day, annual fee), bills and subscriptions (name, amount, day, the words the bank
// uses, and whether it is an Expense or a Subscription) and savings transfers.
// Math only, no network, no screen. It only fills what is empty and never changes what the person typed.
// Uses only the free transaction feed (no paid Plaid recurring product).

const autoTools = typeof module !== "undefined" ? require("./spending.js") : { isPeerTransfer, isCardPayment, isRefund, isInterest };

const AUTO_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const AUTO_HISTORY_DAYS = 200; // about six and a half months of bank history is read
// Words banks add to every line; they never tell two payers or merchants apart.
const AUTO_NOISE_WORDS = new Set(["ach", "ppd", "ccd", "web", "id", "co", "entry", "descr", "des", "dir", "dep", "direct", "deposit", "payroll", "pay", "payment", "pmt",
  "indn", "trn", "orig", "inc", "llc", "corp", "the", "from", "to", "for", "online", "transfer", "debit", "credit", "purchase", "pos", "recurring", "autopay", "bill",
  "www", "com", "card", "sale", "check", "checkcard", "visa", "mastercard", "type", "name", "and", "via", "xfer", "ref", "conf", "num", "ach_debit", "ach_credit",
  "usa", "llp", "ltd", "company", "services", "service", "inst", "edi", "pymnt", "pymnts", "web_pay", "tel", "epay", "mobile", "monthly"]);
const PAY_TEXT = /payroll|direct dep|dir dep|\bsalary\b|\bwages?\b|\bpayrl\b|\bpay ?check\b/;
const ONE_OFF_DEPOSIT_TEXT = /mobile deposit|remote deposit|check deposit|\batm\b|deposit at|branch deposit|cash deposit|tax ref|irs treas|treas 310|cashback|cash back|reward/;

// ---- What kind of recurring charge a line is. Order matters: a friend transfer, then an Expense (rent, power, phone,
// insurance, loans, tolls, child care), then a Subscription (streaming, apps, gyms, memberships), then a store you visit.
// Expenses go on the Expenses tab, everything else that repeats on the Subscriptions tab.
const ESSENTIAL_TEXT = new RegExp([
  "\\brent\\b", "apartment", "\\bapts?\\b", "leasing", "property management", "properties", "realty", "residential", "landlord", "rentcafe", "yardi", "appfolio", "bilt", "split ?pay",
  "mortgage", "\\bhoa\\b", "homeowners? assoc",
  "electric", "\\benergy\\b", "power ?(&|and) ?light", "utilit", "\\bwater\\b", "sewer", "\\btrash\\b", "waste management", "natural gas", "gas (co|company|service)\\b", "\\batmos\\b", "centerpoint", "\\bspire\\b", "\\bnicor\\b", "piedmont",
  "insurance", "\\binsur", "geico", "progressive", "state farm", "allstate", "\\busaa\\b", "liberty mutual", "farmers ins", "nationwide", "lemonade", "travelers",
  "\\bloan\\b", "lending", "auto (finance|financial|loan|pay)", "financial services", "navient", "nelnet", "mohela", "sallie mae", "aidvantage", "great lakes", "edfinancial", "student",
  "tuition", "daycare", "child ?care", "preschool", "child support",
  "verizon", "at ?& ?t\\b", "\\batt\\b", "t-?mobile", "sprint", "cricket", "metro ?pcs", "boost mobile", "mint mobile", "\\bvisible\\b", "us cellular", "straight talk", "tracfone", "google fi\\b",
  "xfinity", "comcast", "spectrum", "charter comm", "cox comm", "frontier", "centurylink", "lumen", "optimum", "google fiber", "starlink", "internet", "wireless", "\\bcable\\b",
  "\\btoll", "tollway", "toll road", "e-?z ?pass", "sunpass", "fastrak", "txtag", "peach pass", "i-?pass",
  "storage", "public storage", "extra space",
  "city of", "town of", "county", "municipal", "water district", "\\bmud\\b", "propane", "pest control", "terminix", "orkin", "lawn care", "property tax", "tax payment", "usataxpymt",
].join("|"));
const ESSENTIAL_CATEGORY = /^RENT_AND_UTILITIES|^LOAN_PAYMENTS|INSURANCE|CHILDCARE|EDUCATION|TRANSPORTATION_TOLLS|TELEPHONE|INTERNET_AND_CABLE|STORAGE/;
const SUBSCRIPTION_TEXT = new RegExp([
  "netflix", "hulu", "disney", "\\bmax\\b", "\\bhbo\\b", "peacock", "paramount", "showtime", "starz", "spotify", "pandora", "sirius", "apple", "itunes", "icloud", "youtube", "google",
  "audible", "kindle", "\\bprime\\b", "adobe", "microsoft", "\\bxbox\\b", "playstation", "nintendo", "steampowered", "dropbox", "openai", "chatgpt", "anthropic", "claude", "github", "notion", "canva",
  "grammarly", "duolingo", "patreon", "substack", "nytimes", "new york times", "\\bwsj\\b", "washington post", "economist", "crunchyroll", "fubo", "sling", "espn", "dazn", "tidal", "calm\\.com", "headspace",
  "peloton", "planet fitness", "la fitness", "anytime fitness", "24 hour fitness", "crunch fitness", "equinox", "orangetheory", "\\bgym\\b", "fitness", "\\bymca\\b",
  "simplisafe", "\\badt\\b", "\\bring\\b", "norton", "mcafee", "vpn", "1password", "lastpass", "dashpass", "uber one", "instacart\\+", "walmart\\+", "walmart plus",
  "membership", "subscription", "hellofresh", "blue apron", "factor ?75", "dollar shave", "ipsy", "birchbox", "fabfitfun", "barkbox", "oura", "whoop", "strava", "myfitnesspal",
  "bumble", "tinder", "hinge", "linkedin", "zoom", "squarespace", "wix", "godaddy", "namecheap", "\\bmlb\\b", "\\bnfl\\b", "\\bnba\\b",
  "vimeo", "chegg", "coursera", "masterclass", "skillshare", "babbel", "rosetta stone", "nordvpn", "expressvpn", "surfshark", "proton", "backblaze", "twitch", "discord", "midjourney", "figma", "slack", "scribd", "blinkist",
  "britbox", "acorn tv", "discovery\\+", "shudder", "mubi", "curiosity ?stream", "audiobooks", "siriusxm", "ancestry", "23andme", "lifelock", "credit karma",
].join("|"));
const SUBSCRIPTION_CATEGORY = /TV_AND_MOVIES|MUSIC_AND_AUDIO|GYMS_AND_FITNESS|DIGITAL_PURCHASE|STREAMING/;
// Paid plans sold by delivery and food companies: a real subscription even though the bank files it under food.
const FOOD_SUBSCRIPTION_TEXT = /dashpass|uber one|grubhub\+|instacart\+|hellofresh|blue apron|factor ?75|home chef|green chef|everyplate|thrive market/;
// Places you go: restaurants, coffee, groceries, gas, rides and delivery. They can line up on a calendar by chance
// (a burger every payday) but they are never a bill.
const VISIT_CATEGORY = /^FOOD_AND_DRINK|GROCERIES|TRANSPORTATION_GAS|TRANSPORTATION_TAXIS|RIDE_SHARE|PERSONAL_CARE_HAIR|PERSONAL_CARE_LAUNDRY|ENTERTAINMENT_CASINOS|^TRAVEL/;
const VISIT_TEXT = /mcdonald|starbucks|chick-?fil|taco bell|wendy|burger|sonic drive|whataburger|subway|chipotle|dunkin|panera|domino|pizza|doordash|uber ?eats|grubhub|postmates|\buber\b|\blyft\b|\bshell\b|exxon|chevron|quiktrip|\bqt\b|racetrac|7-eleven|circle k|buc-?ee|valero|\bkroger\b|\bh-?e-?b\b|aldi|publix|safeway|whole foods|trader joe|sprouts|\bcafe\b|coffee|restaurant|\bgrill\b|diner|taqueria|bakery|liquor|\bbar\b/;
// Shops: a charge here repeats as a bill only when it is the exact same amount every month (Amazon Prime, Apple One).
const SHOP_CATEGORY = /^GENERAL_MERCHANDISE|^HOME_IMPROVEMENT|PHARMAC|^ENTERTAINMENT/;
const SHOP_TEXT = /walmart|target|costco|sam'?s club|amazon|best buy|home depot|lowe'?s|cvs|walgreens|dollar general|dollar tree|ikea|etsy|ebay/;
// Moving your own money, never a bill: brokerages, robo-savers and cash withdrawals.
// Words of a bill paid by autopay or bank bill pay. An unknown payee with these words, paid from checking, is a bill.
const BILL_PAY_TEXT = /autopay|auto pay|auto-pay|bill ?pay|\bach\b|\bppd\b|web pmt|e-?pay|\bpymt\b|\bpmt\b|\bpayment\b|\butil/;
const OWN_MONEY_TEXT = /\batm\b|withdrawal|robinhood|fidelity|vanguard|schwab|e\*?trade|webull|acorns|betterment|stash|coinbase|savings|\bsav\b|brokerage|investment|\bira\b|401k/;

function autoCents(amount) {
  return Math.round(amount * 100) / 100;
}

function autoShiftDays(dateText, days) {
  return new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

function autoDaysBetween(firstDate, secondDate) {
  return Math.round((Date.parse(secondDate + "T00:00:00Z") - Date.parse(firstDate + "T00:00:00Z")) / 86400000);
}

function autoMedian(numbers) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function autoMostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  let best = null, bestCount = 0;
  for (const [value, count] of counts) if (count > bestCount) { best = value; bestCount = count; }
  return { value: best, count: bestCount };
}

function autoLineText(transaction) {
  return (String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase();
}

function autoCategoryText(transaction) {
  return String(transaction.category || "") + " " + String(transaction.category_detail || "");
}

// The words of a bank line without numbers, ids or punctuation: "ACME CORP PAYROLL PPD ID: 123" -> ["acme", "corp", "payroll", "ppd", "id"].
function autoWordsOf(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((word) => word && !/\d/.test(word));
}

// Who a deposit or charge is from or to: Plaid's cleaned merchant name when it has one, otherwise the first words of the line.
function autoSourceKey(transaction) {
  const words = autoWordsOf(transaction.merchant_name || transaction.name);
  return words.slice(0, 4).join(" ");
}

// One or two words that identify the payer or merchant in the bank's text (what charge_text_contains needs).
function autoTellingWords(transaction) {
  const words = autoWordsOf(transaction.merchant_name || transaction.name).filter((word) => word.length >= 3 && !AUTO_NOISE_WORDS.has(word));
  return [...new Set(words)].slice(0, 2);
}

function autoTitleCase(text) {
  return String(text).toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function autoNiceName(transaction) {
  if (transaction.merchant_name) return transaction.merchant_name;
  const words = autoWordsOf(transaction.name).filter((word) => !AUTO_NOISE_WORDS.has(word)).slice(0, 3).join(" ");
  return words ? autoTitleCase(words) : transaction.name || "Bill";
}

// "Zelle payment to JANE DOE 12345" -> "Zelle to Jane Doe"; "VENMO PAYMENT 1234" -> "Venmo".
function autoPeerName(transaction) {
  const text = String(transaction.name || transaction.merchant_name || "");
  const app = (text.match(/zelle|venmo|cash ?app|paypal|apple cash/i) || ["Transfer"])[0];
  const person = (text.match(/\b(?:to|for)\s+([a-z][a-z.' -]*[a-z])/i) || [])[1];
  const personWords = person ? autoWordsOf(person).filter((word) => !AUTO_NOISE_WORDS.has(word)).slice(0, 2).join(" ") : "";
  return autoTitleCase(app) + (personWords ? " to " + autoTitleCase(personWords) : "");
}

function autoIsTransferCategory(transaction) {
  return /^TRANSFER/.test(String(transaction.category || "")) || /^TRANSFER/.test(String(transaction.category_detail || ""));
}

// "peer" (Zelle and friends), "essential" (an Expense), "subscription", "visit" (never a bill), "shop" (exact amounts only) or "other".
function recurringKindOf(transaction) {
  const text = autoLineText(transaction);
  const category = autoCategoryText(transaction);
  if (autoTools.isPeerTransfer(transaction)) return "peer";
  // The bank's own category is the strongest signal, then the words on the line.
  if (ESSENTIAL_CATEGORY.test(category)) return "essential";
  if (SUBSCRIPTION_CATEGORY.test(category)) return "subscription";
  if (VISIT_CATEGORY.test(category)) return FOOD_SUBSCRIPTION_TEXT.test(text) ? "subscription" : "visit";
  if (ESSENTIAL_TEXT.test(text)) return "essential";
  if (SUBSCRIPTION_TEXT.test(text) || FOOD_SUBSCRIPTION_TEXT.test(text)) return "subscription";
  if (VISIT_TEXT.test(text)) return "visit";
  if (SHOP_CATEGORY.test(category) || SHOP_TEXT.test(text)) return "shop";
  return "other";
}

// ---- Pay. A paycheck repeats from the same payer on a steady rhythm. Zelle, Venmo, Cash App and other friend
// transfers, refunds, interest, check or ATM deposits and moves between your own accounts never count.
function payDepositCandidates(transactions, accounts, today) {
  const since = autoShiftDays(today, -AUTO_HISTORY_DAYS);
  return transactions.filter((transaction) => {
    if (!(transaction.amount < 0) || transaction.pending || transaction.date < since || transaction.date > today) return false;
    const account = accounts[transaction.account_id];
    if (!account || account.type !== "depository" || -transaction.amount < 100) return false;
    const text = autoLineText(transaction);
    if (autoTools.isPeerTransfer(transaction) || autoTools.isRefund(transaction) || autoTools.isInterest(transaction) || ONE_OFF_DEPOSIT_TEXT.test(text)) return false;
    const isWages = /INCOME_WAGES/.test(String(transaction.category_detail || "")) || PAY_TEXT.test(text);
    if (autoIsTransferCategory(transaction) && !isWages) return false; // money from your own savings or another bank
    return true;
  });
}

// The weekday (0 to 6) most paydays land on, and the share of paydays that agree.
function autoWeekdayAgreement(dates) {
  const common = autoMostCommon(dates.map((date) => new Date(date + "T00:00:00Z").getUTCDay()));
  return { weekday: common.value, share: dates.length ? common.count / dates.length : 0 };
}

function cadenceOf(dates) {
  const gaps = [];
  for (let position = 1; position < dates.length; position++) gaps.push(autoDaysBetween(dates[position - 1], dates[position]));
  const typicalGap = autoMedian(gaps);
  let frequency = null, expected = 0;
  if (typicalGap >= 6 && typicalGap <= 8) { frequency = "weekly"; expected = 7; }
  else if (typicalGap >= 12 && typicalGap <= 17) {
    // Every other week lands on one weekday (a holiday may move one check a day); twice a month follows the calendar instead.
    const exactlyTwoWeeks = gaps.filter((gap) => gap === 14).length;
    const sameWeekday = dates.length >= 5 && autoWeekdayAgreement(dates).share >= 0.8;
    frequency = exactlyTwoWeeks >= gaps.length * 0.6 || sameWeekday ? "biweekly" : "semimonthly"; expected = frequency === "biweekly" ? 14 : 15;
  } else if (typicalGap >= 27 && typicalGap <= 33) { frequency = "monthly"; expected = 30; }
  if (!frequency) return null;
  const slack = frequency === "weekly" ? 1 : frequency === "biweekly" ? 2 : 4;
  // A gap of two periods is one payday missing from the data (it landed in another account), not an unsteady employer.
  const isSteadyGap = (gap) => Math.abs(gap - expected) <= slack || Math.abs(gap - expected * 2) <= slack * 2;
  const steady = gaps.filter(isSteadyGap).length / gaps.length;
  return { frequency, expected, steady };
}

// Twice a month: which two days of the month. Paydays are sorted to the nearer of two day numbers (the 30th and the 1st are
// neighbors), so "1st and 15th" and "15th and last day" both work, and a check moved earlier for a weekend still counts.
function autoSemimonthlyDays(dates) {
  const days = dates.map((date) => Math.min(Number(date.slice(8, 10)), 30));
  const circularGap = (first, second) => Math.min(Math.abs(first - second), 30 - Math.abs(first - second));
  const firstSeed = autoMostCommon(days).value;
  const farDays = days.filter((day) => circularGap(day, firstSeed) >= 8);
  const secondSeed = farDays.length ? autoMostCommon(farDays).value : (firstSeed <= 15 ? 30 : 15);
  const seeds = [firstSeed, secondSeed];
  const groups = [[], []];
  for (const day of days) groups[circularGap(day, firstSeed) <= circularGap(day, secondSeed) ? 0 : 1].push(day);
  const pickedDays = groups.map((group, index) => { const day = group.length ? autoMostCommon(group).value : seeds[index]; return day >= 28 ? 31 : day; });
  const agreeing = groups.reduce((total, group, index) => total + group.filter((day) => circularGap(day, seeds[index]) <= 3).length, 0);
  return { days: pickedDays.sort((first, second) => first - second), agreement: agreeing / days.length };
}

// The regular check (no overtime): the amount the checks cluster around. Cents of drift (within half a percent) still count as the same check; a short
// first or last check is ignored. With overtime in most checks, the lower of the repeating amounts wins a tie.
function autoRegularCheck(amounts) {
  const median = autoMedian(amounts);
  const normal = amounts.filter((amount) => amount >= median * 0.7);
  const clusters = normal.map((anchor) => normal.filter((amount) => Math.abs(amount - anchor) <= anchor * 0.005)).filter((members) => members.length >= 2);
  if (!clusters.length) return { amount: autoCents(Math.min(...normal)), isSure: false };
  clusters.sort((first, second) => second.length - first.length || autoMedian(first) - autoMedian(second));
  const winner = clusters[0];
  const noLowerRepeat = !clusters.some((members) => autoMedian(members) < autoMedian(winner) * 0.995);
  return { amount: autoCents(autoMedian(winner)), isSure: winner.length >= 3 && winner.length >= normal.length * 0.5 && noLowerRepeat };
}

// Money that left one of your accounts and landed in another within 3 days (a transfer you made, not pay).
function autoHasOwnTransferPartner(deposit, transactions, accounts) {
  return transactions.some((other) => other.account_id !== deposit.account_id && (accounts[other.account_id] || {}).type === "depository"
    && autoCents(other.amount) === autoCents(-deposit.amount) && Math.abs(autoDaysBetween(other.date, deposit.date)) <= 3
    && (autoIsTransferCategory(other) || /transfer|xfer|\bsav|savings|to share/.test(autoLineText(other))));
}

// Split direct deposit: the employer sends part of every paycheck to another of your accounts (usually savings).
// Found by timing, not by words: on most paydays, a steady deposit lands in that account the same day (give or take one),
// and it is not a transfer you made from checking.
function detectPaySplits(transactions, accounts, paydays, primaryAccountIds, today) {
  if (paydays.length < 3) return [];
  const since = autoShiftDays(today, -AUTO_HISTORY_DAYS);
  const recentPaydays = paydays.slice(-8);
  const byAccount = {};
  for (const deposit of transactions) {
    const account = accounts[deposit.account_id];
    if (!account || account.type !== "depository" || primaryAccountIds.has(deposit.account_id)) continue;
    if (!(deposit.amount < 0) || deposit.pending || deposit.date < since || deposit.date > today || -deposit.amount < 5) continue;
    if (autoTools.isPeerTransfer(deposit) || autoTools.isRefund(deposit) || autoTools.isInterest(deposit) || ONE_OFF_DEPOSIT_TEXT.test(autoLineText(deposit))) continue;
    const payday = recentPaydays.find((date) => Math.abs(autoDaysBetween(date, deposit.date)) <= 1);
    if (!payday || autoHasOwnTransferPartner(deposit, transactions, accounts)) continue;
    const perPayday = (byAccount[deposit.account_id] = byAccount[deposit.account_id] || {});
    perPayday[payday] = autoCents((perPayday[payday] || 0) - deposit.amount);
  }
  const splits = [];
  for (const [accountId, perPayday] of Object.entries(byAccount)) {
    const amounts = recentPaydays.filter((date) => perPayday[date] > 0).map((date) => perPayday[date]);
    if (amounts.length < 3 || amounts.length < recentPaydays.length * 0.6) continue;
    const usual = autoMedian(amounts);
    const steady = amounts.filter((amount) => Math.abs(amount - usual) <= Math.max(1, usual * 0.15)).length >= amounts.length * 0.75;
    if (!steady) continue;
    const repeated = autoMostCommon(amounts);
    const account = accounts[accountId];
    splits.push({ account_id: accountId, account_mask: account.mask, account_name: account.name || account.subtype || "savings", amount: autoCents(repeated.count >= 2 ? repeated.value : usual) });
  }
  return splits;
}

// checkingMask: the account the forecast follows. Pay that lands elsewhere is reported as a split, not as checking pay.
function detectPaycheck(transactions, accounts, today, checkingMask) {
  const checkingIds = new Set(Object.entries(accounts).filter(([, account]) => checkingMask && account.mask === checkingMask && account.type === "depository").map(([accountId]) => accountId));
  const groups = {};
  for (const deposit of payDepositCandidates(transactions, accounts, today)) {
    const key = autoSourceKey(deposit);
    if (key) (groups[key] = groups[key] || []).push(deposit);
  }
  let best = null;
  for (const [key, deposits] of Object.entries(groups)) {
    // Two deposits on one day from one payer (a split paycheck) count as one payday.
    const byDate = {};
    for (const deposit of deposits) byDate[deposit.date] = (byDate[deposit.date] || 0) - deposit.amount;
    const dates = Object.keys(byDate).sort();
    if (dates.length < 3) continue;
    const cadence = cadenceOf(dates);
    if (!cadence || cadence.steady < 0.6) continue;
    const lastDate = dates[dates.length - 1];
    if (autoDaysBetween(lastDate, today) > cadence.expected * 2 + 5) continue; // a job you no longer have
    const isWages = deposits.some((deposit) => /INCOME_WAGES/.test(String(deposit.category_detail || "")) || PAY_TEXT.test(autoLineText(deposit)));
    const landsInChecking = checkingIds.size > 0 && deposits.filter((deposit) => checkingIds.has(deposit.account_id)).length >= deposits.length / 2;
    const amounts = dates.map((date) => autoCents(byDate[date]));
    const score = dates.length * cadence.steady + (isWages ? 10 : 0) + (landsInChecking ? 5 : 0) + autoMedian(amounts) / 1000;
    if (!best || score > best.score) best = { key, deposits, dates, cadence, score };
  }
  if (!best) return null;
  // The account that gets most of this pay is "checking" when checking is not known yet (or gets none of it).
  if (!best.deposits.some((deposit) => checkingIds.has(deposit.account_id))) {
    checkingIds.clear();
    const totalByAccount = {};
    for (const deposit of best.deposits) totalByAccount[deposit.account_id] = (totalByAccount[deposit.account_id] || 0) - deposit.amount;
    checkingIds.add(Object.entries(totalByAccount).sort((first, second) => second[1] - first[1])[0][0]);
  }
  // Checking's share of each payday (what the forecast adds), and what goes elsewhere.
  const checkingByDate = {};
  for (const deposit of best.deposits) if (checkingIds.has(deposit.account_id)) checkingByDate[deposit.date] = (checkingByDate[deposit.date] || 0) - deposit.amount;
  const checkingDates = Object.keys(checkingByDate).sort();
  if (checkingDates.length < 3) return null;
  const recentDates = best.dates.slice(-10);
  const recentAmounts = checkingDates.slice(-8).map((date) => autoCents(checkingByDate[date]));
  const usual = autoCents(autoMedian(recentAmounts.slice(-6)));
  const regular = autoRegularCheck(recentAmounts);
  const newest = best.deposits.slice().sort((first, second) => second.date.localeCompare(first.date))[0];
  const paycheck = { frequency: best.cadence.frequency, usual_take_home_amount: usual, regular_take_home_amount: regular.amount, deposit_text_contains: autoTellingWords(newest) };
  if (!paycheck.deposit_text_contains.length) delete paycheck.deposit_text_contains;
  const splits = detectPaySplits(transactions, accounts, best.dates, checkingIds, today);
  if (splits.length) paycheck.split_deposits = splits.map(({ account_mask, account_name, amount }) => ({ account_mask, account_name, amount }));
  // How many paydays agree with the schedule picked (the same weekday, or the same day of the month).
  let scheduleAgreement;
  if (paycheck.frequency === "weekly" || paycheck.frequency === "biweekly") {
    const weekdays = autoWeekdayAgreement(recentDates);
    paycheck.pay_weekday = AUTO_WEEKDAYS[weekdays.weekday];
    scheduleAgreement = weekdays.share;
    if (paycheck.frequency === "biweekly") paycheck.biweekly_start_date = [...recentDates].reverse().find((date) => new Date(date + "T00:00:00Z").getUTCDay() === weekdays.weekday);
  } else if (paycheck.frequency === "semimonthly") {
    const twice = autoSemimonthlyDays(recentDates);
    paycheck.semimonthly_days = twice.days;
    scheduleAgreement = twice.agreement;
  } else {
    const day = autoMostCommon(recentDates.map((date) => Math.min(Number(date.slice(8, 10)), 30))).value;
    paycheck.month_day = day >= 28 ? 31 : day;
    const circularGap = (first, second) => Math.min(Math.abs(first - second), 30 - Math.abs(first - second));
    scheduleAgreement = recentDates.filter((date) => circularGap(Math.min(Number(date.slice(8, 10)), 30), day) <= 3).length / recentDates.length;
  }
  // "high" when enough paydays were seen, they came on a steady rhythm and nearly all agree on the day.
  const paydaysNeeded = { weekly: 8, biweekly: 5, semimonthly: 6, monthly: 4 }[paycheck.frequency];
  const scheduleIsSure = best.dates.length >= paydaysNeeded && best.cadence.steady >= 0.8 && scheduleAgreement >= 0.75;
  const confidence = { schedule: scheduleIsSure ? "high" : "medium", regularCheck: regular.isSure ? "high" : "medium", paydaysSeen: best.dates.length };
  return { paycheck, payerName: autoNiceName(newest), checksSeen: best.dates.length, confidence };
}

// ---- Bills, subscriptions and expenses. A bill is one charge a month from the same payee on the same account, about
// the same day. Each payee is searched for chains: start at the newest charge, step back about a month (24 to 37 days)
// to a charge with a matching amount, and so on. Twice a month (rent in two halves) gives two chains.
function autoAmountsMatch(kind, first, second) {
  if (kind === "visit" || kind === "shop") return Math.abs(first - second) < 0.005; // shops: exact to the cent only
  if (kind === "essential") return second >= first * 0.4 && second <= first * 2.5; // power and water swing with the seasons
  if (kind === "billish") return second >= first * 0.5 && second <= first * 1.8; // an unnamed bill paid by autopay, amounts moving
  if (kind === "subscription") return Math.abs(second - first) <= Math.max(1, first * 0.25); // price changes
  return Math.abs(second - first) <= Math.max(1, first * 0.1);
}

function monthlyChains(charges, kind) {
  const sorted = [...charges].sort((first, second) => second.date.localeCompare(first.date));
  const used = new Set();
  const chains = [];
  for (const seed of sorted) {
    if (used.has(seed.transaction_id)) continue;
    const chain = [seed];
    let current = seed;
    for (;;) {
      let next = null, nextScore = Infinity;
      for (const candidate of sorted) {
        if (used.has(candidate.transaction_id) || chain.includes(candidate)) continue;
        const gap = autoDaysBetween(candidate.date, current.date);
        if (gap < 24 || gap > 37 || !autoAmountsMatch(kind, seed.amount, candidate.amount)) continue;
        const score = Math.abs(gap - 30.4) + Math.abs(candidate.amount - current.amount) / Math.max(1, current.amount) * 10;
        if (score < nextScore) { next = candidate; nextScore = score; }
      }
      if (!next) break;
      chain.push(next);
      current = next;
    }
    if (chain.length >= 2) for (const charge of chain) used.add(charge.transaction_id);
    else used.add(seed.transaction_id);
    chains.push(chain);
  }
  return chains;
}

// Toll tags and transit cards refill the same amount whenever they run low: several times a month, no fixed day.
function autoRefillItem(charges, kind, today) {
  if (kind !== "essential" || !/toll|pass|txtag|transit/.test(autoLineText(charges[0]) + " " + autoCategoryText(charges[0]).toLowerCase())) return null;
  const amount = autoMostCommon(charges.map((charge) => autoCents(charge.amount)));
  const sameAmount = charges.filter((charge) => autoCents(charge.amount) === amount.value);
  if (sameAmount.length < 4) return null;
  const months = new Set(sameAmount.map((charge) => charge.date.slice(0, 7)));
  const firstDate = sameAmount.map((charge) => charge.date).sort()[0];
  const monthsCovered = Math.max(1, autoDaysBetween(firstDate, today) / 30.4);
  const perMonth = Math.round(sameAmount.length / monthsCovered);
  if (months.size < 2 || perMonth < 2) return null;
  const days = Array.from({ length: Math.min(perMonth, 6) }, (_, position) => Math.round(((position + 0.5) * 28) / Math.min(perMonth, 6)));
  return { amount: amount.value, days };
}

// Does the amount move every month, or did it just change once? Amounts come newest first.
// "fixed": the same all along (within 5% or a dollar). "stepped": one older price, then a newer one that held (a price rise or
// a new plan), so the newest amount is the bill. "varies": it moves month to month (power, water, a phone with usage).
function autoAmountPattern(amounts) {
  const sameAs = (first, second) => Math.abs(first - second) <= Math.max(1, Math.max(first, second) * 0.05);
  if (amounts.every((amount) => sameAs(amount, amounts[0]))) return "fixed";
  let newestRun = 1;
  while (newestRun < amounts.length && sameAs(amounts[newestRun], amounts[0])) newestRun++;
  const older = amounts.slice(newestRun);
  const oneOlderPrice = older.length >= 2 && older.every((amount) => sameAs(amount, older[0]));
  return oneOlderPrice && newestRun >= 2 ? "stepped" : "varies";
}

// A payee with no category or telling words is sorted by how it behaves: money leaving checking in changing or big amounts is
// an Expense (a bill); a small fixed charge, or anything on a card, is a Subscription. Known payees are never decided here.
function behavesLikeExpense(account, amounts, pattern) {
  const typical = autoMedian(amounts);
  let score = account.type === "depository" ? 2 : -2;
  if (pattern === "varies") score += 1;
  if (typical >= 100) score += 1;
  if (typical < 30) score -= 1;
  return score >= 3;
}

function detectRecurringCharges(transactions, accounts, today, alreadyBilledIds = new Set()) {
  const since = autoShiftDays(today, -AUTO_HISTORY_DAYS);
  const groups = {};
  for (const charge of transactions) {
    if (!(charge.amount > 0) || charge.pending || charge.date < since || charge.date > today || alreadyBilledIds.has(charge.transaction_id)) continue;
    const account = accounts[charge.account_id];
    if (!account || (account.type !== "depository" && account.type !== "credit")) continue;
    if (autoTools.isCardPayment(charge) || autoTools.isRefund(charge) || /CREDIT_CARD_PAYMENT/.test(autoCategoryText(charge))) continue;
    const isPeer = autoTools.isPeerTransfer(charge);
    if (!isPeer && (autoIsTransferCategory(charge) || OWN_MONEY_TEXT.test(autoLineText(charge)))) continue; // moving your own money
    const key = autoSourceKey(charge);
    if (!key) continue;
    const groupKey = charge.account_id + "|" + key;
    (groups[groupKey] = groups[groupKey] || []).push(charge);
  }
  const found = [];
  for (const charges of Object.values(groups)) {
    const newestCharge = charges.reduce((newest, charge) => (charge.date > newest.date ? charge : newest));
    const account = accounts[newestCharge.account_id];
    const baseKind = recurringKindOf(newestCharge);
    const kind = baseKind === "other" && account.type === "depository" && BILL_PAY_TEXT.test(autoLineText(newestCharge)) ? "billish" : baseKind;
    const isPeer = kind === "peer";
    // Expenses: rent, utilities, phone, insurance, loans, tolls, child care, a payment to a person, a medical payment plan.
    const isExpense = kind === "essential" || kind === "billish" || isPeer || (/^MEDICAL/.test(autoCategoryText(newestCharge)) && !/PHARMAC/.test(autoCategoryText(newestCharge)));
    // A place you visit (a burger chain, a coffee shop, a gas station) is never a bill, however regular.
    if (kind === "visit") continue;
    const refill = account.type === "credit" ? autoRefillItem(charges, kind, today) : null;
    if (refill) {
      found.push({ name: autoNiceName(newestCharge), amount: refill.amount, day: refill.days[0], refillDays: refill.days, varies: false, isExpense: true, kind,
        words: autoTellingWords(newestCharge), accountType: account.type, accountMask: account.mask, monthsSeen: new Set(charges.map((charge) => charge.date.slice(0, 7))).size });
      continue;
    }
    const kept = [];
    for (const chain of monthlyChains(charges, kind)) {
      if (autoDaysBetween(chain[0].date, today) > 45) continue; // stopped: nothing in the last month and a half
      const amounts = chain.map((charge) => charge.amount);
      const pattern = autoAmountPattern(amounts);
      const isFixed = pattern !== "varies"; // a price that changed once is still one fixed amount: the newest
      const isExact = Math.max(...amounts) - Math.min(...amounts) < 0.005;
      // How many months it takes to be sure. Known bills and subscriptions: two. Unknown payees, friend transfers,
      // shops and bills whose amount moves: three.
      const needed = (kind === "subscription" || kind === "essential") ? (isFixed ? 2 : 3) : (kind === "other" || kind === "billish") && isExact ? 2 : 3;
      if (chain.length < needed) continue;
      // A shop you visit often only counts when one exact amount repeats monthly AND the other visits are few.
      if (kind === "shop") {
        const months = new Set(charges.map((charge) => charge.date.slice(0, 7))).size;
        if (!isExact || charges.length - chain.length > months * 2) continue;
      }
      if (isPeer && !isFixed) continue;
      let days = chain.slice(0, 6).map((charge) => Number(charge.date.slice(8, 10)));
      if (Math.max(...days) - Math.min(...days) > 15) days = days.map((day) => (day < 10 ? day + 30 : day)); // the 30th and the 1st are neighbors
      const typicalDay = Math.round(autoMedian(days));
      const newest = chain[0];
      kept.push({
        name: isPeer ? autoPeerName(newest) : autoNiceName(newest),
        amount: isFixed ? autoCents(newest.amount) : autoCents(amounts.slice(0, 3).reduce((sum, amount) => sum + amount, 0) / Math.min(3, amounts.length)),
        day: typicalDay > 30 ? typicalDay - 30 : typicalDay,
        varies: !isFixed,
        isExpense: isExpense || (kind === "other" && behavesLikeExpense(account, amounts, pattern)),
        kind,
        words: autoTellingWords(newest),
        accountType: account.type,
        accountMask: account.mask,
        monthsSeen: chain.length,
        pattern,
        // "high" for a payee the bank's own category or its words name (a streaming service, rent, power) seen long enough;
        // "medium" for an unnamed payee, a friend transfer or a shop: the person is asked to confirm it.
        confidence: (kind === "subscription" || kind === "essential") && (pattern !== "varies" || chain.length >= 4) ? "high" : "medium",
      });
    }
    // One payee twice a month (rent in two halves): name them by the day they come.
    if (kept.length === 2) {
      kept.sort((first, second) => first.day - second.day);
      kept[0].name += " (first half)";
      kept[1].name += " (second half)";
    }
    found.push(...kept.slice(0, 2));
  }
  return found.sort((first, second) => second.amount - first.amount);
}

// ---- Savings transfers: money leaving one of your accounts and landing in another of yours, same amount, within 3 days.
// The words on the leaving side (seen at least twice) become transfers_ignore_text, so those moves are never "spent".
// A word that also shows up on purchases (a bank name that is also a store, say) is never used.
function detectSavingsWords(transactions, accounts, today) {
  const since = autoShiftDays(today, -AUTO_HISTORY_DAYS);
  const own = transactions.filter((transaction) => !transaction.pending && transaction.date >= since && (accounts[transaction.account_id] || {}).type === "depository");
  const ins = own.filter((transaction) => transaction.amount < 0);
  const purchaseText = transactions.filter((transaction) => transaction.amount > 0 && (accounts[transaction.account_id] || {}).type === "credit" && !autoTools.isCardPayment(transaction)).map(autoLineText).join(" | ");
  const wordCounts = {};
  for (const out of own.filter((transaction) => transaction.amount > 0)) {
    const landed = ins.find((incoming) => incoming.account_id !== out.account_id && autoCents(-incoming.amount) === autoCents(out.amount) && Math.abs(autoDaysBetween(out.date, incoming.date)) <= 3);
    if (!landed) continue;
    for (const word of new Set([...autoTellingWords(out), ...autoTellingWords(landed)])) wordCounts[word] = (wordCounts[word] || 0) + 1;
  }
  return Object.entries(wordCounts).filter(([word, count]) => count >= 2 && word.length >= 4 && !new RegExp("\\b" + word + "\\b").test(purchaseText))
    .sort((first, second) => second[1] - first[1]).slice(0, 2).map(([word]) => word);
}

// ---- Credit cards from the bank's own account list: name, limit, close day (from the last statement) and due day.
function autoCardKey(name, cards) {
  const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "card";
  let cardKey = base;
  for (let number = 2; cards[cardKey]; number++) cardKey = `${base}_${number}`;
  return cardKey;
}

function addCardsFromBank(settings, bankAccounts, inferCycle = null, nowMs = 0) {
  settings.credit_cards = settings.credit_cards || {};
  settings.card_masks = settings.card_masks || {};
  const knownMasks = new Set(Object.values(settings.card_masks));
  const added = [];
  for (const account of bankAccounts.filter((entry) => entry.type === "credit")) {
    if (knownMasks.has(account.mask)) continue;
    const issueDate = account.statement_issue_date, dueDate = account.next_due_date;
    // The bank sends no statement dates: learn the cycle from the card's own payments (see inferCardCycle).
    const cycle = !issueDate && !dueDate && inferCycle ? inferCycle(account) : null;
    if (!issueDate && !dueDate && !cycle) continue; // nothing to place it on the calendar
    const name = account.official_name || account.name || "Card";
    const cardKey = autoCardKey(account.name || name, settings.credit_cards);
    let days;
    if (cycle) {
      days = { close: cycle.closeDay, due: cycle.dueDay, following: cycle.dueInFollowingMonth, basis: cycle.basis };
    } else {
      const closeDate = issueDate || autoShiftDays(dueDate, -25);
      // A due date before the close date is last cycle's: the next one is a month later.
      const due = dueDate && dueDate > closeDate ? dueDate : autoShiftDays(closeDate, 25);
      days = { close: Number(closeDate.slice(8, 10)), due: Number(due.slice(8, 10)), following: due.slice(0, 7) > closeDate.slice(0, 7), basis: "bank" };
    }
    settings.credit_cards[cardKey] = {
      display_name: name.replace(/\s+/g, " ").trim(),
      credit_limit: account.limit || 0,
      statement_close_day: days.close,
      payment_due_day: days.due,
      payment_due_in_following_month: days.following,
      // What was read, so a later read can keep it current unless the person changed the days.
      dates_read: { close_day: days.close, due_day: days.due, following: days.following, basis: days.basis, ms: nowMs || Date.now(), ...(cycle && cycle.confidence !== "high" ? { review: true } : {}) },
    };
    settings.card_masks[cardKey] = account.mask;
    knownMasks.add(account.mask);
    added.push(settings.credit_cards[cardKey].display_name);
  }
  return added;
}

// ---- Annual card fees: an "annual fee" line on a card in the last 13 months becomes that card's yearly fee.
function detectAnnualFees(transactions, accounts, settings, today) {
  const since = autoShiftDays(today, -400);
  const cardKeyByMask = Object.fromEntries(Object.entries(settings.card_masks || {}).map(([cardKey, mask]) => [mask, cardKey]));
  const fees = {};
  for (const charge of transactions) {
    const account = accounts[charge.account_id];
    if (!account || account.type !== "credit" || !(charge.amount > 0) || charge.pending || charge.date < since) continue;
    if (!/annual (membership )?fee|membership fee/.test(autoLineText(charge)) || /waive|refund|credit/.test(autoLineText(charge))) continue;
    const cardKey = cardKeyByMask[account.mask];
    if (cardKey && (!fees[cardKey] || charge.date > fees[cardKey].date)) fees[cardKey] = charge;
  }
  return Object.entries(fees).map(([card, charge]) => ({ card, amount: autoCents(charge.amount), month: Number(charge.date.slice(5, 7)), day: Number(charge.date.slice(8, 10)) }));
}

// Fills settings from the bank history. Only empty parts are filled; bills already in the app (by charge or by name) are skipped.
// Returns what it found, for the summary sheet.
// What the bank wrote into the pay settings, so a later read can tell "still what the bank wrote" from "the person changed it".
const AUTO_PAY_FIELDS = ["frequency", "usual_take_home_amount", "regular_take_home_amount", "pay_weekday", "biweekly_start_date", "semimonthly_days", "month_day"];
function autoPayBankRead(pay, nowMs) {
  const snapshot = {};
  for (const field of AUTO_PAY_FIELDS) if (pay.paycheck[field] !== undefined) snapshot[field] = pay.paycheck[field];
  const review = [];
  if (pay.confidence.schedule !== "high") review.push("schedule");
  if (pay.confidence.regularCheck !== "high") review.push("regular");
  return { ...snapshot, ms: nowMs || Date.now(), ...(review.length ? { review } : {}) };
}

// Adds detected bills, subscriptions and expenses that are not in the app yet. Each added item remembers what the bank wrote
// (bank_read) so later reads can keep it current without touching anything the person typed or changed, and its key goes into
// bank_seen_keys so an item the person deleted is never added back by an automatic read (skipSeen).
function autoSeenKey(item) {
  return (item.accountMask || "") + ":" + (item.words.length ? item.words.join(" ") : String(item.name).toLowerCase());
}

function autoAddRecurringItems(settings, items, found, options = {}) {
  const existingWords = [...settings.monthly_bills_paid_from_checking, ...settings.subscriptions_charged_to_cards]
    .flatMap((item) => [...(item.charge_text_contains || []), ...autoWordsOf(item.name)]).map((word) => word.toLowerCase()).filter((word) => word.length >= 3);
  const payWords = (settings.paycheck.deposit_text_contains || []).map((word) => word.toLowerCase());
  const cardKeyByMask = Object.fromEntries(Object.entries(settings.card_masks || {}).map(([cardKey, mask]) => [mask, cardKey]));
  const seenKeys = new Set(settings.bank_seen_keys || []);
  const addedNames = new Set();
  const added = [];
  for (const item of items) {
    // Already in Bills under its own name (two halves of one payee are both new, so they are told apart by name).
    if (item.words.some((word) => existingWords.includes(word)) && !addedNames.has(item.name.replace(/ \((first|second) half\)$/, ""))) continue;
    if (item.words.length && item.words.every((word) => payWords.includes(word))) continue; // your employer, not a bill
    // Something you already track with the same amount, around the same day, on the same kind of account: it is that item.
    const sameKindList = item.accountType === "depository" ? settings.monthly_bills_paid_from_checking : settings.subscriptions_charged_to_cards;
    if (!item.refillDays && sameKindList.some((existing) => existing.amount > 0 && Math.abs(existing.amount - item.amount) / existing.amount <= 0.02
      && Math.abs(Math.min(existing.day_of_month || 0, 30) - Math.min(item.day || 0, 30)) <= 3)) continue;
    // A loan you already track (same payment, around the same day, or its payment words) is that payment, not a new bill.
    const trackedLoans = Array.isArray(settings.loans) ? settings.loans : (settings.car_loan ? [settings.car_loan] : []);
    if (item.accountType === "depository" && trackedLoans.some((loan) => {
      const loanDay = Number(String(loan.first_payment_date || "").slice(8, 10)) || 0;
      const sameMoney = loan.payment > 0 && Math.abs(loan.payment - item.amount) / loan.payment <= 0.02 && Math.abs(Math.min(loanDay, 30) - Math.min(item.day || 0, 30)) <= 3;
      const loanWords = (loan.payment_text_contains || []).map((word) => String(word).toLowerCase());
      return sameMoney || loanWords.some((word) => word.length >= 3 && item.words.includes(word) && !["zelle", "venmo", "payment", "transfer"].includes(word));
    })) continue;
    const seenKey = autoSeenKey(item);
    if (options.skipSeen && seenKeys.has(seenKey)) continue;
    const bankRead = { amount: item.amount, ...(item.refillDays ? {} : { day_of_month: item.day }), varies: Boolean(item.varies), ms: options.nowMs || Date.now(), ...(item.confidence === "medium" || options.isNew ? { review: true } : {}), ...(options.isNew ? { is_new: true } : {}) };
    const base = { name: item.name, amount: item.amount, day_of_month: item.day, ...(item.words.length ? { charge_text_contains: item.words } : {}), ...(item.isExpense ? { is_expense: true } : {}), found_by_bank: true, bank_read: bankRead };
    const varying = item.varies ? { is_estimate: true, amount_changes_every_month: true } : {};
    if (item.accountType === "depository") {
      settings.monthly_bills_paid_from_checking.push({ ...base, ...varying });
    } else {
      const cardKey = cardKeyByMask[item.accountMask];
      if (!cardKey) continue;
      const refill = item.refillDays ? { refills_when_needed: true, assumed_days_of_month: item.refillDays } : {};
      if (item.refillDays) delete base.day_of_month;
      settings.subscriptions_charged_to_cards.push({ ...base, ...varying, ...refill, card: cardKey });
    }
    existingWords.push(...item.words);
    addedNames.add(item.name.replace(/ \((first|second) half\)$/, ""));
    seenKeys.add(seenKey);
    const paidFrom = item.accountType === "credit" ? ((settings.credit_cards || {})[cardKeyByMask[item.accountMask]] || {}).display_name || "card" : "checking";
    const entry = { name: item.name, amount: item.refillDays ? autoCents(item.amount * item.refillDays.length) : item.amount, day: item.day, varies: item.varies, onCard: item.accountType === "credit", paidFrom, refills: Boolean(item.refillDays) };
    if (item.isExpense) found.expenses.push(entry);
    else found.subscriptions.push(entry);
    added.push(entry);
  }
  settings.bank_seen_keys = [...seenKeys].slice(-300);
  return added;
}

function autoSetupFromBank(settings, store, today, alreadyBilledIds = new Set(), options = {}) {
  const transactions = Object.values(store.transactions || {});
  const accounts = store.accounts || {};
  const found = { paycheck: null, payerName: "", bills: [], subscriptions: [], expenses: [], savingsWords: [], annualFees: [] };
  settings.paycheck = settings.paycheck || {};
  settings.monthly_bills_paid_from_checking = settings.monthly_bills_paid_from_checking || [];
  settings.subscriptions_charged_to_cards = settings.subscriptions_charged_to_cards || [];

  const pay = detectPaycheck(transactions, accounts, today, (settings.account_masks || {}).checking);
  if (pay) {
    const paycheck = settings.paycheck;
    if (!(paycheck.usual_take_home_amount > 0)) {
      Object.assign(paycheck, pay.paycheck);
      paycheck.bank_read = autoPayBankRead(pay, options.nowMs);
      found.paycheck = pay.paycheck;
      found.payerName = pay.payerName;
      found.payConfidence = pay.confidence;
    } else {
      // Pay was typed: keep the schedule, only add the payroll words, regular check and savings split if they are missing.
      const addMissing = (field, condition) => { if (condition) { paycheck[field] = pay.paycheck[field]; found.paycheck = { ...paycheck }; found.payerName = pay.payerName; } };
      addMissing("deposit_text_contains", !(paycheck.deposit_text_contains || []).length && pay.paycheck.deposit_text_contains);
      const fillsRegular = !(paycheck.regular_take_home_amount > 0) && pay.paycheck.frequency === paycheck.frequency;
      addMissing("regular_take_home_amount", fillsRegular);
      if (fillsRegular) paycheck.bank_read = { regular_take_home_amount: paycheck.regular_take_home_amount, ms: options.nowMs || Date.now(), ...(pay.confidence.regularCheck === "high" ? {} : { review: ["regular"] }) };
      addMissing("split_deposits", !(paycheck.split_deposits || []).length && pay.paycheck.split_deposits);
    }
  }

  autoAddRecurringItems(settings, detectRecurringCharges(transactions, accounts, today, alreadyBilledIds), found, { nowMs: options.nowMs });

  settings.annual_card_fees = settings.annual_card_fees || [];
  for (const fee of detectAnnualFees(transactions, accounts, settings, today)) {
    if (settings.annual_card_fees.some((existing) => existing.card === fee.card)) continue;
    settings.annual_card_fees.push(fee);
    found.annualFees.push({ ...fee, cardName: ((settings.credit_cards || {})[fee.card] || {}).display_name || fee.card });
  }

  if (!(settings.transfers_ignore_text || []).length) {
    const words = detectSavingsWords(transactions, accounts, today);
    if (words.length) { settings.transfers_ignore_text = words; found.savingsWords = words; }
  }
  return found;
}

if (typeof module !== "undefined") module.exports = { detectPaycheck, detectPaySplits, detectRecurringCharges, detectSavingsWords, detectAnnualFees, addCardsFromBank, autoSetupFromBank, autoAddRecurringItems, autoSeenKey, autoPayBankRead, payDepositCandidates, autoSourceKey, autoTellingWords, recurringKindOf, autoShiftDays, autoDaysBetween, autoMedian, autoMostCommon, autoCents, autoLineText, autoWordsOf };
