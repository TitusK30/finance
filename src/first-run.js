// The first set-up: from an empty app to a finished one with as little typing as the bank allows.
// Home Screen (iPhone) -> connect the relay (by itself when the app is served by it) -> link banks -> the app reads them -> what it found.
// Only a phone with no set-up ever sees this. Where it is comes from what is already true (relay connected, banks linked), so
// closing the app in the middle loses nothing. Every sheet it opens is one Set up uses too.

const LINK_STARTED_KEY = "finance_link_started"; // { token, url, ms } while a bank sign-in is open in the browser
const HISTORY_LOADING_KEY = "finance_history_loading_ms"; // set while a new login's older charges are still on their way
const LINK_GOOD_FOR_MS = 25 * 60000; // Plaid's page works for 30 minutes
const HISTORY_WAIT_MS = 180000; // after this the app goes on with what is there and reads the rest later
const HISTORY_MAY_SKIP_AFTER_MS = 30000;

// step: "homescreen" | "looking" | "missing" | "key" | "address" | "link" | "reading" | "done", or null when closed
const firstRun = { step: null, banks: [], kind: "bank", problem: "", missing: [], doneLines: 0, maySkipWait: false, skipWait: false, found: null, run: 0 };

function firstRunIsOpen() {
  return firstRun.step !== null;
}

const firstRunPause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function startFirstRun() {
  // An iPhone keeps a Home Screen app and Safari apart, so anything set up in Safari would have to be done again.
  const isIphoneBrowser = navigator.standalone === false && /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  if (isIphoneBrowser) return showFirstRun("homescreen");
  connectFirstRun();
}

function showFirstRun(step, more = {}) {
  Object.assign(firstRun, { problem: "" }, more, { step });
  drawFirstRun();
}

function closeFirstRun() {
  firstRun.step = null;
  firstRun.run += 1;
  drawFirstRun();
}

