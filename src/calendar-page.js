// The Calendar tab (it replaced Tasks; its tab key is still "todo"). A month grid marks paydays, bills and subscriptions,
// card payments and your tasks. Tap a day to see everything on it; swipe the grid sideways to change months. Under it:
// the color key and every task (tick off, tap the date, hold to edit, swipe to delete, + Add task).

let calendarMonthShown = null; // "YYYY-MM"; null = this month
let calendarDaySelected = null; // "YYYY-MM-DD"; null = today

const CALENDAR_KINDS = {
  pay: { label: "Payday", color: "#34d399", icon: "&#128176;" },
  bill: { label: "Bills", color: "#e6b85c", icon: "&#129534;" },
  card: { label: "Card", color: "#a78bfa", icon: "&#128179;" },
  task: { label: "Tasks", color: "#5aa2ff", icon: "&#9989;" },
};

function calendarMonthOnScreen() {
  return calendarMonthShown || todayText().slice(0, 7);
}

function shiftYearMonth(yearMonth, months) {
  return new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)) - 1 + months, 1)).toISOString().slice(0, 7);
}

// Everything that happens in one month, by date: { "YYYY-MM-DD": [{ kind, title, detail, amount, hold, task }] }.
function calendarEventsInMonth(settings, yearMonth) {
  const events = {};
  const add = (date, event) => { (events[date] = events[date] || []).push(event); };
  const daysInMonth = new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0)).getUTCDate();
  const dateOf = (day) => `${yearMonth}-${String(Math.min(day, daysInMonth)).padStart(2, "0")}`;
  const paycheck = settings.paycheck || {};
  const typedPay = (paycheck.expected_paychecks || []).filter((entry) => entry.date.startsWith(yearMonth));
  for (let day = 1; day <= daysInMonth; day++) {
    const date = dateOf(day);
    if (paycheck.usual_take_home_amount && isPaydayOn(paycheck, date) && !typedPay.some((entry) => entry.date === date)) {
      add(date, { kind: "pay", title: "Payday", detail: "take-home", amount: (paycheck.one_time_amount_overrides || {})[date] ?? paycheck.usual_take_home_amount });
    }
  }
  for (const other of settings.other_paychecks || []) for (let day = 1; day <= daysInMonth; day++) if (isPaydayOn(other, dateOf(day))) add(dateOf(day), { kind: "pay", title: "Payday", detail: escapeHtml(other.name || "second paycheck"), amount: other.usual_take_home_amount });
  for (const entry of typedPay) add(entry.date, { kind: "pay", title: "Paycheck", detail: "you typed it", amount: entry.amount });
  // Bills and subscriptions on their day (an amount you typed for this month wins). Refill-style items have no fixed day.
  for (const tab of ["subscriptions", "expenses"]) {
    for (const item of monthlyItemsForTab(settings, tab, yearMonth)) {
      if (item.refillsPerMonth || !item.dayOfMonth) continue;
      for (const day of item.everyDays ? item.daysOfMonth : [item.dayOfMonth]) add(dateOf(day), { kind: "bill", title: item.name, detail: `${item.knownAmount ? "known amount" : item.isEstimate ? "estimate" : "usual amount"} &middot; ${escapeHtml(payerName(settings, item.paidFrom))}`, amount: -(item.everyDays ? item.amountEach : item.monthlyAmount), bill: `${item.source}:${item.index}` });
    }
  }
  for (const [cardKey, card] of Object.entries(settings.credit_cards || {})) {
    for (const statement of card.balances_by_statement || []) {
      if (statement.due_date && statement.due_date.startsWith(yearMonth) && statement.amount > 0) add(statement.due_date, { kind: "card", title: `${card.display_name} payment`, detail: statement.still_accumulating ? "open statement, so far" : "closed statement", amount: -statement.amount, cardKey });
    }
  }
  for (const fee of settings.annual_card_fees || []) {
    if (Number(yearMonth.slice(5, 7)) === fee.month && settings.credit_cards[fee.card]) add(dateOf(fee.day), { kind: "card", title: "Annual fee", detail: escapeHtml(settings.credit_cards[fee.card].display_name), amount: -fee.amount });
  }
  clearOldDoneTasks(settings);
  sortedTodoItems(settings.todo_items || []).filter((item) => item.due_date && item.due_date.startsWith(yearMonth))
    .forEach((item) => add(item.due_date, { kind: "task", title: item.name, task: item }));
  return events;
}

