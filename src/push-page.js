// Phone notifications: this phone's own switches, its registration with the relay, and opening what a notification is about.
// The relay does the sending while the app is closed (relay/worker.mjs); push-worker.js shows it. Off until the master switch is
// tapped, and each phone keeps its own choices: nothing here is synced or backed up.

const PUSH_DEVICE_KEY = "finance_push_device"; // {device_id, device_secret, is_on, public_key, preferences}
const PUSH_LINK_CACHE_NAME = "finance-push-link"; // written by push-worker.js when a notification is tapped
const PUSH_LINK_SESSION_KEY = "finance_push_link"; // keeps the link through the reload that a new version of the app does
const PUSH_LINK_GOOD_FOR_MS = 120000;
const PUSH_UPDATE_DELAY_MS = 3000;
const PUSH_TIMER_LATE_MS = 20 * 60000;
const PUSH_DEFAULTS = { transactions: true, lowchecking: true, carddue: true, billdue: true, include_transfers: false, hide_amounts: false, reminder_minute: 540, quiet_on: false, quiet_from: 1320, quiet_to: 420 };
const PUSH_KINDS = {
  transactions: { name: "New transaction", icon: "&#128184;", color: "var(--c-5aa2ff)", detail: (preferences) => (preferences.include_transfers ? "Every charge and transfer" : "Charges and money in, not your own transfers") },
  lowchecking: { name: "Checking below your floor", icon: "&#9888;&#65039;", color: "var(--c-ff6b6b)", detail: () => "When the next 7 days look tight" },
  carddue: { name: "Card payment due", icon: "&#128179;", color: "var(--c-a78bfa)", detail: (preferences) => `The day before, ${clockText(preferences.reminder_minute)}` },
  billdue: { name: "Bill from checking due", icon: "&#129534;", color: "var(--c-fbbf24)", detail: (preferences) => `The day before, ${clockText(preferences.reminder_minute)}` },
};
let pushProblem = ""; // the last thing that went wrong, shown in the sheet until something works
let pushTimerLastRanMs; // when the relay's timer last ran (null = never), once the relay has said so

function loadPushDevice() {
  const saved = readJsonFromStorage(PUSH_DEVICE_KEY, {});
  return { ...saved, preferences: { ...PUSH_DEFAULTS, ...saved.preferences } };
}
function savePushDevice(device) { localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify(device)); }

// "ok", "install-first" (an iPhone browser tab: only the Home Screen app can get notifications) or "unsupported".
function pushSupport() {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ok";
  const isIphoneOrIpad = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return isIphoneOrIpad && !navigator.standalone ? "install-first" : "unsupported";
}
function pushIsBlocked() { return "Notification" in window && Notification.permission === "denied"; }

function pushStatusText() {
  const device = loadPushDevice();
  if (!device.is_on) return "Off";
  if (pushIsBlocked()) return "Blocked in the phone's settings";
  return `On · ${Object.keys(PUSH_KINDS).filter((kind) => device.preferences[kind]).length} of ${Object.keys(PUSH_KINDS).length} kinds`;
}

// ---- Registering with the relay ----
const randomHex = (byteCount) => Array.from(crypto.getRandomValues(new Uint8Array(byteCount)), (byte) => byte.toString(16).padStart(2, "0")).join("");
function bytesFromBase64Url(text) {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0));
}

// This phone's subscription, made again if iOS dropped it or the relay has new signing keys.
async function pushSubscriptionFor(publicKey) {
  await navigator.serviceWorker.register("push-worker.js", { updateViaCache: "none" });
  const registration = await navigator.serviceWorker.ready;
  const wantedKey = bytesFromBase64Url(publicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    const usedKey = existing.options.applicationServerKey;
    if (!usedKey || String(new Uint8Array(usedKey)) === String(wantedKey)) return existing;
    await existing.unsubscribe();
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wantedKey });
}

