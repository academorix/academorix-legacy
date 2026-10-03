import { normalizeEmail } from "@academorix/identity";
import { fromPublicId, newPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError, type Query } from "encore.dev/api";
import log from "encore.dev/log";

import { caller } from "../lib/authz";
import { guard } from "../lib/errors";
import { clientIp, hit, type RateLimitRule } from "../lib/rate-limit";
import { getAuth, isTrustedCallbackURL } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";
import { devSignInAllowed } from "./dev-sign-in";
import { PersonRow } from "./entities";
import { devOutboxEntry, rememberLocale, sendAuthEmail } from "./mailer";
import { getOrm } from "./orm";

/*
 * Self-serve sign-up — the account half (tenancy's `POST /signup/academy` is the academy half).
 *
 *   POST /signup/account     public. Better Auth account + verification email, or (no
 *                            password) a magic link that creates the account already verified.
 *                            The SAME answer for every address: an address that already has an
 *                            account gets an "account exists" email (or a fresh verification
 *                            link if it never verified) — never an error that says so.
 *   POST /signup/resend      public. A new verification link, same answer for every address.
 *   GET  /dev/signup-outbox  LOCAL / TEST ONLY (not_found elsewhere): the last link emailed to
 *                            an address, so a developer can open it without an email provider.
 *
 * Rate limits (cache, hashed keys): 20 / hour per IP and 5 / hour per email, shared by both
 * public endpoints. Better Auth's own limiter stays on outside local.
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

function checkEmail(raw: string): string {
  const email = normalizeEmail(raw ?? "");
  if (!EMAIL.test(email) || email.length > 254)
    throw APIError.invalidArgument("enter a valid email address").withDetails({
      fields: [{ field: "email", message: "Enter a valid email address" }],
    });
  return email;
}

function checkCallback(url: string): string {
  if (!isTrustedCallbackURL(url)) throw APIError.invalidArgument("callbackURL is not allowed");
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
}

export interface RegisterAccountResponse {
  status: "verification_sent";
  email: string;
  method: "password" | "magic_link";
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

export const registerAccount = api(
  // Public on purpose: this is how a visitor gets an account. Rate-limited; no enumeration.
  { expose: true, auth: false, method: "POST", path: "/signup/account", sensitive: true },
  async (req: RegisterAccountRequest): Promise<RegisterAccountResponse> =>
    guard(async () => {
      const email = checkEmail(req.email);
      const firstName = (req.firstName ?? "").trim();
      const lastName = (req.lastName ?? "").trim();
      if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60)
        throw APIError.invalidArgument("enter your first and last name");
      if (req.password !== null && (req.password.length < 12 || req.password.length > 128))
        throw APIError.invalidArgument("use 12 to 128 characters").withDetails({
          fields: [{ field: "password", message: "Use at least 12 characters" }],
        });
      const callbackURL = checkCallback(req.callbackURL);
      await limitSignup(signupIp(), email);
      rememberLocale(email, req.locale === "ar" ? "ar" : "en");
      const name = `${firstName} ${lastName}`;
      const method = req.password === null ? "magic_link" : "password";
      // An address that already has an account gets the reminder (or a fresh verification link).
      // Checked here because Better Auth answers a duplicate sign-up with a silent success (no
      // USER_ALREADY_EXISTS, no email) — the visitor would wait for a link that never comes.
      const existing = await db.queryRow<{
        id: string;
      }>`SELECT id FROM "user" WHERE email = ${email}`;
      if (existing) {
        await remindExisting(email, callbackURL);
        return { status: "verification_sent", email, method };
      }
      try {
        if (req.password === null)
          await getAuth().api.signInMagicLink({
            body: { email, name, callbackURL },
            headers: new Headers(),
          });
        else
          await getAuth().api.signUpEmail({
            body: { email, name, password: req.password, callbackURL },
          });
      } catch (e) {
        const code = errorCode(e);
        if (code.includes("USER_ALREADY_EXISTS") || code.toLowerCase().includes("already exists"))
          await remindExisting(email, callbackURL);
        else if (code.includes("PASSWORD"))
          throw APIError.invalidArgument("choose a stronger password");
        else {
          log.warn("sign-up failed", { code, emailDomain: email.split("@")[1] ?? "" });
          throw APIError.unavailable("sign-up is unavailable; try again");
        }
      }
      return { status: "verification_sent", email, method };
    }),
);

interface ResendRequest {
  email: string;
  callbackURL: string;
}

export const resendVerification = api(
  // Public on purpose (the verify step's "send again"). Same answer for every address.
  { expose: true, auth: false, method: "POST", path: "/signup/resend" },
  async (req: ResendRequest): Promise<{ status: "verification_sent" }> =>
    guard(async () => {
      const email = checkEmail(req.email);
      const callbackURL = checkCallback(req.callbackURL);
      await limitSignup(signupIp(), email);
      const row = await db.queryRow<{ emailVerified: boolean }>`
        SELECT "emailVerified" FROM "user" WHERE email = ${email}`;
      if (row && !row.emailVerified)
        await getAuth().api.sendVerificationEmail({ body: { email, callbackURL } });
      return { status: "verification_sent" };
    }),
);

interface SignupOutboxRequest {
  email: Query<"email">;
}

export interface SignupOutboxResponse {
  entry: { kind: "verify_email" | "magic_link"; url: string } | null;
}

export const signupOutbox = api(
  // Public but LOCAL ONLY: a 404 anywhere but Encore's local cloud (development / test).
  { expose: true, auth: false, method: "GET", path: "/dev/signup-outbox", sensitive: true },
  async (req: SignupOutboxRequest): Promise<SignupOutboxResponse> => {
    if (!devSignInAllowed(appMeta().environment)) throw APIError.notFound("not found");
    const e = devOutboxEntry(normalizeEmail(req.email ?? ""));
    return {
      entry:
        e && (e.kind === "verify_email" || e.kind === "magic_link")
          ? { kind: e.kind, url: e.url }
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
      if (!u) throw APIError.notFound("account not found");
      let personId = u.personId;
      if (!personId) {
        const [given, ...rest] = u.name.trim().split(/\s+/);
        const orm = await getOrm();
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
