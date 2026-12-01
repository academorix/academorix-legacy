import { toPublicId } from "@academorix/db";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";
import { appMeta } from "encore.dev";
import * as z from "zod";

import { factorCodesLocked } from "./backup-codes";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { deviceLabel } from "../../sign_in/services/sign-in-alert.service";
import { trustedDevicesOn, trustPolicyFor } from "./trusted-device-policy";
import {
  cookieMaxAge,
  deviceTokenFromCookies,
  isDeviceToken,
  trustedDeviceCookieName,
  judgeDeviceUse,
  type DeviceClient,
} from "./trusted-device-rule";
import {
  deviceByPreviousToken,
  deviceByToken,
  dropDevice,
  spendDeviceToken,
} from "./trusted-device-store";

/*
 * The trusted device on Better Auth's routes (ACA-2770; rules and threat model in
 * trusted-device-rule.ts).
 *
 *   POST /auth/trusted-device/sign-in   { deviceToken? }
 *       After a right password Better Auth answers `twoFactorRedirect` and holds the challenge in its
 *       signed `two_factor` cookie. The client then asks here first: a device the account trusted
 *       (the browser's `__Host-` cookie; the phone app sends its stored token in the body, and only
 *       a request with no Origin may) finishes the sign-in WITHOUT the second step: the challenge is
 *       spent, the session made (it records no second factor: second-factor.ts, T3) and the device's
 *       token replaced (the browser's cookie, or `deviceToken` in the answer for the app). Anything
 *       else answers `{ signedIn: false, offerDays }`: ask for the second step; `offerDays` is how long
 *       the box "Don't ask again on this device" may offer (0: no box). One answer for every refusal
 *       (T7). No challenge: Better Auth's own `INVALID_TWO_FACTOR_COOKIE`. Off: 404.
 *
 *   before /two-factor/verify-totp, /verify-otp, /verify-backup-code
 *       Better Auth's own `trustDevice` flag is cleared (T9): its trust cookie is never made again.
 *       A device is trusted only through identity's own `POST /identity/me/trusted-devices`
 *       (trusted-devices.ts), after the sign-in.
 *
 * Content types: Better Auth parses JSON and `application/x-www-form-urlencoded` bodies alike; both
 * reach the same checks (a browser form can't carry a body token: it has an Origin).
 */

export const TRUSTED_SIGN_IN_PATH = "/trusted-device/sign-in";

/** Better Auth's two-factor routes whose `trustDevice` body flag is cleared. */
export const BA_TRUST_PATHS: ReadonlySet<string> = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
]);

/** Better Auth's challenge cookie (`two_factor`, signed). */
const TWO_FACTOR_COOKIE = "two_factor";

/** This environment's cookie name (trusted-device-rule.ts). */
export const trustedCookieName = (): string =>
  trustedDeviceCookieName(appMeta().environment.name || "local");

const invalidChallenge = () =>
  new APIError("UNAUTHORIZED", {
    code: "INVALID_TWO_FACTOR_COOKIE",
    message: "Invalid two factor cookie",
  });

const notThere = () => new APIError("NOT_FOUND", { code: "NOT_FOUND", message: "not found" });

/** Give the browser its token (`__Host-`: Secure, Path=/, no Domain; trusted-device-rule.ts). */
function setTrustedCookie(ctx: GenericEndpointContext, token: string, maxAge: number) {
  ctx.setCookie(trustedCookieName(), token, {
    path: "/",
    maxAge,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  });
}

/** Take a token the browser holds away (it names nothing the server would accept). */
function clearTrustedCookie(ctx: GenericEndpointContext) {
  ctx.setCookie(trustedCookieName(), "", {
    path: "/",
    maxAge: 0,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  });
}

/** A field of the request body, read without trusting its shape. */
function bodyField(body: unknown, key: string): unknown {
  return body !== null && typeof body === "object" ? Reflect.get(body, key) : undefined;
}

/** Which kind of client is asking: a browser sends an Origin; the phone app does not. */
export function clientOf(origin: string | null | undefined): DeviceClient {
  return origin ? "web" : "app";
}

/**
 * The token the request shows: a browser's cookie only (a page's script never holds it); the app's
 * body field only. A browser's body token is ignored.
 */
export function shownToken(input: {
  client: DeviceClient;
  cookieHeader: string | null | undefined;
  bodyToken: unknown;
  cookieName: string;
}): string | null {
  if (input.client === "web") return deviceTokenFromCookies(input.cookieHeader, input.cookieName);
  return isDeviceToken(input.bodyToken) ? input.bodyToken : null;
}

type Ask = { signedIn: false; offerDays: number };

