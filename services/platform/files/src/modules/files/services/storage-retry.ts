import { ObjectNotFound } from "encore.dev/storage/objects";

/*
 * Storage deletes run with no database transaction open (F34, ACA-1700): a slow or failing
 * bucket must not hold a connection. Each delete is retried here a few times before it counts as
 * failed, and an object already gone counts as removed, so a retry after a half-finished run
 * finishes. Callers mark the rows `removing` first (one short transaction) and drop them only in
 * a second short transaction after the bucket answered, so no row is ever served while its
 * object is gone.
 */

/** A file row whose objects are being deleted: never signed, attached or scanned again. */
export const REMOVING_STATUS = "removing";

/** Tries per storage call (the first plus two retries). */
export const STORAGE_ATTEMPTS = 3;

/** Waits before each retry, in milliseconds. */
const BACKOFF_MS = [100, 400] as const;

export const isObjectNotFound = (e: unknown): boolean =>
  e instanceof ObjectNotFound || (e as Error | undefined)?.name === "ObjectNotFound";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run one storage delete, retrying a failure. An object already gone is done; after the last
 * attempt the last error is thrown, for the caller to report or to log as best-effort.
 */
export async function withStorageRetry(
  op: () => Promise<unknown>,
  attempts: number = STORAGE_ATTEMPTS,
): Promise<void> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(BACKOFF_MS[Math.min(i - 1, BACKOFF_MS.length - 1)]!);
    try {
      await op();
      return;
    } catch (e) {
      if (isObjectNotFound(e)) return;
      last = e;
    }
  }
  throw last;
}
