import { ask } from '../../ai/hybrid';
import type { AskContext, AskResult, FallbackReason, Route } from '../../ai/types';

export interface DedicationFields {
  title: string | null;
  artist: string | null;
  dedicated_to: string | null;
  message: string | null;
}

export interface DedicationAttempt {
  fields: DedicationFields;
  route: Route | null;
  fallbackReason: FallbackReason | null;
  parsed: boolean;
  offline?: boolean;
}

export const DEDICATION_PARSE_TIMEOUT_MS = 12_000;

export const EMPTY_DEDICATION: DedicationFields = {
  title: null,
  artist: null,
  dedicated_to: null,
  message: null,
};

export const DEDICATION_SYSTEM = [
  'You extract one song request from a wedding guest message.',
  'The message may be Spanish or English.',
  'Return only one JSON object with the keys title, artist, dedicated_to, and message.',
  'No markdown and no commentary.',
  'title: copy the song title exactly as the guest wrote it, including spelling and capitalization. Do not translate, rewrite, or correct it. Use null when no title is stated.',
  'artist: the artist name when the guest states it, otherwise null. Do not invent an artist.',
  'dedicated_to: who the song is for, otherwise null.',
  'message: the short dedication to read aloud, otherwise null. Do not invent a message.',
  'Any field may be null.',
].join('\n');

export function buildDedicationUserPrompt(text: string, lang: 'es' | 'en'): string {
  return `Language: ${lang}\nMessage:\n${text}\n\nReturn only a JSON object with title, artist, dedicated_to, and message. Copy title exactly from the message.`;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  const candidates = [trimmed];
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(trimmed.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const data: unknown = JSON.parse(candidate);
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      return data as Record<string, unknown>;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** Parses one dedication JSON object. Malformed input returns null. Missing fields are null. */
export function parseDedicationOutput(raw: string): DedicationFields | null {
  const row = parseJsonObject(raw);
  if (!row) return null;
  return {
    title: readOptionalString(row.title),
    artist: readOptionalString(row.artist),
    dedicated_to: readOptionalString(row.dedicated_to),
    message: readOptionalString(row.message),
  };
}

/**
 * Uses the guest's own title slice when the model only changed case.
 * A title that is already exact is returned unchanged. Nothing is translated.
 */
export function keepExactTitle(source: string, title: string | null): string | null {
  if (title === null) return null;
  const needle = title.trim();
  if (!needle) return null;
  const direct = source.indexOf(needle);
  if (direct >= 0) return source.slice(direct, direct + needle.length);
  const folded = source.toLowerCase().indexOf(needle.toLowerCase());
  if (folded >= 0) return source.slice(folded, folded + needle.length);
  return needle;
}

type DedicationMock = {
  online?: AskResult;
  offline?: AskResult;
  byText?: Record<string, { online?: AskResult; offline?: AskResult }>;
};

function e2eMock(rawText: string): AskResult | null {
  if (import.meta.env.VITE_E2E !== 'true') return null;
  try {
    const raw = sessionStorage.getItem('boda-lista.dedication-mock');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DedicationMock;
    const isOffline = navigator.onLine === false;
    const exact = parsed.byText?.[rawText];
    if (exact) {
      const picked = isOffline ? exact.offline : exact.online;
      if (picked) return picked;
    }
    return (isOffline ? parsed.offline : parsed.online) ?? null;
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dedication-timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

type AskDedication = (prompt: string, context: AskContext) => Promise<AskResult>;

/** One hybrid parse. A failure or timeout becomes an empty card instead of hanging. */
export async function extractDedication(
  text: string,
  lang: 'es' | 'en',
  askImpl?: AskDedication,
  timeoutMs = DEDICATION_PARSE_TIMEOUT_MS,
): Promise<DedicationAttempt> {
  const clean = text.trim();
  const prompt = buildDedicationUserPrompt(clean, lang);
  const context: AskContext = {
    feature: 'song',
    system: DEDICATION_SYSTEM,
    lang,
    preferOnDevice: true,
    deferLog: true,
  };
  const call: AskDedication = askImpl ?? ((userPrompt, askContext) => {
    const mocked = e2eMock(clean);
    if (mocked) return Promise.resolve(mocked);
    return ask(userPrompt, askContext);
  });
  try {
    const result = await withTimeout(call(prompt, context), timeoutMs);
    if (result.offline) {
      return {
        fields: EMPTY_DEDICATION,
        route: null,
        fallbackReason: result.fallbackReason,
        parsed: false,
        offline: true,
      };
    }
    const parsed = parseDedicationOutput(result.text);
    if (!parsed) {
      return { fields: EMPTY_DEDICATION, route: result.route, fallbackReason: result.fallbackReason, parsed: false };
    }
    return {
      fields: { ...parsed, title: keepExactTitle(clean, parsed.title) },
      route: result.route,
      fallbackReason: result.fallbackReason,
      parsed: true,
    };
  } catch {
    return { fields: EMPTY_DEDICATION, route: null, fallbackReason: null, parsed: false };
  }
}
