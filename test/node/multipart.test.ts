import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { multipartPost } from '../../src/upload/multipart';
import type { UploadContext, UploadResult } from '../../src/upload/types';

class FakeXhr {
  static all: FakeXhr[] = [];
  upload: { onprogress: ((e: unknown) => void) | null; onload: (() => void) | null } = { onprogress: null, onload: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  withCredentials = false;
  timeout = 0;
  status = 0;
  responseText = '';
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: FormData | null = null;
  sent = false;
  abortCalls = 0;
  constructor() {
    FakeXhr.all.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send(body: FormData) {
    this.body = body;
    this.sent = true;
  }
  abort() {
    this.abortCalls++;
    this.onabort?.();
  }
  respond(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

const g = globalThis as unknown as { XMLHttpRequest?: unknown };
beforeEach(() => {
  FakeXhr.all = [];
  g.XMLHttpRequest = FakeXhr;
});
afterEach(() => {
  delete g.XMLHttpRequest;
});

const png = () => new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' });
const ok = (_json: unknown, f: File): UploadResult => ({ src: `k/${f.name}` });
function makeCtx(signal: AbortSignal = new AbortController().signal) {
  const ctx = { id: 'u1', source: 'picker', signal, onProgress: vi.fn(), onSent: vi.fn() } satisfies UploadContext;
  return ctx;
}
const lastXhr = () => FakeXhr.all.at(-1)!;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('multipartPost', () => {
  it('posts a FormData with the file under the default field, after the extra fields', async () => {
    const f = png();
    const p = multipartPost({ url: '/up', fields: { kind: 'thumb' }, parse: ok }).upload(f, makeCtx());
    await tick();
    const x = lastXhr();
    expect(x.method).toBe('POST');
    expect(x.url).toBe('/up');
    expect([...x.body!.keys()]).toEqual(['kind', 'file']);
    expect(x.body!.get('kind')).toBe('thumb');
    expect(x.body!.get('file')).toBeInstanceOf(File);
    x.respond(200, '{}');
    await expect(p).resolves.toEqual({ src: 'k/a.png' });
  });

  it('uses a custom field, a url function and withCredentials', async () => {
    const f = png();
    const url = vi.fn((file: File) => `/up/${file.name}`);
    const p = multipartPost({ url, field: 'image', withCredentials: true, parse: ok }).upload(f, makeCtx());
    await tick();
    const x = lastXhr();
    expect(url).toHaveBeenCalledWith(f);
    expect(x.url).toBe('/up/a.png');
    expect(x.withCredentials).toBe(true);
    expect(x.body!.has('image')).toBe(true);
    x.respond(200, '{}');
    await p;
  });

  it('leaves withCredentials off by default and sets no timeout (B8)', async () => {
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx());
    await tick();
    expect(lastXhr().withCredentials).toBe(false);
    expect(lastXhr().timeout).toBe(0);
    lastXhr().respond(200, '{}');
    await p;
  });

  it('awaits headers(ctx) before sending', async () => {
    const ctx = makeCtx();
    let release!: (h: Record<string, string>) => void;
    const headers = vi.fn(() => new Promise<Record<string, string>>((r) => (release = r)));
    const p = multipartPost({ url: '/up', headers, parse: ok }).upload(png(), ctx);
    await tick();
    expect(headers).toHaveBeenCalledWith(ctx);
    expect(FakeXhr.all.every((x) => !x.sent)).toBe(true);
    release({ Authorization: 'Bearer t' });
    await tick();
    expect(lastXhr().sent).toBe(true);
    expect(lastXhr().headers).toEqual({ Authorization: 'Bearer t' });
    lastXhr().respond(200, '{}');
    await p;
  });

  it('reports progress with the total, or null when it is not computable', async () => {
    const ctx = makeCtx();
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), ctx);
    await tick();
    const x = lastXhr();
    x.upload.onprogress!({ loaded: 5, total: 10, lengthComputable: true });
    x.upload.onprogress!({ loaded: 7, total: 0, lengthComputable: false });
    expect(ctx.onProgress.mock.calls).toEqual([[{ loaded: 5, total: 10 }], [{ loaded: 7, total: null }]]);
    x.respond(200, '{}');
    await p;
  });

  it('calls onSent on upload.onload, before the response', async () => {
    const ctx = makeCtx();
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), ctx);
    await tick();
    expect(ctx.onSent).not.toHaveBeenCalled();
    lastXhr().upload.onload!();
    expect(ctx.onSent).toHaveBeenCalledTimes(1);
    lastXhr().respond(201, '{}');
    await expect(p).resolves.toEqual({ src: 'k/a.png' });
    expect(ctx.onSent).toHaveBeenCalledTimes(1);
  });

