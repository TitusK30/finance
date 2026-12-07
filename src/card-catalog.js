// Card playbook: popular US rewards cards, what each earns per $1 by kind of purchase, and which of your cards to use
// for what. Pure math (no page code). Earning rates checked in November 2026; card terms change, so every number can be
// fixed in the app (match a card to a product, change what a point is worth, or pin a card to a kind of purchase).

// Kinds of purchase the playbook plans for, and which spending categories (from spending.js) feed each one.
const REWARD_KINDS = [
  { kind: "dining", name: "Dining and takeout", icon: "&#127869;&#65039;", categories: ["FOOD_AND_DRINK"] },
  { kind: "groceries", name: "Groceries", icon: "&#128722;", categories: ["GROCERIES"] },
  { kind: "gas", name: "Gas and getting around", icon: "&#9981;", categories: ["TRANSPORTATION"] },
  { kind: "transit", name: "Tolls and transit", icon: "&#128739;&#65039;", categories: ["TOLLS"] },
  { kind: "travel", name: "Travel (flights and hotels)", icon: "&#9992;&#65039;", categories: ["TRAVEL"] },
  { kind: "aa", name: "American Airlines flights", icon: "&#128747;", categories: [] },
  { kind: "streaming", name: "Streaming subscriptions", icon: "&#128250;", categories: [] },
  { kind: "amazon", name: "Amazon and online shopping", icon: "&#128230;", categories: ["AMAZON"] },
  { kind: "drugstores", name: "Drugstores and medical", icon: "&#128138;", categories: ["MEDICAL"] },
  { kind: "entertainment", name: "Entertainment", icon: "&#127915;", categories: ["ENTERTAINMENT"] },
  { kind: "other", name: "Everything else", icon: "&#128179;", categories: ["GENERAL_MERCHANDISE", "PERSONAL_CARE", "GENERAL_SERVICES", "RENT_AND_UTILITIES", "OTHER"] },
];

// Reward programs and a conservative cents-per-point value for each (transfer partners can be worth more).
const POINT_PROGRAMS = {
  cash: { name: "Cash back", cents: 1 },
  chase_ur: { name: "Chase Ultimate Rewards", cents: 1, centsWithPremium: 1.25 }, // 1.25 when a Sapphire card can pool them
  capital_one: { name: "Capital One miles", cents: 1 },
  amex_mr: { name: "Amex Membership Rewards", cents: 1 },
  citi_ty: { name: "Citi ThankYou points", cents: 1 },
  aa: { name: "American AAdvantage miles", cents: 1.4 },
  bilt: { name: "Bilt points", cents: 1.25 },
  wells_fargo: { name: "Wells Fargo Rewards", cents: 1 },
  delta: { name: "Delta SkyMiles", cents: 1.1 },
  united: { name: "United MileagePlus", cents: 1.2 },
};

