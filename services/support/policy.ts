import { APIError } from "encore.dev/api";

import type { AuthData } from "../lib/auth-data";

/*
 * Pure rules of Support Access (spec 046) — no database, no Encore runtime beyond APIError, so
 * they are unit-tested directly.
 */

/** Allowed grant durations in hours (criterion 1.1; Open Question 3: 1, 4, 24, 72). */
export const GRANT_HOURS = [1, 4, 24, 72] as const;
export type GrantHours = (typeof GRANT_HOURS)[number];

export const REASON_MIN = 10;
export const REASON_MAX = 500;

export type GrantScope = "account" | "academy";
export type GrantStatus = "active" | "revoked" | "expired";

/** Operator capabilities on the roster: `support` enters sessions, `roster` changes the roster. */
export const OPERATOR_CAPABILITIES = ["support", "roster"] as const;
export type OperatorCapability = (typeof OPERATOR_CAPABILITIES)[number];

export function isGrantHours(n: number): n is GrantHours {
  return (GRANT_HOURS as readonly number[]).includes(n);
}

/** The reason, trimmed, or `invalid_argument` outside 10–500 characters. */
export function validReason(reason: string | undefined): string {
  const r = (reason ?? "").trim();
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw APIError.invalidArgument(`reason must be ${REASON_MIN}–${REASON_MAX} characters`);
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
  if (a.actingFor) throw APIError.permissionDenied("not available under support access");
}

/** The second factors that open the Operator Console (criterion 5.3). */
export const OPERATOR_FACTORS: readonly string[] = ["totp", "backup_code", "passkey"];

/** Stable message of the refusal; the console shows its own enrol / re-sign-in state. */
export const OPERATOR_FACTOR_REQUIRED = "the operator console needs a second factor";

/** The caller must be an Operator outside any session; anyone else gets `not_found`. */
export function requireOperatorFlag(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor">,
): void {
  if (a.operator !== true || a.actingFor) throw APIError.notFound("not found");
  if (!operatorFactorSatisfied(a)) throw APIError.permissionDenied(OPERATOR_FACTOR_REQUIRED);
}

/**
 * Criterion 5.3 — the Operator Console requires a second factor on every sign-in, regardless of
 * any academy's policy: this session must have been signed in with a TOTP code, a backup code
 * or a passkey (`AuthData.secondFactor`, stamped by identity when the session was created). A
 * password, magic-link, social or trusted-device sign-in does not count. Fails closed: no
 * operator flag, an Impersonation Session, or a missing / unknown factor answers false.
 */
export function operatorFactorSatisfied(
  a: Pick<AuthData, "operator" | "actingFor" | "secondFactor">,
): boolean {
  if (a.operator !== true || a.actingFor) return false;
  return typeof a.secondFactor === "string" && OPERATOR_FACTORS.includes(a.secondFactor);
}

/** Paths whose details stay hidden in the Support activity view without a reveal permission. */
export function isSpecialRoute(service: string, path: string): boolean {
  return (
    service === "medical" ||
    /\/(medical|safeguarding|cases|clinical)(\/|$)/.test(path) ||
    /\/messages\/oversee/.test(path)
  );
}
