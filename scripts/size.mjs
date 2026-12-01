// Gzip size of each entry's own code (relative-import closure, peers and the package's own name excluded).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { REPO, closure, readPkg } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const root = REPO;
const budgets = JSON.parse(readFileSync(join(root, 'size.json'), 'utf8'));
for (const [i, a] of args.entries()) {
  if (a !== '--budget') continue;
  const [k, v] = args[i + 1].split('=');
  budgets[k] = Number(v);
}

if (!flag('--no-build')) {
  const r = spawnSync(join(root, 'node_modules/.bin/tsdown'), ['-c', 'tsdown.size.config.ts'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('size: the minified build failed');
    process.exit(1);
  }
}

const pkg = readPkg(root);
let bad = 0;
for (const [sub, budget] of Object.entries(budgets)) {
  const c = closure(root, pkg, sub, 'js', { followSelf: false, base: '.size' });
  if (c.missing.length || !c.files.size) {
    console.error(`size ${sub}: closure problem ${c.missing.join(', ') || 'empty'}`);
    bad++;
    continue;
  }
  const bytes = [...c.files].reduce((n, f) => n + gzipSync(readFileSync(f), { level: 9 }).length, 0);
  const over = bytes > budget;
  if (over) bad++;
  console.log(`size ${sub.padEnd(18)} ${String(bytes).padStart(5)} B gzip / ${budget} B  ${over ? 'OVER' : 'ok'}  (${[...c.files].map((f) => relative(root, f)).join(', ')})`);
}
if (bad) process.exit(1);
