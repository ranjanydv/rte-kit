import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditor } from '../../src/editor/create';
import { cleanDoc } from '../../src/editor/policy-guard';
import type { Format, NotifyEvent } from '../../src/editor/contracts';
import { htmlToJson } from '../../src/html';
import { presets } from '../../src/schema/presets';
import type { Preset, RteNode } from '../../src/schema/types';
import { mount, type Mounted } from '../helpers/editor';

const mounted: Mounted<Format>[] = [];
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

const text = (t: string): RteNode => ({ type: 'text', text: t });
const para = (...c: RteNode[]): RteNode => ({ type: 'paragraph', content: c });
const docOf = (...c: RteNode[]): RteNode => ({ type: 'doc', content: c });

function setup(opts: Record<string, unknown> & { preset?: Preset }) {
  const notify = vi.fn<(e: NotifyEvent) => void>();
  const m = mount({ preset: presets.full, notify, ...opts } as never);
  mounted.push(m as unknown as Mounted<Format>);
  return { ...m, notify, codes: () => notify.mock.calls.map((c) => c[0].code) };
}

describe('codeBlock.language value rule (PLAN §7.1) on every editor input path', () => {
  const preset: Preset = { ...presets.full, name: 'code', nodes: { ...presets.full.nodes, codeBlock: true } };
  const block = (language: unknown): RteNode => ({ type: 'codeBlock', attrs: { language }, content: [text('x')] });
  const languageOf = (m: ReturnType<typeof setup>) => {
    const node = (m.instance.getValue() as unknown as RteNode).content![0]!;
    expect(node.type).toBe('codeBlock');
    return node.attrs?.language;
  };

  it('keeps a valid value (positive control)', () => {
    expect(languageOf(setup({ preset, format: 'json', value: docOf(block('js')) }))).toBe('js');
    expect(languageOf(setup({ preset, format: 'json', value: '<pre><code class="language-c++">x</code></pre>' }))).toBe('c++');
  });

  it.each(['a b', 'js"x', '<x>', 'a'.repeat(33)])('resets %j loaded from JSON', (bad) => {
    expect(languageOf(setup({ preset, format: 'json', value: docOf(block(bad)) }))).toBeNull();
  });

  it('resets a value that arrives through setValue', () => {
    const m = setup({ preset, format: 'json', value: docOf(block('js')) });
    m.instance.setValue(docOf(block('a b')));
    expect(languageOf(m)).toBeNull();
  });

  it('resets a value parsed from HTML', () => {
    expect(languageOf(setup({ preset, format: 'json', value: '<pre><code class="language-a$b">x</code></pre>' }))).toBeNull();
  });

  it('resets a value a command sets, and keeps a valid one', () => {
    const m = setup({ preset, format: 'json', value: docOf(block(null)) });
    const cmds = m.instance.editor.commands as unknown as { updateAttributes(type: string, a: object): boolean };
    cmds.updateAttributes('codeBlock', { language: 'a b' });
    expect(languageOf(m)).toBeNull();
    cmds.updateAttributes('codeBlock', { language: 'ts' });
    expect(languageOf(m)).toBe('ts');
  });
});

describe('heading levels follow the preset', () => {
  const HTML = '<h1>one</h1><h4>four</h4><h2>two</h2>';
  const levels = (h: string) => [...h.matchAll(/<h(\d)/g)].map((x) => x[1]);

  it('the post preset allows levels 2 and 3 only (positive control: h2 stays)', () => {
    expect(presets.post.nodes.heading!.levels).toEqual([2, 3]);
    const m = setup({ preset: presets.post, value: HTML });
    expect(levels(m.instance.getValue() as string)).toEqual(['2']);
    expect(m.instance.getValue()).toContain('<p>one</p><p>four</p>');
  });

  it('holds through setValue and htmlToJson', () => {
    const m = setup({ preset: presets.post, value: '<p>x</p>' });
    m.instance.setValue(HTML);
    expect(levels(m.instance.getValue() as string)).toEqual(['2']);
    const json = htmlToJson(HTML, presets.post);
    expect(json.content!.map((n) => (n.type === 'heading' ? n.attrs!.level : n.type))).toEqual(['paragraph', 'paragraph', 2]);
  });
});

