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
 * A new factor is on for this account (an authenticator's first code, or a passkey registration):
 * every approval still in its usable window is spent now, atomically, each one recorded
 * (`operator_recovery.used`, with the factor). Keyed by the ACCOUNT, never by the request's session:
 * an authenticator's first code makes Better Auth replace that session (ACA-2707 D2), and an approval
 * left open after the requester enrolled would let the inbox alone enrol another factor for days.
 * An approval past `usable_until` is left for the lapse to record (operator-recovery.ts), so it reads
 * as lapsed, not used. Returns the ids spent.
 */
export async function spendApprovedRecoveries(
  userUuid: string,
  factor: "totp" | "passkey",
): Promise<string[]> {
  const rows = await db.queryAll<{ id: string }>`
    UPDATE operator_recovery_requests SET status = 'used', used_at = now()
    WHERE user_id = ${userUuid} AND status = 'approved' AND usable_until > now()
    RETURNING id::text AS id`;
  for (const row of rows)
    await recordSecurityEvent({
      action: "operator_recovery.used",
      actorId: toPublicId("user", userUuid),
      realm: { kind: "ops", id: null },
      details: { request: row.id, factor },
    });
  return rows.map((r) => r.id);
}
