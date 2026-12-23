# Browser smoke test on every push (20261223b)
- New `test-smoke/`: `check-names.js` (every name in a browser fallback list exists and none is missing) and `smoke.js` (headless Chrome, made-up data, a pretend relay: opens every page, runs a refresh with daily upkeep and a first bank read, on a plain day and a month's last day; any page or console error fails).
- check.yml has a new `smoke` job; the required `check` job now fails when `smoke` does.
- Why: a name missing from a fallback list once broke Refresh on the phone only; Node tests cannot see that.
- Tag 20261223b (no app code changed). Checked: passes now, both scripts fail when a name is removed from a list. The private tests were not run (not on disk).
