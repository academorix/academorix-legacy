import { createHash, randomBytes } from "node:crypto";

import { normalizeEmail } from "@academorix/identity";
import { fromPublicId, newPublicId } from "@academorix/db";
import { appMeta, currentRequest } from "encore.dev";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { caller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard, withCode } from "#lib/errors";
import { clientIp, hit, type RateLimitRule } from "#lib/rate-limit";
import {
  authTrustedOrigins,
  getAuth,
  isTrustedCallbackURL,
  isTrustedHostname,
} from "../../identity/services/better-auth.service";
import { urlConfirmed } from "../../identity/services/workspace-host-guard.service";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { devSignInAllowed } from "../../identity/actions/dev-sign-in.action";
import { PersonRow } from "../../../database/entities/entities";
import { passwordMessage, passwordRefusal } from "../../identity/actions/password-policy.action";
import {
  failureCode,
  holdToFloor,
  raceToFloor,
} from "../../identity/functions/equal-timing.function";
import {
  devOutboxEntry,
  rememberLocale,
  sendAuthEmail,
} from "../../identity/services/mailer.service";
import { getOrm } from "../../../database/orm";
import { SIGNUP_CLOSED_MESSAGE, signupAllowed } from "../services/signup-gate.service";
import { isLocal } from "../../identity/services/secrets.service";
import {
  checkTurnstile,
  passwordTurnstileEnforced,
  takeNewAccountSlot,
  turnstilePolicy,
} from "../../identity/services/turnstile.service";
import {
  issueSignupNonce,
  NO_NONCE_COOKIE,
  purgeUnprovenAccess,
  unstoredSignupNonceCookie,
} from "../../identity/services/unproven-access.service";

/*
 * Self-serve sign-up — the account half (tenancy's `POST /signup/academy` is the academy half).
 *
 *   POST /signup/account     public. Better Auth account + verification email, or (no
 *                            password) a magic link that creates the account already verified.
 *                            The SAME answer for every address: an address that already has an
 *                            account gets an "account exists" email (or a fresh verification
 *                            link if it never verified) — never an error that says so.
 *   POST /signup/resend      public. A new verification link, same answer for every address.
 *   POST /signup/status      public. `{ claim }` → `{ verified }`: has the address the claim was
 *                            issued for been verified (on any device)? The tab that signed up
 *                            polls it so it can continue by itself when the link is opened on a
 *                            phone. Unknown / expired / malformed claim → `{ verified: false }`.
 *   GET  /dev/signup-outbox  LOCAL / TEST ONLY (not_found elsewhere): the last link emailed to
 *                            an address, so a developer can open it without an email provider.
 *
 * Rate limits (cache, hashed keys): 20 / hour per IP and 5 / hour per email, shared by both
 * public endpoints. Better Auth's own limiter stays on outside local. The status poll has its own
 * counters (`SIGNUP_STATUS_LIMITS`): it runs every 4 s for up to 30 minutes.
 *
 * Sign-up claims (`signup_claims`, migration 4): `registerAccount` returns a random opaque claim
 * (256 bits, base64url) and stores only its SHA-256, bound to the new account (password sign-up,
 * or an unverified address signing up again) or to the address (magic link: the account is created
 * when the link is opened). It expires after 30 minutes and only ever answers one bit — it is NOT
 * exchanged for a session: the password tab signs in with the password it still holds, a
 * magic-link tab is told to continue on the other device or ask for a sign-in link. A claim for
 * an address that already had a VERIFIED account is stored unbound, so it never answers true —
 * the response can't tell the two apart (no enumeration).
 */

export const SIGNUP_LIMITS = {
  ip: { bucket: "signup-ip", max: 20, windowMs: 3_600_000 },
  email: { bucket: "signup-email", max: 5, windowMs: 3_600_000 },
} as const satisfies Record<string, RateLimitRule>;

/** Count one sign-up attempt for this IP and this address (exported for tests). */
export async function limitSignup(
  ip: string | null,
  email: string,
  now = Date.now(),
): Promise<void> {
  if (ip) await hit(signupAttempts, SIGNUP_LIMITS.ip, ip, now);
  await hit(signupAttempts, SIGNUP_LIMITS.email, email, now);
}

