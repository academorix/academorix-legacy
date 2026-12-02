import { createHash, randomBytes } from "node:crypto";

import type { RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";

/*
 * Self-serve recovery of a member who lost every second factor (ACA-2768), as pure rules: no Encore,
 * no database, no clock of its own. member-recovery.ts feeds them the stored rows and the facts it
 * read; every rule here is unit-tested without Encore (member-recovery-rule.test.ts).
 *
 * The journey: "Can't use any of these?" on the second step, or "I lost my phone or passkey" on
 * "Can't sign in?" (board AuthRecovery), asks for the account's email address. A six-digit code goes
 * to that address and works only in the browser that asked (its verifier's SHA-256 is the challenge
 * on the code row). The code alone restores nothing: it opens a request that WAITS (72 hours by
 * default; the setting `security.recovery.waitHours`, which an academy may only lengthen). During the
 * wait every address and number on the account is told, with a "This wasn't me" link that cancels
 * the request and ends every session on every device, and the owners of the member's academies see a
 * notice. A fresh UAE PASS (SOP2/3) sign-in matching the identity the account had verified BEFORE the
 * request shortens the wait to zero. After the wait the factors are cleared (the operator reset's
 * core, operator-factor-reset.ts) and set-up is due at once for 24 hours.
 *
 * Threat model (stated before the code, HIGH):
 *   - account takeover by whoever holds or phishes the mailbox, or by nobody at all: a second step
 *     removed at once, or before the wait ends (no path completes a request early but the matching
 *     verified identity; the job and the shortening both re-check the wait in SQL);
 *   - the wait shortened below the platform's: by an academy (`stricterOnly: max`, and the effective
 *     wait is the LONGEST of the platform's and every academy the member belongs to), by a setting
 *     out of range (bounded, unreadable reads as the floor), or by a UAE PASS identity linked after
 *     the request was made (refused: the link must be older than the request) or an SOP1 one;
 *   - the real member not told: every notice is sent to the account's address, their devices and, where
 *     an academy runs SMS, their verified number; "This wasn't me" works from any device without a
 *     session and ends every session; a later sign-in that proves a factor stops the request;
 *   - the code used from another browser (bound to the asking browser's challenge; another
 *     browser's try is not counted against the asker) or guessed (five tries per code, three live
 *     codes per account, IP and address limits);
 *   - operators and Oversight officials using this path instead of ACA-2707 or their authority's
 *     admin (refused at the start and again at completion; an unreadable roster counts as on it);
 *   - account enumeration from the start step: the same answer for every address, at the same time
 *     (equal-timing.ts), the same rate limits; why an address can't recover is said only in its
 *     own mailbox;
 *   - a status or cancel token guessed or replayed (256-bit random, stored only as SHA-256; cancel is
 *     idempotent and ends sessions every time it runs);
 *   - the feature on with no switch: the platform flag `identity.memberRecovery` is read per request,
 *     and an unreadable flag is off.
 * Out of model: a hostile database administrator; a member's own device compromised with the
 * mailbox AND the phone that receives the notices; an access JWT already minted before the clearing
 * (it lives to its own short expiry, ACA-2783).
 */

/** The platform flag behind the whole path (packages/academorix/api/src/core/flags.ts). */
export const MEMBER_RECOVERY_FLAG = "identity.memberRecovery";

/** The setting (platform default, an academy may only lengthen it; identity/settings.ts). */
export const MEMBER_RECOVERY_WAIT_SETTING = "security.recovery.waitHours";
/** The default AND the floor of the wait (owner ruling 28 Nov: 72 hours). */
export const MEMBER_RECOVERY_WAIT_HOURS_MIN = 72;
/** The longest wait a setting may ask for: 30 days. */
export const MEMBER_RECOVERY_WAIT_HOURS_MAX = 30 * 24;

/** After the factors are cleared, set-up is due at once for this long (a constant, never a setting). */
export const MEMBER_RECOVERY_ENROL_MS = 24 * 3_600_000;

/** The emailed code: six digits, ten minutes, five tries, at most three live codes per account. */
export const MEMBER_RECOVERY_CODE_LENGTH = 6;
export const MEMBER_RECOVERY_CODE_TTL_MS = 10 * 60_000;
export const MEMBER_RECOVERY_CODE_TRIES = 5;
export const MEMBER_RECOVERY_LIVE_CODES = 3;

/** A UAE PASS sign-in shortens the wait only when its profile was confirmed this recently. */
export const MEMBER_RECOVERY_IDENTITY_FRESH_MS = 5 * 60_000;

/** The public routes' limits (the shared `signupAttempts` counter, hashed keys). */
export const MEMBER_RECOVERY_LIMITS: Readonly<
  Record<"startIp" | "startEmail" | "verifyIp" | "statusIp" | "cancelIp", RateLimitRule>
> = {
  startIp: { bucket: "member-recovery-start-ip", max: 10, windowMs: 3_600_000 },
  startEmail: { bucket: "member-recovery-start-email", max: 3, windowMs: 3_600_000 },
  verifyIp: { bucket: "member-recovery-verify-ip", max: 30, windowMs: 3_600_000 },
  statusIp: { bucket: "member-recovery-status-ip", max: 120, windowMs: 3_600_000 },
  cancelIp: { bucket: "member-recovery-cancel-ip", max: 30, windowMs: 3_600_000 },
};

/**
 * Pure: the wait in hours, from the platform's value and every academy's value the member belongs
 * to. The longest wins (an academy can only lengthen it); each value is read strictly and anything
 * unreadable or out of range is the floor, never less.
 */
export function memberRecoveryWaitHours(platform: unknown, academies: readonly unknown[]): number {
  const read = (v: unknown): number =>
    typeof v === "number" &&
    Number.isInteger(v) &&
    v >= MEMBER_RECOVERY_WAIT_HOURS_MIN &&
    v <= MEMBER_RECOVERY_WAIT_HOURS_MAX
      ? v
      : MEMBER_RECOVERY_WAIT_HOURS_MIN;
  return Math.max(read(platform), ...academies.map(read));
}

export type MemberRecoveryEligibility = "eligible" | "operator" | "official" | "no_factor";

/**
 * Pure: may this account use self-serve recovery? Operators recover in Ops (ACA-2707), officials
 * through their authority's admin or single sign-on; an unreadable roster counts as on it. An
 * account with no second step has nothing to recover (it signs in with its email).
 */
export function memberRecoveryEligibility(f: {
  operator: boolean | "unknown";
  official: boolean;
  hasFactor: boolean;
}): MemberRecoveryEligibility {
  if (f.operator !== false) return "operator";
  if (f.official) return "official";
  if (!f.hasFactor) return "no_factor";
  return "eligible";
}

/** Spelled out (Encore's API parser reads this type in the response). */
export type MemberRecoveryStatus = "waiting" | "cancelled" | "completed" | "closed" | "refused";
export const MEMBER_RECOVERY_STATUSES: readonly MemberRecoveryStatus[] = [
  "waiting",
  "cancelled",
  "completed",
  "closed",
  "refused",
];

export const memberRecoveryStatusOf = (v: unknown): MemberRecoveryStatus =>
  MEMBER_RECOVERY_STATUSES.find((s) => s === v) ?? "closed";

/** How a request ended (stored as a word; the security event carries the same word). */
export type MemberRecoveryEnd =
  | "link"
  | "factor_sign_in"
  | "window"
  | "operator"
  | "official"
  | "no_factor";

/**
 * Pure: what "This wasn't me" does to a request now. A waiting one is cancelled; a completed one
 * whose set-up window is still open is closed (the window ends; the factors are already gone, so the
 * person is told to secure the mailbox and talk to their academy). Either way every session ends.
 * Anything else has already ended: the link answers as it did, and sessions still end (the click
 * says someone else may be in).
 */
export function cancelEffect(input: {
  status: MemberRecoveryStatus;
  enrolUntil: Date | string | null;
  now: number;
}): "cancel" | "close" | "ended" {
  if (input.status === "waiting") return "cancel";
  if (input.status === "completed" && input.enrolUntil) {
    const until = new Date(input.enrolUntil).getTime();
    if (Number.isFinite(until) && input.now < until) return "close";
  }
  return "ended";
}

/**
 * Pure: whether a fresh UAE PASS sign-in shortens a waiting request to zero. The account's UAE PASS
 * link must be OLDER than the request (an identity linked during the wait proves nothing about who
 * asked), verified (SOP2/3), and confirmed by this very sign-in (its profile recorded within
 * MEMBER_RECOVERY_IDENTITY_FRESH_MS and after the request).
 */
export function identityShortens(input: {
  status: MemberRecoveryStatus;
  requestCreatedAt: Date | string;
  linkCreatedAt: Date | string | null;
  level: string | null;
  confirmedAt: Date | string | null;
  now: number;
}): boolean {
  if (input.status !== "waiting" || !input.linkCreatedAt || !input.confirmedAt) return false;
  if (input.level !== "sop2" && input.level !== "sop3") return false;
  const created = new Date(input.requestCreatedAt).getTime();
  const linked = new Date(input.linkCreatedAt).getTime();
  const confirmed = new Date(input.confirmedAt).getTime();
  if (![created, linked, confirmed].every(Number.isFinite)) return false;
  return (
    linked < created &&
    confirmed >= created &&
    input.now - confirmed <= MEMBER_RECOVERY_IDENTITY_FRESH_MS &&
    confirmed <= input.now + 60_000
  );
}

/**
 * The Better Auth callback paths a UAE PASS sign-in can arrive on (the provider id is `uaepass`;
 * sign-in-method.ts names the dashed spelling; Better Auth may report the route's template). The
 * path alone never shortens anything: `identityShortens` also needs the link's fresh confirmation.
 */
export const UAE_PASS_CALLBACK_PATHS: readonly string[] = [
  "/oauth2/callback/uaepass",
  "/oauth2/callback/uae-pass",
  "/oauth2/callback/:providerId",
];

export const isUaePassCallback = (path: string | null | undefined): boolean =>
  typeof path === "string" && UAE_PASS_CALLBACK_PATHS.includes(path);

/** A status or cancel token: 256 random bits, base64url (43 characters). */
export const newRecoveryToken = (): string => randomBytes(32).toString("base64url");

/** What is stored for a token: its SHA-256 (base64url). */
export const tokenHash = (token: string): string =>
  createHash("sha256").update(token).digest("base64url");

/** A token, a challenge or a verifier as the routes accept it: 43 to 128 base64url characters. */
export const wellFormedToken = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{43,128}$/.test(v);

/** A code as typed: exactly six Latin digits. */
export const wellFormedCode = (v: unknown): v is string =>
  typeof v === "string" && new RegExp(`^\\d{${MEMBER_RECOVERY_CODE_LENGTH}}$`).test(v);

/** When the set-up window of a request completed at `now` closes. */
export const enrolUntilAfter = (now: number): Date => new Date(now + MEMBER_RECOVERY_ENROL_MS);

/** The view of a request a status read answers with (never a token, a code or an address). */
export interface MemberRecoveryView {
  status: MemberRecoveryStatus;
  /** Nothing changes before this time (ISO). */
  waitUntil: string;
  /** After completion: set-up is due until this time (ISO); null before. */
  enrolUntil: string | null;
  /** The wait was shortened by a verified identity. */
  shortened: boolean;
}

export function viewOf(row: {
  status: string;
  wait_until: Date | string;
  enrol_until: Date | string | null;
  shortened_by: string | null;
}): MemberRecoveryView {
  return {
    status: memberRecoveryStatusOf(row.status),
    waitUntil: new Date(row.wait_until).toISOString(),
    enrolUntil: row.enrol_until ? new Date(row.enrol_until).toISOString() : null,
    shortened: row.shortened_by !== null,
  };
}
