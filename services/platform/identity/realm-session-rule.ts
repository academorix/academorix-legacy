/**
 * @file realm-session-rule.ts
 * @description Pure: a realm sign-in policy's verdict on a session (sign-in by realm, step e). Moved
 * out of realm-policy.ts (which re-exports it) so the OAuth consent (ACA-2715,
 * oauth/realm-rules.ts) judges a session with the very same rule the authHandler applies on a
 * realm's own hosts, and the realm entry rule (realm-entry-rule.ts, ACA-2778) reuses it on every
 * host; all of them are tested without an Encore primitive.
 */
import { isSignInMethod, type SignInPolicy } from "@academorix/domain";

/** What a realm policy judges a session by. */
export interface RealmSessionFacts {
  createdAt: string | null;
  lastActiveAt: string | null;
  signInMethod: string | null;
  secondFactor: string | null;
  /** A step-up (POST /identity/me/step-up) on this session proves a factor too. */
  secondFactorAt: string | null;
  providerMfa: boolean;
}

/** A realm policy's verdict on a session. */
export type RealmVerdict =
  | { ok: false; reason: "absolute" | "idle" | "method" }
  | { ok: true; factorDue: boolean; stepUpMinutes: number };

/**
 * Pure: whether the session carries a second factor a realm accepts: a sign-in or step-up with an
 * authenticator app, a backup code or a passkey, or the provider's own MFA. A code emailed for a
 * step-up (`secondFactor = email_code`, step-up.ts) is a mailbox-only proof and is NOT a second
 * factor here (as `requireEnrolledSecondFactor`, lib/step-up.ts, already says). A stamp with no
 * label (`secondFactorAt` alone, an older session) still counts.
 *
 * @param s - The session's second-factor facts.
 * @returns True when the realm accepts the session's second factor.
 */
export function realmFactorProved(
  s: Pick<RealmSessionFacts, "secondFactor" | "secondFactorAt" | "providerMfa">,
): boolean {
  if (s.providerMfa) return true;
  if (s.secondFactor) return s.secondFactor !== "email_code";
  return !!s.secondFactorAt;
}

/**
 * Pure: the realm policy's verdict on a session at `now`.
 *
 * @param policy - The realm's sign-in policy.
 * @param s - The session's facts.
 * @param now - The time to judge at (ms since the epoch).
 * @returns `ok` with the factor and step-up window, or the reason the session is refused.
 */
export function judgeRealmSession(
  policy: SignInPolicy,
  s: RealmSessionFacts,
  now = Date.now(),
): RealmVerdict {
  const created = s.createdAt ? Date.parse(s.createdAt) : NaN;
  if (Number.isFinite(created) && now - created > policy.session.absoluteHours * 3_600_000)
    return { ok: false, reason: "absolute" };
  const last = s.lastActiveAt ? Date.parse(s.lastActiveAt) : NaN;
  if (Number.isFinite(last) && now - last > policy.session.idleMinutes * 60_000)
    return { ok: false, reason: "idle" };
  // A realm's hosts accept only sessions made with one of its methods; an unrecorded method
  // (a session from before migration 31, a dev sign-in) signs in again.
  const method = isSignInMethod(s.signInMethod) ? s.signInMethod : null;
  if (!method || !policy.methods.allowed.includes(method)) return { ok: false, reason: "method" };
  if (policy.methods.required && !policy.methods.required.includes(method))
    return { ok: false, reason: "method" };
  const factorDue = policy.secondFactor !== "off" && !realmFactorProved(s);
  return { ok: true, factorDue, stepUpMinutes: policy.stepUp.minutes };
}
