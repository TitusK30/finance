// Backups on screen: Back up everything, Restore or check a backup, the short sheet after a restore, and Undo last restore.
// What goes in and how a restore is worked out is in data-safety.js (BACKUP_REGISTRY). The relay's app key is never shown,
// logged or put in a toast here.

const RESTORE_UNDO_KEY = "finance_restore_undo_ms"; // set while an Undo last restore copy exists on this phone
const RESTORE_RESULT_SESSION_KEY = "finance_restore_result"; // carries the short result sheet through the reload after a restore
const BACKUP_FILE_TYPES = ".json,.txt,application/json,text/plain";
const COUNTS_SHOWN_FIRST = 6;
const SAFETY_COPY_GIVE_UP_MS = 15000;

// ---- The safety copy: everything this phone had before the last restore ----
// Kept in IndexedDB, not localStorage: a second copy of years of charges would not fit there.
function withSafetyCopyStore(mode, work) {
  return new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error("no answer from the phone's storage")), SAFETY_COPY_GIVE_UP_MS); // iOS can leave it hanging
    const opening = indexedDB.open("finance-safety-copy", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("copies");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction("copies", mode);
      const request = work(transaction.objectStore("copies"));
      transaction.oncomplete = () => { database.close(); resolve(request.result); };
      transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
    };
  });
}
const saveSafetyCopy = () => withSafetyCopyStore("readwrite", (store) => store.put({ saved_ms: Date.now(), entries: financeEntriesOf(localStorage) }, "before-restore"));
const readSafetyCopy = () => withSafetyCopyStore("readonly", (store) => store.get("before-restore"));
const deleteSafetyCopy = () => withSafetyCopyStore("readwrite", (store) => store.delete("before-restore"));

// ---- One sheet, the app's usual look ----
function openBackupSheet({ icon, color, title, bodyHtml, onClick, onClose = () => {} }) {
  const cover = document.createElement("div");
  cover.className = "date-cover category-picker filter-sheet backup-sheet";
  cover.innerHTML = `<div class="date-box" role="dialog" aria-label="${escapeHtml(title)}"><div class="date-question sheet-title"><span class="sheet-badge" style="--badge-color:${color}">${icon}</span><span>${escapeHtml(title)}</span></div><div class="backup-body">${bodyHtml}</div></div>`;
  const close = () => { cover.remove(); onClose(); };
  cover.addEventListener("click", (event) => {
    if (event.target === cover || event.target.closest("[data-backup-close]")) { close(); return; }
    const button = event.target.closest("[data-backup-action]");
    if (button) onClick(button.dataset.backupAction, { cover, close, button });
  });
  document.body.appendChild(cover);
  return { cover, close };
}
const backupButtonHtml = (action, label, isMain = false) => `<button class="choice-button is-wide${isMain ? " is-apply" : ""}" ${action === "close" ? "data-backup-close" : `data-backup-action="${action}"`}><b>${escapeHtml(label)}</b></button>`;
const backupSwitchHtml = (action, title, detail, isOn = false) => `<button class="settings-sub-row backup-switch" data-backup-action="${action}" role="switch" aria-checked="${isOn}"><span class="backup-switch-text"><b>${escapeHtml(title)}</b><em>${escapeHtml(detail)}</em></span><i class="settings-switch${isOn ? " is-on" : ""}"></i></button>`;
function setBackupSwitch(button, isOn, detail) {
  button.setAttribute("aria-checked", String(isOn));
  button.querySelector(".settings-switch").classList.toggle("is-on", isOn);
  button.querySelector("em").textContent = detail;
}

