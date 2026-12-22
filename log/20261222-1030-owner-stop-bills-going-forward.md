# Stop a bill from next month, and re-link a bill to its bank charge (20261222b)
- Swiping a bill or subscription on Bills now asks: Stop from next month (keeps this and every past month) or Delete completely. A stopped item stores `last_month`; matching, the forecast, Bills totals and card plans skip later months, and the tile says "stops after Dec".
- Why: deleting a bill made its past charges fall out of Spending. Stopping keeps them.
- The Bills edit sheet now has "Shows on the bank as" plus nearby bank charges no bill has claimed; tap one to fill the words. This repairs a bill re-added without its words so its charge matches again.
- Version tag 20261222b. Tests not run (not on disk); checked with sample data in headless Chrome and sample bills. README and CLAUDE.md updated.
