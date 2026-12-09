// Price floor and the five actions. The floor is never crossed by a recommendation.

export const ACTIONS = {
  lower: { label: 'Իջեցնել գինը', short: 'Իջեցնել', severity: 3 },
  raise: { label: 'Բարձրացնել գինը', short: 'Բարձրացնել', severity: 2 },
  no_price_war: { label: 'Գնով չպայքարել՝ բարելավել քարտը', short: 'Չպայքարել գնով', severity: 2 },
  restock: { label: 'Համալրել պահեստը', short: 'Համալրել', severity: 4 },
  withdraw: { label: 'Դուրս բերել կամ վերանայել ինքնարժեքը', short: 'Վերանայել', severity: 5 },
  hold: { label: 'Պահել գինը', short: 'Պահել', severity: 0 },
};

const fmt = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : Math.round(n).toLocaleString('ru-RU'));

export function costParams(p, rules) {
  const d = rules.defaults ?? {};
  const cost = p.cost_rub ?? 0;
  const pctSum =
    (p.commission_pct ?? d.commissionPct ?? 0) +
    (p.tax_pct ?? d.taxPct ?? 0) +
    (p.ads_pct ?? d.adsPct ?? 0) +
    (p.returns_pct ?? d.returnsPct ?? 0);
  const minProfit = p.min_profit_rub ?? (p.min_profit_pct !== null && p.min_profit_pct !== undefined ? (cost * p.min_profit_pct) / 100 : 0);
  return { cost, logistics: p.logistics_rub ?? d.logisticsRub ?? 0, pctSum, minProfit, hasCost: p.cost_rub !== null && p.cost_rub !== undefined };
}

/** Lowest price that still leaves the minimum profit after all percentage costs. */
export function priceFloor(p, rules) {
  const c = costParams(p, rules);
  if (c.pctSum >= 100) return Infinity;
  return (c.cost + c.logistics + c.minProfit) / (1 - c.pctSum / 100);
}

/** Profit per unit at a given price. */
export function profitAt(price, p, rules) {
  if (price === null || price === undefined) return null;
  const c = costParams(p, rules);
  return price * (1 - c.pctSum / 100) - c.cost - c.logistics;
}