// ---- Connect: when the app is served by the relay itself there is nothing to type ----
async function connectFirstRun() {
  if (localStorage.getItem(RELAY_ADDRESS_KEY) && localStorage.getItem(RELAY_APP_KEY_KEY)) return openLinkStep();
  showFirstRun("looking");
  let hello = null;
  try { hello = await (await fetch("hello", { signal: AbortSignal.timeout(15000) })).json(); } catch (error) { hello = null; } // not served by a relay
  if (firstRun.step !== "looking") return;
  if (!hello || !hello.finance_relay) return showFirstRun("address");
  if (hello.missing.length) return showFirstRun("missing", { missing: hello.missing });
  if (!hello.can_claim) return showFirstRun("key");
  // The key is kept before asking, so a lost answer can be asked again with the same one.
  const appKey = localStorage.getItem(RELAY_APP_KEY_KEY) || makeAppKey();
  localStorage.setItem(RELAY_APP_KEY_KEY, appKey);
  try {
    const answer = await fetch("claim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app_key: appKey }) });
    if (answer.ok) { localStorage.setItem(RELAY_ADDRESS_KEY, location.origin); return openLinkStep(); }
    localStorage.removeItem(RELAY_APP_KEY_KEY);
    showFirstRun("key");
  } catch (error) {
    showFirstRun("missing", { missing: [], problem: "Could not reach your relay. Check your connection and try again." });
  }
}

async function useTypedKey(typedKey) {
  if (!typedKey) return showFirstRun("key", { problem: "Paste the key first." });
  const answer = await fetch("version", { headers: { "x-finance-key": typedKey } }).catch(() => null);
  if (!answer) return showFirstRun("key", { problem: "Could not reach your relay. Try again." });
  if (!answer.ok) return showFirstRun("key", { problem: answer.status === 429 ? relayErrorText("LOCKED") + "." : "That is not this relay's key." });
  localStorage.setItem(RELAY_APP_KEY_KEY, typedKey);
  localStorage.setItem(RELAY_ADDRESS_KEY, location.origin);
  openLinkStep();
  showEverything(); // a relay that already holds a backup offers it
}

// ---- Link banks: Plaid's own page opens in the browser; the app asks the relay when the person is back ----
async function openLinkStep() {
  showFirstRun("link");
  const run = (firstRun.run += 1);
  try {
    firstRun.banks = ((await askRelayFor("/logins")).logins || []).map((login) => login.label);
  } catch (error) { return showFirstRun("link", { problem: error.message + "." }); }
  drawFirstRun();
  await prepareBankLink();
  while (firstRun.run === run && firstRun.step === "link") {
    await firstRunPause(4000);
    if (!document.hidden) await checkBankLink();
  }
}

function startedLink() {
  const started = readJsonFromStorage(LINK_STARTED_KEY, null);
  return started && Date.now() - started.ms < 4 * 3600000 ? started : null;
}

async function prepareBankLink() {
  firstRun.linkUrl = null;
  drawFirstRun();
  try {
    const { link_token, hosted_link_url } = await askRelayFor("/link-start", { method: "POST", body: JSON.stringify({ kind: firstRun.kind }) });
    if (!hosted_link_url) throw new Error("Plaid did not send a sign-in page. Try again");
    Object.assign(firstRun, { linkUrl: hosted_link_url, linkToken: link_token, linkMadeMs: Date.now(), problem: "" });
  } catch (error) {
    if (error.status === 404 || /older than this app/.test(error.message)) firstRun.usesOldLinkPage = true; // a relay from before the hosted page
    else firstRun.problem = error.message + ".";
  }
  drawFirstRun();
}

let linkCheckIsRunning = false;
async function checkBankLink() {
  if (linkCheckIsRunning || firstRun.step !== "link") return;
  linkCheckIsRunning = true;
  try {
    if (firstRun.usesOldLinkPage) {
      const banks = ((await askRelayFor("/logins")).logins || []).map((login) => login.label);
      if (banks.length !== firstRun.banks.length) { firstRun.banks = banks; drawFirstRun(); }
      return;
    }
    const started = startedLink();
    if (!started) {
      if (firstRun.linkUrl && Date.now() - firstRun.linkMadeMs > LINK_GOOD_FOR_MS) await prepareBankLink();
      return;
    }
    const { linked, is_finished } = await askRelayFor("/link-finish", { method: "POST", body: JSON.stringify({ link_token: started.token }) });
    if (!linked.length && !is_finished) return;
    localStorage.removeItem(LINK_STARTED_KEY);
    for (const bank of linked) if (!bank.already_linked) firstRun.banks.push(bank.label);
    if (linked.length) localStorage.setItem(HISTORY_LOADING_KEY, String(Date.now()));
    showToast(!linked.length ? "Closed before finishing. Try again any time." : linked.every((bank) => bank.already_linked) ? "That one was linked already." : `${linked.map((bank) => bank.label).join(", ")} linked.`);
    firstRun.kind = "bank";
    await prepareBankLink();
  } catch (error) {
    firstRun.problem = error.message + ".";
    drawFirstRun();
  } finally { linkCheckIsRunning = false; }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkBankLink(); });
window.addEventListener("focus", () => checkBankLink());

// ---- Read the bank ----
const READING_LINES = [["&#127974;", "Reading your accounts"], ["&#128197;", "Getting your history"], ["&#128181;", "Finding your paycheck and bills"], ["&#127991;&#65039;", "Sorting your spending"]];

const historyIsLoading = (transactionReply) => (transactionReply.items || []).some((item) => ["NOT_READY", "INITIAL_UPDATE_COMPLETE"].includes(item.history_status));

