import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Rewrite = { regex?: string; source?: string; destination?: string };
type HeaderRule = { regex?: string; source?: string; headers?: { key: string; value: string }[] };

const hosting = JSON.parse(readFileSync(join(process.cwd(), 'firebase.json'), 'utf8')) as {
  hosting: { rewrites: Rewrite[]; headers?: HeaderRule[] };
};

const pattern = hosting.hosting.rewrites.find((rewrite) => rewrite.destination === '/index.html')?.regex ?? '';

describe('hosting SPA rewrite', () => {
  it('is an RE2 pattern with no lookaround', () => {
    expect(pattern.length).toBeGreaterThan(0);
    expect(pattern).not.toMatch(/\(\?<?[=!]/);
  });

  it('sends app routes to the shell and leaves hashed assets alone', () => {
    const rewrite = new RegExp(pattern);
    for (const path of ['/', '/admin', '/rsvp', '/assets-like']) {
      expect(rewrite.test(path), path).toBe(true);
    }
    expect(rewrite.test('/assets/x.js')).toBe(false);
  });

  it('caches hashed assets and does not mark a missing asset immutable', () => {
    const headers = hosting.hosting.headers ?? [];
    const immutable = headers.find((rule) => rule.headers?.some((header) => header.value.includes('immutable')));
    const pattern = immutable?.regex ?? '';
    expect(pattern).not.toMatch(/\(\?<?[=!]/);
    const hashed = new RegExp(pattern);
    expect(hashed.test('/assets/index-Dau_i-TD.js')).toBe(true);
    expect(hashed.test('/assets/figtree-normal-latin-D_ZTVpCC.woff2')).toBe(true);
    expect(hashed.test('/assets/x.js')).toBe(false);
    expect(hashed.test('/assets/missing.js')).toBe(false);
  });
});
