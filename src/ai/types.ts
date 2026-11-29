export const FEATURES = ['guest_question', 'rsvp', 'song'] as const;

export type Feature = (typeof FEATURES)[number];
export type Route = 'device' | 'cloud' | 'sheet';
export type FallbackReason =
  | 'no_model'
  | 'low_confidence'
  | 'long_input'
  | 'no_threshold'
  | 'offline_no_threshold'
  | null;

export interface PromptLog {
  ts: string;
  feature: Feature;
  route: Route;
  fallback_reason: FallbackReason;
  latency_ms: number;
  input_chars: number;
  output_chars: number;
  model: string | null;
  confidence: number | null;
  session_id: string;
  lang?: 'es' | 'en';
  edited_by_guest?: boolean;
  source?: 'live' | 'loadtest' | 'eval';
  /** Present on new writes. Missing on rows logged before the error flag existed. */
  outcome?: 'ok' | 'error';
  /** Short status or SDK code on error rows. Never an error message or guest text. */
  error_code?: string;
}

export interface AskContext {
  feature: Feature;
  system?: string;
  confidence?: number | null;
  forceCloud?: boolean;
  lang?: 'es' | 'en';
  /** Use Firebase AI Logic `PREFER_ON_DEVICE` for this call. */
  preferOnDevice?: boolean;
  /** Write the prompt log without awaiting it. */
  deferLog?: boolean;
}

export interface AskResult {
  text: string;
  route: Route;
  fallbackReason: FallbackReason;
  latencyMs: number;
  inputChars: number;
  outputChars: number;
  model: string;
  /** Set when the text is the offline fallback and no model ran. */
  offline?: boolean;
}
