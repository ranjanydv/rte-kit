import { undoDepth } from '@tiptap/pm/history';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Format, NotifyEvent } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import type { RteNode } from '../../src/schema/types';
import { cases } from '../fixtures/docs';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<Format>[] = [];
const make = <F extends Format = 'html'>(opts: Parameters<typeof mount<F>>[0]) => {
  const m = mount<F>(opts);
  mounted.push(m as unknown as Mounted<Format>);
  return m;
};
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  warn.mockRestore();
});

const para = (t: string): RteNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const docOf = (...c: RteNode[]): RteNode => ({ type: 'doc', content: c });
const A = docOf(para('stored'));
const codes = (n: ReturnType<typeof vi.fn<(e: NotifyEvent) => void>>) => n.mock.calls.map((c) => c[0].code);
const spies = <F extends Format>(format: F, value?: string | RteNode) => {
  const notify = vi.fn<(e: NotifyEvent) => void>();
  const onChange = vi.fn();
  const m = make<F>({ preset: presets.full, format, ...(value !== undefined && { value }), notify, onChange } as never);
  const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
  return { ...m, notify, onChange, dispatch };
};

// Each unsafe stored value as JSON and as HTML. The HTML parse rules drop a //host link and a data: image silently.
const UNSAFE = [
  {
    name: '//host link',
    json: docOf({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: '//evil.test' } }] }] }),
    html: '<p><a href="//evil.test">x</a></p>',
    htmlNotifies: [] as string[],
  },
  {
    name: 'data: image without dataUrls',
    json: docOf(para('x'), { type: 'image', attrs: { src: 'data:image/png;base64,AAAA' } }),
    html: '<p>x</p><img src="data:image/png;base64,AAAA">',
    htmlNotifies: [],
  },
  {
    name: '.. key',
    json: docOf(para('x'), { type: 'image', attrs: { src: '..' } }),
    html: '<p>x</p><img src="..">',
    htmlNotifies: ['unsafe-url'],
  },
];

