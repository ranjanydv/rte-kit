// M2 browser checks: one headless Chromium (agent-browser 0.43+) over a production build of fixtures/vite/editor.
// Usage: node scripts/m2-browser.mjs [--tarball <abs .tgz>] [--out <dir>] [--keep]
// The caller wraps the whole run in the shared lock and cap. Every assertion is paired with a control that must
// be seen to behave the other way, so a no-op cannot pass. Screenshots and logs go to --out.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args.splice(i, n === '--keep' ? 1 : 2) : null;
};
const tarball = flag('--tarball')?.[1];
const outArg = flag('--out')?.[1];
const keep = !!flag('--keep');
if (args.length) {
  console.error('usage: node scripts/m2-browser.mjs [--tarball <abs .tgz>] [--out <dir>] [--keep]');
  process.exit(2);
}

const SESSION = 'rte-m2';
const work = mkdtempSync(join(tmpdir(), 'rte-m2-'));
const out = resolve(outArg ?? join(work, 'out'));
mkdirSync(out, { recursive: true });
let server = null;
let cdp = null;
let finished = false;

const failures = [];
const note = (line) => console.log(line);
const ok = (name, cond, detail = '') => {
  if (cond) note(`ok   ${name}`);
  else {
    failures.push(name);
    note(`FAIL ${name}${detail ? ` :: ${detail}` : ''}`);
  }
};
const control = (name, cond, detail = '') => ok(`[control] ${name}`, cond, detail);

function cleanup() {
  if (finished) return;
  finished = true;
  try {
    cdp?.close();
  } catch {}
  spawnSync('agent-browser', ['--session', SESSION, 'close'], { stdio: 'ignore', timeout: 30000 });
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {}
  }
  if (!keep) rmSync(work, { recursive: true, force: true });
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    cleanup();
    process.exit(130);
  });
}

// Every child writes to files, never a pipe, so a full pipe can neither stall it nor hide its exit code.
function run(cmd, cmdArgs, { cwd, log, timeout = 600000 } = {}) {
  const fd = openSync(log, 'w');
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: ['ignore', fd, fd], timeout });
  closeSync(fd);
  return r.status;
}

let seq = 0;
function ab(cmdArgs, { allowFail = false } = {}) {
  const base = join(out, 'ab', String(++seq).padStart(4, '0'));
  mkdirSync(join(out, 'ab'), { recursive: true });
  const o = openSync(`${base}.out`, 'w');
  const e = openSync(`${base}.err`, 'w');
  const r = spawnSync('agent-browser', ['--session', SESSION, ...cmdArgs], { stdio: ['ignore', o, e], timeout: 60000 });
  closeSync(o);
  closeSync(e);
  const stdout = readFileSync(`${base}.out`, 'utf8');
  if (r.status !== 0 && !allowFail) {
    throw new Error(`agent-browser ${cmdArgs.join(' ').slice(0, 120)} exited ${r.status}: ${stdout.slice(0, 300)} ${readFileSync(`${base}.err`, 'utf8').slice(0, 300)}`);
  }
  return stdout.trim();
}

// Page-side helpers, prefixed to every eval so each call stands alone.
const PRE = `
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const frames = (n = 2) => new Promise((res) => { const f = () => (--n <= 0 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const where = (el) => !el ? null : {
  tag: el.localName, id: el.id || null, role: el.getAttribute('role'), item: el.dataset.rteItem ?? null,
  slot: el.closest('[data-rte-slot]:not([data-rte-slot=button]):not([data-rte-slot=group]):not([data-rte-slot=select])')?.dataset.rteSlot ?? null,
  textbox: el.getAttribute('role') === 'textbox',
};
// The root's theme change transitions, so a reading taken mid-fade is neither theme.
const settle = async () => { await frames(2); await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))); await frames(2); };
const rect = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
const open = (el) => el.matches(':popover-open');
`;
function ev(js) {
  const text = ab(['eval', `(async () => { ${PRE}\n${js}\n})()`]);
  // A snippet with no return prints undefined.
  if (text === 'undefined') return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`eval returned non-JSON: ${text.slice(0, 300)}`);
  }
}
const press = (k) => void ab(['press', k]);
const focus = (sel) => void ab(['focus', sel]);
const click = (sel) => void ab(['click', sel]);
const shot = (name) => {
  const p = join(out, `${name}.png`);
  ab(['screenshot', p]);
  return p;
};
const active = () => ev('return where(document.activeElement);');

let base = '';
function page(view, size = [900, 600]) {
  ab(['set', 'viewport', String(size[0]), String(size[1])]);
  ab(['open', `${base}/?s=${view}`]);
  for (let i = 0; i < 40; i++) {
    if (ev('return !!window.__fixture;')) return;
    ev('await new Promise((r) => setTimeout(r, 100));');
  }
  throw new Error(`fixture ${view} did not load`);
}

// ---------- setup ----------
async function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

async function setup() {
  const built = join(work, 'fixture');
  const st = run('node', [join(REPO, 'scripts/editor-fixture.mjs'), built, ...(tarball ? ['--tarball', tarball] : [])], { cwd: REPO, log: join(out, 'build.log') });
  if (st !== 0) throw new Error(`editor-fixture exited ${st}; see ${join(out, 'build.log')}`);
  const port = await freePort();
  const sfd = openSync(join(out, 'preview.log'), 'w');
  server = spawn(join(REPO, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: join(built, 'app'),
    detached: true,
    stdio: ['ignore', sfd, sfd],
  });
  closeSync(sfd);
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('vite preview did not answer');
}

