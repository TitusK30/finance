// Planner tools, each a row on the tab it belongs to: Best day to buy (Cards), Price in work hours (Earnings), Save up for it (Budget),
// Cut subscriptions (Bills), Time off + trip (Earnings > Time off). Each row shows one live line from your data; tap it to open
// the tool in a bottom sheet. The math is in planner-tools.js.

// ---- Shared bits for every tool sheet ----
const plannerDollars = (amount) => (amount < 0 ? "-$" : "$") + Math.round(Math.abs(amount)).toLocaleString("en-US");
const plannerDay = (dateText) => new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plannerMonthName = (dateText) => new Date(dateText.slice(0, 7) + "-15T12:00:00").toLocaleDateString("en-US", { month: "long" });

// The one place the app gets your take-home hour and overtime hour (Earnings, Overtime, Planner tools, Set up).
function takeHomeRatesOf(settings) {
  const paycheck = settings.paycheck || {};
  const overtime = settings.overtime || {};
  return takeHomeHourlyRates({ regularTakeHome: paycheck.regular_take_home_amount || paycheck.usual_take_home_amount, checksPerYear: paychecksPerYear(paycheck), hoursPerWeek: overtime.regular_hours_per_week, overtimeMultiplier: overtime.multiplier });
}

function overtimeTakeHomeHour(settings) {
  return takeHomeRatesOf(settings).perOvertimeHour;
}

function plannerPayRates(settings) {
  const rates = takeHomeRatesOf(settings);
  return payRates(settings.paycheck.regular_take_home_amount || settings.paycheck.usual_take_home_amount, paychecksPerYear(settings.paycheck), rates.perOvertimeHour, rates.weeklyHours);
}

// The next paydays after today, by the same rule the forecast uses.
function upcomingPaydays(settings, howMany) {
  const paydays = [];
  for (let date = addDays(todayText(), 1); paydays.length < howMany && date < addDays(todayText(), 800); date = addDays(date, 1)) {
    if (isPaydayOn(settings.paycheck, date)) paydays.push(date);
  }
  return paydays;
}

// Cards that have what the card tools need (a close day and a limit).
function plannerCards(settings) {
  return Object.entries(settings.credit_cards).filter(([, card]) => card.statement_close_day && card.credit_limit > 0);
}

const plannerMoneyBox = (key, label, value, placeholder = "0") => `<label class="tool-field"><span>${label}</span><span class="tool-input"><i>$</i><input data-tool-input="${key}" type="number" inputmode="decimal" placeholder="${placeholder}" value="${value ?? ""}"></span></label>`;
const plannerTextBox = (key, label, value, placeholder = "", type = "text") => `<label class="tool-field"><span>${label}</span><span class="tool-input"><input data-tool-input="${key}" type="${type}" placeholder="${placeholder}" value="${escapeHtml(value ?? "")}" class="no-adorn"></span></label>`;
const plannerChips = (key, options, current) => `<div class="tool-chips">${options.map(([value, label]) => `<button class="${String(value) === String(current) ? "is-on" : ""}" data-tool-chip="${key}" data-chip-value="${escapeHtml(value)}">${label}</button>`).join("")}</div>`;
const plannerSegment = (key, options, current) => `<div class="tool-segment">${options.map(([value, label]) => `<button class="${value === current ? "is-on" : ""}" data-tool-chip="${key}" data-chip-value="${value}">${label}</button>`).join("")}</div>`;
const plannerEmpty = (text) => `<div class="tool-empty">${text}</div>`;

