// Goals tab (savings goals) and Track tab (net worth history, credit score log, monthly recap).

function showGoalsPage(settings) {
  showWishlist(settings);
  const savingsBalance = settings.starting_balances.savings_balance;
  const goals = goalsWithSaved(settings.savings_goals, savingsBalance);
  const followsSavings = goals.some((goal) => goal.tracks_savings);
  // A goal that follows savings holds the whole balance, so nothing is left unassigned.
  const setAside = followsSavings ? savingsBalance : goals.reduce((sum, goal) => sum + goal.saved, 0);
  const notAssigned = followsSavings ? 0 : Math.round((savingsBalance - setAside) * 100) / 100;
  const setAsideShare = savingsBalance > 0 ? Math.max(0, Math.min(100, Math.round((setAside / savingsBalance) * 100))) : 0;
  const tiles = goals.map((goal, position) => {
    const { percent, remaining } = goalProgress(goal);
    const savedText = goal.tracks_savings ? formatMoney(goal.saved) : editableNumber(`savings_goals.${position}.saved`, goal.name + ": saved so far ($)", goal.saved, true);
    return `<div class="tile goal-tile" data-item-hold="goal:${position}"><div class="tile-row"><b class="goal-name">${escapeHtml(goal.name)}</b><span class="goal-percent">${percent}%</span>
        <button class="remove-link" data-remove-goal="${position}">remove</button></div>
      <div class="goal-amounts"><span class="goal-saved">${savedText}</span>
        <span class="small">of ${editableNumber(`savings_goals.${position}.target`, goal.name + ": goal amount ($)", goal.target, true)}</span></div>
      <div class="bar goal-bar"><div class="bar-fill" style="width:${percent}%"></div></div>
      <div class="tile-row small"><span>${percent}% there, ${formatMoney(remaining)} to go</span>
        <button class="goal-mode" data-toggle-goal-tracking="${position}">${goal.tracks_savings ? "Follows my savings" : "Separate tally"}</button></div></div>`;
  }).join("");
  document.getElementById("goals-list").innerHTML = `<h2>Savings goals</h2>
    <div class="tile savings-hero"><div class="small">In savings</div><div class="huge-number">${formatMoney(savingsBalance)}</div>
      <div class="payer-bar"><div class="seg" style="width:${setAsideShare}%;background:var(--accent)"></div></div>
      <div class="tile-row small"><span><span class="dot" style="background:var(--accent)"></span>Set aside for goals</span><span>${formatMoney(setAside)}</span></div>
      <div class="tile-row small"><span><span class="dot" style="background:var(--bar-track)"></span>Not assigned to a goal</span><span class="${notAssigned < 0 ? "negative" : ""}">${formatMoney(notAssigned)}</span></div>
      ${notAssigned < 0 ? `<div class="small negative">Your goals add up to more than what is in savings.</div>` : ""}</div>
    ${tiles || `<div class="tile small">No goals yet.</div>`}
    <button id="add-goal-button" class="add-dashed">+ Add goal</button>`;
  showExpectedMoney(settings);
  showGoalDatePlanner(settings);
  showWhatIfSaving(settings);
}

// One row per listed amount that counts (green = reaches savings, red = leaves), plus a note for any that do not count.
function expectedMoneyRows(expected) {
  const row = (item, isOut) => `<div class="tile-row small"><span>${escapeHtml(item.label || (isOut ? "Money going out" : "Money coming in"))}, ${formatDate(item.date)}</span><span class="${isOut ? "negative" : "positive"}">${isOut ? "-" : "+"}${formatMoney(item.amount)}</span></div>`;
  const skippedNote = expected.skipped.length
    ? `<div class="small warning">Not counted: ${expected.skipped.map((item) => `${escapeHtml(item.label || "an item")} (${item.reason})`).join(", ")}.</div>` : "";
  return expected.inItems.map((item) => row(item, false)).join("") + expected.outItems.map((item) => row(item, true)).join("") + skippedNote;
}

