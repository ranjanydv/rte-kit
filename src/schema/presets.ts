import type { Preset } from './types';

const links = { protocols: ['http:', 'https:', 'mailto:', 'tel:'], relative: true };
const text = { bold: true, italic: true, underline: true, strike: true } as const;
const lists = { bulletList: true, orderedList: true, hardBreak: true } as const;

const full: Preset = {
  name: 'full',
  nodes: { heading: { levels: [2, 3, 4, 5, 6] }, blockquote: true, ...lists, horizontalRule: true, image: {} },
  marks: { ...text, code: true, link: links },
};

export const presets = {
  full,
  article: { ...full, name: 'article', nodes: { ...full.nodes, table: { placement: 'top' } } } as Preset,
  legal: { name: 'legal', nodes: lists, marks: { ...text, link: links } } as Preset,
  post: {
    name: 'post',
    nodes: { heading: { levels: [2, 3] }, blockquote: true, ...lists },
    marks: {
      ...text,
      link: { protocols: ['https:'], relative: false, force: { target: '_blank', rel: 'noopener noreferrer nofollow' } },
    },
  } as Preset,
};

// Order of the schema marks toExtensions builds; a test compares it with editor.schema.marks.
export const MARK_RANK = ['link', 'bold', 'code', 'italic', 'strike', 'underline'];

const ALWAYS = ['doc', 'paragraph', 'text', 'hardBreak'];
const TABLE = ['table', 'tableRow', 'tableCell', 'tableHeader'];

const on = (o: object, k: string): boolean => Object.hasOwn(o, k) && !!(o as Record<string, unknown>)[k];

export function hasNode(p: Preset, type: string): boolean {
  if (ALWAYS.includes(type)) return true;
  return on(p.nodes, type === 'listItem' ? (p.nodes.bulletList ? 'bulletList' : 'orderedList') : TABLE.includes(type) ? 'table' : type);
}

export const hasMark = (p: Preset, type: string): boolean => on(p.marks, type);
