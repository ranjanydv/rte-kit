// HTML-string helpers for form validators and counters. Free of TipTap imports.
const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}

/** Blank-line-separated blocks become paragraphs and single newlines become <br>. */
export function plainTextToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .map((block) => `<p>${escapeHtml(block).replaceAll('\n', '<br>')}</p>`)
    .join('');
}

const MARKUP_TAG = /<[^>]*>/g;
const INVISIBLE_TEXT = /&nbsp;|&#160;|\s/g; // \s already covers U+00A0

/** Whether editor HTML shows any text. An emptiness probe, never a sanitizer. */
export function hasVisibleText(html: string | null | undefined): boolean {
  if (!html) return false;
  return html.replace(MARKUP_TAG, '').replace(INVISIBLE_TEXT, '').length > 0;
}

const ENTITY_TEXT: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/** Length of the text a reader sees in editor HTML (tags stripped, entities decoded). */
export function visibleTextLength(html: string | null | undefined): number {
  if (!html) return 0;
  return html
    .replace(MARKUP_TAG, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITY_TEXT[m] ?? m)
    .trim().length;
}
