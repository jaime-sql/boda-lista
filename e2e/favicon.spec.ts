import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const iconFiles = [
  'favicon.ico',
  'favicon.svg',
  'favicon-16.png',
  'favicon-32.png',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
];

test('built index.html references /favicon.svg and the icon files are in the build', async ({ request }) => {
  const dist = join(process.cwd(), 'dist');
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  expect(html).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">');
  expect(html).toContain('<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">');
  expect(html).toContain('<link rel="icon" href="/favicon-16.png" type="image/png" sizes="16x16">');
  expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">');

  for (const file of [...iconFiles, 'manifest.webmanifest']) {
    expect(existsSync(join(dist, file)), file).toBe(true);
  }

  const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
  for (const file of [...iconFiles, 'manifest.webmanifest']) {
    expect(sw, file).toContain(file);
  }

  const svg = await request.get('/favicon.svg');
  expect(svg.status()).toBe(200);
  expect(svg.headers()['content-type'] ?? '').toContain('image/svg+xml');

  const png = await request.get('/favicon-32.png');
  expect(png.status()).toBe(200);
  expect(png.headers()['content-type'] ?? '').toContain('image/png');

  const manifestResponse = await request.get('/manifest.webmanifest');
  expect(manifestResponse.status()).toBe(200);
  expect(manifestResponse.headers()['content-type'] ?? '').toContain('application/manifest+json');
  const manifest = (await manifestResponse.json()) as { icons: { src: string; purpose: string }[] };
  expect(manifest.icons).toEqual([
    expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', purpose: 'any' }),
    expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', purpose: 'maskable' }),
    expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', purpose: 'any' }),
    expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', purpose: 'maskable' }),
  ]);

  const ico = await request.get('/favicon.ico');
  expect(ico.status()).toBe(200);
  expect(ico.headers()['content-type'] ?? '').toContain('image/x-icon');
});
