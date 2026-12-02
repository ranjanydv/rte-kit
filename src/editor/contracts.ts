// Shared types for the editor packages. Public ones are re-exported from src/index.ts; the rest are internal.
import type { AnyExtension, Editor } from '@tiptap/core';
import type { Plugin, Transaction } from '@tiptap/pm/state';
import type { Level, Preset, RteNode } from '../schema/types';
import type { AbandonReason, UploadOptions, UploadResult, UploadSource } from '../upload/types';

export type { AbandonReason, MultipartPostOptions, UploadAdapter, UploadContext, UploadOptions, UploadResult, UploadSource } from '../upload/types';

// ---------- public (PLAN §6.2) ----------
export type Format = 'html' | 'json';
export type Value<F extends Format> = F extends 'json' ? RteNode : string;

/** A string is trusted developer SVG (never document data), parsed as image/svg+xml with an <svg> root. */
export type IconInput = string | Element | (() => Element);
export type IconKey =
  | 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'bulletList' | 'orderedList' | 'blockquote'
  | 'horizontalRule' | 'link' | 'unlink' | 'image' | 'table' | 'rowAddBefore' | 'rowAddAfter' | 'rowDelete'
  | 'colAddBefore' | 'colAddAfter' | 'colDelete' | 'mergeCells' | 'splitCell' | 'headerRow' | 'tableDelete'
  | 'clearFormatting' | 'undo' | 'redo' | 'fullscreen' | 'exitFullscreen' | 'remove' | 'cancel';
export type LabelKey =
  | IconKey | 'block' | 'paragraph' | 'toolbar' | 'bubbleMenu' | 'imageMenu' | 'tableMenu' | 'linkDialog'
  | 'linkUrl' | 'linkNewTab' | 'linkFollow' | 'apply' | 'altText' | 'uploading' | 'tableRegion'
  | GroupKey;
/**
 * Names of the toolbar's separator-delimited groups. A group takes the key of its first built-in control;
 * a group made only of host ToolbarItems is named `groupOther`.
 */
export type GroupKey = 'groupText' | 'groupFormat' | 'groupClear' | 'groupLists' | 'groupInsert' | 'groupHistory' | 'groupView' | 'groupOther';
export type Labels = Record<LabelKey, string> & { heading(level: Level): string };

export type NotifyCode =
  | 'unsafe-url' | 'invalid-content' | 'not-accepted' | 'too-large' | 'upload-failed' | 'upload-cancelled'
  | 'files-not-allowed' | 'insert-failed';
export interface NotifyEvent { type: 'info' | 'success' | 'error'; message: string; code: NotifyCode; file?: File }
export type Notify = (e: NotifyEvent) => void;

export type BuiltinItem =
  | 'block' | 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'bulletList' | 'orderedList' | 'blockquote'
  | 'horizontalRule' | 'link' | 'image' | 'table' | 'clearFormatting' | 'undo' | 'redo' | 'fullscreen';
/** Built-ins absent from editor.schema are hidden automatically (B11). */
export interface ToolbarItem {
  id: string;
  label: string;
  icon?: IconInput;
  isActive?(editor: Editor): boolean;   // present → toggle button with aria-pressed
  isEnabled?(editor: Editor): boolean;  // always ANDed with editor.isEditable (B12); false → aria-disabled
  run(editor: Editor): void;
}
export type ItemRef = BuiltinItem | ToolbarItem | '|';
export type ToolbarConfig = ItemRef[] | ((defaults: ItemRef[], preset: Preset) => ItemRef[]);

export interface EditorOptions<F extends Format = 'html'> {
  element: HTMLElement;
  preset: Preset;
  value?: string | RteNode;               // string = HTML, object = JSON (B22)
  format?: F;                             // default 'html' (D9)
  onChange?(value: Value<F>, instance: RteInstance<F>): void;
  onBlur?(instance: RteInstance<F>): void;   // fires when focus leaves the root, not on moves into the toolbar or popovers
  onModEnter?(): boolean | void;          // returning false lets the key fall through
  editable?: boolean;
  placeholder?: string;
  attributes?: Record<string, string>;    // on the textbox (B20)
  toolbar?: ToolbarConfig | false;
  bubbleMenu?: ItemRef[] | false;         // default ['bold','italic','underline','link']
  imageMenu?: boolean;
  tableMenu?: boolean;                    // both default true when the preset has the node
  fullscreen?: boolean;                   // default true
  icons?: Partial<Record<IconKey, IconInput>>;
  labels?: Partial<Labels>;
  notify?: Notify;
  resolveSrc?(src: string): string | null;
  upload?: UploadOptions;
  onFiles?(files: File[], source: 'paste' | 'drop'): boolean;
  extensions?: AnyExtension[];
}
export type LiveKey =
  | 'onChange' | 'onBlur' | 'onModEnter' | 'notify' | 'onFiles' | 'labels' | 'icons' | 'resolveSrc' | 'upload' | 'placeholder' | 'attributes';
