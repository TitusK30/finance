# Bank timing in one place, and why a card payment is in the forecast (20261223c)
- New `src/bank-timing.js` (pure): open or closed statements, card payments held back or already gone from checking, bills and statements checking already paid. Moved from app.js, plaid-sync.js, spending.js and setup-page.js; no change in behavior.
- Each card payment in the forecast carries a short reason. Home's Next 40 days shows it only after tapping that row; tapping Today shows a payment that was skipped because checking already paid it.
- New `test-public/bank-timing.test.js` (made-up data, 9 tests), also run by the `smoke` job.
- Checked: 1,500 random cases through the old and new build in headless Chrome gave the same statements, holds, forecast and Home text; smoke test passes. The private tests were not run (not on disk); spending.js still hands out the two moved functions for them.
- Known, unchanged: the "already paid" match allows about a cent of difference, so a one-cent-off drop can still match.
