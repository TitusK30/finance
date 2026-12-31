// Total spent = bills + every category card, and nothing that is only money moving can reach any of them.
const test = require("node:test");
const assert = require("node:assert/strict");
const spending = require("../src/spending.js");
const { matchBills } = require("../src/bills.js");
const { householdStore, HOUSEHOLD_SETTINGS, idsOf, PURCHASES_TOTAL, BILLS_TOTAL } = require("./spending-household.js");

const MONTH = "2026-12";
function monthOf(store, { reading = 1, chosen = {}, settings = HOUSEHOLD_SETTINGS } = {}) {
  spending.setBankReading(reading);
  spending.setSavingsAccountWords(settings.transfers_ignore_text);
  spending.setTransactionCategories(chosen);
  spending.setOwnTransferPairs(store);
  const { billCharges } = matchBills(settings, store, [], "2026-12-31");
  const charges = spending.spendingCharges(store).filter((charge) => !billCharges[charge.transaction_id]);
  const totals = spending.monthSpendingTotals(store, charges, billCharges, MONTH);
  const countedIds = [...totals.bills, ...totals.month.categories.flatMap((entry) => entry.charges)].map((charge) => charge.transaction_id).sort();
  return { ...totals, countedIds, transfers: spending.transfersInMonth(store, MONTH, settings, (charge) => Boolean(billCharges[charge.transaction_id])), notCounted: spending.notCountedInMonth(store, billCharges, MONTH, settings) };
}
const cents = (amount) => Math.round(amount * 100);
test.afterEach(() => { spending.setBankReading(1); spending.setTransactionCategories({}); spending.setSavingsAccountWords([]); });

for (const reading of [1, 2]) {
  test(`only purchases and bills are counted, and the total is the sum of the parts (reading ${reading})`, () => {
    const result = monthOf(householdStore(), { reading });
    assert.deepEqual(result.countedIds, [...idsOf("purchase"), ...idsOf("bill")].sort());
    assert.equal(result.everythingElse, PURCHASES_TOTAL);
    assert.equal(result.billsTotal, BILLS_TOTAL);
    assert.equal(cents(result.total), cents(result.billsTotal + result.month.categories.reduce((sum, entry) => sum + entry.total, 0)));
  });

  test(`a deposit or a transfer of any size leaves the total alone (reading ${reading})`, () => {
    const store = householdStore();
    for (const id of idsOf("move")) store.transactions[id].amount *= 7;
    assert.equal(monthOf(store, { reading }).total, PURCHASES_TOTAL + BILLS_TOTAL);
    for (const id of idsOf("move")) delete store.transactions[id];
    assert.equal(monthOf(store, { reading }).total, PURCHASES_TOTAL + BILLS_TOTAL);
  });

  test(`a transfer counts once a category is picked by hand, and then only there (reading ${reading})`, () => {
    for (const id of ["zelle-out", "venmo-out", "apple-cash-card"]) {
      const store = householdStore();
      const result = monthOf(store, { reading, chosen: { [id]: "Trip" } });
      assert.equal(result.month.categories.find((entry) => entry.category === "Trip").total, store.transactions[id].amount);
      assert.equal(result.total, PURCHASES_TOTAL + BILLS_TOTAL + store.transactions[id].amount);
      assert.ok(!result.transfers.items.some((item) => item.transaction_id === id));
    }
  });

  test(`no line is both spending and a transfer, and money sent stays on the list to hold (reading ${reading})`, () => {
    const { countedIds, transfers } = monthOf(householdStore(), { reading });
    const listed = transfers.items.map((item) => item.transaction_id);
    assert.deepEqual(listed.filter((id) => countedIds.includes(id)), []);
    for (const id of ["zelle-out", "venmo-out", "paypal-friend", "atm", "apple-cash-card", "cash-app-card", "venmo-card"]) assert.ok(listed.includes(id), id);
  });
}

test("a bill's words never pull a card payment or a savings move into bills", () => {
  const store = householdStore();
  Object.assign(store.transactions.loan, { name: "Sample Auto Loan payment", date: "2026-12-14" });
  Object.assign(store.transactions["card-pay"], { name: "Sample credit card payment", date: "2026-12-12" });
  const settings = { ...HOUSEHOLD_SETTINGS, monthly_bills_paid_from_checking: [...HOUSEHOLD_SETTINGS.monthly_bills_paid_from_checking,
    { name: "Car payment", amount: 350, day_of_month: 12 }, { name: "Savings plan", amount: 300, day_of_month: 10, charge_text_contains: ["sample savings"] }] };
  const { bills } = monthOf(store, { settings });
  assert.deepEqual(bills.map((charge) => charge.transaction_id).sort(), ["loan", "rent", "video"]);
});

test("what was left out is told apart: transfers, savings, card payments, loans", () => {
  const { notCounted } = monthOf(householdStore());
  assert.equal(notCounted.transfers.totalIn, 45 + 22 + 4000);
  assert.deepEqual([notCounted.savings.toSavings, notCounted.savings.fromSavings], [300, 120]);
  assert.equal(notCounted.cardPayments, 500);
  assert.equal(notCounted.loanPayments, 350);
});
