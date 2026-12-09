// Pack size extraction and unit-price arithmetic.
// A 2x500 g bundle is compared with a 500 g single per kilogram, not per listing.

// NB: `\b` does not work after Cyrillic letters in JS regex, so the end of a unit
// is "not followed by a letter" with the u flag.
const WEIGHT_RE = /(\d+(?:[.,]\d+)?)\s*(кг|kg|грамм|гр|г|g)(?!\p{L})/iu;
const MULTI_WEIGHT_RE = /(\d+)\s*[xх×*]\s*(\d+(?:[.,]\d+)?)\s*(кг|kg|грамм|гр|г|g)(?!\p{L})/iu;
const WEIGHT_MULTI_RE = /(\d+(?:[.,]\d+)?)\s*(кг|kg|грамм|гр|г|g)\s*[xх×*]\s*(\d+)(?!\p{L})/iu;
const PIECES_RE = /(\d+)\s*(шт|штук|pcs|հատ)(?!\p{L})/iu;

function toGrams(value, unit) {
  const n = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return /^(кг|kg)$/iu.test(unit) ? n * 1000 : n;
}

/** Extract {weightG, pieces} from a listing name. Either may be null. */
export function parsePack(name) {
  const s = String(name ?? '');
  let weightG = null;
  let pieces = null;
  let m = s.match(MULTI_WEIGHT_RE);
  if (m) {
    weightG = toGrams(m[2], m[3]) * Number(m[1]);
    pieces = Number(m[1]);
  } else if ((m = s.match(WEIGHT_MULTI_RE))) {
    weightG = toGrams(m[1], m[2]) * Number(m[3]);
    pieces = Number(m[3]);
  } else if ((m = s.match(WEIGHT_RE))) {
    weightG = toGrams(m[1], m[2]);
  }
  const p = s.match(PIECES_RE);
  if (p && pieces === null) {
    pieces = Number(p[1]);
    // "60 г, 12 шт": a weight under 100 g next to a piece count is the weight of one piece.
    // "200 г, 20 шт" stays 200 g in total. Heuristic, covered by tests.
    if (weightG !== null && weightG < 100 && pieces > 1) weightG *= pieces;
  }
  if (weightG !== null && !(weightG > 0)) weightG = null;
  if (pieces !== null && !(pieces > 0)) pieces = null;
  return { weightG, pieces };
}

/** Fill weight/pieces from explicit columns first, then from the name. */
export function resolvePack(item) {
  const fromName = parsePack(item.name);
  const weightG = item.weight_g > 0 ? item.weight_g : fromName.weightG;
  const pieces = item.pieces > 0 ? item.pieces : fromName.pieces;
  return { weightG: weightG ?? null, pieces: pieces ?? null };
}

/** Pick the basis both items can be compared on. */
export function chooseBasis(ourPack, candPack) {
  if (ourPack.weightG && candPack.weightG) return 'kg';
  if (ourPack.pieces && candPack.pieces) return 'piece';
  return 'item';
}

export function unitPrice(price, pack, basis) {
  if (price === null || price === undefined) return null;
  if (basis === 'kg') return pack.weightG ? (price / pack.weightG) * 1000 : null;
  if (basis === 'piece') return pack.pieces ? price / pack.pieces : null;
  return price;
}

/** Candidate price rescaled to our pack size: what the buyer pays for "our amount" of the candidate. */
export function equivalentPrice(candPrice, candPack, ourPack) {
  const basis = chooseBasis(ourPack, candPack);
  const u = unitPrice(candPrice, candPack, basis);
  if (u === null) return { basis, equiv: null };
  if (basis === 'kg') return { basis, equiv: (u * ourPack.weightG) / 1000 };
  if (basis === 'piece') return { basis, equiv: u * ourPack.pieces };
  return { basis, equiv: u };
}

export function roundRub(x) {
  return Math.round(x);
}
