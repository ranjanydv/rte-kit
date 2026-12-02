// Per-entry gate on the built package: files exist, forbidden specifiers and tokens are absent, directive rules hold.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { REPO, SELF, closure, entryFile, isBuiltin, readPkg } from './lib.mjs';

const root = resolve(process.argv[2] ?? REPO);
const pkg = readPkg(root);
const errors = [];
const fail = (m) => errors.push(m);

const NO_EDITOR = [/^@tiptap\//, /^prosemirror/];
const TOKENS = [/\bBuffer\b/, /\bprocess\./];
const HOOK = /\buse[A-Z]\w*\s*\(/;
// A reference directive pulls Node or DOM types into the consumer's program.
const REFERENCE = /^\/\/\/\s*<reference\s+(?:types|lib)=/m;
// Forbidden specifiers and required imports per entry (PLAN section 8). Later entries join in their own milestone.
const REACT = /^react(?:-dom)?(?:\/|$)/;
const RULES = {
  // The editor is vanilla: TipTap core is required, React never. Shared chunks with /renderer are walked too.
  '.': { forbid: [REACT, /^@tiptap\/react(?:\/|$)/], tokens: [], require: ['@tiptap/core'] },
  // /html needs only core, pm, starter-kit, image and table (PLAN section 4), and any DOM comes from the caller.
  './html': {
    forbid: [REACT, /^happy-dom(?:\/|$)/, /^jsdom(?:\/|$)/, /^@tiptap\/html(?:\/|$)/, /^@tiptap\/extensions(?:\/|$)/],
    tokens: [],
    require: ['@tiptap/pm/model'],
  },
  './upload': { forbid: [...NO_EDITOR, REACT], tokens: [] },
  './renderer': { forbid: [...NO_EDITOR, REACT], tokens: TOKENS },
  './renderer/react': { forbid: NO_EDITOR, tokens: TOKENS, hooks: true, require: ['react', `${SELF}/renderer`] },
  // The editor reaches /react through the package name, so its closure stops there: following it would walk into TipTap legitimately.
  './react': { forbid: NO_EDITOR, tokens: [], followSelf: false, require: ['react', 'react-dom', SELF] },
  // Browser-portable and framework-free: no editor, no React, no Node.
  './compress': { forbid: [...NO_EDITOR, REACT], tokens: TOKENS },
};

for (const [sub, target] of Object.entries(pkg.exports)) {
  for (const t of typeof target === 'string' ? [target] : Object.values(target)) {
    if (!existsSync(join(root, t))) fail(`exports ${sub}: missing file ${t}`);
  }
}

// Webpack drops a side-effect CSS import unless sideEffects lists it (Vite keeps it either way, so bundle-scan cannot see this).
const css = pkg.exports['./styles.css'];
if (css && !(Array.isArray(pkg.sideEffects) && pkg.sideEffects.includes(css))) fail(`package.json sideEffects must list ${css}`);

for (const [sub, rule] of Object.entries(RULES)) {
  if (!pkg.exports[sub]) {
    fail(`exports ${sub}: entry missing`);
    continue;
  }
  for (const kind of ['js', 'types']) {
    const c = closure(root, pkg, sub, kind, { followSelf: rule.followSelf ?? true });
    for (const m of c.missing) fail(`${sub} ${kind}: closure file missing: ${m}`);
    if (!c.files.size) fail(`${sub} ${kind}: empty closure`);
    for (const s of [...c.externals, ...c.selfImports]) {
      if (isBuiltin(s) || rule.forbid.some((re) => re.test(s))) fail(`${sub} ${kind}: forbidden import "${s}"`);
    }
    for (const f of c.files) {
      if (!existsSync(f)) continue;
      const code = readFileSync(f, 'utf8');
      for (const re of rule.tokens) if (re.test(code)) fail(`${sub} ${kind}: token ${re} in ${relative(root, f)}`);
      if (kind === 'js' && rule.hooks && HOOK.test(code)) fail(`${sub}: hook call in ${relative(root, f)}`);
      if (kind === 'types' && REFERENCE.test(code)) fail(`${sub} types: reference directive in ${relative(root, f)}`);
    }
    if (kind === 'js') {
      const have = new Set([...c.externals, ...c.selfImports]);
      for (const r of rule.require ?? []) if (!have.has(r)) fail(`${sub}: expected an import of "${r}"`);
    }
  }
}

// The editor's internals (Ctx, Part, ctxOf and the control defs) are not public: neither the declaration closure
// of '.' nor its export clause may name them.
const INTERNAL = /\b(?:Ctx|CtxOf|ctxOf|Part|Overlays|OverlayEntry|ToolbarControl|LinkControl|FullscreenControl|UploadController|ControlDef|ButtonDef|SelectDef|Controls)\b/;
const PUBLIC_JS = ['createEditor', 'escapeHtml', 'hasVisibleText', 'plainTextToHtml', 'presets', 'toExtensions', 'visibleTextLength'];
const dot = closure(root, pkg, '.', 'types');
for (const f of dot.files) {
  if (!existsSync(f)) continue;
  const hit = readFileSync(f, 'utf8').match(INTERNAL);
  if (hit) fail(`. types: internal name "${hit[0]}" in ${relative(root, f)}`);
}
const dotJs = entryFile(pkg, '.', 'js');
if (dotJs && existsSync(join(root, dotJs))) {
  const clause = [...readFileSync(join(root, dotJs), 'utf8').matchAll(/^export\s*\{([^}]*)\}/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/).pop())).filter(Boolean);
  const extra = clause.filter((n) => !PUBLIC_JS.includes(n));
  const lost = PUBLIC_JS.filter((n) => !clause.includes(n));
  if (extra.length || lost.length) fail(`.: export clause differs from the public list (extra: ${extra.join(', ') || 'none'}; missing: ${lost.join(', ') || 'none'})`);
}

// "use client" belongs to /react only, as the first statement.
const DIRECTIVE = /["']use (?:client|server)["']/;
const walkJs = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walkJs(p) : p.endsWith('.js') ? [p] : [];
  });
const reactEntry = entryFile(pkg, './react', 'js');
const reactFile = reactEntry && join(root, reactEntry);
const files = existsSync(join(root, 'dist')) ? walkJs(join(root, 'dist')) : [];
if (!files.length) fail('dist has no .js files');
for (const f of files) {
  const code = readFileSync(f, 'utf8');
  if (f === reactFile) {
    if (!/^\s*(?:\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(code)) fail(`${relative(root, f)}: "use client" is not the first statement`);
  } else if (DIRECTIVE.test(code)) fail(`${relative(root, f)}: a directive outside /react`);
}

if (errors.length) {
  console.error(`check-dist FAIL (${errors.length}):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-dist ok: ${Object.keys(RULES).join(', ')}; ${files.length} js files`);
