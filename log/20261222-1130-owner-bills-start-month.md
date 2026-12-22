# Bills and subscriptions can start in a later month (20261222d)
- The Bills edit sheet has Starts in: pick a later month and the item is not counted before it (totals, forecast, card plans, bill matching, no "not seen" warning). It stays visible on Bills with "starts Feb" so it can still be held and edited.
- Stored as first_month on the item. Pairs with last_month (stop from next month).
- Version tag 20261222d. Tests not run (not on disk); checked with sample data in headless Chrome and sample bills. README and CLAUDE.md updated.