  it('passes the parsed JSON and the file to parse, and rejects with what parse throws', async () => {
    const f = png();
    const parse = vi.fn(ok);
    const p = multipartPost({ url: '/up', parse }).upload(f, makeCtx());
    await tick();
    lastXhr().respond(200, '{"data":{"url":"x"}}');
    await p;
    expect(parse).toHaveBeenCalledWith({ data: { url: 'x' } }, f);

    const boom = new Error('no url');
    const q = multipartPost({ url: '/up', parse: () => { throw boom; } }).upload(f, makeCtx());
    await tick();
    lastXhr().respond(200, '{}');
    await expect(q).rejects.toBe(boom);
  });

  it('rejects a non-2xx response with an Error that carries the status', async () => {
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx());
    await tick();
    lastXhr().respond(413, '{}');
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as { status: number }).status).toBe(413);
  });

  it('does not take a status under 200 for success', async () => {
    for (const status of [0, 199]) {
      const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx());
      await tick();
      lastXhr().respond(status, '{}');
      const err = await p.catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as { status: number }).status).toBe(status);
    }
  });

  it('does not take a 3xx for success', async () => {
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx());
    await tick();
    lastXhr().respond(300, '{"src":"x"}');
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as { status: number }).status).toBe(300);
  });

  it('rejects on a network error and on a body that is not JSON', async () => {
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx());
    await tick();
    lastXhr().onerror!();
    await expect(p).rejects.toBeInstanceOf(Error);

    const q = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx());
    await tick();
    lastXhr().respond(200, '<html>');
    await expect(q).rejects.toBeInstanceOf(SyntaxError);
  });

  it('aborts mid-send: xhr.abort() runs and the promise rejects with an AbortError', async () => {
    const ac = new AbortController();
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx(ac.signal));
    await tick();
    lastXhr().upload.onload!();
    ac.abort();
    expect(lastXhr().abortCalls).toBe(1);
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DOMException);
    expect((err as DOMException).name).toBe('AbortError');
  });

  it('does not send when the signal is already aborted', async () => {
    const ac = new AbortController();
    ac.abort();
    const err = await multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx(ac.signal)).catch((e: unknown) => e);
    expect((err as DOMException).name).toBe('AbortError');
    expect(FakeXhr.all).toHaveLength(0);
  });

  it('does not send when the signal aborts while headers are pending', async () => {
    const ac = new AbortController();
    let release!: (h: Record<string, string>) => void;
    const p = multipartPost({ url: '/up', headers: () => new Promise((r) => (release = r)), parse: ok }).upload(png(), makeCtx(ac.signal));
    await tick();
    ac.abort();
    release({});
    const err = await p.catch((e: unknown) => e);
    expect((err as DOMException).name).toBe('AbortError');
    expect(FakeXhr.all.every((x) => !x.sent)).toBe(true);
  });

  it('stops listening to the signal once settled', async () => {
    const ac = new AbortController();
    const p = multipartPost({ url: '/up', parse: ok }).upload(png(), makeCtx(ac.signal));
    await tick();
    lastXhr().respond(200, '{}');
    await p;
    ac.abort();
    expect(lastXhr().abortCalls).toBe(0);
  });

  it('passes discard through untouched', () => {
    const discard = vi.fn(async () => {});
    expect(multipartPost({ url: '/up', parse: ok, discard }).discard).toBe(discard);
    expect(multipartPost({ url: '/up', parse: ok }).discard).toBeUndefined();
  });

  it('fails the Bullhouse parse on a null url and keeps the relative path otherwise', async () => {
    const parse = (b: unknown): UploadResult => {
      const body = b as { data: { url: string | null; relativePath: string } };
      if (!body.data.url) throw new Error('Upload did not return a public URL');
      return { src: body.data.relativePath };
    };
    const adapter = multipartPost({ url: '/api/admin/upload', parse });
    const bad = adapter.upload(png(), makeCtx());
    await tick();
    lastXhr().respond(200, JSON.stringify({ data: { url: null, relativePath: 'uploads/a.png' } }));
    await expect(bad).rejects.toThrow('Upload did not return a public URL');

    const good = adapter.upload(png(), makeCtx());
    await tick();
    lastXhr().respond(200, JSON.stringify({ data: { url: 'https://cdn/x', relativePath: 'uploads/a.png' } }));
    await expect(good).resolves.toEqual({ src: 'uploads/a.png' });
  });
});
