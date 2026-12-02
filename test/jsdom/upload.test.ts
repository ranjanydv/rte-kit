import { Extension, type AnyExtension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AbandonEvent, NotifyEvent, UploadAdapter, UploadContext, UploadOptions, UploadResult } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import { file, mount, typeText, type Mounted } from '../helpers/editor';

// jsdom has no object URLs; a counter makes every preview distinct.
let urlCount = 0;
const created: string[] = [];
const revoked: string[] = [];
beforeEach(() => {
  urlCount = 0;
  created.length = 0;
  revoked.length = 0;
  URL.createObjectURL = () => {
    const u = `blob:rte-test/${++urlCount}`;
    created.push(u);
    return u;
  };
  URL.revokeObjectURL = (u: string) => void revoked.push(u);
});

interface Call {
  file: File;
  ctx: UploadContext;
  resolve(r: UploadResult): void;
  reject(e: unknown): void;
}
function fakeAdapter(o: { ignoreAbort?: boolean } = {}) {
  const calls: Call[] = [];
  const discard = vi.fn(async (_r: UploadResult, _reason: string) => {});
  const adapter: UploadAdapter = {
    upload: (f, ctx) =>
      new Promise<UploadResult>((resolve, reject) => {
        calls.push({ file: f, ctx, resolve, reject });
        if (!o.ignoreAbort) ctx.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
    discard,
  };
  return { adapter, calls, discard };
}

const mounted: Mounted<never>[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
});

function setup(
  o: {
    value?: string;
    preset?: Parameters<typeof mount>[0]['preset'];
    upload?: Partial<UploadOptions>;
    editable?: boolean;
    adapter?: ReturnType<typeof fakeAdapter>;
    extensions?: AnyExtension[];
  } = {},
) {
  const a = o.adapter ?? fakeAdapter();
  const notes: NotifyEvent[] = [];
  const m = mount({
    preset: o.preset ?? presets.full,
    value: o.value ?? '<p>hello world</p>',
    editable: o.editable,
    ...(o.extensions && { extensions: o.extensions }),
    notify: (e) => notes.push(e),
    upload: { adapter: a.adapter, ...o.upload },
  });
  mounted.push(m as unknown as Mounted<never>);
  const abandoned: AbandonEvent[] = [];
  const inserted: UploadResult[] = [];
  m.instance.on('uploadAbandoned', (e) => abandoned.push(e));
  m.instance.on('uploadInserted', (r) => inserted.push(r));
  return { ...a, m, notes, abandoned, inserted, up: m.ctx.upload!, editor: m.instance.editor, root: m.root };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const png = (name = 'a.png') => file(name, 'image/png');
const images = (e: Editor): PMNode[] => {
  const out: PMNode[] = [];
  e.state.doc.descendants((n) => {
    if (n.type.name === 'image') out.push(n);
  });
  return out;
};
const srcs = (e: Editor) => images(e).map((n) => n.attrs.src as string);
const topTypes = (e: Editor) => e.state.doc.content.content.map((n) => n.type.name);
const select = (e: Editor, from: number, to = from) => e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));
const slots = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-rte-slot=upload]')];
const posOfText = (e: Editor, text: string) => {
  let at = -1;
  e.state.doc.descendants((n, pos) => {
    if (n.isText && n.text === text) at = pos;
  });
  return at;
};

