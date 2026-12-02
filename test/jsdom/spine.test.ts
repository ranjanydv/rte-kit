import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor } from '../../src/editor/create';
import type { NotifyEvent } from '../../src/editor/contracts';
import { cleanDoc, loadJson, editorShape } from '../../src/editor/policy-guard';
import { presets } from '../../src/schema/presets';
import type { RteNode } from '../../src/schema/types';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<never>[] = [];
const make = (opts: Parameters<typeof mount>[0]) => {
  const m = mount(opts);
  mounted.push(m as unknown as Mounted<never>);
  return m;
};
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
});

const para = (t: string): RteNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const docOf = (...c: RteNode[]): RteNode => ({ type: 'doc', content: c });
const A = docOf(para('stored'));

describe.each(Object.entries(presets))('spine: %s preset', (_name, preset) => {
  it('mounts, builds the DOM contract and does not emit', () => {
    const onChange = vi.fn();
    const { root, instance } = make({ preset, value: '<p>hello</p>', onChange });
    expect(root.dataset.rteSlot).toBe('root');
    expect(root.querySelector('[data-rte-slot=content] > .ProseMirror[role=textbox][data-rte-content]')).not.toBeNull();
    expect(instance.getValue()).toBe('<p>hello</p>');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('typing emits html and json values', () => {
    const html = vi.fn();
    const json = vi.fn();
    const a = make({ preset, onChange: html });
    const b = make({ preset, format: 'json', onChange: json });
    typeText(a.instance.editor, 'ab');
    typeText(b.instance.editor, 'ab');
    expect(html).toHaveBeenLastCalledWith('<p>ab</p>', a.instance);
    expect(json.mock.lastCall![0]).toEqual(docOf(para('ab')));
  });
});

describe('spine: lifecycle', () => {
  it('destroy removes everything the editor added', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const before = root.outerHTML;
    const i = createEditor({ element: root, preset: presets.full });
    i.destroy();
    expect(root.outerHTML).toBe(before);
    root.remove();
  });

  it('rejects bad options once, at the entry', () => {
    const element = document.createElement('div');
    expect(() => createEditor({ element: {} as HTMLElement, preset: presets.full })).toThrow(TypeError);
    expect(() => createEditor({ element, preset: {} as never })).toThrow(TypeError);
    expect(() => createEditor({ element, preset: presets.full, format: 'xml' as never })).toThrow(TypeError);
    expect(() => createEditor({ element, preset: presets.full, value: null as never })).toThrow(TypeError);
  });

  it('setEditable does not emit, flags the root and records through a failed load', () => {
    const onChange = vi.fn();
    const { instance, root } = make({ preset: presets.full, onChange });
    instance.setEditable(false);
    expect(root.hasAttribute('data-rte-disabled')).toBe(true);
    expect(instance.editor.isEditable).toBe(false);
    instance.setEditable(true);
    expect(root.hasAttribute('data-rte-disabled')).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('isEmpty ignores empty paragraphs and counts an image', () => {
    const { instance } = make({ preset: presets.full, value: '<p></p>' });
    expect(instance.isEmpty()).toBe(true);
    expect(instance.getValue()).toBe('');
    instance.setValue('<p><img src="https://x.test/a.png"></p>');
    expect(instance.isEmpty()).toBe(false);
  });

  it('onBlur fires only when focus leaves the root', () => {
    const onBlur = vi.fn();
    const { root, instance } = make({ preset: presets.full, onBlur });
    const inside = root.ownerDocument.createElement('button');
    root.append(inside);
    root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: inside }));
    expect(onBlur).not.toHaveBeenCalled();
    root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(onBlur).toHaveBeenCalledWith(instance);
  });

  it('Mod-Enter reaches onModEnter and falls through on false', () => {
    const handler = vi.fn<() => boolean | void>();
    const { instance } = make({ preset: presets.full, onModEnter: handler });
    const press = () => instance.editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    handler.mockReturnValue(undefined);
    expect(press()).toBe(false);
    expect(instance.editor.getHTML()).toBe('<p></p>');
    // Returning false hands the key on to core, whose Mod-Enter inserts a hard break.
    handler.mockReturnValue(false);
    press();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(instance.editor.getHTML()).toContain('<br');
  });

  it('has no aria-placeholder while read-only, and gets it back when editable', () => {
    const { instance, root } = make({ preset: presets.full, placeholder: 'one', editable: false });
    const content = () => root.querySelector('.ProseMirror')!;
    expect(content().hasAttribute('aria-placeholder')).toBe(false);
    instance.setEditable(true);
    expect(content().getAttribute('aria-placeholder')).toBe('one');
  });

  it('Escape closes the innermost overlay and stops only a handled key', () => {
    const { ctx, root } = make({ preset: presets.full });
    const close = vi.fn();
    // An entry counts as shown once the overlay system has placed it.
    const el = document.createElement('div');
    el.setAttribute('data-rte-active', '');
    ctx.overlays.push({ kind: 'menu', el, close });
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(close).toHaveBeenCalledOnce();
    expect(outside).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outside);
  });

  it('an Escape with nothing open is left alone', () => {
    const { root } = make({ preset: presets.full });
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    root.dispatchEvent(e);
    document.body.removeEventListener('keydown', outside);
    expect(outside).toHaveBeenCalledOnce();
    expect(e.defaultPrevented).toBe(false);
  });

  it('placeholder follows setOptions', () => {
    const { instance, root } = make({ preset: presets.full, placeholder: 'one' });
    const content = () => root.querySelector('.ProseMirror')!;
    expect(content().getAttribute('aria-placeholder')).toBe('one');
    expect(content().querySelector('[data-placeholder]')?.getAttribute('data-placeholder')).toBe('one');
    instance.setOptions({ placeholder: 'two' });
    expect(content().getAttribute('aria-placeholder')).toBe('two');
    expect(content().querySelector('[data-placeholder]')?.getAttribute('data-placeholder')).toBe('two');
  });

  it('resolveSrc re-renders existing images', () => {
    const { instance, root } = make({ preset: presets.full, value: '<p><img src="uploads/a.png"></p>' });
    const src = () => root.querySelector('img')?.getAttribute('src');
    // An opaque key shows nothing until the host resolves it.
    expect(src()).toBeFalsy();
    instance.setOptions({ resolveSrc: (s) => `https://cdn.test/${s}` });
    expect(src()).toBe('https://cdn.test/uploads/a.png');
  });

  it('the image view omits null sizes and a non-string alt, and writes real ones', () => {
    const { instance, root } = make({ preset: presets.full, value: '<p>x</p>', resolveSrc: (s) => s });
    const e = instance.editor;
    const { image } = e.schema.nodes;
    const put = (attrs: Record<string, unknown>) => {
      e.view.dispatch(e.state.tr.insert(e.state.doc.content.size, image!.create({ src: 'https://cdn.test/a.png', ...attrs })));
      return [...root.querySelectorAll('img')].at(-1)!;
    };
    const plain = put({ alt: 5, title: null, width: null, height: null });
    expect(['alt', 'title', 'width', 'height'].filter((a) => plain.hasAttribute(a))).toEqual([]);
    const sized = put({ alt: 'cat', title: 't', width: 120, height: '80' });
    expect([sized.alt, sized.title, sized.getAttribute('width'), sized.getAttribute('height')]).toEqual(['cat', 't', '120', '80']);
  });

  it('clearHistory cuts undo off at the call', () => {
    const { instance } = make({ preset: presets.full });
    const e = instance.editor;
    typeText(e, 'x');
    instance.clearHistory();
    expect(e.can().undo()).toBe(false);
    typeText(e, 'y');
    expect(e.can().undo()).toBe(true);
  });
});