// "If I save $X a week for N weeks, what will savings be?" Counts the money you listed as coming in.
function showWhatIfSaving(settings) {
  const weeklyBox = document.getElementById("plan-weekly-amount");
  const resultBox = document.getElementById("plan-what-if-result");
  const weeklyAmount = parseFloat(weeklyBox.value) || 0;
  const endDate = document.getElementById("plan-end-date").value;
  if (weeklyAmount <= 0 || !endDate) { resultBox.innerHTML = ""; return; }
  const goal = goalsWithSaved(settings.savings_goals, settings.starting_balances.savings_balance)[document.getElementById("goal-plan-goal").value];
  const result = savingsUntilDate(settings.starting_balances.savings_balance, weeklyAmount, endDate, todayText(), settings.expected_money, goal);
  if (!result) { resultBox.innerHTML = `<div class="tile warning">Pick a date after today.</div>`; return; }
  const weeks = result.weeks;
  resultBox.innerHTML = `<div class="tile result-hero"><div class="small">By ${formatDate(result.endDate)} &middot; ${weeks} week${weeks === 1 ? "" : "s"}, savings would be</div>
    <div class="big-number">${formatMoney(result.finalBalance)}</div>
    ${goal && result.goalPercent !== null ? `<div class="result-goal"><div class="bar goal-bar"><div class="bar-fill" style="width:${Math.min(100, result.goalPercent)}%"></div></div><div class="small">${result.goalPercent}% of ${escapeHtml(goal.name)}</div></div>` : ""}
    <div class="result-rows"><div class="tile-row small"><span>Savings today</span><span>${formatMoney(settings.starting_balances.savings_balance)}</span></div>
    <div class="tile-row small"><span>${formatMoney(weeklyAmount)} x ${weeks} weeks</span><span class="positive">+${formatMoney(result.fromSaving)}</span></div>
    ${expectedMoneyRows(result.expected)}</div></div>`;
}

