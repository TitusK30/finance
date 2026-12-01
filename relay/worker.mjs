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

// Remembers, per login, that webhooks work and when Plaid last said there were new transactions.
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
}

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
    return (await callPlaid(env, "/accounts/balance/get", { access_token: accessToken, options: { min_last_updated_datetime: oldestAcceptable } })).accounts;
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
  return { removed: true, label: item.label };
}

async function cardDetailsByAccount(env, accessToken) {
  try {
    const credit = (await callPlaid(env, "/liabilities/get", { access_token: accessToken })).liabilities?.credit || [];
    return Object.fromEntries(credit.map((card) => [card.account_id, {
      statement_balance: card.last_statement_balance,
      statement_issue_date: card.last_statement_issue_date,
      next_due_date: card.next_payment_due_date,
      minimum_payment: card.minimum_payment_amount,
      is_overdue: card.is_overdue,
      last_payment_date: card.last_payment_date,
      last_payment_amount: card.last_payment_amount,
    }]));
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
async function transactionChanges(env, accessToken, startingCursor) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const changes = { added: [], modified: [], removed: [], accounts: [], next_cursor: startingCursor || null };
    try {
      for (let page = 0; page < 20; page++) {
        const reply = await callPlaid(env, "/transactions/sync", { access_token: accessToken, cursor: changes.next_cursor || undefined, count: 500 });
        changes.added.push(...reply.added.map(slimTransaction));
        changes.modified.push(...reply.modified.map(slimTransaction));
        changes.removed.push(...reply.removed.map((entry) => entry.transaction_id));
        changes.accounts = reply.accounts.map((account) => ({ account_id: account.account_id, mask: account.mask, name: account.name, type: account.type, subtype: account.subtype }));
        changes.next_cursor = reply.next_cursor;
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

export default {
  async fetch(request, env) {
    const reply = (data, status) => jsonReply(env.ALLOWED_ORIGIN || ALLOWED_ORIGIN_FALLBACK, data, status);
    if (request.method === "OPTIONS") return reply({});
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/link") return linkPageReply();
    if (request.method === "GET" && path === "/.well-known/apple-app-site-association") return appleAppSiteAssociation(env);
    // Plaid calls this one itself, so it carries no app key; its signature is checked instead.
    if (request.method === "POST" && path === "/plaid-webhook") {
      const bodyText = await request.text();
      const isGenuine = bodyText.length < 100000 && (await plaidWebhookIsGenuine(env, request, bodyText).catch(() => false));
      if (!isGenuine) return reply({ error: "NOT_VERIFIED" }, 401);
      await rememberWebhook(env, bodyText).catch(() => {});
      return reply({ ok: true });
    }
    const callerAddress = request.headers.get("cf-connecting-ip") || "unknown";
    if (env.RELAY_LIMITER && !(await env.RELAY_LIMITER.limit({ key: callerAddress })).success) return reply({ error: "TOO_MANY_REQUESTS" }, 429);
    if (!env.APP_KEY) return reply({ error: "APP_KEY_NOT_SET" }, 500);
    if (await isLockedOut(env, callerAddress)) return reply({ error: "LOCKED" }, 429);
    if (!sameText(request.headers.get("x-finance-key"), env.APP_KEY)) {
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
      return reply({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof SyntaxError) return reply({ error: "BAD_REQUEST" }, 400);
      // A short id ties the phone's message to the relay's log line (Cloudflare > Workers > Logs). The log holds no tokens or amounts.
      const requestId = crypto.randomUUID().slice(0, 8);
      console.log(JSON.stringify({ request_id: requestId, path, error: safeErrorCode(error) }));
      return reply({ error: safeErrorCode(error), request_id: requestId }, 502);
    }
  },
};
