// Alerts for the in-app inbox (the bell) and the number on the app icon. Pure: it gets plain facts and your choices,
// and returns the list of alerts, most urgent first. alerts-page.js gathers the facts and draws the inbox.
// Each alert has an id that stays the same while the thing it is about stays the same, so a dismissed alert stays away.

// Every kind of alert, with its switch on by default and the one number you can change (if it has one).
const ALERT_KINDS = {
  lowchecking: { name: "Checking dips below your floor", icon: "&#9888;&#65039;", color: "#ff6b6b", page: "home", detail: () => "When the forecast goes under your minimum in the next 40 days" },
  billmissed: { name: "Bill not seen yet", icon: "&#10067;", color: "#ff6b6b", page: "bills", detail: () => "A bill or subscription a few days past its day with no charge from the bank" },
  billdue: { name: "Bill coming up", icon: "&#129534;", color: "#fbbf24", page: "bills", setting: { key: "days", label: "Days before", fallback: 1 }, detail: (value) => `${value} day${value === 1 ? "" : "s"} before a bill or subscription is due` },
  cardclose: { name: "Card statement closing over your goal", icon: "&#128179;", color: "#a78bfa", page: "cards", setting: { key: "days", label: "Days before it closes", fallback: 3 }, detail: (value) => `${value} day${value === 1 ? "" : "s"} before close, when the statement would be over your goal` },
  budget: { name: "Budget almost used", icon: "&#127919;", color: "#fbbf24", page: "spending", setting: { key: "percent", label: "Percent of the budget", fallback: 85 }, detail: (value) => `At ${value}% of a budget, and again when it goes over` },
  bigcharge: { name: "Big charge", icon: "&#128184;", color: "#5aa2ff", page: "spending", setting: { key: "amount", label: "Charges of at least ($)", fallback: 200, isMoney: true }, detail: (value) => `Any charge of $${value} or more in the last 3 days` },
  pricechange: { name: "Bill price changed", icon: "&#128200;", color: "#fb923c", page: "bills", detail: () => "A bill or subscription charged a new amount twice in a row" },
  loanmissed: { name: "Loan payment not found", icon: "&#127974;", color: "#ff6b6b", page: "car", detail: () => "A loan payment the bank does not show (loans with bank text set)" },
  payday: { name: "Payday", icon: "&#128176;", color: "#4ade80", page: "home", detail: () => "On each payday" },
  review: { name: "Month in review is ready", icon: "&#128197;", color: "#38bdf8", page: "home", detail: () => "Days 1 to 7 of each month" },
};

// Your choices, filled in with the defaults for anything not set yet.
function notificationPrefs(settings) {
  const saved = (settings && settings.notifications) || {};
  const kinds = {};
  for (const [kind, info] of Object.entries(ALERT_KINDS)) {
    const own = (saved.kinds || {})[kind] || {};
    kinds[kind] = { on: own.on !== false };
    if (info.setting) kinds[kind][info.setting.key] = own[info.setting.key] ?? info.setting.fallback;
  }
  return { badge: Boolean(saved.badge), kinds };
}

function alertDayGap(fromDate, toDate) {
  return Math.round((Date.parse(toDate + "T12:00:00Z") - Date.parse(fromDate + "T12:00:00Z")) / 86400000);
}

