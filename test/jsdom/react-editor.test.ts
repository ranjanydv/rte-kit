import { Editor } from '@tiptap/core';
import { DOMSerializer, Node as PMNode } from '@tiptap/pm/model';
import { StrictMode, act, createElement as h, createRef, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { Format, IconInput, NotifyEvent, RteInstance, UploadAdapter, UploadContext, UploadResult } from '../../src/editor/contracts';
import { ctxOf } from '../../src/editor/create';
import { RichTextEditor, useRichTextEditor, type RichTextEditorProps } from '../../src/react';
import { presets } from '../../src/schema/presets';
import type { RteNode } from '../../src/schema/types';
import { file, typeText } from '../helpers/editor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let mounted = false;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mounted = true;
});
afterEach(async () => {
  if (mounted) await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const show = (el: ReactNode) => act(async () => root.render(el));
const unmount = async () => {
  mounted = false;
  await act(async () => root.unmount());
};

type Inst = RteInstance<Format>;
function capture() {
  let current: Inst | null = null;
  const calls: (Inst | null)[] = [];
  const ref = (i: Inst | null) => {
    current = i;
    calls.push(i);
  };
  return { ref, calls, get inst(): Inst { return current!; } };
}
const type = (inst: Inst, s: string) => act(async () => typeText(inst.editor, s));

const para = (t: string): RteNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const docOf = (...c: RteNode[]): RteNode => ({ type: 'doc', content: c });
const full = presets.full;

describe('react editor: value sync (PLAN §6.4)', () => {
  it('host value A -> B -> A ends with A in the document', async () => {
    const cap = capture();
    const onChange = vi.fn();
    const view = (value: string) => h(RichTextEditor, { preset: full, value, onChange, instanceRef: cap.ref });
    await show(view('<p>start</p>'));
    await type(cap.inst, 'x');
    const emitted = onChange.mock.lastCall![0] as string;
    expect(emitted).toBe('<p>startx</p>');
    const setValue = vi.spyOn(cap.inst, 'setValue');
    await show(view(emitted)); // the host echoes what it was given
    expect(setValue).not.toHaveBeenCalled();
    await show(view('<p>other</p>'));
    expect(cap.inst.getValue()).toBe('<p>other</p>');
    await show(view(emitted)); // back to the value that was last emitted
    expect(cap.inst.getValue()).toBe(emitted);
    expect(setValue).toHaveBeenCalledTimes(2);
  });

  it('a reset to the value the host started with applies after the user edited', async () => {
    const cap = capture();
    const onChange = vi.fn();
    const view = (value: string) => h(RichTextEditor, { preset: full, value, onChange, instanceRef: cap.ref });
    await show(view('<p>start</p>'));
    await type(cap.inst, 'x');
    await show(view('<p>start</p>')); // not what was emitted, so the editor must take it back
    expect(cap.inst.getValue()).toBe('<p>start</p>');
  });

  it('a controlled editor with no onChange takes a reset to the same value after the user typed', async () => {
    const cap = capture();
    const view = (value: string) => h(RichTextEditor, { preset: full, value, instanceRef: cap.ref });
    await show(view('<p>start</p>'));
    await type(cap.inst, 'x');
    expect(cap.inst.getValue()).toBe('<p>startx</p>');
    await show(view('<p>start</p>')); // a fresh string equal to the one it began with
    expect(cap.inst.getValue()).toBe('<p>start</p>');
  });

  it('applies a JSON value and skips the echo of an emitted JSON value by identity', async () => {
    const cap = capture();
    const onChange = vi.fn();
    const view = (value: RteNode) => h(RichTextEditor<'json'>, { preset: full, format: 'json', value, onChange, instanceRef: cap.ref });
    await show(view(docOf(para('a'))));
    await type(cap.inst, 'x');
    const emitted = onChange.mock.lastCall![0] as RteNode;
    const setValue = vi.spyOn(cap.inst, 'setValue');
    await show(view(emitted));
    expect(setValue).not.toHaveBeenCalled();
    await show(view(docOf(para('b'))));
    await show(view(emitted));
    expect(cap.inst.getValue()).toEqual(emitted);
  });

  it.each([
    ['//host link as JSON', docOf({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: '//evil.test' } }] }] }), ['unsafe-url']],
    ['.. key as HTML', '<p>x</p><img src="..">', ['unsafe-url']],
  ] as const)('re-rendering with the same unsafe value (%s) replaces and notifies at most once', async (_n, unsafe, codes) => {
    const cap = capture();
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const view = (value: string | RteNode) => h(RichTextEditor, { preset: full, value, notify, instanceRef: cap.ref });
    await show(view('<p>stored</p>'));
    const dispatch = vi.spyOn(cap.inst.editor.view, 'dispatch');
    const setValue = vi.spyOn(cap.inst, 'setValue');
    await show(view(unsafe));
    await show(view(unsafe));
    await show(view(unsafe));
    expect(setValue).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls.map((c) => c[0].code)).toEqual(codes);
  });

  it("'<p></p>' twice on an empty editor dispatches and notifies nothing", async () => {
    const cap = capture();
    const notify = vi.fn();
    const view = (value: string) => h(RichTextEditor, { preset: full, value, notify, instanceRef: cap.ref });
    await show(view(''));
    const dispatch = vi.spyOn(cap.inst.editor.view, 'dispatch');
    await show(view('<p></p>'));
    await show(view('<p></p>'));
    expect(dispatch).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('the same invalid JSON twice notifies invalid-content exactly once', async () => {
    const cap = capture();
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const nested = docOf({ type: 'paragraph', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] });
    const view = (value: RteNode) => h(RichTextEditor<'json'>, { preset: full, format: 'json', value, notify, instanceRef: cap.ref });
    await show(view(docOf(para('ok'))));
    await show(view(nested));
    await show(view(nested));
    await show(view(nested));
    expect(notify.mock.calls.map((c) => c[0].code)).toEqual(['invalid-content']);
    expect(cap.inst.getValue()).toEqual(docOf(para('ok')));
  });

  it('a recreated editor gets the latest value at create and does not re-apply it', async () => {
    const first = capture();
    await show(h(RichTextEditor, { preset: full, value: '<p>one</p>', instanceRef: first.ref }));
    const second = capture();
    const next = { ...full };
    await show(h(RichTextEditor, { preset: next, value: '<p>two</p>', instanceRef: second.ref }));
    expect(second.inst).not.toBe(first.inst);
    expect(second.inst.getValue()).toBe('<p>two</p>');
    const setValue = vi.spyOn(second.inst, 'setValue');
    await show(h(RichTextEditor, { preset: next, value: '<p>two</p>', instanceRef: second.ref }));
    expect(setValue).not.toHaveBeenCalled();
  });

  it('a keystroke that lands right after a commit is not reverted by the value sync', async () => {
    // Outside act, passive effects wait for a later scheduler task. A browser runs pending input before that task, which
    // the microtask queued from a layout effect stands in for.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const cap = capture();
      let armed = false;
      let injected = false;
      const Probe = ({ v }: { v: string }) => {
        useLayoutEffect(() => {
          if (!armed) return;
          armed = false;
          queueMicrotask(() => {
            const ed = cap.inst.editor;
            ed.view.dispatch(ed.state.tr.insertText('Y', ed.state.selection.from));
            injected = true;
          });
        }, [v]);
        return null;
      };
      const App = () => {
        const [v, setV] = useState('<p>abc</p>');
        return h('div', null, h(RichTextEditor, { preset: full, value: v, onChange: (x: unknown) => setV(x as string), instanceRef: cap.ref }), h(Probe, { v }));
      };
      const settle = () => new Promise((r) => setTimeout(r, 50));
      root.render(h(App));
      await settle();
      const ed = cap.inst.editor;
      const setValue = vi.spyOn(cap.inst, 'setValue');
      ed.commands.setTextSelection(2);
      armed = true;
      ed.view.dispatch(ed.state.tr.insertText('X', 2));
      await settle();
      expect(injected).toBe(true);
      expect(setValue).not.toHaveBeenCalled();
      expect(ed.getHTML()).toBe('<p>aXYbc</p>');
      expect(ed.state.selection.from).toBe(4);
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
    }
  });

  it('no emit on mount, and a controlled host with no change never sees onChange', async () => {
    const onChange = vi.fn();
    await show(h(RichTextEditor, { preset: full, value: '<p>x</p>', onChange }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('react editor: lifecycle', () => {
  it('editable toggles through setEditable and never emits', async () => {
    const cap = capture();
    const onChange = vi.fn();
    const view = (editable: boolean) => h(RichTextEditor, { preset: full, value: '<p>x</p>', editable, onChange, instanceRef: cap.ref });
    await show(view(true));
    const setEditable = vi.spyOn(cap.inst, 'setEditable');
    await show(view(false));
    expect(setEditable).toHaveBeenCalledWith(false);
    expect(host.firstElementChild!.hasAttribute('data-rte-disabled')).toBe(true);
    await show(view(false));
    expect(setEditable).toHaveBeenCalledTimes(1);
    await show(view(true));
    expect(host.firstElementChild!.hasAttribute('data-rte-disabled')).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a new preset object destroys and recreates; an unrelated prop does not', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref, placeholder: 'a' }));
    const first = cap.inst;
    const destroy = vi.spyOn(first, 'destroy');
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref, placeholder: 'b', className: 'c', onChange: () => {} }));
    expect(cap.inst).toBe(first);
    expect(destroy).not.toHaveBeenCalled();
    await show(h(RichTextEditor, { preset: { ...full }, instanceRef: cap.ref, placeholder: 'b' }));
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(cap.inst).not.toBe(first);
    expect(host.querySelectorAll('[data-rte-slot=toolbar]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-rte-slot=content]')).toHaveLength(1);
  });

  it('renders only the root element with the class; the editor mounts inside it', async () => {
    await show(h(RichTextEditor, { preset: full, className: 'field' }));
    expect(host.children).toHaveLength(1);
    const rootEl = host.firstElementChild!;
    expect(rootEl.className).toBe('field');
    expect(rootEl.getAttribute('data-rte-slot')).toBe('root');
    expect(rootEl.querySelector('[data-rte-slot=toolbar]')).not.toBeNull();
  });

  it('instanceRef (object) gets the instance, then null on unmount', async () => {
    const ref = createRef<RteInstance<'html'>>();
    await show(h(RichTextEditor, { preset: full, instanceRef: ref }));
    expect(ref.current).not.toBeNull();
    expect(ref.current!.root).toBe(host.firstElementChild);
    await unmount();
    expect(ref.current).toBeNull();
  });

  it('instanceRef (callback) gets the instance, then null on unmount, and the editor is destroyed', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref }));
    const inst = cap.inst;
    const destroy = vi.spyOn(inst, 'destroy');
    expect(cap.calls).toEqual([inst]);
    await unmount();
    expect(cap.calls).toEqual([inst, null]);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('a function instanceRef that returns a cleanup gets the cleanup on unmount and is never called with null', async () => {
    const cleanup = vi.fn();
    const seen: (Inst | null)[] = [];
    const ref = (i: Inst | null) => {
      seen.push(i);
      return cleanup;
    };
    await show(h(RichTextEditor, { preset: full, instanceRef: ref as never }));
    expect(seen).toHaveLength(1);
    expect(cleanup).not.toHaveBeenCalled();
    await unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(seen).not.toContain(null);
  });

  it('a preset change hands instanceRef the old instance as null, then the new one', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref }));
    const first = cap.inst;
    await show(h(RichTextEditor, { preset: { ...full }, instanceRef: cap.ref }));
    expect(cap.calls).toEqual([first, null, cap.inst]);
  });
});