// Points (or %) per $1. Anything not listed earns "other". perks: why a card is worth using for a kind beyond its points.
const CARD_CATALOG = [
  { id: "chase_sapphire_preferred", name: "Chase Sapphire Preferred", match: ["sapphire preferred"], program: "chase_ur", premium: true, fee: 95,
    rates: { dining: 3, gas: 3, streaming: 3, travel: 2, other: 1 }, note: "3x online groceries only; 5x on Chase Travel" },
  { id: "chase_sapphire_reserve", name: "Chase Sapphire Reserve", match: ["sapphire reserve"], program: "chase_ur", premium: true, fee: 795,
    rates: { dining: 3, travel: 4, aa: 4, other: 1 }, note: "4x flights and hotels booked direct; 8x on Chase Travel" },
  { id: "chase_freedom_unlimited", name: "Chase Freedom Unlimited", match: ["freedom unlimited"], program: "chase_ur", fee: 0,
    rates: { dining: 3, drugstores: 3, other: 1.5 }, note: "5% on Chase Travel; points pool into a Sapphire card" },
  { id: "chase_freedom_flex", name: "Chase Freedom Flex", match: ["freedom flex"], program: "chase_ur", fee: 0,
    rates: { dining: 3, drugstores: 3, other: 1 }, note: "5% in quarterly categories you activate (not counted here)" },
  { id: "capital_one_venture_x", name: "Capital One Venture X", match: ["venture x"], program: "capital_one", fee: 395,
    rates: { other: 2 }, note: "10x hotels and cars, 5x flights through Capital One Travel" },
  { id: "capital_one_venture", name: "Capital One Venture", match: ["venture"], program: "capital_one", fee: 95, rates: { other: 2 } },
  { id: "capital_one_savor", name: "Capital One Savor", match: ["savor"], program: "cash", fee: 0,
    rates: { dining: 3, groceries: 3, streaming: 3, entertainment: 3, other: 1 }, note: "groceries excludes superstores like Walmart and Target" },
  { id: "capital_one_quicksilver", name: "Capital One Quicksilver", match: ["quicksilver"], program: "cash", fee: 0, rates: { other: 1.5 } },
  { id: "amex_gold", name: "American Express Gold", match: ["amex gold", "american express gold", "gold card"], program: "amex_mr", fee: 325,
    rates: { dining: 4, groceries: 4, travel: 3, aa: 3, other: 1 }, note: "4x groceries at US supermarkets up to $25k a year; 3x flights booked direct" },
  { id: "amex_platinum", name: "American Express Platinum", match: ["amex platinum", "american express platinum", "platinum card"], program: "amex_mr", fee: 895,
    rates: { travel: 5, aa: 5, other: 1 }, note: "5x flights booked direct and prepaid hotels on Amex Travel" },
  { id: "amex_blue_cash_preferred", name: "Amex Blue Cash Preferred", match: ["blue cash preferred"], program: "cash", fee: 95,
    rates: { groceries: 6, streaming: 6, gas: 3, transit: 3, other: 1 }, note: "6% at US supermarkets on up to $6,000 a year" },
  { id: "amex_blue_cash_everyday", name: "Amex Blue Cash Everyday", match: ["blue cash everyday"], program: "cash", fee: 0,
    rates: { groceries: 3, gas: 3, amazon: 3, other: 1 }, note: "3% categories up to $6,000 a year each" },
  { id: "citi_double_cash", name: "Citi Double Cash", match: ["double cash"], program: "citi_ty", fee: 0, rates: { other: 2 } },
  { id: "citi_strata_premier", name: "Citi Strata Premier", match: ["strata premier", "citi premier"], program: "citi_ty", fee: 95,
    rates: { dining: 3, groceries: 3, gas: 3, travel: 3, aa: 3, other: 1 }, note: "10x hotels, cars and attractions on Citi Travel" },
  { id: "citi_aadvantage_platinum", name: "Citi AAdvantage Platinum Select", match: ["aadvantage", "american airlines"], program: "aa", fee: 99,
    rates: { aa: 2, dining: 2, gas: 2, other: 1 }, perks: { aa: "free first checked bag and preferred boarding on American" },
    later: { from: "2027-01-24", rates: { transit: 2, streaming: 2 } },
    note: "from Jan 24, 2027: also 2x transit and streaming; fee goes to $150" },
  { id: "wells_fargo_active_cash", name: "Wells Fargo Active Cash", match: ["active cash"], program: "cash", fee: 0, rates: { other: 2 } },
  { id: "wells_fargo_autograph", name: "Wells Fargo Autograph", match: ["autograph"], program: "wells_fargo", fee: 0,
    rates: { dining: 3, travel: 3, aa: 3, gas: 3, transit: 3, streaming: 3, phone: 3, other: 1 }, note: "3x on phone plans too" },
  { id: "discover_it", name: "Discover it Cash Back", match: ["discover"], program: "cash", fee: 0,
    rates: { other: 1 }, note: "5% in quarterly categories you activate (not counted here)" },
  { id: "prime_visa", name: "Prime Visa (Amazon)", match: ["prime visa", "amazon"], program: "cash", fee: 0,
    rates: { amazon: 5, dining: 2, gas: 2, transit: 2, other: 1 }, note: "5% at Amazon and Whole Foods with Prime" },
  { id: "apple_card", name: "Apple Card", match: ["apple card", "apple"], program: "cash", fee: 0,
    rates: { apple: 3, other: 2 }, bill_other: 1, note: "3% at Apple (iCloud, App Store); 2% with Apple Pay; 1% on bills charged to the card number" },
  { id: "costco_anywhere", name: "Costco Anywhere Visa", match: ["costco"], program: "cash", fee: 0,
    rates: { gas: 4, dining: 3, travel: 3, aa: 3, other: 1 }, note: "5% gas at Costco; 2% at Costco" },
  { id: "bilt_obsidian", name: "Bilt Obsidian", match: ["bilt obsidian", "obsidian"], program: "bilt", fee: 95,
    rates: { dining: 3, travel: 2, aa: 2, rent: 1, other: 1 }, note: "3x on dining or groceries (your pick); dining assumed" },
  { id: "bilt_palladium", name: "Bilt Palladium", match: ["bilt palladium", "palladium"], program: "bilt", fee: 495, rates: { rent: 1, other: 2 } },
  { id: "bilt_blue", name: "Bilt Blue", match: ["bilt"], program: "bilt", fee: 0, rates: { rent: 1, other: 1 } },
  { id: "delta_gold", name: "Delta SkyMiles Gold Amex", match: ["delta"], program: "delta", fee: 150, rates: { dining: 2, groceries: 2, other: 1 } },
  { id: "united_explorer", name: "United Explorer", match: ["united"], program: "united", fee: 150, rates: { dining: 2, travel: 2, other: 1 } },
];

