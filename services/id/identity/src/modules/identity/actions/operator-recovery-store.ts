import { toPublicId, uuidv7 } from "@academorix/db";
import type { Transaction } from "encore.dev/storage/sqldb";
import { support } from "~encore/clients";

import {
  activatePendingBackupCodesIn,
  issueBackupCodesIn,
  unusedBackupCodesIn,
} from "./backup-codes";
import { db } from "../../../database/database";
import { recoveryLetsSessionEnrol, recoveryStatusOf } from "./operator-recovery-rule";
import { recordSecurityEventIn } from "../../security/services/security-events-store.service";

/*
 * The part of operator recovery the Better Auth guards and hooks read (operator-sign-in.ts,
 * backup-codes-plugin.ts, better-auth.ts): no Encore API here, so a plugin can import it. The
 * endpoints are in operator-recovery.ts; the rules in operator-recovery-rule.ts.
 *
 * ACA-2707 D4:
 *   - a request that turns a factor on (an authenticator's first code, a passkey registration)
 *     spends every usable approval of the account, records `operator_recovery.used`, and makes the
 *     account's backup codes, all in ONE transaction (`settleFactorOn`); two such requests at once
 *     spend it exactly once;
 *   - "turned on" for an authenticator means THIS request found two-step off and left it on
 *     (`noteTotpTurningOn` before the route, `settleFactorOn` after), never "pending codes exist";
 *   - a session that is the next sign-in after an approval, or any operator's new session, drops an
 *     authenticator set-up that was started and never confirmed (`dropStaleTotpSetUp`), so the only
 *     set-up its first code can turn on is one made, with its codes, after the session began.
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
 * Spend, inside the caller's transaction, every approval of the account still in its usable window,
 * each one recorded (`operator_recovery.used`, with the factor) in that same transaction. Keyed by
 * the ACCOUNT, never by the request's session: an authenticator's first code makes Better Auth
 * replace that session (ACA-2707 D2). The guarded UPDATE takes each row once: a second transaction
 * waits on the row and then finds it no longer approved. An approval past `usable_until` is left for
 * the lapse to record (operator-recovery.ts), so it reads as lapsed, not used.
 */
async function spendApprovedRecoveriesIn(
  tx: Transaction,
  userUuid: string,
  factor: "totp" | "passkey",
): Promise<string[]> {
  const rows = await tx.queryAll<{ id: string }>`
    UPDATE operator_recovery_requests SET status = 'used', used_at = now()
    WHERE user_id = ${userUuid} AND status = 'approved' AND usable_until > now()
    RETURNING id::text AS id`;
  for (const row of rows)
    await recordSecurityEventIn(tx, {
      action: "operator_recovery.used",
      actorId: toPublicId("user", userUuid),
      realm: { kind: "ops", id: null },
      details: { request: row.id, factor },
    });
  return rows.map((r) => r.id);
}

