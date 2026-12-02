import { defineConfig } from 'tsdown';

// Peers and the package's own name stay external, so /renderer/react shares /renderer instead of copying it.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'html/index': 'src/html/index.ts',
    'upload/index': 'src/upload/index.ts',
    'renderer/index': 'src/renderer/index.ts',
    'renderer-react/index': 'src/renderer-react/index.ts',
    'react/index': 'src/react/index.ts',
    'compress/index': 'src/compress/index.ts',
  },
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  clean: true,
  // Only /react is a client module; check-dist rejects the directive anywhere else.
  banner: ({ fileName }) => (fileName === 'react/index.js' ? '"use client";' : undefined),
  copy: [{ from: 'src/styles/styles.css' }],
  deps: { neverBundle: [/^@theranzanydv\/rte-kit(?:\/|$)/, 'react', 'react-dom'] },
});