// "Dec 5" for a "2026-12-05" date.
function alertDay(dateText) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(dateText.slice(5, 7)) - 1]} ${Number(dateText.slice(8, 10))}`;
}

function alertMoney(amount) {
  return "$" + Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// facts: { lowest: {balance, date, floor}, bills: {upcoming, unseen}, cards: [{key, name, closeDate, projectedPercent, goalPercent}],
//   budgets: [{category, name, percent}], yearMonth, charges: [{id, name, amount, date}], payday: bool,
//   priceChanges: [{name, setAmount, newAmount}], loansMissed: [{name, dueDate}], reviewMonth: "Month YYYY" or null }
function alertsFromFacts(facts, prefs, todayDate) {
  const alerts = [];
  const isOn = (kind) => prefs.kinds[kind] && prefs.kinds[kind].on;
  const add = (kind, id, title, detail, tone = "info") => alerts.push({ id: `${kind}:${id}`, kind, title, detail, tone, page: ALERT_KINDS[kind].page, icon: ALERT_KINDS[kind].icon, color: ALERT_KINDS[kind].color });

  if (isOn("lowchecking") && facts.lowest && facts.lowest.balance < facts.lowest.floor) {
    add("lowchecking", facts.lowest.date, `Checking may dip to ${alertMoney(facts.lowest.balance)}`, `On ${alertDay(facts.lowest.date)}, under your ${alertMoney(facts.lowest.floor)} floor. A move from savings would cover it.`, "bad");
  }
  for (const bill of (facts.bills && facts.bills.unseen) || []) {
    // Only once it is past its few-day window, since a charge often posts a day or two late.
    if (isOn("billmissed") && bill.overdue) add("billmissed", `${bill.name}|${bill.expected}`, `${bill.name} not seen yet`, `Due ${alertDay(bill.expected)}, ${alertMoney(bill.amount)}. The bank has no charge for it so far.`, "bad");
  }
  for (const bill of [...((facts.bills && facts.bills.upcoming) || []), ...(((facts.bills && facts.bills.unseen) || []).filter((bill) => bill.expected === todayDate))]) {
    const daysAway = alertDayGap(todayDate, bill.expected);
    if (isOn("billdue") && daysAway >= 0 && daysAway <= prefs.kinds.billdue.days) {
      add("billdue", `${bill.name}|${bill.expected}`, `${bill.name} ${daysAway === 0 ? "is due today" : daysAway === 1 ? "is due tomorrow" : `is due in ${daysAway} days`}`, `${alertMoney(bill.amount)} on ${alertDay(bill.expected)}.`, "warn");
    }
  }
  for (const card of facts.cards || []) {
    const daysAway = alertDayGap(todayDate, card.closeDate);
    if (isOn("cardclose") && daysAway >= 0 && daysAway <= prefs.kinds.cardclose.days && card.projectedPercent > card.goalPercent) {
      add("cardclose", `${card.key}|${card.closeDate}`, `${card.name} closes ${daysAway === 0 ? "today" : daysAway === 1 ? "tomorrow" : `in ${daysAway} days`} at ${card.projectedPercent}%`, `Your goal is ${card.goalPercent}%. Paying some of it before the close keeps the reported balance lower.`, "warn");
    }
  }
  for (const budget of facts.budgets || []) {
    if (!isOn("budget")) break;
    if (budget.percent > 100) add("budget", `${budget.category}|${facts.yearMonth}|over`, `${budget.name} is over budget`, `${budget.percent}% of its budget this month.`, "bad");
    else if (budget.percent >= prefs.kinds.budget.percent) add("budget", `${budget.category}|${facts.yearMonth}|near`, `${budget.name} is at ${budget.percent}%`, "Of its budget this month.", "warn");
  }
  for (const charge of facts.charges || []) {
    if (isOn("bigcharge") && charge.amount >= prefs.kinds.bigcharge.amount && alertDayGap(charge.date, todayDate) <= 3) {
      add("bigcharge", charge.id, `${alertMoney(charge.amount)} at ${charge.name}`, `On ${alertDay(charge.date)}.`);
    }
  }
  for (const change of facts.priceChanges || []) {
    if (isOn("pricechange")) add("pricechange", `${change.name}|${change.newAmount}`, `${change.name} now charges ${alertMoney(change.newAmount)}`, `It was set to ${alertMoney(change.setAmount)}. Update or ignore it on Bills.`, "warn");
  }
  for (const missed of facts.loansMissed || []) {
    if (isOn("loanmissed")) add("loanmissed", `${missed.name}|${missed.dueDate}`, `${missed.name} payment not found`, `Due ${alertDay(missed.dueDate)}. The bank shows no matching payment.`, "bad");
  }
  if (isOn("payday") && facts.payday) add("payday", todayDate, "It's payday", "Your paycheck is expected today.", "good");
  if (isOn("review") && facts.reviewMonth) add("review", facts.reviewMonth, `${facts.reviewMonth} in review is ready`, "See how last month went on Home.", "good");

  const rank = { bad: 0, warn: 1, info: 2, good: 3 };
  return alerts.sort((first, second) => rank[first.tone] - rank[second.tone]);
}

if (typeof module !== "undefined") module.exports = { ALERT_KINDS, notificationPrefs, alertsFromFacts };
