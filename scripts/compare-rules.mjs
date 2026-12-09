// Accuracy of several rule variants on the gold files: shows what each rule change buys.
// Usage: node scripts/compare-rules.mjs [goldFileSubstring]
import { analyze, evaluate, fmtPct } from '../src/logic/index.js';
import { loadDataset, loadRules } from './lib-node.mjs';

const base = loadRules();
const only = process.argv[2];
const ds = loadDataset();
if (only) {
  const keep = new Set(ds.files.filter((f) => f.kind === 'gold' && f.name.includes(only)).map((f) => f.name));
  if (!keep.size) throw new Error(`no gold file matches ${only}`);
}
const part1 = { ...base, priceBand: { min: 0.6, max: 1.3 }, priceWatchBand: { min: 0.6, max: 1.3 }, maxPartialDiffs: 0 };
const variants = {
  'Մաս 1-ի կանոնները (0,6–1,3, առանց նոր կանոնների)': part1,
  '+ գնի հետևելու գոտի': { ...part1, priceWatchBand: { min: 0.3, max: 1.7 } },
  '+ 2 տարբերություն = ոչ մրցակից': { ...part1, maxPartialDiffs: 2 },
  '+ երկուսն էլ': { ...part1, priceWatchBand: { min: 0.3, max: 1.7 }, maxPartialDiffs: 2 },
  'Ընթացիկ rules.json (+ միջակայքը 0,45–1,3)': base,
};
const goldFiles = [...new Set(ds.files.filter((f) => f.kind === 'gold').map((f) => f.name))];
// gold rows do not remember their file, so re-read per file for a per-file breakdown
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, loadColumns } from './lib-node.mjs';
import { buildDataset } from '../src/logic/index.js';
const perFile = Object.fromEntries(
  goldFiles.map((name) => [name, buildDataset([{ name, text: readFileSync(join(DATA, name), 'utf8') }], { columns: loadColumns() }).gold]),
);
console.log(['variant', ...goldFiles.map((f) => `${f}: exact / P / R`)].join(' | '));
for (const [name, rules] of Object.entries(variants)) {
  const res = analyze(ds, { rules });
  const cells = goldFiles
    .filter((f) => !only || f.includes(only))
    .map((f) => {
      const ev = evaluate(res.items, perFile[f]);
      return `${fmtPct(ev.exact)} / ${fmtPct(ev.direct.precision)} / ${fmtPct(ev.direct.recall)} (n=${ev.n})`;
    });
  console.log([name, ...cells].join(' | '));
}
