import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { db } from "../../../infra/database";
import { sendAuthEmail } from "../../identity/services/mailer";

/*
 * Internal (backlog D9): the Support Service resets another operator's second factor after it has
 * checked that the caller holds `roster`, that the target is on the roster and is someone else,
 * and has a reason. Here, in one transaction: the target's authenticator (TOTP + backup codes) and
 * every passkey are deleted, two-step is switched off, and all their sessions end (a session that
 * already passed the second factor must not outlive the reset). The operator then signs in with
 * their password and enrols a new factor. They are told by email through the account mailer
 * (`factor_removed`, one mail per factor kind that existed). Nothing about the factor is returned
 * beyond how many were removed; never a secret, code or key.
 *
 * Not exposed. It has no authorisation of its own beyond being internal, so only the Support
 * Service calls it (the same arrangement as `impersonate`).
 */

export interface OperatorFactorResetResult {
  /** An authenticator (TOTP) was set up and is now removed. */
  totpRemoved: boolean;
  passkeysRemoved: number;
  sessionsEnded: number;
}

export const resetOperatorFactor = api(
  { expose: false, method: "POST", path: "/internal/identity/operator-factor-reset" },
  async (req: { userId: string }): Promise<OperatorFactorResetResult> =>
    guard(async () => {
      const uid = fromPublicId("user", req.userId);
      const user = await db.queryRow<{ name: string; email: string; totp: boolean | null }>`
        SELECT name, email, "twoFactorEnabled" AS totp FROM "user" WHERE id = ${uid}`;
      if (!user) throw coded.notFound("identity_user_not_found", "user not found");
      const tx = await db.begin();
      let totpRemoved = false;
      let passkeysRemoved = 0;
      let sessionsEnded = 0;
      try {
        const totp = await tx.queryRow<{ n: number }>`
          WITH d AS (DELETE FROM "twoFactor" WHERE "userId" = ${uid} RETURNING 1)
          SELECT count(*)::int AS n FROM d`;
        totpRemoved = user.totp === true || (totp?.n ?? 0) > 0;
        const keys = await tx.queryRow<{ n: number }>`
          WITH d AS (DELETE FROM "passkey" WHERE "userId" = ${uid} RETURNING 1)
          SELECT count(*)::int AS n FROM d`;
        passkeysRemoved = keys?.n ?? 0;
        await tx.exec`UPDATE "user" SET "twoFactorEnabled" = false, "updatedAt" = now()
                       WHERE id = ${uid}`;
        const ended = await tx.queryRow<{ n: number }>`
          WITH d AS (DELETE FROM "session" WHERE "userId" = ${uid} RETURNING 1)
          SELECT count(*)::int AS n FROM d`;
        sessionsEnded = ended?.n ?? 0;
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }
      const at = new Date();
      const firstName = user.name.trim().split(/\s+/)[0] || null;
      const kinds: ("totp" | "passkey")[] = [
        ...(totpRemoved ? (["totp"] as const) : []),
        ...(passkeysRemoved > 0 ? (["passkey"] as const) : []),
      ];
      // Delivery failures are swallowed by the mailer: the reset itself never fails on email.
      for (const factor of kinds)
        await sendAuthEmail({
          to: user.email,
          kind: "factor_removed",
          factor,
          at,
          firstName,
          dedupe: `operator-reset:${uid}:${factor}:${at.getTime()}`,
        });
      return { totpRemoved, passkeysRemoved, sessionsEnded };
    }),
);
