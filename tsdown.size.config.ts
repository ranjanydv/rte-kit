import { defineConfig } from 'tsdown';
import base from './tsdown.config.ts';

// Minified build used only to measure gzip size.
export default defineConfig({ ...base, dts: false, minify: true, outDir: '.size' });
