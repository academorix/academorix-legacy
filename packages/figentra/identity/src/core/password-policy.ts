import { isCommonPassword } from "./common-passwords";

/*
 * The layered password rule (spec 044 Requirement 5, owner decision 2026-10-04).
 *
 *   Platform Minimum       8–128 characters, no composition rules, the common-password list and
 *                          the Breached-Password Check. Also the operator console's rule.
 *   Academy Password Policy stricter-only overrides (settings framework 049 keys
 *                          `security.password.minLength`, `security.password.breachCheck`,
 *                          `security.session.maxAgeHours`): a longer minimum, a shorter session.
 *   A member of several academies gets the strictest of them (5.8).
 *
 * Pure: shared by the identity service (enforcement) and both apps (the live checklist). The
 * breach check itself is server-only — the client shows it as "checked when you submit".
 */

export const PLATFORM_PASSWORD_MINIMUM = {
  minLength: 8,
  maxLength: 128,
  breachCheck: true,
} as const;

/** The longest minimum an academy may ask for (5.7). */
export const ACADEMY_MIN_LENGTH_CEILING = 64;

/**
 * The platform's session lifetime in hours — the bound an academy may only shorten (5.7).
 * 30 days = Better Auth `session.expiresIn` (spec Open Question 1, assumed).
 */
export const PLATFORM_SESSION_MAX_HOURS = 30 * 24;

/** The shortest session lifetime an academy may set (an hour). */
export const ACADEMY_SESSION_MIN_HOURS = 1;

/** The rule a new password must meet. */
export interface PasswordPolicy {
  minLength: number;
  maxLength: number;
  /** Always true: the Platform Minimum turns it on and no academy may turn it off. */
  breachCheck: true;
}

/** One academy's stricter-only security values (049 Effective Values; absent = platform). */
export interface AcademySecurityValues {
  minLength?: number | null;
  breachCheck?: boolean | null;
  sessionMaxAgeHours?: number | null;
}

const int = (n: unknown): number | null =>
  typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : null;

/**
 * The effective rule for a member: the Platform Minimum, lengthened by the strictest academy
 * minimum among their memberships. A value below the platform floor or above the ceiling is
 * ignored (it can't be stored, 5.7 — this is defence in depth).
 */
export function effectivePasswordPolicy(
  academies: readonly AcademySecurityValues[] = [],
): PasswordPolicy {
  let min: number = PLATFORM_PASSWORD_MINIMUM.minLength;
  for (const a of academies) {
    const m = int(a.minLength);
    if (m !== null && m > min && m <= ACADEMY_MIN_LENGTH_CEILING) min = m;
  }
  return { minLength: min, maxLength: PLATFORM_PASSWORD_MINIMUM.maxLength, breachCheck: true };
}

/** The shortest session lifetime (hours) among the member's academies, capped by the platform. */
export function effectiveSessionMaxAgeHours(
  academies: readonly AcademySecurityValues[] = [],
): number {
  let hours = PLATFORM_SESSION_MAX_HOURS;
  for (const a of academies) {
    const h = int(a.sessionMaxAgeHours);
    if (h !== null && h >= ACADEMY_SESSION_MIN_HOURS && h < hours) hours = h;
  }
  return hours;
}

export type PasswordRuleId = "min_length" | "max_length" | "not_common";

export interface PasswordRuleResult {
  id: PasswordRuleId;
  ok: boolean;
  /** The bound the rule names (characters), for the message. */
  limit?: number;
}

/** The live checklist (5.2): one result per rule, in display order. */
export function passwordChecklist(
  policy: PasswordPolicy,
  candidate: string,
): readonly PasswordRuleResult[] {
  const length = [...candidate].length;
  return [
    { id: "min_length", ok: length >= policy.minLength, limit: policy.minLength },
    { id: "max_length", ok: length <= policy.maxLength, limit: policy.maxLength },
    { id: "not_common", ok: length > 0 && !isCommonPassword(candidate) },
  ];
}

/** The first failing rule, or null when every local rule passes (the breach check is apart). */
export function firstPasswordProblem(
  policy: PasswordPolicy,
  candidate: string,
): PasswordRuleResult | null {
  return passwordChecklist(policy, candidate).find((r) => !r.ok) ?? null;
}

export type AcademySecurityField = "minLength" | "breachCheck" | "sessionMaxAgeHours";

export interface PolicyBoundViolation {
  field: AcademySecurityField;
  /** The platform bound the value may not cross, e.g. "at least 8", "at most 720". */
  bound: string;
}

/**
 * Stricter-only validation of an academy's values (5.7): minimum length 8–64, breach check on,
 * session lifetime 1 h – platform maximum. Empty list = acceptable. The settings framework (049)
 * turns a violation into `failedPrecondition` naming the bound.
 */
export function checkAcademySecurityValues(v: AcademySecurityValues): PolicyBoundViolation[] {
  const out: PolicyBoundViolation[] = [];
  if (v.minLength !== undefined && v.minLength !== null) {
    const m = int(v.minLength);
    if (m === null || m < PLATFORM_PASSWORD_MINIMUM.minLength)
      out.push({ field: "minLength", bound: `at least ${PLATFORM_PASSWORD_MINIMUM.minLength}` });
    else if (m > ACADEMY_MIN_LENGTH_CEILING)
      out.push({ field: "minLength", bound: `at most ${ACADEMY_MIN_LENGTH_CEILING}` });
  }
  if (v.breachCheck === false) out.push({ field: "breachCheck", bound: "must stay on" });
  if (v.sessionMaxAgeHours !== undefined && v.sessionMaxAgeHours !== null) {
    const h = int(v.sessionMaxAgeHours);
    if (h === null || h > PLATFORM_SESSION_MAX_HOURS)
      out.push({ field: "sessionMaxAgeHours", bound: `at most ${PLATFORM_SESSION_MAX_HOURS}` });
    else if (h < ACADEMY_SESSION_MIN_HOURS)
      out.push({ field: "sessionMaxAgeHours", bound: `at least ${ACADEMY_SESSION_MIN_HOURS}` });
  }
  return out;
}
