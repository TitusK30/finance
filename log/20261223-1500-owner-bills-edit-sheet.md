# Calmer Bills edit sheet (20261223d)
- Holding a bill or subscription now opens a sheet that leads with its logo, name and amount (tap to type, or nudge with - and +), then the day and card as two buttons. Shows under is a sliding switch; Starts, One month only and Bank matching are rows that show their value and open in place, one at a time. Save stays pinned at the bottom.
- Same fields, same saved data. Days are picked from a strip instead of typed. Animations are off with reduced motion.
- Version tag 20261223d. Checked in headless Chrome with sample data: 26 edits through the old and new sheet saved identical settings. test-public and the smoke test pass; the private tests were not run (not on disk). Not tried on a real phone.
- Known, unchanged: renaming an item that has no bank words makes it look for the new name on the bank (the Bank matching row now shows this).
