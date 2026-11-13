/*
 * Match Day's offline event queue on the device (app/match/[fixtureId]/mode.tsx): one
 * AsyncStorage entry per fixture holding athlete ids, event kinds and minutes — an `injury_flag`
 * among them says which child was flagged injured, when — so it belongs to the person signed in.
 * Note text is never stored (`persistableMatchQueue`). Sign-out drops every fixture's entry
 * (session.tsx → `resetPerUserState`), so the next person on a shared phone reads nothing; an
 * academy switch keeps them, paused, like the offline mutation queue. Kept free of React Native
 * imports so it is unit-tested in node; the device storage is passed in.
 */

export const MATCH_QUEUE_PREFIX = "academorix.match.queue.";

/** The storage key of one fixture's queue. */
export const matchQueueKey = (fixtureId: string) => `${MATCH_QUEUE_PREFIX}${fixtureId}`;

/** The subset of AsyncStorage this needs. */
export interface MatchQueueStorage {
  getAllKeys(): Promise<readonly string[]>;
  multiRemove(keys: readonly string[]): Promise<void>;
}

/** Drop every fixture's stored queue; answers how many were removed. */
export async function wipeMatchQueues(storage: MatchQueueStorage): Promise<number> {
  const keys = (await storage.getAllKeys()).filter((k) => k.startsWith(MATCH_QUEUE_PREFIX));
  if (keys.length) await storage.multiRemove(keys);
  return keys.length;
}