// Best catalog product for a card's name ("Chase Sapphire Preferred", "Venture X ...1234"); null when nothing fits.
function matchCatalogCard(displayName) {
  const name = String(displayName || "").toLowerCase();
  return CARD_CATALOG.find((product) => product.match.some((words) => name.includes(words))) || null;
}

// The product for one of your cards: the one you picked in the app (settings.card_products), else the name match.
function productForCard(settings, cardKey) {
  const picked = (settings.card_products || {})[cardKey];
  if (picked === "none") return null;
  return CARD_CATALOG.find((product) => product.id === picked) || matchCatalogCard((settings.credit_cards[cardKey] || {}).display_name);
}

// Cents one point is worth: your own value if you set one (settings.card_point_values), else the program default.
// Chase points are worth more when you also hold a Sapphire card, since they can be pooled into it.
function pointCents(settings, programId, holdsPremiumChaseCard) {
  const own = (settings.card_point_values || {})[programId];
  if (own > 0) return own;
  const program = POINT_PROGRAMS[programId] || POINT_PROGRAMS.cash;
  return holdsPremiumChaseCard && program.centsWithPremium ? program.centsWithPremium : program.cents;
}

// American Airlines flights are travel: a card without its own AA rate earns its travel rate there.
function rateFor(product, kind) {
  if (kind === "aa" && product.rates.aa === undefined) return product.rates.travel ?? product.rates.other ?? 1;
  return product.rates[kind] ?? product.rates.other ?? 1;
}

// The playbook: for each kind of purchase, your cards ranked by cents back per $1, and the one to use.
// monthlyAmounts = { kind: dollars a month } (from budgets or usual spending). Rules, in order:
//  1. a card you pinned to a kind is used for it (settings.card_playbook_pins);
//  2. a card with a perk for that kind wins it (the American Airlines card for AA flights: free bag, boarding);
//  3. otherwise the most cents back; cards within 0.05 cents of the best count as a tie, and a tie goes to the card with
//     the fewest jobs so far, so your cards share the work instead of one card doing everything.
function cardPlaybook(settings, monthlyAmounts = {}) {
  const cards = Object.keys(settings.credit_cards || {}).map((cardKey) => ({ cardKey, name: settings.credit_cards[cardKey].display_name, product: productForCard(settings, cardKey) })).filter((card) => card.product);
  const holdsPremiumChaseCard = cards.some((card) => card.product.program === "chase_ur" && card.product.premium);
  const pins = settings.card_playbook_pins || {};
  const jobs = Object.fromEntries(cards.map((card) => [card.cardKey, 0]));
  const kindsBySpend = [...REWARD_KINDS].sort((first, second) => (monthlyAmounts[second.kind] || 0) - (monthlyAmounts[first.kind] || 0));
  const rows = {};
  for (const rewardKind of kindsBySpend) {
    const amount = monthlyAmounts[rewardKind.kind] || 0;
    const ranked = cards.map((card) => {
      const rate = rateFor(card.product, rewardKind.kind);
      const cents = Math.round(rate * pointCents(settings, card.product.program, holdsPremiumChaseCard) * 100) / 100;
      return { cardKey: card.cardKey, name: card.name, productName: card.product.name, rate, centsPerDollar: cents, monthly: Math.round(amount * cents) / 100, perk: (card.product.perks || {})[rewardKind.kind] || null };
    }).sort((first, second) => second.centsPerDollar - first.centsPerDollar);
    if (!ranked.length) continue;
    const pinned = ranked.find((option) => option.cardKey === pins[rewardKind.kind]);
    const withPerk = ranked.find((option) => option.perk);
    const best = ranked[0].centsPerDollar;
    const tied = ranked.filter((option) => best - option.centsPerDollar <= 0.05).sort((first, second) => jobs[first.cardKey] - jobs[second.cardKey]);
    const chosen = pinned || withPerk || tied[0];
    const reason = pinned ? "pinned" : withPerk ? "perk" : tied.length > 1 ? "tie" : "best";
    if (amount > 0 || reason !== "best") jobs[chosen.cardKey]++;
    rows[rewardKind.kind] = { ...rewardKind, amount, ranked, chosen, reason, costVersusBest: Math.round((ranked[0].monthly - chosen.monthly) * 100) / 100 };
  }
  const orderedRows = REWARD_KINDS.map((rewardKind) => rows[rewardKind.kind]).filter(Boolean);
  return {
    rows: orderedRows,
    monthlyTotal: Math.round(orderedRows.reduce((sum, row) => sum + row.chosen.monthly, 0) * 100) / 100,
    cardsWithoutJob: cards.filter((card) => !orderedRows.some((row) => row.chosen.cardKey === card.cardKey)).map((card) => card.name),
    unmatchedCards: Object.keys(settings.credit_cards || {}).filter((cardKey) => !productForCard(settings, cardKey)),
  };
}

