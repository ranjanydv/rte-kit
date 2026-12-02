import { DOMParser as PMDOMParser, type Node as PMNode, type Schema } from '@tiptap/pm/model';

/** The slice of a window the parse needs, so happy-dom, jsdom and the browser's window all fit. */
export interface DomWindow {
  DOMParser: new () => { parseFromString(s: string, type: 'text/html'): { body: unknown } };
}

// Core's elementFromString drops whitespace-only formatting text nodes; the same rule keeps editor and /html output equal.
function removeWhitespaces(node: Node): void {
  const kids = node.childNodes;
  for (let i = kids.length - 1; i >= 0; i -= 1) {
    const child = kids[i]!;
    if (child.nodeType === 3 && child.nodeValue && /^(\n\s\s|\n)$/.test(child.nodeValue)) node.removeChild(child);
    else if (child.nodeType === 1) removeWhitespaces(child);
  }
}

/** The editor's HTML load path, on an injected window. setContent parses with default options, so none are passed. */
export function parseHtml(html: string, schema: Schema, win: DomWindow): PMNode {
  // A body wrapper keeps leading and trailing whitespace.
  const body = new win.DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body as Node;
  removeWhitespaces(body);
  return PMDOMParser.fromSchema(schema).parse(body);
}
