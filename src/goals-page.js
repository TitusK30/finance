// Goals tab: one ring for all goals together, a small card per goal (tap to open it in place), money coming and going,
// and two planners (Finish by a date, Save a set amount). The math is in tracking.js, the wishlist in budget-page.js,
// Can I buy it? in app.js and Save up for it in planner-page.js.
// Blocks can be moved or hidden with Customize Goals (PAGE_BLOCKS.goals in menu-and-pages.js).

// Remembered only while the app is open.
let goalsShown = "active"; // "active" or "done"
let openGoalPosition = null; // the goal whose card is open
let goalsShowAll = false;
let expectedShowsAll = false;
let savingsSplitOpen = false;
let goalJustFinished = null; // a goal that just reached 100% stays on the Active list until its little party is over
const goalRingShown = {}; // the percent each ring last showed on screen, so it moves from there and not from zero

const GOALS_BEFORE_SEE_ALL = 5;
const EXPECTED_BEFORE_SEE_ALL = 3;
const GOAL_PARTY_MS = 1800;

// The first word group found in a goal's name picks its emoji.
const GOAL_EMOJIS = [
  [/emergenc|rainy|cushion|safety|buffer/i, "&#9730;&#65039;"], [/vacation|trip|travel|flight|beach|cruise|holiday/i, "&#127796;"],
  [/ring|wedding|engage|honeymoon/i, "&#128141;"], [/house|home|down payment|condo|apartment|mortgage/i, "&#127969;"],
  [/car\b|truck|vehicle|auto\b/i, "&#128663;"], [/bike|motorcycle/i, "&#128690;"], [/laptop|computer|\bpc\b|macbook/i, "&#128187;"], [/phone/i, "&#128241;"],
  [/school|college|tuition|degree|student/i, "&#127891;"], [/baby|kid|child/i, "&#128118;"], [/dog|cat|pet|vet\b/i, "&#128062;"],
  [/christmas|gift|birthday|present/i, "&#127873;"], [/tax/i, "&#129534;"], [/health|medical|doctor|dentist/i, "&#129657;"],
  [/retire|invest|stock/i, "&#127793;"], [/camera|photo/i, "&#128247;"], [/bed|couch|sofa|furniture/i, "&#128715;&#65039;"], [/debt|loan|card/i, "&#9986;&#65039;"],
];

function goalEmoji(goalName) {
  const match = GOAL_EMOJIS.find(([words]) => words.test(goalName));
  return match ? match[1] : "&#127919;";
}

const goalsMotionIsReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Whole dollars for summaries, "$1.2M" for very large amounts, cents only when less than a dollar is left.
function goalDollars(amount) {
  const size = Math.abs(amount);
  if (size > 0 && size < 1) return formatMoney(amount);
  const text = size >= 1000000 ? size.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }) : Math.round(size).toLocaleString("en-US");
  return (amount < 0 ? "-$" : "$") + text;
}

// Every goal with what the screen needs: its position in the settings, percent, what is left and whether it is done.
function goalsForScreen(settings) {
  return goalsWithSaved(settings.savings_goals, settings.starting_balances.savings_balance).map((goal, position) => {
    const saved = Number(goal.saved) || 0;
    const target = Number(goal.target) || 0;
    const { percent, remaining } = goalProgress({ saved, target });
    const isDone = target > 0 && saved >= target;
    return { name: goal.name || "Goal", saved, target, remaining, isDone, position, followsSavings: Boolean(goal.tracks_savings), percent: isDone ? 100 : Math.max(0, Math.min(99, percent)) };
  });
}

// A round progress ring. The arc is drawn by CSS from the percent it last showed (--ring-from) to the new one.
function goalRingHtml(ringKey, percent, inside, extraClass = "") {
  const shownBefore = goalRingShown[ringKey] || 0;
  if (!document.getElementById("page-goals").hidden) goalRingShown[ringKey] = percent;
  const arc = percent > 0 || shownBefore > 0 ? `<circle class="goal-ring-fill" cx="50" cy="50" r="44" pathLength="100" style="--ring-from:${shownBefore};stroke-dasharray:${percent} 100"/>` : "";
  return `<span class="goal-ring ${extraClass}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="goal-ring-track" cx="50" cy="50" r="44"/>${arc}</svg><span class="goal-ring-inside">${inside}</span></span>`;
}

function showGoalsPage(settings) {
  showWishlist(settings);
  showSavingsGoals(settings);
  showExpectedMoney(settings);
  showGoalDatePlanner(settings);
  showWhatIfSaving(settings);
}