function pushScheduleNow() {
  const settings = loadSettings();
  if (!settings) return null;
  const today = todayText();
  const store = loadTransactionStore();
  const balanceDate = settings.starting_balances.as_of_date;
  const checkingMask = (settings.account_masks || {}).checking;
  const checkingAccount = Object.values(store.accounts || {}).find((account) => account.type === "depository" && (checkingMask ? account.mask === checkingMask : account.subtype === "checking"));
  const lastRefreshMs = Number(localStorage.getItem(LAST_REFRESH_KEY) || 0);
  const paidAlready = new Set(Object.entries(matchBills(settings, store, loadBillMarks(), today).byMonth)
    .flatMap(([yearMonth, month]) => month.seen.map(({ bill }) => `${bill.name}|${yearMonth}`)));
  return pushScheduleOf({
    settings, today, paidAlready, forecast: buildForecast(settings, MINIMUM_ADVICE_DAYS),
    rawCheckingBalance: readJsonFromStorage(CHECKING_BANK_DAYS_KEY, {})[balanceDate],
    balanceReadMs: Math.max(lastRefreshMs, Date.parse(balanceDate + "T00:00:00")),
    checkingAccountId: checkingAccount && checkingAccount.account_id,
  });
}

let lastPushUpdateSent = "";
// Sends the relay this phone's subscription, choices and schedule. Nothing is sent when nothing changed since the last time.
async function updatePush(device, isRetry = false) {
  const subscription = await pushSubscriptionFor(device.public_key);
  const body = JSON.stringify({ device_id: device.device_id, device_secret: device.device_secret, subscription, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, preferences: device.preferences, schedule: pushScheduleNow() });
  if (body === lastPushUpdateSent) return;
  const reply = await askRelayFor("/push/save", { method: "POST", body });
  pushTimerLastRanMs = reply.timer_last_ran_ms;
  if (reply.public_key !== device.public_key && !isRetry) { // another relay or a new database: subscribe again with its key
    device.public_key = reply.public_key;
    savePushDevice(device);
    return updatePush(device, true);
  }
  lastPushUpdateSent = body;
}

// Quietly, a moment after the app opened, refreshed or changed something.
let pushUpdateTimer = null;
function updatePushSoon() {
  if (!loadPushDevice().is_on || pushSupport() !== "ok" || Notification.permission !== "granted") return;
  clearTimeout(pushUpdateTimer);
  pushUpdateTimer = setTimeout(() => {
    const device = loadPushDevice();
    if (device.is_on) updatePush(device).then(() => { pushProblem = ""; }, (error) => { pushProblem = error.message; });
  }, PUSH_UPDATE_DELAY_MS);
}

