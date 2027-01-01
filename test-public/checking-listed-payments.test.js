// A card payment the bank's checking number already contains must never come off it again. Made-up data only.
// Run: node --test test-public/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const timing = require("../src/bank-timing.js");
const { buildForecast, setCardPaymentsAlreadyInBalance, setUnpaidBillsDueToday } = require("../src/forecast.js");
const { applyRefresh } = require("../src/plaid-sync.js");
const { isCardPayment } = require("../src/spending.js");

const TODAY = "2027-01-01";
const PAID_DAY = "2026-12-31";
const accounts = {
  bank: { type: "depository", subtype: "checking", mask: "1111", name: "Sample Checking", login: "Sample Bank" },
  travel: { type: "credit", mask: "4821", name: "Example Travel Card", login: "Chase" },
  store: { type: "credit", mask: "5932", name: "Example Store Card", login: "Citi" },
};
const storeOf = (lines) => ({ accounts, transactions: Object.fromEntries(lines.map(([transaction_id, account_id, date, amount, name = "Payment Thank You", more]) => [transaction_id, { transaction_id, account_id, date, amount, name, ...more }])) });

// Checking: $6,000.00 on the 30th. On the 31st a $640.50 card payment and a $2,000 investment move post; on the 1st two lines are pending.
const BANK_NOW = 3000;
const olderPayment = (checkingDate) => [["old-card", "travel", "2026-11-30", -512.25], ["old-bank", "bank", checkingDate, 512.25, "PAYMENT TO CHASE CARD ENDING IN 4821 11/30"]];
const cardSide = ["card-paid", "travel", PAID_DAY, -640.5];
const checkingSide = ["bank-paid", "bank", PAID_DAY, 640.5, "PAYMENT TO CHASE CARD ENDING IN 4821 12/31", { category: "TRANSFER_OUT" }];
const investmentMove = ["invest", "bank", PAID_DAY, 2000, "SAMPLE BROKER EDI PYMNTS WEB ID: 5550001", { category: "TRANSFER_OUT" }];
const pendingLines = [
  ["gym", "bank", TODAY, 19.5, "ORIG CO NAME:SAMPLE GYM CLUB FEES", { pending: true }],
  ["friend", "bank", TODAY, 340, "ZELLE PAYMENT TO SAMPLE FRIEND", { category: "TRANSFER_OUT", pending: true }],
];
const BANK_DAYS = { "2026-12-29": 6000, "2026-12-30": 6000, [PAID_DAY]: 3359.5 };
const heldOn = (store, more) => timing.heldCardPayments({ store, checkingMask: "1111", today: TODAY, rawNow: BANK_NOW, rawBalancesByDay: BANK_DAYS, leftBefore: {}, ...more });

test("a posted payment line on checking means nothing is held back, and the forecast starts from the bank's number", () => {
  for (const older of ["2026-11-30", "2026-12-01"]) for (const rawBalancesByDay of [BANK_DAYS, {}]) {
    const { heldTotal } = heldOn(storeOf([...olderPayment(older), cardSide, checkingSide, investmentMove, ...pendingLines]), { rawBalancesByDay });
    assert.equal(heldTotal, 0);
  }
  const settings = {
    starting_balances: { as_of_date: PAID_DAY, checking_balance: 0 }, minimum_checking_floor: 500, account_masks: { checking: "1111" }, retirement: {}, hsa: {},
    paycheck: { frequency: "monthly", month_day: 28, usual_take_home_amount: 0, one_time_amount_overrides: {} }, credit_cards: {}, monthly_bills_paid_from_checking: [], subscriptions_charged_to_cards: [],
  };
  const { settings: refreshed } = applyRefresh(settings, { accounts: [{ account_id: "bank", ...accounts.bank, current: 3359.5, available: BANK_NOW }] }, TODAY, {}, 0);
  setUnpaidBillsDueToday([{ name: "Sample rent", amount: 1200 }]);
  const forecast = buildForecast(refreshed, 10);
  setUnpaidBillsDueToday([]);
  assert.equal(refreshed.starting_balances.checking_balance, BANK_NOW);
  assert.equal(forecast.today.checking_balance, BANK_NOW - 1200);
});

