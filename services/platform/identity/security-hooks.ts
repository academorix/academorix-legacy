import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

import { toPublicId } from "@academorix/db";

import { rememberReportChallenge } from "./passkey-report-challenges";
import { recordSecurityEvent, type SecurityAction } from "./security-events-store";

/*
 * Security events for Better Auth's own endpoints (sign-in by realm, step f): passkeys added or
 * removed, sessions revoked or signed out. Ids and the action only; recorded after a successful
 * answer, never on a refusal.
 */

const BY_PATH: Readonly<Record<string, SecurityAction>> = {
  "/passkey/verify-registration": "passkey.added",
  "/passkey/delete-passkey": "passkey.removed",
  "/revoke-session": "session.revoked",
  "/revoke-sessions": "session.revoked",
  "/revoke-other-sessions": "session.revoked",
};

export function securityHooksPlugin() {
  return {
    id: "academorix-security-events",
    hooks: {
      before: [
        {
          // Sign-in by realm: an organization's or authority's host session never mints a JWT
          // (the JWT would carry no realm and skip its policy; auth.ts refuses one anyway).
          matcher: (ctx) => ctx.path === "/token",
          handler: createAuthMiddleware(async (ctx) => {
            const s = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
            const realm = (s?.session as { realmKind?: string | null } | undefined)?.realmKind;
            if (realm && realm !== "academy")
              throw new APIError("FORBIDDEN", { message: "not available on this address" });
          }),
        },
        {
          // Signing out: recorded before, while the session still answers who it was.
          matcher: (ctx) => ctx.path === "/sign-out",
          handler: createAuthMiddleware(async (ctx) => {
            const s = await getSessionFromCtx(ctx).catch(() => null);
            if (s?.user.id)
              await recordSecurityEvent({
                action: "session.revoked",
                actorId: toPublicId("user", s.user.id),
                details: { via: "sign-out" },
              });
          }),
        },
      ],
      after: [
        {
          // ACA-2765: a sign-in passkey challenge Better Auth just issued (its SHA-256 only), so
          // the signed-out page that runs the ceremony may report its failure once.
          matcher: (ctx) => ctx.path === "/passkey/generate-authenticate-options",
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            if (returned === null || typeof returned !== "object" || returned instanceof Error)
              return;
            await rememberReportChallenge(Reflect.get(returned, "challenge"));
          }),
        },
        {
          matcher: (ctx) => Object.hasOwn(BY_PATH, ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as unknown;
            if (
              returned instanceof Error ||
              (returned as { status?: number } | null)?.status === 400
            )
              return;
            const userId =
              ctx.context.session?.user.id ??
              (await getSessionFromCtx(ctx).catch(() => null))?.user.id;
            if (!userId) return;
            const path = ctx.path ?? "";
            await recordSecurityEvent({
              action: BY_PATH[path]!,
              actorId: toPublicId("user", userId),
              details: { via: path.replace(/^\//, "").replace(/\//g, ".") },
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
