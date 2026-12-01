import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import { hasFresh } from "../../../../../../platform/service-kit/step-up-rule";
import { OPERATOR_FACTORS } from "../../../../../../platform/service-kit/support-access";
import { sessionProved } from "./member-factor-rule";
import { asSecondFactor } from "../functions/second-factor.function";

/*
 * Backup codes as pure rules (ACA-2707): no Encore, no database, no clock of its own, so every rule
 * is unit-tested directly. backup-codes.ts feeds them the stored rows and the server key.
 *
 *   - Ten codes per account, made when a second factor is enrolled (an authenticator app or a
 *     passkey) and again only after a fresh second factor (regenerating replaces all ten). Codes
 *     made while an authenticator is being set up are PENDING (shown, not usable) until its first
 *     code turns it on (backup-codes.ts); a set-up that is never confirmed leaves the old ones.
 *   - A code is ten characters from an alphabet without look-alikes (no 0 / o, 1 / l / i), shown as
 *     two groups of five ("k7m2q-x9p4t", about 49 bits). Typing is forgiving: case, spaces and the
 *     hyphen are ignored.
 *   - Only a keyed hash is stored: HMAC-SHA-256 under the server secret of the account id and the
 *     code. A copy of the table alone gives nothing back, and a hash of one account's code is no use
 *     for another account.
 *   - A candidate is compared with EVERY stored hash of the account in constant time, with no early
 *     exit, so the time taken says nothing about how close a guess was or which code matched.
 *   - Wrong codes share the authenticator's failure counter and lockout (`FACTOR_LOCKOUT`, counted
 *     in backup-codes.ts): ten wrong codes in a row, of either kind, lock both for fifteen minutes.
 */

/** How many codes one issue makes. */
export const BACKUP_CODE_COUNT = 10;
/**
 * ACA-2764: at this many unused codes or fewer the apps nudge the person to make new ones ("Only 2
 * left"). Presentation only: the server never refuses anything because codes run low.
 */
export const BACKUP_CODES_LOW = 2;

/**
 * ACA-2764: the authenticator-app codes identity accepts, pinned. Six digits, a 30-second step,
 * and a code from the step before or after the current one (±1 step, about 30 seconds of clock
 * drift either way); never a wider window. better-auth.ts passes `period` and `digits` to
 * twoFactor; Better Auth 1.7 verifies with `@better-auth/utils/otp`, whose window is 1 unless a
 * caller widens it (none does). totp-window.test.ts proves ±1 accepted and ±2 refused through
 * the real route, so an upgrade that widens it fails the suite.
 */
export const TOTP_POLICY: Readonly<{ period: number; digits: 6 | 8; window: number }> = {
  period: 30,
  digits: 6,
  window: 1,
};
/** Characters per code (two groups of five on screen). */
export const BACKUP_CODE_LENGTH = 10;
/** No 0 / o, 1 / l / i: a code read from paper is typed back right. */
export const BACKUP_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

/**
 * The authenticator's lockout, which backup codes share (Better Auth's twoFactor `accountLockout`
 * is configured with these same numbers in better-auth.ts).
 */
export const FACTOR_LOCKOUT = { maxFailedAttempts: 10, durationSeconds: 15 * 60 } as const;

/** `count` new codes as shown to the person ("k7m2q-x9p4t"), all different. */
export function generateBackupCodes(
  count: number = BACKUP_CODE_COUNT,
  pick: (max: number) => number = (max) => randomInt(0, max),
): string[] {
  const out = new Set<string>();
  while (out.size < count) {
    let raw = "";
    for (let i = 0; i < BACKUP_CODE_LENGTH; i++)
      raw += BACKUP_CODE_ALPHABET[pick(BACKUP_CODE_ALPHABET.length)] ?? "";
    out.add(formatBackupCode(raw));
  }
  return [...out];
}

/** "k7m2qx9p4t" → "k7m2q-x9p4t". */
export function formatBackupCode(raw: string): string {
  const half = BACKUP_CODE_LENGTH / 2;
  return `${raw.slice(0, half)}-${raw.slice(half)}`;
}

/**
 * The code as typed → its canonical form, or null when it cannot be one of ours (wrong length or a
 * character outside the alphabet). Case, spaces and hyphens are ignored.
 */
export function normalizeBackupCode(typed: string): string | null {
  const raw = typed.toLowerCase().replace(/[\s-]+/g, "");
  if (raw.length !== BACKUP_CODE_LENGTH) return null;
  for (const ch of raw) if (!BACKUP_CODE_ALPHABET.includes(ch)) return null;
  return raw;
}

/** The stored form of one code: HMAC-SHA-256 (hex) of the account and the canonical code. */
export function backupCodeHash(userId: string, canonical: string, key: string | Buffer): string {
  return createHmac("sha256", key).update(`backup-code:v1:${userId}:${canonical}`).digest("hex");
}

/**
 * Which stored code the candidate hash matches, or null. Every row is compared, in constant time
 * per row, whatever matched earlier.
 */
export function matchBackupCode(
  rows: readonly { id: string; codeHash: string }[],
  candidateHash: string,
): string | null {
  const candidate = Buffer.from(candidateHash, "utf8");
  let found: string | null = null;
  for (const row of rows) {
    const stored = Buffer.from(row.codeHash, "utf8");
    const same = stored.length === candidate.length && timingSafeEqual(stored, candidate);
    if (same && found === null) found = row.id;
  }
  return found;
}

