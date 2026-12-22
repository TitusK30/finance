# Card whose statement closes today now shows its payment in the forecast (20261222e)
- Cause: on a card's close day the bank read pushed the open statement to next month's close, so its due date landed a month late (outside the forecast).
- Fix: a statement closing today stays the open one; it moves on only once the bank shows it issued. Same for typed-in amounts.
- Version tag 20261222e. Tests not run (not on disk); checked with sample card data.
