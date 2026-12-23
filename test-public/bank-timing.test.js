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
  const held = (more) => timing.heldCardPayments({ store, checkingMask: "1111", today: TODAY, rawNow: 1000, rawBalancesByDay: { "2026-05-20": 1000 }, homeSnapshotsByDay: {}, leftBefore: {}, ...more });
  assert.deepEqual(held(), { heldTotal: 150, leftChecking: {} });
  assert.deepEqual(held({ rawNow: 850 }), { heldTotal: 0, leftChecking: { "new-card": "2026-05-21" } });
  assert.deepEqual(held({ leftBefore: { "new-card": "2026-05-21" } }), { heldTotal: 0, leftChecking: { "new-card": "2026-05-21" } });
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
