import { AgentPlatformBackend, getAI, getGenerativeModel, InferenceMode } from 'firebase/ai';
import { deviceProbeOptions, probeDeviceModel, type DeviceAvailability, type DeviceCreateOptions } from './device';
import { describeGuestFailure, logGuestFailure, OFFLINE_NO_MODEL, redactGuestError } from '../lib/guestFailure';
import {
  classifyFallback,
  cloudModelName,
  normalizeConfidence,
  ON_DEVICE_MODEL_NAME,
  planRoute,
  routeFromInference,
} from './fallback';
import { thresholdsFor } from '../config/confidence';
import type { AskContext, AskResult, FallbackReason, Feature, PromptLog, Route } from './types';
import { FEATURES } from './types';
import { rememberPromptLog } from '../debug/sessionLog';
import { getFirebaseApp, getOnDeviceFirebaseApp } from '../firebase/client';
import { writePromptLog } from '../firebase/logs';
import { clearOfflineLatch, isOfflineNow, latchOffline } from '../lib/online';
import { getSessionId } from '../lib/session';

type ModelResponse = {
  text?: (() => string) | string;
  inferenceSource?: string;
};

type HybridModel = {
  initializeDeviceModel: (onProgress?: (value: number) => void) => Promise<void> | void;
  generateContent: (prompt: string, options?: { signal?: AbortSignal }) => Promise<{ response: ModelResponse }>;
};

export const AI_TIMEOUT_MS = 8000;
export const CLOUD_TIMEOUT_MS = 3000;
/** Cold Nano creates a session before the first token. Cloud calls keep the shorter limits. */
export const ON_DEVICE_TIMEOUT_MS = 20000;

export class AiTimeoutError extends Error {
  readonly code = 'timeout';
  constructor() {
    super('timeout');
    this.name = 'AiTimeoutError';
  }
}

export class OfflineNoModelError extends Error {
  readonly code = 'offline';
  constructor() {
    super('offline');
    this.name = 'OfflineNoModelError';
  }
}

export function isTerminalAskError(error: unknown): boolean {
  return error instanceof AiTimeoutError || error instanceof OfflineNoModelError;
}

function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, ms = AI_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AiTimeoutError());
    }, ms);
  });
  const guarded = work(controller.signal).catch((error: unknown) => {
    if (controller.signal.aborted) return new Promise<T>(() => undefined);
    throw error;
  });
  return Promise.race([guarded, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function isFeature(value: string): value is Feature {
  return (FEATURES as readonly string[]).includes(value);
}

function readText(response: ModelResponse): string {
  if (typeof response.text === 'function') return response.text();
  if (typeof response.text === 'string') return response.text;
  return '';
}

function composePrompt(prompt: string, system?: string): string {
  if (!system) return prompt;
  return `${system}\n\n${prompt}`;
}

/** Prompt API output language for the on-device session. Cloud calls keep the prompt text only. */
export function onDeviceLanguageConfig(
  lang: AskContext['lang'],
  enabled: boolean,
): {
  onDeviceParams?: {
    createOptions: {
      expectedInputs: { type: 'text'; languages: string[] }[];
      expectedOutputs: { type: 'text'; languages: string[] }[];
    };
  };
} {
  if (!enabled || (lang !== 'en' && lang !== 'es')) return {};
  return {
    onDeviceParams: {
      createOptions: deviceProbeOptions(lang),
    },
  };
}

function loggedLang(context: AskContext): { lang: 'es' | 'en' } | Record<string, never> {
  if (context.lang === 'es' || context.lang === 'en') return { lang: context.lang };
  return {};
}

/** `evals/vertex_gemini.py` only allows this location, and gemini-3.5-flash-lite is served there. */
export const DEFAULT_VERTEX_LOCATION = 'global';

const ERROR_CODE = /^[A-Za-z0-9_.:-]{1,32}$/;

export function vertexLocation(raw: string | undefined = import.meta.env.VITE_VERTEX_LOCATION): string {
  const trimmed = raw?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : DEFAULT_VERTEX_LOCATION;
}

/** Status or SDK code only. Error messages are skipped because they can echo guest text. */
export function promptErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as {
    status?: unknown;
    code?: unknown;
    customErrorData?: { status?: unknown };
  };
  const candidates = [record.customErrorData?.status, record.status, record.code];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 100 && candidate <= 599) {
      return String(candidate);
    }
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (ERROR_CODE.test(trimmed)) return trimmed;
    const tail = trimmed.slice(trimmed.lastIndexOf('/') + 1);
    if (tail !== trimmed && ERROR_CODE.test(tail)) return tail;
  }
  return undefined;
}