describe('upload: placeholder', () => {
  it('renders a labelled, preview-only widget', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    const [slot] = slots(s.root);
    expect(slot).toBeDefined();
    expect(slot!.getAttribute('contenteditable')).toBe('false');
    const img = slot!.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(created[0]);
    const bar = slot!.querySelector('progress')!;
    expect(bar.getAttribute('aria-label')).toBe('Uploading image: a.png');
    expect(bar.hasAttribute('value')).toBe(false);
    const cancel = slot!.querySelector('button')!;
    expect(cancel.getAttribute('aria-label')).toBe('Cancel: a.png');
    expect(cancel.querySelector('[data-rte-icon=cancel]')).not.toBeNull();
    expect(s.root.querySelector('[aria-live],[role=status]')).toBeNull();
  });

  it('names each placeholder control after its file', () => {
    const s = setup();
    s.up.enqueue([png('one.png'), png('two.png')], 'picker');
    const names = slots(s.root).map((el) => el.querySelector('button')!.getAttribute('aria-label'));
    expect(names).toEqual(['Cancel: one.png', 'Cancel: two.png']);
    expect(slots(s.root).map((el) => el.querySelector('progress')!.getAttribute('aria-label'))).toEqual([
      'Uploading image: one.png',
      'Uploading image: two.png',
    ]);
  });

  it('shows progress by mutating the element, never by dispatching', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    const bar = s.root.querySelector('progress')!;
    const dispatch = vi.spyOn(s.editor.view, 'dispatch');
    s.calls[0]!.ctx.onProgress({ loaded: 5, total: 10 });
    expect(s.root.querySelector('progress')).toBe(bar);
    expect([bar.getAttribute('value'), bar.getAttribute('max')]).toEqual(['5', '10']);
    s.calls[0]!.ctx.onProgress({ loaded: 6, total: null });
    expect(bar.hasAttribute('value')).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('is indeterminate while the transform runs, and relabels through setOptions', async () => {
    let finish!: (f: File) => void;
    const s = setup({ upload: { transform: () => new Promise<File>((r) => (finish = r)) } });
    s.up.enqueue([png()], 'picker');
    await flush();
    expect(s.root.querySelector('progress')!.hasAttribute('value')).toBe(false);
    expect(s.calls).toHaveLength(0);
    s.m.instance.setOptions({ labels: { uploading: 'Wird hochgeladen', cancel: 'Abbrechen' } });
    expect(s.root.querySelector('progress')!.getAttribute('aria-label')).toBe('Wird hochgeladen: a.png');
    expect(slots(s.root)[0]!.querySelector('button')!.getAttribute('aria-label')).toBe('Abbrechen: a.png');
    finish(png());
    await flush();
    expect(s.calls).toHaveLength(1);
  });

  it('never uploads a file cancelled while its type was being sniffed', async () => {
    const transform = vi.fn(async (f: File) => f);
    const s = setup({ upload: { transform } });
    s.up.enqueue([png()], 'picker');
    slots(s.root)[0]!.querySelector('button')!.click();
    await flush();
    expect(transform).not.toHaveBeenCalled();
    expect(s.calls).toHaveLength(0);
    expect(s.up.pending).toBe(0);
  });

  it('never uploads a file cancelled while the transform ran', async () => {
    let finish!: (f: File) => void;
    const s = setup({ upload: { transform: () => new Promise<File>((r) => (finish = r)) } });
    s.up.enqueue([png()], 'picker');
    await flush();
    slots(s.root)[0]!.querySelector('button')!.click();
    finish(png());
    await flush();
    expect(s.calls).toHaveLength(0);
    expect(s.up.pending).toBe(0);
  });

  it('removes the widget and revokes its blob once the file settles', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    expect(slots(s.root)).toHaveLength(1);
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(slots(s.root)).toHaveLength(0);
    expect(revoked).toEqual(created);
    expect(created).toHaveLength(1);
  });

  it('never lets a blob: URL into the document', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    expect(slots(s.root)).toHaveLength(1);
    expect(s.m.instance.getValue()).not.toContain('blob:');
    expect(s.editor.getHTML()).not.toContain('blob:');
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(s.m.instance.getValue()).toContain('uploads/a.png');
    expect(s.m.instance.getValue()).not.toContain('blob:');
    expect(JSON.stringify(s.editor.getJSON())).not.toContain('blob:');
  });
});

