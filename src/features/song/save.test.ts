import { afterEach, describe, expect, it, vi } from 'vitest';
import { latchOffline, resetOfflineLatch } from '../../lib/online';
import { SAVE_WAIT_MS } from '../../lib/queuedWrite';
import { saveSong, type SavedSong } from './save';

const addDoc = vi.hoisted(() => vi.fn(() => new Promise(() => undefined)));

vi.mock('firebase/firestore', () => ({
  addDoc,
  collection: vi.fn(() => ({ path: 'songs' })),
  getDocs: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
}));

vi.mock('../../firebase/client', () => ({
  getFirestoreDb: vi.fn(() => ({ name: 'db' })),
}));

const record: SavedSong = {
  household_id: 'FAM-24',
  slot: 1,
  title: 'Vivir mi vida',
  artist: null,
  energy: null,
  ambiguous: false,
  raw_text: 'Play Vivir mi vida for my sister Karla',
  ts: '2026-11-29T18:00:00.000Z',
  dedicated_to: 'Karla',
  dedication_message: 'she just got engaged',
};

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

afterEach(() => {
  resetOfflineLatch();
  setOnline(true);
  addDoc.mockReset();
  addDoc.mockImplementation(() => new Promise(() => undefined));
  vi.useRealTimers();
});

describe('saveSong', () => {
  it('returns immediately when offline even if addDoc never resolves', async () => {
    setOnline(false);
    const started = Date.now();
    await expect(saveSong(record)).resolves.toBe('queued');
    expect(Date.now() - started).toBeLessThan(50);
    expect(addDoc).toHaveBeenCalledOnce();
  });

  it('returns immediately when the offline latch is set and does not write twice', async () => {
    setOnline(true);
    latchOffline();
    await expect(saveSong(record)).resolves.toBe('queued');
    await expect(saveSong({ ...record, slot: 2 })).resolves.toBe('queued');
    expect(addDoc).toHaveBeenCalledTimes(2);
  });

  it('stops waiting after the cap when the server never acks and does not retry', async () => {
    vi.useFakeTimers();
    setOnline(true);
    const pending = saveSong(record);
    await vi.advanceTimersByTimeAsync(SAVE_WAIT_MS);
    await expect(pending).resolves.toBe('queued');
    expect(addDoc).toHaveBeenCalledOnce();
  });

  it('resolves saved when the write acks and surfaces a rejection once', async () => {
    setOnline(true);
    addDoc.mockResolvedValueOnce({ id: 'song-1' });
    await expect(saveSong(record)).resolves.toBe('saved');

    addDoc.mockRejectedValueOnce(new Error('permission-denied'));
    await expect(saveSong(record)).rejects.toThrow('permission-denied');
    expect(addDoc).toHaveBeenCalledTimes(2);
  });
});
