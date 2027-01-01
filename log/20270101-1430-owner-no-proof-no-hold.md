# No proof, no hold (20270101b)
- 20270101a did not cover the real case: with no useful balance from before the payment, an unlisted card payment was still taken off the bank's number.
- Now a card payment is held back only with proof: a bank balance kept from two to six days before it and no fall of that amount since, a card from another bank than checking, and two business days at most (was five). Otherwise Checking is exactly the bank's available balance.
- The saved number is worked out again each time the app opens, not only on a refresh. One saved by an older version, restored from a backup or sent by the other phone starts over from the bank's number, and held payments that no longer count are dropped. Yesterday's saved balance is put right too, so the change stays like with like.
- Household sync: a checking number from a phone still on an older app never replaces a newer one.
- Some older tests changed with the rule: their made-up households now keep an earlier balance, the longest hold is two business days, and a big unlisted fall in checking means no hold.
- Relay unchanged. 123 public tests, names check, smoke. Private tests not run (not on disk). Not tried with real bank data.
