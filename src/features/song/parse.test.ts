import { describe, expect, it } from 'vitest';
import { thresholdsFor } from '../../config/confidence';
import { applyGuestSongText, parseSongBatchOutput, parseSongOutput, splitSongLine } from './parse';

const valid = {
  title: 'Vivir Mi Vida',
  artist: 'Marc Anthony',
  energy: 'dance',
  ambiguous: false,
  confidence: 0.92,
};

describe('song parsing', () => {
  it('accepts schema-shaped JSON and strips markdown fences', () => {
    expect(parseSongOutput(JSON.stringify(valid))).toEqual(valid);
    expect(parseSongOutput('```json\n' + JSON.stringify(valid) + '\n```')?.title).toBe('Vivir Mi Vida');
  });

  it('normalizes whitespace and allows null artist or energy on clear songs', () => {
    const parsed = parseSongOutput(
      JSON.stringify({
        title: '  Bésame mucho ',
        artist: '  ',
        energy: null,
        ambiguous: false,
        confidence: 0.7,
      }),
    );
    expect(parsed).toEqual({
      title: 'Bésame mucho',
      artist: null,
      energy: null,
      ambiguous: false,
      confidence: 0.7,
    });
  });

  it('enforces ambiguous requests having title === null', () => {
    expect(
      parseSongOutput(
        JSON.stringify({
          title: null,
          artist: 'Marc Anthony',
          energy: 'dance',
          ambiguous: true,
          confidence: 0.4,
        }),
      ),
    ).toMatchObject({ title: null, artist: 'Marc Anthony', ambiguous: true });

    expect(
      parseSongOutput(
        JSON.stringify({
          title: 'Vivir Mi Vida',
          artist: 'Marc Anthony',
          energy: 'dance',
          ambiguous: true,
          confidence: 0.4,
        }),
      ),
    ).toBeNull();
  });

  it('rejects non-ambiguous responses missing a title, invalid energy, or bad confidence', () => {
    expect(parseSongOutput('no es json')).toBeNull();
    expect(parseSongOutput('[]')).toBeNull();
    expect(parseSongOutput(JSON.stringify({ ...valid, title: null, ambiguous: false }))).toBeNull();
    expect(parseSongOutput(JSON.stringify({ ...valid, title: '   ', ambiguous: false }))).toBeNull();
    expect(parseSongOutput(JSON.stringify({ ...valid, energy: 'fast' }))).toBeNull();
    expect(parseSongOutput(JSON.stringify({ ...valid, ambiguous: 'yes' }))).toBeNull();
    expect(parseSongOutput(JSON.stringify({ ...valid, confidence: 1.5 }))).toBeNull();
    expect(parseSongOutput(JSON.stringify({ ...valid, confidence: -0.1 }))).toBeNull();
  });

  it('uses the canonical song threshold key', () => {
    expect(thresholdsFor('song').min_n).toBe(20);
  });

  it('keeps the guest title and artist on spaced hyphens, en dashes, and em dashes', () => {
    expect(splitSongLine('Vivir mi vida - Marc Anthony')).toEqual({
      title: 'Vivir mi vida',
      artist: 'Marc Anthony',
    });
    expect(splitSongLine('QA Song 1 - Artist A')).toEqual({ title: 'QA Song 1', artist: 'Artist A' });
    expect(splitSongLine('QA Song 2 - Artist B')).toEqual({ title: 'QA Song 2', artist: 'Artist B' });
    expect(splitSongLine('QA Song 1 – Artist A')).toEqual({ title: 'QA Song 1', artist: 'Artist A' });
    expect(splitSongLine('QA Song 2 — Artist B')).toEqual({ title: 'QA Song 2', artist: 'Artist B' });

    for (const line of ['QA Song 1 - Artist A', 'QA Song 2 – Artist B', 'Vivir mi vida — Marc Anthony']) {
      const split = splitSongLine(line);
      const kept = applyGuestSongText(line, {
        title: 'Song',
        artist: 'A',
        energy: 'dance',
        ambiguous: true,
        confidence: 0.2,
      });
      expect(kept).toMatchObject({
        title: split?.title,
        artist: split?.artist,
        ambiguous: false,
      });
    }
  });

  it('keeps a hyphenated word inside the title and does not treat it as the artist split', () => {
    expect(splitSongLine('Rock-and-Roll')).toBeNull();
    expect(splitSongLine('Self-Control - Laura Branigan')).toEqual({
      title: 'Self-Control',
      artist: 'Laura Branigan',
    });
    expect(
      applyGuestSongText('Rock-and-Roll', {
        title: 'Rock',
        artist: null,
        energy: 'dance',
        ambiguous: false,
        confidence: 0.4,
      }),
    ).toMatchObject({ title: 'Rock-and-Roll', artist: null, ambiguous: false });
  });

  it('keeps a title-only line intact when the model shortens it', () => {
    expect(
      applyGuestSongText('Vivir mi vida', {
        title: 'Vivir',
        artist: 'Someone',
        energy: 'dance',
        ambiguous: false,
        confidence: 0.5,
      }),
    ).toMatchObject({ title: 'Vivir mi vida', artist: null, ambiguous: false });
  });

  it('flags empty and garbage lines and leaves a real vague request to the model', () => {
    expect(applyGuestSongText('   ', null)).toMatchObject({ title: null, ambiguous: true });
    expect(applyGuestSongText('???', null)).toMatchObject({ title: null, artist: null, ambiguous: true });
    expect(
      applyGuestSongText('la de Marc Anthony', {
        title: null,
        artist: 'Marc Anthony',
        energy: 'dance',
        ambiguous: true,
        confidence: 0.4,
      }),
    ).toMatchObject({ title: null, artist: 'Marc Anthony', ambiguous: true });
  });

  it('reads a batch only when every line matches the song schema', () => {
    const raw = JSON.stringify({ songs: [valid, { ...valid, title: 'Second' }] });
    expect(parseSongBatchOutput(raw, 2)?.map((song) => song.title)).toEqual(['Vivir Mi Vida', 'Second']);
    expect(parseSongBatchOutput(raw, 1)).toBeNull();
    expect(parseSongBatchOutput(JSON.stringify({ songs: [{ ...valid, title: null, ambiguous: false }] }), 1)).toBeNull();
  });
});
