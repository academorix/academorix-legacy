import { fromPublicId } from "@academorix/db";
import type { ErrorCode } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { hit, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { recordAccountChange } from "./account-change";
import { enrolledOf, refuseNonPerson, requireAccountChanges } from "./account-changes-flag";
import { getAuth } from "../services/better-auth.service";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import { CURRENT_PASSWORD_MAX, passwordChangeRoute, signOutOthersOf } from "./password-change-rule";
import { passwordRefusal, type PasswordRefusalCode } from "./password-policy.action";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { forgetAllDevices } from "./trusted-device-store";
import { sessionIdOf } from "./session-ref";

/*
 * Change password (ACA-2771; rules and the threat model: password-change-rule.ts).
 *
 *   POST /identity/me/password   { currentPassword?, newPassword, signOutOtherDevices? } + Idempotency-Key
 *
 * An account with a password types the current one; an account without one (it signs in with a
 * passkey, a link or a code) proves a fresh second step instead and so sets its first password. The
 * new one passes the one password rule (password-policy.ts: length, the common list, the breach check,
 * the strictest academy minimum). "Sign out other devices" is on by default: every other session of
 * the account ends (their refresh families with them); this one stays. Told through the account-event
 * table (`password.changed`: the event, the audit lines, the security email, the push, the operator
 * trail). Wrong current passwords are counted per account with every other call (five in fifteen
 * minutes). Behind `identity.accountChanges` (account-changes-flag.ts); never in a support session,
 * with an API key or for a job.
 *
 * Better Auth's own `/auth/change-password` stays as it was (security-hooks.ts tells it too); the
 * apps use this endpoint, which also serves passwordless accounts and signs other devices out by
 * default.
 */

/** Calls per account (each wrong current password is one): five in fifteen minutes. */
export const PASSWORD_CHANGE_LIMIT: RateLimitRule = {
  bucket: "password-change",
  max: 5,
  windowMs: 15 * 60_000,
};

export interface ChangeMyPasswordRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Required when the account has a password. A credential: never logged. */
  currentPassword?: string;
  /** A credential: never logged. */
  newPassword: string;
  /** Sign every other device out (default true). */
  signOutOtherDevices?: boolean;
}

export interface PasswordChangedWire {
  /** Other sessions ended by the change. */
  signedOutOthers: number;
  /** The account had no password before (it set its first one). */
  firstPassword: boolean;
}

/** The password rule's refusal, with a stable code per reason (the apps say it in their language). */
const REFUSED: Record<PasswordRefusalCode, ErrorCode> = {
  PASSWORD_TOO_SHORT: "identity_password_too_short",
  PASSWORD_TOO_LONG: "identity_password_too_long",
  PASSWORD_TOO_COMMON: "identity_password_too_common",
  PASSWORD_BREACHED: "identity_password_breached",
};
const refusedPassword = (code: PasswordRefusalCode, message: string) =>
  coded.invalidArgument(REFUSED[code], message);

/** `POST /identity/me/password` — see the header. */
export const changeMyPassword = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/password", sensitive: true },
  async (req: ChangeMyPasswordRequest): Promise<PasswordChangedWire> =>
    guard(async () => {
      await requireAccountChanges();
      const a = caller();
      refuseNonPerson(a);
      const newPassword = typeof req.newPassword === "string" ? req.newPassword : "";
      if (!newPassword)
        throw coded.invalidArgument("identity_new_password_required", "enter a new password");
      const current = typeof req.currentPassword === "string" ? req.currentPassword : null;
      if (current !== null && current.length > CURRENT_PASSWORD_MAX)
        throw coded.invalidArgument("identity_wrong_password", "that is not your current password");
      const uid = fromPublicId("user", a.userID);
      const ctx = await getAuth().$context;
      const account = await ctx.internalAdapter.findCredentialAccount(uid);
      const hasPassword = typeof account?.password === "string" && account.password.length > 0;
      const route = passwordChangeRoute({ hasPassword, currentPassword: current });
      if (route === "current_required")
        throw coded.invalidArgument(
          "identity_current_password_required",
          "enter your current password",
        );
      if (route === "step_up")
        await requireFresh(a, "standard", { enrolled: () => enrolledOf(uid) });
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `changeMyPassword:${a.userID}`,
          key: req.idempotencyKey,
        },
        async (): Promise<PasswordChangedWire> => {
          await hit(signupAttempts, PASSWORD_CHANGE_LIMIT, a.userID, Date.now(), true);
          if (route === "verify_current") {
            const hash = account?.password ?? "";
            const right = await ctx.password.verify({ hash, password: current ?? "" });
            if (!right) {
              await recordSecurityEvent({
                action: "password.change_refused",
                actorId: a.userID,
                details: { reason: "wrong_current" },
              });
              throw coded.invalidArgument(
                "identity_wrong_password",
                "that is not your current password",
              );
            }
          }
          const user = await db.queryRow<{
            email: string;
          }>`SELECT email FROM "user" WHERE id = ${uid}`;
          const refusal = await passwordRefusal(newPassword, {
            userUuid: uid,
            email: user?.email ?? null,
          });
          if (refusal) throw refusedPassword(refusal.code, refusal.message);
          const passwordHash = await ctx.password.hash(newPassword);
          if (account)
            await ctx.internalAdapter.updateAccount(account.id, { password: passwordHash });
          else
            await ctx.internalAdapter.linkAccount({
              userId: uid,
              providerId: "credential",
              accountId: uid,
              password: passwordHash,
            });
          let signedOutOthers = 0;
          if (signOutOthersOf(req.signOutOtherDevices)) {
            const ended = await db.queryRow<{ n: number }>`
              WITH d AS (
                DELETE FROM "session"
                WHERE "userId" = ${uid}
                  AND (${sessionIdOf(a)}::text IS NULL OR id <> ${sessionIdOf(a)}::text)
                RETURNING 1)
              SELECT count(*)::int AS n FROM d`;
            signedOutOthers = ended?.n ?? 0;
          }
          // ACA-2770 (T6): a new password voids every trusted device (the dispatcher forgets them
          // too, for Better Auth's own password routes).
          await forgetAllDevices(uid);
          await recordAccountChange({
            event: "password.changed",
            userUuid: uid,
            dedupe: `me-password:${a.userID}:${req.idempotencyKey}`,
            details: {
              via: hasPassword ? "me.password" : "me.password.first",
              signedOutOthers,
            },
          });
          return { signedOutOthers, firstPassword: !hasPassword };
        },
      );
    }),
);
