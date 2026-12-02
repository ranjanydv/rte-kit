import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Format, NotifyEvent } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import type { Preset, RteNode } from '../../src/schema/types';
import { dataTransfer, mount, pasteEvent, type Mounted } from '../helpers/editor';

// The security corpus of PLAN §9, editor side: every case reaches the editor through initial value,
// setValue, paste and a custom command, and must be stripped by the guard, cleanDoc or the JSON pruning.

const BAD_LINKS: unknown[] = [
  'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' java\nscript:alert(1)', 'java\tscript:alert(1)', 'vbscript:x', 'data:text/html,x',
  'file:///etc/passwd', '//evil', '/\\evil', '\\\\evil', 'https://user:pw@host/', 'https:///path', 'https:/evil.com', 'http:evil.com',
  'https://exa\u0000mple.com', 'https://example.com/\u0007', 'https://exa mple.com', 'https://example.com/a b', '/a b', '/a\\b',
  'https://good.com\\@evil.com', 'https://trusted.com@evil.com/', 'https://:pw@evil.com/', 'example.com', 'path/only', '', '   ', 42, null,
];
const GOOD_LINKS = ['https://example.com/x', 'HTTPS://Example.com', 'http://example.com?q=1', 'mailto:a@b.co', 'tel:+9771', '/path', '#frag', '?q=1'];
// An oversized data: URL; it is the only value too long to print in a test title, so titles come from label().
const OVERSIZED = `data:image/png;base64,${'A'.repeat(7_000_001)}`;
const label = (v: unknown) => JSON.stringify(v)?.slice(0, 70) ?? String(v);
const BAD_SRCS: unknown[] = [
  'javascript:alert(1)', '//evil/x.png', '/\\evil', '\\\\evil', 'https://user:pw@host/x.png', 'https:///x.png', 'https:/evil.com/x.png',
  'http:evil.com/x.png', 'blob:https://example.com/id', 'file:///x.png', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  'data:image/png;base64,iVBORw0KGgo=', OVERSIZED, '..', '%2e%2e', '.%2e', '%2e', '.', 'a/./b.png', './a.png',
  '/a/./b.png', '%252e%252e', 'a//b', 'a/../b', '/a/../b', 'a?b', 'a#b', 'a\\b', 'a\u0000b', 'a%zz', '', 7,
  'https://trusted.com@evil.com/x.png', 'https://:pw@evil.com/x.png', 'a%0Ab.png', '/a%00b', 'a%7Fb', 'a%C2%85b',
  'https://example.com/a\u0007.png', 'https://example.com/a\u007f.png', 'https://example.com/a\u0085.png', 'https://example.com/a\u0000.png', 'a/b:c.png',
  'https://\\evil.com/x.png', 'https://good.com\\@evil.com/x.png', 'https://good.com/a\\b.png', 'https://example.com/a b.png',
];
const GOOD_SRCS = ['uploads/a.png', '/api/files/a.png', 'https://example.com/x.png', 'HTTPS://Example.com/x.png', 'a%20b.png', '/files/a%20b.png'];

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

// A custom command is trusted host code, so it can write any mark or node; the guard still checks the result.
const Host = Extension.create({
  name: 'hostCommands',
  addCommands() {
    const cmds = {
      hostLink: (href: unknown) => ({ tr, state }: { tr: import('@tiptap/pm/state').Transaction; state: import('@tiptap/pm/state').EditorState }) => {
        tr.addMark(1, state.doc.firstChild!.nodeSize - 1, state.schema.marks.link!.create({ href }));
        return true;
      },
      hostImage: (src: unknown) => ({ tr, state }: { tr: import('@tiptap/pm/state').Transaction; state: import('@tiptap/pm/state').EditorState }) => {
        tr.insert(state.doc.content.size, state.schema.nodes.image!.create({ src }));
        return true;
      },
      hostAttr: (pos: number, name: string, value: unknown) => ({ tr }: { tr: import('@tiptap/pm/state').Transaction }) => {
        tr.setNodeAttribute(pos, name, value);
        return true;
      },
    };
    return cmds as never;
  },
});
type HostCommands = { hostLink(href: unknown): boolean; hostImage(src: unknown): boolean; hostAttr(pos: number, name: string, value: unknown): boolean };

