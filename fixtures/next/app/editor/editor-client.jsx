'use client';

import { useCallback, useState } from 'react';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { presets } from '@theranzanydv/rte-kit/renderer';
import { compressImage } from '@theranzanydv/rte-kit/compress';
import { multipartPost } from '@theranzanydv/rte-kit/upload';

const INITIAL = '<p>Alpha line</p><p>Bravo charlie delta</p>';

// cfg is what the browser script changes between scenarios; log is what it reads back.
const cfg = { mode: 'slow', ms: 500, delays: {} };
const log = { inserted: [], abandoned: [], discards: [], notes: [], sent: [] };
const delayOf = (f) => Object.entries(cfg.delays).find(([name]) => f.name.startsWith(name))?.[1] ?? cfg.ms;

const inner = multipartPost({
  url: (f) => `/api/upload?mode=${cfg.mode}&ms=${delayOf(f)}`,
  parse: (json) => {
    if (typeof json?.src !== 'string') throw new Error('Upload did not return a src');
    return { src: json.src };
  },
  discard: async (r, reason) => {
    log.discards.push({ src: r.src, reason });
  },
});
// onSent is wrapped only so the script knows when an abort can still commit server-side.
const adapter = {
  upload: (f, ctx) =>
    inner.upload(f, {
      ...ctx,
      onSent: () => {
        log.sent.push(f.name);
        ctx.onSent();
      },
    }),
  discard: inner.discard,
};
const transform = (f, ctx) =>
  compressImage(f, { signal: ctx.signal }).then((r) => ({ file: r.file, width: r.width ?? undefined, height: r.height ?? undefined }));
const upload = { adapter, transform };

const hooked = new WeakSet();
if (typeof window !== 'undefined') window.__fixture = { cfg, log, instance: null };

export function EditorClient() {
  const [mounted, setMounted] = useState(true);
  const [value, setValue] = useState(INITIAL);
  const [toast, setToast] = useState('');
  const notify = useCallback((e) => {
    log.notes.push({ code: e.code, type: e.type });
    setToast(e.message);
  }, []);
  const instanceRef = useCallback((i) => {
    window.__fixture.instance = i;
    if (!i || hooked.has(i)) return;
    hooked.add(i);
    i.on('uploadInserted', (r) => log.inserted.push(r.src));
    i.on('uploadAbandoned', (e) => log.abandoned.push({ reason: e.reason, result: e.result }));
  }, []);

  return (
    <>
      <button id="toggle" type="button" onClick={() => setMounted((m) => !m)}>
        {mounted ? 'Unmount editor' : 'Mount editor'}
      </button>
      <div id="toast" role="status">
        {toast}
      </div>
      {mounted ? (
        <RichTextEditor
          preset={presets.article}
          value={value}
          onChange={setValue}
          notify={notify}
          upload={upload}
          instanceRef={instanceRef}
          attributes={{ 'aria-label': 'Fixture editor' }}
          icons={{ bold: <b data-icon="bold-node">B</b> }}
        />
      ) : null}
    </>
  );
}
