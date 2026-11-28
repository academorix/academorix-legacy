import { uuidv7 } from "@academorix/db";

import {
  backupCodeHash,
  FACTOR_LOCKOUT,
  factorLocked,
  generateBackupCodes,
  matchBackupCode,
  normalizeBackupCode,
} from "./backup-code-rule";
import { db } from "./db";
import { authSecret } from "./secrets";

/*
 * Backup codes in identity's own table (ACA-2707; rules in backup-code-rule.ts, table in migration
 * 36). Every place that makes, counts or accepts a backup code comes here: the step-up on a session
 * (step-up.ts), the sign-in's second step and the "make new codes" route (backup-codes-plugin.ts),
 * and enrolment (the same plugin). The codes themselves leave only in the answer that made them,
 * once; they are never logged, stored in the clear or returned again.
 *
 * The key is the server secret (`BetterAuthSecret`, read through readAppSecret in secrets.ts). Only
 * a local run or `encore test` has none; they use a fixed local key, which is never a deployed one
 * (authSecret() throws outside local when the secret is missing, so a deployment fails closed).
 */

const LOCAL_KEY = "academorix-local-backup-code-key";
const key = (): string => authSecret() ?? LOCAL_KEY;

/**
 * Make ten new codes for the account and forget every earlier one (used or not). Returns them as
 * shown to the person; the caller sends them once and keeps nothing.
 */
export async function issueBackupCodes(userUuid: string): Promise<string[]> {
  const codes = generateBackupCodes();
  const batch = uuidv7();
  const k = key();
  const tx = await db.begin();
  try {
    await tx.exec`DELETE FROM backup_codes WHERE user_id = ${userUuid}`;
    for (const code of codes) {
      const canonical = normalizeBackupCode(code) ?? "";
      await tx.exec`
        INSERT INTO backup_codes (id, user_id, code_hash, batch_id)
        VALUES (${uuidv7()}, ${userUuid}, ${backupCodeHash(userUuid, canonical, k)}, ${batch})`;
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return codes;
}

/** How many unused codes the account has left. */
export async function unusedBackupCodes(userUuid: string): Promise<number> {
  const row = await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM backup_codes WHERE user_id = ${userUuid} AND used_at IS NULL`;
  return row?.n ?? 0;
}

/**
 * Use one code: true when it was one of the account's unused codes, which is now spent. The check
 * and the spend are one statement (`used_at IS NULL` in the UPDATE), so two requests with the same
 * code cannot both succeed. A malformed code is still compared against nothing in the same way and
 * answers false; the caller counts the failure.
 */
export async function consumeBackupCode(userUuid: string, typed: string): Promise<boolean> {
  const canonical = normalizeBackupCode(typed);
  const rows = await db.queryAll<{ id: string; codeHash: string }>`
    SELECT id, code_hash AS "codeHash" FROM backup_codes
    WHERE user_id = ${userUuid} AND used_at IS NULL`;
  const candidate = backupCodeHash(userUuid, canonical ?? "", key());
  const id = canonical ? matchBackupCode(rows, candidate) : null;
  if (!id) return false;
  const spent = await db.queryRow<{ id: string }>`
    UPDATE backup_codes SET used_at = now()
    WHERE id = ${id} AND user_id = ${userUuid} AND used_at IS NULL
    RETURNING id`;
  return spent !== null;
}

// --- the shared lockout ---------------------------------------------------------------------------

/**
 * Whether the account's second-factor codes are locked right now. An account with an authenticator
 * app keeps its counter on Better Auth's "twoFactor" row (where the sign-in's TOTP check counts it
 * too); an account without one uses factor_lockouts.
 */
export async function factorCodesLocked(userUuid: string, now = Date.now()): Promise<boolean> {
  // A lock that has run out starts the count again (as Better Auth does for its own check).
  await db.exec`
    UPDATE "twoFactor" SET "failedVerificationCount" = 0, "lockedUntil" = NULL
    WHERE "userId" = ${userUuid} AND "lockedUntil" IS NOT NULL AND "lockedUntil" <= now()`;
  await db.exec`
    DELETE FROM factor_lockouts
    WHERE user_id = ${userUuid} AND locked_until IS NOT NULL AND locked_until <= now()`;
  const row = await db.queryRow<{ app: Date | null; own: Date | null }>`
    SELECT (SELECT "lockedUntil" FROM "twoFactor" WHERE "userId" = ${userUuid} LIMIT 1) AS app,
           (SELECT locked_until FROM factor_lockouts WHERE user_id = ${userUuid}) AS own`;
  return factorLocked(row?.app, now) || factorLocked(row?.own, now);
}

/** One more wrong code (of either kind); the tenth in a row locks both for fifteen minutes. */
export async function recordFactorFailure(userUuid: string): Promise<void> {
  const { maxFailedAttempts: max, durationSeconds: secs } = FACTOR_LOCKOUT;
  const app = await db.queryRow<{ id: string }>`
    UPDATE "twoFactor"
    SET "failedVerificationCount" = COALESCE("failedVerificationCount", 0) + 1,
        "lockedUntil" = CASE WHEN COALESCE("failedVerificationCount", 0) + 1 >= ${max}
                             THEN now() + make_interval(secs => ${secs}) ELSE "lockedUntil" END
    WHERE "userId" = ${userUuid}
    RETURNING id`;
  if (app) return;
  await db.exec`
    INSERT INTO factor_lockouts (user_id, failed_count, locked_until)
    VALUES (${userUuid}, 1, CASE WHEN 1 >= ${max} THEN now() + make_interval(secs => ${secs}) END)
    ON CONFLICT (user_id) DO UPDATE
    SET failed_count = factor_lockouts.failed_count + 1,
        locked_until = CASE WHEN factor_lockouts.failed_count + 1 >= ${max}
                            THEN now() + make_interval(secs => ${secs})
                            ELSE factor_lockouts.locked_until END`;
}

/** A right code clears the counter (only consecutive failures count). */
export async function resetFactorFailures(userUuid: string): Promise<void> {
  await db.exec`
    UPDATE "twoFactor" SET "failedVerificationCount" = 0, "lockedUntil" = NULL
    WHERE "userId" = ${userUuid}`;
  await db.exec`DELETE FROM factor_lockouts WHERE user_id = ${userUuid}`;
}
