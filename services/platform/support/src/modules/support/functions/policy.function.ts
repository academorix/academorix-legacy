import {
  SUPPORT_GRANT_DEFAULT_HOURS,
  SUPPORT_GRANT_HOURS,
  SUPPORT_GRANT_MAX_HOURS,
} from "@academorix/api";

import type { AuthData } from "#lib/auth-data";
import {
  OPERATOR_FACTOR_REQUIRED,
  OPERATOR_FACTORS,
  OPERATOR_ENROLMENT_INCOMPLETE,
  OPERATOR_SESSION_EXPIRED,
  OPERATOR_SESSION_LOCKED,
  operatorFactorPresent,
  operatorFactorSatisfied,
  operatorSessionBlock,
} from "#lib/support-access";
import { coded } from "#lib/errors";

/*
 * Pure rules of Support Access (spec 046) — no database, no Encore runtime beyond APIError, so
 * they are unit-tested directly.
 */

/**
 * Allowed grant durations in hours (criterion 1.1; Open Question 3: 1, 4, 24, 72; owner decision
 * P-11, 2026-11-10: 24 hours by default, 7 days at most). One list with the apps' picker.
 */
export const GRANT_HOURS = SUPPORT_GRANT_HOURS;
export type GrantHours = (typeof GRANT_HOURS)[number];
export const DEFAULT_GRANT_HOURS = SUPPORT_GRANT_DEFAULT_HOURS;
export const MAX_GRANT_HOURS = SUPPORT_GRANT_MAX_HOURS;

export const REASON_MIN = 10;
export const REASON_MAX = 500;

export type GrantScope = "account" | "academy";
export type GrantStatus = "active" | "revoked" | "expired";

/**
 * Operator capabilities on the roster: `support` enters sessions and acts on academies, `roster`
 * changes the roster and reads the operator trail, `verification_review` decides
 * identity-verification cases (backlog 17.5), `releases` sets the apps' minimum / force-update
 * versions (ACA-505), `platform_config` writes flags, platform settings and the platform banner,
 * `billing` changes an academy's plan, trial, credit and offer. Least privilege: none implies
 * another (authority.ts lists what each carries).
 */
export { OPERATOR_CAPABILITIES, type OperatorCapability } from "@academorix/api";

export function isGrantHours(n: number): n is GrantHours {
  return (GRANT_HOURS as readonly number[]).includes(n) && n <= MAX_GRANT_HOURS;
}

/** The refusal for a duration outside the list. */
export const GRANT_HOURS_RULE = "hours must be 1, 4, 24, 72 or 168";

/**
 * The reason, trimmed, or `invalid_argument` outside `rule` (default 10–500 characters, the
 * Support Grant rule). Operator writes pass the live platform rule (`ops.reason.*`) through
 * `operatorReason` / `operatorReasonRule` (./settings-read.ts).
 */
export function validReason(
  reason: string | undefined,
  rule: { min: number; max: number } = { min: REASON_MIN, max: REASON_MAX },
): string {
  const r = (reason ?? "").trim();
  if (r.length < rule.min || r.length > rule.max)
    throw coded.invalidArgument(
      "support_reason_must_be_characters",
      `reason must be ${rule.min}–${rule.max} characters`,
    );
  return r;
}

/** Whether the caller holds `role` anywhere in the active academy. */
export function holdsRole(a: Pick<AuthData, "grants">, role: string): boolean {
  return a.grants.some((g) => g.role === role);
}

/** Academy Owner: holds `owner` in the active academy (criterion 1.4). */
export function isAcademyOwner(a: Pick<AuthData, "grants" | "tenantID">): boolean {
  return !!a.tenantID && holdsRole(a, "owner");
}

/** Owners and admins see every academy grant of their academy (criterion 2.4). */
export function seesAcademyGrants(a: Pick<AuthData, "grants" | "tenantID">): boolean {
  return !!a.tenantID && (holdsRole(a, "owner") || holdsRole(a, "admin"));
}

/** The academy's root ltree label from any granted path (`elite.dubai.u10` → `elite`). */
export function rootPathOf(paths: readonly string[]): string | null {
  const roots = [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort();
  return roots[0] ?? null;
}

/** Effective status: an `active` grant past its expiry is `expired` even before the sweep. */
export function effectiveStatus(status: string, expiresAt: Date, now = new Date()): GrantStatus {
  if (status === "active" && expiresAt.getTime() <= now.getTime()) return "expired";
  return status as GrantStatus;
}

/**
 * Support access itself is never managed from inside an Impersonation Session: no grant created,
 * revoked or entered, no ticket filed, no chat identity issued as the member.
 */
export function refuseInsideSession(a: Pick<AuthData, "actingFor">): void {
  if (a.actingFor)
    throw coded.permissionDenied(
      "support_not_available_under_support_access",
      "not available under support access",
    );
}

/**
 * The caller must be an Operator outside any session; anyone else gets `not_found`. Then the
 * second factor on this sign-in, and the operator session policy (identity/operator-session.ts):
 * an idle-locked session answers `operator_session_locked` (the Ops app shows its lock screen
 * and asks for the factor), one past the operator maximum age `operator_session_expired` (it
 * signs out).
 */
export function requireOperatorFlag(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor" | "operatorSession">,
): void {
  if (a.operator !== true || a.actingFor) throw coded.notFound("support_not_found", "not found");
  if (!operatorFactorPresent(a))
    throw coded.permissionDenied("support_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
  const block = operatorSessionBlock(a);
  if (block === "idle")
    throw coded.permissionDenied("operator_session_locked", OPERATOR_SESSION_LOCKED);
  if (block === "expired")
    throw coded.permissionDenied("operator_session_expired", OPERATOR_SESSION_EXPIRED);
  if (block === "enrol")
    throw coded.permissionDenied("operator_enrolment_incomplete", OPERATOR_ENROLMENT_INCOMPLETE);
}

// Criterion 5.3 lives in platform/service-kit/support-access.ts so settings and config apply the same rule.
export { OPERATOR_FACTOR_REQUIRED, OPERATOR_FACTORS, operatorFactorSatisfied };

/** Paths whose details stay hidden in the Support activity view without a reveal permission. */
export function isSpecialRoute(service: string, path: string): boolean {
  return (
    service === "medical" ||
    /\/(medical|safeguarding|cases|clinical)(\/|$)/.test(path) ||
    /\/messages\/oversee/.test(path)
  );
}

/**
 * Pure: a roster change that would leave the caller without `roster` on their own entry is
 * refused, so the last roster holder cannot lock everyone out by accident.
 */
export function selfLockout(
  callerId: string,
  userId: string,
  next: readonly string[] | null,
): boolean {
  return callerId === userId && !(next ?? []).includes("roster");
}
