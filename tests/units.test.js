import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePack, equivalentPrice, chooseBasis } from '../src/logic/units.js';

test('parsePack reads Cyrillic units (regression: \\b does not work after "г")', () => {
  assert.deepEqual(parsePack('Мармелад желейный, 1 кг'), { weightG: 1000, pieces: null });
  assert.deepEqual(parsePack('Мармелад 500 г'), { weightG: 500, pieces: null });
  assert.deepEqual(parsePack('Чипсы 150г'), { weightG: 150, pieces: null });
  assert.deepEqual(parsePack('Орехи 0,5 кг'), { weightG: 500, pieces: null });
  assert.deepEqual(parsePack('Печенье 300 гр.'), { weightG: 300, pieces: null });
  assert.deepEqual(parsePack('Шоколад 100 g'), { weightG: 100, pieces: null });
});

test('parsePack: bundles and pieces', () => {
  assert.deepEqual(parsePack('Конфеты 2 x 150 г'), { weightG: 300, pieces: 2 });
  assert.deepEqual(parsePack('Вафли 3х200 г'), { weightG: 600, pieces: 3 }); // Cyrillic "х"
  assert.deepEqual(parsePack('Набор 250 г x 2'), { weightG: 500, pieces: 2 });
  // a small weight next to a count is per piece
  assert.deepEqual(parsePack('Батончик протеиновый, 60 г, 12 шт'), { weightG: 720, pieces: 12 });
  // a big weight next to a count is the total
  assert.deepEqual(parsePack('Конфеты ассорти 200 г, 20 шт'), { weightG: 200, pieces: 20 });
  assert.deepEqual(parsePack('Без веса'), { weightG: null, pieces: null });
});

test('equivalentPrice rescales the candidate to our pack size', () => {
  const our = { weightG: 1000, pieces: null };
  const cand = { weightG: 500, pieces: null };
  assert.equal(chooseBasis(our, cand), 'kg');
  assert.deepEqual(equivalentPrice(180, cand, our), { basis: 'kg', equiv: 360 });
  // no weights: falls back to per piece, then per item
  assert.deepEqual(equivalentPrice(300, { weightG: null, pieces: 6 }, { weightG: null, pieces: 12 }), { basis: 'piece', equiv: 600 });
  assert.deepEqual(equivalentPrice(300, { weightG: null, pieces: null }, { weightG: 200, pieces: null }), { basis: 'item', equiv: 300 });
});
