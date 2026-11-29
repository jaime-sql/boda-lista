import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatChipAnswer } from '../features/qa/chips';
import type { WeddingInfo } from '../data/types';
import pack from '../../data/wedding_info.json';
import { confirmOnline, isOfflineNow, latchOffline, resetOfflineLatch } from './online';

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
