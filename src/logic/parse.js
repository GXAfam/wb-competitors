// CSV parsing and value normalisation for raw, unsorted, uncleaned files.
// No dependencies: runs the same in the browser and in node tests.

export function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length) ?? '';
  const counts = [',', ';', '\t', '|'].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/** Parse CSV text into an array of plain objects keyed by trimmed header. */
export function parseCsv(text, { delimiter } = {}) {
  text = String(text ?? '').replace(/^﻿/, '');
  const d = delimiter ?? detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === d) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((f) => f.trim() !== ''));
  if (nonEmpty.length < 2) return [];
  const header = nonEmpty[0].map((h) => h.trim());
  return nonEmpty.slice(1).map((r) => {
    const obj = {};
    header.forEach((h, i) => {
      if (h) obj[h] = (r[i] ?? '').trim();
    });
    return obj;
  });
}

/** "1 299,50 ₽" -> 1299.5; "1,299" -> 1299; "12,5" -> 12.5; "" -> null */
export function parseNumber(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[^\d,.\-]/g, '');
  if (!s || s === '-' ) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(/,/g, '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma > -1) {
    const parts = s.split(',');
    const thousands = parts.length >= 2 && parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3;
    s = thousands ? parts.join('') : parts.join('.');
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const TRUE_WORDS = new Set(['1', 'true', 'yes', 'y', 'да', 'есть', 'в наличии', 'այո', 'կա', 'instock', 'in stock']);
const FALSE_WORDS = new Set(['0', 'false', 'no', 'n', 'нет', 'нет в наличии', 'ոչ', 'չկա', 'out of stock', 'outofstock']);

/** Lenient boolean. Unknown/empty -> null (caller decides the default). */
export function parseBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v > 0;
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (TRUE_WORDS.has(s)) return true;
  if (FALSE_WORDS.has(s)) return false;
  const n = Number(s.replace(/\s/g, ''));
  if (Number.isFinite(n)) return n > 0;
  return null;
}

/** Normalise a date-ish string to YYYY-MM-DD. Accepts 2026-12-09, 09.12.2026, 09/12/2026. */
export function parseDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

export function normKey(s) {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}
