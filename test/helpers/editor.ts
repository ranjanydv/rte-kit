import type { Editor } from '@tiptap/core';
import { createEditor, ctxOf } from '../../src/editor/create';
import type { Ctx, EditorOptions, Format, RteInstance } from '../../src/editor/contracts';

export interface Mounted<F extends Format> {
  instance: RteInstance<F>;
  ctx: Ctx;
  root: HTMLElement;
  cleanup(): void;
}

/** Mounts an editor in a fresh element on document.body. */
export function mount<F extends Format = 'html'>(opts: Omit<EditorOptions<F>, 'element'>): Mounted<F> {
  const root = document.createElement('div');
  document.body.append(root);
  const instance = createEditor<F>({ ...opts, element: root } as EditorOptions<F>);
  return {
    instance,
    ctx: ctxOf(instance as RteInstance<Format>)!,
    root,
    cleanup() {
      instance.destroy();
      root.remove();
    },
  };
}

/** One transaction per character, like typing. */
export function typeText(editor: Editor, s: string): void {
  for (const ch of s) {
    const { state, view } = editor;
    view.dispatch(state.tr.insertText(ch, state.selection.from, state.selection.to));
  }
}

export function file(name: string, type: string, bytes: Uint8Array = new Uint8Array([1, 2, 3])): File {
  return new File([bytes as BlobPart], name, { type });
}

export interface FakeTransfer {
  types: readonly string[];
  files: File[];
  items: { kind: 'file' | 'string'; type: string; getAsFile(): File | null }[];
  getData(type: string): string;
}

/** The part of a DataTransfer that paste and drop code reads. */
export function dataTransfer(o: { files?: File[]; html?: string; plain?: string } = {}): FakeTransfer {
  const files = o.files ?? [];
  const data: Record<string, string> = {};
  if (o.html !== undefined) data['text/html'] = o.html;
  if (o.plain !== undefined) data['text/plain'] = o.plain;
  return {
    types: [...Object.keys(data), ...(files.length ? ['Files'] : [])],
    files,
    items: [
      ...Object.entries(data).map(([type]) => ({ kind: 'string' as const, type, getAsFile: () => null })),
      ...files.map((f) => ({ kind: 'file' as const, type: f.type, getAsFile: () => f })),
    ],
    getData: (type) => data[type] ?? '',
  };
}

// jsdom has no ClipboardEvent or DragEvent, so a plain Event carries the transfer.
export function pasteEvent(dt: FakeTransfer): Event {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: dt });
  return e;
}

export function dropEvent(dt: FakeTransfer, at: { clientX: number; clientY: number }): Event {
  const e = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperties(e, {
    dataTransfer: { value: dt },
    clientX: { value: at.clientX },
    clientY: { value: at.clientY },
  });
  return e;
}
