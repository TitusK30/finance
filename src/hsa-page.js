// HSA tab: what is in it (with what goes in and the medical bill), where it is heading, and the money coming and going.
// The math is in summaries.js. Blocks can be moved or hidden with Customize HSA (PAGE_BLOCKS.hsa in menu-and-pages.js).

// Remembered only while the app is open.
let hsaMonthPicked = 12; // the month the forecast is showing (1 to 12)
let hsaMathOpen = false;
let hsaShowsAll = false;
let hsaNewPosition = null; // the item just added, so its row can glide in
let hsaBalanceShown = 0; // what the big number and the bars last showed, so they move on from there
let hsaBarsShown = [];

const HSA_ROWS_BEFORE_SEE_ALL = 3;
const HSA_MONTHS = 12;
const HSA_MONTH_CHOICES = [[1, "1 mo", "1 month"], [3, "3 mo", "3 months"], [6, "6 mo", "6 months"], [12, "1 yr", "12 months"]];
const HSA_ICON_PATHS = {
  heart: "M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z",
  in: "M12 19V5 M6 11l6-6 6 6",
  out: "M12 5v14 M6 13l6 6 6-6",
  bill: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9.5 8h5 M9.5 12h5",
};
const hsaIcon = (name) => `<svg class="hsa-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${HSA_ICON_PATHS[name]}"/></svg>`;
const exactDollars = (amount) => formatMoney(amount).replace(/\.00$/, ""); // "$45", or "$45.50" when there are cents
const signedDollars = (amount, format = formatMoney) => (amount < 0 ? "&minus;" : "+") + format(Math.abs(amount));

function showHsaPage(settings) {
  const { hsa } = settings;
  const hasList = (hsa.expected_items || []).length > 0;
  const hasNumbers = [hsa.balance, hsa.weekly_contribution, hsa.monthly_bill_payment, hsa.medical_bill_remaining].some((amount) => amount != null);
  document.getElementById("page-hsa").innerHTML = `
    <div data-page-block="balance">${hasNumbers || hasList ? hsaHeroHtml(hsa) : hsaEmptyHtml()}</div>
    <div data-page-block="projection">${hasNumbers || hasList ? hsaForecastHtml(hsa) : ""}</div>
    <div data-page-block="money">${hsaMoneyHtml(hsa)}</div>`;
  if (hasNumbers || hasList) fillHsaForecast(hsa);
}

// ---- The top: the balance, two cards to tap, one button ----
function hsaEmptyHtml() {
  return `<div class="tile hsa-hero hsa-empty"><span class="hsa-empty-icon">${hsaIcon("heart")}</span><b>Track your HSA</b>
    <span>See what you have and where it is heading.</span><button class="hsa-main-button" data-setup-open="hsa">Set it up</button></div>`;
}

function hsaHeroHtml(hsa) {
  const balance = hsa.balance || 0;
  const paymentsLeft = hsaMonthsUntilBillPaidOff(hsa);
  const weekly = hsa.weekly_contribution;
  const owed = hsa.medical_bill_remaining;
  const payment = hsa.monthly_bill_payment;
  const paymentText = payment == null ? "Tap to add your payment" : `${exactDollars(payment)} a month`;
  const billDetail = owed === 0 ? "Paid off" : paymentsLeft ? `${paymentText}, ${paymentsLeft} to go` : paymentText;
  const isCounting = hsa.balance != null && balance !== hsaBalanceShown && !goalsMotionIsReduced();
  return `<div class="tile hsa-hero"><div class="hsa-hero-top"><span>HSA balance</span>
      <button class="hsa-name" data-hsa-open data-item-hold="hsaname:0" aria-label="${hsa.provider ? `${escapeHtml(hsa.provider)}, change the name` : "Name your HSA"}"><span>${hsa.provider ? escapeHtml(hsa.provider) : "+ Name"}</span></button></div>
    <button class="hsa-balance" data-hsa-open data-item-hold="hsabalance:0" aria-label="HSA balance ${hsa.balance == null ? "not set" : formatMoney(balance)}, tap to change">
      <b class="${isCounting ? "is-counting" : ""}" data-count-to="${balance}">${hsa.balance == null ? "Set balance" : moneyHtml(balance)}</b></button>
    <div class="hsa-facts">
      <button class="hsa-fact is-in" data-hsa-open data-item-hold="hsain:0"><span>${hsaIcon("in")}Goes in</span><b>${weekly == null ? "Set it" : `${exactDollars(weekly)}<em> a week</em>`}</b>
        <small>${weekly == null ? "What you put in" : `about ${goalDollars(hsaMonthlyContribution(hsa))} a month`}</small></button>
      <button class="hsa-fact" data-hsa-open data-item-hold="hsabill:0"><span>${hsaIcon("bill")}Medical bill</span><b>${owed == null ? (payment == null ? "None" : "Set it") : `${exactDollars(owed)}<em> left</em>`}</b>
        <small>${owed == null && payment == null ? "Tap to add one" : billDetail}</small></button></div>
    <button class="hsa-main-button" data-hsa-add>+ Add money in or out</button></div>`;
}

