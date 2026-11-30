import { defaultSignInPolicy, type SignInMethod, type SignInPolicy } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { db } from "./db";
import { academySignInPolicy, signInFloor } from "./sign-in-policy";
import { academyHostPolicy, tightenToFloor } from "./sign-in-policy-rules";

/*
 * A realm's sign-in policy on its own hosts (sign-in by realm, step e). The authHandler applies it
 * to a session bound to an organization's or an authority's host (custom-host-sign-in.ts):
 *
 *   absolute   the session ends `absoluteHours` after the sign-in (counted from the auth-host
 *              sign-in: a host session keeps its parent's createdAt);
 *   idle       it ends after `idleMinutes` without a request (lastActiveAt, touched at most once
 *              a minute);
 *   methods    a session made with a method the realm does not accept, or not required by it,
 *              ends on its hosts (an unrecorded method too: the person signs in again);
 *   factor     `everyone` (authorities by default; `staff` counts the same on these hosts): a
 *              session with no second factor, and no provider-proved one, keeps only its personal
 *              endpoints until the person steps up (lib/principal-guard.ts). A code emailed for a
 *              step-up is not a second factor here (`realmFactorProved`), and it is refused while
 *              this factor is due (step-up.ts);
 *   step-up    the realm's window replaces the default ten minutes (lib/step-up.ts).
 *
 * The policy is read from tenancy, cached here 30 seconds per realm; when tenancy can't answer,
 * the last value read (up to an hour old) or the realm kind's defaults apply. An organization's
 * policy is then held to the platform floor (Ops' `security.signIn.*`, sign-in-policy.ts): its
 * own values can only make it stricter (ACA-1463).
 *
 * An academy's policy is its own `security.signIn.*` settings, applied on its hosts only once it
 * opted in (`academyRealmPolicy`); until then its older settings apply as before.
 */

const TTL_MS = 30_000;
const STALE_MS = 3_600_000;
const cache = new Map<string, { at: number; policy: SignInPolicy }>();

export async function realmPolicyOf(kind: string, id: string): Promise<SignInPolicy> {
  const key = `${kind}:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.policy;
  try {
    const { policy: saved } = await tenancy.realmPolicy({ kind, id });
    const policy = kind === "organization" ? tightenToFloor(saved, await signInFloor()) : saved;
    if (cache.size > 5000) cache.clear();
    cache.set(key, { at: Date.now(), policy });
    return policy;
  } catch (e) {
    warn("realm policy unavailable", { error: e instanceof Error ? e.name : "error" });
    if (hit && Date.now() - hit.at < STALE_MS) return hit.policy;
    // Never fail open: an authority's defaults are its strictest; an organization's could be
    // looser than what it saved, so its hosts wait for tenancy instead.
    if (kind === "authority") return defaultSignInPolicy("authority");
    throw new Error("realm_policy_unavailable", { cause: e });
  }
}

/**
 * The realm's policy read now from tenancy, never from the cache (and the cache refreshed with it),
 * held to the platform floor for an organization. Throws when tenancy can't answer: the owner
 * lockout checks (org-sso-lockout.ts, auth realm r3) refuse the change rather than act on a stale
 * or default policy.
 */
export async function realmPolicyFresh(kind: string, id: string): Promise<SignInPolicy> {
  const { policy: saved } = await tenancy.realmPolicy({ kind, id });
  const policy = kind === "organization" ? tightenToFloor(saved, await signInFloor()) : saved;
  if (cache.size > 5000) cache.clear();
  cache.set(`${kind}:${id}`, { at: Date.now(), policy });
  return policy;
}

/**
 * The policy a session on an academy's own host is judged by, or null while the academy keeps its
 * older settings (not opted in): nothing more is checked there than before.
 */
export async function academyRealmPolicy(tenantId: string): Promise<SignInPolicy | null> {
  const { optedIn, policy } = await academySignInPolicy(tenantId);
  return optedIn ? academyHostPolicy(policy) : null;
}

export interface RealmSessionFacts {
  createdAt: string | null;
  lastActiveAt: string | null;
  signInMethod: string | null;
  secondFactor: string | null;
  /** A step-up (POST /identity/me/step-up) on this session proves a factor too. */
  secondFactorAt: string | null;
  providerMfa: boolean;
}

export type RealmVerdict =
  | { ok: false; reason: "absolute" | "idle" | "method" }
  | { ok: true; factorDue: boolean; stepUpMinutes: number };

/**
 * Pure: whether the session carries a second factor a realm accepts: a sign-in or step-up with an
 * authenticator app, a backup code or a passkey, or the provider's own MFA. A code emailed for a
 * step-up (`secondFactor = email_code`, step-up.ts) is a mailbox-only proof and is NOT a second
 * factor here (as `requireEnrolledSecondFactor`, lib/step-up.ts, already says). A stamp with no
 * label (`secondFactorAt` alone, an older session) still counts.
 */
export function realmFactorProved(
  s: Pick<RealmSessionFacts, "secondFactor" | "secondFactorAt" | "providerMfa">,
): boolean {
  if (s.providerMfa) return true;
  if (s.secondFactor) return s.secondFactor !== "email_code";
  return !!s.secondFactorAt;
}

/** Pure: the realm policy's verdict on a session at `now`. */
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
  const method = s.signInMethod as SignInMethod | null;
  if (!method || !policy.methods.allowed.includes(method)) return { ok: false, reason: "method" };
  if (policy.methods.required && !policy.methods.required.includes(method))
    return { ok: false, reason: "method" };
  const factorDue = policy.secondFactor !== "off" && !realmFactorProved(s);
  return { ok: true, factorDue, stepUpMinutes: policy.stepUp.minutes };
}

/** Note activity on a realm session, at most once a minute (best effort). */
export async function touchRealmSession(sessionId: string, lastActiveAt: string | null) {
  const last = lastActiveAt ? Date.parse(lastActiveAt) : 0;
  if (Date.now() - last < 60_000) return;
  // The auth-host parent is touched too: when the host session idles out, the parent is as idle
  // and can't silently mint a fresh one (custom-host-sign-in.ts checks it at authorize).
  await db.exec`
    UPDATE "session" SET "lastActiveAt" = now()
    WHERE id = ${sessionId} OR id = (SELECT "parentSessionId" FROM "session" WHERE id = ${sessionId})`.catch(
    () => undefined,
  );
}

/** Whether a parent session went idle beyond a realm's limit while it served the realm's host. */
export async function parentIdleFor(
  kind: string,
  id: string,
  parentSessionId: string,
): Promise<boolean> {
  const row = await db.queryRow<{ last: Date | null }>`
    SELECT "lastActiveAt" AS last FROM "session" WHERE id = ${parentSessionId}`;
  if (!row?.last) return false;
  const policy = await realmPolicyOf(kind, id);
  return Date.now() - row.last.getTime() > policy.session.idleMinutes * 60_000;
}
