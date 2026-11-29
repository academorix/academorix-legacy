/** The identity session's query key (the shell reads it; sign-in and sign-out invalidate it). */
export const SESSION_KEY = ["ops", "identity"] as const;

/** The part of a query client the sign-out needs (so the rule is tested without React). */
export interface SessionCache {
  setQueryData(key: readonly unknown[], data: null): unknown;
  removeQueries(filters: { predicate: (query: { queryKey: readonly unknown[] }) => boolean }): void;
}

const isSessionKey = (key: readonly unknown[]): boolean =>
  key.length === SESSION_KEY.length && SESSION_KEY.every((part, i) => key[i] === part);

/**
 * After the server ended the session: the shell's session query becomes "signed out" at once, so
 * the sign-in screen shows, and everything else read as that operator is dropped.
 *
 * The session entry is written, not removed. Clearing the whole cache (what this replaced) left
 * the shell's observer holding the old "signed in" answer with nothing left to invalidate, so
 * the page stayed where it was after a successful sign-out.
 */
export function endSessionCache(cache: SessionCache): void {
  cache.setQueryData(SESSION_KEY, null);
  cache.removeQueries({ predicate: (q) => !isSessionKey(q.queryKey) });
}

const field = (e: unknown, key: string): unknown =>
  e !== null && typeof e === "object" ? (e as Record<string, unknown>)[key] : undefined;

/** The server answered that there is no session to end: it is already over. */
const alreadyEnded = (e: unknown): boolean =>
  field(e, "code") === "unauthenticated" || field(e, "status") === 401;

/**
 * Every way out of Ops (the menu, the gate, the lock screen, the operator maximum age) ends the
 * same way (ACA-2432): the server ends the session, then the page forgets it (the session entry
 * becomes "signed out", everything read as that operator is dropped) and goes to the sign-in
 * address. A session the server says is already gone ends the same way. Any other failure (offline,
 * a server error) changes nothing here: the session may still be live on the server, so the page
 * does not pretend it is signed out ("failed"; the caller says so).
 */
export async function endSession(deps: {
  signOut: () => Promise<void>;
  cache: SessionCache;
  toSignIn: () => void;
}): Promise<"ended" | { failed: unknown }> {
  try {
    await deps.signOut();
  } catch (e) {
    if (!alreadyEnded(e)) return { failed: e };
  }
  endSessionCache(deps.cache);
  deps.toSignIn();
  return "ended";
}
