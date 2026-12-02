// The Retirement tab: today's balance (live when the bank link fills it), a picture of where it grows, and a plan you
// can play with: how much you put in (% of pay or a dollar amount), when you retire, and how fast it grows.
// Every number updates as you slide; letting go saves the plan in settings.retirement.plan. The math is in retirement.js.
// Pay comes from your settings: salary (typed here, or worked out from your hourly rate) and how often you are paid.

const RETIRE_DEFAULT_PLAN = { mode: "percent", percent: 6, amount: 50, per: "paycheck", retire_age: 65, retire_in_years: 30, return_percent: 7, goal_share: 80, goal_amount: 1000000 };
const RETIRE_FREQUENCY_NAMES = { weekly: "weekly", biweekly: "every 2 weeks", semimonthly: "twice a month", monthly: "monthly" };
let retireDraft = null; // the plan while you are sliding, before it is saved

function retirementPlanOf(settings) {
  return { ...RETIRE_DEFAULT_PLAN, ...((settings.retirement || {}).plan || {}), ...(retireDraft || {}) };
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

// Everything the tab shows, worked out once from settings plus the plan being slid.
function retirementPicture(settings) {
  const retirement = settings.retirement || {};
  const plan = retirementPlanOf(settings);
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
  if (Math.abs(amount) >= 1000000) return `$${(amount / 1000000).toFixed(amount >= 10000000 ? 0 : 1)}M`;
  if (Math.abs(amount) >= 10000) return `$${Math.round(amount / 1000)}K`;
  return retireDollars(amount);
}

function retireWhenText(picture) {
  return picture.currentAge === null ? `in ${Math.round(picture.months / 12)} years · ${monthAndYear(picture.retireDate)}` : `age ${picture.retireAge} · ${monthAndYear(picture.retireDate)}`;
}

// ---- The blocks (each one re-draws on its own while you slide; the sliders themselves are never re-drawn mid-slide)
function retireNowHtml(picture) {
  const { retirement, projection } = picture;
  return `<div class="tile retire-hero">
    <div class="retire-eyebrow"><span class="retire-badge">&#127749;</span>Retirement balance<span class="retire-live${retirement.linked ? " is-live" : ""}">${retirement.linked ? "&#9679; Live from your bank" : "Tap to update"}</span></div>
    <div class="huge-number">${retirement.linked ? formatMoney(picture.balance) : editableNumber("retirement.balance", "Retirement balance", retirement.balance, true)}</div>
    <div class="retire-arrow"><span>Today</span><i></i><span>At retirement</span></div>
    <div class="retire-then"><b>${retireDollars(projection.final)}</b><em>${retireWhenText(picture)}</em></div>
    <div class="small">About ${retireDollars((projection.final * RETIREMENT_WITHDRAW_RATE) / 12)} a month to live on</div></div>`;
}

function retireChartHtml(picture) {
  const { projection, goal, currentAge } = picture;
  const points = projection.path;
  if (points.length < 2) return "";
  const width = 320;
  const height = 130;
  const top = Math.max(projection.final, goal || 0, 1) * 1.08;
  const xy = (index, value) => `${((index / (points.length - 1)) * width).toFixed(1)},${(height - (value / top) * height).toFixed(1)}`;
  const line = points.map((value, index) => xy(index, value)).join(" ");
  const goalY = goal ? height - (goal / top) * height : null;
  const startLabel = currentAge === null ? "Now" : `Age ${Math.floor(currentAge)}`;
  const endLabel = currentAge === null ? `${Math.round(picture.months / 12)} yrs` : `Age ${picture.retireAge}`;
  const putInShare = projection.final > 0 ? Math.max(0, Math.min(100, (projection.putIn / projection.final) * 100)) : 100;
  return `<div class="tile retire-chart"><div class="retire-head"><b>How it grows</b></div>
    <svg viewBox="-4 -10 ${width + 8} ${height + 14}" preserveAspectRatio="none" class="retire-svg">
      <defs><linearGradient id="retire-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--retire-color)" stop-opacity="0.4"/><stop offset="1" stop-color="var(--retire-color)" stop-opacity="0"/></linearGradient></defs>
      <polygon points="0,${height} ${line} ${width},${height}" fill="url(#retire-fill)"/>
      <polyline points="${line}" fill="none" style="stroke:var(--retire-color)" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      ${goalY !== null ? `<line x1="0" x2="${width}" y1="${goalY}" y2="${goalY}" style="stroke:var(--muted-text)" stroke-width="1.5" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>` : ""}
      <circle cx="${width}" cy="${height - (projection.final / top) * height}" r="5" style="fill:var(--retire-color)"/></svg>
    <div class="retire-axis"><span>${startLabel}</span><span>${endLabel}</span></div>
    <div class="retire-split"><i style="width:${putInShare}%"></i></div>
    <div class="retire-legend"><span><i class="is-in"></i>Put in ${retireShort(projection.putIn)}</span><span><i class="is-growth"></i>Growth ${retireShort(Math.max(0, projection.growth))}</span></div></div>`;
}

function retirePlanHtml(picture) {
  const { plan } = picture;
  const ageSlider = picture.currentAge === null
    ? `<input type="range" min="5" max="45" step="1" value="${plan.retire_in_years}" data-retire-slider="retire_in_years">`
    : `<input type="range" min="${Math.max(40, Math.ceil(picture.currentAge))}" max="75" step="1" value="${picture.retireAge}" data-retire-slider="retire_age">`;
  const perChips = [["paycheck", "a paycheck"], ["week", "a week"], ["month", "a month"]].map(([value, label]) => `<button class="${plan.per === value ? "is-on" : ""}" data-retire-per="${value}">${label}</button>`).join("");
  return `<div class="tile retire-plan"><div class="retire-head"><b>Play with it</b></div>
    <div class="retire-control"><div class="retire-control-top"><span>You put in${plan.mode === "percent" && picture.salary.amount ? ` ${exactBubbleHtml("percent")}` : ""}</span><span class="retire-mode"><button class="${plan.mode === "percent" ? "is-on" : ""}" data-retire-mode="percent">% of pay</button><button class="${plan.mode === "amount" ? "is-on" : ""}" data-retire-mode="amount">$ amount</button></span></div>
      ${plan.mode === "percent"
        ? `<input type="range" min="0" max="25" step="0.5" value="${plan.percent}" data-retire-slider="percent"${picture.salary.amount ? "" : " disabled"}>`
        : `<div class="retire-amount"><span class="retire-dollar">$</span><input type="number" inputmode="decimal" value="${plan.amount}" data-retire-amount><span class="retire-per">${perChips}</span></div>`}
      <div class="retire-readout" data-retire-read="putin"></div>
      <div data-retire-read="match">${retireMatchHtml(picture)}</div></div>
    <div class="retire-control"><div class="retire-control-top"><span>Retire ${picture.currentAge === null ? "in" : "at"}</span>${exactBubbleHtml(picture.currentAge === null ? "retire_in_years" : "retire_age")}</div>${ageSlider}<div class="retire-readout" data-retire-read="when"></div></div>
    <div class="retire-control"><div class="retire-control-top"><span>Growth a year</span>${exactBubbleHtml("return_percent")}</div><input type="range" min="2" max="10" step="0.5" value="${plan.return_percent}" data-retire-slider="return_percent"><div class="retire-readout" data-retire-read="growth"></div></div></div>`;
}

// A small "type it" bubble beside a slider, for an exact number.
const RETIRE_EXACT = {
  percent: { title: "You put in", label: "% of each paycheck", min: 0, max: 100, done: (value) => `Putting in ${value}% of pay.` },
  retire_age: { title: "Retire at", label: "Age", min: 30, max: 90, whole: true, done: (value) => `Retiring at ${value}.` },
  retire_in_years: { title: "Retire in", label: "Years from now", min: 1, max: 60, whole: true, done: (value) => `Retiring in ${value} years.` },
  return_percent: { title: "Growth a year", label: "% a year", min: 0, max: 15, done: (value) => `Growth set to ${value}% a year.` },
};
function exactBubbleHtml(key) {
  return `<button class="exact-bubble" data-retire-exact="${key}">&#9998; Type</button>`;
}
function typeRetireExact(key) {
  const rule = RETIRE_EXACT[key];
  const picture = retirementPicture(loadSettings());
  const current = key === "retire_age" ? picture.retireAge : picture.plan[key];
  let chosen = null;
  openSetupItemSheet({
    title: rule.title, icon: "&#9998;", accent: "#a78bfa", saveLabel: "Use it",
    fields: [{ id: "value", label: `${rule.label} (${rule.min} to ${rule.max})`, isMoney: true, value: current ?? "" }],
    save: (values) => {
      if (!Number.isFinite(values.value) || values.value < rule.min || values.value > rule.max) return `Pick a number from ${rule.min} to ${rule.max}.`;
      chosen = rule.whole ? Math.round(values.value) : Math.round(values.value * 10) / 10;
      return "";
    },
  }, () => saveRetirementPlan({ [key]: chosen, ...(key === "percent" ? { mode: "percent" } : {}) }, rule.done(chosen)));
}

// What work adds. Always visible, so the match is never forgotten, and it says when part of the match is left on the table.
function retireMatchHtml(picture) {
  return retireMatchOnlyHtml(picture) + retireFreeStockHtml(picture);
}

// Free company stock work adds each paycheck on top (not taken from your pay).
function retireFreeStockHtml(picture) {
  const { retirement, amounts } = picture;
  if (!(retirement.free_stock_per_paycheck > 0)) return `<button class="retire-match is-empty" data-retire-edit="freestock">&#127775; <span>Does work give you free company stock? <b>Add it</b></span></button>`;
  return `<button class="retire-match" data-retire-edit="freestock">&#127775; <span>Free company stock <b>${formatMoney(retirement.free_stock_per_paycheck)}</b> a paycheck \u00b7 <b>${retireDollars(amounts.free || 0)}</b> a year<em class="is-gain">Added by work, not taken from your pay</em></span></button>`;
}

function retireMatchOnlyHtml(picture) {
  const { retirement, amounts, salary, checksPerYear } = picture;
  if (!retirement.match_rate) return `<button class="retire-match is-empty" data-retire-edit="match">&#127873; <span>Does work match what you put in? <b>Add it</b></span></button>`;
  const fullMatch = salary.amount > 0 ? retirementYearlyAmounts({ salary: salary.amount, checksPerYear, mode: "percent", percent: retirement.match_up_to, matchRate: retirement.match_rate, matchUpTo: retirement.match_up_to }).match : 0;
  const missing = Math.max(0, Math.round(fullMatch - amounts.match));
  const status = missing > 0
    ? `<em class="is-loss">Put in ${retirement.match_up_to}% to get it all: you're missing ${retireDollars(missing)} a year</em>`
    : `<em class="is-gain">You're getting the full match &#10003;</em>`;
  return `<button class="retire-match" data-retire-edit="match">&#127873; <span>Work adds <b>${formatMoney(amounts.perCheckMatch)}</b> a paycheck \u00b7 <b>${retireDollars(amounts.match)}</b> a year${salary.amount > 0 ? status : ""}</span></button>`;
}

// The live words under each slider.
function retireReadouts(picture) {
  const { amounts, plan, salary } = picture;
  const putIn = !salary.amount && plan.mode === "percent"
    ? "Add your salary below to use % of pay"
    : `<b>${plan.mode === "percent" ? `${plan.percent}%` : `${retireDollars(plan.amount)} ${plan.per === "paycheck" ? "a paycheck" : `a ${plan.per}`}`}</b> · ${formatMoney(amounts.perCheckYou)} a paycheck${amounts.percentOfPay !== null && plan.mode === "amount" ? ` · ${amounts.percentOfPay}% of pay` : ""}${amounts.match > 0 ? ` <span class="positive">+ ${formatMoney(amounts.perCheckMatch)} from work</span>` : ""}`;
  return { match: retireMatchHtml(picture), putin: putIn, when: `<b>${retireWhenText(picture)}</b> · ${Math.round(picture.months / 12)} years to go`, growth: `<b>${plan.return_percent}%</b> a year · 7% is about the long-run stock average after inflation, so amounts read roughly in today's dollars` };
}

function retireNumbersHtml(picture) {
  const { amounts, projection } = picture;
  return `<div class="retire-stats">
    <div><span>Each paycheck</span><b>${formatMoney(amounts.perCheckYou + amounts.perCheckMatch + (amounts.perCheckFree || 0))}</b><em>${amounts.match > 0 || amounts.free ? `you ${formatMoney(amounts.perCheckYou)}${amounts.match > 0 ? ` + match ${formatMoney(amounts.perCheckMatch)}` : ""}${amounts.free ? ` + stock ${formatMoney(amounts.perCheckFree)}` : ""}` : "from you"}</em></div>
    <div><span>Each year</span><b>${retireDollars(amounts.total)}</b><em>${picture.checksPerYear} paychecks</em></div>
    <div><span>Growth earned</span><b class="positive">${retireShort(Math.max(0, projection.growth))}</b><em>on ${retireShort(projection.putIn)} put in</em></div></div>`;
}

function retireGoalHtml(picture) {
  const { goal, projection, salary, plan } = picture;
  if (!goal) return "";
  const share = Math.min(100, (projection.final / goal) * 100);
  const onTrack = projection.final >= goal;
  const typedGoal = plan.goal_source === "amount" || !salary.amount;
  const shareChips = salary.amount ? [60, 80, 100].map((value) => `<button class="${!typedGoal && plan.goal_share === value ? "is-on" : ""}" data-retire-goal-share="${value}">${value}% of pay</button>`).join("") : "";
  return `<div class="tile retire-goal${onTrack ? " is-on-track" : ""}"><div class="retire-target"><span>I want to have</span>
    <button class="retire-target-number" data-retire-edit="goal">${retireDollars(goal)}<i>&#9998;</i></button>
    <span class="retire-target-sub">by ${retireWhenText(picture)} \u00b7 about ${retireDollars((goal * RETIREMENT_WITHDRAW_RATE) / 12)} a month</span></div>
    <div class="retire-chips">${shareChips}<button class="${typedGoal ? "is-on" : ""}" data-retire-edit="goal">Type a number</button></div>
    <div class="retire-goal-bar"><i style="width:${share}%"></i></div>
    <div class="retire-verdict">${onTrack ? `&#9989; <b>On track</b> \u00b7 you'd have ${retireShort(projection.final)}` : `&#9888;&#65039; <b>Short ${retireShort(goal - projection.final)}</b> \u00b7 you'd have ${retireShort(projection.final)}`}</div></div>`;
}

// Working backwards from the target: what to do to get there, one clear way per row.
function retireRouteHtml(picture) {
  const { goal, projection, goalAge, percentNeeded, salary, plan, yearlyNeeded, lumpSum, amounts, checksPerYear, retirement } = picture;
  if (!goal) return "";
  const onTrack = projection.final >= goal;
  const row = (icon, title, detail, button = "") => `<div class="route-row"><span class="route-icon">${icon}</span><span class="route-text"><b>${title}</b><em>${detail}</em></span>${button}</div>`;
  const workAdds = amounts.match + (amounts.free || 0);
  const perCheckAll = formatMoney((yearlyNeeded || 0) / checksPerYear);
  const rows = [];
  if (onTrack) {
    rows.push(row("&#127881;", "Keep going as you are", `Your plan reaches ${retireShort(projection.final)}, ${retireShort(projection.final - goal)} above your target`));
  } else {
    rows.push(row("&#128176;", `Put in ${percentNeeded !== null ? `${percentNeeded}% of pay` : `${retireDollars(yearlyNeeded)} a year in all`}`,
      percentNeeded !== null
        ? `${formatMoney((salary.amount * percentNeeded) / 100 / checksPerYear)} a paycheck from you${workAdds > 0 ? `, plus ${retireDollars(workAdds)} a year from work` : ""}`
        : `About ${perCheckAll} a paycheck from every source together`,
      percentNeeded !== null ? `<button class="retire-use" data-retire-use-percent="${percentNeeded}">Use</button>` : ""));
    if (goalAge !== null) {
      const useAge = picture.currentAge === null ? `data-retire-use-years="${Math.ceil(goalAge)}"` : `data-retire-use-age="${Math.ceil(goalAge)}"`;
      rows.push(row("&#128197;", picture.currentAge === null ? `Or retire in ${Math.round(goalAge * 10) / 10} years` : `Or retire at ${Math.ceil(goalAge)}`, "Keep putting in what you do now", `<button class="retire-use" ${useAge}>Use</button>`));
    }
    rows.push(row("&#127873;", `Or add ${retireDollars(lumpSum)} today`, "One lump sum now, then change nothing else"));
  }
  rows.push(row("&#127970;", workAdds > 0 ? `Work already adds ${retireDollars(workAdds)} a year` : "Work adds nothing yet",
    workAdds > 0 ? `${amounts.match > 0 ? `match ${retireDollars(amounts.match)}` : ""}${amounts.match > 0 && amounts.free ? " + " : ""}${amounts.free ? `free stock ${retireDollars(amounts.free)}` : ""}, none of it from your pay` : "Add your match or free company stock under About you"));
  return `<div class="tile retire-route"><div class="retire-head"><b>How to get to ${retireShort(goal)}</b></div>${rows.join("")}</div>`;
}

function retireDetailsHtml(picture) {
  const { retirement, salary, checksPerYear } = picture;
  const frequency = RETIRE_FREQUENCY_NAMES[picture.frequency] || picture.frequency;
  const row = (key, label, value, note) => `<button class="retire-detail" data-retire-edit="${key}"><span><b>${label}</b><em>${note}</em></span><span>${value}</span><span class="retire-chevron">&#8250;</span></button>`;
  return `<div class="tile retire-details"><div class="retire-head"><b>About you</b></div>
    ${row("salary", "Salary", salary.amount ? retireDollars(salary.amount) + "/yr" : "Add", salary.from === "hourly" ? "from your hourly rate" : salary.from === "typed" ? "before taxes" : "before taxes, for % of pay")}
    ${row("birthday", "Birthday", retirement.birth_date ? `age ${Math.floor(picture.currentAge)}` : "Add", "for your ages and dates")}
    ${row("freestock", "Free company stock", retirement.free_stock_per_paycheck > 0 ? `${formatMoney(retirement.free_stock_per_paycheck)} a paycheck` : "None", "added by work, not from your pay")}
    ${row("match", "Employer match", retirement.match_rate ? `${retirement.match_rate}% up to ${retirement.match_up_to}%` : "None", "free money from work")}
    <div class="retire-detail is-fixed"><span><b>Paid</b><em>from Set up</em></span><span>${frequency} · ${checksPerYear}/yr</span></div></div>
    <div class="small retire-note">Estimates only: real growth goes up and down, and this is not financial advice.</div>`;
}

function retireBlocks(picture) {
  return { now: retireNowHtml(picture), holdings: holdingsBlockHtml(), tools: retireToolsHtml(), chart: retireChartHtml(picture), plan: retirePlanHtml(picture), numbers: retireNumbersHtml(picture), goal: retireGoalHtml(picture), route: retireRouteHtml(picture), details: retireDetailsHtml(picture) };
}

function showRetirementPage(settings) {
  const picture = retirementPicture(settings);
  const blocks = retireBlocks(picture);
  const missing = [!picture.retirement.birth_date && "your birthday", !picture.salary.amount && "your salary"].filter(Boolean);
  document.getElementById("page-retire").innerHTML = (missing.length ? `<button class="tile retire-setup" data-retire-edit="${picture.retirement.birth_date ? "salary" : "birthday"}">&#10024; Add ${missing.join(" and ")} to see real ages, dates and % of pay <span>&#8250;</span></button>` : "")
    + Object.entries(blocks).map(([key, html]) => `<div data-page-block="${key}" data-retire-block="${key}">${html}</div>`).join("");
  fillRetireReadouts(picture);
}

function fillRetireReadouts(picture) {
  const words = retireReadouts(picture);
  for (const [key, html] of Object.entries(words)) { const box = document.querySelector(`[data-retire-read="${key}"]`); if (box) box.innerHTML = html; }
  for (const slider of document.querySelectorAll("[data-retire-slider]")) slider.style.setProperty("--fill", `${((slider.value - slider.min) / (slider.max - slider.min)) * 100}%`);
}

// Sliding: re-draw every block except the plan's sliders, so your finger keeps its place.
function redrawRetirementLive() {
  const picture = retirementPicture(loadSettings());
  const blocks = retireBlocks(picture);
  for (const key of ["now", "chart", "numbers", "goal", "route"]) { const box = document.querySelector(`[data-retire-block="${key}"]`); if (box) box.innerHTML = blocks[key]; }
  fillRetireReadouts(picture);
}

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
  const amountBox = event.target.closest("[data-retire-amount]");
  if (!slider && !amountBox) return;
  retireDraft = { ...(retireDraft || {}), ...(slider ? { [slider.dataset.retireSlider]: Number(slider.value) } : { amount: Math.max(0, parseFloat(amountBox.value) || 0) }) };
  redrawRetirementLive();
});

