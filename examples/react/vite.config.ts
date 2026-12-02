import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { mockUpload } from './server/mock-upload.ts';

export default defineConfig({
  plugins: [react(), mockUpload()],
  // The editor and ProseMirror make one bundle of about 750 kB; a demo does not split it.
  build: { chunkSizeWarningLimit: 900 },
  // Uploads are written under .uploads; they are not source files, so they must not trigger a reload.
  server: { watch: { ignored: ['**/.uploads/**'] } },
});
