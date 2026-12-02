import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { compressImage, type CompressResult } from '../../src/compress';
import type { UploadOptions } from '../../src/upload';
import { ascii, cat, exifApp1, ftyp, jpeg, png, pngChunk, riff, riffChunk, vp8, vp8x, VP8X_ANIMATION } from '../helpers/image-bytes';

const BIG = 50_000; // original bytes, larger than the stubbed 1000-byte encode unless a test says otherwise

const jpegFile = (w: number, h: number, o: { tail?: number; name?: string; type?: string } = {}) =>
  new File([jpeg({ width: w, height: h, tail: o.tail ?? BIG }) as BlobPart], o.name ?? 'photo.JPG', { type: o.type ?? 'image/jpeg', lastModified: 1_700_000_000_000 });
const pngFile = (w: number, h: number, colorType = 2, tail = BIG) =>
  new File([png({ width: w, height: h, colorType, tail }) as BlobPart], 'shot.png', { type: 'image/png', lastModified: 42 });

interface Bitmap {
  width: number;
  height: number;
  close: ReturnType<typeof vi.fn>;
}
interface Encoded {
  kind: 'offscreen' | 'html';
  type: string;
  quality: number | undefined;
  width: number;
  height: number;
  filled: string | null;
}
type Encoder = (type: string, kind: Encoded['kind']) => Blob | null | Error;

// Browser stubs: the decoder and the two canvases record what they were asked, and the tests choose what they answer.
function browser(o: { size?: [number, number]; decode?: (file: Blob, opts: unknown) => Promise<{ width: number; height: number }>; encode?: Encoder; offscreen?: boolean } = {}) {
  const bitmaps: Bitmap[] = [];
  const decodes: { file: Blob; opts: unknown }[] = [];
  const encodes: Encoded[] = [];
  const draws: { src: unknown; args: number[] }[] = [];
  const encode: Encoder = o.encode ?? ((type) => new Blob([new Uint8Array(1000)], { type }));
  const answer = (c: { width: number; height: number; filled: string | null }, type: string, quality: number | undefined, kind: Encoded['kind']) => {
    encodes.push({ kind, type, quality, width: c.width, height: c.height, filled: c.filled });
    return encode(type, kind);
  };
  const context = (c: { filled: string | null }) => ({
    imageSmoothingQuality: '',
    fillStyle: '',
    fillRect(this: { fillStyle: string }) {
      c.filled = this.fillStyle;
    },
    drawImage: (src: unknown, ...args: number[]) => void draws.push({ src, args }),
  });
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async (file: Blob, opts: unknown) => {
      decodes.push({ file, opts });
      const d = o.decode ? await o.decode(file, opts) : { width: o.size?.[0] ?? 100, height: o.size?.[1] ?? 100 };
      const b: Bitmap = { ...d, close: vi.fn() };
      bitmaps.push(b);
      return b;
    }),
  );
  if (o.offscreen !== false) {
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        filled: string | null = null;
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return context(this);
        }
        async convertToBlob(opts: { type: string; quality?: number }) {
          const r = answer(this, opts.type, opts.quality, 'offscreen');
          if (r instanceof Error) throw r;
          return r;
        }
      },
    );
  }
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      filled: null as string | null,
      getContext() {
        return context(this);
      },
      toBlob(this: { width: number; height: number; filled: string | null }, cb: (b: Blob | null) => void, type: string, quality?: number) {
        const r = answer(this, type, quality, 'html');
        cb(r instanceof Error ? null : r);
      },
    }),
  });
  return { bitmaps, decodes, encodes, draws };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = (ms = 15) => new Promise((r) => setTimeout(r, ms));

