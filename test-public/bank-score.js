// Runs a made-up household through the app's own first set-up and compares every answer with the right one.
// Run by hand for a readable list of misses: node test-public/bank-score.js   (add "unseen" for the held-back households)
const fs = require("fs");
const path = require("path");
const spending = require("../src/spending.js");
const autoSetup = require("../src/auto-setup.js");
const autoReview = require("../src/auto-review.js");
const { applyRefresh } = require("../src/plaid-sync.js");

// The relay trims each Plaid charge before it reaches the phone, so the charges go through the relay's own code here too.
const relaySource = fs.readFileSync(path.join(__dirname, "../relay/worker.mjs"), "utf8") + "\nexport { slimTransaction };";
const relayReady = import("data:text/javascript;base64," + Buffer.from(relaySource).toString("base64"));

const blankSettings = (reading) => ({ ...(reading === 2 ? { bank_reading: 2 } : {}), starting_balances: { as_of_date: "2026-01-01", checking_balance: 0, savings_balance: 0 }, minimum_checking_floor: 500, paycheck: { usual_take_home_amount: 0, pay_weekday: "Friday", one_time_amount_overrides: {} },
  credit_cards: {}, monthly_bills_paid_from_checking: [], subscriptions_charged_to_cards: [], optional_monthly_variable_spending_allowance: null });

// The same steps as the app's first refresh (refreshFromBankOnce in app.js).
async function setUpFromBank(home, reading) {
  const { slimTransaction } = await relayReady;
  const store = { cursors: {}, accounts: Object.fromEntries(home.accounts.map(({ account_id, mask, name, type, subtype }) => [account_id, { account_id, mask, name, type, subtype }])),
    transactions: Object.fromEntries(home.transactions.map((transaction) => [transaction.transaction_id, slimTransaction(transaction)])) };
  const settings = blankSettings(reading);
  if (spending.setBankReading) spending.setBankReading(reading);
  autoSetup.addCardsFromBank(settings, home.accounts, null, 1);
  if (reading === 2) autoSetup.pickAccountsFromBank(settings, home.accounts, store, home.today);
  const refreshed = applyRefresh(settings, { accounts: home.accounts }, home.today).settings;
  const found = autoSetup.autoSetupFromBank(refreshed, store, home.today, new Set(), { nowMs: 1, bankAccounts: home.accounts });
  spending.setSavingsAccountWords(refreshed.transfers_ignore_text);
  if (spending.setOwnTransferPairs) spending.setOwnTransferPairs(store);
  return { settings: refreshed, store, found };
}

const near = (first, second, share = 0.03) => Math.abs(first - second) <= Math.max(0.02, Math.abs(second) * share);
const dayGap = (first, second) => { const gap = Math.abs(Math.min(first, 30) - Math.min(second, 30)); return Math.min(gap, 30 - gap); };

function payMatches(paycheck, right) {
  if (paycheck.frequency !== right.frequency || (right.amount !== null && !near(paycheck.usual_take_home_amount, right.amount, 0.05))) return false;
  if (right.weekday && paycheck.pay_weekday !== right.weekday) return false;
  if (right.monthDay && dayGap(paycheck.month_day, right.monthDay) > 2) return false;
  return !right.days || right.days.every((day, position) => dayGap((paycheck.semimonthly_days || [])[position], day) <= 1);
}