const para = (t: string, marks?: RteNode['marks']): RteNode => ({ type: 'paragraph', content: [{ type: 'text', text: t, ...(marks && { marks }) }] });
const docOf = (...c: RteNode[]): RteNode => ({ type: 'doc', content: c });

function setup(opts: { preset?: Preset; value?: string | RteNode; resolveSrc?: (s: string) => string | null } = {}) {
  const notify = vi.fn<(e: NotifyEvent) => void>();
  const m = mount({ preset: opts.preset ?? presets.full, notify, extensions: [Host], ...opts } as never);
  mounted.push(m as unknown as Mounted<Format>);
  return { ...m, notify, codes: () => notify.mock.calls.map((c) => c[0].code), host: m.instance.editor.commands as unknown as HostCommands };
}

const marksOf = (doc: RteNode): string[] => {
  const out: string[] = [];
  const walk = (n: RteNode) => {
    for (const m of n.marks ?? []) if (m.type === 'link') out.push(String(m.attrs?.href));
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
};
const links = (m: { instance: { editor: { getJSON(): unknown } } }) => marksOf(m.instance.editor.getJSON() as RteNode);
const imageSrcs = (m: { instance: { editor: { state: { doc: { descendants(f: (n: { type: { name: string }; attrs: Record<string, unknown> }) => void): void } } } } }) => {
  const out: unknown[] = [];
  m.instance.editor.state.doc.descendants((n) => {
    if (n.type.name === 'image') out.push(n.attrs.src);
  });
  return out;
};

const jsonLink = (href: unknown): RteNode => docOf(para('x', [{ type: 'link', attrs: { href } }]));
const jsonImage = (src: unknown): RteNode => docOf(para('x'), { type: 'image', attrs: { src } });
// NUL is rewritten by the HTML parser, so a value holding it cannot reach the editor through markup unchanged.
const markup = (v: unknown) => typeof v === 'string' && !v.includes('\u0000');
const htmlLink = (href: string) => {
  const a = document.createElement('a');
  a.setAttribute('href', href);
  a.textContent = 'x';
  return `<p>${a.outerHTML}</p>`;
};
const htmlImage = (src: string) => {
  const img = document.createElement('img');
  img.setAttribute('src', src);
  return `<p>x</p>${img.outerHTML}`;
};
const paste = (m: ReturnType<typeof setup>, html: string) => {
  const { editor } = m.instance;
  editor.commands.setTextSelection({ from: 1, to: editor.state.doc.firstChild!.nodeSize - 1 });
  editor.view.pasteHTML(html, pasteEvent(dataTransfer({ html })) as ClipboardEvent);
};

describe('accepted URLs are stored trimmed', () => {
  const stored = (m: ReturnType<typeof setup>) => m.instance.getValue() as string;
  it('HTML initial value, setValue and paste store a trimmed link href and image src', () => {
    const body = '<p><a href=" https://ok.com ">sp</a></p><img src=" /a/b.png ">';
    const a = setup({ value: body });
    const b = setup({ value: '<p>seed</p>' });
    b.instance.setValue(body);
    const c = setup({ value: '<p>seed</p>' });
    paste(c, body);
    for (const m of [a, b, c]) {
      expect(stored(m)).toContain('href="https://ok.com"');
      expect(stored(m)).toContain('src="/a/b.png"');
      expect(stored(m)).not.toMatch(/(?:href|src)=" /);
      expect(m.codes()).toEqual([]);
    }
  });
  it('a JSON value with a padded href and src is stored trimmed', () => {
    const doc = docOf(para('x', [{ type: 'link', attrs: { href: ' https://ok.com ' } }]), { type: 'image', attrs: { src: ' /a/b.png ' } });
    const m = setup({ value: doc });
    m.instance.setValue(doc);
    expect(stored(m)).toContain('href="https://ok.com"');
    expect(stored(m)).toContain('src="/a/b.png"');
    expect(m.codes()).toEqual([]);
  });
  it('a custom command writing a padded href is normalised without a notify', () => {
    const m = setup({ value: '<p>seed</p>' });
    expect(m.host.hostLink(' https://ok.com ')).toBe(true);
    expect(stored(m)).toContain('href="https://ok.com"');
    expect(m.codes()).toEqual([]);
  });
});

describe('link class', () => {
  it('a class on a pasted or loaded link never reaches the editor DOM or the saved HTML', () => {
    const body = '<p><a href="https://evil.example" class="fixed inset-0 z-50">x</a></p>';
    const loaded = setup({ value: body });
    const pasted = setup({ value: '<p>seed</p>' });
    paste(pasted, body);
    for (const m of [loaded, pasted]) {
      expect(m.instance.getValue() as string).not.toContain('class');
      expect(m.instance.editor.view.dom.innerHTML).not.toContain('fixed');
    }
  });
});

describe('hostile link hrefs', () => {
  it.each(BAD_LINKS.map((v) => [label(v), v] as const))('JSON initial value strips %s with one notify', (_l, href) => {
    const m = setup({ value: jsonLink(href) });
    expect(links(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
  it.each(BAD_LINKS.map((v) => [label(v), v] as const))('JSON setValue strips %s with one notify', (_l, href) => {
    const m = setup({ value: '<p>seed</p>' });
    m.instance.setValue(jsonLink(href));
    expect(links(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
  it.each(BAD_LINKS.filter(markup).map((v) => [label(v), v] as const))('HTML initial value and setValue strip %s', (_l, href) => {
    const initial = setup({ value: htmlLink(href as string) });
    expect(links(initial)).toEqual([]);
    const later = setup({ value: '<p>seed</p>' });
    later.instance.setValue(htmlLink(href as string));
    expect(links(later)).toEqual([]);
  });
  it.each(BAD_LINKS.filter(markup).map((v) => [label(v), v] as const))('paste strips %s', (_l, href) => {
    const m = setup({ value: '<p>seed</p>' });
    paste(m, htmlLink(href as string));
    expect(links(m)).toEqual([]);
  });
  it.each(BAD_LINKS.map((v) => [label(v), v] as const))('a custom command that writes %s is stripped by the guard, once', (_l, href) => {
    const m = setup({ value: '<p>seed</p>' });
    expect(m.host.hostLink(href)).toBe(true);
    expect(links(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
  it.each(BAD_LINKS.filter((h) => typeof h === 'string').map((v) => [label(v), v] as const))('TipTap setMark with %s is stripped by the guard, once', (_l, href) => {
    const m = setup({ value: '<p>seed</p>' });
    m.instance.editor.chain().selectAll().setMark('link', { href }).run();
    expect(links(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });

  it.each(GOOD_LINKS)('positive control: %j survives every path with no notify', (href) => {
    for (const via of ['initial', 'setValue', 'paste', 'command'] as const) {
      const m = setup({ value: via === 'initial' ? jsonLink(href) : '<p>seed</p>' });
      if (via === 'setValue') m.instance.setValue(jsonLink(href));
      if (via === 'paste') paste(m, htmlLink(href));
      if (via === 'command') m.host.hostLink(href);
      expect(links(m), via).toEqual([href]);
      expect(m.notify, via).not.toHaveBeenCalled();
    }
  });
});

describe('hostile image srcs', () => {
  it.each(BAD_SRCS.map((v) => [label(v), v] as const))('JSON initial value drops %s with one notify', (_l, src) => {
    const m = setup({ value: jsonImage(src) });
    expect(imageSrcs(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
  it.each(BAD_SRCS.map((v) => [label(v), v] as const))('JSON setValue drops %s with one notify', (_l, src) => {
    const m = setup({ value: '<p>seed</p>' });
    m.instance.setValue(jsonImage(src));
    expect(imageSrcs(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
  it.each(BAD_SRCS.filter(markup).map((v) => [label(v), v] as const))('HTML initial value and setValue drop %s', (_l, src) => {
    const initial = setup({ value: htmlImage(src as string) });
    expect(imageSrcs(initial)).toEqual([]);
    const later = setup({ value: '<p>seed</p>' });
    later.instance.setValue(htmlImage(src as string));
    expect(imageSrcs(later)).toEqual([]);
  });
  it.each(BAD_SRCS.filter(markup).map((v) => [label(v), v] as const))('paste drops %s', (_l, src) => {
    const m = setup({ value: '<p>seed</p>' });
    paste(m, htmlImage(src as string));
    expect(imageSrcs(m)).toEqual([]);
  });
  it.each(BAD_SRCS.map((v) => [label(v), v] as const))('a custom command that inserts %s is stripped by the guard, once', (_l, src) => {
    const m = setup({ value: '<p>seed</p>' });
    expect(m.host.hostImage(src)).toBe(true);
    expect(imageSrcs(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });

  it.each(GOOD_SRCS)('positive control: %j survives every path with no notify', (src) => {
    for (const via of ['initial', 'setValue', 'paste', 'command'] as const) {
      const m = setup({ value: via === 'initial' ? jsonImage(src) : '<p>seed</p>' });
      if (via === 'setValue') m.instance.setValue(jsonImage(src));
      if (via === 'paste') paste(m, htmlImage(src));
      if (via === 'command') m.host.hostImage(src);
      expect(imageSrcs(m), via).toEqual([src]);
      expect(m.notify, via).not.toHaveBeenCalled();
    }
  });
});

describe('data: images (B23)', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const SVG = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
  const withData: Preset = { ...presets.full, name: 'data', nodes: { ...presets.full.nodes, image: { dataUrls: true } } };

  it('a preset with dataUrls keeps a raster data: image through JSON, HTML and its own output, with no notify', () => {
    for (const value of [jsonImage(PNG), htmlImage(PNG)]) {
      const m = setup({ preset: withData, value });
      expect(imageSrcs(m)).toEqual([PNG]);
      expect(m.notify).not.toHaveBeenCalled();
      const again = setup({ preset: withData, value: '<p>seed</p>' });
      again.instance.setValue(m.instance.editor.getHTML());
      expect(imageSrcs(again)).toEqual([PNG]);
    }
  });

  it('an SVG data: image is dropped even with dataUrls', () => {
    for (const value of [jsonImage(SVG), htmlImage(SVG)]) expect(imageSrcs(setup({ preset: withData, value }))).toEqual([]);
  });

  it('without dataUrls a raster data: image is dropped, silently from HTML and with a notify from JSON', () => {
    expect(imageSrcs(setup({ value: htmlImage(PNG) }))).toEqual([]);
    const json = setup({ value: jsonImage(PNG) });
    expect(imageSrcs(json)).toEqual([]);
    expect(json.codes()).toEqual(['unsafe-url']);
  });
});

describe('string values are HTML, whatever they start with (B22)', () => {
  it('HTML that starts with an inline tag is parsed, not escaped', () => {
    const m = setup({ value: '<strong>bold</strong> then text' });
    expect(m.instance.getValue()).toBe('<p><strong>bold</strong> then text</p>');
  });
  it('a code-block preset keeps <pre>', () => {
    const preset: Preset = { ...presets.full, name: 'code', nodes: { ...presets.full.nodes, codeBlock: true } };
    const m = setup({ preset, value: '<pre><code class="language-js">a &lt; b</code></pre>' });
    expect(m.instance.editor.getJSON().content![0]!.type).toBe('codeBlock');
    expect(m.instance.editor.state.doc.textContent).toBe('a < b');
  });
});

describe('a hostile resolveSrc never reaches the image node view', () => {
  const shown = (resolved: unknown) => {
    const m = setup({ value: '<p>x</p><img src="k/a.png">', resolveSrc: () => resolved as string });
    return m.root.querySelector('img')?.getAttribute('src') ?? null;
  };
  it.each(['javascript:alert(1)', '//evil/x.png', '/\\evil', 'https://\\evil.com/x.png', 'blob:https://x/y', 'data:image/png;base64,iVBORw0KGgo=', 'plain/key.png', '/a/../b.png', null, undefined, 5])(
    'renders no src for %j',
    (resolved) => expect(shown(resolved)).toBeNull(),
  );
  it.each(['/api/files/k/a.png', 'https://cdn.example.com/k/a.png'])('positive control: renders %j', (resolved) => expect(shown(resolved)).toBe(resolved));

  it('also holds when the host swaps the resolver after mount', () => {
    const m = setup({ value: '<p>x</p><img src="k/a.png">', resolveSrc: (s) => `/files/${s}` });
    const img = () => m.root.querySelector('img')!;
    expect(img().getAttribute('src')).toBe('/files/k/a.png');
    m.instance.setOptions({ resolveSrc: () => 'javascript:alert(1)' });
    expect(img().getAttribute('src')).toBeNull();
    m.instance.setOptions({ resolveSrc: () => '//evil/x.png' });
    expect(img().getAttribute('src')).toBeNull();
  });
});

describe('attributes and limits in JSON', () => {
  const cell = (attrs: Record<string, unknown>): RteNode => ({ type: 'tableCell', attrs, content: [para('c')] });
  const table = (...cells: RteNode[]): RteNode => ({ type: 'table', content: [{ type: 'tableRow', content: cells }] });
  const cellAttrs = (m: ReturnType<typeof setup>) => {
    const out: unknown[] = [];
    m.instance.editor.state.doc.descendants((n) => {
      if (n.type.name === 'tableCell') out.push({ colspan: n.attrs.colspan, rowspan: n.attrs.rowspan, align: n.attrs.align });
    });
    return out;
  };

  it.each([0, 1e9, '2', 'x', 1.5, -1, 101])('colspan %j resets to 1 with one notify', (colspan) => {
    const m = setup({ preset: presets.article, value: docOf(table(cell({ colspan }))) });
    expect(cellAttrs(m)).toEqual([{ colspan: 1, rowspan: 1, align: null }]);
    expect(m.codes()).toEqual(['invalid-content']);
  });
  it.each(['justify;color:red', 'left;color:red', 'JUSTIFY', 5])('align %j resets to null with one notify', (align) => {
    const m = setup({ preset: presets.article, value: docOf(table(cell({ align }))) });
    expect(cellAttrs(m)).toEqual([{ colspan: 1, rowspan: 1, align: null }]);
    expect(m.codes()).toEqual(['invalid-content']);
  });
  it.each(['left', 'center', 'right'])('align %j is kept', (align) => {
    const m = setup({ preset: presets.article, value: docOf(table(cell({ align, colwidth: [120] }))) });
    expect(cellAttrs(m)).toEqual([{ colspan: 1, rowspan: 1, align }]);
    expect(m.notify).not.toHaveBeenCalled();
    expect(JSON.stringify(m.instance.editor.getJSON())).toContain('"colwidth":[120]');
  });

  it('class, style and on* on nodes and marks, and a raw heading id, are dropped in one notify', () => {
    const value = docOf(
      { type: 'heading', attrs: { level: 2, id: 'evil', class: 'c' }, content: [{ type: 'text', text: 'h', marks: [{ type: 'bold', attrs: { class: 'b', onclick: 'x()', style: 'x:y' } }] }] },
      { type: 'paragraph', attrs: { class: 'c', style: 'color:red', onclick: 'x()' }, content: [{ type: 'text', text: 'p' }] },
    );
    const m = setup({ value });
    expect(m.codes()).toEqual(['invalid-content']);
    const out = JSON.stringify(m.instance.editor.getJSON());
    for (const bad of ['"id"', '"class"', 'style', 'onclick']) expect(out).not.toContain(bad);
    expect(out).toContain('"level":2');
  });

  it('the editor leaves link rel and target as stored; the renderer derives noopener', () => {
    const value = docOf(para('x', [{ type: 'link', attrs: { href: 'https://example.com/', target: '_blank', rel: 'opener' } }]));
    const m = setup({ value });
    expect(m.notify).not.toHaveBeenCalled();
    expect(JSON.stringify(m.instance.editor.getJSON())).toContain('"rel":"opener"');
  });

  const nest = (depth: number): RteNode => {
    let n: RteNode = para('deep');
    for (let i = 0; i < depth; i += 1) n = { type: 'blockquote', content: [n] };
    return docOf(n);
  };
  const flat = (paragraphs: number): RteNode => docOf(...Array.from({ length: paragraphs }, () => ({ type: 'paragraph' }) as RteNode));

  it('JSON nested too deep is a failed load with no replace, as an initial value and as setValue', () => {
    const initial = setup({ value: nest(65) });
    expect(initial.instance.editor.isEditable).toBe(false);
    expect(() => initial.instance.getValue()).toThrow();
    expect(initial.codes()).toEqual(['invalid-content']);

    const later = setup({ value: '<p>kept</p>' });
    const dispatch = vi.spyOn(later.instance.editor.view, 'dispatch');
    later.instance.setValue(nest(65));
    expect(dispatch).not.toHaveBeenCalled();
    expect(later.instance.getValue()).toBe('<p>kept</p>');
    expect(later.codes()).toEqual(['invalid-content']);
  });
  it('JSON with 50,001 nodes is a failed load with no replace', () => {
    const initial = setup({ value: flat(50_000) });
    expect(initial.instance.editor.isEditable).toBe(false);
    expect(initial.codes()).toEqual(['invalid-content']);
    const later = setup({ value: '<p>kept</p>' });
    const dispatch = vi.spyOn(later.instance.editor.view, 'dispatch');
    later.instance.setValue(flat(50_000));
    expect(dispatch).not.toHaveBeenCalled();
    expect(later.instance.getValue()).toBe('<p>kept</p>');
  });
  it('positive control: a deep but legal document loads', () => {
    const m = setup({ value: nest(20) });
    expect(m.instance.editor.isEditable).toBe(true);
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.instance.editor.state.doc.textContent).toBe('deep');
  });
});

describe('guard transaction handling', () => {
  const imageCount = (m: ReturnType<typeof setup>) => imageSrcs(m).length;

  it('removes two unsafe images inserted by one transaction and leaves the text alone', () => {
    const m = setup({ value: '<p>aaaa</p><p>bbbb</p>' });
    const { state, view } = m.instance.editor;
    const img = state.schema.nodes.image!;
    view.dispatch(state.tr.insert(state.doc.content.size, img.create({ src: 'javascript:2' })).insert(0, img.create({ src: 'javascript:1' })));
    expect(imageCount(m)).toBe(0);
    expect(m.instance.editor.state.doc.textContent).toBe('aaaabbbb');
    expect(m.codes()).toEqual(['unsafe-url']);
  });

  it('strips a bad link that a later step in the same transaction pushed along', () => {
    const m = setup({ value: '<p>ab</p>' });
    const { state, view } = m.instance.editor;
    const tr = state.tr.addMark(1, 3, state.schema.marks.link!.create({ href: 'javascript:x' }));
    tr.insert(0, state.schema.nodes.paragraph!.create(null, state.schema.text('z'.repeat(50))));
    view.dispatch(tr);
    expect(links(m)).toEqual([]);
  });

  it('still checks the root transaction when an earlier plugin appended a transaction with no document change', () => {
    const Early = Extension.create({
      name: 'early',
      priority: 5000,
      addProseMirrorPlugins: () => [
        new Plugin({ appendTransaction: (trs, _old, s) => (trs.some((t) => t.getMeta('early')) ? null : s.tr.setMeta('early', true)) }),
      ],
    });
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const m = mount({ preset: presets.full, value: '<p>ab</p>', notify, extensions: [Host, Early] } as never);
    mounted.push(m as unknown as Mounted<Format>);
    const { state, view } = m.instance.editor;
    view.dispatch(state.tr.addMark(1, 3, state.schema.marks.link!.create({ href: 'javascript:x' })));
    expect(marksOf(m.instance.editor.getJSON() as RteNode)).toEqual([]);
  });
});

describe('cleanDoc refills a parent the strip emptied', () => {
  it.each([
    ['a table cell', '<table><tr><td><img src="javascript:alert(1)"></td></tr></table><p>x</p>'],
    ['a blockquote', '<blockquote><img src="javascript:alert(1)"></blockquote><p>x</p>'],
  ])('%s holding only an unsafe image stays a valid document with one notify', (_name, value) => {
    const m = setup({ preset: presets.article, value });
    expect(() => m.instance.editor.state.doc.check()).not.toThrow();
    expect(imageSrcs(m)).toEqual([]);
    expect(m.codes()).toEqual(['unsafe-url']);
  });
});

// §7.1 value rules reach HTML input, paste and commands, so the editor's own JSON passes its own JSON input.
describe('shared value rules on HTML, paste and commands', () => {
  const attrsOf = (m: ReturnType<typeof setup>, type: string) => {
    const out: Record<string, unknown>[] = [];
    m.instance.editor.state.doc.descendants((n) => {
      if (n.type.name === type) out.push(n.attrs);
    });
    return out;
  };
  const HTML =
    '<ol type="disc" start="x"><li><p>a</p></li></ol><table><tr><td colspan="500">c</td></tr></table>' +
    '<h2>h</h2><img src="https://ok.test/a.png" width="50%" height="0">';

  it('HTML input resets bad values to the schema defaults without a notice', () => {
    const m = setup({ preset: presets.article, value: HTML });
    expect(attrsOf(m, 'orderedList')[0]).toMatchObject({ start: 1, type: null });
    expect(attrsOf(m, 'tableCell')[0]).toMatchObject({ colspan: 1 });
    expect(attrsOf(m, 'image')[0]).toMatchObject({ width: null, height: null });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('an own-JSON round trip of such HTML notifies nothing and changes nothing', () => {
    const m = setup({ preset: presets.article, value: HTML });
    const before = m.instance.editor.state.doc;
    const json = m.instance.editor.getJSON() as RteNode;
    const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
    m.instance.setValue(json as never);
    expect(m.notify).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(m.instance.editor.state.doc.eq(before)).toBe(true);
  });

  it('setValue of such HTML settles: the cleaned form is what the cache compares against', () => {
    const m = setup({ preset: presets.article, value: '<p>x</p>' });
    const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
    m.instance.setValue(HTML);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(attrsOf(m, 'image')[0]).toMatchObject({ width: null });
    m.instance.setValue(HTML);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('a pasted image with a percent or fractional width keeps no width', () => {
    const m = setup({ value: '<p>x</p>' });
    paste(m, '<img src="https://ok.test/a.png" width="100%" height="1.5">');
    expect(attrsOf(m, 'image')).toEqual([expect.objectContaining({ src: 'https://ok.test/a.png', width: null, height: null })]);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('a command that writes a bad value is reset, and a valid one is kept', () => {
    const m = setup({ value: '<h2>h</h2>' });
    // editor.commands captures the state it was read at, so each call reads it afresh.
    const run = (level: number) => (m.instance.editor.commands as unknown as HostCommands).hostAttr(0, 'level', level);
    run(9);
    expect(attrsOf(m, 'heading')).toEqual([{ level: 1 }]);
    run(3);
    expect(attrsOf(m, 'heading')).toEqual([{ level: 3 }]);
    expect(m.notify).not.toHaveBeenCalled();
  });
});
