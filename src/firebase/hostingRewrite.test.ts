import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Rewrite = { regex?: string; source?: string; destination?: string };

const hosting = JSON.parse(readFileSync(join(process.cwd(), 'firebase.json'), 'utf8')) as {
  hosting: { rewrites: Rewrite[] };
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
});
