// A stand-in for a real storage service, so the demo can show a multipart upload end to end. Files land in .uploads.
import { randomUUIDv7 as randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Plugin } from 'vite';

const MAX_BYTES = 25 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
const MIME = Object.fromEntries(Object.entries(EXT).map(([mime, ext]) => [ext, mime]));
const NAME = /^[0-9a-f-]{36}\.(?:jpg|png|webp|gif|avif)$/;

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void | Promise<void>;

function send(res: ServerResponse, status: number, body?: unknown) {
  res.statusCode = status;
  if (body === undefined) return void res.end();
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function handler(dir: string): Handler {
  return async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'POST' && url.pathname === '/api/upload') {
      const length = Number(req.headers['content-length'] ?? 0);
      if (length > MAX_BYTES) {
        req.resume();
        return send(res, 413, { error: 'Too large' });
      }
      // ?delay=ms makes the request slow enough to watch; ?fail=1 answers with an error.
      const delay = Math.min(Math.max(Number(url.searchParams.get('delay')) || 0, 0), 10_000);
      const form = await new Request('http://localhost', {
        method: 'POST',
        headers: { 'content-type': req.headers['content-type'] ?? '' },
        body: Readable.toWeb(req) as ReadableStream,
        duplex: 'half',
      } as RequestInit).formData().catch(() => null);
      await sleep(delay);
      if (url.searchParams.get('fail')) return send(res, 500, { error: 'The storage service is down' });
      const file = form?.get('file');
      if (!(file instanceof File)) return send(res, 400, { error: 'No file' });
      const ext = EXT[file.type];
      if (!ext) return send(res, 415, { error: 'Not an image type' });
      const name = `${randomUUID()}.${ext}`;
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), Buffer.from(await file.arrayBuffer()));
      // The response carries a storage key. The page decides how a key becomes a URL (resolveSrc).
      return send(res, 200, { key: `media/${name}`, size: file.size });
    }

    if (req.method === 'POST' && url.pathname === '/api/upload/discard') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const key = (JSON.parse(Buffer.concat(chunks).toString() || '{}') as { key?: unknown }).key;
      const name = typeof key === 'string' ? key.replace(/^media\//, '') : '';
      if (NAME.test(name)) await rm(join(dir, name), { force: true });
      return send(res, 204);
    }

    const served = req.method === 'GET' ? /^\/uploads\/([^/]+)$/.exec(url.pathname)?.[1] : undefined;
    if (served && NAME.test(served)) {
      const bytes = await readFile(join(dir, served)).catch(() => null);
      if (!bytes) return send(res, 404);
      res.setHeader('content-type', MIME[served.split('.')[1] ?? ''] ?? 'application/octet-stream');
      res.setHeader('x-content-type-options', 'nosniff');
      return void res.end(bytes);
    }
    next();
  };
}

export function mockUpload(): Plugin {
  return {
    name: 'mock-upload',
    configureServer: (server) => void server.middlewares.use(handler(join(server.config.root, '.uploads'))),
    configurePreviewServer: (server) => void server.middlewares.use(handler(join(server.config.root, '.uploads'))),
  };
}
