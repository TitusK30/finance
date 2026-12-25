// The bell in the top bar: an inbox of alerts, worked out each time the app shows its numbers (alerts.js does the math).
// Tap an alert to go to its page, swipe it to dismiss it, hold it to change that kind of alert.
// Settings > Notifications > In the app (or the gear in the inbox) is the Notification Center: a switch and a number for each kind,
// and the number on the app icon. These alerts show up when the app is opened. The ones that reach a closed phone are
// separate (push-page.js); the Notification Center has a row that opens them.

const ALERTS_DISMISSED_KEY = "finance_alerts_dismissed"; // { alertId: date dismissed } on this phone
let currentAlerts = [];

function loadDismissedAlerts() {
  try { return JSON.parse(localStorage.getItem(ALERTS_DISMISSED_KEY)) || {}; } catch (error) { return {}; }
}

function saveDismissedAlerts(dismissed) {
  // Forget dismissals older than 90 days so the list does not grow forever.
  const cutoff = addDays(todayText(), -90);
  for (const [alertId, date] of Object.entries(dismissed)) if (date < cutoff) delete dismissed[alertId];
  localStorage.setItem(ALERTS_DISMISSED_KEY, JSON.stringify(dismissed));
}

// Everything alertsFromFacts needs, read from the same places the pages use. A part that fails is just left out.
function gatherAlertFacts(settings) {
  const today = todayText();
  const yearMonth = today.slice(0, 7);
  const store = loadTransactionStore();
  const facts = { yearMonth };
  const safely = (work) => { try { work(); } catch (error) { /* that alert kind is skipped this time */ } };
  let billMatches = null;
  safely(() => {
    const forecast = buildForecast(settings, 40);
    const lowest = forecast.days.reduce((low, day) => (day.checking_balance < low.checking_balance ? day : low), forecast.days[0]);
    facts.lowest = { balance: lowest.checking_balance, date: lowest.date, floor: settings.minimum_checking_floor || 0 };
  });
  safely(() => {
    billMatches = matchBills(settings, store, loadBillMarks(), today);
    const month = billMatches.byMonth[yearMonth] || {};
    facts.bills = { upcoming: month.upcoming || [], unseen: month.unseen || [] };
  });
  safely(() => {
    let ignored = [];
    try { ignored = JSON.parse(localStorage.getItem(PRICE_DISMISSED_KEY)) || []; } catch (error) { ignored = []; }
    facts.priceChanges = priceChanges(billMatches, today, ignored);
  });
  safely(() => {
    facts.cards = Object.entries(settings.credit_cards).filter(([, card]) => card.credit_limit > 0).map(([key, card]) => {
      const goalPercent = cardTargetFor(settings, key).percent;
      const plan = cardUtilizationPlan(settings, key, goalPercent);
      return { key, name: card.display_name, closeDate: plan.closeDate, projectedPercent: Math.round(plan.projectedPercent), goalPercent };
    });
  });
  safely(() => {
    const charges = nonBillCharges(settings, store, billMatches);
    facts.budgets = budgetRows(settings, monthlyBreakdown(charges, yearMonth));
    facts.charges = charges.filter((charge) => charge.amount > 0 && charge.date >= addDays(today, -3))
      .map((charge) => ({ id: charge.transaction_id, name: charge.merchant_name || charge.name, amount: charge.amount, date: charge.date }));
  });
  safely(() => { facts.payday = Boolean(settings.paycheck) && isPaydayOn(settings.paycheck, today); });
  safely(() => {
    facts.loansMissed = loansOf(settings).flatMap((loan) => {
      const check = loanBankCheck(loan);
      return check ? check.missed.filter((dueDate) => dueDate >= addDays(today, -45)).map((dueDate) => ({ name: loan.name, dueDate })) : [];
    });
  });
  safely(() => {
    const reviewed = previousYearMonth(yearMonth);
    const hasMonth = Object.values(store.transactions).some((charge) => charge.date.startsWith(reviewed));
    facts.reviewMonth = Number(today.slice(8, 10)) <= 7 && hasMonth ? monthLabel(reviewed) : null;
  });
  return facts;
}

// Works out the alerts, updates the bell's count and (if switched on) the number on the app icon.
function refreshAlerts(settings) {
  if (!settings) return;
  const dismissed = loadDismissedAlerts();
  currentAlerts = alertsFromFacts(gatherAlertFacts(settings), notificationPrefs(settings), todayText()).filter((alert) => !dismissed[alert.id]);
  const count = document.getElementById("alerts-count");
  count.textContent = currentAlerts.length > 9 ? "9+" : String(currentAlerts.length);
  count.hidden = currentAlerts.length === 0;
  document.getElementById("alerts-button").classList.toggle("has-urgent", currentAlerts.some((alert) => alert.tone === "bad"));
  updateAppIconNumber(settings);
  const openInbox = document.querySelector(".alerts-sheet");
  if (openInbox) openInbox.querySelector(".alerts-body").innerHTML = alertsInboxBodyHtml();
}

