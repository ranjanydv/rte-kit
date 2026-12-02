// Renderer-only consumer: packs the package, installs it with npm 11 and pnpm 10 where no TipTap or React exists,
// and checks the install output, the resolved tree, Node import and the renderer types. Each check has a planted control.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO, SELF } from './lib.mjs';

const MANAGERS = [
  { name: 'npm', spec: 'npm@11.21.3', version: '11.21.3', lock: 'package-lock.json' },
  { name: 'pnpm', spec: 'pnpm@10.34.9', version: '10.34.9', lock: 'pnpm-lock.yaml' },
];
const tmp = mkdtempSync(join(tmpdir(), 'rte-peer-'));
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};

// A consumer's shell has no config from this repo's package manager. pnpm 10 exports npm_config_* (e.g.
// verify-deps-before-run) to scripts, and npm warns on it, which would fail the no-WARN checks below.
const consumerEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(npm|pnpm)_config_/i.test(k)));

// Output goes to a file, never a pipe, so the exit code and the text both stay intact.
function run(label, cmd, args, cwd, env = {}) {
  const log = join(tmp, `${label.replace(/[^\w.-]/g, '_')}.log`);
  const fd = openSync(log, 'w');
  const r = spawnSync(cmd, args, { cwd, stdio: ['ignore', fd, fd], env: { ...consumerEnv, DISABLE_TELEMETRY: '1', npm_config_update_notifier: 'false', ...env } });
  closeSync(fd);
  return { status: r.status, out: readFileSync(log, 'utf8') };
}

const cleanup = () => {
  if (!process.env.KEEP_TMP) rmSync(tmp, { recursive: true, force: true });
  else console.log(`kept ${tmp}`);
};
// A setup step that fails must stop the run: a missing tarball would make the controls below pass for the wrong reason.
function must(r, what) {
  if (r.status === 0) return r;
  console.error(`peer-install: ${what} failed (exit ${r.status})\n${r.out}`);
  cleanup();
  process.exit(1);
}

const pack = must(run('pack', 'npm', ['pack', '--pack-destination', tmp, '--json'], REPO), 'npm pack');
const tgz = join(tmp, JSON.parse(pack.out)[0].filename);

// A copy of the tarball with @tiptap/core as a required peer: the positive control for "no peers in the tree".
const ctl = join(tmp, 'control');
mkdirSync(ctl);
must(run('untar', 'tar', ['-xzf', tgz, '-C', ctl], tmp), 'tar extract');
const ctlPkgPath = join(ctl, 'package/package.json');
const ctlPkg = JSON.parse(readFileSync(ctlPkgPath, 'utf8'));
delete ctlPkg.peerDependenciesMeta['@tiptap/core'];
writeFileSync(ctlPkgPath, JSON.stringify(ctlPkg, null, 2));
const ctlTgz = join(tmp, 'control.tgz');
must(run('retar', 'tar', ['-czf', ctlTgz, '-C', ctl, 'package'], tmp), 'tar create (control)');

