import { Fragment, Mark, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Mapping, type Step } from '@tiptap/pm/transform';
import { SHARED_VALID as V, pruneDoc, type AttrRules, type Shape } from '../schema/prune';
import type { Preset } from '../schema/types';
import { imageSrc, linkHref } from '../schema/url';
import type { GuardPlugin } from './contracts';

type Valid = (v: unknown) => boolean;
// Which shared value rule applies to which schema attribute (PLAN §7.1).
const VALID: Record<string, Record<string, Valid>> = {
  heading: { level: V.level },
  tableCell: { colspan: V.span, rowspan: V.span, align: V.align },
  tableHeader: { colspan: V.span, rowspan: V.span, align: V.align },
  orderedList: { start: V.start, type: V.listType },
  image: { width: V.size, height: V.size },
  codeBlock: { language: V.language },
};

interface EditorPolicy {
  shape: Shape;
  rules: AttrRules;
}
const policies = new WeakMap<Schema, EditorPolicy>();

function policyOf(schema: Schema): EditorPolicy {
  let p = policies.get(schema);
  if (p) return p;
  const rules: AttrRules = {};
  const add = (types: Record<string, { spec: { attrs?: Record<string, { default?: unknown }> } }>) => {
    for (const [name, type] of Object.entries(types)) {
      rules[name] = Object.fromEntries(
        Object.entries(type.spec.attrs ?? {}).map(([attr, a]) => [attr, { default: a.default ?? null, valid: VALID[name]?.[attr] }]),
      );
    }
  };
  add(schema.nodes);
  add(schema.marks);
  const marks = Object.keys(schema.marks);
  p = {
    shape: { node: (t) => Object.hasOwn(schema.nodes, t), mark: (t) => Object.hasOwn(schema.marks, t), rank: (t) => marks.indexOf(t) },
    rules,
  };
  policies.set(schema, p);
  return p;
}

export const editorShape = (schema: Schema): Shape => policyOf(schema).shape;
export const editorRules = (schema: Schema): AttrRules => policyOf(schema).rules;

/**
 * Raw JSON to a checked node. Throws on a limit or schema failure; TipTap's own JSON path would warn and
 * return an empty document instead, which the next keystroke would then save over the stored one.
 */
export function loadJson(raw: unknown, schema: Schema): { doc: PMNode; removed: number } {
  const { doc: pruned, removed } = pruneDoc(raw, editorShape(schema), editorRules(schema));
  const doc = schema.nodeFromJSON(pruned);
  doc.check();
  return { doc, removed };
}

// The attributes whose value breaks a shared rule, mapped to the schema default. Null passes, as in JSON input.
function badAttrs(node: PMNode): Record<string, unknown> | null {
  const valid = VALID[node.type.name];
  if (!valid) return null;
  const rules = policyOf(node.type.schema).rules[node.type.name]!;
  let fix: Record<string, unknown> | null = null;
  for (const k of Object.keys(valid)) {
    const v: unknown = node.attrs[k];
    if (v != null && !valid[k]!(v)) (fix ??= {})[k] = rules[k]!.default;
  }
  return fix;
}

const badLink = (m: Mark, preset: Preset) => m.type.name === 'link' && !(preset.marks.link && linkHref(m.attrs.href, preset.marks.link));
const badImage = (n: PMNode, preset: Preset) => n.type.name === 'image' && !imageSrc(n.attrs.src, !!preset.nodes.image?.dataUrls);

// An accepted link stores the trimmed href, as the renderer emits it (PLAN 7.2 step 3).
function tidyLink(m: Mark, preset: Preset): Mark {
  const rule = preset.marks.link;
  const href = m.type.name === 'link' && rule ? linkHref(m.attrs.href, rule) : null;
  return href && href !== m.attrs.href ? m.type.create({ ...m.attrs, href }) : m;
}

// Attribute resets for a node: shared value rules, plus the trimmed src of an accepted image.
function nodeFix(node: PMNode, preset: Preset): Record<string, unknown> | null {
  const fix = badAttrs(node);
  const src = node.type.name === 'image' ? imageSrc(node.attrs.src, !!preset.nodes.image?.dataUrls) : null;
  return src && src !== node.attrs.src ? { ...fix, src } : fix;
}

/**
 * Drops link marks and images the URL policy rejects, and resets attribute values that break a shared rule (HTML has
 * no pruning step of its own). Unchanged subtrees keep their identity.
 */