describe('compressImage: what is passed through unchanged', () => {
  const GIF = cat(ascii('GIF89a'), [1, 0, 1, 0, 0, 0, 0]);
  const SVG = cat(ascii('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'));

  it.each([
    ['gif', GIF, 'image/gif'],
    ['svg', SVG, 'image/svg+xml'],
    ['avif', ftyp('avif', ['mif1']), 'image/avif'],
    ['heic', ftyp('heic', ['mif1']), 'image/heic'],
    ['pdf', cat(ascii('%PDF-1.7')), 'application/pdf'],
    ['gif without a MIME', GIF, ''],
    ['AVIF (major mif1, compatible avif) without a MIME', ftyp('mif1', ['avif', 'miaf']), ''],
    ['HEIC without a MIME', ftyp('mif1', ['heic']), ''],
    ['unknown bytes without a MIME', new Uint8Array(64), ''],
  ])('skips %s and never decodes it', async (_n, bytes, type) => {
    const b = browser();
    const f = new File([bytes as BlobPart], 'x', { type });
    const r = await compressImage(f);
    expect(r).toEqual({ file: f, width: null, height: null, status: 'skipped' });
    expect(r.file).toBe(f);
    expect(b.decodes).toEqual([]);
  });

  it('skips an AVIF whose ftyp size is smaller than its brand list, without throwing', async () => {
    const b = browser();
    const f = new File([ftyp('mif1', ['avif'], 12) as BlobPart], 'x');
    expect((await compressImage(f)).status).toBe('skipped');
    expect(b.decodes).toEqual([]);
  });

  it('skips an APNG, an animated WebP by flag, by ANIM chunk alone and by ANMF chunk alone', async () => {
    const b = browser();
    const apng = new File([png({ width: 8, height: 8, chunks: [pngChunk('iTXt', 90_000), pngChunk('acTL', 8)] }) as BlobPart], 'a.png', { type: 'image/png' });
    const flag = new File([riff(vp8x(8, 8, VP8X_ANIMATION)) as BlobPart], 'a.webp', { type: 'image/webp' });
    const anim = new File([riff(vp8x(8, 8), riffChunk('ANIM', 6), vp8(8, 8)) as BlobPart], 'b.webp', { type: 'image/webp' });
    const anmf = new File([riff(vp8x(8, 8), riffChunk('ANMF', 16), vp8(8, 8)) as BlobPart], 'c.webp', { type: 'image/webp' });
    for (const f of [apng, flag, anim, anmf]) {
      const r = await compressImage(f);
      expect(r).toEqual({ file: f, width: null, height: null, status: 'skipped' });
      expect(r.file).toBe(f);
    }
    expect(b.decodes).toEqual([]);
  });

  it('skips a truncated or malformed header without decoding', async () => {
    const b = browser();
    const whole = jpeg({ width: 100, height: 100 });
    for (const bytes of [whole.subarray(0, 9), png({ width: 8, height: 8 }).subarray(0, 20), riff(vp8(8, 8)).subarray(0, 14), cat([0xff, 0xd8], new Uint8Array(40))]) {
      const type = bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : 'image/webp';
      const f = new File([bytes as BlobPart], 'x', { type });
      expect((await compressImage(f)).status).toBe('skipped');
    }
    expect(b.decodes).toEqual([]);
  });

  it('skips an image above maxInputPixels and never calls the decoder', async () => {
    const b = browser();
    const f = jpegFile(8000, 6000); // 48 MP, over the 40 MP default
    expect((await compressImage(f)).status).toBe('skipped');
    const g = jpegFile(1000, 1000);
    expect((await compressImage(g, { maxInputPixels: 999_999 })).status).toBe('skipped');
    expect(b.decodes).toEqual([]);
    expect((await compressImage(g, { maxInputPixels: 1_000_000 })).status).toBe('compressed');
  });
});

