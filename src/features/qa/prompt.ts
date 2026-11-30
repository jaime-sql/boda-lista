import type { WeddingInfo } from '../../data/types';
import { isLowConfidence } from '../../config/confidence';
import { factsForLocale } from './localeSheet';
import {
  buildQaSystemPrompt as buildQaSystemPromptRaw,
  buildQaUserTurn as buildQaUserTurnRaw,
} from './qaRequest.js';

export { UNKNOWN_ANSWER, UNKNOWN_ANSWER_EN, GUEST_QUESTION_OUTPUT_SHAPE } from './qaRequest.js';
export type { QaLang } from './qaRequest.js';

export function answerInstruction(lang: 'es' | 'en'): string {
  return lang === 'en' ? 'Answer in English.' : 'Responde en español.';
}

export function buildQaSystemPrompt(info: WeddingInfo, lang: 'es' | 'en' = 'es'): string {
  return `${buildQaSystemPromptRaw(factsForLocale(info, lang))}\n${answerInstruction(lang)}`;
}

export function buildQaUserTurn(input: { question: string; lang: 'es' | 'en'; sheet: WeddingInfo }): string {
  const lang = input.lang === 'en' ? 'en' : 'es';
  return `${answerInstruction(lang)}\n${buildQaUserTurnRaw({ ...input, lang, sheet: factsForLocale(input.sheet, lang) })}`;
}

export interface GuestModelAnswer {
  answer: string;
  confidence: number | null;
}

function readConfidence(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return null;
  return value;
}

function readAnswerObject(text: string): GuestModelAnswer | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(candidate.slice(start, end + 1));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as { answer?: unknown; confidence?: unknown };
    if (typeof row.answer !== 'string') return null;
    return { answer: row.answer.trim(), confidence: readConfidence(row.confidence) };
  } catch {
    return null;
  }
}

const CONFIDENCE_WORD = /\bconfidence\b/gi;
const WRAPPERS = /[\s*_`"'([{]/;
const CLOSERS = /[\s*_`"'\])},;]/;

interface ConfidenceHit {
  start: number;
  end: number;
  value: number | null;
}

function readConfidenceHit(text: string, from: number): ConfidenceHit | null {
  const after = text.slice(from + 'confidence'.length);
  const valueMatch = /^\s*["']?\s*[:=]\s*["']?([0-9]*\.?[0-9]+)/.exec(after);
  if (!valueMatch || valueMatch[1] === '' || valueMatch[1] === '.') return null;
  let start = from;
  while (start > 0 && WRAPPERS.test(text[start - 1] ?? '')) start -= 1;
  let end = from + 'confidence'.length + valueMatch[0].length;
  while (end < text.length && CLOSERS.test(text[end] ?? '')) end += 1;
  const value = Number(valueMatch[1]);
  const usable = Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  return { start, end, value: usable };
}

function findConfidenceHits(text: string): ConfidenceHit[] {
  const hits: ConfidenceHit[] = [];
  CONFIDENCE_WORD.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CONFIDENCE_WORD.exec(text))) {
    const hit = readConfidenceHit(text, match.index);
    if (!hit) continue;
    hits.push(hit);
    CONFIDENCE_WORD.lastIndex = hit.end;
  }
  return hits;
}

function isTrailingMetadata(text: string): boolean {
  const rest = text.trim();
  if (!rest) return true;
  return /^[\s,;.)\]}*'"`-]*(?:[A-Za-z_][\w-]*\s*[:=]\s*[^,;\n]+[\s,;.)\]}*'"`-]*)*$/.test(rest);
}

function cleanupAnswer(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,;])/g, '$1')
    .replace(/^[,;:\s]+|[,;:\s]+$/g, '')
    .trim();
}

const TRAILING_SCORE_GROUP = /(?:\{([^{}]*)\}|\[([^\[\]]*)\])\s*$/;
const SCORE_NUMBER = String.raw`(?:\d+\.\d+|\d+|\.\d+)`;
const ONLY_SCORE_NUMBERS = new RegExp(`^${SCORE_NUMBER}(?:\\s*,\\s*${SCORE_NUMBER})*$`);
const SCORE_CONFIDENCE_KEY = new RegExp(`^confidence\\s*[:=]\\s*(${SCORE_NUMBER})$`, 'i');