export type LiveOptions<F extends Format = 'html'> = Pick<EditorOptions<F>, LiveKey>;

export interface AbandonEvent { id: string; result: UploadResult | null; reason: AbandonReason }
export interface UploadEvents { uploadInserted: UploadResult; uploadAbandoned: AbandonEvent }
export interface UploadsHandle { readonly pending: number; abortAll(): void; subscribe(fn: (pending: number) => void): () => void }

export interface RteInstance<F extends Format = 'html'> {
  readonly editor: Editor;
  readonly root: HTMLElement;
  getValue(): Value<F>;                  // throws while an initial-load error holds
  setValue(v: string | RteNode): void;
  setEditable(v: boolean): void;         // no emit (B2); toolbar inert, menus closed (B12)
  setOptions(p: Partial<LiveOptions<F>>): void;
  focus(at?: 'start' | 'end'): void;
  clearHistory(): void;                  // B9
  isEmpty(): boolean;                    // B32
  readonly uploads: UploadsHandle;
  on<K extends keyof UploadEvents>(event: K, fn: (e: UploadEvents[K]) => void): () => void;
  destroy(): void;
}
export type CreateEditor = <F extends Format = 'html'>(options: EditorOptions<F>) => RteInstance<F>;
export type ToExtensions = (preset: Preset, o?: { resolveSrc?: (s: string) => string | null }) => AnyExtension[];

// ---------- internal (not exported from src/index.ts) ----------
/**
 * DOM contract (styles.css and tests rely on it):
 * root = options.element [data-rte-slot=root] [data-rte-disabled] [data-rte-fullscreen] [data-rte-theme] (host-set)
 *   div[data-rte-slot=toolbar][role=toolbar] > button[data-rte-slot=button|fullscreen][data-rte-item=<id>] > span[data-rte-icon=<key>][aria-hidden]
 *                                            | select[data-rte-slot=select] | span[data-rte-slot=separator][role=separator]
 *   div[data-rte-slot=content]  (the scroller) > div.ProseMirror[data-rte-content][role=textbox][aria-multiline=true]
 *     widget span[data-rte-slot=upload][contenteditable=false] > img(blob preview) + progress + button(cancel)
 *     inline decoration [data-rte-target] over the link range while the link popover is open (B36)
 *   div[popover=manual][role=toolbar][data-rte-slot=bubble|image-menu|table-menu]
 *   dialog[popover=manual][data-rte-slot=link-popover]  (no <form>: the editor sits inside host forms)
 *   input[type=file][hidden]  (upload picker)
 * [data-rte-active] on a popover = positioned on screen; absent while its anchor is scrolled out (hidden, not closed).
 * Open state is tracked in JS. Never query :popover-open (jsdom cannot).
 */
export type Slot =
  | 'root' | 'toolbar' | 'button' | 'select' | 'separator' | 'content' | 'bubble' | 'image-menu' | 'table-menu'
  | 'link-popover' | 'upload' | 'fullscreen';

/** Lifecycle hooks create.ts calls on every mounted part. */
export interface Part {
  sync?(tr: Transaction): void;                      // after every transaction; touch the DOM only on change
  editable?(on: boolean): void;
  options?(changed: ReadonlySet<LiveKey>): void;     // labels/icons/upload/... swapped through setOptions
  destroy(): void;
}

/** Options resolved once at createEditor (not live). */
export interface Config {
  format: Format;
  toolbar: readonly ItemRef[] | false;
  bubbleMenu: readonly ItemRef[] | false;
  imageMenu: boolean;
  tableMenu: boolean;
  fullscreen: boolean;
}

export interface Anchor { top: number; left: number; bottom: number; right: number }
export interface OverlayEntry {
  readonly kind: 'menu' | 'dialog';
  readonly el: HTMLElement;
  close(): void;              // hides it and, for Escape, returns focus to the editor
  focus?(): boolean;          // Alt+F10 target; false when nothing focusable
}
export interface Overlays extends Part {
  sync(): void;                         // reposition open overlays (also after a layout change with no transaction)
  push(o: OverlayEntry): void;          // on open; the last pushed is the innermost
  remove(o: OverlayEntry): void;        // on close
  top(): OverlayEntry | undefined;
  closeAll(): void;
  /** Positions el below the anchor (flip above, clamp 8px), coalesced to one update per frame. Returns stop. */
  track(el: HTMLElement, anchor: () => Anchor | null): () => void;
}
export interface ToolbarControl extends Part { readonly el: HTMLElement; focus(itemId?: string): boolean }
export interface LinkControl extends Part { readonly isOpen: boolean; open(): void; close(restoreFocus: boolean): void }
export interface FullscreenControl extends Part { readonly active: boolean; enter(): void; exit(): void; toggle(): void }
export interface UploadController extends Part {
  readonly plugin: Plugin;            // placeholder decorations and anchor mapping
  readonly pending: number;
  enabled(): boolean;                 // live opts().upload is set
  enqueue(files: readonly File[], source: UploadSource, at?: number): void;   // at: drop position; default selection.to
  pick(): void;                       // opens the hidden file input
  subscribe(fn: (pending: number) => void): () => void;
  on<K extends keyof UploadEvents>(event: K, fn: (e: UploadEvents[K]) => void): () => void;
  abortAll(): void;
}

