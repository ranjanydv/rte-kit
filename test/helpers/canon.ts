// Runs only in the jsdom vitest project, which provides the global document.
// Strips only the documented serializer differences (PLAN section 9), so a policy change cannot hide in here.
export function canon(html: string): string {
  const t = document.createElement('template');
  t.innerHTML = html;
  const root = t.content;
  root.querySelectorAll('colgroup').forEach((n) => n.remove());
  root.querySelectorAll('table').forEach((n) => n.removeAttribute('style'));
  root.querySelectorAll('[style]').forEach((n) => n.setAttribute('style', (n as HTMLElement).style.cssText));
  root.querySelectorAll('[data-rte-table-scroll]').forEach((n) => n.replaceWith(...n.childNodes));
  root.querySelectorAll('img').forEach((n) => {
    n.removeAttribute('loading');
    n.removeAttribute('decoding');
    if (!n.hasAttribute('alt')) n.setAttribute('alt', '');
  });
  root.querySelectorAll('[colspan="1"]').forEach((n) => n.removeAttribute('colspan'));
  root.querySelectorAll('[rowspan="1"]').forEach((n) => n.removeAttribute('rowspan'));
  root.querySelectorAll('*').forEach((n) => {
    const attrs = [...n.attributes].map((a) => [a.name, a.value] as const).sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [name] of attrs) n.removeAttribute(name);
    for (const [name, value] of attrs) n.setAttribute(name, value);
  });
  return t.innerHTML;
}
