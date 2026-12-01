import { createHash } from "node:crypto";

import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

import { toPublicId } from "@academorix/db";

import { recordAccountChange } from "../../identity/actions/account-change";
import type { AccountEventKey } from "../../identity/actions/account-events";
import { rememberReportChallenge } from "../../identity/actions/passkey-report-challenges";
import { recordSecurityEvent } from "../services/security-events-store.service";
import { revokeTokensBefore } from "../../identity/actions/token-revocation";

/*
 * Account changes made on Better Auth's own endpoints (sign-in by realm, step f; ACA-2772):
 * passkeys added or removed, the authenticator app turned off, the password changed while signed
 * in, sessions revoked. Each is told through the one account-event table (account-change.ts): the
 * security event, the audit lines, the security email, the push and the operator trail, once.
 * Recorded after a successful answer, never on a refusal. Signing out is recorded too (a security
 * event only: it is not a change to the account).
 *
 * "Sign out everywhere" (`/revoke-sessions`) also moves the member's revoked-before stamp first
 * (token-revocation.ts, ACA-2919), so every token issued before it, a JWT included, is refused
 * within 5 s; when the stamp can't be written the sign-out is refused and can be tried again.
 * One session or the others (`/revoke-session`, `/revoke-other-sessions`) end their rows, and the
 * JWTs minted from them die with them (the authHandler checks a JWT's session).
 */

const BY_PATH: Readonly<Record<string, AccountEventKey>> = {
  "/passkey/verify-registration": "passkey.added",
  "/passkey/delete-passkey": "passkey.removed",
  "/two-factor/disable": "totp.disabled",
  "/change-password": "password.changed",
  "/revoke-session": "session.revoked",
  "/revoke-sessions": "session.revoked",
  "/revoke-other-sessions": "session.revoked",
};

/** Pure: whether a Better Auth answer is a refusal (an error, or a 4xx / 5xx status). */
export function refused(returned: unknown): boolean {
  if (returned instanceof Error) return true;
  if (typeof returned !== "object" || returned === null) return false;
  const status =
    "status" in returned ? returned.status : "statusCode" in returned ? returned.statusCode : null;
  return typeof status === "number" && status >= 400;
}

/** A string field of an object, or null. */
function fieldOf(value: unknown, key: string): string | null {
  if (typeof value !== "object" || value === null || !(key in value)) return null;
  const v: unknown = Reflect.get(value, key);
  return typeof v === "string" && v ? v : null;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/**
 * Pure: the stable key of one change, so a retried request tells it once. A passkey's own id or a
 * revoked token goes in only hashed (never stored: the dispatcher stores a hash of the key).
 */
export function changeKeyFor(
  path: string,
  facts: { sessionId: string | null; body: unknown; returned: unknown; now: number },
): string {
  const at = Math.floor(facts.now / 60_000);
  switch (path) {
    case "/passkey/verify-registration": {
      const id = fieldOf(facts.returned, "id");
      return id ? `passkey:${sha(id)}` : `passkey:${facts.sessionId}:${at}`;
    }
    case "/passkey/delete-passkey": {
      const id = fieldOf(facts.body, "id");
      return id ? `passkey-removed:${sha(id)}` : `passkey-removed:${facts.sessionId}:${at}`;
    }
    case "/revoke-session": {
      const token = fieldOf(facts.body, "token");
      return token ? `revoke:${sha(token)}` : `revoke:${facts.sessionId}:${at}`;
    }
    default:
      return `${path}:${facts.sessionId}:${at}`;
  }
}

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
            const realm = fieldOf(s?.session, "realmKind");
            if (realm && realm !== "academy")
              throw new APIError("FORBIDDEN", { message: "not available on this address" });
          }),
        },
        {
          // Sign out everywhere: the stamp before the rows go (ACA-2919).
          matcher: (ctx) => ctx.path === "/revoke-sessions",
          handler: createAuthMiddleware(async (ctx) => {
            const s = await getSessionFromCtx(ctx).catch(() => null);
            if (!s?.user.id) return;
            try {
              await revokeTokensBefore({
                userId: toPublicId("user", s.user.id),
                cause: "sign_out_everywhere",
              });
            } catch {
              throw new APIError("INTERNAL_SERVER_ERROR", {
                message: "couldn't sign out everywhere; try again",
              });
            }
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
            if (refused(ctx.context.returned)) return;
            const session = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
            const userId = session?.user.id;
            if (!userId) return;
            const path = ctx.path ?? "";
            const event = BY_PATH[path];
            if (!event) return;
            await recordAccountChange({
              event,
              userUuid: userId,
              dedupe: changeKeyFor(path, {
                sessionId: session.session.id,
                body: ctx.body,
                returned: ctx.context.returned,
                now: Date.now(),
              }),
              details: { via: path.replace(/^\//, "").replace(/\//g, ".") },
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
