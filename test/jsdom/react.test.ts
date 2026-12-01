import { Fragment, createElement as h, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { prepare, renderToHtml } from '../../src/renderer';
import { RichText } from '../../src/renderer-react';
import { canon } from '../helpers/canon';
import { aligned, cases, doc } from '../fixtures/docs';

describe.each([...cases, { name: 'align fixture', preset: cases[1]!.preset, doc: doc(aligned) }])('react: $name', ({ preset, doc: fixture }) => {
  it('matches renderToHtml under canon', () => {
    const react = renderToStaticMarkup(h(RichText, { content: fixture, preset, className: 'x' }));
    expect(canon(react)).toBe(canon(renderToHtml(fixture, { preset, classNames: { root: 'x' } })));
  });
});

describe('RichText without a root class', () => {
  it.each(cases)('$name: differs from renderToHtml only by the always-present wrapper', ({ preset, doc: fixture }) => {
    const react = renderToStaticMarkup(h(RichText, { content: fixture, preset }));
    expect(canon(react)).toBe(canon(`<div data-rte-content="">${renderToHtml(fixture, { preset })}</div>`));
  });
});

describe('RichText', () => {
  it('is a plain function: calling it outside a render needs no hooks', () => {
    expect(() => RichText({ content: doc(), preset: cases[0]!.preset })).not.toThrow();
  });
  it('escapes text', () => {
    const d = doc({ type: 'paragraph', content: [{ type: 'text', text: '<img src=x onerror=1>' }] });
    expect(renderToStaticMarkup(h(RichText, { content: d, preset: cases[0]!.preset }))).toContain('&lt;img src=x onerror=1&gt;');
  });
  it('host components receive the checked props', () => {
    const d = doc(
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Hi' }] },
      { type: 'image', attrs: { src: 'k/a.png', alt: 'A', width: 10, height: 20 } },
      { type: 'paragraph', content: [{ type: 'text', text: 'l', marks: [{ type: 'link', attrs: { href: 'https://e.com', target: '_blank', title: 'T' } }] }] },
    );
    const html = renderToStaticMarkup(
      h(RichText, {
        content: d,
        preset: cases[0]!.preset,
        headingIds: true,
        components: {
          heading: ({ level, id, children }) => h('div', { 'data-h': level, id }, children),
          img: (p) => h('i', { 'data-src': p.src, 'data-loading': p.loading, 'data-w': p.width }),
          a: ({ href, rel, children }) => h('b', { 'data-href': href, 'data-rel': rel }, children),
        },
      }),
    );
    expect(html).toContain('<div data-h="3" id="hi">Hi</div>');
    expect(html).toContain('<i data-src="k/a.png" data-loading="lazy" data-w="10"></i>');
    expect(html).toContain('<b data-href="https://e.com" data-rel="noopener">l</b>');
  });
  it('renders a Prepared document with its ids', () => {
    const d = doc({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Hi' }] });
    const preset = cases[0]!.preset;
    const html = renderToStaticMarkup(h(RichText, { content: { kind: 'rte-prepared', doc: d, outline: [], ids: ['custom'], preset: preset.name }, preset }));
    expect(html).toContain('<h2 id="custom">Hi</h2>');
  });
});

describe('untrusted content', () => {
  const preset = cases[0]!.preset;
  it.each([[null], [undefined], ['str']])('content %j throws a TypeError that says what to pass', (content) => {
    expect(() => RichText({ content: content as never, preset })).toThrow(new TypeError('rte: content must be a document or Prepared'));
  });
  it('a forged Prepared only gets ids that slugify could have produced', () => {
    const d = doc(...['A', 'B', 'C'].map((t) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] })));
    const html = (ids: unknown) => renderToStaticMarkup(h(RichText, { content: { kind: 'rte-prepared', doc: d, outline: [], ids, preset: preset.name } as never, preset }));
    expect(html(['config', 'x y"z', ['q']])).toContain('<h2 id="config">A</h2><h2>B</h2><h2>C</h2>');
    expect(html('abc')).not.toContain('id=');
  });
  it('headingIds is not accepted next to a Prepared', () => {
    const prepared = prepare(doc(), { preset });
    // @ts-expect-error a Prepared already carries its ids
    const bad = () => RichText({ content: prepared, preset, headingIds: true });
    expect(bad).toBeTypeOf('function');
  });
});