// One bottom sheet per tool. controls() draws the boxes and chips (redrawn only on taps, so typing keeps its place);
// result() is redrawn on every keystroke. state holds what you typed; onTap handles any other button in the sheet.
function openPlannerToolSheet(tool, settings) {
  const state = tool.startState ? tool.startState(settings) : {};
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet tool-sheet";
  cover.style.setProperty("--tool-color", tool.color);
  const drawControls = () => { cover.querySelector(".tool-controls").innerHTML = tool.controls ? tool.controls(settings, state) : ""; };
  const drawResult = () => { cover.querySelector(".tool-result").innerHTML = tool.result(settings, state); };
  const redraw = () => { settings = loadSettings(); drawControls(); drawResult(); };
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:${tool.color}">${tool.icon}</span><span>${tool.name}</span></div>
    <div class="tool-blurb">${tool.blurb}</div><div class="tool-scroll"><div class="tool-controls"></div><div class="tool-result"></div></div>
    <div class="choice-list filter-actions tool-footer"><button class="choice-button is-wide is-apply" data-tool-done><b>Done</b></button></div></div>`;
  drawControls();
  drawResult();
  cover.addEventListener("input", (event) => {
    const box = event.target.closest("[data-tool-input]");
    if (!box) return;
    state[box.dataset.toolInput] = box.type === "number" ? parseFloat(box.value) || 0 : box.value;
    drawResult();
  });
  cover.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-tool-chip]");
    if (chip) {
      const key = chip.dataset.toolChip;
      const value = chip.dataset.chipValue;
      state[key] = typeof state[key] === "number" ? Number(value) : value;
      if (tool.onChip) tool.onChip(settings, state, key, value);
      drawControls();
      drawResult();
      return;
    }
    if (event.target.closest("[data-tool-done]") || event.target === cover) { cover.remove(); return; }
    if (tool.onTap) tool.onTap(event, settings, state, redraw, cover);
  });
  document.body.appendChild(cover);
}

// ---- Best day to buy ----
function cardTiming(card, today) {
  const closeDate = nextStatementCloseDate(card, addDays(today, -1));
  const dayAfterClose = addDays(closeDate, 1);
  const payIfToday = dueDateForCharge(card, today);
  const payIfAfterClose = dueDateForCharge(card, dayAfterClose);
  return { closeDate, dayAfterClose, payIfToday, payIfAfterClose, daysIfToday: daysBetweenDates(today, payIfToday), daysIfAfterClose: daysBetweenDates(dayAfterClose, payIfAfterClose) };
}

const bestDayTool = {
  key: "bestday", name: "Best day to buy", icon: "&#128197;", color: "#a78bfa",
  blurb: "Buy the day after a card closes and you get the longest wait before you pay for it.",
  teaser: (settings) => {
    const today = todayText();
    const soonest = plannerCards(settings).map(([, card]) => ({ card, timing: cardTiming(card, today) })).sort((first, second) => first.timing.dayAfterClose.localeCompare(second.timing.dayAfterClose))[0];
    return soonest ? `Next: <b>${escapeHtml(soonest.card.display_name)}</b> after ${plannerDay(soonest.timing.closeDate)}` : "Add a card in Set up";
  },
  result: (settings) => {
    const today = todayText();
    const rows = plannerCards(settings).map(([, card]) => {
      const timing = cardTiming(card, today);
      const longest = Math.max(timing.daysIfToday, timing.daysIfAfterClose, 1);
      return `<div class="tool-card-timing"><div class="tool-row-head"><b>${escapeHtml(card.display_name)}</b><span class="tool-pill">closes ${plannerDay(timing.closeDate)}</span></div>
        <div class="timing-line"><span>Buy today</span><div class="timing-track"><i style="width:${(timing.daysIfToday / longest) * 100}%"></i></div><em>${timing.daysIfToday} days &middot; pay ${plannerDay(timing.payIfToday)}</em></div>
        <div class="timing-line is-best"><span>Buy ${plannerDay(timing.dayAfterClose)}</span><div class="timing-track"><i style="width:${(timing.daysIfAfterClose / longest) * 100}%"></i></div><em>${timing.daysIfAfterClose} days &middot; pay ${plannerDay(timing.payIfAfterClose)}</em></div></div>`;
    }).join("");
    return rows || plannerEmpty("Add a card with a close day in Set up.");
  },
};

// ---- Price in work hours ----
const workHoursTool = {
  key: "workhours", name: "Price in work hours", icon: "&#9203;", color: "#fbbf24",
  blurb: "See what a price costs in your time, from your take-home pay.",
  teaser: (settings) => `$100 = <b>${workCost(100, plannerPayRates(settings)).hours ?? "?"} hrs</b> of work`,
  startState: () => ({ amount: 100 }),
  controls: (settings, state) => `${plannerMoneyBox("amount", "Price", state.amount)}${plannerChips("amount", [[50, "$50"], [100, "$100"], [250, "$250"], [500, "$500"], [1000, "$1,000"]], state.amount)}`,
  result: (settings, state) => {
    const rates = plannerPayRates(settings);
    const cost = workCost(state.amount || 0, rates);
    if (cost.hours === null) return plannerEmpty("Add your take-home pay in Set up.");
    return `<div class="tool-hero"><div class="tool-hero-big">${cost.hours} <em>hours of work</em></div><div class="small">at about ${plannerDollars(rates.perHour)} take-home an hour</div></div>
      <div class="tool-stats"><div><span>Work days</span><b>${cost.days}</b></div><div><span>Overtime hrs</span><b>${cost.overtimeHours ?? "–"}</b></div><div><span>Of a paycheck</span><b>${cost.shareOfCheck}%</b></div></div>`;
  },
};

// ---- Save up for it ----
const saveUpTool = {
  key: "saveup", name: "Save up for it", icon: "&#128055;", color: "#2dd4bf",
  blurb: "Plan a purchase from your paychecks instead of savings.",
  teaser: (settings) => { const next = upcomingPaydays(settings, 1)[0]; return next ? `Next payday <b>${plannerDay(next)}</b>` : "Plan a purchase"; },
  startState: (settings) => ({ name: "", cost: 1200, saved: 0, mode: "check", perCheck: 150, byDate: addDays(todayText(), 90) }),
  controls: (settings, state) => `${plannerTextBox("name", "What is it?", state.name, "for example: Couch")}
    <div class="tool-two">${plannerMoneyBox("cost", "Price", state.cost)}${plannerMoneyBox("saved", "Already saved", state.saved)}</div>
    ${plannerSegment("mode", [["check", "Set per check"], ["date", "Done by a date"]], state.mode)}
    ${state.mode === "check" ? plannerMoneyBox("perCheck", "From each paycheck", state.perCheck) : plannerTextBox("byDate", "Done by", state.byDate, "", "date")}`,
  result: (settings, state) => {
    const paydays = upcomingPaydays(settings, 160);
    const plan = state.mode === "check" ? saveUpByAmount(state.cost || 0, state.saved || 0, state.perCheck || 0, paydays) : saveUpByDate(state.cost || 0, state.saved || 0, paydays, state.byDate || "");
    if (!plan) return plannerEmpty(state.mode === "check" ? "Type an amount from each paycheck." : "Pick a date after your next payday.");
    if (plan.toSave === 0) return `<div class="tool-hero"><div class="tool-hero-big positive">Covered</div><div class="small">What you saved already pays for it.</div></div>`;
    const dots = Math.min(plan.checks, 26);
    const headline = state.mode === "check" ? `${plan.checks} paycheck${plan.checks === 1 ? "" : "s"}` : `${plannerDollars(plan.perCheck)} <em>a check</em>`;
    const subline = state.mode === "check" ? (plan.doneDate ? `done ${plannerDay(plan.doneDate)}` : "more than a few years out") : `for ${plan.checks} paycheck${plan.checks === 1 ? "" : "s"}, done by ${plannerDay(state.byDate)}`;
    return `<div class="tool-hero"><div class="tool-hero-big">${headline}</div><div class="small">${subline} &middot; ${plannerDollars(plan.toSave)} to save</div>
      <div class="saveup-dots">${Array.from({ length: dots }, (unused, position) => `<i style="animation-delay:${position * 30}ms"></i>`).join("")}${plan.checks > dots ? `<em>+${plan.checks - dots}</em>` : ""}</div></div>
      <button class="tool-action" data-saveup-goal>&#127919; Make it a savings goal</button>`;
  },
  onTap: (event, settings, state) => {
    if (!event.target.closest("[data-saveup-goal]") || !(state.cost > 0)) return;
    settings.savings_goals = [...(settings.savings_goals || []), { name: state.name || "Purchase", target: state.cost, saved: state.saved || 0 }];
    saveSettings(settings);
    showEverything();
    showToast(`Added "${state.name || "Purchase"}" to Goals.`);
  },
};

