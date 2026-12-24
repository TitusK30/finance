// Tests for src/push-schedule.js with made-up data only. Run: node --test test-public/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { checkingItemsDue, pushScheduleOf, clockText, timeBoxText, minutesFromTimeBox } = require("../src/push-schedule.js");
const { buildForecast } = require("../src/forecast.js");

const settingsWith = (more = {}) => ({
  starting_balances: { as_of_date: "2026-01-28", checking_balance: 900 }, minimum_checking_floor: 500,
  paycheck: { frequency: "monthly", month_day: 15, usual_take_home_amount: 1000, one_time_amount_overrides: {} },
  credit_cards: {}, monthly_bills_paid_from_checking: [], subscriptions_charged_to_cards: [], ...more,
});

test("a bill on day 31 is due on the last day of a short month", () => {
  const settings = settingsWith({ monthly_bills_paid_from_checking: [{ name: "Rent", amount: 700, day_of_month: 31 }] });
  assert.deepEqual(checkingItemsDue(settings, "2026-02-20").map((entry) => entry.date), ["2026-02-28"]);
  assert.deepEqual(checkingItemsDue(settings, "2026-01-30").map((entry) => entry.date), ["2026-01-31"]);
});

test("first month, last month, exact amounts, refills and already paid items are respected", () => {
  const settings = settingsWith({ monthly_bills_paid_from_checking: [
    { name: "Not started", amount: 10, day_of_month: 1, first_month: "2026-03" },
    { name: "Stopped", amount: 10, day_of_month: 1, last_month: "2026-01" },
    { name: "Power", amount: 90, day_of_month: 2, known_amounts: { "2026-02": 120 } },
    { name: "Tolls", amount: 40, day_of_month: 3, refills_when_needed: true },
    { name: "Paid early", amount: 25, day_of_month: 4 },
  ] });
  assert.deepEqual(checkingItemsDue(settings, "2026-01-28", new Set(["Paid early|2026-02"])), [{ date: "2026-02-02", kind: "bill_due", label: "Power", amount: 120 }]);
});

test("subscriptions on a card are never sent as bills, card statements are", () => {
  const settings = settingsWith({
    credit_cards: { card_a: { display_name: "Card A", statement_close_day: 10, payment_due_day: 5, payment_due_in_following_month: true, balances_by_statement: [{ amount: 250, statement_closed_on: "2026-01-10", due_date: "2026-02-05" }] } },
    subscriptions_charged_to_cards: [{ name: "Video Club", amount: 15, card: "card_a", day_of_month: 30 }],
    monthly_bills_paid_from_checking: [{ name: "Gym", amount: 30, day_of_month: 1 }],
  });
  const schedule = pushScheduleOf({ settings, forecast: buildForecast(settings, 60), today: "2026-01-28", paidAlready: new Set(), rawCheckingBalance: 960, balanceReadMs: 5, checkingAccountId: "checking-1" });
  assert.deepEqual(schedule.due, [{ date: "2026-02-05", kind: "card_due", label: "Card A", amount: 250 }, { date: "2026-02-01", kind: "bill_due", label: "Gym", amount: 30 }]);
  // The bank's own number goes along, with the $60 card payment still on its way as money expected out.
  assert.equal(schedule.checking_balance, 960);
  assert.deepEqual(schedule.checking_events, [{ date: "2026-01-28", amount: -60 }, { date: "2026-02-01", amount: -30 }, { date: "2026-02-05", amount: -250 }]);
});

test("times read and write the same", () => {
  assert.equal(clockText(540), "9:00 AM");
  assert.equal(clockText(0), "12:00 AM");
  assert.equal(clockText(1325), "10:05 PM");
  assert.equal(minutesFromTimeBox(timeBoxText(425)), 425);
  assert.equal(minutesFromTimeBox(""), null);
});
