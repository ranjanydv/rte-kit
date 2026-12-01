import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SELF = '@theranzanydv/rte-kit';
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const readPkg = (root) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// Every module specifier a built .js or .d.ts file refers to.
export function specifiers(code) {
  const out = new Set();
  const res = [
    /\b(?:import|export)\b[^'"`;]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of res) for (const m of code.matchAll(re)) out.add(m[1]);
  return out;
}

export const isBuiltin = (s) => s.startsWith('node:') || builtinModules.includes(s.split('/')[0]);

// An entry's exports target: kind is 'js' or 'types'.
export function entryFile(pkg, subpath, kind) {
  const e = pkg.exports?.[subpath];
  return typeof e === 'string' ? e : e?.[kind === 'js' ? 'default' : 'types'];
}

/**
 * Files an entry pulls in through relative imports. With followSelf, imports of the package's own name continue
 * into the matching dist entry. Externals are every other specifier; selfImports are the package-name ones.
 */
export function closure(root, pkg, subpath, kind, { followSelf = true, base = 'dist' } = {}) {
  const seen = new Set();
  const externals = new Set();
  const selfImports = new Set();
  const missing = [];
  const queue = [];
  const add = (rel) => {
    const abs = resolve(root, rel);
    if (seen.has(abs)) return;
    seen.add(abs);
    if (!existsSync(abs)) missing.push(rel);
    else queue.push(abs);
  };
  const start = entryFile(pkg, subpath, kind);
  if (!start) return { files: seen, externals, selfImports, missing: [`exports entry ${subpath} (${kind})`] };
  add(start.replace(/^\.\//, '').replace(/^dist\//, `${base}/`));
  while (queue.length) {
    const file = queue.pop();
    for (const s of specifiers(readFileSync(file, 'utf8'))) {
      if (s.startsWith('.')) {
        const target = resolve(dirname(file), s);
        const cands = kind === 'types' ? [target.replace(/\.js$/, '.d.ts'), target.replace(/\.mjs$/, '.d.mts'), target] : [target];
        const hit = cands.find((c) => existsSync(c)) ?? cands[0];
        add(hit.slice(root.length + 1));
      } else if (s === SELF || s.startsWith(`${SELF}/`)) {
        selfImports.add(s);
        if (followSelf) {
          const f = entryFile(pkg, `.${s.slice(SELF.length)}`, kind);
          if (f) add(f.replace(/^\.\//, '').replace(/^dist\//, `${base}/`));
          else missing.push(`self import ${s}`);
        }
      } else externals.add(s);
    }
  }
  return { files: seen, externals, selfImports, missing };
}