describe('compressImage: the result', () => {
  it('re-encodes to WebP at quality 0.8, renames the file and keeps lastModified', async () => {
    const b = browser({ size: [4000, 3000] });
    const f = jpegFile(4000, 3000);
    const r = await compressImage(f);
    expect(r.status).toBe('compressed');
    expect(r.file.name).toBe('photo.webp');
    expect(r.file.type).toBe('image/webp');
    expect(r.file.lastModified).toBe(f.lastModified);
    expect([r.width, r.height]).toEqual([1920, 1440]);
    expect(b.encodes).toEqual([{ kind: 'offscreen', type: 'image/webp', quality: 0.8, width: 1920, height: 1440, filled: null }]);
    expect(b.draws[0]?.args).toEqual([0, 0, 1920, 1440]);
  });

  it.each([
    ['image/jpeg', 'photo.jpg'],
    ['image/png', 'photo.png'],
    ['image/webp', 'photo.webp'],
  ] as const)('names a %s output by its extension', async (mime, name) => {
    browser();
    const r = await compressImage(jpegFile(200, 100), { mime });
    expect([r.file.type, r.file.name]).toEqual([mime, name]);
  });

  it('adds the extension to a name without one, and keeps dots inside the name', async () => {
    browser();
    expect((await compressImage(jpegFile(200, 100, { name: 'IMG' }))).file.name).toBe('IMG.webp');
    expect((await compressImage(jpegFile(200, 100, { name: 'a.b.c.jpeg' }))).file.name).toBe('a.b.c.webp');
  });

  it('never asks for a zero-pixel side on an extreme aspect ratio', async () => {
    const b = browser({ size: [1, 20000] });
    const r = await compressImage(jpegFile(1, 20000));
    expect(b.encodes.map((e) => [e.width, e.height])).toEqual([[1, 1920]]);
    expect([r.width, r.height]).toEqual([1, 1920]);
  });

  it('passes quality and scales within maxWidth and maxHeight', async () => {
    const b = browser({ size: [3000, 1000] });
    const r = await compressImage(jpegFile(3000, 1000), { maxWidth: 1500, maxHeight: 400, quality: 0.5 });
    expect([r.width, r.height]).toEqual([1200, 400]);
    expect(b.encodes[0]).toMatchObject({ quality: 0.5, width: 1200, height: 400 });
  });

  it('never upscales', async () => {
    const b = browser({ size: [100, 50] });
    const r = await compressImage(jpegFile(100, 50), { maxWidth: 4000, maxHeight: 4000 });
    expect([r.width, r.height]).toEqual([100, 50]);
    expect(b.encodes[0]).toMatchObject({ width: 100, height: 50 });
  });

  it('decodes with the orientation from the image', async () => {
    const b = browser();
    await compressImage(jpegFile(100, 50));
    expect(b.decodes[0]?.opts).toEqual({ imageOrientation: 'from-image' });
  });

  it('reports the decoded, oriented size, which is swapped against SOF for EXIF 5 to 8', async () => {
    const b = browser({ size: [3000, 4000] });
    const bytes = jpeg({ width: 4000, height: 3000, before: [exifApp1(6)], tail: BIG });
    const r = await compressImage(new File([bytes as BlobPart], 'rot.jpg', { type: 'image/jpeg' }));
    expect(r.status).toBe('compressed');
    expect([r.width, r.height]).toEqual([1440, 1920]);
    expect(b.encodes[0]).toMatchObject({ width: 1440, height: 1920 });
  });

  it('compresses an empty-MIME JPEG, PNG and WebP by signature', async () => {
    browser();
    for (const bytes of [jpeg({ width: 100, height: 50, tail: BIG }), png({ width: 100, height: 50, tail: BIG }), riff(vp8(100, 50), riffChunk('JUNK', BIG))]) {
      expect((await compressImage(new File([bytes as BlobPart], 'noext'))).status).toBe('compressed');
    }
  });

  it('keeps a smaller original: same file, status unchanged, original size and no rename', async () => {
    browser({ size: [100, 50], encode: (type) => new Blob([new Uint8Array(9000)], { type }) });
    const f = jpegFile(100, 50, { tail: 100 });
    const r = await compressImage(f);
    expect(r).toEqual({ file: f, width: 100, height: 50, status: 'unchanged' });
    expect(r.file).toBe(f);
  });

  it('keeps an original of equal size', async () => {
    const f = jpegFile(100, 50, { tail: 100 });
    browser({ size: [100, 50], encode: (type) => new Blob([new Uint8Array(f.size)], { type }) });
    expect((await compressImage(f)).file).toBe(f);
  });

  it('does not keep an original that is over the limits just because it is smaller', async () => {
    browser({ size: [4000, 3000], encode: (type) => new Blob([new Uint8Array(9000)], { type }) });
    const f = jpegFile(4000, 3000, { tail: 100 });
    const r = await compressImage(f);
    expect(r.status).toBe('compressed');
    expect([r.width, r.height]).toEqual([1920, 1440]);
  });
});