describe('upload: anchor (B4, B5)', () => {
  it('maps the anchor through edits above it (B5)', async () => {
    const s = setup({ value: '<p>ab</p><p>cd</p>' });
    s.up.enqueue([png()], 'picker', 6); // c|d
    s.editor.view.dispatch(s.editor.state.tr.insertText('YYYYYYYY', 1));
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(topTypes(s.editor)).toEqual(['paragraph', 'paragraph', 'image']);
    expect(s.editor.state.doc.child(0).textContent).toBe('YYYYYYYYab');
  });

  it('keeps the cursor at the anchor after the placeholders, so typed text stays after them', async () => {
    const s = setup({ value: '<p>abcd</p>' });
    select(s.editor, 3);
    s.up.enqueue([png('1.png'), png('2.png')], 'paste');
    typeText(s.editor, 'ZZ');
    const para = s.root.querySelector('.ProseMirror p')!;
    const w = slots(s.root);
    expect(w).toHaveLength(2);
    expect(para.textContent).toBe('abZZcd');
    // Everything typed at the anchor is drawn after both widgets, and the widgets keep input order.
    expect(w[0]!.compareDocumentPosition(w[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const { node, offset } = s.editor.view.domAtPos(3);
    const afterWidgets = document.createRange();
    afterWidgets.setStartAfter(w[1]!);
    afterWidgets.collapse(true);
    expect(afterWidgets.comparePoint(node, offset)).toBeGreaterThanOrEqual(0);
  });

  it('neither replaces nor moves a selection, and does not move focus (B4)', async () => {
    const s = setup();
    const other = document.createElement('input');
    document.body.append(other);
    select(s.editor, 1, 6); // "hello"
    s.up.enqueue([png()], 'picker');
    await flush();
    select(s.editor, 1, 4); // the live selection when the upload resolves
    other.focus();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(s.editor.state.doc.child(0).textContent).toBe('hello world');
    expect(s.editor.state.selection.from).toBe(1);
    expect(s.editor.state.selection.to).toBe(4);
    expect(srcs(s.editor)).toEqual(['uploads/a.png']);
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('uses the drop position, not the selection', async () => {
    const s = setup({ value: '<p>one</p><p>two</p>' });
    select(s.editor, 2);
    s.up.enqueue([png()], 'drop', 7);
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(topTypes(s.editor)).toEqual(['paragraph', 'paragraph', 'image']);
  });

  it('does not lose the anchor when only the character before it is deleted', async () => {
    const s = setup({ value: '<p>abcd</p>' });
    s.up.enqueue([png()], 'picker', 3);
    s.editor.view.dispatch(s.editor.state.tr.delete(2, 3));
    await flush();
    expect(s.up.pending).toBe(1);
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(srcs(s.editor)).toEqual(['uploads/a.png']);
  });
});

describe('upload: ordered insertion (B31)', () => {
  it('inserts in input order when files finish in reverse', async () => {
    const s = setup({ upload: { concurrency: 2 } });
    s.up.enqueue([png('1.png'), png('2.png')], 'paste');
    await flush();
    s.calls[1]!.resolve({ src: 'uploads/2.png' });
    await flush();
    expect(images(s.editor)).toHaveLength(0);
    expect(s.up.pending).toBe(2);
    s.calls[0]!.resolve({ src: 'uploads/1.png' });
    await flush();
    expect(srcs(s.editor)).toEqual(['uploads/1.png', 'uploads/2.png']);
    expect(s.inserted.map((r) => r.src)).toEqual(['uploads/1.png', 'uploads/2.png']);
    expect(s.up.pending).toBe(0);
  });

  it('is unblocked by a failure of the first file', async () => {
    const s = setup();
    s.up.enqueue([png('1.png'), png('2.png')], 'paste');
    await flush();
    s.calls[1]!.resolve({ src: 'uploads/2.png' });
    await flush();
    s.calls[0]!.reject(new Error('500'));
    await flush();
    expect(srcs(s.editor)).toEqual(['uploads/2.png']);
    expect(s.notes.map((n) => n.code)).toEqual(['upload-failed']);
    expect(s.notes[0]!.file?.name).toBe('1.png');
    expect(s.up.pending).toBe(0);
  });

  it('a listener that throws does not stop the rest of the batch', async () => {
    const real = queueMicrotask;
    const rethrown: unknown[] = [];
    // The listener's error is rethrown in a microtask; catching it here keeps it from failing the run.
    vi.stubGlobal('queueMicrotask', (fn: () => void) =>
      real(() => {
        try {
          fn();
        } catch (e) {
          rethrown.push(e);
        }
      }),
    );
    try {
      const s = setup({ upload: { concurrency: 2 } });
      const seen: string[] = [];
      s.m.instance.on('uploadInserted', (r) => {
        seen.push(r.src);
        throw new Error('listener');
      });
      s.up.enqueue([png('1.png'), png('2.png')], 'paste');
      await flush();
      s.calls[0]!.resolve({ src: 'uploads/1.png' });
      s.calls[1]!.resolve({ src: 'uploads/2.png' });
      await flush();
      expect(srcs(s.editor)).toEqual(['uploads/1.png', 'uploads/2.png']);
      expect(seen).toEqual(['uploads/1.png', 'uploads/2.png']);
      expect(rethrown).toHaveLength(2);
      expect(s.up.pending).toBe(0);
      expect(s.notes).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cancelling from the focused button leaves the keyboard focus in the editor', async () => {
    const s = setup();
    s.up.enqueue([png()], 'paste');
    await flush();
    const cancel = slots(s.root)[0]!.querySelector('button')!;
    cancel.focus();
    expect(document.activeElement).toBe(cancel);
    cancel.click();
    await flush();
    expect(slots(s.root)).toHaveLength(0);
    expect(document.activeElement).toBe(s.editor.view.dom);
  });

  it('is unblocked by a cancel of the first file, which says so', async () => {
    const s = setup();
    s.up.enqueue([png('1.png'), png('2.png')], 'paste');
    await flush();
    s.calls[1]!.resolve({ src: 'uploads/2.png' });
    await flush();
    slots(s.root)[0]!.querySelector('button')!.click();
    await flush();
    expect(srcs(s.editor)).toEqual(['uploads/2.png']);
    expect(s.notes).toEqual([expect.objectContaining({ code: 'upload-cancelled', type: 'info' })]);
    expect(s.calls[0]!.ctx.signal.aborted).toBe(true);
  });

  it('keeps later images after earlier ones across a batch of three', async () => {
    const s = setup({ value: '<p>a</p><p>b</p>', upload: { concurrency: 3 } });
    select(s.editor, 2);
    s.up.enqueue([png('1.png'), png('2.png'), png('3.png')], 'picker');
    await flush();
    for (const i of [2, 0, 1]) {
      s.calls[i]!.resolve({ src: `uploads/${i + 1}.png` });
      await flush();
    }
    expect(topTypes(s.editor)).toEqual(['paragraph', 'image', 'image', 'image', 'paragraph']);
    expect(srcs(s.editor)).toEqual(['uploads/1.png', 'uploads/2.png', 'uploads/3.png']);
  });
});

describe('upload: insert point', () => {
  it('inserts after a paragraph without splitting it when the anchor is mid-paragraph', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker', 6);
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(topTypes(s.editor)).toEqual(['paragraph', 'image']);
    expect(s.editor.state.doc.child(0).textContent).toBe('hello world');
  });

  it('inserts inside a table cell', async () => {
    const s = setup({ preset: presets.article, value: '<table><tbody><tr><td><p>cell</p></td><td><p>other</p></td></tr></tbody></table>' });
    s.up.enqueue([png()], 'picker', posOfText(s.editor, 'cell') + 2);
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    const cell = s.editor.state.doc.child(0).child(0).child(0);
    expect(cell.type.name).toBe('tableCell');
    expect(cell.content.content.map((n) => n.type.name)).toEqual(['paragraph', 'image']);
    expect(images(s.editor)).toHaveLength(1);
  });

  it('does not delete an empty paragraph', async () => {
    const s = setup({ value: '<p></p>' });
    s.up.enqueue([png()], 'picker', 1);
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(topTypes(s.editor)).toEqual(['image', 'paragraph']);
    expect(s.editor.state.doc.child(1).content.size).toBe(0);
  });

  it('inserts inside a list item after its paragraph', async () => {
    const s = setup({ value: '<ul><li><p>item</p></li></ul>' });
    s.up.enqueue([png()], 'picker', posOfText(s.editor, 'item') + 2);
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    const li = s.editor.state.doc.child(0).child(0);
    expect(li.content.content.map((n) => n.type.name)).toEqual(['paragraph', 'image']);
  });
});

describe('upload: option limits', () => {
  it('falls back to the defaults for a zero or negative size limit', async () => {
    const s = setup({ upload: { maxBytes: 0, maxInputBytes: -1 } });
    s.up.enqueue([png()], 'picker');
    await flush();
    expect(s.calls).toHaveLength(1);
    s.calls[0]!.resolve({ src: 'k/a' });
    await flush();
    expect(srcs(s.editor)).toEqual(['k/a']);
    expect(s.notes).toEqual([]);
  });

  it.each([0, -3])('falls back to the default concurrency of 2 for %s', async (concurrency) => {
    const s = setup({ upload: { concurrency } });
    s.up.enqueue([png('a.png'), png('b.png'), png('c.png')], 'picker');
    await flush();
    expect(s.calls).toHaveLength(2);
  });

  it('keeps its own copy of accept, so a host editing its array does not change files already queued', async () => {
    const accept = ['image/png'];
    const s = setup({ upload: { accept } });
    // An empty MIME is sniffed after a read, which is when the list is consulted.
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    s.up.enqueue([file('x', '', bytes)], 'picker');
    accept[0] = 'image/jpeg';
    await flush();
    expect(s.calls).toHaveLength(1);
    expect(s.notes).toEqual([]);
  });
});

describe('upload: document replaced', () => {
  // Select All puts the anchor at the very end of the document, where mapping reports the deletion of the range before it, not across it.
  it('abandons a batch anchored at the end of the document when setValue swaps the whole document', async () => {
    const s = setup();
    s.editor.commands.selectAll();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.ctx.onSent();
    s.m.instance.setValue('<p>replaced</p>');
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result: null, reason: 'anchor-lost' }]);
    s.calls[0]!.resolve({ src: 'k/f.png' });
    await flush();
    expect(s.editor.getHTML()).toBe('<p>replaced</p>');
    expect(s.inserted).toHaveLength(0);
    expect(s.up.pending).toBe(0);
  });

  it('leaves a batch alone when setValue finds nothing to change', async () => {
    const s = setup({ value: '<p>same</p>' });
    s.editor.commands.selectAll();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.m.instance.setValue('<p>same</p>');
    s.calls[0]!.resolve({ src: 'k/f.png' });
    await flush();
    expect(srcs(s.editor)).toEqual(['k/f.png']);
  });
});

describe('upload: commit check', () => {
  it.each([undefined, null, '', 0])('fails an item whose adapter answered %j, and the batch carries on', async (answer) => {
    const s = setup();
    s.up.enqueue([png('a.png'), png('b.png')], 'picker');
    await flush();
    s.calls[0]!.resolve(answer as unknown as UploadResult);
    s.calls[1]!.resolve({ src: 'uploads/b.png' });
    await flush();
    expect(s.notes.map((n) => n.code)).toEqual(['upload-failed']);
    expect(srcs(s.editor)).toEqual(['uploads/b.png']);
    expect(s.up.pending).toBe(0);
    expect(s.discard).not.toHaveBeenCalled();
  });

  it('emits uploadInserted only once the image is in the document', async () => {
    const s = setup();
    let seen: string[] = [];
    s.m.instance.on('uploadInserted', () => (seen = srcs(s.editor)));
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'uploads/a.png', alt: 'A', width: 10, height: 20 });
    await flush();
    expect(seen).toEqual(['uploads/a.png']);
    expect(s.inserted).toEqual([{ src: 'uploads/a.png', alt: 'A', width: 10, height: 20 }]);
  });

  it('turns a src the policy guard strips into insert-failed and a discard', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    const result = { src: 'javascript:x' };
    s.calls[0]!.resolve(result);
    await flush();
    expect(images(s.editor)).toHaveLength(0);
    expect(s.inserted).toHaveLength(0);
    expect(s.discard).toHaveBeenCalledWith(result, 'insert-failed');
    // One failed upload is one notice: the adapter's src is checked before the guard could strip it.
    expect(s.notes.map((n) => n.code)).toEqual(['insert-failed']);
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result, reason: 'insert-failed' }]);
    expect(s.up.pending).toBe(0);
  });

  it('inserts an adapter src padded with whitespace trimmed, with no insert-failed and no discard', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: '  https://x/a.png ' });
    await flush();
    expect(srcs(s.editor)).toEqual(['https://x/a.png']);
    expect(s.inserted).toEqual([{ src: 'https://x/a.png' }]);
    expect(s.notes).toEqual([]);
    expect(s.discard).not.toHaveBeenCalled();
  });

  it('judges a data: src by the preset: rejected where data URLs are off, with one notice', async () => {
    const s = setup();
    expect(presets.full.nodes.image?.dataUrls).toBeFalsy();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'data:image/png;base64,iVBORw0KGgo=' });
    await flush();
    expect(images(s.editor)).toHaveLength(0);
    expect(s.notes.map((n) => n.code)).toEqual(['insert-failed']);
  });

  // The policy guard cannot see a host plugin that reshapes the image in an appended transaction, so the placed node is re-read.
  it.each([
    ['removes the image', (tr: import('@tiptap/pm/state').Transaction, pos: number, size: number) => tr.delete(pos, pos + size)],
    ['rewrites its src', (tr: import('@tiptap/pm/state').Transaction, pos: number) => tr.setNodeAttribute(pos, 'src', 'elsewhere/x.png')],
  ])('turns an insert that a host plugin %s into insert-failed, one discard and no uploadInserted', async (_name, change) => {
    const Reshape = Extension.create({
      name: 'reshapeImages',
      addProseMirrorPlugins: () => [
        new Plugin({
          appendTransaction(_trs, _old, state) {
            const tr = state.tr;
            let hit = false;
            state.doc.descendants((n, pos) => {
              if (n.type.name === 'image' && n.attrs.src === 'k/host.png') {
                change(tr, pos, n.nodeSize);
                hit = true;
              }
            });
            return hit ? tr : null;
          },
        }),
      ],
    });
    const s = setup({ extensions: [Reshape] });
    s.up.enqueue([png()], 'picker');
    await flush();
    const result = { src: 'k/host.png' };
    s.calls[0]!.resolve(result);
    await flush();
    expect(srcs(s.editor)).not.toContain('k/host.png');
    expect(s.inserted).toHaveLength(0);
    expect(s.discard).toHaveBeenCalledTimes(1);
    expect(s.discard).toHaveBeenCalledWith(result, 'insert-failed');
    expect(s.notes.map((n) => n.code)).toEqual(['insert-failed']);
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result, reason: 'insert-failed' }]);
    expect(s.up.pending).toBe(0);
  });

  it('takes adapter dimensions only when both are integers: a fractional width falls back to the transform (B34)', async () => {
    const s = setup({ upload: { transform: async (f) => ({ file: f, width: 80, height: 40 }) } });
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'k/a', width: 100.5, height: 50 });
    await flush();
    expect(images(s.editor).map((n) => [n.attrs.width, n.attrs.height])).toEqual([[80, 40]]);
  });

  it('keeps width and height as positive integers only, adapter first and transform second (B34)', async () => {
    const s = setup({ upload: { concurrency: 4, transform: async (f) => ({ file: f, width: 640, height: 480 }) } });
    s.up.enqueue([png('a.png'), png('b.png'), png('c.png'), png('d.png')], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'k/a', width: 100, height: 50 });
    s.calls[1]!.resolve({ src: 'k/b', width: undefined, height: null });
    s.calls[2]!.resolve({ src: 'k/c', width: 0, height: 1.5 });
    s.calls[3]!.resolve({ src: 'k/d', width: 100 });
    await flush();
    const dims = images(s.editor).map((n) => [n.attrs.width, n.attrs.height]);
    expect(dims).toEqual([[100, 50], [640, 480], [640, 480], [640, 480]]);
  });

  it('rejects a non-positive size even when the other side is a valid integer (B34)', async () => {
    const s = setup({
      upload: { concurrency: 3, transform: async (f) => ({ file: f, width: f.name === 'c.png' ? 0 : 640, height: f.name === 'c.png' ? 5 : 480 }) },
    });
    s.up.enqueue([png('a.png'), png('b.png'), png('c.png')], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'k/a', width: 0, height: 5 });
    s.calls[1]!.resolve({ src: 'k/b', width: -3, height: 4 });
    s.calls[2]!.resolve({ src: 'k/c' });
    await flush();
    const dims = images(s.editor).map((n) => [n.attrs.width, n.attrs.height]);
    expect(dims).toEqual([[640, 480], [640, 480], [null, null]]);
  });

  it('stores null dimensions when nothing supplies them, and the alt rules (B30)', async () => {
    const s = setup({ upload: { concurrency: 3, defaultAlt: (f) => `alt:${f.name}` } });
    s.up.enqueue([png('a.png'), png('b.png'), png('c.png')], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'k/a' });
    s.calls[1]!.resolve({ src: 'k/b', alt: 'given' });
    s.calls[2]!.resolve({ src: 'k/c', alt: '' });
    await flush();
    const imgs = images(s.editor);
    expect(imgs.map((n) => n.attrs.alt)).toEqual(['alt:a.png', 'given', '']);
    expect(imgs[0]!.attrs.width ?? null).toBeNull();
    expect(imgs[0]!.attrs.height ?? null).toBeNull();
  });

  it('has no alt text by default', async () => {
    const s = setup();
    s.up.enqueue([png('IMG_4921.png')], 'picker');
    await flush();
    s.calls[0]!.resolve({ src: 'k/a' });
    await flush();
    expect(images(s.editor)[0]!.attrs.alt ?? null).toBeNull();
  });
});

