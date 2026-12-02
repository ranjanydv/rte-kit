import type { Node as PMNode, NodeType } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { insertPoint } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { imageSrc } from '../schema/url';
import { DEFAULT_ACCEPT, accepted } from '../upload/accept';
import type { AbandonReason, UploadAdapter, UploadContext, UploadOptions, UploadResult } from '../upload/types';
import type { CreateUploads, NotifyCode, UploadEvents } from './contracts';

const MB = 1024 * 1024;

// What a file keeps from the options current when it was enqueued.
interface Limits {
  adapter: UploadAdapter;
  transform: UploadOptions['transform'];
  accept: readonly string[];
  maxInputBytes: number;
  maxBytes: number;
  concurrency: number;
  defaultAlt: (file: File) => string | null;
}

interface Batch {
  items: Item[]; // not yet settled, in input order
  readonly size: number;
  flushing: boolean;
}

interface Item {
  readonly id: string;
  readonly file: File;
  readonly index: number;
  readonly batch: Batch;
  readonly limits: Limits;
  readonly abort: AbortController;
  readonly ctx: UploadContext;
  sent: boolean;
  settled: boolean;
  reason: AbandonReason | null;
  result: UploadResult | null; // known and waiting to be inserted
  dims: [number, number] | null; // from the transform
  loaded: number;
  total: number | null;
  bar: HTMLProgressElement | null;
  holding: boolean; // occupies a network slot
}

interface Meta {
  anchor?: [Batch, number];
  drop?: Batch[];
}
interface State {
  // null: the anchor was deleted
  anchors: ReadonlyMap<Batch, number | null>;
}

const KEY = new PluginKey<State>('rteUpload');
/** Set on the transaction that swaps the whole document: every pending batch loses its anchor. */
export const DOC_REPLACED = 'rteDocReplaced';
let sequence = 0;

const positive = (n: number | undefined, fallback: number) => (n !== undefined && n > 0 ? n : fallback);
const capture = (o: UploadOptions): Limits => ({
  adapter: o.adapter,
  transform: o.transform,
  accept: [...(o.accept ?? DEFAULT_ACCEPT)],
  maxInputBytes: positive(o.maxInputBytes, 20 * MB),
  maxBytes: positive(o.maxBytes, 5 * MB),
  concurrency: Math.floor(positive(o.concurrency, 2)) || 1,
  defaultAlt: o.defaultAlt ?? (() => null),
});

const dimsOf = (w: unknown, h: unknown): [number, number] | null =>
  Number.isInteger(w) && Number.isInteger(h) && (w as number) > 0 && (h as number) > 0 ? [w as number, h as number] : null;

// Right after the anchor's textblock, or the nearest ancestor boundary that can hold the node (a table cell holds block+).
function pointAfter(doc: PMNode, pos: number, type: NodeType): number | null {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    const index = $pos.indexAfter(d - 1);
    if ($pos.node(d - 1).canReplaceWith(index, index, type)) return $pos.after(d);
  }
  return null;
}

const anchorOf = (state: EditorState, batch: Batch): number | null => KEY.getState(state)?.anchors.get(batch) ?? null;

// A listener that throws must not stop the queue, so the error is rethrown outside it.
function guarded(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    queueMicrotask(() => {
      throw e;
    });
  }
}

// A failing discard must not hold back the abandoned event, which still hands the host the result.
async function quietDiscard(adapter: UploadAdapter, result: UploadResult, reason: AbandonReason): Promise<void> {
  try {
    await adapter.discard?.(result, reason);
  } catch {
    // nothing left to do here
  }
}