async function readMyBank() {
  const run = (firstRun.run += 1);
  const isStillHere = () => firstRun.run === run;
  const calmPause = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700;
  const finishLine = async (count) => { await firstRunPause(calmPause); if (isStillHere()) { firstRun.doneLines = count; drawFirstRun(); } };
  showFirstRun("reading", { doneLines: 0, maySkipWait: false, skipWait: false, found: null });
  const startedMs = Date.now();
  try {
    await askRelayFor("/logins");
    await finishLine(1);
    // A new login sends its last month first and up to two years a little later. The better the history, the better the reading.
    while (isStillHere()) {
      const reply = await askRelayFor("/transactions", { method: "POST", body: JSON.stringify({ cursors: loadTransactionStore().cursors }) });
      saveTransactionStore(applyTransactionChanges(loadTransactionStore(), reply, todayText()));
      markLogosBackfilledIfDone(reply);
      if (!historyIsLoading(reply) || firstRun.skipWait || Date.now() - startedMs > HISTORY_WAIT_MS) break;
      await firstRunPause(6000);
      if (!firstRun.maySkipWait && Date.now() - startedMs > HISTORY_MAY_SKIP_AFTER_MS && isStillHere()) { firstRun.maySkipWait = true; drawFirstRun(); }
    }
    if (!isStillHere()) return;
    await finishLine(2);
    const refreshedBefore = localStorage.getItem(LAST_REFRESH_KEY);
    await refreshFromBank(true);
    if (!isStillHere()) return;
    if (localStorage.getItem(LAST_REFRESH_KEY) === refreshedBefore) throw new Error((document.getElementById("refresh-note").textContent.match(/^Refresh failed: (.+)/) || [])[1] || "The bank did not answer. Try again");
    await finishLine(3);
    await finishLine(4);
    await firstRunPause(calmPause);
    if (isStillHere()) showFirstRun("done");
  } catch (error) {
    if (isStillHere()) { firstRun.problem = error.message.replace(/\.$/, "") + "."; drawFirstRun(); }
  }
}

// ---- What it found ----
function foundRowHtml(icon, color, title, detail, open, itemsHtml = "") {
  const inside = `<span class="auto-icon" style="--auto-color:${color}">${icon}</span><span class="auto-text"><b>${title}</b><em>${detail}</em></span>`;
  return itemsHtml ? `<details class="auto-group"><summary>${inside}</summary><div class="auto-list">${itemsHtml}</div></details>`
    : `<button class="auto-group first-run-row" ${open}>${inside}<i aria-hidden="true">&#8250;</i></button>`;
}
const foundItemHtml = (open, name, when, amount) => `<button class="auto-item" data-setup-open="${open}"><span>${escapeHtml(name)}</span><em>${escapeHtml(when)}</em><b>${amount}</b></button>`;

