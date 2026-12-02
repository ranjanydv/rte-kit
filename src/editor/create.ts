import { Editor, Extension, getHTMLFromFragment, type AnyExtension } from '@tiptap/core';
import { history } from '@tiptap/pm/history';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Dropcursor, Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions';
import { toExtensions } from '../schema/to-extensions';
import type { Preset, RteNode } from '../schema/types';
import type {
  Config, CreateEditor, Ctx, CtxOf, Format, LiveKey, LiveOptions, NotifyCode, Part, RteInstance, UploadEvents, Value,
} from './contracts';
import { mountFullscreen } from './fullscreen';
import { buildIcon, iconFrom } from './icons';
import { DEFAULT_BUBBLE, DEFAULT_TOOLBAR } from './items';
import { MESSAGES, mergeLabels } from './labels';
import { linkPlugin, mountLinkPopover } from './link-popover';
import { mountMenus } from './menus';
import { mountOverlays } from './overlays';
import { parseHtml, type DomWindow } from './parse-html';
import { pastePlugin } from './paste';
import { cleanDoc, guardPlugin, loadJson } from './policy-guard';
import { mountToolbar } from './toolbar';
import { DOC_REPLACED, createUploads } from './upload-plugin';

const HISTORY = { depth: 100, newGroupDelay: 500 };

// ProseMirror prevents the default of every Escape (keyCode 27). Skipping its handling lets the root's Escape stack
// decide, so a key the editor does not use still closes a native host <dialog>.
const escapeToRoot = () => new Plugin({ props: { handleDOMEvents: { keydown: (_view, e) => (e as KeyboardEvent).key === 'Escape' } } });
const contexts = new WeakMap<object, Ctx>();
let sequence = 0;

export const ctxOf: CtxOf = (i) => contexts.get(i);

// No text and no image or horizontal rule anywhere (B32).
function isEmptyDoc(doc: PMNode): boolean {
  let content = false;
  doc.descendants((n) => {
    if (content) return false;
    if ((n.isText && n.text) || n.type.name === 'image' || n.type.name === 'horizontalRule') content = true;
    return !content;
  });
  return !content;
}

// A bad override must throw before it reaches live state or the DOM, or every later icon build would throw too.
function checkIcons(icons: Record<string, unknown> | undefined): void {
  for (const [k, v] of Object.entries(icons ?? {})) if (v !== undefined) iconFrom(v as Parameters<typeof iconFrom>[0], k);
}

function validate(o: unknown): void {
  const opts = o as { element?: unknown; preset?: Preset; format?: unknown; value?: unknown; icons?: Record<string, unknown> } | null;
  const win = (opts?.element as Node | undefined)?.ownerDocument?.defaultView as (Window & typeof globalThis) | null | undefined;
  if (!win || !(opts!.element instanceof win.HTMLElement)) throw new TypeError('rte: options.element must be an HTMLElement');
  const p = opts!.preset;
  if (!p || typeof p.name !== 'string' || typeof p.nodes !== 'object' || typeof p.marks !== 'object') {
    throw new TypeError('rte: options.preset must be a preset (name, nodes, marks)');
  }
  if (opts!.format !== undefined && opts!.format !== 'html' && opts!.format !== 'json') throw new TypeError("rte: options.format must be 'html' or 'json'");
  const v = opts!.value;
  if (v !== undefined && typeof v !== 'string' && (typeof v !== 'object' || v === null)) throw new TypeError('rte: options.value must be an HTML string or a JSON document');
  checkIcons(opts!.icons);
}

function resolveConfig(o: Parameters<CreateEditor>[0]): Config {
  const t = o.toolbar;
  return {
    format: o.format ?? 'html',
    toolbar: t === false ? false : typeof t === 'function' ? t([...DEFAULT_TOOLBAR], o.preset) : (t ?? DEFAULT_TOOLBAR),
    bubbleMenu: o.bubbleMenu === false ? false : (o.bubbleMenu ?? DEFAULT_BUBBLE),
    imageMenu: (o.imageMenu ?? true) && !!o.preset.nodes.image,
    tableMenu: (o.tableMenu ?? true) && !!o.preset.nodes.table,
    fullscreen: o.fullscreen ?? true,
  };
}

