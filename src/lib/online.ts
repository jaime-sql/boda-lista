type Listener = () => void;

const listeners = new Set<Listener>();
const PROBE_GAP_MS = 20_000;
let latched = typeof navigator !== 'undefined' && navigator.onLine === false;
let listening = false;
let probeRunning = false;
let probeTimer: ReturnType<typeof setTimeout> | null = null;
let lastProbeAt = 0;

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

/** One connectivity check. A failure leaves the latch set. */
export function confirmOnline(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  return fetchImpl('/version.json', { method: 'GET', cache: 'no-store' })
    .then((response) => {
      if (!response.ok) return false;
      clearOfflineLatch();
      return true;
    })
    .catch(() => false);
}

function scheduleProbe(): void {
  if (probeRunning || probeTimer !== null) return;
  const wait = Math.max(0, PROBE_GAP_MS - (Date.now() - lastProbeAt));
  probeTimer = setTimeout(() => {
    probeTimer = null;
    if (probeRunning) return;
    probeRunning = true;
    lastProbeAt = Date.now();
    void confirmOnline().finally(() => {
      probeRunning = false;
    });
  }, wait);
}

export function resetOfflineLatch(): void {
  latched = false;
  lastProbeAt = 0;
  if (probeTimer !== null) {
    clearTimeout(probeTimer);
    probeTimer = null;
  }
  probeRunning = false;
}

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', () => {
    latchOffline();
  });
  window.addEventListener('online', () => {
    scheduleProbe();
  });
}