/** The caller's address for the IP limit; null in `encore test`, where calls carry none. */
function signupIp(): string | null {
  const ip = clientIp();
  return ip === "unknown" && appMeta().environment.type === "test" ? null : ip;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A refused password, on the `password` field (the console shows it under the input). */
function refusedPassword(message: string) {
  return withCode(
    APIError.invalidArgument(message).withDetails({
      fields: [{ field: "password", message }],
    }),
    "identity_invalid_argument",
  );
}

function checkEmail(raw: string): string {
  const email = normalizeEmail(raw ?? "");
  if (!EMAIL.test(email) || email.length > 254)
    throw withCode(
      APIError.invalidArgument("enter a valid email address").withDetails({
        fields: [{ field: "email", message: "Enter a valid email address" }],
      }),
      "identity_enter_valid_email_address",
    );
  return email;
}

/** A trusted return address whose `<slug>.` host, if any, an academy holds (ACA-952 positive rule). */
async function checkCallback(url: string): Promise<string> {
  if (!isTrustedCallbackURL(url) || !(await urlConfirmed(url, authTrustedOrigins())))
    throw coded.invalidArgument(
      "identity_callbackurl_is_not_allowed",
      "callbackURL is not allowed",
    );
  return url;
}

interface RegisterAccountRequest {
  email: string;
  /** null → passwordless (magic link). */
  password: string | null;
  firstName: string;
  lastName: string;
  locale: string;
  callbackURL: string;
  /**
   * The Cloudflare Turnstile token (action `signup`). Required while `security.turnstile.enforce`
   * is on, ignored while it is off; never stored or logged.
   */
  turnstileToken?: string;
}

export interface RegisterAccountResponse {
  status: "verification_sent";
  email: string;
  method: "password" | "magic_link";
  /**
   * Opaque sign-up claim for `POST /signup/status`. Keep it in the signing-up tab only (memory /
   * sessionStorage) — never in a URL, a log or analytics.
   */
  claim: string;
  /**
   * When this call created a password credential: an httpOnly cookie holding a random nonce, so
   * that only a verification click from THIS browser keeps the password (ACA-2430,
   * identity/unproven-access.ts). Otherwise a harmless already-expired cookie (`NO_NONCE_COOKIE`):
   * the header is always present, because the generated client of a non-browser caller refuses a
   * response without it. The browser stores it; the client never reads it.
   */
  setCookie: Header<"Set-Cookie">;
}

/** A claim answers for 30 minutes (the console stops polling then too). */
export const SIGNUP_CLAIM_TTL_MS = 30 * 60_000;

export const SIGNUP_STATUS_LIMITS = {
  // A poll every 4 s for 30 min is 450 calls, plus focus re-checks; an office NAT may carry a few.
  ip: { bucket: "signup-status-ip", max: 1_200, windowMs: 3_600_000 },
  claim: { bucket: "signup-status-claim", max: 600, windowMs: 3_600_000 },
} as const satisfies Record<string, RateLimitRule>;

/** Count one status check for this IP and this claim (exported for tests). */
export async function limitSignupStatus(
  ip: string | null,
  claim: string,
  now = Date.now(),
): Promise<void> {
  if (ip) await hit(signupAttempts, SIGNUP_STATUS_LIMITS.ip, ip, now);
  await hit(signupAttempts, SIGNUP_STATUS_LIMITS.claim, claim, now);
}

const claimHash = (claim: string) => createHash("sha256").update(claim).digest("hex");
const CLAIM_SHAPE = /^[A-Za-z0-9_-]{22,128}$/;

/** What a claim is bound to: the account, the address (magic link), or nothing (dead). */
type ClaimBinding = { userId: string } | { email: string } | null;

/** Issue a claim; only its hash is stored. Also sweeps claims that expired a day ago. */
async function issueClaim(binding: ClaimBinding): Promise<string> {
  const claim = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SIGNUP_CLAIM_TTL_MS);
  const userId = binding && "userId" in binding ? binding.userId : null;
  const email = binding && "email" in binding ? binding.email : null;
  await db.exec`
    INSERT INTO signup_claims (claim_hash, user_id, email, expires_at)
    VALUES (${claimHash(claim)}, ${userId}, ${email}, ${expires})`;
  await db.exec`DELETE FROM signup_claims WHERE expires_at < now() - interval '1 day'`;
  return claim;
}

const errorCode = (e: unknown): string => {
  const x = e as { body?: { code?: string }; code?: string; message?: string };
  return String(x?.body?.code ?? x?.code ?? x?.message ?? "");
};