async function trustedSignIn(ctx: GenericEndpointContext) {
  if (!(await trustedDevicesOn())) throw notThere();
  const challengeCookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE);
  const challenge = await ctx.getSignedCookie(challengeCookie.name, ctx.context.secret);
  if (!challenge) throw invalidChallenge();
  const pending = await ctx.context.internalAdapter.findVerificationValue(challenge);
  if (!pending || pending.expiresAt.getTime() <= Date.now()) throw invalidChallenge();
  const user = await ctx.context.internalAdapter.findUserById(pending.value);
  if (!user) throw invalidChallenge();

  const policy = await trustPolicyFor(user.id);
  const ask: Ask = { signedIn: false, offerDays: policy.days };
  const client = clientOf(ctx.headers?.get("origin"));
  const token = shownToken({
    client,
    cookieHeader: ctx.headers?.get("cookie"),
    bodyToken: bodyField(ctx.body, "deviceToken"),
    cookieName: trustedCookieName(),
  });
  if (!token) return ctx.json(ask);

  const actorId = toPublicId("user", user.id);
  const row = await deviceByToken(token);
  if (!row) {
    // A copy shown after the device moved on (its token was replaced at its last use): a reuse. The
    // device is forgotten; its owner signs in with the second step and may trust it again (T1).
    const earlier = await deviceByPreviousToken(token);
    if (earlier) {
      await dropDevice(earlier.id);
      await recordSecurityEvent({
        action: "trusted_device.reused",
        actorId: toPublicId("user", earlier.userId),
        details: { client: earlier.client },
      });
    }
    if (client === "web") clearTrustedCookie(ctx);
    return ctx.json(ask);
  }
  const verdict = judgeDeviceUse(row, {
    challengeUser: user.id,
    now: Date.now(),
    days: policy.days,
    client,
    label: deviceLabel(ctx.headers?.get("user-agent")),
  });
  if (verdict === "expired") await dropDevice(row.id);
  if (verdict !== "ok") {
    await recordSecurityEvent({
      action: "trusted_device.refused",
      // Another account's device is never named to this one: the event is this account's.
      actorId,
      details: { reason: verdict, policy: policy.refusal ?? "none" },
    });
    if (client === "web" && verdict === "expired") clearTrustedCookie(ctx);
    return ctx.json(ask);
  }
  // A locked second step stays locked: the device does not open it either.
  if (await factorCodesLocked(user.id)) return ctx.json(ask);

  // The challenge first (single use): a challenge that can't be spent leaves the device's token as
  // it was, so a failure here never makes the device's next sign-in look like a copied token.
  const consumed = await ctx.context.internalAdapter.consumeVerificationValue(challenge);
  if (!consumed || consumed.value !== user.id) {
    expireCookie(ctx, challengeCookie);
    throw invalidChallenge();
  }
  // Then the token (compare-and-swap): of two requests showing it at once, one goes on; the other's
  // challenge is spent, so it signs in with the password again (one value-free refusal).
  const next = await spendDeviceToken(row.id, token);
  if (!next) {
    expireCookie(ctx, challengeCookie);
    throw invalidChallenge();
  }
  const dontRemember = await ctx.getSignedCookie(
    ctx.context.authCookies.dontRememberToken.name,
    ctx.context.secret,
  );
  const session = await ctx.context.internalAdapter.createSession(user.id, !!dontRemember);
  if (!session)
    throw new APIError("INTERNAL_SERVER_ERROR", {
      code: "FAILED_TO_CREATE_SESSION",
      message: "failed to create session",
    });
  await setSessionCookie(ctx, { session, user });
  expireCookie(ctx, challengeCookie);
  if (client === "web") setTrustedCookie(ctx, next.token, cookieMaxAge(next.expiresAt, Date.now()));
  await recordSecurityEvent({
    action: "trusted_device.used",
    actorId,
    details: { client },
  });
  return ctx.json({
    signedIn: true,
    token: session.token,
    user: {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
      image: user.image ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
    // The app's next token (a browser's is in its cookie, never in a body a script can read).
    ...(client === "app" ? { deviceToken: next.token } : {}),
  });
}

export function trustedDevicePlugin() {
  return {
    id: "academorix-trusted-device",
    endpoints: {
      trustedDeviceSignIn: createAuthEndpoint(
        TRUSTED_SIGN_IN_PATH,
        {
          method: "POST",
          body: z.object({ deviceToken: z.string().max(128).optional() }),
        },
        async (ctx) => trustedSignIn(ctx),
      ),
    },
    hooks: {
      before: [
        {
          matcher: (ctx) => BA_TRUST_PATHS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const body: unknown = ctx.body;
            if (body === null || typeof body !== "object") return;
            if (bodyField(body, "trustDevice") === undefined) return;
            return { context: { body: { ...body, trustDevice: false } } };
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