// ---- Where it's heading: one number, twelve bars to slide across, the math behind a tap ----
const hsaCountsList = (hsa) => (hsa.expected_items || []).length > 0 && hsa.projection_includes_listed !== false;
const hsaMathFor = (hsa, months) => hsaMathAfterMonths(hsa, months, hsaCountsList(hsa) ? todayText() : undefined);

function hsaForecastHtml(hsa) {
  const countsList = hsaCountsList(hsa);
  const bars = Array.from({ length: HSA_MONTHS }, (unused, position) => `<i style="--bar-delay:${position * 25}ms"><span></span></i>`).join("");
  return `<div class="tile hsa-forecast${hsaMathOpen ? " is-open" : ""}"><div class="hsa-title">Where it's heading</div>
    <div class="hsa-forecast-answer" aria-live="polite"><b id="hsa-forecast-number"></b><span id="hsa-forecast-change"></span><small id="hsa-forecast-when"></small></div>
    <div class="hsa-bars" role="slider" tabindex="0" aria-label="Month to look at" aria-valuemin="1" aria-valuemax="${HSA_MONTHS}">${bars}</div>
    <div class="hsa-switch" role="group" aria-label="How far ahead">${HSA_MONTH_CHOICES.map(([months, label, spoken]) => `<button data-hsa-months="${months}" aria-label="${spoken}">${label}</button>`).join("")}</div>
    ${(hsa.expected_items || []).length ? `<button class="hsa-line-button" role="switch" aria-checked="${countsList}" data-hsa-projection="${countsList ? "plain" : "listed"}"><span>Count my list below</span><i class="settings-switch${countsList ? " is-on" : ""}"></i></button>` : ""}
    <button class="hsa-line-button" data-hsa-math aria-expanded="${hsaMathOpen}" aria-controls="hsa-math"><span>How it adds up</span><i class="goal-chevron" aria-hidden="true"></i></button>
    <div class="goal-fold" id="hsa-math"><div></div></div></div>`;
}

