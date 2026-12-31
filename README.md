# Finance OS

### 👉 **Want to set it up? Follow the step-by-step guide: [titusk30.github.io/finance/guide.html](https://titusk30.github.io/finance/guide.html)**

A private cash-flow forecaster for your iPhone: a weather forecast for your bank account. It predicts your checking balance day by day for the next 40 days, warns you before it would drop below the floor you set (and tells you when to move money from savings), tracks each card's closed and open statements and due dates, and shows where your spending goes. Optionally it pulls live balances from your banks.

- Plain HTML and JavaScript. No frameworks, no build step, no server you pay for.
- Your numbers live **only on your phone**. The public code contains none of them.
- $0/month at personal scale (see [Limits and costs](#limits-and-costs)).

**See it in action:** [animated preview with sample data](https://titusk30.github.io/finance/preview.html)

> Not financial advice. Not affiliated with Plaid, Cloudflare, GitHub or any bank.

## Set it up

1. **Plaid:** [sign up](https://dashboard.plaid.com/signup) for the free Trial plan and open [your keys](https://dashboard.plaid.com/developers/keys).
2. **Cloudflare:** [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/TitusK30/finance/tree/main/one-click), paste the two keys, tap **Create and deploy**.
3. **iPhone:** open the address it gives you in Safari and add it to your Home Screen.
4. **Bank:** tap **Set it up with my bank** and sign in. The app fills in the rest.

The [guide](https://titusk30.github.io/finance/guide.html) walks through it one screen at a time. Other ways: [let Claude do it](docs/SETUP-WITH-CLAUDE.md) or [by hand](docs/SETUP-BY-HAND.md). Why it works this way: [docs/SETUP-REDESIGN.md](docs/SETUP-REDESIGN.md).

The rest of this page is the reference: what each piece is, what each value means, and how the app works.

---

## How the pieces fit

```
iPhone app (GitHub Pages)  --app key-->  Relay (Cloudflare Worker)  -->  Plaid  -->  your banks
   your numbers stay here                holds Plaid keys + bank links      read-only
```

| Piece | What it is | Cost |
|---|---|---|
| **App** | Your own copy, served by your relay (Deploy button) or by GitHub Pages (by hand), and added to your Home Screen | Free |
| **Relay** | A tiny Cloudflare Worker that talks to Plaid for you, so Plaid's keys never sit on your phone or in GitHub | Free |
| **Plaid** | The service that reads your bank balances and transactions (read-only) | Free Trial plan |

The bank link is optional. Without it you type your balances in and everything else works.

The relay returns balances and transactions only. It never returns a bank token and cannot move money.

---

## The values you will meet

### Cloudflare relay values

With the Deploy button you fill in only the two Plaid keys; the rest is made for you. They sit in the Worker under **Settings → Variables and Secrets**.

| Name | Type | What it is |
|---|---|---|
| `PLAID_CLIENT_ID` | Secret | Your Plaid client ID. 24 characters. |
| `PLAID_SECRET` | Secret | Your Plaid secret for the environment you chose. 30 characters. |
| `APP_KEY` | Secret | Only needed when you set up by hand: with the Deploy button the first phone makes its own key and the relay keeps a hash of it. If you add this secret, it always wins. A long random password you make. It is the only thing that lets your phone, and the bank-link page, talk to the relay. |
| `PLAID_ENV` | Plain text | `production` for real banks. Anything else (use `sandbox`) means Plaid's fake test banks. |
| `ALLOWED_ORIGIN` | Plain text | Not needed when the relay serves the app. Your app's website, like `https://yourname.github.io`: no path, no trailing slash. The relay only answers browser requests from this site. |
| `TOKENS` | KV binding | Where the relay keeps your bank links. The variable name must be exactly `TOKENS`. |
| `PUSH_DB` | D1 binding (optional) | Turns on [phone notifications](#phone-notifications). Without it everything else works as before. The variable name must be exactly `PUSH_DB`. |
| `PUSH_CONTACT` | Plain text (optional) | A `mailto:` or `https:` contact that Apple's and Google's push services see with each notification. Left out, it is your `ALLOWED_ORIGIN`. |
| `RELAY_LIMITER` | Rate limit binding (optional) | Added for you by the auto-deploy (120 requests a minute per address). Pasting the code by hand works without it. |
| `APPLE_APP_ID` | Plain text (optional) | Only for the future native iPhone app: lets links open the app. Leave it out for now. |

Rules that save time:
- A **Secret** hides its value after saving. To change one later, use **Rotate**.
- The Plaid secret must match `PLAID_ENV`. A Production secret with `sandbox` (or the reverse) gives `INVALID_API_KEYS` even when typed correctly.
- Type or paste values with no spaces before or after.
- Use **Deploy** after any change. A greyed-out Deploy means nothing changed.
- The relay's browser address (`https://<name>.<you>.workers.dev`) is your **relay address**. With the key set, opening it shows `{"error":"no"}`: it is running and locked.

### The three addresses

Only for a set-up by hand. With the Deploy button there is one address for everything.

| Address | Looks like | Used for |
|---|---|---|
| App address | `https://yourname.github.io/finance/` | Opening the app, adding it to the Home Screen |
| Relay address | `https://finance-relay.yourname.workers.dev` | Settings → Bank and sync → Relay, and Plaid's redirect list |
| Bank link page | relay address + `/link` | Linking banks (open in Safari, not the Home Screen app) |

Plaid's **Allowed redirect URIs** list needs the bank link page address exactly: HTTPS, no query string. Banks that use OAuth (Chase is one) need it.

### The app key

- With the Deploy button the first phone makes it by itself. **Settings → Bank and sync → More options → Copy my app key** gives it to a second phone or your password manager. Locked out of your own app (a stranger opened the address first, or the only phone was lost with no backup)? Add a secret named `APP_KEY` in Cloudflare (any long random text), deploy, and use it as the app key on your phone; the bank links stay.
- By hand, you make it once (the app can generate one: Settings → Bank and sync → Relay, leave the key empty).
- Lost it? Add an `APP_KEY` secret in Cloudflare with a new long password and paste that into the app. Your bank links stay.
- It lives in three places only: Cloudflare's `APP_KEY` secret, your password manager, and the browser storage of each phone you connect.
- It is the only thing between the internet and your balances. If it ever shows up in a chat or screenshot, change `APP_KEY` in Cloudflare and re-enter it on your phones.
- Check the relay's secrets without revealing them: a `GET` to `/diag` with the header `x-finance-key: <app key>` returns only lengths (client ID 24, secret 30) and flags stray spaces.

### Plaid

- **Environments:** Sandbox gives fake banks to practise with (test login `user_good` / `pass_good`). Production is real banks and may need a short application with Plaid first.
- **Products used:** Balance, Transactions, Liabilities and Investments.
- **Link types:** *Bank* (checking, savings, credit cards) and *Retirement / investments* (401(k), IRA).
- **Slots:** each linked login uses one Plaid "Item". The Trial plan allows about 10, and removing one does **not** give the slot back. Link only what you will use.
- **Bank quirks:** some banks ask for an **app-specific password** made in their security settings; your normal password is rejected. Some banks label a cash account "checking". HSA providers may not be supported (keep that balance typed in). Capital One card balances can be a day behind and show no pending charges.
- **`ADDITIONAL_CONSENT_REQUIRED`:** Plaid wants extra approval for some data on that login. Balances may still work; if numbers go stale, re-approve that login with Plaid.

---

## What a refresh does

Tap **↻** (or open the app after 30 minutes away).

| Item | Source |
|---|---|
| Checking | Available balance, as of today (pending charges are already off it), less any card payment your card shows as paid that has not left checking yet. Tap the Checking tile to see both numbers; **On its way out** there lists each payment, with **Don't count this one** |
| Savings | A savings, cash management or money market account. If your bank calls it "checking", the manual refresh asks once which account is your savings and remembers it. Otherwise stays as typed |
| Each card | Balance, limit, **Closed** and **Open** amounts, due dates |
| Retirement and HSA | Linked investment and HSA accounts |
| Net worth | Recalculated from your accounts |
| Transactions | Saved on the phone, used by the Spending page |
| Set-up (first refresh) | Read from your bank history: pay (how often, which day, the regular check, the payroll words, and any part your employer sends straight to savings; Zelle, Venmo and other friend transfers never count as pay), cards (limit, close and due days, annual fee), expenses (rent, utilities, phone, insurance, loans, tolls, child care, payments to a person) and subscriptions (streaming, apps, gyms, memberships), each with name, amount, day and the words the bank uses, and savings transfers. Restaurants, coffee, groceries, gas and shopping trips are never treated as bills, however regular. Only empty parts are filled; a summary shows what was found, with Undo. Settings → Bank and sync → More options → Read my bank again does it again for anything new |
| New phones: the newer reading | A phone set up for the first time from version 20261224d on also finds bills that come every week or two weeks, every 3, 6 or 12 months, a second job or a partner's pay, the loans your bank shares (balance and, for mortgages and student loans, the rate), and which of several checking accounts is the main one. It trusts the bank's own category first and reads the words on a line only when there is none. Phones set up before keep reading the bank the way they always did, so nobody's months change |
| Keeping up with changes | Once a day after a refresh, items the bank found follow the bank (a raise, a price change, a moved bill or card day); new monthly charges are suggested, never added on their own; bills that stopped are flagged. Anything you typed or edited is never changed. Less certain finds show under Set up > Is this right? |
| Logos | Store logos on charges and bills, sent by Plaid. Anything without a logo keeps its usual look. Cards keep the purple card chip |

- **Automatic:** on opening or returning to the app, it refreshes quietly if the last refresh was over 30 minutes ago. It never shows errors and keeps your old numbers if it cannot connect.
- **Manual (↻):** shows progress and errors, and asks which account is which if it cannot tell. Your answer is remembered by the account's last 4 digits.
- **Undo last refresh** is in Settings → Bank and sync → More options. A web app cannot refresh while closed; that is an iPhone limit.
- **Live balances once a day:** the first refresh of each day asks the bank for a live balance; later refreshes use the balances Plaid keeps updated with your transactions. On a paid Plaid plan a live balance is billed per request, so this keeps that cost to one per login per day. While you run on Plaid's free trial logins, Settings → Bank and sync → **Live balances** (on by default) makes every refresh live; turn it off before real billing starts.
- **Settings → Bank and sync → Linked logins** lists each login you linked. Swipe one to remove it: the relay calls Plaid's `/item/remove`, which is the only thing that stops a login's monthly fee on a paid plan, and deletes the stored link. Link it again any time from the `/link` page.
- **Settings → Bank and sync → More options → Show linked accounts** lists what each bank sent (name, type, subtype, last 4 digits), which helps when an account does not land where you expect.
- Everything else (the forecast, chart, card countdowns, Cards, Goals) is calculated from those numbers, so it all updates together.
- **Pull down** on Home also refreshes.
- **Faster refreshes:** Plaid tells your relay (a signed "webhook" call to `/plaid-webhook`) when a bank login has new charges. A refresh then skips logins with nothing new since that phone's last pull, and still pulls every login at least once a day. Nothing to set up: new links get the address automatically, and older logins get it on their next refresh. A second refresh within a minute (two phones, or a double pull-down) is answered from the first one, except a live balance, which always asks the bank.
- **Plaid hiccups** (too busy, a server error, a dropped connection) are retried a few times before a refresh reports a problem. A problem shows a plain sentence and sometimes a short "ref" code you can find in Cloudflare → your Worker → Logs.

---

## What is in the app

Menu: **Home**, **Spending**, **Budget**, **Earnings**, **Cards**, **Bills**, **Loans**, **Retirement**, **Goals**, **HSA**, **Set up**, **Settings**. Open it with the top-left button or a swipe from the left edge. **Theme:** Settings > Look and feel > **Theme** (or hold the title at the top of any page) picks **Dark, Light or Match my phone** and **Playful or Classic**. Playful is the colorful look with emojis; Classic keeps every page and button the same with a plain business font, squarer corners, calmer colors, simple line icons in the menu and no emojis. In Light, a thin dark strip stays behind the iPhone status bar so its white text can still be read. **Your menu, your way:** hold a tab and drag it to move it; hold it and let go to rename it, change its emoji or hide it; swipe it left to hide it. Hidden tabs wait under **Hidden** at the bottom of the menu (tap one to bring it back); nothing on a hidden tab is deleted. Home and Settings always stay. **Every page has Customize at the bottom** (Home, Spending, Budget, Earnings, Cards, Bills, Loans, Calendar, Goals, HSA): drag a block by its handle to move it, and flip its switch to show or hide it. Settings > Look and feel > **Menu and pages** opens the same lists. **Alerts:** the bell in the top bar collects alerts each time the app opens (checking dipping under your floor, a bill a few days past its day with no charge, a bill coming up, a card closing over your goal, a budget at 85% or over, a big charge, a bill price change, a missed loan payment, payday, Month in review). Tap one to go to its page, swipe it to dismiss it, hold it to change that kind of alert. Settings > Notifications > **In the app** has a switch and a number for each kind, plus an optional number on the app icon (iPhone asks to allow notifications first). These alerts appear when you open the app; Settings > Notifications > **Phone notifications** is the kind that reaches a closed phone (see [Phone notifications](#phone-notifications)). The Spending search box has a round x that clears the word in one tap.

| Page | What it gives you |
|---|---|
| **Home** | Today's date; in the first week of a month, **Month in review** (last month's earned, spent and left over, the best and worst budget, and the categories that went up or down most; tap it to open that month on Spending, or swipe it left and tap **Hide** to hide it until next month); Left to spend this month (needs a bank link; tap it to open the breakdown, closed it shows just the number; inside, **Save this month** chips (Net $0, $100, $250, $500, Other) set money aside and Left to spend adjusts; a new month starts back at net $0), Earned this month (pay deposits, paychecks you typed in, and **+ Add upcoming paycheck**), checking, savings, retirement and net worth (green or red triangles show the change since the day before; tap **Net worth** to see what makes it up, a line of it by week and the change this month, and add things no bank sends, like a house, a car or crypto, or a debt; tap one to update its value, swipe to remove), your credit score with a small gauge and the change since last month (hold it to log or fix a score, tap it for the history), a "move money from savings" warning or "no transfer needed" (hold it to change the floor and how many days ahead it looks: 30, 45, 60, 90 or 120), a 40-day chart of your checking balance (touch and drag to read any day), each card's closed and open statements with due and close dates, and a 40-day timeline of paydays, bills and card payments |
| **Spending** | Total spent this month (bills plus every category; tap it for **What's counted**, which also shows what was left out), then categories you can tap open (each with its budget line, like "$260 of $300 budget"), pending charges, bills and subscriptions, transfers and savings. At the bottom, question bubbles open answers in a sheet: earned compared to spent, whether budgets are on track, how much you can spend a day and stay on budget (or what was left over), which budgets are over or heading over, budgets against last month, spending outside your budgets, where to cut back (categories above your usual), how often you eat out, a pie chart of where the money went, top 5 places, spending pace and categories against last month, biggest purchases, the costliest day of the week, the daily average with where the month lands, spending per card or account, and this month against the last 6 months (only months the bank history fully covers). Each question has a finished-month wording. Browse earlier months with the arrows (needs a bank link). **Hold a charge** to change its category, **split** it across categories (part groceries, part household; the total stays the same), add a **note or tags** (search finds them), or mark it as a bill. **Needs a look** (only when there is something): a charge that looks **charged twice** (Leave one out or Both are real; a left-out one can be put back), charges with **no category** (tap to sort them one by one; a rule can do the rest), and charges whose **final amount changed** from pending (a tip, a gas hold). **Owed to you**: hold a charge and tap **Someone pays me back** (all of it or a share, a friend's name or Work); only your share counts as spending, and the rest waits here until you mark it paid back. **Refunds** are tied to the purchase they undo (same store, within 90 days), count in its category and show "$X back" on it. A charge made at the end of a month that posts in the next one stays in the month you bought it. **Tap any charge** to open its store: all-time and this-year totals, visits, average, a month, the last 6 months and every charge. **Pick many**: the check button next to the search box, then tap charges and move them to a category, tag them, mark them paid back or mark them as bills. **Filter** adds **Pick dates** and quick amounts (under $20, $20 to $100, $100 and up); **Save this filter** puts it as a chip under the search box (tap to use, hold to remove). Search **#tag** to find tagged charges in every month, and a search of one month offers "N more in other months". **Reports and export** (bottom of the page): this month, last month, this year, last year or dates you pick, with spent, earned, what you kept, where it went and a bar per month, plus **Year in review** (swipe through your year's highlights; a row on Spending offers last year's all January) and **Download spreadsheet (CSV)** with every charge, its category, card, note and tags |
| **Budget** | One place for budgets, with Spending's category colors. A month switch (any month with history, plus next month). **Left to spend** (the same tile as on Home) has two views: **Break even** (pay minus bills and spending, with **Save this month** chips) and **Budget** (your budgets plus the bills, subscriptions and expenses expected this month, minus what you spent; with a day amount). The math sits behind **How it adds up**, a few short rows; a finished month shows how it went, and next month shows its plan. **Budgets**: one card that leads with what is left (a ring of what is used, days left, about how much a day) and a status chip. Each budget is one slim row: what is left and a thin bar with today's tick. **One-time** costs added in the planner (a gift, a trip) get their own rows under **One-time this month**: tap one to see its charges and **Pick charges** (or hold a charge on Spending and pick it; one-time budgets for that month are listed first). Tap a budget for a calm sheet: what is left, one line (spent, a day, where it lands), the card to pay with, the limit with -/+ and Usual or Last month amounts, a **Just for this month** switch, Save and **Remove this budget**. Hold and drag to move, swipe to delete. Spending with no budget folds under **Not budgeted**; **+ Add a budget** lists every category, including ones you made on Spending. **Plan my budgets**: this month or next, a pinned tally (**Budgeted** out of **To spend**, any extra with **Save it** or **Spread it**), the money for the month (pay, bills, savings, one-time costs and card fees, then **To spend**) and the budgets (each shows what it usually costs and last month's budget; tap one to set it), then **just this month** or **every month**. (Can I buy it? and the Wishlist now live on the Goals tab.) |
| **Earnings** | **Earned this month** (pay deposits, paychecks you typed in, **+ Add upcoming paycheck**), your **next paycheck** (date, days away, amount, the three after it) with pay at a glance (a check, a month, a year, an hour; hold it to change your usual pay and regular hours). **Your take-home hour is worked out, not guessed:** your regular paycheck (no overtime, after every deduction and tax) divided by your regular hours in that check; an overtime hour brings home that hour times your overtime number (1.5 = time and a half). Set the hours and the overtime number in Set up > Overtime or by holding Next paycheck, **Where your paycheck goes** (you keep N% of a typical paycheck: one bar and a line each for take-home, withheld, retirement, HSA, insurance and other; tap a line for per-paycheck and per-year amounts. Type your gross pay, retirement % (pre-tax and Roth), HSA, health, dental, vision and anything else once; **withheld** is worked out as whatever is left, so no tax tables. Optionally split withheld into federal, state, Social Security and Medicare from your pay stub, and list your retirement accounts and funds by %. Work's match shows under Retirement. Hold the tile to change any of it), **History** (a bar per month the bank history covers, the average month, best month and this year so far; tap a bar to see that month above), **Overtime worked** (only your employer's paychecks count, not interest or refunds: anything above your regular check is overtime pay, divided by what an overtime hour brings home (your take-home hour x 1.5, worked out as above); shows average overtime hours a week or paycheck, how many weeks had overtime, hours and extra pay a month on average from full months, a bar per month, your biggest week, and every paycheck with its work week, amount and overtime hours; hold it to set your regular check, your regular hours, the overtime number and words in your payroll deposit), question bubbles (earned this year, a typical paycheck, overtime each month, whether this month's pay is normal, which months bring an extra paycheck, plus two tools in the same list: **What if I work overtime?** (add hours and see the extra pay land) and **How many work hours does a purchase cost?**), and **Time off** (PTO, comp time, holiday hours; hold to edit, swipe to delete; **Plan time off + a trip**) |
| **Cards** | Each card's utilization plan (how much you can spend before its statement closes to stay under your target), expiry and annual fee, your other cards, and rewards points and card benefits. Hold a card and drag it to a new spot (it lifts and the others slide aside); each card shows one bar: the fill is where the statement is heading at close, the white tick is your goal and the end is the credit limit (the legend shows goal and limit); the bar is folded away: tap the **Goal** chip on a card to show it, and hold the chip or the bar to give that card its own goal (a percent or a dollar amount); hold its bottom line to change expiry and annual fee; hold an other card to edit it, hold and drag to reorder, swipe to delete, or tap **+ Add other card**. A card benefit can be on a credit card or on **Other**. Points and benefits: hold to change, hold and drag to move, swipe to delete. Changes show in Set up too. At the bottom, the **Card playbook**: views first (Purchase, Card, Your own, Set up), then one **Adjust** line that opens the controls: type a **monthly card spending** amount (or tap Budgets, $1,500, $2,500, $4,000, $6,000) and every number updates live. Only the most useful note shows; the rest fold under **Why this split**. **By purchase** lists the purchases you spend on (the others fold under **Other purchases**), each (dining, groceries, gas, tolls, travel, American Airlines flights, streaming, Amazon, drugstores, entertainment, everything else) with how much you spend, the card to use and what it earns back; tap a row to pick its card, hold it to set your own amount. **By card** shows how much to put on each card a month, what it earns a month and a year, which purchases it covers and whether its points cover its annual fee. **Set up** matches your cards to about 25 popular US cards (earning rates checked November 2026) and sets what a point is worth. Up top: back a month, back a year, effective rate, the gain over using one card for everything, and last month's rewards against the playbook. Automatic picks the most back, lets a card with a perk win its kind (an airline card for its airline: free checked bag), and shares close calls so every card has a job. A **Most points ↔ Best for credit** slider (Balanced in the middle) decides how hard the playbook works to keep each card's statement low: toward Most points it piles each purchase on the best earner; toward Best for credit it splits purchases across cards (counting the subscriptions already on each card) so no card goes past its utilization goal, and it shows the points you give up for that. **Your own** lets you type how many dollars go on each card a month: it puts each purchase where those dollars earn the most and shows each card's statement %, what every purchase and card earns, and how it compares with the most-points split (saved when you leave a box; "Start from the planner's split" resets it). At the bottom, a bar and list show how many dollars of your monthly spending go on each card. The planner tries every split in $10 steps and then swaps between cards until no move helps; it assumes you pay each card in full every month. Budgets show the main card to use, and the budget planner shows what your plan earns back |
| **Bills** | Bills from checking and subscriptions on cards, with one monthly total. Hold one to edit its name, amount, day and card, and to type an **exact amount for a month** when you already know the bill (this month or the next two): every forecast, card plan, budget plan, Left to spend and the Calendar use it for that month, and the item shows a small "Dec $X known" tag. **Cut subscriptions** at the bottom (tick the ones to cancel). **Best card for each bill** under it: for every bill and subscription, the card that pays the most back (from each card's Card playbook match), what moving it adds a month, and a now-versus-after total; tap a bill to see every card's rate, mark it moved (it moves in the app too), keep it where it is, or say it can't go on a card. **Filter** picks cards/accounts and a part of the month, and sorts by date (1st to end or end to 1st), name A to Z, or amount (high to low or low to high). **Price change** shows when a bill or subscription was charged a new price twice in a row (at least $0.50 and no more than 30% off the amount you set, so a one-off purchase with the same name is not flagged); tap **Update to $X** or **Ignore** |
| **Goals** | The top shows your **Goal total**, one bar with the percent, what you have and what is left, then your next win (goals in progress only; reached goals sit behind **done**). Tap **You have** to see how it relates to your savings; savings that several goals follow count once. Each goal is a small card with its own ring: **+** adds money, a tap opens it in place (amounts, **Follow my savings**, **Pick a date**, Edit), and a goal you reach moves to **Done**. **Money coming and going** shows the next three amounts (tap **See all** for the rest and for past ones). **Finish by a date** and **Save a set amount** are rows that open in place, plus **Can I buy it?** (a big amount, a name, When chips for Today, Next payday or a date, Pay with pills, then a verdict card; swipe a tried purchase away) and a **Wishlist** in order of when (Soon, This year, Someday), the first three until you tap **See all**, with a round **+**; tap a wish to plan saving for it, try it in Can I buy it? or mark it **Got it**; hold to edit, swipe to delete |
| **Loans** | **Overview**: one ring with what is left to pay on every loan (tap it to see what is paid), the debt-free date, and three small chips that open in place: the next payment (split into loan and interest), what you pay each month and its share of your take-home pay, and the interest left. Below: each loan with its own small ring (tap for its page, hold to edit, swipe to delete), **What if I pay extra?**, the next two payments (**See all** shows the next 45 days) and a payoff timeline. **What if I pay extra?** has a slider and a box for an extra amount a month and shows right away how much money and time it saves; with several loans pick **Save the most** (avalanche, highest rate first) or **Quick wins** (snowball, smallest first), and **Show the plan** lists the order, with paid-off payments rolling into the next. Each loan's page has the same ring and chips (next payment, payments left, interest left) and sections that open on a tap: What if I pay extra? (also a one-time amount, or round up the payment, with a chart against the usual path), **Balance over time** (slide along it to read any month), **Payments** (paid so far and the bank check) and **Details and edit**. Estimates only, not financial advice |
| **Retirement** | Five calm things. **Saved today** (live when a bank link fills it, otherwise tap to type it) inside a ring that fills toward your goal. **Your goal** and **Retire at**, each a tap to change (years from now until you add your birthday). **How it's split:** link each account you have (401(k), Roth IRA, brokerage) as a *Retirement / investments* login and they add up into one colored bar (stocks, funds, bonds, cash), with **Each investment** and **By account** folded away. **Play with it:** slide your retirement age, what you put in and stocks vs safer, and watch one number change (tap a value to type it, pick dollars, or pick a ready mix); your plan changes only when you tap **Keep this plan**, and the mix is only ever tried. Under them, closed until you tap: **How to get there** (up to two ways to reach your goal, each with a one-tap **Use**) and **How it grows** (drag along the line to read any year). **Settings** at the bottom holds the rest: birthday, salary (typed, or from your hourly rate), what you put in, employer match (like 50% up to 6%), free company stock (dollars or a percent of your take-home check), balance and growth (how often you are paid comes from Set up). Estimates only, not financial advice |
| **Calendar (on Home)** | A month grid that marks paydays (green), bills and subscriptions (amber, with any exact amounts you typed), card payments and annual fees (purple), with the month's pay and bills under the title. Tap a day to see everything on it; tap a bill there to change it or set its exact amount; swipe the grid sideways (or use the arrows) to change months; **Today** jumps back. **+ Add task** adds one on the day you picked. Below: the color key with counts and every task (tick it off, tap its date, hold to edit, swipe to delete; finished tasks fold into **Done**) |
| **HSA** | Three calm cards. **HSA balance** (tap the number, the name, **Goes in** or **Medical bill** to change it; a linked HSA login fills the balance in) with one button, **Add money in or out**. **Where it's heading:** what the HSA will hold in up to 12 months; slide across the bars or tap 1, 3, 6 months or a year, **Count my list below** adds or leaves out the money you listed, and **How it adds up** shows the math. **Coming and going:** money you expect to put in or pay out on a date, with the balance after each (tap or hold a row to change or delete it, or swipe it left to delete; past ones sit behind **See all**). Estimates only, not financial or tax advice |
| **Set up** | A ring for the five basics, then one button for each part, with its number under the name. Each opens its own page: **Your pay** (paycheck and schedule, hours and overtime, one-time paychecks, other paychecks), **Checking** (balances, safety floor, everyday spending), **Credit cards** (your cards, utilization goal, card credits and perks, other cards), **Bills** (from checking, on cards), **Loans**, **Health** (HSA, time off), **Charge rules** (paycheck words, savings transfer words, category rules) and **Guided set-up**. **Is this right?** shows on top while the bank left something to check. Everything opens in a sheet and saves when you tap Save; swipe a list item left, or open it, to delete it |
| **Settings** | A short home screen: the bank card with **Refresh**, **Set up**, and six buttons that each show where things stand. Each opens its own page (Back, or swipe from the left edge, returns): **Bank and sync** (Refresh now, Link a bank, Linked logins, Relay, Live balances, Share with my spouse, Sync now; **More options**: Read my bank again, Show linked accounts, Copy my app key, Undo last refresh), **Look and feel** (Theme, Menu and pages, Shortcuts), **Notifications** (In the app, Phone notifications), **Security** (Set, change or remove a PIN), **Backups** (Back up everything, Restore or check a backup, Restore from my relay, Undo last restore after one; **More backup options**: spending history and a settings file) and **About** (Update app with the version, the set-up guide). Where every older setting went: [docs/SETTINGS-MAP.md](docs/SETTINGS-MAP.md) |

### How the numbers work

- **Forecast:** day by day from your checking balance, adding paydays and subtracting bills, subscriptions, card payments on their due dates, and annual fees. It looks about 60 days ahead for the transfer warning and shows 40 days on Home. Paydays follow your pay schedule: weekly, every two weeks, twice a month or monthly. An optional everyday spending number adds a weekly estimate for groceries and gas.
- **Closed** = last statement balance minus payments since it was issued. **Open** = current balance minus the unpaid closed amount, plus pending charges. Open is an estimate; banks do not report it. On Cards, a small purple line shows subscriptions and fees still coming before the statement closes (not counted in Open); tap it for the list and the expected statement total.
- **Pending charges** show in a card's Open amount (so the forecast and utilization include them). They are worked out from the bank's available credit, so it works even for banks that do not list pending items.
- **Spending** groups every charge by month and category. Card payments, transfers, deposits, savings moves and paychecks are left out (hold a transfer and pick a category to count it); refunds count against their category. Categories come from Plaid and are sometimes wrong, so add your own rules (Set up → Charge rules → Category rules). Transactions live only on the phone and anything older than about 400 days is dropped.
- **Earned this month** adds deposits to your bank accounts that the bank calls income or that mention payroll or direct deposit. If your pay is not picked up, add a word from its description under **Set up → Charge rules → Paycheck words**.
- **Bills are left out of Spending.** Bills and subscriptions are matched to charges by account, charge text and date (within 5 days of the due date), never by amount. If one slips through, hold the charge and tap **Mark as bill** at the top of the sheet. That tags the one charge (on this phone, by name and amount, so a pending charge whose name or amount changes when it posts may need marking again); the app then asks **Add it to your Bills tab?** and, if you say yes, opens the edit sheet filled in from the charge (name, amount, day, card or checking) so it becomes a monthly item on the Bills tab and in Set up. If your bank writes a bill differently from its name, put the bank's wording in the bill's "text on the bank statement" box.
- **Goals:** "Finish by a date" shows the weekly amount to save. "Save a set amount" shows what savings would be by a date. "Money coming and going" lists known amounts; money in counts toward both results and money out lowers them. Goals never change Home.
- **Typed in by you:** savings (unless linked), rewards, benefits, loans, goals, credit scores, PTO.
- **Checking, explained:** tap **Checking** on Home (or **How is this worked out** under Today) to see the app's number and a short sum: what the bank says, what is on its way out, what the app shows. Everything else is a closed row: each card payment **On its way out**, the pending charges **Already in the bank**, **Last 10 days**, and when each balance was read. **Last 10 days** (also in the **since yesterday** line under Balances) is a thin line of the bank's balance and one short row a day; days when nothing moved are put together. Tap a day for its lines, then a line to open that charge. A card payment is only held back when that card's last one was paid from this checking, and for 5 business days at most (weekends and bank holidays do not count).
- Credit card payments never show on Spending. Moves to or from your savings (set your savings bank's name in Set up) show only in the **Savings** block near the bottom of Spending.
- Swipe left on a task, goal, budget, bill, card benefit, PTO item, HSA item or Set up row to reveal **Delete**. Swiping a card's points hides them; **Show points** brings them back. Hold a points tile to change the card name, rewards program or points; **Add points** tracks points that are not on one of your cards (a hotel or airline account). Hold a budget on Spending, a task, a goal, a card benefit, an expected-money item (Goals or HSA) or a PTO item to change it. Hold a charge on Spending to move it to another category or to **Mark as bill** (button at the top of that sheet). The PTO tab's **Add item** adds your own time-off buckets, like sick time.
- On Set up, tap or hold a row to edit it. Tap a card for its short sheets: limit and statement days, its own goal, expiry and annual fee, rewards and points. Empty tabs (Cards, Bills, Spending, Earnings) show one button that opens the right sheet, and Home shows **Finish setting up** (a ring and one tap per missing basic) until all five basics are in, the bank link included; tap **Hide** or swipe it to hide it sooner.
- **First open:** a welcome card with **Start set-up** (or **Restore from a backup**). The guided set-up asks ten short questions, one per screen: when you are paid (tap the frequency and the day), what lands in checking, today's checking balance, your cards, bills, subscriptions and loans (each added in the same sheet Set up uses), everyday debit spending, which tabs you want, and the bank link. **Exit** at the top keeps what you entered.

---

## Phone notifications

Optional, free, and off until you turn them on. The relay sends them, so they arrive while the app is closed. iPhone needs iOS 16.4 or newer and the app opened from the Home Screen.

| Kind | When |
|---|---|
| **New transaction** | A new charge or deposit on a linked card or checking account, once (not again when it posts). Several at once come as one. Tap it to open that charge on Spending. Card payments and savings moves are left out unless you include them |
| **Checking below your floor** | The next 7 days dip under your safety floor. At most once a day for each dip date |
| **Card payment due** | The day before a card statement is due |
| **Bill from checking due** | The day before a bill, subscription or expense comes out of checking. Never for ones on a card |

**Every phone has its own switches.** Turning a kind, or everything, off on one phone changes only that phone. **More choices** holds the reminder time (9:00 AM to start), quiet hours, Hide amounts and Include transfers. **Send a test notification** shows what the push service really answered.

**What to expect:** new charges arrive when your bank tells Plaid, which can be hours after you paid. Due dates and the floor warning come from the last time you opened the app and stop two weeks after it, so open it now and then.

### Turn it on (once per relay)

1. Cloudflare → **Storage & databases → D1 SQL database → Create database**. Name it `finance-push` and create it. Leave it empty; the relay makes its own tables.
2. **Workers & Pages** → your relay → **Bindings → Add binding → D1 database → Add binding**. Variable name `PUSH_DB`, pick `finance-push`, then **Add binding** (tap **Deploy** if it asks).
3. The timer: with [automatic relay updates](#updating-your-copy) it is already there. If you paste the relay by hand: your relay → **Settings → Triggers → Cron Triggers → Add**, and type `*/5 * * * *`.
4. On each phone: open the app from the Home Screen → **Settings → Notifications → Phone notifications** → **Notify this phone** → **Allow**, then **Send a test notification**.

Nothing to do at Plaid: every login gets the webhook address when it is linked, and older logins get it on their next refresh in the app (a free `/item/webhook/update` call).

### How it works

- The relay asks Plaid for changes (`/transactions/sync`) when Plaid's signed webhook arrives and every 5 minutes as a backup. It keeps its own place in the list, apart from each phone's refresh, so neither can make the other miss a charge. It never calls Plaid's billed balance or refresh requests.
- The app sends the relay a small schedule when it opens or refreshes: the next 14 days of due dates, the money it expects in and out of checking, your floor, checking balance and time zone. The relay adds what it has seen since.
- **Why D1:** sending something exactly once needs a database that two runs can't both write first. Cloudflare's KV can be a minute behind and allows 1,000 writes a day; D1 is exact and its free plan allows 100,000 writes and 5 million row reads a day. This uses a tiny part of that. The timer does use about 300 of KV's 1,000 free list requests a day.
- Each phone proves itself with the app key plus its own random secret (the relay keeps only a hash), so one phone can't read, change or stop another. The signing keys are made by the relay the first time and the private one stays in the database. Turning a phone off deletes what was kept for it. Store names and amounts of charges waiting to be sent are wiped once sent, and other records after 45 days.
- Routes (all need the app key): `GET /push/key`, `POST /push/save`, `POST /push/remove`, `POST /push/test`.

---

## Sharing with a spouse or partner

Your partner can see the same accounts on their own phone without linking any bank again, so no extra Plaid slots are used. Give them three things:

| Give them | Where you find it |
|---|---|
| **The app address** | Your GitHub Pages address, like `https://yourname.github.io/finance/` |
| **The relay address** | Your Cloudflare Worker's `.workers.dev` address |
| **The app key** | Your password manager. Hand it over in person or through a password manager, never by text or email |

Then on their phone:

1. Open the app address in Safari and add it to the Home Screen.
2. **Settings → Bank and sync → Relay**: one sheet for the relay address and the app key. Leave the key empty to make a new one: the app shows it once with a **Copy key** button to paste into Cloudflare as `APP_KEY`. The app then tests the connection and says what it found. Once connected, **Settings → Bank and sync → Link a bank** opens the relay's bank link page.
3. **Settings → Bank and sync → Share with my spouse**: switch it on, on both phones. The first phone to switch on uploads its set-up; the second one takes it. No file to send. (Redeploy `relay/worker.mjs` once first: it gained a `/sync` route that stores the shared copy in your own Cloudflare storage, never bank tokens.)
4. Tap **↻** on their phone. Their balances, statements and spending fill in from the same banks.

How the sync works: every section of typed data (bills, cards, budgets, goals, wishlist and so on) carries a time. A phone sends its changes a few seconds after you save, and gets the other phone's changes when the app opens or comes back to the front (or tap **Sync now**). If you both changed the same section, the newer change wins. If both phones save at the very same moment, the relay turns the second save away, and that phone pulls the other's change, merges it and saves again, so neither edit is lost. How the app looks (theme, menu order, page layouts, alerts) stays on each phone. **Back up everything** and **Load a settings file** still work as a manual alternative.

Only share the app key with someone you would hand your bank statements to.

---

## Working together (two or more builders)

One repo is the source of truth. Everyone who builds is added under **Settings → Collaborators** and works like this:

1. Pull the newest code, then make a short branch for one small change.
2. Open a pull request the same day. The **Check** workflow runs by itself (syntax, one version tag, version bumped, relay settings documented, personal-data scan, and a headless browser that opens every page) and **Auto-merge** merges it the moment the check is green.
3. When `main` moves, **Update pull request branches** brings every open pull request up to date by itself (a real clash gets a comment instead), so nothing waits. The owner may push straight to `main` (bypass); everyone else uses pull requests.
4. Never edit `main` directly (unless you are the owner). A copy with its own relay is a mirror: **Sync from upstream** copies `main` into it every 15 minutes and **Deploy relay** then redeploys that copy's relay.

One-time setup in the original repo: **Settings → General → Allow auto-merge**; **Settings → Branches → rule for `main`**: require a pull request, require the `check` status, require branches to be up to date; optional secret `PRIVATE_WORD_REGEX` (your private words joined with `|`) to turn on the personal-data scan. In a mirror copy: add the secret `SYNC_TOKEN` (a personal access token with `repo` and `workflow` scopes) next to the four Cloudflare secrets below. In the original repo, also add `PR_UPDATE_TOKEN` (same scopes) so pull requests update themselves.

## Prefer a settings file to the in-app Set up?

You never have to use the in-app Set up. If you would rather fill in one file on a computer and load it, you can:

1. Copy `finance_settings.example.json` to `finance_settings.json` and replace the fake values. It shows every field; leave out anything you don't use.
2. Send it to your phone privately (AirDrop or the Files app, not email).
3. In the app: **Settings → Backups → More backup options → Load a settings file**.

**Automatic backup:** once a relay is connected, the app saves a copy of everything it keeps to your relay after a refresh, at most once a day (the newest copy per phone, plus one copy per day for the last 7 days, in the relay's private storage next to the bank links; only your app key can read it). **Restore from my relay** lets you pick the newest or an older day, so a bad day can be undone. On a wiped or new phone, connect the same relay and the app offers to bring the newest copy back; **Settings → Backups → Restore from my relay** does the same any time. Spending history is kept for good; only if the phone runs out of room for the app does the oldest month go.

**Moving to a new phone, or deleting and reinstalling the app:**

1. **Settings → Backups → Back up everything → Save backup file**, then **Save to Files**. The sheet counts what is inside.
2. Tap **Check my backup** and open the file you just saved. It should say **It matches this phone exactly**.
3. Delete the app, open the app's address in Safari again and add it to the Home Screen.
4. On the welcome card tap **Restore from a backup → Choose the backup file → Restore everything**, then **Refresh now**. Do not link your banks again: the logins are still on your relay, and a second link costs money.
5. Set the PIN again, and turn **Phone notifications** back on (your choices are kept).

**Include my connection** puts the relay address and app key in the file, so nothing needs typing. It starts on. The file then opens your bank data, so keep it somewhere private; switch it off for a file you share. Without it, the app asks for the app key after the restore. Cloudflare cannot show a secret again: if the key is lost, type a new `APP_KEY` there, deploy, and use the new one on every phone. The relay's own daily copy never holds the key. **Get it from my relay** in the same sheet restores that copy instead.

A restore checks the file first, keeps a safety copy (**Settings → Backups → Undo last restore**), and either puts everything back or changes nothing. **Replace everything** makes the phone exactly like the backup; **Add it, keep extras on this phone** keeps what only the phone has. With **Share with my spouse** on, newer shared changes from the other phone win unless you switch on **Send this backup to both phones**. [What a backup holds](docs/BACKUP-COVERAGE.md) lists every stored thing. Loading a settings file changes only the parts it contains; everything else on the phone stays. Dates are `YYYY-MM-DD`; card expiry is `YYYY-MM`. Never commit `finance_settings.json` to GitHub; the included `.gitignore` leaves it out.

<details>
<summary><b>Every field the settings file can hold</b></summary>

| Key | What it is |
|---|---|
| `minimum_checking_floor` | Lowest checking balance you want to stay above (starts at $500 until you change it in Set up or on Home) |
| `paycheck` | `usual_take_home_amount`, `frequency` (`weekly`, `biweekly`, `semimonthly`, `monthly`), then `pay_weekday` (weekly or biweekly), `biweekly_start_date` (biweekly), `semimonthly_days` like `[1, 15]` (twice a month) or `month_day` (monthly). Optional: `one_time_amount_overrides` (`{"2026-12-25": 1650}`), `deposit_text_contains` (words that mark your pay deposits) and `split_deposits` (`[{"account_mask": "2222", "account_name": "Savings", "amount": 250}]`: the part of each paycheck your employer sends straight to another account; `usual_take_home_amount` is the checking part only) |
| `credit_cards` | Per card: `display_name`, `credit_limit`, `statement_close_day`, `payment_due_day`, `payment_due_in_following_month` |
| `card_expirations`, `annual_card_fees`, `other_cards`, `card_benefits`, `rewards`, `credit_utilization` | Card extras: expiry (`YYYY-MM`), yearly fee (card, amount, month, day), cards without a limit tracked, credits like a travel credit (`card` is a card key or `other`, `total`, `used`), points program name, target utilization percent (`credit_utilization.target_percent`, plus optional `per_card` goals: `{ kind: "percent" or "dollars", value }`) |
| `card_order` | Order of the card tiles on the Cards page, set by holding and dragging a card |
| `budget_order` | Order of the budget cards, set by holding and dragging a budget |
| `points_order` | Order of the points tiles (`card:KEY` or `other:NAME`), set by holding and dragging |
| `monthly_bills_paid_from_checking`, `subscriptions_charged_to_cards` | Name, amount, `day_of_month` (subscriptions also name the `card`). Optional `first_month` (`YYYY-MM`): set with Starts on the Bills edit sheet; the item is not counted (totals, forecast, card plans, bill matching) before that month. Optional `last_month` (`YYYY-MM`): set when you swipe a bill on the Bills tab and choose Stop from next month; it keeps that month and the past, and drops it from later months, forecasts and totals. Optional `charge_text_contains` words to match the bank's wording, and `known_amounts` (`{ "2026-12": 187.50 }`: an exact amount for a month, set by holding the item on Bills) |
| `wishlist` | Wishlist items on the Goals tab: `name`, `low`, `high` (optional, for a range), `when` (`soon`, `year`, `someday`), `note`, `got` |
| `optional_monthly_variable_spending_allowance` | A monthly everyday-spending number for the forecast. `null` keeps it off |
| `merchant_rules`, `transfers_ignore_text` | Your own category rules (`text`, `category`) and your savings account's name on bank charges (moves to and from savings leave Spending and show in its Savings block) |
| `category_budgets` | Optional monthly limit per spending category, like `{ "GROCERIES": 400 }`. Set from the Budget tab. |
| `monthly_budgets` | Budgets by month, like `{ "2027-01": { "GROCERIES": 400 } }`. A month uses its own set, else the latest earlier one, else `category_budgets`. Set from the Budget tab and the budget planner. |
| `loans` | A list of loans: `name`, `kind` (`car`, `mortgage`, `personal`, `other`), `amount`, `annual_rate_percent`, `payment`, `first_payment_date`, `skipped_months`. `payment_text_contains` (optional words from the bank text of the payment, so the loan counts a payment only when your checking account shows it). An older single `car_loan` with the same fields still shows up as the first loan |
| `home_layout` | Home block order and hidden blocks (`order`, `hidden`), set with Customize Home |
| `spending_layout` | Spending block order and hidden blocks (`order`, `hidden`), set with Customize Spending |
| `other_points` | Points accounts not tied to a credit card (`name`, `program`, `points_balance`) |
| `overtime`, `hsa`, `pto`, `retirement`, `hidden_tabs` | Overtime (`regular_hours_per_week`, `multiplier`, optional gross `gross_hourly_rate`, `paid_days_after_period_ends`), HSA numbers, time-off buckets (`pto.buckets`: `name`, `hours`; older `pto_hours`-style numbers still read), retirement balance, and menu tabs to hide |

Category names for rules: `FOOD_AND_DRINK`, `GROCERIES`, `AMAZON`, `TOLLS`, `GENERAL_MERCHANDISE`, `TRANSPORTATION`, `TRAVEL`, `ENTERTAINMENT`, `RENT_AND_UTILITIES`, `GENERAL_SERVICES`, `PERSONAL_CARE`, `MEDICAL`, `BANK_FEES`, `OTHER`. The Set up page has a dropdown, so you only need these names for the file.

Category names for rules: `FOOD_AND_DRINK`, `GROCERIES`, `AMAZON`, `TOLLS`, `GENERAL_MERCHANDISE`, `TRANSPORTATION`, `TRAVEL`, `ENTERTAINMENT`, `RENT_AND_UTILITIES`, `GENERAL_SERVICES`, `PERSONAL_CARE`, `MEDICAL`, `BANK_FEES`, `OTHER`.
</details>

---

## Security

| Where | What is there |
|---|---|
| Public GitHub repo | App code and relay code only |
| Cloudflare secrets and KV | Plaid keys, app key, bank links |
| Cloudflare D1 (only with phone notifications) | Each phone's notification address and choices, its two-week schedule, recent charge amounts, the signing keys |
| Plaid | Your bank connections (read-only) |
| Your phone | Settings, transactions, relay address, app key, PIN hash |

- Secrets go only into Cloudflare's secrets boxes. Never into code, GitHub, chat or screenshots.
- Before it has a key, a relay tells a caller only that it is one and which setting is empty (`/hello`). Opening `/hello` in a browser shows a plain set-up checklist (what is ready, what is missing, never a value). The first phone locks it (`/claim`); a relay that holds a bank login can never be claimed.
- The relay rejects any request without the right key and allows browser calls only from your own site. Ten wrong keys from one address lock that address out for 15 minutes, and (with the automatic deploy) each address is limited to 120 requests a minute.
- Plaid's webhook calls are accepted only when Plaid's signature checks out, so nobody else can poke your relay. The bank link page only runs its own script and Plaid's.
- Read-only Plaid products cannot move money.
- Turn on two-factor sign-in for GitHub, Cloudflare and Plaid. Plaid's setting is on its personal page, `dashboard.plaid.com/personal/security`, not in the team settings.
- The PIN keeps casual snoopers out; it is not encryption. **Back up everything** now and then (the file holds your relay's app key unless you switch **Include my connection** off, so keep it private), because iOS can clear a web app's storage.
- Before every push of your own changes: search the code for your name, banks, cards, amounts and addresses, and confirm `finance_settings.json` is not staged.

---

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| The first set-up says something is still empty in Cloudflare | Add the secret it names, tap Deploy, then **Check again** |
| **Paste your app key** on a brand-new phone | Another phone locked this relay first. Copy the key from it (Settings → More), or add an `APP_KEY` secret in Cloudflare |
| The Cloudflare build failed | Your Worker → **Builds** → the newest one → **Retry build** |
| `INVALID_API_KEYS` on the link page | Secret and environment do not match. Check `/diag` lengths and `PLAID_ENV` |
| "Could not start" or `{"error":"no"}` while linking | App key wrong or changed. Re-enter it exactly |
| Settings → Bank and sync → Relay says the key does not match | The key you typed differs from the `APP_KEY` secret in Cloudflare |
| Connect to relay says it cannot reach the address | Wrong relay address, or `ALLOWED_ORIGIN` is not your app's website |
| Bank sign-in loops or fails after the bank page | Redirect address missing from Plaid's list, has a query string, or you are in the Home Screen app instead of Safari |
| Bank rejects your password | It may need an app-specific password from the bank's security settings |
| Cloudflare editor will not accept edits | Select the newest version first |
| Refresh says this phone has no set-up | Load a settings file or backup, or finish Set up, then refresh |
| Phone notifications says the relay has no `PUSH_DB` | Do steps 1 and 2 under [Phone notifications](#phone-notifications) |
| It says the relay's timer has not run | Give it 5 minutes after turning it on; then check the Cron Trigger (step 3) |
| The test works but no charges arrive | They come when the bank reports them to Plaid. Check that ↻ also shows the charge, and that quiet hours are off |
| The test says Sent but nothing shows | A Focus or Do Not Disturb is on, or notifications for the app are off in iPhone Settings |
| Spending page is empty | The relay is missing the `/transactions` route. Paste the latest `relay/worker.mjs`, Deploy, refresh |
| A card is not updating | Its statement details are missing from the bank. The refresh reports it skipped and leaves it alone |
| Wrong account matched | Run a manual refresh; it asks which is which |
| Savings or another account is not filling in | Settings → Bank and sync → More options → **Show linked accounts** shows how the bank labels it |
| A number is a day behind | Some banks (Capital One cards, for example) cache balances |
| App shows the old layout after an update | The app updates itself when opened or brought back to the front; if it still looks old, Settings → About → Update app, then close and reopen it |

### Updating your copy

**Made with the Deploy button:** Cloudflare → Workers & Pages → your Worker → **Builds** → **Retry build**. It fetches the newest app and relay; your banks and keys stay. The rest of this part is for a set-up by hand.

When the relay changes (`relay/worker.mjs`), open your Worker in Cloudflare, paste the new file over the old code and tap **Deploy**. Your secrets and saved bank links stay. Until you do, the refresh message says "Your relay is older than the app: redeploy it."

**Automatic relay updates (optional, set up once).** The workflow `.github/workflows/deploy-relay.yml` deploys the relay on every push to `main`, so you never paste it again. It skips quietly until you add four secrets in your copy's GitHub page under **Settings → Secrets and variables → Actions**:

| Secret | Where to find it |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → Create Token → **Edit Cloudflare Workers** template |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare → Workers & Pages → the right-hand side of the overview page |
| `RELAY_WORKER_NAME` | Your Worker's name, exactly as Cloudflare shows it |
| `RELAY_KV_ID` | Workers & Pages → KV → your `TOKENS` namespace → its ID |

The deploy keeps your variables, secrets (`keep_vars`) and the optional `PUSH_DB` database, adds the 5-minute timer for phone notifications, adds a free limit of 120 requests a minute per address, and also serves a copy of the app at the relay's own address (no CORS, live the moment the deploy ends; the GitHub Pages copy keeps working). Run it by hand from the **Actions** tab (**Deploy relay → Run workflow**).

If you change the code, `index.html` loads scripts as `src/x.js?v=VERSION`. Change `VERSION` every time you publish, or the phone keeps old files. After publishing, wait a few minutes: the app sees the new version the next time it opens or comes back to the front and reloads into it (**Settings → About → Update app** does the same by hand). To pull in newer versions from the original repo, use **Sync fork** on your copy's GitHub page.

---

## Limits and costs

At the time of writing every piece here was free for personal use: GitHub Pages on a public repo, one Cloudflare Worker with one KV namespace (and one D1 database for notifications), and Plaid's Trial plan. Free plans change. Check each provider's pricing page, and never add a paid service without checking the cost first.

---

## Files

```
index.html               app shell and menu (bump the ?v= tag when you publish)
guide.html               the set-up guide, one screen at a time
one-click/               what the Deploy to Cloudflare button copies (the owner's own relay does not use it)
docs/SETUP-*.md          set up by hand, set up with Claude, and why the set-up works this way
preview.html             animated preview with sample data
relay/worker.mjs         the Cloudflare relay (Plaid keys, bank links, sync, backups)
push-worker.js           shows phone notifications and opens what they are about (keeps no app files)
relay/wrangler.toml      config for the automatic relay deploy (filled in from GitHub secrets)
.github/workflows/check.yml  checks on every push and pull request, with the browser smoke test
test-smoke/              opens every page in headless Chrome with made-up data and runs a pretend refresh; first-run.js sets up a brand-new app from a pretend bank
test-public/             unit tests with made-up data (`node --test test-public/*.test.js`, Node 22 or newer)
.github/workflows/deploy-relay.yml  deploys the relay on every push once its secrets exist
src/forecast.js          day-by-day cash forecast
src/summaries.js         statements, utilization, net worth
src/spending.js          transactions: merge, categories, pending math
src/bank-timing.js       open or closed statements, and what checking already paid while the bank, card and checking catch up (math)
src/checking-page.js     "How this number adds up", "Last 10 days" of checking, and when each balance was read
src/bills.js             matches charges to your bills and subscriptions
src/logos.js             logo badges (Plaid logos only)
src/spending-page.js     Spending page
src/spending-tools.js    Search, filter, pace, budgets, merchant rules, recurring detector (math)
src/auto-review.js       Card statement days when the bank sends none, daily upkeep of bank-found items, the "Is this right?" questions (math)
src/auto-setup.js        Set up from the bank: pay (with split deposits), cards, annual fees, expenses, subscriptions and savings words read from the history (math)
src/spending-extras.js   Their tiles and sheets on the Spending page
src/setup-page.js        Set up page and guided set-up
src/first-run.js         the first set-up of a brand-new phone: connect, link banks, read them, "Here is what I found"
src/plaid-sync.js        turns relay data into your settings
src/app.js               pages, storage, refresh, auto-refresh
src/lock.js              4-digit PIN lock
src/loan.js              loan math (car, mortgage, any other)
src/goals-page.js        the Goals tab
src/tracking*.js         goal math, to-dos, credit score
src/hsa-page.js          the HSA tab
src/extra-pages.js       bills, rewards and time-off pages
src/loans-page.js        Loans tab: Overview of every loan, debt-free planner, one chip per loan, add and edit
src/planner-tools.js     tool math (work hours, saving up, workdays)
src/planner-page.js      the tool rows and their sheets (on Cards, Bills, Budget, Earnings)
src/budget-page.js       the Budget tab and the wishlist
src/earnings-page.js     the Earnings tab
src/calendar-page.js     the month calendar on Home
src/card-catalog.js      Card playbook math: popular cards' earning rates, the best card for each purchase and for each bill
src/card-playbook-page.js  Card playbook on the Cards tab
src/gestures.js          swipe to delete, hold to edit, how pop-ups rise, sink and freeze the page behind
src/settings-nav.js      Settings home, the pages behind its buttons, their icons, Back and the page slide
src/retirement.js        retirement math (pure)
src/retirement-page.js   the Retirement tab
src/theme-tokens.js      Every theme and color, and the math between them (docs/THEMES.md)
src/theme-icons.js       The line icons that replace emojis in formal themes
src/themes.js            Puts the saved theme on the screen
src/theme-editor.js      The Theme sheet and the editor (Make it yours)
src/menu-and-pages.js    hold to edit the side menu, Customize at the bottom of every page
src/alerts.js            which alerts to show (pure)
src/alerts-page.js       the bell, its inbox and the Notification Center
src/push-schedule.js     what the relay needs to know for phone notifications (math)
src/backup-page.js       Back up everything, Restore or check a backup, Undo last restore
docs/BACKUP-COVERAGE.md  everything the app stores, and whether a backup holds it
src/push-page.js         Settings > Notifications > Phone notifications, and opening a tapped notification
relay/worker.mjs         Cloudflare Worker
finance_settings.example.json   fake data showing the file format
```