// Savings goals that still have money to go.
function goalsLeft(settings) {
  return goalsWithSaved(settings.savings_goals, settings.starting_balances.savings_balance).map((goal) => ({ ...goal, remaining: goalProgress(goal).remaining })).filter((goal) => goal.remaining > 0);
}

// ---- Cut subscriptions ----
const cutSubscriptionsTool = {
  key: "cutsubs", name: "Cut subscriptions", icon: "&#9986;&#65039;", color: "#f87171",
  blurb: "Tap the ones you could cancel and see what it frees up.",
  teaser: (settings) => `<b>${plannerDollars(totalsForItems(monthlyItemsForTab(settings, "subscriptions")).monthlyTotal)}</b> a month in subscriptions`,
  startState: () => ({ picked: [] }),
  result: (settings, state) => {
    const items = monthlyItemsForTab(settings, "subscriptions").sort((first, second) => second.monthlyAmount - first.monthlyAmount);
    if (!items.length) return plannerEmpty("No subscriptions on the Bills tab yet.");
    const pickedItems = items.filter((item) => state.picked.includes(`${item.source}:${item.index}`));
    const monthly = roundPlannerMoney(pickedItems.reduce((sum, item) => sum + item.monthlyAmount, 0));
    const goal = goalsLeft(settings)[0];
    const months = goal ? monthsToReach(goal.remaining, monthly) : null;
    return `<div class="tool-hero"><div class="tool-hero-big ${monthly > 0 ? "positive" : ""}">${plannerDollars(monthly)} <em>a month</em></div><div class="small">${plannerDollars(monthly * 12)} a year${goal && months ? ` &middot; covers ${escapeHtml(goal.name)} in ${months} month${months === 1 ? "" : "s"}` : ""}</div></div>
      <div class="tool-rows">${items.map((item) => {
        const isPicked = state.picked.includes(`${item.source}:${item.index}`);
        return `<button class="tool-row tool-check${isPicked ? " is-on" : ""}" data-cut-item="${item.source}:${item.index}"><span class="tool-checkbox">${isPicked ? "&#10003;" : ""}</span><span><b>${escapeHtml(item.name)}</b><em>${plannerDollars(item.monthlyAmount * 12)} a year</em></span><b>${formatMoney(item.monthlyAmount)}</b></button>`;
      }).join("")}</div>`;
  },
  onTap: (event, settings, state, redraw) => {
    const row = event.target.closest("[data-cut-item]");
    if (!row) return;
    const id = row.dataset.cutItem;
    state.picked = state.picked.includes(id) ? state.picked.filter((entry) => entry !== id) : [...state.picked, id];
    redraw();
  },
};

