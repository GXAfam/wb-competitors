// Assembles the static site into dist/: UI, the same logic modules the tests use, and data/.
import { cpSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib-node.mjs';

const DIST = join(ROOT, 'dist');
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
cpSync(join(ROOT, 'src', 'ui'), DIST, { recursive: true });
cpSync(join(ROOT, 'src', 'logic'), join(DIST, 'logic'), { recursive: true });
cpSync(join(ROOT, 'data'), join(DIST, 'data'), { recursive: true });
writeFileSync(join(DIST, '.nojekyll'), '');
console.log('site built in dist/');
