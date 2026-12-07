# Card payment double count: allow a small gap

- The check for "the checking balance already fell by a held-back card payment" allowed only $1 of difference. A small deposit the feed had not listed yet (about $20) arrived alongside the payment, so the check missed it and the payment was still taken off twice.
- `paymentsAlreadyLeftChecking` now accepts a drop within 5% of the payment (at least $1).
- Version tag 20261207f. Tests: 279 passing.
