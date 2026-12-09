// Runs the whole analysis for one day: for every product, who competes, what to do, in what order.

import { classifyCandidate, sortCompetitors } from './classify.js';
import { recommend } from './pricing.js';
import { resolvePack } from './units.js';

/** Latest date in `dates` that is <= `date`, falling back to the latest overall. */
export function pickDate(dates, date) {
  if (!dates.length) return null;
  if (!date) return dates[dates.length - 1];
  const le = dates.filter((d) => d <= date);
  return le.length ? le[le.length - 1] : dates[0];
}

/** Group raw search rows of one day by query. */
function indexSearch(rows) {
  const byQuery = new Map();
  const queriesByNm = new Map();
  for (const r of rows) {
    if (!byQuery.has(r.query)) byQuery.set(r.query, []);
    byQuery.get(r.query).push(r);
    if (!queriesByNm.has(r.nm_id)) queriesByNm.set(r.nm_id, new Set());
    queriesByNm.get(r.nm_id).add(r.query);
  }
  return { byQuery, queriesByNm };
}

/** Merge several raw rows about one card into one candidate record (dedupe, best position, latest price). */
function mergeCandidate(rows, priceRow) {
  const first = (k) => rows.map((r) => r[k]).find((v) => v !== null && v !== undefined && v !== '');
  const positions = rows.map((r) => r.position).filter((p) => Number.isFinite(p));
  const prices = rows.map((r) => r.price_rub).filter((p) => Number.isFinite(p));
  const stockVals = rows.map((r) => r.in_stock).filter((v) => v !== null && v !== undefined);
  const cand = {
    nm_id: rows[0].nm_id,
    name: first('name') ?? '',
    brand: first('brand') ?? '',
    category: first('category') ?? '',
    seller_id: first('seller_id') ?? '',
    seller_name: first('seller_name') ?? '',
    position: positions.length ? Math.min(...positions) : null,
    price: priceRow?.price_rub ?? (prices.length ? prices[prices.length - 1] : null),
    in_stock: priceRow?.in_stock ?? (stockVals.length ? stockVals.some((v) => v === true) : null),
    rating: Math.max(...rows.map((r) => r.rating ?? -1)) >= 0 ? Math.max(...rows.map((r) => r.rating ?? -1)) : null,
    feedbacks: Math.max(...rows.map((r) => r.feedbacks ?? -1)) >= 0 ? Math.max(...rows.map((r) => r.feedbacks ?? -1)) : null,
    queries: [...new Set(rows.map((r) => r.query))],
  };
  cand.pack = resolvePack(cand);
  return cand;
}

/**
 * dataset: from loader.buildDataset
 * options: { date, rules, overrides: { [our_nm_id]: { excluded: [cand_nm_id...] } } }
 */