// Spread a monthly total over kinds of purchase in the same shares as baseAmounts (whole dollars). With no base to go by,
// it all goes to "everything else".
function scaleAmounts(baseAmounts, total) {
  const baseTotal = Object.values(baseAmounts).reduce((sum, amount) => sum + (amount || 0), 0);
  if (!(total >= 0)) return { ...baseAmounts };
  if (!(baseTotal > 0)) return { other: Math.round(total) };
  return Object.fromEntries(Object.entries(baseAmounts).map(([kind, amount]) => [kind, Math.round(((amount || 0) / baseTotal) * total)]));
}

// The playbook from each card's side: how much to put on it a month, what it earns back, and for which kinds.
function playbookByCard(plan, settings) {
  return Object.keys(settings.credit_cards || {}).map((cardKey) => {
    const rows = plan.rows.filter((row) => row.chosen.cardKey === cardKey);
    return { cardKey, name: settings.credit_cards[cardKey].display_name, product: productForCard(settings, cardKey), rows,
      monthlySpend: rows.reduce((sum, row) => sum + row.amount, 0), monthlyBack: Math.round(rows.reduce((sum, row) => sum + row.chosen.monthly, 0) * 100) / 100 };
  }).sort((first, second) => second.monthlySpend - first.monthlySpend);
}

// What the best single card would earn if it took every purchase (to show what splitting your cards adds).
function bestSingleCard(plan) {
  const totals = {};
  for (const row of plan.rows) for (const option of row.ranked) totals[option.cardKey] = (totals[option.cardKey] || 0) + option.monthly;
  const [cardKey, monthlyBack] = Object.entries(totals).sort((first, second) => second[1] - first[1])[0] || [null, 0];
  return { cardKey, monthlyBack: Math.round(monthlyBack * 100) / 100 };
}

// ---- Balancing points against credit utilization.
// How much a card's utilization hurts, for a card with a goal (both as a share of the limit, 0.09 = 9%). Gentle below
// the goal (so spending still spreads a little), steeper past the goal, and much steeper past 30% (scoring models
// treat high utilization on any one card as a risk). Measured in "limit dollars" so big and small cards compare fairly.
function utilizationStrain(spend, limit, goal) {
  if (!(limit > 0)) return 0;
  const share = spend / limit;
  const overGoal = Math.max(0, share - goal);
  const overThirty = Math.max(0, share - 0.3);
  return limit * (0.02 * share * share + 4 * overGoal * overGoal + 20 * overThirty * overThirty);
}