describe('compressImage: decode', () => {
  it('closes every bitmap, and when encoding fails too', async () => {
    const ok = browser();
    await compressImage(jpegFile(100, 50));
    expect(ok.bitmaps.map((x) => x.close.mock.calls.length)).toEqual([1]);
    vi.unstubAllGlobals();
    const bad = browser({ encode: () => new Error('no') });
    await compressImage(jpegFile(100, 50));
    expect(bad.bitmaps.map((x) => x.close.mock.calls.length)).toEqual([1]);
  });

  it('falls back to an HTMLImageElement and an object URL, and revokes the URL', async () => {
    const b = browser();
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('unsupported')));
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 3000;
        naturalHeight = 2000;
        src = '';
        decode = () => Promise.resolve();
      },
    );
    const r = await compressImage(jpegFile(3000, 2000));
    expect(r.status).toBe('compressed');
    expect([r.width, r.height]).toEqual([1920, 1280]);
    expect(created).toHaveBeenCalledTimes(1);
    expect(revoked).toHaveBeenCalledWith('blob:x');
    expect(b.draws[0]?.src).toBeInstanceOf((globalThis as unknown as { Image: new () => object }).Image);
  });

  it('revokes the object URL when the image fails to decode, and then passes the file through', async () => {
    browser();
    vi.stubGlobal('createImageBitmap', undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:y');
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = () => Promise.reject(new Error('broken'));
      },
    );
    const f = jpegFile(100, 50);
    expect(await compressImage(f)).toEqual({ file: f, width: null, height: null, status: 'skipped' });
    expect(revoked).toHaveBeenCalledWith('blob:y');
  });

  it('runs two decodes one after the other', async () => {
    const gates: (() => void)[] = [];
    const b = browser({ decode: () => new Promise((resolve) => gates.push(() => resolve({ width: 100, height: 50 }))) });
    const first = compressImage(jpegFile(100, 50));
    const second = compressImage(jpegFile(100, 50));
    await vi.waitFor(() => expect(b.decodes.length).toBe(1));
    await settle();
    expect(b.decodes.length).toBe(1);
    gates[0]?.();
    await first;
    await vi.waitFor(() => expect(b.decodes.length).toBe(2));
    gates[1]?.();
    expect((await second).status).toBe('compressed');
  });

  it('lets the second call run after the first one failed', async () => {
    browser({ encode: () => new Error('x') });
    await compressImage(jpegFile(100, 50));
    vi.unstubAllGlobals();
    browser();
    expect((await compressImage(jpegFile(100, 50))).status).toBe('compressed');
  });
});

