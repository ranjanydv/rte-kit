import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// Exact patterns, so '/renderer' does not fall into the bare package alias.
const resolve = {
  alias: [
    { find: /^@theranzanydv\/rte-kit$/, replacement: src('./src/index.ts') },
    { find: /^@theranzanydv\/rte-kit\/html$/, replacement: src('./src/html/index.ts') },
    { find: /^@theranzanydv\/rte-kit\/upload$/, replacement: src('./src/upload/index.ts') },
    { find: /^@theranzanydv\/rte-kit\/renderer$/, replacement: src('./src/renderer/index.ts') },
  ],
};

export default defineConfig({
  resolve,
  test: {
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['test/node/**/*.test.ts'] } },
      {
        extends: true,
        test: { name: 'jsdom', environment: 'jsdom', include: ['test/jsdom/**/*.test.ts'], setupFiles: ['test/helpers/dom-stubs.ts'] },
      },
    ],
  },
});
