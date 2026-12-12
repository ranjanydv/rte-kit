import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { preview } from 'vite';

const run = promisify(execFile);
const browser = async (...args) => {
  const result = await run('agent-browser', ['--session', 'rte-website-' + process.pid, ...args], { timeout: 35000 });
  return result.stdout.trim();
};
const click = selector => browser('click', selector);
const button = name => browser('find', 'role', 'button', 'click', '--name', name, '--exact');
const read = async js => JSON.parse(await browser('eval', js));
const fits = async () => assert.equal(await read('document.documentElement.scrollWidth <= innerWidth'), true);
const server = await preview({ base: '/rte-kit/', preview: { host: '127.0.0.1', port: 0 } });

try {
  const url = server.resolvedUrls.local[0];
  await browser('open', url);
  await browser('wait', '.writer [contenteditable=true]');
  await browser('wait', '--fn', 'document.querySelector(".writer img")?.complete');
  assert.equal(await read('document.querySelector(".writer img").naturalWidth'), 1440);
  await fits();

  await click('.writer h2');
  await browser('keyboard', 'inserttext', 'RTE_MARKER');
  await browser('select', '.select-box select', 'legal');
  assert.equal(await read('document.querySelector(".writer").innerText.includes("RTE_MARKER")'), false);
  await browser('select', '.select-box select', 'article');
  for (const view of ['Preview', 'HTML', 'JSON']) {
    await button(view);
    assert.match(await read('document.querySelector(".rendered, pre code").textContent'), /RTE_MARKER/);
  }
  await button('Editor');
  await click('.writer [data-rte-item=image]');
  await browser('upload', '.writer input[type=file]', resolve('public/dolomites.webp'));
  await browser('wait', '.writer img[src^="data:"]');
  await button('JSON');
  assert.equal(await read('document.querySelector("pre code").textContent.includes("base64,…")'), true);
  await browser('eval', 'Object.defineProperty(navigator.clipboard, "writeText", { value: async s => { window.copied = JSON.parse(s) } })');
  await button('Copy JSON');
  assert.equal(await read('window.copied.content.some(n => n.attrs?.src?.startsWith("data:") && n.attrs.src.length > 100)'), true);
  await button('Editor');

  await browser('focus', '.reset');
  await browser('press', 'Enter');
  await browser('wait', 'dialog[open]');
  await browser('press', 'Escape');
  await browser('wait', '--fn', '!document.querySelector("dialog[open]")');
  assert.equal(await read('document.activeElement.matches(".reset")'), true);
  await button('Reset playground');
  await click('.dialog-actions .primary');
  assert.equal(await read('document.querySelector(".writer").innerText.includes("RTE_MARKER")'), false);

  await browser('set', 'viewport', '375', '812');
  await fits();
  await click('nav [href="#docs"]');
  await browser('wait', '.guide');
  await button('Renderer');
  assert.equal(await read('document.querySelector(".guide pre").textContent'), 'npm install @theranzanydv/rte-kit');
  await button('React');
  assert.match(await read('document.querySelector(".guide pre").textContent'), /@tiptap\/core/);
  await fits();

  await click('nav [href="#examples"]');
  await browser('wait', '.demo form');
  await button('Submit locally');
  await browser('wait', '.demo [role=alert]');
  await browser('wait', '--fn', 'document.activeElement.matches(".demo [role=textbox]")');
  await browser('keyboard', 'inserttext', 'Post body');
  await browser('wait', '--fn', 'document.querySelector(".demo [role=textbox]").textContent === "Post body" && !document.querySelector(".demo [role=alert]")');
  await browser('press', 'Control+Enter');
  await browser('wait', '.demo form section');
  assert.equal(await read('document.querySelector(".demo form section").textContent'), 'Post body');
  await button('Live outline');
  assert.equal(await read('document.querySelectorAll(".demo ol li").length'), 3);
  await button('Table editor');
  await browser('wait', '.demo table');
  await fits();
  assert.equal(await browser('errors'), '');
  console.log('Website smoke checks passed');
} finally {
  await browser('close').finally(() => server.close());
}
