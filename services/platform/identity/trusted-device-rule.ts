import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import {
  TRUSTED_DEVICE_DAY_OPTIONS,
  TRUSTED_DEVICE_MAX_DAYS,
  type TrustedDeviceDaysOption,
} from "./trusted-device-days";

/*
 * "Don't ask again on this device" (ACA-2770): the pure rules. The store is trusted-device-store.ts,
 * the policy reads trusted-device-policy.ts, the sign-in route trusted-device-plugin.ts and the
 * person's endpoints trusted-devices.ts. Nothing here reads a database, a setting or a clock it is not
 * given, so every rule is tested on its own (trusted-device-rule.test.ts).
 *
 * Threat model (HIGH; the board AuthFactor draws the box, Account the list):
 *
 *   T1  a copied token. The browser's token lives in a `__Host-` cookie (HttpOnly, Secure, host-only,
 *       SameSite=Lax), the phone app's in its secure storage; the server keeps only a keyed HMAC. A token
 *       is bound to its account, to the kind of client (browser or app) and to the coarse device label
 *       (browser and system): shown by another browser, another system or the other kind of client it
 *       is refused. It is replaced on every use; the one before is kept as a hash, and a copy shown
 *       after the device moved on is a reuse: the device is forgotten (`trusted_device.reused`).
 *   T2  a token is never a sign-in. It only skips the SECOND step, inside a challenge Better Auth opened
 *       after the same account's password was right (the signed `two_factor` cookie). A token of another
 *       account is refused and that account's row is left alone.
 *   T3  never a step-up. A session made through a trusted device records no second factor
 *       (second-factor.ts): every step-up, the Ops gate, a realm's "factor due" and the operator rules
 *       still ask, exactly as for a password alone.
 *   T4  never for operators, authority officials, or a role an academy marks "always ask"
 *       (`security.trustedDevice.alwaysAsk`). Checked when a device is trusted AND every time one is
 *       used. Any fact that can't be read (the roster, the officials, a setting, a member's roles, the
 *       flag) refuses: the person types their code.
 *   T5  shorter only. The platform's `security.trustedDevice.days` (off, 7, 14 or 30; Ops) is the
 *       longest; an academy may only shorten it (a stricter-only setting); the account's shortest
 *       academy wins. The rule is applied at every use, to devices trusted before it changed too.
 *   T6  account changes void every device: a password change or reset, an email change or its undo,
 *       a factor reset (an owner's or admin's, or the operators'), a recovery, two-step turned off.
 *   T7  no oracle. The sign-in route answers "signed in" or one value-free "ask" (with how long the
 *       box may offer, which only the account's own password-proved challenge can read). No reason.
 *   T8  a fresh stolen session can't mint devices at will: a device is trusted only from the session a
 *       sign-in with the authenticator app made, within ten minutes of it, once per session, never
 *       from a backup code or a step-up; an account keeps at most ten (the oldest goes).
 *   T9  Better Auth's own trust cookie is retired: its body flag is cleared before the two-factor
 *       routes run, and its rows were deleted (migration 52) and are deleted with ours.
 */

export {
  TRUSTED_DEVICE_DAY_OPTIONS,
  TRUSTED_DEVICE_DEFAULT_OPTION,
  TRUSTED_DEVICE_MAX_DAYS,
  type TrustedDeviceDaysOption,
} from "./trusted-device-days";

/** Most trusted devices an account keeps; trusting one more forgets the oldest. */
export const TRUSTED_DEVICES_PER_ACCOUNT = 10;

/** A device can be trusted only this soon after the sign-in that proved the authenticator. */
export const REMEMBER_WINDOW_MS = 10 * 60_000;

/** The factor's stamp and the session's birth are one sign-in when this close (a step-up is later). */
export const REMEMBER_PROOF_SKEW_MS = 60_000;

const DAY_MS = 86_400_000;

