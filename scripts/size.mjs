// Gzip size of each entry's own code (relative-import closure, peers and the package's own name excluded).
// A budget is a number, or { budget, excluding } to leave out the files another entry's closure already holds.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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
  if (!(k in budgets)) {
    console.error(`size: --budget names an unknown entry ${k}`);
    process.exit(1);
  }
  if (typeof budgets[k] === 'object') budgets[k].budget = Number(v);
  else budgets[k] = Number(v);
}

if (!flag('--no-build')) {
  const r = spawnSync(join(root, 'node_modules/.bin/tsdown'), ['-c', 'tsdown.size.config.ts'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('size: the minified build failed');
    process.exit(1);
  }
}

const pkg = readPkg(root);
const filesOf = (sub) => {
  // The stylesheet is one file, not a module graph.
  if (sub.endsWith('.css')) {
    const f = join(root, '.size', sub.replace(/^\.\//, ''));
    return { files: new Set(existsSync(f) ? [f] : []), missing: existsSync(f) ? [] : [f] };
  }
  return closure(root, pkg, sub, 'js', { followSelf: false, base: '.size' });
};
let bad = 0;
for (const [sub, entry] of Object.entries(budgets)) {
  const { budget, excluding } = typeof entry === 'number' ? { budget: entry } : entry;
  const c = filesOf(sub);
  if (c.missing.length || !c.files.size) {
    console.error(`size ${sub}: closure problem ${c.missing.join(', ') || 'empty'}`);
    bad++;
    continue;
  }
  const skip = excluding && !flag('--no-exclude') ? filesOf(excluding).files : new Set();
  const own = [...c.files].filter((f) => !skip.has(f));
  if (!own.length) {
    console.error(`size ${sub}: nothing is left after excluding ${excluding}`);
    bad++;
    continue;
  }
  const bytes = own.reduce((n, f) => n + gzipSync(readFileSync(f), { level: 9 }).length, 0);
  const over = bytes > budget;
  if (over) bad++;
  console.log(`size ${sub.padEnd(18)} ${String(bytes).padStart(5)} B gzip / ${budget} B  ${over ? 'OVER' : 'ok'}  (${own.map((f) => relative(root, f)).join(', ')}${skip.size ? `; excluding ${excluding}` : ''})`);
}
if (bad) process.exit(1);
