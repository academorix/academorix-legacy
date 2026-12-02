import { fromPublicId } from "@academorix/db";
import {
  factorRequirement,
  PROTECTED_ROLES,
  type AcceptedFactor,
  type ProtectedRole,
} from "@academorix/identity";

import { backupCodesNeeded } from "../../identity/actions/backup-code-rule";
import { withUser } from "../../identity/services/membership-store.service";
import { resetWindowOpen } from "../../identity/actions/staff-factor-reset-rule";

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
   * when the account has no second factor at all (or they could not be counted).
   */
  backupCodesRemaining: number | null;
  /**
   * ACA-2764: the account has a second factor but no unused backup codes left: make new ones. When
   * the academy requires a second step for the caller's role, this is part of the requirement
   * (`enrolmentDue` covers it once the grace period is over). False when the codes could not be
   * counted.
   */
  backupCodesNeeded: boolean;
  /** required: the active academy's policy covers a role the caller holds there. */
  requirement: FactorRequirementWire;
  /** required and not yet enrolled: when the grace period ends (ISO). */
  graceEndsAt: string | null;
  /**
   * required and the grace period is over, or an academy's reset set-up window is open
   * (`resetSetupUntil`): the next sign-in asks for enrolment first, and the server answers every
   * academy request as for a member without access until they enrol (factor-enforcement.ts).
   */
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
   * An owner or admin of the active academy reset the member's second step (ACA-2767,
   * staff-factor-reset.ts) and they have not set up a new one yet: until this time (ISO) set-up is
   * due now (`enrolmentDue`, `requirement: "required"`), with or without an academy policy, so every
   * app sends them to set-up first and the server withholds academy access until they enrol. Null
   * when there is no open reset window. A completed self-serve recovery (ACA-2768,
   * member-recovery.ts) opens the same window for 24 hours, account-wide; the later one is shown.
   */
  resetSetupUntil: string | null;
  /**
   * The code mailed to the caller's own address may confirm a step-up now (ACA-2901 f3; the rule
   * of the step-up endpoints, step-up-email-rule.ts `emailCodeOffered`): never for an operator,
   * never while a realm's factor is due or for an authority; for a member with a passkey or an
   * authenticator app only while `identity.emailStepUpForEnrolled` is on. A "Confirm it's you" lists
   * "Code by email" only when this is true (CTO ruling 30 Nov). Display only; the endpoints check
   * again.
   */
  emailCode: boolean;
  /**
   * The emailed code may UNLOCK the caller's locked session (the lock screen; CTO ruling 30 Nov,
   * step-up-email-rule.ts `emailUnlockEscape`): what `emailCode` says, and also, whatever the flag,
   * for a member whose only factor is a passkey. Never for an operator, a due realm factor or an
   * authority. The lock screen lists "Code by email" only when this is true. Display only; the
   * endpoints check again.
   */
  emailCodeUnlock: boolean;
}

/** The factor part of the status; the endpoint adds `hasPassword`, `emailCode`, `emailCodeUnlock`. */
export type FactorStatusWire = Omit<
  MySecurityWire,
  "hasPassword" | "emailCode" | "emailCodeUnlock"
>;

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
  /** When the enrolment window of an academy's reset closes (ACA-2767); null / absent = none. */
  resetEnrolUntil?: Date | null;
}): FactorStatusWire {
  const hasFactor = input.factors.totp || input.factors.passkeys > 0;
  const remaining = hasFactor ? input.backupCodesRemaining : null;
  const codesNeeded =
    remaining !== null &&
    backupCodesNeeded({
      passkeys: input.factors.passkeys,
      totp: input.factors.totp,
      codes: remaining,
    });
  // An academy's reset (ACA-2767) keeps its set-up window open until a second factor is set up.
  const resetOpen = resetWindowOpen({
    enrolUntil: input.resetEnrolUntil ?? null,
    enrolled: hasFactor,
    now: input.now,
  });
  const base = {
    passkeys: input.factors.passkeys,
    totp: input.factors.totp,
    backupCodesRemaining: remaining,
    backupCodesNeeded: codesNeeded,
    resetSetupUntil: resetOpen ? resetOpen.toISOString() : null,
  };
  // An academy's reset (ACA-2767): set-up is due now while its window is open, whatever the policy
  // (or its grace period) says, so the server's answer, not one client, sends the member to set-up.
  if (resetOpen)
    return {
      ...base,
      requirement: "required",
      graceEndsAt: null,
      enrolmentDue: true,
      accepted: ["totp", "passkey"],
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
    // ACA-2764: the requirement is a second factor AND unused backup codes.
    const enrolled = hasFactor && !codesNeeded;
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

/**
 * When the enrolment window of an academy's reset of this member closes (ACA-2767,
 * `memberships.factor_reset_enrol_until`, migration 49); null when there is none. Read through the
 * member's own key of the memberships RLS policy.
 */
export async function resetEnrolUntilOf(userID: string, tenantID: string): Promise<Date | null> {
  return withUser(userID, async (em) => {
    const rows = await em.execute<{ at: Date | string | null }[]>(
      `SELECT factor_reset_enrol_until AS at FROM memberships
       WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND status = 'active'`,
      [fromPublicId("user", userID), fromPublicId("tenant", tenantID)],
    );
    const at = rows[0]?.at;
    return at ? new Date(at) : null;
  });
}
