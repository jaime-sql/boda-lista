import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FirebaseEnv } from '../firebase/config';
import {
  clearLastGuestFailure,
  describeGuestFailure,
  getLastGuestFailure,
  guestFailureCopy,
  logGuestFailure,
  OFFLINE_NO_MODEL,
  redactGuestError,
} from './guestFailure';

const complete: FirebaseEnv = {
  VITE_FIREBASE_API_KEY: 'api',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-boda-lista',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
  VITE_APPCHECK_SITE_KEY: 'site-key',
};

describe('logGuestFailure', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearLastGuestFailure();
  });

  it('names the missing REQUIRED_ENV variable', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logGuestFailure(new Error('firebase-config-missing'), { ...complete, VITE_APPCHECK_SITE_KEY: ' ' });
    expect(spy).toHaveBeenCalledWith('Firebase disabled: missing VITE_APPCHECK_SITE_KEY');
  });

  it('lists every missing REQUIRED_ENV name', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logGuestFailure(new Error('firebase-config-missing'), {
      ...complete,
      VITE_FIREBASE_API_KEY: '',
      VITE_APPCHECK_SITE_KEY: '',
    });
    expect(spy).toHaveBeenCalledWith(
      'Firebase disabled: missing VITE_FIREBASE_API_KEY, VITE_APPCHECK_SITE_KEY',
    );
  });

  it('points offline guests without a model at the wedding-info chips, in one language', () => {
    expect(guestFailureCopy('es', { online: false, deviceReady: false })).toEqual(OFFLINE_NO_MODEL.es);
    expect(guestFailureCopy('en', { online: false, deviceReady: false }).body).toContain('quick questions');
    expect(guestFailureCopy('en', { online: false, deviceReady: false }).body).not.toContain('preguntas rápidas');
    expect(guestFailureCopy('es', { online: false, deviceReady: false }).body).not.toContain('quick questions');
    expect(guestFailureCopy('es', { online: true, deviceReady: false }).title).toBe('No pudimos responder ahora');
    expect(guestFailureCopy('en', { online: false, deviceReady: true }).title).toBe("We couldn't answer right now");
  });

  it('logs an App Check or AI error when every required variable is set', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logGuestFailure(new Error('app-check/fetch-status-error'), complete);
    expect(spy).toHaveBeenCalledWith('app-check/fetch-status-error');
    expect(spy.mock.calls.flat().join(' ')).not.toContain('Firebase config');
  });

  it('keeps the AIError name and code, and drops prompt text, for the debug panel', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = Object.assign(new Error('Local LanguageModel API not available in this environment.'), {
      name: 'FirebaseError',
      code: 'api-not-enabled',
    });
    logGuestFailure(failure, complete);
    const diagnostic =
      'FirebaseError api-not-enabled Local LanguageModel API not available in this environment.';
    expect(spy).toHaveBeenCalledWith(diagnostic);
    expect(getLastGuestFailure()).toBe(diagnostic);

    const leaked = Object.assign(new Error('failed SECRET_PROMPT and sistema'), {
      name: 'FirebaseError',
      code: 'api-not-enabled',
    });
    const safe = redactGuestError(leaked, ['sistema\n\nSECRET_PROMPT', 'SECRET_PROMPT', 'sistema']);
    const redacted = describeGuestFailure(safe);
    expect(redacted).toBe('FirebaseError api-not-enabled failed and');
    expect(redacted).not.toContain('SECRET_PROMPT');
    expect(redacted).not.toContain('sistema');
  });
});