// ---- Savings goals: the hero, the Active | Done switch and the cards ----
function showSavingsGoals(settings) {
  const goals = goalsForScreen(settings);
  const holder = document.getElementById("goals-list");
  if (!goals.some((goal) => goal.position === openGoalPosition)) openGoalPosition = null;
  if (!goals.some((goal) => goal.isDone)) goalsShown = "active";
  holder.innerHTML = goals.length
    ? `${goalsHeroHtml(settings, goals)}${goalsSwitchHtml(goals)}<div id="goal-cards">${goalCardsHtml(goals)}</div>
      <button id="add-goal-button" class="add-dashed">+ Add goal</button>`
    : `<div class="tile goals-hero goals-empty">${goalRingHtml("all", 0, `<span class="goal-emoji" data-letter="+">&#127919;</span>`, "is-large")}
      <b>What are you saving for?</b><span>A trip, a cushion, a new couch. Pick one and watch it fill up.</span>
      <button id="add-goal-button" class="goal-main-button">Add your first goal</button>${savingsSplitHtml(settings, goals)}</div>`;
}

function goalsHeroHtml(settings, goals) {
  const openGoals = goals.filter((goal) => !goal.isDone);
  const totalTarget = goals.reduce((sum, goal) => sum + goal.target, 0);
  const totalReached = goals.reduce((sum, goal) => sum + Math.max(0, Math.min(goal.saved, goal.target)), 0);
  const percent = !openGoals.length ? 100 : totalTarget > 0 ? Math.min(99, Math.round((totalReached / totalTarget) * 100)) : 0;
  const totalLeft = openGoals.reduce((sum, goal) => sum + goal.remaining, 0);
  const nextWin = openGoals.filter((goal) => goal.target > 0).sort((first, second) => first.remaining - second.remaining)[0];
  const words = !openGoals.length ? `<b class="goals-hero-lead">All done</b><span>${goals.length === 1 ? "You reached your goal." : `You reached all ${goals.length} goals.`} What's next?</span>`
    : `<b class="goals-hero-lead">${goalDollars(totalLeft)}<em> to go</em></b>${nextWin && openGoals.length > 1 ? `<span>Next win: <b>${escapeHtml(nextWin.name)}</b><br>${goalDollars(nextWin.remaining)} left</span>` : `<span class="goals-hero-name">for ${escapeHtml(openGoals[0].name)}</span>`}`;
  return `<div class="tile goals-hero"><div class="goals-hero-top">${goalRingHtml("all", percent, `<b data-goals-percent="${percent}">${percent}%</b><small>there</small>`, "is-large")}
    <div class="goals-hero-words">${words}</div></div>${savingsSplitHtml(settings, goals)}</div>`;
}

// One quiet line under the hero: what is in savings. Tap it for the part set aside for goals and the part that is not.
function savingsSplitHtml(settings, goals) {
  const savingsBalance = Number(settings.starting_balances.savings_balance) || 0;
  const followsSavings = goals.some((goal) => goal.followsSavings);
  // A goal that follows savings holds the whole balance, so nothing is left unassigned.
  const setAside = followsSavings ? savingsBalance : goals.reduce((sum, goal) => sum + goal.saved, 0);
  const notAssigned = followsSavings ? 0 : Math.round((savingsBalance - setAside) * 100) / 100;
  const setAsideShare = savingsBalance > 0 ? Math.max(0, Math.min(100, Math.round((setAside / savingsBalance) * 100))) : 0;
  return `<div class="goals-savings${savingsSplitOpen ? " is-open" : ""}"><button data-savings-split aria-expanded="${savingsSplitOpen}"><span>In savings</span><b>${formatMoney(savingsBalance)}</b><i class="goal-chevron" aria-hidden="true"></i></button>
    <div class="goal-fold"><div><div class="goals-savings-bar"><i style="width:${setAsideShare}%"></i></div>
      <div class="goal-line"><span>Set aside for goals</span><b>${formatMoney(setAside)}</b></div>
      <div class="goal-line"><span>Not assigned to a goal</span><b class="${notAssigned < 0 ? "negative" : ""}">${formatMoney(notAssigned)}</b></div></div></div>
    ${notAssigned < 0 ? `<div class="goals-savings-note">Your goals add up to more than what is in savings.</div>` : ""}</div>`;
}

// Active | Done, with a pill that glides between them. Shown once a goal is done.
function goalsSwitchHtml(goals) {
  const doneCount = goals.filter((goal) => goal.isDone).length;
  if (!doneCount) return "";
  const button = (key, label, count) => `<button data-goals-shown="${key}" aria-pressed="${goalsShown === key}">${label} <em>${count}</em></button>`;
  return `<div class="goals-switch" data-on="${goalsShown}" role="group" aria-label="Which goals to show">${button("active", "Active", goals.length - doneCount)}${button("done", "Done", doneCount)}</div>`;
}

