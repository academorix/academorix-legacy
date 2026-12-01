import { getAuthData } from "~encore/auth";
import { middleware } from "encore.dev/api";

import { coded } from "./errors";
import { refusedForSessionRotation, SESSION_ROTATION_DUE } from "./principal-guard-rule";

export {
  refusedForSessionRotation,
  SESSION_ROTATE_TAG,
  SESSION_ROTATION_DUE,
} from "./principal-guard-rule";

/*
 * The principal guard (sign-in by realm, step c; cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md).
 *
 * An Oversight official's session (an authority principal: AuthData.principal = "authority") has
 * no tenant and must never reach academy data. Every service mounts this guard: an authority
 * principal may call an authenticated exposed endpoint only when that endpoint is tagged
 * `authority` (Oversight's own endpoints, which also call `authorityCaller()`) or `personal` (the
 * person's own account: `GET /identity/me`, step-up, their sessions). Everything else answers
 * `not_found`, exactly as a record outside the caller's reach does (no existence leak).
 *
 * The other direction is `authorityCaller()` (platform/service-kit/authz.ts): an academy member calling an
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

/**
 * Tag for the endpoints a LOCKED session may still call (identity/session-lock.ts, CTO 27 Nov 2026):
 * reading the session (`GET /identity/me`, its factors, `GET /support/session`, the lock's own
 * state), unlocking (the step-up endpoints) and locking again. Signing out and the session list are
 * Better Auth's own routes (`auth: false`, outside this guard). Encore reads tags statically, so
 * endpoints spell it as the literal "lock-open".
 */
export const LOCK_OPEN_TAG = "lock-open";

/** Pure rule: a locked session is refused every endpoint not tagged `lock-open`. */
export function refusedForSessionLock(call: {
  locked: boolean | undefined;
  tags: readonly string[];
}): boolean {
  return call.locked === true && !call.tags.includes(LOCK_OPEN_TAG);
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
    // A locked session (the console's or Ops's lock screen): nothing runs until it is unlocked.
    if (refusedForSessionLock({ locked: a?.sessionLocked, tags }))
      throw coded.permissionDenied(
        "session_locked",
        "this session is locked: unlock it with your second factor to continue",
      );
    // A role changed since this token was issued: only the rotation answers it (ACA-2769).
    if (refusedForSessionRotation({ due: a?.sessionRotationDue, tags }))
      throw coded.permissionDenied(
        SESSION_ROTATION_DUE,
        "this session needs a new token: the app gets one and tries again",
      );
    if (refusedForRealmFactor({ factorDue: a?.realmFactorDue, tags }))
      throw coded.failedPrecondition(
        "realm_second_factor_required",
        "confirm a second factor (a code or a passkey) to continue here",
      );
    return next(req);
  },
);