// Counts only, never amounts: the first few, the rest behind a tap. phoneCounts adds "now 12" where this phone differs.
function backupCountsHtml(counts, phoneCounts = null) {
  const rowHtml = ({ label, count }, position) => {
    const phoneCount = phoneCounts ? phoneCounts[position].count : count;
    return `<div class="backup-count${count ? "" : " is-none"}"><span>${escapeHtml(label)}</span>${phoneCount === count ? "" : `<em>phone has ${phoneCount.toLocaleString()}</em>`}<b>${count.toLocaleString()}</b></div>`;
  };
  const rows = counts.map(rowHtml);
  return `<div class="backup-counts">${rows.slice(0, COUNTS_SHOWN_FIRST).join("")}</div>
    <details class="backup-more"><summary>Everything inside</summary><div class="backup-counts">${rows.slice(COUNTS_SHOWN_FIRST).join("")}</div></details>`;
}

// ---- Back up everything ----
const connectionSwitchDetail = (isOn) => (isOn
  ? "The file now holds a secret that opens your bank data. Keep it private."
  : "Off: you will need your app key after a reinstall. Cloudflare can't show it again.");

function openBackupExport() {
  if (!localStorage.getItem(STORAGE_KEY)) { showToast("Nothing to back up yet."); return; }
  const isConnected = Boolean(localStorage.getItem(RELAY_ADDRESS_KEY) && localStorage.getItem(RELAY_APP_KEY_KEY));
  let includesConnection = isConnected; // the owner's choice: on unless switched off, so a reinstall needs nothing typed
  openBackupSheet({
    icon: "&#128230;", color: "var(--c-4ade80)", title: "Back up everything",
    bodyHtml: `<div class="sheet-note">One file with all of this.</div>${backupCountsHtml(backupCountsOf(financeEntriesOf(localStorage)))}
      ${isConnected ? backupSwitchHtml("connection", "Include my connection (relay address and key)", connectionSwitchDetail(true), true) : ""}
      <div class="sheet-note backup-hint">Next: tap <b>Save to Files</b> and pick a folder.</div>
      <div class="choice-list filter-actions">${backupButtonHtml("save", "Save backup file", true)}${backupButtonHtml("copy", "Copy as text instead")}</div>`,
    onClick: async (action, { cover, button }) => {
      if (action === "connection") { includesConnection = !includesConnection; setBackupSwitch(button, includesConnection, connectionSwitchDetail(includesConnection)); return; }
      if (action === "check") { cover.remove(); openRestoreChooser(true); return; }
      const nowMs = Date.now();
      const entries = { ...financeEntriesOf(localStorage), [LAST_BACKUP_KEY]: String(nowMs) };
      const text = JSON.stringify(fullBackupOf(entries, todayText(), { savedMs: nowMs, includeConnection: includesConnection }));
      const outcome = action === "save" ? await saveBackupFile(text, `finance_backup_${todayText()}${includesConnection ? "_private" : ""}.json`) : await copyBackupText(text, cover);
      if (outcome === "cancelled") { showToast("Not saved yet."); return; }
      if (outcome === "shown") return;
      localStorage.setItem(LAST_BACKUP_KEY, String(nowMs));
      showSettingsSummary();
      showToast(outcome === "copied" ? "Copied. Paste it somewhere safe, like Notes." : outcome === "shared" ? "Backup saved." : "Backup sent to Downloads.");
      cover.querySelector(".backup-body").innerHTML = `<div class="sheet-note">Before you delete anything, open it once to be sure it was saved and is complete.</div>
        <div class="choice-list filter-actions">${backupButtonHtml("check", "Check my backup", true)}${backupButtonHtml("close", "Done")}</div>`;
    },
  });
}

// The phone's share sheet first (it has Save to Files; a plain download is unreliable in a Home Screen app), a download otherwise.
// Must run straight from a tap. Returns "shared", "downloaded" or "cancelled".
async function saveBackupFile(text, fileName) {
  const file = new File([text], fileName, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (error) {
      if (error.name === "AbortError") return "cancelled";
    }
  }
  const downloadLink = document.createElement("a");
  downloadLink.href = URL.createObjectURL(file);
  downloadLink.download = fileName;
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  setTimeout(() => URL.revokeObjectURL(downloadLink.href), 60000);
  return "downloaded";
}

