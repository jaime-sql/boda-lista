import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

describe('songs firestore rules', () => {
  it('allows a dedication create and rejects long or extra fields', async () => {
    const { stdout, stderr } = await execFileAsync(
      'npx',
      [
        '--yes',
        'firebase-tools@13.35.1',
        'emulators:exec',
        '--only',
        'firestore',
        '--project',
        'demo-boda-lista',
        'node tools/rules/song-rules.mjs',
      ],
      { cwd: process.cwd(), timeout: 180_000, env: process.env },
    );
    const output = `${stdout}\n${stderr}`;
    expect(output).toContain('PASS allow dedication fields');
    expect(output).toContain('PASS allow song without dedication');
    expect(output).toContain('PASS deny title too long');
    expect(output).toContain('PASS deny artist too long');
    expect(output).toContain('PASS deny dedicated_to too long');
    expect(output).toContain('PASS deny message too long');
    expect(output).toContain('PASS deny extra field');
    expect(output).not.toContain('FAIL ');
  }, 180_000);
});