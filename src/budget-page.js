// The Budget tab: Left to spend (this month), your budgets for the month on screen, Plan my budgets, Can I buy it?,
// Save up for it, and a wishlist. Its colors follow Spending's categories so the two tabs read side by side.
// Blocks can be moved or hidden with Customize Budget (PAGE_BLOCKS.budget in menu-and-pages.js).

let budgetMonthShown = null; // "YYYY-MM" picked with the month switch; null = this month

function budgetMonthOnScreen() {
  return budgetMonthShown || todayText().slice(0, 7);
}

function nextYearMonth(yearMonth) {
  return new Date(Date.UTC(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 1)).toISOString().slice(0, 7);
}

// Months you can look at: every month with bank history, plus next month (to see or plan its budgets).
function budgetMonthsToShow(store) {
  const thisMonth = todayText().slice(0, 7);
  const months = new Set([...monthsWithSpending(spendingCharges(store)), thisMonth, nextYearMonth(thisMonth)]);
  return [...months].sort().reverse();
}

function showBudgetPage(settings) {
  if (!document.getElementById("page-budget")) return;
  const store = loadTransactionStore();
  const thisMonth = todayText().slice(0, 7);
  const months = budgetMonthsToShow(store);
  if (!months.includes(budgetMonthOnScreen())) budgetMonthShown = null;
  const yearMonth = budgetMonthOnScreen();
  const position = months.indexOf(yearMonth);
  const olderMonth = months[position + 1];
  const newerMonth = months[position - 1];
  const monthButton = (label, target) => `<button class="small-button" ${target ? `data-budget-month="${target}"` : "disabled"}>${label}</button>`;
  const when = yearMonth === thisMonth ? "this month" : yearMonth > thisMonth ? "next month" : "finished";
  document.getElementById("budget-top").innerHTML = `<div class="tile-row month-nav budget-month-nav">${monthButton("&#8249;", olderMonth)}<b>${monthLabel(yearMonth)}<small>${when}</small></b>${monthButton("&#8250;", newerMonth)}</div>`;

  const billMatches = matchBills(settings, store, loadBillMarks(), todayText());
  const month = monthlyBreakdown(nonBillCharges(settings, store, billMatches), yearMonth);
  document.getElementById("budget-left").innerHTML = yearMonth === thisMonth ? monthOutlookHtml(settings) : budgetMonthResultHtml(settings, store, billMatches, yearMonth);
  document.getElementById("budget-list").innerHTML = budgetsTileHtml(settings, month, yearMonth);
  document.getElementById("budget-plan").innerHTML = budgetPlanCardHtml(settings);
}

// The wishlist lives on the Goals tab.
function showWishlist(settings) {
  document.getElementById("goals-wishlist").innerHTML = wishlistHtml(settings);
}

// A finished month: what came in, what went out, what was left. A month still to come: its saved plan, if any.
function budgetMonthResultHtml(settings, store, billMatches, yearMonth) {
  const monthName = monthLabel(yearMonth).split(" ")[0];
  const wholeDollars = (amount) => (amount < 0 ? "-$" : "$") + Math.round(Math.abs(amount)).toLocaleString("en-US");
  if (yearMonth > todayText().slice(0, 7)) {
    const plan = (settings.budget_plan || {})[yearMonth];
    if (!plan) return `<div class="tile budget-future"><span class="budget-future-icon">&#128197;</span><div><b>${monthName} starts on the 1st</b><span>Plan it now and its budgets are ready when it starts.</span></div></div>`;
    const extras = (plan.extras || []).reduce((sum, extra) => sum + (extra.amount || 0), 0);
    return `<div class="tile budget-future"><span class="budget-future-icon">&#10024;</span><div><b>${monthName} is planned</b><span>Pay ${wholeDollars(plan.pay || 0)} &middot; bills ${wholeDollars(plan.bills || 0)} &middot; save ${wholeDollars(plan.save || 0)}${extras ? ` &middot; one-time ${wholeDollars(extras)}` : ""}</span></div></div>`;
  }
  const isBill = (charge) => Boolean(billMatches.billCharges[charge.transaction_id]);
  const transfers = transfersInMonth(store, yearMonth, settings, isBill);
  const everythingElse = monthlyBreakdown(nonBillCharges(settings, store, billMatches), yearMonth).total + transfers.totalOut - transfers.totalIn;
  const billsPaid = Object.values(store.transactions).filter((charge) => isBill(charge) && charge.date.startsWith(yearMonth) && charge.amount > 0).reduce((sum, charge) => sum + charge.amount, 0);
  const earned = earnedInMonth(store, yearMonth, settings).total;
  const spent = everythingElse + billsPaid;
  const net = earned - spent;
  const scale = Math.max(earned, spent, 1);
  return `<div class="tile budget-result"><div class="small">How ${monthName} went</div>
    <div class="budget-result-net ${net >= 0 ? "positive" : "negative"}">${net >= 0 ? "+" : ""}${wholeDollars(net)} <em>${net >= 0 ? "left over" : "overspent"}</em></div>
    <div class="budget-result-bars"><div><span>Earned</span><i style="--w:${(earned / scale) * 100}%;--c:#34d399"></i><b>${wholeDollars(earned)}</b></div>
      <div><span>Spent</span><i style="--w:${(spent / scale) * 100}%;--c:#e6b85c"></i><b>${wholeDollars(spent)}</b></div></div></div>`;
}