// Splits each kind of purchase across your cards to get the most out of both points and utilization.
// kinds: [{ kind, amount }]; cards: [{ cardKey, limit, goal (share), baseline (monthly charges already on it, like
// subscriptions), centsByKind: { kind: cents per $1 } }]; fixed: { kind: cardKey } for picks and perks that always win;
// weight: 0 = only points, 1 = only utilization, 0.5 = both count the same.
// How: points and strain are each put on a 0 to 1 scale (against an all-points plan), spending is handed out in $10 steps
// to whichever card adds the most to the score, then steps are swapped between cards (within a kind, and as pairs across
// two kinds) until no swap scores better. Strain grows faster the more a card carries, so this settles at the best mix.
function optimizeCardSpend({ kinds, cards, fixed = {}, weight = 0, step = 10 }) {
  const cardKeys = cards.map((card) => card.cardKey);
  const cardOf = Object.fromEntries(cards.map((card) => [card.cardKey, card]));
  const centsFor = (cardKey, kind) => (cardOf[cardKey].centsByKind[kind] ?? cardOf[cardKey].centsByKind.other ?? 0);
  const totalStrain = (spendByCard) => cards.reduce((sum, card) => sum + utilizationStrain(card.baseline + spendByCard[card.cardKey], card.limit, card.goal), 0);
  const run = (pointsScale, strainScale, onlyPoints) => {
    const allocation = Object.fromEntries(kinds.map(({ kind }) => [kind, Object.fromEntries(cardKeys.map((cardKey) => [cardKey, 0]))]));
    const spendByCard = Object.fromEntries(cardKeys.map((cardKey) => [cardKey, 0]));
    const gainOf = (cardKey, kind, dollars) => {
      const card = cardOf[cardKey];
      const points = (dollars * centsFor(cardKey, kind)) / 100;
      if (onlyPoints) return points;
      const strainChange = utilizationStrain(card.baseline + spendByCard[cardKey] + dollars, card.limit, card.goal) - utilizationStrain(card.baseline + spendByCard[cardKey], card.limit, card.goal);
      return (1 - weight) * (points / pointsScale) - weight * (strainChange / strainScale);
    };
    const give = (kind, cardKey, dollars) => { allocation[kind][cardKey] += dollars; spendByCard[cardKey] += dollars; };
    const remaining = {};
    for (const { kind, amount } of kinds) {
      if (fixed[kind] && cardOf[fixed[kind]]) give(kind, fixed[kind], amount); else remaining[kind] = amount;
    }
    // Hand out the money a step at a time to the best place for it right now.
    for (;;) {
      let best = null;
      for (const kind of Object.keys(remaining)) {
        if (remaining[kind] <= 0) continue;
        const dollars = Math.min(step, remaining[kind]);
        for (const cardKey of cardKeys) {
          const gain = gainOf(cardKey, kind, dollars) / dollars;
          if (!best || gain > best.gain + 1e-12) best = { kind, cardKey, dollars, gain };
        }
      }
      if (!best) break;
      give(best.kind, best.cardKey, best.dollars);
      remaining[best.kind] -= best.dollars;
    }
    // Swap steps between cards while it helps (a move within one kind, or a pair of moves across two kinds).
    const moveGain = (kind, fromKey, toKey, dollars) => {
      give(kind, fromKey, -dollars);
      const gain = gainOf(toKey, kind, dollars) - gainOf(fromKey, kind, dollars); // what "to" adds minus what "from" gives up
      give(kind, fromKey, dollars);
      return gain;
    };
    if (!onlyPoints) {
      for (let pass = 0; pass < 60; pass++) {
        let improved = false;
        for (const { kind } of kinds) {
          if (fixed[kind]) continue;
          for (const fromKey of cardKeys) for (const toKey of cardKeys) {
            if (fromKey === toKey) continue;
            while (allocation[kind][fromKey] >= step - 1e-9 && moveGain(kind, fromKey, toKey, step) > 1e-9) { give(kind, fromKey, -step); give(kind, toKey, step); improved = true; }
          }
        }
        for (const first of kinds) for (const second of kinds) {
          if (first.kind === second.kind || fixed[first.kind] || fixed[second.kind]) continue;
          for (const keyA of cardKeys) for (const keyB of cardKeys) {
            if (keyA === keyB || allocation[first.kind][keyA] < step || allocation[second.kind][keyB] < step) continue;
            const before = totalScore();
            give(first.kind, keyA, -step); give(first.kind, keyB, step); give(second.kind, keyB, -step); give(second.kind, keyA, step);
            if (totalScore() > before + 1e-9) improved = true; else { give(first.kind, keyA, step); give(first.kind, keyB, -step); give(second.kind, keyB, step); give(second.kind, keyA, -step); }
          }
        }
        if (!improved) break;
      }
    }
    function totalScore() {
      let points = 0;
      for (const { kind } of kinds) for (const cardKey of cardKeys) points += (allocation[kind][cardKey] * centsFor(cardKey, kind)) / 100;
      const strain = cards.reduce((sum, card) => sum + utilizationStrain(card.baseline + spendByCard[card.cardKey], card.limit, card.goal) - utilizationStrain(card.baseline, card.limit, card.goal), 0);
      return (1 - weight) * (points / pointsScale) - weight * (strain / strainScale);
    }
    return { allocation, spendByCard };
  };
  // An all-points plan sets the scales, so "50/50" means half of each.
  const pointsOnly = run(1, 1, true);
  const pointsOf = (allocation) => kinds.reduce((sum, { kind }) => sum + cardKeys.reduce((cardSum, cardKey) => cardSum + (allocation[kind][cardKey] * centsFor(cardKey, kind)) / 100, 0), 0);
  const baseStrain = cards.reduce((sum, card) => sum + utilizationStrain(card.baseline, card.limit, card.goal), 0);
  const pointsScale = Math.max(0.01, pointsOf(pointsOnly.allocation));
  // Strain is measured against "every card right at its goal", so cards that are all under their goals barely move
  // the plan, and the slider bites once a card would go past its goal.
  const strainAtGoals = cards.reduce((sum, card) => sum + utilizationStrain(card.goal * card.limit, card.limit, card.goal), 0);
  const strainScale = Math.max(1, strainAtGoals, totalStrain(pointsOnly.spendByCard) - baseStrain);
  const result = weight > 0 ? run(pointsScale, strainScale, false) : pointsOnly;
  // Tidy up: a sliver of a purchase on a second card (under $25 or 10% of it) folds into that purchase's main card.
  for (const { kind, amount } of kinds) {
    const shares = result.allocation[kind];
    const mainKey = cardKeys.reduce((top, cardKey) => (shares[cardKey] > shares[top] ? cardKey : top), cardKeys[0]);
    for (const cardKey of cardKeys) {
      if (cardKey === mainKey || shares[cardKey] <= 0 || shares[cardKey] >= Math.max(25, amount * 0.1)) continue;
      shares[mainKey] += shares[cardKey];
      result.spendByCard[mainKey] += shares[cardKey];
      result.spendByCard[cardKey] -= shares[cardKey];
      shares[cardKey] = 0;
    }
  }
  return { ...cardPlanSummary(kinds, cards, result.allocation, centsFor), pointsOnlyBack: Math.round(pointsScale * 100) / 100 };
}

