import { randomBytes } from "node:crypto";

import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { bearer, genericOAuth, jwt, magicLink, phoneNumber, twoFactor } from "better-auth/plugins";
import { describe, expect, it } from "vitest";

import {
  IDLE_LOCK_MINUTES,
  idleLockMinutesOf,
  lockMoment,
  lockReasonOf,
  passkeyOriginAllowed,
  REFUSED_WHILE_LOCKED,
  refusedWhileLocked,
  reportedOrigin,
  sessionLockedNow,
} from "../functions/session-lock-rule.function";

/*
 * The member session lock's pure rules (session-lock-rule.ts): a lock holds until a factor is
 * proved after it, a new lock always lands after the last proof, the academy's idle setting stays
 * inside 5 to 60 minutes, and a passkey assertion counts only from our own host on the rp id.
 */

const T = 1_800_000_000_000;

describe("sessionLockedNow", () => {
  it("a session never locked is not locked", () => {
    expect(sessionLockedNow({ lockedAt: null, secondFactorAt: null }, T)).toBe(false);
    expect(sessionLockedNow({ lockedAt: null, secondFactorAt: T - 10 }, T)).toBe(false);
  });

  it("a lock holds until a factor is proved AFTER it", () => {
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: null }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: T - 2_000 }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: T - 1_000 }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: T - 999 }, T)).toBe(false);
  });

  it("a factor stamped far in the future does not unlock (a minute of skew does)", () => {
    expect(sessionLockedNow({ lockedAt: T, secondFactorAt: T + 30_000 }, T)).toBe(false);
    expect(sessionLockedNow({ lockedAt: T, secondFactorAt: T + 10 * 60_000 }, T)).toBe(true);
  });

  it("a nonsense time is no proof", () => {
    expect(sessionLockedNow({ lockedAt: T - 5, secondFactorAt: Number.NaN }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: Number.NaN, secondFactorAt: null }, T)).toBe(false);
  });
});

describe("lockMoment", () => {
  it("is now, but never at or before the last proof", () => {
    expect(lockMoment(T, null)).toBe(T);
    expect(lockMoment(T, T - 5_000)).toBe(T);
    // The database clock ran ahead: the unlock a moment ago must not satisfy the new lock.
    expect(lockMoment(T, T + 400)).toBe(T + 401);
    expect(sessionLockedNow({ lockedAt: lockMoment(T, T + 400), secondFactorAt: T + 400 }, T)).toBe(
      true,
    );
  });
});

describe("the academy's idle lock", () => {
  it("is 15 minutes unless a whole number from 5 to 60 was set", () => {
    expect(IDLE_LOCK_MINUTES).toEqual({ default: 15, min: 5, max: 60 });
    expect(idleLockMinutesOf(undefined)).toBe(15);
    expect(idleLockMinutesOf(null)).toBe(15);
    expect(idleLockMinutesOf(5)).toBe(5);
    expect(idleLockMinutesOf(60)).toBe(60);
    expect(idleLockMinutesOf(4)).toBe(15);
    expect(idleLockMinutesOf(61)).toBe(15);
    expect(idleLockMinutesOf(7.5)).toBe(15);
    expect(idleLockMinutesOf("30")).toBe(15);
  });

  it("a lock's reason is manual unless the idle timer said so", () => {
    expect(lockReasonOf("idle")).toBe("idle");
    expect(lockReasonOf("manual")).toBe("manual");
    expect(lockReasonOf(undefined)).toBe("manual");
    expect(lockReasonOf("anything")).toBe("manual");
  });
});

describe("the passkey step-up's origin", () => {
  const ours = (h: string) => h === "academorix.com" || h.endsWith(".academorix.com");
  it("is one of our hosts on the rp id, over https", () => {
    expect(passkeyOriginAllowed("https://academorix.com", "academorix.com", ours)).toBe(true);
    expect(passkeyOriginAllowed("https://ops.academorix.com", "academorix.com", ours)).toBe(true);
  });

  it("refuses another domain, plain http, a host we do not trust and a malformed value", () => {
    expect(passkeyOriginAllowed("https://academorix.co", "academorix.com", ours)).toBe(false);
    expect(passkeyOriginAllowed("https://evilacademorix.com", "academorix.com", () => true)).toBe(
      false,
    );
    expect(passkeyOriginAllowed("http://ops.academorix.com", "academorix.com", ours)).toBe(false);
    expect(passkeyOriginAllowed("https://site.academorix.com", "academorix.com", () => false)).toBe(
      false,
    );
    expect(passkeyOriginAllowed("https://ops.academorix.com/path", "academorix.com", ours)).toBe(
      false,
    );
    expect(passkeyOriginAllowed("not a url", "academorix.com", ours)).toBe(false);
  });

  it("takes plain http on localhost only", () => {
    expect(passkeyOriginAllowed("http://localhost:3200", "localhost", () => true)).toBe(true);
  });

  it("reads the origin the browser reported in clientDataJSON", () => {
    const cd = Buffer.from(
      JSON.stringify({ type: "webauthn.get", origin: "https://ops.academorix.com" }),
    ).toString("base64url");
    expect(reportedOrigin(cd)).toBe("https://ops.academorix.com");
    expect(reportedOrigin("!!")).toBeNull();
    expect(reportedOrigin(Buffer.from("[1]").toString("base64url"))).toBeNull();
  });
});

