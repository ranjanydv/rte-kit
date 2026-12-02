// Builds fixtures/vite/editor from the packed tarball, the way a consumer would (production build, no dev server).
// Usage: node scripts/editor-fixture.mjs <outDir> [--tarball <abs .tgz>]. Without a tarball, `npm pack` runs at the repo. Serve <outDir>/app/dist with `vite preview` (see the printed line).
import { spawnSync } from 'node:child_process';
import { closeSync, cpSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { REPO, SELF } from './lib.mjs';

const args = process.argv.slice(2);
const ti = args.indexOf('--tarball');
const tarball = ti >= 0 ? args.splice(ti, 2)[1] : undefined;
const out = resolve(args[0] ?? '');
if (!args[0] || (ti >= 0 && (!tarball || !tarball.endsWith('.tgz')))) {
  console.error('usage: node scripts/editor-fixture.mjs <outDir> [--tarball <abs .tgz>]');
  process.exit(2);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const run = (cmd, args, cwd, log) => {
  const fd = log ? openSync(log, 'w') : null;
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', stdio: fd === null ? 'pipe' : ['ignore', fd, fd] });
  if (fd !== null) closeSync(fd);
  return r;
};

let packed;
if (tarball) packed = resolve(tarball);
else {
  const pk = run('npm', ['pack', '--pack-destination', out, '--json'], REPO);
  if (pk.status !== 0) {
    console.error(pk.stderr);
    process.exit(1);
  }
  packed = join(out, JSON.parse(pk.stdout)[0].filename);
}
const app = join(out, 'app');
cpSync(join(REPO, 'fixtures/vite/editor'), app, { recursive: true });
const pkgDir = join(app, 'node_modules', SELF);
mkdirSync(pkgDir, { recursive: true });
const tar = run('tar', ['-xzf', packed, '--strip-components=1', '-C', pkgDir]);
if (tar.status !== 0) {
  console.error(tar.stderr);
  process.exit(1);
}
// The TipTap peers come from the repo's own install, linked so the package resolves them like a consumer's would.
mkdirSync(join(app, 'node_modules/@tiptap'), { recursive: true });
for (const n of readdirSync(join(REPO, 'node_modules/@tiptap'))) symlinkSync(join(REPO, 'node_modules/@tiptap', n), join(app, 'node_modules/@tiptap', n));

const log = join(out, 'vite-build.log');
const build = run(join(REPO, 'node_modules/.bin/vite'), ['build'], app, log);
if (build.status !== 0) {
  console.error(readFileSync(log, 'utf8'));
  process.exit(1);
}
console.log(`built ${join(app, 'dist')}\nserve: cd ${app} && ${join(REPO, 'node_modules/.bin/vite')} preview --host 127.0.0.1 --port <port> --strictPort`);
