import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

const iconLinks = [
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
  '<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">',
  '<link rel="icon" href="/favicon-16.png" type="image/png" sizes="16x16">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">',
];

const iconFiles = [
  'favicon.svg',
  'favicon-16.png',
  'favicon-32.png',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
];

describe('favicon', () => {
  it('references /favicon.svg in index.html and ships the icon files', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    for (const link of iconLinks) expect(html).toContain(link);
    expect(html).toContain('<meta name="theme-color" content="#A3442A"');
    for (const file of iconFiles) expect(existsSync(join(root, 'public', file)), file).toBe(true);
  });

  it('lists the maskable icons and precaches them', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8')) as {
      theme_color: string;
      background_color: string;
      icons: { src: string; sizes: string; type: string; purpose: string }[];
    };
    expect(manifest.theme_color).toBe('#A3442A');
    expect(manifest.background_color).toBe('#FBF5EC');
    expect(manifest.icons).toEqual([
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any maskable',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any maskable',
      },
    ]);

    const vite = readFileSync(join(root, 'vite.config.ts'), 'utf8');
    expect(vite).toContain("globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2,json,webmanifest}']");
    for (const file of iconFiles) expect(vite).toContain(`'${file}'`);
  });
});
