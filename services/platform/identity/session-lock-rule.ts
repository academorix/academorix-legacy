/*
 * The member session lock (console and Ops, CTO 27 Nov 2026), as pure rules: no Encore, no clock,
 * no storage, so they are unit-tested directly. identity/session-lock.ts feeds them the cache's
 * lock mark and the session row; lib/principal-guard.ts refuses a locked session everything but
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
