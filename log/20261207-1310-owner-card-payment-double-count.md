# Card payment no longer taken off checking twice

- Problem: a card payment that showed paid on the card, but not yet on checking, was taken off the checking balance. When the bank's balance dropped before its own line for the payment arrived, the payment came off twice.
- Fix: `cardPaymentsStillHeld` (app.js) and `paymentsAlreadyLeftChecking` (spending.js) compare the bank's raw checking balance with the last day's. If the balance fell by the payment, and no listed checking money in or out explains the drop, the payment is no longer held back.
- On the first run, the starting point comes from the last Home balance snapshot.
- New browser-only keys: `finance_checking_bank_days` and `finance_card_payments_left_checking`.
- Version tag 20261207e. Tests: 278 passing (new private file payment_left_checking.test.js).
