import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  // Read VITE_* values from .env files (see .env.example). loadEnv is needed
  // because Vite only puts VITE_* values into import.meta.env for browser
  // code, not into this config.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    // Deep links are the canonical app URL: the dev server must answer them
    // with index.html, exactly like the Pages rewrite in public/_redirects.
    appType: 'spa',
    plugins: [
      react(),
      tailwindcss(),
      {
        // Dev-only parity with the Pages rule in public/_redirects: without
        // it the SPA fallback would answer /oauth/callback with the app
        // shell, and a developer would never see the OAuth bridge locally.
        name: 'oauth-callback-dev-route',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            const url = req.url || '';
            const match = /^\/oauth\/callback\/?(\?.*)?$/.exec(url);
            if (match) req.url = `/oauth/callback/index.html${match[1] || ''}`;
            next();
          });
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['manifest.json', 'icons/icon.svg'],
        // One manifest only: public/manifest.json. The plugin's own generator
        // would emit a second copy at /manifest.webmanifest while index.html
        // links /manifest.json — two sources of truth for the install prompt.
        manifest: false,
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          // The app shell works offline; /api/* always goes to the network,
          // because notes are private and must never be cached in the SW.
          navigateFallback: '/index.html',
          // The OAuth bridge must reach its own static page even when the
          // PWA is installed: the SPA shell would swallow the redirect.
          navigateFallbackDenylist: [/^\/api\//, /^\/oauth\//],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              // Google Fonts: served from cache after the first visit,
              // refreshed quietly in the background.
              urlPattern: /^https:\/\/(fonts\.googleapis|fonts\.gstatic)\.com\//,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts',
                expiration: {maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              // Icons and images from the app's own bundle.
              urlPattern: /\.(?:png|jpg|jpeg|svg|ico|webp)$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'static-images',
                expiration: {maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30},
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // Dev only: /api goes to the local Notes Worker (`npm run worker:dev`).
      // The browser keeps calling same-origin /api, just like production.
      // The target is a server-side setting, so 127.0.0.1 never reaches the
      // browser.
      proxy: {
        '/api': {
          target: env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8787',
          changeOrigin: false,
        },
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
