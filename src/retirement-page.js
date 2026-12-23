// The Retirement tab, in layers: one answer first (a ring: are you on track?), three glance chips, then short rows that
// open in place, one at a time. Chips open a small sheet. "What if?" tries numbers without touching your plan until you
// tap Keep this plan (saved in settings.retirement.plan). The math is in retirement.js.
// Pay comes from your settings: salary (typed here, or worked out from your hourly rate) and how often you are paid.

const RETIRE_DEFAULT_PLAN = { mode: "percent", percent: 6, amount: 50, per: "paycheck", retire_age: 65, retire_in_years: 30, return_percent: 7, goal_share: 80, goal_amount: 1000000 };
const RETIRE_FREQUENCY_NAMES = { weekly: "weekly", biweekly: "every 2 weeks", semimonthly: "twice a month", monthly: "monthly" };
const RETIRE_PER_CHOICES = [["paycheck", "a paycheck"], ["week", "a week"], ["month", "a month"]];
const RETIRE_ACCENT = "#fb923c";
const RETIRE_ESTIMATE_NOTE = `<div class="retire-note">An estimate, not financial advice.</div>`;
let retireDraft = null; // the numbers you are trying in What if?, before you keep them
let retireOpenRow = null; // the one row that is open now
let retireRingShown = { today: 0, plan: 0 }; // what the ring shows now, so it glides from there to the next value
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

// Everything the tab shows, worked out once from settings. planChanges = numbers being tried in What if?.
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
  const freeYearly = (retirement.free_stock_per_paycheck || 0) * checksPerYear;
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

function retireYearsToGo(picture) {
  const years = Math.round(picture.months / 12);
  return years < 1 ? "less than a year to go" : `${years} year${years === 1 ? "" : "s"} to go`;
}

function retirePutInText(plan) {
  return plan.mode === "percent" ? `${plan.percent}% of pay` : `${formatMoney(plan.amount).replace(/\.00$/, "")} ${RETIRE_PER_CHOICES.find(([value]) => value === plan.per)[1]}`;
}

