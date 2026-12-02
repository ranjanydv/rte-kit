import { createEditor, presets } from '@theranzanydv/rte-kit';
import '@theranzanydv/rte-kit/styles.css';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const view = params.get('s') ?? 'main';
const toast = $('toast');
const log = { notes: [], uploads: [], discards: [], inserted: [], abandoned: [], changes: [] };

// A slow adapter: each call waits until the test settles it, so progress and ordering can be driven by hand.
const adapter = {
  upload(file, ctx) {
    return new Promise((resolve, reject) => {
      log.uploads.push({
        name: file.name,
        source: ctx.source,
        progress: (loaded, total = 100) => ctx.onProgress({ loaded, total }),
        sent: () => ctx.onSent(),
        done: (src = `/${file.name}`) => resolve({ src, alt: null, width: 64, height: 40 }),
        fail: (m = 'nope') => reject(new Error(m)),
      });
      ctx.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  },
  async discard(result, reason) {
    log.discards.push({ src: result.src, reason });
  },
};

const notify = (e) => {
  log.notes.push({ code: e.code, type: e.type });
  toast.textContent = e.message;
};

const VALUE =
  '<h2>Fixture article</h2><p>Some <strong>bold</strong> text and a <a href="https://example.com/">link</a> to select.</p>' +
  '<p><img src="/a.png" alt="red" width="64" height="40"></p>' +
  '<table><tbody><tr><th><p>H1</p></th><th><p>H2</p></th></tr><tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>' +
  '<p>Last paragraph.</p>';
const LONG = Array.from({ length: 12 }, (_, i) => `<p>Line ${i + 1} of the nested editor, with enough text to scroll.</p>`).join('');

const editors = {};
function make(key, el, o = {}) {
  const instance = createEditor({
    element: el,
    preset: presets.article,
    value: VALUE,
    notify,
    upload: { adapter, concurrency: 2 },
    // The package leaves the textbox's name to the host.
    attributes: { 'aria-label': `Editor ${key}` },
    onChange: (v) => log.changes.push(v),
    ...o,
  });
  instance.on('uploadInserted', (r) => log.inserted.push(r.src));
  instance.on('uploadAbandoned', (e) => log.abandoned.push(e));
  editors[key] = instance;
  return instance;
}

$('sec-' + view).hidden = false;
const styleTags = () => document.querySelectorAll('style').length;
const stylesBefore = styleTags();
if (view === 'main') make('main', $('ed-main'), { placeholder: 'Write here' });
if (view === 'dialog') {
  $('open-dialog').hidden = false;
  $('open-dialog').addEventListener('click', () => $('dlg').showModal());
  $('close-dialog').addEventListener('click', () => $('dlg').close());
  make('dialog', $('ed-dialog'));
}
if (view === 'nested') make('nested', $('ed-nested'), { value: LONG });
if (view === 'edge') {
  make('tl', $('ed-edge-tl'), { value: '<p>Top left edge editor text</p>', toolbar: false });
  make('br', $('ed-edge-br'), { value: '<p>Bottom right edge editor text</p>', toolbar: false });
}

for (const b of document.querySelectorAll('[data-theme-btn]')) {
  b.addEventListener('click', () => {
    const t = b.dataset.themeBtn;
    for (const i of Object.values(editors)) {
      if (t) i.root.dataset.rteTheme = t;
      else delete i.root.dataset.rteTheme;
    }
    if (t) document.body.dataset.pageTheme = t;
    else delete document.body.dataset.pageTheme;
  });
}

window.__fixture = { editors, log, stylesBefore, stylesAfter: styleTags() };
