// The Retirement tab: what you have, your goal, when you retire, how it's split, and Play with it. How to get there and
// How it grows are rows that start closed; Settings is one quiet row at the bottom that opens a sheet.
// Play with it tries numbers without touching your plan until you tap Keep this plan (saved in settings.retirement.plan).
// Keep every window here calm: one main thing, a few short words, about three numbers at most. The math is in retirement.js.
// Pay comes from your settings: salary (typed here, or worked out from your hourly rate) and how often you are paid.

const RETIRE_DEFAULT_PLAN = { mode: "percent", percent: 6, amount: 50, per: "paycheck", retire_age: 65, retire_in_years: 30, return_percent: 7, goal_share: 80, goal_amount: 1000000 };
const RETIRE_FREQUENCY_NAMES = { weekly: "weekly", biweekly: "every 2 weeks", semimonthly: "twice a month", monthly: "monthly" };
const RETIRE_PER_CHOICES = [["paycheck", "a paycheck"], ["week", "a week"], ["month", "a month"]];
const RETIRE_ACCENT = "var(--c-fb923c)";
let retireDraft = null; // the plan numbers you are trying in Play with it, before you keep them
let retireTriedStocks = null; // the stocks % you are trying there (never saved)
let retireOpenRow = null; // the one row that is open now
let retireShownHtml = ""; // what the page shows now, so a refresh with nothing new leaves it alone
let retireRingShown = 0; // the share the ring shows now, so it glides from there to the next value
let retireFirstLookDone = false;

function retirementPlanOf(settings) {
  return { ...RETIRE_DEFAULT_PLAN, ...((settings.retirement || {}).plan || {}) };
}

// Salary: typed on this tab, else your hourly rate x 2,080 work hours. Null when neither is set.
function retirementSalary(settings) {
  const typed = (settings.retirement || {}).salary;
  if (typed > 0) return { amount: typed, from: "typed" };
  const hourly = (settings.overtime || {}).gross_hourly_rate;
  if (hourly > 0) return { amount: Math.round(hourly * 2080), from: "hourly" };
  const grossPerCheck = (settings.paycheck_breakdown || {}).gross;
  return grossPerCheck > 0 ? { amount: Math.round(grossPerCheck * paychecksPerYear(settings.paycheck || {})), from: "paycheck" } : { amount: null, from: "none" };
}

// Everything the tab shows, worked out once from settings. planChanges = numbers being tried in Play with it.
// Free stock per paycheck: a dollar amount, or a percent of the paycheck's take-home (both stay saved; the mode picks one).
function freeStockPerCheckOf(settings) {
  const retirement = settings.retirement || {};
  if (retirement.free_stock_mode === "percent") return Math.round(((retirement.free_stock_percent || 0) / 100) * paycheckTotalTakeHome(settings.paycheck || {}) * 100) / 100;
  return retirement.free_stock_per_paycheck || 0;
}

function freeStockRowText(settings) {
  const retirement = settings.retirement || {};
  if (retirement.free_stock_mode === "percent" && retirement.free_stock_percent > 0) return `${retirement.free_stock_percent}% of check`;
  return retirement.free_stock_mode !== "percent" && retirement.free_stock_per_paycheck > 0 ? formatMoney(retirement.free_stock_per_paycheck) : "None";
}

function retirementPicture(settings, planChanges = null) {
  const retirement = settings.retirement || {};
  const plan = { ...retirementPlanOf(settings), ...(planChanges || {}) };
  const salary = retirementSalary(settings);
  const checksPerYear = paychecksPerYear(settings.paycheck || {});
  const today = todayText();
  const currentAge = ageOn(retirement.birth_date, today);
  const retireAge = currentAge === null ? null : Math.max(Math.ceil(currentAge), plan.retire_age);
  const months = currentAge === null ? plan.retire_in_years * 12 : Math.max(0, Math.round((retireAge - currentAge) * 12));
  const retireDate = currentAge === null ? addMonthsToDate(today, months) : dateAtAge(retirement.birth_date, retireAge);
  const freeYearly = freeStockPerCheckOf(settings) * checksPerYear;
  const amounts = retirementYearlyAmounts({ salary: salary.amount, freeYearly, checksPerYear, mode: plan.mode, percent: plan.percent, amount: plan.amount, per: plan.per, matchRate: retirement.match_rate || 0, matchUpTo: retirement.match_up_to || 0 });
  const balance = retirement.balance || 0;
  const projection = projectRetirement({ balance, yearlyIn: amounts.total, returnPercent: plan.return_percent, months });
  // The target is a number you type, or (until you type one) enough to pay a share of your pay.
  const goal = salary.amount && plan.goal_source !== "amount" ? Math.round((salary.amount * plan.goal_share) / 100 / RETIREMENT_WITHDRAW_RATE) : plan.goal_amount;
  const goalAge = ageReachingGoal({ goal, balance, yearlyIn: amounts.total, returnPercent: plan.return_percent, currentAge: currentAge === null ? 0 : currentAge });
  const percentNeeded = percentNeededForGoal({ goal, balance, salary: salary.amount, checksPerYear, matchRate: retirement.match_rate || 0, matchUpTo: retirement.match_up_to || 0, returnPercent: plan.return_percent, months, freeYearly });
  const yearlyNeeded = yearlyNeededForGoal({ goal, balance, returnPercent: plan.return_percent, months });
  const lumpSum = lumpSumNeededToday({ goal, balance, yearlyIn: amounts.total, returnPercent: plan.return_percent, months });
  return { yearlyNeeded, lumpSum, freeYearly, retirement, plan, salary, checksPerYear, frequency: (settings.paycheck || {}).frequency || "weekly", currentAge, retireAge, months, retireDate, amounts, balance, projection, goal, goalAge, percentNeeded };
}

