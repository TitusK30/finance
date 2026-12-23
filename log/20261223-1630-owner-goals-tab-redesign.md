# Calmer Goals tab (20261223e)
- The tab leads with one ring for all goals, what is left and the next win. Each goal is a small card with its own ring: + adds money, a tap opens it in place (amounts, Follow my savings, Pick a date, Edit). Reaching a goal plays a short celebration, then it moves to Done (Active | Done switch).
- Money coming and going shows the next three amounts, the rest and past ones behind See all. Finish by a date and Save a set amount are rows that open in place, with quick chips. The wishlist is one short list, first three then See all.
- Adding or deleting a goal or an amount now uses the app's bottom sheets, not browser pop-ups. Delete also has a tap path (the ... button on a goal, or tapping an amount).
- New file `src/goals-page.js` (moved out of tracking-pages.js). Same settings keys and shapes; same math (tracking.js unchanged). Goals still store no due date: a date picked in Finish by a date is not kept.
- Checked in headless Chrome with sample data: dark, light and Classic, 390 and 320 wide, every add, edit, hold, swipe and delete. test-public and the smoke test pass; the private tests were not run (not on disk). Not tried on a real phone.