// Fills in the picked month without drawing the card again, so the bars and the pill can glide.
function fillHsaForecast(hsa) {
  const card = document.querySelector("#page-hsa .hsa-forecast");
  if (!card) return;
  const months = Array.from({ length: HSA_MONTHS }, (unused, position) => hsaMathFor(hsa, position + 1));
  const tallest = Math.max(1, ...months.map((month) => Math.abs(month.total)));
  const picked = months[hsaMonthPicked - 1];
  const change = picked.total - (hsa.balance || 0);
  const isNewCard = !card.dataset.isFilled;
  card.dataset.isFilled = "yes";
  card.querySelectorAll(".hsa-bars > i").forEach((bar, position) => {
    const fill = Math.round(Math.max(4, (Math.abs(months[position].total) / tallest) * 100));
    const shownBefore = hsaBarsShown[position] || 0;
    bar.style.setProperty("--bar-fill", `${fill}%`);
    if (isNewCard) {
      bar.style.setProperty("--bar-from", `${shownBefore}%`);
      bar.classList.toggle("is-growing", shownBefore !== fill);
    }
    bar.classList.toggle("is-short", months[position].total < 0);
    bar.classList.toggle("is-picked", position === hsaMonthPicked - 1);
    bar.dataset.fill = fill;
  });
  const monthWords = `in ${countText(hsaMonthPicked, "month")}`;
  const number = document.getElementById("hsa-forecast-number");
  number.textContent = goalDollars(picked.total);
  number.classList.toggle("negative", picked.total < 0);
  document.getElementById("hsa-forecast-change").innerHTML = Math.abs(change) < 0.5 ? "" : signedDollars(change, goalDollars);
  document.getElementById("hsa-forecast-change").classList.toggle("is-down", change < 0);
  const firstShortMonth = months.findIndex((month) => month.total < 0) + 1;
  document.getElementById("hsa-forecast-when").innerHTML = `${monthWords}, ${monthsFromNowLabel(hsaMonthPicked)}${firstShortMonth ? `<em>Runs short by ${monthsFromNowLabel(firstShortMonth)}</em>` : ""}`;
  const slider = card.querySelector(".hsa-bars");
  slider.setAttribute("aria-valuenow", hsaMonthPicked);
  slider.setAttribute("aria-valuetext", `${formatMoney(picked.total)} ${monthWords}`);
  const choices = card.querySelector(".hsa-switch");
  const choiceIndex = HSA_MONTH_CHOICES.findIndex(([month]) => month === hsaMonthPicked);
  choices.classList.toggle("is-between", choiceIndex < 0);
  if (choiceIndex >= 0) choices.style.setProperty("--choice", choiceIndex);
  for (const button of choices.children) button.setAttribute("aria-pressed", Number(button.dataset.hsaMonths) === hsaMonthPicked);
  const line = (label, amount) => (amount ? `<div class="goal-line"><span>${label}</span><b class="${amount < 0 ? "" : "positive"}">${signedDollars(amount)}</b></div>` : "");
  card.querySelector("#hsa-math > div").innerHTML = `<div class="goal-line"><span>In it today</span><b>${formatMoney(hsa.balance || 0)}</b></div>
    ${line("Weekly deposits", picked.deposits)}${line("Medical bill payments", -picked.billPaid)}${line("Coming in, from your list", picked.listedIn)}${line("Going out, from your list", -picked.listedOut)}
    <div class="goal-line is-total"><span>${monthWords.replace("in", "In")}</span><b>${formatMoney(picked.total)}</b></div>
    <p>An estimate, not financial or tax advice. Check HSA rules with a CPA.</p>`;
}

function pickHsaMonth(months) {
  const month = Math.max(1, Math.min(HSA_MONTHS, months));
  if (month === hsaMonthPicked) return;
  hsaMonthPicked = month;
  fillHsaForecast(loadSettings().hsa);
}

// ---- Money coming and going ----
const hsaItemName = (item) => item.label || (item.kind === "out" ? "Money going out" : "Money coming in");

// Each row shows what the HSA holds right after it. The next few show; the rest and the past ones sit behind See all.
function hsaMoneyHtml(hsa) {
  const today = todayText();
  const items = (hsa.expected_items || []).map((item, position) => ({ ...item, position })).sort((first, second) => (first.date < second.date ? -1 : 1));
  const coming = items.filter((item) => item.date > today);
  const passed = items.filter((item) => !(item.date > today));
  const totals = hsaExpectedBetween(hsa, today, "9999-12-31");
  let balanceAfter = hsa.balance || 0;
  for (const item of coming) item.balanceAfter = balanceAfter = roundMoney(balanceAfter + (item.kind === "out" ? -item.amount : item.amount));
  const shown = hsaShowsAll ? coming : coming.slice(0, HSA_ROWS_BEFORE_SEE_ALL);
  const canFold = coming.length > HSA_ROWS_BEFORE_SEE_ALL || passed.length > 0;
  const seeAllText = hsaShowsAll ? "Show fewer" : coming.length > HSA_ROWS_BEFORE_SEE_ALL ? `See all ${items.length}` : `Show ${passed.length} past`;
  return `<div class="tile hsa-money no-swipe-parent"><div class="hsa-money-head"><div><div class="hsa-title">Coming and going</div>
      ${coming.length ? `<b>${formatMoney(balanceAfter)}</b><small>after everything listed</small>` : ""}
      ${items.length ? "" : `<p>An employer deposit, a dentist visit, anything with a known date.</p>`}</div>
      <button class="hsa-plus" data-hsa-add aria-label="Add money coming in or going out">+</button></div>
    ${coming.length ? `<div class="hsa-in-out"><span class="is-in">${hsaIcon("in")}${exactDollars(totals.inTotal)} in</span><span class="is-out">${hsaIcon("out")}${exactDollars(totals.outTotal)} out</span></div>` : ""}
    ${shown.map(hsaRowHtml).join("")}
    ${hsaShowsAll && passed.length ? `<div class="hsa-passed-title">Past, not counted</div>${passed.map(hsaRowHtml).join("")}` : ""}
    ${canFold ? `<button class="hsa-see-all" data-hsa-see-all aria-expanded="${hsaShowsAll}">${seeAllText}</button>` : ""}</div>`;
}

