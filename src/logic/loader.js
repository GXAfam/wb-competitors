// Turns raw CSV files of unknown shape into one typed dataset.
// Column names are matched through data/columns.json aliases, so a new
// column spelling needs a config line, not code.

import { parseCsv, parseNumber, parseBool, parseDate, normKey } from './parse.js';

export function buildAliasIndex(columns) {
  const idx = new Map();
  for (const [canon, aliases] of Object.entries(columns ?? {})) {
    if (canon.startsWith('$')) continue;
    idx.set(normKey(canon), canon);
    for (const a of aliases ?? []) idx.set(normKey(a), canon);
  }
  return idx;
}

/** Rename keys of every row to canonical names. Unknown columns are kept, lower-cased. */
export function mapColumns(rows, columns) {
  const idx = buildAliasIndex(columns);
  return rows.map((r) => {
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      const canon = idx.get(normKey(k)) ?? normKey(k);
      if (!(canon in o) || o[canon] === '') o[canon] = v;
    }
    return o;
  });
}

/** Which kind of file is this, judged by its canonical columns (file name is a fallback hint). */
export function detectKind(keys, fileName = '') {
  const has = (k) => keys.includes(k);
  if (has('our_nm_id') && has('cand_nm_id')) return 'gold';
  if (has('query') && has('position')) return 'search';
  if (has('query') && has('nm_id')) return 'queries';
  if (has('nm_id') && has('price_rub') && has('date') && !has('cost_rub')) return 'prices';
  if (has('nm_id') && (has('cost_rub') || has('name'))) return 'products';
  const fn = fileName.toLowerCase();
  if (/gold|эталон|разметк|competitors/.test(fn)) return 'gold';
  if (/search|поиск|выдача/.test(fn)) return 'search';
  if (/price|цен/.test(fn)) return 'prices';
  if (/product|товар/.test(fn)) return 'products';
  return 'unknown';
}

export function dateFromFileName(name) {
  const m1 = String(name).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m1) return `${m1[1]}-${m1[2]}-${m1[3]}`;
  const m2 = String(name).match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (m2) return `${m2[3]}-${m2[2]}-${m2[1]}`;
  return null;
}

const LABEL_WORDS = {
  direct: ['direct', 'ուղիղ', 'ուղիղ մրցակից', 'прямой', 'конкурент', 'competitor', 'да', 'yes', '1'],
  neighbor: ['neighbor', 'neighbour', 'հարևան', 'сосед', 'частично', 'partial'],
  not: ['not', 'ոչ', 'ոչ մրցակից', 'не конкурент', 'нет', 'no', '0', 'none'],
  ours: ['ours', 'մերը', 'наш', 'our', 'own', 'self'],
};

export function normalizeLabel(v) {
  const s = normKey(v);
  if (!s) return null;
  for (const [label, words] of Object.entries(LABEL_WORDS)) {
    if (words.includes(s)) return label;
  }
  for (const [label, words] of Object.entries(LABEL_WORDS)) {
    if (words.some((w) => w.length > 2 && s.includes(w))) return label;
  }
  return null;
}

const id = (v) => {
  const s = String(v ?? '').trim();
  return s ? s.replace(/\.0$/, '') : '';
};
const num = (v) => parseNumber(v);
const str = (v) => String(v ?? '').trim();

export function typeProducts(rows) {
  return rows
    .filter((r) => id(r.nm_id))
    .map((r) => ({
      nm_id: id(r.nm_id),
      name: str(r.name),
      brand: str(r.brand),
      category: str(r.category),
      seller_id: id(r.seller_id),
      weight_g: num(r.weight_g),
      pieces: num(r.pieces),
      price_rub: num(r.price_rub),
      stock: num(r.stock),
      orders_per_day: num(r.orders_per_day),
      cost_rub: num(r.cost_rub),
      min_profit_rub: num(r.min_profit_rub),
      min_profit_pct: num(r.min_profit_pct),
      commission_pct: num(r.commission_pct),
      logistics_rub: num(r.logistics_rub),
      returns_pct: num(r.returns_pct),
      tax_pct: num(r.tax_pct),
      ads_pct: num(r.ads_pct),
    }));
}

