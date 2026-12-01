import { LEAF, cleanAttrs, cleanMarks, enter, own, type PruneState } from '../schema/prune';
import type { Level, Preset, RteMark, RteNode } from '../schema/types';
import { RULES, imageAttrs, linkAttrs, shapeOf, str } from './policy';
import type { CellProps, Emit, ImgProps } from './types';

export interface WalkOptions<T> {
  preset: Preset;
  resolveSrc?: (src: string) => string | null;
  isNumericCell?: (text: string) => boolean;
  tableLabel: string;
  // Heading ids are handed out by document index, so prepare() and render agree.
  id?: (index: number, level: Level, text: () => string) => string | undefined;
  overrides?: Partial<Record<string, (node: RteNode, kids: T[], attrs: Record<string, unknown>) => T>>;
}

const MARK_TAG: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' };
const TAG: Record<string, string> = { paragraph: 'p', blockquote: 'blockquote', bulletList: 'ul', listItem: 'li', tableRow: 'tr', horizontalRule: 'hr', hardBreak: 'br' };

/** Walks raw JSON in document order. Throws RangeError beyond the depth and node limits. */
export function walk<T>(doc: RteNode, e: Emit<T>, o: WalkOptions<T>): T[] {
  const { preset } = o;
  const shape = shapeOf(preset);
  const st: PruneState = { nodes: 0, removed: 0 };
  const linkRule = preset.marks.link;
  let headings = 0;
  let headingDepth = 0;
  // Heading and cell text is gathered while their children render: text as it is, a hardBreak as a space.
  let text = '';
  let gathering = 0;

  const override = (type: string) => o.overrides && own(o.overrides, type);
  // Types the preset lacks (and no override claims) are replaced by their children, as prune does.
  const rendered = (n: RteNode) =>
    typeof n.type === 'string' && n.type !== 'doc' && (n.type === 'text' || !!override(n.type) || shape.node(n.type));

  const each = (parent: RteNode, depth: number, fn: (n: RteNode, d: number) => void): void => {
    if (!Array.isArray(parent.content)) return;
    for (const c of parent.content as unknown[]) {
      enter(st, depth + 1);
      if (!c || typeof c !== 'object') continue;
      if (rendered(c as RteNode)) fn(c as RteNode, depth + 1);
      else if (!LEAF.has((c as RteNode).type)) each(c as RteNode, depth + 1, fn);
    }
  };

  // Marks in schema rank order; a rejected link loses its anchor but keeps its text.
  // cleanMarks keeps a link only when the preset has a link rule, so linkRule is set here.
  const marksOf = (n: RteNode): { mark: RteMark; key: string }[] => {
    const out: { mark: RteMark; key: string }[] = [];
    for (const m of cleanMarks(n.marks, shape, RULES)) {
      if (m.type !== 'link') {
        out.push({ mark: m, key: m.type });
        continue;
      }
      const a = linkAttrs(m.attrs ?? {}, linkRule!);
      if (a) out.push({ mark: { type: 'link', attrs: a }, key: `link${JSON.stringify(a)}` });
    }
    return out;
  };

  const wrap = (m: RteMark, kids: T[]): T => {
    if (m.type === 'link') return e.link(m.attrs as unknown as Parameters<typeof e.link>[0], kids);
    return e.el(MARK_TAG[m.type]!, {}, kids);
  };

  // Same algorithm as ProseMirror's DOMSerializer: adjacent inline nodes share the marks they have in common.
  const children = (parent: RteNode, depth: number): T[] => {
    const out: T[] = [];
    const open: { mark: RteMark; key: string; kids: T[] }[] = [];
    const sink = () => (open.length ? open[open.length - 1]!.kids : out);
    const close = (to: number) => {
      while (open.length > to) {
        const m = open.pop()!;
        sink().push(wrap(m.mark, m.kids));
      }
    };
    each(parent, depth, (n, d) => {
      if (n.type !== 'text' && n.type !== 'hardBreak') {
        close(0);
        const r = node(n, d);
        if (r !== undefined) out.push(r);
        return;
      }
      if (n.type === 'text' && !str(n.text)) return;
      if (gathering) text += n.type === 'text' ? (n.text as string) : ' ';
      const marks = marksOf(n);
      let keep = 0;
      while (keep < open.length && keep < marks.length && open[keep]!.key === marks[keep]!.key) keep++;
      close(keep);
      for (let i = keep; i < marks.length; i++) open.push({ ...marks[i]!, kids: [] });
      const r = n.type === 'text' ? e.text(n.text as string) : node(n, d);
      if (r !== undefined) sink().push(r);
    });
    close(0);
    return out;
  };

  const node = (n: RteNode, depth: number): T | undefined => {
    const type = n.type as string;
    const spec = own(RULES, type);
    const tag = own(TAG, type);
    let attrs: Record<string, unknown> = cleanAttrs(spec, n.attrs);
    // Overrides get the same checked values as the default output; only types the renderer lacks get raw attrs.
    if (type === 'image') {
      attrs = imageAttrs(attrs, preset, o.resolveSrc) as Record<string, unknown>;
      if (!attrs) return undefined;
    }
    const levels = type === 'heading' ? preset.nodes.heading?.levels : undefined;
    const level: Level = levels ? (levels.includes(attrs.level as Level) ? (attrs.level as Level) : levels[0]!) : 2;
    const cell = (type === 'tableCell' || type === 'tableHeader') && !!o.isNumericCell;
    // A heading inside a heading is malformed: it renders without an id, so ids cannot grow with nesting depth.
    const nested = headingDepth > 0;
    const from = text.length;
    if (levels || cell) gathering++;
    if (levels) headingDepth++;
    const kids = LEAF.has(type) ? [] : children(n, depth);
    if (levels) headingDepth--;
    if (levels || cell) gathering--;
    const to = text.length;
    let id: string | undefined;
    if (levels) {
      if (!nested) id = o.id?.(headings++, level, () => text.slice(from, to));
      attrs.level = level;
      attrs.id = id;
    }
    const ov = override(type);
    if (ov) return ov(n, kids, spec || tag || type === 'table' ? attrs : { ...n.attrs });
    if (tag) return e.el(tag, {}, kids);
    switch (type) {
      case 'heading':
        return e.heading(level, id, kids);
      case 'orderedList': {
        const start = attrs.start;
        return e.el('ol', { start: Number.isInteger(start) && start !== 1 ? (start as number) : undefined, type: str(attrs.type) }, kids);
      }
      case 'codeBlock':
        return e.el('pre', {}, [e.el('code', { class: (attrs.language as string | null) && `language-${attrs.language as string}` }, kids)]);
      case 'image':
        return e.img(attrs as ImgProps);
      case 'table':
        return e.table(o.tableLabel, kids);
      default: {
        // tableCell and tableHeader
        const span = (v: unknown) => (typeof v === 'number' && v > 1 ? v : undefined);
        return e.cell(
          type === 'tableCell' ? 'td' : 'th',
          {
            colspan: span(attrs.colspan),
            rowspan: span(attrs.rowspan),
            align: str(attrs.align) as CellProps['align'],
            numeric: cell ? o.isNumericCell!(text.slice(from, to)) : undefined,
          },
          kids,
        );
      }
    }
  };

  return children({ content: [doc] }, 0);
}