// ---------- 1 and 2: keyboard stops, arrows, native focusgroup ----------
function checkTabStops() {
  page('main');
  const info = ev(`
    const tb = $('#ed-main [data-rte-slot=toolbar]');
    const items = $$('[data-rte-item]', tb);
    return { items: items.length, zero: items.filter((i) => i.tabIndex === 0).length,
      native: 'focusGroup' in HTMLElement.prototype, attr: tb.getAttribute('focusgroup'), hasSelect: !!$('select', tb),
      ua: navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0] };`);
  note(`info Chromium ${info.ua}: native focusGroup in prototype=${info.native}; toolbar has a select=${info.hasSelect}; focusgroup attribute=${JSON.stringify(info.attr)}`);
  ok('1 exactly one toolbar control is a tab stop (roving)', info.zero === 1 && info.items > 5, JSON.stringify(info));
  ok('2 fallback in use: a select in the bar leaves the focusgroup attribute off', info.hasSelect && info.attr === null, JSON.stringify(info));

  focus('#sentinel-main');
  ok('1 sentinel before the editor holds focus', active().id === 'sentinel-main');
  press('Tab');
  const first = active();
  ok('1 first Tab lands in the toolbar', first.slot === 'toolbar', JSON.stringify(first));
  press('Tab');
  const second = active();
  ok('1 second Tab lands on the textbox (2 stops in total)', second.textbox, JSON.stringify(second));
  press('Tab');
  const third = ev('return { inside: !!document.activeElement.closest("#ed-main") };');
  control('1 a third Tab leaves the editor', third.inside === false, JSON.stringify(third));
}

function checkArrows() {
  page('main');
  focus('#sentinel-main');
  press('Tab');
  const items = ev(`return $$('[data-rte-slot=toolbar] [data-rte-item]').map((i) => i.dataset.rteItem);`);
  const at = () => ev(`return $$('[data-rte-slot=toolbar] [data-rte-item]').indexOf(document.activeElement);`);
  ok('2 Tab entered on the first control (the block select)', at() === 0 && items[0] === 'block', `index ${at()} of ${items}`);
  press('ArrowRight');
  ok('2 ArrowRight leaves the select for the next control', at() === 1, `index ${at()}`);
  press('ArrowRight');
  ok('2 ArrowRight again moves on', at() === 2, `index ${at()}`);
  press('ArrowLeft');
  ok('2 ArrowLeft moves back', at() === 1, `index ${at()}`);
  press('End');
  ok('2 End goes to the last control', at() === items.length - 1, `index ${at()} of ${items.length}`);
  press('ArrowRight');
  ok('2 ArrowRight wraps from the last to the first', at() === 0, `index ${at()}`);
  press('ArrowLeft');
  ok('2 ArrowLeft wraps from the first to the last', at() === items.length - 1, `index ${at()}`);
  press('Home');
  ok('2 Home goes to the first control', at() === 0, `index ${at()}`);
  const one = ev(`return $$('[data-rte-slot=toolbar] [data-rte-item]').filter((i) => i.tabIndex === 0).length;`);
  ok('2 still one tab stop after moving around', one === 1, `tab stops ${one}`);

  // Inside the select: Up and Down belong to the select, and the key is not swallowed.
  ev(`window.__keys = []; window.addEventListener('keydown', (e) => window.__keys.push({ key: e.key, prevented: e.defaultPrevented }));`);
  const before = ev(`return $('[data-rte-item=block]').value;`);
  press('ArrowDown');
  const after = ev(`return { value: $('[data-rte-item=block]').value, keys: window.__keys, still: document.activeElement.dataset.rteItem };`);
  ok('2 ArrowDown inside the select is left to the select', after.value !== before && after.still === 'block' && after.keys.at(-1)?.prevented === false, JSON.stringify({ before, after }));
  press('ArrowUp');
  const restored = ev(`return $('[data-rte-item=block]').value;`);
  ok('2 ArrowUp changes the select back', restored === before, `${restored} vs ${before}`);
  press('ArrowRight');
  const moved = ev(`return { at: $$('[data-rte-slot=toolbar] [data-rte-item]').indexOf(document.activeElement), prevented: window.__keys.at(-1) };`);
  ok('2 ArrowRight inside the select still leaves it, and is handled', moved.at === 1 && moved.prevented.prevented === true, JSON.stringify(moved));
  control('2 an unhandled key does not move focus or get prevented', (() => {
    press('a');
    const r = ev(`return { at: $$('[data-rte-slot=toolbar] [data-rte-item]').indexOf(document.activeElement), last: window.__keys.at(-1) };`);
    return r.at === 1 && r.last.key === 'a' && r.last.prevented === false;
  })());
}