describe('react editor: StrictMode', () => {
  it('double-invoked refs and effects leave one working editor, and unmount leaves none', async () => {
    const cap = capture();
    const onChange = vi.fn();
    await show(h(StrictMode, null, h(RichTextEditor, { preset: full, value: '<p>a</p>', onChange, instanceRef: cap.ref, icons: { bold: h('b', { 'data-sm': '' }) } })));
    expect(host.querySelectorAll('[data-rte-slot=toolbar]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-rte-slot=content]')).toHaveLength(1);
    expect(cap.inst.root).toBe(host.firstElementChild);
    expect(host.querySelector('button[data-rte-item=bold] [data-sm]')).not.toBeNull();
    await type(cap.inst, 'x');
    expect(onChange).toHaveBeenCalledTimes(1);
    await unmount();
    expect(cap.calls.at(-1)).toBeNull();
    expect(document.querySelectorAll('[data-sm]')).toHaveLength(0);
  });
});

describe('react editor: callbacks and live options', () => {
  it('the latest onChange, onBlur and notify are the ones called', async () => {
    const cap = capture();
    const [c1, c2] = [vi.fn(), vi.fn()];
    const [b1, b2] = [vi.fn(), vi.fn()];
    const [n1, n2] = [vi.fn(), vi.fn()];
    const view = (onChange: () => void, onBlur: () => void, notify: () => void, value: string) =>
      h(RichTextEditor, { preset: full, value, onChange, onBlur, notify, instanceRef: cap.ref });
    await show(view(c1, b1, n1, '<p>a</p>'));
    await type(cap.inst, 'x');
    expect(c1).toHaveBeenCalledTimes(1);
    await show(view(c2, b2, n2, '<p>a</p>'));
    await type(cap.inst, 'y');
    expect(c1).toHaveBeenCalledTimes(1);
    expect(c2).toHaveBeenCalledTimes(1);
    await act(async () => cap.inst.root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null })));
    expect(b1).not.toHaveBeenCalled();
    expect(b2).toHaveBeenCalledTimes(1);
    await show(view(c2, b2, n2, '<p>x</p><img src="..">'));
    expect(n1).not.toHaveBeenCalled();
    expect(n2).toHaveBeenCalledTimes(1);
  });

  it('a callback that appears later is called, and one that disappears is not', async () => {
    const cap = capture();
    const onChange = vi.fn();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref }));
    await type(cap.inst, 'a');
    expect(onChange).not.toHaveBeenCalled();
    await show(h(RichTextEditor, { preset: full, onChange, instanceRef: cap.ref }));
    await type(cap.inst, 'b');
    expect(onChange).toHaveBeenCalledTimes(1);
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref }));
    await type(cap.inst, 'c');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  const stableAdapter: UploadAdapter = { upload: async () => ({ src: 'a' }) };
  it('inline callbacks and equal inline objects cause no setOptions (no repainted toolbar, no rebuilt node views)', async () => {
    const cap = capture();
    const view = () =>
      h(RichTextEditor, {
        preset: full,
        instanceRef: cap.ref,
        value: '<p>x</p>',
        onChange: () => {},
        onBlur: () => {},
        notify: () => {},
        resolveSrc: (s: string) => s,
        labels: { bold: 'Strong' },
        upload: { adapter: stableAdapter },
        placeholder: 'Write',
        icons: { bold: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>' },
      });
    await show(view());
    const setOptions = vi.spyOn(cap.inst, 'setOptions');
    await show(view());
    await show(view());
    expect(setOptions).not.toHaveBeenCalled();
  });

  it('removing a key from an inline labels object reaches the editor', async () => {
    const cap = capture();
    const bold = () => host.querySelector('button[data-rte-item=bold]')!.getAttribute('aria-label');
    const italic = () => host.querySelector('button[data-rte-item=italic]')!.getAttribute('aria-label');
    await show(h(RichTextEditor, { preset: full, labels: { bold: 'Strong', italic: 'Slanted' }, instanceRef: cap.ref }));
    expect([bold(), italic()]).toEqual(['Strong', 'Slanted']);
    const setOptions = vi.spyOn(cap.inst, 'setOptions');
    await show(h(RichTextEditor, { preset: full, labels: { bold: 'Strong' }, instanceRef: cap.ref }));
    expect(setOptions).toHaveBeenCalledTimes(1);
    expect(italic()).not.toBe('Slanted');
  });

  it('a changed aria-invalid reaches the textbox, and equal inline attributes cause no setOptions', async () => {
    const cap = capture();
    const box = () => host.querySelector('[role=textbox]')!;
    const view = (invalid: boolean) =>
      h(RichTextEditor, { preset: full, instanceRef: cap.ref, attributes: { 'aria-labelledby': 'lbl', 'aria-invalid': String(invalid) } });
    await show(view(false));
    expect(box().getAttribute('aria-invalid')).toBe('false');
    const setOptions = vi.spyOn(cap.inst, 'setOptions');
    await show(view(false));
    expect(setOptions).not.toHaveBeenCalled();
    await show(view(true));
    expect(box().getAttribute('aria-invalid')).toBe('true');
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref, attributes: { 'aria-labelledby': 'lbl' } }));
    expect(box().hasAttribute('aria-invalid')).toBe(false);
    expect(box().getAttribute('aria-labelledby')).toBe('lbl');
  });

  it('a changed placeholder and labels reach the editor', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, placeholder: 'one', labels: { bold: 'Strong' }, instanceRef: cap.ref }));
    expect(host.querySelector('button[data-rte-item=bold]')!.getAttribute('aria-label')).toBe('Strong');
    await show(h(RichTextEditor, { preset: full, placeholder: 'two', labels: { bold: 'Heavy' }, instanceRef: cap.ref }));
    expect(host.querySelector('button[data-rte-item=bold]')!.getAttribute('aria-label')).toBe('Heavy');
    expect(host.querySelector('[data-rte-content]')!.getAttribute('aria-placeholder')).toBe('two');
  });
});

