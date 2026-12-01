import { describe, expect, it } from 'vitest';
import { RULES, shapeOf } from '../../src/renderer/policy';
import { MAX_DEPTH, MAX_NODES, pruneDoc } from '../../src/schema/prune';
import type { RteNode } from '../../src/schema/types';
import { renderToHtml } from '../../src/renderer';
import { presets } from '../../src/schema/presets';
import { doc, p, text, mark } from '../fixtures/docs';

const prune = (d: unknown, preset = presets.full) => pruneDoc(d, shapeOf(preset), RULES);

describe('pruneDoc', () => {
  it('unwraps node types outside the preset and counts them', () => {
    const r = prune(doc({ type: 'callout', content: [p(text('x'))] }));
    expect(r.doc).toEqual(doc(p(text('x'))));
    expect(r.removed).toBe(1);
  });
  it('drops marks outside the preset, dedupes repeats (first wins) and sorts by rank', () => {
    const r = prune(doc(p({ ...text('x'), marks: [mark('italic'), mark('bold'), mark('bold'), { type: 'highlight' }] })));
    expect(r.doc.content![0]!.content![0]!.marks).toEqual([mark('bold'), mark('italic')]);
    expect(r.removed).toBe(2);
  });
  it('resets bad attribute values and counts only non-default drops', () => {
    const cell = (attrs: unknown): unknown => doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: attrs as Record<string, unknown>, content: [p()] }] }] });
    const own = prune(cell({ colspan: 1, rowspan: 1, align: null, colwidth: null }), presets.article);
    expect(own.removed).toBe(0); // a null or default value never counts, even for a key the spec lacks
    expect(prune(cell({ colspan: 0, align: 'justify' }), presets.article).removed).toBe(2);
    expect(prune(cell({ onclick: 'x()' }), presets.article).removed).toBe(1);
  });
  it('drops a mark whose type is not a string, even one that coerces to an allowed name', () => {
    const marks = [{ type: ['bold'] }, { type: ['link'], attrs: { href: 'javascript:x' } }, { type: 5 }, mark('italic')];
    const d = doc(p({ ...text('x'), marks } as RteNode));
    const r = prune(d);
    expect(r.doc.content![0]!.content![0]!.marks).toEqual([mark('italic')]);
    expect(r.removed).toBe(3);
    expect(renderToHtml(d, { preset: presets.full })).toBe('<p><em>x</em></p>');
  });
  it('unwraps a node whose type is not a string, even one that coerces to an allowed name', () => {
    const wrap = (type: unknown) => ({ type, content: [p()] }) as RteNode;
    for (const type of [['blockquote'], 7, { x: 1 }]) {
      const r = prune(doc(wrap(type)));
      expect(r.doc).toEqual(doc(p()));
      expect(r.removed).toBe(1);
    }
  });
  it('throws RangeError beyond the depth and node limits', () => {
    expect(MAX_DEPTH).toBe(64);
    expect(MAX_NODES).toBe(50_000);
    let deep: RteNode = p();
    for (let i = 0; i < 63; i++) deep = { type: 'blockquote', content: [deep] };
    expect(() => prune(doc(deep))).toThrow(RangeError);
    const wide = doc(...Array.from({ length: 25_000 }, () => p(text('x'))));
    expect(() => prune(wide)).toThrow(RangeError);
  });
  it('allows exactly the depth and node limits', () => {
    let deep: RteNode = p();
    for (let i = 0; i < 62; i++) deep = { type: 'blockquote', content: [deep] };
    expect(() => prune(doc(deep))).not.toThrow(); // the paragraph sits at depth 64
    const edge = doc(...Array.from({ length: 24_999 }, () => p(text('x'))), p()); // 50,000 nodes
    expect(() => prune(edge)).not.toThrow();
  });
  it('leaf types lose their content, even when the preset lacks the type', () => {
    const inner = p(text('x'));
    expect(prune(doc({ type: 'horizontalRule', content: [inner] })).doc).toEqual(doc({ type: 'horizontalRule' }));
    expect(prune(doc(p({ type: 'text', text: 'a', content: [inner] } as RteNode, { type: 'hardBreak', content: [inner] }))).doc).toEqual(doc(p(text('a'), { type: 'hardBreak' })));
    expect(prune(doc({ type: 'image', attrs: { src: 'a.png' }, content: [inner] }), presets.legal).doc).toEqual({ type: 'doc' });
  });
  it('wraps a bare node list in a doc and ignores garbage', () => {
    expect(prune({ type: 'paragraph', content: [null, 3, text('x')] }).doc).toEqual(doc(p(text('x'))));
  });
  it('drops text nodes that are empty or not a string', () => {
    expect(prune(doc(p({ type: 'text', text: '' }, { type: 'text', text: 5 } as never))).doc).toEqual(doc(p()));
  });
});

describe('attribute keys', () => {
  const hostile = () => JSON.parse('{"constructor":"x","__proto__":{"y":1},"toString":"z","level":2}');
  it('prototype-named keys never survive pruneDoc', () => {
    const r = prune(doc({ type: 'heading', attrs: hostile(), content: [text('T')] }));
    const attrs = r.doc.content![0]!.attrs!;
    expect(Object.keys(attrs)).toEqual(['level']);
    expect(Object.getPrototypeOf(attrs)).toBe(Object.prototype);
  });
  it('a node override sees only named attributes', () => {
    let seen: Record<string, unknown> | undefined;
    renderToHtml(doc({ type: 'heading', attrs: hostile(), content: [text('T')] }), {
      preset: presets.full,
      nodeOverrides: { heading: (_n, kids, ctx) => ((seen = ctx.attrs), kids) },
    });
    expect(Object.keys(seen!)).toEqual(['level', 'id']);
    expect(Object.getPrototypeOf(seen)).toBe(Object.prototype);
    expect((seen as { y?: number }).y).toBeUndefined();
  });
  it('orderedList start must be an integer and every list type is accepted', () => {
    const ol = (attrs: Record<string, unknown>) => prune(doc({ type: 'orderedList', attrs, content: [] })).doc.content![0]!.attrs;
    expect(ol({ start: 1.5 })).toEqual({ start: 1 });
    for (const type of ['1', 'a', 'A', 'i', 'I']) expect(ol({ type })).toEqual({ type });
    for (const type of ['z', 'disc', 'ii', '']) expect(ol({ type })).toEqual({ type: null });
  });
});

describe('pruneDoc root', () => {
  it('a disallowed root holding a doc and siblings keeps every child under a new doc', () => {
    const r = prune({ type: 'callout', content: [{ type: 'doc', content: [] }, p(text('x'))] });
    expect(r.doc).toEqual({ type: 'doc', content: [{ type: 'doc' }, p(text('x'))] });
  });
});
