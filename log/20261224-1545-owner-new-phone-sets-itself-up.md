# A brand-new phone sets itself up from the bank (20261224d)
- New first set-up (src/first-run.js): Set it up with my bank, link on Plaid's own page, then the app waits for the history, fills in everything and shows "Here is what I found". One tap changes any piece; unsure finds are one-tap questions.
- Better reading of the bank, only on phones that start blank: weekly, every-two-weeks and every 3, 6 or 12 month bills, a second paycheck, loans the bank shares, transfers between own accounts, lines without a category. Phones set up before read exactly as before (same results as the previous version on 320 made-up households; the test fails if that changes).
- Fixed: on a phone with no set-up at all, the very first bank refresh always failed (the blank settings had no retirement part).
- Accuracy on made-up households: a blind set written after the logic was frozen and scored once: 780 of 785 charges, 25 of 25 set-up facts (the old way: 760 and 15 of 27). An earlier held-back set first scored 1550 of 1580 and 32 of 41; its misses were fixed. Made-up data only, so real banks will still surprise.
- Relay: new routes /hello, /claim, /link-start, /link-finish, /linked. A relay with an APP_KEY secret can never be claimed and works as before. RELAY_VERSION is unchanged; wrangler.toml and the deploy workflow are unchanged.
- Checked: 60 public tests, names check, smoke test, and the new first-run browser test (9 households, every tab). Private tests not run (not on disk). Not tried with real Plaid or on a real phone.
- Next: the one-click relay and the new guide.
