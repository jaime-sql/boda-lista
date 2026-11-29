type Listener = () => void;

const listeners = new Set<Listener>();
/** A hung probe must not keep the banner up after the network is really back. */
export const ONLINE_PROBE_TIMEOUT_MS = 2_000;
/** While the latch is set, try again on this cadence. One timer, never two probes at once. */
export const ONLINE_PROBE_RETRY_MS = 5_000;
let latched = typeof navigator !== 'undefined' && navigator.onLine === false;
let listening = false;
let probeRunning = false;
let probeQueued = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** Offline when the browser says so, or after a real network failure until a probe or AI call succeeds. */
export function isOfflineNow(): boolean {
  listen();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return latched;
}

export function latchOffline(): void {
  listen();
  const already = latched;
  latched = true;
  if (!already) notify();
  scheduleRetry();
}

export function clearOfflineLatch(): void {
  stopRetry();
  if (!latched) return;
  latched = false;
  notify();
}

export function subscribeOffline(listener: Listener): () => void {
  listen();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One connectivity check. A failure or a timeout leaves the latch set. */
export function confirmOnline(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = ONLINE_PROBE_TIMEOUT_MS,
): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, timeoutMs);
  });
  const request = fetchImpl(`/version.json?t=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
    signal: controller.signal,
  })
    .then((response) => {
      if (!response.ok) return false;
      clearOfflineLatch();
      return true;
    })
    .catch(() => false);
  return Promise.race([request, timedOut]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function stopRetry(): void {
  if (retryTimer === null) return;
  clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleRetry(): void {
  if (!latched || retryTimer !== null || probeRunning) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (latched) void runProbe();
  }, ONLINE_PROBE_RETRY_MS);
}

/** One probe. A request already in flight is not started again. */
function runProbe(): void {
  if (probeRunning) {
    probeQueued = true;
    return;
  }
  probeRunning = true;
  probeQueued = false;
  stopRetry();
  void confirmOnline().finally(() => {
    probeRunning = false;
    if (!latched) return;
    if (probeQueued) {
      probeQueued = false;
      void runProbe();
      return;
    }
    scheduleRetry();
  });
}

export function resetOfflineLatch(): void {
  stopRetry();
  latched = false;
  probeRunning = false;
  probeQueued = false;
}

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', () => {
    latchOffline();
  });
  window.addEventListener('online', () => {
    void runProbe();
  });
}
