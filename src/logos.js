// Logos for cards, bills and charges. Every logo sits in the same round badge; anything without one
// keeps its usual look. Logos come only from Plaid (merchant logos on
// transactions, bank logos on logins): nothing is copied or drawn here.

const LOGO_COLORS = ["var(--c-5aa2ff)", "var(--c-4ade80)", "var(--c-a78bfa)", "var(--c-fb923c)", "var(--c-f472b6)", "var(--c-2dd4bf)", "var(--c-facc15)", "var(--c-94a3b8)"];
const CARD_LOGOS_KEY = "finance_card_logos";

// Only a Plaid-hosted image or a PNG/JPEG Plaid sent as data is ever drawn. Anything else is dropped.
function safeLogoSource(source) {
  const text = String(source || "");
  if (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(text)) return text;
  if (/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.plaid\.com\/[A-Za-z0-9_\-./]+\.(png|jpe?g)$/i.test(text)) return text;
  return "";
}

// The same name always gets the same color.
function logoColorFor(name) {
  let total = 0;
  for (const letter of String(name || "")) total = (total * 31 + letter.charCodeAt(0)) % 9973;
  return LOGO_COLORS[total % LOGO_COLORS.length];
}

function logoInitial(name) {
  const match = String(name || "").match(/[A-Za-z0-9]/);
  return match ? match[0].toUpperCase() : "•";
}

// A round logo badge, or "" when there is no logo: callers then keep their usual look (date block, color dot, nothing).
// If the image fails to load, the badge removes itself.
function logoBadgeHtml(name, logoSource, color, sizeClass = "") {
  const safeSource = safeLogoSource(logoSource);
  if (!safeSource) return "";
  return `<span class="logo-badge has-logo${sizeClass ? " " + sizeClass : ""}" aria-hidden="true"><img src="${escapeHtml(safeSource)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.remove()"></span>`;
}

// Bank logos per card, saved on this phone after each refresh: { cardKey: { logo, bank } }.
function loadCardLogos() {
  try { return JSON.parse(localStorage.getItem(CARD_LOGOS_KEY) || "{}"); } catch (error) { return {}; }
}

// After a refresh: match each card's last 4 digits to its bank login and keep that bank's logo.
function cardLogosFromRefresh(settings, refresh, previous) {
  const banksByLogin = Object.fromEntries((refresh.banks || []).filter((bank) => bank && bank.login).map((bank) => [bank.login, bank]));
  const logos = { ...(previous || {}) };
  for (const [cardKey, mask] of Object.entries(settings.card_masks || {})) {
    const account = (refresh.accounts || []).find((entry) => entry.type === "credit" && entry.mask === mask);
    const bank = account && banksByLogin[account.login];
    if (bank && safeLogoSource(bank.logo)) logos[cardKey] = { logo: bank.logo, bank: bank.name || "" };
  }
  return logos;
}

// Some banks send no logo of their own. Their logo still turns up in the charges: a payment that names the bank
// ("CHASE CREDIT CRD AUTOPAY"), a payment posted on the card itself ("Payment Thank You"), or a charge Plaid names
// after the bank outright (merchant "Chase", "Citibank"). The newest one with a Plaid logo lends it.
const ISSUER_NAMES = { chase: ["chase", "jpmorgan chase", "chase bank", "chase card"], citi: ["citi", "citibank", "citi cards", "citicards"], capital: ["capital one"] };
function issuerLogoFromCharges(transactions, cardName, isPayment, cardAccountIds = []) {
  const issuerWord = String(cardName || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0];
  if (!issuerWord || issuerWord.length < 3) return "";
  const namesIssuer = new RegExp("\\b" + issuerWord + "\\b");
  const exactNames = ISSUER_NAMES[issuerWord] || [issuerWord];
  const plain = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const lendsLogo = (transaction) => {
    if (exactNames.includes(plain(transaction.merchant_name))) return true;
    if (!isPayment(transaction)) return false;
    return cardAccountIds.includes(transaction.account_id) || namesIssuer.test(plain(transaction.merchant_name) + " " + plain(transaction.name));
  };
  const newest = transactions
    .filter((transaction) => safeLogoSource(transaction.logo_url) && lendsLogo(transaction))
    .sort((first, second) => String(second.date).localeCompare(String(first.date)))[0];
  return newest ? newest.logo_url : "";
}

let issuerLogoMemo = { at: 0, logos: {} };
function cardLogoOf(settings, cardKey) {
  const bankLogo = (loadCardLogos()[cardKey] || {}).logo;
  if (safeLogoSource(bankLogo)) return bankLogo;
  if (Date.now() - issuerLogoMemo.at > 5000) {
    const store = loadTransactionStore();
    issuerLogoMemo = { at: Date.now(), logos: {}, transactions: Object.values(store.transactions || {}), accounts: store.accounts || {} };
  }
  if (!(cardKey in issuerLogoMemo.logos)) {
    const cardMask = (settings.card_masks || {})[cardKey];
    const cardAccountIds = cardMask ? Object.entries(issuerLogoMemo.accounts).filter(([, account]) => account.type === "credit" && account.mask === cardMask).map(([accountId]) => accountId) : [];
    issuerLogoMemo.logos[cardKey] = issuerLogoFromCharges(issuerLogoMemo.transactions, (settings.credit_cards[cardKey] || {}).display_name, isCardPayment, cardAccountIds);
  }
  return issuerLogoMemo.logos[cardKey];
}

function cardLogoBadgeHtml(settings, cardKey, sizeClass = "") {
  return logoBadgeHtml((settings.credit_cards[cardKey] || {}).display_name, cardLogoOf(settings, cardKey), "", sizeClass);
}

// The newest Plaid logo for each bill or subscription, taken from the charges matched to it.
function billLogosByName(store, billMatches) {
  const logos = {};
  const newestFirst = Object.entries(billMatches.billCharges || {})
    .map(([transactionId, billName]) => ({ billName, transaction: store.transactions[transactionId] }))
    .filter((entry) => entry.transaction && safeLogoSource(entry.transaction.logo_url))
    .sort((first, second) => second.transaction.date.localeCompare(first.transaction.date));
  for (const entry of newestFirst) if (!logos[entry.billName]) logos[entry.billName] = entry.transaction.logo_url;
  return logos;
}

if (typeof module !== "undefined") module.exports = { issuerLogoFromCharges, safeLogoSource, logoColorFor, logoInitial, cardLogosFromRefresh, billLogosByName };