export function typeSearch(rows, fallbackDate) {
  return rows
    .filter((r) => id(r.nm_id) && str(r.query))
    .map((r) => ({
      date: parseDate(r.date) ?? fallbackDate,
      query: str(r.query),
      position: num(r.position),
      nm_id: id(r.nm_id),
      name: str(r.name),
      brand: str(r.brand),
      category: str(r.category),
      seller_id: id(r.seller_id),
      seller_name: str(r.seller_name),
      price_rub: num(r.price_rub),
      rating: num(r.rating),
      feedbacks: num(r.feedbacks),
      in_stock: parseBool(r.in_stock),
      delivery_hours: num(r.delivery_hours),
    }));
}

export function typePrices(rows, fallbackDate) {
  return rows
    .filter((r) => id(r.nm_id))
    .map((r) => ({
      date: parseDate(r.date) ?? fallbackDate,
      nm_id: id(r.nm_id),
      price_rub: num(r.price_rub),
      in_stock: parseBool(r.in_stock),
      stock: num(r.stock),
    }));
}

export function typeGold(rows) {
  return rows
    .filter((r) => id(r.our_nm_id) && id(r.cand_nm_id))
    .map((r) => ({
      our_nm_id: id(r.our_nm_id),
      cand_nm_id: id(r.cand_nm_id),
      label: normalizeLabel(r.label),
      note: str(r.note),
    }))
    .filter((r) => r.label);
}

export function typeQueries(rows) {
  return rows.filter((r) => id(r.nm_id) && str(r.query)).map((r) => ({ nm_id: id(r.nm_id), query: str(r.query) }));
}

/**
 * files: [{ name, text }] (CSV). Returns a typed dataset.
 * Later files win over earlier ones for the same (date, nm_id) so a corrected re-upload replaces data.
 */
export function buildDataset(files, { columns } = {}) {
  const ds = {
    products: [],
    queries: new Map(),
    search: new Map(),
    prices: new Map(),
    gold: [],
    dates: [],
    files: [],
    warnings: [],
  };
  const productIndex = new Map();
  for (const f of files) {
    let raw;
    try {
      raw = parseCsv(f.text);
    } catch (e) {
      ds.warnings.push(`${f.name}: CSV-ը չի կարդացվում (${e.message})`);
      continue;
    }
    if (!raw.length) {
      ds.warnings.push(`${f.name}: դատարկ ֆայլ`);
      continue;
    }
    const rows = mapColumns(raw, columns);
    const kind = detectKind(Object.keys(rows[0]), f.name);
    const fallbackDate = dateFromFileName(f.name) ?? 'undated';
    let count = 0;
    if (kind === 'products') {
      for (const p of typeProducts(rows)) {
        productIndex.set(p.nm_id, { ...(productIndex.get(p.nm_id) ?? {}), ...stripNulls(p) });
        count++;
      }
    } else if (kind === 'search') {
      for (const s of typeSearch(rows, fallbackDate)) {
        if (!ds.search.has(s.date)) ds.search.set(s.date, []);
        ds.search.get(s.date).push(s);
        count++;
      }
    } else if (kind === 'prices') {
      for (const p of typePrices(rows, fallbackDate)) {
        if (!ds.prices.has(p.date)) ds.prices.set(p.date, new Map());
        ds.prices.get(p.date).set(p.nm_id, { ...(ds.prices.get(p.date).get(p.nm_id) ?? {}), ...stripNulls(p) });
        count++;
      }
    } else if (kind === 'gold') {
      const typed = typeGold(rows);
      ds.gold.push(...typed);
      count = typed.length;
    } else if (kind === 'queries') {
      for (const q of typeQueries(rows)) {
        if (!ds.queries.has(q.nm_id)) ds.queries.set(q.nm_id, new Set());
        ds.queries.get(q.nm_id).add(q.query);
        count++;
      }
    } else {
      ds.warnings.push(`${f.name}: սյունակներից չհասկացա ֆայլի տեսակը (${Object.keys(rows[0]).slice(0, 6).join(', ')})`);
    }
    ds.files.push({ name: f.name, kind, rows: count, date: kind === 'search' || kind === 'prices' ? fallbackDate : null });
  }
  ds.products = [...productIndex.values()];
  const dates = new Set([...ds.search.keys(), ...ds.prices.keys()]);
  dates.delete('undated');
  ds.dates = [...dates].sort();
  if ((ds.search.has('undated') || ds.prices.has('undated')) && ds.dates.length === 0) ds.dates = ['undated'];
  return ds;
}

function stripNulls(o) {
  const r = {};
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== '') r[k] = v;
  return r;
}
