// Decode and encode through the browser. DOM globals are touched only inside calls, so importing this in Node is safe.
export interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  release(): void;
}

// A 40 MP bitmap is ~160 MB, so jobs run one at a time and two cannot be alive at once on a phone.
let tail: Promise<unknown> = Promise.resolve();
export function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job);
  tail = run.catch(() => {});
  return run;
}

/** Oriented pixels: EXIF is applied by the decoder, so width and height are what the user sees. */
export async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Fall through to an <img>, which also reads the orientation.
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

type Surface = OffscreenCanvas | HTMLCanvasElement;

function paint(canvas: Surface, source: CanvasImageSource, width: number, height: number, background: string | undefined): boolean {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return false;
  ctx.imageSmoothingQuality = 'high';
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  return true;
}

async function viaOffscreen(source: CanvasImageSource, width: number, height: number, type: string, quality: number, background: string | undefined): Promise<Blob | null> {
  try {
    const canvas = new OffscreenCanvas(width, height);
    return paint(canvas, source, width, height, background) ? await canvas.convertToBlob({ type, quality }) : null;
  } catch {
    return null;
  }
}

function viaHtml(source: CanvasImageSource, width: number, height: number, type: string, quality: number, background: string | undefined): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      if (!paint(canvas, source, width, height, background)) return resolve(null);
      canvas.toBlob(resolve, type, quality);
    } catch {
      resolve(null);
    }
  });
}

/** The encoded blob, or null when no canvas produced one in exactly `type` (Safari answers PNG for WebP). */
export async function encode(source: CanvasImageSource, width: number, height: number, type: string, quality: number, background?: string): Promise<Blob | null> {
  const blob = (await viaOffscreen(source, width, height, type, quality, background)) ?? (await viaHtml(source, width, height, type, quality, background));
  return blob?.type === type ? blob : null;
}
