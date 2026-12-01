import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { billingPausedBy } from "#lib/billing-pause";

/**
 * May commerce issue NEW invoices or charges for this academy? Not while it is suspended,
 * read-only (trial lapsed, closing) or unpaid past the read-only threshold: the academy cannot act on
 * a new invoice, and the family should not be billed by a paused academy. Money coming IN is never
 * paused (see `READ_ONLY_EXEMPT` on the payment endpoints). An unreadable state does not stop billing.
 *
 * Used by the renewal / late-fee cron (`internal.ts`), by attendance consumption
 * (`entitlements/consumption.ts`: a register marked while the academy is paused still consumes
 * units, but raises no extra-session or pay-as-you-go invoice — the pay-as-you-go session goes to
 * the exceptions queue as `payg_held`, owner decision D6), by the funding engine (no online
 * pay-as-you-go invoice at booking while paused) and by the staff actions on held items. Messages
 * about a mark or a cancel carry the state AT THE ACT (`billingPaused`, `platform/service-kit/billing-pause.ts`);
 * this read is the fallback when they don't. Its own module so consumption can read it without an
 * import cycle through `internal.ts`.
 */
export async function mayIssueNewInvoices(tenantId: string): Promise<boolean> {
  return (await billingState(tenantId)) ?? true;
}

/**
 * May billing raise new charges: true / false, or null when the plan state can't be read. Callers
 * that bill by themselves fail OPEN on null (`mayIssueNewInvoices`); a staff action that invoices a
 * session held from a paused period fails CLOSED (it asks them to try again).
 */
export async function billingState(tenantId: string): Promise<boolean | null> {
  try {
    return !billingPausedBy(await tenancy.planState({ tenantId }));
  } catch (e) {
    warn("plan state unreadable", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  }
}

/** Billing for a message: the pause state it carries from the act, else the state now. */
export async function billingAtAct(msg: {
  tenantId: string;
  billingPaused?: boolean;
}): Promise<boolean> {
  return msg.billingPaused !== undefined
    ? !msg.billingPaused
    : await mayIssueNewInvoices(msg.tenantId);
}