describe('upload: read-only and destroy', () => {
  it('holds a finished result while read-only and inserts after setEditable(true)', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.m.instance.setEditable(false);
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(s.up.pending).toBe(1);
    expect(images(s.editor)).toHaveLength(0);
    s.m.instance.setEditable(true);
    await flush();
    expect(srcs(s.editor)).toEqual(['uploads/a.png']);
    expect(s.up.pending).toBe(0);
  });

  it('discards a held result with "destroyed" when the editor is destroyed', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.m.instance.setEditable(false);
    const result = { src: 'uploads/a.png' };
    s.calls[0]!.resolve(result);
    await flush();
    s.m.cleanup();
    await flush();
    expect(s.discard).toHaveBeenCalledWith(result, 'destroyed');
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result, reason: 'destroyed' }]);
    mounted.pop();
  });

  it('aborts in-flight requests and revokes blobs on destroy; nothing committed means no discard', async () => {
    const s = setup();
    s.up.enqueue([png('1.png'), png('2.png')], 'picker');
    await flush();
    s.m.cleanup();
    await flush();
    expect(s.calls.every((c) => c.ctx.signal.aborted)).toBe(true);
    expect(s.discard).not.toHaveBeenCalled();
    expect(s.abandoned).toEqual([]);
    expect(revoked.sort()).toEqual([...created].sort());
    mounted.pop();
  });

  it('reports a request that was sent as abandoned with no result on destroy', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.ctx.onSent();
    s.m.cleanup();
    await flush();
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result: null, reason: 'destroyed' }]);
    expect(s.discard).not.toHaveBeenCalled();
    mounted.pop();
  });
});

