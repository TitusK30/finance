// Finance OS relay (Cloudflare Worker).
// Holds the Plaid keys and bank links so neither sits on the phone or in the public repo.
// Sends back balances and card statement details only. It never returns a bank link token.

// Which website may call this relay. Set the ALLOWED_ORIGIN variable in Cloudflare (for example https://your-name.github.io).
// The line below is only the fallback if that variable is missing.
const ALLOWED_ORIGIN_FALLBACK = "https://YOUR-GITHUB-USERNAME.github.io";
const FRESH_ENOUGH_DAYS = 3;
// Bump when the relay changes in a way the app needs to know about. The app compares it with the version it expects.
const RELAY_VERSION = 2;
const DAY_MS = 86400000;
const REFRESH_CACHE_MS = 60000; // a second refresh within a minute is answered from the last one (live=1 always asks the bank)
const BACKUP_DAYS_KEPT = 7;
const WRONG_KEY_LIMIT = 10; // wrong app keys from one address before it is locked out
const LOCKOUT_SECONDS = 900;


// The one-time bank link page. It holds no secrets and lives on the relay's own address,
// so it is kept apart from the Finance OS app and its saved data.
const LINK_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link a bank</title>
<style>
body{background:#0d0f14;color:#e8eaf0;font-family:-apple-system,system-ui,sans-serif;margin:0;padding:24px 16px}
main{max-width:480px;margin:0 auto}
.tile{background:#1a1d24;border-radius:16px;padding:16px}
label{display:block;color:#8b92a1;font-size:14px;margin:12px 0 4px}
input,select{width:100%;box-sizing:border-box;background:#0d0f14;color:#e8eaf0;border:1px solid #2a2e38;border-radius:12px;padding:14px;font-size:16px}
button{width:100%;margin-top:16px;padding:16px;font-size:17px;border:0;border-radius:12px;background:#3b82f6;color:#fff}
#status{color:#8b92a1;font-size:14px;margin-top:12px}
.note{color:#8b92a1;font-size:14px;margin-top:12px}
</style></head><body><main>
<h2>Link a bank</h2>
<div class="tile">
<label>App key</label><input id="app-key" type="password" autocomplete="off">
<label>Name for this login (for example, your bank's name)</label><input id="login-label">
<label>Type</label><select id="login-kind"><option value="bank">Bank or credit card</option><option value="investments">Retirement / investments</option></select>
<button id="link-button">Link</button>
<div id="update-note" class="note" hidden>Update mode: pick which accounts this bank login shares (for example, add a missing card). Nothing new is billed and no duplicate login is made.</div>
<div id="status"></div>
</div></main>
<script src="https://cdn.plaid.com/link/v2/stable/link-initialize.js"></script>
<script nonce="SCRIPT_NONCE">
var keyInput = document.getElementById("app-key");
var labelInput = document.getElementById("login-label");
var kindInput = document.getElementById("login-kind");
var statusLine = document.getElementById("status");
keyInput.value = localStorage.getItem("relay_key") || "";
labelInput.value = localStorage.getItem("relay_label") || "";
function askRelay(path, body) {
  return fetch(path, { method: "POST", headers: { "x-finance-key": keyInput.value, "content-type": "application/json" }, body: JSON.stringify(body) })
    .then(function (response) { return response.json().then(function (data) { if (!response.ok) throw new Error(data.error || "Relay said no"); return data; }); });
}
var updateItemId = new URLSearchParams(location.search).get("update");
var isOAuthReturn = location.search.indexOf("oauth_state_id") !== -1;
if (updateItemId) localStorage.setItem("relay_link_update", updateItemId);
else if (!isOAuthReturn) localStorage.removeItem("relay_link_update");
var isUpdating = Boolean(localStorage.getItem("relay_link_update"));
if (isUpdating) { document.getElementById("update-note").hidden = false; document.getElementById("link-button").textContent = "Choose accounts"; }
function openPlaid(linkToken, receivedRedirectUri) {
  Plaid.create({
    token: linkToken,
    receivedRedirectUri: receivedRedirectUri,
    onSuccess: function (publicToken) {
      if (localStorage.getItem("relay_link_update")) {
        localStorage.removeItem("relay_link_update"); localStorage.removeItem("relay_link_token");
        statusLine.textContent = "Accounts updated. Close this page and refresh the app.";
        return;
      }
      statusLine.textContent = "Saving...";
      askRelay("/exchange", { public_token: publicToken, label: labelInput.value })
        .then(function () { statusLine.textContent = "Linked. You can close this page."; localStorage.removeItem("relay_link_token"); })
        .catch(function (error) { statusLine.textContent = "Could not save: " + error.message; });
    },
    onExit: function () {
      localStorage.removeItem("relay_link_update");
      if (statusLine.textContent.indexOf("Linked") !== 0) statusLine.textContent = "Closed before finishing.";
    }
  }).open();
}
document.getElementById("link-button").addEventListener("click", function () {
  localStorage.setItem("relay_key", keyInput.value);
  localStorage.setItem("relay_label", labelInput.value);
  statusLine.textContent = "Starting...";
  askRelay("/link-token", isUpdating ? { item_id: localStorage.getItem("relay_link_update") } : { kind: kindInput.value })
    .then(function (data) { localStorage.setItem("relay_link_token", data.link_token); openPlaid(data.link_token); })
    .catch(function (error) { statusLine.textContent = "Could not start: " + error.message; });
});
if (isOAuthReturn) {
  var savedToken = localStorage.getItem("relay_link_token");
  if (savedToken) openPlaid(savedToken, location.href);
}
</script></body></html>`;

function plaidBaseUrl(env) {
  return env.PLAID_ENV === "production" ? "https://production.plaid.com" : "https://sandbox.plaid.com";
}

// Plaid's own hiccups (too many requests, a server error, a dropped connection) are tried again a few times with a short wait.
// A public token can only be exchanged once, so that call is never repeated.
const PLAID_CALLS_NEVER_REPEATED = ["/item/public_token/exchange"];
const waitMs = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
async function callPlaid(env, path, body) {
  const attempts = PLAID_CALLS_NEVER_REPEATED.includes(path) ? 1 : 3;
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(plaidBaseUrl(env) + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "PLAID-CLIENT-ID": env.PLAID_CLIENT_ID, "PLAID-SECRET": env.PLAID_SECRET },
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (attempt >= attempts) throw new Error("PLAID_UNREACHABLE");
      await waitMs(300 * 2 ** attempt);
      continue;
    }
    const isWorthRetrying = response.status === 429 || response.status >= 500;
    if (isWorthRetrying && attempt < attempts) { await waitMs(300 * 2 ** attempt); continue; }
    const data = await response.json().catch(() => ({ error_code: "PLAID_UNAVAILABLE" }));
    if (!response.ok || data.error_code) throw new Error(data.error_code || "PLAID_ERROR");
    return data;
  }
}

function sameText(first, second) {
  if (typeof first !== "string" || typeof second !== "string" || first.length !== second.length) return false;
  let differences = 0;
  for (let position = 0; position < first.length; position++) differences |= first.charCodeAt(position) ^ second.charCodeAt(position);
  return differences === 0;
}

function jsonReply(allowedOrigin, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Relay-Version": String(RELAY_VERSION),
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Headers": "content-type, x-finance-key",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Expose-Headers": "x-relay-version",
    },
  });
}

// Only error codes made of capital letters (Plaid's, or this relay's own) go back to the phone; anything else becomes RELAY_ERROR.
function safeErrorCode(error) {
  return /^[A-Z0-9_]{3,60}$/.test(String(error && error.message)) ? error.message : "RELAY_ERROR";
}

// The link page may only load Plaid's script and run its own script (by nonce), and no other site may frame it.
function linkPageReply() {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(LINK_PAGE.replace("SCRIPT_NONCE", nonce), { headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": `default-src 'self'; script-src 'nonce-${nonce}' https://cdn.plaid.com; frame-src https://cdn.plaid.com https://*.plaid.com; connect-src 'self' https://*.plaid.com; img-src 'self' data: https://*.plaid.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  } });
}

// Apple's Universal Links file, for the native app later (bank logins return to /link). APPLE_APP_ID (TEAMID.bundle.id) is an optional variable.
function appleAppSiteAssociation(env) {
  const details = env.APPLE_APP_ID ? [{ appIDs: [env.APPLE_APP_ID], components: [{ "/": "/link*" }] }] : [];
  return new Response(JSON.stringify({ applinks: { details } }), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=3600" } });
}

// ---- Plaid webhooks: Plaid says when a login has new transactions, so a refresh can skip logins with nothing new ----
// Logins linked before webhooks existed get the address once (free call), the first time a refresh sees them.
async function makeSureWebhookIsSet(env, storedKey, item, relayAddress) {
  const webhookAddress = relayAddress + "/plaid-webhook";
  if (item.webhook_url === webhookAddress) return;
  try {
    await callPlaid(env, "/item/webhook/update", { access_token: item.access_token, webhook: webhookAddress });
    item.webhook_url = webhookAddress;
    await env.TOKENS.put(storedKey, JSON.stringify(item));
  } catch (error) {
    // not fatal: this login simply keeps being pulled every refresh
  }
}

function base64UrlBytes(text) {
  const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  return Uint8Array.from(plain, (character) => character.charCodeAt(0));
}

// Plaid signs every webhook (ES256 JWT in the Plaid-Verification header) with a key it publishes. Anything unsigned, old,
// or whose body does not match the signed hash is ignored, so nobody else can mark logins as changed.
async function plaidWebhookIsGenuine(env, request, bodyText) {
  const [headerPart, payloadPart, signaturePart] = String(request.headers.get("plaid-verification") || "").split(".");
  if (!signaturePart) return false;
  const header = JSON.parse(new TextDecoder().decode(base64UrlBytes(headerPart)));
  if (header.alg !== "ES256" || !/^[A-Za-z0-9_-]{1,100}$/.test(String(header.kid || ""))) return false;
  const cachedKeyText = await env.TOKENS.get("webhookkey:" + header.kid);
  let key = cachedKeyText ? JSON.parse(cachedKeyText) : null;
  if (!key) {
    key = (await callPlaid(env, "/webhook_verification_key/get", { key_id: header.kid })).key;
    await env.TOKENS.put("webhookkey:" + header.kid, JSON.stringify(key), { expirationTtl: 86400 });
  }
  if (key.expired_at) return false;
  const publicKey = await crypto.subtle.importKey("jwk", { kty: key.kty, crv: key.crv, x: key.x, y: key.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const isSigned = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, base64UrlBytes(signaturePart), new TextEncoder().encode(headerPart + "." + payloadPart));
  if (!isSigned) return false;
  const payload = JSON.parse(new TextDecoder().decode(base64UrlBytes(payloadPart)));
  if (Math.abs(Date.now() / 1000 - Number(payload.iat)) > 300) return false;
  const bodyHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bodyText)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return sameText(bodyHash, payload.request_body_sha256);
}

// Remembers, per login, that webhooks work and when Plaid last said there were new transactions. Returns the login's id when it has some.
async function rememberWebhook(env, bodyText) {
  const { webhook_type, webhook_code, item_id } = JSON.parse(bodyText);
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(String(item_id || "")) || !(await env.TOKENS.get("item:" + item_id))) return;
  const newsText = await env.TOKENS.get("news:" + item_id);
  const news = newsText ? JSON.parse(newsText) : {};
  news.seen_ms = Date.now();
  if (webhook_type === "TRANSACTIONS") news.transactions_ms = Date.now();
  if (webhook_type === "ITEM") news.item_code = String(webhook_code || "").slice(0, 60);
  await env.TOKENS.put("news:" + item_id, JSON.stringify(news));
  await env.TOKENS.delete("cache:refresh");
  return webhook_type === "TRANSACTIONS" ? item_id : null;
}

// ---- First set-up: the first phone locks the relay, and Plaid's own hosted page links a bank ----
// A relay made with the Deploy button has no APP_KEY secret. The first phone makes a key and /claim keeps only its hash.
// D1 is used because it is exact: two phones claiming at the same moment can never both win. An APP_KEY secret always wins.
const CLAIM_TABLE = "CREATE TABLE IF NOT EXISTS relay_key (id INTEGER PRIMARY KEY CHECK (id = 1), key_hash TEXT NOT NULL, made_ms INTEGER NOT NULL)";
async function claimedKeyHash(env) {
  if (!env.PUSH_DB) return null;
  try { return (await env.PUSH_DB.prepare("SELECT key_hash FROM relay_key WHERE id = 1").first())?.key_hash || null; } catch (error) {
    if (/no such table/i.test(String(error && error.message))) return null; // never claimed
    throw error;
  }
}

// Only a relay with no key and no bank login yet can be claimed, so a relay that lost its key never opens up to a stranger.
async function claimRelay(env, givenKey) {
  if (env.APP_KEY) return { data: { error: "ALREADY_LOCKED" }, status: 409 };
  if (!env.PUSH_DB) return { data: { error: "APP_KEY_NOT_SET" }, status: 500 };
  if (!/^[a-f0-9]{48}$/.test(String(givenKey || ""))) return { data: { error: "BAD_REQUEST" }, status: 400 };
  if ((await env.TOKENS.list({ prefix: "item:" })).keys.length) return { data: { error: "ALREADY_LOCKED" }, status: 409 };
  await env.PUSH_DB.prepare(CLAIM_TABLE).run();
  const keyHash = await secretHash(givenKey);
  const claimed = await env.PUSH_DB.prepare("INSERT OR IGNORE INTO relay_key (id, key_hash, made_ms) VALUES (1, ?, ?) RETURNING id").bind(keyHash, Date.now()).all();
  if (claimed.results.length) return { data: { ok: true }, status: 200 };
  // The same phone asking again (its first answer got lost) is fine; anyone else is not.
  return sameText(await claimedKeyHash(env), keyHash) ? { data: { ok: true }, status: 200 } : { data: { error: "ALREADY_LOCKED" }, status: 409 };
}

// What a phone may know before it has a key: this is a relay, and which part is still missing (names only, never values).
async function helloReply(env) {
  const missing = [!env.TOKENS && "TOKENS", !env.PLAID_CLIENT_ID && "PLAID_CLIENT_ID", !env.PLAID_SECRET && "PLAID_SECRET"].filter(Boolean);
  const hasNoKey = !env.APP_KEY && !(await claimedKeyHash(env));
  const hasLogins = hasNoKey && env.TOKENS && (await env.TOKENS.list({ prefix: "item:" })).keys.length > 0;
  if (hasNoKey && (!env.PUSH_DB || hasLogins)) missing.push("APP_KEY");
  return { finance_relay: true, missing, can_claim: Boolean(hasNoKey && env.TOKENS && env.PUSH_DB && !hasLogins) };
}

// A person who opens the address plus /hello in a browser gets a plain checklist instead of raw data. The app asks for the data form.
function helloPageHtml(env, hello) {
  const rows = [
    ["Plaid client_id", Boolean(env.PLAID_CLIENT_ID), "Add a Secret named PLAID_CLIENT_ID"],
    ["Plaid secret", Boolean(env.PLAID_SECRET), "Add a Secret named PLAID_SECRET"],
    ["Storage for your bank links", Boolean(env.TOKENS), "Redeploy; the storage is made by the Deploy button"],
    ["Lock and notifications database", Boolean(env.PUSH_DB), "Redeploy; the database is made by the Deploy button"],
  ];
  const lines = rows.map(([label, isThere, fix]) => `<p class="${isThere ? "ok" : "no"}">${isThere ? "&#10003;" : "&#10007;"} ${label}${isThere ? "" : `<br><small>${fix}</small>`}</p>`).join("");
  const isReady = rows.every(([, isThere]) => isThere);
  const verdict = isReady ? (hello.can_claim ? "Ready. Open this address in Safari on your iPhone and add it to your Home Screen." : "Ready, and already locked to a phone.") : "Almost. Fix what has a cross, then tap Deploy in Cloudflare and refresh this page.";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Finance OS: set-up check</title><style>body{font:17px -apple-system,system-ui,sans-serif;background:#0d0e11;color:#ececf0;max-width:440px;margin:0 auto;padding:28px 22px}h1{font-size:24px}p{background:#1a1c21;border-radius:14px;padding:14px 16px;margin:10px 0}.ok{border-left:4px solid #4ade80}.no{border-left:4px solid #f87171}small{color:#9a9eaa}.verdict{background:none;padding:6px 0;color:#9a9eaa}</style></head><body><h1>Set-up check</h1>${lines}<p class="verdict">${verdict}</p></body></html>`;
}

// Plaid's hosted page needs no address typed into Plaid's settings, and banks that sign in on their own site work there.
// The answer comes from /link/token/get, so the app only has to ask "is it done?" when the person is back.
async function startHostedLink(env, kind, relayAddress) {
  const { redirect_uri, ...request } = linkTokenRequest(kind, relayAddress);
  const { link_token, hosted_link_url } = await callPlaid(env, "/link/token/create", { ...request, hosted_link: { completion_redirect_uri: relayAddress + "/linked" } });
  return { link_token, hosted_link_url };
}

// Saves every bank linked with this link token. Safe to ask many times: each public token is exchanged once.
async function finishHostedLink(env, linkToken, relayAddress) {
  if (!/^link-[a-z]+-[A-Za-z0-9-]{10,80}$/.test(linkToken)) throw new Error("BAD_LINK_TOKEN");
  const { link_sessions = [] } = await callPlaid(env, "/link/token/get", { link_token: linkToken });
  const results = link_sessions.flatMap((session) => session.results?.item_add_results || []);
  const doneKey = "linkdone:" + linkToken;
  const done = JSON.parse((await env.TOKENS.get(doneKey)) || "{}");
  for (const result of results) {
    const tokenHash = await secretHash(result.public_token);
    if (done[tokenHash]) continue;
    const { access_token, item_id } = await callPlaid(env, "/item/public_token/exchange", { public_token: result.public_token });
    const label = String(result.institution?.name || "Bank").slice(0, 40);
    const accounts = (result.accounts || []).filter((account) => account.mask).map((account) => `${account.mask}:${account.subtype}`);
    const twin = await loginWithSameAccounts(env, result.institution?.institution_id, accounts);
    if (twin) await callPlaid(env, "/item/remove", { access_token }).catch(() => {}); // the same accounts twice would count every charge twice
    else await env.TOKENS.put("item:" + item_id, JSON.stringify({ access_token, label, webhook_url: relayAddress + "/plaid-webhook", ...(result.institution?.institution_id ? { institution_id: result.institution.institution_id } : {}), accounts }));
    done[tokenHash] = { label, already_linked: Boolean(twin) };
    await env.TOKENS.put(doneKey, JSON.stringify(done), { expirationTtl: 86400 });
  }
  if (results.length) await env.TOKENS.delete("cache:refresh");
  return { linked: Object.values(done), is_finished: link_sessions.some((session) => session.finished_at) };
}

async function loginWithSameAccounts(env, institutionId, accounts) {
  if (!institutionId || !accounts.length) return null;
  for (const entry of (await env.TOKENS.list({ prefix: "item:" })).keys) {
    const item = JSON.parse(await env.TOKENS.get(entry.name));
    if (item.institution_id === institutionId && accounts.every((account) => (item.accounts || []).includes(account))) return item; // a login that brings anything new is kept
  }
  return null;
}

const LINKED_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Back to Finance OS</title>
<style>body{background:#0d0f14;color:#e8eaf0;font-family:-apple-system,system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;text-align:center}p{color:#8b92a1}</style></head>
<body><main><h1>You can go back now</h1><p>Close this page (Done or the x at the top)<br>and open Finance OS again.</p></main></body></html>`;

// "bank" covers checking, savings and credit cards. "investments" covers retirement.
function linkTokenRequest(kind, relayAddress) {
  const base = { client_name: "Finance OS", language: "en", country_codes: ["US"], user: { client_user_id: "owner" }, redirect_uri: relayAddress + "/link", webhook: relayAddress + "/plaid-webhook" };
  if (kind === "investments") return { ...base, products: ["investments"] };
  // Ask the bank for as much history as Plaid allows (two years) when a login is first linked. It costs nothing extra.
  return { ...base, products: ["transactions"], required_if_supported_products: ["liabilities"], transactions: { days_requested: 730 } };
}

// Update mode: re-open Link for a login you already have, so the person can add or remove the accounts it shares.
// Same login, same fee, no duplicate. The access token stays here; it is only used to ask Plaid for the link token.
async function updateModeLinkRequest(env, itemId, relayAddress) {
  const storedText = await env.TOKENS.get("item:" + itemId);
  if (!storedText) throw new Error("LOGIN_NOT_FOUND");
  const { access_token } = JSON.parse(storedText);
  const { products, required_if_supported_products, ...base } = linkTokenRequest("bank", relayAddress);
  return { ...base, access_token, update: { account_selection_enabled: true } };
}

// Cached balances (/accounts/get) cost nothing extra; Plaid updates them along with transactions.
// A live balance (/accounts/balance/get) is billed per call in production, so the app asks for it at most once a day.
async function accountsWithBalances(env, accessToken, wantsLiveBalances) {
  if (!wantsLiveBalances) return (await callPlaid(env, "/accounts/get", { access_token: accessToken })).accounts;
  const oldestAcceptable = new Date(Date.now() - FRESH_ENOUGH_DAYS * 86400000).toISOString();
  try {
    const { accounts } = await callPlaid(env, "/accounts/balance/get", { access_token: accessToken, options: { min_last_updated_datetime: oldestAcceptable } });
    return accounts.map((account) => ({ ...account, balance_is_live: true }));
  } catch (error) {
    return (await callPlaid(env, "/accounts/get", { access_token: accessToken })).accounts; // cached balances
  }
}

// Lists linked logins by name only, never their access tokens.
async function linkedLogins(env) {
  const stored = await env.TOKENS.list({ prefix: "item:" });
  const logins = [];
  for (const entry of stored.keys) {
    const item = JSON.parse(await env.TOKENS.get(entry.name));
    logins.push({ item_id: entry.name.slice("item:".length), label: item.label });
  }
  return { logins };
}

// Removing a login at Plaid is the only thing that stops its monthly fee. Then the stored link is deleted here too.
async function removeLogin(env, itemId) {
  const storedText = await env.TOKENS.get("item:" + itemId);
  if (!storedText) return { removed: false, error: "LOGIN_NOT_FOUND" };
  const item = JSON.parse(storedText);
  try {
    await callPlaid(env, "/item/remove", { access_token: item.access_token });
  } catch (error) {
    if (error.message !== "ITEM_NOT_FOUND") throw error; // already gone at Plaid: still clean up here
  }
  await env.TOKENS.delete("item:" + itemId);
  if (env.PUSH_DB) await env.PUSH_DB.prepare("DELETE FROM push_logins WHERE item_id = ?").bind(itemId).run().catch(() => {}); // no table yet: nothing to forget
  return { removed: true, label: item.label };
}

async function cardDetailsByAccount(env, accessToken) {
  try {
    const { credit = [], mortgage = [], student = [] } = (await callPlaid(env, "/liabilities/get", { access_token: accessToken })).liabilities || {};
    const loans = [...(mortgage || []).map((loan) => [loan, loan.interest_rate?.percentage, loan.next_monthly_payment]), ...(student || []).map((loan) => [loan, loan.interest_rate_percentage, loan.minimum_payment_amount])];
    const loanDetails = loans.map(([loan, rate, payment]) => [loan.account_id, { loan_rate_percent: rate ?? null, loan_payment: payment || loan.last_payment_amount || null, next_due_date: loan.next_payment_due_date || null }]);
    const cardDetails = (credit || []).map((card) => [card.account_id, {
      statement_balance: card.last_statement_balance,
      statement_issue_date: card.last_statement_issue_date,
      next_due_date: card.next_payment_due_date,
      minimum_payment: card.minimum_payment_amount,
      is_overdue: card.is_overdue,
      last_payment_date: card.last_payment_date,
      last_payment_amount: card.last_payment_amount,
    }]);
    return Object.fromEntries([...cardDetails, ...loanDetails]);
  } catch (error) {
    return {}; // this login has no cards, or the bank doesn't share card details
  }
}

// What each investment account holds. Only asked for logins that already have investment accounts, so a bank login
// is never signed up for Plaid's Investments product (that would add a monthly fee). Any error just means "no holdings".
async function holdingsFor(env, accessToken, itemAccounts, login, holdingsProblems) {
  if (!itemAccounts.some((account) => account.type === "investment")) return [];
  try {
    const reply = await callPlaid(env, "/investments/holdings/get", { access_token: accessToken });
    const securities = Object.fromEntries((reply.securities || []).map((security) => [security.security_id, security]));
    const accountNames = Object.fromEntries((reply.accounts || []).map((account) => [account.account_id, account.name]));
    return (reply.holdings || []).map((holding) => {
      const security = securities[holding.security_id] || {};
      return {
        login,
        account_id: holding.account_id,
        account: accountNames[holding.account_id] || login,
        name: security.name || security.ticker_symbol || "Holding",
        ticker: security.ticker_symbol || "",
        type: security.is_cash_equivalent ? "cash" : (security.type || ""),
        quantity: holding.quantity,
        price: holding.institution_price,
        value: holding.institution_value,
        cost_basis: holding.cost_basis,
      };
    });
  } catch (error) {
    holdingsProblems.push({ login, error: error.message }); // shown quietly on the Retirement tab, never as a refresh problem
    return [];
  }
}

// The bank's own logo for a login, from Plaid's free institution lookup. Saved in KV for 30 days so most refreshes make no extra call.
// Never fails a refresh: no logo simply means the app shows a letter instead.
const BANK_LOGO_DAYS = 30;
async function bankFor(env, storedKey, item) {
  try {
    let institutionId = item.institution_id;
    if (!institutionId) {
      institutionId = (await callPlaid(env, "/item/get", { access_token: item.access_token })).item?.institution_id;
      if (!institutionId) return null;
      item.institution_id = institutionId;
      await env.TOKENS.put(storedKey, JSON.stringify(item)); // keeps the token and label as they were
    }
    const cachedText = await env.TOKENS.get("bank:" + institutionId);
    const cached = cachedText ? JSON.parse(cachedText) : null;
    if (cached && Date.now() - cached.saved_ms < BANK_LOGO_DAYS * 86400000) return { login: item.label, name: cached.name, logo: cached.logo };
    const { institution } = await callPlaid(env, "/institutions/get_by_id", { institution_id: institutionId, country_codes: ["US"], options: { include_optional_metadata: true } });
    const bank = { name: institution.name, logo: institution.logo ? "data:image/png;base64," + institution.logo : null, saved_ms: Date.now() };
    await env.TOKENS.put("bank:" + institutionId, JSON.stringify(bank));
    return { login: item.label, name: bank.name, logo: bank.logo };
  } catch (error) {
    return null;
  }
}

async function refreshEverything(env, wantsLiveBalances, relayAddress) {
  const stored = await env.TOKENS.list({ prefix: "item:" });
  const accounts = [];
  const holdings = [];
  const holdingsProblems = [];
  const problems = [];
  const banks = [];
  await Promise.all(stored.keys.map(async (entry) => {
    const item = JSON.parse(await env.TOKENS.get(entry.name));
    const bank = await bankFor(env, entry.name, item);
    if (bank) banks.push(bank);
    await makeSureWebhookIsSet(env, entry.name, item, relayAddress);
    try {
      const [itemAccounts, cardDetails] = await Promise.all([accountsWithBalances(env, item.access_token, wantsLiveBalances), cardDetailsByAccount(env, item.access_token)]);
      holdings.push(...(await holdingsFor(env, item.access_token, itemAccounts, item.label, holdingsProblems)));
      for (const account of itemAccounts) {
        accounts.push({
          login: item.label,
          account_id: account.account_id,
          name: account.name,
          official_name: account.official_name,
          mask: account.mask,
          type: account.type,
          subtype: account.subtype,
          current: account.balances.current,
          available: account.balances.available,
          limit: account.balances.limit,
          // How fresh this balance is, so the app can say so: asked from the bank just now, or Plaid's saved copy.
          balance_is_live: Boolean(account.balance_is_live),
          balance_updated_at: account.balances.last_updated_datetime || null,
          ...(cardDetails[account.account_id] || {}),
        });
      }
    } catch (error) {
      problems.push({ login: item.label, error: error.message });
    }
  }));
  return { as_of: new Date().toISOString(), accounts, holdings, holdings_problems: holdingsProblems, banks, problems };
}

// Plaid errors that only mean "this login has no transactions" (for example a retirement login).
const LOGINS_WITHOUT_TRANSACTIONS = ["INVALID_PRODUCT", "PRODUCTS_NOT_SUPPORTED", "ADDITIONAL_CONSENT_REQUIRED"]; // logins that never shared transactions (for example a retirement account): not a problem

function slimTransaction(transaction) {
  return {
    transaction_id: transaction.transaction_id,
    account_id: transaction.account_id,
    date: transaction.date,
    authorized_date: transaction.authorized_date,
    name: transaction.name,
    merchant_name: transaction.merchant_name,
    amount: transaction.amount, // Plaid: positive = money out, negative = money in
    pending: transaction.pending,
    pending_transaction_id: transaction.pending_transaction_id,
    category: transaction.personal_finance_category?.primary || null,
    category_detail: transaction.personal_finance_category?.detailed || null,
    logo_url: transaction.logo_url || (transaction.counterparties || []).find((counterparty) => counterparty.logo_url)?.logo_url || null, // Plaid's merchant logo, shown as is
  };
}

// Pulls everything new since the cursor the phone sends. Nothing is stored here: the phone keeps the history.
async function transactionChanges(env, accessToken, startingCursor, withBalances = false) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const changes = { added: [], modified: [], removed: [], accounts: [], next_cursor: startingCursor || null };
    try {
      for (let page = 0; page < 20; page++) {
        const reply = await callPlaid(env, "/transactions/sync", { access_token: accessToken, cursor: changes.next_cursor || undefined, count: 500 });
        changes.added.push(...reply.added.map(slimTransaction));
        changes.modified.push(...reply.modified.map(slimTransaction));
        changes.removed.push(...reply.removed.map((entry) => entry.transaction_id));
        changes.accounts = reply.accounts.map((account) => ({ account_id: account.account_id, mask: account.mask, name: account.name, type: account.type, subtype: account.subtype }));
        if (withBalances) changes.balances = Object.fromEntries(reply.accounts.map((account) => [account.account_id, account.balances?.available ?? account.balances?.current]).filter(([, balance]) => typeof balance === "number"));
        changes.next_cursor = reply.next_cursor;
        changes.history_status = reply.transactions_update_status || null; // a new login's older charges arrive a few minutes later
        if (!reply.has_more) return changes;
      }
      return changes; // very large backlog: the next refresh continues from this cursor
    } catch (error) {
      if (error.message !== "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" || attempt === 1) throw error;
    }
  }
}

// A login is skipped (listed in "unchanged") only when webhooks are known to work for it, Plaid has said nothing new since
// this phone's last pull, and that pull was less than a day ago. Every login is pulled at least once a day regardless.
async function allTransactionChanges(env, cursorsByItem, pulledMsByItem = {}) {
  const stored = await env.TOKENS.list({ prefix: "item:" });
  const items = [];
  const problems = [];
  const unchanged = [];
  await Promise.all(stored.keys.map(async (entry) => {
    const itemId = entry.name.slice("item:".length);
    const item = JSON.parse(await env.TOKENS.get(entry.name));
    const newsText = await env.TOKENS.get("news:" + itemId);
    const news = newsText ? JSON.parse(newsText) : null;
    const pulledMs = Number(pulledMsByItem[itemId]) || 0;
    if (news && cursorsByItem[itemId] && pulledMs > (news.transactions_ms || 0) && Date.now() - pulledMs < DAY_MS) { unchanged.push(itemId); return; }
    try {
      items.push({ item_id: itemId, login: item.label, ...(await transactionChanges(env, item.access_token, cursorsByItem[itemId])) });
    } catch (error) {
      if (!LOGINS_WITHOUT_TRANSACTIONS.includes(error.message)) problems.push({ login: item.label, error: error.message });
    }
  }));
  return { items, problems, unchanged };
}

// Wrong app keys are counted per address; after WRONG_KEY_LIMIT the address waits LOCKOUT_SECONDS, right key or not.
async function isLockedOut(env, address) {
  return Number((await env.TOKENS.get("lock:" + address)) || 0) >= WRONG_KEY_LIMIT;
}
async function countWrongKey(env, address) {
  const wrongSoFar = Number((await env.TOKENS.get("lock:" + address)) || 0);
  await env.TOKENS.put("lock:" + address, String(wrongSoFar + 1), { expirationTtl: LOCKOUT_SECONDS });
}

// The newest backup stays at backup:PHONE (what restore reads); a copy per day is kept for BACKUP_DAYS_KEPT days.
async function saveDailyBackupCopy(env, phoneId, backupText, metadata) {
  const day = new Date().toISOString().slice(0, 10);
  await env.TOKENS.put("backupday:" + phoneId + ":" + day, backupText, { metadata });
  const days = (await env.TOKENS.list({ prefix: "backupday:" + phoneId + ":" })).keys.map((entry) => entry.name).sort();
  for (const oldName of days.slice(0, Math.max(0, days.length - BACKUP_DAYS_KEPT))) await env.TOKENS.delete(oldName);
}

// ---- Phone notifications (Web Push) ----
// Optional: everything here waits for the PUSH_DB binding (a free D1 database) and does nothing without it.
// Each phone registers itself with a random id and secret and keeps its own choices, so one phone never touches another's.
// New charges are found by asking Plaid's /transactions/sync with a cursor of the relay's own (each phone's refresh keeps
// its own cursors), when Plaid's webhook says so and every few minutes from the cron trigger. No billed Plaid call is made.
const PUSH_TABLES = [
  "CREATE TABLE IF NOT EXISTS push_config (name TEXT PRIMARY KEY, value TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS push_devices (device_id TEXT PRIMARY KEY, secret_hash TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, time_zone TEXT NOT NULL, preferences TEXT NOT NULL, schedule TEXT NOT NULL, updated_ms INTEGER NOT NULL, last_test_ms INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS push_logins (item_id TEXT PRIMARY KEY, cursor TEXT NOT NULL, watching_since TEXT NOT NULL, balances TEXT NOT NULL, checked_ms INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS push_seen (transaction_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, amount REAL NOT NULL, date TEXT NOT NULL, first_seen_ms INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS push_waiting (device_id TEXT NOT NULL, transaction_id TEXT NOT NULL, details TEXT NOT NULL, created_ms INTEGER NOT NULL, claimed_ms INTEGER, sent_ms INTEGER, PRIMARY KEY (device_id, transaction_id))",
  "CREATE TABLE IF NOT EXISTS push_sent (device_id TEXT NOT NULL, sent_key TEXT NOT NULL, sent_ms INTEGER NOT NULL, PRIMARY KEY (device_id, sent_key))",
];
const PUSH_DEVICES_ALLOWED = 20;
const PUSH_REMINDERS_PER_RUN = 15; // the rest go out on the next run, a few minutes later (free Workers allow 50 database calls a run)
const PUSH_CLAIM_EXPIRES_MS = 600000; // a send that was cut off is tried again after this long
const PUSH_WAITING_EXPIRES_MS = 2 * DAY_MS;
const PUSH_TEST_EVERY_MS = 10000;
const SCHEDULE_GOOD_FOR_MS = 14 * DAY_MS;
const FLOOR_LOOKS_AHEAD_DAYS = 7;
const OLDEST_NEW_CHARGE_DAYS = 14; // anything older that turns up is history loading, not news
// Only the browser makers' own push services, so the relay can never be pointed at another address.
const PUSH_SERVICE_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

const shiftDateText = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * DAY_MS).toISOString().slice(0, 10);
const isDateText = (text) => /^\d{4}-\d{2}-\d{2}$/.test(String(text)) && !Number.isNaN(Date.parse(text));
const pushMoney = (amount) => "$" + Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = (dateText) => new Date(dateText + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function base64UrlText(bytes) {
  let plain = "";
  for (const byte of new Uint8Array(bytes)) plain += String.fromCharCode(byte);
  return btoa(plain).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function joinBytes(...parts) {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let position = 0;
  for (const part of parts) { joined.set(part, position); position += part.length; }
  return joined;
}
const textBytes = (text) => new TextEncoder().encode(text);

// The phone's own calendar day and minutes since its midnight, never the server's.
function localClock(timeZone, nowMs) {
  const parts = {};
  const format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  for (const part of format.formatToParts(new Date(nowMs))) parts[part.type] = part.value;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

// ---- What a phone may store ----
function cleanPushPreferences(given) {
  const wanted = given && typeof given === "object" ? given : {};
  const minuteOf = (value, fallback) => (Number.isInteger(value) && value >= 0 && value < 1440 ? value : fallback);
  return {
    transactions: wanted.transactions !== false, lowchecking: wanted.lowchecking !== false, carddue: wanted.carddue !== false, billdue: wanted.billdue !== false,
    include_transfers: wanted.include_transfers === true, hide_amounts: wanted.hide_amounts === true, reminder_minute: minuteOf(wanted.reminder_minute, 540),
    quiet_on: wanted.quiet_on === true, quiet_from: minuteOf(wanted.quiet_from, 1320), quiet_to: minuteOf(wanted.quiet_to, 420),
  };
}
function cleanPushSchedule(given, nowMs) {
  const sent = given && typeof given === "object" ? given : {};
  const listOf = (value) => (Array.isArray(value) ? value.slice(0, 200) : []);
  const numberOrNull = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    uploaded_ms: nowMs,
    due: listOf(sent.due).filter((entry) => entry && isDateText(entry.date) && ["card_due", "bill_due"].includes(entry.kind) && numberOrNull(entry.amount) !== null)
      .map((entry) => ({ date: entry.date, kind: entry.kind, label: String(entry.label || "Payment").slice(0, 60), amount: entry.amount })),
    checking_events: listOf(sent.checking_events).filter((entry) => entry && isDateText(entry.date) && numberOrNull(entry.amount) !== null).map((entry) => ({ date: entry.date, amount: entry.amount })),
    floor: numberOrNull(sent.floor),
    checking_balance: numberOrNull(sent.checking_balance),
    balance_date: isDateText(sent.balance_date) ? sent.balance_date : null,
    balance_read_ms: Math.min(nowMs, numberOrNull(sent.balance_read_ms) || 0),
    checking_account_id: String(sent.checking_account_id || "").slice(0, 100),
    savings_words: listOf(sent.savings_words).map((word) => String(word).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().slice(0, 60)).filter(Boolean).slice(0, 20),
  };
}
function cleanTimeZone(timeZone) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: String(timeZone) }); return String(timeZone); } catch (error) { return "UTC"; }
}
function cleanSubscription(subscription) {
  const { endpoint, keys } = subscription || {};
  let address;
  try { address = new URL(endpoint); } catch (error) { throw new Error("BAD_SUBSCRIPTION"); }
  const isKeyOf = (text, length) => /^[A-Za-z0-9_-]{16,120}$/.test(String(text)) && base64UrlBytes(text).length === length;
  if (address.protocol !== "https:" || address.port || address.username || !PUSH_SERVICE_HOSTS.test(address.hostname) || endpoint.length > 1000
    || !isKeyOf(keys?.p256dh, 65) || !isKeyOf(keys?.auth, 16)) throw new Error("BAD_SUBSCRIPTION");
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

// ---- Deciding what is worth a notification (plain logic, no storage) ----
function isQuietNow(preferences, minutes) {
  const { quiet_on, quiet_from, quiet_to } = preferences;
  if (!quiet_on || quiet_from === quiet_to) return false;
  return quiet_from < quiet_to ? minutes >= quiet_from && minutes < quiet_to : minutes >= quiet_from || minutes < quiet_to;
}

// Card payments and moves between your own accounts. Money sent to a person (Zelle, Venmo) is real money out, so it is not one.
// The same idea as isCardPayment and isSavingsMove in the app (src/spending.js).
const CARD_PAYMENT_WORDS = /credit crd|credit card|crd pmt|card pmt|card payment|payment thank you|(capital one|citi|chase|discover|amex|american express|barclays|synchrony|bank of america|wells fargo)\b.*\b(pmt|payment|autopay|epay)\b/;
const PERSON_PAYMENT_WORDS = /\bzelle\b|\bvenmo\b|cash ?app|\bpaypal\b|apple cash|google pay/;
function isMoneyMovedBetweenOwnAccounts(transaction, savingsWords) {
  const text = `${transaction.merchant_name || ""} ${transaction.name || ""}`.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ");
  const detail = String(transaction.category_detail || "");
  if (detail.includes("CREDIT_CARD_PAYMENT") || CARD_PAYMENT_WORDS.test(text)) return true;
  if (savingsWords.some((word) => text.includes(word))) return true;
  return /^TRANSFER_(IN|OUT)_(SAVINGS|ACCOUNT_TRANSFER|INVESTMENT_AND_RETIREMENT_FUNDS)/.test(detail) && !PERSON_PAYMENT_WORDS.test(text);
}

// The charges nobody was told about yet. A posted charge whose pending version was already seen is the same charge, not news;
// so is one that was already pending before the relay started watching.
function pickNewTransactions(added, seenIds, watchingSince, todayUtc) {
  const known = new Set(seenIds);
  return added.filter((transaction) => {
    const isKnown = known.has(transaction.transaction_id) || (transaction.pending_transaction_id && known.has(transaction.pending_transaction_id));
    known.add(transaction.transaction_id);
    const happenedOn = transaction.pending_transaction_id ? transaction.authorized_date || transaction.date : transaction.date;
    return !isKnown && happenedOn >= watchingSince && transaction.date >= shiftDateText(todayUtc, -OLDEST_NEW_CHARGE_DAYS);
  });
}

function transactionLine(details, hidesAmounts) {
  return details.name + (hidesAmounts ? "" : ` ${details.amount < 0 ? "+" : ""}${pushMoney(details.amount)}`);
}
// One new charge gets its own notification; several at once become one with a short list.
function transactionsMessage(list, preferences) {
  const hidesAmounts = preferences.hide_amounts;
  if (list.length > 1) {
    const shown = list.slice(0, 4).map((details) => transactionLine(details, hidesAmounts));
    if (list.length > 4) shown.push(`and ${list.length - 4} more`);
    return { title: `${list.length} new transactions`, body: shown.join("\n"), tag: "charges-" + list[0].id, url: "./?open=spending" };
  }
  const [details] = list;
  const start = details.amount >= 0 ? "New charge at" : details.is_card ? "Money back from" : "Money in from";
  return {
    title: `${start} ${details.name}${hidesAmounts ? "" : " " + pushMoney(details.amount)}`,
    body: details.account_name + (details.pending ? " · pending" : ""),
    tag: "charge-" + details.id, url: "./?open=charge&id=" + encodeURIComponent(details.id),
  };
}

// Checking, day by day for the next week: the newest balance known, then the amounts the app expected. An expected amount the
// bank has shown since the phone's upload is already in the balance, so it is not taken off twice.
// newerBalance: {available, read_ms, date} from the relay's own watch, or null. seenSince: [{amount, date}], positive = money out.
function floorDip(schedule, newerBalance, seenSince, today, nowMs) {
  if (schedule.floor === null || schedule.checking_balance === null || !schedule.balance_date || nowMs - schedule.uploaded_ms > SCHEDULE_GOOD_FOR_MS) return null;
  const isNewer = newerBalance && newerBalance.read_ms > schedule.balance_read_ms;
  let balance = isNewer ? newerBalance.available : schedule.checking_balance;
  const balanceDate = isNewer ? newerBalance.date : schedule.balance_date;
  const unmatched = [...seenSince];
  const stillExpected = schedule.checking_events.filter((expected) => {
    const position = unmatched.findIndex((seen) => Math.abs(seen.amount + expected.amount) <= Math.max(1, Math.abs(expected.amount) * 0.05)
      && Math.abs(Date.parse(seen.date) - Date.parse(expected.date)) <= 5 * DAY_MS);
    if (position === -1) return expected.date >= balanceDate;
    unmatched.splice(position, 1);
    return false;
  });
  for (let date = today, lastDate = shiftDateText(today, FLOOR_LOOKS_AHEAD_DAYS); date <= lastDate; date = shiftDateText(date, 1)) {
    for (const expected of stillExpected) if (expected.date === date || (date === today && expected.date < today)) balance += expected.amount;
    if (Math.round(balance * 100) < Math.round(schedule.floor * 100)) return { date, balance };
  }
  return null;
}

// Everything due on this phone right now, each with the key that makes sure it goes out once.
function remindersFor(device, clock, dip) {
  const { preferences, schedule } = device;
  if (isQuietNow(preferences, clock.minutes) || clock.minutes < preferences.reminder_minute) return [];
  const tomorrow = shiftDateText(clock.date, 1);
  const hidesAmounts = preferences.hide_amounts;
  const reminders = [];
  for (const entry of schedule.due || []) {
    if (entry.date !== tomorrow) continue;
    const isCard = entry.kind === "card_due";
    if (!(isCard ? preferences.carddue : preferences.billdue)) continue;
    const key = `${entry.kind}:${entry.label}:${entry.date}`;
    reminders.push({ key, message: {
      title: isCard ? `${entry.label} payment due tomorrow` : `${entry.label} comes out tomorrow`,
      body: hidesAmounts ? (isCard ? "Card statement" : "From checking") : `${pushMoney(entry.amount)}${isCard ? "" : " from checking"}`,
      tag: key, url: isCard ? "./?open=cards" : "./?open=bills",
    } });
  }
  if (preferences.lowchecking && dip) {
    reminders.push({ key: `floor:${dip.date}:${clock.date}`, message: {
      title: "Checking may dip below your floor",
      body: `${hidesAmounts ? "Around" : `About ${dip.balance < 0 ? "-" : ""}${pushMoney(dip.balance)} on`} ${shortDate(dip.date)}. Based on the last time you opened the app.`,
      tag: "floor", url: "./?open=home",
    } });
  }
  return reminders;
}

// ---- Sending: Web Push encryption (RFC 8291, aes128gcm) and the relay's signature (RFC 8292, VAPID) ----
async function hkdfBytes(salt, inputKey, info, length) {
  const key = await crypto.subtle.importKey("raw", inputKey, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}
async function encryptForPhone(plainText, device, senderKeys = null, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const sender = senderKeys || await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const phonePublic = base64UrlBytes(device.p256dh);
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey));
  const phoneKey = await crypto.subtle.importKey("raw", phonePublic, curve, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: phoneKey }, sender.privateKey, 256));
  const inputKey = await hkdfBytes(base64UrlBytes(device.auth), sharedSecret, joinBytes(textBytes("WebPush: info\0"), phonePublic, senderPublic), 32);
  const contentKey = await hkdfBytes(salt, inputKey, textBytes("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfBytes(salt, inputKey, textBytes("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, joinBytes(textBytes(plainText), new Uint8Array([2]))));
  return joinBytes(salt, new Uint8Array([0, 0, 16, 0, senderPublic.length]), senderPublic, sealed); // record size 4096
}

// The relay makes its own signing keys the first time and keeps the private one in its own database; it never leaves the relay.
async function pushSigningKeys(env) {
  const read = () => env.PUSH_DB.prepare("SELECT value FROM push_config WHERE name = 'signing_keys'").first();
  let stored = await read();
  if (!stored) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const made = JSON.stringify({ public_key: base64UrlText(await crypto.subtle.exportKey("raw", pair.publicKey)), private_jwk: await crypto.subtle.exportKey("jwk", pair.privateKey) });
    await env.PUSH_DB.prepare("INSERT OR IGNORE INTO push_config (name, value) VALUES ('signing_keys', ?)").bind(made).run();
    stored = await read();
  }
  return JSON.parse(stored.value);
}
async function pushAuthorization(env, signingKeys, endpoint, nowMs) {
  const contact = env.PUSH_CONTACT || env.ALLOWED_ORIGIN || ALLOWED_ORIGIN_FALLBACK; // push services want a mailto: or https: contact
  const encodePart = (part) => base64UrlText(textBytes(JSON.stringify(part)));
  const unsigned = encodePart({ typ: "JWT", alg: "ES256" }) + "." + encodePart({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: contact });
  const { kty, crv, x, y, d } = signingKeys.private_jwk;
  const privateKey = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, textBytes(unsigned));
  return `vapid t=${unsigned}.${base64UrlText(signature)}, k=${signingKeys.public_key}`;
}

// Returns {ok, status, reason}. A phone whose subscription is gone (404 or 410) is forgotten with everything kept for it.
async function sendPush(env, signingKeys, device, message, nowMs) {
  try {
    const response = await fetch(device.endpoint, {
      method: "POST",
      headers: { "Authorization": await pushAuthorization(env, signingKeys, device.endpoint, nowMs), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": "43200", "Urgency": "high" },
      body: await encryptForPhone(JSON.stringify(message), device),
      signal: AbortSignal.timeout(10000),
    });
    const answer = await response.text().catch(() => "");
    if (response.status === 404 || response.status === 410) await forgetDevice(env, device.device_id);
    const reason = (answer.match(/"reason"\s*:\s*"([A-Za-z]{1,60})"/) || [])[1] || "";
    if (!response.ok) console.log(JSON.stringify({ push_failed: response.status, reason }));
    return { ok: response.ok, status: response.status, reason };
  } catch (error) {
    return { ok: false, status: 0, reason: "PushServiceUnreachable" };
  }
}

// ---- Phones ----
async function secretHash(secret) {
  return base64UrlText(await crypto.subtle.digest("SHA-256", textBytes(secret)));
}
async function makePushTables(env) {
  await env.PUSH_DB.batch(PUSH_TABLES.map((statement) => env.PUSH_DB.prepare(statement)));
}
async function allPushDevices(env) {
  try {
    const { results } = await env.PUSH_DB.prepare("SELECT device_id, endpoint, p256dh, auth, time_zone, preferences, schedule FROM push_devices").all();
    return results.map((row) => ({ ...row, preferences: JSON.parse(row.preferences), schedule: JSON.parse(row.schedule) }));
  } catch (error) {
    if (/no such table/i.test(String(error && error.message))) return []; // no phone has turned notifications on yet
    throw error;
  }
}
async function forgetDevice(env, deviceId) {
  await env.PUSH_DB.batch(["push_devices", "push_waiting", "push_sent"].map((table) => env.PUSH_DB.prepare(`DELETE FROM ${table} WHERE device_id = ?`).bind(deviceId)));
}

// The app's /push/ routes. The app key was already checked; a phone also proves itself with its own secret.
async function answerPushRoute(env, path, request, ctx) {
  const nowMs = Date.now();
  if (path === "/push/key" && request.method === "GET") {
    await makePushTables(env);
    return { data: { public_key: (await pushSigningKeys(env)).public_key } };
  }
  if (request.method !== "POST" || !["/push/save", "/push/remove", "/push/test"].includes(path)) return { data: { error: "NOT_FOUND" }, status: 404 };
  const bodyText = await request.text();
  if (bodyText.length > 100000) return { data: { error: "TOO_BIG" }, status: 413 };
  const { device_id, device_secret, subscription, time_zone, preferences, schedule } = JSON.parse(bodyText);
  if (!/^[a-z0-9-]{16,64}$/.test(String(device_id)) || !/^[a-z0-9]{32,128}$/.test(String(device_secret))) return { data: { error: "BAD_REQUEST" }, status: 400 };
  const hash = await secretHash(device_secret);
  await makePushTables(env);

  if (path === "/push/save") {
    const { endpoint, p256dh, auth } = cleanSubscription(subscription);
    const cleanPreferences = cleanPushPreferences(preferences);
    const known = await env.PUSH_DB.prepare("SELECT COUNT(*) AS total, SUM(device_id = ?) AS mine FROM push_devices").bind(device_id).first();
    if (!known.mine && known.total >= PUSH_DEVICES_ALLOWED) return { data: { error: "TOO_MANY_DEVICES" }, status: 409 };
    // One step: a phone's row only ever changes when the secret matches.
    const saved = await env.PUSH_DB.prepare(`INSERT INTO push_devices (device_id, secret_hash, endpoint, p256dh, auth, time_zone, preferences, schedule, updated_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (device_id) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, time_zone = excluded.time_zone, preferences = excluded.preferences, schedule = excluded.schedule, updated_ms = excluded.updated_ms
      WHERE push_devices.secret_hash = excluded.secret_hash RETURNING device_id`)
      .bind(device_id, hash, endpoint, p256dh, auth, cleanTimeZone(time_zone), JSON.stringify(cleanPreferences), JSON.stringify(cleanPushSchedule(schedule, nowMs)), nowMs).all();
    if (!saved.results.length) return { data: { error: "NOT_YOUR_DEVICE" }, status: 403 };
    // The same subscription under an older id is this same phone after its storage was cleared: keep one, so nothing arrives twice.
    const cleanUp = [env.PUSH_DB.prepare("DELETE FROM push_devices WHERE endpoint = ? AND device_id <> ?").bind(endpoint, device_id)];
    if (!cleanPreferences.transactions) cleanUp.push(env.PUSH_DB.prepare("DELETE FROM push_waiting WHERE device_id = ? AND sent_ms IS NULL").bind(device_id));
    await env.PUSH_DB.batch(cleanUp);
    if (!known.mine) ctx.waitUntil(runPushWatch(env, nowMs).catch(logPushProblem)); // start watching right away
    const lastRun = await env.PUSH_DB.prepare("SELECT value FROM push_config WHERE name = 'last_timer_run'").first();
    return { data: { ok: true, public_key: (await pushSigningKeys(env)).public_key, timer_last_ran_ms: lastRun ? Number(lastRun.value) : null } };
  }
  if (path === "/push/remove") {
    const owned = await env.PUSH_DB.prepare("DELETE FROM push_devices WHERE device_id = ? AND secret_hash = ? RETURNING device_id").bind(device_id, hash).all();
    if (owned.results.length) await forgetDevice(env, device_id);
    return { data: { ok: true } };
  }
  const device = await env.PUSH_DB.prepare("SELECT device_id, endpoint, p256dh, auth, last_test_ms FROM push_devices WHERE device_id = ? AND secret_hash = ?").bind(device_id, hash).first();
  if (!device) return { data: { error: "PHONE_NOT_REGISTERED" }, status: 409 };
  if (nowMs - device.last_test_ms < PUSH_TEST_EVERY_MS) return { data: { error: "TOO_MANY_REQUESTS" }, status: 429 };
  await env.PUSH_DB.prepare("UPDATE push_devices SET last_test_ms = ? WHERE device_id = ?").bind(nowMs, device_id).run();
  const result = await sendPush(env, await pushSigningKeys(env), device, { title: "Test notification", body: "If you can read this, notifications work.", tag: "test", url: "./?open=home" }, nowMs);
  return { data: { sent: result.ok, status: result.status, reason: result.reason } };
}

// ---- Watching the bank logins ----
async function watchOneLogin(env, itemId, savedLogin, devices, nowMs, cameFromWebhook) {
  const storedText = await env.TOKENS.get("item:" + itemId);
  if (!storedText) return;
  const { access_token } = JSON.parse(storedText);
  const saveLogin = (cursor, watchingSince, balances) => env.PUSH_DB.prepare("INSERT INTO push_logins (item_id, cursor, watching_since, balances, checked_ms) VALUES (?, ?, ?, ?, ?) ON CONFLICT (item_id) DO UPDATE SET cursor = excluded.cursor, balances = excluded.balances, checked_ms = excluded.checked_ms")
    .bind(itemId, cursor, watchingSince, JSON.stringify(balances), nowMs);
  if (!savedLogin || !savedLogin.cursor) {
    if (savedLogin && nowMs - savedLogin.checked_ms < DAY_MS) return; // shares no transactions (a retirement login): look again tomorrow
    const watchingSince = new Date(nowMs - DAY_MS / 2).toISOString().slice(0, 10); // half a day back, so it is never past the phone's own date
    try {
      const { next_cursor } = await transactionChanges(env, access_token, "now"); // from here on only: the history is not news
      if (next_cursor && next_cursor !== "now") await saveLogin(next_cursor, watchingSince, {}).run();
    } catch (error) {
      if (LOGINS_WITHOUT_TRANSACTIONS.includes(error.message)) await saveLogin("", watchingSince, {}).run();
      else throw error;
    }
    return;
  }
  const changes = await transactionChanges(env, access_token, savedLogin.cursor, true);
  if (changes.next_cursor === savedLogin.cursor) return;
  const { added, removed, balances } = changes;
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const idsToLookUp = added.flatMap((transaction) => [transaction.transaction_id, transaction.pending_transaction_id]).filter(Boolean);
  const { results: seenRows } = idsToLookUp.length
    ? await env.PUSH_DB.prepare("SELECT transaction_id, first_seen_ms FROM push_seen WHERE transaction_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(idsToLookUp)).all() : { results: [] };
  const firstSeenMs = Object.fromEntries(seenRows.map((row) => [row.transaction_id, row.first_seen_ms]));
  const accounts = Object.fromEntries(changes.accounts.map((account) => [account.account_id, account]));
  const isWatchedAccount = (account) => account && (account.type === "credit" || (account.type === "depository" && account.subtype === "checking"));
  const news = pickNewTransactions(added, Object.keys(firstSeenMs), savedLogin.watching_since, todayUtc).filter((transaction) => isWatchedAccount(accounts[transaction.account_id]));

  const seenToSave = added.filter((transaction) => transaction.date >= shiftDateText(todayUtc, -OLDEST_NEW_CHARGE_DAYS))
    .map((transaction) => ({ id: transaction.transaction_id, account: transaction.account_id, amount: transaction.amount, date: transaction.date, ms: firstSeenMs[transaction.pending_transaction_id] || nowMs }));
  const waitingToSave = devices.filter((device) => device.preferences.transactions).flatMap((device) => news
    .filter((transaction) => device.preferences.include_transfers || !isMoneyMovedBetweenOwnAccounts(transaction, device.schedule.savings_words || []))
    .map((transaction) => ({ device: device.device_id, id: transaction.transaction_id, details: JSON.stringify({
      id: transaction.transaction_id, name: String(transaction.merchant_name || transaction.name || "Unknown").slice(0, 60), amount: transaction.amount, pending: Boolean(transaction.pending),
      account_name: String(accounts[transaction.account_id].name || "").slice(0, 60), is_card: accounts[transaction.account_id].type === "credit" }) })));
  const newBalances = JSON.parse(savedLogin.balances);
  if (added.length || changes.modified.length || removed.length) for (const [accountId, available] of Object.entries(balances || {})) newBalances[accountId] = { available, read_ms: nowMs };
  // All or nothing: the cursor only moves together with what it brought, so a cut-off run repeats and nothing is lost or sent twice.
  const statements = [saveLogin(changes.next_cursor, savedLogin.watching_since, newBalances)];
  if (seenToSave.length) statements.push(env.PUSH_DB.prepare("INSERT OR IGNORE INTO push_seen (transaction_id, account_id, amount, date, first_seen_ms) SELECT value ->> 'id', value ->> 'account', value ->> 'amount', value ->> 'date', value ->> 'ms' FROM json_each(?)").bind(JSON.stringify(seenToSave)));
  if (removed.length) statements.push(env.PUSH_DB.prepare("UPDATE push_seen SET amount = 0 WHERE transaction_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(removed)));
  if (waitingToSave.length) statements.push(env.PUSH_DB.prepare("INSERT OR IGNORE INTO push_waiting (device_id, transaction_id, details, created_ms) SELECT value ->> 'device', value ->> 'id', value ->> 'details', ? FROM json_each(?)").bind(nowMs, JSON.stringify(waitingToSave)));
  await env.PUSH_DB.batch(statements);

  // A charge the timer found before any webhook: note it, so the phone's next refresh does not skip this login.
  if (added.length && !cameFromWebhook) {
    const newsText = await env.TOKENS.get("news:" + itemId);
    if (newsText) await env.TOKENS.put("news:" + itemId, JSON.stringify({ ...JSON.parse(newsText), transactions_ms: nowMs }));
  }
}

async function watchLogins(env, devices, nowMs, onlyItemId) {
  if (!devices.some((device) => device.preferences.transactions || device.preferences.lowchecking)) {
    if (!onlyItemId) await env.PUSH_DB.prepare("DELETE FROM push_logins").run(); // nobody listens: start fresh next time, with no pile of old charges
    return;
  }
  const itemIds = onlyItemId ? [onlyItemId] : (await env.TOKENS.list({ prefix: "item:" })).keys.map((entry) => entry.name.slice("item:".length));
  const { results } = await env.PUSH_DB.prepare("SELECT * FROM push_logins").all();
  const savedLogins = Object.fromEntries(results.map((row) => [row.item_id, row]));
  await Promise.all(itemIds.map((itemId) => watchOneLogin(env, itemId, savedLogins[itemId], devices, nowMs, Boolean(onlyItemId)).catch(logPushProblem)));
}

async function sendWaitingTransactions(env, devices, signingKeys, nowMs) {
  const { results } = await env.PUSH_DB.prepare("SELECT DISTINCT device_id FROM push_waiting WHERE sent_ms IS NULL AND created_ms > ?").bind(nowMs - PUSH_WAITING_EXPIRES_MS).all();
  for (const { device_id } of results) {
    const device = devices.find((candidate) => candidate.device_id === device_id);
    if (!device || isQuietNow(device.preferences, localClock(device.time_zone, nowMs).minutes)) continue; // quiet hours: they wait, then arrive together
    const claimed = await env.PUSH_DB.prepare("UPDATE push_waiting SET claimed_ms = ? WHERE device_id = ? AND sent_ms IS NULL AND created_ms > ? AND (claimed_ms IS NULL OR claimed_ms < ?) RETURNING transaction_id, details")
      .bind(nowMs, device_id, nowMs - PUSH_WAITING_EXPIRES_MS, nowMs - PUSH_CLAIM_EXPIRES_MS).all();
    if (!claimed.results.length) continue;
    const { ok } = await sendPush(env, signingKeys, device, transactionsMessage(claimed.results.map((row) => JSON.parse(row.details)), device.preferences), nowMs);
    const ids = JSON.stringify(claimed.results.map((row) => row.transaction_id));
    // Once sent, the store name and amount are wiped; the id stays so the same charge is never sent again.
    const change = ok ? "sent_ms = claimed_ms, details = ''" : "claimed_ms = NULL"; // not sent: free for the next run
    await env.PUSH_DB.prepare(`UPDATE push_waiting SET ${change} WHERE device_id = ? AND transaction_id IN (SELECT value FROM json_each(?))`).bind(device_id, ids).run();
  }
}

async function floorDipFor(env, device, savedLogins, clock, nowMs) {
  const { preferences, schedule } = device;
  if (!preferences.lowchecking || !schedule.checking_account_id) return floorDip(schedule, null, [], clock.date, nowMs);
  const newest = savedLogins.map((row) => JSON.parse(row.balances)[schedule.checking_account_id]).find(Boolean);
  const newerBalance = newest ? { ...newest, date: localClock(device.time_zone, newest.read_ms).date } : null;
  const { results } = await env.PUSH_DB.prepare("SELECT amount, date FROM push_seen WHERE account_id = ? AND first_seen_ms > ? AND amount <> 0").bind(schedule.checking_account_id, schedule.balance_read_ms).all();
  return floorDip(schedule, newerBalance, results, clock.date, nowMs);
}

async function sendReminders(env, devices, signingKeys, nowMs) {
  const awake = devices.map((device) => ({ device, clock: localClock(device.time_zone, nowMs) }))
    .filter(({ device, clock }) => !isQuietNow(device.preferences, clock.minutes) && clock.minutes >= device.preferences.reminder_minute);
  if (!awake.length) return;
  const { results: savedLogins } = await env.PUSH_DB.prepare("SELECT balances FROM push_logins").all();
  const { results: sentRows } = await env.PUSH_DB.prepare("SELECT device_id, sent_key FROM push_sent WHERE sent_ms > ?").bind(nowMs - 3 * DAY_MS).all();
  const alreadySent = new Set(sentRows.map((row) => row.device_id + "|" + row.sent_key));
  const due = [];
  for (const { device, clock } of awake) {
    const dip = device.preferences.lowchecking ? await floorDipFor(env, device, savedLogins, clock, nowMs) : null;
    for (const reminder of remindersFor(device, clock, dip)) if (!alreadySent.has(device.device_id + "|" + reminder.key)) due.push({ device, ...reminder });
  }
  const goneDevices = new Set();
  for (const { device, key, message } of due.slice(0, PUSH_REMINDERS_PER_RUN)) {
    if (goneDevices.has(device.device_id)) continue;
    const claimed = await env.PUSH_DB.prepare("INSERT OR IGNORE INTO push_sent (device_id, sent_key, sent_ms) VALUES (?, ?, ?) RETURNING sent_key").bind(device.device_id, key, nowMs).all();
    if (!claimed.results.length) continue; // another run is sending it
    const result = await sendPush(env, signingKeys, device, message, nowMs);
    if (result.status === 404 || result.status === 410) goneDevices.add(device.device_id);
    if (!result.ok) await env.PUSH_DB.prepare("DELETE FROM push_sent WHERE device_id = ? AND sent_key = ?").bind(device.device_id, key).run(); // try again next run
  }
}

function logPushProblem(error) {
  console.log(JSON.stringify({ push_watch_error: safeErrorCode(error) }));
}

// Runs for one login when Plaid's webhook says it has news, and for everything from the cron trigger. Returns how many phones listen.
async function runPushWatch(env, nowMs, onlyItemId = null) {
  const devices = await allPushDevices(env);
  if (!devices.length) return 0;
  await watchLogins(env, devices, nowMs, onlyItemId);
  const signingKeys = await pushSigningKeys(env);
  await sendWaitingTransactions(env, devices, signingKeys, nowMs);
  if (!onlyItemId) await sendReminders(env, devices, signingKeys, nowMs);
  return devices.length;
}
async function runPushTimer(env, nowMs) {
  if (!(await runPushWatch(env, nowMs))) return;
  const statements = [env.PUSH_DB.prepare("INSERT INTO push_config (name, value) VALUES ('last_timer_run', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").bind(String(nowMs))];
  const clock = new Date(nowMs);
  if (clock.getUTCHours() === 8 && clock.getUTCMinutes() < 10) { // once a day: forget what is no longer needed
    for (const [table, column] of [["push_seen", "first_seen_ms"], ["push_waiting", "created_ms"], ["push_sent", "sent_ms"]]) statements.push(env.PUSH_DB.prepare(`DELETE FROM ${table} WHERE ${column} < ?`).bind(nowMs - 45 * DAY_MS));
  }
  await env.PUSH_DB.batch(statements);
}

export default {
  async fetch(request, env, ctx) {
    const reply = (data, status) => jsonReply(env.ALLOWED_ORIGIN || ALLOWED_ORIGIN_FALLBACK, data, status);
    if (request.method === "OPTIONS") return reply({});
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/link") return linkPageReply();
    if (request.method === "GET" && path === "/linked") return new Response(LINKED_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
    if (request.method === "GET" && path === "/.well-known/apple-app-site-association") return appleAppSiteAssociation(env);
    // Plaid calls this one itself, so it carries no app key; its signature is checked instead.
    if (request.method === "POST" && path === "/plaid-webhook") {
      const bodyText = await request.text();
      const isGenuine = bodyText.length < 100000 && (await plaidWebhookIsGenuine(env, request, bodyText).catch(() => false));
      if (!isGenuine) return reply({ error: "NOT_VERIFIED" }, 401);
      const itemWithNews = await rememberWebhook(env, bodyText).catch(() => null);
      if (itemWithNews && env.PUSH_DB) ctx.waitUntil(runPushWatch(env, Date.now(), itemWithNews).catch(logPushProblem));
      return reply({ ok: true });
    }
    const callerAddress = request.headers.get("cf-connecting-ip") || "unknown";
    if (env.RELAY_LIMITER && !(await env.RELAY_LIMITER.limit({ key: callerAddress })).success) return reply({ error: "TOO_MANY_REQUESTS" }, 429);
    if (request.method === "GET" && path === "/hello") {
      const hello = await helloReply(env);
      if ((request.headers.get("accept") || "").includes("text/html")) return new Response(helloPageHtml(env, hello), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } });
      return reply(hello);
    }
    if (request.method === "POST" && path === "/claim") {
      const { data, status } = await claimRelay(env, (await request.json().catch(() => ({}))).app_key);
      return reply(data, status);
    }
    const claimedHash = env.APP_KEY ? null : await claimedKeyHash(env);
    if (!env.APP_KEY && !claimedHash) return reply({ error: "APP_KEY_NOT_SET" }, 500);
    if (await isLockedOut(env, callerAddress)) return reply({ error: "LOCKED" }, 429);
    const givenKey = request.headers.get("x-finance-key");
    if (!(env.APP_KEY ? sameText(givenKey, env.APP_KEY) : sameText(await secretHash(String(givenKey || "")), claimedHash))) {
      await countWrongKey(env, callerAddress);
      return reply({ error: "WRONG_KEY" }, 401);
    }
    try {
      if (path === "/version" && request.method === "GET") return reply({ relay_version: RELAY_VERSION, plaid_env: env.PLAID_ENV === "production" ? "production" : "sandbox" });
      if (path === "/link-token" && request.method === "POST") {
        const { kind, item_id } = await request.json();
        const linkRequest = item_id ? await updateModeLinkRequest(env, String(item_id), new URL(request.url).origin) : linkTokenRequest(kind, new URL(request.url).origin);
        const { link_token } = await callPlaid(env, "/link/token/create", linkRequest);
        return reply({ link_token });
      }
      if (path === "/link-start" && request.method === "POST") return reply(await startHostedLink(env, (await request.json()).kind, new URL(request.url).origin));
      if (path === "/link-finish" && request.method === "POST") return reply(await finishHostedLink(env, String((await request.json()).link_token || ""), new URL(request.url).origin));
      if (path === "/exchange" && request.method === "POST") {
        const { public_token, label } = await request.json();
        const { access_token, item_id } = await callPlaid(env, "/item/public_token/exchange", { public_token });
        await env.TOKENS.put("item:" + item_id, JSON.stringify({ access_token, label: String(label || "Bank").slice(0, 40), webhook_url: new URL(request.url).origin + "/plaid-webhook" }));
        await env.TOKENS.delete("cache:refresh");
        return reply({ item_id });
      }
      if (path === "/diag" && request.method === "GET") {
        // Lengths only, never the values. A Plaid client ID is 24 characters; a secret is 30.
        const clientId = env.PLAID_CLIENT_ID || "";
        const secret = env.PLAID_SECRET || "";
        return reply({ plaid_env: env.PLAID_ENV, client_id_length: clientId.length, secret_length: secret.length, client_id_has_space: clientId !== clientId.trim(), secret_has_space: secret !== secret.trim() });
      }
      if (path === "/refresh" && request.method === "GET") {
        // A refresh within a minute of the last one gets the same answer (two phones, or pull-to-refresh twice). Live balances always ask the bank.
        const wantsLiveBalances = new URL(request.url).searchParams.get("live") === "1";
        const cachedText = wantsLiveBalances ? null : await env.TOKENS.get("cache:refresh");
        const cached = cachedText ? JSON.parse(cachedText) : null;
        if (cached && Date.now() - cached.saved_ms < REFRESH_CACHE_MS) return reply({ ...cached.data, from_cache: true });
        const data = await refreshEverything(env, wantsLiveBalances, new URL(request.url).origin);
        if (!data.problems.length) await env.TOKENS.put("cache:refresh", JSON.stringify({ saved_ms: Date.now(), data }), { expirationTtl: 60 });
        return reply(data);
      }
      // Household sync: one shared copy of the typed settings (never bank tokens). The app merges; the relay only stores.
      if (path === "/sync" && request.method === "GET") {
        const storedText = await env.TOKENS.get("sync:household");
        const version = Number((await env.TOKENS.get("syncversion:household")) || 0);
        return reply({ payload: storedText ? { ...JSON.parse(storedText), version } : null });
      }
      if (path === "/sync" && request.method === "PUT") {
        const bodyText = await request.text();
        if (bodyText.length > 5000000) return reply({ error: "TOO_BIG" }, 413);
        const { settings, stamps, saved_ms, base_version } = JSON.parse(bodyText);
        if (!settings || typeof settings !== "object") return reply({ error: "NO_SETTINGS" }, 400);
        // Each save bumps a version. A phone that saves on top of an older version is told to pull, merge and try again,
        // so two phones saving at once cannot wipe each other's edits. (An app that sends no version is let through, as before.)
        const storedVersion = Number((await env.TOKENS.get("syncversion:household")) || 0);
        if (base_version !== undefined && Number(base_version) !== storedVersion) return reply({ error: "SYNC_CONFLICT", version: storedVersion }, 409);
        await env.TOKENS.put("sync:household", JSON.stringify({ settings, stamps: stamps || {}, saved_ms: Number(saved_ms) || Date.now() }));
        await env.TOKENS.put("syncversion:household", String(storedVersion + 1));
        return reply({ ok: true, version: storedVersion + 1 });
      }
      // Automatic phone backups: one per phone (the newest copy of everything that phone keeps), so a wiped or new phone
      // can bring it all back. Kept in the same private storage as the bank links; only this relay's app key can read them.
      if (path === "/backup" && request.method === "PUT") {
        const bodyText = await request.text();
        if (bodyText.length > 20000000) return reply({ error: "TOO_BIG" }, 413);
        const { phone_id, backup, charges } = JSON.parse(bodyText);
        if (!/^[a-z0-9-]{8,64}$/.test(String(phone_id || "")) || !backup || typeof backup !== "object") return reply({ error: "BAD_BACKUP" }, 400);
        const savedMs = Date.now();
        const backupText = JSON.stringify(backup);
        const metadata = { saved_ms: savedMs, charges: Number(charges) || 0 };
        await env.TOKENS.put("backup:" + phone_id, backupText, { metadata });
        await saveDailyBackupCopy(env, phone_id, backupText, metadata);
        return reply({ saved_ms: savedMs });
      }
      if (path === "/backup" && request.method === "GET") {
        const searchParams = new URL(request.url).searchParams;
        const phoneId = searchParams.get("phone_id");
        const day = searchParams.get("day");
        if (phoneId && searchParams.get("days") === "1") {
          const stored = await env.TOKENS.list({ prefix: "backupday:" + phoneId + ":" });
          const days = stored.keys.map((entry) => ({ day: entry.name.slice(-10), saved_ms: entry.metadata?.saved_ms || 0, charges: entry.metadata?.charges || 0 }));
          return reply({ days: days.sort((first, second) => second.day.localeCompare(first.day)) });
        }
        if (phoneId && day) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return reply({ error: "BAD_REQUEST" }, 400);
          const storedText = await env.TOKENS.get("backupday:" + phoneId + ":" + day);
          return storedText ? reply({ backup: JSON.parse(storedText) }) : reply({ error: "NO_BACKUP" }, 404);
        }
        if (phoneId) {
          const storedText = await env.TOKENS.get("backup:" + phoneId);
          return storedText ? reply({ backup: JSON.parse(storedText) }) : reply({ error: "NO_BACKUP" }, 404);
        }
        const stored = await env.TOKENS.list({ prefix: "backup:" });
        const backups = stored.keys.map((entry) => ({ phone_id: entry.name.slice("backup:".length), saved_ms: entry.metadata?.saved_ms || 0, charges: entry.metadata?.charges || 0 }));
        return reply({ backups: backups.sort((first, second) => second.saved_ms - first.saved_ms) });
      }
      if (path === "/logins" && request.method === "GET") return reply(await linkedLogins(env));
      if (path === "/remove" && request.method === "POST") {
        const { item_id } = await request.json();
        const removed = await removeLogin(env, String(item_id || ""));
        await env.TOKENS.delete("cache:refresh");
        await env.TOKENS.delete("news:" + String(item_id || ""));
        return reply(removed);
      }
      if (path === "/transactions" && request.method === "POST") {
        const { cursors, pulled_ms } = await request.json();
        return reply(await allTransactionChanges(env, cursors || {}, pulled_ms || {}));
      }
      if (path.startsWith("/push/")) {
        if (!env.PUSH_DB) return reply({ error: "PUSH_NOT_SET_UP" }, 501);
        const { data, status } = await answerPushRoute(env, path, request, ctx);
        return reply(data, status);
      }
      return reply({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof SyntaxError) return reply({ error: "BAD_REQUEST" }, 400);
      // A short id ties the phone's message to the relay's log line (Cloudflare > Workers > Logs). The log holds no tokens or amounts.
      const requestId = crypto.randomUUID().slice(0, 8);
      console.log(JSON.stringify({ request_id: requestId, path, error: safeErrorCode(error) }));
      return reply({ error: safeErrorCode(error), request_id: requestId }, 502);
    }
  },
  // The cron trigger (every 5 minutes). Without the PUSH_DB binding it does nothing.
  async scheduled(event, env) {
    if (env.PUSH_DB) await runPushTimer(env, Date.now()).catch(logPushProblem);
  },
};
