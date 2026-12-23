# Forecast no longer takes a card payment twice (20261223a)
- A closed card statement due today that the bank still shows owed, while checking's balance already fell by that amount since yesterday, is treated as paid and left out of today's forecast.
- Matched together with the unpaid bills (same exact-to-the-cent drop check), so it never guesses.
- Version tag 20261223a. Tests not run (not on disk); checked with a sample card (balance 698.32 instead of -196.54).