function firstRunFoundHtml(settings) {
  const dollarsOf = (amount) => formatMoney(amount || 0).replace(/\.00$/, "");
  const rows = [];
  const { paycheck } = settings;
  const others = settings.other_paychecks || [];
  const masks = settings.account_masks || {};
  if (paycheck.usual_take_home_amount > 0) {
    const pay = `${formatMoney(paycheckTotalTakeHome(paycheck))} ${payScheduleText(paycheck)}`;
    rows.push(foundRowHtml("&#128181;", "var(--c-4ade80)", "Your pay", pay + (others.length ? ` · and ${others.length} more` : ""), 'data-setup-open="paycheck"',
      others.length ? foundItemHtml("paycheck", "Main pay", payScheduleText(paycheck), formatMoney(paycheck.usual_take_home_amount)) + others.map((other, position) => foundItemHtml(`otherpay:${position}`, other.name, payScheduleText(other), formatMoney(other.usual_take_home_amount))).join("") : ""));
  } else if (masks.checking) rows.push(foundRowHtml("&#128181;", "var(--c-94a3b8)", "No steady paycheck seen", "Tap to add one, or leave it", 'data-setup-open="paycheck"'));
  if (masks.checking || masks.savings) rows.push(foundRowHtml("&#127974;", "var(--c-5aa2ff)", [masks.checking ? "Checking" : "", masks.savings ? "Savings" : ""].filter(Boolean).join(" and "), [masks.checking ? dollarsOf(settings.starting_balances.checking_balance) : "", masks.savings ? dollarsOf(settings.starting_balances.savings_balance) : ""].filter(Boolean).join(" · "), 'data-setup-open="balances"'));
  const cards = Object.entries(settings.credit_cards);
  if (cards.length) rows.push(foundRowHtml("&#128179;", "var(--c-a78bfa)", plural(cards.length, "card"), "Limits, statements and due dates", "", cards.map(([cardKey, card]) => foundItemHtml(`card:${cardKey}`, card.display_name, `due day ${card.payment_due_day}`, dollarsOf(card.current_balance))).join("")));
  const items = [...settings.monthly_bills_paid_from_checking.map((item, position) => ({ item, open: `bill:${position}` })), ...settings.subscriptions_charged_to_cards.map((item, position) => ({ item, open: `sub:${position}` }))];
  for (const [isExpense, icon, color, word] of [[true, "&#127968;", "var(--c-fb923c)", "bill"], [false, "&#128257;", "var(--c-2dd4bf)", "subscription"]]) {
    const kindItems = items.filter(({ item }) => Boolean(item.is_expense) === isExpense);
    if (!kindItems.length) continue;
    const monthly = kindItems.filter(({ item }) => !item.only_months).reduce((sum, { item }) => sum + monthlyAmountOfSubscription(item), 0);
    rows.push(foundRowHtml(icon, color, plural(kindItems.length, word), monthly > 0 ? `${dollarsOf(monthly)} a month` : "Not every month", "", kindItems.map(({ item, open }) =>
      foundItemHtml(open, item.name, item.only_months ? reviewMonthNames(item.only_months) : whenWordsOf(item), (item.amount_changes_every_month ? "about " : "") + formatMoney(item.amount))).join("")));
  }
  const loans = loansOf(settings);
  if (loans.length) rows.push(foundRowHtml("&#127793;", "var(--c-86efac)", plural(loans.length, "loan"), `${dollarsOf(loans.reduce((sum, loan) => sum + loan.amount, 0))} left to pay`, "", loans.map((loan, position) => foundItemHtml(`loan:${position}`, loan.name, loan.annual_rate_percent ? loan.annual_rate_percent + "%" : "rate not shared", formatMoney(loan.payment))).join("")));
  if (settings.retirement && settings.retirement.linked) rows.push(foundRowHtml("&#127793;", "var(--c-fbbf24)", "Retirement", dollarsOf(settings.retirement.balance), 'data-first-run-go="retire"'));
  if (settings.hsa && settings.hsa.balance != null) rows.push(foundRowHtml("&#129658;", "var(--c-ff6b6b)", "HSA", dollarsOf(settings.hsa.balance), 'data-setup-open="hsa"'));
  const chargeCount = Object.keys(loadTransactionStore().transactions).length;
  if (chargeCount) rows.push(foundRowHtml("&#127991;&#65039;", "var(--c-f472b6)", "Spending sorted", `${chargeCount.toLocaleString("en-US")} lines in their categories`, 'data-first-run-go="spending"'));
  return rows.join("");
}