function goalCardsHtml(goals) {
  const inView = goals.filter((goal) => (goalsShown === "done" ? goal.isDone : !goal.isDone || goal.position === goalJustFinished));
  if (!inView.length) return `<div class="goals-none">Nothing in progress. Add a new goal below.</div>`;
  const shown = goalsShowAll ? inView : inView.slice(0, GOALS_BEFORE_SEE_ALL);
  return shown.map(goalCardHtml).join("")
    + (inView.length > GOALS_BEFORE_SEE_ALL ? `<button class="goals-see-all" data-goals-see-all="goals">${goalsShowAll ? "Show fewer" : `See all ${inView.length}`}</button>` : "");
}

// One goal: its ring, its name and what is left. Tap it for the amounts and buttons, + to add money, hold to edit, swipe to delete.
function goalCardHtml(goal) {
  const { position } = goal;
  const isOpen = openGoalPosition === position;
  const name = escapeHtml(goal.name);
  const inRing = goal.isDone ? `<span class="goal-check">&#10003;</span>` : `<span class="goal-emoji" data-letter="${escapeHtml(goal.name.trim().charAt(0).toUpperCase())}">${goalEmoji(goal.name)}</span>`;
  const status = goal.isDone ? `${goalDollars(goal.target)} reached` : goal.target > 0 ? `${goalDollars(goal.remaining)} to go` : "Set an amount";
  const quickAdd = goal.isDone ? "" : goal.followsSavings ? `<span class="goal-auto">Auto</span>` : `<button class="goal-plus" data-goal-add-money="${position}" aria-label="Add money to ${name}">+</button>`;
  return `<div class="tile goal-item${isOpen ? " is-open" : ""}${goal.isDone ? " is-done" : ""}" data-item-hold="goal:${position}" data-goal-position="${position}">
    <div class="goal-top"><button class="goal-open" data-goal-open="${position}" aria-expanded="${isOpen}" aria-controls="goal-detail-${position}">${goalRingHtml("goal:" + goal.name, goal.percent, inRing)}
      <span class="goal-words"><b>${name}</b><span>${status}<i class="goal-chevron" aria-hidden="true"></i></span></span></button>${quickAdd}</div>
    <div class="goal-fold" id="goal-detail-${position}"><div>
      <div class="goal-line is-large"><span><b>${formatMoney(goal.saved)}</b> saved</span><span>of <b>${formatMoney(goal.target)}</b></span></div>
      <div class="goal-line"><span>${goal.percent}% there</span><span>${formatMoney(goal.remaining)} to go</span></div>
      <button class="goal-follow" role="switch" aria-checked="${goal.followsSavings}" data-toggle-goal-tracking="${position}"><span><b>Follow my savings</b><small>${goal.followsSavings ? "Always equals your savings balance" : "Off: this goal keeps its own tally"}</small></span><i class="settings-switch${goal.followsSavings ? " is-on" : ""}"></i></button>
      <div class="goal-buttons">${goal.followsSavings || goal.isDone ? "" : `<button class="goal-main-button" data-goal-add-money="${position}">Add money</button>`}
        ${goal.isDone ? "" : `<button data-goal-plan="${position}">Pick a date</button>`}<button data-goal-edit="${position}">Edit</button><button class="goal-more" data-goal-more="${position}" aria-label="More for ${name}">&middot;&middot;&middot;</button></div></div></div>
    <button class="remove-link" data-remove-goal="${position}">remove</button></div>`;
}

// ---- Adding money, editing and the little party when a goal is reached ----

// Saves a changed goal. When the change finishes it, the card fills up and celebrates before it moves to Done.
function saveGoalChange(settings, position, wasDone, message) {
  const goal = goalsForScreen(settings)[position];
  const percentBefore = Number((document.querySelector("[data-goals-percent]") || { dataset: {} }).dataset.goalsPercent) || 0;
  const isFinishedNow = goal.isDone && !wasDone;
  if (isFinishedNow) { goalJustFinished = position; openGoalPosition = null; }
  saveAndRefresh(settings, isFinishedNow ? `${goal.name} reached. Well done!` : message);
  countUpGoalsPercent(percentBefore);
  if (!isFinishedNow) return;
  const card = document.querySelector(`#page-goals [data-goal-position="${position}"]`);
  if (card) { card.classList.add("is-celebrating"); throwGoalConfetti(card.querySelector(".goal-ring")); }
  setTimeout(() => { goalJustFinished = null; const latest = loadSettings(); if (latest) showSavingsGoals(latest); }, GOAL_PARTY_MS);
}

