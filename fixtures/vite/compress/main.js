// Real-browser checks for /compress. scripts/compress-browser.mjs copies test/helpers/image-bytes.ts next to this
// file, so the unit tests and this page build their JPEG headers from the same code.
import { createEditor, presets } from '@theranzanydv/rte-kit';
import { compressImage } from '@theranzanydv/rte-kit/compress';
import { cat, exifApp1, ftyp, iccApp2, segment, spliceAfterSoi, xmpApp1 } from './image-bytes.ts';

// ?control=1 hands the decoder the JPEG without its EXIF segment, as if orientation were ignored. Browsers no longer
// offer imageOrientation "none", so the bytes are changed instead. The orientation checks must then fail.
if (new URLSearchParams(location.search).has('control')) {
  const decode = window.createImageBitmap.bind(window);
  const withoutExif = async (blob) => {
    const b = new Uint8Array(await blob.arrayBuffer());
    const parts = [b.subarray(0, 2)];
    let at = 2;
    while (at + 4 <= b.length && b[at] === 0xff && b[at + 1] !== 0xda) {
      const end = at + 2 + ((b[at + 2] << 8) | b[at + 3]);
      if (b[at + 1] !== 0xe1) parts.push(b.subarray(at, end));
      at = end;
    }
    return new Blob([...parts, b.subarray(at)]);
  };
  window.createImageBitmap = async (src, o) => decode(src instanceof Blob && src.type === 'image/jpeg' ? await withoutExif(src) : src, o);
}

const COLORS = { R: [230, 30, 30], G: [30, 200, 30], B: [30, 30, 230], Y: [240, 220, 20] };

// Red top-left, green top-right, blue bottom-left, yellow bottom-right on grey: any mirror or rotation changes a corner.
function canvasOf(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, width, height);
  const s = Math.round(Math.min(width, height) / 4);
  for (const [color, x, y] of [['R', 0, 0], ['G', width - s, 0], ['B', 0, height - s], ['Y', width - s, height - s]]) {
    ctx.fillStyle = `rgb(${COLORS[color].join(',')})`;
    ctx.fillRect(x, y, s, s);
  }
  return canvas;
}

const encoded = async (canvas, type, quality) => new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, type, quality))).arrayBuffer());

function letter([r, g, b]) {
  let best = '?';
  let min = 80 * 80;
  for (const [k, c] of Object.entries(COLORS)) {
    const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (d < min) [best, min] = [k, d];
  }
  return best;
}

// Corner letters as drawn after decoding: top-left, top-right, bottom-left, bottom-right.
async function corners(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  const near = 6;
  const at = (x, y) => letter(ctx.getImageData(x, y, 1, 1).data);
  const out = { size: [bitmap.width, bitmap.height], corners: at(near, near) + at(bitmap.width - 1 - near, near) + at(near, bitmap.height - 1 - near) + at(bitmap.width - 1 - near, bitmap.height - 1 - near) };
  bitmap.close();
  return out;
}

const measure = async (file, result) => ({
  status: result.status,
  width: result.width,
  height: result.height,
  type: result.file.type,
  name: result.file.name,
  sameFile: result.file === file,
  inBytes: file.size,
  outBytes: result.file.size,
  ...(await corners(result.file).then((d) => ({ decoded: d.size, corners: d.corners }))),
});

async function orientations() {
  const jpeg = await encoded(canvasOf(240, 160), 'image/jpeg', 0.95);
  const rows = [];
  for (let o = 1; o <= 8; o++) {
    // The padding keeps the WebP output smaller than the original, so the result is 'compressed'.
    const file = new File([spliceAfterSoi(jpeg, exifApp1(o), segment(0xfe, 20_000))], `o${o}.jpg`, { type: 'image/jpeg' });
    rows.push({ orientation: o, ...(await measure(file, await compressImage(file))) });
  }
  return rows;
}

async function camera() {
  const jpeg = await encoded(canvasOf(3024, 2268), 'image/jpeg', 0.95);
  const meta = [exifApp1(6), segment(0xe1, 65_000), xmpApp1(20_000), iccApp2(30_000)];
  const file = new File([spliceAfterSoi(jpeg, ...meta)], 'camera.jpg', { type: 'image/jpeg' });
  return { metadataBytes: meta.reduce((n, s) => n + s.length, 0), ...(await measure(file, await compressImage(file))) };
}

// Inputs the browser itself encoded, so the VP8 and PNG header walks run on real files.
async function realFormats() {
  const out = {};
  for (const [key, type] of [['webp', 'image/webp'], ['png', 'image/png']]) {
    const file = new File([await encoded(canvasOf(240, 160), type, 0.9)], `real.${key}`, { type });
    out[key] = await measure(file, await compressImage(file));
  }
  return out;
}

const until = async (test, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end && !test(); ) await new Promise((r) => setTimeout(r, 25));
};

function paste(instance, file) {
  const data = new DataTransfer();
  data.items.add(file);
  const target = instance.root.querySelector('[contenteditable="true"]');
  target.focus();
  target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}

// The pipeline of PLAN 6.6 behind a real editor, fed by pasted files whose MIME is empty.
async function pipeline() {
  const log = { received: [], compress: [], notes: [], inserted: [] };
  const adapter = {
    async upload(file) {
      log.received.push({ name: file.name, size: file.size, type: file.type });
      return { src: `/up/${file.name}` };
    },
  };
  const instance = createEditor({
    element: document.getElementById('ed'),
    preset: presets.article,
    value: '<p>paste here</p>',
    notify: (e) => log.notes.push(e.code),
    upload: {
      adapter,
      transform: (f, ctx) =>
        compressImage(f, { signal: ctx.signal }).then((r) => {
          log.compress.push({ name: f.name, status: r.status, sameFile: r.file === f, width: r.width, height: r.height });
          return { file: r.file, width: r.width ?? undefined, height: r.height ?? undefined };
        }),
    },
  });
  instance.on('uploadInserted', (r) => log.inserted.push(r.src));
  const pad = new Uint8Array(300);
  paste(instance, new File([cat(ftyp('mif1', ['avif', 'miaf']), pad)], 'photo.avif', { type: '' }));
  await until(() => log.inserted.length > 0);
  paste(instance, new File([cat(ftyp('mif1', ['heic']), pad)], 'photo.heic', { type: '' }));
  await until(() => log.notes.includes('not-accepted'));
  instance.destroy();
  return log;
}

window.__runCompress = async () => ({
  ua: navigator.userAgent,
  offscreen: typeof OffscreenCanvas,
  orientations: await orientations(),
  camera: await camera(),
  real: await realFormats(),
  pipeline: await pipeline(),
});
