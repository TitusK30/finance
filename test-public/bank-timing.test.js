// Tests for src/bank-timing.js with made-up data only, so they can live in the public repo.
// Run: node --test test-public/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const timing = require("../src/bank-timing.js");
const { buildForecast, setCardPaymentsAlreadyInBalance, setUnpaidBillsDueToday } = require("../src/forecast.js");
const { applyRefresh } = require("../src/plaid-sync.js");

const TODAY = "2026-05-22";
// Closes on the 22nd (today), due on the 18th of the next month.
const sampleCard = (more = {}) => ({ display_name: "Card A", statement_close_day: 22, payment_due_day: 18, payment_due_in_following_month: true, balances_by_statement: [], ...more });
const bankAccount = (more = {}) => ({ current: 300, statement_balance: 0, statement_issue_date: "2026-04-22", next_due_date: null, last_payment_date: null, ...more });
const settingsWith = (statements) => ({
  starting_balances: { as_of_date: TODAY, checking_balance: 1000 }, minimum_checking_floor: 500,
  paycheck: { frequency: "monthly", month_day: 1, usual_take_home_amount: 0, one_time_amount_overrides: {} },
  credit_cards: { card_a: sampleCard({ balances_by_statement: statements }) }, monthly_bills_paid_from_checking: [], subscriptions_charged_to_cards: [],
});

test("a statement closing today stays open, with this cycle's due date", () => {
  const [open, ...others] = timing.statementsFromBank(sampleCard(), bankAccount(), TODAY);
  assert.equal(others.length, 0);
  assert.deepEqual(open, { amount: 300, statement_closes_on: "2026-05-22", due_date: "2026-06-18", still_accumulating: true });
  assert.equal(timing.openCycleCloseDate(sampleCard({ balances_by_statement: [open] }), TODAY), "2026-05-22");
});

test("a statement issued today is closed, and the open cycle moves to next month", () => {
  const statements = timing.statementsFromBank(sampleCard(), bankAccount({ statement_balance: 250, statement_issue_date: TODAY, next_due_date: "2026-06-18" }), TODAY);
  assert.deepEqual(statements, [
    { amount: 250, statement_closed_on: TODAY, due_date: "2026-06-18" },
    { amount: 50, statement_closes_on: "2026-06-22", due_date: "2026-07-18", still_accumulating: true },
  ]);
  assert.equal(timing.openCycleCloseDate(sampleCard({ balances_by_statement: statements }), TODAY), "2026-06-22");
});

test("the bank refresh uses the same rule", () => {
  const settings = { ...settingsWith([]), card_masks: { card_a: "3333" }, retirement: {}, hsa: {} };
  const account = bankAccount({ account_id: "a", mask: "3333", name: "Card A", type: "credit", limit: 1000, available: 660 });
  const { settings: refreshed } = applyRefresh(settings, { accounts: [account] }, TODAY);
  assert.deepEqual(refreshed.credit_cards.card_a.balances_by_statement, [{ amount: 340, statement_closes_on: TODAY, due_date: "2026-06-18", still_accumulating: true, pending_amount: 40 }]);
});

test("typed amounts on the close day: the open statement still closes today", () => {
  const statements = timing.statementsFromTypedAmounts(sampleCard(), 0, 120, TODAY);
  assert.deepEqual(statements, [{ amount: 120, statement_closes_on: TODAY, due_date: "2026-06-18", still_accumulating: true }]);
  assert.equal(timing.statementsFromTypedAmounts(sampleCard({ statement_close_day: 31 }), 80, 0, "2026-06-30")[0].statement_closed_on, "2026-06-30");
});

const closedDueToday = { amount: 200, statement_closed_on: "2026-04-22", due_date: TODAY };
const forecastAfterDrop = (checkingBefore) => {
  const settings = settingsWith([closedDueToday]);
  const due = timing.closedCardPaymentsDueOn(settings.credit_cards, TODAY);
  const stillOwed = timing.stillOwedAfterCheckingDrop(due, checkingBefore, settings.starting_balances.checking_balance);
  setUnpaidBillsDueToday([]);
  setCardPaymentsAlreadyInBalance(due.filter((payment) => !stillOwed.includes(payment)).map((payment) => payment.name));
  const forecast = buildForecast(settings, 40);
  setCardPaymentsAlreadyInBalance([]);
  return forecast;
};

test("a closed statement due today that checking's drop already covers is skipped, and says why", () => {
  const forecast = forecastAfterDrop(1200);
  assert.equal(forecast.today.checking_balance, 1000);
  assert.deepEqual(forecast.today.events, []);
  assert.deepEqual(forecast.skipped_card_payments, [{ label: "Card A payment", amount: -200, why: "already left checking, skipped" }]);
});

