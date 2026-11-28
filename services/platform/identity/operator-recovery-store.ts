import { toPublicId } from "@academorix/db";

import { db } from "./db";
import { recoveryLetsSessionEnrol, recoveryStatusOf } from "./operator-recovery-rule";
import { recordSecurityEvent } from "./security-events-store";

/*
 * The part of operator recovery the Better Auth guards read (operator-sign-in.ts,
 * backup-codes-plugin.ts): no Encore API here, so a plugin can import it. The endpoints are in
 * operator-recovery.ts; the rules in operator-recovery-rule.ts.
 */

/**
 * The approved recovery that lets this session enrol a new factor, or null (see
 * `recoveryLetsSessionEnrol`). Read fresh every time; an unreadable table answers null (fail
 * closed: nothing extra is allowed).
 */
export async function usableRecoveryFor(
  userUuid: string,
  sessionCreatedAt: Date | string,
  now = Date.now(),
): Promise<string | null> {
  try {
    const row = await db.queryRow<{
      id: string;
      status: string;
      decided_at: Date | null;
      usable_until: Date | null;
    }>`
      SELECT id, status, decided_at, usable_until FROM operator_recovery_requests
      WHERE user_id = ${userUuid} AND status = 'approved'
      ORDER BY decided_at DESC LIMIT 1`;
    if (!row) return null;
    return recoveryLetsSessionEnrol({
      status: recoveryStatusOf(row.status),
      decidedAt: row.decided_at,
      usableUntil: row.usable_until,
      sessionCreatedAt,
      now,
    })
      ? row.id
      : null;
  } catch {
    return null;
  }
}

/**
 * The approval was used: one new factor was enrolled with it. Atomic (only an approved, unused
 * request moves), and recorded.
 */
export async function markRecoveryUsed(requestId: string, userUuid: string): Promise<void> {
  const row = await db.queryRow<{ id: string }>`
    UPDATE operator_recovery_requests SET status = 'used', used_at = now()
    WHERE id = ${requestId} AND user_id = ${userUuid} AND status = 'approved'
    RETURNING id`;
  if (row)
    await recordSecurityEvent({
      action: "operator_recovery.used",
      actorId: toPublicId("user", userUuid),
      realm: { kind: "ops", id: null },
      details: { request: requestId },
    });
}
