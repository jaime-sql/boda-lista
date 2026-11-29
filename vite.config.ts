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
      includeAssets: [
        'favicon.ico',
        'favicon.svg',
        'favicon-16.png',
        'favicon-32.png',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
      ],
      disable: process.env.VITEST === 'true',
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/__/, /^\/assets\//, /^\/sw\.js$/, /^\/registerSW\.js$/, /^\/workbox-/, /\/version\.json/],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2,json,webmanifest}'],
        globIgnores: [
          '**/version.json',
          'favicon.ico',
          'favicon.svg',
          'favicon-16.png',
          'favicon-32.png',
          'apple-touch-icon.png',
          'icon-192.png',
          'icon-512.png',
        ],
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
