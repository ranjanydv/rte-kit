import { createEditor, presets } from '@theranzanydv/rte-kit';
import { renderToHtml } from '@theranzanydv/rte-kit/renderer';

// Base64 images are off in every preset. This demo opts in with `image.dataUrls`, for the editor and the renderer alike.
const preset = { ...presets.article, name: 'demo', nodes: { ...presets.article.nodes, image: { dataUrls: true } } };

const $ = (id) => document.getElementById(id);
const status = $('status');
const views = { preview: $('out-preview'), json: $('out-json'), html: $('out-html') };

function say(type, message) {
  status.dataset.type = type;
  status.textContent = message;
}

// The upload adapter: read the file in the browser and resolve a data: URL as the image src.
const adapter = {
  upload(file, ctx) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('progress', (e) => ctx.onProgress({ loaded: e.loaded, total: e.lengthComputable ? e.total : null }));
      reader.addEventListener('load', () => {
        ctx.onSent();
        resolve({ src: String(reader.result), alt: null });
      });
      reader.addEventListener('error', () => reject(reader.error ?? new Error('read failed')));
      ctx.signal.addEventListener('abort', () => {
        reader.abort();
        reject(new DOMException('aborted', 'AbortError'));
      }, { once: true });
      reader.readAsDataURL(file);
    });
  },
};

const SAMPLE =
  '<h2>Try the editor</h2>' +
  '<p>Select some text to get the bubble menu, or use the toolbar. Paste or drop an image, or use the image button.</p>' +
  '<ul><li><p>Lists, quotes and <a href="https://example.com/">links</a> are in the preset.</p></li></ul>' +
  '<table><tbody><tr><th><p>Item</p></th><th><p>Note</p></th></tr><tr><td><p>Table</p></td><td><p>Click a cell for the table menu.</p></td></tr></tbody></table>' +
  '<p></p>';

// Only the visible view is built; JSON is the stored value, HTML is the renderer's markup.
let view = 'preview';
function show(doc) {
  if (view === 'preview') views.preview.innerHTML = renderToHtml(doc, { preset, classNames: { root: 'rte-output' } });
  else if (view === 'json') views.json.textContent = JSON.stringify(doc, null, 2);
  else views.html.textContent = renderToHtml(doc, { preset });
}

const rte = createEditor({
  element: $('editor'),
  preset,
  format: 'json',
  value: SAMPLE,
  placeholder: 'Write something',
  attributes: { 'aria-label': 'Document' },
  upload: { adapter },
  notify: (e) => say(e.type, e.message),
  onChange: show,
});
rte.on('uploadInserted', () => say('success', 'Image inserted as a base64 data URL.'));
show(rte.getValue());

for (const b of document.querySelectorAll('[data-view]')) {
  b.addEventListener('click', () => {
    view = b.dataset.view;
    for (const o of document.querySelectorAll('[data-view]')) o.setAttribute('aria-pressed', String(o === b));
    for (const [k, el] of Object.entries(views)) el.hidden = k !== view;
    show(rte.getValue());
  });
}
