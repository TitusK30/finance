# Set it up by hand

The [guide](https://titusk30.github.io/finance/guide.html) does all of this with one button. Use this page only if you want every piece in your own hands, already have a relay, or don't want a Deploy button. What each value means is in the [README](../README.md#the-values-you-will-meet).

## Part 1: the app

### 1. Create your GitHub account
- Go to **github.com** and sign up (skip if you already have an account). Remember your username.
- Turn on two-factor sign-in: **Settings → Password and authentication → Two-factor authentication**, and follow the prompts.
- Use a password manager for every password in this guide (the iPhone Passwords app works).

### 2. Make your own copy of the app
- Open the original code in Safari or a browser: https://github.com/TitusK30/finance
- Tap **Fork**, then **Create fork**. Keep the name **finance**. Your copy must stay **public**.
- **Check:** You should now see `your-username/finance` at the top of the page.

### 3. Publish it as your own website
- In your copy, open **Settings → Pages**.
- Under **Source** choose **Deploy from a branch**. Set the branch to **main** and the folder to **/ (root)**, then tap **Save**.
- Wait 2 minutes, then open your app address: `https://your-username.github.io/finance/`
- **Check:** You should see Finance OS with a **Welcome** card. Your app address is `https://your-username.github.io/finance/`.

### 4. Put the app on your Home Screen
- On your iPhone open your app address **in Safari** (not Chrome): `https://your-username.github.io/finance/`
- Tap the **Share** button, then **Add to Home Screen**, then **Add**.
- From now on open Finance OS from your Home Screen icon.

### 5. Run the guided set-up in the app
- Open the app. On the **Welcome** card tap **Set up by hand**.
- Ten short screens, one question each: when you are paid, what lands in checking, today's checking balance, your credit cards (limit, statement day, due day), bills, subscriptions, loans, everyday debit spending, your tabs and the bank link. Tap **Skip** or **Later** for anything you do not have; **Exit** at the top keeps what you entered. Everything can be changed later in **Menu → Set up**.
- Open **Menu → Settings → Security → Set a PIN** and choose a 4-digit PIN.
- **Check:** Home now shows your balance, your forecast, and a countdown for each card. **Part 1 is done.** You can stop here and type balances in by hand, or keep going for live bank data.

## Part 2: the bank link

### 6. Create your Cloudflare account
- Go to **cloudflare.com** and sign up for the **free** plan.
- Turn on two-factor sign-in: **My Profile → Authentication**.

### 7. Create the relay and paste its code
- In Cloudflare open **Workers & Pages → Create → Start with Hello World**. Name it **finance-relay** and tap **Deploy**.
- Tap **Edit code**. Make sure the **newest version** is selected, or the editor will not accept typing.
- If you made your copy a while ago, first tap **Sync fork** on its GitHub page so it has the newest relay code.
- Copy everything in `relay/worker.mjs` of your copy.
- In the editor choose **Select All** (on iPhone use the editor menu or Command Palette), then **Paste** over everything.
- Tap **Deploy** (not Save version).

### 8. Give the relay its storage
- In Cloudflare open **Storage & Databases → KV → Create**. Name it **finance-tokens** and tap **Add**.
- Open your **finance-relay** Worker, then **Settings → Bindings → Add → KV namespace**.
- For **Variable name** type exactly **TOKENS** (capital letters). Pick **finance-tokens** and save.
- Tap **Deploy**.

### 9. Save your relay address
- On the Worker's page find its address. It ends in **.workers.dev**.
- Save it with your app key.
- **Check:** Your Plaid redirect address is `your relay address + /link`. You'll use it in the next step.

### 10. Create your Plaid account and keys
- Go to **plaid.com** and sign up. Turn on two-factor in your account security settings.
- Plaid may ask you to finish a short application before real banks work. Until it is approved, use **Sandbox** (fake banks) to try everything.
- In the Plaid dashboard open **Developers → Keys**. Write down your **client ID** and the **secret for the environment you will use** (Sandbox or Production) in your password manager.
- Open **Developers → API → Allowed redirect URIs** and add exactly this address, then save: `your relay address + /link`
- Keep Plaid's products on **Balance, Transactions, Liabilities and Investments**.
- **Check:** Never paste the secret into chat, email or screenshots.

### 11. Add your secrets to the relay
- Make your app key: a long random password from your password manager. Save it there.
- In Cloudflare open your Worker → **Settings → Variables and Secrets → Add**. Add these five, one at a time:
- **PLAID_CLIENT_ID**: type **Secret**: your Plaid client ID
- **PLAID_SECRET**: type **Secret**: your Plaid secret for Sandbox or Production
- **APP_KEY**: type **Secret**: the app key you just made
- **PLAID_ENV**: type **Text**: **sandbox** or **production** (it must match the secret you used)
- **ALLOWED_ORIGIN**: type **Text**: `https://your-username.github.io`
- Type or paste each value with **no spaces** before or after, then tap **Deploy**.
- Open your relay address in a browser: `your relay address`
- **Check:** You should see **{"error":"no"}**. That means the relay is running and locked.

### 12. Connect the app and link your banks
- In the app tap **Set it up with my bank**, then **I have one**, and paste your relay address and app key. (Already set up by hand? **Menu → Settings → Bank and sync → Relay**.)
- Tap **Sign in to my bank** and finish on Plaid's page. Add your other banks the same way. The page at `your relay address + /link` still works too.
- Tap **That's all, set me up**.
- If your bank asks for an **app-specific password**, create one in your bank's security settings and use it instead of your normal password.
- Practising in Sandbox? Plaid's test bank login is **user_good** and **pass_good**.

### 13. Check your numbers
- Look through **Here is what I found** and tap anything that is off.
- Open **Menu → Settings → Bank and sync → More options → Show linked accounts** to see everything that is linked.
- Linked something by mistake? **Menu → Settings → Bank and sync → Linked logins**, then swipe it away to remove it.

### 14. Optional: let the relay update itself
- In Cloudflare: **My Profile → API Tokens → Create Token**, pick the **Edit Cloudflare Workers** template, and create it. Copy the token (it shows once).
- On your copy's GitHub page: **Settings → Secrets and variables → Actions → New repository secret**. Add **CLOUDFLARE_API_TOKEN** (the token), **CLOUDFLARE_ACCOUNT_ID** (on the Workers & Pages overview), **RELAY_WORKER_NAME** (your Worker's name) and **RELAY_KV_ID** (Workers & Pages → KV → your TOKENS namespace → ID).
- Open the **Actions** tab → **Deploy relay** → **Run workflow**. When it shows a green tick, the relay is deployed. From now on every update deploys it for you.
- **Check:** No more pasting the relay code: updates deploy themselves.

