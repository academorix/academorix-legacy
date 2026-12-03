/**
 * @file refund-approval-step-up.function.ts
 * @description Purpose: which amount an approver's "Confirm it's you" is asked for when they approve
 * refunds (ACA-3565, f3 review). A refund staff asked for was confirmed by its requester when it
 * was asked (`issueRefund` / `refundAsPaid`); a refund a family asked for was confirmed by no one
 * on the academy's side, so approving it is the refund act: above the academy's amount it asks.
 * Boundary: pure (no Encore, no I/O); `decideRefunds` reads the rows and `requireStepUpFor`
 * (platform/service-kit/step-up-policy.ts) compares the amount with the academy's row.
 * Governing contract: @academorix/domain step-up-policy.ts (`stepUpDemand`, the refunds row).
 */

/** What the rule reads from a refund (RefundRow). */
export interface RefundForApproval {
  /** `family` | `staff` | `provider`. */
  requestedBy: string;
  /** Integer minor units (AGENTS.md rule 3). */
  amountMinor: number;
}

/**
 * The amount an approval of `rows` is confirmed for: the largest refund a family asked for (one
 * confirmation covers the batch, so it is checked against its largest), or null when none of them
 * was asked for by a family (nothing more is asked). Anything that isn't a staff or provider refund
 * counts as a family's (fail closed); an amount that isn't a whole number asks (null amount = not
 * known: `stepUpDemand` asks while the academy's row is on).
 */
export function refundApprovalStepUpAmount(
  rows: readonly RefundForApproval[],
): { amountMinor: number | null } | null {
  const family = rows.filter((r) => r.requestedBy !== "staff" && r.requestedBy !== "provider");
  if (family.length === 0) return null;
  if (family.some((r) => !Number.isSafeInteger(r.amountMinor))) return { amountMinor: null };
  return { amountMinor: Math.max(...family.map((r) => r.amountMinor)) };
}
