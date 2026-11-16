/** A fresh idempotency key per user intent. Reuse the same key when retrying the same intent. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * The key of one user intent: "save this form", "open this case". It is made when the form opens
 * and sent with every attempt, so a retry after a failure the user could not see (a lost answer, a
 * timeout) replays the first attempt instead of doing it twice. `renew()` after success or when
 * the intent ends (the sheet is cancelled), so the next intent has its own key.
 */
export interface IntentKey {
  readonly key: string;
  renew(): string;
}

export function createIntentKey(): IntentKey {
  let key = newIdempotencyKey();
  return {
    get key() {
      return key;
    },
    renew() {
      key = newIdempotencyKey();
      return key;
    },
  };
}
