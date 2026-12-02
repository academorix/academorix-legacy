/*
 * The member session lock (console and Ops, CTO 27 Nov 2026), as pure rules: no Encore, no clock,
 * no storage, so they are unit-tested directly. identity/session-lock.ts feeds them the cache's
 * lock mark and the session row; platform/service-kit/principal-guard.ts refuses a locked session everything but
 * the endpoints tagged `lock-open`.
 *
 * A session is locked from the moment it was locked (`lockedAt`: the person pressed Lock, the app's
 * idle timer fired, or Ops locked its operator authority) until it proves a second factor AFTER
 * that moment (`secondFactorAt`, stamped by the step-up endpoints on the SAME session: a code, a
 * backup code, the emailed code or a passkey). Nothing clears the mark; a later proof supersedes
 * it, and a new lock supersedes that proof.
 */

export interface SessionLockFacts {
  /** When the session was locked (ms); null = it never was. */
  lockedAt: number | null;
  /** When the session last proved a second factor (ms); null = never. */
  secondFactorAt: number | null;
}

/** A factor stamped this far in the future is not trusted (a minute of clock skew is). */
const SKEW_MS = 60_000;

export function sessionLockedNow(f: SessionLockFacts, now: number): boolean {
  if (f.lockedAt === null || !Number.isFinite(f.lockedAt)) return false;
  const proof =
    f.secondFactorAt !== null &&
    Number.isFinite(f.secondFactorAt) &&
    f.secondFactorAt <= now + SKEW_MS
      ? f.secondFactorAt
      : null;
  return !(proof !== null && proof > f.lockedAt);
}

/**
 * The moment a new lock is written: now, but never at or before the session's last proof. A
 * database clock a little ahead of this process would otherwise let the factor proved a moment
 * ago (the unlock just before) satisfy the new lock at once.
 */
export function lockMoment(now: number, secondFactorAt: number | null): number {
  return secondFactorAt !== null && Number.isFinite(secondFactorAt)
    ? Math.max(now, secondFactorAt + 1)
    : now;
}

/** The academy setting `security.idleLock.minutes`: 15 by default, 5 to 60. */
export const IDLE_LOCK_MINUTES = { default: 15, min: 5, max: 60 } as const;

/** A stored value outside the bounds (or of the wrong type) reads as the default. */
export function idleLockMinutesOf(v: unknown): number {
  const b = IDLE_LOCK_MINUTES;
  return typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max ? v : b.default;
}

/** Why a session was locked; anything else reads as "manual". */
export const LOCK_REASONS = ["manual", "idle"] as const;
export type LockReason = (typeof LOCK_REASONS)[number];
export const lockReasonOf = (v: unknown): LockReason => (v === "idle" ? "idle" : "manual");

/**
 * The origin a passkey assertion reports (`clientDataJSON.origin`), accepted for the existing
 * session's step-up only when it is one of our own hosts on the relying party's domain: https
 * (http only for localhost), and the host is the rp id or under it. The browser already refuses an
 * rp id the page's origin does not end with; this keeps a sibling host we do not trust out.
 */
export function passkeyOriginAllowed(
  origin: string,
  rpId: string,
  trustedHost: (hostname: string) => boolean,
): boolean {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.origin !== origin) return false;
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return false;
  const onRp = u.hostname === rpId || u.hostname.endsWith(`.${rpId}`);
  return onRp && trustedHost(u.hostname);
}

/** `clientDataJSON` (base64url) → its `origin`, or null. */
export function reportedOrigin(clientDataJSON: string): string | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8"));
    if (parsed === null || typeof parsed !== "object") return null;
    const origin: unknown = Reflect.get(parsed, "origin");
    return typeof origin === "string" ? origin : null;
  } catch {
    return null;
  }
}

/**
 * Better Auth routes a LOCKED session may not use (exact paths; identity/session-lock-plugin.ts
 * refuses them with `session_locked`). Better Auth's raw endpoint is `auth: false`, so
 * platform/service-kit/principal-guard.ts never sees these; the plugin's hook does. Two kinds:
 *
 *   - changes to the account: a factor, a passkey, the password, the email, the verified phone, the
 *     profile, a linked provider, the account itself; and sending a phone code for the session
 *     (`/phone-number/send-otp` spends a paid SMS and starts `/phone-number/verify`, whose
 *     `updatePhoneNumber` sets the signed-in account's verified phone);
 *   - reads of linked-provider data: the linked accounts, the provider's profile (`/account-info`,
 *     e.g. UAE PASS) and the provider's OAuth tokens (`/get-access-token`, `/refresh-token`).
 *
 * Open by design (pinned in session-lock-rule.test.ts against the installed Better Auth): signing
 * out, reading the session, listing and revoking sessions, `/token` (the JWT carries `sid`, so the
 * lock follows it in auth.ts), `/update-session` (every session field is `input: false`), the
 * password check, the two-factor checks and their code (they never stamp `secondFactorAt`; the
 * step-up endpoint does), passkey sign-in and listing, and every sign-in, sign-up, reset and
 * verification route (they make a new session or prove an address; a locked person may do that).
 * `/set-password` has no HTTP route in Better Auth 1.7 (server only); it stays listed so a version
 * that exposes it again is closed.
 */
export const REFUSED_WHILE_LOCKED: readonly string[] = [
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
  "/phone-number/send-otp",
  "/phone-number/verify",
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
];

/** Whether a Better Auth path is closed to a locked session. */
export function refusedWhileLocked(path: string | undefined): boolean {
  return path !== undefined && REFUSED_WHILE_LOCKED.includes(path);
}

/** Spelled out (Encore's parser and the page share the list). */
export type PasskeyClientError =
  | "NotAllowedError"
  | "AbortError"
  | "TimeoutError"
  | "SecurityError"
  | "InvalidStateError"
  | "NotSupportedError"
  | "NotFoundError"
  | "ConstraintError"
  | "UnknownError"
  | "other";

/**
 * The browser's error names a passkey ceremony can end with (WebAuthn's DOMException names, plus
 * "other" for anything else). Only the name is ever reported: never a message, a credential id, an
 * origin the page did not choose, or anything about the person.
 */
export const PASSKEY_CLIENT_ERRORS: readonly PasskeyClientError[] = [
  "NotAllowedError",
  "AbortError",
  "TimeoutError",
  "SecurityError",
  "InvalidStateError",
  "NotSupportedError",
  "NotFoundError",
  "ConstraintError",
  "UnknownError",
  "other",
];

/** Pure: a reported name read back strictly (anything unknown is "other"). */
export const passkeyClientErrorOf = (v: unknown): PasskeyClientError =>
  PASSKEY_CLIENT_ERRORS.find((e) => e === v) ?? "other";
