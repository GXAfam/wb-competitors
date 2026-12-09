// Prints accuracy of the competitor logic against every gold file in data/gold/.
// Usage: node scripts/accuracy-report.mjs [--json]
import { evaluate, fmtPct, LABELS } from '../src/logic/index.js';
import { runAnalysis } from './lib-node.mjs';

const { ds, result } = runAnalysis();
if (!ds.gold.length) {
  console.log('no gold labels in data/gold/');
  process.exit(0);
}
const ev = evaluate(result.items, ds.gold);
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ n: ev.n, exact: ev.exact, direct: ev.direct, confusion: ev.confusion, errorKinds: ev.errorKinds, mismatches: ev.mismatches }, null, 1));
  process.exit(0);
}
console.log(`pairs: ${ev.n} (seen in search: ${ev.seen}), exact match: ${fmtPct(ev.exact)}`);
console.log(`direct: precision ${fmtPct(ev.direct.precision)}, recall ${fmtPct(ev.direct.recall)}, F1 ${fmtPct(ev.direct.f1)}`);
const L = ['direct', 'neighbor', 'not', 'ours'];
console.log(['gold \\ ours', ...L].map((s) => s.padEnd(10)).join(''));
for (const g of L) console.log([g, ...L.map((p) => String(ev.confusion[g][p]))].map((s) => s.padEnd(10)).join(''));
console.log('errors:', ev.errorKinds);
for (const m of ev.mismatches) console.log(`- [${m.gold} → ${m.predicted}] ${m.our_name} | ${m.cand_name} | ours: ${m.reasons.join(' / ')} | gold: ${m.note}`);
void LABELS;