// Package keys in the resolved tree (not the peerDependencies text inside a package entry).
function lockPackages(dir, lock) {
  const text = readFileSync(join(dir, lock), 'utf8');
  if (lock === 'package-lock.json') return Object.keys(JSON.parse(text).packages).map((k) => k.replace(/^.*node_modules\//, ''));
  return [...text.matchAll(/^ {2}'?((?:@[\w.-]+\/)?[\w.-]+)@[^:\s']+/gm)].map((m) => m[1]);
}
const editorish = (n) => n.startsWith('@tiptap/') || n === 'react' || n === 'react-dom';
const onDisk = (dir) => {
  const nm = join(dir, 'node_modules');
  const names = existsSync(nm) ? readdirSync(nm) : [];
  const pnpmStore = existsSync(join(nm, '.pnpm')) ? readdirSync(join(nm, '.pnpm')).map((n) => n.replace(/@\d.*$/, '').replace(/^@([\w.-]+)\+/, '@$1/')) : [];
  return [...names, ...(names.includes('@tiptap') ? ['@tiptap/x'] : []), ...pnpmStore].filter(editorish);
};

function install(m, label, tarball, extra = {}) {
  const dir = join(tmp, label);
  cpSync(join(REPO, 'fixtures/renderer-only'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  Object.assign(p, extra, { dependencies: { ...extra.dependencies, [SELF]: `file:${tarball}` } });
  writeFileSync(join(dir, 'package.json'), JSON.stringify(p, null, 2));
  const r = run(`${label}-install`, 'npx', ['-y', m.spec, 'install'], dir);
  return { dir, ...r };
}

const isNoise = (l) => /peer|WARN/i.test(l);
const tsc = join(REPO, 'node_modules/.bin/tsc');
let npmDir;
for (const m of MANAGERS) {
  const v = run(`${m.name}-version`, 'npx', ['-y', m.spec, '--version'], tmp); // warm the npx cache so its own warnings stay out of the install log
  check(v.status === 0 && v.out.trim().endsWith(m.version), `${m.name} ${m.version} resolves (got ${v.out.trim().split('\n').pop()})`);

  const clean = install(m, `${m.name}-clean`, tgz);
  check(clean.status === 0, `${m.name}: install exits 0`);
  const noisy = clean.out.split('\n').filter(isNoise);
  check(noisy.length === 0, `${m.name}: no peer or WARN lines${noisy.length ? ` (${noisy[0]})` : ''}`);
  const lock = lockPackages(clean.dir, m.lock);
  check(lock.includes(SELF), `${m.name}: lockfile lists the package (${lock.length} keys, so the key reader sees something)`);
  check(!lock.some(editorish), `${m.name}: lockfile has no @tiptap or react package`);
  check(onDisk(clean.dir).length === 0, `${m.name}: node_modules has no @tiptap or react`);

  const node = run(`${m.name}-node`, 'node', ['--input-type=module', '-e', `import('${SELF}/renderer').then(m => console.log(m.renderToHtml({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'ok'}]}]},{preset:m.presets.full})))`], clean.dir);
  check(node.status === 0 && node.out.trim() === '<p>ok</p>', `${m.name}: Node import without a DOM prints <p>ok</p>`);

  const types = run(`${m.name}-tsc`, tsc, ['-p', 'tsconfig.json'], clean.dir);
  check(types.status === 0, `${m.name}: renderer types pass (strict, nodenext, lib ES2022, types [])`);
  if (m.name === 'npm') npmDir = clean.dir;

  // A fixture that already has TipTap at the peer range must resolve clean. 3.32.0 is below the range: its outcome is printed, not asserted.
  const present = install(m, `${m.name}-present`, tgz, { dependencies: { '@tiptap/core': '3.35.1', '@tiptap/pm': '3.35.1' } });
  const presentNoise = present.out.split('\n').filter(isNoise);
  check(present.status === 0 && presentNoise.length === 0, `${m.name}: @tiptap/core 3.35.1 present resolves clean (exit ${present.status}${presentNoise.length ? `, ${presentNoise[0]}` : ''})`);
  check(lockPackages(present.dir, m.lock).includes('@tiptap/core'), `${m.name}: the present-peers lockfile lists @tiptap/core, so the check ran on a real tree`);
  const old = install(m, `${m.name}-old`, tgz, { dependencies: { '@tiptap/core': '3.32.0', '@tiptap/pm': '3.32.0' } });
  console.log(`info ${m.name}: @tiptap/core 3.32.0 present, exit ${old.status}, ${old.out.split('\n').filter(isNoise).length} peer or WARN lines${old.out.split('\n').find(isNoise) ? ` (first: ${old.out.split('\n').find(isNoise).trim()})` : ''}`);

  const bad = install(m, `${m.name}-control`, ctlTgz);
  const badLock = bad.status === 0 ? lockPackages(bad.dir, m.lock) : [];
  // An engines range no Node satisfies makes both managers warn and still exit 0, which is what the noise matcher must see.
  const loud = install(m, `${m.name}-noisy`, tgz, { engines: { node: '<1' } });
  check(loud.status === 0 && loud.out.split('\n').some(isNoise), `${m.name} control: a planted engines warning is caught by the noise matcher (exit ${loud.status})`);
  check(bad.status === 0 && badLock.includes('@tiptap/core') && onDisk(bad.dir).length > 0, `${m.name} control: a required @tiptap/core peer changes the tree (lockfile and node_modules gain it)`);
}

// Type-check controls: each planted file must make tsc fail with the expected code.
const planted = [
  ['bad.d.ts', "import type {} from '@tiptap/core';\n", 'TS2307'],
  ['dom.d.ts', 'declare const el: HTMLElement;\n', 'TS2304'],
];
for (const [file, body, code] of planted) {
  writeFileSync(join(npmDir, file), body);
  const r = run(`tsc-${file}`, tsc, ['-p', 'tsconfig.json'], npmDir);
  check(r.status !== 0 && r.out.includes(code), `tsc control: ${file} fails with ${code}`);
  rmSync(join(npmDir, file));
}
const again = run('tsc-after', tsc, ['-p', 'tsconfig.json'], npmDir);
check(again.status === 0, 'tsc control: the fixture passes again once the planted files are gone');

cleanup();
if (failures.length) {
  console.error(`peer-install FAIL (${failures.length})`);
  process.exit(1);
}
console.log('peer-install ok');