// Returns "copied", or "shown" when the phone will not copy: then the text is on screen, selected, to copy by hand.
async function copyBackupText(text, cover) {
  try { await navigator.clipboard.writeText(text); return "copied"; } catch (error) { /* show it instead */ }
  cover.querySelector(".backup-body").innerHTML = `<div class="sheet-note">Hold the text, tap Select All, then Copy.</div><textarea class="backup-text" readonly aria-label="Backup text"></textarea>
    <div class="choice-list filter-actions">${backupButtonHtml("close", "Done")}</div>`;
  const box = cover.querySelector(".backup-text");
  box.value = text;
  box.focus();
  box.select();
  return "shown";
}

// ---- Restore or check a backup: pick a file, paste text, or take the relay's copy ----
function openRestoreChooser(isOnlyChecking = false) {
  const { cover, close } = openBackupSheet({
    icon: "&#9851;&#65039;", color: "var(--c-fb923c)", title: isOnlyChecking ? "Check my backup" : "Restore or check a backup",
    bodyHtml: `<div class="sheet-note">Nothing changes until you say so on the next screen.</div>
      <input type="file" class="backup-file-input" accept="${BACKUP_FILE_TYPES}" aria-label="Backup file" hidden>
      <div class="choice-list filter-actions">${backupButtonHtml("file", "Choose the backup file", true)}${backupButtonHtml("paste", "Paste copied text")}${isOnlyChecking ? "" : backupButtonHtml("relay", "Get it from my relay")}</div>`,
    onClick: async (action) => {
      if (action === "file") { cover.querySelector(".backup-file-input").click(); return; }
      if (action === "relay") { close(); restoreFromRelayOrConnect(); return; }
      if (action === "paste") {
        try {
          const copied = await navigator.clipboard.readText();
          if (copied.trim()) { close(); openBackupText(copied); return; }
        } catch (error) { /* no permission: paste by hand */ }
        cover.querySelector(".backup-body").innerHTML = `<div class="sheet-note">Hold inside the box and tap Paste.</div><textarea class="backup-text" aria-label="Paste the backup text"></textarea>
          <div class="choice-list filter-actions">${backupButtonHtml("pasted", "Continue", true)}${backupButtonHtml("close", "Cancel")}</div>`;
        cover.querySelector(".backup-text").focus();
      }
      if (action === "pasted") { const pasted = cover.querySelector(".backup-text").value; close(); openBackupText(pasted); }
    },
  });
  cover.querySelector(".backup-file-input").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const text = await file.text().catch(() => "");
    close();
    openBackupText(text, file.name);
  });
}

// The relay keeps its own daily copy. A phone without the address and key asks for them first; nothing is linked again.
function restoreFromRelayOrConnect() {
  offeredRelayRestore = true; // so a fresh phone is not asked twice
  if (localStorage.getItem(RELAY_ADDRESS_KEY) && localStorage.getItem(RELAY_APP_KEY_KEY)) { restoreFromRelay(false); return; }
  openSetupItemSheet({
    title: "Connect your relay", icon: "&#128279;", accent: "var(--c-4ade80)", saveLabel: "Get my backup",
    note: "Your bank logins are still on your relay. Nothing needs linking again.",
    fields: [{ id: "address", label: "Relay address", type: "url", placeholder: "https://your-relay.workers.dev", value: localStorage.getItem(RELAY_ADDRESS_KEY) || "" },
      { id: "key", label: "App key", placeholder: "paste your app key", hint: APP_KEY_HINT, value: "" }],
    save: (values) => {
      const address = values.address.replace(/\/+$/, "");
      if (!/^https:\/\/\S+\.\S+/.test(address)) return "Type the relay address, starting with https://";
      if (!values.key) return "Paste your app key.";
      localStorage.setItem(RELAY_ADDRESS_KEY, address);
      localStorage.setItem(RELAY_APP_KEY_KEY, values.key);
    },
  }, () => restoreFromRelay(false));
}