document.addEventListener("change", (event) => {
  const slider = event.target.closest("[data-retire-slider]");
  const amountBox = event.target.closest("[data-retire-amount]");
  if (!slider && !amountBox) return;
  const plan = retirementPlanOf(loadSettings());
  const names = { percent: `Putting in ${plan.percent}% of pay.`, retire_age: `Retiring at ${plan.retire_age}.`, retire_in_years: `Retiring in ${plan.retire_in_years} years.`, return_percent: `Growth set to ${plan.return_percent}% a year.` };
  saveRetirementPlan({}, slider ? names[slider.dataset.retireSlider] : `Putting in ${retireDollars(plan.amount)} ${plan.per === "paycheck" ? "a paycheck" : `a ${plan.per}`}.`);
});

document.addEventListener("click", (event) => {
  const mode = event.target.closest("[data-retire-mode]");
  const per = event.target.closest("[data-retire-per]");
  const goalShare = event.target.closest("[data-retire-goal-share]");
  const usePercent = event.target.closest("[data-retire-use-percent]");
  const useAge = event.target.closest("[data-retire-use-age]");
  const useYears = event.target.closest("[data-retire-use-years]");
  const edit = event.target.closest("[data-retire-edit]");
  if (mode) return saveRetirementPlan({ mode: mode.dataset.retireMode }, mode.dataset.retireMode === "percent" ? "Putting in a % of pay." : "Putting in a set dollar amount.");
  if (per) return saveRetirementPlan({ per: per.dataset.retirePer }, `Amount is now ${per.textContent}.`);
  if (goalShare) return saveRetirementPlan({ goal_share: Number(goalShare.dataset.retireGoalShare), goal_source: "share" }, `Goal: ${goalShare.dataset.retireGoalShare}% of your pay each year.`);
  if (usePercent) return saveRetirementPlan({ mode: "percent", percent: Math.min(25, Math.ceil(Number(usePercent.dataset.retireUsePercent) * 2) / 2) }, `Putting in ${usePercent.dataset.retireUsePercent}% of pay.`);
  if (useAge) return saveRetirementPlan({ retire_age: Math.min(75, Number(useAge.dataset.retireUseAge)) }, `Retiring at ${Math.min(75, Number(useAge.dataset.retireUseAge))}.`);
  if (useYears) return saveRetirementPlan({ retire_in_years: Math.min(45, Number(useYears.dataset.retireUseYears)) }, `Retiring in ${Math.min(45, Number(useYears.dataset.retireUseYears))} years.`);
  if (edit) editRetirementDetail(edit.dataset.retireEdit);
  const exact = event.target.closest("[data-retire-exact]");
  if (exact) typeRetireExact(exact.dataset.retireExact);
});

