// HSA forecast math (summaries.js), with made-up numbers.
const test = require("node:test");
const assert = require("node:assert/strict");
const { hsaMathAfterMonths, hsaBalanceAfterMonths, hsaMonthsUntilBillPaidOff } = require("../src/summaries.js");

const today = "2026-06-15";
const sampleHsa = { balance: 1000, weekly_contribution: 30, monthly_bill_payment: 100, medical_bill_remaining: 250,
  expected_items: [{ date: "2026-06-15", amount: 999, kind: "in" }, { date: "2026-07-01", amount: 500, kind: "in" }, { date: "2026-08-20", amount: 80.5, kind: "out" }] };

test("the parts add up to the total, and the bill stops once it is paid", () => {
  assert.deepEqual(hsaMathAfterMonths(sampleHsa, 6, today), { deposits: 780, billPaid: 250, listedIn: 500, listedOut: 80.5, total: 1949.5 });
  assert.equal(hsaMonthsUntilBillPaidOff(sampleHsa), 3);
});

test("only listed money after today and inside the window counts", () => {
  assert.deepEqual(hsaMathAfterMonths(sampleHsa, 1, today), { deposits: 130, billPaid: 100, listedIn: 500, listedOut: 0, total: 1530 });
});

test("without a date the list is left out, and the shorter helper gives the same total", () => {
  assert.equal(hsaMathAfterMonths(sampleHsa, 6).total, 1530);
  for (let months = 1; months <= 12; months += 1) assert.equal(hsaBalanceAfterMonths(sampleHsa, months, today), hsaMathAfterMonths(sampleHsa, months, today).total);
});

test("an HSA with nothing filled in stays at zero, and it can run short", () => {
  assert.equal(hsaMathAfterMonths({}, 12, today).total, 0);
  assert.equal(hsaMathAfterMonths({ balance: 50, monthly_bill_payment: 100 }, 1, today).total, -50);
});
