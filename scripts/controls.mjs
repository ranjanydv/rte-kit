// Positive controls: each gate passes on a clean copy and must reject the same copy with one bad input planted.
// All plants go into temp copies, never the working tree. The install and type-check controls live in peer-install.mjs.
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
const D = (d) => join(d, 'dist/index.js');
const DT = (d) => join(d, 'dist/index.d.ts');
const H = (d) => join(d, 'dist/html/index.js');
const RE = (d) => join(d, 'dist/react/index.js');
const C = (d) => join(d, 'dist/compress/index.js');
const U = (d) => join(d, 'dist/upload/index.js');
const UT = (d) => join(d, 'dist/upload/index.d.ts');
const distJs = (d) => readdirSync(join(d, 'dist'), { recursive: true }).filter((n) => n.endsWith('.js')).map((n) => join(d, 'dist', n));
// Imports of a package in the root chunks become imports of a local stub, so closures stay valid and only the
// require rule can reject. Entries in subfolders are left alone.
const stubSpec = (d, spec) => {
  writeFileSync(join(d, 'dist/zz-stub.js'), 'export const Editor = null, Extension = null, getHTMLFromFragment = null, Node = null, getSchema = null, DOMParser = null;\n');
  let hit = 0;
  for (const n of readdirSync(join(d, 'dist')).filter((x) => x.endsWith('.js') && x !== 'zz-stub.js')) {
    const f = join(d, 'dist', n);
    const src = readFileSync(f, 'utf8');
    const out = src.replaceAll(`"${spec}"`, '"./zz-stub.js"');
    if (out !== src) {
      hit++;
      writeFileSync(f, out);
    }
  }
  if (!hit) throw new Error(`control plant found no import of ${spec} in the dist root chunks`);
};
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
distControls.push(
  ['dist: react import in . js', (d) => prepend(D(d), 'import "react";\n'), /\. js: forbidden import "react"/],
  ['dist: react-dom subpath in . js', (d) => prepend(D(d), 'import "react-dom/client";\n'), /\. js: forbidden import "react-dom\/client"/],
  ['dist: @tiptap/react in . d.ts', (d) => appendFileSync(DT(d), "\nimport type {} from '@tiptap/react';\n"), /\. types: forbidden import "@tiptap\/react"/],
  ['dist: . loses its @tiptap/core import', (d) => stubSpec(d, '@tiptap/core'), /\.: expected an import of "@tiptap\/core"/],
  ['dist: internal name in . d.ts', (d) => appendFileSync(DT(d), '\nexport declare const ctxOf: unknown;\n'), /\. types: internal name "ctxOf"/],
  ['dist: ctxOf exported from . js', (d) => appendFileSync(D(d), '\nconst ctxOf = 1;\nexport { ctxOf };\n'), /\.: export clause differs.*extra: ctxOf/],
  ['dist: happy-dom import in /html js', (d) => prepend(H(d), 'import "happy-dom";\n'), /\.\/html js: forbidden import "happy-dom"/],
  ['dist: @tiptap/extensions import in /html js', (d) => prepend(H(d), 'import "@tiptap/extensions";\n'), /\.\/html js: forbidden import "@tiptap\/extensions"/],
  ['dist: @tiptap/html import in /html js', (d) => prepend(H(d), 'import "@tiptap/html";\n'), /\.\/html js: forbidden import "@tiptap\/html"/],
  ['dist: /html loses @tiptap/pm/model', (d) => stubSpec(d, '@tiptap/pm/model'), /\.\/html: expected an import of "@tiptap\/pm\/model"/],
  ['dist: @tiptap/core import in /upload js', (d) => prepend(U(d), 'import "@tiptap/core";\n'), /\.\/upload js: forbidden import "@tiptap\/core"/],
  ['dist: @tiptap type import in /upload d.ts', (d) => appendFileSync(UT(d), "\nimport type {} from '@tiptap/core';\n"), /\.\/upload types: forbidden import "@tiptap\/core"/],
  ['dist: react import in /upload js', (d) => prepend(U(d), 'import "react";\n'), /\.\/upload js: forbidden import "react"/],
  ['dist: sideEffects no longer lists styles.css', (d) => {
    const f = join(d, 'package.json');
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), sideEffects: false }));
  }, /sideEffects must list \.\/dist\/styles\.css/],
  ['dist: styles.css removed', (d) => rmSync(join(d, 'dist/styles.css')), /exports \.\/styles\.css: missing file/],
  ['dist: "use client" in . js', (d) => prepend(D(d), '"use client";\n'), /dist\/index\.js: a directive outside \/react/],
);
distControls.push(
  ['dist: @tiptap/core import in /compress js', (d) => prepend(C(d), 'import "@tiptap/core";\n'), /\.\/compress js: forbidden import "@tiptap\/core"/],
  ['dist: react import in /compress js', (d) => prepend(C(d), 'import "react";\n'), /\.\/compress js: forbidden import "react"/],
  ['dist: node:fs in /compress js', (d) => prepend(C(d), 'import "node:fs";\n'), /\.\/compress js: forbidden import "node:fs"/],
  ['dist: process. token in /compress js', (d) => appendFileSync(C(d), '\nexport const p = process.env;\n'), /\.\/compress js: token .*process/],
  ['dist: @tiptap/core import in /react own js', (d) => appendFileSync(RE(d), '\nimport "@tiptap/core";\n'), /\.\/react js: forbidden import "@tiptap\/core"/],
  [
    'dist: the "use client" line stripped from /react js',
    (d) => {
      const src = readFileSync(RE(d), 'utf8');
      const out = src.replace(/^"use client";\n/, '');
      if (out === src) throw new Error('control plant did not change dist/react/index.js');
      writeFileSync(RE(d), out);
    },
    /dist\/react\/index\.js: "use client" is not the first statement/,
  ],
  [
    // The import becomes a local stub, so the closure stays valid and only the require rule can reject it.
    'dist: /react loses its import of the package',
    (d) => {
      const src = readFileSync(RE(d), 'utf8');
      const out = src.replace('import { createEditor } from "@theranzanydv/rte-kit";', 'const createEditor = () => null;');
      if (out === src) throw new Error('control plant did not change dist/react/index.js');
      writeFileSync(RE(d), out);
    },
    /\.\/react: expected an import of "@theranzanydv\/rte-kit"/,
  ],
  [
    'dist: /react dropped from exports',
    (d) => {
      const f = join(d, 'package.json');
      const p = JSON.parse(readFileSync(f, 'utf8'));
      delete p.exports['./react'];
      writeFileSync(f, JSON.stringify(p));
    },
    /exports \.\/react: entry missing/,
  ],
);
for (const [name, plant, expect] of distControls) control(name, (d, p) => distGate(d, p), plant, expect);