/** The queue, placeholders and insertion (PLAN §6.6). Created before the Editor exists, so it works through the plugin's own view. */
export const createUploads: CreateUploads = (ctx) => {
  let view: EditorView | null = null;
  let destroyed = false;
  let pending = 0;
  let inFlight = 0;
  let refreshQueued = false;
  let input: HTMLInputElement | null = null;
  const batches = new Set<Batch>();
  const waiting: { item: Item; grant(ok: boolean): void }[] = [];
  const blobs = new Set<string>();
  const widgets = new Map<HTMLElement, Item>();
  const subscribers = new Set<(pending: number) => void>();
  const handlers: { [K in keyof UploadEvents]: Set<(e: UploadEvents[K]) => void> } = { uploadInserted: new Set(), uploadAbandoned: new Set() };

  function emit<K extends keyof UploadEvents>(event: K, e: UploadEvents[K]): void {
    for (const fn of [...handlers[event]]) guarded(() => fn(e));
  }
  const emitPending = () => subscribers.forEach((fn) => guarded(() => fn(pending)));

  function revoke(url: string): void {
    if (blobs.delete(url)) URL.revokeObjectURL(url);
  }

  // ---------- placeholder ----------
  function paintBar(item: Item): void {
    const bar = item.bar;
    if (!bar) return;
    if (item.total !== null && item.total > 0) {
      bar.max = item.total;
      bar.value = item.loaded;
    } else {
      bar.removeAttribute('max');
      bar.removeAttribute('value');
    }
  }

  // The file name tells several simultaneous placeholders apart for a screen reader.
  function paintChrome(el: HTMLElement, item: Item): void {
    const l = ctx.labels();
    el.querySelector('progress')!.setAttribute('aria-label', `${l.uploading}: ${item.file.name}`);
    const cancel = el.querySelector('button')!;
    cancel.setAttribute('aria-label', `${l.cancel}: ${item.file.name}`);
    cancel.replaceChildren(ctx.icon('cancel'));
  }

  function widget(item: Item, v: EditorView): HTMLElement {
    const doc = v.dom.ownerDocument;
    const el = doc.createElement('span');
    el.dataset.rteSlot = 'upload';
    el.setAttribute('contenteditable', 'false');
    const img = doc.createElement('img');
    img.alt = '';
    const url = URL.createObjectURL(item.file);
    blobs.add(url);
    img.src = url;
    const bar = doc.createElement('progress');
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.addEventListener('click', () => {
      // The button is about to disappear; keep keyboard focus in the editor.
      if (doc.activeElement === cancel) v.focus();
      abandon(item, 'cancelled');
      ctx.notify('upload-cancelled', item.file);
    });
    el.append(img, bar, cancel);
    item.bar = bar;
    paintBar(item);
    paintChrome(el, item);
    widgets.set(el, item);
    return el;
  }

  function destroyWidget(node: Node): void {
    widgets.delete(node as HTMLElement);
    const img = (node as HTMLElement).querySelector('img');
    if (img) revoke(img.src);
  }

  // ---------- network slots ----------
  function pump(): void {
    for (let i = 0; i < waiting.length; ) {
      const w = waiting[i]!;
      if (w.item.settled) {
        waiting.splice(i, 1);
        w.grant(false);
      } else if (inFlight < w.item.limits.concurrency) {
        waiting.splice(i, 1);
        inFlight++;
        w.item.holding = true;
        w.grant(true);
      } else i++;
    }
  }
  const acquire = (item: Item) =>
    new Promise<boolean>((grant) => {
      waiting.push({ item, grant });
      pump();
    });
  function release(item: Item): void {
    if (item.holding) {
      item.holding = false;
      inFlight--;
    }
    pump();
  }

  // ---------- settling ----------
  // Widgets and finished batches are dropped in one transaction per microtask, never inside another transaction's listeners.
  function refresh(): void {
    if (refreshQueued || destroyed) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      if (!view || destroyed) return;
      const finished = [...batches].filter((b) => !b.items.length);
      for (const b of finished) batches.delete(b);
      view.dispatch(view.state.tr.setMeta(KEY, { drop: finished } satisfies Meta));
    });
  }

  function done(item: Item): void {
    const i = item.batch.items.indexOf(item);
    if (i >= 0) item.batch.items.splice(i, 1);
    pending--;
    release(item);
    refresh();
    emitPending();
    flush(item.batch);
  }

  function settle(item: Item): void {
    item.settled = true;
    done(item);
  }

  function fail(item: Item, code: NotifyCode): void {
    if (item.settled) return;
    ctx.notify(code, item.file);
    settle(item);
  }

  async function discardAbandoned(item: Item, result: UploadResult, reason: AbandonReason): Promise<void> {
    await quietDiscard(item.limits.adapter, result, reason);
    emit('uploadAbandoned', { id: item.id, result, reason });
  }

  function abandon(item: Item, reason: AbandonReason): void {
    if (item.settled) return;
    item.reason = reason;
    item.abort.abort();
    settle(item);
    if (item.result) void discardAbandoned(item, item.result, reason);
    else if (item.sent) emit('uploadAbandoned', { id: item.id, result: null, reason });
  }

  // ---------- insertion ----------
  function insertFailed(item: Item, result: UploadResult): void {
    ctx.notify('insert-failed', item.file);
    settle(item);
    void discardAbandoned(item, result, 'insert-failed');
  }

  function commit(item: Item, v: EditorView): void {
    const result = item.result!;
    item.batch.items.shift();
    const { state } = v;
    const type = state.schema.nodes.image!;
    // The adapter's answer is checked here, so a rejected src is one insert-failed and never reaches the guard.
    if (!imageSrc(result.src, !!ctx.preset.nodes.image?.dataUrls)) return insertFailed(item, result);
    const at = anchorOf(state, item.batch)!;
    const point = insertPoint(state.doc, at, type) ?? pointAfter(state.doc, at, type);
    if (point === null) return insertFailed(item, result);
    const [width, height] = dimsOf(result.width, result.height) ?? item.dims ?? [null, null];
    const node = type.create({ src: result.src, alt: result.alt ?? item.limits.defaultAlt(item.file) ?? null, width, height });
    // No selection change and no focus: an unrelated selection is only mapped.
    v.dispatch(state.tr.insert(point, node).setMeta(KEY, { anchor: [item.batch, point + node.nodeSize] } satisfies Meta));
    // The policy guard may have stripped it in an appended transaction.
    const placed = v.state.doc.nodeAt(point);
    if (placed?.type !== type || placed.attrs.src !== result.src) return insertFailed(item, result);
    item.settled = true;
    emit('uploadInserted', result);
    done(item);
  }

  // A finished file waits until every earlier file in its batch has inserted, failed or been cancelled.
  function flush(batch: Batch): void {
    const v = view;
    if (!v || destroyed || batch.flushing) return;
    batch.flushing = true;
    try {
      for (let item = batch.items[0]; item?.result && v.editable && anchorOf(v.state, batch) !== null; item = batch.items[0]) commit(item, v);
    } finally {
      batch.flushing = false;
    }
  }

  // ---------- one file ----------
  async function run(item: Item): Promise<void> {
    const { limits, file } = item;
    try {
      if (!(await accepted(file, limits.accept))) return fail(item, 'not-accepted');
      if (item.settled) return;
      if (file.size > limits.maxInputBytes) return fail(item, 'too-large');
      let out = file;
      if (limits.transform) {
        const r = await limits.transform(file, item.ctx);
        const t: { file: File; width?: number; height?: number } = 'file' in r ? r : { file: r };
        out = t.file;
        item.dims = dimsOf(t.width, t.height);
      }
      if (out.size > limits.maxBytes) return fail(item, 'too-large');
      if (!(await acquire(item))) return;
      let result: UploadResult;
      try {
        result = await limits.adapter.upload(out, item.ctx);
      } finally {
        release(item);
      }
      // Host code: a falsy or non-object answer would otherwise stall the whole batch.
      const answered = !!result && typeof result === 'object';
      if (item.settled) {
        // Cancelled, but the adapter answered anyway: the file exists and nothing will reference it.
        if (answered) void quietDiscard(limits.adapter, result, item.reason!);
        return;
      }
      if (!answered) return fail(item, 'upload-failed');
      // The guard trims an accepted src, so insert and compare the trimmed one.
      if (typeof result.src === 'string' && result.src !== result.src.trim()) result = { ...result, src: result.src.trim() };
      item.result = result;
      flush(item.batch);
    } catch {
      fail(item, 'upload-failed');
    }
  }

  function enqueue(files: readonly File[], source: UploadContext['source'], at?: number): void {
    const o = ctx.opts().upload;
    const v = view;
    if (!v || !o || !files.length) return;
    const limits = capture(o);
    const batch: Batch = { items: [], size: files.length, flushing: false };
    files.forEach((file, index) => {
      const abort = new AbortController();
      const id = `rte-upload-${++sequence}`;
      const item: Item = {
        id,
        file,
        index,
        batch,
        limits,
        abort,
        ctx: {
          id,
          source,
          signal: abort.signal,
          onProgress: (p) => {
            if (item.settled) return;
            item.loaded = p.loaded;
            item.total = p.total;
            paintBar(item);
          },
          onSent: () => {
            item.sent = true;
          },
        },
        sent: false,
        settled: false,
        reason: null,
        result: null,
        dims: null,
        loaded: 0,
        total: null,
        bar: null,
        holding: false,
      };
      batch.items.push(item);
    });
    pending += files.length;
    batches.add(batch);
    const anchor = Math.min(Math.max(at ?? v.state.selection.to, 0), v.state.doc.content.size);
    v.dispatch(v.state.tr.setMeta(KEY, { anchor: [batch, anchor] } satisfies Meta));
    emitPending();
    for (const item of [...batch.items]) void run(item);
  }

  const plugin = new Plugin<State>({
    key: KEY,
    state: {
      init: () => ({ anchors: new Map() }),
      apply(tr, prev) {
        const meta = tr.getMeta(KEY) as Meta | undefined;
        if (!prev.anchors.size && !meta?.anchor) return prev;
        const anchors = new Map<Batch, number | null>();
        const replaced = !!tr.getMeta(DOC_REPLACED);
        for (const [batch, at] of prev.anchors) {
          if (meta?.drop?.includes(batch)) continue;
          if (at === null || replaced) anchors.set(batch, null);
          else {
            // assoc -1: text typed at the anchor lands after the placeholders and images.
            const mapped = tr.mapping.mapResult(at, -1);
            anchors.set(batch, mapped.deletedAcross ? null : mapped.pos);
          }
        }
        if (meta?.anchor) anchors.set(...meta.anchor);
        return { anchors };
      },
    },
    props: {
      decorations(state) {
        const list: Decoration[] = [];
        for (const [batch, at] of KEY.getState(state)!.anchors) {
          if (at === null) continue;
          for (const item of batch.items) {
            // Negative sides draw a widget before a cursor at its position, so text typed there stays after every placeholder;
            // index - size keeps the batch in input order (prosemirror-view decoration.ts, widget spec side).
            list.push(
              Decoration.widget(at, (dv) => widget(item, dv), {
                key: item.id,
                side: item.index - batch.size,
                stopEvent: () => true,
                ignoreSelection: true,
                destroy: destroyWidget,
              }),
            );
          }
        }
        return list.length ? DecorationSet.create(state.doc, list) : null;
      },
    },
    view(v) {
      view = v;
      return {
        destroy() {
          if (view === v) view = null;
        },
      };
    },
  });

  function pick(): void {
    const o = ctx.opts().upload;
    if (!o) return;
    if (!input) {
      const el = ctx.root.ownerDocument.createElement('input');
      el.type = 'file';
      el.hidden = true;
      el.multiple = true;
      el.addEventListener('change', () => {
        // Reading before the reset: clearing the value empties the live FileList.
        enqueue(Array.from(el.files ?? []), 'picker');
        el.value = '';
      });
      ctx.root.append(el);
      input = el;
    }
    input.accept = (o.accept ?? DEFAULT_ACCEPT).join(',');
    input.click();
  }

  function abortAll(): void {
    for (const batch of batches) for (const item of [...batch.items]) abandon(item, 'cancelled');
  }

  return {
    plugin,
    get pending() {
      return pending;
    },
    enabled: () => !!ctx.opts().upload,
    enqueue,
    pick,
    subscribe(fn) {
      subscribers.add(fn);
      return () => void subscribers.delete(fn);
    },
    on(event, fn) {
      handlers[event].add(fn);
      return () => void handlers[event].delete(fn);
    },
    abortAll,
    sync() {
      const v = view;
      if (!v) return;
      for (const batch of batches) {
        if (anchorOf(v.state, batch) === null) for (const item of [...batch.items]) abandon(item, 'anchor-lost');
      }
    },
    editable(on) {
      if (on) batches.forEach(flush);
    },
    options(changed) {
      if (changed.has('labels') || changed.has('icons')) widgets.forEach((item, el) => paintChrome(el, item));
    },
    destroy() {
      destroyed = true;
      for (const batch of batches) for (const item of [...batch.items]) abandon(item, 'destroyed');
      blobs.forEach((u) => URL.revokeObjectURL(u));
      blobs.clear();
      widgets.clear();
      input?.remove();
      input = null;
    },
  };
};
