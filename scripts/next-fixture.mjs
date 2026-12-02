// Next 16 production fixture (PLAN 9): packs the package, installs it the way a consumer would, runs `next build`
// and `next start`, then checks the served HTML and drives the client editor in one headless agent-browser.
// Usage: node scripts/next-fixture.mjs [--tarball <abs .tgz>] [--out <dir>] [--keep] [--no-browser] [--control-directive]
// The caller wraps the whole script in the heavy-command lock and cap; nothing here does.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO, SELF } from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const NPM = 'npm@11.21.3';
const SESSION = 'rte-next';
const OUTSIDE = 'https://images.example.org/chart.png';

const tmp = mkdtempSync(join(tmpdir(), 'rte-next-'));
const out = opt('--out') ? resolve(opt('--out')) : join(tmp, 'logs');
mkdirSync(out, { recursive: true });
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};
const note = (msg) => console.log(`     ${msg}`);

let seq = 0;
// Every child writes to a log file, never a pipe, so its exit code and its text both survive.
function run(label, cmd, args, { cwd, env = {} } = {}) {
  const log = join(out, `${String(++seq).padStart(3, '0')}-${label.replace(/[^\w.-]/g, '_')}.log`);
  const fd = openSync(log, 'w');
  const r = spawnSync(cmd, args, { cwd, stdio: ['ignore', fd, fd], env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', DISABLE_TELEMETRY: '1', npm_config_update_notifier: 'false', ...env } });
  closeSync(fd);
  return { status: r.status, log, text: readFileSync(log, 'utf8') };
}

const children = [];
let imgServer = null;
let abOpened = false;
function cleanup() {
  if (abOpened) {
    spawnSync('agent-browser', ['--session', SESSION, 'close'], { stdio: 'ignore' });
    abOpened = false;
  }
  for (const c of children) {
    try {
      process.kill(-c.pid, 'SIGTERM');
    } catch {
      // already gone
    }
  }
  imgServer?.close();
  imgServer = null;
}
const bail = (code) => () => {
  cleanup();
  process.exit(code);
};
process.on('SIGINT', bail(130));
process.on('SIGTERM', bail(143));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((ok, no) => {
    const s = createNetServer();
    s.once('error', no);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
async function until(fn, what, timeout = 20000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(150);
  }
}

// ---------- HTML helpers ----------
const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>');
function imgTags(html) {
  return [...html.matchAll(/<img\b([^>]*)>/g)].map((m) => {
    const attrs = {};
    for (const a of m[1].matchAll(/([a-zA-Z:-]+)(?:="([^"]*)")?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? '');
    return attrs;
  });
}
// A /_next/image URL whose url= parameter is on this host.
const optimizedFor = (html, host) =>
  imgTags(html).some((a) => a.src?.startsWith('/_next/image?url=') && new URL(a.src, 'http://x').searchParams.get('url')?.includes(`//${host}`));

async function get(url) {
  const r = await fetch(url);
  return { status: r.status, html: await r.text() };
}

// ---------- agent-browser ----------
function ab(args, label = args[0]) {
  abOpened = true;
  const r = run(`ab-${label}`, 'agent-browser', ['--session', SESSION, ...args]);
  return r;
}
function ev(js, label = 'eval') {
  const r = ab(['--json', 'eval', js], label);
  let j;
  try {
    j = JSON.parse(r.text);
  } catch {
    throw new Error(`eval did not return JSON (${r.log}): ${r.text.slice(0, 200)}`);
  }
  if (!j.success) throw new Error(`eval failed: ${JSON.stringify(j.error)} for ${js.slice(0, 120)}`);
  return j.data.result;
}
const must = (r, what) => {
  if (r.status !== 0) throw new Error(`${what} failed (exit ${r.status}, ${r.log}): ${r.text.slice(0, 300)}`);
};

// ---------- main ----------
let keep = flag('--keep');
let failed = false;
try {
  const tgz = await tarball();
  const app = join(tmp, 'app');
  const apiPort = await freePort();
  const imgPort = await freePort();
  const base = `http://127.0.0.1:${apiPort}`;
  const env = { FIXTURE_IMG_PORT: String(imgPort) };

  cpSync(join(REPO, 'fixtures/next'), app, { recursive: true, filter: (s) => !/\/(node_modules|\.next)(\/|$)/.test(s) });
  const pkgPath = join(app, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  pkg.dependencies[SELF] = `file:${tgz}`;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  // Transitive versions float on purpose: this installs the way a consumer without a lockfile would, like peer-install.
  const install = run('npm-install', 'npx', ['-y', NPM, 'install', '--no-audit', '--no-fund'], { cwd: app, env });
  check(install.status === 0, `npm install (${NPM}) exits 0 [${install.log}]`);
  if (install.status !== 0) throw new Error('install failed');

  const rteDir = join(app, 'node_modules', SELF);
  const nextVersion = JSON.parse(readFileSync(join(app, 'node_modules/next/package.json'), 'utf8')).version;
  check(nextVersion === pkg.dependencies.next, `installed next is ${nextVersion}`);
  check(existsSync(join(rteDir, 'dist/react/index.js')) && existsSync(join(rteDir, 'dist/compress/index.js')), 'the tarball ships dist/react and dist/compress');
  const reactFile = join(rteDir, 'dist/react/index.js');
  const reactSrc = readFileSync(reactFile, 'utf8');
  check(/^["']use client["'];?/.test(reactSrc), 'dist/react/index.js starts with "use client"');
  const nextCfg = readFileSync(join(app, 'node_modules/next/dist/server/config-schema.js'), 'utf8');
  check(nextCfg.includes('dangerouslyAllowLocalIP'), 'installed next knows images.dangerouslyAllowLocalIP');

  if (flag('--control-directive')) {
    // Control: the same tarball with the first-line directive stripped must not build.
    writeFileSync(reactFile, reactSrc.replace(/^["']use client["'];?\r?\n?/, ''));
    check(!/^["']use client["']/.test(readFileSync(reactFile, 'utf8')), 'control setup: directive stripped from the installed /react');
    const bad = run('next-build-no-directive', join(app, 'node_modules/.bin/next'), ['build'], { cwd: app, env });
    check(bad.status !== 0 && bad.text.includes('/rsc-editor'), `control: next build FAILS on /rsc-editor without the "use client" directive (exit ${bad.status})`);
    const line = bad.text.split('\n').find((l) => /is not a function|client component|use client/i.test(l));
    note(`control build error: ${line?.trim() ?? '(no matching line, see ' + bad.log + ')'}`);
    writeFileSync(reactFile, reactSrc);
    rmSync(join(app, '.next'), { recursive: true, force: true });
  }

  const build = run('next-build', join(app, 'node_modules/.bin/next'), ['build'], { cwd: app, env });
  check(build.status === 0, `next build exits 0 [${build.log}]`);
  if (build.status !== 0) throw new Error('build failed');
  check(/Turbopack/i.test(build.text), 'the build ran with Turbopack (Next 16 default)');

  // The allowed host: a local static server, since the sandbox has no network.
  const png = readFileSync(join(app, 'public/a.png'));
  imgServer = createServer((req, res) => {
    if (req.url === '/img/a.png') res.writeHead(200, { 'content-type': 'image/png' }).end(png);
    else res.writeHead(404).end();
  });
  await new Promise((r) => imgServer.listen(imgPort, '127.0.0.1', r));

  const serverLog = join(out, 'next-start.log');
  const fd = openSync(serverLog, 'w');
  const server = spawn(join(app, 'node_modules/.bin/next'), ['start', '-p', String(apiPort), '-H', '127.0.0.1'], {
    cwd: app,
    detached: true,
    stdio: ['ignore', fd, fd],
    env: { ...process.env, ...env, NEXT_TELEMETRY_DISABLED: '1' },
  });
  closeSync(fd);
  children.push(server);
  await until(() => fetch(`${base}/`).then((r) => r.ok, () => false), 'next start', 60000);
  note(`next start pid/pgid ${server.pid} on ${base}; allowed image host 127.0.0.1:${imgPort}`);

  // ---------- phase HTML ----------
  const pages = {};
  for (const [path, marker] of [['/rsc', 'data-page="rsc"'], ['/rsc-editor', 'data-page="rsc-editor"'], ['/client-renderer', 'data-page="client-renderer"'], ['/editor', 'data-page="editor"']]) {
    pages[path] = await get(base + path);
    check(pages[path].status === 200, `GET ${path} is 200`);
    check(pages[path].html.includes(marker), `${path} holds its marker ${marker}`);
  }

  const rsc = pages['/rsc'].html;
  const imgs = imgTags(rsc);
  const outside = imgs.find((a) => a.alt === 'Outside host chart');
  const allowed = imgs.find((a) => a.alt === 'Allowed host image');
  check(imgs.length === 2, `/rsc renders exactly two images (found ${imgs.length})`);
  check(!!allowed?.src?.startsWith('/_next/image?url='), 'control: the allowed-host image goes through /_next/image?url=');
  check(
    new URL(allowed?.src ?? '/', 'http://x').searchParams.get('url') === `http://127.0.0.1:${imgPort}/img/a.png`,
    'control: its url= parameter encodes the allowed host and path',
  );
  check(optimizedFor(rsc, '127.0.0.1') && !optimizedFor(rsc, 'images.example.org'), 'the encoded-host check sees the allowed host and not the outside host');
  check(outside?.src === OUTSIDE, 'outside-host image is a native <img> with the original src');
  for (const [k, v] of [['title', 'Outside title'], ['alt', 'Outside host chart'], ['width', '64'], ['height', '40'], ['loading', 'lazy'], ['decoding', 'async']]) {
    check(outside?.[k] === v, `outside-host <img> ${k}="${v}" (got ${JSON.stringify(outside?.[k])})`);
  }
  check(!outside?.srcset && !rsc.includes('url=https%3A%2F%2Fimages.example.org'), 'no /_next/image URL encodes the outside host');
  check(allowed?.title === 'Allowed title' && allowed?.alt === 'Allowed host image' && allowed?.loading === 'lazy', 'allowed-host <img> keeps title, alt and loading');
  check(rsc.includes('data-host="heading"') && rsc.includes('data-host="table"'), '/rsc used the server heading and table components');
  check(/<a [^>]*href="\/editor"/.test(rsc), '/rsc link rendered by next/link');
  check(rsc.includes('data-numeric="true"'), '/rsc marks the numeric cell through isNumericCell');
  const cr = pages['/client-renderer'].html;
  check(cr.includes('data-host="client-link"') && cr.includes('data-numeric="true"') && cr.includes('id="client-article"'), '/client-renderer applied its local components, isNumericCell and heading ids');
  check(!pages['/rsc-editor'].html.includes('ProseMirror'), '/rsc-editor server HTML holds no editor DOM');
  check(pages['/editor'].html.includes('id="toggle"'), '/editor server HTML holds the client page shell');

  if (!flag('--no-browser')) await browser(base);
} catch (e) {
  failed = true;
  console.log(`FAIL ${e.message}`);
  failures.push(e.message);
} finally {
  cleanup();
  if (failures.length) keep = true;
  console.log(failures.length || failed ? `\n${failures.length} failure(s)` : '\nall checks passed');
  if (keep) console.log(`kept ${tmp} (logs in ${out})`);
  else rmSync(tmp, { recursive: true, force: true });
  process.exitCode = failures.length || failed ? 1 : 0;
}

async function tarball() {
  if (opt('--tarball')) {
    const t = resolve(opt('--tarball'));
    if (!existsSync(t)) throw new Error(`no such tarball ${t}`);
    const copy = join(tmp, 'pkg.tgz');
    cpSync(t, copy);
    return copy;
  }
  const r = run('npm-pack', 'npm', ['pack', '--pack-destination', tmp, '--json'], { cwd: REPO });
  if (r.status !== 0) throw new Error(`npm pack failed (${r.log})`);
  return join(tmp, JSON.parse(r.text.slice(r.text.indexOf('[')))[0].filename);
}

// ---------- phase browser ----------
async function browser(base) {
  const open = (path) => must(ab(['open', base + path], 'open'), `open ${path}`);
  const consoleOf = () => ab(['console'], 'console').text + '\n' + ab(['errors'], 'errors').text;
  const clean = (s) => !/hydrat|\berror\b|did not match|Minified React/i.test(s);

  // Positive control: the console reader must see a planted error, or an empty reading proves nothing.
  open('/');
  ev("console.error('rte-control-error'); 1");
  await sleep(300);
  check(/rte-control-error/.test(consoleOf()), 'control: the console reader sees a planted console.error');
  ab(['console', '--clear']);
  ab(['errors', '--clear']);

  // /rsc: the optimizer
  ab(['network', 'requests', '--clear']);
  open('/rsc');
  await until(() => ev("[...document.images].every(i => i.complete)"), '/rsc images settle', 15000).catch(() => null);
  await sleep(500);
  const reqs = ab(['network', 'requests', '--filter', '_next/image'], 'network').text;
  const lines = reqs.split('\n').filter((l) => l.includes('/_next/image'));
  const status = (l) => Number(l.match(/\)\s+(\d{3})\s*$/)?.[1]);
  note(`network (/rsc, _next/image): ${lines.map((l) => l.replace(/^\[[^\]]*\]\s*/, '').replace(/url=[^&\s]+/, 'url=…')).join(' | ') || '(none)'}`);
  check(lines.length >= 1, `control: at least one /_next/image request was seen (${lines.length})`);
  check(lines.length >= 1 && lines.every((l) => status(l) === 200), 'every /_next/image request returned 200');
  check(!lines.some((l) => status(l) === 400), 'no /_next/image request returned 400');
  check(ev("document.querySelector('img[alt=\"Allowed host image\"]').naturalWidth") > 0, 'the allowed-host image decoded in the page');
  // Negative control: a request for the outside host is refused with 400, and the detector flags it.
  const refused = ev(`fetch('/_next/image?url=' + encodeURIComponent('${OUTSIDE}') + '&w=64&q=75').then(r => r.status)`);
  check(refused === 400, `control: /_next/image for the outside host returns 400 (got ${refused})`);
  await sleep(300);
  const after = ab(['network', 'requests', '--filter', '_next/image'], 'network').text.split('\n').filter((l) => l.includes('/_next/image'));
  check(after.some((l) => status(l) === 400), 'control: the 400 detector flags that request');

  // hydration
  for (const path of ['/client-renderer', '/rsc-editor', '/editor']) {
    ab(['console', '--clear']);
    ab(['errors', '--clear']);
    open(path);
    if (path === '/rsc-editor') {
      await until(() => ev("!!document.querySelector('.ProseMirror')"), '/rsc-editor to mount the editor');
      check(ev("document.querySelector('.ProseMirror').textContent") === 'x', '/rsc-editor mounted the editor with its value');
    } else if (path === '/editor') {
      await until(() => ev('!!window.__fixture?.instance?.editor'), '/editor to mount the editor');
      // The bold icon is a React node, so it reaches the toolbar through a portal opened after hydration.
      await until(() => ev("!!document.querySelector('button[data-rte-item=bold] [data-icon=bold-node]')"), '/editor to render the React-node icon');
      check(true, '/editor rendered a React-node icon through a portal in the production build');
    } else {
      check(ev("document.querySelector('[data-host=\"client-link\"]') !== null"), '/client-renderer hydrated with its local components');
    }
    await sleep(300);
    const c = consoleOf();
    check(clean(c), `${path}: no hydration or console errors`);
  }

  await editorScenarios(base, open);
}

async function editorScenarios(base, open) {
  const SETUP = `(() => {
    const t = (window.__t = {});
    t.file = async (name) => new File([await (await fetch('/a.png')).blob()], name, { type: 'image/png' });
    t.paste = (files) => {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      const el = window.__fixture.instance.editor.view.dom;
      el.focus();
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    };
    t.caret = (pos) => { const v = window.__fixture.instance.editor.view; window.__fixture.instance.editor.commands.setTextSelection(pos); v.focus(); };
    t.blocks = () => window.__fixture.instance.editor.getJSON().content.map((n) => n.type === 'image' ? 'image:' + n.attrs.src : (n.content ?? []).map((c) => c.text).join(''));
    t.images = () => t.blocks().filter((b) => b.startsWith('image:'));
    t.sel = () => { const s = window.__fixture.instance.editor.state.selection; return [s.from, s.to]; };
    return true;
  })()`;
  const load = async () => {
    open('/editor');
    await until(() => ev('!!window.__fixture?.instance?.editor'), 'the editor to mount');
    ev(SETUP);
  };
  const commits = async () => (await fetch(`${base}/api/upload/log`).then((r) => r.json()));
  const idx = (srcs, stem) => srcs.findIndex((s) => s.includes(stem));
  const log = () => ev('JSON.stringify(window.__fixture.log)');
  const L = () => JSON.parse(log());
  // A scenario that times out reports one failure and the next one still runs.
  const scenario = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      check(false, `${name} ${e.message}`);
    }
  };
  const set = (cfg) => ev(`Object.assign(window.__fixture.cfg, ${JSON.stringify(cfg)}); true`);

  await scenario('(a)', async () => {
    // (a) a slow upload while typing above the anchor
    await load();
    set({ mode: 'slow', ms: 2500, delays: {} });
    ev('window.__t.caret(22)'); // inside "Bravo cha|rlie", the second paragraph
    const before = ev('window.__t.blocks()');
    ev("(async () => { window.__t.paste([await window.__t.file('typed.png')]); return true })()");
    check(ev('window.__fixture.instance.uploads.pending') === 1, '(a) one upload is pending after the paste');
    // Moved by script, not by Control+Home: CDP key events do not reliably run the editing shortcut. The typing itself is real.
    ev('window.__t.caret(1)');
    const typed = 'x'.repeat(30);
    must(ab(['keyboard', 'type', typed], 'type'), 'typing');
    const mid = ev('({ pending: window.__fixture.instance.uploads.pending, blocks: window.__t.blocks(), sel: window.__t.sel(), inserted: window.__fixture.log.inserted.length })');
    check(mid.pending === 1 && mid.inserted === 0, '(a) control: the typing happened while the upload was still pending');
    check(mid.blocks[0] === `${typed}Alpha line`, '(a) real keystrokes landed above the anchor');
    await until(() => ev('window.__fixture.log.inserted.length') >= 1, '(a) the upload to insert', 20000);
    const a = ev('({ blocks: window.__t.blocks(), sel: window.__t.sel(), notes: window.__fixture.log.notes.length, pending: window.__fixture.instance.uploads.pending })');
    check(
      a.blocks.length === 3 && a.blocks[0] === `${typed}Alpha line` && a.blocks[1] === 'Bravo charlie delta' && a.blocks[2].startsWith('image:/uploads/') && a.blocks[2].includes('typed'),
      `(a) the image landed after the anchored paragraph, mapped past the typed text, not mid-word [${a.blocks.join(' | ')}]`,
    );
    check(a.sel[0] === a.sel[1] && a.sel[0] === 1 + typed.length, `(a) the selection was not replaced: caret still after the typed text (${a.sel})`);
    check(a.notes === 0 && a.pending === 0, '(a) no notification and nothing pending');
    check(before.join('|') === 'Alpha line|Bravo charlie delta', '(a) control: the starting document had no image');
  });

  await scenario('(b)', async () => {
    // (b) two files, the first slower: input order
    await load();
    set({ mode: 'slow', ms: 100, delays: { ordfirst: 2500, ordsecond: 100 } });
    ev('window.__t.caret(22)');
    ev("(async () => { window.__t.paste([await window.__t.file('ordfirst.png'), await window.__t.file('ordsecond.png')]); return true })()");
    await until(() => ev('window.__fixture.log.inserted.length') >= 2, '(b) both uploads to insert', 20000);
    const b = ev('({ inserted: window.__fixture.log.inserted, images: window.__t.images(), blocks: window.__t.blocks() })');
    check(idx(b.inserted, 'ordfirst') === 0 && idx(b.inserted, 'ordsecond') === 1, `(b) uploadInserted fired in input order [${b.inserted.join(', ')}]`);
    check(idx(b.images, 'ordfirst') === 0 && idx(b.images, 'ordsecond') === 1 && b.blocks.length === 4, `(b) document order is first then second [${b.blocks.join(' | ')}]`);
    const cb = (await commits()).map((c) => c.src);
    check(idx(cb, 'ordsecond') >= 0 && idx(cb, 'ordsecond') < idx(cb, 'ordfirst'), `(b) control: the server committed the second file first [${cb.filter((s) => s.includes('ord')).join(', ')}]`);
  });

  await scenario('(c)', async () => {
    // (c) unmount while a finished result waits for an earlier file
    await load();
    set({ mode: 'slow', ms: 100, delays: { unmfirst: 4500, unmsecond: 100 } });
    ev('window.__t.caret(22)');
    ev("(async () => { window.__t.paste([await window.__t.file('unmfirst.png'), await window.__t.file('unmsecond.png')]); return true })()");
    await until(async () => (await commits()).some((c) => c.name.startsWith('unmsecond')), '(c) the second file to reach the server', 15000);
    await sleep(500);
    const waiting = ev('({ pending: window.__fixture.instance.uploads.pending, inserted: window.__fixture.log.inserted.length, placeholders: document.querySelectorAll("[data-rte-slot=upload]").length })');
    check(waiting.pending === 2 && waiting.inserted === 0 && waiting.placeholders === 2, `(c) control: the second result is waiting behind the first (pending ${waiting.pending}, placeholders ${waiting.placeholders})`);
    ev('window.__keep = window.__fixture.instance; true');
    must(ab(['click', '#toggle'], 'click'), 'unmount click');
    await until(() => ev('window.__fixture.log.discards.length') >= 1, '(c) discard to be called');
    const c = L();
    check(ev('window.__keep.editor.isDestroyed') === true && ev('document.querySelectorAll(".ProseMirror, [data-rte-slot=upload]").length') === 0, '(c) the editor and its placeholders are gone from the DOM');
    check(c.discards.length === 1 && c.discards[0].reason === 'destroyed' && c.discards[0].src.includes('unmsecond'), `(c) discard called once with 'destroyed' for the known result [${JSON.stringify(c.discards)}]`);
    const abandoned = c.abandoned.map((x) => `${x.reason}:${x.result ? 'result' : 'null'}`).sort();
    check(abandoned.join() === 'destroyed:null,destroyed:result' && c.inserted.length === 0, `(c) uploadAbandoned fired for both with the right result [${abandoned.join(', ')}], nothing inserted`);
    await until(async () => (await commits()).some((c2) => c2.name.startsWith('unmfirst')), '(c) the orphaned first upload to commit server-side', 15000);
    must(ab(['click', '#toggle'], 'click'), 'remount click');
    await until(() => ev('!!window.__fixture.instance?.editor'), '(c) the editor to remount');
    ev(SETUP);
    const remounted = ev('({ images: window.__t.images().length, inserted: window.__fixture.log.inserted.length })');
    check(remounted.images === 0 && remounted.inserted === 0, '(c) after the orphan committed and the editor remounted, no image node exists and nothing was inserted');
  });

  await scenario('(d)', async () => {
    // (d) abort after the body was sent
    await load();
    set({ mode: 'commit-after-abort', ms: 4000, delays: {} });
    ev('window.__t.caret(22)');
    ev("(async () => { window.__t.paste([await window.__t.file('orphan.png')]); return true })()");
    await until(() => ev('window.__fixture.log.sent.length') >= 1, '(d) the body to be sent');
    check(!(await commits()).some((c2) => c2.name.startsWith('orphan')), '(d) control: the server has not committed yet when the user cancels');
    must(ab(['click', '[data-rte-slot=upload] button'], 'cancel'), 'cancel click');
    await until(() => ev('window.__fixture.log.abandoned.length') >= 1, '(d) uploadAbandoned');
    const d = L();
    check(d.abandoned.length === 1 && d.abandoned[0].reason === 'cancelled' && d.abandoned[0].result === null, `(d) uploadAbandoned fired with result null [${JSON.stringify(d.abandoned)}]`);
    check(d.discards.length === 0, '(d) discard was not called');
    check(d.notes.some((n) => n.code === 'upload-cancelled') && ev('window.__fixture.instance.uploads.pending') === 0 && ev('window.__t.images().length') === 0, '(d) cancelled notice, nothing pending, no image node');
    const orphan = await until(async () => (await commits()).find((c2) => c2.name.startsWith('orphan')), '(d) the server commit after the abort', 15000);
    check(!!orphan, `(d) /api/upload/log shows the server commit after the abort (${orphan?.src})`);
  });

  await scenario('(e)', async () => {
    // (e) 401
    await load();
    set({ mode: '401', ms: 0, delays: {} });
    ev('window.__t.caret(22)');
    ev("(async () => { window.__t.paste([await window.__t.file('denied.png')]); return true })()");
    await until(() => ev('window.__fixture.log.notes.length') >= 1, '(e) the failure notice');
    const e = ev('({ notes: window.__fixture.log.notes, toast: document.getElementById("toast").textContent, images: window.__t.images().length, pending: window.__fixture.instance.uploads.pending, discards: window.__fixture.log.discards.length })');
    check(e.notes.length === 1 && e.notes[0].code === 'upload-failed' && e.notes[0].type === 'error', `(e) notify upload-failed [${JSON.stringify(e.notes)}]`);
    check(e.toast.length > 0 && e.images === 0 && e.pending === 0 && e.discards === 0, '(e) the toast shows, no image node, nothing pending, no discard');
  });
}