/** Whether the shared lockout is in force at `now` (ms). An unreadable value is not a lock. */
export function factorLocked(lockedUntil: Date | string | null | undefined, now: number): boolean {
  if (!lockedUntil) return false;
  const until = new Date(lockedUntil).getTime();
  return Number.isFinite(until) && until > now;
}

/** Pure: the label a session carries is a real second factor (not a mailbox proof). */
export function strongFactorLabel(label: string | null | undefined): boolean {
  // The factors that are not the mailbox (lib/support-access.ts; lib/step-up.ts names the same three).
  return typeof label === "string" && OPERATOR_FACTORS.includes(label);
}

/** What a session says about the second factor it proved (the session row's columns). */
export interface SessionFactorFacts {
  secondFactor: string | null;
  secondFactorAt: Date | string | null;
  impersonationId: string | null;
}

/**
 * Pure: may this session add or re-key a factor? Never an Impersonation Session (an operator never
 * proves the member's factor). Then:
 *   - the next sign-in after an approved operator recovery: yes (no enrolment deadlock);
 *   - an account with a factor: only a session that proved one IN THE FRESH WINDOW (as for new
 *     codes: an enrolment ends with new codes, so it asks what making codes asks);
 *   - an account with none, its first enrolment (ACA-2769 D1): a fresh STANDARD proof by this
 *     session (`firstEnrolmentProved`: the code emailed to the member's own address counts), or, for
 *     an operator, who never gets the emailed code, the roster's invite window (`invited`;
 *     operator-sign-in.ts judges it first). A session alone (a stolen one) never plants the first
 *     passkey or authenticator, which would then step it up as a strong factor.
 */
export function enrolAllowed(a: {
  hasFactor: boolean;
  session: SessionFactorFacts;
  recovery: boolean;
  /** An operator's account inside the invite window its roster entry set (operator-sign-in.ts). */
  invited?: boolean;
  now: number;
}): boolean {
  if (a.session.impersonationId) return false;
  if (a.recovery) return true;
  if (a.hasFactor) return regenerateAllowed({ ...a.session, now: a.now });
  return a.invited === true || firstEnrolmentProved({ ...a.session, now: a.now });
}

/**
 * Pure: did this session prove itself freshly enough for an account's FIRST factor? A member's
 * `standard` act: any known factor in the fresh window, the emailed code included; read strictly (a
 * stamp with no known label is none) and never in an Impersonation Session (member-factor-rule.ts
 * `sessionProved`, which the address change of an account with no factor asks too).
 */
export function firstEnrolmentProved(s: SessionFactorFacts & { now: number }): boolean {
  return sessionProved(
    {
      sessionFactor: s.secondFactor,
      sessionFactorAt: s.secondFactorAt,
      impersonated: !!s.impersonationId,
    },
    "standard",
    s.now,
  );
}

/** An account's second-step facts as identity counts them (passkeys, the app, unused codes). */
export interface FactorCounts {
  passkeys: number;
  totp: boolean;
  /** Unused, usable backup codes (pending ones from an unfinished app set-up are not counted). */
  codes: number;
}

/** How many separate second factors the account has: each passkey, and the app. */
export function factorCount(f: Pick<FactorCounts, "passkeys" | "totp">): number {
  return Math.max(0, Math.trunc(f.passkeys)) + (f.totp ? 1 : 0);
}

/**
 * Pure (ACA-2764, server rule): has an operator finished enrolment, so that Ops may open? At least
 * TWO second factors (a passkey and the authenticator app, or two passkeys) AND unused backup
 * codes. One factor is a single device away from a lockout (ACA-2707); the codes are the way back
 * when both are lost. Until this holds the authHandler withholds operator authority (state
 * `enrol`, auth.ts) and Ops asks for what is missing; nothing else about the session changes.
 */
export function operatorEnrolmentComplete(f: FactorCounts): boolean {
  return factorCount(f) >= 2 && f.codes > 0;
}

/**
 * Pure (ACA-2764): an account with a second factor but no unused backup codes. A member whose
 * academy requires a second step for their role must make codes before the console opens
 * (factor-enforcement.ts); for everyone else it is a nudge.
 */
export function backupCodesNeeded(f: FactorCounts): boolean {
  return factorCount(f) > 0 && f.codes <= 0;
}

/** Pure: the apps' "only a few left" nudge (≤ BACKUP_CODES_LOW, and the account has a factor). */
export function backupCodesLow(f: FactorCounts): boolean {
  return factorCount(f) > 0 && f.codes <= BACKUP_CODES_LOW;
}

/** Pure: may this session make new backup codes? A real factor proved in the fresh window. */
export function regenerateAllowed(s: SessionFactorFacts & { now: number }): boolean {
  // An Impersonation Session never proves the member's factor.
  if (s.impersonationId) return false;
  const at = s.secondFactorAt ? new Date(s.secondFactorAt) : null;
  return hasFresh(
    {
      secondFactor: asSecondFactor(s.secondFactor),
      secondFactorAt: at && Number.isFinite(at.getTime()) ? at.toISOString() : null,
      actingFor: null,
    },
    "strong",
    { now: s.now },
  );
}