/** An existing account: remind it (or re-send the verification link if it never verified). */
async function remindExisting(email: string, callbackURL: string): Promise<void> {
  const row = await db.queryRow<{ emailVerified: boolean }>`
    SELECT "emailVerified" FROM "user" WHERE email = ${email}`;
  if (row && !row.emailVerified) {
    await getAuth().api.sendVerificationEmail({ body: { email, callbackURL } });
    return;
  }
  const signIn = new URL("/sign-in", callbackURL).toString();
  await sendAuthEmail({ to: email, kind: "account_exists", url: signIn });
}

/**
 * The pending credential of an unverified account against what a repeat sign-up sent: `none` (no
 * credential), `same` (the submitted password is the one on file: a double submit), `different`
 * (another password, or a sign-in link was asked for instead).
 */
async function credentialState(
  userUuid: string,
  password: string | null,
): Promise<"none" | "same" | "different"> {
  const row = await db.queryRow<{ password: string | null }>`
    SELECT password FROM "account" WHERE "userId" = ${userUuid} AND "providerId" = 'credential'`;
  if (!row?.password) return "none";
  if (password === null) return "different";
  const ctx = await getAuth().$context;
  return (await ctx.password.verify({ hash: row.password, password })) ? "same" : "different";
}

export interface SignupAvailabilityResponse {
  /** false: sign-up is by invitation only (the Ops setting `signup.inviteOnly` is on). */
  open: boolean;
  /**
   * true while Turnstile is enforced: the sign-up and the sign-in link screens render the widget
   * (site key `VITE_TURNSTILE_SITE_KEY`) and send its token as `turnstileToken`.
   */
  captcha: boolean;
  /**
   * true while the password forms ask for Turnstile (flag `identity.turnstile.passwordForms`,
   * ACA-2952 wave 2): the console's password sign-in, "Forgot password?" and the reset page render
   * the widget and send its token as `turnstileToken`.
   */
  passwordCaptcha: boolean;
}

export const signupAvailability = api(
  // Public on purpose: the sign-up screens show the invite-only message when closed (staging and production).
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/signup/availability" },
  async (): Promise<SignupAvailabilityResponse> => ({
    open: await signupAllowed(),
    captcha: (await turnstilePolicy({ whenUnknown: "default" })).enforce,
    passwordCaptcha: await passwordTurnstileEnforced(),
  }),
);

/**
 * Login-CSRF on `POST /signup/account` (ACA-2430): a page on another site could post a form to it
 * with the victim's address and the attacker's password, and the response's nonce cookie would
 * land in the VICTIM's browser, making the attacker's password the "own" one. So the request must
 * be JSON (an HTML form can send only urlencoded, multipart or text/plain; JSON from another site
 * needs a CORS preflight the gateway answers only for our own origins) and, when it carries an
 * `Origin`, that must be one of ours. No `Origin` is not a browser's POST (curl, a server); the
 * native apps never call this endpoint. A call with no headers at all is server-side (tests).
 */
export function signupPostRefusal(
  h: { contentType?: string | null; origin?: string | null; hasHeaders: boolean },
  originTrusted: (origin: string) => boolean,
): "content_type" | "origin" | null {
  if (!h.hasHeaders) return null;
  if (!/^application\/json\s*(;.*)?$/i.test((h.contentType ?? "").trim())) return "content_type";
  if (h.origin && !originTrusted(h.origin.trim())) return "origin";
  return null;
}

async function assertSignupPostIsOurs(): Promise<void> {
  const req = currentRequest();
  const headers = (req && req.type === "api-call" ? req.headers : {}) as Record<
    string,
    string | string[] | undefined
  >;
  const one = (name: string) => {
    const v = headers[name];
    return Array.isArray(v) ? v[0] : v;
  };
  const refusal = signupPostRefusal(
    {
      contentType: one("content-type"),
      origin: one("origin"),
      hasHeaders: Object.keys(headers).length > 0,
    },
    isTrustedCallbackURL,
  );
  if (refusal === "content_type")
    throw coded.invalidArgument(
      "identity_signup_must_be_json",
      "Send the sign-up from the Academorix sign-up page.",
    );
  // ACA-952: an Origin only the wildcard admits must be an academy's confirmed `<slug>.` host.
  const origin = one("origin")?.trim();
  if (
    refusal === "origin" ||
    (refusal === null &&
      origin &&
      origin !== "null" &&
      !(await urlConfirmed(origin, authTrustedOrigins())))
  )
    throw coded.permissionDenied(
      "identity_signup_origin_refused",
      "This sign-up didn't come from an Academorix page. Open the sign-up page and try again.",
    );
}

