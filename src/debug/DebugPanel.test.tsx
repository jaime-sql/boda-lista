import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../components/AppShell';
import { ToastProvider } from '../components/ToastProvider';
import { clearLastGuestFailure, logGuestFailure } from '../lib/guestFailure';
import { clearLastPromptLog, rememberPromptLog } from './sessionLog';

vi.mock('../ai/device', async () => {
  const actual = await vi.importActual<typeof import('../ai/device')>('../ai/device');
  return {
    ...actual,
    probeDeviceModel: vi.fn(async () => 'downloadable'),
  };
});

vi.mock('../firebase/client', () => ({
  appCheckTokenPresence: vi.fn(async () => 'no'),
}));

const SECRET = 'SECRET_PROMPT_DO_NOT_SHOW';

describe('DebugPanel', () => {
  beforeEach(() => {
    clearLastPromptLog();
    clearLastGuestFailure();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('hides the panel on a production build', () => {
    render(
      <MemoryRouter initialEntries={['/?debug=1']}>
        <ToastProvider>
          <AppShell debugEnv={{ DEV: false }}>
            <p>Inicio</p>
          </AppShell>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('heading', { name: 'Depuración' })).toBeNull();
  });

  it('shows availability, presence, and the local log on a preview build', async () => {
    rememberPromptLog('doc-9', {
      ts: '2026-11-21T18:00:00.000Z',
      feature: 'guest_question',
      route: 'device',
      fallback_reason: 'no_threshold',
      latency_ms: 15,
      input_chars: 120,
      output_chars: 30,
      model: 'gemini-nano',
      confidence: 0.9,
      session_id: 'session-xyz123',
    });
    sessionStorage.setItem(
      'boda-lista.note',
      JSON.stringify({ prompt: SECRET, guest: 'Nombre Falso' }),
    );

    render(
      <MemoryRouter initialEntries={['/?debug=1']}>
        <ToastProvider>
          <AppShell debugEnv={{ DEV: false, VITE_ENABLE_DEBUG: 'true' }}>
            <p>Inicio</p>
          </AppShell>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Depuración' })).toBeTruthy();
    expect(await screen.findByText(/downloadable/)).toBeTruthy();
    expect(screen.getByText('En tu teléfono')).toBeTruthy();
    expect(screen.getByText('no')).toBeTruthy();
    expect(screen.getByText('doc-9')).toBeTruthy();
    expect(screen.getByText('gemini-nano')).toBeTruthy();
    expect(screen.getByText('session-xyz123')).toBeTruthy();
    expect(screen.getByText('no_threshold')).toBeTruthy();
    expect(document.body.textContent).not.toContain(SECRET);
    expect(document.body.textContent).not.toContain('Nombre Falso');
  });

  it('shows the on-device error name and code without the prompt', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('Local LanguageModel API not available in this environment.');
    failure.name = 'FirebaseError';
    logGuestFailure(Object.assign(failure, { code: 'api-not-enabled' }), {
      VITE_FIREBASE_API_KEY: 'api',
      VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-boda-lista',
      VITE_FIREBASE_STORAGE_BUCKET: 'demo.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
      VITE_FIREBASE_APP_ID: '1:123:web:abc',
      VITE_APPCHECK_SITE_KEY: 'site-key',
    });

    render(
      <MemoryRouter initialEntries={['/?debug=1']}>
        <ToastProvider>
          <AppShell debugEnv={{ DEV: false, VITE_ENABLE_DEBUG: 'true' }}>
            <p>Inicio</p>
          </AppShell>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Último error' })).toBeTruthy();
    expect(screen.getByText(/FirebaseError api-not-enabled/)).toBeTruthy();
    expect(document.body.textContent).not.toContain(SECRET);
  });
});