### 15. Optional: phone notifications
- In Cloudflare open **Storage & databases → D1 SQL database → Create database**. Name it **finance-push** and create it. Leave it empty.
- Open **Workers & Pages**, your relay, then **Bindings → Add binding → D1 database**. For **Variable name** type exactly **PUSH_DB**, pick **finance-push** and add it (tap **Deploy** if it asks).
- Only if you paste the relay code by hand: in your relay open **Settings → Triggers → Cron Triggers**, tap **Add** and type `*/5 * * * *`. With the automatic updates above this is done for you.
- On your iPhone open the app **from the Home Screen** → **Settings → Notifications → Phone notifications**, switch on **Notify this phone** and tap **Allow**.
- Tap **Send a test notification**. Do the last two steps on each phone; every phone has its own switches.
- **Check:** New charges, due dates and a low checking warning now reach your phone while the app is closed.

### 16. Keep a backup, or move to a new phone
- **Settings → Backups → Back up everything → Save backup file**, then **Save to Files**. Tap **Check my backup** and open that file: it should say it matches this phone exactly.
- The file holds your relay address and app key unless you switch **Include my connection** off. Keep it private, like a password.
- On the new or reinstalled app: **Restore from a backup → Choose the backup file → Restore everything → Refresh now**.
- Do not link your banks again. The logins are still on your relay, and a second link counts as another login.
- **Check:** One file brings back every charge, budget, goal and choice.