function checkNativeFocusgroup() {
  page('native');
  const info = ev(`
    const tb = $('#ed-native [data-rte-slot=toolbar]');
    const items = $$('[data-rte-item]', tb);
    return { attr: tb.getAttribute('focusgroup'), native: 'focusGroup' in HTMLElement.prototype, items: items.map((i) => i.dataset.rteItem),
      scripted: items.some((i) => i.getAttribute('tabindex') !== null) };`);
  note(`info native bar (no select): focusgroup=${JSON.stringify(info.attr)}, scripted tabindex=${info.scripted}, native support=${info.native}`);
  ok('2 a select-free bar carries the focusgroup attribute and no scripted roving', info.native && info.attr === 'toolbar wrap' && !info.scripted, JSON.stringify(info));
  focus('#sentinel-native');
  press('Tab');
  const a = active();
  ok('2 native: first Tab lands in the toolbar', a.slot === 'toolbar', JSON.stringify(a));
  const idx = () => ev(`return $$('#ed-native [data-rte-item]').indexOf(document.activeElement);`);
  const start = idx();
  press('ArrowRight');
  ok('2 native: ArrowRight moves along the bar', idx() === start + 1, `from ${start} to ${idx()}`);
  press('End');
  ok('2 native: End goes to the last control', idx() === info.items.length - 1, `index ${idx()}`);
  press('ArrowRight');
  ok('2 native: ArrowRight wraps', idx() === 0, `index ${idx()}`);
  press('Tab');
  ok('2 native: next Tab reaches the textbox (one toolbar stop)', active().textbox);
  control('2 native: a key the bar does not handle leaves focus alone', (() => {
    focus('#ed-native [data-rte-item=bold]');
    press('b');
    return ev(`return document.activeElement.dataset.rteItem;`) === 'bold';
  })());
}

// ---------- 3: Alt+F10 ----------
function checkAltF10() {
  page('main');
  // Keys only, from the sentinel before the editor: two Tabs reach the text, then arrows reach the image and the table.
  focus('#sentinel-main');
  press('Tab');
  press('Tab');
  ok('3 keyboard-only setup: two Tabs reach the textbox', active().textbox, JSON.stringify(active()));
  press('Control+Home');
  press('ArrowDown');
  press('ArrowDown');
  const selected = () => ev(`return { sel: __fixture.editors.main.editor.state.selection.node?.type.name ?? null, menu: open($('[data-rte-slot=image-menu]')), focus: where(document.activeElement) };`);
  let img = selected();
  let keys = 0;
  for (; keys < 4 && img.sel !== 'image'; keys++) {
    press('ArrowRight');
    img = selected();
  }
  ok('3 arrow keys alone select the image and open the image menu', img.menu && img.sel === 'image' && img.focus.textbox, `${keys} ArrowRight, ${JSON.stringify(img)}`);
  press('Alt+F10');
  const a1 = active();
  ok('3 Alt+F10 focuses a control inside the image menu', a1.slot === 'image-menu', JSON.stringify(a1));
  press('Escape');
  const e1 = ev(`return { focus: where(document.activeElement), menu: open($('[data-rte-slot=image-menu]')) };`);
  ok('3 Escape closes the image menu and returns focus to the textbox', e1.focus.textbox && !e1.menu, JSON.stringify(e1));

  const inCell = () => ev(`return { menu: open($('[data-rte-slot=table-menu]')), inTable: !!getSelection().anchorNode?.parentElement?.closest('table'), focus: where(document.activeElement) };`);
  let cell = inCell();
  let downs = 0;
  for (; downs < 4 && !cell.inTable; downs++) {
    press('ArrowDown');
    cell = inCell();
  }
  ok('3 ArrowDown alone moves from the image into a table cell and opens the table menu', cell.menu && cell.inTable && cell.focus.textbox, `${downs} ArrowDown, ${JSON.stringify(cell)}`);
  press('Alt+F10');
  const a2 = active();
  ok('3 Alt+F10 focuses a control inside the table menu', a2.slot === 'table-menu', JSON.stringify(a2));
  press('Escape');
  const e2 = ev(`return { focus: where(document.activeElement), menu: open($('[data-rte-slot=table-menu]')) };`);
  ok('3 Escape closes the table menu and returns focus to the textbox', e2.focus.textbox && !e2.menu, JSON.stringify(e2));

  click('#ed-main [data-rte-content] > p:last-of-type');
  const none = ev(`return { menus: $$('[data-rte-slot=bubble],[data-rte-slot=image-menu],[data-rte-slot=table-menu]').filter(open).length, focus: where(document.activeElement) };`);
  ok('3 setup: a caret in plain text has no contextual menu open', none.menus === 0 && none.focus.textbox, JSON.stringify(none));
  press('Alt+F10');
  const a3 = active();
  ok('3 Alt+F10 with no contextual menu focuses the main toolbar', a3.slot === 'toolbar', JSON.stringify(a3));
  press('Escape');
  ok('3 Escape from the toolbar returns focus to the textbox', active().textbox);
  control('3 Alt+F10 from outside the editor does nothing to it', (() => {
    focus('#outside-focus');
    press('Alt+F10');
    return ev(`return !document.activeElement.closest('#ed-main');`);
  })());
}

