import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priceFloor, profitAt, recommend } from '../src/logic/pricing.js';

const rules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8'));

// commission 20 + tax 7 + ads 5 + returns 2 = 34 %; logistics 60
const product = (over = {}) => ({
  cost_rub: 200,
  min_profit_rub: 50,
  commission_pct: 20,
  tax_pct: 7,
  ads_pct: 5,
  returns_pct: 2,
  logistics_rub: 60,
  price: 600,
  stock: 500,
  orders_per_day: 10,
  ...over,
});
const d = (equiv, over = {}) => ({ label: 'direct', equiv, nm_id: String(equiv), brand: `B${equiv}`, ...over });

test('price floor = (cost + logistics + min profit) / (1 - % costs)', () => {
  const floor = priceFloor(product(), rules);
  assert.ok(Math.abs(floor - 310 / 0.66) < 1e-9);
  // at the floor, profit equals the minimum profit
  assert.ok(Math.abs(profitAt(floor, product(), rules) - 50) < 1e-9);
  // min profit in % of cost when no ₽ value is given
  assert.ok(Math.abs(priceFloor(product({ min_profit_rub: null, min_profit_pct: 10 }), rules) - 280 / 0.66) < 1e-9);
});

test('never recommends a price below the floor', () => {
  const p = product({ price: 520 });
  const floor = priceFloor(p, rules); // ~469.7
  for (const comps of [[d(480), d(490), d(470)], [d(475)], [d(300), d(480)]]) {
    const r = recommend(p, comps, rules);
    if (r.action === 'lower') assert.ok(r.target >= floor, `${r.target} < ${floor}`);
  }
});

test('lower to the market price of direct rivals, capped at max daily drop', () => {
  const r = recommend(product(), [d(520), d(540), d(560)], rules);
  assert.equal(r.action, 'lower');
  assert.equal(r.target, 540);
  const capped = recommend(product({ price: 800 }), [d(520), d(540), d(560)], rules);
  assert.equal(capped.target, 680); // 800 * 0.85
});

test('rivals below our floor are ignored when lowering, and alone they mean "no price war"', () => {
  const p = product();
  const r = recommend(p, [d(300), d(520), d(540), d(560)], rules);
  assert.equal(r.action, 'lower');
  assert.equal(r.target, 540);
  assert.ok(r.reason.includes('1 քարտ'));
  const only = recommend(p, [d(300), d(600), d(610)], rules);
  assert.equal(only.action, 'no_price_war');
  assert.equal(only.target, 600);
});

test('selling below the floor: raise if the market allows, withdraw if it does not', () => {
  const raise = recommend(product({ price: 400 }), [d(500), d(520)], rules);
  assert.equal(raise.action, 'raise');
  assert.equal(raise.lossMaking, true);
  const withdraw = recommend(product({ price: 400 }), [d(380), d(390), d(400)], rules);
  assert.equal(withdraw.action, 'withdraw');
});

test('we are the cheapest by a margin -> raise, but not above the nearest rival', () => {
  const r = recommend(product({ price: 500 }), [d(600), d(650)], rules);
  assert.equal(r.action, 'raise');
  assert.ok(r.target > 500 && r.target < 600);
});

test('stock runs out within restockDays -> restock, price untouched', () => {
  const r = recommend(product({ stock: 30 }), [d(520)], rules);
  assert.equal(r.action, 'restock');
  assert.equal(r.target, 600);
});

test('rivals out of stock and no direct left -> raise', () => {
  const r = recommend(product(), [{ label: 'neighbor', failed: 'stock', equiv: 550 }], rules);
  assert.equal(r.action, 'raise');
});

test('missing cost or price -> no price advice', () => {
  assert.equal(recommend(product({ cost_rub: null }), [d(500)], rules).action, 'hold');
  assert.equal(recommend(product({ price: null }), [d(500)], rules).action, 'hold');
});
