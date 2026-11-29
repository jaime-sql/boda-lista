import { describe, expect, it, vi } from 'vitest';
import { clearChunkReloadGuard, isChunkLoadError, reloadOnceOnChunkError, CHUNK_RELOAD_KEY } from './chunkReload';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => data.delete(key),
    setItem: (key, value) => data.set(key, value),
  };
}

describe('chunk reload guard', () => {
  it('reloads once and ignores the next stale-chunk failure in the same tab', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(reloadOnceOnChunkError(storage, reload)).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBe('1');
    expect(reloadOnceOnChunkError(storage, reload)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
    clearChunkReloadGuard(storage);
    expect(reloadOnceOnChunkError(storage, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('recognizes vite preload errors and dynamic import failures', () => {
    expect(isChunkLoadError(new Event('vite:preloadError'))).toBe(false);
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/index-abc.js'))).toBe(true);
    expect(isChunkLoadError('vite:preloadError')).toBe(true);
    expect(isChunkLoadError(new Error('firebase-config-missing'))).toBe(false);
  });
});