// The day picked on the calendar (today until you tap another).
function calendarSelectedDay() {
  const today = todayText();
  const yearMonth = calendarMonthOnScreen();
  return calendarDaySelected && calendarDaySelected.startsWith(yearMonth) ? calendarDaySelected : yearMonth === today.slice(0, 7) ? today : `${yearMonth}-01`;
}

// The month card (grid, color key and the picked day's agenda). Used on the Calendar tab and, if shown, on Home.
function calendarTileHtml(settings) {
  const today = todayText();
  const yearMonth = calendarMonthOnScreen();
  const selected = calendarSelectedDay();
  const events = calendarEventsInMonth(settings, yearMonth);
  const [year, monthNumber] = yearMonth.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells = [];
  for (let blank = 0; blank < firstWeekday; blank++) cells.push(`<span class="cal-cell is-blank"></span>`);
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${yearMonth}-${String(day).padStart(2, "0")}`;
    const dayEvents = events[date] || [];
    const kinds = [...new Set(dayEvents.map((event) => event.kind))];
    const overdueTask = dayEvents.some((event) => event.kind === "task" && !event.task.done && date < today);
    const hasPay = kinds.includes("pay");
    cells.push(`<button class="cal-cell${date === today ? " is-today" : ""}${date === selected ? " is-selected" : ""}${date < today ? " is-past" : ""}${hasPay ? " has-pay" : ""}" data-cal-day="${date}">
      <b>${day}</b><span class="cal-dots">${kinds.map((kind) => `<i style="--dot:${kind === "task" && overdueTask ? "#f87171" : CALENDAR_KINDS[kind].color}"></i>`).join("")}</span></button>`);
  }
  // Month totals for the little summary under the title.
  const monthEvents = Object.values(events).flat();
  const payTotal = monthEvents.filter((event) => event.kind === "pay").reduce((sum, event) => sum + event.amount, 0);
  const billTotal = -monthEvents.filter((event) => event.kind === "bill").reduce((sum, event) => sum + event.amount, 0);
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const legend = Object.entries(CALENDAR_KINDS).map(([kind, look]) => `<span><i style="--dot:${look.color}"></i>${look.label}</span>`).join("");
  return `<div class="tile cal-tile">
      <div class="cal-head">
        <div class="cal-title"><b>${monthLabel(yearMonth)}</b><span>${payTotal ? `<em class="positive">+${dollars(payTotal)}</em> pay` : ""}${payTotal && billTotal ? " &middot; " : ""}${billTotal ? `${dollars(billTotal)} bills` : ""}</span></div>
        <div class="cal-nav">${yearMonth !== today.slice(0, 7) || selected !== today ? `<button class="cal-today" data-cal-today>Go to today</button>` : `<span class="cal-today is-here">Today</span>`}<button class="cal-arrow" data-cal-shift="-1" aria-label="Previous month">&#8249;</button><button class="cal-arrow" data-cal-shift="1" aria-label="Next month">&#8250;</button></div></div>
      <div class="cal-weekdays">${["S", "M", "T", "W", "T", "F", "S"].map((letter) => `<span>${letter}</span>`).join("")}</div>
      <div class="cal-grid" id="cal-grid">${cells.join("")}</div>
      <div class="cal-legend">${legend}</div>
      ${calendarAgendaHtml(settings, selected, events[selected] || [])}</div>`;
}

function showCalendarPage(settings) {
  document.getElementById("page-todo").innerHTML = `<div data-page-block="calendar">${calendarTileHtml(settings)}</div>${todoListBlocksHtml(settings, calendarSelectedDay())}`;
  showHomeCalendar(settings);
}

// The optional Home block: the same month card, skipped while the block is hidden.
function showHomeCalendar(settings) {
  const box = document.getElementById("home-month-calendar");
  if (!box) return;
  // Never let the Home calendar stop the rest of the app from drawing.
  try { box.innerHTML = homeLayoutOf(settings).hidden.includes("monthcal") ? "" : calendarTileHtml(settings); } catch (error) { box.innerHTML = ""; }
}

let calendarAgendaOpen = false; // the day list stays folded until you open it
document.addEventListener("toggle", (event) => { if (event.target.classList && event.target.classList.contains("cal-fold")) calendarAgendaOpen = event.target.open; }, true);

// Everything on the picked day: pay first, then bills and card payments, then tasks; + Add task for that day.
function calendarAgendaHtml(settings, date, dayEvents) {
  const dayTitle = date === todayText() ? "Today" : new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const order = ["pay", "bill", "card", "task"];
  const rows = [...dayEvents].sort((first, second) => order.indexOf(first.kind) - order.indexOf(second.kind)).map((event) => {
    const look = CALENDAR_KINDS[event.kind];
    if (event.kind === "task") return todoTileHtml(event.task);
    const amount = `<b class="${event.amount > 0 ? "positive" : ""}">${event.amount > 0 ? "+" : ""}${formatMoney(Math.abs(event.amount))}</b>`;
    return `<div class="cal-event" style="--event-color:${look.color}"${event.bill ? ` data-cal-bill="${event.bill}"` : ""}><span class="cal-event-icon">${look.icon}</span><span class="cal-event-text"><b>${escapeHtml(event.title)}</b><em>${event.detail || ""}</em></span>${amount}</div>`;
  }).join("");
  const net = dayEvents.filter((event) => event.kind !== "task").reduce((sum, event) => sum + event.amount, 0);
  const summaryNote = rows ? "" : `<span class="cal-empty-inline">Nothing planned.</span>`;
  return `<div class="cal-agenda${rows ? "" : " is-empty"}"><details class="cal-fold"${calendarAgendaOpen ? " open" : ""}><summary class="cal-agenda-head"><b>${dayTitle}</b>${summaryNote}${net ? `<span class="cal-net ${net > 0 ? "positive" : ""}">${net > 0 ? "+" : "&minus;"}${formatMoney(Math.abs(net))}</span>` : ""}<span class="cal-chevron" aria-hidden="true">&#8250;</span></summary>
    ${rows}
    <button class="cal-add cal-add-below" data-add-task="${date}">+ Task</button></details></div>`;
}

function addTaskWithSheet(dueDate) {
  const settings = loadSettings();
  openSetupItemSheet({
    title: "Add a task", icon: "&#9989;", accent: "#5aa2ff", saveLabel: "Add task",
    fields: [{ id: "name", label: "What do you need to do?", placeholder: "for example: Renew car registration", value: "" }, { id: "date", label: "Due date (optional)", type: "date", value: dueDate || "" }],
    save: (values) => {
      if (!values.name) return "Give the task a name.";
      settings.todo_items.push({ name: values.name, due_date: values.date || null, done: false });
    },
  }, () => {
    saveSettings(settings);
    showCalendarPage(settings);
    const added = settings.todo_items[settings.todo_items.length - 1];
    showToast(added.due_date ? `Task added for ${shortMonthDay(added.due_date)}.` : "Task added.");
  });
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("#page-todo, #home-month-calendar")) return;
  const dayButton = event.target.closest("[data-cal-day]");
  const shiftButton = event.target.closest("[data-cal-shift]");
  const addButton = event.target.closest("[data-add-task]");
  const billRow = event.target.closest("[data-cal-bill]");
  if (dayButton) { calendarDaySelected = dayButton.dataset.calDay; showCalendarPage(loadSettings()); return; }
  if (shiftButton) { changeCalendarMonth(Number(shiftButton.dataset.calShift)); return; }
  if (event.target.closest("[data-cal-today]")) { calendarMonthShown = null; calendarDaySelected = null; showCalendarPage(loadSettings()); showToast("Back to today."); return; }
  if (addButton) { addTaskWithSheet(addButton.dataset.addTask); return; }
  if (billRow) { const [source, index] = billRow.dataset.calBill.split(":"); editBillItem(source, Number(index)); }
});

function changeCalendarMonth(step) {
  calendarMonthShown = shiftYearMonth(calendarMonthOnScreen(), step);
  if (calendarMonthShown === todayText().slice(0, 7)) calendarMonthShown = null;
  calendarDaySelected = null;
  showCalendarPage(loadSettings());
  for (const grid of document.querySelectorAll(".cal-grid")) grid.classList.add(step > 0 ? "slide-from-right" : "slide-from-left");
}

// Swipe the grid sideways to change months (the menu's edge swipe still works from the very left edge).
(() => {
  let start = null;
  document.addEventListener("touchstart", (event) => {
    const grid = event.target.closest("#cal-grid");
    start = grid && event.touches[0].clientX > 30 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener("touchend", (event) => {
    if (!start) return;
    const sideways = event.changedTouches[0].clientX - start.x;
    const upDown = Math.abs(event.changedTouches[0].clientY - start.y);
    start = null;
    if (Math.abs(sideways) > 50 && upDown < 40) changeCalendarMonth(sideways < 0 ? 1 : -1);
  }, { passive: true });
})();
