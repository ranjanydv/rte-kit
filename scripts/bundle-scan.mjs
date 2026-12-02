// A Vite build of a renderer-only consumer must ship no editor code and must keep the stylesheet side effect.
// `--scan <dir>` only scans an existing output dir. `--drop-css-import` builds a broken variant (for check:controls),
// which must make the scan fail.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO, SELF } from './lib.mjs';

const FORBIDDEN = [/prosemirror/i, /@tiptap/i, /contenteditable/i];
// Present only if the renderer really reached the bundle, so a scan of an empty or wrong dir cannot pass.
const MARKER = 'data-rte-table-scroll';
// Present in the emitted CSS only if the side-effect import survived tree-shaking (the import is a bare side effect).
const CSS_MARKER = '[data-rte-content]';

const files = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));

function scan(dir) {
  const js = existsSync(dir) ? files(dir).filter((f) => f.endsWith('.js')) : [];
  const errors = [];
  if (!js.length) errors.push(`no .js chunks in ${dir}`);
  let marked = false;
  for (const f of js) {
    const code = readFileSync(f, 'utf8');
    for (const re of FORBIDDEN) if (re.test(code)) errors.push(`${f.slice(dir.length + 1)} matches ${re}`);
    if (code.includes(MARKER)) marked = true;
  }
  if (js.length && !marked) errors.push(`no chunk contains ${MARKER}: the renderer did not reach the bundle`);
  const css = existsSync(dir) ? files(dir).filter((f) => f.endsWith('.css')) : [];
  if (!css.some((f) => readFileSync(f, 'utf8').includes(CSS_MARKER))) errors.push(`no emitted CSS contains ${CSS_MARKER}: the stylesheet side effect did not survive`);
  return { errors, count: js.length };
}

function finish({ errors, count }) {
  if (errors.length) {
    console.error(`bundle-scan FAIL:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`bundle-scan ok: ${count} chunk(s), no ${FORBIDDEN.join(' ')}, renderer marker and ${CSS_MARKER} in the CSS present`);
}

const i = process.argv.indexOf('--scan');
if (i > 0) {
  finish(scan(process.argv[i + 1]));
  process.exit(0);
}

const tmp = mkdtempSync(join(tmpdir(), 'rte-bundle-'));
const bail = (msg) => {
  console.error(msg);
  rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
};
const pk = spawnSync('npm', ['pack', '--pack-destination', tmp, '--json'], { cwd: REPO, encoding: 'utf8' });
if (pk.status !== 0) bail(pk.stderr);
const tgz = join(tmp, JSON.parse(pk.stdout)[0].filename);
const app = join(tmp, 'app');
cpSync(join(REPO, 'fixtures/vite/renderer-bundle'), app, { recursive: true });
const pkgDir = join(app, 'node_modules', SELF);
mkdirSync(pkgDir, { recursive: true });
const tar = spawnSync('tar', ['-xzf', tgz, '--strip-components=1', '-C', pkgDir], { encoding: 'utf8' });
if (tar.status !== 0) bail(`bundle-scan: tar extract failed (exit ${tar.status})\n${tar.stderr}`);

if (process.argv.includes('--drop-css-import')) {
  const main = join(app, 'main.js');
  const src = readFileSync(main, 'utf8');
  const out = src.replace(/^import '[^']*styles\.css';\n/m, '');
  if (out === src) bail('bundle-scan: no CSS import to drop');
  writeFileSync(main, out);
}

const log = join(tmp, 'vite.log');
const fd = openSync(log, 'w');
const build = spawnSync(join(REPO, 'node_modules/.bin/vite'), ['build'], { cwd: app, stdio: ['ignore', fd, fd] });
closeSync(fd);
if (build.status !== 0) bail(readFileSync(log, 'utf8'));
const result = scan(join(app, 'dist'));
rmSync(tmp, { recursive: true, force: true });
finish(result);
