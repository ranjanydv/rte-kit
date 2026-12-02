import { decode, encode, exclusive, type Decoded } from './codec';
import { readHeader } from './header';

export interface CompressOptions {
  maxWidth?: number; // default 1920
  maxHeight?: number; // default 1920
  quality?: number; // default 0.8
  mime?: 'image/webp' | 'image/jpeg' | 'image/png'; // default 'image/webp'
  maxInputPixels?: number; // default 40_000_000
  background?: string; // opt-in alpha flattening for the JPEG fallback
  signal?: AbortSignal;
}

export interface CompressResult {
  file: File;
  width: number | null;
  height: number | null;
  status: 'compressed' | 'unchanged' | 'skipped';
}

const EXTENSION: Record<string, string> = { 'image/webp': '.webp', 'image/jpeg': '.jpg', 'image/png': '.png' };

const aborted = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
};

/**
 * Re-encodes a JPEG, PNG or WebP within `maxWidth` x `maxHeight`. Everything else, and anything it cannot safely decode
 * or encode, comes back as the same File. It only rejects when `signal` aborts (AbortError).
 */
export async function compressImage(file: File, o: CompressOptions = {}): Promise<CompressResult> {
  const { maxWidth = 1920, maxHeight = 1920, quality = 0.8, mime = 'image/webp', maxInputPixels = 40_000_000, background, signal } = o;
  const skipped: CompressResult = { file, width: null, height: null, status: 'skipped' };
  aborted(signal);
  const header = await readHeader(file);
  if (!header || header.animated || header.width * header.height > maxInputPixels) return skipped;

  return exclusive(async () => {
    aborted(signal);
    let image: Decoded;
    try {
      image = await decode(file);
    } catch {
      aborted(signal);
      return skipped;
    }
    try {
      aborted(signal);
      const { width, height } = image;
      const scale = Math.min(1, maxWidth / width, maxHeight / height);
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      const encodeAs = async (type: typeof mime): Promise<Blob | null> => {
        const blob = await encode(image.source, w, h, type, quality, type === 'image/jpeg' ? background : undefined);
        aborted(signal);
        return blob;
      };
      // Alpha would turn black in a JPEG, so a transparent source is only flattened onto a colour the host chose.
      let out: Blob | null = mime === 'image/jpeg' && header.alpha && !background ? null : await encodeAs(mime);
      if (!out && mime !== 'image/jpeg' && (!header.alpha || background)) out = await encodeAs('image/jpeg');
      // The original stays when it is no bigger and already inside the limits.
      if (!out || (scale === 1 && out.size >= file.size)) return { file, width, height, status: 'unchanged' };
      const name = file.name.replace(/\.[^./]+$/, '') + (EXTENSION[out.type] ?? '');
      return { file: new File([out], name, { type: out.type, lastModified: file.lastModified }), width: w, height: h, status: 'compressed' };
    } finally {
      image.release();
    }
  });
}
