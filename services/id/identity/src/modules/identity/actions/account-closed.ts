/**
 * Whether an account is closed: its owner asked for it to be deleted, it was erased, or it was
 * merged into another account (ACA-2769, the account-deletion adversarial verify).
 *
 * The authHandler asks this for every credential but an API key (api-key-lookup.ts answers the same
 * question in its own query) and a support session (support access has its own rule). It closes
 * the gaps the deletion's other steps leave while the platform's revoked-before switch
 * (`identity.tokenRevocationCheck`, token-revocation.ts) is off in production:
 *
 *   - an access JWT minted before the request is checked by signature only, so it worked on for
 *     up to its ten minutes after the person's sessions were deleted (enough to accept a pending
 *     staff invite in another academy, or to create an academy);
 *   - a session created at the same moment as the request (a sign-in, or a child session made by a
 *     console handoff or a custom-host exchange) could commit after the request deleted every
 *     session, and outlive it.
 *
 * The markers only ever move one way (nothing clears `deletion_requested_at`, `erased_at` or
 * `merged_into`), so an answer is cached per instance for at most {@link ACCOUNT_CLOSED_TTL_MS};
 * the deletion drops its own instance's entry at once. A user with no row is closed. A read that
 * fails throws: the caller refuses the credential (never open).
 */

import { db } from "../../../database/database";

/** How long one instance trusts an answer: another instance's deletion is seen within this. */
export const ACCOUNT_CLOSED_TTL_MS = 5_000;

/** Entries kept per instance before the cache starts over (a bound, not a tuning knob). */
const MAX_ENTRIES = 10_000;

const cache = new Map<string, { closed: boolean; at: number }>();

/**
 * True when the account (the Better Auth user id, a uuid) asked for deletion, was erased, was
 * merged into another account, or does not exist. Cached for at most {@link ACCOUNT_CLOSED_TTL_MS}.
 * Throws when it can't be read.
 */
export async function accountClosed(userUuid: string, now = Date.now()): Promise<boolean> {
  const hit = cache.get(userUuid);
  if (hit && now - hit.at < ACCOUNT_CLOSED_TTL_MS) return hit.closed;
  const row = await db.queryRow<{ closed: boolean }>`
    SELECT ("deletion_requested_at" IS NOT NULL OR "erased_at" IS NOT NULL
            OR merged_into IS NOT NULL) AS closed
      FROM "user" WHERE id = ${userUuid}`;
  const closed = row ? row.closed === true : true;
  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(userUuid, { closed, at: now });
  return closed;
}

/** Drop this instance's answer for one account (it was just closed here), or every answer (tests). */
export function forgetAccountClosed(userUuid?: string): void {
  if (userUuid) cache.delete(userUuid);
  else cache.clear();
}
