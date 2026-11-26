import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { caller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { hit, type RateLimitRule } from "../../lib/rate-limit";
import { getAuth } from "./better-auth";
import { idempotencyStore, signupAttempts } from "./cache";
import { db } from "./db";
import { recordSecurityEvent } from "./security-events-store";
import { lockOperatorSession } from "./operator-session";

/*
 * Step-up (docs/policies/tenant-erasure.md, row 7.10): a signed-in member proves a second factor
 * again, and the session row's `secondFactorAt` is stamped. lib/step-up.ts then lets a
 * destructive action (closing the academy) through for a few minutes.
 *
 *   POST /identity/me/step-up   { code }   a 6-digit authenticator code, or a backup code
 *
 * Better Auth checks the code against the session (its signed-in verify mode, which has no
 * per-account lockout), so the attempts are limited here, per user. Refused inside an
 * Impersonation Session (an operator never proves the member's factor) and for a member with no
 * second factor turned on — including one mid-enrolment, whose verify would finish enabling it.
 * A verified code also records which factor it was (`secondFactor`: totp / backup_code) so a
 * password sign-in is upgraded in place — the Operator Console accepts it like a sign-in with a
 * code (lib/support-access.ts) — and only a code Better Auth verified gets here: the session is
 * never touched on a refusal. A passkey is proved by signing in with it (a sign-in with a factor
 * counts; Better Auth verifies the assertion and the session hook stamps the factor).
 *
 * shortcut: the mobile app's JWT carries no secondFactorAt (auth.ts), so a step-up only helps
 * cookie / bearer sessions; add a claim when a mobile flow needs it.
 */

export const STEP_UP_LIMIT = {
  bucket: "step-up-user",
  max: 5,
  windowMs: 15 * 60_000,
} as const satisfies RateLimitRule;

export const STEP_UP_NO_FACTOR = "turn on two-step verification in Settings → Security first";
export const STEP_UP_BAD_CODE = "that code didn't work; try again";

const TOTP = /^\d{6}$/;

interface StepUpRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A code from the authenticator app, or one of the member's backup codes. */
  code: string;
}

export const stepUp = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/step-up", tags: ["personal"] },
  async (req: StepUpRequest): Promise<{ confirmedAt: string }> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      if (!a.sessionID)
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_confirm",
          "sign in again to confirm",
        );
      const code = req.code.trim();
      if (!code || code.length > 64)
        throw coded.invalidArgument("identity_step_up_bad_code", STEP_UP_BAD_CODE);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `stepUp:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: the check is the write. Verifying the code spends it (a backup code is
          // single-use), so it cannot run in front of the helper; a replay is this session's own.
          await hit(signupAttempts, STEP_UP_LIMIT, a.userID);
          const uid = fromPublicId("user", a.userID);
          const row = await db.queryRow<{ token: string; totp: boolean | null }>`
            SELECT s.token, u."twoFactorEnabled" AS totp
            FROM session s JOIN "user" u ON u.id = s."userId"
            WHERE s.id = ${a.sessionID} AND s."userId" = ${uid} AND s."expiresAt" > now()`;
          if (!row)
            throw coded.unauthenticated(
              "identity_session_has_ended_sign_in_again",
              "the session has ended; sign in again",
            );
          if (!row.totp)
            throw coded.failedPrecondition("identity_step_up_no_factor", STEP_UP_NO_FACTOR);
          const headers = new Headers({ authorization: `Bearer ${row.token}` });
          const factor = TOTP.test(code) ? "totp" : "backup_code";
          try {
            if (factor === "totp") await getAuth().api.verifyTOTP({ headers, body: { code } });
            else await getAuth().api.verifyBackupCode({ headers, body: { code } });
          } catch {
            await recordSecurityEvent({
              action: "step_up.failed",
              actorId: a.userID,
              realm: a.realm ?? null,
              details: { factor },
            });
            throw coded.permissionDenied("identity_step_up_bad_code", STEP_UP_BAD_CODE);
          }
          const stamped = await db.queryRow<{ at: Date }>`
            UPDATE session SET "secondFactorAt" = now(), "secondFactor" = ${factor}
            WHERE id = ${a.sessionID} AND "userId" = ${uid}
            RETURNING "secondFactorAt" AS at`;
          if (!stamped)
            throw coded.unauthenticated(
              "identity_session_has_ended_sign_in_again",
              "the session has ended; sign in again",
            );
          await recordSecurityEvent({
            action: "step_up.succeeded",
            actorId: a.userID,
            realm: a.realm ?? null,
            details: { factor },
          });
          return { confirmedAt: new Date(stamped.at).toISOString() };
        },
      );
    }),
);

/**
 * `POST /identity/me/operator-session/lock` — lock this session's operator authority now (the
 * Ops app calls it when its idle timer fires, and from "Lock" in its menu). Until the session
 * proves a second factor again (step-up above, or a passkey sign-in), every operator surface
 * refuses it (`AuthData.operatorSession.state = "idle"`, operator-session.ts); the account's
 * member use is untouched. Anyone may lock their own session; for a non-operator it changes
 * nothing. Naturally idempotent (the key is accepted so the write hooks stay uniform).
 */
export const lockOperatorAuthority = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/operator-session/lock" },
  async (_req: { idempotencyKey?: Header<"Idempotency-Key"> }): Promise<{ locked: boolean }> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor || !a.sessionID) return { locked: false };
      await lockOperatorSession(a.sessionID);
      return { locked: true };
    }),
);
