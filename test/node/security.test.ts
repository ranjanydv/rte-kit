import { describe, expect, it } from 'vitest';
import { renderToHtml, presets, type RteNode } from '../../src/renderer';
import { h } from '../../src/renderer/html';
import { imageSrc, linkHref, resolvedSrc } from '../../src/schema/url';
import { doc, p, text, link, mark } from '../fixtures/docs';

const full = presets.full;
const render = (d: RteNode, o: Partial<Parameters<typeof renderToHtml>[1]> = {}) => renderToHtml(d, { preset: full, ...o });
const linked = (href: unknown) => render(doc(p({ ...text('x'), marks: [{ type: 'link', attrs: { href } }] })));
const imaged = (src: unknown, o = {}) => render(doc({ type: 'image', attrs: { src } }), o);

const BAD_LINKS = [
  'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' java\nscript:alert(1)', 'java\tscript:alert(1)', 'vbscript:x', 'data:text/html,x',
  'file:///etc/passwd', '//evil', '/\\evil', '\\\\evil', 'https://user:pw@host/', 'https:///path', 'https:/evil.com', 'http:evil.com',
  'https://exa\u0000mple.com', 'https://example.com/\u0007', 'https://exa mple.com', 'https://example.com/a b', '/a b', '/a\\b', 'https://good.com\\@evil.com', 'https://trusted.com@evil.com/', 'https://:pw@evil.com/', 'example.com', 'path/only', '', '   ', 42, null,
];
const GOOD_LINKS = ['https://example.com/x', 'HTTPS://Example.com', 'http://example.com?q=1', 'mailto:a@b.co', 'tel:+9771', '/path', '#frag', '?q=1'];

describe('link hrefs', () => {
  it.each(BAD_LINKS)('rejects %j and renders the text without an anchor', (href) => {
    expect(linkHref(href, full.marks.link!)).toBeNull();
    expect(linked(href)).toBe('<p>x</p>');
  });
  it.each(GOOD_LINKS)('accepts %j and keeps the trimmed original', (href) => {
    expect(linkHref(href, full.marks.link!)).toBe(href);
    expect(linked(href)).toContain(`<a href="${href}"`);
  });
  it('the post preset allows https only and no relative links', () => {
    const rule = presets.post.marks.link!;
    expect(linkHref('https://example.com', rule)).toBe('https://example.com');
    for (const v of ['http://example.com', 'mailto:a@b.co', '/path', '#frag']) expect(linkHref(v, rule)).toBeNull();
  });
});

describe('image src', () => {
  const BAD = [
    'javascript:alert(1)', '//evil/x.png', '/\\evil', '\\\\evil', 'https://user:pw@host/x.png', 'https:///x.png', 'https:/evil.com/x.png',
    'http:evil.com/x.png', 'blob:https://example.com/id', 'file:///x.png', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64,iVBORw0KGgo=', '..', '%2e%2e', '.%2e', '%2e', '.', 'a/./b.png', './a.png', '/a/./b.png', '%252e%252e', 'a//b', 'a/../b', '/a/../b', 'a?b', 'a#b', 'a\\b', 'a\u0000b', 'a%zz', '', 7,
    'https://trusted.com@evil.com/x.png', 'https://:pw@evil.com/x.png', 'a%0Ab.png', '/a%00b', 'a%7Fb', 'a%C2%85b',
    'https://example.com/a\u0007.png', 'https://example.com/a\u007f.png', 'https://example.com/a\u0085.png', 'https://example.com/a\u0000.png', 'a/b:c.png',
    'https://\\evil.com/x.png', 'https://good.com\\@evil.com/x.png', 'https://good.com/a\\b.png', 'https://example.com/a b.png',
  ];
  it.each(BAD)('drops %j', (src) => {
    expect(imageSrc(src)).toBeNull();
    expect(imaged(src)).toBe('');
  });
  it.each(['uploads/a.png', '/api/files/a.png', 'https://example.com/x.png', 'HTTPS://Example.com/x.png', 'a%20b.png', '/files/a%20b.png'])('keeps %j', (src) => {
    expect(imaged(src)).toContain(`src="${src}"`);
  });
  it('data images are opt-in, raster only and size-capped', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(imageSrc(png, true)).toBe(png);
    expect(imageSrc('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', true)).toBeNull();
    expect(imageSrc(`data:image/png;base64,${'A'.repeat(7_000_000)}`, true)).toBeNull();
    for (const tail of ['#x', ';svg', ' AA', '"><b>']) expect(imageSrc(`${png}${tail}`, true)).toBeNull();
    expect(render(doc({ type: 'image', attrs: { src: png } }), { preset: { ...full, nodes: { ...full.nodes, image: { dataUrls: true } } } })).toContain('src="data:image/png');
  });
});

