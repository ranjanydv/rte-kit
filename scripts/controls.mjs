// Positive controls: each gate passes on a clean copy and must reject the same copy with one bad input planted.
// All plants go into temp copies, never the working tree. The install and type-check controls live in peer-install.mjs.
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO } from './lib.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'rte-controls-'));
const failures = [];
let n = 0;
const sh = (cmd, args, cwd = REPO) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const fresh = () => join(tmp, `c${n++}`);
const report = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};
// A control counts only when the clean input passes and the planted one fails with the expected text.
function control(name, run, plant, expect) {
  const clean = fresh();
  const bad = fresh();
  for (const d of [clean, bad]) mkdirSync(d);
  const base = run(clean, () => {});
  const hit = run(bad, plant);
  report(base.status === 0, `${name}: clean input passes`);
  report(hit.status !== 0 && expect.test(hit.out), `${name}: planted input fails (exit ${hit.status}, ${expect})`);
}

// check-dist on copies of the built package
const distGate = (dir, plant) => {
  cpSync(join(REPO, 'dist'), join(dir, 'dist'), { recursive: true });
  cpSync(join(REPO, 'package.json'), join(dir, 'package.json'));
  plant(dir);
  return sh('node', ['scripts/check-dist.mjs', dir]);
};
const R = (d) => join(d, 'dist/renderer/index.js');
const RT = (d) => join(d, 'dist/renderer/index.d.ts');
const RR = (d) => join(d, 'dist/renderer-react/index.js');
const RRT = (d) => join(d, 'dist/renderer-react/index.d.ts');
const prepend = (f, s) => writeFileSync(f, s + readFileSync(f, 'utf8'));
const distControls = [
  ['dist: @tiptap import in /renderer js', (d) => prepend(R(d), 'import "@tiptap/core";\n'), /forbidden import "@tiptap\/core"/],
  ['dist: react import in /renderer js', (d) => prepend(R(d), 'import "react";\n'), /forbidden import "react"/],
  ['dist: node builtin in /renderer js', (d) => prepend(R(d), 'import "node:fs";\n'), /forbidden import "node:fs"/],
  ['dist: Buffer token in /renderer js', (d) => appendFileSync(R(d), '\nexport const b = Buffer.from("x");\n'), /token .*Buffer/],
  ['dist: process. token in /renderer js', (d) => appendFileSync(R(d), '\nexport const p = process.env;\n'), /token .*process/],
  ['dist: "use client" outside /react', (d) => prepend(R(d), '"use client";\n'), /directive outside \/react/],
  ['dist: @tiptap type import in /renderer d.ts', (d) => appendFileSync(RT(d), "\nimport type { JSONContent } from '@tiptap/core';\n"), /renderer types: forbidden import "@tiptap\/core"/],
  ['dist: prosemirror import in /renderer/react js', (d) => prepend(RR(d), 'import "prosemirror-model";\n'), /forbidden import "prosemirror-model"/],
  ['dist: hook call in /renderer/react js', (d) => appendFileSync(RR(d), '\nuseState(0);\n'), /hook call/],
  [
    // The import becomes a local stub, so the closure stays valid and only the require rule can reject it.
    'dist: /renderer/react loses its import of /renderer',
    (d) => {
      const src = readFileSync(RR(d), 'utf8');
      const out = src.replace('import { renderWith } from "@theranzanydv/rte-kit/renderer";', 'const renderWith = () => null;');
      if (out === src) throw new Error('control plant did not change dist/renderer-react/index.js');
      writeFileSync(RR(d), out);
    },
    /expected an import of "@theranzanydv\/rte-kit\/renderer"/,
  ],
  ['dist: Buffer type in /renderer/react d.ts', (d) => appendFileSync(RRT(d), '\nexport declare const b: Buffer;\n'), /renderer\/react types: token .*Buffer/],
  ['dist: lib reference in /renderer d.ts', (d) => prepend(RT(d), '/// <reference lib="dom" />\n'), /renderer types: reference directive/],
  ['dist: node types reference in /renderer/react d.ts', (d) => prepend(RRT(d), '/// <reference types="node" />\n'), /renderer\/react types: reference directive/],
  [
    'dist: /renderer/react dropped from exports',
    (d) => {
      const f = join(d, 'package.json');
      const p = JSON.parse(readFileSync(f, 'utf8'));
      delete p.exports['./renderer/react'];
      writeFileSync(f, JSON.stringify(p));
    },
    /exports \.\/renderer\/react: entry missing/,
  ],
  ['dist: an exports target is missing', (d) => rmSync(RT(d)), /exports \.\/renderer: missing file/],
];
for (const [name, plant, expect] of distControls) control(name, (d, p) => distGate(d, p), plant, expect);

