import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuiltinItem, ControlDef, Ctx, ItemRef, ToolbarControl, ToolbarItem, EditorOptions } from '../../src/editor/contracts';
import { DEFAULT_BUBBLE, DEFAULT_TOOLBAR, resolveItems } from '../../src/editor/items';
import { mountToolbar } from '../../src/editor/toolbar';
import { presets } from '../../src/schema/presets';
import type { Preset } from '../../src/schema/types';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<'html'>[] = [];
const extra: ToolbarControl[] = [];
afterEach(() => {
  while (extra.length) extra.pop()!.destroy();
  while (mounted.length) mounted.pop()!.cleanup();
});

function setup(opts: Partial<Omit<EditorOptions<'html'>, 'element'>> = {}) {
  const m = mount<'html'>({ preset: presets.full, value: '<p>hello</p>', ...opts });
  mounted.push(m);
  return m;
}
const toolbarOf = (m: Mounted<'html'>) => m.root.querySelector<HTMLElement>('[data-rte-slot=toolbar]')!;
const itemsOf = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-rte-item]')];
const idsOf = (el: HTMLElement) => itemsOf(el).map((i) => i.dataset.rteItem);
const btnOf = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-rte-item="${id}"]`)!;
const doc = (m: Mounted<'html'>) => JSON.stringify(m.instance.editor.getJSON());

/** A toolbar built by hand on an editor created with toolbar:false, so fakes can stand in for the other parts. */
function bare(refs: ItemRef[], opts: Partial<Omit<EditorOptions<'html'>, 'element'>> = {}) {
  const m = setup({ toolbar: false, ...opts });
  const tb = mountToolbar(m.ctx, refs);
  extra.push(tb);
  return { m, tb, el: tb.el };
}
type Mutable = { -readonly [K in keyof Ctx]: Ctx[K] };
function fakes(ctx: Ctx) {
  const c = ctx as Mutable;
  const root = ctx.root;
  const fs = {
    active: false,
    enter: vi.fn(),
    exit: vi.fn(),
    toggle: vi.fn(() => {
      fs.active = !fs.active;
      root.toggleAttribute('data-rte-fullscreen', fs.active);
    }),
    destroy() {},
  };
  const link = { isOpen: false, open: vi.fn(), close: vi.fn(), destroy() {} };
  const upload = { on: true, pick: vi.fn(), enabled: () => upload.on, destroy() {} };
  c.fullscreen = fs as never;
  c.link = link as never;
  c.upload = upload as never;
  return { fs, link, upload };
}

const key = (target: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};
const tabindexes = (el: HTMLElement) => itemsOf(el).map((i) => i.getAttribute('tabindex'));
const ALL: BuiltinItem[] = [
  'block', 'bold', 'italic', 'underline', 'strike', 'code', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule',
  'link', 'image', 'table', 'clearFormatting', 'undo', 'redo', 'fullscreen',
];

describe('toolbar: structure (B18)', () => {
  it('is a labelled role=toolbar that controls the textbox, placed before the content', () => {
    const m = setup();
    const tb = toolbarOf(m);
    expect(tb.tagName).toBe('DIV');
    expect(tb.getAttribute('role')).toBe('toolbar');
    expect(tb.getAttribute('aria-label')).toBe('Editor toolbar');
    expect(tb.getAttribute('aria-controls')).toBe(m.ctx.textboxId);
    expect(m.root.ownerDocument.getElementById(m.ctx.textboxId)).toBe(m.ctx.textbox);
    expect(tb.getAttribute('focusgroup')).toBe('toolbar wrap');
    expect(tb.nextElementSibling).toBe(m.ctx.scroller);
    expect(m.ctx.toolbar!.el).toBe(tb);
  });

  it('wraps each separator-delimited run in a labelled role=group and keeps every control reachable', () => {
    const m = setup();
    const tb = toolbarOf(m);
    const groups = [...tb.querySelectorAll<HTMLElement>('[role=group]')];
    expect(groups.length).toBe(tb.querySelectorAll('[role=separator]').length + 1);
    for (const g of groups) {
      expect(g.parentElement).toBe(tb);
      expect(g.getAttribute('aria-label')).toBeTruthy();
    }
    expect(new Set(groups.map((g) => g.getAttribute('aria-label'))).size).toBe(groups.length);
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Text style', 'Formatting', 'Lists', 'Insert', 'Clear formatting', 'History', 'View',
    ]);
    expect(groups.flatMap((g) => idsOf(g))).toEqual(idsOf(tb));
    expect([...tb.children].filter((c) => c.getAttribute('role') === 'separator').length).toBe(groups.length - 1);
  });

  it('relabels the groups when the labels option changes', () => {
    const m = setup();
    m.instance.setOptions({ labels: { groupFormat: 'Formatierung' } });
    const g = toolbarOf(m).querySelectorAll<HTMLElement>('[role=group]')[1]!;
    expect(g.getAttribute('aria-label')).toBe('Formatierung');
  });

  it('uses role=separator with a vertical orientation, between the groups', () => {
    const m = setup();
    const tb = toolbarOf(m);
    const seps = [...tb.querySelectorAll('[data-rte-slot=separator]')];
    expect(seps.length).toBeGreaterThan(2);
    for (const s of seps) {
      expect(s.getAttribute('role')).toBe('separator');
      expect(s.getAttribute('aria-orientation')).toBe('vertical');
    }
  });

  it('every item is a typed button or the block select, with a name and a tooltip', () => {
    const m = setup();
    const tb = toolbarOf(m);
    for (const i of itemsOf(tb)) {
      expect(i.getAttribute('aria-label'), i.dataset.rteItem).toBeTruthy();
      if (i.tagName === 'BUTTON') {
        expect((i as HTMLButtonElement).type).toBe('button');
        expect(i.title).toBe(i.getAttribute('aria-label'));
        expect(i.querySelector('span[data-rte-icon] > svg')).not.toBeNull();
      } else expect(i.dataset.rteSlot).toBe('select');
    }
    expect(btnOf(tb, 'fullscreen').dataset.rteSlot).toBe('fullscreen');
  });

  it('DEFAULT_TOOLBAR and DEFAULT_BUBBLE are the specified lists', () => {
    expect(DEFAULT_TOOLBAR).toEqual([
      'block', '|', 'bold', 'italic', 'underline', 'strike', 'code', '|', 'bulletList', 'orderedList', '|', 'link', 'image',
      'table', 'horizontalRule', '|', 'clearFormatting', '|', 'undo', 'redo', '|', 'fullscreen',
    ]);
    expect(DEFAULT_BUBBLE).toEqual(['bold', 'italic', 'underline', 'link']);
  });

  it('toolbar:false mounts none, a function gets the defaults and the preset', () => {
    expect(toolbarOf(setup({ toolbar: false }))).toBeNull();
    const seen = vi.fn((d: ItemRef[], _p: Preset): ItemRef[] => d.filter((x) => x === 'bold'));
    const m = setup({ toolbar: seen });
    expect(seen.mock.calls[0]![0]).toEqual(DEFAULT_TOOLBAR);
    expect(seen.mock.calls[0]![1]).toBe(presets.full);
    expect(idsOf(toolbarOf(m))).toEqual(['bold']);
  });

  it('starts inert when the editor starts read-only, and setEditable toggles it (B12)', () => {
    const m = setup({ editable: false });
    expect(toolbarOf(m).inert).toBe(true);
    m.instance.setEditable(true);
    expect(toolbarOf(m).inert).toBe(false);
    m.instance.setEditable(false);
    expect(toolbarOf(m).inert).toBe(true);
  });

  it('labels and icons update in place through setOptions', () => {
    const m = setup();
    const tb = toolbarOf(m);
    const bold = btnOf(tb, 'bold');
    m.instance.setOptions({ labels: { toolbar: 'Barre', bold: 'Gras', heading: (n) => `Titre ${n}` } });
    expect(tb.getAttribute('aria-label')).toBe('Barre');
    expect(btnOf(tb, 'bold')).toBe(bold);
    expect(bold.getAttribute('aria-label')).toBe('Gras');
    expect(bold.title).toBe('Gras');
    expect([...btnOf(tb, 'block').querySelectorAll('option')].map((o) => o.textContent)).toContain('Titre 2');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" data-mine="1"><circle cx="12" cy="12" r="4"/></svg>';
    m.instance.setOptions({ icons: { bold: svg } });
    expect(btnOf(tb, 'bold')).toBe(bold);
    expect(bold.querySelector('svg[data-mine]')).not.toBeNull();
    expect(bold.querySelectorAll('[data-rte-icon]')).toHaveLength(1);
  });

  it('an Element icon override is in the toolbar and in a second render of the same ctx', () => {
    const el = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" data-shared="1"/>', 'image/svg+xml').documentElement;
    const m = setup({ icons: { bold: el } });
    expect(btnOf(toolbarOf(m), 'bold').querySelector('svg[data-shared]')).not.toBeNull();
    const second = mountToolbar(m.ctx, ['bold']);
    extra.push(second);
    expect(btnOf(second.el, 'bold').querySelector('svg[data-shared]')).not.toBeNull();
    expect(btnOf(toolbarOf(m), 'bold').querySelector('svg[data-shared]')).not.toBeNull();
  });
});

describe('toolbar: one tab stop and the roving fallback (B18)', () => {
  const tabbable = (tb: HTMLElement) => itemsOf(tb).filter((i) => (i as HTMLButtonElement).tabIndex >= 0);

  it('has exactly one tabbable control, so Tab reaches the content in 2 stops', () => {
    const m = setup();
    const tb = toolbarOf(m);
    expect(tabbable(tb)).toHaveLength(1);
    expect(tabbable(tb)[0]).toBe(itemsOf(tb)[0]);
    expect(tb.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    const content = m.ctx.textbox;
    expect(content.getAttribute('contenteditable')).toBe('true');
    expect(content.hasAttribute('tabindex') && content.tabIndex < 0).toBe(false);
  });

  it('focusin moves the tab stop, and the old one drops out', () => {
    const { el } = bare(['bold', 'italic', 'underline']);
    expect(tabindexes(el)).toEqual(['0', '-1', '-1']);
    itemsOf(el)[2]!.focus();
    expect(tabindexes(el)).toEqual(['-1', '-1', '0']);
    itemsOf(el)[0]!.focus();
    expect(tabindexes(el)).toEqual(['0', '-1', '-1']);
  });

  it('ArrowRight and ArrowLeft move and wrap, and prevent the default', () => {
    const { el } = bare(['bold', '|', 'italic', 'underline']);
    const [a, b, c] = itemsOf(el) as [HTMLElement, HTMLElement, HTMLElement];
    a.focus();
    expect(key(a, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(b);
    key(b, 'ArrowRight');
    expect(document.activeElement).toBe(c);
    expect(key(c, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(a);
    expect(key(a, 'ArrowLeft').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(c);
    key(c, 'ArrowLeft');
    expect(document.activeElement).toBe(b);
    expect(tabindexes(el)).toEqual(['-1', '0', '-1']);
  });

  it('reverses the arrows in RTL, read at event time', () => {
    const { el } = bare(['bold', 'italic', 'underline']);
    const [a, b, c] = itemsOf(el) as [HTMLElement, HTMLElement, HTMLElement];
    a.focus();
    key(a, 'ArrowRight');
    expect(document.activeElement).toBe(b);
    el.style.direction = 'rtl';
    key(b, 'ArrowRight');
    expect(document.activeElement).toBe(a);
    key(a, 'ArrowLeft');
    expect(document.activeElement).toBe(b);
    key(b, 'ArrowLeft');
    expect(document.activeElement).toBe(c);
    el.style.direction = 'ltr';
    key(c, 'ArrowRight');
    expect(document.activeElement).toBe(a);
  });

  it('Home and End go to the ends', () => {
    const { el } = bare(['bold', 'italic', 'underline']);
    const [a, b, c] = itemsOf(el) as [HTMLElement, HTMLElement, HTMLElement];
    b.focus();
    expect(key(b, 'End').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(c);
    expect(key(c, 'Home').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(a);
  });

  it('prevents only the keys it handles', () => {
    const { el } = bare(['bold', 'italic']);
    const a = itemsOf(el)[0]!;
    a.focus();
    for (const k of ['Tab', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'a', 'Escape']) expect(key(a, k).defaultPrevented, k).toBe(false);
    for (const mod of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey'] as const) {
      expect(key(a, 'ArrowRight', { [mod]: true }).defaultPrevented, mod).toBe(false);
      expect(key(a, 'Home', { [mod]: true }).defaultPrevented, mod).toBe(false);
    }
    expect(document.activeElement).toBe(a);
  });

  it('keeps Up, Down, Home and End in the block select but lets Left and Right leave it', () => {
    const { el } = bare(['block', 'bold', 'italic']);
    const select = btnOf(el, 'block');
    select.focus();
    for (const k of ['ArrowUp', 'ArrowDown', 'Home', 'End']) {
      expect(key(select, k).defaultPrevented, k).toBe(false);
      expect(document.activeElement, k).toBe(select);
    }
    expect(key(select, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btnOf(el, 'bold'));
    key(btnOf(el, 'bold'), 'ArrowLeft');
    expect(document.activeElement).toBe(select);
    expect(key(select, 'ArrowLeft').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(btnOf(el, 'italic'));
  });

  it('leaves the arrows to native focusgroup where it exists: attribute set, no roving script', () => {
    Object.defineProperty(HTMLElement.prototype, 'focusGroup', { value: '', configurable: true });
    try {
      const { el } = bare(['bold', 'italic', 'underline']);
      expect(el.getAttribute('focusgroup')).toBe('toolbar wrap');
      expect(tabindexes(el)).toEqual([null, null, null]);
      const [a] = itemsOf(el) as [HTMLElement];
      a.focus();
      expect(key(a, 'ArrowRight').defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(a);
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).focusGroup;
    }
  });

  it('keeps one Tab stop and script arrows through the select under native focusgroup, with no focusgroup attribute', () => {
    Object.defineProperty(HTMLElement.prototype, 'focusGroup', { value: '', configurable: true });
    try {
      const { el } = bare(['block', 'bold', 'italic']);
      expect(el.hasAttribute('focusgroup')).toBe(false);
      expect(tabindexes(el)).toEqual(['0', '-1', '-1']);
      const [select, bold, italic] = itemsOf(el) as [HTMLElement, HTMLElement, HTMLElement];
      select.focus();
      expect(key(select, 'ArrowRight').defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(bold);
      expect(tabindexes(el)).toEqual(['-1', '0', '-1']);
      key(bold, 'ArrowRight');
      expect(document.activeElement).toBe(italic);
      key(italic, 'ArrowRight');
      expect(document.activeElement).toBe(select);
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).focusGroup;
    }
  });

  it('installs the roving fallback, beside the focusgroup attribute, where focusGroup is missing', () => {
    expect('focusGroup' in HTMLElement.prototype).toBe(false);
    const { el } = bare(['bold', 'italic', 'underline']);
    expect(el.getAttribute('focusgroup')).toBe('toolbar wrap');
    expect(tabindexes(el)).toEqual(['0', '-1', '-1']);
    const [a, b] = itemsOf(el) as [HTMLElement, HTMLElement];
    a.focus();
    expect(key(a, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(b);
  });

  it('focus(id) focuses that control and reports whether focus moved', () => {
    const { tb, el } = bare(['bold', 'italic', 'underline']);
    expect(tb.focus('underline')).toBe(true);
    expect(document.activeElement).toBe(btnOf(el, 'underline'));
    expect(tb.focus('nope')).toBe(false);
    expect(document.activeElement).toBe(btnOf(el, 'underline'));
    (document.activeElement as HTMLElement).blur();
    expect(tb.focus()).toBe(true);
    expect(document.activeElement).toBe(btnOf(el, 'underline'));
  });
});

describe('toolbar: state and clicks', () => {
  it('aria-pressed sits only on toggles', () => {
    const m = setup();
    const tb = toolbarOf(m);
    for (const i of itemsOf(tb)) {
      const toggles = ['bold', 'italic', 'underline', 'strike', 'code', 'bulletList', 'orderedList', 'link', 'fullscreen'];
      expect(i.hasAttribute('aria-pressed'), i.dataset.rteItem).toBe(toggles.includes(i.dataset.rteItem!));
    }
  });

  it('a mark button toggles the mark and its pressed state', () => {
    const m = setup();
    const e = m.instance.editor;
    e.commands.setTextSelection({ from: 1, to: 6 });
    const bold = btnOf(toolbarOf(m), 'bold');
    expect(bold.getAttribute('aria-pressed')).toBe('false');
    bold.click();
    expect(m.instance.getValue()).toBe('<p><strong>hello</strong></p>');
    expect(bold.getAttribute('aria-pressed')).toBe('true');
    bold.click();
    expect(m.instance.getValue()).toBe('<p>hello</p>');
    expect(bold.getAttribute('aria-pressed')).toBe('false');
  });

  it('undo and redo are aria-disabled until usable, stay focusable, and a click does nothing', () => {
    const m = setup();
    const tb = toolbarOf(m);
    const undo = btnOf(tb, 'undo') as HTMLButtonElement;
    const redo = btnOf(tb, 'redo');
    expect(undo.getAttribute('aria-disabled')).toBe('true');
    expect(undo.disabled).toBe(false);
    const before = doc(m);
    undo.click();
    redo.click();
    expect(doc(m)).toBe(before);
    typeText(m.instance.editor, 'x');
    expect(undo.getAttribute('aria-disabled')).not.toBe('true');
    expect(redo.getAttribute('aria-disabled')).toBe('true');
    undo.click();
    expect(m.instance.getValue()).toBe('<p>hello</p>');
    expect(redo.getAttribute('aria-disabled')).not.toBe('true');
    redo.click();
    expect(m.instance.getValue()).toBe('<p>hellox</p>');
  });

  it('stays silent in the DOM over 100 keystrokes after the first sync (§8)', () => {
    const m = setup();
    const tb = toolbarOf(m);
    typeText(m.instance.editor, 'x');
    const mo = new MutationObserver(() => {});
    mo.observe(tb, { attributes: true, childList: true, subtree: true, characterData: true });
    for (const ch of 'abcdefghij'.repeat(10)) typeText(m.instance.editor, ch);
    expect(m.instance.getValue()).toContain('abcdefghij');
    expect(mo.takeRecords()).toHaveLength(0);
    m.instance.editor.commands.setTextSelection({ from: 1, to: 4 });
    btnOf(tb, 'bold').click();
    expect(mo.takeRecords().length).toBeGreaterThan(0);
    mo.disconnect();
  });

  it('a custom ToolbarItem renders, runs with the editor and can be a toggle', () => {
    const run = vi.fn();
    let on = false;
    const item: ToolbarItem = {
      id: 'shout',
      label: 'Shout',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4l16 16"/></svg>',
      isActive: () => on,
      run,
    };
    const plain: ToolbarItem = { id: 'plain', label: 'Plain text', run: () => {} };
    const m = setup({ toolbar: ['bold', '|', item, plain] });
    const tb = toolbarOf(m);
    const b = btnOf(tb, 'shout');
    expect(b.getAttribute('aria-label')).toBe('Shout');
    expect(b.querySelector('svg path')).not.toBeNull();
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(btnOf(tb, 'plain').hasAttribute('aria-pressed')).toBe(false);
    b.click();
    expect(run).toHaveBeenCalledWith(m.instance.editor);
    on = true;
    typeText(m.instance.editor, 'a');
    expect(b.getAttribute('aria-pressed')).toBe('true');
  });

  it('a custom item with isEnabled false is aria-disabled and does not run', () => {
    const run = vi.fn();
    const m = setup({ toolbar: [{ id: 'c', label: 'C', isEnabled: () => false, run }] });
    const b = btnOf(toolbarOf(m), 'c');
    expect(b.getAttribute('aria-disabled')).toBe('true');
    b.click();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('toolbar: schema filter (B11)', () => {
  const ids = (preset: Preset, refs: readonly ItemRef[] = DEFAULT_TOOLBAR, o: Partial<Omit<EditorOptions<'html'>, 'element'>> = {}) => {
    const m = setup({ preset, toolbar: false, ...o });
    return resolveItems(m.ctx, refs).map((d) => (d.kind === 'separator' ? '|' : d.id));
  };

  it('legal hides block, image, table, code and horizontalRule', () => {
    const got = ids(presets.legal);
    for (const gone of ['block', 'image', 'table', 'code', 'horizontalRule']) expect(got).not.toContain(gone);
    for (const kept of ['bold', 'italic', 'underline', 'strike', 'bulletList', 'orderedList', 'link', 'clearFormatting', 'undo', 'redo', 'fullscreen']) {
      expect(got, kept).toContain(kept);
    }
  });

  it('post offers paragraph, h2, h3 and blockquote only, and hides image, table, code, rule', () => {
    const m = setup({ preset: presets.post });
    const tb = toolbarOf(m);
    const options = [...btnOf(tb, 'block').querySelectorAll('option')].map((o) => o.value);
    expect(options).toEqual(['paragraph', 'h2', 'h3', 'blockquote']);
    for (const gone of ['image', 'table', 'code', 'horizontalRule']) expect(btnOf(tb, gone)).toBeNull();
  });

  it('full has headings 2-6 and the quote, article adds the table, full has no table', () => {
    const full = setup({ preset: presets.full });
    expect([...btnOf(toolbarOf(full), 'block').querySelectorAll('option')].map((o) => o.value)).toEqual(['paragraph', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);
    expect(btnOf(toolbarOf(full), 'table')).toBeNull();
    expect(btnOf(toolbarOf(full), 'image')).not.toBeNull();
    const article = setup({ preset: presets.article });
    expect(btnOf(toolbarOf(article), 'table')).not.toBeNull();
  });

  it('drops link without the link mark, image without upload, fullscreen without a fullscreen part', () => {
    const noLink: Preset = { ...presets.full, marks: { bold: true } };
    expect(ids(noLink, ['link', 'bold'])).toEqual(['bold']);
    const m = setup({ toolbar: false });
    (m.ctx as Mutable).upload = null;
    expect(resolveItems(m.ctx, ['image', 'bold']).map((d) => (d as { id: string }).id)).toEqual(['bold']);
    expect(ids(presets.full, ['fullscreen', 'bold'], { fullscreen: false })).toEqual(['bold']);
  });

  it('a preset without a quote or ordered lists offers no quote option and drops those items', () => {
    const slim: Preset = { ...presets.post, nodes: { heading: { levels: [2] }, bulletList: true, hardBreak: true } };
    const m = setup({ preset: slim, toolbar: ['block', 'blockquote', 'bulletList', 'orderedList'] });
    const tb = toolbarOf(m);
    expect([...btnOf(tb, 'block').querySelectorAll('option')].map((o) => o.value)).toEqual(['paragraph', 'h2']);
    expect(idsOf(tb)).toEqual(['block', 'bulletList']);
  });

  it('drops the block select when the preset has neither headings nor a quote', () => {
    expect(ids({ ...presets.legal }, ['block', 'bold'])).toEqual(['bold']);
  });

  it('keeps a custom item whatever the preset has', () => {
    expect(ids(presets.legal, [{ id: 'x', label: 'X', run() {} }])).toEqual(['x']);
  });

  it('collapses leading, trailing and doubled separators', () => {
    expect(ids(presets.full, ['|', 'bold', '|', '|', 'italic', '|'])).toEqual(['bold', '|', 'italic']);
    expect(ids(presets.legal, ['block', '|', 'bold', '|', 'image', '|', 'italic'])).toEqual(['bold', '|', 'italic']);
    expect(ids(presets.legal, ['|', '|'])).toEqual([]);
  });

  it('a mark the schema lacks (code in post) is hidden even when listed', () => {
    expect(ids(presets.post, ['code', 'bold'])).toEqual(['bold']);
  });
});

describe('toolbar: read-only blocks every built-in command (B12)', () => {
  const prime = (m: Mounted<'html'>) => {
    m.instance.setValue('<p><strong>hello</strong></p>');
    m.instance.editor.commands.setTextSelection({ from: 1, to: 6 });
  };
  const defsOf = (m: Mounted<'html'>) => {
    const f = fakes(m.ctx);
    return { f, defs: resolveItems(m.ctx, ALL).filter((d): d is Exclude<ControlDef, { kind: 'separator' }> => d.kind !== 'separator') };
  };
  const run = (d: Exclude<ControlDef, { kind: 'separator' }>, m: Mounted<'html'>) =>
    d.kind === 'select' ? d.choose(m.instance.editor, 'h3') : d.run(m.instance.editor);
  const MUTATES = ['block', 'bold', 'italic', 'underline', 'strike', 'code', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'table', 'clearFormatting'];

  it('registers every built-in for the article preset', () => {
    const m = setup({ preset: presets.article, toolbar: false });
    const { defs } = defsOf(m);
    expect(defs.map((d) => d.id).sort()).toEqual([...ALL].sort());
  });

  it('editable: each command changes the document or reaches its part (positive control)', () => {
    const m = setup({ preset: presets.article, toolbar: false });
    const { f, defs } = defsOf(m);
    for (const d of defs) {
      if (!MUTATES.includes(d.id)) continue;
      prime(m);
      const before = doc(m);
      run(d, m);
      expect(doc(m), d.id).not.toBe(before);
    }
    const byId = (id: string) => defs.find((d) => d.id === id)!;
    run(byId('link'), m);
    run(byId('image'), m);
    run(byId('fullscreen'), m);
    expect(f.link.open).toHaveBeenCalledTimes(1);
    expect(f.upload.pick).toHaveBeenCalledTimes(1);
    expect(f.fs.toggle).toHaveBeenCalledTimes(1);
  });

  it('editable: undo and redo change the document', () => {
    const m = setup({ preset: presets.article, toolbar: false });
    const { defs } = defsOf(m);
    typeText(m.instance.editor, 'x');
    const typed = doc(m);
    run(defs.find((d) => d.id === 'undo')!, m);
    const undone = doc(m);
    expect(undone).not.toBe(typed);
    run(defs.find((d) => d.id === 'redo')!, m);
    expect(doc(m)).toBe(typed);
  });

  it('read-only: no run or choose changes the document or reaches a part', () => {
    const m = setup({ preset: presets.article, toolbar: false });
    const { f, defs } = defsOf(m);
    prime(m);
    m.instance.setEditable(false);
    const before = doc(m);
    for (const d of defs) {
      run(d, m);
      expect(doc(m), d.id).toBe(before);
    }
    expect(f.link.open).not.toHaveBeenCalled();
    expect(f.upload.pick).not.toHaveBeenCalled();
    expect(f.fs.toggle).not.toHaveBeenCalled();
  });

  it('read-only: undo and redo do nothing even with history to replay', () => {
    const m = setup({ preset: presets.article, toolbar: false });
    const { defs } = defsOf(m);
    const undo = defs.find((d) => d.id === 'undo')!;
    const redo = defs.find((d) => d.id === 'redo')!;
    typeText(m.instance.editor, 'x');
    m.instance.setEditable(false);
    const typed = doc(m);
    run(undo, m);
    expect(doc(m)).toBe(typed);
    m.instance.setEditable(true);
    m.instance.editor.commands.undo();
    m.instance.setEditable(false);
    const undone = doc(m);
    expect(undone).not.toBe(typed);
    run(redo, m);
    expect(doc(m)).toBe(undone);
  });

  it('read-only: the toolbar is inert and every control reads aria-disabled', () => {
    const m = setup({ preset: presets.article });
    m.instance.setEditable(false);
    const tb = toolbarOf(m);
    expect(tb.inert).toBe(true);
    for (const i of itemsOf(tb)) expect(i.getAttribute('aria-disabled'), i.dataset.rteItem).toBe('true');
    const before = doc(m);
    for (const i of itemsOf(tb)) i.click();
    expect(doc(m)).toBe(before);
  });
});

describe('toolbar: built-in items', () => {
  it('block select tracks the block and sets THE block type, unwrapping a quote', () => {
    const m = setup({ value: '<h2>title</h2><blockquote><p>quote</p></blockquote><p>plain</p>' });
    const e = m.instance.editor;
    const select = btnOf(toolbarOf(m), 'block') as HTMLSelectElement;
    const choose = (v: string) => {
      select.value = v;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    e.commands.setTextSelection(2);
    expect(select.value).toBe('h2');
    choose('paragraph');
    expect(m.instance.getValue().startsWith('<p>title</p>')).toBe(true);
    expect(select.value).toBe('paragraph');
    e.commands.setTextSelection(9);
    expect(select.value).toBe('blockquote');
    choose('h3');
    expect(m.instance.getValue()).toBe('<p>title</p><h3>quote</h3><p>plain</p>');
    expect(select.value).toBe('h3');
    choose('blockquote');
    expect(m.instance.getValue()).toBe('<p>title</p><blockquote><h3>quote</h3></blockquote><p>plain</p>');
    expect(select.value).toBe('blockquote');
    choose('blockquote');
    expect(m.instance.getValue()).toBe('<p>title</p><h3>quote</h3><p>plain</p>');
  });

  it('link is enabled for a non-empty text selection or inside a link, and opens the popover', () => {
    const { m, el, tb } = bare(['link'], { value: '<p>plain <a href="https://x.test/">linked</a></p>' });
    const f = fakes(m.ctx);
    const e = m.instance.editor;
    const link = btnOf(el, 'link');
    // A hand-mounted toolbar is not wired to transactions, so sync it as create.ts would.
    const select = (at: number | { from: number; to: number }) => {
      e.commands.setTextSelection(at);
      tb.sync!(e.state.tr);
    };
    select(2);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.getAttribute('aria-pressed')).toBe('false');
    link.click();
    expect(f.link.open).not.toHaveBeenCalled();
    select({ from: 1, to: 4 });
    expect(link.getAttribute('aria-disabled')).not.toBe('true');
    link.click();
    expect(f.link.open).toHaveBeenCalledTimes(1);
    select(10);
    expect(link.getAttribute('aria-pressed')).toBe('true');
    expect(link.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('link is disabled for a node selection such as an image', () => {
    const { m, el, tb } = bare(['link'], { value: '<p>a<img src="https://x.test/a.png">b</p>' });
    const e = m.instance.editor;
    const link = btnOf(el, 'link');
    let at = -1;
    e.state.doc.descendants((n, pos) => void (n.type.name === 'image' && (at = pos)));
    expect(at).toBeGreaterThanOrEqual(0);
    e.commands.setNodeSelection(at);
    tb.sync!(e.state.tr);
    expect(e.state.selection.empty).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
  });

  it('image follows upload.enabled() and opens the picker', () => {
    const { m, el, tb } = bare(['image']);
    const f = fakes(m.ctx);
    const image = btnOf(el, 'image');
    f.upload.on = false;
    tb.options!(new Set(['upload']));
    expect(image.getAttribute('aria-disabled')).toBe('true');
    image.click();
    expect(f.upload.pick).not.toHaveBeenCalled();
    f.upload.on = true;
    tb.sync!(m.instance.editor.state.tr);
    expect(image.getAttribute('aria-disabled')).not.toBe('true');
    image.click();
    expect(f.upload.pick).toHaveBeenCalledTimes(1);
  });

  it('table inserts a 3x3 table with a header row and is disabled inside a table', () => {
    const m = setup({ preset: presets.article, value: '<p>x</p>' });
    const table = btnOf(toolbarOf(m), 'table');
    expect(table.getAttribute('aria-disabled')).not.toBe('true');
    table.click();
    const html = m.instance.getValue();
    expect(html).toContain('<table');
    expect((html.match(/<tr>/g) ?? []).length).toBe(3);
    expect((html.match(/<th/g) ?? []).length).toBe(3);
    expect((html.match(/<td/g) ?? []).length).toBe(6);
    expect(table.getAttribute('aria-disabled')).toBe('true');
    const before = doc(m);
    table.click();
    expect(doc(m)).toBe(before);
  });

  it('horizontalRule and clearFormatting run', () => {
    const m = setup({ value: '<p><strong><em>hello</em></strong></p>' });
    const tb = toolbarOf(m);
    m.instance.editor.commands.setTextSelection({ from: 1, to: 6 });
    btnOf(tb, 'clearFormatting').click();
    expect(m.instance.getValue()).toBe('<p>hello</p>');
    expect(btnOf(tb, 'horizontalRule').hasAttribute('aria-pressed')).toBe(false);
    btnOf(tb, 'horizontalRule').click();
    expect(m.instance.getValue()).toContain('<hr');
  });

  it('fullscreen is a toggle with a constant label, swaps its icon and follows the root flag', async () => {
    const m = setup({ toolbar: false });
    const f = fakes(m.ctx);
    const tb = mountToolbar(m.ctx, ['fullscreen']);
    extra.push(tb);
    const b = btnOf(tb.el, 'fullscreen');
    expect(b.dataset.rteSlot).toBe('fullscreen');
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.querySelector('[data-rte-icon]')!.getAttribute('data-rte-icon')).toBe('fullscreen');
    const label = b.getAttribute('aria-label');
    b.click();
    expect(f.fs.toggle).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(b.querySelector('[data-rte-icon]')!.getAttribute('data-rte-icon')).toBe('exitFullscreen');
    expect(b.getAttribute('aria-label')).toBe(label);
    tb.options!(new Set(['labels']));
    expect(b.getAttribute('aria-label')).toBe(label);
    // Leaving fullscreen by another route (Escape) flips the same flag.
    f.fs.active = false;
    m.root.removeAttribute('data-rte-fullscreen');
    await Promise.resolve();
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.querySelector('[data-rte-icon]')!.getAttribute('data-rte-icon')).toBe('fullscreen');
  });
});