// Tap a detail (or the setup nudge) to change it in the usual edit sheet.
function editRetirementDetail(kind) {
  const settings = loadSettings();
  const retirement = { ...(settings.retirement || {}) };
  const editors = {
    salary: { title: "Salary", icon: "&#128188;", fields: [{ id: "salary", label: "Yearly salary before taxes ($). Empty = use your hourly rate", value: retirement.salary || "", isMoney: true }],
      save: (values) => { retirement.salary = values.salary > 0 ? Math.round(values.salary) : null; }, done: "Salary saved." },
    birthday: { title: "Birthday", icon: "&#127874;", fields: [{ id: "birth", label: "Your birthday", value: retirement.birth_date || "", type: "date" }],
      save: (values) => { if (!values.birth) return "Pick a date."; retirement.birth_date = values.birth; }, done: "Birthday saved." },
    match: { title: "Employer match", icon: "&#127873;", fields: [
        { id: "rate", label: "Work adds this % of what you put in (100 = dollar for dollar, 0 = none)", value: retirement.match_rate || 0, type: "number" },
        { id: "upto", label: "On up to this % of your pay", value: retirement.match_up_to || 0, type: "number" }],
      save: (values) => { retirement.match_rate = Math.max(0, Number(values.rate) || 0); retirement.match_up_to = Math.max(0, Number(values.upto) || 0); }, done: "Employer match saved." },
    freestock: { title: "Free company stock", icon: "&#127775;", fields: [{ id: "stock", label: "Free stock work adds each paycheck ($). It does not come out of your pay", value: retirement.free_stock_per_paycheck || "", isMoney: true }],
      save: (values) => { retirement.free_stock_per_paycheck = values.stock > 0 ? Math.round(values.stock * 100) / 100 : 0; }, done: "Free company stock saved." },
    goal: { title: "Your target", icon: "&#127937;", fields: [{ id: "goal", label: "How much you want to have at retirement ($)", value: retirementPlanOf(settings).goal_amount, isMoney: true }],
      save: (values) => { if (!(values.goal > 0)) return "Type an amount."; retirement.plan = { ...retirementPlanOf(settings), goal_amount: Math.round(values.goal), goal_source: "amount" }; }, done: "Goal saved." },
  };
  const editor = editors[kind];
  if (!editor) return;
  openSetupItemSheet({ title: editor.title, icon: editor.icon, accent: "#fb923c", fields: editor.fields, save: editor.save }, () => {
    settings.retirement = retirement;
    saveSettings(settings);
    showEverything();
    showToast(editor.done);
  });
}
