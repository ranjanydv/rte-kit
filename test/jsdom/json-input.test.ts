import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Format, NotifyEvent } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import type { RteNode } from '../../src/schema/types';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<Format>[] = [];
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  // TipTap's own JSON path would warn "Invalid content" and load a blank document.
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

const text = (t: string, ...marks: { type: string }[]): RteNode => ({ type: 'text', text: t, ...(marks.length && { marks }) });
const para = (...c: RteNode[]): RteNode => ({ type: 'paragraph', content: c });
const docOf = (...c: RteNode[]): RteNode => ({ type: 'doc', content: c });
const A = docOf(para(text('stored')));

const CALLOUT = docOf({ type: 'callout', content: [para(text('kept'))] });
const DUP_BOLD = docOf(para(text('b', { type: 'bold' }, { type: 'bold' })));
const NESTED = docOf({ type: 'paragraph', content: [para(text('inner'))] });
const KEPT = docOf(para(text('kept')));
const ONE_BOLD = docOf(para(text('b', { type: 'bold' })));

const setup = (format: Format, value?: RteNode) => {
  const notify = vi.fn<(e: NotifyEvent) => void>();
  const onChange = vi.fn();
  const m = mount({ preset: presets.full, format, ...(value && { value }), notify, onChange } as never);
  mounted.push(m as unknown as Mounted<Format>);
  const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
  return { ...m, notify, onChange, dispatch, codes: () => notify.mock.calls.map((c) => c[0].code) };
};

