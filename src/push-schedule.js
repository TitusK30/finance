// What the relay needs to know to send notifications while the app is closed: what is due in the next two weeks, the money
// the forecast expects in and out of checking, and today's balance. Math only: everything is passed in (push-page.js sends it).
const pushScheduleTools = typeof module !== "undefined" ? { ...require("./forecast.js"), ...require("./bills.js") } : { knownAmountFor, dueDateInMonth, itemComesOn };
const PUSH_SCHEDULE_DAYS = 14;

const pushShiftDate = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
const pushCents = (amount) => Math.round(amount * 100) / 100;

// Bills, subscriptions and expenses paid from checking (never the ones on a card), on each day they come out.
// paidAlready: Set of "name|YYYY-MM" for the ones the bank already shows this month.
function checkingItemsDue(settings, today, paidAlready = new Set()) {
  const due = [];
  for (let daysAhead = 0; daysAhead <= PUSH_SCHEDULE_DAYS; daysAhead += 1) {
    const date = pushShiftDate(today, daysAhead);
    const yearMonth = date.slice(0, 7);
    for (const item of settings.monthly_bills_paid_from_checking || []) {
      if (item.refills_when_needed || !item.day_of_month || (item.every_days ? !pushScheduleTools.itemComesOn(item, date) : pushScheduleTools.dueDateInMonth(yearMonth, item.day_of_month) !== date)) continue;
      if ((item.first_month && yearMonth < item.first_month) || (item.last_month && yearMonth > item.last_month) || (item.only_months && !item.only_months.includes(Number(yearMonth.slice(5, 7)))) || (!item.every_days && paidAlready.has(`${item.name}|${yearMonth}`))) continue;
      due.push({ date, kind: "bill_due", label: item.name, amount: pushScheduleTools.knownAmountFor(item, date) });
    }
  }
  return due;
}

// forecast: from buildForecast. rawCheckingBalance: the bank's own number, which can be higher than the app's while a card payment
// is still on its way out; that difference goes along as money expected out today.
function pushScheduleOf({ settings, forecast, today, paidAlready, rawCheckingBalance, balanceReadMs, checkingAccountId }) {
  const lastDate = pushShiftDate(today, PUSH_SCHEDULE_DAYS);
  const days = [forecast.today, ...forecast.days].filter((day) => day.date <= lastDate);
  const appBalance = settings.starting_balances.checking_balance;
  const balanceDate = settings.starting_balances.as_of_date;
  const onItsWayOut = typeof rawCheckingBalance === "number" ? pushCents(rawCheckingBalance - appBalance) : 0;
  const checkingEvents = days.flatMap((day) => day.events.map((event) => ({ date: day.date, amount: event.amount })));
  if (Math.abs(onItsWayOut) >= 0.01) checkingEvents.unshift({ date: balanceDate, amount: -onItsWayOut });
  const cardsDue = days.filter((day) => day.date >= today).flatMap((day) => day.events.filter((event) => event.card_state && event.amount < -0.005)
    .map((event) => ({ date: day.date, kind: "card_due", label: event.label.replace(/ payment$/, ""), amount: -event.amount })));
  return {
    due: [...cardsDue, ...checkingItemsDue(settings, today, paidAlready)],
    checking_events: checkingEvents,
    floor: settings.minimum_checking_floor ?? null,
    checking_balance: pushCents(appBalance + onItsWayOut),
    balance_date: balanceDate,
    balance_read_ms: balanceReadMs,
    checking_account_id: checkingAccountId || "",
    savings_words: settings.transfers_ignore_text || [],
  };
}

// "9:00 AM" for 540 minutes after midnight, and "09:00" the way a time box wants it.
function clockText(minutes) {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
function timeBoxText(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
// Minutes after midnight, or null when the box holds no time.
function minutesFromTimeBox(text) {
  const [, hour, minute] = String(text).match(/^(\d{2}):(\d{2})/) || [];
  return hour === undefined || Number(hour) > 23 || Number(minute) > 59 ? null : Number(hour) * 60 + Number(minute);
}

if (typeof module !== "undefined") module.exports = { checkingItemsDue, pushScheduleOf, clockText, timeBoxText, minutesFromTimeBox };
