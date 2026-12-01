import { MARK_RANK, hasMark, hasNode } from '../schema/presets';
import { SHARED_VALID as V, type AttrRules, type Shape } from '../schema/prune';
import type { LinkRule, Preset } from '../schema/types';
import { imageSrc, linkHref, resolvedSrc } from '../schema/url';
import type { ImgProps, LinkProps } from './types';

export const shapeOf = (p: Preset): Shape => ({
  node: (t) => hasNode(p, t),
  mark: (t) => hasMark(p, t),
  rank: (t) => MARK_RANK.indexOf(t),
});

const a = (valid?: (v: unknown) => boolean, d: unknown = null) => ({ default: d, valid });
const cell = { colspan: a(V.span, 1), rowspan: a(V.span, 1), align: a(V.align) };

// The only attributes the renderer reads. Everything else, including class, style and raw heading ids, is dropped.
export const RULES: AttrRules = {
  heading: { level: a(V.level, 2) },
  codeBlock: { language: a(V.language) },
  image: { src: a(), alt: a(), title: a(), width: a(V.size), height: a(V.size) },
  link: { href: a(), target: a(), rel: a(), title: a() },
  orderedList: { start: a(V.start, 1), type: a(V.listType) },
  tableCell: cell,
  tableHeader: cell,
};

export const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function linkAttrs(raw: Record<string, unknown>, rule: LinkRule): LinkProps | null {
  const href = linkHref(raw.href, rule);
  if (!href) return null;
  const f = rule.force;
  const target = f ? f.target : raw.target === '_blank' || raw.target === '_self' ? raw.target : undefined;
  const rel = new Set(
    (f ? f.rel : (str(raw.rel) ?? ''))
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => /^[a-z0-9-]+$/.test(t) && t !== 'opener'),
  );
  if (target === '_blank') rel.add('noopener');
  return { href, target, rel: [...rel].join(' ') || undefined, title: str(raw.title) };
}

export function imageAttrs(
  raw: Record<string, unknown>,
  preset: Preset,
  resolve?: (src: string) => string | null,
): ImgProps | null {
  const dataUrls = !!preset.nodes.image?.dataUrls;
  let src = imageSrc(raw.src, dataUrls);
  if (src && resolve) src = resolvedSrc(resolve(src), dataUrls);
  if (!src) return null;
  const size = (v: unknown) => (v == null ? undefined : Number(v));
  return {
    src,
    alt: str(raw.alt) ?? '',
    title: str(raw.title),
    width: size(raw.width),
    height: size(raw.height),
    loading: 'lazy',
    decoding: 'async',
  };
}