// ---------- 4 and 5: Escape order, focus leaving fullscreen ----------
const fs = `$('#ed-main').hasAttribute('data-rte-fullscreen')`;
function checkEscapeOrder() {
  page('main');
  click('#ed-main [data-rte-item=fullscreen]');
  ok('4 the toolbar toggle enters fullscreen', ev(`return ${fs};`));
  ev(`__fixture.select.text('main', 'link');`);
  click('#ed-main [data-rte-item=link]');
  const pop = ev(`return { open: open($('[data-rte-slot=link-popover]')), input: document.activeElement.closest('[data-rte-slot=link-popover]') !== null };`);
  ok('4 the link button opens the popover and focuses its input', pop.open && pop.input, JSON.stringify(pop));
  press('Escape');
  const s1 = ev(`return { open: open($('[data-rte-slot=link-popover]')), fullscreen: ${fs}, focus: where(document.activeElement) };`);
  ok('4 first Escape closes the popover and fullscreen stays on', !s1.open && s1.fullscreen && s1.focus.textbox, JSON.stringify(s1));
  // The selection is restored, so the bubble is back; Escape closes it before it leaves fullscreen.
  const bubbleBack = ev(`return open($('[data-rte-slot=bubble]'));`);
  if (bubbleBack) {
    press('Escape');
    ok('4 an open bubble menu is closed before fullscreen is left', ev(`return ${fs} && !open($('[data-rte-slot=bubble]'));`));
  }
  press('Escape');
  const s2 = ev(`return { fullscreen: ${fs}, focus: where(document.activeElement) };`);
  ok('4 the next Escape exits fullscreen and focus returns to the toggle', !s2.fullscreen && s2.focus.item === 'fullscreen', JSON.stringify(s2));
  control('4 Escape with nothing open and no fullscreen changes nothing', (() => {
    press('Escape');
    return ev(`return !${fs};`);
  })());
}

function checkFocusLeavesFullscreen() {
  page('main');
  click('#ed-main [data-rte-item=fullscreen]');
  ok('5 setup: fullscreen is on', ev(`return ${fs};`));
  focus('#ed-main [data-rte-item=bold]');
  control('5 focus moving within the root keeps fullscreen', ev(`return ${fs} && !!document.activeElement.closest('#ed-main');`));
  focus('#outside-focus');
  const r = ev(`return { fullscreen: ${fs}, focus: document.activeElement.id };`);
  ok('5 focus moving outside the root exits fullscreen', !r.fullscreen && r.focus === 'outside-focus', JSON.stringify(r));
}

// ---------- 6: dialog with a transformed box ----------
function checkDialog() {
  page('dialog');
  click('#open-dialog');
  const d = ev(`return { open: $('#dlg').open, transform: getComputedStyle($('#dlg .box')).transform };`);
  ok('6 the dialog is modal and its box has a transform', d.open && d.transform !== 'none', JSON.stringify(d));
  ev(`__fixture.select.text('dialog', 'link');`);
  const b = ev(`
    await frames();
    const bubble = $('[data-rte-slot=bubble]');
    const sel = getSelection().getRangeAt(0).getBoundingClientRect();
    const r = rect(bubble);
    return { open: open(bubble), inRoot: !!bubble.closest('#ed-dialog'), active: bubble.hasAttribute('data-rte-active'), r, sel: { top: sel.top, bottom: sel.bottom },
      vp: { w: innerWidth, h: innerHeight } };`);
  ok('6 the bubble menu opens inside the editor root, inside the dialog', b.open && b.inRoot && b.active, JSON.stringify(b));
  ok('6 its rectangle lies within the viewport', b.r.top >= 0 && b.r.left >= 0 && b.r.right <= b.vp.w && b.r.bottom <= b.vp.h, JSON.stringify(b.r));
  const below = Math.abs(b.r.top - (b.sel.bottom + 8)) <= 2;
  const above = Math.abs(b.r.bottom - (b.sel.top - 8)) <= 2;
  ok('6 and sits next to the selection (8px gap), not at the dialog origin', below || above, JSON.stringify({ r: b.r, sel: b.sel }));
  press('Alt+F10');
  ok('6 Alt+F10 focuses the bubble menu', active().slot === 'bubble', JSON.stringify(active()));
  press('Escape');
  const e = ev(`return { dlg: $('#dlg').open, bubble: open($('[data-rte-slot=bubble]')), focus: where(document.activeElement) };`);
  ok('6 Escape from the menu closes the menu only', e.dlg && !e.bubble && e.focus.textbox, JSON.stringify(e));

  ev(`__fixture.select.text('dialog', 'link');`);
  click('#ed-dialog [data-rte-item=link]');
  const l = ev(`await frames(); const p = $('[data-rte-slot=link-popover]'); return { open: open(p), inRoot: !!p.closest('#ed-dialog'), focus: where(document.activeElement), r: rect(p), vp: { w: innerWidth, h: innerHeight } };`);
  ok('6 the link popover opens inside the dialog with its URL input focused', l.open && l.inRoot && l.focus.slot === 'link-popover' && l.focus.tag === 'input', JSON.stringify(l));
  ok('6 the link popover lies within the viewport', l.r.top >= 0 && l.r.left >= 0 && l.r.right <= l.vp.w && l.r.bottom <= l.vp.h, JSON.stringify(l.r));
  press('Escape');
  const lc = ev(`return { dlg: $('#dlg').open, pop: open($('[data-rte-slot=link-popover]')), focus: where(document.activeElement) };`);
  ok('6 Escape in the link popover closes only the popover; the dialog stays open', lc.dlg && !lc.pop && lc.focus.textbox, JSON.stringify(lc));

  // Control: with nothing open, the same key does reach the dialog, so the two Escapes above were stopped by the editor.
  ev(`__fixture.select.start('dialog');`);
  ev('await frames();');
  const quiet = ev(`return [$('[data-rte-slot=bubble]'), $('[data-rte-slot=link-popover]')].filter(open).length;`);
  press('Escape');
  const stillOpen = ev(`return $('#dlg').open;`);
  control('6 Escape with no overlay open closes the dialog (the editor does not swallow it)', quiet === 0 && stillOpen === false, JSON.stringify({ quiet, stillOpen }));
}