/*
 * The Better Auth routes a locked session may not use (identity/session-lock-plugin.ts), pinned
 * against the installed Better Auth: every route the member-facing plugins mount (the ones
 * better-auth.ts mounts) is either refused or on the open-by-design list below, so an upgrade that
 * adds or renames a route fails here until someone decides which it is.
 */
const REFUSED = [
  // Changes to the account.
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
  "/change-password",
  "/set-password",
  "/change-email",
  "/update-user",
  "/delete-user",
  "/link-social",
  "/unlink-account",
  // The signed-in account's verified phone (`updatePhoneNumber`), and the paid SMS that starts it.
  "/phone-number/send-otp",
  "/phone-number/verify",
  // Linked-provider data: the accounts, the provider's profile (UAE PASS) and its OAuth tokens.
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
];

const OPEN_BY_DESIGN = [
  "/sign-out",
  "/get-session",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  // The JWT carries `sid`: the lock follows it (auth.ts).
  "/token",
  "/jwks",
  // Every session field is `input: false`: `secondFactorAt` can't be written here.
  "/update-session",
  "/verify-password",
  // They don't stamp `secondFactorAt`; the step-up endpoint does, on the same session.
  "/two-factor/verify-totp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
  "/two-factor/send-otp",
  "/passkey/list-user-passkeys",
  "/passkey/generate-authenticate-options",
  "/passkey/verify-authentication",
  // A new session, or the proof of an address: a locked person may do either.
  "/sign-in/email",
  "/sign-in/social",
  "/sign-in/magic-link",
  "/sign-in/phone-number",
  "/sign-up/email",
  "/magic-link/verify",
  "/callback/:id",
  "/request-password-reset",
  "/reset-password",
  "/reset-password/:token",
  "/phone-number/request-password-reset",
  "/phone-number/reset-password",
  "/send-verification-email",
  "/verify-email",
  // Completes a deletion the person asked for (and proved by email) before the lock; starting one
  // (`/delete-user`) is refused.
  "/delete-user/callback",
  "/ok",
  "/error",
];

/** Server only in Better Auth 1.7 (no HTTP route); listed so a version that exposes it is closed. */
const SERVER_ONLY = ["/set-password"];

/** The routes Better Auth mounts with the plugins better-auth.ts uses (no database is touched). */
function installedRoutes(): string[] {
  const auth = betterAuth({
    baseURL: "http://localhost:4000",
    secret: randomBytes(32).toString("hex"),
    emailAndPassword: { enabled: true },
    logger: { disabled: true },
    plugins: [
      bearer(),
      jwt(),
      passkey({ rpName: "Academorix", rpID: "localhost" }),
      twoFactor({ issuer: "Academorix", allowPasswordless: true }),
      magicLink({ sendMagicLink: () => undefined }),
      phoneNumber({ sendOTP: () => undefined }),
      genericOAuth({ config: [] }),
    ],
  });
  return Object.values(auth.api).flatMap((e: unknown) => {
    const path: unknown =
      typeof e === "function" || (typeof e === "object" && e !== null)
        ? Reflect.get(e, "path")
        : null;
    return typeof path === "string" ? [path] : [];
  });
}

describe("the Better Auth routes a locked session may not use", () => {
  it("refuses exactly the account-changing routes and the linked-provider reads", () => {
    expect([...REFUSED_WHILE_LOCKED].sort()).toEqual([...REFUSED].sort());
    for (const path of REFUSED) expect(refusedWhileLocked(path), path).toBe(true);
  });

  it("keeps signing out, the session, its list and revokes, sign-in and the factor checks open", () => {
    for (const path of OPEN_BY_DESIGN) expect(refusedWhileLocked(path), path).toBe(false);
    expect(refusedWhileLocked(undefined)).toBe(false);
    expect(refusedWhileLocked("")).toBe(false);
    // Exact paths only: a prefix or a longer path is not the route.
    expect(refusedWhileLocked("/phone-number")).toBe(false);
    expect(refusedWhileLocked("/account-info/x")).toBe(false);
  });

  it("names only routes the installed Better Auth has, and decides every route it mounts", () => {
    const routes = installedRoutes();
    expect(routes.length).toBeGreaterThan(40);
    const missing = REFUSED.filter((p) => !SERVER_ONLY.includes(p) && !routes.includes(p));
    expect(missing).toEqual([]);
    for (const p of SERVER_ONLY) expect(routes).not.toContain(p);
    const undecided = routes.filter((p) => !REFUSED.includes(p) && !OPEN_BY_DESIGN.includes(p));
    expect(undecided).toEqual([]);
    const gone = OPEN_BY_DESIGN.filter((p) => !routes.includes(p));
    expect(gone).toEqual([]);
  });
});
