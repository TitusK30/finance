# Loans tab redesign: one ring, everything else behind a tap (20261223e)
- Overview: a ring with what is left (tap flips to paid), three chips that open in place, loan rows with small rings (tap opens, hold edits, swipe deletes), "What if I pay extra?" with a slider, the next two payments, a one-line payoff timeline. Each loan's page has the same shape. Loan math, settings and data are unchanged.
- "Get debt-free sooner" and "Pay it off faster" are now one card (in index.html) that moves to the view on screen. It starts at +$100 a month.
- The add/edit sheet has paired fields, and removing a loan asks in a styled sheet.
- Loans has no divider lines between its blocks (open space instead). The default block order is now ring, chips, loans, extra, coming up, timeline; a saved order is kept.
- Tag 20261223e. Checked in headless Chrome with sample loans: none, one, three, paid off, missed payments, waived last payment, long name, Dark, Light, Classic, reduced motion; test-public and smoke test pass. The private tests were not run (not on disk). Not checked on a real iPhone.