/** A 0-1 score, or null when the group is numeric metadata without one score. */
function readTrailingScore(inner: string): { confidence: number | null } | null {
  const text = inner.trim();
  const keyed = SCORE_CONFIDENCE_KEY.exec(text);
  if (keyed) {
    const value = Number(keyed[1]);
    return { confidence: Number.isFinite(value) && value >= 0 && value <= 1 ? value : null };
  }
  if (!ONLY_SCORE_NUMBERS.test(text)) return null;
  const parts = text.split(/\s*,\s*/);
  if (parts.length !== 1) return { confidence: null };
  const value = Number(parts[0]);
  return { confidence: Number.isFinite(value) && value >= 0 && value <= 1 ? value : null };
}

/** Drops one trailing brace or bracket group of numbers or a confidence key. Groups earlier in the sentence stay. */
function stripTrailingScore(text: string, confidence: number | null): GuestModelAnswer {
  const match = TRAILING_SCORE_GROUP.exec(text);
  if (!match) return { answer: text.trim(), confidence };
  const score = readTrailingScore(match[1] ?? match[2] ?? '');
  if (!score) return { answer: text.trim(), confidence };
  return {
    answer: cleanupAnswer(text.slice(0, match.index)),
    confidence: confidence !== null ? confidence : score.confidence,
  };
}

/** Removes `confidence: <number>` (any case, wrappers, or trailing metadata) from visible text. */
export function stripConfidence(text: string): GuestModelAnswer {
  const hits = findConfidenceHits(text);
  if (hits.length === 0) return stripTrailingScore(text, null);
  const confidence = [...hits].reverse().find((hit) => hit.value !== null)?.value ?? null;
  const last = hits[hits.length - 1];
  if (!last) return stripTrailingScore(text, confidence);
  if (isTrailingMetadata(text.slice(last.end))) {
    const earlier = hits.filter((hit) => hit.end <= last.start);
    return stripTrailingScore(cleanupAnswer(removeHits(text.slice(0, last.start), earlier)), confidence);
  }
  return stripTrailingScore(cleanupAnswer(removeHits(text, hits)), confidence);
}

function removeHits(text: string, hits: ConfidenceHit[]): string {
  let cursor = 0;
  let result = '';
  for (const hit of hits) {
    result += text.slice(cursor, hit.start);
    result += ' ';
    cursor = hit.end;
  }
  result += text.slice(cursor);
  return result;
}

const ES_ANSWER = /\b(el|la|los|las|una|unos|unas|que|por|para|con|del|novios|prefieren|sobres|hay|está|son)\b|[¿¡áéíóúüñ]/giu;
const EN_ANSWER = /\b(the|and|is|are|was|were|what|where|when|there|this|that|with|from|for|preferred|envelopes|gift|gifts|please|have|not|can)\b/gi;

/** Rough en/es check for on-device answers. Unknown means there is not enough signal. */
export function detectAnswerLanguage(text: string): 'es' | 'en' | 'unknown' {
  const es = text.match(ES_ANSWER)?.length ?? 0;
  const en = text.match(EN_ANSWER)?.length ?? 0;
  if (es === 0 && en === 0) return 'unknown';
  if (es === en) return 'unknown';
  return es > en ? 'es' : 'en';
}

/** Empty or wrong-language on-device text is not a usable answer. */
export function deviceOutputNeedsTemplate(answer: string, lang: 'es' | 'en'): boolean {
  const trimmed = answer.trim();
  if (!trimmed) return true;
  const detected = detectAnswerLanguage(trimmed);
  return detected !== 'unknown' && detected !== lang;
}

/** Unknown or uncalibrated confidence does not show the low-confidence label. */
export function showLowConfidenceLabel(confidence: number | null): boolean {
  if (confidence === null) return false;
  return isLowConfidence('guest_question', confidence);
}

export function parseGuestModelAnswer(text: string): GuestModelAnswer {
  const trimmed = text.trim();
  const fromJson = readAnswerObject(trimmed);
  const stripped = stripConfidence(fromJson?.answer ?? trimmed);
  const confidence = fromJson && fromJson.confidence !== null ? fromJson.confidence : stripped.confidence;
  return { answer: stripped.answer, confidence };
}