describe('hostile resolveSrc', () => {
  const via = (out: unknown) => imaged('k/a.png', { resolveSrc: () => out });
  it.each(['javascript:alert(1)', '//evil/x.png', '/\\evil', 'https://\\evil.com/x.png', 'https://good.com\\@evil.com/x.png', 'https://good.com/a\\b.png', 'blob:https://x/y', 'data:image/png;base64,iVBORw0KGgo=', 'plain/key.png', '/a/../b.png', '/./x.png', null, undefined, 5])(
    'drops the image when it returns %j',
    (out) => expect(via(out)).toBe(''),
  );
  it.each(['/api/files/k/a.png', 'https://cdn.example.com/k/a.png'])('accepts %j', (out) => expect(via(out)).toContain(`src="${out}"`));
  it('receives the stored key, and is not called for a rejected src', () => {
    const seen: string[] = [];
    imaged('k/a.png', { resolveSrc: (s: string) => (seen.push(s), '/x.png') });
    imaged('../x', { resolveSrc: (s: string) => (seen.push(s), '/x.png') });
    expect(seen).toEqual(['k/a.png']);
    expect(resolvedSrc('k/a.png')).toBeNull();
  });
});

describe('attribute allowlist', () => {
  it('drops class, style, on* and raw heading ids', () => {
    const d = doc(
      { type: 'paragraph', attrs: { class: 'c', style: 'color:red', onclick: 'x()' }, content: [{ ...text('t'), marks: [{ type: 'bold', attrs: { class: 'b', onclick: 'x()' } }] }] },
      { type: 'heading', attrs: { level: 2, id: 'evil', class: 'c' }, content: [text('Title')] },
    );
    const html = render(d, { headingIds: true });
    expect(html).toBe('<p><strong>t</strong></p><h2 id="title">Title</h2>');
  });
  it('keeps only href, target, rel and title on links and removes opener', () => {
    const attrs = { href: 'https://example.com', target: '_blank', rel: 'opener noreferrer', class: 'k', title: 'T', onclick: 'x()', style: 'x:y' };
    const html = render(doc(p({ ...text('x'), marks: [{ type: 'link', attrs }] })));
    expect(html).toBe('<p><a href="https://example.com" target="_blank" rel="noreferrer noopener" title="T">x</a></p>');
  });
  it('only _blank and _self survive as a target, and others add no noopener', () => {
    const t = (target: unknown) => render(doc(p({ ...text('x'), marks: [{ type: 'link', attrs: { href: 'https://e.com', target } }] })));
    for (const bad of ['_parent', '_top', 'x', '_BLANK', 5]) expect(t(bad)).toBe('<p><a href="https://e.com">x</a></p>');
    expect(t('_self')).toContain('target="_self"');
  });
  it('rel tokens are lowercased and a non-string title is dropped', () => {
    const l = (attrs: object) => render(doc(p({ ...text('x'), marks: [{ type: 'link', attrs: { href: 'https://e.com', ...attrs } }] })));
    expect(l({ rel: 'NoFollow' })).toBe('<p><a href="https://e.com" rel="nofollow">x</a></p>');
    for (const title of [5, true, '']) expect(l({ title })).toBe('<p><a href="https://e.com">x</a></p>');
  });
  it('rel keeps only plain tokens', () => {
    const l = (rel: string) => render(doc(p({ ...text('x'), marks: [{ type: 'link', attrs: { href: 'https://e.com', rel } }] })));
    expect(l('nofollow x"y <z>')).toBe('<p><a href="https://e.com" rel="nofollow">x</a></p>');
    expect(l('a"b')).toBe('<p><a href="https://e.com">x</a></p>');
  });
  it('rel opener is stripped even when it is the only token', () => {
    const html = linked('https://example.com');
    expect(html).not.toContain('rel=');
    const withRel = render(doc(p({ ...text('x'), marks: [{ type: 'link', attrs: { href: 'https://e.com', target: '_blank', rel: 'OPENER' } }] })));
    expect(withRel).toContain('rel="noopener"');
  });
  it('post links carry the forced target and rel whatever the document says', () => {
    const html = renderToHtml(doc(p({ ...text('x'), marks: [{ type: 'link', attrs: { href: 'https://e.com', target: '_self', rel: 'opener' } }] })), { preset: presets.post });
    expect(html).toBe('<p><a href="https://e.com" target="_blank" rel="noopener noreferrer nofollow">x</a></p>');
  });
  it('cell align only emits a fixed text-align', () => {
    const cell = (align: unknown) => render(doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { align }, content: [p(text('c'))] }] }] }), { preset: presets.article });
    expect(cell('justify;color:red')).not.toContain('style');
    expect(cell('left;color:red')).not.toContain('style');
    expect(cell('center')).toContain('style="text-align:center"');
  });
  it('colwidth is dropped', () => {
    const html = render(doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colwidth: [200] }, content: [p()] }] }] }), { preset: presets.article });
    expect(html).not.toMatch(/colwidth|width/);
  });
  it.each([[0, null], [1e9, null], ['2', null], [-1, null], [1.5, null], [NaN, null], [101, null], [100, 100], [2, 2]])('colspan %j', (v, out) => {
    const html = render(doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: v, rowspan: v }, content: [p()] }] }] }), { preset: presets.article });
    expect(html).toContain(out ? `<td colspan="${out}" rowspan="${out}">` : '<td>');
  });
  it('image sizes are positive integers only', () => {
    const img = (width: unknown, height: unknown) => render(doc({ type: 'image', attrs: { src: 'a.png', width, height } }));
    expect(img(0, -1)).not.toMatch(/width|height/);
    expect(img(1.5, 'abc')).not.toMatch(/width|height/);
    expect(img(300, '200')).toContain('width="300" height="200"');
    expect(img('0', '0640')).not.toMatch(/width|height/);
  });
  it('the size bound is one million for numbers and digit strings alike', () => {
    const img = (width: unknown, height: unknown) => render(doc({ type: 'image', attrs: { src: 'a.png', width, height } }));
    expect(img(1e6, '1000000')).toContain('width="1000000" height="1000000"');
    expect(img(1_000_001, '1000001')).not.toMatch(/width|height/);
  });
  it('ordered list start and type', () => {
    const ol = (start: unknown, type: unknown) => render(doc({ type: 'orderedList', attrs: { start, type }, content: [{ type: 'listItem', content: [p(text('i'))] }] }));
    expect(ol(3, 'a')).toContain('<ol start="3" type="a">');
    expect(ol(1, null)).toContain('<ol>');
    expect(ol('3', 'z')).toContain('<ol>');
  });
});

