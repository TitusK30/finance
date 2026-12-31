// Bank transfers and savings moves never count as spending until you pick a category for them by hand.
const test = require("node:test");
const assert = require("node:assert/strict");
const spending = require("../src/spending.js");

function storeWith(lines) {
  const store = spending.emptyTransactionStore();
  store.accounts = { checking1: { type: "depository", mask: "1111" }, card1: { type: "credit", mask: "2222" } };
  lines.forEach((line, index) => { store.transactions["t" + index] = { transaction_id: "t" + index, account_id: "checking1", date: "2026-12-10", pending: false, ...line }; });
  return store;
}

test("a transfer, a savings move and a friend payment are not spending; a real purchase is", () => {
  spending.setTransactionCategories({});
  spending.setSavingsAccountWords(["sample savings bank"]);
  const store = storeWith([
    { name: "Online Transfer to Savings", amount: 300, category: "OTHER" },
    { name: "Sample Savings Bank deposit", amount: 200, category: "GENERAL_SERVICES" },
    { name: "Zelle payment to Alex Sample", amount: 80, category: "GENERAL_SERVICES" },
    { name: "Sample Cafe", amount: 12.5, category: "FOOD_AND_DRINK" },
  ]);
  const names = spending.spendingCharges(store).map((charge) => charge.name);
  assert.deepEqual(names, ["Sample Cafe"]);
});

test("holding a transfer and picking a category makes it spending", () => {
  const store = storeWith([{ name: "Online Transfer to Alex Sample", amount: 80, category: "OTHER" }]);
  spending.setTransactionCategories({ t0: "GENERAL_SERVICES" });
  const names = spending.spendingCharges(store).map((charge) => charge.name);
  spending.setTransactionCategories({});
  assert.deepEqual(names, ["Online Transfer to Alex Sample"]);
});

test("a card purchase with the word transfer in it is still a purchase", () => {
  spending.setTransactionCategories({});
  const store = storeWith([{ name: "Sample Transfer Bakery", amount: 9, category: "FOOD_AND_DRINK", account_id: "card1" }]);
  assert.equal(spending.spendingCharges(store).length, 1);
});

test("a deposit into a bank account is not spending and does not lower it, but a merchant refund still does", () => {
  spending.setTransactionCategories({});
  const store = storeWith([
    { name: "Remote Online Deposit", amount: -5000, category: "OTHER" },
    { name: "Sample Shop", amount: 40, category: "GENERAL_MERCHANDISE" },
    { name: "Sample Shop refund", amount: -15, category: "GENERAL_MERCHANDISE" },
  ]);
  const total = spending.spendingCharges(store).reduce((sum, charge) => sum + charge.amount, 0);
  assert.equal(Math.round(total * 100) / 100, 25);
});