export function analyze(dataset, { date, rules, overrides = {} } = {}) {
  const dates = dataset.dates;
  const day = pickDate(dates, date);
  const prevDay = day ? dates[dates.indexOf(day) - 1] ?? null : null;
  const searchDay = pickDate([...dataset.search.keys()].filter((d) => d !== 'undated').sort(), day) ?? (dataset.search.has('undated') ? 'undated' : null);
  const rows = searchDay ? dataset.search.get(searchDay) ?? [] : [];
  const prices = (day && dataset.prices.get(day)) || (dataset.prices.get('undated') ?? new Map());
  const prevPrices = prevDay ? dataset.prices.get(prevDay) ?? new Map() : new Map();
  const prevRows = prevDay ? dataset.search.get(pickDate([...dataset.search.keys()].sort(), prevDay)) ?? [] : [];
  const { byQuery, queriesByNm } = indexSearch(rows);
  const prevIndex = indexSearch(prevRows);

  // Who "we" are: products.csv rarely has a seller column, so learn our seller ids and brands
  // from the search rows of our own articles.
  const ourNm = new Set(dataset.products.map((p) => p.nm_id));
  const ourSellerIds = new Set(dataset.products.map((p) => p.seller_id).filter(Boolean));
  const ourBrands = new Set(dataset.products.map((p) => String(p.brand ?? '').trim().toLowerCase()).filter(Boolean));
  for (const r of rows) if (ourNm.has(r.nm_id) && r.seller_id) ourSellerIds.add(r.seller_id);

  const items = [];
  const warnings = [];
  for (const p of dataset.products) {
    const todays = prices.get(p.nm_id);
    const our = {
      ...p,
      price: todays?.price_rub ?? p.price_rub ?? null,
      stock: todays?.stock ?? p.stock ?? null,
      in_stock: todays?.in_stock ?? null,
    };
    our.pack = resolvePack(our);
    our.sellerIds = ourSellerIds;
    our.brands = ourBrands;
    our.ourNm = ourNm;
    const ourRows = rows.filter((r) => r.nm_id === p.nm_id);
    our.feedbacks = Math.max(...ourRows.map((r) => r.feedbacks ?? -1), -1) >= 0 ? Math.max(...ourRows.map((r) => r.feedbacks ?? -1)) : null;
    our.rating = Math.max(...ourRows.map((r) => r.rating ?? -1), -1) >= 0 ? Math.max(...ourRows.map((r) => r.rating ?? -1)) : null;
    our.position = ourRows.length ? Math.min(...ourRows.map((r) => r.position ?? Infinity)) : null;
    if (!Number.isFinite(our.position)) our.position = null;

    let queries = dataset.queries.get(p.nm_id);
    if (!queries || !queries.size) queries = queriesByNm.get(p.nm_id) ?? new Set();
    const candRows = new Map();
    for (const q of queries) {
      for (const r of byQuery.get(q) ?? []) {
        if (r.nm_id === p.nm_id) continue;
        if (!candRows.has(r.nm_id)) candRows.set(r.nm_id, []);
        candRows.get(r.nm_id).push(r);
      }
    }
    const excluded = new Set(overrides[p.nm_id]?.excluded ?? []);
    const competitors = [];
    for (const [nm, crows] of candRows) {
      const cand = mergeCandidate(crows, prices.get(nm));
      const res = classifyCandidate(our, cand, rules);
      if (!res) continue;
      res.seller_name = cand.seller_name;
      res.category = cand.category;
      if (excluded.has(nm)) {
        res.autoLabel = res.label;
        res.label = 'not';
        res.reasons = ['Վաճառողը հանել է ցանկից', ...res.reasons];
        res.excluded = true;
      }
      // what changed since the previous day
      const prevPrice = prevPrices.get(nm)?.price_rub ?? lastPrice(prevIndex.byQuery, cand.queries, nm);
      if (prevPrice !== null && prevPrice !== undefined && cand.price !== null && prevPrice !== cand.price) {
        res.priceChange = Math.round(cand.price - prevPrice);
        res.priceChangePct = Math.round(((cand.price - prevPrice) / prevPrice) * 1000) / 10;
      }
      const prevStock = prevPrices.get(nm)?.in_stock;
      if (prevStock === true && cand.in_stock === false) res.wentOutOfStock = true;
      if (prevStock === false && cand.in_stock !== false) res.cameBackInStock = true;
      competitors.push(res);
    }
    const sorted = sortCompetitors(competitors);
    const rec = recommend(our, sorted, rules);
    if (our.price === null) warnings.push(`${p.nm_id} ${p.name}: ${day ?? ''} օրվա գինը չկա`);
    const prevOur = prevPrices.get(p.nm_id)?.price_rub ?? null;
    items.push({
      nm_id: p.nm_id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      price: our.price,
      cost_rub: p.cost_rub ?? null,
      prevPrice: prevOur,
      stock: our.stock,
      orders_per_day: our.orders_per_day,
      position: our.position,
      rating: our.rating,
      feedbacks: our.feedbacks,
      pack: our.pack,
      queries: [...queries],
      competitors: sorted,
      ...rec,
      changes: sorted.filter((c) => c.priceChange || c.wentOutOfStock || c.cameBackInStock).length,
    });
  }

  items.sort((a, b) => b.risk - a.risk || b.severity - a.severity || (b.lossMaking ? 1 : 0) - (a.lossMaking ? 1 : 0));
  items.forEach((it, i) => (it.rank = i + 1));

  const summary = {
    date: day,
    prevDate: prevDay,
    searchDate: searchDay,
    products: items.length,
    needAction: items.filter((i) => i.action !== 'hold').length,
    lossMaking: items.filter((i) => i.lossMaking).length,
    totalRisk: items.reduce((s, i) => s + i.risk, 0),
    byAction: Object.fromEntries(['lower', 'raise', 'no_price_war', 'restock', 'withdraw', 'hold'].map((a) => [a, items.filter((i) => i.action === a).length])),
    noPrice: items.filter((i) => i.price === null).length,
    noCost: items.filter((i) => i.cost_rub === null || i.cost_rub === undefined).length,
  };
  return { date: day, dates, items, summary, warnings: [...dataset.warnings, ...warnings] };
}

function lastPrice(byQuery, queries, nm) {
  for (const q of queries) {
    const r = (byQuery.get(q) ?? []).filter((x) => x.nm_id === nm && Number.isFinite(x.price_rub));
    if (r.length) return r[r.length - 1].price_rub;
  }
  return null;
}
