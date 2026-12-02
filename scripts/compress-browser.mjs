// Real-browser checks for /compress on a production build of fixtures/vite/compress (PLAN 6.6, M3 done-when).
// Usage: node scripts/compress-browser.mjs [--tarball <abs .tgz>] [--out <dir>] [--keep]
// The caller wraps the whole run in the heavy-command lock and cap. Needs agent-browser on PATH.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO, SELF } from './lib.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const keep = process.argv.includes('--keep');
const work = mkdtempSync(join(tmpdir(), 'rte-compress-'));
const out = resolve(arg('--out') ?? join(work, 'logs'));
mkdirSync(out, { recursive: true });
const session = 'rte-compress';
const vite = join(REPO, 'node_modules/.bin/vite');

// Every child writes to a log file, never a pipe.
function run(cmd, args, cwd, log) {
  const fd = openSync(join(out, log), 'w');
  const r = spawnSync(cmd, args, { cwd, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  return r.status;
}
const logText = (log) => readFileSync(join(out, log), 'utf8');

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` -> ${detail}`}`);
};

const freePort = () =>
  new Promise((ok, fail) => {
    const s = createServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

// What each EXIF orientation must look like after decoding: corners (top-left, top-right, bottom-left, bottom-right) and size.
// Stored pixels are R G / B Y on a 240 x 160 image.
const EXPECT = {
  1: ['RGBY', 240, 160],
  2: ['GRYB', 240, 160],
  3: ['YBGR', 240, 160],
  4: ['BYRG', 240, 160],
  5: ['RBGY', 160, 240],
  6: ['BRYG', 160, 240],
  7: ['YGBR', 160, 240],
  8: ['GYRB', 160, 240],
};
const orientationOk = (r) => {
  const [corners, w, h] = EXPECT[r.orientation];
  return r.status === 'compressed' && r.width === w && r.height === h && r.decoded[0] === w && r.decoded[1] === h && r.corners === corners;
};

let server = null;
const stop = () => {
  spawnSync('agent-browser', ['--session', session, 'close'], { stdio: 'ignore' });
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      // already gone
    }
  }
  // A failed run keeps its logs.
  if (!keep && failures === 0) rmSync(work, { recursive: true, force: true });
};
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stop();
    process.exit(130);
  });
}

async function measure(base, query) {
  const open = run('agent-browser', ['--session', session, 'open', `${base}/${query}`], work, `open${query ? '-control' : ''}.log`);
  if (open !== 0) throw new Error('agent-browser open failed, see open.log');
  const log = `eval${query ? '-control' : ''}.log`;
  const ev = run('agent-browser', ['--session', session, '--json', 'eval', 'window.__runCompress().then((r) => JSON.stringify(r))'], work, log);
  if (ev !== 0) throw new Error(`agent-browser eval failed, see ${log}`);
  const reply = JSON.parse(logText(log));
  const text = reply?.data?.result ?? reply?.result;
  if (typeof text !== 'string') throw new Error(`no result in ${log}`);
  return JSON.parse(text);
}

try {
  let tarball = arg('--tarball');
  if (!tarball) {
    const pk = spawnSync('npm', ['pack', '--pack-destination', work, '--json'], { cwd: REPO, encoding: 'utf8' });
    if (pk.status !== 0) throw new Error(`npm pack failed: ${pk.stderr}`);
    tarball = join(work, JSON.parse(pk.stdout)[0].filename);
  }
  const app = join(work, 'app');
  cpSync(join(REPO, 'fixtures/vite/compress'), app, { recursive: true });
  copyFileSync(join(REPO, 'test/helpers/image-bytes.ts'), join(app, 'image-bytes.ts'));
  const pkgDir = join(app, 'node_modules', SELF);
  mkdirSync(pkgDir, { recursive: true });
  if (run('tar', ['-xzf', resolve(tarball), '--strip-components=1', '-C', pkgDir], work, 'tar.log') !== 0) throw new Error('tar failed, see tar.log');
  // The TipTap peers come from the repo's own install, linked as a consumer's would resolve them.
  mkdirSync(join(app, 'node_modules/@tiptap'), { recursive: true });
  for (const n of readdirSync(join(REPO, 'node_modules/@tiptap'))) symlinkSync(join(REPO, 'node_modules/@tiptap', n), join(app, 'node_modules/@tiptap', n));
  check('the tarball ships the /compress entry', existsSync(join(pkgDir, 'dist/compress/index.js')));
  if (run(vite, ['build'], app, 'vite-build.log') !== 0) throw new Error(`vite build failed:\n${logText('vite-build.log')}`);

  const port = await freePort();
  const fd = openSync(join(out, 'vite-preview.log'), 'w');
  server = spawn(vite, ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: app, detached: true, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/`).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error('vite preview did not start, see vite-preview.log');
    await new Promise((r) => setTimeout(r, 100));
  }

  const r = await measure(base, '');
  console.log(`browser ${r.ua} (OffscreenCanvas: ${r.offscreen})`);
  for (const row of r.orientations) {
    const [corners, w, h] = EXPECT[row.orientation];
    check(
      `EXIF ${row.orientation}: ${row.status}, ${row.width}x${row.height}, corners ${row.corners} (want ${corners}, ${w}x${h})`,
      orientationOk(row),
      JSON.stringify(row),
    );
    check(`EXIF ${row.orientation}: WebP output renamed .webp`, row.type === 'image/webp' && row.name === `o${row.orientation}.webp`, `${row.type} ${row.name}`);
  }
  const c = r.camera;
  check(`camera JPEG with ${c.metadataBytes} metadata bytes before SOF is compressed`, c.metadataBytes > 65536 && c.status === 'compressed', JSON.stringify(c));
  check('camera JPEG (EXIF 6) is scaled to 1440x1920 and decodes the same size', c.width === 1440 && c.height === 1920 && c.decoded[0] === 1440 && c.decoded[1] === 1920, JSON.stringify(c));
  check('camera JPEG corners follow EXIF 6', c.corners === EXPECT[6][0], c.corners);
  check('camera output is a smaller image/webp', c.type === 'image/webp' && c.outBytes < c.inBytes, `${c.type} ${c.outBytes} < ${c.inBytes}`);
  for (const key of ['webp', 'png']) {
    const f = r.real[key];
    check(`browser-encoded ${key} input is read, not skipped, at 240x160`, f.status !== 'skipped' && f.width === 240 && f.height === 160 && f.corners === 'RGBY', JSON.stringify(f));
  }
  const p = r.pipeline;
  check('pipeline: empty-MIME AVIF (mif1 + avif) reaches transform as skipped and the original goes to the adapter', p.compress.some((x) => x.name === 'photo.avif' && x.status === 'skipped' && x.sameFile && x.width === null) && p.received.some((x) => x.name === 'photo.avif' && x.type === ''), JSON.stringify(p));
  check('pipeline: the AVIF is inserted', p.inserted.includes('/up/photo.avif'), JSON.stringify(p));
  check('pipeline: empty-MIME HEIC gives not-accepted and never reaches transform or adapter', p.notes.includes('not-accepted') && !p.compress.some((x) => x.name === 'photo.heic') && !p.received.some((x) => x.name === 'photo.heic'), JSON.stringify(p));

  // Positive control: the same page, with the decoder told to ignore EXIF orientation, must fail orientations 2 to 8.
  const control = await measure(base, '?control=1');
  const rejected = control.orientations.filter((row) => !orientationOk(row)).map((row) => row.orientation);
  check('control: orientation 1 still passes without EXIF handling', orientationOk(control.orientations[0]));
  check(`control: orientations 2-8 all fail without EXIF handling (failed: ${rejected.join(',')})`, rejected.join(',') === '2,3,4,5,6,7,8');
  check('control: the camera JPEG fails its size and corner checks without EXIF handling', control.camera.width !== 1440 || control.camera.corners !== EXPECT[6][0]);
} catch (e) {
  check('script ran to the end', false, e instanceof Error ? e.message : String(e));
} finally {
  stop();
}
console.log(failures ? `${failures} check(s) FAILED (logs: ${out})` : 'all checks passed');
process.exit(failures ? 1 : 0);
