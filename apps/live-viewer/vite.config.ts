import { defineConfig } from 'vite';
import solidPlugin from 'vite-plugin-solid';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/**
 * In development, serve the repo's maps/ folder at /maps/ with byte ranges
 * (PMTiles needs them), as scripts/serve-aerovane.mjs does in production.
 */
function offlineMapsDevServer(): Plugin {
  const mapsDir = resolve(process.env.AEROVANE_MAPS_DIR || resolve(__dirname, '../../maps'));
  return {
    name: 'aerovane-offline-maps',
    configureServer(server) {
      server.middlewares.use('/maps', (request, response, next) => {
        const file = resolve(mapsDir, `.${decodeURIComponent((request.url || '/').split('?')[0])}`);
        if (!file.startsWith(`${mapsDir}${sep}`) || !existsSync(file) || !statSync(file).isFile()) return next();
        const size = statSync(file).size;
        const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
        let start = 0;
        let end = size - 1;
        if (range) {
          start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1]);
          if (range[1] !== '' && range[2] !== '') end = Math.min(size - 1, Number(range[2]));
          if (start > end) { response.statusCode = 416; response.setHeader('Content-Range', `bytes */${size}`); response.end(); return; }
          response.statusCode = 206;
          response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        }
        response.setHeader('Accept-Ranges', 'bytes');
        response.setHeader('Cache-Control', 'no-cache');
        response.setHeader('Content-Length', String(end - start + 1));
        createReadStream(file, { start, end }).pipe(response);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    offlineMapsDevServer(),
    solidPlugin(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
        type: 'module',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,json,svg,png}'],
        navigateFallback: '/live/index.html',
        runtimeCaching: [
          // OpenFreeMap allows caching what the user viewed. Esri imagery is not
          // cached (its terms do not allow offline use), and offline maps come
          // from /maps/ (served by the local AeroVane server), never this cache.
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\//,
            handler: 'CacheFirst',
            options: { cacheName: 'aerovane-map-openfreemap', expiration: { maxEntries: 2000, maxAgeSeconds: 2592000 } },
          },
        ],
      },
      manifest: {
        name: 'AeroVane Live Viewer',
        short_name: 'AeroVane Live',
        description: 'Real-time MAVLink telemetry visualization',
        theme_color: '#111217',
        background_color: '#111217',
        display: 'standalone',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
    }),
  ],
  base: process.env.GITHUB_ACTIONS ? '/MavDeck/' : '/live/',
  // The map setup is shared with the Log Analyser (apps/shared/maps).
  server: { fs: { allow: ['..', '../../node_modules'] } },
  test: {
    environment: 'happy-dom',
    exclude: ['e2e/**', 'node_modules/**'],
  },
});
