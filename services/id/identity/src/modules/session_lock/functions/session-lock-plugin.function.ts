import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

import { memberSessionLocked } from "../services/session-lock.service";
import { refusedWhileLocked } from "./session-lock-rule.function";

/*
 * The session lock on Better Auth's own routes (CTO 27 Nov 2026). Better Auth's raw endpoint is
 * `auth: false`, so platform/service-kit/principal-guard.ts never sees it; this hook refuses a LOCKED session the
 * routes that change the account or read a linked provider's data and tokens
 * (`REFUSED_WHILE_LOCKED`, session-lock-rule.ts, where the routes left open are listed too) with
 * the same stable code, `session_locked`. Signing out, reading the session and listing or
 * revoking sessions stay open, as do the sign-in routes (they make a new session, which a locked
 * person is free to do) and the TOTP / backup-code checks the step-up endpoint runs on the server
 * to unlock.
 */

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
