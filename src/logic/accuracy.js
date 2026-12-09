// Measures the competitor logic against a hand-labelled gold set and shows where it is wrong.

const LABELS = ['direct', 'neighbor', 'not', 'ours'];

/**
 * items: analysis items (engine.analyze().items)
 * gold:  [{ our_nm_id, cand_nm_id, label, note }]
 */
export function evaluate(items, gold) {
  const pred = new Map();
  for (const it of items) {
    for (const c of it.competitors) pred.set(`${it.nm_id}|${c.nm_id}`, { label: c.excluded ? c.autoLabel ?? c.label : c.label, reasons: c.reasons, item: it, cand: c });
  }
  const confusion = Object.fromEntries(LABELS.map((g) => [g, Object.fromEntries(LABELS.map((p) => [p, 0]))]));
  const rows = [];
  let seen = 0;
  for (const g of gold) {
    const p = pred.get(`${g.our_nm_id}|${g.cand_nm_id}`);
    const predicted = p?.label ?? 'not';
    const reasons = p?.reasons ?? ['Մեր հարցումների արդյունքներում այս քարտը չի երևում'];
    if (p) seen++;
    confusion[g.label][predicted]++;
    rows.push({
      our_nm_id: g.our_nm_id,
      our_name: p?.item?.name ?? items.find((i) => i.nm_id === g.our_nm_id)?.name ?? '',
      cand_nm_id: g.cand_nm_id,
      cand_name: p?.cand?.name ?? '',
      gold: g.label,
      predicted,
      match: predicted === g.label,
      reasons,
      note: g.note,
      inResults: !!p,
    });
  }
  const n = rows.length;
  const exact = n ? rows.filter((r) => r.match).length / n : null;
  const tp = rows.filter((r) => r.gold === 'direct' && r.predicted === 'direct').length;
  const fp = rows.filter((r) => r.gold !== 'direct' && r.predicted === 'direct').length;
  const fn = rows.filter((r) => r.gold === 'direct' && r.predicted !== 'direct').length;
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 = precision !== null && recall !== null && precision + recall ? (2 * precision * recall) / (precision + recall) : null;
  const mismatches = rows.filter((r) => !r.match);
  const errorKinds = {};
  for (const m of mismatches) {
    const k = `${m.gold}→${m.predicted}`;
    errorKinds[k] = (errorKinds[k] ?? 0) + 1;
  }
  return { n, seen, exact, direct: { tp, fp, fn, precision, recall, f1 }, confusion, rows, mismatches, errorKinds };
}

export function fmtPct(x) {
  return x === null || x === undefined ? '—' : `${Math.round(x * 100)} %`;
}