export const createEditor: CreateEditor = <F extends Format = 'html'>(options: Parameters<CreateEditor>[0] & { format?: F }) => {
  validate(options);
  const { element: root, preset } = options;
  const doc = root.ownerDocument;
  const config = resolveConfig(options);
  const format = config.format;

  const live: { -readonly [K in LiveKey]?: LiveOptions<Format>[K] } = {
    onChange: options.onChange as LiveOptions<Format>['onChange'],
    onBlur: options.onBlur as LiveOptions<Format>['onBlur'],
    onModEnter: options.onModEnter,
    notify: options.notify,
    onFiles: options.onFiles,
    labels: options.labels,
    icons: options.icons,
    resolveSrc: options.resolveSrc,
    upload: options.upload,
    placeholder: options.placeholder,
    attributes: options.attributes,
  };
  let labels = mergeLabels(live.labels);
  let editor: Editor | undefined;
  let loadError: Error | null = null;
  let wantEditable = options.editable ?? true;
  const applied = () => wantEditable && !loadError;

  const scroller = doc.createElement('div');
  scroller.dataset.rteSlot = 'content';
  root.dataset.rteSlot = 'root';
  root.append(scroller);
  const textboxId = options.attributes?.id ?? `rte-${++sequence}`;

  type Mutable<T> = { -readonly [K in keyof T]: T[K] };
  const ctx: Mutable<Ctx> = {
    get editor() {
      if (!editor) throw new Error('rte: the editor is not ready yet, use the view a plugin receives');
      return editor;
    },
    root,
    scroller,
    get textbox() {
      return ctx.editor.view.dom as HTMLElement;
    },
    textboxId,
    preset,
    config,
    opts: () => live as Readonly<LiveOptions<Format>>,
    labels: () => labels,
    icon: (key) => buildIcon(key, live.icons?.[key]),
    notify(code: NotifyCode, file?: File) {
      live.notify?.({ type: code === 'upload-cancelled' ? 'info' : 'error', message: MESSAGES[code], code, ...(file && { file }) });
    },
    overlays: undefined as never,
    toolbar: null,
    link: null,
    fullscreen: null,
    upload: null,
  };

  const parts: Part[] = [];
  const mount = <T extends Part>(p: T): T => (parts.push(p), p);
  ctx.overlays = mount(mountOverlays(ctx));
  if (config.fullscreen) ctx.fullscreen = mount(mountFullscreen(ctx));
  if (preset.marks.link) ctx.link = mount(mountLinkPopover(ctx));
  if (preset.nodes.image) ctx.upload = mount(createUploads(ctx));

  // Documents are immutable, so the last serialization asked for stays right for as long as the doc object does.
  // The key is the output string (JSON stringified); it is what setValue compares against.
  let memo: { doc: PMNode; key: string } | null = null;
  const serialize = (d: PMNode): string =>
    format === 'json' ? JSON.stringify(d.toJSON()) : isEmptyDoc(d) ? '' : getHTMLFromFragment(d.content, d.type.schema);
  const keyOf = (d: PMNode): string => {
    if (memo?.doc !== d) memo = { doc: d, key: serialize(d) };
    return memo.key;
  };
  const valueOf = (d: PMNode): Value<F> => {
    if (format !== 'json') return keyOf(d) as Value<F>;
    // The host owns what it gets, so a cached key is parsed afresh and never shared.
    if (memo?.doc === d) return JSON.parse(memo.key) as Value<F>;
    const v = d.toJSON();
    memo = { doc: d, key: JSON.stringify(v) };
    return v as Value<F>;
  };

  // Raw value to a cleaned node. null is a failed load (JSON that does not fit the schema).
  const normalize = (v: string | RteNode): { doc: PMNode; unsafe: number; pruned: number } | null => {
    const schema = ctx.editor.schema;
    let parsed: PMNode;
    let pruned = 0;
    if (typeof v === 'string') parsed = parseHtml(v, schema, doc.defaultView as unknown as DomWindow);
    else {
      try {
        const r = loadJson(v, schema);
        parsed = r.doc;
        pruned = r.removed;
      } catch {
        return null;
      }
    }
    const cleaned = cleanDoc(parsed, preset);
    return { doc: cleaned.doc, unsafe: cleaned.removed, pruned };
  };

  // The meta stops core emitting 'update', which would echo the host's own value back to it.
  const replace = (d: PMNode, key?: string) => {
    const view = ctx.editor.view;
    // The upload plugin reads the meta: a position at the very end of the old document is not reported as deleted by mapping.
    view.dispatch(
      view.state.tr.replaceWith(0, view.state.doc.content.size, d.content).setMeta('preventUpdate', true).setMeta('addToHistory', false).setMeta(DOC_REPLACED, true),
    );
    // Seeds the cache, unless another plugin reshaped the document on the way in.
    if (key !== undefined && view.state.doc.eq(d)) memo = { doc: view.state.doc, key };
  };

  const hostKeys = Extension.create({
    name: 'rteHost',
    priority: 1000,
    addKeyboardShortcuts: () => ({
      // Beats core's Mod-Enter (exitCode); with no handler the key falls through.
      'Mod-Enter': () => (live.onModEnter ? live.onModEnter() !== false : false),
    }),
    addProseMirrorPlugins: () =>
      [guardPlugin(ctx), pastePlugin(ctx), escapeToRoot(), preset.marks.link && linkPlugin(ctx), ctx.upload?.plugin].filter((p): p is Plugin => !!p),
  });

  const extensions: AnyExtension[] = [
    ...toExtensions(preset, { resolveSrc: (s) => (live.resolveSrc ? live.resolveSrc(s) : s) }),
    UndoRedo.configure(HISTORY),
    Dropcursor,
    Gapcursor,
    Placeholder.configure({ placeholder: () => live.placeholder ?? '' }),
    hostKeys,
    ...(options.extensions ?? []),
  ];

  editor = new Editor({
    element: scroller,
    injectCSS: false,
    extensions,
    editable: applied(),
    editorProps: {
      attributes: () => ({
        'aria-multiline': 'true',
        'data-rte-content': '',
        ...(live.placeholder && applied() && { 'aria-placeholder': live.placeholder }),
        ...live.attributes,
        // The id is what aria-controls on the toolbar points at, so it cannot change after create.
        id: textboxId,
      }),
    },
  });

  // Initial value: the same pipeline as setValue, applied before anything can emit.
  if (options.value !== undefined) {
    const r = normalize(options.value);
    if (r) {
      replace(r.doc);
      if (r.unsafe) ctx.notify('unsafe-url');
      if (r.pruned) ctx.notify('invalid-content');
    } else {
      loadError = new Error('rte: the initial value does not fit the preset, the editor is read-only and holds no content');
      editor.setEditable(false, false);
      ctx.notify('invalid-content');
    }
  }
  const syncRoot = () => root.toggleAttribute('data-rte-disabled', !applied());
  syncRoot();

  editor.on('update', () => {
    if (!loadError) live.onChange?.(valueOf(ctx.editor.state.doc), instance);
  });
  editor.on('transaction', ({ transaction }) => parts.forEach((p) => p.sync?.(transaction)));

  if (config.toolbar) ctx.toolbar = mount(mountToolbar(ctx, config.toolbar));
  mount(mountMenus(ctx));

  const onFocusOut = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (!to || !root.contains(to)) live.onBlur?.(instance);
  };
  root.addEventListener('focusout', onFocusOut);

  const noop = () => {};
  const uploads = {
    get pending() {
      return ctx.upload?.pending ?? 0;
    },
    abortAll: () => ctx.upload?.abortAll(),
    subscribe: (fn: (pending: number) => void) => ctx.upload?.subscribe(fn) ?? noop,
  };

  const instance: RteInstance<F> = {
    get editor() {
      return ctx.editor;
    },
    root,
    getValue() {
      if (loadError) throw loadError;
      return valueOf(ctx.editor.state.doc);
    },
    setValue(v) {
      const r = normalize(v);
      if (!r) {
        ctx.notify('invalid-content');
        return;
      }
      const key = serialize(r.doc);
      if (!loadError && key === keyOf(ctx.editor.state.doc)) return;
      replace(r.doc, key);
      if (loadError) {
        loadError = null;
        ctx.editor.setEditable(wantEditable, false);
        syncRoot();
        parts.forEach((p) => p.editable?.(applied()));
      }
      if (r.unsafe) ctx.notify('unsafe-url');
      if (r.pruned) ctx.notify('invalid-content');
    },
    setEditable(v) {
      wantEditable = v;
      if (loadError) return;
      ctx.editor.setEditable(v, false);
      syncRoot();
      parts.forEach((p) => p.editable?.(v));
    },
    setOptions(p) {
      const changed = new Set(Object.keys(p) as LiveKey[]);
      checkIcons(p.icons);
      Object.assign(live, p);
      if (changed.has('labels')) labels = mergeLabels(live.labels);
      const e = ctx.editor;
      if (changed.has('resolveSrc')) e.createNodeViews();
      // A meta-only transaction redraws the placeholder decoration, aria-placeholder and the textbox attributes.
      if (changed.has('placeholder') || changed.has('attributes')) e.view.dispatch(e.state.tr.setMeta('rtePlaceholder', true));
      parts.forEach((part) => part.options?.(changed));
    },
    focus(at) {
      ctx.editor.commands.focus(at ?? null);
    },
    clearHistory() {
      // TipTap has no reset command, so the plugin is replaced by a fresh one.
      ctx.editor.unregisterPlugin('history');
      ctx.editor.registerPlugin(history(HISTORY));
    },
    isEmpty: () => isEmptyDoc(ctx.editor.state.doc),
    uploads,
    on<K extends keyof UploadEvents>(event: K, fn: (e: UploadEvents[K]) => void) {
      return ctx.upload?.on(event, fn) ?? noop;
    },
    destroy() {
      root.removeEventListener('focusout', onFocusOut);
      for (const p of [...parts].reverse()) p.destroy();
      ctx.editor.destroy();
      scroller.remove();
      for (const a of ['data-rte-slot', 'data-rte-disabled', 'data-rte-fullscreen']) root.removeAttribute(a);
      contexts.delete(instance);
    },
  };
  contexts.set(instance, ctx);
  return instance;
};
