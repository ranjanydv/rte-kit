import { getSchema } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { htmlToJson, type DomWindow } from '../../src/html';
import { presets } from '../../src/schema/presets';
import { toExtensions } from '../../src/schema/to-extensions';
import { cases } from '../fixtures/docs';

// jsdom ships no types and this repo does not add @types/jsdom for one test helper.
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new () => { window: unknown } };

// The node project has no DOM global: the window below is the only DOM the parse sees.
const newWindow = () => new JSDOM().window as unknown as DomWindow & Window;

function htmlOf(preset: (typeof cases)[number]['preset'], doc: unknown, win: Window): string {
  const schema = getSchema(toExtensions(preset));
  const node = schema.nodeFromJSON(doc);
  const box = win.document.createElement('div');
  box.append(DOMSerializer.fromSchema(schema).serializeFragment(node.content, { document: win.document }));
  return box.innerHTML;
}

// Newline plus two spaces before block children, a newline before each closing tag: the whitespace core's loader strips.
function indent(html: string, win: Window): string {
  const t = win.document.createElement('template');
  t.innerHTML = html;
  const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'COLGROUP', 'COL', 'HR', 'IMG']);
  const visit = (parent: Node & ParentNode) => {
    const kids = [...parent.childNodes];
    kids.forEach((k) => k.nodeType === 1 && visit(k as Element));
    if (kids.length && kids.every((k) => k.nodeType === 1 && BLOCK.has((k as Element).tagName))) {
      for (const k of kids) parent.insertBefore(win.document.createTextNode('\n  '), k);
      parent.append(win.document.createTextNode('\n'));
    }
  };
  visit(t.content);
  return t.innerHTML;
}

const MULTILINE = `
<h2>Title</h2>
<p>
  <strong>bold</strong>
  <em>italic</em>
</p>
<ul>
  <li>
    <p>one</p>
  </li>
  <li><p>two</p></li>
</ul>
`;
const MULTILINE_JSON = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
    // Core's loader drops the newline-plus-two-space text between inline siblings, so no space run appears here.
    { type: 'paragraph', content: [{ type: 'text', text: 'bold', marks: [{ type: 'bold' }] }, { type: 'text', text: 'italic', marks: [{ type: 'italic' }] }] },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'two' }] }] },
      ],
    },
  ],
};

it('has no DOM global, so a missing window is a real absence', () => {
  expect(typeof window).toBe('undefined');
});

it('with no window passed and none global, it throws a TypeError naming the option', () => {
  expect(() => htmlToJson('<p>x</p>', presets.full)).toThrow(TypeError);
  expect(() => htmlToJson('<p>x</p>', presets.full)).toThrow(/o\.window/);
  expect(() => htmlToJson('<p>x</p>', presets.full, {})).toThrow(TypeError);
});

describe.each(cases)('htmlToJson in Node: $name', ({ preset, doc }) => {
  const win = newWindow();
  const html = htmlOf(preset, doc, win);

  it.each([
    ['compact', html],
    ['indented multi-line', indent(html, win)],
  ])('%s HTML gives the fixture document (the editor JSON for the same HTML)', (_n, source) => {
    expect(htmlToJson(source, preset, { window: newWindow() })).toEqual(doc);
  });

  it('is stable across repeated calls on one window and one preset (cached schema)', () => {
    const a = htmlToJson(html, preset, { window: win });
    const b = htmlToJson(html, preset, { window: win });
    expect(b).toEqual(a);
  });
});

describe('htmlToJson input', () => {
  it('needs only DOMParser from the window', () => {
    const { DOMParser } = newWindow();
    expect(htmlToJson('<p>x</p>', presets.full, { window: { DOMParser } })).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] });
  });

  it('applies the schema as an allowlist and runs nothing', () => {
    const out = JSON.stringify(htmlToJson('<p onclick="x()" style="color:red">a<img src="x" onerror="alert(1)"><script>alert(1)</script></p><div>b</div>', presets.legal, { window: newWindow() }));
    for (const bad of ['onclick', 'style', 'onerror', 'script', 'img', 'alert']) expect(out).not.toContain(bad);
    expect(out).toContain('"a"');
    expect(out).toContain('"b"');
  });
});

describe('htmlToJson with hand-written multi-line HTML', () => {
  it('drops the formatting whitespace the way the editor does', () => {
    expect(htmlToJson(MULTILINE, presets.full, { window: newWindow() })).toEqual(MULTILINE_JSON);
  });
});