// Tap or hold a row to change it (the sheet can delete it too), or swipe it left to delete.
function hsaRowHtml(item, order) {
  const isOut = item.kind === "out";
  const [monthName, dayNumber] = shortMonthDay(item.date).split(" ");
  const isPast = item.balanceAfter === undefined;
  return `<div class="hsa-row swipe-item${isOut ? " is-out" : ""}${isPast ? " is-past" : ""}${item.position === hsaNewPosition ? " is-new" : ""}${hsaShowsAll && order >= HSA_ROWS_BEFORE_SEE_ALL ? " is-more" : ""}" data-item-hold="hsa:${item.position}">
    <button class="hsa-row-open" data-hsa-open><span class="hsa-date"><b>${dayNumber}</b>${monthName}</span>
      <span class="hsa-row-words"><b>${escapeHtml(hsaItemName(item))}</b><span>${isPast ? "Date has passed" : `${formatMoney(item.balanceAfter)} after`}</span></span>
      <b class="hsa-amount">${isOut ? "&minus;" : "+"}${formatMoney(item.amount)}</b></button>
    <button class="remove-link" data-remove-hsa-item="${item.position}">remove</button></div>`;
}

// Takes one item off the list: its row slides away and the rows below close the gap.
function removeHsaItem(position) {
  const row = document.querySelector(`#page-hsa [data-item-hold="hsa:${position}"]`);
  const canMove = Boolean(row) && !goalsMotionIsReduced();
  const deleteNow = () => {
    const settings = loadSettings();
    const rows = [...document.querySelectorAll("#page-hsa .hsa-row")];
    const rowIndex = rows.indexOf(row);
    const rowHeight = row ? row.offsetHeight : 0;
    settings.hsa.expected_items.splice(position, 1);
    saveAndRefresh(settings, "Deleted.");
    if (!canMove) return;
    [...document.querySelectorAll("#page-hsa .hsa-row")].slice(rowIndex).forEach((below) =>
      below.animate([{ transform: `translateY(${rowHeight}px)` }, { transform: "none" }], { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }));
  };
  if (!canMove) { deleteNow(); return; }
  row.style.pointerEvents = "none"; // a second tap must not delete the next one
  row.animate([{ transform: "none", opacity: 1 }, { transform: "translateX(-60%)", opacity: 0 }], { duration: 170, easing: "ease-in", fill: "forwards" }).finished.then(deleteNow);
}

async function askToRemoveHsaItem(position) {
  const item = loadSettings().hsa.expected_items[position];
  const answer = await askChoice(`Delete ${hsaItemName(item)}?`, [{ title: "Delete", detail: "", value: "delete", wide: true }, { title: "Keep it", detail: "", value: "keep", wide: true }], "category-picker");
  if (answer === "delete") removeHsaItem(position);
}