// Any of the app's files, by what is in it: a full backup, a spending history, or a settings file.
function openBackupText(text, fileName = "") {
  const content = parsedOrNull(String(text).replace(/^\uFEFF/, "").trim());
  if (!isPlainObject(content)) { showToast("That could not be read. It may be cut short or not a backup."); return; }
  if (content.kind === BACKUP_KIND) return openRestoreReview(content);
  if (content.finance_os_backup === "spending_history") return restoreSpendingHistory(content);
  if (isPlainObject(content.credit_cards)) return loadSettingsFile(content, fileName);
  showToast("That is not a backup from this app.");
}

function bankWorkIsRunning() {
  if (!refreshIsRunning && !syncIsRunning) return false; // either one would save over what was just restored
  showToast("Your bank refresh is still running. Try again in a moment.");
  return true;
}

// What is in the backup next to what is on the phone, then one clear choice.
function openRestoreReview(backup) {
  const problem = backupProblemOf(backup);
  if (problem) { showToast(problem); return; }
  const fileEntries = entriesFromFullBackup(backup);
  const phoneEntries = financeEntriesOf(localStorage);
  const phoneHasData = Boolean(phoneEntries[STORAGE_KEY]);
  const differences = phoneHasData ? backupDifferencesOf(fileEntries, phoneEntries) : [];
  const sharesWithOtherPhone = fileEntries[SYNC_ON_KEY] === "yes";
  let sendToBothPhones = false;
  const syncDetail = () => (sendToBothPhones ? "On: this backup replaces the shared set-up on both phones." : "Off: newer shared changes from the other phone win.");
  const savedText = backup.saved_ms ? new Date(backup.saved_ms).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : backup.saved_on || "an unknown day";
  const verdict = !phoneHasData ? "Complete and ready to restore." : !differences.length ? "Complete. It matches this phone exactly." : `Complete. ${plural(differences.length, "thing")} ${differences.length === 1 ? "is" : "are"} different on this phone.`;
  openBackupSheet({
    icon: "&#9851;&#65039;", color: "var(--c-fb923c)", title: `Backup from ${savedText}`,
    bodyHtml: `<div class="backup-verdict${differences.length ? "" : " is-good"}">${escapeHtml(verdict)}</div>
      ${differences.length ? `<details class="backup-more"><summary>What is different</summary><div class="small">${differences.map(escapeHtml).join("<br>")}</div></details>` : ""}
      ${backupCountsHtml(backupCountsOf(fileEntries), phoneHasData ? backupCountsOf(phoneEntries) : null)}
      ${sharesWithOtherPhone ? backupSwitchHtml("both", "Send this backup to both phones", syncDetail()) : ""}
      <div class="choice-list filter-actions">${phoneHasData
        ? (differences.length ? backupButtonHtml("replace", "Replace everything", true) + backupButtonHtml("merge", "Add it, keep extras on this phone") + backupButtonHtml("close", "Cancel")
          : backupButtonHtml("close", "Done", true) + backupButtonHtml("replace", "Restore it anyway"))
        : `${backupButtonHtml("replace", "Restore everything", true)}${backupButtonHtml("close", "Cancel")}`}</div>`,
    onClick: (action, { close, button }) => {
      if (action === "both") { sendToBothPhones = !sendToBothPhones; setBackupSwitch(button, sendToBothPhones, syncDetail()); return; }
      if (bankWorkIsRunning()) return;
      close();
      restoreFullBackup(backup, { keepExtras: action === "merge", sendToBothPhones });
    },
  });
}

// True when it is safe to go on: a copy of this phone was made, there was nothing to copy, or you chose to go on without one.
async function madeSafetyCopy() {
  if (!localStorage.getItem(STORAGE_KEY) && !localStorage.getItem(TRANSACTIONS_KEY)) { await deleteSafetyCopy().catch(() => {}); return { canContinue: true, hasCopy: false }; }
  try { await saveSafetyCopy(); return { canContinue: true, hasCopy: true }; } catch (error) { /* ask below */ }
  const answer = await askChoice("This phone could not make a safety copy", [
    { title: "Stop", detail: "Back up this phone first.", value: "stop" },
    { title: "Go on without one", detail: "You could not undo it.", value: "continue" },
  ]);
  return { canContinue: answer === "continue", hasCopy: false };
}