// ---------- 7: viewport edges ----------
function checkEdges() {
  page('edge');
  ev(`__fixture.select.text('tl', 'Top left');`);
  const tl = ev(`
    await frames();
    const bubble = $('#ed-edge-tl [data-rte-slot=bubble]');
    const sel = getSelection().getRangeAt(0).getBoundingClientRect();
    const r = rect(bubble);
    return { open: open(bubble), active: bubble.hasAttribute('data-rte-active'), r, sel: { top: sel.top, bottom: sel.bottom, left: sel.left, right: sel.right } };`);
  const centred = (tl.sel.left + tl.sel.right) / 2 - tl.r.width / 2;
  ok('7 top-left: the bubble opens', tl.open && tl.active, JSON.stringify(tl));
  ok('7 top-left: placed below the anchor (8px gap)', Math.abs(tl.r.top - (tl.sel.bottom + 8)) <= 2 && tl.r.top >= 8, JSON.stringify(tl));
  ok('7 top-left: clamped at 8px from the left edge', Math.abs(tl.r.left - 8) <= 1, JSON.stringify(tl));
  control('7 top-left: without the clamp it would have left the viewport', centred < 8, `centred left would be ${centred}`);

  ev(`__fixture.select.text('br', 'editor text');`);
  const br = ev(`
    await frames();
    const bubble = $('#ed-edge-br [data-rte-slot=bubble]');
    const sel = getSelection().getRangeAt(0).getBoundingClientRect();
    const r = rect(bubble);
    return { open: open(bubble), active: bubble.hasAttribute('data-rte-active'), r, sel: { top: sel.top, bottom: sel.bottom, left: sel.left, right: sel.right }, w: innerWidth, h: innerHeight,
      leftBubbleHidden: !$('#ed-edge-tl [data-rte-slot=bubble]').hasAttribute('data-rte-active') };`);
  ok('7 bottom-right: the bubble opens', br.open && br.active, JSON.stringify(br));
  ok('7 bottom-right: flips above the anchor', Math.abs(br.r.bottom - (br.sel.top - 8)) <= 2, JSON.stringify(br));
  ok('7 bottom-right: bottom is within 8px of the viewport bottom and right within 8px of the right edge', br.r.bottom <= br.h - 8 && br.r.right <= br.w - 8, JSON.stringify(br));
  const wouldBelow = br.sel.bottom + 8 + br.r.height;
  const centredRight = (br.sel.left + br.sel.right) / 2 + br.r.width / 2;
  control('7 bottom-right: below would have overflowed the bottom, and centring would have overflowed the right', wouldBelow > br.h - 8 && centredRight > br.w - 8, JSON.stringify({ wouldBelow, centredRight, h: br.h, w: br.w }));
  control('7 the first editor lost focus, so its bubble is no longer active', br.leftBubbleHidden);
}

// ---------- 8: nested scroll ----------
function checkNested() {
  page('nested');
  ev(`__fixture.select.text('nested', 'Line 1 ');`);
  const scrollBy = (px) => ev(`
    const o = $('#scroll-outer'); o.scrollTop += ${px}; await frames(3);
    const b = $('[data-rte-slot=bubble]'); return { top: b.getBoundingClientRect().top, active: b.hasAttribute('data-rte-active'), open: open(b), vis: getComputedStyle(b).visibility, scrollTop: o.scrollTop };`);
  const base0 = scrollBy(0);
  ok('8 the bubble is open and active over the selection', base0.open && base0.active && base0.vis === 'visible', JSON.stringify(base0));
  const still = scrollBy(0);
  control('8 with no scroll the bubble does not move', still.top === base0.top, `${base0.top} -> ${still.top}`);
  const N = 40;
  const moved = scrollBy(N);
  ok(`8 scrolling #scroll-outer by ${N}px moves the bubble by about -${N}px`, moved.scrollTop - base0.scrollTop === N && Math.abs(moved.top - base0.top + N) <= 1 && moved.active, JSON.stringify({ base0, moved }));
  const gone = scrollBy(2000);
  ok('8 scrolling the anchor out of view removes data-rte-active, hides it, and keeps it open', !gone.active && gone.open && gone.vis === 'hidden', JSON.stringify(gone));
  const back = scrollBy(-3000);
  ok('8 scrolling back shows it again, where it started', back.active && back.vis === 'visible' && Math.abs(back.top - base0.top) <= 1, JSON.stringify({ base0, back }));

  // The link popover tracks the same anchor. Its URL input holds focus, and the browser blurs an input that becomes
  // hidden, so a scrolled-away popover closes (test/jsdom/link-popover.test.ts) instead of hiding as the menus do.
  click('#ed-nested [data-rte-item=link]');
  const lp = ev(`const p = $('[data-rte-slot=link-popover]'); return { open: open(p), active: p.hasAttribute('data-rte-active'), focus: where(document.activeElement) };`);
  ok('8 the link popover opens over the selection with its input focused', lp.open && lp.active && lp.focus.slot === 'link-popover', JSON.stringify(lp));
  ev(`$('#scroll-outer').scrollTop += 30; await frames(3);`);
  const lm = ev(`const p = $('[data-rte-slot=link-popover]'); return { open: open(p), active: p.hasAttribute('data-rte-active') };`);
  ok('8 the link popover follows the anchor while it stays visible', lm.open && lm.active, JSON.stringify(lm));
  ev(`$('#scroll-outer').scrollTop = 2000; await settle();`);
  const lh = ev(`const p = $('[data-rte-slot=link-popover]'); return { open: open(p), active: p.hasAttribute('data-rte-active'), focus: where(document.activeElement) };`);
  ok('8 the link popover closes, leaving nothing hidden and focused nowhere, once its range scrolls away', !lh.open && !lh.active, JSON.stringify(lh));
}

