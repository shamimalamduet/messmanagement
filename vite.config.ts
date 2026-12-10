import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'portal-icon.svg',
          'portal-apple-touch-icon.png',
          'portal-192x192.png',
          'portal-512x512.png',
          'portal-maskable-512x512.png',
          'border-manifest.webmanifest',
          'portal-sw.js',
          'sw-notifications.js',
        ],
        manifest: {
          id: '/',
          name: 'মেসখাতা — ম্যানেজার অ্যাপ',
          short_name: 'মেসখাতা',
          description: 'বাংলা মেস ও দৈনিক মিল ম্যানেজমেন্ট, বাজার খরচ, মাসিক হিসাব এবং রিপোর্ট শেয়ারিং অ্যাপ্লিকেশন।',
          theme_color: '#0f766e',
          background_color: '#f6f8fb',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          lang: 'bn',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: null,
          importScripts: ['/sw-notifications.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,webmanifest}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Ensure /border (without trailing slash) redirects to /border/ in dev & preview
      // so browsers always load border/index.html + /border-manifest.webmanifest.
      {
        name: 'border-trailing-slash-redirect',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url || '';
            const qIndex = rawUrl.indexOf('?');
            const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
            const query = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
            if (pathname === '/border') {
              res.statusCode = 302;
              res.setHeader('Location', `/border/${query}`);
              res.end();
              return;
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url || '';
            const qIndex = rawUrl.indexOf('?');
            const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
            const query = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
            if (pathname === '/border') {
              res.statusCode = 302;
              res.setHeader('Location', `/border/${query}`);
              res.end();
              return;
            }
            next();
          });
        },
      },
      // Keep /border/index.html bound strictly to /border-manifest.webmanifest and /portal-sw.js
      // so Manager App (/) and Border Entry Portal (/border/) remain two completely separate PWAs / APKs.
      {
        name: 'border-portal-manifest-override',
        enforce: 'post',
        transformIndexHtml: {
          order: 'post',
          handler(html: string, ctx: { path?: string; filename?: string }) {
            const target = `${ctx.path || ''} ${ctx.filename || ''}`.replace(/\\/g, '/').toLowerCase();
            if (!target.includes('/border')) {
              return html;
            }
            let cleaned = html.replace(
              /<link\s+[^>]*href=["']\/manifest\.webmanifest["'][^>]*>\s*/gi,
              ''
            );
            cleaned = cleaned.replace(
              /<script\s+[^>]*id=["']vite-plugin-pwa:register(?:-dev)?-sw["'][^>]*>[\s\S]*?<\/script>\s*/gi,
              ''
            );
            if (cleaned.includes('/border-manifest.webmanifest')) {
              return cleaned;
            }
            return cleaned.replace(
              /<\/head>/i,
              '    <link rel="manifest" href="/border-manifest.webmanifest" />\n  </head>'
            );
          },
        },
      },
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
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          border: path.resolve(__dirname, 'border/index.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
