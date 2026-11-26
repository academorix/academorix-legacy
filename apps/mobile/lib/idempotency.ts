import { newIdempotencyKey } from "@academorix/api";

/** A write's key together with the content it was made for. */
export type AttemptKey = { sig: string; key: string };

/**
 * The key for one write that may be retried after a lost answer: the same content keeps the same
 * key (the server files it once), edited content gets a new one. Kept in this file because the
 * query-keys check lets only `idempotency.ts` build a key by hand.
 */
export function attemptKey(previous: AttemptKey | null, sig: string): AttemptKey {
  return previous?.sig === sig ? previous : { sig, key: newIdempotencyKey() };
}
