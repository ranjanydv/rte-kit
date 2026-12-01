import { describe, expect, it } from 'vitest';
import { prepare, presets, renderToHtml, type Level, type RteNode } from '../../src/renderer';
import { slugify } from '../../src/renderer/outline';
import { doc, h, p, text } from '../fixtures/docs';

const heads = (...labels: [number, string][]) => doc(...labels.map(([l, t]) => h(l, t)));
const full = presets.full;
const ids = (d: RteNode, headingIds: Parameters<typeof prepare>[1]['headingIds'] = true) => prepare(d, { preset: full, headingIds });

describe('heading ids (legacy algorithm)', () => {
  it('slugs: lowercase, accents stripped, Devanagari kept, empty becomes section', () => {
    expect(slugify('Café  Menu!')).toBe('cafe-menu');
    expect(slugify('नेपाल शेयर')).toBe('नेपाल-शेयर');
    expect(slugify('***')).toBe('section');
    expect(slugify('Résumé')).toBe('resume');
  });
  it('numbers collisions from -2, including a suffix that collides with a later heading', () => {
    expect(ids(heads([2, 'a'], [2, 'a'], [2, 'a-2'], [2, 'a'])).ids).toEqual(['a', 'a-2', 'a-2-2', 'a-3']);
  });
  it('thousands of equal headings dedupe in linear time', () => {
    const n = 20_000;
    const d = doc(...Array.from({ length: n }, () => ({ type: 'heading', attrs: { level: 2 } }) as RteNode));
    const t0 = performance.now();
    const out = ids(d).ids;
    expect(performance.now() - t0).toBeLessThan(1500);
    expect([out[0], out[1], out[n - 1]]).toEqual(['section', 'section-2', `section-${n}`]);
    expect(new Set(out).size).toBe(n);
  }, 60_000);
  it('a hardBreak becomes a space', () => {
    const d = doc({ type: 'heading', attrs: { level: 2 }, content: [text('Hello'), { type: 'hardBreak' }, text('World')] });
    const pr = ids(d);
    expect(pr.ids).toEqual(['hello-world']);
    expect(pr.outline).toEqual([{ id: 'hello-world', text: 'Hello World', level: 2 }]);
  });
  it('whitespace collapses', () => {
    expect(ids(doc({ type: 'heading', attrs: { level: 2 }, content: [text('A   '), text('  B')] })).outline).toEqual([{ id: 'a-b', text: 'A B', level: 2 }]);
  });
  it('reserved ids are skipped', () => {
    expect(ids(heads([2, 'Faq'], [2, 'Faq']), { reservedIds: ['faq'] }).ids).toEqual(['faq-2', 'faq-3']);
  });
  it('empty-text headings get an id but no outline entry', () => {
    const pr = ids(doc({ type: 'heading', attrs: { level: 2 }, content: [] }, h(2, 'Real')));
    expect(pr.ids).toEqual(['section', 'real']);
    expect(pr.outline.map((e) => e.text)).toEqual(['Real']);
  });
  it('outline levels default to 2 and 3, other levels get ids only', () => {
    const pr = ids(heads([2, 'A'], [3, 'B'], [4, 'C']));
    expect(pr.ids).toEqual(['a', 'b', 'c']);
    expect(pr.outline.map((e) => e.id)).toEqual(['a', 'b']);
  });
  it('an h3 with the same title as an h2 drops, and a repeated h3 drops every copy', () => {
    const o = (d: RteNode) => ids(d, { dedupeLevels: [3] }).outline.map((e) => `${e.level}:${e.text}`);
    expect(o(heads([2, 'Risks'], [3, 'Risks'], [3, 'Other']))).toEqual(['2:Risks', '3:Other']);
    expect(o(heads([2, 'A'], [3, 'Dup'], [3, 'dup'], [3, 'One']))).toEqual(['2:A', '3:One']);
  });
  it('element ids stay for entries the outline drops', () => {
    const d = heads([2, 'Risks'], [3, 'Risks']);
    expect(renderToHtml(ids(d, { dedupeLevels: [3] }), { preset: full })).toBe('<h2 id="risks">Risks</h2><h3 id="risks-2">Risks</h3>');
  });
  it('a level outside the preset renders as its first level', () => {
    const d = doc({ type: 'heading', attrs: { level: 1 }, content: [text('Big')] });
    expect(renderToHtml(d, { preset: full, headingIds: true })).toBe('<h2 id="big">Big</h2>');
  });
  it('a level outside a custom preset renders as that preset\'s first level', () => {
    const preset = { ...full, nodes: { ...full.nodes, heading: { levels: [3, 4] as Level[] } } };
    const d = doc({ type: 'heading', attrs: { level: 1 }, content: [text('Big')] }, { type: 'heading', attrs: { level: 6 }, content: [text('Small')] });
    expect(renderToHtml(d, { preset, headingIds: true })).toBe('<h3 id="big">Big</h3><h3 id="small">Small</h3>');
    expect(prepare(d, { preset, headingIds: true }).outline.map((e) => e.level)).toEqual([3, 3]);
  });
  it('ids can be limited to some levels', () => {
    expect(renderToHtml(heads([2, 'A'], [4, 'B']), { preset: full, headingIds: { levels: [2] } })).toBe('<h2 id="a">A</h2><h4>B</h4>');
  });
  it('headings nested in other blocks count in document order', () => {
    const d = doc(h(2, 'One'), { type: 'blockquote', content: [h(2, 'One')] }, h(2, 'Two'));
    expect(ids(d).ids).toEqual(['one', 'one-2', 'two']);
  });
});