describe('upload: abandonment by phase (B7)', () => {
  it('loses the batch when the anchor is deleted: unsent files abort quietly', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker', 6);
    await flush();
    s.editor.view.dispatch(s.editor.state.tr.delete(0, s.editor.state.doc.content.size));
    await flush();
    expect(s.calls[0]!.ctx.signal.aborted).toBe(true);
    expect(s.up.pending).toBe(0);
    expect(s.abandoned).toEqual([]);
    expect(s.discard).not.toHaveBeenCalled();
    expect(slots(s.root)).toHaveLength(0);
  });

  it('loses the batch when the anchor is deleted: a sent file is abandoned with no result', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker', 6);
    await flush();
    s.calls[0]!.ctx.onSent();
    s.editor.view.dispatch(s.editor.state.tr.delete(0, s.editor.state.doc.content.size));
    await flush();
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result: null, reason: 'anchor-lost' }]);
    expect(s.discard).not.toHaveBeenCalled();
  });

  it('loses the batch when the anchor is deleted: a finished file is discarded', async () => {
    const s = setup();
    s.up.enqueue([png('1.png'), png('2.png')], 'picker', 6);
    await flush();
    s.m.instance.setEditable(false);
    const r2 = { src: 'uploads/2.png' };
    s.calls[1]!.resolve(r2);
    await flush();
    s.editor.view.dispatch(s.editor.state.tr.delete(0, s.editor.state.doc.content.size));
    await flush();
    expect(s.discard).toHaveBeenCalledWith(r2, 'anchor-lost');
    expect(s.calls[0]!.ctx.signal.aborted).toBe(true);
    expect(s.up.pending).toBe(0);
  });

  it('cancel after onSent and before the response: abandoned with null, no discard', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.ctx.onSent();
    slots(s.root)[0]!.querySelector('button')!.click();
    await flush();
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result: null, reason: 'cancelled' }]);
    expect(s.discard).not.toHaveBeenCalled();
    expect(s.up.pending).toBe(0);
  });

  it('cancel before onSent: no discard and no abandoned event', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    slots(s.root)[0]!.querySelector('button')!.click();
    await flush();
    expect(s.abandoned).toEqual([]);
    expect(s.discard).not.toHaveBeenCalled();
    expect(s.up.pending).toBe(0);
  });

  it('cancel with a known result discards it, then reports it', async () => {
    const s = setup();
    s.up.enqueue([png()], 'picker');
    await flush();
    s.m.instance.setEditable(false);
    const result = { src: 'uploads/a.png' };
    s.calls[0]!.resolve(result);
    await flush();
    slots(s.root)[0]!.querySelector('button')!.click();
    await flush();
    expect(s.discard).toHaveBeenCalledWith(result, 'cancelled');
    expect(s.abandoned).toEqual([{ id: s.calls[0]!.ctx.id, result, reason: 'cancelled' }]);
  });

  it('discards a result that arrives after a cancel from an adapter that ignores the signal', async () => {
    const s = setup({ adapter: fakeAdapter({ ignoreAbort: true }) });
    s.up.enqueue([png()], 'picker');
    await flush();
    s.calls[0]!.ctx.onSent();
    s.up.abortAll();
    await flush();
    const late = { src: 'uploads/late.png' };
    s.calls[0]!.resolve(late);
    await flush();
    expect(s.discard).toHaveBeenCalledWith(late, 'cancelled');
    expect(images(s.editor)).toHaveLength(0);
    expect(s.abandoned).toHaveLength(1);
  });

  it('survives a discard that rejects', async () => {
    const s = setup();
    s.discard.mockRejectedValue(new Error('gone'));
    s.up.enqueue([png()], 'picker');
    await flush();
    s.m.instance.setEditable(false);
    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    s.up.abortAll();
    await flush();
    expect(s.abandoned).toHaveLength(1);
  });
});

