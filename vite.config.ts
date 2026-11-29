import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vite';

const FIREBASE_OR_GOOGLE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:googleapis|google|gstatic|firebaseio|firebaseapp|cloudfunctions)\.(?:com|net)\//i;

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: false,
      disable: process.env.VITEST === 'true',
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/__/, /^\/assets\//, /^\/sw\.js$/, /^\/registerSW\.js$/, /^\/workbox-/, /\/version\.json/],
        globPatterns: ['**/*.{js,css,html,svg,ico,woff,woff2,json,webmanifest}'],
        globIgnores: ['**/version.json'],
        runtimeCaching: [
          {
            urlPattern: FIREBASE_OR_GOOGLE,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }: { url: URL }) => url.pathname === '/version.json',
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  appType: 'spa',
});