test("a drop that is a few cents off, no drop, or no earlier balance skips nothing", () => {
  for (const checkingBefore of [1200.03, 1199.97, 1000, 900, undefined]) {
    const forecast = forecastAfterDrop(checkingBefore);
    assert.equal(forecast.today.checking_balance, 800, `before: ${checkingBefore}`);
    assert.equal(forecast.today.events[0].why, "closed statement, due May 22");
    assert.deepEqual(forecast.skipped_card_payments, []);
  }
});

test("bills and a card payment together: the combination that adds up to the drop is paid, the rest stay owed", () => {
  const rent = { name: "Rent", amount: 900.1 }, phone = { name: "Phone", amount: 60.2 }, cardPayment = { name: "Card A payment", amount: 200.3, isCardPayment: true };
  const owed = [rent, phone, cardPayment];
  assert.deepEqual(timing.stillOwedAfterCheckingDrop(owed, 1260.5, 1000), [rent]); // phone + card
  assert.deepEqual(timing.stillOwedAfterCheckingDrop(owed, 2160.6, 1000), []); // all three
  assert.deepEqual(timing.stillOwedAfterCheckingDrop(owed, 1260, 1000), owed); // close is not enough
});

test("a card payment is held back from checking until the bank's balance falls by it", () => {
  const store = {
    accounts: { bank: { type: "depository", mask: "1111" }, card: { type: "credit", mask: "3333" } },
    transactions: Object.fromEntries([
      ["old-card", "card", "2026-04-20", -90], ["old-bank", "bank", "2026-04-21", 90], ["new-card", "card", "2026-05-21", -150],
    ].map(([transaction_id, account_id, date, amount]) => [transaction_id, { transaction_id, account_id, date, amount, name: "Payment Thank You" }])),
  };
  const held = (more) => timing.heldCardPayments({ store, checkingMask: "1111", today: TODAY, rawNow: 1000, rawBalancesByDay: { "2026-05-19": 1000, "2026-05-20": 1000 }, leftBefore: {}, ...more });
  // Held since Thursday; Monday is Memorial Day, so it should be gone by Tuesday.
  const heldPayment = { id: "new-card", account_id: "card", amount: 150, date: "2026-05-21", expected_by: "2026-05-26", is_counted: true };
  assert.deepEqual(held(), { held: [heldPayment], heldTotal: 150, leftChecking: {} });
  assert.deepEqual(held({ rawNow: 850 }), { held: [], heldTotal: 0, leftChecking: { "new-card": "2026-05-21" } });
  assert.deepEqual(held({ leftBefore: { "new-card": "2026-05-21" } }), { held: [], heldTotal: 0, leftChecking: { "new-card": "2026-05-21" } });
  assert.deepEqual(held({ notCounted: { "new-card": TODAY } }), { held: [{ ...heldPayment, is_counted: false }], heldTotal: 0, leftChecking: {} });
});

test("each forecast card payment says why it is there", () => {
  const settings = settingsWith([{ amount: 250, due_date: "2026-05-30" }, { amount: 70, statement_closes_on: "2026-05-27", due_date: "2026-06-18", still_accumulating: true }]);
  settings.subscriptions_charged_to_cards = [{ name: "Streaming", amount: 10, card: "card_a", day_of_month: 25 }];
  const whys = buildForecast(settings, 70).days.flatMap((day) => day.events).filter((event) => event.card_state).map((event) => event.why);
  assert.deepEqual(whys, ["closed statement, due May 30", "open statement so far, closes May 27", "expected charges only, closes Jun 22"].slice(0, whys.length));
  assert.equal(whys.length, 3);
});

test("a guessed closed/open split puts the closed part on its own due date in the forecast", () => {
  const { setGuessedStatementSplits } = require("../src/forecast.js");
  const open = { amount: 1000, statement_closes_on: "2026-06-22", due_date: "2026-07-18", still_accumulating: true };
  setGuessedStatementSplits({ card_a: { closedAmount: 900, openAmount: 100, closeDate: "2026-05-22" } });
  const forecast = buildForecast(settingsWith([open]), 60);
  setGuessedStatementSplits({});
  const paymentOn = (date) => forecast.days.find((day) => day.date === date).events.find((event) => event.label === "Card A payment");
  assert.equal(paymentOn("2026-06-18").amount, -900);
  assert.equal(paymentOn("2026-06-18").card_state, "closed");
  assert.equal(paymentOn("2026-07-18").amount, -100);
});

