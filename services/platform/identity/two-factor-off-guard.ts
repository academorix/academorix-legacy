import { toPublicId, tryFromPublicId } from "@academorix/db";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { warn } from "encore.dev/log";
import { iam } from "~encore/clients";

import { hasFreshSecondFactor } from "../../lib/step-up";
import { db } from "./db";
import { factorPolicyRequires } from "./factor-enforcement";

/*
 * Turning two-step verification off (CON-023, owner decision O-11). Better Auth asks only for
 * the password; this hook on `/two-factor/disable` also asks for
 *
 *   - a fresh second factor: a code at sign-in or `POST /identity/me/step-up` in the last few
 *     minutes (lib/step-up.ts) — a stolen password alone can't remove the second factor;
 *   - and refuses while the active academy's Security Policy covers the member and two-step is
 *     their only factor (a passkey keeps them compliant, so it may go then).
 */

export const TWO_FACTOR_OFF_STEP_UP = "TWO_FACTOR_STEP_UP_REQUIRED";
export const TWO_FACTOR_OFF_POLICY = "TWO_FACTOR_REQUIRED_BY_ACADEMY";

/** Why turning two-step off is refused, or null (pure; exported for tests). */
export function twoFactorOffRefusal(i: {
  secondFactorAt: string | null;
  policyRequires: boolean;
  passkeys: number;
  now?: number;
}): typeof TWO_FACTOR_OFF_STEP_UP | typeof TWO_FACTOR_OFF_POLICY | null {
  if (i.policyRequires && i.passkeys === 0) return TWO_FACTOR_OFF_POLICY;
  if (!hasFreshSecondFactor({ secondFactorAt: i.secondFactorAt, actingFor: null }, i.now))
    return TWO_FACTOR_OFF_STEP_UP;
  return null;
}

/** Whether the active academy's policy covers this member's roles there (fails open). */
async function academyRequires(userUuid: string, tenantId: string | null): Promise<boolean> {
  if (!tenantId || !tryFromPublicId("tenant", tenantId)) return false;
  try {
    const { grants } = await iam.resolve({
      userID: toPublicId("user", userUuid),
      tenantID: tenantId,
    });
    return await factorPolicyRequires(
      tenantId,
      grants.flatMap((g) => (g.role ? [g.role] : [])),
    );
  } catch (e) {
    warn("two-factor off: policy unavailable", { error: String(e) });
    return false;
  }
}

export function twoFactorOffGuardPlugin(): BetterAuthPlugin {
  return {
    id: "academorix-two-factor-off-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/two-factor/disable",
          handler: createAuthMiddleware(async (ctx) => {
            const s = await getSessionFromCtx(ctx);
            if (!s) return; // Better Auth refuses the unauthenticated call itself.
            const session = s.session as typeof s.session & {
              activeTenantId?: string | null;
              secondFactorAt?: Date | string | null;
            };
            const row = await db.queryRow<{ passkeys: number }>`
              SELECT count(*)::int AS passkeys FROM passkey WHERE "userId" = ${s.user.id}`;
            const refusal = twoFactorOffRefusal({
              secondFactorAt: session.secondFactorAt
                ? new Date(session.secondFactorAt).toISOString()
                : null,
              policyRequires: await academyRequires(s.user.id, session.activeTenantId ?? null),
              passkeys: row?.passkeys ?? 0,
            });
            if (refusal)
              throw new APIError("FORBIDDEN", {
                code: refusal,
                message:
                  refusal === TWO_FACTOR_OFF_POLICY
                    ? "your academy requires two-step verification; add a passkey first"
                    : "confirm with a code from your authenticator app first",
              });
          }),
        },
      ],
    },
  };
}