describe('nodes that hold no content', () => {
  const imageWith = (src: string, ...content: RteNode[]): RteNode => ({ type: 'image', attrs: { src }, content });
  const gone = h(2, 'Gone');
  it('text under a dropped image never reaches a heading id', () => {
    const d = doc({ type: 'heading', attrs: { level: 2 }, content: [text('A'), imageWith('javascript:x', text('Secret'))] });
    expect(renderToHtml(d, { preset: full, headingIds: true })).toBe('<h2 id="a">A</h2>');
    expect(ids(d).outline).toEqual([{ id: 'a', text: 'A', level: 2 }]);
  });
  it('text under a dropped image never makes a cell numeric', () => {
    const cell = { type: 'tableCell', content: [{ type: 'paragraph', content: [imageWith('javascript:x', text('123'))] }] };
    const html = renderToHtml(doc({ type: 'table', content: [{ type: 'tableRow', content: [cell] }] }), { preset: presets.article, isNumericCell: (t) => /^\d+$/.test(t) });
    expect(html).not.toContain('data-numeric');
  });
  it('headings inside image, horizontalRule and hardBreak content get no id and no outline entry', () => {
    const d = doc(imageWith('k/a.png', gone), { type: 'horizontalRule', content: [gone] }, p(text('a'), { type: 'hardBreak', content: [gone] }, text('b')), h(2, 'Real'));
    const pr = ids(d);
    expect(pr.ids).toEqual(['real']);
    expect(pr.outline.map((e) => e.id)).toEqual(['real']);
    expect(renderToHtml(pr, { preset: full, resolveSrc: (s) => `/${s}` })).toBe('<img src="/k/a.png" alt="" loading="lazy" decoding="async"><hr><p>a<br>b</p><h2 id="real">Real</h2>');
  });
  it('a Prepared renders the same ids whether resolveSrc keeps or drops an image holding a heading', () => {
    const d = doc(imageWith('k/a.png', h(2, 'Inside')), h(2, 'Intro'), h(2, 'Body'));
    const pr = ids(d);
    expect(pr.outline.map((e) => e.id)).toEqual(['intro', 'body']);
    for (const resolveSrc of [() => null, (s: string) => `/${s}`]) {
      expect(renderToHtml(pr, { preset: full, resolveSrc })).toBe(renderToHtml(d, { preset: full, headingIds: true, resolveSrc }));
    }
    expect(renderToHtml(pr, { preset: full, resolveSrc: () => null })).toBe('<h2 id="intro">Intro</h2><h2 id="body">Body</h2>');
  });
  it.each(['javascript:x', 'k/a.png'])('an image override on a preset without images never makes its content count (src %j)', (src) => {
    const d = doc(imageWith(src, gone), h(2, 'After'));
    const pr = prepare(d, { preset: presets.post, headingIds: true });
    expect(pr.ids).toEqual(['after']);
    const html = renderToHtml(pr, { preset: presets.post, nodeOverrides: { image: () => '' } });
    expect(html).toBe('<h2 id="after">After</h2>');
  });
});

describe('headings inside headings', () => {
  it('render without an id and without an outline entry', () => {
    const pr = ids(doc({ type: 'heading', attrs: { level: 2 }, content: [text('Out'), h(3, 'In')] }, h(2, 'Next')));
    expect(pr.ids).toEqual(['outin', 'next']);
    expect(pr.outline.map((e) => e.id)).toEqual(['outin', 'next']);
    expect(renderToHtml(pr, { preset: full })).toBe('<h2 id="outin">Out<h3>In</h3></h2><h2 id="next">Next</h2>');
  });
  it('output stays linear in the input however deeply they nest', () => {
    const body = 'x'.repeat(100_000);
    let inner: RteNode = text(body);
    for (let i = 0; i < 60; i++) inner = { type: 'heading', attrs: { level: 2 }, content: [inner] };
    const d = doc(inner);
    expect(renderToHtml(d, { preset: full, headingIds: true }).length).toBeLessThan(body.length * 3);
    expect(JSON.stringify(ids(d)).length).toBeLessThan(body.length * 6);
  });
  it('heading text is not charged against the node limit a second time', () => {
    // 1 doc + 1 heading + 20,000 text + 12,000 paragraphs of 2 nodes = 44,002 nodes
    const d = doc({ type: 'heading', attrs: { level: 2 }, content: Array.from({ length: 20_000 }, () => text('x')) }, ...Array.from({ length: 12_000 }, () => p(text('y'))));
    expect(() => renderToHtml(d, { preset: full, headingIds: true })).not.toThrow();
  });
});

