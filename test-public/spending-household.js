// A made-up December for the "what counts as spending" tests: checking, savings and a card, with every kind of money move
// that must never reach the total, next to real purchases and bills. Each line says what it is (kind).
const ACCOUNTS = {
  checking1: { account_id: "checking1", type: "depository", subtype: "checking", mask: "1111", name: "Sample Checking" },
  savings1: { account_id: "savings1", type: "depository", subtype: "savings", mask: "2222", name: "Sample Savings" },
  card1: { account_id: "card1", type: "credit", subtype: "credit card", mask: "3333", name: "Example Card A" },
};
const CARD_PAYMENT = { category: "LOAN_PAYMENTS", category_detail: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" };

const LINES = [
  // Real spending: 100 + 60 + 25 + 40 - 15 + 30 = 240
  ["purchase", "groceries", "card1", 100, "Sample Grocer", { category: "FOOD_AND_DRINK", category_detail: "FOOD_AND_DRINK_GROCERIES" }],
  ["purchase", "cafe", "card1", 60, "Sample Cafe", { category: "FOOD_AND_DRINK" }],
  ["purchase", "pending-shop", "card1", 25, "Sample Shop", { category: "GENERAL_MERCHANDISE", pending: true }],
  ["purchase", "debit-shoes", "checking1", 40, "Sample Shoes", { category: "GENERAL_MERCHANDISE" }],
  ["purchase", "shoes-refund", "checking1", -15, "Sample Shoes refund", { category: "GENERAL_MERCHANDISE" }],
  ["purchase", "paypal-store", "checking1", 30, "PAYPAL *SAMPLE GAMES", { category: "ENTERTAINMENT" }],
  // Bills: 900 + 20 = 920
  ["bill", "rent", "checking1", 900, "Sample Apartments", { category: "RENT_AND_UTILITIES", date: "2026-12-01" }],
  ["bill", "video", "card1", 20, "Sample Video Club", { category: "ENTERTAINMENT", date: "2026-12-05" }],
  // Friends and deposits, seen on checking
  ["move", "zelle-out", "checking1", 80, "Zelle payment to Alex Sample", { category: "TRANSFER_OUT" }],
  ["move", "zelle-in", "checking1", -45, "Zelle payment from Alex Sample", { category: "TRANSFER_IN" }],
  ["move", "venmo-out", "checking1", 33, "Venmo payment", { category: "GENERAL_SERVICES" }],
  ["move", "venmo-in", "checking1", -22, "Venmo cashout", { category: "OTHER" }],
  ["move", "paypal-friend", "checking1", 55, "PAYPAL INSTANT SAMPLE", { category: "OTHER" }],
  ["move", "check-deposit", "checking1", -4000, "Remote Online Deposit", { category: "TRANSFER_IN" }],
  ["move", "pending-zelle", "checking1", 70, "Zelle payment to Sam Sample", { category: "TRANSFER_OUT", pending: true }],
  ["move", "atm", "checking1", 60, "ATM withdrawal Main St", { category: "OTHER" }],
  // Own savings, both directions, both copies
  ["move", "to-savings", "checking1", 300, "Sample Savings Bank web", { category: "GENERAL_SERVICES" }],
  ["move", "to-savings-copy", "savings1", -300, "Deposit from Sample Checking", { category: "OTHER" }],
  ["move", "from-savings", "checking1", -120, "Sample Savings Bank web", { category: "TRANSFER_IN" }],
  ["move", "from-savings-copy", "savings1", 120, "Withdrawal", { category: "OTHER" }],
  ["move", "unnamed-to-savings", "checking1", 210, "ACH debit 0042", { category: "OTHER" }],
  ["move", "unnamed-to-savings-copy", "savings1", -210, "ACH transfer received", { category: "TRANSFER_IN" }],
  ["move", "savings-interest", "savings1", -9, "Interest paid", { category: "INCOME" }],
  // Card payments, both copies, and a loan payment
  ["move", "card-pay", "checking1", 500, "Sample Card Autopay", CARD_PAYMENT],
  ["move", "card-pay-copy", "card1", -500, "Payment Thank You", CARD_PAYMENT],
  ["move", "loan", "checking1", 350, "Sample Auto Loan", { category: "LOAN_PAYMENTS", category_detail: "LOAN_PAYMENTS_CAR_PAYMENT" }],
  // Money apps funded from a card
  ["move", "apple-cash-card", "card1", 48, "Apple Cash sent money", { category: "GENERAL_MERCHANDISE" }],
  ["move", "cash-app-card", "card1", 37, "Cash App Alex Sample", { category: "GENERAL_SERVICES" }],
  ["move", "venmo-card", "card1", 29, "Venmo Alex Sample", { category: "TRANSFER_OUT" }],
  // Pay
  ["pay", "paycheck", "checking1", -2000, "ACME PAYROLL", { category: "INCOME" }],
];

function householdStore() {
  const transactions = {};
  for (const [, id, account_id, amount, name, more] of LINES) transactions[id] = { transaction_id: id, account_id, amount, name, merchant_name: null, date: "2026-12-10", pending: false, category_detail: "", ...more };
  return { cursors: {}, accounts: structuredClone(ACCOUNTS), transactions };
}

const HOUSEHOLD_SETTINGS = {
  account_masks: { checking: "1111", savings: "2222" }, card_masks: { example_card_a: "3333" },
  credit_cards: { example_card_a: { display_name: "Example Card A", balances_by_statement: [] } },
  transfers_ignore_text: ["sample savings bank"],
  monthly_bills_paid_from_checking: [{ name: "Rent", amount: 900, day_of_month: 1, charge_text_contains: ["sample apartments"] }],
  subscriptions_charged_to_cards: [{ name: "Sample Video Club", amount: 20, day_of_month: 5, card: "example_card_a" }],
};
const idsOf = (kind) => LINES.filter((line) => line[0] === kind).map((line) => line[1]);

module.exports = { householdStore, HOUSEHOLD_SETTINGS, idsOf, PURCHASES_TOTAL: 240, BILLS_TOTAL: 920 };