function addMonthsToDate(dateText, months) {
  const date = new Date(dateText + "T12:00:00Z");
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 15)).toISOString().slice(0, 10);
}

function retireDollars(amount) {
  return formatMoney(Math.round(amount)).replace(/\.00$/, "");
}

// Big numbers read better short: $1.2M, $640K.
function retireShort(amount) {
  const size = Math.abs(amount);
  if (size >= 999500000) return `$${(amount / 1000000000).toFixed(1).replace(".0", "")}B`;
  if (size >= 999500) return `$${(amount / 1000000).toFixed(size >= 10000000 ? 0 : 1).replace(".0", "")}M`;
  if (size >= 10000) return `$${Math.round(amount / 1000)}K`;
  return retireDollars(amount);
}

// "at 65", or "in 30 years" until a birthday is set.
function retireWhenShort(picture) {
  return picture.currentAge === null ? `in ${Math.round(picture.months / 12)} years` : `at ${picture.retireAge}`;
}

function retirePutInText(plan) {
  return plan.mode === "percent" ? `${plan.percent}%` : `${formatMoney(plan.amount).replace(/\.00$/, "")} ${RETIRE_PER_CHOICES.find(([value]) => value === plan.per)[1]}`;
}

function retireIcon(name) {
  const paths = {
    chevron: '<path d="M6 9l6 6 6-6"/>', next: '<path d="M9 6l6 6-6 6"/>', pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', check: '<path d="M5 13l4 4L19 7"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9"/>',
  };
  return `<svg class="retire-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
}

// ---- What you have today, inside a ring that fills toward your goal ----
const RETIRE_RING_LENGTH = 2 * Math.PI * 100;

function retireGoalShare(picture) {
  return picture.goal > 0 ? Math.max(0, Math.min(1, picture.balance / picture.goal)) : 0;
}

function retireRingOffset(share) {
  return RETIRE_RING_LENGTH * (1 - (share > 0 ? Math.max(share, 0.004) : 0));
}

function retireRingHtml(share) {
  return `<svg class="retire-ring" viewBox="0 0 224 224" aria-hidden="true"><circle class="retire-ring-track" cx="112" cy="112" r="100"/>
    <circle class="retire-ring-today" data-retire-ring cx="112" cy="112" r="100" stroke-dasharray="${RETIRE_RING_LENGTH}" style="stroke-dashoffset:${retireRingOffset(share)};opacity:${share > 0 ? 1 : 0}"/></svg>`;
}

function retireNeedsStart(picture) {
  return !(picture.balance > 0) && !(picture.amounts.total > 0);
}

function retireHeroHtml(picture) {
  if (retireNeedsStart(picture)) return retireStartHtml(picture);
  const { balance, retirement } = picture;
  const share = retireGoalShare(picture);
  const balanceText = formatMoney(balance);
  const sizeClass = balanceText.length > 15 ? " is-huge" : balanceText.length > 13 ? " is-tiny" : balanceText.length > 10 ? " is-long" : "";
  const inside = `<span class="retire-ring-label">Saved today</span><span class="retire-balance${sizeClass}" data-retire-balance="${balance}">${moneyHtml(balance)}</span>
    <span class="retire-source">${retirement.linked ? `<i class="retire-live-dot"></i>Live` : `${retireIcon("pencil")}Edit`}</span>`;
  const center = retirement.linked ? `<div class="retire-ring-center">${inside}</div>` : `<button class="retire-ring-center" data-retire-edit="balance" aria-label="Saved today ${balanceText}. Edit">${inside}</button>`;
  const percent = share > 0 && share < 0.01 ? "Under 1%" : `${Math.floor(share * 100)}%`;
  return `<div class="tile retire-hero"><div class="retire-ring-box">${retireRingHtml(share)}${center}</div>
    <p class="retire-answer"><span>${share >= 1 ? "<b>Goal reached</b>" : `<b>${percent}</b> of your goal`} &middot;&nbsp;</span><span>retire ${retireWhenShort(picture)}</span></p>
    <div class="retire-note">An estimate, not financial advice.</div></div>`;
}

// Nothing to work with yet: three small steps in place of a page of zeros.
function retireStartHtml(picture) {
  const step = (key, title, isDone) => `<button class="retire-step${isDone ? " is-done" : ""}" data-retire-edit="${key}"><span class="retire-step-mark">${isDone ? retireIcon("check") : ""}</span><span class="retire-row-text"><b>${title}</b></span>${retireIcon("next")}</button>`;
  return `<div class="tile retire-hero is-start"><div class="retire-start-art" aria-hidden="true">&#127749;</div>
    <h2>Let's start your plan</h2>
    ${step("balance", "What you've saved", false)}${step("birthday", "Your birthday", picture.currentAge !== null)}${step("salary", "Your salary", Boolean(picture.salary.amount))}</div>`;
}

// ---- Your goal and when you retire: two small cards side by side ----
function retireFactHtml(key, label, value) {
  return `<button class="retire-card retire-fact" data-retire-edit="${key}" aria-label="${label} ${value}. Edit"><span>${label}${retireIcon("pencil")}</span><b>${value}</b></button>`;
}

function retireGoalHtml(picture) {
  return retireFactHtml("goal", "Your goal", picture.goal >= 10000000 ? retireShort(picture.goal) : retireDollars(picture.goal));
}

function retireAgeHtml(picture) {
  return picture.currentAge === null ? retireFactHtml("retirewhen", "Retire in", `${picture.plan.retire_in_years} years`) : retireFactHtml("retirewhen", "Retire at", picture.retireAge);
}

// ---- Rows that open in place. Each says its answer in a few words while closed. ----
function retireRowHtml(key, title, value, inside) {
  const [icon, color] = PAGE_BLOCKS.retire.looks[key];
  const isOpen = retireOpenRow === key;
  return `<div class="retire-card retire-fold${isOpen ? " is-open" : ""}" style="--fold-color:${color}">
    <button class="retire-fold-top" data-retire-toggle="${key}" aria-expanded="${isOpen}" aria-controls="retire-inside-${key}"><span class="retire-badge">${icon}</span><span class="retire-row-text"><b>${title}</b><em>${value}</em></span>${retireIcon("chevron")}</button>
    <div class="retire-fold-body" id="retire-inside-${key}"${isOpen ? "" : " inert"}><div><div class="retire-fold-inside">${inside}</div></div></div></div>`;
}

function toggleRetireRow(key) {
  retireOpenRow = retireOpenRow === key ? null : key;
  for (const toggle of document.querySelectorAll("[data-retire-toggle]")) {
    const isOpen = toggle.dataset.retireToggle === retireOpenRow;
    toggle.setAttribute("aria-expanded", isOpen);
    toggle.parentElement.classList.toggle("is-open", isOpen);
    toggle.nextElementSibling.inert = !isOpen;
  }
  retireShownHtml = retirePageHtml(retirementPicture(loadSettings())); // the page already shows this
  if (!retireOpenRow) return;
  // A taller row closing above can push the opened one out of sight: bring its top back once the motion ends.
  setTimeout(() => {
    const opened = document.querySelector(`[data-retire-toggle="${key}"]`);
    if (!opened || retireOpenRow !== key) return;
    const barBottom = document.getElementById("top-bar").offsetHeight; // it slides back in on the way up
    const box = opened.parentElement.getBoundingClientRect();
    const hiddenBelow = box.bottom - window.innerHeight + 16;
    const shiftNeeded = box.top < barBottom + 8 ? box.top - barBottom - 8 : hiddenBelow > 0 ? Math.min(hiddenBelow, box.top - barBottom - 8) : 0;
    if (Math.abs(shiftNeeded) > 4) window.scrollBy({ top: shiftNeeded, behavior: retireMotionIsOff() ? "auto" : "smooth" });
  }, retireMotionIsOff() ? 0 : 320);
}

function retireMotionIsOff() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Up to two ways to close the gap, each one line and one tap.
function retireRouteHtml(picture) {
  const { goal, projection, goalAge, percentNeeded, yearlyNeeded, freeYearly, checksPerYear, currentAge } = picture;
  const row = (title, button) => `<div class="retire-way"><b>${title}</b>${button}</div>`;
  if (projection.final >= goal) return retireRowHtml("route", "How to get there", "You're on track", `<p class="retire-plain">Just keep going.</p>`);
  const wayRow = (title, changes, message) => row(title, `<button class="retire-use" data-retire-use="${escapeHtml(JSON.stringify(changes))}" data-message="${escapeHtml(message)}" aria-label="${title}. Use">Use</button>`);
  const ways = [];
  if (percentNeeded !== null) {
    ways.push(wayRow(`Put in ${percentNeeded}% of pay`, { mode: "percent", percent: percentNeeded }, `Putting in ${percentNeeded}% of pay.`));
  } else if (!picture.salary.amount && yearlyNeeded) {
    const perPaycheck = Math.ceil((yearlyNeeded - freeYearly) / checksPerYear);
    ways.push(wayRow(`Put in ${retireDollars(perPaycheck)} a paycheck`, { mode: "amount", amount: perPaycheck, per: "paycheck" }, `Putting in ${retireDollars(perPaycheck)} a paycheck.`));
  }
  const laterBy = goalAge === null ? null : Math.ceil(goalAge);
  if (laterBy !== null && laterBy <= (currentAge === null ? 60 : 90)) {
    ways.push(currentAge === null ? wayRow(`Retire in ${laterBy} years`, { retire_in_years: laterBy }, `Retiring in ${laterBy} years.`) : wayRow(`Retire at ${laterBy}`, { retire_age: laterBy }, `Retiring at ${laterBy}.`));
  }
  if (!ways.length) return retireRowHtml("route", "How to get there", "A smaller goal would help", row("Try a smaller goal", `<button class="retire-use" data-retire-edit="goal">Edit</button>`));
  return retireRowHtml("route", "How to get there", `${ways.length} way${ways.length === 1 ? "" : "s"} to reach your goal`, ways.join(""));
}

// ---- The growth line: drag or tap along it to read any year ----
function retireChartPoints(picture) {
  return picture.projection.path.map((value, year) => ({ value, months: Math.min(year * 12, picture.months) }));
}

function retireChartHtml(picture) {
  const points = retireChartPoints(picture);
  const { projection, goal, months } = picture;
  if (points.length < 2) return retireRowHtml("chart", "How it grows", "You're there", `<p class="retire-plain">Pick a later age to see it grow.</p>`);
  const top = Math.max(projection.final, picture.balance, 1) * 1.12;
  const place = (point) => `${((point.months / months) * 300).toFixed(1)},${(150 - (point.value / top) * 150).toFixed(1)}`;
  const line = points.map(place).join(" ");
  const goalHeight = goal > 0 && goal <= top ? (1 - goal / top) * 100 : null;
  return retireRowHtml("chart", "How it grows", `${retireShort(picture.balance)} today to ${retireShort(projection.final)} ${retireWhenShort(picture)}`,
    `<div class="retire-scrub-read" data-retire-scrub-read aria-hidden="true"></div>
    <div class="retire-chart" data-retire-chart role="slider" tabindex="0" aria-label="Balance by year" aria-valuemin="0" aria-valuemax="${points.length - 1}" aria-valuenow="${points.length - 1}">
      <svg viewBox="0 0 300 150" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="retire-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--fold-color)" stop-opacity="0.34"/><stop offset="1" stop-color="var(--fold-color)" stop-opacity="0"/></linearGradient></defs>
        <polygon points="0,150 ${line} 300,150" fill="url(#retire-fill)"/><polyline class="retire-chart-line" points="${line}"/></svg>
      ${goalHeight !== null ? `<i class="retire-chart-goal${goalHeight < 14 ? " is-high" : ""}" style="top:${goalHeight}%"><span>Goal</span></i>` : ""}
      <i class="retire-chart-stem" data-retire-stem></i><i class="retire-chart-dot" data-retire-dot></i></div>
    <p class="retire-caption">Drag to see any year</p>`);
}

// Moves the dot to a year on the line and says it in words.
function showRetireChartYear(year) {
  const chart = document.querySelector("[data-retire-chart]");
  if (!chart) return;
  const picture = retirementPicture(loadSettings());
  const points = retireChartPoints(picture);
  const index = Math.max(0, Math.min(points.length - 1, year));
  const point = points[index];
  const top = Math.max(picture.projection.final, picture.balance, 1) * 1.12;
  const left = `${(point.months / picture.months) * 100}%`;
  const dot = chart.querySelector("[data-retire-dot]");
  const stem = chart.querySelector("[data-retire-stem]");
  Object.assign(dot.style, { left, top: `${(1 - point.value / top) * 100}%` });
  Object.assign(stem.style, { left, top: `${(1 - point.value / top) * 100}%` });
  const when = index === 0 ? "Today" : picture.currentAge === null ? `In ${Math.round(point.months / 12)} years` : `At ${index === points.length - 1 ? picture.retireAge : Math.floor(picture.currentAge) + index}`;
  document.querySelector("[data-retire-scrub-read]").innerHTML = `<b>${retireShort(point.value)}</b><span>${when}${index === 0 ? "" : ` · ${monthAndYear(addMonthsToDate(todayText(), point.months)).slice(-4)}`}</span>`;
  chart.setAttribute("aria-valuenow", index);
  chart.setAttribute("aria-valuetext", `${when}, about ${retireDollars(point.value)}`);
}

function retireYearAtTouch(chart, clientX) {
  const box = chart.getBoundingClientRect();
  const picture = retirementPicture(loadSettings());
  return Math.round((Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * picture.months) / 12);
}

// ---- Play with it: three sliders and one answer. Your plan only changes when you keep it; the mix is only ever tried. ----
const RETIRE_SLIDERS = {
  retire_age: { title: "Retire at", lowest: 30, highest: 90, sliderFrom: 40, sliderTo: 75, step: 1 },
  retire_in_years: { title: "Retire in", lowest: 1, highest: 60, sliderFrom: 5, sliderTo: 45, step: 1 },
  percent: { title: "You put in", lowest: 0, highest: 100, sliderFrom: 0, sliderTo: 25, step: 0.5 },
  amount: { title: "You put in", lowest: 0, highest: 1000000, sliderFrom: 0, sliderTo: 1000, step: 10 },
  stocks: { title: "Stocks vs safer", lowest: 0, highest: 100, sliderFrom: 0, sliderTo: 100, step: 5 },
};
const RETIRE_MIX_CHOICES = [[40, "Careful 40"], [60, "Balanced 60"], [80, "Growth 80"], [100, "All in 100"]];

// Your growth % stands for the mix you have now, so a new mix moves it up or down from there.
function retireTryPicture() {
  const settings = loadSettings();
  if (retireTriedStocks === null) return retirementPicture(settings, retireDraft);
  const growthChange = mixOutlook(retireTriedStocks).returnPercent - mixOutlook(currentStocksPercent()).returnPercent;
  const triedGrowth = Math.max(0, Math.round((retirementPlanOf(settings).return_percent + growthChange) * 10) / 10);
  return retirementPicture(settings, { ...retireDraft, return_percent: triedGrowth });
}

function retireTryValue(key, picture) {
  if (key === "stocks") return retireTriedStocks === null ? currentStocksPercent() : retireTriedStocks;
  return key === "retire_age" ? picture.retireAge : picture.plan[key];
}

function retireLowestOf(key, picture) {
  return key === "retire_age" ? Math.max(RETIRE_SLIDERS[key].lowest, Math.ceil(picture.currentAge)) : RETIRE_SLIDERS[key].lowest;
}

function retireTryValueText(key, picture) {
  const value = retireTryValue(key, picture);
  if (key === "stocks") return `${value}% stocks`;
  if (key === "retire_age") return `${value}`;
  return key === "retire_in_years" ? `${value} years` : retirePutInText(picture.plan);
}

function retireSliderHtml(key, picture) {
  const rule = RETIRE_SLIDERS[key];
  if (key === "percent" && !picture.salary.amount) {
    return `<div class="retire-control"><div class="retire-control-top"><span>${rule.title}</span><button class="retire-value is-link" data-retire-type="putin">Add</button></div></div>`;
  }
  const value = retireTryValue(key, picture);
  const lowest = retireLowestOf(key, picture);
  const sliderFrom = Math.min(value, Math.max(rule.sliderFrom, lowest));
  const sliderTo = Math.max(rule.sliderTo, Math.ceil(value), lowest + 1);
  return `<div class="retire-control"><div class="retire-control-top"><span>${rule.title}</span><button class="retire-value" data-retire-type="${key === "percent" || key === "amount" ? "putin" : key}" aria-label="${rule.title}: type it"><b data-retire-value="${key}"></b>${retireIcon("pencil")}</button></div>
    <input type="range" aria-label="${rule.title}" min="${sliderFrom}" max="${sliderTo}" step="${rule.step}" value="${value}" data-retire-slider="${key}"></div>`;
}

function openRetirePlay() {
  retireDraft = null;
  retireTriedStocks = null;
  openRetireSheet("Play with it", `<div class="retire-result" data-retire-result aria-live="polite"></div><div data-retire-play></div>
    <div class="retire-actions"><button class="is-main" data-retire-keep-plan>Keep this plan</button><button class="is-main" data-retire-sheet-close data-retire-done>Done</button><button data-retire-reset>Put it back</button></div>
    <div class="retire-note">Estimates, not financial advice</div>`);
  redrawRetirePlay();
}

function redrawRetirePlay() {
  const box = document.querySelector("[data-retire-play]");
  if (!box) return;
  const trying = retireTryPicture();
  box.innerHTML = [trying.currentAge === null ? "retire_in_years" : "retire_age", trying.plan.mode, "stocks"].map((key) => retireSliderHtml(key, trying)).join("");
  fillRetirePlay();
}

// Only the words and values change while you slide, so your finger keeps its place.
function fillRetirePlay() {
  const resultBox = document.querySelector("[data-retire-result]");
  if (!resultBox) return;
  const trying = retireTryPicture();
  const savedPlan = retirementPlanOf(loadSettings());
  const isPlanChanged = Object.entries(retireDraft || {}).some(([key, value]) => savedPlan[key] !== value);
  const isMixChanged = retireTriedStocks !== null && retireTriedStocks !== currentStocksPercent();
  const isEnough = trying.projection.final >= trying.goal;
  resultBox.innerHTML = `<b>${retireShort(trying.projection.final)}</b><span>${trying.currentAge === null ? retireWhenShort(trying) : `by age ${trying.retireAge}`}</span>
    <em class="${isEnough ? "is-good" : ""}">${isEnough ? `${retireIcon("check")}Reaches your goal` : `${retireShort(trying.goal - trying.projection.final)} short of your goal`}</em>`;
  for (const valueBox of document.querySelectorAll("[data-retire-value]")) valueBox.textContent = retireTryValueText(valueBox.dataset.retireValue, trying);
  for (const slider of document.querySelectorAll("[data-retire-slider]")) {
    slider.value = retireTryValue(slider.dataset.retireSlider, trying);
    slider.setAttribute("aria-valuetext", retireTryValueText(slider.dataset.retireSlider, trying));
    slider.style.setProperty("--fill", `${((slider.value - slider.min) / (slider.max - slider.min)) * 100}%`);
  }
  document.querySelector("[data-retire-keep-plan]").hidden = !isPlanChanged;
  document.querySelector("[data-retire-done]").hidden = isPlanChanged;
  document.querySelector("[data-retire-reset]").hidden = !isPlanChanged && !isMixChanged;
}

function tryRetirement(changes) {
  if ("stocks" in changes) retireTriedStocks = changes.stocks;
  else retireDraft = { ...(retireDraft || {}), ...changes };
}

function keepRetirementPlan() {
  const message = retireTriedStocks === null ? "Saved. This is your plan now." : "Plan saved. The mix was just to try.";
  document.querySelector(".retire-sheet").remove();
  saveRetirementPlan(retireDraft || {}, message);
}

// Tap a value in Play with it to type it (the mix also has quick picks, and what you put in can be dollars).
function typeRetireTry(key) {
  const picture = retireTryPicture();
  if (key === "putin") {
    const hasSalary = Boolean(picture.salary.amount); // a % of pay needs one, so start from dollars without it
    let changes = null;
    return openRetireEditor({ title: "You put in", icon: "&#128176;", saveLabel: "Try it", fields: retirePutInFields(hasSalary ? picture.plan : { ...picture.plan, mode: "amount" }, hasSalary),
      save: (values) => { const read = readRetirePutIn(values); changes = read.changes; return read.error; } }, () => { tryRetirement(changes); redrawRetirePlay(); });
  }
  const rule = RETIRE_SLIDERS[key];
  const lowest = retireLowestOf(key, picture);
  const stocksNow = currentStocksPercent();
  const hasHoldings = holdingsSummary(loadHoldings().holdings).holdings.length > 0;
  let chosen = null;
  openRetireEditor({
    title: key === "stocks" ? "Your mix" : rule.title, icon: key === "stocks" ? "&#128202;" : "&#127749;", saveLabel: "Try it",
    fields: [{ id: "value", label: key === "stocks" ? "In stocks" : key === "retire_age" ? "Age" : "Years from now", isMoney: true, value: retireTryValue(key, picture), ...(key === "stocks" ? { suffix: "%", quick: [...(hasHoldings ? [[stocksNow, "Yours now"]] : []), ...RETIRE_MIX_CHOICES] } : {}) }],
    save: (values) => { chosen = Math.round(values.value); return chosen >= lowest && chosen <= rule.highest ? "" : `Pick a number from ${lowest} to ${rule.highest}.`; },
  }, () => { tryRetirement({ [key]: chosen }); redrawRetirePlay(); });
}

// ---- The two sheets (Play with it, Settings) ----
function openRetireSheet(title, insideHtml) {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet retire-sheet";
  cover.innerHTML = `<div class="date-box" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}"><div class="retire-sheet-title">${escapeHtml(title)}</div>${insideHtml}</div>`;
  cover.addEventListener("click", (event) => { if (event.target === cover || event.target.closest("[data-retire-sheet-close]")) cover.remove(); });
  document.body.appendChild(cover);
}

