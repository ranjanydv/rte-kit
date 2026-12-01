import type { AnyExtension } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import type { Preset } from '../../src/schema/types';

// Stand-in for toExtensions (M2): the same preset data, built into TipTap the way the editor will.
export function extensionsFor(preset: Preset): AnyExtension[] {
  const { nodes: n, marks: m } = preset;
  const on = (v: unknown) => (v ? {} : (false as const));
  const lists = !!(n.bulletList || n.orderedList);
  const ext: AnyExtension[] = [
    StarterKit.configure({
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
      link: m.link
        ? { openOnClick: false, defaultProtocol: 'https', ...(m.link.force && { HTMLAttributes: m.link.force }) }
        : false,
      undoRedo: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
    }),
  ];
  if (n.image) ext.push(Image);
  if (n.table) ext.push(TableKit.configure({ table: { resizable: false } }));
  return ext;
}
