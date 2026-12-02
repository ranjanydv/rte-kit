import type { UploadAdapter, UploadOptions } from '@theranzanydv/rte-kit';
import { compressImage } from '@theranzanydv/rte-kit/compress';
import { multipartPost } from '@theranzanydv/rte-kit/upload';

export type Target = 'off' | 'data-url' | 'endpoint' | 'failing';

// Reads the file in the browser and resolves a data: URL. Needs `image.dataUrls` on the preset, which no preset sets.
export const dataUrlAdapter: UploadAdapter = {
  upload(file, ctx) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('progress', (e) => ctx.onProgress({ loaded: e.loaded, total: e.lengthComputable ? e.total : null }));
      reader.addEventListener('load', () => {
        ctx.onSent();
        resolve({ src: String(reader.result) });
      });
      reader.addEventListener('error', () => reject(reader.error ?? new Error('Could not read the file')));
      ctx.signal.addEventListener('abort', () => {
        reader.abort();
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
      reader.readAsDataURL(file);
    });
  },
};

// The multipart endpoint in server/mock-upload.ts. It answers with a storage key, not a URL.
export function endpointAdapter({ delay, fail }: { delay: number; fail: boolean }): UploadAdapter {
  return multipartPost({
    url: () => `/api/upload?delay=${delay}${fail ? '&fail=1' : ''}`,
    parse(json) {
      const body = json as { key?: unknown };
      if (typeof body.key !== 'string') throw new Error('The upload returned no key');
      return { src: body.key };
    },
    // Called when an upload is cancelled after the body was sent, or the image could not be placed.
    discard: async (result) => {
      await fetch('/api/upload/discard', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: result.src }),
      });
    },
  });
}

// The document stores `media/<file>`. Only the editor view and the rendered output turn it into a URL.
export const resolveMedia = (src: string): string | null => (src.startsWith('media/') ? `/uploads/${src.slice('media/'.length)}` : src);

export const altFromName: NonNullable<UploadOptions['defaultAlt']> = (file) => file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');

export function compressStep(onDone: (line: string) => void): NonNullable<UploadOptions['transform']> {
  const kb = (n: number) => `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`;
  return async (file, ctx) => {
    const r = await compressImage(file, { signal: ctx.signal, maxWidth: 1280, maxHeight: 1280, quality: 0.8 });
    onDone(`${file.name}: ${r.status}, ${kb(file.size)} to ${kb(r.file.size)}${r.width ? ` (${r.width}×${r.height})` : ''}`);
    return { file: r.file, width: r.width ?? undefined, height: r.height ?? undefined };
  };
}
