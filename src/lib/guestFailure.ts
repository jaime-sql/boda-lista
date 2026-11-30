import { missingEnv, type FirebaseEnv } from '../firebase/config';

export const GUEST_FAILURE = {
  es: {
    title: 'No pudimos responder ahora',
    body: 'Intenta de nuevo en un momento.',
  },
  en: {
    title: "We couldn't answer right now",
    body: 'Please try again in a moment.',
  },
} as const;

export const OFFLINE_NO_MODEL = {
  es: {
    title: 'Sin conexión',
    body: 'Este teléfono no tiene el asistente. Usa las preguntas rápidas de la ficha.',
  },
  en: {
    title: 'Offline',
    body: 'This phone has no assistant. Use the quick questions on the wedding info.',
  },
} as const;

export function guestFailureCopy(
  lang: 'es' | 'en',
  input: { online: boolean; deviceReady: boolean },
): { title: string; body: string } {
  if (!input.online && !input.deviceReady) return OFFLINE_NO_MODEL[lang];
  return GUEST_FAILURE[lang];
}

let lastGuestFailure: string | null = null;
const failureListeners = new Set<() => void>();

function notifyGuestFailure(): void {
  failureListeners.forEach((listener) => listener());
}

/** Name, AIError code, and message. Plain errors stay message-only so existing logs keep their text. */
export function describeGuestFailure(caught: unknown): string {
  if (!(caught instanceof Error)) return 'unknown error';
  const codeValue = (caught as { code?: unknown }).code;
  const code = typeof codeValue === 'string' ? codeValue.trim() : '';
  const message = caught.message.trim();
  if (!code) return message || caught.name || 'unknown error';
  return [caught.name, code, message].filter((part) => part.length > 0).join(' ');
}

/** Drops prompt text before a diagnostic is printed or shown in the debug panel. */
export function redactGuestError(caught: unknown, secrets: readonly string[]): unknown {
  if (!(caught instanceof Error)) return caught;
  const ordered = secrets.filter((secret) => secret.length > 0).sort((a, b) => b.length - a.length);
  let message = caught.message;
  for (const secret of ordered) {
    if (secret && message.includes(secret)) message = message.split(secret).join('');
  }
  const trimmed = message.replace(/[ \t]{2,}/g, ' ').trim();
  if (trimmed === caught.message) return caught;
  const copy = new Error(trimmed);
  copy.name = caught.name;
  const codeValue = (caught as { code?: unknown }).code;
  if (typeof codeValue === 'string' && codeValue.trim()) Object.assign(copy, { code: codeValue.trim() });
  return copy;
}

export function getLastGuestFailure(): string | null {
  return lastGuestFailure;
}

export function subscribeGuestFailure(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => failureListeners.delete(listener);
}

export function clearLastGuestFailure(): void {
  lastGuestFailure = null;
  notifyGuestFailure();
}

function rememberGuestFailure(reason: string): void {
  lastGuestFailure = reason;
  notifyGuestFailure();
}

/** Logs missing REQUIRED_ENV names, or the App Check / AI error when config is present. */
export function logGuestFailure(caught: unknown, env?: FirebaseEnv): void {
  const names = missingEnv(env);
  const reason =
    names.length > 0 ? `Firebase disabled: missing ${names.join(', ')}` : describeGuestFailure(caught);
  rememberGuestFailure(reason);
  console.error(reason);
}