// ---- The sheets ----
// kind: "hsa" (one listed item; position null adds one), "hsabalance", "hsain", "hsabill" or "hsaname".
function editHsa(kind, position) {
  const settings = loadSettings();
  if (!settings) return;
  const { hsa } = settings;
  if (kind === "hsa") { editHsaItem(settings, position); return; }
  const typedOrEmpty = (amount) => (amount >= 0 ? amount : null); // an emptied box means "not set"
  const money = (id, label, value, more = {}) => ({ id, label, isMoney: true, prefix: "$", placeholder: "0", value: value ?? "", ...more });
  const editors = {
    hsabalance: { title: "HSA balance", icon: "heart", fields: [money("balance", "In it today", hsa.balance, { hint: "A linked HSA login fills this in by itself." })],
      save: (values) => { hsa.balance = typedOrEmpty(values.balance); } },
    hsain: { title: "What goes in", icon: "in", fields: [money("weekly", "You put in each week", hsa.weekly_contribution)],
      save: (values) => { hsa.weekly_contribution = typedOrEmpty(values.weekly); } },
    hsabill: { title: "Medical bill", icon: "bill", fields: [money("owed", "Still owed", hsa.medical_bill_remaining), money("payment", "You pay each month", hsa.monthly_bill_payment, { hint: "Paid from this HSA." })],
      save: (values) => { hsa.medical_bill_remaining = typedOrEmpty(values.owed); hsa.monthly_bill_payment = typedOrEmpty(values.payment); } },
    hsaname: { title: "HSA name", icon: "heart", fields: [{ id: "provider", label: "Who holds your HSA (empty hides the name)", value: hsa.provider || "", placeholder: "like: My HSA bank" }],
      save: (values) => { hsa.provider = (values.provider || "").trim(); } },
  };
  const editor = editors[kind];
  if (editor) openSetupItemSheet({ accent: "var(--hsa-color)", className: "hsa-editor", ...editor, icon: hsaIcon(editor.icon) }, () => saveAndRefresh(settings));
}

