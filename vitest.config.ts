import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const resolve = {
  alias: {
    '@theranzanydv/rte-kit/renderer': fileURLToPath(new URL('./src/renderer/index.ts', import.meta.url)),
  },
};

export default defineConfig({
  resolve,
  test: {
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['test/node/**/*.test.ts'] } },
      { extends: true, test: { name: 'jsdom', environment: 'jsdom', include: ['test/jsdom/**/*.test.ts'] } },
    ],
  },
});
