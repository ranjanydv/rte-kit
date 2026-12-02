import { describe, expect, it, vi } from 'vitest';
import { accepted } from '../../src/upload/accept';

const ALL = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const blob = (bytes: number[], type = '') => new File([new Uint8Array(bytes)], 'f', { type });

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF')];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const WEBP = [...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP'), ...ascii('VP8 ')];
const GIF87 = [...ascii('GIF87a'), 1, 0, 1, 0];
const GIF89 = [...ascii('GIF89a'), 1, 0, 1, 0];

// An ftyp box; `size` overrides the declared box size.
function ftyp(major: string, compat: string[], size?: number): number[] {
  const body = [...ascii('ftyp'), ...ascii(major), 0, 0, 0, 0, ...compat.flatMap(ascii)];
  return [...u32(size ?? body.length + 4), ...body];
}

describe('accepted: MIME from the file', () => {
  it('accepts a listed MIME without reading any bytes', async () => {
    const f = blob([], 'image/png');
    const slice = vi.spyOn(f, 'slice');
    expect(await accepted(f, ALL)).toBe(true);
    expect(slice).not.toHaveBeenCalled();
  });

  it.each(['image/svg+xml', 'image/heic', 'image/heif', 'text/html', 'application/pdf'])('rejects %s even with valid image bytes', async (type) => {
    expect(await accepted(blob(PNG, type), ALL)).toBe(false);
  });

  it('only accepts what the list holds', async () => {
    expect(await accepted(blob(PNG, 'image/png'), ['image/jpeg'])).toBe(false);
  });
});

describe('accepted: sniffing an empty MIME', () => {
  it.each([
    ['jpeg', JPEG, 'image/jpeg'],
    ['png', PNG, 'image/png'],
    ['webp', WEBP, 'image/webp'],
    ['gif87a', GIF87, 'image/gif'],
    ['gif89a', GIF89, 'image/gif'],
  ])('%s signature', async (_n, bytes, mime) => {
    expect(await accepted(blob(bytes), ALL)).toBe(true);
    expect(await accepted(blob(bytes), ALL.filter((m) => m !== mime))).toBe(false);
  });

  it('needs the whole PNG signature', async () => {
    expect(await accepted(blob([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b]), ALL)).toBe(false);
    expect(await accepted(blob([0x89, 1, 2, 3, 4, 5, 6, 7]), ALL)).toBe(false);
  });

  it('needs every PNG signature byte, including the carriage return at index 4', async () => {
    expect(await accepted(blob([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0a, 0x1a, 0x0a]), ALL)).toBe(false);
    expect(await accepted(blob([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x00, 0x1a, 0x0a]), ALL)).toBe(false);
    expect(await accepted(blob([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x00, 0x0a]), ALL)).toBe(false);
  });

  it('rejects unknown bytes and an empty file', async () => {
    expect(await accepted(blob(ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')), ALL)).toBe(false);
    expect(await accepted(blob(ascii('RIFF....WAVEfmt ')), ALL)).toBe(false);
    expect(await accepted(blob([]), ALL)).toBe(false);
  });

  it('reads small slices, never the whole file', async () => {
    const f = new File([new Uint8Array(1_000_000)], 'big');
    const slice = vi.spyOn(f, 'slice');
    await accepted(f, ALL);
    expect(slice).toHaveBeenCalled();
    for (const [a, b] of slice.mock.calls) expect((b ?? f.size) - (a ?? 0)).toBeLessThanOrEqual(272);
  });
});

describe('accepted: ISO-BMFF brands', () => {
  it('accepts avif and avis majors', async () => {
    expect(await accepted(blob(ftyp('avif', ['mif1', 'miaf'])), ALL)).toBe(true);
    expect(await accepted(blob(ftyp('avis', ['msf1'])), ALL)).toBe(true);
  });

  it('accepts a mif1 major with a compatible avif brand', async () => {
    expect(await accepted(blob(ftyp('mif1', ['mif1', 'avif', 'miaf'])), ALL)).toBe(true);
  });

  it('checks avif first, so a heic major with a compatible avif is AVIF', async () => {
    expect(await accepted(blob(ftyp('heic', ['mif1', 'avif'])), ALL)).toBe(true);
  });

  it('rejects mif1 with heic, and mif1 or msf1 without avif', async () => {
    expect(await accepted(blob(ftyp('mif1', ['mif1', 'heic'])), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('mif1', ['mif1', 'miaf'])), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('msf1', ['msf1', 'hevc'])), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('msf1', ['msf1'])), ALL)).toBe(false);
  });

  it.each(['heic', 'heix', 'hevc', 'heim', 'heis', 'hevm'])('rejects a %s major', async (major) => {
    expect(await accepted(blob(ftyp(major, [])), ALL)).toBe(false);
  });

  it('rejects other ISO-BMFF files such as mp4', async () => {
    expect(await accepted(blob(ftyp('isom', ['isom', 'mp42'])), ALL)).toBe(false);
  });

  it('needs avif in the accept list', async () => {
    expect(await accepted(blob(ftyp('avif', [])), ['image/png'])).toBe(false);
  });

  it('reads brands only within the declared box size', async () => {
    // Declared size covers the header and one brand; the avif brand sits after the box.
    expect(await accepted(blob(ftyp('mif1', ['mif1', 'avif'], 20)), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('mif1', ['avif', 'mif1'], 20)), ALL)).toBe(true);
    // Smaller than the 16-byte header: only the major brand counts.
    expect(await accepted(blob(ftyp('mif1', ['avif'], 12)), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('avif', ['mif1'], 12)), ALL)).toBe(true);
    // Not even a major brand.
    expect(await accepted(blob(ftyp('avif', [], 8)), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('avif', [], 0)), ALL)).toBe(false);
  });

  it('does not read the minor_version as a brand, and does not take a brand the box cuts in half', async () => {
    const box = [...u32(24), ...ascii('ftyp'), ...ascii('mif1'), ...ascii('avif'), ...ascii('heic')];
    expect(await accepted(blob(box), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('mif1', ['xxxx', 'avif'], 22)), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('mif1', ['xxxx', 'avif'], 24)), ALL)).toBe(true);
  });

  it('matches whole compatible brands, never an avif that straddles two', async () => {
    expect(await accepted(blob(ftyp('mif1', ['xxav', 'ifyy'])), ALL)).toBe(false);
    expect(await accepted(blob(ftyp('mif1', ['xxxx', 'avif'])), ALL)).toBe(true);
  });

  it('caps the compatible brands at 64', async () => {
    const filler = Array.from({ length: 63 }, (_, i) => `x${String(i).padStart(3, '0')}`);
    expect(await accepted(blob(ftyp('mif1', [...filler, 'avif'])), ALL)).toBe(true);
    expect(await accepted(blob(ftyp('mif1', [...filler, 'miaf', 'avif'])), ALL)).toBe(false);
  });

  it('never throws on truncation and never reads half a brand', async () => {
    const full = ftyp('mif1', ['mif1', 'avif', 'miaf']);
    for (let n = 0; n <= full.length; n++) {
      const r = await accepted(blob(full.slice(0, n)), ALL);
      expect(r).toBe(n >= 24);
    }
    // A declared size beyond the end of the file is bounded by the file.
    expect(await accepted(blob(ftyp('mif1', ['avif'], 4096)), ALL)).toBe(true);
    for (const bytes of [JPEG, PNG, WEBP, GIF89]) {
      for (let n = 0; n <= bytes.length; n++) await expect(accepted(blob(bytes.slice(0, n)), ALL)).resolves.toEqual(expect.any(Boolean));
    }
  });
});
