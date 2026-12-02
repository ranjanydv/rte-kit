import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// RTE_STYLES_CSS lets a mutation run point the same assertions at an edited copy.
const file = process.env.RTE_STYLES_CSS ?? fileURLToPath(new URL('../../src/styles/styles.css', import.meta.url));
const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule { prelude: string; body: string; children: Rule[]; parents: string[] }

// Brace-aware split: a block with nested braces is an at-rule group, otherwise a declaration block.
function parse(text: string, parents: string[] = []): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    const semi = text.indexOf(';', i);
    if (open === -1 || (semi !== -1 && semi < open)) {
      i = semi === -1 ? text.length : semi + 1;
      continue;
    }
    let depth = 1;
    let j = open + 1;
    for (; depth && j < text.length; j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0;
    const body = text.slice(open + 1, j - 1);
    const prelude = text.slice(i, open).trim();
    const nested = body.includes('{');
    out.push({ prelude, body, parents, children: nested ? parse(body, [...parents, prelude]) : [] });
    i = j;
  }
  return out;
}
function leaves(rules: Rule[]): Rule[] {
  return rules.flatMap((r) => (r.children.length ? leaves(r.children) : [r]));
}
const tree = parse(css);
const styleRules = leaves(tree).filter((r) => !r.prelude.startsWith('@') && !r.parents.some((p) => p.startsWith('@keyframes')));
const decls = (r: Rule) =>
  Object.fromEntries(
    r.body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const k = d.indexOf(':');
      return [d.slice(0, k).trim(), d.slice(k + 1).trim()];
    }),
  ) as Record<string, string>;
// Depth-aware: commas inside :where(...) or :not(...) do not split.
function selectorsOf(r: Rule): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < r.prelude.length; i++) {
    const c = r.prelude[i];
    depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (c === ',' && depth === 0) {
      out.push(r.prelude.slice(from, i).trim());
      from = i + 1;
    }
  }
  return [...out, r.prelude.slice(from).trim()];
}
const rulesFor = (needle: string) => styleRules.filter((r) => r.prelude.includes(needle));
const declared = (prop: string) => styleRules.some((r) => prop in decls(r));

function stripWhere(sel: string): string {
  let s = sel;
  for (let at = s.indexOf(':where('); at !== -1; at = s.indexOf(':where(')) {
    let depth = 0;
    let end = at + ':where'.length;
    do depth += s[end] === '(' ? 1 : s[end] === ')' ? -1 : 0;
    while (depth && ++end < s.length);
    s = s.slice(0, at) + s.slice(end + 1);
  }
  return s;
}

