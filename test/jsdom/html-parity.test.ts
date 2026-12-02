import { createRequire } from 'node:module';
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import type { Format } from '../../src/editor/contracts';
import { htmlToJson, type DomWindow } from '../../src/html';
import { toExtensions } from '../../src/schema/to-extensions';
import { cases } from '../fixtures/docs';
import { mount, type Mounted } from '../helpers/editor';

// jsdom ships no types and this repo does not add @types/jsdom for one test helper.
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new () => { window: unknown } };

const mounted: Mounted<Format>[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
});

const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'COLGROUP', 'COL', 'HR', 'IMG']);

// Pretty-prints the way a hand-written or templated document looks: a newline and two spaces before every block
// child, and a newline before each closing tag. These are the only whitespace shapes core's loader strips.
function indent(html: string): string {
  const t = document.createElement('template');
  t.innerHTML = html;
  const visit = (parent: Node & ParentNode) => {
    const kids = [...parent.childNodes];
    kids.forEach((k) => k.nodeType === 1 && visit(k as Element));
    if (kids.length && kids.every((k) => k.nodeType === 1 && BLOCK.has((k as Element).tagName))) {
      for (const k of kids) parent.insertBefore(document.createTextNode('\n  '), k);
      parent.append(document.createTextNode('\n'));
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

// TipTap's own content loader on the same extensions: an oracle that shares no code with parseHtml.
const coreJson = (preset: (typeof cases)[number]['preset'], html: string) => {
  const e = new Editor({ element: document.createElement('div'), extensions: toExtensions(preset), content: html });
  const json = e.getJSON();
  e.destroy();
  return json;
};

const editorJson = (preset: (typeof cases)[number]['preset'], html: string) => {
  const m = mount({ preset, value: '<p></p>' });
  mounted.push(m as unknown as Mounted<Format>);
  m.instance.setValue(html);
  return m.instance.editor.getJSON();
};
const htmlOf = (preset: (typeof cases)[number]['preset'], doc: unknown) => {
  const m = mount({ preset, value: doc as never });
  mounted.push(m as unknown as Mounted<Format>);
  return m.instance.editor.getHTML();
};

describe.each(cases)('htmlToJson parity: $name', ({ preset, doc }) => {
  const html = htmlOf(preset, doc);
  const indented = indent(html);

  it('the indented version really differs from the compact one', () => {
    expect(indented).not.toBe(html);
    expect(indented).toContain('\n');
  });

  it.each([
    ['compact', html],
    ['indented multi-line', indented],
  ])('%s HTML: a separate jsdom window and the global window both equal the editor getJSON() after setValue', (_n, source) => {
    const expected = editorJson(preset, source);
    expect(htmlToJson(source, preset, { window: new JSDOM().window as unknown as DomWindow })).toEqual(expected);
    expect(htmlToJson(source, preset)).toEqual(expected);
    expect(expected).toEqual(doc);
    expect(htmlToJson(source, preset)).toEqual(coreJson(preset, source));
  });
});

describe('htmlToJson parity: hand-written multi-line HTML', () => {
  it('equals the editor getJSON() after setValue, the global window and a separate window, and the expected document', () => {
    const preset = cases[0]!.preset;
    const expected = editorJson(preset, MULTILINE);
    expect(expected).toEqual(MULTILINE_JSON);
    expect(htmlToJson(MULTILINE, preset)).toEqual(expected);
    expect(htmlToJson(MULTILINE, preset)).toEqual(coreJson(preset, MULTILINE));
    expect(htmlToJson(MULTILINE, preset, { window: new JSDOM().window as unknown as DomWindow })).toEqual(expected);
  });
});