export function median(arr) {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/**
 * our: typed product with .price, .stock, .orders_per_day
 * competitors: classified list
 */
export function recommend(our, competitors, rules) {
  const floor = priceFloor(our, rules);
  const P = our.price ?? null;
  const orders = our.orders_per_day ?? rules.defaults?.ordersPerDay ?? 1;
  const direct = competitors.filter((c) => c.label === 'direct' && c.equiv !== null);
  const directOut = competitors.filter((c) => c.label === 'neighbor' && c.failed === 'stock');
  const neighbors = competitors.filter((c) => c.label === 'neighbor');
  const ours = competitors.filter((c) => c.label === 'ours');
  const minDirect = direct.length ? Math.min(...direct.map((c) => c.equiv)) : null;
  const maxDirect = direct.length ? Math.max(...direct.map((c) => c.equiv)) : null;
  const medDirect = median(direct.map((c) => c.equiv));
  const cheapest = direct.find((c) => c.equiv === minDirect);
  const viable = direct.filter((c) => c.equiv >= floor);
  const dumpers = direct.filter((c) => c.equiv < floor);
  const medViable = median(viable.map((c) => c.equiv));
  const stockDays = our.stock !== null && our.stock !== undefined && orders > 0 ? our.stock / orders : null;
  const tol = (rules.priceTolerancePct ?? 2) / 100;
  const undercut = (rules.undercutPct ?? 1) / 100;
  const maxDrop = (rules.maxDropPct ?? 15) / 100;
  const raiseGap = (rules.raiseGapPct ?? 8) / 100;
  const raiseStep = (rules.raiseStepPct ?? 10) / 100;
  const restockDays = rules.restockDays ?? 7;

  let action = 'hold';
  let target = P;
  let reason = '';
  let risk = 0;
  const c = costParams(our, rules);

  if (P === null) {
    action = 'hold';
    reason = 'Այսօրվա գինը չկա. որոշում չենք տալիս';
  } else if (!c.hasCost) {
    action = 'hold';
    reason = 'Ինքնարժեքը չկա. հատակը հաշվել չենք կարող, գնային խորհուրդ չենք տալիս';
  } else if (P < floor && medDirect !== null && medDirect < floor) {
    action = 'withdraw';
    target = Math.ceil(floor);
    reason = `Վնասով ենք վաճառում՝ ${fmt(P)} ₽ հատակի ${fmt(floor)} ₽-ի դիմաց, և ուղիղ մրցակիցների միջին գինը՝ ${fmt(medDirect)} ₽, նույնպես հատակից ցածր է. շուկայի գնով այստեղ շահույթ չի լինի`;
    risk = orders * Math.max(0, -(profitAt(P, our, rules) ?? 0));
  } else if (P < floor) {
    action = 'raise';
    target = Math.ceil(floor);
    reason = `Վնասով ենք վաճառում՝ ${fmt(P)} ₽ հատակի ${fmt(floor)} ₽-ի դիմաց. ${
      direct.length ? `ուղիղ մրցակիցները ${fmt(minDirect)}–${fmt(maxDirect)} ₽ են, բարձրանալու տեղ կա` : 'ուղիղ մրցակից չկա, բարձրանալու տեղ կա'
    }`;
    risk = orders * (floor - P);
  } else if (our.stock !== null && our.stock !== undefined && (our.stock === 0 || (stockDays !== null && stockDays < restockDays))) {
    action = 'restock';
    reason =
      our.stock === 0
        ? 'Պահեստը դատարկ է. գնի խորհուրդն անիմաստ է, մինչև ապրանք չլինի'
        : `Պահեստը ${Math.ceil(stockDays)} օրից վերջանում է (${fmt(our.stock)} հատ, ${orders} պատվեր/օր). գինը մի՛ իջեցրու, համալրիր`;
    risk = orders * Math.max(0, profitAt(P, our, rules) ?? 0);
  } else if (direct.length === 0) {
    if (directOut.length) {
      action = 'raise';
      target = Math.round(P * (1 + raiseStep));
      reason = `Ուղիղ մրցակիցների պահեստը դատարկվել է (${directOut.length} քարտ). գնորդն այլընտրանք չունի, բարձրացնել մինչև ${fmt(target)} ₽`;
      risk = orders * (target - P);
    } else {
      action = 'hold';
      reason = neighbors.length
        ? `Ուղիղ մրցակից չունի. հետևում ենք ${neighbors.length} հարևանի, գնով չենք արձագանքում`
        : 'Մեր հարցումներում ուղիղ մրցակից չի երևում. գինը պահում ենք';
    }
  } else if (medViable !== null && P > medViable * (1 + tol)) {
    // Move to the market price of direct rivals that are above our floor. We do not undercut:
    // "1 ₽ cheaper than the cheapest" is the price-war rule Part 1 rejects.
    const capped = Math.max(medViable, P * (1 - maxDrop));
    target = Math.max(Math.ceil(floor), Math.round(capped));
    const dumpNote = dumpers.length ? ` ${dumpers.length} քարտ մեր հատակից էլ ցածր է (${fmt(minDirect)} ₽-ից), նրանց գնով չենք հետևում։` : '';
    if (target >= P) {
      action = dumpers.length ? 'no_price_war' : 'hold';
      reason = `Ուղիղ մրցակիցների միջին գինը ${fmt(medViable)} ₽ է, բայց հատակը (${fmt(floor)} ₽) իջնել չի թողնում։${dumpNote}`;
      risk = orders * (P - medViable);
    } else {
      action = 'lower';
      reason = `Ուղիղ մրցակիցների միջին գինը ${fmt(medViable)} ₽ է (${viable.length} քարտ), մենք ${fmt(P)} ₽ ենք։ Իջեցնել մինչև ${fmt(target)} ₽. հատակը ${fmt(floor)} ₽ է, շահույթը կմնա ${fmt(profitAt(target, our, rules))} ₽/հատ${
        capped > medViable ? `, իսկ մեկ օրում ${rules.maxDropPct ?? 15} %-ից ավելի չենք իջնում` : ''
      }։${dumpNote}`;
      risk = orders * (P - target);
    }
  } else if (dumpers.length) {
    action = 'no_price_war';
    target = P;
    reason = `${cheapest.brand || cheapest.name}-ն ${fmt(minDirect)} ₽ է, մեր հատակից (${fmt(floor)} ₽) ցածր${
      dumpers.length > 1 ? ` (ևս ${dumpers.length - 1} քարտ)` : ''
    }. Գնով հետևելը վնաս է, պատասխանը՝ քարտը, լուսանկարները, հավաքածու`;
    // weight by the share of direct rivals that undercut us below the floor: one dumper among ten is a small threat
    risk = orders * (P - minDirect) * (dumpers.length / direct.length);
  } else if (minDirect > P * (1 + raiseGap)) {
    target = Math.min(Math.round(minDirect * 0.97), Math.round(P * (1 + raiseStep)));
    action = 'raise';
    reason = `Մենք ամենաէժանն ենք. ամենամոտ ուղիղ մրցակիցը ${fmt(minDirect)} ₽ է. Բարձրացնել մինչև ${fmt(target)} ₽, շահույթը՝ ${fmt(profitAt(target, our, rules))} ₽/հատ`;
    risk = orders * (target - P);
  } else {
    action = 'hold';
    reason = `Գինը շուկայի մեջ է. ուղիղ մրցակիցները ${fmt(minDirect)}–${fmt(maxDirect)} ₽, մենք ${fmt(P)} ₽`;
  }

  return {
    action,
    actionLabel: ACTIONS[action].label,
    severity: ACTIONS[action].severity,
    target: target === null ? null : Math.round(target),
    floor: Number.isFinite(floor) ? Math.round(floor * 100) / 100 : null,
    reason,
    risk: Math.round(risk),
    profitNow: P === null ? null : Math.round((profitAt(P, our, rules) ?? 0) * 100) / 100,
    profitTarget: target === null ? null : Math.round((profitAt(target, our, rules) ?? 0) * 100) / 100,
    lossMaking: P !== null && c.hasCost && P < floor,
    minDirect,
    maxDirect,
    medDirect,
    counts: { direct: direct.length, neighbor: neighbors.length, ours: ours.length, not: competitors.filter((x) => x.label === 'not').length },
    stockDays: stockDays === null ? null : Math.round(stockDays * 10) / 10,
  };
}
