export const CHUNK_RELOAD_KEY = 'boda-lista.chunk-reload';

const CHUNK_ERROR = /vite:preloadError|dynamically imported module|chunk|Loading CSS chunk|Importing a module script failed/i;

export function isChunkLoadError(value: unknown): boolean {
  if (!value) return false;
  if (typeof value === 'string') return CHUNK_ERROR.test(value);
  if (value instanceof Error) return CHUNK_ERROR.test(`${value.name} ${value.message}`);
  if (typeof value === 'object' && 'message' in value) {
    return CHUNK_ERROR.test(String((value as { message?: unknown }).message ?? ''));
  }
  return false;
}

/** Reloads once after a stale chunk. A second failure in the same tab does not reload again. */
export function reloadOnceOnChunkError(storage: Storage, reload: () => void): boolean {
  if (storage.getItem(CHUNK_RELOAD_KEY) === '1') return false;
  storage.setItem(CHUNK_RELOAD_KEY, '1');
  reload();
  return true;
}

export function clearChunkReloadGuard(storage: Storage = sessionStorage): void {
  storage.removeItem(CHUNK_RELOAD_KEY);
}

export function installChunkReloadGuard(storage: Storage = sessionStorage, reload: () => void = () => location.reload()): void {
  const recover = (value: unknown) => {
    if (!isChunkLoadError(value)) return;
    reloadOnceOnChunkError(storage, reload);
  };
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    reloadOnceOnChunkError(storage, reload);
  });
  window.addEventListener('error', (event) => {
    recover(event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (!isChunkLoadError(event.reason)) return;
    event.preventDefault();
    reloadOnceOnChunkError(storage, reload);
  });
}
