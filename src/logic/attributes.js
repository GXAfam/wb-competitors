// "Same need" detection: product type and decisive attributes from names and categories.

function lower(s) {
  return String(s ?? '').toLowerCase().replace(/ё/g, 'е');
}

/** Product type key from the explicit category or from name keywords. */
export function detectType(item, rules) {
  const name = lower(item.name);
  const category = lower(item.category);
  for (const t of rules.types ?? []) {
    for (const kw of t.keywords) {
      const k = lower(kw);
      if (category && category.includes(k.trim())) return t.key;
    }
  }
  for (const t of rules.types ?? []) {
    for (const kw of t.keywords) {
      if (name.includes(lower(kw))) return t.key;
    }
  }
  if (category) return `cat:${category}`;
  return null;
}

/** Set of attribute keys whose keywords appear in the name. */
export function extractAttributes(item, rules) {
  const text = `${lower(item.name)} ${lower(item.category)}`;
  const found = new Set();
  for (const a of rules.attributes ?? []) {
    if (a.keywords.some((kw) => text.includes(lower(kw)))) found.add(a.key);
  }
  return found;
}

export function typeLabel(key, rules) {
  const t = (rules.types ?? []).find((x) => x.key === key);
  if (t) return t.label;
  if (key && key.startsWith('cat:')) return key.slice(4);
  return key ?? '—';
}

export function attributeLabel(key, rules) {
  return (rules.attributes ?? []).find((a) => a.key === key)?.label ?? key;
}

/**
 * Compare need between our product and a candidate.
 * Returns { same: bool, partial: bool, reasons: [] }.
 * - different type, or a mustMatch attribute present on one side only -> not the same need
 * - a non-mustMatch attribute differs -> partial (neighbour)
 */
export function compareNeed(our, cand, rules) {
  const reasons = [];
  const ourType = detectType(our, rules);
  const candType = detectType(cand, rules);
  if (ourType && candType && ourType !== candType) {
    reasons.push(`Այլ տեսակ՝ ${typeLabel(candType, rules)}, մերը՝ ${typeLabel(ourType, rules)}`);
    return { same: false, partial: false, reasons, ourType, candType };
  }
  if (!candType && ourType) {
    reasons.push('Տեսակը անունից չի հասկացվում');
  }
  const ourAttrs = extractAttributes(our, rules);
  const candAttrs = extractAttributes(cand, rules);
  let partial = false;
  let diffs = 0;
  for (const a of rules.attributes ?? []) {
    const o = ourAttrs.has(a.key);
    const c = candAttrs.has(a.key);
    if (o === c) continue;
    const who = c ? 'մրցակիցը' : 'մերը';
    if (a.mustMatch) {
      reasons.push(`«${a.label}» ունի միայն ${who}. փոխարինող չէ`);
      return { same: false, partial: false, reasons, ourType, candType };
    }
    partial = true;
    diffs++;
    reasons.push(`«${a.label}» ունի միայն ${who}. փոխարինում է մասամբ`);
  }
  // Variant / flavour: the descriptive words of our name should mostly appear in the candidate.
  const minOverlap = rules.variantOverlapMin ?? 0.6;
  const typeKey = ourType ?? candType;
  const ourWords = descriptorStems(our.name, rules, typeKey, our.brand);
  const candWords = descriptorStems(cand.name, rules, typeKey, cand.brand);
  if (ourWords.size && candWords.size) {
    const shared = [...ourWords.keys()].filter((w) => candWords.has(w)).length;
    const overlap = shared / ourWords.size;
    if (overlap < minOverlap) {
      partial = true;
      diffs++;
      const missing = [...ourWords.entries()].filter(([w]) => !candWords.has(w)).map(([, word]) => word);
      reasons.push(`Այլ համ կամ տարատեսակ. մերի «${missing.join(', ')}»-ը նրա անվան մեջ չկա. փոխարինում է մասամբ`);
    }
  }
  return { same: true, partial, diffs, reasons, ourType, candType };
}

const STOP = new Set(['с', 'со', 'в', 'во', 'и', 'для', 'на', 'из', 'по', 'без', 'набор', 'упаковка', 'шт', 'штук', 'г', 'гр', 'кг', 'грамм', 'x', 'х', 'от', 'к', 'подарок', 'подарочный', 'вкусный', 'натуральный', 'отборный', 'премиум']);
const stem = (w) => w.slice(0, 5);

/**
 * Descriptive words of a name as Map(stem -> word): no numbers, units, stop words, brand,
 * and no generic noun of the pair's type ("конфеты", "орехи") — those are shared anyway.
 * Variant words such as "трюфели" or "кешью" are kept on purpose: they are the flavour.
 */
export function descriptorStems(name, rules, typeKey = null, brand = '') {
  const t = (rules.types ?? []).find((x) => x.key === typeKey);
  const generic = new Set(
    t ? lower(t.label).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2).map(stem) : [],
  );
  const brandStems = new Set(lower(brand).split(/\s+/).filter((w) => w.length > 2).map(stem));
  const out = new Map();
  for (const w of lower(name).replace(/[^\p{L}\s]/gu, ' ').split(/\s+/)) {
    if (w.length <= 2 || STOP.has(w)) continue;
    const s = stem(w);
    if (generic.has(s) || brandStems.has(s)) continue;
    if (!out.has(s)) out.set(s, w);
  }
  return out;
}
