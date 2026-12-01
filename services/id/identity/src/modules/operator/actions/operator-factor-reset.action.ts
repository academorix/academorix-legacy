import { toPublicId } from "@academorix/db";
import type { Transaction } from "encore.dev/storage/sqldb";

import { coded, guard } from "#lib/errors";
import { db } from "../../../infra/database";
import { sendAuthEmail } from "../../identity/services/mailer.service";
import { revokeTokensBeforeIn } from "../../identity/actions/token-revocation";
import { forgetAllDevicesIn } from "../../identity/actions/trusted-device-store";

/*
 * Clearing an operator's second factors (backlog D9; ACA-2707). Never on one person's word: it runs
 * only inside the transaction that records a second operator's approval, from one of two places:
 *
 *   - a roster reset ("Reset second step", operator-factor-reset-requests.ts): an operator holding
 *     `roster` asks, and ANOTHER operator holding `roster` or `platform_config` approves with a
 *     second factor of their own proved in the last few minutes (never the asker, never the target);
 *   - an approved operator recovery (operator-recovery.ts): the operator who can use none of their
 *     factors asked, and another operator holding `platform_config` approved after the waiting period.
 *
 * In that transaction (`resetOperatorFactorIn`): the authenticator (TOTP), every passkey, every
 * backup code (used, unused or pending), every trusted device (ACA-2770) and the wrong-code lockout
 * are deleted, two-step is switched off and every session of the account ends (a session that passed the second factor must not outlive
 * the reset). Nothing about a factor is returned beyond what was removed; never a secret, code or key.
 *
 * What happens next: the Support Service puts the roster entry back to "invited, not yet enrolled"
 * (`reopenEnrolment`), so the operator signs in to Ops again with the email link and sets up a new
 * passkey or authenticator app inside that window. The new factor comes with new backup codes, and
 * Ops opens only once it is proved. The email alone restores nothing: without the approval there is
 * no window. They are told by email afterwards (`tellFactorsRemoved`: `factor_removed`, one mail per
 * factor kind that existed).
 */

export interface OperatorFactorResetResult {
  /** An authenticator (TOTP) was set up and is now removed. */
  totpRemoved: boolean;
  passkeysRemoved: number;
  /** Backup codes deleted (used ones included: a reset leaves no code behind). */
  backupCodesRemoved: number;
  sessionsEnded: number;
}

const countOf = (row: { n: number } | null): number => row?.n ?? 0;

/**
 * Clear every second factor of the account (an internal user id) inside the caller's transaction.
 * `keepSessionId` (member recovery shortened by a verified identity, ACA-2768, member-recovery.ts):
 * the one session that sign-in just made stays; every other session ends as always.
 */
export async function resetOperatorFactorIn(
  tx: Transaction,
  userUuid: string,
  opts: { keepSessionId?: string | null } = {},
): Promise<OperatorFactorResetResult> {
  const user = await tx.queryRow<{ totp: boolean | null }>`
    SELECT "twoFactorEnabled" AS totp FROM "user" WHERE id = ${userUuid} FOR UPDATE`;
  const keep = opts.keepSessionId ?? null;
  // ACA-2919: every token issued before the reset is refused within 5 s, a JWT included. The
  // stamp is written in this transaction, before the rows go, and commits with them (the caller's
  // transaction holds the "user" row, so a second connection would wait on it). A kept session
  // (member recovery) was made by the sign-in that proved the person: the stamp sits at its
  // creation, so it and what is minted from it stay live while everything older is refused.
  const kept = keep
    ? await tx.queryRow<{ createdAt: Date }>`
        SELECT "createdAt" FROM "session" WHERE id = ${keep} AND "userId" = ${userUuid}`
    : null;
  await revokeTokensBeforeIn(tx, {
    userId: toPublicId("user", userUuid),
    cause: "factor_reset",
    ...(kept ? { now: new Date(kept.createdAt).getTime() } : {}),
  });
  const totp = await tx.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM "twoFactor" WHERE "userId" = ${userUuid} RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  const keys = await tx.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM "passkey" WHERE "userId" = ${userUuid} RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  const codes = await tx.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM backup_codes WHERE user_id = ${userUuid} RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  await tx.exec`DELETE FROM factor_lockouts WHERE user_id = ${userUuid}`;
  // ACA-2770 (T6): a reset voids every trusted device, so no device skips the new factor's first ask.
  // The same function serves the staff reset (staff-factor-reset.ts) and an approved recovery.
  await forgetAllDevicesIn(tx, userUuid);
  await tx.exec`UPDATE "user" SET "twoFactorEnabled" = false, "updatedAt" = now()
                 WHERE id = ${userUuid}`;
  const ended = await tx.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM "session" WHERE "userId" = ${userUuid}
                 AND (${keep}::text IS NULL OR id <> ${keep}::text) RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  return {
    totpRemoved: user?.totp === true || countOf(totp) > 0,
    passkeysRemoved: countOf(keys),
    backupCodesRemoved: countOf(codes),
    sessionsEnded: countOf(ended),
  };
}

/**
 * Tell the operator, after the reset committed, which kinds of factor were removed. Delivery
 * failures are swallowed by the mailer: a reset never fails on email.
 */
export async function tellFactorsRemoved(
  userUuid: string,
  result: OperatorFactorResetResult,
  dedupeKey: string,
): Promise<void> {
  const user = await db.queryRow<{ name: string; email: string }>`
    SELECT name, email FROM "user" WHERE id = ${userUuid}`;
  if (!user) return;
  const at = new Date();
  const firstName = user.name.trim().split(/\s+/)[0] || null;
  const kinds: ("totp" | "passkey")[] = [
    ...(result.totpRemoved ? (["totp"] as const) : []),
    ...(result.passkeysRemoved > 0 ? (["passkey"] as const) : []),
  ];
  for (const factor of kinds)
    await sendAuthEmail({
      to: user.email,
      kind: "factor_removed",
      factor,
      at,
      firstName,
      dedupe: `operator-reset:${dedupeKey}:${factor}`,
    });
}
