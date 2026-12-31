# Total spent = bills + the category cards (20261231c)
- Bug: the big total added transfers out and took off transfers in, so a large deposit made it far lower than the cards under it. Left to spend, finished months on Budget and some questions did the same. Now one sum (`monthSpendingTotals`) is used everywhere and transfers are in none of it. After a month with a large deposit the total goes UP to the real one, and Left to spend goes down by the same amount.
- Lines that still slipped into categories, now left out until held and given a category: unnamed PayPal and ATM lines, unnamed moves to or from your own savings (found by their other half), the savings account's own withdrawals, and Apple Cash, Cash App and Venmo sent from a card. A pending transfer no longer shows on the Pending card. A bill's words can no longer pull a card payment or savings move into bills.
- The Transfers block now lists all of those, so each can be held.
- New: tap the total (or What's counted) for what is in it by category, and what was left out.
- Works in both ways of reading the bank.
- 108 public tests, names check, smoke (new walk: test-smoke/whats-counted.js). Private tests and the full theme audit not run. Not tried with real bank data.
- Not changed: a savings move cannot be held and given a category; it stays out of spending.
