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