// ---- The holiday scenario: a card payment posted on the card on Friday (Christmas), not on checking yet, plus one pending transfer ----

const SUNDAY = "2026-12-27";
const holidayAccounts = {
  bank: { type: "depository", subtype: "checking", mask: "1111" }, savings: { type: "depository", subtype: "savings", mask: "2222" },
  card: { type: "credit", mask: "3333" }, other: { type: "credit", mask: "4444" },
};
// lines: [id, account, date, amount, more]
const storeOf = (lines) => ({ accounts: holidayAccounts, transactions: Object.fromEntries(lines.map(([transaction_id, account_id, date, amount, more]) => [transaction_id, { transaction_id, account_id, date, amount, name: "Payment Thank You", ...more }])) });
const lastMonthPaid = [["old-card", "card", "2026-11-25", -650], ["old-bank", "bank", "2026-11-27", 650]];
const christmasPayment = ["card-paid", "card", "2026-12-25", -700];
const pendingTransfer = ["transfer", "bank", SUNDAY, 200, { name: "Zelle to Sample Friend", category: "TRANSFER_OUT", pending: true }];
const holidayStore = storeOf([...lastMonthPaid, christmasPayment, pendingTransfer]);
const heldOn = (store, today, more) => timing.heldCardPayments({ store, checkingMask: "1111", today, rawNow: 2800, rawBalancesByDay: { "2026-12-22": 3000, "2026-12-24": 3000, "2026-12-26": 3000 }, leftBefore: {}, ...more });

test("holiday scenario: the pending transfer and the held card payment each come off once", () => {
  const { held, heldTotal } = heldOn(holidayStore, SUNDAY);
  assert.deepEqual(held, [{ id: "card-paid", account_id: "card", amount: 700, date: "2026-12-25", expected_by: "2026-12-29", is_counted: true }]);
  const settings = { ...settingsWith([]), credit_cards: {}, account_masks: { checking: "1111" }, retirement: {}, hsa: {} };
  const bankAnswer = { accounts: [{ account_id: "bank", mask: "1111", type: "depository", subtype: "checking", current: 2800, available: 2800 }] };
  const { settings: refreshed } = applyRefresh(settings, bankAnswer, SUNDAY, { bank: 200 }, heldTotal);
  assert.equal(refreshed.starting_balances.checking_balance, 2100); // 3000 - 200 (already in the bank's number) - 700
  setUnpaidBillsDueToday([]);
  const forecast = buildForecast(refreshed, 14);
  assert.equal(forecast.today.checking_balance, 2100);
  assert.ok(forecast.days.every((day) => day.checking_balance === 2100));
  assert.deepEqual(timing.checkingChangeParts({ appBefore: 3000, rawBefore: 3000, appNow: 2100, rawNow: 2800 }), { appChange: -900, bankChange: -200, heldChange: -700 });
});

test("holiday scenario: the app's number does not move when the payment reaches checking, listed or not", () => {
  const rawBalancesByDay = { "2026-12-22": 3000, "2026-12-24": 3000, "2026-12-27": 2800 };
  const beforeItsLine = heldOn(holidayStore, "2026-12-28", { rawNow: 2100, rawBalancesByDay });
  assert.equal(2100 - beforeItsLine.heldTotal, 2100);
  const withItsLine = storeOf([...lastMonthPaid, christmasPayment, pendingTransfer, ["bank-paid", "bank", "2026-12-28", 700]]);
  assert.equal(2100 - heldOn(withItsLine, "2026-12-28", { rawNow: 2100, rawBalancesByDay }).heldTotal, 2100);
});

test("checking that dropped days before the card showed the payment is not charged twice", () => {
  const rawBalancesByDay = { "2026-12-22": 3000, "2026-12-23": 3000, "2026-12-26": 2300 }; // the drop came first, with no line
  assert.equal(heldOn(storeOf([...lastMonthPaid, christmasPayment]), SUNDAY, { rawNow: 2300, rawBalancesByDay }).heldTotal, 0);
});

test("a held payment waits out weekends and holidays, then stops being held", () => {
  assert.equal(heldOn(holidayStore, "2026-12-29").heldTotal, 700); // two business days: Dec 28 and 29
  assert.equal(heldOn(holidayStore, "2026-12-30").heldTotal, 0);
  assert.equal(heldOn(holidayStore, SUNDAY, { rawBalancesByDay: {} }).heldTotal, 0, "no balance from before it: no proof, no hold");
  assert.equal(timing.addBusinessDays("2026-07-02", 1), "2026-07-03"); // the 4th is a Saturday: Friday is still a bank day
  assert.equal(timing.addBusinessDays("2027-07-02", 1), "2027-07-06"); // the 4th is a Sunday: Monday is off
  assert.deepEqual(["2026-01-19", "2026-02-16", "2026-05-25", "2026-09-07", "2026-10-12", "2026-11-26", "2026-11-25"].map(timing.isBankHoliday), [true, true, true, true, true, true, false]);
});

