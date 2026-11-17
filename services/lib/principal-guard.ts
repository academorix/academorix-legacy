import { getAuthData } from "~encore/auth";
import { middleware } from "encore.dev/api";

import { agentActorRefusal } from "./agent-actor";
import { coded } from "./errors";

/*
 * The principal guard (sign-in by realm, step c; docs/plans/signin-by-realm-2026-11-16.md).
 *
 * An Oversight official's session (an authority principal: AuthData.principal = "authority") has
 * no tenant and must never reach academy data. Every service mounts this guard: an authority
 * principal may call an authenticated exposed endpoint only when that endpoint is tagged
 * `authority` (Oversight's own endpoints, which also call `authorityCaller()`) or `personal` (the
 * person's own account: `GET /identity/me`, step-up, their sessions). Everything else answers
 * `not_found`, exactly as a record outside the caller's reach does (no existence leak).
 *
 * The other direction is `authorityCaller()` (lib/authz.ts): an academy member calling an
 * Oversight endpoint gets the same `not_found`.
 *
 * Public endpoints (`auth: false`) are not targeted: they serve anyone.
 */

/** Tag for Oversight endpoints an official may call. */
export const AUTHORITY_TAG = "authority";
/** Tag for the person's own account endpoints any principal may call. */
export const PERSONAL_TAG = "personal";

/** Pure rule, for tests: whether a call is refused. */
export function refusedForPrincipal(call: {
  principal: string | undefined;
  tags: readonly string[];
}): boolean {
  if (call.principal !== "authority") return false;
  return !call.tags.includes(AUTHORITY_TAG) && !call.tags.includes(PERSONAL_TAG);
}

/** Pure rule: a realm that requires a second factor leaves only personal endpoints until step-up. */
export function refusedForRealmFactor(call: {
  factorDue: boolean | undefined;
  tags: readonly string[];
}) {
  return call.factorDue === true && !call.tags.includes(PERSONAL_TAG);
}

export const principalGuard = middleware(
  { target: { expose: true, auth: true } },
  async (req, next) => {
    const meta = req.requestMeta as { api?: { tags?: string[] } } | undefined;
    const a = getAuthData();
    const tags = meta?.api?.tags ?? [];
    if (refusedForPrincipal({ principal: a?.principal, tags }))
      throw coded.notFound("principal_not_allowed", "not found");
    // F24: an agent marker on an authority principal, or any other claim the rules refuse, is a
    // second line behind withAgentActor: an agent never acts for an official.
    const agentWhy = a ? agentActorRefusal(a) : null;
    if (agentWhy) throw coded.permissionDenied("agent_actor_refused", agentWhy);
    if (refusedForRealmFactor({ factorDue: a?.realmFactorDue, tags }))
      throw coded.failedPrecondition(
        "realm_second_factor_required",
        "confirm a second factor (a code or a passkey) to continue here",
      );
    return next(req);
  },
);
