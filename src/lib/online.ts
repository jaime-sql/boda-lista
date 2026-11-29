type Listener = () => void;

const listeners = new Set<Listener>();
/** A hung probe must not keep the banner up after the network is really back. */
export const ONLINE_PROBE_TIMEOUT_MS = 2_000;
let latched = typeof navigator !== 'undefined' && navigator.onLine === false;
let listening = false;
let probeRunning = false;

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
  if (latched) return;
  latched = true;
  notify();
}

export function clearOfflineLatch(): void {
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
  const request = fetchImpl('/version.json', {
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

/** The browser 'online' event is not proof of a network. Probe at once. */
function probeNow(): void {
  if (probeRunning) return;
  probeRunning = true;
  void confirmOnline().finally(() => {
    probeRunning = false;
  });
}

export function resetOfflineLatch(): void {
  latched = false;
  probeRunning = false;
}

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', () => {
    latchOffline();
  });
  window.addEventListener('online', () => {
    probeNow();
  });
}
