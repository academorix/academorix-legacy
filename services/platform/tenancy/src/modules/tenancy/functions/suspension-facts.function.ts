/*
 * Why a suspended academy is suspended, for its suspended home (ACA-3186, board
 * SafetyAlwaysSuspended). Pure: the `GET /tenancy/suspension` read and its tests share it.
 *
 * An academy is suspended either by a platform operator (`tenants.status = suspended`, row 2.41)
 * or because the Academorix renewal stayed unpaid past the suspend threshold (the dunning sweep's
 * `suspended` stage, row 2.71). Only the second has a way out the academy owns: paying the overdue
 * invoice restores it at once. When both hold, the operator's decision wins (paying alone would
 * not restore the academy).
 *
 * Billing facts (that the renewal is unpaid, and since when) go to the people who manage billing
 * only (`settings.billing.manage`); every other member learns that the academy is suspended and who
 * can help, never the academy's billing state.
 */

/** What suspended the academy; the wire spells it out (Encore types: no computed unions). */
export type AcademySuspensionCause = "operator" | "renewal_unpaid";

export interface AcademySuspensionFacts {
  /** False when the academy is not suspended; every other field is then null / false. */
  suspended: boolean;
  /** Null for a member who doesn't manage billing, and when not suspended. */
  cause: AcademySuspensionCause | null;
  /** Renewal unpaid: the first failed renewal still unpaid (ISO); null otherwise. */
  unpaidSince: string | null;
  /** Paying is the way out (renewal unpaid) and the caller may pay (`settings.billing.manage`). */
  canPay: boolean;
}

const NOT_SUSPENDED: AcademySuspensionFacts = {
  suspended: false,
  cause: null,
  unpaidSince: null,
  canPay: false,
};

export function suspensionFacts(input: {
  /** `tenants.status`. */
  status: string;
  /** The dunning sweep's stage on the Academorix subscription, if any. */
  dunningStage: string | null;
  unpaidSince: Date | null;
  /** The caller holds `settings.billing.manage` (checked by the endpoint). */
  canManageBilling: boolean;
}): AcademySuspensionFacts {
  const byOperator = input.status === "suspended";
  const unpaid = input.dunningStage === "suspended";
  if (!byOperator && !unpaid) return NOT_SUSPENDED;
  if (!input.canManageBilling)
    return { suspended: true, cause: null, unpaidSince: null, canPay: false };
  if (byOperator) return { suspended: true, cause: "operator", unpaidSince: null, canPay: false };
  return {
    suspended: true,
    cause: "renewal_unpaid",
    unpaidSince: input.unpaidSince ? input.unpaidSince.toISOString() : null,
    canPay: true,
  };
}
