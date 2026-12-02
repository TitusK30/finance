// Retirement math (pure). The Retirement tab (retirement-page.js) feeds it your balance, pay, what you put in and
// your ages, and draws what comes back. Growth compounds monthly; money goes in evenly through the year.
// Estimates only: real returns go up and down, and nothing here is financial advice.

const RETIREMENT_WITHDRAW_RATE = 0.04; // the common "4% a year" rule for what a nest egg can pay out

function retirementRound(amount) {
  return Math.round(amount * 100) / 100;
}

// Age in years (with a fraction) on a date, from a birthday. Null when the birthday is not set.
function ageOn(birthDate, dateText) {
  if (!birthDate) return null;
  const born = Date.parse(birthDate + "T12:00:00Z");
  const on = Date.parse(dateText + "T12:00:00Z");
  return (on - born) / (365.2425 * 86400000);
}

// The date you turn an age: "YYYY-MM-DD".
function dateAtAge(birthDate, age) {
  const born = new Date(birthDate + "T12:00:00Z");
  const wholeYears = Math.floor(age);
  const extraMonths = Math.round((age - wholeYears) * 12);
  const date = new Date(Date.UTC(born.getUTCFullYear() + wholeYears, born.getUTCMonth() + extraMonths, Math.min(born.getUTCDate(), 28)));
  return date.toISOString().slice(0, 10);
}

// What goes in each year, from you and from your employer.
// mode "percent": percent of your yearly salary. mode "amount": amount every "paycheck", "week" or "month".
// Employer match: matchRate % of what you put in, on up to matchUpTo % of your salary (50% up to 6% is common).
function retirementYearlyAmounts({ salary, checksPerYear, mode, percent, amount, per, matchRate = 0, matchUpTo = 0, freeYearly = 0 }) {
  const timesPerYear = { paycheck: checksPerYear, week: 52, month: 12 }[per] || checksPerYear;
  const you = mode === "amount" ? (amount || 0) * timesPerYear : ((salary || 0) * (percent || 0)) / 100;
  const percentOfPay = salary > 0 ? (you / salary) * 100 : null;
  const matchedPercent = percentOfPay === null ? 0 : Math.min(percentOfPay, matchUpTo || 0);
  const match = ((salary || 0) * matchedPercent * (matchRate || 0)) / 10000;
  // Free company stock: added by work on top, never taken from your paycheck (only present when there is some).
  const free = Math.max(0, freeYearly || 0);
  return {
    you: retirementRound(you), match: retirementRound(match), total: retirementRound(you + match + free),
    perCheckYou: retirementRound(you / checksPerYear), perCheckMatch: retirementRound(match / checksPerYear),
    percentOfPay: percentOfPay === null ? null : Math.round(percentOfPay * 10) / 10,
    ...(free > 0 ? { free: retirementRound(free), perCheckFree: retirementRound(free / checksPerYear) } : {}),
  };
}

// Month by month from now for "months" months. Returns the end balance, a point per year for the chart,
// and how much of the end balance is money put in versus growth.
function projectRetirement({ balance, yearlyIn, returnPercent, months }) {
  const monthlyRate = Math.pow(1 + (returnPercent || 0) / 100, 1 / 12) - 1;
  const monthlyIn = (yearlyIn || 0) / 12;
  let current = balance || 0;
  const path = [current];
  for (let month = 1; month <= months; month++) {
    current = current * (1 + monthlyRate) + monthlyIn;
    if (month % 12 === 0 || month === months) path.push(retirementRound(current));
  }
  const putIn = (balance || 0) + monthlyIn * months;
  return { final: retirementRound(current), path, putIn: retirementRound(putIn), growth: retirementRound(current - putIn) };
}

// The age when the balance first reaches the goal, or null if not by 100.
function ageReachingGoal({ goal, balance, yearlyIn, returnPercent, currentAge }) {
  if (!(goal > 0) || currentAge === null) return null;
  if ((balance || 0) >= goal) return currentAge;
  const monthlyRate = Math.pow(1 + (returnPercent || 0) / 100, 1 / 12) - 1;
  let current = balance || 0;
  for (let month = 1; currentAge + month / 12 <= 100; month++) {
    current = current * (1 + monthlyRate) + (yearlyIn || 0) / 12;
    if (current >= goal) return currentAge + month / 12;
  }
  return null;
}

