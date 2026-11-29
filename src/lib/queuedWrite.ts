import { isOfflineNow } from './online';

export const SAVE_WAIT_MS = 5000;

export type SaveOutcome = 'saved' | 'queued';

function logWriteFailure(): void {
  console.error('firestore write failed');
}

/**
 * Starts one Firestore write. Offline, the promise is not awaited because a
 * persistent cache does not resolve until the server acks. Online, wait up to
 * `waitMs` and then treat a slow ack as queued. The write is never started twice.
 */
export async function settleWrite(
  start: () => Promise<unknown>,
  waitMs = SAVE_WAIT_MS,
): Promise<SaveOutcome> {
  const write = start();
  if (isOfflineNow()) {
    void write.catch(logWriteFailure);
    return 'queued';
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      write.then(() => 'saved' as const),
      new Promise<SaveOutcome>((resolve) => {
        timer = setTimeout(() => {
          void write.catch(logWriteFailure);
          resolve('queued');
        }, waitMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