describe('compressImage: encode', () => {
  const asPng = (type: string) => new Blob([new Uint8Array(1000)], { type: type === 'image/webp' ? 'image/png' : type });

  it('retries as JPEG when the canvas answers PNG for WebP, for an opaque source', async () => {
    const b = browser({ encode: asPng });
    const r = await compressImage(jpegFile(200, 100));
    expect(b.encodes.map((e) => e.type)).toEqual(['image/webp', 'image/jpeg']);
    expect([r.status, r.file.type, r.file.name]).toEqual(['compressed', 'image/jpeg', 'photo.jpg']);
  });

  it('keeps the original for a source with alpha when the canvas answers PNG for WebP', async () => {
    const b = browser({ size: [200, 100], encode: asPng });
    const f = pngFile(200, 100, 6);
    const r = await compressImage(f);
    expect(r).toEqual({ file: f, width: 200, height: 100, status: 'unchanged' });
    expect(b.encodes.map((e) => e.type)).toEqual(['image/webp']);
  });

  it('keeps the original for a PNG with tRNS alpha too', async () => {
    browser({ encode: asPng });
    const bytes = png({ width: 10, height: 10, colorType: 3, chunks: [pngChunk('PLTE', 6), pngChunk('iCCP', 70_000), pngChunk('tRNS', 2)] });
    const f = new File([bytes as BlobPart], 'p.png', { type: 'image/png' });
    expect((await compressImage(f)).file).toBe(f);
  });

  it('flattens an alpha source onto `background` for the JPEG fallback', async () => {
    const b = browser({ encode: asPng });
    const r = await compressImage(pngFile(200, 100, 6), { background: '#fff' });
    expect(b.encodes.map((e) => [e.type, e.filled])).toEqual([
      ['image/webp', null],
      ['image/jpeg', '#fff'],
    ]);
    expect([r.status, r.file.type, r.file.name]).toEqual(['compressed', 'image/jpeg', 'shot.jpg']);
  });

  it('does not flatten when WebP encodes fine', async () => {
    const b = browser();
    await compressImage(pngFile(200, 100, 6), { background: '#fff' });
    expect(b.encodes.map((e) => [e.type, e.filled])).toEqual([['image/webp', null]]);
  });

  it('asks for JPEG directly: alpha needs a background, otherwise the original stays', async () => {
    const b = browser();
    const f = pngFile(200, 100, 6);
    expect((await compressImage(f, { mime: 'image/jpeg' })).file).toBe(f);
    expect(b.encodes).toEqual([]);
    const r = await compressImage(f, { mime: 'image/jpeg', background: '#000' });
    expect(b.encodes.map((e) => [e.type, e.filled])).toEqual([['image/jpeg', '#000']]);
    expect(r.file.type).toBe('image/jpeg');
  });

  it('falls back to the HTML canvas when OffscreenCanvas throws, either when created or when encoding', async () => {
    const b = browser({ encode: (_t, kind) => (kind === 'offscreen' ? new Error('no') : new Blob([new Uint8Array(500)], { type: 'image/webp' })) });
    const r = await compressImage(jpegFile(200, 100));
    expect(b.encodes.map((e) => e.kind)).toEqual(['offscreen', 'html']);
    expect(r.status).toBe('compressed');
    vi.unstubAllGlobals();
    const c = browser({ offscreen: false });
    expect((await compressImage(jpegFile(200, 100))).status).toBe('compressed');
    expect(c.encodes.map((e) => e.kind)).toEqual(['html']);
  });

  it('treats a null blob as a failure and tries the other canvas', async () => {
    const b = browser({ encode: (type, kind) => (kind === 'offscreen' ? (null as unknown as Blob) : new Blob([new Uint8Array(500)], { type })) });
    expect((await compressImage(jpegFile(200, 100))).status).toBe('compressed');
    expect(b.encodes.map((e) => e.kind)).toEqual(['offscreen', 'html']);
  });

  it('keeps the original when a null blob and a failed fallback leave nothing', async () => {
    const b = browser({ size: [200, 100], encode: (_t, kind) => (kind === 'offscreen' ? (null as unknown as Blob) : null) });
    const f = jpegFile(200, 100);
    const r = await compressImage(f);
    expect(r).toEqual({ file: f, width: 200, height: 100, status: 'unchanged' });
    expect(b.encodes.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the original when every encode throws', async () => {
    browser({ size: [200, 100], encode: () => new Error('no encoder') });
    const f = jpegFile(200, 100);
    const r = await compressImage(f);
    expect(r.file).toBe(f);
    expect(r.status).toBe('unchanged');
  });

  it('keeps the original when the JPEG retry fails too', async () => {
    const f = jpegFile(200, 100);
    browser({ size: [200, 100], encode: (type) => (type === 'image/jpeg' ? new Error('no') : asPng(type)) });
    expect((await compressImage(f)).file).toBe(f);
  });

  it('keeps the original when a requested PNG or JPEG comes back as another type', async () => {
    browser({ size: [200, 100], encode: () => new Blob([new Uint8Array(10)], { type: 'image/gif' }) });
    const f = jpegFile(200, 100);
    expect((await compressImage(f, { mime: 'image/png' })).file.type).toBe('image/jpeg');
    expect((await compressImage(f, { mime: 'image/jpeg' })).file).toBe(f);
  });
});

describe('compressImage: signal', () => {
  const aborted = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

  it('rejects with AbortError before decoding when already aborted', async () => {
    const b = browser();
    const ac = new AbortController();
    ac.abort();
    await expect(compressImage(jpegFile(100, 50), { signal: ac.signal })).rejects.toSatisfy(aborted);
    expect(b.decodes).toEqual([]);
  });

  it('rejects with AbortError after decode, closing the bitmap and never encoding', async () => {
    const ac = new AbortController();
    const b = browser({
      decode: async () => {
        ac.abort();
        return { width: 100, height: 50 };
      },
    });
    await expect(compressImage(jpegFile(100, 50), { signal: ac.signal })).rejects.toSatisfy(aborted);
    expect(b.bitmaps[0]?.close).toHaveBeenCalledTimes(1);
    expect(b.encodes).toEqual([]);
  });

  it('rejects with AbortError after encode, closing the bitmap', async () => {
    const ac = new AbortController();
    const b = browser({
      encode: (type) => {
        ac.abort();
        return new Blob([new Uint8Array(1000)], { type });
      },
    });
    await expect(compressImage(jpegFile(100, 50), { signal: ac.signal })).rejects.toSatisfy(aborted);
    expect(b.bitmaps[0]?.close).toHaveBeenCalledTimes(1);
  });

  it('rejects a call that was waiting in the queue when its signal aborts', async () => {
    const gates: (() => void)[] = [];
    const b = browser({ decode: () => new Promise((resolve) => gates.push(() => resolve({ width: 100, height: 50 }))) });
    const ac = new AbortController();
    const first = compressImage(jpegFile(100, 50));
    const second = compressImage(jpegFile(100, 50), { signal: ac.signal });
    await vi.waitFor(() => expect(b.decodes.length).toBe(1));
    ac.abort();
    gates[0]?.();
    await first;
    await expect(second).rejects.toSatisfy(aborted);
    expect(b.decodes.length).toBe(1);
  });

  it('rejects with AbortError when the signal aborts while a decode fails, through the <img> fallback too', async () => {
    const ac = new AbortController();
    const b = browser({
      decode: async () => {
        ac.abort();
        throw new Error('bitmap');
      },
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:z');
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = () => Promise.reject(new Error('broken'));
      },
    );
    await expect(compressImage(jpegFile(100, 50), { signal: ac.signal })).rejects.toSatisfy(aborted);
    expect(revoked).toHaveBeenCalledWith('blob:z');
    expect(b.encodes).toEqual([]);
  });

  it('does not let a fallback swallow an abort that arrives during a failed encode', async () => {
    const ac = new AbortController();
    browser({
      encode: () => {
        ac.abort();
        return new Error('fail');
      },
    });
    await expect(compressImage(jpegFile(100, 50), { signal: ac.signal })).rejects.toSatisfy(aborted);
  });
});

describe('compressImage: the upload pipeline of the spec', () => {
  it('type-checks as UploadOptions.transform', async () => {
    browser({ size: [100, 50] });
    const transform: NonNullable<UploadOptions['transform']> = (f, ctx) =>
      compressImage(f, { signal: ctx.signal }).then((r) => ({ file: r.file, width: r.width ?? undefined, height: r.height ?? undefined }));
    expectTypeOf(compressImage).parameter(0).toEqualTypeOf<File>();
    expectTypeOf(compressImage).returns.resolves.toEqualTypeOf<CompressResult>();
    expectTypeOf<CompressResult['status']>().toEqualTypeOf<'compressed' | 'unchanged' | 'skipped'>();
    expectTypeOf<CompressResult['width']>().toEqualTypeOf<number | null>();
    const ctx = { id: 'u', source: 'picker', signal: new AbortController().signal, onProgress() {}, onSent() {} } as const;
    const out = await transform(jpegFile(100, 50), ctx);
    expect('file' in out && [out.width, out.height]).toEqual([100, 50]);
  });
});
