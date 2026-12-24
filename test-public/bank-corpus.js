// Made-up households for testing how well the app reads a bank. Every charge is shaped like Plaid's /transactions/sync and carries
// the right answer: a spending category, or "income", "transfer", "cardpayment", "loan" (none of these three are spending).
// Each household also lists the right pay, the right repeating items and the right loans. Nothing here is real.
// "practice" households were used while improving the logic. "unseen" ones were written before that and scored once afterwards
// (that first score is in docs/SETUP-REDESIGN.md), then their misses were fixed too. random-households.js makes endless new ones.
const TODAY = "2026-10-20";
const shift = (dateText, days) => new Date(Date.parse(dateText + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
const monthsBack = (count, day) => { // the date that many months before this one, day kept inside the month
  const month = new Date(Date.UTC(2026, 9 - count, 1));
  const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  return month.toISOString().slice(0, 8) + String(Math.min(day, last)).padStart(2, "0");
};
const cents = (amount) => Math.round(amount * 100) / 100;

const ACCOUNT_KINDS = { checking: ["depository", "checking"], checking2: ["depository", "checking"], savings: ["depository", "savings"], card: ["credit", "credit card"], card2: ["credit", "credit card"],
  auto: ["loan", "auto"], student: ["loan", "student"], mortgage: ["loan", "mortgage"], retirement: ["investment", "401k"], hsa: ["depository", "hsa"] };

function household(name, accountKeys, describe, { seed = 7, balances = {}, details = {} } = {}) {
  let randomState = seed * 7919;
  const home = { name, today: TODAY, transactions: [], answers: {}, items: [], loans: [], pay: null, otherPay: [], maybe: [] };
  home.random = () => { randomState = (randomState * 1103515245 + 12345) % 2147483648; return randomState / 2147483648; };
  home.accounts = accountKeys.map((key, position) => ({ account_id: `${name}-${key}`, mask: String(1000 + position), name: `Sample ${key}`, official_name: null, type: ACCOUNT_KINDS[key][0], subtype: ACCOUNT_KINDS[key][1],
    current: balances[key] ?? (key.startsWith("card") ? 400 : 3000), available: ACCOUNT_KINDS[key][0] === "depository" ? balances[key] ?? 3000 : 4600, limit: key.startsWith("card") ? 5000 : null,
    ...(key.startsWith("card") ? { statement_balance: 200, statement_issue_date: monthsBack(0, 5), next_due_date: monthsBack(-1, 1) } : {}), ...(details[key] || {}) }));
  // One line on an account. detailed is Plaid's detailed category ("" = Plaid could not tell).
  home.line = (key, date, amount, text, merchant, detailed, answer, more = {}) => {
    if (date > TODAY) return null;
    const transaction_id = `${name}-${home.transactions.length + 1}`;
    home.transactions.push({ transaction_id, account_id: `${name}-${key}`, date, authorized_date: null, name: text, merchant_name: merchant, amount: cents(amount), pending: false, pending_transaction_id: null, logo_url: null, counterparties: [],
      personal_finance_category: detailed ? { primary: PRIMARIES.find((primary) => detailed.startsWith(primary)), detailed } : null, ...more });
    home.answers[transaction_id] = answer;
    return transaction_id;
  };
  // The same line on one day of every month, newest first. amount can be a function of how many months ago.
  home.monthly = (key, day, amount, text, merchant, detailed, answer, { months = 8, from = 0, wobble = 0 } = {}) => {
    for (let back = from; back < months; back++) {
      const date = shift(monthsBack(back, day), wobble ? Math.floor(home.random() * (wobble + 1)) : 0);
      home.line(key, date, typeof amount === "function" ? amount(back) : amount, typeof text === "function" ? text(back) : text, merchant, detailed, answer);
    }
  };
  home.everyDays = (key, lastDate, gap, times, amount, text, merchant, detailed, answer) => {
    for (let turn = 0; turn < times; turn++) home.line(key, shift(lastDate, -gap * turn), typeof amount === "function" ? amount(turn) : amount, typeof text === "function" ? text(turn) : text, merchant, detailed, answer);
  };
  // Places people go: groceries, restaurants, coffee, gas, rides, shops. Never a bill.
  home.everydayLife = (key, days = 200) => {
    const between = (low, high) => cents(low + home.random() * (high - low));
    for (let back = 1; back < days; back++) {
      const date = shift(TODAY, -back), dice = home.random();
      if (back % 7 === 2) home.line(key, date, between(55, 160), "KROGER #0412 ANYTOWN", "Kroger", "FOOD_AND_DRINK_GROCERIES", "GROCERIES");
      if (back % 4 === 1) home.line(key, date, between(4, 8), "STARBUCKS STORE 04521", "Starbucks", "FOOD_AND_DRINK_COFFEE", "FOOD_AND_DRINK");
      if (back % 11 === 5) home.line(key, date, between(30, 55), "SHELL OIL 5744221", "Shell", "TRANSPORTATION_GAS", "TRANSPORTATION");
      if (dice < 0.12) home.line(key, date, between(12, 70), "TST* THE CORNER GRILL", "The Corner Grill", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK");
      else if (dice < 0.18) home.line(key, date, between(10, 90), "AMZN Mktp US*2K4", "Amazon", "GENERAL_MERCHANDISE_ONLINE_MARKETPLACES", "AMAZON");
      else if (dice < 0.21) home.line(key, date, between(8, 30), "UBER *TRIP", "Uber", "TRANSPORTATION_TAXIS_AND_RIDE_SHARES", "TRANSPORTATION");
      else if (dice < 0.23) home.line(key, date, between(9, 40), "CVS/PHARMACY #0881", "CVS", "MEDICAL_PHARMACIES_AND_SUPPLEMENTS", "MEDICAL");
      else if (dice < 0.25) home.line(key, date, between(20, 60), "OLD NAVY 5512", "Old Navy", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", "GENERAL_MERCHANDISE");
    }
  };
  home.payCard = (cardKey, day, amount, from = "checking", months = 7) => {
    home.monthly(from, day, amount, "SAMPLE CARD AUTOPAY PPD ID: 4422", null, "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "cardpayment", { months });
    home.monthly(cardKey, day, (back) => -(typeof amount === "function" ? amount(back) : amount), "PAYMENT THANK YOU - AUTO", null, "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "cardpayment", { months });
  };
  // The right answer for something that repeats. kind: "expense" or "subscription". months: [1, 7] for one that is not monthly.
  home.expect = (kind, looksLike, amount, day, more = {}) => home.items.push({ kind, looksLike, amount, day, ...more });
  describe(home);
  return home;
}
const PRIMARIES = ["INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS", "BANK_FEES", "ENTERTAINMENT", "FOOD_AND_DRINK", "GENERAL_MERCHANDISE", "HOME_IMPROVEMENT", "MEDICAL", "PERSONAL_CARE", "GENERAL_SERVICES", "GOVERNMENT_AND_NON_PROFIT", "TRANSPORTATION", "TRAVEL", "RENT_AND_UTILITIES"];

const practice = [
  household("renter-biweekly", ["checking", "savings", "card"], (home) => {
    home.everyDays("checking", "2026-10-16", 14, 14, -1840.22, "BRIGHTPATH LOGISTICS PAYROLL PPD ID: 9111", "Brightpath Logistics", "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 1840.22, weekday: "Friday" };
    home.monthly("checking", 1, 1450, "MAPLE COURT APARTMENTS WEB PMTS", "Maple Court Apartments", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /maple court/i, 1450, 1);
    home.monthly("checking", 14, (back) => 74 + 38 * Math.abs(Math.sin(back)), "CITY POWER AND LIGHT BILLPAY", "City Power and Light", "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY", "RENT_AND_UTILITIES", { wobble: 2 }); home.expect("expense", /power/i, null, 15);
    home.monthly("card", 9, 15.49, "NETFLIX.COM", "Netflix", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /netflix/i, 15.49, 9);
    home.monthly("card", 21, 10.99, "SPOTIFY USA", "Spotify", "ENTERTAINMENT_MUSIC_AND_AUDIO", "ENTERTAINMENT", { from: 1 }); home.expect("subscription", /spotify/i, 10.99, 21);
    home.monthly("checking", 17, 200, "ONLINE TRANSFER TO SAV XXXX1001", null, "TRANSFER_OUT_SAVINGS", "transfer");
    home.monthly("savings", 17, -200, "ONLINE TRANSFER FROM CHK XXXX1000", null, "TRANSFER_IN_SAVINGS", "transfer");
    home.payCard("card", 1, (back) => 610.4 + back * 13.11);
    home.everydayLife("card");
  }),
  household("weekly-split-deposit", ["checking", "savings"], (home) => {
    home.everyDays("checking", "2026-10-16", 7, 26, (turn) => (turn % 3 === 1 ? -912.4 : -780), "NORTHSIDE MFG DIR DEP", null, "INCOME_WAGES", "income");
    home.everyDays("savings", "2026-10-16", 7, 26, -100, "NORTHSIDE MFG DIR DEP", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "weekly", amount: 780, regular: 780, weekday: "Friday", split: 100 };
    home.monthly("checking", 3, 900, "Zelle payment to ALEX SAMPLE 77120", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.expect("expense", /zelle/i, 900, 3, { mayAsk: true });
    home.monthly("checking", 20, 55, "TOTAL WIRELESS PREPAID", "Total Wireless", "RENT_AND_UTILITIES_TELEPHONE", "RENT_AND_UTILITIES"); home.expect("expense", /wireless/i, 55, 20);
    home.everyDays("checking", "2026-10-18", 9, 18, (turn) => 20 + turn, "Zelle payment to JORDAN SAMPLE", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer");
    home.everyDays("checking", "2026-10-11", 21, 8, (turn) => 40 + 20 * (turn % 3), "ATM WITHDRAWAL 00341 MAIN ST", null, "TRANSFER_OUT_WITHDRAWAL", "transfer");
    home.everydayLife("checking", 180);
  }, { seed: 11 }),
  household("semimonthly-homeowner", ["checking", "savings", "card", "mortgage"], (home) => {
    for (let back = 0; back < 10; back++) { home.line("checking", monthsBack(back, 15), -2650.75, "HARBOR CLINIC PAYROLL", "Harbor Clinic", "INCOME_WAGES", "income"); home.line("checking", monthsBack(back + 1, 31), -2650.75, "HARBOR CLINIC PAYROLL", "Harbor Clinic", "INCOME_WAGES", "income"); }
    home.pay = { frequency: "semimonthly", amount: 2650.75, days: [15, 31] };
    home.monthly("checking", 2, 1876.33, "WELLS FARGO HOME MTG AUTO PAY", "Wells Fargo", "LOAN_PAYMENTS_MORTGAGE_PAYMENT", "loan", { months: 18 }); home.expect("expense", /wells|mtg|mortgage/i, 1876.33, 2);
    home.loans.push({ kind: "mortgage", payment: 1876.33, rate: 5.9 });
    home.monthly("checking", 12, (back) => 48 + 9 * (back % 4), "ANYTOWN WATER UTILITY", "Anytown Water", "RENT_AND_UTILITIES_WATER", "RENT_AND_UTILITIES", { wobble: 2 }); home.expect("expense", /water/i, null, 13);
    home.monthly("card", 7, 79.99, "XFINITY MOBILE INTERNET", "Xfinity", "RENT_AND_UTILITIES_INTERNET_AND_CABLE", "RENT_AND_UTILITIES"); home.expect("expense", /xfinity/i, 79.99, 7);
    for (const back of [2, 8, 14, 20]) home.line("checking", monthsBack(back, 18), 642, "STATE FARM INSURANCE", "State Farm", "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES"); home.expect("expense", /state farm/i, 642, 18, { months: [2, 8] });
    for (const back of [6, 18]) home.line("card", monthsBack(back, 11), 139, "Amazon Prime*RT4 Annual", "Amazon Prime", "GENERAL_MERCHANDISE_ONLINE_MARKETPLACES", "AMAZON"); home.expect("subscription", /prime/i, 139, 11, { months: [4] });
    home.payCard("card", 3, (back) => 940.12 + back * 21.5);
    home.monthly("checking", 1, 350, "TRANSFER TO SAVINGS", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.monthly("savings", 1, -350, "TRANSFER FROM CHECKING", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.monthly("savings", 30, -4.12, "INTEREST PAYMENT", null, "INCOME_INTEREST_EARNED", "transfer", { from: 1 });
    home.everydayLife("card", 230);
  }, { seed: 3, balances: { mortgage: 268000 }, details: { mortgage: { loan_rate_percent: 5.9, loan_payment: 1876.33, next_due_date: "2026-11-01" } } }),
  household("monthly-pay-student", ["checking", "card", "student"], (home) => {
    home.monthly("checking", 28, -3920.1, "STATE UNIVERSITY SALARY", "State University", "INCOME_WAGES", "income", { from: 1, months: 12 });
    home.pay = { frequency: "monthly", amount: 3920.1, monthDay: 31 };
    home.monthly("checking", 22, 287.4, "NELNET STUDENT LOAN", "Nelnet", "LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT", "loan", { from: 1, months: 12 }); home.expect("expense", /nelnet/i, 287.4, 22);
    home.loans.push({ kind: "other", payment: 287.4, rate: 4.99 });
    home.monthly("checking", 5, 875, (back) => `CHECK ${1200 - back}`, null, "", "OTHER"); home.expect("expense", /check/i, 875, 5, { mayAsk: true });
    home.monthly("card", 13, 24.99, "PLANET FITNESS CLUB FEES", "Planet Fitness", "PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS", "PERSONAL_CARE"); home.expect("subscription", /planet/i, 24.99, 13);
    home.monthly("card", 27, 2.99, "APPLE.COM/BILL", "Apple", "GENERAL_MERCHANDISE_ELECTRONICS", "GENERAL_MERCHANDISE", { from: 1 }); home.expect("subscription", /apple/i, 2.99, 27);
    home.payCard("card", 25, (back) => 402.77 + back);
    home.everydayLife("card");
  }, { seed: 5, balances: { student: 21450 }, details: { student: { loan_rate_percent: 4.99, loan_payment: 287.4, next_due_date: "2026-10-22" } } }),
  household("two-jobs", ["checking", "card"], (home) => {
    home.everyDays("checking", "2026-10-15", 14, 14, -1612.9, "LAKESIDE SCHOOL DIST PAYROLL", null, "INCOME_WAGES", "income");
    home.everyDays("checking", "2026-10-19", 7, 28, (turn) => -(210 + (turn % 4) * 12), "BLUE DOOR CAFE PAYROLL", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 1612.9, weekday: "Thursday" };
    home.otherPay.push({ frequency: "weekly", amount: 228, weekday: "Monday" });
    home.monthly("checking", 1, 1200, "PMT TO RIVERBEND PROPERTIES LLC", null, "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /riverbend/i, 1200, 1);
    home.monthly("card", 18, 11.99, "HULU 877-8244858", "Hulu", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /hulu/i, 11.99, 18);
    home.payCard("card", 20, (back) => 300.5 + back * 9);
    home.everydayLife("card");
  }, { seed: 13 }),
  household("gig-worker", ["checking", "checking2"], (home) => {
    home.everyDays("checking", "2026-10-19", 3, 60, () => -(38 + home.random() * 120), "UBER EDI PAYMNT", "Uber", "INCOME_OTHER_INCOME", "income");
    home.everyDays("checking", "2026-10-17", 5, 30, () => -(20 + home.random() * 90), "DOORDASH, INC. DASHER PAY", "DoorDash", "INCOME_OTHER_INCOME", "income");
    home.pay = null; // no payday to forecast
    home.monthly("checking", 6, 610, "VENMO PAYMENT 10382", "Venmo", "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.expect("expense", /venmo/i, 610, 6, { mayAsk: true });
    home.monthly("checking", 23, 318.2, "ALLY AUTO PAYMENT", "Ally", "LOAN_PAYMENTS_CAR_PAYMENT", "loan", { from: 1 }); home.expect("expense", /ally/i, 318.2, 23);
    home.loans.push({ kind: "car", payment: 318.2, rate: null });
    home.monthly("checking", 11, (back) => (back < 3 ? 189 : 171), "GEICO *AUTO", "GEICO", "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES"); home.expect("expense", /geico/i, 189, 11);
    home.everyDays("checking", "2026-10-10", 10, 12, 150, "Online Transfer to CHK ...1001", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer");
    home.everyDays("checking2", "2026-10-10", 10, 12, -150, "Online Transfer from CHK ...1000", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.everydayLife("checking");
  }, { seed: 17 }),
  household("credit-only", ["card", "card2"], (home) => {
    home.monthly("card", 4, 22.99, "DISNEY PLUS", "Disney+", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /disney/i, 22.99, 4);
    home.monthly("card2", 16, 20, "OPENAI *CHATGPT SUBSCR", "OpenAI", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("subscription", /openai/i, 20, 16);
    home.monthly("card", 8, 62.1, "T-MOBILE*AUTO PAY", "T-Mobile", "RENT_AND_UTILITIES_TELEPHONE", "RENT_AND_UTILITIES"); home.expect("expense", /mobile/i, 62.1, 8);
    for (const [key, day] of [["card", 1], ["card2", 27]]) home.monthly(key, day, -350.2, "ONLINE PAYMENT, THANK YOU", null, "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "cardpayment", { from: key === "card2" ? 1 : 0 });
    home.line("card", "2026-03-15", 95, "ANNUAL MEMBERSHIP FEE", null, "BANK_FEES_OTHER_BANK_FEES", "BANK_FEES");
    home.line("card2", "2026-09-02", 38.2, "INTEREST CHARGE ON PURCHASES", null, "BANK_FEES_INTEREST_CHARGE", "BANK_FEES");
    home.line("card", "2026-09-20", 64.3, "TARGET 00012", "Target", "GENERAL_MERCHANDISE_SUPERSTORES", "GENERAL_MERCHANDISE");
    home.line("card", "2026-09-26", -64.3, "TARGET 00012", "Target", "GENERAL_MERCHANDISE_SUPERSTORES", "GENERAL_MERCHANDISE");
    home.line("card", "2026-08-30", -25, "STATEMENT CREDIT CASHBACK", null, "INCOME_OTHER_INCOME", "transfer");
    home.everydayLife("card");
  }, { seed: 19 }),
  household("savings-only", ["savings"], (home) => {
    home.monthly("savings", 30, (back) => -(11 + back * 0.4), "INTEREST PAID", null, "INCOME_INTEREST_EARNED", "transfer", { from: 1 });
    home.monthly("savings", 5, -300, "ACH DEPOSIT EXTERNAL BANK", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.line("savings", "2026-07-03", 1200, "WITHDRAWAL TO EXTERNAL", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer");
  }, { seed: 23 }),
  household("thirty-days", ["checking", "card"], (home) => {
    home.everyDays("checking", "2026-10-16", 14, 3, -2010, "SUMMIT DENTAL PAYROLL", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2010, weekday: "Friday", mayAsk: true };
    home.monthly("checking", 1, 1390, "OAK HOLLOW APTS RENT", "Oak Hollow", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES", { months: 1 }); home.expect("expense", /oak hollow/i, 1390, 1, { mayAsk: true });
    home.monthly("card", 12, 15.49, "NETFLIX.COM", "Netflix", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT", { months: 1 }); home.expect("subscription", /netflix/i, 15.49, 12, { mayAsk: true });
    home.monthly("card", 10, 38, "SAMPLE STREET BOUTIQUE", "Sample Street Boutique", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", "GENERAL_MERCHANDISE", { months: 1 });
    home.everydayLife("card", 30);
  }, { seed: 29 }),
  household("family-two-years", ["checking", "savings", "card", "card2"], (home) => {
    home.everyDays("checking", "2026-10-09", 14, 50, (turn) => (turn < 20 ? -3105.6 : -2950.6), "MERIDIAN SYSTEMS PAYROLL", "Meridian Systems", "INCOME_WAGES", "income");
    home.monthly("checking", 15, -1980, "TREAS CIVIL SERV SALARY", null, "INCOME_WAGES", "income", { months: 22 });
    home.pay = { frequency: "biweekly", amount: 3105.6, weekday: "Friday" }; home.otherPay.push({ frequency: "monthly", amount: 1980, monthDay: 15 });
    home.monthly("checking", 1, 2210.18, "ROCKET MORTGAGE LOAN", "Rocket Mortgage", "LOAN_PAYMENTS_MORTGAGE_PAYMENT", "loan", { months: 22 }); home.expect("expense", /rocket/i, 2210.18, 1); home.loans.push({ kind: "mortgage", payment: 2210.18, rate: null });
    home.monthly("checking", 10, 980, "LITTLE STEPS CHILDCARE", "Little Steps", "GENERAL_SERVICES_CHILDCARE", "GENERAL_SERVICES", { months: 20 }); home.expect("expense", /little steps/i, 980, 10);
    home.monthly("card", 19, (back) => (back < 5 ? 17.99 : 15.49), "NETFLIX.COM", "Netflix", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT", { months: 22 }); home.expect("subscription", /netflix/i, 17.99, 19);
    home.monthly("card", 2, 65, "COSTCO GAS #0341", "Costco", "TRANSPORTATION_GAS", "TRANSPORTATION", { months: 3 });
    for (const back of [3, 15]) home.line("card2", monthsBack(back, 9), 130, "COSTCO *ANNUAL RENEWAL", "Costco", "GENERAL_MERCHANDISE_SUPERSTORES", "GENERAL_MERCHANDISE"); home.expect("subscription", /costco/i, 130, 9, { months: [7] });
    for (const back of [1, 4, 7, 10, 13]) home.line("checking", monthsBack(back, 25), 118.5, "TERMINIX PEST CONTROL", "Terminix", "HOME_IMPROVEMENT_REPAIR_AND_MAINTENANCE", "GENERAL_SERVICES"); home.expect("expense", /terminix/i, 118.5, 25, { months: [3, 6, 9, 12] });
    home.monthly("checking", 7, 150, "GRACE COMMUNITY CHURCH GIVING", "Grace Community Church", "GOVERNMENT_AND_NON_PROFIT_DONATIONS", "GENERAL_SERVICES", { months: 16 }); home.expect("expense", /grace/i, 150, 7);
    home.monthly("card", 24, 14.99, "OLD MAGAZINE CLUB", "Old Magazine Club", "GENERAL_MERCHANDISE_BOOKSTORES_AND_NEWSSTANDS", "GENERAL_MERCHANDISE", { from: 6, months: 20 }); // cancelled in spring
    home.payCard("card", 4, (back) => 1504.2 + back * 17, "checking", 20); home.payCard("card2", 6, (back) => 210.44 + back * 3, "checking", 20);
    home.everydayLife("card", 680);
  }, { seed: 31 }),
  household("tolls-and-look-alikes", ["checking", "card"], (home) => {
    home.everyDays("checking", "2026-10-15", 7, 28, -905.5, "GRANITE ROOFING PAYROLL", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "weekly", amount: 905.5, weekday: "Thursday" };
    home.everyDays("card", "2026-10-17", 11, 16, 40, "TOLL TAG REFILL WEB", "Toll Tag", "TRANSPORTATION_TOLLS", "TOLLS"); home.expect("expense", /toll/i, 40, null);
    home.monthly("card", 8, 9.99, "GRINDHOUSE BURGERS", "Grindhouse Burgers", "FOOD_AND_DRINK_FAST_FOOD", "FOOD_AND_DRINK"); // the same lunch every month is still not a bill
    home.monthly("card", 15, 25, "HAIR BY SAM", "Hair by Sam", "PERSONAL_CARE_HAIR_AND_BEAUTY", "PERSONAL_CARE");
    home.monthly("card", 20, 45, "QT 922 OUTSIDE", "QuikTrip", "TRANSPORTATION_GAS", "TRANSPORTATION");
    home.everyDays("card", "2026-10-14", 6, 20, 6.49, "TARGET 00033", "Target", "GENERAL_MERCHANDISE_SUPERSTORES", "GENERAL_MERCHANDISE");
    home.line("card", "2026-10-02", 7.5, "NESTLE TOLL HOUSE CAFE", "Nestle Toll House", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK");
    home.monthly("card", 26, 14.99, "AMAZON PRIME*2F88", "Amazon Prime", "GENERAL_MERCHANDISE_ONLINE_MARKETPLACES", "AMAZON", { from: 1 }); home.expect("subscription", /prime/i, 14.99, 26);
    home.line("card", "2026-10-05", 88.1, "WHOLEFDS MKT 10233", "Whole Foods", "FOOD_AND_DRINK_GROCERIES", "GROCERIES");
    home.line("card", "2026-10-06", 19.2, "7-ELEVEN 34412", "7-Eleven", "FOOD_AND_DRINK_FAST_FOOD", "FOOD_AND_DRINK");
    home.payCard("card", 28, (back) => 512.8 + back * 5);
    home.everydayLife("card");
  }, { seed: 37 }),
  household("messy-lines", ["checking", "card"], (home) => {
    home.everyDays("checking", "2026-10-16", 14, 13, -1499.99, "ACH CREDIT ORBITAL FOODS CO DES:PAYROLL ID:XXXXX INDN:SAMPLE", null, "", "income");
    home.pay = { frequency: "biweekly", amount: 1499.99, weekday: "Friday" };
    home.monthly("checking", 9, 133.2, "BRIGHT RIVER ENERGY COOP AUTOPAY 8812", null, "", "RENT_AND_UTILITIES"); home.expect("expense", /bright river/i, 133.2, 9);
    home.monthly("card", 14, 11.99, "PAYPAL *SPOTIFY 402-935-7733", null, "ENTERTAINMENT_MUSIC_AND_AUDIO", "ENTERTAINMENT"); home.expect("subscription", /spotify/i, 11.99, 14);
    home.monthly("card", 3, 34, "PAYPAL *MEALKITCO", "PayPal", "GENERAL_MERCHANDISE_ONLINE_MARKETPLACES", "GENERAL_MERCHANDISE"); home.expect("subscription", /mealkit/i, 34, 3, { mayAsk: true });
    home.monthly("card", 17, 8, "SQ *TINY LETTERS STUDIO GOSQ.COM", null, "", "OTHER"); home.expect("subscription", /tiny letters/i, 8, 17, { mayAsk: true });
    home.line("card", "2026-10-03", 61.2, "SUPERMERCADO LA PALMA 003", null, "", "GROCERIES");
    home.line("card", "2026-10-04", 18.4, "SQ *CAFE DU COIN PARIS FR", null, "", "FOOD_AND_DRINK");
    home.line("card", "2026-10-07", 220, "RYANAIR 224000XX DUBLIN IRL", "Ryanair", "TRAVEL_FLIGHTS", "TRAVEL");
    home.line("card", "2026-10-07", 3.1, "FOREIGN TRANSACTION FEE", null, "BANK_FEES_FOREIGN_TRANSACTION_FEES", "BANK_FEES");
    home.line("card", "2026-10-08", 42.5, "PHARMACIE DE LA GARE", null, "", "MEDICAL");
    home.line("card", "2026-10-09", 31, "CHEVRON 0093321", null, "", "TRANSPORTATION");
    home.line("card", "2026-10-10", 12.5, "AMC 0123 ONLINE", null, "", "ENTERTAINMENT");
    home.line("checking", "2026-10-11", 12, "MONTHLY MAINTENANCE FEE", null, "", "BANK_FEES");
    home.payCard("card", 22, (back) => 233.7 + back);
    home.everydayLife("card");
  }, { seed: 41 }),
  household("pending-and-doubles", ["checking", "card"], (home) => {
    home.everyDays("checking", "2026-10-15", 14, 12, -2200, "FERN VALLEY HOSPITAL PAYROLL", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2200, weekday: "Thursday" };
    home.monthly("checking", 4, 1310, "LANDLORD PORTAL RENT", "Landlord Portal", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /landlord/i, 1310, 4);
    home.line("card", "2026-10-19", 42, "TST* PASTA PLACE", "Pasta Place", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK", { pending: true });
    home.line("card", "2026-10-18", 1, "PAY AT PUMP 7741", "Shell", "TRANSPORTATION_GAS", "TRANSPORTATION", { pending: true });
    home.line("card", "2026-10-12", 58.8, "GARDEN CENTER 01", "Garden Center", "HOME_IMPROVEMENT_HARDWARE", "GENERAL_MERCHANDISE"); home.line("card", "2026-10-12", 58.8, "GARDEN CENTER 01", "Garden Center", "HOME_IMPROVEMENT_HARDWARE", "GENERAL_MERCHANDISE");
    // A free trial that turned into a plan: $0 or $1 first, then the full price.
    home.line("card", "2026-07-23", 1, "BLINKIST TRIAL", "Blinkist", "GENERAL_SERVICES_EDUCATION", "GENERAL_SERVICES"); for (const back of [2, 1]) home.line("card", monthsBack(back, 23), 14.99, "BLINKIST", "Blinkist", "GENERAL_SERVICES_EDUCATION", "GENERAL_SERVICES"); home.expect("subscription", /blinkist/i, 14.99, 23);
    home.payCard("card", 11, (back) => 744.1 + back);
    home.everydayLife("card");
  }, { seed: 43 }),
  household("saver-investor", ["checking", "savings", "card", "retirement", "hsa"], (home) => {
    home.everyDays("checking", "2026-10-16", 14, 13, -2744.3, "CEDAR BANK HOLDINGS PAYROLL", "Cedar Holdings", "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2744.3, weekday: "Friday" };
    home.monthly("checking", 17, 500, "VANGUARD BUY INVESTMENT", "Vanguard", "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "transfer");
    home.monthly("checking", 18, 250, "ROBINHOOD DEBITS", "Robinhood", "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "transfer");
    home.everyDays("hsa", "2026-10-16", 14, 13, -75, "EMPLOYEE CONTRIBUTION", null, "TRANSFER_IN_DEPOSIT", "transfer");
    home.line("hsa", "2026-09-12", 140, "MAIN STREET DENTAL", "Main Street Dental", "MEDICAL_DENTAL_CARE", "MEDICAL");
    home.everyDays("checking", "2026-10-19", 7, 20, (turn) => 12 + turn, "ROUND UP SWEEP TO SAVINGS", null, "TRANSFER_OUT_SAVINGS", "transfer"); home.everyDays("savings", "2026-10-19", 7, 20, (turn) => -(12 + turn), "ROUND UP SWEEP FROM CHECKING", null, "TRANSFER_IN_SAVINGS", "transfer");
    home.monthly("checking", 1, 1725, "BILT RENT SPLIT PAY", "Bilt", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /bilt/i, 1725, 1);
    home.line("checking", "2026-04-14", -1820, "IRS TREAS 310 TAX REF", null, "INCOME_TAX_REFUND", "transfer");
    home.line("checking", "2026-04-15", 340, "IRS USATAXPYMT", null, "GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT", "GENERAL_SERVICES");
    home.payCard("card", 9, (back) => 820.6 + back);
    home.everydayLife("card");
  }, { seed: 47 }),
  household("rent-in-halves", ["checking"], (home) => {
    home.everyDays("checking", "2026-10-16", 7, 26, -640, "PORTSIDE STAFFING PAYROLL", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "weekly", amount: 640, weekday: "Friday" };
    home.monthly("checking", 2, 550, "FLEX RENT PAYMENT", "Flex", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /flex/i, 550, 2);
    home.monthly("checking", 16, 550, "FLEX RENT PAYMENT", "Flex", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /flex/i, 550, 16);
    home.monthly("checking", 8, 96.4, "CHASE PERSONAL LOAN PAYMENT", "Chase", "LOAN_PAYMENTS_PERSONAL_LOAN_PAYMENT", "loan"); home.expect("expense", /chase|loan/i, 96.4, 8); home.loans.push({ kind: "personal", payment: 96.4, rate: null });
    home.everyDays("checking", "2026-10-18", 13, 12, () => -(15 + home.random() * 40), "Zelle payment from PAT SAMPLE", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.everydayLife("checking");
  }, { seed: 53 }),
];

const unseen = [
  household("unseen-nurse", ["checking", "savings", "card"], (home) => {
    home.everyDays("checking", "2026-10-14", 14, 14, (turn) => -(turn % 4 === 2 ? 2790.11 : 2431.5), "ST ELSEWHERE MED CTR DIRECT DEP", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2431.5, regular: 2431.5, weekday: "Wednesday" };
    home.monthly("checking", 5, 1685, "RENTCAFE PMT WILLOW RUN", "Willow Run", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES", { wobble: 2 }); home.expect("expense", /willow/i, 1685, 6);
    home.monthly("checking", 19, 412.65, "TOYOTA FINANCIAL SVCS", "Toyota Financial", "LOAN_PAYMENTS_CAR_PAYMENT", "loan"); home.expect("expense", /toyota/i, 412.65, 19); home.loans.push({ kind: "car", payment: 412.65, rate: null });
    home.monthly("card", 6, 45, "ORANGETHEORY FITNESS", "Orangetheory", "PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS", "PERSONAL_CARE"); home.expect("subscription", /orange/i, 45, 6);
    home.monthly("card", 22, 9.99, "CRUNCHYROLL *MEMBER", "Crunchyroll", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT", { from: 1 }); home.expect("subscription", /crunchy/i, 9.99, 22);
    for (const back of [4, 16]) home.line("card", monthsBack(back, 20), 99, "PHOTO CLOUD YEARLY", "Photo Cloud", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("subscription", /photo cloud/i, 99, 20, { months: [6], mayAsk: true });
    home.monthly("checking", 15, 300, "ACH TRANSFER TO HIGHYIELD BANK", "Highyield Bank", "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.monthly("savings", 16, -300, "ACH DEPOSIT FROM CHECKING", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.payCard("card", 2, (back) => 690.1 + back * 8);
    home.everydayLife("card");
  }, { seed: 61 }),
  household("unseen-freelancer", ["checking", "card"], (home) => {
    for (const [date, amount] of [["2026-10-06", 2400], ["2026-08-29", 1150], ["2026-08-11", 3300], ["2026-06-30", 900], ["2026-05-22", 2750], ["2026-04-28", 1800]]) home.line("checking", date, -amount, "STRIPE TRANSFER ST-X", "Stripe", "INCOME_OTHER_INCOME", "income");
    home.pay = null;
    home.monthly("card", 1, 54.99, "ADOBE *CREATIVE CLOUD", "Adobe", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("subscription", /adobe/i, 54.99, 1);
    home.monthly("card", 12, 26, "SQUARESPACE INC.", "Squarespace", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("subscription", /squarespace/i, 26, 12);
    home.monthly("checking", 3, 1025, "Zelle to MORGAN SAMPLE rent", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.expect("expense", /zelle/i, 1025, 3, { mayAsk: true });
    home.monthly("checking", 27, (back) => 61 + 12 * (back % 3), "GAS CO NORTHERN AUTOPAY", "Northern Gas", "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY", "RENT_AND_UTILITIES", { from: 1 }); home.expect("expense", /northern/i, null, 27);
    for (const day of ["2026-09-15", "2026-06-15", "2026-04-15", "2026-01-15"]) home.line("checking", day, 1100, "IRS USATAXPYMT QTRLY", null, "GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT", "GENERAL_SERVICES");
    home.expect("expense", /irs|tax/i, 1100, 15, { months: [1, 4, 6, 9], mayAsk: true });
    home.payCard("card", 24, (back) => 388.8 + back * 4);
    home.everydayLife("card");
  }, { seed: 67 }),
  household("unseen-retiree", ["checking", "savings", "card"], (home) => {
    home.monthly("checking", 14, -2105, "SSA TREAS 310 XXSOC SEC", "Social Security", "INCOME_RETIREMENT_PENSION", "income", { months: 14 });
    home.monthly("checking", 1, -890.4, "TEACHERS RETIREMENT PENSION", null, "INCOME_RETIREMENT_PENSION", "income", { months: 14 });
    home.pay = { frequency: "monthly", amount: 2105, monthDay: 14 }; home.otherPay.push({ frequency: "monthly", amount: 890.4, monthDay: 1 });
    home.monthly("checking", 21, 185, "MEDICARE SUPPLEMENT INS", "Medicare Supplement", "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES", { from: 1 }); home.expect("expense", /medicare/i, 185, 21);
    home.monthly("checking", 11, (back) => 120 + 30 * (back % 5), "RURAL ELECTRIC COOP", "Rural Electric", "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY", "RENT_AND_UTILITIES"); home.expect("expense", /rural/i, null, 11);
    for (const back of [0, 12]) home.line("checking", monthsBack(back, 5), 1640, "COUNTY TAX OFFICE PROPERTY TAX", null, "GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT", "GENERAL_SERVICES"); home.expect("expense", /county|tax/i, 1640, 5, { months: [10], mayAsk: true });
    home.monthly("checking", 9, 64, "MAIN STREET BRIDGE CLUB LUNCH", "Bridge Club", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK");
    home.payCard("card", 18, (back) => 255.3 + back * 2);
    home.everydayLife("card");
  }, { seed: 71 }),
  household("unseen-newlyweds", ["checking", "card", "card2"], (home) => {
    for (let back = 0; back < 9; back++) for (const day of [5, 20]) home.line("checking", monthsBack(back, day), -1995.25, "TIDEWATER ARCHITECTS PAYROLL", null, "INCOME_WAGES", "income");
    home.everyDays("checking", "2026-10-09", 14, 13, -1420, "PINECREST VET CLINIC PAYROLL", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "semimonthly", amount: 1995.25, days: [5, 20] }; home.otherPay.push({ frequency: "biweekly", amount: 1420, weekday: "Friday" });
    home.monthly("checking", 1, 1890, "AVALON HOMES RENT", "Avalon Homes", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /avalon/i, 1890, 1);
    home.monthly("card", 13, 19.99, "YOUTUBE PREMIUM", "YouTube", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /youtube/i, 19.99, 13);
    home.monthly("card2", 13, 19.99, "HBO MAX", "Max", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /max/i, 19.99, 13);
    home.monthly("card", 28, 36.5, "LEMONADE INSURANCE", "Lemonade", "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES", { from: 1 }); home.expect("expense", /lemonade/i, 36.5, 28);
    home.monthly("card", 10, 30, "PARKING METER CITY", "City Parking", "TRANSPORTATION_PARKING", "TRANSPORTATION"); home.maybe.push(/parking/i); // a permit or a habit: only the person knows
    home.line("card", "2026-09-05", 412, "HOTEL MIRAMAR LISBOA", "Hotel Miramar", "TRAVEL_LODGING", "TRAVEL");
    home.line("card", "2026-09-28", -45.2, "ZARA RETURN 1120", "Zara", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", "GENERAL_MERCHANDISE");
    home.payCard("card", 23, (back) => 900.5 + back * 7); home.payCard("card2", 12, (back) => 120.5 + back);
    home.everydayLife("card");
  }, { seed: 73 }),
  household("unseen-no-categories", ["checking", "card"], (home) => {
    home.everyDays("checking", "2026-10-16", 7, 26, -1010, "WESTFIELD PLUMBING PAYROLL", null, "", "income");
    home.pay = { frequency: "weekly", amount: 1010, weekday: "Friday" };
    home.monthly("checking", 1, 1275, "SUNSET VILLAGE APARTMENTS", null, "", "RENT_AND_UTILITIES"); home.expect("expense", /sunset/i, 1275, 1);
    home.monthly("checking", 18, 82.4, "SPECTRUM INTERNET", null, "", "RENT_AND_UTILITIES"); home.expect("expense", /spectrum/i, 82.4, 18);
    home.monthly("card", 7, 13.99, "PEACOCK TV PREMIUM", null, "", "ENTERTAINMENT"); home.expect("subscription", /peacock/i, 13.99, 7);
    home.line("card", "2026-10-02", 74.2, "ALDI 77012", null, "", "GROCERIES"); home.line("card", "2026-10-03", 23.1, "CHIPOTLE 1882", null, "", "FOOD_AND_DRINK"); home.line("card", "2026-10-04", 44, "EXXONMOBIL 4412", null, "", "TRANSPORTATION");
    home.line("card", "2026-10-05", 130, "DELTA AIR LINES 0062", null, "", "TRAVEL"); home.line("card", "2026-10-06", 57.9, "HOME DEPOT 0544", null, "", "GENERAL_MERCHANDISE"); home.line("card", "2026-10-08", 29, "SUPERCUTS 1190", null, "", "PERSONAL_CARE");
    home.line("card", "2026-10-09", 35, "FAMILY DENTAL CARE", null, "", "MEDICAL"); home.line("card", "2026-10-10", 16.8, "REGAL CINEMAS 0881", null, "", "ENTERTAINMENT"); home.line("card", "2026-10-11", 21, "ZQX 0012 LLC", null, "", "OTHER");
    home.payCard("card", 25, (back) => 301 + back, "checking", 6);
  }, { seed: 79 }),
];

module.exports = { household, practice, unseen, TODAY };
