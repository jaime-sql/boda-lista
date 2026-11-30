import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLastPromptLog, getLastPromptLog } from '../debug/sessionLog';

const mocks = vi.hoisted(() => {
  const generateContent = vi.fn();
  const initializeDeviceModel = vi.fn(() => Promise.resolve());
  const getGenerativeModel = vi.fn(() => ({ generateContent, initializeDeviceModel }));
  const getAI = vi.fn((_app: unknown, _options?: { backend?: { location?: string } }) => ({}));
  const addDoc = vi.fn(async (_ref: unknown, _data?: Record<string, unknown>) => ({ id: 'doc-1' }));
  return { generateContent, initializeDeviceModel, getGenerativeModel, getAI, addDoc };
});

vi.mock('firebase/ai', () => ({
  getAI: mocks.getAI,
  getGenerativeModel: mocks.getGenerativeModel,
  AgentPlatformBackend: class AgentPlatformBackend {
    readonly location: string;
    constructor(location = 'global') {
      this.location = location;
    }
  },
  InferenceMode: {
    PREFER_ON_DEVICE: 'prefer_on_device',
    ONLY_ON_DEVICE: 'only_on_device',
    ONLY_IN_CLOUD: 'only_in_cloud',
    PREFER_IN_CLOUD: 'prefer_in_cloud',
  },
  InferenceSource: { ON_DEVICE: 'on_device', IN_CLOUD: 'in_cloud' },
}));

vi.mock('firebase/firestore', () => ({
  addDoc: mocks.addDoc,
  collection: vi.fn(() => ({ path: 'prompt_logs' })),
  getDocs: vi.fn(),
  limit: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../firebase/client', () => ({
  getFirebaseApp: vi.fn(() => ({ name: 'app' })),
  getOnDeviceFirebaseApp: vi.fn(() => ({ name: 'device-app' })),
  getFirestoreDb: vi.fn(() => ({ name: 'db' })),
}));

import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AgentPlatformBackend, getGenerativeModel, InferenceMode } from 'firebase/ai';
import { ToastProvider } from '../components/ToastProvider';
import * as firebaseConfig from '../firebase/config';
import { getFirebaseApp, getFirestoreDb, getOnDeviceFirebaseApp } from '../firebase/client';
import { GuestPage } from '../pages/GuestPage';
import type { AskResult } from './types';
import * as device from './device';
import {
  AI_TIMEOUT_MS,
  CLOUD_TIMEOUT_MS,
  ON_DEVICE_TIMEOUT_MS,
  PROBE_TIMEOUT_MS,
  ask,
  clearProbeCache,
  promptErrorCode,
  vertexLocation,
} from './hybrid';
import { clearLastGuestFailure, getLastGuestFailure } from '../lib/guestFailure';
import { isOfflineNow, latchOffline, resetOfflineLatch } from '../lib/online';

const PROMPT = 'SECRET_PROMPT_TEXT';
const ANSWER = 'SECRET_ANSWER_TEXT';

function setDevice(status: string | null) {
  if (!status) {
    delete window.LanguageModel;
    return;
  }
  window.LanguageModel = { availability: () => Promise.resolve(status) };
}

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

async function showAnswerBadge(result: AskResult, label: string) {
  const user = userEvent.setup();
  const requestAnswer = vi.fn(async () => result);
  render(
    createElement(
      MemoryRouter,
      null,
      createElement(ToastProvider, null, createElement(GuestPage, { requestAnswer })),
    ),
  );
  await screen.findByRole('heading', { level: 1 });
  await user.type(screen.getByLabelText('Your question'), 'hola');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(requestAnswer).toHaveBeenCalled();
  await screen.findByText('hola', { selector: '.bubble-q' });
  const selector = label === 'Offline' ? '.badge-offline' : '.badge-device';
  expect(document.querySelector(selector)?.textContent).toContain(label);
}

describe('vertex location', () => {
  it('defaults to the dev-eval location and trims an override', () => {
    expect(vertexLocation(undefined)).toBe('global');
    expect(vertexLocation('')).toBe('global');
    expect(vertexLocation('   ')).toBe('global');
    expect(vertexLocation('  europe-west4  ')).toBe('europe-west4');
  });

  it('keeps only a status or SDK code, never the error message', () => {
    expect(promptErrorCode(Object.assign(new Error('prepayment credits are depleted'), { customErrorData: { status: 429 } }))).toBe(
      '429',
    );
    expect(promptErrorCode({ status: 503 })).toBe('503');
    expect(promptErrorCode({ code: 'ai/request-error' })).toBe('request-error');
    expect(promptErrorCode(new Error('429 prepayment credits are depleted'))).toBeUndefined();
    expect(promptErrorCode({ code: 'guest said the venue name' })).toBeUndefined();
  });
});

