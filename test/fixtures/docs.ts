import { presets } from '../../src/schema/presets';
import type { Preset, RteMark, RteNode } from '../../src/schema/types';

// Documents in the shape the editor's getJSON() returns, so they round-trip with deep equality.
const mark = (type: string): RteMark => ({ type });
const link = (href: string, attrs: Record<string, unknown> = {}): RteMark => ({
  type: 'link',
  attrs: { href, target: '_blank', rel: 'noopener noreferrer nofollow', class: null, title: null, ...attrs },
});
const text = (t: string, ...marks: RteMark[]): RteNode => ({ type: 'text', text: t, ...(marks.length && { marks }) });
const br = (...marks: RteMark[]): RteNode => ({ type: 'hardBreak', ...(marks.length && { marks }) });
const p = (...content: RteNode[]): RteNode => ({ type: 'paragraph', ...(content.length && { content }) });
const h = (level: number, t: string): RteNode => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const li = (...content: RteNode[]): RteNode => ({ type: 'listItem', content });
const ul = (...items: RteNode[]): RteNode => ({ type: 'bulletList', content: items });
const ol = (start: number, type: string | null, ...items: RteNode[]): RteNode => ({ type: 'orderedList', attrs: { start, type }, content: items });
const cell = (type: 'tableCell' | 'tableHeader', attrs: Record<string, unknown>, ...content: RteNode[]): RteNode => ({
  type,
  attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null, ...attrs },
  content,
});
const td = (t: string, attrs: Record<string, unknown> = {}) => cell('tableCell', attrs, p(text(t)));
const th = (t: string, attrs: Record<string, unknown> = {}) => cell('tableHeader', attrs, p(text(t)));
const row = (...cells: RteNode[]): RteNode => ({ type: 'tableRow', content: cells });
const table = (...rows: RteNode[]): RteNode => ({ type: 'table', content: rows });
const doc = (...content: RteNode[]): RteNode => ({ type: 'doc', content });

const A = link('https://example.com/a');
const B = link('https://example.com/b', { title: 'Second' });

const inline = [
  p(text('Plain '), text('bold', mark('bold')), text(' '), text('italic', mark('italic')), text(' '), text('both', mark('bold'), mark('italic')), text(' '), text('strike', mark('strike')), text(' '), text('under', mark('underline'))),
  p(text('see '), text('one', A, mark('bold')), text('two', A, mark('bold'), mark('italic')), text('three', A), text('four', B, mark('italic')), text(' tail')),
  p(text('a', A, mark('bold')), br(A, mark('bold')), text('b', A, mark('bold'))),
  p(text('x'), br(), text('y')),
  p(text('run '), text('npm i', mark('code')), text(' now')),
  p(text('<script>alert("x")</script> & \'q\'')),
  p(text('rel '), text('slash', link('/path', { target: '_self' })), text(' '), text('hash', link('#frag', { target: '_self' })), text(' '), text('mail', link('mailto:a@b.co'))),
  p(),
];

const lists = [
  ul(li(p(text('one')), ul(li(p(text('nested'))))), li(p(text('two')))),
  ol(3, 'a', li(p(text('three'))), li(p(text('four')))),
  ol(1, null, li(p(text('plain')))),
];

const image = { type: 'image', attrs: { src: 'uploads/photo one.png', alt: 'A "photo"', title: 'Title', width: 300, height: 200 } };
const bareImage = { type: 'image', attrs: { src: 'https://example.com/x.png', alt: null, title: null, width: null, height: null } };

// The align fixture: left, center and right cells, plus spans.
const aligned = table(
  row(th('Name', { align: 'left' }), th('Amount', { align: 'center' }), th('Total', { align: 'right', colspan: 1 })),
  row(td('a', { align: 'left' }), td('1,000', { align: 'center' }), td('Rs 5', { align: 'right' })),
  row(cell('tableCell', { colspan: 2, align: 'center' }, p(text('wide'))), cell('tableCell', { rowspan: 2 }, p(text('tall')))),
  row(td('x'), td('y')),
);

const full = doc(h(2, 'Title'), h(3, 'Sub'), ...inline, { type: 'blockquote', content: [p(text('quoted', mark('italic')))] }, ...lists, { type: 'horizontalRule' }, image, bareImage, p(text('end')));
const article = doc(h(2, 'Title'), ...inline.slice(0, 3), image, aligned, p(text('after table')));
const nested = table(row(th('Outer'), th('Other')), row(cell('tableCell', {}, p(text('cell')), table(row(td('in', { align: 'right' }), td('ner')))), td('z')));
const articleRead: Preset = {
  ...presets.article,
  name: 'article-read',
  nodes: { ...presets.article.nodes, table: { placement: 'anywhere' } },
};
const legal = doc(p(text('Terms ', mark('bold'), mark('underline')), text('apply', mark('strike')), br(), text('see '), text('us', A)), ul(li(p(text('first'))), li(p(text('second')))), ol(1, null, li(p(text('one')))));
const forced = link('https://example.com/p');
const post = doc(h(2, 'Post'), h(3, 'Part'), p(text('hi '), text('there', forced, mark('bold')), br(), text('end', mark('italic'))), { type: 'blockquote', content: [p(text('q'))] }, ul(li(p(text('a')))), ol(1, null, li(p(text('b')))));

const code = doc(
  p(text('before')),
  { type: 'codeBlock', attrs: { language: 'js' }, content: [text('const a = "<b>" && 1;')] },
  { type: 'codeBlock', attrs: { language: null }, content: [text('plain')] },
);
const codePreset: Preset = { ...presets.full, name: 'code', nodes: { ...presets.full.nodes, codeBlock: true } };

export const cases: { name: string; preset: Preset; doc: RteNode }[] = [
  { name: 'full', preset: presets.full, doc: full },
  { name: 'article', preset: presets.article, doc: article },
  { name: 'article-read', preset: articleRead, doc: doc(...article.content!, nested) },
  { name: 'legal', preset: presets.legal, doc: legal },
  { name: 'post', preset: presets.post, doc: post },
  { name: 'code', preset: codePreset, doc: code },
];
export { aligned, doc, p, text, mark, link, td, th, row, table, cell, h };