/** Pure: whether a value names one of the options. */
export function isDaysOption(v: unknown): v is TrustedDeviceDaysOption {
  return TRUSTED_DEVICE_DAY_OPTIONS.some((o) => o === v);
}

/** Pure: an option's days; anything that is not an option is 0 (off: never fail open). */
export function daysOf(option: unknown): number {
  if (!isDaysOption(option) || option === "off") return 0;
  return Math.min(Number(option), TRUSTED_DEVICE_MAX_DAYS);
}

/** Pure: the longest a device may be trusted, from the platform's option and each academy's. */
export function effectiveDays(platform: unknown, academies: readonly unknown[]): number {
  let days = daysOf(platform);
  for (const a of academies) days = Math.min(days, daysOf(a));
  return days;
}

export type TrustRefusal =
  | "flag_off"
  | "operator"
  | "official"
  | "always_ask"
  | "policy_off"
  | "unreadable";

/** What the policy reads for one account; null = it could not be read. */
export interface TrustFacts {
  flagOn: boolean | null;
  operator: boolean | null;
  official: boolean | null;
  platformDays: unknown;
  /** One entry per active academy membership; null when the memberships could not be read. */
  academies: readonly AcademyTrustFacts[] | null;
}

export interface AcademyTrustFacts {
  /** The academy's effective `security.trustedDevice.days` (already held to the platform's). */
  days: unknown;
  /** The academy's `security.trustedDevice.alwaysAsk` roles. */
  alwaysAsk: unknown;
  /** The member's roles there; null when they could not be read. */
  roles: readonly string[] | null;
}

export type TrustVerdict = { days: number; refusal: null } | { days: 0; refusal: TrustRefusal };

const refuse = (refusal: TrustRefusal): TrustVerdict => ({ days: 0, refusal });

/** Pure: may this account trust a device (and use one), and for how long (T4, T5). */
export function trustVerdict(f: TrustFacts): TrustVerdict {
  if (f.flagOn !== true) return refuse("flag_off");
  if (f.operator === null || f.official === null || f.academies === null)
    return refuse("unreadable");
  if (f.operator) return refuse("operator");
  if (f.official) return refuse("official");
  for (const a of f.academies) {
    if (a.roles === null) return refuse("unreadable");
    const ask = Array.isArray(a.alwaysAsk)
      ? a.alwaysAsk.filter((r): r is string => typeof r === "string")
      : [];
    if (a.roles.some((r) => ask.includes(r))) return refuse("always_ask");
  }
  const days = effectiveDays(
    f.platformDays,
    f.academies.map((a) => a.days),
  );
  return days > 0 ? { days, refusal: null } : refuse("policy_off");
}

/* ----------------------------------------------------------------------------- the token */

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Pure: whether a value is shaped like a device token (32 random bytes, base64url). */
export function isDeviceToken(v: unknown): v is string {
  return typeof v === "string" && TOKEN.test(v);
}

/** A new device token: 32 random bytes, base64url (43 characters). */
export function newDeviceToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The stored HMAC of a token (base64url, 43 characters), keyed by the Better Auth secret. */
export function deviceTokenHash(key: string | Buffer, token: string): string {
  return createHmac("sha256", key).update(`trusted-device\n${token}`).digest("base64url");
}

/** Pure: two stored hashes are the same (constant time). */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/* ---------------------------------------------------------------------------- the cookie */

/**
 * The browser's cookie: `__Host-` (Secure, Path=/, no Domain: never shared with another host, unlike
 * the production session cookie's `Domain=academorix.com`). The environment is in the name, so a
 * local, staging and production cookie never stand in for one another on a shared host name.
 */
export function trustedDeviceCookieName(environment: string): string {
  const env = (environment || "local").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `__Host-academorix-trusted-device-${env}`;
}