// Safety copy, then everything at once or nothing, then a fresh start of the app so every tab reads the restored data.
async function restoreFullBackup(backup, choices) {
  const { canContinue, hasCopy } = await madeSafetyCopy();
  if (!canContinue) { showToast("Nothing changed."); return; }
  if (bankWorkIsRunning()) return;
  let newEntries;
  try { newEntries = entriesAfterRestore(financeEntriesOf(localStorage), backup, choices); } catch (error) { showToast("That backup could not be read. Nothing changed."); return; }
  if (hasCopy) newEntries[RESTORE_UNDO_KEY] = String(Date.now()); else delete newEntries[RESTORE_UNDO_KEY];
  if (!writeEntriesOrPutBack(localStorage, newEntries)) { showToast("Not restored: this phone's storage for the app is full. Nothing changed."); return; }
  sessionStorage.setItem(RESTORE_RESULT_SESSION_KEY, JSON.stringify({ notificationsWereOn: Boolean(backup.notifications_were_on), pinWasOn: Boolean(backup.pin_was_on), hasCopy }));
  location.reload();
}

async function undoLastRestore() {
  if (bankWorkIsRunning()) return;
  const copy = await readSafetyCopy().catch(() => null);
  if (!copy || !copy.entries) { showToast("There is no copy to go back to."); return; }
  const answer = await askChoice("Undo the last restore?", [
    { title: "Undo it", detail: `Back to this phone as it was ${shortDateFromMs(copy.saved_ms)}. Anything since then goes.`, value: "undo" },
    { title: "Keep things as they are", detail: "", value: "keep" },
  ]);
  if (answer !== "undo") return;
  const { [RESTORE_UNDO_KEY]: unusedMark, ...entriesBefore } = copy.entries;
  if (!writeEntriesOrPutBack(localStorage, entriesBefore)) { showToast("Could not undo: storage is full. Nothing changed."); return; }
  await deleteSafetyCopy().catch(() => {});
  sessionStorage.setItem(RESTORE_RESULT_SESSION_KEY, JSON.stringify({ wasUndone: true }));
  location.reload();
}

// ---- After a restore ----
const APP_KEY_HINT = "It is the APP_KEY secret of your relay in Cloudflare (Workers, your relay, Settings, Variables and Secrets). Cloudflare can't show it again. Lost it? Type a new one there and use it on every phone.";

// Only the key: the address came back with the backup, and the bank logins never left the relay.
function openAppKeySheet() {
  openSetupItemSheet({
    title: "Reconnect your bank", icon: "&#128279;", accent: "var(--c-4ade80)", saveLabel: "Reconnect",
    note: "Your bank logins are still on your relay. Only the app key is missing.",
    fields: [{ id: "key", label: "App key", placeholder: "paste your app key", hint: APP_KEY_HINT, value: "" }],
    save: (values) => {
      if (!values.key) return "Paste your app key.";
      localStorage.setItem(RELAY_APP_KEY_KEY, values.key);
    },
  }, reconnectAndRefresh);
}

async function reconnectAndRefresh() {
  showToast("Reconnecting...");
  try {
    const { logins } = await askRelayFor("/logins");
    showToast(`Connected. ${plural((logins || []).length, "bank login")} still linked.`);
  } catch (error) {
    if (error.code === "WRONG_KEY") localStorage.removeItem(RELAY_APP_KEY_KEY);
    showToast(error.code === "WRONG_KEY" ? "That key does not match your relay. Try again." : refreshErrorText(error));
    if (error.code === "WRONG_KEY") openAppKeySheet();
    return;
  }
  showSettingsSummary();
  refreshFromBank();
}

