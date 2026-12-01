import type { Level, Preset, RteNode } from '../schema/types';

export type Attrs = Record<string, string | number | boolean | null | undefined>;

export type LinkProps = {
  href: string;
  target?: '_blank' | '_self';
  rel?: string;
  title?: string;
};
export type ImgProps = {
  src: string;
  alt: string;
  title?: string;
  width?: number;
  height?: number;
  loading: 'lazy';
  decoding: 'async';
};
export type CellProps = {
  colspan?: number;
  rowspan?: number;
  align?: 'left' | 'center' | 'right';
  numeric?: boolean;
};
// What the walker needs from an output format (HTML string, React elements). Kids are already built.
export interface Emit<T> {
  el(tag: string, attrs: Attrs, kids: T[]): T;
  text(s: string): T;
  link(a: LinkProps, kids: T[]): T;
  img(a: ImgProps): T;
  heading(level: Level, id: string | undefined, kids: T[]): T;
  table(label: string, rows: T[]): T;
  cell(tag: 'td' | 'th', a: CellProps, kids: T[]): T;
}

export interface HeadingIdOptions {
  levels?: Level[];
  outlineLevels?: Level[];
  reservedIds?: Iterable<string>;
  dedupeLevels?: Level[];
}
export interface OutlineEntry {
  id: string;
  text: string;
  level: Level;
}
export interface Prepared {
  readonly kind: 'rte-prepared';
  readonly doc: RteNode;
  readonly outline: OutlineEntry[];
  readonly ids: readonly string[];
  readonly preset: string;
}
export interface Html {
  el(tag: string, attrs: Attrs, children?: string): string;
  text(s: string): string;
}
// Overrides are trusted host code: their return value is emitted verbatim.
export type HtmlOverride = (
  node: RteNode,
  children: string,
  ctx: { attrs: Record<string, unknown>; h: Html },
) => string;
export interface RenderOptions {
  preset: Preset;
  resolveSrc?(src: string): string | null;
  headingIds?: boolean | HeadingIdOptions;
  isNumericCell?(text: string): boolean;
  // root: renderToHtml wraps in div[data-rte-content] only when this is set; <RichText> always wraps.
  classNames?: Partial<Record<'root' | 'tableScroll', string>>;
  labels?: { tableRegion?: string };
  nodeOverrides?: Partial<Record<string, HtmlOverride>>;
}
