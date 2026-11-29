import { addDoc, collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import { getFirestoreDb } from '../../firebase/client';
import { isOfflineNow } from '../../lib/online';
import { settleWrite, type SaveOutcome } from '../../lib/queuedWrite';
import type { SongEnergy, SongExtraction } from './parse';

export const SONG_LIMITS = {
  title: 120,
  artist: 120,
  dedicatedTo: 80,
  message: 280,
  rawText: 500,
} as const;

export interface SongDedicationInput {
  dedicated_to?: string | null;
  dedication_message?: string | null;
}

export interface SavedSong {
  household_id: string;
  slot: number; // 1, 2, or 3 — position on the RSVP form
  title: string | null;
  artist: string | null;
  energy: SongEnergy | null;
  ambiguous: boolean;
  raw_text: string;
  ts: string;
  dedicated_to?: string | null;
  dedication_message?: string | null;
}

/** Invite codes and session ids both have to satisfy the songs rules. */
export function songHouseholdId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
  return cleaned.length >= 4 ? cleaned : 'guest-live';
}

function clampField(value: string | null, maxLength: number): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

/** Converts an extracted song request into a Firestore-valid SavedSong document. */
export function toSavedSong(
  householdId: string,
  slot: number,
  extraction: SongExtraction,
  rawText: string,
  dedication?: SongDedicationInput,
): SavedSong {
  const safeSlot = Math.min(3, Math.max(1, Math.trunc(slot)));
  const dedicatedTo = clampField(dedication?.dedicated_to ?? null, SONG_LIMITS.dedicatedTo);
  const message = clampField(dedication?.dedication_message ?? null, SONG_LIMITS.message);
  const record: SavedSong = {
    household_id: householdId.trim(),
    slot: safeSlot,
    title: extraction.ambiguous ? null : clampField(extraction.title, SONG_LIMITS.title),
    artist: clampField(extraction.artist, SONG_LIMITS.artist),
    energy: extraction.energy,
    ambiguous: extraction.ambiguous,
    raw_text: rawText.trim().slice(0, SONG_LIMITS.rawText),
    ts: new Date().toISOString(),
  };
  if (dedicatedTo) record.dedicated_to = dedicatedTo;
  if (message) record.dedication_message = message;
  return record;
}

export async function saveSong(record: SavedSong): Promise<SaveOutcome> {
  if (import.meta.env.VITE_E2E === 'true') return isOfflineNow() ? 'queued' : 'saved';
  return settleWrite(async () => {
    const db = getFirestoreDb();
    await addDoc(collection(db, 'songs'), { ...record });
  });
}

export async function fetchSongs(): Promise<SavedSong[]> {
  const db = getFirestoreDb();
  const snap = await getDocs(query(collection(db, 'songs'), orderBy('ts', 'asc')));
  return snap.docs.map((doc) => doc.data() as SavedSong);
}

export async function fetchSongsByHousehold(householdId: string): Promise<SavedSong[]> {
  const db = getFirestoreDb();
  const snap = await getDocs(
    query(collection(db, 'songs'), where('household_id', '==', householdId)),
  );
  return snap.docs
    .map((doc) => doc.data() as SavedSong)
    .sort((a, b) => a.slot - b.slot);
}