// the pack list on copies of the package files
const packGate = (dir, plant) => {
  mkdirSync(join(dir, 'dist'));
  writeFileSync(join(dir, 'dist/index.js'), 'export {};\n');
  for (const f of ['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md']) cpSync(join(REPO, f), join(dir, f));
  plant(dir);
  return sh('node', ['scripts/check-pack.mjs', dir]);
};
control('pack: a file outside dist added to files', packGate, (d) => {
  writeFileSync(join(d, 'notes.env'), 'x\n');
  const f = join(d, 'package.json');
  writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), files: ['dist', 'README.md', 'LICENSE', 'CHANGELOG.md', 'notes.env'] }));
}, /pack: notes\.env would ship/);
control('pack: CHANGELOG missing', packGate, (d) => rmSync(join(d, 'CHANGELOG.md')), /pack: CHANGELOG\.md is missing/);

// size budget
const base = sh('node', ['scripts/size.mjs', '--no-build']);
report(base.status === 0, 'size: real budgets pass on the current .size build');
for (const k of ['.', './html', './upload', './renderer', './react', './compress', './styles.css']) {
  const tiny = sh('node', ['scripts/size.mjs', '--no-build', '--budget', `${k}=1`]);
  report(tiny.status === 1 && new RegExp(`size ${k.replace('.', '\\.')}\\s+\\d+ B gzip / 1 B\\s+OVER`).test(tiny.out), `size: a 1-byte budget for ${k} fails (exit ${tiny.status})`);
}
// Without the exclusion, /html counts the chunks it shares with '.', so its measured size must grow.
const htmlBytes = (r) => Number(/size \.\/html\s+(\d+) B/.exec(r.out)?.[1]);
const kept = htmlBytes(base);
const widened = htmlBytes(sh('node', ['scripts/size.mjs', '--no-build', '--no-exclude']));
report(kept > 0 && widened > kept, `size: /html grows without its exclusion of '.' (${kept} B -> ${widened} B)`);