const RETIRE_SETTING_GROUPS = [["you", "You"], ["work", "Work"], ["savings", "Savings"]];
let retireSettingGroup = "you"; // the group of settings on screen

function openRetireSettings() {
  retireSettingGroup = "you";
  openRetireSheet("Settings", `<div data-retire-settings></div><div class="retire-actions"><button class="is-main" data-retire-sheet-close>Done</button></div>`);
  drawRetireSettings();
}

function drawRetireSettings() {
  const box = document.querySelector("[data-retire-settings]");
  if (!box) return;
  const picture = retirementPicture(loadSettings());
  const { retirement, salary, plan, currentAge } = picture;
  const row = (key, label, value) => `<button class="retire-setting" data-retire-edit="${key}"><span>${label}</span><b>${value}</b>${retireIcon("next")}</button>`;
  const fixedRow = (label, value) => `<div class="retire-setting is-fixed"><span>${label}</span><b>${value}</b></div>`;
  const groups = {
    you: row("birthday", "Birthday", currentAge === null ? "Add" : `Age ${Math.floor(currentAge)}`) + row("salary", "Salary", salary.amount ? retireDollars(salary.amount) : "Add") + row("putin", "You put in", plan.mode === "percent" ? `${plan.percent}% of pay` : retirePutInText(plan)),
    work: row("match", "Employer match", retirement.match_rate ? `${retirement.match_rate}% up to ${retirement.match_up_to}%` : "None") + row("freestock", "Free stock", freeStockRowText(loadSettings()))
      + fixedRow("Paid", RETIRE_FREQUENCY_NAMES[picture.frequency] || escapeHtml(picture.frequency)),
    savings: (retirement.linked ? fixedRow("Saved today", retireShort(picture.balance)) : row("balance", "Saved today", retirement.balance == null ? "Add" : retireShort(retirement.balance))) + row("growth", "Grows each year", `${plan.return_percent}%`),
  };
  box.innerHTML = `<div class="retire-choices">${RETIRE_SETTING_GROUPS.map(([key, label]) => `<button class="${key === retireSettingGroup ? "is-on" : ""}" aria-pressed="${key === retireSettingGroup}" data-retire-group="${key}">${label}</button>`).join("")}</div>
    <div class="retire-setting-list">${groups[retireSettingGroup]}</div>`;
}

