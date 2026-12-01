import type { Attrs, Emit, Html } from './types';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const NAME = /^[a-z][a-z0-9-]*$/;
const VOID = new Set(['br', 'hr', 'img']);

export const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ESC[c]!);

// strict is for host code (Html.el): names are checked and event handler and style attributes throw.
// The walker emits only fixed names, including its own generated style.
function el(tag: string, attrs: Attrs, children = '', strict = false): string {
  if (strict && !NAME.test(tag)) throw new TypeError(`rte: bad tag ${tag}`);
  let out = `<${tag}`;
  for (const [k, v] of Object.entries(attrs)) {
    if (strict && (!NAME.test(k) || k.startsWith('on') || k === 'style')) throw new TypeError(`rte: bad attr ${k}`);
    if (v == null || v === false) continue;
    out += v === true ? ` ${k}` : ` ${k}="${esc(String(v))}"`;
  }
  return VOID.has(tag) ? `${out}>` : `${out}>${children}</${tag}>`;
}

export const h: Html = { el: (tag, attrs, children = '') => el(tag, attrs, children, true), text: esc };

export function htmlEmit(classNames?: { tableScroll?: string }): Emit<string> {
  const join = (k: string[]) => k.join('');
  return {
    el: (tag, a, k) => el(tag, a, join(k)),
    text: esc,
    link: (a, k) => el('a', a, join(k)),
    img: (a) => el('img', a),
    heading: (level, id, k) => el(`h${level}`, { id }, join(k)),
    table: (label, rows) =>
      el(
        'section',
        { 'data-rte-table-scroll': true, 'aria-label': label, tabindex: 0, class: classNames?.tableScroll },
        el('table', {}, el('tbody', {}, join(rows))),
      ),
    cell: (tag, a, k) =>
      el(
        tag,
        { colspan: a.colspan, rowspan: a.rowspan, style: a.align && `text-align:${a.align}`, 'data-numeric': a.numeric ? 'true' : undefined },
        join(k),
      ),
  };
}
