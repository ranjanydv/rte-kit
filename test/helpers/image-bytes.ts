// Byte builders for image headers, so tests and the compress browser fixture carry no binary blobs.
// A numeric payload means that many zero bytes; `declared` overrides a length field to build malformed files.
type Bytes = ArrayLike<number>;
export type Payload = Bytes | number;

export const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
export const u16 = (n: number): number[] => [(n >>> 8) & 255, n & 255];
export const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
export const le16 = (n: number): number[] => [n & 255, (n >>> 8) & 255];
export const le24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
export const le32 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

export function cat(...parts: Bytes[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p as ArrayLike<number>, at);
    at += p.length;
  }
  return out;
}

const body = (p: Payload): Bytes => (typeof p === 'number' ? new Uint8Array(p) : p);

// ---------- JPEG ----------
export function segment(marker: number, payload: Payload, declared?: number): Uint8Array {
  const b = body(payload);
  return cat([0xff, marker], u16(declared ?? b.length + 2), b);
}

/** APP1 with an Exif TIFF header and one IFD entry, Orientation (0x0112). */
export function exifApp1(orientation: number): Uint8Array {
  const tiff = [...ascii('MM'), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
  return segment(0xe1, cat(ascii('Exif'), [0, 0], tiff));
}

/** A segment padded to `size` payload bytes, like the XMP packet or ICC profile a camera writes. */
export const xmpApp1 = (size: number): Uint8Array => segment(0xe1, cat(ascii('http://ns.adobe.com/xap/1.0/\0'), new Uint8Array(size)));
export const iccApp2 = (size: number): Uint8Array => segment(0xe2, cat(ascii('ICC_PROFILE\0'), [1, 1], new Uint8Array(size)));

export const sof = (marker: number, width: number, height: number): Uint8Array =>
  cat([0xff, marker], u16(11), [8], u16(height), u16(width), [1, 1, 0x11, 0]);

export interface JpegOptions {
  width: number;
  height: number;
  sof?: number; // 0xC0 baseline, 0xC2 progressive
  before?: Bytes[]; // segments between SOI and SOF
  tail?: number; // entropy-coded bytes after SOS
}

export function jpeg(o: JpegOptions): Uint8Array {
  return cat([0xff, 0xd8], ...(o.before ?? []), sof(o.sof ?? 0xc0, o.width, o.height), [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0], new Uint8Array(o.tail ?? 0), [0xff, 0xd9]);
}

/** Inserts segments right after SOI, the way an EXIF writer patches an existing JPEG. */
export const spliceAfterSoi = (file: Uint8Array, ...segs: Bytes[]): Uint8Array => cat(file.subarray(0, 2), ...segs, file.subarray(2));

// ---------- PNG ----------
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const pngChunk = (type: string, payload: Payload, declared?: number): Uint8Array => {
  const b = body(payload);
  return cat(u32(declared ?? b.length), ascii(type), b, [0, 0, 0, 0]);
};

export const ihdr = (width: number, height: number, colorType = 2): Uint8Array => pngChunk('IHDR', [...u32(width), ...u32(height), 8, colorType, 0, 0, 0]);

export interface PngOptions {
  width: number;
  height: number;
  colorType?: number;
  chunks?: Bytes[]; // between IHDR and IDAT
  noIdat?: boolean;
  tail?: number;
}

export function png(o: PngOptions): Uint8Array {
  return cat(PNG_SIGNATURE, ihdr(o.width, o.height, o.colorType), ...(o.chunks ?? []), o.noIdat ? [] : pngChunk('IDAT', 4 + (o.tail ?? 0)), pngChunk('IEND', 0));
}

// ---------- WebP ----------
export const riffChunk = (type: string, payload: Payload, declared?: number): Uint8Array => {
  const b = body(payload);
  return cat(ascii(type), le32(declared ?? b.length), b, b.length % 2 ? [0] : []);
};

export const riff = (...chunks: Bytes[]): Uint8Array => {
  const inner = cat(ascii('WEBP'), ...chunks);
  return cat(ascii('RIFF'), le32(inner.length), inner);
};

export const vp8 = (width: number, height: number): Uint8Array => riffChunk('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(width), ...le16(height), 0, 0]);
export const vp8l = (width: number, height: number, alpha = false): Uint8Array => {
  const bits = ((width - 1) | ((height - 1) << 14) | ((alpha ? 1 : 0) << 28)) >>> 0;
  return riffChunk('VP8L', [0x2f, ...le32(bits)]);
};
export const vp8x = (width: number, height: number, flags = 0): Uint8Array => riffChunk('VP8X', [flags, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);
export const VP8X_ALPHA = 0x10;
export const VP8X_ANIMATION = 0x02;

// ---------- ISO-BMFF ----------
export function ftyp(major: string, compat: string[], size?: number): Uint8Array {
  const b = cat(ascii('ftyp'), ascii(major), [0, 0, 0, 0], ...compat.map(ascii));
  return cat(u32(size ?? b.length + 4), b);
}
