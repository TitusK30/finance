// Endless made-up households: random pay, bills, shops, prices that change, days that slip and lines without a category.
// The store names are invented, so nothing here is on any list in the app. Same seed, same household.
const { household } = require("./bank-corpus.js");
const PAYERS = ["QUILLON FREIGHT PAYROLL", "ABERNATHY LABS DIR DEP", "OSTERLY SCHOOLS PAYROLL PPD", "VANTA MILLWORK DIRECT DEP", "HOLLIS AND RYE SALARY"];
const RENTS = [["TANGLEWOOD FLATS WEB PMT", "Tanglewood Flats"], ["DORMER HALL RESIDENCES", "Dormer Hall"], ["KESTREL PLACE RENT", "Kestrel Place"]];
const UTILITIES = [["VALE ELECTRIC AUTOPAY", "Vale Electric", "GAS_AND_ELECTRICITY"], ["PINE BASIN WATER DIST", "Pine Basin Water", "WATER"], ["CLEARFIBER BROADBAND", "Clearfiber", "INTERNET_AND_CABLE"], ["NIMBUS CELLULAR BILL", "Nimbus Cellular", "TELEPHONE"], ["CURBSIDE WASTE CO", "Curbside Waste", "SEWAGE_AND_WASTE_MANAGEMENT"]];
const PLANS = [["REELBOX.TV", "Reelbox", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"], ["TUNEWELL MUSIC", "Tunewell", "ENTERTAINMENT_MUSIC_AND_AUDIO", "ENTERTAINMENT"], ["IRONYARD GYM DUES", "Ironyard Gym", "PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS", "PERSONAL_CARE"], ["SKETCHPAD PRO PLAN", "Sketchpad", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"], ["STORYVAULT DIGITAL", "Storyvault", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"]];
const PRICES = [4.99, 7.99, 9.99, 11.99, 12.99, 15.49, 19.99, 24.99, 34.5, 45];

function randomHousehold(seed) {
  return household("random-" + seed, ["checking", "savings", "card"], (home) => {
    for (let warmUp = 0; warmUp < 5; warmUp++) home.random();
    const pick = (list) => list[Math.floor(home.random() * list.length)];
    const between = (low, high) => Math.round((low + home.random() * (high - low)) * 100) / 100;
    const day = () => 1 + Math.floor(home.random() * 28);
    const noCategory = (category) => (home.random() < 0.1 ? "" : category);
    // Pay: some checks come a day early (a holiday), some have overtime.
    const payer = pick(PAYERS), amount = between(700, 4200), hasOvertime = home.random() < 0.3;
    const checkAmount = () => -(hasOvertime && home.random() < 0.3 ? amount * between(1.05, 1.3) : amount);
    const frequency = pick(["weekly", "biweekly", "semimonthly", "monthly"]);
    const early = (dateText) => (home.random() < 0.07 ? new Date(Date.parse(dateText) - 86400000).toISOString().slice(0, 10) : dateText);
    const wagesCategory = noCategory("INCOME_WAGES");
    if (frequency === "weekly" || frequency === "biweekly") {
      const gap = frequency === "weekly" ? 7 : 14, last = pick(["2026-10-14", "2026-10-15", "2026-10-16"]);
      for (let turn = 0; turn * gap < 200; turn++) home.line("checking", early(new Date(Date.parse(last) - turn * gap * 86400000).toISOString().slice(0, 10)), checkAmount(), payer, null, wagesCategory, "income");
      home.pay = { frequency, amount, weekday: { "2026-10-14": "Wednesday", "2026-10-15": "Thursday", "2026-10-16": "Friday" }[last] };
    } else {
      const days = frequency === "monthly" ? [pick([1, 15, 28])] : pick([[1, 15], [15, 31], [7, 22]]);
      for (const payday of days) home.monthly("checking", payday, checkAmount, payer, null, wagesCategory, "income", { months: 9 });
      home.pay = frequency === "monthly" ? { frequency, amount, monthDay: days[0] } : { frequency, amount, days };
    }
    if (hasOvertime) home.pay.amount = null; // the usual check moves; the schedule is what counts
    // Rent and utilities.
    const [rentText, rentName] = pick(RENTS), rent = between(700, 2600), rentDay = 1 + Math.floor(home.random() * 5);
    home.monthly("checking", rentDay, rent, rentText, rentName, "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES", { wobble: 2 }); home.expect("expense", new RegExp(rentName, "i"), rent, rentDay + 1);
    for (const [text, name, detail] of UTILITIES.filter(() => home.random() < 0.55)) {
      const base = between(30, 160), moves = /ELECTRICITY|WATER/.test(detail), dueDay = day(), account = home.random() < 0.5 ? "checking" : "card";
      home.monthly(account, dueDay, (back) => (moves ? base * (1 + 0.35 * Math.sin(back + seed)) : base), text, name, "RENT_AND_UTILITIES_" + detail, "RENT_AND_UTILITIES", { wobble: 2 });
      home.expect("expense", new RegExp(name, "i"), moves ? null : base, Math.min(dueDay + 1, 30));
    }
    // Plans on a card, some with a price rise.
    for (const [text, name, category, right] of PLANS.filter(() => home.random() < 0.5)) {
      const price = pick(PRICES), rose = home.random() < 0.25 ? 3 : 99, dueDay = day();
      home.monthly("card", dueDay, (back) => (back >= rose ? price - 2 : price), text, name, category, right, { from: dueDay > 20 ? 1 : 0 });
      home.expect("subscription", new RegExp(name, "i"), price, dueDay, { mayAsk: /OTHER/.test(category) });
    }
    if (home.random() < 0.4) { const car = between(210, 640), dueDay = day(); home.monthly("checking", dueDay, car, "WHEELHOUSE CREDIT AUTO LOAN", "Wheelhouse Credit", "LOAN_PAYMENTS_CAR_PAYMENT", "loan"); home.expect("expense", /wheelhouse/i, car, dueDay); home.loans.push({ kind: "car", payment: car, rate: null }); }
    if (home.random() < 0.4) { const premium = between(300, 900); for (const back of [3, 9, 15]) home.line("checking", new Date(Date.UTC(2026, 9 - back, 12)).toISOString().slice(0, 10), premium, "HEARTHSTONE MUTUAL INS", "Hearthstone Mutual", "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES"); home.expect("expense", /hearthstone/i, premium, 12, { months: [1, 7] }); }
    if (home.random() < 0.6) { const move = between(50, 600), moveDay = day(); home.monthly("checking", moveDay, move, "ONLINE TRANSFER TO SAVINGS 1001", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.monthly("savings", moveDay, -move, "ONLINE TRANSFER FROM CHECKING", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer", { wobble: 1 }); }
    // Habits that look like bills: the same lunch, the same shop.
    if (home.random() < 0.5) home.everyDays("card", "2026-10-18", 7, 26, between(9, 16), "NOODLE BARN 114", "Noodle Barn", "FOOD_AND_DRINK_RESTAURANT", "FOOD_AND_DRINK");
    home.payCard("card", day(), (back) => 300 + back * 11.3 + seed % 50);
    home.everydayLife("card", 200);
  }, { seed: seed + 100 });
}
module.exports = { randomHousehold };
if (require.main === module) (async () => {
  const { scoreAll } = require("./bank-score.js");
  const count = Number(process.argv[2]) || 200, reading = process.argv.includes("old") ? 1 : 2;
  const total = await scoreAll(Array.from({ length: count }, (_, seed) => randomHousehold(seed)), reading);
  const kinds = {};
  for (const misses of Object.values(total.byHome)) for (const miss of misses) { const kind = miss.replace(/[\d.]+/g, "#").slice(0, 110); kinds[kind] = (kinds[kind] || 0) + 1; }
  for (const [kind, times] of Object.entries(kinds).sort((first, second) => second[1] - first[1]).slice(0, 40)) console.log(times + "x", kind);
  console.log(`${count} random households, reading ${reading}: charges ${total.chargesRight} of ${total.charges}, facts ${total.factsRight} of ${total.facts}, questions asked ${total.asked}`);
})();