describe('upload: options captured at enqueue', () => {
  it('sends discard to the adapter that created the request, even after setOptions swaps it', async () => {
    const a = fakeAdapter();
    const b = fakeAdapter();
    const s = setup({ adapter: a });
    s.up.enqueue([png('1.png')], 'picker');
    await flush();
    s.m.instance.setOptions({ upload: { adapter: b.adapter } });
    s.up.enqueue([png('2.png')], 'picker');
    await flush();
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(1);
    s.m.instance.setEditable(false);
    const r1 = { src: 'uploads/1.png' };
    a.calls[0]!.resolve(r1);
    await flush();
    s.up.abortAll();
    await flush();
    expect(a.discard).toHaveBeenCalledWith(r1, 'cancelled');
    expect(b.discard).not.toHaveBeenCalled();
  });

  it('keeps the limits and transform that were current at enqueue', async () => {
    const s = setup({ upload: { maxBytes: 100 } });
    s.up.enqueue([file('big.png', 'image/png', new Uint8Array(50))], 'picker');
    s.m.instance.setOptions({ upload: { adapter: s.adapter, maxBytes: 10 } });
    await flush();
    expect(s.calls).toHaveLength(1);
    s.up.enqueue([file('big2.png', 'image/png', new Uint8Array(50))], 'picker');
    await flush();
    expect(s.calls).toHaveLength(1);
    expect(s.notes.map((n) => n.code)).toEqual(['too-large']);
  });

  it('keeps the concurrency that was current at enqueue', async () => {
    const s = setup({ upload: { concurrency: 1 } });
    s.up.enqueue([png('1.png'), png('2.png'), png('3.png')], 'picker');
    s.m.instance.setOptions({ upload: { adapter: s.adapter, concurrency: 5 } });
    await flush();
    expect(s.calls).toHaveLength(1);
  });

  it('checks the size before the transform with maxInputBytes and after it with maxBytes (B10)', async () => {
    const out = new Map<string, number>([['shrinks', 5], ['grows', 20], ['huge', 5]]);
    const transform = vi.fn(async (f: File) => file(f.name, f.type, new Uint8Array(out.get(f.name)!)));
    const s = setup({ upload: { maxInputBytes: 100, maxBytes: 10, transform } });
    s.up.enqueue([file('shrinks', 'image/png', new Uint8Array(60))], 'picker');
    s.up.enqueue([file('grows', 'image/png', new Uint8Array(60))], 'picker');
    s.up.enqueue([file('huge', 'image/png', new Uint8Array(150))], 'picker');
    await flush();
    expect(transform.mock.calls.map(([f]) => f.name)).toEqual(['shrinks', 'grows']);
    expect(s.calls.map((c) => [c.file.name, c.file.size])).toEqual([['shrinks', 5]]);
    expect(s.notes.map((n) => [n.code, n.file?.name, n.file?.size])).toEqual([
      ['too-large', 'huge', 150],
      ['too-large', 'grows', 60],
    ]);
    expect(s.up.pending).toBe(1);
  });

  it('uses 20 MB before and 5 MB after the transform by default', async () => {
    const s = setup();
    s.up.enqueue([file('a.png', 'image/png', new Uint8Array(5 * 1024 * 1024 + 1))], 'picker');
    await flush();
    expect(s.notes.map((n) => n.code)).toEqual(['too-large']);
    expect(s.calls).toHaveLength(0);
  });

  it('accepts a transform that returns a bare File, and fails the file when it throws', async () => {
    const small = png('small.png');
    const s = setup({
      upload: {
        transform: async (f) => {
          if (f.name === 'bad.png') throw new Error('decode');
          return small;
        },
      },
    });
    s.up.enqueue([png('orig.png'), png('bad.png')], 'picker');
    await flush();
    expect(s.calls.map((c) => c.file)).toEqual([small]);
    expect(s.notes.map((n) => [n.code, n.file?.name])).toEqual([['upload-failed', 'bad.png']]);
  });
});