describe('unknown types', () => {
  it('unwraps node types outside the preset and drops mark types outside it', () => {
    const d = doc({ type: 'callout', content: [p({ ...text('in'), marks: [{ type: 'highlight' }, mark('bold')] })] }, { type: 'codeBlock', content: [text('x')] });
    expect(render(d)).toBe('<p><strong>in</strong></p>x');
  });
  it('a host override renders a custom type, and children render first', () => {
    const d = doc({ type: 'callout', attrs: { tone: 'warn' }, content: [p(text('in'))] });
    const html = render(d, { nodeOverrides: { callout: (_n, kids, ctx) => ctx.h.el('aside', { 'data-tone': String(ctx.attrs.tone) }, kids) } });
    expect(html).toBe('<aside data-tone="warn"><p>in</p></aside>');
  });
  it('a block after marked inline text keeps document order', () => {
    const d = doc(p({ ...text('a'), marks: [mark('bold')] }, { type: 'image', attrs: { src: 'a.png' } }));
    expect(render(d)).toMatch(/^<p><strong>a<\/strong><img /);
  });
  it('prototype names are not overrides', () => {
    expect(render(doc({ type: 'constructor', content: [p(text('x'))] }), { nodeOverrides: {} })).toBe('<p>x</p>');
  });
});