// Called from the tap on the master switch: iPhone only asks for permission inside a tap, so that comes first.
async function turnPushOn() {
  if (Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") throw new Error("Notifications were not allowed.");
  const device = loadPushDevice();
  device.device_id = device.device_id || randomHex(16);
  device.device_secret = device.device_secret || randomHex(32);
  device.public_key = (await askRelayFor("/push/key")).public_key;
  lastPushUpdateSent = "";
  await updatePush(device);
  savePushDevice({ ...device, is_on: true });
}

// Only this phone stops. The next time it is turned on it registers as new; its choices stay.
async function turnPushOff() {
  const device = loadPushDevice();
  clearTimeout(pushUpdateTimer);
  savePushDevice({ preferences: device.preferences, is_on: false });
  lastPushUpdateSent = "";
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration && await registration.pushManager.getSubscription();
  if (subscription) await subscription.unsubscribe(); // even if the relay can't be reached, nothing arrives any more
  await askRelayFor("/push/remove", { method: "POST", body: JSON.stringify({ device_id: device.device_id, device_secret: device.device_secret }) }).catch(() => {});
}

async function savePushPreferences(change) {
  const device = loadPushDevice();
  Object.assign(device.preferences, change);
  savePushDevice(device);
  await updatePush(device);
}

async function sendTestPush() {
  const device = loadPushDevice();
  lastPushUpdateSent = "";
  await updatePush(device);
  const result = await askRelayFor("/push/test", { method: "POST", body: JSON.stringify({ device_id: device.device_id, device_secret: device.device_secret }) });
  if (!result.sent) throw new Error(`The push service said no (${[result.status, result.reason].filter(Boolean).join(" ")}).`);
}

// ---- The sheet: master switch, one row per kind, the rest behind "More choices" ----
function pushHintText(device) {
  if (pushSupport() === "install-first") return "Add the app to your Home Screen first: Share, then Add to Home Screen. Open it from there and come back here.";
  if (pushSupport() === "unsupported") return "This phone or browser can't receive notifications. iPhone needs iOS 16.4 or newer.";
  if (pushIsBlocked()) return "Notifications are blocked. Allow them in iPhone Settings, Notifications, then this app.";
  if (!localStorage.getItem(RELAY_ADDRESS_KEY)) return "Connect to the relay first (Settings, Bank and sync, Relay). It sends the notifications.";
  if (pushProblem) return pushProblem;
  const timerIsLate = device.is_on && pushTimerLastRanMs !== undefined && Date.now() - (pushTimerLastRanMs || 0) > PUSH_TIMER_LATE_MS;
  return timerIsLate ? "The relay's 5-minute timer has not run lately. If you just turned this on, give it a few minutes; otherwise add the Cron Trigger in Cloudflare." : "";
}

function openPushSettings() {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet bill-editor customize-sheet notification-center push-sheet";
  let isWorking = false;
  let moreIsOpen = false;
  const switchHtml = (key, isOn, label) => `<button class="customize-switch${isOn ? " is-on" : ""}" data-push-switch="${key}" role="switch" aria-checked="${isOn}" aria-label="${label}"></button>`;
  const switchRow = (key, isOn, icon, color, name, detail) => `<div class="customize-row" style="--block-color:${color}"><span class="customize-icon">${icon}</span><span class="customize-name"><b>${name}</b><span>${detail}</span></span>${switchHtml(key, isOn, name)}</div>`;
  const openRow = (key, icon, color, name, detail) => `<button class="customize-row" data-push-edit="${key}" style="--block-color:${color}"><span class="customize-icon">${icon}</span><span class="customize-name"><b>${name}</b><span>${detail}</span></span><span class="alert-chevron">&#8250;</span></button>`;
  const draw = () => drawWithGlidingSwitches(cover, drawSheet);
  const drawSheet = () => {
    const device = loadPushDevice();
    const { preferences } = device;
    const hint = pushHintText(device);
    const box = cover.querySelector(".date-box");
    const scrolled = box ? box.scrollTop : 0;
    cover.innerHTML = `<div class="date-box" style="--sheet-accent:var(--c-5aa2ff)"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:var(--c-5aa2ff)">&#128242;</span><span>Phone notifications</span></div>
      ${hint ? `<div class="push-hint" role="status">${escapeHtml(hint)}</div>` : ""}
      <div class="customize-list">${switchRow("master", Boolean(device.is_on), "&#128276;", "var(--c-4ade80)", "Notify this phone", isWorking ? "One moment..." : device.is_on ? "On, even when the app is closed" : "Off. Only this phone changes")}</div>
      <div class="${device.is_on ? "" : "is-off"}"${device.is_on ? "" : " inert"}>
        <div class="customize-list">${Object.entries(PUSH_KINDS).map(([kind, info]) => switchRow(kind, preferences[kind], info.icon, info.color, info.name, info.detail(preferences))).join("")}</div>
        <details class="push-more"${moreIsOpen ? " open" : ""}><summary>More choices</summary><div class="customize-list">
          ${openRow("time", "&#9200;", "var(--c-fb923c)", "Reminder time", clockText(preferences.reminder_minute))}
          ${openRow("quiet", "&#127769;", "var(--c-a78bfa)", "Quiet hours", preferences.quiet_on ? `${clockText(preferences.quiet_from)} to ${clockText(preferences.quiet_to)}` : "Off")}
          ${switchRow("hide_amounts", preferences.hide_amounts, "&#128584;", "var(--c-2dd4bf)", "Hide amounts", "Names only on the lock screen")}
          ${switchRow("include_transfers", preferences.include_transfers, "&#128257;", "var(--c-5aa2ff)", "Include transfers", "Card payments and savings moves too")}
        </div></details>
        <div class="choice-list filter-actions"><button class="choice-button is-wide" data-push-test${isWorking ? " disabled" : ""}><b>Send a test notification</b></button></div>
        <div class="small notify-note">Due dates and the floor warning are based on the last time you opened the app, up to two weeks back. New charges come from your bank, often hours later.</div>
      </div>
      <div class="choice-list filter-actions"><button class="choice-button is-wide is-apply" data-push-done><b>Done</b></button></div></div>`;
    cover.querySelector(".date-box").scrollTop = scrolled;
  };
  // Every tap answers with a toast; a problem also stays in the sheet until something works.
  const run = async (work, doneText) => {
    if (isWorking) return;
    isWorking = true;
    draw();
    try { await work(); pushProblem = ""; showToast(doneText); } catch (error) {
      pushProblem = error instanceof TypeError ? "Could not reach your relay. Try again when you are online." : String(error.message || error);
      showToast(pushProblem);
    }
    isWorking = false;
    draw();
    showSettingsSummary();
  };
  const editTime = (kind) => {
    const { preferences } = loadPushDevice();
    const isQuiet = kind === "quiet";
    const fields = isQuiet
      ? [{ id: "on", label: "Quiet hours", value: preferences.quiet_on ? "yes" : "no", chips: [["yes", "On", "var(--c-4ade80)"], ["no", "Off", "var(--c-94a3b8)"]] },
        { id: "from", label: "From", type: "time", value: timeBoxText(preferences.quiet_from), showIf: (values) => values.on === "yes" },
        { id: "to", label: "Until", type: "time", value: timeBoxText(preferences.quiet_to), showIf: (values) => values.on === "yes", hint: "What comes in meanwhile waits and arrives together afterwards." }]
      : [{ id: "time", label: "Time of day", type: "time", value: timeBoxText(preferences.reminder_minute), hint: "For due tomorrow reminders and the floor warning." }];
    let change = {};
    openSetupItemSheet({
      title: isQuiet ? "Quiet hours" : "Reminder time", icon: isQuiet ? "&#127769;" : "&#9200;", accent: isQuiet ? "var(--c-a78bfa)" : "var(--c-fb923c)", fields,
      save: (values) => {
        if (isQuiet) change = values.on === "yes" ? { quiet_on: true, quiet_from: minutesFromTimeBox(values.from), quiet_to: minutesFromTimeBox(values.to) } : { quiet_on: false };
        else change = { reminder_minute: minutesFromTimeBox(values.time) };
        return Object.values(change).includes(null) ? "Pick a time." : "";
      },
    }, () => run(() => savePushPreferences(change), isQuiet ? (change.quiet_on ? "Quiet hours are on." : "Quiet hours are off.") : `Reminders at ${clockText(change.reminder_minute)}.`));
  };
  draw();
  cover.addEventListener("toggle", (event) => { if (event.target.matches(".push-more")) moreIsOpen = event.target.open; }, true);
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-push-done]")) { cover.remove(); return; }
    if (event.target.closest("[data-push-test]")) { run(sendTestPush, "Sent. It should arrive in a few seconds."); return; }
    const editRow = event.target.closest("[data-push-edit]");
    if (editRow) { editTime(editRow.dataset.pushEdit); return; }
    const tappedSwitch = event.target.closest("[data-push-switch]");
    if (!tappedSwitch) return;
    const key = tappedSwitch.dataset.pushSwitch;
    const device = loadPushDevice();
    if (key === "master") {
      if (device.is_on) { run(turnPushOff, "This phone is off. Other phones keep theirs."); return; }
      if (pushSupport() !== "ok" || pushIsBlocked() || !localStorage.getItem(RELAY_ADDRESS_KEY)) { showToast(pushHintText(device)); return; }
      run(turnPushOn, "Notifications are on for this phone.");
      return;
    }
    const isOn = !device.preferences[key];
    const name = PUSH_KINDS[key] ? PUSH_KINDS[key].name : key === "hide_amounts" ? "Hide amounts" : "Include transfers";
    run(() => savePushPreferences({ [key]: isOn }), `${name}: ${isOn ? "on" : "off"}.`);
  });
  document.body.appendChild(cover);
  if (loadPushDevice().is_on && pushSupport() === "ok" && Notification.permission === "granted") { // ask how the relay is doing
    lastPushUpdateSent = "";
    updatePush(loadPushDevice()).then(() => { pushProblem = ""; }, (error) => { pushProblem = error.message; }).then(() => { if (!isWorking) draw(); });
  }
}
document.getElementById("push-settings-button").addEventListener("click", openPushSettings);

