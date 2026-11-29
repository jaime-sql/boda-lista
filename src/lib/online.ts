type Listener = () => void;

const listeners = new Set<Listener>();
let latched = typeof navigator !== 'undefined' && navigator.onLine === false;
let listening = false;

function notify(): void {
  listeners.forEach((listener) => listener());
}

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

/** Confirms the network with a non-cached request. A failure leaves the latch set. */
export function confirmOnline(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  return fetchImpl('/version.json', { method: 'GET', cache: 'no-store' })
    .then((response) => {
      if (!response.ok) return false;
      clearOfflineLatch();
      return true;
    })
    .catch(() => false);
}

export function resetOfflineLatch(): void {
  latched = false;
}

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', () => {
    latchOffline();
  });
  window.addEventListener('online', () => {
    void confirmOnline();
  });
}
