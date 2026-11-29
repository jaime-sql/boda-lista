import { describe, expect, it, vi } from 'vitest';
import type { AskResult } from '../../ai/types';
import { extractSong, extractSongs } from './extract';

const valid = {
  title: 'Perfect',
  artist: 'Ed Sheeran',
  energy: 'slow',
  ambiguous: false,
  confidence: 0.88,
};

function result(text: string, route: AskResult['route']): AskResult {
  return {
    text,
    route,
    fallbackReason: route === 'cloud' ? 'no_threshold' : 'offline_no_threshold',
    latencyMs: 8,
    inputChars: 42,
    outputChars: text.length,
    model: route === 'cloud' ? 'gemini-3.5-flash-lite' : 'gemini-nano',
  };
}

describe('extractSong', () => {
  it('returns the parsed song on the first call when JSON is valid', async () => {
    const askImpl = vi.fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>(
      async () => result(JSON.stringify(valid), 'device'),
    );
    const attempt = await extractSong('  Para el vals pedimos Perfect de Ed Sheeran ', 'es', askImpl);
    expect(askImpl).toHaveBeenCalledOnce();
    expect(askImpl.mock.calls[0]?.[2]).toBe(false);
    expect(attempt.retried).toBe(false);
    expect(attempt.extraction).toEqual(valid);
  });

  it('retries once forcing cloud when the first output fails schema validation', async () => {
    const askImpl = vi
      .fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>()
      .mockResolvedValueOnce(result('not json', 'device'))
      .mockResolvedValueOnce(result(JSON.stringify(valid), 'cloud'));
    const attempt = await extractSong('Perfect by Ed Sheeran', 'en', askImpl);
    expect(askImpl).toHaveBeenCalledTimes(2);
    expect(askImpl.mock.calls[1]?.[2]).toBe(true);
    expect(attempt.retried).toBe(true);
    expect(attempt.extraction).toEqual(valid);
    expect(attempt.result.route).toBe('cloud');
  });

  it('reads "Title - Artist" from the guest text and does not call the model', async () => {
    const askImpl = vi.fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>();
    const first = await extractSong('QA Song 1 - Artist A', 'es', askImpl);
    const second = await extractSong('QA Song 2 - Artist B', 'es', askImpl);
    expect(askImpl).not.toHaveBeenCalled();
    expect(first.deterministic).toBe(true);
    expect(first.extraction).toMatchObject({ title: 'QA Song 1', artist: 'Artist A', ambiguous: false });
    expect(second.extraction).toMatchObject({ title: 'QA Song 2', artist: 'Artist B', ambiguous: false });
  });

  it('does not let the model drop words from a title-only line', async () => {
    const askImpl = vi.fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>(
      async () =>
        result(
          JSON.stringify({ title: 'Vivir', artist: 'Marc Anthony', energy: 'dance', ambiguous: false, confidence: 0.4 }),
          'cloud',
        ),
    );
    const attempt = await extractSong('Vivir mi vida', 'es', askImpl);
    expect(attempt.extraction).toMatchObject({ title: 'Vivir mi vida', artist: null, ambiguous: false });
  });

  it('flags garbage without a model call', async () => {
    const askImpl = vi.fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>();
    const attempt = await extractSong('???', 'es', askImpl);
    expect(askImpl).not.toHaveBeenCalled();
    expect(attempt.extraction).toMatchObject({ title: null, ambiguous: true });
  });

  it('batches the songs that still need a model into one call', async () => {
    const askImpl = vi.fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>(
      async () =>
        result(
          JSON.stringify({
            songs: [
              valid,
              { title: null, artist: 'Marc Anthony', energy: 'dance', ambiguous: true, confidence: 0.3 },
            ],
          }),
          'cloud',
        ),
    );
    const attempts = await extractSongs(
      [
        { slot: 1, text: 'QA Song 1 - Artist A' },
        { slot: 2, text: 'Para el vals pedimos Perfect de Ed Sheeran' },
        { slot: 3, text: 'la de Marc Anthony' },
      ],
      'es',
      askImpl,
    );
    expect(askImpl).toHaveBeenCalledOnce();
    expect(askImpl.mock.calls[0]?.[2]).toBe(false);
    expect(attempts[0]?.deterministic).toBe(true);
    expect(attempts[0]?.extraction).toMatchObject({ title: 'QA Song 1', artist: 'Artist A', ambiguous: false });
    expect(attempts[1]?.extraction).toMatchObject({ title: 'Perfect', artist: 'Ed Sheeran' });
    expect(attempts[2]?.extraction).toMatchObject({ title: null, ambiguous: true });
    expect(attempts[1]?.result.route).toBe('cloud');
  });

  it('falls back to one call per song when the batch is not valid', async () => {
    const askImpl = vi
      .fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>()
      .mockResolvedValueOnce(result('not a batch', 'cloud'))
      .mockResolvedValueOnce(result(JSON.stringify(valid), 'device'))
      .mockResolvedValueOnce(
        result(
          JSON.stringify({ title: null, artist: null, energy: null, ambiguous: true, confidence: 0.2 }),
          'cloud',
        ),
      );
    const attempts = await extractSongs(
      [
        { slot: 1, text: 'Para el vals pedimos Perfect de Ed Sheeran' },
        { slot: 2, text: 'algo alegre' },
      ],
      'en',
      askImpl,
    );
    expect(askImpl).toHaveBeenCalledTimes(3);
    expect(attempts[0]?.extraction).toEqual(valid);
    expect(attempts[1]?.extraction).toMatchObject({ title: null, ambiguous: true });
  });

  it('returns null extraction if both attempts produce invalid JSON', async () => {
    const askImpl = vi
      .fn<(prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>>()
      .mockResolvedValueOnce(result('bad 1', 'cloud'))
      .mockResolvedValueOnce(result(JSON.stringify({ ...valid, ambiguous: true }), 'cloud'));
    const attempt = await extractSong('algo alegre', 'es', askImpl);
    expect(askImpl).toHaveBeenCalledTimes(2);
    expect(attempt.retried).toBe(true);
    expect(attempt.extraction).toBeNull();
  });
});
