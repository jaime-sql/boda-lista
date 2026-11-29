const SONG_LIST = /\b(?:canciones|songs)\s*:\s*([^\n]+)/i;

/** Pulls up to three song lines from a "Canciones:" or "Songs:" list in the RSVP text. */
export function songsMentionedInReply(text: string): string[] {
  const match = SONG_LIST.exec(text);
  if (!match?.[1]) return [];
  const list = match[1].split(/[.!?]/)[0]?.trim() ?? '';
  if (!list) return [];
  return list
    .split(/\s*,\s*/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 3);
}
