// Planner tools: pure math for the tool tiles on the Planner tab. No page code here, so it can be tested on its own.

const WORK_DAYS_PER_YEAR = 260; // Monday to Friday

function roundPlannerMoney(amount) {
  return Math.round(amount * 100) / 100;
}

// What an hour, a day and a check of your work bring home. checksPerYear comes from the pay schedule.
function payRates(usualTakeHome, checksPerYear, takeHomePerOvertimeHour, hoursPerWeek = 40) {
  const perYear = (usualTakeHome || 0) * checksPerYear;
  const weeklyHours = hoursPerWeek > 0 ? hoursPerWeek : 40;
  return {
    perHour: roundPlannerMoney(perYear / (weeklyHours * 52)),
    perDay: roundPlannerMoney(perYear / WORK_DAYS_PER_YEAR),
    perCheck: usualTakeHome || 0,
    perOvertimeHour: takeHomePerOvertimeHour || 0,
  };
}

// Take-home per hour, worked out from your regular paycheck (no overtime) after every deduction and tax:
// regular take-home / regular hours in that check. An overtime hour brings home that hour x the overtime multiplier
// (1.5 = time and a half), so nobody has to guess a take-home overtime rate or count overtime hours to find one.
function takeHomeHourlyRates({ regularTakeHome, checksPerYear, hoursPerWeek, overtimeMultiplier }) {
  const weeklyHours = hoursPerWeek > 0 ? hoursPerWeek : 40;
  const multiplier = overtimeMultiplier > 0 ? overtimeMultiplier : 1.5;
  const hoursPerCheck = checksPerYear > 0 ? Math.round(((weeklyHours * 52) / checksPerYear) * 10) / 10 : 0;
  if (!(regularTakeHome > 0) || !(hoursPerCheck > 0)) return { perHour: 0, perOvertimeHour: 0, hoursPerCheck, weeklyHours, multiplier };
  const perHour = roundPlannerMoney(regularTakeHome / ((weeklyHours * 52) / checksPerYear));
  return { perHour, perOvertimeHour: roundPlannerMoney(perHour * multiplier), hoursPerCheck, weeklyHours, multiplier };
}

// A price in your time: regular hours, work days, overtime hours and the share of one paycheck.
function workCost(amount, rates) {
  const per = (rate) => (rate > 0 ? Math.round((amount / rate) * 10) / 10 : null);
  return { hours: per(rates.perHour), days: per(rates.perDay), overtimeHours: per(rates.perOvertimeHour), shareOfCheck: rates.perCheck > 0 ? Math.round((amount / rates.perCheck) * 100) : null };
}

// Days between two "YYYY-MM-DD" dates.
function daysBetweenDates(fromDate, toDate) {
  return Math.round((new Date(toDate + "T00:00:00Z") - new Date(fromDate + "T00:00:00Z")) / 86400000);
}

// Saving up from paychecks. With perCheck: how many checks and the date it is done. paydays = upcoming payday dates in order.
function saveUpByAmount(cost, alreadySaved, perCheck, paydays) {
  const toSave = Math.max(0, cost - (alreadySaved || 0));
  if (toSave === 0) return { checks: 0, doneDate: null, toSave };
  if (!(perCheck > 0)) return null;
  const checks = Math.ceil(toSave / perCheck);
  return { checks, doneDate: paydays[checks - 1] || null, toSave };
}

// With a date instead: how much from each check between now and that date.
function saveUpByDate(cost, alreadySaved, paydays, byDate) {
  const toSave = Math.max(0, cost - (alreadySaved || 0));
  const checks = paydays.filter((payday) => payday <= byDate).length;
  if (!checks) return null;
  return { checks, perCheck: Math.ceil((toSave / checks) * 100) / 100, toSave };
}

// Months to reach what is left on a goal at a monthly amount (null when nothing goes toward it).
function monthsToReach(remaining, perMonth) {
  if (!(remaining > 0)) return 0;
  if (!(perMonth > 0)) return null;
  return Math.ceil(remaining / perMonth);
}

// Monday to Friday days from one date to another, both included.
function workdaysBetween(startDate, endDate) {
  let count = 0;
  for (let date = new Date(startDate + "T00:00:00Z"); date <= new Date(endDate + "T00:00:00Z"); date.setUTCDate(date.getUTCDate() + 1)) {
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) count++;
  }
  return count;
}