// ---- Drawing: one question on the screen at a time ----
function firstRunScreen() {
  const settings = loadSettings();
  const bankCount = firstRun.banks.length;
  const guideLink = `<a class="first-run-quiet" href="guide.html" target="_blank" rel="noopener">Open the guide</a>`;
  if (firstRun.step === "homescreen") return { icon: "&#128242;", title: "First, put it on your Home Screen", hint: "Then open it from there. Your set-up is kept in that app, not in Safari.",
    body: `<ol class="first-run-steps"><li>Tap <b>Share</b> in Safari</li><li>Tap <b>Add to Home Screen</b></li><li>Open <b>Finance</b> from your Home Screen</li></ol>`, quiet: `<button class="first-run-quiet" data-first-run="browser">Use it in the browser instead</button>` };
  if (firstRun.step === "looking") return { icon: "&#128279;", title: "Connecting", hint: "One moment.", body: `<div class="first-run-spinner" role="status" aria-label="Connecting"></div>` };
  if (firstRun.step === "missing") {
    const names = { PLAID_CLIENT_ID: "PLAID_CLIENT_ID (Plaid's client_id)", PLAID_SECRET: "PLAID_SECRET (Plaid's Production secret)", TOKENS: "TOKENS (the KV storage)", APP_KEY: "APP_KEY (any long password you make)" };
    return { icon: "&#128295;", title: firstRun.missing.length ? "Almost there" : "No answer yet", hint: firstRun.missing.length ? "Your relay is running, but this is still empty in Cloudflare:" : "",
      body: firstRun.missing.map((name) => `<div class="wizard-done-line is-missing">${escapeHtml(names[name] || name)}</div>`).join("") + (firstRun.missing.length ? `<div class="wizard-hint">Workers &amp; Pages, your Worker, Settings, Variables and Secrets. Add it as a Secret, then Deploy.</div>` : ""),
      main: `<button data-first-run="connect">Check again</button>`, quiet: guideLink };
  }
  if (firstRun.step === "key") return { icon: "&#128273;", title: "Paste your app key", hint: "This relay is already locked by another phone or by you. On that phone: Settings, Bank and sync, More options, Copy my app key.",
    body: `<label class="wizard-money first-run-key"><input id="first-run-key" type="password" autocomplete="current-password" aria-label="App key" placeholder="App key"></label>`, main: `<button data-first-run="usekey">Connect</button>`, quiet: guideLink };
  if (firstRun.step === "address") return { icon: "&#128279;", title: "Connect your bank", hint: "It takes your own small free relay, made once.",
    body: `<a class="wizard-option" href="guide.html" target="_blank" rel="noopener"><span>&#10024;</span><span><b>Make mine</b><em>Four short steps in the guide</em></span></a>
      <button class="wizard-option" data-first-run="haverelay"><span>&#128279;</span><span><b>I have one</b><em>Paste its address and key</em></span></button>` };
  if (firstRun.step === "link") {
    const isWaiting = Boolean(startedLink()) && !firstRun.usesOldLinkPage;
    const list = firstRun.banks.map((label) => `<div class="wizard-done-line">&#9989; ${escapeHtml(label)}</div>`).join("");
    const buttonWords = firstRun.kind === "investments" ? "Sign in to a retirement account" : bankCount ? "Link another bank" : "Sign in to my bank";
    const linkButton = firstRun.usesOldLinkPage ? `<button class="${bankCount ? "first-run-second" : ""}" data-first-run="oldlink">${buttonWords}</button>`
      : firstRun.linkUrl ? `<a class="first-run-link${bankCount ? " first-run-second" : ""}" href="${escapeHtml(firstRun.linkUrl)}" target="_blank" rel="noopener" data-first-run="opened">${isWaiting ? "Open the sign-in again" : buttonWords}</a>`
      : `<button disabled>${firstRun.problem ? "Not ready" : "Getting it ready..."}</button>`;
    return { icon: "&#127974;", title: bankCount ? "Any more accounts?" : "Link your bank", hint: isWaiting ? "Finish on the bank page, then come back here. This screen moves on by itself." : bankCount ? "Cards, savings and retirement at other places each need their own sign-in." : "You sign in on Plaid's own page. This app never sees your password.",
      body: list, main: (bankCount ? `<button data-first-run="read">That's all, set me up</button>` : "") + linkButton,
      quiet: firstRun.problem ? `<button class="first-run-quiet" data-first-run="retrylink">Try again</button>` : `<button class="first-run-quiet" data-first-run="kind">${firstRun.kind === "bank" ? "It's a 401(k), IRA or brokerage" : "It's a bank or a card"}</button>` };
  }
  if (firstRun.step === "reading") return { icon: "&#10024;", title: "Setting you up", hint: firstRun.problem ? "" : firstRun.doneLines === 1 ? "Your bank is sending your history. The first time can take a few minutes." : "Nothing to do.",
    body: `<div class="first-run-lines" role="status">${READING_LINES.map(([icon, text], position) => `<div class="${position < firstRun.doneLines ? "is-done" : position === firstRun.doneLines && !firstRun.problem ? "is-now" : ""}"><span>${icon}</span><b>${text}</b><i aria-hidden="true">${position < firstRun.doneLines ? "&#10003;" : ""}</i></div>`).join("")}</div>`,
    main: firstRun.problem ? `<button data-first-run="read">Try again</button>` : "", quiet: firstRun.maySkipWait && firstRun.doneLines === 1 && !firstRun.problem ? `<button class="first-run-quiet" data-first-run="skipwait">${firstRun.skipWait ? "Moving on..." : "Go on with what is here. The rest is read later"}</button>` : "" };
  const questions = reviewItemsOf(settings).length;
  const [unfinishedLoan] = loansToFinish(settings);
  const loanWords = { car: "car loan", mortgage: "mortgage", personal: "loan", other: "loan" };
  return { icon: "&#127881;", title: "Here is what I found", hint: "Tap anything to change it, now or later.",
    body: (questions ? `<button class="wizard-option first-run-ask" data-setup-open="review"><span>&#10067;</span><span><b>${plural(questions, "quick question")}</b><em>Only what your bank left open</em></span></button>` : "")
      + `<div class="auto-groups first-run-found">${firstRunFoundHtml(settings)}</div>`
      + (unfinishedLoan ? `<button class="wizard-option" data-first-run="loan"><span>&#127793;</span><span><b>Track your ${loanWords[unfinishedLoan.kind]}</b><em>${unfinishedLoan.loanIndex === undefined ? "Your bank does not share what is left on it" : "Your bank does not share its rate"}</em></span></button>` : ""),
    main: `<button data-first-run="finish">Open my app</button>` };
}