function retireIcon(name) {
  const paths = {
    chevron: '<path d="M6 9l6 6 6-6"/>', next: '<path d="M9 6l6 6-6 6"/>', pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    ahead: '<path d="M12 19V5M6 11l6-6 6 6"/>', ontrack: '<path d="M5 13l4 4L19 7"/>', close: '<path d="M5 15l5-5 4 4 6-7"/>', behind: '<path d="M12 6v7M12 17.5v.01"/>',
  };
  return `<svg class="retire-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
}

// Words and an icon for how the plan compares with the target (never color alone).
function retireStatusOf(picture) {
  const share = picture.goal > 0 ? picture.projection.final / picture.goal : 0;
  if (share >= 1.15) return { key: "ahead", label: "Ahead", good: true };
  if (share >= 1) return { key: "ontrack", label: "On track", good: true };
  if (share >= 0.85) return { key: "close", label: "Almost there", good: false };
  return { key: "behind", label: "Behind", good: false };
}

function retirePillHtml(status, text = status.label) {
  return `<span class="retire-pill${status.good ? " is-good" : ""}">${retireIcon(status.key)}${text}</span>`;
}

// ---- The first screen: the ring and one sentence ----
const RETIRE_RING_LENGTH = 2 * Math.PI * 100;

function retireRingShares(picture) {
  const shareOfGoal = (amount) => (picture.goal > 0 ? Math.max(0, Math.min(1, amount / picture.goal)) : 0);
  return { today: shareOfGoal(picture.balance), plan: shareOfGoal(picture.projection.final) };
}

// Bright arc = what you have today. Soft arc = where your plan takes you. The full circle = your target.
function retireRingHtml(shares) {
  const arc = (key, className) => `<circle class="${className}" data-retire-ring="${key}" cx="112" cy="112" r="100" pathLength="${RETIRE_RING_LENGTH}" stroke-dasharray="${RETIRE_RING_LENGTH}" style="stroke-dashoffset:${retireRingOffset(shares[key])};opacity:${shares[key] > 0 ? 1 : 0}"/>`;
  return `<svg class="retire-ring" viewBox="0 0 224 224" aria-hidden="true"><circle class="retire-ring-track" cx="112" cy="112" r="100"/>${arc("plan", "retire-ring-plan")}${arc("today", "retire-ring-today")}</svg>`;
}

function retireRingOffset(share) {
  return RETIRE_RING_LENGTH * (1 - (share > 0 ? Math.max(share, 0.004) : 0));
}

function retireNeedsStart(picture) {
  return !(picture.balance > 0) && !(picture.amounts.total > 0);
}

function retireNowHtml(picture) {
  if (retireNeedsStart(picture)) return retireStartHtml(picture);
  const { retirement, projection, goal, balance } = picture;
  const status = retireStatusOf(picture);
  const shares = retireRingShares(picture);
  const balanceText = formatMoney(balance);
  const sizeClass = balanceText.length > 13 ? " is-tiny" : balanceText.length > 11 ? " is-long" : "";
  const inside = `<span class="retire-ring-label">Saved today</span><span class="retire-balance${sizeClass}" data-retire-balance="${balance}">${moneyHtml(balance)}</span>
    <span class="retire-source">${retirement.linked ? `<i class="retire-live-dot"></i>Live from your bank` : `${retireIcon("pencil")}Edit`}</span>`;
  const center = retirement.linked ? `<div class="retire-ring-center">${inside}</div>` : `<button class="retire-ring-center" data-retire-edit="balance" aria-label="Saved today ${balanceText}. Edit">${inside}</button>`;
  const missing = !retirement.birth_date ? ["birthday", "Add your birthday to see real ages"] : !picture.salary.amount ? ["salary", "Add your salary to plan in % of pay"] : null;
  return `<div class="tile retire-hero">
    <div class="retire-ring-box">${retireRingHtml(shares)}${center}</div>
    <div class="retire-answer">${retirePillHtml(status)}
      <p>${status.good ? "On track to have about" : "Heading for about"} <b>${retireShort(projection.final)}</b> ${retireWhenShort(picture)}</p>
      <div class="retire-key"><span><i class="is-today"></i>Today ${retireShareText(balance, goal)}</span><span><i class="is-plan"></i>Your plan ${retireShareText(projection.final, goal)}</span><span><i class="is-goal"></i>Target ${retireShort(goal)}</span></div></div>
    ${missing ? `<button class="retire-nudge" data-retire-edit="${missing[0]}"><span>${missing[1]}</span>${retireIcon("next")}</button>` : ""}
    ${RETIRE_ESTIMATE_NOTE}</div>`;
}

function retireShareText(amount, goal) {
  const percent = goal > 0 ? (amount / goal) * 100 : 0;
  return percent > 0 && percent < 1 ? "under 1%" : percent > 999 ? "over 999%" : `${Math.floor(percent)}%`;
}

// Nothing to work with yet: three small steps in place of a page of zeros.
function retireStartHtml(picture) {
  const step = (key, title, detail, isDone) => `<button class="retire-step${isDone ? " is-done" : ""}" data-retire-edit="${key}"><span class="retire-step-mark">${isDone ? retireIcon("ontrack") : ""}</span><span class="retire-row-text"><b>${title}</b><em>${detail}</em></span>${retireIcon("next")}</button>`;
  return `<div class="tile retire-hero is-start"><div class="retire-start-art" aria-hidden="true">&#127749;</div>
    <h2>Are you on track?</h2><p class="retire-start-text">Three quick answers and you'll know.</p>
    ${step("balance", "What you've saved", "Type it, or link the account", false)}
    ${step("birthday", "Your birthday", picture.currentAge === null ? "For real ages and dates" : `Age ${Math.floor(picture.currentAge)}`, picture.currentAge !== null)}
    ${step("salary", "Your salary", picture.salary.amount ? `${retireDollars(picture.salary.amount)} a year` : "Before taxes", Boolean(picture.salary.amount))}</div>`;
}

// Three numbers worth a glance; each opens a small sheet with the rest.
function retireNumbersHtml(picture) {
  if (retireNeedsStart(picture)) return "";
  const { amounts, projection } = picture;
  const workMonthly = (amounts.match + (amounts.free || 0)) / 12;
  const chip = (key, label, value, detail) => `<button class="retire-chip" data-retire-sheet="${key}"><span>${label}</span><b>${value}</b><em>${detail}</em></button>`;
  return `<div class="retire-glance">${chip("saving", "You save", retireShort(amounts.you / 12), "a month")}
    ${chip("work", "Work adds", workMonthly > 0 ? retireShort(workMonthly) : "Add", workMonthly > 0 ? "a month" : "match or stock")}
    ${chip("later", picture.currentAge === null ? "Later" : `At ${picture.retireAge}`, retireShort((projection.final * RETIREMENT_WITHDRAW_RATE) / 12), "a month")}</div>`;
}

// ---- The small sheets behind the three chips ----
function retireSplitHtml(projection) {
  const putInShare = projection.final > 0 ? Math.max(0, Math.min(100, (projection.putIn / projection.final) * 100)) : 100;
  return `<div class="retire-split" aria-hidden="true"><i style="width:${putInShare}%"></i></div>
    <div class="retire-legend"><span><i class="is-in"></i>Put in <b>${retireShort(projection.putIn)}</b></span><span><i class="is-growth"></i>Growth <b>${retireShort(Math.max(0, projection.growth))}</b></span></div>`;
}

function retireLineHtml(label, value, isTotal = false) {
  return `<div class="retire-line${isTotal ? " is-total" : ""}"><span>${label}</span><b>${value}</b></div>`;
}

const RETIRE_SHEETS = {
  saving: (picture) => {
    const { amounts, plan } = picture;
    return { title: "What goes in", icon: "&#128176;", big: formatMoney(amounts.perCheckYou + amounts.perCheckMatch + (amounts.perCheckFree || 0)), under: "each paycheck, all together",
      body: retireLineHtml(`You (${retirePutInText(plan)}${plan.mode === "amount" && amounts.percentOfPay !== null ? `, ${amounts.percentOfPay}% of pay` : ""})`, formatMoney(amounts.perCheckYou))
        + (amounts.match > 0 ? retireLineHtml("Match from work", formatMoney(amounts.perCheckMatch)) : "")
        + (amounts.free ? retireLineHtml("Free stock from work", formatMoney(amounts.perCheckFree)) : "")
        + retireLineHtml(`A year (${picture.checksPerYear} paychecks)`, retireDollars(amounts.total), true),
      button: ["putin", "Change what you put in"] };
  },
  work: (picture) => {
    const { amounts, retirement } = picture;
    const workYearly = amounts.match + (amounts.free || 0);
    return { title: "Work adds", icon: "&#127873;", big: workYearly > 0 ? retireDollars(workYearly) : "Nothing yet", under: workYearly > 0 ? "a year, on top of your pay" : "Many jobs match what you put in",
      body: `<div class="retire-rows">${retireSettingRowHtml("match", "Match", retirement.match_rate ? `${retireDollars(amounts.match)} a year` : "Add", retireMatchWords(picture))}
        ${retireSettingRowHtml("freestock", "Free company stock", amounts.free ? `${retireDollars(amounts.free)} a year` : "Add", amounts.free ? `${formatMoney(retirement.free_stock_per_paycheck)} a paycheck, not from your pay` : "If work gives you some")}</div>` };
  },
  later: (picture) => {
    const { projection } = picture;
    return { title: picture.currentAge === null ? "When you retire" : `At ${picture.retireAge}`, icon: "&#127749;", big: retireDollars(projection.final), under: `${monthAndYear(picture.retireDate)}, ${retireYearsToGo(picture)}`,
      body: retireSplitHtml(projection) + retireLineHtml("A month to live on", `about ${retireDollars((projection.final * RETIREMENT_WITHDRAW_RATE) / 12)}`, true)
        + `<div class="retire-note">Taking out 4% a year, a common rule of thumb. An estimate, not financial advice.</div>` };
  },
};

function openRetireSheet(key) {
  const sheet = RETIRE_SHEETS[key](retirementPicture(loadSettings()));
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet retire-sheet";
  cover.innerHTML = `<div class="date-box" role="dialog" aria-modal="true" aria-label="${escapeHtml(sheet.title)}"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:${RETIRE_ACCENT}">${sheet.icon}</span><span>${escapeHtml(sheet.title)}</span></div>
    <div class="retire-sheet-big${sheet.big.length > 13 ? " is-long" : ""}">${sheet.big}</div><div class="retire-sheet-under">${sheet.under}</div>${sheet.body}
    <div class="choice-list filter-actions">${sheet.button ? `<button class="choice-button is-wide is-apply" data-retire-edit="${sheet.button[0]}"><b>${sheet.button[1]}</b></button>` : ""}<button class="choice-button is-wide" data-retire-sheet-close><b>Done</b></button></div></div>`;
  cover.addEventListener("click", (event) => { if (event.target === cover || event.target.closest("[data-retire-sheet-close], [data-retire-edit]")) cover.remove(); });
  document.body.appendChild(cover);
}

// ---- Rows that open in place. Each shows its answer in plain words while closed. ----
function retireRowHtml(key, title, value, inside) {
  const [icon, color] = PAGE_BLOCKS.retire.looks[key];
  const isOpen = retireOpenRow === key;
  return `<div class="retire-fold${isOpen ? " is-open" : ""}" style="--fold-color:${color}">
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
  if (!retireOpenRow) return;
  document.getElementById("page-retire").style.setProperty("--retire-bar-height", `${document.getElementById("top-bar").offsetHeight}px`);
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

// The target: a number you type, or enough to pay you a share of today's pay.
function retireGoalHtml(picture) {
  const { goal, salary, plan } = picture;
  if (!goal) return "";
  const typedGoal = plan.goal_source === "amount" || !salary.amount;
  const choice = (isOn, attribute, label) => `<button class="${isOn ? "is-on" : ""}" aria-pressed="${isOn}" ${attribute}>${label}</button>`;
  const shareChips = salary.amount ? [60, 80, 100].map((share) => choice(!typedGoal && plan.goal_share === share, `data-retire-goal-share="${share}"`, `${share}%`)).join("") : "";
  const monthly = retireDollars((goal * RETIREMENT_WITHDRAW_RATE) / 12);
  return retireRowHtml("goal", "Your target", `${retireShort(goal)}, about ${retireShort((goal * RETIREMENT_WITHDRAW_RATE) / 12)} a month`,
    `<button class="retire-target" data-retire-edit="goal" aria-label="Your target ${retireDollars(goal)}. Edit"><b class="${goal >= 100000000 ? "is-long" : ""}">${retireDollars(goal)}</b>${retireIcon("pencil")}</button>
    <p class="retire-plain">Pays about <b>${monthly}</b> a month, from ${monthAndYear(picture.retireDate)}</p>
    <div class="retire-label">${salary.amount ? "Live on this much of today's pay" : "Pick any amount"}</div>
    <div class="retire-choices">${shareChips}${choice(typedGoal, `data-retire-edit="goal"`, "Other")}</div>`);
}

// Working backwards from the target: what to do to get there, one clear way per row.
function retireRouteHtml(picture) {
  const { goal, projection, goalAge, percentNeeded, salary, yearlyNeeded, lumpSum, amounts, checksPerYear } = picture;
  if (!goal || retireNeedsStart(picture)) return "";
  const row = (title, detail, button = "") => `<div class="retire-way"><span class="retire-row-text"><b>${title}</b><em>${detail}</em></span>${button}</div>`;
  const useButton = (attribute, label) => `<button class="retire-use" ${attribute} aria-label="${label}">Use</button>`;
  const workAdds = amounts.match + (amounts.free || 0);
  const workNames = [amounts.match > 0 && `Match ${retireDollars(amounts.match)}`, amounts.free && `${amounts.match > 0 ? "free" : "Free"} stock ${retireDollars(amounts.free)}`].filter(Boolean).join(" and ");
  const workRow = row(workAdds > 0 ? `Work already adds ${retireDollars(workAdds)} a year` : "Does work add anything?", workAdds > 0 ? `${workNames}, not from your pay` : "Add your match or free stock",
    workAdds > 0 ? "" : `<button class="retire-use" data-retire-sheet="work" aria-label="Add what work adds">Add</button>`);
  if (projection.final >= goal) {
    return retireRowHtml("route", "How to get there", "Just keep going", row("Keep going as you are", `Your plan lands ${retireShort(projection.final - goal)} above your ${retireShort(goal)} target`) + workRow + RETIRE_ESTIMATE_NOTE);
  }
  const rows = [];
  if (percentNeeded !== null) {
    rows.push(row(`Put in ${percentNeeded}% of pay`, `${formatMoney((salary.amount * percentNeeded) / 100 / checksPerYear)} a paycheck${workAdds > 0 ? ", plus what work adds" : ""}`, useButton(`data-retire-use-percent="${percentNeeded}"`, `Put in ${percentNeeded}% of pay`)));
  } else if (yearlyNeeded) {
    rows.push(row(`Put in ${retireDollars(yearlyNeeded)} a year in all`, `About ${formatMoney(yearlyNeeded / checksPerYear)} a paycheck, from you and work together`));
  }
  if (goalAge !== null) {
    const laterBy = Math.ceil(goalAge);
    const canUse = laterBy <= (picture.currentAge === null ? 60 : 90);
    const title = picture.currentAge === null ? `Or retire in ${laterBy} years` : `Or retire at ${laterBy}`;
    rows.push(row(title, "Keep putting in what you do now", canUse ? useButton(`data-retire-use-${picture.currentAge === null ? "years" : "age"}="${laterBy}"`, title.replace("Or r", "R")) : ""));
  }
  rows.push(row(`Or add ${retireDollars(lumpSum)} today`, "Once, then change nothing else"));
  const summary = percentNeeded !== null ? `${retireShort(goal - projection.final)} short. Put in ${percentNeeded}% to close it` : `${retireShort(goal - projection.final)} short of your target`;
  return retireRowHtml("route", "How to get there", summary, `<div class="retire-label">Any one of these gets you to ${retireShort(goal)}</div>` + rows.join("") + workRow + RETIRE_ESTIMATE_NOTE);
}

// ---- The growth line: drag or tap along it to read any year ----
function retireChartPoints(picture) {
  return picture.projection.path.map((value, year) => ({ value, months: Math.min(year * 12, picture.months) }));
}

function retireChartHtml(picture) {
  if (retireNeedsStart(picture)) return "";
  const points = retireChartPoints(picture);
  const { projection, goal, months } = picture;
  if (points.length < 2) return retireRowHtml("chart", "How it grows", "You're there", `<p class="retire-plain">You've reached the age you picked. Pick a later one to see it grow.</p>`);
  const top = Math.max(projection.final, picture.balance, 1) * 1.12;
  const place = (point) => `${((point.months / months) * 300).toFixed(1)},${(150 - (point.value / top) * 150).toFixed(1)}`;
  const line = points.map(place).join(" ");
  const goalHeight = goal > 0 && goal <= top ? (1 - goal / top) * 100 : null;
  return retireRowHtml("chart", "How it grows", `${retireShort(picture.balance)} today, ${retireShort(projection.final)} ${retireWhenShort(picture)}`,
    `<div class="retire-scrub-read" data-retire-scrub-read aria-hidden="true"></div>
    <div class="retire-chart" data-retire-chart role="slider" tabindex="0" aria-label="Balance by year" aria-valuemin="0" aria-valuemax="${points.length - 1}" aria-valuenow="${points.length - 1}">
      <svg viewBox="0 0 300 150" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="retire-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--fold-color)" stop-opacity="0.34"/><stop offset="1" stop-color="var(--fold-color)" stop-opacity="0"/></linearGradient></defs>
        <polygon points="0,150 ${line} 300,150" fill="url(#retire-fill)"/><polyline class="retire-chart-line" points="${line}"/></svg>
      ${goalHeight !== null ? `<i class="retire-chart-goal${goalHeight < 14 ? " is-high" : ""}" style="top:${goalHeight}%"><span>Target ${retireShort(goal)}</span></i>` : ""}
      <i class="retire-chart-stem" data-retire-stem></i><i class="retire-chart-dot" data-retire-dot></i></div>
    <div class="retire-axis"><span>Now</span><span>Drag to look around</span><span>${picture.currentAge === null ? monthAndYear(picture.retireDate).slice(-4) : `Age ${picture.retireAge}`}</span></div>
    ${retireSplitHtml(projection)}${RETIRE_ESTIMATE_NOTE}`);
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

// ---- What if? Try numbers; your plan only changes when you keep them. ----
const RETIRE_TRY = {
  percent: { title: "You put in", label: "% of each paycheck", min: 0, max: 100, sliderMin: 0, sliderMax: 25, step: 0.5, done: (value) => `Putting in ${value}% of pay.` },
  amount: { title: "You put in", label: "Dollars", min: 0, max: 1000000, step: 10 },
  retire_age: { title: "Retire at", label: "Age", min: 30, max: 90, sliderMin: 40, sliderMax: 75, step: 1, done: (value) => `Retiring at ${value}.` },
  retire_in_years: { title: "Retire in", label: "Years from now", min: 1, max: 60, sliderMin: 5, sliderMax: 45, step: 1, done: (value) => `Retiring in ${value} years.` },
  return_percent: { title: "Grows each year", label: "% a year", min: 0, max: 15, sliderMin: 2, sliderMax: 10, step: 0.5, done: (value) => `Growth set to ${value}% a year.` },
};

function retireTryPicture() {
  return retirementPicture(loadSettings(), retireDraft);
}

function retireTryValue(key, picture) {
  return key === "retire_age" ? picture.retireAge : picture.plan[key];
}

function retireTryRange(key, picture) {
  const rule = RETIRE_TRY[key];
  const value = retireTryValue(key, picture);
  const lowest = key === "retire_age" ? Math.max(rule.min, Math.ceil(picture.currentAge)) : rule.min;
  return { lowest, sliderMin: Math.min(value, Math.max(rule.sliderMin, lowest)), sliderMax: Math.max(rule.sliderMax, Math.ceil(value), lowest + 1) };
}

function retireTryValueText(key, picture) {
  const value = retireTryValue(key, picture);
  return key === "amount" ? formatMoney(value).replace(/\.00$/, "") : key === "retire_age" ? `${value}` : key === "retire_in_years" ? `${value} years` : `${value}%`;
}

function retireTryControlHtml(key, picture, extra = "") {
  const rule = RETIRE_TRY[key];
  const isLocked = key === "percent" && !picture.salary.amount;
  const range = key === "amount" ? null : retireTryRange(key, picture);
  const stepButton = (direction, sign, word) => `<button class="retire-stepper" data-retire-step="${key}" data-direction="${direction}" aria-label="${rule.title}: ${word}"${isLocked ? " disabled" : ""}>${sign}</button>`;
  return `<div class="retire-control"><div class="retire-control-top"><span>${rule.title}</span><button class="retire-value" data-retire-exact="${key}" aria-label="${rule.title}: type a number"${isLocked ? " disabled" : ""}><b data-retire-value="${key}">${retireTryValueText(key, picture)}</b>${retireIcon("pencil")}</button></div>
    <div class="retire-slide${range ? "" : " is-plain"}">${stepButton(-1, "&minus;", "less")}${range ? `<input type="range" aria-label="${rule.title}" min="${range.sliderMin}" max="${range.sliderMax}" step="${rule.step}" value="${retireTryValue(key, picture)}" data-retire-slider="${key}"${isLocked ? " disabled" : ""}>` : extra}${stepButton(1, "+", "more")}</div>`;
}

function retirePlanHtml(picture) {
  const trying = retireTryPicture();
  const { plan } = trying;
  const mode = `<div class="retire-choices is-two">${[["percent", "% of pay"], ["amount", "Dollars"]].map(([value, label]) => `<button class="${plan.mode === value ? "is-on" : ""}" aria-pressed="${plan.mode === value}" data-retire-mode="${value}">${label}</button>`).join("")}</div>`;
  const perChoices = `<div class="retire-choices">${RETIRE_PER_CHOICES.map(([value, label]) => `<button class="${plan.per === value ? "is-on" : ""}" aria-pressed="${plan.per === value}" data-retire-per="${value}" aria-label="${label}">${value[0].toUpperCase() + value.slice(1)}</button>`).join("")}</div>`;
  return retireRowHtml("plan", "What if?", `${retirePutInText(picture.plan)}, retire ${retireWhenShort(picture)}`,
    `<div class="retire-result" data-retire-result aria-live="polite"></div>
    ${plan.mode === "percent" ? retireTryControlHtml("percent", trying) : retireTryControlHtml("amount", trying, perChoices)}<div class="retire-readout" data-retire-read="putin"></div>${mode}</div>
    ${retireTryControlHtml(trying.currentAge === null ? "retire_in_years" : "retire_age", trying)}<div class="retire-readout" data-retire-read="when"></div></div>
    ${retireTryControlHtml("return_percent", trying)}<div class="retire-readout">7% is about the long-run stock average after inflation, so amounts read in today's dollars</div></div>
    <div class="retire-keep" data-retire-keep><button class="retire-keep-yes" data-retire-keep-plan>Keep this plan</button><button class="retire-keep-no" data-retire-reset>Put it back</button></div>
    ${RETIRE_ESTIMATE_NOTE}`);
}

// Only the words and values change while you slide, so your finger keeps its place.
function fillRetireTry() {
  const resultBox = document.querySelector("[data-retire-result]");
  if (!resultBox) return;
  const saved = retirementPicture(loadSettings());
  const trying = retireTryPicture();
  const difference = trying.projection.final - saved.projection.final;
  const status = retireStatusOf(trying);
  const isChanged = Boolean(retireDraft) && Object.entries(retireDraft).some(([key, value]) => saved.plan[key] !== value);
  const reach = trying.projection.final >= trying.goal ? `Reaches your ${retireShort(trying.goal)} target` : `${retireShort(trying.goal - trying.projection.final)} short of ${retireShort(trying.goal)}`;
  const comparison = !isChanged ? "Your plan now" : Math.abs(difference) < 1 ? "Same as your plan now" : `${retireShort(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than your plan now`;
  resultBox.innerHTML = `<p><b>${retireShort(trying.projection.final)}</b> ${retireWhenShort(trying)}</p><span>${comparison}</span>${retirePillHtml(status, reach)}`;
  for (const valueBox of document.querySelectorAll("[data-retire-value]")) valueBox.textContent = retireTryValueText(valueBox.dataset.retireValue, trying);
  const words = { putin: retirePutInWords(trying), when: `${monthAndYear(trying.retireDate)}, ${retireYearsToGo(trying)}` };
  for (const [key, text] of Object.entries(words)) document.querySelector(`[data-retire-read="${key}"]`).innerHTML = text;
  for (const slider of document.querySelectorAll("[data-retire-slider]")) {
    slider.value = retireTryValue(slider.dataset.retireSlider, trying);
    slider.setAttribute("aria-valuetext", retireTryValueText(slider.dataset.retireSlider, trying));
    slider.style.setProperty("--fill", `${((slider.value - slider.min) / (slider.max - slider.min)) * 100}%`);
  }
  const keepBar = document.querySelector("[data-retire-keep]");
  keepBar.classList.toggle("is-shown", isChanged);
  keepBar.inert = !isChanged;
}

function retirePutInWords(picture) {
  const { amounts, plan, salary, retirement } = picture;
  if (!salary.amount && plan.mode === "percent") return `<button class="retire-inline" data-retire-edit="salary">Add your salary to use this</button>`;
  const yours = `${formatMoney(amounts.perCheckYou)} a paycheck${plan.mode === "amount" && amounts.percentOfPay !== null ? `, ${amounts.percentOfPay}% of pay` : ""}`;
  return retirement.match_rate && salary.amount ? `${yours}. ${retireMatchWords(picture)}` : yours;
}

// Says when part of the match is left on the table.
function retireMatchWords(picture) {
  const { retirement, amounts, salary, checksPerYear } = picture;
  if (!retirement.match_rate) return "If work matches what you put in";
  if (!salary.amount) return `${retirement.match_rate}% up to ${retirement.match_up_to}% of pay`;
  const fullMatch = retirementYearlyAmounts({ salary: salary.amount, checksPerYear, mode: "percent", percent: retirement.match_up_to, matchRate: retirement.match_rate, matchUpTo: retirement.match_up_to }).match;
  const missing = Math.max(0, Math.round(fullMatch - amounts.match));
  return missing > 0 ? `Put in ${retirement.match_up_to}% to get ${retireDollars(missing)} more a year from work` : "You're getting the full match";
}

function tryRetirement(changes) {
  retireDraft = { ...(retireDraft || {}), ...changes };
}

// Re-draws the What if? row (its controls changed), leaving everything else alone.
function redrawRetireTry() {
  const box = document.querySelector('[data-retire-block="plan"]');
  if (box) box.innerHTML = retirePlanHtml(retirementPicture(loadSettings()));
  fillRetireTry();
}

function typeRetireExact(key, isForPlan = false) {
  const rule = RETIRE_TRY[key];
  const picture = isForPlan ? retirementPicture(loadSettings()) : retireTryPicture();
  const lowest = key === "amount" ? rule.min : retireTryRange(key, picture).lowest;
  let chosen = null;
  openSetupItemSheet({
    title: rule.title, icon: "&#9999;&#65039;", accent: RETIRE_ACCENT, saveLabel: isForPlan ? "Save" : "Try it",
    fields: [{ id: "value", label: key === "amount" ? rule.label : `${rule.label} (${lowest} to ${rule.max})`, isMoney: true, value: retireTryValue(key, picture) ?? "" }],
    save: (values) => {
      if (!Number.isFinite(values.value) || values.value < lowest || values.value > rule.max) return `Pick a number from ${lowest} to ${rule.max.toLocaleString("en-US")}.`;
      chosen = key === "amount" ? Math.round(values.value * 100) / 100 : rule.step === 1 ? Math.round(values.value) : Math.round(values.value * 10) / 10;
      return "";
    },
  }, () => {
    if (isForPlan) return saveRetirementPlan({ [key]: chosen }, rule.done(chosen));
    tryRetirement({ [key]: chosen });
    redrawRetireTry();
    showToast("Trying it. Tap Keep this plan to save.");
  });
}

// ---- What you own, the two tools, and every setting ----
function retireHoldingsRowHtml() {
  const summary = holdingsSummary(loadHoldings().holdings);
  const change = changeThisMonth(loadHoldingsHistory(), todayText());
  const value = !summary.holdings.length ? "No investments linked yet" : `${retireShort(summary.total)}${change ? `, ${change > 0 ? "up" : "down"} ${retireShort(Math.abs(change))} this month` : ` in ${summary.holdings.length} investment${summary.holdings.length === 1 ? "" : "s"}`}`;
  return retireRowHtml("holdings", "What you own", value, holdingsBlockHtml());
}

function retireSettingRowHtml(key, label, value, note) {
  return `<button class="retire-setting" data-retire-edit="${key}"><span class="retire-row-text"><b>${label}</b><em>${note}</em></span><span class="retire-setting-value">${value}</span>${retireIcon("next")}</button>`;
}

function retireDetailsHtml(picture) {
  const { retirement, salary, plan, currentAge } = picture;
  const salaryNote = { hourly: "From your hourly rate", typed: "Before taxes", paycheck: "From your paycheck", none: "Before taxes" }[salary.from];
  const known = [currentAge !== null && `Age ${Math.floor(currentAge)}`, salary.amount && `${retireShort(salary.amount)} salary`, `${plan.return_percent}% growth`].filter(Boolean).join(", ");
  const summary = currentAge === null && !salary.amount ? "Birthday, salary and growth" : known;
  return retireRowHtml("details", "Assumptions", summary, `<div class="retire-rows">
    ${retirement.linked ? `<div class="retire-setting is-fixed"><span class="retire-row-text"><b>Balance</b><em>From your last refresh</em></span><span class="retire-setting-value">${retireShort(picture.balance)}</span></div>` : retireSettingRowHtml("balance", "Balance", retirement.balance == null ? "Add" : retireShort(retirement.balance), "Typed by you")}
    ${retireSettingRowHtml("birthday", "Birthday", currentAge === null ? "Add" : `Age ${Math.floor(currentAge)}`, "For ages and dates")}
    ${retireSettingRowHtml("salary", "Salary", salary.amount ? retireDollars(salary.amount) : "Add", salaryNote)}
    ${retireSettingRowHtml("putin", "You put in", retirePutInText(plan), "Out of your pay")}
    ${retireSettingRowHtml("match", "Employer match", retirement.match_rate ? `${retirement.match_rate}% up to ${retirement.match_up_to}%` : "None", "Free money from work")}
    ${retireSettingRowHtml("freestock", "Free company stock", retirement.free_stock_per_paycheck > 0 ? formatMoney(retirement.free_stock_per_paycheck) : "None", retirement.free_stock_per_paycheck > 0 ? "Each paycheck, from work" : "If work gives you some")}
    ${retireSettingRowHtml("retirewhen", currentAge === null ? "Retire in" : "Retire at", currentAge === null ? `${plan.retire_in_years} years` : picture.retireAge, monthAndYear(picture.retireDate))}
    ${retireSettingRowHtml("growth", "Grows each year", `${plan.return_percent}%`, "7% is the long-run average")}
    <div class="retire-setting is-fixed"><span class="retire-row-text"><b>Paid</b><em>${picture.checksPerYear} times a year, from Set up</em></span><span class="retire-setting-value">${RETIRE_FREQUENCY_NAMES[picture.frequency] || escapeHtml(picture.frequency)}</span></div></div>
    <div class="retire-note">Real growth goes up and down. Estimates only, not financial advice.</div>`);
}

function retireBlocks(picture) {
  return { now: retireNowHtml(picture), numbers: retireNumbersHtml(picture), goal: retireGoalHtml(picture), route: retireRouteHtml(picture), chart: retireChartHtml(picture), plan: retirePlanHtml(picture), holdings: retireHoldingsRowHtml(),
    tools: retireRowHtml("tools", "Mix and taxes", `${currentStocksPercent()}% stocks, Roth or pre-tax`, retireToolsHtml()), details: retireDetailsHtml(picture) };
}

function showRetirementPage(settings) {
  const picture = retirementPicture(settings);
  document.getElementById("page-retire").innerHTML = Object.entries(retireBlocks(picture)).map(([key, html]) => `<div data-page-block="${key}" data-retire-block="${key}">${html}</div>`).join("");
  fillRetireTry();
  showRetireChartYear(Infinity);
  glideRetireRing(retireRingShares(picture));
}

// The ring glides from what it showed last to the new value (from empty the first time you open the tab).
function glideRetireRing(shares) {
  const arcs = document.querySelectorAll("[data-retire-ring]");
  if (!arcs.length || document.getElementById("page-retire").hidden) return;
  if (retireMotionIsOff()) { retireRingShown = shares; return; }
  for (const arc of arcs) arc.style.strokeDashoffset = retireRingOffset(retireRingShown[arc.dataset.retireRing]);
  arcs[0].getBoundingClientRect(); // the browser takes note of the start, so the change below glides
  for (const arc of arcs) arc.style.strokeDashoffset = retireRingOffset(shares[arc.dataset.retireRing]);
  retireRingShown = shares;
}

// The first time you open the tab: the ring fills and the balance counts up.
function playRetireFirstLook() {
  retireFirstLookDone = true;
  const settings = loadSettings();
  if (!settings) return;
  glideRetireRing(retireRingShares(retirementPicture(settings)));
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
  retireDraft = null;
  saveSettings(settings);
  showRetirementPage(settings);
  if (message) showToast(message);
}

document.addEventListener("input", (event) => {
  const slider = event.target.closest("[data-retire-slider]");
  if (!slider) return;
  tryRetirement({ [slider.dataset.retireSlider]: Number(slider.value) });
  fillRetireTry();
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
  const sheet = tapped("sheet");
  if (sheet) return openRetireSheet(sheet.dataset.retireSheet);
  const edit = tapped("edit");
  if (edit) return editRetirementDetail(edit.dataset.retireEdit);
  const exact = tapped("exact");
  if (exact) return typeRetireExact(exact.dataset.retireExact);
  const stepButton = tapped("step");
  if (stepButton) return stepRetireTry(stepButton.dataset.retireStep, Number(stepButton.dataset.direction));
  const mode = tapped("mode");
  if (mode) { tryRetirement({ mode: mode.dataset.retireMode }); return redrawRetireTry(); }
  const per = tapped("per");
  if (per) { tryRetirement({ per: per.dataset.retirePer }); return redrawRetireTry(); }
  if (tapped("keep-plan")) return saveRetirementPlan(retireDraft || {}, "Saved. This is your plan now.");
  if (tapped("reset")) { retireDraft = null; redrawRetireTry(); return showToast("Back to your plan."); }
  const goalShare = tapped("goal-share");
  if (goalShare) return saveRetirementPlan({ goal_share: Number(goalShare.dataset.retireGoalShare), goal_source: "share" }, `Target: ${goalShare.dataset.retireGoalShare}% of your pay each year.`);
  const usePercent = tapped("use-percent");
  if (usePercent) return saveRetirementPlan({ mode: "percent", percent: Number(usePercent.dataset.retireUsePercent) }, `Putting in ${usePercent.dataset.retireUsePercent}% of pay.`);
  const useAge = tapped("use-age");
  if (useAge) return saveRetirementPlan({ retire_age: Number(useAge.dataset.retireUseAge) }, `Retiring at ${useAge.dataset.retireUseAge}.`);
  const useYears = tapped("use-years");
  if (useYears) return saveRetirementPlan({ retire_in_years: Number(useYears.dataset.retireUseYears) }, `Retiring in ${useYears.dataset.retireUseYears} years.`);
});

// The round minus and plus beside each slider.
function stepRetireTry(key, direction) {
  const rule = RETIRE_TRY[key];
  const picture = retireTryPicture();
  const lowest = key === "amount" ? rule.min : retireTryRange(key, picture).lowest;
  const next = Math.round((retireTryValue(key, picture) + direction * rule.step) * 100) / 100;
  tryRetirement({ [key]: Math.max(lowest, Math.min(rule.max, next)) });
  const slider = document.querySelector(`[data-retire-slider="${key}"]`);
  const isPastSlider = slider && (retireDraft[key] > Number(slider.max) || retireDraft[key] < Number(slider.min));
  if (isPastSlider) redrawRetireTry(); else fillRetireTry();
}

// Tap any setting to change it in the usual edit sheet.
function editRetirementDetail(kind) {
  const settings = loadSettings();
  const retirement = { ...(settings.retirement || {}) };
  const plan = retirementPlanOf(settings);
  if (kind === "growth") return typeRetireExact("return_percent", true);
  if (kind === "retirewhen") return typeRetireExact(retirement.birth_date ? "retire_age" : "retire_in_years", true);
  const editors = {
    balance: { title: "What you've saved", icon: "&#127749;", fields: [{ id: "balance", label: "Retirement balance ($)", value: retirement.balance ?? "", isMoney: true, hint: "Add up every retirement account. Link one and this fills by itself." }],
      save: (values) => { retirement.balance = Number.isFinite(values.balance) ? values.balance : null; }, done: "Balance saved." },
    salary: { title: "Salary", icon: "&#128188;", fields: [{ id: "salary", label: "Yearly salary before taxes ($). Empty = use your hourly rate", value: retirement.salary || "", isMoney: true }],
      save: (values) => { retirement.salary = values.salary > 0 ? Math.round(values.salary) : null; }, done: "Salary saved." },
    birthday: { title: "Birthday", icon: "&#127874;", fields: [{ id: "birth", label: "Your birthday", value: retirement.birth_date || "", type: "date" }],
      save: (values) => { if (!values.birth) return "Pick a date."; retirement.birth_date = values.birth; }, done: "Birthday saved." },
    putin: { title: "You put in", icon: "&#128176;", fields: [
        { id: "mode", label: "Count it as", value: plan.mode, chips: [["percent", "% of pay", RETIRE_ACCENT], ["amount", "Dollars", RETIRE_ACCENT]] },
        { id: "percent", label: "% of each paycheck", value: plan.percent, isMoney: true, suffix: "%", showIf: (typed) => typed.mode === "percent", hint: retirementSalary(settings).amount ? "" : "Needs your salary, under Assumptions." },
        { id: "amount", label: "Dollars", value: plan.amount, isMoney: true, prefix: "$", showIf: (typed) => typed.mode === "amount" },
        { id: "per", label: "How often", value: plan.per, showIf: (typed) => typed.mode === "amount", chips: RETIRE_PER_CHOICES.map(([value, label]) => [value, label, RETIRE_ACCENT]) }],
      save: (values) => {
        if (values.mode === "percent") {
          if (!(values.percent >= 0 && values.percent <= 100)) return "Pick a number from 0 to 100.";
          retirement.plan = { ...plan, mode: "percent", percent: Math.round(values.percent * 10) / 10 };
        } else {
          if (!(values.amount >= 0)) return "Type an amount.";
          retirement.plan = { ...plan, mode: "amount", amount: values.amount, per: values.per };
        }
      }, done: "Saved what you put in." },
    match: { title: "Employer match", icon: "&#127873;", fields: [
        { id: "rate", label: "Work adds this % of what you put in (100 = dollar for dollar, 0 = none)", value: retirement.match_rate || 0, type: "number" },
        { id: "upto", label: "On up to this % of your pay", value: retirement.match_up_to || 0, type: "number" }],
      save: (values) => { retirement.match_rate = Math.max(0, Number(values.rate) || 0); retirement.match_up_to = Math.max(0, Number(values.upto) || 0); }, done: "Employer match saved." },
    freestock: { title: "Free company stock", icon: "&#127775;", fields: [{ id: "stock", label: "Free stock work adds each paycheck ($). It does not come out of your pay", value: retirement.free_stock_per_paycheck || "", isMoney: true }],
      save: (values) => { retirement.free_stock_per_paycheck = values.stock > 0 ? Math.round(values.stock * 100) / 100 : 0; }, done: "Free company stock saved." },
    goal: { title: "Your target", icon: "&#127937;", fields: [{ id: "goal", label: "How much you want to have at retirement ($)", value: plan.goal_amount, isMoney: true }],
      save: (values) => { if (!(values.goal > 0)) return "Type an amount."; retirement.plan = { ...plan, goal_amount: Math.round(values.goal), goal_source: "amount" }; }, done: "Target saved." },
  };
  const editor = editors[kind];
  if (!editor) return;
  openSetupItemSheet({ title: editor.title, icon: editor.icon, accent: RETIRE_ACCENT, fields: editor.fields, save: editor.save }, () => {
    if (retirement.plan !== (settings.retirement || {}).plan) retireDraft = null;
    settings.retirement = retirement;
    saveSettings(settings);
    showEverything();
    showToast(editor.done);
  });
}
