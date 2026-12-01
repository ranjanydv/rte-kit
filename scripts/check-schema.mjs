// D8: the shared schema files import nothing at runtime. Only `import type` from a sibling schema file is allowed.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './lib.mjs';

const dir = process.argv[2] ?? join(REPO, 'src/schema');
const bad = [];
let checked = 0;
const files = readdirSync(dir).filter((n) => n.endsWith('.ts') && n !== 'to-extensions.ts');
const siblings = new Set(files.map((n) => `./${n.replace(/\.ts$/, '')}`));
// The first two forms name their specifier; `import(` (even with a string), `require(` and `import x = require()` are always bad.
const IMPORT =
  /\b(?:import|export)\b[^;'"`]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\s*\(|\brequire\s*\(|\bimport\s+\w+\s*=/g;
for (const f of files) {
  checked++;
  const code = readFileSync(join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');
  for (const m of code.matchAll(IMPORT)) {
    const stmt = m[0].trim();
    const spec = m[1] ?? m[2];
    const typeOnly = /^(?:import|export)\s+type\b/.test(stmt) && siblings.has(spec);
    if (!typeOnly) bad.push(`${f}: ${stmt.replace(/\s+/g, ' ')}`);
  }
}
if (!checked) bad.push(`no schema files found in ${dir}`);
if (bad.length) {
  console.error(`check-schema FAIL:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-schema ok: ${checked} files, no runtime imports`);
