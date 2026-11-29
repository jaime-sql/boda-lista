import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatChipAnswer } from '../features/qa/chips';
import type { WeddingInfo } from '../data/types';
import pack from '../../data/wedding_info.json';
import { ONLINE_PROBE_TIMEOUT_MS, confirmOnline, isOfflineNow, latchOffline, resetOfflineLatch } from './online';

afterEach(() => {
  resetOfflineLatch();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('offline latch', () => {
  it('stays latched when a fake online event cannot reach version.json', async () => {
    latchOffline();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(isOfflineNow()).toBe(true);
  });

  it('probes version.json immediately on online and clears the latch when it responds', async () => {
    latchOffline();
    const started = Date.now();
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"name":"boda-lista"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(isOfflineNow()).toBe(false));
    expect(Date.now() - started).toBeLessThan(500);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^\/version\.json\?t=\d+$/);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'GET', cache: 'no-store' });
    expect(isOfflineNow()).toBe(false);
  });

  it('keeps the latch when the online probe does not answer in time', async () => {
    vi.useFakeTimers();
    try {
      latchOffline();
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(ONLINE_PROBE_TIMEOUT_MS);
      expect(isOfflineNow()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries five seconds later and clears the latch on the first ok response', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(new Response('{"name":"boda-lista"}', { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      latchOffline();
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(isOfflineNow()).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.advanceTimersByTimeAsync(0);
      expect(isOfflineNow()).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not clear the latch on a 404', async () => {
    latchOffline();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('missing', { status: 404 })));
    await expect(confirmOnline()).resolves.toBe(false);
    expect(isOfflineNow()).toBe(true);
  });

  it('clears the latch only after the connectivity probe succeeds', async () => {
    latchOffline();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{"name":"boda-lista"}', { status: 200 })),
    );
    const ok = await confirmOnline();
    expect(ok).toBe(true);
    expect(isOfflineNow()).toBe(false);
  });

  it('still answers quick chips while latched', () => {
    latchOffline();
    expect(isOfflineNow()).toBe(true);
    const answer = formatChipAnswer(pack as WeddingInfo, 'schedule', 'en');
    expect(answer).toContain('Schedule:');
    expect(answer).toContain('Ceremony');
  });
});
