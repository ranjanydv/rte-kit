import { describe, expect, it, vi } from 'vitest';
import { readHeader } from '../../src/compress/header';
import {
  VP8X_ALPHA,
  VP8X_ANIMATION,
  ascii,
  cat,
  ftyp,
  iccApp2,
  jpeg,
  png,
  pngChunk,
  riff,
  riffChunk,
  segment,
  sof,
  le16,
  le32,
  u16,
  u32,
  spliceAfterSoi,
  vp8,
  vp8l,
  vp8x,
  xmpApp1,
  exifApp1,
} from '../helpers/image-bytes';

const file = (bytes: Uint8Array, type = '') => new File([bytes as BlobPart], 'f', { type });

// Every slice the walker takes, so a test can bound what it read.
function spy(f: File) {
  const reads: [number, number][] = [];
  const real = f.slice.bind(f);
  vi.spyOn(f, 'slice').mockImplementation((s?: number, e?: number, t?: string) => {
    reads.push([s ?? 0, e ?? f.size]);
    return real(s, e, t);
  });
  return { reads, total: () => reads.reduce((n, [s, e]) => n + (e - s), 0), widest: () => Math.max(0, ...reads.map(([s, e]) => e - s)) };
}

const info = (w: number, h: number, alpha = false, animated = false) => expect.objectContaining({ width: w, height: h, alpha, animated });

