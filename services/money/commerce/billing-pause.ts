import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

/**
 * May commerce issue NEW invoices or charges for this academy? Not while it is suspended,
 * read-only (trial lapsed, closing) or unpaid past the read-only threshold: the academy cannot act on
 * a new invoice, and the family should not be billed by a paused academy. Money coming IN is never
 * paused (see `READ_ONLY_EXEMPT` on the payment endpoints). An unreadable state does not stop billing.
 *
 * Used by the renewal / late-fee cron (`internal.ts`) and by attendance consumption
 * (`entitlements/consumption.ts`): a register marked while the academy is read-only (child safety,
 * `safety-always`) still consumes units, but raises no extra-session invoice or pay-as-you-go
 * invoice. Its own module so consumption can read it without an import cycle through `internal.ts`.
 */
export async function mayIssueNewInvoices(tenantId: string): Promise<boolean> {
  try {
    const s = await tenancy.planState({ tenantId });
    return !(s.readOnly || s.suspended || s.staffReadOnly);
  } catch (e) {
    warn("plan state unreadable; billing goes on", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return true;
  }
}
