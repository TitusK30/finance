# The bank's checking number is the truth (20270101a)
- Bug: a card payment already in the bank's available balance was taken off a second time. The live balance can be ahead of the bank's own list; the app then looked for a drop of exactly the payment's amount since before it, and another unlisted move on the same day broke that match. With the line on the phone it was always matched, whatever its words.
- Now held back only when surely not in the bank's number: not listed (posted or pending), no unexplained drop of at least its amount since any of the 6 days before it, and a card whose last payment reached checking on a later day.
- Two cards paid the same amount: last digits in the line, then the card's bank, decide whose it is. A card sent twice by a doubly linked bank counts once.
- Forecast and month calendar: a closed statement checking already lists as paid is left out (the known gap from 20261227a). "PAYMENT TO (bank) CARD ENDING IN" reads as a card payment everywhere.
- Home's triangle and Since yesterday: earlier days with a wrong hold are put right, so the fix does not look like money coming in.
- A bill due today with an amount typed for this month no longer says (est.).
- Relay unchanged. 119 public tests, names check, smoke (new walk: test-smoke/checking-listed.js). Private tests not run (not on disk). Not tried with real bank data.
- Left as is: with no balance kept from before a payment, and a card that normally reaches checking later, a payment that is not listed is still held.