describe('react editor: useRichTextEditor', () => {
  // jsdom has no object URLs, and the upload placeholder previews the file.
  beforeEach(() => {
    URL.createObjectURL = () => 'blob:rte-test/1';
    URL.revokeObjectURL = () => {};
  });

  it('returns the instance and the pending upload count', async () => {
    const calls: { resolve(r: UploadResult): void }[] = [];
    const adapter: UploadAdapter = {
      upload: (_f: File, _ctx: UploadContext) => new Promise<UploadResult>((resolve) => calls.push({ resolve })),
    };
    let latest!: ReturnType<typeof useRichTextEditor>;
    function Hooked() {
      latest = useRichTextEditor({ preset: full, upload: { adapter } });
      return h('div', null, h('div', { ref: latest.ref, className: 'mine' }), h('output', { 'data-pending': latest.pending }));
    }
    await show(h(Hooked));
    expect(latest.instance).not.toBeNull();
    expect(host.querySelector('output')!.getAttribute('data-pending')).toBe('0');
    expect(host.querySelector('.mine')!.getAttribute('data-rte-slot')).toBe('root');
    await act(async () => ctxOf(latest.instance!)!.upload!.enqueue([file('a.png', 'image/png')], 'picker'));
    expect(host.querySelector('output')!.getAttribute('data-pending')).toBe('1');
    await act(async () => {
      calls[0]!.resolve({ src: 'uploads/a.png' });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelector('output')!.getAttribute('data-pending')).toBe('0');
    await unmount();
  });

  it('an inline function icon is stable across renders, so the hook sends no setOptions', async () => {
    const svg = () => document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    let latest!: ReturnType<typeof useRichTextEditor>;
    function Hooked() {
      latest = useRichTextEditor({ preset: full, icons: { bold: () => svg() } });
      return h('div', { ref: latest.ref });
    }
    await show(h(Hooked));
    const setOptions = vi.spyOn(latest.instance!, 'setOptions');
    await show(h(Hooked));
    await show(h(Hooked));
    expect(setOptions).not.toHaveBeenCalled();
    expect(host.querySelector('button[data-rte-item=bold] svg')).not.toBeNull();
  });

  it('destroys the editor on unmount', async () => {
    let latest!: ReturnType<typeof useRichTextEditor>;
    function Hooked() {
      latest = useRichTextEditor({ preset: full });
      return h('div', { ref: latest.ref });
    }
    await show(h(Hooked));
    const destroy = vi.spyOn(latest.instance!, 'destroy');
    await unmount();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

describe('react editor: ReactNode icons', () => {
  const live = { count: 0 };
  beforeEach(() => {
    live.count = 0;
  });
  function Probe({ name }: { name: string }) {
    useEffect(() => {
      live.count++;
      return () => void live.count--;
    }, []);
    return h('b', { 'data-probe': name }, name);
  }
  // The fullscreen button keeps its item id while its icon key swaps between fullscreen and exitFullscreen.
  const iconSlots = (item: string) => [...host.querySelectorAll(`button[data-rte-item=${item}] > span[data-rte-icon]`)];

  it('renders inside button > span[data-rte-icon] and replaces the built-in svg', async () => {
    await show(h(RichTextEditor, { preset: full, icons: { bold: h(Probe, { name: 'B' }) } }));
    const slots = iconSlots('bold');
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) {
      expect(s.getAttribute('aria-hidden')).toBe('true');
      expect(s.querySelector('b[data-probe=B]')).not.toBeNull();
      expect(s.querySelector('svg')).toBeNull();
    }
    expect(iconSlots('italic')[0]!.querySelector('svg')).not.toBeNull();
    expect(live.count).toBe(slots.length);
  });

  it('survives the fullscreen icon swap and leaves no portal behind', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref, icons: { fullscreen: h(Probe, { name: 'fs' }) } }));
    const fs = ctxOf(cap.inst)!.fullscreen!;
    expect(iconSlots('fullscreen')[0]!.querySelector('[data-probe=fs]')).not.toBeNull();
    for (let i = 0; i < 3; i++) {
      await act(async () => fs.toggle());
      expect(iconSlots('fullscreen')[0]!.querySelector('[data-probe]')).toBeNull(); // exitFullscreen is the built-in
      expect(live.count).toBe(0);
      await act(async () => fs.toggle());
      expect(iconSlots('fullscreen')[0]!.querySelector('[data-probe=fs]')).not.toBeNull();
      expect(live.count).toBe(1);
    }
    await unmount();
    expect(live.count).toBe(0);
    expect(document.querySelectorAll('[data-probe]')).toHaveLength(0);
  });

  it('an unmount leaves no portal content in the document', async () => {
    await show(h(RichTextEditor, { preset: full, icons: { bold: h(Probe, { name: 'x' }), cancel: h(Probe, { name: 'y' }) } }));
    expect(live.count).toBeGreaterThan(0);
    await unmount();
    expect(live.count).toBe(0);
    expect(document.querySelectorAll('[data-probe]')).toHaveLength(0);
  });

  it('new content for the same key updates in place without rebuilding the toolbar', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref, icons: { bold: h('b', { 'data-v': '1' }, '1') } }));
    const button = host.querySelector('button[data-rte-item=bold]')!;
    const setOptions = vi.spyOn(cap.inst, 'setOptions');
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref, icons: { bold: h('b', { 'data-v': '2' }, '2') } }));
    expect(setOptions).not.toHaveBeenCalled();
    expect(host.querySelector('button[data-rte-item=bold]')).toBe(button);
    expect(button.querySelector('[data-v="2"]')).not.toBeNull();
    expect(button.querySelector('[data-v="1"]')).toBeNull();
  });

  it('switching a key between a ReactNode and an SVG string hands it over and prunes the old portal', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/></svg>';
    const view = (bold: ReactNode | string) => h(RichTextEditor, { preset: full, icons: { bold } });
    await show(view(h(Probe, { name: 'p' })));
    expect(live.count).toBeGreaterThan(0);
    await show(view(svg));
    expect(live.count).toBe(0);
    expect(iconSlots('bold')[0]!.querySelector('circle')).not.toBeNull();
    await show(view(h(Probe, { name: 'p' })));
    expect(live.count).toBe(iconSlots('bold').length);
    expect(iconSlots('bold')[0]!.querySelector('circle')).toBeNull();
  });

  it('a ReactNode next to an inline function icon settles: re-renders cause no setOptions', async () => {
    const cap = capture();
    const view = () =>
      h(RichTextEditor, {
        preset: full,
        instanceRef: cap.ref,
        icons: { bold: h(Probe, { name: 'p' }), italic: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg') },
      });
    await show(view());
    const setOptions = vi.spyOn(cap.inst, 'setOptions');
    await show(view());
    await show(view());
    expect(setOptions).not.toHaveBeenCalled();
    expect(live.count).toBe(iconSlots('bold').length);
    expect(iconSlots('italic')[0]!.querySelector('svg')).not.toBeNull();
  });

  it('a string, an Element and a function pass through to the vanilla editor', async () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('data-kind', 'element');
    const fn = vi.fn(() => {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('data-kind', 'function');
      return s;
    });
    const icons: Partial<Record<'bold' | 'italic' | 'underline', IconInput>> = {
      bold: '<svg xmlns="http://www.w3.org/2000/svg" data-kind="string"/>',
      italic: el,
      underline: fn,
    };
    await show(h(RichTextEditor, { preset: full, icons }));
    expect(iconSlots('bold')[0]!.querySelector('[data-kind=string]')).not.toBeNull();
    expect(iconSlots('italic')[0]!.querySelector('[data-kind=element]')).not.toBeNull();
    expect(iconSlots('underline')[0]!.querySelector('[data-kind=function]')).not.toBeNull();
  });
});

