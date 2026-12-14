import { defineConfig, type Plugin } from 'vite';

const THREE_V = '0.187.0';
const PP_V = '6.39.6';
const FONTS_V = '5.3.1';

/**
 * `vite build --mode artifact` makes a preview build whose libraries and fonts load from
 * jsDelivr instead of being bundled, so the playable preview only ships the game's own code.
 * The normal build (for OpenGame) bundles everything and needs no network.
 */
function cdnLibs(): Plugin {
  const fonts = [
    `im-fell-english@${FONTS_V}/latin-400.css`,
    `im-fell-english@${FONTS_V}/latin-400-italic.css`,
    `cormorant-garamond@${FONTS_V}/latin-400.css`,
    `cormorant-garamond@${FONTS_V}/latin-400-italic.css`,
    `cormorant-garamond@${FONTS_V}/latin-600.css`,
  ];
  return {
    name: 'cdn-libs',
    enforce: 'pre',
    resolveId(id) {
      if (id.startsWith('@fontsource/')) return '\0empty-font';
      return null;
    },
    load(id) {
      return id === '\0empty-font' ? '' : null;
    },
    transformIndexHtml(html) {
      const map = {
        imports: {
          three: `https://cdn.jsdelivr.net/npm/three@${THREE_V}/build/three.module.js`,
          postprocessing: `https://cdn.jsdelivr.net/npm/postprocessing@${PP_V}/build/index.js`,
        },
      };
      const links = fonts.map((f) => `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/${f}" />`).join('\n    ');
      return html.replace('</title>', `</title>\n    <script type="importmap">${JSON.stringify(map)}</script>\n    ${links}`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'artifact' ? [cdnLibs()] : [],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    outDir: mode === 'artifact' ? 'dist-artifact' : 'dist',
    modulePreload: mode === 'artifact' ? { polyfill: false } : undefined,
    rollupOptions: mode === 'artifact' ? { external: ['three', 'postprocessing'] } : {},
  },
  server: { host: true },
  // tools/ holds the long incentive probe; it runs on its own with tools/vitest.probe.config.ts
  test: { include: ['tests/**/*.test.ts'] },
}));
