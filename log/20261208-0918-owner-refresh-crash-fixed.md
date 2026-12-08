# Refresh crash fixed

- Cause: in the browser, the daily bank upkeep called `autoSeenKey` through a helper list that did not include it, so any refresh that found a new recurring charge stopped before saving.
- Fix: added it to the list in auto-review.js. Reproduced and confirmed by loading the scripts the way the phone does.
- The tests load modules with require, which is why they did not catch this. A browser-style load test is worth adding.
- Version tag 20261208b. Full tests not run (owner approved for this session).