// The serializer bound is the vanilla one: at most one serialization per change event (test/jsdom/keystroke-cost.test.ts).
describe('react editor: keystroke cost (PLAN §8)', () => {
  function counters() {
    const real = PMNode.prototype.toJSON;
    const calls = { json: 0 };
    vi.spyOn(PMNode.prototype, 'toJSON').mockImplementation(function (this: PMNode) {
      if (this.type.name === 'doc') calls.json++;
      return real.call(this);
    });
    const html = vi.spyOn(DOMSerializer, 'fromSchema');
    const getHTML = vi.spyOn(Editor.prototype, 'getHTML');
    const getJSON = vi.spyOn(Editor.prototype, 'getJSON');
    return {
      total: () => calls.json + html.mock.calls.length + getHTML.mock.calls.length + getJSON.mock.calls.length,
      reset: () => {
        calls.json = 0;
        html.mockClear();
        getHTML.mockClear();
        getJSON.mockClear();
      },
    };
  }

  it.each(['html', 'json'] as const)('%s: 100 keystrokes through a controlled wrapper serialize at most once each and never re-parse', async (format) => {
    const cap = capture();
    const onChange = vi.fn();
    function Controlled() {
      const [value, setValue] = useState<string | RteNode>(format === 'json' ? docOf(para('')) : '<p></p>');
      return h(RichTextEditor<Format>, {
        preset: full,
        format,
        value,
        onChange: (v) => {
          onChange(v);
          setValue(v as string | RteNode);
        },
        instanceRef: cap.ref,
      });
    }
    await show(h(Controlled));
    const setValue = vi.spyOn(cap.inst, 'setValue');
    const c = counters();
    c.reset();
    for (let i = 0; i < 100; i++) await type(cap.inst, 'x');
    expect(onChange).toHaveBeenCalledTimes(100);
    expect(setValue).not.toHaveBeenCalled();
    expect(c.total()).toBeGreaterThan(0); // the spies see the serializer, so a zero cannot hide a broken spy
    expect(c.total()).toBeLessThanOrEqual(100);
  });

  it('without a value or onChange, typing serializes nothing', async () => {
    const cap = capture();
    await show(h(RichTextEditor, { preset: full, instanceRef: cap.ref }));
    const c = counters();
    c.reset();
    for (let i = 0; i < 20; i++) await type(cap.inst, 'x');
    expect(c.total()).toBe(0);
  });
});

