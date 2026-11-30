import { fromPublicId } from "@academorix/db";
import {
  factorRequirement,
  PROTECTED_ROLES,
  type AcceptedFactor,
  type ProtectedRole,
} from "@academorix/identity";

import { withUser } from "./membership-store";

/*
 * The pure factor-status rule and the grace-start stamp behind `GET /identity/me/security`.
 * Apart from security.ts because the auth handler needs them (factor-enforcement.ts), and
 * security.ts reaches `~encore/auth` through lib/authz — importing it closed a cycle.
 */

export type FactorRequirementWire = "none" | "recommended" | "required";

export interface MySecurityWire {
  passkeys: number;
  /** Two-step verification (TOTP) is on. */
  totp: boolean;
  /**
   * Unused backup codes (ACA-2707: identity's own hashed codes, made with any second factor); null
   * when the account has no second factor at all.
   */
  backupCodesRemaining: number | null;
  /** required: the active academy's policy covers a role the caller holds there. */
  requirement: FactorRequirementWire;
  /** required and not yet enrolled: when the grace period ends (ISO). */
  graceEndsAt: string | null;
  /** required and the grace period is over: the next sign-in asks for enrolment first. */
  enrolmentDue: boolean;
  /** Factors that satisfy the requirement (both when nothing is required). */
  accepted: AcceptedFactor[];
  /**
   * The account has a password (a credential account with one set). False for passkey-only, SSO
   * and magic-link accounts. Display only; the server decides. Two-factor runs with
   * `allowPasswordless` (better-auth.ts), but only an account on the Ops roster, while the platform
   * flag `identity.operatorSignIn` is on, manages two-step without a password (verdict SI-3,
   * operator-sign-in.ts `passwordlessFactorAllowed`). Every other passwordless account is refused
   * with `OPERATOR_PASSWORDLESS_ROSTER_ONLY` and sets a password first. So a client may offer
   * "set a password first" to a member, never to an operator: it reacts to the server's refusal
   * instead of predicting it from this flag (ACA-1450, ID-D12 follow-up 100).
   */
  hasPassword: boolean;
  /**
   * The code mailed to the caller's own address may confirm a step-up now (ACA-2901 f3; the rule
   * of the step-up endpoints, step-up-email-rule.ts `emailCodeOffered`): never for an operator,
   * never while a realm's factor is due or for an authority; for a member with a passkey or an
   * authenticator app only while `identity.emailStepUpForEnrolled` is on. Ops lists "Code by email"
   * only when this is true; the console always lists it. Display only; the endpoints check again.
   */
  emailCode: boolean;
}

/** The factor part of the status; the endpoint adds `hasPassword` and `emailCode`. */
export type FactorStatusWire = Omit<MySecurityWire, "hasPassword" | "emailCode">;

export interface PolicyValues {
  requireFor: readonly string[];
  graceDays: number;
}

/** Pure: the status from the caller's roles, the academy policy and their factors. */
export function securityStatusFrom(input: {
  roles: readonly string[];
  policy: PolicyValues | null;
  graceStartedAt: Date | null;
  factors: { passkeys: number; totp: boolean };
  backupCodesRemaining: number | null;
  now: Date;
}): FactorStatusWire {
  const base = {
    passkeys: input.factors.passkeys,
    totp: input.factors.totp,
    backupCodesRemaining:
      input.factors.totp || input.factors.passkeys > 0 ? input.backupCodesRemaining : null,
  };
  const applies = !!input.policy && input.roles.some((r) => input.policy!.requireFor.includes(r));
  if (applies && input.graceStartedAt) {
    const started = input.graceStartedAt.toISOString();
    // Evaluated without factors so the deadline is known even after enrolment.
    const gate = factorRequirement(
      [
        {
          roles: input.roles,
          policy: {
            requireFactorFor: input.policy!.requireFor as ProtectedRole[],
            graceDays: input.policy!.graceDays,
            acceptedFactors: ["totp", "passkey"],
            activatedAt: started,
          },
          firstSignInAfterPolicy: started,
        },
      ],
      { totp: false, passkeys: 0 },
      input.now,
    );
    const enrolled = input.factors.totp || input.factors.passkeys > 0;
    if (gate.kind === "grace" || gate.kind === "enrol_required")
      return {
        ...base,
        requirement: "required",
        graceEndsAt: enrolled ? null : gate.kind === "grace" ? gate.graceEndsAt : gate.graceEndedAt,
        enrolmentDue: !enrolled && gate.kind === "enrol_required",
        accepted: gate.accepted,
      };
  }
  const staff = input.roles.some((r) => (PROTECTED_ROLES as readonly string[]).includes(r));
  return {
    ...base,
    requirement: staff ? "recommended" : "none",
    graceEndsAt: null,
    enrolmentDue: false,
    accepted: ["totp", "passkey"],
  };
}

/** Stamp (or clear) the grace start on the caller's membership of the active academy. */
export async function graceStart(
  userID: string,
  tenantID: string,
  applies: boolean,
): Promise<Date | null> {
  return withUser(userID, async (em) => {
    const params = [fromPublicId("user", userID), fromPublicId("tenant", tenantID)];
    const rows = applies
      ? await em.execute<{ at: Date | null }[]>(
          `UPDATE memberships SET factor_grace_started_at = COALESCE(factor_grace_started_at, now())
           WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND status = 'active'
           RETURNING factor_grace_started_at AS at`,
          params,
        )
      : await em.execute(
          `UPDATE memberships SET factor_grace_started_at = NULL
           WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND factor_grace_started_at IS NOT NULL`,
          params,
        );
    const at = (rows as { at?: Date | string | null }[])[0]?.at;
    return at ? new Date(at) : null;
  });
}
