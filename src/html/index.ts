import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { parseHtml, type DomWindow } from '../editor/parse-html';
import type { Preset, RteNode } from '../schema/types';
import { toExtensions } from '../schema/to-extensions';

export type { DomWindow };

const schemas = new WeakMap<Preset, Schema>();

/** The editor's HTML parse without an editor. On the server pass a DOM window (happy-dom or jsdom). */
export function htmlToJson(html: string, preset: Preset, o?: { window?: DomWindow }): RteNode {
  const win = o?.window ?? (globalThis as { window?: DomWindow }).window;
  if (!win) throw new TypeError('rte: htmlToJson has no DOM here, pass o.window (a happy-dom or jsdom window)');
  let schema = schemas.get(preset);
  if (!schema) {
    schema = getSchema(toExtensions(preset));
    schemas.set(preset, schema);
  }
  return parseHtml(html, schema, win).toJSON() as RteNode;
}