// ---- The page ----
function retireBlocks(picture) {
  const needsStart = retireNeedsStart(picture);
  const hasHoldings = holdingsSummary(loadHoldings().holdings).holdings.length > 0;
  const whenStarted = (html) => (needsStart ? "" : html);
  return {
    hero: retireHeroHtml(picture),
    goal: whenStarted(retireGoalHtml(picture)),
    age: whenStarted(retireAgeHtml(picture)),
    split: needsStart && !hasHoldings ? "" : `<div class="retire-card retire-own">${holdingsBlockHtml()}</div>`,
    play: whenStarted(`<button class="retire-card retire-play" data-retire-play-open style="--fold-color:${PAGE_BLOCKS.retire.looks.play[1]}"><span class="retire-badge">${PAGE_BLOCKS.retire.looks.play[0]}</span><span class="retire-row-text"><b>Play with it</b><em>See what changes</em></span>${retireIcon("next")}</button>`),
    route: whenStarted(retireRouteHtml(picture)),
    chart: whenStarted(retireChartHtml(picture)),
    settings: `<button class="retire-settings-row" data-retire-settings-open>${retireIcon("gear")}<span>Settings</span>${retireIcon("next")}</button>`,
  };
}

function retirePageHtml(picture) {
  return Object.entries(retireBlocks(picture)).map(([key, html]) => `<div data-page-block="${key}">${html}</div>`).join("");
}