describe('ask', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    clearLastPromptLog();
    setDevice('available');
    setOnline(true);
    clearProbeCache();
    clearLastGuestFailure();
    resetOfflineLatch();
    mocks.initializeDeviceModel.mockImplementation(() => Promise.resolve());
    mocks.generateContent.mockResolvedValue({
      response: { text: () => ANSWER, inferenceSource: 'on_device' },
    });
    mocks.addDoc.mockResolvedValue({ id: 'doc-1' });
    mocks.getGenerativeModel.mockImplementation(() => ({
      generateContent: mocks.generateContent,
      initializeDeviceModel: mocks.initializeDeviceModel,
    }));
  });

  it('sends online answers to the cloud when no threshold is set', async () => {
    mocks.generateContent.mockImplementation(async () => {
      return { response: { text: () => ANSWER, inferenceSource: 'on_device' } };
    });

    const result = await ask(PROMPT, { feature: 'guest_question', system: 'sistema' });

    expect(mocks.getAI).toHaveBeenCalledWith(expect.anything(), {
      backend: expect.any(AgentPlatformBackend),
    });
    expect(mocks.getAI.mock.calls[0]?.[1]?.backend).toMatchObject({ location: 'global' });
    expect(getGenerativeModel).toHaveBeenCalledWith(expect.anything(), {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: { model: 'gemini-3.5-flash-lite' },
    });
    expect(result.route).toBe('cloud');
    expect(result.fallbackReason).toBe('no_threshold');
    expect(result.model).toBe('gemini-3.5-flash-lite');
    expect(result.text).toBe(ANSWER);
    const payload = mocks.addDoc.mock.calls[0][1] ?? {};
    expect(Object.keys(payload).sort()).toEqual([
      'confidence',
      'fallback_reason',
      'feature',
      'input_chars',
      'latency_ms',
      'model',
      'outcome',
      'output_chars',
      'route',
      'session_id',
      'ts',
    ]);
    expect(payload.route).toBe('cloud');
    expect(payload.feature).toBe('guest_question');
    expect(payload.fallback_reason).toBe('no_threshold');
    expect(payload.confidence).toBeNull();
    expect(payload.model).toBe('gemini-3.5-flash-lite');
    expect(payload.outcome).toBe('ok');
    expect(payload).not.toHaveProperty('error_code');
    expect(payload.output_chars).toBe(ANSWER.length);
    expect(payload.input_chars).toBe(`sistema\n\n${PROMPT}`.length);
    expect(String(payload.ts)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain(PROMPT);
    expect(serialized).not.toContain(ANSWER);
    await vi.waitFor(() => expect(getLastPromptLog()).not.toBeNull());
    expect(getLastPromptLog()).toMatchObject({
      id: 'doc-1',
      route: 'cloud',
      feature: 'guest_question',
      fallback_reason: 'no_threshold',
    });
    expect(JSON.stringify(getLastPromptLog())).not.toContain(PROMPT);
  });

  it('logs the declared lang for a typed guest question', async () => {
    await ask('What time is the ceremony?', { feature: 'guest_question', lang: 'en' });
    const payload = mocks.addDoc.mock.calls[0][1] ?? {};
    expect(payload.lang).toBe('en');
    expect(payload.feature).toBe('guest_question');
    expect(JSON.stringify(payload)).not.toContain('What time');
    await vi.waitFor(() => expect(getLastPromptLog()?.lang).toBe('en'));
  });

  it('returns the offline message immediately and does not wait on logs or the probe', async () => {
    setOnline(false);
    setDevice(null);
    await ask('warm', { feature: 'guest_question', lang: 'en' });
    mocks.addDoc.mockImplementation(() => new Promise(() => undefined));
    const probe = vi.spyOn(device, 'probeDeviceModel').mockImplementation(() => new Promise(() => undefined));
    const started = Date.now();
    const result = await ask('hola', { feature: 'guest_question', lang: 'en' });
    expect(Date.now() - started).toBeLessThan(50);
    expect(result.text).toContain('This phone has no assistant');
    expect(result.text).toContain('quick questions');
    expect(result.offline).toBe(true);
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(mocks.getGenerativeModel).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
    expect(getFirebaseApp).not.toHaveBeenCalled();
    probe.mockRestore();
  });

  it('answers offline on the phone when Nano is available', async () => {
    setOnline(false);
    setDevice('available');
    const result = await ask('hola', { feature: 'guest_question', lang: 'en' });
    expect(getGenerativeModel).toHaveBeenCalledWith(expect.anything(), {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: 'text', languages: ['es', 'en'] }],
          expectedOutputs: [{ type: 'text', languages: ['en'] }],
        },
      },
    });
    expect(getFirebaseApp).not.toHaveBeenCalled();
    expect(getFirestoreDb).not.toHaveBeenCalled();
    expect(getOnDeviceFirebaseApp).toHaveBeenCalledOnce();
    expect(mocks.addDoc).not.toHaveBeenCalled();
    expect(result.route).toBe('device');
    expect(result.offline).toBeUndefined();
    expect(result.text).toBe(ANSWER);
    expect(result.model).toBe('gemini-nano');
    await showAnswerBadge(result, 'On your phone');
    expect(screen.queryByText('Offline', { selector: '.badge-offline' })).toBeNull();
  });

  it('returns the offline message and Offline badge immediately when Nano is unavailable', async () => {
    setOnline(false);
    setDevice(null);
    const started = Date.now();
    const result = await ask('dress code?', { feature: 'guest_question', lang: 'en' });
    expect(Date.now() - started).toBeLessThan(50);
    expect(result.offline).toBe(true);
    expect(result.text).toContain('This phone has no assistant');
    expect(mocks.getGenerativeModel).not.toHaveBeenCalled();
    expect(getFirebaseApp).not.toHaveBeenCalled();
    expect(getOnDeviceFirebaseApp).not.toHaveBeenCalled();
    const again = Date.now();
    const second = await ask('again', { feature: 'guest_question', lang: 'en' });
    expect(Date.now() - again).toBeLessThan(20);
    expect(second.offline).toBe(true);
    await showAnswerBadge(result, 'Offline');
    expect(screen.queryByText('On your phone')).toBeNull();
  });

  it('returns the answer when the log write fails and still logs a failed call', async () => {
    mocks.addDoc.mockRejectedValueOnce(new Error('denied'));
    const result = await ask(PROMPT, { feature: 'guest_question' });
    expect(result.text).toBe(ANSWER);
    expect(getLastPromptLog()).toBeNull();

    mocks.addDoc.mockResolvedValueOnce({ id: 'doc-err' });
    const failure = Object.assign(new Error(`boom ${PROMPT}`), { customErrorData: { status: 429 } });
    mocks.generateContent.mockRejectedValueOnce(failure);
    await expect(ask(PROMPT, { feature: 'guest_question' })).rejects.toThrow(failure);
    const failed = mocks.addDoc.mock.calls.at(-1)?.[1] ?? {};
    expect(failed).toMatchObject({ output_chars: 0, outcome: 'error', error_code: '429' });
    expect(JSON.stringify(failed)).not.toContain(PROMPT);
    expect(JSON.stringify(failed)).not.toContain('boom');
    expect(getLastPromptLog()).toMatchObject({ outcome: 'error', error_code: '429', output_chars: 0 });
  });

  it('logs a message-only failure without copying that message', async () => {
    mocks.generateContent.mockRejectedValueOnce(new Error(`429 ${PROMPT}`));
    await expect(ask(PROMPT, { feature: 'guest_question' })).rejects.toThrow();
    const payload = mocks.addDoc.mock.calls.at(-1)?.[1] ?? {};
    expect(payload.outcome).toBe('error');
    expect(payload).not.toHaveProperty('error_code');
    expect(JSON.stringify(payload)).not.toContain(PROMPT);
  });

  it('returns the offline message when the cloud call fails to fetch and latches offline', async () => {
    setDevice(null);
    mocks.generateContent.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const result = await ask('hola', { feature: 'guest_question', lang: 'en' });
    expect(result.text).toContain('quick questions');
    expect(result.offline).toBe(true);
    expect(mocks.generateContent).toHaveBeenCalledOnce();
    expect(isOfflineNow()).toBe(true);
    mocks.generateContent.mockClear();
    mocks.getAI.mockClear();
    vi.mocked(getFirebaseApp).mockClear();
    const second = await ask('dress code?', { feature: 'guest_question', lang: 'en' });
    expect(second.text).toContain('quick questions');
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(mocks.getAI).not.toHaveBeenCalled();
    expect(getFirebaseApp).not.toHaveBeenCalled();
  });

  it('does not latch on App Check 403 or permission-denied, and clears a latch', async () => {
    mocks.generateContent.mockImplementationOnce(async () => {
      latchOffline();
      throw Object.assign(new Error('App Check rejected'), { status: 403, code: 'permission-denied' });
    });
    await expect(ask('hola', { feature: 'guest_question', lang: 'en' })).rejects.toThrow(/App Check/);
    expect(isOfflineNow()).toBe(false);
    expect(mocks.generateContent).toHaveBeenCalledOnce();
  });

  it('waits 20 seconds for a cold on-device answer and still shows it when Nano finishes', async () => {
    setOnline(false);
    setDevice('available');
    await ask('warm', { feature: 'guest_question', lang: 'en' });
    vi.useFakeTimers();
    try {
      let release: (value: unknown) => void = () => undefined;
      mocks.generateContent.mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = ask('hola', { feature: 'guest_question', lang: 'en' });
      const settled = vi.fn();
      void pending.then(settled);
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.generateContent).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);
      expect(settled).not.toHaveBeenCalled();
      expect(ON_DEVICE_TIMEOUT_MS).toBeGreaterThan(AI_TIMEOUT_MS);
      release({ response: { text: () => ANSWER, inferenceSource: 'on_device' } });
      const result = await pending;
      expect(result.text).toBe(ANSWER);
      expect(result.route).toBe('device');
      expect(result.offline).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops a hung on-device answer at 20 seconds', async () => {
    setOnline(false);
    setDevice('available');
    await ask('warm', { feature: 'guest_question', lang: 'en' });
    vi.useFakeTimers();
    try {
      mocks.generateContent.mockImplementation(() => new Promise(() => undefined));
      const pending = ask('hola', { feature: 'guest_question', lang: 'en' });
      const settled = vi.fn();
      void pending.then(settled);
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.generateContent).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(ON_DEVICE_TIMEOUT_MS - AI_TIMEOUT_MS);
      const result = await pending;
      expect(result.offline).toBe(true);
      expect(result.text).toContain('quick questions');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the online timeout when Nano is available', async () => {
    setOnline(true);
    setDevice('available');
    await ask('warm', { feature: 'guest_question', lang: 'en' });
    vi.useFakeTimers();
    try {
      mocks.generateContent.mockImplementation(() => new Promise(() => undefined));
      const pending = ask(PROMPT, { feature: 'guest_question', lang: 'en' });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);
      const result = await pending;
      expect(result.offline).toBe(true);
      expect(result.text).toContain('quick questions');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cuts off a hung cloud call at about 3 seconds when Nano is unavailable', async () => {
    vi.useFakeTimers();
    try {
      setDevice(null);
      mocks.generateContent.mockImplementation(() => new Promise(() => undefined));
      const pending = ask(PROMPT, { feature: 'guest_question', lang: 'en' });
      const captured = pending.then((result) => result);
      await vi.advanceTimersByTimeAsync(CLOUD_TIMEOUT_MS);
      const result = await captured;
      expect(result.text).toContain('quick questions');
      expect(mocks.generateContent).toHaveBeenCalledOnce();
      expect(isOfflineNow()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('prefers the on-device model and does not wait for the prompt log', async () => {
    mocks.generateContent.mockResolvedValue({
      response: { text: () => ANSWER, inferenceSource: 'on_device' },
    });
    let release: (value: { id: string }) => void = () => undefined;
    mocks.addDoc.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );

    const pending = ask(PROMPT, { feature: 'song', preferOnDevice: true, deferLog: true, lang: 'en' });
    await expect(pending).resolves.toMatchObject({
      text: ANSWER,
      route: 'device',
      fallbackReason: null,
      model: 'gemini-nano',
    });
    expect(getGenerativeModel).toHaveBeenCalledWith(expect.anything(), {
      mode: InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: { model: 'gemini-3.5-flash-lite' },
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: 'text', languages: ['es', 'en'] }],
          expectedOutputs: [{ type: 'text', languages: ['en'] }],
        },
      },
    });
    expect(mocks.addDoc).toHaveBeenCalledOnce();
    release({ id: 'later' });
    await Promise.resolve();
  });

  it('probes availability with the on-device language options', async () => {
    setOnline(false);
    const availability = vi.fn(() => Promise.resolve('available'));
    window.LanguageModel = { availability };
    await ask('hola', { feature: 'guest_question', lang: 'es' });
    expect(availability).toHaveBeenCalledWith({
      expectedInputs: [{ type: 'text', languages: ['es'] }],
      expectedOutputs: [{ type: 'text', languages: ['es'] }],
    });
    clearProbeCache();
    availability.mockClear();
    await ask('hello', { feature: 'guest_question', lang: 'en' });
    expect(availability).toHaveBeenCalledWith({
      expectedInputs: [{ type: 'text', languages: ['es', 'en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
  });

  it('caches a real unavailable answer and does not probe again', async () => {
    setOnline(false);
    const availability = vi.fn(() => Promise.resolve('unavailable'));
    window.LanguageModel = { availability };
    const first = await ask('hola', { feature: 'guest_question', lang: 'en' });
    const second = await ask('otra', { feature: 'guest_question', lang: 'en' });
    expect(first.offline).toBe(true);
    expect(second.offline).toBe(true);
    expect(availability).toHaveBeenCalledTimes(1);
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });

  it('does not cache a probe timeout, so the next ask can use the phone', async () => {
    vi.useFakeTimers();
    try {
      setOnline(false);
      const availability = vi.fn(() => new Promise<string>(() => undefined));
      window.LanguageModel = { availability };
      const pending = ask('hola', { feature: 'guest_question', lang: 'en' });
      const captured = pending.then((result) => result);
      await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
      const first = await captured;
      expect(first.offline).toBe(true);
      expect(first.text).toContain('This phone has no assistant');
      expect(mocks.generateContent).not.toHaveBeenCalled();
      expect(availability).toHaveBeenCalledTimes(1);
      expect(availability).toHaveBeenCalledWith({
        expectedInputs: [{ type: 'text', languages: ['es', 'en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      });

      availability.mockResolvedValue('available');
      const second = await ask('otra', { feature: 'guest_question', lang: 'en' });
      expect(second.text).toBe(ANSWER);
      expect(second.offline).toBeUndefined();
      expect(availability).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stores a late availability answer after the probe times out', async () => {
    vi.useFakeTimers();
    try {
      setOnline(false);
      let release: (status: string) => void = () => undefined;
      const availability = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      );
      window.LanguageModel = { availability };
      const pending = ask('hola', { feature: 'guest_question', lang: 'en' });
      await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
      await expect(pending).resolves.toMatchObject({ offline: true });
      release('available');
      for (let step = 0; step < 10; step += 1) await Promise.resolve();
      const second = await ask('otra', { feature: 'guest_question', lang: 'en' });
      expect(second.text).toBe(ANSWER);
      expect(availability).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns with the AIError code and keeps the prompt out of the debug panel', async () => {
    setOnline(false);
    setDevice('available');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(firebaseConfig, 'missingEnv').mockReturnValue([]);
    const failure = Object.assign(new Error(`Local model failed ${PROMPT}`), {
      name: 'FirebaseError',
      code: 'api-not-enabled',
    });
    mocks.generateContent.mockRejectedValueOnce(failure);
    const result = await ask(PROMPT, { feature: 'guest_question', lang: 'en', system: 'sistema' });
    expect(result.offline).toBe(true);
    expect(result.text).toContain('This phone has no assistant');
    const warned = warn.mock.calls.flat().join(' ');
    expect(warned).toContain('FirebaseError');
    expect(warned).toContain('api-not-enabled');
    expect(warned).toContain('Local model failed');
    expect(warned).not.toContain(PROMPT);
    expect(warned).not.toContain('sistema');
    expect(errorSpy.mock.calls.flat().join(' ')).toBe(warned);
    expect(getLastGuestFailure()).toBe(warned);
    warn.mockRestore();
    errorSpy.mockRestore();
    vi.mocked(firebaseConfig.missingEnv).mockRestore();
  });

  it('reuses one session id', async () => {
    await ask('uno', { feature: 'guest_question' });
    await ask('dos', { feature: 'guest_question' });
    const first = mocks.addDoc.mock.calls[0][1]?.session_id;
    const second = mocks.addDoc.mock.calls[1][1]?.session_id;
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f-]{8,}$/i);
  });
});
