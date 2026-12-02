import { warn } from "encore.dev/log";

import { db } from "../../../database/database";

/*
 * The one read of member recovery (ACA-2768, migration 50) that the auth handler's factor
 * enforcement (factor-enforcement.ts) and `GET /identity/me/security` (security.ts) need. Apart from
 * member-recovery.ts, which reaches other services' clients, so the auth handler's imports stay
 * small and acyclic.
 */

/** The later of two optional moments (null when both are). */
export function laterOf(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/**
 * When the set-up window of the account's completed recovery closes (account-wide: the member
 * recovered their own account, not one academy's membership); null when no window is open. An
 * unreadable table answers null: the window then simply isn't forced, and the academy's own factor
 * policy applies as before (enrolment itself is allowed anyway: the account has no factor left).
 */
export async function recoveryEnrolUntilOf(userUuid: string): Promise<Date | null> {
  try {
    const row = await db.queryRow<{ at: Date | null }>`
      SELECT max(enrol_until) AS at FROM member_recovery_requests
      WHERE user_id = ${userUuid} AND status = 'completed' AND enrol_until > now()`;
    return row?.at ? new Date(row.at) : null;
  } catch (e) {
    warn("member recovery: set-up window unreadable", {
      error: e instanceof Error ? e.name : "error",
    });
    return null;
  }
}