describe.each(['html', 'json'] as const)('settling (%s editor)', (format) => {
  describe.each(UNSAFE)('$name', ({ json, html, htmlNotifies }) => {
    it.each([
      ['JSON', json, ['unsafe-url']],
      ['HTML', html, htmlNotifies],
    ] as const)('as %s: the first call replaces, the second is a no-op', (_kind, value, expected) => {
      const { instance, notify, dispatch, onChange } = spies(format, A);
      instance.setValue(value as string | RteNode);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(codes(notify)).toEqual(expected);
      instance.setValue(value as string | RteNode);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(codes(notify)).toEqual(expected);
      expect(onChange).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it("setValue('<p></p>') on an empty editor, twice, dispatches and notifies nothing", () => {
    const { instance, notify, dispatch } = spies(format);
    instance.setValue('<p></p>');
    instance.setValue('<p></p>');
    expect(dispatch).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('emit A, setValue(B), setValue(A) ends with A and the replaces add no undo step', () => {
    const { instance, onChange } = spies(format);
    typeText(instance.editor, 'ab');
    const a = instance.getValue();
    expect(onChange).toHaveBeenLastCalledWith(a, instance);
    const emitted = onChange.mock.calls.length;
    const depth = undoDepth(instance.editor.state);
    instance.setValue(format === 'json' ? docOf(para('other')) : '<p>other</p>');
    expect(instance.editor.getJSON()).toEqual(docOf(para('other')));
    instance.setValue(a as string | RteNode);
    expect(instance.getValue()).toEqual(a);
    expect(instance.editor.getJSON()).toEqual(docOf(para('ab')));
    expect(onChange).toHaveBeenCalledTimes(emitted);
    expect(undoDepth(instance.editor.state)).toBe(depth);
  });

  it('no emit on mount, on setEditable, or on a replace (B2)', () => {
    const onChange = vi.fn();
    const update = vi.fn();
    const m = make({ preset: presets.full, format, value: format === 'json' ? A : '<p>stored</p>', editable: false, onChange } as never);
    m.instance.editor.on('update', update);
    m.instance.setEditable(true);
    m.instance.setEditable(false);
    m.instance.setEditable(true);
    m.instance.setValue(format === 'json' ? docOf(para('later')) : '<p>later</p>');
    expect(update).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    typeText(m.instance.editor, '!');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('own output round-trips with no notify (prune counter)', () => {
  describe.each(cases)('$name', ({ preset, doc }) => {
    it.each(['html', 'json'] as const)('%s format: setValue(getJSON()) and a fresh createEditor', (format) => {
      const notify = vi.fn<(e: NotifyEvent) => void>();
      const first = make({ preset, format, value: doc, notify } as never);
      const out = first.instance.editor.getJSON() as RteNode;
      expect(out).toEqual(doc);
      const dispatch = vi.spyOn(first.instance.editor.view, 'dispatch');
      first.instance.setValue(out);
      expect(dispatch).not.toHaveBeenCalled();
      const second = make({ preset, format, value: out, notify } as never);
      expect(second.instance.editor.getJSON()).toEqual(out);
      expect(notify).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it('attributes the schema does not define count only when they carry a value', () => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const { instance } = spies('json');
    instance.setOptions({ notify });
    instance.setValue(docOf({ type: 'paragraph', attrs: { textAlign: null, class: null, indent: 0 }, content: [{ type: 'text', text: 'k' }] }));
    expect(instance.getValue()).toEqual(docOf(para('k')));
    // null passes silently, and 0 is a real value that is dropped: one notice for the whole load
    expect(codes(notify)).toEqual(['invalid-content']);
  });

  it('attributes the schema does not define and that are null load without any notice', () => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const { instance } = spies('json');
    instance.setOptions({ notify });
    instance.setValue(docOf({ type: 'paragraph', attrs: { foreign: null, other: undefined }, content: [{ type: 'text', text: 'k' }] }));
    expect(instance.getValue()).toEqual(docOf(para('k')));
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('attributes', () => {
  it('keeps link.class, and drops style, onclick and a heading id with one notify', () => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const { instance } = spies('json');
    instance.setOptions({ notify });
    const link = { type: 'link', attrs: { href: 'https://example.com/', target: '_blank', rel: 'noopener', class: 'x', title: null } };
    instance.setValue(docOf({ type: 'paragraph', content: [{ type: 'text', text: 'l', marks: [link] }] }));
    expect(notify).not.toHaveBeenCalled();
    expect(instance.editor.getJSON().content![0]!.content![0]!.marks![0]!.attrs!.class).toBe('x');

    instance.setValue(
      docOf(
        { type: 'paragraph', attrs: { style: 'color:red', onclick: 'x()' }, content: [{ type: 'text', text: 'p' }] },
        { type: 'heading', attrs: { level: 2, id: 'evil' }, content: [{ type: 'text', text: 'h' }] },
      ),
    );
    expect(codes(notify)).toEqual(['invalid-content']);
    expect(instance.getValue()).toEqual(docOf(para('p'), { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'h' }] }));
  });
});

describe('empty output (B32)', () => {
  it('format json emits JSON for an empty document', () => {
    const { instance, onChange } = spies('json', docOf(para('a')));
    instance.editor.commands.setTextSelection({ from: 1, to: 2 });
    instance.editor.commands.deleteSelection();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.lastCall![0]).toEqual(docOf({ type: 'paragraph' }));
    expect(instance.getValue()).toEqual(docOf({ type: 'paragraph' }));
  });

  it('format html emits an empty string, also for a document of only empty table cells', () => {
    const onChange = vi.fn();
    const { instance } = make({ preset: presets.article, onChange, value: '<p>text</p>' });
    expect(instance.editor.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: false })).toBe(true);
    const { state, view } = instance.editor;
    view.dispatch(state.tr.delete(0, state.doc.firstChild!.nodeSize));
    expect(instance.editor.getHTML()).toMatch(/^<table/);
    expect(instance.isEmpty()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.lastCall![0]).toBe('');
    expect(instance.getValue()).toBe('');
  });
});

describe('live options and DOM', () => {
  it('setOptions({onChange}) swaps the callback (B11)', () => {
    const one = vi.fn();
    const two = vi.fn();
    const { instance } = make({ preset: presets.full, onChange: one });
    typeText(instance.editor, 'a');
    instance.setOptions({ onChange: two });
    typeText(instance.editor, 'b');
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(1);
    expect(two.mock.lastCall![0]).toBe('<p>ab</p>');
  });

  it('setOptions swaps notify, onBlur and onModEnter live (B11)', () => {
    const first = { notify: vi.fn(), onBlur: vi.fn(), onModEnter: vi.fn() };
    const second = { notify: vi.fn(), onBlur: vi.fn(), onModEnter: vi.fn() };
    const { instance, root } = make({ preset: presets.full, ...first });
    instance.setOptions(second);
    root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    instance.editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    instance.setValue(docOf({ type: 'callout', content: [para('kept')] }));
    expect(second.onBlur).toHaveBeenCalledTimes(1);
    expect(second.onModEnter).toHaveBeenCalledTimes(1);
    expect(second.notify).toHaveBeenCalledTimes(1);
    for (const f of Object.values(first)) expect(f).not.toHaveBeenCalled();
  });

  it('one replace that removed both an unsafe link and an unknown node notifies once for each', () => {
    const { instance, notify } = spies('json', A);
    const link = { type: 'link', attrs: { href: '//evil.test' } };
    instance.setValue(
      docOf({ type: 'callout', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [link] }] }] }),
    );
    expect(codes(notify).sort()).toEqual(['invalid-content', 'unsafe-url']);
  });

  it('attributes land on the textbox (B20)', () => {
    const attributes = { id: 'body-field', 'aria-labelledby': 'lbl', 'aria-describedby': 'hint', 'aria-invalid': 'true', 'aria-required': 'true' };
    const { root } = make({ preset: presets.full, attributes });
    const box = root.querySelector('[role=textbox]')!;
    for (const [k, v] of Object.entries(attributes)) expect(box.getAttribute(k)).toBe(v);
    expect(box.getAttribute('aria-multiline')).toBe('true');
  });

  it('attributes changed through setOptions reach the textbox, and the id stays', () => {
    const { instance, root } = make({ preset: presets.full, attributes: { id: 'body-field', 'aria-invalid': 'false' } });
    const box = () => root.querySelector('[role=textbox]')!;
    instance.setOptions({ attributes: { id: 'other', 'aria-invalid': 'true', 'aria-describedby': 'hint' } });
    expect([box().getAttribute('aria-invalid'), box().getAttribute('aria-describedby'), box().id]).toEqual(['true', 'hint', 'body-field']);
    instance.setOptions({ attributes: undefined });
    expect([box().hasAttribute('aria-invalid'), box().hasAttribute('aria-describedby'), box().id]).toEqual([false, false, 'body-field']);
  });

  it('a placeholder change through setOptions re-renders the decoration and aria-placeholder', () => {
    const { instance, root } = make({ preset: presets.full, placeholder: 'one' });
    const box = () => root.querySelector('.ProseMirror')!;
    const shown = () => box().querySelector('[data-placeholder]')?.getAttribute('data-placeholder');
    expect([box().getAttribute('aria-placeholder'), shown()]).toEqual(['one', 'one']);
    instance.setOptions({ placeholder: 'two' });
    expect([box().getAttribute('aria-placeholder'), shown()]).toEqual(['two', 'two']);
    instance.setOptions({ placeholder: undefined });
    expect(box().hasAttribute('aria-placeholder')).toBe(false);
    expect(shown() ?? '').toBe('');
  });

  it('createEditor adds no <style> element to the document (injectCSS false)', () => {
    const before = document.querySelectorAll('style').length;
    const { root } = make({ preset: presets.full, value: '<p>x</p>' });
    expect(document.querySelectorAll('style').length).toBe(before);
    expect(root.querySelector('style')).toBeNull();
  });
});
