// Planner tools: small tiles under Can I buy it? and Overtime. Each tile shows one live line from your data; tap it to open
// the tool in a bottom sheet. The math is in planner-tools.js. Tiles can be moved or hidden with Customize Planner.

// ---- Shared bits for every tool sheet ----
const plannerDollars = (amount) => (amount < 0 ? "-$" : "$") + Math.round(Math.abs(amount)).toLocaleString("en-US");
const plannerDay = (dateText) => new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plannerMonthName = (dateText) => new Date(dateText.slice(0, 7) + "-15T12:00:00").toLocaleDateString("en-US", { month: "long" });

function plannerPayRates(settings) {
  return payRates(settings.paycheck.usual_take_home_amount, paychecksPerYear(settings.paycheck), (settings.overtime || {}).take_home_per_overtime_hour);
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
    <div class="tool-blurb">${tool.blurb}</div><div class="tool-controls"></div><div class="tool-result"></div>
    <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-tool-done><b>Done</b></button></div></div>`;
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

// ---- 1. Which card should I use? ----
const PURCHASE_KINDS = [["dining", "Dining"], ["groceries", "Groceries"], ["gas", "Gas"], ["travel", "Travel"], ["online", "Online"], ["other", "Other"]];

function cardOptionsForPurchase(settings, kind) {
  const today = todayText();
  return plannerCards(settings).map(([key, card]) => {
    const plan = cardUtilizationPlan(settings, key, cardTargetFor(settings, key).percent);
    const payDate = dueDateForCharge(card, today);
    return { key, name: card.display_name, earnRate: ((settings.card_earn_rates || {})[key] || {})[kind] || 1, roomUnderGoal: plan.spendRoom, payDate, daysUntilPaid: daysBetweenDates(today, payDate) };
  });
}

function editEarnRates(settings, afterSave) {
  askChoice("Earn rates for which card?", plannerCards(settings).map(([key, card]) => ({ title: card.display_name, detail: "", value: key, color: "#5aa2ff" })), "category-picker").then((cardKey) => {
    if (!cardKey) return;
    const rates = (settings.card_earn_rates || {})[cardKey] || {};
    openSetupItemSheet({
      title: `${settings.credit_cards[cardKey].display_name} earn rates`, icon: "&#11088;", accent: "#5aa2ff", saveLabel: "Save rates",
      fields: PURCHASE_KINDS.map(([kind, label]) => ({ id: kind, label: `${label} (points per $1)`, isMoney: true, placeholder: "1", value: rates[kind] ?? "" })),
      save: (values) => {
        settings.card_earn_rates = { ...(settings.card_earn_rates || {}), [cardKey]: Object.fromEntries(PURCHASE_KINDS.filter(([kind]) => values[kind] > 0).map(([kind]) => [kind, values[kind]])) };
        saveSettings(settings);
      },
    }, () => { afterSave(); showToast("Earn rates saved."); });
  });
}

const whichCardTool = {
  key: "whichcard", name: "Which card?", icon: "&#128179;", color: "#5aa2ff",
  blurb: "Pick the card that keeps you under your goal, earns the most and gives you the longest wait to pay.",
  teaser: (settings) => {
    const best = rankCardsForPurchase(cardOptionsForPurchase(settings, "other"), 100)[0];
    return best ? `For $100 now: <b>${escapeHtml(best.name)}</b>` : "Add a card in Set up";
  },
  startState: () => ({ amount: 100, kind: "other" }),
  controls: (settings, state) => `${plannerMoneyBox("amount", "Purchase amount", state.amount)}<div class="tool-label">What is it?</div>${plannerChips("kind", PURCHASE_KINDS, state.kind)}`,
  result: (settings, state) => {
    const ranked = rankCardsForPurchase(cardOptionsForPurchase(settings, state.kind), state.amount || 0);
    if (!ranked.length) return plannerEmpty("Add a card with a limit and close day in Set up.");
    const [best, ...others] = ranked;
    const reasonChips = (option) => `<span class="tool-pill">${option.earnRate}x &middot; ~${plannerDollars(option.rewardValue)} back</span><span class="tool-pill">pay ${plannerDay(option.payDate)} &middot; ${option.daysUntilPaid} days</span><span class="tool-pill ${option.fitsGoal ? "is-good" : "is-bad"}">${option.fitsGoal ? "under goal &#10003;" : "goes over goal"}</span>`;
    return `<div class="tool-hero"><div class="tool-hero-label">Use</div><div class="tool-hero-big">${escapeHtml(best.name)}</div><div class="tool-pills">${reasonChips(best)}</div></div>
      ${others.length ? `<div class="tool-label">Other cards</div><div class="tool-rows">${others.map((option) => `<div class="tool-row"><span><b>${escapeHtml(option.name)}</b><em>${option.earnRate}x &middot; pay ${plannerDay(option.payDate)}${option.fitsGoal ? "" : " &middot; over goal"}</em></span><b>~${plannerDollars(option.rewardValue)}</b></div>`).join("")}</div>` : ""}
      <button class="tool-link" data-earn-rates>&#11088; Set earn rates per card</button>`;
  },
  onTap: (event, settings, state, redraw) => { if (event.target.closest("[data-earn-rates]")) editEarnRates(settings, redraw); },
};

