// Planner tools: pure math for the tool tiles on the Planner tab. No page code here, so it can be tested on its own.

const WORK_HOURS_PER_YEAR = 2080; // 40 hours a week
const WORK_DAYS_PER_YEAR = 260; // Monday to Friday

function roundPlannerMoney(amount) {
  return Math.round(amount * 100) / 100;
}

// What an hour, a day and a check of your work bring home. checksPerYear comes from the pay schedule.
function payRates(usualTakeHome, checksPerYear, takeHomePerOvertimeHour) {
  const perYear = (usualTakeHome || 0) * checksPerYear;
  return {
    perHour: roundPlannerMoney(perYear / WORK_HOURS_PER_YEAR),
    perDay: roundPlannerMoney(perYear / WORK_DAYS_PER_YEAR),
    perCheck: usualTakeHome || 0,
    perOvertimeHour: takeHomePerOvertimeHour || 0,
  };
}

// A price in your time: regular hours, work days, overtime hours and the share of one paycheck.
function workCost(amount, rates) {
  const per = (rate) => (rate > 0 ? Math.round((amount / rate) * 10) / 10 : null);
  return { hours: per(rates.perHour), days: per(rates.perDay), overtimeHours: per(rates.perOvertimeHour), shareOfCheck: rates.perCheck > 0 ? Math.round((amount / rates.perCheck) * 100) : null };
}

// Which card to use for a purchase. Each option: { key, name, earnRate (points per $), roomUnderGoal, payDate, daysUntilPaid }.
// Cards that keep you under your goal come first, then the most rewards, then the longest wait before you pay.
function rankCardsForPurchase(options, amount, centsPerPoint = 1) {
  return options.map((option) => ({ ...option, fitsGoal: option.roomUnderGoal >= amount, rewardValue: roundPlannerMoney((amount * (option.earnRate || 1) * centsPerPoint) / 100) }))
    .sort((first, second) => Number(second.fitsGoal) - Number(first.fitsGoal) || second.rewardValue - first.rewardValue || second.daysUntilPaid - first.daysUntilPaid);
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

// Is a card worth its annual fee? Credits you used plus the points you earn in a year, against the fee.
function cardWorth(fee, creditsUsed, pointsPerYear, centsPerPoint) {
  const pointsValue = roundPlannerMoney(((pointsPerYear || 0) * (centsPerPoint || 0)) / 100);
  const value = roundPlannerMoney((creditsUsed || 0) + pointsValue);
  return { pointsValue, value, net: roundPlannerMoney(value - (fee || 0)) };
}

// Monday to Friday days from one date to another, both included.
function workdaysBetween(startDate, endDate) {
  let count = 0;
  for (let date = new Date(startDate + "T00:00:00Z"); date <= new Date(endDate + "T00:00:00Z"); date.setUTCDate(date.getUTCDate() + 1)) {
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) count++;
  }
  return count;
}

if (typeof module !== "undefined") module.exports = { payRates, workCost, rankCardsForPurchase, daysBetweenDates, saveUpByAmount, saveUpByDate, monthsToReach, cardWorth, workdaysBetween };