test("the bank's number is newer than its list: the payment and a bigger move both left, neither is listed yet", () => {
  // The card usually takes a day to reach checking, so only the balance from before the payment can tell.
  const store = storeOf([...olderPayment("2026-12-01"), cardSide]);
  assert.equal(heldOn(store, { rawNow: 3359.5 }).heldTotal, 0);
  assert.equal(heldOn(storeOf([...olderPayment("2026-12-01"), cardSide, ...pendingLines])).heldTotal, 0);
});

const FLAT_DAYS = { "2026-12-28": 3359.5, "2026-12-30": 3359.5, [PAID_DAY]: 3359.5 }; // checking has not fallen by the payment
test("a card whose payments reach checking the same day is never held back", () => {
  assert.equal(heldOn(storeOf([...olderPayment("2026-11-30"), cardSide, ...pendingLines]), { rawBalancesByDay: FLAT_DAYS }).heldTotal, 0);
});

test("a pending payment line on checking counts as listed", () => {
  const pendingPayment = ["bank-pending", "bank", TODAY, 640.5, "CHASE CREDIT CRD AUTOPAY", { pending: true }];
  assert.equal(heldOn(storeOf([...olderPayment("2026-12-01"), cardSide, pendingPayment]), { rawBalancesByDay: FLAT_DAYS }).heldTotal, 0);
});

test("a payment checking does not list, with a bank balance that has not fallen, is still held", () => {
  const { held, heldTotal } = heldOn(storeOf([...olderPayment("2026-12-01"), cardSide, ...pendingLines]), { rawBalancesByDay: FLAT_DAYS });
  assert.equal(heldTotal, 640.5);
  assert.deepEqual(held.map((payment) => payment.id), ["card-paid"]);
});

test("one drop covers one payment, not two of the same size", () => {
  const second = ["card-paid-again", "travel", PAID_DAY, -640.5];
  assert.equal(heldOn(storeOf([...olderPayment("2026-12-01"), cardSide, second]), { rawNow: 3000, rawBalancesByDay: { "2026-12-28": 3640.5, [PAID_DAY]: 3000 } }).heldTotal, 640.5);
});

test("two cards paid the same amount: the line's last digits, then its bank, say whose it is", () => {
  const storeCardHistory = [["old-store", "store", "2026-11-28", -75], ["old-store-bank", "bank", "2026-11-30", 75, "CITI CARD ONLINE PAYMENT"]];
  const storeCardPaid = ["store-paid", "store", "2026-12-30", -640.5];
  const flat = { rawNow: 3359.5, rawBalancesByDay: { "2026-12-27": 3359.5 } };
  const heldIds = (line) => heldOn(storeOf([...olderPayment("2026-12-01"), ...storeCardHistory, cardSide, storeCardPaid, line]), flat).held.map((payment) => payment.id);
  assert.deepEqual(heldIds(["line", "bank", PAID_DAY, 640.5, "PAYMENT TO CHASE CARD ENDING IN 4821 12/31"]), ["store-paid"]);
  assert.deepEqual(heldIds(["line", "bank", PAID_DAY, 640.5, "CITI AUTOPAY PAYMENT"]), ["card-paid"]);
  // Only the other card was paid according to the card side, but the line names this one: it does not explain that payment.
  assert.deepEqual(heldOn(storeOf([...storeCardHistory, storeCardPaid, ["line", "bank", PAID_DAY, 640.5, "PAYMENT TO CHASE CARD ENDING IN 4821 12/31"]]), flat).held.map((payment) => payment.id), ["store-paid"]);
});

test("a payment line that only names the card and its digits reads as a card payment", () => {
  assert.ok(isCardPayment({ name: "PAYMENT TO CHASE CARD ENDING IN 4821 12/31" }));
  assert.ok(!isCardPayment({ name: "ZELLE PAYMENT TO SAMPLE FRIEND" }));
});

// ---- No proof, no hold ----

const { mergeSynced } = require("../src/data-safety.js");
const { snapshotsWithoutWrongHolds, checkingByTodaysRules, CHECKING_RULE } = timing;
const unlistedStore = storeOf([...olderPayment("2026-12-01"), cardSide, ...pendingLines]);

