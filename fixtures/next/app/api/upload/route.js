export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Shared with the log route: separate route bundles do not share module state.
const store = (globalThis.__rteUploads ??= { n: 0, commits: [] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The body is always read in full first, so the browser's upload.onload (onSent) fires before any delay or error.
export async function POST(req) {
  const q = new URL(req.url).searchParams;
  const mode = q.get('mode') ?? 'slow';
  const ms = Math.min(Number(q.get('ms')) || 0, 15000);
  const file = (await req.formData()).get('file');
  const name = file instanceof File ? file.name : 'upload';
  if (mode === '401') return Response.json({ error: 'unauthorized' }, { status: 401 });
  await sleep(ms);
  const src = `/uploads/${++store.n}-${name}`;
  // A commit-after-abort upload is recorded even when the client has gone: that is the orphan the host must sweep.
  store.commits.push({ src, name, mode });
  return Response.json({ src });
}