describe('react editor: types', () => {
  it('with the default format, onChange takes a string, so a string setter is assignable', () => {
    const setter = (_v: string): void => {};
    const p: RichTextEditorProps = { preset: full, onChange: setter };
    expectTypeOf(p.onChange).toEqualTypeOf<RichTextEditorProps['onChange']>();
    expectTypeOf<Parameters<NonNullable<RichTextEditorProps['onChange']>>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<NonNullable<RichTextEditorProps<'json'>['onChange']>>[0]>().toEqualTypeOf<RteNode>();
    expectTypeOf<Parameters<NonNullable<RichTextEditorProps['onChange']>>[1]>().toEqualTypeOf<RteInstance<'html'>>();
  });

  it('element and icons are the wrapper-owned props', () => {
    // @ts-expect-error the wrapper owns the element
    const bad: RichTextEditorProps = { preset: full, element: document.body };
    expect(bad).toBeDefined();
    const ok: RichTextEditorProps = { preset: full, icons: { bold: h('b'), italic: '<svg xmlns="http://www.w3.org/2000/svg"/>' }, className: 'x' };
    expect(ok).toBeDefined();
    // The hook cannot render portals, so its icons narrow to IconInput.
    // @ts-expect-error a React element is not an IconInput
    const hookBad = () => useRichTextEditor({ preset: full, icons: { bold: h('b') } });
    expect(hookBad).toBeTypeOf('function');
    const hookOk = () => useRichTextEditor({ preset: full, icons: { bold: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg') } });
    expect(hookOk).toBeTypeOf('function');
  });
});
