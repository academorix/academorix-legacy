import { defaultSignInPolicy, ssoFloorBinds, type SignInPolicy } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { db } from "../../../infra/database";
import { academySignInPolicy, signInFloor } from "../../sign_in/services/sign-in-policy.service";
import { organizationSsoConnectionState } from "../../sso/services/sso-connection-state.service";
import {
  academyHostPolicy,
  tightenToFloor,
} from "../../sign_in/functions/sign-in-policy-rules.function";

// The pure verdict lives in realm-session-rule.ts: the OAuth consent (ACA-2715) and the realm entry
// rule on every host (ACA-2778) judge a session with it too.
export {
  judgeRealmSession,
  realmFactorProved,
  type RealmSessionFacts,
  type RealmVerdict,
} from "../actions/realm-session-rule";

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
 *              endpoints until the person steps up (platform/service-kit/principal-guard.ts). A code emailed for a
 *              step-up is not a second factor here (`realmFactorProved`), and it is refused while
 *              this factor is due (step-up.ts);
 *   step-up    the realm's window replaces the default ten minutes (platform/service-kit/step-up.ts).
 *
 * The policy is read from tenancy, cached here 30 seconds per realm; when tenancy can't answer,
 * the last value read (up to an hour old) or the realm kind's defaults apply. An organization's
 * policy is then held to the platform floor (Ops' `security.signIn.*`, sign-in-policy.ts): its
 * own values can only make it stricter (ACA-1463). The floor's single sign-on requirement binds an
 * organization only once its connection passed a test sign-in (ACA-2677 finding 1, CTO ruling
 * 2 Dec 2026, `organizationHeldToFloor`).
 *
 * An academy's policy is its own `security.signIn.*` settings, applied on its hosts only once it
 * opted in (`academyRealmPolicy`); until then its older settings apply as before.
 */

const TTL_MS = 30_000;

/**
 * An organization's (`acc_…`) saved policy held to the platform floor, as identity enforces it: the
 * floor's single sign-on requirement only when its connection is tested (`ssoFloorBinds`). Throws
 * when the connection can't be read (the callers fail closed as for tenancy).
 */
export async function organizationHeldToFloor(
  accountId: string,
  saved: SignInPolicy,
): Promise<SignInPolicy> {
  const [floor, connection] = await Promise.all([
    signInFloor(),
    organizationSsoConnectionState(accountId),
  ]);
  return tightenToFloor(saved, floor, ssoFloorBinds(connection));
}
const STALE_MS = 3_600_000;
const cache = new Map<string, { at: number; policy: SignInPolicy }>();

export async function realmPolicyOf(kind: string, id: string): Promise<SignInPolicy> {
  const key = `${kind}:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.policy;
  try {
    const { policy: saved } = await tenancy.realmPolicy({ kind, id });
    const policy = kind === "organization" ? await organizationHeldToFloor(id, saved) : saved;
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
  const policy = kind === "organization" ? await organizationHeldToFloor(id, saved) : saved;
  if (cache.size > 5000) cache.clear();
  cache.set(`${kind}:${id}`, { at: Date.now(), policy });
  return policy;
}

/**
 * The policy a session on an academy's own host is judged by, or null while the academy keeps its
 * older settings (not opted in): nothing more is checked there than before. `failClosed` throws
 * when the policy can't be read at all (outside assistants' connections, ACA-2715).
 */
export async function academyRealmPolicy(
  tenantId: string,
  failClosed = false,
): Promise<SignInPolicy | null> {
  const { optedIn, policy } = await academySignInPolicy(tenantId, failClosed);
  return optedIn ? academyHostPolicy(policy) : null;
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