// The percent of pay you would need to put in to reach the goal by the retire age (null if over 100%).
function percentNeededForGoal({ goal, balance, salary, checksPerYear, matchRate, matchUpTo, returnPercent, months, freeYearly = 0 }) {
  if (!(salary > 0) || !(goal > 0)) return null;
  const endFor = (percent) => {
    const amounts = retirementYearlyAmounts({ salary, checksPerYear, mode: "percent", percent, matchRate, matchUpTo, freeYearly });
    return projectRetirement({ balance, yearlyIn: amounts.total, returnPercent, months }).final;
  };
  if (endFor(0) >= goal) return 0;
  if (endFor(100) < goal) return null;
  let low = 0;
  let high = 100;
  for (let step = 0; step < 30; step++) {
    const middle = (low + high) / 2;
    if (endFor(middle) >= goal) high = middle; else low = middle;
  }
  return Math.ceil(high * 10) / 10;
}

// Working backwards from a target: the total that must go into the account each year (you + work + free stock together)
// to reach the goal in "months" months, and the one-time amount that would do it today instead.
function yearlyNeededForGoal({ goal, balance, returnPercent, months }) {
  if (!(goal > 0) || !(months > 0)) return null;
  if (projectRetirement({ balance, yearlyIn: 0, returnPercent, months }).final >= goal) return 0;
  let low = 0;
  let high = goal;
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2;
    if (projectRetirement({ balance, yearlyIn: middle, returnPercent, months }).final >= goal) high = middle; else low = middle;
  }
  return Math.ceil(high);
}

function lumpSumNeededToday({ goal, balance, yearlyIn, returnPercent, months }) {
  const final = projectRetirement({ balance, yearlyIn, returnPercent, months }).final;
  if (final >= goal) return 0;
  const growthFactor = Math.pow(1 + (returnPercent || 0) / 100, months / 12);
  return Math.ceil((goal - final) / growthFactor);
}

// ---- Playing with your mix ----
// Rough long-run yearly returns and a bad year (like 2008) for two simple buckets. Assumptions to play with, not promises.
const MIX_BUCKETS = {
  growth: { label: "Stocks and stock funds", returnPercent: 7, badYearPercent: -35 },
  safer: { label: "Bonds and cash", returnPercent: 3.5, badYearPercent: -5 },
};

// stocksPercent 0..100; the rest is the safer bucket. Returns the blended yearly return and the drop in a bad year.
function mixOutlook(stocksPercent) {
  const stocksShare = Math.min(100, Math.max(0, stocksPercent)) / 100;
  const blend = (key) => stocksShare * MIX_BUCKETS.growth[key] + (1 - stocksShare) * MIX_BUCKETS.safer[key];
  return { returnPercent: Math.round(blend("returnPercent") * 10) / 10, badYearPercent: Math.round(blend("badYearPercent")) };
}

// How much of your holdings is in the growth bucket now (stocks, funds, crypto, other count as growth; bonds and cash as safer).
function stocksShareOfHoldings(kinds) {
  const total = kinds.reduce((sum, kind) => sum + kind.value, 0);
  if (!(total > 0)) return null;
  const safer = kinds.filter((kind) => kind.label === "Bonds" || kind.label === "Cash").reduce((sum, kind) => sum + kind.value, 0);
  return Math.round(((total - safer) / total) * 100);
}

// ---- Pre-tax (traditional) or after-tax (Roth) ----
// The same money out of your paycheck either way. Traditional: all of it goes in before tax, and withdrawals are taxed
// at your rate in retirement. Roth: what is left after today's tax goes in, and withdrawals are tax-free.
function futureValueOfYearly(yearly, returnPercent, years) {
  const rate = (returnPercent || 0) / 100;
  if (!(years > 0)) return 0;
  return rate === 0 ? yearly * years : yearly * ((Math.pow(1 + rate, years) - 1) / rate);
}

function pretaxOrRoth({ yearly, taxNowPercent, taxLaterPercent, years, returnPercent }) {
  const grown = futureValueOfYearly(yearly, returnPercent, years);
  const traditional = retirementRound(grown * (1 - taxLaterPercent / 100));
  const roth = retirementRound(grown * (1 - taxNowPercent / 100));
  const half = retirementRound((traditional + roth) / 2);
  const winner = Math.abs(traditional - roth) < 1 ? "tie" : traditional > roth ? "traditional" : "roth";
  return { traditional, roth, half, winner, difference: retirementRound(Math.abs(traditional - roth)), taxSavedNowEachYear: retirementRound(yearly * taxNowPercent / 100) };
}

if (typeof module !== "undefined") module.exports = { MIX_BUCKETS, mixOutlook, stocksShareOfHoldings, futureValueOfYearly, pretaxOrRoth, RETIREMENT_WITHDRAW_RATE, ageOn, dateAtAge, retirementYearlyAmounts, projectRetirement, ageReachingGoal, percentNeededForGoal, yearlyNeededForGoal, lumpSumNeededToday };
