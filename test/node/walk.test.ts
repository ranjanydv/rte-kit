import { describe, expect, it } from 'vitest';
import { presets, renderToHtml, renderWith, type CellProps, type Preset, type RteNode } from '../../src/renderer';
import { htmlEmit } from '../../src/renderer/html';
import { hasNode } from '../../src/schema/presets';
import { doc, p, text } from '../fixtures/docs';

describe('cell props', () => {
  it('a null align from the editor reaches an Emit as undefined', () => {
    const seen: CellProps[] = [];
    const emit = { ...htmlEmit(), cell: (_tag: 'td' | 'th', a: CellProps) => (seen.push(a), '') };
    const cell = (align: unknown) => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, align }, content: [p()] });
    const d = doc({ type: 'table', content: [{ type: 'tableRow', content: [cell(null), cell('center'), cell('justify')] }] });
    renderWith(d, { preset: presets.article }, emit);
    expect(seen.map((a) => a.align)).toEqual([undefined, 'center', undefined]);
  });
});

describe('node overrides', () => {
  it('an override entry set to undefined leaves the default rendering', () => {
    expect(renderToHtml(doc(p(text('x'))), { preset: presets.full, nodeOverrides: { paragraph: undefined } })).toBe('<p>x</p>');
  });
  it('a type named __proto__ can be overridden', () => {
    const nodeOverrides = Object.fromEntries([['__proto__', (_n: RteNode, kids: string) => `[${kids}]`]]);
    expect(Object.hasOwn(nodeOverrides, '__proto__')).toBe(true);
    expect(renderToHtml(doc({ type: '__proto__', content: [p(text('x'))] }), { preset: presets.full, nodeOverrides })).toBe('[<p>x</p>]');
  });
  it.each(['image', 'horizontalRule', 'hardBreak'])('a %s override receives no children', (type) => {
    let seen: string | undefined;
    const d = doc(p({ type, attrs: { src: 'a.png' }, content: [p(text('leak'))] }));
    renderToHtml(d, { preset: presets.full, nodeOverrides: { [type]: (_n, kids) => ((seen = kids), '') } });
    expect(seen).toBe('');
  });
});

describe('renderWith overrides', () => {
  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])('a node type %s is not an Object.prototype override', (type) => {
    const d = doc({ type, content: [p(text('x'))] });
    expect(renderWith(d, { preset: presets.full, overrides: {} }, htmlEmit()).join('')).toBe('<p>x</p>');
  });
});

describe('presets with one list type', () => {
  const only = (nodes: Preset['nodes']): Preset => ({ ...presets.legal, name: 'one-list', nodes });
  const item = { type: 'listItem', content: [p(text('i'))] };
  it('orderedList alone keeps its list items', () => {
    const preset = only({ orderedList: true, hardBreak: true });
    expect(hasNode(preset, 'listItem')).toBe(true);
    expect(renderToHtml(doc({ type: 'orderedList', content: [item] }), { preset })).toBe('<ol><li><p>i</p></li></ol>');
  });
  it('bulletList alone keeps its list items', () => {
    const preset = only({ bulletList: true, hardBreak: true });
    expect(hasNode(preset, 'listItem')).toBe(true);
    expect(renderToHtml(doc({ type: 'bulletList', content: [item] }), { preset })).toBe('<ul><li><p>i</p></li></ul>');
  });
  it('neither list type has no list items', () => {
    expect(hasNode(only({ hardBreak: true }), 'listItem')).toBe(false);
  });
});

describe('content that is not a document', () => {
  it.each([[null], [undefined], ['{"type":"doc"}'], [42]])('%j throws a TypeError that says what to pass', (v) => {
    expect(() => renderToHtml(v as never, { preset: presets.full })).toThrow(new TypeError('rte: content must be a document or Prepared'));
  });
});