// ---- 2. Best day to buy ----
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

// ---- 3. Price in work hours ----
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

// ---- 4 and 5. Overtime math: hours into money (and where it could go), or money into hours ----
function goalsLeft(settings) {
  return goalsWithSaved(settings.savings_goals, settings.starting_balances.savings_balance).map((goal) => ({ ...goal, remaining: goalProgress(goal).remaining })).filter((goal) => goal.remaining > 0);
}

const overtimeMathTool = {
  key: "otmath", name: "Overtime math", icon: "&#9201;&#65039;", color: "#4ade80",
  blurb: "Turn overtime hours into money and see where it could go, or find the hours a price needs.",
  teaser: (settings) => `1 hr of overtime = <b>${plannerDollars((settings.overtime || {}).take_home_per_overtime_hour || 0)}</b>`,
  startState: (settings) => ({ mode: "hours", hours: 8, amount: 500, perWeek: 4, goal: goalsLeft(settings)[0] ? goalsLeft(settings)[0].name : "" }),
  controls: (settings, state) => {
    const goals = goalsLeft(settings);
    const modeSwitch = plannerSegment("mode", [["hours", "Hours &rarr; money"], ["money", "Money &rarr; hours"]], state.mode);
    if (state.mode === "hours") return `${modeSwitch}<div class="tool-label">Overtime hours</div>${plannerChips("hours", [[2, "2"], [4, "4"], [8, "8"], [10, "10"], [16, "16"], [20, "20"]], state.hours)}`;
    return `${modeSwitch}${plannerMoneyBox("amount", "Amount you want", state.amount)}
      ${goals.length ? `<div class="tool-label">Or a goal</div>${plannerChips("goal", goals.map((goal) => [goal.name, escapeHtml(goal.name)]), state.goal)}` : ""}
      <div class="tool-label">Overtime hours a week</div>${plannerChips("perWeek", [[2, "2"], [4, "4"], [6, "6"], [8, "8"], [10, "10"]], state.perWeek)}`;
  },
  onChip: (settings, state, key, value) => {
    if (key === "goal") { const goal = goalsLeft(settings).find((entry) => entry.name === value); if (goal) state.amount = goal.remaining; }
  },
  result: (settings, state) => {
    const perHour = (settings.overtime || {}).take_home_per_overtime_hour || 0;
    if (!perHour) return plannerEmpty("Add your overtime take-home per hour in Set up.");
    if (state.mode === "hours") {
      const extra = roundPlannerMoney(state.hours * perHour);
      const payday = paydayForWorkDate(settings, todayText());
      const goalRows = goalsLeft(settings).map((goal) => {
        const share = Math.min(100, Math.round((extra / goal.remaining) * 100));
        return `<div class="tool-row"><span><b>${escapeHtml(goal.name)}</b><em>${plannerDollars(goal.remaining)} to go</em><div class="tool-meter"><i style="width:${share}%"></i></div></span><b>${share}%</b></div>`;
      }).join("");
      const loanRows = loansOf(settings).map((loan) => {
        const { status } = loanStatusNow(loan);
        const now = loanPayoffPlan(loan, status.balance, status.dueCount);
        const withExtra = loanPayoffPlan(loan, status.balance, status.dueCount, extra);
        const sooner = now.paymentsLeft - withExtra.paymentsLeft;
        return now.paymentsLeft > 0 ? `<div class="tool-row"><span><b>${escapeHtml(loan.name || "Loan")}</b><em>paid as a lump sum</em></span><b>${sooner > 0 ? `${sooner} mo sooner` : `${plannerDollars(roundPlannerMoney(now.interestRemaining - withExtra.interestRemaining))} less interest`}</b></div>` : "";
      }).join("");
      return `<div class="tool-hero"><div class="tool-hero-big positive">+${plannerDollars(extra)}</div><div class="small">take-home for ${state.hours} hrs worked this week, paid ${plannerDay(payday)}</div></div>
        ${goalRows ? `<div class="tool-label">Toward your goals</div><div class="tool-rows">${goalRows}</div>` : ""}
        ${loanRows ? `<div class="tool-label">Toward a loan</div><div class="tool-rows">${loanRows}</div>` : ""}`;
    }
    const hoursNeeded = Math.ceil(((state.amount || 0) / perHour) * 4) / 4;
    const weeks = Math.ceil(hoursNeeded / Math.max(1, state.perWeek));
    const lastPayday = paydayForWorkDate(settings, addDays(todayText(), (weeks - 1) * 7));
    return `<div class="tool-hero"><div class="tool-hero-big">${hoursNeeded} <em>overtime hours</em></div><div class="small">for ${plannerDollars(state.amount || 0)} take-home</div></div>
      <div class="tool-stats"><div><span>At ${state.perWeek} hrs a week</span><b>${weeks} week${weeks === 1 ? "" : "s"}</b></div><div><span>Last pay lands</span><b>${plannerDay(lastPayday)}</b></div></div>`;
  },
};