// Plan my budgets: one row like the other tools, with what this month and next month use now.
function budgetPlanCardHtml(settings) {
  const thisMonth = todayText().slice(0, 7);
  const statusOf = (yearMonth) => {
    const count = Object.keys(budgetsForMonth(settings, yearMonth)).length;
    const source = budgetSourceForMonth(settings, yearMonth);
    return !count ? "not planned" : source === "month" ? "own plan" : source === "usual" ? "usual" : "last month's";
  };
  const short = (yearMonth) => monthLabel(yearMonth).split(" ")[0].slice(0, 3);
  return `<button class="pto-plan-button tool-row-button" data-plan-budgets="yes" style="--tool-color:#8b9cf7"><span class="planner-tile-icon">&#10024;</span><span><b>Plan my budgets</b><em>${short(thisMonth)}: ${statusOf(thisMonth)} &middot; ${short(nextYearMonth(thisMonth))}: ${statusOf(nextYearMonth(thisMonth))}</em></span><span class="planner-tool-chevron">&#8250;</span></button>`;
}

document.addEventListener("click", (event) => {
  const monthButton = event.target.closest("[data-budget-month]");
  if (!monthButton) return;
  budgetMonthShown = monthButton.dataset.budgetMonth === todayText().slice(0, 7) ? null : monthButton.dataset.budgetMonth;
  showBudgetPage(loadSettings());
  showToast(`Budgets for ${monthLabel(budgetMonthOnScreen())}.`);
});

// ---- Wishlist: things you want, what they cost (a price or a range) and when you'd like them.
// settings.wishlist = [{ name, low, high, when: "soon"|"year"|"someday", note, got }]. Hold to edit, swipe to delete, tap for ideas.
const WISH_WHEN = [["soon", "Soon", "#f472b6"], ["year", "This year", "#a78bfa"], ["someday", "Someday", "#5aa2ff"]];

function wishPriceText(wish) {
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  return wish.high > wish.low ? `${dollars(wish.low)}&ndash;${dollars(wish.high)}` : dollars(wish.low || 0);
}

function wishMiddle(wish) {
  return wish.high > wish.low ? (wish.low + wish.high) / 2 : wish.low || 0;
}

function wishlistHtml(settings) {
  const wishes = (settings.wishlist || []).map((wish, position) => ({ ...wish, position }));
  const open = wishes.filter((wish) => !wish.got);
  const got = wishes.filter((wish) => wish.got);
  const low = open.reduce((sum, wish) => sum + (wish.low || 0), 0);
  const high = open.reduce((sum, wish) => sum + Math.max(wish.high || 0, wish.low || 0), 0);
  let rates = null;
  try { rates = plannerPayRates(settings); } catch (error) { rates = null; }
  // Grouped by when you'd like it (Soon, This year, Someday). Each wish is a soft card: a color tile with its first letter,
  // the name, one quiet line (your note, or the hours of work it costs) and the price.
  const groups = WISH_WHEN.map(([key, label, color]) => {
    const inGroup = open.filter((wish) => (wish.when || "someday") === key).sort((first, second) => wishMiddle(first) - wishMiddle(second));
    if (!inGroup.length) return "";
    const cards = inGroup.map((wish) => {
      const hours = rates ? workCost(wishMiddle(wish), rates).hours : null;
      const detail = wish.note ? escapeHtml(wish.note) : hours ? `${hours} hrs of work` : "";
      return `<div class="wish-row wl2-card swipe-item" data-wish="${wish.position}" data-item-hold="wish:${wish.position}" style="--wish-color:${color}">
        <span class="wl2-badge" aria-hidden="true">${escapeHtml((wish.name || "?").trim().charAt(0).toUpperCase())}</span>
        <div class="wish-main"><b>${escapeHtml(wish.name)}</b>${detail ? `<span>${detail}</span>` : ""}</div>
        <b class="wish-price">${wishPriceText(wish)}</b><button class="remove-link" data-remove-wish="${wish.position}">remove</button></div>`;
    }).join("");
    return `<div class="wl2-group" style="--wish-color:${color}"><div class="wl2-group-label"><i></i>${label}<em>${inGroup.length}</em></div>${cards}</div>`;
  }).join("");
  const dollars = (amount) => "$" + Math.round(amount).toLocaleString("en-US");
  const totalText = high > low ? `${dollars(low)}&ndash;${dollars(high)}` : dollars(low);
  const header = `<div class="wl2-head"><div><div class="hero-label">Wishlist</div><div class="wl2-total">${open.length ? totalText : "Nothing yet"}</div>${open.length ? `<div class="wl2-sub">${open.length} thing${open.length === 1 ? "" : "s"} you want</div>` : ""}</div>
    <button class="wl2-add" data-add-wish aria-label="Add a wish">+</button></div>`;
  const empty = open.length ? "" : `<div class="wish-empty"><span>Jot down what you want, a rough price and when. Tap one later to plan saving for it.</span></div>`;
  const gotList = got.length ? `<details class="wish-got"><summary>Got it <b>${got.length}</b></summary>${got.map((wish) => `<div class="wish-row wl2-card swipe-item is-got" data-item-hold="wish:${wish.position}"><span class="wl2-badge" aria-hidden="true">&#10003;</span><div class="wish-main"><b>${escapeHtml(wish.name)}</b></div><b class="wish-price">${wishPriceText(wish)}</b><button class="remove-link" data-remove-wish="${wish.position}">remove</button></div>`).join("")}</details>` : "";
  return `<div class="tile wish-tile wl2 no-swipe-parent">${header}${empty}${groups}${gotList}</div>`;
}

