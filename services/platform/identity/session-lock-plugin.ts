import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

import { memberSessionLocked } from "./session-lock";

/*
 * The session lock on Better Auth's own routes (CTO 27 Nov 2026). Better Auth's raw endpoint is
 * `auth: false`, so lib/principal-guard.ts never sees it; this hook refuses a LOCKED session the
 * routes that change the account (a factor, a passkey, the password, the email, the profile, the
 * account itself) with the same stable code, `session_locked`. Signing out, reading the session
 * and listing or revoking sessions stay open, as do the sign-in routes (they make a new session,
 * which a locked person is free to do) and the TOTP / backup-code checks the step-up endpoint
 * runs on the server to unlock.
 */

/** Routes a locked session may not use (exact paths). A JWT minted while locked carries the
 *  session id, so the lock follows it (auth.ts); `/token` stays open. */
const REFUSED_WHILE_LOCKED: readonly string[] = [
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
  "/change-password",
  "/set-password",
  "/change-email",
  "/update-user",
  "/delete-user",
  "/link-social",
  "/unlink-account",
];

/** Pure, for tests: whether a Better Auth path is closed to a locked session. */
export function refusedWhileLocked(path: string | undefined): boolean {
  return REFUSED_WHILE_LOCKED.includes(path ?? "");
}

export function sessionLockPlugin() {
  return {
    id: "academorix-session-lock",
    hooks: {
      before: [
        {
          matcher: (ctx) => refusedWhileLocked(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const s = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
            if (!s?.session.id) return;
            const secondFactorAt: unknown = Reflect.get(s.session, "secondFactorAt");
            const locked = await memberSessionLocked({
              sessionId: s.session.id,
              secondFactorAt:
                secondFactorAt instanceof Date || typeof secondFactorAt === "string"
                  ? secondFactorAt
                  : null,
            });
            if (locked)
              throw new APIError("FORBIDDEN", {
                message: "this session is locked: unlock it to continue",
                code: "session_locked",
              });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