export const registerAccount = api(
  // Public on purpose: this is how a visitor gets an account. Rate-limited; no enumeration.
  { expose: true, auth: false, method: "POST", path: "/signup/account", sensitive: true },
  async (req: RegisterAccountRequest): Promise<RegisterAccountResponse> =>
    // Every answer, success or refusal, comes no sooner than the shared floor (equal-timing.ts, ACA-1042): a new
    // address waits for its link's floor in the magic-link hook, and an address that already has an account must not
    // answer faster than that.
    guard(() => holdToFloor(() => registerAccountNow(req))),
);

/** The sign-up itself; `registerAccount` holds its every answer to the floor. */
async function registerAccountNow(req: RegisterAccountRequest): Promise<RegisterAccountResponse> {
  const floorStart = Date.now();
  await assertSignupPostIsOurs();
  const email = checkEmail(req.email);
  const firstName = (req.firstName ?? "").trim();
  const lastName = (req.lastName ?? "").trim();
  if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60)
    throw coded.invalidArgument(
      "identity_enter_your_first_and_last_name",
      "enter your first and last name",
    );
  if (req.password !== null && typeof req.password !== "string")
    throw coded.invalidArgument(
      "identity_choose_password_or_sign_in_link",
      "choose a password or a sign-in link",
    );
  const callbackURL = await checkCallback(req.callbackURL);
  await limitSignup(signupIp(), email);
  // Closed (invite-only: the Ops setting `signup.inviteOnly`, ACA-2135): the same refusal for every
  // address (known or not), so it leaks nothing. Invited people already have an account
  // (created by the invite) and sign in with a link, open or closed.
  if (!(await signupAllowed()))
    throw coded.failedPrecondition("identity_signup_closed_message", SIGNUP_CLOSED_MESSAGE);
  // Cloudflare Turnstile (ACA-2430): asked of every caller while enforcement is on (the native
  // apps never call this endpoint), before anything is looked up or created.
  const policy = await turnstilePolicy();
  await checkTurnstile({
    token: req.turnstileToken,
    action: "signup",
    hostAllowed: isTrustedHostname,
    policy,
  });
  // The platform-wide ceiling on password sign-up attempts per hour: after the per-address and
  // per-network limits and the Turnstile check, BEFORE the address is looked up, so a refusal
  // (a 429) never depends on whether the address has an account.
  if (req.password !== null) await takeNewAccountSlot(policy);
  // The password rule (Platform Minimum + breach check) runs BEFORE the existing-account
  // branch below: refusing a password only for new addresses would tell an attacker which
  // addresses already have an account. Better Auth's hook repeats it on account creation.
  if (req.password !== null) {
    const refusal = await passwordRefusal(req.password, { userUuid: null, email });
    if (refusal) throw refusedPassword(refusal.message);
  }
  rememberLocale(email, req.locale === "ar" ? "ar" : req.locale === "ru" ? "ru" : "en");
  const name = `${firstName} ${lastName}`;
  const method = req.password === null ? "magic_link" : "password";
  // An address that already has an account gets the reminder (or a fresh verification link).
  // Checked here because Better Auth answers a duplicate sign-up with a silent success (no
  // USER_ALREADY_EXISTS, no email) — the visitor would wait for a link that never comes.
  const existing = await db.queryRow<{
    id: string;
    emailVerified: boolean;
  }>`SELECT id, "emailVerified" FROM "user" WHERE email = ${email}`;
  const cookieOpts = { secure: !isLocal(), domain: envConfig().sessionCookieDomain };
  if (existing) {
    // An address that is still unverified and signs up AGAIN, asking for a link or for a
    // password other than the one on file, shows that two different people want it. Whoever
    // made the first credential is unknown (ACA-2430: possibly an attacker, with this very
    // address as the target), so it is dropped before the link goes out: the account is
    // verified with no password, and the owner sets one with "forgot password" or signs in
    // by link. The same password again (a double submit) keeps it. Verified accounts are
    // never touched, and the answer is identical in every case (no enumeration).
    const state = existing.emailVerified
      ? "none"
      : await credentialState(existing.id, req.password);
    if (state === "different") await purgeUnprovenAccess(existing.id);
    const reminder = remindExisting(email, callbackURL);
    if (req.password === null)
      // The link method: a NEW address's email is capped at the floor by the magic-link hook, so this one is
      // capped too (not waited for past it), or a slow mail provider would make a known address answer later.
      // The password method awaits both sides' email in full, so it stays as it was.
      await raceToFloor(
        reminder.catch((e: unknown) =>
          warn("sign-up reminder failed", {
            emailDomain: email.split("@")[1] ?? "",
            code: failureCode(e),
          }),
        ),
        floorStart,
      );
    else await reminder;
    // The cookie has ONE shape for every password sign-up: the same name and attributes, a
    // 43-character value. The same password again on an unverified account gets a fresh REAL
    // nonce (the caller proved it knows the pending password, so it is the one who made it);
    // anything else gets a random value nothing stores. A magic link sets no nonce at all.
    const setCookie =
      req.password === null
        ? NO_NONCE_COOKIE
        : state === "same"
          ? await issueSignupNonce(existing.id, cookieOpts)
          : unstoredSignupNonceCookie(cookieOpts);
    // An unverified address signing up again may follow its new link; a verified one never
    // answers true (the claim is unbound) — the same response either way.
    const claim = await issueClaim(existing.emailVerified ? null : { userId: existing.id });
    return { status: "verification_sent", email, method, claim, setCookie };
  }
  let binding: ClaimBinding = null;
  let setCookie: string | undefined;
  try {
    if (req.password === null) {
      await getAuth().api.signInMagicLink({
        body: { email, name, callbackURL },
        headers: new Headers(),
      });
      binding = { email };
    } else {
      await getAuth().api.signUpEmail({
        body: { email, name, password: req.password, callbackURL },
      });
      const created = await db.queryRow<{ id: string; emailVerified: boolean }>`
            SELECT id, "emailVerified" FROM "user" WHERE email = ${email}`;
      binding = created && !created.emailVerified ? { userId: created.id } : null;
      // This browser made the credential: only its click on the emailed link keeps the password.
      if (created && !created.emailVerified)
        setCookie = await issueSignupNonce(created.id, cookieOpts);
    }
  } catch (e) {
    const code = errorCode(e);
    if (code.includes("USER_ALREADY_EXISTS") || code.toLowerCase().includes("already exists"))
      await remindExisting(email, callbackURL);
    else if (code.includes("PASSWORD"))
      throw refusedPassword(passwordMessage(e) ?? "Choose a stronger password");
    else {
      warn("sign-up failed", { code, emailDomain: email.split("@")[1] ?? "" });
      throw APIError.unavailable("sign-up is unavailable; try again");
    }
  }
  return {
    status: "verification_sent",
    email,
    method,
    claim: await issueClaim(binding),
    // A password sign-up always answers with a nonce-shaped cookie (unstored when the account
    // was not created here); a magic link with the harmless expired one.
    setCookie:
      setCookie ??
      (req.password === null ? NO_NONCE_COOKIE : unstoredSignupNonceCookie(cookieOpts)),
  };
}

