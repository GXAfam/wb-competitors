// The four filters from Part 1, applied in order. One fails -> not a direct competitor.
//   1. same need   2. same visibility (top-N)   3. reachable price (band)   4. in stock

import { compareNeed } from './attributes.js';
import { equivalentPrice } from './units.js';

export const LABELS = {
  direct: 'Ուղիղ մրցակից',
  neighbor: 'Հարևան',
  not: 'Ոչ մրցակից',
  ours: 'Մերը',
};

const fmt = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('ru-RU'));
const pct = (x) => `${Math.round(Math.abs(x) * 100)} %`;
const norm = (s) => String(s ?? '').trim().toLowerCase();
const fmtG = (g) => (g >= 1000 ? `${Math.round(g / 100) / 10} կգ` : `${Math.round(g)} գ`);

/**
 * our:  { nm_id, name, brand, category, seller_id, price, pack:{weightG,pieces}, feedbacks? }
 * cand: { nm_id, name, brand, category, seller_id, price, in_stock, position, pack, rating, feedbacks }
 */
export function classifyCandidate(our, cand, rules) {
  if (!cand || cand.nm_id === our.nm_id) return null;
  const checks = {};
  const { basis, equiv } = equivalentPrice(cand.price, cand.pack, our.pack);
  const ratio = equiv !== null && our.price ? equiv / our.price : null;
  const base = {
    nm_id: cand.nm_id,
    name: cand.name,
    brand: cand.brand,
    price: cand.price,
    equiv,
    basis,
    ratio,
    position: cand.position,
    rating: cand.rating,
    feedbacks: cand.feedbacks,
    in_stock: cand.in_stock,
    queries: cand.queries ?? [],
    checks,
  };

  const sellerIds = our.sellerIds ?? new Set(our.seller_id ? [our.seller_id] : []);
  const brands = our.brands ?? new Set(our.brand ? [norm(our.brand)] : []);
  const sameSeller =
    our.ourNm?.has(cand.nm_id) ||
    (cand.seller_id && sellerIds.has(cand.seller_id)) ||
    (!cand.seller_id && cand.brand && brands.has(norm(cand.brand)));
  if (sameSeller) {
    return {
      ...base,
      label: 'ours',
      reasons: ['Նույն վաճառողի քարտ է. մրցակից չէ, բայց վաճառք է խլում մեզնից (կանիբալիզացիա)'],
    };
  }

  // 1. same need
  const need = compareNeed(our, cand, rules);
  checks.need = need.same;
  if (!need.same) return { ...base, label: 'not', reasons: need.reasons, failed: 'need' };

  // 2. visibility
  const topN = rules.visibilityTopN ?? 100;
  checks.visible = cand.position !== null && cand.position !== undefined && cand.position <= topN;
  if (!checks.visible) {
    const r =
      cand.position === null || cand.position === undefined
        ? 'Մեր հարցումներում դիրք չունի. գնորդը մեր կողքին չի տեսնում'
        : `Որոնման ${cand.position}-րդ տեղում է, առաջին ${topN}-ից դուրս. գնորդը մեր կողքին չի տեսնում`;
    return { ...base, label: 'not', reasons: [...need.reasons, r], failed: 'visible' };
  }

  // pack size: a 150 g snack pack and a 1 kg bulk pack serve different buyers even at the same price per kg
  const pr = rules.packRatio ?? { min: 0.34, max: 3 };
  const ow = our.pack?.weightG;
  const cw = cand.pack?.weightG;
  if (ow && cw && (cw / ow < pr.min || cw / ow > pr.max)) {
    need.partial = true;
    need.diffs = (need.diffs ?? 0) + 1;
    need.reasons = [...need.reasons, `Այլ փաթեթ՝ ${fmtG(cw)} մեր ${fmtG(ow)}-ի դիմաց. գնորդը մասամբ է համեմատում`];
  }
  // several partial differences at once (other flavour AND other pack...) add up to another product
  const maxDiffs = rules.maxPartialDiffs ?? 2;
  if (maxDiffs > 0 && (need.diffs ?? 0) >= maxDiffs) {
    return { ...base, label: 'not', reasons: [...need.reasons, `${need.diffs} տարբերություն միանգամից. սա այլ ապրանք է`], failed: 'need' };
  }

  // 3. price
  if (ratio === null) {
    return { ...base, label: 'not', reasons: [...need.reasons, 'Գինը չկա. համեմատել չենք կարող'], failed: 'price' };
  }
  const band = rules.priceBand ?? { min: 0.6, max: 1.3 };
  const watch = rules.priceWatchBand ?? band;
  checks.price = ratio >= band.min && ratio <= band.max;
  const basisNote = basis === 'kg' ? ' (վերահաշված կիլոգրամով)' : basis === 'piece' ? ' (վերահաշված հատով)' : '';
  if (!checks.price) {
    const inWatch = ratio >= watch.min && ratio <= watch.max && !need.partial;
    const r =
      ratio < band.min
        ? `${pct(1 - ratio)}-ով էժան է՝ ${fmt(equiv)} ₽ մեր ${fmt(our.price)} ₽-ի դիմաց${basisNote}. ${inWatch ? 'նույն ապրանքն է, բայց այլ գնային սեգմենտ. հետևում ենք, գնով չենք հետևում' : 'այլ գնային սեգմենտ, գնով հետևելը վնաս է'}`
        : `${pct(ratio - 1)}-ով թանկ է՝ ${fmt(equiv)} ₽ մեր ${fmt(our.price)} ₽-ի դիմաց${basisNote}. ${inWatch ? 'նույն ապրանքն է, հետևում ենք. եթե իջնի, կդառնա ուղիղ' : 'մեր գնորդը այդքան չի վճարի'}`;
    return { ...base, label: inWatch ? 'neighbor' : 'not', reasons: [...need.reasons, r], failed: 'price' };
  }

  // 4. stock
  checks.stock = cand.in_stock !== false;
  if (!checks.stock) {
    return {
      ...base,
      label: 'neighbor',
      reasons: [...need.reasons, 'Պահեստը դատարկ է. այսօր գնորդ չի տանում, հետևում ենք'],
      failed: 'stock',
    };
  }

  const priceLine = `Նույն կարիքը, երևում է ${cand.position}-րդ տեղում, գինը մեր գնի ${ratio.toFixed(2)}-ն է${basisNote}, պահեստում կա`;
  if (need.partial) {
    return { ...base, label: 'neighbor', reasons: [...need.reasons, priceLine], failed: 'partial' };
  }
  const reasons = [priceLine];
  if (cand.feedbacks && our.feedbacks && cand.feedbacks > our.feedbacks * 5) {
    reasons.push(`Գնահատականներով ${Math.round(cand.feedbacks / our.feedbacks)} անգամ ուժեղ է. գնորդը նրա մոտ հեշտ է իջնում`);
  }
  if (ratio < 0.8) reasons.push(`Նույնական ապրանքն ավելի էժան է ${pct(1 - ratio)}-ով. գնորդը հեշտ իջնում է էժանի վրա`);
  return { ...base, label: 'direct', reasons };
}

/** Sort competitors for display: direct first (cheapest first), then neighbor, ours, not. */
export function sortCompetitors(list) {
  const order = { direct: 0, neighbor: 1, ours: 2, not: 3 };
  return [...list].sort((a, b) => {
    const d = order[a.label] - order[b.label];
    if (d) return d;
    const pa = a.equiv ?? Infinity;
    const pb = b.equiv ?? Infinity;
    return pa - pb;
  });
}