// ---- Opening what a tapped notification is about: "?open=charge&id=..." or "?open=" and a page name ----
async function takePushLink() {
  let search = new URLSearchParams(location.search).has("open") ? location.search : "";
  if (search) history.replaceState(null, "", location.pathname);
  if ("caches" in window) {
    const cache = await caches.open(PUSH_LINK_CACHE_NAME);
    const saved = await cache.match("push-link");
    if (saved) {
      await cache.delete("push-link");
      const { search: savedSearch, tapped_ms } = await saved.json();
      if (!search && Date.now() - tapped_ms < PUSH_LINK_GOOD_FOR_MS) search = savedSearch;
    }
  }
  if (search) {
    sessionStorage.setItem(PUSH_LINK_SESSION_KEY, search);
    setTimeout(() => sessionStorage.removeItem(PUSH_LINK_SESSION_KEY), 6000);
  }
  return search;
}

async function openPushLink(search) {
  const link = new URLSearchParams(search);
  const target = link.get("open");
  if (!target || !loadSettings()) return;
  document.querySelectorAll(".date-cover").forEach((sheet) => sheet.remove());
  if (target === "charge" && link.get("id")) { await openChargeFromPush(link.get("id")); return; }
  if (PAGE_NAMES.includes(target)) showPage(target);
}
async function openWaitingPushLink() {
  const search = await takePushLink().catch(() => "");
  if (search) await openPushLink(search);
}

