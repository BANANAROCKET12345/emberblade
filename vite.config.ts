import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    // The standalone page carries its fonts inside the stylesheet
    ...(mode === 'singlefile' && { assetsInlineLimit: 1_000_000 }),
    target: 'es2022',
    // The renderer chunk is mostly Three.js and is loaded separately on purpose
    chunkSizeWarningLimit: 800,
    rollupOptions: { output: { inlineDynamicImports: mode === 'singlefile' } },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
}));