test("the payment posted yesterday, checking lists nothing and no earlier balance was kept: the bank's number is the number", () => {
  for (const rawBalancesByDay of [{}, { [PAID_DAY]: 3359.5 }, { "2026-12-30": 3359.5, [PAID_DAY]: 3359.5 }, { "2026-12-20": 3359.5 }]) assert.equal(heldOn(unlistedStore, { rawBalancesByDay }).heldTotal, 0, JSON.stringify(rawBalancesByDay));
  // What an older version saved on the phone goes as soon as the app opens, and the day's change is only what the bank moved.
  const savedHeld = [{ id: "card-paid", account_id: "travel", amount: 640.5, date: PAID_DAY, is_counted: true }];
  const { balances, held } = checkingByTodaysRules({ as_of_date: TODAY, checking_balance: BANK_NOW - 640.5 }, BANK_NOW, savedHeld, heldOn(unlistedStore, { rawBalancesByDay: { [PAID_DAY]: 3359.5 } }).held);
  assert.deepEqual([balances.checking_balance, held], [BANK_NOW, []]);
  assert.equal(buildForecast({ ...settingsWithCard(cardDueOn("2027-02-28")), starting_balances: balances }, 10).today.checking_balance, BANK_NOW);
  const yesterday = snapshotsWithoutWrongHolds({ homeSnapshotsByDay: { [PAID_DAY]: { checking: 3359.5 } }, heldNow: held, heldByDay: {}, rawBalancesByDay: { [PAID_DAY]: 3359.5 }, store: unlistedStore, checkingMask: "1111", rawNow: BANK_NOW })[PAID_DAY];
  assert.equal(balances.checking_balance - yesterday.checking, -359.5); // the two pending lines
});

test("a card from the same bank as checking is never held back", () => {
  const sameBank = { ...unlistedStore, accounts: { ...accounts, bank: { ...accounts.bank, login: "Chase" } } };
  assert.equal(heldOn(unlistedStore, { rawBalancesByDay: FLAT_DAYS }).heldTotal, 640.5);
  assert.equal(heldOn(sameBank, { rawBalancesByDay: FLAT_DAYS }).heldTotal, 0);
});

test("the saved checking number: an old one starts over from the bank's, a typed one stays", () => {
  const savedHeld = [{ id: "card-paid", amount: 640.5, is_counted: true }];
  const newer = (checking_balance) => ({ checking_balance, checking_rule: CHECKING_RULE });
  assert.equal(checkingByTodaysRules({ checking_balance: 2359.5 }, BANK_NOW, [], []).balances.checking_balance, BANK_NOW); // from the other phone
  assert.equal(checkingByTodaysRules(newer(2359.5), BANK_NOW, savedHeld, savedHeld).balances.checking_balance, 2359.5); // still held
  assert.equal(checkingByTodaysRules(newer(2359.5), BANK_NOW, savedHeld, []).balances.checking_balance, BANK_NOW);
  assert.equal(checkingByTodaysRules(newer(2500), BANK_NOW, [], []).balances.checking_balance, 2500); // typed
});

test("household sync: a checking number from a phone on an older app never replaces a newer one", () => {
  const mine = { starting_balances: { checking_balance: BANK_NOW, checking_rule: CHECKING_RULE } };
  const theirs = (rule) => ({ settings: { starting_balances: { checking_balance: 2359.5, ...rule } }, stamps: { starting_balances: 200 } });
  const merge = (local, remote) => mergeSynced(local, { starting_balances: 100 }, remote, 300);
  const kept = merge(mine, theirs({}));
  assert.deepEqual([kept.settings, kept.stamps.starting_balances, kept.phoneChanged, kept.relayNeedsUpdate], [mine, 300, false, true]);
  assert.equal(merge(mine, theirs({ checking_rule: CHECKING_RULE })).settings.starting_balances.checking_balance, 2359.5);
});

// ---- The other way round: checking lists the payment, the card does not show it yet ----

const cardDueOn = (due_date, amount = 300) => ({ display_name: "Example Store Card", statement_close_day: 10, payment_due_day: 5, payment_due_in_following_month: true, balances_by_statement: [{ amount, statement_closed_on: "2026-12-10", due_date }] });
const settingsWithCard = (card) => ({
  starting_balances: { as_of_date: TODAY, checking_balance: BANK_NOW }, minimum_checking_floor: 500, account_masks: { checking: "1111" }, card_masks: { store_card: "5932" },
  paycheck: { frequency: "monthly", month_day: 28, usual_take_home_amount: 0, one_time_amount_overrides: {} }, credit_cards: { store_card: card }, monthly_bills_paid_from_checking: [], subscriptions_charged_to_cards: [],
});

