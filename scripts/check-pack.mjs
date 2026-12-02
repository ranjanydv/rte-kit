// The tarball holds dist, README, LICENSE, CHANGELOG and package.json, and nothing else (PLAN 10, M4).
// Usage: node scripts/check-pack.mjs [dir]. `npm pack --dry-run` lists what would ship without writing a file.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { REPO } from './lib.mjs';

const root = resolve(process.argv[2] ?? REPO);
const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8' });
if (r.status !== 0) {
  console.error(`npm pack --dry-run failed (exit ${r.status}): ${r.stderr}`);
  process.exit(1);
}
const files = JSON.parse(r.stdout)[0].files.map((f) => f.path);
const allowed = (p) => p.startsWith('dist/') || ['README.md', 'LICENSE', 'CHANGELOG.md', 'package.json'].includes(p);
const stray = files.filter((p) => !allowed(p));
const missing = ['README.md', 'LICENSE', 'CHANGELOG.md', 'package.json'].filter((p) => !files.includes(p));
if (!files.some((p) => p.startsWith('dist/'))) missing.push('dist/');
for (const p of stray) console.error(`pack: ${p} would ship but is not dist, README, LICENSE, CHANGELOG or package.json`);
for (const p of missing) console.error(`pack: ${p} is missing from the tarball`);
if (stray.length || missing.length) process.exit(1);
console.log(`ok   pack lists ${files.length} files, all dist, README, LICENSE, CHANGELOG or package.json`);