describe('prepare defaults', () => {
  it('without headingIds there are no ids and no outline', () => {
    const pr = prepare(heads([2, 'A'], [3, 'B']), { preset: full });
    expect(pr.ids).toEqual(['', '']);
    expect(pr.outline).toEqual([]);
  });
  it('a level without an id keeps its slot in document order', () => {
    expect(ids(heads([2, 'A'], [4, 'B']), { levels: [2] }).ids).toEqual(['a', '']);
  });
});

describe('Prepared', () => {
  const d = heads([2, 'A'], [3, 'B']);
  it('renders with the ids it generated and shares the outline', () => {
    const pr = ids(d);
    expect(renderToHtml(pr, { preset: full })).toBe(renderToHtml(d, { preset: full, headingIds: true }));
  });
  it('survives JSON.stringify and still renders as Prepared', () => {
    const copy = JSON.parse(JSON.stringify(ids(d)));
    expect(renderToHtml(copy, { preset: full })).toBe('<h2 id="a">A</h2><h3 id="b">B</h3>');
  });
  it('only ids that slugify could have produced are emitted', () => {
    const forged = (idList: unknown): unknown => ({ kind: 'rte-prepared', preset: 'full', outline: [], ids: idList, doc: doc(...'ABCDEF'.split('').map((t) => h(2, t))) });
    const html = (idList: unknown) => renderToHtml(forged(idList) as never, { preset: full });
    expect(html(['__proto__', 'x y"z', { a: 1 }, 'ok-id', 'UPPER', ''])).toBe('<h2>A</h2><h2>B</h2><h2>C</h2><h2 id="ok-id">D</h2><h2>E</h2><h2>F</h2>');
    expect(html(['a-2', 'नेपाल', 'a--b', '-a', 5, null])).toBe('<h2 id="a-2">A</h2><h2 id="नेपाल">B</h2><h2>C</h2><h2>D</h2><h2>E</h2><h2>F</h2>');
    expect(html('abcdef')).not.toContain('id=');
    expect(html(undefined)).not.toContain('id=');
  });
  it('a repeated stored id is emitted once, and a second render starts fresh', () => {
    const forged = { kind: 'rte-prepared', preset: 'full', outline: [], ids: ['x', 'x', 'y', 'x'], doc: doc(...'ABCD'.split('').map((t) => h(2, t))) } as never;
    const out = '<h2 id="x">A</h2><h2>B</h2><h2 id="y">C</h2><h2>D</h2>';
    expect(renderToHtml(forged, { preset: full })).toBe(out);
    expect(renderToHtml(forged, { preset: full })).toBe(out);
  });
  describe('render-time headingIds limit a Prepared that carries ids', () => {
    const forged = { kind: 'rte-prepared', preset: 'full', outline: [], ids: ['main', 'b', 'c'], doc: heads([2, 'A'], [3, 'B'], [2, 'C']) } as never;
    const render = (headingIds?: unknown) => renderToHtml(forged, { preset: full, headingIds } as never);
    it('headingIds: false emits none', () => {
      expect(render(false)).toBe('<h2>A</h2><h3>B</h3><h2>C</h2>');
    });
    it('reservedIds refuses a stored id', () => {
      expect(render({ reservedIds: ['main'] })).toBe('<h2>A</h2><h3 id="b">B</h3><h2 id="c">C</h2>');
    });
    it('levels limits which headings keep an id', () => {
      expect(render({ levels: [3] })).toBe('<h2>A</h2><h3 id="b">B</h3><h2>C</h2>');
    });
    it('true and no option keep the stored ids', () => {
      const all = '<h2 id="main">A</h2><h3 id="b">B</h3><h2 id="c">C</h2>';
      expect([render(true), render(undefined)]).toEqual([all, all]);
    });
  });
  it('throws when rendered with a different preset', () => {
    expect(() => renderToHtml(ids(d), { preset: presets.post })).toThrow(/preset/);
  });
  it('a stored doc with a stray kind still renders as a doc', () => {
    const stray = { ...doc(p(text('hi'))), kind: 'rte-prepared' } as unknown as RteNode;
    expect(renderToHtml(stray, { preset: full })).toBe('<p>hi</p>');
  });
  it('a typeless root with content is a doc, not a Prepared', () => {
    const root = { content: [p(text('x'))] } as RteNode;
    expect(renderToHtml(root, { preset: full })).toBe('<p>x</p>');
    expect(renderToHtml(prepare(root, { preset: full }), { preset: full })).toBe('<p>x</p>');
  });
  it('prepare enforces the same limits as render', () => {
    let inner: RteNode = p();
    for (let i = 0; i < 70; i++) inner = { type: 'blockquote', content: [inner] };
    expect(() => prepare(doc(inner), { preset: full, headingIds: true })).toThrow(RangeError);
  });
});
