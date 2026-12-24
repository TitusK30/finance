// Data safety: settings versions, one-file backups, and checks on typed numbers.
// Pure functions only (no screen, no storage), so they can be tested.

// ---- Settings versions ----
// Every saved settings object carries settings_version. When the way something is stored changes, add one step to
// SETTINGS_UPGRADES (never edit an old step): phones with older data upgrade themselves the next time the app opens.
const SETTINGS_VERSION = 2;
const SETTINGS_UPGRADES = {
  // 0 -> 1: no shape change; older settings simply had no version yet.
  1: (settings) => settings,
  // 1 -> 2: the typed take-home per overtime hour is gone; it is now worked out from the regular paycheck (takeHomeHourlyRates).
  2: (settings) => { if (settings.overtime) delete settings.overtime.take_home_per_overtime_hour; return settings; },
};

// Returns { settings, changed }. Settings from a newer copy of the app are left exactly as they are.
function upgradeSettings(settings) {
  const startVersion = Number(settings.settings_version) || 0;
  if (startVersion >= SETTINGS_VERSION) return { settings, changed: false };
  let upgraded = settings;
  for (let version = startVersion + 1; version <= SETTINGS_VERSION; version++) {
    upgraded = SETTINGS_UPGRADES[version](upgraded);
    upgraded.settings_version = version;
  }
  return { settings: upgraded, changed: true };
}

// ---- Backing up everything ----
// A full backup is every "finance_" entry this phone keeps for the app, except secrets and scratch copies.
const BACKUP_KIND = "finance_os_full_backup";
const KEYS_NEVER_BACKED_UP = ["finance_relay_key", "finance_os_pin", "finance_os_before_refresh", "finance_settings_damaged_copy", "finance_backup_phone_id", "finance_transactions_pulled", "finance_push_device"];

function isBackedUpKey(key) {
  return key.startsWith("finance_") && !KEYS_NEVER_BACKED_UP.includes(key);
}

// storedEntries: { key: text } as read from the phone. Returns the backup object to save as a file.
function fullBackupOf(storedEntries, savedOn) {
  const entries = Object.fromEntries(Object.entries(storedEntries).filter(([key]) => isBackedUpKey(key)));
  return { kind: BACKUP_KIND, saved_on: savedOn, settings_version: SETTINGS_VERSION, entries };
}

// Returns the entries to write back, or null when the file is not a full backup.
function entriesFromFullBackup(backup) {
  if (!backup || backup.kind !== BACKUP_KIND || !backup.entries || typeof backup.entries !== "object") return null;
  const entries = Object.fromEntries(Object.entries(backup.entries).filter(([key, text]) => isBackedUpKey(key) && typeof text === "string"));
  return Object.keys(entries).length ? entries : null;
}

// ---- Typed numbers ----
// Reads a typed amount strictly: "1,250.50" and "$40" are fine; "12abc", "1.2.3" and "--5" are not.
// Returns { value } (NaN when the box was left empty) or { error }.
const LARGEST_TYPED_AMOUNT = 100000000; // anything bigger is almost surely a typo
function readTypedAmount(text, fieldName, allowNegative = false) {
  const cleaned = String(text ?? "").replace(/[$,\s]/g, "");
  if (cleaned === "") return { value: NaN };
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return { error: `${fieldName}: type a number, like 125 or 125.50.` };
  const value = Number(cleaned);
  if (value < 0 && !allowNegative) return { error: `${fieldName}: use a number that is 0 or more.` };
  if (Math.abs(value) > LARGEST_TYPED_AMOUNT) return { error: `${fieldName}: that number looks too big. Check for an extra digit.` };
  return { value };
}

// ---- Household sync (two phones, one relay) ----
// Each top-level setting is a "section" with a time stamp; when both phones changed the same section, the newer one wins.
// How the app looks (theme, menu, page layouts, alerts) stays on each phone.
const SYNC_LOCAL_ONLY = ["settings_version", "theme", "menu_order", "menu_labels", "hidden_tabs", "page_layouts", "home_layout", "spending_layout", "planner_layout", "notifications"];

function syncedSections(settings) {
  return Object.keys(settings || {}).filter((key) => !SYNC_LOCAL_ONLY.includes(key));
}

// snapshot: { section: json text } as it was at the last sync. Sections that changed since get the time now.
function stampChangedSections(settings, snapshot, stamps, now) {
  const updatedStamps = { ...stamps };
  for (const section of syncedSections(settings)) {
    if (snapshot[section] !== JSON.stringify(settings[section])) updatedStamps[section] = now;
  }
  return updatedStamps;
}

function snapshotOfSections(settings) {
  return Object.fromEntries(syncedSections(settings).map((section) => [section, JSON.stringify(settings[section])]));
}

// remote: { settings, stamps } or null. Returns the merged settings and stamps, and whether this phone or the relay needs the update.
function mergeSynced(localSettings, localStamps, remote, now) {
  const mergedSettings = { ...localSettings };
  const mergedStamps = { ...localStamps };
  const remoteSettings = (remote && remote.settings) || {};
  const remoteStamps = (remote && remote.stamps) || {};
  let phoneChanged = false, relayNeedsUpdate = false;
  const sections = new Set([...syncedSections(localSettings), ...syncedSections(remoteSettings)]);
  for (const section of sections) {
    const hasLocal = section in localSettings, hasRemote = section in remoteSettings;
    const localStamp = localStamps[section] || 0, remoteStamp = remoteStamps[section] || 0;
    if (hasLocal && hasRemote && JSON.stringify(localSettings[section]) === JSON.stringify(remoteSettings[section])) {
      mergedStamps[section] = Math.max(localStamp, remoteStamp);
    } else if (hasRemote && (!hasLocal || remoteStamp > localStamp)) {
      mergedSettings[section] = remoteSettings[section];
      mergedStamps[section] = remoteStamp;
      phoneChanged = true;
    } else {
      mergedStamps[section] = localStamp || now; // something only this phone has counts as new
      relayNeedsUpdate = true;
    }
  }
  return { settings: mergedSettings, stamps: mergedStamps, phoneChanged, relayNeedsUpdate };
}

// What goes up to the relay: only the synced sections.
function syncedPart(settings) {
  return Object.fromEntries(syncedSections(settings).map((section) => [section, settings[section]]));
}

if (typeof module !== "undefined") module.exports = { SYNC_LOCAL_ONLY, syncedSections, stampChangedSections, snapshotOfSections, mergeSynced, syncedPart, SETTINGS_VERSION, upgradeSettings, BACKUP_KIND, isBackedUpKey, fullBackupOf, entriesFromFullBackup, readTypedAmount };
