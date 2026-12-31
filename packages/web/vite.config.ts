import { criticalPwaAssets } from './src/performance/pwaCachePolicy.js';
import { cosmeticsRuntimeCache } from './src/performance/cosmeticsRuntimeCache.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

let criticalAssets = new Set<string>();
const cosmeticArtworkVersions = JSON.parse(readFileSync(new URL('./src/app/cosmetic-artwork-versions.json', import.meta.url), 'utf8')) as Record<string, string>;
const releaseNotes = JSON.parse(readFileSync(new URL('./release-notes.json', import.meta.url), 'utf8')) as { items: string[] };
if (!Array.isArray(releaseNotes.items) || !releaseNotes.items.length || releaseNotes.items.some(item => typeof item !== 'string' || !item.trim())) {
  throw new Error('release-notes.json must contain non-empty release notes');
}
const notesJson = JSON.stringify({ items: releaseNotes.items });
const notesWorker = `release-notes-${createHash('sha256').update(notesJson).digest('hex').slice(0, 16)}.js`;

export default defineConfig({
  define: { 'import.meta.env.VITE_BAR_MAP_ENABLED': JSON.stringify(true), 'import.meta.env.VITE_PAGE_INTRODUCTIONS_ENABLED': JSON.stringify(process.env.HOCKEY_DEPLOY_TARGET === 'development'), 'import.meta.env.VITE_TRAINING_EXERCISES_ENABLED': JSON.stringify(process.env.HOCKEY_DEPLOY_TARGET === 'development'), 'import.meta.env.VITE_CHALLENGES_ENABLED': JSON.stringify(process.env.HOCKEY_DEPLOY_TARGET === 'development') },
  plugins: [
    react(),
    {
      name: 'hockey-non-blocking-startup-css',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          if (!html.includes('name="hockey-startup-css" content="non-blocking"')) return html;
          return html
            .replace(/\s*<meta name="hockey-startup-css" content="non-blocking" \/>/, '')
            .replace(
              /<link rel="stylesheet" crossorigin href="([^"]+\.css)">/,
              `<link id="hockey-app-styles" rel="stylesheet" crossorigin href="$1" media="print">`,
            );
        },
      },
    },
    {
      name: 'hockey-exclude-local-artwork',
      writeBundle(options) {
        const output = options.dir ?? 'dist';
        rmSync(resolve(output, 'previews'), {recursive: true, force: true});
        const prune = (directory: string): void => {
          for (const entry of readdirSync(resolve(output, directory), {withFileTypes: true})) {
            const relative = `${directory}/${entry.name}`;
            if (entry.isDirectory()) prune(relative);
            else if (!cosmeticArtworkVersions[`/${relative}`]) rmSync(resolve(output, relative));
          }
        };
        prune('locker-room');
        prune('shop/cosmetics');
        // Keep source artwork in the repository; ship the WebP runtime copy only.
        for (const directory of ['caretaker', 'bar/novice-furniture-v1']) {
          const artwork = resolve(output, directory);
          if (!existsSync(artwork)) continue;
          for (const entry of readdirSync(artwork)) {
            if (entry.endsWith('.png') && existsSync(resolve(artwork, entry.replace(/\.png$/, '.webp'))))
              rmSync(resolve(artwork, entry));
          }
        }
      },
    },
    { name: 'hockey-critical-pwa', generateBundle(_options, bundle) { criticalAssets = criticalPwaAssets(bundle); } },
    {
      name: 'hockey-release-notes',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: notesWorker,
          source: `self.addEventListener('message', event => {
  if (event.data?.type === 'HOCKEY_RELEASE_NOTES' && event.ports[0]) {
    event.ports[0].postMessage(${notesJson});
  }
});`,
        });
      },
    },
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'icons/icon-512.png',
        'icons/app-logo.webp',
        'icons/icon-192.png',
        'icons/apple-touch-icon.png',
        'icons/notification-badge.png',
        'push-sw.js',
      ],
      manifest: {
        name: 'Ультимейт Хоккей',
        short_name: 'Ультиматум',
        description: 'Хоккейная игра в стиле OVI Universe',
        theme_color: '#08182b',
        background_color: '#08182b',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Only the standalone landing release should activate without an in-game prompt.
        skipWaiting: notesWorker === 'release-notes-955f65591f354e0b.js',
        navigateFallbackDenylist: [/^\/landing(?:[/?]|$)/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        importScripts: ['/push-sw.js', `/${notesWorker}`],
        globPatterns: ['**/*.{js,css,html,ico,woff2,webmanifest}'],
        globIgnores: ['**/icons/app-logo.png', 'previews/**', 'landing/**'],
        manifestTransforms: [async entries => ({
          manifest: entries.filter(entry => !/\.(js|css)$/.test(entry.url) || criticalAssets.has(entry.url)),
          warnings: [],
        })],
        additionalManifestEntries: [{ url: '/achievements/thumbnails/city-tour.webp?v=20261231', revision: null }],
        runtimeCaching: [
          cosmeticsRuntimeCache,
          {
            urlPattern: ({ url }) => url.origin === self.location.origin &&
              /^\/audio\/(?:rink|bar)\/[a-zA-Z0-9-]+\.mp3$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-audio-v1',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 30, maxAgeSeconds: 86400 * 14 },
            },
          },
          {
            urlPattern: ({ url }) => url.origin === self.location.origin &&
              /^\/bar\/(?:map-v\d+|emotions\/[a-z]+|greetings|novice-furniture-v\d+)\/[\w-]+\.webp$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-bar-scene-v1',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 96, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({ url }) => url.origin === self.location.origin &&
              /^\/apartment\/panel-room-v\d+\.webp$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-apartment-v1',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 3, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({url}) => url.origin === self.location.origin && url.pathname.startsWith('/maps/studio-20261110/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-city-studio-v1',
              cacheableResponse: {statuses: [200]},
              expiration: {maxEntries: 96, maxAgeSeconds: 60 * 60 * 24 * 365},
            },
          },
          {
            // Pixi loads textures with fetch, whose destination is not "image".
            urlPattern: ({ url }) => url.origin === self.location.origin && /^\/(?:caretaker|sprites)\/.+\.webp$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-caretaker-textures-v1',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && /^\/assets\/.+\.(js|css)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-modules',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 180, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: /^\/api\//,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && /^\/bar\/game-thumbnails\/[a-z]+-v[0-9]+\.webp$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-game-thumbnails',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'hockey-images',
              expiration: {
                maxEntries: 500,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  build: {
    outDir: 'dist',
    manifest: true,
    // Production maps would embed source text for the dev-only constructor.
    sourcemap: process.env.VITE_MARKSMANSHIP_CONSTRUCTOR === 'dev-only-enabled',
  },
});