function editWish(position) {
  const settings = loadSettings();
  const isNew = position === null;
  const wish = isNew ? { name: "", low: "", high: "", when: "year", note: "" } : settings.wishlist[position];
  openSetupItemSheet({
    title: isNew ? "Add a wish" : "Edit wish", icon: "&#127873;", accent: "#f472b6", saveLabel: isNew ? "Add to wishlist" : "Save",
    fields: [
      { id: "name", label: "What do you want?", placeholder: "for example: King bed", value: wish.name },
      { id: "low", label: "About how much ($)", isMoney: true, placeholder: "800", value: wish.low || "" },
      { id: "high", label: "Up to ($, optional, for a range)", isMoney: true, placeholder: "1200", value: wish.high || "" },
      { id: "when", label: "When would you like it?", chips: WISH_WHEN, value: wish.when || "year" },
      { id: "note", label: "Note (optional)", placeholder: "for example: wait for a sale", value: wish.note || "" },
    ],
    save: (values) => {
      if (!values.name) return "Give it a name.";
      if (!(values.low > 0)) return "Type about how much it costs.";
      const updated = { ...wish, name: values.name, low: Math.round(values.low * 100) / 100, high: values.high > values.low ? Math.round(values.high * 100) / 100 : null, when: values.when, note: values.note || "" };
      settings.wishlist = settings.wishlist || [];
      if (isNew) settings.wishlist.push(updated); else settings.wishlist[position] = updated;
    },
  }, () => {
    saveSettings(settings);
    showWishlist(settings);
    showToast(isNew ? "Added to your wishlist." : "Wish saved.");
  });
}

// Tap a wish: plan saving for it, try it in Can I buy it?, mark it as got, or edit it.
document.addEventListener("click", async (event) => {
  if (event.target.closest("[data-add-wish]")) { editWish(null); return; }
  const removeButton = event.target.closest("[data-remove-wish]");
  if (removeButton) {
    const settings = loadSettings();
    const [removed] = settings.wishlist.splice(Number(removeButton.dataset.removeWish), 1);
    saveSettings(settings);
    showWishlist(settings);
    showToast(`${removed.name} removed from your wishlist.`);
    return;
  }
  const row = event.target.closest("[data-wish]");
  if (!row || row.classList.contains("swiped") || event.target.closest(".swipe-delete")) return;
  const position = Number(row.dataset.wish);
  const settings = loadSettings();
  const wish = settings.wishlist[position];
  const picked = await askChoice(`${wish.name} · ${wishPriceText(wish).replace("&ndash;", "–")}`, [
    { title: "Plan saving for it", detail: "How many paychecks it takes", value: "save", wide: true },
    { title: "Can I buy it?", detail: "See what checking does if you buy it", value: "buy", wide: true },
    { title: "Got it ✓", detail: "Move it to Got it", value: "got", wide: true },
    { title: "Edit", detail: "Name, price, when", value: "edit", wide: true },
  ], "category-picker");
  if (picked === "edit") editWish(position);
  else if (picked === "got") {
    wish.got = true;
    saveSettings(settings);
    showWishlist(settings);
    showToast(`Nice: ${wish.name} moved to Got it.`);
  } else if (picked === "save") {
    const tool = { ...saveUpTool, startState: () => ({ name: wish.name, cost: Math.round(wishMiddle(wish)), saved: 0, mode: "check", perCheck: 150, byDate: addDays(todayText(), 90) }) };
    openPlannerToolSheet(tool, settings);
  } else if (picked === "buy") {
    const canBuy = document.getElementById("what-if-tool");
    canBuy.open = true;
    document.getElementById("what-if-label").value = wish.name;
    document.getElementById("what-if-amount").value = Math.round(wishMiddle(wish));
    canBuy.closest("[data-page-block]").hidden = false;
    canBuy.scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Filled in Can I buy it?: pick the date and how you'd pay.");
  }
});
