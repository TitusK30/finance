# The new set-up: what changed and why

## Before and after
| | Before | Now |
|---|---|---|
| Steps in the guide | 14 | 4 |
| Things to do in them | 54 | 12 |
| Values to copy or type | 10 (GitHub name, relay address in 3 places, the storage name, 5 settings, the app key on 2 screens) | 2 (Plaid's client_id and secret) |
| Code to paste | the whole relay | none |
| Typing in the app | pay, balances, cards, bills or a link page | none when the bank sends the data |

Counted from the old and the new guide, without optional parts. Bank sign-ins are counted once.

## The journey
1. Plaid: sign up, copy two keys.
2. Deploy to Cloudflare: one button, paste the two keys.
3. Open the new address on the iPhone, add it to the Home Screen.
4. Tap **Set it up with my bank**, sign in, tap **That's all, set me up**. The app reads the history and shows **Here is what I found**.

## Decisions
- **A Deploy button, not pasted code.** `one-click/` is a tiny project of its own. Cloudflare copies it to the person's GitHub, makes the KV storage and the D1 database, asks for the two secrets and deploys. The build fetches the newest app and relay from this repo, so there is no second copy of the code to keep in step.
- **The app is served by the relay itself.** One address instead of three, no `ALLOWED_ORIGIN`, no redirect list, nothing to type into the app. That also made a separate `/setup` page pointless: the app is the first page.
- **Nobody makes or pastes an app key.** The first phone makes one and the relay keeps only its hash (`/claim`, in D1, where two phones can never both win).
- **Plaid's own hosted sign-in page.** It needs no address in Plaid's settings and works from the Home Screen app. The relay asks Plaid what was linked, so no bank token reaches the phone.
- **Claude as a second way in**, not the first: [SETUP-WITH-CLAUDE.md](SETUP-WITH-CLAUDE.md). It needs a computer, and the secret still has to be typed by the person.
- **The old way stays:** [SETUP-BY-HAND.md](SETUP-BY-HAND.md). A relay with an `APP_KEY` secret works exactly as before.

## Tradeoffs, plainly
- **First phone wins.** Until the first phone opens the app, anyone who guessed the address could lock it. They would find no bank data, and an `APP_KEY` secret added in Cloudflare takes it back. The guide says to open it soon and has a "Locked out?" help line (add an `APP_KEY` secret in Cloudflare; nothing is lost). Kept on purpose: asking every new user to type a setup code would add a step to save a rare, harmless, recoverable case.
- **The key lives on the phone.** Lose the phone with no backup and no second phone, and you add an `APP_KEY` secret in Cloudflare. The bank links are still there.
- **Updating is a tap in Cloudflare** (Retry build), and it takes whatever is newest here. Someone who wants to read changes first can point `FINANCE_SOURCE` at a copy of their own.
- **Three accounts are still needed** (Plaid, GitHub, Cloudflare). Nobody can make those for someone else, and Plaid checks who you are.

## How well it reads a bank
Made-up households only (`test-public/`). "Old way" is how phones set up before still read, on purpose.

| Set | Charges right | Set-up facts right | Old way |
|---|---|---|---|
| Second held-back set, first score, before any fix | 1,550 of 1,580 | 32 of 41 | 1,528 and 27 of 41 |
| Last blind set, scored once, logic not changed after | 780 of 785 | 25 of 25 | 760 and 15 of 27 |

After fixing what the first one showed, every known household and 500 random ones read fully right, but those are the ones it was tuned on. The two rows above are the honest numbers. Its five misses are stores from a bank that sends no categories; they land in Other, not in a wrong category. A "fact" is one piece of the set-up: the pay schedule, a bill with its day and kind, a loan. The totals can differ between the ways because a wrong extra find counts as one more miss.

**What it asks instead of guessing** (one tap each, under Is this right?): rent or anything else paid to a person, a check written every month, a small plan the bank does not name, and anything seen only once on a brand-new account.

**What it cannot know:** what is left on a loan and its rate, unless the lender's login is linked too (it offers the loan sheet, filled in as far as it can); pay before taxes; card points.

## Not verified
A real run of the Deploy button, a real Plaid sign-in, a real iPhone. Wrangler could not be run where this was built, so `one-click/wrangler.toml` was checked against the live relay's file and Cloudflare's documentation only.
