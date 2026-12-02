import { Slice } from '@tiptap/pm/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, NotifyEvent, UploadController } from '../../src/editor/contracts';
import { route } from '../../src/editor/paste';
import { presets } from '../../src/schema/presets';
import { dataTransfer, dropEvent, file, mount, pasteEvent, type Mounted } from '../helpers/editor';

type Opts = Partial<Parameters<typeof mount>[0]>;
const mounted: Mounted<never>[] = [];
const adapter = { upload: vi.fn() };
const make = (opts: Opts = {}) => {
  const m = mount({ preset: presets.full, ...opts });
  mounted.push(m as unknown as Mounted<never>);
  return m;
};
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

// The upload package is another agent's; these spies are all the paste code talks to.
function fakeUpload(ctx: Ctx, enabled = true) {
  const enqueue = vi.fn();
  ctx.upload = { enabled: () => enabled, enqueue } as unknown as UploadController;
  return enqueue;
}

const png = () => file('image.png', 'image/png');
const paste = (m: Mounted<never>, dt: ReturnType<typeof dataTransfer>) => {
  const e = pasteEvent(dt);
  m.ctx.textbox.dispatchEvent(e);
  return e;
};
const dropOn = (target: Element, dt: ReturnType<typeof dataTransfer>) => {
  const e = dropEvent(dt, { clientX: 5, clientY: 5 });
  target.dispatchEvent(e);
  return e;
};
const dragOver = (target: Element, dt: ReturnType<typeof dataTransfer>) => {
  const e = new Event('dragover', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: dt });
  target.dispatchEvent(e);
  return e;
};
const html = (m: Mounted<never>) => m.instance.getValue() as string;
const copyImage = (files: File[] = [png()]) =>
  dataTransfer({ files, html: '<meta charset="utf-8"><img src="https://example.com/a.gif">' });

describe('route (pure)', () => {
  const cases: [string, Parameters<typeof route>[0], ReturnType<typeof route>][] = [
    ['no files', { types: ['text/plain', 'text/html'], hasFiles: false, plainEmpty: false }, 'native'],
    ['Word: files + html + text', { types: ['text/html', 'text/plain', 'Files'], hasFiles: true, plainEmpty: false }, 'native'],
    ['browser image copy: files + html, empty text', { types: ['text/html', 'Files'], hasFiles: true, plainEmpty: true }, 'copy-image'],
    ['Finder copy: files + file name text, no html', { types: ['text/plain', 'Files'], hasFiles: true, plainEmpty: false }, 'files'],
    ['files only', { types: ['Files'], hasFiles: true, plainEmpty: true }, 'files'],
  ];
  it.each(cases)('%s', (_n, input, expected) => {
    expect(route(input)).toBe(expected);
  });
});

