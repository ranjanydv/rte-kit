// Copies the production dist and the TipTap/ProseMirror modules it imports into ./vendor, and writes the import map for them.
// Run after `pnpm build`: node examples/vanilla/vendor.mjs
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Resolving a specifier from a given importer needs this flag in Node 24.
const FLAG = '--experimental-import-meta-resolve';
if (!process.execArgv.includes(FLAG)) {
  const r = spawnSync(process.execPath, [FLAG, fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '../..');
const DIST = join(REPO, 'dist');
const PNPM = join(REPO, 'node_modules/.pnpm');
const OUT = join(HERE, 'vendor');
const SELF = '@theranzanydv/rte-kit';
const ENTRIES = { '': 'index.js', '/renderer': 'renderer/index.js', '/upload': 'upload/index.js', '/html': 'html/index.js' };

// Every module keeps its path relative to its own root, so relative imports inside it keep working.
const target = (file) => (file.startsWith(DIST) ? join('rte-kit', relative(DIST, file)) : join('modules', relative(PNPM, file)));
// Statement-position imports and exports, and literal dynamic imports; a `from '...'` inside a string is not one.
const IMPORT = /(?:^|[;}])\s*(?:import|export)\s*(?:[\w\s{},*$]*?\sfrom\s*)?(['"])([^'"\n]+)\1|\bimport\(\s*(['"])([^'"\n]+)\3\s*\)/gm;

// Node picks `main` (CJS) for a package with no exports map; a browser needs its `module` build, as bundlers use.
function esmFile(file) {
  if (!file.endsWith('.cjs')) return file;
  for (let dir = dirname(file); dir !== PNPM; dir = dirname(dir)) {
    try {
      const { module } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (module) return join(dir, module);
      break;
    } catch {}
  }
  throw new Error(`${file} is CommonJS and its package has no "module" field`);
}

const imports = {};
const seen = new Set();
const queue = [];
const visit = (file) => {
  if (seen.has(file)) return;
  seen.add(file);
  queue.push(file);
};

rmSync(OUT, { recursive: true, force: true });
for (const [sub, rel] of Object.entries(ENTRIES)) {
  visit(join(DIST, rel));
  imports[SELF + sub] = `./vendor/${target(join(DIST, rel))}`;
}

for (let file; (file = queue.pop()); ) {
  const dest = join(OUT, target(file));
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(file, dest);
  for (const m of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    const spec = m[2] ?? m[4];
    if (spec.startsWith('.') || spec.startsWith('/')) {
      visit(fileURLToPath(new URL(spec, pathToFileURL(file))));
      continue;
    }
    if (spec === SELF || spec.startsWith(`${SELF}/`)) continue;
    const resolved = esmFile(fileURLToPath(import.meta.resolve(spec, pathToFileURL(file).href)));
    const url = `./vendor/${target(resolved)}`;
    // One instance of each module: the same specifier from two importers must land on the same file.
    if (imports[spec] && imports[spec] !== url) throw new Error(`${spec} resolves to two files: ${imports[spec]} and ${url}`);
    imports[spec] = url;
    visit(resolved);
  }
}
cpSync(join(DIST, 'styles.css'), join(OUT, 'rte-kit/styles.css'));
writeFileSync(join(OUT, 'importmap.json'), `${JSON.stringify({ imports }, null, 2)}\n`);
console.log(`vendored ${seen.size} modules and ${Object.keys(imports).length} specifiers into ${relative(process.cwd(), OUT) || OUT}`);