function safeLog(entry: PromptLog): void {
  if (isOfflineNow()) {
    rememberPromptLog(`local-${entry.ts}`, entry);
    return;
  }
  void writePromptLog(entry)
    .then((id) => {
      rememberPromptLog(id, entry);
    })
    .catch(() => {
      console.error('prompt_logs write failed');
    });
}

export const PROBE_TIMEOUT_MS = 3000;
const cachedProbe = new Map<string, DeviceAvailability>();
const probeInflight = new Map<string, Promise<DeviceAvailability>>();

export function clearProbeCache(): void {
  cachedProbe.clear();
  probeInflight.clear();
}

function probeCacheKey(options: DeviceCreateOptions): string {
  return JSON.stringify(options);
}

function askProbeOptions(lang: AskContext['lang']): DeviceCreateOptions {
  return deviceProbeOptions(lang === 'en' ? 'en' : 'es');
}

function probeWithCap(options: DeviceCreateOptions): Promise<DeviceAvailability> {
  const key = probeCacheKey(options);
  const cached = cachedProbe.get(key);
  if (cached) return Promise.resolve(cached);
  const inflight = probeInflight.get(key);
  if (inflight) return inflight;

  let settle: (status: DeviceAvailability) => void = () => undefined;
  const promise = new Promise<DeviceAvailability>((resolve) => {
    settle = resolve;
  });
  probeInflight.set(key, promise);

  let settled = false;
  const finish = (status: DeviceAvailability, store: boolean) => {
    if (store) cachedProbe.set(key, status);
    if (settled) return;
    settled = true;
    if (!store && probeInflight.get(key) === promise) probeInflight.delete(key);
    settle(status);
  };

  const timer = setTimeout(() => finish('unavailable', false), PROBE_TIMEOUT_MS);
  void probeDeviceModel(options)
    .then((status) => {
      clearTimeout(timer);
      finish(status, true);
    })
    .catch(() => {
      clearTimeout(timer);
      finish('unavailable', false);
    })
    .finally(() => {
      if (probeInflight.get(key) === promise) probeInflight.delete(key);
    });

  return promise;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name} ${error.message}`;
  return '';
}

function statusCode(error: unknown): number | null {
  const parsed = promptErrorCode(error);
  if (parsed && /^[1-5]\d\d$/.test(parsed)) return Number(parsed);
  return null;
}

/** App Check and other client errors are not a dead network. */
export function isClientHttpError(error: unknown): boolean {
  const status = statusCode(error);
  if (status !== null && status >= 400 && status < 500) return true;
  const code = error && typeof error === 'object' ? String((error as { code?: unknown }).code ?? '') : '';
  return /permission-denied|unauthenticated|invalid-argument|failed-precondition|resource-exhausted|not-found|already-exists|out-of-range|unimplemented/i.test(
    code,
  );
}

export function shouldLatchOffline(error: unknown): boolean {
  if (isClientHttpError(error)) return false;
  if (error instanceof AiTimeoutError) return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  if (error instanceof TypeError && /fetch/i.test(error.message)) return true;
  const message = errorText(error);
  if (/failed to fetch|ERR_INTERNET_DISCONNECTED|fetch-error/i.test(message)) return true;
  const code = error && typeof error === 'object' ? String((error as { code?: unknown }).code ?? '') : '';
  return code === 'unavailable';
}

function offlineResult(context: AskContext, inputChars: number, latencyMs: number): AskResult {
  const text = offlineMessage(context.lang);
  return {
    text,
    route: 'device',
    fallbackReason: 'no_model',
    latencyMs,
    inputChars,
    outputChars: text.length,
    model: ON_DEVICE_MODEL_NAME,
    offline: true,
  };
}

function offlineMessage(lang: 'es' | 'en' | undefined): string {
  const copy = lang === 'es' ? OFFLINE_NO_MODEL.es : OFFLINE_NO_MODEL.en;
  return `${copy.title}. ${copy.body}`;
}

async function answerOnDevice(prompt: string, context: AskContext): Promise<AskResult> {
  const fullPrompt = composePrompt(prompt, context.system);
  const inputChars = fullPrompt.length;
  const confidence = normalizeConfidence(context.confidence);
  const sessionId = getSessionId();
  const thresholds = thresholdsFor(context.feature);
  const started = performance.now();
  try {
    const app = getOnDeviceFirebaseApp();
    const ai = getAI(app, { backend: new AgentPlatformBackend(vertexLocation()) });
    const model = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      ...onDeviceLanguageConfig(context.lang, true),
    }) as HybridModel;
    const result = await withTimeout(
      (signal) => model.generateContent(fullPrompt, { signal }),
      ON_DEVICE_TIMEOUT_MS,
    );
    const latencyMs = Math.max(0, Math.round(performance.now() - started));
    const text = readText(result.response);
    const plan = planRoute({
      online: false,
      high: thresholds.high,
      cloudCutoff: thresholds.cloud_cutoff,
      confidence,
      inferenceSource: 'on_device',
      deviceStatus: 'available',
      inputChars,
    });
    safeLog({
      ts: new Date().toISOString(),
      feature: context.feature,
      route: 'device',
      fallback_reason: plan.reason,
      latency_ms: latencyMs,
      input_chars: inputChars,
      output_chars: text.length,
      model: ON_DEVICE_MODEL_NAME,
      confidence,
      session_id: sessionId,
      outcome: 'ok',
      ...loggedLang(context),
      ...(context.feature === 'rsvp' ? { edited_by_guest: false } : {}),
    });
    return {
      text,
      route: 'device',
      fallbackReason: plan.reason,
      latencyMs,
      inputChars,
      outputChars: text.length,
      model: ON_DEVICE_MODEL_NAME,
    };
  } catch (error) {
    const latencyMs = Math.max(0, Math.round(performance.now() - started));
    if (isClientHttpError(error)) {
      clearOfflineLatch();
      throw error;
    }
    if (shouldLatchOffline(error)) latchOffline();
    const safe = redactGuestError(error, [fullPrompt, prompt, context.system ?? '']);
    console.warn(describeGuestFailure(safe));
    logGuestFailure(safe);
    return offlineResult(context, inputChars, latencyMs);
  }
}

async function answerOffline(prompt: string, context: AskContext): Promise<AskResult> {
  const options = askProbeOptions(context.lang);
  const cached = cachedProbe.get(probeCacheKey(options));
  if (cached !== undefined && cached !== 'available') {
    return offlineResult(context, prompt.length, 0);
  }
  const deviceStatus = cached ?? (await probeWithCap(options));
  if (deviceStatus !== 'available') {
    return offlineResult(context, prompt.length, 0);
  }
  return answerOnDevice(prompt, context);
}

function preferOnDeviceSettlement(input: {
  online: boolean;
  inferenceSource: string | undefined;
  deviceStatus: DeviceAvailability;
  inputChars: number;
  confidence: number | null;
  high: number | null;
  cloudCutoff: number | null;
}): { mode: 'prefer_on_device'; route: Route; reason: FallbackReason } {
  const route = routeFromInference(input.inferenceSource, input.deviceStatus);
  const noThreshold = input.high === null || input.cloudCutoff === null;
  if (route === 'device') {
    return {
      mode: 'prefer_on_device',
      route,
      reason: !input.online && noThreshold ? 'offline_no_threshold' : null,
    };
  }
  return {
    mode: 'prefer_on_device',
    route: 'cloud',
    reason: noThreshold
      ? 'no_threshold'
      : classifyFallback({
          route: 'cloud',
          deviceStatus: input.deviceStatus,
          inputChars: input.inputChars,
          confidence: input.confidence,
          cloudCutoff: input.cloudCutoff,
        }),
  };
}

export async function ask(prompt: string, context: AskContext): Promise<AskResult> {
  if (!isFeature(context.feature)) {
    throw new Error('feature-invalid');
  }
  if (isOfflineNow()) {
    return answerOffline(prompt, context);
  }

  const fullPrompt = composePrompt(prompt, context.system);
  const inputChars = fullPrompt.length;
  const confidence = normalizeConfidence(context.confidence);
  const sessionId = getSessionId();
  const cloudModel = cloudModelName();
  const thresholds = thresholdsFor(context.feature);
  const online = true;
  const deviceStatus = await probeWithCap(askProbeOptions(context.lang));
  const app = getFirebaseApp();
  // firebase 13 removed VertexAIBackend. AgentPlatformBackend is that Vertex / Agent Platform API.
  const ai = getAI(app, { backend: new AgentPlatformBackend(vertexLocation()) });
  let plan = planRoute({
    online,
    high: thresholds.high,
    cloudCutoff: thresholds.cloud_cutoff,
    confidence,
    deviceStatus,
    inputChars,
  });
  if (context.forceCloud && online) {
    const noThreshold = thresholds.high === null || thresholds.cloud_cutoff === null;
    plan = {
      mode: 'only_in_cloud',
      route: 'cloud',
      reason: noThreshold
        ? 'no_threshold'
        : classifyFallback({
            route: 'cloud',
            deviceStatus,
            inputChars,
            confidence,
            cloudCutoff: thresholds.cloud_cutoff,
          }),
    };
  }
  const preferDevice = context.preferOnDevice === true && context.forceCloud !== true;
  const mode = preferDevice
    ? InferenceMode.PREFER_ON_DEVICE
    : plan.mode === 'only_in_cloud'
      ? InferenceMode.ONLY_IN_CLOUD
      : plan.mode === 'only_on_device'
        ? InferenceMode.ONLY_ON_DEVICE
        : InferenceMode.PREFER_ON_DEVICE;
  const model = getGenerativeModel(ai, {
    mode,
    inCloudParams: { model: cloudModel },
    ...onDeviceLanguageConfig(context.lang, mode !== InferenceMode.ONLY_IN_CLOUD),
  }) as HybridModel;

  if (plan.mode !== 'only_in_cloud') {
    try {
      const pendingInit = model.initializeDeviceModel(() => undefined);
      void Promise.resolve(pendingInit).catch(() => undefined);
    } catch {
      // Cloud fallback still runs when the on-device model cannot start.
    }
  }

  const started = performance.now();

  try {
    const limit =
      mode === InferenceMode.ONLY_ON_DEVICE
        ? ON_DEVICE_TIMEOUT_MS
        : deviceStatus === 'available'
          ? AI_TIMEOUT_MS
          : CLOUD_TIMEOUT_MS;
    const result = await withTimeout((signal) => model.generateContent(fullPrompt, { signal }), limit);
    const latencyMs = Math.max(0, Math.round(performance.now() - started));
    const text = readText(result.response);
    let settled = planRoute({
      online,
      high: thresholds.high,
      cloudCutoff: thresholds.cloud_cutoff,
      confidence,
      inferenceSource: result.response.inferenceSource,
      deviceStatus,
      inputChars,
    });
    if (context.forceCloud && online) {
      const noThreshold = thresholds.high === null || thresholds.cloud_cutoff === null;
      settled = {
        mode: 'only_in_cloud',
        route: 'cloud',
        reason: noThreshold ? 'no_threshold' : settled.reason,
      };
    }
    if (preferDevice) {
      settled = preferOnDeviceSettlement({
        online,
        inferenceSource: result.response.inferenceSource,
        deviceStatus,
        inputChars,
        confidence,
        high: thresholds.high,
        cloudCutoff: thresholds.cloud_cutoff,
      });
    }
    const route = settled.route;
    const fallbackReason = settled.reason;
    const modelName = route === 'device' ? ON_DEVICE_MODEL_NAME : cloudModel;
    clearOfflineLatch();
    safeLog({
      ts: new Date().toISOString(),
      feature: context.feature,
      route,
      fallback_reason: fallbackReason,
      latency_ms: latencyMs,
      input_chars: inputChars,
      output_chars: text.length,
      model: modelName,
      confidence,
      session_id: sessionId,
      outcome: 'ok',
      ...loggedLang(context),
      ...(context.feature === 'rsvp' ? { edited_by_guest: false } : {}),
    });
    return {
      text,
      route,
      fallbackReason,
      latencyMs,
      inputChars,
      outputChars: text.length,
      model: modelName,
    };
  } catch (error) {
    const latencyMs = Math.max(0, Math.round(performance.now() - started));
    const route = plan.route;
    const fallbackReason = plan.reason;
    if (isClientHttpError(error)) {
      clearOfflineLatch();
    }
    if (shouldLatchOffline(error)) {
      latchOffline();
      return offlineResult(context, inputChars, latencyMs);
    }
    const errorCode = promptErrorCode(error);
    safeLog({
      ts: new Date().toISOString(),
      feature: context.feature,
      route,
      fallback_reason: fallbackReason,
      latency_ms: latencyMs,
      input_chars: inputChars,
      output_chars: 0,
      model: route === 'device' ? ON_DEVICE_MODEL_NAME : cloudModel,
      confidence,
      session_id: sessionId,
      outcome: 'error',
      ...(errorCode ? { error_code: errorCode } : {}),
      ...loggedLang(context),
      ...(context.feature === 'rsvp' ? { edited_by_guest: false } : {}),
    });
    throw error;
  }
}