function drawFirstRun() {
  let box = document.getElementById("first-run");
  document.documentElement.classList.toggle("first-run-open", firstRunIsOpen());
  if (!firstRunIsOpen()) { if (box) box.remove(); return; }
  if (!box) {
    box = document.createElement("div");
    box.id = "first-run";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Set up");
    document.body.appendChild(box);
  }
  const screen = firstRunScreen();
  const html = `<div class="first-run-inside" data-first-run-step="${firstRun.step}">${["reading", "done"].includes(firstRun.step) && !firstRun.problem ? "" : `<button class="wizard-exit first-run-exit" data-first-run="exit">Exit</button>`}
    <div class="wizard-icon">${screen.icon}</div><h2>${screen.title}</h2>${screen.hint ? `<div class="wizard-hint">${screen.hint}</div>` : ""}
    <div class="wizard-body">${screen.body || ""}</div>${firstRun.problem ? `<div class="editor-error" role="alert">${escapeHtml(firstRun.problem)}</div>` : ""}
    <div class="first-run-main">${screen.main || ""}</div>${screen.quiet || ""}</div>`;
  if (box.dataset.drawn === html) return; // nothing changed: keep open folds, focus and animations
  const openFolds = [...box.querySelectorAll("details")].map((fold) => fold.open);
  box.dataset.drawn = html;
  box.innerHTML = html;
  [...box.querySelectorAll("details")].forEach((fold, position) => { fold.open = Boolean(openFolds[position]); });
}

document.addEventListener("click", (event) => {
  const goButton = event.target.closest("[data-first-run-go]");
  if (goButton) { closeFirstRun(); showPage(goButton.dataset.firstRunGo); return; }
  const button = event.target.closest("[data-first-run]");
  if (!button) return;
  const actions = {
    browser: () => connectFirstRun(),
    connect: () => connectFirstRun(),
    usekey: () => useTypedKey(document.getElementById("first-run-key").value.trim()),
    haverelay: () => openRelaySheet(() => { if (firstRunIsOpen()) openLinkStep(); }),
    opened: () => { localStorage.setItem(LINK_STARTED_KEY, JSON.stringify({ token: firstRun.linkToken, ms: Date.now() })); setTimeout(drawFirstRun, 600); }, // the link itself opens Plaid's page
    oldlink: () => openBankLink(),
    retrylink: () => openLinkStep(),
    kind: () => { firstRun.kind = firstRun.kind === "bank" ? "investments" : "bank"; prepareBankLink(); },
    read: () => readMyBank(),
    skipwait: () => { firstRun.skipWait = true; drawFirstRun(); },
    loan: () => openUnfinishedLoan(loansToFinish(loadSettings())[0]),
    exit: () => { closeFirstRun(); showEverything(); showToast("Set up is here whenever you want it."); },
    finish: () => { closeFirstRun(); showEverything(); showPage("home"); showToast("All set. Pull down on Home any time to refresh."); },
  };
  actions[button.dataset.firstRun]();
});

// A loan payment the bank shows without the loan behind it: the loan sheet, with everything known filled in.
function openUnfinishedLoan(loan) {
  if (!loan) return;
  if (loan.loanIndex !== undefined) return openLoanEditor(loan.loanIndex);
  const { billName, kind, payment, day, words } = loan;
  openLoanEditor(null, { name: billName, kind, payment, first: autoNextDate(todayText(), Math.min(day, 28)), words: words.join(", ") });
}

// Set up > Bank link > Link a bank, on a phone set up this way: the same calm link screen, then one more read.
function linkMoreBanks() {
  openLinkStep();
}
