// How well the app reads a bank, on made-up households (bank-corpus.js, late-households.js, random-households.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { practice, unseen, household } = require("./bank-corpus.js");
const { late, blind } = require("./late-households.js");
const { randomHousehold } = require("./random-households.js");
const { scoreAll, setUpFromBank } = require("./bank-score.js");
const forecast = require("../src/forecast.js");
const { matchBills } = require("../src/bills.js");
const { monthlyItemsForTab, monthlyAmountOfSubscription } = require("../src/summaries.js");
const { checkingItemsDue } = require("../src/push-schedule.js");
const { maintainFromBank, reviewItemsOf } = require("../src/auto-review.js");

test("every known household is read right, with few questions", async () => {
  const total = await scoreAll([...practice, ...unseen, ...late], 2);
  const misses = Object.entries(total.byHome).filter(([, list]) => list.length);
  assert.deepEqual(misses, []);
  assert.ok(total.asked <= 14, `asked ${total.asked} questions`);
});

test("the last blind set stays at least as good as its one honest score (780 of 785 charges, every fact)", async () => {
  const total = await scoreAll(blind, 2);
  assert.ok(total.chargesRight >= 780 && total.charges === 785, `${total.chargesRight} of ${total.charges}`);
  assert.equal(total.factsRight, total.facts);
});

test("random households: pay, bills, plans, loans and every charge", async () => {
  const total = await scoreAll(Array.from({ length: 150 }, (_, seed) => randomHousehold(seed + 1000)), 2);
  assert.ok(total.chargesRight / total.charges > 0.999, `${total.chargesRight} of ${total.charges}`);
  assert.ok(total.factsRight / total.facts > 0.995, `${total.factsRight} of ${total.facts}`);
});

test("a phone set up before keeps its old reading, line for line", async () => {
  const totals = [];
  for (const homes of [practice, unseen, late, blind]) { const total = await scoreAll(homes, undefined); totals.push(total.chargesRight); }
  assert.deepEqual(totals, [3478, 911, 1528, 760]); // the counts of the version before the newer reading
});

test("a weekly bill comes out on every one of its days, everywhere", async () => {
  const { settings, store } = await setUpFromBank(late.find((home) => home.name === "late-parents"), 2);
  const care = settings.monthly_bills_paid_from_checking.find((bill) => bill.every_days);
  assert.deepEqual([care.amount, care.every_days, care.counted_from], [215, 7, "2026-10-19"]);
  const days = forecast.buildForecast(settings, 28).days.filter((day) => day.events.some((event) => event.label === care.name)).map((day) => day.date);
  assert.deepEqual(days, ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"]);
  assert.equal(monthlyAmountOfSubscription(care), 934.87);
  assert.equal(monthlyItemsForTab(settings, "expenses", "2026-11").find((item) => item.name === care.name).monthlyAmount, 5 * 215);
  const september = matchBills(settings, store, [], "2026-10-20").byMonth["2026-09"];
  assert.equal(september.seen.filter(({ bill }) => bill.name === care.name).length, 4);
  assert.equal(september.neverCharged.filter((bill) => bill.name === care.name).length, 0);
  assert.deepEqual(checkingItemsDue(settings, "2026-10-20").filter((item) => item.label === care.name).map((item) => item.date), ["2026-10-26", "2026-11-02"]);
  const before = structuredClone(care);
  maintainFromBank(settings, store, [], "2026-10-20", { nowMs: 1e13, alreadyBilledIds: new Set() });
  assert.deepEqual(settings.monthly_bills_paid_from_checking.find((bill) => bill.every_days), before, "the daily upkeep leaves it alone");
  assert.equal(reviewItemsOf(settings).filter((item) => item.title.includes(care.name)).length, 0);
});

test("four pay-later payments are not a bill, and neither is the same lunch every week", async () => {
  const home = household("habits", ["checking", "card"], (made) => {
    made.everyDays("card", "2026-10-12", 14, 4, 40, "KLARNA* SAMPLE SHOP", "Klarna", "LOAN_PAYMENTS_OTHER_PAYMENT", "loan");
    made.everyDays("card", "2026-10-15", 7, 20, 11.5, "SAMPLE BURRITO BAR", "Sample Burrito Bar", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK");
  });
  const { settings } = await setUpFromBank(home, 2);
  assert.deepEqual([settings.monthly_bills_paid_from_checking, settings.subscriptions_charged_to_cards], [[], []]);
});