test("a payment is held only with proof that this card is paid from this checking", () => {
  const heldTotalOf = (lines) => heldOn(storeOf([...lines, pendingTransfer]), SUNDAY).heldTotal;
  const otherCard = ["other-paid", "other", "2026-12-25", -90];
  assert.equal(heldTotalOf([...lastMonthPaid, otherCard]), 0, "another card's history is no proof");
  assert.equal(heldTotalOf([...lastMonthPaid, ["other-old", "other", "2026-11-20", -80], ["savings-old", "savings", "2026-11-21", 80], otherCard]), 0, "that card is paid from savings");
  assert.equal(heldTotalOf([...lastMonthPaid, christmasPayment, ["savings-paid", "savings", "2026-12-26", 700]]), 0, "this one came from savings");
  assert.equal(heldTotalOf([...lastMonthPaid, christmasPayment, ["top-up", "savings", "2026-12-24", 700, { name: "Transfer to checking" }]]), 700, "money moved to checking to pay it is not the payment");
  assert.equal(heldTotalOf([...lastMonthPaid, ["card-pending", "card", "2026-12-26", -700, { pending: true }]]), 0, "pending on the card: the statement is still owed, so it is counted there");
});

test("any unexplained drop big enough to hold the payment means it is not held back; a smaller one does not", () => {
  const smallPayment = storeOf([...lastMonthPaid, ["card-paid", "card", "2026-12-25", -50]]);
  const rawBalancesByDay = { "2026-12-22": 3000, "2026-12-26": 3000 };
  assert.equal(heldOn(smallPayment, SUNDAY, { rawNow: 2760, rawBalancesByDay }).heldTotal, 0); // $240 gone, unlisted: the $50 may be in there
  assert.equal(heldOn(smallPayment, SUNDAY, { rawNow: 2960, rawBalancesByDay }).heldTotal, 50); // $40 gone: too little to hold it
  assert.equal(heldOn(smallPayment, SUNDAY, { rawNow: 2930, rawBalancesByDay }).heldTotal, 0); // $70 gone: the $50 and a little more
});

test("a payment the charge list already shows is not left on the closed statement too", () => {
  const account = { account_id: "card", mask: "3333", type: "credit", current: 40, statement_balance: 700, statement_issue_date: "2026-12-01", next_due_date: "2026-12-28", last_payment_date: "2026-11-25", last_payment_amount: 650 };
  const [caughtUp] = timing.cardAccountsWithListedPayments([account], holidayStore);
  assert.deepEqual(timing.statementsFromBank(sampleCard(), account, SUNDAY).map((statement) => statement.amount), [700]);
  assert.deepEqual(timing.statementsFromBank(sampleCard(), caughtUp, SUNDAY).map((statement) => [statement.amount, statement.still_accumulating]), [[40, true]]);
  assert.equal(timing.cardAccountsWithListedPayments([{ ...account, last_payment_date: "2026-12-25", last_payment_amount: 700 }], holidayStore)[0].last_payment_amount, 700);
});

test("like with like: starting to hold a payment back is not checking falling", () => {
  const { held } = heldOn(holidayStore, SUNDAY);
  const rent = { name: "Rent", amount: 200 };
  const yesterday = { "2026-12-26": { checking: 3000 } }, bankDays = { "2026-12-26": 3000 };
  const comparable = timing.snapshotsOnTodaysBasis(yesterday, held, {}, bankDays);
  assert.equal(comparable["2026-12-26"].checking, 2300);
  assert.deepEqual(timing.stillOwedAfterCheckingDrop([rent], 3000, 2100), [rent]); // the raw comparison misses that rent was paid
  assert.deepEqual(timing.stillOwedAfterCheckingDrop([rent], comparable["2026-12-26"].checking, 2100), []);
  // Held on both days: nothing to even out.
  assert.equal(timing.snapshotsOnTodaysBasis({ "2026-12-26": { checking: 2300 } }, held, { "2026-12-26": held }, bankDays)["2026-12-26"].checking, 2300);
  assert.equal(timing.snapshotsOnTodaysBasis({ "2026-12-26": { checking: 2300 } }, held, {}, bankDays)["2026-12-26"].checking, 2300);
});

