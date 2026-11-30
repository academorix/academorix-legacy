import type { BetterAuthPlugin } from "better-auth";
import { APIError as AuthAPIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import * as z from "zod";

import { fromPublicId } from "@academorix/db";

import { markProviderMfa, takeHandoff } from "../services/sso-handoff.service";

/*
 * Single sign-on, last step (sign-in by realm, step d): the auth page posts the one-time hand-off
 * code the provider callback minted (sso.ts) and gets the session cookie on the auth host, as the
 * console hand-off does. Kept apart from sso.ts so better-auth.ts can load it without the authz
 * chain. The code works once, for 60 seconds, while the connection is still configured.
 */

/** `POST /auth/sso/redeem` — public: the browser has no session for us yet. */
export function ssoRedeemPlugin() {
  return {
    id: "academorix-sso-redeem",
    endpoints: {
      redeemSso: createAuthEndpoint(
        "/sso/redeem",
        { method: "POST", body: z.object({ code: z.string().max(256) }) },
        async (c) => {
          const current = await getSessionFromCtx(c).catch(() => null);
          const out = await takeHandoff(c.body.code);
          if (!out)
            throw new AuthAPIError("FORBIDDEN", {
              code: "SSO_EXPIRED",
              message: "sign-in expired",
            });
          const userUuid = fromPublicId("user", out.userId);
          // A browser signed in as someone else keeps that session: the person signs out first.
          if (current && current.user.id !== userUuid)
            throw new AuthAPIError("CONFLICT", {
              code: "SIGNED_IN_AS_OTHER",
              message: "signed in as someone else",
            });
          const session = await c.context.internalAdapter.createSession(userUuid);
          if (!session)
            throw new AuthAPIError("FORBIDDEN", {
              code: "SSO_EXPIRED",
              message: "sign-in expired",
            });
          // The provider's own second factor counts for a realm's rule (auth.ts, step e).
          if (out.mfa) await markProviderMfa(session.id);
          const user = await c.context.internalAdapter.findUserById(userUuid);
          if (!user)
            throw new AuthAPIError("FORBIDDEN", {
              code: "SSO_EXPIRED",
              message: "sign-in expired",
            });
          await setSessionCookie(c, { session, user });
          return c.json({ ok: true, returnHost: out.returnHost });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
