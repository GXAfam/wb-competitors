// End-to-end: raw messy files in, ranked actions out; new day / new product without code changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDataset, analyze, detectKind, evaluate } from '../src/logic/index.js';

const rules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8'));
const columns = JSON.parse(readFileSync(new URL('../data/columns.json', import.meta.url), 'utf8'));

const products = `Артикул WB;Название;Бренд;Себестоимость, ₽;Мин. прибыль, ₽;Остаток;Заказов в день
111;Конфеты трюфели, 1 кг;Сладкий Двор;"300,00";50;400;10
`;
const searchDay1 = `Запрос;Позиция;Артикул;Название;Бренд;ID продавца;Цена;Наличие
конфеты трюфели;3;111;Конфеты трюфели, 1 кг;Сладкий Двор;1;"900 ₽";да
конфеты трюфели;1;222;Конфеты трюфели, 500 г;Чужой;2;"400 ₽";да
конфеты трюфели;2;333;Конфеты трюфели, 1 кг;Другой;3;"820 ₽";да
конфеты трюфели;2;333;Конфеты трюфели, 1 кг;Другой;3;"820 ₽";да
конфеты трюфели;4;444;Шоколад горький, 100 г;Третий;4;"150 ₽";да
конфеты трюфели;150;555;Конфеты трюфели, 1 кг;Далекий;5;"700 ₽";да
`;
const prices = (date, p222) => `date,nm_id,price,in_stock
${date},111,900,1
${date},222,${p222},1
${date},333,820,1
`;

const files = () => [
  { name: 'products.csv', text: products },
  { name: 'search_2026-12-01.csv', text: searchDay1 },
  { name: 'prices_2026-12-01.csv', text: prices('2026-12-01', 400) },
];

test('detectKind recognises files by their columns, not by file names', () => {
  assert.equal(detectKind(['nm_id', 'name', 'cost_rub']), 'products');
  assert.equal(detectKind(['query', 'position', 'nm_id']), 'search');
  assert.equal(detectKind(['date', 'nm_id', 'price_rub']), 'prices');
  assert.equal(detectKind(['our_nm_id', 'cand_nm_id', 'label']), 'gold');
});

test('messy files: duplicates merged, own card excluded, verdicts and reasons present', () => {
  const ds = buildDataset(files(), { columns });
  assert.equal(ds.products.length, 1);
  const res = analyze(ds, { rules });
  const it = res.items[0];
  const by = Object.fromEntries(it.competitors.map((c) => [c.nm_id, c]));
  assert.equal(it.competitors.filter((c) => c.nm_id === '333').length, 1, 'duplicate row merged');
  assert.equal(by['333'].label, 'direct');
  assert.equal(by['222'].label, 'direct'); // 400 for 500 g = 800 per kg
  assert.equal(by['444'].label, 'not');
  assert.equal(by['555'].label, 'not');
  assert.ok(!by['111'], 'our own article is not its own competitor');
  for (const c of it.competitors) assert.ok(c.reasons.length > 0);
});

test('a new day of prices changes the advice without code changes', () => {
  const day1 = analyze(buildDataset(files(), { columns }), { rules });
  assert.equal(day1.items[0].action, 'lower');
  const withDay2 = [...files(), { name: 'prices_2026-12-02.csv', text: prices('2026-12-02', 520).replace(/,820,/, ',990,') }];
  const day2 = analyze(buildDataset(withDay2, { columns }), { rules });
  assert.equal(day2.date, '2026-12-02');
  const c222 = day2.items[0].competitors.find((c) => c.nm_id === '222');
  assert.equal(c222.price, 520);
  assert.equal(c222.priceChange, 120);
  assert.notEqual(day2.items[0].action, 'lower');
});

test('a new product row is picked up automatically', () => {
  const more = products + `666;Конфеты трюфели, 500 г;Сладкий Двор;150;30;100;3\n`;
  const ds = buildDataset([{ name: 'products.csv', text: more }, ...files().slice(1)], { columns });
  const res = analyze(ds, { rules });
  assert.equal(res.items.length, 2);
  const it666 = res.items.find((i) => i.nm_id === '666');
  // our two cards see each other as "ours" through the seller id learned from search
  assert.ok(res.items.find((i) => i.nm_id === '111'));
  assert.ok(it666);
});

test('unknown column names are reported, not crashed on', () => {
  const ds = buildDataset([{ name: 'weird.csv', text: 'foo,bar\n1,2\n' }], { columns });
  assert.equal(ds.warnings.length, 1);
});

test('seller exclusions override the automatic label', () => {
  const ds = buildDataset(files(), { columns });
  const res = analyze(ds, { rules, overrides: { 111: { excluded: ['333'] } } });
  const c = res.items[0].competitors.find((x) => x.nm_id === '333');
  assert.equal(c.label, 'not');
  assert.equal(c.excluded, true);
});

test('accuracy: confusion matrix and mismatches against a gold set', () => {
  const res = analyze(buildDataset(files(), { columns }), { rules });
  const gold = [
    { our_nm_id: '111', cand_nm_id: '333', label: 'direct' },
    { our_nm_id: '111', cand_nm_id: '444', label: 'not' },
    { our_nm_id: '111', cand_nm_id: '555', label: 'direct' }, // we say "not": a recorded miss
  ];
  const ev = evaluate(res.items, gold);
  assert.equal(ev.n, 3);
  assert.equal(ev.mismatches.length, 1);
  assert.equal(ev.direct.tp, 1);
  assert.equal(ev.direct.fn, 1);
  assert.equal(ev.direct.precision, 1);
  assert.equal(ev.direct.recall, 0.5);
});