describe('overrides see checked values', () => {
  const imgOverride = { image: (_n: RteNode, _k: string, ctx: { attrs: Record<string, unknown>; h: typeof h }) => ctx.h.el('img', { src: String(ctx.attrs.src) }) };
  it.each(['javascript:alert(1)', '//evil/x.png', 'a/../b'])('an image override never sees src %j', (src) => {
    let called = false;
    const html = imaged(src, { nodeOverrides: { image: (...a: Parameters<typeof imgOverride.image>) => ((called = true), imgOverride.image(...a)) } });
    expect(called).toBe(false);
    expect(html).toBe('');
  });
  it('an image override gets the resolved src and numeric sizes', () => {
    const html = render(doc({ type: 'image', attrs: { src: 'k/a.png', width: '20', height: 'x' } }), {
      resolveSrc: (s: string) => `/api/files/${s}`,
      nodeOverrides: { image: (_n, _k, ctx) => ctx.h.el('img', { src: String(ctx.attrs.src), 'data-w': String(ctx.attrs.width), 'data-h': String(ctx.attrs.height) }) },
    });
    expect(html).toBe('<img src="/api/files/k/a.png" data-w="20" data-h="undefined">');
  });
  it('an image override is skipped when resolveSrc returns something hostile', () => {
    expect(imaged('k/a.png', { resolveSrc: () => 'javascript:alert(1)', nodeOverrides: imgOverride })).toBe('');
  });
  it('a heading override gets the emitted level and the generated id', () => {
    const d = doc({ type: 'heading', attrs: { level: 1, id: 'evil' }, content: [text('Big Title')] });
    const html = render(d, { headingIds: true, nodeOverrides: { heading: (_n, kids, ctx) => ctx.h.el(`h${ctx.attrs.level}`, { id: ctx.attrs.id as string }, kids) } });
    expect(html).toBe('<h2 id="big-title">Big Title</h2>');
  });
  it('a heading override on a preset without headings gets a checked level', () => {
    const level = (v: unknown) => {
      let seen: unknown;
      renderToHtml(doc({ type: 'heading', attrs: { level: v }, content: [text('T')] }), { preset: presets.legal, nodeOverrides: { heading: (_n, kids, ctx) => ((seen = ctx.attrs.level), kids) } });
      return seen;
    };
    expect(level('<script>')).toBe(2);
    expect(level(7)).toBe(2);
    expect(level(5)).toBe(5);
  });
  it('a heading override on a preset without headings does not crash', () => {
    const d = doc({ type: 'heading', attrs: { level: 4 }, content: [text('T')] });
    const html = renderToHtml(d, { preset: presets.legal, nodeOverrides: { heading: (_n, kids, ctx) => ctx.h.el('div', { 'data-l': String(ctx.attrs.level) }, kids) } });
    expect(html).toBe('<div data-l="4">T</div>');
  });
});

describe('override attrs for built-in types', () => {
  const hostile = { class: 'evil', id: 'top', onclick: 'x()', style: 'color:red' };
  it.each(['paragraph', 'blockquote', 'bulletList', 'listItem', 'table', 'tableRow', 'horizontalRule', 'hardBreak'])('a %s override receives no raw attrs', (type) => {
    const seen: Record<string, unknown>[] = [];
    const d = doc({ type, attrs: hostile, content: [] });
    expect(() => render(d, { nodeOverrides: { [type]: (_n, _k, ctx) => (seen.push(ctx.attrs), ctx.h.el('div', ctx.attrs as Parameters<typeof h.el>[1])) } })).not.toThrow();
    expect(seen).toEqual([{}]);
  });
  it('a preset without the type still hands a built-in override no raw attrs', () => {
    let seen: unknown;
    renderToHtml(doc({ type: 'blockquote', attrs: hostile }), { preset: presets.legal, nodeOverrides: { blockquote: (_n, _k, ctx) => ((seen = ctx.attrs), '') } });
    expect(seen).toEqual({});
  });
  it('a custom type outside the renderer vocabulary still gets its raw attrs', () => {
    let seen: unknown;
    render(doc({ type: 'callout', attrs: { tone: 'warn' } }), { nodeOverrides: { callout: (_n, _k, ctx) => ((seen = ctx.attrs), '') } });
    expect(seen).toEqual({ tone: 'warn' });
  });
});