function showRetirementPage(settings) {
  const picture = retirementPicture(settings);
  const pageHtml = retirePageHtml(picture);
  drawRetireSettings();
  if (pageHtml === retireShownHtml) return;
  retireShownHtml = pageHtml;
  document.getElementById("page-retire").innerHTML = pageHtml;
  showRetireChartYear(Infinity);
  glideRetireRing(retireGoalShare(picture));
}

// The ring glides from what it showed last to the new value (from empty the first time you open the tab).
function glideRetireRing(share) {
  const arc = document.querySelector("[data-retire-ring]");
  if (!arc || document.getElementById("page-retire").hidden) return;
  if (!retireMotionIsOff()) {
    arc.style.strokeDashoffset = retireRingOffset(retireRingShown);
    arc.getBoundingClientRect(); // the browser takes note of the start, so the change below glides
    arc.style.strokeDashoffset = retireRingOffset(share);
  }
  retireRingShown = share;
}

// The first time you open the tab: the ring fills and the balance counts up.
function playRetireFirstLook() {
  retireFirstLookDone = true;
  const settings = loadSettings();
  if (!settings) return;
  glideRetireRing(retireGoalShare(retirementPicture(settings)));
  const balanceBox = document.querySelector("[data-retire-balance]");
  if (!balanceBox || retireMotionIsOff()) return;
  const finalBalance = Number(balanceBox.dataset.retireBalance);
  const startedAt = performance.now();
  const countUp = (now) => {
    const progress = Math.min(1, Math.max(0, (now - startedAt) / 900));
    balanceBox.innerHTML = moneyHtml(progress === 1 ? finalBalance : finalBalance * (1 - Math.pow(1 - progress, 3)));
    if (progress < 1 && balanceBox.isConnected) requestAnimationFrame(countUp);
  };
  requestAnimationFrame(countUp);
}
new MutationObserver(() => { if (!document.getElementById("page-retire").hidden && !retireFirstLookDone) playRetireFirstLook(); })
  .observe(document.getElementById("page-retire"), { attributes: true, attributeFilter: ["hidden"] });

