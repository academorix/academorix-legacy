import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";
import type { GenericEndpointContext } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { warn } from "encore.dev/log";

import { db } from "./db";
import { authSecret } from "./secrets";
import {
  CODE_BROWSER_COOKIE,
  CODE_SIGN_IN_PATH,
  codeBrowserIdentifier,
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
 *   pairing     the code and the link of a request are separate secrets that expire apart. Using
 *               the code retires the address's links, an earlier link included (`retireSibling`).
 *               Opening a link retires nothing (the lead's decision, 18 Nov): a mail scanner may
 *               open it, and the code must still work for the person; it stays good until it is
 *               used or runs out.
 *   browser     the code works only in the browser that asked for it (F46). The link request
 *               (`POST /auth/sign-in/magic-link`) sets an HttpOnly cookie with a fresh
 *               random value for EVERY address, known or not, so the answer's cookies say nothing
 *               about accounts; a code that is issued stores the value's keyed hash beside it
 *               (`codeBrowserIdentifier`). A code typed without that cookie, or with another
 *               request's, gets the one refusal BEFORE Better Auth looks at the code, so it costs
 *               none of the five tries: someone who reads the mail elsewhere, or forwards it, can
 *               neither sign in with it nor burn it. Ten minutes, like the code; a newer request
 *               from any browser replaces both. The link is not bound: it can be opened on another
 *               device on purpose.
 *   accounts    the code signs in an EXISTING account only (`disableSignUp`): the link of a new
 *               address (sign-up) still creates its account, the code never does; a code for an
 *               address nobody holds answers the same "invalid" as a wrong one.
 *   limits      per address (auth-rate-limit.ts: 10 tries per 15 minutes and a rolling 30 a day,
 *               fail-closed, read from the body Better Auth parsed) and per network (the plugin's
 *               own rule below); the request is the magic-link request, with its own per-address
 *               limit. Ops never takes this route: its origin is refused (operator-sign-in.ts
 *               `OPS_REFUSED_PATHS`), it has its own code (`/operator-sign-in/code`).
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

/** Keyed hash of the asking browser's value (the value itself lives only in its cookie). */
export function hashBrowserValue(value: string): string {
  const key = authSecret() ?? "academorix-local-sign-in-code-key";
  return createHmac("sha256", key).update(`sign-in-code-browser\n${value}`).digest("base64url");
}

/**
 * F46, on a code request: give this browser a fresh value in an HttpOnly cookie (every address,
 * known or not) and return its hash, for `bindCodeToBrowser` once a code is issued.
 */
export function markAskingBrowser(ctx: GenericEndpointContext): string {
  const value = randomBytes(32).toString("base64url");
  const cookie = ctx.context.createAuthCookie(CODE_BROWSER_COOKIE, {
    maxAge: SIGN_IN_CODE_TTL_SECONDS,
  });
  ctx.setCookie(cookie.name, value, cookie.attributes);
  return hashBrowserValue(value);
}

type VerificationStore = GenericEndpointContext["context"]["internalAdapter"];

/** F46, once a code is issued: the address's code works only where `browserHash` came from. */
export async function bindCodeToBrowser(
  store: VerificationStore,
  email: string,
  browserHash: string,
): Promise<void> {
  const identifier = codeBrowserIdentifier(normalizeEmail(email));
  await store.deleteVerificationByIdentifier(identifier);
  await store.createVerificationValue({
    identifier,
    value: browserHash,
    expiresAt: new Date(Date.now() + SIGN_IN_CODE_TTL_SECONDS * 1000),
  });
}

/**
 * Issue the address's sign-in code, replacing any earlier one, and return it (for the one email only). Stored exactly
 * as Better Auth's own `createVerificationOTP` would (identifier `sign-in-otp-<email>`, value `<hash>:0`, ten
 * minutes), so the plugin's sign-in route checks it; issued here so the link request needs no second auth instance.
 */
export async function issueSignInCode(store: VerificationStore, email: string): Promise<string> {
  const identifier = codeIdentifier(normalizeEmail(email));
  const code = String(randomInt(0, 10 ** SIGN_IN_CODE_LENGTH)).padStart(SIGN_IN_CODE_LENGTH, "0");
  await store.deleteVerificationByIdentifier(identifier);
  await store.createVerificationValue({
    identifier,
    value: `${await hashSignInCode(code)}:0`,
    expiresAt: new Date(Date.now() + SIGN_IN_CODE_TTL_SECONDS * 1000),
  });
  return code;
}

/** Whether the code sign-in comes from the browser its address's code was issued to. */
async function fromAskingBrowser(ctx: GenericEndpointContext): Promise<boolean> {
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  if (typeof email !== "string") return false;
  const value = ctx.getCookie(ctx.context.createAuthCookie(CODE_BROWSER_COOKIE).name);
  if (!value) return false;
  const row = await ctx.context.internalAdapter.findVerificationValue(
    codeBrowserIdentifier(normalizeEmail(email)),
  );
  if (!row || row.expiresAt.getTime() <= Date.now()) return false;
  const stored = Buffer.from(row.value);
  const given = Buffer.from(hashBrowserValue(value));
  return stored.length === given.length && timingSafeEqual(stored, given);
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
    // Codes are issued by the link request (`issueSignInCode`, from better-auth.ts) and sent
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
        if (isCodeStateError(code)) throw new APIError("BAD_REQUEST", { ...INVALID_CODE });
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
      before: [
        // (emailOTP has no before-hooks of its own.)
        {
          // F46: another browser's code is refused before it is looked at (see `browser` above).
          matcher: (ctx: { path?: string }) => ctx.path === CODE_SIGN_IN_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            if (!(await fromAskingBrowser(ctx)))
              throw new APIError("BAD_REQUEST", { ...INVALID_CODE });
          }),
        },
      ],
      after: [
        ...(plugin.hooks?.after ?? []),
        {
          // Turn "expired" and "too many attempts" into the one answer (see `answers` above).
          matcher: (ctx: { path?: string }) => ctx.path === CODE_SIGN_IN_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as { body?: { code?: unknown } } | undefined;
            if (isCodeStateError(returned?.body?.code))
              throw new APIError("BAD_REQUEST", { ...INVALID_CODE });
          }),
        },
      ],
    },
  };
}

/**
 * A sign-in with the code used it up: retire the account's links, so the link of the same mail (or
 * an earlier one) no longer signs in. A link sign-in retires nothing (see `pairing` above). Best
 * effort: a failure is logged (no address, no value) and never blocks the sign-in that happened.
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
    // The links' rows hold the address in their JSON value (Better Auth's magic-link record);
    // the CASE keeps the cast off every other kind of row.
    await db.exec`
      DELETE FROM verification
      WHERE identifier LIKE 'magic-link:%'
        AND CASE WHEN left(value, 1) = '{' THEN lower(value::jsonb ->> 'email') END = ${email}`;
    // The used code's browser binding (F46) has nothing left to guard.
    await db.exec`DELETE FROM verification WHERE identifier = ${codeBrowserIdentifier(email)}`;
  } catch (e) {
    // The error text of a failed query can quote the row; log its class and code only.
    warn("sign-in credential not retired", {
      retired: retire,
      error: e instanceof Error ? e.name : "unknown",
      code: (e as { code?: unknown } | null)?.code ?? null,
    });
  }
}