export function cleanDoc(doc: PMNode, preset: Preset): { doc: PMNode; removed: number } {
  let removed = 0;
  const visit = (node: PMNode): PMNode | null => {
    if (badImage(node, preset)) {
      removed++;
      return null;
    }
    // Every inline node can carry a link mark (a hard break or an inline image, not only text).
    let n = node;
    if (node.isInline) {
      const keep = node.marks.filter((m) => !badLink(m, preset)).map((m) => tidyLink(m, preset));
      removed += node.marks.length - keep.length;
      if (!Mark.sameSet(keep, node.marks)) n = node.mark(keep);
    }
    if (n.isText) return n;
    const fix = nodeFix(n, preset);
    const attrs = fix ? { ...n.attrs, ...fix } : n.attrs;
    if (n.isLeaf) return fix ? n.type.create(attrs, null, n.marks) : n;
    const kids: PMNode[] = [];
    let changed = !!fix || n !== node;
    n.forEach((c) => {
      const v = visit(c);
      if (v !== c) changed = true;
      if (v) kids.push(v);
    });
    if (!changed) return n;
    const content = Fragment.fromArray(kids);
    return n.type.validContent(content) ? n.type.create(attrs, content, n.marks) : n.type.createAndFill(attrs, content, n.marks);
  };
  return { doc: visit(doc) ?? doc.type.createAndFill()!, removed };
}

const GUARDED = new PluginKey('rteGuard');

interface Fix { size: number; remove?: true; marks?: Mark[]; retag?: [Mark, Mark][]; attrs?: Record<string, unknown> }

// Ranges the transactions touched, in the final document. Mark and attribute steps have an empty step map, so they use their own position.
function changedRanges(trs: readonly Transaction[]): [number, number][] {
  const maps = trs.flatMap((tr) => tr.mapping.maps);
  const raw: { after: number; from: number; to: number }[] = [];
  let i = 0;
  for (const tr of trs) {
    tr.steps.forEach((step, k) => {
      const at = i++;
      if (tr.getMeta(GUARDED)) return;
      let any = false;
      maps[at]!.forEach((_a, _b, from, to) => {
        any = true;
        raw.push({ after: at, from, to });
      });
      if (any) return;
      const s = step as Step & { from?: number; to?: number; pos?: number };
      if (s.from !== undefined && s.to !== undefined) raw.push({ after: at, from: s.from, to: s.to });
      else if (s.pos !== undefined) raw.push({ after: at, from: s.pos, to: s.pos + 1 });
    });
  }
  const all = new Mapping(maps);
  return raw.map(({ after, from, to }) => {
    const rest = all.slice(after + 1);
    return [rest.map(from, -1), rest.map(to, 1)];
  });
}

/** The backstop for paste, commands and custom code: applies the URL policy and the shared value rules to the ranges a transaction changed. */
export const guardPlugin: GuardPlugin = (ctx) =>
  new Plugin({
    key: GUARDED,
    appendTransaction(trs, _old, state) {
      if (!trs.some((tr) => tr.docChanged && !tr.getMeta(GUARDED))) return null;
      const fixes = new Map<number, Fix>();
      for (const [from, to] of changedRanges(trs)) {
        state.doc.nodesBetween(from, Math.min(to, state.doc.content.size), (node, pos) => {
          if (fixes.has(pos)) return;
          if (badImage(node, ctx.preset)) return void fixes.set(pos, { size: node.nodeSize, remove: true });
          const marks = node.isInline ? node.marks.filter((m) => badLink(m, ctx.preset)) : [];
          const retag = node.isInline
            ? node.marks.flatMap((m): [Mark, Mark][] => {
                const t = tidyLink(m, ctx.preset);
                return t === m || badLink(m, ctx.preset) ? [] : [[m, t]];
              })
            : [];
          const attrs = nodeFix(node, ctx.preset);
          if (marks.length || retag.length || attrs) {
            fixes.set(pos, { size: node.nodeSize, ...(marks.length && { marks }), ...(retag.length && { retag }), ...(attrs && { attrs }) });
          }
        });
      }
      if (!fixes.size) return null;
      const tr = state.tr.setMeta(GUARDED, true);
      // From the end, so earlier positions stay valid.
      let unsafe = false;
      for (const [pos, f] of [...fixes].sort((a, b) => b[0] - a[0])) {
        if (f.remove) tr.delete(pos, pos + f.size);
        else {
          for (const [k, v] of Object.entries(f.attrs ?? {})) tr.setNodeAttribute(pos, k, v);
          for (const m of f.marks ?? []) tr.removeMark(pos, pos + f.size, m);
          for (const [from, to] of f.retag ?? []) tr.removeMark(pos, pos + f.size, from).addMark(pos, pos + f.size, to);
        }
        if (f.remove || f.marks) unsafe = true;
      }
      // A reset or trimmed value is not a URL problem, so only deletions and stripped links tell the host.
      if (unsafe) ctx.notify('unsafe-url');
      return tr;
    },
  });
