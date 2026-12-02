// Header walk by declared lengths (PLAN 6.6). No imports: this entry stays free of TipTap, React and node builtins.
export type RasterMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ImageHeader {
  mime: RasterMime;
  width: number;
  height: number;
  alpha: boolean;
  animated: boolean;
}

const MAX_SEGMENTS = 256;
const MAX_OFFSET = 1 << 20;

type Read = (at: number, n: number) => Promise<DataView | null>;

const tag = (v: DataView, at: number): string => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

// A read past the end of the file is a malformed length, so it answers null instead of a short buffer.
const reader = (blob: Blob): Read => async (at, n) => (at < 0 || at + n > blob.size ? null : new DataView(await blob.slice(at, at + n).arrayBuffer()));

async function sniff(read: Read): Promise<RasterMime | null> {
  const v = await read(0, 12);
  if (!v) return null;
  if (v.getUint8(0) === 0xff && v.getUint8(1) === 0xd8 && v.getUint8(2) === 0xff) return 'image/jpeg';
  if (v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) return 'image/png';
  if (tag(v, 0) === 'RIFF' && tag(v, 8) === 'WEBP') return 'image/webp';
  return null;
}

// SOF0 to SOF15 except DHT (C4), JPG (C8) and DAC (CC).
const isSof = (m: number): boolean => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

async function jpegHeader(read: Read, size: number): Promise<ImageHeader | null> {
  let at = 2;
  for (let n = 0; n < MAX_SEGMENTS && at <= MAX_OFFSET; n++) {
    const v = await read(at, 4);
    if (!v || v.getUint8(0) !== 0xff) return null;
    const marker = v.getUint8(1);
    if (marker === 0xff) {
      at += 1; // fill byte before a marker
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // standalone markers carry no length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // image data or EOI before any SOF
    // FF 00 and the reserved markers carry no length. A decoder rescans past them, so a skip by length could hide the real SOF.
    if (marker < 0xc0) return null;
    const length = v.getUint16(2);
    if (at + 2 + length > size) return null;
    if (isSof(marker)) {
      const f = await read(at, 9);
      if (!f || length < 8) return null;
      const height = f.getUint16(5);
      const width = f.getUint16(7);
      return { mime: 'image/jpeg', width, height, alpha: false, animated: false };
    }
    at += 2 + length;
  }
  return null;
}

async function pngHeader(read: Read, size: number): Promise<ImageHeader | null> {
  const h = await read(0, 33);
  if (!h || h.getUint32(8) !== 13 || tag(h, 12) !== 'IHDR') return null;
  const width = h.getUint32(16);
  const height = h.getUint32(20);
  const colour = h.getUint8(25);
  let alpha = colour === 4 || colour === 6;
  let at = 33;
  for (let n = 1; n < MAX_SEGMENTS && at <= MAX_OFFSET; n++) {
    const c = await read(at, 8);
    if (!c) return null;
    const length = c.getUint32(0);
    const type = tag(c, 4);
    if (type === 'IDAT') return { mime: 'image/png', width, height, alpha, animated: false };
    if (type === 'acTL') return { mime: 'image/png', width, height, alpha, animated: true };
    if (type === 'tRNS') alpha = true;
    at += 12 + length; // length, type, payload, CRC
    if (at > size) return null;
  }
  return null;
}

async function webpHeader(read: Read, size: number): Promise<ImageHeader | null> {
  let canvas: { width: number; height: number; alpha: boolean } | null = null;
  let alpha = false;
  const image = (width: number, height: number, own: boolean): ImageHeader => ({
    mime: 'image/webp',
    width: canvas?.width ?? width,
    height: canvas?.height ?? height,
    alpha: alpha || own || (canvas?.alpha ?? false),
    animated: false,
  });
  let at = 12;
  for (let n = 0; n < MAX_SEGMENTS && at <= MAX_OFFSET; n++) {
    const c = await read(at, 8);
    if (!c) return null;
    const type = tag(c, 0);
    const length = c.getUint32(4, true);
    if (at + 8 + length > size) return null;
    if (type === 'ANIM' || type === 'ANMF') return canvas && { mime: 'image/webp', ...canvas, animated: true };
    if (type === 'ALPH') alpha = true;
    if (type === 'VP8X' && length >= 10) {
      const x = await read(at + 8, 10);
      if (!x) return null;
      const flags = x.getUint8(0);
      canvas = {
        width: 1 + (x.getUint8(4) | (x.getUint8(5) << 8) | (x.getUint8(6) << 16)),
        height: 1 + (x.getUint8(7) | (x.getUint8(8) << 8) | (x.getUint8(9) << 16)),
        alpha: (flags & 0x10) !== 0,
      };
      if (flags & 0x02) return { mime: 'image/webp', ...canvas, animated: true };
    }
    if (type === 'VP8 ' && length >= 10) {
      const p = await read(at + 8, 10);
      if (!p || p.getUint8(3) !== 0x9d || p.getUint8(4) !== 0x01 || p.getUint8(5) !== 0x2a) return null;
      return image(p.getUint16(6, true) & 0x3fff, p.getUint16(8, true) & 0x3fff, false);
    }
    if (type === 'VP8L' && length >= 5) {
      const p = await read(at + 8, 5);
      if (!p || p.getUint8(0) !== 0x2f) return null;
      const bits = p.getUint32(1, true);
      return image((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, ((bits >>> 28) & 1) === 1);
    }
    at += 8 + length + (length & 1);
  }
  return null;
}

const RASTER = new Set<string>(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Dimensions, alpha and animation from the header only. The declared type is used when set; an empty one is sniffed
 * (JPEG, PNG, WebP). Anything else, and any malformed or over-limit header, answers null. It never throws.
 */
export async function readHeader(file: File): Promise<ImageHeader | null> {
  if (file.type && !RASTER.has(file.type)) return null;
  try {
    const read = reader(file);
    const mime = await sniff(read);
    if (!mime || (file.type && file.type !== mime)) return null;
    const h = await (mime === 'image/jpeg' ? jpegHeader : mime === 'image/png' ? pngHeader : webpHeader)(read, file.size);
    return h && h.width > 0 && h.height > 0 ? h : null;
  } catch {
    return null;
  }
}