describe('paste precedence', () => {
  it('Word-style HTML + text + PNG is a text paste and does not enqueue or call onFiles', () => {
    const onFiles = vi.fn(() => true);
    const m = make({ onFiles });
    const enqueue = fakeUpload(m.ctx);
    const e = paste(m, dataTransfer({ files: [png()], html: '<p>Word <b>text</b></p>', plain: 'Word text' }));
    expect(html(m)).toContain('Word <strong>text</strong>');
    expect(enqueue).not.toHaveBeenCalled();
    expect(onFiles).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
  });

  it("a browser image copy in full with 'keep' inserts the remote image and enqueues nothing", () => {
    const m = make({ upload: { adapter } });
    const enqueue = fakeUpload(m.ctx);
    paste(m, copyImage());
    expect(html(m)).toContain('src="https://example.com/a.gif"');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("a browser image copy with 'strip' and an adapter enqueues the files and skips the HTML", () => {
    const m = make({ upload: { adapter, pastedImages: 'strip' } });
    const enqueue = fakeUpload(m.ctx);
    const files = [png()];
    const e = paste(m, copyImage(files));
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(files, 'paste');
    expect(html(m)).toBe('');
    expect(e.defaultPrevented).toBe(true);
  });

  it("a browser image copy with 'strip' but no usable adapter pastes the HTML minus the remote image", () => {
    const m = make({ upload: { adapter, pastedImages: 'strip' } });
    const enqueue = fakeUpload(m.ctx, false);
    paste(m, dataTransfer({ files: [png()], html: '<p>keep me</p><img src="https://example.com/a.gif">' }));
    expect(enqueue).not.toHaveBeenCalled();
    expect(html(m)).toContain('keep me');
    expect(html(m)).not.toContain('<img');
  });

  it('a browser image copy in post with onFiles is claimed and nothing is inserted', () => {
    const onFiles = vi.fn(() => true);
    const notify = vi.fn();
    const m = make({ preset: presets.post, onFiles, notify });
    const files = [png()];
    const e = paste(m, copyImage(files));
    expect(onFiles).toHaveBeenCalledWith(files, 'paste');
    expect(html(m)).toBe('');
    expect(notify).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
  });

  it('onFiles claiming a browser image copy beats the strip upload', () => {
    const m = make({ upload: { adapter, pastedImages: 'strip' }, onFiles: () => true });
    const enqueue = fakeUpload(m.ctx);
    paste(m, copyImage());
    expect(enqueue).not.toHaveBeenCalled();
    expect(html(m)).toBe('');
  });

  it('a browser image copy in legal inserts nothing and does not notify', () => {
    const notify = vi.fn();
    const m = make({ preset: presets.legal, notify });
    paste(m, copyImage());
    expect(html(m)).toBe('');
    expect(notify).not.toHaveBeenCalled();
  });

  it('a Finder copy (file name as text, no HTML) enqueues and the file name is not inserted', () => {
    const m = make({ upload: { adapter } });
    const enqueue = fakeUpload(m.ctx);
    const files = [file('IMG_1.png', 'image/png')];
    const e = paste(m, dataTransfer({ files, plain: 'IMG_1.png' }));
    expect(enqueue).toHaveBeenCalledWith(files, 'paste');
    expect(html(m)).not.toContain('IMG_1.png');
    expect(html(m)).toBe('');
    expect(e.defaultPrevented).toBe(true);
  });

  it('a Finder copy goes to onFiles first and an onFiles false falls through to the upload', () => {
    const onFiles = vi.fn(() => false);
    const m = make({ onFiles });
    const enqueue = fakeUpload(m.ctx);
    const files = [file('IMG_1.png', 'image/png')];
    paste(m, dataTransfer({ files, plain: 'IMG_1.png' }));
    expect(onFiles).toHaveBeenCalledWith(files, 'paste');
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('onFiles returning true claims a Finder copy: nothing is inserted and nothing enqueues', () => {
    const m = make({ onFiles: () => true });
    const enqueue = fakeUpload(m.ctx);
    paste(m, dataTransfer({ files: [file('IMG_1.png', 'image/png')], plain: 'IMG_1.png' }));
    expect(enqueue).not.toHaveBeenCalled();
    expect(html(m)).toBe('');
  });

  it('a Finder copy in legal notifies files-not-allowed and inserts nothing', () => {
    const events: NotifyEvent[] = [];
    const m = make({ preset: presets.legal, notify: (e) => events.push(e) });
    paste(m, dataTransfer({ files: [file('IMG_1.png', 'image/png')], plain: 'IMG_1.png' }));
    expect(events.map((e) => e.code)).toEqual(['files-not-allowed']);
    expect(html(m)).toBe('');
  });

  it('a Finder copy without an upload adapter notifies files-not-allowed', () => {
    const events: NotifyEvent[] = [];
    const m = make({ notify: (e) => events.push(e) });
    const enqueue = fakeUpload(m.ctx, false);
    paste(m, dataTransfer({ files: [file('IMG_1.png', 'image/png')], plain: 'IMG_1.png' }));
    expect(enqueue).not.toHaveBeenCalled();
    expect(events.map((e) => e.code)).toEqual(['files-not-allowed']);
  });

  it('an ordinary text paste is left to ProseMirror', () => {
    const notify = vi.fn();
    const m = make({ notify });
    const e = paste(m, dataTransfer({ html: '<p>just text</p>', plain: 'just text' }));
    expect(html(m)).toBe('<p>just text</p>');
    expect(e.defaultPrevented).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it('a read-only paste with files inserts nothing and enqueues nothing', () => {
    const m = make({ upload: { adapter } });
    const enqueue = fakeUpload(m.ctx);
    m.instance.setEditable(false);
    paste(m, dataTransfer({ files: [png()], plain: 'IMG_1.png' }));
    expect(html(m)).toBe('');
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("pastedImages: 'strip' in transformPasted", () => {
  const stripped = (value: string, extra: Opts = {}) => {
    const m = make({ upload: { adapter, pastedImages: 'strip' }, ...extra });
    paste(m, dataTransfer({ html: value, plain: 'x' }));
    return m;
  };

  it('keeps the surrounding text and removes absolute http(s) images', () => {
    const m = stripped('<p>before</p><p><img src="https://example.com/a.png"></p><p>a<img src="http://example.com/b.png">b</p><p>after</p>');
    expect(html(m)).toContain('<p>before</p>');
    // The image is a block node, so the paragraph it sat in splits around it and both halves stay.
    expect(html(m)).toContain('<p>a</p><p>b</p>');
    expect(html(m)).toContain('<p>after</p>');
    expect(html(m)).not.toContain('<img');
  });

  it.each([' https://t.example/p.gif', '\nhttps://t.example/p.gif', '\t HTTP://t.example/p.gif '])('removes a remote image whose src has whitespace: %j', (src) => {
    const m = stripped(`<p>a</p><img src="${src}"><p>b</p>`);
    expect(html(m)).not.toContain('<img');
    expect(html(m)).toContain('<p>b</p>');
  });

  it('keeps images that are not absolute http(s) URLs', () => {
    const m = stripped('<p>x<img src="uploads/a.png"></p>');
    expect(html(m)).toContain('src="uploads/a.png"');
  });

  it('keeps a table cell valid when the image was all it held', () => {
    const m = stripped('<table><tbody><tr><td><img src="https://example.com/a.png"></td><td>text</td></tr></tbody></table>', {
      preset: presets.article,
    });
    expect(html(m)).toContain('text');
    expect(html(m)).not.toContain('<img');
    expect(() => m.instance.editor.state.doc.check()).not.toThrow();
  });

  it("leaves remote images in an ordinary HTML paste with the default 'keep'", () => {
    const m = make({ upload: { adapter } });
    paste(m, dataTransfer({ html: '<p>a</p><img src="https://example.com/a.png">', plain: 'a' }));
    expect(html(m)).toContain('src="https://example.com/a.png"');
  });

  it('does nothing without an upload option', () => {
    const m = make();
    paste(m, dataTransfer({ html: '<img src="https://example.com/a.png">', plain: 'x' }));
    expect(html(m)).toContain('src="https://example.com/a.png"');
  });

  it('reads the option live', () => {
    const m = make({ upload: { adapter } });
    m.instance.setOptions({ upload: { adapter, pastedImages: 'strip' } });
    paste(m, dataTransfer({ html: '<p>a</p><img src="https://example.com/a.png">', plain: 'a' }));
    expect(html(m)).not.toContain('<img');
  });
});

describe('drops', () => {
  it('a file drop inside the content enqueues at the position under the pointer', () => {
    const m = make({ value: '<p>hello</p>', upload: { adapter } });
    const enqueue = fakeUpload(m.ctx);
    vi.spyOn(m.instance.editor.view, 'posAtCoords').mockReturnValue({ pos: 3, inside: -1, affinity: 0 });
    const files = [png()];
    const e = dropOn(m.ctx.textbox, dataTransfer({ files }));
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(files, 'drop', 3);
    expect(e.defaultPrevented).toBe(true);
    expect(html(m)).toBe('<p>hello</p>');
  });

  it('a file drop goes to onFiles first with the drop source', () => {
    const onFiles = vi.fn(() => true);
    const m = make({ onFiles });
    const enqueue = fakeUpload(m.ctx);
    vi.spyOn(m.instance.editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 0 });
    const files = [png()];
    dropOn(m.ctx.textbox, dataTransfer({ files }));
    expect(onFiles).toHaveBeenCalledWith(files, 'drop');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('a file drop in legal notifies files-not-allowed', () => {
    const events: NotifyEvent[] = [];
    const m = make({ preset: presets.legal, notify: (e) => events.push(e) });
    vi.spyOn(m.instance.editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 0 });
    dropOn(m.ctx.textbox, dataTransfer({ files: [png()] }));
    expect(events.map((e) => e.code)).toEqual(['files-not-allowed']);
  });

  it('a Word-style drop (files + html + text) is a text drop and does not enqueue', () => {
    const m = make({ upload: { adapter } });
    const enqueue = fakeUpload(m.ctx);
    vi.spyOn(m.instance.editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 0 });
    dropOn(m.ctx.textbox, dataTransfer({ files: [png()], html: '<p>dropped</p>', plain: 'dropped' }));
    expect(enqueue).not.toHaveBeenCalled();
    expect(html(m)).toContain('dropped');
  });

  it('an internal drag is not intercepted', () => {
    const onFiles = vi.fn(() => true);
    const events: NotifyEvent[] = [];
    const m = make({ onFiles, notify: (e) => events.push(e) });
    const enqueue = fakeUpload(m.ctx);
    const view = m.instance.editor.view;
    vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 0 });
    view.dragging = { slice: Slice.empty, move: false };
    const toolbar = document.createElement('div');
    m.root.insertBefore(toolbar, m.ctx.scroller);

    dropOn(m.ctx.textbox, dataTransfer({ files: [png()] }));
    expect(enqueue).not.toHaveBeenCalled();
    expect(onFiles).not.toHaveBeenCalled();
    expect(events).toEqual([]);

    view.dragging = { slice: Slice.empty, move: false };
    expect(dragOver(toolbar, dataTransfer({ files: [png()] })).defaultPrevented).toBe(false);
    expect(dropOn(toolbar, dataTransfer({ files: [png()] })).defaultPrevented).toBe(false);
    view.dragging = null;
  });

  it('a file drop while read-only is prevented and inserts nothing', () => {
    const m = make({ upload: { adapter } });
    const enqueue = fakeUpload(m.ctx);
    m.instance.setEditable(false);
    vi.spyOn(m.instance.editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 0 });
    const e = dropOn(m.ctx.textbox, dataTransfer({ files: [png()] }));
    expect(e.defaultPrevented).toBe(true);
    expect(enqueue).not.toHaveBeenCalled();
    expect(html(m)).toBe('');
  });

  it('a file drop on the toolbar, and a dragover there, are prevented and insert nothing', () => {
    const m = make({ upload: { adapter }, value: '<p>x</p>' });
    const enqueue = fakeUpload(m.ctx);
    const toolbar = document.createElement('div');
    toolbar.dataset.rteSlot = 'toolbar';
    m.root.insertBefore(toolbar, m.ctx.scroller);
    expect(dragOver(toolbar, dataTransfer({ files: [png()] })).defaultPrevented).toBe(true);
    expect(dropOn(toolbar, dataTransfer({ files: [png()] })).defaultPrevented).toBe(true);
    expect(enqueue).not.toHaveBeenCalled();
    expect(html(m)).toBe('<p>x</p>');
  });

  it('a text drop on the toolbar is not intercepted', () => {
    const m = make();
    const toolbar = document.createElement('div');
    m.root.insertBefore(toolbar, m.ctx.scroller);
    expect(dropOn(toolbar, dataTransfer({ plain: 'text' })).defaultPrevented).toBe(false);
  });

  it('destroy removes the root listeners', () => {
    const m = mount({ preset: presets.full });
    const toolbar = document.createElement('div');
    m.root.append(toolbar);
    m.cleanup();
    document.body.append(m.root);
    m.root.append(toolbar);
    expect(dropOn(toolbar, dataTransfer({ files: [png()] })).defaultPrevented).toBe(false);
    expect(dragOver(toolbar, dataTransfer({ files: [png()] })).defaultPrevented).toBe(false);
  });
});