function showRestoreResult() {
  const result = parsedOrNull(sessionStorage.getItem(RESTORE_RESULT_SESSION_KEY) || "null");
  sessionStorage.removeItem(RESTORE_RESULT_SESSION_KEY);
  if (!result) return;
  if (result.wasUndone) { showToast("Undone. This phone is back to how it was."); return; }
  const hasAddress = Boolean(localStorage.getItem(RELAY_ADDRESS_KEY)), hasKey = Boolean(localStorage.getItem(RELAY_APP_KEY_KEY));
  const nextSteps = [
    hasAddress && (hasKey ? "Tap Refresh for today's balances. No bank needs linking again." : "Your bank logins are safe on your relay. It only needs your app key."),
    result.notificationsWereOn && "Turn on Phone notifications again in Settings. Your choices are kept.",
    result.pinWasOn && "Set your PIN again in Settings.",
  ].filter(Boolean);
  openBackupSheet({
    icon: "&#9989;", color: "var(--c-4ade80)", title: "Everything is back",
    bodyHtml: `<div class="backup-verdict is-good">Every part was checked after saving.</div>
      ${nextSteps.map((step) => `<div class="sheet-note backup-step">${escapeHtml(step)}</div>`).join("")}
      <div class="choice-list filter-actions">${hasAddress ? backupButtonHtml(hasKey ? "refresh" : "key", hasKey ? "Refresh now" : "Enter app key", true) : ""}${backupButtonHtml("close", hasAddress ? "Later" : "Done", !hasAddress)}${result.hasCopy ? backupButtonHtml("undo", "Undo this restore") : ""}</div>`,
    onClick: (action, { close }) => {
      close();
      if (action === "refresh") reconnectAndRefresh();
      if (action === "key") openAppKeySheet();
      if (action === "undo") undoLastRestore();
    },
  });
}

// ---- The two smaller files ----
// A settings file changes only what it contains; everything else on the phone stays.
async function loadSettingsFile(fileSettings, fileName) {
  if (Number(fileSettings.settings_version) > SETTINGS_VERSION) { showToast("That file is from a newer version of the app. Tap Update app first."); return; }
  const previousSettings = loadSettings();
  const partNames = Object.keys(fileSettings).filter((key) => SETTINGS_REGISTRY[key] && key !== "settings_version");
  const answer = await askChoice("Load this settings file?", [
    { title: "Load it", detail: `Changes ${plural(partNames.length, "part")} of your set-up. Everything else stays.`, value: "load" },
    { title: "Cancel", detail: "Keep this phone as it is.", value: "cancel" },
  ]);
  if (answer !== "load") { showToast("Nothing changed."); return; }
  const { canContinue, hasCopy } = await madeSafetyCopy();
  if (!canContinue || bankWorkIsRunning()) return;
  const newSettings = settingsFromFileOver(fileSettings, previousSettings);
  keepBankAndTypedData(newSettings, previousSettings);
  if (!saveSettings(newSettings)) return;
  if (hasCopy) localStorage.setItem(RESTORE_UNDO_KEY, String(Date.now()));
  localStorage.setItem(STORAGE_KEY + "_file_name", fileName);
  showEverything();
  showSettingsSummary();
  showDataNote(`Settings file${fileName ? ` "${fileName}"` : ""} loaded at ${timeNowText()}.`);
}

// Adds back charges this phone does not have. Never removes or changes one.
function restoreSpendingHistory(history) {
  const merged = mergeHistoryBackup(loadTransactionStore(), history);
  if (!merged) { showToast("That spending history cannot be read."); return; }
  saveTransactionStore(merged.store);
  saveBillMarks([...new Set([...loadBillMarks(), ...merged.billMarks])]);
  showEverything();
  showDataNote(`Restored. ${merged.addedCount} charges added back.`);
}

for (const inputId of ["settings-file-input", "history-file-input"]) {
  document.getElementById(inputId).addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const text = await file.text().catch(() => "");
    event.target.value = "";
    openBackupText(text, file.name);
  });
}
document.getElementById("export-backup-button").addEventListener("click", openBackupExport);
document.getElementById("restore-backup-button").addEventListener("click", () => openRestoreChooser());
document.getElementById("load-file-button").addEventListener("click", () => openRestoreChooser());
document.getElementById("undo-restore-button").addEventListener("click", undoLastRestore);
window.addEventListener("load", showRestoreResult);