// ---------- 9: toast above fullscreen ----------
function checkToast() {
  page('main');
  click('#ed-main [data-rte-item=fullscreen]');
  const before = ev(`
    const t = $('#toast'); const root = $('#ed-main');
    const hit = document.elementFromPoint(innerWidth - 40, 20);
    return { empty: t.textContent === '', fullscreen: root.hasAttribute('data-rte-fullscreen'), covered: root.contains(hit), rootRect: rect(root), vp: { w: innerWidth, h: innerHeight } };`);
  control('9 the fullscreen root covers the toast corner while the toast is empty', before.empty && before.fullscreen && before.covered && before.rootRect.width >= before.vp.w - 1, JSON.stringify(before));
  ev(`__fixture.editors.main.setValue('<p><img src="a/../x.png"></p>');`);
  const after = ev(`
    await frames();
    const t = $('#toast'); const r = rect(t);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { text: t.textContent, notes: __fixture.log.notes, hitToast: hit === t, fullscreen: $('#ed-main').hasAttribute('data-rte-fullscreen'), r };`);
  ok('9 notify fires unsafe-url while fullscreen is on', after.fullscreen && after.notes.some((n) => n.code === 'unsafe-url') && after.text.length > 0, JSON.stringify(after));
  ok('9 the toast outside the editor is the topmost element at its centre', after.hitToast && after.r.width > 0, JSON.stringify(after));
  shot('toast-over-fullscreen');
}

// ---------- 10: theme ----------
function rgb(s) {
  const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/.exec(s);
  return m ? [m[1], m[2], m[3]].map(Number) : null;
}
function contrast(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const look = () =>
  ev(`
    const root = $('#ed-main'); const cs = getComputedStyle(root);
    const text = getComputedStyle($('[data-rte-content] p'));
    return { scheme: cs.colorScheme, bg: cs.backgroundColor, fg: text.color, border: cs.borderTopColor, page: getComputedStyle(document.body).backgroundColor };`);

function checkTheme() {
  page('main');
  const seen = {};
  for (const mode of ['light', 'dark']) {
    ab(['set', 'media', mode]);
    ev(`$('[data-theme-btn=""]').click(); await settle();`);
    seen[`system-${mode}`] = look();
    shot(`theme-system-${mode}`);
  }
  ab(['set', 'media', 'light']);
  for (const t of ['light', 'dark']) {
    ev(`$('[data-theme-btn=${t}]').click(); await settle();`);
    seen[t] = look();
    shot(`theme-${t}`);
  }
  for (const [k, v] of Object.entries(seen)) {
    const bg = rgb(v.bg);
    const fg = rgb(v.fg);
    const ratio = bg && fg ? contrast(bg, fg) : 0;
    ok(`10 ${k}: the root paints its own background and its text reads at >= 4.5:1`, !!bg && v.bg !== 'rgba(0, 0, 0, 0)' && ratio >= 4.5, `${JSON.stringify(v)} ratio ${ratio.toFixed(2)}`);
  }
  ok('10 light and dark differ in color-scheme and background', seen.light.scheme !== seen.dark.scheme && seen.light.bg !== seen.dark.bg, JSON.stringify({ l: seen.light, d: seen.dark }));
  ok('10 the system setting follows prefers-color-scheme in both directions', seen['system-light'].bg === seen.light.bg && seen['system-dark'].bg === seen.dark.bg, JSON.stringify(seen));
  control('10 the toggle really changes the page (the page background follows it)', seen.light.page !== seen.dark.page, JSON.stringify({ l: seen.light.page, d: seen.dark.page }));

  // The override beats a page that disagrees: page light, editor forced dark, and the popover inherits it.
  page('main');
  ab(['set', 'media', 'light']);
  ev(`$('#ed-main').dataset.rteTheme = 'dark'; __fixture.select.text('main', 'link'); await settle();`);
  const f = ev(`
    const root = getComputedStyle($('#ed-main')); const b = $('[data-rte-slot=bubble]'); const bs = getComputedStyle(b);
    return { open: open(b), root: root.backgroundColor, scheme: root.colorScheme, page: getComputedStyle(document.body).backgroundColor, bubble: bs.backgroundColor, bubbleFg: bs.color };`);
  const rb = rgb(f.bubble);
  const rf = rgb(f.bubbleFg);
  ok('10 a root forced dark on a light page: root and popover are dark', f.open && f.scheme === 'dark' && f.root !== f.page && f.bubble === f.root && !!rb && !!rf && contrast(rb, rf) >= 4.5, JSON.stringify(f));
  shot('theme-forced-dark-on-light-page');
}

async function cdpConnect() {
  const url = ab(['get', 'cdp-url']);
  const ws = new WebSocket(url.split('\n').at(-1).trim());
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('cdp websocket failed'));
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((res) => {
      const i = ++id;
      pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params, ...(sessionId && { sessionId }) }));
    });
  return { send, close: () => ws.close() };
}