// ---- 6. Saved plans: keep a set of Can I buy it? purchases and overtime under a name, load it later, compare them ----
function planOutcome(settings, purchases, overtime) {
  const forecast = buildForecast(settingsWithOvertime(settings, overtime), MINIMUM_ADVICE_DAYS, purchases);
  const lastDay = forecast.days[forecast.days.length - 1];
  return { lowest: forecast.lowest_balance, lowestDate: forecast.lowest_balance_date, end: lastDay.checking_balance, endDate: lastDay.date };
}

const savedPlansTool = {
  key: "plans", name: "Saved plans", icon: "&#128450;&#65039;", color: "#f472b6",
  blurb: "Save what is in Can I buy it? and Overtime under a name, then load or compare plans.",
  teaser: (settings) => {
    const count = (settings.planner_scenarios || []).length;
    return count ? `<b>${count}</b> saved plan${count === 1 ? "" : "s"}` : "Save your first plan";
  },
  result: (settings) => {
    const currentCount = whatIfPurchases.length + plannedOvertime.length;
    const plans = [{ name: "As things stand", purchases: [], overtime: [], isBase: true }, ...(settings.planner_scenarios || [])];
    const outcomes = plans.map((plan) => ({ plan, outcome: planOutcome(settings, plan.purchases, plan.overtime) }));
    const highest = Math.max(...outcomes.map((entry) => Math.max(entry.outcome.end, entry.outcome.lowest, 1)));
    const floor = settings.minimum_checking_floor || 0;
    const rows = outcomes.map(({ plan, outcome }, position) => {
      const spent = plan.purchases.reduce((sum, purchase) => sum + purchase.amount, 0);
      const overtimeHours = plan.overtime.reduce((sum, entry) => sum + entry.hours, 0);
      const detail = plan.isBase ? "No purchases or overtime" : [spent ? `-${plannerDollars(spent)} buys` : "", overtimeHours ? `+${overtimeHours} OT hrs` : ""].filter(Boolean).join(" &middot; ") || "Empty";
      return `<div class="plan-card${plan.isBase ? " is-base" : ""}"${plan.isBase ? "" : ` data-plan-position="${position - 1}"`}>
        <div class="tool-row-head"><b>${escapeHtml(plan.name)}</b>${plan.isBase ? "" : `<button class="tool-pill tool-pill-button" data-plan-load="${position - 1}">Load</button>`}</div><div class="small">${detail}</div>
        <div class="plan-bars"><div><span>Lowest</span><div class="timing-track"><i class="${outcome.lowest < floor ? "is-bad" : ""}" style="width:${Math.max(2, (Math.max(0, outcome.lowest) / highest) * 100)}%"></i></div><b class="${outcome.lowest < floor ? "negative" : ""}">${plannerDollars(outcome.lowest)}</b></div>
          <div><span>${plannerDay(outcome.endDate)}</span><div class="timing-track"><i style="width:${Math.max(2, (Math.max(0, outcome.end) / highest) * 100)}%"></i></div><b>${plannerDollars(outcome.end)}</b></div></div></div>`;
    }).join("");
    return `<button class="tool-action" data-plan-save ${currentCount ? "" : "disabled"}>${currentCount ? `&#128190; Save my current plan (${currentCount} item${currentCount === 1 ? "" : "s"})` : "Add a purchase or overtime first, then save it here"}</button>
      <div class="tool-rows">${rows}</div><div class="small tool-hint">Checking over the next ${MINIMUM_ADVICE_DAYS} days. Hold a plan to rename or delete it.</div>`;
  },
  onTap: (event, settings, state, redraw) => {
    const loadButton = event.target.closest("[data-plan-load]");
    if (loadButton) {
      const plan = settings.planner_scenarios[Number(loadButton.dataset.planLoad)];
      whatIfPurchases.splice(0, whatIfPurchases.length, ...plan.purchases.map((purchase) => ({ ...purchase })));
      plannedOvertime.splice(0, plannedOvertime.length, ...plan.overtime.map((entry) => ({ ...entry })));
      showEverything();
      redraw();
      showToast(`Loaded "${plan.name}" into Can I buy it? and Overtime.`);
      return;
    }
    if (event.target.closest("[data-plan-save]") && whatIfPurchases.length + plannedOvertime.length) {
      openSetupItemSheet({
        title: "Save this plan", icon: "&#128190;", accent: "#f472b6", saveLabel: "Save plan",
        fields: [{ id: "name", label: "Name", placeholder: "for example: Christmas", value: "" }],
        save: (values) => {
          if (!values.name) return "Give the plan a name.";
          settings.planner_scenarios = [...(settings.planner_scenarios || []), { name: values.name, purchases: whatIfPurchases.map((purchase) => ({ ...purchase })), overtime: plannedOvertime.map((entry) => ({ ...entry })) }];
          saveSettings(settings);
        },
      }, () => { redraw(); showToast("Plan saved."); });
    }
  },
  onHold: (row, settings, redraw) => {
    const position = Number(row.dataset.planPosition);
    const plan = settings.planner_scenarios[position];
    openSetupItemSheet({
      title: "Rename or delete plan", icon: "&#128450;&#65039;", accent: "#f472b6",
      fields: [{ id: "name", label: "Name (empty deletes the plan)", value: plan.name }],
      save: (values) => {
        if (values.name) plan.name = values.name; else settings.planner_scenarios.splice(position, 1);
        saveSettings(settings);
      },
    }, () => { redraw(); showToast("Plans updated."); });
  },
  holdSelector: "[data-plan-position]",
};

// ---- 7. Save up for it ----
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

// ---- 8. Pay a card early to close under your goal ----
function cardPayEarlyRows(settings) {
  return plannerCards(settings).map(([key, card]) => {
    const target = cardTargetFor(settings, key);
    return { key, card, target, plan: cardUtilizationPlan(settings, key, target.percent) };
  });
}

const payEarlyTool = {
  key: "payearly", name: "Pay a card early", icon: "&#127919;", color: "#fb923c",
  blurb: "What to pay before each card closes so the statement lands under your goal.",
  teaser: (settings) => {
    const needing = cardPayEarlyRows(settings).filter((row) => row.plan.payDownNeeded > 0);
    return needing.length ? `Pay <b>${plannerDollars(needing[0].plan.payDownNeeded)}</b> on ${escapeHtml(needing[0].card.display_name)}` : "All cards <b>under goal</b> &#10003;";
  },
  result: (settings) => {
    const rows = cardPayEarlyRows(settings).map(({ card, target, plan }) => {
      const payBy = addDays(plan.closeDate, -1);
      const fill = Math.min(100, (plan.projectedStatement / Math.max(plan.targetAmount, plan.projectedStatement, 1)) * 100);
      return `<div class="tool-card-timing"><div class="tool-row-head"><b>${escapeHtml(card.display_name)}</b><span class="tool-pill ${plan.payDownNeeded > 0 ? "is-bad" : "is-good"}">${plan.payDownNeeded > 0 ? `pay ${plannerDollars(plan.payDownNeeded)} by ${plannerDay(payBy)}` : `${plannerDollars(plan.spendRoom)} room`}</span></div>
        <div class="timing-track tool-goal-track"><i class="${plan.payDownNeeded > 0 ? "is-bad" : ""}" style="width:${fill}%"></i></div>
        <div class="small">${plannerDollars(plan.projectedStatement)} at close ${plannerDay(plan.closeDate)} &middot; goal ${plannerDollars(plan.targetAmount)} (${Math.round(target.percent * 10) / 10}%)</div></div>`;
    }).join("");
    return rows || plannerEmpty("Add a card with a limit and close day in Set up.");
  },
};

// ---- 9. Extra on a loan ----
const loanExtraTool = {
  key: "loanextra", name: "Extra on a loan", icon: "&#128663;", color: "#60a5fa",
  blurb: "Add a little each month and see how much sooner it is paid off.",
  teaser: (settings) => {
    const loan = loansOf(settings)[0];
    if (!loan) return "No loans set up";
    const { status } = loanStatusNow(loan);
    const sooner = loanPayoffPlan(loan, status.balance, status.dueCount).paymentsLeft - loanPayoffPlan(loan, status.balance, status.dueCount, 0, 100).paymentsLeft;
    return `+$100/mo = <b>${sooner} mo sooner</b>`;
  },
  startState: () => ({ loan: "0", extra: 100 }),
  controls: (settings, state) => {
    const loans = loansOf(settings);
    return `${loans.length > 1 ? plannerChips("loan", loans.map((loan, position) => [String(position), escapeHtml(loan.name || "Loan")]), state.loan) : ""}
      ${plannerMoneyBox("extra", "Extra each month", state.extra)}${plannerChips("extra", [[25, "$25"], [50, "$50"], [100, "$100"], [200, "$200"], [500, "$500"]], state.extra)}`;
  },
  result: (settings, state) => {
    const loan = loansOf(settings)[Number(state.loan)];
    if (!loan) return plannerEmpty("Add a loan on the Loans tab.");
    const { status } = loanStatusNow(loan);
    const now = loanPayoffPlan(loan, status.balance, status.dueCount);
    const withExtra = loanPayoffPlan(loan, status.balance, status.dueCount, 0, state.extra || 0);
    if (now.paymentsLeft === 0) return plannerEmpty("This loan is paid off.");
    const sooner = now.paymentsLeft - withExtra.paymentsLeft;
    return `<div class="tool-hero"><div class="tool-hero-big positive">${sooner} <em>month${sooner === 1 ? "" : "s"} sooner</em></div><div class="small">${plannerDollars(roundPlannerMoney(now.interestRemaining - withExtra.interestRemaining))} less interest</div></div>
      <div class="tool-stats"><div><span>Paid off now</span><b>${monthAndYear(now.payoffDate)}</b></div><div><span>With extra</span><b>${monthAndYear(withExtra.payoffDate)}</b></div><div><span>Owed now</span><b>${plannerDollars(status.balance)}</b></div></div>`;
  },
};

// ---- 10. Cut subscriptions ----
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

// ---- 11. Keep or cancel a card (annual fee vs what you get back) ----
function cardsWithFees(settings) {
  return (settings.annual_card_fees || []).filter((fee) => fee.amount > 0 && settings.credit_cards[fee.card]).map((fee) => {
    const values = (settings.card_value || {})[fee.card] || {};
    const creditsUsed = (settings.card_benefits || []).filter((benefit) => benefit.card === fee.card).reduce((sum, benefit) => sum + (benefit.used || 0), 0);
    return { fee, card: settings.credit_cards[fee.card], values, creditsUsed, worth: cardWorth(fee.amount, creditsUsed, values.points_per_year, values.cents_per_point ?? 1) };
  });
}

const cardWorthTool = {
  key: "cardworth", name: "Keep or cancel a card", icon: "&#9878;&#65039;", color: "#e6b85c",
  blurb: "Credits you used plus points you earn in a year, against the annual fee. Tap a card to set its points.",
  teaser: (settings) => {
    const cards = cardsWithFees(settings);
    const losing = cards.filter((entry) => entry.worth.net < 0).length;
    return cards.length ? (losing ? `<b>${losing}</b> card${losing === 1 ? "" : "s"} not paying off` : "Every fee <b>pays off</b>") : "No annual fees set";
  },
  result: (settings) => {
    const rows = cardsWithFees(settings).map(({ fee, card, values, creditsUsed, worth }) => {
      const scale = Math.max(fee.amount, worth.value, 1);
      return `<button class="tool-card-timing tool-card-button" data-card-worth="${fee.card}"><div class="tool-row-head"><b>${escapeHtml(card.display_name)}</b><span class="tool-pill ${worth.net >= 0 ? "is-good" : "is-bad"}">${worth.net >= 0 ? `worth it +${plannerDollars(worth.net)}` : `losing ${plannerDollars(-worth.net)}`}</span></div>
        <div class="worth-line"><span>You get</span><div class="timing-track"><i class="is-good" style="width:${(worth.value / scale) * 100}%"></i></div><b>${plannerDollars(worth.value)}</b></div>
        <div class="worth-line"><span>Fee</span><div class="timing-track"><i class="is-fee" style="width:${(fee.amount / scale) * 100}%"></i></div><b>${plannerDollars(fee.amount)}</b></div>
        <div class="small">${plannerDollars(creditsUsed)} credits used &middot; ${values.points_per_year ? `${Number(values.points_per_year).toLocaleString("en-US")} pts a year at ${values.cents_per_point ?? 1}&cent;` : "tap to add the points you earn a year"}</div></button>`;
    }).join("");
    return rows || plannerEmpty("Add annual fees on the Cards tab (hold a card's bottom line).");
  },
  onTap: (event, settings, state, redraw) => {
    const row = event.target.closest("[data-card-worth]");
    if (!row) return;
    const cardKey = row.dataset.cardWorth;
    const values = (settings.card_value || {})[cardKey] || {};
    openSetupItemSheet({
      title: `${settings.credit_cards[cardKey].display_name} value`, icon: "&#9878;&#65039;", accent: "#e6b85c", saveLabel: "Save",
      fields: [{ id: "points", label: "Points you earn in a year", isMoney: true, placeholder: "for example 30000", value: values.points_per_year ?? "" },
        { id: "cents", label: "What a point is worth (cents)", isMoney: true, placeholder: "1", value: values.cents_per_point ?? "" }],
      save: (typed) => {
        settings.card_value = { ...(settings.card_value || {}), [cardKey]: { points_per_year: typed.points > 0 ? typed.points : 0, cents_per_point: typed.cents > 0 ? typed.cents : 1 } };
        saveSettings(settings);
      },
    }, () => { redraw(); showToast("Card value saved."); });
  },
};

// ---- 12. Time off and a trip ----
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

const PLANNER_TOOLS = [whichCardTool, bestDayTool, workHoursTool, overtimeMathTool, savedPlansTool, saveUpTool, payEarlyTool, loanExtraTool, cutSubscriptionsTool, cardWorthTool, timeOffTool];

// Tool tiles live in #planner-blocks next to the two big tools, each in its own wrapper, so Customize Planner can move or hide them.
for (const tool of PLANNER_TOOLS) {
  PLANNER_BLOCK_NAMES[tool.key] = tool.name;
  PLANNER_BLOCK_LOOKS[tool.key] = [tool.icon, tool.color];
  const wrapper = document.createElement("div");
  wrapper.dataset.plannerBlock = tool.key;
  wrapper.className = "planner-tile-slot";
  document.getElementById("planner-blocks").appendChild(wrapper);
}

function showPlannerTools(settings) {
  for (const tool of PLANNER_TOOLS) {
    let teaser = "";
    try { teaser = tool.teaser(settings); } catch (error) { teaser = "Tap to open"; }
    document.querySelector(`[data-planner-block="${tool.key}"]`).innerHTML = `<button class="planner-tile" data-open-tool="${tool.key}" style="--tool-color:${tool.color}"><span class="planner-tile-icon">${tool.icon}</span><b>${tool.name}</b><span class="planner-tile-teaser">${teaser}</span></button>`;
  }
}

document.addEventListener("click", (event) => {
  const tile = event.target.closest("[data-open-tool]");
  if (!tile) return;
  const tool = PLANNER_TOOLS.find((entry) => entry.key === tile.dataset.openTool);
  openPlannerToolSheet(tool, loadSettings());
});

// Hold a row inside a tool sheet (saved plans) to rename or delete it.
document.addEventListener("touchstart", (event) => {
  const sheet = event.target.closest(".tool-sheet");
  if (!sheet) return;
  const tool = PLANNER_TOOLS.find((entry) => entry.holdSelector && event.target.closest(entry.holdSelector));
  if (!tool) return;
  const row = event.target.closest(tool.holdSelector);
  const start = event.touches[0];
  const cancel = () => { clearTimeout(timer); sheet.removeEventListener("touchmove", onMove); sheet.removeEventListener("touchend", cancel); };
  const onMove = (moveEvent) => { if (Math.abs(moveEvent.touches[0].clientX - start.clientX) + Math.abs(moveEvent.touches[0].clientY - start.clientY) > 10) cancel(); };
  const timer = setTimeout(() => {
    cancel();
    longPressFired = true; // the tap that ends the hold must not close the new sheet
    const redraw = () => { sheet.querySelector(".tool-result").innerHTML = tool.result(loadSettings(), {}); };
    tool.onHold(row, loadSettings(), redraw);
  }, LONG_PRESS_MS);
  sheet.addEventListener("touchmove", onMove, { passive: true });
  sheet.addEventListener("touchend", cancel, { passive: true });
}, { passive: true });
