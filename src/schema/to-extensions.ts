import { Node, type AnyExtension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import Image from '@tiptap/extension-image';
import { Table, TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import type { Preset } from './types';
import { imageSrc, linkInput, resolvedSrc } from './url';

const TOP_LEVEL_TABLE = 'topLevelTable';

// Tables sit outside the block group, so cells, quotes and list items can never hold one and pasted tables are lifted out.
const TopLevelDoc = Node.create({ name: 'doc', topNode: true, content: `(block|${TOP_LEVEL_TABLE})+` });

const SIZE_ATTRS = ['width', 'height'] as const;

// The stored src stays the key; only this view shows the resolved URL, checked again before it reaches the DOM.
function imageView(dataUrls: boolean, resolve: (src: string) => string | null) {
  return ({ node }: { node: PMNode }) => {
    const img = document.createElement('img');
    const sync = (n: PMNode) => {
      const stored = imageSrc(n.attrs.src, dataUrls);
      const shown = stored ? resolvedSrc(resolve(stored), dataUrls) : null;
      if (shown) img.setAttribute('src', shown);
      else img.removeAttribute('src');
      for (const k of ['alt', 'title'] as const) {
        const v: unknown = n.attrs[k];
        if (typeof v === 'string') img.setAttribute(k, v);
        else img.removeAttribute(k);
      }
      for (const k of SIZE_ATTRS) {
        const v: unknown = n.attrs[k];
        if (v) img.setAttribute(k, String(v));
        else img.removeAttribute(k);
      }
    };
    sync(node);
    return {
      dom: img,
      update: (updated: PMNode) => {
        if (updated.type.name !== 'image') return false;
        sync(updated);
        return true;
      },
    };
  };
}

/** The preset as TipTap extensions. Import-safe in Node: nothing here touches window or document until a node view runs. */
export function toExtensions(preset: Preset, o: { resolveSrc?: (s: string) => string | null } = {}): AnyExtension[] {
  const { nodes: n, marks: m } = preset;
  const on = (v: unknown) => (v ? {} : (false as const));
  const lists = !!(n.bulletList || n.orderedList);
  const top = n.table?.placement === 'top';
  const rule = m.link;
  const allowed = rule ? (u: string) => linkInput(u, rule) !== null : undefined;
  const ext: AnyExtension[] = [
    StarterKit.extend({
      // The schema keeps no link class: pasted markup could otherwise put host utility classes on the editor surface.
      addExtensions() {
        return (this.parent?.() ?? []).map((e) =>
          e.name === 'link'
            ? e.extend({
                addAttributes(this: { parent?: () => Record<string, unknown> }) {
                  return { ...this.parent?.(), class: { default: null, parseHTML: () => null, renderHTML: () => ({}) } };
                },
              })
            : e,
        );
      },
    }).configure({
      ...(top && { document: false as const }),
      heading: n.heading ? { levels: n.heading.levels } : false,
      blockquote: on(n.blockquote),
      bulletList: on(n.bulletList),
      orderedList: on(n.orderedList),
      listItem: on(lists),
      listKeymap: false,
      horizontalRule: on(n.horizontalRule),
      codeBlock: on(n.codeBlock),
      bold: on(m.bold),
      italic: on(m.italic),
      underline: on(m.underline),
      strike: on(m.strike),
      code: on(m.code),
      link: rule
        ? {
            openOnClick: false,
            defaultProtocol: 'https',
            isAllowedUri: allowed!,
            shouldAutoLink: allowed!,
            ...(rule.force && { HTMLAttributes: rule.force }),
          }
        : false,
      undoRedo: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
    }),
  ];
  if (top) ext.push(TopLevelDoc);
  if (n.image) {
    const resolve = o.resolveSrc;
    const dataUrls = !!n.image?.dataUrls;
    // Image drops data: sources on parse unless told otherwise; the §7 policy then decides which ones stay.
    const image = Image.configure({ allowBase64: dataUrls });
    ext.push(resolve ? image.extend({ addNodeView: () => imageView(dataUrls, resolve) }) : image);
  }
  if (n.table) {
    ext.push(
      top
        ? TableKit.configure({ table: false })
        : TableKit.configure({ table: { resizable: false } }),
    );
    if (top) ext.push(Table.configure({ resizable: false }).extend({ group: TOP_LEVEL_TABLE }));
  }
  return ext;
}
