import { UniqueConstraintViolationException } from "@mikro-orm/core";

/**
 * Run an idempotent upsert, retrying once when a concurrent delivery of the same message (or
 * a sibling feed) inserted the row first — at-least-once Pub/Sub can run two handlers for one
 * key at the same time; the second attempt finds the row and updates it.
 */
export async function retryOnConflict<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= attempts || !(e instanceof UniqueConstraintViolationException)) throw e;
    }
  }
}
