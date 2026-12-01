import { Fragment, createElement as h, type ComponentType, type ReactElement, type ReactNode } from 'react';
import {
  renderWith,
  type Emit,
  type HeadingIdOptions,
  type ImgProps,
  type Level,
  type LinkProps,
  type Prepared,
  type RenderOptions,
  type RteNode,
} from '@theranzanydv/rte-kit/renderer';

export type RichTextProps = Omit<RenderOptions, 'nodeOverrides' | 'headingIds'> & {
  components?: Partial<{
    a: ComponentType<LinkProps & { children: ReactNode }>;
    img: ComponentType<ImgProps>;
    heading: ComponentType<{ level: Level; id?: string; children: ReactNode }>;
    table: ComponentType<{ label: string; children: ReactNode }>;
  }>;
  className?: string;
} & ({ content: Prepared; headingIds?: never } | { content: RteNode; headingIds?: boolean | HeadingIdOptions });

const PROP: Record<string, string> = { tabindex: 'tabIndex', class: 'className' };

function props(attrs: Record<string, string | number | boolean | null | undefined>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(attrs)) if (v != null) out[PROP[k] ?? k] = v === true ? '' : v;
  return out;
}

// Host components take children as a prop; a fragment keeps the list keyless.
const frag = (k: ReactNode[]) => h(Fragment, null, ...k);

/** Server-safe: createElement only, no hooks and no client directive. */
export function RichText(p: RichTextProps): ReactElement {
  const { content, className, components: c = {}, classNames, preset, resolveSrc, isNumericCell, labels, headingIds } = p as RichTextProps & {
    headingIds?: boolean | HeadingIdOptions;
  };
  const emit: Emit<ReactNode> = {
    el: (tag, a, k) => h(tag, props(a), ...k),
    text: (s) => s,
    link: (a, k) => (c.a ? h(c.a, { ...a, children: frag(k) }) : h('a', props(a), ...k)),
    img: (a) => (c.img ? h(c.img, a) : h('img', props(a))),
    heading: (level, id, k) => (c.heading ? h(c.heading, { level, id, children: frag(k) }) : h(`h${level}`, props({ id }), ...k)),
    table: (label, rows) =>
      c.table
        ? h(c.table, { label, children: frag(rows) })
        : h(
            'section',
            props({ 'data-rte-table-scroll': true, 'aria-label': label, tabindex: 0, class: classNames?.tableScroll }),
            h('table', null, h('tbody', null, ...rows)),
          ),
    cell: (tag, a, k) =>
      h(
        tag,
        {
          colSpan: a.colspan,
          rowSpan: a.rowspan,
          style: a.align ? { textAlign: a.align } : undefined,
          'data-numeric': a.numeric ? 'true' : undefined,
        },
        ...k,
      ),
  };
  // Only the documented options reach the walker, so a spread props object cannot add overrides.
  const kids = renderWith(content, { preset, resolveSrc, isNumericCell, labels, headingIds }, emit);
  return h('div', { className: [className, classNames?.root].filter(Boolean).join(' ') || undefined, 'data-rte-content': '' }, ...kids);
}
