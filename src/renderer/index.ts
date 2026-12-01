import { presets } from '../schema/presets';
import type { Level, LinkRule, Preset, RteMark, RteNode } from '../schema/types';
import { h, htmlEmit } from './html';
import { createIds, slugify } from './outline';
import type { Emit, HeadingIdOptions, Html, HtmlOverride, Prepared, RenderOptions } from './types';
import { walk, type WalkOptions } from './walk';

const none = () => undefined;
const nullEmit: Emit<undefined> = { el: none, text: none, link: none, img: none, heading: none, table: none, cell: none };

// A stored doc always has a type, so a stray `kind` on a doc root cannot pass for a Prepared.
const isPrepared = (x: Prepared | RteNode): x is Prepared => x.kind === 'rte-prepared' && !('type' in x);

/**
 * One pass over the document: heading ids and the outline, so the body and a table of contents share it. Both stay empty unless `headingIds` is set.
 * Render only a Prepared that came from your own `prepare()`, never one read from user-writable JSON.
 */
export function prepare(doc: RteNode, o: { preset: Preset; headingIds?: boolean | HeadingIdOptions }): Prepared {
  const g = createIds(o.headingIds ?? false);
  walk(doc, nullEmit, { preset: o.preset, tableLabel: '', id: g.next });
  return { kind: 'rte-prepared', doc, outline: g.outline(), ids: g.ids, preset: o.preset.name };
}

export type RenderWithOptions<T> = Omit<RenderOptions, 'nodeOverrides' | 'classNames'> & Pick<WalkOptions<T>, 'overrides'>;

/** The shared entry point for output formats: /renderer/react builds its elements through it. */
export function renderWith<T>(input: Prepared | RteNode, o: RenderWithOptions<T>, emit: Emit<T>): T[] {
  if (!input || typeof input !== 'object') throw new TypeError('rte: content must be a document or Prepared');
  let id: WalkOptions<T>['id'];
  let doc: RteNode;
  if (isPrepared(input)) {
    if (o.preset.name !== input.preset) throw new Error('rte: preset mismatch');
    doc = input.doc;
    // Stored JSON can forge a Prepared, so only slugify-shaped ids are emitted, once each, and render-time headingIds still limits them.
    const ids: readonly unknown[] = Array.isArray(input.ids) ? input.ids : [];
    const opt = typeof o.headingIds === 'object' ? o.headingIds : undefined;
    const reserved = new Set(opt?.reservedIds);
    const seen = new Set<string>();
    id = (i, level) => {
      const v = ids[i];
      if (o.headingIds === false || (opt?.levels && !opt.levels.includes(level))) return undefined;
      if (typeof v !== 'string' || slugify(v) !== v || reserved.has(v) || seen.has(v)) return undefined;
      seen.add(v);
      return v;
    };
  } else {
    doc = input;
    id = createIds(o.headingIds ?? false).next;
  }
  return walk(doc, emit, { ...o, tableLabel: o.labels?.tableRegion ?? 'Table', id });
}

/**
 * A Prepared should come from the host's own `prepare()`. Throws RangeError beyond the depth and node limits,
 * and TypeError or Error for malformed input (not a document, or a preset mismatch). Render-time `headingIds` false, `levels` and `reservedIds` also limit a Prepared's ids.
 */
export function renderToHtml(input: Prepared, o: Omit<RenderOptions, 'headingIds'>): string;
export function renderToHtml(input: RteNode, o: RenderOptions): string;
export function renderToHtml(input: Prepared | RteNode, o: RenderOptions): string {
  // No prototype, so a node type named __proto__ is an ordinary key.
  const overrides: NonNullable<WalkOptions<string>['overrides']> = Object.create(null);
  for (const [type, fn] of Object.entries(o.nodeOverrides ?? {})) {
    if (fn) overrides[type] = (node, kids, attrs) => fn(node, kids.join(''), { attrs, h });
  }
  const html = renderWith(input, { ...o, overrides }, htmlEmit(o.classNames)).join('');
  return o.classNames?.root ? h.el('div', { class: o.classNames.root, 'data-rte-content': true }, html) : html;
}

export { presets };
export type { Level, LinkRule, Preset, RteMark, RteNode };
export type { Emit, HeadingIdOptions, Html, HtmlOverride, Prepared, RenderOptions };
export type { Attrs, CellProps, ImgProps, LinkProps, OutlineEntry } from './types';
