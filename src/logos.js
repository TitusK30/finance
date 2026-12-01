// Logos for cards, bills and charges. Every logo sits in the same round badge; anything without one
// keeps its usual look. Logos come only from Plaid (merchant logos on
// transactions, bank logos on logins): nothing is copied or drawn here.

const LOGO_COLORS = ["#5aa2ff", "#4ade80", "#a78bfa", "#fb923c", "#f472b6", "#2dd4bf", "#facc15", "#94a3b8"];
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

// Some banks send no logo of their own. Their card payments do carry one (Plaid tags "CHASE CREDIT CRD AUTOPAY" with
// the Chase logo), so the newest card payment that names the card's bank lends its logo.
function issuerLogoFromCharges(transactions, cardName, isPayment) {
  const issuerWord = String(cardName || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0];
  if (!issuerWord || issuerWord.length < 3) return "";
  const namesIssuer = new RegExp("\\b" + issuerWord + "\\b");
  const newest = transactions
    .filter((transaction) => safeLogoSource(transaction.logo_url) && isPayment(transaction))
    .filter((transaction) => namesIssuer.test((String(transaction.merchant_name || "") + " " + String(transaction.name || "")).toLowerCase()))
    .sort((first, second) => String(second.date).localeCompare(String(first.date)))[0];
  return newest ? newest.logo_url : "";
}

let issuerLogoMemo = { at: 0, logos: {} };
function cardLogoOf(settings, cardKey) {
  const bankLogo = (loadCardLogos()[cardKey] || {}).logo;
  if (safeLogoSource(bankLogo)) return bankLogo;
  if (Date.now() - issuerLogoMemo.at > 5000) issuerLogoMemo = { at: Date.now(), logos: {}, transactions: Object.values(loadTransactionStore().transactions || {}) };
  const cardName = (settings.credit_cards[cardKey] || {}).display_name;
  if (!(cardKey in issuerLogoMemo.logos)) issuerLogoMemo.logos[cardKey] = issuerLogoFromCharges(issuerLogoMemo.transactions, cardName, isCardPayment);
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
