import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UploadAdapter, UploadContext, UploadResult } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import { file, mount, type Mounted } from '../helpers/editor';

// B6: a host form must read the live pending count, so a keyboard submit and requestSubmit() are both gated.
beforeEach(() => {
  let n = 0;
  URL.createObjectURL = () => `blob:rte-test/${++n}`;
  URL.revokeObjectURL = () => {};
});

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

interface Pending {
  ctx: UploadContext;
  resolve(r: UploadResult): void;
}

function setup() {
  const calls: Pending[] = [];
  const adapter: UploadAdapter = {
    upload: (_f, ctx) =>
      new Promise<UploadResult>((resolve, reject) => {
        calls.push({ ctx, resolve });
        ctx.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
  };
  const form = document.createElement('form');
  const field = document.createElement('input');
  const submit = document.createElement('button');
  submit.type = 'submit';
  const host = document.createElement('div');
  form.append(field, host, submit);
  document.body.append(form);
  const m: Mounted<'html'> = mount({ preset: presets.full, value: '<p>hello</p>', upload: { adapter } });
  host.append(m.root);

  const outcome = { sent: 0, blocked: 0 };
  // The handler reads instance.uploads.pending at submit time, never a value captured earlier.
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (m.instance.uploads.pending > 0) outcome.blocked++;
    else outcome.sent++;
  });
  return { m, form, field, submit, calls, outcome, cleanup: () => (m.cleanup(), form.remove()) };
}

let current: ReturnType<typeof setup> | undefined;
afterEach(() => current?.cleanup());

describe('submit gate (B6)', () => {
  it('blocks Enter in a field and requestSubmit() while an upload is pending, then lets both through', async () => {
    const s = (current = setup());
    s.m.ctx.upload!.enqueue([file('a.png', 'image/png')], 'picker');
    await flush();
    expect(s.m.instance.uploads.pending).toBe(1);

    // Implicit submission (Enter in a text field) fires a click on the form's default button.
    s.submit.click();
    s.form.requestSubmit();
    expect(s.outcome).toEqual({ sent: 0, blocked: 2 });

    s.calls[0]!.resolve({ src: 'uploads/a.png' });
    await flush();
    expect(s.m.instance.uploads.pending).toBe(0);
    s.submit.click();
    s.form.requestSubmit();
    expect(s.outcome).toEqual({ sent: 2, blocked: 2 });

    // A later upload gates the same form again: the count is read live every time.
    s.m.ctx.upload!.enqueue([file('b.png', 'image/png')], 'picker');
    s.form.requestSubmit();
    expect(s.outcome).toEqual({ sent: 2, blocked: 3 });
  });

  it('counts a file from the moment it is enqueued, before any async step', () => {
    const s = (current = setup());
    s.m.ctx.upload!.enqueue([file('noname', '', new Uint8Array(12))], 'paste');
    s.form.requestSubmit();
    expect(s.outcome).toEqual({ sent: 0, blocked: 1 });
  });

  it('opens the gate again after a cancel', async () => {
    const s = (current = setup());
    s.m.ctx.upload!.enqueue([file('a.png', 'image/png')], 'picker');
    await flush();
    s.m.instance.uploads.abortAll();
    await flush();
    s.form.requestSubmit();
    expect(s.outcome).toEqual({ sent: 1, blocked: 0 });
  });
});