function updateAppIconNumber(settings) {
  if (!("setAppBadge" in navigator)) return;
  const wanted = notificationPrefs(settings).badge ? currentAlerts.length : 0;
  (wanted ? navigator.setAppBadge(wanted) : navigator.clearAppBadge()).catch(() => {});
}

function alertsInboxBodyHtml() {
  if (!currentAlerts.length) return `<div class="alerts-empty"><span>&#10024;</span><b>You're all caught up</b><em>New alerts show up here when you open the app.</em></div>`;
  return currentAlerts.map((alert) => `<div class="tile alert-row is-${alert.tone}" data-alert-id="${escapeHtml(alert.id)}" data-alert-page="${alert.page}" data-alert-kind="${alert.kind}" style="--alert-color:${alert.color}">
      <span class="alert-icon">${alert.icon}</span><span class="alert-text"><b>${escapeHtml(alert.title)}</b><em>${escapeHtml(alert.detail)}</em></span><span class="alert-chevron">&#8250;</span>
      <span data-dismiss-alert="${escapeHtml(alert.id)}" data-swipe-label="Dismiss" hidden></span></div>`).join("")
    + `<div class="small alerts-hint">Swipe an alert to dismiss it, hold it to change that kind of alert.</div>`
    + `<button class="alerts-clear" data-alerts-clear>Dismiss all</button>`;
}

function openAlertsInbox() {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet alerts-sheet";
  cover.innerHTML = `<div class="date-box"><div class="date-question sheet-title alerts-title"><span class="sheet-badge" style="--badge-color:var(--c-fbbf24)">&#128276;</span><span>Alerts</span><button class="alerts-settings" data-open-notification-center aria-label="Notification settings">&#9881;&#65039;</button></div>
    <div class="alerts-body">${alertsInboxBodyHtml()}</div></div>`;
  let holdTimer = null;
  let heldRow = null;
  cover.addEventListener("touchstart", (event) => {
    const row = event.target.closest(".alert-row");
    clearTimeout(holdTimer);
    heldRow = null;
    if (!row) return;
    holdTimer = setTimeout(() => { heldRow = row; editAlertKind(row.dataset.alertKind); }, LONG_PRESS_MS);
  }, { passive: true });
  cover.addEventListener("touchmove", () => clearTimeout(holdTimer), { passive: true });
  cover.addEventListener("touchend", () => clearTimeout(holdTimer), { passive: true });
  cover.addEventListener("click", (event) => {
    if (heldRow) { heldRow = null; return; } // the tap that ends a hold does nothing else
    if (event.target === cover) { cover.remove(); return; }
    if (event.target.closest("[data-open-notification-center]")) { openNotificationCenter(); return; }
    if (event.target.closest("[data-alerts-clear]")) {
      const dismissed = loadDismissedAlerts();
      for (const alert of currentAlerts) dismissed[alert.id] = todayText();
      saveDismissedAlerts(dismissed);
      refreshAlerts(loadSettings());
      showToast("All alerts dismissed.");
      return;
    }
    const row = event.target.closest(".alert-row");
    if (row && !event.target.closest(".swipe-delete")) { cover.remove(); showPage(row.dataset.alertPage); }
  });
  document.body.appendChild(cover);
}

document.getElementById("alerts-button").addEventListener("click", openAlertsInbox);

// Swipe an alert's Dismiss (the swipe presses this hidden control).
document.addEventListener("click", (event) => {
  const control = event.target.closest("[data-dismiss-alert]");
  if (!control) return;
  event.stopPropagation();
  const dismissed = loadDismissedAlerts();
  dismissed[control.dataset.dismissAlert] = todayText();
  saveDismissedAlerts(dismissed);
  refreshAlerts(loadSettings());
  showToast("Alert dismissed.");
}, true);

// ---- Notification Center: a switch per kind of alert, its number, and the number on the app icon.
function saveNotificationPrefs(settings, change) {
  const prefs = notificationPrefs(settings);
  change(prefs);
  settings.notifications = prefs;
  saveSettings(settings);
  refreshAlerts(settings);
}

function editAlertKind(kind) {
  const info = ALERT_KINDS[kind];
  const settings = loadSettings();
  const prefs = notificationPrefs(settings);
  const fields = [{ id: "on", label: "Alert me", value: prefs.kinds[kind].on ? "yes" : "no", chips: [["yes", "On", "var(--c-4ade80)"], ["no", "Off", "var(--c-94a3b8)"]] }];
  if (info.setting) fields.push({ id: "value", label: info.setting.label, value: prefs.kinds[kind][info.setting.key], isMoney: Boolean(info.setting.isMoney), type: "number" });
  openSetupItemSheet({
    title: info.name, icon: info.icon, accent: info.color, fields,
    save: (values) => {
      if (info.setting && !(Number(values.value) >= 0)) return "Type a number.";
      saveNotificationPrefs(settings, (current) => {
        current.kinds[kind].on = values.on === "yes";
        if (info.setting) current.kinds[kind][info.setting.key] = Math.round(Number(values.value));
      });
    },
  }, () => { showToast(`${info.name}: saved.`); const center = document.querySelector(".notification-center"); if (center) center.dispatchEvent(new Event("redraw")); });
}