describe('limits', () => {
  const nest = (n: number): RteNode => doc(Array.from({ length: n }).reduce<RteNode>((inner) => ({ type: 'blockquote', content: [inner] }), p()));
  it('depth 64 renders and 65 throws RangeError', () => {
    expect(() => render(nest(62))).not.toThrow();
    expect(() => render(nest(63))).toThrow(/depth limit/);
  });
  it('50,000 nodes render and 50,001 throw RangeError', () => {
    const many = (n: number, ...tail: RteNode[]) => doc(...Array.from({ length: n }, () => p(text('x'))), ...tail);
    expect(() => render(many(24_999, p()))).not.toThrow(); // doc + 24,999 x 2 + 1 = 50,000
    expect(() => render(many(25_000))).toThrow(/node limit/);
  });
  it('a deeply nested heading throws RangeError instead of overflowing the stack', () => {
    let inner: RteNode = text('x');
    for (let i = 0; i < 100_000; i++) inner = { type: 'span', content: [inner] };
    expect(() => render(doc({ type: 'heading', attrs: { level: 2 }, content: [inner] }), { headingIds: true })).toThrow(/depth limit/);
  });
});

describe('Html helper', () => {
  it.each([[{ onclick: 'x()' }], [{ onerror: 'x' }], [{ style: 'x:y' }], [{ 'bad name': 'x' }], [{ Title: 'x' }]])('el throws for attributes %j', (attrs) => {
    expect(() => h.el('div', attrs)).toThrow(TypeError);
  });
  it('omits an attribute whose value is false', () => {
    expect(h.el('div', { hidden: false, id: 'a' })).toBe('<div id="a"></div>');
  });
  it('throws for an invalid tag name', () => expect(() => h.el('Div>', {})).toThrow(TypeError));
  // A '/' or '=' would let an HTML parser read a second attribute out of one name.
  it.each(['a/b', 'a=b', 'a"b', 'a>b'])('el throws for the tag %j', (tag) => expect(() => h.el(tag, {})).toThrow(TypeError));
  it.each(['x/onerror', 'x=y', 'x"y', 'x>y'])('el throws for the attribute name %j', (name) => expect(() => h.el('img', { [name]: 'y' })).toThrow(TypeError));
  it('escapes attribute values and text', () => {
    expect(h.el('a', { title: '"><img onerror=x>' }, h.text('<&>'))).toBe('<a title="&quot;&gt;&lt;img onerror=x&gt;">&lt;&amp;&gt;</a>');
  });
  it('a host override that builds an on* attribute fails the render', () => {
    const d = doc({ type: 'callout', content: [] });
    expect(() => render(d, { nodeOverrides: { callout: (_n, _k, ctx) => ctx.h.el('div', { onclick: 'x()' }) } })).toThrow(TypeError);
  });
});

describe('escaping', () => {
  it('escapes text and attribute values', () => {
    const d = doc(p({ ...text('<script>&"\''), marks: [link('https://e.com/?a=1&b="2"', { title: '<t>' })] }));
    const html = render(d);
    expect(html).not.toContain('<script');
    expect(html).toContain("&lt;script&gt;&amp;&quot;'");
    expect(html).toContain('href="https://e.com/?a=1&amp;b=&quot;2&quot;"');
    expect(html).toContain('title="&lt;t&gt;"');
  });
});

describe('code block language', () => {
  const withCode: Parameters<typeof renderToHtml>[1] = { preset: { ...full, name: 'code', nodes: { ...full.nodes, codeBlock: true } } };
  const code = (language: unknown) => renderToHtml(doc({ type: 'codeBlock', attrs: { language }, content: [text('x')] }), withCode);
  it.each(['js', 'c++', 'c#', 'objective-c', 'x.y_z'])('keeps %j as a language class', (l) => {
    expect(code(l)).toBe(`<pre><code class="language-${l}">x</code></pre>`);
  });
  it.each(['x" onload="y', 'x onload=y', '"><script>', 'js evil', 'js\tx', '', null, 5, 'a'.repeat(33)])('omits the class for %j', (l) => {
    expect(code(l)).toBe('<pre><code>x</code></pre>');
  });
  it('is dropped, with no class, for a preset without code blocks', () => {
    expect(render(doc({ type: 'codeBlock', attrs: { language: 'js' }, content: [text('x')] }))).toBe('x');
  });
});
