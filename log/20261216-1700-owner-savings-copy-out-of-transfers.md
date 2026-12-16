# Savings account's own copy no longer shows in Transfers (20261216a)
- A move to savings showed up twice: once in Savings (correct) and once in Transfers as "money in" (the savings account's own copy, worded with the checking bank's name).
- Transfers now skips that copy: any line on the savings account, or any line that mirrors a savings move (same amount, other direction, other account, within 5 days).
- Savings block and Earned are unchanged. Version tag 20261216a. Tests not run (not on disk); checked by hand with sample lines.