function editHsaItem(settings, position) {
  const isNew = position === null;
  const item = isNew ? { label: "", kind: "in", date: "", amount: "" } : (settings.hsa.expected_items || [])[position];
  if (!item) return;
  const daysFromToday = (days) => new Date(Date.parse(todayText() + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  openSetupItemSheet({
    title: isNew ? "Money in or out" : "Change this", icon: hsaIcon("heart"), accent: "var(--hsa-color)", className: "hsa-editor", saveLabel: isNew ? "Add it" : "Save",
    fields: [
      { id: "kind", label: "Which way?", chips: [["in", "Coming in", "var(--good)"], ["out", "Going out", "var(--bad)"]], value: item.kind === "out" ? "out" : "in" },
      { id: "amount", label: "How much?", isMoney: true, prefix: "$", placeholder: "100", value: item.amount },
      { id: "date", label: "When?", type: "date", value: item.date, ...(isNew ? { quick: [[daysFromToday(1), "Tomorrow"], [daysFromToday(7), "In a week"], [daysFromToday(30), "In 30 days"]] } : {}) },
      { id: "label", label: "What is it? (optional)", placeholder: "for example: Employer deposit", value: item.label || "", ...(isNew ? { quick: ["Employer deposit", "Doctor", "Dentist"].map((idea) => [idea, idea]) } : {}) },
    ],
    ...(isNew ? {} : { extraAction: { label: "Delete", run: () => askToRemoveHsaItem(position) } }),
    save: (values) => {
      if (!values.date || !(values.amount > 0)) return "Pick a date and an amount more than 0.";
      const updated = { ...item, label: values.label, kind: values.kind, date: values.date, amount: values.amount };
      settings.hsa.expected_items = settings.hsa.expected_items || [];
      if (isNew) settings.hsa.expected_items.push(updated); else settings.hsa.expected_items[position] = updated;
    },
  }, () => {
    if (isNew) {
      hsaNewPosition = settings.hsa.expected_items.length - 1;
      const { date } = settings.hsa.expected_items[hsaNewPosition];
      const earlierComing = settings.hsa.expected_items.filter((other) => other.date > todayText() && other.date <= date).length;
      if (!(date > todayText()) || earlierComing > HSA_ROWS_BEFORE_SEE_ALL) hsaShowsAll = true; // so the new row is on screen
    }
    saveAndRefresh(settings, isNew ? "Added to your HSA list." : "Saved.");
    hsaNewPosition = null;
  });
}

// ---- Taps, sliding and motion ----
document.getElementById("page-hsa").addEventListener("click", (event) => {
  const tapped = (selector) => event.target.closest(selector);
  const removeControl = tapped("[data-remove-hsa-item]");
  if (removeControl) { removeHsaItem(Number(removeControl.dataset.removeHsaItem)); return; }
  if (tapped("[data-hsa-open]")) { editTrackedItem(tapped("[data-item-hold]").dataset.itemHold); return; }
  if (tapped("[data-hsa-add]")) { editHsa("hsa", null); return; }
  if (tapped("[data-hsa-months]")) { pickHsaMonth(Number(tapped("[data-hsa-months]").dataset.hsaMonths)); return; }
  if (tapped("[data-hsa-see-all]")) {
    hsaShowsAll = !hsaShowsAll;
    document.querySelector('#page-hsa [data-page-block="money"]').innerHTML = hsaMoneyHtml(loadSettings().hsa);
    document.querySelector("#page-hsa [data-hsa-see-all]").focus({ preventScroll: true });
    return;
  }
  const mathButton = tapped("[data-hsa-math]");
  if (mathButton) {
    hsaMathOpen = !hsaMathOpen;
    mathButton.setAttribute("aria-expanded", hsaMathOpen);
    mathButton.closest(".hsa-forecast").classList.toggle("is-open", hsaMathOpen);
    return;
  }
  const listSwitch = tapped("[data-hsa-projection]");
  if (listSwitch) {
    const settings = loadSettings();
    const countsList = listSwitch.dataset.hsaProjection === "listed";
    settings.hsa.projection_includes_listed = countsList;
    saveSettings(settings);
    listSwitch.dataset.hsaProjection = countsList ? "plain" : "listed";
    listSwitch.setAttribute("aria-checked", countsList);
    listSwitch.querySelector(".settings-switch").classList.toggle("is-on", countsList);
    fillHsaForecast(settings.hsa);
    showToast(countsList ? "Your list is counted." : "Only the usual deposits and bill are counted.");
  }
});

for (const eventName of ["pointerdown", "pointermove"]) {
  document.getElementById("page-hsa").addEventListener(eventName, (event) => {
    const bars = event.target.closest(".hsa-bars");
    if (!bars || (eventName === "pointermove" && !event.buttons)) return;
    if (eventName === "pointerdown") bars.setPointerCapture(event.pointerId);
    const box = bars.getBoundingClientRect();
    pickHsaMonth(Math.floor(((event.clientX - box.left) / box.width) * HSA_MONTHS) + 1);
  });
}
document.getElementById("page-hsa").addEventListener("keydown", (event) => {
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
  if (!step || !event.target.matches(".hsa-bars")) return;
  event.preventDefault();
  pickHsaMonth(hsaMonthPicked + step);
});

// The balance counts up with its own animation, so it runs when the tab is really on screen and never with less motion on.
document.getElementById("page-hsa").addEventListener("animationstart", (event) => {
  if (event.animationName !== "hsa-number-in") return;
  const number = event.target;
  const from = hsaBalanceShown;
  const to = Number(number.dataset.countTo);
  const startedAt = performance.now();
  const step = (now) => {
    const share = Math.max(0, Math.min(1, (now - startedAt) / 800));
    number.innerHTML = moneyHtml(share === 1 ? to : from + (to - from) * (1 - (1 - share) ** 3));
    if (share < 1 && number.isConnected) requestAnimationFrame(step);
  };
  step(startedAt);
  hsaBalanceShown = to;
});

// Once shown, coming back to the tab or a redraw does not play it again.
document.getElementById("page-hsa").addEventListener("animationend", (event) => {
  const { target } = event;
  if (event.animationName === "hsa-number-in") target.classList.remove("is-counting");
  if (event.animationName === "hsa-block-in") document.getElementById("page-hsa").classList.add("is-seen");
  if (event.animationName !== "hsa-bar-grow") return;
  const bar = target.parentElement;
  bar.classList.remove("is-growing");
  hsaBarsShown[[...bar.parentElement.children].indexOf(bar)] = Number(bar.dataset.fill);
});
