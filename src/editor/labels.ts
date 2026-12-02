import type { Labels, NotifyCode } from './contracts';

export const DEFAULT_LABELS: Labels = {
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strike: 'Strikethrough',
  code: 'Code',
  bulletList: 'Bullet list',
  orderedList: 'Numbered list',
  blockquote: 'Blockquote',
  horizontalRule: 'Horizontal rule',
  link: 'Link',
  unlink: 'Remove link',
  image: 'Insert image',
  table: 'Insert table',
  rowAddBefore: 'Add row before',
  rowAddAfter: 'Add row after',
  rowDelete: 'Delete row',
  colAddBefore: 'Add column before',
  colAddAfter: 'Add column after',
  colDelete: 'Delete column',
  mergeCells: 'Merge cells',
  splitCell: 'Split cell',
  headerRow: 'Toggle header row',
  tableDelete: 'Delete table',
  clearFormatting: 'Clear formatting',
  undo: 'Undo',
  redo: 'Redo',
  fullscreen: 'Full screen',
  exitFullscreen: 'Exit full screen',
  remove: 'Remove image',
  cancel: 'Cancel',
  block: 'Block type',
  paragraph: 'Paragraph',
  toolbar: 'Editor toolbar',
  groupText: 'Text style',
  groupFormat: 'Formatting',
  groupClear: 'Clear formatting',
  groupLists: 'Lists',
  groupInsert: 'Insert',
  groupHistory: 'History',
  groupView: 'View',
  groupOther: 'More tools',
  bubbleMenu: 'Text formatting',
  imageMenu: 'Image options',
  tableMenu: 'Table options',
  linkDialog: 'Link',
  linkUrl: 'Link URL',
  linkNewTab: 'Open in new tab',
  linkFollow: 'Search engines follow',
  apply: 'Apply',
  altText: 'Alt text',
  uploading: 'Uploading image',
  tableRegion: 'Table',
  heading: (level) => `Heading ${level}`,
};

// English only; hosts translate by `code`.
export const MESSAGES: Record<NotifyCode, string> = {
  'unsafe-url': 'A link or image with an unsafe address was removed.',
  'invalid-content': 'Some content is not supported by this editor.',
  'not-accepted': 'This file type is not supported.',
  'too-large': 'This file is too large.',
  'upload-failed': 'The upload failed.',
  'upload-cancelled': 'The upload was cancelled.',
  'files-not-allowed': 'Files cannot be added here.',
  'insert-failed': 'The image could not be inserted.',
};

/** Defaults with the host's overrides; an explicit undefined keeps the default, and unknown keys are ignored. */
export function mergeLabels(p?: Partial<Labels>): Labels {
  const out: Record<string, unknown> = { ...DEFAULT_LABELS };
  if (p) for (const k of Object.keys(out)) if (Object.hasOwn(p, k) && p[k as keyof Labels] !== undefined) out[k] = p[k as keyof Labels];
  return out as unknown as Labels;
}