/** `spendApprovedRecoveriesIn` in its own transaction. Returns the ids spent. */
export async function spendApprovedRecoveries(
  userUuid: string,
  factor: "totp" | "passkey",
): Promise<string[]> {
  const tx = await db.begin();
  try {
    const ids = await spendApprovedRecoveriesIn(tx, userUuid, factor);
    await tx.commit();
    return ids;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** The verification-table identifier of "this account's two-step was off when a first code came". */
const turningOnKey = (userUuid: string): string => `academorix:totp-turning-on:${userUuid}`;

/** How long a "two-step was off" note lives (a first code is typed within seconds of reading it). */
const TURNING_ON_TTL_SECONDS = 10 * 60;

/**
 * Before `/two-factor/verify-totp` on a session: note that this account's two-step is OFF and an
 * unconfirmed set-up exists, i.e. the code, if right, turns two-step on (Better Auth then marks the
 * set-up verified, enables two-step and replaces the session). `settleFactorOn` claims the note
 * after a successful answer. A code for an authenticator already on notes nothing. The note is a row
 * in Better Auth's own `verification` table (written and read only here).
 */
export async function noteTotpTurningOn(userUuid: string): Promise<void> {
  await db.exec`
    INSERT INTO verification (id, identifier, value, "expiresAt")
    SELECT ${uuidv7()}, ${turningOnKey(userUuid)}, t.id,
           now() + make_interval(secs => ${TURNING_ON_TTL_SECONDS})
    FROM "twoFactor" t JOIN "user" u ON u.id = t."userId"
    WHERE t."userId" = ${userUuid} AND t.verified IS NOT TRUE
      AND u."twoFactorEnabled" IS NOT TRUE
    LIMIT 1`;
}

/** What a request that turned a factor on settled (see `settleFactorOn`). */
export interface FactorOnSettlement {
  /** The approvals this request spent (empty: none was usable, or another request spent it). */
  recovered: string[];
  /** Codes made now, to put in the answer (null: none made now). */
  codes: string[] | null;
  /** Pending codes from the set-up that became the account's codes (authenticator only). */
  activated: number;
}

/**
 * A request turned a factor on for this account (ACA-2707 D4). In ONE transaction, with the account
 * row locked so two such requests settle one after the other:
 *
 *   1. authenticator only: claim the note `noteTotpTurningOn` left (two-step was off before this
 *      request) and check two-step is on now; no live note, or still off, answers null (this request
 *      enrolled nothing, e.g. a code for an authenticator already on);
 *   2. spend every usable approval of the account, each recorded (`operator_recovery.used`);
 *   3. backup codes: the set-up's pending codes become the account's codes (they were shown with
 *      `/two-factor/enable`); with none pending, ten new codes are made, to go into the answer, when
 *      the factor came through a recovery or the account has no usable code left (so a factor is
 *      never turned on without codes; codes the person saved are not replaced otherwise);
 *   4. `backup_codes.issued` recorded when codes became usable.
 *
 * Anything that fails rolls everything back (the approval stays approved and the note stays), so a
 * retry settles; nothing is spent without its record or its codes.
 */
export async function settleFactorOn(
  userUuid: string,
  factor: "totp" | "passkey",
): Promise<FactorOnSettlement | null> {
  if (factor === "totp") {
    // The common case (a sign-in's code, a step-up) has no note: no lock taken.
    const noted = await db.queryRow<{ yes: boolean }>`
      SELECT EXISTS (SELECT 1 FROM verification WHERE identifier = ${turningOnKey(userUuid)}) AS yes`;
    if (noted?.yes !== true) return null;
  }
  const tx = await db.begin();
  try {
    await tx.queryRow`SELECT id FROM "user" WHERE id = ${userUuid} FOR UPDATE`;
    if (factor === "totp") {
      const notes = await tx.queryAll<{ live: boolean }>`
        DELETE FROM verification WHERE identifier = ${turningOnKey(userUuid)}
        RETURNING "expiresAt" > now() AS live`;
      const on = await tx.queryRow<{ on: boolean }>`
        SELECT "twoFactorEnabled" IS TRUE AS on FROM "user" WHERE id = ${userUuid}`;
      if (!notes.some((n) => n.live) || on?.on !== true) {
        await tx.commit();
        return null;
      }
    }
    const recovered = await spendApprovedRecoveriesIn(tx, userUuid, factor);
    const activated = factor === "totp" ? await activatePendingBackupCodesIn(tx, userUuid) : 0;
    const issue =
      activated === 0 && (recovered.length > 0 || (await unusedBackupCodesIn(tx, userUuid)) === 0);
    const codes = issue ? await issueBackupCodesIn(tx, userUuid) : null;
    if (activated > 0 || codes)
      await recordSecurityEventIn(tx, {
        action: "backup_codes.issued",
        actorId: toPublicId("user", userUuid),
        details: {
          via:
            recovered.length > 0 ? "recovery" : factor === "totp" ? "enrol_totp" : "enrol_passkey",
          count: codes ? codes.length : activated,
        },
      });
    await tx.commit();
    return { recovered, codes, activated };
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/**
 * Whether the account is on the Ops roster (invited or enrolled). Unreadable: yes (dropping a
 * stale set-up only costs starting it again).
 */
async function onRosterOrUnknown(userUuid: string): Promise<boolean> {
  try {
    return (await support.isOperator({ userId: toPublicId("user", userUuid) })).operator;
  } catch {
    return true;
  }
}

/**
 * A new session (ACA-2707 D4): when the account's two-step is off and an authenticator set-up was
 * started and never confirmed (an unverified "twoFactor" row), drop it and its pending codes, if
 * this session is the next sign-in after an approved recovery or the account is on the Ops roster
 * (an invited operator too). The set-up's first code can then only turn on a set-up made after the
 * session began, through `/two-factor/enable`, whose answer carried its codes. Returns whether one
 * was dropped. Never called for the session an authenticator's own first code makes (that session
 * is the set-up being turned on; better-auth.ts).
 */
export async function dropStaleTotpSetUp(
  userUuid: string,
  sessionCreatedAt: Date | string,
): Promise<boolean> {
  const stale = await db.queryRow<{ yes: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM "twoFactor" t JOIN "user" u ON u.id = t."userId"
      WHERE t."userId" = ${userUuid} AND t.verified IS NOT TRUE
        AND u."twoFactorEnabled" IS NOT TRUE) AS yes`;
  if (stale?.yes !== true) return false;
  const covered =
    (await usableRecoveryFor(userUuid, sessionCreatedAt)) !== null ||
    (await onRosterOrUnknown(userUuid));
  if (!covered) return false;
  const tx = await db.begin();
  try {
    const dropped = await tx.queryAll<{ id: string }>`
      DELETE FROM "twoFactor" t USING "user" u
      WHERE u.id = t."userId" AND t."userId" = ${userUuid} AND t.verified IS NOT TRUE
        AND u."twoFactorEnabled" IS NOT TRUE
      RETURNING t.id`;
    if (dropped.length > 0)
      await tx.exec`DELETE FROM backup_codes WHERE user_id = ${userUuid} AND pending`;
    await tx.commit();
    return dropped.length > 0;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}
