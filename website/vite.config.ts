import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    cssTarget: ['chrome123', 'firefox125', 'safari17.5'],
    // Cache the editor engine separately when playground code changes.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'prosemirror', test: /node_modules[\\/]prosemirror-/ }] } },
    },
  },
});