function countUpGoalsPercent(fromPercent) {
  const label = document.querySelector("[data-goals-percent]");
  if (!label || goalsMotionIsReduced()) return;
  const toPercent = Number(label.dataset.goalsPercent);
  if (toPercent === fromPercent) return;
  const startedAt = performance.now();
  const step = (now) => {
    const share = Math.min(1, (now - startedAt) / 800);
    label.textContent = `${Math.round(fromPercent + (toPercent - fromPercent) * (1 - (1 - share) ** 3))}%`;
    if (share < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// A small burst of paper bits from the goal's ring. Nothing is drawn when the phone asks for less motion.
function throwGoalConfetti(fromElement) {
  if (goalsMotionIsReduced()) return;
  const start = fromElement.getBoundingClientRect();
  const burst = document.createElement("div");
  burst.className = "goal-confetti";
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = `${start.left + start.width / 2}px`;
  burst.style.top = `${start.top + start.height / 2}px`;
  const colors = ["#4ade80", "#fbbf24", "#5aa2ff", "#f472b6"];
  burst.innerHTML = Array.from({ length: 22 }, (unused, piece) => {
    const angle = (piece / 22) * Math.PI * 2;
    const distance = 50 + (piece % 4) * 26;
    return `<i style="--x:${Math.round(Math.cos(angle) * distance + 40)}px;--y:${Math.round(Math.sin(angle) * distance)}px;--turn:${(piece % 5) * 90}deg;background:${colors[piece % colors.length]}"></i>`;
  }).join("");
  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 1500);
}

function openAddMoneySheet(position) {
  const settings = loadSettings();
  const goal = goalsForScreen(settings)[position];
  openSetupItemSheet({
    title: `Add to ${goal.name}`, icon: goalEmoji(goal.name), accent: "#4ade80", saveLabel: "Add money", note: `${formatMoney(goal.remaining)} to go`,
    fields: [{ id: "amount", label: "How much?", isMoney: true, prefix: "$", placeholder: "50", value: "",
      quick: [...[25, 50, 100, 250].filter((amount) => amount < goal.remaining).map((amount) => [String(amount), `$${amount}`]), [String(goal.remaining), "All of it"]] }],
    save: (values) => {
      if (!(values.amount > 0)) return "Type an amount more than 0.";
      settings.savings_goals[position].saved = roundTrackedMoney(goal.saved + values.amount);
      goal.justAdded = values.amount;
    },
  }, () => saveGoalChange(settings, position, goal.isDone, `${formatMoney(goal.justAdded)} added to ${goal.name}.`));
}

// Add a goal (position null) or edit one: the same sheet.
function editGoal(position) {
  const settings = loadSettings();
  if (!settings) return;
  const isNew = position === null;
  const goal = isNew ? { name: "", target: "", saved: 0 } : settings.savings_goals[position];
  if (!goal) return;
  const wasDone = !isNew && goalsForScreen(settings)[position].isDone;
  const savingsBalance = Number(settings.starting_balances.savings_balance) || 0;
  openSetupItemSheet({
    title: isNew ? "New goal" : "Edit goal", icon: isNew ? "&#127919;" : goalEmoji(goal.name), accent: "#4ade80", saveLabel: isNew ? "Add goal" : "Save",
    fields: [
      { id: "name", label: "What are you saving for?", placeholder: "for example: Emergency fund", value: goal.name, ...(isNew ? { quick: ["Emergency fund", "Vacation", "Car", "House"].map((idea) => [idea, idea]) } : {}) },
      { id: "target", label: "Goal amount", isMoney: true, prefix: "$", placeholder: "1000", value: goal.target ?? "" },
      { id: "tally", label: "How to count it", chips: [["own", "Its own tally", "#4ade80"], ["follow", "Follow my savings", "#5aa2ff"]], value: goal.tracks_savings ? "follow" : "own" },
      // Switching to its own tally starts from today's savings, so the number does not jump.
      { id: "saved", label: "Saved so far", isMoney: true, prefix: "$", value: goal.tracks_savings ? savingsBalance : goal.saved || 0, showIf: (values) => values.tally === "own" },
    ],
    save: (values) => {
      if (!values.name || !(values.target > 0)) return "Give the goal a name and an amount more than 0.";
      const updated = { ...goal, name: values.name, target: values.target };
      if (values.tally === "follow") { updated.tracks_savings = true; if (isNew) updated.saved = savingsBalance; }
      else { updated.saved = values.saved >= 0 ? values.saved : 0; if (goal.tracks_savings) updated.tracks_savings = false; }
      settings.savings_goals = settings.savings_goals || [];
      if (isNew) settings.savings_goals.push(updated); else settings.savings_goals[position] = updated;
    },
  }, () => {
    if (isNew) goalsShown = "active";
    saveGoalChange(settings, isNew ? settings.savings_goals.length - 1 : position, wasDone, isNew ? "Goal added." : "Goal saved.");
  });
}

// Opens Finish by a date with this goal picked.
function planGoalDate(position) {
  const goalMenu = document.getElementById("goal-plan-goal");
  const planner = document.getElementById("goal-date-tool");
  goalMenu.value = String(position);
  planner.closest("[data-page-block]").hidden = false;
  planner.open = true;
  showGoalDatePlanner(loadSettings());
  planner.scrollIntoView({ behavior: goalsMotionIsReduced() ? "auto" : "smooth", block: "center" });
}

// ---- Money coming and going: amounts you know about, with a date ----

// A date in plain words: Today, Tomorrow, the weekday within a week, else "Mar 3" (with the year when it is not this one).
function plainDay(dateText) {
  const daysAway = daysBetween(todayText(), dateText);
  if (daysAway === 0) return "Today";
  if (daysAway === 1) return "Tomorrow";
  if (daysAway > 1 && daysAway < 7) return new Date(dateText + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" });
  return shortMonthDay(dateText) + (dateText.slice(0, 4) !== todayText().slice(0, 4) && Math.abs(daysAway) > 180 ? `, ${dateText.slice(0, 4)}` : "");
}

const expectedName = (item) => item.label || (item.kind === "out" ? "Money going out" : "Money coming in");

// The list of money you know is coming in (goes to savings) or going out (leaves checking). The next few show; the rest,
// and amounts whose date has passed, sit behind See all.
function showExpectedMoney(settings) {
  const today = todayText();
  const items = (settings.expected_money || []).map((item, position) => ({ ...item, position })).sort((first, second) => (first.date < second.date ? -1 : 1));
  const coming = items.filter((item) => item.date > today);
  const passed = items.filter((item) => !(item.date > today));
  const net = coming.reduce((sum, item) => sum + (item.kind === "out" ? -item.amount : item.amount), 0);
  const rowHtml = (item, isPassed) => {
    const isOut = item.kind === "out";
    return `<div class="money-line swipe-item${isOut ? " is-out" : ""}${isPassed ? " is-passed" : ""}" data-item-hold="expected:${item.position}"><button class="money-open" data-expected-open="${item.position}">
      <span class="money-arrow" aria-hidden="true">${isOut ? "&#8595;" : "&#8593;"}</span><span class="money-words"><b>${escapeHtml(expectedName(item))}</b><span>${plainDay(item.date)} &middot; ${isOut ? "out of checking" : "into savings"}</span></span>
      <b class="money-amount">${isOut ? "&minus;" : "+"}${formatMoney(item.amount)}</b></button><button class="remove-link" data-remove-expected="${item.position}">remove</button></div>`;
  };
  const shown = expectedShowsAll ? coming : coming.slice(0, EXPECTED_BEFORE_SEE_ALL);
  const hiddenCount = coming.length - shown.length + (expectedShowsAll ? 0 : passed.length);
  const canFold = coming.length > EXPECTED_BEFORE_SEE_ALL || passed.length > 0;
  document.getElementById("expected-money-list").innerHTML = `<div class="tile money-block no-swipe-parent">
    <div class="money-head"><div><span class="money-title">Money coming and going</span><b class="money-net">${coming.length ? `${net < 0 ? "&minus;" : "+"}${goalDollars(Math.abs(net))}` : "Nothing yet"}</b></div>
      <button class="goal-plus" data-add-expected aria-label="Add money coming or going">+</button></div>
    ${items.length ? "" : `<div class="money-hint">Add a bonus, gift, tuition or any amount with a known date.</div>`}
    ${shown.map((item) => rowHtml(item, false)).join("")}
    ${expectedShowsAll && passed.length ? `<div class="money-passed-label">Date has passed, not counted</div>${passed.map((item) => rowHtml(item, true)).join("")}` : ""}
    ${canFold ? `<button class="goals-see-all" data-goals-see-all="expected">${expectedShowsAll ? "Show fewer" : coming.length > EXPECTED_BEFORE_SEE_ALL ? `See all ${items.length}` : `${hiddenCount} past`}</button>` : ""}</div>`;
}

function editExpectedMoney(position) {
  const settings = loadSettings();
  if (!settings) return;
  const isNew = position === null;
  const item = isNew ? { label: "", kind: "in", date: "", amount: "" } : settings.expected_money[position];
  if (!item) return;
  openSetupItemSheet({
    title: isNew ? "Money coming or going" : "Edit this money", icon: "&#128176;", accent: "#fbbf24", saveLabel: isNew ? "Add it" : "Save",
    fields: [
      { id: "kind", label: "Which way?", chips: [["in", "In to savings", "#4ade80"], ["out", "Out of checking", "#ff6b6b"]], value: item.kind === "out" ? "out" : "in" },
      { id: "amount", label: "How much?", isMoney: true, prefix: "$", placeholder: "500", value: item.amount },
      { id: "date", label: "When?", type: "date", value: item.date },
      { id: "label", label: "What is it? (optional)", placeholder: "for example: Bonus, Tuition", value: item.label || "" },
    ],
    save: (values) => {
      if (!values.date || !(values.amount > 0)) return "Pick a date and an amount more than 0.";
      const updated = { ...item, label: values.label, kind: values.kind, date: values.date, amount: values.amount };
      settings.expected_money = settings.expected_money || [];
      if (isNew) settings.expected_money.push(updated); else settings.expected_money[position] = updated;
    },
  }, () => saveAndRefresh(settings, isNew ? "Added." : "Saved."));
}

// ---- The two planners ----

// One row per listed amount that counts (green = reaches savings, red = leaves), plus a note for any that do not count.
function expectedMoneyRows(expected) {
  const row = (item, isOut) => `<div class="goal-line"><span>${escapeHtml(expectedName(item))}, ${plainDay(item.date)}</span><b class="${isOut ? "negative" : "positive"}">${isOut ? "&minus;" : "+"}${formatMoney(item.amount)}</b></div>`;
  const skippedNote = expected.skipped.length
    ? `<div class="money-hint">Not counted: ${expected.skipped.map((item) => `${escapeHtml(item.label || "an item")} (${item.reason})`).join(", ")}.</div>` : "";
  return expected.inItems.map((item) => row(item, false)).join("") + expected.outItems.map((item) => row(item, true)).join("") + skippedNote;
}

// The same day of the month a few months from today (the last day when that month is shorter).
function monthsFromToday(monthCount) {
  const [year, month, day] = todayText().split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1 + monthCount + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + monthCount, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

// Lights up the chip that matches each planner's date box, and shows a date picked by hand on its own pill.
function showPlannerPicks() {
  for (const chip of document.querySelectorAll("#page-goals [data-plan-months]")) {
    const isOn = document.getElementById(chip.dataset.planFor).value === monthsFromToday(Number(chip.dataset.planMonths));
    chip.classList.toggle("is-on", isOn);
    chip.setAttribute("aria-pressed", isOn);
  }
  for (const datePill of document.querySelectorAll("#page-goals [data-plan-date-pill]")) {
    const date = datePill.querySelector("input").value;
    const isOwnDate = Boolean(date) && ![3, 6, 12].some((monthCount) => monthsFromToday(monthCount) === date);
    datePill.classList.toggle("is-on", isOwnDate);
    datePill.querySelector("span").textContent = isOwnDate ? plainDay(date) : "Pick a date";
  }
  const weeklyAmount = document.getElementById("plan-weekly-amount").value;
  for (const chip of document.querySelectorAll("#page-goals [data-plan-weekly]")) {
    chip.classList.toggle("is-on", chip.dataset.planWeekly === weeklyAmount);
    chip.setAttribute("aria-pressed", chip.dataset.planWeekly === weeklyAmount);
  }
}

const plannerWarning = (text) => `<div class="plan-answer is-warning">${text}</div>`;

// "If I save $X a week for N weeks, what will savings be?" Counts the money you listed as coming in.
function showWhatIfSaving(settings) {
  showPlannerPicks();
  const resultBox = document.getElementById("plan-what-if-result");
  const weeklyAmount = parseFloat(document.getElementById("plan-weekly-amount").value) || 0;
  const endDate = document.getElementById("plan-end-date").value;
  if (weeklyAmount <= 0 || !endDate) { resultBox.innerHTML = ""; return; }
  const savingsBalance = Number(settings.starting_balances.savings_balance) || 0;
  const goal = goalsWithSaved(settings.savings_goals, savingsBalance)[document.getElementById("goal-plan-goal").value];
  const result = savingsUntilDate(savingsBalance, weeklyAmount, endDate, todayText(), settings.expected_money, goal);
  if (!result) { resultBox.innerHTML = plannerWarning("Pick a date after today."); return; }
  const { weeks } = result;
  resultBox.innerHTML = `<div class="plan-answer"><span>By ${plainDay(result.endDate)}, savings would be</span><b class="plan-answer-number">${goalDollars(result.finalBalance)}</b>
    ${goal && result.goalPercent !== null ? `<div class="goals-savings-bar"><i style="width:${Math.min(100, result.goalPercent)}%"></i></div><span>${result.goalPercent}% of ${escapeHtml(goal.name)}</span>` : ""}
    <details class="plan-math"><summary>How it adds up</summary>
      <div class="goal-line"><span>Savings today</span><b>${formatMoney(savingsBalance)}</b></div>
      <div class="goal-line"><span>${formatMoney(weeklyAmount)} x ${weeks} week${weeks === 1 ? "" : "s"}</span><b class="positive">+${formatMoney(result.fromSaving)}</b></div>
      ${expectedMoneyRows(result.expected)}<div class="goal-line"><span>Savings then</span><b>${formatMoney(result.finalBalance)}</b></div></details></div>`;
}

// "What if I want it done by this date?" Picks a goal and a date, shows the weekly amount.
function showGoalDatePlanner(settings) {
  const goalMenu = document.getElementById("goal-plan-goal");
  const goals = goalsForScreen(settings);
  const previousChoice = goalMenu.value;
  goalMenu.innerHTML = goals.map((goal) => `<option value="${goal.position}">${escapeHtml(goal.name)}</option>`).join("");
  if (previousChoice && goalMenu.options[previousChoice]) goalMenu.value = previousChoice;
  else { const firstOpenGoal = goals.find((goal) => !goal.isDone); if (firstOpenGoal) goalMenu.value = String(firstOpenGoal.position); }
  showPlannerPicks();
  const resultBox = document.getElementById("goal-plan-result");
  const goal = goalsWithSaved(settings.savings_goals, settings.starting_balances.savings_balance)[goalMenu.value];
  goalMenu.hidden = !goal;
  const targetDate = document.getElementById("goal-plan-date").value;
  if (!goal) { resultBox.innerHTML = plannerWarning("Add a goal first."); return; }
  if (!targetDate) { resultBox.innerHTML = ""; return; }
  const plan = weeklySavingsNeeded(goal, todayText(), targetDate, settings.expected_money);
  if (!plan) { resultBox.innerHTML = plannerWarning("Pick a date after today."); return; }
  const paycheck = settings.paycheck.usual_take_home_amount;
  const percentOfPaycheck = paycheck > 0 ? Math.round(((plan.perWeek * 52) / paychecksPerYear(settings.paycheck) / paycheck) * 100) : null;
  const expectedLines = expectedMoneyRows(plan.expected);
  const hasListedMoney = plan.expected.inItems.length + plan.expected.outItems.length > 0;
  const math = `<details class="plan-math"><summary>How it adds up</summary>
      <div class="goal-line"><span>Left to reach the goal</span><b>${formatMoney(plan.remainingBeforeExpected)}</b></div>${expectedLines}
      <div class="goal-line"><span>To save over ${plan.weeksLeft} week${plan.weeksLeft === 1 ? "" : "s"}</span><b>${formatMoney(plan.remaining)}</b></div>
      ${plan.remaining > 0 ? `<div class="goal-line"><span>A month</span><b>${formatMoney(plan.perMonth)}</b></div>${percentOfPaycheck === null ? "" : `<div class="goal-line"><span>Of a ${formatMoney(paycheck)} check</span><b>${percentOfPaycheck}%</b></div>`}` : ""}</details>`;
  resultBox.innerHTML = plan.remaining === 0
    ? `<div class="plan-answer"><b class="plan-answer-number">Covered</b><span>${escapeHtml(goal.name)} ${hasListedMoney && plan.remainingBeforeExpected > 0 ? "is covered by the money you listed. Nothing to save each week." : "is already fully funded."}</span>${math}</div>`
    : `<div class="plan-answer"><span>Done by ${plainDay(targetDate)} if you save</span><b class="plan-answer-number">${formatMoney(plan.perWeek)}<em> a week</em></b>${math}</div>`;
}

for (const inputId of ["goal-plan-goal", "goal-plan-date", "plan-weekly-amount", "plan-end-date"]) {
  document.getElementById(inputId).addEventListener("input", () => {
    const settings = loadSettings();
    if (settings) { showGoalDatePlanner(settings); showWhatIfSaving(settings); }
  });
}

// ---- Taps ----
async function removeFromGoalsPage(listName, position, question, removedText) {
  const answer = await askChoice(question, [{ title: "Delete", detail: "This cannot be undone", value: "delete", wide: true }, { title: "Keep it", detail: "", value: "keep", wide: true }], "category-picker");
  if (answer !== "delete") return;
  const settings = loadSettings();
  settings[listName].splice(position, 1);
  openGoalPosition = null;
  saveAndRefresh(settings, removedText);
}

const removeGoal = (settings, position) => removeFromGoalsPage("savings_goals", position, `Delete ${settings.savings_goals[position].name}?`, "Goal deleted.");
const removeExpectedMoney = (settings, position) => removeFromGoalsPage("expected_money", position, `Delete ${expectedName(settings.expected_money[position])}?`, "Deleted.");

// Opens or closes one card in place (one open at a time), so the fold can glide instead of the list being drawn again.
function toggleGoalCard(position) {
  openGoalPosition = openGoalPosition === position ? null : position;
  for (const card of document.querySelectorAll("#page-goals .goal-item")) {
    const isOpen = Number(card.dataset.goalPosition) === openGoalPosition;
    card.classList.toggle("is-open", isOpen);
    card.querySelector("[data-goal-open]").setAttribute("aria-expanded", isOpen);
  }
}

document.getElementById("page-goals").addEventListener("click", async (event) => {
  const settings = loadSettings();
  if (!settings) return;
  const tapped = (name) => event.target.closest(`[data-${name}]`);
  const positionOf = (button, key) => Number(button.dataset[key]);
  let button;
  if (event.target.closest(".swipe-delete")) return;
  if (event.target.closest("#add-goal-button")) editGoal(null);
  else if ((button = tapped("remove-goal"))) removeGoal(settings, positionOf(button, "removeGoal"));
  else if ((button = tapped("remove-expected"))) removeExpectedMoney(settings, positionOf(button, "removeExpected"));
  else if ((button = tapped("goal-add-money"))) openAddMoneySheet(positionOf(button, "goalAddMoney"));
  else if ((button = tapped("goal-edit"))) editGoal(positionOf(button, "goalEdit"));
  else if ((button = tapped("goal-plan"))) planGoalDate(positionOf(button, "goalPlan"));
  else if ((button = tapped("goal-open"))) { if (!button.closest(".swiped")) toggleGoalCard(positionOf(button, "goalOpen")); }
  else if ((button = tapped("goal-more"))) {
    const position = positionOf(button, "goalMore");
    const picked = await askChoice(settings.savings_goals[position].name, [{ title: "Edit", detail: "Name, amount, how it counts", value: "edit", wide: true }, { title: "Delete goal", detail: "Or swipe the card left", value: "delete", wide: true }], "category-picker");
    if (picked === "edit") editGoal(position);
    else if (picked === "delete") removeGoal(settings, position);
  } else if ((button = tapped("toggle-goal-tracking"))) {
    const position = positionOf(button, "toggleGoalTracking");
    const goal = settings.savings_goals[position];
    const wasDone = goalsForScreen(settings)[position].isDone;
    // Switching to a separate tally keeps today's amount, so the number does not jump.
    if (goal.tracks_savings) { goal.saved = settings.starting_balances.savings_balance; goal.tracks_savings = false; } else goal.tracks_savings = true;
    saveGoalChange(settings, position, wasDone, goal.tracks_savings ? `${goal.name} follows your savings.` : `${goal.name} keeps its own tally.`);
  } else if ((button = tapped("goals-shown"))) {
    goalsShown = button.dataset.goalsShown;
    openGoalPosition = null;
    goalsShowAll = false;
    button.parentElement.dataset.on = goalsShown;
    for (const choice of button.parentElement.children) choice.setAttribute("aria-pressed", choice === button);
    document.getElementById("goal-cards").innerHTML = goalCardsHtml(goalsForScreen(settings));
  } else if ((button = tapped("goals-see-all"))) {
    if (button.dataset.goalsSeeAll === "goals") { goalsShowAll = !goalsShowAll; document.getElementById("goal-cards").innerHTML = goalCardsHtml(goalsForScreen(settings)); }
    else { expectedShowsAll = !expectedShowsAll; showExpectedMoney(settings); }
  } else if ((button = tapped("savings-split"))) {
    savingsSplitOpen = !savingsSplitOpen;
    button.setAttribute("aria-expanded", savingsSplitOpen);
    button.parentElement.classList.toggle("is-open", savingsSplitOpen);
  } else if (tapped("add-expected")) editExpectedMoney(null);
  else if ((button = tapped("expected-open"))) {
    if (button.closest(".swiped")) return;
    const position = positionOf(button, "expectedOpen");
    const item = settings.expected_money[position];
    const picked = await askChoice(`${expectedName(item)} · ${formatMoney(item.amount)}`, [{ title: "Edit", detail: formatDate(item.date), value: "edit", wide: true }, { title: "Delete", detail: "Or swipe the row left", value: "delete", wide: true }], "category-picker");
    if (picked === "edit") editExpectedMoney(position);
    else if (picked === "delete") removeExpectedMoney(settings, position);
  } else if ((button = tapped("plan-months"))) {
    document.getElementById(button.dataset.planFor).value = monthsFromToday(Number(button.dataset.planMonths));
    showGoalDatePlanner(settings);
    showWhatIfSaving(settings);
  } else if ((button = tapped("plan-weekly"))) {
    document.getElementById("plan-weekly-amount").value = button.dataset.planWeekly;
    showWhatIfSaving(settings);
  }
});
