import type { BuildIcon, IconFrom, IconInput, IconKey } from './contracts';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Original strokes on a 24px grid, drawn with currentColor. Built with createElementNS, so no HTML sink is involved.
const PATHS: Record<IconKey, string> = {
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7.5a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h7M7 19h7M14 5l-4 14',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  strike: 'M4 12h16M16 8c-.5-1.7-2-3-4-3-2.3 0-4 1.3-4 3 0 1.4 1 2.3 4 4M8 16c.5 1.7 2 3 4 3 2.3 0 4-1.3 4-3 0-1.2-.6-1.9-1.5-2.5',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  bulletList: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  orderedList: 'M11 7h9M11 17h9M4 6.5l1.5-1.5v5M4 15.5a1.6 1.6 0 0 1 3 .6c0 .9-1.5 1.8-3 3.4h3.2',
  blockquote: 'M5 5v14M10 8h9M10 12h9M10 16h6',
  horizontalRule: 'M4 12h16M9 6.5h6M9 17.5h6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  unlink: 'M15 7l1-1a4 4 0 0 1 5.7 5.7l-2 2M9 17l-1 1a4 4 0 0 1-5.7-5.7l2-2M4 4l16 16',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 10v9',
  rowAddBefore: 'M4 12h16v8H4zM4 16h16M12 3v5M9.5 5.5h5',
  rowAddAfter: 'M4 4h16v8H4zM4 8h16M12 16v5M9.5 18.5h5',
  rowDelete: 'M4 7h16v10H4zM9 10l6 4M15 10l-6 4',
  colAddBefore: 'M12 4h8v16h-8zM16 4v16M3 12h5M5.5 9.5v5',
  colAddAfter: 'M4 4h8v16H4zM8 4v16M16 12h5M18.5 9.5v5',
  colDelete: 'M7 4h10v16H7zM10 9.5l4 5M14 9.5l-4 5',
  mergeCells: 'M4 5h16v14H4zM12 5v3M12 16v3M5.5 12H10M8 9.5L10.5 12 8 14.5M18.5 12H14M16 9.5L13.5 12l2.5 2.5',
  splitCell: 'M4 5h16v14H4zM12 5v14M9 9l-3 3 3 3M15 9l3 3-3 3',
  headerRow: 'M4 5h16v14H4zM4 11h16M4 15h16M12 11v8M8 8h8',
  tableDelete: 'M4 5h16v14H4zM4 10h16M9 13l6 4M15 13l-6 4',
  clearFormatting: 'M20 20h-9M4.8 13.2l8.5-8.5a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L11 19H8l-3.2-3.2a2 2 0 0 1 0-2.6z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  exitFullscreen: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  remove: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  cancel: 'M6 6l12 12M18 6L6 18',
};

function builtin(key: IconKey): Element {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', PATHS[key]);
  svg.append(path);
  return svg;
}

// A parse error is a <parsererror> root in some engines and a child of the partial tree in others.
function parseSvg(text: string): Element | null {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.namespaceURI !== SVG_NS || root.localName !== 'svg' || root.querySelector('parsererror')) return null;
  return root;
}

/** A string is trusted developer SVG: parsed as image/svg+xml and accepted only with an <svg> root. */
export const iconFrom = ((input: IconInput, key?: string): Element => {
  const out = typeof input === 'function' ? input() : typeof input === 'string' ? parseSvg(input) : input;
  if (!out || out.nodeType !== 1) {
    throw new TypeError(`rte: the "${key ?? 'icon'}" override must be an <svg> string, an Element or a function returning one`);
  }
  return out;
}) satisfies IconFrom;

export const buildIcon: BuildIcon = (key, override) => {
  const span = document.createElement('span');
  span.dataset.rteIcon = key;
  span.setAttribute('aria-hidden', 'true');
  // An Element already in a tree is cloned, or it would move out of the previous button. A fresh one (a function
  // result, a React portal target) is used as is, because a clone would lose the handle its owner kept.
  const icon = override === undefined ? builtin(key) : iconFrom(override, key);
  span.append(icon.parentNode ? icon.cloneNode(true) : icon);
  return span;
};
