import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseNumber, parseBool, parseDate, detectDelimiter } from '../src/logic/parse.js';

test('parseNumber handles WB-style price strings', () => {
  assert.equal(parseNumber('1 299 ₽'), 1299);
  assert.equal(parseNumber('1 299,50 ₽'), 1299.5);
  assert.equal(parseNumber('402,00'), 402);
  assert.equal(parseNumber('12,5'), 12.5);
  assert.equal(parseNumber('1,299'), 1299);
  assert.equal(parseNumber('1.299.000'), 1299000);
  assert.equal(parseNumber('1,234.56'), 1234.56);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('—'), null);
  assert.equal(parseNumber(42), 42);
});

test('parseBool understands RU/EN/HY words and numbers', () => {
  for (const v of ['да', 'yes', '1', 'true', 'в наличии', 'այո', 5]) assert.equal(parseBool(v), true, String(v));
  for (const v of ['нет', 'no', '0', 'false', 'ոչ', 0]) assert.equal(parseBool(v), false, String(v));
  assert.equal(parseBool(''), null);
});

test('parseDate normalises common formats', () => {
  assert.equal(parseDate('2026-12-07'), '2026-12-07');
  assert.equal(parseDate('07.12.2026'), '2026-12-07');
  assert.equal(parseDate('7/12/2026'), '2026-12-07');
  assert.equal(parseDate('вчера'), null);
});

test('parseCsv: semicolons, quotes, BOM, CRLF, blank lines', () => {
  const text = '﻿Артикул;Название;Цена\r\n1;"Конфеты ""Мишка"", 200 г";"1 299 ₽"\r\n\r\n2;Чипсы;99\r\n';
  assert.equal(detectDelimiter(text), ';');
  const rows = parseCsv(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]['Название'], 'Конфеты "Мишка", 200 г');
  assert.equal(rows[0]['Цена'], '1 299 ₽');
  assert.equal(rows[1]['Артикул'], '2');
});
