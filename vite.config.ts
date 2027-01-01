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
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output:
        mode === 'singlefile'
          ? { inlineDynamicImports: true }
          : {
              // Three.js changes far less often than the game, so returning players keep it cached
              manualChunks: (id) =>
                !id.includes('node_modules/three') ? undefined : id.includes('/examples/jsm/') ? 'three-addons' : 'three',
            },
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
}));
