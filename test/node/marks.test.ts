import { describe, expect, it } from 'vitest';
import { renderToHtml, presets, type RteNode } from '../../src/renderer';
import type { RteMark } from '../../src/schema/types';
import { doc, p, text, mark } from '../fixtures/docs';

const full = presets.full;
const lnk = (href: string, extra: Record<string, unknown> = {}): RteMark => ({ type: 'link', attrs: { href, ...extra } });
const run = (...n: RteNode[]) => renderToHtml(doc(p(...n)), { preset: full });
const t = (s: string, ...marks: RteMark[]): RteNode => text(s, ...marks);

describe('marks', () => {
  it('sort by schema rank whatever the input order, so the link is outermost', () => {
    expect(run(t('x', mark('underline'), mark('bold'), lnk('/a'), mark('italic')))).toBe('<p><a href="/a"><strong><em><u>x</u></em></strong></a></p>');
  });
  it('a repeated mark type keeps the first', () => {
    expect(run(t('x', lnk('/a'), lnk('/b'), mark('bold'), mark('bold')))).toBe('<p><a href="/a"><strong>x</strong></a></p>');
  });
  it('adjacent nodes share the marks they have in common', () => {
    expect(run(t('a', mark('bold')), t('b', mark('bold'), mark('italic')), t('c', mark('bold')))).toBe('<p><strong>a<em>b</em>c</strong></p>');
  });
  it('sharing is by position in rank order, so a different outer mark closes everything', () => {
    expect(run(t('a', mark('italic')), t('b', mark('bold'), mark('italic')))).toBe('<p><em>a</em><strong><em>b</em></strong></p>');
  });
  it('links with equal attrs share an anchor and different hrefs do not', () => {
    expect(run(t('a', lnk('/a')), t('b', lnk('/a')), t('c', lnk('/b')))).toBe('<p><a href="/a">ab</a><a href="/b">c</a></p>');
  });
  it('marked hardBreak leaves share the open mark', () => {
    expect(run(t('a', lnk('/a')), { type: 'hardBreak', marks: [lnk('/a')] }, t('b', lnk('/a')))).toBe('<p><a href="/a">a<br>b</a></p>');
  });
  it('the stack resets at a block boundary', () => {
    const d = doc(p(t('a', mark('bold'))), p(t('b', mark('bold'))));
    expect(renderToHtml(d, { preset: full })).toBe('<p><strong>a</strong></p><p><strong>b</strong></p>');
  });
  it('a rejected link loses its anchor but its other marks still merge with neighbours', () => {
    expect(run(t('a', mark('bold')), t('b', lnk('javascript:x'), mark('bold')))).toBe('<p><strong>ab</strong></p>');
  });
  it('marks outside the preset are dropped', () => {
    expect(renderToHtml(doc(p(t('x', mark('code'), mark('bold')))), { preset: presets.legal })).toBe('<p><strong>x</strong></p>');
  });
  it('an empty text node renders nothing and does not split marks', () => {
    expect(run(t('a', mark('bold')), t(''), t('b', mark('bold')))).toBe('<p><strong>ab</strong></p>');
  });
});

describe('structure', () => {
  const article = presets.article;
  const tbl = doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [p(text('H'))] }, { type: 'tableCell', content: [p(text('Rs 1,000'))] }] }] });
  it('wraps tables in a labelled scroll region', () => {
    expect(renderToHtml(tbl, { preset: article })).toBe(
      '<section data-rte-table-scroll aria-label="Table" tabindex="0"><table><tbody><tr><th><p>H</p></th><td><p>Rs 1,000</p></td></tr></tbody></table></section>',
    );
  });
  it('takes the label and class from options', () => {
    const html = renderToHtml(tbl, { preset: article, labels: { tableRegion: 'Data' }, classNames: { tableScroll: 'scroll', root: 'body' } });
    expect(html).toContain('<div class="body" data-rte-content>');
    expect(html).toContain('aria-label="Data" tabindex="0" class="scroll"');
  });
  it('marks numeric cells through the host predicate', () => {
    expect(renderToHtml(tbl, { preset: article, isNumericCell: (s) => /^Rs/.test(s) })).toContain('<td data-numeric="true">');
  });
  it('images get lazy loading and an empty alt when none is stored', () => {
    expect(renderToHtml(doc({ type: 'image', attrs: { src: 'a.png', title: 'T' } }), { preset: full })).toBe('<img src="a.png" alt="" title="T" loading="lazy" decoding="async">');
  });
  it('renders br and hr without closing tags', () => {
    expect(renderToHtml(doc(p(text('a'), { type: 'hardBreak' }), { type: 'horizontalRule' }), { preset: full })).toBe('<p>a<br></p><hr>');
  });
  it('nested nodes outside the preset do not appear', () => {
    expect(renderToHtml(doc({ type: 'heading', attrs: { level: 2 }, content: [text('h')] }), { preset: presets.legal })).toBe('h');
  });
});