// Where a paycheck goes. Gross pay = what you chose to take out (retirement, HSA, insurance, other) + withheld + take-home.
// Withheld is worked out (gross - chosen - take-home), so no tax tables are needed. Tax lines you type split it; the rest stays "Other withheld".
function paycheckBreakdown({ gross, takeHome, deductions = [], taxes = [] }) {
  const cents = (amount) => Math.round((Number(amount) || 0) * 100) / 100;
  if (!(gross > 0) || !(takeHome > 0)) return null;
  const chosen = deductions.filter((item) => item.amount > 0).map((item) => ({ ...item, amount: cents(item.amount) }));
  const chosenTotal = cents(chosen.reduce((sum, item) => sum + item.amount, 0));
  const withheld = cents(gross - chosenTotal - takeHome);
  const typedTaxes = taxes.filter((line) => line.amount > 0).map((line) => ({ ...line, amount: cents(line.amount) }));
  const typedTaxTotal = cents(typedTaxes.reduce((sum, line) => sum + line.amount, 0));
  const otherWithheld = cents(withheld - typedTaxTotal);
  const taxLines = typedTaxes.length && otherWithheld >= 0.5 ? [...typedTaxes, { key: "other", label: "Other withheld", amount: otherWithheld }] : typedTaxes;
  const share = (amount) => Math.round((amount / gross) * 1000) / 10;
  const groups = [{ key: "takehome", amount: cents(takeHome), items: [] }, { key: "withheld", amount: Math.max(0, withheld), items: taxLines }];
  for (const item of chosen) {
    let group = groups.find((entry) => entry.key === item.group);
    if (!group) { group = { key: item.group, amount: 0, items: [] }; groups.push(group); }
    group.amount = cents(group.amount + item.amount);
    group.items.push(item);
  }
  for (const group of groups) group.share = share(group.amount);
  const problem = withheld < 0 ? "over" : typedTaxTotal > withheld + 0.5 ? "taxes" : null;
  return { gross: cents(gross), takeHome: cents(takeHome), withheld, chosenTotal, keepPercent: share(takeHome), groups: groups.filter((group) => group.amount > 0), problem };
}

// "401k 80, Roth IRA 20" -> [{name: "401k", percent: 80}, {name: "Roth IRA", percent: 20}]. The last number in each part is the percent.
function parsePercentList(text) {
  return String(text || "").split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
    const found = part.match(/^(.*?)[\s:]*(\d+(?:\.\d+)?)\s*%?$/);
    return found && found[1].trim() ? { name: found[1].trim(), percent: Number(found[2]) } : null;
  }).filter((entry) => entry && entry.percent > 0);
}

// A finished month of paychecks, split the way "Where your paycheck goes" splits one. `regular` is paycheckBreakdown() for a
// regular check; each deposit is what really landed. A check more than $3 off regular is overtime (or short): the extra gross is
// the extra take-home divided by what is kept of each extra dollar (after retirement % and the usual withheld rate). Insurance,
// HSA and other fixed items stay the same; retirement and withheld move with gross. retirementPercent = pre-tax + Roth % of gross.
function monthPayPicture({ regular, depositAmounts, retirementPercent = 0, matchPerCheck = 0 }) {
  const cents = (amount) => Math.round(amount * 100) / 100;
  const groupAmount = (key) => ((regular.groups.find((group) => group.key === key) || {}).amount) || 0;
  const withheldRate = groupAmount("withheld") / regular.gross;
  const retirementRate = (Number(retirementPercent) || 0) / 100;
  const keptOfExtra = 1 - retirementRate - withheldRate;
  const totals = { checks: 0, gross: 0, takeHome: 0, withheld: 0, retirement: 0, hsa: 0, insurance: 0, other: 0, match: 0 };
  for (const deposit of depositAmounts) {
    const extraTakeHome = Math.abs(deposit - regular.takeHome) > 3 ? deposit - regular.takeHome : 0;
    const extraGross = keptOfExtra > 0.05 ? extraTakeHome / keptOfExtra : extraTakeHome;
    totals.checks += 1;
    totals.gross += regular.gross + extraGross;
    totals.takeHome += deposit;
    totals.withheld += groupAmount("withheld") + extraGross * withheldRate;
    totals.retirement += groupAmount("retirement") + (groupAmount("retirement") > 0 ? extraGross * retirementRate : 0);
    totals.hsa += groupAmount("hsa");
    totals.insurance += groupAmount("insurance");
    totals.other += groupAmount("other");
    totals.match += matchPerCheck * (1 + extraGross / regular.gross);
  }
  for (const key of Object.keys(totals)) if (key !== "checks") totals[key] = cents(totals[key]);
  return totals;
}

if (typeof module !== "undefined") module.exports = { monthPayPicture, takeHomeHourlyRates, paycheckBreakdown, parsePercentList, payRates, workCost, daysBetweenDates, saveUpByAmount, saveUpByDate, monthsToReach, workdaysBetween };
