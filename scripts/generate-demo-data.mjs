// Generates a deterministic DEMO dataset shaped like the one the employer promised:
// ~100 sweets/snacks products, raw unsorted WB search results, prices for several days,
// invented cost and minimum profit. All brands, sellers and article numbers are invented.
//
// The files are deliberately messy: mixed column names (RU/EN), ; and , delimiters,
// "1 299 ₽" and "1299,00" price formats, duplicate rows, missing values, shuffled order.
//
// Usage: node scripts/generate-demo-data.mjs  (writes into data/)

import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261209);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const chance = (p) => rnd() < p;
function gauss() {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const OUR = { seller_id: '1000001', seller_name: 'ИП Сладкий Двор', brand: 'Сладкий Двор' };

const TYPES = [
  { key: 'candy', subject: 'Конфеты', base: 950, weights: [150, 200, 250, 300, 500, 1000], variants: ['шоколадные ассорти', 'трюфели', 'пралине с фундуком', 'ирис сливочный'] },
  { key: 'chocolate', subject: 'Шоколад', base: 1150, weights: [80, 90, 100, 200], variants: ['молочный с орехами', 'горький 70%', 'белый с кокосом'] },
  { key: 'chips', subject: 'Чипсы', base: 820, weights: [70, 90, 140, 150, 200], variants: ['картофельные со сметаной', 'картофельные с солью', 'кукурузные начос'] },
  { key: 'nuts', subject: 'Орехи', base: 1600, weights: [100, 200, 250, 500, 1000], variants: ['кешью жареный', 'миндаль сырой', 'фисташки соленые', 'фундук жареный'] },
  { key: 'cookies', subject: 'Печенье', base: 520, weights: [150, 200, 300, 400, 500], variants: ['овсяное', 'сахарное', 'с шоколадной крошкой'] },
  { key: 'marmalade', subject: 'Мармелад', base: 620, weights: [150, 200, 300, 500, 1000], variants: ['жевательный фруктовый', 'желейный в сахаре'] },
  { key: 'marshmallow', subject: 'Зефир', base: 560, weights: [250, 300, 400, 500, 1000], variants: ['ванильный', 'в шоколаде'] },
  { key: 'pastila', subject: 'Пастила', base: 1200, weights: [100, 150, 200, 300], variants: ['яблочная', 'белевская'] },
  { key: 'dried_fruit', subject: 'Сухофрукты', base: 780, weights: [200, 300, 500, 1000], variants: ['курага', 'финики', 'чернослив', 'манго сушеное'] },
  { key: 'bar', subject: 'Батончики', base: 1350, weights: [40, 50, 60], variants: ['протеиновый', 'ореховый'], piecesPack: [1, 6, 12] },
  { key: 'halva', subject: 'Халва', base: 520, weights: [250, 350, 500], variants: ['подсолнечная', 'кунжутная'] },
  { key: 'popcorn', subject: 'Попкорн', base: 950, weights: [40, 100, 150, 250], variants: ['карамельный', 'соленый'] },
  { key: 'crackers', subject: 'Сухарики', base: 640, weights: [40, 80, 100, 200], variants: ['ржаные с чесноком', 'пшеничные с сыром'] },
  { key: 'gingerbread', subject: 'Пряники', base: 430, weights: [300, 400, 500], variants: ['медовые', 'тульский с начинкой'] },
  { key: 'caramel', subject: 'Карамель', base: 480, weights: [100, 200, 250, 500], variants: ['леденцы фруктовые', 'карамель на палочке'] },
];
// Other-type cards that show up in a query by WB's fuzzy search.
const CROSS = {
  candy: ['chocolate', 'caramel'], chocolate: ['candy', 'bar'], chips: ['crackers', 'popcorn'], nuts: ['dried_fruit', 'bar'],
  cookies: ['gingerbread', 'crackers'], marmalade: ['pastila', 'marshmallow'], marshmallow: ['pastila', 'marmalade'],
  pastila: ['marshmallow', 'marmalade'], dried_fruit: ['nuts', 'pastila'], bar: ['chocolate', 'nuts'], halva: ['candy', 'cookies'],
  popcorn: ['chips', 'caramel'], crackers: ['chips', 'cookies'], gingerbread: ['cookies', 'marshmallow'], caramel: ['candy', 'marmalade'],
};

const BRANDS = ['Медовый Край', 'Ореховый Сад', 'Хрустим', 'ВкусноДом', 'Фруктовая Лавка', 'Шокоберри', 'Пастильная №1', 'КрымСласть', 'ЗефирКо', 'НутПарк', 'Snackly', 'Кондитер Плюс', 'Сладкоежка', 'Добрый Пекарь', 'Восточный Базар', 'FitBite', 'Солнечный Сад', 'Бабушкин Рецепт', 'Карамелька', 'Тянучка', 'GoodNut', 'Sweet Lab', 'Белевские мастера', 'Вкус Детства', 'Хрум-Хрум'];
const SELLERS = BRANDS.map((b, i) => ({ id: String(2000000 + i * 137), name: i % 3 === 0 ? `ООО «${b}»` : `ИП ${['Иванов', 'Смирнова', 'Каримов', 'Петренко', 'Алиева', 'Ким', 'Орлов', 'Зайцева'][i % 8]}` }));

let nmCounter = 0;
const usedNm = new Set();
function newNm() {
  let nm;
  do {
    nm = String(int(150000000, 899999999));
  } while (usedNm.has(nm));
  usedNm.add(nm);
  nmCounter++;
  return nm;
}

const fmtWeight = (g) => (g >= 1000 ? `${g / 1000} кг` : `${g} г`);

function makeName(type, variant, weight, { gift = false, sugarFree = false, pieces = null, multi = null } = {}) {
  const subj = type.subject;
  let core = `${subj} ${variant}`;
  if (type.key === 'bar') core = `Батончик ${variant}`;
  if (gift) core = `Подарочный набор: ${subj.toLowerCase()} ${variant} в коробке`;
  if (sugarFree) core = `${core} без сахара`;
  let size = fmtWeight(weight);
  if (multi) size = `${multi} x ${fmtWeight(weight)}`;
  if (pieces && pieces > 1) size = `${fmtWeight(weight)}, ${pieces} шт`;
  return `${core}, ${size}`;
}

function priceFor(type, totalGrams, factor) {
  // small packs cost more per kilogram
  const sizePremium = 1 + 0.25 * Math.max(0, (250 - totalGrams) / 250);
  const p = (type.base * totalGrams * sizePremium * factor) / 1000;
  return Math.max(39, Math.round(p / 1) );
}

// ---------- competitor pools per type ----------
const pool = new Map(); // typeKey -> cards
for (const t of TYPES) {
  const cards = [];
  for (let i = 0; i < 34; i++) {
    const variant = pick(t.variants);
    const brandIdx = int(0, BRANDS.length - 1);
    const seller = SELLERS[brandIdx];
    const gift = i < 3;
    const sugarFree = i >= 3 && i < 5;
    let weight = pick(t.weights);
    let multi = null;
    let pieces = null;
    if (t.piecesPack) {
      pieces = pick(t.piecesPack);
    } else if (chance(0.12)) {
      multi = pick([2, 3]);
    }
    const totalGrams = weight * (multi ?? 1) * (pieces ?? 1);
    let factor = Math.exp(gauss() * 0.22);
    if (gift) factor *= 1.6;
    if (sugarFree) factor *= 1.35;
    if (chance(0.08)) factor *= 0.55; // dumping seller
    if (chance(0.08)) factor *= 1.9; // premium brand
    cards.push({
      nm_id: newNm(),
      type: t.key,
      variant,
      name: makeName(t, variant, weight, { gift, sugarFree, pieces, multi }),
      brand: BRANDS[brandIdx],
      seller_id: seller.id,
      seller_name: seller.name,
      subject: gift ? 'Наборы конфет' : t.subject,
      weight: totalGrams,
      price: priceFor(t, totalGrams, factor),
      rating: Math.round(between(4.1, 4.95) * 10) / 10,
      feedbacks: Math.round(Math.exp(between(2, 10.5))),
      in_stock: !chance(0.06),
      tags: { gift, sugarFree, multi, pieces, factor },
    });
  }
  pool.set(t.key, cards);
}

// ---------- our products ----------
const products = [];
let pi = 0;
for (const t of TYPES) {
  const count = t.key === 'candy' || t.key === 'nuts' ? 9 : 6;
  for (let i = 0; i < count && products.length < 100; i++) {
    const variant = t.variants[i % t.variants.length];
    const weight = pick(t.weights);
    const pieces = t.piecesPack ? pick(t.piecesPack.filter((x) => x > 1)) : null;
    const totalGrams = weight * (pieces ?? 1);
    const giftOurs = t.key === 'candy' && i === 8;
    const name = makeName(t, variant, weight, { pieces, gift: giftOurs });
    let price = priceFor(t, totalGrams, Math.exp(gauss() * 0.12) * (giftOurs ? 1.6 : 1));
    // cost: usually 40-55 % of price; ~7 products are underwater
    let costShare = between(0.26, 0.4);
    if (pi % 14 === 5) costShare = between(0.62, 0.72); // underwater on purpose
    const cost = Math.round(price * costShare);
    const minProfit = chance(0.5) ? Math.round(between(10, 45)) : null;
    const minProfitPct = minProfit === null ? pick([10, 12, 15]) : null;
    const orders = Math.round(Math.exp(between(-0.7, 3.2)) * 10) / 10;
    let stock = Math.round(orders * between(14, 60));
    if (pi % 11 === 3) stock = Math.round(orders * between(0.5, 4)); // running out
    if (pi % 23 === 7) stock = 0;
    products.push({
      nm_id: newNm(),
      type: t.key,
      variant,
      name,
      brand: OUR.brand,
      subject: giftOurs ? 'Наборы конфет' : t.subject,
      weight: totalGrams,
      pieces,
      price,
      cost,
      minProfit,
      minProfitPct,
      orders,
      stock,
      commission: pick([19, 21, 23, 25]),
      logistics: Math.round(Math.min(85, 18 + price * between(0.05, 0.09))),
      rating: Math.round(between(4.4, 4.95) * 10) / 10,
      feedbacks: Math.round(Math.exp(between(1.5, 7.5))),
      giftOurs,
    });
    pi++;
  }
}
while (products.length < 100) {
  const t = TYPES[products.length % TYPES.length];
  const variant = pick(t.variants);
  const weight = pick(t.weights);
  const price = priceFor(t, weight, 1);
  products.push({
    nm_id: newNm(), type: t.key, variant, name: makeName(t, variant, weight), brand: OUR.brand, subject: t.subject, weight, pieces: null,
    price, cost: Math.round(price * 0.45), minProfit: 40, minProfitPct: null, orders: 2, stock: 60, commission: 21, logistics: 60,
    rating: 4.7, feedbacks: 120, giftOurs: false,
  });
}

// ---------- queries ----------
// Every product is searched by "<subject> <variant>"; products of the same type+variant share a query,
// so our own cards appear next to each other (cannibalisation).
const queries = new Map(); // query -> { type, variant, ours: [] }
for (const p of products) {
  const t = TYPES.find((x) => x.key === p.type);
  const q = `${t.subject.toLowerCase()} ${p.variant}`.replace(/\s+/g, ' ');
  if (!queries.has(q)) queries.set(q, { type: t, variant: p.variant, ours: [] });
  queries.get(q).ours.push(p);
}

const DATES = ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
const SEARCH_DATES = ['2026-12-03', '2026-12-07'];

// price trajectories for every card over the days
const trajectories = new Map();
function traj(card, isOurs) {
  if (trajectories.has(card.nm_id)) return trajectories.get(card.nm_id);
  const days = [];
  let price = card.price;
  let inStock = card.in_stock ?? true;
  const dropDay = !isOurs && chance(0.1) ? int(1, 4) : -1;
  const oosDay = !isOurs && chance(0.07) ? int(2, 4) : -1;
  for (let d = 0; d < DATES.length; d++) {
    if (d > 0) price = Math.round(price * (1 + gauss() * (isOurs ? 0.01 : 0.025)));
    if (d === dropDay) price = Math.round(price * between(0.72, 0.85));
    if (d === oosDay) inStock = false;
    if (!isOurs && d > 0 && !inStock && d !== oosDay && chance(0.3)) inStock = true;
    days.push({ price, in_stock: inStock });
  }
  trajectories.set(card.nm_id, days);
  return days;
}

// ---------- search snapshots ----------
function buildSearch(dateIdx) {
  const rows = [];
  for (const [q, info] of queries) {
    const t = info.type;
    const same = pool.get(t.key);
    const sameVariant = same.filter((c) => c.variant === info.variant);
    const otherVariant = same.filter((c) => c.variant !== info.variant);
    const cross = CROSS[t.key].flatMap((k) => pool.get(k).slice(5, 9));
    const chosen = [
      ...sameVariant,
      ...shuffle([...otherVariant]).slice(0, 8),
      ...shuffle([...cross]).slice(0, 4),
      ...same.filter((c) => c.tags.gift || c.tags.sugarFree),
    ];
    const uniq = [...new Map(chosen.map((c) => [c.nm_id, c])).values()];
    const ranked = shuffle(uniq.map((c) => ({ c, score: Math.log(c.feedbacks + 1) + gauss() * 1.5 })));
    ranked.sort((a, b) => b.score - a.score);
    const entries = ranked.map((r) => ({ card: r.c, ours: false }));
    for (const p of info.ours) {
      const pos = Math.min(entries.length, int(2, 25));
      entries.splice(pos, 0, { card: p, ours: true });
    }
    // fill positions; a third of cards is pushed to page 2-3 (101+) for the visibility filter
    let pos = 1;
    const pageBreak = Math.floor(entries.length * 0.72);
    entries.forEach((e, i) => {
      if (i === pageBreak) pos = int(101, 112);
      const tr = traj(e.card, e.ours)[dateIdx];
      const row = {
        query: q,
        position: pos++ + (chance(0.15) ? int(0, 3) : 0),
        nm_id: e.card.nm_id,
        name: e.card.name,
        brand: e.ours ? OUR.brand : e.card.brand,
        subject: e.card.subject,
        seller_id: e.ours ? OUR.seller_id : e.card.seller_id,
        seller_name: e.ours ? OUR.seller_name : e.card.seller_name,
        price: tr.price,
        rating: e.card.rating,
        feedbacks: e.card.feedbacks,
        in_stock: e.ours ? e.card.stock > 0 : tr.in_stock,
        delivery_hours: pick([24, 36, 48, 72]),
      };
      rows.push(row);
      if (chance(0.04)) rows.push({ ...row, position: row.position + int(1, 3) }); // duplicate, raw scrape
    });
  }
  return shuffle(rows);
}

// ---------- writers ----------
function csv(rows, header, delimiter = ',') {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",;\n\t]/.test(s) || s.includes(delimiter) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header.map((h) => esc(h[0])).join(delimiter), ...rows.map((r) => header.map((h) => esc(h[1](r))).join(delimiter))].join('\n') + '\n';
}
const rubSpace = (n) => `${Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ')} ₽`;
const rubComma = (n) => `${Math.round(n)},00`;

rmSync(join(DATA, 'search'), { recursive: true, force: true });
rmSync(join(DATA, 'prices'), { recursive: true, force: true });
mkdirSync(join(DATA, 'search'), { recursive: true });
mkdirSync(join(DATA, 'prices'), { recursive: true });
mkdirSync(join(DATA, 'gold'), { recursive: true });

// products.csv — Russian headers, semicolon, cost and min profit invented
writeFileSync(
  join(DATA, 'products.csv'),
  csv(
    shuffle([...products]),
    [
      ['Артикул WB', (p) => p.nm_id],
      ['Название', (p) => p.name],
      ['Бренд', (p) => p.brand],
      ['Предмет', (p) => p.subject],
      ['Себестоимость, ₽', (p) => rubComma(p.cost)],
      ['Мин. прибыль, ₽', (p) => (p.minProfit ?? '')],
      ['Мин прибыль, %', (p) => (p.minProfitPct ?? '')],
      ['Комиссия, %', (p) => p.commission],
      ['Логистика, ₽', (p) => p.logistics],
      ['Остаток', (p) => p.stock],
      ['Заказов в день', (p) => String(p.orders).replace('.', ',')],
    ],
    ';',
  ),
);

// search day 1: Russian headers, ; delimiter, "1 299 ₽"
const s1 = buildSearch(0);
writeFileSync(
  join(DATA, 'search', `search_${SEARCH_DATES[0]}.csv`),
  csv(
    s1,
    [
      ['Запрос', (r) => r.query],
      ['Позиция', (r) => r.position],
      ['Артикул', (r) => r.nm_id],
      ['Название', (r) => (chance(0.05) ? r.name.toUpperCase() : r.name)],
      ['Бренд', (r) => r.brand],
      ['Предмет', (r) => (chance(0.1) ? '' : r.subject)],
      ['Продавец', (r) => r.seller_name],
      ['ID продавца', (r) => r.seller_id],
      ['Цена', (r) => (chance(0.02) ? '' : rubSpace(r.price))],
      ['Рейтинг', (r) => String(r.rating).replace('.', ',')],
      ['Отзывы', (r) => r.feedbacks],
      ['Наличие', (r) => (r.in_stock ? 'да' : 'нет')],
    ],
    ';',
  ),
);
// search day 5: English headers, comma delimiter, plain numbers
const s2 = buildSearch(4);
writeFileSync(
  join(DATA, 'search', `search_${SEARCH_DATES[1]}.csv`),
  csv(
    s2,
    [
      ['date', () => SEARCH_DATES[1]],
      ['query', (r) => r.query],
      ['position', (r) => r.position],
      ['nm_id', (r) => r.nm_id],
      ['name', (r) => r.name],
      ['brand', (r) => r.brand],
      ['subject', (r) => r.subject],
      ['supplier_id', (r) => r.seller_id],
      ['price', (r) => r.price],
      ['rating', (r) => r.rating],
      ['feedbacks', (r) => r.feedbacks],
      ['in_stock', (r) => (r.in_stock ? 1 : 0)],
    ],
    ',',
  ),
);

// prices per day for our products and every card seen in search
const allCards = new Map();
for (const p of products) allCards.set(p.nm_id, { card: p, ours: true });
for (const r of [...s1, ...s2]) if (!allCards.has(r.nm_id)) allCards.set(r.nm_id, { card: [...pool.values()].flat().find((c) => c.nm_id === r.nm_id), ours: false });
DATES.forEach((date, di) => {
  const rows = [];
  for (const [nm, { card, ours }] of allCards) {
    if (!card) continue;
    if (!ours && chance(0.03)) continue; // a few cards missing on a day
    const tr = traj(card, ours)[di];
    rows.push({ nm, price: tr.price, in_stock: ours ? card.stock > 0 : tr.in_stock, stock: ours ? Math.max(0, Math.round(card.stock - card.orders * di)) : '' });
  }
  const ru = di % 2 === 0;
  writeFileSync(
    join(DATA, 'prices', `prices_${date}.csv`),
    csv(
      shuffle(rows),
      ru
        ? [
            ['Дата', () => date.split('-').reverse().join('.')],
            ['Артикул', (r) => r.nm],
            ['Цена с кошельком', (r) => rubComma(r.price)],
            ['В наличии', (r) => (r.in_stock ? 'да' : 'нет')],
            ['Остаток', (r) => r.stock],
          ]
        : [
            ['date', () => date],
            ['nm_id', (r) => r.nm],
            ['price', (r) => r.price],
            ['in_stock', (r) => (r.in_stock ? 'true' : 'false')],
            ['stock', (r) => r.stock],
          ],
      ru ? ';' : ',',
    ),
  );
});

// hidden truth used only to build the blind labelling sample (not used by the app)
const truth = { products: products.map((p) => ({ nm_id: p.nm_id, type: p.type, variant: p.variant })), cards: [...pool.values()].flat().map((c) => ({ nm_id: c.nm_id, type: c.type, tags: c.tags })) };
writeFileSync(join(ROOT, 'scripts', '.demo-truth.json'), JSON.stringify(truth));

console.log(`products: ${products.length}, queries: ${queries.size}, search rows: ${s1.length} + ${s2.length}, cards priced: ${allCards.size}, days: ${DATES.length}`);