// ---- Time off and a trip (opened from the PTO tab) ----
const timeOffTool = {
  key: "timeoff", name: "Time off + trip", icon: "&#127958;&#65039;", color: "#38bdf8",
  blurb: "Pick the days, the time-off bucket and the trip cost. See hours left and how to pay for it.",
  teaser: (settings) => {
    const bucket = ptoBucketsOf(settings.pto)[0];
    return bucket && bucket.hours != null ? `<b>${bucket.hours} hrs</b> of ${escapeHtml(bucket.name)}` : "Plan days off";
  },
  startState: (settings) => ({ start: addDays(todayText(), 21), end: addDays(todayText(), 25), bucket: "0", hoursPerDay: 8, cost: 0 }),
  controls: (settings, state) => `<div class="tool-two">${plannerTextBox("start", "First day off", state.start, "", "date")}${plannerTextBox("end", "Last day off", state.end, "", "date")}</div>
    <div class="tool-label">Take it from</div>${plannerChips("bucket", ptoBucketsOf(settings.pto).map((bucket, position) => [String(position), escapeHtml(bucket.name)]), state.bucket)}
    ${plannerMoneyBox("cost", "Trip cost (optional)", state.cost || "")}`,
  result: (settings, state) => {
    if (!state.start || !state.end || state.end < state.start) return plannerEmpty("Pick the first and last day off.");
    const days = workdaysBetween(state.start, state.end);
    const hours = days * state.hoursPerDay;
    const bucket = ptoBucketsOf(settings.pto)[Number(state.bucket)] || { name: "Time off", hours: null };
    const hoursLeft = bucket.hours == null ? null : roundPlannerMoney(bucket.hours - hours);
    const payPlan = state.cost > 0 ? saveUpByDate(state.cost, 0, upcomingPaydays(settings, 60), addDays(state.start, -1)) : null;
    return `<div class="tool-hero"><div class="tool-hero-big">${days} <em>work day${days === 1 ? "" : "s"} off</em></div><div class="small">${plannerDay(state.start)} to ${plannerDay(state.end)} &middot; ${hours} hrs</div></div>
      <div class="tool-stats"><div><span>${escapeHtml(bucket.name)} now</span><b>${bucket.hours ?? "–"}</b></div><div><span>Left after</span><b class="${hoursLeft !== null && hoursLeft < 0 ? "negative" : ""}">${hoursLeft ?? "–"}</b></div>${payPlan ? `<div><span>Save a check</span><b>${plannerDollars(payPlan.perCheck)}</b></div>` : ""}</div>
      ${payPlan ? `<div class="small tool-hint">${payPlan.checks} paycheck${payPlan.checks === 1 ? "" : "s"} before you leave.</div><button class="tool-action" data-trip-to-plan>&#10024; Add the trip to ${plannerMonthName(state.start)}'s budget plan</button>` : state.cost > 0 ? plannerEmpty("No payday before the trip: it would come from what you have now.") : ""}`;
  },
  onTap: (event, settings, state) => {
    if (!event.target.closest("[data-trip-to-plan]")) return;
    const month = state.start.slice(0, 7);
    const plan = (settings.budget_plan || {})[month] || {};
    settings.budget_plan = { ...(settings.budget_plan || {}), [month]: { ...plan, extras: [...(plan.extras || []), { kind: "trip", name: "Trip", amount: Math.round(state.cost) }] } };
    saveSettings(settings);
    showToast(`Trip added to ${plannerMonthName(state.start)}'s budget plan.`);
  },
};