describe('upload: accept', () => {
  it('rejects SVG and HEIC with not-accepted and never starts a request', async () => {
    const s = setup();
    s.up.enqueue([file('a.svg', 'image/svg+xml'), file('b.heic', 'image/heic'), png()], 'paste');
    await flush();
    expect(s.notes.map((n) => [n.code, n.file?.name])).toEqual([['not-accepted', 'a.svg'], ['not-accepted', 'b.heic']]);
    expect(s.calls.map((c) => c.file.name)).toEqual(['a.png']);
    expect(slots(s.root)).toHaveLength(1);
    expect(s.up.pending).toBe(1);
  });

  it('honours a custom accept list', async () => {
    const s = setup({ upload: { accept: ['image/jpeg'] } });
    s.up.enqueue([png(), file('b.jpg', 'image/jpeg')], 'paste');
    await flush();
    expect(s.calls.map((c) => c.file.name)).toEqual(['b.jpg']);
    expect(s.notes.map((n) => n.code)).toEqual(['not-accepted']);
  });

  it('sniffs an empty MIME', async () => {
    const s = setup();
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    s.up.enqueue([file('noname', '', bytes), file('text', '', new Uint8Array([1, 2, 3, 4]))], 'paste');
    await flush();
    expect(s.calls.map((c) => c.file.name)).toEqual(['noname']);
    expect(s.notes.map((n) => n.code)).toEqual(['not-accepted']);
  });

  it('counts a file as pending from the first instant, even while its bytes are being sniffed', () => {
    const s = setup();
    s.up.enqueue([file('noname', '', new Uint8Array(12))], 'paste');
    expect(s.up.pending).toBe(1);
  });
});

