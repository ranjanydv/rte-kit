import type { Level } from '../schema/types';
import type { HeadingIdOptions, OutlineEntry } from './types';

// Legacy slug: NFKD, no combining marks, lowercase, a-z0-9 and Devanagari only.
export function slugify(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9ऀ-ॿ]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

// false hands out no ids and keeps no outline.
export function createIds(o: boolean | HeadingIdOptions) {
  const opt = o === true ? {} : o || { levels: [] };
  const levels = opt.levels ?? [2, 3, 4, 5, 6];
  const outlineLevels = opt.outlineLevels ?? [2, 3];
  const dedupe = opt.dedupeLevels ?? [];
  const used = new Set(opt.reservedIds);
  // Next free suffix per slug, so k equal headings cost O(k) lookups, not O(k^2).
  const next = new Map<string, number>();
  const ids: string[] = [];
  const entries: OutlineEntry[] = [];
  return {
    ids,
    next(index: number, level: Level, rawText: () => string): string | undefined {
      if (!levels.includes(level)) return (ids[index] = '') || undefined;
      const text = rawText().replace(/\s+/g, ' ').trim();
      const base = slugify(text);
      let id = base;
      for (let n = next.get(base) ?? 2; used.has(id); next.set(base, ++n)) id = `${base}-${n}`;
      used.add(id);
      if (text && outlineLevels.includes(level)) entries.push({ id, text, level });
      return (ids[index] = id);
    },
    // Repeated labels at a dedupe level leave the outline; their element ids stay.
    outline(): OutlineEntry[] {
      const label = (e: OutlineEntry) => e.text.toLowerCase();
      const count = new Map<string, number>();
      for (const e of entries) count.set(label(e), (count.get(label(e)) ?? 0) + 1);
      return entries.filter((e) => !dedupe.includes(e.level) || count.get(label(e))! < 2);
    },
  };
}
