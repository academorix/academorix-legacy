import { createHmac } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { warn } from "encore.dev/log";

import { db } from "./db";
import { authSecret } from "./secrets";
import {
  CODE_SIGN_IN_PATH,
  codeIdentifier,
  INVALID_CODE,
  isCodeStateError,
  retiredBySignIn,
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_TRIES,
  SIGN_IN_CODE_TTL_SECONDS,
} from "./sign-in-code-rule";

/*
 * The typed sign-in code (console revamp R1-07, server part): "a link or a manual 6-digit code".
 *
 * One request, one email. The person asks for a sign-in link as always
 * (`POST /auth/sign-in/magic-link`); for an existing account Better Auth's `emailOTP` plugin also
 * stores a code, and the one email carries the link and the code (better-auth.ts `sendMagicLink`,
 * mailer.ts). They then open the link, or type the code in the tab where they started
 * (`POST /auth/sign-in/email-otp` with `{ email, otp }`). Both make a normal browser session
 * through Better Auth's own session path, so the sign-in history row, the new-sign-in mail, the
 * second-factor stamp (none, as after a link) and `session.client` are exactly those of a link.
 *
 *   storage     the `verification` table, one row per address (identifier `sign-in-otp-<email>`,
 *               value `<HMAC-SHA-256 of the code>:<wrong tries>`); never the code itself. The HMAC is
 *               keyed with the Better Auth secret: six digits are only a million values, so a
 *               plain SHA-256 would be reversed in a second by anyone who read the table.
 *   lifetime    ten minutes; the link keeps its fifteen.
 *   single use  Better Auth deletes the row atomically before it compares, so one correct try wins.
 *   tries       five wrong tries and the code is dead (the sixth, even right, is refused and the
 *               row is deleted). A new request replaces the code (the old row is deleted first).
 *   pairing     the code and the link of a request are separate secrets that expire apart; using
 *               one retires the other (`retireSibling`): the code deletes the address's links, a
 *               link deletes its code. A link requested earlier is retired too.
 *   accounts    the code signs in an EXISTING account only (`disableSignUp`): the link of a new
 *               address (sign-up) still creates its account, the code never does; a code for an
 *               address nobody holds answers the same "invalid" as a wrong one.
 *   limits      per address (auth-rate-limit.ts) and per network (the plugin's own rule below);
 *               the request is the magic-link request, with its own per-address limit.
 *   answers     one answer for every refusal (`INVALID_CODE`, 400): wrong, expired, used up by five
 *               tries, never issued, or no such account. Better Auth would answer "expired" and "too
 *               many attempts" only for an address that has a code stored, and in an invite-only
 *               academy only a member gets one, so those words would tell anyone who asks for a link
 *               and tries six times whether an address has an account. The screen words the one
 *               answer ("wrong, or no longer valid: ask for a new code").
 *   routes      only the sign-in route is mounted: the plugin's other routes (verify-email,
 *               password reset, email change, sending a code to any address) answer 404.
 *
 * Never logs the code, the link or the address.
 */

/** Per network, per route: Better Auth's own limiter (the per-address one is auth-rate-limit.ts). */
export const SIGN_IN_CODE_NETWORK_LIMIT = { window: 60, max: 10 } as const;

/** HMAC of the code, keyed with the Better Auth secret (a fixed key only in local / test). */
export async function hashSignInCode(otp: string): Promise<string> {
  const key = authSecret() ?? "academorix-local-sign-in-code-key";
  return createHmac("sha256", key).update(`sign-in-code\n${otp}`).digest("base64url");
}

/** The Better Auth plugin: sign-in by emailed code, sending only from the link request. */
export function signInCodePlugin() {
  const plugin = emailOTP({
    otpLength: SIGN_IN_CODE_LENGTH,
    expiresIn: SIGN_IN_CODE_TTL_SECONDS,
    allowedAttempts: SIGN_IN_CODE_TRIES,
    disableSignUp: true,
    storeOTP: { hash: hashSignInCode },
    rateLimit: { ...SIGN_IN_CODE_NETWORK_LIMIT },
    // Codes are issued by the link request (`createVerificationOTP` in better-auth.ts) and sent
    // in its one email. The plugin's own send route is disabled (`DISABLED_CODE_PATHS`); if it is
    // ever reached, nothing is sent.
    sendVerificationOTP: async () => {
      throw new Error("sign-in codes are sent only with the sign-in link");
    },
  });
  // The after-hook below swaps the body, but Better Auth answers an HTTP request with the status
  // the endpoint threw (403 for "too many attempts"), and a status that differs from the other
  // refusals would tell a used-up code from a wrong one. So the endpoint itself throws the one
  // answer (400); the hook stays as the second line.
  const signIn = plugin.endpoints.signInEmailOTP;
  const foldedSignIn = Object.assign(
    async (...args: Parameters<typeof signIn>) => {
      try {
        return await signIn(...args);
      } catch (e) {
        const code = (e as { body?: { code?: unknown } } | null)?.body?.code;
        if (isCodeStateError(code)) throw APIError.from("BAD_REQUEST", INVALID_CODE);
        throw e;
      }
    },
    { path: signIn.path, options: signIn.options },
  ) as unknown as typeof signIn;
  return {
    ...plugin,
    endpoints: { ...plugin.endpoints, signInEmailOTP: foldedSignIn },
    hooks: {
      ...plugin.hooks,
      after: [
        ...(plugin.hooks?.after ?? []),
        {
          // Turn "expired" and "too many attempts" into the one answer (see `answers` above).
          matcher: (ctx: { path?: string }) => ctx.path === CODE_SIGN_IN_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as { body?: { code?: unknown } } | undefined;
            if (isCodeStateError(returned?.body?.code))
              throw APIError.from("BAD_REQUEST", INVALID_CODE);
          }),
        },
      ],
    },
  };
}

/**
 * A sign-in at `path` used up one credential: retire the other for this account, so using either
 * the link or the code makes the other useless. Best effort: a failure is logged (no address, no
 * value) and never blocks the sign-in that already happened.
 */
export async function retireSibling(
  userId: string,
  path: string | null | undefined,
): Promise<void> {
  const retire = retiredBySignIn(path);
  if (!retire) return;
  try {
    const user = await db.queryRow<{
      email: string;
    }>`SELECT email FROM "user" WHERE id = ${userId}`;
    if (!user) return;
    const email = normalizeEmail(user.email);
    if (retire === "code") {
      await db.exec`DELETE FROM verification WHERE identifier = ${codeIdentifier(email)}`;
      return;
    }
    // The links' rows hold the address in their JSON value (Better Auth's magic-link record);
    // the CASE keeps the cast off every other kind of row.
    await db.exec`
      DELETE FROM verification
      WHERE identifier LIKE 'magic-link:%'
        AND CASE WHEN left(value, 1) = '{' THEN lower(value::jsonb ->> 'email') END = ${email}`;
  } catch (e) {
    // The error text of a failed query can quote the row; log its class and code only.
    warn("sign-in credential not retired", {
      retired: retire,
      error: e instanceof Error ? e.name : "unknown",
      code: (e as { code?: unknown } | null)?.code ?? null,
    });
  }
}