// WCAG 2.x relative luminance and ratio.
function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [16, 8, 0].map((s) => ((n >> s) & 255) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
function lightDark(token: string): [string, string] {
  const m = new RegExp(`${token}:\\s*light-dark\\(\\s*(#[0-9a-fA-F]{6})\\s*,\\s*(#[0-9a-fA-F]{6})\\s*\\)`).exec(css);
  if (!m) throw new Error(`${token} is not a light-dark() pair of 6-digit hex colors`);
  return [m[1]!, m[2]!];
}

const TOKENS = [
  '--rte-bg', '--rte-bg-focus', '--rte-fg', '--rte-muted-fg', '--rte-border', '--rte-ring', '--rte-radius', '--rte-danger',
  '--rte-control-size', '--rte-control-radius', '--rte-control-gap', '--rte-hover-bg', '--rte-pressed-bg', '--rte-pressed-fg',
  '--rte-separator',
  '--rte-popover-bg', '--rte-popover-fg', '--rte-popover-border', '--rte-popover-shadow', '--rte-z-overlay',
  '--rte-content-min-h', '--rte-content-max-h', '--rte-content-padding', '--rte-placeholder-fg', '--rte-selection-bg',
  '--rte-selected-node-outline', '--rte-link-fg', '--rte-image-radius', '--rte-scroll-offset',
  '--rte-table-border', '--rte-table-header-bg', '--rte-table-cell-padding', '--rte-table-selected-bg',
  '--rte-upload-bg', '--rte-upload-progress',
];

describe('styles.css structure', () => {
  it('the file parses into rules (positive control for every other assertion)', () => {
    expect(styleRules.length).toBeGreaterThan(40);
  });

  it('the @layer statement comes first', () => {
    expect(css.trimStart().startsWith('@layer rte.base, rte.content;')).toBe(true);
  });

  it('every rule sits in one of the two layers', () => {
    const top = tree.filter((r) => !r.prelude.startsWith('@layer rte.base, rte.content'));
    expect(top.length).toBeGreaterThan(0);
    for (const r of top) expect(r.prelude).toMatch(/^@layer rte\.(base|content)$/);
  });

  it('every selector is wrapped in :where() and carries at most pseudo-elements outside it', () => {
    for (const r of styleRules) {
      for (const sel of selectorsOf(r)) {
        expect(sel.startsWith(':where('), sel).toBe(true);
        expect(stripWhere(sel), sel).toMatch(/^(\s*::[a-z-]+)*\s*$/);
      }
    }
  });

  it('has no bare :root, html or body selector', () => {
    for (const r of styleRules) for (const sel of selectorsOf(r)) expect(sel, sel).not.toMatch(/:root|(^|[\s(,])(html|body)\b/);
  });

  it('has no @property and no prefers-color-scheme', () => {
    expect(css).not.toMatch(/@property/);
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it('defines every §6.5 token on the root and on [data-rte-content]', () => {
    const block = styleRules.find((r) => r.prelude.includes('[data-rte-slot="root"]') && r.prelude.includes('[data-rte-content]') && '--rte-bg' in decls(r));
    expect(block, 'token block').toBeDefined();
    const d = decls(block!);
    for (const t of TOKENS) expect(d[t], t).toBeTruthy();
  });

  it('uses system colors for the surface defaults', () => {
    const d = decls(styleRules.find((r) => '--rte-bg' in decls(r))!);
    expect(d['--rte-bg']).toBe('Canvas');
    expect(d['--rte-fg']).toBe('CanvasText');
    expect(d['--rte-selection-bg']).toBe('Highlight');
    expect(d['--rte-ring']).toBe('Highlight');
    expect(d['--rte-radius']).toBe('8px');
    expect(d['--rte-control-size']).toBe('32px');
  });

  it('raises the control size to 44px under pointer: coarse', () => {
    const coarse = leaves(tree).filter((r) => r.parents.includes('@media (pointer: coarse)') && '--rte-control-size' in decls(r));
    expect(coarse.map((r) => decls(r)['--rte-control-size'])).toEqual(['44px']);
  });

  it('every hover rule sits inside @media (hover: hover)', () => {
    const hovers = styleRules.filter((r) => r.prelude.includes(':hover'));
    expect(hovers.length).toBeGreaterThan(0);
    for (const r of hovers) expect(r.parents, r.prelude).toContain('@media (hover: hover)');
  });

  it('every transition sits inside @media (prefers-reduced-motion: no-preference)', () => {
    const t = styleRules.filter((r) => 'transition' in decls(r) || 'transition-property' in decls(r));
    expect(t.length).toBeGreaterThan(0);
    for (const r of t) expect(r.parents, r.prelude).toContain('@media (prefers-reduced-motion: no-preference)');
  });

  it('has a forced-colors block that draws state and boundaries with system-color borders', () => {
    const fc = leaves(tree).filter((r) => r.parents.includes('@media (forced-colors: active)'));
    expect(fc.length).toBeGreaterThan(0);
    const text = fc.map((r) => `${r.prelude}{${r.body}}`).join('\n');
    for (const part of ['toolbar', 'aria-pressed', 'separator', 'bubble', 'link-popover', 'Highlight', 'CanvasText', 'ButtonText']) {
      expect(text, part).toContain(part);
    }
    const pressed = fc.find((r) => r.prelude.includes('aria-pressed'))!;
    expect(decls(pressed).border ?? decls(pressed).outline ?? decls(pressed)['border-color']).toMatch(/Highlight/);
  });
});

describe('styles.css contrast (WCAG against Canvas #ffffff light and #121212 dark)', () => {
  // --rte-ring is the system Highlight by owner choice, so only the light-dark() grays are checked here.
  const cases: [string, number][] = [['--rte-muted-fg', 4.5], ['--rte-border', 3], ['--rte-separator', 3], ['--rte-pressed-bg', 3]];
  for (const [token, min] of cases) {
    it(`${token} is at least ${min}:1 in both schemes`, () => {
      const [l, d] = lightDark(token);
      expect(ratio(l, '#ffffff'), `${token} light ${l}`).toBeGreaterThanOrEqual(min);
      expect(ratio(d, '#121212'), `${token} dark ${d}`).toBeGreaterThanOrEqual(min);
    });
  }

  it('--rte-pressed-fg is at least 4.5:1 on --rte-pressed-bg in both schemes', () => {
    const [bl, bd] = lightDark('--rte-pressed-bg');
    const [fl, fd] = lightDark('--rte-pressed-fg');
    expect(ratio(fl, bl)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(fd, bd)).toBeGreaterThanOrEqual(4.5);
  });

  it('--rte-muted-fg stays readable on --rte-hover-bg', () => {
    const [ml, md] = lightDark('--rte-muted-fg');
    const [hl, hd] = lightDark('--rte-hover-bg');
    expect(ratio(ml, hl)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(md, hd)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('styles.css behaviour rules', () => {
  const rootRules = () => rulesFor('[data-rte-slot="root"]');

  it('the root always has a background and re-declares color, caret-color and accent-color from tokens', () => {
    const r = rootRules().find((x) => 'color-scheme' in decls(x) === false && 'background-color' in decls(x))!;
    const d = decls(r);
    expect(d['background-color']).toBe('var(--rte-bg)');
    expect(d.color).toBe('var(--rte-fg)');
    expect(d['caret-color']).toBe('var(--rte-fg)');
    expect(d['accent-color']).toBe('var(--rte-ring)');
  });

  it('[data-rte-theme] forces color-scheme', () => {
    const t = Object.fromEntries(styleRules.filter((r) => r.prelude.includes('data-rte-theme')).map((r) => [r.prelude, decls(r)['color-scheme']]));
    expect(Object.values(t).sort()).toEqual(['dark', 'light']);
    expect(Object.keys(t).find((k) => k.includes('dark'))).toBeDefined();
  });

  it('controls size from the token with a 24px floor, never with a fixed inline-size', () => {
    const c = rulesFor('[data-rte-slot="button"]').concat(rulesFor('[data-rte-slot="select"]')).map(decls);
    const sized = c.filter((d) => 'min-inline-size' in d || 'min-block-size' in d);
    expect(sized.length).toBeGreaterThan(0);
    for (const d of sized) {
      expect(d['min-block-size']).toBe('max(24px, var(--rte-control-size))');
      expect(d['inline-size']).toBeUndefined();
      expect(d['block-size']).toBeUndefined();
    }
    expect(c.some((d) => d['min-inline-size'] === 'max(24px, var(--rte-control-size))')).toBe(true);
  });

  it('toolbar groups lay their controls out in a flex row, like the toolbar', () => {
    const r = rulesFor('[data-rte-slot="group"]').find((x) => decls(x).display === 'flex')!;
    expect(r).toBeDefined();
    expect(decls(r)['align-items']).toBe('center');
    expect(decls(r).gap).toBe('var(--rte-control-gap)');
  });

  it('controls keep a :focus-visible outline with an offset and pressed/disabled states come from ARIA', () => {
    const fv = styleRules.find((r) => r.prelude.includes(':focus-visible') && r.prelude.includes('button'))!;
    expect(decls(fv).outline).toMatch(/var\(--rte-ring\)/);
    expect(decls(fv)['outline-offset']).toBeTruthy();
    const pressed = rulesFor('[aria-pressed="true"]').find((r) => !r.prelude.includes(':hover') && !r.parents.some((p) => p.startsWith('@media (forced')))!;
    expect(decls(pressed)['background-color']).toBe('var(--rte-pressed-bg)');
    expect(decls(pressed).color).toBe('var(--rte-pressed-fg)');
    const disabled = rulesFor('[aria-disabled="true"]').find((r) => !r.prelude.includes(':hover') && !r.parents.some((p) => p.startsWith('@media (forced')))!;
    expect(decls(disabled).opacity).toBeTruthy();
  });

  it('separators are drawn with border-inline-start', () => {
    const sep = rulesFor('[data-rte-slot="separator"]').find((r) => !r.parents.some((p) => p.startsWith('@media (forced')))!;
    expect(decls(sep)['border-inline-start']).toMatch(/var\(--rte-separator\)/);
  });

  for (const slot of ['bubble', 'image-menu', 'table-menu', 'link-popover']) {
    it(`popover ${slot} is fixed, script-positioned and hidden until [data-rte-active]`, () => {
      const own = styleRules.filter(
        (r) => selectorsOf(r).some((s) => s.includes(`[data-rte-slot="${slot}"]`) && !s.includes(':not([data-rte-active])')) && !r.parents.some((p) => p.startsWith('@media (forced')),
      );
      const merged = Object.assign({}, ...own.map(decls)) as Record<string, string>;
      expect(merged.position).toBe('fixed');
      expect(merged.inset).toBe('auto');
      expect(merged.margin).toBe('0');
      expect(merged.visibility).toBeUndefined();
      const hidden = styleRules.find((r) => r.prelude.includes(`[data-rte-slot="${slot}"]:not([data-rte-active])`));
      expect(hidden && decls(hidden).visibility, 'hidden rule').toBe('hidden');
    });
  }

  it('popovers share one surface: popover tokens, 1px border, shadow, z-index token', () => {
    const r = styleRules.find((x) => x.prelude.includes('[data-rte-slot="bubble"]') && 'position' in decls(x))!;
    const d = decls(r);
    expect(d['background-color']).toBe('var(--rte-popover-bg)');
    expect(d.color).toBe('var(--rte-popover-fg)');
    expect(d.border).toBe('1px solid var(--rte-popover-border)');
    expect(d['box-shadow']).toBe('var(--rte-popover-shadow)');
    expect(d['z-index']).toBe('var(--rte-z-overlay)');
  });

  it('fullscreen is a fixed full-viewport root with safe-area padding, containment and no height cap', () => {
    const r = rulesFor('[data-rte-fullscreen]').find((x) => 'position' in decls(x))!;
    const d = decls(r);
    expect(d.position).toBe('fixed');
    expect(d.inset).toBe('0');
    expect(d['z-index']).toBe('var(--rte-z-overlay)');
    expect(d['overscroll-behavior']).toBe('contain');
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(d[`padding-${side}`] ?? '', side).toBe(`max(var(--rte-content-padding), env(safe-area-inset-${side}))`);
    }
    const scroller = rulesFor('[data-rte-fullscreen]').find((x) => x.prelude.includes('[data-rte-slot="content"]'))!;
    expect(decls(scroller)['max-block-size']).toBe('none');
    expect(decls(scroller)['overscroll-behavior']).toBe('contain');
  });

  it('the scroller uses the content tokens and scrolls vertically', () => {
    const r = styleRules.find((x) => x.prelude.startsWith(':where([data-rte-slot="content"])') && 'overflow-y' in decls(x))!;
    const d = decls(r);
    expect(d['min-block-size']).toBe('var(--rte-content-min-h)');
    expect(d['max-block-size']).toBe('var(--rte-content-max-h)');
    expect(d['overflow-y']).toBe('auto');
  });

  it('content rules are scoped to [data-rte-content] and cover the renderer output', () => {
    for (const needle of ['h2', ':is(ul, ol)', 'blockquote', ' hr)', ' code)', ' a)', ' img)', ' table)', '[data-rte-table-scroll]', '[data-numeric]', '.selectedCell', 'is-editor-empty', '::selection', 'ProseMirror-selectednode', '[data-rte-target]']) {
      const plain = rulesFor(needle).filter((r) => !r.parents.some((p) => p.startsWith('@media (forced')));
      expect(plain.some((r) => r.prelude.includes('[data-rte-content]')), needle).toBe(true);
    }
    const layered = tree.find((r) => r.prelude === '@layer rte.content')!;
    expect(layered.children.length).toBeGreaterThan(10);
  });

  it('headings keep a scroll margin and the placeholder reads data-placeholder', () => {
    expect(rulesFor('h2').some((r) => decls(r)['scroll-margin-top'] === 'var(--rte-scroll-offset)')).toBe(true);
    const ph = rulesFor('is-editor-empty').find((r) => r.prelude.includes('::before'))!;
    expect(decls(ph).content).toBe('attr(data-placeholder)');
    expect(decls(ph).color).toBe('var(--rte-placeholder-fg)');
  });

  it('numeric cells use tabular numbers and end alignment', () => {
    const d = decls(rulesFor('[data-numeric]')[0]!);
    expect(d['font-variant-numeric']).toBe('tabular-nums');
    expect(d['text-align']).toBe('end');
  });

  it('table scroll wrappers scroll horizontally', () => {
    expect(rulesFor('[data-rte-table-scroll]').some((r) => decls(r)['overflow-x'] === 'auto')).toBe(true);
  });

  it('the upload progress bar is styled only by accent-color and an inline size', () => {
    const p = styleRules.filter((r) => selectorsOf(r).some((s) => /\bprogress\b/.test(s)) && r.prelude.includes('[data-rte-slot="upload"]'));
    expect(p.length).toBeGreaterThan(0);
    const keys = new Set(p.flatMap((r) => Object.keys(decls(r))));
    expect([...keys].sort()).toEqual(['accent-color', 'inline-size']);
    expect(p.some((r) => decls(r)['accent-color'] === 'var(--rte-upload-progress)')).toBe(true);
    expect(rulesFor('[data-rte-slot="upload"]').some((r) => decls(r)['background-color'] === 'var(--rte-upload-bg)')).toBe(true);
  });

  it('the invalid state uses a --rte-danger border through :has()', () => {
    const r = styleRules.find((x) => x.prelude.includes(':has([data-rte-content][aria-invalid="true"])'))!;
    expect(decls(r)['border-color']).toBe('var(--rte-danger)');
  });

  it('an invalid link URL draws a --rte-danger border, dashed under forced colors', () => {
    const own = rulesFor('input[data-rte-invalid]').filter((r) => !r.parents.some((q) => q.startsWith('@media (forced')));
    expect(own).toHaveLength(1);
    expect(decls(own[0]!)['border-color']).toBe('var(--rte-danger)');
    // It must come after the rule that sets the control border, or the base border wins.
    const base = styleRules.findIndex((r) => r.prelude.includes('link-popover"] :is(input:not([role="switch"]), button)'));
    expect(base).toBeGreaterThanOrEqual(0);
    expect(styleRules.indexOf(own[0]!)).toBeGreaterThan(base);
    const forced = rulesFor('input[data-rte-invalid]').find((r) => r.parents.includes('@media (forced-colors: active)'))!;
    expect(decls(forced)['border-style']).toBe('dashed');
  });

  it('disabled looks muted and focus-within uses --rte-bg-focus', () => {
    const dis = rulesFor('[data-rte-disabled]').find((r) => !r.parents.some((p) => p.startsWith('@media (forced')))!;
    expect(decls(dis).color).toBe('var(--rte-muted-fg)');
    expect(rulesFor(':focus-within').some((r) => decls(r)['background-color'] === 'var(--rte-bg-focus)')).toBe(true);
  });

  it('keeps the ProseMirror base rules TipTap would inject (injectCSS is false)', () => {
    for (const needle of ['.ProseMirror', 'pre', 'img.ProseMirror-separator', '.ProseMirror-gapcursor', '.ProseMirror-hideselection', '.ProseMirror-focused .ProseMirror-gapcursor']) {
      expect(rulesFor(needle).length, needle).toBeGreaterThan(0);
    }
    expect(css).toContain('@keyframes ProseMirror-cursor-blink');
    expect(declared('white-space')).toBe(true);
  });
});