// Spend per card, back, statement % and totals for a finished split (shared by the optimizer and the by-hand plan).
function cardPlanSummary(kinds, cards, allocation, centsFor) {
  const pointsOf = () => kinds.reduce((sum, { kind }) => sum + cards.reduce((cardSum, card) => cardSum + (allocation[kind][card.cardKey] * centsFor(card.cardKey, kind)) / 100, 0), 0);
  const spendByCard = Object.fromEntries(cards.map((card) => [card.cardKey, kinds.reduce((sum, { kind }) => sum + allocation[kind][card.cardKey], 0)]));
  const cardsOut = cards.map((card) => {
    const spend = spendByCard[card.cardKey];
    return { cardKey: card.cardKey, spend, back: Math.round(kinds.reduce((sum, { kind }) => sum + allocation[kind][card.cardKey] * centsFor(card.cardKey, kind), 0)) / 100,
      utilization: card.limit > 0 ? Math.round(((card.baseline + spend) / card.limit) * 1000) / 10 : null, goalPercent: Math.round(card.goal * 1000) / 10 };
  });
  const totalLimit = cards.reduce((sum, card) => sum + (card.limit || 0), 0);
  const totalBalance = cards.reduce((sum, card) => sum + card.baseline, 0) + Object.values(spendByCard).reduce((sum, dollars) => sum + dollars, 0);
  return {
    allocation, cards: cardsOut,
    monthlyBack: Math.round(pointsOf() * 100) / 100,
    overallUtilization: totalLimit > 0 ? Math.round((totalBalance / totalLimit) * 1000) / 10 : null,
    highestUtilization: Math.max(0, ...cardsOut.map((card) => card.utilization || 0)),
    cardsOverGoal: cardsOut.filter((card) => card.utilization !== null && card.utilization > card.goalPercent + 0.05).length,
  };
}

// You choose how many dollars go on each card (budgets: { cardKey: $ }); this decides which purchases go on which card
// so those dollars earn the most. kinds should add up to the same total as budgets.
// How: the best-paying (purchase, card) pairs are filled first, then pairs of purchases trade cards while that earns more.
function fillCardsByHand({ kinds, cards, budgets }) {
  const cardKeys = cards.map((card) => card.cardKey);
  const cardOf = Object.fromEntries(cards.map((card) => [card.cardKey, card]));
  const centsFor = (cardKey, kind) => (cardOf[cardKey].centsByKind[kind] ?? cardOf[cardKey].centsByKind.other ?? 0);
  const allocation = Object.fromEntries(kinds.map(({ kind }) => [kind, Object.fromEntries(cardKeys.map((cardKey) => [cardKey, 0]))]));
  const kindLeft = Object.fromEntries(kinds.map(({ kind, amount }) => [kind, amount]));
  const cardLeft = Object.fromEntries(cardKeys.map((cardKey) => [cardKey, Math.max(0, budgets[cardKey] || 0)]));
  const pairs = kinds.flatMap(({ kind }) => cardKeys.map((cardKey) => ({ kind, cardKey, cents: centsFor(cardKey, kind) }))).sort((first, second) => second.cents - first.cents);
  for (const { kind, cardKey } of pairs) {
    const dollars = Math.min(kindLeft[kind], cardLeft[cardKey]);
    if (dollars <= 0) continue;
    allocation[kind][cardKey] += dollars; kindLeft[kind] -= dollars; cardLeft[cardKey] -= dollars;
  }
  // Two purchases trade cards when it earns more (each card keeps the same total).
  for (let pass = 0; pass < 50; pass++) {
    let improved = false;
    for (const first of kinds) for (const second of kinds) for (const keyA of cardKeys) for (const keyB of cardKeys) {
      if (first.kind === second.kind || keyA === keyB) continue;
      const dollars = Math.min(allocation[first.kind][keyA], allocation[second.kind][keyB]);
      const gainPerDollar = centsFor(keyB, first.kind) - centsFor(keyA, first.kind) + centsFor(keyA, second.kind) - centsFor(keyB, second.kind);
      if (dollars <= 0 || gainPerDollar <= 1e-9) continue;
      allocation[first.kind][keyA] -= dollars; allocation[first.kind][keyB] += dollars;
      allocation[second.kind][keyB] -= dollars; allocation[second.kind][keyA] += dollars;
      improved = true;
    }
    if (!improved) break;
  }
  return { ...cardPlanSummary(kinds, cards, allocation, centsFor), notPlaced: Math.round(Object.values(kindLeft).reduce((sum, dollars) => sum + dollars, 0)) };
}

