/** Writes carry an idempotency key; a replay returns the first result. */
export interface Idempotent {
  idempotencyKey: string;
}

/** A fresh idempotency key per user intent. Reuse the same key when retrying the same intent. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