describe('upload: network concurrency (B31)', () => {
  it('runs at most the captured concurrency, default 2', async () => {
    const s = setup();
    s.up.enqueue(['1', '2', '3', '4', '5'].map((n) => png(`${n}.png`)), 'picker');
    await flush();
    expect(s.calls).toHaveLength(2);
    s.calls[0]!.resolve({ src: 'k/1' });
    await flush();
    expect(s.calls).toHaveLength(3);
    s.calls[1]!.resolve({ src: 'k/2' });
    s.calls[2]!.resolve({ src: 'k/3' });
    await flush();
    expect(s.calls).toHaveLength(5);
    s.calls[3]!.resolve({ src: 'k/4' });
    s.calls[4]!.resolve({ src: 'k/5' });
    await flush();
    expect(srcs(s.editor)).toEqual(['k/1', 'k/2', 'k/3', 'k/4', 'k/5']);
  });

  it('honours concurrency 1 and gives the slot to the next file after a cancel', async () => {
    const s = setup({ upload: { concurrency: 1 } });
    s.up.enqueue([png('1.png'), png('2.png')], 'picker');
    await flush();
    expect(s.calls).toHaveLength(1);
    slots(s.root)[0]!.querySelector('button')!.click();
    await flush();
    expect(s.calls).toHaveLength(2);
  });

  it('does not start a queued file that was cancelled while waiting', async () => {
    const s = setup({ upload: { concurrency: 1 } });
    s.up.enqueue([png('1.png'), png('2.png')], 'picker');
    await flush();
    slots(s.root)[1]!.querySelector('button')!.click();
    await flush();
    s.calls[0]!.resolve({ src: 'k/1' });
    await flush();
    expect(s.calls).toHaveLength(1);
    expect(srcs(s.editor)).toEqual(['k/1']);
  });
});

describe('upload: pending, subscribe, abortAll', () => {
  it('counts every enqueued file until it settles and tells subscribers on each change', async () => {
    const s = setup();
    const seen: number[] = [];
    const off = s.up.subscribe((n) => seen.push(n));
    expect(s.m.instance.uploads.pending).toBe(0);
    s.up.enqueue([png('1.png'), png('2.png')], 'picker');
    expect(s.m.instance.uploads.pending).toBe(2);
    await flush();
    s.calls[0]!.resolve({ src: 'k/1' });
    await flush();
    s.calls[1]!.reject(new Error('x'));
    await flush();
    expect(seen).toEqual([2, 1, 0]);
    off();
    s.up.enqueue([png()], 'picker');
    expect(seen).toEqual([2, 1, 0]);
  });

  it('abortAll cancels every file through the instance handle', async () => {
    const s = setup();
    s.up.enqueue([png('1.png'), png('2.png')], 'picker');
    await flush();
    s.m.instance.uploads.abortAll();
    await flush();
    expect(s.calls.every((c) => c.ctx.signal.aborted)).toBe(true);
    expect(s.up.pending).toBe(0);
    expect(slots(s.root)).toHaveLength(0);
  });

  it('passes the id and source to the adapter, with a unique id per file', async () => {
    const s = setup();
    s.up.enqueue([png('1.png'), png('2.png')], 'drop');
    await flush();
    expect(s.calls.map((c) => c.ctx.source)).toEqual(['drop', 'drop']);
    expect(new Set(s.calls.map((c) => c.ctx.id)).size).toBe(2);
  });

  it('is enabled only while upload options are set', () => {
    const s = setup();
    expect(s.up.enabled()).toBe(true);
    s.m.instance.setOptions({ upload: undefined });
    expect(s.up.enabled()).toBe(false);
  });
});

describe('upload: picker', () => {
  it('appends a hidden multiple file input, enqueues its files as "picker" and resets it', async () => {
    const s = setup({ upload: { accept: ['image/png', 'image/gif'] } });
    s.up.pick();
    const input = s.root.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.hidden).toBe(true);
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('image/png,image/gif');
    const f = png();
    const reset = vi.fn();
    Object.defineProperty(input, 'files', { value: [f], configurable: true });
    Object.defineProperty(input, 'value', { get: () => 'C:\\fakepath\\a.png', set: reset, configurable: true });
    input.dispatchEvent(new Event('change'));
    await flush();
    expect(s.calls[0]!.file).toBe(f);
    expect(s.calls[0]!.ctx.source).toBe('picker');
    expect(reset).toHaveBeenCalledWith('');
    expect(s.root.querySelectorAll('input[type=file]')).toHaveLength(1);
  });

  it('uses the default accept list and is removed on destroy', () => {
    const s = setup();
    s.up.pick();
    expect(s.root.querySelector<HTMLInputElement>('input[type=file]')!.accept).toBe('image/jpeg,image/png,image/webp,image/gif,image/avif');
    const root = s.root;
    s.m.cleanup();
    expect(root.querySelector('input')).toBeNull();
    mounted.pop();
  });

  it('does nothing when upload is not configured', () => {
    const s = setup();
    s.m.instance.setOptions({ upload: undefined });
    s.up.pick();
    s.up.enqueue([png()], 'picker');
    expect(s.root.querySelector('input[type=file]')).toBeNull();
    expect(s.up.pending).toBe(0);
  });
});
