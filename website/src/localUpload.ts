import type { UploadOptions } from '@theranzanydv/rte-kit/upload';
import { compressImage } from '@theranzanydv/rte-kit/compress';

export const localUpload: UploadOptions = {
  pastedImages: 'strip',
  async transform(file, { signal }) {
    const result = await compressImage(file, { signal, maxWidth: 1440 });
    return result.file;
  },
  adapter: {
    upload(file, { signal }) {
      return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const reader = new FileReader();
        const abort = () => reader.abort();
        reader.onload = () => resolve({ src: String(reader.result) });
        reader.onerror = () => reject(reader.error);
        reader.onabort = () => reject(signal.reason);
        reader.onloadend = () => signal.removeEventListener('abort', abort);
        signal.addEventListener('abort', abort, { once: true });
        reader.readAsDataURL(file);
      });
    },
  },
};