describe.each(['html', 'json'] as const)('JSON input through setValue (%s format)', (format) => {
  it('an unknown node type keeps its paragraph with one invalid-content and no emit; a repeat is a no-op', () => {
    const { instance, codes, dispatch, onChange } = setup(format, A);
    instance.setValue(CALLOUT);
    expect(instance.editor.getJSON()).toEqual(KEPT);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(codes()).toEqual(['invalid-content']);
    instance.setValue(CALLOUT);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(codes()).toEqual(['invalid-content']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a duplicate bold mark loads as one bold with one notify', () => {
    const { instance, codes, onChange, dispatch } = setup(format, A);
    instance.setValue(DUP_BOLD);
    expect(instance.editor.getJSON()).toEqual(ONE_BOLD);
    expect(codes()).toEqual(['invalid-content']);
    instance.setValue(DUP_BOLD);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a paragraph in a paragraph changes nothing, notifies once, and the next keystroke emits A plus the key', () => {
    const { instance, codes, dispatch, onChange } = setup(format, A);
    instance.setValue(NESTED);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(instance.editor.getJSON()).toEqual(A);
    expect(codes()).toEqual(['invalid-content']);
    typeText(instance.editor, 'z');
    expect(onChange).toHaveBeenCalledTimes(1);
    const emitted = onChange.mock.lastCall![0] as unknown;
    expect(emitted).toEqual(format === 'json' ? docOf(para(text('storedz'))) : '<p>storedz</p>');
  });
});

describe.each(['html', 'json'] as const)('JSON input as the initial value (%s format)', (format) => {
  it('an unknown node type mounts the rest, notifies once and does not emit', () => {
    const { instance, codes, onChange } = setup(format, CALLOUT);
    expect(instance.editor.getJSON()).toEqual(KEPT);
    expect(codes()).toEqual(['invalid-content']);
    expect(instance.editor.isEditable).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a duplicate bold mark mounts as one bold with one notify', () => {
    const { instance, codes, onChange } = setup(format, DUP_BOLD);
    expect(instance.editor.getJSON()).toEqual(ONE_BOLD);
    expect(codes()).toEqual(['invalid-content']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a paragraph in a paragraph mounts empty and read-only, holds setEditable(true), throws from getValue and recovers on a valid setValue', () => {
    const { instance, root, codes, onChange, ctx } = setup(format, NESTED);
    expect(ctx.toolbar!.el.inert).toBe(true);
    expect(instance.editor.getJSON()).toEqual(docOf({ type: 'paragraph' }));
    expect(instance.isEmpty()).toBe(true);
    expect(instance.editor.isEditable).toBe(false);
    expect(root.hasAttribute('data-rte-disabled')).toBe(true);
    expect(codes()).toEqual(['invalid-content']);
    expect(() => instance.getValue()).toThrow();
    instance.setEditable(true);
    expect(instance.editor.isEditable).toBe(false);
    expect(root.querySelector('[role=textbox]')!.getAttribute('contenteditable')).toBe('false');
    expect(onChange).not.toHaveBeenCalled();

    instance.setValue(A);
    expect(instance.editor.getJSON()).toEqual(A);
    expect(instance.editor.isEditable).toBe(true);
    expect(root.hasAttribute('data-rte-disabled')).toBe(false);
    // Recovery tells the toolbar and menus too, not only the editor.
    expect(ctx.toolbar!.el.inert).toBe(false);
    expect(instance.getValue()).toEqual(format === 'json' ? A : '<p>stored</p>');
    expect(onChange).not.toHaveBeenCalled();
    expect(codes()).toEqual(['invalid-content']);
  });

  it('a failed load while the host wants it read-only stays read-only after recovery', () => {
    const { instance } = setup(format, NESTED);
    instance.setEditable(false);
    instance.setValue(A);
    expect(instance.editor.isEditable).toBe(false);
  });

  // The empty document serializes the same as the one a failed load leaves behind, so the compare must not skip it.
  it.each([['an empty string', ''], ['an empty JSON document', docOf({ type: 'paragraph' })]] as const)(
    'recovers from a failed load on %s',
    (_name, empty) => {
      const { instance, root, ctx } = setup(format, NESTED);
      expect(() => instance.getValue()).toThrow();
      instance.setValue(empty);
      expect(() => instance.getValue()).not.toThrow();
      expect(instance.editor.isEditable).toBe(true);
      expect(root.hasAttribute('data-rte-disabled')).toBe(false);
      expect(ctx.toolbar!.el.inert).toBe(false);
    },
  );

  it('a second failed setValue while the load error holds notifies again and keeps the error', () => {
    const { instance, codes } = setup(format, NESTED);
    instance.setValue(NESTED);
    expect(codes()).toEqual(['invalid-content', 'invalid-content']);
    expect(() => instance.getValue()).toThrow();
  });
});

// The shared value rules (PLAN §7.1) apply to the editor's JSON input, not only in the renderer.
describe.each(['html', 'json'] as const)('JSON value rules (%s format)', (format) => {
  const HEADING_9 = docOf({ type: 'heading', attrs: { level: 9 }, content: [text('h')] });
  const BAD_SIZE = docOf({ type: 'image', attrs: { src: 'a.png', width: 'javascript:x', height: -4 } });
  const GOOD_SIZE = docOf({ type: 'image', attrs: { src: 'a.png', width: 120, height: '80' } });
  const imageAttrs = (e: { state: { doc: { descendants(f: (n: { type: { name: string }; attrs: Record<string, unknown> }) => void): void } } }) => {
    const out: Record<string, unknown>[] = [];
    e.state.doc.descendants((n) => void (n.type.name === 'image' && out.push(n.attrs)));
    return out;
  };

  it('an out-of-range heading level resets to the default with one invalid-content, as initial value and setValue', () => {
    const initial = setup(format, HEADING_9);
    expect(initial.instance.editor.state.doc.firstChild!.attrs.level).toBe(1);
    expect(initial.codes()).toEqual(['invalid-content']);
    const later = setup(format, A);
    later.instance.setValue(HEADING_9);
    expect(later.instance.editor.state.doc.firstChild!.attrs.level).toBe(1);
    expect(later.codes()).toEqual(['invalid-content']);
  });

  it('a non-numeric or non-positive image size resets to null with one invalid-content, as initial value and setValue', () => {
    const initial = setup(format, BAD_SIZE);
    expect(imageAttrs(initial.instance.editor)).toEqual([expect.objectContaining({ width: null, height: null })]);
    expect(initial.codes()).toEqual(['invalid-content']);
    const later = setup(format, A);
    later.instance.setValue(BAD_SIZE);
    expect(imageAttrs(later.instance.editor)).toEqual([expect.objectContaining({ width: null, height: null })]);
    expect(later.codes()).toEqual(['invalid-content']);
  });

  it('positive control: a valid level and image size load untouched and silent', () => {
    const m = setup(format, GOOD_SIZE);
    expect(imageAttrs(m.instance.editor)).toEqual([expect.objectContaining({ width: 120, height: '80' })]);
    expect(m.codes()).toEqual([]);
    const h = setup(format, docOf({ type: 'heading', attrs: { level: 6 }, content: [text('h')] }));
    expect(h.instance.editor.state.doc.firstChild!.attrs.level).toBe(6);
    expect(h.codes()).toEqual([]);
  });
});
