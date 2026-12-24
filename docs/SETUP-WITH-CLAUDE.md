# Let Claude set it up

For most people the [Deploy button in the guide](https://titusk30.github.io/finance/guide.html) is easier: it needs no computer and no terminal. Use this page if you have **Claude Code on a computer** and would rather have Claude do the Cloudflare part.

**The one rule:** your Plaid secret never goes into a chat. Claude sets up everything around it; you type the two keys yourself, into Cloudflare. A key pasted into a chat stays in that chat's history. If it happens, make a new secret in Plaid.

## You do first
1. Get your two keys from Plaid (step 1 of the [guide](https://titusk30.github.io/finance/guide.html)).
2. Make a free Cloudflare account. Node.js 22 or newer has to be on the computer.

## Then paste this into Claude Code

```
Set up my own copy of Finance OS on my Cloudflare account.

Rules: never ask me for a key, a secret or a password, and never read one. Do not change any other Worker I have. Use only free features. Stop and tell me if a Worker named "finance" already exists.

1. Clone https://github.com/TitusK30/finance to a temporary folder. Copy its one-click folder to a new folder called my-finance and work there.
2. In wrangler.toml delete the "id" line under kv_namespaces and the "database_id" line under d1_databases, so Wrangler makes new ones.
3. Run: npm install, then npm run build.
4. Run: npx wrangler login. I will approve it in the browser.
5. Run: npx wrangler deploy. Keep the ids it writes into wrangler.toml.
6. Ask me to open a terminal window of my own in that folder and run these two, one after the other. I paste each key there, where you cannot see it:
   npx wrangler secret put PLAID_CLIENT_ID
   npx wrangler secret put PLAID_SECRET
7. When I say done, open <my address>/hello. "missing" must be an empty list and "can_claim" must be true. If not, tell me in one sentence what to fix.
8. Give me the address and tell me to open it in Safari on my iPhone right away, add it to the Home Screen, open it from there and tap "Set it up with my bank".
```

To update later, ask Claude to run `npm run build` and `npx wrangler deploy` in the same folder.

## Claude on your phone, with the Cloudflare connector

The connector can look at your Cloudflare account and help when something is stuck. It is not a good way to install the app: the app is many files, and the connector has no simple way to upload them. After you have used the Deploy button, this prompt checks the result:

```
Use my Cloudflare connector and only look, do not change anything. For my Worker named "finance", tell me in short plain words:
- is there a KV binding named TOKENS and a D1 binding named PUSH_DB?
- are there secrets named PLAID_CLIENT_ID and PLAID_SECRET? Names only. Never show or ask for a value.
- is there a 5-minute cron trigger?
- did the last build work? If not, what is the one thing to fix?
```

What was checked: the steps follow Cloudflare's own documentation. Neither prompt has been run on a real new account yet.