async function checkForcedColors() {
  page('main');
  cdp = await cdpConnect();
  const { result } = await cdp.send('Target.getTargets');
  const target = result.targetInfos.find((t) => t.type === 'page' && t.url.startsWith(base));
  const attach = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const sessionId = attach.result.sessionId;
  const measure = () =>
    ev(`
      const sepEl = $('#ed-main [data-rte-slot=separator]'); const sep = getComputedStyle(sepEl);
      const tb = getComputedStyle($('#ed-main [data-rte-slot=toolbar]'));
      const b = $('[data-rte-slot=bubble]'); const bs = getComputedStyle(b);
      return { forced: matchMedia('(forced-colors: active)').matches, bubbleOpen: open(b),
        sep: { style: sep.borderInlineStartStyle, width: sep.borderInlineStartWidth, color: sep.borderInlineStartColor },
        toolbar: { style: tb.borderBlockEndStyle, width: tb.borderBlockEndWidth },
        bubble: { style: bs.borderTopStyle, width: bs.borderTopWidth, shadow: bs.boxShadow, color: bs.borderTopColor } };`);
  ev(`__fixture.select.text('main', 'link'); await frames(3);`);
  const normal = measure();
  control('10 forced colors is off before the emulation (and the popover has its shadow)', !normal.forced && normal.bubble.shadow !== 'none', JSON.stringify(normal));
  shot('forced-colors-off');
  const set = await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] }, sessionId);
  ok('10 Emulation.setEmulatedMedia forced-colors accepted', !set.error, JSON.stringify(set.error));
  ev('await frames(3);');
  const forced = measure();
  ok('10 matchMedia(forced-colors: active) is true', forced.forced, JSON.stringify(forced));
  ok('10 forced: toolbar separators keep a visible border', forced.sep.style !== 'none' && parseFloat(forced.sep.width) > 0, JSON.stringify(forced.sep));
  ok('10 forced: the toolbar keeps its border', forced.toolbar.style !== 'none' && parseFloat(forced.toolbar.width) > 0, JSON.stringify(forced.toolbar));
  ok('10 forced: the popover keeps a visible border', forced.bubbleOpen && forced.bubble.style !== 'none' && parseFloat(forced.bubble.width) > 0, JSON.stringify(forced.bubble));
  control('10 forced: the emulation took effect (the shadow, which forced colors removes, is gone)', forced.bubble.shadow === 'none', JSON.stringify(forced.bubble));
  const shotPath = shot('forced-colors-on');
  note(`info forced-colors screenshot for the manual review (PLAN 9): ${shotPath}`);
  // Pressed state and link popover under forced colors, for the same review.
  // The button colors transition for 0.12s, so the computed style is only final after that.
  ev(`$('#ed-main [data-rte-item=bold]').click(); await new Promise((r) => setTimeout(r, 400));`);
  const pressed = ev(`const look = (n) => { const b = $('#ed-main [data-rte-item=' + n + ']'); const s = getComputedStyle(b); return { pressed: b.getAttribute('aria-pressed'), bg: s.backgroundColor, border: s.borderTopColor, fg: s.color }; };
    return { on: look('bold'), off: look('italic') };`);
  ok('10 forced: a pressed toggle is drawn in system colors an unpressed one is not', pressed.on.pressed === 'true' && pressed.off.pressed === 'false' && pressed.on.bg !== pressed.off.bg && pressed.on.fg !== pressed.off.fg, JSON.stringify(pressed));
  click('#ed-main [data-rte-item=link]');
  shot('forced-colors-link-popover');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'none' }] }, sessionId);
  ev('await frames(3);');
  control('10 the emulation can be switched off again', !measure().forced);
  cdp.close();
  cdp = null;
}

// ---------- 11: no injected style ----------
function checkStyles() {
  const results = [];
  for (const view of ['main', 'dialog', 'nested', 'edge', 'native']) {
    page(view);
    // Open every overlay the view has, so a style injected lazily by a menu or popover would show.
    ev(`
      const keys = Object.keys(__fixture.editors);
      for (const k of keys) { __fixture.select.text(k, k === 'tl' ? 'Top' : k === 'br' ? 'Bottom' : k === 'nested' ? 'Line' : 'link'); }
      await frames(3);`);
    const r = ev(`
      const styles = $$('style');
      return { view: ${JSON.stringify(view)}, before: __fixture.stylesBefore, after: __fixture.stylesAfter, now: styles.length,
        pm: styles.filter((s) => /ProseMirror|tiptap/i.test(s.textContent)).length, adopted: document.adoptedStyleSheets.length,
        ownOnly: styles.length === 1 && styles[0].textContent.includes('#toast'), links: $$('link[rel=stylesheet]').length };`);
    results.push(r);
  }
  for (const r of results) {
    ok(`11 ${r.view}: no <style> added by mounting or by opening overlays (page's own only), none mentions ProseMirror`, r.before === r.after && r.now === r.before && r.ownOnly && r.pm === 0 && r.adopted === 0, JSON.stringify(r));
  }
  ok('11 the package CSS arrives as a linked stylesheet', results.every((r) => r.links >= 1), JSON.stringify(results.map((r) => r.links)));
  const c = ev(`const n = $$('style').length; const s = document.createElement('style'); s.textContent = '.x{}'; document.head.append(s); const m = $$('style').length; s.remove(); return { n, m };`);
  control('11 the counter sees an appended <style>', c.m === c.n + 1, JSON.stringify(c));
}

