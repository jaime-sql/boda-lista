import { AgentPlatformBackend, getAI, getGenerativeModel, InferenceMode } from 'firebase/ai';
import { probeDeviceModel, type DeviceAvailability } from './device';
import { OFFLINE_NO_MODEL } from '../lib/guestFailure';
import { classifyFallback, cloudModelName, normalizeConfidence, ON_DEVICE_MODEL_NAME, planRoute } from './fallback';
import { thresholdsFor } from '../config/confidence';
import type { AskContext, AskResult, Feature, PromptLog } from './types';
import { FEATURES } from './types';
import { rememberPromptLog } from '../debug/sessionLog';
import { getFirebaseApp } from '../firebase/client';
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
  void writePromptLog(entry)
    .then((id) => {
      rememberPromptLog(id, entry);
    })
    .catch(() => {
      console.error('prompt_logs write failed');
    });
}

const PROBE_TIMEOUT_MS = 1000;
let cachedProbe: DeviceAvailability | null = null;

export function clearProbeCache(): void {
  cachedProbe = null;
}

function probeWithCap(): Promise<DeviceAvailability> {
  if (cachedProbe) return Promise.resolve(cachedProbe);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('unavailable'), PROBE_TIMEOUT_MS);
    void probeDeviceModel()
      .then((status) => {
        clearTimeout(timer);
        cachedProbe = status;
        resolve(status);
      })
      .catch(() => {
        clearTimeout(timer);
        cachedProbe = 'unavailable';
        resolve('unavailable');
      });
  });
}

function isNetworkFailure(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : '';
  if (error instanceof TypeError && /failed to fetch/i.test(error.message)) return true;
  if (/ERR_INTERNET_DISCONNECTED|fetch-error|network/i.test(message)) return true;
  if (error && typeof error === 'object') {
    const code = String((error as { code?: unknown }).code ?? '');
    if (/fetch-error|network/i.test(code)) return true;
  }
  return false;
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
  };
}

function offlineMessage(lang: 'es' | 'en' | undefined): string {
  const copy = lang === 'es' ? OFFLINE_NO_MODEL.es : OFFLINE_NO_MODEL.en;
  return `${copy.title}. ${copy.body}`;
}

export async function ask(prompt: string, context: AskContext): Promise<AskResult> {
  if (!isFeature(context.feature)) {
    throw new Error('feature-invalid');
  }

  const fullPrompt = composePrompt(prompt, context.system);
  const inputChars = fullPrompt.length;
  const confidence = normalizeConfidence(context.confidence);
  const sessionId = getSessionId();
  const cloudModel = cloudModelName();
  const thresholds = thresholdsFor(context.feature);
  const online = !isOfflineNow();
  if (!online) {
    const settled = offlineResult(context, inputChars, 0);
    safeLog({
      ts: new Date().toISOString(),
      feature: context.feature,
      route: 'device',
      fallback_reason: 'no_model',
      latency_ms: 0,
      input_chars: inputChars,
      output_chars: settled.outputChars,
      model: ON_DEVICE_MODEL_NAME,
      confidence,
      session_id: sessionId,
      outcome: 'error',
      error_code: 'offline',
      ...loggedLang(context),
      ...(context.feature === 'rsvp' ? { edited_by_guest: false } : {}),
    });
    return settled;
  }
  const deviceStatus = await probeWithCap();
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
  const mode =
    plan.mode === 'only_in_cloud'
      ? InferenceMode.ONLY_IN_CLOUD
      : plan.mode === 'only_on_device'
        ? InferenceMode.ONLY_ON_DEVICE
        : InferenceMode.PREFER_ON_DEVICE;
  const model = getGenerativeModel(ai, {
    mode,
    inCloudParams: { model: cloudModel },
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
    const limit = deviceStatus === 'available' ? AI_TIMEOUT_MS : CLOUD_TIMEOUT_MS;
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
    const timedOut = error instanceof AiTimeoutError;
    const network = isNetworkFailure(error);
    if (timedOut || network) {
      latchOffline();
      const settled = offlineResult(context, inputChars, latencyMs);
      safeLog({
        ts: new Date().toISOString(),
        feature: context.feature,
        route: 'device',
        fallback_reason: 'no_model',
        latency_ms: latencyMs,
        input_chars: inputChars,
        output_chars: settled.outputChars,
        model: ON_DEVICE_MODEL_NAME,
        confidence,
        session_id: sessionId,
        outcome: 'error',
        error_code: timedOut ? 'timeout' : 'offline',
        ...loggedLang(context),
        ...(context.feature === 'rsvp' ? { edited_by_guest: false } : {}),
      });
      return settled;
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