// the Node import gate on copies of the built package (the TipTap peers resolve through a node_modules link)
const importGate = (dir, plant) => {
  cpSync(join(REPO, 'dist'), join(dir, 'dist'), { recursive: true });
  cpSync(join(REPO, 'package.json'), join(dir, 'package.json'));
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
  plant(dir);
  return sh('node', ['scripts/node-import.mjs', dir]);
};
const rootChunk = (d, re) => join(d, 'dist', readdirSync(join(d, 'dist')).find((n) => re.test(n)));
control('node-import: document at module scope in .', importGate, (d) => prepend(D(d), 'document.title;\n'), /ReferenceError: document is not defined/);
control('node-import: window at module scope in a shared chunk of .', importGate, (d) => prepend(rootChunk(d, /^parse-html-.*\.js$/), 'window.name;\n'), /ReferenceError: window is not defined/);
control('node-import: document at module scope in /html', importGate, (d) => prepend(H(d), 'document.title;\n'), /ReferenceError: document is not defined/);
control('node-import: window at module scope in /compress', importGate, (d) => prepend(C(d), 'window.x;\n'), /ReferenceError: window is not defined/);
control('node-import: window at module scope in /react', importGate, (d) => prepend(RE(d), 'window.x;\n'), /ReferenceError: window is not defined/);
control('node-import: htmlToJson that does not throw without a window', importGate, (d) => {
  const src = readFileSync(H(d), 'utf8');
  const out = src.replace(/throw new TypeError\([^;]*\);/, 'return null;');
  if (out === src) throw new Error('control plant did not change dist/html/index.js');
  writeFileSync(H(d), out);
}, /did not throw its TypeError/);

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
  writeFileSync(join(dir, 'assets/index.css'), '[data-rte-content]{color:red}\n');
  plant(join(dir, 'assets/index.js'));
  return sh('node', ['scripts/bundle-scan.mjs', '--scan', dir]);
};
control('bundle: prosemirror in a chunk', bundleGate, (f) => appendFileSync(f, 'import "prosemirror-model";\n'), /matches .*prosemirror/);
control('bundle: @tiptap in a chunk', bundleGate, (f) => appendFileSync(f, 'import "@tiptap/core";\n'), /matches .*tiptap/);
control('bundle: contenteditable in a chunk', bundleGate, (f) => appendFileSync(f, 'x.contentEditable;"contenteditable";\n'), /matches .*contenteditable/);
control('bundle: renderer marker missing', bundleGate, (f) => writeFileSync(f, 'console.log(1);\n'), /renderer did not reach the bundle/);
control('bundle: no emitted CSS', bundleGate, (f) => rmSync(join(dirname(f), 'index.css')), /no emitted CSS contains \[data-rte-content\]/);
control('bundle: CSS without the content marker', bundleGate, (f) => writeFileSync(join(dirname(f), 'index.css'), 'p{color:red}\n'), /no emitted CSS contains \[data-rte-content\]/);
// A real Vite build with the CSS import dropped must fail the scan.
{
  const r = sh('node', ['scripts/bundle-scan.mjs', '--drop-css-import']);
  report(r.status === 1 && /no emitted CSS contains \[data-rte-content\]/.test(r.out), `bundle: a real build with --drop-css-import fails the scan (exit ${r.status})`);
}

rmSync(tmp, { recursive: true, force: true });
if (failures.length) {
  console.error(`controls FAIL (${failures.length})`);
  process.exit(1);
}
console.log('controls ok');