function saveRetirementPlan(change, message) {
  const settings = loadSettings();
  settings.retirement = { ...(settings.retirement || {}), plan: { ...retirementPlanOf(settings), ...change } };
  saveSettings(settings);
  showRetirementPage(settings);
  if (message) showToast(message);
}

document.addEventListener("input", (event) => {
  const slider = event.target.closest("[data-retire-slider]");
  if (!slider) return;
  tryRetirement({ [slider.dataset.retireSlider]: Number(slider.value) });
  fillRetirePlay();
});

// Dragging along the growth line (sideways only, so the page still scrolls), and the arrow keys.
let retireChartTouched = null;
document.addEventListener("pointerdown", (event) => {
  retireChartTouched = event.target.closest("[data-retire-chart]");
  if (retireChartTouched) showRetireChartYear(retireYearAtTouch(retireChartTouched, event.clientX));
});
document.addEventListener("pointermove", (event) => { if (retireChartTouched) showRetireChartYear(retireYearAtTouch(retireChartTouched, event.clientX)); });
for (const endOfTouch of ["pointerup", "pointercancel"]) document.addEventListener(endOfTouch, () => { retireChartTouched = null; });
document.addEventListener("keydown", (event) => {
  const chart = event.target.closest && event.target.closest("[data-retire-chart]");
  const move = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[event.key];
  if (!chart || !move) return;
  event.preventDefault();
  showRetireChartYear(Number(chart.getAttribute("aria-valuenow")) + move);
});