test("a closed statement checking already lists as paid is not still to come in the forecast", () => {
  const settings = settingsWithCard(cardDueOn("2027-01-05"));
  const namesFor = (...lines) => timing.closedStatementsPaidOnChecking(storeOf(lines), settings, TODAY);
  const names = namesFor(["line", "bank", PAID_DAY, 300, "CITI CARD ONLINE PAYMENT"]);
  assert.deepEqual(names, ["Example Store Card payment"]);
  setCardPaymentsAlreadyInBalance(names);
  const paid = buildForecast(settings, 10);
  setCardPaymentsAlreadyInBalance([]);
  assert.equal(paid.lowest_balance, BANK_NOW);
  assert.deepEqual(paid.skipped_card_payments.map((payment) => payment.label), names);
  assert.equal(buildForecast(settings, 10).lowest_balance, BANK_NOW - 300);
  assert.deepEqual(namesFor(["line", "bank", PAID_DAY, 300, "PAYMENT TO CHASE CARD ENDING IN 4821"]), [], "another card's digits");
  assert.deepEqual(namesFor(["line", "bank", PAID_DAY, 300, "ZELLE PAYMENT TO SAMPLE FRIEND"]), [], "not a card payment");
  assert.deepEqual(namesFor(["line", "bank", "2026-12-05", 300, "CITI CARD ONLINE PAYMENT"]), [], "before the statement closed");
  assert.deepEqual(namesFor(["line", "bank", PAID_DAY, 300, "CHASE CREDIT CRD AUTOPAY"], ["travel-paid", "travel", PAID_DAY, -300]), [], "it paid the other card");
});

// ---- Like with like ----

test("a payment taken off by mistake on an earlier day does not show as money coming in", () => {
  const heldPayment = { id: "card-paid", account_id: "travel", amount: 640.5, date: PAID_DAY, is_counted: true };
  const compare = (rawNow, rawBefore, lines = []) => timing.snapshotsWithoutWrongHolds({
    homeSnapshotsByDay: { [TODAY]: { checking: rawBefore - 640.5, savings: 50, networth: 9000 } }, heldNow: [], heldByDay: { [TODAY]: [heldPayment] },
    rawBalancesByDay: { [TODAY]: rawBefore }, store: storeOf([cardSide, ...lines]), checkingMask: "1111", rawNow,
  })[TODAY];
  assert.deepEqual(compare(3000, 3000), { checking: 3000, savings: 50, networth: 9640.5 }); // the bank did not move: it was in there all along
  assert.equal(compare(3000, 3000, [checkingSide]).checking, 3000);
  assert.equal(compare(2359.5, 3000).checking, 2359.5); // it really left since: the app was right that day
  assert.equal(compare(2359.5, 3000, [["late", "bank", "2027-01-02", 640.5, "PAYMENT TO CHASE CARD ENDING IN 4821 12/31"]]).checking, 2359.5);
});

test("a bill due today is an estimate only while its amount for this month is not typed in", () => {
  const { matchBills } = require("../src/bills.js");
  const settings = settingsWithCard(cardDueOn("2027-01-05"));
  const isEstimateWith = (known_amounts) => {
    settings.monthly_bills_paid_from_checking = [{ name: "Sample rent", amount: 1200, day_of_month: 1, amount_changes_every_month: true, is_estimate: true, known_amounts }];
    setUnpaidBillsDueToday(matchBills(settings, storeOf([["shop", "bank", TODAY, 5, "Corner Market"]]), [], TODAY).byMonth["2027-01"].unseen);
    const [event] = buildForecast(settings, 3).today.events;
    setUnpaidBillsDueToday([]);
    return [event.amount, event.is_estimate];
  };
  assert.deepEqual(isEstimateWith(undefined), [-1200, true]);
  assert.deepEqual(isEstimateWith({ "2027-01": 1210 }), [-1210, false]);
});
