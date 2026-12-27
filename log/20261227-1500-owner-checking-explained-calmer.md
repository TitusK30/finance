# The checking screens, made calm (20261227b)
- Same data, same math, fewer things at once. "How this number adds up" opens with the number, one status line and a three-line sum (bank says, on its way out, app shows). Behind taps: each card payment on its way (with Don't count this one and its undo), pending charges already in the bank, Last 10 days, and one quiet line for when balances were read.
- "Last 10 days": one sentence, a thin line of the bank's balance, then short day rows; days when nothing moved are put together. Tap a day for its lines, the bank's balance and what the app showed.
- Home: one short line ("Checking down $X since yesterday") instead of the long sentence. Since yesterday leads with that number, two small boxes for what it is made of, then rows.
- Long bank text wraps or ends in dots and loses its long reference numbers (the whole text shows when tapped); amounts are never cut. The smoke test now checks that at 390, 360 and 300 wide.
- Checked: 94 public tests, names check, smoke. Private tests not run (not on disk). Full theme audit not run. Not tried on a real iPhone.
