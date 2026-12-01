import type { RteMark, RteNode } from './types';

export const MAX_DEPTH = 64;
export const MAX_NODES = 50_000;

export type AttrSpec = Record<string, { default: unknown; valid?: (v: unknown) => boolean }>;
export type AttrRules = Record<string, AttrSpec>;
// What a preset allows, passed in so this file needs no runtime import (D8).
export interface Shape {
  node(type: string): boolean;
  mark(type: string): boolean;
  rank(type: string): number;
}
export interface PruneState {
  nodes: number;
  removed: number;
}

const int = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

// Value rules both sides share. Image sizes also accept digit strings, since hand-written or older JSON stores them
// that way; this is looser than the integer-or-null of PLAN §7.1.
const size = (v: unknown) => (typeof v === 'string' ? /^[1-9]\d{0,6}$/.test(v) && Number(v) <= 1e6 : int(1, 1e6)(v));
export const SHARED_VALID = {
  level: int(1, 6), // heading
  span: int(1, 100), // tableCell and tableHeader colspan and rowspan
  align: (v: unknown) => v === 'left' || v === 'right' || v === 'center',
  start: (v: unknown) => Number.isInteger(v), // orderedList
  listType: (v: unknown) => typeof v === 'string' && ['1', 'a', 'A', 'i', 'I'].includes(v),
  language: (v: unknown) => typeof v === 'string' && /^[\w+#.-]{1,32}$/.test(v), // codeBlock
  size, // image width and height
};

// Nodes that never hold content: whatever a stored document puts under them is ignored, so prune and the walker see the same nodes.
export const LEAF: ReadonlySet<unknown> = new Set(['text', 'image', 'horizontalRule', 'hardBreak']);

export function enter(st: PruneState, depth: number): void {
  if (++st.nodes > MAX_NODES) throw new RangeError('rte: node limit');
  if (depth > MAX_DEPTH) throw new RangeError('rte: depth limit');
}

export const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

// Keeps only attributes the spec names. Null always passes; any other bad value resets to the default.
export function cleanAttrs(spec: AttrSpec | undefined, attrs: unknown, st?: PruneState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!attrs || typeof attrs !== 'object') return out;
  for (const [k, v] of Object.entries(attrs)) {
    const s = spec && own(spec, k);
    if (!s) {
      if (v != null && st) st.removed++;
    } else if (v == null || !s.valid || s.valid(v)) {
      out[k] = v;
    } else {
      out[k] = s.default;
      if (st) st.removed++;
    }
  }
  return out;
}

// Marks outside the preset are dropped, a repeated type keeps its first, and the rest are sorted by schema rank.
export function cleanMarks(marks: unknown, shape: Shape, rules: AttrRules, st?: PruneState): RteMark[] {
  const out: RteMark[] = [];
  if (!Array.isArray(marks)) return out;
  for (const m of marks as (RteMark | null)[]) {
    if (!m || typeof m.type !== 'string' || !shape.mark(m.type) || out.some((o) => o.type === m.type)) {
      if (st) st.removed++;
      continue;
    }
    const type = m.type;
    const attrs = cleanAttrs(own(rules, type), m.attrs, st);
    out.push(Object.keys(attrs).length ? { type, attrs } : { type });
  }
  return out.sort((a, b) => shape.rank(a.type) - shape.rank(b.type));
}

function prune(node: unknown, shape: Shape, rules: AttrRules, st: PruneState, depth: number): RteNode[] {
  enter(st, depth);
  if (!node || typeof node !== 'object') return [];
  const n = node as RteNode;
  const kids = !LEAF.has(n.type) && Array.isArray(n.content) ? n.content.flatMap((c) => prune(c, shape, rules, st, depth + 1)) : [];
  if (typeof n.type !== 'string' || !shape.node(n.type)) {
    st.removed++;
    return kids;
  }
  if (n.type === 'text' && (typeof n.text !== 'string' || !n.text)) return [];
  const out: RteNode = { type: n.type };
  const attrs = cleanAttrs(own(rules, n.type), n.attrs, st);
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (kids.length) out.content = kids;
  if (n.type === 'text') out.text = n.text as string;
  const marks = cleanMarks(n.marks, shape, rules, st);
  if (marks.length) out.marks = marks;
  return [out];
}

/** Raw JSON in, a copy out with only what the preset allows. Throws RangeError beyond the depth and node limits. */
export function pruneDoc(doc: unknown, shape: Shape, rules: AttrRules): { doc: RteNode; removed: number } {
  const st: PruneState = { nodes: 0, removed: 0 };
  const r = prune(doc, shape, rules, st, 1);
  return { doc: r.length === 1 && r[0]!.type === 'doc' ? r[0]! : { type: 'doc', content: r }, removed: st.removed };
}
