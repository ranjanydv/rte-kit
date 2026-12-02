import type { MultipartPostOptions, UploadAdapter, UploadContext, UploadResult } from './types';

const aborted = () => new DOMException('The upload was aborted', 'AbortError');

/** An XHR multipart POST. There is no timeout (B8): the signal is the only way out. */
export function multipartPost(o: MultipartPostOptions): UploadAdapter {
  return {
    async upload(file: File, ctx: UploadContext): Promise<UploadResult> {
      const { signal } = ctx;
      const headers = await o.headers?.(ctx);
      if (signal.aborted) throw aborted();

      const form = new FormData();
      for (const [k, v] of Object.entries(o.fields ?? {})) form.append(k, v);
      form.append(o.field ?? 'file', file);

      return new Promise<UploadResult>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const abort = () => xhr.abort();
        const settle = () => signal.removeEventListener('abort', abort);
        xhr.open('POST', typeof o.url === 'function' ? o.url(file) : o.url);
        for (const [k, v] of Object.entries(headers ?? {})) xhr.setRequestHeader(k, v);
        xhr.withCredentials = !!o.withCredentials;
        xhr.upload.onprogress = (e) => ctx.onProgress({ loaded: e.loaded, total: e.lengthComputable ? e.total : null });
        xhr.upload.onload = () => ctx.onSent();
        xhr.onload = () => {
          settle();
          if (xhr.status < 200 || xhr.status > 299) {
            reject(Object.assign(new Error(`Upload failed with status ${xhr.status}`), { status: xhr.status }));
            return;
          }
          try {
            resolve(o.parse(JSON.parse(xhr.responseText), file));
          } catch (e) {
            reject(e);
          }
        };
        xhr.onerror = () => {
          settle();
          reject(new Error('Upload failed: network error'));
        };
        xhr.onabort = () => {
          settle();
          reject(aborted());
        };
        signal.addEventListener('abort', abort);
        xhr.send(form);
      });
    },
    discard: o.discard,
  };
}