test("the last days: each day's balance, what moved it, and the app's own number", () => {
  const { held } = heldOn(holidayStore, SUNDAY);
  const store = storeOf([...lastMonthPaid, christmasPayment, pendingTransfer, ["shop", "bank", "2026-12-23", 60], ["evening", "bank", "2026-12-24", 25]]);
  const days = timing.checkingDayByDay({ store, checkingMask: "1111", today: SUNDAY, rawBalancesByDay: { "2026-12-23": 3025, "2026-12-24": 3025, "2026-12-26": 3000, [SUNDAY]: 2800 }, heldByDay: { [SUNDAY]: held }, kindOf: (line) => (line.category === "TRANSFER_OUT" ? "transfer" : "charge") });
  assert.equal(days.length, 10);
  const dayOn = (date) => days.find((day) => day.date === date);
  assert.deepEqual([days[0].date, days[0].balance, days[0].change, days[0].app_balance, days[0].unlisted], [SUNDAY, 2800, -200, 2100, 0]);
  assert.equal(timing.checkingDayHeadline(days[0]), "Transfer");
  // The $25 came in after the app last looked on the 24th, so it belongs to the 25th, a day worked back from the 26th.
  assert.deepEqual([dayOn("2026-12-24").lines.length, dayOn("2026-12-25").lines.map((line) => line.id), dayOn("2026-12-25").is_worked_out], [0, ["evening"], true]);
  assert.deepEqual([dayOn("2026-12-22").balance, dayOn("2026-12-23").balance, dayOn("2026-12-23").change], [3085, 3025, -60]);
  assert.ok(days.every((day, position) => position === 9 || Math.abs(day.balance - day.change - days[position + 1].balance) < 0.01));
});

test("the last days: a drop the bank has not explained is said, and no balance means no days", () => {
  const store = storeOf([]);
  const [today] = timing.checkingDayByDay({ store, checkingMask: "1111", today: SUNDAY, rawBalancesByDay: { "2026-12-26": 3000, [SUNDAY]: 2300 } });
  assert.deepEqual([today.unlisted, today.change], [-700, -700]);
  assert.equal(timing.checkingDayHeadline(today), "Balance moved");
  assert.deepEqual(timing.checkingDayByDay({ store, checkingMask: "1111", today: SUNDAY, rawBalancesByDay: {} }), []);
});

test("a day in a few words", () => {
  const dayWith = (...kinds) => ({ unlisted: 0, lines: kinds.map((kind, position) => ({ id: String(position), kind })) });
  const wordsFor = (...kinds) => timing.checkingDayHeadline(dayWith(...kinds), () => "Corner Market");
  assert.equal(wordsFor(), "No change");
  assert.equal(wordsFor("paycheck"), "Paycheck");
  assert.equal(wordsFor("card"), "Card payment");
  assert.equal(wordsFor("charge"), "Corner Market");
  assert.equal(wordsFor("charge", "transfer", "transfer"), "2 transfers, 1 charge");
  assert.equal(wordsFor("charge", "paycheck", "transfer", "charge"), "1 paycheck, 3 more");
});

test("quiet days are put together, and a day the app moved away from the bank's number is not quiet", () => {
  const day = (date, change, appDifference = 0, lines = []) => ({ date, change, balance: 100, app_balance: 100 + appDifference, lines });
  const groupsOf = (days) => timing.groupQuietDays(days).map((group) => (group.is_quiet ? "quiet " : "") + group.days.map((one) => one.date).join(","));
  assert.deepEqual(groupsOf([day("6", -5), day("5", 0), day("4", 0), day("3", 0), day("2", 9), day("1", 0)]), ["6", "quiet 5,4,3", "2", "quiet 1"]);
  assert.deepEqual(groupsOf([day("4", 0, -70), day("3", 0, -70), day("2", 0), day("1", 0)]), ["quiet 4", "3", "quiet 2,1"]);
  assert.deepEqual(groupsOf([day("2", 0, 0, [{ id: "in" }, { id: "out" }]), day("1", 0)]), ["2", "quiet 1"]); // in and out the same amount is not nothing
  assert.deepEqual(groupsOf([]), []);
});

test("a bank's line without its long reference numbers", () => {
  assert.equal(timing.shortBankText("Sample Transfer to Alex Sample 5550001111"), "Sample Transfer to Alex Sample");
  assert.equal(timing.shortBankText("Sample Store #1204"), "Sample Store #1204");
  assert.equal(timing.shortBankText("5550001111"), "5550001111");
});
