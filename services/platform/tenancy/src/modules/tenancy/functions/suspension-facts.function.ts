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
 * The unpaid stage lives on the subscription only: the sweep never writes `tenants.status`, so an
 * unpaid academy's own row stays `active` while the authHandler reads it as suspended through
 * `planState` (`AuthData.tenantStatus`). That is why the cause is read from the row and the
 * stage, never from the session.
 *
 * Billing facts (that the renewal is unpaid, and since when) go to the people who manage billing
 * only (`settings.billing.manage`); every other member learns that the academy is suspended and who
 * can help, never the academy's billing state.
 *
 * Fails closed (ACA-3186 review): when the academy's own row can't be read there is no answer
 * (`null`), never "not suspended"; the endpoint turns it into a coded refusal.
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

/**
 * The unpaid date as ISO, or null. Raw SQL hands `timestamptz` back as text (MikroORM keeps date
 * types as strings), so a string is read as well as a Date; anything unreadable is null.
 */
function isoOf(at: Date | string | null): string | null {
  if (at === null) return null;
  const d = at instanceof Date ? at : new Date(at);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * The facts for the caller, or `null` when the academy's row could not be read (`status` null or
 * empty): unknown, which the endpoint refuses rather than answer "not suspended".
 */
export function suspensionFacts(input: {
  /** `tenants.status`; null when the academy's row could not be read. */
  status: string | null;
  /** The dunning sweep's stage on the Academorix subscription, if any. */
  dunningStage: string | null;
  /** `tenant_subscriptions.unpaid_since`: a Date, or the text raw SQL returns. */
  unpaidSince: Date | string | null;
  /** The caller holds `settings.billing.manage` (checked by the endpoint). */
  canManageBilling: boolean;
}): AcademySuspensionFacts | null {
  if (!input.status) return null;
  const byOperator = input.status === "suspended";
  const unpaid = input.dunningStage === "suspended";
  if (!byOperator && !unpaid) return NOT_SUSPENDED;
  if (!input.canManageBilling)
    return { suspended: true, cause: null, unpaidSince: null, canPay: false };
  if (byOperator) return { suspended: true, cause: "operator", unpaidSince: null, canPay: false };
  return {
    suspended: true,
    cause: "renewal_unpaid",
    unpaidSince: isoOf(input.unpaidSince),
    canPay: true,
  };
}
