let offlineLatched = typeof navigator !== 'undefined' && navigator.onLine === false;
let listening = false;

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', () => {
    offlineLatched = true;
  });
  window.addEventListener('online', () => {
    offlineLatched = false;
  });
}

/** True after an offline event until a later online event, or when the browser reports offline. */
export function isOfflineNow(): boolean {
  listen();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return offlineLatched;
}
