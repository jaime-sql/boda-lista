import { describe, expect, it, vi } from 'vitest';
import type { AskContext, AskResult } from '../../ai/types';
import { extractDedication, keepExactTitle, parseDedicationOutput } from './dedication';

const SOURCE = 'Play Vivir mi vida for my sister Karla, she just got engaged!';
const SPANISH = 'Pon Vivir mi vida para mi hermana Karla, se acaba de comprometer';

function result(text: string, route: AskResult['route'] = 'device'): AskResult {
  return {
    text,
    route,
    fallbackReason: route === 'device' ? null : 'no_threshold',
    latencyMs: 12,
    inputChars: 40,
    outputChars: text.length,
    model: route === 'device' ? 'gemini-nano' : 'gemini-3.5-flash-lite',
  };
}

describe('parseDedicationOutput', () => {
  it('keeps the exact title from Spanish and English JSON, including partial objects', () => {
    expect(
      parseDedicationOutput(
        JSON.stringify({
          title: 'Vivir mi vida',
          artist: null,
          dedicated_to: 'Karla',
          message: 'se acaba de comprometer',
        }),
      ),
    ).toEqual({
      title: 'Vivir mi vida',
      artist: null,
      dedicated_to: 'Karla',
      message: 'se acaba de comprometer',
    });

    expect(parseDedicationOutput('{"title":"Vivir mi vida"}')).toEqual({
      title: 'Vivir mi vida',
      artist: null,
      dedicated_to: null,
      message: null,
    });

    expect(parseDedicationOutput('```json\n{"artist":"Marc Anthony","message":null}\n```')).toEqual({
      title: null,
      artist: 'Marc Anthony',
      dedicated_to: null,
      message: null,
    });
  });

  it('returns null for malformed JSON and does not rewrite a title', () => {
    expect(parseDedicationOutput('not json')).toBeNull();
    expect(parseDedicationOutput('{"title":')).toBeNull();
    expect(parseDedicationOutput('[]')).toBeNull();
    expect(parseDedicationOutput('{"title":"Vivir mi vida","artist":')).toBeNull();
    expect(parseDedicationOutput('{"title":"   ","dedicated_to":42}')).toEqual({
      title: null,
      artist: null,
      dedicated_to: null,
      message: null,
    });
    const parsed = parseDedicationOutput('{"title":"Vivir mi vida"}');
    expect(parsed?.title).toBe('Vivir mi vida');
    expect(parsed?.title).not.toBe('Vivir Mi Vida');
    expect(parsed?.title).not.toBe('Live My Life');
  });
});

describe('keepExactTitle', () => {
  it('restores the guest casing and leaves an already exact title untouched', () => {
    expect(keepExactTitle(SOURCE, 'Vivir Mi Vida')).toBe('Vivir mi vida');
    expect(keepExactTitle(SOURCE, 'Vivir mi vida')).toBe('Vivir mi vida');
    expect(keepExactTitle(SPANISH, 'Vivir mi vida')).toBe('Vivir mi vida');
    expect(keepExactTitle(SOURCE, null)).toBeNull();
  });
});

describe('extractDedication', () => {
  it('makes one prefer-on-device call and keeps the Spanish title exactly', async () => {
    const askImpl = vi.fn(async (_prompt: string, _context: AskContext) =>
      result(
        JSON.stringify({
          title: 'Vivir Mi Vida',
          artist: null,
          dedicated_to: 'Karla',
          message: 'se acaba de comprometer',
        }),
      ),
    );
    const attempt = await extractDedication(SPANISH, 'es', askImpl);
    expect(askImpl).toHaveBeenCalledOnce();
    expect(askImpl.mock.calls[0]?.[1]).toMatchObject({
      feature: 'song',
      lang: 'es',
      preferOnDevice: true,
      deferLog: true,
    });
    expect(askImpl.mock.calls[0]?.[1]).not.toHaveProperty('forceCloud', true);
    expect(attempt.parsed).toBe(true);
    expect(attempt.route).toBe('device');
    expect(attempt.fields).toEqual({
      title: 'Vivir mi vida',
      artist: null,
      dedicated_to: 'Karla',
      message: 'se acaba de comprometer',
    });
    expect(attempt.fields.title).not.toBe('Live My Life');
  });

  it('returns an empty card immediately when the hybrid call is already offline', async () => {
    const askImpl = vi.fn(async () => ({
      ...result('Sin conexión. Usa las preguntas rápidas.', 'device'),
      offline: true,
      fallbackReason: 'no_model' as const,
    }));
    const started = Date.now();
    const attempt = await extractDedication(SOURCE, 'es', askImpl);
    expect(Date.now() - started).toBeLessThan(500);
    expect(askImpl).toHaveBeenCalledOnce();
    expect(attempt.offline).toBe(true);
    expect(attempt.parsed).toBe(false);
    expect(attempt.fields).toEqual({ title: null, artist: null, dedicated_to: null, message: null });
    expect(attempt.fields.title).not.toBe('Sin conexión. Usa las preguntas rápidas.');
  });

  it('returns an empty card when the model JSON is partial-invalid or the call times out', async () => {
    const bad = vi.fn(async () => result('{"title": "Vivir mi vida",', 'cloud'));
    const failed = await extractDedication(SOURCE, 'en', bad);
    expect(bad).toHaveBeenCalledOnce();
    expect(failed.parsed).toBe(false);
    expect(failed.route).toBe('cloud');
    expect(failed.fields.title).toBeNull();

    const hanging = vi.fn(() => new Promise<AskResult>(() => undefined));
    const started = Date.now();
    const timedOut = await extractDedication(SOURCE, 'en', hanging, 30);
    expect(Date.now() - started).toBeLessThan(500);
    expect(hanging).toHaveBeenCalledOnce();
    expect(timedOut).toEqual({
      fields: { title: null, artist: null, dedicated_to: null, message: null },
      route: null,
      fallbackReason: null,
      parsed: false,
    });
  });
});
