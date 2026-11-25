import { createHash, randomBytes } from "node:crypto";

import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";

import { db } from "./db";

/*
 * Unproven access (ACA-2170). Sign-up is open in every environment, so anyone can register an
 * address they do not own, with a password of their own. That account is unverified and cannot
 * sign in (`requireEmailVerification`), but the credential sits in the database, waiting for the
 * real owner to prove the address by some OTHER route (a magic link, an invite, a provider, an
 * operator). The rule that closes it:
 *
 *   An address that becomes verified by anything other than its own verification link keeps no
 *   credential and no session from before the proof.
 *
 * Three layers hold it:
 *   1. Migration 33's trigger on "user"."emailVerified": every false → true write purges, unless
 *      `markOwnVerification` wrote this user's one-time mark first. This is the layer that does
 *      not depend on a route, so a path nobody listed (a provider link, our own SQL) is covered.
 *      The mark is written only for a click from the browser that made the credential (its nonce
 *      cookie, `issueSignupNonce`, migration 34), never for a link someone else caused to be
 *      mailed (a stranger's sign-up, an operator's resend, a repeated sign-up).
 *   2. Better Auth's magic link verify (`revokeUnprovenAccountAccess`) purges before it verifies.
 *   3. `purgeUnprovenAccess` below, called where we know an address is being claimed by someone
 *      else while it is STILL unverified: an invite (`createUser`) or a second sign-up for it.
 */

/** Drop the password credential and every session of a user (their other links are not touched). */
export async function purgeUnprovenAccess(userUuid: string): Promise<void> {
  await db.exec`DELETE FROM "account" WHERE "userId" = ${userUuid} AND "providerId" = 'credential'`;
  await db.exec`DELETE FROM "session" WHERE "userId" = ${userUuid}`;
}

/** The cookie that proves a verification click comes from the browser that made the credential. */
export const SIGNUP_NONCE_COOKIE = "academorix-signup-nonce";
/** Matches the verification link's own lifetime (better-auth.ts `emailVerification.expiresIn`). */
export const SIGNUP_NONCE_TTL_SECONDS = 24 * 60 * 60;
/** A mark outlives the request by no more than this (it is also deleted when the request ends). */
const MARK_TTL_SECONDS = 30;

/**
 * What a sign-up that created no credential sends instead (a magic link, an address that already
 * had an account): an expired cookie of another name, so it touches nothing, in particular not
 * the nonce of an earlier sign-up from the same browser.
 */
export const NO_NONCE_COOKIE = "academorix-signup-none=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * A password sign-up just created a credential for this user: remember a hash of a fresh random
 * nonce and return the `Set-Cookie` value that puts the nonce in the signing-up browser
 * (httpOnly, Secure outside a local run, SameSite=Lax so the emailed link's top-level GET sends it).
 */
export async function issueSignupNonce(
  userUuid: string,
  opts: { secure: boolean; domain: string },
): Promise<string> {
  const nonce = randomBytes(32).toString("base64url");
  await db.exec`
    INSERT INTO signup_nonces (user_id, nonce_hash, expires_at)
    VALUES (${userUuid}, ${sha256(nonce)}, now() + make_interval(secs => ${SIGNUP_NONCE_TTL_SECONDS}))
    ON CONFLICT (user_id) DO UPDATE SET nonce_hash = EXCLUDED.nonce_hash, expires_at = EXCLUDED.expires_at`;
  await db.exec`DELETE FROM signup_nonces WHERE expires_at < now()`;
  return [
    `${SIGNUP_NONCE_COOKIE}=${nonce}`,
    "Path=/",
    `Max-Age=${SIGNUP_NONCE_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(opts.secure ? ["Secure"] : []),
    ...(opts.domain ? [`Domain=${opts.domain}`] : []),
  ].join("; ");
}

/** The nonce in a `Cookie` header, or null. */
export function nonceFromCookie(cookieHeader: string | null | undefined): string | null {
  for (const part of (cookieHeader ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === SIGNUP_NONCE_COOKIE) {
      const v = part.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{20,128}$/.test(v) ? v : null;
    }
  }
  return null;
}

/**
 * Does this verification click come from the browser that made the user's credential? True only
 * when the request's cookie hashes to the user's unexpired nonce, and then the nonce is consumed
 * (one use). Any other click, from another device or for a link someone else caused to be sent,
 * is false.
 */
export async function consumeSignupNonce(
  userUuid: string,
  cookieHeader: string | null | undefined,
): Promise<boolean> {
  const nonce = nonceFromCookie(cookieHeader);
  if (!nonce) return false;
  const row = await db.queryRow<{ user_id: string }>`
    DELETE FROM signup_nonces
     WHERE user_id = ${userUuid} AND nonce_hash = ${sha256(nonce)} AND expires_at > now()
    RETURNING user_id`;
  return !!row;
}

/**
 * Called by Better Auth just before it verifies an address from an emailed link
 * (`emailVerification.beforeEmailVerification`). Writes the one-time mark that tells the trigger
 * this verification is the sign-up's own, so the password chosen at sign-up survives, only when:
 *   - the click came from the browser that created the credential (its nonce cookie), or
 *   - there is no request at all: our own server code calling Better Auth directly (never a click;
 *     over HTTP a request always exists).
 * Anything else (another device, a link a stranger's sign-up or an operator's resend caused to be
 * mailed) leaves no mark: the trigger purges, the person stays signed in through
 * `autoSignInAfterVerification` and sets a password later (sign-in link or "forgot password").
 */
export async function markOwnVerification(userUuid: string): Promise<void> {
  await db.exec`
    INSERT INTO email_verification_marks (user_id, expires_at)
    VALUES (${userUuid}, now() + make_interval(secs => ${MARK_TTL_SECONDS}))
    ON CONFLICT (user_id) DO UPDATE SET expires_at = EXCLUDED.expires_at`;
  await db.exec`DELETE FROM email_verification_marks WHERE expires_at < now()`;
}

export async function claimOwnVerification(
  userUuid: string,
  request: Request | undefined,
): Promise<void> {
  if (request === undefined || (await consumeSignupNonce(userUuid, request.headers.get("cookie"))))
    await markOwnVerification(userUuid);
}

/** The mark must not outlive the request: deleted when the verification ends, however it ends. */
export async function clearOwnVerification(userUuid: string): Promise<void> {
  await db.exec`DELETE FROM email_verification_marks WHERE user_id = ${userUuid}`;
}

/** The same, by the address a verification token names (the request's end, success or refusal). */
export async function clearOwnVerificationForToken(token: string | undefined): Promise<void> {
  try {
    const payload = JSON.parse(
      Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString(),
    );
    if (typeof payload?.email !== "string") return;
    await db.exec`
      DELETE FROM email_verification_marks
       WHERE user_id = (SELECT id FROM "user" WHERE email = ${payload.email.toLowerCase()})`;
  } catch {
    // a malformed token never wrote a mark
  }
}

/** Clears the mark when a `/verify-email` request ends, success or refusal (a redirect is a refusal too). */
export function ownVerificationPlugin() {
  return {
    id: "academorix-own-verification",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === "/verify-email",
          handler: createAuthMiddleware(async (ctx) => {
            await clearOwnVerificationForToken(ctx.query?.token);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