// The kind of purchase a spending category belongs to.
function rewardKindForCategory(category) {
  return (REWARD_KINDS.find((rewardKind) => rewardKind.categories.includes(category)) || { kind: "other" }).kind;
}

// Rewards (in dollars) a charge earned on the card it was put on.
function rewardForCharge(settings, cardKey, category, amount) {
  const product = productForCard(settings, cardKey);
  if (!product || !(amount > 0)) return 0;
  const holdsPremiumChaseCard = Object.keys(settings.credit_cards || {}).some((key) => { const other = productForCard(settings, key); return other && other.program === "chase_ur" && other.premium; });
  return Math.round(amount * rateFor(product, rewardKindForCategory(category)) * pointCents(settings, product.program, holdsPremiumChaseCard)) / 100;
}

// ---- Best card for each bill (the sheet at the bottom of the Bills tab). Pure: the page passes the Bills items in.
// What kind of purchase a bill is, from its name. A bill can be two kinds (Apple TV is Apple and streaming); a card earns
// its best rate of the two. Sapphire's streaming bonus counts only the big services, so the list stays narrow.
const BILL_KIND_WORDS = [
  { kind: "apple", words: /\b(apple|icloud|app store|itunes)\b/i },
  { kind: "streaming", words: /netflix|hulu|disney|\bmax\b|hbo|peacock|paramount|spotify|youtube|apple tv|apple music|pandora|sirius|showtime|sling|fubo|espn|vudu/i },
  { kind: "amazon", words: /amazon|audible|kindle|prime video/i },
  { kind: "phone", words: /visible|verizon|t-?mobile|at&t|mint mobile|cricket|metro ?pcs|google fi|us mobile|boost mobile|xfinity mobile|spectrum mobile/i },
  { kind: "transit", words: /toll|\btag\b|ez ?pass|parking|transit/i },
  { kind: "dining", words: /doordash|dashpass|uber ?eats|grubhub/i },
  { kind: "rent", words: /\brent\b|apartment|\blease\b/i },
];
const BILL_NO_CARD_WORDS = /mortgage|\bloan\b|car payment|zelle|venmo|cash ?app|transfer|tuition|daycare|child ?care|savings|401k|\bira\b|invest/i;
const BILL_FEE_WORDS = /electric|energy|\bpower\b|water|sewer|utilit|trash|\btax/i;

function billKindsOf(name) {
  const kinds = BILL_KIND_WORDS.filter((rule) => rule.words.test(String(name || ""))).map((rule) => rule.kind);
  return kinds.length ? kinds : ["other"];
}

// Points per $1 a card earns on a bill. A bonus that starts within 60 days already counts (startsOn says when), so the
// sheet does not ask you to move a bill away and back. Rent earns only on cards that pay on rent (Bilt).
function billRateOf(product, kinds, todayText) {
  const [year, month, day] = String(todayText).split("-").map(Number);
  const soonText = new Date(Date.UTC(year, month - 1, day + 60)).toISOString().slice(0, 10);
  const usesLater = Boolean(product.later && product.later.from <= soonText);
  const rates = usesLater ? { ...product.rates, ...product.later.rates } : product.rates;
  let best = { rate: 0, startsOn: null };
  for (const kind of kinds) {
    const ownRate = kind === "other" ? undefined : rates[kind];
    const rate = ownRate !== undefined ? ownRate : kind === "rent" ? 0 : product.bill_other ?? rates.other ?? 1;
    const fromLater = usesLater && product.later.rates[kind] !== undefined && product.later.from > todayText;
    if (rate > best.rate) best = { rate, startsOn: fromLater ? product.later.from : null };
  }
  return best;
}

