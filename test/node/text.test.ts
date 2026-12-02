import { describe, expect, it } from 'vitest';
import { escapeHtml, hasVisibleText, plainTextToHtml, visibleTextLength } from '../../src/editor/text';

// The admin implementation (bullhouse-admin components/editor/content.ts), kept verbatim as the oracle.
const MARKUP_TAG = /<[^>]*>/g;
const INVISIBLE_TEXT = /&nbsp;|&#160;|\u00a0|\s/g;
const ENTITY_TEXT: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const admin = {
  hasVisibleText: (html: string | null | undefined) => (html ? html.replace(MARKUP_TAG, '').replace(INVISIBLE_TEXT, '').length > 0 : false),
  visibleTextLength: (html: string | null | undefined) =>
    html ? html.replace(MARKUP_TAG, '').replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITY_TEXT[m] ?? m).trim().length : 0,
};

const SAMPLES: (string | null | undefined)[] = [
  undefined, null, '', '<p></p>', '<p>&nbsp;</p>', '<p>&nbsp; &#160;\u00a0</p><ul><li><p></p></li></ul>', '<p><br></p>', '<p>a</p>',
  '<ul><li><p>x</p></li></ul>', '<p>&amp;</p>', '<p>&amp;nbsp;</p>', '<p>&lt;b&gt;</p>', '<p>a &quot;q&quot; &#39;s&#39;</p>', '  <p> x </p>  ',
  '<p>\u00a0 x </p>', '<p>&nbsp;x&nbsp;</p>', '<img src="a.png">', '<p>5 &gt; 3 &amp;&amp; 2 &lt; 4</p>', '<p>a<br>b</p>', 'plain text', '<p>tab\there</p>',
  '<p>&#160;</p>', '<p>&amp;amp;</p>', '<p title="a>b">x</p>',
];

describe('hasVisibleText and visibleTextLength match the admin behaviour', () => {
  it.each(SAMPLES)('%j', (html) => {
    expect(hasVisibleText(html)).toBe(admin.hasVisibleText(html));
    expect(visibleTextLength(html)).toBe(admin.visibleTextLength(html));
  });

  it.each([
    [undefined, false, 0],
    ['', false, 0],
    ['<p></p>', false, 0],
    ['<p>&nbsp;</p>', false, 0],
    // visibleTextLength decodes six named entities only, so a numeric &#160; counts as its six characters (admin behaviour)
    ['<p>&nbsp; &#160;\u00a0</p><ul><li><p></p></li></ul>', false, 6],
    ['<p><br></p>', false, 0],
    ['<p>a</p>', true, 1],
    ['<p>&amp;</p>', true, 1],
    ['<p>&lt;b&gt;</p>', true, 3],
    ['<p>&nbsp;ab&nbsp;</p>', true, 2],
    ['<p>a &quot;q&quot;</p>', true, 5],
  ])('%j gives visible %s and length %i', (html, visible, length) => {
    expect(hasVisibleText(html)).toBe(visible);
    expect(visibleTextLength(html)).toBe(length);
  });
});

describe('escapeHtml', () => {
  it('escapes all five significant characters', () => {
    expect(escapeHtml(`<b>"Tom" & 'Jerry'</b>`)).toBe('&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;');
  });
  it('passes plain text through untouched', () => expect(escapeHtml('hello world')).toBe('hello world'));
  it('escapes an ampersand once', () => expect(escapeHtml('&amp;')).toBe('&amp;amp;'));
});

describe('plainTextToHtml', () => {
  it.each([
    ['first\n\nsecond', '<p>first</p><p>second</p>'],
    ['line one\nline two', '<p>line one<br>line two</p>'],
    ['  a  \n\n\n\n  b  ', '<p>a</p><p>b</p>'],
    ['a <script> b', '<p>a &lt;script&gt; b</p>'],
    ['  \n\n  ', ''],
    ['Contact <ramesh@bullhouse.com>\nJoin now', '<p>Contact &lt;ramesh@bullhouse.com&gt;<br>Join now</p>'],
    ['', ''],
  ])('%j', (input, html) => expect(plainTextToHtml(input)).toBe(html));
});
