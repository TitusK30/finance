// A second held-back set, written after the logic was finished and scored before anything was changed for it
// (the first score is in docs/SETUP-REDESIGN.md). Harder on purpose: bank quirks, wrong or missing categories, uneven pay.
const { household } = require("./bank-corpus.js");
const dayBefore = (dateText, days) => new Date(Date.parse(dateText) - days * 86400000).toISOString().slice(0, 10);
const monthDate = (back, day) => new Date(Date.UTC(2026, 9 - back, day)).toISOString().slice(0, 10);

const late = [
  household("late-commission", ["checking", "card"], (home) => { // base pay on the 1st and 15th, moved to Friday when it falls on a weekend; commission on top
    for (let back = 0; back < 8; back++) for (const day of [1, 15]) {
      const weekday = new Date(monthDate(back, day)).getUTCDay();
      home.line("checking", dayBefore(monthDate(back, day), weekday === 0 ? 2 : weekday === 6 ? 1 : 0), -(1750 + (day === 15 ? 300 + home.random() * 900 : 0)), "GUSTO PAY 881223 DES:NET", "Gusto", "INCOME_WAGES", "income");
    }
    home.pay = { frequency: "semimonthly", amount: null, days: [1, 15] };
    home.monthly("checking", 3, 1525, "YARDI SERVICE CHG WEB PMTS", "Yardi", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /yardi/i, 1525, 3);
    home.monthly("card", 11, 9.99, "UBER *ONE MEMBERSHIP", "Uber One", "TRANSPORTATION_TAXIS_AND_RIDE_SHARES", "TRANSPORTATION"); home.expect("subscription", /uber/i, 9.99, 11);
    home.monthly("card", 24, 12.99, "GOOGLE *YouTubePremium", "YouTube Premium", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT", { from: 1 }); home.expect("subscription", /youtube/i, 12.99, 24);
    home.monthly("card", 6, 1.99, "APPLE.COM/BILL ICLOUD", "Apple", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("subscription", /apple|icloud/i, 1.99, 6);
    home.payCard("card", 19, (back) => 611.2 + back * 7);
    home.everydayLife("card");
  }, { seed: 211 }),
  household("late-parents", ["checking", "savings", "card"], (home) => { // child support in, weekly daycare, every-other-week car loan, HOA every quarter
    home.everyDays("checking", "2026-10-09", 14, 14, -2210.44, "ADP TX/FINCL SVC DES:ADP", "ADP", "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2210.44, weekday: "Friday" };
    home.monthly("checking", 5, -420, "STATE DISBURSEMENT UNIT CHILD SUPPORT", null, "INCOME_OTHER_INCOME", "income");
    home.everyDays("checking", "2026-10-19", 7, 28, 215, "SUNNY PATCH EARLY LEARNING", "Sunny Patch", "GENERAL_SERVICES_CHILDCARE", "GENERAL_SERVICES"); home.expect("expense", /sunny patch/i, 215, null, { every: 7 });
    home.monthly("checking", 1, 1990.5, "MR COOPER PAYMENT", "Mr. Cooper", "LOAN_PAYMENTS_MORTGAGE_PAYMENT", "loan"); home.expect("expense", /cooper/i, 1990.5, 1); home.loans.push({ kind: "mortgage", payment: 1990.5, rate: null });
    for (const back of [0, 3, 6, 9]) home.line("checking", monthDate(back, 8), 285, "BRIARWOOD HOA ASSESSMENT", "Briarwood HOA", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("expense", /briarwood/i, 285, 8, { months: [1, 4, 7, 10], mayAsk: true });
    home.monthly("card", 17, 14.95, "YMCA OF ANYTOWN", "YMCA", "PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS", "PERSONAL_CARE"); home.expect("subscription", /ymca/i, 14.95, 17);
    home.monthly("checking", 28, 100, "529 PLAN CONTRIBUTION", null, "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "transfer", { from: 1 });
    home.payCard("card", 7, (back) => 1033 + back * 11); home.everydayLife("card");
  }, { seed: 223 }),
  household("late-new-job", ["checking", "card"], (home) => { // changed employer in July: twice a month before, every other week now
    for (let back = 3; back < 9; back++) { home.line("checking", monthDate(back, 15), -1500, "OLDCO INC PAYROLL", "Oldco", "INCOME_WAGES", "income"); home.line("checking", monthDate(back, 1), -1500, "OLDCO INC PAYROLL", "Oldco", "INCOME_WAGES", "income"); }
    home.everyDays("checking", "2026-10-15", 14, 6, -1922.37, "NEWCO HOLDINGS DIRECT DEPOSIT", "Newco", "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 1922.37, weekday: "Thursday" };
    home.monthly("checking", 1, 1100, "OLD STREET LOFTS RENT", "Old Street Lofts", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES", { from: 3, months: 9 }); // moved out in July
    home.monthly("checking", 1, 1395, "NEW RIVER APTS WEB PMT", "New River Apts", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES", { months: 3 }); home.expect("expense", /new river/i, 1395, 1);
    home.monthly("card", 14, 42.1, "MINT MOBILE", "Mint Mobile", "RENT_AND_UTILITIES_TELEPHONE", "RENT_AND_UTILITIES"); home.expect("expense", /mint/i, 42.1, 14);
    home.line("card", "2026-10-02", 42.1, "WHATABURGER 1100", "Whataburger", "FOOD_AND_DRINK_FAST_FOOD", "FOOD_AND_DRINK"); // the same amount as the phone, by chance
    home.payCard("card", 21, (back) => 380.4 + back); home.everydayLife("card");
  }, { seed: 227 }),
  household("late-pay-later", ["checking", "card"], (home) => { // installments that end, a weekly meal box, a refunded plan, a price in another currency
    home.everyDays("checking", "2026-10-16", 7, 26, (turn) => -(610 + (turn % 5) * 37), "TEMPSTAFF WEEKLY PAY DIRECT DEP", null, "INCOME_WAGES", "income");
    home.pay = { frequency: "weekly", amount: null, weekday: "Friday" };
    home.everyDays("card", "2026-10-12", 14, 4, 37.5, "KLARNA* SHOE STORE", "Klarna", "LOAN_PAYMENTS_OTHER_PAYMENT", "loan"); home.maybe.push(/klarna/i);
    home.everyDays("card", "2026-10-14", 7, 16, 71.92, "HELLOFRESH 646-846-3663", "HelloFresh", "FOOD_AND_DRINK_GROCERIES", "GROCERIES"); home.expect("subscription", /hellofresh/i, 71.92, null, { every: 7 });
    home.monthly("card", 19, (back) => 8.7 + (back % 3) * 0.21, "NOTELY.APP BERLIN DE", "Notely", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.expect("subscription", /notely/i, null, 19, { mayAsk: true });
    home.line("card", "2026-09-04", 59.99, "PIXEL EDITOR ANNUAL PLAN", "Pixel Editor", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES"); home.line("card", "2026-09-09", -59.99, "PIXEL EDITOR REFUND", "Pixel Editor", "GENERAL_SERVICES_OTHER_GENERAL_SERVICES", "GENERAL_SERVICES");
    home.monthly("checking", 2, 480, "ROOM RENT ZELLE TO CASEY SAMPLE", null, "TRANSFER_OUT_ACCOUNT_TRANSFER", "transfer"); home.expect("expense", /zelle|room|casey/i, 480, 2, { mayAsk: true });
    home.payCard("card", 12, (back) => 290 + back * 3); home.everydayLife("card");
  }, { seed: 229 }),
  household("late-couple-peers", ["checking", "savings", "card"], (home) => { // a friend pays half the rent every month: that is not a paycheck
    home.everyDays("checking", "2026-10-15", 14, 13, -2050, "CITY OF ANYTOWN PAYROLL", "City of Anytown", "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2050, weekday: "Thursday" };
    home.monthly("checking", 1, -700, "Zelle payment from MORGAN SAMPLE", null, "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.monthly("checking", 12, -260, "VENMO CASHOUT", "Venmo", "TRANSFER_IN_ACCOUNT_TRANSFER", "transfer");
    home.monthly("checking", 3, 1400, "PAYLEASE.COM WEB PMTS", "PayLease", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /paylease/i, 1400, 3);
    home.monthly("card", 15, 65, "EVERGREEN STORAGE UNIT 114", "Evergreen Storage", "GENERAL_SERVICES_STORAGE", "GENERAL_SERVICES"); home.expect("expense", /evergreen/i, 65, 15);
    home.monthly("checking", 20, 38.5, "LEMONADE INSURANCE", "Lemonade", "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES"); home.expect("expense", /lemonade/i, 38.5, 20);
    for (const back of [2, 14]) home.line("card", monthDate(back, 6), 120, "EXAMPLE WAREHOUSE MEMBERSHIP RENEWAL", "Example Warehouse", "GENERAL_MERCHANDISE_SUPERSTORES", "GENERAL_MERCHANDISE"); home.expect("subscription", /warehouse/i, 120, 6, { months: [8] });
    home.line("checking", "2026-10-05", -83.2, "MOBILE CHECK DEPOSIT", null, "TRANSFER_IN_DEPOSIT", "transfer");
    home.line("checking", "2026-08-19", -500, "CASH DEPOSIT BRANCH 11", null, "TRANSFER_IN_DEPOSIT", "transfer");
    home.payCard("card", 25, (back) => 905 + back * 4); home.everydayLife("card");
  }, { seed: 233 }),
  household("late-bank-tells-little", ["checking", "card"], (home) => { // a small credit union: no store names and no categories at all
    home.everyDays("checking", "2026-10-16", 14, 12, -1310.8, "DEPOSIT ACH MAPLE VALLEY ISD TYPE: SALARY", null, "", "income");
    home.pay = { frequency: "biweekly", amount: 1310.8, weekday: "Friday" };
    home.monthly("checking", 10, 402.11, "WITHDRAWAL ACH CAPITAL AUTO TYPE: LOAN PMT", null, "", "loan"); home.expect("expense", /capital|auto/i, 402.11, 10); home.loans.push({ kind: "car", payment: 402.11, rate: null });
    home.monthly("checking", 4, 850, "WITHDRAWAL ACH CEDAR POINT TOWNHOMES", null, "", "RENT_AND_UTILITIES"); home.expect("expense", /cedar/i, 850, 4);
    home.monthly("card", 8, 16.99, "MAX.COM HELP NY", null, "", "ENTERTAINMENT"); home.expect("subscription", /max/i, 16.99, 8, { mayAsk: true });
    for (const [date, text, amount, right] of [["2026-10-03", "TRADER JOES #221", 64.2, "GROCERIES"], ["2026-10-04", "PANDA EXPRESS 1182", 13.4, "FOOD_AND_DRINK"], ["2026-10-06", "LYFT *RIDE SUN 4PM", 18.8, "TRANSPORTATION"], ["2026-10-07", "WALGREENS 9912", 11.2, "MEDICAL"], ["2026-10-08", "AIRBNB HMXK2", 310, "TRAVEL"], ["2026-10-09", "ACE HARDWARE 212", 27, "GENERAL_MERCHANDISE"], ["2026-10-10", "PETSMART 0342", 48, "GENERAL_MERCHANDISE"], ["2026-10-11", "WINGSTOP 551", 21, "FOOD_AND_DRINK"], ["2026-10-12", "JIFFY LUBE 77", 79, "TRANSPORTATION"], ["2026-10-13", "BATH AND BODY WORKS", 31, "GENERAL_MERCHANDISE"], ["2026-10-14", "HAIRCUTS BY JO", 28, "PERSONAL_CARE"], ["2026-10-15", "WENDY'S 8821", 9.4, "FOOD_AND_DRINK"], ["2026-10-02", "JOE'S CRAB SHACK", 52, "FOOD_AND_DRINK"], ["2026-10-01", "BUC-EE'S #44", 41, "TRANSPORTATION"]]) home.line("card", date, amount, text, null, "", right);
    home.payCard("card", 16, (back) => 199 + back);
  }, { seed: 239 }),
  household("late-unemployed", ["checking", "card"], (home) => { // benefits every week, a bill that changes day, a plan that was cancelled
    home.everyDays("checking", "2026-10-14", 7, 12, -389, "STATE UI BENEFITS PAYMENT", null, "INCOME_UNEMPLOYMENT", "income");
    home.pay = { frequency: "weekly", amount: 389, weekday: "Wednesday" };
    home.monthly("checking", 11, (back) => 96 + 41 * Math.cos(back), "CONSUMERS ENERGY EPAY", "Consumers Energy", "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY", "RENT_AND_UTILITIES", { wobble: 6 }); home.expect("expense", /consumers/i, null, 14);
    home.monthly("card", 2, 21.99, "STREAMBOX ULTRA", "Streambox", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT", { from: 3 }); // stopped in July
    home.everyDays("checking", "2026-10-18", 15, 6, 60, "ATM WITHDRAWAL BRANCH", null, "TRANSFER_OUT_WITHDRAWAL", "transfer");
    home.payCard("card", 23, (back) => 80 + back * 2); home.everydayLife("card");
  }, { seed: 241 }),
  household("late-two-homes", ["checking", "checking2", "savings", "card", "card2"], (home) => { // pay split in two checking accounts, bills from both
    home.everyDays("checking", "2026-10-16", 14, 13, -2600, "VERTEX DYNAMICS PAYROLL", "Vertex Dynamics", "INCOME_WAGES", "income");
    home.everyDays("checking2", "2026-10-16", 14, 13, -900, "VERTEX DYNAMICS PAYROLL", "Vertex Dynamics", "INCOME_WAGES", "income");
    home.pay = { frequency: "biweekly", amount: 2600, weekday: "Friday", split: 900 };
    home.monthly("checking2", 5, 640, "COLLEGE HOUSING OFFICE RENT", "College Housing", "RENT_AND_UTILITIES_RENT", "RENT_AND_UTILITIES"); home.expect("expense", /college/i, 640, 5);
    home.monthly("checking", 1, 1780, "FREEDOM MTG PYMT", "Freedom Mortgage", "LOAN_PAYMENTS_MORTGAGE_PAYMENT", "loan"); home.expect("expense", /freedom/i, 1780, 1); home.loans.push({ kind: "mortgage", payment: 1780, rate: null });
    home.monthly("card", 9, 15.49, "NETFLIX.COM", "Netflix", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /netflix/i, 15.49, 9);
    home.monthly("card2", 9, 15.49, "NETFLIX.COM", "Netflix", "ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT"); home.expect("subscription", /netflix/i, 15.49, 9); // two plans, two cards
    home.payCard("card", 13, (back) => 702 + back * 3); home.payCard("card2", 14, (back) => 151 + back * 3); home.everydayLife("card");
  }, { seed: 251 }),
];
// The last set: written once the logic was frozen and scored exactly once. The logic was not changed for its misses.
const md = monthDate;
const blind=[
 household("b1-teacher",["checking","savings","card"],h=>{h.monthly("checking",25,-4120.55,"FULTON COUNTY SCHOOLS DIR DEP","Fulton County Schools","INCOME_WAGES","income",{from:1,months:11});h.pay={frequency:"monthly",amount:4120.55,monthDay:25};
  h.monthly("checking",1,1330,"INVITATION HOMES RESIDENT","Invitation Homes","RENT_AND_UTILITIES_RENT","RENT_AND_UTILITIES");h.expect("expense",/invitation/i,1330,1);
  h.monthly("checking",16,b=>61+17*(b%3),"GEORGIA NATURAL GAS","Georgia Natural Gas","RENT_AND_UTILITIES_GAS_AND_ELECTRICITY","RENT_AND_UTILITIES",{wobble:3});h.expect("expense",/natural/i,null,17);
  h.monthly("checking",12,199.12,"AES STUDENT LN SERV","AES","LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT","loan");h.expect("expense",/aes/i,199.12,12);h.loans.push({kind:"other",payment:199.12,rate:null});
  h.monthly("card",3,17,"PATREON* MEMBERSHIP","Patreon","ENTERTAINMENT_OTHER_ENTERTAINMENT","ENTERTAINMENT");h.expect("subscription",/patreon/i,17,3);
  h.monthly("card",20,59,"PURE BARRE STUDIO","Pure Barre","PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS","PERSONAL_CARE");h.expect("subscription",/barre/i,59,20);
  h.line("card","2026-10-04",35,"TEACHERS PAY TEACHERS","Teachers Pay Teachers","GENERAL_MERCHANDISE_ONLINE_MARKETPLACES","GENERAL_MERCHANDISE");
  h.monthly("checking",26,400,"Transfer to Savings ...1001",null,"TRANSFER_OUT_ACCOUNT_TRANSFER","transfer",{from:1});h.monthly("savings",26,-400,"Transfer from Checking ...1000",null,"TRANSFER_IN_ACCOUNT_TRANSFER","transfer",{from:1});
  h.payCard("card",18,b=>700+b*9);h.everydayLife("card");},{seed:307}),
 household("b2-server",["checking"],h=>{h.everyDays("checking","2026-10-15",14,13,t=>-(402+((t*53)%140)),"BISTRO GROUP LLC PAYROLL","Bistro Group","INCOME_WAGES","income");h.pay={frequency:"biweekly",amount:null,weekday:"Thursday"};
  for(let b=1;b<190;b+=4)h.line("checking",new Date(Date.parse("2026-10-20")-b*864e5).toISOString().slice(0,10),-(60+(b*37)%90),"ATM CASH DEPOSIT 5TH AVE",null,"TRANSFER_IN_DEPOSIT","transfer");
  h.monthly("checking",3,475,"CASH APP*DANA SAMPLE",null,"TRANSFER_OUT_ACCOUNT_TRANSFER","transfer");h.expect("expense",/cash|dana/i,475,3,{mayAsk:true});
  h.everyDays("checking","2026-10-13",14,11,118.4,"PROGRESSIVE LEASING","Progressive Leasing","LOAN_PAYMENTS_OTHER_PAYMENT","loan");h.expect("expense",/progressive/i,118.4,null,{every:14});h.loans.push({kind:"other",payment:257.4,rate:null});
  h.monthly("checking",22,30,"VISIBLE SERVICE LLC","Visible","RENT_AND_UTILITIES_TELEPHONE","RENT_AND_UTILITIES");h.expect("expense",/visible/i,30,22);
  h.line("checking","2026-09-30",35,"OVERDRAFT ITEM FEE",null,"BANK_FEES_OVERDRAFT_FEES","BANK_FEES");h.everydayLife("checking");},{seed:311}),
 household("b3-couple",["checking","card","card2","auto"],h=>{for(let b=0;b<8;b++)for(const d of[10,25])h.line("checking",md(b,d),-3010,"NORTHWIND TRADERS PAYROLL","Northwind Traders","INCOME_WAGES","income");h.pay={frequency:"semimonthly",amount:3010,days:[10,25]};
  h.everyDays("checking","2026-10-16",7,26,-655,"HOME HEALTH AIDES INC PAYROLL","Home Health Aides","INCOME_WAGES","income");h.otherPay.push({frequency:"weekly",amount:655,weekday:"Friday"});
  h.monthly("checking",15,533.9,"HONDA FIN SVCS PMT","Honda Financial Services","LOAN_PAYMENTS_CAR_PAYMENT","loan");h.expect("expense",/honda/i,533.9,15);h.loans.push({kind:"car",payment:533.9,rate:null});
  h.monthly("checking",1,2075,"QUORUM RESIDENTIAL","Quorum Residential","RENT_AND_UTILITIES_RENT","RENT_AND_UTILITIES");h.expect("expense",/quorum/i,2075,1);
  h.monthly("card",5,b=>b<4?13.99:11.99,"PARAMOUNT+","Paramount+","ENTERTAINMENT_TV_AND_MOVIES","ENTERTAINMENT");h.expect("subscription",/paramount/i,13.99,5);
  h.monthly("card2",28,7.99,"DROPBOX*8821","Dropbox","GENERAL_SERVICES_OTHER_GENERAL_SERVICES","GENERAL_SERVICES",{from:1});h.expect("subscription",/dropbox/i,7.99,28);
  for(const b of[5,17])h.line("checking",md(b,14),1212,"NATIONWIDE HOMEOWNERS","Nationwide","GENERAL_SERVICES_INSURANCE","GENERAL_SERVICES");h.expect("expense",/nationwide/i,1212,14,{months:[5]});
  h.line("card","2026-09-14",220,"SOUTHWES 5262","Southwest Airlines","TRAVEL_FLIGHTS","TRAVEL");h.line("card","2026-09-20",-220,"SOUTHWES 5262","Southwest Airlines","TRAVEL_FLIGHTS","TRAVEL");
  h.payCard("card",8,b=>640+b);h.payCard("card2",9,b=>95+b);h.everydayLife("card");},{seed:313}),
 household("b4-rural-cu",["checking","card"],h=>{h.everyDays("checking","2026-10-16",7,24,-874.2,"ACH DEPOSIT RIDGE FEED CO PAYROLL",null,"","income");h.pay={frequency:"weekly",amount:874.2,weekday:"Friday"};
  h.monthly("checking",6,691.4,"ACH WITHDRAWAL FARM BUREAU MORTGAGE",null,"","loan");h.expect("expense",/farm/i,691.4,6);h.loans.push({kind:"mortgage",payment:691.4,rate:null});
  h.monthly("checking",19,b=>120+30*Math.sin(b),"ACH WITHDRAWAL RIDGE RURAL ELECTRIC",null,"","RENT_AND_UTILITIES",{wobble:2});h.expect("expense",/electric|rural/i,null,20);
  h.monthly("card",9,22,"DUTCH VALLEY NEWSPAPER",null,"","OTHER");h.expect("subscription",/dutch/i,22,9,{mayAsk:true});
  for(const[d,t,a,r]of[["2026-10-02","TRACTOR SUPPLY 1120",61,"GENERAL_MERCHANDISE"],["2026-10-03","DAIRY QUEEN 4471",11,"FOOD_AND_DRINK"],["2026-10-05","CASEYS #2201",38,"TRANSPORTATION"],["2026-10-06","ORSCHELN FARM HOME",44,"GENERAL_MERCHANDISE"],["2026-10-07","COUNTY VET CLINIC",90,"MEDICAL"],["2026-10-08","PIGGLY WIGGLY 88",51,"GROCERIES"],["2026-10-09","EL RODEO MEXICAN",27,"FOOD_AND_DRINK"],["2026-10-10","NAPA AUTO PARTS",33,"TRANSPORTATION"],["2026-10-11","SUPER 8 MOTEL",72,"TRAVEL"]])h.line("card",d,a,t,null,"",r);
  h.payCard("card",24,b=>310+b);},{seed:317}),
];

module.exports = { late, blind };
