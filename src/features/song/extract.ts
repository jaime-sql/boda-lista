import type { AskResult } from '../../ai/types';
import { ask, isTerminalAskError } from '../../ai/hybrid';
import { markLastPromptDetails } from '../../debug/sessionLog';
import { buildSongBatchUserPrompt, buildSongUserPrompt, SONG_BATCH_SYSTEM, SONG_SYSTEM } from './prompt';
import {
  applyGuestSongText,
  directSongExtraction,
  parseSongBatchOutput,
  parseSongOutput,
  type SongExtraction,
} from './parse';

export interface SongAttempt {
  extraction: SongExtraction | null;
  result: AskResult;
  retried: boolean;
  /** True when the guest's text was read without a model call. */
  deterministic: boolean;
  /** True when the model call threw. The RSVP page skips saving that line. */
  failed?: boolean;
}

type AskSong = (prompt: string, system: string, forceCloud: boolean, lang: 'es' | 'en') => Promise<AskResult>;

type SongE2EMock = {
  online: AskResult;
  offline: AskResult;
  byText?: Record<string, { online?: AskResult; offline?: AskResult }>;
};

function e2eMock(rawText: string): AskResult | null {
  if (import.meta.env.VITE_E2E !== 'true') return null;
  try {
    const raw = sessionStorage.getItem('boda-lista.song-mock');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SongE2EMock;
    const isOffline = navigator.onLine === false;
    const exact = parsed.byText?.[rawText];
    if (exact) {
      const picked = isOffline ? exact.offline : exact.online;
      if (picked) return picked;
    }
    return isOffline ? parsed.offline : parsed.online;
  } catch {
    return null;
  }
}

async function askSong(
  prompt: string,
  system: string,
  forceCloud: boolean,
  lang: 'es' | 'en',
  rawText: string,
): Promise<AskResult> {
  const mocked = e2eMock(rawText);
  if (mocked) return mocked;
  return ask(prompt, { feature: 'song', system, forceCloud, lang });
}

function localResult(text: string): AskResult {
  return {
    text: '',
    route: 'device',
    fallbackReason: null,
    latencyMs: 0,
    inputChars: text.length,
    outputChars: 0,
    model: 'guest-text',
  };
}

function fromModel(text: string, parsed: SongExtraction | null, result: AskResult, retried: boolean): SongAttempt {
  const extraction = parsed ? applyGuestSongText(text, parsed) : null;
  if (extraction) markLastPromptDetails({ confidence: extraction.confidence });
  return { extraction, result, retried, deterministic: false };
}

/** Extracts normalized song title, artist, energy, and ambiguity via hybrid inference. */
export async function extractSong(
  text: string,
  lang: 'es' | 'en',
  askImpl?: AskSong,
): Promise<SongAttempt> {
  const cleanText = text.trim();
  const direct = directSongExtraction(cleanText);
  if (direct) {
    return { extraction: direct, result: localResult(cleanText), retried: false, deterministic: true };
  }
  const prompt = buildSongUserPrompt(cleanText, lang);
  const call: AskSong = askImpl ?? ((p, s, force, l) => askSong(p, s, force, l, cleanText));
  const first = await call(prompt, SONG_SYSTEM, false, lang);
  const parsed = parseSongOutput(first.text);
  if (parsed) return fromModel(cleanText, parsed, first, false);
  return { extraction: null, result: first, retried: false, deterministic: false };
}

export interface SongInput {
  slot: number;
  text: string;
}

/**
 * Reads every song on the RSVP submit.
 * "Title - artist" lines stay on the guest's strings with no model call.
 * The remaining lines share one structured call, and fall back to the per-song path if that call fails.
 */
export async function extractSongs(
  items: readonly SongInput[],
  lang: 'es' | 'en',
  askImpl?: AskSong,
): Promise<SongAttempt[]> {
  const prepared = items.map((item) => {
    const text = item.text.trim();
    const direct = directSongExtraction(text);
    const attempt: SongAttempt | null = direct
      ? { extraction: direct, result: localResult(text), retried: false, deterministic: true }
      : null;
    return { text, attempt };
  });
  const pending = prepared.flatMap((item, index) => (item.attempt ? [] : [{ index, text: item.text }]));
  if (pending.length === 0) {
    return prepared.map((item) => item.attempt as SongAttempt);
  }

  const usePerSong = import.meta.env.VITE_E2E === 'true' && !askImpl;
  if (usePerSong) {
    const resolved = new Map<number, SongAttempt>();
    for (const item of pending) {
      resolved.set(item.index, await extractSong(item.text, lang, askImpl));
    }
    return prepared.map((item, index) => item.attempt ?? (resolved.get(index) as SongAttempt));
  }
  let batched: SongAttempt[] | null = null;
  try {
    batched = await tryBatch(pending.map((item) => item.text), lang, askImpl);
  } catch (error) {
    if (isTerminalAskError(error)) throw error;
    batched = null;
  }
  if (!batched) {
    return prepared.map((item) => {
      if (item.attempt) return item.attempt;
      return {
        extraction: null,
        result: localResult(item.text),
        retried: false,
        deterministic: false,
        failed: true,
      };
    });
  }
  const resolved = new Map<number, SongAttempt>();
  pending.forEach((item, index) => {
    resolved.set(item.index, batched?.[index] as SongAttempt);
  });
  return prepared.map((item, index) => item.attempt ?? (resolved.get(index) as SongAttempt));
}

async function tryBatch(
  texts: readonly string[],
  lang: 'es' | 'en',
  askImpl?: AskSong,
): Promise<SongAttempt[] | null> {
  const prompt = buildSongBatchUserPrompt(texts, lang);
  const call: AskSong = askImpl ?? ((p, s, force, l) => askSong(p, s, force, l, texts.join('\n')));
  try {
    const first = await call(prompt, SONG_BATCH_SYSTEM, false, lang);
    const parsed = parseSongBatchOutput(first.text, texts.length);
    if (!parsed) return null;
    const guarded = parsed.map((item, index) => applyGuestSongText(texts[index] ?? '', item));
    markLastPromptDetails({ confidence: guarded[guarded.length - 1]?.confidence ?? null });
    return guarded.map((extraction) => ({
      extraction,
      result: first,
      retried: false,
      deterministic: false,
    }));
  } catch (error) {
    if (isTerminalAskError(error)) throw error;
    return null;
  }
}