const PLANNER_TOOLS = [bestDayTool, workHoursTool, saveUpTool, cutSubscriptionsTool];
const TOOLS_OPENED_ELSEWHERE = [timeOffTool]; // Time off + trip lives in the Time off section of Earnings

// The Planner tab is gone: each tool is a row on the tab it belongs to (Cards, Earnings, Budget, Bills).
const TOOL_HOMES = { bestday: "page-bestday", workhours: "earnings-workhours", saveup: "budget-saveup", cutsubs: "page-cutsubs" };

// One tappable row: icon, name, a live line from your data, and a chevron. Tap it to open the tool's sheet.
function toolRowHtml(tool, settings) {
  let teaser = "";
  try { teaser = tool.teaser(settings); } catch (error) { teaser = "Tap to open"; }
  return `<button class="pto-plan-button tool-row-button" data-open-tool="${tool.key}" style="--tool-color:${tool.color}"><span class="planner-tile-icon">${tool.icon}</span><span><b>${tool.name}</b><em>${teaser}</em></span><span class="planner-tool-chevron">&#8250;</span></button>`;
}

function showPlannerTools(settings) {
  // The Overtime card shows what one hour brings home.
  const overtimeHour = overtimeTakeHomeHour(settings);
  document.querySelector("#overtime-tool .planner-tool-head em").textContent = overtimeHour ? `1 hr \u2248 ${plannerDollars(overtimeHour)} take-home \u00b7 add hours to see the pay land` : "Add hours and see the extra pay land";
  for (const tool of PLANNER_TOOLS) document.getElementById(TOOL_HOMES[tool.key]).innerHTML = toolRowHtml(tool, settings);
}

document.addEventListener("click", (event) => {
  const tile = event.target.closest("[data-open-tool]");
  if (!tile) return;
  const tool = [...PLANNER_TOOLS, ...TOOLS_OPENED_ELSEWHERE].find((entry) => entry.key === tile.dataset.openTool);
  openPlannerToolSheet(tool, loadSettings());
});
