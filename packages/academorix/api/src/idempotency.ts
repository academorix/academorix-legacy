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

/**
 * The key of a resumable upload, kept in the browser's storage under `storageName` so that
 * reloading and choosing the same file again resumes it (the server replays the request). Storage
 * can be blocked: then every call gets a fresh key.
 */
export function savedIdempotencyKey(storageName: string): string {
  try {
    const saved = globalThis.localStorage?.getItem(storageName);
    if (saved) return saved;
    const fresh = newIdempotencyKey();
    globalThis.localStorage?.setItem(storageName, fresh);
    return fresh;
  } catch {
    return newIdempotencyKey();
  }
}
