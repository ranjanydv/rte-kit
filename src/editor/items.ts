import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import type { Level } from '../schema/types';
import type { BuiltinItem, ButtonDef, ControlDef, Ctx, GroupKey, IconKey, ItemRef, ResolveItems, SelectDef, ToolbarItem } from './contracts';

export const DEFAULT_TOOLBAR: ItemRef[] = [
  'block', '|', 'bold', 'italic', 'underline', 'strike', 'code', '|', 'bulletList', 'orderedList', '|', 'link', 'image',
  'table', 'horizontalRule', '|', 'clearFormatting', '|', 'undo', 'redo', '|', 'fullscreen',
];
export const DEFAULT_BUBBLE: ItemRef[] = ['bold', 'italic', 'underline', 'link'];

const TABLE = { rows: 3, cols: 3, withHeaderRow: true };
const TOGGLES = { bulletList: 'toggleBulletList', orderedList: 'toggleOrderedList', blockquote: 'toggleBlockquote' } as const;

const GROUPS: Partial<Record<BuiltinItem, GroupKey>> = {
  block: 'groupText',
  bold: 'groupFormat', italic: 'groupFormat', underline: 'groupFormat', strike: 'groupFormat', code: 'groupFormat',
  bulletList: 'groupLists', orderedList: 'groupLists', blockquote: 'groupLists',
  link: 'groupInsert', image: 'groupInsert', table: 'groupInsert', horizontalRule: 'groupInsert',
  clearFormatting: 'groupClear',
  undo: 'groupHistory', redo: 'groupHistory',
  fullscreen: 'groupView',
};

const button = (id: IconKey, def: Omit<ButtonDef, 'kind' | 'id' | 'icon' | 'label'>): ButtonDef => ({
  kind: 'button',
  id,
  icon: id,
  label: (l) => l[id],
  ...def,
});

// Replacing the block type, as the admin toolbar did: leaving a quote lifts the text out first.
function block(ctx: Ctx): SelectDef | null {
  const { nodes } = ctx.editor.schema;
  const levels: Level[] = nodes.heading ? (ctx.preset.nodes.heading?.levels ?? []) : [];
  if (!levels.length && !nodes.blockquote) return null;
  return {
    kind: 'select',
    id: 'block',
    label: (l) => l.block,
    options: (l) => [
      { value: 'paragraph', label: l.paragraph },
      ...levels.map((n) => ({ value: `h${n}`, label: l.heading(n) })),
      ...(nodes.blockquote ? [{ value: 'blockquote', label: l.blockquote }] : []),
    ],
    value: (e) => {
      if (nodes.blockquote && e.isActive('blockquote')) return 'blockquote';
      const level = levels.find((n) => e.isActive('heading', { level: n }));
      return level ? `h${level}` : 'paragraph';
    },
    // No focus() here: a keyboard user stepping through the options with Up and Down must stay on the select (WCAG 3.2.2).
    choose: (e, value) => {
      let chain = e.chain();
      if (value === 'blockquote') {
        chain.toggleBlockquote().run();
        return;
      }
      if (e.isActive('blockquote')) chain = chain.toggleBlockquote();
      (value === 'paragraph' ? chain.setParagraph() : chain.setHeading({ level: Number(value.slice(1)) as Level })).run();
    },
  };
}

const linkEnabled = (e: Editor) => {
  const sel = e.state.selection;
  return (!sel.empty && !(sel instanceof NodeSelection)) || e.isActive('link');
};

function builtin(ctx: Ctx, id: BuiltinItem): ButtonDef | SelectDef | null {
  const { nodes, marks } = ctx.editor.schema;
  switch (id) {
    case 'block':
      return block(ctx);
    case 'bold':
    case 'italic':
    case 'underline':
    case 'strike':
    case 'code':
      return marks[id] ? button(id, { isActive: (e) => e.isActive(id), run: (e) => void e.chain().focus().toggleMark(id).run() }) : null;
    case 'bulletList':
    case 'orderedList':
    case 'blockquote':
      return nodes[id] ? button(id, { isActive: (e) => e.isActive(id), run: (e) => void e.chain().focus()[TOGGLES[id]]().run() }) : null;
    case 'horizontalRule':
      return nodes.horizontalRule
        ? button(id, { isEnabled: (e) => e.can().setHorizontalRule(), run: (e) => void e.chain().focus().setHorizontalRule().run() })
        : null;
    case 'link':
      return marks.link && ctx.preset.marks.link
        ? button(id, { isActive: (e) => e.isActive('link'), isEnabled: linkEnabled, isOpen: () => !!ctx.link?.isOpen, run: () => ctx.link?.open() })
        : null;
    case 'image':
      return nodes.image && ctx.upload ? button(id, { isEnabled: () => !!ctx.upload?.enabled(), run: () => ctx.upload?.pick() }) : null;
    case 'table':
      return nodes.table
        ? button(id, {
            isEnabled: (e) => !e.isActive('table') && e.can().insertTable(TABLE),
            run: (e) => void e.chain().focus().insertTable(TABLE).run(),
          })
        : null;
    case 'clearFormatting':
      return button(id, { run: (e) => void e.chain().focus().unsetAllMarks().clearNodes().run() });
    case 'undo':
    case 'redo':
      return button(id, { isEnabled: (e) => e.can()[id](), run: (e) => void e.chain().focus()[id]().run() });
    case 'fullscreen':
      return ctx.fullscreen
        ? {
            kind: 'button',
            id,
            slot: 'fullscreen',
            icon: 'fullscreen',
            activeIcon: 'exitFullscreen',
            label: (l) => l.fullscreen,
            isActive: () => !!ctx.fullscreen?.active,
            run: () => ctx.fullscreen?.toggle(),
          }
        : null;
  }
}

const custom = ({ id, label, icon, isActive, isEnabled, run }: ToolbarItem): ButtonDef => ({
  kind: 'button',
  id,
  label: () => label,
  customIcon: icon,
  isActive,
  isEnabled,
  run,
});

// The controls also check this, but a def can be run directly and a read-only editor must stay unchanged (B12).
function guarded(def: ButtonDef | SelectDef): ControlDef {
  if (def.kind === 'select') {
    return { ...def, choose: (e, v) => void (e.isEditable && def.choose(e, v)) };
  }
  return { ...def, run: (e) => void (e.isEditable && def.run(e)) };
}

/** Built-ins whose node or mark the schema lacks are dropped (B11), then separators are tidied. */
export const resolveItems: ResolveItems = (ctx, refs) => {
  const out: ControlDef[] = [];
  for (const ref of refs) {
    if (ref === '|') {
      if (out.length && out[out.length - 1]!.kind !== 'separator') out.push({ kind: 'separator' });
      continue;
    }
    const def = typeof ref === 'object' ? custom(ref) : builtin(ctx, ref);
    if (def) out.push(guarded(typeof ref === 'object' ? def : { ...def, group: GROUPS[ref] }));
  }
  if (out.at(-1)?.kind === 'separator') out.pop();
  return out;
};