// The list of money you know is coming in (goes to savings) or going out (leaves checking).
function showExpectedMoney(settings) {
  const items = (settings.expected_money || []).map((item, position) => ({ ...item, position })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const rows = items.map((item) => {
    const isOut = item.kind === "out";
    return `<div class="tile expected-tile ${isOut ? "expected-out" : "expected-in"}" data-item-hold="expected:${item.position}"><span class="timeline-icon ${isOut ? "timeline-out" : "timeline-in"}">${isOut ? "&#8595;" : "&#8593;"}</span>
      <div class="expected-body"><b>${escapeHtml(item.label || (isOut ? "Money going out" : "Money coming in"))}</b>
        <div class="small">${formatDate(item.date)}${isOut ? " (out of checking)" : " (into savings)"}${item.date <= todayText() ? " - date has passed, not counted" : ""}</div></div>
      <b class="${isOut ? "negative" : "positive"}">${isOut ? "-" : "+"}${formatMoney(item.amount)}</b>
      <button class="remove-link" data-remove-expected="${item.position}">remove</button></div>`;
  }).join("");
  document.getElementById("expected-money-list").innerHTML = `${rows || `<div class="tile small">Nothing listed. Add a bonus, gift, tuition or any amount with a known date.</div>`}
    <div class="expected-buttons"><button id="add-expected-in-button">Add money coming in</button><button id="add-expected-out-button">Add money going out</button></div>`;
}

for (const inputId of ["plan-weekly-amount", "plan-end-date"]) {
  document.getElementById(inputId).addEventListener("input", () => {
    const settings = loadSettings();
    if (settings) showWhatIfSaving(settings);
  });
}

// "What if I want it done by this date?" Picks a goal and a date, shows the weekly amount.
function showGoalDatePlanner(settings) {
  const goalMenu = document.getElementById("goal-plan-goal");
  const previousChoice = goalMenu.value;
  goalMenu.innerHTML = settings.savings_goals.map((goal, position) => `<option value="${position}">${escapeHtml(goal.name)}</option>`).join("");
  if (previousChoice && goalMenu.options[previousChoice]) goalMenu.value = previousChoice;
  const resultBox = document.getElementById("goal-plan-result");
  const goal = goalsWithSaved(settings.savings_goals, settings.starting_balances.savings_balance)[goalMenu.value];
  const targetDate = document.getElementById("goal-plan-date").value;
  if (!goal) { resultBox.innerHTML = `<div class="small">Add a goal first.</div>`; return; }
  if (!targetDate) { resultBox.innerHTML = ""; return; }
  const plan = weeklySavingsNeeded(goal, todayText(), targetDate, settings.expected_money);
  if (!plan) { resultBox.innerHTML = `<div class="tile warning">Pick a date after today.</div>`; return; }
  const paycheck = settings.paycheck.usual_take_home_amount;
  const percentOfPaycheck = Math.round(((plan.perWeek * 52) / paychecksPerYear(settings.paycheck) / paycheck) * 100);
  const expectedLines = expectedMoneyRows(plan.expected);
  const hasListedMoney = plan.expected.inItems.length + plan.expected.outItems.length > 0;
  resultBox.innerHTML = plan.remaining === 0
    ? `<div class="tile result-hero"><b>${escapeHtml(goal.name)} ${hasListedMoney ? "is covered by the money you listed. Nothing to save each week." : "is already fully funded."}</b>${expectedLines}</div>`
    : `<div class="tile result-hero"><div class="small">To finish ${escapeHtml(goal.name)} by ${formatDate(targetDate)}, save</div>
      <div class="big-number">${formatMoney(plan.perWeek)}<span class="per-week"> a week</span></div>
      <div class="result-stats"><div><b>${formatMoney(plan.perMonth)}</b><span class="small">per month</span></div><div><b>${plan.weeksLeft}</b><span class="small">weeks left</span></div><div><b>${percentOfPaycheck}%</b><span class="small">of a ${formatMoney(paycheck)} check</span></div></div>
      <div class="result-rows"><div class="tile-row small"><span>Left to reach the goal</span><span>${formatMoney(plan.remainingBeforeExpected)}</span></div>${expectedLines}
      <div class="tile-row small"><span>To save</span><span>${formatMoney(plan.remaining)}</span></div></div></div>`;
}

for (const inputId of ["goal-plan-goal", "goal-plan-date"]) {
  document.getElementById(inputId).addEventListener("input", () => { const settings = loadSettings(); if (settings) { showGoalDatePlanner(settings); showWhatIfSaving(settings); } });
}

function netWorthSparkline(history) {
  if (history.length < 2) return "";
  const values = history.map((entry) => entry.net_worth);
  const low = Math.min(...values);
  const spread = Math.max(...values) - low || 1;
  const points = values.map((value, position) => `${(position / (values.length - 1)) * 300},${56 - ((value - low) / spread) * 52}`).join(" ");
  return `<svg class="net-spark" viewBox="0 0 300 60" width="100%" height="70" preserveAspectRatio="none"><defs><linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity="0.35"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs><polygon points="0,60 ${points} 300,60" fill="url(#spark-fill)"/><polyline points="${points}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

function changeText(change, isMoney) {
  if (change === null) return "";
  const shown = isMoney ? formatMoney(Math.abs(change)) : Math.abs(change);
  return `<span class="${change < 0 ? "negative" : "positive"}">${change < 0 ? "-" : "+"}${shown}</span>`;
}

function historyRows(entries, valueKey, listName, isMoney, labelFor) {
  return entriesWithChange(entries, valueKey).map((entry) => {
    const position = entries.findIndex((original) => original.date === entry.date);
    return `<div class="tile-row small"><span>${formatDate(entry.date)}${labelFor(entry)}</span>
      <span>${isMoney ? formatMoney(entry[valueKey]) : entry[valueKey]} ${changeText(entry.change, isMoney)}
      <button class="remove-link" data-remove-entry="${listName}:${position}">x</button></span></div>`;
  }).join("");
}

// The latest credit score on Home. Tap the number to log a new one; open the tile for one entry per month (the last log of that month).
// Home credit score tile: the score in its band's color, a small 300-850 gauge, and the change since the month before.
// Hold the tile to log or fix a score; tap it to open the month-by-month history.
function showCreditScoreTile(settings) {
  const scores = settings.credit_scores;
  const latest = [...scores].sort((a, b) => (a.date < b.date ? -1 : 1)).pop();
  const bandOf = (score) => score >= 800 ? ["Excellent", "var(--good)"] : score >= 740 ? ["Very good", "var(--good)"] : score >= 670 ? ["Good", "var(--warning)"] : score >= 580 ? ["Fair", "#fb923c"] : ["Poor", "var(--bad)"];
  const lastLogOfMonth = {};
  for (const entry of [...scores].sort((a, b) => (a.date < b.date ? -1 : 1))) lastLogOfMonth[entry.date.slice(0, 7)] = entry;
  const months = Object.keys(lastLogOfMonth).sort().reverse();
  const tile = document.getElementById("credit-score-tile");
  if (!latest) {
    tile.innerHTML = `<div class="tile score-card score-empty" data-item-hold="score:new"><div class="small">Credit score</div><b class="score-empty-text">Hold to log your score</b></div>`;
    return;
  }
  const [bandName, bandColor] = bandOf(latest.score);
  const previousMonth = lastLogOfMonth[months[1]];
  const change = previousMonth ? latest.score - previousMonth.score : null;
  const changeLine = change === null ? "" : change === 0 ? ""
    : `<span class="score-change ${change > 0 ? "change-up" : "change-down"}">${change > 0 ? "\u25b2" : "\u25bc"} ${Math.abs(change)} since ${shortMonthName(previousMonth.date)}</span>`;
  const gaugeShare = Math.max(0, Math.min(100, ((latest.score - 300) / 550) * 100));
  const monthRows = months.map((month, position) => {
    const entry = lastLogOfMonth[month];
    const earlier = lastLogOfMonth[months[position + 1]];
    const monthName = new Date(month + "-15T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
    return `<div class="tile-row small"><span>${monthName}${entry.source ? ` \u00b7 ${escapeHtml(entry.source)}` : ""}</span><span><b>${entry.score}</b> ${earlier && entry.score !== earlier.score ? changeText(entry.score - earlier.score, false) : ""}</span></div>`;
  }).join("");
  tile.innerHTML = `<details class="tile score-card" data-item-hold="score:latest" style="--score-color:${bandColor}"><summary>
    <div class="score-left"><div class="small">Credit score</div>
      <div class="score-big">${latest.score}<span class="score-band">${bandName}</span></div>
      <div class="small">${latest.source ? escapeHtml(latest.source) + " \u00b7 " : ""}${formatDate(latest.date)}</div>${changeLine}</div>
    <svg class="score-gauge" viewBox="0 0 80 46" aria-hidden="true"><path d="M 7 41 A 33 33 0 0 1 73 41" class="score-gauge-track" pathLength="100"/>
      <path d="M 7 41 A 33 33 0 0 1 73 41" class="score-gauge-fill" pathLength="100" style="stroke-dasharray:${gaugeShare.toFixed(1)} 100"/>
      <text x="40" y="40" text-anchor="middle" class="score-gauge-text">of 850</text></svg></summary>
    <div class="score-history">${monthRows}<div class="small score-hint">Hold to log a new score or fix this one.</div></div></details>`;
}

function shortMonthName(dateText) {
  return new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { month: "short" });
}

// Where people usually get a score: the two scoring models, the three credit bureaus, and the most used free apps.
const CREDIT_SCORE_SOURCES = ["FICO", "VantageScore", "Experian", "Equifax", "TransUnion", "Credit Karma", "Chase Credit Journey", "Capital One CreditWise"];
function sameSourceName(first, second) {
  const simplified = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, "");
  return simplified(first) === simplified(second);
}

// Log a score, or fix the one on a given date (one score per date). Same sheet style as the other edits.
function openScoreSheet() {
  const settings = loadSettings();
  const latest = [...settings.credit_scores].sort((a, b) => (a.date < b.date ? -1 : 1)).pop();
  // Preset sources as buttons; names already in your history are added once, so "Vantage Score" and "VantageScore" are one button.
  const sources = [];
  for (const source of [...CREDIT_SCORE_SOURCES, ...settings.credit_scores.map((entry) => entry.source).filter(Boolean)]) {
    if (!sources.some((existing) => sameSourceName(existing, source))) sources.push(source);
  }
  const latestSource = latest && latest.source ? sources.find((source) => sameSourceName(source, latest.source)) : "FICO";
  openSetupItemSheet({
    title: "Credit score", icon: "&#128200;", accent: "#4ade80", saveLabel: "Save score",
    fields: [{ id: "score", label: "Score (300 to 850)", isMoney: true, placeholder: "760", value: latest ? latest.score : "" },
      { id: "source", label: "From", chips: sources.map((source) => [source, source, "var(--good)"]), value: latestSource },
      { id: "otherSource", label: "Or type another (optional)", placeholder: "for example: Discover", value: "" },
      { id: "date", label: "Date", type: "date", value: todayText() }],
    save: (values) => {
      if (!(values.score >= 300 && values.score <= 850)) return "Type a score from 300 to 850.";
      if (!values.date) return "Pick a date.";
      const typedSource = values.otherSource.trim();
      const source = typedSource ? (CREDIT_SCORE_SOURCES.find((preset) => sameSourceName(preset, typedSource)) || typedSource) : values.source;
      settings.credit_scores = addEntryForDate(settings.credit_scores, { date: values.date, score: Math.round(values.score), source });
    },
  }, () => saveAndRefresh(settings));
}

const URGENCY_WORDS = { overdue: "overdue", soon: "due soon", upcoming: "coming up", later: "later", none: "no date" };

// One task tile (Calendar tab): tick it off, tap the date to change it, hold to edit, swipe to delete.
function todoTileHtml(item, today = todayText()) {
  const { level, daysLeft } = item.done ? { level: "done", daysLeft: null } : dueUrgency(item.due_date, today);
  const when = item.done ? "" : daysLeft === null ? "" : daysLeft < 0 ? `${-daysLeft}d late` : daysLeft === 0 ? "Today" : daysLeft === 1 ? "Tomorrow" : daysLeft <= 7 ? `${daysLeft} days` : shortMonthDay(item.due_date);
  return `<div class="todo-tile todo-row swipe-item todo-${level}" data-item-hold="todo:${item.position}">
      <button class="todo-check ${item.done ? "is-done" : ""}" data-toggle-todo="${item.position}" aria-label="${item.done ? "Mark not done" : "Mark done"}"><span>&#10003;</span></button>
      <div class="todo-body"><b class="todo-name ${item.done ? "todo-finished" : ""}">${escapeHtml(item.name)}</b>
        <span class="todo-date" data-todo-date="${item.position}">${item.due_date ? formatDate(item.due_date) : "Add a date"}</span></div>
      ${when ? `<span class="todo-when">${when}</span>` : ""}
      <button class="remove-link" data-remove-todo="${item.position}">remove</button></div>`;
}

// The task list under the calendar: one short colour key line, open tasks in one card, a folded Done list and + Add task.
// A finished task stays in Done for 24 hours, then clears. Tasks finished before this rule get their clock started on first sight.
function clearOldDoneTasks(settings) {
  const items = settings.todo_items || [];
  const now = Date.now();
  let changed = false;
  for (const item of items) if (item.done && !item.done_ms) { item.done_ms = now; changed = true; }
  const kept = items.filter((item) => !(item.done && now - item.done_ms >= 24 * 3600 * 1000));
  if (kept.length !== items.length) { settings.todo_items = kept; changed = true; }
  if (changed) saveSettings(settings);
}

function todoListBlocksHtml(settings, selectedDate) {
  clearOldDoneTasks(settings);
  const today = todayText();
  const counts = { soon: 0, upcoming: 0, later: 0, none: 0 };
  const items = sortedTodoItems(settings.todo_items);
  for (const item of items.filter((entry) => !entry.done)) {
    const level = dueUrgency(item.due_date, today).level;
    counts[level === "overdue" ? "soon" : level] += 1;
  }
  const openRows = items.filter((item) => !item.done).map((item) => todoTileHtml(item, today)).join("");
  const doneItems = items.filter((item) => item.done);
  const openCount = items.length - doneItems.length;
  const keyChip = (level, count, label) => `<span class="todo-key-chip todo-${level}${count ? "" : " is-zero"}"><i></i>${label} <b>${count}</b></span>`;
  return `<div class="todo-key" data-page-block="key">${keyChip("soon", counts.soon, "This week")}${keyChip("upcoming", counts.upcoming, "This month")}${keyChip("later", counts.later, "Later")}${counts.none ? keyChip("none", counts.none, "No date") : ""}</div>
    <div data-page-block="list"><div class="todo-head"><h2>Tasks</h2><span class="todo-count">${openCount ? `${openCount} open` : "All clear &#10024;"}</span></div>
    ${openRows ? `<div class="todo-group">${openRows}</div>` : `<div class="tile small todo-empty">Nothing to do. Add something below.</div>`}
    ${doneItems.length ? `<details class="todo-done-list"${todoDoneOpen ? " open" : ""}><summary>Done <b>${doneItems.length}</b></summary><div class="todo-group">${doneItems.map((item) => todoTileHtml(item, today)).join("")}</div></details>` : ""}
    <button class="add-dashed" data-add-task="">+ Add task</button></div>`;
}
let todoDoneOpen = false; // the Done list stays open or closed while you use the page
document.addEventListener("toggle", (event) => { if (event.target.classList && event.target.classList.contains("todo-done-list")) todoDoneOpen = event.target.open; }, true);

// Opens the phone's own calendar picker. Resolves to "YYYY-MM-DD", null (clear the date), or undefined (cancelled).
function askForDate(question, currentDate) {
  return new Promise((resolve) => {
    const cover = document.createElement("div");
    cover.className = "date-cover";
    cover.innerHTML = `<div class="date-box"><div class="date-question"></div>
      <input type="date" class="date-input">
      <div class="date-buttons"><button data-date-cancel>Cancel</button><button data-date-clear>No date</button><button data-date-ok class="primary">Set</button></div></div>`;
    cover.querySelector(".date-question").textContent = question;
    const input = cover.querySelector(".date-input");
    input.value = currentDate || "";
    const finish = (value) => { cover.remove(); resolve(value); };
    cover.addEventListener("click", (event) => {
      if (event.target === cover || event.target.hasAttribute("data-date-cancel")) finish(undefined);
      else if (event.target.hasAttribute("data-date-clear")) finish(null);
      else if (event.target.hasAttribute("data-date-ok")) finish(input.value || undefined);
    });
    document.body.appendChild(cover);
  });
}

// A pop-up with a question and buttons whose labels say what they do. Resolves with the chosen value (or undefined if dismissed).
// headerAction (optional): { label, value } shown as a pill beside the question; tapping it resolves with its value.
function askChoice(question, choices, extraClass = "", headerAction = null) {
  return new Promise((resolve) => {
    const cover = document.createElement("div");
    cover.className = "date-cover " + extraClass;
    const actionButton = headerAction ? `<button class="sheet-header-action" data-header-action>${headerAction.label}</button>` : "";
    cover.innerHTML = `<div class="date-box"><div class="sheet-title-row"><div class="date-question"></div>${actionButton}</div><div class="choice-list">${choices.map((choice, position) =>
      `<button class="choice-button${choice.current ? " is-current" : ""}${choice.wide ? " is-wide" : ""}" data-choice="${position}" style="${choice.color ? `--dot:${choice.color};` : ""}${choice.tint ? `--tint:${choice.tint};` : ""}">${choice.color ? '<i class="choice-dot"></i>' : ""}${choice.icon ? `<i class="choice-icon" style="--tint:${choice.tint || "var(--accent)"}">${choice.icon}</i><span class="choice-text"><b>${escapeHtml(choice.title)}</b><span class="small">${escapeHtml(choice.detail)}</span></span>` : `<b>${escapeHtml(choice.title)}</b><span class="small">${escapeHtml(choice.detail)}</span>`}</button>`).join("")}</div></div>`;
    cover.querySelector(".date-question").textContent = question;
    cover.addEventListener("click", (event) => {
      if (event.target.closest("[data-header-action]")) { cover.remove(); resolve(headerAction.value); return; }
      const button = event.target.closest("[data-choice]");
      if (button) { cover.remove(); resolve(choices[Number(button.dataset.choice)].value); }
      else if (event.target === cover) { cover.remove(); resolve(undefined); }
    });
    document.body.appendChild(cover);
  });
}

function showTrackingPages(settings) {
  showCalendarPage(settings);
  showGoalsPage(settings);
  showCreditScoreTile(settings);
}

// Ticking a task off: the circle fills and the name is struck through first, then the task moves to done.
document.addEventListener("click", (event) => {
  const checkButton = event.target.closest(".todo-check");
  if (!checkButton || checkButton.classList.contains("is-done") || checkButton.dataset.ticked) return;
  event.stopPropagation();
  checkButton.dataset.ticked = "yes";
  checkButton.closest(".todo-tile").classList.add("todo-ticking");
  setTimeout(() => checkButton.click(), 380);
}, true);

document.addEventListener("click", async (event) => {
  const settings = loadSettings();
  if (!settings) return;
  if (event.target.id === "add-expected-in-button" || event.target.id === "add-expected-out-button") {
    const kind = event.target.id === "add-expected-out-button" ? "out" : "in";
    const date = await askForDate(kind === "out" ? "Date the money leaves?" : "Date the money arrives?", "");
    if (!date) return;
    const amount = parseFloat(prompt("Amount ($)"));
    if (!amount || amount <= 0) return;
    const label = prompt(kind === "out" ? "What is it for? (for example: tuition)" : "What is it? (for example: bonus)") || "";
    settings.expected_money = [...(settings.expected_money || []), { date, amount, kind, label }];
  } else if (event.target.closest("[data-remove-expected]")) {
    if (!confirm("Remove this item?")) return;
    settings.expected_money.splice(Number(event.target.closest("[data-remove-expected]").dataset.removeExpected), 1);
  } else if (event.target.id === "add-goal-button") {
    const name = prompt("Goal name (for example: Emergency fund)");
    if (!name) return;
    const target = parseFloat(prompt("Goal amount ($)"));
    if (!target || target <= 0) return;
    const tally = await askChoice("How should this goal count what you've saved?", [
      { title: "Follow my savings account", detail: "Saved amount always equals your savings balance", value: "follow" },
      { title: "Keep its own tally", detail: "You type in how much is saved toward it", value: "separate" },
    ]);
    if (!tally) return;
    if (tally === "follow") {
      settings.savings_goals.push({ name, target, saved: settings.starting_balances.savings_balance, tracks_savings: true });
    } else {
      const saved = parseFloat(prompt("Already saved toward it ($)", "0")) || 0;
      settings.savings_goals.push({ name, target, saved });
    }
  } else if (event.target.id === "add-todo-button") {
    const name = prompt("What do you need to do?");
    if (!name) return;
    const dueDate = await askForDate("Due date?", "");
    settings.todo_items.push({ name, due_date: dueDate === undefined ? null : dueDate, done: false });
  } else if (event.target.closest("[data-todo-date]")) {
    const item = settings.todo_items[Number(event.target.closest("[data-todo-date]").dataset.todoDate)];
    const newDate = await askForDate(`Due date for "${item.name}"?`, item.due_date);
    if (newDate === undefined) return;
    item.due_date = newDate;
  } else if (event.target.closest("[data-toggle-todo]")) {
    const item = settings.todo_items[Number(event.target.closest("[data-toggle-todo]").dataset.toggleTodo)];
    item.done = !item.done;
    if (item.done) item.done_ms = Date.now(); else delete item.done_ms;
  } else if (event.target.closest("[data-remove-todo]")) {
    if (!confirm("Remove this item?")) return;
    settings.todo_items.splice(Number(event.target.closest("[data-remove-todo]").dataset.removeTodo), 1);
  } else if (event.target.closest("[data-toggle-goal-tracking]")) {
    const goal = settings.savings_goals[Number(event.target.closest("[data-toggle-goal-tracking]").dataset.toggleGoalTracking)];
    // Switching to a separate tally keeps today's amount, so the number does not jump.
    if (goal.tracks_savings) { goal.saved = settings.starting_balances.savings_balance; goal.tracks_savings = false; } else { goal.tracks_savings = true; }
  } else if (event.target.closest("[data-remove-goal]")) {
    if (!confirm("Remove this goal?")) return;
    settings.savings_goals.splice(Number(event.target.closest("[data-remove-goal]").dataset.removeGoal), 1);
  } else if (event.target.closest("[data-remove-entry]")) {
    const [listName, position] = event.target.closest("[data-remove-entry]").dataset.removeEntry.split(":");
    if (!confirm("Remove this entry?")) return;
    settings[listName].splice(Number(position), 1);
  } else {
    return;
  }
  saveSettings(settings);
  showEverything();
});

// Hold a task, a goal, a "money coming in or going out" item (Goals or HSA tab) or a time-off bucket to edit it in a sheet (the same sheet Set up uses).
// holdKey is "kind:position", for example "todo:2".
function editTrackedItem(holdKey) {
  const [kind, positionText] = holdKey.split(":");
  const position = Number(positionText);
  if (kind === "wish") { editWish(position); return; } // Budget tab wishlist (budget-page.js)
  if (kind === "paycheck") { editUsualPay(); return; } // Earnings tab (earnings-page.js)
  if (kind === "paysplit") { editPaycheckDetails(); return; } // Earnings tab: Where your paycheck goes
  const settings = loadSettings();
  if (!settings) return;
  const editors = {
    todo: (task = settings.todo_items[position]) => ({
      title: "Edit task",
      fields: [{ id: "name", label: "Task", value: task.name }, { id: "date", label: "Due date (optional)", type: "date", value: task.due_date || "" }],
      save: (values) => {
        if (!values.name) return "Give the task a name.";
        settings.todo_items[position] = { ...task, name: values.name, due_date: values.date || null };
      },
    }),
    goal: (goal = settings.savings_goals[position]) => ({
      title: "Edit goal",
      fields: [{ id: "name", label: "Goal name", value: goal.name }, { id: "target", label: "Goal amount ($)", isMoney: true, value: goal.target },
        ...(goal.tracks_savings ? [] : [{ id: "saved", label: "Saved so far ($)", isMoney: true, value: goal.saved || 0 }])],
      save: (values) => {
        if (!values.name || !(values.target > 0)) return "Give the goal a name and an amount more than 0.";
        const updated = { ...goal, name: values.name, target: values.target };
        if (!goal.tracks_savings) updated.saved = values.saved >= 0 ? values.saved : 0;
        settings.savings_goals[position] = updated;
      },
    }),
    expected: (item = settings.expected_money[position]) => ({
      title: "Edit expected money",
      fields: [{ id: "label", label: "What is it (optional)", value: item.label || "" },
        { id: "kind", label: "Direction", options: [["in", "Coming in (into savings)"], ["out", "Going out (out of checking)"]], value: item.kind === "out" ? "out" : "in" },
        { id: "date", label: "Date", type: "date", value: item.date }, { id: "amount", label: "Amount ($)", isMoney: true, value: item.amount }],
      save: (values) => {
        if (!values.date || !(values.amount > 0)) return "Pick a date and an amount more than 0.";
        settings.expected_money[position] = { ...item, label: values.label, kind: values.kind, date: values.date, amount: values.amount };
      },
    }),
    hsa: (item = settings.hsa.expected_items[position]) => ({
      title: "Edit HSA money",
      fields: [{ id: "label", label: "What is it (optional)", value: item.label || "" },
        { id: "kind", label: "Direction", options: [["in", "Coming in"], ["out", "Going out"]], value: item.kind === "out" ? "out" : "in" },
        { id: "date", label: "Date", type: "date", value: item.date }, { id: "amount", label: "Amount ($)", isMoney: true, value: item.amount }],
      save: (values) => {
        if (!values.date || !(values.amount > 0)) return "Pick a date and an amount more than 0.";
        settings.hsa.expected_items[position] = { ...item, label: values.label, kind: values.kind, date: values.date, amount: values.amount };
      },
    }),
    // Home's savings transfer advice: the checking floor and how many days ahead it looks.
    transfer: () => ({
      title: "Savings transfer advice", icon: "&#128737;&#65039;", accent: "#4ade80", saveLabel: "Save",
      fields: [
        { id: "floor", label: "Keep checking above ($)", isMoney: true, value: settings.minimum_checking_floor ?? 0 },
        { id: "days", label: "Look ahead", value: settings.transfer_advice_days === "open" ? "open" : String(transferAdviceDays(settings)), chips: [["30", "30 days", "#5aa2ff"], ["45", "45 days", "#5aa2ff"], ["60", "60 days", "#5aa2ff"], ["90", "90 days", "#5aa2ff"], ["120", "120 days", "#5aa2ff"], ["open", "Next open statement", "#4ade80"]] },
      ],
      save: (values) => {
        if (!(values.floor >= 0)) return "Type an amount of 0 or more.";
        settings.minimum_checking_floor = Math.round(values.floor * 100) / 100;
        settings.transfer_advice_days = values.days === "open" ? "open" : Number(values.days);
      },
    }),
    hsaname: () => ({
      title: "HSA name",
      fields: [{ id: "provider", label: "Who holds your HSA (empty hides the name)", value: settings.hsa.provider || "", placeholder: "like: My HSA bank" }],
      save: (values) => { settings.hsa.provider = (values.provider || "").trim(); },
    }),
    pto: (bucket = ptoBucketsOf(settings.pto)[position]) => ({
      title: "Edit time off",
      fields: [{ id: "name", label: "Name", value: bucket.name }, { id: "hours", label: "Hours", isMoney: true, value: bucket.hours ?? "" }],
      save: (values) => {
        if (!values.name) return "Give it a name.";
        settings.pto = { buckets: ptoBucketsOf(settings.pto) };
        settings.pto.buckets[position] = { ...bucket, name: values.name, hours: values.hours >= 0 ? values.hours : null };
      },
    }),
    points: () => {
      const cardKey = positionText;
      const card = settings.credit_cards[cardKey];
      const reward = settings.rewards[cardKey] || {};
      return {
        title: "Edit points", icon: "&#11088;", accent: "#fbbf24",
        fields: [{ id: "name", label: "Card name", value: card.display_name }, { id: "program", label: "Rewards program", value: reward.program || "" },
          { id: "points", label: "Points", isMoney: true, value: reward.points_balance ?? "" }],
        save: (values) => {
          if (!values.name) return "Give the card a name.";
          card.display_name = values.name;
          settings.rewards[cardKey] = { ...reward, program: values.program || "Points", points_balance: values.points >= 0 ? Math.round(values.points) : null };
        },
      };
    },
    otherpoints: (entry = settings.other_points[position]) => ({
      title: "Edit points", icon: "&#11088;", accent: "#fbbf24",
      fields: [{ id: "name", label: "Name (card or account)", value: entry.name }, { id: "program", label: "Rewards program", value: entry.program || "" },
        { id: "points", label: "Points", isMoney: true, value: entry.points_balance ?? "" }],
      save: (values) => {
        if (!values.name) return "Give it a name.";
        settings.other_points[position] = { ...entry, name: values.name, program: values.program, points_balance: values.points >= 0 ? Math.round(values.points) : null };
      },
    }),
  };
  if (kind === "score") return openScoreSheet();
  if (!editors[kind]) return;
  openSetupItemSheet(editors[kind](), () => saveAndRefresh(settings));
}