function openNotificationCenter() {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor customize-sheet notification-center";
  const draw = () => drawWithGlidingSwitches(cover, drawSheet);
  const drawSheet = () => {
    const prefs = notificationPrefs(loadSettings());
    const onCount = Object.values(prefs.kinds).filter((kind) => kind.on).length;
    const iconSupported = "setAppBadge" in navigator;
    cover.innerHTML = `<div class="date-box" style="--sheet-accent:var(--c-fbbf24)"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-fbbf24)">&#128276;</span><span>Notifications</span></div>
      <div class="customize-summary"><span>${onCount} of ${Object.keys(ALERT_KINDS).length} alerts on</span><span>Tap one to change it</span></div>
      <div class="customize-list">
        <button class="customize-row notify-row push-open-row" data-open-push style="--block-color:var(--c-5aa2ff)"><span class="customize-icon">&#128242;</span>
          <span class="customize-name"><b>Phone notifications</b><span>${escapeHtml(pushStatusText())}</span></span><span class="alert-chevron">&#8250;</span></button>
        <div class="customize-row notify-row" style="--block-color:var(--c-5aa2ff)"><span class="customize-icon">&#128241;</span>
          <span class="customize-name"><b>Number on the app icon</b><span>${iconSupported ? "How many alerts are waiting" : "Not available on this phone or browser"}</span></span>
          <button class="customize-switch${prefs.badge ? " is-on" : ""}" data-notify-badge role="switch" aria-checked="${prefs.badge}" aria-label="Number on the app icon"></button></div>
        ${Object.entries(ALERT_KINDS).map(([kind, info]) => {
          const choice = prefs.kinds[kind];
          return `<div class="customize-row notify-row${choice.on ? "" : " is-hidden"}" data-notify-kind="${kind}" style="--block-color:${info.color}"><span class="customize-icon">${info.icon}</span>
            <span class="customize-name"><b>${info.name}</b><span>${info.detail(info.setting ? choice[info.setting.key] : null)}</span></span>
            <button class="customize-switch${choice.on ? " is-on" : ""}" data-notify-toggle="${kind}" role="switch" aria-checked="${choice.on}" aria-label="${info.name}"></button></div>`;
        }).join("")}
      </div>
      <div class="small notify-note">Alerts appear in the &#128276; bell when you open the app. Swipe one away to dismiss it, or hold it to change it.</div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-notify-done><b>Done</b></button></div></div>`;
  };
  draw();
  cover.addEventListener("redraw", draw);
  cover.addEventListener("click", async (event) => {
    if (event.target === cover || event.target.closest("[data-notify-done]")) { cover.remove(); showToast("Notifications saved."); return; }
    if (event.target.closest("[data-open-push]")) { cover.remove(); openPushSettings(); return; }
    const toggle = event.target.closest("[data-notify-toggle]");
    if (toggle) {
      const kind = toggle.dataset.notifyToggle;
      toggle.classList.toggle("is-on");
      saveNotificationPrefs(loadSettings(), (prefs) => { prefs.kinds[kind].on = !prefs.kinds[kind].on; });
      showToast(`${ALERT_KINDS[kind].name}: ${notificationPrefs(loadSettings()).kinds[kind].on ? "on" : "off"}.`);
      setTimeout(draw, 180);
      return;
    }
    if (event.target.closest("[data-notify-badge]")) {
      if (!("setAppBadge" in navigator)) { showToast("This phone or browser can't show a number on the app icon."); return; }
      const turningOn = !notificationPrefs(loadSettings()).badge;
      if (turningOn && "Notification" in window && Notification.permission === "default") await Notification.requestPermission().catch(() => {});
      if (turningOn && "Notification" in window && Notification.permission === "denied") { showToast("Allow notifications for this app in the phone's Settings first."); return; }
      saveNotificationPrefs(loadSettings(), (prefs) => { prefs.badge = turningOn; });
      showToast(turningOn ? "The app icon now shows how many alerts are waiting." : "No number on the app icon.");
      draw();
      return;
    }
    const row = event.target.closest("[data-notify-kind]");
    if (row) editAlertKind(row.dataset.notifyKind);
  });
  document.body.appendChild(cover);
}

document.getElementById("notification-center-button").addEventListener("click", openNotificationCenter);
document.getElementById("menu-pages-button").addEventListener("click", openMenuAndPages);