// The charge may still carry its pending id, or have posted since the notification went out.
function chargeForPushId(chargeId) {
  const store = loadTransactionStore();
  return storedChargeFor(store, chargeId) || Object.values(store.transactions).find((charge) => charge.pending_transaction_id === chargeId) || null;
}

async function openChargeFromPush(chargeId) {
  showPage("spending");
  let charge = chargeForPushId(chargeId);
  if (!charge) {
    showToast("Getting that charge from your bank...");
    for (let tries = 0; refreshIsRunning && tries < 120; tries += 1) await new Promise((resolve) => setTimeout(resolve, 500));
    if (!chargeForPushId(chargeId)) await refreshFromBank(true);
    charge = chargeForPushId(chargeId);
  }
  if (!charge) { showToast("That charge is not on this phone yet. Refresh again in a minute."); return; }
  spendingFilter = emptySpendingFilter();
  spendingMonthShown = purchaseDateOf(charge).slice(0, 7);
  showSpendingPage(loadSettings());
  const row = document.querySelector(`#spending-main .charge-row[data-charge-id="${CSS.escape(charge.transaction_id)}"]`);
  if (!row) { // pay, card payments and savings moves have no row of their own among the charges
    showToast(`${merchantName(charge)}: ${formatMoney(Math.abs(charge.amount))} ${charge.amount < 0 ? "in" : "out"} on ${shortMonthDay(charge.date)}. Not counted as spending.`);
    return;
  }
  for (let fold = row.closest("details"); fold; fold = fold.parentElement.closest("details")) fold.open = true;
  row.scrollIntoView({ block: "center" });
  row.classList.add("is-from-push");
}

if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (event) => { if (event.data && event.data.kind === "push-link") openWaitingPushLink(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { openWaitingPushLink(); updatePushSoon(); } });
window.addEventListener("load", async () => {
  const savedLink = sessionStorage.getItem(PUSH_LINK_SESSION_KEY); // the app just reloaded into a new version
  sessionStorage.removeItem(PUSH_LINK_SESSION_KEY);
  const search = await takePushLink().catch(() => "") || savedLink;
  if (search) openPushLink(search);
});