// size budget
const base = sh('node', ['scripts/size.mjs', '--no-build']);
report(base.status === 0, 'size: real budgets pass on the current .size build');
const tiny = sh('node', ['scripts/size.mjs', '--no-build', '--budget', './renderer=1']);
report(tiny.status === 1 && /OVER/.test(tiny.out), `size: a 1-byte budget fails (exit ${tiny.status})`);

// D8 schema rule on copies of src/schema
const schemaGate = (dir, plant) => {
  cpSync(join(REPO, 'src/schema'), join(dir, 'schema'), { recursive: true });
  plant(join(dir, 'schema'));
  return sh('node', ['scripts/check-schema.mjs', join(dir, 'schema')]);
};
control('schema: runtime import of a sibling', schemaGate, (d) => prepend(join(d, 'prune.ts'), "import { MARK_RANK } from './types';\n"), /prune\.ts: import \{ MARK_RANK \}/);
control('schema: package import', schemaGate, (d) => prepend(join(d, 'url.ts'), "import { Editor } from '@tiptap/core';\n"), /url\.ts: import \{ Editor \}/);
control('schema: type import of a package', schemaGate, (d) => prepend(join(d, 'presets.ts'), "import type { JSONContent } from '@tiptap/core';\n"), /presets\.ts: import type/);
control('schema: runtime sibling import on a line with other code', schemaGate, (d) => appendFileSync(join(d, 'types.ts'), "\nexport const zz = 1; import { MARK_RANK } from './presets';\n"), /types\.ts: import \{ MARK_RANK \}/);
control('schema: runtime sibling import after a comment', schemaGate, (d) => prepend(join(d, 'prune.ts'), "/* x */ import { MARK_RANK } from './types';\n"), /prune\.ts: import \{ MARK_RANK \}/);
control('schema: type import of to-extensions', schemaGate, (d) => prepend(join(d, 'url.ts'), "import type { X } from './to-extensions';\n"), /url\.ts: import type \{ X \}/);
control('schema: require call', schemaGate, (d) => appendFileSync(join(d, 'url.ts'), "\nexport const fs = require('node:fs');\n"), /url\.ts: require\(/);
// The reverse case: import-shaped text inside comments must not be flagged.
const commented = fresh();
mkdirSync(commented);
const commentedRun = schemaGate(commented, (d) => appendFileSync(join(d, 'types.ts'), "\n// import { X } from 'node:fs';\n/* export * from './prune'; */\n"));
report(commentedRun.status === 0, `schema: imports inside comments are not flagged (exit ${commentedRun.status})`);
control('schema: dynamic import', schemaGate, (d) => appendFileSync(join(d, 'types.ts'), "\nexport const lazy = () => import('node:fs');\n"), /types\.ts: /);
control('schema: dynamic import of an expression', schemaGate, (d) => appendFileSync(join(d, 'types.ts'), '\nexport const lazy = (s: string) => import(s);\n'), /types\.ts: import\(/);

// the DOM-free type check of the renderer sources
const domGate = (dir, plant) => {
  for (const p of ['src', 'types', 'tsconfig.json', 'tsconfig.renderer.json']) cpSync(join(REPO, p), join(dir, p), { recursive: true });
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
  plant(dir);
  return sh(join(REPO, 'node_modules/.bin/tsc'), ['--noEmit', '-p', 'tsconfig.renderer.json'], dir);
};
control('renderer types: a DOM global in src/renderer', domGate, (d) => writeFileSync(join(d, 'src/renderer/zz.ts'), 'export const t = document.title;\n'), /document/);
control('renderer types: an HTMLElement type in src/schema', domGate, (d) => writeFileSync(join(d, 'src/schema/zz.ts'), 'export type T = HTMLElement;\n'), /HTMLElement/);

// the Vite bundle scan, on planted output dirs
const bundleGate = (dir, plant) => {
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets/index.js'), 'const a="data-rte-table-scroll";console.log(a);\n');
  plant(join(dir, 'assets/index.js'));
  return sh('node', ['scripts/bundle-scan.mjs', '--scan', dir]);
};
control('bundle: prosemirror in a chunk', bundleGate, (f) => appendFileSync(f, 'import "prosemirror-model";\n'), /matches .*prosemirror/);
control('bundle: @tiptap in a chunk', bundleGate, (f) => appendFileSync(f, 'import "@tiptap/core";\n'), /matches .*tiptap/);
control('bundle: contenteditable in a chunk', bundleGate, (f) => appendFileSync(f, 'x.contentEditable;"contenteditable";\n'), /matches .*contenteditable/);
control('bundle: renderer marker missing', bundleGate, (f) => writeFileSync(f, 'console.log(1);\n'), /renderer did not reach the bundle/);

rmSync(tmp, { recursive: true, force: true });
if (failures.length) {
  console.error(`controls FAIL (${failures.length})`);
  process.exit(1);
}
console.log('controls ok');
