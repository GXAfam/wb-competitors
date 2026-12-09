// Node helpers: read every CSV under data/ and run the same logic the site runs.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDataset, analyze } from '../src/logic/index.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = join(ROOT, 'data');

export function listCsv(dir = DATA) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listCsv(p));
    else if (/\.(csv|tsv|txt)$/i.test(name)) out.push(p);
  }
  return out.sort();
}

export const toPosix = (p) => p.split(sep).join('/');

export function loadRules() {
  return JSON.parse(readFileSync(join(DATA, 'rules.json'), 'utf8'));
}
export function loadColumns() {
  return JSON.parse(readFileSync(join(DATA, 'columns.json'), 'utf8'));
}

export function loadDataset({ includeGold = true } = {}) {
  const files = listCsv()
    .map((p) => ({ name: toPosix(relative(DATA, p)), text: readFileSync(p, 'utf8') }))
    .filter((f) => includeGold || !f.name.startsWith('gold/'));
  return buildDataset(files, { columns: loadColumns() });
}

export function runAnalysis(opts = {}) {
  const ds = loadDataset();
  return { ds, result: analyze(ds, { rules: loadRules(), ...opts }) };
}