const codes = (n: ReturnType<typeof vi.fn<(e: NotifyEvent) => void>>) => n.mock.calls.map((c) => c[0].code);

describe('spine: value sync', () => {
  const setup = (format: 'html' | 'json') => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const onChange = vi.fn();
    const m = make({ preset: presets.full, format, value: A, notify, onChange });
    const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
    return { ...m, notify, onChange, dispatch };
  };
  it.each(['html', 'json'] as const)('an echo setValue is a no-op (%s)', (format) => {
    const { instance, dispatch, onChange } = setup(format);
    instance.setValue(instance.getValue() as never);
    expect(dispatch).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('replacements, initial or later, add no undo step', () => {
    const { instance } = setup('html');
    expect(instance.editor.can().undo()).toBe(false);
    instance.setValue('<p>other</p>');
    expect(instance.editor.can().undo()).toBe(false);
  });

  it('a document change while a failed load holds emits nothing', () => {
    const onChange = vi.fn();
    const bad = docOf({ type: 'paragraph', content: [para('inner')] });
    const { instance } = make({ preset: presets.full, format: 'json', value: bad, onChange });
    typeText(instance.editor, 'x');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('initial content that needed pruning notifies once', () => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    make({ preset: presets.full, format: 'json', value: docOf({ type: 'callout', content: [para('kept')] }), notify });
    expect(codes(notify)).toEqual(['invalid-content']);
  });

  it.each(['constructor', 'toString', '__proto__'])('a JSON node named %s is pruned like any unknown type, not a failed load', (type) => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const { instance } = make({ preset: presets.full, format: 'json', value: docOf({ type, content: [para('kept')] }), notify });
    expect(codes(notify)).toEqual(['invalid-content']);
    expect(instance.editor.isEditable).toBe(true);
  });

  it('emit A, set B, set A ends with A and never emits', () => {
    const { instance, onChange } = setup('html');
    const a = instance.getValue();
    instance.setValue('<p>other</p>');
    expect(instance.getValue()).toBe('<p>other</p>');
    instance.setValue(a);
    expect(instance.getValue()).toBe(a);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('settles a repeated unsafe JSON value after one replace and one notify', () => {
    const { instance, notify, dispatch } = setup('json');
    const bad = docOf({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: '//evil.test' } }] }] });
    instance.setValue(bad);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(codes(notify)).toEqual(['unsafe-url']);
    instance.setValue(bad);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(codes(notify)).toEqual(['unsafe-url']);
  });

  it('settles a repeated empty value', () => {
    const m = make({ preset: presets.full });
    const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
    m.instance.setValue('<p></p>');
    m.instance.setValue('<p></p>');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('an unknown node type loads the rest with one invalid-content and no emit', () => {
    const { instance, notify, onChange } = setup('json');
    const unknown = docOf({ type: 'callout', content: [para('kept')] });
    instance.setValue(unknown);
    expect(instance.getValue()).toEqual(docOf(para('kept')));
    instance.setValue(unknown);
    expect(codes(notify)).toEqual(['invalid-content']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a paragraph inside a paragraph keeps the document and notifies once per call', () => {
    const { instance, notify, dispatch, onChange } = setup('json');
    instance.setValue(docOf({ type: 'paragraph', content: [para('inner')] }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(instance.getValue()).toEqual(A);
    expect(codes(notify)).toEqual(['invalid-content']);
    typeText(instance.editor, 'z');
    expect(onChange.mock.lastCall![0]).toEqual(docOf(para('storedz')));
  });

  it('a failed initial load mounts empty and read-only, and a valid setValue recovers', () => {
    const notify = vi.fn<(e: NotifyEvent) => void>();
    const onChange = vi.fn();
    const bad = docOf({ type: 'paragraph', content: [para('inner')] });
    const { instance, root } = make({ preset: presets.full, format: 'json', value: bad, notify, onChange });
    expect(codes(notify)).toEqual(['invalid-content']);
    expect(instance.editor.isEditable).toBe(false);
    expect(root.hasAttribute('data-rte-disabled')).toBe(true);
    expect(() => instance.getValue()).toThrow();
    instance.setEditable(true);
    expect(instance.editor.isEditable).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    instance.setValue(A);
    expect(instance.getValue()).toEqual(A);
    expect(instance.editor.isEditable).toBe(true);
    expect(root.hasAttribute('data-rte-disabled')).toBe(false);
  });

  it('own output round-trips with no notify', () => {
    const notify = vi.fn();
    const m = make({ preset: presets.article, format: 'json', value: A, notify });
    const out = m.instance.getValue();
    const dispatch = vi.spyOn(m.instance.editor.view, 'dispatch');
    m.instance.setValue(out as RteNode);
    expect(dispatch).not.toHaveBeenCalled();
    const again = make({ preset: presets.article, format: 'json', value: out as RteNode, notify });
    expect(again.instance.getValue()).toEqual(out);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('spine: policy guard', () => {
  it('strips an unsafe link that arrives through a command, once', () => {
    const notify = vi.fn();
    const { instance } = make({ preset: presets.full, value: '<p>hi</p>', notify });
    const e = instance.editor;
    e.view.dispatch(e.state.tr.addMark(1, 3, e.schema.marks.link!.create({ href: '//evil.test' })));
    expect(instance.getValue()).toBe('<p>hi</p>');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('strips a data: image without dataUrls through a command', () => {
    const notify = vi.fn();
    const { instance } = make({ preset: presets.full, notify });
    const e = instance.editor;
    e.view.dispatch(e.state.tr.insert(1, e.schema.nodes.image!.create({ src: 'data:image/png;base64,AAAA' })));
    expect(instance.isEmpty()).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('strips an unsafe src set on an existing image (attribute step)', () => {
    const notify = vi.fn();
    const { instance } = make({ preset: presets.full, value: '<p><img src="https://x.test/a.png"></p>', notify });
    const e = instance.editor;
    let at = -1;
    e.state.doc.descendants((n, pos) => {
      if (n.type.name === 'image') at = pos;
    });
    e.view.dispatch(e.state.tr.setNodeAttribute(at, 'src', 'javascript:alert(1)'));
    expect(instance.isEmpty()).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('leaves safe content and own edits alone', () => {
    const notify = vi.fn();
    const { instance } = make({ preset: presets.full, value: '<p><a href="https://example.com/a">x</a></p>', notify });
    typeText(instance.editor, 'more');
    expect(notify).not.toHaveBeenCalled();
  });

  it('loadJson throws on invalid nesting and prune counts what it removes', () => {
    const { instance } = make({ preset: presets.full });
    const schema = instance.editor.schema;
    expect(() => loadJson(docOf({ type: 'paragraph', content: [para('x')] }), schema)).toThrow();
    const r = loadJson(docOf({ type: 'callout', content: [para('x')] }), schema);
    expect(r.removed).toBe(1);
    expect(editorShape(schema).node('paragraph')).toBe(true);
  });

  it('cleanDoc returns the same node when nothing is removed', () => {
    const { instance } = make({ preset: presets.full, value: '<p>x</p>' });
    const doc = instance.editor.state.doc;
    const r = cleanDoc(doc, presets.full);
    expect(r.doc).toBe(doc);
    expect(r.removed).toBe(0);
  });
});
