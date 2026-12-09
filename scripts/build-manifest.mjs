// Lists every CSV under data/ in data/manifest.json, so the site picks up new files with no code change.
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execSync } from 'node:child_process';
import { DATA, listCsv, toPosix } from './lib-node.mjs';

const files = listCsv().map((p) => toPosix(relative(DATA, p)));
let commit = process.env.GITHUB_SHA ?? '';
if (!commit) {
  try {
    commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    commit = '';
  }
}
const manifest = { files, builtAt: new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC', commit };
writeFileSync(join(DATA, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest: ${files.length} files`);
