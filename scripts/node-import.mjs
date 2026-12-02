// The built package must import in plain Node with no DOM: '.' builds its extensions, '/html' throws only when called,
// '/compress' and '/react' import cleanly.
// Usage: node scripts/node-import.mjs [packageRoot]. A copy needs node_modules next to it for the TipTap peers.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './lib.mjs';

const root = resolve(process.argv[2] ?? REPO);
const url = (f) => JSON.stringify(pathToFileURL(resolve(root, f)).href);
const program = `
const main = await import(${url('dist/index.js')});
main.toExtensions(main.presets.article);
const { htmlToJson } = await import(${url('dist/html/index.js')});
let thrown;
try { htmlToJson('<p>x</p>', main.presets.article); } catch (e) { thrown = e; }
if (!(thrown instanceof TypeError) || !/pass o\\.window/.test(thrown.message)) throw new Error('htmlToJson without a window did not throw its TypeError: ' + thrown);
// /compress and /react touch the DOM only inside calls; React resolves through the node_modules link.
await import(${url('dist/compress/index.js')});
await import(${url('dist/react/index.js')});
console.log('node-import ok: . built its extensions, /html threw a TypeError only when called, /compress and /react imported');
`;
const r = spawnSync(process.execPath, ['--input-type=module', '-e', program], { cwd: root, encoding: 'utf8' });
process.stdout.write(r.stdout);
process.stderr.write(r.stderr);
if (r.status !== 0) {
  console.error(`node-import FAIL (exit ${r.status})`);
  process.exit(1);
}