// ---------- 12: drop coordinates ----------
const dropOver = (selector, sel) => `
  const r = await fetch('/a.png'); const blob = await r.blob();
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'a.png', { type: 'image/png' }));
  const content = $('#ed-main [data-rte-content]');
  const block = ${selector};
  const b = block.getBoundingClientRect();
  const x = b.left + 30, y = b.top + b.height / 2;
  const target = document.elementFromPoint(x, y);
  const handled = !target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  await frames(3);
  const ph = $('#ed-main [data-rte-slot=upload]');
  const lastP = [...content.children].filter((c) => c.localName === 'p').at(-1);
  const h2 = $('h2', content);
  const table = $('table', content);
  const rel = (a, bb) => (a === bb ? 'same' : a.contains(bb) ? 'contains' : a.compareDocumentPosition(bb) & 4 ? 'after' : 'before');
  return { handled, hit: target.localName, placeholder: !!ph, uploads: __fixture.log.uploads.map((u) => u.name),
    phVsLast: ph && lastP ? rel(lastP, ph) : null, phVsH2: ph ? rel(h2, ph) : null, phVsTable: ph ? rel(table, ph) : null,
    selFrom: __fixture.editors.main.editor.state.selection.from, lastText: lastP.textContent };`;

function checkDrop() {
  page('main');
  ev(`__fixture.select.start('main');`);
  const last = ev(dropOver(`[...content.children].filter((c) => c.localName === 'p').at(-1)`));
  ok('12 a file drop over the last paragraph is accepted and starts an upload', last.handled && last.placeholder && last.uploads[0] === 'a.png', JSON.stringify(last));
  ok('12 the placeholder sits at the drop point (inside or after the last paragraph, after the table), not at the selection', ['contains', 'after'].includes(last.phVsLast) && last.phVsTable === 'after' && last.phVsH2 === 'after', JSON.stringify(last));
  const settled = ev(`
    __fixture.log.uploads[0].done('/b.png'); await frames(4);
    const content = $('#ed-main [data-rte-content]');
    const img = $('img[src="/b.png"]', content); const lastP = [...content.children].filter((c) => c.localName === 'p').at(-1);
    const table = $('table', content);
    return { inserted: __fixture.log.inserted, found: !!img, afterTable: !!img && !!(table.compareDocumentPosition(img) & 4),
      inLastOrAfter: !!img && (lastP.contains(img) || !!(lastP.compareDocumentPosition(img) & 4)), placeholder: !!$('#ed-main [data-rte-slot=upload]') };`);
  ok('12 the finished upload is inserted where it was dropped', settled.found && settled.afterTable && settled.inLastOrAfter && !settled.placeholder && settled.inserted.includes('/b.png'), JSON.stringify(settled));

  // Control: the same selection, a different drop point, a different result.
  page('main');
  ev(`__fixture.select.start('main');`);
  const head = ev(dropOver(`$('h2', content)`));
  ok('12 control setup: a drop over the heading is accepted', head.handled && head.placeholder, JSON.stringify(head));
  control('12 dropping over the heading puts the placeholder before the table, so the coordinates, not the selection, decide', ['contains', 'before'].includes(head.phVsH2) && head.phVsTable === 'before' && head.phVsLast === 'before', JSON.stringify(head));
}

// ---------- run ----------
try {
  await setup();
  note(`info build ok; serving ${base}; logs and screenshots in ${out}`);
  const steps = [checkTabStops, checkArrows, checkNativeFocusgroup, checkAltF10, checkEscapeOrder, checkFocusLeavesFullscreen, checkDialog, checkEdges, checkNested, checkToast, checkTheme, checkForcedColors, checkStyles, checkDrop];
  for (const step of steps) {
    try {
      await step();
    } catch (err) {
      failures.push(`${step.name} threw`);
      note(`FAIL ${step.name} threw :: ${err.message}`);
    }
  }
  const errs = ab(['errors'], { allowFail: true });
  writeFileSync(join(out, 'page-errors.txt'), errs);
  note(`info page errors: ${errs ? errs.split('\n').length : 0} line(s) in ${join(out, 'page-errors.txt')}`);
} catch (err) {
  failures.push('setup');
  note(`FAIL setup :: ${err.message}`);
} finally {
  cleanup();
}
note(failures.length ? `\n${failures.length} failure(s): ${failures.join('; ')}` : '\nall m2 browser checks passed');
if (outArg || keep) note(`out: ${out}`);
process.exit(failures.length ? 1 : 0);