interface SignupStatusRequest {
  claim: string;
}

export interface SignupStatusResponse {
  verified: boolean;
}

/** Has the claim's address been verified? false for anything unknown, expired or malformed. */
async function claimVerified(claim: string): Promise<boolean> {
  if (typeof claim !== "string" || !CLAIM_SHAPE.test(claim)) return false;
  const hash = claimHash(claim);
  const row = await db.queryRow<{ user_id: string | null; email: string | null; created_at: Date }>`
    SELECT user_id, email, created_at FROM signup_claims
    WHERE claim_hash = ${hash} AND expires_at > now()`;
  if (!row) return false;
  let verified = false;
  if (row.user_id) {
    const u = await db.queryRow<{ emailVerified: boolean }>`
      SELECT "emailVerified" FROM "user" WHERE id = ${row.user_id}`;
    verified = u?.emailVerified ?? false;
  } else if (row.email) {
    // Magic link: the link creates the account (already verified) — only one created after the
    // claim counts (a minute's slack for clock skew between Better Auth and Postgres).
    const u = await db.queryRow<{ ok: boolean }>`
      SELECT true AS ok FROM "user"
      WHERE email = ${row.email} AND "emailVerified"
        AND "createdAt" >= ${row.created_at}::timestamptz - interval '1 minute'`;
    verified = u?.ok ?? false;
  }
  if (verified)
    await db.exec`
      UPDATE signup_claims SET used_at = now() WHERE claim_hash = ${hash} AND used_at IS NULL`;
  return verified;
}

export const signupStatus = api(
  // Public on purpose: the signing-up tab has no session yet. Answers one bit for a claim only
  // that tab holds; rate-limited; the same shape for every input.
  { expose: true, auth: false, method: "POST", path: "/signup/status", sensitive: true },
  async (req: SignupStatusRequest): Promise<SignupStatusResponse> =>
    guard(async () => {
      const claim = typeof req.claim === "string" ? req.claim : "";
      await limitSignupStatus(signupIp(), claim.slice(0, 128));
      return { verified: await claimVerified(claim) };
    }),
);

