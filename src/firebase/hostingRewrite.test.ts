import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Rewrite = { regex?: string; source?: string; destination?: string };
type HeaderRule = { regex?: string; source?: string; headers?: { key: string; value: string }[] };

const hosting = JSON.parse(readFileSync(join(process.cwd(), 'firebase.json'), 'utf8')) as {
  hosting: { rewrites: Rewrite[]; headers?: HeaderRule[] };
};

describe('hosting SPA rewrite', () => {
  it('rewrites app routes and leaves assets and version.json alone', () => {
    const sources = hosting.hosting.rewrites.map((rewrite) => rewrite.source);
    expect(sources).toEqual(expect.arrayContaining(['/', '/admin', '/rsvp']));
    expect(JSON.stringify(hosting.hosting.rewrites)).not.toMatch(/\(\?<?[=!]/);
    expect(sources.some((source) => source?.includes('assets'))).toBe(false);
    expect(sources).not.toContain('/version.json');
    expect(sources).not.toContain('**');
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