document.addEventListener("click", (event) => {
  const tapped = (name) => event.target.closest(`[data-retire-${name}]`);
  const toggle = tapped("toggle");
  if (toggle) return toggleRetireRow(toggle.dataset.retireToggle);
  const edit = tapped("edit");
  if (edit) return editRetirementDetail(edit.dataset.retireEdit);
  if (tapped("play-open")) return openRetirePlay();
  if (tapped("settings-open")) return openRetireSettings();
  const typed = tapped("type");
  if (typed) return typeRetireTry(typed.dataset.retireType);
  const group = tapped("group");
  if (group) { retireSettingGroup = group.dataset.retireGroup; return drawRetireSettings(); }
  if (tapped("keep-plan")) return keepRetirementPlan();
  if (tapped("reset")) { retireDraft = null; retireTriedStocks = null; return redrawRetirePlay(); }
  const way = tapped("use");
  if (way) return saveRetirementPlan(JSON.parse(way.dataset.retireUse), way.dataset.message);
});

// ---- Editing one thing at a time, in the usual edit sheet ----
function openRetireEditor(editor, afterSave) {
  openSetupItemSheet({ accent: RETIRE_ACCENT, className: "retire-editor", ...editor }, afterSave);
}

function retirePutInFields(plan, hasSalary) {
  return [
    { id: "mode", label: "As", value: plan.mode, chips: [["percent", "% of pay", RETIRE_ACCENT], ["amount", "Dollars", RETIRE_ACCENT]] },
    { id: "percent", label: "Each paycheck", value: plan.percent, isMoney: true, suffix: "%", showIf: (typed) => typed.mode === "percent", hint: hasSalary ? "" : "Add your salary first, in Settings." },
    { id: "amount", label: "Amount", value: plan.amount, isMoney: true, prefix: "$", showIf: (typed) => typed.mode === "amount" },
    { id: "per", label: "Every", value: plan.per, showIf: (typed) => typed.mode === "amount", columns: 3, chips: RETIRE_PER_CHOICES.map(([value]) => [value, value[0].toUpperCase() + value.slice(1), RETIRE_ACCENT]) }];
}

function readRetirePutIn(values) {
  if (values.mode === "percent") return values.percent >= 0 && values.percent <= 100 ? { changes: { mode: "percent", percent: Math.round(values.percent * 10) / 10 }, error: "" } : { error: "Pick a number from 0 to 100." };
  return values.amount >= 0 ? { changes: { mode: "amount", amount: values.amount, per: values.per }, error: "" } : { error: "Type an amount." };
}