describe('link marks on inline nodes other than text', () => {
  const HOSTILE = 'javascript:alert(1)';
  const withBreak = (href: string): RteNode =>
    docOf(para(text('a'), { type: 'hardBreak', marks: [{ type: 'link', attrs: { href } }] }, text('b')));
  const breakMarks = (m: ReturnType<typeof setup>) => (m.instance.getValue() as unknown as RteNode).content![0]!.content!.find((n) => n.type === 'hardBreak')!.marks;

  it('keeps a safe link on a hard break (positive control)', () => {
    const m = setup({ format: 'json', value: withBreak('https://example.com/') });
    expect(breakMarks(m)).toEqual([expect.objectContaining({ type: 'link' })]);
    expect(m.codes()).toEqual([]);
  });

  // The guard would catch it on the way in, so cleanDoc is checked on its own.
  it('cleanDoc drops a hostile link mark from a hard break and counts it', () => {
    const { instance } = setup({ format: 'json', value: docOf(para(text('x'))) });
    const link = (href: string) => [{ type: 'link', attrs: { href } }];
    const doc = instance.editor.schema.nodeFromJSON(
      docOf(para({ type: 'hardBreak', marks: link(HOSTILE) }, { type: 'hardBreak', marks: link('https://example.com/') })),
    );
    const r = cleanDoc(doc, presets.full);
    expect(r.removed).toBe(1);
    const [bad, good] = r.doc.firstChild!.content.content;
    expect(bad!.marks).toHaveLength(0);
    expect(good!.marks).toHaveLength(1);
  });

  it('strips a hostile href from the initial value and says so', () => {
    const m = setup({ format: 'json', value: withBreak(HOSTILE) });
    expect(JSON.stringify(m.instance.getValue())).not.toContain('javascript');
    expect(m.codes()).toEqual(['unsafe-url']);
  });

  it('strips it from setValue', () => {
    const m = setup({ format: 'json', value: docOf(para(text('x'))) });
    m.instance.setValue(withBreak(HOSTILE));
    expect(JSON.stringify(m.instance.getValue())).not.toContain('javascript');
    expect(m.codes()).toEqual(['unsafe-url']);
  });

  it('strips it from an inserted node', () => {
    const m = setup({ format: 'json', value: docOf(para(text('ab'))) });
    m.instance.editor.commands.insertContentAt(2, { type: 'hardBreak', marks: [{ type: 'link', attrs: { href: HOSTILE } }] });
    expect(JSON.stringify(m.instance.getValue())).not.toContain('javascript');
    expect(m.instance.editor.state.doc.firstChild!.childCount).toBe(3);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
});

describe('onBlur', () => {
  const blur = (m: { root: HTMLElement }, to: Element | null) => m.root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }));

  it('fires when focus moves to another element outside the root, and for a null target', () => {
    const onBlur = vi.fn();
    const m = setup({ onBlur });
    const next = document.createElement('input');
    document.body.append(next);
    blur(m, next);
    expect(onBlur).toHaveBeenCalledTimes(1);
    blur(m, null);
    expect(onBlur).toHaveBeenCalledTimes(2);
    next.remove();
  });

  it('stays silent when focus moves inside the root, such as to the toolbar', () => {
    const onBlur = vi.fn();
    const m = setup({ onBlur });
    blur(m, m.ctx.toolbar!.el.querySelector('button'));
    expect(onBlur).not.toHaveBeenCalled();
  });
});

describe('icons are validated at the entry point', () => {
  const root = () => {
    const el = document.createElement('div');
    document.body.append(el);
    return el;
  };

  it.each(['bold', 'cancel'] as const)('a bad initial %s override throws before anything is mounted', (key) => {
    const el = root();
    expect(() => createEditor({ element: el, preset: presets.full, icons: { [key]: '<div/>' } })).toThrow(TypeError);
    expect(el.childNodes).toHaveLength(0);
    expect(el.getAttributeNames()).toEqual([]);
    el.remove();
  });

  it('a good override mounts (positive control)', () => {
    const el = root();
    const i = createEditor({ element: el, preset: presets.full, icons: { bold: '<svg xmlns="http://www.w3.org/2000/svg"/>' } });
    expect(el.querySelector('[data-rte-icon=bold] svg')).not.toBeNull();
    i.destroy();
    el.remove();
  });
});

describe('the block select', () => {
  const frame = () => new Promise<void>((r) => window.requestAnimationFrame(() => r()));

  it('applies a pick without taking the focus, so Up and Down can keep stepping through the options', async () => {
    const m = setup({ value: '<p>hello</p>' });
    const select = m.root.querySelector<HTMLSelectElement>('select[data-rte-item=block]')!;
    select.focus();
    expect(document.activeElement).toBe(select);
    select.value = 'h2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await frame();
    await frame();
    expect(m.instance.editor.getHTML()).toBe('<h2>hello</h2>');
    expect(document.activeElement).toBe(select);
  });
});

describe('Escape the editor does not use reaches the host (found in the Chromium dialog run)', () => {
  // A browser's Escape has keyCode 27; ProseMirror prevents the default of that code unconditionally.
  const esc = (el: Element) => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e;
  };

  it('is not default-prevented when nothing is open, so a native dialog can close', () => {
    const m = setup({ preset: presets.article, value: '<p>hello</p>' });
    const e = esc(m.ctx.textbox);
    expect(e.defaultPrevented).toBe(false);
  });

  it('is still handled, and prevented, when an overlay is open (positive control)', () => {
    const m = setup({ preset: presets.article, value: '<p>hello</p>' });
    m.instance.editor.commands.setTextSelection({ from: 1, to: 4 });
    m.ctx.link!.open();
    const e = esc(m.ctx.textbox);
    expect(e.defaultPrevented).toBe(true);
    expect(m.ctx.link!.isOpen).toBe(false);
  });
});
