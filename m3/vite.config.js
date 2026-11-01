import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // Local development: the private backend runs on 127.0.0.1:8787 (npm run backend).
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: {
    outDir: 'dist', assetsInlineLimit: 100000000, cssCodeSplit: false, sourcemap: false, modulePreload: false,
    chunkSizeWarningLimit: 2000,
    // One JS file, so the preview can be a single self-contained HTML page.
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