// For each bill and subscription: the card it is on, the card that earns the most on it, and what moving it adds.
// items = Bills tab items ({source, index, name, paidFrom, monthlyAmount}). choices (settings.bill_card_choices, by
// lowercase name): "keep" (leave it), "nocard" (it can't go on a card), "card" (it takes a card with no fee).
// status: "move", "check" (on checking; move it if it takes a card with no fee), "best", "keep", "nocard", "unknown"
// (its card is not matched to a product). Cards within 0.05 cents of the best count as a tie, so a tie never asks to move.
function billCardPlan(settings, items, todayText) {
  const choices = settings.bill_card_choices || {};
  const cards = Object.keys(settings.credit_cards || {}).map((cardKey) => ({ cardKey, name: settings.credit_cards[cardKey].display_name, product: productForCard(settings, cardKey) })).filter((card) => card.product);
  const holdsPremiumChaseCard = cards.some((card) => card.product.program === "chase_ur" && card.product.premium);
  const someCardPaysRent = cards.some((card) => card.product.rates.rent !== undefined);
  const cents = (amount) => Math.round(amount * 100) / 100;
  const rows = items.map((item) => {
    const kinds = billKindsOf(item.name);
    const choice = choices[String(item.name).trim().toLowerCase()] || null;
    const ranked = cards.map((card) => {
      const { rate, startsOn } = billRateOf(card.product, kinds, todayText);
      return { cardKey: card.cardKey, name: card.name, centsPerDollar: cents(rate * pointCents(settings, card.product.program, holdsPremiumChaseCard)), startsOn };
    }).filter((option) => option.centsPerDollar > 0).sort((first, second) => second.centsPerDollar - first.centsPerDollar);
    const onChecking = item.paidFrom === "checking";
    const current = ranked.find((option) => option.cardKey === item.paidFrom) || null;
    const nowCents = onChecking ? 0 : current ? current.centsPerDollar : null;
    const isRent = kinds.includes("rent");
    const cardOk = choice === "nocard" ? "no" : choice === "card" || !onChecking ? "yes" : BILL_NO_CARD_WORDS.test(item.name) || (isRent && !someCardPaysRent) ? "no" : isRent ? "yes" : "check";
    const top = ranked[0] || null;
    const best = top && current && top.centsPerDollar - current.centsPerDollar <= 0.05 ? current : top;
    // A move worth under 2 cents a month (about a quarter a year) is not worth the trouble: it counts as already best.
    const gainIfMoved = best && nowCents !== null ? cents((item.monthlyAmount * (best.centsPerDollar - nowCents)) / 100) : 0;
    const status = choice === "keep" ? "keep" : cardOk === "no" || !best ? "nocard" : nowCents === null ? "unknown" : best.cardKey === item.paidFrom || gainIfMoved < 0.02 ? "best" : cardOk === "check" ? "check" : "move";
    const gainMonthly = status === "move" || status === "check" ? gainIfMoved : 0;
    const checkNote = cardOk !== "check" ? null : BILL_FEE_WORDS.test(item.name) ? "Check for a card fee first" : "Check it takes a card";
    return { key: `${item.source}:${item.index}`, source: item.source, index: item.index, name: item.name, monthlyAmount: item.monthlyAmount,
      kinds, choice, paidFrom: item.paidFrom, nowCents, best, ranked, status, gainMonthly, checkNote };
  });
  const nowMonthly = cents(rows.reduce((sum, row) => sum + (row.monthlyAmount * (row.nowCents || 0)) / 100, 0));
  const sumGains = (status) => cents(rows.filter((row) => row.status === status).reduce((sum, row) => sum + row.gainMonthly, 0));
  const gainMonthly = sumGains("move");
  return { rows, nowMonthly, afterMonthly: cents(nowMonthly + gainMonthly), gainMonthly, gainYearly: cents(gainMonthly * 12),
    maybeMonthly: sumGains("check"), moveCount: rows.filter((row) => row.status === "move").length,
    checkCount: rows.filter((row) => row.status === "check").length, hasCards: cards.length > 0 };
}

if (typeof module !== "undefined") module.exports = { billKindsOf, billRateOf, billCardPlan, utilizationStrain, optimizeCardSpend, fillCardsByHand, scaleAmounts, playbookByCard, bestSingleCard, REWARD_KINDS, POINT_PROGRAMS, CARD_CATALOG, matchCatalogCard, productForCard, pointCents, cardPlaybook, rewardKindForCategory, rewardForCharge };