/** Pure: the `Set-Cookie` that gives a browser its token until `maxAgeSeconds` from now. */
export function trustedDeviceSetCookie(name: string, token: string, maxAgeSeconds: number): string {
  const age = Math.max(0, Math.floor(maxAgeSeconds));
  return `${name}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
}

/** Pure: the `Set-Cookie` that takes it away. */
export function trustedDeviceClearCookie(name: string): string {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

/** Pure: the first well-formed token a `Cookie` header carries under `name`, or null. */
export function deviceTokenFromCookies(
  header: string | null | undefined,
  name: string,
): string | null {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      if (isDeviceToken(v)) return v;
    }
  }
  return null;
}

/* --------------------------------------------------------------------------- the device */

export type DeviceClient = "web" | "app";

/** The coarse label a device is known by (sign-in-alert.ts `deviceLabel`). */
export interface CoarseLabel {
  browser: string | null;
  os: string | null;
}

/** Pure: a device can be trusted only when its browser (or our app) is known. */
export function labelTrustable(label: CoarseLabel): boolean {
  return typeof label.browser === "string" && label.browser.length > 0;
}

/** Pure: the device showing a token is the one it was given to (T1). */
export function sameDevice(
  stored: { client: DeviceClient; browser: string; os: string | null },
  now: { client: DeviceClient; label: CoarseLabel },
): boolean {
  return (
    stored.client === now.client &&
    stored.browser === now.label.browser &&
    (stored.os ?? null) === (now.label.os ?? null)
  );
}

/** Pure: when a device trusted at `createdAt` for `days` stops being trusted. */
export function expiryFor(createdAt: Date, days: number): Date {
  const d = Math.min(Math.max(days, 0), TRUSTED_DEVICE_MAX_DAYS);
  return new Date(createdAt.getTime() + d * DAY_MS);
}

/** Pure: a cookie's Max-Age for a device that stops being trusted at `expiresAt`. */
export function cookieMaxAge(expiresAt: Date, now: number): number {
  return Math.max(0, Math.floor((expiresAt.getTime() - now) / 1000));
}

export type RememberProof = "ok" | "not_totp" | "not_sign_in" | "too_late";

/**
 * Pure (T8): may this session trust its device? Only the session a sign-in finished with the
 * authenticator app made (a password, then the app's code), within ten minutes of it. A backup code,
 * a passkey, an emailed code, a step-up or a re-issued session never trust a device.
 */
export function rememberProof(
  s: {
    secondFactor: string | null;
    secondFactorAt: Date | null;
    createdAt: Date;
    signInMethod: string | null;
  },
  now: number,
): RememberProof {
  if (s.secondFactor !== "totp" || !s.secondFactorAt) return "not_totp";
  if (s.signInMethod !== "password") return "not_sign_in";
  if (Math.abs(s.secondFactorAt.getTime() - s.createdAt.getTime()) > REMEMBER_PROOF_SKEW_MS)
    return "not_sign_in";
  if (now - s.createdAt.getTime() > REMEMBER_WINDOW_MS || now < s.createdAt.getTime())
    return "too_late";
  return "ok";
}

export type DeviceUseVerdict =
  | "ok"
  | "absent"
  | "other_account"
  | "expired"
  | "other_device"
  | "policy";

/** What the store holds about the device a token names. */
export interface StoredDevice {
  userId: string;
  client: DeviceClient;
  browser: string;
  os: string | null;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Pure (T1, T2, T5): may the device a token names skip this challenge's second step? `days` is the
 * account's policy now (0 = off for it).
 */
export function judgeDeviceUse(
  row: StoredDevice | null,
  f: { challengeUser: string; now: number; days: number; client: DeviceClient; label: CoarseLabel },
): DeviceUseVerdict {
  if (!row) return "absent";
  if (row.userId !== f.challengeUser) return "other_account";
  if (row.expiresAt.getTime() <= f.now) return "expired";
  if (f.days <= 0) return "policy";
  if (expiryFor(row.createdAt, f.days).getTime() <= f.now) return "expired";
  if (!sameDevice(row, { client: f.client, label: f.label })) return "other_device";
  return "ok";
}
