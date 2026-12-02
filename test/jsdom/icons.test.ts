import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { IconKey } from '../../src/editor/contracts';
import { buildIcon, iconFrom } from '../../src/editor/icons';

const KEYS: IconKey[] = [
  'bold', 'italic', 'underline', 'strike', 'code', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'link',
  'unlink', 'image', 'table', 'rowAddBefore', 'rowAddAfter', 'rowDelete', 'colAddBefore', 'colAddAfter', 'colDelete',
  'mergeCells', 'splitCell', 'headerRow', 'tableDelete', 'clearFormatting', 'undo', 'redo', 'fullscreen',
  'exitFullscreen', 'remove', 'cancel',
];
const SVG_NS = 'http://www.w3.org/2000/svg';
// Chrome keeps the partial <svg> as the root and puts the error inside it.
const PARSER_ERROR_CHILD = '<svg xmlns="http://www.w3.org/2000/svg"><parsererror xmlns="http://www.w3.org/1999/xhtml">bad</parsererror></svg>';
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/></svg>';

// Path data is commands and numbers only: a draw error shows up as an unknown letter or a dangling number.
const PATH_SYNTAX = /^(?:[MmLlHhVvCcSsQqTtAaZz]|-?\d*\.?\d+|[\s,])+$/;

describe('icons: built-in set', () => {
  it('covers all 30 keys with distinct, well-formed path data', () => {
    expect(KEYS).toHaveLength(30);
    const seen = new Map<string, IconKey>();
    for (const key of KEYS) {
      const d = buildIcon(key).querySelector('path')!.getAttribute('d')!;
      expect(d, key).toMatch(PATH_SYNTAX);
      expect(d.startsWith('M'), key).toBe(true);
      expect(seen.get(d), `${key} duplicates ${seen.get(d)}`).toBeUndefined();
      seen.set(d, key);
    }
  });

  it('the syntax check rejects a bad path (positive control)', () => {
    expect(PATH_SYNTAX.test('M4 4l16 16')).toBe(true);
    expect(PATH_SYNTAX.test('M4 4 oops')).toBe(false);
    expect(PATH_SYNTAX.test('')).toBe(false);
  });

  it('builds a 24px stroke icon in the SVG namespace, hidden from assistive technology', () => {
    for (const key of KEYS) {
      const span = buildIcon(key);
      expect(span.tagName).toBe('SPAN');
      expect(span.dataset.rteIcon).toBe(key);
      expect(span.getAttribute('aria-hidden')).toBe('true');
      const svg = span.firstElementChild!;
      expect(svg.namespaceURI).toBe(SVG_NS);
      expect(svg.localName).toBe('svg');
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg.getAttribute('fill')).toBe('none');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
      expect(svg.children).toHaveLength(1);
      expect(svg.firstElementChild!.namespaceURI).toBe(SVG_NS);
    }
  });

  it('returns a fresh node on every call', () => {
    expect(buildIcon('bold')).not.toBe(buildIcon('bold'));
  });
});

describe('icons: overrides', () => {
  it('a string is parsed as an SVG document', () => {
    const span = buildIcon('bold', GOOD);
    expect(span.dataset.rteIcon).toBe('bold');
    const svg = span.firstElementChild!;
    expect(svg.namespaceURI).toBe(SVG_NS);
    expect(svg.querySelector('circle')).not.toBeNull();
  });

  it('a bad string throws a TypeError that names the key', () => {
    for (const bad of ['<div>x</div>', '<svg><path></svg>', 'not xml at all', '', '<html xmlns="http://www.w3.org/1999/xhtml"/>', PARSER_ERROR_CHILD]) {
      expect(() => buildIcon('italic', bad), JSON.stringify(bad)).toThrow(TypeError);
      expect(() => buildIcon('italic', bad), JSON.stringify(bad)).toThrow(/italic/);
    }
  });

  it('an <svg> root outside the SVG namespace is rejected, because it would render nothing', () => {
    const noNs = '<svg viewBox="0 0 24 24"><path d="M0 0"/></svg>';
    expect(() => iconFrom(noNs, 'bold')).toThrow(TypeError);
    expect(iconFrom(noNs.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')).localName).toBe('svg');
  });

  it('iconFrom rejects a bad string on its own', () => {
    expect(() => iconFrom('<div/>')).toThrow(TypeError);
    expect(iconFrom(GOOD).localName).toBe('svg');
  });

  it('an Element that already has a parent is cloned, so the same icon can sit in the toolbar and the bubble', () => {
    const el = new DOMParser().parseFromString(GOOD, 'image/svg+xml').documentElement;
    const a = buildIcon('link', el);
    const b = buildIcon('link', el);
    expect(a.firstElementChild).not.toBe(b.firstElementChild);
    expect(b.firstElementChild).not.toBe(el);
    expect(a.firstElementChild!.outerHTML).toBe(b.firstElementChild!.outerHTML);
    b.firstElementChild!.setAttribute('data-x', '1');
    expect(el.hasAttribute('data-x')).toBe(false);
    expect(a.firstElementChild!.hasAttribute('data-x')).toBe(false);
  });

  it('a detached Element is used as is the first time, and cloned once it sits in an icon', () => {
    const el = document.createElementNS(SVG_NS, 'svg');
    const first = buildIcon('link', el);
    expect(first.firstElementChild).toBe(el);
    const second = buildIcon('link', el);
    expect(second.firstElementChild).not.toBe(el);
    // A redraw drops the first span, but the Element still has that span as its parent.
    first.remove();
    expect(buildIcon('link', el).firstElementChild).not.toBe(el);
  });

  it('a fresh function result is used as is, so a host can keep a handle on what it returned', () => {
    const made: Element[] = [];
    const fn = () => {
      const svg = document.createElementNS(SVG_NS, 'svg');
      made.push(svg);
      return svg;
    };
    const span = buildIcon('image', fn);
    expect(span.firstElementChild).toBe(made[0]);
    expect(made[0]!.parentNode).toBe(span);
  });

  it('a function that keeps returning one Element gets it cloned from the second call on', () => {
    const shared = document.createElementNS(SVG_NS, 'svg');
    const fn = () => shared;
    const a = buildIcon('image', fn);
    const b = buildIcon('image', fn);
    expect(a.firstElementChild).toBe(shared);
    expect(b.firstElementChild).not.toBe(shared);
  });

  it('a function is called on every build and must return an Element', () => {
    const fn = vi.fn(() => new DOMParser().parseFromString(GOOD, 'image/svg+xml').documentElement);
    buildIcon('image', fn);
    buildIcon('image', fn);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(() => buildIcon('image', (() => null) as never)).toThrow(/image/);
    expect(() => buildIcon('image', (() => 'x') as never)).toThrow(TypeError);
  });
});

describe('icons: no HTML sink', () => {
  const sink = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/;
  const files = ['icons', 'controls', 'toolbar', 'items', 'labels'].map((n) => `src/editor/${n}.ts`);

  it('the scan finds a planted sink (positive control)', () => {
    expect(sink.test('el.innerHTML = x')).toBe(true);
    expect(sink.test('el.outerHTML')).toBe(true);
    expect(sink.test('el.insertAdjacentHTML("beforeend", x)')).toBe(true);
    expect(sink.test('el.textContent = x')).toBe(false);
  });

  it.each(files)('%s writes no HTML', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src.length).toBeGreaterThan(0);
    expect(sink.test(src)).toBe(false);
  });
});
