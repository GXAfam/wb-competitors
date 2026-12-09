import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyCandidate } from '../src/logic/classify.js';
import { compareNeed, descriptorStems } from '../src/logic/attributes.js';
import { resolvePack } from '../src/logic/units.js';

const fileRules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8'));
// Tests pin the thresholds they check, so tuning data/rules.json does not silently change what is tested.
const rules = { ...fileRules, priceBand: { min: 0.6, max: 1.3 }, priceWatchBand: { min: 0.4, max: 1.7 }, maxPartialDiffs: 2 };

const our = (over = {}) => {
  const o = { nm_id: '1', name: 'Конфеты трюфели, 1 кг', brand: 'Сладкий Двор', price: 900, sellerIds: new Set(['100']), brands: new Set(['сладкий двор']), ...over };
  o.pack = resolvePack(o);
  return o;
};
const cand = (over = {}) => {
  const c = { nm_id: '2', name: 'Конфеты трюфели, 1 кг', brand: 'Другой', seller_id: '200', price: 850, position: 5, in_stock: true, ...over };
  c.pack = resolvePack(c);
  return c;
};

test('identical product, visible, close price, in stock -> direct', () => {
  const r = classifyCandidate(our(), cand(), rules);
  assert.equal(r.label, 'direct');
  assert.ok(r.reasons[0].includes('5-րդ'));
});

test('same seller -> ours (cannibalisation), whatever the price', () => {
  assert.equal(classifyCandidate(our(), cand({ seller_id: '100', price: 10 }), rules).label, 'ours');
  // no seller id on the row: fall back to brand
  assert.equal(classifyCandidate(our(), cand({ seller_id: '', brand: 'Сладкий Двор' }), rules).label, 'ours');
});

test('different product type -> not (filter 1)', () => {
  const r = classifyCandidate(our(), cand({ name: 'Шоколад молочный, 1 кг' }), rules);
  assert.equal(r.label, 'not');
  assert.equal(r.failed, 'need');
});

test('gift box vs everyday pack -> not; sugar-free vs normal -> not', () => {
  assert.equal(classifyCandidate(our(), cand({ name: 'Подарочный набор: конфеты трюфели в коробке, 1 кг' }), rules).label, 'not');
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели без сахара, 1 кг' }), rules).label, 'not');
});

test('beyond top-N in search -> not (filter 2)', () => {
  const r = classifyCandidate(our(), cand({ position: 140 }), rules);
  assert.equal(r.label, 'not');
  assert.equal(r.failed, 'visible');
});

test('price band is checked per kg, both edges (filter 3)', () => {
  // 500 g at 300 = 600 per kg = 0.67 of our 900 -> inside the band
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 500 г', price: 300 }), rules).label, 'direct');
  // 500 g at 250 = 500 per kg = 0.56 -> below the band: not direct (watched as a neighbor, see next test)
  const cheap = classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 500 г', price: 250 }), rules);
  assert.notEqual(cheap.label, 'direct');
  assert.equal(cheap.failed, 'price');
  // 1.8 x our price -> too expensive even to watch
  assert.equal(classifyCandidate(our(), cand({ price: 1620 }), rules).label, 'not');
});

test('same product just outside the band -> neighbor (watch band), far outside -> not', () => {
  const dear = classifyCandidate(our(), cand({ price: 1260 }), rules); // 1.4
  assert.equal(dear.label, 'neighbor');
  assert.equal(dear.failed, 'price');
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 500 г', price: 200 }), rules).label, 'neighbor'); // 0.44
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 500 г', price: 150 }), rules).label, 'not'); // 0.33
});

test('two partial differences at once (other flavour and other pack) -> not', () => {
  const r = classifyCandidate(our(), cand({ name: 'Конфеты пралине с фундуком, 5 x 1 кг', price: 4500 }), rules);
  assert.equal(r.label, 'not');
  assert.equal(r.failed, 'need');
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты пралине с фундуком, 5 x 1 кг', price: 4500 }), { ...rules, maxPartialDiffs: 0 }).label, 'neighbor');
});

test('out of stock -> neighbor, not direct (filter 4)', () => {
  const r = classifyCandidate(our(), cand({ in_stock: false }), rules);
  assert.equal(r.label, 'neighbor');
  assert.equal(r.failed, 'stock');
});

test('different flavour of the same type -> neighbor', () => {
  const r = classifyCandidate(our(), cand({ name: 'Конфеты пралине с фундуком, 1 кг' }), rules);
  assert.equal(r.label, 'neighbor');
  assert.ok(r.reasons.some((x) => x.includes('трюфели')));
});

test('very different pack size -> neighbor', () => {
  const r = classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 150 г', price: 135 }), rules);
  assert.equal(r.label, 'neighbor');
});

test('descriptor words keep the flavour and drop the generic noun', () => {
  const words = [...descriptorStems('Орехи кешью жареный, 200 г', rules, 'nuts').values()];
  assert.deepEqual(words, ['кешью', 'жареный']);
  assert.equal(compareNeed({ name: 'Орехи кешью жареный' }, { name: 'Орехи фундук жареный' }, rules).partial, true);
});

test('changing a threshold in rules changes the verdict without code', () => {
  const wide = { ...rules, priceBand: { min: 0.5, max: 1.3 } };
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 500 г', price: 250 }), rules).label, 'neighbor');
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели, 500 г', price: 250 }), wide).label, 'direct');
  const strictGift = { ...rules, attributes: rules.attributes.map((a) => (a.key === 'gift_box' ? { ...a, mustMatch: false } : a)) };
  assert.equal(classifyCandidate(our(), cand({ name: 'Конфеты трюфели в коробке, 1 кг' }), strictGift).label, 'neighbor');
});