describe('readHeader: JPEG', () => {
  it('reads baseline and progressive dimensions', async () => {
    expect(await readHeader(file(jpeg({ width: 4032, height: 3024 }), 'image/jpeg'))).toEqual({ mime: 'image/jpeg', width: 4032, height: 3024, alpha: false, animated: false });
    expect(await readHeader(file(jpeg({ width: 640, height: 480, sof: 0xc2 }), 'image/jpeg'))).toEqual(info(640, 480));
  });

  it('walks APP0, DQT and DHT by their lengths, and does not take DHT (C4), JPG (C8) or DAC (CC) for SOF', async () => {
    const before = [segment(0xe0, 14), segment(0xdb, 65), segment(0xc4, 20), segment(0xc8, 4), segment(0xcc, 4), segment(0xdd, 2)];
    expect(await readHeader(file(jpeg({ width: 100, height: 50, before }), 'image/jpeg'))).toEqual(info(100, 50));
  });

  it('reads SOF past 64 KB of EXIF, XMP and ICC, baseline and progressive, in under 4 KB of reads', async () => {
    for (const sof of [0xc0, 0xc2]) {
      const before = [exifApp1(6), segment(0xe1, 65_000), xmpApp1(20_000), iccApp2(30_000)];
      const f = file(jpeg({ width: 4000, height: 3000, sof, before }), 'image/jpeg');
      expect(f.size).toBeGreaterThan(64 * 1024);
      const s = spy(f);
      expect(await readHeader(f)).toEqual(info(4000, 3000));
      expect(s.total()).toBeLessThan(4096);
      expect(s.widest()).toBeLessThanOrEqual(30);
    }
  });

  it('gives null (and does not throw) for SOF past the 1 MB offset cap', async () => {
    const before = Array.from({ length: 17 }, () => segment(0xe1, 65_000));
    const f = file(jpeg({ width: 10, height: 10, before }), 'image/jpeg');
    expect(f.size).toBeGreaterThan(1 << 20);
    expect(await readHeader(f)).toBeNull();
  });

  it('gives null for more than 256 segments before SOF, and reads SOF after exactly 256', async () => {
    const seg = (n: number) => Array.from({ length: n }, () => segment(0xe1, 2));
    expect(await readHeader(file(jpeg({ width: 10, height: 10, before: seg(300) }), 'image/jpeg'))).toBeNull();
    expect(await readHeader(file(jpeg({ width: 10, height: 10, before: seg(255) }), 'image/jpeg'))).toEqual(info(10, 10));
  });

  it('gives null when a length points past the end of the file, and when EOI or SOS comes before SOF', async () => {
    const lie = cat([0xff, 0xd8], segment(0xe1, 10, 5000), segment(0xdb, 2));
    expect(await readHeader(file(lie, 'image/jpeg'))).toBeNull();
    expect(await readHeader(file(cat([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg'))).toBeNull();
    // A real SOF after the SOS segment: only the SOS rule can say null.
    expect(await readHeader(file(cat([0xff, 0xd8], segment(0xda, 4), sof(0xc0, 20, 10)), 'image/jpeg'))).toBeNull();
  });

  it('gives null for an SOF whose declared length runs past the end of the file, even with its 9 bytes present', async () => {
    const short = cat([0xff, 0xd8, 0xff, 0xc0], u16(17), [8], u16(10), u16(10), [1]);
    expect(short.length).toBe(12); // the 9 bytes from the marker are all there
    expect(await readHeader(file(short, 'image/jpeg'))).toBeNull();
  });

  it('skips fill bytes and standalone markers (RST, TEM) before SOF', async () => {
    for (const before of [[[0xff]], [[0xff, 0xff, 0xff]], [[0xff, 0xd0]], [[0xff, 0xd7]], [[0xff, 0x01]]]) {
      expect(await readHeader(file(jpeg({ width: 20, height: 10, before }), 'image/jpeg'))).toEqual(info(20, 10));
    }
  });

  it('gives null for a zero or inconsistent SOF', async () => {
    expect(await readHeader(file(jpeg({ width: 0, height: 10 }), 'image/jpeg'))).toBeNull();
    expect(await readHeader(file(cat([0xff, 0xd8], segment(0xc0, 2)), 'image/jpeg'))).toBeNull();
  });

  it('gives null for an SOF whose declared length is under 8, even when the bytes after it look like a size', async () => {
    for (let length = 2; length < 8; length++) {
      const bytes = cat([0xff, 0xd8], segment(0xc0, [8, 0, 20, 1, 1, 1, 1, 1, 1], length));
      expect(await readHeader(file(bytes, 'image/jpeg'))).toBeNull();
    }
  });

  it('gives null for FF 00 and reserved markers, which a decoder rescans past, so a fake SOF cannot hide the real one', async () => {
    // A decoder skips "FF 00 00 06" as junk and reads the FF E1 as a segment that holds the 100x100 SOF. The real one is 8000x6000.
    const fake = cat(segment(0xe1, cat(sof(0xc0, 100, 100), new Uint8Array(6)), 0x15));
    const crafted = spliceAfterSoi(jpeg({ width: 8000, height: 6000 }), [0xff, 0x00, 0x00, 0x06], fake);
    expect(await readHeader(file(crafted, 'image/jpeg'))).toBeNull();
    expect(await readHeader(file(jpeg({ width: 8000, height: 6000 }), 'image/jpeg'))).toEqual(info(8000, 6000));
    for (const marker of [0x02, 0x7f, 0xbf]) {
      expect(await readHeader(file(spliceAfterSoi(jpeg({ width: 8, height: 6 }), segment(marker, 4)), 'image/jpeg'))).toBeNull();
    }
  });
});

describe('readHeader: PNG', () => {
  it('reads dimensions and the alpha colour types', async () => {
    expect(await readHeader(file(png({ width: 300, height: 200 }), 'image/png'))).toEqual({ mime: 'image/png', width: 300, height: 200, alpha: false, animated: false });
    expect(await readHeader(file(png({ width: 3, height: 2, colorType: 6 }), 'image/png'))).toEqual(info(3, 2, true));
    expect(await readHeader(file(png({ width: 3, height: 2, colorType: 4 }), 'image/png'))).toEqual(info(3, 2, true));
  });

  it('notes tRNS as alpha', async () => {
    expect(await readHeader(file(png({ width: 3, height: 2, colorType: 3, chunks: [pngChunk('PLTE', 6), pngChunk('tRNS', 2)] }), 'image/png'))).toEqual(info(3, 2, true));
  });

  it('finds acTL after a large iTXt, without reading the iTXt payload', async () => {
    const f = file(png({ width: 8, height: 8, chunks: [pngChunk('iTXt', 200_000), pngChunk('acTL', 8)] }), 'image/png');
    const s = spy(f);
    expect(await readHeader(f)).toEqual(info(8, 8, false, true));
    expect(s.total()).toBeLessThan(200);
  });

  it('finds tRNS after a large iCCP, and stops at IDAT', async () => {
    const f = file(png({ width: 8, height: 8, chunks: [pngChunk('iCCP', 100_000), pngChunk('zTXt', 50_000), pngChunk('tRNS', 6)] }), 'image/png');
    const s = spy(f);
    expect(await readHeader(f)).toEqual(info(8, 8, true));
    expect(s.total()).toBeLessThan(200);
  });

  it('gives null when IHDR is not first, or its length is wrong', async () => {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    // Both carry a plausible 10x10 where IHDR would hold it, so only the IHDR and length checks can say null.
    const dims = [...u32(10), ...u32(10), 8, 2, 0, 0, 0];
    expect(await readHeader(file(cat(sig, pngChunk('gAMA', dims), pngChunk('IDAT', 4)), 'image/png'))).toBeNull();
    expect(await readHeader(file(cat(sig, pngChunk('IHDR', dims.slice(0, 12)), [0], pngChunk('IDAT', 4)), 'image/png'))).toBeNull();
  });

  it('gives null for 256 chunks without IDAT, and for a chunk length past the end of the file', async () => {
    const many = Array.from({ length: 300 }, () => pngChunk('tEXt', 2));
    expect(await readHeader(file(png({ width: 8, height: 8, chunks: many }), 'image/png'))).toBeNull();
    expect(await readHeader(file(png({ width: 8, height: 8, chunks: [pngChunk('iTXt', 10, 1_000_000)] }), 'image/png'))).toBeNull();
    expect(await readHeader(file(png({ width: 8, height: 8, chunks: [pngChunk('iTXt', 10, 0xffffffff)] }), 'image/png'))).toBeNull();
  });

  it('gives null for a PNG that ends before IDAT', async () => {
    expect(await readHeader(file(png({ width: 8, height: 8, noIdat: true }), 'image/png'))).toBeNull();
  });
});

describe('readHeader: WebP', () => {
  it('reads lossy VP8, lossless VP8L (with its alpha bit) and extended VP8X', async () => {
    expect(await readHeader(file(riff(vp8(320, 240)), 'image/webp'))).toEqual({ mime: 'image/webp', width: 320, height: 240, alpha: false, animated: false });
    expect(await readHeader(file(riff(vp8l(321, 241, true)), 'image/webp'))).toEqual(info(321, 241, true));
    expect(await readHeader(file(riff(vp8l(21, 22)), 'image/webp'))).toEqual(info(21, 22, false));
    expect(await readHeader(file(riff(vp8x(5000, 4000, VP8X_ALPHA), vp8(5000, 4000)), 'image/webp'))).toEqual(info(5000, 4000, true));
  });

  it('skips ICCP and EXIF chunks by length, including odd lengths with padding', async () => {
    const f = file(riff(vp8x(64, 32), riffChunk('ICCP', 100_001), riffChunk('EXIF', 7), vp8(64, 32)), 'image/webp');
    const s = spy(f);
    expect(await readHeader(f)).toEqual(info(64, 32));
    expect(s.total()).toBeLessThan(200);
  });

  it('detects animation from the VP8X flag alone, from an ANIM chunk alone, and from an ANMF chunk alone', async () => {
    expect(await readHeader(file(riff(vp8x(10, 10, VP8X_ANIMATION)), 'image/webp'))).toEqual(info(10, 10, false, true));
    expect(await readHeader(file(riff(vp8x(10, 10), riffChunk('ANIM', 6), vp8(10, 10)), 'image/webp'))).toEqual(info(10, 10, false, true));
    expect(await readHeader(file(riff(vp8x(10, 10), riffChunk('ANMF', 16), vp8(10, 10)), 'image/webp'))).toEqual(info(10, 10, false, true));
  });

  it('keeps 14 bits of a VP8 size, ignoring the scale bits', async () => {
    const scaled = riffChunk('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(320 | 0x4000), ...le16(240 | 0x8000), 0, 0]);
    expect(await readHeader(file(riff(scaled), 'image/webp'))).toEqual(info(320, 240));
  });

  it('gives null for a VP8L chunk without its 0x2f signature', async () => {
    const bits = (9 | (9 << 14)) >>> 0;
    expect(await readHeader(file(riff(riffChunk('VP8L', [0x2e, ...le32(bits)])), 'image/webp'))).toBeNull();
    expect(await readHeader(file(riff(riffChunk('VP8L', [0x2f, ...le32(bits)])), 'image/webp'))).toEqual(info(10, 10));
  });

  it('notes an ALPH chunk as alpha', async () => {
    expect(await readHeader(file(riff(vp8x(10, 10), riffChunk('ALPH', 3), vp8(10, 10)), 'image/webp'))).toEqual(info(10, 10, true));
  });

  it('gives null for a chunk past the end of the file, or a RIFF with no image chunk', async () => {
    expect(await readHeader(file(riff(riffChunk('ICCP', 4, 90_000), vp8(1, 1)), 'image/webp'))).toBeNull();
    expect(await readHeader(file(riff(riffChunk('EXIF', 4)), 'image/webp'))).toBeNull();
    expect(await readHeader(file(riff(vp8x(10, 10)), 'image/webp'))).toBeNull();
  });

  it('gives null for a VP8, VP8L or animated VP8X chunk whose length runs past the end of the file', async () => {
    const lossy = [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(320), ...le16(240), 0, 0, 0, 0];
    const lossless = [0x2f, ...le32((320 - 1) | ((240 - 1) << 14))];
    const extended = [VP8X_ANIMATION, 0, 0, 0, 9, 0, 0, 9, 0, 0];
    for (const bytes of [riffChunk('VP8 ', lossy, 5000), riffChunk('VP8L', lossless, 5000), riffChunk('VP8X', extended, 5000)]) {
      expect(await readHeader(file(riff(bytes), 'image/webp'))).toBeNull();
    }
    expect(await readHeader(file(riff(riffChunk('VP8 ', lossy)), 'image/webp'))).toEqual(info(320, 240));
  });

  it('gives null for a VP8 chunk without its 9d 01 2a start code, whichever byte is wrong', async () => {
    const lossy = (code: number[]) => riffChunk('VP8 ', [0, 0, 0, ...code, ...le16(10), ...le16(10), 0, 0]);
    for (const code of [[0x9c, 0x01, 0x2a], [0x9d, 0x00, 0x2a], [0x9d, 0x01, 0x00]]) {
      expect(await readHeader(file(riff(lossy(code)), 'image/webp'))).toBeNull();
    }
    expect(await readHeader(file(riff(lossy([0x9d, 0x01, 0x2a])), 'image/webp'))).toEqual(info(10, 10));
  });

  it('gives null for more than 256 chunks before the image', async () => {
    const many = Array.from({ length: 300 }, () => riffChunk('JUNK', 2));
    expect(await readHeader(file(riff(...many, vp8(1, 1)), 'image/webp'))).toBeNull();
  });
});

describe('readHeader: which files are read at all', () => {
  it('reads nothing for a declared type that is not JPEG, PNG or WebP', async () => {
    for (const type of ['image/gif', 'image/svg+xml', 'image/avif', 'image/heic', 'application/pdf']) {
      const f = file(png({ width: 1, height: 1 }), type);
      const s = spy(f);
      expect(await readHeader(f)).toBeNull();
      expect(s.reads).toEqual([]);
    }
  });

  it('sniffs an empty MIME as JPEG, PNG or WebP, and gives null for GIF, AVIF, HEIC and unknown bytes', async () => {
    expect(await readHeader(file(jpeg({ width: 7, height: 9 })))).toEqual(info(7, 9));
    expect(await readHeader(file(png({ width: 7, height: 9 })))).toEqual(info(7, 9));
    expect(await readHeader(file(riff(vp8(7, 9))))).toEqual(info(7, 9));
    expect(await readHeader(file(cat(ascii('GIF89a'), [1, 0, 1, 0])))).toBeNull();
    expect(await readHeader(file(ftyp('mif1', ['avif'])))).toBeNull();
    expect(await readHeader(file(ftyp('mif1', ['heic'])))).toBeNull();
    expect(await readHeader(file(cat(ascii('<svg xmlns="http://www.w3.org/2000/svg"/>'))))).toBeNull();
  });

  it('gives null when the bytes do not match the declared type', async () => {
    expect(await readHeader(file(png({ width: 7, height: 9 }), 'image/jpeg'))).toBeNull();
    expect(await readHeader(file(jpeg({ width: 7, height: 9 }), 'image/webp'))).toBeNull();
    expect(await readHeader(file(riff(vp8(7, 9)), 'image/png'))).toBeNull();
  });

  it('uses a declared type over the bytes: a JPEG labelled PNG is not sniffed', async () => {
    expect(await readHeader(file(jpeg({ width: 7, height: 9 }), 'image/png'))).toBeNull();
  });
});

describe('readHeader: fuzz', () => {
  const valid = [
    ['jpeg', jpeg({ width: 20, height: 10, before: [exifApp1(6), segment(0xdb, 65)] }), 'image/jpeg'],
    ['png', png({ width: 20, height: 10, colorType: 6, chunks: [pngChunk('iCCP', 300), pngChunk('tRNS', 3)] }), 'image/png'],
    ['webp', riff(vp8x(20, 10, VP8X_ALPHA), riffChunk('ICCP', 33), riffChunk('EXIF', 5), vp8(20, 10)), 'image/webp'],
  ] as const;

  it.each(valid)('every truncation of a %s never throws and never reads past the end', async (_n, bytes, type) => {
    for (let n = 0; n <= bytes.length; n++) {
      const f = file(bytes.subarray(0, n), type);
      const s = spy(f);
      const h = await readHeader(f);
      expect(s.reads.every(([a, b]) => a >= 0 && b <= f.size && b >= a)).toBe(true);
      if (n < bytes.length && h) expect(h.width).toBeGreaterThan(0);
    }
    expect(await readHeader(file(bytes, type))).not.toBeNull();
  });

  it('survives byte noise in every position of a header', async () => {
    for (const [, bytes, type] of valid) {
      for (let i = 0; i < Math.min(bytes.length, 120); i++) {
        for (const v of [0x00, 0xff, 0x7f]) {
          const noisy = bytes.slice();
          noisy[i] = v;
          const f = file(noisy, type);
          const s = spy(f);
          await readHeader(f);
          expect(s.reads.every(([a, b]) => a >= 0 && b <= f.size)).toBe(true);
        }
      }
    }
  });

  it('gives null for empty and one-byte files', async () => {
    for (const type of ['', 'image/jpeg', 'image/png', 'image/webp']) {
      expect(await readHeader(file(new Uint8Array(0), type))).toBeNull();
      expect(await readHeader(file(new Uint8Array([0xff]), type))).toBeNull();
    }
  });

  it('gives null, not a throw, when reading the blob fails', async () => {
    const f = file(jpeg({ width: 3, height: 3 }), 'image/jpeg');
    vi.spyOn(f, 'slice').mockImplementation(() => ({ arrayBuffer: () => Promise.reject(new Error('read')) }) as Blob);
    expect(await readHeader(f)).toBeNull();
  });
});