async function scoreHousehold(home, reading) {
  const { settings, store } = await setUpFromBank(home, reading);
  const misses = [];
  const score = { charges: 0, chargesRight: 0, facts: 0, factsRight: 0, asked: 0, misses };
  const fact = (isRight, text) => { score.facts += 1; if (isRight) score.factsRight += 1; else misses.push(text); };

  // 1) Every charge: its spending category, or money that is not spending.
  const spent = Object.fromEntries(spending.spendingCharges(store).map((charge) => [charge.transaction_id, spending.categoryOf(charge)]));
  const months = [...new Set(home.transactions.map((transaction) => transaction.date.slice(0, 7)))];
  const earned = new Set(months.flatMap((month) => spending.earnedInMonth(store, month, settings).deposits.map((deposit) => deposit.transaction_id)));
  const wrongKinds = {};
  for (const transaction of home.transactions) {
    const right = home.answers[transaction.transaction_id];
    const isMoneyMove = ["transfer", "cardpayment", "loan"].includes(right);
    const read = earned.has(transaction.transaction_id) ? "income" : spent[transaction.transaction_id] || "not spending";
    score.charges += 1;
    if (isMoneyMove ? read === "not spending" : read === right) score.chargesRight += 1;
    else { const kind = `${transaction.name}: read as ${read}, should be ${right}`; wrongKinds[kind] = (wrongKinds[kind] || 0) + 1; }
  }
  for (const [kind, count] of Object.entries(wrongKinds)) misses.push(`${kind} (${count}x)`);

  // 2) Pay.
  const reviewIds = autoReview.reviewItemsOf(settings).map((item) => item.id);
  score.asked = reviewIds.length;
  const paycheck = settings.paycheck;
  if (home.pay) {
    fact(payMatches(paycheck, home.pay), `pay: read ${JSON.stringify([paycheck.frequency, paycheck.usual_take_home_amount, paycheck.pay_weekday, paycheck.semimonthly_days, paycheck.month_day])}, should be ${JSON.stringify(home.pay)}`);
    if (home.pay.regular) fact(near(paycheck.regular_take_home_amount || 0, home.pay.regular, 0.01), `regular check: read ${paycheck.regular_take_home_amount}, should be ${home.pay.regular}`);
    if (home.pay.split) fact(near(((paycheck.split_deposits || [])[0] || {}).amount || 0, home.pay.split), "the part of the check sent to savings was missed");
  } else fact(!(paycheck.usual_take_home_amount > 0), `pay: read ${paycheck.usual_take_home_amount} ${paycheck.frequency}, but there is no steady paycheck`);
  for (const right of home.otherPay) fact((settings.other_paychecks || []).some((other) => payMatches(other, right)), `second pay missed: ${JSON.stringify(right)}`);
  for (const other of settings.other_paychecks || []) if (!home.otherPay.some((right) => payMatches(other, right))) fact(false, `second pay that is not one: ${other.name}`);

  // 3) Everything that repeats, and nothing else.
  const items = [...settings.monthly_bills_paid_from_checking.map((item) => ({ item, id: "bill|" + item.name })), ...settings.subscriptions_charged_to_cards.map((item) => ({ item, id: "sub|" + item.name }))];
  const unclaimed = new Set(items);
  for (const right of home.items) {
    const match = [...unclaimed].find(({ item }) => right.looksLike.test(item.name + " " + (item.charge_text_contains || []).join(" ")) && (right.day == null || dayGap(item.day_of_month, right.day) <= 3)
      && (right.amount == null || near(item.amount, right.amount)) && JSON.stringify(item.only_months || null) === JSON.stringify(right.months || null) && (item.every_days || null) === (right.every || null));
    if (!match) { fact(false, `missed ${right.kind} ${right.looksLike} ${right.amount} day ${right.day}${right.months ? " in months " + right.months : ""}${right.every ? " every " + right.every + " days" : ""}`); continue; }
    unclaimed.delete(match);
    const isAsked = reviewIds.includes(match.id);
    fact(Boolean(match.item.is_expense) === (right.kind === "expense"), `${match.item.name}: should be a ${right.kind}`);
    if (isAsked && !right.mayAsk) misses.push(`(asks) ${match.item.name}`);
  }
  for (const entry of [...unclaimed]) if (home.maybe.some((looksLike) => looksLike.test(entry.item.name)) && reviewIds.includes(entry.id)) unclaimed.delete(entry); // could be either, and the app asks
  for (const { item } of unclaimed) fact(false, `not a bill: ${item.name} ${item.amount} day ${item.day_of_month}${item.only_months ? " in months " + item.only_months : ""}`);

  // 4) Loans.
  // The bank shares a loan's balance and rate only when the loan's own login is linked. Without it the app can only see the payment
  // and ask for the rest, which counts as right here (rate: null).
  const toFinish = autoSetup.loansToFinish ? autoSetup.loansToFinish(settings) : [];
  for (const right of home.loans) fact(right.rate === null ? toFinish.some((loan) => loan.kind === right.kind && near(loan.payment, right.payment))
    : (settings.loans || []).some((loan) => loan.kind === right.kind && near(loan.payment, right.payment) && loan.annual_rate_percent === right.rate), `missed loan ${JSON.stringify(right)}`);
  for (const loan of settings.loans || []) if (!home.loans.some((right) => right.kind === loan.kind && near(loan.payment, right.payment))) fact(false, `loan that is not one: ${loan.name}`);
  return score;
}

async function scoreAll(homes, reading) {
  const total = { charges: 0, chargesRight: 0, facts: 0, factsRight: 0, asked: 0, byHome: {} };
  for (const home of homes) {
    const score = await scoreHousehold(home, reading);
    for (const key of ["charges", "chargesRight", "facts", "factsRight", "asked"]) total[key] += score[key];
    total.byHome[home.name] = score.misses;
  }
  return total;
}

module.exports = { setUpFromBank, scoreHousehold, scoreAll };

if (require.main === module) (async () => {
  const corpus = require("./bank-corpus.js");
  const group = process.argv.includes("unseen") ? "unseen" : "practice";
  const reading = process.argv.includes("old") ? 1 : 2;
  const total = await scoreAll(corpus[group], reading);
  if (!process.argv.includes("totals")) for (const [name, misses] of Object.entries(total.byHome)) if (misses.length) console.log(`\n${name}\n  ${misses.join("\n  ")}`);
  console.log(`\n${group}, reading ${reading}: charges ${total.chargesRight} of ${total.charges}, facts ${total.factsRight} of ${total.facts}, questions asked ${total.asked}`);
})();