function editRetirementDetail(kind) {
  const settings = loadSettings();
  const retirement = { ...(settings.retirement || {}) };
  const plan = retirementPlanOf(settings);
  const today = todayText();
  const hasBirthday = Boolean(retirement.birth_date);
  const birthdayProblem = (birthDate) => (!birthDate ? "Pick a date." : birthDate >= today ? "Pick a day in the past." : "");
  const editors = {
    balance: { title: "What you've saved", icon: "&#127749;", fields: [{ id: "balance", label: "All retirement accounts", prefix: "$", value: retirement.balance ?? "", isMoney: true, hint: "Link an account and this fills itself." }],
      save: (values) => { retirement.balance = Number.isFinite(values.balance) ? values.balance : null; }, done: "Balance saved." },
    salary: { title: "Salary", icon: "&#128188;", fields: [{ id: "salary", label: "A year, before taxes", prefix: "$", value: retirement.salary || "", isMoney: true }],
      save: (values) => { retirement.salary = values.salary > 0 ? Math.round(values.salary) : null; }, done: "Salary saved." },
    birthday: { title: "Birthday", icon: "&#127874;", fields: [{ id: "birth", label: "Your birthday", value: retirement.birth_date || "", type: "date" }],
      save: (values) => { const problem = birthdayProblem(values.birth); if (problem) return problem; retirement.birth_date = values.birth; }, done: "Birthday saved." },
    // With a birthday you pick an age; without one, years from now. Adding the birthday here keeps the same retirement day.
    retirewhen: { title: "When you retire", icon: "&#127749;", fields: [
        { id: "when", label: hasBirthday ? "Age" : "Years from now", value: hasBirthday ? retirementPicture(settings).retireAge : plan.retire_in_years, isMoney: true },
        { id: "birth", label: "Your birthday", value: retirement.birth_date || "", type: "date" }],
      save: (values) => {
        const problem = hasBirthday || values.birth ? birthdayProblem(values.birth) : "";
        if (problem) return problem;
        const rule = RETIRE_SLIDERS[hasBirthday ? "retire_age" : "retire_in_years"];
        const when = Math.round(values.when);
        const lowest = hasBirthday ? Math.max(rule.lowest, Math.ceil(ageOn(values.birth, today))) : rule.lowest;
        if (!(when >= lowest && when <= rule.highest)) return `Pick a number from ${lowest} to ${rule.highest}.`;
        const changes = hasBirthday ? { retire_age: when } : { retire_in_years: when };
        if (!hasBirthday && values.birth && when !== plan.retire_in_years) changes.retire_age = Math.max(RETIRE_SLIDERS.retire_age.lowest, Math.min(RETIRE_SLIDERS.retire_age.highest, Math.round(ageOn(values.birth, today) + when)));
        if (values.birth) retirement.birth_date = values.birth;
        retirement.plan = { ...plan, ...changes };
      }, done: "Saved when you retire." },
    putin: { title: "You put in", icon: "&#128176;", fields: retirePutInFields(plan, Boolean(retirementSalary(settings).amount)),
      save: (values) => { const read = readRetirePutIn(values); if (read.error) return read.error; retirement.plan = { ...plan, ...read.changes }; }, done: "Saved what you put in." },
    growth: { title: "Grows each year", icon: "&#128200;", fields: [{ id: "growth", label: "Each year", value: plan.return_percent, isMoney: true, suffix: "%", hint: "7% is a common long-run guess." }],
      save: (values) => { if (!(values.growth >= 0 && values.growth <= 15)) return "Pick a number from 0 to 15."; retirement.plan = { ...plan, return_percent: Math.round(values.growth * 10) / 10 }; }, done: "Growth saved." },
    match: { title: "Employer match", icon: "&#127873;", fields: [
        { id: "rate", label: "Work adds", value: retirement.match_rate || 0, type: "number", suffix: "% of yours" },
        { id: "upto", label: "Up to", value: retirement.match_up_to || 0, type: "number", suffix: "% of pay" }],
      save: (values) => { retirement.match_rate = Math.max(0, Number(values.rate) || 0); retirement.match_up_to = Math.max(0, Number(values.upto) || 0); }, done: "Employer match saved." },
    freestock: { title: "Free stock", icon: "&#127775;", fields: [
        { id: "mode", label: "Work adds", value: retirement.free_stock_mode === "percent" ? "percent" : "amount", chips: [["amount", "Dollars", RETIRE_ACCENT], ["percent", "% of my check", RETIRE_ACCENT]] },
        { id: "stock", label: "Each paycheck", prefix: "$", value: retirement.free_stock_per_paycheck || "", isMoney: true, showIf: (typed) => typed.mode !== "percent" },
        { id: "stockpercent", label: "Of each paycheck", suffix: "%", value: retirement.free_stock_percent || "", isMoney: true, showIf: (typed) => typed.mode === "percent", hint: "Counted from your take-home pay." }],
      save: (values) => {
        if (values.mode === "percent" && values.stockpercent !== "" && !(values.stockpercent >= 0 && values.stockpercent <= 100)) return "Pick a number from 0 to 100.";
        retirement.free_stock_mode = values.mode === "percent" ? "percent" : "amount";
        if (values.mode === "percent") retirement.free_stock_percent = values.stockpercent > 0 ? Math.round(values.stockpercent * 100) / 100 : 0;
        else retirement.free_stock_per_paycheck = values.stock > 0 ? Math.round(values.stock * 100) / 100 : 0;
      }, done: "Free stock saved." },
    goal: { title: "Your goal", icon: "&#127937;", fields: [{ id: "goal", label: "How much you want saved", prefix: "$", value: retirementPicture(settings).goal, isMoney: true }],
      save: (values) => { if (!(values.goal > 0)) return "Type an amount."; retirement.plan = { ...plan, goal_amount: Math.round(values.goal), goal_source: "amount" }; }, done: "Goal saved." },
  };
  const editor = editors[kind];
  if (!editor) return;
  openRetireEditor({ title: editor.title, icon: editor.icon, fields: editor.fields, save: editor.save }, () => {
    settings.retirement = retirement;
    saveSettings(settings);
    showEverything();
    redrawRetirePlay();
    showToast(editor.done);
  });
}
