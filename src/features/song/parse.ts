export type SongEnergy = 'slow' | 'medium' | 'dance';

export interface SongExtraction {
  title: string | null;
  artist: string | null;
  energy: SongEnergy | null;
  ambiguous: boolean;
  confidence: number;
}

function normalizeOptionalString(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isSongEnergy(value: unknown): value is SongEnergy | null {
  return value === null || value === 'slow' || value === 'medium' || value === 'dance';
}

const DASH_SPLIT = /^(.+?)\s+[-–—]\s+(.+)$/u;

/** Splits a guest line that is exactly "title - artist", including en dash and em dash. */
export function splitSongLine(text: string): { title: string; artist: string } | null {
  const match = DASH_SPLIT.exec(text.trim());
  if (!match) return null;
  const title = match[1].trim();
  const artist = match[2].trim();
  if (!title || !artist) return null;
  return { title, artist };
}

export function songTextHasTitle(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

function words(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
}

function droppedWords(guest: string, model: string | null): boolean {
  if (!model) return true;
  const guestWords = words(guest);
  const modelWords = words(model);
  if (guestWords.length === 0 || modelWords.length >= guestWords.length) return false;
  let index = 0;
  for (const word of modelWords) {
    const found = guestWords.indexOf(word, index);
    if (found < 0) return false;
    index = found + 1;
  }
  return true;
}

function isTitleOnly(text: string): boolean {
  if (splitSongLine(text)) return false;
  if (/[.!?]/.test(text)) return false;
  if (/\s(?:de|by)\s/i.test(text)) return false;
  return true;
}

/**
 * Keeps the guest's own title and artist when the line is "X - Y".
 * A model title may not drop words from a title-only line.
 * Empty text and punctuation-only text stay flagged.
 */
export function applyGuestSongText(raw: string, model: SongExtraction | null): SongExtraction {
  const text = raw.trim();
  if (!songTextHasTitle(text)) {
    return { title: null, artist: null, energy: null, ambiguous: true, confidence: 0 };
  }
  const split = splitSongLine(text);
  if (split) {
    return {
      title: split.title,
      artist: split.artist,
      energy: model?.energy ?? null,
      ambiguous: false,
      confidence: model && !model.ambiguous ? model.confidence : 1,
    };
  }
  if (!model) {
    return { title: text, artist: null, energy: null, ambiguous: false, confidence: 1 };
  }
  if (model.ambiguous || model.title === null) return model;
  if (isTitleOnly(text) && droppedWords(text, model.title)) {
    return { ...model, title: text, artist: null, ambiguous: false };
  }
  return model;
}

export function directSongExtraction(raw: string): SongExtraction | null {
  const text = raw.trim();
  if (!songTextHasTitle(text)) return applyGuestSongText(text, null);
  if (splitSongLine(text)) return applyGuestSongText(text, null);
  return null;
}

/** Parses and validates a single-song JSON response from hybrid inference. */
export function parseSongOutput(raw: string): SongExtraction | null {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  const title = normalizeOptionalString(row.title);
  const artist = normalizeOptionalString(row.artist);
  if (title === undefined || artist === undefined) return null;
  if (!isSongEnergy(row.energy)) return null;
  if (typeof row.ambiguous !== 'boolean') return null;
  if (typeof row.confidence !== 'number' || !Number.isFinite(row.confidence)) return null;
  if (row.confidence < 0 || row.confidence > 1) return null;
  if (row.ambiguous && title !== null) return null;
  if (!row.ambiguous && title === null) return null;
  return {
    title,
    artist,
    energy: row.energy,
    ambiguous: row.ambiguous,
    confidence: row.confidence,
  };
}

/** Parses a batch song response: one schema object per guest line, in order. */
export function parseSongBatchOutput(raw: string, count: number): SongExtraction[] | null {
  if (count < 1) return null;
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const songs = (data as { songs?: unknown }).songs;
  if (!Array.isArray(songs) || songs.length !== count) return null;
  const parsed: SongExtraction[] = [];
  for (const item of songs) {
    const one = parseSongOutput(JSON.stringify(item ?? null));
    if (!one) return null;
    parsed.push(one);
  }
  return parsed;
}