interface ResendRequest {
  email: string;
  callbackURL: string;
}

export const resendVerification = api(
  // Public on purpose (the verify step's "send again"). Same answer for every address.
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/signup/resend" },
  async (req: ResendRequest): Promise<{ status: "verification_sent" }> =>
    guard(async () => {
      const email = checkEmail(req.email);
      const callbackURL = await checkCallback(req.callbackURL);
      await limitSignup(signupIp(), email);
      // Only an existing, unverified address gets an email: the send is raced against the shared floor (equal-timing.ts,
      // ACA-1042) so every address answers at the same time, and a failed send is logged (email domain only) instead of
      // answering an error that only a known address could cause.
      const started = Date.now();
      const row = await db.queryRow<{ emailVerified: boolean }>`
        SELECT "emailVerified" FROM "user" WHERE email = ${email}`;
      const work =
        row && !row.emailVerified
          ? getAuth()
              .api.sendVerificationEmail({ body: { email, callbackURL } })
              .catch((e: unknown) =>
                warn("sign-up resend failed", {
                  emailDomain: email.split("@")[1] ?? "",
                  code: failureCode(e),
                }),
              )
          : Promise.resolve();
      await raceToFloor(work, started);
      return { status: "verification_sent" };
    }),
);

interface SignupOutboxRequest {
  email: Query<"email">;
}

export interface SignupOutboxResponse {
  /** `code`: the Ops sign-in email's six-digit code (kind `operator_sign_in` only). */
  entry: {
    kind: "verify_email" | "magic_link" | "operator_sign_in";
    url: string;
    code?: string;
  } | null;
}

export const signupOutbox = api(
  // Public but LOCAL ONLY: a 404 anywhere but Encore's local cloud (development / test).
  { expose: true, auth: false, method: "GET", path: "/dev/signup-outbox", sensitive: true },
  async (req: SignupOutboxRequest): Promise<SignupOutboxResponse> => {
    if (!devSignInAllowed(appMeta().environment))
      throw coded.notFound("identity_not_found", "not found");
    const e = devOutboxEntry(normalizeEmail(req.email ?? ""));
    return {
      entry:
        e && e.kind === "verify_email"
          ? { kind: e.kind, url: e.url }
          : e && (e.kind === "magic_link" || e.kind === "operator_sign_in")
            ? // A magic link of an existing account carries the typed sign-in code too (ACA-2246).
              { kind: e.kind, url: e.url, ...(e.code ? { code: e.code } : {}) }
            : null,
    };
  },
);

export interface AccountStatus {
  userId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  personId: string;
}

/**
 * Internal: the caller's account as tenancy's `createAcademy` needs it — verified or not — and
 * their cross-academy person, created from the account name on first use (a self-served
 * account has none until it founds an academy). The user comes from AuthData only.
 */
export const accountStatus = api(
  { expose: false, auth: true, method: "POST", path: "/internal/identity/account-status" },
  async (): Promise<AccountStatus> =>
    guard(async () => {
      const a = caller();
      const uuid = fromPublicId("user", a.userID);
      const u = await db.queryRow<{
        email: string;
        emailVerified: boolean;
        name: string;
        personId: string | null;
      }>`SELECT email, "emailVerified", name, "personId" FROM "user" WHERE id = ${uuid}`;
      if (!u) throw coded.notFound("identity_account_not_found", "account not found");
      let personId = u.personId;
      if (!personId) {
        const [given, ...rest] = u.name.trim().split(/\s+/);
        const orm = await getOrm();
        // guard-queries: global persons is the global person registry (no tenant column).
        const p = await orm.em.fork().transactional(async (em) => {
          const row = em.create(PersonRow, {
            id: newPublicId("person"),
            givenName: given || u.name,
            familyName: rest.join(" "),
            createdAt: new Date(),
          });
          await em.flush();
          return row;
        });
        // Only the first writer wins; a concurrent call reads the winner back.
        await db.exec`UPDATE "user" SET "personId" = ${p.id} WHERE id = ${uuid} AND "personId" IS NULL`;
        const again = await db.queryRow<{ personId: string }>`
          SELECT "personId" FROM "user" WHERE id = ${uuid}`;
        personId = again!.personId;
      }
      return {
        userId: a.userID,
        email: u.email,
        emailVerified: u.emailVerified,
        name: u.name,
        personId,
      };
    }),
);
