// Builds a stratified sample of (our product, candidate card) pairs for BLIND labelling.
// The sample shows only what a seller would see on WB: names, prices, pack, position, stock,
// rating, reviews and whether the seller is us. It does NOT show our labels or rules.
// Output: data/gold/label-sample.json (input for a labeller) and data/gold/label-sample.csv.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runAnalysis, DATA } from './lib-node.mjs';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(Number(process.argv[2] ?? 7));
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// args: [seed] [outName] [howManyProducts]; products already present in data/gold/ are skipped (held-out sample)
const seed = Number(process.argv[2] ?? 7);
const outName = process.argv[3] ?? '.label-sample.json';
const howMany = Number(process.argv[4] ?? 30);
const { ds, result } = runAnalysis();
const seen = new Set(ds.gold.map((g) => g.our_nm_id));
const products = shuffle(result.items.filter((i) => !seen.has(i.nm_id))).slice(0, howMany);
const pairs = [];
for (const it of products) {
  const byLabel = {};
  for (const c of it.competitors) (byLabel[c.failed ?? c.label] ??= []).push(c);
  // up to one card per outcome bucket, so easy and disputed cases are both present
  const picks = [];
  for (const k of shuffle(Object.keys(byLabel))) {
    if (picks.length >= 3) break;
    picks.push(byLabel[k][Math.floor(rnd() * byLabel[k].length)]);
  }
  for (const c of picks) {
    pairs.push({
      pair_id: `${it.nm_id}-${c.nm_id}`,
      our_nm_id: it.nm_id,
      our_name: it.name,
      our_price_rub: it.price,
      cand_nm_id: c.nm_id,
      cand_name: c.name,
      cand_brand: c.brand,
      cand_price_rub: c.price,
      cand_seller_is_us: c.label === 'ours',
      cand_search_position: c.position,
      cand_in_stock: c.in_stock !== false,
      cand_rating: c.rating,
      cand_reviews: c.feedbacks,
    });
  }
}
mkdirSync(join(DATA, 'gold'), { recursive: true });
writeFileSync(join(DATA, '..', 'scripts', outName), JSON.stringify(shuffle(pairs), null, 1));
console.log(`pairs: ${pairs.length} from ${products.length} products`);
