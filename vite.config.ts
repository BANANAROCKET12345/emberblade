import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite';

/**
 * The 3D stage needs the renderer chunks and the hero's model files. Left alone the browser only
 * learns of them after the entry script has arrived and run; naming them in the page starts every
 * download with the first response. They are marked low priority, so the menu's own files (entry
 * script, styles, fonts) keep the front of the queue: the menu shows without the stage.
 */
function preloadTitleFiles(): Plugin {
  return {
    name: 'preload-title-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const tags: HtmlTagDescriptor[] = [];
        for (const file of Object.values(ctx.bundle ?? {})) {
          if (file.type === 'chunk' && ['three', 'three-addons', 'renderer3d'].includes(file.name)) {
            tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, fetchpriority: 'low', href: `./${file.fileName}` }, injectTo: 'head' });
          }
          if (file.type === 'asset' && /ember-(serif|num)-.*\.woff2$/.test(file.fileName)) {
            tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `./${file.fileName}` }, injectTo: 'head' });
          }
        }
        for (const name of ['manifest.json', 'hero.glb', 'humanoid-anims.glb']) {
          tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'fetch', crossorigin: true, fetchpriority: 'low', href: `./models/${name}` }, injectTo: 'head' });
        }
        return tags;
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'singlefile' ? [] : [preloadTitleFiles()],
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