export interface Ctx {
  readonly editor: Editor;            // throws before the Editor exists; plugins use their `view` argument instead
  readonly root: HTMLElement;
  readonly scroller: HTMLElement;     // [data-rte-slot=content]
  readonly textbox: HTMLElement;      // editor.view.dom
  readonly textboxId: string;         // attributes.id or generated
  readonly preset: Preset;
  readonly config: Readonly<Config>;
  opts(): Readonly<LiveOptions<Format>>;
  labels(): Labels;                   // defaults merged with opts().labels
  icon(key: IconKey): HTMLElement;    // fresh span[data-rte-icon] each call, honouring opts().icons
  notify(code: NotifyCode, file?: File): void;
  readonly overlays: Overlays;
  toolbar: ToolbarControl | null;
  link: LinkControl | null;
  fullscreen: FullscreenControl | null;
  upload: UploadController | null;    // null when the preset has no image node
}

export interface ButtonDef {
  kind: 'button';
  id: string;                          // data-rte-item
  label(l: Labels): string;
  icon?: IconKey;
  customIcon?: IconInput;              // host ToolbarItem.icon
  activeIcon?: IconKey;                // fullscreen swaps to exitFullscreen; the label stays
  slot?: 'button' | 'fullscreen';
  group?: GroupKey;                    // names the toolbar group this control opens
  isActive?(e: Editor): boolean;
  isEnabled?(e: Editor): boolean;
  isOpen?(e: Editor): boolean;         // present → opens a dialog: aria-haspopup="dialog" and aria-expanded follow it
  run(e: Editor): void;
}
export interface SelectDef {
  kind: 'select';
  id: string;
  group?: GroupKey;
  label(l: Labels): string;
  options(l: Labels): readonly { value: string; label: string }[];
  value(e: Editor): string;
  choose(e: Editor, value: string): void;
  isEnabled?(e: Editor): boolean;
}
export interface SeparatorDef { kind: 'separator' }
export type ControlDef = ButtonDef | SelectDef | SeparatorDef;
export interface Controls extends Part { readonly items: readonly HTMLElement[] }   // focusable controls in DOM order

// Module surface: each file exports exactly this name with this type.
export type RenderControls = (ctx: Ctx, defs: readonly ControlDef[], host: HTMLElement) => Controls;   // controls.ts renderControls
export type ResolveItems = (ctx: Ctx, refs: readonly ItemRef[]) => ControlDef[];                       // items.ts resolveItems (+ DEFAULT_TOOLBAR, DEFAULT_BUBBLE: ItemRef[])
export type BuildIcon = (key: IconKey, override?: IconInput) => HTMLElement;                         // icons.ts buildIcon
export type IconFrom = (input: IconInput) => Element;                                               // icons.ts iconFrom (TypeError on a non-<svg> string)
export type MountToolbar = (ctx: Ctx, refs: readonly ItemRef[]) => ToolbarControl;                   // toolbar.ts mountToolbar
export type MountOverlays = (ctx: Ctx) => Overlays;                                                  // overlays.ts mountOverlays
export type MountMenus = (ctx: Ctx) => Part;                                                         // menus.ts mountMenus
export type MountLinkPopover = (ctx: Ctx) => LinkControl;                                            // link-popover.ts mountLinkPopover
export type LinkPlugin = (ctx: Ctx) => Plugin;                                                       // link-popover.ts linkPlugin (B36 decoration)
export type MountFullscreen = (ctx: Ctx) => FullscreenControl;                                       // fullscreen.ts mountFullscreen
export type PastePlugin = (ctx: Ctx) => Plugin;                                                      // paste.ts pastePlugin
export type CreateUploads = (ctx: Ctx) => UploadController;                                          // upload-plugin.ts createUploads
export type GuardPlugin = (ctx: Ctx) => Plugin;                                                      // policy-guard.ts guardPlugin
export type CtxOf = (i: RteInstance<Format>) => Ctx | undefined;                                     // create.ts ctxOf (tests only)
// labels.ts: DEFAULT_LABELS: Labels; MESSAGES: Record<NotifyCode, string> (English; hosts translate by `code`); mergeLabels(p?: Partial<Labels>): Labels.
// Notify type: 'info' for upload-cancelled, 'error' for every other code.
