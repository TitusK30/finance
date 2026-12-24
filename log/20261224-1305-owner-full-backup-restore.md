# Backups that miss nothing, and a restore you can trust (20261224c)
- Every stored entry and settings part is now listed in BACKUP_REGISTRY and SETTINGS_REGISTRY (data-safety.js) and docs/BACKUP-COVERAGE.md, which also lists the gaps found. A test fails when new storage is not listed.
- Back up everything: a sheet with counts, the phone's share sheet (Save to Files) first, then a download, then copy as text. A cancelled save no longer counts as a backup.
- Include my connection (relay address and app key) starts on, the owner's choice, with a warning to keep the file private. The relay's own copy and household sync never hold the key.
- Restore or check a backup: file, paste or the relay; checks the file, shows counts and differences, keeps a safety copy (Undo last restore), writes all or nothing, then reloads. It asks only for the app key when that is all that is missing, and never links a bank.
- With sharing on, newer shared changes from the other phone win unless Send this backup to both phones is switched on.
- A settings file now keeps every part it does not contain. The connection test counts the logins already linked instead of suggesting to link a bank.
- Relay code unchanged. Checked: 46 public tests, the names check and the smoke test, which now fills every entry, backs up, wipes, restores and compares every page on two dates (with sabotage runs to prove it notices), plus about 16,000 made-up charges. The private tests were not run (not on disk).
- Waiting on the owner: not tried on a real iPhone yet (Save to Files, the file picker). Save, tap Check my backup, and try it in a Safari tab before deleting the app.
