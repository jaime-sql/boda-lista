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

function technicalReason(caught: unknown): string {
  if (caught instanceof Error && caught.message.trim()) return caught.message.trim();
  return 'unknown error';
}

/** Logs missing REQUIRED_ENV names, or the App Check / AI error when config is present. */
export function logGuestFailure(caught: unknown, env?: FirebaseEnv): void {
  const names = missingEnv(env);
  if (names.length > 0) {
    console.error(`Firebase disabled: missing ${names.join(', ')}`);
    return;
  }
  console.error(technicalReason(caught));
}