describe('malformed stored JSON', () => {
  const preset = cases[0]!.preset;
  const x = { type: 'text', text: 'x' };
  const bad = [
    ['horizontalRule with content', doc({ type: 'horizontalRule', content: [x] })],
    ['hardBreak with content', doc({ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak', content: [x] }] })],
  ] as const;
  it.each(bad)('%s renders like renderToHtml and does not throw', (_n, d) => {
    expect(canon(renderToStaticMarkup(h(RichText, { content: d, preset })))).toBe(canon(`<div data-rte-content="">${renderToHtml(d, { preset })}</div>`));
    expect(() => renderToStaticMarkup(h(RichText, { content: prepare(d, { preset }), preset }))).not.toThrow();
  });
});

describe('RichText markup', () => {
  const withCode = { preset: { ...cases[0]!.preset, name: 'code', nodes: { ...cases[0]!.preset.nodes, codeBlock: true as const } } };
  const table = doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph' }] }] }] });
  // React warns about an unknown DOM property once per process, so inspect the elements instead of console.error.
  it('maps class to className on the elements it builds', () => {
    const classes = (node: unknown, out: unknown[] = []): unknown[] => {
      if (!node || typeof node !== 'object') return out;
      const props = (node as { props?: Record<string, unknown> }).props ?? {};
      if ('class' in props) out.push(props.class);
      for (const k of [props.children].flat()) classes(k, out);
      return out;
    };
    const json = doc({ type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'x' }] });
    const code = RichText({ ...withCode, content: json });
    const section = RichText({ preset: cases[1]!.preset, content: table, classNames: { tableScroll: 'ts' } });
    expect(classes(code)).toEqual([]);
    expect(classes(section)).toEqual([]);
    expect(renderToStaticMarkup(code)).toContain('<code class="language-js">');
    expect(renderToStaticMarkup(section)).toContain('class="ts"');
  });
  it('maps tabindex to tabIndex on the table section', () => {
    const find = (node: unknown): Record<string, unknown> | undefined => {
      if (!node || typeof node !== 'object') return undefined;
      const el = node as { type?: unknown; props?: Record<string, unknown> };
      if (el.type === 'section') return el.props;
      for (const k of [el.props?.children].flat()) {
        const hit = find(k);
        if (hit) return hit;
      }
    };
    const props = find(RichText({ preset: cases[1]!.preset, content: table }));
    expect(props).toBeDefined();
    expect(props).not.toHaveProperty('tabindex');
    expect(props!.tabIndex).toBe(0);
  });
  it('options outside the documented props are not forwarded to the walker', () => {
    const d = doc({ type: 'paragraph', content: [{ type: 'text', text: 'x' }] });
    const extra = { overrides: { paragraph: () => h('script', null, 'alert(1)') } };
    const html = renderToStaticMarkup(h(RichText, { content: d, preset: cases[0]!.preset, ...extra } as never));
    expect(html).toBe('<div data-rte-content=""><p>x</p></div>');
  });
  it('classNames.root is the root class when className is unset', () => {
    expect(renderToStaticMarkup(h(RichText, { content: doc(), preset: cases[0]!.preset, classNames: { root: 'r' } }))).toContain('<div class="r"');
  });
  it('className and classNames.root are both applied', () => {
    const root = (props: object) => renderToStaticMarkup(h(RichText, { content: doc(), preset: cases[0]!.preset, ...props }));
    expect(root({ className: 'c', classNames: { root: 'r' } })).toContain('<div class="c r"');
    expect(root({ className: 'c' })).toContain('<div class="c"');
    expect(root({})).not.toContain('class=');
  });
  it('the table section carries an empty data attribute and the tableScroll class', () => {
    const html = renderToStaticMarkup(h(RichText, { content: table, preset: cases[1]!.preset, classNames: { tableScroll: 'ts' } }));
    expect(html).toMatch(/<section [^>]*data-rte-table-scroll=""/);
    expect(html).toContain('class="ts"');
  });
  it('components.table replaces the scroll section', () => {
    const html = renderToStaticMarkup(
      h(RichText, { content: table, preset: cases[1]!.preset, components: { table: ({ label, children }) => h('figure', { 'aria-label': label }, children) } }),
    );
    expect(html).toContain('<figure aria-label="Table">');
    expect(html).not.toContain('<section');
  });
});

describe('RichText details', () => {
  const preset = cases[0]!.preset;
  it('a host link component gets its children as one keyless fragment', () => {
    const link = { type: 'link', attrs: { href: 'https://e.com' } };
    const d = doc({ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [link] }, { type: 'text', text: 'b', marks: [link, { type: 'bold' }] }] });
    let seen: unknown;
    renderToStaticMarkup(h(RichText, { content: d, preset, components: { a: ({ children }) => ((seen = children), null) } }));
    expect(isValidElement(seen) && seen.type === Fragment).toBe(true);
  });
  const table = doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph' }] }, { type: 'tableCell', content: [{ type: 'paragraph' }] }] }] });
  it('data-numeric follows isNumericCell like the HTML output', () => {
    const isNumericCell = () => true;
    const preset = cases[1]!.preset;
    const react = renderToStaticMarkup(h(RichText, { content: table, preset, isNumericCell }));
    expect(react).toContain('<td data-numeric="true">');
    expect(canon(react)).toBe(canon(`<div data-rte-content="">${renderToHtml(table, { preset, isNumericCell })}</div>`));
  });
  it('data-numeric is left off a cell the predicate rejects', () => {
    const preset = cases[1]!.preset;
    const isNumericCell = () => false;
    const react = renderToStaticMarkup(h(RichText, { content: table, preset, isNumericCell }));
    expect(react).not.toContain('data-numeric');
    expect(canon(react)).toBe(canon(`<div data-rte-content="">${renderToHtml(table, { preset, isNumericCell })}</div>`));
  });
  it('a host img component receives numeric sizes', () => {
    let seen: unknown[] = [];
    const d = doc({ type: 'image', attrs: { src: 'a.png', width: '640', height: 480 } });
    renderToStaticMarkup(h(RichText, { content: d, preset, components: { img: (p) => ((seen = [p.width, p.height]), null) } }));
    expect(seen).toEqual([640, 480]);
  });
});
